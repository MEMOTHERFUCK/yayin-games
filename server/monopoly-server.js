/**
 * 雅弈 · 大富翁（经典地产版 & 欢乐道具版）联机房间管理器
 * 支持 2–8 人房号约战、AI 机器人补位、断线重连、好友随时接管 AI 座位、WS + SSE 双通道。
 */

import crypto from 'node:crypto';
import {
  BOARD_LEN,
  BOARD_TILES,
  CHANCE_EVENTS,
  FATE_EVENTS,
  FREE_PARKING_INDEX,
  GO_LAND_BONUS,
  GO_SALARY,
  GO_TO_JAIL_INDEX,
  ITEM_CARDS,
  JAIL_BAIL,
  JAIL_INDEX,
  MAX_HAND_CARDS,
  MAX_JAIL_TURNS,
  MAX_LEVEL,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYER_TOKENS,
  aiChooseItemCard,
  aiPickLiquidationAction,
  aiPickUpgradeTile,
  aiShouldBuy,
  canBuildOnTile,
  computeNetWorth,
  computeRent,
  computeTaxAmount,
  createInitialTileStates,
  drawRandomItemCard,
} from '../public/js/monopoly-engine.js';

const MAX_ROOMS = 400;
const MAX_CHAT_HISTORY = 80;
const MAX_CHAT_LENGTH = 120;
const MAX_NICKNAME_LENGTH = 14;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60_000;
const VALID_MODES = new Set(['classic', 'fun']);
const VALID_CASH = new Set([10000, 15000, 20000]);
const VALID_ROUNDS = new Set([0, 25, 40, 60]);

const BOT_NAMES = [
  '钱夫人AI',
  '孙小美AI',
  '阿土伯AI',
  '金贝贝AI',
  '沙隆巴斯AI',
  '忍太郎AI',
  '乌咪AI',
  '大老千AI',
];

