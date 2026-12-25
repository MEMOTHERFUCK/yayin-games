export const BOARD_SIZE = 15;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

export const DIRECTIONS = [
  [0, 1], // horizontal
  [1, 0], // vertical
  [1, 1], // diagonal \
  [1, -1], // diagonal /
];

export const COLUMN_LABELS = 'ABCDEFGHIJKLMNO';

export function createBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(EMPTY));
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function isInBounds(r, c) {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

export function oppositeColor(color) {
  return color === BLACK ? WHITE : BLACK;
}

export function formatCoord(r, c) {
  if (!isInBounds(r, c)) return '--';
  return `${COLUMN_LABELS[c]}${BOARD_SIZE - r}`;
}

/**
 * Collect contiguous stones of `color` along direction `(dr, dc)` passing through `(r, c)`.
 * Assumes board[r][c] === color.
 */
function getContiguousLine(board, r, c, dr, dc, color) {
  const line = [[r, c]];
  let nr = r - dr;
  let nc = c - dc;
  while (isInBounds(nr, nc) && board[nr][nc] === color) {
    line.unshift([nr, nc]);
    nr -= dr;
    nc -= dc;
  }
  nr = r + dr;
  nc = c + dc;
  while (isInBounds(nr, nc) && board[nr][nc] === color) {
    line.push([nr, nc]);
    nr += dr;
    nc += dc;
  }
  return line;
}

/**
 * Check if placing (or already placed) `color` at `(r, c)` wins the game.
 * Returns { won: boolean, line: Array<[number, number]>, isOverline: boolean }
 */
export function checkWin(board, r, c, color, rule = 'standard') {
  if (!isInBounds(r, c) || board[r][c] !== color) {
    return { won: false, line: [], isOverline: false };
  }

  let hasOverline = false;
  for (const [dr, dc] of DIRECTIONS) {
    const line = getContiguousLine(board, r, c, dr, dc, color);
    if (line.length === 5) {
      return { won: true, line, isOverline: false };
    }
    if (line.length > 5) {
      if (rule === 'renju' && color === BLACK) {
        hasOverline = true;
      } else {
        return { won: true, line, isOverline: true };
      }
    }
  }
  return { won: false, line: [], isOverline: hasOverline };
}

/**
 * Returns the exact-5 winning empty points on direction `(dr, dc)` that connect with `(r, c)`.
 * Assumes board[r][c] === BLACK already.
 */
function getExactFivePointsOnAxis(board, r, c, dr, dc) {
  const points = [];
  const lineNow = getContiguousLine(board, r, c, dr, dc, BLACK);
  if (lineNow.length >= 5) return points;

  const checked = new Set();
  for (let delta = -4; delta <= 4; delta += 1) {
    if (delta === 0) continue;
    const er = r + dr * delta;
    const ec = c + dc * delta;
    if (!isInBounds(er, ec) || board[er][ec] !== EMPTY) continue;
    const key = er * BOARD_SIZE + ec;
    if (checked.has(key)) continue;
    checked.add(key);

    board[er][ec] = BLACK;
    const testLine = getContiguousLine(board, er, ec, dr, dc, BLACK);
    board[er][ec] = EMPTY;

    if (testLine.length === 5) {
      const includesOrigin = testLine.some(([lr, lc]) => lr === r && lc === c);
      if (includesOrigin) {
        points.push([er, ec]);
      }
    }
  }

  return points;
}

/**
 * Check if board[r][c] (already placed BLACK) creates a straight open four (活四)
 * on direction `(dr, dc)`.
 */
function isStraightOpenFourOnAxis(board, r, c, dr, dc) {
  const line = getContiguousLine(board, r, c, dr, dc, BLACK);
  if (line.length !== 4) return false;
  const winPoints = getExactFivePointsOnAxis(board, r, c, dr, dc);
  return winPoints.length === 2;
}

/**
 * Returns the number of fours (0, 1, or 2) created by board[r][c] === BLACK on axis `(dr, dc)`.
 * Note: A single straight open four (活四) counts as 1 four, NOT 2!
 */
function countFoursOnAxis(board, r, c, dr, dc) {
  const line = getContiguousLine(board, r, c, dr, dc, BLACK);
  if (line.length >= 5) return 0;
  const winPoints = getExactFivePointsOnAxis(board, r, c, dr, dc);
  if (winPoints.length === 0) return 0;
  if (line.length === 4) return 1; // straight open four or closed four
  return winPoints.length; // broken four(s) - can be 2 on one axis!
}

/**
 * Check if board[r][c] === BLACK creates an open three (活三) on axis `(dr, dc)`.
 * Official Renju definition: there exists a legal (non-forbidden) empty point `e`
 * on this axis such that playing BLACK at `e` forms a straight open four (活四)
 * including `(r, c)`.
 */
function isOpenThreeOnAxis(board, r, c, dr, dc, depth) {
  const line = getContiguousLine(board, r, c, dr, dc, BLACK);
  if (line.length >= 4) return false;

  // Quick reject: if playing at (r,c) already yields a four on this axis, it's a four, not an open three
  if (countFoursOnAxis(board, r, c, dr, dc) > 0) return false;

  for (let delta = -4; delta <= 4; delta += 1) {
    if (delta === 0) continue;
    const er = r + dr * delta;
    const ec = c + dc * delta;
    if (!isInBounds(er, ec) || board[er][ec] !== EMPTY) continue;

    board[er][ec] = BLACK;
    const makesOpenFour = isStraightOpenFourOnAxis(board, er, ec, dr, dc);
    let includesOrigin = false;
    if (makesOpenFour) {
      const fourLine = getContiguousLine(board, er, ec, dr, dc, BLACK);
      includesOrigin = fourLine.some(([lr, lc]) => lr === r && lc === c);
    }
    board[er][ec] = EMPTY;

    if (makesOpenFour && includesOrigin) {
      // Ensure follow-up point (er, ec) is itself legal (not forbidden for Black)
      if (depth >= 4 || !checkForbidden(board, er, ec, depth + 1)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Check if placing BLACK at empty cell `(r, c)` is a forbidden move under Renju rules.
 * Returns null if allowed, or one of: 'overline' | 'double_four' | 'double_three'.
 */
export function checkForbidden(board, r, c, depth = 0) {
  if (!isInBounds(r, c) || board[r][c] !== EMPTY) return null;

  board[r][c] = BLACK;
  let exactFive = false;
  let overline = false;

  for (const [dr, dc] of DIRECTIONS) {
    const line = getContiguousLine(board, r, c, dr, dc, BLACK);
    if (line.length === 5) exactFive = true;
    else if (line.length > 5) overline = true;
  }

  // Exact five wins immediately, even if another axis forms a forbidden shape
  if (exactFive) {
    board[r][c] = EMPTY;
    return null;
  }

  if (overline) {
    board[r][c] = EMPTY;
    return 'overline';
  }

  let fours = 0;
  for (const [dr, dc] of DIRECTIONS) {
    fours += countFoursOnAxis(board, r, c, dr, dc);
    if (fours >= 2) {
      board[r][c] = EMPTY;
      return 'double_four';
    }
  }

  let openThrees = 0;
  for (const [dr, dc] of DIRECTIONS) {
    if (isOpenThreeOnAxis(board, r, c, dr, dc, depth)) {
      openThrees += 1;
      if (openThrees >= 2) {
        board[r][c] = EMPTY;
        return 'double_three';
      }
    }
  }

  board[r][c] = EMPTY;
  return null;
}

export function getForbiddenReasonLabel(reason) {
  if (reason === 'overline') return '长连禁手（六子及以上）';
  if (reason === 'double_four') return '四四禁手';
  if (reason === 'double_three') return '三三禁手';
  return '禁手';
}

export function getAllForbiddenPoints(board, rule) {
  const result = [];
  if (rule !== 'renju') return result;
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (board[r][c] !== EMPTY) continue;
      const reason = checkForbidden(board, r, c);
      if (reason) result.push({ r, c, reason });
    }
  }
  return result;
}

// ============================================================
// Local AI Opponent (Pattern Scoring + Candidate Search)
// ============================================================

const SCORES = {
  FIVE: 10_000_000,
  LIVE_FOUR: 1_000_000,
  DEAD_FOUR: 90_000,
  LIVE_THREE: 55_000,
  DEAD_THREE: 4_500,
  LIVE_TWO: 2_200,
  DEAD_TWO: 250,
  ONE: 40,
};

function evaluateAxisAtPoint(board, r, c, dr, dc, color) {
  let count = 1;
  let openEnds = 0;

  let nr = r + dr;
  let nc = c + dc;
  let gapRight = false;
  let rightAfterGap = 0;
  while (isInBounds(nr, nc) && board[nr][nc] === color) {
    count += 1;
    nr += dr;
    nc += dc;
  }
  if (isInBounds(nr, nc) && board[nr][nc] === EMPTY) {
    openEnds += 1;
    const gr = nr + dr;
    const gc = nc + dc;
    if (isInBounds(gr, gc) && board[gr][gc] === color) {
      gapRight = true;
      let tr = gr;
      let tc = gc;
      while (isInBounds(tr, tc) && board[tr][tc] === color) {
        rightAfterGap += 1;
        tr += dr;
        tc += dc;
      }
    }
  }

  nr = r - dr;
  nc = c - dc;
  let gapLeft = false;
  let leftAfterGap = 0;
  while (isInBounds(nr, nc) && board[nr][nc] === color) {
    count += 1;
    nr -= dr;
    nc -= dc;
  }
  if (isInBounds(nr, nc) && board[nr][nc] === EMPTY) {
    openEnds += 1;
    const gr = nr - dr;
    const gc = nc - dc;
    if (isInBounds(gr, gc) && board[gr][gc] === color) {
      gapLeft = true;
      let tr = gr;
      let tc = gc;
      while (isInBounds(tr, tc) && board[tr][tc] === color) {
        leftAfterGap += 1;
        tr -= dr;
        tc -= dc;
      }
    }
  }

  let score = 0;
  if (count >= 5) return SCORES.FIVE;
  if (count === 4) {
    if (openEnds === 2) score += SCORES.LIVE_FOUR;
    else if (openEnds === 1) score += SCORES.DEAD_FOUR;
  } else if (count === 3) {
    if (openEnds === 2) score += SCORES.LIVE_THREE;
    else if (openEnds === 1) score += SCORES.DEAD_THREE;
  } else if (count === 2) {
    if (openEnds === 2) score += SCORES.LIVE_TWO;
    else if (openEnds === 1) score += SCORES.DEAD_TWO;
  } else if (count === 1 && openEnds === 2) {
    score += SCORES.ONE;
  }

  // Reward broken-four and broken-three threats
  const maxGapChain = Math.max(
    gapRight ? count + rightAfterGap : 0,
    gapLeft ? count + leftAfterGap : 0
  );
  if (maxGapChain >= 4) score += SCORES.DEAD_FOUR * 0.88;
  else if (maxGapChain === 3 && openEnds === 2) score += SCORES.LIVE_THREE * 0.72;

  return score;
}

function evaluateMovePoint(board, r, c, color, rule) {
  if (rule === 'renju' && color === BLACK && checkForbidden(board, r, c)) {
    return -1;
  }
  board[r][c] = color;
  let total = 0;
  let liveThrees = 0;
  let fours = 0;

  for (const [dr, dc] of DIRECTIONS) {
    const s = evaluateAxisAtPoint(board, r, c, dr, dc, color);
    total += s;
    if (s >= SCORES.DEAD_FOUR * 0.8 && s < SCORES.FIVE) fours += 1;
    else if (s >= SCORES.LIVE_THREE * 0.65) liveThrees += 1;
  }

  board[r][c] = EMPTY;

  // Combination bonuses (double-four / four-three / double-three)
  if (fours >= 2) total += SCORES.LIVE_FOUR * 0.9;
  else if (fours >= 1 && liveThrees >= 1) total += SCORES.LIVE_FOUR * 0.82;
  else if (liveThrees >= 2) total += SCORES.LIVE_THREE * 2.2;

  // Subtle center preference
  const centerDist = Math.abs(r - 7) + Math.abs(c - 7);
  total += (14 - centerDist) * 1.5;

  return total;
}

function getCandidateMoves(board, radius = 2) {
  let hasStone = false;
  const seen = new Set();
  const candidates = [];

  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (board[r][c] === EMPTY) continue;
      hasStone = true;
      for (let dr = -radius; dr <= radius; dr += 1) {
        for (let dc = -radius; dc <= radius; dc += 1) {
          const nr = r + dr;
          const nc = c + dc;
          if (!isInBounds(nr, nc) || board[nr][nc] !== EMPTY) continue;
          const key = nr * BOARD_SIZE + nc;
          if (seen.has(key)) continue;
          seen.add(key);
          candidates.push([nr, nc]);
        }
      }
    }
  }

  if (!hasStone) return [[7, 7]];
  return candidates;
}

/**
 * Compute AI move for local practice mode.
 * difficulty: 'easy' | 'medium' | 'hard'
 */
export function computeAiMove(board, aiColor, rule = 'standard', difficulty = 'medium') {
  const work = cloneBoard(board);
  const humanColor = oppositeColor(aiColor);
  const candidates = getCandidateMoves(work, 2);

  if (candidates.length === 1 && candidates[0][0] === 7 && candidates[0][1] === 7) {
    return { r: 7, c: 7 };
  }

  const scored = [];
  for (const [r, c] of candidates) {
    const offScore = evaluateMovePoint(work, r, c, aiColor, rule);
    if (offScore < 0) continue; // illegal forbidden move for Black
    const defScore = evaluateMovePoint(work, r, c, humanColor, rule);
    const safeDef = defScore < 0 ? 0 : defScore;

    // Immediate win check
    if (offScore >= SCORES.FIVE) {
      return { r, c };
    }

    const attackWeight = difficulty === 'hard' ? 1.12 : 1.05;
    const defenseWeight = difficulty === 'easy' ? 0.85 : 1.0;
    scored.push({
      r,
      c,
      offScore,
      defScore: safeDef,
      combined: offScore * attackWeight + safeDef * defenseWeight,
    });
  }

  if (scored.length === 0) {
    // Fallback any legal empty point
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        if (work[r][c] === EMPTY && !(rule === 'renju' && aiColor === BLACK && checkForbidden(work, r, c))) {
          return { r, c };
        }
      }
    }
    return null;
  }

  scored.sort((a, b) => b.combined - a.combined);

  // Must block opponent immediate 5
  const urgentBlock = scored.find((m) => m.defScore >= SCORES.FIVE);
  if (urgentBlock) return { r: urgentBlock.r, c: urgentBlock.c };

  if (difficulty === 'easy') {
    const topK = scored.slice(0, Math.min(4, scored.length));
    // Pick with slight variety among top candidates
    const pickIdx = Math.random() < 0.55 ? 0 : Math.floor(Math.random() * topK.length);
    return { r: topK[pickIdx].r, c: topK[pickIdx].c };
  }

  if (difficulty === 'medium') {
    return { r: scored[0].r, c: scored[0].c };
  }

  // Hard: 2-ply tactical lookahead across top 8 candidates
  const topCandidates = scored.slice(0, Math.min(8, scored.length));
  let bestMove = topCandidates[0];
  let bestValue = -Infinity;

  for (const cand of topCandidates) {
    work[cand.r][cand.c] = aiColor;
    // Check opponent's strongest reply
    const oppCands = getCandidateMoves(work, 1);
    let maxOppThreat = -Infinity;
    let oppCanWinImmediately = false;

    for (const [or, oc] of oppCands) {
      const oppOff = evaluateMovePoint(work, or, oc, humanColor, rule);
      if (oppOff >= SCORES.FIVE) {
        oppCanWinImmediately = true;
        maxOppThreat = SCORES.FIVE;
        break;
      }
      if (oppOff > maxOppThreat) maxOppThreat = oppOff;
    }

    work[cand.r][cand.c] = EMPTY;

    const value = oppCanWinImmediately
      ? -SCORES.FIVE + cand.combined * 0.01
      : cand.offScore * 1.15 + cand.defScore * 0.85 - Math.max(0, maxOppThreat) * 0.72;

    if (value > bestValue) {
      bestValue = value;
      bestMove = cand;
    }
  }

  return { r: bestMove.r, c: bestMove.c };
}
