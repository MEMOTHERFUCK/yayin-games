import crypto from 'node:crypto';
import { pickWordChoices, getCategoryLabel } from '../public/js/draw-words.js';

const MAX_DG_ROOMS = 500;
const MAX_PLAYERS = 8;
const MAX_CHAT_HISTORY = 80;
const MAX_STROKES_PER_TURN = 350;
const MAX_POINTS_PER_TURN = 10_000;
const CHOOSE_TIME_SEC = 15;
const TURN_END_DELAY_MS = 4500;
const VALID_DRAW_TIMES = new Set([45, 60, 90]);
const VALID_ROUNDS = new Set([1, 2, 3]);
const DISCONNECT_GRACE_MS = 45_000;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;

function createId(prefix = 'dg') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function normalizeGuess(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s，。！？,.!?、·'"“”‘’]/g, '');
}

function isCloseGuess(guessNorm, targetNorm) {
  if (!guessNorm || !targetNorm || guessNorm === targetNorm) return false;
  if (targetNorm.length >= 2 && (guessNorm.includes(targetNorm) || targetNorm.includes(guessNorm))) {
    return guessNorm.length >= Math.max(1, targetNorm.length - 1);
  }
  if (Math.abs(guessNorm.length - targetNorm.length) !== 0) return false;
  let diff = 0;
  for (let i = 0; i < targetNorm.length; i += 1) {
    if (guessNorm[i] !== targetNorm[i]) diff += 1;
    if (diff > 1) return false;
  }
  return targetNorm.length >= 2 && diff === 1;
}

