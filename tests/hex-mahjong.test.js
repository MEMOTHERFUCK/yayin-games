import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { createHexMahjongManager } from '../server/hex-mahjong-server.js';
import { chooseAiDiscard } from '../public/js/mahjong-engine.js';

function createSoloGame(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const messages = [];
  const client = {};
  const manager = createHexMahjongManager({
    roomsMap: new Map(),
    generateRoomCode: () => 'HEX123',
    sanitizeText: (value) => String(value || ''),
    normalizeRoomCode: (value) => String(value || '').toUpperCase(),
    replyDirect: (_, message) => messages.push(message),
    sendToClient: (_, message) => messages.push(message),
    isClientConnected: () => true,
  });
  const send = (message) => manager.handleMessage(client, message);
  send({ type: 'hx_create_room', playerToken: 'hex_regression', name: '测试玩家', solo: true });
  const room = manager.rooms.get('HEX123');
  send({ type: 'hx_choose_hex', stage: 1, candidateIndex: 0 });
  room.hexCity = { id: 'self_draw', name: '只许自摸' };
  room.rules.wildcardTile = null;
  room.rules.allowDianpao = false;
  const state = () => messages.findLast((message) => message.type === 'hx_state').state;
  return { room, send, state, messages };
}

test('Hex Mahjong offers optional flower replacement and keeps replacement winds playable', (t) => {
  const { room, send, state } = createSoloGame(t);
  room.hexCity = { id: 'flowers', name: '风牌补花' };
  const seat = room.seats[0];
  seat.hand = ['1m', '2m', '4m', '6m', '8m', '1p', '3p', '5p', '7p', '9p', '2s', '4s', '6s', '1z'];
  seat.flowers = [];
  room.wall = ['9s', '3z'];
  const originalCount = seat.hand.length;
  send({ type: 'hx_replace_flower', tile: '1z' });
  assert.deepEqual(seat.flowers, ['1z']);
  assert.equal(seat.hand.length, originalCount);
  assert.equal(seat.lastDrawn, '3z');
  assert.ok(seat.hand.includes('3z'));
  assert.deepEqual(state().myActions.flowers, ['3z']);
  assert.equal(state().currentSeat, 0);
  assert.equal(state().turnPhase, 'discard');
  send({ type: 'hx_replace_flower', tile: '3z' });
  assert.deepEqual(seat.flowers, ['1z', '3z']);
  assert.equal(seat.hand.length, originalCount);
  assert.equal(seat.lastDrawn, '9s');
  assert.deepEqual(state().myActions.flowers, []);
});

test('Hex Mahjong allows discarding a wind without converting it to a flower', (t) => {
  const { room, send } = createSoloGame(t);
  room.hexCity = { id: 'flowers', name: '风牌补花' };
  const seat = room.seats[0];
  seat.hand[0] = '2z';
  seat.flowers = [];
  send({ type: 'hx_discard', tile: '2z' });
  assert.equal(seat.discards.at(-1).tile, '2z');
  assert.deepEqual(seat.flowers, []);
});

test('Hex Mahjong rejects flower replacement outside the current turn and city', (t) => {
  const { room, send } = createSoloGame(t);
  const seat = room.seats[0];
  seat.hand[0] = '1z';
  const hand = seat.hand.slice();
  const wall = room.wall.slice();
  send({ type: 'hx_replace_flower', tile: '1z' });
  assert.deepEqual(seat.hand, hand);
  room.hexCity = { id: 'flowers' };
  room.currentSeat = 2;
  send({ type: 'hx_replace_flower', tile: '1z' });
  assert.deepEqual(seat.hand, hand);
  assert.deepEqual(room.wall, wall);
});

test('Hex Mahjong keeps a newly drawn wind until the player chooses an action', (t) => {
  const { room, send, state } = createSoloGame(t);
  room.hexCity = { id: 'flowers' };
  room.currentSeat = 1;
  room.turnPhase = 'claim';
  room.seats[0].hand = ['1m', '2m', '4m', '6m', '8m', '1p', '3p', '5p', '7p', '9p', '2s', '4s', '6s'];
  room.seats[0].flowers = [];
  room.wall = ['9s', '4z'];
  room.pendingClaims = { sourceSeat: 1, tile: '8p', map: { 0: { options: ['peng'], response: null } } };
  send({ type: 'hx_claim', action: 'pass' });
  assert.equal(room.currentSeat, 0);
  assert.equal(room.seats[0].lastDrawn, '4z');
  assert.ok(room.seats[0].hand.includes('4z'));
  assert.deepEqual(room.seats[0].flowers, []);
  assert.deepEqual(state().myActions.flowers, ['4z']);
});

test('Hex Mahjong resumes the peng player with a valid hand after an inserted discard', (t) => {
  const { room, send } = createSoloGame(t);
  room.turnPhase = 'claim';
  room.currentSeat = 3;
  room.seats[0].hand = ['5p', '5p', '1m', '2m', '4m', '6m', '8m', '1p', '3p', '7p', '9p', '2s', '4s'];
  room.seats[1].hexes = [{ id: 'peng_queue', pool: 'passive', used: false }];
  room.seats[1].hand = ['1m', '3m', '5m', '7m', '9m', '2p', '4p', '6p', '8p', '1s', '3s', '5s', '7s'];
  room.wall = ['9s', '8s', '6s'];
  room.pendingClaims = { sourceSeat: 3, tile: '5p', map: { 0: { options: ['peng'], response: null } } };
  send({ type: 'hx_claim', action: 'peng' });
  assert.equal(room.turnPhase, 'peng_queue');
  for (let step = 0; step < 10 && room.pengQueue; step += 1) t.mock.timers.tick(1000);
  assert.equal(room.pengQueue, null);
  assert.equal(room.currentSeat, 0);
  assert.equal(room.turnPhase, 'discard');
  assert.equal(room.seats[0].hand.length, 11);
  send({ type: 'hx_discard', tile: room.seats[0].hand[0] });
  assert.equal(room.seats[0].hand.length, 10);
});

