import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import {
  HAND_TYPES,
  createDeck,
  evaluateHand,
  compareHands,
  pickShowdownWinner,
  chooseAiAction,
} from '../public/js/zjh-engine.js';

const c = (r, s) => ({ r, s });

test('zjh deck has 52 unique cards', () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  const uniq = new Set(deck.map((x) => `${x.s}${x.r}`));
  assert.equal(uniq.size, 52);
});

test('zjh hand ranking hierarchy and a23High toggle', () => {
  const triple2 = [c(2, 'S'), c(2, 'H'), c(2, 'D')];
  const sfAKQ = [c(14, 'S'), c(13, 'S'), c(12, 'S')];
  const flushAKJ = [c(14, 'H'), c(13, 'H'), c(11, 'H')];
  const straightA23 = [c(14, 'S'), c(3, 'H'), c(2, 'D')];
  const straightKQJ = [c(13, 'S'), c(12, 'H'), c(11, 'D')];
  const straight432 = [c(4, 'S'), c(3, 'H'), c(2, 'D')];
  const pairAA3 = [c(14, 'S'), c(14, 'H'), c(3, 'D')];
  const highAK9 = [c(14, 'S'), c(13, 'H'), c(9, 'D')];

  assert.equal(evaluateHand(triple2).type, HAND_TYPES.TRIPLE);
  assert.equal(evaluateHand(sfAKQ).type, HAND_TYPES.STRAIGHT_FLUSH);
  assert.equal(evaluateHand(flushAKJ).type, HAND_TYPES.FLUSH);
  assert.equal(evaluateHand(straightA23).type, HAND_TYPES.STRAIGHT);
  assert.equal(evaluateHand(pairAA3).type, HAND_TYPES.PAIR);
  assert.equal(evaluateHand(highAK9).type, HAND_TYPES.HIGH);

  assert.ok(compareHands(triple2, sfAKQ) > 0);
  assert.ok(compareHands(sfAKQ, flushAKJ) > 0);
  assert.ok(compareHands(flushAKJ, straightKQJ) > 0);
  assert.ok(compareHands(straightKQJ, pairAA3) > 0);
  assert.ok(compareHands(pairAA3, highAK9) > 0);

  // Default: A23 is lowest straight (below 432)
  assert.ok(compareHands(straightA23, straight432, { a23High: false }) < 0);
  // Toggle: a23High=true puts A23 above KQJ
  assert.ok(compareHands(straightA23, straightKQJ, { a23High: true }) > 0);
});

test('zjh special 2-3-5 rule beats triples only when non-flush and enabled', () => {
  const s235 = [c(2, 'S'), c(3, 'H'), c(5, 'D')];
  const flush235 = [c(2, 'S'), c(3, 'S'), c(5, 'S')];
  const tripleA = [c(14, 'S'), c(14, 'H'), c(14, 'D')];
  const pair22 = [c(2, 'C'), c(2, 'H'), c(6, 'D')];

  assert.equal(evaluateHand(s235).is235, true);
  assert.equal(evaluateHand(flush235).is235, false);
  assert.ok(compareHands(s235, tripleA, { special235: true }) > 0);
  assert.ok(compareHands(tripleA, s235, { special235: true }) < 0);
  assert.ok(compareHands(s235, tripleA, { special235: false }) < 0);
  // 235 still loses to pair and flush
  assert.ok(compareHands(s235, pair22, { special235: true }) < 0);
  assert.ok(compareHands(s235, flush235, { special235: true }) < 0);

  // Multi-player showdown eliminates triple when both triple & 235 are present
  const winner = pickShowdownWinner(
    [
      { id: 'triple', cards: tripleA },
      { id: 's235', cards: s235 },
      { id: 'pair', cards: pair22 },
    ],
    { special235: true }
  );
  assert.equal(winner.id, 'pair');
});

