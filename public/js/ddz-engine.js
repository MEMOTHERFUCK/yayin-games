/**
 * 经典三人斗地主 — 前后端共用规则、牌型判定、提示与 AI 决策引擎
 * 扑克牌编码：{ id: string, r: 3..17, s: 'S'|'H'|'D'|'C'|'J' }
 * rank: 3..10, 11=J, 12=Q, 13=K, 14=A, 15=2, 16=小王, 17=大王
 */

export const SUITS = ['S', 'H', 'D', 'C'];
export const SUIT_SYMBOLS = { S: '♠', H: '♥', D: '♦', C: '♣', J: '' };
export const SUIT_ORDER = { S: 4, H: 3, C: 2, D: 1, J: 5 };

export const RANK_LABELS = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王',
};

export const HAND_TYPES = {
  ROCKET: 'rocket',
  BOMB: 'bomb',
  SINGLE: 'single',
  PAIR: 'pair',
  TRIPLE: 'triple',
  TRIPLE_ONE: 'triple_one',
  TRIPLE_TWO: 'triple_two',
  STRAIGHT: 'straight',
  DOUBLE_STRAIGHT: 'double_straight',
  PLANE: 'plane',
  PLANE_ONE: 'plane_one',
  PLANE_TWO: 'plane_two',
  FOUR_TWO_SINGLE: 'four_two_single',
  FOUR_TWO_PAIR: 'four_two_pair',
};

export const HAND_LABELS = {
  [HAND_TYPES.ROCKET]: '王炸',
  [HAND_TYPES.BOMB]: '炸弹',
  [HAND_TYPES.SINGLE]: '单张',
  [HAND_TYPES.PAIR]: '对子',
  [HAND_TYPES.TRIPLE]: '三不带',
  [HAND_TYPES.TRIPLE_ONE]: '三带一',
  [HAND_TYPES.TRIPLE_TWO]: '三带二',
  [HAND_TYPES.STRAIGHT]: '顺子',
  [HAND_TYPES.DOUBLE_STRAIGHT]: '连对',
  [HAND_TYPES.PLANE]: '飞机',
  [HAND_TYPES.PLANE_ONE]: '飞机带单',
  [HAND_TYPES.PLANE_TWO]: '飞机带对',
  [HAND_TYPES.FOUR_TWO_SINGLE]: '四带二',
  [HAND_TYPES.FOUR_TWO_PAIR]: '四带两对',
};

export function createDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (let r = 3; r <= 15; r += 1) {
      deck.push({ id: `${s}${r}`, r, s });
    }
  }
  deck.push({ id: 'J16', r: 16, s: 'J' });
  deck.push({ id: 'J17', r: 17, s: 'J' });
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

export function sortCardsDesc(cards) {
  return cards.slice().sort((a, b) => {
    if (b.r !== a.r) return b.r - a.r;
    return (SUIT_ORDER[b.s] || 0) - (SUIT_ORDER[a.s] || 0);
  });
}

export function sortCardsAsc(cards) {
  return cards.slice().sort((a, b) => {
    if (a.r !== b.r) return a.r - b.r;
    return (SUIT_ORDER[a.s] || 0) - (SUIT_ORDER[b.s] || 0);
  });
}

function getRankCounts(cards) {
  const map = new Map();
  for (const c of cards) {
    map.set(c.r, (map.get(c.r) || 0) + 1);
  }
  return map;
}

function isConsecutive(sortedAscRanks) {
  for (let i = 1; i < sortedAscRanks.length; i += 1) {
    if (sortedAscRanks[i] - sortedAscRanks[i - 1] !== 1) return false;
  }
  return true;
}

/**
 * 找出某组牌对应的所有合法牌型解读（处理如 33334444 可读作飞机带单或四带两对）
 */
