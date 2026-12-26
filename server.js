import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  BOARD_SIZE,
  EMPTY,
  BLACK,
  WHITE,
  createBoard,
  isInBounds,
  checkWin,
  checkForbidden,
  getForbiddenReasonLabel,
  formatCoord,
  oppositeColor,
} from './public/js/gomoku-engine.js';
import { createMahjongManager } from './server/mahjong-server.js';
import { createHexMahjongManager } from './server/hex-mahjong-server.js';
import { createDrawManager } from './server/draw-server.js';
import { createZjhManager } from './server/zjh-server.js';
import { createDdzManager } from './server/ddz-server.js';
import { createTankManager } from './server/tank-server.js';
import { createMonopolyManager } from './server/monopoly-server.js';
import { createXqManager } from './server/xiangqi-server.js';
import { createSgsManager } from './server/sgs-server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 兜底防护：单个连接的 ECONNRESET / EPIPE 等网络错误不应击穿整个游戏服务进程
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception (kept alive):', err);
});
process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection (kept alive):', err);
});

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const MAX_ROOMS = 1000;
const MAX_CHAT_HISTORY = 80;
const MAX_CHAT_LENGTH = 120;
const MAX_NICKNAME_LENGTH = 16;
const DISCONNECT_GRACE_MS = 60_000;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;
const VALID_TIMERS = new Set([0, 30, 60, 90]);
const VALID_RULES = new Set(['standard', 'renju']);
const VALID_COLOR_PREFS = new Set(['black', 'white', 'random']);

/** @type {Map<string, Room>} */
const rooms = new Map();
/** @type {Map<string, any>} */
const mjRooms = new Map();
const hexRooms = new Map();
/** @type {Map<string, any>} */
const dgRooms = new Map();
/** @type {Map<string, any>} */
const zjhRooms = new Map();
/** @type {Map<string, any>} */
const ddzRooms = new Map();
/** @type {Map<string, any>} */
const tankRooms = new Map();
/** @type {Map<string, any>} */
const monoRooms = new Map();
const xqRooms = new Map();
const sgsRooms = new Map();

function sanitizeText(input, maxLen) {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

function normalizeRoomCode(code) {
  if (typeof code !== 'string') return '';
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = '';
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!rooms.has(code) && !mjRooms.has(code) && !hexRooms.has(code) && !dgRooms.has(code) && !zjhRooms.has(code) && !ddzRooms.has(code) && !tankRooms.has(code) && !monoRooms.has(code) && !xqRooms.has(code) && !sgsRooms.has(code)) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, ROOM_CODE_LENGTH);
}

function createId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function isClientConnected(client) {
  if (!client) return false;
  if (client.ws && client.ws.readyState === WebSocket.OPEN) return true;
  if (client.res && !client.res.writableEnded && !client.res.destroyed) return true;
  return false;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* 连接正在断开，忽略 */
    }
  }
}

