import {
  BOARD_SIZE,
  EMPTY,
  BLACK,
  WHITE,
  createBoard,
  checkWin,
  checkForbidden,
  getForbiddenReasonLabel,
  formatCoord,
  oppositeColor,
  computeAiMove,
} from './gomoku-engine.js';
import { GomokuBoardCanvas } from './board-canvas.js';
import { soundEngine } from './audio.js';

const POETIC_NAMES = [
  '青衫客',
  '听风者',
  '松间月',
  '煮雪人',
  '云山客',
  '竹溪友',
  '临水弈',
  '白鹭洲',
  '秋水心',
  '疏影客',
  '望舒',
  '墨痕',
  '清风子',
  '砚边客',
];

function randomName() {
  return POETIC_NAMES[Math.floor(Math.random() * POETIC_NAMES.length)];
}

function generateClientToken() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return 'tok_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getOrCreatePlayerToken() {
  let tok = sessionStorage.getItem('yayin_player_token');
  if (!tok) {
    tok = generateClientToken();
    sessionStorage.setItem('yayin_player_token', tok);
  }
  return tok;
}

function extractRoomCode(raw) {
  if (!raw) return '';
  const trimmed = raw.trim();
  const matchUrl = trimmed.match(/[?&]room=([A-Za-z0-9]{4,8})/i);
  if (matchUrl) return matchUrl[1].toUpperCase();
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

// ============================================================
// DOM References
// ============================================================
const $ = (id) => document.getElementById(id);

const ui = {
  lobbyView: $('lobby-view'),
  roomView: $('room-view'),
  linkBackHall: $('link-back-hall'),
  btnBackLobby: $('btn-back-lobby'),
  roomHeaderInfo: $('room-header-info'),
  headerRoomCode: $('header-room-code'),
  headerRuleTag: $('header-rule-tag'),
  headerTimerTag: $('header-timer-tag'),
  headerSpectatorTag: $('header-spectator-tag'),
  btnCopyCode: $('btn-copy-code'),
  btnCopyLink: $('btn-copy-link'),
  connIndicator: $('conn-indicator'),
  connText: $('conn-text'),
  btnRules: $('btn-rules'),
  btnCloseRules: $('btn-close-rules'),
  rulesModal: $('rules-modal'),
  btnSound: $('btn-sound'),
  iconSoundOn: $('icon-sound-on'),
  iconSoundOff: $('icon-sound-off'),

  // Lobby
  previewCanvas: $('preview-board-canvas'),
  inviteBanner: $('invite-banner'),
  inviteRoomCode: $('invite-room-code'),
  inviteRoomMeta: $('invite-room-meta'),
  btnInviteDismiss: $('btn-invite-dismiss'),
  inputNickname: $('input-nickname'),
  btnRandomName: $('btn-random-name'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  joinHint: $('join-hint'),
  btnCreateRoom: $('btn-create-room'),
  btnStartAi: $('btn-start-ai'),
  selectAiLevel: $('select-ai-level'),
  btnStartHotseat: $('btn-start-hotseat'),

  // Room
  gameCanvas: $('game-board-canvas'),
  boardWaitingBanner: $('board-waiting-banner'),
  bannerRoomCode: $('banner-room-code'),
  btnBannerCopy: $('btn-banner-copy'),
  toggleCoords: $('toggle-coords'),
  toggleNumbers: $('toggle-numbers'),
  toolbarLastMove: $('toolbar-last-move'),

  // Replay
  replayBar: $('replay-bar'),
  btnReplayFirst: $('btn-replay-first'),
  btnReplayPrev: $('btn-replay-prev'),
  btnReplayNext: $('btn-replay-next'),
  btnReplayLast: $('btn-replay-last'),
  replaySlider: $('replay-slider'),
  replayLabel: $('replay-label'),
  btnReplayExit: $('btn-replay-exit'),

  // Side panel
  roundLabel: $('round-label'),
  scoreSummary: $('score-summary'),
  cardBlack: $('card-black'),
  cardWhite: $('card-white'),
  nameBlack: $('name-black'),
  nameWhite: $('name-white'),
  meBlack: $('me-black'),
  meWhite: $('me-white'),
  hostBlack: $('host-black'),
  hostWhite: $('host-white'),
  statusBlack: $('status-black'),
  statusWhite: $('status-white'),
  movesBlack: $('moves-black'),
  movesWhite: $('moves-white'),
  clockBlack: $('clock-black'),
  clockWhite: $('clock-white'),

  statusCallout: $('status-callout'),
  calloutTitle: $('callout-title'),
  calloutSub: $('callout-sub'),

  requestCard: $('request-card'),
  requestText: $('request-text'),
  requestActions: $('request-actions'),
  btnRequestAccept: $('btn-request-accept'),
  btnRequestDecline: $('btn-request-decline'),

  btnSwapColor: $('btn-swap-color'),
  btnUndo: $('btn-undo'),
  btnDraw: $('btn-draw'),
  btnResign: $('btn-resign'),
  btnTakeSeat: $('btn-take-seat'),
  btnRematch: $('btn-rematch'),
  btnEnterReplay: $('btn-enter-replay'),

  localModeBar: $('local-mode-bar'),
  localModeLabel: $('local-mode-label'),
  localRuleBadge: $('local-rule-badge'),
  inGameAiLevel: $('in-game-ai-level'),

  chatPanel: $('chat-panel'),
  chatMessages: $('chat-messages'),
  quickPhrases: $('quick-phrases'),
  chatForm: $('chat-form'),
  inputChat: $('input-chat'),

  toastContainer: $('toast-container'),
};

// ============================================================
// App State
// ============================================================
const state = {
  mode: 'lobby', // 'lobby' | 'online' | 'ai' | 'hotseat'
  playerToken: getOrCreatePlayerToken(),
  nickname: localStorage.getItem('yayin_nickname') || randomName(),

  // Lobby options
  selectedRule: 'standard',
  selectedTimer: 60,
  selectedColor: 'black',

  // Online real-time transport state (WebSocket primary, SSE+POST fallback)
  transport: 'ws', // 'ws' | 'sse'
  ws: null,
  wsConnected: false,
  wsEverOpened: false,
  wsFallbackTimer: null,
  eventSource: null,
  sseConnected: false,
  reconnectTimer: null,
  reconnectAttempts: 0,
  pendingWsAction: null,
  currentRoomCode: null,
  roomState: null,
  serverTimeOffsetMs: 0,
  pingInterval: null,
  lastTickSecond: null,

  // Local mode state (AI / hotseat)
  local: null,

  // Shared UI transient state
  replayActive: false,
  replayIndex: 0,
  resignConfirmUntil: 0,
  resignConfirmTimer: null,
  clockTimer: null,
  lastRenderedMoveCount: 0,
  lastRenderedPhase: null,
};

// Initialize sound icons & nickname
function updateSoundUI() {
  const muted = soundEngine.isMuted();
  ui.iconSoundOn.classList.toggle('hidden', muted);
  ui.iconSoundOff.classList.toggle('hidden', !muted);
}

ui.inputNickname.value = state.nickname;
updateSoundUI();

// Toast notifications
function showToast(message, variant = 'info', duration = 2600) {
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.textContent = message;
  ui.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.25s, transform 0.25s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(-6px)';
    setTimeout(() => el.remove(), 260);
  }, duration);
}

