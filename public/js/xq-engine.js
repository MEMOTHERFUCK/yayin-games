/**
 * 中国象棋引擎 · xq-engine.js（雅弈游艺厅 · 中国象棋独立模块）
 *
 * 纯函数、零依赖、前后端同构：
 * - 棋盘 9 列 × 10 行，board[r][c]，r=0 为黑方底线（棋盘上方），r=9 为红方底线（棋盘下方）
 * - 棋子编码：两位字符串，首位 'r'/'b'（红/黑），第二位 K/A/B/N/R/C/P
 *   K=帅/将 A=仕/士 B=相/象 N=马 R=车 C=炮 P=兵/卒
 * - 走法生成、将军判定（含白脸将）、将死/困毙、长将判负、三次重复判和、六十回合无吃子判和
 * - 中文纵线记谱（炮二平五 / 马二进三 / 前车退一）
 * - α-β 搜索 AI（三档难度），供服务端补位机器人与本地人机共用
 */

export const COLS = 9;
export const ROWS = 10;
export const RED = 'red';
export const BLACK = 'black';

export const PERPETUAL_CHECK_LIMIT = 5; // 一方连续 5 步将军 → 长将判负
export const NATURAL_DRAW_HALFMOVES = 120; // 60 回合无吃子 → 自然限着判和
export const THREEFOLD_REPETITION = 3; // 同一局面（含行棋方）出现 3 次 → 判和

const DIRS4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
// [dr, dc, legDr, legDc] —— leg 为马腿相对位置
const KNIGHT_MOVES = [
  [-2, -1, -1, 0],
  [-2, 1, -1, 0],
  [2, -1, 1, 0],
  [2, 1, 1, 0],
  [-1, -2, 0, -1],
  [-1, 2, 0, 1],
  [1, -2, 0, -1],
  [1, 2, 0, 1],
];

const RED_CHARS = { K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵' };
const BLACK_CHARS = { K: '将', A: '士', B: '象', N: '马', R: '车', C: '炮', P: '卒' };
const CN_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

export function oppositeColor(color) {
  return color === RED ? BLACK : RED;
}

export function pieceColor(piece) {
  if (!piece) return null;
  return piece[0] === 'r' ? RED : BLACK;
}

export function pieceType(piece) {
  return piece ? piece[1] : null;
}

export function pieceChar(piece) {
  if (!piece) return '';
  return (piece[0] === 'r' ? RED_CHARS : BLACK_CHARS)[piece[1]] || '';
}

export function inBoard(r, c) {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS;
}

export function inPalace(r, c, color) {
  if (c < 3 || c > 5) return false;
  return color === RED ? r >= 7 && r <= 9 : r >= 0 && r <= 2;
}

function inOwnHalf(r, color) {
  return color === RED ? r >= 5 : r <= 4;
}

export function crossedRiver(r, color) {
  return color === RED ? r <= 4 : r >= 5;
}

export function createBoard() {
  const board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  const back = ['R', 'N', 'B', 'A', 'K', 'A', 'B', 'N', 'R'];
  for (let c = 0; c < COLS; c += 1) {
    board[0][c] = `b${back[c]}`;
    board[9][c] = `r${back[c]}`;
  }
  board[2][1] = 'bC';
  board[2][7] = 'bC';
  board[7][1] = 'rC';
  board[7][7] = 'rC';
  for (let c = 0; c < COLS; c += 2) {
    board[3][c] = 'bP';
    board[6][c] = 'rP';
  }
  return board;
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function findKing(board, color) {
  const target = (color === RED ? 'r' : 'b') + 'K';
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (board[r][c] === target) return { r, c };
    }
  }
  return null;
}

export function makeMove(board, from, to) {
  const captured = board[to.r][to.c];
  board[to.r][to.c] = board[from.r][from.c];
  board[from.r][from.c] = null;
  return captured;
}

export function unmakeMove(board, from, to, captured) {
  board[from.r][from.c] = board[to.r][to.c];
  board[to.r][to.c] = captured || null;
}

