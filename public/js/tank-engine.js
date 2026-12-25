// Shared deterministic simulation engine for 坦克大战 · 铁阵
// Used by both authoritative server/tank-server.js (25 Hz) and client local 2P mode (60 fps).

export const GRID_TILES = 13;
export const SUB_GRID = 26;
export const SUB_SIZE = 24;
export const BOARD_PX = SUB_GRID * SUB_SIZE; // 624x624 logical pixels
export const TANK_HALF = 19; // 38x38 inside 48px 2-subcell corridor
export const BULLET_RADIUS = 4;
export const TICK_RATE = 25;
export const TICK_DT = 1 / TICK_RATE;

export const DIR_UP = 0;
export const DIR_RIGHT = 1;
export const DIR_DOWN = 2;
export const DIR_LEFT = 3;

export const DIR_VEC = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export const TILE_EMPTY = 0;
export const TILE_BRICK = 1;
export const TILE_STEEL = 2;
export const TILE_BUSH = 3;
export const TILE_WATER = 4;
export const TILE_ICE = 5;
export const TILE_BASE_A = 6; // Team 0 (bottom)
export const TILE_BASE_B = 7; // Team 1 (top, PVP base mode)

export const POWERUP_TYPES = ['star', 'shield', 'freeze', 'shovel', 'bomb'];

// Map legend (13x13 macro tiles -> expanded to 26x26 sub-cells):
// '.' empty, 'B' brick, 'S' steel, 'G' bush(grass), 'W' water, 'I' ice
// Base A sits at macro (6, 12) => sub-cells (12..13, 24..25)
// Base B sits at macro (6, 0)  => sub-cells (12..13, 0..1)
// 'b' half-brick lower, 't' half-brick upper (useful for subtle frames)
export const COOP_MAPS = [
  {
    name: '铁壁初阵',
    rows: [
      '.............',
      '.B.B.B.B.B.B.',
      '.B.B.B.B.B.B.',
      '.B.B.BSB.B.B.',
      '.B.B.....B.B.',
      '.....B.B.....',
      'B.SS.GGG.SS.B',
      '.....B.B.....',
      '.B.B.B.B.B.B.',
      '.B.B.B.B.B.B.',
      '.B.B.....B.B.',
      '.B.B..B..B.B.',
      '.............',
    ],
    waves: { scout: 6, rapid: 4, heavy: 2, sniper: 2 },
  },
  {
    name: '双河争锋',
    rows: [
      '.............',
      '.B.B.S.S.B.B.',
      'WW...B.B...WW',
      'WW.G.B.B.G.WW',
      '...G..S..G...',
      '.B.B.B.B.B.B.',
      'SS.WW...WW.SS',
      '.B...GGG...B.',
      '.B.B.B.B.B.B.',
      '.B.S..B..S.B.',
      '.B.B.....B.B.',
      '.............',
      '.............',
    ],
    waves: { scout: 5, rapid: 5, heavy: 3, sniper: 3 },
  },
  {
    name: '密林伏击',
    rows: [
      '.............',
      '.GG.B.S.B.GG.',
      '.GG.B...B.GG.',
      '....BB.BB....',
      '.II.GGGGG.II.',
      '.B..B...B..B.',
      'B.SS.GGG.SS.B',
      '.B..B...B..B.',
      '.GG.IIIII.GG.',
      '.GG.B...B.GG.',
      '.B..B...B..B.',
      '.............',
      '.............',
    ],
    waves: { scout: 6, rapid: 5, heavy: 3, sniper: 4 },
  },
  {
    name: '钢城突围',
    rows: [
      '.............',
      '.S.B..B..B.S.',
      '.B.B.SSS.B.B.',
      '...S.....S...',
      '.B.B.B.B.B.B.',
      'WW.S..B..S.WW',
      '.G.B.S.S.B.G.',
      'WW.B..B..B.WW',
      '.B.S.B.B.S.B.',
      '.B...B.B...B.',
      '.B.B..B..B.B.',
      '.............',
      '.............',
    ],
    waves: { scout: 4, rapid: 6, heavy: 5, sniper: 4 },
  },
  {
    name: '皇城终战',
    rows: [
      '.............',
      '.B.S.B.B.S.B.',
      '.B.B.SSS.B.B.',
      'GG.W.B.B.W.GG',
      '.S.W.GGG.W.S.',
      '.B...S.S...B.',
      'B.BB.III.BB.B',
      '.B.S.B.B.S.B.',
      '.GG..SSS..GG.',
      '.B.B.B.B.B.B.',
      '.B.S.....S.B.',
      '.............',
      '.............',
    ],
    waves: { scout: 5, rapid: 6, heavy: 6, sniper: 5 },
  },
];

// Symmetric PVP maps (mirror rows 0..5 to 12..7; row 6 is center)
export const PVP_MAPS = [
  {
    name: '对称堡垒',
    rows: [
      '.............',
      '.B.B.....B.B.',
      '.B.B.S.S.B.B.',
      '.B...B.B...B.',
      '..GG.B.B.GG..',
      '.B.S..B..S.B.',
      'SS.B.GGG.B.SS',
      '.B.S..B..S.B.',
      '..GG.B.B.GG..',
      '.B...B.B...B.',
      '.B.B.S.S.B.B.',
      '.B.B.....B.B.',
      '.............',
    ],
  },
  {
    name: '冰河中线',
    rows: [
      '.............',
      '.B.S.....S.B.',
      '.B.B.B.B.B.B.',
      '..G..B.B..G..',
      '.W.W.III.W.W.',
      '.B...B.B...B.',
      'GG.S.III.S.GG',
      '.B...B.B...B.',
      '.W.W.III.W.W.',
      '..G..B.B..G..',
      '.B.B.B.B.B.B.',
      '.B.S.....S.B.',
      '.............',
    ],
  },
  {
    name: '迷雾林阵',
    rows: [
      '.............',
      '.B.B.G.G.B.B.',
      '.B...GGG...B.',
      '.S.B.B.B.B.S.',
      '.GG..B.B..GG.',
      '.GG.SS.SS.GG.',
      '.B.GG.B.GG.B.',
      '.GG.SS.SS.GG.',
      '.GG..B.B..GG.',
      '.S.B.B.B.B.S.',
      '.B...GGG...B.',
      '.B.B.G.G.B.B.',
      '.............',
    ],
  },
];

