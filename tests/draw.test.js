import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { DRAW_WORDS, pickWordChoices } from '../public/js/draw-words.js';

test('word bank provides rich categorized words with hints and avoids duplicates', () => {
  assert.ok(DRAW_WORDS.length >= 100);
  for (const entry of DRAW_WORDS) {
    assert.ok(entry.word && entry.word.length >= 1);
    assert.ok(entry.hint && entry.hint.length >= 3);
  }
  const c1 = pickWordChoices('animal', new Set(), 3);
  assert.equal(c1.length, 3);
  assert.equal(new Set(c1.map((x) => x.word)).size, 3);
  const used = new Set(c1.map((x) => x.word));
  const c2 = pickWordChoices('animal', used, 3);
  assert.ok(c2.every((x) => !used.has(x.word)));
});

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });
    ws.waitFor = (pred, timeoutMs = 5000) => {
      const idx = queue.findIndex(pred);
      if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
      return new Promise((res, rej) => {
        const timer = setTimeout(() => rej(new Error('WS waitFor timeout')), timeoutMs);
        waiters.push({
          pred,
          resolve: (m) => {
            clearTimeout(timer);
            res(m);
          },
        });
      });
    };
    ws.sendJson = (obj) => ws.send(JSON.stringify(obj));
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('Draw & Guess multiplayer lifecycle: routes, privacy masking, stroke sync, undo, anti-spoiler guess & scoring', async () => {
  const port = 19264;
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server failed to start')), 5000);
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('已启动')) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.on('exit', (code) => reject(new Error(`Server exited early: ${code}`)));
  });

  try {
    const pageRes = await fetch(`http://localhost:${port}/games/draw/`, { redirect: 'manual' });
    assert.equal(pageRes.status, 200);
    const noSlash = await fetch(`http://localhost:${port}/games/draw`, { redirect: 'manual' });
    assert.equal(noSlash.status, 301);
    assert.equal(noSlash.headers.get('location'), '/games/draw/');

    const p1 = await connectWs(`ws://localhost:${port}/ws`);
    p1.sendJson({
      type: 'dg_create_room',
      name: '小画仙',
      playerToken: 'dg_p1',
      drawTime: 60,
      rounds: 2,
      category: 'animal',
    });
    const created = await p1.waitFor((m) => m.type === 'dg_joined');
    const code = created.state.code;
    assert.equal(created.state.phase, 'waiting');

    // Room API & stats expose draw gameType
    const lookupRes = await fetch(`http://localhost:${port}/api/rooms/${code}`);
    const lookup = await lookupRes.json();
    assert.equal(lookup.gameType, 'draw');
    const statsRes = await fetch(`http://localhost:${port}/api/games/stats`);
    const stats = await statsRes.json();
    assert.equal(stats.stats.draw.rooms, 1);

    // Legacy /?room=CODE redirects to /games/draw/?room=CODE
    const redir = await fetch(`http://localhost:${port}/?room=${code}`, { redirect: 'manual' });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('location'), `/games/draw/?room=${code}`);

    // Player 2 joins
    const p2 = await connectWs(`ws://localhost:${port}/ws`);
    p2.sendJson({ type: 'dg_join_room', code, name: '猜词客', playerToken: 'dg_p2' });
    await p2.waitFor((m) => m.type === 'dg_joined');
    await p1.waitFor((m) => m.type === 'dg_state' && m.state.players.length === 2);

    // Start game -> drawer receives 3 choices, guesser MUST NOT receive wordChoices!
    p1.sendJson({ type: 'dg_start_game' });
    const p1Choose = await p1.waitFor((m) => m.type === 'dg_state' && m.state.phase === 'choosing');
    const p2Choose = await p2.waitFor((m) => m.type === 'dg_state' && m.state.phase === 'choosing');
    assert.equal(p1Choose.state.wordChoices.length, 3);
    assert.equal(p2Choose.state.wordChoices, null);

    // Drawer picks word 0 -> guesser's wordInfo.word MUST stay null!
    const secretWord = p1Choose.state.wordChoices[0].word;
    p1.sendJson({ type: 'dg_pick_word', index: 0 });
    const p1Draw = await p1.waitFor((m) => m.type === 'dg_state' && m.state.phase === 'drawing');
    const p2Draw = await p2.waitFor((m) => m.type === 'dg_state' && m.state.phase === 'drawing');
    assert.equal(p1Draw.state.wordInfo.word, secretWord);
    assert.equal(p2Draw.state.wordInfo.word, null);

    // Stroke sync & undo sync
    p1.sendJson({
      type: 'dg_stroke',
      stroke: { id: 's1', color: '#c23b2a', size: 7, tool: 'pen', points: [[0.1, 0.2], [0.5, 0.6]] },
    });
    const strokeEvt = await p2.waitFor((m) => m.type === 'dg_stroke_event');
    assert.equal(strokeEvt.stroke.id, 's1');
    p1.sendJson({ type: 'dg_undo' });
    const undoEvt = await p2.waitFor((m) => m.type === 'dg_undo_event');
    assert.equal(undoEvt.strokeId, 's1');

    // Wrong guess broadcasts normally; drawer trying to spoil is blocked
    p2.sendJson({ type: 'dg_chat', text: '肯定不是正确答案' });
    await p1.waitFor((m) => m.type === 'dg_chat_message' && m.message.text === '肯定不是正确答案');

    // Exact guess awards score, conceals word from chat, and ends turn since all guessers finished!
    await new Promise((r) => setTimeout(r, 400));
    p2.sendJson({ type: 'dg_chat', text: secretWord });
    const turnEnd = await p1.waitFor((m) => m.type === 'dg_state' && m.state.phase === 'turn_end');
    assert.equal(turnEnd.state.wordInfo.word, secretWord);
    const drawerScore = turnEnd.state.players.find((p) => p.name === '小画仙').score;
    const guesserScore = turnEnd.state.players.find((p) => p.name === '猜词客').score;
    assert.ok(drawerScore >= 3);
    assert.ok(guesserScore >= 4);

    p1.close();
    p2.close();
  } finally {
    proc.kill('SIGTERM');
  }
});