/** 某格棋子的伪合法落点（未做送将过滤） */
export function pieceTargets(board, r, c) {
  const piece = board[r][c];
  if (!piece) return [];
  const color = pieceColor(piece);
  const type = piece[1];
  const targets = [];
  const push = (tr, tc) => {
    if (!inBoard(tr, tc)) return;
    const t = board[tr][tc];
    if (t && pieceColor(t) === color) return;
    targets.push({ r: tr, c: tc });
  };

  switch (type) {
    case 'K': {
      for (const [dr, dc] of DIRS4) {
        const tr = r + dr;
        const tc = c + dc;
        if (inPalace(tr, tc, color)) push(tr, tc);
      }
      break;
    }
    case 'A': {
      for (const [dr, dc] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const tr = r + dr;
        const tc = c + dc;
        if (inPalace(tr, tc, color)) push(tr, tc);
      }
      break;
    }
    case 'B': {
      for (const [dr, dc] of [
        [2, 2],
        [2, -2],
        [-2, 2],
        [-2, -2],
      ]) {
        const tr = r + dr;
        const tc = c + dc;
        if (!inBoard(tr, tc) || !inOwnHalf(tr, color)) continue;
        if (board[r + dr / 2][c + dc / 2]) continue; // 塞象眼
        push(tr, tc);
      }
      break;
    }
    case 'N': {
      for (const [dr, dc, lr, lc] of KNIGHT_MOVES) {
        const tr = r + dr;
        const tc = c + dc;
        if (!inBoard(tr, tc)) continue;
        if (board[r + lr][c + lc]) continue; // 蹩马腿
        push(tr, tc);
      }
      break;
    }
    case 'R': {
      for (const [dr, dc] of DIRS4) {
        let tr = r + dr;
        let tc = c + dc;
        while (inBoard(tr, tc)) {
          const t = board[tr][tc];
          if (!t) {
            targets.push({ r: tr, c: tc });
          } else {
            if (pieceColor(t) !== color) targets.push({ r: tr, c: tc });
            break;
          }
          tr += dr;
          tc += dc;
        }
      }
      break;
    }
    case 'C': {
      for (const [dr, dc] of DIRS4) {
        let tr = r + dr;
        let tc = c + dc;
        let screened = false;
        while (inBoard(tr, tc)) {
          const t = board[tr][tc];
          if (!screened) {
            if (!t) targets.push({ r: tr, c: tc });
            else screened = true;
          } else if (t) {
            if (pieceColor(t) !== color) targets.push({ r: tr, c: tc });
            break;
          }
          tr += dr;
          tc += dc;
        }
      }
      break;
    }
    case 'P': {
      const fwd = color === RED ? -1 : 1;
      push(r + fwd, c);
      if (crossedRiver(r, color)) {
        push(r, c - 1);
        push(r, c + 1);
      }
      break;
    }
    default:
      break;
  }
  return targets;
}

/** (r,c) 是否被 by 方攻击（含将帅照面），用于将军判定 */
function isSquareAttackedBy(board, r, c, by) {
  const enemy = by === RED ? 'r' : 'b';

  for (const [dr, dc] of DIRS4) {
    let tr = r + dr;
    let tc = c + dc;
    while (inBoard(tr, tc) && !board[tr][tc]) {
      tr += dr;
      tc += dc;
    }
    if (!inBoard(tr, tc)) continue;
    const first = board[tr][tc];
    if (first[0] === enemy && (first[1] === 'R' || first[1] === 'K')) return true;
    tr += dr;
    tc += dc;
    while (inBoard(tr, tc) && !board[tr][tc]) {
      tr += dr;
      tc += dc;
    }
    if (inBoard(tr, tc)) {
      const second = board[tr][tc];
      if (second[0] === enemy && second[1] === 'C') return true;
    }
  }

  for (const [dr, dc] of [
    [2, 1],
    [2, -1],
    [-2, 1],
    [-2, -1],
    [1, 2],
    [1, -2],
    [-1, 2],
    [-1, -2],
  ]) {
    const hr = r + dr;
    const hc = c + dc;
    if (!inBoard(hr, hc)) continue;
    const p = board[hr][hc];
    if (!p || p[0] !== enemy || p[1] !== 'N') continue;
    const lr = Math.abs(dr) === 2 ? hr - dr / 2 : hr;
    const lc = Math.abs(dr) === 2 ? hc : hc - dc / 2;
    if (!board[lr][lc]) return true;
  }

  const pd = by === RED ? 1 : -1; // 红兵向上吃，攻击者位于目标下方一格
  const pr = r + pd;
  if (inBoard(pr, c)) {
    const p = board[pr][c];
    if (p && p[0] === enemy && p[1] === 'P') return true;
  }
  for (const dc of [-1, 1]) {
    const pc = c + dc;
    if (!inBoard(r, pc)) continue;
    const p = board[r][pc];
    if (p && p[0] === enemy && p[1] === 'P' && crossedRiver(r, by)) return true;
  }
  return false;
}