const CHAR_TO_TILE = {
  '.': TILE_EMPTY,
  B: TILE_BRICK,
  S: TILE_STEEL,
  G: TILE_BUSH,
  W: TILE_WATER,
  I: TILE_ICE,
};

export function subIdx(col, row) {
  return row * SUB_GRID + col;
}

function macroToSub(rows) {
  const grid = new Uint8Array(SUB_GRID * SUB_GRID);
  for (let mr = 0; mr < GRID_TILES; mr += 1) {
    const line = rows[mr] || '';
    for (let mc = 0; mc < GRID_TILES; mc += 1) {
      const t = CHAR_TO_TILE[line[mc]] ?? TILE_EMPTY;
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          grid[subIdx(mc * 2 + dx, mr * 2 + dy)] = t;
        }
      }
    }
  }
  return grid;
}

function clearRectSub(grid, c0, r0, c1, r1) {
  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      if (c >= 0 && c < SUB_GRID && r >= 0 && r < SUB_GRID) {
        grid[subIdx(c, r)] = TILE_EMPTY;
      }
    }
  }
}

function setBaseFort(grid, team, tileType) {
  // Base A (team 0): bottom center (col 12..13, row 24..25)
  // Base B (team 1): top center (col 12..13, row 0..1)
  if (team === 0) {
    clearRectSub(grid, 11, 23, 14, 25);
    const ring = [
      [11, 23], [12, 23], [13, 23], [14, 23],
      [11, 24], [14, 24],
      [11, 25], [14, 25],
    ];
    for (const [c, r] of ring) grid[subIdx(c, r)] = tileType;
    grid[subIdx(12, 24)] = TILE_BASE_A;
    grid[subIdx(13, 24)] = TILE_BASE_A;
    grid[subIdx(12, 25)] = TILE_BASE_A;
    grid[subIdx(13, 25)] = TILE_BASE_A;
  } else {
    clearRectSub(grid, 11, 0, 14, 2);
    const ring = [
      [11, 0], [14, 0],
      [11, 1], [14, 1],
      [11, 2], [12, 2], [13, 2], [14, 2],
    ];
    for (const [c, r] of ring) grid[subIdx(c, r)] = tileType;
    grid[subIdx(12, 0)] = TILE_BASE_B;
    grid[subIdx(13, 0)] = TILE_BASE_B;
    grid[subIdx(12, 1)] = TILE_BASE_B;
    grid[subIdx(13, 1)] = TILE_BASE_B;
  }
}

function setFortWallOnly(grid, team, tileType) {
  const ring =
    team === 0
      ? [
          [11, 23], [12, 23], [13, 23], [14, 23],
          [11, 24], [14, 24],
          [11, 25], [14, 25],
        ]
      : [
          [11, 0], [14, 0],
          [11, 1], [14, 1],
          [11, 2], [12, 2], [13, 2], [14, 2],
        ];
  for (const [c, r] of ring) {
    if (grid[subIdx(c, r)] !== TILE_BASE_A && grid[subIdx(c, r)] !== TILE_BASE_B) {
      grid[subIdx(c, r)] = tileType;
    }
  }
}

function spawnPosForMacro(mc, mr) {
  return { x: (mc * 2 + 1) * SUB_SIZE, y: (mr * 2 + 1) * SUB_SIZE };
}

function makeWaveQueue(waves) {
  const list = [];
  for (let i = 0; i < (waves.scout || 0); i += 1) list.push('scout');
  for (let i = 0; i < (waves.rapid || 0); i += 1) list.push('rapid');
  for (let i = 0; i < (waves.heavy || 0); i += 1) list.push('heavy');
  for (let i = 0; i < (waves.sniper || 0); i += 1) list.push('sniper');
  // Interleave lightly so heavy tanks appear throughout rather than all at the end
  const mixed = [];
  const buckets = {
    scout: list.filter((t) => t === 'scout'),
    rapid: list.filter((t) => t === 'rapid'),
    heavy: list.filter((t) => t === 'heavy'),
    sniper: list.filter((t) => t === 'sniper'),
  };
  const order = ['scout', 'rapid', 'scout', 'sniper', 'heavy'];
  let safety = 200;
  while (mixed.length < list.length && safety-- > 0) {
    for (const k of order) {
      if (buckets[k].length > 0) mixed.push(buckets[k].pop());
    }
  }
  return mixed;
}

const ENEMY_SPECS = {
  scout: { speed: 126, bulletSpeed: 330, hp: 1, reload: 1.05, score: 100 },
  rapid: { speed: 102, bulletSpeed: 420, hp: 1, reload: 0.72, score: 200 },
  heavy: { speed: 78, bulletSpeed: 350, hp: 3, reload: 1.0, score: 400 },
  sniper: { speed: 94, bulletSpeed: 470, hp: 2, reload: 1.25, score: 300 },
};

const PLAYER_BASE_SPEED = 118;

export function getPlayerStatsByTier(tier) {
  const t = Math.max(1, Math.min(4, tier || 1));
  return {
    speed: PLAYER_BASE_SPEED + (t >= 2 ? 12 : 0),
    bulletSpeed: t >= 2 ? 430 : 340,
    maxBullets: t >= 3 ? 2 : 1,
    breakSteel: t >= 4,
    reload: t >= 3 ? 0.24 : 0.34,
  };
}

export function createTank(overrides) {
  return {
    id: overrides.id,
    name: overrides.name || '坦克',
    team: overrides.team ?? 0, // 0 bottom/blue, 1 top/crimson
    slot: overrides.slot ?? 0,
    isBot: Boolean(overrides.isBot),
    isEnemy: Boolean(overrides.isEnemy),
    kind: overrides.kind || 'player', // 'player' | 'scout' | 'rapid' | 'heavy' | 'sniper'
    carrier: Boolean(overrides.carrier),
    x: overrides.x,
    y: overrides.y,
    spawnX: overrides.x,
    spawnY: overrides.y,
    dir: overrides.dir ?? (overrides.team === 1 ? DIR_DOWN : DIR_UP),
    vx: 0,
    vy: 0,
    hp: overrides.hp ?? 1,
    maxHp: overrides.hp ?? 1,
    lives: overrides.lives ?? 3,
    tier: overrides.tier ?? 1,
    alive: true,
    respawnTimer: 0,
    shieldTimer: overrides.shieldTimer ?? 3.0,
    stunTimer: 0,
    freezeTimer: 0,
    reloadTimer: 0,
    recoil: 0,
    moving: false,
    trackDist: 0,
    kills: 0,
    score: 0,
    aiDirTimer: 0.4 + Math.random() * 0.8,
    aiDesiredDir: overrides.dir ?? DIR_DOWN,
    aiFireTimer: 0.5 + Math.random() * 0.9,
  };
}

