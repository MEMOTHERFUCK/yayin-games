import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLS,
  ROWS,
  RED,
  BLACK,
  createBoard,
  pieceTargets,
  generateLegalMoves,
  hasAnyLegalMove,
  isInCheck,
  isLegalMove,
  getLegalTargets,
  findKing,
  pieceChar,
  moveToChineseNotation,
  createXqGame,
  xqMakeMove,
  xqPositionKey,
  xqRebuildDerived,
  makeMove,
  unmakeMove,
  findBestMove,
  PERPETUAL_CHECK_LIMIT,
  THREEFOLD_REPETITION,
} from '../public/js/xq-engine.js';

function countPieces(board) {
  let n = 0;
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) if (board[r][c]) n += 1;
  }
  return n;
}

function emptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

function hasTarget(targets, r, c) {
  return targets.some((t) => t.r === r && t.c === c);
}

test('initial board has 32 pieces on correct points', () => {
  const b = createBoard();
  assert.equal(countPieces(b), 32);
  assert.equal(b[0][4], 'bK');
  assert.equal(b[9][4], 'rK');
  assert.equal(b[2][1], 'bC');
  assert.equal(b[7][7], 'rC');
  assert.equal(b[3][4], 'bP');
  assert.equal(b[6][4], 'rP');
});
test('findKing locates both kings', () => {
  const b = createBoard();
  assert.deepEqual(findKing(b, RED), { r: 9, c: 4 });
  assert.deepEqual(findKing(b, BLACK), { r: 0, c: 4 });
});

test('pieceChar maps display characters', () => {
  assert.equal(pieceChar('rK'), '帅');
  assert.equal(pieceChar('bK'), '将');
  assert.equal(pieceChar('rP'), '兵');
  assert.equal(pieceChar('bP'), '卒');
  assert.equal(pieceChar('rB'), '相');
  assert.equal(pieceChar('bB'), '象');
});

test('cannon targets: slides over empties, needs exactly one screen to capture', () => {
  const b = createBoard();
  const t = pieceTargets(b, 7, 1);
  // 上 4 步滑行 + 隔黑炮(2,1)打黑马(0,1)；下 1；左 1；右 5
  assert.equal(t.length, 12);
  assert.ok(hasTarget(t, 0, 1), 'should capture beyond screen');
  assert.ok(!hasTarget(t, 2, 1), 'screen square itself is not a target');
  assert.ok(hasTarget(t, 8, 1));
  assert.ok(hasTarget(t, 7, 0));
  assert.ok(hasTarget(t, 7, 6));
  assert.ok(!hasTarget(t, 7, 7), 'own cannon blocks');
});

test('cannon without screen cannot capture the first piece', () => {
  const b = emptyBoard();
  b[7][4] = 'rC';
  b[5][4] = 'bP';
  b[0][4] = 'bK';
  let t = pieceTargets(b, 7, 4);
  assert.ok(hasTarget(t, 6, 4));
  assert.ok(!hasTarget(t, 5, 4), 'screen piece not capturable');
  assert.ok(hasTarget(t, 0, 4), 'second piece beyond screen is capturable');

  delete b[5][4];
  b[5][4] = null;
  t = pieceTargets(b, 7, 4);
  assert.ok(hasTarget(t, 4, 4), 'slides onto empty squares');
  assert.ok(!hasTarget(t, 0, 4), 'no screen → no capture');
});

test('cannon with two pieces beyond screen captures only the second', () => {
  const b = emptyBoard();
  b[7][4] = 'rC';
  b[5][4] = 'bP';
  b[2][4] = 'bP';
  b[0][4] = 'bK';
  const t = pieceTargets(b, 7, 4);
  assert.ok(hasTarget(t, 2, 4));
  assert.ok(!hasTarget(t, 0, 4));
});

