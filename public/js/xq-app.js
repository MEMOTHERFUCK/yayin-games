/**
 * 中国象棋前端 · xq-app.js（雅弈游艺厅 · 中国象棋独立模块）
 *
 * - WS 优先，SSE(/api/events) + POST /api/action 双通道降级（对齐各游戏连接层惯例）
 * - 2.5D 棋盘渲染（DOM 棋子 + SVG 棋盘 + CSS 3D）
 * - 规则全部来自 xq-engine.js：本地选点高亮、落子动画、吃子/将军/终局特效
 * - 房号联机（xq_ 消息）+ 本地人机试炼 + 双人同屏 + 逐手复盘
 */

import {
  RED,
  BLACK,
  oppositeColor,
  createBoard,
  createXqGame,
  xqMakeMove,
  xqRebuildDerived,
  makeMove,
  unmakeMove,
  getLegalTargets,
  findKing,
  isInCheck,
  pieceChar,
  pieceColor,
  findBestMove,
} from './xq-engine.js';
import { xqAudio } from './xq-audio.js';
import {
  playStamp,
  vignetteBurst,
  shakeScene,
  burstAt,
  shockwaveAt,
  flyAway,
  projectile,
  confettiBurst,
  piecePosIn,
} from './xq-fx.js';

/* ---------------- DOM ---------------- */

const $ = (id) => document.getElementById(id);

const ui = {
  lobby: $('xq-lobby'),
  table: $('xq-table'),
  btnBackLobby: $('btn-back-lobby'),

  roomHeaderInfo: $('room-header-info'),
  headerRoomCode: $('header-room-code'),
  btnCopyCode: $('btn-copy-code'),
  btnCopyLink: $('btn-copy-link'),
  headerRuleTag: $('header-rule-tag'),
  connIndicator: $('conn-indicator'),
  connText: $('conn-text'),
  btnSettings: $('btn-settings'),
  btnRules: $('btn-rules'),
  btnSound: $('btn-sound'),

  inputNickname: $('input-nickname'),
  btnRandomNick: $('btn-random-nick'),
  selectColor: $('select-color'),
  selectTime: $('select-time'),
  btnCreateRoom: $('btn-create-room'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  selectAiLevel: $('select-ai-level'),
  selectAiSide: $('select-ai-side'),
  btnStartAi: $('btn-start-ai'),
  btnLocal2p: $('btn-local-2p'),
  inviteBanner: $('invite-banner'),
  inviteRoomCode: $('invite-room-code'),
  btnInviteDismiss: $('btn-invite-dismiss'),

  scene: $('xq-scene'),
  plane: $('xq-plane'),
  piecesLayer: $('pieces-layer'),
  hintLayer: $('hint-layer'),
  fxLayer: $('fx-layer'),
  overlayFx: $('overlay-fx'),

  seatTop: $('seat-top'),
  seatTopAvatar: $('seat-top-avatar'),
  seatTopName: $('seat-top-name'),
  seatTopSub: $('seat-top-sub'),
  seatTopTimer: $('seat-top-timer'),
  seatBottom: $('seat-bottom'),
  seatBottomAvatar: $('seat-bottom-avatar'),
  seatBottomName: $('seat-bottom-name'),
  seatBottomSub: $('seat-bottom-sub'),
  seatBottomTimer: $('seat-bottom-timer'),
  trayTop: $('tray-top'),
  trayBottom: $('tray-bottom'),

  moveListBody: $('move-list-body'),
  btnAddBot: $('btn-add-bot'),
  btnUndo: $('btn-undo'),
  btnDraw: $('btn-draw'),
  btnResign: $('btn-resign'),
  btnRematch: $('btn-rematch'),

  chatBody: $('chat-body'),
  chatInput: $('chat-input'),
  btnChatSend: $('btn-chat-send'),

  requestBanner: $('request-banner'),
  requestBannerText: $('request-banner-text'),
  btnRequestAccept: $('btn-request-accept'),
  btnRequestDecline: $('btn-request-decline'),

  resultOverlay: $('result-overlay'),
  resultSeal: $('result-seal'),
  resultTitle: $('result-title'),
  resultDesc: $('result-desc'),
  resultScore: $('result-score'),
  btnRematch2: $('btn-rematch-2'),
  btnReview: $('btn-review'),
  btnResultHall: $('btn-result-hall'),

  replayBar: $('replay-bar'),
  btnReplayExit: $('btn-replay-exit'),
  btnReplayFirst: $('btn-replay-first'),
  btnReplayPrev: $('btn-replay-prev'),
  btnReplayPlay: $('btn-replay-play'),
  btnReplayNext: $('btn-replay-next'),
  btnReplayLast: $('btn-replay-last'),
  replayProgress: $('replay-progress'),

  rulesModal: $('rules-modal'),
  btnCloseRules: $('btn-close-rules'),
  settingsModal: $('settings-modal'),
  btnCloseSettings: $('btn-close-settings'),
  toggleFx: $('toggle-fx'),
  toggleSound: $('toggle-sound'),

  toastContainer: $('toast-container'),
};

/* ---------------- 全局状态 ---------------- */

const NICK_NAMES = ['青衫客', '听风者', '松间月', '煮雪人', '云山客', '竹溪友', '临水弈', '白鹭洲', '秋水心', '疏影客', '望舒', '墨痕'];

const settings = loadSettings();
const state = {
  view: 'lobby', // 'lobby' | 'table'
  mode: 'idle', // 'room' | 'local'
  local: null, // { game, mode:'ai'|'2p', level, playerSide, aiTimer, thinking }
  room: null, // 服务器快照
  token: sessionStorage.getItem('yayin_xq_token') || '',
  roomCode: null,
  myRole: 'spectator',
  transport: 'ws',
  ws: null,
  es: null,
  wsEverOpened: false,
  wsFallbackTimer: null,
  pingTimer: null,
  pendingAction: null,
  serverOffset: 0,
  mirror: { board: null, step: 0, round: 0, pieces: new Map() },
  selected: null, // { r, c }
  prevInCheck: false,
  prevStatus: 'idle',
  replay: { on: false, idx: 0, timer: null },
  pendingJoinRoom: new URLSearchParams(location.search).get('room') || sessionStorage.getItem('yayin_xq_last_room') || '',
  inviteDismissed: false,
};

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem('yayin_xq_settings') || '{}');
    return {
      fx: raw.fx !== false,
      sound: raw.sound !== false,
    };
  } catch {
    return { fx: true, sound: true };
  }
}

function saveSettings() {
  localStorage.setItem('yayin_xq_settings', JSON.stringify(settings));
}

function getNickname() {
  let name = localStorage.getItem('yayin_nickname');
  if (!name) {
    name = NICK_NAMES[Math.floor(Math.random() * NICK_NAMES.length)];
    localStorage.setItem('yayin_nickname', name);
  }
  return name;
}

function setNickname(v) {
  const next = String(v || '').trim().slice(0, 16) || getNickname();
  localStorage.setItem('yayin_nickname', next);
  return next;
}

/* ---------------- 小工具 ---------------- */

function toast(message, variant = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.textContent = message;
  ui.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.25s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 260);
  }, 2400);
}