async function copyText(text, successMsg) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg, 'success');
  } catch {
    showToast('复制失败，请手动选中复制', 'error');
  }
}

// ============================================================
// Board Renderers
// ============================================================
const previewBoard = new GomokuBoardCanvas(ui.previewCanvas, {
  interactive: false,
  showCoords: false,
  showMoveNumbers: false,
});

// Classic decorative opening showcase (花月局)
function renderLobbyShowcase() {
  const b = createBoard();
  const demoMoves = [
    [7, 7, BLACK],
    [6, 7, WHITE],
    [6, 8, BLACK],
    [8, 6, WHITE],
    [7, 8, BLACK],
    [8, 8, WHITE],
    [5, 8, BLACK],
    [4, 8, WHITE],
    [7, 6, BLACK],
    [7, 9, WHITE],
    [6, 6, BLACK],
    [5, 7, WHITE],
    [6, 5, BLACK],
  ];
  const moves = demoMoves.map(([r, c, color], i) => {
    b[r][c] = color;
    return { r, c, color, step: i + 1 };
  });
  previewBoard.setState({
    board: b,
    moves,
    winLine: [],
    turnColor: WHITE,
    canPlace: false,
    rule: 'standard',
  });
}
renderLobbyShowcase();

const gameBoard = new GomokuBoardCanvas(ui.gameCanvas, {
  interactive: true,
  showCoords: ui.toggleCoords.checked,
  showMoveNumbers: ui.toggleNumbers.checked,
  onIntersectionClick: handleBoardClick,
});

// ============================================================
// URL / Room Discovery
// ============================================================
function updateUrlRoomParam(code) {
  const url = new URL(window.location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  window.history.replaceState({}, '', url.toString());
}

async function checkRoomPreview(code) {
  const clean = extractRoomCode(code);
  if (clean.length < 4) {
    ui.joinHint.textContent = '';
    ui.joinHint.className = 'field-hint';
    return null;
  }
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(clean)}`);
    if (!res.ok) {
      ui.joinHint.textContent = '未找到该房间，请核对房号';
      ui.joinHint.className = 'field-hint error';
      return null;
    }
    const data = await res.json();
    const ruleText = data.rule === 'renju' ? '连珠禁手' : '无禁手';
    const seatText = data.isFull ? '已满（可观战）' : `${data.seatedCount}/2 人等待中`;
    ui.joinHint.textContent = `找到棋室：${ruleText} · ${seatText}`;
    ui.joinHint.className = 'field-hint ok';
    return data;
  } catch {
    return null;
  }
}

async function checkInitialUrlInvite() {
  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get('room');
  if (!roomParam) return;
  const code = extractRoomCode(roomParam);
  if (!code) return;
  ui.inputRoomCode.value = code;

  // Check if this browser tab already belongs to that room (refresh reconnect!)
  const lastRoom = sessionStorage.getItem('yayin_last_room');
  if (lastRoom === code) {
    joinOnlineRoom(code, true);
    return;
  }

  const info = await checkRoomPreview(code);
  if (info) {
    ui.inviteBanner.classList.remove('hidden');
    ui.inviteRoomCode.textContent = info.code;
    const ruleText = info.rule === 'renju' ? '连珠禁手' : '无禁手';
    const timerText = info.turnTime > 0 ? `${info.turnTime}秒/步` : '不限时';
    ui.inviteRoomMeta.textContent = `${ruleText} · ${timerText} · ${info.isFull ? '可观战' : '等待入座'}`;
    ui.btnJoinRoom.textContent = info.isFull ? '进入观战' : '立即入座';
  }
}

// ============================================================
// Dual Real-Time Transport (WebSocket primary, SSE+POST fallback)
// ============================================================
function getWsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function setConnStatus(status) {
  if (state.mode !== 'online') {
    ui.connIndicator.classList.add('hidden');
    return;
  }
  ui.connIndicator.classList.remove('hidden', 'reconnecting', 'disconnected');
  if (status === 'connected') {
    ui.connText.textContent = '已连接';
  } else if (status === 'reconnecting') {
    ui.connIndicator.classList.add('reconnecting');
    ui.connText.textContent = '重连中';
  } else {
    ui.connIndicator.classList.add('disconnected');
    ui.connText.textContent = '已断开';
  }
}

function startSseTransport(onReadyAction) {
  state.transport = 'sse';
  clearTimeout(state.wsFallbackTimer);
  clearInterval(state.pingInterval);
  if (state.ws) {
    try {
      state.ws.onclose = null;
      state.ws.onerror = null;
      state.ws.close();
    } catch {
      // ignore
    }
    state.ws = null;
  }

  if (!state.eventSource || state.eventSource.readyState === EventSource.CLOSED) {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(state.playerToken)}`);
    state.eventSource = es;

    es.onopen = () => {
      state.sseConnected = true;
      state.reconnectAttempts = 0;
      setConnStatus('connected');
    };

    es.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.type === 'sse_ready') {
        state.sseConnected = true;
        if (msg.serverTime) state.serverTimeOffsetMs = msg.serverTime - Date.now();
        setConnStatus('connected');
        return;
      }
      handleWsMessage(msg);
    };

    es.onerror = () => {
      state.sseConnected = false;
      if (state.mode === 'online' && state.currentRoomCode) {
        setConnStatus('reconnecting');
      }
    };
  }

  // Execute queued action immediately via POST /api/action (server buffers direct replies cleanly)
  if (onReadyAction) {
    Promise.resolve().then(() => onReadyAction());
  } else if (state.pendingWsAction) {
    const act = state.pendingWsAction;
    state.pendingWsAction = null;
    Promise.resolve().then(() => act());
  }
}

