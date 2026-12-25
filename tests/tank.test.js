import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import {
  COOP_MAPS,
  PVP_MAPS,
  SUB_GRID,
  SUB_SIZE,
  DIR_RIGHT,
  DIR_UP,
  DIR_DOWN,
  TILE_BRICK,
  TILE_EMPTY,
  TILE_STEEL,
  TILE_BASE_B,
  createGameState,
  stepGame,
  subIdx,
} from '../public/js/tank-engine.js';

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

test('tank maps are valid 13x13 grids with intact base cells', () => {
  assert.equal(COOP_MAPS.length, 5);
  assert.equal(PVP_MAPS.length, 3);
  for (const m of [...COOP_MAPS, ...PVP_MAPS]) {
    assert.equal(m.rows.length, 13);
    for (const r of m.rows) assert.equal(r.length, 13);
  }
  const s = createGameState({
    mode: 'pvp_base',
    mapIndex: 0,
    players: [
      { id: 'p_0', name: 'A', team: 0 },
      { id: 'p_1', name: 'B', team: 1 },
    ],
  });
  assert.equal(s.grid.length, SUB_GRID * SUB_GRID);
  assert.equal(s.grid[subIdx(12, 0)], TILE_BASE_B);
  assert.equal(s.bases[0].alive, true);
  assert.equal(s.bases[1].alive, true);
});

test('tank brick sub-cell destruction, steel immunity vs tier-4 pierce, and bullet clash', () => {
  const s = createGameState({
    mode: 'coop',
    players: [{ id: 'p_0', name: 'P1', team: 0, tier: 1 }],
  });
  s.countdown = 0;
  s.enemyQueue = ['scout'];
  s.enemySpawnTimer = 999;
  s.grid.fill(TILE_EMPTY);
  // Place brick at (10, 10) & (11, 10) and steel at (10, 6) & (11, 6)
  s.grid[subIdx(10, 10)] = TILE_BRICK;
  s.grid[subIdx(11, 10)] = TILE_BRICK;
  s.grid[subIdx(10, 6)] = TILE_STEEL;
  s.grid[subIdx(11, 6)] = TILE_STEEL;

  const p1 = s.tanks[0];
  p1.x = 11 * SUB_SIZE;
  p1.y = 14 * SUB_SIZE;
  p1.dir = DIR_UP;
  p1.shieldTimer = 0;

  // Fire tier-1 bullet -> breaks brick, stops at steel
  stepGame(s, 0.04, { p_0: { fire: true } });
  for (let i = 0; i < 40; i += 1) stepGame(s, 0.04, {});
  assert.equal(s.grid[subIdx(10, 10)], TILE_EMPTY);
  assert.equal(s.grid[subIdx(11, 10)], TILE_EMPTY);

  // Fire tier-1 bullet into steel -> steel intact
  stepGame(s, 0.04, { p_0: { fire: true } });
  for (let i = 0; i < 40; i += 1) stepGame(s, 0.04, {});
  assert.equal(s.grid[subIdx(10, 6)], TILE_STEEL);

  // Upgrade to tier 4 -> destroys steel!
  p1.tier = 4;
  p1.reloadTimer = 0;
  stepGame(s, 0.04, { p_0: { fire: true } });
  for (let i = 0; i < 40; i += 1) stepGame(s, 0.04, {});
  assert.equal(s.grid[subIdx(10, 6)], TILE_EMPTY);
  assert.equal(s.grid[subIdx(11, 6)], TILE_EMPTY);

  // Test opposing bullet cancellation
  s.bullets.push(
    { id: 901, ownerId: 'a', team: 0, x: 200, y: 200, dir: DIR_RIGHT, speed: 300 },
    { id: 902, ownerId: 'b', team: 1, x: 214, y: 200, dir: 3, speed: 300 }
  );
  stepGame(s, 0.04, {});
  assert.equal(s.bullets.length, 0);
  assert.ok(s.events.some((e) => e.type === 'bullet_clash'));
});

test('friendly fire toggle and PVP sudden-death steel softening work cleanly', () => {
  const s = createGameState({
    mode: 'pvp_base',
    friendlyFire: true,
    players: [
      { id: 'p_0', name: 'P1', team: 0 },
      { id: 'p_1', name: 'P2', team: 0 },
      { id: 'p_2', name: 'P3', team: 1 },
    ],
  });
  s.countdown = 0;
  s.grid.fill(TILE_EMPTY);
  const p1 = s.tanks.find((t) => t.id === 'p_0');
  const p2 = s.tanks.find((t) => t.id === 'p_1');
  p1.x = 200; p1.y = 300; p1.dir = DIR_RIGHT; p1.shieldTimer = 0;
  p2.x = 250; p2.y = 300; p2.shieldTimer = 0;

  stepGame(s, 0.04, { p_0: { fire: true } });
  for (let i = 0; i < 15; i += 1) stepGame(s, 0.04, {});
  assert.ok(p2.stunTimer > 1.0);

  // Advance past 60s -> sudden death softens steel
  s.timeElapsed = 59.98;
  stepGame(s, 0.05, {});
  assert.equal(s.steelSoft, true);
  assert.ok(s.events.some((e) => e.type === 'sudden_death'));

  // Test base destruction ends PVP base round
  s.bases[1].alive = true;
  s.grid[subIdx(12, 0)] = TILE_BASE_B;
  s.grid[subIdx(13, 0)] = TILE_BASE_B;
  s.bullets.push({ id: 999, ownerId: 'p_0', team: 0, x: 12.5 * SUB_SIZE, y: 1.5 * SUB_SIZE, dir: DIR_UP, speed: 400 });
  stepGame(s, 0.04, {});
  assert.equal(s.phase, 'ended');
  assert.equal(s.winnerTeam, 0);
  assert.equal(s.endReason, 'base_destroyed');
});