export function createGameState({
  mode = 'coop', // 'coop' | 'pvp_base' | 'pvp_elim'
  mapIndex = 0,
  friendlyFire = false,
  targetKills = 5,
  durationSec = 90,
  players = [],
  stage = 1,
  rng = Math.random,
} = {}) {
  const isCoop = mode === 'coop';
  const maps = isCoop ? COOP_MAPS : PVP_MAPS;
  const idx = ((mapIndex % maps.length) + maps.length) % maps.length;
  const mapDef = maps[idx];
  const grid = macroToSub(mapDef.rows);

  // Clear spawn pads cleanly
  if (isCoop) {
    setBaseFort(grid, 0, TILE_BRICK);
    // Player spawn pads around Eagle base
    clearRectSub(grid, 8, 24, 9, 25);
    clearRectSub(grid, 16, 24, 17, 25);
    // Enemy spawn pads top left, center, right
    clearRectSub(grid, 0, 0, 1, 1);
    clearRectSub(grid, 12, 0, 13, 1);
    clearRectSub(grid, 24, 0, 25, 1);
  } else {
    if (mode === 'pvp_base') {
      setBaseFort(grid, 0, TILE_BRICK);
      setBaseFort(grid, 1, TILE_BRICK);
    }
    // Team 0 spawns bottom
    clearRectSub(grid, 8, 24, 9, 25);
    clearRectSub(grid, 16, 24, 17, 25);
    // Team 1 spawns top
    clearRectSub(grid, 8, 0, 9, 1);
    clearRectSub(grid, 16, 0, 17, 1);
  }

  const tanks = [];
  const team0Spawns = [spawnPosForMacro(4, 12), spawnPosForMacro(8, 12)];
  const team1Spawns = [spawnPosForMacro(8, 0), spawnPosForMacro(4, 0)];
  let s0 = 0;
  let s1 = 0;

  for (const p of players) {
    const team = isCoop ? 0 : p.team === 1 ? 1 : 0;
    const sp = team === 0 ? team0Spawns[s0++ % team0Spawns.length] : team1Spawns[s1++ % team1Spawns.length];
    tanks.push(
      createTank({
        id: p.id,
        name: p.name,
        team,
        slot: p.slot ?? (team === 0 ? s0 - 1 : s1 - 1),
        isBot: Boolean(p.isBot),
        isEnemy: false,
        kind: 'player',
        x: sp.x,
        y: sp.y,
        dir: team === 0 ? DIR_UP : DIR_DOWN,
        hp: 1,
        lives: isCoop ? 3 : mode === 'pvp_base' ? 99 : 99,
        tier: p.tier ?? 1,
        shieldTimer: 3.0,
      })
    );
  }

  const enemyQueue = isCoop ? makeWaveQueue(mapDef.waves) : [];

  return {
    mode,
    stage,
    mapIndex: idx,
    mapName: mapDef.name,
    mapVersion: 1,
    friendlyFire: Boolean(friendlyFire),
    targetKills,
    durationSec,
    timeElapsed: 0,
    timeLeft: mode === 'pvp_elim' ? durationSec : 120,
    countdown: 1.8, // Brief 3-2-1-Go start freeze
    grid,
    bases: {
      0: { alive: isCoop || mode === 'pvp_base', hp: 1, x: 13 * SUB_SIZE, y: 25 * SUB_SIZE },
      1: { alive: mode === 'pvp_base', hp: 1, x: 13 * SUB_SIZE, y: 1 * SUB_SIZE },
    },
    shovelTimers: { 0: 0, 1: 0 },
    freezeTeamTimer: { 0: 0, 1: 0 },
    steelSoft: false,
    suddenDeathTriggered: false,
    teamKills: { 0: 0, 1: 0 },
    teamScore: { 0: 0, 1: 0 },
    tanks,
    bullets: [],
    powerups: [],
    enemyQueue,
    enemyTotal: enemyQueue.length,
    enemySpawned: 0,
    enemySpawnTimer: 0.9,
    powerupDropTimer: isCoop ? 999 : 11.0,
    nextBulletId: 1,
    nextEnemyId: 1,
    nextPowerupId: 1,
    phase: 'playing', // 'playing' | 'ended'
    winnerTeam: null, // 0 | 1 | -1 (draw)
    endReason: null,
    events: [],
    _rng: rng,
  };
}

function isBlockingTank(tile) {
  return tile === TILE_BRICK || tile === TILE_STEEL || tile === TILE_WATER || tile === TILE_BASE_A || tile === TILE_BASE_B;
}

function tankHitsTerrain(grid, x, y, half = TANK_HALF) {
  const minX = x - half;
  const maxX = x + half;
  const minY = y - half;
  const maxY = y + half;
  if (minX < 0 || maxX > BOARD_PX || minY < 0 || maxY > BOARD_PX) return true;
  const c0 = Math.floor(minX / SUB_SIZE);
  const c1 = Math.floor((maxX - 0.01) / SUB_SIZE);
  const r0 = Math.floor(minY / SUB_SIZE);
  const r1 = Math.floor((maxY - 0.01) / SUB_SIZE);
  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      if (isBlockingTank(grid[subIdx(c, r)])) return true;
    }
  }
  return false;
}

function isTankOnIce(grid, x, y) {
  const c = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(x / SUB_SIZE)));
  const r = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(y / SUB_SIZE)));
  return grid[subIdx(c, r)] === TILE_ICE;
}

function tanksOverlap(ax, ay, bx, by, half = TANK_HALF) {
  return Math.abs(ax - bx) < half * 2 - 2 && Math.abs(ay - by) < half * 2 - 2;
}

function canPlaceTankAt(state, x, y, ignoreTankId = null) {
  if (tankHitsTerrain(state.grid, x, y)) return false;
  for (const other of state.tanks) {
    if (!other.alive || other.id === ignoreTankId) continue;
    if (tanksOverlap(x, y, other.x, other.y)) return false;
  }
  return true;
}