function ensureSocket(onOpenAction) {
  if (state.transport === 'sse') {
    startSseTransport(onOpenAction);
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    onOpenAction?.();
    return;
  }
  if (onOpenAction) {
    state.pendingWsAction = onOpenAction;
  }
  if (state.ws && state.ws.readyState === WebSocket.CONNECTING) {
    return;
  }

  clearTimeout(state.reconnectTimer);
  clearTimeout(state.wsFallbackTimer);

  let ws;
  try {
    ws = new WebSocket(getWsUrl());
  } catch {
    startSseTransport();
    return;
  }
  state.ws = ws;

  let switched = false;
  const fallbackToSse = () => {
    if (switched || state.wsEverOpened) return;
    switched = true;
    startSseTransport();
  };

  // If WS handshake doesn't complete swiftly (e.g. proxy drops Upgrade), switch seamlessly to SSE
  state.wsFallbackTimer = setTimeout(fallbackToSse, 1200);

  ws.addEventListener('open', () => {
    if (switched) {
      ws.close();
      return;
    }
    clearTimeout(state.wsFallbackTimer);
    state.wsEverOpened = true;
    state.wsConnected = true;
    state.reconnectAttempts = 0;
    setConnStatus('connected');

    clearInterval(state.pingInterval);
    state.pingInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 15_000);

    if (state.pendingWsAction) {
      const action = state.pendingWsAction;
      state.pendingWsAction = null;
      action();
    } else if (state.mode === 'online' && state.currentRoomCode) {
      wsSend({
        type: 'join_room',
        code: state.currentRoomCode,
        playerToken: state.playerToken,
        name: getEffectiveNickname(),
      });
    }
  });

  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleWsMessage(msg);
  });

  ws.addEventListener('close', () => {
    state.wsConnected = false;
    clearInterval(state.pingInterval);
    clearTimeout(state.wsFallbackTimer);
    if (!state.wsEverOpened) {
      fallbackToSse();
      return;
    }
    if (state.mode === 'online' && state.currentRoomCode) {
      setConnStatus('reconnecting');
      const delay = Math.min(8000, 700 * Math.pow(1.6, state.reconnectAttempts));
      state.reconnectAttempts += 1;
      state.reconnectTimer = setTimeout(() => ensureSocket(), delay);
    } else {
      setConnStatus('disconnected');
    }
  });

  ws.addEventListener('error', () => {
    if (!state.wsEverOpened) {
      fallbackToSse();
    }
  });
}

function wsSend(payload) {
  const fullPayload = { ...payload, playerToken: payload.playerToken || state.playerToken };
  if (state.transport === 'sse') {
    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fullPayload),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data && Array.isArray(data.events)) {
          for (const evt of data.events) {
            handleWsMessage(evt);
          }
        }
      })
      .catch(() => {
        showToast('连接棋室失败，请检查网络或刷新重试', 'error');
      });
    return true;
  }

  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(fullPayload));
    return true;
  }
  return false;
}

function getEffectiveNickname() {
  const val = ui.inputNickname.value.trim().slice(0, 16);
  const name = val || state.nickname || randomName();
  state.nickname = name;
  localStorage.setItem('yayin_nickname', name);
  return name;
}

function handleWsMessage(msg) {
  if (msg.type === 'pong') {
    if (msg.serverTime) {
      state.serverTimeOffsetMs = msg.serverTime - Date.now();
    }
    return;
  }

  if (msg.type === 'error') {
    showToast(msg.message || '操作失败', 'error');
    if (msg.code === 'ROOM_NOT_FOUND' && state.mode === 'online') {
      sessionStorage.removeItem('yayin_last_room');
      exitToLobby();
    }
    return;
  }

  if (msg.type === 'forbidden_move') {
    soundEngine.playInvalid();
    showToast(msg.message, 'error', 3400);
    return;
  }

  if (msg.type === 'room_joined') {
    state.mode = 'online';
    state.playerToken = msg.playerToken || state.playerToken;
    sessionStorage.setItem('yayin_player_token', state.playerToken);
    state.currentRoomCode = msg.state.code;
    sessionStorage.setItem('yayin_last_room', msg.state.code);
    state.serverTimeOffsetMs = (msg.state.serverTime || Date.now()) - Date.now();
    state.replayActive = false;
    state.lastRenderedMoveCount = msg.state.moves.length;
    state.lastRenderedPhase = msg.state.phase;
    state.roomState = msg.state;

    updateUrlRoomParam(msg.state.code);
    enterRoomView();
    renderOnlineRoom();
    renderChatMessages(msg.state.chat || []);
    return;
  }

  if (msg.type === 'room_state') {
    const prevState = state.roomState;
    state.roomState = msg.state;
    state.serverTimeOffsetMs = (msg.state.serverTime || Date.now()) - Date.now();
    const meta = msg.meta || {};

    // Sound effects on events
    if (meta.event === 'stone_placed' && meta.move) {
      soundEngine.playStone(meta.move.color === BLACK);
    } else if (meta.event === 'player_joined' || meta.event === 'game_start') {
      soundEngine.playJoin();
      if (meta.event === 'game_start') {
        state.replayActive = false;
        showToast(`第 ${msg.state.roundNumber} 局开始！`, 'success');
      }
    } else if (meta.event === 'game_over') {
      const won = msg.state.myColor && msg.state.winner === msg.state.myColor;
      if (won) soundEngine.playWin();
      else soundEngine.playLoseOrDraw();
    } else if (meta.event === 'undo_requested' && meta.byColor !== msg.state.myColor) {
      showToast('对方请求悔棋，请在右侧选择是否同意', 'info');
    } else if (meta.event === 'draw_offered' && meta.byColor !== msg.state.myColor) {
      showToast('对方提议和棋，请在右侧选择是否同意', 'info');
    } else if (meta.event === 'undo_accepted') {
      showToast('已同意悔棋', 'success');
    } else if (meta.event === 'undo_declined') {
      showToast('悔棋请求被婉拒', 'info');
    } else if (meta.event === 'draw_declined') {
      showToast('对方选择继续对局', 'info');
    }

    if (prevState && prevState.moves.length !== msg.state.moves.length && state.replayActive) {
      state.replayActive = false;
    }

    renderOnlineRoom(meta.event === 'stone_placed');
    if (msg.state.chat) {
      renderChatMessages(msg.state.chat);
    }
    return;
  }

  if (msg.type === 'chat_message' && msg.message) {
    if (state.roomState) {
      state.roomState.chat = [...(state.roomState.chat || []), msg.message];
    }
    appendChatMessage(msg.message);
    return;
  }

  if (msg.type === 'left_room') {
    state.roomState = null;
    state.currentRoomCode = null;
    sessionStorage.removeItem('yayin_last_room');
  }
}

function createOnlineRoom() {
  const name = getEffectiveNickname();
  ensureSocket(() => {
    wsSend({
      type: 'create_room',
      name,
      playerToken: state.playerToken,
      rule: state.selectedRule,
      turnTime: state.selectedTimer,
      colorPref: state.selectedColor,
    });
  });
}

