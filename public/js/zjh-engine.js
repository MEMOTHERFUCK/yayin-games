/**
 * 拼三张（炸金花）— 前后端共用牌型判定、比牌与 AI 决策引擎
 * 扑克牌编码：rank 2..14 (11=J,12=Q,13=K,14=A)，suit 'S'|'H'|'D'|'C'
 * 例如：{ r: 14, s: 'S' } 表示 黑桃A
 */

export const SUITS = ['S', 'H', 'D', 'C'];
export const SUIT_SYMBOLS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_COLORS = { S: 'black', C: 'black', H: 'red', D: 'red' };
export const RANK_LABELS = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};

export const HAND_TYPES = {
  HIGH: 1,
  PAIR: 2,
  STRAIGHT: 3,
  FLUSH: 4,
  STRAIGHT_FLUSH: 5,
  TRIPLE: 6,
};

export const HAND_TYPE_NAMES = {
  [HAND_TYPES.TRIPLE]: '豹子',
  [HAND_TYPES.STRAIGHT_FLUSH]: '顺金',
  [HAND_TYPES.FLUSH]: '金花',
  [HAND_TYPES.STRAIGHT]: '顺子',
  [HAND_TYPES.PAIR]: '对子',
  [HAND_TYPES.HIGH]: '散牌',
};

export function createDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (let r = 2; r <= 14; r += 1) {
      deck.push({ r, s });
    }
  }
  return deck;
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function formatCard(c) {
  if (!c) return '';
  return `${SUIT_SYMBOLS[c.s] || ''}${RANK_LABELS[c.r] || c.r}`;
}

export function getStakeTiers(ante = 10) {
  const a = Math.max(10, Number(ante) || 10);
  return [a, a * 2, a * 4, a * 5, a * 10];
}

/**
 * 评估三张牌牌型
 * options: { a23High: boolean }
 */
export function evaluateHand(cards, options = {}) {
  if (!Array.isArray(cards) || cards.length !== 3) {
    return { type: HAND_TYPES.HIGH, name: '散牌', values: [0, 0, 0], is235: false };
  }
  const a23High = Boolean(options.a23High);
  const ranks = cards.map((c) => c.r).sort((a, b) => b - a); // descending
  const isFlush = cards[0].s === cards[1].s && cards[1].s === cards[2].s;

  // 豹子
  if (ranks[0] === ranks[1] && ranks[1] === ranks[2]) {
    return {
      type: HAND_TYPES.TRIPLE,
      name: `豹子 (${RANK_LABELS[ranks[0]]})`,
      values: [ranks[0]],
      is235: false,
    };
  }

  // 顺子判定
  const isNormalStraight = ranks[0] - ranks[1] === 1 && ranks[1] - ranks[2] === 1;
  const isA23 = ranks[0] === 14 && ranks[1] === 3 && ranks[2] === 2;
  const isStraight = isNormalStraight || isA23;
  // 若 a23High=true，将 A23 排在 AKQ (14) 之下、KQJ (13) 之上 (13.5)
  const straightScore = isA23 ? (a23High ? 13.5 : 3) : ranks[0];

  if (isStraight && isFlush) {
    return {
      type: HAND_TYPES.STRAIGHT_FLUSH,
      name: isA23 ? '顺金 (A23)' : `顺金 (${RANK_LABELS[ranks[0]]}高)`,
      values: [straightScore],
      is235: false,
    };
  }

  if (isFlush) {
    return {
      type: HAND_TYPES.FLUSH,
      name: `金花 (${RANK_LABELS[ranks[0]]}高)`,
      values: ranks,
      is235: false,
    };
  }

  if (isStraight) {
    return {
      type: HAND_TYPES.STRAIGHT,
      name: isA23 ? '顺子 (A23)' : `顺子 (${RANK_LABELS[ranks[0]]}高)`,
      values: [straightScore],
      is235: false,
    };
  }

  // 对子
  if (ranks[0] === ranks[1] || ranks[1] === ranks[2]) {
    const pairRank = ranks[0] === ranks[1] ? ranks[0] : ranks[1];
    const kicker = ranks[0] === ranks[1] ? ranks[2] : ranks[0];
    return {
      type: HAND_TYPES.PAIR,
      name: `对子 (${RANK_LABELS[pairRank]})`,
      values: [pairRank, kicker],
      is235: false,
    };
  }

  // 散牌（检测特殊牌型 2-3-5 非同花）
  const is235 = !isFlush && ranks[0] === 5 && ranks[1] === 3 && ranks[2] === 2;
  return {
    type: HAND_TYPES.HIGH,
    name: is235 ? '特殊 2-3-5' : `散牌 (${RANK_LABELS[ranks[0]]}高)`,
    values: ranks,
    is235,
  };
}

/**
 * 两手牌比较（返回 >0 表示 A 赢，<0 表示 B 赢，0 表示完全相同）
 */
