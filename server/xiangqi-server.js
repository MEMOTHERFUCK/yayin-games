/**
 * 中国象棋服务端 · xiangqi-server.js（雅弈游艺厅 · 中国象棋独立模块）
 *
 * createXqManager 契约与麻将/斗地主等 manager 完全一致：
 * { handleMessage, detachClient, getRoomSummary, getOnlineStats, pushSseReconnect, cleanupExpired }
 *
 * 消息前缀 xq_，房间语义对齐五子棋：房号联机、观战、悔棋、求和、认负、
 * 超时判负、断线 60 秒保座重连、再来一局换先、AI 补位与真人接管。
 * 全部规则校验走 xq-engine.js（纯函数，前后端同构），本文件不做任何规则判断。
 */

import {
  RED,
  BLACK,
  oppositeColor,
  createXqGame,
  xqMakeMove,
  xqFinishExternal,
  xqRebuildDerived,
  unmakeMove,
  findBestMove,
} from '../public/js/xq-engine.js';

const MAX_XQ_ROOMS = 500;
const MAX_CHAT_HISTORY = 80;
const DISCONNECT_GRACE_MS = 60_000;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;
const VALID_TURN_TIMES = new Set([0, 30, 60, 90]);
const VALID_COLOR_PREFS = new Set(['red', 'black', 'random']);
const VALID_BOT_LEVELS = new Set(['easy', 'medium', 'hard']);

const BOT_NAMES = ['玄机先生', '橘中叟', '烂柯山人', '弈秋再世', '观棋老叟', '青屏居士'];

const REASON_LABELS = {
  checkmate: '绝杀',
  stalemate: '困毙',
  perpetual_check: '长将判负',
  repetition: '三次重复局面判和',
  natural: '六十回合无吃子判和',
  resign: '投子认负',
  timeout: '超时判负',
  draw_agree: '握手言和',
  opponent_left: '对手离场',
};