function joinOnlineRoom(rawCode, silent = false) {
  const code = extractRoomCode(rawCode);
  if (code.length < 4) {
    if (!silent) {
      ui.joinHint.textContent = '请输入有效的六位房号';
      ui.joinHint.className = 'field-hint error';
      ui.inputRoomCode.focus();
    }
    return;
  }
  const name = getEffectiveNickname();
  ensureSocket(() => {
    wsSend({
      type: 'join_room',
      code,
      name,
      playerToken: state.playerToken,
    });
  });
}

// ============================================================
// Local Modes (AI & Hotseat)
// ============================================================
function startLocalMode(modeType) {
  const rule = state.selectedRule;
  const aiLevel = ui.selectAiLevel.value;
  ui.inGameAiLevel.value = aiLevel;
  const playerColor =
    state.selectedColor === 'random'
      ? Math.random() < 0.5
        ? BLACK
        : WHITE
      : state.selectedColor === 'white'
        ? WHITE
        : BLACK;

  state.mode = modeType;
  state.currentRoomCode = null;
  state.roomState = null;
  state.replayActive = false;
  updateUrlRoomParam(null);

  const myName = getEffectiveNickname();
  const levelLabel = aiLevel === 'hard' ? '精通' : aiLevel === 'easy' ? '初学' : '进阶';

  state.local = {
    type: modeType, // 'ai' | 'hotseat'
    rule,
    aiLevel,
    humanColor: modeType === 'ai' ? playerColor : null,
    aiColor: modeType === 'ai' ? oppositeColor(playerColor) : null,
    board: createBoard(),
    moves: [],
    currentTurn: BLACK,
    phase: 'playing',
    winner: EMPTY,
    winLine: [],
    finishReason: null,
    roundNumber: 1,
    scores: { [BLACK]: 0, [WHITE]: 0, draws: 0 },
    aiThinking: false,
    aiTimer: null,
    names: {
      [BLACK]:
        modeType === 'ai'
          ? playerColor === BLACK
            ? myName
            : `棋灵（${levelLabel}）`
          : '黑方棋友',
      [WHITE]:
        modeType === 'ai'
          ? playerColor === WHITE
            ? myName
            : `棋灵（${levelLabel}）`
          : '白方棋友',
    },
  };

  enterRoomView();
  renderLocalRoom(false);

  if (modeType === 'ai' && state.local.aiColor === BLACK) {
    scheduleAiMove();
  }
}

function scheduleAiMove() {
  const g = state.local;
  if (!g || g.type !== 'ai' || g.phase !== 'playing' || g.currentTurn !== g.aiColor) return;
  g.aiThinking = true;
  renderLocalRoom(false);
  clearTimeout(g.aiTimer);
  g.aiTimer = setTimeout(() => {
    if (!state.local || state.local.phase !== 'playing') return;
    const move = computeAiMove(g.board, g.aiColor, g.rule, g.aiLevel);
    g.aiThinking = false;
    if (move) {
      applyLocalMove(move.r, move.c);
    }
  }, 360);
}

function applyLocalMove(r, c) {
  const g = state.local;
  if (!g || g.phase !== 'playing' || g.board[r][c] !== EMPTY) return;
  const color = g.currentTurn;

  if (g.rule === 'renju' && color === BLACK) {
    const forbidden = checkForbidden(g.board, r, c);
    if (forbidden) {
      soundEngine.playInvalid();
      showToast(`连珠禁手：此处形成「${getForbiddenReasonLabel(forbidden)}」，黑方禁止落子`, 'error', 3400);
      return;
    }
  }

  g.board[r][c] = color;
  const move = { r, c, color, step: g.moves.length + 1, ts: Date.now() };
  g.moves.push(move);
  soundEngine.playStone(color === BLACK);

  const win = checkWin(g.board, r, c, color, g.rule);
  if (win.won) {
    g.phase = 'finished';
    g.winner = color;
    g.winLine = win.line;
    g.finishReason = 'five';
    g.scores[color] += 1;
    const humanWon = g.type === 'hotseat' || g.humanColor === color;
    if (humanWon) soundEngine.playWin();
    else soundEngine.playLoseOrDraw();
    renderLocalRoom(true);
    return;
  }

  if (g.moves.length >= BOARD_SIZE * BOARD_SIZE) {
    g.phase = 'finished';
    g.winner = 'draw';
    g.finishReason = 'board_full';
    g.scores.draws += 1;
    soundEngine.playLoseOrDraw();
    renderLocalRoom(true);
    return;
  }

  g.currentTurn = oppositeColor(color);
  renderLocalRoom(true);

  if (g.type === 'ai' && g.currentTurn === g.aiColor) {
    scheduleAiMove();
  }
}

function undoLocalMove() {
  const g = state.local;
  if (!g || g.phase !== 'playing' || g.moves.length === 0) return;
  clearTimeout(g.aiTimer);
  g.aiThinking = false;

  const steps = g.type === 'ai' && g.moves.length >= 2 && g.currentTurn === g.humanColor ? 2 : 1;
  for (let i = 0; i < steps; i += 1) {
    const popped = g.moves.pop();
    if (popped) g.board[popped.r][popped.c] = EMPTY;
  }
  g.currentTurn = g.moves.length % 2 === 0 ? BLACK : WHITE;
  if (g.type === 'ai' && g.currentTurn === g.aiColor && g.moves.length > 0) {
    const popped = g.moves.pop();
    if (popped) g.board[popped.r][popped.c] = EMPTY;
    g.currentTurn = g.humanColor;
  }
  renderLocalRoom(false);
}

function restartLocalRound() {
  const g = state.local;
  if (!g) return;
  clearTimeout(g.aiTimer);
  g.aiThinking = false;
  g.roundNumber += 1;

  // Swap colors for fairness
  const prevBlackScore = g.scores[BLACK];
  g.scores[BLACK] = g.scores[WHITE];
  g.scores[WHITE] = prevBlackScore;

  if (g.type === 'ai') {
    g.humanColor = oppositeColor(g.humanColor);
    g.aiColor = oppositeColor(g.humanColor);
    const myName = getEffectiveNickname();
    const levelLabel = g.aiLevel === 'hard' ? '精通' : g.aiLevel === 'easy' ? '初学' : '进阶';
    g.names[g.humanColor] = myName;
    g.names[g.aiColor] = `棋灵（${levelLabel}）`;
  }

  g.board = createBoard();
  g.moves = [];
  g.currentTurn = BLACK;
  g.phase = 'playing';
  g.winner = EMPTY;
  g.winLine = [];
  g.finishReason = null;
  state.replayActive = false;

  renderLocalRoom(false);
  if (g.type === 'ai' && g.aiColor === BLACK) {
    scheduleAiMove();
  }
}