function createId(prefix = 'mn') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function createMonopolyManager({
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
    return entry;
  }

  function addLog(room, text) {
    room.logs.push({ id: createId('log'), text, ts: Date.now() });
    if (room.logs.length > 40) room.logs.shift();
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

  function getActivePlayers(room) {
    return room.seats.filter((s) => s && !s.bankrupt);
  }

  function getHumanCount(room) {
    return room.seats.filter((s) => s && !s.isBot).length;
  }

  function getConnectedHumanCount(room) {
    let count = 0;
    for (const s of room.seats) {
      if (s && !s.isBot && s.connected) count += 1;
    }
    for (const c of room.clients.values()) {
      if (!getSeatByToken(room, c.token) && isClientConnected(c)) count += 1;
    }
    return count;
  }

  function createSeatData(seatIndex, { token, name, isBot, startCash, mode }) {
    const tokenInfo = PLAYER_TOKENS[seatIndex % PLAYER_TOKENS.length];
    const cards = [];
    if (mode === 'fun') {
      cards.push(drawRandomItemCard(), drawRandomItemCard());
    }
    return {
      seat: seatIndex,
      token,
      name,
      isBot: Boolean(isBot),
      connected: !isBot,
      tokenId: tokenInfo.id,
      emoji: tokenInfo.emoji,
      color: tokenInfo.color,
      bg: tokenInfo.bg,
      pos: 0,
      cash: startCash,
      inJail: false,
      jailTurns: 0,
      bankrupt: false,
      cards,
      rentFreeCount: 0,
      fortuneTurns: 0,
      sleepTurns: 0,
      primedDice: null,
      stats: {
        rentEarned: 0,
        rentPaid: 0,
        propertiesBought: 0,
      },
    };
  }

  function giveItemCard(player, count = 1) {
    const added = [];
    for (let i = 0; i < count; i += 1) {
      if (player.cards.length >= MAX_HAND_CARDS) break;
      const cid = drawRandomItemCard();
      player.cards.push(cid);
      added.push(cid);
    }
    return added;
  }

  function serializeStateForClient(room, clientToken) {
    const mySeatObj = getSeatByToken(room, clientToken);
    const mySeat = mySeatObj ? mySeatObj.seat : -1;
    const isHost = room.hostToken === clientToken;

    const seats = room.seats.map((s) => {
      if (!s) return null;
      const netWorth = computeNetWorth(s, room.tileStates);
      return {
        seat: s.seat,
        name: s.name,
        isBot: s.isBot,
        connected: s.connected,
        tokenId: s.tokenId,
        emoji: s.emoji,
        color: s.color,
        bg: s.bg,
        pos: s.pos,
        cash: s.cash,
        netWorth,
        inJail: s.inJail,
        jailTurns: s.jailTurns,
        bankrupt: s.bankrupt,
        rentFreeCount: s.rentFreeCount,
        fortuneTurns: s.fortuneTurns,
        sleepTurns: s.sleepTurns,
        primedDice: s.seat === mySeat ? s.primedDice : Boolean(s.primedDice),
        cardCount: s.cards.length,
        cards: s.seat === mySeat ? [...s.cards] : null,
      };
    });

    const spectators = [];
    for (const c of room.clients.values()) {
      if (!getSeatByToken(room, c.token) && isClientConnected(c)) {
        spectators.push({ name: c.name });
      }
    }

    return {
      code: room.code,
      gameType: 'monopoly',
      mode: room.mode,
      maxPlayers: room.maxPlayers,
      startCash: room.startCash,
      maxRounds: room.maxRounds,
      phase: room.phase, // 'waiting' | 'playing' | 'finished'
      round: room.round,
      currentSeat: room.currentSeat,
      turnStep: room.turnStep, // 'roll' | 'decision' | 'debt' | 'end'
      doublesCount: room.doublesCount,
      canRollAgain: room.canRollAgain,
      lastDice: room.lastDice,
      jackpot: room.jackpot,
      pendingTile: room.pendingTile,
      pendingDebt: room.pendingDebt,
      tileStates: room.tileStates,
      seats,
      mySeat,
      isHost,
      spectators,
      winnerSeat: room.winnerSeat,
      rankings: room.rankings,
      finishReason: room.finishReason,
      lastEventCard: room.lastEventCard,
      logs: room.logs.slice(-18),
      chat: room.chat.slice(-40),
    };
  }

  function broadcastState(room, fx = null) {
    room.updatedAt = Date.now();
    for (const client of room.clients.values()) {
      if (!isClientConnected(client)) continue;
      sendToClient(client, {
        type: 'mono_state',
        state: serializeStateForClient(room, client.token),
        fx,
      });
    }
  }

  function broadcastEvent(room, payload) {
    for (const client of room.clients.values()) {
      if (!isClientConnected(client)) continue;
      sendToClient(client, payload);
    }
  }

  function fillMissingWithBots(room) {
    let added = 0;
    const usedNames = new Set(room.seats.filter(Boolean).map((s) => s.name));
    for (let i = 0; i < room.maxPlayers; i += 1) {
      if (room.seats[i]) continue;
      let bName = BOT_NAMES.find((n) => !usedNames.has(n)) || `AI大亨${i + 1}`;
      usedNames.add(bName);
      room.seats[i] = createSeatData(i, {
        token: `bot_${i}_${crypto.randomBytes(3).toString('hex')}`,
        name: bName,
        isBot: true,
        startCash: room.startCash,
        mode: room.mode,
      });
      added += 1;
    }
    return added;
  }

  function checkGameOver(room) {
    const active = getActivePlayers(room);
    if (active.length <= 1) {
      const winner = active[0] || room.seats.find(Boolean);
      finishGame(room, winner ? winner.seat : 0, 'last_standing');
      return true;
    }
    if (room.maxRounds > 0 && room.round > room.maxRounds) {
      const sorted = [...active].sort((a, b) => computeNetWorth(b, room.tileStates) - computeNetWorth(a, room.tileStates));
      finishGame(room, sorted[0].seat, 'round_limit');
      return true;
    }
    return false;
  }

  function finishGame(room, winnerSeat, reason) {
    clearBotTimer(room);
    room.phase = 'finished';
    room.winnerSeat = winnerSeat;
    room.finishReason = reason;
    room.turnStep = 'end';
    room.pendingTile = null;
    room.pendingDebt = null;

    const ranked = room.seats
      .filter(Boolean)
      .map((s) => ({
        seat: s.seat,
        name: s.name,
        emoji: s.emoji,
        color: s.color,
        isBot: s.isBot,
        bankrupt: s.bankrupt,
        cash: s.cash,
        netWorth: s.bankrupt ? 0 : computeNetWorth(s, room.tileStates),
        properties: BOARD_TILES.filter((t) => room.tileStates[t.index]?.owner === s.seat).length,
      }))
      .sort((a, b) => {
        if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
        return b.netWorth - a.netWorth;
      });
    room.rankings = ranked;

    const winner = room.seats[winnerSeat];
    const msg =
      reason === 'round_limit'
        ? `已达 ${room.maxRounds} 回合上限！${winner?.name || '玩家'} 以总资产 ¥${computeNetWorth(winner, room.tileStates)} 夺得大富翁桂冠！`
        : `${winner?.name || '玩家'} 成为全场唯一赢家，赢得大富翁胜利！`;
    addLog(room, msg);
    addSystemChat(room, msg);
    broadcastState(room, { kind: 'game_over', winnerSeat, reason });
  }

  function applyCashChange(room, player, delta, creditorSeat = null, cashDeltas = []) {
    player.cash += delta;
    cashDeltas.push({ seat: player.seat, delta });
    if (delta < 0 && creditorSeat !== null && creditorSeat !== undefined) {
      const creditor = room.seats[creditorSeat];
      if (creditor && !creditor.bankrupt) {
        const gain = Math.abs(delta);
        creditor.cash += gain;
        creditor.stats.rentEarned += gain;
        player.stats.rentPaid += gain;
        cashDeltas.push({ seat: creditor.seat, delta: gain });
      }
    }
    if (player.cash < 0) {
      room.pendingDebt = {
        seat: player.seat,
        creditorSeat: creditorSeat ?? null,
      };
      room.turnStep = 'debt';
      return true;
    }
    return false;
  }

  function executeBankruptcy(room, player) {
    const creditorSeat = room.pendingDebt?.creditorSeat ?? null;
    const creditor = creditorSeat !== null ? room.seats[creditorSeat] : null;
    player.bankrupt = true;
    player.cash = 0;
    player.inJail = false;
    player.cards = [];

    for (const tile of BOARD_TILES) {
      const st = room.tileStates[tile.index];
      if (!st || st.owner !== player.seat) continue;
      if (creditor && !creditor.bankrupt) {
        st.owner = creditor.seat;
        st.level = Math.max(0, Math.floor((st.level || 0) / 2));
        st.mortgaged = false;
      } else {
        st.owner = null;
        st.level = 0;
        st.mortgaged = false;
      }
    }

    room.pendingDebt = null;
    room.pendingTile = null;
    const note = creditor && !creditor.bankrupt
      ? `${player.name} 资金链断裂宣布破产，名下地产归 ${creditor.name} 接管！`
      : `${player.name} 资金链断裂宣布破产，名下地产收归银行！`;
    addLog(room, note);
    addSystemChat(room, note);

    if (!checkGameOver(room)) {
      advanceToNextPlayer(room, { kind: 'bankrupt', seat: player.seat });
    }
  }

  function advanceToNextPlayer(room, fx = null) {
    clearBotTimer(room);
    if (room.phase !== 'playing') return;
    if (checkGameOver(room)) return;

    const total = room.seats.length;
    let next = room.currentSeat;
    let wrapped = false;
    for (let step = 1; step <= total; step += 1) {
      const candidate = (room.currentSeat + step) % total;
      if (candidate <= room.currentSeat) wrapped = true;
      const p = room.seats[candidate];
      if (p && !p.bankrupt) {
        next = candidate;
        break;
      }
    }

    if (wrapped) {
      room.round += 1;
      if (checkGameOver(room)) return;
    }

    room.currentSeat = next;
    room.turnStep = 'roll';
    room.doublesCount = 0;
    room.canRollAgain = false;
    room.pendingTile = null;
    room.pendingDebt = null;
    room.lastEventCard = null;

    const current = room.seats[next];
    if (current && current.fortuneTurns > 0) {
      current.fortuneTurns -= 1;
    }

    // 冬眠卡跳过回合
    if (current && current.sleepTurns > 0) {
      current.sleepTurns -= 1;
      addLog(room, `${current.name} 正处于冬眠状态，跳过本回合 💤`);
      broadcastState(room, { ...(fx || {}), kind: 'sleep_skip', seat: current.seat });
      room.botTimer = setTimeout(() => {
        if (room.phase === 'playing' && room.currentSeat === current.seat) {
          advanceToNextPlayer(room);
        }
      }, 950);
      return;
    }

    broadcastState(room, fx);
    scheduleBotIfNeeded(room);
  }

  function movePlayerSteps(room, player, steps, { collectGo = true } = {}) {
    const path = [player.pos];
    let passedGo = false;
    let hitRoadblock = false;
    const dir = steps >= 0 ? 1 : -1;
    const count = Math.abs(steps);

    for (let i = 1; i <= count; i += 1) {
      const nextPos = (player.pos + dir + BOARD_LEN) % BOARD_LEN;
      if (dir > 0 && nextPos === 0 && collectGo) {
        passedGo = true;
      }
      player.pos = nextPos;
      path.push(nextPos);
      if (dir > 0 && room.mode === 'fun' && room.tileStates[nextPos]?.roadblock) {
        room.tileStates[nextPos].roadblock = false;
        hitRoadblock = true;
        break;
      }
    }

    return { path, passedGo, hitRoadblock };
  }

  function sendPlayerToJail(room, player) {
    player.pos = JAIL_INDEX;
    player.inJail = true;
    player.jailTurns = 0;
    room.canRollAgain = false;
    room.doublesCount = 0;
    room.turnStep = 'end';
    addLog(room, `${player.name} 被送进了拘留所 ⛓️`);
  }

  function resolveLanding(room, player, cashDeltas, movePath, extraFx = {}) {
    const tile = BOARD_TILES[player.pos];
    const st = room.tileStates[player.pos];
    room.pendingTile = null;
    room.lastEventCard = null;

    if (tile.type === 'go') {
      const bonus = player.fortuneTurns > 0 ? GO_LAND_BONUS * 2 : GO_LAND_BONUS;
      player.cash += bonus;
      cashDeltas.push({ seat: player.seat, delta: bonus });
      addLog(room, `${player.name} 精准停在起点，额外获得奖金 ¥${bonus}！`);
      finishLandingStep(room, player, cashDeltas, movePath, extraFx);
      return;
    }

    if (tile.type === 'jail') {
      addLog(room, `${player.name} 路过拘留所探监，平安无事。`);
      finishLandingStep(room, player, cashDeltas, movePath, extraFx);
      return;
    }

    if (tile.type === 'goto_jail') {
      sendPlayerToJail(room, player);
      broadcastState(room, { ...extraFx, kind: 'move', seat: player.seat, movePath, cashDeltas, jailed: true });
      scheduleBotIfNeeded(room);
      return;
    }

    if (tile.type === 'parking') {
      if (room.mode === 'fun') {
        const prize = Math.max(500, room.jackpot);
        room.jackpot = 0;
        player.cash += prize;
        cashDeltas.push({ seat: player.seat, delta: prize });
        const cards = giveItemCard(player, 1);
        const cardTxt = cards.length ? ` 并获得【${ITEM_CARDS[cards[0]].name}】` : '';
        addLog(room, `${player.name} 来到免费休假区，领走奖池 ¥${prize}${cardTxt}！`);
      } else {
        addLog(room, `${player.name} 在免费休假区悠闲歇脚。`);
      }
      finishLandingStep(room, player, cashDeltas, movePath, extraFx);
      return;
    }

    if (tile.type === 'tax') {
      const tax = computeTaxAmount(tile, player.cash);
      if (room.mode === 'fun') room.jackpot += tax;
      addLog(room, `${player.name} 触发「${tile.name}」，缴纳 ¥${tax}`);
      const inDebt = applyCashChange(room, player, -tax, null, cashDeltas);
      if (inDebt) {
        broadcastState(room, { ...extraFx, kind: 'move', seat: player.seat, movePath, cashDeltas });
        scheduleBotIfNeeded(room);
        return;
      }
      finishLandingStep(room, player, cashDeltas, movePath, extraFx);
      return;
    }

    if (tile.type === 'chance' || tile.type === 'fate') {
      const pool = tile.type === 'chance' ? CHANCE_EVENTS : FATE_EVENTS;
      const ev = pool[Math.floor(Math.random() * pool.length)];
      room.lastEventCard = {
        deck: tile.type === 'chance' ? '机会卡' : '命运卡',
        title: ev.title,
        text: ev.text,
        seat: player.seat,
        playerName: player.name,
      };
      let cardBonus = '';
      if (room.mode === 'fun') {
        const added = giveItemCard(player, 1);
        if (added.length) cardBonus = `（额外获赠道具【${ITEM_CARDS[added[0]].name}】）`;
      }
      addLog(room, `${player.name} 抽中【${ev.title}】：${ev.text}${cardBonus}`);

      if (ev.kind === 'cash') {
        if (ev.amount < 0 && room.mode === 'fun') room.jackpot += Math.abs(ev.amount);
        const inDebt = applyCashChange(room, player, ev.amount, null, cashDeltas);
        if (inDebt) {
          broadcastState(room, { ...extraFx, kind: 'event_card', seat: player.seat, movePath, cashDeltas, card: room.lastEventCard });
          scheduleBotIfNeeded(room);
          return;
        }
      } else if (ev.kind === 'jail') {
        sendPlayerToJail(room, player);
        broadcastState(room, { ...extraFx, kind: 'event_card', seat: player.seat, movePath, cashDeltas, card: room.lastEventCard, jailed: true });
        scheduleBotIfNeeded(room);
        return;
      } else if (ev.kind === 'repair') {
        let cost = 0;
        for (const t of BOARD_TILES) {
          const ts = room.tileStates[t.index];
          if (t.type === 'property' && ts?.owner === player.seat && ts.level > 0) {
            cost += ts.level >= MAX_LEVEL ? ev.hotelCost : ts.level * ev.houseCost;
          }
        }
        if (cost > 0) {
          if (room.mode === 'fun') room.jackpot += cost;
          const inDebt = applyCashChange(room, player, -cost, null, cashDeltas);
          if (inDebt) {
            broadcastState(room, { ...extraFx, kind: 'event_card', seat: player.seat, movePath, cashDeltas, card: room.lastEventCard });
            scheduleBotIfNeeded(room);
            return;
          }
        }
      } else if (ev.kind === 'per_property') {
        const ownCnt = BOARD_TILES.filter((t) => room.tileStates[t.index]?.owner === player.seat).length;
        const gain = ownCnt * ev.amount;
        if (gain > 0) {
          player.cash += gain;
          cashDeltas.push({ seat: player.seat, delta: gain });
        }
      } else if (ev.kind === 'collect_all') {
        let total = 0;
        for (const other of getActivePlayers(room)) {
          if (other.seat === player.seat) continue;
          const pay = Math.min(other.cash, ev.amount);
          other.cash -= pay;
          total += pay;
          cashDeltas.push({ seat: other.seat, delta: -pay });
        }
        player.cash += total;
        cashDeltas.push({ seat: player.seat, delta: total });
      } else if (ev.kind === 'pay_all') {
        const others = getActivePlayers(room).filter((o) => o.seat !== player.seat);
        const total = others.length * ev.amount;
        for (const other of others) {
          other.cash += ev.amount;
          cashDeltas.push({ seat: other.seat, delta: ev.amount });
        }
        const inDebt = applyCashChange(room, player, -total, null, cashDeltas);
        if (inDebt) {
          broadcastState(room, { ...extraFx, kind: 'event_card', seat: player.seat, movePath, cashDeltas, card: room.lastEventCard });
          scheduleBotIfNeeded(room);
          return;
        }
      } else if (ev.kind === 'move_to') {
        const deltaSteps = (ev.target - player.pos + BOARD_LEN) % BOARD_LEN;
        if (deltaSteps > 0) {
          const mv = movePlayerSteps(room, player, deltaSteps, { collectGo: ev.collectGo });
          movePath.push(...mv.path.slice(1));
          if (mv.passedGo && ev.collectGo) {
            const sal = player.fortuneTurns > 0 ? GO_SALARY * 2 : GO_SALARY;
            player.cash += sal;
            cashDeltas.push({ seat: player.seat, delta: sal });
          }
        }
      } else if (ev.kind === 'move_rel') {
        const mv = movePlayerSteps(room, player, ev.delta, { collectGo: ev.delta > 0 });
        movePath.push(...mv.path.slice(1));
        if (mv.passedGo && ev.delta > 0) {
          const sal = player.fortuneTurns > 0 ? GO_SALARY * 2 : GO_SALARY;
          player.cash += sal;
          cashDeltas.push({ seat: player.seat, delta: sal });
        }
      }

      finishLandingStep(room, player, cashDeltas, movePath, { ...extraFx, kind: 'event_card', card: room.lastEventCard });
      return;
    }

    // 地产或车站
    if (tile.type === 'property' || tile.type === 'station') {
      if (st.owner === null) {
        if (player.cash >= tile.price) {
          room.pendingTile = { tileIndex: tile.index, action: 'buy', price: tile.price };
          room.turnStep = 'decision';
          broadcastState(room, { ...extraFx, kind: 'move', seat: player.seat, movePath, cashDeltas });
          scheduleBotIfNeeded(room);
          return;
        }
        addLog(room, `${player.name} 到达「${tile.name}」，现金不足暂无法购买。`);
        finishLandingStep(room, player, cashDeltas, movePath, extraFx);
        return;
      }

      if (st.owner === player.seat) {
        if (tile.type === 'property') {
          const chk = canBuildOnTile(tile.index, room.tileStates, player.seat, room.mode);
          if (chk.ok && player.cash >= chk.cost) {
            room.pendingTile = { tileIndex: tile.index, action: 'upgrade', price: chk.cost };
            room.turnStep = 'decision';
            broadcastState(room, { ...extraFx, kind: 'move', seat: player.seat, movePath, cashDeltas });
            scheduleBotIfNeeded(room);
            return;
          }
        }
        addLog(room, `${player.name} 回到自家地盘「${tile.name}」。`);
        finishLandingStep(room, player, cashDeltas, movePath, extraFx);
        return;
      }

      // 踩到他人地产
      const owner = room.seats[st.owner];
      if (!owner || owner.bankrupt || st.mortgaged) {
        addLog(room, `${player.name} 经过「${tile.name}」（已抵押，免收过路费）。`);
        finishLandingStep(room, player, cashDeltas, movePath, extraFx);
        return;
      }

      const rent = computeRent(tile.index, room.tileStates, room.mode);
      if (player.fortuneTurns > 0) {
        addLog(room, `🧧 财神显灵！${player.name} 免付「${tile.name}」过路费 ¥${rent}！`);
        finishLandingStep(room, player, cashDeltas, movePath, extraFx);
        return;
      }
      if (player.rentFreeCount > 0) {
        player.rentFreeCount -= 1;
        addLog(room, `🛡️ 免租护盾生效！${player.name} 抵消「${tile.name}」过路费 ¥${rent}！`);
        finishLandingStep(room, player, cashDeltas, movePath, extraFx);
        return;
      }

      addLog(room, `${player.name} 停在 ${owner.name} 的「${tile.name}」，支付过路费 ¥${rent}`);
      const inDebt = applyCashChange(room, player, -rent, owner.seat, cashDeltas);
      if (inDebt) {
        broadcastState(room, { ...extraFx, kind: 'move', seat: player.seat, movePath, cashDeltas });
        scheduleBotIfNeeded(room);
        return;
      }
      finishLandingStep(room, player, cashDeltas, movePath, extraFx);
    }
  }

  function finishLandingStep(room, player, cashDeltas, movePath, extraFx = {}) {
    if (room.canRollAgain && !player.inJail) {
      room.turnStep = 'roll';
      room.canRollAgain = false;
      addLog(room, `${player.name} 掷出豹子，获得一次额外掷骰机会！`);
    } else {
      room.turnStep = 'end';
    }
    broadcastState(room, {
      ...extraFx,
      kind: extraFx.kind || 'move',
      seat: player.seat,
      movePath,
      cashDeltas,
    });
    scheduleBotIfNeeded(room);
  }

  function handleRollDice(room, player) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat || room.turnStep !== 'roll') return false;

    const cashDeltas = [];
    let d1;
    let d2;
    let isRemote = false;

    if (player.primedDice && player.primedDice >= 1 && player.primedDice <= 6) {
      d1 = player.primedDice;
      d2 = 0;
      player.primedDice = null;
      isRemote = true;
    } else {
      d1 = 1 + Math.floor(Math.random() * 6);
      d2 = 1 + Math.floor(Math.random() * 6);
    }

    const total = d1 + d2;
    const isDouble = !isRemote && d1 === d2;
    room.lastDice = { d1, d2, total, isDouble, isRemote, seat: player.seat };

    // 狱中判定
    if (player.inJail) {
      if (isDouble) {
        player.inJail = false;
        player.jailTurns = 0;
        addLog(room, `${player.name} 在拘留所掷出豹子 ${d1}+${d2}，成功脱狱！`);
      } else {
        player.jailTurns += 1;
        if (player.jailTurns >= MAX_JAIL_TURNS) {
          player.inJail = false;
          player.jailTurns = 0;
          if (room.mode === 'fun') room.jackpot += JAIL_BAIL;
          addLog(room, `${player.name} 服满 3 回合，缴纳保释金 ¥${JAIL_BAIL} 出狱并前进 ${total} 格`);
          const inDebt = applyCashChange(room, player, -JAIL_BAIL, null, cashDeltas);
          if (inDebt) {
            broadcastState(room, { kind: 'dice', seat: player.seat, dice: room.lastDice, cashDeltas });
            scheduleBotIfNeeded(room);
            return true;
          }
        } else {
          addLog(room, `${player.name} 掷出 ${d1}+${d2}（未出豹子），仍在拘留所（第 ${player.jailTurns}/${MAX_JAIL_TURNS} 回合）`);
          room.turnStep = 'end';
          broadcastState(room, { kind: 'dice', seat: player.seat, dice: room.lastDice, cashDeltas });
          scheduleBotIfNeeded(room);
          return true;
        }
      }
    } else if (isDouble) {
      room.doublesCount += 1;
      if (room.doublesCount >= 3) {
        addLog(room, `${player.name} 连续三次掷出豹子，涉嫌超速被送往拘留所！`);
        sendPlayerToJail(room, player);
        broadcastState(room, { kind: 'dice', seat: player.seat, dice: room.lastDice, jailed: true });
        scheduleBotIfNeeded(room);
        return true;
      }
      room.canRollAgain = true;
    } else {
      room.canRollAgain = false;
    }

    const mv = movePlayerSteps(room, player, total, { collectGo: true });
    if (mv.passedGo) {
      const salary = player.fortuneTurns > 0 ? GO_SALARY * 2 : GO_SALARY;
      player.cash += salary;
      cashDeltas.push({ seat: player.seat, delta: salary });
      let bonusCardTxt = '';
      if (room.mode === 'fun') {
        const added = giveItemCard(player, 1);
        if (added.length) bonusCardTxt = ` +【${ITEM_CARDS[added[0]].name}】`;
      }
      addLog(room, `${player.name} 经过起点，领取工资 ¥${salary}${bonusCardTxt}`);
    }
    if (mv.hitRoadblock) {
      addLog(room, `🚧 ${player.name} 撞上了路障，被迫停在「${BOARD_TILES[player.pos].name}」！`);
    }

    resolveLanding(room, player, cashDeltas, mv.path, { dice: room.lastDice, hitRoadblock: mv.hitRoadblock });
    return true;
  }

  function handleBuyProperty(room, player) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat || room.turnStep !== 'decision') return false;
    if (!room.pendingTile || room.pendingTile.action !== 'buy') return false;
    const tile = BOARD_TILES[room.pendingTile.tileIndex];
    const st = room.tileStates[tile.index];
    if (!tile || !st || st.owner !== null || player.cash < tile.price) return false;

    player.cash -= tile.price;
    player.stats.propertiesBought += 1;
    st.owner = player.seat;
    st.level = 0;
    st.mortgaged = false;
    room.pendingTile = null;

    addLog(room, `${player.name} 花费 ¥${tile.price} 买下「${tile.name}」！`);
    finishLandingStep(room, player, [{ seat: player.seat, delta: -tile.price }], null, { kind: 'buy', tileIndex: tile.index });
    return true;
  }

  function handleUpgradeProperty(room, player, tileIndex) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat) return { ok: false, message: '当前不是你的回合' };
    if (room.turnStep === 'debt') return { ok: false, message: '请先偿还欠款' };
    const chk = canBuildOnTile(tileIndex, room.tileStates, player.seat, room.mode);
    if (!chk.ok) return { ok: false, message: chk.reason };
    if (player.cash < chk.cost) return { ok: false, message: '现金不足以建房' };

    const tile = BOARD_TILES[tileIndex];
    const st = room.tileStates[tileIndex];
    player.cash -= chk.cost;
    st.level = (st.level || 0) + 1;
    const lvlLabel = st.level >= MAX_LEVEL ? '金酒店 🏨' : `${st.level} 级房屋 🏠`;
    addLog(room, `${player.name} 花费 ¥${chk.cost} 将「${tile.name}」升级为 ${lvlLabel}`);

    const wasLandingUpgrade = room.turnStep === 'decision' && room.pendingTile?.action === 'upgrade' && room.pendingTile.tileIndex === tileIndex;
    if (wasLandingUpgrade) {
      room.pendingTile = null;
      finishLandingStep(room, player, [{ seat: player.seat, delta: -chk.cost }], null, { kind: 'upgrade', tileIndex });
    } else {
      broadcastState(room, { kind: 'upgrade', seat: player.seat, tileIndex, cashDeltas: [{ seat: player.seat, delta: -chk.cost }] });
    }
    return { ok: true };
  }

  function handleSkipDecision(room, player) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat || room.turnStep !== 'decision') return false;
    const tile = room.pendingTile ? BOARD_TILES[room.pendingTile.tileIndex] : null;
    room.pendingTile = null;
    if (tile) addLog(room, `${player.name} 放弃操作「${tile.name}」`);
    finishLandingStep(room, player, [], null, { kind: 'skip' });
    return true;
  }

  function handleSellHouse(room, player, tileIndex) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat) return { ok: false, message: '非当前回合' };
    const tile = BOARD_TILES[tileIndex];
    const st = room.tileStates[tileIndex];
    if (!tile || tile.type !== 'property' || !st || st.owner !== player.seat || (st.level || 0) <= 0) {
      return { ok: false, message: '该地产没有可出售的房屋' };
    }
    const refund = Math.round(tile.buildCost * 0.5);
    st.level -= 1;
    player.cash += refund;
    addLog(room, `${player.name} 拆除「${tile.name}」1 级建筑，变现 ¥${refund}`);
    if (room.turnStep === 'debt' && player.cash >= 0) {
      room.pendingDebt = null;
      room.turnStep = room.canRollAgain ? 'roll' : 'end';
      room.canRollAgain = false;
    }
    broadcastState(room, { kind: 'sell', seat: player.seat, tileIndex, cashDeltas: [{ seat: player.seat, delta: refund }] });
    return { ok: true };
  }

  function handleMortgage(room, player, tileIndex) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat) return { ok: false, message: '非当前回合' };
    const tile = BOARD_TILES[tileIndex];
    const st = room.tileStates[tileIndex];
    if (!tile || (tile.type !== 'property' && tile.type !== 'station') || !st || st.owner !== player.seat) {
      return { ok: false, message: '不是你的地产' };
    }
    if (st.mortgaged) return { ok: false, message: '该地产已抵押' };
    if ((st.level || 0) > 0) return { ok: false, message: '请先拆除该地产上的房屋' };
    const amount = Math.round(tile.price * 0.5);
    st.mortgaged = true;
    player.cash += amount;
    addLog(room, `${player.name} 抵押「${tile.name}」，筹得资金 ¥${amount}`);
    if (room.turnStep === 'debt' && player.cash >= 0) {
      room.pendingDebt = null;
      room.turnStep = room.canRollAgain ? 'roll' : 'end';
      room.canRollAgain = false;
    }
    broadcastState(room, { kind: 'mortgage', seat: player.seat, tileIndex, cashDeltas: [{ seat: player.seat, delta: amount }] });
    return { ok: true };
  }

  function handleUnmortgage(room, player, tileIndex) {
    if (room.phase !== 'playing' || room.currentSeat !== player.seat) return { ok: false, message: '非当前回合' };
    const tile = BOARD_TILES[tileIndex];
    const st = room.tileStates[tileIndex];
    if (!tile || !st || st.owner !== player.seat || !st.mortgaged) {
      return { ok: false, message: '该地产未处于抵押状态' };
    }
    const cost = Math.round(tile.price * 0.55);
    if (player.cash < cost) return { ok: false, message: `赎回需 ¥${cost}，现金不足` };
    st.mortgaged = false;
    player.cash -= cost;
    addLog(room, `${player.name} 花费 ¥${cost} 赎回「${tile.name}」`);
    broadcastState(room, { kind: 'unmortgage', seat: player.seat, tileIndex, cashDeltas: [{ seat: player.seat, delta: -cost }] });
    return { ok: true };
  }

  function handleUseItemCard(room, player, msg) {
    if (room.phase !== 'playing' || room.mode !== 'fun' || room.currentSeat !== player.seat) {
      return { ok: false, message: '当前无法使用道具卡' };
    }
    if (room.turnStep === 'debt') return { ok: false, message: '请先清偿欠款' };
    const idx = Number(msg.cardIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= player.cards.length) {
      return { ok: false, message: '道具卡不存在' };
    }
    const cardId = player.cards[idx];
    const def = ITEM_CARDS[cardId];
    if (!def) return { ok: false, message: '无效道具卡' };

    const cashDeltas = [];

    if (cardId === 'remote_dice') {
      if (room.turnStep !== 'roll') return { ok: false, message: '仅可在掷骰前使用遥控骰子' };
      const val = Number(msg.diceValue);
      if (!Number.isInteger(val) || val < 1 || val > 6) return { ok: false, message: '请选择 1–6 点' };
      player.cards.splice(idx, 1);
      player.primedDice = val;
      addLog(room, `🎯 ${player.name} 使用【遥控骰子】，锁定下一次掷骰点数！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId });
      return { ok: true };
    }

    if (cardId === 'roadblock') {
      const tIdx = Number(msg.targetTile);
      if (!Number.isInteger(tIdx) || tIdx < 0 || tIdx >= BOARD_LEN) return { ok: false, message: '请选择目标格子' };
      if (room.tileStates[tIdx].roadblock) return { ok: false, message: '该格已有路障' };
      player.cards.splice(idx, 1);
      room.tileStates[tIdx].roadblock = true;
      addLog(room, `🚧 ${player.name} 在「${BOARD_TILES[tIdx].name}」放置了路障！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId, targetTile: tIdx });
      return { ok: true };
    }

    if (cardId === 'rent_free') {
      player.cards.splice(idx, 1);
      player.rentFreeCount += 1;
      addLog(room, `🛡️ ${player.name} 开启【免租护盾】（当前 ${player.rentFreeCount} 层）！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId });
      return { ok: true };
    }

    if (cardId === 'fortune_god') {
      player.cards.splice(idx, 1);
      player.fortuneTurns += 3;
      addLog(room, `🧧 ${player.name} 召唤【财神附体】，持续 3 回合免租且过起点双倍工资！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId });
      return { ok: true };
    }

    if (cardId === 'equalize_cash') {
      player.cards.splice(idx, 1);
      const active = getActivePlayers(room);
      const sum = active.reduce((acc, p) => acc + Math.max(0, p.cash), 0);
      const avg = Math.floor(sum / Math.max(1, active.length));
      for (const p of active) {
        const diff = avg - p.cash;
        p.cash = avg;
        if (diff !== 0) cashDeltas.push({ seat: p.seat, delta: diff });
      }
      addLog(room, `⚖️ ${player.name} 发动【均贫富卡】，全员现金重分配为 ¥${avg}！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId, cashDeltas });
      return { ok: true };
    }

    if (cardId === 'sleep_card') {
      const targetSeat = Number(msg.targetSeat);
      const target = room.seats[targetSeat];
      if (!target || target.bankrupt || target.seat === player.seat) {
        return { ok: false, message: '请选择一名有效的对手' };
      }
      player.cards.splice(idx, 1);
      target.sleepTurns += 1;
      addLog(room, `💤 ${player.name} 对 ${target.name} 使用【冬眠卡】，使其下回合休眠！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId, targetSeat });
      return { ok: true };
    }

    if (cardId === 'upgrade_card') {
      const tIdx = Number(msg.targetTile);
      const tile = BOARD_TILES[tIdx];
      const st = room.tileStates[tIdx];
      if (!tile || tile.type !== 'property' || !st || st.owner !== player.seat || st.mortgaged || st.level >= MAX_LEVEL) {
        return { ok: false, message: '请选择自己名下未满级且未抵押的地产' };
      }
      player.cards.splice(idx, 1);
      st.level += 1;
      addLog(room, `🏗️ ${player.name} 使用【免费加盖卡】，将「${tile.name}」免费升至 ${st.level} 级！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId, targetTile: tIdx });
      return { ok: true };
    }

    if (cardId === 'buy_land') {
      const tIdx = Number(msg.targetTile);
      const tile = BOARD_TILES[tIdx];
      const st = room.tileStates[tIdx];
      if (!tile || tile.type !== 'property' || !st || st.owner === null || st.owner === player.seat || st.level >= MAX_LEVEL) {
        return { ok: false, message: '请选择他人名下未建金酒店的普通地产' };
      }
      const price = Math.round(tile.price * 1.3);
      if (player.cash < price) return { ok: false, message: `强购需 ¥${price}，现金不足` };
      const prevOwner = room.seats[st.owner];
      player.cards.splice(idx, 1);
      player.cash -= price;
      cashDeltas.push({ seat: player.seat, delta: -price });
      if (prevOwner && !prevOwner.bankrupt) {
        prevOwner.cash += price;
        cashDeltas.push({ seat: prevOwner.seat, delta: price });
      }
      st.owner = player.seat;
      st.mortgaged = false;
      addLog(room, `📜 ${player.name} 使用【强购卡】，以 ¥${price} 强行收购了 ${prevOwner?.name || ''} 的「${tile.name}」！`);
      broadcastState(room, { kind: 'card_used', seat: player.seat, cardId, targetTile: tIdx, cashDeltas });
      return { ok: true };
    }

    return { ok: false, message: '无法使用该卡' };
  }

  function scheduleBotIfNeeded(room) {
    clearBotTimer(room);
    if (room.phase !== 'playing') return;
    const player = room.seats[room.currentSeat];
    if (!player || !player.isBot || player.bankrupt) return;

    const delay = room.turnStep === 'roll' ? 750 : room.turnStep === 'decision' ? 650 : 600;
    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.currentSeat !== player.seat) return;

      if (room.turnStep === 'debt') {
        const step = aiPickLiquidationAction(player, room.tileStates);
        if (step.action === 'sell_house') handleSellHouse(room, player, step.tileIndex);
        else if (step.action === 'mortgage') handleMortgage(room, player, step.tileIndex);
        else {
          executeBankruptcy(room, player);
          return;
        }
        scheduleBotIfNeeded(room);
        return;
      }

      if (room.turnStep === 'roll') {
        if (player.inJail && player.cash >= JAIL_BAIL + 1200) {
          player.inJail = false;
          player.jailTurns = 0;
          player.cash -= JAIL_BAIL;
          if (room.mode === 'fun') room.jackpot += JAIL_BAIL;
          addLog(room, `${player.name} 缴纳保释金 ¥${JAIL_BAIL} 提前出狱`);
        }
        if (room.mode === 'fun' && player.cards.length > 0 && Math.random() < 0.65) {
          const pick = aiChooseItemCard(player, room.seats.filter(Boolean), room.tileStates);
          if (pick) {
            handleUseItemCard(room, player, pick);
            scheduleBotIfNeeded(room);
            return;
          }
        }
        handleRollDice(room, player);
        return;
      }

      if (room.turnStep === 'decision' && room.pendingTile) {
        const tile = BOARD_TILES[room.pendingTile.tileIndex];
        if (room.pendingTile.action === 'buy') {
          if (aiShouldBuy(player, tile, room.tileStates, room.mode)) {
            handleBuyProperty(room, player);
          } else {
            handleSkipDecision(room, player);
          }
          return;
        }
        if (room.pendingTile.action === 'upgrade') {
          if (player.cash - room.pendingTile.price >= 600) {
            handleUpgradeProperty(room, player, tile.index);
          } else {
            handleSkipDecision(room, player);
          }
          return;
        }
      }

      if (room.turnStep === 'end') {
        const upIdx = aiPickUpgradeTile(player, room.tileStates, room.mode);
        if (upIdx !== null) {
          handleUpgradeProperty(room, player, upIdx);
          scheduleBotIfNeeded(room);
          return;
        }
        advanceToNextPlayer(room);
      }
    }, delay);
  }

  function resetRoomForNewGame(room) {
    clearBotTimer(room);
    room.phase = 'playing';
    room.round = 1;
    room.currentSeat = 0;
    room.turnStep = 'roll';
    room.doublesCount = 0;
    room.canRollAgain = false;
    room.lastDice = null;
    room.jackpot = room.mode === 'fun' ? 1000 : 0;
    room.pendingTile = null;
    room.pendingDebt = null;
    room.lastEventCard = null;
    room.winnerSeat = null;
    room.rankings = [];
    room.finishReason = null;
    room.tileStates = createInitialTileStates();
    room.logs = [];

    for (let i = 0; i < room.seats.length; i += 1) {
      const s = room.seats[i];
      if (!s) continue;
      s.pos = 0;
      s.cash = room.startCash;
      s.inJail = false;
      s.jailTurns = 0;
      s.bankrupt = false;
      s.rentFreeCount = 0;
      s.fortuneTurns = 0;
      s.sleepTurns = 0;
      s.primedDice = null;
      s.cards = room.mode === 'fun' ? [drawRandomItemCard(), drawRandomItemCard()] : [];
      s.stats = { rentEarned: 0, rentPaid: 0, propertiesBought: 0 };
    }

    const first = room.seats.find(Boolean);
    room.currentSeat = first ? first.seat : 0;
    const modeLabel = room.mode === 'fun' ? '欢乐道具版' : '经典地产版';
    addLog(room, `大富翁【${modeLabel}】开局！起始资金 ¥${room.startCash}，由 ${first?.name || '玩家'} 先手掷骰。`);
    addSystemChat(room, `新对局开始（${modeLabel}，${room.seats.filter(Boolean).length} 位玩家）`);
    broadcastState(room, { kind: 'game_start' });
    scheduleBotIfNeeded(room);
  }

  function handleMessage(client, msg) {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('mono_')) return false;

    const token = sanitizeText(msg.playerToken || client.token || '', 64) || createId('tok');
    client.token = token;
    if (msg.name) {
      const cleanName = sanitizeText(msg.name, MAX_NICKNAME_LENGTH);
      if (cleanName) client.name = cleanName;
    }

    if (msg.type === 'mono_create_room') {
      if (roomsMap.size >= MAX_ROOMS) {
        replyDirect(client, { type: 'error', message: '当前大富翁房间已满，请稍后再试' });
        return true;
      }
      if (client.roomCode && roomsMap.has(client.roomCode)) {
        detachClient(client, { voluntary: true });
      }
      const mode = VALID_MODES.has(msg.mode) ? msg.mode : 'fun';
      const maxPlayers = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Number(msg.maxPlayers) || 4));
      const startCash = VALID_CASH.has(Number(msg.startCash)) ? Number(msg.startCash) : 15000;
      const maxRounds = VALID_ROUNDS.has(Number(msg.maxRounds)) ? Number(msg.maxRounds) : 40;
      const autoStart = Boolean(msg.autoStart);

      const code = generateRoomCode();
      const now = Date.now();
      const room = {
        code,
        gameType: 'monopoly',
        mode,
        maxPlayers,
        startCash,
        maxRounds,
        hostToken: token,
        phase: 'waiting',
        round: 1,
        currentSeat: 0,
        turnStep: 'roll',
        doublesCount: 0,
        canRollAgain: false,
        lastDice: null,
        jackpot: mode === 'fun' ? 1000 : 0,
        pendingTile: null,
        pendingDebt: null,
        lastEventCard: null,
        winnerSeat: null,
        rankings: [],
        finishReason: null,
        tileStates: createInitialTileStates(),
        seats: Array(maxPlayers).fill(null),
        clients: new Map(),
        logs: [],
        chat: [],
        botTimer: null,
        createdAt: now,
        updatedAt: now,
        emptySince: null,
      };

      const displayName = sanitizeText(msg.name, MAX_NICKNAME_LENGTH) || client.name || '大亨';
      client.name = displayName;
      room.seats[0] = createSeatData(0, { token, name: displayName, isBot: false, startCash, mode });
      room.clients.set(token, client);
      client.roomCode = code;
      roomsMap.set(code, room);

      addSystemChat(room, `${displayName} 创建了大富翁房间 #${code}`);

      if (autoStart) {
        fillMissingWithBots(room);
        resetRoomForNewGame(room);
      } else {
        replyDirect(client, {
          type: 'mono_state',
          state: serializeStateForClient(room, token),
        });
      }
      return true;
    }

    if (msg.type === 'mono_join_room') {
      const code = normalizeRoomCode(msg.roomCode || '');
      const room = roomsMap.get(code);
      if (!room) {
        replyDirect(client, { type: 'error', message: '未找到该大富翁房间，请检查 6 位房号' });
        return true;
      }
      if (client.roomCode && client.roomCode !== code && roomsMap.has(client.roomCode)) {
        detachClient(client, { voluntary: true });
      }
      const displayName = sanitizeText(msg.name, MAX_NICKNAME_LENGTH) || client.name || '大亨';
      client.name = displayName;
      client.roomCode = code;
      room.clients.set(token, client);
      room.emptySince = null;

      let existing = getSeatByToken(room, token);
      if (existing) {
        existing.connected = true;
        existing.name = displayName;
        addSystemChat(room, `${displayName} 重新连回牌桌`);
      } else {
        // 先找空位，其次接管 AI 座位
        let emptyIdx = room.seats.findIndex((s) => s === null);
        if (emptyIdx !== -1 && room.phase === 'waiting') {
          room.seats[emptyIdx] = createSeatData(emptyIdx, {
            token,
            name: displayName,
            isBot: false,
            startCash: room.startCash,
            mode: room.mode,
          });
          addSystemChat(room, `${displayName} 加入了房间`);
        } else {
          const botSeat = room.seats.find((s) => s && s.isBot && !s.bankrupt);
          if (botSeat) {
            const oldName = botSeat.name;
            botSeat.isBot = false;
            botSeat.token = token;
            botSeat.name = displayName;
            botSeat.connected = true;
            addSystemChat(room, `${displayName} 接管了 ${oldName} 的席位！`);
          } else {
            addSystemChat(room, `${displayName} 以观战身份进入房间`);
          }
        }
      }

      broadcastState(room);
      return true;
    }

    const room = client.roomCode ? roomsMap.get(client.roomCode) : null;
    if (!room) {
      replyDirect(client, { type: 'error', message: '尚未加入大富翁房间' });
      return true;
    }

    const mySeat = getSeatByToken(room, token);

    if (msg.type === 'mono_leave_room') {
      detachClient(client, { voluntary: true });
      replyDirect(client, { type: 'mono_left' });
      return true;
    }

    if (msg.type === 'mono_fill_bots') {
      if (room.hostToken !== token) {
        replyDirect(client, { type: 'error', message: '仅房主可一键补位 AI' });
        return true;
      }
      if (room.phase !== 'waiting') return true;
      const added = fillMissingWithBots(room);
      if (added > 0) {
        addSystemChat(room, `已自动补入 ${added} 位 AI 玩家`);
        broadcastState(room);
      }
      return true;
    }

    if (msg.type === 'mono_start_game') {
      if (room.hostToken !== token) {
        replyDirect(client, { type: 'error', message: '仅房主可开始游戏' });
        return true;
      }
      if (room.phase !== 'waiting') return true;
      const seatedCount = room.seats.filter(Boolean).length;
      if (seatedCount < MIN_PLAYERS) {
        fillMissingWithBots(room);
      }
      resetRoomForNewGame(room);
      return true;
    }

    if (msg.type === 'mono_rematch') {
      if (room.hostToken !== token) {
        replyDirect(client, { type: 'error', message: '仅房主可开启新一局' });
        return true;
      }
      resetRoomForNewGame(room);
      return true;
    }

    if (msg.type === 'mono_chat') {
      const now = Date.now();
      if (now - (client.lastChatAt || 0) < 350) return true;
      const text = sanitizeText(msg.text, MAX_CHAT_LENGTH);
      if (!text) return true;
      client.lastChatAt = now;
      const entry = {
        id: createId('msg'),
        type: 'chat',
        sender: mySeat ? mySeat.name : client.name,
        color: mySeat ? mySeat.color : '#666',
        text,
        ts: now,
      };
      room.chat.push(entry);
      if (room.chat.length > MAX_CHAT_HISTORY) room.chat.shift();
      broadcastEvent(room, { type: 'mono_chat_message', message: entry });
      return true;
    }

    if (!mySeat || mySeat.bankrupt) {
      replyDirect(client, { type: 'error', message: '仅在场玩家可执行此操作' });
      return true;
    }

    if (msg.type === 'mono_pay_bail') {
      if (room.phase !== 'playing' || room.currentSeat !== mySeat.seat || room.turnStep !== 'roll' || !mySeat.inJail) {
        return true;
      }
      if (mySeat.cash < JAIL_BAIL) {
        replyDirect(client, { type: 'error', message: `现金不足 ¥${JAIL_BAIL}` });
        return true;
      }
      mySeat.cash -= JAIL_BAIL;
      mySeat.inJail = false;
      mySeat.jailTurns = 0;
      if (room.mode === 'fun') room.jackpot += JAIL_BAIL;
      addLog(room, `${mySeat.name} 缴纳保释金 ¥${JAIL_BAIL}，重获自由！`);
      broadcastState(room, { kind: 'bail', seat: mySeat.seat, cashDeltas: [{ seat: mySeat.seat, delta: -JAIL_BAIL }] });
      return true;
    }

    if (msg.type === 'mono_roll_dice') {
      handleRollDice(room, mySeat);
      return true;
    }

    if (msg.type === 'mono_buy_property') {
      handleBuyProperty(room, mySeat);
      return true;
    }

    if (msg.type === 'mono_skip_buy') {
      handleSkipDecision(room, mySeat);
      return true;
    }

    if (msg.type === 'mono_upgrade_property') {
      const res = handleUpgradeProperty(room, mySeat, Number(msg.tileIndex));
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    if (msg.type === 'mono_sell_house') {
      const res = handleSellHouse(room, mySeat, Number(msg.tileIndex));
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    if (msg.type === 'mono_mortgage') {
      const res = handleMortgage(room, mySeat, Number(msg.tileIndex));
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    if (msg.type === 'mono_unmortgage') {
      const res = handleUnmortgage(room, mySeat, Number(msg.tileIndex));
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    if (msg.type === 'mono_use_card') {
      const res = handleUseItemCard(room, mySeat, msg);
      if (!res.ok) replyDirect(client, { type: 'error', message: res.message });
      return true;
    }

    if (msg.type === 'mono_end_turn') {
      if (room.phase !== 'playing' || room.currentSeat !== mySeat.seat || room.turnStep !== 'end') return true;
      advanceToNextPlayer(room);
      return true;
    }

    if (msg.type === 'mono_declare_bankrupt') {
      if (room.phase !== 'playing' || room.currentSeat !== mySeat.seat || room.turnStep !== 'debt') return true;
      executeBankruptcy(room, mySeat);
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
          addSystemChat(room, `${seat.name} 离开了房间`);
        } else {
          seat.isBot = true;
          seat.connected = false;
          seat.name = `${seat.name}(AI代管)`;
          addSystemChat(room, `${seat.name} 离开牌桌，已交由 AI 托管`);
          scheduleBotIfNeeded(room);
        }
        // 转移房主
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
    sendToClient(client, {
      type: 'mono_state',
      state: serializeStateForClient(room, client.token),
    });
  }

  function getRoomSummary(code) {
    const room = roomsMap.get(code);
    if (!room) return null;
    const seatedCount = room.seats.filter(Boolean).length;
    const humanCount = getHumanCount(room);
    return {
      exists: true,
      code: room.code,
      gameType: 'monopoly',
      mode: room.mode,
      phase: room.phase,
      seatedCount,
      maxPlayers: room.maxPlayers,
      isFull: humanCount >= room.maxPlayers,
    };
  }

  function getOnlineStats() {
    let players = 0;
    for (const room of roomsMap.values()) {
      players += getConnectedHumanCount(room);
    }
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
