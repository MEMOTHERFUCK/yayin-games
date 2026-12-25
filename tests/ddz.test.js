import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import {
  HAND_TYPES,
  createDeck,
  analyzeHand,
  analyzeAllHands,
  matchPlay,
  canBeatPlay,
  findHints,
  chooseDdzBid,
  chooseDdzPlay,
} from '../public/js/ddz-engine.js';

const c = (r, s = 'S') => ({ id: `${s}${r}`, r, s });

test('ddz deck has 54 unique cards including both jokers', () => {
  const deck = createDeck();
  assert.equal(deck.length, 54);
  assert.equal(new Set(deck.map((x) => x.id)).size, 54);
  assert.ok(deck.some((x) => x.r === 16));
  assert.ok(deck.some((x) => x.r === 17));
});

test('ddz analyzeHand detects all 14 hand types and rejects invalid sets', () => {
  assert.equal(analyzeHand([c(16, 'J'), c(17, 'J')]).type, HAND_TYPES.ROCKET);
  assert.equal(analyzeHand([c(8, 'S'), c(8, 'H'), c(8, 'D'), c(8, 'C')]).type, HAND_TYPES.BOMB);
  assert.equal(analyzeHand([c(3)]).type, HAND_TYPES.SINGLE);
  assert.equal(analyzeHand([c(4, 'S'), c(4, 'H')]).type, HAND_TYPES.PAIR);
  assert.equal(analyzeHand([c(5, 'S'), c(5, 'H'), c(5, 'D')]).type, HAND_TYPES.TRIPLE);
  assert.equal(analyzeHand([c(6, 'S'), c(6, 'H'), c(6, 'D'), c(9)]).type, HAND_TYPES.TRIPLE_ONE);
  assert.equal(analyzeHand([c(7, 'S'), c(7, 'H'), c(7, 'D'), c(9, 'S'), c(9, 'H')]).type, HAND_TYPES.TRIPLE_TWO);
  assert.equal(analyzeHand([c(3), c(4), c(5), c(6), c(7)]).type, HAND_TYPES.STRAIGHT);
  assert.equal(analyzeHand([c(10), c(11), c(12), c(13), c(14)]).type, HAND_TYPES.STRAIGHT);
  // Straight cannot include 2 (15)
  assert.equal(analyzeHand([c(11), c(12), c(13), c(14), c(15)]), null);
  assert.equal(analyzeHand([c(3, 'S'), c(3, 'H'), c(4, 'S'), c(4, 'H'), c(5, 'S'), c(5, 'H')]).type, HAND_TYPES.DOUBLE_STRAIGHT);
  assert.equal(analyzeHand([c(3, 'S'), c(3, 'H'), c(3, 'D'), c(4, 'S'), c(4, 'H'), c(4, 'D')]).type, HAND_TYPES.PLANE);
  assert.equal(
    analyzeHand([c(3, 'S'), c(3, 'H'), c(3, 'D'), c(4, 'S'), c(4, 'H'), c(4, 'D'), c(9), c(10)]).type,
    HAND_TYPES.PLANE_ONE
  );
  assert.equal(
    analyzeHand([c(3, 'S'), c(3, 'H'), c(3, 'D'), c(4, 'S'), c(4, 'H'), c(4, 'D'), c(9, 'S'), c(9, 'H'), c(10, 'S'), c(10, 'H')]).type,
    HAND_TYPES.PLANE_TWO
  );
  assert.equal(
    analyzeHand([c(8, 'S'), c(8, 'H'), c(8, 'D'), c(8, 'C'), c(3), c(5)]).type,
    HAND_TYPES.FOUR_TWO_SINGLE
  );
  assert.equal(
    analyzeHand([c(8, 'S'), c(8, 'H'), c(8, 'D'), c(8, 'C'), c(3, 'S'), c(3, 'H'), c(5, 'S'), c(5, 'H')]).type,
    HAND_TYPES.FOUR_TWO_PAIR
  );
  // Ambiguous 44445555 supports both plane_one and four_two_pair
  const amb = analyzeAllHands([c(4, 'S'), c(4, 'H'), c(4, 'D'), c(4, 'C'), c(5, 'S'), c(5, 'H'), c(5, 'D'), c(5, 'C')]);
  const ambTypes = new Set(amb.map((x) => x.type));
  assert.ok(ambTypes.has(HAND_TYPES.PLANE_ONE));
  assert.ok(ambTypes.has(HAND_TYPES.FOUR_TWO_PAIR));
});