// ============================================================
// View Switching & Interactions
// ============================================================
function enterRoomView() {
  ui.lobbyView.classList.add('hidden');
  ui.roomView.classList.remove('hidden');
  ui.linkBackHall?.classList.add('hidden');
  ui.btnBackLobby.classList.remove('hidden');
  resetResignConfirm();

  const isOnline = state.mode === 'online';
  ui.roomHeaderInfo.classList.toggle('hidden', !isOnline);
  ui.chatPanel.classList.toggle('hidden', !isOnline);
  ui.localModeBar.classList.toggle('hidden', isOnline);
  setConnStatus(state.wsConnected || state.sseConnected ? 'connected' : 'reconnecting');

  // Trigger resize after becoming visible so canvas gets exact dimensions
  requestAnimationFrame(() => gameBoard.resize());
  startClockUpdater();
}

function exitToLobby() {
  clearTimeout(state.local?.aiTimer);
  clearInterval(state.clockTimer);
  state.clockTimer = null;
  resetResignConfirm();

  if (state.mode === 'online' && state.currentRoomCode) {
    wsSend({ type: 'leave_room' });
    sessionStorage.removeItem('yayin_last_room');
  }

  state.mode = 'lobby';
  state.currentRoomCode = null;
  state.roomState = null;
  state.local = null;
  state.replayActive = false;

  updateUrlRoomParam(null);
  ui.roomView.classList.add('hidden');
  ui.lobbyView.classList.remove('hidden');
  ui.linkBackHall?.classList.remove('hidden');
  ui.btnBackLobby.classList.add('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.connIndicator.classList.add('hidden');
  ui.replayBar.classList.add('hidden');
  ui.inviteBanner.classList.add('hidden');
  ui.btnJoinRoom.textContent = '进入房间';
  requestAnimationFrame(() => previewBoard.resize());
}

function handleBoardClick(r, c) {
  if (state.replayActive) return;

  if (state.mode === 'online') {
    const s = state.roomState;
    if (!s || s.phase !== 'playing') return;
    if (!s.myColor || s.myColor !== s.currentTurn) return;
    if (s.board[r][c] !== EMPTY) return;
    wsSend({ type: 'place_stone', r, c });
    return;
  }

  if (state.mode === 'ai' || state.mode === 'hotseat') {
    const g = state.local;
    if (!g || g.phase !== 'playing' || g.aiThinking) return;
    if (g.type === 'ai' && g.currentTurn !== g.humanColor) return;
    applyLocalMove(r, c);
  }
}

function resetResignConfirm() {
  state.resignConfirmUntil = 0;
  clearTimeout(state.resignConfirmTimer);
  ui.btnResign.textContent = '认输';
}

// ============================================================
// Rendering Online & Local Views
// ============================================================
function getBoardSnapshotForReplay(moves, uptoStep) {
  const b = createBoard();
  const subset = moves.slice(0, uptoStep);
  for (const m of subset) {
    b[m.r][m.c] = m.color;
  }
  return { board: b, moves: subset };
}

function getFinishCallout(winner, reason, names, myColor) {
  if (winner === 'draw') {
    return {
      title: '双方和棋',
      sub: reason === 'board_full' ? '棋盘已落满，旗鼓相当' : '双方握手言和',
    };
  }
  const winName = names[winner] || (winner === BLACK ? '黑方' : '白方');
  const reasonMap = {
    five: '五子连珠胜出',
    resign: '对方投子认负',
    timeout: '对方思考超时',
    opponent_left: '对方已离座',
  };
  let title = `${winName} 获胜`;
  if (myColor) {
    title = winner === myColor ? '胜 · 妙手定局' : '负 · 承让再战';
  }
  return {
    title,
    sub: `${winner === BLACK ? '黑方' : '白方'} ${reasonMap[reason] || '获胜'}`,
  };
}

function renderLastMoveLabel(moves) {
  if (!moves || moves.length === 0) {
    ui.toolbarLastMove.textContent = '尚未落子';
    return;
  }
  const last = moves[moves.length - 1];
  const colorLabel = last.color === BLACK ? '黑' : '白';
  ui.toolbarLastMove.textContent = `第 ${last.step} 手 · ${colorLabel} ${formatCoord(last.r, last.c)}`;
}

function renderReplayBar(totalMoves) {
  if (!state.replayActive) {
    ui.replayBar.classList.add('hidden');
    return;
  }
  ui.replayBar.classList.remove('hidden');
  ui.replaySlider.max = String(totalMoves);
  ui.replaySlider.value = String(state.replayIndex);
  ui.replayLabel.textContent = `${state.replayIndex} / ${totalMoves}`;
}

function renderOnlineRoom(animateLast = false) {
  const s = state.roomState;
  if (!s) return;

  // Header info
  ui.headerRoomCode.textContent = s.code;
  ui.bannerRoomCode.textContent = s.code;
  ui.headerRuleTag.textContent = s.rule === 'renju' ? '连珠禁手' : '无禁手';
  ui.headerTimerTag.textContent = s.turnTime > 0 ? `${s.turnTime}秒/步` : '不限时';
  ui.headerSpectatorTag.textContent = `${s.spectatorCount} 观战`;
  ui.headerSpectatorTag.classList.toggle('hidden', s.spectatorCount <= 0);

  // Scoreboard
  ui.roundLabel.textContent = `第 ${s.roundNumber} 局`;
  ui.scoreSummary.textContent = `黑 ${s.scores[BLACK]} : ${s.scores[WHITE]} 白${s.scores.draws ? ` · 和 ${s.scores.draws}` : ''}`;

  // Player cards
  const renderSeat = (color, elems, defaultLabel) => {
    const seat = s.seats[color];
    const isTurn = s.phase === 'playing' && s.currentTurn === color;
    elems.card.classList.toggle('active-turn', isTurn);
    elems.card.classList.toggle('offline', Boolean(seat && !seat.connected));

    if (!seat) {
      elems.name.textContent = '等待入座…';
      elems.me.classList.add('hidden');
      elems.host.classList.add('hidden');
      elems.status.textContent = defaultLabel;
      elems.moves.textContent = '0 子';
      elems.clock.textContent = '--';
      elems.clock.classList.remove('urgent');
      return;
    }
    elems.name.textContent = seat.name;
    elems.me.classList.toggle('hidden', !seat.isMe);
    elems.host.classList.toggle('hidden', !seat.isHost);
    if (!seat.connected) {
      elems.status.textContent = '离线重连中…';
    } else if (s.phase === 'finished' && seat.rematchReady) {
      elems.status.textContent = '已准备再来一局';
    } else if (isTurn) {
      elems.status.textContent = seat.isMe ? '轮到您落子' : '思考中…';
    } else {
      elems.status.textContent = defaultLabel;
    }
    elems.moves.textContent = `${seat.moveCount} 子`;
  };

  renderSeat(
    BLACK,
    {
      card: ui.cardBlack,
      name: ui.nameBlack,
      me: ui.meBlack,
      host: ui.hostBlack,
      status: ui.statusBlack,
      moves: ui.movesBlack,
      clock: ui.clockBlack,
    },
    '执黑先手'
  );
  renderSeat(
    WHITE,
    {
      card: ui.cardWhite,
      name: ui.nameWhite,
      me: ui.meWhite,
      host: ui.hostWhite,
      status: ui.statusWhite,
      moves: ui.movesWhite,
      clock: ui.clockWhite,
    },
    '执白后手'
  );

  updateClocks();

  // Status callout & Waiting Banner
  ui.boardWaitingBanner.classList.toggle('hidden', s.phase !== 'waiting');
  ui.statusCallout.classList.remove('win');
  if (s.phase === 'waiting') {
    ui.calloutTitle.textContent = '等待对手入座';
    ui.calloutSub.textContent = `房号 ${s.code} · 点击右上角邀友发送链接`;
  } else if (s.phase === 'playing') {
    const turnLabel = s.currentTurn === BLACK ? '黑方' : '白方';
    if (s.myColor === s.currentTurn) {
      ui.calloutTitle.textContent = `轮到您落子（${turnLabel}）`;
      ui.calloutSub.textContent = s.rule === 'renju' && s.currentTurn === BLACK ? '连珠禁手生效中：注意三三/四四/长连' : '点击棋盘交叉点即可落子';
    } else if (s.myRole === 'spectator') {
      ui.calloutTitle.textContent = `观战中 · ${turnLabel}回合`;
      ui.calloutSub.textContent = `当前已进行 ${s.moves.length} 手`;
    } else {
      ui.calloutTitle.textContent = `等待对手落子（${turnLabel}）`;
      ui.calloutSub.textContent = '落子将实时同步至您的棋盘';
    }
  } else if (s.phase === 'finished') {
    const res = getFinishCallout(
      s.winner,
      s.finishReason,
      { [BLACK]: s.seats[BLACK]?.name, [WHITE]: s.seats[WHITE]?.name },
      s.myColor
    );
    ui.calloutTitle.textContent = res.title;
    ui.calloutSub.textContent = res.sub;
    ui.statusCallout.classList.add('win');
  }

  // Pending Undo / Draw Request Card
  const hasUndo = Boolean(s.pendingUndo && s.phase === 'playing');
  const hasDraw = Boolean(s.pendingDraw && s.phase === 'playing');
  if (hasUndo || hasDraw) {
    const req = hasUndo ? s.pendingUndo : s.pendingDraw;
    const isMine = s.myColor && req.byColor === s.myColor;
    const isOpponent = s.myColor && req.byColor !== s.myColor;
    const reqLabel = hasUndo ? '悔棋' : '和棋';
    const byName = s.seats[req.byColor]?.name || '对手';
    ui.requestCard.classList.remove('hidden');
    ui.requestText.textContent = isMine
      ? `已发起${reqLabel}请求，等待对手回应…`
      : `${byName} 请求${reqLabel}，是否同意？`;
    ui.requestActions.classList.toggle('hidden', !isOpponent);
  } else {
    ui.requestCard.classList.add('hidden');
  }

  // Action Buttons visibility
  const isPlayer = s.myColor === BLACK || s.myColor === WHITE;
  const openSeat = !s.seats[BLACK] || !s.seats[WHITE];
  ui.btnSwapColor.classList.toggle('hidden', !(s.phase === 'waiting' && isPlayer && openSeat));
  ui.btnUndo.classList.toggle('hidden', !(s.phase === 'playing' && isPlayer));
  ui.btnUndo.disabled = s.moves.length === 0 || Boolean(s.pendingUndo);
  ui.btnDraw.classList.toggle('hidden', !(s.phase === 'playing' && isPlayer));
  ui.btnDraw.disabled = Boolean(s.pendingDraw);
  ui.btnResign.classList.toggle('hidden', !(s.phase === 'playing' && isPlayer));
  ui.btnTakeSeat.classList.toggle('hidden', !(!isPlayer && openSeat));
  ui.btnRematch.classList.toggle('hidden', !(s.phase === 'finished' && isPlayer));
  if (s.phase === 'finished' && isPlayer) {
    const meSeat = s.seats[s.myColor];
    ui.btnRematch.disabled = Boolean(meSeat?.rematchReady);
    ui.btnRematch.textContent = meSeat?.rematchReady ? '等待对手确认…' : '再来一局';
  }
  ui.btnEnterReplay.classList.toggle('hidden', !(s.phase === 'finished' && s.moves.length > 0 && !state.replayActive));

  // Board render (or replay slice)
  const totalMoves = s.moves.length;
  renderReplayBar(totalMoves);
  if (state.replayActive) {
    const snap = getBoardSnapshotForReplay(s.moves, state.replayIndex);
    renderLastMoveLabel(snap.moves);
    gameBoard.setState({
      board: snap.board,
      moves: snap.moves,
      winLine: state.replayIndex === totalMoves ? s.winLine : [],
      turnColor: s.currentTurn,
      canPlace: false,
      rule: s.rule,
      animateLastMove: false,
    });
  } else {
    renderLastMoveLabel(s.moves);
    gameBoard.setState({
      board: s.board,
      moves: s.moves,
      winLine: s.winLine,
      turnColor: s.currentTurn,
      canPlace: s.phase === 'playing' && isPlayer && s.myColor === s.currentTurn,
      rule: s.rule,
      animateLastMove: animateLast,
    });
  }
}

function renderLocalRoom(animateLast = false) {
  const g = state.local;
  if (!g) return;

  ui.boardWaitingBanner.classList.add('hidden');
  ui.requestCard.classList.add('hidden');
  ui.btnSwapColor.classList.add('hidden');
  ui.btnDraw.classList.add('hidden');
  ui.btnTakeSeat.classList.add('hidden');

  ui.localModeLabel.textContent = g.type === 'ai' ? '人机试炼' : '双人同屏';
  ui.localRuleBadge.textContent = g.rule === 'renju' ? '连珠禁手' : '无禁手';
  ui.localRuleBadge.classList.toggle('hidden', g.type === 'ai');
  ui.inGameAiLevel.classList.toggle('hidden', g.type !== 'ai');

  ui.roundLabel.textContent = `第 ${g.roundNumber} 局`;
  ui.scoreSummary.textContent = `黑 ${g.scores[BLACK]} : ${g.scores[WHITE]} 白${g.scores.draws ? ` · 和 ${g.scores.draws}` : ''}`;

  const renderLocalSeat = (color, elems, label) => {
    const isTurn = g.phase === 'playing' && g.currentTurn === color;
    elems.card.classList.toggle('active-turn', isTurn);
    elems.card.classList.remove('offline');
    elems.name.textContent = g.names[color];
    elems.me.classList.toggle('hidden', !(g.type === 'ai' && g.humanColor === color));
    elems.host.classList.add('hidden');
    elems.status.textContent = isTurn ? (g.type === 'ai' && g.aiThinking ? '思考中…' : '轮到落子') : label;
    elems.moves.textContent = `${g.moves.filter((m) => m.color === color).length} 子`;
    elems.clock.textContent = '--';
    elems.clock.classList.remove('urgent');
  };

  renderLocalSeat(
    BLACK,
    {
      card: ui.cardBlack,
      name: ui.nameBlack,
      me: ui.meBlack,
      host: ui.hostBlack,
      status: ui.statusBlack,
      moves: ui.movesBlack,
      clock: ui.clockBlack,
    },
    '执黑先手'
  );
  renderLocalSeat(
    WHITE,
    {
      card: ui.cardWhite,
      name: ui.nameWhite,
      me: ui.meWhite,
      host: ui.hostWhite,
      status: ui.statusWhite,
      moves: ui.movesWhite,
      clock: ui.clockWhite,
    },
    '执白后手'
  );

  ui.statusCallout.classList.remove('win');
  if (g.phase === 'playing') {
    const turnText = g.currentTurn === BLACK ? '黑方' : '白方';
    ui.calloutTitle.textContent = g.aiThinking ? '棋灵落子思考中…' : `${turnText}回合`;
    ui.calloutSub.textContent = g.rule === 'renju' ? '连珠禁手规则生效中' : '无禁手自由对弈';
  } else {
    const res = getFinishCallout(g.winner, g.finishReason, g.names, g.type === 'ai' ? g.humanColor : null);
    ui.calloutTitle.textContent = res.title;
    ui.calloutSub.textContent = res.sub;
    ui.statusCallout.classList.add('win');
  }

  ui.btnUndo.classList.toggle('hidden', g.phase !== 'playing');
  ui.btnUndo.disabled = g.moves.length === 0 || g.aiThinking;
  ui.btnResign.classList.toggle('hidden', g.phase !== 'playing');
  ui.btnRematch.classList.toggle('hidden', g.phase !== 'finished');
  ui.btnRematch.disabled = false;
  ui.btnRematch.textContent = '再来一局';
  ui.btnEnterReplay.classList.toggle('hidden', !(g.phase === 'finished' && g.moves.length > 0 && !state.replayActive));

  renderReplayBar(g.moves.length);
  if (state.replayActive) {
    const snap = getBoardSnapshotForReplay(g.moves, state.replayIndex);
    renderLastMoveLabel(snap.moves);
    gameBoard.setState({
      board: snap.board,
      moves: snap.moves,
      winLine: state.replayIndex === g.moves.length ? g.winLine : [],
      turnColor: g.currentTurn,
      canPlace: false,
      rule: g.rule,
      animateLastMove: false,
    });
  } else {
    renderLastMoveLabel(g.moves);
    const canHumanPlace = g.phase === 'playing' && !g.aiThinking && (g.type === 'hotseat' || g.currentTurn === g.humanColor);
    gameBoard.setState({
      board: g.board,
      moves: g.moves,
      winLine: g.winLine,
      turnColor: g.currentTurn,
      canPlace: canHumanPlace,
      rule: g.rule,
      animateLastMove: animateLast,
    });
  }
}

function updateClocks() {
  if (state.mode !== 'online' || !state.roomState) return;
  const s = state.roomState;
  const serverNow = Date.now() + state.serverTimeOffsetMs;

  const setClock = (color, el) => {
    if (s.phase !== 'playing' || s.currentTurn !== color || !s.turnDeadline || s.turnTime <= 0) {
      el.textContent = s.turnTime > 0 ? `${s.turnTime}s` : '∞';
      el.classList.remove('urgent');
      return;
    }
    const remSec = Math.max(0, Math.ceil((s.turnDeadline - serverNow) / 1000));
    el.textContent = `${remSec}s`;
    const isUrgent = remSec <= 10;
    el.classList.toggle('urgent', isUrgent);

    if (isUrgent && s.myColor === color && remSec > 0 && state.lastTickSecond !== remSec) {
      state.lastTickSecond = remSec;
      soundEngine.playTick();
    }
  };

  setClock(BLACK, ui.clockBlack);
  setClock(WHITE, ui.clockWhite);
}

function startClockUpdater() {
  clearInterval(state.clockTimer);
  state.lastTickSecond = null;
  state.clockTimer = setInterval(updateClocks, 250);
}

// Safe DOM chat rendering (no innerHTML with user strings)
function createChatElement(entry) {
  const div = document.createElement('div');
  if (entry.type === 'system') {
    div.className = 'chat-msg system';
    div.textContent = entry.text;
    return div;
  }
  div.className = 'chat-msg';
  const sender = document.createElement('span');
  sender.className = `chat-sender ${entry.role || 'spectator'}`;
  sender.textContent = `${entry.sender}：`;
  const text = document.createElement('span');
  text.textContent = entry.text;
  div.appendChild(sender);
  div.appendChild(text);
  return div;
}

function renderChatMessages(list) {
  ui.chatMessages.textContent = '';
  for (const item of list) {
    ui.chatMessages.appendChild(createChatElement(item));
  }
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

function appendChatMessage(entry) {
  ui.chatMessages.appendChild(createChatElement(entry));
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

// ============================================================
// Event Listeners
// ============================================================
// Segmented option buttons in lobby
document.querySelectorAll('[data-rule]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-rule]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedRule = btn.dataset.rule;
  });
});