function tryMoveTank(state, tank, dir, stepDist) {
  const v = DIR_VEC[dir];
  let nx = tank.x + v.x * stepDist;
  let ny = tank.y + v.y * stepDist;

  // Clamp cleanly to board
  nx = Math.max(TANK_HALF, Math.min(BOARD_PX - TANK_HALF, nx));
  ny = Math.max(TANK_HALF, Math.min(BOARD_PX - TANK_HALF, ny));

  if (canPlaceTankAt(state, nx, ny, tank.id)) {
    tank.x = nx;
    tank.y = ny;
    return true;
  }

  // Corner-assist auto-slide: if slightly misaligned with a corridor, nudge sideways!
  const maxNudge = 14;
  if (v.x !== 0) {
    const snapTarget = Math.round(tank.y / SUB_SIZE) * SUB_SIZE;
    const diff = snapTarget - tank.y;
    if (Math.abs(diff) > 0.5 && Math.abs(diff) <= maxNudge) {
      const nudgedY = tank.y + Math.sign(diff) * Math.min(Math.abs(diff), stepDist * 1.15 + 1);
      if (canPlaceTankAt(state, tank.x, nudgedY, tank.id)) {
        tank.y = nudgedY;
        if (canPlaceTankAt(state, nx, tank.y, tank.id)) {
          tank.x = nx;
          return true;
        }
        return true;
      }
    }
  } else if (v.y !== 0) {
    const snapTarget = Math.round(tank.x / SUB_SIZE) * SUB_SIZE;
    const diff = snapTarget - tank.x;
    if (Math.abs(diff) > 0.5 && Math.abs(diff) <= maxNudge) {
      const nudgedX = tank.x + Math.sign(diff) * Math.min(Math.abs(diff), stepDist * 1.15 + 1);
      if (canPlaceTankAt(state, nudgedX, tank.y, tank.id)) {
        tank.x = nudgedX;
        if (canPlaceTankAt(state, tank.x, ny, tank.id)) {
          tank.y = ny;
          return true;
        }
        return true;
      }
    }
  }

  return false;
}

function fireTank(state, tank) {
  if (!tank.alive || tank.reloadTimer > 0 || tank.stunTimer > 0 || tank.freezeTimer > 0) return false;
  const stats = tank.isEnemy ? ENEMY_SPECS[tank.kind] || ENEMY_SPECS.scout : getPlayerStatsByTier(tank.tier);
  const maxBullets = tank.isEnemy ? 1 : stats.maxBullets;
  let activeOwned = 0;
  for (const b of state.bullets) {
    if (b.ownerId === tank.id) activeOwned += 1;
  }
  if (activeOwned >= maxBullets) return false;

  const v = DIR_VEC[tank.dir];
  const bx = tank.x + v.x * (TANK_HALF + 4);
  const by = tank.y + v.y * (TANK_HALF + 4);
  state.bullets.push({
    id: state.nextBulletId++,
    ownerId: tank.id,
    team: tank.team,
    isEnemy: tank.isEnemy,
    x: bx,
    y: by,
    dir: tank.dir,
    speed: stats.bulletSpeed,
    breakSteel: !tank.isEnemy && Boolean(stats.breakSteel),
  });
  tank.reloadTimer = stats.reload;
  tank.recoil = 1;
  state.events.push({ type: 'fire', x: bx, y: by, dir: tank.dir, team: tank.team, ownerId: tank.id });
  return true;
}

function hasLineOfSight(grid, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  if (Math.abs(dx) < 22) {
    const dir = dy < 0 ? DIR_UP : DIR_DOWN;
    const step = dy < 0 ? -1 : 1;
    const c = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(ax / SUB_SIZE)));
    const rStart = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(ay / SUB_SIZE)));
    const rEnd = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(by / SUB_SIZE)));
    let bricks = 0;
    for (let r = rStart + step; step > 0 ? r <= rEnd : r >= rEnd; r += step) {
      const t = grid[subIdx(c, r)];
      if (t === TILE_STEEL) return { clear: false, bricks: 99, dir };
      if (t === TILE_BRICK) bricks += 1;
    }
    return { clear: bricks === 0, bricks, dir };
  }
  if (Math.abs(dy) < 22) {
    const dir = dx < 0 ? DIR_LEFT : DIR_RIGHT;
    const step = dx < 0 ? -1 : 1;
    const r = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(ay / SUB_SIZE)));
    const cStart = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(ax / SUB_SIZE)));
    const cEnd = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(bx / SUB_SIZE)));
    let bricks = 0;
    for (let c = cStart + step; step > 0 ? c <= cEnd : c >= cEnd; c += step) {
      const t = grid[subIdx(c, r)];
      if (t === TILE_STEEL) return { clear: false, bricks: 99, dir };
      if (t === TILE_BRICK) bricks += 1;
    }
    return { clear: bricks === 0, bricks, dir };
  }
  return null;
}

