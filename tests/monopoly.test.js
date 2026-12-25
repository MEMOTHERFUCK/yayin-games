import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import {
  BOARD_LEN,
  BOARD_TILES,
  MAX_LEVEL,
  canBuildOnTile,
  computeNetWorth,
  computeRent,
  createInitialTileStates,
  getTileGridPos,
} from '../public/js/monopoly-engine.js';

test('monopoly board has 28 valid tiles forming an 8x8 perimeter ring', () => {
  assert.equal(BOARD_TILES.length, BOARD_LEN);
  const seen = new Set();
  for (let i = 0; i < BOARD_LEN; i += 1) {
    assert.equal(BOARD_TILES[i].index, i);
    const { row, col } = getTileGridPos(i);
    assert.ok(row >= 0 && row <= 7 && col >= 0 && col <= 7);
    assert.ok(row === 0 || row === 7 || col === 0 || col === 7);
    const key = `${row},${col}`;
    assert.ok(!seen.has(key), `duplicate grid cell ${key}`);
    seen.add(key);
  }
});

test('classic vs fun build rules, monopoly rent bonuses, and net worth', () => {
  const states = createInitialTileStates();
  // Seat 0 owns tile 1 (brown) only
  states[1].owner = 0;
  assert.equal(canBuildOnTile(1, states, 0, 'classic').ok, false);
  assert.equal(canBuildOnTile(1, states, 0, 'fun').ok, true);

  const baseRent = computeRent(1, states, 'classic');
  assert.equal(baseRent, BOARD_TILES[1].rents[0]);

  // Complete brown group (tiles 1 & 3)
  states[3].owner = 0;
  assert.equal(canBuildOnTile(1, states, 0, 'classic').ok, true);
  assert.equal(computeRent(1, states, 'classic'), BOARD_TILES[1].rents[0] * 2);

  states[1].level = MAX_LEVEL;
  assert.equal(canBuildOnTile(1, states, 0, 'classic').ok, false);
  assert.equal(computeRent(1, states, 'classic'), BOARD_TILES[1].rents[MAX_LEVEL]);

  const worth = computeNetWorth({ seat: 0, cash: 5000 }, states);
  assert.equal(
    worth,
    5000 + BOARD_TILES[1].price + MAX_LEVEL * BOARD_TILES[1].buildCost + BOARD_TILES[3].price
  );
});

function waitForMsg(ws, predicate, timeoutMs = 4000) {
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

test('Monopoly multiplayer WS lifecycle: 8-player room, AI fill, Classic & Fun mode, remote dice, buy & chat', async () => {
  const port = 18971;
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
    // 1. Check HTTP route
    const pageRes = await fetch(`http://127.0.0.1:${port}/games/monopoly/`);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.ok(html.includes('大富翁'));

    ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws1.once('open', r));

    // Create 6-player Fun mode room (waiting)
    const createdP = waitForMsg(ws1, (m) => m.type === 'mono_state' && m.state.phase === 'waiting');
    ws1.send(JSON.stringify({
      type: 'mono_create_room',
      name: '房主大亨',
      mode: 'fun',
      maxPlayers: 6,
      startCash: 15000,
      maxRounds: 25,
      autoStart: false,
      playerToken: 'tok_host_1',
    }));
    const created = await createdP;
    const roomCode = created.state.code;
    assert.equal(created.state.mode, 'fun');
    assert.equal(created.state.maxPlayers, 6);
    assert.equal(created.state.seats.filter(Boolean).length, 1);

    // Room summary API recognizes monopoly
    const sumRes = await fetch(`http://127.0.0.1:${port}/api/rooms/${roomCode}`);
    assert.equal(sumRes.status, 200);
    const summary = await sumRes.json();
    assert.equal(summary.gameType, 'monopoly');

    // Second human joins
    ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws2.once('open', r));
    const joinedP = waitForMsg(ws2, (m) => m.type === 'mono_state' && m.state.seats.filter(Boolean).length === 2);
    ws2.send(JSON.stringify({
      type: 'mono_join_room',
      roomCode,
      name: '好友二号',
      playerToken: 'tok_guest_2',
    }));
    const joined = await joinedP;
    assert.equal(joined.state.mySeat, 1);

    // Host fills remaining 4 seats with AI bots and starts game
    const filledP = waitForMsg(ws1, (m) => m.type === 'mono_state' && m.state.seats.filter(Boolean).length === 6);
    ws1.send(JSON.stringify({ type: 'mono_fill_bots', playerToken: 'tok_host_1' }));
    const filled = await filledP;
    assert.equal(filled.state.seats.filter((s) => s && s.isBot).length, 4);

    const startedP = waitForMsg(ws1, (m) => m.type === 'mono_state' && m.state.phase === 'playing');
    ws1.send(JSON.stringify({ type: 'mono_start_game', playerToken: 'tok_host_1' }));
    const started = await startedP;
    assert.equal(started.state.currentSeat, 0);
    assert.equal(started.state.seats[0].cards.length, 2);
    // Privacy: guest cards should be null in host's state
    assert.equal(started.state.seats[1].cards, null);

    // Host rolls dice
    const rolledP = waitForMsg(ws1, (m) => m.type === 'mono_state' && m.state.lastDice !== null);
    ws1.send(JSON.stringify({ type: 'mono_roll_dice', playerToken: 'tok_host_1' }));
    const rolled = await rolledP;
    assert.ok(rolled.state.lastDice.total >= 2 && rolled.state.lastDice.total <= 12);

    // Chat broadcast works
    const chatP = waitForMsg(ws2, (m) => m.type === 'mono_chat_message' && m.message.text === '收租真爽');
    ws1.send(JSON.stringify({ type: 'mono_chat', text: '收租真爽', playerToken: 'tok_host_1' }));
    await chatP;

    // Also test 8-player Classic mode auto-start
    ws1.send(JSON.stringify({ type: 'mono_leave_room', playerToken: 'tok_host_1' }));
    const classicP = waitForMsg(ws1, (m) => m.type === 'mono_state' && m.state.mode === 'classic' && m.state.phase === 'playing');
    ws1.send(JSON.stringify({
      type: 'mono_create_room',
      name: '经典玩家',
      mode: 'classic',
      maxPlayers: 8,
      startCash: 20000,
      maxRounds: 40,
      autoStart: true,
      playerToken: 'tok_host_1',
    }));
    const classic = await classicP;
    assert.equal(classic.state.seats.filter(Boolean).length, 8);
    assert.equal(classic.state.seats[0].cash, 20000);
    assert.equal(classic.state.seats[0].cards.length, 0);
  } finally {
    ws1?.close();
    ws2?.close();
    child.kill('SIGTERM');
  }
});