test('ddz canBeatPlay, matchPlay, findHints and AI decisions work cleanly', () => {
  const prevStraight = analyzeHand([c(3), c(4), c(5), c(6), c(7)]);
  const higherStraight = analyzeHand([c(4), c(5), c(6), c(7), c(8)]);
  const bomb3 = analyzeHand([c(3, 'S'), c(3, 'H'), c(3, 'D'), c(3, 'C')]);
  const bomb4 = analyzeHand([c(4, 'S'), c(4, 'H'), c(4, 'D'), c(4, 'C')]);
  const rocket = analyzeHand([c(16, 'J'), c(17, 'J')]);

  assert.equal(canBeatPlay(prevStraight, higherStraight), true);
  assert.equal(canBeatPlay(higherStraight, prevStraight), false);
  assert.equal(canBeatPlay(prevStraight, bomb3), true);
  assert.equal(canBeatPlay(bomb3, bomb4), true);
  assert.equal(canBeatPlay(bomb4, rocket), true);
  assert.equal(canBeatPlay(rocket, bomb4), false);

  const hand = [c(5), c(6), c(7), c(8), c(9), c(15, 'S'), c(16, 'J'), c(17, 'J')];
  const hints = findHints(hand, prevStraight);
  assert.ok(hints.some((h) => h.analysis.type === HAND_TYPES.STRAIGHT));
  assert.ok(hints.some((h) => h.analysis.type === HAND_TYPES.ROCKET));

  const bidStrong = chooseDdzBid({ hand: [c(17, 'J'), c(16, 'J'), c(15, 'S'), c(15, 'H'), c(15, 'D')], highestBid: 0 });
  assert.equal(bidStrong, 3);

  // Teammate cooperation: farmer passes when teammate just led a strong card
  const farmerMove = chooseDdzPlay({
    hand: [c(15, 'S'), c(10, 'H'), c(8, 'D'), c(5, 'C'), c(4, 'S')],
    seatIdx: 2,
    landlordIdx: 0,
    lastPlay: { seatIdx: 1, cards: [c(14, 'S')], analysis: analyzeHand([c(14, 'S')]) },
    seatCardCounts: [10, 6, 5],
  });
  assert.equal(farmerMove.action, 'pass');

  // Finishing play in one move
  const winPlay = matchPlay([c(15, 'S')], analyzeHand([c(14, 'H')]));
  assert.equal(winPlay.type, HAND_TYPES.SINGLE);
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

test('DDZ multiplayer lifecycle: routes, privacy masking, bidding, bottom cards, play/pass & AI fill', async () => {
  const port = 19284;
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
    const pageRes = await fetch(`http://localhost:${port}/games/doudizhu/`, { redirect: 'manual' });
    assert.equal(pageRes.status, 200);
    const noSlash = await fetch(`http://localhost:${port}/games/doudizhu`, { redirect: 'manual' });
    assert.equal(noSlash.status, 301);
    assert.equal(noSlash.headers.get('location'), '/games/doudizhu/');

    const p1 = await connectWs(`ws://localhost:${port}/ws`);
    p1.sendJson({ type: 'ddz_create_room', name: '地主甲', playerToken: 'ddz_p1', ante: 10, maxMulti: 64 });
    const created = await p1.waitFor((m) => m.type === 'ddz_joined');
    const code = created.state.code;

    const lookupRes = await fetch(`http://localhost:${port}/api/rooms/${code}`);
    const lookup = await lookupRes.json();
    assert.equal(lookup.gameType, 'doudizhu');
    const redir = await fetch(`http://localhost:${port}/?room=${code}`, { redirect: 'manual' });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('location'), `/games/doudizhu/?room=${code}`);

    const p2 = await connectWs(`ws://localhost:${port}/ws`);
    p2.sendJson({ type: 'ddz_join_room', code, name: '农民乙', playerToken: 'ddz_p2' });
    await p2.waitFor((m) => m.type === 'ddz_joined');

    const p3 = await connectWs(`ws://localhost:${port}/ws`);
    p3.sendJson({ type: 'ddz_join_room', code, name: '农民丙', playerToken: 'ddz_p3' });
    await p3.waitFor((m) => m.type === 'ddz_joined');

    p1.sendJson({ type: 'ddz_start_hand' });
    const s1 = await p1.waitFor((m) => m.type === 'ddz_state' && m.state.phase === 'bidding');
    const s2 = await p2.waitFor((m) => m.type === 'ddz_state' && m.state.phase === 'bidding');
    const s3 = await p3.waitFor((m) => m.type === 'ddz_state' && m.state.phase === 'bidding');

    // Privacy check: each sees own 17 cards, opponents null, bottom cards null
    assert.equal(s1.state.seats[0].cards.length, 17);
    assert.equal(s1.state.seats[1].cards, null);
    assert.equal(s1.state.seats[2].cards, null);
    assert.equal(s1.state.landlordCards, null);
    assert.equal(s2.state.seats[1].cards.length, 17);
    assert.equal(s3.state.seats[2].cards.length, 17);

    // Seat 0 bids 3 immediately -> becomes landlord with 20 cards and revealed bottom cards
    p1.sendJson({ type: 'ddz_bid', bid: 3 });
    const play1 = await p1.waitFor((m) => m.type === 'ddz_state' && m.state.phase === 'playing');
    const play2 = await p2.waitFor((m) => m.type === 'ddz_state' && m.state.phase === 'playing');
    assert.equal(play1.state.landlordIdx, 0);
    assert.equal(play1.state.seats[0].cards.length, 20);
    assert.equal(play1.state.landlordCards.length, 3);
    assert.equal(play1.state.multiplier, 3);
    assert.equal(play2.state.seats[0].cards, null);

    // Landlord plays lowest single card; farmer 1 cannot pass illegally before landlord plays (checked implicitly), then passes!
    const lowCard = play1.state.seats[0].cards[play1.state.seats[0].cards.length - 1];
    p1.sendJson({ type: 'ddz_play', cardIds: [lowCard.id] });
    const turn2 = await p2.waitFor((m) => m.type === 'ddz_state' && m.state.currentSeat === 1);
    assert.equal(turn2.state.seats[0].cardCount, 19);
    assert.equal(turn2.state.canPass, true);

    p2.sendJson({ type: 'ddz_pass' });
    await p3.waitFor((m) => m.type === 'ddz_state' && m.state.currentSeat === 2);
    p3.sendJson({ type: 'ddz_pass' });
    // After 2 passes, trick resets and landlord leads freely (canPass=false)
    const backTo1 = await p1.waitFor((m) => m.type === 'ddz_state' && m.state.currentSeat === 0);
    assert.equal(backTo1.state.lastPlay, null);
    assert.equal(backTo1.state.canPass, false);

    // Also test AI auto-fill room
    const solo = await connectWs(`ws://localhost:${port}/ws`);
    solo.sendJson({ type: 'ddz_create_room', name: '孤侠', playerToken: 'ddz_solo', solo: true });
    const soloJoined = await solo.waitFor((m) => m.type === 'ddz_joined');
    assert.equal(soloJoined.state.phase, 'bidding');
    assert.equal(soloJoined.state.seats.filter((s) => s && s.isBot).length, 2);

    // Top-up rejected when score >= 200
    p1.sendJson({ type: 'ddz_topup' });
    const topupErr = await p1.waitFor((m) => m.type === 'ddz_error');
    assert.ok(topupErr.message.includes('200'));

    p1.close();
    p2.close();
    p3.close();
    solo.close();
  } finally {
    proc.kill('SIGTERM');
    await new Promise((resolve) => proc.once('exit', resolve));
  }
});