function sendToClient(client, payload) {
  if (!client) return;
  if (client.ws && client.ws.readyState === WebSocket.OPEN) {
    try {
      client.ws.send(JSON.stringify(payload));
    } catch {
      /* 连接正在断开，忽略 */
    }
  } else if (client.res && !client.res.writableEnded && !client.res.destroyed) {
    try {
      client.res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {
      /* SSE 流已断开，忽略 */
    }
  }
}

function createRoom({ rule, turnTime, hostColorPref, hostClient }) {
  const code = generateRoomCode();
  const now = Date.now();
  const assignedHostColor =
    hostColorPref === 'random'
      ? Math.random() < 0.5
        ? BLACK
        : WHITE
      : hostColorPref === 'white'
        ? WHITE
        : BLACK;

  const room = {
    code,
    gameType: 'gomoku',
    rule: VALID_RULES.has(rule) ? rule : 'standard',
    turnTime: VALID_TIMERS.has(turnTime) ? turnTime : 60,
    hostColorPref: VALID_COLOR_PREFS.has(hostColorPref) ? hostColorPref : 'black',
    hostToken: hostClient.token,
    createdAt: now,
    updatedAt: now,
    phase: 'waiting', // 'waiting' | 'playing' | 'finished'
    board: createBoard(),
    moves: [], // { r, c, color, step, ts }
    currentTurn: BLACK,
    winner: EMPTY, // EMPTY | BLACK | WHITE | 'draw'
    winLine: [],
    finishReason: null, // 'five' | 'resign' | 'timeout' | 'draw_agree' | 'board_full' | 'opponent_left'
    turnDeadline: null,
    roundNumber: 1,
    scores: {
      [BLACK]: 0,
      [WHITE]: 0,
      draws: 0,
    },
    seats: {
      [BLACK]: null,
      [WHITE]: null,
    },
    /** @type {Map<string, ClientInfo>} */
    clients: new Map(), // token -> ClientInfo
    chat: [],
    pendingUndo: null, // { byColor, byToken, targetStep, createdAt }
    pendingDraw: null, // { byColor, byToken, createdAt }
    rematchVotes: new Set(), // tokens
    turnTimerHandle: null,
    emptySince: null,
  };

  room.seats[assignedHostColor] = {
    token: hostClient.token,
    name: hostClient.name,
    connected: true,
    disconnectedAt: null,
    graceHandle: null,
  };
  room.clients.set(hostClient.token, hostClient);
  hostClient.roomCode = code;

  rooms.set(code, room);
  addSystemChat(room, `${hostClient.name} 创建了房间 #${code}，等待对手入座`);
  return room;
}

function getSeatColor(room, token) {
  if (room.seats[BLACK]?.token === token) return BLACK;
  if (room.seats[WHITE]?.token === token) return WHITE;
  return null;
}

function getSeatedCount(room) {
  return (room.seats[BLACK] ? 1 : 0) + (room.seats[WHITE] ? 1 : 0);
}

function getOnlineSpectators(room) {
  const spectators = [];
  for (const [token, client] of room.clients.entries()) {
    if (!getSeatColor(room, token) && isClientConnected(client)) {
      spectators.push({ name: client.name });
    }
  }
  return spectators;
}

function addSystemChat(room, text) {
  const msg = {
    id: createId('msg'),
    type: 'system',
    text,
    ts: Date.now(),
  };
  room.chat.push(msg);
  if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
  return msg;
}

function clearTurnTimer(room) {
  if (room.turnTimerHandle) {
    clearTimeout(room.turnTimerHandle);
    room.turnTimerHandle = null;
  }
  room.turnDeadline = null;
}

function scheduleTurnTimer(room) {
  clearTurnTimer(room);
  if (room.phase !== 'playing' || room.turnTime <= 0) return;

  const expectedStep = room.moves.length;
  const expectedTurn = room.currentTurn;
  room.turnDeadline = Date.now() + room.turnTime * 1000;

  room.turnTimerHandle = setTimeout(() => {
    if (
      room.phase !== 'playing' ||
      room.moves.length !== expectedStep ||
      room.currentTurn !== expectedTurn
    ) {
      return;
    }
    const loserColor = room.currentTurn;
    const winnerColor = oppositeColor(loserColor);
    const loserName = room.seats[loserColor]?.name || (loserColor === BLACK ? '黑方' : '白方');
    finishGame(room, winnerColor, [], 'timeout', `${loserName} 思考超时，${winnerColor === BLACK ? '黑方' : '白方'} 获胜`);
  }, room.turnTime * 1000 + 80);
}

function clearPendingRequests(room) {
  room.pendingUndo = null;
  room.pendingDraw = null;
}

function finishGame(room, winner, winLine, reason, summaryText) {
  clearTurnTimer(room);
  clearPendingRequests(room);
  room.phase = 'finished';
  room.winner = winner;
  room.winLine = winLine || [];
  room.finishReason = reason;
  room.rematchVotes.clear();
  room.updatedAt = Date.now();

  if (winner === BLACK) room.scores[BLACK] += 1;
  else if (winner === WHITE) room.scores[WHITE] += 1;
  else if (winner === 'draw') room.scores.draws += 1;

  if (summaryText) {
    addSystemChat(room, summaryText);
  }
  broadcastRoomState(room, { event: 'game_over', reason, winner });
}

function startNewRound(room, swapColors = false) {
  clearTurnTimer(room);
  clearPendingRequests(room);
  if (swapColors) {
    const prevBlack = room.seats[BLACK];
    const prevWhite = room.seats[WHITE];
    room.seats[BLACK] = prevWhite;
    room.seats[WHITE] = prevBlack;
    const prevBlackScore = room.scores[BLACK];
    room.scores[BLACK] = room.scores[WHITE];
    room.scores[WHITE] = prevBlackScore;
  }

  room.board = createBoard();
  room.moves = [];
  room.currentTurn = BLACK;
  room.winner = EMPTY;
  room.winLine = [];
  room.finishReason = null;
  room.rematchVotes.clear();
  room.phase = 'playing';
  room.updatedAt = Date.now();

  scheduleTurnTimer(room);
  const blackName = room.seats[BLACK]?.name || '黑方';
  const whiteName = room.seats[WHITE]?.name || '白方';
  addSystemChat(room, `第 ${room.roundNumber} 局开始：${blackName}（黑） vs ${whiteName}（白）`);
  broadcastRoomState(room, { event: 'game_start', roundNumber: room.roundNumber });
}

function serializeRoomForClient(room, token) {
  const myColor = getSeatColor(room, token);
  const seatSummary = (color) => {
    const s = room.seats[color];
    if (!s) return null;
    return {
      name: s.name,
      connected: s.connected,
      disconnectedAt: s.disconnectedAt,
      isHost: s.token === room.hostToken,
      isMe: s.token === token,
      rematchReady: room.rematchVotes.has(s.token),
      moveCount: room.moves.filter((m) => m.color === color).length,
    };
  };

  return {
    code: room.code,
    gameType: room.gameType || 'gomoku',
    rule: room.rule,
    turnTime: room.turnTime,
    phase: room.phase,
    board: room.board,
    moves: room.moves,
    currentTurn: room.currentTurn,
    winner: room.winner,
    winLine: room.winLine,
    finishReason: room.finishReason,
    turnDeadline: room.turnDeadline,
    serverTime: Date.now(),
    roundNumber: room.roundNumber,
    scores: room.scores,
    seats: {
      [BLACK]: seatSummary(BLACK),
      [WHITE]: seatSummary(WHITE),
    },
    spectatorCount: getOnlineSpectators(room).length,
    myRole: myColor === BLACK ? 'black' : myColor === WHITE ? 'white' : 'spectator',
    myColor: myColor || 0,
    isHost: room.hostToken === token,
    pendingUndo: room.pendingUndo
      ? { byColor: room.pendingUndo.byColor, targetStep: room.pendingUndo.targetStep }
      : null,
    pendingDraw: room.pendingDraw ? { byColor: room.pendingDraw.byColor } : null,
    chat: room.chat.slice(-50),
  };
}

function broadcastRoomState(room, meta = null) {
  for (const [token, client] of room.clients.entries()) {
    if (isClientConnected(client)) {
      const payload = {
        type: 'room_state',
        state: serializeRoomForClient(room, token),
      };
      if (meta) payload.meta = meta;
      sendToClient(client, payload);
    }
  }
}

function broadcastEvent(room, payload) {
  for (const client of room.clients.values()) {
    if (isClientConnected(client)) {
      sendToClient(client, payload);
    }
  }
}

function clearSeatGraceTimer(seat) {
  if (seat && seat.graceHandle) {
    clearTimeout(seat.graceHandle);
    seat.graceHandle = null;
  }
}

function transferHostIfNeeded(room) {
  if (room.seats[BLACK]?.token === room.hostToken || room.seats[WHITE]?.token === room.hostToken) {
    return;
  }
  const nextHost = room.seats[BLACK]?.token || room.seats[WHITE]?.token || null;
  if (nextHost) room.hostToken = nextHost;
}

function updateEmptySince(room) {
  let hasOpen = false;
  for (const client of room.clients.values()) {
    if (isClientConnected(client)) {
      hasOpen = true;
      break;
    }
  }
  room.emptySince = hasOpen ? null : Date.now();
}

function removePlayerFromSeat(room, color, reasonText) {
  const seat = room.seats[color];
  if (!seat) return;
  clearSeatGraceTimer(seat);
  const removedName = seat.name;
  room.seats[color] = null;
  room.rematchVotes.delete(seat.token);
  clearPendingRequests(room);
  transferHostIfNeeded(room);
  room.updatedAt = Date.now();

  if (room.phase === 'playing') {
    const remainingColor = oppositeColor(color);
    const remainingSeat = room.seats[remainingColor];
    if (remainingSeat) {
      finishGame(
        room,
        remainingColor,
        [],
        'opponent_left',
        reasonText || `${removedName} 已离开房间，${remainingSeat.name} 获胜`
      );
      return;
    }
    clearTurnTimer(room);
    room.phase = 'waiting';
  } else {
    addSystemChat(room, reasonText || `${removedName} 离开了座位`);
    if (room.phase === 'finished' && getSeatedCount(room) < 2) {
      room.phase = 'waiting';
    }
  }

  updateEmptySince(room);
  broadcastRoomState(room, { event: 'player_left', name: removedName });
}

function detachClientFromRoom(client, { voluntary = false } = {}) {
  const code = client.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  client.roomCode = null;
  if (!room) return;

  const existing = room.clients.get(client.token);
  if (
    existing &&
    ((existing.ws && client.ws && existing.ws !== client.ws) ||
      (existing.res && client.res && existing.res !== client.res) ||
      (existing.ws && !client.ws) ||
      (existing.res && !client.res))
  ) {
    if (!voluntary) return;
  }
  if (existing) {
    if (client.ws && existing.ws === client.ws) existing.ws = null;
    if (client.res && existing.res === client.res) existing.res = null;
  }

  const color = getSeatColor(room, client.token);
  if (color) {
    const seat = room.seats[color];
    if (voluntary) {
      room.clients.delete(client.token);
      removePlayerFromSeat(room, color, `${client.name} 主动离开了房间`);
      return;
    }

    if (seat) {
      seat.connected = false;
      seat.disconnectedAt = Date.now();
      clearSeatGraceTimer(seat);
      addSystemChat(room, `${seat.name} 暂时掉线，保留座位 60 秒等待重连`);
      seat.graceHandle = setTimeout(() => {
        if (room.seats[color] && room.seats[color].token === client.token && !room.seats[color].connected) {
          room.clients.delete(client.token);
          removePlayerFromSeat(room, color, `${seat.name} 离线超时，已自动离座`);
        }
      }, DISCONNECT_GRACE_MS);
    }
  } else {
    room.clients.delete(client.token);
  }

  updateEmptySince(room);
  broadcastRoomState(room);
}

function attachClientToRoom(room, client) {
  room.clients.set(client.token, client);
  client.roomCode = room.code;
  room.emptySince = null;
  room.updatedAt = Date.now();

  const existingColor = getSeatColor(room, client.token);
  if (existingColor) {
    const seat = room.seats[existingColor];
    const wasDisconnected = !seat.connected;
    clearSeatGraceTimer(seat);
    seat.connected = true;
    seat.disconnectedAt = null;
    if (client.name) seat.name = client.name;
    if (wasDisconnected) {
      addSystemChat(room, `${seat.name} 已重新连接回到棋室`);
    }
    broadcastRoomState(room, { event: wasDisconnected ? 'player_reconnected' : 'sync' });
    return;
  }

  // Try taking an empty seat
  let seatToTake = null;
  if (!room.seats[BLACK]) seatToTake = BLACK;
  else if (!room.seats[WHITE]) seatToTake = WHITE;

  if (seatToTake) {
    room.seats[seatToTake] = {
      token: client.token,
      name: client.name,
      connected: true,
      disconnectedAt: null,
      graceHandle: null,
    };
    addSystemChat(room, `${client.name} 加入房间并执${seatToTake === BLACK ? '黑' : '白'}`);
    if (getSeatedCount(room) === 2 && room.phase === 'waiting') {
      room.roundNumber = Math.max(1, room.roundNumber);
      startNewRound(room, false);
    } else {
      broadcastRoomState(room, { event: 'player_joined', name: client.name });
    }
  } else {
    addSystemChat(room, `${client.name} 进入了观战席`);
    broadcastRoomState(room, { event: 'spectator_joined', name: client.name });
  }
}

// Express App Setup
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

/** @type {Map<string, any>} */
const sseClients = new Map();

function getOrCreateSseClient(token) {
  let c = sseClients.get(token);
  if (!c) {
    c = {
      ws: null,
      res: null,
      token,
      name: '棋友',
      roomCode: null,
      isAlive: true,
      lastChatAt: 0,
      keepaliveTimer: null,
      replyBuffer: null,
    };
    sseClients.set(token, c);
  }
  return c;
}

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    activeRooms: rooms.size + mjRooms.size + hexRooms.size + dgRooms.size + zjhRooms.size + ddzRooms.size + tankRooms.size + monoRooms.size + xqRooms.size + sgsRooms.size,
    uptimeSec: Math.floor(process.uptime()),
  });
});