function createId(prefix = 'xq') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function createXqManager({
  roomsMap,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
}) {
  const xqRooms = roomsMap;

  /* ---------------- 基础工具 ---------------- */

  function addSystemChat(room, text) {
    const msg = { id: createId('msg'), type: 'system', text, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
    return msg;
  }

  function isClientConnectedSafe(client) {
    try {
      return isClientConnected(client);
    } catch {
      return false;
    }
  }

  function getSeat(room, color) {
    return room.seats[color] || null;
  }

  function getSeatColor(room, token) {
    if (room.seats.red && room.seats.red.token === token) return RED;
    if (room.seats.black && room.seats.black.token === token) return BLACK;
    return null;
  }

  function getSeatedCount(room) {
    return (room.seats.red ? 1 : 0) + (room.seats.black ? 1 : 0);
  }

  function getOnlineSpectators(room) {
    const list = [];
    for (const [token, client] of room.clients.entries()) {
      if (!getSeatColor(room, token) && isClientConnectedSafe(client)) list.push({ name: client.name });
    }
    return list;
  }

  function hasConnectedHuman(room) {
    for (const client of room.clients.values()) {
      if (isClientConnectedSafe(client)) return true;
    }
    return false;
  }

  function updateEmptySince(room) {
    room.emptySince = hasConnectedHuman(room) ? null : Date.now();
  }

  function clearTimers(room) {
    if (room.turnTimerHandle) {
      clearTimeout(room.turnTimerHandle);
      room.turnTimerHandle = null;
    }
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.botReplyTimer) {
      clearTimeout(room.botReplyTimer);
      room.botReplyTimer = null;
    }
    room.turnDeadline = null;
  }

  function clearSeatGraceTimer(seat) {
    if (seat && seat.graceHandle) {
      clearTimeout(seat.graceHandle);
      seat.graceHandle = null;
    }
  }

  function colorName(color) {
    return color === RED ? '红方' : '黑方';
  }

  function seatDisplayName(room, color) {
    const s = getSeat(room, color);
    return s ? `${s.name}${s.isBot ? '（AI）' : ''}` : colorName(color);
  }

  /* ---------------- 房间创建与序列化 ---------------- */

  function makeSeat({ token, name, isBot = false, difficulty = 'medium' }) {
    return {
      token,
      name,
      isBot,
      difficulty,
      connected: true,
      disconnectedAt: null,
      graceHandle: null,
    };
  }

  function createRoom({ hostClient, colorPref, turnTime, botLevel }) {
    const code = generateRoomCode();
    const now = Date.now();
    const hostColor =
      colorPref === 'random' ? (Math.random() < 0.5 ? RED : BLACK) : colorPref === 'black' ? BLACK : RED;

    const room = {
      code,
      gameType: 'xiangqi',
      turnTime,
      hostToken: hostClient.token,
      createdAt: now,
      updatedAt: now,
      phase: 'waiting',
      game: createXqGame(), // 红先
      roundNumber: 1,
      scores: { red: 0, black: 0, draws: 0 },
      seats: { red: null, black: null },
      clients: new Map(),
      chat: [],
      pendingUndo: null,
      pendingDraw: null,
      rematchVotes: new Set(),
      turnTimerHandle: null,
      turnDeadline: null,
      botTimer: null,
      botReplyTimer: null,
      emptySince: null,
      botLevel,
    };

    room.seats[hostColor] = makeSeat({ token: hostClient.token, name: hostClient.name });
    room.clients.set(hostClient.token, hostClient);
    hostClient.roomCode = code;

    xqRooms.set(code, room);
    addSystemChat(room, `${hostClient.name} 创建了棋室 #${code}，等待对手入座`);
    return room;
  }

  function seatSummary(room, color, token) {
    const s = getSeat(room, color);
    if (!s) return null;
    return {
      name: s.name,
      connected: s.connected,
      isBot: Boolean(s.isBot),
      isMe: s.token === token,
      isHost: s.token === room.hostToken,
      disconnectedAt: s.disconnectedAt,
      rematchReady: room.rematchVotes.has(s.token),
      moveCount: room.game.moveList.filter((m) => m.color === color).length,
    };
  }

  function serializeForClient(room, token) {
    const myColor = getSeatColor(room, token);
    return {
      code: room.code,
      gameType: 'xiangqi',
      turnTime: room.turnTime,
      phase: room.phase,
      board: room.game.board,
      moves: room.game.moveList,
      currentTurn: room.game.turn,
      inCheck: room.game.inCheck,
      lastMove: room.game.lastMove,
      status: room.game.status,
      winner: room.game.winner,
      reason: room.game.reason,
      turnDeadline: room.turnDeadline,
      serverTime: Date.now(),
      roundNumber: room.roundNumber,
      scores: room.scores,
      seats: {
        red: seatSummary(room, RED, token),
        black: seatSummary(room, BLACK, token),
      },
      spectatorCount: getOnlineSpectators(room).length,
      myRole: myColor || 'spectator',
      isHost: room.hostToken === token,
      pendingUndo: room.pendingUndo
        ? { byColor: room.pendingUndo.byColor, targetStep: room.pendingUndo.targetStep }
        : null,
      pendingDraw: room.pendingDraw ? { byColor: room.pendingDraw.byColor } : null,
      chat: room.chat.slice(-50),
    };
  }

  function broadcastState(room, meta = null) {
    room.updatedAt = Date.now();
    for (const [token, client] of room.clients.entries()) {
      if (!isClientConnectedSafe(client)) continue;
      const payload = { type: 'xq_state', state: serializeForClient(room, token) };
      if (meta) payload.meta = meta;
      sendToClient(client, payload);
    }
  }

  function broadcastEvent(room, payload) {
    for (const client of room.clients.values()) {
      if (isClientConnectedSafe(client)) sendToClient(client, payload);
    }
  }

  /* ---------------- 计时与 AI ---------------- */

  function scheduleTurnTimer(room) {
    if (room.turnTimerHandle) {
      clearTimeout(room.turnTimerHandle);
      room.turnTimerHandle = null;
    }
    if (room.phase !== 'playing' || room.game.status !== 'playing' || room.turnTime <= 0) return;

    const expectedStep = room.game.moveList.length;
    const expectedTurn = room.game.turn;
    room.turnDeadline = Date.now() + room.turnTime * 1000;

    room.turnTimerHandle = setTimeout(() => {
      if (
        room.phase !== 'playing' ||
        room.game.status !== 'playing' ||
        room.game.moveList.length !== expectedStep ||
        room.game.turn !== expectedTurn
      ) {
        return;
      }
      const loser = expectedTurn;
      const winner = oppositeColor(loser);
      finishGame(room, winner, 'timeout', `${seatDisplayName(room, loser)} 思考超时，${seatDisplayName(room, winner)} 获胜`);
    }, room.turnTime * 1000 + 80);
  }

  function scheduleBotTurnIfNeeded(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.phase !== 'playing' || room.game.status !== 'playing') return;
    const seat = getSeat(room, room.game.turn);
    if (!seat || !seat.isBot) return;

    const token = seat.token;
    const difficulty = seat.difficulty || room.botLevel || 'medium';
    const delay = 600 + Math.floor(Math.random() * 900);

    room.botTimer = setTimeout(() => {
      const currentSeat = getSeat(room, room.game.turn);
      if (!currentSeat || !currentSeat.isBot || currentSeat.token !== token) return;
      if (room.phase !== 'playing' || room.game.status !== 'playing') return;
      const move = findBestMove(room.game.board, room.game.turn, difficulty);
      if (!move) return;
      applyMove(room, move.from, move.to, { byBot: true });
    }, delay);
  }

  function maybeStartGame(room) {
    if (getSeatedCount(room) === 2 && room.phase === 'waiting') {
      room.phase = 'playing';
      addSystemChat(room, `第 ${room.roundNumber} 局开始：${seatDisplayName(room, RED)}（红先行） vs ${seatDisplayName(room, BLACK)}`);
      scheduleTurnTimer(room);
      scheduleBotTurnIfNeeded(room);
      broadcastState(room, { event: 'game_start', roundNumber: room.roundNumber });
      return true;
    }
    return false;
  }

  /* ---------------- 终局与再来一局 ---------------- */

  function finishGame(room, winner, reason, summaryText) {
    clearTimers(room);
    room.pendingUndo = null;
    room.pendingDraw = null;
    room.game.status = 'finished';
    room.game.winner = winner;
    room.game.reason = reason;
    room.game.inCheck = false;
    room.rematchVotes.clear();
    room.updatedAt = Date.now();

    if (winner === RED) room.scores.red += 1;
    else if (winner === BLACK) room.scores.black += 1;
    else if (winner === 'draw') room.scores.draws += 1;

    const label = REASON_LABELS[reason] || reason;
    const summary =
      summaryText ||
      (winner === 'draw'
        ? `对局结束：${label}`
        : `${seatDisplayName(room, winner)} 获胜（${label}）`);
    addSystemChat(room, summary);
    broadcastState(room, { event: 'game_over', reason, winner });
  }

  function startRematch(room) {
    clearTimers(room);
    room.pendingUndo = null;
    room.pendingDraw = null;
    room.rematchVotes.clear();
    room.roundNumber += 1;

    // 换先：红黑座次与比分互换
    const prevRed = room.seats.red;
    room.seats.red = room.seats.black;
    room.seats.black = prevRed;
    const prevRedScore = room.scores.red;
    room.scores.red = room.scores.black;
    room.scores.black = prevRedScore;

    room.game = createXqGame();
    room.phase = 'playing';
    room.updatedAt = Date.now();
    addSystemChat(room, `第 ${room.roundNumber} 局开始：${seatDisplayName(room, RED)}（红先行） vs ${seatDisplayName(room, BLACK)}`);
    scheduleTurnTimer(room);
    scheduleBotTurnIfNeeded(room);
    broadcastState(room, { event: 'game_start', roundNumber: room.roundNumber });
  }

  /* ---------------- 落子 ---------------- */

  const MOVE_ERROR_TEXT = {
    FINISHED: '对局已结束',
    NO_PIECE: '所选位置没有棋子',
    NOT_YOUR_TURN: '当前尚未轮到您走子',
    ILLEGAL_MOVE: '不合法的走法，请重新选择',
  };

  function applyMove(room, from, to, { byBot = false } = {}) {
    const color = room.game.turn;
    const res = xqMakeMove(room.game, from, to);
    if (!res.ok) {
      return res;
    }

    room.pendingUndo = null;
    room.pendingDraw = null;
    room.updatedAt = Date.now();
    clearTimers(room);

    const seat = getSeat(room, color);
    const mover = seat ? seat.name : colorName(color);
    let meta = {
      event: 'move_made',
      move: {
        from: { ...from },
        to: { ...to },
        notation: res.notation,
        capture: res.capture,
        piece: room.game.moveList[room.game.moveList.length - 1].piece,
        color,
        step: room.game.moveList.length,
        byBot,
      },
    };

    if (res.finished) {
      finishGame(room, res.winner, res.reason);
      return res;
    }

    if (res.givesCheck) {
      const defender = seatDisplayName(room, oppositeColor(color));
      addSystemChat(room, `${mover} 走出「${res.notation}」，将军！${defender} 被将`);
    }

    scheduleTurnTimer(room);
    scheduleBotTurnIfNeeded(room);
    broadcastState(room, meta);
    return res;
  }

  /* ---------------- 座位与断线 ---------------- */

  function replaceWithBot(room, color, announceText) {
    const old = getSeat(room, color);
    if (!old) return;
    const used = new Set(
      [room.seats.red, room.seats.black].filter(Boolean).map((s) => s.name)
    );
    const name = BOT_NAMES.find((n) => !used.has(n)) || `棋灵${Math.floor(Math.random() * 90 + 10)}`;
    room.pendingUndo = null;
    room.pendingDraw = null;
    room.rematchVotes.delete(old.token);
    clearSeatGraceTimer(old);
    room.seats[color] = makeSeat({
      token: `xqbot_${createId('s')}`,
      name,
      isBot: true,
      difficulty: room.botLevel || 'medium',
    });
    if (announceText) addSystemChat(room, announceText);
    transferHostIfNeeded(room);
    afterSeatChange(room);
    scheduleBotTurnIfNeeded(room);
  }

  function transferHostIfNeeded(room) {
    const redSeat = getSeat(room, RED);
    const blackSeat = getSeat(room, BLACK);
    if ((redSeat && redSeat.token === room.hostToken) || (blackSeat && blackSeat.token === room.hostToken)) {
      return;
    }
    const next = (redSeat && !redSeat.isBot && redSeat.token) || (blackSeat && !blackSeat.isBot && blackSeat.token);
    if (next) room.hostToken = next;
  }

  function afterSeatChange(room) {
    // 没有真人在座 → 撤掉 AI、回到等待席，等待新棋友
    const red = getSeat(room, RED);
    const black = getSeat(room, BLACK);
    const hasHuman = Boolean((red && !red.isBot) || (black && !black.isBot));
    if (!hasHuman) {
      clearTimers(room);
      room.seats.red = null;
      room.seats.black = null;
      if (room.phase !== 'waiting') room.phase = 'waiting';
      room.pendingUndo = null;
      room.pendingDraw = null;
      room.rematchVotes.clear();
    } else if (room.phase === 'finished' && getSeatedCount(room) < 2) {
      room.phase = 'waiting';
    }
    updateEmptySince(room);
  }

  function removeSeat(room, color, announceText, { voluntary }) {
    const seat = getSeat(room, color);
    if (!seat) return;
    clearSeatGraceTimer(seat);
    const removedName = seat.name;
    room.rematchVotes.delete(seat.token);
    room.pendingUndo = null;
    room.pendingDraw = null;

    if (voluntary && room.phase === 'playing') {
      replaceWithBot(room, color, `${removedName} 离座，已由 AI 接管棋座`);
      broadcastState(room, { event: 'player_left', name: removedName });
      return;
    }

    room.seats[color] = null;
    transferHostIfNeeded(room);
    room.updatedAt = Date.now();

    if (room.phase === 'playing') {
      const remainingColor = oppositeColor(color);
      const remaining = getSeat(room, remainingColor);
      if (remaining && !remaining.isBot) {
        finishGame(
          room,
          remainingColor,
          'opponent_left',
          `${removedName} 已离开棋室，${remaining.name} 获胜`
        );
        afterSeatChange(room);
        broadcastState(room, { event: 'player_left', name: removedName });
        return;
      }
      clearTimers(room);
      room.phase = 'waiting';
    } else {
      addSystemChat(room, announceText || `${removedName} 离开了座位`);
    }

    afterSeatChange(room);
    broadcastState(room, { event: 'player_left', name: removedName });
  }

  function detachClient(client, { voluntary = false } = {}) {
    const code = client.roomCode;
    if (!code) return;
    const room = xqRooms.get(code);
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
      const seat = getSeat(room, color);
      if (voluntary) {
        room.clients.delete(client.token);
        removeSeat(room, color, `${client.name} 主动离开了棋室`, { voluntary: true });
        return;
      }
      if (seat) {
        seat.connected = false;
        seat.disconnectedAt = Date.now();
        clearSeatGraceTimer(seat);
        addSystemChat(room, `${seat.name} 暂时掉线，保留棋座 60 秒等待重连`);
        seat.graceHandle = setTimeout(() => {
          const cur = getSeat(room, color);
          if (cur && !cur.isBot && cur.token === client.token && !cur.connected) {
            room.clients.delete(client.token);
            replaceWithBot(room, color, `${cur.name} 离线超时，已由 AI 接管棋座`);
            broadcastState(room, { event: 'bot_replaced', color });
          }
        }, DISCONNECT_GRACE_MS);
      }
    } else {
      room.clients.delete(client.token);
    }

    updateEmptySince(room);
    if (!hasConnectedHuman(room)) clearTimers(room);
    broadcastState(room);
  }

  function attachHuman(room, client) {
    room.clients.set(client.token, client);
    client.roomCode = room.code;
    room.emptySince = null;
    room.updatedAt = Date.now();

    const existingColor = getSeatColor(room, client.token);
    if (existingColor) {
      const seat = getSeat(room, existingColor);
      const wasDisconnected = !seat.connected;
      clearSeatGraceTimer(seat);
      seat.connected = true;
      seat.disconnectedAt = null;
      if (client.name) seat.name = client.name;
      if (wasDisconnected) {
        addSystemChat(room, `${seat.name} 已重新连接回到棋室`);
        broadcastState(room, { event: 'player_reconnected' });
      } else {
        broadcastState(room, { event: 'sync' });
      }
      scheduleBotTurnIfNeeded(room);
      return;
    }

    // 空座优先（红先黑后），满员时接管 AI 棋座
    let targetColor = null;
    if (!room.seats.red) targetColor = RED;
    else if (!room.seats.black) targetColor = BLACK;
    else if (room.seats.red.isBot) targetColor = RED;
    else if (room.seats.black.isBot) targetColor = BLACK;

    if (targetColor) {
      const old = getSeat(room, targetColor);
      if (old && old.isBot) {
        room.seats[targetColor] = makeSeat({ token: client.token, name: client.name });
        addSystemChat(room, `${client.name} 接管了 AI「${old.name}」的棋座`);
      } else {
        room.seats[targetColor] = makeSeat({ token: client.token, name: client.name });
        addSystemChat(room, `${client.name} 加入棋室并执${targetColor === RED ? '红' : '黑'}`);
      }
      transferHostIfNeeded(room);
      if (!maybeStartGame(room)) {
        broadcastState(room, { event: 'player_joined', name: client.name });
      }
      scheduleBotTurnIfNeeded(room);
    } else {
      addSystemChat(room, `${client.name} 进入了观战席`);
      broadcastState(room, { event: 'spectator_joined', name: client.name });
    }
  }

  function pushSseReconnect(room, client) {
    room.clients.set(client.token, client);
    const color = getSeatColor(room, client.token);
    let reconnected = false;
    if (color) {
      const seat = getSeat(room, color);
      if (seat) {
        reconnected = !seat.connected;
        clearSeatGraceTimer(seat);
        seat.connected = true;
        seat.disconnectedAt = null;
      }
    }
    if (reconnected) {
      addSystemChat(room, `${getSeat(room, color)?.name || client.name} 已重返棋室`);
      broadcastState(room, { event: 'player_reconnected' });
    } else {
      sendToClient(client, { type: 'xq_state', state: serializeForClient(room, client.token) });
    }
    scheduleBotTurnIfNeeded(room);
  }

  /* ---------------- 悔棋 / 求和 ---------------- */

  function undoTargetSteps(room, requesterColor) {
    const moves = room.game.moveList;
    if (moves.length === 0) return 0;
    const last = moves[moves.length - 1];
    if (last.color === requesterColor) return 1;
    if (moves.length >= 2) return 2;
    return -1; // 请求者尚未走子
  }

  function executeUndo(room, steps) {
    const moves = room.game.moveList;
    for (let i = 0; i < steps && moves.length > 0; i += 1) {
      const m = moves.pop();
      unmakeMove(room.game.board, m.from, m.to, m.capture);
    }
    xqRebuildDerived(room.game);
    room.pendingUndo = null;
    clearTimers(room);
    scheduleTurnTimer(room);
    scheduleBotTurnIfNeeded(room);
    broadcastState(room, { event: 'undo_accepted', steps });
  }

  /* ---------------- 消息入口 ---------------- */

  function handleMessage(client, msg) {
    if (msg.type === 'xq_create_room') {
      if (xqRooms.size >= MAX_XQ_ROOMS) {
        replyDirect(client, { type: 'xq_error', message: '当前在线棋室已满，请稍后再试' });
        return true;
      }
      if (client.roomCode) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '棋友';

      let turnTime = Number(msg.turnTime);
      if (!VALID_TURN_TIMES.has(turnTime)) turnTime = 0;
      let colorPref = msg.colorPref;
      if (!VALID_COLOR_PREFS.has(colorPref)) colorPref = 'random';
      const botLevel = VALID_BOT_LEVELS.has(msg.botLevel) ? msg.botLevel : 'medium';

      const room = createRoom({ hostClient: client, colorPref, turnTime, botLevel });
      if (msg.botFill) {
        const hostColor = getSeatColor(room, client.token);
        const other = oppositeColor(hostColor);
        const used = new Set([client.name]);
        const name = BOT_NAMES.find((n) => !used.has(n)) || `棋灵${Math.floor(Math.random() * 90 + 10)}`;
        room.seats[other] = makeSeat({ token: `xqbot_${createId('s')}`, name, isBot: true, difficulty: botLevel });
        addSystemChat(room, `已安排 AI「${name}」入座`);
        maybeStartGame(room);
      }
      replyDirect(client, {
        type: 'xq_room_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      scheduleBotTurnIfNeeded(room);
      return true;
    }

    if (msg.type === 'xq_join_room') {
      const code = normalizeRoomCode(msg.code);
      const room = xqRooms.get(code);
      if (!room) {
        replyDirect(client, { type: 'xq_error', code: 'ROOM_NOT_FOUND', message: '棋室不存在或已解散，请检查房号' });
        return true;
      }
      if (client.roomCode && client.roomCode !== code) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '棋友';
      attachHuman(room, client);
      replyDirect(client, {
        type: 'xq_room_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'xq_leave_room') {
      detachClient(client, { voluntary: true });
      replyDirect(client, { type: 'xq_left' });
      return true;
    }

    const room = client.roomCode ? xqRooms.get(client.roomCode) : null;
    if (!room) {
      replyDirect(client, { type: 'xq_error', message: '您当前不在任何棋室中' });
      return true;
    }

    const myColor = getSeatColor(room, client.token);
    const isHost = room.hostToken === client.token;

    if (msg.type === 'xq_take_seat') {
      if (myColor) return true;
      let open = null;
      if (!room.seats.red) open = RED;
      else if (!room.seats.black) open = BLACK;
      else {
        if (room.seats.red.isBot) open = RED;
        else if (room.seats.black.isBot) open = BLACK;
      }
      if (!open) {
        replyDirect(client, { type: 'xq_error', message: '当前棋座已满' });
        return true;
      }
      const old = getSeat(room, open);
      room.seats[open] = makeSeat({ token: client.token, name: client.name });
      if (old && old.isBot) addSystemChat(room, `${client.name} 接管了 AI「${old.name}」的棋座`);
      else addSystemChat(room, `${client.name} 从观战席入座，执${open === RED ? '红' : '黑'}`);
      transferHostIfNeeded(room);
      if (!maybeStartGame(room)) {
        scheduleBotTurnIfNeeded(room);
        broadcastState(room, { event: 'player_joined', name: client.name });
      }
      return true;
    }

    if (msg.type === 'xq_swap_waiting_color') {
      if (room.phase !== 'waiting' || getSeatedCount(room) !== 1 || !myColor) return true;
      const other = oppositeColor(myColor);
      room.seats[other] = room.seats[myColor];
      room.seats[myColor] = null;
      room.updatedAt = Date.now();
      broadcastState(room, { event: 'color_swapped' });
      return true;
    }

    if (msg.type === 'xq_add_bot') {
      if (room.phase !== 'waiting') return true;
      if (!isHost) {
        replyDirect(client, { type: 'xq_error', message: '仅房主可以安排 AI 补位' });
        return true;
      }
      const open = !room.seats.red ? RED : !room.seats.black ? BLACK : null;
      if (!open) {
        replyDirect(client, { type: 'xq_error', message: '棋座未空缺，无需 AI 补位' });
        return true;
      }
      const difficulty = VALID_BOT_LEVELS.has(msg.difficulty) ? msg.difficulty : room.botLevel || 'medium';
      const used = new Set([room.seats.red?.name, room.seats.black?.name, client.name]);
      const name = BOT_NAMES.find((n) => !used.has(n)) || `棋灵${Math.floor(Math.random() * 90 + 10)}`;
      room.seats[open] = makeSeat({ token: `xqbot_${createId('s')}`, name, isBot: true, difficulty });
      addSystemChat(room, `已安排 AI「${name}」入座`);
      if (!maybeStartGame(room)) {
        broadcastState(room, { event: 'player_joined', name });
      }
      scheduleBotTurnIfNeeded(room);
      return true;
    }

    if (msg.type === 'xq_remove_bot') {
      if (room.phase !== 'waiting') return true;
      if (!isHost) return true;
      const color = msg.color === BLACK ? BLACK : RED;
      const seat = getSeat(room, color);
      if (!seat || !seat.isBot) return true;
      room.seats[color] = null;
      addSystemChat(room, `AI「${seat.name}」已离座`);
      broadcastState(room, { event: 'bot_removed', color });
      return true;
    }

    if (msg.type === 'xq_move') {
      if (room.phase !== 'playing' || room.game.status !== 'playing') return true;
      if (!myColor) {
        replyDirect(client, { type: 'xq_error', message: '观战模式下不能走子' });
        return true;
      }
      const from = msg.from && typeof msg.from.r === 'number' ? msg.from : null;
      const to = msg.to && typeof msg.to.r === 'number' ? msg.to : null;
      if (!from || !to) {
        replyDirect(client, { type: 'xq_error', message: '走子参数无效' });
        return true;
      }
      if (myColor !== room.game.turn) {
        replyDirect(client, { type: 'xq_error', message: '当前尚未轮到您走子' });
        return true;
      }
      const res = applyMove(room, from, to);
      if (!res.ok) {
        replyDirect(client, { type: 'xq_error', message: MOVE_ERROR_TEXT[res.error] || '走子失败，请重试' });
      }
      return true;
    }

    if (msg.type === 'xq_resign') {
      if (room.phase !== 'playing' || room.game.status !== 'playing' || !myColor) return true;
      const winner = oppositeColor(myColor);
      finishGame(
        room,
        winner,
        'resign',
        `${seatDisplayName(room, myColor)} 投子认负，${seatDisplayName(room, winner)} 获胜`
      );
      return true;
    }

    if (msg.type === 'xq_request_undo') {
      if (room.phase !== 'playing' || room.game.status !== 'playing' || !myColor) return true;
      if (room.pendingUndo) {
        replyDirect(client, { type: 'xq_error', message: '已有待处理的悔棋请求' });
        return true;
      }
      const steps = undoTargetSteps(room, myColor);
      if (steps <= 0) {
        replyDirect(client, { type: 'xq_error', message: steps === 0 ? '尚无棋子可悔' : '您尚未走子' });
        return true;
      }
      room.pendingUndo = {
        byColor: myColor,
        byToken: client.token,
        targetStep: room.game.moveList.length - steps,
        createdAt: Date.now(),
      };
      addSystemChat(room, `${seatDisplayName(room, myColor)} 请求悔棋`);
      broadcastState(room, { event: 'undo_requested', byColor: myColor });

      const opponentSeat = getSeat(room, oppositeColor(myColor));
      if (opponentSeat && opponentSeat.isBot) {
        if (room.botReplyTimer) clearTimeout(room.botReplyTimer);
        room.botReplyTimer = setTimeout(() => {
          if (room.pendingUndo && room.pendingUndo.byColor === myColor && room.game.status === 'playing') {
            addSystemChat(room, `AI「${opponentSeat.name}」同意了悔棋请求`);
            executeUndo(room, steps);
          }
        }, 700);
      }
      return true;
    }

    if (msg.type === 'xq_respond_undo') {
      if (room.phase !== 'playing' || room.game.status !== 'playing' || !myColor || !room.pendingUndo) return true;
      if (room.pendingUndo.byColor === myColor) return true;
      const accept = Boolean(msg.accept);
      const byColor = room.pendingUndo.byColor;
      const steps = undoTargetSteps(room, byColor);
      const responder = seatDisplayName(room, myColor);
      if (accept && steps > 0) {
        addSystemChat(room, `${responder} 同意了悔棋请求`);
        executeUndo(room, steps);
      } else {
        room.pendingUndo = null;
        addSystemChat(room, accept ? '悔棋请求已失效' : `${responder} 婉拒了悔棋请求`);
        broadcastState(room, { event: 'undo_declined' });
      }
      return true;
    }

    if (msg.type === 'xq_offer_draw') {
      if (room.phase !== 'playing' || room.game.status !== 'playing' || !myColor) return true;
      if (room.pendingDraw) {
        replyDirect(client, { type: 'xq_error', message: '已有待处理的求和请求' });
        return true;
      }
      room.pendingDraw = { byColor: myColor, byToken: client.token, createdAt: Date.now() };
      addSystemChat(room, `${seatDisplayName(room, myColor)} 提议和棋`);
      broadcastState(room, { event: 'draw_offered', byColor: myColor });

      const opponentSeat = getSeat(room, oppositeColor(myColor));
      if (opponentSeat && opponentSeat.isBot) {
        if (room.botReplyTimer) clearTimeout(room.botReplyTimer);
        room.botReplyTimer = setTimeout(() => {
          if (room.pendingDraw && room.pendingDraw.byColor === myColor && room.game.status === 'playing') {
            room.pendingDraw = null;
            addSystemChat(room, `AI「${opponentSeat.name}」选择继续对局`);
            broadcastState(room, { event: 'draw_declined' });
          }
        }, 700);
      }
      return true;
    }

    if (msg.type === 'xq_respond_draw') {
      if (room.phase !== 'playing' || room.game.status !== 'playing' || !myColor || !room.pendingDraw) return true;
      if (room.pendingDraw.byColor === myColor) return true;
      const accept = Boolean(msg.accept);
      const responder = seatDisplayName(room, myColor);
      room.pendingDraw = null;
      if (accept) {
        finishGame(room, 'draw', 'draw_agree', `${responder} 接受提议，双方握手言和`);
      } else {
        addSystemChat(room, `${responder} 选择继续对局`);
        broadcastState(room, { event: 'draw_declined' });
      }
      return true;
    }

    if (msg.type === 'xq_request_rematch') {
      if (room.phase !== 'finished' || room.game.status !== 'finished' || !myColor) return true;
      if (getSeatedCount(room) < 2) {
        replyDirect(client, { type: 'xq_error', message: '对手已离开，等待新棋友入座' });
        return true;
      }
      // 对手是 AI 时无需投票，直接换先重开
      const oppSeat = getSeat(room, oppositeColor(myColor));
      if (oppSeat && oppSeat.isBot) {
        startRematch(room);
        return true;
      }
      room.rematchVotes.add(client.token);
      const requester = seatDisplayName(room, myColor);
      const redSeat = getSeat(room, RED);
      const blackSeat = getSeat(room, BLACK);
      const bothVoted =
        redSeat && blackSeat && room.rematchVotes.has(redSeat.token) && room.rematchVotes.has(blackSeat.token);
      if (bothVoted) {
        startRematch(room);
      } else {
        addSystemChat(room, `${requester} 发起再来一局邀请`);
        broadcastState(room, { event: 'rematch_requested', byColor: myColor });
      }
      return true;
    }

    if (msg.type === 'xq_chat') {
      const now = Date.now();
      if (now - client.lastChatAt < 380) return true;
      const text = sanitizeText(msg.text, 100);
      if (!text) return true;
      client.lastChatAt = now;
      const entry = {
        id: createId('msg'),
        type: 'chat',
        sender: client.name,
        role: myColor === RED ? 'red' : myColor === BLACK ? 'black' : 'spectator',
        text,
        isPreset: Boolean(msg.isPreset),
        ts: now,
      };
      room.chat.push(entry);
      if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
      broadcastEvent(room, { type: 'xq_chat_message', message: entry });
      return true;
    }

    return false;
  }

  function getRoomSummary(code) {
    const room = xqRooms.get(code);
    if (!room) return null;
    const red = getSeat(room, RED);
    const black = getSeat(room, BLACK);
    const seated = [red, black].filter(Boolean);
    return {
      exists: true,
      code: room.code,
      gameType: 'xiangqi',
      phase: room.phase,
      turnTime: room.turnTime,
      seatedCount: seated.length,
      humanCount: seated.filter((s) => !s.isBot).length,
      botCount: seated.filter((s) => s.isBot).length,
      isFull: seated.filter((s) => !s.isBot).length >= 2,
      spectatorCount: getOnlineSpectators(room).length,
      players: {
        red: red ? red.name : null,
        black: black ? black.name : null,
      },
    };
  }

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of xqRooms.entries()) {
      const emptyExpired = room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS;
      const idleExpired = now - room.updatedAt > IDLE_ROOM_TTL_MS;
      if (emptyExpired || idleExpired) {
        clearTimers(room);
        clearSeatGraceTimer(room.seats.red);
        clearSeatGraceTimer(room.seats.black);
        xqRooms.delete(code);
      }
    }
  }

  return {
    rooms: xqRooms,
    handleMessage,
    detachClient,
    getRoomSummary,
    getOnlineStats: () => {
      let players = 0;
      for (const room of xqRooms.values()) {
        for (const color of [RED, BLACK]) {
          const seat = getSeat(room, color);
          if (seat && !seat.isBot && seat.connected) players += 1;
        }
        players += getOnlineSpectators(room).length;
      }
      return { rooms: xqRooms.size, players };
    },
    pushSseReconnect,
    cleanupExpired,
  };
}