export function computeAiInput(state, tank, dt) {
  if (!tank.alive || tank.stunTimer > 0 || tank.freezeTimer > 0) {
    return { up: false, down: false, left: false, right: false, fire: false };
  }

  // Pick a primary target: enemy tank, opponent base, or middle powerup
  const opponents = state.tanks.filter((t) => t.alive && t.team !== tank.team);
  let target = null;
  let bestScore = Infinity;

  // Power-up opportunism for player bots
  if (!tank.isEnemy && state.powerups.length > 0) {
    for (const pu of state.powerups) {
      const d = Math.hypot(pu.x - tank.x, pu.y - tank.y);
      if (d < 210 && d * 0.8 < bestScore) {
        bestScore = d * 0.8;
        target = { x: pu.x, y: pu.y, isPowerup: true };
      }
    }
  }

  // Base target if applicable
  const oppTeam = tank.team === 0 ? 1 : 0;
  if (state.bases[oppTeam]?.alive && (tank.isEnemy || state.mode === 'pvp_base')) {
    const b = state.bases[oppTeam];
    const bd = Math.hypot(b.x - tank.x, b.y - tank.y);
    const weight = tank.isEnemy ? (tank.kind === 'sniper' ? 0.68 : 0.88) : 0.82;
    if (bd * weight < bestScore) {
      bestScore = bd * weight;
      target = { x: b.x, y: b.y, isBase: true };
    }
  }

  for (const opp of opponents) {
    const d = Math.hypot(opp.x - tank.x, opp.y - tank.y);
    if (d < bestScore) {
      bestScore = d;
      target = { x: opp.x, y: opp.y, isTank: true };
    }
  }

  // Fire if line of sight to any opponent or base
  let wantFire = false;
  let sightDir = null;
  for (const opp of opponents) {
    const los = hasLineOfSight(state.grid, tank.x, tank.y, opp.x, opp.y);
    if (los && (los.clear || los.bricks <= 2)) {
      wantFire = true;
      sightDir = los.dir;
      break;
    }
  }
  if (!wantFire && state.bases[oppTeam]?.alive) {
    const b = state.bases[oppTeam];
    const los = hasLineOfSight(state.grid, tank.x, tank.y, b.x, b.y);
    if (los && (los.clear || los.bricks <= 3)) {
      wantFire = true;
      sightDir = los.dir;
    }
  }

  // Also check if blocking brick sits directly ahead
  const fv = DIR_VEC[tank.dir];
  const probeC = Math.max(0, Math.min(SUB_GRID - 1, Math.floor((tank.x + fv.x * (TANK_HALF + 8)) / SUB_SIZE)));
  const probeR = Math.max(0, Math.min(SUB_GRID - 1, Math.floor((tank.y + fv.y * (TANK_HALF + 8)) / SUB_SIZE)));
  const aheadTile = state.grid[subIdx(probeC, probeR)];
  if (aheadTile === TILE_BRICK) wantFire = true;

  tank.aiDirTimer -= dt;
  tank.aiFireTimer -= dt;
  if (sightDir !== null) {
    tank.aiDesiredDir = sightDir;
    tank.aiDirTimer = 0.25;
  } else if (tank.aiDirTimer <= 0 || aheadTile === TILE_STEEL || aheadTile === TILE_WATER) {
    const candidates = [DIR_UP, DIR_RIGHT, DIR_DOWN, DIR_LEFT];
    const scored = candidates.map((d) => {
      const vec = DIR_VEC[d];
      const tx = tank.x + vec.x * 26;
      const ty = tank.y + vec.y * 26;
      const blocked = tankHitsTerrain(state.grid, tx, ty);
      let s = (blocked ? 260 : 0) + state._rng() * 45;
      if (target) {
        const dist = Math.hypot(target.x - tx, target.y - ty);
        s += dist * 0.6;
      }
      // Prefer moving forward slightly rather than jittering back
      if ((d + 2) % 4 === tank.dir) s += 32;
      return { d, s };
    });
    scored.sort((a, b) => a.s - b.s);
    tank.aiDesiredDir = scored[0].d;
    tank.aiDirTimer = 0.35 + state._rng() * 0.55;
  }

  if (tank.aiFireTimer <= 0 && !wantFire) {
    if (state._rng() < (tank.kind === 'rapid' ? 0.55 : 0.3)) wantFire = true;
    tank.aiFireTimer = 0.55 + state._rng() * 0.7;
  }

  const d = tank.aiDesiredDir;
  return {
    up: d === DIR_UP,
    down: d === DIR_DOWN,
    left: d === DIR_LEFT,
    right: d === DIR_RIGHT,
    fire: wantFire && sightDir === null ? aheadTile !== TILE_STEEL : wantFire,
  };
}

function spawnEnemyIfNeeded(state, dt) {
  if (state.mode !== 'coop' || state.enemyQueue.length === 0) return;
  const activeEnemies = state.tanks.filter((t) => t.isEnemy && t.alive).length;
  if (activeEnemies >= 4) return;
  state.enemySpawnTimer -= dt;
  if (state.enemySpawnTimer > 0) return;

  const spawnPoints = [spawnPosForMacro(0, 0), spawnPosForMacro(6, 0), spawnPosForMacro(12, 0)];
  const startIdx = state.enemySpawned % spawnPoints.length;
  let chosen = null;
  for (let i = 0; i < spawnPoints.length; i += 1) {
    const sp = spawnPoints[(startIdx + i) % spawnPoints.length];
    if (canPlaceTankAt(state, sp.x, sp.y)) {
      chosen = sp;
      break;
    }
  }
  if (!chosen) {
    state.enemySpawnTimer = 0.5;
    return;
  }

  const kind = state.enemyQueue.shift();
  const spec = ENEMY_SPECS[kind] || ENEMY_SPECS.scout;
  state.enemySpawned += 1;
  const isCarrier = state.enemySpawned % 4 === 0;
  state.tanks.push(
    createTank({
      id: `enemy_${state.nextEnemyId++}`,
      name: kind === 'heavy' ? '重甲' : kind === 'rapid' ? '速射' : kind === 'sniper' ? '狙击' : '轻坦',
      team: 1,
      isBot: true,
      isEnemy: true,
      kind,
      carrier: isCarrier,
      x: chosen.x,
      y: chosen.y,
      dir: DIR_DOWN,
      hp: spec.hp,
      lives: 1,
      shieldTimer: 1.0,
    })
  );
  state.enemySpawnTimer = 2.4;
}

function spawnPowerupAt(state, kind, x, y) {
  const clampedX = Math.max(36, Math.min(BOARD_PX - 36, x));
  const clampedY = Math.max(36, Math.min(BOARD_PX - 36, y));
  state.powerups.push({
    id: state.nextPowerupId++,
    kind,
    x: clampedX,
    y: clampedY,
    ttl: 18,
  });
  state.events.push({ type: 'powerup_spawn', x: clampedX, y: clampedY, kind });
}

function dropRandomPowerup(state, centerOnly = false) {
  const pool = state.mode === 'coop' ? [...POWERUP_TYPES, 'life'] : POWERUP_TYPES;
  const kind = pool[Math.floor(state._rng() * pool.length)];
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const col = centerOnly ? 4 + Math.floor(state._rng() * 18) : 2 + Math.floor(state._rng() * 22);
    const row = centerOnly ? 10 + Math.floor(state._rng() * 6) : 3 + Math.floor(state._rng() * 20);
    const t = state.grid[subIdx(col, row)];
    if (t === TILE_EMPTY || t === TILE_BUSH || t === TILE_ICE) {
      spawnPowerupAt(state, kind, (col + 0.5) * SUB_SIZE, (row + 0.5) * SUB_SIZE);
      return;
    }
  }
  spawnPowerupAt(state, kind, BOARD_PX / 2, BOARD_PX / 2);
}