app.get('/api/games/stats', (_req, res) => {
  const stats = {};
  for (const room of rooms.values()) {
    const g = room.gameType || 'gomoku';
    if (!stats[g]) stats[g] = { rooms: 0, players: 0 };
    stats[g].rooms += 1;
    stats[g].players += getSeatedCount(room) + getOnlineSpectators(room).length;
  }
  const mjStats = mahjongManager.getOnlineStats();
  if (mjStats.rooms > 0) stats.mahjong = mjStats;
  const hexStats = hexMahjongManager.getOnlineStats();
  if (hexStats.rooms > 0) stats['hex-mahjong'] = hexStats;
  const dgStats = drawManager.getOnlineStats();
  if (dgStats.rooms > 0) stats.draw = dgStats;
  const zjhStats = zjhManager.getOnlineStats();
  if (zjhStats.rooms > 0) stats.zjh = zjhStats;
  const ddzStats = ddzManager.getOnlineStats();
  if (ddzStats.rooms > 0) stats.doudizhu = ddzStats;
  const tankStats = tankManager.getOnlineStats();
  if (tankStats.rooms > 0) stats.tank = tankStats;
  const monoStats = monopolyManager.getOnlineStats();
  if (monoStats.rooms > 0) stats.monopoly = monoStats;
  const xqStats = xqManager.getOnlineStats();
  if (xqStats.rooms > 0) stats.xiangqi = xqStats;
  const sgsStats = sgsManager.getOnlineStats();
  if (sgsStats.rooms > 0) stats.sgs = sgsStats;
  res.json({ stats, totalRooms: rooms.size + mjRooms.size + hexRooms.size + dgRooms.size + zjhRooms.size + ddzRooms.size + tankRooms.size + monoRooms.size + xqRooms.size + sgsRooms.size });
});