function setConnStatus(status) {
  ui.connIndicator.classList.remove('hidden');
  ui.connIndicator.classList.toggle('reconnecting', status === 'reconnecting');
  ui.connText.textContent = status === 'connected' ? '已连接' : status === 'reconnecting' ? '重连中' : '未连接';
}

function extractRoomCode(raw) {
  if (!raw) return '';
  const m = String(raw).match(/[?&]room=([A-Za-z0-9]{4,8})/i);
  if (m) return m[1].toUpperCase();
  return String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMsg, 'success');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(okMsg, 'success');
    } catch {
      toast('复制失败，请手动复制', 'error');
    }
    ta.remove();
  }
}

const REASON_LABELS = {
  checkmate: '绝杀',
  stalemate: '困毙',
  perpetual_check: '长将判负',
  repetition: '三次重复局面判和',
  natural: '六十回合无吃子判和',
  resign: '投子认负',
  timeout: '超时判负',
  draw_agree: '握手言和',
  opponent_left: '对手离场',
};

/* ---------------- 棋盘 SVG ---------------- */

function buildBoardSvg() {
  const U = 100;
  const P = 40;
  const xs = (c) => P + c * U;
  const ys = (r) => P + r * U;
  const parts = [];
  // 横线 10 条
  for (let r = 0; r < 10; r += 1) {
    parts.push(`<line x1="${xs(0)}" y1="${ys(r)}" x2="${xs(8)}" y2="${ys(r)}" />`);
  }
  // 竖线：两侧贯通，中间河流断开
  for (let c = 0; c < 9; c += 1) {
    if (c === 0 || c === 8) {
      parts.push(`<line x1="${xs(c)}" y1="${ys(0)}" x2="${xs(c)}" y2="${ys(9)}" />`);
    } else {
      parts.push(`<line x1="${xs(c)}" y1="${ys(0)}" x2="${xs(c)}" y2="${ys(4)}" />`);
      parts.push(`<line x1="${xs(c)}" y1="${ys(5)}" x2="${xs(c)}" y2="${ys(9)}" />`);
    }
  }
  // 九宫斜线
  parts.push(
    `<line x1="${xs(3)}" y1="${ys(0)}" x2="${xs(5)}" y2="${ys(2)}" />`,
    `<line x1="${xs(5)}" y1="${ys(0)}" x2="${xs(3)}" y2="${ys(2)}" />`,
    `<line x1="${xs(3)}" y1="${ys(7)}" x2="${xs(5)}" y2="${ys(9)}" />`,
    `<line x1="${xs(5)}" y1="${ys(7)}" x2="${xs(3)}" y2="${ys(9)}" />`
  );
  // 炮位 / 兵位标记
  const marks = [
    [2, 1], [2, 7], [7, 1], [7, 7],
    [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
    [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
  ];
  for (const [r, c] of marks) {
    const x = xs(c);
    const y = ys(r);
    const g = 7;
    const L = 13;
    const tick = (sx, sy, dx, dy) =>
      `<path d="M ${x + sx * g} ${y + sy * (g + L)} L ${x + sx * g} ${y + sy * g} L ${x + sx * (g + L)} ${y + sy * g}" />`;
    const left = c === 0 ? '' : tick(-1, -1) + tick(-1, 1);
    const right = c === 8 ? '' : tick(1, -1) + tick(1, 1);
    parts.push(`<g>${left}${right}</g>`);
  }
  // 楚河汉界
  parts.push(
    `<text x="${xs(1) + 105}" y="${ys(4) + 66}" class="river-text" text-anchor="middle">楚  河</text>`,
    `<text x="${xs(6) + 95}" y="${ys(4) + 66}" class="river-text" text-anchor="middle">汉  界</text>`
  );
  // 外框加粗
  parts.push(
    `<rect class="board-border" x="${xs(0) - 7}" y="${ys(0) - 7}" width="${xs(8) - xs(0) + 14}" height="${ys(9) - ys(0) + 14}" rx="6" />`
  );
  ui.plane.querySelector('#board-svg').innerHTML = `<g class="board-lines">${parts.join('')}</g>`;
}

/* ---------------- 视角坐标映射 ---------------- */

function isFlipped() {
  if (state.mode === 'local') return state.local ? state.local.playerSide === BLACK : false;
  if (state.myRole === 'black') return true;
  return false;
}

function viewOf(r, c) {
  return isFlipped() ? { py: 9 - r, px: 8 - c } : { py: r, px: c };
}

function setPiecePos(el, r, c) {
  const v = viewOf(r, c);
  el.style.setProperty('--px', v.px);
  el.style.setProperty('--py', v.py);
}

/* ---------------- 棋子渲染 ---------------- */

function createPieceEl(piece, r, c) {
  const el = document.createElement('div');
  el.className = `xq-piece${pieceColor(piece) === BLACK ? ' black' : ''}`;
  el.dataset.r = r;
  el.dataset.c = c;
  const char = document.createElement('span');
  char.className = 'xq-piece-char';
  char.textContent = pieceChar(piece);
  el.appendChild(char);
  setPiecePos(el, r, c);
  // 点击时读取元素上的实时坐标（走子后 dataset 会同步更新，避免闭包坐标过期）
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onIntersectionClick(Number(el.dataset.r), Number(el.dataset.c));
  });
  return el;
}

function renderPieces(board) {
  ui.piecesLayer.textContent = '';
  ui.hintLayer.textContent = '';
  state.selected = null;
  state.mirror.pieces.clear();
  for (let r = 0; r < 10; r += 1) {
    for (let c = 0; c < 8 + 1; c += 1) {
      const piece = board[r][c];
      if (!piece) continue;
      const el = createPieceEl(piece, r, c);
      state.mirror.pieces.set(`${r},${c}`, el);
      ui.piecesLayer.appendChild(el);
    }
  }
  tagOwnPieces();
  updateCheckRing();
}

/** 标记当前可操作一方的棋子（悬停拿起效果 + 手型光标） */
function tagOwnPieces() {
  const myColor = interactiveColor();
  for (const [key, el] of state.mirror.pieces.entries()) {
    const [r, c] = key.split(',').map(Number);
    const piece = state.mirror.board?.[r]?.[c];
    el.classList.toggle('mine', Boolean(myColor && piece && pieceColor(piece) === myColor));
  }
}

function applyBoardCell(board, from, to, piece) {
  board[to.r][to.c] = piece;
  board[from.r][from.c] = null;
}