document.querySelectorAll('[data-timer]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-timer]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedTimer = Number(btn.dataset.timer);
  });
});

document.querySelectorAll('[data-color]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-color]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedColor = btn.dataset.color;
  });
});

ui.btnRandomName.addEventListener('click', () => {
  const n = randomName();
  ui.inputNickname.value = n;
  state.nickname = n;
  localStorage.setItem('yayin_nickname', n);
});

ui.inputNickname.addEventListener('change', () => {
  getEffectiveNickname();
});

let roomLookupTimer = null;
ui.inputRoomCode.addEventListener('input', () => {
  const extracted = extractRoomCode(ui.inputRoomCode.value);
  if (ui.inputRoomCode.value.length > 6 && extracted.length === 6) {
    ui.inputRoomCode.value = extracted;
  }
  clearTimeout(roomLookupTimer);
  roomLookupTimer = setTimeout(() => checkRoomPreview(extracted), 220);
});

ui.inputRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinOnlineRoom(ui.inputRoomCode.value);
});

ui.btnInviteDismiss.addEventListener('click', () => {
  ui.inviteBanner.classList.add('hidden');
  ui.inputRoomCode.value = '';
  ui.joinHint.textContent = '';
  ui.btnJoinRoom.textContent = '进入房间';
  updateUrlRoomParam(null);
});