test('horse respects 蹩马腿', () => {
  const b = createBoard();
  // 初始边马横跳被自家相蹩腿（(9,2) 是相），只能竖跳
  let t = pieceTargets(b, 9, 1);
  assert.deepEqual(
    t.map((x) => [x.r, x.c]).sort((p, q) => p[0] - q[0] || p[1] - q[1]),
    [[7, 0], [7, 2]]
  );

  const b2 = emptyBoard();
  b2[5][4] = 'rN';
  b2[5][3] = 'rP'; // 蹩住左侧横跳 (4,2)/(6,2)
  b2[4][4] = 'rP'; // 蹩住上方竖跳 (3,3)/(3,5)
  const t2 = pieceTargets(b2, 5, 4);
  const keys = t2.map((x) => `${x.r},${x.c}`).sort();
  assert.deepEqual(keys, ['4,6', '6,6', '7,3', '7,5']);
});

test('elephant respects 塞象眼 and cannot cross river', () => {
  const b = createBoard();
  let t = pieceTargets(b, 9, 2);
  assert.equal(t.length, 2);
  assert.ok(hasTarget(t, 7, 0) && hasTarget(t, 7, 4));

  b[8][3] = 'rP';
  t = pieceTargets(b, 9, 2);
  assert.deepEqual(t, [{ r: 7, c: 0 }]);

  const b2 = emptyBoard();
  b2[5][4] = 'rB';
  t = pieceTargets(b2, 5, 4);
  assert.deepEqual(t.map((x) => [x.r, x.c]).sort(), [[7, 2], [7, 6]]);
});

