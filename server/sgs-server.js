/**
 * 雅弈 · 三国杀（标准版全套：25 武将 + 108 张标准牌堆）
 * 事件驱动结算栈 + 响应窗口 + 2–8 人联机与 AI 智能补位
 */

import crypto from 'node:crypto';
import {
  CARD_META,
  FACTIONS,
  GENERALS,
  GENERAL_MAP,
  MODES,
  ROLES,
  SUIT_SYMBOL,
  buildStandardDeck,
  calcDistance,
  getAttackRange,
  getRolesForMode,
  hasSkill,
  isBlackSuit,
  isRedSuit,
  rankLabel,
  shuffle,
} from '../public/js/sgs-data.js';

const MAX_ROOMS = 300;
const MAX_CHAT_HISTORY = 80;
const MAX_CHAT_LENGTH = 120;
const MAX_NICKNAME_LENGTH = 14;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;
const VALID_MODES = new Set(Object.keys(MODES));

const BOT_NAMES = [
  '卧龙AI', '凤雏AI', '虎痴AI', '锦帆AI', '美髯AI', '国士AI', '江东AI', '无双AI',
];

function createId(prefix = 'sg') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function cardText(c) {
  if (!c) return '';
  const m = CARD_META[c.key];
  return `${SUIT_SYMBOL[c.suit] || ''}${rankLabel(c.rank)}【${m ? m.name : c.key}】`;
}

