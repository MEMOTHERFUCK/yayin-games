import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import {
  EMPTY,
  BLACK,
  WHITE,
  createBoard,
  checkWin,
  checkForbidden,
  computeAiMove,
} from '../public/js/gomoku-engine.js';

test('checkWin detects horizontal, vertical, and diagonal five', () => {
  const b1 = createBoard();
  for (let c = 3; c < 8; c += 1) b1[7][c] = BLACK;
  assert.equal(checkWin(b1, 7, 5, BLACK, 'standard').won, true);
  assert.equal(checkWin(b1, 7, 5, BLACK, 'standard').line.length, 5);

  const b2 = createBoard();
  for (let i = 0; i < 5; i += 1) b2[2 + i][2 + i] = WHITE;
  assert.equal(checkWin(b2, 4, 4, WHITE, 'renju').won, true);
});

test('overline wins in standard mode but is forbidden for black in renju mode', () => {
  const b = createBoard();
  for (const c of [4, 5, 6, 8, 9]) b[7][c] = BLACK;
  assert.equal(checkForbidden(b, 7, 7), 'overline');
  b[7][7] = BLACK;
  assert.equal(checkWin(b, 7, 7, BLACK, 'standard').won, true);
  assert.equal(checkWin(b, 7, 7, BLACK, 'renju').won, false);
  // White overline still wins in Renju
  const bw = createBoard();
  for (const c of [4, 5, 6, 7, 8, 9]) bw[7][c] = WHITE;
  assert.equal(checkWin(bw, 7, 6, WHITE, 'renju').won, true);
});

test('renju detects double-four (two axes and single axis) while allowing single open four', () => {
  // Single open four: . B B B B . (allowed)
  const bOpen = createBoard();
  bOpen[7][4] = BLACK;
  bOpen[7][5] = BLACK;
  bOpen[7][6] = BLACK;
  assert.equal(checkForbidden(bOpen, 7, 7), null);

  // Two-axis double-four crossing at (7, 7)
  const bCross = createBoard();
  bCross[7][4] = BLACK;
  bCross[7][5] = BLACK;
  bCross[7][6] = BLACK;
  bCross[4][7] = BLACK;
  bCross[5][7] = BLACK;
  bCross[6][7] = BLACK;
  assert.equal(checkForbidden(bCross, 7, 7), 'double_four');

  // Single-axis double-four: B _ B B [B] _ B
  const bLine = createBoard();
  bLine[7][4] = BLACK;
  // gap at 5
  bLine[7][6] = BLACK;
  bLine[7][7] = BLACK;
  // place at 8
  // gap at 9
  bLine[7][10] = BLACK;
  assert.equal(checkForbidden(bLine, 7, 8), 'double_four');
});

test('renju detects double-three and allows four-three', () => {
  // Double open three crossing at (7, 7)
  const b33 = createBoard();
  b33[7][5] = BLACK;
  b33[7][6] = BLACK;
  b33[5][7] = BLACK;
  b33[6][7] = BLACK;
  assert.equal(checkForbidden(b33, 7, 7), 'double_three');

  // Four-Three (allowed in Renju!)
  const b43 = createBoard();
  b43[7][4] = BLACK;
  b43[7][5] = BLACK;
  b43[7][6] = BLACK;
  b43[5][7] = BLACK;
  b43[6][7] = BLACK;
  assert.equal(checkForbidden(b43, 7, 7), null);

  // Exact five overrides forbidden shape (double-three + exact five wins!)
  const b5Override = createBoard();
  b5Override[7][5] = BLACK;
  b5Override[7][6] = BLACK;
  b5Override[5][7] = BLACK;
  b5Override[6][7] = BLACK;
  b5Override[3][3] = BLACK;
  b5Override[4][4] = BLACK;
  b5Override[5][5] = BLACK;
  b5Override[6][6] = BLACK;
  assert.equal(checkForbidden(b5Override, 7, 7), null);
});