ui.btnCreateRoom.addEventListener('click', createOnlineRoom);
ui.btnJoinRoom.addEventListener('click', () => joinOnlineRoom(ui.inputRoomCode.value));
ui.btnStartAi.addEventListener('click', () => startLocalMode('ai'));
ui.btnStartHotseat.addEventListener('click', () => startLocalMode('hotseat'));

ui.inGameAiLevel.addEventListener('change', () => {
  if (state.local && state.local.type === 'ai') {
    state.local.aiLevel = ui.inGameAiLevel.value;
    const label = state.local.aiLevel === 'hard' ? '精通' : state.local.aiLevel === 'easy' ? '初学' : '进阶';
    state.local.names[state.local.aiColor] = `棋灵（${label}）`;
    renderLocalRoom(false);
    showToast(`已切换为「${label}」难度`, 'info');
  }
});

// Header controls
ui.btnBackLobby.addEventListener('click', exitToLobby);
ui.btnSound.addEventListener('click', () => {
  const muted = soundEngine.toggleMute();
  updateSoundUI();
  showToast(muted ? '已静音' : '已开启落子音效', 'info', 1400);
});
ui.btnRules.addEventListener('click', () => ui.rulesModal.classList.remove('hidden'));
ui.btnCloseRules.addEventListener('click', () => ui.rulesModal.classList.add('hidden'));
ui.rulesModal.addEventListener('click', (e) => {
  if (e.target === ui.rulesModal) ui.rulesModal.classList.add('hidden');
});