app.get('/api/rooms/:code', (req, res) => {
  const code = normalizeRoomCode(req.params.code);
  const mjSummary = mahjongManager.getRoomSummary(code);
  if (mjSummary) return res.json(mjSummary);
  const hexSummary = hexMahjongManager.getRoomSummary(code);
  if (hexSummary) return res.json(hexSummary);
  const dgSummary = drawManager.getRoomSummary(code);
  if (dgSummary) return res.json(dgSummary);
  const zjhSummary = zjhManager.getRoomSummary(code);
  if (zjhSummary) return res.json(zjhSummary);
  const ddzSummary = ddzManager.getRoomSummary(code);
  if (ddzSummary) return res.json(ddzSummary);
  const tankSummary = tankManager.getRoomSummary(code);
  if (tankSummary) return res.json(tankSummary);
  const monoSummary = monopolyManager.getRoomSummary(code);
  if (monoSummary) return res.json(monoSummary);
  const xqSummary = xqManager.getRoomSummary(code);
  if (xqSummary) return res.json(xqSummary);
  const sgsSummary = sgsManager.getRoomSummary(code);
  if (sgsSummary) return res.json(sgsSummary);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ exists: false, message: '未找到该房间，请核对六位房号' });
  }
  return res.json({
    exists: true,
    code: room.code,
    gameType: room.gameType || 'gomoku',
    rule: room.rule,
    turnTime: room.turnTime,
    phase: room.phase,
    seatedCount: getSeatedCount(room),
    isFull: getSeatedCount(room) >= 2,
    spectatorCount: getOnlineSpectators(room).length,
    players: {
      black: room.seats[BLACK]?.name || null,
      white: room.seats[WHITE]?.name || null,
    },
  });
});

