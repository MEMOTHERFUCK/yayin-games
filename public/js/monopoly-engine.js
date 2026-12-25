/**
 * 雅弈 · 大富翁（经典地产版 & 欢乐道具版）核心引擎
 * 纯函数与数据结构，服务端与前端共用。
 */

export const BOARD_LEN = 28;
export const MAX_PLAYERS = 8;
export const MIN_PLAYERS = 2;
export const MAX_LEVEL = 5; // 0=空地, 1-4=房屋, 5=金酒店
export const GO_SALARY = 2000;
export const GO_LAND_BONUS = 1000;
export const JAIL_INDEX = 7;
export const FREE_PARKING_INDEX = 14;
export const GO_TO_JAIL_INDEX = 21;
export const JAIL_BAIL = 500;
export const MAX_JAIL_TURNS = 3;
export const MAX_HAND_CARDS = 5;

export const MODES = {
  classic: {
    id: 'classic',
    name: '经典地产版',
    desc: '凑齐同色街区建房翻倍、抵押周转、纯正地产博弈',
  },
  fun: {
    id: 'fun',
    name: '欢乐道具版',
    desc: '遥控骰子/路障/均贫富/财神卡、单地直建与休假奖池',
  },
};

export const PLAYER_TOKENS = [
  { id: 'hat', emoji: '🎩', label: '礼帽', color: '#c93b2b', bg: '#fde9e6' },
  { id: 'car', emoji: '🚗', label: '跑车', color: '#227a55', bg: '#e4f5ec' },
  { id: 'ship', emoji: '⛵', label: '帆船', color: '#2568a8', bg: '#e5f0fb' },
  { id: 'crown', emoji: '👑', label: '皇冠', color: '#c78a1d', bg: '#fcf3de' },
  { id: 'rocket', emoji: '🚀', label: '火箭', color: '#7c3fa0', bg: '#f2e8fa' },
  { id: 'dog', emoji: '🐕', label: '柴犬', color: '#d9622b', bg: '#fdeee5' },
  { id: 'gem', emoji: '💎', label: '钻石', color: '#1b8a8f', bg: '#e2f5f6' },
  { id: 'cat', emoji: '🐱', label: '招财猫', color: '#b53872', bg: '#fbe8f1' },
];

export const COLOR_GROUPS = {
  brown: { name: '古巷区', color: '#8d5b3c', light: '#f4e8de' },
  sky: { name: '海韵区', color: '#2e8bc0', light: '#e4f3fb' },
  pink: { name: '风雅区', color: '#c84b82', light: '#fbe9f1' },
  orange: { name: '锦城夜市', color: '#dc6b28', light: '#fdf0e4' },
  red: { name: '浦江商圈', color: '#c93832', light: '#fceae9' },
  yellow: { name: '香江湾', color: '#c99714', light: '#fbf5de' },
  green: { name: '湾区科创', color: '#238257', light: '#e5f5ed' },
  royal: { name: '金融中心', color: '#2d4799', light: '#e7ecfa' },
};

/**
 * 28 格环形棋盘（8×8 边框）
 * 0..7 底边（右→左），8..14 左边（下→上），15..21 顶边（左→右），22..27 右边（上→下）
 */