export function createDrawManager({
  roomsMap,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
}) {
  const dgRooms = roomsMap;

  function addSystemChat(room, text) {
    const msg = { id: createId('msg'), type: 'system', text, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
    return msg;
  }

  function clearPhaseTimers(room) {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    if (room.hintTimerMid) {
      clearTimeout(room.hintTimerMid);
      room.hintTimerMid = null;
    }
    if (room.hintTimerLate) {
      clearTimeout(room.hintTimerLate);
      room.hintTimerLate = null;
    }
  }

  function getConnectedPlayers(room) {
    return room.players.filter((p) => p.connected);
  }

  function updateEmptySince(room) {
    let any = false;
    for (const c of room.clients.values()) {
      if (isClientConnected(c)) {
        any = true;
        break;
      }
    }
    room.emptySince = any ? null : Date.now();
  }

  function buildMaskedWord(room) {
    if (!room.currentWord) return '';
    const chars = Array.from(room.currentWord.word);
    return chars
      .map((ch, idx) => {
        if (room.hintLevel >= 2 && idx === 0 && chars.length >= 2) return ch;
        return '_';
      })
      .join(' ');
  }

  function serializeForClient(room, token) {
    const isDrawer = room.phase !== 'waiting' && room.drawerToken === token;
    const me = room.players.find((p) => p.token === token);
    const canSeeWord =
      isDrawer ||
      room.phase === 'turn_end' ||
      room.phase === 'finished' ||
      Boolean(me && room.guessedTokens.has(token));

    return {
      code: room.code,
      gameType: 'draw',
      settings: room.settings,
      phase: room.phase, // 'waiting' | 'choosing' | 'drawing' | 'turn_end' | 'finished'
      roundNumber: room.roundNumber,
      totalRounds: room.settings.rounds,
      drawerToken: room.drawerToken,
      drawerName: room.players.find((p) => p.token === room.drawerToken)?.name || null,
      isDrawer,
      isHost: room.hostToken === token,
      hasGuessed: room.guessedTokens.has(token),
      deadline: room.deadline,
      serverTime: Date.now(),
      wordInfo: room.currentWord
        ? {
            word: canSeeWord ? room.currentWord.word : null,
            masked: buildMaskedWord(room),
            length: Array.from(room.currentWord.word).length,
            categoryLabel: room.currentWord.categoryLabel || getCategoryLabel(room.currentWord.category),
            hint: room.hintLevel >= 1 || canSeeWord ? room.currentWord.hint : null,
            hintLevel: room.hintLevel,
          }
        : null,
      wordChoices: isDrawer && room.phase === 'choosing' ? room.wordChoices : null,
      canReroll: isDrawer && room.phase === 'choosing' && !room.rerolledThisTurn,
      players: room.players.map((p) => ({
        tokenId: p.publicId,
        name: p.name,
        score: p.score,
        roundDelta: room.lastTurnDeltas[p.token] || 0,
        connected: p.connected,
        isHost: p.token === room.hostToken,
        isMe: p.token === token,
        isDrawer: p.token === room.drawerToken && room.phase !== 'waiting' && room.phase !== 'finished',
        hasGuessed: room.guessedTokens.has(p.token),
      })),
      strokes: room.strokes,
      chat: room.chat.slice(-60),
    };
  }

  function broadcastState(room, meta = null) {
    for (const [token, client] of room.clients.entries()) {
      if (isClientConnected(client)) {
        const payload = { type: 'dg_state', state: serializeForClient(room, token) };
        if (meta) payload.meta = meta;
        sendToClient(client, payload);
      }
    }
  }

  function broadcastEvent(room, payload, excludeToken = null) {
    for (const [token, client] of room.clients.entries()) {
      if (token === excludeToken) continue;
      if (isClientConnected(client)) sendToClient(client, payload);
    }
  }

  function createRoom({ hostClient, drawTime = 60, rounds = 2, category = 'all' }) {
    const code = generateRoomCode();
    const now = Date.now();
    const room = {
      code,
      gameType: 'draw',
      settings: {
        drawTime: VALID_DRAW_TIMES.has(Number(drawTime)) ? Number(drawTime) : 60,
        rounds: VALID_ROUNDS.has(Number(rounds)) ? Number(rounds) : 2,
        category: typeof category === 'string' ? category : 'all',
      },
      hostToken: hostClient.token,
      createdAt: now,
      updatedAt: now,
      phase: 'waiting',
      roundNumber: 1,
      turnOrder: [],
      turnCursor: 0,
      drawerToken: null,
      wordChoices: [],
      rerolledThisTurn: false,
      currentWord: null,
      usedWords: new Set(),
      hintLevel: 0,
      guessedTokens: new Set(),
      lastTurnDeltas: {},
      strokes: [],
      pointCount: 0,
      deadline: null,
      phaseTimer: null,
      hintTimerMid: null,
      hintTimerLate: null,
      players: [
        {
          publicId: createId('p'),
          token: hostClient.token,
          name: hostClient.name,
          score: 0,
          connected: true,
          graceHandle: null,
        },
      ],
      clients: new Map([[hostClient.token, hostClient]]),
      chat: [],
      emptySince: null,
    };
    hostClient.roomCode = code;
    dgRooms.set(code, room);
    addSystemChat(room, `${hostClient.name} 创建了你画我猜房间 #${code}，至少 2 人即可开局`);
    return room;
  }

  function startGame(room) {
    clearPhaseTimers(room);
    if (getConnectedPlayers(room).length < 2) return false;
    room.roundNumber = 1;
    room.turnOrder = room.players.filter((p) => p.connected).map((p) => p.token);
    room.turnCursor = 0;
    room.usedWords.clear();
    for (const p of room.players) p.score = 0;
    room.lastTurnDeltas = {};
    addSystemChat(room, `游戏开始！共 ${room.settings.rounds} 轮，每回合 ${room.settings.drawTime} 秒`);
    beginChooseTurn(room);
    return true;
  }

  function beginChooseTurn(room) {
    clearPhaseTimers(room);
    // 确保 turnOrder 只包含在线玩家
    while (room.turnCursor < room.turnOrder.length) {
      const tok = room.turnOrder[room.turnCursor];
      const p = room.players.find((x) => x.token === tok && x.connected);
      if (p) break;
      room.turnCursor += 1;
    }

    if (room.turnCursor >= room.turnOrder.length) {
      if (room.roundNumber >= room.settings.rounds) {
        finishGame(room);
        return;
      }
      room.roundNumber += 1;
      room.turnOrder = room.players.filter((p) => p.connected).map((p) => p.token);
      room.turnCursor = 0;
      if (room.turnOrder.length < 2) {
        finishGame(room);
        return;
      }
    }

    room.drawerToken = room.turnOrder[room.turnCursor];
    const drawer = room.players.find((p) => p.token === room.drawerToken);
    room.phase = 'choosing';
    room.currentWord = null;
    room.hintLevel = 0;
    room.guessedTokens.clear();
    room.lastTurnDeltas = {};
    room.strokes = [];
    room.pointCount = 0;
    room.rerolledThisTurn = false;
    room.wordChoices = pickWordChoices(room.settings.category, room.usedWords, 3);
    room.deadline = Date.now() + CHOOSE_TIME_SEC * 1000;
    room.updatedAt = Date.now();

    addSystemChat(room, `第 ${room.roundNumber}/${room.settings.rounds} 轮 · 轮到「${drawer?.name || '画手'}」选词`);
    broadcastState(room, { event: 'choosing' });

    const expectedDrawer = room.drawerToken;
    const expectedRound = room.roundNumber;
    const expectedCursor = room.turnCursor;
    room.phaseTimer = setTimeout(() => {
      if (
        room.phase !== 'choosing' ||
        room.drawerToken !== expectedDrawer ||
        room.roundNumber !== expectedRound ||
        room.turnCursor !== expectedCursor
      ) {
        return;
      }
      if (room.wordChoices.length > 0) {
        startDrawing(room, room.wordChoices[0]);
      }
    }, CHOOSE_TIME_SEC * 1000 + 80);
  }

  function startDrawing(room, wordObj) {
    clearPhaseTimers(room);
    room.currentWord = wordObj;
    room.usedWords.add(wordObj.word);
    room.phase = 'drawing';
    room.hintLevel = 0;
    room.strokes = [];
    room.pointCount = 0;
    room.guessedTokens.clear();
    room.deadline = Date.now() + room.settings.drawTime * 1000;
    room.updatedAt = Date.now();

    const len = Array.from(wordObj.word).length;
    addSystemChat(room, `开始作画！提示：${len} 个字 · ${wordObj.categoryLabel}`);
    broadcastState(room, { event: 'drawing_start' });

    const drawMs = room.settings.drawTime * 1000;
    const expectedWord = wordObj.word;

    room.hintTimerMid = setTimeout(() => {
      if (room.phase !== 'drawing' || room.currentWord?.word !== expectedWord) return;
      room.hintLevel = 1;
      addSystemChat(room, `线索提示：${wordObj.hint}`);
      broadcastState(room, { event: 'hint_update', hintLevel: 1 });
    }, Math.floor(drawMs * 0.48));

    if (len >= 2) {
      room.hintTimerLate = setTimeout(() => {
        if (room.phase !== 'drawing' || room.currentWord?.word !== expectedWord) return;
        room.hintLevel = 2;
        addSystemChat(room, `字形提示：首字为「${Array.from(wordObj.word)[0]}」`);
        broadcastState(room, { event: 'hint_update', hintLevel: 2 });
      }, Math.max(Math.floor(drawMs * 0.55), drawMs - 15_000));
    }

    room.phaseTimer = setTimeout(() => {
      if (room.phase !== 'drawing' || room.currentWord?.word !== expectedWord) return;
      endTurn(room, 'timeout');
    }, drawMs + 100);
  }

  function endTurn(room, reason = 'timeout') {
    clearPhaseTimers(room);
    room.phase = 'turn_end';
    room.deadline = Date.now() + TURN_END_DELAY_MS;
    room.updatedAt = Date.now();

    const answer = room.currentWord?.word || '';
    if (reason === 'all_guessed') {
      addSystemChat(room, `全员猜对！本轮答案是「${answer}」`);
    } else if (reason === 'drawer_left') {
      addSystemChat(room, `画手离开，本轮提前结束，答案是「${answer}」`);
    } else {
      addSystemChat(room, `时间到！本轮答案是「${answer}」`);
    }

    broadcastState(room, { event: 'turn_end', reason, answer });

    const cursorAtEnd = room.turnCursor;
    const roundAtEnd = room.roundNumber;
    room.phaseTimer = setTimeout(() => {
      if (room.phase !== 'turn_end' || room.turnCursor !== cursorAtEnd || room.roundNumber !== roundAtEnd) return;
      room.turnCursor += 1;
      beginChooseTurn(room);
    }, TURN_END_DELAY_MS);
  }

  function finishGame(room) {
    clearPhaseTimers(room);
    room.phase = 'finished';
    room.deadline = null;
    room.updatedAt = Date.now();
    const sorted = room.players.slice().sort((a, b) => b.score - a.score);
    const top = sorted[0];
    addSystemChat(room, `全部回合结束！${top ? `冠军：${top.name}（${top.score} 分）` : ''}`);
    broadcastState(room, { event: 'game_finished' });
  }

  function attachClient(room, client) {
    room.clients.set(client.token, client);
    client.roomCode = room.code;
    room.emptySince = null;
    room.updatedAt = Date.now();

    const existing = room.players.find((p) => p.token === client.token);
    if (existing) {
      const wasOff = !existing.connected;
      if (existing.graceHandle) {
        clearTimeout(existing.graceHandle);
        existing.graceHandle = null;
      }
      existing.connected = true;
      if (client.name) existing.name = client.name;
      if (wasOff) addSystemChat(room, `${existing.name} 已重新回到画室`);
      broadcastState(room, { event: wasOff ? 'player_reconnected' : 'sync' });
      return;
    }

    if (room.players.length < MAX_PLAYERS) {
      room.players.push({
        publicId: createId('p'),
        token: client.token,
        name: client.name,
        score: 0,
        connected: true,
        graceHandle: null,
      });
      if (room.phase === 'drawing' || room.phase === 'choosing') {
        // 中途加入者也排进下一顺位
        if (!room.turnOrder.includes(client.token)) {
          room.turnOrder.push(client.token);
        }
      }
      addSystemChat(room, `${client.name} 加入了画室`);
      broadcastState(room, { event: 'player_joined', name: client.name });
    } else {
      addSystemChat(room, `${client.name} 进入了围观席`);
      broadcastState(room, { event: 'spectator_joined' });
    }
  }

  function removePlayer(room, token, voluntary = false) {
    const idx = room.players.findIndex((p) => p.token === token);
    if (idx === -1) return;
    const p = room.players[idx];
    if (p.graceHandle) {
      clearTimeout(p.graceHandle);
      p.graceHandle = null;
    }
    const name = p.name;
    room.players.splice(idx, 1);
    room.clients.delete(token);

    if (room.hostToken === token && room.players.length > 0) {
      const nextHost = room.players.find((x) => x.connected) || room.players[0];
      if (nextHost) room.hostToken = nextHost.token;
    }

    addSystemChat(room, voluntary ? `${name} 离开了画室` : `${name} 离线超时已离开画室`);

    if (room.players.length < 2 && room.phase !== 'waiting' && room.phase !== 'finished') {
      clearPhaseTimers(room);
      room.phase = 'waiting';
      room.currentWord = null;
      room.drawerToken = null;
      room.strokes = [];
      addSystemChat(room, '人数不足 2 人，已回到等待大厅');
      broadcastState(room);
      return;
    }

    if (room.drawerToken === token && (room.phase === 'choosing' || room.phase === 'drawing')) {
      endTurn(room, 'drawer_left');
      return;
    }

    broadcastState(room);
  }

  function detachClient(client, { voluntary = false } = {}) {
    const code = client.roomCode;
    if (!code) return;
    const room = dgRooms.get(code);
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

    const p = room.players.find((x) => x.token === client.token);
    if (!p) {
      room.clients.delete(client.token);
      updateEmptySince(room);
      return;
    }

    if (voluntary) {
      removePlayer(room, client.token, true);
    } else {
      p.connected = false;
      if (p.graceHandle) clearTimeout(p.graceHandle);
      p.graceHandle = setTimeout(() => {
        if (!p.connected) {
          removePlayer(room, client.token, false);
        }
      }, DISCONNECT_GRACE_MS);
      broadcastState(room);
    }
    updateEmptySince(room);
  }

  function checkAllGuessersDone(room) {
    const guessers = room.players.filter((p) => p.connected && p.token !== room.drawerToken);
    if (guessers.length === 0) return false;
    return guessers.every((p) => room.guessedTokens.has(p.token));
  }

  function handleMessage(client, msg) {
    if (msg.type === 'dg_create_room') {
      if (dgRooms.size >= MAX_DG_ROOMS) {
        replyDirect(client, { type: 'dg_error', message: '当前画室已满，请稍后再试' });
        return true;
      }
      if (client.roomCode) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '小画家';
      const room = createRoom({
        hostClient: client,
        drawTime: msg.drawTime,
        rounds: msg.rounds,
        category: msg.category,
      });
      replyDirect(client, {
        type: 'dg_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'dg_join_room') {
      const code = normalizeRoomCode(msg.code);
      const room = dgRooms.get(code);
      if (!room) {
        replyDirect(client, { type: 'dg_error', code: 'ROOM_NOT_FOUND', message: '未找到该画室，请检查六位房号' });
        return true;
      }
      if (client.roomCode && client.roomCode !== code) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '猜词客';
      attachClient(room, client);
      replyDirect(client, {
        type: 'dg_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'dg_leave_room') {
      detachClient(client, { voluntary: true });
      replyDirect(client, { type: 'dg_left' });
      return true;
    }

    const room = client.roomCode ? dgRooms.get(client.roomCode) : null;
    if (!room) {
      replyDirect(client, { type: 'dg_error', message: '您当前不在任何画室中' });
      return true;
    }

    if (msg.type === 'dg_start_game') {
      if (room.phase !== 'waiting' && room.phase !== 'finished') return true;
      if (room.hostToken !== client.token) {
        replyDirect(client, { type: 'dg_error', message: '仅房主可以开始游戏' });
        return true;
      }
      const ok = startGame(room);
      if (!ok) replyDirect(client, { type: 'dg_error', message: '至少需要 2 名在线玩家才能开始游戏' });
      return true;
    }

    if (msg.type === 'dg_reroll_words') {
      if (room.phase !== 'choosing' || room.drawerToken !== client.token || room.rerolledThisTurn) return true;
      room.rerolledThisTurn = true;
      const exclude = new Set([...room.usedWords, ...room.wordChoices.map((w) => w.word)]);
      room.wordChoices = pickWordChoices(room.settings.category, exclude, 3);
      replyDirect(client, { type: 'dg_state', state: serializeForClient(room, client.token) });
      return true;
    }

    if (msg.type === 'dg_pick_word') {
      if (room.phase !== 'choosing' || room.drawerToken !== client.token) return true;
      const idx = Number(msg.index);
      const chosen = room.wordChoices[idx];
      if (!chosen) return true;
      startDrawing(room, chosen);
      return true;
    }

    if (msg.type === 'dg_skip_turn_end') {
      if (room.phase !== 'turn_end') return true;
      if (room.hostToken !== client.token && room.drawerToken !== client.token) return true;
      clearPhaseTimers(room);
      room.turnCursor += 1;
      beginChooseTurn(room);
      return true;
    }

    if (msg.type === 'dg_stroke') {
      if (room.phase !== 'drawing' || room.drawerToken !== client.token) return true;
      const s = msg.stroke;
      if (!s || !Array.isArray(s.points) || s.points.length === 0) return true;
      if (room.pointCount >= MAX_POINTS_PER_TURN) return true;

      const cleanPts = [];
      for (const pt of s.points.slice(0, 64)) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const x = Number(pt[0]);
        const y = Number(pt[1]);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          cleanPts.push([Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]);
        }
      }
      if (cleanPts.length === 0) return true;

      const id = sanitizeText(String(s.id || ''), 32) || createId('s');
      const color = /^#[0-9a-fA-F]{6}$/.test(s.color || '') ? s.color : '#1e1c1a';
      const size = Math.max(1, Math.min(48, Number(s.size) || 6));
      const tool = s.tool === 'eraser' ? 'eraser' : 'pen';

      let existing = room.strokes.find((item) => item.id === id);
      if (!existing) {
        if (room.strokes.length >= MAX_STROKES_PER_TURN) return true;
        existing = { id, color, size, tool, points: [] };
        room.strokes.push(existing);
      }
      existing.points.push(...cleanPts);
      room.pointCount += cleanPts.length;
      room.updatedAt = Date.now();

      broadcastEvent(
        room,
        { type: 'dg_stroke_event', stroke: { id, color, size, tool, points: cleanPts } },
        client.token
      );
      return true;
    }

    if (msg.type === 'dg_undo') {
      if (room.phase !== 'drawing' || room.drawerToken !== client.token) return true;
      if (room.strokes.length === 0) return true;
      const popped = room.strokes.pop();
      room.pointCount = Math.max(0, room.pointCount - popped.points.length);
      broadcastEvent(room, { type: 'dg_undo_event', strokeId: popped.id }, client.token);
      return true;
    }

    if (msg.type === 'dg_clear') {
      if (room.phase !== 'drawing' || room.drawerToken !== client.token) return true;
      room.strokes = [];
      room.pointCount = 0;
      broadcastEvent(room, { type: 'dg_clear_event' }, client.token);
      return true;
    }

    if (msg.type === 'dg_chat') {
      const now = Date.now();
      if (now - client.lastChatAt < 350) return true;
      const text = sanitizeText(msg.text, 80);
      if (!text) return true;
      client.lastChatAt = now;

      const sender = room.players.find((p) => p.token === client.token);
      const senderName = sender?.name || client.name || '围观客';

      // During drawing, check guess!
      if (room.phase === 'drawing' && room.currentWord && sender && client.token !== room.drawerToken) {
        const targetNorm = normalizeGuess(room.currentWord.word);
        const guessNorm = normalizeGuess(text);

        if (room.guessedTokens.has(client.token)) {
          // 猜对者发言若包含答案，防止剧透给其他玩家
          if (targetNorm && guessNorm.includes(targetNorm)) {
            replyDirect(client, { type: 'dg_toast', message: '您已猜对，请勿剧透答案哦～' });
            return true;
          }
        } else if (guessNorm && guessNorm === targetNorm) {
          room.guessedTokens.add(client.token);
          const remainingMs = Math.max(0, (room.deadline || now) - now);
          const totalMs = Math.max(1000, room.settings.drawTime * 1000);
          const guessPoints = 4 + Math.ceil((remainingMs / totalMs) * 8);
          sender.score += guessPoints;
          room.lastTurnDeltas[sender.token] = (room.lastTurnDeltas[sender.token] || 0) + guessPoints;

          const drawer = room.players.find((p) => p.token === room.drawerToken);
          if (drawer) {
            drawer.score += 3;
            room.lastTurnDeltas[drawer.token] = (room.lastTurnDeltas[drawer.token] || 0) + 3;
          }

          addSystemChat(room, `🎉「${senderName}」猜对了！（+${guessPoints} 分）`);
          if (checkAllGuessersDone(room)) {
            endTurn(room, 'all_guessed');
          } else {
            broadcastState(room, { event: 'player_guessed', name: senderName });
          }
          return true;
        } else if (isCloseGuess(guessNorm, targetNorm)) {
          replyDirect(client, { type: 'dg_close_guess', guess: text });
        }
      } else if (room.phase === 'drawing' && room.currentWord && client.token === room.drawerToken) {
        const targetNorm = normalizeGuess(room.currentWord.word);
        const guessNorm = normalizeGuess(text);
        if (targetNorm && guessNorm.includes(targetNorm)) {
          replyDirect(client, { type: 'dg_toast', message: '画手不能在聊天区发出答案哦～' });
          return true;
        }
      }

      const entry = {
        id: createId('msg'),
        type: 'chat',
        sender: senderName,
        isDrawer: client.token === room.drawerToken,
        text,
        ts: now,
      };
      room.chat.push(entry);
      if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
      room.updatedAt = now;
      broadcastEvent(room, { type: 'dg_chat_message', message: entry });
      return true;
    }

    return false;
  }

  function getRoomSummary(code) {
    const room = dgRooms.get(code);
    if (!room) return null;
    const connected = getConnectedPlayers(room).length;
    return {
      exists: true,
      code: room.code,
      gameType: 'draw',
      phase: room.phase,
      settings: room.settings,
      seatedCount: connected,
      isFull: room.players.length >= MAX_PLAYERS,
    };
  }

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of dgRooms.entries()) {
      const emptyExpired = room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS;
      const idleExpired = now - room.updatedAt > IDLE_ROOM_TTL_MS;
      if (emptyExpired || idleExpired) {
        clearPhaseTimers(room);
        for (const p of room.players) {
          if (p.graceHandle) clearTimeout(p.graceHandle);
        }
        dgRooms.delete(code);
      }
    }
  }

  return {
    rooms: dgRooms,
    handleMessage,
    detachClient,
    getRoomSummary,
    getOnlineStats: () => {
      let players = 0;
      for (const room of dgRooms.values()) {
        players += getConnectedPlayers(room).length;
      }
      return { rooms: dgRooms.size, players };
    },
    pushSseReconnect: (room, client) => {
      room.clients.set(client.token, client);
      const p = room.players.find((x) => x.token === client.token);
      let reconnected = false;
      if (p) {
        reconnected = !p.connected;
        if (p.graceHandle) {
          clearTimeout(p.graceHandle);
          p.graceHandle = null;
        }
        p.connected = true;
      }
      if (reconnected) {
        addSystemChat(room, `${p.name} 已重新回到画室`);
        broadcastState(room, { event: 'player_reconnected' });
      } else {
        sendToClient(client, { type: 'dg_state', state: serializeForClient(room, client.token) });
      }
    },
    cleanupExpired,
  };
}