export function isInCheck(board, color) {
  const k = findKing(board, color);
  if (!k) return false;
  return isSquareAttackedBy(board, k.r, k.c, oppositeColor(color));
}

export function generateLegalMoves(board, color) {
  const moves = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const p = board[r][c];
      if (!p || pieceColor(p) !== color) continue;
      for (const t of pieceTargets(board, r, c)) {
        const captured = board[t.r][t.c];
        board[t.r][t.c] = p;
        board[r][c] = null;
        const bad = isInCheck(board, color);
        board[r][c] = p;
        board[t.r][t.c] = captured;
        if (!bad) moves.push({ from: { r, c }, to: { r: t.r, c: t.c }, capture: captured || null });
      }
    }
  }
  return moves;
}

export function hasAnyLegalMove(board, color) {
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const p = board[r][c];
      if (!p || pieceColor(p) !== color) continue;
      for (const t of pieceTargets(board, r, c)) {
        const captured = board[t.r][t.c];
        board[t.r][t.c] = p;
        board[r][c] = null;
        const bad = isInCheck(board, color);
        board[r][c] = p;
        board[t.r][t.c] = captured;
        if (!bad) return true;
      }
    }
  }
  return false;
}

export function isLegalMove(board, color, from, to) {
  if (!inBoard(from.r, from.c) || !inBoard(to.r, to.c)) return false;
  const piece = board[from.r][from.c];
  if (!piece || pieceColor(piece) !== color) return false;
  const ok = pieceTargets(board, from.r, from.c).some((t) => t.r === to.r && t.c === to.c);
  if (!ok) return false;
  const captured = board[to.r][to.c];
  board[to.r][to.c] = piece;
  board[from.r][from.c] = null;
  const bad = isInCheck(board, color);
  board[from.r][from.c] = piece;
  board[to.r][to.c] = captured;
  return !bad;
}

/** UI 用：选中棋子的合法落点（排除吃王伪目标） */
export function getLegalTargets(board, color, from) {
  const piece = board[from.r]?.[from.c];
  if (!piece || pieceColor(piece) !== color) return [];
  const out = [];
  for (const t of pieceTargets(board, from.r, from.c)) {
    if (board[t.r][t.c] && board[t.r][t.c][1] === 'K') continue;
    if (isLegalMove(board, color, from, t)) out.push(t);
  }
  return out;
}

/* ---------------- 中文纵线记谱 ---------------- */

function fileIndex(color, c) {
  return color === RED ? COLS - c : c + 1; // 1..9
}

export function moveToChineseNotation(board, from, to, color) {
  const piece = board[from.r][from.c];
  const type = piece[1];
  const ch = pieceChar(piece);

  let prefix = '';
  const sameFileRows = [];
  for (let r = 0; r < ROWS; r += 1) {
    if (r !== from.r && board[r][from.c] === piece) sameFileRows.push(r);
  }
  if (sameFileRows.length > 0 && type !== 'A' && type !== 'B') {
    const rows = [...sameFileRows, from.r].sort((a, b) => a - b);
    const ordered = color === RED ? rows : rows.slice().reverse(); // 越靠前（贴近敌阵）越"前"
    const idx = ordered.indexOf(from.r);
    const n = ordered.length;
    if (n === 2) prefix = idx === 0 ? '前' : '后';
    else prefix = idx === 0 ? '前' : idx === n - 1 ? '后' : '中';
  }

  const toF = fileIndex(color, to.c);
  const forward = color === RED ? to.r < from.r : to.r > from.r;
  let action;
  if (to.r === from.r) {
    action = '平' + CN_NUMS[toF - 1];
  } else {
    const verb = forward ? '进' : '退';
    if (from.c === to.c && (type === 'R' || type === 'C' || type === 'K' || type === 'P')) {
      action = verb + CN_NUMS[Math.abs(to.r - from.r) - 1];
    } else {
      action = verb + CN_NUMS[toF - 1];
    }
  }
  // 标准纵线记谱：有前/后缀时省略来源纵线（前车平九），否则完整（炮二平五）
  return prefix ? `${prefix}${ch}${action}` : `${ch}${CN_NUMS[fileIndex(color, from.c) - 1]}${action}`;
}