// Server-Sent Events stream fallback (for proxies/sandboxes blocking WebSocket upgrade)
app.get('/api/events', (req, res) => {
  const token = sanitizeText(String(req.query.token || ''), 64);
  if (!token) {
    return res.status(400).end('Missing token');
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.on('error', () => {
    /* 客户端强制断开（RST/EPIPE）时忽略，交由 req close 清理 */
  });

  const client = getOrCreateSseClient(token);
  if (client.keepaliveTimer) clearInterval(client.keepaliveTimer);
  client.res = res;
  client.isAlive = true;

  res.write(`data: ${JSON.stringify({ type: 'sse_ready', serverTime: Date.now() })}\n\n`);

  if (client.roomCode && rooms.has(client.roomCode)) {
    const room = rooms.get(client.roomCode);
    room.clients.set(client.token, client);
    const seatColor = getSeatColor(room, client.token);
    let reconnected = false;
    if (seatColor && room.seats[seatColor]) {
      reconnected = !room.seats[seatColor].connected;
      clearSeatGraceTimer(room.seats[seatColor]);
      room.seats[seatColor].connected = true;
      room.seats[seatColor].disconnectedAt = null;
    }
    if (reconnected) {
      addSystemChat(room, `${room.seats[seatColor].name} 已重新连接回到棋室`);
      broadcastRoomState(room, { event: 'player_reconnected' });
    } else {
      sendToClient(client, {
        type: 'room_state',
        state: serializeRoomForClient(room, client.token),
      });
    }
  } else if (client.roomCode && mjRooms.has(client.roomCode)) {
    mahjongManager.pushSseReconnect(mjRooms.get(client.roomCode), client);
  } else if (client.roomCode && hexRooms.has(client.roomCode)) {
    hexMahjongManager.pushSseReconnect(hexRooms.get(client.roomCode), client);
  } else if (client.roomCode && dgRooms.has(client.roomCode)) {
    drawManager.pushSseReconnect(dgRooms.get(client.roomCode), client);
  } else if (client.roomCode && zjhRooms.has(client.roomCode)) {
    zjhManager.pushSseReconnect(zjhRooms.get(client.roomCode), client);
  } else if (client.roomCode && ddzRooms.has(client.roomCode)) {
    ddzManager.pushSseReconnect(ddzRooms.get(client.roomCode), client);
  } else if (client.roomCode && tankRooms.has(client.roomCode)) {
    tankManager.pushSseReconnect(tankRooms.get(client.roomCode), client);
  } else if (client.roomCode && monoRooms.has(client.roomCode)) {
    monopolyManager.pushSseReconnect(monoRooms.get(client.roomCode), client);
  } else if (client.roomCode && xqRooms.has(client.roomCode)) {
    xqManager.pushSseReconnect(xqRooms.get(client.roomCode), client);
  } else if (client.roomCode && sgsRooms.has(client.roomCode)) {
    sgsManager.pushSseReconnect(sgsRooms.get(client.roomCode), client);
  }

  client.keepaliveTimer = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(client.keepaliveTimer);
      client.keepaliveTimer = null;
      return;
    }
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(client.keepaliveTimer);
      client.keepaliveTimer = null;
    }
  }, 15_000);

  req.on('close', () => {
    clearInterval(client.keepaliveTimer);
    client.keepaliveTimer = null;
    if (client.res === res) {
      const snapshot = { ...client, res };
      client.res = null;
      if (snapshot.roomCode && mjRooms.has(snapshot.roomCode)) {
        mahjongManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && hexRooms.has(snapshot.roomCode)) {
        hexMahjongManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && dgRooms.has(snapshot.roomCode)) {
        drawManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && zjhRooms.has(snapshot.roomCode)) {
        zjhManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && ddzRooms.has(snapshot.roomCode)) {
        ddzManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && tankRooms.has(snapshot.roomCode)) {
        tankManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && monoRooms.has(snapshot.roomCode)) {
        monopolyManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && xqRooms.has(snapshot.roomCode)) {
        xqManager.detachClient(snapshot, { voluntary: false });
      } else if (snapshot.roomCode && sgsRooms.has(snapshot.roomCode)) {
        sgsManager.detachClient(snapshot, { voluntary: false });
      } else {
        detachClientFromRoom(snapshot, { voluntary: false });
      }
      if (!client.roomCode) sseClients.delete(token);
    }
  });
});

// HTTP POST action fallback paired with /api/events
app.post('/api/action', (req, res) => {
  const msg = req.body;
  if (!msg || typeof msg.type !== 'string') {
    return res.status(400).json({ ok: false, events: [{ type: 'error', message: '请求格式无效' }] });
  }
  const token = sanitizeText(msg.playerToken, 64) || createId('tok');
  const client = getOrCreateSseClient(token);
  const events = [];
  client.replyBuffer = events;
  try {
    handleClientMessage(client, { ...msg, playerToken: token });
  } catch (err) {
    console.error('HTTP action error:', err);
    events.push({ type: 'error', message: '操作处理失败，请重试' });
  } finally {
    client.replyBuffer = null;
  }
  return res.json({ ok: true, playerToken: token, events });
});

// Redirect legacy root invite links (/?room=XXXXXX) to the matching game room page
app.get('/', (req, res, next) => {
  const rawRoom = typeof req.query.room === 'string' ? req.query.room : '';
  const code = normalizeRoomCode(rawRoom);
  if (code.length >= 4) {
    const gameType = mjRooms.has(code)
      ? 'mahjong'
      : hexRooms.has(code)
        ? 'hex-mahjong'
      : dgRooms.has(code)
        ? 'draw'
        : zjhRooms.has(code)
          ? 'zjh'
          : ddzRooms.has(code)
            ? 'doudizhu'
            : tankRooms.has(code)
              ? 'tank'
            : monoRooms.has(code)
              ? 'monopoly'
            : xqRooms.has(code)
              ? 'xiangqi'
            : sgsRooms.has(code)
              ? 'sgs'
              : (rooms.get(code)?.gameType || 'gomoku');
    return res.redirect(302, `/games/${gameType}/?room=${encodeURIComponent(code)}`);
  }
  return next();
});

app.use((req, res, next) => {
  if (req.method === 'GET' && req.path === '/games/gomoku') {
    return res.redirect(301, '/games/gomoku/');
  }
  if (req.method === 'GET' && req.path === '/games/mahjong') {
    return res.redirect(301, '/games/mahjong/');
  }
  if (req.method === 'GET' && req.path === '/games/hex-mahjong') {
    return res.redirect(301, '/games/hex-mahjong/');
  }
  if (req.method === 'GET' && req.path === '/games/draw') {
    return res.redirect(301, '/games/draw/');
  }
  if (req.method === 'GET' && req.path === '/games/zjh') {
    return res.redirect(301, '/games/zjh/');
  }
  if (req.method === 'GET' && req.path === '/games/doudizhu') {
    return res.redirect(301, '/games/doudizhu/');
  }
  if (req.method === 'GET' && req.path === '/games/tank') {
    return res.redirect(301, '/games/tank/');
  }
  if (req.method === 'GET' && req.path === '/games/monopoly') {
    return res.redirect(301, '/games/monopoly/');
  }
  if (req.method === 'GET' && req.path === '/games/xiangqi') {
    return res.redirect(301, '/games/xiangqi/');
  }
  if (req.method === 'GET' && req.path === '/games/sgs') {
    return res.redirect(301, '/games/sgs/');
  }
  return next();
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get('/games/gomoku/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'gomoku', 'index.html'));
});

app.get('/games/gomoku/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'gomoku', 'index.html'));
});

