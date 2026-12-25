/**
 * 推倒胡麻将 — 前后端共用规则引擎与 AI 决策模块
 * 牌面编码：
 * - 万：1m..9m
 * - 筒：1p..9p
 * - 条：1s..9s
 * - 字牌：1z(东) 2z(南) 3z(西) 4z(北) 5z(中) 6z(发) 7z(白)
 */

export const SUITS = ['m', 'p', 's'];
export const HONOR_TILES = ['1z', '2z', '3z', '4z', '5z', '6z', '7z'];
export const TERMINAL_AND_HONOR = [
  '1m', '9m', '1p', '9p', '1s', '9s',
  '1z', '2z', '3z', '4z', '5z', '6z', '7z',
];

export const WIND_LABELS = ['东', '南', '西', '北'];
export const HONOR_LABELS = {
  '1z': '东',
  '2z': '南',
  '3z': '西',
  '4z': '北',
  '5z': '中',
  '6z': '发',
  '7z': '白',
};

const SUIT_ORDER = { m: 0, p: 1, s: 2, z: 3 };
const SUIT_NAME = { m: '万', p: '筒', s: '条', z: '' };

export function parseTile(tile) {
  if (!tile || tile.length < 2) return null;
  const rank = Number(tile[0]);
  const suit = tile[1];
  if (!Number.isInteger(rank) || !(suit in SUIT_ORDER)) return null;
  if (suit === 'z' && (rank < 1 || rank > 7)) return null;
  if (suit !== 'z' && (rank < 1 || rank > 9)) return null;
  return { rank, suit };
}

export function tileIndex(tile) {
  const p = parseTile(tile);
  if (!p) return -1;
  return SUIT_ORDER[p.suit] * 9 + (p.rank - 1);
}

export function indexToTile(idx) {
  const sIdx = Math.floor(idx / 9);
  const rank = (idx % 9) + 1;
  const suit = ['m', 'p', 's', 'z'][sIdx];
  return `${rank}${suit}`;
}

export function formatTileName(tile) {
  const p = parseTile(tile);
  if (!p) return tile;
  if (p.suit === 'z') return HONOR_LABELS[tile] || tile;
  return `${p.rank}${SUIT_NAME[p.suit]}`;
}

export function sortTiles(tiles) {
  return tiles.slice().sort((a, b) => tileIndex(a) - tileIndex(b));
}