/* ---------------- 对局状态机（服务端与本地模式共用） ---------------- */

export function xqPositionKey(board, turn) {
  let key = turn === RED ? 'r|' : 'b|';
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      key += board[r][c] ? board[r][c] : '.';
    }
  }
  return key;
}

export function createXqGame() {
  const board = createBoard();
  const state = {
    board,
    turn: RED, // 红先
    moveList: [], // { from, to, capture, piece, color, notation, step, givesCheck }
    positionCounts: new Map([[xqPositionKey(board, RED), 1]]),
    checkStreak: { red: 0, black: 0 },
    halfmoveClock: 0,
    status: 'playing', // 'playing' | 'finished'
    winner: null, // RED | BLACK | 'draw'
    reason: null, // checkmate | stalemate | perpetual_check | repetition | natural | resign | timeout | opponent_left | draw_agree
    inCheck: false,
    lastMove: null,
  };
  return state;
}

/**
 * 在状态机上走一步。返回
 * { ok, error?, capture?, notation?, givesCheck?, finished?, winner?, reason? }
 */
export function xqMakeMove(state, from, to) {
  if (state.status !== 'playing') return { ok: false, error: 'FINISHED' };
  const board = state.board;
  const piece = board[from.r]?.[from.c];
  if (!piece) return { ok: false, error: 'NO_PIECE' };
  const color = pieceColor(piece);
  if (color !== state.turn) return { ok: false, error: 'NOT_YOUR_TURN' };
  if (!isLegalMove(board, color, from, to)) return { ok: false, error: 'ILLEGAL_MOVE' };

  const notation = moveToChineseNotation(board, from, to, color);
  const captured = makeMove(board, from, to);
  const opponent = oppositeColor(color);
  const givesCheck = isInCheck(board, opponent);

  state.moveList.push({
    from: { r: from.r, c: from.c },
    to: { r: to.r, c: to.c },
    capture: captured || null,
    piece,
    color,
    notation,
    step: state.moveList.length + 1,
    givesCheck,
  });
  state.halfmoveClock = captured ? 0 : state.halfmoveClock + 1;
  state.checkStreak[color] = givesCheck ? state.checkStreak[color] + 1 : 0;
  state.turn = opponent;
  state.lastMove = { from: { r: from.r, c: from.c }, to: { r: to.r, c: to.c } };

  let finished = false;
  let winner = null;
  let reason = null;
  const opponentHasMoves = hasAnyLegalMove(board, opponent);

  if (!opponentHasMoves) {
    finished = true;
    winner = color;
    reason = givesCheck ? 'checkmate' : 'stalemate';
  } else if (state.checkStreak[color] >= PERPETUAL_CHECK_LIMIT) {
    finished = true;
    winner = opponent;
    reason = 'perpetual_check';
  } else {
    const key = xqPositionKey(board, opponent);
    const count = (state.positionCounts.get(key) || 0) + 1;
    state.positionCounts.set(key, count);
    if (count >= THREEFOLD_REPETITION) {
      finished = true;
      winner = 'draw';
      reason = 'repetition';
    } else if (state.halfmoveClock >= NATURAL_DRAW_HALFMOVES) {
      finished = true;
      winner = 'draw';
      reason = 'natural';
    }
  }

  if (finished) {
    state.status = 'finished';
    state.winner = winner;
    state.reason = reason;
    state.inCheck = false;
  } else {
    state.inCheck = givesCheck;
  }

  return {
    ok: true,
    capture: captured || null,
    notation,
    givesCheck,
    finished,
    winner,
    reason,
  };
}