/** 增量动画：走一步（含吃子特效编排） */
function animateMoveVisual(move, { silent = false } = {}) {
  const board = state.mirror.board;
  const fromKey = `${move.from.r},${move.from.c}`;
  const toKey = `${move.to.r},${move.to.c}`;
  const mover = state.mirror.pieces.get(fromKey);
  const target = state.mirror.pieces.get(toKey);
  if (!mover) {
    renderPieces(board);
    return;
  }
  const piece = board[move.from.r][move.from.c];
  applyBoardCell(board, move.from, move.to, piece);
  state.mirror.pieces.delete(fromKey);
  state.mirror.pieces.set(toKey, mover);
  mover.dataset.r = move.to.r;
  mover.dataset.c = move.to.c;
  setPiecePos(mover, move.to.r, move.to.c);

  clearSelection();
  tagOwnPieces();

  if (silent || !settings.fx) {
    if (target) target.remove();
    if (!silent) xqAudio.play(target ? 'capture' : 'move');
    updateCheckRing();
    return;
  }

  const isCannon = piece && piece[1] === 'C';
  if (target) {
    const impact = () => {
      const pos = piecePosIn(ui.fxLayer, target);
      burstAt(ui.fxLayer, pos.x, pos.y);
      shockwaveAt(ui.fxLayer, pos.x, pos.y);
      flyAway(target);
      setTimeout(() => target.remove(), 640);
      shakeScene(ui.scene, piece && (piece[1] === 'R' || piece[1] === 'C'));
      xqAudio.play(isCannon ? 'cannon' : 'capture');
    };
    if (isCannon) {
      const fromPos = piecePosIn(ui.fxLayer, mover);
      const toPos = piecePosIn(ui.fxLayer, target);
      projectile(ui.fxLayer, fromPos.x, fromPos.y, toPos.x, toPos.y, impact);
    } else {
      setTimeout(impact, 230);
    }
  } else {
    setTimeout(() => {
      const pos = piecePosIn(ui.fxLayer, mover);
      shockwaveAt(ui.fxLayer, pos.x, pos.y, { color: 'rgba(217,166,72,.4)' });
      burstAt(ui.fxLayer, pos.x, pos.y, { count: 4, palette: ['#c9b183', '#a8895c'] });
      xqAudio.play('move');
    }, 220);
  }
  updateCheckRing();
}

/** 将军红圈（当前被将方的王） */
function updateCheckRing() {
  for (const el of state.mirror.pieces.values()) el.classList.remove('king-in-check');
  const inCheck = currentInCheck();
  if (!inCheck) return;
  const turn = currentTurn();
  const k = findKing(state.mirror.board, turn);
  if (!k) return;
  const el = state.mirror.pieces.get(`${k.r},${k.c}`);
  if (el) el.classList.add('king-in-check');
}

function currentTurn() {
  if (state.mode === 'local' && state.local) return state.local.game.turn;
  return state.room ? state.room.currentTurn : RED;
}

function currentInCheck() {
  if (!state.mirror.board) return false;
  if (state.mode === 'local' && state.local) return isInCheck(state.mirror.board, state.local.game.turn);
  return state.room ? Boolean(state.room.inCheck) && state.room.status === 'playing' : false;
}

/* ---------------- 选子与走子 ---------------- */

function interactiveColor() {
  if (state.replay.on) return null;
  if (state.mode === 'local') {
    const L = state.local;
    if (!L || L.game.status !== 'playing') return null;
    if (L.mode === 'ai') return L.game.turn === L.playerSide ? L.playerSide : null;
    return L.game.turn; // 双人同屏
  }
  const room = state.room;
  if (!room || room.phase !== 'playing' || room.status !== 'playing') return null;
  if (state.myRole !== 'red' && state.myRole !== 'black') return null;
  return room.currentTurn === state.myRole ? state.myRole : null;
}

function clearSelection() {
  state.selected = null;
  ui.hintLayer.textContent = '';
  for (const el of state.mirror.pieces.values()) el.classList.remove('selected');
}

function onIntersectionClick(r, c) {
  if (state.replay.on) return;
  const myColor = interactiveColor();
  const board = state.mirror.board;
  if (!board) return;
  const piece = board[r][c];
  const sel = state.selected;

  if (sel && sel.targets.some((t) => t.r === r && t.c === c)) {
    const move = { from: { r: sel.r, c: sel.c }, to: { r, c } };
    submitMove(move);
    return;
  }
  if (piece && pieceColor(piece) === myColor) {
    if (sel && sel.r === r && sel.c === c) {
      clearSelection();
      return;
    }
    clearSelection();
    const targets = getLegalTargets(board, myColor, { r, c });
    state.selected = { r, c, targets };
    const el = state.mirror.pieces.get(`${r},${c}`);
    if (el) el.classList.add('selected');
    for (const t of targets) {
      const hint = document.createElement('div');
      hint.className = `xq-hint${board[t.r][t.c] ? ' capture' : ''}`;
      const v = viewOf(t.r, t.c);
      hint.style.setProperty('--px', v.px);
      hint.style.setProperty('--py', v.py);
      if (!board[t.r][t.c]) {
        const dot = document.createElement('span');
        dot.className = 'dot';
        hint.appendChild(dot);
      }
      hint.addEventListener('click', (e) => {
        e.stopPropagation();
        onIntersectionClick(t.r, t.c);
      });
      ui.hintLayer.appendChild(hint);
    }
    if (targets.length) xqAudio.play('select');
    return;
  }
  clearSelection();
}

function submitMove(move) {
  clearSelection();
  if (state.mode === 'local') {
    applyLocalMove(move);
    return;
  }
  sendMsg({ type: 'xq_move', from: move.from, to: move.to });
}

/* ---------------- 服务器状态同步 ---------------- */

function syncFromServer(room, meta = null) {
  state.room = room;
  state.roomCode = room.code;
  state.myRole = room.myRole || 'spectator';
  state.serverOffset = (room.serverTime || Date.now()) - Date.now();
  sessionStorage.setItem('yayin_xq_last_room', room.code);

  const moves = room.moves || [];
  const mirror = state.mirror;
  const sameRound = mirror.round === room.roundNumber;
  const incremental =
    sameRound &&
    mirror.board &&
    moves.length === mirror.step + 1 &&
    mirror.step >= 0;

  if (!mirror.board || !sameRound || moves.length < mirror.step || moves.length > mirror.step + 1) {
    mirror.board = room.board.map((row) => row.slice());
    mirror.step = moves.length;
    mirror.round = room.roundNumber;
    renderPieces(mirror.board);
  } else if (incremental) {
    const m = moves[moves.length - 1];
    animateMoveVisual({ from: m.from, to: m.to }, { silent: false });
    mirror.step = moves.length;
  }

  // 将军特效（进入被将状态的瞬间）
  const inCheckNow = room.status === 'playing' && Boolean(room.inCheck);
  if (inCheckNow && !state.prevInCheck && settings.fx && moves.length > 0) {
    playStamp(ui.overlayFx, '将军', 'red');
    vignetteBurst(ui.overlayFx);
    shakeScene(ui.scene, false);
    xqAudio.play('check');
  }
  state.prevInCheck = inCheckNow;

  // 终局
  if (room.status === 'finished' && state.prevStatus === 'playing') {
    onGameFinished(room);
  }
  state.prevStatus = room.status;

  enterTableIfNeeded();
  renderTableChrome();
  renderSeats();
  renderTrays();
  renderMoveList();
  renderChat(room.chat || []);
  updateActionButtons();
  updateRequestBanner();
  updateResultOverlay(room);
}

