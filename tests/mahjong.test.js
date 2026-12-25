import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import {
  createDeck,
  isStandardWin,
  isSevenPairs,
  isThirteenOrphans,
  canWin,
  getWinningWaits,
  scoreWinningHand,
  chooseAiDiscard,
  chooseAiClaim,
} from '../public/js/mahjong-engine.js';

test('deck sizing supports 136 tiles with honors and 108 tiles without honors', () => {
  assert.equal(createDeck({ withHonors: true }).length, 136);
  assert.equal(createDeck({ withHonors: false }).length, 108);
});

test('canWin detects standard 4 melds + 1 pair, seven pairs, and thirteen orphans', () => {
  // Standard: 1m2m3m 4p5p6p 7s8s9s 1z1z1z 5z5z
  const std = ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '1z', '1z', '1z', '5z', '5z'];
  assert.equal(isStandardWin(std), true);
  assert.equal(canWin(std), true);

  // Seven pairs (including luxury with 4 of a kind)
  const seven = ['1m', '1m', '3m', '3m', '5p', '5p', '7s', '7s', '1z', '1z', '2z', '2z', '5z', '5z'];
  assert.equal(isSevenPairs(seven, 0), 'normal');
  const lux = ['1m', '1m', '1m', '1m', '5p', '5p', '7s', '7s', '1z', '1z', '2z', '2z', '5z', '5z'];
  assert.equal(isSevenPairs(lux, 0), 'luxury');
  assert.equal(isSevenPairs(seven, 1), false);

  // Thirteen orphans
  const orphans = ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z', '7z'];
  assert.equal(isThirteenOrphans(orphans, 0), true);
  assert.equal(canWin(orphans, [], { withHonors: true }), true);

  // Invalid hand
  const bad = ['1m', '2m', '4m', '6p', '8p', '1s', '3s', '5s', '7s', '9s', '1z', '2z', '3z', '4z'];
  assert.equal(canWin(bad), false);
});

test('wildcard tile completes standard, seven-pairs, and thirteen-orphans hands', () => {
  const options = { withHonors: true, allowSevenPairs: true, wildcardTile: '5s' };
  const standard = ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2z', '2z', '2z', '1m', '5s'];
  const sevenPairs = ['1m', '1m', '3m', '3m', '5p', '5p', '7s', '7s', '1z', '1z', '2z', '2z', '5z', '5s'];
  const orphans = ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z', '5s'];

  assert.equal(canWin(standard, [], options), true);
  assert.equal(canWin(sevenPairs, [], options), true);
  assert.equal(canWin(orphans, [], options), true);
  assert.ok(getWinningWaits(standard.slice(0, 13), [], options).length > 0);
  const scored = scoreWinningHand({ concealedTiles: sevenPairs, melds: [], winType: 'zimo', options });
  assert.ok(scored.tags.some((tag) => tag.label === '七对'));
  assert.ok(scored.tags.some((tag) => tag.label === '癞子'));
});