export const BOARD_TILES = [
  { index: 0, type: 'go', name: '起点', icon: '🏁', desc: '经过领 ¥2000，停留额外 +¥1000' },
  { index: 1, type: 'property', group: 'brown', name: '南锣鼓巷', price: 600, buildCost: 400, rents: [60, 180, 420, 850, 1300, 1900] },
  { index: 2, type: 'chance', name: '机会', icon: '🎴', desc: '抽取一张机会卡' },
  { index: 3, type: 'property', group: 'brown', name: '宽窄巷子', price: 700, buildCost: 400, rents: [70, 210, 480, 950, 1450, 2100] },
  { index: 4, type: 'tax', name: '城市税务', icon: '🏛️', taxRate: 0.1, minTax: 500, maxTax: 2000, desc: '缴纳 10% 现金（¥500–¥2000）' },
  { index: 5, type: 'station', name: '京沪高铁', icon: '🚄', price: 1500, rents: [300, 700, 1400, 2600] },
  { index: 6, type: 'property', group: 'sky', name: '西湖断桥', price: 1000, buildCost: 500, rents: [100, 300, 680, 1300, 1950, 2800] },
  { index: 7, type: 'jail', name: '拘留所', icon: '⛓️', desc: '路过探监无事，入狱需掷豹子或交 ¥500 保释' },
  { index: 8, type: 'property', group: 'sky', name: '鼓浪屿', price: 1100, buildCost: 500, rents: [110, 330, 740, 1400, 2100, 3000] },
  { index: 9, type: 'property', group: 'pink', name: '夫子庙', price: 1400, buildCost: 700, rents: [140, 420, 920, 1750, 2600, 3600] },
  { index: 10, type: 'fate', name: '命运', icon: '✨', desc: '触发随机命运事件' },
  { index: 11, type: 'property', group: 'pink', name: '大唐不夜城', price: 1500, buildCost: 700, rents: [150, 450, 980, 1850, 2750, 3800] },
  { index: 12, type: 'station', name: '磁悬浮站', icon: '🚝', price: 1500, rents: [300, 700, 1400, 2600] },
  { index: 13, type: 'property', group: 'orange', name: '洪崖洞', price: 1800, buildCost: 900, rents: [180, 540, 1180, 2200, 3200, 4400] },
  { index: 14, type: 'parking', name: '免费休假', icon: '🏖️', desc: '经典版免费歇脚；欢乐版领取奖池奖金+道具卡' },
  { index: 15, type: 'property', group: 'orange', name: '春熙路', price: 1900, buildCost: 900, rents: [190, 570, 1250, 2350, 3400, 4600] },
  { index: 16, type: 'property', group: 'red', name: '外滩', price: 2200, buildCost: 1100, rents: [220, 660, 1450, 2700, 3900, 5300] },
  { index: 17, type: 'chance', name: '机会', icon: '🎴', desc: '抽取一张机会卡' },
  { index: 18, type: 'property', group: 'red', name: '陆家嘴', price: 2400, buildCost: 1100, rents: [240, 720, 1580, 2900, 4200, 5700] },
  { index: 19, type: 'station', name: '国际机场', icon: '✈️', price: 1500, rents: [300, 700, 1400, 2600] },
  { index: 20, type: 'property', group: 'yellow', name: '维多利亚港', price: 2600, buildCost: 1300, rents: [260, 780, 1720, 3150, 4600, 6200] },
  { index: 21, type: 'goto_jail', name: '直接入狱', icon: '🚔', desc: '立即送往拘留所，不领取起点工资' },
  { index: 22, type: 'property', group: 'yellow', name: '太平山顶', price: 2800, buildCost: 1300, rents: [280, 840, 1850, 3400, 4900, 6600] },
  { index: 23, type: 'property', group: 'green', name: '深圳湾', price: 3000, buildCost: 1500, rents: [300, 900, 2000, 3650, 5300, 7100] },
  { index: 24, type: 'fate', name: '命运', icon: '✨', desc: '触发随机命运事件' },
  { index: 25, type: 'property', group: 'green', name: '前海中心', price: 3200, buildCost: 1500, rents: [320, 960, 2120, 3850, 5600, 7500] },
  { index: 26, type: 'property', group: 'royal', name: '东方明珠', price: 3600, buildCost: 1800, rents: [380, 1140, 2500, 4500, 6400, 8600] },
  { index: 27, type: 'property', group: 'royal', name: '金融街中心', price: 4000, buildCost: 1800, rents: [450, 1300, 2850, 5000, 7200, 9600] },
];

/**
 * 欢乐版道具卡定义
 */
export const ITEM_CARDS = {
  remote_dice: {
    id: 'remote_dice',
    name: '遥控骰子',
    icon: '🎯',
    targetType: 'dice', // 1..6
    desc: '本回合自选 1–6 点精准前进',
  },
  roadblock: {
    id: 'roadblock',
    name: '路障卡',
    icon: '🚧',
    targetType: 'tile',
    desc: '在任意格放置路障，下一位路过者强制停步',
  },
  rent_free: {
    id: 'rent_free',
    name: '免租护盾',
    icon: '🛡️',
    targetType: 'self',
    desc: '获得 1 层免租护盾，抵消下次他人过路费',
  },
  buy_land: {
    id: 'buy_land',
    name: '强购卡',
    icon: '📜',
    targetType: 'enemy_property',
    desc: '按原价 1.3 倍强制收购他人未建酒店的普通地产',
  },
  upgrade_card: {
    id: 'upgrade_card',
    name: '免费加盖卡',
    icon: '🏗️',
    targetType: 'own_property',
    desc: '将自己名下任意未满级地产免费升级 1 次',
  },
  sleep_card: {
    id: 'sleep_card',
    name: '冬眠卡',
    icon: '💤',
    targetType: 'player',
    desc: '令一名对手冬眠 1 回合（跳过下次行动）',
  },
  equalize_cash: {
    id: 'equalize_cash',
    name: '均贫富卡',
    icon: '⚖️',
    targetType: 'self',
    desc: '将所有在场玩家的现金重新平均分配',
  },
  fortune_god: {
    id: 'fortune_god',
    name: '财神卡',
    icon: '🧧',
    targetType: 'self',
    desc: '财神附体 3 回合：免过路费且过起点工资翻倍',
  },
};