function onGameFinished(room) {
  const winner = room.winner;
  const reason = room.reason || '';
  const mySide = state.mode === 'local' ? (state.local ? state.local.playerSide : RED) : state.myRole;
  const isDraw = winner === 'draw';
  const iWon = !isDraw && winner === mySide;

  if (settings.fx) {
    if (reason === 'checkmate') playStamp(ui.overlayFx, '绝杀', isDraw ? 'dark' : 'gold');
    else if (reason === 'stalemate') playStamp(ui.overlayFx, '困毙', 'dark');
    else if (reason === 'perpetual_check') playStamp(ui.overlayFx, '长将', 'dark');
    if (iWon || (state.mode === 'local' && state.local && state.local.mode === '2p')) {
      confettiBurst(ui.overlayFx);
    }
    vignetteBurst(ui.overlayFx);
    shakeScene(ui.scene, reason === 'checkmate');
  }
  xqAudio.play(isDraw ? 'draw' : iWon ? 'win' : state.mode === 'local' && state.local && state.local.mode === '2p' ? 'win' : 'lose');

  // 终局遮罩延迟一点点，让特效先亮相
  setTimeout(() => updateResultOverlay(state.room, true), 950);
}

/* ---------------- 桌面 UI 渲染 ---------------- */

function enterTableIfNeeded() {
  if (state.view !== 'table') {
    state.view = 'table';
    ui.lobby.classList.add('hidden');
    ui.table.classList.remove('hidden');
    ui.btnBackLobby.classList.remove('hidden');
    ui.inviteBanner.classList.add('hidden');
    requestAnimationFrame(() => {
      fitBoard();
      renderPieces(state.mirror.board);
    });
  }
}

