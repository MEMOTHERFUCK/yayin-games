import crypto from 'node:crypto';
import {
  HAND_TYPES,
  createDeck,
  shuffle,
  sortCardsDesc,
  matchPlay,
  formatHandLabel,
  chooseDdzBid,
  chooseDdzPlay,
} from '../public/js/ddz-engine.js';

const MAX_DDZ_ROOMS = 500;
const SEAT_COUNT = 3;
const STARTING_SCORE = 1000;
const VALID_ANTES = new Set([10, 20, 50]);
const VALID_MAX_MULTIS = new Set([0, 64, 128]);
const DISCONNECT_BOT_MS = 25_000;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;

const BOT_NAMES = ['翠竹居士', '青松客', '清风童子', '云帆子', '踏雪人', '听松客'];

function createId(prefix = 'ddz') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function createDdzManager({
  roomsMap,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
}) {
  const ddzRooms = roomsMap;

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
    for (let i = 0; i < SEAT_COUNT; i += 1) {
      const s = room.seats[i];
      if (s && !s.isBot && s.token === token) return i;
    }
    return -1;
  }

  function getSeatedCount(room) {
    return room.seats.filter(Boolean).length;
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
    const name = BOT_NAMES.find((n) => !used.has(n)) || `牌灵${Math.floor(Math.random() * 90 + 10)}`;
    return {
      seatIdx,
      isBot: true,
      token: `dbot_${createId('s')}`,
      name,
      connected: true,
      graceHandle: null,
      score: STARTING_SCORE,
      cards: [],
      lastAction: '',
      lastPlayed: null, // { type: 'play'|'pass'|'bid', cards, analysis, text }
    };
  }

  function fillBots(room, announce = true) {
    let added = 0;
    for (let i = 0; i < SEAT_COUNT; i += 1) {
      if (!room.seats[i]) {
        room.seats[i] = makeBotSeat(room, i);
        added += 1;
      }
    }
    if (added > 0 && announce) {
      addSystemChat(room, `已安排 ${added} 位 AI 牌友补位入桌`);
    }
    return added;
  }

  function computeMultiplier(room, springActive = false) {
    const base = Math.max(1, room.baseBid || room.highestBid || 1);
    let multi = base * Math.pow(2, room.bombCount + (springActive ? 1 : 0));
    if (room.rules.maxMulti > 0) multi = Math.min(multi, room.rules.maxMulti);
    return multi;
  }

  function createRoom({ hostClient, ante, maxMulti, solo }) {
    const code = generateRoomCode();
    const now = Date.now();
    const safeAnte = VALID_ANTES.has(Number(ante)) ? Number(ante) : 10;
    const safeMaxMulti = VALID_MAX_MULTIS.has(Number(maxMulti)) ? Number(maxMulti) : 0;

    const room = {
      code,
      gameType: 'doudizhu',
      createdAt: now,
      updatedAt: now,
      hostToken: hostClient.token,
      rules: {
        ante: safeAnte,
        maxMulti: safeMaxMulti,
      },
      phase: 'waiting', // 'waiting' | 'bidding' | 'playing' | 'finished'
      handNumber: 0,
      nextStarterIdx: 0,
      firstBidderIdx: 0,
      currentSeat: -1,
      landlordIdx: -1,
      landlordCards: [],
      highestBid: 0,
      highestBidder: -1,
      bidsCount: 0,
      redealCount: 0,
      baseBid: 1,
      bombCount: 0,
      multiplier: 1,
      lastPlay: null, // { seatIdx, cards, analysis }
      passStreak: 0,
      playCounts: [0, 0, 0],
      seats: [null, null, null],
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
      score: STARTING_SCORE,
      cards: [],
      lastAction: '',
      lastPlayed: null,
    };
    hostClient.roomCode = code;
    ddzRooms.set(code, room);

    if (solo) {
      fillBots(room, false);
      addSystemChat(room, `${hostClient.name} 开启单人斗地主，已由 2 位 AI 补位`);
      startHand(room, false);
    } else {
      addSystemChat(room, `${hostClient.name} 创建了斗地主房 #${code}（底分 ${safeAnte}），邀友或点 AI 补位开局`);
    }
    return room;
  }

  function serializeForClient(room, token) {
    const mySeatIdx = getSeatByToken(room, token);
    const isFinished = room.phase === 'finished';
    const revealBottom = room.phase === 'playing' || isFinished;

    const seats = room.seats.map((s, idx) => {
      if (!s) return null;
      const isMe = !s.isBot && s.token === token;
      const canSee = isMe || isFinished;
      const role = room.landlordIdx < 0 ? null : (room.landlordIdx === idx ? 'landlord' : 'farmer');
      return {
        seatIdx: idx,
        isBot: s.isBot,
        name: s.name,
        connected: s.connected,
        isHost: !s.isBot && s.token === room.hostToken,
        isMe,
        role,
        score: s.score,
        cardCount: s.cards.length,
        cards: canSee ? s.cards : null,
        lastAction: s.lastAction,
        lastPlayed: s.lastPlayed,
      };
    });

    const isMyTurn =
      (room.phase === 'bidding' || room.phase === 'playing') &&
      mySeatIdx >= 0 &&
      room.currentSeat === mySeatIdx;

    const canPass =
      room.phase === 'playing' &&
      isMyTurn &&
      room.lastPlay !== null &&
      room.lastPlay.seatIdx !== mySeatIdx;

    return {
      code: room.code,
      gameType: 'doudizhu',
      rules: room.rules,
      phase: room.phase,
      handNumber: room.handNumber,
      currentSeat: room.currentSeat,
      landlordIdx: room.landlordIdx,
      landlordCards: revealBottom ? room.landlordCards : null,
      landlordCardCount: room.landlordCards.length,
      highestBid: room.highestBid,
      baseBid: room.baseBid,
      bombCount: room.bombCount,
      multiplier: room.multiplier,
      lastPlay: room.lastPlay,
      seats,
      mySeatIdx,
      myRole: mySeatIdx >= 0 ? 'player' : 'spectator',
      isHost: room.hostToken === token,
      hasBotSeat: room.seats.some((s) => s && s.isBot),
      isMyTurn,
      canPass,
      result: room.result,
      chat: room.chat.slice(-50),
    };
  }

  function broadcastState(room, meta = null) {
    for (const [token, client] of room.clients.entries()) {
      if (isClientConnected(client)) {
        const payload = { type: 'ddz_state', state: serializeForClient(room, token) };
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

  function dealCards(room) {
    const deck = shuffle(createDeck());
    for (let i = 0; i < SEAT_COUNT; i += 1) {
      const s = room.seats[i];
      s.cards = sortCardsDesc(deck.slice(i * 17, (i + 1) * 17));
      s.lastAction = '';
      s.lastPlayed = null;
    }
    room.landlordCards = deck.slice(51, 54);
    room.phase = 'bidding';
    room.landlordIdx = -1;
    room.highestBid = 0;
    room.highestBidder = -1;
    room.bidsCount = 0;
    room.baseBid = 1;
    room.bombCount = 0;
    room.multiplier = 1;
    room.lastPlay = null;
    room.passStreak = 0;
    room.playCounts = [0, 0, 0];
    room.result = null;
    room.currentSeat = room.firstBidderIdx;
  }

  function startHand(room, incrementRedeal = false) {
    clearTimers(room);
    room.actionSeq += 1;
    if (getSeatedCount(room) < SEAT_COUNT) return false;

    if (!incrementRedeal) {
      room.handNumber += 1;
      room.redealCount = 0;
      room.firstBidderIdx = room.nextStarterIdx % SEAT_COUNT;
      room.nextStarterIdx = (room.nextStarterIdx + 1) % SEAT_COUNT;
    }

    dealCards(room);
    room.updatedAt = Date.now();
    const firstName = room.seats[room.currentSeat]?.name || '';
    addSystemChat(
      room,
      incrementRedeal
        ? `无人叫分，重新发牌！由「${firstName}」先叫`
        : `第 ${room.handNumber} 局发牌 · 由「${firstName}」开始叫分`
    );
    broadcastState(room, { event: 'hand_start', handNumber: room.handNumber });
    scheduleBotTurnIfNeeded(room);
    return true;
  }

  function crownLandlord(room, seatIdx, bid) {
    clearTimers(room);
    room.actionSeq += 1;
    room.landlordIdx = seatIdx;
    room.baseBid = Math.max(1, bid);
    room.multiplier = room.baseBid;
    room.phase = 'playing';
    room.currentSeat = seatIdx;
    room.lastPlay = null;
    room.passStreak = 0;
    room.playCounts = [0, 0, 0];

    const landlord = room.seats[seatIdx];
    landlord.cards = sortCardsDesc([...landlord.cards, ...room.landlordCards]);
    for (const s of room.seats) {
      s.lastAction = s.seatIdx === seatIdx ? `地主 (${room.baseBid}分)` : '农民';
      s.lastPlayed = null;
    }
    room.updatedAt = Date.now();
    addSystemChat(room, `「${landlord.name}」以 ${room.baseBid} 分成为地主，收下三张底牌率先出牌`);
    broadcastState(room, { event: 'landlord_crowned', seatIdx, bid: room.baseBid });
    broadcastEvent(room, { type: 'ddz_fx', fx: 'bid', seatIdx });
    scheduleBotTurnIfNeeded(room);
  }

  function executeBid(room, seatIdx, rawBid) {
    if (room.phase !== 'bidding' || room.currentSeat !== seatIdx) return false;
    const bid = Number(rawBid);
    if (!Number.isInteger(bid) || bid < 0 || bid > 3) return false;
    if (bid > 0 && bid <= room.highestBid) return false;

    clearTimers(room);
    room.actionSeq += 1;
    const s = room.seats[seatIdx];
    if (bid === 0) {
      s.lastAction = '不叫';
      s.lastPlayed = { type: 'bid', cards: [], analysis: null, text: '不叫' };
      addSystemChat(room, `${s.name}：不叫`);
    } else {
      room.highestBid = bid;
      room.highestBidder = seatIdx;
      room.multiplier = bid;
      s.lastAction = `叫 ${bid} 分`;
      s.lastPlayed = { type: 'bid', cards: [], analysis: null, text: `${bid} 分` };
      addSystemChat(room, `${s.name}：叫 ${bid} 分`);
      broadcastEvent(room, { type: 'ddz_fx', fx: 'bid', seatIdx });
    }

    room.bidsCount += 1;
    if (bid === 3) {
      crownLandlord(room, seatIdx, 3);
      return true;
    }

    if (room.bidsCount >= SEAT_COUNT) {
      if (room.highestBidder >= 0) {
        crownLandlord(room, room.highestBidder, room.highestBid);
      } else if (room.redealCount < 2) {
        room.redealCount += 1;
        startHand(room, true);
      } else {
        addSystemChat(room, `连续流局，默认由「${room.seats[room.firstBidderIdx].name}」以 1 分坐庄`);
        crownLandlord(room, room.firstBidderIdx, 1);
      }
      return true;
    }

    room.currentSeat = (seatIdx + 1) % SEAT_COUNT;
    room.updatedAt = Date.now();
    broadcastState(room);
    scheduleBotTurnIfNeeded(room);
    return true;
  }

  function finishHand(room, winnerSeatIdx) {
    clearTimers(room);
    room.actionSeq += 1;
    room.phase = 'finished';
    room.currentSeat = -1;

    const landlordWon = winnerSeatIdx === room.landlordIdx;
    let springType = null;
    if (landlordWon) {
      const farmersSilent = [0, 1, 2]
        .filter((i) => i !== room.landlordIdx)
        .every((i) => room.playCounts[i] === 0);
      if (farmersSilent) springType = 'spring';
    } else if (room.playCounts[room.landlordIdx] <= 1) {
      springType = 'anti_spring';
    }

    const finalMulti = computeMultiplier(room, Boolean(springType));
    room.multiplier = finalMulti;
    const unit = room.rules.ante * finalMulti;

    const deltas = [0, 0, 0];
    for (let i = 0; i < SEAT_COUNT; i += 1) {
      if (i === room.landlordIdx) deltas[i] = landlordWon ? unit * 2 : -unit * 2;
      else deltas[i] = landlordWon ? -unit : unit;
      room.seats[i].score += deltas[i];
    }

    room.result = {
      winnerSeatIdx,
      winnerName: room.seats[winnerSeatIdx]?.name || '',
      landlordWon,
      springType, // null | 'spring' | 'anti_spring'
      baseBid: room.baseBid,
      bombCount: room.bombCount,
      multiplier: finalMulti,
      unit,
      deltas,
    };

    const springLabel = springType === 'spring' ? ' · 春天×2' : springType === 'anti_spring' ? ' · 反春×2' : '';
    addSystemChat(
      room,
      `${landlordWon ? '地主胜' : '农民胜'}！叫${room.baseBid}分` +
      (room.bombCount > 0 ? ` · 炸弹×${Math.pow(2, room.bombCount)}` : '') +
      `${springLabel} = ${finalMulti} 倍（每份 ${unit} 分）`
    );
    broadcastState(room, { event: 'hand_end', landlordWon, winnerSeatIdx });
    broadcastEvent(room, { type: 'ddz_fx', fx: 'win', landlordWon, winnerSeatIdx });
  }

  function executePlay(room, seatIdx, cardIds) {
    if (room.phase !== 'playing' || room.currentSeat !== seatIdx) return { ok: false, message: '尚未轮到您出牌' };
    if (!Array.isArray(cardIds) || cardIds.length === 0) return { ok: false, message: '请先选择要出的牌' };

    const s = room.seats[seatIdx];
    const uniqIds = Array.from(new Set(cardIds.map(String)));
    if (uniqIds.length !== cardIds.length) return { ok: false, message: '选牌存在重复' };

    const cardMap = new Map(s.cards.map((c) => [c.id, c]));
    const selected = [];
    for (const id of uniqIds) {
      const card = cardMap.get(id);
      if (!card) return { ok: false, message: '手牌中不存在所选纸牌' };
      selected.push(card);
    }

    const prevPlay = room.lastPlay && room.lastPlay.seatIdx !== seatIdx ? room.lastPlay.analysis : null;
    const analysis = matchPlay(selected, prevPlay);
    if (!analysis) {
      return {
        ok: false,
        message: prevPlay ? '所选牌型无法压制上家' : '所选组合不是合法牌型',
      };
    }

    clearTimers(room);
    room.actionSeq += 1;

    const removeSet = new Set(uniqIds);
    s.cards = s.cards.filter((c) => !removeSet.has(c.id));
    const ordered = sortCardsDesc(selected);
    const label = formatHandLabel(analysis);
    s.lastAction = label;
    s.lastPlayed = { type: 'play', cards: ordered, analysis, text: label };

    room.lastPlay = { seatIdx, cards: ordered, analysis };
    room.passStreak = 0;
    room.playCounts[seatIdx] += 1;

    if (analysis.type === HAND_TYPES.BOMB || analysis.type === HAND_TYPES.ROCKET) {
      room.bombCount += 1;
      room.multiplier = computeMultiplier(room, false);
      addSystemChat(room, `${s.name} 打出【${label}】！当前倍数 ×${room.multiplier}`);
      broadcastEvent(room, { type: 'ddz_fx', fx: analysis.type, seatIdx, label });
    } else {
      broadcastEvent(room, { type: 'ddz_fx', fx: 'play', seatIdx });
    }

    if (s.cards.length === 0) {
      finishHand(room, seatIdx);
      return { ok: true };
    }

    if (s.cards.length <= 2) {
      addSystemChat(room, `${s.name} 仅剩 ${s.cards.length} 张牌！`);
      broadcastEvent(room, { type: 'ddz_fx', fx: 'alert', seatIdx, count: s.cards.length });
    }

    room.currentSeat = (seatIdx + 1) % SEAT_COUNT;
    room.updatedAt = Date.now();
    broadcastState(room);
    scheduleBotTurnIfNeeded(room);
    return { ok: true };
  }

  function executePass(room, seatIdx) {
    if (room.phase !== 'playing' || room.currentSeat !== seatIdx) return false;
    if (!room.lastPlay || room.lastPlay.seatIdx === seatIdx) return false;

    clearTimers(room);
    room.actionSeq += 1;
    const s = room.seats[seatIdx];
    s.lastAction = '不出';
    s.lastPlayed = { type: 'pass', cards: [], analysis: null, text: '不出' };
    room.passStreak += 1;
    broadcastEvent(room, { type: 'ddz_fx', fx: 'pass', seatIdx });

    const nextSeat = (seatIdx + 1) % SEAT_COUNT;
    if (room.passStreak >= 2) {
      room.lastPlay = null;
      room.passStreak = 0;
      for (const seat of room.seats) {
        if (seat && seat.seatIdx !== seatIdx) seat.lastPlayed = null;
      }
    }
    room.currentSeat = nextSeat;
    room.updatedAt = Date.now();
    broadcastState(room);
    scheduleBotTurnIfNeeded(room);
    return true;
  }

  function scheduleBotTurnIfNeeded(room) {
    if ((room.phase !== 'bidding' && room.phase !== 'playing') || !hasConnectedHuman(room)) return;
    const seat = room.seats[room.currentSeat];
    if (!seat || !seat.isBot) return;

    const seq = room.actionSeq;
    const seatIdx = room.currentSeat;
    const delay = room.phase === 'bidding' ? 750 + Math.floor(Math.random() * 350) : 850 + Math.floor(Math.random() * 480);

    room.botTimer = setTimeout(() => {
      if (room.actionSeq !== seq || room.currentSeat !== seatIdx) return;
      if (room.phase === 'bidding') {
        const bid = chooseDdzBid({ hand: seat.cards, highestBid: room.highestBid });
        executeBid(room, seatIdx, bid);
      } else if (room.phase === 'playing') {
        const decision = chooseDdzPlay({
          hand: seat.cards,
          seatIdx,
          landlordIdx: room.landlordIdx,
          lastPlay: room.lastPlay,
          seatCardCounts: room.seats.map((x) => (x ? x.cards.length : 0)),
        });
        if (decision.action === 'play' && decision.cards?.length) {
          executePlay(room, seatIdx, decision.cards.map((c) => c.id));
        } else {
          executePass(room, seatIdx);
        }
      }
    }, delay);
  }

  function replaceWithBot(room, seatIdx, reason) {
    const prev = room.seats[seatIdx];
    if (!prev || prev.isBot) return;
    if (prev.graceHandle) {
      clearTimeout(prev.graceHandle);
      prev.graceHandle = null;
    }
    const bot = makeBotSeat(room, seatIdx);
    bot.score = prev.score;
    bot.cards = prev.cards;
    bot.lastAction = prev.lastAction;
    bot.lastPlayed = prev.lastPlayed;
    room.seats[seatIdx] = bot;

    if (room.hostToken === prev.token) {
      const nextH = room.seats.find((s) => s && !s.isBot);
      if (nextH) room.hostToken = nextH.token;
    }
    if (reason) addSystemChat(room, reason);
    if ((room.phase === 'bidding' || room.phase === 'playing') && room.currentSeat === seatIdx) {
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
      scheduleBotTurnIfNeeded(room);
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
          score: STARTING_SCORE,
          cards: [],
          lastAction: '',
          lastPlayed: null,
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
    const room = ddzRooms.get(code);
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
            if (room.phase === 'bidding' || room.phase === 'playing') {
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
    if (msg.type === 'ddz_create_room') {
      if (ddzRooms.size >= MAX_DDZ_ROOMS) {
        replyDirect(client, { type: 'ddz_error', message: '当前房间已满，请稍后再试' });
        return true;
      }
      if (client.roomCode) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '牌友';
      const room = createRoom({
        hostClient: client,
        ante: msg.ante,
        maxMulti: msg.maxMulti,
        solo: Boolean(msg.solo),
      });
      replyDirect(client, {
        type: 'ddz_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'ddz_join_room') {
      const code = normalizeRoomCode(msg.code);
      const room = ddzRooms.get(code);
      if (!room) {
        replyDirect(client, { type: 'ddz_error', code: 'ROOM_NOT_FOUND', message: '房间不存在或已解散' });
        return true;
      }
      if (client.roomCode && client.roomCode !== code) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '牌友';
      attachHuman(room, client);
      replyDirect(client, {
        type: 'ddz_joined',
        playerToken: client.token,
        state: serializeForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'ddz_leave_room') {
      detachClient(client, { voluntary: true });
      replyDirect(client, { type: 'ddz_left' });
      return true;
    }

    const room = client.roomCode ? ddzRooms.get(client.roomCode) : null;
    if (!room) {
      replyDirect(client, { type: 'ddz_error', message: '您当前不在任何斗地主房间中' });
      return true;
    }

    const mySeatIdx = getSeatByToken(room, client.token);

    if (msg.type === 'ddz_fill_bots') {
      if (room.phase !== 'waiting' && room.phase !== 'finished') return true;
      if (room.hostToken !== client.token) {
        replyDirect(client, { type: 'ddz_error', message: '仅房主可一键 AI 补位开局' });
        return true;
      }
      fillBots(room, true);
      startHand(room, false);
      return true;
    }

    if (msg.type === 'ddz_start_hand') {
      if (room.phase !== 'waiting' && room.phase !== 'finished') return true;
      if (mySeatIdx < 0) return true;
      if (getSeatedCount(room) < SEAT_COUNT) {
        replyDirect(client, { type: 'ddz_error', message: '需要凑齐 3 名玩家，或点击 AI 补位开局' });
        return true;
      }
      startHand(room, false);
      return true;
    }

    if (msg.type === 'ddz_take_bot_seat') {
      if (mySeatIdx >= 0) return true;
      const botIdx = room.seats.findIndex((s) => s && s.isBot);
      if (botIdx === -1) {
        replyDirect(client, { type: 'ddz_error', message: '当前无 AI 座位可接管' });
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

    if (msg.type === 'ddz_topup') {
      if (mySeatIdx < 0) return true;
      const s = room.seats[mySeatIdx];
      if (s.score >= 200) {
        replyDirect(client, { type: 'ddz_error', message: '当前欢乐分充足，低于 200 可免费补充' });
        return true;
      }
      s.score += STARTING_SCORE;
      addSystemChat(room, `${s.name} 免费补充了 ${STARTING_SCORE} 欢乐分`);
      broadcastState(room);
      return true;
    }

    if (msg.type === 'ddz_bid') {
      if (mySeatIdx < 0) return true;
      const ok = executeBid(room, mySeatIdx, msg.bid);
      if (!ok) replyDirect(client, { type: 'ddz_error', message: '当前无法叫此分数' });
      return true;
    }

    if (msg.type === 'ddz_play') {
      if (mySeatIdx < 0) return true;
      const res = executePlay(room, mySeatIdx, msg.cardIds);
      if (!res.ok) replyDirect(client, { type: 'ddz_error', message: res.message || '出牌无效' });
      return true;
    }

    if (msg.type === 'ddz_pass') {
      if (mySeatIdx < 0) return true;
      const ok = executePass(room, mySeatIdx);
      if (!ok) replyDirect(client, { type: 'ddz_error', message: '轮到您先出牌时不可不出' });
      return true;
    }

    if (msg.type === 'ddz_chat') {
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
      broadcastEvent(room, { type: 'ddz_chat_message', message: entry });
      return true;
    }

    return false;
  }

  function getRoomSummary(code) {
    const room = ddzRooms.get(code);
    if (!room) return null;
    const seated = room.seats.filter(Boolean);
    const humans = seated.filter((s) => !s.isBot).length;
    const bots = seated.filter((s) => s.isBot).length;
    return {
      exists: true,
      code: room.code,
      gameType: 'doudizhu',
      phase: room.phase,
      rules: room.rules,
      seatedCount: seated.length,
      humanCount: humans,
      botCount: bots,
      isFull: humans >= SEAT_COUNT,
    };
  }

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of ddzRooms.entries()) {
      const emptyExpired = room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS;
      const idleExpired = now - room.updatedAt > IDLE_ROOM_TTL_MS;
      if (emptyExpired || idleExpired) {
        clearTimers(room);
        for (const s of room.seats) {
          if (s && s.graceHandle) clearTimeout(s.graceHandle);
        }
        ddzRooms.delete(code);
      }
    }
  }

  return {
    rooms: ddzRooms,
    handleMessage,
    detachClient,
    getRoomSummary,
    getOnlineStats: () => {
      let players = 0;
      for (const room of ddzRooms.values()) {
        players += room.seats.filter((s) => s && !s.isBot && s.connected).length;
      }
      return { rooms: ddzRooms.size, players };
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
        sendToClient(client, { type: 'ddz_state', state: serializeForClient(room, client.token) });
      }
      scheduleBotTurnIfNeeded(room);
    },
    cleanupExpired,
  };
}