function applyPowerup(state, tank, pu) {
  state.events.push({ type: 'powerup', x: pu.x, y: pu.y, kind: pu.kind, team: tank.team, tankId: tank.id });
  if (pu.kind === 'star') {
    tank.tier = Math.min(4, (tank.tier || 1) + 1);
  } else if (pu.kind === 'shield') {
    tank.shieldTimer = 8.5;
  } else if (pu.kind === 'freeze') {
    const oppTeam = tank.team === 0 ? 1 : 0;
    if (state.mode === 'coop') {
      for (const other of state.tanks) {
        if (other.isEnemy && other.alive) other.freezeTimer = 7.0;
      }
    } else {
      state.freezeTeamTimer[oppTeam] = 2.8;
      for (const other of state.tanks) {
        if (other.team === oppTeam && other.alive) other.freezeTimer = 2.8;
      }
    }
  } else if (pu.kind === 'shovel') {
    if (state.bases[tank.team]?.alive) {
      setFortWallOnly(state.grid, tank.team, TILE_STEEL);
      state.shovelTimers[tank.team] = 12.0;
      state.mapVersion += 1;
    }
  } else if (pu.kind === 'bomb') {
    if (state.mode === 'coop') {
      for (const other of state.tanks) {
        if (other.isEnemy && other.alive) {
          other.hp = 0;
          other.alive = false;
          tank.kills += 1;
          tank.score += (ENEMY_SPECS[other.kind]?.score || 100);
          state.teamKills[0] += 1;
          state.teamScore[0] += (ENEMY_SPECS[other.kind]?.score || 100);
          state.events.push({ type: 'explode', x: other.x, y: other.y, big: true });
        }
      }
    } else {
      // PVP bomb: shatter center brick ring & briefly stun nearby opponents
      let changed = false;
      for (let r = 10; r <= 15; r += 1) {
        for (let c = 2; c <= 23; c += 1) {
          if (state.grid[subIdx(c, r)] === TILE_BRICK) {
            state.grid[subIdx(c, r)] = TILE_EMPTY;
            changed = true;
          }
        }
      }
      if (changed) state.mapVersion += 1;
      for (const other of state.tanks) {
        if (other.team !== tank.team && other.alive && Math.hypot(other.x - pu.x, other.y - pu.y) < 170) {
          other.stunTimer = Math.max(other.stunTimer, 1.8);
          state.events.push({ type: 'explode', x: other.x, y: other.y, big: false });
        }
      }
    }
  } else if (pu.kind === 'life' && state.mode === 'coop') {
    tank.lives += 1;
  }
}

function handleBulletDestroy(state, b, x, y) {
  let hitTerrain = false;
  let brokeBrick = false;
  let hitSteel = false;
  let baseDestroyedTeam = null;

  // Sweep a classic perpendicular strip across the leading edge so 1 bullet carves a 2-subcell notch cleanly
  const isHoriz = b.dir === DIR_LEFT || b.dir === DIR_RIGHT;
  const minC = Math.floor((x - (isHoriz ? BULLET_RADIUS : 10)) / SUB_SIZE);
  const maxC = Math.floor((x + (isHoriz ? BULLET_RADIUS : 10)) / SUB_SIZE);
  const minR = Math.floor((y - (isHoriz ? 10 : BULLET_RADIUS)) / SUB_SIZE);
  const maxR = Math.floor((y + (isHoriz ? 10 : BULLET_RADIUS)) / SUB_SIZE);

  let mapMutated = false;
  for (let r = minR; r <= maxR; r += 1) {
    for (let c = minC; c <= maxC; c += 1) {
      if (c < 0 || c >= SUB_GRID || r < 0 || r >= SUB_GRID) continue;
      const cellIdx = subIdx(c, r);
      const t = state.grid[cellIdx];
      if (t === TILE_BRICK) {
        state.grid[cellIdx] = TILE_EMPTY;
        hitTerrain = true;
        brokeBrick = true;
        mapMutated = true;
      } else if (t === TILE_STEEL) {
        hitTerrain = true;
        if (b.breakSteel || state.steelSoft) {
          state.grid[cellIdx] = TILE_EMPTY;
          brokeBrick = true;
          mapMutated = true;
        } else {
          hitSteel = true;
        }
      } else if (t === TILE_BASE_A || t === TILE_BASE_B) {
        const baseTeam = t === TILE_BASE_A ? 0 : 1;
        // Prevent self-base destruction unless friendlyFire isn't relevant — always forbid killing own base
        if (b.team !== baseTeam || state.mode === 'coop') {
          if (state.bases[baseTeam]?.alive && b.team !== baseTeam) {
            state.bases[baseTeam].alive = false;
            state.bases[baseTeam].hp = 0;
            baseDestroyedTeam = baseTeam;
          }
          hitTerrain = true;
        }
      }
    }
  }

  if (mapMutated) state.mapVersion += 1;
  if (brokeBrick) state.events.push({ type: 'hit_brick', x, y });
  else if (hitSteel) state.events.push({ type: 'hit_steel', x, y });
  if (baseDestroyedTeam !== null) {
    const base = state.bases[baseDestroyedTeam];
    state.events.push({ type: 'base_hit', x: base.x, y: base.y, team: baseDestroyedTeam });
    state.phase = 'ended';
    state.winnerTeam = baseDestroyedTeam === 0 ? 1 : 0;
    state.endReason = state.mode === 'coop' ? 'base_lost' : 'base_destroyed';
  }
  return hitTerrain;
}

function respawnTank(tank) {
  tank.x = tank.spawnX;
  tank.y = tank.spawnY;
  tank.dir = tank.team === 0 ? DIR_UP : DIR_DOWN;
  tank.hp = tank.maxHp;
  tank.alive = true;
  tank.shieldTimer = 3.0;
  tank.stunTimer = 0;
  tank.freezeTimer = 0;
  tank.reloadTimer = 0;
  tank.moving = false;
}

