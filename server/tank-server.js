import {
  COOP_MAPS,
  PVP_MAPS,
  TICK_DT,
  TICK_RATE,
  createGameState,
  stepGame,
  serializeSnapshot,
} from '../public/js/tank-engine.js';

const BOT_NAMES = ['铁鹰', '赤狼', '苍隼', '玄甲'];
const ROOM_EXPIRE_MS = 40 * 60 * 1000;
const DISCONNECT_GRACE_MS = 30 * 1000;

export function createTankManager({
  roomsMap: tankRooms,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
}) {
  function maxSeatsFor(room) {
    if (room.rules.mode === 'coop') return 2;
    return room.rules.teamSize === 2 ? 4 : 2;
  }

  function clearRoomTimer(room) {
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
  }

  function addSystemChat(room, text) {
    const msg = { id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, type: 'system', text, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 60) room.chat.shift();
    broadcastEvent(room, { type: 'tank_chat_message', message: msg });
  }

  function broadcastEvent(room, payload) {
    for (const client of room.clients.values()) {
      if (isClientConnected(client)) sendToClient(client, payload);
    }
  }

  function hasConnectedHuman(room) {
    for (const client of room.clients.values()) {
      if (isClientConnected(client)) return true;
    }
    return false;
  }

  function getSeatByToken(room, token) {
    return room.seats.findIndex((s) => s && !s.isBot && s.token === token);
  }

  function pickBotName(room) {
    const used = new Set(room.seats.filter(Boolean).map((s) => s.name));
    const found = BOT_NAMES.find((n) => !used.has(n));
    return found || `铁卫${Math.floor(Math.random() * 90 + 10)}`;
  }

  function serializeRoom(room, clientToken = null) {
    const mySeatIdx = clientToken ? getSeatByToken(room, clientToken) : -1;
    const mySeat = mySeatIdx >= 0 ? room.seats[mySeatIdx] : null;
    const maxSeats = maxSeatsFor(room);
    return {
      code: room.code,
      gameType: 'tank',
      phase: room.phase, // 'waiting' | 'playing' | 'ended'
      rules: { ...room.rules },
      maxSeats,
      stage: room.stage,
      seriesWins: { ...room.seriesWins },
      seriesWinner: room.seriesWinner,
      isHost: Boolean(clientToken && room.hostToken === clientToken),
      mySeatIdx,
      myTankId: mySeat ? mySeat.id : null,
      myTeam: mySeat ? mySeat.team : null,
      myRole: mySeatIdx >= 0 ? 'player' : 'spectator',
      hasBotSeat: room.seats.some((s) => s && s.isBot),
      seats: room.seats.map((s, idx) =>
        s
          ? {
              seatIdx: idx,
              id: s.id,
              name: s.name,
              team: s.team,
              isBot: s.isBot,
              connected: s.connected,
              isHost: !s.isBot && s.token === room.hostToken,
              isMe: !s.isBot && clientToken && s.token === clientToken,
            }
          : null
      ),
      chat: room.chat.slice(-40),
    };
  }

  function broadcastRoomState(room) {
    for (const [token, client] of room.clients.entries()) {
      if (isClientConnected(client)) {
        sendToClient(client, { type: 'tank_room_state', room: serializeRoom(room, token) });
      }
    }
  }

  function pushSnapshot(room, forceMap = false) {
    if (!room.game) return;
    const needMap = forceMap || room.game.mapVersion !== room.lastSentMapVersion;
    const snap = serializeSnapshot(room.game, needMap);
    if (needMap) room.lastSentMapVersion = room.game.mapVersion;
    broadcastEvent(room, { type: 'tank_snapshot', snap });
  }

  function fillRemainingSeatsWithBots(room) {
    const cap = maxSeatsFor(room);
    if (room.rules.mode === 'coop') {
      for (let i = 0; i < cap; i += 1) {
        if (!room.seats[i]) {
          room.seats[i] = {
            id: `p_${i}`,
            token: null,
            name: pickBotName(room),
            team: 0,
            isBot: true,
            connected: true,
            graceHandle: null,
          };
        }
      }
      return;
    }

    const perTeam = room.rules.teamSize === 2 ? 2 : 1;
    for (const team of [0, 1]) {
      let count = room.seats.filter((s) => s && s.team === team).length;
      while (count < perTeam) {
        const emptyIdx = room.seats.findIndex((s) => !s);
        if (emptyIdx < 0) break;
        room.seats[emptyIdx] = {
          id: `p_${emptyIdx}`,
          token: null,
          name: pickBotName(room),
          team,
          isBot: true,
          connected: true,
          graceHandle: null,
        };
        count += 1;
      }
    }
  }

  function startMatch(room, { advanceStage = false, resetSeries = false } = {}) {
    clearRoomTimer(room);
    if (resetSeries) {
      room.seriesWins = { 0: 0, 1: 0 };
      room.seriesWinner = null;
      room.stage = 1;
    } else if (advanceStage && room.rules.mode === 'coop') {
      room.stage += 1;
      room.rules.mapIndex = (room.rules.mapIndex + 1) % COOP_MAPS.length;
    }

    fillRemainingSeatsWithBots(room);
    const activeSeats = room.seats
      .map((s, idx) => (s ? { ...s, slot: idx } : null))
      .filter(Boolean);

    room.inputs = new Map();
    room.game = createGameState({
      mode: room.rules.mode,
      mapIndex: room.rules.mapIndex,
      friendlyFire: room.rules.friendlyFire,
      targetKills: room.rules.targetKills,
      durationSec: room.rules.durationSec,
      stage: room.stage,
      players: activeSeats.map((s) => ({
        id: s.id,
        name: s.name,
        team: s.team,
        slot: s.slot,
        isBot: s.isBot,
        tier: 1,
      })),
    });
    room.lastSentMapVersion = -1;
    room.phase = 'playing';
    room.updatedAt = Date.now();

    const modeName =
      room.rules.mode === 'coop'
        ? `双人守城 · 第 ${room.stage} 关（${room.game.mapName}）`
        : room.rules.mode === 'pvp_elim'
          ? `PVP 歼灭（${room.game.mapName}）`
          : `PVP 基地对推（${room.game.mapName}）`;
    addSystemChat(room, `开战！${modeName}`);
    broadcastRoomState(room);
    pushSnapshot(room, true);

    startTickLoop(room);
  }

  function startTickLoop(room) {
    clearRoomTimer(room);
    if (!room.game || room.phase !== 'playing' || !hasConnectedHuman(room)) return;
    room.tickTimer = setInterval(() => {
      if (!room.game || room.phase !== 'playing' || !hasConnectedHuman(room)) {
        clearRoomTimer(room);
        return;
      }

      const inputObj = {};
      for (const s of room.seats) {
        if (s && !s.isBot) {
          inputObj[s.id] = room.inputs.get(s.id) || { up: false, down: false, left: false, right: false, fire: false };
        }
      }

      stepGame(room.game, TICK_DT, inputObj);
      pushSnapshot(room, false);

      if (room.game.phase === 'ended') {
        clearRoomTimer(room);
        room.phase = 'ended';
        room.updatedAt = Date.now();
        if (room.rules.mode !== 'coop' && (room.game.winnerTeam === 0 || room.game.winnerTeam === 1)) {
          room.seriesWins[room.game.winnerTeam] = (room.seriesWins[room.game.winnerTeam] || 0) + 1;
          const need = room.rules.bo === 3 ? 2 : 1;
          if (room.seriesWins[room.game.winnerTeam] >= need) {
            room.seriesWinner = room.game.winnerTeam;
          }
        } else if (room.rules.mode !== 'coop') {
          room.seriesWinner = room.rules.bo === 1 ? -1 : null;
        }
        const msgTxt =
          room.rules.mode === 'coop'
            ? room.game.winnerTeam === 0
              ? `第 ${room.stage} 关守城成功！`
              : '基地失守或全军覆没，挑战结束！'
            : room.game.winnerTeam === 0
              ? '蓝金阵营（下）获胜！'
              : room.game.winnerTeam === 1
                ? '朱红阵营（上）获胜！'
                : '本局平局！';
        addSystemChat(room, msgTxt);
        broadcastRoomState(room);
      }
    }, Math.round(1000 / TICK_RATE));
  }

  function assignTeamOnJoin(room) {
    if (room.rules.mode === 'coop') return 0;
    const c0 = room.seats.filter((s) => s && s.team === 0).length;
    const c1 = room.seats.filter((s) => s && s.team === 1).length;
    return c1 < c0 ? 1 : 0;
  }

  function createRoom(client, msg) {
    const token = client.token || sanitizeText(msg.playerToken, 48);
    if (!token) return replyDirect(client, { type: 'tank_error', message: '缺少玩家身份令牌' });
    client.token = token;
    const name = sanitizeText(msg.name || client.name || '战友', 16) || '战友';
    client.name = name;

    detachClient(client, { voluntary: true });

    const mode = ['coop', 'pvp_base', 'pvp_elim'].includes(msg.mode) ? msg.mode : 'coop';
    const teamSize = mode === 'coop' ? 1 : msg.teamSize === 2 ? 2 : 1;
    const maps = mode === 'coop' ? COOP_MAPS : PVP_MAPS;
    const rawMap = Number.isFinite(Number(msg.mapIndex)) ? Number(msg.mapIndex) : 0;
    const mapIndex = ((rawMap % maps.length) + maps.length) % maps.length;
    const bo = mode !== 'coop' && Number(msg.bo) === 3 ? 3 : 1;
    const targetKills = Math.max(3, Math.min(10, Number(msg.targetKills) || 5));
    const durationSec = Math.max(60, Math.min(180, Number(msg.durationSec) || 90));
    const code = generateRoomCode();
    const maxSeats = mode === 'coop' ? 2 : teamSize === 2 ? 4 : 2;

    const room = {
      code,
      gameType: 'tank',
      phase: 'waiting',
      hostToken: token,
      rules: {
        mode,
        teamSize,
        mapIndex,
        friendlyFire: Boolean(msg.friendlyFire),
        bo,
        targetKills,
        durationSec,
      },
      stage: 1,
      seriesWins: { 0: 0, 1: 0 },
      seriesWinner: null,
      seats: Array(maxSeats).fill(null),
      clients: new Map(),
      inputs: new Map(),
      game: null,
      lastSentMapVersion: -1,
      tickTimer: null,
      chat: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    room.seats[0] = {
      id: 'p_0',
      token,
      name,
      team: 0,
      isBot: false,
      connected: true,
      graceHandle: null,
    };
    room.clients.set(token, client);
    client.roomCode = code;
    tankRooms.set(code, room);

    addSystemChat(room, `${name} 创建了坦克大战房间`);
    replyDirect(client, { type: 'tank_joined', room: serializeRoom(room, token) });

    if (msg.solo) {
      startMatch(room, { resetSeries: true });
    }
  }

  function joinRoom(client, msg) {
    const token = client.token || sanitizeText(msg.playerToken, 48);
    const code = normalizeRoomCode(msg.code || '');
    const room = tankRooms.get(code);
    if (!room) {
      return replyDirect(client, { type: 'tank_error', code: 'ROOM_NOT_FOUND', message: '未找到该房号或房间已解散' });
    }
    if (!token) return replyDirect(client, { type: 'tank_error', message: '缺少玩家身份令牌' });
    client.token = token;
    const name = sanitizeText(msg.name || client.name || '战友', 16) || '战友';
    client.name = name;

    if (client.roomCode && client.roomCode !== code) {
      detachClient(client, { voluntary: true });
    }

    room.clients.set(token, client);
    client.roomCode = code;
    room.updatedAt = Date.now();

    const existingIdx = getSeatByToken(room, token);
    if (existingIdx >= 0) {
      const seat = room.seats[existingIdx];
      if (seat.graceHandle) {
        clearTimeout(seat.graceHandle);
        seat.graceHandle = null;
      }
      seat.connected = true;
      seat.name = name;
      replyDirect(client, { type: 'tank_joined', room: serializeRoom(room, token) });
      if (room.game) pushSnapshot(room, true);
      if (room.phase === 'playing' && !room.tickTimer) startTickLoop(room);
      broadcastRoomState(room);
      return;
    }

    if (room.phase === 'waiting') {
      const emptyIdx = room.seats.findIndex((s) => !s);
      if (emptyIdx >= 0) {
        room.seats[emptyIdx] = {
          id: `p_${emptyIdx}`,
          token,
          name,
          team: assignTeamOnJoin(room),
          isBot: false,
          connected: true,
          graceHandle: null,
        };
        addSystemChat(room, `${name} 加入了战场`);
      }
    } else {
      addSystemChat(room, `${name} 进入观战`);
    }

    replyDirect(client, { type: 'tank_joined', room: serializeRoom(room, token) });
    if (room.game) {
      sendToClient(client, { type: 'tank_snapshot', snap: serializeSnapshot(room.game, true) });
    }
    broadcastRoomState(room);
  }

  function switchTeam(client, msg) {
    const room = tankRooms.get(client.roomCode);
    if (!room || room.phase !== 'waiting' || room.rules.mode === 'coop') return;
    const idx = getSeatByToken(room, client.token);
    if (idx < 0) return;
    const targetTeam = msg.team === 1 ? 1 : 0;
    const seat = room.seats[idx];
    if (seat.team === targetTeam) return;
    const perTeam = room.rules.teamSize === 2 ? 2 : 1;
    const count = room.seats.filter((s) => s && s.team === targetTeam).length;
    if (count >= perTeam) {
      return replyDirect(client, { type: 'tank_error', message: '目标阵营已满员' });
    }
    seat.team = targetTeam;
    room.updatedAt = Date.now();
    broadcastRoomState(room);
  }

  function takeBotSeat(client) {
    const room = tankRooms.get(client.roomCode);
    if (!room) return;
    if (getSeatByToken(room, client.token) >= 0) return;
    const botIdx = room.seats.findIndex((s) => s && s.isBot);
    if (botIdx < 0) return replyDirect(client, { type: 'tank_error', message: '暂无可接管的 AI 席位' });
    const seat = room.seats[botIdx];
    const oldName = seat.name;
    seat.isBot = false;
    seat.token = client.token;
    seat.name = sanitizeText(client.name || '战友', 16) || '战友';
    seat.connected = true;
    if (room.game) {
      const tank = room.game.tanks.find((t) => t.id === seat.id);
      if (tank) {
        tank.isBot = false;
        tank.name = seat.name;
      }
    }
    addSystemChat(room, `${seat.name} 接管了 ${oldName}`);
    broadcastRoomState(room);
  }

  function handleMessage(client, msg) {
    const t = msg.type;
    if (t === 'tank_create_room') return createRoom(client, msg);
    if (t === 'tank_join_room') return joinRoom(client, msg);

    const room = tankRooms.get(client.roomCode);
    if (!room) return replyDirect(client, { type: 'tank_error', code: 'ROOM_NOT_FOUND', message: '房间已不存在' });

    if (t === 'tank_leave_room') {
      detachClient(client, { voluntary: true });
      return replyDirect(client, { type: 'tank_left' });
    }
    if (t === 'tank_switch_team') return switchTeam(client, msg);
    if (t === 'tank_take_bot_seat') return takeBotSeat(client);
    if (t === 'tank_fill_bots') {
      if (room.hostToken !== client.token) return replyDirect(client, { type: 'tank_error', message: '仅房主可操作' });
      if (room.phase === 'waiting') {
        fillRemainingSeatsWithBots(room);
        startMatch(room, { resetSeries: true });
      }
      return;
    }
    if (t === 'tank_start_match') {
      if (room.hostToken !== client.token) return replyDirect(client, { type: 'tank_error', message: '仅房主可开始游戏' });
      startMatch(room, { resetSeries: true });
      return;
    }
    if (t === 'tank_next_stage') {
      if (room.phase !== 'ended') return;
      if (room.rules.mode === 'coop' && room.game?.winnerTeam === 0) {
        startMatch(room, { advanceStage: true });
      } else {
        startMatch(room, { resetSeries: true });
      }
      return;
    }
    if (t === 'tank_rematch') {
      if (room.phase !== 'ended') return;
      const shouldReset = room.seriesWinner !== null || room.rules.mode === 'coop';
      startMatch(room, { resetSeries: shouldReset });
      return;
    }
    if (t === 'tank_input') {
      const idx = getSeatByToken(room, client.token);
      if (idx < 0 || !room.seats[idx]) return;
      const seat = room.seats[idx];
      room.inputs.set(seat.id, {
        up: Boolean(msg.up),
        down: Boolean(msg.down),
        left: Boolean(msg.left),
        right: Boolean(msg.right),
        fire: Boolean(msg.fire),
      });
      return;
    }
    if (t === 'tank_chat') {
      const text = sanitizeText(msg.text, 100);
      if (!text) return;
      const now = Date.now();
      if (now - (client.lastChatAt || 0) < 350) return;
      client.lastChatAt = now;
      const chatMsg = {
        id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'chat',
        sender: sanitizeText(client.name || '战友', 16),
        text,
        ts: now,
      };
      room.chat.push(chatMsg);
      if (room.chat.length > 60) room.chat.shift();
      broadcastEvent(room, { type: 'tank_chat_message', message: chatMsg });
    }
  }

  function detachClient(client, { voluntary = false } = {}) {
    if (!client.roomCode) return;
    const room = tankRooms.get(client.roomCode);
    const code = client.roomCode;
    client.roomCode = null;
    if (!room) return;

    if (room.clients.get(client.token) === client) {
      room.clients.delete(client.token);
    }

    const idx = getSeatByToken(room, client.token);
    if (idx >= 0) {
      const seat = room.seats[idx];
      room.inputs.delete(seat.id);
      if (voluntary) {
        if (room.phase === 'waiting') {
          room.seats[idx] = null;
        } else {
          // Convert departing mid-match player to AI bot so game stays playable!
          seat.isBot = true;
          seat.token = null;
          seat.connected = true;
          if (room.game) {
            const tank = room.game.tanks.find((t) => t.id === seat.id);
            if (tank) tank.isBot = true;
          }
          addSystemChat(room, `${seat.name} 暂离，AI 已接管`);
        }
        if (room.hostToken === client.token) {
          const nextHuman = room.seats.find((s) => s && !s.isBot && s.token);
          if (nextHuman) room.hostToken = nextHuman.token;
        }
      } else {
        seat.connected = false;
        if (seat.graceHandle) clearTimeout(seat.graceHandle);
        seat.graceHandle = setTimeout(() => {
          seat.graceHandle = null;
          if (!seat.connected && room.phase === 'playing') {
            seat.isBot = true;
            seat.token = null;
            if (room.game) {
              const tank = room.game.tanks.find((t) => t.id === seat.id);
              if (tank) tank.isBot = true;
            }
            addSystemChat(room, `${seat.name} 断线超时，AI 已接管`);
            broadcastRoomState(room);
          }
        }, DISCONNECT_GRACE_MS);
      }
    }

    if (!hasConnectedHuman(room)) {
      clearRoomTimer(room);
      if (voluntary && room.seats.every((s) => !s || s.isBot)) {
        tankRooms.delete(code);
        return;
      }
    }

    room.updatedAt = Date.now();
    broadcastRoomState(room);
  }

  function getRoomSummary(code) {
    const room = tankRooms.get(code);
    if (!room) return null;
    const humanCount = room.seats.filter((s) => s && !s.isBot).length;
    const botCount = room.seats.filter((s) => s && s.isBot).length;
    return {
      code: room.code,
      gameType: 'tank',
      phase: room.phase,
      mode: room.rules.mode,
      maxPlayers: maxSeatsFor(room),
      humanCount,
      botCount,
    };
  }

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of tankRooms.entries()) {
      if (now - room.updatedAt > ROOM_EXPIRE_MS && !hasConnectedHuman(room)) {
        clearRoomTimer(room);
        for (const s of room.seats) {
          if (s && s.graceHandle) clearTimeout(s.graceHandle);
        }
        tankRooms.delete(code);
      }
    }
  }

  return {
    rooms: tankRooms,
    handleMessage,
    detachClient,
    getRoomSummary,
    getOnlineStats: () => {
      let players = 0;
      for (const room of tankRooms.values()) {
        players += room.seats.filter((s) => s && !s.isBot && s.connected).length;
      }
      return { rooms: tankRooms.size, players };
    },
    pushSseReconnect: (room, client) => {
      room.clients.set(client.token, client);
      const idx = getSeatByToken(room, client.token);
      if (idx >= 0 && room.seats[idx]) {
        const seat = room.seats[idx];
        if (seat.graceHandle) {
          clearTimeout(seat.graceHandle);
          seat.graceHandle = null;
        }
        seat.connected = true;
      }
      sendToClient(client, { type: 'tank_room_state', room: serializeRoom(room, client.token) });
      if (room.game) {
        sendToClient(client, { type: 'tank_snapshot', snap: serializeSnapshot(room.game, true) });
      }
      if (room.phase === 'playing' && !room.tickTimer) startTickLoop(room);
    },
    cleanupExpired,
  };
}