export function createSgsManager({
  roomsMap,
  generateRoomCode,
  sanitizeText,
  normalizeRoomCode,
  replyDirect,
  sendToClient,
  isClientConnected,
}) {
  function addSystemChat(room, text) {
    const entry = { id: createId('msg'), type: 'system', text, ts: Date.now() };
    room.chat.push(entry);
    if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
  }

  function addLog(room, text) {
    room.logs.push({ id: createId('log'), text, ts: Date.now() });
    if (room.logs.length > 50) room.logs.shift();
  }

  function clearBotTimer(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function getSeatByToken(room, token) {
    return room.seats.find((s) => s && !s.isBot && s.token === token) || null;
  }

  function getAliveSeats(room) {
    return room.seats.filter((s) => s && s.alive);
  }

  function getConnectedHumanCount(room) {
    let n = 0;
    for (const s of room.seats) {
      if (s && !s.isBot && s.connected) n += 1;
    }
    for (const c of room.clients.values()) {
      if (!getSeatByToken(room, c.token) && isClientConnected(c)) n += 1;
    }
    return n;
  }

  function drawCards(room, player, count) {
    const drawn = [];
    for (let i = 0; i < count; i += 1) {
      if (room.deck.length === 0) {
        if (room.discardPile.length === 0) break;
        room.deck = shuffle(room.discardPile);
        room.discardPile = [];
        addLog(room, '牌堆耗尽，已重新洗入弃牌堆');
      }
      const c = room.deck.pop();
      if (c) {
        if (player) player.hand.push(c);
        drawn.push(c);
      }
    }
    return drawn;
  }

  function pushTableCard(room, card, actor = null, tag = '') {
    if (!card) return;
    if (!Array.isArray(room.tableCards)) room.tableCards = [];
    room.lastDiscard = card;
    room.tableCards.push({
      uid: `${card.id}_${room.tableCards.length}_${Date.now()}`,
      id: card.id,
      key: card.key,
      suit: card.suit,
      rank: card.rank,
      actorName: actor ? actorDisplayName(actor) : '',
      tag,
    });
    if (room.tableCards.length > 14) {
      room.tableCards.shift();
    }
  }

  function drawJudgeCard(room, player, label) {
    const [card] = drawCards(room, null, 1);
    if (!card) return null;
    pushTableCard(room, card, player, '判定');
    addLog(room, `${player.name} 进行${label}判定：${cardText(card)}`);
    if (hasSkill(player, 'tiandu')) {
      player.hand.push(card);
      addLog(room, `${player.name} 发动【天妒】，获得判定牌 ${cardText(card)}`);
    } else {
      room.discardPile.push(card);
    }
    return card;
  }

  function removeHandCard(room, player, cardId, toDiscard = true, tableTag = '') {
    const idx = player.hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return null;
    const [card] = player.hand.splice(idx, 1);
    if (toDiscard) {
      room.discardPile.push(card);
      pushTableCard(room, card, player, tableTag);
    }
    // 陆逊【连营】：失去最后一张手牌摸 1 张
    if (player.alive && player.hand.length === 0 && hasSkill(player, 'lianying')) {
      drawCards(room, player, 1);
      addLog(room, `${player.name} 发动【连营】，摸 1 张牌`);
    }
    return card;
  }

  function removeEquipCard(room, player, slot, toDiscard = true) {
    const card = player.equip[slot];
    if (!card) return null;
    player.equip[slot] = null;
    if (toDiscard) {
      room.discardPile.push(card);
      pushTableCard(room, card, player, '弃置');
    }
    // 孙尚香【枭姬】：失去装备区牌摸 2 张
    if (player.alive && hasSkill(player, 'xiaoji')) {
      drawCards(room, player, 2);
      addLog(room, `${player.name} 发动【枭姬】，摸 2 张牌`);
    }
    return card;
  }

  function countAllCards(player) {
    let n = player.hand.length;
    for (const slot of ['weapon', 'armor', 'plusHorse', 'minusHorse']) {
      if (player.equip[slot]) n += 1;
    }
    return n;
  }

  function takeRandomCardFrom(room, target, receiver, discardOnly = false) {
    const pool = [];
    target.hand.forEach((c) => pool.push({ zone: 'hand', id: c.id, card: c }));
    for (const slot of ['weapon', 'armor', 'plusHorse', 'minusHorse']) {
      if (target.equip[slot]) pool.push({ zone: 'equip', slot, card: target.equip[slot] });
    }
    if (pool.length === 0) return null;
    // 优先装备或随机手牌
    const pick = pool[Math.floor(Math.random() * pool.length)];
    let removed = null;
    if (pick.zone === 'hand') {
      removed = removeHandCard(room, target, pick.id, discardOnly);
    } else {
      removed = removeEquipCard(room, target, pick.slot, discardOnly);
    }
    if (removed && !discardOnly && receiver) {
      receiver.hand.push(removed);
    }
    return removed;
  }

  function isRoleVisible(room, seat, viewerSeat) {
    if (!seat) return false;
    if (room.phase === 'finished') return true;
    if (!seat.alive) return true;
    if (seat.seat === viewerSeat) return true;
    if (seat.role === 'lord' || seat.role === 'teamA' || seat.role === 'teamB') return true;
    return false;
  }

  function isAlly(room, a, b) {
    if (!a || !b) return false;
    if (a.seat === b.seat) return true;
    if (room.mode === 'duel1v1' || room.mode === 'team2v2') {
      return a.role === b.role;
    }
    if (a.role === 'lord' || a.role === 'loyalist') {
      return b.role === 'lord' || b.role === 'loyalist';
    }
    if (a.role === 'rebel') return b.role === 'rebel';
    return false;
  }

  function canUseAsSha(player, card) {
    if (!card) return false;
    if (card.key === 'sha') return true;
    if (hasSkill(player, 'wusheng') && isRedSuit(card.suit)) return true;
    if (hasSkill(player, 'longdan') && card.key === 'shan') return true;
    return false;
  }

  function canUseAsShan(player, card) {
    if (!card) return false;
    if (card.key === 'shan') return true;
    if (hasSkill(player, 'qingguo') && isBlackSuit(card.suit)) return true;
    if (hasSkill(player, 'longdan') && card.key === 'sha') return true;
    return false;
  }

  function canUseAsTao(room, player, card) {
    if (!card) return false;
    if (card.key === 'tao') return true;
    // 华佗【急救】：回合外红色牌当桃
    if (hasSkill(player, 'jijiu') && room.currentSeat !== player.seat && isRedSuit(card.suit)) return true;
    return false;
  }

  function serializeStateForClient(room, clientToken) {
    const mySeatObj = getSeatByToken(room, clientToken);
    const mySeat = mySeatObj ? mySeatObj.seat : -1;
    const isHost = room.hostToken === clientToken;

    const seats = room.seats.map((s) => {
      if (!s) return null;
      const g = s.generalId ? GENERAL_MAP[s.generalId] : null;
      return {
        seat: s.seat,
        name: s.name,
        isBot: s.isBot,
        connected: s.connected,
        role: isRoleVisible(room, s, mySeat) ? s.role : 'hidden',
        generalId: s.generalId,
        generalName: g ? g.name : null,
        faction: g ? g.faction : null,
        gender: g ? g.gender : null,
        hp: s.hp,
        maxHp: s.maxHp,
        alive: s.alive,
        handCount: s.hand.length,
        hand: s.seat === mySeat ? s.hand : null,
        equip: s.equip,
        judges: s.judges,
        shaUsed: s.shaUsed,
        luoyiActive: s.luoyiActive,
        skillUsed: s.skillUsed,
        rendeGiven: s.rendeGiven,
        pickChoices: room.phase === 'pick_hero' && s.seat === mySeat ? s.pickChoices : null,
        picked: Boolean(s.generalId),
      };
    });

    let pendingPublic = null;
    if (room.pending) {
      pendingPublic = {
        type: room.pending.type,
        responderSeat: room.pending.responderSeat,
        sourceSeat: room.pending.sourceSeat ?? null,
        dyingSeat: room.pending.dyingSeat ?? null,
        trickName: room.pending.trickName ?? null,
        needed: room.pending.needed ?? 1,
        usedCount: room.pending.usedCount ?? 0,
        needCount: room.pending.needCount ?? 0,
        reason: room.pending.reason ?? '',
        pool: room.pending.pool ?? null,
      };
    }

    return {
      code: room.code,
      gameType: 'sgs',
      mode: room.mode,
      maxPlayers: room.maxPlayers,
      phase: room.phase,
      round: room.round,
      currentSeat: room.currentSeat,
      turnPhase: room.turnPhase,
      deckCount: room.deck.length,
      discardCount: room.discardPile.length,
      lastDiscard: room.lastDiscard,
      tableCards: room.tableCards || [],
      pending: pendingPublic,
      seats,
      mySeat,
      isHost,
      winnerTeam: room.winnerTeam,
      winnerText: room.winnerText,
      logs: room.logs.slice(-24),
      chat: room.chat.slice(-40),
    };
  }

  function actorDisplayName(seatObj) {
    if (!seatObj) return '';
    const g = seatObj.generalId ? GENERAL_MAP[seatObj.generalId] : null;
    return g ? g.name : seatObj.name;
  }

  function makeFx(kind, opts = {}) {
    const { actor, target, card, label, sub, ...rest } = opts;
    return {
      kind,
      label: label || '',
      sub: sub || '',
      actorSeat: actor ? actor.seat : (rest.fromSeat ?? rest.seat ?? null),
      actorName: actor ? actorDisplayName(actor) : '',
      actorGeneralId: actor?.generalId || null,
      targetSeat: target ? target.seat : (rest.toSeat ?? rest.targetSeat ?? null),
      targetName: target ? actorDisplayName(target) : '',
      card: card ? { key: card.key, suit: card.suit, rank: card.rank } : null,
      ...rest,
    };
  }

  function broadcastState(room, fx = null) {
    room.updatedAt = Date.now();
    for (const c of room.clients.values()) {
      if (!isClientConnected(c)) continue;
      sendToClient(c, {
        type: 'sgs_state',
        state: serializeStateForClient(room, c.token),
        fx,
      });
    }
  }

  function broadcastEvent(room, payload) {
    for (const c of room.clients.values()) {
      if (!isClientConnected(c)) continue;
      sendToClient(c, payload);
    }
  }

  function createSeat(seatIndex, { token, name, isBot }) {
    return {
      seat: seatIndex,
      token,
      name,
      isBot: Boolean(isBot),
      connected: !isBot,
      role: 'rebel',
      generalId: null,
      pickChoices: [],
      hp: 4,
      maxHp: 4,
      alive: true,
      hand: [],
      equip: { weapon: null, armor: null, plusHorse: null, minusHorse: null },
      judges: [], // [{ card, key }]
      shaUsed: 0,
      usedShaThisTurn: false,
      luoyiActive: false,
      skillUsed: {},
      rendeGiven: 0,
      rendeHealed: false,
    };
  }

  function fillMissingBots(room) {
    let added = 0;
    const used = new Set(room.seats.filter(Boolean).map((s) => s.name));
    for (let i = 0; i < room.maxPlayers; i += 1) {
      if (room.seats[i]) continue;
      const bName = BOT_NAMES.find((n) => !used.has(n)) || `武将AI${i + 1}`;
      used.add(bName);
      room.seats[i] = createSeat(i, {
        token: `bot_${i}_${crypto.randomBytes(3).toString('hex')}`,
        name: bName,
        isBot: true,
      });
      added += 1;
    }
    return added;
  }

  function startHeroPickPhase(room) {
    clearBotTimer(room);
    room.phase = 'pick_hero';
    room.winnerTeam = null;
    room.winnerText = '';
    room.logs = [];
    room.pending = null;
    room.deck = shuffle(buildStandardDeck());
    room.discardPile = [];
    room.lastDiscard = null;
    room.tableCards = [];
    room.round = 1;

    const roles = shuffle(getRolesForMode(room.mode));
    // 保证 0 号位或主公先手
    const pool = shuffle(GENERALS.map((g) => g.id));
    let cursor = 0;

    for (let i = 0; i < room.maxPlayers; i += 1) {
      const s = room.seats[i];
      if (!s) continue;
      s.role = roles[i] || 'rebel';
      s.generalId = null;
      s.alive = true;
      s.hand = [];
      s.equip = { weapon: null, armor: null, plusHorse: null, minusHorse: null };
      s.judges = [];
      s.shaUsed = 0;
      s.usedShaThisTurn = false;
      s.luoyiActive = false;
      s.skillUsed = {};
      s.rendeGiven = 0;
      s.rendeHealed = false;

      const choiceCount = s.role === 'lord' ? 5 : 3;
      s.pickChoices = [];
      for (let k = 0; k < choiceCount; k += 1) {
        s.pickChoices.push(pool[cursor % pool.length]);
        cursor += 1;
      }
      // AI 自动选将
      if (s.isBot) {
        applyHeroPick(room, s, s.pickChoices[0]);
      }
    }

    addLog(room, `战局开启【${MODES[room.mode].name}】，请各位主公与将领选择出战武将！`);
    if (room.seats.every((s) => !s || s.generalId)) {
      beginBattle(room);
    } else {
      broadcastState(room, { kind: 'pick_hero' });
    }
  }

  function applyHeroPick(room, seat, generalId) {
    const g = GENERAL_MAP[generalId] || GENERALS[0];
    seat.generalId = g.id;
    const lordBonus = (room.mode === 'id5' || room.mode === 'id8') && seat.role === 'lord' ? 1 : 0;
    seat.maxHp = g.hp + lordBonus;
    seat.hp = seat.maxHp;
  }

  function beginBattle(room) {
    room.phase = 'playing';
    room.round = 1;
    // 主公先手（非身份局则 0 号位先手）
    const lordSeat = room.seats.find((s) => s && s.role === 'lord');
    room.currentSeat = lordSeat ? lordSeat.seat : 0;

    for (const s of room.seats) {
      if (!s) continue;
      drawCards(room, s, 4);
    }

    const first = room.seats[room.currentSeat];
    addLog(room, `全员就位！各摸 4 张起始手牌，由 ${first.name}（${GENERAL_MAP[first.generalId].name}）先手出战！`);
    startTurn(room, room.currentSeat);
  }

  function checkVictory(room) {
    if (room.phase !== 'playing') return false;
    const alive = getAliveSeats(room);

    if (room.mode === 'duel1v1' || room.mode === 'team2v2') {
      const aliveA = alive.filter((s) => s.role === 'teamA').length;
      const aliveB = alive.filter((s) => s.role === 'teamB').length;
      if (aliveA === 0 || aliveB === 0) {
        const winRole = aliveA > 0 ? 'teamA' : 'teamB';
        finishGame(room, winRole, `${ROLES[winRole].name}阵营力克强敌，赢得胜利！`);
        return true;
      }
      return false;
    }

    // 身份局胜负判定
    const lord = room.seats.find((s) => s && s.role === 'lord');
    const rebelsAlive = alive.filter((s) => s.role === 'rebel').length;
    const renegadesAlive = alive.filter((s) => s.role === 'renegade').length;

    if (!lord || !lord.alive) {
      if (alive.length === 1 && alive[0].role === 'renegade') {
        finishGame(room, 'renegade', `内奸 ${alive[0].name}（${GENERAL_MAP[alive[0].generalId].name}）笑到最后，独霸天下！`);
      } else {
        finishGame(room, 'rebel', '主公阵亡，反贼阵营大获全胜！');
      }
      return true;
    }

    if (rebelsAlive === 0 && renegadesAlive === 0) {
      finishGame(room, 'lord', '反贼与内奸尽数伏诛，主公与忠臣平定天下！');
      return true;
    }
    return false;
  }

  function finishGame(room, winnerTeam, winnerText) {
    clearBotTimer(room);
    room.phase = 'finished';
    room.pending = null;
    room.winnerTeam = winnerTeam;
    room.winnerText = winnerText;
    addLog(room, `🏆 ${winnerText}`);
    addSystemChat(room, winnerText);
    broadcastState(room, { kind: 'game_over', winnerTeam, winnerText });
  }

  // ================= TURN LIFECYCLE =================
  function startTurn(room, seatIndex) {
    clearBotTimer(room);
    if (checkVictory(room)) return;
    const player = room.seats[seatIndex];
    if (!player || !player.alive) {
      nextTurn(room);
      return;
    }

    room.currentSeat = seatIndex;
    room.turnPhase = 'judge';
    room.pending = null;
    room.tableCards = [];
    room.lastDiscard = null;
    player.shaUsed = 0;
    player.usedShaThisTurn = false;
    player.luoyiActive = false;
    player.skillUsed = {};
    player.rendeGiven = 0;
    player.rendeHealed = false;

    const gName = GENERAL_MAP[player.generalId]?.name || '';
    addLog(room, `—— ${player.name}（${gName}）的回合 ——`);

    // 准备阶段技能：甄姬【洛神】
    if (hasSkill(player, 'luoshen')) {
      let gained = 0;
      for (let k = 0; k < 5; k += 1) {
        const [jc] = drawCards(room, null, 1);
        if (!jc) break;
        pushTableCard(room, jc, player, '洛神');
        if (isBlackSuit(jc.suit)) {
          player.hand.push(jc);
          gained += 1;
        } else {
          room.discardPile.push(jc);
          break;
        }
      }
      if (gained > 0) {
        addLog(room, `${player.name} 发动【洛神】，获得 ${gained} 张黑色牌！`);
      }
    }

    // 准备阶段：诸葛亮【观星】（智能把桃/无中/杀排到顶）
    if (hasSkill(player, 'guanxing') && room.deck.length >= 2) {
      const look = Math.min(3, room.deck.length);
      const top = room.deck.splice(room.deck.length - look, look);
      top.sort((a, b) => {
        const score = (c) => (c.key === 'tao' ? 5 : c.key === 'wuzhong' ? 4 : c.key === 'sha' ? 3 : 1);
        return score(a) - score(b);
      });
      room.deck.push(...top);
      addLog(room, `${player.name} 发动【观星】，洞察天机重排牌堆顶`);
    }

    processJudges(room, player, { skipPlay: false });
  }

  function processJudges(room, player, flags) {
    if (!player.alive) {
      nextTurn(room);
      return;
    }
    if (player.judges.length === 0) {
      doDrawPhase(room, player, flags);
      return;
    }
    const judgeEntry = player.judges.pop();
    const jc = drawJudgeCard(room, player, CARD_META[judgeEntry.key]?.name || '延时锦囊');
    if (judgeEntry.key === 'lebusishu') {
      room.discardPile.push(judgeEntry.card);
      if (jc && jc.suit !== 'heart') {
        flags.skipPlay = true;
        addLog(room, `${player.name}【乐不思蜀】判定生效，本回合跳过出牌阶段！`);
      } else {
        addLog(room, `${player.name}【乐不思蜀】判定红桃，安然无恙。`);
      }
      processJudges(room, player, flags);
      return;
    }

    if (judgeEntry.key === 'shandian') {
      if (jc && jc.suit === 'spade' && jc.rank >= 2 && jc.rank <= 9) {
        room.discardPile.push(judgeEntry.card);
        addLog(room, `🌩️ 轰隆！【闪电】击中 ${player.name}，造成 3 点雷电伤害！`);
        applyDamage(room, null, player, 3, judgeEntry.card, () => {
          processJudges(room, player, flags);
        });
        return;
      }
      // 传给下家
      const nextAlive = findNextAlive(room, player.seat);
      if (nextAlive && !nextAlive.judges.some((j) => j.key === 'shandian')) {
        nextAlive.judges.push(judgeEntry);
        addLog(room, `【闪电】未中，传递给下家 ${nextAlive.name}`);
      } else {
        room.discardPile.push(judgeEntry.card);
      }
      processJudges(room, player, flags);
      return;
    }

    processJudges(room, player, flags);
  }

  function doDrawPhase(room, player, flags) {
    if (!player.alive || checkVictory(room)) return;
    room.turnPhase = 'draw';

    let drawNum = 2;
    // 周瑜【英姿】多摸 1 张
    if (hasSkill(player, 'yingzi')) {
      drawNum += 1;
      addLog(room, `${player.name} 发动【英姿】，摸牌数 +1`);
    }

    // 张辽【突袭】：若场上至少有 2 个有手牌敌人则偷牌
    const enemiesWithHand = getAliveSeats(room).filter(
      (o) => o.seat !== player.seat && !isAlly(room, player, o) && o.hand.length > 0
    );
    if (hasSkill(player, 'tuxi') && enemiesWithHand.length >= 2) {
      const targets = enemiesWithHand.slice(0, 2);
      targets.forEach((t) => {
        const idx = Math.floor(Math.random() * t.hand.length);
        const [stolen] = t.hand.splice(idx, 1);
        if (stolen) player.hand.push(stolen);
      });
      addLog(room, `${player.name} 发动【突袭】，从 ${targets.map((t) => t.name).join('、')} 处各偷 1 张手牌！`);
    } else if (hasSkill(player, 'luoyi') && player.hand.some((c) => c.key === 'sha' || c.key === 'juedou')) {
      // 许褚【裸衣】：手里有杀或决斗时自动触发裸衣
      drawCards(room, player, Math.max(1, drawNum - 1));
      player.luoyiActive = true;
      addLog(room, `${player.name} 发动【裸衣】，少摸 1 张，本回合杀/决斗伤害 +1！`);
    } else {
      drawCards(room, player, drawNum);
    }

    if (flags.skipPlay) {
      enterDiscardPhase(room, player);
      return;
    }

    room.turnPhase = 'play';
    broadcastState(room, { kind: 'turn_start', seat: player.seat });
    scheduleBotIfNeeded(room);
  }

  function enterDiscardPhase(room, player) {
    if (!player.alive || checkVictory(room)) return;
    // 吕蒙【克己】：本回合未出杀跳过弃牌
    if (hasSkill(player, 'keji') && !player.usedShaThisTurn) {
      addLog(room, `${player.name} 发动【克己】，跳过弃牌阶段！`);
      endTurn(room, player);
      return;
    }

    const excess = player.hand.length - Math.max(0, player.hp);
    if (excess <= 0) {
      endTurn(room, player);
      return;
    }

    room.turnPhase = 'discard';
    room.pending = {
      type: 'discard',
      responderSeat: player.seat,
      needCount: excess,
    };
    broadcastState(room);
    scheduleBotIfNeeded(room);
  }

  function endTurn(room, player) {
    if (player.alive && hasSkill(player, 'biyue')) {
      drawCards(room, player, 1);
      addLog(room, `${player.name} 发动【闭月】，摸 1 张牌`);
    }
    nextTurn(room);
  }

  function findNextAlive(room, fromSeat) {
    const n = room.seats.length;
    for (let step = 1; step <= n; step += 1) {
      const idx = (fromSeat + step) % n;
      if (room.seats[idx]?.alive) return room.seats[idx];
    }
    return null;
  }

  function nextTurn(room) {
    if (checkVictory(room)) return;
    const next = findNextAlive(room, room.currentSeat);
    if (!next) return;
    if (next.seat <= room.currentSeat) room.round += 1;
    startTurn(room, next.seat);
  }

  // ================= DAMAGE, DYING & DEATH =================
  function applyDamage(room, source, target, amount, damageCard, onDone) {
    if (!target || !target.alive || amount <= 0) {
      onDone();
      return;
    }
    target.hp -= amount;
    addLog(room, `💥 ${target.name} 受到 ${amount} 点伤害（剩余体力 ${target.hp}/${target.maxHp}）`);
    broadcastState(room, makeFx('damage', {
      actor: source,
      target,
      amount,
      label: `-${amount} 体力`,
      sub: source ? `${actorDisplayName(source)} 造成伤害` : `${actorDisplayName(target)} 受到伤害`,
    }));

    const afterSurvive = () => {
      if (!target.alive || checkVictory(room)) return;
      // 曹操【奸雄】
      if (hasSkill(target, 'jianxiong') && damageCard) {
        const dIdx = room.discardPile.findIndex((c) => c.id === damageCard.id);
        if (dIdx !== -1) {
          const [taken] = room.discardPile.splice(dIdx, 1);
          target.hand.push(taken);
          addLog(room, `${target.name} 发动【奸雄】，获得 ${cardText(taken)}！`);
        }
      }
      // 郭嘉【遗计】
      if (hasSkill(target, 'yiji')) {
        drawCards(room, target, amount * 2);
        addLog(room, `${target.name} 发动【遗计】，摸 ${amount * 2} 张牌！`);
      }
      // 司马懿【反馈】
      if (hasSkill(target, 'fankui') && source && source.alive && source.seat !== target.seat && countAllCards(source) > 0) {
        const got = takeRandomCardFrom(room, source, target, false);
        if (got) addLog(room, `${target.name} 发动【反馈】，获得 ${source.name} 一张牌！`);
      }
      // 夏侯惇【刚烈】
      if (hasSkill(target, 'ganglie') && source && source.alive && source.seat !== target.seat) {
        const jc = drawJudgeCard(room, target, '刚烈');
        if (jc && jc.suit !== 'heart') {
          addLog(room, `${target.name} 发动【刚烈】成功，对 ${source.name} 造成 1 点反伤！`);
          applyDamage(room, target, source, 1, null, onDone);
          return;
        }
      }
      onDone();
    };

    if (target.hp <= 0) {
      startDyingSequence(room, target, source, () => {
        if (target.alive) {
          afterSurvive();
        } else {
          onDone();
        }
      });
    } else {
      afterSurvive();
    }
  }

  function startDyingSequence(room, dying, source, onDone) {
    const alive = getAliveSeats(room);
    const startIdx = alive.findIndex((s) => s.seat === room.currentSeat);
    const order = [];
    for (let i = 0; i < alive.length; i += 1) {
      const p = alive[(Math.max(0, startIdx) + i) % alive.length];
      // 只询问手里有可当桃的牌的玩家，避免无意义卡顿
      if (p.hand.some((c) => canUseAsTao(room, p, c))) {
        order.push(p.seat);
      }
    }

    const askNext = () => {
      if (dying.hp > 0) {
        onDone();
        return;
      }
      if (order.length === 0) {
        handlePlayerDeath(room, dying, source);
        onDone();
        return;
      }
      const nextSeat = order.shift();
      const responder = room.seats[nextSeat];
      if (!responder || !responder.alive || !responder.hand.some((c) => canUseAsTao(room, responder, c))) {
        askNext();
        return;
      }
      room.pending = {
        type: 'respond_tao',
        responderSeat: responder.seat,
        dyingSeat: dying.seat,
        sourceSeat: source?.seat ?? null,
        onResolved: (saved) => {
          if (saved && dying.hp > 0) {
            onDone();
          } else if (saved && dying.hp <= 0) {
            // 仍需更多桃，继续问同一个人
            order.unshift(responder.seat);
            askNext();
          } else {
            askNext();
          }
        },
      };
      broadcastState(room, { kind: 'dying', dyingSeat: dying.seat });
      scheduleBotIfNeeded(room);
    };

    addLog(room, `🆘 ${dying.name} 处于濒死状态，向全场求【桃】！`);
    askNext();
  }

  function handlePlayerDeath(room, dead, killer) {
    dead.alive = false;
    dead.hp = 0;
    // 弃置全部手牌装备判定区
    while (dead.hand.length) room.discardPile.push(dead.hand.pop());
    for (const slot of ['weapon', 'armor', 'plusHorse', 'minusHorse']) {
      if (dead.equip[slot]) {
        room.discardPile.push(dead.equip[slot]);
        dead.equip[slot] = null;
      }
    }
    while (dead.judges.length) room.discardPile.push(dead.judges.pop().card);

    addLog(room, `💀 ${dead.name}（${GENERAL_MAP[dead.generalId]?.name || ''} · ${ROLES[dead.role]?.name || ''}）阵亡！`);

    if (checkVictory(room)) return;

    // 身份局击杀奖惩
    if ((room.mode === 'id5' || room.mode === 'id8') && killer && killer.alive) {
      if (dead.role === 'rebel') {
        drawCards(room, killer, 3);
        addLog(room, `🎁 ${killer.name} 击杀反贼，奖励摸 3 张牌！`);
      } else if (dead.role === 'loyalist' && killer.role === 'lord') {
        while (killer.hand.length) room.discardPile.push(killer.hand.pop());
        for (const slot of ['weapon', 'armor', 'plusHorse', 'minusHorse']) {
          if (killer.equip[slot]) {
            room.discardPile.push(killer.equip[slot]);
            killer.equip[slot] = null;
          }
        }
        addLog(room, `⚠️ 主公 ${killer.name} 误杀忠臣，弃置所有手牌与装备！`);
      }
    }
    broadcastState(room, { kind: 'death', seat: dead.seat });
  }

  // ================= WUXIE (无懈可击) CHECK =================
  function askWuxie(room, trickName, sourceSeat, targetSeat, currentNegated, onDone) {
    const holders = getAliveSeats(room).filter((p) => p.hand.some((c) => c.key === 'wuxie'));
    if (holders.length === 0) {
      onDone(currentNegated);
      return;
    }

    const queue = holders.map((p) => p.seat);
    const askNext = () => {
      if (queue.length === 0) {
        onDone(currentNegated);
        return;
      }
      const seatIdx = queue.shift();
      const p = room.seats[seatIdx];
      if (!p || !p.alive || !p.hand.some((c) => c.key === 'wuxie')) {
        askNext();
        return;
      }
      room.pending = {
        type: 'respond_wuxie',
        responderSeat: p.seat,
        trickName,
        sourceSeat,
        targetSeat,
        currentNegated,
        onResolved: (used) => {
          if (used) {
            // 反无懈：再询问一次
            askWuxie(room, `无懈可击（${trickName}）`, p.seat, targetSeat, !currentNegated, onDone);
          } else {
            askNext();
          }
        },
      };
      broadcastState(room);
      scheduleBotIfNeeded(room);
    };

    askNext();
  }

  // ================= CARD PLAY RESOLUTION =================
  function resolveSha(room, source, target, shaCard, onDone) {
    // 诸葛亮【空城】
    if (hasSkill(target, 'kongcheng') && target.hand.length === 0) {
      addLog(room, `${target.name}【空城】生效，免疫此【杀】`);
      onDone();
      return;
    }

    const ignoreArmor = source.equip.weapon?.key === 'qinggang';
    // 仁王盾：免疫黑杀
    if (!ignoreArmor && target.equip.armor?.key === 'renwang' && isBlackSuit(shaCard.suit)) {
      addLog(room, `🛡️ ${target.name}【仁王盾】生效，黑色【杀】无效！`);
      onDone();
      return;
    }

    // 雌雄双股剑：对异性出杀摸 1 牌
    if (source.equip.weapon?.key === 'cixiong') {
      const gA = GENERAL_MAP[source.generalId];
      const gB = GENERAL_MAP[target.generalId];
      if (gA && gB && gA.gender !== gB.gender) {
        drawCards(room, source, 1);
        addLog(room, `⚔️ ${source.name}【雌雄双股剑】触发，摸 1 张牌`);
      }
    }

    let un避 = false;
    // 马超【铁骑】：判定红色不可闪避
    if (hasSkill(source, 'tieji')) {
      const jc = drawJudgeCard(room, source, '铁骑');
      if (jc && isRedSuit(jc.suit)) {
        un避 = true;
        addLog(room, `🐎 ${source.name}【铁骑】判定红色，此【杀】不可闪避！`);
      }
    }

    const dmg = source.luoyiActive ? 2 : 1;

    const onHit = () => {
      // 麒麟弓：命中弃坐骑
      if (source.equip.weapon?.key === 'qilin') {
        if (target.equip.plusHorse) {
          removeEquipCard(room, target, 'plusHorse', true);
          addLog(room, `🎯 ${source.name}【麒麟弓】射落 ${target.name} 的 +1 坐骑！`);
        } else if (target.equip.minusHorse) {
          removeEquipCard(room, target, 'minusHorse', true);
          addLog(room, `🎯 ${source.name}【麒麟弓】射落 ${target.name} 的 -1 坐骑！`);
        }
      }
      applyDamage(room, source, target, dmg, shaCard, onDone);
    };

    if (un避) {
      onHit();
      return;
    }

    const needed = hasSkill(source, 'wushuang') ? 2 : 1;
    let usedCount = 0;

    // 八卦阵自动判定
    if (!ignoreArmor && target.equip.armor?.key === 'bagua') {
      const jc = drawJudgeCard(room, target, '八卦阵');
      if (jc && isRedSuit(jc.suit)) {
        usedCount += 1;
        addLog(room, `☯️ ${target.name}【八卦阵】判定红色，视为打出一张【闪】！`);
        if (usedCount >= needed) {
          onDone();
          return;
        }
      }
    }

    room.pending = {
      type: 'respond_shan',
      responderSeat: target.seat,
      sourceSeat: source.seat,
      card: shaCard,
      needed,
      usedCount,
      reason: `${source.name} 对你使用【杀】，请打出 ${needed - usedCount} 张【闪】`,
      onResolved: (dodged) => {
        if (dodged) {
          addLog(room, `🛡️ ${target.name} 成功闪避了【杀】`);
          onDone();
        } else {
          onHit();
        }
      },
    };
    broadcastState(room, makeFx('attack', {
      actor: source,
      target,
      card: shaCard || { key: 'sha', suit: 'spade', rank: '' },
      fromSeat: source.seat,
      toSeat: target.seat,
      label: '杀！',
      sub: `${actorDisplayName(source)} → ${actorDisplayName(target)}`,
    }));
    scheduleBotIfNeeded(room);
  }

  function resolveDuel(room, source, target, duelCard, onDone) {
    let curResponder = target;
    let curAttacker = source;

    const nextRound = () => {
      if (!curResponder.alive || !curAttacker.alive) {
        onDone();
        return;
      }
      const needed = hasSkill(curAttacker, 'wushuang') ? 2 : 1;
      room.pending = {
        type: 'respond_sha',
        responderSeat: curResponder.seat,
        sourceSeat: curAttacker.seat,
        needed,
        usedCount: 0,
        reason: `与 ${curAttacker.name}【决斗】，请打出 ${needed} 张【杀】`,
        onResolved: (playedSha) => {
          if (playedSha) {
            const tmp = curResponder;
            curResponder = curAttacker;
            curAttacker = tmp;
            nextRound();
          } else {
            const dmg = curAttacker.luoyiActive ? 2 : 1;
            applyDamage(room, curAttacker, curResponder, dmg, duelCard, onDone);
          }
        },
      };
      broadcastState(room, makeFx('attack', {
        actor: curAttacker,
        target: curResponder,
        card: duelCard || { key: 'juedou', suit: 'spade', rank: '' },
        fromSeat: curAttacker.seat,
        toSeat: curResponder.seat,
        label: '决斗！',
        sub: `${actorDisplayName(curAttacker)} ⚔ ${actorDisplayName(curResponder)}`,
      }));
      scheduleBotIfNeeded(room);
    };

    nextRound();
  }

  function resolveAoe(room, source, trickKey, trickCard, onDone) {
    const alive = getAliveSeats(room);
    const startIdx = alive.findIndex((s) => s.seat === source.seat);
    const targets = [];
    for (let i = 1; i < alive.length; i += 1) {
      targets.push(alive[(startIdx + i) % alive.length]);
    }

    const nextTarget = () => {
      if (targets.length === 0 || checkVictory(room)) {
        onDone();
        return;
      }
      const t = targets.shift();
      if (!t.alive) {
        nextTarget();
        return;
      }
      const trickName = CARD_META[trickKey].name;
      askWuxie(room, trickName, source.seat, t.seat, false, (negated) => {
        if (negated) {
          addLog(room, `🌀【无懈可击】抵消了 ${t.name} 受到的【${trickName}】！`);
          nextTarget();
          return;
        }
        if (trickKey === 'nanman') {
          room.pending = {
            type: 'respond_sha',
            responderSeat: t.seat,
            sourceSeat: source.seat,
            needed: 1,
            usedCount: 0,
            reason: `【南蛮入侵】来袭，请打出 1 张【杀】`,
            onResolved: (ok) => {
              if (ok) nextTarget();
              else applyDamage(room, source, t, 1, trickCard, nextTarget);
            },
          };
          broadcastState(room);
          scheduleBotIfNeeded(room);
        } else if (trickKey === 'wanjian') {
          if (t.equip.armor?.key === 'bagua') {
            const jc = drawJudgeCard(room, t, '八卦阵');
            if (jc && isRedSuit(jc.suit)) {
              addLog(room, `☯️ ${t.name}【八卦阵】判定红色，抵消【万箭齐发】！`);
              nextTarget();
              return;
            }
          }
          room.pending = {
            type: 'respond_shan',
            responderSeat: t.seat,
            sourceSeat: source.seat,
            needed: 1,
            usedCount: 0,
            reason: `【万箭齐发】来袭，请打出 1 张【闪】`,
            onResolved: (ok) => {
              if (ok) nextTarget();
              else applyDamage(room, source, t, 1, trickCard, nextTarget);
            },
          };
          broadcastState(room);
          scheduleBotIfNeeded(room);
        }
      });
    };

    nextTarget();
  }

  function handlePlayCard(room, player, msg) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat || room.turnPhase !== 'play' || room.pending) {
      return { ok: false, message: '当前不能出牌' };
    }

    const asSkill = msg.asSkill || null; // 'wusheng' | 'longdan' | 'qixi' | 'guose' | 'zhangba'
    const cardIds = Array.isArray(msg.cardIds) ? msg.cardIds : msg.cardId ? [msg.cardId] : [];
    if (cardIds.length === 0) return { ok: false, message: '请选择要使用的手牌' };

    const cards = cardIds.map((id) => player.hand.find((c) => c.id === id)).filter(Boolean);
    if (cards.length !== cardIds.length) return { ok: false, message: '手牌不存在' };

    const primary = cards[0];
    let effectiveKey = primary.key;

    if (asSkill === 'wusheng') {
      if (!hasSkill(player, 'wusheng') || !isRedSuit(primary.suit)) return { ok: false, message: '【武圣】需使用红色牌' };
      effectiveKey = 'sha';
    } else if (asSkill === 'longdan') {
      if (!hasSkill(player, 'longdan') || primary.key !== 'shan') return { ok: false, message: '【龙胆】需将【闪】当【杀】' };
      effectiveKey = 'sha';
    } else if (asSkill === 'qixi') {
      if (!hasSkill(player, 'qixi') || !isBlackSuit(primary.suit)) return { ok: false, message: '【奇袭】需使用黑色牌' };
      effectiveKey = 'guohe';
    } else if (asSkill === 'guose') {
      if (!hasSkill(player, 'guose') || primary.suit !== 'diamond') return { ok: false, message: '【国色】需使用方块牌' };
      effectiveKey = 'lebusishu';
    } else if (asSkill === 'zhangba') {
      if (player.equip.weapon?.key !== 'zhangba' || cards.length !== 2) return { ok: false, message: '【丈八蛇矛】需选择 2 张手牌当【杀】' };
      effectiveKey = 'sha';
    }

    const meta = CARD_META[effectiveKey];
    if (!meta) return { ok: false, message: '未知卡牌' };

    const afterPlay = () => {
      if (checkVictory(room)) return;
      if (!player.alive) {
        nextTurn(room);
        return;
      }
      room.pending = null;
      broadcastState(room);
      scheduleBotIfNeeded(room);
    };

    // 装备牌
    if (meta.category === 'equip') {
      removeHandCard(room, player, primary.id, false);
      if (player.equip[meta.slot]) {
        removeEquipCard(room, player, meta.slot, true);
      }
      player.equip[meta.slot] = primary;
      pushTableCard(room, primary, player, '装备');
      addLog(room, `${player.name} 装备了【${meta.name}】`);
      broadcastState(room, makeFx('equip', {
        actor: player,
        card: primary,
        seat: player.seat,
        label: meta.name,
        sub: `${actorDisplayName(player)} 装备 · ${meta.short || meta.tag || ''}`,
      }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    // 桃
    if (effectiveKey === 'tao') {
      if (player.hp >= player.maxHp) return { ok: false, message: '体力已满，无需使用【桃】' };
      removeHandCard(room, player, primary.id, true);
      player.hp = Math.min(player.maxHp, player.hp + 1);
      addLog(room, `🍑 ${player.name} 使用【桃】，回复 1 点体力（${player.hp}/${player.maxHp}）`);
      broadcastState(room, makeFx('heal', {
        actor: player,
        card: primary,
        seat: player.seat,
        label: '桃 +1',
        sub: `${actorDisplayName(player)} 回复 1 点体力`,
      }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    // 杀
    if (effectiveKey === 'sha') {
      const unlimited = hasSkill(player, 'paoxiao') || player.equip.weapon?.key === 'zhuge';
      if (!unlimited && player.shaUsed >= 1) return { ok: false, message: '本回合出【杀】次数已用完' };
      const target = room.seats[Number(msg.targetSeat)];
      if (!target || !target.alive || target.seat === player.seat) return { ok: false, message: '请选择有效的攻击目标' };
      if (hasSkill(target, 'kongcheng') && target.hand.length === 0) return { ok: false, message: '目标【空城】，无法成为【杀】的目标' };
      const dist = calcDistance(room.seats, player.seat, target.seat);
      const range = getAttackRange(player);
      if (dist > range) return { ok: false, message: `距离 ${dist} 超出攻击范围 ${range}` };

      cards.forEach((c) => removeHandCard(room, player, c.id, true));
      player.shaUsed += 1;
      player.usedShaThisTurn = true;
      addLog(room, `⚔️ ${player.name} 对 ${target.name} 使用【杀】${asSkill ? `（${asSkill}）` : ''}`);
      resolveSha(room, player, target, primary, afterPlay);
      return { ok: true };
    }

    // 延时锦囊
    if (effectiveKey === 'lebusishu') {
      const target = room.seats[Number(msg.targetSeat)];
      if (!target || !target.alive || target.seat === player.seat) return { ok: false, message: '请选择目标角色' };
      if (hasSkill(target, 'qianxun')) return { ok: false, message: '目标【谦逊】，免疫【乐不思蜀】' };
      if (target.judges.some((j) => j.key === 'lebusishu')) return { ok: false, message: '目标判定区已有【乐不思蜀】' };
      removeHandCard(room, player, primary.id, false);
      target.judges.push({ card: primary, key: 'lebusishu' });
      pushTableCard(room, { ...primary, key: 'lebusishu' }, player, '延时');
      addLog(room, `🎭 ${player.name} 对 ${target.name} 使用【乐不思蜀】`);
      broadcastState(room, makeFx('trick', {
        actor: player,
        target,
        card: { ...primary, key: 'lebusishu' },
        label: '乐不思蜀',
        sub: `${actorDisplayName(player)} → ${actorDisplayName(target)}`,
      }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    if (effectiveKey === 'shandian') {
      if (player.judges.some((j) => j.key === 'shandian')) return { ok: false, message: '判定区已有【闪电】' };
      removeHandCard(room, player, primary.id, false);
      player.judges.push({ card: primary, key: 'shandian' });
      pushTableCard(room, primary, player, '延时');
      addLog(room, `🌩️ ${player.name} 挂起【闪电】！`);
      broadcastState(room, makeFx('trick', {
        actor: player,
        card: primary,
        label: '闪电',
        sub: `${actorDisplayName(player)} 挂起延时锦囊`,
      }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    // 非延时锦囊 — 黄月英【集智】
    const triggerJizhi = () => {
      if (meta.category === 'trick' && hasSkill(player, 'jizhi')) {
        drawCards(room, player, 1);
        addLog(room, `${player.name} 发动【集智】，摸 1 张牌！`);
      }
    };

    if (effectiveKey === 'wuzhong') {
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      addLog(room, `📜 ${player.name} 使用【无中生有】`);
      broadcastState(room, makeFx('trick', {
        actor: player,
        card: primary,
        label: '无中生有',
        sub: `${actorDisplayName(player)} 摸 2 张牌`,
      }));
      askWuxie(room, '无中生有', player.seat, player.seat, false, (negated) => {
        if (!negated) drawCards(room, player, 2);
        else addLog(room, '🌀【无中生有】被【无懈可击】抵消！');
        afterPlay();
      });
      return { ok: true };
    }

    if (effectiveKey === 'guohe') {
      const target = room.seats[Number(msg.targetSeat)];
      if (!target || !target.alive || target.seat === player.seat || countAllCards(target) === 0) {
        return { ok: false, message: '请选择一名有牌的目标' };
      }
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      addLog(room, `🔥 ${player.name} 对 ${target.name} 使用【过河拆桥】`);
      broadcastState(room, makeFx('trick', {
        actor: player,
        target,
        card: { ...primary, key: 'guohe' },
        label: '过河拆桥',
        sub: `${actorDisplayName(player)} → ${actorDisplayName(target)}`,
      }));
      askWuxie(room, '过河拆桥', player.seat, target.seat, false, (negated) => {
        if (!negated) {
          const drop = takeRandomCardFrom(room, target, null, true);
          if (drop) addLog(room, `弃置了 ${target.name} 的 ${cardText(drop)}`);
        } else {
          addLog(room, '🌀【过河拆桥】被【无懈可击】抵消！');
        }
        afterPlay();
      });
      return { ok: true };
    }

    if (effectiveKey === 'shunshou') {
      const target = room.seats[Number(msg.targetSeat)];
      if (!target || !target.alive || target.seat === player.seat || countAllCards(target) === 0) {
        return { ok: false, message: '请选择距离为 1 且有牌的目标' };
      }
      if (hasSkill(target, 'qianxun')) return { ok: false, message: '目标【谦逊】，免疫【顺手牵羊】' };
      const dist = calcDistance(room.seats, player.seat, target.seat);
      if (dist > 1 && !hasSkill(player, 'qicai')) return { ok: false, message: `距离 ${dist}，顺手牵羊需距离 1` };
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      addLog(room, `🦊 ${player.name} 对 ${target.name} 使用【顺手牵羊】`);
      broadcastState(room, makeFx('trick', {
        actor: player,
        target,
        card: primary,
        steal: true,
        label: '顺手牵羊',
        sub: `${actorDisplayName(player)} → ${actorDisplayName(target)}`,
      }));
      askWuxie(room, '顺手牵羊', player.seat, target.seat, false, (negated) => {
        if (!negated) {
          const got = takeRandomCardFrom(room, target, player, false);
          if (got) addLog(room, `${player.name} 顺走了 ${target.name} 的一张牌`);
        } else {
          addLog(room, '🌀【顺手牵羊】被【无懈可击】抵消！');
        }
        afterPlay();
      });
      return { ok: true };
    }

    if (effectiveKey === 'juedou') {
      const target = room.seats[Number(msg.targetSeat)];
      if (!target || !target.alive || target.seat === player.seat) return { ok: false, message: '请选择决斗目标' };
      if (hasSkill(target, 'kongcheng') && target.hand.length === 0) return { ok: false, message: '目标【空城】，无法成为【决斗】目标' };
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      addLog(room, `⚡ ${player.name} 向 ${target.name} 发起【决斗】！`);
      askWuxie(room, '决斗', player.seat, target.seat, false, (negated) => {
        if (!negated) resolveDuel(room, player, target, primary, afterPlay);
        else {
          addLog(room, '🌀【决斗】被【无懈可击】抵消！');
          afterPlay();
        }
      });
      return { ok: true };
    }

    if (effectiveKey === 'nanman' || effectiveKey === 'wanjian') {
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      addLog(room, `${meta.icon} ${player.name} 发动群体锦囊【${meta.name}】！`);
      const targetSeats = getAliveSeats(room).filter((s) => s.seat !== player.seat).map((s) => s.seat);
      broadcastState(room, makeFx('aoe', {
        actor: player,
        card: primary,
        seat: player.seat,
        targetSeats,
        label: meta.name,
        sub: `${actorDisplayName(player)} 发动群体锦囊`,
      }));
      resolveAoe(room, player, effectiveKey, primary, afterPlay);
      return { ok: true };
    }

    if (effectiveKey === 'taoyuan') {
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      addLog(room, `🌸 ${player.name} 使用【桃园结义】，全场受伤角色各回 1 血！`);
      const aliveSeats = getAliveSeats(room);
      for (const p of aliveSeats) {
        if (p.hp < p.maxHp) p.hp += 1;
      }
      broadcastState(room, makeFx('heal', {
        actor: player,
        card: primary,
        seat: player.seat,
        targetSeats: aliveSeats.map((s) => s.seat),
        label: '桃园结义',
        sub: `${actorDisplayName(player)} 令全场各回 1 血`,
      }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    if (effectiveKey === 'wugu') {
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      const alive = getAliveSeats(room);
      const pool = drawCards(room, null, alive.length);
      addLog(room, `🌾 ${player.name} 使用【五谷丰登】，亮出 ${pool.length} 张牌轮流挑选！`);
      const openFx = makeFx('aoe', {
        actor: player,
        card: primary,
        seat: player.seat,
        targetSeats: alive.map((s) => s.seat),
        label: '五谷丰登',
        sub: `${actorDisplayName(player)} 亮出 ${pool.length} 张牌轮流挑选`,
      });
      const startIdx = alive.findIndex((s) => s.seat === player.seat);
      const queue = [];
      for (let i = 0; i < alive.length; i += 1) {
        queue.push(alive[(startIdx + i) % alive.length].seat);
      }
      const pickNext = (pendingFx = null) => {
        if (queue.length === 0 || pool.length === 0) {
          while (pool.length) room.discardPile.push(pool.pop());
          if (pendingFx) {
            room.pending = null;
            broadcastState(room, pendingFx);
            if (!checkVictory(room)) {
              if (!player.alive) nextTurn(room);
              else scheduleBotIfNeeded(room);
            }
          } else {
            afterPlay();
          }
          return;
        }
        const seatIdx = queue.shift();
        const picker = room.seats[seatIdx];
        if (!picker || !picker.alive) {
          pickNext(pendingFx);
          return;
        }
        room.pending = {
          type: 'wugu_pick',
          responderSeat: picker.seat,
          pool,
          onResolved: (cardId) => {
            const idx = pool.findIndex((c) => c.id === cardId);
            const [chosen] = pool.splice(idx >= 0 ? idx : 0, 1);
            let claimFx = null;
            if (chosen) {
              picker.hand.push(chosen);
              const cname = CARD_META[chosen.key]?.name || chosen.key;
              addLog(room, `🌾 ${picker.name} 领取了 ${cardText(chosen)}`);
              claimFx = makeFx('wugu_pick', {
                actor: picker,
                card: chosen,
                label: `领取【${cname}】`,
                sub: `${actorDisplayName(picker)} 拿走 ${cardText(chosen)}`,
              });
            }
            pickNext(claimFx);
          },
        };
        broadcastState(room, pendingFx);
        scheduleBotIfNeeded(room);
      };
      pickNext(openFx);
      return { ok: true };
    }

    if (effectiveKey === 'jiedao') {
      const target = room.seats[Number(msg.targetSeat)];
      if (!target || !target.alive || target.seat === player.seat || !target.equip.weapon) {
        return { ok: false, message: '请选择一名装备了武器的其他角色' };
      }
      removeHandCard(room, player, primary.id, true);
      triggerJizhi();
      const weapon = removeEquipCard(room, target, 'weapon', false);
      if (weapon) {
        player.hand.push(weapon);
        addLog(room, `🗡️ ${player.name} 使用【借刀杀人】，缴获了 ${target.name} 的【${CARD_META[weapon.key].name}】！`);
      }
      broadcastState(room, makeFx('trick', {
        actor: player,
        target,
        card: weapon || primary,
        steal: true,
        label: '借刀杀人',
        sub: `${actorDisplayName(player)} 缴获 ${actorDisplayName(target)} 武器`,
      }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    return { ok: false, message: '该牌不能在出牌阶段直接使用' };
  }

  // ================= ACTIVE HERO SKILLS =================
  function handleActiveSkill(room, player, msg) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat || room.turnPhase !== 'play' || room.pending) {
      return { ok: false, message: '当前不能发动主动技' };
    }
    const skillId = msg.skillId;

    if (skillId === 'kurou') {
      if (!hasSkill(player, 'kurou')) return { ok: false, message: '你没有【苦肉】' };
      player.hp -= 1;
      addLog(room, `🔥 ${player.name} 发动【苦肉】，自损 1 血摸 2 张牌！`);
      if (player.hp <= 0) {
        startDyingSequence(room, player, null, () => {
          if (player.alive) drawCards(room, player, 2);
          broadcastState(room, makeFx('skill', { actor: player, label: '苦肉！', sub: `${actorDisplayName(player)} 自损 1 血摸 2 牌` }));
          scheduleBotIfNeeded(room);
        });
      } else {
        drawCards(room, player, 2);
        broadcastState(room, makeFx('skill', { actor: player, label: '苦肉！', sub: `${actorDisplayName(player)} 自损 1 血摸 2 牌` }));
        scheduleBotIfNeeded(room);
      }
      return { ok: true };
    }

    if (skillId === 'zhiheng') {
      if (!hasSkill(player, 'zhiheng') || player.skillUsed.zhiheng) return { ok: false, message: '【制衡】每回合限一次' };
      const ids = Array.isArray(msg.cardIds) ? msg.cardIds : [];
      if (ids.length === 0) return { ok: false, message: '请先点选要制衡弃置的手牌' };
      let dropped = 0;
      ids.forEach((id) => {
        if (removeHandCard(room, player, id, true)) dropped += 1;
      });
      if (dropped === 0) return { ok: false, message: '未找到选中的手牌' };
      player.skillUsed.zhiheng = true;
      drawCards(room, player, dropped);
      addLog(room, `⚖️ ${player.name} 发动【制衡】，弃 ${dropped} 摸 ${dropped}！`);
      broadcastState(room, makeFx('skill', { actor: player, label: '制衡！', sub: `${actorDisplayName(player)} 弃 ${dropped} 摸 ${dropped}` }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    if (skillId === 'rende') {
      if (!hasSkill(player, 'rende')) return { ok: false, message: '你没有【仁德】' };
      const target = room.seats[Number(msg.targetSeat)];
      const ids = Array.isArray(msg.cardIds) ? msg.cardIds : [];
      if (!target || !target.alive || target.seat === player.seat || ids.length === 0) {
        return { ok: false, message: '请选定手牌与目标角色发动【仁德】' };
      }
      let given = 0;
      ids.forEach((id) => {
        const c = removeHandCard(room, player, id, false);
        if (c) {
          target.hand.push(c);
          given += 1;
        }
      });
      player.rendeGiven += given;
      addLog(room, `🤝 ${player.name} 发动【仁德】，将 ${given} 张牌交给 ${target.name}`);
      if (player.rendeGiven >= 2 && !player.rendeHealed && player.hp < player.maxHp) {
        player.rendeHealed = true;
        player.hp += 1;
        addLog(room, `💚 ${player.name}【仁德】累计给满 2 张，回复 1 点体力！`);
      }
      broadcastState(room, makeFx('skill', {
        actor: player,
        target,
        transfer: true,
        label: '仁德！',
        sub: `${actorDisplayName(player)} 赠 ${given} 牌予 ${actorDisplayName(target)}`,
      }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    if (skillId === 'qingnang') {
      if (!hasSkill(player, 'qingnang') || player.skillUsed.qingnang) return { ok: false, message: '【青囊】每回合限一次' };
      const ids = Array.isArray(msg.cardIds) ? msg.cardIds : [];
      const target = room.seats[Number(msg.targetSeat ?? player.seat)];
      if (!target || !target.alive || target.hp >= target.maxHp) return { ok: false, message: '请选择已受伤的角色' };
      if (ids.length !== 1) return { ok: false, message: '【青囊】需弃置 1 张手牌' };
      if (!removeHandCard(room, player, ids[0], true)) return { ok: false, message: '手牌无效' };
      player.skillUsed.qingnang = true;
      target.hp = Math.min(target.maxHp, target.hp + 1);
      addLog(room, `💚 ${player.name} 发动【青囊】，令 ${target.name} 回复 1 点体力！`);
      broadcastState(room, makeFx('heal', { actor: player, target, label: '青囊 +1', sub: `${actorDisplayName(player)} 医治 ${actorDisplayName(target)}` }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    if (skillId === 'jieyin') {
      if (!hasSkill(player, 'jieyin') || player.skillUsed.jieyin) return { ok: false, message: '【结姻】每回合限一次' };
      const ids = Array.isArray(msg.cardIds) ? msg.cardIds : [];
      const target = room.seats[Number(msg.targetSeat)];
      const tg = target ? GENERAL_MAP[target.generalId] : null;
      if (!target || !target.alive || !tg || tg.gender !== 'M' || target.hp >= target.maxHp) {
        return { ok: false, message: '请选择一名已受伤的男性角色' };
      }
      if (ids.length !== 2) return { ok: false, message: '【结姻】需弃置 2 张手牌' };
      ids.forEach((id) => removeHandCard(room, player, id, true));
      player.skillUsed.jieyin = true;
      target.hp = Math.min(target.maxHp, target.hp + 1);
      if (player.hp < player.maxHp) player.hp += 1;
      addLog(room, `💕 ${player.name} 发动【结姻】，与 ${target.name} 各回复 1 点体力！`);
      broadcastState(room, makeFx('heal', { actor: player, target, label: '结姻 +1', sub: `${actorDisplayName(player)} 与 ${actorDisplayName(target)} 各回 1 血` }));
      scheduleBotIfNeeded(room);
      return { ok: true };
    }

    if (skillId === 'fanjian') {
      if (!hasSkill(player, 'fanjian') || player.skillUsed.fanjian) return { ok: false, message: '【反间】每回合限一次' };
      if (player.hand.length === 0) return { ok: false, message: '手牌为空无法发动【反间】' };
      const target = room.seats[Number(msg.targetSeat)];
      if (!target || !target.alive || target.seat === player.seat) return { ok: false, message: '请选择目标角色' };
      player.skillUsed.fanjian = true;
      const idx = Math.floor(Math.random() * player.hand.length);
      const [picked] = player.hand.splice(idx, 1);
      target.hand.push(picked);
      const guessedSuit = ['spade', 'heart', 'club', 'diamond'][Math.floor(Math.random() * 4)];
      addLog(room, `🎭 ${player.name} 对 ${target.name} 发动【反间】，抽出 ${cardText(picked)}（目标猜 ${SUIT_SYMBOL[guessedSuit]}）`);
      broadcastState(room, makeFx('skill', { actor: player, target, transfer: true, label: '反间！', sub: `${actorDisplayName(player)} → ${actorDisplayName(target)}` }));
      if (picked.suit !== guessedSuit) {
        applyDamage(room, player, target, 1, null, () => {
          broadcastState(room);
          scheduleBotIfNeeded(room);
        });
      } else {
        addLog(room, `${target.name} 猜中花色，免受伤害！`);
        broadcastState(room);
        scheduleBotIfNeeded(room);
      }
      return { ok: true };
    }

    if (skillId === 'lijian') {
      if (!hasSkill(player, 'lijian') || player.skillUsed.lijian) return { ok: false, message: '【离间】每回合限一次' };
      const ids = Array.isArray(msg.cardIds) ? msg.cardIds : [];
      if (ids.length !== 1) return { ok: false, message: '【离间】需弃置 1 张手牌' };
      const males = getAliveSeats(room).filter((s) => s.seat !== player.seat && GENERAL_MAP[s.generalId]?.gender === 'M');
      if (males.length < 2) return { ok: false, message: '场上存活男性不足 2 名' };
      const targetA = room.seats[Number(msg.targetSeat)] || males[0];
      const targetB = males.find((m) => m.seat !== targetA.seat);
      if (!targetA || !targetB) return { ok: false, message: '离间目标无效' };
      removeHandCard(room, player, ids[0], true);
      player.skillUsed.lijian = true;
      addLog(room, `💃 ${player.name} 发动【离间】，令 ${targetA.name} 与 ${targetB.name} 决斗！`);
      broadcastState(room, makeFx('skill', {
        actor: player,
        target: targetA,
        targetSeats: [targetA.seat, targetB.seat],
        clashSeats: [targetA.seat, targetB.seat],
        label: '离间！',
        sub: `令 ${actorDisplayName(targetA)} 与 ${actorDisplayName(targetB)} 决斗`,
      }));
      resolveDuel(room, targetA, targetB, null, () => {
        broadcastState(room);
        scheduleBotIfNeeded(room);
      });
      return { ok: true };
    }

    return { ok: false, message: '未知技能' };
  }

  // ================= PENDING RESPONSE HANDLER =================
  function handleRespond(room, player, msg) {
    const p = room.pending;
    if (!p || p.responderSeat !== player.seat) return { ok: false, message: '当前无需你响应' };

    if (p.type === 'discard') {
      const ids = Array.isArray(msg.cardIds) ? msg.cardIds : [];
      if (ids.length !== p.needCount) return { ok: false, message: `请选择恰好 ${p.needCount} 张手牌弃置` };
      ids.forEach((id) => removeHandCard(room, player, id, true));
      addLog(room, `${player.name} 弃置了 ${ids.length} 张手牌`);
      room.pending = null;
      endTurn(room, player);
      return { ok: true };
    }

    if (p.type === 'wugu_pick') {
      const cb = p.onResolved;
      room.pending = null;
      cb(msg.cardId);
      return { ok: true };
    }

    if (msg.pass) {
      const cb = p.onResolved;
      room.pending = null;
      cb(false);
      return { ok: true };
    }

    const card = player.hand.find((c) => c.id === msg.cardId);
    if (!card) return { ok: false, message: '请选择有效手牌' };

    if (p.type === 'respond_shan') {
      if (!canUseAsShan(player, card)) return { ok: false, message: '该牌不能当作【闪】打出' };
      removeHandCard(room, player, card.id, true);
      p.usedCount += 1;
      addLog(room, `🛡️ ${player.name} 打出 ${cardText(card)}（闪）`);
      broadcastState(room, makeFx('respond', {
        actor: player,
        card: { ...card, key: 'shan' },
        label: '闪！',
        sub: `${actorDisplayName(player)} 闪避攻击`,
      }));
      if (p.usedCount >= p.needed) {
        const cb = p.onResolved;
        room.pending = null;
        cb(true);
      } else {
        p.reason = `还需打出 ${p.needed - p.usedCount} 张【闪】`;
        broadcastState(room);
        scheduleBotIfNeeded(room);
      }
      return { ok: true };
    }

    if (p.type === 'respond_sha') {
      if (!canUseAsSha(player, card)) return { ok: false, message: '该牌不能当作【杀】打出' };
      removeHandCard(room, player, card.id, true);
      p.usedCount += 1;
      addLog(room, `⚔️ ${player.name} 打出 ${cardText(card)}（杀）`);
      broadcastState(room, makeFx('respond', {
        actor: player,
        card: { ...card, key: 'sha' },
        label: '打出【杀】',
        sub: `${actorDisplayName(player)} 响应打出杀`,
      }));
      if (p.usedCount >= p.needed) {
        const cb = p.onResolved;
        room.pending = null;
        cb(true);
      } else {
        p.reason = `还需打出 ${p.needed - p.usedCount} 张【杀】`;
        broadcastState(room);
        scheduleBotIfNeeded(room);
      }
      return { ok: true };
    }

    if (p.type === 'respond_tao') {
      if (!canUseAsTao(room, player, card)) return { ok: false, message: '该牌不能当作【桃】使用' };
      removeHandCard(room, player, card.id, true);
      const dying = room.seats[p.dyingSeat];
      if (dying) {
        let heal = 1;
        // 孙权主公技【救援】：吴将救主额外 +1 血
        if (hasSkill(dying, 'jiuyuan') && dying.role === 'lord' && GENERAL_MAP[player.generalId]?.faction === 'wu' && player.seat !== dying.seat) {
          heal = 2;
          addLog(room, `💚 ${player.name} 触发主公技【救援】，为 ${dying.name} 回复 2 点体力！`);
        } else {
          addLog(room, `🍑 ${player.name} 对 ${dying.name} 使用【桃】救回 1 点体力！`);
        }
        dying.hp = Math.min(dying.maxHp, dying.hp + heal);
        broadcastState(room, makeFx('heal', {
          actor: player,
          target: dying,
          card: { ...card, key: 'tao' },
          label: `桃 +${heal}`,
          sub: `${actorDisplayName(player)} 救回 ${actorDisplayName(dying)}`,
        }));
      }
      const cb = p.onResolved;
      room.pending = null;
      cb(true);
      return { ok: true };
    }

    if (p.type === 'respond_wuxie') {
      if (card.key !== 'wuxie') return { ok: false, message: '请打出【无懈可击】' };
      removeHandCard(room, player, card.id, true);
      addLog(room, `🌀 ${player.name} 打出【无懈可击】！`);
      broadcastState(room, makeFx('trick', {
        actor: player,
        card,
        label: '无懈可击！',
        sub: `${actorDisplayName(player)} 抵消锦囊效果`,
      }));
      const cb = p.onResolved;
      room.pending = null;
      cb(true);
      return { ok: true };
    }

    return { ok: false, message: '无法响应' };
  }

  // ================= AI BOT CONTROLLER =================
  function scheduleBotIfNeeded(room) {
    clearBotTimer(room);
    if (room.phase !== 'playing') return;

    const actorSeat = room.pending ? room.pending.responderSeat : room.currentSeat;
    const bot = room.seats[actorSeat];
    if (!bot || !bot.isBot || !bot.alive) return;

    // Give players plenty of time to clearly read each played card / skill transition
    const delayMs = room.pending?.type === 'discard' || room.pending?.type === 'wugu_pick' ? 1250 : 1650;
    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing') return;
      runBotStep(room, bot);
    }, delayMs);
  }

  function runBotStep(room, bot) {
    if (room.pending && room.pending.responderSeat === bot.seat) {
      const p = room.pending;
      if (p.type === 'discard') {
        // 优先保留桃、闪、杀、无懈
        const sorted = [...bot.hand].sort((a, b) => {
          const val = (c) => (c.key === 'tao' ? 10 : c.key === 'shan' ? 8 : c.key === 'wuxie' ? 7 : c.key === 'sha' ? 6 : 2);
          return val(a) - val(b);
        });
        handleRespond(room, bot, { cardIds: sorted.slice(0, p.needCount).map((c) => c.id) });
        return;
      }
      if (p.type === 'wugu_pick') {
        const pick = p.pool.find((c) => c.key === 'tao' || c.key === 'wuzhong') || p.pool[0];
        handleRespond(room, bot, { cardId: pick?.id });
        return;
      }
      if (p.type === 'respond_shan') {
        const c = bot.hand.find((h) => canUseAsShan(bot, h));
        if (c) handleRespond(room, bot, { cardId: c.id });
        else handleRespond(room, bot, { pass: true });
        return;
      }
      if (p.type === 'respond_sha') {
        const c = bot.hand.find((h) => canUseAsSha(bot, h));
        if (c) handleRespond(room, bot, { cardId: c.id });
        else handleRespond(room, bot, { pass: true });
        return;
      }
      if (p.type === 'respond_tao') {
        const dying = room.seats[p.dyingSeat];
        const wantSave = dying && isAlly(room, bot, dying);
        const c = wantSave ? bot.hand.find((h) => canUseAsTao(room, bot, h)) : null;
        if (c) handleRespond(room, bot, { cardId: c.id });
        else handleRespond(room, bot, { pass: true });
        return;
      }
      if (p.type === 'respond_wuxie') {
        const target = room.seats[p.targetSeat];
        const protect = target && isAlly(room, bot, target) && !p.currentNegated && p.trickName !== '无中生有';
        const c = protect ? bot.hand.find((h) => h.key === 'wuxie') : null;
        if (c) handleRespond(room, bot, { cardId: c.id });
        else handleRespond(room, bot, { pass: true });
        return;
      }
      return;
    }

    if (room.currentSeat !== bot.seat || room.turnPhase !== 'play') return;

    const enemies = getAliveSeats(room).filter((o) => o.seat !== bot.seat && !isAlly(room, bot, o));
    const allies = getAliveSeats(room).filter((o) => isAlly(room, bot, o));

    // 1. 受伤吃桃
    if (bot.hp < bot.maxHp) {
      const tao = bot.hand.find((c) => c.key === 'tao');
      if (tao && handlePlayCard(room, bot, { cardId: tao.id }).ok) return;
    }

    // 2. 华佗青囊治疗队友
    if (hasSkill(bot, 'qingnang') && !bot.skillUsed.qingnang && bot.hand.length >= 2) {
      const injured = allies.find((a) => a.hp < a.maxHp);
      if (injured && handleActiveSkill(room, bot, { skillId: 'qingnang', targetSeat: injured.seat, cardIds: [bot.hand[0].id] }).ok) return;
    }

    // 3. 装备牌
    const eq = bot.hand.find((c) => CARD_META[c.key]?.category === 'equip' && !bot.equip[CARD_META[c.key].slot]);
    if (eq && handlePlayCard(room, bot, { cardId: eq.id }).ok) return;

    // 4. 无中生有 / 五谷丰登 / 桃园结义
    const wuzhong = bot.hand.find((c) => c.key === 'wuzhong');
    if (wuzhong && handlePlayCard(room, bot, { cardId: wuzhong.id }).ok) return;

    const taoyuan = bot.hand.find((c) => c.key === 'taoyuan');
    if (taoyuan && allies.filter((a) => a.hp < a.maxHp).length >= enemies.filter((e) => e.hp < e.maxHp).length && bot.hp < bot.maxHp) {
      if (handlePlayCard(room, bot, { cardId: taoyuan.id }).ok) return;
    }

    const wugu = bot.hand.find((c) => c.key === 'wugu');
    if (wugu && handlePlayCard(room, bot, { cardId: wugu.id }).ok) return;

    // 5. 孙权制衡（手牌>=3）
    if (hasSkill(bot, 'zhiheng') && !bot.skillUsed.zhiheng && bot.hand.length >= 2) {
      const junk = bot.hand.filter((c) => c.key !== 'tao' && c.key !== 'sha').slice(0, 2);
      if (junk.length > 0 && handleActiveSkill(room, bot, { skillId: 'zhiheng', cardIds: junk.map((c) => c.id) }).ok) return;
    }

    // 6. 南蛮 / 万箭
    const aoe = bot.hand.find((c) => c.key === 'nanman' || c.key === 'wanjian');
    if (aoe && enemies.length >= 1 && handlePlayCard(room, bot, { cardId: aoe.id }).ok) return;

    // 7. 顺手牵羊 / 过河拆桥 / 乐不思蜀
    const shun = bot.hand.find((c) => c.key === 'shunshou');
    if (shun) {
      const t = enemies.find((e) => countAllCards(e) > 0 && !hasSkill(e, 'qianxun') && (calcDistance(room.seats, bot.seat, e.seat) <= 1 || hasSkill(bot, 'qicai')));
      if (t && handlePlayCard(room, bot, { cardId: shun.id, targetSeat: t.seat }).ok) return;
    }
    const guohe = bot.hand.find((c) => c.key === 'guohe');
    if (guohe) {
      const t = enemies.find((e) => countAllCards(e) > 0);
      if (t && handlePlayCard(room, bot, { cardId: guohe.id, targetSeat: t.seat }).ok) return;
    }
    const le = bot.hand.find((c) => c.key === 'lebusishu');
    if (le) {
      const t = enemies.find((e) => !hasSkill(e, 'qianxun') && !e.judges.some((j) => j.key === 'lebusishu'));
      if (t && handlePlayCard(room, bot, { cardId: le.id, targetSeat: t.seat }).ok) return;
    }

    // 8. 决斗
    const juedou = bot.hand.find((c) => c.key === 'juedou');
    if (juedou && bot.hand.some((c) => canUseAsSha(bot, c))) {
      const t = enemies.find((e) => !(hasSkill(e, 'kongcheng') && e.hand.length === 0));
      if (t && handlePlayCard(room, bot, { cardId: juedou.id, targetSeat: t.seat }).ok) return;
    }

    // 9. 出杀（含关羽武圣）
    const unlimited = hasSkill(bot, 'paoxiao') || bot.equip.weapon?.key === 'zhuge';
    if (unlimited || bot.shaUsed < 1) {
      const range = getAttackRange(bot);
      const t = enemies
        .filter((e) => calcDistance(room.seats, bot.seat, e.seat) <= range && !(hasSkill(e, 'kongcheng') && e.hand.length === 0))
        .sort((a, b) => a.hp - b.hp)[0];
      if (t) {
        const sha = bot.hand.find((c) => c.key === 'sha');
        if (sha && handlePlayCard(room, bot, { cardId: sha.id, targetSeat: t.seat }).ok) return;
        if (hasSkill(bot, 'wusheng')) {
          const red = bot.hand.find((c) => isRedSuit(c.suit) && c.key !== 'tao');
          if (red && handlePlayCard(room, bot, { cardId: red.id, targetSeat: t.seat, asSkill: 'wusheng' }).ok) return;
        }
      }
    }

    // 10. 结束出牌阶段
    enterDiscardPhase(room, bot);
  }

  // ================= CLIENT MESSAGE ROUTER =================
  function handleMessage(client, msg) {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('sgs_')) return false;

    const token = sanitizeText(msg.playerToken || client.token || '', 64) || createId('tok');
    client.token = token;
    if (msg.name) {
      const cleanName = sanitizeText(msg.name, MAX_NICKNAME_LENGTH);
      if (cleanName) client.name = cleanName;
    }

    if (msg.type === 'sgs_create_room') {
      if (roomsMap.size >= MAX_ROOMS) {
        replyDirect(client, { type: 'error', message: '当前三国杀房间已满，请稍后再试' });
        return true;
      }
      if (client.roomCode && roomsMap.has(client.roomCode)) {
        detachClient(client, { voluntary: true });
      }
      const mode = VALID_MODES.has(msg.mode) ? msg.mode : 'id5';
      const maxPlayers = MODES[mode].players;
      const autoStart = Boolean(msg.autoStart);
      const code = generateRoomCode();
      const now = Date.now();

      const room = {
        code,
        gameType: 'sgs',
        mode,
        maxPlayers,
        hostToken: token,
        phase: 'waiting',
        round: 1,
        currentSeat: 0,
        turnPhase: 'play',
        deck: [],
        discardPile: [],
        lastDiscard: null,
        tableCards: [],
        pending: null,
        seats: Array(maxPlayers).fill(null),
        clients: new Map(),
        logs: [],
        chat: [],
        winnerTeam: null,
        winnerText: '',
        botTimer: null,
        createdAt: now,
        updatedAt: now,
        emptySince: null,
      };

      const displayName = sanitizeText(msg.name, MAX_NICKNAME_LENGTH) || client.name || '主公';
      client.name = displayName;
      room.seats[0] = createSeat(0, { token, name: displayName, isBot: false });
      room.clients.set(token, client);
      client.roomCode = code;
      roomsMap.set(code, room);

      addSystemChat(room, `${displayName} 创建了三国杀房间 #${code}（${MODES[mode].name}）`);

      if (autoStart) {
        fillMissingBots(room);
        startHeroPickPhase(room);
      } else {
        replyDirect(client, { type: 'sgs_state', state: serializeStateForClient(room, token) });
      }
      return true;
    }

    if (msg.type === 'sgs_join_room') {
      const code = normalizeRoomCode(msg.roomCode || '');
      const room = roomsMap.get(code);
      if (!room) {
        replyDirect(client, { type: 'error', message: '未找到该三国杀房间，请检查 6 位房号' });
        return true;
      }
      if (client.roomCode && client.roomCode !== code && roomsMap.has(client.roomCode)) {
        detachClient(client, { voluntary: true });
      }
      const displayName = sanitizeText(msg.name, MAX_NICKNAME_LENGTH) || client.name || '武将';
      client.name = displayName;
      client.roomCode = code;
      room.clients.set(token, client);
      room.emptySince = null;

      let existing = getSeatByToken(room, token);
      if (existing) {
        existing.connected = true;
        existing.name = displayName;
        addSystemChat(room, `${displayName} 重新连回战场`);
      } else {
        const emptyIdx = room.seats.findIndex((s) => s === null);
        if (emptyIdx !== -1 && room.phase === 'waiting') {
          room.seats[emptyIdx] = createSeat(emptyIdx, { token, name: displayName, isBot: false });
          addSystemChat(room, `${displayName} 加入了战局`);
        } else {
          const botSeat = room.seats.find((s) => s && s.isBot && s.alive);
          if (botSeat) {
            const old = botSeat.name;
            botSeat.isBot = false;
            botSeat.token = token;
            botSeat.name = displayName;
            botSeat.connected = true;
            addSystemChat(room, `${displayName} 接管了 ${old} 的席位！`);
          } else {
            addSystemChat(room, `${displayName} 进入观战`);
          }
        }
      }
      broadcastState(room);
      return true;
    }

    const room = client.roomCode ? roomsMap.get(client.roomCode) : null;
    if (!room) {
      replyDirect(client, { type: 'error', message: '尚未加入三国杀房间' });
      return true;
    }
    const mySeat = getSeatByToken(room, token);

    if (msg.type === 'sgs_leave_room') {
      detachClient(client, { voluntary: true });
      replyDirect(client, { type: 'sgs_left' });
      return true;
    }

    if (msg.type === 'sgs_fill_bots') {
      if (room.hostToken !== token || room.phase !== 'waiting') return true;
      const added = fillMissingBots(room);
      if (added > 0) {
        addSystemChat(room, `已自动补入 ${added} 名 AI 武将`);
        broadcastState(room);
      }
      return true;
    }

    if (msg.type === 'sgs_start_game') {
      if (room.hostToken !== token || room.phase !== 'waiting') return true;
      fillMissingBots(room);
      startHeroPickPhase(room);
      return true;
    }

    if (msg.type === 'sgs_rematch') {
      if (room.hostToken !== token) return true;
      startHeroPickPhase(room);
      return true;
    }

    if (msg.type === 'sgs_pick_hero') {
      if (room.phase !== 'pick_hero' || !mySeat || mySeat.generalId) return true;
      const gid = mySeat.pickChoices.includes(msg.generalId) ? msg.generalId : mySeat.pickChoices[0];
      applyHeroPick(room, mySeat, gid);
      addLog(room, `${mySeat.name} 选定了【${GENERAL_MAP[gid].name}】！`);
      if (room.seats.every((s) => !s || s.generalId)) {
        beginBattle(room);
      } else {
        broadcastState(room);
      }
      return true;
    }

    if (msg.type === 'sgs_chat') {
      const now = Date.now();
      if (now - (client.lastChatAt || 0) < 350) return true;
      const text = sanitizeText(msg.text, MAX_CHAT_LENGTH);
      if (!text) return true;
      client.lastChatAt = now;
      const entry = {
        id: createId('msg'),
        type: 'chat',
        sender: mySeat ? mySeat.name : client.name,
        text,
        ts: now,
      };
      room.chat.push(entry);
      if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
      broadcastEvent(room, { type: 'sgs_chat_message', message: entry });
      return true;
    }

    if (!mySeat || !mySeat.alive) {
      replyDirect(client, { type: 'error', message: '仅存活武将可执行此操作' });
      return true;
    }

    if (msg.type === 'sgs_play_card') {
      const res = handlePlayCard(room, mySeat, msg);
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    if (msg.type === 'sgs_use_skill') {
      const res = handleActiveSkill(room, mySeat, msg);
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    if (msg.type === 'sgs_end_play') {
      if (room.phase === 'playing' && room.currentSeat === mySeat.seat && room.turnPhase === 'play' && !room.pending) {
        enterDiscardPhase(room, mySeat);
      }
      return true;
    }

    if (msg.type === 'sgs_respond') {
      const res = handleRespond(room, mySeat, msg);
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    return false;
  }

  function detachClient(client, { voluntary = false } = {}) {
    if (!client || !client.roomCode) return;
    const room = roomsMap.get(client.roomCode);
    if (!room) {
      client.roomCode = null;
      return;
    }
    const seat = getSeatByToken(room, client.token);
    if (voluntary) {
      room.clients.delete(client.token);
      client.roomCode = null;
      if (seat) {
        if (room.phase === 'waiting') {
          room.seats[seat.seat] = null;
        } else {
          seat.isBot = true;
          seat.connected = false;
          if (!seat.generalId && seat.pickChoices.length > 0) {
            applyHeroPick(room, seat, seat.pickChoices[0]);
            if (room.phase === 'pick_hero' && room.seats.every((s) => !s || s.generalId)) {
              beginBattle(room);
            }
          }
          addSystemChat(room, `${seat.name} 离开战局，已由 AI 接管`);
          scheduleBotIfNeeded(room);
        }
        if (room.hostToken === seat.token) {
          const nextHuman = room.seats.find((s) => s && !s.isBot);
          if (nextHuman) room.hostToken = nextHuman.token;
        }
      }
    } else if (seat) {
      seat.connected = false;
    }

    if (getConnectedHumanCount(room) === 0) {
      room.emptySince = room.emptySince || Date.now();
    }
    broadcastState(room);
  }

  function pushSseReconnect(room, client) {
    if (!room || !client) return;
    room.clients.set(client.token, client);
    const seat = getSeatByToken(room, client.token);
    if (seat) seat.connected = true;
    room.emptySince = null;
    sendToClient(client, { type: 'sgs_state', state: serializeStateForClient(room, client.token) });
  }

  function getRoomSummary(code) {
    const room = roomsMap.get(code);
    if (!room) return null;
    return {
      exists: true,
      code: room.code,
      gameType: 'sgs',
      mode: room.mode,
      phase: room.phase,
      seatedCount: room.seats.filter(Boolean).length,
      maxPlayers: room.maxPlayers,
      isFull: room.seats.filter((s) => s && !s.isBot).length >= room.maxPlayers,
    };
  }

  function getOnlineStats() {
    let players = 0;
    for (const room of roomsMap.values()) players += getConnectedHumanCount(room);
    return { rooms: roomsMap.size, players };
  }

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of roomsMap.entries()) {
      const emptyExpired = room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS;
      const idleExpired = now - room.updatedAt > IDLE_ROOM_TTL_MS;
      if (emptyExpired || idleExpired) {
        clearBotTimer(room);
        roomsMap.delete(code);
      }
    }
  }

  return {
    handleMessage,
    detachClient,
    pushSseReconnect,
    getRoomSummary,
    getOnlineStats,
    cleanupExpired,
  };
}
