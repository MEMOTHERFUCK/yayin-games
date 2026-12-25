import crypto from 'node:crypto';
import {
  createDeck,
  shuffle,
  evaluateHand,
  compareHands,
  pickShowdownWinner,
  getStakeTiers,
  chooseAiAction,
} from '../public/js/zjh-engine.js';

const MAX_ZJH_ROOMS = 500;
const MAX_SEATS = 6;
const STARTING_CHIPS = 1000;
const VALID_ANTES = new Set([10, 20, 50]);
const VALID_MAX_ROUNDS = new Set([10, 15, 20]);
const DISCONNECT_BOT_MS = 25_000;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;

const BOT_PROFILES = [
  { name: '阿豪', personality: 'bold' },
  { name: '若兰', personality: 'tight' },
  { name: '千帆', personality: 'balanced' },
  { name: '老K', personality: 'bold' },
  { name: '云舒', personality: 'balanced' },
  { name: '小七', personality: 'tight' },
];

function createId(prefix = 'zjh') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function createZjhManager({
  roomsMap,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
}) {
  const zjhRooms = roomsMap;

  function addSystemChat(room, text) {
    const msg = { id: createId('msg'), type: 'system', text, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 80) room.chat.shift();
    return msg;
  }

  function clearTimers(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function getSeatByToken(room, token) {
    for (let i = 0; i < MAX_SEATS; i += 1) {
      const s = room.seats[i];
      if (s && !s.isBot && s.token === token) return i;
    }
    return -1;
  }

  function getSeatedList(room) {
    return room.seats.filter(Boolean);
  }

  function getActivePlayers(room) {
    return room.seats.filter((s) => s && s.status === 'active');
  }

  function hasConnectedHuman(room) {
    for (const c of room.clients.values()) {
      if (isClientConnected(c)) return true;
    }
    return false;
  }

  function updateEmptySince(room) {
    room.emptySince = hasConnectedHuman(room) ? null : Date.now();
  }

  function makeBotSeat(room, seatIdx) {
    const used = new Set(room.seats.filter(Boolean).map((s) => s.name));
    const profile = BOT_PROFILES.find((p) => !used.has(p.name)) || {
      name: `牌灵${Math.floor(Math.random() * 90 + 10)}`,
      personality: 'balanced',
    };
    return {
      seatIdx,
      isBot: true,
      personality: profile.personality,
      token: `zbot_${createId('s')}`,
      name: profile.name,
      connected: true,
      graceHandle: null,
      chips: STARTING_CHIPS,
      cards: [],
      seen: false,
      status: 'waiting', // 'waiting' | 'active' | 'folded' | 'lost'
      betTotal: 0,
      lastAction: '',
    };
  }

  function fillBots(room, targetCount = 4, announce = true) {
    let added = 0;
    const goal = Math.min(MAX_SEATS, Math.max(2, targetCount));
    while (getSeatedList(room).length < goal) {
      const emptyIdx = room.seats.findIndex((s) => s === null);
      if (emptyIdx === -1) break;
      room.seats[emptyIdx] = makeBotSeat(room, emptyIdx);
      added += 1;
    }
    if (added > 0 && announce) {
      addSystemChat(room, `已安排 ${added} 位 AI 牌友补位入桌`);
    }
    return added;
  }

  function createRoom({ hostClient, ante = 10, maxRounds = 15, minCompareRound = 2, special235 = true, a23High = false, solo = false }) {
    const code = generateRoomCode();
    const now = Date.now();
    const room = {
      code,
      gameType: 'zjh',
      rules: {
        ante: VALID_ANTES.has(Number(ante)) ? Number(ante) : 10,
        maxRounds: VALID_MAX_ROUNDS.has(Number(maxRounds)) ? Number(maxRounds) : 15,
        minCompareRound: Number(minCompareRound) === 1 ? 1 : 2,
        special235: Boolean(special235),
        a23High: Boolean(a23High),
      },
      hostToken: hostClient.token,
      createdAt: now,
      updatedAt: now,
      phase: 'waiting', // 'waiting' | 'playing' | 'finished'
      handNumber: 0,
      dealerIdx: 0,
      currentSeat: -1,
      roundNum: 1,
      turnsTakenInRound: 0,
      roundParticipants: 0,
      currentStake: VALID_ANTES.has(Number(ante)) ? Number(ante) : 10,
      pot: 0,
      seats: Array(MAX_SEATS).fill(null),
      clients: new Map([[hostClient.token, hostClient]]),
      chat: [],
      result: null,
      actionSeq: 0,
      botTimer: null,
      emptySince: null,
    };

    room.seats[0] = {
      seatIdx: 0,
      isBot: false,
      token: hostClient.token,
      name: hostClient.name,
      connected: true,
      graceHandle: null,
      chips: STARTING_CHIPS,
      cards: [],
      seen: false,
      status: 'waiting',
      betTotal: 0,
      lastAction: '',
    };
    hostClient.roomCode = code;
    zjhRooms.set(code, room);

    if (solo) {
      fillBots(room, 4, false);
      addSystemChat(room, `${hostClient.name} 开启了拼三张练习局，已由 AI 补齐四家`);
      startHand(room);
    } else {
      addSystemChat(room, `${hostClient.name} 创建了拼三张房 #${code}（底注 ${room.rules.ante}），可邀友或点击 AI 补位开局`);
    }
    return room;
  }

  function serializeForClient(room, token) {
    const mySeatIdx = getSeatByToken(room, token);
    const isFinished = room.phase === 'finished';

    const seats = room.seats.map((s, idx) => {
      if (!s) return null;
      const isMe = !s.isBot && s.token === token;
      const canSeeCards =
        (isMe && s.seen && s.cards.length === 3) ||
        (isFinished && s.status !== 'folded' && s.status !== 'waiting' && s.cards.length === 3);
      const handEval = canSeeCards ? evaluateHand(s.cards, room.rules) : null;

      return {
        seatIdx: idx,
        isBot: s.isBot,
        name: s.name,
        connected: s.connected,
        isHost: !s.isBot && s.token === room.hostToken,
        isMe,
        isDealer: room.dealerIdx === idx,
        chips: s.chips,
        seen: s.seen,
        status: s.status,
        betTotal: s.betTotal,
        lastAction: s.lastAction,
        cardCount: s.cards.length,
        cards: canSeeCards ? s.cards : null,
        handName: handEval ? handEval.name : null,
      };
    });

    const mySeat = mySeatIdx >= 0 ? room.seats[mySeatIdx] : null;
    const isMyTurn = room.phase === 'playing' && mySeatIdx >= 0 && room.currentSeat === mySeatIdx && mySeat?.status === 'active';
    const tiers = getStakeTiers(room.rules.ante);
    const callCost = mySeat ? (mySeat.seen ? room.currentStake * 2 : room.currentStake) : room.currentStake;
    const canCompare =
      isMyTurn && room.roundNum >= room.rules.minCompareRound && getActivePlayers(room).length >= 2;

    return {
      code: room.code,
      gameType: 'zjh',
      rules: room.rules,
      phase: room.phase,
      handNumber: room.handNumber,
      dealerIdx: room.dealerIdx,
      currentSeat: room.currentSeat,
      roundNum: room.roundNum,
      currentStake: room.currentStake,
      stakeTiers: tiers,
      pot: room.pot,
      seats,
      mySeatIdx,
      myRole: mySeatIdx >= 0 ? 'player' : 'spectator',
      isHost: room.hostToken === token,
      hasBotSeat: room.seats.some((s) => s && s.isBot),
      isMyTurn,
      callCost,
      canCompare,
      result: room.result,
      chat: room.chat.slice(-50),
    };
  }

  function broadcastState(room, meta = null) {
    for (const [token, client] of room.clients.entries()) {
      if (isClientConnected(client)) {
        const payload = { type: 'zjh_state', state: serializeForClient(room, token) };
        if (meta) payload.meta = meta;
        sendToClient(client, payload);
      }
    }
  }

  function broadcastEvent(room, payload) {
    for (const client of room.clients.values()) {
      if (isClientConnected(client)) sendToClient(client, payload);
    }
  }

  function startHand(room) {
    clearTimers(room);
    room.actionSeq += 1;

    const seated = getSeatedList(room);
    if (seated.length < 2) return false;

    // 自动给筹码不足底注的 AI 补足体验分，真人保留手动/自动提示
    for (const s of seated) {
      if (s.chips < room.rules.ante) {
        s.chips += STARTING_CHIPS;
        if (!s.isBot) addSystemChat(room, `${s.name} 积分不足，已免费补充 ${STARTING_CHIPS} 体验分`);
      }
    }

    const deck = shuffle(createDeck());
    room.handNumber += 1;
    room.phase = 'playing';
    room.result = null;
    room.currentStake = room.rules.ante;
    room.pot = 0;
    room.roundNum = 1;
    room.turnsTakenInRound = 0;

    const participants = seated.map((s) => s.seatIdx);
    room.roundParticipants = participants.length;

    for (const s of room.seats) {
      if (!s) continue;
      s.cards = deck.splice(0, 3);
      s.seen = false;
      s.status = 'active';
      s.betTotal = room.rules.ante;
      s.chips -= room.rules.ante;
      s.lastAction = `底注 ${room.rules.ante}`;
      room.pot += room.rules.ante;
    }

    // 选择庄家下一位作为首轮行动者
    let startIdx = -1;
    for (let offset = 1; offset <= MAX_SEATS; offset += 1) {
      const idx = (room.dealerIdx + offset) % MAX_SEATS;
      if (room.seats[idx]?.status === 'active') {
        startIdx = idx;
        break;
      }
    }
    room.currentSeat = startIdx >= 0 ? startIdx : participants[0];
    room.updatedAt = Date.now();

    addSystemChat(room, `第 ${room.handNumber} 局发牌 · 底池 ${room.pot}`);
    broadcastState(room, { event: 'hand_start', handNumber: room.handNumber });
    scheduleBotTurnIfNeeded(room);
    return true;
  }

  function advanceTurn(room) {
    const active = getActivePlayers(room);
    if (active.length <= 1) {
      finishHand(room, active[0] || null, 'last_standing');
      return;
    }

    room.turnsTakenInRound += 1;
    if (room.turnsTakenInRound >= room.roundParticipants) {
      room.roundNum += 1;
      room.turnsTakenInRound = 0;
      room.roundParticipants = active.length;
      if (room.roundNum > room.rules.maxRounds) {
        const winner = pickShowdownWinner(
          active.map((s) => ({ seatIdx: s.seatIdx, cards: s.cards, seat: s })),
          room.rules
        );
        finishHand(room, winner?.seat || active[0], 'showdown');
        return;
      }
    }

    for (let offset = 1; offset <= MAX_SEATS; offset += 1) {
      const next = (room.currentSeat + offset) % MAX_SEATS;
      if (room.seats[next]?.status === 'active') {
        room.currentSeat = next;
        break;
      }
    }

    room.updatedAt = Date.now();
    broadcastState(room);
    scheduleBotTurnIfNeeded(room);
  }

  function finishHand(room, winnerSeat, reason) {
    clearTimers(room);
    room.actionSeq += 1;
    room.phase = 'finished';
    room.currentSeat = -1;

    const potWon = room.pot;
    if (winnerSeat) {
      winnerSeat.chips += potWon;
      room.dealerIdx = winnerSeat.seatIdx;
    }

    const winEval = winnerSeat && winnerSeat.cards.length === 3 ? evaluateHand(winnerSeat.cards, room.rules) : null;
    room.result = {
      reason, // 'last_standing' | 'showdown'
      winnerSeatIdx: winnerSeat ? winnerSeat.seatIdx : -1,
      winnerName: winnerSeat ? winnerSeat.name : '',
      potWon,
      winHandName: reason === 'showdown' && winEval ? winEval.name : null,
    };

    const reasonText =
      reason === 'showdown'
        ? `封顶全桌开牌！「${winnerSeat?.name}」以【${winEval?.name || ''}】独揽底池 ${potWon} 分！`
        : `「${winnerSeat?.name}」笑到最后，赢走底池 ${potWon} 分！`;
    addSystemChat(room, reasonText);
    broadcastState(room, { event: 'hand_end', reason, winnerSeatIdx: room.result.winnerSeatIdx });
  }

  function scheduleBotTurnIfNeeded(room) {
    if (room.phase !== 'playing' || !hasConnectedHuman(room)) return;
    const seat = room.seats[room.currentSeat];
    if (!seat || !seat.isBot || seat.status !== 'active') return;

    const seq = room.actionSeq;
    const seatIdx = room.currentSeat;
    const delay = 750 + Math.floor(Math.random() * 480);

    room.botTimer = setTimeout(() => {
      if (room.actionSeq !== seq || room.phase !== 'playing' || room.currentSeat !== seatIdx) return;
      const opps = getActivePlayers(room)
        .filter((p) => p.seatIdx !== seatIdx)
        .map((p) => ({ seatIdx: p.seatIdx, seen: p.seen, chips: p.chips }));

      const choice = chooseAiAction({
        cards: seat.cards,
        seen: seat.seen,
        roundNum: room.roundNum,
        currentStake: room.currentStake,
        ante: room.rules.ante,
        chips: seat.chips,
        activeOpponents: opps,
        minCompareRound: room.rules.minCompareRound,
        personality: seat.personality,
        options: room.rules,
      });

      if (choice.action === 'look') {
        executeLook(room, seatIdx);
        // 看牌后短暂思考再做真实动作
        scheduleBotTurnIfNeeded(room);
      } else if (choice.action === 'raise' && choice.stake) {
        executeRaise(room, seatIdx, choice.stake);
      } else if (choice.action === 'compare' && choice.targetSeat != null) {
        executeCompare(room, seatIdx, choice.targetSeat);
      } else if (choice.action === 'fold') {
        executeFold(room, seatIdx);
      } else {
        executeCall(room, seatIdx);
      }
    }, delay);
  }

  function executeLook(room, seatIdx) {
    const s = room.seats[seatIdx];
    if (!s || s.seen || s.status !== 'active') return false;
    if (room.currentSeat === seatIdx) {
      clearTimers(room);
      room.actionSeq += 1;
    }
    s.seen = true;
    s.lastAction = '已看牌';
    room.updatedAt = Date.now();
    addSystemChat(room, `${s.name} 看牌了`);
    broadcastState(room, { event: 'player_look', seatIdx });
    return true;
  }

  function executeCall(room, seatIdx) {
    const s = room.seats[seatIdx];
    if (!s || s.status !== 'active') return false;
    const cost = s.seen ? room.currentStake * 2 : room.currentStake;
    const paid = Math.min(s.chips, cost);
    clearTimers(room);
    room.actionSeq += 1;
    s.chips -= paid;
    s.betTotal += paid;
    room.pot += paid;
    s.lastAction = s.seen ? `跟注 ${paid}` : `闷跟 ${paid}`;
    addSystemChat(room, `${s.name} ${s.lastAction}`);
    broadcastEvent(room, { type: 'zjh_fx', fx: 'chip' });
    advanceTurn(room);
    return true;
  }

  function executeRaise(room, seatIdx, newBaseStake) {
    const s = room.seats[seatIdx];
    if (!s || s.status !== 'active') return false;
    const tiers = getStakeTiers(room.rules.ante);
    const valid = tiers.includes(Number(newBaseStake)) && Number(newBaseStake) > room.currentStake;
    if (!valid) return false;
    const cost = s.seen ? Number(newBaseStake) * 2 : Number(newBaseStake);
    if (s.chips < cost) return false;

    clearTimers(room);
    room.actionSeq += 1;
    room.currentStake = Number(newBaseStake);
    s.chips -= cost;
    s.betTotal += cost;
    room.pot += cost;
    s.lastAction = s.seen ? `加注 ${cost}` : `闷加 ${cost}`;
    addSystemChat(room, `${s.name} ${s.lastAction}`);
    broadcastEvent(room, { type: 'zjh_fx', fx: 'chip' });
    advanceTurn(room);
    return true;
  }

  function executeFold(room, seatIdx) {
    const s = room.seats[seatIdx];
    if (!s || s.status !== 'active') return false;
    clearTimers(room);
    room.actionSeq += 1;
    s.status = 'folded';
    s.lastAction = '已弃牌';
    addSystemChat(room, `${s.name} 弃牌离局`);
    advanceTurn(room);
    return true;
  }

  function executeCompare(room, challengerIdx, targetIdx) {
    const a = room.seats[challengerIdx];
    const b = room.seats[targetIdx];
    if (!a || !b || challengerIdx === targetIdx) return false;
    if (a.status !== 'active' || b.status !== 'active') return false;
    if (room.roundNum < room.rules.minCompareRound) return false;

    const cost = a.seen ? room.currentStake * 2 : room.currentStake;
    const paid = Math.min(a.chips, cost);

    clearTimers(room);
    room.actionSeq += 1;
    a.chips -= paid;
    a.betTotal += paid;
    room.pot += paid;

    const cmp = compareHands(a.cards, b.cards, room.rules);
    // 平局时主动比牌者负
    const aWon = cmp > 0;
    const winner = aWon ? a : b;
    const loser = aWon ? b : a;
    loser.status = 'lost';
    a.lastAction = aWon ? `比牌胜 ${b.name}` : `比牌负 ${b.name}`;
    b.lastAction = aWon ? `比牌负 ${a.name}` : `比牌胜 ${a.name}`;

    addSystemChat(room, `${a.name} 发起比牌挑战 ${b.name} → ${winner.name} 胜出，${loser.name} 出局`);

    // 严格防作弊：仅比牌双方可看到彼此真实牌面，其余玩家只看胜负结果！
    for (const [tok, client] of room.clients.entries()) {
      if (!isClientConnected(client)) continue;
      const isParticipant = tok === a.token || tok === b.token;
      sendToClient(client, {
        type: 'zjh_compare_result',
        challengerName: a.name,
        targetName: b.name,
        winnerName: winner.name,
        loserName: loser.name,
        aWon,
        challengerCards: isParticipant ? a.cards : null,
        targetCards: isParticipant ? b.cards : null,
        challengerHandName: isParticipant ? evaluateHand(a.cards, room.rules).name : null,
        targetHandName: isParticipant ? evaluateHand(b.cards, room.rules).name : null,
      });
    }

    const active = getActivePlayers(room);
    if (active.length <= 1) {
      finishHand(room, active[0] || winner, 'last_standing');
    } else {
      room.turnsTakenInRound += 1;
      for (let offset = 1; offset <= MAX_SEATS; offset += 1) {
        const next = (room.currentSeat + offset) % MAX_SEATS;
        if (room.seats[next]?.status === 'active') {
          room.currentSeat = next;
          break;
        }
      }
      broadcastState(room);
      // 给比牌动画一点观赏时间
      const seq = room.actionSeq;
      room.botTimer = setTimeout(() => {
        if (room.actionSeq !== seq || room.phase !== 'playing') return;
        scheduleBotTurnIfNeeded(room);
      }, 1500);
    }
    return true;
  }

  function replaceWithBot(room, seatIdx, reason) {
    const prev = room.seats[seatIdx];
    if (!prev || prev.isBot) return;
    if (prev.graceHandle) {
      clearTimeout(prev.graceHandle);
      prev.graceHandle = null;
    }
    const bot = makeBotSeat(room, seatIdx);
    bot.chips = prev.chips;
    bot.cards = prev.cards;
    bot.seen = prev.seen;
    bot.status = prev.status;
    bot.betTotal = prev.betTotal;
    room.seats[seatIdx] = bot;

    if (room.hostToken === prev.token) {
      const nextH = room.seats.find((s) => s && !s.isBot);
      if (nextH) room.hostToken = nextH.token;
    }
    if (reason) addSystemChat(room, reason);
    if (room.phase === 'playing' && room.currentSeat === seatIdx) {
      scheduleBotTurnIfNeeded(room);
    }
  }

  function attachHuman(room, client) {
    room.clients.set(client.token, client);
    client.roomCode = room.code;
    room.emptySince = null;
    room.updatedAt = Date.now();

    const existing = getSeatByToken(room, client.token);
    if (existing >= 0) {
      const s = room.seats[existing];
      const wasOff = !s.connected;
      if (s.graceHandle) {
        clearTimeout(s.graceHandle);
        s.graceHandle = null;
      }
      s.connected = true;
      if (client.name) s.name = client.name;
      if (wasOff) addSystemChat(room, `${s.name} 已重返牌桌`);
      broadcastState(room, { event: wasOff ? 'player_reconnected' : 'sync' });
      if (room.phase === 'playing') scheduleBotTurnIfNeeded(room);
      return;
    }

    if (room.phase === 'waiting' || room.phase === 'finished') {
      let idx = room.seats.findIndex((s) => s === null);
      if (idx === -1) idx = room.seats.findIndex((s) => s && s.isBot);
      if (idx >= 0) {
        room.seats[idx] = {
          seatIdx: idx,
          isBot: false,
          token: client.token,
          name: client.name,
          connected: true,
          graceHandle: null,
          chips: STARTING_CHIPS,
          cards: [],
          seen: false,
          status: 'waiting',
          betTotal: 0,
          lastAction: '',
        };
        addSystemChat(room, `${client.name} 入座 ${idx + 1} 号位`);
        broadcastState(room, { event: 'player_joined' });
        return;
      }
    }

    addSystemChat(room, `${client.name} 进入围观席`);
    broadcastState(room);
  }

  function detachClient(client, { voluntary = false } = {}) {
    const code = client.roomCode;
    if (!code) return;
    const room = zjhRooms.get(code);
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

    const seatIdx = getSeatByToken(room, client.token);
    if (seatIdx >= 0) {
      const s = room.seats[seatIdx];
      if (voluntary) {
        room.clients.delete(client.token);
        if (room.phase === 'waiting') {
          room.seats[seatIdx] = null;
          if (room.hostToken === client.token) {
            const nh = room.seats.find((x) => x && !x.isBot);
            if (nh) room.hostToken = nh.token;
          }
          addSystemChat(room, `${client.name} 离开了牌桌`);
        } else {
          replaceWithBot(room, seatIdx, `${client.name} 离桌，已由 AI 接管`);
        }
      } else {
        s.connected = false;
        if (s.graceHandle) clearTimeout(s.graceHandle);
        s.graceHandle = setTimeout(() => {
          const cur = room.seats[seatIdx];
          if (cur && !cur.isBot && cur.token === client.token && !cur.connected) {
            room.clients.delete(client.token);
            if (room.phase === 'playing') {
              replaceWithBot(room, seatIdx, `${s.name} 掉线超时，已由 AI 接管`);
              broadcastState(room);
            }
          }
        }, DISCONNECT_BOT_MS);
      }
    } else {
      room.clients.delete(client.token);
    }

    updateEmptySince(room);
    if (!hasConnectedHuman(room)) clearTimers(room);
    broadcastState(room);
  }

  function handleMessage(client, msg) {
    if (msg.type === 'zjh_create_room') {
      if (zjhRooms.size >= MAX_ZJH_ROOMS) {
        replyDirect(client, { type: 'zjh_error', message: '当前房间已满，请稍后再试' });
        return true;
      }
      if (client.roomCode) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '赌侠';
      const room = createRoom({
        hostClient: client,
        ante: msg.ante,
        maxRounds: msg.maxRounds,
        minCompareRound: msg.minCompareRound,
        special235: msg.special235 !== false,
        a23High: Boolean(msg.a23High),
        solo: Boolean(msg.solo),
      });
      replyDirect(client, {
        type: 'zjh_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'zjh_join_room') {
      const code = normalizeRoomCode(msg.code);
      const room = zjhRooms.get(code);
      if (!room) {
        replyDirect(client, { type: 'zjh_error', code: 'ROOM_NOT_FOUND', message: '房间不存在或已解散' });
        return true;
      }
      if (client.roomCode && client.roomCode !== code) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '牌友';
      attachHuman(room, client);
      replyDirect(client, {
        type: 'zjh_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'zjh_leave_room') {
      detachClient(client, { voluntary: true });
      replyDirect(client, { type: 'zjh_left' });
      return true;
    }

    const room = client.roomCode ? zjhRooms.get(client.roomCode) : null;
    if (!room) {
      replyDirect(client, { type: 'zjh_error', message: '您当前不在任何拼三张房间中' });
      return true;
    }

    const mySeatIdx = getSeatByToken(room, client.token);

    if (msg.type === 'zjh_fill_bots') {
      if (room.phase !== 'waiting' && room.phase !== 'finished') return true;
      if (room.hostToken !== client.token) {
        replyDirect(client, { type: 'zjh_error', message: '仅房主可一键 AI 补位开局' });
        return true;
      }
      fillBots(room, 4, true);
      startHand(room);
      return true;
    }

    if (msg.type === 'zjh_start_hand') {
      if (room.phase !== 'waiting' && room.phase !== 'finished') return true;
      if (mySeatIdx < 0) return true;
      if (getSeatedList(room).length < 2) {
        replyDirect(client, { type: 'zjh_error', message: '至少需要 2 名玩家，或点击 AI 补位开局' });
        return true;
      }
      startHand(room);
      return true;
    }

    if (msg.type === 'zjh_take_bot_seat') {
      if (mySeatIdx >= 0) return true;
      const botIdx = room.seats.findIndex((s) => s && s.isBot);
      if (botIdx === -1) {
        replyDirect(client, { type: 'zjh_error', message: '当前无 AI 座位可接管' });
        return true;
      }
      const old = room.seats[botIdx];
      room.seats[botIdx] = {
        ...old,
        isBot: false,
        token: client.token,
        name: client.name,
        connected: true,
        graceHandle: null,
      };
      addSystemChat(room, `${client.name} 接管了 AI「${old.name}」的座位`);
      broadcastState(room);
      return true;
    }

    if (msg.type === 'zjh_topup') {
      if (mySeatIdx < 0) return true;
      const s = room.seats[mySeatIdx];
      if (s.chips >= 500) {
        replyDirect(client, { type: 'zjh_error', message: '当前积分充足，低于 500 可免费补充' });
        return true;
      }
      s.chips += STARTING_CHIPS;
      addSystemChat(room, `${s.name} 免费补充了 ${STARTING_CHIPS} 体验分`);
      broadcastState(room);
      return true;
    }

    // 自己随时可以看牌（不一定等轮到自己？标准允许轮到自己或随时看牌，此处允许自己在局中任意时刻点击看牌）
    if (msg.type === 'zjh_look') {
      if (room.phase !== 'playing' || mySeatIdx < 0) return true;
      const seat = room.seats[mySeatIdx];
      if (seat?.status === 'active' && !seat.seen) {
        executeLook(room, mySeatIdx);
        if (room.currentSeat === mySeatIdx) {
          // 自己回合看牌不影响继续操作
        }
      }
      return true;
    }

    if (msg.type === 'zjh_call') {
      if (room.phase !== 'playing' || mySeatIdx !== room.currentSeat) return true;
      executeCall(room, mySeatIdx);
      return true;
    }

    if (msg.type === 'zjh_raise') {
      if (room.phase !== 'playing' || mySeatIdx !== room.currentSeat) return true;
      const ok = executeRaise(room, mySeatIdx, Number(msg.stake));
      if (!ok) replyDirect(client, { type: 'zjh_error', message: '加注额无效或积分不足' });
      return true;
    }

    if (msg.type === 'zjh_fold') {
      if (room.phase !== 'playing' || mySeatIdx !== room.currentSeat) return true;
      executeFold(room, mySeatIdx);
      return true;
    }

    if (msg.type === 'zjh_compare') {
      if (room.phase !== 'playing' || mySeatIdx !== room.currentSeat) return true;
      const targetIdx = Number(msg.targetSeat);
      const ok = executeCompare(room, mySeatIdx, targetIdx);
      if (!ok) replyDirect(client, { type: 'zjh_error', message: '当前暂不可发起比牌' });
      return true;
    }

    if (msg.type === 'zjh_chat') {
      const now = Date.now();
      if (now - client.lastChatAt < 380) return true;
      const text = sanitizeText(msg.text, 100);
      if (!text) return true;
      client.lastChatAt = now;
      const entry = {
        id: createId('msg'),
        type: 'chat',
        sender: client.name,
        text,
        ts: now,
      };
      room.chat.push(entry);
      if (room.chat.length > 80) room.chat.shift();
      broadcastEvent(room, { type: 'zjh_chat_message', message: entry });
      return true;
    }

    return false;
  }

  function getRoomSummary(code) {
    const room = zjhRooms.get(code);
    if (!room) return null;
    const seated = getSeatedList(room);
    const humans = seated.filter((s) => !s.isBot).length;
    const bots = seated.filter((s) => s.isBot).length;
    return {
      exists: true,
      code: room.code,
      gameType: 'zjh',
      phase: room.phase,
      rules: room.rules,
      seatedCount: seated.length,
      humanCount: humans,
      botCount: bots,
      isFull: humans >= MAX_SEATS,
    };
  }

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of zjhRooms.entries()) {
      const emptyExpired = room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS;
      const idleExpired = now - room.updatedAt > IDLE_ROOM_TTL_MS;
      if (emptyExpired || idleExpired) {
        clearTimers(room);
        for (const s of room.seats) {
          if (s && s.graceHandle) clearTimeout(s.graceHandle);
        }
        zjhRooms.delete(code);
      }
    }
  }

  return {
    rooms: zjhRooms,
    handleMessage,
    detachClient,
    getRoomSummary,
    getOnlineStats: () => {
      let players = 0;
      for (const room of zjhRooms.values()) {
        players += room.seats.filter((s) => s && !s.isBot && s.connected).length;
      }
      return { rooms: zjhRooms.size, players };
    },
    pushSseReconnect: (room, client) => {
      room.clients.set(client.token, client);
      const seatIdx = getSeatByToken(room, client.token);
      let reconnected = false;
      if (seatIdx >= 0 && room.seats[seatIdx]) {
        reconnected = !room.seats[seatIdx].connected;
        if (room.seats[seatIdx].graceHandle) {
          clearTimeout(room.seats[seatIdx].graceHandle);
          room.seats[seatIdx].graceHandle = null;
        }
        room.seats[seatIdx].connected = true;
      }
      if (reconnected) {
        addSystemChat(room, `${room.seats[seatIdx].name} 已重返牌桌`);
        broadcastState(room);
      } else {
        sendToClient(client, { type: 'zjh_state', state: serializeForClient(room, client.token) });
      }
      if (room.phase === 'playing') scheduleBotTurnIfNeeded(room);
    },
    cleanupExpired,
  };
}