export function analyzeAllHands(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return [];
  const n = cards.length;
  const counts = getRankCounts(cards);
  const ranksAsc = Array.from(counts.keys()).sort((a, b) => a - b);
  const distinct = ranksAsc.length;
  const results = [];

  if (n === 1) {
    results.push({ type: HAND_TYPES.SINGLE, mainRank: ranksAsc[0], length: 1, seqLen: 1 });
    return results;
  }

  if (n === 2) {
    if (ranksAsc[0] === 16 && ranksAsc[1] === 17) {
      results.push({ type: HAND_TYPES.ROCKET, mainRank: 17, length: 2, seqLen: 1 });
    } else if (distinct === 1) {
      results.push({ type: HAND_TYPES.PAIR, mainRank: ranksAsc[0], length: 2, seqLen: 1 });
    }
    return results;
  }

  if (n === 3 && distinct === 1) {
    results.push({ type: HAND_TYPES.TRIPLE, mainRank: ranksAsc[0], length: 3, seqLen: 1 });
    return results;
  }

  if (n === 4) {
    if (distinct === 1) {
      results.push({ type: HAND_TYPES.BOMB, mainRank: ranksAsc[0], length: 4, seqLen: 1 });
    } else {
      for (const [r, cnt] of counts.entries()) {
        if (cnt === 3) {
          results.push({ type: HAND_TYPES.TRIPLE_ONE, mainRank: r, length: 4, seqLen: 1 });
        }
      }
    }
    return results;
  }

  if (n === 5) {
    let tripleRank = null;
    let pairRank = null;
    for (const [r, cnt] of counts.entries()) {
      if (cnt === 3) tripleRank = r;
      else if (cnt === 2) pairRank = r;
    }
    if (tripleRank !== null && pairRank !== null) {
      results.push({ type: HAND_TYPES.TRIPLE_TWO, mainRank: tripleRank, length: 5, seqLen: 1 });
    }
  }

  // 顺子 (>=5, max A=14)
  if (n >= 5 && distinct === n && ranksAsc[n - 1] <= 14 && isConsecutive(ranksAsc)) {
    results.push({ type: HAND_TYPES.STRAIGHT, mainRank: ranksAsc[n - 1], length: n, seqLen: n });
  }

  // 连对 (>=6, even, max A=14)
  if (n >= 6 && n % 2 === 0 && distinct === n / 2 && ranksAsc[distinct - 1] <= 14) {
    const allPairs = Array.from(counts.values()).every((cnt) => cnt === 2);
    if (allPairs && isConsecutive(ranksAsc)) {
      results.push({ type: HAND_TYPES.DOUBLE_STRAIGHT, mainRank: ranksAsc[distinct - 1], length: n, seqLen: distinct });
    }
  }

  // 飞机不带 (n = 3k, k >= 2)
  if (n >= 6 && n % 3 === 0 && distinct === n / 3 && ranksAsc[distinct - 1] <= 14) {
    const allTriples = Array.from(counts.values()).every((cnt) => cnt === 3);
    if (allTriples && isConsecutive(ranksAsc)) {
      results.push({ type: HAND_TYPES.PLANE, mainRank: ranksAsc[distinct - 1], length: n, seqLen: distinct });
    }
  }

  // 找出所有点数 <= 14 且数量 >= 3 的候选点数，用于判定飞机带单 / 带对
  const tripleCandidates = ranksAsc.filter((r) => r <= 14 && counts.get(r) >= 3);

  // 飞机带单 (n = 4k, k >= 2)
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4;
    let bestMain = -1;
    for (let i = 0; i <= tripleCandidates.length - k; i += 1) {
      const slice = tripleCandidates.slice(i, i + k);
      if (isConsecutive(slice)) {
        // 检查带出的 k 张单牌不构成同时含大王小王的王炸? (允许普通带牌)
        if (slice[slice.length - 1] > bestMain) bestMain = slice[slice.length - 1];
      }
    }
    if (bestMain > 0) {
      results.push({ type: HAND_TYPES.PLANE_ONE, mainRank: bestMain, length: n, seqLen: k });
    }
  }

  // 飞机带对 (n = 5k, k >= 2)
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5;
    let bestMain = -1;
    for (let i = 0; i <= tripleCandidates.length - k; i += 1) {
      const slice = tripleCandidates.slice(i, i + k);
      if (!isConsecutive(slice)) continue;
      const bodySet = new Set(slice);
      let okPairs = true;
      let pairCount = 0;
      for (const [r, cnt] of counts.entries()) {
        const rem = bodySet.has(r) ? cnt - 3 : cnt;
        if (rem % 2 !== 0) {
          okPairs = false;
          break;
        }
        pairCount += rem / 2;
      }
      if (okPairs && pairCount === k && slice[slice.length - 1] > bestMain) {
        bestMain = slice[slice.length - 1];
      }
    }
    if (bestMain > 0) {
      results.push({ type: HAND_TYPES.PLANE_TWO, mainRank: bestMain, length: n, seqLen: k });
    }
  }

  // 四带二单 (n = 6)
  if (n === 6) {
    const hasRocketWings = counts.has(16) && counts.has(17);
    if (!hasRocketWings) {
      for (const [r, cnt] of counts.entries()) {
        if (cnt === 4) {
          results.push({ type: HAND_TYPES.FOUR_TWO_SINGLE, mainRank: r, length: 6, seqLen: 1 });
        }
      }
    }
  }

  // 四带两对 (n = 8)
  if (n === 8) {
    const quads = ranksAsc.filter((r) => counts.get(r) === 4).sort((a, b) => b - a);
    for (const q of quads) {
      let okPairs = true;
      let pairCount = 0;
      for (const [r, cnt] of counts.entries()) {
        if (r === q) continue;
        if (cnt % 2 !== 0) {
          okPairs = false;
          break;
        }
        pairCount += cnt / 2;
      }
      if (okPairs && pairCount === 2) {
        results.push({ type: HAND_TYPES.FOUR_TWO_PAIR, mainRank: q, length: 8, seqLen: 1 });
        break;
      }
    }
  }

  return results;
}