function backToLobby({ leftRoom = false } = {}) {
  if (state.mode === 'room' && leftRoom) {
    sendMsg({ type: 'xq_leave_room' });
    sessionStorage.removeItem('yayin_xq_last_room');
  }
  state.view = 'lobby';
  state.mode = 'idle';
  state.room = null;
  state.roomCode = null;
  state.myRole = 'spectator';
  state.mirror = { board: null, step: 0, round: 0, pieces: new Map() };
  state.prevStatus = 'idle';
  state.prevInCheck = false;
  clearSelection();
  stopReplay();
  stopLocalGame();
  ui.table.classList.add('hidden');
  ui.lobby.classList.remove('hidden');
  ui.btnBackLobby.classList.add('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.resultOverlay.classList.add('hidden');
  ui.replayBar.classList.add('hidden');
  ui.requestBanner.classList.add('hidden');
  setConnStatus('connected');
}

function renderTableChrome() {
  const room = state.room;
  if (!room) return;
  ui.roomHeaderInfo.classList.remove('hidden');
  ui.headerRoomCode.textContent = room.code;
  const timeLabel = room.turnTime > 0 ? `每步 ${room.turnTime} 秒` : '不限时';
  ui.headerRuleTag.textContent = `红先黑后 · ${timeLabel} · 第 ${room.roundNumber} 局`;
}

function seatEls(color) {
  // bottom = 我方（观战时 bottom=红）
  const bottomColor = state.myRole === 'black' || (state.mode === 'local' && state.local && state.local.playerSide === BLACK) ? BLACK : state.myRole === 'spectator' ? RED : mySeatColor();
  const topColor = oppositeColor(bottomColor || RED);
  return color === (bottomColor || RED)
    ? { card: ui.seatBottom, avatar: ui.seatBottomAvatar, name: ui.seatBottomName, sub: ui.seatBottomSub, timer: ui.seatBottomTimer }
    : { card: ui.seatTop, avatar: ui.seatTopAvatar, name: ui.seatTopName, sub: ui.seatTopSub, timer: ui.seatTopTimer };
}

function mySeatColor() {
  if (state.mode === 'local') return state.local ? state.local.playerSide : RED;
  if (state.myRole === 'red' || state.myRole === 'black') return state.myRole;
  return RED;
}

function renderSeats() {
  const bottom = mySeatColor();
  const top = oppositeColor(bottom);
  const snapshot = state.mode === 'local' ? localSeatSnapshot() : state.room;
  if (!snapshot) return;

  for (const color of [top, bottom]) {
    const els = seatEls(color);
    const s = color === RED ? snapshot.seats.red : snapshot.seats.black;
    els.avatar.textContent = color === RED ? '帅' : '将';
    els.avatar.classList.toggle('black', color === BLACK);
    if (!s) {
      els.name.textContent = '等待对手';
      els.sub.textContent = '—';
      els.timer.classList.remove('on');
      els.card.classList.remove('active');
      continue;
    }
    els.name.textContent = s.isBot ? `${s.name} · AI` : s.name;
    const bits = [];
    bits.push(color === RED ? '红方 · 先行' : '黑方 · 后行');
    if (state.mode === 'room' && !s.connected && !s.isBot) bits.push('掉线重连中');
    if (s.rematchReady) bits.push('已就绪再来');
    if (state.mode === 'local' && state.local && state.local.thinking && color !== state.local.playerSide) {
      els.sub.textContent = '思考中…';
      els.sub.classList.add('thinking');
    } else {
      els.sub.textContent = bits.join(' · ');
      els.sub.classList.remove('thinking');
    }
    const active =
      state.mode === 'local'
        ? state.local.game.turn === color && state.local.game.status === 'playing'
        : snapshot.currentTurn === color && snapshot.status === 'playing';
    els.card.classList.toggle('active', Boolean(active));
  }
}

function localSeatSnapshot() {
  const L = state.local;
  const mk = (color) => {
    if (L.mode === '2p') return { name: color === RED ? '红方玩家' : '黑方玩家', isBot: false, connected: true };
    if (color === L.playerSide) return { name: getNickname(), isBot: false, connected: true };
    return { name: L.botName, isBot: true, connected: true };
  };
  return {
    seats: { red: mk(RED), black: mk(BLACK) },
    currentTurn: L.game.turn,
    status: L.game.status,
    rematchReady: null,
  };
}

const BOT_DISPLAY_NAMES = ['玄机先生', '橘中叟', '烂柯山人'];

function renderTrays() {
  const moves = state.mode === 'local' && state.local ? state.local.game.moveList : state.room ? state.room.moves : [];
  const bottom = mySeatColor();
  const top = oppositeColor(bottom);
  const byBottom = [];
  const byTop = [];
  for (const m of moves) {
    if (!m.capture) continue;
    (m.color === bottom ? byBottom : byTop).push(m.capture);
  }
  fillTray(ui.trayBottom, byBottom.slice(-18));
  fillTray(ui.trayTop, byTop.slice(-18));
}

function fillTray(el, captures) {
  el.textContent = '';
  for (const cap of captures) {
    const chip = document.createElement('span');
    chip.className = `tray-chip${pieceColor(cap) === BLACK ? ' black' : ''}`;
    chip.textContent = pieceChar(cap);
    el.appendChild(chip);
  }
}

function renderMoveList() {
  const moves = state.mode === 'local' && state.local ? state.local.game.moveList : state.room ? state.room.moves : [];
  ui.moveListBody.textContent = '';
  if (!moves.length) {
    const empty = document.createElement('div');
    empty.className = 'move-empty';
    empty.textContent = '对局开始后记录中文棋谱';
    ui.moveListBody.appendChild(empty);
    return;
  }
  for (let i = 0; i < moves.length; i += 2) {
    const redMove = moves[i];
    const blackMove = moves[i + 1] || null;
    const row = document.createElement('div');
    row.className = 'move-row';
    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = `${i / 2 + 1}.`;
    const rEl = document.createElement('span');
    rEl.className = 'mv red';
    rEl.textContent = redMove.notation;
    const bEl = document.createElement('span');
    bEl.className = 'mv black';
    bEl.textContent = blackMove ? blackMove.notation : '';
    if (i >= moves.length - 2) row.classList.add('latest');
    row.append(no, rEl, bEl);
    ui.moveListBody.appendChild(row);
  }
  ui.moveListBody.scrollTop = ui.moveListBody.scrollHeight;
}

function renderChat(chat) {
  ui.chatBody.textContent = '';
  for (const m of chat.slice(-40)) {
    appendChatMessage(m, { silent: true });
  }
  ui.chatBody.scrollTop = ui.chatBody.scrollHeight;
}

function appendChatMessage(m, { silent = false } = {}) {
  const el = document.createElement('div');
  if (m.type === 'system') {
    el.className = 'chat-msg system';
    el.textContent = m.text;
  } else {
    el.className = 'chat-msg';
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = `${m.sender}：`;
    el.appendChild(who);
    el.appendChild(document.createTextNode(m.text));
    if (state.token && m.token === state.token) {
      const tag = document.createElement('span');
      tag.className = 'me-tag';
      tag.textContent = '我';
      el.appendChild(tag);
    }
  }
  ui.chatBody.appendChild(el);
  ui.chatBody.scrollTop = ui.chatBody.scrollHeight;
  if (!silent && m.type !== 'system') xqAudio.play('chat');
}

/* ---------------- 操作按钮 / 横幅 / 结算 ---------------- */

function updateActionButtons() {
  const room = state.mode === 'room' ? state.room : null;
  const L = state.mode === 'local' ? state.local : null;
  const seated = room && (state.myRole === 'red' || state.myRole === 'black');
  const playing = (room && room.phase === 'playing' && room.status === 'playing') || (L && L.game.status === 'playing');
  const finished = (room && room.status === 'finished') || (L && L.game.status === 'finished');

  ui.btnAddBot.classList.toggle('hidden', !(room && room.phase === 'waiting' && room.isHost));
  ui.btnUndo.disabled = !playing || (!seated && !L);
  ui.btnDraw.classList.toggle('hidden', Boolean(L) || !room);
  ui.btnDraw.disabled = !playing || !seated;
  ui.btnResign.disabled = !playing || (!seated && !L);
  ui.btnRematch.classList.toggle('hidden', !finished);
  ui.btnRematch.disabled = Boolean(room && room.seats && seatedCount(room) < 2 && !hasBotSeat(room));
}

function seatedCount(room) {
  return (room.seats.red ? 1 : 0) + (room.seats.black ? 1 : 0);
}

function hasBotSeat(room) {
  return Boolean((room.seats.red && room.seats.red.isBot) || (room.seats.black && room.seats.black.isBot));
}

function updateRequestBanner() {
  const room = state.room;
  if (state.mode !== 'room' || !room || room.phase !== 'playing' || room.status !== 'playing') {
    ui.requestBanner.classList.add('hidden');
    return;
  }
  const oppColor = state.myRole === 'red' ? BLACK : RED;
  let text = null;
  let showActions = false;
  if (room.pendingUndo && room.pendingUndo.byColor === oppColor && oppColor === state.myRole) {
    text = `对方请求悔棋（回到第 ${room.pendingUndo.targetStep} 步）`;
    showActions = true;
  } else if (room.pendingDraw && room.pendingDraw.byColor === oppColor && oppColor === state.myRole) {
    text = '对方提议和棋';
    showActions = true;
  }
  if (text) {
    ui.requestBanner.classList.remove('hidden');
    ui.requestBannerText.textContent = text;
    ui.btnRequestAccept.classList.toggle('hidden', !showActions);
    ui.btnRequestDecline.classList.toggle('hidden', !showActions);
    ui.requestBanner.dataset.kind = room.pendingUndo ? 'undo' : 'draw';
  } else {
    ui.requestBanner.classList.add('hidden');
  }
}

function updateResultOverlay(room, force = false) {
  if (!room || room.status !== 'finished') {
    ui.resultOverlay.classList.add('hidden');
    return;
  }
  if (!force && ui.resultOverlay.classList.contains('hidden') === false) return;
  const mySide = state.mode === 'local' ? (state.local ? state.local.playerSide : RED) : state.myRole;
  const winner = room.winner;
  const isDraw = winner === 'draw';
  const iWon = !isDraw && winner === mySide;
  const twoPlayerLocal = state.mode === 'local' && state.local && state.local.mode === '2p';

  ui.resultSeal.classList.remove('win', 'draw');
  if (isDraw) ui.resultSeal.classList.add('draw');
  else if (iWon || twoPlayerLocal) ui.resultSeal.classList.add('win');
  ui.resultSeal.textContent = isDraw ? '和' : twoPlayerLocal ? '终' : iWon ? '胜' : '负';
  ui.resultTitle.textContent = isDraw
    ? '握手言和'
    : twoPlayerLocal
      ? `${winner === RED ? '红方' : '黑方'}获胜`
      : iWon
        ? '棋高一着，您赢了'
        : '惜败，再战一局？';
  ui.resultDesc.textContent = REASON_LABELS[room.reason] || '';
  const s = room.scores || { red: 0, black: 0, draws: 0 };
  ui.resultScore.textContent = `比分 红方 ${s.red} : ${s.black} 黑方 · 和棋 ${s.draws}`;
  ui.btnRematch2.textContent = state.mode === 'local' ? '再开一局' : '再来一局（换先）';
  ui.resultOverlay.classList.remove('hidden');
}

/* ---------------- 计时器 ---------------- */

setInterval(() => {
  const room = state.mode === 'room' ? state.room : null;
  if (!room || room.phase !== 'playing' || room.status !== 'playing' || !room.turnDeadline) {
    ui.seatTopTimer.classList.remove('on', 'urgent');
    ui.seatBottomTimer.classList.remove('on', 'urgent');
    return;
  }
  const remainMs = room.turnDeadline - (Date.now() + state.serverOffset);
  const remain = Math.max(0, Math.ceil(remainMs / 1000));
  const activeColor = room.currentTurn;
  const els = seatEls(activeColor);
  const other = seatEls(oppositeColor(activeColor));
  other.timer.classList.remove('on', 'urgent');
  els.timer.classList.add('on');
  els.timer.classList.toggle('urgent', remain <= 10);
  els.timer.textContent = `${remain}s`;
}, 300);

/* ---------------- 本地模式（人机 / 双人同屏） ---------------- */

function startLocalGame(mode) {
  stopLocalGame();
  stopReplay();
  const level = ui.selectAiLevel.value;
  const playerSide = ui.selectAiSide.value === 'black' ? BLACK : RED;
  state.mode = 'local';
  state.local = {
    mode,
    level,
    playerSide,
    botName: BOT_DISPLAY_NAMES[Math.floor(Math.random() * BOT_DISPLAY_NAMES.length)],
    game: createXqGame(),
    aiTimer: null,
    thinking: false,
  };
  state.room = null;
  state.myRole = 'spectator';
  state.mirror = { board: state.local.game.board.map((r) => r.slice()), step: 0, round: 1, pieces: new Map() };
  state.prevStatus = 'playing';
  state.prevInCheck = false;
  state.view = 'table';
  ui.lobby.classList.add('hidden');
  ui.table.classList.remove('hidden');
  ui.btnBackLobby.classList.remove('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.resultOverlay.classList.add('hidden');
  setConnStatus('off');
  ui.connIndicator.classList.add('hidden');
  renderPieces(state.mirror.board);
  renderSeats();
  renderTrays();
  renderMoveList();
  updateActionButtons();
  updateRequestBanner();
  requestAnimationFrame(fitBoard);
  maybeLocalAiTurn();
}

function stopLocalGame() {
  if (state.local && state.local.aiTimer) clearTimeout(state.local.aiTimer);
  state.local = null;
}

function applyLocalMove(move) {
  const L = state.local;
  if (!L || L.game.status !== 'playing') return;
  const res = xqMakeMove(L.game, move.from, move.to);
  if (!res.ok) {
    toast(moveTextOfError(res.error), 'error');
    xqAudio.play('error');
    return;
  }
  const metaMove = {
    from: move.from,
    to: move.to,
    capture: res.capture,
    piece: L.game.moveList[L.game.moveList.length - 1].piece,
  };
  animateMoveVisual(metaMove);
  // 检查特效（本地直接由引擎给出）
  if (res.givesCheck && !res.finished && settings.fx) {
    setTimeout(() => {
      playStamp(ui.overlayFx, '将军', 'red');
      vignetteBurst(ui.overlayFx);
      shakeScene(ui.scene, false);
      xqAudio.play('check');
    }, 360);
    state.prevInCheck = true;
  } else {
    state.prevInCheck = res.givesCheck;
  }
  renderSeats();
  renderTrays();
  renderMoveList();
  updateActionButtons();
  if (res.finished) {
    state.room = null;
    onLocalFinished(res);
  } else {
    maybeLocalAiTurn();
  }
}

function onLocalFinished(res) {
  const L = state.local;
  state.room = {
    status: 'finished',
    winner: res.winner,
    reason: res.reason,
    scores: { red: 0, black: 0, draws: 0 },
    seats: L ? { red: null, black: null } : null,
    moves: L.game.moveList,
    currentTurn: L.game.turn,
    inCheck: false,
    roundNumber: 1,
    code: null,
    myRole: 'spectator',
  };
  const winner = res.winner;
  const isDraw = winner === 'draw';
  const iWon = !isDraw && winner === L.playerSide;
  if (settings.fx) {
    if (res.reason === 'checkmate') playStamp(ui.overlayFx, '绝杀', 'gold');
    playStamp(ui.overlayFx, isDraw ? '和棋' : iWon ? '胜利' : '惜败', isDraw ? 'dark' : iWon ? 'gold' : 'red');
    if (iWon || L.mode === '2p') confettiBurst(ui.overlayFx);
    shakeScene(ui.scene, res.reason === 'checkmate');
  }
  xqAudio.play(isDraw ? 'draw' : iWon || L.mode === '2p' ? 'win' : 'lose');
  setTimeout(() => {
    updateResultOverlay({
      status: 'finished',
      winner,
      reason: res.reason,
      scores: { red: 0, black: 0, draws: 0 },
    }, true);
  }, 1000);
  renderSeats();
  updateActionButtons();
}

function maybeLocalAiTurn() {
  const L = state.local;
  if (!L || L.mode !== 'ai' || L.game.status !== 'playing') return;
  if (L.game.turn === L.playerSide) return;
  L.thinking = true;
  renderSeats();
  L.aiTimer = setTimeout(() => {
    if (!state.local || state.local !== L || L.game.status !== 'playing' || L.game.turn === L.playerSide) {
      if (L) L.thinking = false;
      return;
    }
    const mv = findBestMove(L.game.board, L.game.turn, L.level);
    L.thinking = false;
    if (mv) applyLocalMove(mv);
    else renderSeats();
  }, 420 + Math.floor(Math.random() * 500));
}

function localUndo() {
  const L = state.local;
  if (!L || L.game.status !== 'playing' || !L.game.moveList.length) return;
  const turnOf = (len) => (len % 2 === 0 ? RED : BLACK);
  let popped = 0;
  do {
    const m = L.game.moveList.pop();
    if (!m) break;
    unmakeMove(L.game.board, m.from, m.to, m.capture);
    popped += 1;
  } while (
    L.mode === 'ai' &&
    L.game.moveList.length > 0 &&
    turnOf(L.game.moveList.length) !== L.playerSide
  );
  xqRebuildDerived(L.game);
  L.thinking = false;
  if (L.aiTimer) clearTimeout(L.aiTimer);
  state.mirror.board = L.game.board.map((r) => r.slice());
  state.mirror.step = L.game.moveList.length;
  renderPieces(state.mirror.board);
  renderSeats();
  renderTrays();
  renderMoveList();
  updateActionButtons();
  ui.resultOverlay.classList.add('hidden');
  toast('已悔棋', 'success');
}

function moveTextOfError(err) {
  return {
    FINISHED: '对局已结束',
    NO_PIECE: '所选位置没有棋子',
    NOT_YOUR_TURN: '当前尚未轮到您走子',
    ILLEGAL_MOVE: '不合法的走法',
  }[err] || '操作失败';
}

/* ---------------- 复盘 ---------------- */

function enterReplay() {
  const moves = state.room ? state.room.moves : state.local ? state.local.game.moveList : [];
  if (!moves.length) return;
  stopReplayKeepBoard();
  state.replay.on = true;
  ui.replayBar.classList.remove('hidden');
  ui.resultOverlay.classList.add('hidden');
  replayStepTo(0);
}

function stopReplayKeepBoard() {
  if (state.replay.timer) clearInterval(state.replay.timer);
  state.replay.timer = null;
}

function stopReplay() {
  stopReplayKeepBoard();
  state.replay.on = false;
  state.replay.idx = 0;
  ui.replayBar.classList.add('hidden');
}

function replayBoardAt(k) {
  const moves = state.room ? state.room.moves : state.local ? state.local.game.moveList : [];
  const board = createBoard();
  for (let i = 0; i < k && i < moves.length; i += 1) {
    makeMove(board, moves[i].from, moves[i].to);
  }
  return board;
}

function replayStepTo(k) {
  const moves = state.room ? state.room.moves : state.local ? state.local.game.moveList : [];
  const idx = Math.max(0, Math.min(k, moves.length));
  state.replay.idx = idx;
  state.mirror.board = replayBoardAt(idx);
  renderPieces(state.mirror.board);
  ui.replayProgress.textContent = `${idx} / ${moves.length}`;
  if (idx > 0) {
    const m = moves[idx - 1];
    xqAudio.play(m.capture ? 'capture' : 'move');
  }
}

function toggleReplayPlay() {
  if (state.replay.timer) {
    stopReplayKeepBoard();
    ui.btnReplayPlay.textContent = '▶ 自动';
    return;
  }
  ui.btnReplayPlay.textContent = '⏸ 暂停';
  state.replay.timer = setInterval(() => {
    const moves = state.room ? state.room.moves : state.local ? state.local.game.moveList : [];
    if (state.replay.idx >= moves.length) {
      stopReplayKeepBoard();
      ui.btnReplayPlay.textContent = '▶ 自动';
      return;
    }
    replayStepTo(state.replay.idx + 1);
  }, 850);
}

function exitReplay() {
  stopReplay();
  if (state.mirror.board) renderPieces(state.mirror.board);
  updateResultOverlay(state.mode === 'room' ? state.room : localResultRoom(), true);
}

function localResultRoom() {
  const L = state.local;
  if (!L) return null;
  return {
    status: L.game.status,
    winner: L.game.winner,
    reason: L.game.reason,
    scores: { red: 0, black: 0, draws: 0 },
  };
}

/* ---------------- 连接层（WS / SSE / action） ---------------- */

function sendMsg(payload) {
  const full = { ...payload, playerToken: state.token };
  if (state.transport === 'sse') {
    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(full),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d && Array.isArray(d.events)) d.events.forEach((evt) => handleMessage(evt));
      })
      .catch(() => toast('连接失败，请重试', 'error'));
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket_OPEN) {
    state.ws.send(JSON.stringify(full));
  }
}

