import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import {
  GENERALS,
  buildStandardDeck,
  calcDistance,
  getAttackRange,
  getRolesForMode,
} from '../public/js/sgs-data.js';

test('SGS standard set has all 25 generals (7 Wei, 7 Shu, 8 Wu, 3 Qun) and 108 unique cards', () => {
  assert.equal(GENERALS.length, 25);
  assert.equal(GENERALS.filter((g) => g.faction === 'wei').length, 7);
  assert.equal(GENERALS.filter((g) => g.faction === 'shu').length, 7);
  assert.equal(GENERALS.filter((g) => g.faction === 'wu').length, 8);
  assert.equal(GENERALS.filter((g) => g.faction === 'qun').length, 3);

  const deck = buildStandardDeck();
  assert.equal(deck.length, 108);
  assert.equal(new Set(deck.map((c) => c.id)).size, 108);
});

test('SGS distance calculation accounts for +1/-1 horses, Ma Chao mashu, and weapon range', () => {
  const seats = [
    { seat: 0, alive: true, generalId: 'machao', equip: { weapon: { key: 'qilin' }, minusHorse: null, plusHorse: null } },
    { seat: 1, alive: true, generalId: 'caocao', equip: { weapon: null, minusHorse: null, plusHorse: { key: 'dilu' } } },
    { seat: 2, alive: true, generalId: 'sunquan', equip: { weapon: null, minusHorse: null, plusHorse: null } },
    { seat: 3, alive: true, generalId: 'lvbu', equip: { weapon: null, minusHorse: null, plusHorse: null } },
  ];
  // 0->2 raw dist=2, mashu -1 => 1
  assert.equal(calcDistance(seats, 0, 2), 1);
  // 2->1 raw dist=1, dilu +1 => 2
  assert.equal(calcDistance(seats, 2, 1), 2);
  // 0 weapon qilin => range 5
  assert.equal(getAttackRange(seats[0]), 5);
  assert.equal(getRolesForMode('id5').length, 5);
  assert.equal(getRolesForMode('id8').length, 8);
});

function waitForMsg(ws, predicate, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WS message'));
    }, timeoutMs);
    function onMsg(raw) {
      const data = JSON.parse(raw.toString());
      if (predicate(data)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(data);
      }
    }
    ws.on('message', onMsg);
  });
}

test('SGS multiplayer WS lifecycle: routes, 5p identity room, AI fill, hero pick, battle start & chat', async () => {
  const port = 18975;
  const child = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server start timeout')), 5000);
    child.stdout.on('data', (d) => {
      if (d.toString().includes('已启动')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('exit', (code) => reject(new Error(`Server exited early: ${code}`)));
  });

  let ws1;
  let ws2;
  try {
    const pageRes = await fetch(`http://127.0.0.1:${port}/games/sgs/`);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.ok(html.includes('三国杀'));

    ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws1.once('open', r));

    const pickP = waitForMsg(ws1, (m) => m.type === 'sgs_state' && m.state.phase === 'pick_hero');
    ws1.send(JSON.stringify({
      type: 'sgs_create_room',
      name: '刘皇叔',
      mode: 'id5',
      autoStart: true,
      playerToken: 'tok_sgs_1',
    }));
    const pickState = await pickP;
    const roomCode = pickState.state.code;
    assert.equal(pickState.state.seats.filter(Boolean).length, 5);
    assert.ok(Array.isArray(pickState.state.seats[0].pickChoices));
    assert.ok(pickState.state.seats[0].pickChoices.length >= 3);

    // Room summary API
    const sumRes = await fetch(`http://127.0.0.1:${port}/api/rooms/${roomCode}`);
    assert.equal(sumRes.status, 200);
    const sum = await sumRes.json();
    assert.equal(sum.gameType, 'sgs');

    // Pick hero -> battle starts automatically since 4 bots already picked
    const playP = waitForMsg(ws1, (m) => m.type === 'sgs_state' && m.state.phase === 'playing');
    ws1.send(JSON.stringify({
      type: 'sgs_pick_hero',
      generalId: pickState.state.seats[0].pickChoices[0],
      playerToken: 'tok_sgs_1',
    }));
    const playing = await playP;
    assert.ok(playing.state.seats[0].hand.length >= 3);
    assert.ok(Array.isArray(playing.state.tableCards));
    // Privacy: opponent hand should be null
    assert.equal(playing.state.seats[1].hand, null);

    // Second player joins and takes over an AI seat
    ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws2.once('open', r));
    const joinedP = waitForMsg(ws2, (m) => m.type === 'sgs_state' && m.state.mySeat >= 1);
    ws2.send(JSON.stringify({
      type: 'sgs_join_room',
      roomCode,
      name: '曹孟德',
      playerToken: 'tok_sgs_2',
    }));
    const joined = await joinedP;
    assert.ok(joined.state.mySeat >= 1);

    // Chat broadcast
    const chatP = waitForMsg(ws2, (m) => m.type === 'sgs_chat_message' && m.message.text === '杀！');
    ws1.send(JSON.stringify({ type: 'sgs_chat', text: '杀！', playerToken: 'tok_sgs_1' }));
    await chatP;
  } finally {
    ws1?.close();
    ws2?.close();
    child.kill('SIGTERM');
  }
});