const PRIORITY = [
  HAND_TYPES.ROCKET,
  HAND_TYPES.BOMB,
  HAND_TYPES.PLANE,
  HAND_TYPES.PLANE_TWO,
  HAND_TYPES.PLANE_ONE,
  HAND_TYPES.STRAIGHT,
  HAND_TYPES.DOUBLE_STRAIGHT,
  HAND_TYPES.TRIPLE_TWO,
  HAND_TYPES.TRIPLE_ONE,
  HAND_TYPES.TRIPLE,
  HAND_TYPES.PAIR,
  HAND_TYPES.SINGLE,
  HAND_TYPES.FOUR_TWO_PAIR,
  HAND_TYPES.FOUR_TWO_SINGLE,
];

export function analyzeHand(cards) {
  const all = analyzeAllHands(cards);
  if (all.length === 0) return null;
  all.sort((a, b) => PRIORITY.indexOf(a.type) - PRIORITY.indexOf(b.type));
  return all[0];
}

export function canBeatPlay(prevPlay, candidateAnalysis) {
  if (!candidateAnalysis) return false;
  if (!prevPlay) return true;
  if (candidateAnalysis.type === HAND_TYPES.ROCKET) return true;
  if (prevPlay.type === HAND_TYPES.ROCKET) return false;
  if (candidateAnalysis.type === HAND_TYPES.BOMB) {
    if (prevPlay.type !== HAND_TYPES.BOMB) return true;
    return candidateAnalysis.mainRank > prevPlay.mainRank;
  }
  if (prevPlay.type === HAND_TYPES.BOMB) return false;
  return (
    candidateAnalysis.type === prevPlay.type &&
    candidateAnalysis.length === prevPlay.length &&
    candidateAnalysis.mainRank > prevPlay.mainRank
  );
}

/**
 * 给定选中的牌与上家牌型，返回可压制上家的最佳牌型解读（不合法返回 null）
 */
export function matchPlay(cards, prevPlay) {
  const all = analyzeAllHands(cards);
  if (all.length === 0) return null;
  if (!prevPlay) return analyzeHand(cards);
  for (const a of all) {
    if (canBeatPlay(prevPlay, a)) return a;
  }
  return null;
}

export function formatHandLabel(analysis) {
  if (!analysis) return '';
  const base = HAND_LABELS[analysis.type] || '牌型';
  if (analysis.type === HAND_TYPES.ROCKET) return '王炸！';
  if (analysis.type === HAND_TYPES.BOMB) return `${RANK_LABELS[analysis.mainRank]} 炸弹！`;
  return base;
}

// ============================================================
// 提示与出牌搜索（findHints）
// ============================================================

function groupCardsByRank(hand) {
  const byRank = new Map();
  for (const card of sortCardsAsc(hand)) {
    if (!byRank.has(card.r)) byRank.set(card.r, []);
    byRank.get(card.r).push(card);
  }
  return byRank;
}