const WebSocket_OPEN = 1;

function ensureTransport(onOpen) {
  if (state.transport === 'sse') {
    startSse(onOpen);
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket_OPEN) {
    onOpen?.();
    return;
  }
  if (onOpen) state.pendingAction = onOpen;
  if (state.ws && state.ws.readyState === 0) return;

  clearTimeout(state.wsFallbackTimer);
  let ws;
  try {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
  } catch {
    startSse();
    return;
  }
  state.ws = ws;
  let switched = false;
  const fallback = () => {
    if (switched || state.wsEverOpened) return;
    switched = true;
    startSse();
  };
  state.wsFallbackTimer = setTimeout(fallback, 1100);

  ws.addEventListener('open', () => {
    if (switched) {
      ws.close();
      return;
    }
    clearTimeout(state.wsFallbackTimer);
    state.wsEverOpened = true;
    setConnStatus('connected');
    clearInterval(state.pingTimer);
    state.pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket_OPEN) ws.send(JSON.stringify({ type: 'ping' }));
    }, 15000);
    if (state.pendingAction) {
      const act = state.pendingAction;
      state.pendingAction = null;
      act();
    } else if (state.roomCode) {
      sendMsg({ type: 'xq_join_room', code: state.roomCode, name: getNickname() });
    }
  });
  ws.addEventListener('message', (e) => {
    try {
      handleMessage(JSON.parse(e.data));
    } catch {
      /* ignore */
    }
  });
  ws.addEventListener('close', () => {
    clearTimeout(state.wsFallbackTimer);
    if (!state.wsEverOpened) {
      fallback();
      return;
    }
    if (state.roomCode) setConnStatus('reconnecting');
  });
  ws.addEventListener('error', () => {
    if (!state.wsEverOpened) fallback();
  });
}