ui.btnCopyCode.addEventListener('click', () => {
  if (state.currentRoomCode) copyText(state.currentRoomCode, `已复制房号：${state.currentRoomCode}`);
});

function copyInviteLink() {
  if (!state.currentRoomCode) return;
  const link = `${window.location.origin}/games/gomoku/?room=${state.currentRoomCode}`;
  copyText(link, '已复制邀请链接，发给好友即可入座');
}
ui.btnCopyLink.addEventListener('click', copyInviteLink);
ui.btnBannerCopy.addEventListener('click', copyInviteLink);

// Board toggles
ui.toggleCoords.addEventListener('change', () => {
  gameBoard.setOptions({ showCoords: ui.toggleCoords.checked });
});
ui.toggleNumbers.addEventListener('change', () => {
  gameBoard.setOptions({ showMoveNumbers: ui.toggleNumbers.checked });
});

// Room Controls
ui.btnSwapColor.addEventListener('click', () => wsSend({ type: 'swap_waiting_color' }));
ui.btnTakeSeat.addEventListener('click', () => wsSend({ type: 'take_seat' }));

ui.btnUndo.addEventListener('click', () => {
  if (state.mode === 'online') {
    wsSend({ type: 'request_undo' });
  } else {
    undoLocalMove();
  }
});

ui.btnDraw.addEventListener('click', () => {
  if (state.mode === 'online') wsSend({ type: 'offer_draw' });
});

ui.btnResign.addEventListener('click', () => {
  const now = Date.now();
  if (now > state.resignConfirmUntil) {
    state.resignConfirmUntil = now + 3500;
    ui.btnResign.textContent = '确认认输？';
    clearTimeout(state.resignConfirmTimer);
    state.resignConfirmTimer = setTimeout(resetResignConfirm, 3600);
    return;
  }
  resetResignConfirm();
  if (state.mode === 'online') {
    wsSend({ type: 'resign' });
  } else if (state.local && state.local.phase === 'playing') {
    const g = state.local;
    const loser = g.type === 'ai' ? g.humanColor : g.currentTurn;
    const winner = oppositeColor(loser);
    g.phase = 'finished';
    g.winner = winner;
    g.finishReason = 'resign';
    g.scores[winner] += 1;
    soundEngine.playLoseOrDraw();
    renderLocalRoom(false);
  }
});

ui.btnRequestAccept.addEventListener('click', () => {
  const s = state.roomState;
  if (!s) return;
  if (s.pendingUndo) wsSend({ type: 'respond_undo', accept: true });
  else if (s.pendingDraw) wsSend({ type: 'respond_draw', accept: true });
});

ui.btnRequestDecline.addEventListener('click', () => {
  const s = state.roomState;
  if (!s) return;
  if (s.pendingUndo) wsSend({ type: 'respond_undo', accept: false });
  else if (s.pendingDraw) wsSend({ type: 'respond_draw', accept: false });
});

ui.btnRematch.addEventListener('click', () => {
  if (state.mode === 'online') {
    wsSend({ type: 'request_rematch' });
  } else {
    restartLocalRound();
  }
});

// Replay controls
function getActiveMoves() {
  return state.mode === 'online' ? state.roomState?.moves || [] : state.local?.moves || [];
}
function refreshCurrentView() {
  if (state.mode === 'online') renderOnlineRoom(false);
  else renderLocalRoom(false);
}

ui.btnEnterReplay.addEventListener('click', () => {
  const total = getActiveMoves().length;
  if (total === 0) return;
  state.replayActive = true;
  state.replayIndex = total;
  refreshCurrentView();
});
ui.btnReplayExit.addEventListener('click', () => {
  state.replayActive = false;
  refreshCurrentView();
});
ui.btnReplayFirst.addEventListener('click', () => {
  state.replayIndex = 0;
  refreshCurrentView();
});
ui.btnReplayPrev.addEventListener('click', () => {
  state.replayIndex = Math.max(0, state.replayIndex - 1);
  refreshCurrentView();
});
ui.btnReplayNext.addEventListener('click', () => {
  state.replayIndex = Math.min(getActiveMoves().length, state.replayIndex + 1);
  refreshCurrentView();
});
ui.btnReplayLast.addEventListener('click', () => {
  state.replayIndex = getActiveMoves().length;
  refreshCurrentView();
});
ui.replaySlider.addEventListener('input', () => {
  state.replayIndex = Number(ui.replaySlider.value);
  refreshCurrentView();
});

// Chat & Quick phrases
ui.quickPhrases.querySelectorAll('[data-phrase]').forEach((chip) => {
  chip.addEventListener('click', () => {
    if (state.mode !== 'online') return;
    wsSend({ type: 'chat', text: chip.dataset.phrase, isPreset: true });
  });
});

ui.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.mode !== 'online') return;
  const text = ui.inputChat.value.trim();
  if (!text) return;
  wsSend({ type: 'chat', text, isPreset: false });
  ui.inputChat.value = '';
});

// Kick off URL check on load
checkInitialUrlInvite();