export const ITEM_CARD_IDS = Object.keys(ITEM_CARDS);

/**
 * 机会与命运事件池
 */
export const CHANCE_EVENTS = [
  { id: 'c_dividend', title: '银行红利', text: '投资分红到账，获得 ¥1200', kind: 'cash', amount: 1200 },
  { id: 'c_go', title: '顺风直达起点', text: '搭乘快车直达起点，领取工资 ¥2000', kind: 'move_to', target: 0, collectGo: true },
  { id: 'c_repair', title: '市政修缮费', text: '每栋房屋缴纳 ¥150，每座酒店缴纳 ¥500', kind: 'repair', houseCost: 150, hotelCost: 500 },
  { id: 'c_birthday', title: '乔迁之喜', text: '每位在场玩家各送来 ¥300 贺礼', kind: 'collect_all', amount: 300 },
  { id: 'c_speed', title: '超速罚单', text: '缴纳交通罚款 ¥600', kind: 'cash', amount: -600 },
  { id: 'c_back3', title: '忘带公文包', text: '向后退 3 格', kind: 'move_rel', delta: -3 },
  { id: 'c_forward3', title: '一路绿灯', text: '向前再前进 3 格', kind: 'move_rel', delta: 3 },
  { id: 'c_stock', title: '科技股大涨', text: '持仓大涨，套现收益 ¥1800', kind: 'cash', amount: 1800 },
  { id: 'c_jail', title: '税务稽查', text: '被请去拘留所协助调查', kind: 'jail' },
  { id: 'c_charity', title: '公益赞助', text: '向城市基金捐赠 ¥800', kind: 'cash', amount: -800 },
];

export const FATE_EVENTS = [
  { id: 'f_lottery', title: '城市锦鲤', text: '中得城市抽奖头奖，获得 ¥2000', kind: 'cash', amount: 2000 },
  { id: 'f_medical', title: '健康体检', text: '高端体检花费 ¥500', kind: 'cash', amount: -500 },
  { id: 'f_refund', title: '退税通知', text: '收到年度退税 ¥900', kind: 'cash', amount: 900 },
  { id: 'f_treat', title: '请客聚餐', text: '请每位在场玩家吃大餐，每人 ¥250', kind: 'pay_all', amount: 250 },
  { id: 'f_parking', title: '免费机票', text: '直飞「免费休假」度假区', kind: 'move_to', target: FREE_PARKING_INDEX, collectGo: false },
  { id: 'f_rent_boom', title: '商圈旺季', text: '每处名下地产获得补贴 ¥250', kind: 'per_property', amount: 250 },
  { id: 'f_fine', title: '违章搭建罚款', text: '缴纳整改罚款 ¥900', kind: 'cash', amount: -900 },
  { id: 'f_inherit', title: '意外之财', text: '收到远房亲戚赠予 ¥1500', kind: 'cash', amount: 1500 },
];

/**
 * 8×8 网格坐标（row 0..7, col 0..7）
 */
export function getTileGridPos(index) {
  const i = ((index % BOARD_LEN) + BOARD_LEN) % BOARD_LEN;
  if (i <= 7) return { row: 7, col: 7 - i, side: i === 0 || i === 7 ? 'corner' : 'bottom' };
  if (i <= 14) return { row: 7 - (i - 7), col: 0, side: i === 14 ? 'corner' : 'left' };
  if (i <= 21) return { row: 0, col: i - 14, side: i === 21 ? 'corner' : 'top' };
  return { row: i - 21, col: 7, side: 'right' };
}

export function getGroupTileIndices(group) {
  return BOARD_TILES.filter((t) => t.type === 'property' && t.group === group).map((t) => t.index);
}

export function ownsFullGroup(tileStates, seatIndex, group) {
  const indices = getGroupTileIndices(group);
  if (indices.length === 0) return false;
  return indices.every((idx) => {
    const st = tileStates[idx];
    return st && st.owner === seatIndex && !st.mortgaged;
  });
}