function startSse(onOpen) {
  state.transport = 'sse';
  clearTimeout(state.wsFallbackTimer);
  clearInterval(state.pingTimer);
  if (state.ws) {
    try {
      state.ws.onclose = null;
      state.ws.onerror = null;
      state.ws.close();
    } catch {
      /* ignore */
    }
    state.ws = null;
  }
  if (!state.es || state.es.readyState === 2) {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(state.token || 'anon')}`);
    state.es = es;
    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'sse_ready') {
          setConnStatus('connected');
          if (state.roomCode) {
            fetch('/api/action', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ type: 'xq_join_room', playerToken: state.token, code: state.roomCode, name: getNickname() }),
            })
              .then((r) => r.json())
              .then((d) => {
                if (d && Array.isArray(d.events)) d.events.forEach((evt) => handleMessage(evt));
              })
              .catch(() => {});
          }
          return;
        }
        handleMessage(msg);
      } catch {
        /* ignore */
      }
    };
    es.onerror = () => {
      if (state.roomCode) setConnStatus('reconnecting');
    };
  }
  if (onOpen) Promise.resolve().then(() => onOpen());
  else if (state.pendingAction) {
    const act = state.pendingAction;
    state.pendingAction = null;
    Promise.resolve().then(() => act());
  }
}

function handleMessage(msg) {
  switch (msg.type) {
    case 'xq_room_joined': {
      state.token = msg.playerToken || state.token;
      sessionStorage.setItem('yayin_xq_token', state.token);
      syncFromServer(msg.state);
      break;
    }
    case 'xq_state': {
      syncFromServer(msg.state, msg.meta || null);
      break;
    }
    case 'xq_chat_message': {
      appendChatMessage(msg.message);
      break;
    }
    case 'xq_error': {
      toast(msg.message || '操作失败', 'error');
      if (msg.code === 'ROOM_NOT_FOUND') {
        sessionStorage.removeItem('yayin_xq_last_room');
        backToLobby();
      }
      break;
    }
    case 'xq_left': {
      break;
    }
    case 'error': {
      toast(msg.message || '操作失败', 'error');
      break;
    }
    default:
      break;
  }
}

/* ---------------- 入口动作 ---------------- */

function joinRoom(code) {
  const clean = extractRoomCode(code);
  if (clean.length < 4) {
    toast('请输入有效的六位房号', 'error');
    return;
  }
  setNickname(ui.inputNickname.value);
  ensureTransport(() => {
    sendMsg({ type: 'xq_join_room', code: clean, name: getNickname() });
  });
}

function createRoom() {
  setNickname(ui.inputNickname.value);
  ensureTransport(() => {
    sendMsg({
      type: 'xq_create_room',
      name: getNickname(),
      colorPref: ui.selectColor.value,
      turnTime: Number(ui.selectTime.value) || 0,
    });
  });
}

function doRematch() {
  if (state.mode === 'local') {
    const L = state.local;
    startLocalGame(L ? L.mode : 'ai');
    return;
  }
  sendMsg({ type: 'xq_request_rematch' });
}

/* ---------------- 棋盘尺寸自适应 ---------------- */

function fitBoard() {
  if (state.view !== 'table') return;
  const wrap = ui.scene.parentElement;
  if (!wrap) return;
  const availW = Math.max(240, wrap.clientWidth - 12);
  const availH = Math.max(280, window.innerHeight - 210);
  const byW = availW / 9.0;
  const byH = availH / 10.2;
  const u = Math.max(30, Math.min(76, Math.floor(Math.min(byW, byH))));
  ui.scene.style.setProperty('--xq-u', `${u}px`);
}

window.addEventListener('resize', () => {
  fitBoard();
  if (state.mirror.board) renderPieces(state.mirror.board);
});

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  // 大厅
  ui.btnRandomNick.addEventListener('click', () => {
    ui.inputNickname.value = NICK_NAMES[Math.floor(Math.random() * NICK_NAMES.length)];
  });
  ui.btnCreateRoom.addEventListener('click', createRoom);
  ui.btnJoinRoom.addEventListener('click', () => joinRoom(ui.inputRoomCode.value));
  ui.inputRoomCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoom(ui.inputRoomCode.value);
  });
  ui.btnStartAi.addEventListener('click', () => {
    setNickname(ui.inputNickname.value);
    startLocalGame('ai');
  });
  ui.btnLocal2p.addEventListener('click', () => {
    setNickname(ui.inputNickname.value);
    startLocalGame('2p');
  });
  ui.btnInviteDismiss.addEventListener('click', () => {
    state.inviteDismissed = true;
    ui.inviteBanner.classList.add('hidden');
  });

  // 头部
  ui.btnBackLobby.addEventListener('click', () => backToLobby({ leftRoom: state.mode === 'room' }));
  ui.btnSound.addEventListener('click', () => {
    settings.sound = !settings.sound;
    saveSettings();
    xqAudio.setEnabled(settings.sound);
    ui.btnSound.classList.toggle('active', settings.sound);
    toast(settings.sound ? '音效已开启' : '音效已关闭', 'success');
  });
  ui.btnRules.addEventListener('click', () => ui.rulesModal.classList.remove('hidden'));
  ui.btnCloseRules.addEventListener('click', () => ui.rulesModal.classList.add('hidden'));
  ui.rulesModal.addEventListener('click', (e) => {
    if (e.target === ui.rulesModal) ui.rulesModal.classList.add('hidden');
  });
  ui.btnSettings.addEventListener('click', () => {
    ui.toggleFx.checked = settings.fx;
    ui.toggleSound.checked = settings.sound;
    ui.settingsModal.classList.remove('hidden');
  });
  ui.btnCloseSettings.addEventListener('click', () => ui.settingsModal.classList.add('hidden'));
  ui.settingsModal.addEventListener('click', (e) => {
    if (e.target === ui.settingsModal) ui.settingsModal.classList.add('hidden');
  });
  ui.toggleFx.addEventListener('change', () => {
    settings.fx = ui.toggleFx.checked;
    saveSettings();
  });
  ui.toggleSound.addEventListener('change', () => {
    settings.sound = ui.toggleSound.checked;
    saveSettings();
    xqAudio.setEnabled(settings.sound);
    ui.btnSound.classList.toggle('active', settings.sound);
  });

  // 房号复制 / 邀请
  ui.btnCopyCode.addEventListener('click', () => {
    if (state.roomCode) copyText(state.roomCode, '房号已复制');
  });
  ui.btnCopyLink.addEventListener('click', () => {
    if (!state.roomCode) return;
    copyText(`${location.origin}/?room=${state.roomCode}`, '邀请链接已复制');
  });

  // 操作
  ui.btnAddBot.addEventListener('click', () => sendMsg({ type: 'xq_add_bot' }));
  ui.btnUndo.addEventListener('click', () => {
    if (state.mode === 'local') localUndo();
    else sendMsg({ type: 'xq_request_undo' });
  });
  ui.btnDraw.addEventListener('click', () => sendMsg({ type: 'xq_offer_draw' }));
  ui.btnResign.addEventListener('click', () => {
    if (state.mode === 'local') {
      const L = state.local;
      if (!L || L.game.status !== 'playing') return;
      const loser = L.mode === 'ai' ? L.playerSide : L.game.turn;
      L.game.status = 'finished';
      L.game.winner = oppositeColor(loser);
      L.game.reason = 'resign';
      onLocalFinished({ winner: L.game.winner, reason: 'resign', finished: true });
      return;
    }
    sendMsg({ type: 'xq_resign' });
  });
  ui.btnRematch.addEventListener('click', doRematch);
  ui.btnRematch2.addEventListener('click', doRematch);
  ui.btnReview.addEventListener('click', enterReplay);
  ui.btnResultHall.addEventListener('click', () => backToLobby({ leftRoom: state.mode === 'room' }));

  // 请求横幅
  ui.btnRequestAccept.addEventListener('click', () => {
    const kind = ui.requestBanner.dataset.kind;
    sendMsg({ type: kind === 'undo' ? 'xq_respond_undo' : 'xq_respond_draw', accept: true });
    ui.requestBanner.classList.add('hidden');
  });
  ui.btnRequestDecline.addEventListener('click', () => {
    const kind = ui.requestBanner.dataset.kind;
    sendMsg({ type: kind === 'undo' ? 'xq_respond_undo' : 'xq_respond_draw', accept: false });
    ui.requestBanner.classList.add('hidden');
  });

  // 聊天
  const sendChat = (text) => {
    const t = String(text || '').trim();
    if (!t) return;
    if (state.mode === 'local') {
      appendChatMessage({ type: 'chat', sender: getNickname(), text: t, token: state.token });
      ui.chatInput.value = '';
      return;
    }
    sendMsg({ type: 'xq_chat', text: t });
    ui.chatInput.value = '';
  };
  ui.btnChatSend.addEventListener('click', () => sendChat(ui.chatInput.value));
  ui.chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChat(ui.chatInput.value);
  });
  for (const chip of document.querySelectorAll('.chat-chip')) {
    chip.addEventListener('click', () => sendChat(chip.dataset.text));
  }

  // 复盘
  ui.btnReplayExit.addEventListener('click', exitReplay);
  ui.btnReplayFirst.addEventListener('click', () => replayStepTo(0));
  ui.btnReplayPrev.addEventListener('click', () => replayStepTo(state.replay.idx - 1));
  ui.btnReplayNext.addEventListener('click', () => replayStepTo(state.replay.idx + 1));
  ui.btnReplayLast.addEventListener('click', () => {
    const moves = state.room ? state.room.moves : state.local ? state.local.game.moveList : [];
    replayStepTo(moves.length);
  });
  ui.btnReplayPlay.addEventListener('click', toggleReplayPlay);

  // 点击空白处取消选子
  ui.plane.addEventListener('click', (e) => {
    if (e.target === ui.plane || e.target.classList.contains('xq-board-svg')) clearSelection();
  });
}

/* ---------------- 初始化 ---------------- */

function showInviteBannerIfAny() {
  if (state.pendingJoinRoom && state.pendingJoinRoom.length >= 4 && !state.inviteDismissed) {
    ui.inviteRoomCode.textContent = state.pendingJoinRoom;
    ui.inviteBanner.classList.remove('hidden');
  }
}

function init() {
  buildBoardSvg();
  bindEvents();
  ui.inputNickname.value = getNickname();
  xqAudio.setEnabled(settings.sound);
  ui.btnSound.classList.toggle('active', settings.sound);
  fitBoard();
  showInviteBannerIfAny();
  setConnStatus('connected');
  ui.connIndicator.classList.add('hidden');

  // 邀请链接 / 断线恢复：连接建立后自动进房
  if (state.pendingJoinRoom) {
    ensureTransport(() => {
      joinRoom(state.pendingJoinRoom);
    });
  }
}

init();