/** 外部终局（认负/超时/离开/协议和棋）时手动落状态 */
export function xqFinishExternal(state, winner, reason) {
  state.status = 'finished';
  state.winner = winner;
  state.reason = reason;
  state.inCheck = false;
}

/** 悔棋后按 moveList 重放，重建重复局面计数 / 连将计数 / 自然限着 / 行棋方 */
export function xqRebuildDerived(state) {
  const scratch = createBoard();
  state.halfmoveClock = 0;
  state.checkStreak = { red: 0, black: 0 };
  state.positionCounts = new Map([[xqPositionKey(scratch, RED), 1]]);
  for (const m of state.moveList) {
    makeMove(scratch, m.from, m.to);
    state.halfmoveClock = m.capture ? 0 : state.halfmoveClock + 1;
    state.checkStreak[m.color] = m.givesCheck ? state.checkStreak[m.color] + 1 : 0;
    const key = xqPositionKey(scratch, oppositeColor(m.color));
    state.positionCounts.set(key, (state.positionCounts.get(key) || 0) + 1);
  }
  const last = state.moveList[state.moveList.length - 1] || null;
  state.turn = state.moveList.length % 2 === 0 ? RED : BLACK;
  state.status = 'playing';
  state.winner = null;
  state.reason = null;
  state.inCheck = last ? Boolean(last.givesCheck) : false;
  state.lastMove = last ? { from: { ...last.from }, to: { ...last.to } } : null;
}

/* ---------------- AI（α-β + 静态延伸，三档难度） ---------------- */

const PIECE_VALUE = { K: 100000, R: 900, C: 450, N: 400, A: 200, B: 200, P: 100 };
const INF = 1e9;
const MATE = 1e6;
const ABORT = Symbol('xq-search-abort');

const DIFFICULTY = {
  easy: { depth: 2, timeMs: 350, noise: 90, quiesce: 0 },
  medium: { depth: 3, timeMs: 900, noise: 0, quiesce: 4 },
  hard: { depth: 5, timeMs: 1900, noise: 0, quiesce: 6 },
};

function pawnBonus(r, c, color) {
  const adv = color === RED ? 6 - r : r - 3;
  if (adv <= 0) return 0;
  if (adv === 1) return 16;
  let bonus = 30 + (adv - 2) * 14;
  if (Math.abs(c - 4) <= 1) bonus += 12;
  return bonus;
}

function positionBonus(type, r, c, color) {
  switch (type) {
    case 'P':
      return pawnBonus(r, c, color);
    case 'N':
      return Math.max(0, 3 - Math.abs(c - 4)) * 5;
    case 'C':
      return Math.max(0, 3 - Math.abs(c - 4)) * 6;
    case 'R':
      return crossedRiver(r, color) ? 12 : 0;
    default:
      return 0;
  }
}

/** 红方视角局面分 */
function evaluateRed(board) {
  let score = 0;
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const p = board[r][c];
      if (!p) continue;
      const type = p[1];
      let v = PIECE_VALUE[type] + positionBonus(type, r, c, p[0] === 'r' ? RED : BLACK);
      // 将门微弱加分：对方底线纵深
      if (type === 'R' || type === 'C' || type === 'N') {
        const inEnemyPalaceZone = p[0] === 'r' ? r <= 3 : r >= 6;
        if (inEnemyPalaceZone) v += 8;
      }
      score += p[0] === 'r' ? v : -v;
    }
  }
  return score;
}

function generatePseudoMoves(board, color, capturesOnly = false) {
  const moves = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const p = board[r][c];
      if (!p || pieceColor(p) !== color) continue;
      for (const t of pieceTargets(board, r, c)) {
        const captured = board[t.r][t.c];
        if (capturesOnly && !captured) continue;
        moves.push({ from: { r, c }, to: { r: t.r, c: t.c }, capture: captured || null });
      }
    }
  }
  return moves;
}