app.get('/games/mahjong/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'mahjong', 'index.html'));
});

app.get('/games/mahjong/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'mahjong', 'index.html'));
});

app.get('/games/hex-mahjong/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'hex-mahjong', 'index.html'));
});

app.get('/games/hex-mahjong/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'hex-mahjong', 'index.html'));
});

app.get('/games/draw/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'draw', 'index.html'));
});

app.get('/games/draw/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'draw', 'index.html'));
});

app.get('/games/zjh/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'zjh', 'index.html'));
});

app.get('/games/zjh/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'zjh', 'index.html'));
});

app.get('/games/doudizhu/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'doudizhu', 'index.html'));
});

app.get('/games/doudizhu/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'doudizhu', 'index.html'));
});

app.get('/games/tank/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'tank', 'index.html'));
});

app.get('/games/tank/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'tank', 'index.html'));
});

app.get('/games/monopoly/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'monopoly', 'index.html'));
});

app.get('/games/monopoly/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'monopoly', 'index.html'));
});

app.get('/games/xiangqi/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'xiangqi', 'index.html'));
});

app.get('/games/xiangqi/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'xiangqi', 'index.html'));
});

app.get('/games/sgs/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'sgs', 'index.html'));
});

app.get('/games/sgs/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'sgs', 'index.html'));
});

app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

function replyDirect(client, payload) {
  if (Array.isArray(client.replyBuffer)) {
    client.replyBuffer.push(payload);
  } else {
    sendToClient(client, payload);
  }
}