test('zjh AI action produces valid choices with low chips and normal hands', () => {
  const actLowNoCmp = chooseAiAction({
    cards: [c(14, 'S'), c(14, 'H'), c(14, 'D')],
    seen: true,
    roundNum: 1,
    currentStake: 50,
    ante: 10,
    chips: 10,
    activeOpponents: [{ seatIdx: 1, seen: false, chips: 900 }],
    minCompareRound: 2,
  });
  assert.equal(actLowNoCmp.action, 'fold');

  const actLowCmp = chooseAiAction({
    cards: [c(14, 'S'), c(14, 'H'), c(14, 'D')],
    seen: true,
    roundNum: 2,
    currentStake: 50,
    ante: 10,
    chips: 10,
    activeOpponents: [{ seatIdx: 1, seen: false, chips: 900 }],
    minCompareRound: 2,
  });
  assert.equal(actLowCmp.action, 'compare');
  assert.equal(actLowCmp.targetSeat, 1);

  const actNormal = chooseAiAction({
    cards: [c(10, 'S'), c(10, 'H'), c(5, 'D')],
    seen: true,
    roundNum: 2,
    currentStake: 10,
    ante: 10,
    chips: 990,
    activeOpponents: [{ seatIdx: 1, seen: false, chips: 990 }],
    minCompareRound: 2,
  });
  assert.ok(['call', 'raise', 'compare', 'fold'].includes(actNormal.action));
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

test('ZJH multiplayer lifecycle: routes, AI fill, card privacy, look 2x, raise, private compare, fold & topup', async () => {
  const port = 19274;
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
    // Routes & redirects
    const pageRes = await fetch(`http://localhost:${port}/games/zjh/`, { redirect: 'manual' });
    assert.equal(pageRes.status, 200);
    const noSlash = await fetch(`http://localhost:${port}/games/zjh`, { redirect: 'manual' });
    assert.equal(noSlash.status, 301);
    assert.equal(noSlash.headers.get('location'), '/games/zjh/');

    // Create 3-player room (p1, p2, p3) with minCompareRound=1 so we can test private compare immediately
    const p1 = await connectWs(`ws://localhost:${port}/ws`);
    p1.sendJson({
      type: 'zjh_create_room',
      name: '赌侠甲',
      playerToken: 'zjh_p1',
      ante: 10,
      maxRounds: 10,
      minCompareRound: 1,
      special235: true,
      solo: false,
    });
    const created = await p1.waitFor((m) => m.type === 'zjh_joined');
    const code = created.state.code;
    assert.equal(created.state.phase, 'waiting');

    // Room summary, stats & legacy /?room= redirect
    const lookupRes = await fetch(`http://localhost:${port}/api/rooms/${code}`);
    const lookup = await lookupRes.json();
    assert.equal(lookup.gameType, 'zjh');
    const statsRes = await fetch(`http://localhost:${port}/api/games/stats`);
    const stats = await statsRes.json();
    assert.equal(stats.stats.zjh.rooms, 1);
    const redir = await fetch(`http://localhost:${port}/?room=${code}`, { redirect: 'manual' });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('location'), `/games/zjh/?room=${code}`);

    // p2 and p3 join
    const p2 = await connectWs(`ws://localhost:${port}/ws`);
    p2.sendJson({ type: 'zjh_join_room', code, name: '赌侠乙', playerToken: 'zjh_p2' });
    await p2.waitFor((m) => m.type === 'zjh_joined');

    const p3 = await connectWs(`ws://localhost:${port}/ws`);
    p3.sendJson({ type: 'zjh_join_room', code, name: '赌侠丙', playerToken: 'zjh_p3' });
    await p3.waitFor((m) => m.type === 'zjh_joined');

    // Start hand (dealer is 0, so first actor is seat 1 = p2)
    p1.sendJson({ type: 'zjh_start_hand' });
    const p1Start = await p1.waitFor((m) => m.type === 'zjh_state' && m.state.phase === 'playing');
    const p2Start = await p2.waitFor((m) => m.type === 'zjh_state' && m.state.phase === 'playing');
    const p3Start = await p3.waitFor((m) => m.type === 'zjh_state' && m.state.phase === 'playing');

    assert.equal(p2Start.state.pot, 30);
    assert.equal(p2Start.state.isMyTurn, true);
    // Strict card privacy: before looking, all cards (including self) are null
    for (const s of p2Start.state.seats.filter(Boolean)) {
      assert.equal(s.cards, null);
    }
    assert.equal(p1Start.state.seats[1].cards, null);
    assert.equal(p3Start.state.seats[0].cards, null);

    // p2 looks -> sees own cards, others still masked; callCost doubles from 10 to 20
    p2.sendJson({ type: 'zjh_look' });
    const p2Look = await p2.waitFor((m) => m.type === 'zjh_state' && m.state.seats[1].seen === true);
    const p1SeeLook = await p1.waitFor((m) => m.type === 'zjh_state' && m.state.seats[1].seen === true);
    assert.equal(p2Look.state.seats[1].cards.length, 3);
    assert.equal(p2Look.state.seats[0].cards, null);
    assert.equal(p2Look.state.callCost, 20);
    assert.equal(p1SeeLook.state.seats[1].cards, null);

    // p2 calls (seen -> pays 20, pot becomes 50)
    p2.sendJson({ type: 'zjh_call' });
    const p3Turn = await p3.waitFor((m) => m.type === 'zjh_state' && m.state.currentSeat === 2);
    assert.equal(p3Turn.state.pot, 50);
    assert.equal(p3Turn.state.seats[1].betTotal, 30);

    // p3 raises blind to stake=20 (pays 20, pot becomes 70)
    p3.sendJson({ type: 'zjh_raise', stake: 20 });
    const p1Turn = await p1.waitFor((m) => m.type === 'zjh_state' && m.state.currentSeat === 0);
    assert.equal(p1Turn.state.currentStake, 20);
    assert.equal(p1Turn.state.pot, 70);

    // p1 compares with p2 (private cards sent ONLY to p1 and p2; p3 receives nulls!)
    p1.sendJson({ type: 'zjh_compare', targetSeat: 1 });
    const p1Cmp = await p1.waitFor((m) => m.type === 'zjh_compare_result');
    const p2Cmp = await p2.waitFor((m) => m.type === 'zjh_compare_result');
    const p3Cmp = await p3.waitFor((m) => m.type === 'zjh_compare_result');
    assert.equal(p1Cmp.challengerCards.length, 3);
    assert.equal(p1Cmp.targetCards.length, 3);
    assert.equal(p2Cmp.challengerCards.length, 3);
    assert.equal(p2Cmp.targetCards.length, 3);
    assert.equal(p3Cmp.challengerCards, null);
    assert.equal(p3Cmp.targetCards, null);

    // Wait for post-compare state; active seat folds to finish hand and award pot
    const afterCmp = await p3.waitFor((m) => m.type === 'zjh_state' && m.state.seats.some((s) => s && s.status === 'lost'));
    const survivorSocket = afterCmp.state.currentSeat === 0 ? p1 : afterCmp.state.currentSeat === 1 ? p2 : p3;
    survivorSocket.sendJson({ type: 'zjh_fold' });
    const endState = await p1.waitFor((m) => m.type === 'zjh_state' && m.state.phase === 'finished');
    assert.ok(endState.state.result.potWon >= 90);

    // Test topup rejection when chips >= 500
    p1.sendJson({ type: 'zjh_topup' });
    const topupErr = await p1.waitFor((m) => m.type === 'zjh_error');
    assert.ok(topupErr.message.includes('500'));

    // Also test AI fill on a fresh room
    const soloClient = await connectWs(`ws://localhost:${port}/ws`);
    soloClient.sendJson({
      type: 'zjh_create_room',
      name: '独行客',
      playerToken: 'zjh_solo',
      ante: 10,
      solo: false,
    });
    await soloClient.waitFor((m) => m.type === 'zjh_joined');
    soloClient.sendJson({ type: 'zjh_fill_bots' });
    const filled = await soloClient.waitFor((m) => m.type === 'zjh_state' && m.state.phase === 'playing');
    assert.equal(filled.state.seats.filter(Boolean).length, 4);
    assert.equal(filled.state.seats.filter((s) => s && s.isBot).length, 3);

    // Close cleanly
    p1.close();
    p2.close();
    p3.close();
    soloClient.close();
  } finally {
    proc.kill('SIGTERM');
    await new Promise((resolve) => proc.once('exit', resolve));
  }
});