function getAllSequences(ranksAsc, minLen) {
  const valid = ranksAsc.filter((r) => r <= 14);
  const seqs = [];
  for (let i = 0; i < valid.length; i += 1) {
    let end = i;
    while (end + 1 < valid.length && valid[end + 1] === valid[end] + 1) {
      end += 1;
      const len = end - i + 1;
      if (len >= minLen) seqs.push(valid.slice(i, end + 1));
    }
  }
  return seqs;
}

function pickKickers(hand, excludeIds, count, preferSingleRanks) {
  const pool = sortCardsAsc(hand.filter((c) => !excludeIds.has(c.id)));
  const counts = getRankCounts(pool);
  // 优先选单张、非王、非2、不拆炸弹
  const scored = pool.slice().sort((a, b) => {
    const ca = counts.get(a.r) || 1;
    const cb = counts.get(b.r) || 1;
    if (preferSingleRanks) {
      const ba = ca === 4 ? 3 : ca === 3 ? 2 : ca === 2 ? 1 : 0;
      const bb = cb === 4 ? 3 : cb === 3 ? 2 : cb === 2 ? 1 : 0;
      if (ba !== bb) return ba - bb;
    }
    return a.r - b.r;
  });
  if (scored.length < count) return null;
  const chosen = scored.slice(0, count);
  return chosen;
}

function pickPairKickers(hand, excludeIds, pairCount) {
  const pool = sortCardsAsc(hand.filter((c) => !excludeIds.has(c.id)));
  const byRank = groupCardsByRank(pool);
  const availablePairs = [];
  for (const [r, list] of byRank.entries()) {
    if (list.length >= 2) availablePairs.push({ r, cards: list.slice(0, 2), isBomb: list.length === 4, isTriple: list.length === 3 });
    if (list.length === 4) availablePairs.push({ r, cards: list.slice(2, 4), isBomb: true, isTriple: false });
  }
  // 优先纯对子，不拆三张或炸弹
  availablePairs.sort((a, b) => {
    const pa = a.isBomb ? 2 : a.isTriple ? 1 : 0;
    const pb = b.isBomb ? 2 : b.isTriple ? 1 : 0;
    if (pa !== pb) return pa - pb;
    return a.r - b.r;
  });
  if (availablePairs.length < pairCount) return null;
  const res = [];
  for (let i = 0; i < pairCount; i += 1) res.push(...availablePairs[i].cards);
  return res;
}