test('getWinningWaits and scoreWinningHand compute waits and fans accurately', () => {
  const tenpai = ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '2m', '2m', '3m', '4m'];
  // Wait on 2m/5m etc. Check pure suit detection
  const waits = getWinningWaits(['2m', '2m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '9m', '1m', '1m']);
  assert.ok(waits.includes('9m') || waits.includes('1m'));

  const qingyise = scoreWinningHand({
    concealedTiles: ['1m', '1m', '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '8m', '8m', '9m', '9m'],
    melds: [],
    winType: 'zimo',
    options: { withHonors: true, allowSevenPairs: true },
  });
  assert.ok(qingyise.tags.some((t) => t.label === '清一色'));
  assert.ok(qingyise.tags.some((t) => t.label === '自摸'));
  assert.ok(qingyise.score >= 6);
});

test('AI prefers Hu claim and keeps winning structure when discarding', () => {
  const hand = ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2z', '2z', '2z', '5z', '1z'];
  // 1z is totally isolated while 5z is lone; should discard an honor (1z or 5z), not break a sequence
  const d = chooseAiDiscard(hand, [], ['1z', '1z', '1z'], { withHonors: true });
  assert.equal(d, '1z');

  // Always claim Hu when available
  assert.equal(chooseAiClaim(['1m', '1m'], [], '1m', ['hu', 'peng'], []), 'hu');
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
    ws.waitFor = (pred, timeoutMs = 6000) => {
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

test('Mahjong room supports friend room + AI bot auto-fill, privacy masking, discard & bot turns', async () => {
  const port = 19244;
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
    // 1. Verify /games/mahjong/ serves HTTP 200 directly
    const mjPage = await fetch(`http://localhost:${port}/games/mahjong/`, { redirect: 'manual' });
    assert.equal(mjPage.status, 200);
    const noSlash = await fetch(`http://localhost:${port}/games/mahjong`, { redirect: 'manual' });
    assert.equal(noSlash.status, 301);
    assert.equal(noSlash.headers.get('location'), '/games/mahjong/');

    const p1 = await connectWs(`ws://localhost:${port}/ws`);
    p1.sendJson({
      type: 'mj_create_room',
      name: '东家玩家',
      playerToken: 'mj_p1',
      withHonors: true,
      allowDianpao: true,
      solo: false,
    });
    const created = await p1.waitFor((m) => m.type === 'mj_joined');
    const code = created.state.code;
    assert.equal(created.state.phase, 'waiting');
    assert.equal(created.state.seats[0].name, '东家玩家');

    // Room API & Stats recognize mahjong
    const lookupRes = await fetch(`http://localhost:${port}/api/rooms/${code}`);
    const lookup = await lookupRes.json();
    assert.equal(lookup.gameType, 'mahjong');
    assert.equal(lookup.humanCount, 1);

    const statsRes = await fetch(`http://localhost:${port}/api/games/stats`);
    const stats = await statsRes.json();
    assert.equal(stats.stats.mahjong.rooms, 1);

    // 2. Host fills remaining 3 seats with AI bots and starts immediately!
    p1.sendJson({ type: 'mj_fill_bots' });
    const started = await p1.waitFor((m) => m.type === 'mj_state' && m.state.phase === 'playing');
    assert.equal(started.state.seats.filter((s) => s.isBot).length, 3);
    assert.equal(started.state.seats[0].hand.length, 14);
    // Privacy: opponent concealed hands MUST be masked as null
    assert.equal(started.state.seats[1].hand, null);
    assert.equal(started.state.seats[1].handCount, 13);

    // 3. Player 1 holds/chooses a tile (test duplicate rapid discards -> only 1 tile should ever be removed!)
    const counts = new Map();
    for (const t of started.state.seats[0].hand) counts.set(t, (counts.get(t) || 0) + 1);
    const tileToDiscard =
      [...counts.entries()].find(([, cnt]) => cnt >= 2)?.[0] || started.state.seats[0].hand[0];
    const initialCount = counts.get(tileToDiscard);

    // Rapid double discard (simulating fast click + dblclick)
    p1.sendJson({ type: 'mj_discard', tile: tileToDiscard });
    p1.sendJson({ type: 'mj_discard', tile: tileToDiscard });
    const afterP1 = await p1.waitFor(
      (m) => m.type === 'mj_state' && m.meta?.event === 'tile_discarded' && m.meta.seatIdx === 0
    );
    assert.equal(afterP1.state.seats[0].discards.length, 1);
    assert.equal(afterP1.state.seats[0].hand.length, 13);
    assert.equal(
      afterP1.state.seats[0].hand.filter((t) => t === tileToDiscard).length,
      initialCount - 1
    );

    // Wait for AI bot(s) to automatically play a discard
    const botMoved = await p1.waitFor(
      (m) => m.type === 'mj_state' && m.meta?.event === 'tile_discarded' && m.meta.seatIdx !== 0,
      5000
    );
    assert.ok(botMoved.state.seats[botMoved.meta.seatIdx].discards.length >= 1);
    // Double check player 0 still only has 1 discard after bot responds
    assert.equal(botMoved.state.seats[0].discards.length, 1);

    // 4. Late human joins mid-game as spectator and takes over an AI seat!
    const p2 = await connectWs(`ws://localhost:${port}/ws`);
    p2.sendJson({ type: 'mj_join_room', code, name: '半路雀友', playerToken: 'mj_p2' });
    const p2Join = await p2.waitFor((m) => m.type === 'mj_joined');
    assert.equal(p2Join.state.myRole, 'spectator');
    assert.equal(p2Join.state.hasBotSeat, true);

    p2.sendJson({ type: 'mj_take_bot_seat' });
    const tookSeat = await p2.waitFor((m) => m.type === 'mj_state' && m.state.myRole === 'player');
    assert.ok(tookSeat.state.mySeatIdx >= 1);
    assert.ok(Array.isArray(tookSeat.state.seats[tookSeat.state.mySeatIdx].hand));

    // Legacy /?room=CODE redirects cleanly to /games/mahjong/?room=CODE
    const redir = await fetch(`http://localhost:${port}/?room=${code}`, { redirect: 'manual' });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('location'), `/games/mahjong/?room=${code}`);

    p1.close();
    p2.close();
  } finally {
    proc.kill('SIGTERM');
  }
});
