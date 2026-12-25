import crypto from 'node:crypto';
import {
  WIND_LABELS,
  createDeck,
  shuffle,
  sortTiles,
  formatTileName,
  canWin,
  getWinningWaits,
  scoreWinningHand,
  canPeng,
  canMingGang,
  getSelfGangOptions,
  chooseAiDiscard,
  chooseAiClaim,
  chooseAiSelfGang,
} from '../public/js/mahjong-engine.js';

const BOT_NAMES = ['墨竹·AI', '松风·AI', '云岫·AI', '白露·AI', '听涛·AI', '竹溪·AI'];
const MAX_HEX_ROOMS = 500;
const MAX_CHAT_HISTORY = 80;
const DISCONNECT_BOT_TAKEOVER_MS = 25_000;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;

const HEX_CITIES = [
  { id: 'laizi', name: '癞子牌', description: '本局随机一张数牌作为癞子，可以补成特殊牌型。' },
  { id: 'flowers', name: '风牌补花', description: '起手风牌自动补花。后续获得的风牌可在出牌时选择补花或打出，补花从牌墙尾摸 1 张，每张花牌 +1 番。' },
  { id: 'self_draw', name: '只许自摸', description: '本局只能自摸胡牌，保留碰和杠。' },
];
const HEX_POOLS = {
  active: [
    { id: 'single_swap', name: '单张换牌', description: '自己的出牌阶段，选 1 张暗手牌换成牌墙顶 1 张。每局 1 次。' },
    { id: 'trial_draw', name: '试摸', description: '自己的出牌阶段，将本回合摸到的牌放回牌墙底，再摸 1 张。每局 2 次。' },
    { id: 'three_peng_swap', name: '三碰换三', description: '累计碰满 3 次后，从牌墙尾摸 3 张，再放回 3 张。每局 1 次。' },
  ],
  passive: [
    { id: 'peng_queue', name: '碰后插队', description: '其他玩家碰牌后，你可以额外摸打一张，插队打出的牌只能胡。' },
    { id: 'kong_draw_opponent', name: '对家补杠', description: '你开杠后，从对家暗手抽 1 张，对家从牌墙尾补 1 张。' },
    { id: 'kong_choice', name: '杠后择牌', description: '每次开杠后，从牌墙尾两张中选择一张作为补牌。' },
  ],
  scoring: [
    { id: 'self_draw_fan', name: '自摸加番', description: '自摸胡牌时额外 +1 番。' },
    { id: 'seven_pairs_fan', name: '七对加番', description: '七对或豪华七对额外 +2 番。' },
    { id: 'all_triplets_fan', name: '碰碰胡加番', description: '碰碰胡额外 +1 番。' },
  ],
};