test('AI finds winning move and blocks opponent immediate win', () => {
  const bWin = createBoard();
  bWin[7][3] = WHITE;
  bWin[7][4] = WHITE;
  bWin[7][5] = WHITE;
  bWin[7][6] = WHITE;
  const moveWin = computeAiMove(bWin, WHITE, 'standard', 'hard');
  assert.equal(moveWin.r, 7);
  assert.ok(moveWin.c === 2 || moveWin.c === 7);

  const bBlock = createBoard();
  bBlock[5][4] = BLACK;
  bBlock[5][5] = BLACK;
  bBlock[5][6] = BLACK;
  bBlock[5][7] = BLACK;
  const moveBlock = computeAiMove(bBlock, WHITE, 'standard', 'medium');
  assert.equal(moveBlock.r, 5);
  assert.ok(moveBlock.c === 3 || moveBlock.c === 8);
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
    ws.waitFor = (pred, timeoutMs = 4000) => {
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

test('WebSocket room multiplayer lifecycle: create, join, moves, undo, win, rematch, spectator, reconnect', async () => {
  const port = 18089;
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
    const healthRes = await fetch(`http://localhost:${port}/api/health`);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    const p1 = await connectWs(`ws://localhost:${port}/ws`);
    p1.sendJson({
      type: 'create_room',
      name: '青衫客',
      playerToken: 'tok_test_p1',
      rule: 'renju',
      turnTime: 60,
      colorPref: 'black',
    });
    const created = await p1.waitFor((m) => m.type === 'room_joined');
    const roomCode = created.state.code;
    assert.equal(roomCode.length, 6);
    assert.equal(created.state.myColor, BLACK);
    assert.equal(created.state.phase, 'waiting');

    // API lookup confirms room exists and carries gameType
    const lookupRes = await fetch(`http://localhost:${port}/api/rooms/${roomCode}`);
    const lookup = await lookupRes.json();
    assert.equal(lookup.exists, true);
    assert.equal(lookup.rule, 'renju');
    assert.equal(lookup.gameType, 'gomoku');

    // Game hall live stats endpoint
    const statsRes = await fetch(`http://localhost:${port}/api/games/stats`);
    const statsJson = await statsRes.json();
    assert.equal(statsJson.stats.gomoku.rooms, 1);

    // Legacy /?room=CODE invite URL redirects cleanly to /games/gomoku/?room=CODE
    const redirRes = await fetch(`http://localhost:${port}/?room=${roomCode}`, { redirect: 'manual' });
    assert.equal(redirRes.status, 302);
    assert.equal(redirRes.headers.get('location'), `/games/gomoku/?room=${roomCode}`);

    // Verify /games/gomoku redirects once and /games/gomoku/ serves HTTP 200 directly
    const noSlashRes = await fetch(`http://localhost:${port}/games/gomoku`, { redirect: 'manual' });
    assert.equal(noSlashRes.status, 301);
    assert.equal(noSlashRes.headers.get('location'), '/games/gomoku/');
    const gomokuPageRes = await fetch(`http://localhost:${port}/games/gomoku/`, { redirect: 'manual' });
    assert.equal(gomokuPageRes.status, 200);
    const hallPageRes = await fetch(`http://localhost:${port}/`, { redirect: 'manual' });
    assert.equal(hallPageRes.status, 200);

    // Player 2 joins
    const p2 = await connectWs(`ws://localhost:${port}/ws`);
    p2.sendJson({
      type: 'join_room',
      code: roomCode,
      name: '听风者',
      playerToken: 'tok_test_p2',
    });
    const joined2 = await p2.waitFor((m) => m.type === 'room_joined');
    assert.equal(joined2.state.myColor, WHITE);
    assert.equal(joined2.state.phase, 'playing');

    // Out-of-turn move by white is rejected
    p2.sendJson({ type: 'place_stone', r: 7, c: 7 });
    const outOfTurnErr = await p2.waitFor((m) => m.type === 'error');
    assert.ok(outOfTurnErr.message.includes('轮到'));

    // Black moves, test undo approval flow
    p1.sendJson({ type: 'place_stone', r: 7, c: 7 });
    await p1.waitFor((m) => m.type === 'room_state' && m.state.moves.length === 1);
    p1.sendJson({ type: 'request_undo' });
    await p2.waitFor((m) => m.type === 'room_state' && m.state.pendingUndo !== null);
    p2.sendJson({ type: 'respond_undo', accept: true });
    const afterUndo = await p1.waitFor((m) => m.type === 'room_state' && m.meta?.event === 'undo_accepted');
    assert.equal(afterUndo.state.moves.length, 0);
    assert.equal(afterUndo.state.currentTurn, BLACK);

    // Spectator joins as 3rd client
    const spec = await connectWs(`ws://localhost:${port}/ws`);
    spec.sendJson({ type: 'join_room', code: roomCode, name: '观棋人', playerToken: 'tok_spec' });
    const specJoin = await spec.waitFor((m) => m.type === 'room_joined');
    assert.equal(specJoin.state.myRole, 'spectator');

    // Reconnect p1 with a fresh socket using same token -> restores black seat
    const p1Old = p1;
    const p1New = await connectWs(`ws://localhost:${port}/ws`);
    p1New.sendJson({ type: 'join_room', code: roomCode, name: '青衫客', playerToken: 'tok_test_p1' });
    const reconnected = await p1New.waitFor((m) => m.type === 'room_joined');
    assert.equal(reconnected.state.myColor, BLACK);
    p1Old.close();
    await new Promise((r) => setTimeout(r, 80));

    // Play quick 5-in-a-row win for Black
    const pairs = [
      [[7, 3], [8, 3]],
      [[7, 4], [8, 4]],
      [[7, 5], [8, 5]],
      [[7, 6], [8, 6]],
    ];
    for (const [[br, bc], [wr, wc]] of pairs) {
      p1New.sendJson({ type: 'place_stone', r: br, c: bc });
      await p2.waitFor((m) => m.type === 'room_state' && m.meta?.event === 'stone_placed' && m.meta.move.r === br && m.meta.move.c === bc);
      p2.sendJson({ type: 'place_stone', r: wr, c: wc });
      await p1New.waitFor((m) => m.type === 'room_state' && m.meta?.event === 'stone_placed' && m.meta.move.r === wr && m.meta.move.c === wc);
    }
    p1New.sendJson({ type: 'place_stone', r: 7, c: 7 });
    const gameOver = await p1New.waitFor((m) => m.type === 'room_state' && m.state.phase === 'finished');
    assert.equal(gameOver.state.winner, BLACK);
    assert.equal(gameOver.state.winLine.length, 5);
    assert.equal(gameOver.state.scores[BLACK], 1);

    // Rematch swaps colors automatically
    p1New.sendJson({ type: 'request_rematch' });
    p2.sendJson({ type: 'request_rematch' });
    const nextRound = await p1New.waitFor((m) => m.type === 'room_state' && m.meta?.event === 'game_start');
    assert.equal(nextRound.state.roundNumber, 2);
    assert.equal(nextRound.state.myColor, WHITE);
    assert.equal(nextRound.state.scores[WHITE], 1);

    // Chat broadcast check
    p2.sendJson({ type: 'chat', text: '请多指教', isPreset: true });
    const chatEvt = await spec.waitFor((m) => m.type === 'chat_message' && m.message.text === '请多指教');
    assert.equal(chatEvt.message.sender, '听风者');

    p1New.close();
    p2.close();
    spec.close();
  } finally {
    proc.kill('SIGTERM');
  }
});

test('SSE + HTTP POST fallback supports room creation and cross-transport play with WebSocket', async () => {
  const port = 19234;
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

  const abortCtrl = new AbortController();
  try {
    const sseEvents = [];
    const sseRes = await fetch(`http://localhost:${port}/api/events?token=tok_sse_host`, {
      signal: abortCtrl.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuf = '';
    const pump = (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuf += decoder.decode(value, { stream: true });
          const parts = sseBuf.split('\n\n');
          sseBuf = parts.pop() || '';
          for (const part of parts) {
            if (part.startsWith('data: ')) {
              sseEvents.push(JSON.parse(part.slice(6)));
            }
          }
        }
      } catch {
        // aborted on cleanup
      }
    })();

    // Host creates room over HTTP POST
    const createRes = await fetch(`http://localhost:${port}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'create_room',
        name: '云山客',
        playerToken: 'tok_sse_host',
        rule: 'standard',
        turnTime: 60,
        colorPref: 'black',
      }),
    });
    const createJson = await createRes.json();
    const roomJoined = createJson.events.find((e) => e.type === 'room_joined');
    assert.ok(roomJoined);
    const code = roomJoined.state.code;

    // Guest joins via WebSocket
    const guest = await connectWs(`ws://localhost:${port}/ws`);
    guest.sendJson({ type: 'join_room', code, name: '松间月', playerToken: 'tok_ws_guest' });
    await guest.waitFor((m) => m.type === 'room_joined' && m.state.phase === 'playing');

    // Host plays over HTTP POST, guest receives live over WS
    await fetch(`http://localhost:${port}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'place_stone',
        playerToken: 'tok_sse_host',
        r: 7,
        c: 7,
      }),
    });
    const wsMove = await guest.waitFor((m) => m.type === 'room_state' && m.state.moves.length === 1);
    assert.equal(wsMove.state.moves[0].r, 7);
    assert.equal(wsMove.state.moves[0].c, 7);

    // Guest plays over WS, host receives live over SSE
    guest.sendJson({ type: 'place_stone', r: 7, c: 8 });
    await new Promise((r) => setTimeout(r, 150));
    const sseSawMove = sseEvents.some((e) => e.type === 'room_state' && e.state.moves.length === 2);
    assert.equal(sseSawMove, true);

    guest.close();
    abortCtrl.abort();
    await pump;
  } finally {
    abortCtrl.abort();
    proc.kill('SIGTERM');
  }
});