export function findHints(hand, prevPlay) {
  if (!Array.isArray(hand) || hand.length === 0) return [];
  const byRank = groupCardsByRank(hand);
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);
  const hints = [];
  const seenSig = new Set();

  const pushHint = (cards) => {
    if (!cards || cards.length === 0) return;
    const sig = cards.map((c) => c.r).sort((a, b) => a - b).join(',');
    if (seenSig.has(sig)) return;
    const analysis = matchPlay(cards, prevPlay);
    if (!analysis) return;
    seenSig.add(sig);
    hints.push({ cards: sortCardsDesc(cards), analysis });
  };

  // 若是自由出牌，直接返回一组按从小到大排好的合理起手牌建议
  if (!prevPlay) {
    // 一把出完优先
    const whole = analyzeHand(hand);
    if (whole) pushHint(hand);

    // 顺子
    for (const seq of getAllSequences(ranksAsc, 5)) {
      pushHint(seq.map((r) => byRank.get(r)[0]));
    }
    // 三带二 / 三带一 / 三不带
    for (const r of ranksAsc) {
      if (byRank.get(r).length === 3) {
        const body = byRank.get(r).slice(0, 3);
        const exc = new Set(body.map((c) => c.id));
        const p = pickPairKickers(hand, exc, 1);
        if (p) pushHint([...body, ...p]);
        const s = pickKickers(hand, exc, 1, true);
        if (s) pushHint([...body, ...s]);
        pushHint(body);
      }
    }
    // 连对
    const pairRanks = ranksAsc.filter((r) => byRank.get(r).length >= 2);
    for (const seq of getAllSequences(pairRanks, 3)) {
      pushHint(seq.flatMap((r) => byRank.get(r).slice(0, 2)));
    }
    // 单张（先出最小）
    for (const r of ranksAsc) {
      if (byRank.get(r).length === 1) pushHint([byRank.get(r)[0]]);
    }
    // 对子
    for (const r of ranksAsc) {
      if (byRank.get(r).length === 2) pushHint(byRank.get(r).slice(0, 2));
    }
    // 兜底任意最小单张
    if (hints.length === 0) pushHint([byRank.get(ranksAsc[0])[0]]);
    return hints;
  }

  // 跟牌：1. 同牌型压制（按不拆大组合优先 + 主牌从小到大）
  const { type, length, mainRank, seqLen } = prevPlay;

  if (type === HAND_TYPES.SINGLE) {
    const order = ranksAsc
      .filter((r) => r > mainRank)
      .sort((a, b) => {
        const ca = byRank.get(a).length;
        const cb = byRank.get(b).length;
        const pa = ca === 1 ? 0 : ca === 2 ? 1 : ca === 3 ? 2 : 3;
        const pb = cb === 1 ? 0 : cb === 2 ? 1 : cb === 3 ? 2 : 3;
        if (pa !== pb) return pa - pb;
        return a - b;
      });
    for (const r of order) pushHint([byRank.get(r)[0]]);
  } else if (type === HAND_TYPES.PAIR) {
    const order = ranksAsc
      .filter((r) => r > mainRank && byRank.get(r).length >= 2)
      .sort((a, b) => {
        const ca = byRank.get(a).length;
        const cb = byRank.get(b).length;
        const pa = ca === 2 ? 0 : ca === 3 ? 1 : 2;
        const pb = cb === 2 ? 0 : cb === 3 ? 1 : 2;
        if (pa !== pb) return pa - pb;
        return a - b;
      });
    for (const r of order) pushHint(byRank.get(r).slice(0, 2));
  } else if (type === HAND_TYPES.TRIPLE) {
    for (const r of ranksAsc) {
      if (r > mainRank && byRank.get(r).length >= 3) pushHint(byRank.get(r).slice(0, 3));
    }
  } else if (type === HAND_TYPES.TRIPLE_ONE) {
    for (const r of ranksAsc) {
      if (r > mainRank && byRank.get(r).length >= 3) {
        const body = byRank.get(r).slice(0, 3);
        const k = pickKickers(hand, new Set(body.map((c) => c.id)), 1, true);
        if (k) pushHint([...body, ...k]);
      }
    }
  } else if (type === HAND_TYPES.TRIPLE_TWO) {
    for (const r of ranksAsc) {
      if (r > mainRank && byRank.get(r).length >= 3) {
        const body = byRank.get(r).slice(0, 3);
        const p = pickPairKickers(hand, new Set(body.map((c) => c.id)), 1);
        if (p) pushHint([...body, ...p]);
      }
    }
  } else if (type === HAND_TYPES.STRAIGHT) {
    const len = length;
    const valid = ranksAsc.filter((r) => r <= 14);
    for (let i = 0; i <= valid.length - len; i += 1) {
      const slice = valid.slice(i, i + len);
      if (slice[len - 1] > mainRank && isConsecutive(slice)) {
        pushHint(slice.map((r) => byRank.get(r)[0]));
      }
    }
  } else if (type === HAND_TYPES.DOUBLE_STRAIGHT) {
    const k = seqLen || length / 2;
    const valid = ranksAsc.filter((r) => r <= 14 && byRank.get(r).length >= 2);
    for (let i = 0; i <= valid.length - k; i += 1) {
      const slice = valid.slice(i, i + k);
      if (slice[k - 1] > mainRank && isConsecutive(slice)) {
        pushHint(slice.flatMap((r) => byRank.get(r).slice(0, 2)));
      }
    }
  } else if (type === HAND_TYPES.PLANE) {
    const k = seqLen || length / 3;
    const valid = ranksAsc.filter((r) => r <= 14 && byRank.get(r).length >= 3);
    for (let i = 0; i <= valid.length - k; i += 1) {
      const slice = valid.slice(i, i + k);
      if (slice[k - 1] > mainRank && isConsecutive(slice)) {
        pushHint(slice.flatMap((r) => byRank.get(r).slice(0, 3)));
      }
    }
  } else if (type === HAND_TYPES.PLANE_ONE) {
    const k = seqLen || length / 4;
    const valid = ranksAsc.filter((r) => r <= 14 && byRank.get(r).length >= 3);
    for (let i = 0; i <= valid.length - k; i += 1) {
      const slice = valid.slice(i, i + k);
      if (slice[k - 1] > mainRank && isConsecutive(slice)) {
        const body = slice.flatMap((r) => byRank.get(r).slice(0, 3));
        const wing = pickKickers(hand, new Set(body.map((c) => c.id)), k, true);
        if (wing) pushHint([...body, ...wing]);
      }
    }
  } else if (type === HAND_TYPES.PLANE_TWO) {
    const k = seqLen || length / 5;
    const valid = ranksAsc.filter((r) => r <= 14 && byRank.get(r).length >= 3);
    for (let i = 0; i <= valid.length - k; i += 1) {
      const slice = valid.slice(i, i + k);
      if (slice[k - 1] > mainRank && isConsecutive(slice)) {
        const body = slice.flatMap((r) => byRank.get(r).slice(0, 3));
        const wing = pickPairKickers(hand, new Set(body.map((c) => c.id)), k);
        if (wing) pushHint([...body, ...wing]);
      }
    }
  } else if (type === HAND_TYPES.FOUR_TWO_SINGLE) {
    for (const r of ranksAsc) {
      if (r > mainRank && byRank.get(r).length === 4) {
        const body = byRank.get(r).slice(0, 4);
        const wing = pickKickers(hand, new Set(body.map((c) => c.id)), 2, true);
        if (wing && !(wing[0].r === 16 && wing[1].r === 17) && !(wing[0].r === 17 && wing[1].r === 16)) {
          pushHint([...body, ...wing]);
        }
      }
    }
  } else if (type === HAND_TYPES.FOUR_TWO_PAIR) {
    for (const r of ranksAsc) {
      if (r > mainRank && byRank.get(r).length === 4) {
        const body = byRank.get(r).slice(0, 4);
        const wing = pickPairKickers(hand, new Set(body.map((c) => c.id)), 2);
        if (wing) pushHint([...body, ...wing]);
      }
    }
  }

  // 2. 炸弹（除非上家已经是王炸）
  if (type !== HAND_TYPES.ROCKET) {
    for (const r of ranksAsc) {
      if (byRank.get(r).length === 4) {
        if (type !== HAND_TYPES.BOMB || r > mainRank) {
          pushHint(byRank.get(r).slice(0, 4));
        }
      }
    }
    // 3. 王炸
    if (byRank.has(16) && byRank.has(17)) {
      pushHint([byRank.get(16)[0], byRank.get(17)[0]]);
    }
  }

  return hints;
}