export function countOwnedStations(tileStates, seatIndex) {
  return BOARD_TILES.filter(
    (t) => t.type === 'station' && tileStates[t.index]?.owner === seatIndex && !tileStates[t.index]?.mortgaged
  ).length;
}

export function computeRent(tileIndex, tileStates, mode = 'classic') {
  const tile = BOARD_TILES[tileIndex];
  const st = tileStates[tileIndex];
  if (!tile || !st || st.owner === null || st.owner === undefined || st.mortgaged) return 0;

  if (tile.type === 'station') {
    const cnt = Math.max(1, Math.min(4, countOwnedStations(tileStates, st.owner)));
    return tile.rents[cnt - 1];
  }

  if (tile.type === 'property') {
    const level = Math.max(0, Math.min(MAX_LEVEL, st.level || 0));
    let rent = tile.rents[level];
    const hasMonopoly = ownsFullGroup(tileStates, st.owner, tile.group);
    if (hasMonopoly) {
      if (mode === 'classic' && level === 0) rent = Math.round(rent * 2);
      else if (mode === 'fun') rent = Math.round(rent * 1.35);
    }
    return rent;
  }

  return 0;
}

export function canBuildOnTile(tileIndex, tileStates, seatIndex, mode = 'classic') {
  const tile = BOARD_TILES[tileIndex];
  const st = tileStates[tileIndex];
  if (!tile || tile.type !== 'property' || !st) return { ok: false, reason: '该格不可建房' };
  if (st.owner !== seatIndex) return { ok: false, reason: '不是你的地产' };
  if (st.mortgaged) return { ok: false, reason: '已抵押地产不可建房' };
  if ((st.level || 0) >= MAX_LEVEL) return { ok: false, reason: '已达最高等级（金酒店）' };

  if (mode === 'classic') {
    if (!ownsFullGroup(tileStates, seatIndex, tile.group)) {
      return { ok: false, reason: '经典版需集齐同色街区才可建房' };
    }
  }
  return { ok: true, cost: tile.buildCost };
}

export function computeTaxAmount(tile, cash) {
  const raw = Math.round(Math.max(0, cash) * (tile.taxRate || 0.1));
  return Math.max(tile.minTax || 500, Math.min(tile.maxTax || 2000, raw));
}

export function computeNetWorth(player, tileStates) {
  if (!player) return 0;
  let total = player.cash || 0;
  for (const tile of BOARD_TILES) {
    const st = tileStates[tile.index];
    if (!st || st.owner !== player.seat) continue;
    const baseVal = st.mortgaged ? Math.round((tile.price || 0) * 0.5) : (tile.price || 0);
    const buildVal = (st.level || 0) * (tile.buildCost || 0);
    total += baseVal + buildVal;
  }
  return total;
}

export function drawRandomItemCard() {
  return ITEM_CARD_IDS[Math.floor(Math.random() * ITEM_CARD_IDS.length)];
}

export function createInitialTileStates() {
  const states = {};
  for (const tile of BOARD_TILES) {
    if (tile.type === 'property' || tile.type === 'station') {
      states[tile.index] = { owner: null, level: 0, mortgaged: false, roadblock: false };
    } else {
      states[tile.index] = { owner: null, level: 0, mortgaged: false, roadblock: false };
    }
  }
  return states;
}

/**
 * AI 决策辅助函数
 */
export function aiShouldBuy(player, tile, tileStates, mode) {
  if (!tile || !tile.price) return false;
  if (player.cash < tile.price) return false;
  const reserve = mode === 'fun' ? 400 : 500;
  // 如果凑齐同色组，果断买
  if (tile.group) {
    const groupIdx = getGroupTileIndices(tile.group);
    const ownedOther = groupIdx.some((idx) => idx !== tile.index && tileStates[idx]?.owner === player.seat);
    if (ownedOther && player.cash >= tile.price) return true;
  }
  return player.cash - tile.price >= reserve || player.cash >= tile.price * 1.15;
}

export function aiPickUpgradeTile(player, tileStates, mode) {
  const candidates = [];
  for (const tile of BOARD_TILES) {
    if (tile.type !== 'property') continue;
    const chk = canBuildOnTile(tile.index, tileStates, player.seat, mode);
    if (chk.ok && player.cash - chk.cost >= 700) {
      candidates.push({ tile, level: tileStates[tile.index].level || 0, cost: chk.cost });
    }
  }
  if (candidates.length === 0) return null;
  // 优先升级价格高且等级较低的地块
  candidates.sort((a, b) => (b.tile.price - b.level * 300) - (a.tile.price - a.level * 300));
  return candidates[0].tile.index;
}