export function stepGame(state, dt = TICK_DT, inputsByTankId = {}) {
  state.events = [];
  if (state.phase !== 'playing') return state;

  if (state.countdown > 0) {
    state.countdown = Math.max(0, state.countdown - dt);
    return state;
  }

  state.timeElapsed += dt;
  if (state.mode === 'pvp_elim' || state.mode === 'pvp_base') {
    state.timeLeft = Math.max(0, state.timeLeft - dt);
  }

  // PVP base sudden death: soften steel after 60s elapsed so matches cannot stalemate
  if (state.mode === 'pvp_base' && !state.suddenDeathTriggered && state.timeElapsed >= 60) {
    state.suddenDeathTriggered = true;
    state.steelSoft = true;
    state.events.push({ type: 'sudden_death' });
  }

  // Shovel steel fort timers
  for (const team of [0, 1]) {
    if (state.shovelTimers[team] > 0) {
      state.shovelTimers[team] = Math.max(0, state.shovelTimers[team] - dt);
      if (state.shovelTimers[team] === 0 && state.bases[team]?.alive) {
        setFortWallOnly(state.grid, team, TILE_BRICK);
        state.mapVersion += 1;
      }
    }
    if (state.freezeTeamTimer[team] > 0) {
      state.freezeTeamTimer[team] = Math.max(0, state.freezeTeamTimer[team] - dt);
    }
  }

  // Spawn co-op enemies or PVP center powerups
  spawnEnemyIfNeeded(state, dt);
  if (state.mode !== 'coop') {
    state.powerupDropTimer -= dt;
    if (state.powerupDropTimer <= 0) {
      if (state.powerups.length < 2) dropRandomPowerup(state, true);
      state.powerupDropTimer = 11.5;
    }
  }

  // Step tanks
  for (const tank of state.tanks) {
    if (!tank.alive) {
      if (!tank.isEnemy && tank.respawnTimer > 0 && (state.mode !== 'coop' || tank.lives > 0)) {
        tank.respawnTimer = Math.max(0, tank.respawnTimer - dt);
        if (tank.respawnTimer === 0) respawnTank(tank);
      }
      continue;
    }

    if (tank.shieldTimer > 0) tank.shieldTimer = Math.max(0, tank.shieldTimer - dt);
    if (tank.stunTimer > 0) tank.stunTimer = Math.max(0, tank.stunTimer - dt);
    if (tank.freezeTimer > 0) tank.freezeTimer = Math.max(0, tank.freezeTimer - dt);
    if (tank.reloadTimer > 0) tank.reloadTimer = Math.max(0, tank.reloadTimer - dt);
    if (tank.recoil > 0) tank.recoil = Math.max(0, tank.recoil - dt * 6);

    if (tank.stunTimer > 0 || tank.freezeTimer > 0) {
      tank.moving = false;
      continue;
    }

    const input = tank.isBot
      ? computeAiInput(state, tank, dt)
      : inputsByTankId[tank.id] || { up: false, down: false, left: false, right: false, fire: false };

    let moveDir = null;
    if (input.up) moveDir = DIR_UP;
    else if (input.down) moveDir = DIR_DOWN;
    else if (input.left) moveDir = DIR_LEFT;
    else if (input.right) moveDir = DIR_RIGHT;

    const stats = tank.isEnemy ? ENEMY_SPECS[tank.kind] || ENEMY_SPECS.scout : getPlayerStatsByTier(tank.tier);
    const onIce = isTankOnIce(state.grid, tank.x, tank.y);

    if (moveDir !== null) {
      tank.dir = moveDir;
      const moved = tryMoveTank(state, tank, moveDir, stats.speed * dt);
      tank.moving = moved;
      if (moved) {
        tank.trackDist += stats.speed * dt;
        const v = DIR_VEC[moveDir];
        tank.vx = v.x * stats.speed;
        tank.vy = v.y * stats.speed;
      } else {
        tank.vx = 0;
        tank.vy = 0;
      }
    } else if (onIce && Math.hypot(tank.vx, tank.vy) > 10) {
      // Gentle ice slide deceleration
      tryMoveTank(state, tank, tank.dir, Math.hypot(tank.vx, tank.vy) * dt * 0.65);
      tank.vx *= 0.84;
      tank.vy *= 0.84;
      tank.moving = true;
    } else {
      tank.vx = 0;
      tank.vy = 0;
      tank.moving = false;
    }

    if (input.fire) fireTank(state, tank);

    // Pickup power-ups (player tanks only)
    if (!tank.isEnemy) {
      for (let i = state.powerups.length - 1; i >= 0; i -= 1) {
        const pu = state.powerups[i];
        if (Math.hypot(pu.x - tank.x, pu.y - tank.y) < TANK_HALF + 14) {
          state.powerups.splice(i, 1);
          applyPowerup(state, tank, pu);
        }
      }
    }
  }

  // Power-up TTL
  for (let i = state.powerups.length - 1; i >= 0; i -= 1) {
    state.powerups[i].ttl -= dt;
    if (state.powerups[i].ttl <= 0) state.powerups.splice(i, 1);
  }

  // Step bullets
  const deadBullets = new Set();
  for (let i = 0; i < state.bullets.length; i += 1) {
    const b = state.bullets[i];
    if (deadBullets.has(i)) continue;
    b.prevX = b.x;
    b.prevY = b.y;
    const v = DIR_VEC[b.dir];
    b.x += v.x * b.speed * dt;
    b.y += v.y * b.speed * dt;

    if (b.x <= 2 || b.x >= BOARD_PX - 2 || b.y <= 2 || b.y >= BOARD_PX - 2) {
      state.events.push({ type: 'hit_steel', x: b.x, y: b.y });
      deadBullets.add(i);
      continue;
    }

    if (handleBulletDestroy(state, b, b.x, b.y)) {
      deadBullets.add(i);
      if (state.phase === 'ended') break;
    }
  }

  // Bullet vs Bullet cancel (proximity + opposing sweep check to prevent tunneling)
  for (let i = 0; i < state.bullets.length; i += 1) {
    if (deadBullets.has(i)) continue;
    for (let j = i + 1; j < state.bullets.length; j += 1) {
      if (deadBullets.has(j)) continue;
      const a = state.bullets[i];
      const b = state.bullets[j];
      if (a.team === b.team) continue;
      const near = Math.hypot(a.x - b.x, a.y - b.y) <= BULLET_RADIUS * 3;
      const crossedH =
        Math.abs(a.y - b.y) <= 12 &&
        (a.prevX - b.prevX) * (a.x - b.x) <= 0;
      const crossedV =
        Math.abs(a.x - b.x) <= 12 &&
        (a.prevY - b.prevY) * (a.y - b.y) <= 0;
      if (near || crossedH || crossedV) {
        deadBullets.add(i);
        deadBullets.add(j);
        state.events.push({ type: 'bullet_clash', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        break;
      }
    }
  }

  // Bullet vs Tank hits
  if (state.phase === 'playing') {
    for (let i = 0; i < state.bullets.length; i += 1) {
      if (deadBullets.has(i)) continue;
      const b = state.bullets[i];
      for (const tank of state.tanks) {
        if (!tank.alive || tank.id === b.ownerId) continue;
        if (Math.abs(b.x - tank.x) > TANK_HALF + 2 || Math.abs(b.y - tank.y) > TANK_HALF + 2) continue;

        // Same team: friendly fire rule!
        if (b.team === tank.team) {
          if (tank.isEnemy) continue; // Enemies don't shoot each other
          deadBullets.add(i);
          if (state.friendlyFire && tank.shieldTimer <= 0) {
            tank.stunTimer = 2.0;
            state.events.push({ type: 'friendly_stun', x: tank.x, y: tank.y, tankId: tank.id });
          }
          break;
        }

        // Opposing team hit
        deadBullets.add(i);
        if (tank.shieldTimer > 0) {
          state.events.push({ type: 'hit_steel', x: b.x, y: b.y });
          break;
        }

        tank.hp -= 1;
        if (tank.hp > 0) {
          state.events.push({ type: 'armor_hit', x: tank.x, y: tank.y, tankId: tank.id });
          break;
        }

        // Destroyed!
        tank.alive = false;
        const killer = state.tanks.find((t) => t.id === b.ownerId);
        state.events.push({ type: 'explode', x: tank.x, y: tank.y, big: true, team: tank.team });

        if (tank.isEnemy) {
          const pts = ENEMY_SPECS[tank.kind]?.score || 100;
          if (killer) {
            killer.kills += 1;
            killer.score += pts;
          }
          state.teamKills[0] += 1;
          state.teamScore[0] += pts;
          if (tank.carrier) dropRandomPowerup(state, false);
        } else if (state.mode === 'coop') {
          tank.lives -= 1;
          if (tank.lives > 0) {
            tank.tier = 1;
            tank.respawnTimer = 1.6;
          }
        } else {
          // PVP kill
          if (killer) {
            killer.kills += 1;
            killer.score += 100;
          }
          state.teamKills[b.team] = (state.teamKills[b.team] || 0) + 1;
          state.teamScore[b.team] = (state.teamScore[b.team] || 0) + 100;
          tank.tier = Math.max(1, tank.tier - 1);
          tank.respawnTimer = 2.0;
        }
        break;
      }
    }
  }

  state.bullets = state.bullets.filter((_, i) => !deadBullets.has(i));
  // Prune dead enemies
  state.tanks = state.tanks.filter((t) => !t.isEnemy || t.alive);

  // Check win/loss conditions
  if (state.phase === 'playing') {
    if (state.mode === 'coop') {
      const anyPlayerLeft = state.tanks.some((t) => !t.isEnemy && (t.alive || t.lives > 0));
      const anyEnemyLeft = state.enemyQueue.length > 0 || state.tanks.some((t) => t.isEnemy && t.alive);
      if (!anyPlayerLeft) {
        state.phase = 'ended';
        state.winnerTeam = 1;
        state.endReason = 'all_players_down';
      } else if (!anyEnemyLeft) {
        state.phase = 'ended';
        state.winnerTeam = 0;
        state.endReason = 'wave_cleared';
      }
    } else if (state.mode === 'pvp_elim') {
      if (state.teamKills[0] >= state.targetKills) {
        state.phase = 'ended';
        state.winnerTeam = 0;
        state.endReason = 'kill_target';
      } else if (state.teamKills[1] >= state.targetKills) {
        state.phase = 'ended';
        state.winnerTeam = 1;
        state.endReason = 'kill_target';
      } else if (state.timeLeft <= 0 && state.teamKills[0] !== state.teamKills[1]) {
        state.phase = 'ended';
        state.winnerTeam = state.teamKills[0] > state.teamKills[1] ? 0 : 1;
        state.endReason = 'time_up';
      }
    } else if (state.mode === 'pvp_base') {
      if (state.timeLeft <= 0) {
        state.phase = 'ended';
        state.winnerTeam = state.teamKills[0] === state.teamKills[1] ? -1 : state.teamKills[0] > state.teamKills[1] ? 0 : 1;
        state.endReason = 'time_up';
      }
    }
  }

  return state;
}

export function encodeGrid(grid) {
  let s = '';
  for (let i = 0; i < grid.length; i += 1) s += grid[i];
  return s;
}

export function serializeSnapshot(state, includeMap = true) {
  const snap = {
    mode: state.mode,
    stage: state.stage,
    mapIndex: state.mapIndex,
    mapName: state.mapName,
    mapVersion: state.mapVersion,
    phase: state.phase,
    winnerTeam: state.winnerTeam,
    endReason: state.endReason,
    countdown: Number(state.countdown.toFixed(2)),
    timeLeft: Math.ceil(state.timeLeft),
    timeElapsed: Math.floor(state.timeElapsed),
    steelSoft: state.steelSoft,
    friendlyFire: state.friendlyFire,
    targetKills: state.targetKills,
    enemiesLeft: state.enemyQueue.length + state.tanks.filter((t) => t.isEnemy && t.alive).length,
    bases: {
      0: Boolean(state.bases[0]?.alive),
      1: Boolean(state.bases[1]?.alive),
    },
    teamKills: { ...state.teamKills },
    teamScore: { ...state.teamScore },
    tanks: state.tanks.map((t) => ({
      id: t.id,
      name: t.name,
      team: t.team,
      isBot: t.isBot,
      isEnemy: t.isEnemy,
      kind: t.kind,
      carrier: t.carrier,
      x: Math.round(t.x * 10) / 10,
      y: Math.round(t.y * 10) / 10,
      dir: t.dir,
      hp: t.hp,
      maxHp: t.maxHp,
      lives: t.lives,
      tier: t.tier,
      alive: t.alive,
      shield: t.shieldTimer > 0,
      stunned: t.stunTimer > 0,
      frozen: t.freezeTimer > 0,
      recoil: Math.round(t.recoil * 100) / 100,
      moving: t.moving,
      kills: t.kills,
      score: t.score,
    })),
    bullets: state.bullets.map((b) => ({
      id: b.id,
      team: b.team,
      x: Math.round(b.x * 10) / 10,
      y: Math.round(b.y * 10) / 10,
      dir: b.dir,
      breakSteel: b.breakSteel,
    })),
    powerups: state.powerups.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: Math.round(p.x),
      y: Math.round(p.y),
      ttl: Math.ceil(p.ttl),
    })),
    events: state.events.slice(0, 20),
  };
  if (includeMap) snap.mapStr = encodeGrid(state.grid);
  return snap;
}