export function createDeck({ withHonors = true } = {}) {
  const deck = [];
  for (const suit of SUITS) {
    for (let r = 1; r <= 9; r += 1) {
      const t = `${r}${suit}`;
      deck.push(t, t, t, t);
    }
  }
  if (withHonors) {
    for (const h of HONOR_TILES) {
      deck.push(h, h, h, h);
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

export function countTiles(tiles) {
  const counts = new Int8Array(34);
  for (const t of tiles) {
    const idx = tileIndex(t);
    if (idx >= 0) counts[idx] += 1;
  }
  return counts;
}

/**
 * 递归检查 counts（不含将牌）是否能全部分解为刻子/顺子。
 */
function canDecomposeMelds(counts, remaining) {
  if (remaining === 0) return true;

  let first = -1;
  for (let i = 0; i < 34; i += 1) {
    if (counts[i] > 0) {
      first = i;
      break;
    }
  }
  if (first === -1) return true;

  // 尝试刻子 (AAA)
  if (counts[first] >= 3) {
    counts[first] -= 3;
    if (canDecomposeMelds(counts, remaining - 3)) {
      counts[first] += 3;
      return true;
    }
    counts[first] += 3;
  }

  // 尝试顺子 (ABC，仅限万筒条且不跨花色)
  if (first < 27 && first % 9 <= 6 && counts[first + 1] > 0 && counts[first + 2] > 0) {
    counts[first] -= 1;
    counts[first + 1] -= 1;
    counts[first + 2] -= 1;
    if (canDecomposeMelds(counts, remaining - 3)) {
      counts[first] += 1;
      counts[first + 1] += 1;
      counts[first + 2] += 1;
      return true;
    }
    counts[first] += 1;
    counts[first + 1] += 1;
    counts[first + 2] += 1;
  }

  return false;
}

/**
 * 检查是否满足常规 4面子(含已副露) + 1将 的和牌结构。
 */
export function isStandardWin(concealedTiles) {
  const total = concealedTiles.length;
  if (total % 3 !== 2) return false;
  const counts = countTiles(concealedTiles);

  for (let i = 0; i < 34; i += 1) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      const ok = canDecomposeMelds(counts, total - 2);
      counts[i] += 2;
      if (ok) return true;
    }
  }
  return false;
}

/**
 * 检查七对（需无副露，14张手牌，每张成对；4张同牌计两对）。
 */
export function isSevenPairs(concealedTiles, meldCount = 0) {
  if (meldCount > 0 || concealedTiles.length !== 14) return false;
  const counts = countTiles(concealedTiles);
  let pairs = 0;
  let quads = 0;
  for (let i = 0; i < 34; i += 1) {
    if (counts[i] === 0) continue;
    if (counts[i] === 2) pairs += 1;
    else if (counts[i] === 4) {
      pairs += 2;
      quads += 1;
    } else return false;
  }
  return pairs === 7 ? (quads > 0 ? 'luxury' : 'normal') : false;
}

/**
 * 检查十三幺（需带字牌且无副露，14张手牌）。
 */
export function isThirteenOrphans(concealedTiles, meldCount = 0) {
  if (meldCount > 0 || concealedTiles.length !== 14) return false;
  const counts = countTiles(concealedTiles);
  let hasPair = false;
  for (const t of TERMINAL_AND_HONOR) {
    const c = counts[tileIndex(t)];
    if (c === 0) return false;
    if (c === 2) hasPair = true;
    else if (c > 2) return false;
  }
  return hasPair;
}

function wildcardCountIn(tiles, wildcardTile) {
  if (!wildcardTile) return 0;
  return tiles.reduce((count, tile) => count + (tile === wildcardTile ? 1 : 0), 0);
}

function findWildcardMelds(counts, wildcards, groupsLeft) {
  if (groupsLeft === 0) return wildcards === 0 && counts.every((count) => count === 0);
  const first = counts.findIndex((count) => count > 0);
  if (first < 0) return wildcards >= groupsLeft * 3;

  const tripletTake = Math.min(3, counts[first]);
  const tripletNeed = 3 - tripletTake;
  if (tripletNeed <= wildcards) {
    const next = counts.slice();
    next[first] -= tripletTake;
    if (findWildcardMelds(next, wildcards - tripletNeed, groupsLeft - 1)) return true;
  }

  if (first < 27 && first % 9 <= 6) {
    const next = counts.slice();
    next[first] -= 1;
    let need = 0;
    for (const index of [first + 1, first + 2]) {
      if (next[index] > 0) next[index] -= 1;
      else need += 1;
    }
    if (need <= wildcards && findWildcardMelds(next, wildcards - need, groupsLeft - 1)) return true;
  }
  return false;
}

function isStandardWinWithWildcards(concealedTiles, meldCount, wildcardTile) {
  if (!wildcardTile || concealedTiles.length % 3 !== 2) return false;
  const wildcards = wildcardCountIn(concealedTiles, wildcardTile);
  const counts = countTiles(concealedTiles);
  counts[tileIndex(wildcardTile)] -= wildcards;
  const groups = (concealedTiles.length - 2) / 3;
  for (let pairIndex = 0; pairIndex < 34; pairIndex += 1) {
    const pairCount = counts[pairIndex];
    const pairNeed = Math.max(0, 2 - Math.min(2, pairCount));
    if (pairNeed > wildcards) continue;
    const next = counts.slice();
    next[pairIndex] -= Math.min(2, pairCount);
    if (findWildcardMelds(next, wildcards - pairNeed, groups)) return true;
  }
  if (wildcards >= 2 && findWildcardMelds(counts, wildcards - 2, groups)) return true;
  return false;
}

function isSevenPairsWithWildcards(concealedTiles, meldCount, wildcardTile) {
  if (!wildcardTile || meldCount > 0 || concealedTiles.length !== 14) return false;
  const wildcards = wildcardCountIn(concealedTiles, wildcardTile);
  const counts = countTiles(concealedTiles);
  counts[tileIndex(wildcardTile)] -= wildcards;
  let pairs = 0;
  let singles = 0;
  let quads = 0;
  for (const count of counts) {
    pairs += Math.floor(count / 2);
    singles += count % 2;
    if (count === 4) quads += 1;
  }
  if (singles > wildcards) return false;
  pairs += singles + Math.floor((wildcards - singles) / 2);
  if (pairs < 7) return false;
  return quads > 0 ? 'luxury' : 'normal';
}

function isThirteenOrphansWithWildcards(concealedTiles, meldCount, wildcardTile) {
  if (!wildcardTile || meldCount > 0 || concealedTiles.length !== 14) return false;
  const wildcards = wildcardCountIn(concealedTiles, wildcardTile);
  const counts = countTiles(concealedTiles);
  counts[tileIndex(wildcardTile)] -= wildcards;
  let missing = 0;
  let pair = false;
  for (const tile of TERMINAL_AND_HONOR) {
    const count = counts[tileIndex(tile)];
    if (count === 0) missing += 1;
    else if (count === 2) pair = true;
    else if (count > 2) return false;
  }
  for (let index = 0; index < 34; index += 1) {
    if (!TERMINAL_AND_HONOR.includes(indexToTile(index)) && counts[index] > 0) return false;
  }
  return wildcards >= missing + (pair ? 0 : 1);
}

export function canWin(concealedTiles, melds = [], options = {}) {
  const allowSevenPairs = options.allowSevenPairs !== false;
  const withHonors = options.withHonors !== false;
  if (options.wildcardTile) {
    if (isStandardWinWithWildcards(concealedTiles, melds.length, options.wildcardTile)) return true;
    if (allowSevenPairs && isSevenPairsWithWildcards(concealedTiles, melds.length, options.wildcardTile)) return true;
    if (withHonors && isThirteenOrphansWithWildcards(concealedTiles, melds.length, options.wildcardTile)) return true;
  }
  if (isStandardWin(concealedTiles)) return true;
  if (allowSevenPairs && isSevenPairs(concealedTiles, melds.length)) return true;
  if (withHonors && isThirteenOrphans(concealedTiles, melds.length)) return true;
  return false;
}

/**
 * 判断手里所有面子是否全是刻子/杠（碰碰胡）。
 */
function checkAllTriplets(concealedTiles, melds = []) {
  for (const m of melds) {
    if (m.type === 'chi') return false;
  }
  const counts = countTiles(concealedTiles);
  let pairs = 0;
  for (let i = 0; i < 34; i += 1) {
    const c = counts[i];
    if (c === 0 || c === 3) continue;
    if (c === 2) pairs += 1;
    else return false;
  }
  return pairs === 1;
}

/**
 * 获取当前听牌列表（输入 13/10/7/4/1 张暗手牌）。
 */
export function getWinningWaits(concealedTiles, melds = [], options = {}) {
  const waits = [];
  const withHonors = options.withHonors !== false;
  const maxIdx = withHonors ? 34 : 27;
  const existingCounts = countTiles(concealedTiles);

  for (let i = 0; i < maxIdx; i += 1) {
    if (existingCounts[i] >= 4) continue;
    const t = indexToTile(i);
    if (canWin([...concealedTiles, t], melds, options)) {
      waits.push(t);
    }
  }
  return waits;
}

/**
 * 为手牌中每一张可打出的牌计算打完后的听牌信息。
 * 返回 Map<tile, string[]>
 */
export function getDiscardTenpaiHints(concealedTiles, melds = [], options = {}) {
  const result = {};
  const seen = new Set();
  for (let i = 0; i < concealedTiles.length; i += 1) {
    const t = concealedTiles[i];
    if (seen.has(t)) continue;
    seen.add(t);
    const rest = concealedTiles.slice();
    rest.splice(i, 1);
    const waits = getWinningWaits(rest, melds, options);
    if (waits.length > 0) result[t] = waits;
  }
  return result;
}

/**
 * 计算推倒胡胡牌番型与得分（底分 1）。
 */
export function scoreWinningHand({
  concealedTiles,
  melds = [],
  winType = 'dianpao', // 'zimo' | 'dianpao'
  isKongWin = false,
  isRobbingKong = false,
  options = {},
}) {
  const tags = [];
  let fan = 1; // 推倒胡底分 1
  const wildcardTile = options.wildcardTile;
  const wildcardCount = wildcardCountIn(concealedTiles, wildcardTile);

  const allTiles = concealedTiles.slice();
  for (const m of melds) {
    for (const t of m.tiles) allTiles.push(t);
  }

  const thirteen = options.withHonors !== false && (
    isThirteenOrphans(concealedTiles, melds.length) ||
    isThirteenOrphansWithWildcards(concealedTiles, melds.length, wildcardTile)
  );
  const seven = options.allowSevenPairs !== false && (
    isSevenPairs(concealedTiles, melds.length) ||
    isSevenPairsWithWildcards(concealedTiles, melds.length, wildcardTile)
  );

  if (thirteen) {
    tags.push({ label: '十三幺', bonus: 8 });
    fan += 8;
  } else if (seven === 'luxury') {
    tags.push({ label: '豪华七对', bonus: 4 });
    fan += 4;
  } else if (seven === 'normal') {
    tags.push({ label: '七对', bonus: 2 });
    fan += 2;
  } else if (checkAllTriplets(concealedTiles, melds)) {
    tags.push({ label: '碰碰胡', bonus: 2 });
    fan += 2;
  }

  // 花色检查：清一色 / 混一色
  const suitsUsed = new Set();
  let hasHonor = false;
  for (const t of allTiles) {
    if (t === wildcardTile) continue;
    const p = parseTile(t);
    if (!p) continue;
    if (p.suit === 'z') hasHonor = true;
    else suitsUsed.add(p.suit);
  }
  if (!thirteen && suitsUsed.size === 1) {
    if (hasHonor) {
      tags.push({ label: '混一色', bonus: 2 });
      fan += 2;
    } else {
      tags.push({ label: '清一色', bonus: 4 });
      fan += 4;
    }
  }

  // 门前清（无明副露）
  const hasOpenMeld = melds.some((m) => m.type !== 'angang');
  if (!thirteen && !seven && !hasOpenMeld) {
    tags.push({ label: '门前清', bonus: 1 });
    fan += 1;
  }

  if (winType === 'zimo') {
    tags.push({ label: '自摸', bonus: 1 });
    fan += 1;
  }
  if (isKongWin) {
    tags.push({ label: '杠上开花', bonus: 2 });
    fan += 2;
  }
  if (isRobbingKong) {
    tags.push({ label: '抢杠胡', bonus: 2 });
    fan += 2;
  }

  if (tags.length === 0) {
    tags.push({ label: '平胡', bonus: 1 });
  }

  if (wildcardCount > 0) tags.push({ label: '癞子', bonus: 0 });

  return { score: fan, tags };
}

export function canPeng(hand, tile) {
  let c = 0;
  for (const t of hand) if (t === tile) c += 1;
  return c >= 2;
}

export function canMingGang(hand, tile) {
  let c = 0;
  for (const t of hand) if (t === tile) c += 1;
  return c >= 3;
}

/**
 * 自己回合可执行的暗杠 / 补杠选项。
 */
export function getSelfGangOptions(hand, melds = []) {
  const counts = countTiles(hand);
  const options = [];

  for (let i = 0; i < 34; i += 1) {
    if (counts[i] === 4) {
      options.push({ type: 'angang', tile: indexToTile(i) });
    }
  }

  for (const m of melds) {
    if (m.type === 'peng' && counts[tileIndex(m.tile)] >= 1) {
      options.push({ type: 'bugang', tile: m.tile });
    }
  }
  return options;
}

// ============================================================
// 智能 AI 机器人决策（向听效率 + 花色倾向 + 听牌进张）
// ============================================================

function estimateHandEfficiency(tiles, melds = [], visibleCounts = null, options = {}) {
  const counts = countTiles(tiles);
  let score = 0;

  // 若已听牌，优先选等待张数最多的牌型
  const waits = getWinningWaits(tiles, melds, options);
  if (waits.length > 0) {
    let liveWaits = 0;
    for (const w of waits) {
      const idx = tileIndex(w);
      const seen = visibleCounts ? visibleCounts[idx] : counts[idx];
      liveWaits += Math.max(0, 4 - seen);
    }
    return 10000 + waits.length * 140 + liveWaits * 95;
  }

  // 计算七对进度（无副露时）
  if (melds.length === 0) {
    let pairCount = 0;
    for (let i = 0; i < 34; i += 1) {
      pairCount += Math.floor(counts[i] / 2);
    }
    if (pairCount >= 4) score += pairCount * 42;
  }

  // 统计各花色张数，鼓励清一色/混一色潜质
  const suitTotals = { m: 0, p: 0, s: 0, z: 0 };
  for (const t of tiles) {
    const p = parseTile(t);
    if (p) suitTotals[p.suit] += 1;
  }
  const maxSuitCount = Math.max(suitTotals.m, suitTotals.p, suitTotals.s);
  if (maxSuitCount >= 7) score += (maxSuitCount - 6) * 28;

  // 评估刻子、对子、顺子与搭子潜力
  const work = Int8Array.from(counts);

  // 先提取刻子与顺子
  for (let i = 0; i < 34; i += 1) {
    if (work[i] >= 3) {
      score += 120;
      work[i] -= 3;
    }
  }
  for (let s = 0; s < 3; s += 1) {
    const base = s * 9;
    for (let r = 0; r <= 6; r += 1) {
      while (work[base + r] > 0 && work[base + r + 1] > 0 && work[base + r + 2] > 0) {
        score += 112;
        work[base + r] -= 1;
        work[base + r + 1] -= 1;
        work[base + r + 2] -= 1;
      }
    }
  }

  // 再评估对子、两面搭、嵌张/边张搭
  let pairs = 0;
  for (let i = 0; i < 34; i += 1) {
    if (work[i] >= 2) {
      pairs += 1;
      score += i >= 27 ? 62 : 56;
      work[i] -= 2;
    }
  }
  if (pairs > 1) score += (pairs - 1) * 14;

  for (let s = 0; s < 3; s += 1) {
    const base = s * 9;
    for (let r = 0; r <= 7; r += 1) {
      if (work[base + r] > 0 && work[base + r + 1] > 0) {
        // 两面搭优于边张
        const isEdge = r === 0 || r === 7;
        score += isEdge ? 28 : 44;
        work[base + r] -= 1;
        work[base + r + 1] -= 1;
      }
    }
    for (let r = 0; r <= 6; r += 1) {
      if (work[base + r] > 0 && work[base + r + 2] > 0) {
        score += 32;
        work[base + r] -= 1;
        work[base + r + 2] -= 1;
      }
    }
  }

  // 孤张价值：中张 > 边张 > 孤立字牌（已绝张的字牌最低）
  for (let i = 0; i < 34; i += 1) {
    if (work[i] <= 0) continue;
    if (i >= 27) {
      const seen = visibleCounts ? visibleCounts[i] : counts[i];
      score += seen >= 3 ? -32 : -18;
    } else {
      const rank = (i % 9) + 1;
      const distFromCenter = Math.abs(rank - 5);
      score += (5 - distFromCenter) * 4;
    }
  }

  return score;
}

/**
 * AI 选择打哪一张牌。
 */
export function chooseAiDiscard(hand, melds = [], visibleTiles = [], options = {}) {
  if (!hand || hand.length === 0) return null;
  const visibleCounts = countTiles([...visibleTiles, ...hand]);
  const seenCandidates = new Set();
  let bestTile = hand[hand.length - 1];
  let bestScore = -Infinity;

  for (let i = 0; i < hand.length; i += 1) {
    const t = hand[i];
    if (seenCandidates.has(t)) continue;
    seenCandidates.add(t);

    const rest = hand.slice();
    rest.splice(i, 1);
    let sc = estimateHandEfficiency(rest, melds, visibleCounts, options);

    // 轻微安全性偏好：若桌上已经打出多张同牌，作为安全牌稍微加分
    const idx = tileIndex(t);
    if (visibleCounts[idx] >= 3) sc += 4;
    // 略微优先保留刚抓的新牌以外的孤字牌（轻微扰动使对局自然）
    sc += Math.random() * 1.8;

    if (sc > bestScore) {
      bestScore = sc;
      bestTile = t;
    }
  }
  return bestTile;
}

/**
 * AI 决定对别人打出的牌是否 碰 / 杠 / 胡。
 * available: ['hu', 'gang', 'peng']
 */
export function chooseAiClaim(hand, melds, discardedTile, available, visibleTiles = [], options = {}) {
  if (available.includes('hu')) return 'hu';

  const currentBest = (() => {
    const vis = countTiles([...visibleTiles, ...hand]);
    return estimateHandEfficiency(hand, melds, vis, options);
  })();

  if (available.includes('gang')) {
    const remain = hand.filter((t) => t !== discardedTile);
    const afterMelds = [...melds, { type: 'minggang', tile: discardedTile, tiles: [discardedTile, discardedTile, discardedTile, discardedTile] }];
    const vis = countTiles([...visibleTiles, ...hand]);
    const afterScore = estimateHandEfficiency(remain, afterMelds, vis, options);
    // 若原先未处于听牌状态，明杠通常收益很高
    if (currentBest < 10000 || afterScore >= 10000) return 'gang';
  }

  if (available.includes('peng')) {
    const remain = hand.slice();
    for (let k = 0; k < 2; k += 1) {
      const idx = remain.indexOf(discardedTile);
      if (idx >= 0) remain.splice(idx, 1);
    }
    const afterMelds = [...melds, { type: 'peng', tile: discardedTile, tiles: [discardedTile, discardedTile, discardedTile] }];
    const p = parseTile(discardedTile);
    const isHonorPeng = p && p.suit === 'z';
    const vis = countTiles([...visibleTiles, ...hand]);

    // 碰完需打一张，比较最高效率
    let maxAfter = -Infinity;
    const tried = new Set();
    for (let i = 0; i < remain.length; i += 1) {
      if (tried.has(remain[i])) continue;
      tried.add(remain[i]);
      const sub = remain.slice();
      sub.splice(i, 1);
      const val = estimateHandEfficiency(sub, afterMelds, vis, options);
      if (val > maxAfter) maxAfter = val;
    }

    if (isHonorPeng || maxAfter >= currentBest + 18) {
      return 'peng';
    }
  }

  return 'pass';
}

export function chooseAiSelfGang(hand, melds, gangOptions, visibleTiles = [], options = {}) {
  if (!gangOptions || gangOptions.length === 0) return null;
  const vis = countTiles([...visibleTiles, ...hand]);
  const wasTenpai = getWinningWaits(hand.slice(0, hand.length - 1), melds, options).length > 0;
  for (const opt of gangOptions) {
    if (!wasTenpai) return opt;
    // 暗杠/补杠尽量不破坏已有听牌
    const rest = hand.filter((t) => t !== opt.tile);
    const nextMelds =
      opt.type === 'angang'
        ? [...melds, { type: 'angang', tile: opt.tile, tiles: [opt.tile, opt.tile, opt.tile, opt.tile] }]
        : melds.map((m) => (m.type === 'peng' && m.tile === opt.tile ? { ...m, type: 'bugang', tiles: [opt.tile, opt.tile, opt.tile, opt.tile] } : m));
    if (getWinningWaits(rest, nextMelds, options).length > 0) {
      return opt;
    }
  }
  return null;
}