test('Hex Mahjong solo play proceeds beyond the seventh player discard and the west bot turn', (t) => {
  let seed = 12345;
  t.mock.method(Math, 'random', () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  });
  const { room, send, state, messages } = createSoloGame(t);
  let westPlayedAfterSeventh = false;
  for (let step = 0; step < 500 && room.phase === 'playing'; step += 1) {
    if (room.hexSelection) {
      const selection = room.hexSelection;
      const index = selection.candidates[0].findIndex((candidate) => candidate.id !== 'peng_queue');
      send({ type: 'hx_choose_hex', stage: selection.stage, candidateIndex: Math.max(0, index) });
    } else if (['claim', 'rob_kong'].includes(state().myActions?.kind)) {
      send({ type: 'hx_claim', action: 'pass' });
    } else if (room.currentSeat === 0 && room.turnPhase === 'discard') {
      send({ type: 'hx_discard', tile: chooseAiDiscard(room.seats[0].hand, room.seats[0].melds, [], room.rules) });
    }
    t.mock.timers.tick(1000);
    if (room.seats[0].discards.length >= 7 && messages.some((message) =>
      message.meta?.event === 'tile_discarded' && message.meta.seatIdx === 2 && message.state.seats[0].discards.length >= 7
    )) {
      westPlayedAfterSeventh = true;
      break;
    }
  }
  assert.ok(room.seats[0].discards.length >= 7);
  assert.equal(westPlayedAfterSeventh, true);
});

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString());
      const index = waiters.findIndex(({ predicate }) => predicate(message));
      if (index >= 0) {
        const [{ resolve: done }] = waiters.splice(index, 1);
        done(message);
      } else {
        queue.push(message);
      }
    });
    ws.waitFor = (predicate, timeoutMs = 6000) => {
      const queued = queue.findIndex(predicate);
      if (queued >= 0) return Promise.resolve(queue.splice(queued, 1)[0]);
      return new Promise((done, fail) => {
        const timer = setTimeout(() => fail(new Error('WebSocket wait timed out')), timeoutMs);
        waiters.push({
          predicate,
          resolve: (message) => {
            clearTimeout(timer);
            done(message);
          },
        });
      });
    };
    ws.sendJson = (message) => ws.send(JSON.stringify(message));
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('Hex Mahjong has an independent room and the first augment selection gate', async () => {
  const port = 19245;
  const server = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Hex Mahjong server failed to start')), 5000);
    server.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('已启动')) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.on('exit', (code) => reject(new Error(`Server exited early: ${code}`)));
  });

  const client = await connectWs(`ws://localhost:${port}/ws`);
  try {
    const page = await fetch(`http://localhost:${port}/games/hex-mahjong/`);
    assert.equal(page.status, 200);

    client.sendJson({
      type: 'hx_create_room',
      playerToken: 'hex_test_player',
      name: '海克斯测试者',
      solo: true,
    });
    const joined = await client.waitFor((message) => message.type === 'hx_joined');
    assert.equal(joined.state.gameType, 'hex-mahjong');
    assert.equal(joined.state.phase, 'playing');
    assert.equal(joined.state.seats.filter((seat) => seat?.isBot).length, 3);
    assert.ok(joined.state.hex.city);
    assert.ok(['laizi', 'flowers', 'self_draw'].includes(joined.state.hex.city.id));
    if (joined.state.hex.city.id === 'laizi') assert.equal(joined.state.rules.wildcardTile, joined.state.hex.city.tile);
    if (joined.state.hex.city.id === 'self_draw') assert.equal(joined.state.rules.allowDianpao, false);
    assert.equal(joined.state.hex.selection.stage, 1);
    assert.equal(joined.state.hex.selection.candidates.length, 3);
    assert.equal(joined.state.seats[1].hand, null);

    const swapIndex = joined.state.hex.selection.candidates.findIndex((candidate) => candidate.id === 'single_swap');
    client.sendJson({ type: 'hx_choose_hex', stage: 1, candidateIndex: swapIndex });
    const resumed = await client.waitFor((message) => message.type === 'hx_state' && message.state.hex.selection === null);
    assert.equal(resumed.state.seats[0].hexes.length, 1);
    assert.equal(resumed.state.hex.turnCount, 1);

    client.sendJson({ type: 'hx_use_hex', hexId: 'single_swap', tile: resumed.state.seats[0].hand[0] });
    const swapped = await client.waitFor(
      (message) => message.type === 'hx_state' && message.meta?.event === 'hex_effect',
    );
    assert.equal(swapped.state.seats[0].hexes[0].used, true);

    const discard = swapped.state.seats[0].hand[0];
    client.sendJson({ type: 'hx_discard', tile: discard });
    const discarded = await client.waitFor(
      (message) => message.type === 'hx_state' && message.meta?.event === 'tile_discarded' && message.meta.seatIdx === 0,
    );
    assert.equal(discarded.state.seats[0].discards.length, 1);
  } finally {
    client.close();
    server.kill();
  }
});