test('advisor and king confined to palace', () => {
  const b = emptyBoard();
  b[9][3] = 'rA';
  assert.deepEqual(pieceTargets(b, 9, 3), [{ r: 8, c: 4 }]);
  b[9][3] = null;
  b[8][4] = 'rA';
  assert.equal(pieceTargets(b, 8, 4).length, 4);

  b[8][4] = null;
  b[9][4] = 'rK';
  const kingT = pieceTargets(b, 9, 4).map((x) => [x.r, x.c]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  assert.deepEqual(kingT, [[8, 4], [9, 3], [9, 5]]);
  b[9][4] = null;
  b[0][4] = 'bK';
  const bkT = pieceTargets(b, 0, 4).map((x) => [x.r, x.c]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  assert.deepEqual(bkT, [[0, 3], [0, 5], [1, 4]]);
});

test('pawn moves forward, sideways only after crossing river', () => {
  const b = emptyBoard();
  b[6][4] = 'rP';
  let t = pieceTargets(b, 6, 4);
  assert.deepEqual(t, [{ r: 5, c: 4 }]);

  b[6][4] = null;
  b[4][4] = 'rP';
  t = pieceTargets(b, 4, 4);
  assert.equal(t.length, 3);
  assert.ok(hasTarget(t, 3, 4) && hasTarget(t, 4, 3) && hasTarget(t, 4, 5));

  b[4][4] = null;
  b[3][4] = 'bP';
  t = pieceTargets(b, 3, 4);
  assert.deepEqual(t, [{ r: 4, c: 4 }]);

  b[3][4] = null;
  b[5][4] = 'bP';
  t = pieceTargets(b, 5, 4);
  assert.equal(t.length, 3);
});

test('kings facing (白脸将) is treated as check and illegal', () => {
  const b = emptyBoard();
  b[0][4] = 'bK';
  b[9][4] = 'rK';
  assert.equal(isInCheck(b, BLACK), true);
  assert.equal(isInCheck(b, RED), true);
  assert.equal(isLegalMove(b, RED, { r: 9, c: 4 }, { r: 8, c: 4 }), false);
  assert.equal(isLegalMove(b, RED, { r: 9, c: 4 }, { r: 9, c: 3 }), true);
});

test('rook gives check along open line', () => {
  const b = emptyBoard();
  b[0][4] = 'bK';
  b[0][0] = 'rR';
  assert.equal(isInCheck(b, BLACK), true);
  b[0][3] = 'bA';
  assert.equal(isInCheck(b, BLACK), false, 'advisor blocks the line');
});

test('checkmate: no legal moves while in check', () => {
  const b = emptyBoard();
  b[0][4] = 'bK';
  b[4][4] = 'rR';
  b[0][0] = 'rR';
  b[0][8] = 'rR';
  b[2][1] = 'rN';
  b[2][7] = 'rN';
  b[9][0] = 'rK';
  assert.equal(isInCheck(b, BLACK), true);
  assert.equal(hasAnyLegalMove(b, BLACK), false);
  assert.equal(generateLegalMoves(b, BLACK).length, 0);
});

test('stalemate (困毙) counts as a loss with no check', () => {
  const b = emptyBoard();
  b[0][4] = 'bK';
  b[9][0] = 'rK';
  b[1][1] = 'rN'; // covers (0,3)
  b[1][7] = 'rN'; // covers (0,5)
  b[0][2] = 'rN'; // covers (1,4)
  b[3][2] = 'rN'; // covers (1,3)
  b[2][7] = 'rN'; // covers (1,5)
  assert.equal(isInCheck(b, BLACK), false);
  assert.equal(hasAnyLegalMove(b, BLACK), false);
});

test('xqMakeMove validates turn, ownership and legality', () => {
  const g = createXqGame();
  const bad = xqMakeMove(g, { r: 9, c: 4 }, { r: 7, c: 4 }); // 将走两步
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'ILLEGAL_MOVE');

  const noPiece = xqMakeMove(g, { r: 8, c: 4 }, { r: 7, c: 4 });
  assert.equal(noPiece.error, 'NO_PIECE');

  const notTurn = xqMakeMove(g, { r: 3, c: 4 }, { r: 4, c: 4 }); // 黑方棋子，红先行
  assert.equal(notTurn.error, 'NOT_YOUR_TURN');

  const ok = xqMakeMove(g, { r: 7, c: 7 }, { r: 7, c: 4 }); // 炮二平五
  assert.equal(ok.ok, true);
  assert.equal(ok.notation, '炮二平五');
  assert.equal(ok.givesCheck, false, '双隔子（红兵+黑卒）不构成将军');
  assert.equal(g.turn, BLACK);
  assert.equal(g.moveList.length, 1);

  const wrongSide = xqMakeMove(g, { r: 9, c: 7 }, { r: 7, c: 6 }); // 轮到黑方，红方走子
  assert.equal(wrongSide.error, 'NOT_YOUR_TURN');

  const ok2 = xqMakeMove(g, { r: 0, c: 7 }, { r: 2, c: 6 }); // 马八进七
  assert.equal(ok2.ok, true);
  assert.equal(ok2.notation, '马八进七');
  assert.equal(g.turn, RED);
});

test('threefold repetition ends in a draw', () => {
  const g = createXqGame();
  g.board = emptyBoard();
  g.board[7][0] = 'rR';
  g.board[2][0] = 'bR';
  g.board[9][8] = 'rK';
  g.board[0][7] = 'bK'; // 与红王不同线，避免初始白脸将
  g.positionCounts = new Map([[xqPositionKey(g.board, RED), 1]]);

  const seq = [
    ['r', 7, 0, 6, 0],
    ['b', 2, 0, 3, 0],
    ['r', 6, 0, 7, 0],
    ['b', 3, 0, 2, 0],
    ['r', 7, 0, 6, 0],
    ['b', 2, 0, 3, 0],
    ['r', 6, 0, 7, 0],
    ['b', 3, 0, 2, 0],
  ];
  let last = null;
  for (const [, fr, fc, tr, tc] of seq) {
    last = xqMakeMove(g, { r: fr, c: fc }, { r: tr, c: tc });
    assert.equal(last.ok, true);
    if (last.finished) break;
  }
  assert.equal(last.finished, true);
  assert.equal(last.winner, 'draw');
  assert.equal(last.reason, 'repetition');
  assert.equal(THREEFOLD_REPETITION, 3);
});

test('perpetual check (长将) loses for the checking side', () => {
  const g = createXqGame();
  g.board = emptyBoard();
  g.board[0][4] = 'bK';
  g.board[4][4] = 'rR';
  g.board[9][0] = 'rK';
  g.positionCounts = new Map([[xqPositionKey(g.board, RED), 1]]);

  const seq = [
    [4, 4, 3, 4], // check 1
    [0, 4, 0, 3],
    [3, 4, 3, 3], // check 2
    [0, 3, 0, 4],
    [3, 3, 3, 4], // check 3
    [0, 4, 0, 3],
    [3, 4, 3, 3], // check 4
    [0, 3, 0, 4],
    [3, 3, 3, 4], // check 5 → 长将判负
  ];
  let last = null;
  for (const [fr, fc, tr, tc] of seq) {
    last = xqMakeMove(g, { r: fr, c: fc }, { r: tr, c: tc });
    assert.equal(last.ok, true, `move ${g.moveList.length} should be legal`);
    if (last.finished) break;
  }
  assert.equal(last.finished, true);
  assert.equal(last.winner, BLACK);
  assert.equal(last.reason, 'perpetual_check');
  assert.equal(PERPETUAL_CHECK_LIMIT, 5);
});

test('chinese notation: files, verbs and 前/后 disambiguation', () => {
  const b = createBoard();
  assert.equal(moveToChineseNotation(b, { r: 7, c: 7 }, { r: 7, c: 4 }, RED), '炮二平五');
  assert.equal(moveToChineseNotation(b, { r: 9, c: 7 }, { r: 7, c: 6 }, RED), '马二进三');
  assert.equal(moveToChineseNotation(b, { r: 6, c: 4 }, { r: 5, c: 4 }, RED), '兵五进一');
  assert.equal(moveToChineseNotation(b, { r: 0, c: 7 }, { r: 2, c: 6 }, BLACK), '马八进七');
  assert.equal(moveToChineseNotation(b, { r: 3, c: 0 }, { r: 4, c: 0 }, BLACK), '卒一进一');

  const b2 = emptyBoard();
  b2[5][4] = 'rR';
  b2[8][4] = 'rR';
  assert.equal(moveToChineseNotation(b2, { r: 5, c: 4 }, { r: 5, c: 0 }, RED), '前车平九');
  assert.equal(moveToChineseNotation(b2, { r: 8, c: 4 }, { r: 8, c: 0 }, RED), '后车平九');
});

test('xqRebuildDerived restores turn, clock and check state after undo', () => {
  const g = createXqGame();
  assert.equal(xqMakeMove(g, { r: 7, c: 7 }, { r: 7, c: 4 }).ok, true);
  assert.equal(xqMakeMove(g, { r: 0, c: 7 }, { r: 2, c: 6 }).ok, true);
  assert.equal(g.turn, RED);

  const last = g.moveList.pop();
  unmakeMove(g.board, last.from, last.to, last.capture);
  xqRebuildDerived(g);

  assert.equal(g.moveList.length, 1);
  assert.equal(g.turn, BLACK);
  assert.equal(g.status, 'playing');
  assert.equal(g.winner, null);
  assert.equal(g.halfmoveClock, 1);
  assert.equal(g.inCheck, false);
  assert.equal(g.positionCounts.get(xqPositionKey(createBoard(), RED)), 1);
  assert.ok([...g.positionCounts.values()].reduce((a, b) => a + b, 0) >= 2);
});

test('makeMove/unmakeMove roundtrip restores the board', () => {
  const b = createBoard();
  const snapshot = JSON.stringify(b);
  const captured = makeMove(b, { r: 7, c: 7 }, { r: 4, c: 7 }); // 炮吃卒? (4,7) 空 → capture null
  assert.equal(captured, null);
  assert.equal(b[4][7], 'rC');
  assert.equal(b[7][7], null);
  unmakeMove(b, { r: 7, c: 7 }, { r: 4, c: 7 }, captured);
  assert.equal(JSON.stringify(b), snapshot);
});

test('AI returns legal moves and finds mate in one', () => {
  const opening = createBoard();
  const mv = findBestMove(opening, RED, 'easy');
  assert.ok(mv, 'easy AI should return a move');
  assert.equal(isLegalMove(opening, RED, mv.from, mv.to), true);

  // 合法静态局面下存在多组一步杀（双车封线 / 困毙），AI 任意找到其一即可
  const mateBoard = emptyBoard();
  mateBoard[0][4] = 'bK';
  mateBoard[1][0] = 'rR';
  mateBoard[1][7] = 'rR';
  mateBoard[2][2] = 'rN';
  mateBoard[2][6] = 'rN';
  mateBoard[9][0] = 'rK';
  assert.equal(isInCheck(mateBoard, BLACK), false, '走子前黑方不应已在将军状态');
  const mate = findBestMove(mateBoard, RED, 'medium');
  assert.ok(mate, 'medium AI should find the mate');

  // 复核该走法确实一步制胜（绝杀或困毙均判胜）
  const captured = makeMove(mateBoard, mate.from, mate.to);
  assert.equal(hasAnyLegalMove(mateBoard, BLACK), false, 'AI 应找到一步制胜着法');
  unmakeMove(mateBoard, mate.from, mate.to, captured);
});

test('getLegalTargets filters illegal (self-check) targets', () => {
  const b = emptyBoard();
  b[0][4] = 'bK';
  b[9][4] = 'rK';
  b[5][4] = 'rR'; // 车是唯一隔开将帅的子 → 离开 4 路就形成白脸将，只能沿线滑动
  const targets = getLegalTargets(b, RED, { r: 5, c: 4 });
  assert.equal(targets.length, 7, '沿线可滑 7 格（不含吃王伪目标）');
  assert.ok(targets.every((t) => t.c === 4));
  assert.ok(targets.some((t) => t.r === 8) && targets.some((t) => t.r === 1));
});

/* ---------------- 多人联机生命周期 ---------------- */

import { spawn } from 'node:child_process';
import WebSocket from 'ws';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });
    ws.waitFor = (pred, timeoutMs = 6000) => {
      const idx = queue.findIndex(pred);
      if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
      return new Promise((res, rej) => {
        const timer = setTimeout(() => rej(new Error('WS waitFor timeout')), timeoutMs);
        waiters.push({
          pred,
          resolve: (m) => {
            clearTimeout(timer);
            res(m);
          },
        });
      });
    };
    ws.sendJson = (obj) => ws.send(JSON.stringify(obj));
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('xiangqi multiplayer lifecycle: routes, room start, moves, undo & bot fill', async () => {
  const port = 19296;
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server failed to start')), 8000);
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('已启动')) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.stderr.on('data', (chunk) => process.stderr.write(chunk));
  });

  const base = `http://127.0.0.1:${port}`;

  try {
    const wsA = await connectWs(`ws://127.0.0.1:${port}/ws`);
    const wsB = await connectWs(`ws://127.0.0.1:${port}/ws`);

    // 1. 红方建房
    wsA.sendJson({ type: 'xq_create_room', playerToken: 'tokA', name: '红先手', colorPref: 'red', turnTime: 0 });
    const joinedA = await wsA.waitFor((m) => m.type === 'xq_room_joined');
    assert.equal(joinedA.state.myRole, 'red');
    assert.equal(joinedA.state.phase, 'waiting');
    assert.equal(joinedA.state.seats.red.name, '红先手');
    const code = joinedA.state.code;
    assert.match(code, /^[A-Z0-9]{6}$/);

    // 2. 大厅路由识别：房号查询 / 在线统计
    const roomInfo = await (await fetch(`${base}/api/rooms/${code}`)).json();
    assert.equal(roomInfo.exists, true);
    assert.equal(roomInfo.gameType, 'xiangqi');
    assert.equal(roomInfo.players.red, '红先手');

    // 3. 黑方加入 → 自动开局
    const stateAStart = wsA.waitFor((m) => m.type === 'xq_state' && m.meta && m.meta.event === 'game_start');
    wsB.sendJson({ type: 'xq_join_room', playerToken: 'tokB', name: '黑后手', code });
    const joinedB = await wsB.waitFor((m) => m.type === 'xq_room_joined');
    assert.equal(joinedB.state.myRole, 'black');
    assert.equal(joinedB.state.phase, 'playing');
    await stateAStart;
    const stats = await (await fetch(`${base}/api/games/stats`)).json();
    assert.ok(stats.stats.xiangqi && stats.stats.xiangqi.rooms >= 1);

    // 4. 红方炮二平五，黑方收到带记谱的广播
    wsA.sendJson({ type: 'xq_move', playerToken: 'tokA', from: { r: 7, c: 7 }, to: { r: 7, c: 4 } });
    const moveStateB = await wsB.waitFor(
      (m) => m.type === 'xq_state' && m.meta && m.meta.event === 'move_made' && m.meta.move.notation === '炮二平五'
    );
    assert.equal(moveStateB.state.currentTurn, 'black');
    assert.equal(moveStateB.state.moves.length, 1);
    assert.equal(moveStateB.state.moves[0].notation, '炮二平五');

    // 5. 非法走法被拒（轮到黑方，黑方试图动红子）
    wsB.sendJson({ type: 'xq_move', playerToken: 'tokB', from: { r: 6, c: 4 }, to: { r: 5, c: 4 } });
    const errB = await wsB.waitFor((m) => m.type === 'xq_error');
    assert.ok(errB.message.includes('尚未轮到'));

    // 6. 黑方马八进七
    const moveSeenByA = wsA.waitFor(
      (m) => m.type === 'xq_state' && m.meta && m.meta.event === 'move_made' && m.meta.move.notation === '马八进七'
    );
    wsB.sendJson({ type: 'xq_move', playerToken: 'tokB', from: { r: 0, c: 7 }, to: { r: 2, c: 6 } });
    await moveSeenByA;

    // 7. 悔棋流程：红方请求 → 黑方同意 → 回退两步（红炮 + 黑马），轮红方重走
    const undoStateB = wsB.waitFor((m) => m.type === 'xq_state' && m.meta && m.meta.event === 'undo_accepted');
    wsA.sendJson({ type: 'xq_request_undo', playerToken: 'tokA' });
    const reqStateB = await wsB.waitFor((m) => m.type === 'xq_state' && m.state.pendingUndo);
    assert.equal(reqStateB.state.pendingUndo.byColor, 'red');
    wsB.sendJson({ type: 'xq_respond_undo', playerToken: 'tokB', accept: true });
    await undoStateB;
    const stateAfterUndo = await wsA.waitFor(
      (m) => m.type === 'xq_state' && m.state.moves.length === 0 && m.state.currentTurn === 'red'
    );
    assert.equal(stateAfterUndo.state.currentTurn, 'red');

    // 8. AI 补位开局：红方（人类）先行，AI 黑方自动应招
    const wsC = await connectWs(`ws://127.0.0.1:${port}/ws`);
    wsC.sendJson({
      type: 'xq_create_room',
      playerToken: 'tokC',
      name: '棋友丙',
      colorPref: 'red',
      turnTime: 0,
      botFill: true,
      botLevel: 'easy',
    });
    const joinedC = await wsC.waitFor((m) => m.type === 'xq_room_joined');
    assert.equal(joinedC.state.phase, 'playing');
    assert.equal(joinedC.state.seats.black.isBot, true);
    assert.equal(joinedC.state.currentTurn, 'red', '红先黑后，开局轮红方');
    wsC.sendJson({ type: 'xq_move', playerToken: 'tokC', from: { r: 7, c: 7 }, to: { r: 7, c: 4 } });
    const botReply = await wsC.waitFor((m) => m.type === 'xq_state' && m.state.moves.length === 2, 15000);
    assert.equal(botReply.state.moves[0].color, 'red');
    assert.equal(botReply.state.moves[1].color, 'black');
    assert.ok(botReply.state.moves[1].notation, 'AI 应招带中文记谱');
    assert.equal(botReply.state.currentTurn, 'red');

    // 9. 认负判负：红方认负 → 黑方获胜
    wsC.sendJson({ type: 'xq_resign', playerToken: 'tokC' });
    const overC = await wsC.waitFor((m) => m.type === 'xq_state' && m.state.status === 'finished');
    assert.equal(overC.state.winner, 'black');
    assert.equal(overC.state.reason, 'resign');

    wsA.close();
    wsB.close();
    wsC.close();
  } finally {
    proc.kill();
  }
});