function createId(prefix = 'mj') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function createHexMahjongManager({
  roomsMap,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
}) {
  /** @type {Map<string, any>} */
  const hexRooms = roomsMap;

  function pickBotName(usedNames) {
    for (const name of BOT_NAMES) {
      if (!usedNames.has(name)) return name;
    }
    return `棋灵${Math.floor(Math.random() * 90 + 10)}·AI`;
  }

  function makeBotSeat(room, seatIdx) {
    const used = new Set(room.seats.filter(Boolean).map((s) => s.name));
    return {
      seatIdx,
      isBot: true,
      token: `bot_${createId('seat')}`,
      name: pickBotName(used),
      connected: true,
      disconnectedAt: null,
      graceHandle: null,
      score: 0,
      hand: [],
      melds: [],
      discards: [],
      lastDrawn: null,
      hexes: [],
      hexUsed: {},
      flowers: [],
    };
  }

  function addSystemChat(room, text) {
    const msg = { id: createId('msg'), type: 'system', text, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
    return msg;
  }

  function getSeatIndexByToken(room, token) {
    for (let i = 0; i < 4; i += 1) {
      if (room.seats[i] && !room.seats[i].isBot && room.seats[i].token === token) return i;
    }
    return -1;
  }

  function getHumanSeatedCount(room) {
    let n = 0;
    for (let i = 0; i < 4; i += 1) {
      if (room.seats[i] && !room.seats[i].isBot) n += 1;
    }
    return n;
  }

  function getOnlineHumanClients(room) {
    const out = [];
    for (const client of room.clients.values()) {
      if (isClientConnected(client)) out.push(client);
    }
    return out;
  }

  function getOnlineSpectators(room) {
    const out = [];
    for (const [token, client] of room.clients.entries()) {
      if (getSeatIndexByToken(room, token) === -1 && isClientConnected(client)) {
        out.push({ name: client.name });
      }
    }
    return out;
  }

  function hasAnyConnectedHuman(room) {
    return getOnlineHumanClients(room).length > 0;
  }

  function getAllVisibleTiles(room) {
    const list = [];
    for (const s of room.seats) {
      if (!s) continue;
      for (const d of s.discards) list.push(d.tile);
      for (const flower of s.flowers || []) list.push(flower);
      for (const m of s.melds) {
        if (m.type !== 'angang') {
          for (const t of m.tiles) list.push(t);
        }
      }
    }
    return list;
  }

  function clearBotTimers(room) {
    if (room.botTimerHandle) {
      clearTimeout(room.botTimerHandle);
      room.botTimerHandle = null;
    }
    if (room.claimBotTimers) {
      for (const h of room.claimBotTimers) clearTimeout(h);
      room.claimBotTimers = [];
    }
    if (room.hexSelectionTimer) {
      clearTimeout(room.hexSelectionTimer);
      room.hexSelectionTimer = null;
    }
    if (room.pengQueueTimer) {
      clearTimeout(room.pengQueueTimer);
      room.pengQueueTimer = null;
    }
  }

  function updateEmptySince(room) {
    room.emptySince = hasAnyConnectedHuman(room) ? null : Date.now();
  }

  function pickCity() {
    const city = HEX_CITIES[Math.floor(Math.random() * HEX_CITIES.length)];
    if (city.id !== 'laizi') return { ...city };
    const suit = ['m', 'p', 's'][Math.floor(Math.random() * 3)];
    const rank = Math.floor(Math.random() * 9) + 1;
    return { ...city, tile: `${rank}${suit}`, name: `${rank}${suit === 'm' ? '万' : suit === 'p' ? '筒' : '条'}癞子` };
  }

  function isWindTile(tile) {
    return /^[1-4]z$/.test(tile);
  }

  function settleFlowers(room, seatIdx) {
    if (room.hexCity?.id !== 'flowers') return [];
    const seat = room.seats[seatIdx];
    if (!seat) return [];
    const revealed = [];
    while (true) {
      const index = seat.hand.findIndex(isWindTile);
      if (index < 0) break;
      const flower = seat.hand.splice(index, 1)[0];
      seat.flowers.push(flower);
      revealed.push(flower);
      if (room.wall.length === 0) break;
      seat.hand.push(room.wall.pop());
    }
    seat.hand = sortTiles(seat.hand);
    return revealed;
  }

  function applyCityScoring(room, seat, scored) {
    if (room.hexCity?.id === 'flowers' && seat.flowers.length > 0) {
      scored.score += seat.flowers.length;
      scored.tags.push({ label: `花牌 ×${seat.flowers.length}`, bonus: seat.flowers.length });
    }
    return scored;
  }

  function replaceFlower(room, seatIdx, tile) {
    const seat = room.seats[seatIdx];
    if (room.hexCity?.id !== 'flowers' || room.phase !== 'playing' ||
        room.turnPhase !== 'discard' || room.currentSeat !== seatIdx ||
        !seat || seat.hand.length % 3 !== 2 || !isWindTile(tile) || room.wall.length === 0) return false;
    const index = seat.hand.lastIndexOf(tile);
    if (index < 0) return false;

    clearBotTimers(room);
    room.actionSeq += 1;
    seat.hand.splice(index, 1);
    seat.flowers.push(tile);
    const replacement = room.wall.pop();
    seat.hand = sortTiles(seat.hand);
    seat.hand.push(replacement);
    seat.lastDrawn = replacement;
    room.hexEffect = null;
    room.updatedAt = Date.now();
    broadcastState(room, { event: 'flower_replacement', seatIdx, flowers: [tile] });
    maybeScheduleCurrentBot(room);
    return true;
  }

  function findUnusedHex(seat, id) {
    return seat?.hexes.find((item) => item.id === id && !item.used) || null;
  }

  function resumeAfterPengQueue(room) {
    const queue = room.pengQueue;
    if (!queue) return;
    if (room.pengQueueTimer) {
      clearTimeout(room.pengQueueTimer);
      room.pengQueueTimer = null;
    }
    room.pengQueue = null;
    room.turnPhase = 'discard';
    room.currentSeat = queue.pengSeat;
    room.pendingAdvanceSeat = null;
    room.insertedDiscardOnly = false;
    broadcastState(room, { event: 'peng_queue_end' });
    maybeScheduleCurrentBot(room);
  }

  function beginPengQueue(room, pengSeat) {
    const eligible = [];
    for (let offset = 1; offset <= 3; offset += 1) {
      const seatIdx = (pengSeat - offset + 8) % 4;
      if (findUnusedHex(room.seats[seatIdx], 'peng_queue')) eligible.push(seatIdx);
    }
    if (eligible.length === 0) return false;
    room.pengQueue = {
      pengSeat,
      eligible,
      cursor: 0,
    };
    room.turnPhase = 'peng_queue';
    room.currentSeat = eligible[0];
    broadcastState(room, { event: 'peng_queue_pending', pengSeat, eligible });
    const first = room.seats[eligible[0]];
    if (first?.isBot) {
      room.pengQueueTimer = setTimeout(() => resolvePengQueue(room, eligible[0], 'accept'), 420);
    } else {
      room.pengQueueTimer = setTimeout(() => resolvePengQueue(room, eligible[0], 'pass'), 5_000);
    }
    return true;
  }

  function resolvePengQueue(room, seatIdx, action) {
    if (!room.pengQueue || room.turnPhase !== 'peng_queue' || room.currentSeat !== seatIdx) return;
    const seat = room.seats[seatIdx];
    const hex = findUnusedHex(seat, 'peng_queue');
    if (action === 'accept' && hex && room.wall.length > 0) {
      hex.used = true;
      const tile = room.wall.pop();
      seat.hand.push(tile);
      seat.hand = sortTiles(seat.hand);
      seat.lastDrawn = tile;
      room.currentSeat = seatIdx;
      room.turnPhase = 'discard';
      room.insertedDiscardOnly = true;
      room.actionSeq += 1;
      if (room.pengQueueTimer) clearTimeout(room.pengQueueTimer);
      room.pengQueueTimer = null;
      broadcastState(room, { event: 'peng_queue_start', seatIdx, sourceSeat: room.pengQueue.pengSeat });
      maybeScheduleCurrentBot(room);
      return;
    }
    room.pengQueue.cursor += 1;
    const nextSeat = room.pengQueue.eligible[room.pengQueue.cursor];
    if (nextSeat == null) {
      resumeAfterPengQueue(room);
      return;
    }
    room.currentSeat = nextSeat;
    const next = room.seats[nextSeat];
    if (room.pengQueueTimer) clearTimeout(room.pengQueueTimer);
    room.pengQueueTimer = setTimeout(() => resolvePengQueue(room, nextSeat, next?.isBot ? 'accept' : 'pass'), next?.isBot ? 420 : 5_000);
    broadcastState(room, { event: 'peng_queue_pending', pengSeat: room.pengQueue.pengSeat, eligible: room.pengQueue.eligible });
  }

  function tryOpponentKongDraw(room, seatIdx) {
    const seat = room.seats[seatIdx];
    const hex = findUnusedHex(seat, 'kong_draw_opponent');
    const opponentIdx = (seatIdx + 2) % 4;
    const opponent = room.seats[opponentIdx];
    if (!hex || !opponent || opponent.hand.length === 0 || room.wall.length === 0) return false;

    const stolenIndex = Math.floor(Math.random() * opponent.hand.length);
    const stolenTile = opponent.hand.splice(stolenIndex, 1)[0];
    const replacement = room.wall.pop();
    opponent.hand.push(replacement);
    opponent.hand = sortTiles(opponent.hand);
    seat.hand.push(stolenTile);
    seat.hand = sortTiles(seat.hand);
    seat.lastDrawn = stolenTile;
    hex.used = true;
    room.currentSeat = seatIdx;
    room.turnPhase = 'discard';
    room.pendingClaims = null;
    room.isKongDraw = true;
    room.updatedAt = Date.now();
    room.hexEffect = {
      effect: 'kong_draw_opponent',
      seatIdx,
      opponentSeat: opponentIdx,
      stolenTile,
      replacementTile: replacement,
    };
    broadcastState(room, {
      event: 'hex_effect',
      effect: 'kong_draw_opponent',
      seatIdx,
      opponentSeat: opponentIdx,
    });
    maybeScheduleCurrentBot(room);
    return true;
  }

  function makeHexSelection(room, stage) {
    const poolName = stage === 1 ? 'active' : stage === 3 ? 'passive' : 'scoring';
    const pool = HEX_POOLS[poolName];
    room.hexSelection = {
      stage,
      pool: poolName,
      deadline: Date.now() + 20_000,
      pending: [],
      candidates: {},
    };
    for (let seatIdx = 0; seatIdx < 4; seatIdx += 1) {
      const seat = room.seats[seatIdx];
      if (!seat) continue;
      const candidates = pool.slice().sort(() => Math.random() - 0.5).slice(0, 3);
      room.hexSelection.candidates[seatIdx] = candidates;
      if (seat.isBot) {
        seat.hexes.push({ ...candidates[0], stage, pool: poolName, used: false });
      } else {
        room.hexSelection.pending.push(seatIdx);
      }
    }
    room.hexSelectionTimer = setTimeout(() => {
      if (!room.hexSelection || room.hexSelection.stage !== stage) return;
      for (const seatIdx of room.hexSelection.pending.slice()) {
        const seat = room.seats[seatIdx];
        const candidates = room.hexSelection.candidates[seatIdx] || [];
        if (seat && candidates[0]) seat.hexes.push({ ...candidates[0], stage, pool: poolName, used: false });
      }
      room.hexSelection.pending = [];
      finishHexSelection(room);
    }, 20_000);
  }

  function finishHexSelection(room) {
    if (!room.hexSelection || room.hexSelection.pending.length > 0) return;
    if (room.hexSelectionTimer) {
      clearTimeout(room.hexSelectionTimer);
      room.hexSelectionTimer = null;
    }
    const stage = room.hexSelection.stage;
    room.hexSelection = null;
    room.pengQueue = null;
    room.insertedDiscardOnly = false;
    broadcastState(room, { event: 'hex_selected', stage });
    if (room.phase === 'playing') maybeScheduleCurrentBot(room);
  }

  function getHexState(room, token) {
    const mySeatIdx = getSeatIndexByToken(room, token);
    const selection = room.hexSelection;
    return {
      city: room.hexCity,
      turnCount: room.hexTurnCount,
      selection: selection && mySeatIdx >= 0
        ? {
            stage: selection.stage,
            pool: selection.pool,
            deadline: selection.deadline,
            candidates: selection.candidates[mySeatIdx] || [],
          }
        : null,
      augmentRound: room.seats.map((seat) => seat?.hexes || []),
    };
  }

  function createRoom({ hostClient, withHonors = true, allowDianpao = true, solo = false }) {
    const code = generateRoomCode();
    const now = Date.now();
    const room = {
      code,
      gameType: 'hex-mahjong',
      rules: {
        withHonors: Boolean(withHonors),
        allowDianpao: Boolean(allowDianpao),
        allowSevenPairs: true,
      },
      hostToken: hostClient.token,
      createdAt: now,
      updatedAt: now,
      phase: 'waiting', // 'waiting' | 'playing' | 'finished'
      turnPhase: 'discard', // 'discard' | 'claim' | 'rob_kong'
      roundNumber: 1,
      dealer: 0,
      dealerStreak: 0,
      currentSeat: 0,
      wall: [],
      seats: [null, null, null, null],
      lastDiscard: null, // { seatIdx, tile, id }
      pendingClaims: null, // { sourceSeat, tile, isRobKong, map: { [seatIdx]: { options, response } } }
      isKongDraw: false,
      result: null, // { type: 'hu' | 'draw', winners, loserSeat, tiles, fanSummary, scoreDeltas }
      roundHistory: [],
      clients: new Map(),
      chat: [],
      actionSeq: 0,
      botTimerHandle: null,
      claimBotTimers: [],
      emptySince: null,
      hexCity: null,
      hexTurnCount: 1,
      hexSelection: null,
      hexSelectionTimer: null,
      pengQueue: null,
      pengQueueTimer: null,
      insertedDiscardOnly: false,
      hexEffect: null,
    };

    room.seats[0] = {
      seatIdx: 0,
      isBot: false,
      token: hostClient.token,
      name: hostClient.name,
      connected: true,
      disconnectedAt: null,
      graceHandle: null,
      score: 0,
      hand: [],
      melds: [],
      discards: [],
      lastDrawn: null,
      hexes: [],
      hexUsed: {},
      flowers: [],
    };
    room.clients.set(hostClient.token, hostClient);
    hostClient.roomCode = code;
    hexRooms.set(code, room);

    if (solo) {
      fillEmptySeatsWithBots(room, false);
      addSystemChat(room, `${hostClient.name} 开启了海克斯麻将单人局，已由 AI 补齐三家`);
      startRound(room);
    } else {
      addSystemChat(room, `${hostClient.name} 创建了海克斯麻将房 #${code}，等待牌友入座或点击「AI 补位开局」`);
    }
    return room;
  }

  function fillEmptySeatsWithBots(room, announce = true) {
    let added = 0;
    for (let i = 0; i < 4; i += 1) {
      if (!room.seats[i]) {
        room.seats[i] = makeBotSeat(room, i);
        added += 1;
      }
    }
    if (added > 0 && announce) {
      addSystemChat(room, `已自动安排 ${added} 位 AI 机器人补位入座`);
    }
    return added;
  }

  function serializeRoomForClient(room, token) {
    const mySeatIdx = getSeatIndexByToken(room, token);
    const revealAll = room.phase === 'finished';

    const seats = room.seats.map((s, idx) => {
      if (!s) return null;
      const isMe = !s.isBot && s.token === token;
      const canSeeHand = isMe || revealAll;
      const isTenpaiAtFinish =
        revealAll && s.hand.length % 3 === 1
          ? getWinningWaitsFromList(s.hand, s.melds, room.rules).length > 0
          : false;
      return {
        seatIdx: idx,
        wind: WIND_LABELS[idx],
        isBot: s.isBot,
        name: s.name,
        connected: s.connected,
        isHost: !s.isBot && s.token === room.hostToken,
        isMe,
        isDealer: room.dealer === idx,
        score: s.score,
        handCount: s.hand.length,
        hand: canSeeHand ? s.hand : null,
        lastDrawn: canSeeHand ? s.lastDrawn : null,
        melds: s.melds,
        discards: s.discards,
        flowers: s.flowers,
        hexes: s.hexes,
        tenpaiAtFinish: isTenpaiAtFinish,
      };
    });

    let myActions = null;
    if (room.phase === 'playing' && mySeatIdx >= 0) {
      const me = room.seats[mySeatIdx];
      if (room.turnPhase === 'peng_queue' && room.currentSeat === mySeatIdx && findUnusedHex(me, 'peng_queue')) {
        myActions = { kind: 'peng_queue', timeoutMs: 5_000 };
      } else if (room.turnPhase === 'discard' && room.currentSeat === mySeatIdx && me) {
        const selfHu = canWin(me.hand, me.melds, room.rules);
        const selfGangs = room.wall.length > 0 ? getSelfGangOptions(me.hand, me.melds) : [];
        const flowers = room.hexCity?.id === 'flowers' && room.wall.length > 0
          ? [...new Set(me.hand.filter(isWindTile))]
          : [];
        myActions = { kind: 'self', canHu: selfHu, gangs: selfGangs, flowers };
      } else if (
        (room.turnPhase === 'claim' || room.turnPhase === 'rob_kong') &&
        room.pendingClaims &&
        room.pendingClaims.map[mySeatIdx] &&
        room.pendingClaims.map[mySeatIdx].response === null
      ) {
        const entry = room.pendingClaims.map[mySeatIdx];
        myActions = {
          kind: room.turnPhase,
          tile: room.pendingClaims.tile,
          sourceSeat: room.pendingClaims.sourceSeat,
          options: entry.options,
        };
      }
    }

    const hasBotSeat = room.seats.some((s) => s && s.isBot);

    return {
      code: room.code,
      gameType: 'hex-mahjong',
      rules: room.rules,
      phase: room.phase,
      turnPhase: room.turnPhase,
      roundNumber: room.roundNumber,
      dealer: room.dealer,
      dealerStreak: room.dealerStreak,
      currentSeat: room.currentSeat,
      wallCount: room.wall.length,
      seats,
      mySeatIdx,
      myRole: mySeatIdx >= 0 ? 'player' : 'spectator',
      isHost: room.hostToken === token,
      hasBotSeat,
      lastDiscard: room.lastDiscard,
      myActions,
      pendingClaimSeats:
        room.pendingClaims && room.turnPhase !== 'discard'
          ? Object.keys(room.pendingClaims.map).map(Number)
          : [],
      result: room.result,
      spectatorCount: getOnlineSpectators(room).length,
      chat: room.chat.slice(-50),
      hex: getHexState(room, token),
      hexEffect: room.hexEffect && (room.hexEffect.seatIdx === mySeatIdx || room.hexEffect.opponentSeat === mySeatIdx)
        ? room.hexEffect
        : room.hexEffect
          ? { effect: room.hexEffect.effect, seatIdx: room.hexEffect.seatIdx, opponentSeat: room.hexEffect.opponentSeat }
          : null,
    };
  }

  function getWinningWaitsFromList(hand, melds, rules) {
    return getWinningWaits(hand, melds, rules);
  }

  function broadcastState(room, meta = null) {
    for (const [token, client] of room.clients.entries()) {
      if (isClientConnected(client)) {
        const payload = {
          type: 'hx_state',
          state: serializeRoomForClient(room, token),
        };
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

  function startRound(room) {
    clearBotTimers(room);
    if (room.hexSelectionTimer) {
      clearTimeout(room.hexSelectionTimer);
      room.hexSelectionTimer = null;
    }
    room.actionSeq += 1;
    fillEmptySeatsWithBots(room, false);

    const deck = shuffle(createDeck({ withHonors: room.rules.withHonors }));
    room.wall = deck;
    room.phase = 'playing';
    room.turnPhase = 'discard';
    room.lastDiscard = null;
    room.pendingClaims = null;
    room.isKongDraw = false;
    room.result = null;
    room.currentSeat = room.dealer;
    room.hexCity = pickCity();
    room.hexTurnCount = 1;
    room.hexSelection = null;
    room.rules.wildcardTile = room.hexCity.id === 'laizi' ? room.hexCity.tile : null;
    room.rules.allowDianpao = room.hexCity.id !== 'self_draw';
    room.updatedAt = Date.now();

    for (let i = 0; i < 4; i += 1) {
      const s = room.seats[i];
      s.melds = [];
      s.discards = [];
      s.lastDrawn = null;
      s.hexes = [];
      s.hexUsed = {};
      s.flowers = [];
      s.hand = sortTiles(room.wall.splice(0, 13));
      settleFlowers(room, i);
    }

    // 庄家抓第 14 张
    const dealerSeat = room.seats[room.dealer];
    const extra = room.wall.pop();
    dealerSeat.hand.push(extra);
    dealerSeat.lastDrawn = extra;
    settleFlowers(room, room.dealer);

    addSystemChat(room, `第 ${room.roundNumber} 局开局 · 庄家：${dealerSeat.name}（${WIND_LABELS[room.dealer]}）`);
    makeHexSelection(room, 1);
    broadcastState(room, { event: 'round_start', roundNumber: room.roundNumber, city: room.hexCity });
    if (room.hexSelection.pending.length === 0) finishHexSelection(room);
  }

  function drawForSeat(room, seatIdx, isKongDraw = false) {
    clearBotTimers(room);
    room.actionSeq += 1;

    if (room.wall.length === 0) {
      finishExhaustiveDraw(room);
      return;
    }

    const tile = isKongDraw ? room.wall.shift() : room.wall.pop();
    const s = room.seats[seatIdx];
    s.hand = sortTiles(s.hand);
    s.hand.push(tile);
    s.lastDrawn = tile;

    room.currentSeat = seatIdx;
    room.turnPhase = 'discard';
    room.pendingClaims = null;
    room.isKongDraw = isKongDraw;
    room.updatedAt = Date.now();

    if (!isKongDraw) {
      room.hexTurnCount += 1;
      if (room.hexTurnCount === 9 || room.hexTurnCount === 17) {
        makeHexSelection(room, room.hexTurnCount === 9 ? 3 : 5);
      }
    }

    broadcastState(room, { event: 'tile_drawn', seatIdx, isKongDraw });
    if (room.hexSelection?.pending.length === 0) finishHexSelection(room);
    else if (!room.hexSelection) maybeScheduleCurrentBot(room);
  }

  function maybeScheduleCurrentBot(room) {
    if (room.phase !== 'playing' || room.turnPhase !== 'discard') return;
    if (room.hexSelection) return;
    if (!hasAnyConnectedHuman(room)) return;
    const seat = room.seats[room.currentSeat];
    if (!seat || !seat.isBot) return;

    const seq = room.actionSeq;
    const seatIdx = room.currentSeat;
    const delay = 520 + Math.floor(Math.random() * 340);

    room.botTimerHandle = setTimeout(() => {
      if (room.actionSeq !== seq || room.phase !== 'playing' || room.turnPhase !== 'discard') return;
      if (room.currentSeat !== seatIdx) return;

      const flower = room.hexCity?.id === 'flowers' && seat.hand.find(isWindTile);
      if (flower && room.wall.length > 0 && replaceFlower(room, seatIdx, flower)) return;

      // 1. 自摸胡
      if (canWin(seat.hand, seat.melds, room.rules)) {
        executeSelfHu(room, seatIdx);
        return;
      }

      // 2. 暗杠 / 补杠
      if (room.wall.length > 0) {
        const gangOpts = getSelfGangOptions(seat.hand, seat.melds);
        if (gangOpts.length > 0) {
          const picked = chooseAiSelfGang(seat.hand, seat.melds, gangOpts, getAllVisibleTiles(room), room.rules);
          if (picked) {
            executeSelfGang(room, seatIdx, picked.tile, picked.type);
            return;
          }
        }
      }

      // 3. 打牌
      const discardTile = chooseAiDiscard(seat.hand, seat.melds, getAllVisibleTiles(room), room.rules);
      if (discardTile) {
        executeDiscard(room, seatIdx, discardTile);
      }
    }, delay);
  }

  function executeDiscard(room, seatIdx, tile) {
    if (room.phase !== 'playing' || room.turnPhase !== 'discard' || room.currentSeat !== seatIdx) {
      return false;
    }
    const seat = room.seats[seatIdx];
    if (!seat || seat.hand.length % 3 !== 2) return false;
    const idx = seat.hand.lastIndexOf(tile);
    if (idx === -1) return false;

    clearBotTimers(room);
    room.actionSeq += 1;
    seat.hand.splice(idx, 1);
    seat.hand = sortTiles(seat.hand);
    seat.lastDrawn = null;
    room.isKongDraw = false;

    const discardEntry = { tile, id: createId('d'), claimed: false };
    seat.discards.push(discardEntry);
    room.lastDiscard = { seatIdx, tile, id: discardEntry.id };
    room.updatedAt = Date.now();
    room.hexEffect = null;
    const insertedDiscard = room.insertedDiscardOnly;
    room.insertedDiscardOnly = false;

    // 检查另外三家能否 胡 / 明杠 / 碰
    const claimMap = {};
    for (let offset = 1; offset <= 3; offset += 1) {
      const targetIdx = (seatIdx - offset + 8) % 4;
      const target = room.seats[targetIdx];
      if (!target) continue;
      const options = [];
      const discardWinRules = tile === room.rules.wildcardTile
        ? { ...room.rules, wildcardTile: null }
        : room.rules;
      if (room.rules.allowDianpao && room.hexCity?.id !== 'self_draw' && canWin([...target.hand, tile], target.melds, discardWinRules)) {
        options.push('hu');
      }
      if (!insertedDiscard && room.wall.length > 0 && canMingGang(target.hand, tile)) {
        options.push('gang');
      }
      if (!insertedDiscard && canPeng(target.hand, tile)) {
        options.push('peng');
      }
      if (options.length > 0) {
        claimMap[targetIdx] = { options, response: null };
      }
    }

    if (Object.keys(claimMap).length > 0) {
      room.turnPhase = 'claim';
      room.pendingClaims = { sourceSeat: seatIdx, tile, isRobKong: false, isInsertedDiscard: insertedDiscard, map: claimMap };
      broadcastState(room, { event: 'tile_discarded', seatIdx, tile });
      scheduleBotClaims(room);
      return true;
    }

    // 立即锁定出牌阶段为 advancing，杜绝延迟摸牌期间的二次重复出牌
    room.turnPhase = 'advancing';
    const nextSeat = (seatIdx + 3) % 4;
    room.pendingAdvanceSeat = nextSeat;
    broadcastState(room, { event: 'tile_discarded', seatIdx, tile });
    const seq = room.actionSeq;
    if (hasAnyConnectedHuman(room)) {
      room.botTimerHandle = setTimeout(() => {
        if (room.actionSeq !== seq || room.phase !== 'playing' || room.turnPhase !== 'advancing') return;
        room.pendingAdvanceSeat = null;
        if (insertedDiscard) resumeAfterPengQueue(room);
        else drawForSeat(room, nextSeat, false);
      }, 240);
    } else {
      room.pendingAdvanceSeat = null;
      if (insertedDiscard) resumeAfterPengQueue(room);
      else drawForSeat(room, nextSeat, false);
    }
    return true;
  }

  function scheduleBotClaims(room) {
    if (!room.pendingClaims) return;
    const seq = room.actionSeq;
    const tile = room.pendingClaims.tile;
    const visible = getAllVisibleTiles(room);

    for (const [seatKey, entry] of Object.entries(room.pendingClaims.map)) {
      const seatIdx = Number(seatKey);
      const seat = room.seats[seatIdx];
      if (!seat || !seat.isBot || entry.response !== null) continue;

      const delay = 360 + Math.floor(Math.random() * 280);
      const timer = setTimeout(() => {
        if (room.actionSeq !== seq || !room.pendingClaims || room.phase !== 'playing') return;
        const choice = chooseAiClaim(seat.hand, seat.melds, tile, entry.options, visible, room.rules);
        submitClaimResponse(room, seatIdx, choice);
      }, delay);
      room.claimBotTimers.push(timer);
    }
  }

  function submitClaimResponse(room, seatIdx, action) {
    if (!room.pendingClaims || (room.turnPhase !== 'claim' && room.turnPhase !== 'rob_kong')) return;
    const entry = room.pendingClaims.map[seatIdx];
    if (!entry || entry.response !== null) return;

    const valid = action === 'pass' || entry.options.includes(action);
    if (!valid) return;
    entry.response = action;
    room.updatedAt = Date.now();

    const map = room.pendingClaims.map;
    const entries = Object.entries(map).map(([k, v]) => ({ seatIdx: Number(k), ...v }));

    // 1. 优先判定「胡」（支持一炮多响：等所有有胡权者都响应）
    const huEligibles = entries.filter((e) => e.options.includes('hu'));
    const allHuResponded = huEligibles.every((e) => e.response !== null);
    const huClaimers = huEligibles.filter((e) => e.response === 'hu').map((e) => e.seatIdx);

    if (allHuResponded && huClaimers.length > 0) {
      executeDiscardHu(room, huClaimers, room.pendingClaims.sourceSeat, room.pendingClaims.tile, room.pendingClaims.isRobKong);
      return;
    }

    // 若还有人可胡且尚未表态，则继续等待
    if (!allHuResponded) {
      broadcastState(room);
      return;
    }

    // 2. 如果是抢杠胡且全部放弃胡，继续补杠摸牌
    if (room.turnPhase === 'rob_kong') {
      const sourceSeat = room.pendingClaims.sourceSeat;
      const tile = room.pendingClaims.tile;
      room.pendingClaims = null;
      completeAddedKong(room, sourceSeat, tile);
      return;
    }

    // 3. 判定 杠 / 碰（同时最多只有一家持有 2+ 张）
    const gangClaimer = entries.find((e) => e.response === 'gang');
    if (gangClaimer) {
      executeMingGang(room, gangClaimer.seatIdx, room.pendingClaims.sourceSeat, room.pendingClaims.tile);
      return;
    }
    const pengClaimer = entries.find((e) => e.response === 'peng');
    if (pengClaimer) {
      executePeng(room, pengClaimer.seatIdx, room.pendingClaims.sourceSeat, room.pendingClaims.tile);
      return;
    }

    // 4. 若所有人均放弃
    const allResponded = entries.every((e) => e.response !== null);
    if (allResponded) {
      const nextSeat = (room.pendingClaims.sourceSeat + 3) % 4;
      const insertedDiscard = room.pendingClaims.isInsertedDiscard;
      room.pendingClaims = null;
      if (insertedDiscard) resumeAfterPengQueue(room);
      else drawForSeat(room, nextSeat, false);
    } else {
      broadcastState(room);
    }
  }

  function markLastDiscardClaimed(room) {
    if (!room.lastDiscard) return;
    const src = room.seats[room.lastDiscard.seatIdx];
    if (!src) return;
    const d = src.discards.find((item) => item.id === room.lastDiscard.id);
    if (d) d.claimed = true;
  }

  function executePeng(room, seatIdx, sourceSeat, tile) {
    clearBotTimers(room);
    room.actionSeq += 1;
    const seat = room.seats[seatIdx];
    for (let k = 0; k < 2; k += 1) {
      const i = seat.hand.indexOf(tile);
      if (i >= 0) seat.hand.splice(i, 1);
    }
    seat.hand = sortTiles(seat.hand);
    seat.lastDrawn = null;
    seat.melds.push({ type: 'peng', tile, tiles: [tile, tile, tile], fromSeat: sourceSeat });
    markLastDiscardClaimed(room);

    room.pendingClaims = null;
    room.currentSeat = seatIdx;
    room.turnPhase = 'discard';
    room.isKongDraw = false;
    addSystemChat(room, `${seat.name} 碰了 ${formatTileName(tile)}`);
    broadcastState(room, { event: 'peng', seatIdx, tile });
    if (beginPengQueue(room, seatIdx)) return;
    maybeScheduleCurrentBot(room);
  }

  function executeMingGang(room, seatIdx, sourceSeat, tile) {
    clearBotTimers(room);
    room.actionSeq += 1;
    const seat = room.seats[seatIdx];
    for (let k = 0; k < 3; k += 1) {
      const i = seat.hand.indexOf(tile);
      if (i >= 0) seat.hand.splice(i, 1);
    }
    seat.hand = sortTiles(seat.hand);
    seat.lastDrawn = null;
    seat.melds.push({ type: 'minggang', tile, tiles: [tile, tile, tile, tile], fromSeat: sourceSeat });
    markLastDiscardClaimed(room);

    // 明杠分：点杠者支付 2 分
    seat.score += 2;
    room.seats[sourceSeat].score -= 2;
    room.pendingClaims = null;
    addSystemChat(room, `${seat.name} 明杠了 ${formatTileName(tile)}（+2）`);
    broadcastState(room, { event: 'gang', seatIdx, gangType: 'minggang', tile });
    if (tryOpponentKongDraw(room, seatIdx)) return;
    drawForSeat(room, seatIdx, true);
  }

  function executeSelfGang(room, seatIdx, tile, gangType) {
    const seat = room.seats[seatIdx];
    if (gangType === 'angang') {
      let c = 0;
      for (const t of seat.hand) if (t === tile) c += 1;
      if (c < 4) return false;
      clearBotTimers(room);
      room.actionSeq += 1;
      for (let k = 0; k < 4; k += 1) {
        seat.hand.splice(seat.hand.indexOf(tile), 1);
      }
      seat.hand = sortTiles(seat.hand);
      seat.lastDrawn = null;
      seat.melds.push({ type: 'angang', tile, tiles: [tile, tile, tile, tile], fromSeat: seatIdx });
      // 暗杠：其余三家各付 2 分
      for (let i = 0; i < 4; i += 1) {
        if (i === seatIdx) seat.score += 6;
        else room.seats[i].score -= 2;
      }
      addSystemChat(room, `${seat.name} 暗杠（每家 -2）`);
      broadcastState(room, { event: 'gang', seatIdx, gangType: 'angang', tile });
      if (tryOpponentKongDraw(room, seatIdx)) return true;
      drawForSeat(room, seatIdx, true);
      return true;
    }

    if (gangType === 'bugang') {
      const meld = seat.melds.find((m) => m.type === 'peng' && m.tile === tile);
      const hIdx = seat.hand.indexOf(tile);
      if (!meld || hIdx === -1) return false;

      clearBotTimers(room);
      room.actionSeq += 1;
      seat.hand.splice(hIdx, 1);
      seat.hand = sortTiles(seat.hand);
      seat.lastDrawn = null;

      // 检查抢杠胡
      const robMap = {};
      if (room.rules.allowDianpao) {
        for (let offset = 1; offset <= 3; offset += 1) {
          const targetIdx = (seatIdx - offset + 8) % 4;
          const target = room.seats[targetIdx];
          const robWinRules = tile === room.rules.wildcardTile
            ? { ...room.rules, wildcardTile: null }
            : room.rules;
          if (target && room.hexCity?.id !== 'self_draw' && canWin([...target.hand, tile], target.melds, robWinRules)) {
            robMap[targetIdx] = { options: ['hu'], response: null };
          }
        }
      }
      if (Object.keys(robMap).length > 0) {
        room.turnPhase = 'rob_kong';
        room.pendingClaims = { sourceSeat: seatIdx, tile, isRobKong: true, map: robMap };
        addSystemChat(room, `${seat.name} 补杠 ${formatTileName(tile)}，等待他家响应抢杠`);
        broadcastState(room, { event: 'rob_kong_pending', seatIdx, tile });
        scheduleBotClaims(room);
        return true;
      }

      completeAddedKong(room, seatIdx, tile);
      return true;
    }
    return false;
  }

  function completeAddedKong(room, seatIdx, tile) {
    const seat = room.seats[seatIdx];
    const meld = seat.melds.find((m) => m.type === 'peng' && m.tile === tile);
    if (meld) {
      meld.type = 'bugang';
      meld.tiles = [tile, tile, tile, tile];
    }
    // 补杠：其余三家各付 1 分
    for (let i = 0; i < 4; i += 1) {
      if (i === seatIdx) seat.score += 3;
      else room.seats[i].score -= 1;
    }
    addSystemChat(room, `${seat.name} 补杠 ${formatTileName(tile)}（每家 -1）`);
    broadcastState(room, { event: 'gang', seatIdx, gangType: 'bugang', tile });
    if (tryOpponentKongDraw(room, seatIdx)) return;
    drawForSeat(room, seatIdx, true);
  }

  function executeSelfHu(room, seatIdx) {
    const seat = room.seats[seatIdx];
    if (!canWin(seat.hand, seat.melds, room.rules)) return false;

    clearBotTimers(room);
    room.actionSeq += 1;
    const winTile = seat.lastDrawn || seat.hand[seat.hand.length - 1];
    const scored = scoreWinningHand({
      concealedTiles: seat.hand,
      melds: seat.melds,
      winType: 'zimo',
      isKongWin: room.isKongDraw,
      options: room.rules,
    });
    if (seat.hexes.some((item) => item.id === 'self_draw_fan')) {
      scored.score += 1;
      scored.tags.push({ label: '海克斯·自摸加番', bonus: 1 });
    }
    applyCityScoring(room, seat, scored);

    const deltas = [0, 0, 0, 0];
    for (let i = 0; i < 4; i += 1) {
      if (i === seatIdx) {
        deltas[i] = scored.score * 3;
      } else {
        deltas[i] = -scored.score;
      }
      room.seats[i].score += deltas[i];
    }

    room.phase = 'finished';
    room.pendingClaims = null;
    room.result = {
      type: 'hu',
      winType: 'zimo',
      loserSeat: -1,
      winTile,
      winners: [{ seatIdx, name: seat.name, score: scored.score, tags: scored.tags }],
      scoreDeltas: deltas,
    };
    const tagStr = scored.tags.map((t) => t.label).join('、');
    addSystemChat(room, `${seat.name} 自摸胡牌（${tagStr}，各家 -${scored.score}）！`);
    updateDealerAfterRound(room, [seatIdx]);
    broadcastState(room, { event: 'round_end', resultType: 'zimo', winners: [seatIdx] });
    return true;
  }

  function executeDiscardHu(room, winnerSeatList, sourceSeat, winTile, isRobbingKong) {
    clearBotTimers(room);
    room.actionSeq += 1;
    if (!isRobbingKong) markLastDiscardClaimed(room);

    const deltas = [0, 0, 0, 0];
    const winners = [];

    for (const wIdx of winnerSeatList) {
      const seat = room.seats[wIdx];
      const fullHand = [...seat.hand, winTile];
      seat.hand = fullHand;
      seat.lastDrawn = winTile;

      const scored = scoreWinningHand({
        concealedTiles: fullHand,
        melds: seat.melds,
        winType: 'dianpao',
        isRobbingKong,
        options: winTile === room.rules.wildcardTile ? { ...room.rules, wildcardTile: null } : room.rules,
      });
      applyCityScoring(room, seat, scored);

      const pay = scored.score * 2; // 点炮者包赔双倍基分
      deltas[wIdx] += pay;
      deltas[sourceSeat] -= pay;
      winners.push({ seatIdx: wIdx, name: seat.name, score: pay, tags: scored.tags });
    }

    for (let i = 0; i < 4; i += 1) {
      room.seats[i].score += deltas[i];
    }

    room.phase = 'finished';
    room.pendingClaims = null;
    room.result = {
      type: 'hu',
      winType: isRobbingKong ? 'rob_kong' : 'dianpao',
      loserSeat: sourceSeat,
      winTile,
      winners,
      scoreDeltas: deltas,
    };
    const names = winners.map((w) => w.name).join('、');
    const firstTags = winners[0]?.tags.map((t) => t.label).join('、') || '海克斯麻将';
    addSystemChat(room, `${names} ${isRobbingKong ? '抢杠胡' : '胡牌'}（${firstTags}），${room.seats[sourceSeat].name} 放铳`);
    updateDealerAfterRound(room, winnerSeatList);
    broadcastState(room, { event: 'round_end', resultType: 'hu', winners: winnerSeatList });
  }

  function finishExhaustiveDraw(room) {
    clearBotTimers(room);
    room.actionSeq += 1;
    room.phase = 'finished';
    room.pendingClaims = null;
    room.result = {
      type: 'draw',
      winType: 'draw',
      loserSeat: -1,
      winTile: null,
      winners: [],
      scoreDeltas: [0, 0, 0, 0],
    };
    addSystemChat(room, '牌山已摸空，本局荒庄流局（推倒亮牌）');
    // 流局庄家顺延
    room.dealer = (room.dealer + 1) % 4;
    room.dealerStreak = 0;
    broadcastState(room, { event: 'round_end', resultType: 'draw' });
  }

  function updateDealerAfterRound(room, winnerSeats) {
    if (winnerSeats.includes(room.dealer)) {
      room.dealerStreak += 1;
    } else {
      room.dealer = (room.dealer + 1) % 4;
      room.dealerStreak = 0;
    }
  }

  function replaceSeatWithBot(room, seatIdx, reasonText) {
    const prev = room.seats[seatIdx];
    if (!prev || prev.isBot) return;
    if (prev.graceHandle) {
      clearTimeout(prev.graceHandle);
      prev.graceHandle = null;
    }
    const prevScore = prev.score;
    const prevHand = prev.hand;
    const prevMelds = prev.melds;
    const prevDiscards = prev.discards;
    const prevDrawn = prev.lastDrawn;

    const bot = makeBotSeat(room, seatIdx);
    bot.score = prevScore;
    bot.hand = prevHand;
    bot.melds = prevMelds;
    bot.discards = prevDiscards;
    bot.lastDrawn = prevDrawn;
    room.seats[seatIdx] = bot;

    // 转移房主给其他真人
    if (room.hostToken === prev.token) {
      const nextHuman = room.seats.find((s) => s && !s.isBot);
      if (nextHuman) room.hostToken = nextHuman.token;
    }
    if (reasonText) addSystemChat(room, reasonText);

    if (room.phase === 'playing') {
      if (room.turnPhase === 'discard' && room.currentSeat === seatIdx) {
        maybeScheduleCurrentBot(room);
      } else if (room.pendingClaims && room.pendingClaims.map[seatIdx]) {
        scheduleBotClaims(room);
      }
    }
  }

  function attachHumanToRoom(room, client) {
    room.clients.set(client.token, client);
    client.roomCode = room.code;
    room.emptySince = null;
    room.updatedAt = Date.now();

    const existingSeatIdx = getSeatIndexByToken(room, client.token);
    if (existingSeatIdx >= 0) {
      const s = room.seats[existingSeatIdx];
      const wasOff = !s.connected;
      if (s.graceHandle) {
        clearTimeout(s.graceHandle);
        s.graceHandle = null;
      }
      s.connected = true;
      s.disconnectedAt = null;
      if (client.name) s.name = client.name;
      if (wasOff) addSystemChat(room, `${s.name} 已重新回到牌桌`);
      broadcastState(room, { event: wasOff ? 'player_reconnected' : 'sync' });
      // 若之前所有真人都掉线暂停了 AI，重连后恢复
      if (room.phase === 'playing') {
        maybeScheduleCurrentBot(room);
        scheduleBotClaims(room);
      }
      return;
    }

    if (room.phase === 'waiting') {
      // 优先空位，其次替换 AI 占位
      let idx = room.seats.findIndex((s) => s === null);
      if (idx === -1) idx = room.seats.findIndex((s) => s && s.isBot);
      if (idx >= 0) {
        room.seats[idx] = {
          seatIdx: idx,
          isBot: false,
          token: client.token,
          name: client.name,
          connected: true,
          disconnectedAt: null,
          graceHandle: null,
          score: 0,
          hand: [],
          melds: [],
          discards: [],
          lastDrawn: null,
        };
        addSystemChat(room, `${client.name} 入座（${WIND_LABELS[idx]}位）`);
        if (getHumanSeatedCount(room) === 4) {
          startRound(room);
        } else {
          broadcastState(room, { event: 'player_joined', name: client.name });
        }
        return;
      }
    }

    addSystemChat(room, `${client.name} 进入了观战席`);
    broadcastState(room, { event: 'spectator_joined', name: client.name });
  }

  function detachClient(client, { voluntary = false } = {}) {
    const code = client.roomCode;
    if (!code) return;
    const room = hexRooms.get(code);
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

    const seatIdx = getSeatIndexByToken(room, client.token);
    if (seatIdx >= 0) {
      const seat = room.seats[seatIdx];
      if (voluntary) {
        room.clients.delete(client.token);
        if (room.phase === 'waiting') {
          room.seats[seatIdx] = null;
          if (room.hostToken === client.token) {
            const nextH = room.seats.find((s) => s && !s.isBot);
            if (nextH) room.hostToken = nextH.token;
          }
          addSystemChat(room, `${client.name} 离开了牌桌`);
        } else {
          replaceSeatWithBot(room, seatIdx, `${client.name} 离桌，已由 AI 机器人自动接管补位`);
        }
      } else {
        seat.connected = false;
        seat.disconnectedAt = Date.now();
        if (seat.graceHandle) clearTimeout(seat.graceHandle);
        addSystemChat(room, `${seat.name} 暂时掉线，25 秒后将由 AI 暂代出牌`);
        seat.graceHandle = setTimeout(() => {
          const cur = room.seats[seatIdx];
          if (cur && !cur.isBot && cur.token === client.token && !cur.connected) {
            room.clients.delete(client.token);
            if (room.phase === 'playing') {
              replaceSeatWithBot(room, seatIdx, `${seat.name} 离线超时，已由 AI 接管出牌`);
              broadcastState(room);
            }
          }
        }, DISCONNECT_BOT_TAKEOVER_MS);
      }
    } else {
      room.clients.delete(client.token);
    }

    updateEmptySince(room);
    if (!hasAnyConnectedHuman(room)) {
      clearBotTimers(room);
    }
    broadcastState(room);
  }

  function handleMessage(client, msg) {
    if (msg.type === 'hx_create_room') {
      if (hexRooms.size >= MAX_HEX_ROOMS) {
        replyDirect(client, { type: 'hx_error', message: '当前海克斯麻将房已满，请稍后再试' });
        return true;
      }
      if (client.roomCode) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '雀友';
      const room = createRoom({
        hostClient: client,
        withHonors: msg.withHonors !== false,
        allowDianpao: msg.allowDianpao !== false,
        solo: Boolean(msg.solo),
      });
      replyDirect(client, {
        type: 'hx_joined',
        playerToken: client.token,
        state: serializeRoomForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'hx_join_room') {
      const code = normalizeRoomCode(msg.code);
      const room = hexRooms.get(code);
      if (!room) {
        replyDirect(client, { type: 'hx_error', code: 'ROOM_NOT_FOUND', message: '海克斯麻将房不存在或已解散' });
        return true;
      }
      if (client.roomCode && client.roomCode !== code) detachClient(client, { voluntary: true });
      client.token = sanitizeText(msg.playerToken, 64) || createId('tok');
      client.name = sanitizeText(msg.name, 16) || '雀友';
      attachHumanToRoom(room, client);
      replyDirect(client, {
        type: 'hx_joined',
        playerToken: client.token,
        state: serializeRoomForClient(room, client.token),
      });
      return true;
    }

    if (msg.type === 'hx_leave_room') {
      detachClient(client, { voluntary: true });
      replyDirect(client, { type: 'hx_left' });
      return true;
    }

    const room = client.roomCode ? hexRooms.get(client.roomCode) : null;
    if (!room) {
      replyDirect(client, { type: 'hx_error', message: '您当前不在任何海克斯麻将房中' });
      return true;
    }

    const mySeatIdx = getSeatIndexByToken(room, client.token);

    if (msg.type === 'hx_choose_hex') {
      if (!room.hexSelection || mySeatIdx < 0 || !room.hexSelection.pending.includes(mySeatIdx)) return true;
      const stage = Number(msg.stage);
      const candidateIndex = Number(msg.candidateIndex);
      if (stage !== room.hexSelection.stage || !Number.isInteger(candidateIndex)) return true;
      const candidate = room.hexSelection.candidates[mySeatIdx]?.[candidateIndex];
      if (!candidate) {
        replyDirect(client, { type: 'hx_error', message: '海克斯候选已失效，请重新选择' });
        return true;
      }
      room.seats[mySeatIdx].hexes.push({ ...candidate, stage, pool: room.hexSelection.pool, used: false });
      room.hexSelection.pending = room.hexSelection.pending.filter((idx) => idx !== mySeatIdx);
      room.updatedAt = Date.now();
      broadcastState(room, { event: 'hex_choice', seatIdx: mySeatIdx, stage });
      finishHexSelection(room);
      return true;
    }

    if (room.hexSelection && msg.type !== 'hx_chat') {
      replyDirect(client, { type: 'hx_error', code: 'HEX_SELECTION_PENDING', message: '请先完成海克斯选择' });
      return true;
    }

    if (msg.type === 'hx_peng_queue') {
      if (room.turnPhase !== 'peng_queue' || room.currentSeat !== mySeatIdx) return true;
      resolvePengQueue(room, mySeatIdx, msg.action === 'accept' ? 'accept' : 'pass');
      return true;
    }

    if (msg.type === 'hx_use_hex') {
      if (room.phase !== 'playing' || room.turnPhase !== 'discard' || mySeatIdx !== room.currentSeat) return true;
      const seat = room.seats[mySeatIdx];
      const hex = seat?.hexes.find((item) => item.id === String(msg.hexId) && item.pool === 'active' && !item.used);
      if (!hex) {
        replyDirect(client, { type: 'hx_error', message: '这张主动海克斯当前不可用' });
        return true;
      }
      if (hex.id === 'single_swap') {
        const oldTile = String(msg.tile || '');
        const handIndex = seat.hand.lastIndexOf(oldTile);
        if (handIndex < 0 || room.wall.length === 0) {
          replyDirect(client, { type: 'hx_error', message: '请选择手牌中的牌进行换牌' });
          return true;
        }
        const newTile = room.wall.pop();
        seat.hand[handIndex] = newTile;
        seat.hand = sortTiles(seat.hand);
        hex.used = true;
        room.updatedAt = Date.now();
        broadcastState(room, { event: 'hex_effect', seatIdx: mySeatIdx, hexId: hex.id, oldTile, newTile });
        return true;
      }
      replyDirect(client, { type: 'hx_error', message: '该主动海克斯效果尚未接入' });
      return true;
    }

    if (msg.type === 'hx_fill_bots') {
      if (room.phase !== 'waiting') return true;
      if (room.hostToken !== client.token) {
        replyDirect(client, { type: 'hx_error', message: '仅房主可一键 AI 补位开局' });
        return true;
      }
      fillEmptySeatsWithBots(room, true);
      startRound(room);
      return true;
    }

    if (msg.type === 'hx_take_bot_seat') {
      if (mySeatIdx >= 0) return true;
      const requested = Number(msg.seatIdx);
      let botIdx = -1;
      if (Number.isInteger(requested) && requested >= 0 && requested < 4 && room.seats[requested]?.isBot) {
        botIdx = requested;
      } else {
        botIdx = room.seats.findIndex((s) => s && s.isBot);
      }
      if (botIdx === -1) {
        replyDirect(client, { type: 'hx_error', message: '当前没有可接管的 AI 座位' });
        return true;
      }
      const oldBot = room.seats[botIdx];
      room.seats[botIdx] = {
        ...oldBot,
        isBot: false,
        token: client.token,
        name: client.name,
        connected: true,
        disconnectedAt: null,
        graceHandle: null,
      };
      addSystemChat(room, `${client.name} 接管了 ${oldBot.name} 的座位（${WIND_LABELS[botIdx]}位）`);
      broadcastState(room, { event: 'player_joined', name: client.name });
      return true;
    }

    if (msg.type === 'hx_replace_flower') {
      const ok = replaceFlower(room, mySeatIdx, String(msg.tile || ''));
      if (!ok) replyDirect(client, { type: 'hx_error', message: '当前无法使用这张牌补花' });
      return true;
    }

    if (msg.type === 'hx_discard') {
      if (room.phase !== 'playing' || room.turnPhase !== 'discard' || mySeatIdx !== room.currentSeat) return true;
      const seat = room.seats[mySeatIdx];
      if (!seat || seat.hand.length % 3 !== 2) return true;
      const tile = String(msg.tile || '');
      const ok = executeDiscard(room, mySeatIdx, tile);
      if (!ok) replyDirect(client, { type: 'hx_error', message: '手牌中未找到该张牌' });
      return true;
    }

    if (msg.type === 'hx_self_hu') {
      if (room.phase !== 'playing' || room.turnPhase !== 'discard' || mySeatIdx !== room.currentSeat) return true;
      if ((room.seats[mySeatIdx]?.hand.length || 0) % 3 !== 2) return true;
      executeSelfHu(room, mySeatIdx);
      return true;
    }

    if (msg.type === 'hx_self_gang') {
      if (room.phase !== 'playing' || room.turnPhase !== 'discard' || mySeatIdx !== room.currentSeat) return true;
      if ((room.seats[mySeatIdx]?.hand.length || 0) % 3 !== 2) return true;
      const tile = String(msg.tile || '');
      const gangType = msg.gangType === 'bugang' ? 'bugang' : 'angang';
      executeSelfGang(room, mySeatIdx, tile, gangType);
      return true;
    }

    if (msg.type === 'hx_claim') {
      if (mySeatIdx < 0) return true;
      submitClaimResponse(room, mySeatIdx, String(msg.action || 'pass'));
      return true;
    }

    if (msg.type === 'hx_next_round') {
      if (room.phase !== 'finished' || mySeatIdx < 0) return true;
      room.roundNumber += 1;
      startRound(room);
      return true;
    }

    if (msg.type === 'hx_chat') {
      const now = Date.now();
      if (now - client.lastChatAt < 400) return true;
      const text = sanitizeText(msg.text, 120);
      if (!text) return true;
      client.lastChatAt = now;
      const entry = {
        id: createId('msg'),
        type: 'chat',
        sender: client.name,
        seatWind: mySeatIdx >= 0 ? WIND_LABELS[mySeatIdx] : '观',
        text,
        ts: now,
      };
      room.chat.push(entry);
      if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
      room.updatedAt = now;
      broadcastEvent(room, { type: 'hx_chat_message', message: entry });
      return true;
    }

    return false;
  }

  function getRoomSummary(code) {
    const room = hexRooms.get(code);
    if (!room) return null;
    const humans = getHumanSeatedCount(room);
    const bots = room.seats.filter((s) => s && s.isBot).length;
    return {
      exists: true,
      code: room.code,
      gameType: 'hex-mahjong',
      phase: room.phase,
      rules: room.rules,
      seatedCount: humans + bots,
      humanCount: humans,
      botCount: bots,
      isFull: humans >= 4,
      spectatorCount: getOnlineSpectators(room).length,
    };
  }

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of hexRooms.entries()) {
      const emptyExpired = room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS;
      const idleExpired = now - room.updatedAt > IDLE_ROOM_TTL_MS;
      if (emptyExpired || idleExpired) {
        clearBotTimers(room);
        for (const s of room.seats) {
          if (s && s.graceHandle) clearTimeout(s.graceHandle);
        }
        hexRooms.delete(code);
      }
    }
  }

  return {
    rooms: hexRooms,
    handleMessage,
    detachClient,
    getRoomSummary,
    getOnlineStats: () => {
      let players = 0;
      for (const room of hexRooms.values()) {
        players += getHumanSeatedCount(room) + getOnlineSpectators(room).length;
      }
      return { rooms: hexRooms.size, players };
    },
    pushSseReconnect: (room, client) => {
      room.clients.set(client.token, client);
      const seatIdx = getSeatIndexByToken(room, client.token);
      let reconnected = false;
      if (seatIdx >= 0 && room.seats[seatIdx]) {
        reconnected = !room.seats[seatIdx].connected;
        if (room.seats[seatIdx].graceHandle) {
          clearTimeout(room.seats[seatIdx].graceHandle);
          room.seats[seatIdx].graceHandle = null;
        }
        room.seats[seatIdx].connected = true;
        room.seats[seatIdx].disconnectedAt = null;
      }
      if (reconnected) {
        addSystemChat(room, `${room.seats[seatIdx].name} 已重新连接`);
        broadcastState(room, { event: 'player_reconnected' });
      } else {
        sendToClient(client, {
          type: 'hx_state',
          state: serializeRoomForClient(room, client.token),
        });
      }
      if (room.phase === 'playing') {
        if (room.turnPhase === 'advancing' && !room.botTimerHandle && room.pendingAdvanceSeat != null) {
          const nextSeat = room.pendingAdvanceSeat;
          room.pendingAdvanceSeat = null;
          drawForSeat(room, nextSeat, false);
        } else {
          maybeScheduleCurrentBot(room);
          scheduleBotClaims(room);
        }
      }
    },
    cleanupExpired,
  };
}