export function compareHands(cardsA, cardsB, options = {}) {
  const special235 = options.special235 !== false;
  const a = evaluateHand(cardsA, options);
  const b = evaluateHand(cardsB, options);

  // 特殊规则：非同花 235 吃豹子
  if (special235) {
    if (a.is235 && b.type === HAND_TYPES.TRIPLE) return 1;
    if (b.is235 && a.type === HAND_TYPES.TRIPLE) return -1;
  }

  if (a.type !== b.type) return a.type - b.type;
  const len = Math.max(a.values.length, b.values.length);
  for (let i = 0; i < len; i += 1) {
    const va = a.values[i] || 0;
    const vb = b.values[i] || 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

/**
 * 多人比牌（封顶开牌）：
 * 若同时存在豹子和 235 且开启 special235，先剔除豹子再比最大（传统防通杀约定）
 */
export function pickShowdownWinner(entries, options = {}) {
  if (!entries || entries.length === 0) return null;
  if (entries.length === 1) return entries[0];

  const special235 = options.special235 !== false;
  let pool = entries.slice();
  if (special235) {
    const evals = pool.map((e) => ({ e, ev: evaluateHand(e.cards, options) }));
    const hasTriple = evals.some((x) => x.ev.type === HAND_TYPES.TRIPLE);
    const has235 = evals.some((x) => x.ev.is235);
    if (hasTriple && has235) {
      pool = evals.filter((x) => x.ev.type !== HAND_TYPES.TRIPLE).map((x) => x.e);
    }
  }

  let best = pool[0];
  for (let i = 1; i < pool.length; i += 1) {
    if (compareHands(pool[i].cards, best.cards, options) > 0) {
      best = pool[i];
    }
  }
  return best;
}

// ============================================================
// AI 机器人策略（支持闷牌 / 看牌 / 跟注 / 加注 / 比牌 / 弃牌）
// ============================================================

function estimateStrength(cards, options = {}) {
  const ev = evaluateHand(cards, options);
  if (ev.type === HAND_TYPES.TRIPLE) return 0.99;
  if (ev.type === HAND_TYPES.STRAIGHT_FLUSH) return 0.94 + ev.values[0] * 0.002;
  if (ev.type === HAND_TYPES.FLUSH) return 0.8 + ev.values[0] * 0.008;
  if (ev.type === HAND_TYPES.STRAIGHT) return 0.68 + ev.values[0] * 0.008;
  if (ev.type === HAND_TYPES.PAIR) return 0.42 + ev.values[0] * 0.015;
  if (ev.is235 && options.special235 !== false) return 0.34;
  return 0.08 + ev.values[0] * 0.014 + ev.values[1] * 0.004;
}

/**
 * 决定 AI 本回合动作
 * 返回 { action: 'look'|'call'|'raise'|'compare'|'fold', stake?: number, targetSeat?: number }
 */
export function chooseAiAction({
  cards,
  seen,
  roundNum,
  currentStake,
  ante,
  chips,
  activeOpponents, // array of { seatIdx, seen, chips }
  minCompareRound = 2,
  personality = 'balanced', // 'tight' | 'balanced' | 'bold'
  options = {},
}) {
  const tiers = getStakeTiers(ante);
  const higherTiers = tiers.filter((t) => t > currentStake);
  const callCost = seen ? currentStake * 2 : currentStake;
  const canCompare = roundNum >= minCompareRound && activeOpponents.length > 0;

  // 若筹码不足以跟注，有比牌权限则直接拼比牌，否则弃牌
  if (chips < callCost) {
    if (canCompare) {
      const target = activeOpponents[Math.floor(Math.random() * activeOpponents.length)];
      return { action: 'compare', targetSeat: target.seatIdx };
    }
    return { action: 'fold' };
  }

  // 1. 还没看牌：保持神秘闷 1~2 轮再看牌
  if (!seen) {
    const blindThreshold = personality === 'bold' ? 0.42 : personality === 'tight' ? 0.72 : 0.56;
    if (roundNum <= 2 && Math.random() > blindThreshold) {
      // 有概率闷牌加注营造心理压力
      if (higherTiers.length > 0 && chips >= higherTiers[0] && Math.random() < (personality === 'bold' ? 0.35 : 0.14)) {
        return { action: 'raise', stake: higherTiers[0] };
      }
      return { action: 'call' };
    }
    return { action: 'look' };
  }

  // 2. 已看牌：根据牌力与性格决策
  const s = estimateStrength(cards, options);
  const pressure = Math.min(1, currentStake / (ante * 10));
  const foldLine = personality === 'tight' ? 0.33 : personality === 'bold' ? 0.18 : 0.25;

  // 非常弱的散牌：大概率弃牌（少数时候虚张声势或拼比牌）
  if (s < foldLine + pressure * 0.18) {
    if (canCompare && roundNum >= 3 && Math.random() < 0.2) {
      const target = activeOpponents[Math.floor(Math.random() * activeOpponents.length)];
      return { action: 'compare', targetSeat: target.seatIdx };
    }
    if (roundNum === 1 && currentStake === ante && Math.random() < 0.35) {
      return { action: 'call' };
    }
    return { action: 'fold' };
  }

  // 强牌：金花/顺金/豹子 倾向加注或稳健诱敌
  if (s >= 0.78) {
    if (higherTiers.length > 0 && chips >= higherTiers[0] * 2 && Math.random() < (personality === 'bold' ? 0.62 : 0.42)) {
      return { action: 'raise', stake: higherTiers[0] };
    }
    if (canCompare && (roundNum >= 4 || activeOpponents.length === 1) && Math.random() < 0.38) {
      const target = activeOpponents[Math.floor(Math.random() * activeOpponents.length)];
      return { action: 'compare', targetSeat: target.seatIdx };
    }
    return { action: 'call' };
  }

  // 中等牌（对子 / 顺子）：跟注为主，适时比牌
  if (canCompare && (roundNum >= 3 || pressure >= 0.4) && Math.random() < 0.38) {
    const target = activeOpponents[Math.floor(Math.random() * activeOpponents.length)];
    return { action: 'compare', targetSeat: target.seatIdx };
  }
  if (higherTiers.length > 0 && s >= 0.56 && chips >= higherTiers[0] * 2 && Math.random() < 0.18) {
    return { action: 'raise', stake: higherTiers[0] };
  }
  return { action: 'call' };
}