function orderMoves(moves) {
  // MVV 排序：优先尝试吃大子的走法
  moves.sort((a, b) => {
    const va = a.capture ? PIECE_VALUE[a.capture[1]] : 0;
    const vb = b.capture ? PIECE_VALUE[b.capture[1]] : 0;
    return vb - va;
  });
}

let searchDeadline = 0;

function quiesce(board, color, alpha, beta, qd, ply) {
  if (Date.now() > searchDeadline) throw ABORT;
  const standPat = (color === RED ? 1 : -1) * evaluateRed(board);
  if (qd <= 0) return standPat;
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  const moves = generatePseudoMoves(board, color, true);
  orderMoves(moves);
  for (const m of moves) {
    const captured = makeMove(board, m.from, m.to);
    if (captured && captured[1] === 'K') {
      unmakeMove(board, m.from, m.to, captured);
      return MATE - ply; // 吃王兜底：仅在非法测试局面出现
    }
    if (isInCheck(board, color)) {
      unmakeMove(board, m.from, m.to, captured);
      continue;
    }
    const score = -quiesce(board, oppositeColor(color), -beta, -alpha, qd - 1, ply + 1);
    unmakeMove(board, m.from, m.to, captured);
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(board, color, depth, alpha, beta, ply, quiesceDepth) {
  if (Date.now() > searchDeadline) throw ABORT;
  if (depth <= 0) return quiesce(board, color, alpha, beta, quiesceDepth, ply);
  const moves = generatePseudoMoves(board, color);
  orderMoves(moves);
  let legal = 0;
  let best = -INF;
  for (const m of moves) {
    const captured = makeMove(board, m.from, m.to);
    if (isInCheck(board, color)) {
      unmakeMove(board, m.from, m.to, captured);
      continue;
    }
    legal += 1;
    let score;
    if (captured && captured[1] === 'K') {
      score = MATE - ply; // 吃王兜底：仅在非法测试局面出现
    } else {
      score = -negamax(board, oppositeColor(color), depth - 1, -beta, -alpha, ply + 1, quiesceDepth);
    }
    unmakeMove(board, m.from, m.to, captured);
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  if (legal === 0) return -MATE + ply; // 将死或困毙，越早被将死分越低
  return best;
}

/**
 * 找最佳走法。
 * @param board 棋盘
 * @param color 行棋方
 * @param difficulty 'easy' | 'medium' | 'hard'
 * @returns {from,to} 或 null（无合法走法）
 */
export function findBestMove(board, color, difficulty = 'medium') {
  const cfg = DIFFICULTY[difficulty] || DIFFICULTY.medium;
  const rootMoves = generateLegalMoves(board, color);
  if (rootMoves.length === 0) return null;
  if (rootMoves.length === 1) return rootMoves[0];

  searchDeadline = Date.now() + cfg.timeMs;
  let bestMove = rootMoves[0];

  const scored = rootMoves.map((m) => ({ m, order: m.capture ? PIECE_VALUE[m.capture[1]] : 0 }));
  scored.sort((a, b) => b.order - a.order);

  try {
    for (let depth = 1; depth <= cfg.depth; depth += 1) {
      let alpha = -INF;
      let localBest = null;
      // 上一轮最优者提前
      const ordered = [bestMove, ...scored.map((s) => s.m).filter((m) => m !== bestMove)];
      for (const m of ordered) {
        const captured = makeMove(board, m.from, m.to);
        let score = -negamax(board, oppositeColor(color), depth - 1, -INF, -alpha, 1, cfg.quiesce);
        unmakeMove(board, m.from, m.to, captured);
        if (cfg.noise > 0) score += (Math.random() * 2 - 1) * cfg.noise;
        if (!localBest || score > localBest.score) localBest = { move: m, score };
        if (score > alpha) alpha = score;
      }
      if (localBest) bestMove = localBest.move;
      if (localBest && Math.abs(localBest.score) > MATE - 1000) break;
    }
  } catch (err) {
    if (err !== ABORT) throw err;
    // 超时：保留上一完整深度的结果
  }
  return bestMove;
}

export function findBestMoveForState(state, difficulty = 'medium') {
  if (state.status !== 'playing') return null;
  return findBestMove(state.board, state.turn, difficulty);
}