export function aiPickLiquidationAction(player, tileStates) {
  // 1. 先拆低价值房屋
  const withHouses = BOARD_TILES.filter(
    (t) => t.type === 'property' && tileStates[t.index]?.owner === player.seat && (tileStates[t.index]?.level || 0) > 0
  ).sort((a, b) => a.price - b.price);
  if (withHouses.length > 0) {
    return { action: 'sell_house', tileIndex: withHouses[0].index };
  }
  // 2. 再抵押未抵押的地产
  const mortgageable = BOARD_TILES.filter(
    (t) => (t.type === 'property' || t.type === 'station') && tileStates[t.index]?.owner === player.seat && !tileStates[t.index]?.mortgaged
  ).sort((a, b) => a.price - b.price);
  if (mortgageable.length > 0) {
    return { action: 'mortgage', tileIndex: mortgageable[0].index };
  }
  return { action: 'bankrupt' };
}

export function aiChooseItemCard(player, players, tileStates) {
  if (!player.cards || player.cards.length === 0) return null;
  // 优先用免租护盾或财神卡
  const fortuneIdx = player.cards.indexOf('fortune_god');
  if (fortuneIdx !== -1 && (player.fortuneTurns || 0) <= 0) {
    return { cardIndex: fortuneIdx, cardId: 'fortune_god' };
  }
  const shieldIdx = player.cards.indexOf('rent_free');
  if (shieldIdx !== -1 && (player.rentFreeCount || 0) <= 0) {
    return { cardIndex: shieldIdx, cardId: 'rent_free' };
  }
  // 均贫富卡：只有当自己现金显著低于平均时使用
  const eqIdx = player.cards.indexOf('equalize_cash');
  if (eqIdx !== -1) {
    const active = players.filter((p) => !p.bankrupt);
    const avg = active.reduce((s, p) => s + p.cash, 0) / Math.max(1, active.length);
    if (player.cash + 800 < avg) {
      return { cardIndex: eqIdx, cardId: 'equalize_cash' };
    }
  }
  // 免费加盖卡
  const upIdx = player.cards.indexOf('upgrade_card');
  if (upIdx !== -1) {
    const own = BOARD_TILES.filter(
      (t) => t.type === 'property' && tileStates[t.index]?.owner === player.seat && !tileStates[t.index]?.mortgaged && (tileStates[t.index]?.level || 0) < MAX_LEVEL
    ).sort((a, b) => b.price - a.price);
    if (own.length > 0) {
      return { cardIndex: upIdx, cardId: 'upgrade_card', targetTile: own[0].index };
    }
  }
  // 冬眠卡：针对净资产最高的对手
  const sleepIdx = player.cards.indexOf('sleep_card');
  if (sleepIdx !== -1) {
    const rivals = players
      .filter((p) => !p.bankrupt && p.seat !== player.seat && (p.sleepTurns || 0) <= 0)
      .sort((a, b) => computeNetWorth(b, tileStates) - computeNetWorth(a, tileStates));
    if (rivals.length > 0) {
      return { cardIndex: sleepIdx, cardId: 'sleep_card', targetSeat: rivals[0].seat };
    }
  }
  // 路障卡：放在自己最贵地产上
  const rbIdx = player.cards.indexOf('roadblock');
  if (rbIdx !== -1) {
    const best = BOARD_TILES.filter(
      (t) => t.type === 'property' && tileStates[t.index]?.owner === player.seat && !tileStates[t.index]?.mortgaged && !tileStates[t.index]?.roadblock
    ).sort((a, b) => computeRent(b.index, tileStates, 'fun') - computeRent(a.index, tileStates, 'fun'));
    if (best.length > 0) {
      return { cardIndex: rbIdx, cardId: 'roadblock', targetTile: best[0].index };
    }
  }
  // 遥控骰子：找前方 1-6 格内最好的无主地产或免费休假
  const remoteIdx = player.cards.indexOf('remote_dice');
  if (remoteIdx !== -1 && !player.inJail) {
    for (let step = 1; step <= 6; step += 1) {
      const idx = (player.pos + step) % BOARD_LEN;
      const tile = BOARD_TILES[idx];
      const st = tileStates[idx];
      if ((tile.type === 'property' || tile.type === 'station') && st.owner === null && player.cash >= tile.price) {
        return { cardIndex: remoteIdx, cardId: 'remote_dice', diceValue: step };
      }
      if (tile.type === 'parking') {
        return { cardIndex: remoteIdx, cardId: 'remote_dice', diceValue: step };
      }
    }
  }
  return null;
}