// ============================================================
// AI 叫分与智能出牌（支持农民配合与残局顶牌）
// ============================================================

export function chooseDdzBid({ hand, highestBid }) {
  const counts = getRankCounts(hand);
  let score = 0;
  if (counts.has(17)) score += 4;
  if (counts.has(16)) score += 3;
  score += (counts.get(15) || 0) * 2;
  score += (counts.get(14) || 0) * 0.7;
  for (const [r, cnt] of counts.entries()) {
    if (cnt === 4) score += 4.5;
    else if (cnt === 3 && r >= 11) score += 1.2;
  }
  const hasRocket = counts.has(16) && counts.has(17);
  if (hasRocket) score += 3;

  let desired = 0;
  if (score >= 10) desired = 3;
  else if (score >= 7.5) desired = 2;
  else if (score >= 5) desired = 1;

  // 加一点小幅随机波动，避免机器人过于死板
  if (desired === 0 && score >= 4.2 && Math.random() < 0.35) desired = 1;
  if (desired === 2 && score >= 9 && Math.random() < 0.4) desired = 3;

  if (desired <= highestBid) return 0;
  return desired;
}

export function chooseDdzPlay({
  hand,
  seatIdx,
  landlordIdx,
  lastPlay, // { seatIdx, cards, analysis } | null
  seatCardCounts, // [c0, c1, c2]
}) {
  const isLandlord = seatIdx === landlordIdx;
  const prevPlay = lastPlay && lastPlay.seatIdx !== seatIdx ? lastPlay.analysis : null;

  // 若手牌本身就是一个合法且能出完的组合（如最后剩顺子/炸弹/三带一），直接全出！
  const wholeMatch = matchPlay(hand, prevPlay);
  if (wholeMatch) {
    return { action: 'play', cards: sortCardsDesc(hand), analysis: wholeMatch };
  }

  const hints = findHints(hand, prevPlay);
  if (hints.length === 0) return { action: 'pass' };

  // 1. 自由出牌（Lead）
  if (!prevPlay) {
    const enemyMin = isLandlord
      ? Math.min(seatCardCounts[(seatIdx + 1) % 3], seatCardCounts[(seatIdx + 2) % 3])
      : seatCardCounts[landlordIdx];

    // 优先出不带炸弹/王炸、牌数较多或较小的起手牌（避免先手把王炸炸弹甩掉）
    const nonBombs = hints.filter(
      (h) => h.analysis.type !== HAND_TYPES.BOMB && h.analysis.type !== HAND_TYPES.ROCKET
    );
    const pool = nonBombs.length > 0 ? nonBombs : hints;

    // 若对手只剩 1 张牌，尽量先出对子/顺子/三带或大单张防止放走
    if (enemyMin === 1) {
      const multi = pool.filter((h) => h.cards.length >= 2);
      if (multi.length > 0) return { action: 'play', ...multi[0] };
      const singlesDesc = pool
        .filter((h) => h.analysis.type === HAND_TYPES.SINGLE)
        .sort((a, b) => b.analysis.mainRank - a.analysis.mainRank);
      if (singlesDesc.length > 0) return { action: 'play', ...singlesDesc[0] };
    }

    // 否则优先打小牌型（顺子/连对/三带 > 低单/低对）
    const ranked = pool.slice().sort((a, b) => {
      const score = (h) => {
        const lenBonus = h.cards.length >= 5 ? -20 : h.cards.length >= 4 ? -14 : h.cards.length === 3 ? -8 : 0;
        return lenBonus + h.analysis.mainRank;
      };
      return score(a) - score(b);
    });
    return { action: 'play', ...ranked[0] };
  }

  // 2. 跟牌（Follow）
  const prevSeat = lastPlay.seatIdx;
  const isFromTeammate = !isLandlord && prevSeat !== landlordIdx;
  const landlordCards = seatCardCounts[landlordIdx];
  const prevCount = seatCardCounts[prevSeat];
  const nonBombs = hints.filter(
    (h) => h.analysis.type !== HAND_TYPES.BOMB && h.analysis.type !== HAND_TYPES.ROCKET
  );
  const bombs = hints.filter(
    (h) => h.analysis.type === HAND_TYPES.BOMB || h.analysis.type === HAND_TYPES.ROCKET
  );

  // 队友出的牌：若队友快赢了或牌面已经较大，绝不内战压队友！
  if (isFromTeammate) {
    if (prevCount <= 3) return { action: 'pass' };
    if (nonBombs.length === 0) return { action: 'pass' };
    if (prevPlay.mainRank >= 13 || prevPlay.type === HAND_TYPES.BOMB || prevPlay.type === HAND_TYPES.ROCKET) {
      return { action: 'pass' };
    }
    // 只有手牌很少且是小牌顺手接时才压，否则大概率过牌让队友掌控
    if (hand.length > 4 && Math.random() < 0.72) return { action: 'pass' };
    const mild = nonBombs[0];
    if (mild.analysis.mainRank >= 15) return { action: 'pass' };
    return { action: 'play', ...mild };
  }

  // 敌方（或地主面对农民）出的牌：优先用普通牌最小压制
  if (nonBombs.length > 0) {
    // 地主只剩 1-2 张时，农民尽力顶大牌阻止跑路
    if (!isLandlord && landlordCards <= 2 && prevPlay.type === HAND_TYPES.SINGLE) {
      const biggest = nonBombs.slice().sort((a, b) => b.analysis.mainRank - a.analysis.mainRank)[0];
      return { action: 'play', ...biggest };
    }
    // 常规：若不是关键局且对方牌太高（如用王/2接小牌），可适度保留
    const best = nonBombs[0];
    const danger = isLandlord ? prevCount <= 4 : landlordCards <= 4;
    if (!danger && best.analysis.mainRank >= 16 && hand.length > 5 && Math.random() < 0.4) {
      return { action: 'pass' };
    }
    return { action: 'play', ...best };
  }

  // 仅剩炸弹/王炸能压制：仅在对方报单报双、剩余 <= 5 张，或自己炸后优势极大时炸
  if (bombs.length > 0) {
    const enemyThreat = isLandlord ? prevCount <= 5 : landlordCards <= 5;
    if (enemyThreat || hand.length <= 6 || (prevPlay.type === HAND_TYPES.BOMB && Math.random() < 0.55)) {
      return { action: 'play', ...bombs[0] };
    }
  }

  return { action: 'pass' };
}