const mahjongManager = createMahjongManager({
  roomsMap: mjRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const hexMahjongManager = createHexMahjongManager({
  roomsMap: hexRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const drawManager = createDrawManager({
  roomsMap: dgRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const zjhManager = createZjhManager({
  roomsMap: zjhRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const ddzManager = createDdzManager({
  roomsMap: ddzRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const tankManager = createTankManager({
  roomsMap: tankRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const monopolyManager = createMonopolyManager({
  roomsMap: monoRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const xqManager = createXqManager({
  roomsMap: xqRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

const sgsManager = createSgsManager({
  roomsMap: sgsRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
});

wss.on('connection', (ws) => {
  const client = {
    ws,
    res: null,
    token: null,
    name: '棋友',
    roomCode: null,
    isAlive: true,
    lastChatAt: 0,
    replyBuffer: null,
  };

  ws.on('pong', () => {
    client.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendJson(ws, { type: 'error', message: '请求格式无效' });
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    try {
      handleClientMessage(client, msg);
    } catch (err) {
      console.error('WS message handler error:', err);
      sendJson(ws, { type: 'error', message: '操作处理失败，请重试' });
    }
  });

  ws.on('close', () => {
    if (client.roomCode && mjRooms.has(client.roomCode)) {
      mahjongManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && hexRooms.has(client.roomCode)) {
      hexMahjongManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && dgRooms.has(client.roomCode)) {
      drawManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && zjhRooms.has(client.roomCode)) {
      zjhManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && ddzRooms.has(client.roomCode)) {
      ddzManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && tankRooms.has(client.roomCode)) {
      tankManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && monoRooms.has(client.roomCode)) {
      monopolyManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && xqRooms.has(client.roomCode)) {
      xqManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && sgsRooms.has(client.roomCode)) {
      sgsManager.detachClient(client, { voluntary: false });
    } else {
      detachClientFromRoom(client, { voluntary: false });
    }
  });

  ws.on('error', () => {
    if (client.roomCode && mjRooms.has(client.roomCode)) {
      mahjongManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && hexRooms.has(client.roomCode)) {
      hexMahjongManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && dgRooms.has(client.roomCode)) {
      drawManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && zjhRooms.has(client.roomCode)) {
      zjhManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && ddzRooms.has(client.roomCode)) {
      ddzManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && tankRooms.has(client.roomCode)) {
      tankManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && monoRooms.has(client.roomCode)) {
      monopolyManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && xqRooms.has(client.roomCode)) {
      xqManager.detachClient(client, { voluntary: false });
    } else if (client.roomCode && sgsRooms.has(client.roomCode)) {
      sgsManager.detachClient(client, { voluntary: false });
    } else {
      detachClientFromRoom(client, { voluntary: false });
    }
  });
});

function handleClientMessage(client, msg) {
  if (msg.type === 'ping') {
    const reply = { type: 'pong', serverTime: Date.now() };
    if (Number.isFinite(msg.clientTime)) reply.clientTime = msg.clientTime;
    replyDirect(client, reply);
    return;
  }

  if (msg.type.startsWith('mj_')) {
    mahjongManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('hx_')) {
    hexMahjongManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('dg_')) {
    drawManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('zjh_')) {
    zjhManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('ddz_')) {
    ddzManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('tank_')) {
    tankManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('mono_')) {
    monopolyManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('sgs_')) {
    sgsManager.handleMessage(client, msg);
    return;
  }

  if (msg.type.startsWith('xq_')) {
    xqManager.handleMessage(client, msg);
    return;
  }

  if (msg.type === 'create_room') {
    if (rooms.size >= MAX_ROOMS) {
      replyDirect(client, { type: 'error', message: '当前在线棋室已满，请稍后再试' });
      return;
    }
    if (client.roomCode) detachClientFromRoom(client, { voluntary: true });

    client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
    client.name = sanitizeText(msg.name, MAX_NICKNAME_LENGTH) || '雅客';
    const room = createRoom({
      rule: msg.rule,
      turnTime: Number(msg.turnTime),
      hostColorPref: msg.colorPref,
      hostClient: client,
    });
    replyDirect(client, {
      type: 'room_joined',
      playerToken: client.token,
      state: serializeRoomForClient(room, client.token),
    });
    return;
  }

  if (msg.type === 'join_room') {
    const code = normalizeRoomCode(msg.code);
    const room = rooms.get(code);
    if (!room) {
      replyDirect(client, { type: 'error', code: 'ROOM_NOT_FOUND', message: '房间不存在或已解散，请检查房号' });
      return;
    }
    if (client.roomCode && client.roomCode !== code) {
      detachClientFromRoom(client, { voluntary: true });
    }
    client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
    client.name = sanitizeText(msg.name, MAX_NICKNAME_LENGTH) || '棋友';
    attachClientToRoom(room, client);
    replyDirect(client, {
      type: 'room_joined',
      playerToken: client.token,
      state: serializeRoomForClient(room, client.token),
    });
    return;
  }

  if (msg.type === 'leave_room') {
    detachClientFromRoom(client, { voluntary: true });
    replyDirect(client, { type: 'left_room' });
    return;
  }

  // Room-scoped actions below
  const room = client.roomCode ? rooms.get(client.roomCode) : null;
  if (!room) {
    replyDirect(client, { type: 'error', message: '您当前不在任何房间中' });
    return;
  }

  const myColor = getSeatColor(room, client.token);

  if (msg.type === 'take_seat') {
    if (myColor) return;
    let openColor = null;
    if (!room.seats[BLACK]) openColor = BLACK;
    else if (!room.seats[WHITE]) openColor = WHITE;
    if (!openColor) {
      replyDirect(client, { type: 'error', message: '当前座位已满' });
      return;
    }
    room.seats[openColor] = {
      token: client.token,
      name: client.name,
      connected: true,
      disconnectedAt: null,
      graceHandle: null,
    };
    addSystemChat(room, `${client.name} 从观战席入座，执${openColor === BLACK ? '黑' : '白'}`);
    if (getSeatedCount(room) === 2 && room.phase === 'waiting') {
      startNewRound(room, false);
    } else {
      broadcastRoomState(room, { event: 'player_joined', name: client.name });
    }
    return;
  }

  if (msg.type === 'swap_waiting_color') {
    if (room.phase !== 'waiting' || getSeatedCount(room) !== 1 || !myColor) return;
    const targetColor = oppositeColor(myColor);
    room.seats[targetColor] = room.seats[myColor];
    room.seats[myColor] = null;
    room.updatedAt = Date.now();
    broadcastRoomState(room, { event: 'color_swapped' });
    return;
  }

  if (msg.type === 'place_stone') {
    if (room.phase !== 'playing') return;
    if (!myColor || myColor !== room.currentTurn) {
      replyDirect(client, { type: 'error', message: '当前尚未轮到您落子' });
      return;
    }
    const r = Number(msg.r);
    const c = Number(msg.c);
    if (!Number.isInteger(r) || !Number.isInteger(c) || !isInBounds(r, c)) {
      replyDirect(client, { type: 'error', message: '落子坐标无效' });
      return;
    }
    if (room.board[r][c] !== EMPTY) {
      replyDirect(client, { type: 'error', message: '此处已有棋子' });
      return;
    }

    if (room.rule === 'renju' && myColor === BLACK) {
      const forbidden = checkForbidden(room.board, r, c);
      if (forbidden) {
        replyDirect(client, {
          type: 'forbidden_move',
          r,
          c,
          reason: forbidden,
          message: `连珠禁手：此处形成「${getForbiddenReasonLabel(forbidden)}」，黑方禁止落子`,
        });
        return;
      }
    }

    room.board[r][c] = myColor;
    const move = { r, c, color: myColor, step: room.moves.length + 1, ts: Date.now() };
    room.moves.push(move);
    clearPendingRequests(room);
    room.updatedAt = Date.now();

    const winResult = checkWin(room.board, r, c, myColor, room.rule);
    if (winResult.won) {
      const winnerName = room.seats[myColor]?.name || (myColor === BLACK ? '黑方' : '白方');
      finishGame(
        room,
        myColor,
        winResult.line,
        'five',
        `${winnerName}（${myColor === BLACK ? '黑' : '白'}）落子 ${formatCoord(r, c)}，五子连珠获胜！`
      );
      return;
    }

    if (room.moves.length >= BOARD_SIZE * BOARD_SIZE) {
      finishGame(room, 'draw', [], 'board_full', '棋盘已落满，双方握手言和！');
      return;
    }

    room.currentTurn = oppositeColor(myColor);
    scheduleTurnTimer(room);
    broadcastRoomState(room, { event: 'stone_placed', move });
    return;
  }

  if (msg.type === 'resign') {
    if (room.phase !== 'playing' || !myColor) return;
    const winner = oppositeColor(myColor);
    const loserName = room.seats[myColor]?.name || (myColor === BLACK ? '黑方' : '白方');
    finishGame(room, winner, [], 'resign', `${loserName} 投子认负，${winner === BLACK ? '黑方' : '白方'} 获胜`);
    return;
  }

  if (msg.type === 'request_undo') {
    if (room.phase !== 'playing' || !myColor) return;
    if (room.moves.length === 0) {
      replyDirect(client, { type: 'error', message: '尚无棋子可悔' });
      return;
    }
    const lastMove = room.moves[room.moves.length - 1];
    let stepsToRemove = 0;
    if (lastMove.color === myColor) {
      stepsToRemove = 1;
    } else if (room.moves.length >= 2) {
      stepsToRemove = 2;
    } else {
      replyDirect(client, { type: 'error', message: '您尚未落子' });
      return;
    }
    if (room.pendingUndo) {
      replyDirect(client, { type: 'error', message: '已有待处理的悔棋请求' });
      return;
    }
    room.pendingUndo = {
      byColor: myColor,
      byToken: client.token,
      targetStep: room.moves.length - stepsToRemove,
      createdAt: Date.now(),
    };
    const requester = room.seats[myColor]?.name || '对手';
    addSystemChat(room, `${requester} 请求悔棋`);
    broadcastRoomState(room, { event: 'undo_requested', byColor: myColor });
    return;
  }

  if (msg.type === 'respond_undo') {
    if (room.phase !== 'playing' || !myColor || !room.pendingUndo) return;
    if (room.pendingUndo.byColor === myColor) return;
    const accept = Boolean(msg.accept);
    const responder = room.seats[myColor]?.name || '对手';
    const targetStep = room.pendingUndo.targetStep;
    const byColor = room.pendingUndo.byColor;
    room.pendingUndo = null;

    if (accept) {
      while (room.moves.length > targetStep) {
        const popped = room.moves.pop();
        room.board[popped.r][popped.c] = EMPTY;
      }
      room.currentTurn = byColor;
      scheduleTurnTimer(room);
      addSystemChat(room, `${responder} 同意了悔棋请求`);
      broadcastRoomState(room, { event: 'undo_accepted' });
    } else {
      addSystemChat(room, `${responder} 婉拒了悔棋请求`);
      broadcastRoomState(room, { event: 'undo_declined' });
    }
    return;
  }

  if (msg.type === 'offer_draw') {
    if (room.phase !== 'playing' || !myColor) return;
    if (room.pendingDraw) {
      replyDirect(client, { type: 'error', message: '已有待处理的求和请求' });
      return;
    }
    room.pendingDraw = { byColor: myColor, byToken: client.token, createdAt: Date.now() };
    const requester = room.seats[myColor]?.name || '对手';
    addSystemChat(room, `${requester} 提议和棋`);
    broadcastRoomState(room, { event: 'draw_offered', byColor: myColor });
    return;
  }

  if (msg.type === 'respond_draw') {
    if (room.phase !== 'playing' || !myColor || !room.pendingDraw) return;
    if (room.pendingDraw.byColor === myColor) return;
    const accept = Boolean(msg.accept);
    const responder = room.seats[myColor]?.name || '对手';
    room.pendingDraw = null;

    if (accept) {
      finishGame(room, 'draw', [], 'draw_agree', `${responder} 接受提议，双方握手言和`);
    } else {
      addSystemChat(room, `${responder} 选择继续对局`);
      broadcastRoomState(room, { event: 'draw_declined' });
    }
    return;
  }

  if (msg.type === 'request_rematch') {
    if (room.phase !== 'finished' || !myColor) return;
    if (getSeatedCount(room) < 2) {
      replyDirect(client, { type: 'error', message: '对手已离开，等待新棋友入座' });
      return;
    }
    room.rematchVotes.add(client.token);
    const requester = room.seats[myColor]?.name || '棋友';
    const blackTok = room.seats[BLACK]?.token;
    const whiteTok = room.seats[WHITE]?.token;
    if (blackTok && whiteTok && room.rematchVotes.has(blackTok) && room.rematchVotes.has(whiteTok)) {
      room.roundNumber += 1;
      startNewRound(room, true);
    } else {
      addSystemChat(room, `${requester} 发起再来一局邀请`);
      broadcastRoomState(room, { event: 'rematch_requested', byColor: myColor });
    }
    return;
  }

  if (msg.type === 'chat') {
    const now = Date.now();
    if (now - client.lastChatAt < 400) return;
    const text = sanitizeText(msg.text, MAX_CHAT_LENGTH);
    if (!text) return;
    client.lastChatAt = now;
    const roleLabel = myColor === BLACK ? 'black' : myColor === WHITE ? 'white' : 'spectator';
    const entry = {
      id: createId('msg'),
      type: 'chat',
      sender: client.name,
      role: roleLabel,
      text,
      isPreset: Boolean(msg.isPreset),
      ts: now,
    };
    room.chat.push(entry);
    if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
    room.updatedAt = now;
    broadcastEvent(room, { type: 'chat_message', message: entry });
    return;
  }
}

// Periodic heartbeat & stale room cleanup
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    const clientMeta = ws;
    if (clientMeta._missedPongs >= 2) {
      ws.terminate();
      return;
    }
    clientMeta._missedPongs = (clientMeta._missedPongs || 0) + 1;
    ws.once('pong', () => {
      clientMeta._missedPongs = 0;
    });
    ws.ping();
  });
}, 25_000);

const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const emptyExpired = room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS;
    const idleExpired = now - room.updatedAt > IDLE_ROOM_TTL_MS;
    if (emptyExpired || idleExpired) {
      clearTurnTimer(room);
      if (room.seats[BLACK]) clearSeatGraceTimer(room.seats[BLACK]);
      if (room.seats[WHITE]) clearSeatGraceTimer(room.seats[WHITE]);
      rooms.delete(code);
    }
  }
  mahjongManager.cleanupExpired();
  hexMahjongManager.cleanupExpired();
  drawManager.cleanupExpired();
  zjhManager.cleanupExpired();
  ddzManager.cleanupExpired();
  tankManager.cleanupExpired();
  monopolyManager.cleanupExpired();
  xqManager.cleanupExpired();
  sgsManager.cleanupExpired();
}, 60_000);

server.on('close', () => {
  clearInterval(heartbeatInterval);
  clearInterval(cleanupInterval);
});

server.listen(PORT, HOST, () => {
  console.log(`雅弈 · 游艺厅 已启动: http://localhost:${PORT}`);
});