test('Tank Battle multiplayer WS lifecycle: routes, create, switch team, AI fill, live snapshots, stats & takeover', async () => {
  const port = 19285;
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
    const pageRes = await fetch(`http://localhost:${port}/games/tank/`, { redirect: 'manual' });
    assert.equal(pageRes.status, 200);
    const noSlash = await fetch(`http://localhost:${port}/games/tank`, { redirect: 'manual' });
    assert.equal(noSlash.status, 301);
    assert.equal(noSlash.headers.get('location'), '/games/tank/');

    const p1 = await connectWs(`ws://localhost:${port}/ws`);
    p1.sendJson({
      type: 'tank_create_room',
      name: '青隼',
      playerToken: 'tnk_1',
      mode: 'pvp_base',
      teamSize: 2,
      bo: 3,
      friendlyFire: false,
      solo: false,
    });
    const joined = await p1.waitFor((m) => m.type === 'tank_joined');
    const code = joined.room.code;
    assert.equal(joined.room.phase, 'waiting');
    assert.equal(joined.room.rules.mode, 'pvp_base');
    assert.equal(joined.room.maxSeats, 4);

    // Room lookup, stats & /?room= redirect
    const lookupRes = await fetch(`http://localhost:${port}/api/rooms/${code}`);
    const lookup = await lookupRes.json();
    assert.equal(lookup.gameType, 'tank');
    const statsRes = await fetch(`http://localhost:${port}/api/games/stats`);
    const stats = await statsRes.json();
    assert.equal(stats.stats.tank.rooms, 1);
    const redir = await fetch(`http://localhost:${port}/?room=${code}`, { redirect: 'manual' });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('location'), `/games/tank/?room=${code}`);

    // p2 joins & switches team
    const p2 = await connectWs(`ws://localhost:${port}/ws`);
    p2.sendJson({ type: 'tank_join_room', code, name: '赤狐', playerToken: 'tnk_2' });
    await p2.waitFor((m) => m.type === 'tank_joined');
    p2.sendJson({ type: 'tank_switch_team', team: 0 });
    const switched = await p2.waitFor((m) => m.type === 'tank_room_state' && m.room.myTeam === 0);
    assert.equal(switched.room.myTeam, 0);

    // Host fills remaining 2 seats with AI and starts!
    p1.sendJson({ type: 'tank_fill_bots' });
    const snapMsg = await p1.waitFor((m) => m.type === 'tank_snapshot' && Boolean(m.snap.mapStr));
    assert.equal(snapMsg.snap.tanks.length, 4);
    assert.equal(snapMsg.snap.tanks.filter((t) => t.team === 0).length, 2);
    assert.equal(snapMsg.snap.tanks.filter((t) => t.team === 1).length, 2);

    // Send input and confirm authoritative ticks flow cleanly
    p1.sendJson({ type: 'tank_input', up: true, fire: true });
    const nextSnap = await p1.waitFor((m) => m.type === 'tank_snapshot' && m.snap.countdown < snapMsg.snap.countdown);
    assert.ok(nextSnap.snap.tanks.length === 4);

    // Spectator joins mid-match and takes over an AI bot seat
    const p3 = await connectWs(`ws://localhost:${port}/ws`);
    p3.sendJson({ type: 'tank_join_room', code, name: '玄武', playerToken: 'tnk_3' });
    const specJoin = await p3.waitFor((m) => m.type === 'tank_joined');
    assert.equal(specJoin.room.myRole, 'spectator');
    assert.equal(specJoin.room.hasBotSeat, true);
    p3.sendJson({ type: 'tank_take_bot_seat' });
    const took = await p3.waitFor((m) => m.type === 'tank_room_state' && m.room.myRole === 'player');
    assert.equal(took.room.myRole, 'player');

    // Real-time RTT ping/pong echoes clientTime
    p1.sendJson({ type: 'ping', clientTime: 12345.5 });
    const pong = await p1.waitFor((m) => m.type === 'pong');
    assert.equal(pong.clientTime, 12345.5);

    p1.close();
    p2.close();
    p3.close();
  } finally {
    proc.kill('SIGTERM');
    await new Promise((resolve) => proc.once('exit', resolve));
  }
});
