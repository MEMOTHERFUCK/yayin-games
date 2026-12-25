import { drawAudio } from './draw-audio.js';

const PALETTE = [
  '#1e1c1a', // 墨黑
  '#c23b2a', // 朱砂
  '#d98a1c', // 琥珀
  '#e5c13b', // 藤黄
  '#2c7a56', // 石绿
  '#2b699e', // 靛蓝
  '#7a3f68', // 绛紫
  '#7c4f2b', // 赭石
  '#d9758d', // 桃粉
  '#8a8680', // 淡灰
];

const POETIC_NAMES = [
  '青衫客', '听风者', '松间月', '小画仙', '云山客', '竹溪友',
  '临水弈', '白鹭洲', '丹青手', '望舒', '墨痕', '拾趣客',
];

function randomName() {
  return POETIC_NAMES[Math.floor(Math.random() * POETIC_NAMES.length)];
}

function getPlayerToken() {
  let tok = sessionStorage.getItem('yayin_dg_token');
  if (!tok) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    tok = 'dg_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem('yayin_dg_token', tok);
  }
  return tok;
}

function extractRoomCode(raw) {
  if (!raw) return '';
  const t = raw.trim();
  const m = t.match(/[?&]room=([A-Za-z0-9]{4,8})/i);
  if (m) return m[1].toUpperCase();
  return t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

const $ = (id) => document.getElementById(id);

const ui = {
  linkBackHall: $('link-back-hall'),
  btnBackLobby: $('btn-back-lobby'),
  roomHeaderInfo: $('room-header-info'),
  headerRoomCode: $('header-room-code'),
  headerRoundTag: $('header-round-tag'),
  btnCopyCode: $('btn-copy-code'),
  btnCopyLink: $('btn-copy-link'),
  connIndicator: $('conn-indicator'),
  connText: $('conn-text'),
  btnRules: $('btn-rules'),
  btnCloseRules: $('btn-close-rules'),
  rulesModal: $('rules-modal'),
  btnSound: $('btn-sound'),

  // Lobby
  lobbyView: $('dg-lobby-view'),
  inviteBanner: $('invite-banner'),
  inviteRoomCode: $('invite-room-code'),
  inviteRoomMeta: $('invite-room-meta'),
  btnInviteDismiss: $('btn-invite-dismiss'),
  inputNickname: $('input-nickname'),
  btnRandomName: $('btn-random-name'),
  selectCategory: $('select-category'),
  btnCreateRoom: $('btn-create-room'),
  btnFreeDraw: $('btn-free-draw'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  joinHint: $('join-hint'),

  // Studio
  studioView: $('dg-studio-view'),
  studioLayout: document.querySelector('.studio-layout'),
  playersPanel: $('players-panel'),
  playerCountLabel: $('player-count-label'),
  playersList: $('players-list'),
  btnStartGame: $('btn-start-game'),
  waitingHint: $('waiting-hint'),

  phaseBadge: $('phase-badge'),
  promptText: $('prompt-text'),
  promptHint: $('prompt-hint'),
  timerBadge: $('timer-badge'),

  canvas: $('draw-canvas'),
  wordPickerOverlay: $('word-picker-overlay'),
  wordChoicesRow: $('word-choices-row'),
  btnRerollWords: $('btn-reroll-words'),
  choosingWaitOverlay: $('choosing-wait-overlay'),
  choosingWaitTitle: $('choosing-wait-title'),
  turnEndOverlay: $('turn-end-overlay'),
  revealWord: $('reveal-word'),
  revealClue: $('reveal-clue'),
  btnSkipReveal: $('btn-skip-reveal'),
  podiumOverlay: $('podium-overlay'),
  podiumList: $('podium-list'),
  btnPlayAgain: $('btn-play-again'),
  btnSavePngEnd: $('btn-save-png-end'),

  drawToolbar: $('draw-toolbar'),
  paletteRow: $('palette-row'),
  btnToolEraser: $('btn-tool-eraser'),
  btnToolUndo: $('btn-tool-undo'),
  btnToolClear: $('btn-tool-clear'),
  btnToolSave: $('btn-tool-save'),
  viewerToolbarTip: $('viewer-toolbar-tip'),

  chatPanel: $('chat-panel'),
  chatMessages: $('chat-messages'),
  chatForm: $('chat-form'),
  inputChat: $('input-chat'),

  toastContainer: $('toast-container'),
};

const ctx = ui.canvas.getContext('2d');
const CANVAS_W = 800;
const CANVAS_H = 520;

const state = {
  mode: 'lobby', // 'lobby' | 'online' | 'free'
  playerToken: getPlayerToken(),
  nickname: localStorage.getItem('yayin_nickname') || randomName(),
  selectedTime: 60,
  selectedRounds: 2,

  // Brush
  color: PALETTE[0],
  size: 7,
  tool: 'pen', // 'pen' | 'eraser'
  isPointerDown: false,
  activeStrokeId: null,
  activeStrokeObj: null,
  pendingBatchPoints: [],
  batchTimer: null,
  localStrokes: [],

  // Online transport
  transport: 'ws',
  ws: null,
  wsConnected: false,
  wsEverOpened: false,
  wsFallbackTimer: null,
  eventSource: null,
  sseConnected: false,
  pendingAction: null,
  pingTimer: null,
  reconnectTimer: null,

  roomCode: null,
  room: null,
  serverTimeOffsetMs: 0,
  clockTimer: null,
  lastTickSec: null,
};

ui.inputNickname.value = state.nickname;
ui.btnSound.classList.toggle('muted', drawAudio.isMuted());

// Build palette swatches
function initPalette() {
  ui.paletteRow.textContent = '';
  PALETTE.forEach((hex, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-swatch${idx === 0 ? ' active' : ''}`;
    btn.style.background = hex;
    btn.title = hex;
    btn.addEventListener('click', () => {
      state.color = hex;
      state.tool = 'pen';
      ui.btnToolEraser.classList.remove('active');
      ui.paletteRow.querySelectorAll('.color-swatch').forEach((s) => s.classList.remove('active'));
      btn.classList.add('active');
    });
    ui.paletteRow.appendChild(btn);
  });
}
initPalette();

function showToast(msg, variant = 'info', ms = 2400) {
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.textContent = msg;
  ui.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.22s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 240);
  }, ms);
}

async function copyText(text, okMsg) {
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
    showToast(okMsg, 'success');
  } catch {
    showToast('复制失败，请手动复制', 'error');
  }
}

function getEffectiveNickname() {
  const n = ui.inputNickname.value.trim().slice(0, 16) || state.nickname || randomName();
  state.nickname = n;
  localStorage.setItem('yayin_nickname', n);
  return n;
}

function updateUrlRoom(code) {
  const u = new URL(window.location.href);
  if (code) u.searchParams.set('room', code);
  else u.searchParams.delete('room');
  window.history.replaceState({}, '', u.toString());
}

// ============================================================
// Canvas Drawing Engine (normalized [0..1] coords)
// ============================================================
function clearCanvasVisual() {
  ctx.save();
  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();
}
clearCanvasVisual();

function drawStrokeSegment(stroke, points) {
  if (!points || points.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke.tool === 'eraser' ? '#fffdf8' : stroke.color;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = stroke.size;

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0][0] * CANVAS_W, points[0][1] * CANVAS_H, stroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(points[0][0] * CANVAS_W, points[0][1] * CANVAS_H);
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i][0] * CANVAS_W, points[i][1] * CANVAS_H);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function redrawAllStrokes(strokes) {
  clearCanvasVisual();
  for (const s of strokes) {
    drawStrokeSegment(s, s.points);
  }
}

function canDrawNow() {
  if (state.mode === 'free') return true;
  if (state.mode === 'online' && state.room && state.room.phase === 'drawing' && state.room.isDrawer) {
    return true;
  }
  return false;
}

function getNormalizedPoint(e) {
  const rect = ui.canvas.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  return [Number(x.toFixed(4)), Number(y.toFixed(4))];
}

function flushStrokeBatch() {
  clearTimeout(state.batchTimer);
  state.batchTimer = null;
  if (state.mode !== 'online' || !state.activeStrokeObj || state.pendingBatchPoints.length === 0) return;

  const pts = state.pendingBatchPoints.splice(0, state.pendingBatchPoints.length);
  sendMsg({
    type: 'dg_stroke',
    stroke: {
      id: state.activeStrokeObj.id,
      color: state.activeStrokeObj.color,
      size: state.activeStrokeObj.size,
      tool: state.activeStrokeObj.tool,
      points: pts,
    },
  });
}

function queueStrokePoint(pt) {
  if (state.mode !== 'online') return;
  state.pendingBatchPoints.push(pt);
  if (!state.batchTimer) {
    const wait = state.transport === 'sse' ? 80 : 45;
    state.batchTimer = setTimeout(flushStrokeBatch, wait);
  }
}

ui.canvas.addEventListener('pointerdown', (e) => {
  if (!canDrawNow()) return;
  if (e.pointerType === 'touch') e.preventDefault();
  ui.canvas.setPointerCapture?.(e.pointerId);
  const pt = getNormalizedPoint(e);
  const id = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const strokeObj = {
    id,
    color: state.color,
    size: state.tool === 'eraser' ? Math.max(14, state.size * 1.9) : state.size,
    tool: state.tool,
    points: [pt],
  };
  state.isPointerDown = true;
  state.activeStrokeId = id;
  state.activeStrokeObj = strokeObj;
  state.localStrokes.push(strokeObj);
  drawStrokeSegment(strokeObj, [pt]);
  queueStrokePoint(pt);
});

ui.canvas.addEventListener('pointermove', (e) => {
  if (!state.isPointerDown || !state.activeStrokeObj) return;
  if (e.pointerType === 'touch') e.preventDefault();
  const pt = getNormalizedPoint(e);
  const prev = state.activeStrokeObj.points[state.activeStrokeObj.points.length - 1];
  if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 0.0025) return;
  state.activeStrokeObj.points.push(pt);
  drawStrokeSegment(state.activeStrokeObj, [prev, pt]);
  // Include previous anchor point in remote chunk so lines stay continuous across chunks
  if (state.pendingBatchPoints.length === 0 && prev) {
    queueStrokePoint(prev);
  }
  queueStrokePoint(pt);
});

function finishPointerStroke() {
  if (!state.isPointerDown) return;
  state.isPointerDown = false;
  flushStrokeBatch();
  state.activeStrokeObj = null;
  state.activeStrokeId = null;
}

ui.canvas.addEventListener('pointerup', finishPointerStroke);
ui.canvas.addEventListener('pointercancel', finishPointerStroke);
ui.canvas.addEventListener('pointerleave', finishPointerStroke);

function saveCanvasAsPng() {
  const link = document.createElement('a');
  link.download = `你画我猜_${Date.now()}.png`;
  link.href = ui.canvas.toDataURL('image/png');
  link.click();
  showToast('已保存当前画作', 'success');
}

// ============================================================
// Dual Transport (WebSocket primary, SSE+POST fallback)
// ============================================================
function setConnStatus(status) {
  if (state.mode !== 'online') {
    ui.connIndicator.classList.add('hidden');
    return;
  }
  ui.connIndicator.classList.remove('hidden', 'reconnecting');
  if (status === 'connected') ui.connText.textContent = '已连接';
  else {
    ui.connIndicator.classList.add('reconnecting');
    ui.connText.textContent = '重连中';
  }
}

function startSse(onReady) {
  state.transport = 'sse';
  clearTimeout(state.wsFallbackTimer);
  clearInterval(state.pingTimer);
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
      setConnStatus('connected');
    };
    es.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.type === 'sse_ready') {
        state.sseConnected = true;
        if (msg.serverTime) state.serverTimeOffsetMs = msg.serverTime - Date.now();
        setConnStatus('connected');
        return;
      }
      handleMessage(msg);
    };
    es.onerror = () => {
      state.sseConnected = false;
      if (state.mode === 'online') setConnStatus('reconnecting');
    };
  }
  if (onReady) Promise.resolve().then(() => onReady());
  else if (state.pendingAction) {
    const act = state.pendingAction;
    state.pendingAction = null;
    Promise.resolve().then(() => act());
  }
}

function ensureTransport(onOpen) {
  if (state.transport === 'sse') {
    startSse(onOpen);
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    onOpen?.();
    return;
  }
  if (onOpen) state.pendingAction = onOpen;
  if (state.ws && state.ws.readyState === WebSocket.CONNECTING) return;

  clearTimeout(state.wsFallbackTimer);
  let ws;
  try {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}/ws`);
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
    state.wsConnected = true;
    setConnStatus('connected');
    clearInterval(state.pingTimer);
    state.pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
    }, 15_000);
    if (state.pendingAction) {
      const act = state.pendingAction;
      state.pendingAction = null;
      act();
    } else if (state.mode === 'online' && state.roomCode) {
      sendMsg({ type: 'dg_join_room', code: state.roomCode, name: getEffectiveNickname() });
    }
  });

  ws.addEventListener('message', (e) => {
    try {
      handleMessage(JSON.parse(e.data));
    } catch {
      // ignore
    }
  });

  ws.addEventListener('close', () => {
    state.wsConnected = false;
    clearInterval(state.pingTimer);
    clearTimeout(state.wsFallbackTimer);
    if (!state.wsEverOpened) {
      fallback();
      return;
    }
    if (state.mode === 'online' && state.roomCode) {
      setConnStatus('reconnecting');
      state.reconnectTimer = setTimeout(() => ensureTransport(), 1200);
    }
  });

  ws.addEventListener('error', () => {
    if (!state.wsEverOpened) fallback();
  });
}

function sendMsg(payload) {
  const full = { ...payload, playerToken: state.playerToken };
  if (state.transport === 'sse') {
    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(full),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data && Array.isArray(data.events)) {
          data.events.forEach((evt) => handleMessage(evt));
        }
      })
      .catch(() => showToast('连接画室失败，请重试', 'error'));
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(full));
  }
}

function handleMessage(msg) {
  if (msg.type === 'pong') {
    if (msg.serverTime) state.serverTimeOffsetMs = msg.serverTime - Date.now();
    return;
  }
  if (msg.type === 'dg_error') {
    showToast(msg.message || '操作失败', 'error');
    if (msg.code === 'ROOM_NOT_FOUND') {
      sessionStorage.removeItem('yayin_dg_last_room');
      leaveToLobby();
    }
    return;
  }
  if (msg.type === 'dg_toast') {
    showToast(msg.message, 'info');
    return;
  }
  if (msg.type === 'dg_close_guess') {
    appendCloseHint(msg.guess);
    return;
  }
  if (msg.type === 'dg_joined') {
    state.mode = 'online';
    state.roomCode = msg.state.code;
    state.room = msg.state;
    state.localStrokes = (msg.state.strokes || []).map((s) => ({ ...s, points: s.points.slice() }));
    state.serverTimeOffsetMs = (msg.state.serverTime || Date.now()) - Date.now();
    sessionStorage.setItem('yayin_dg_last_room', msg.state.code);
    updateUrlRoom(msg.state.code);
    enterStudioView();
    redrawAllStrokes(state.localStrokes);
    renderOnlineState();
    renderChat(msg.state.chat || []);
    return;
  }
  if (msg.type === 'dg_state') {
    const prevPhase = state.room?.phase;
    state.room = msg.state;
    state.serverTimeOffsetMs = (msg.state.serverTime || Date.now()) - Date.now();
    const meta = msg.meta || {};

    if (meta.event === 'drawing_start') {
      state.localStrokes = [];
      clearCanvasVisual();
      drawAudio.playStart();
    } else if (meta.event === 'player_guessed') {
      drawAudio.playCorrect();
    } else if (meta.event === 'turn_end' || meta.event === 'game_finished') {
      drawAudio.playRoundEnd();
    } else if (meta.event === 'choosing') {
      state.localStrokes = [];
      clearCanvasVisual();
    } else if (prevPhase !== msg.state.phase && msg.state.strokes) {
      state.localStrokes = msg.state.strokes.map((s) => ({ ...s, points: s.points.slice() }));
      redrawAllStrokes(state.localStrokes);
    }

    renderOnlineState();
    if (msg.state.chat) renderChat(msg.state.chat);
    return;
  }
  if (msg.type === 'dg_stroke_event' && msg.stroke) {
    const s = msg.stroke;
    let existing = state.localStrokes.find((item) => item.id === s.id);
    if (!existing) {
      existing = { id: s.id, color: s.color, size: s.size, tool: s.tool, points: [] };
      state.localStrokes.push(existing);
    }
    existing.points.push(...s.points);
    drawStrokeSegment(existing, s.points);
    return;
  }
  if (msg.type === 'dg_undo_event') {
    const idx = state.localStrokes.findIndex((s) => s.id === msg.strokeId);
    if (idx >= 0) state.localStrokes.splice(idx, 1);
    else state.localStrokes.pop();
    redrawAllStrokes(state.localStrokes);
    return;
  }
  if (msg.type === 'dg_clear_event') {
    state.localStrokes = [];
    clearCanvasVisual();
    return;
  }
  if (msg.type === 'dg_chat_message' && msg.message) {
    if (state.room) state.room.chat = [...(state.room.chat || []), msg.message];
    appendChat(msg.message);
    return;
  }
  if (msg.type === 'dg_left') {
    state.room = null;
    state.roomCode = null;
    sessionStorage.removeItem('yayin_dg_last_room');
  }
}

// ============================================================
// Views & Rendering
// ============================================================
function enterStudioView() {
  const isFree = state.mode === 'free';
  ui.lobbyView.classList.add('hidden');
  ui.studioView.classList.remove('hidden');
  ui.linkBackHall.classList.add('hidden');
  ui.btnBackLobby.classList.remove('hidden');
  ui.roomHeaderInfo.classList.toggle('hidden', isFree);
  ui.playersPanel.classList.toggle('hidden', isFree);
  ui.chatPanel.classList.toggle('hidden', isFree);
  ui.studioLayout.classList.toggle('free-mode', isFree);

  if (isFree) {
    ui.wordPickerOverlay.classList.add('hidden');
    ui.choosingWaitOverlay.classList.add('hidden');
    ui.turnEndOverlay.classList.add('hidden');
    ui.podiumOverlay.classList.add('hidden');
    ui.phaseBadge.textContent = '自由画板';
    ui.promptText.textContent = '随心涂鸦练习，画完可点击「存图」下载 PNG';
    ui.promptHint.classList.add('hidden');
    ui.timerBadge.textContent = '∞';
    ui.drawToolbar.classList.remove('hidden');
    ui.viewerToolbarTip.classList.add('hidden');
    ui.canvas.classList.remove('readonly');
    state.localStrokes = [];
    clearCanvasVisual();
    setConnStatus('connected');
    return;
  }

  setConnStatus(state.wsConnected || state.sseConnected ? 'connected' : 'reconnecting');
  startClockTimer();
}

function leaveToLobby() {
  clearInterval(state.clockTimer);
  state.clockTimer = null;
  if (state.mode === 'online' && state.roomCode) {
    sendMsg({ type: 'dg_leave_room' });
    sessionStorage.removeItem('yayin_dg_last_room');
  }
  state.mode = 'lobby';
  state.roomCode = null;
  state.room = null;
  state.localStrokes = [];
  updateUrlRoom(null);
  ui.studioView.classList.add('hidden');
  ui.lobbyView.classList.remove('hidden');
  ui.linkBackHall.classList.remove('hidden');
  ui.btnBackLobby.classList.add('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.connIndicator.classList.add('hidden');
}

function renderOnlineState() {
  const r = state.room;
  if (!r) return;

  ui.headerRoomCode.textContent = r.code;
  ui.headerRoundTag.textContent = `第 ${r.roundNumber} / ${r.totalRounds} 轮`;

  // Players column
  const onlineCount = r.players.filter((p) => p.connected).length;
  ui.playerCountLabel.textContent = `${onlineCount} / 8 人`;
  ui.playersList.textContent = '';
  const sorted = r.players.slice().sort((a, b) => b.score - a.score);
  sorted.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = `player-row${p.isDrawer ? ' is-drawer' : ''}${p.hasGuessed ? ' guessed' : ''}${!p.connected ? ' offline' : ''}`;
    const rank = document.createElement('span');
    rank.className = 'p-rank';
    rank.textContent = String(idx + 1);
    const name = document.createElement('span');
    name.className = 'p-name';
    name.textContent = p.isMe ? `${p.name}（我）` : p.name;
    row.append(rank, name);
    if (p.isDrawer) {
      const b = document.createElement('span');
      b.className = 'p-badge';
      b.textContent = '画手';
      row.appendChild(b);
    } else if (p.hasGuessed) {
      const b = document.createElement('span');
      b.className = 'p-badge ok';
      b.textContent = '已猜对';
      row.appendChild(b);
    } else if (p.isHost && r.phase === 'waiting') {
      const b = document.createElement('span');
      b.className = 'p-badge';
      b.textContent = '房主';
      row.appendChild(b);
    }
    const sc = document.createElement('span');
    sc.className = 'p-score';
    sc.textContent = String(p.score);
    row.appendChild(sc);
    ui.playersList.appendChild(row);
  });

  const canHostStart = r.phase === 'waiting' && r.isHost && onlineCount >= 2;
  ui.btnStartGame.classList.toggle('hidden', !canHostStart);
  ui.waitingHint.classList.toggle('hidden', !(r.phase === 'waiting' && !canHostStart));
  if (r.phase === 'waiting' && !canHostStart) {
    ui.waitingHint.textContent = onlineCount < 2 ? '至少需要 2 名玩家，点击顶部「邀友」分享链接' : '等待房主点击「开始游戏」…';
  }

  // Overlays reset
  ui.wordPickerOverlay.classList.add('hidden');
  ui.choosingWaitOverlay.classList.add('hidden');
  ui.turnEndOverlay.classList.add('hidden');
  ui.podiumOverlay.classList.add('hidden');
  ui.promptHint.classList.add('hidden');

  if (r.phase === 'waiting') {
    ui.phaseBadge.textContent = '等待开始';
    ui.promptText.textContent = `房号 ${r.code} · 等待好友入座`;
  } else if (r.phase === 'choosing') {
    ui.phaseBadge.textContent = '选题中';
    ui.promptText.textContent = r.isDrawer ? '请从画板中选择一个词语' : `等待 ${r.drawerName} 选题…`;
    if (r.isDrawer && r.wordChoices) {
      ui.wordChoicesRow.textContent = '';
      r.wordChoices.forEach((wc, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'word-choice-btn';
        const strong = document.createElement('strong');
        strong.textContent = wc.word;
        const cat = document.createElement('span');
        cat.textContent = `${wc.categoryLabel} · ${Array.from(wc.word).length} 字`;
        b.append(strong, cat);
        b.addEventListener('click', () => sendMsg({ type: 'dg_pick_word', index: idx }));
        ui.wordChoicesRow.appendChild(b);
      });
      ui.btnRerollWords.classList.toggle('hidden', !r.canReroll);
      ui.wordPickerOverlay.classList.remove('hidden');
    } else {
      ui.choosingWaitTitle.textContent = `${r.drawerName || '画手'} 正在选题…`;
      ui.choosingWaitOverlay.classList.remove('hidden');
    }
  } else if (r.phase === 'drawing') {
    const info = r.wordInfo;
    ui.phaseBadge.textContent = r.isDrawer ? '正在作画' : '抢答猜词';
    if (info) {
      if (info.word) {
        ui.promptText.textContent = r.isDrawer ? `题目：${info.word}` : `已猜对：${info.word}`;
      } else {
        ui.promptText.textContent = `${info.masked}（${info.length} 字）`;
      }
      const hintParts = [info.categoryLabel];
      if (info.hint) hintParts.push(info.hint);
      ui.promptHint.textContent = hintParts.join(' · ');
      ui.promptHint.classList.remove('hidden');
    }
  } else if (r.phase === 'turn_end') {
    ui.phaseBadge.textContent = '答案揭晓';
    ui.promptText.textContent = `答案：${r.wordInfo?.word || '--'}`;
    ui.revealWord.textContent = r.wordInfo?.word || '--';
    ui.revealClue.textContent = r.wordInfo?.hint || '';
    ui.btnSkipReveal.classList.toggle('hidden', !(r.isHost || r.isDrawer));
    ui.turnEndOverlay.classList.remove('hidden');
  } else if (r.phase === 'finished') {
    ui.phaseBadge.textContent = '已结束';
    ui.promptText.textContent = '本场画局圆满结束！';
    ui.podiumList.textContent = '';
    sorted.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = `podium-row${idx === 0 ? ' top1' : ''}`;
      const rk = document.createElement('span');
      rk.textContent = idx === 0 ? '🏆' : `#${idx + 1}`;
      const nm = document.createElement('span');
      nm.textContent = p.name;
      const sc = document.createElement('span');
      sc.className = 'podium-score';
      sc.textContent = `${p.score} 分`;
      row.append(rk, nm, sc);
      ui.podiumList.appendChild(row);
    });
    ui.btnPlayAgain.classList.toggle('hidden', !r.isHost);
    ui.podiumOverlay.classList.remove('hidden');
  }

  // Toolbar visibility
  const drawable = r.phase === 'drawing' && r.isDrawer;
  ui.canvas.classList.toggle('readonly', !drawable);
  ui.drawToolbar.classList.toggle('hidden', !drawable && r.phase !== 'waiting');
  ui.viewerToolbarTip.classList.toggle('hidden', !(r.phase === 'drawing' && !r.isDrawer));
  ui.inputChat.placeholder = r.phase === 'drawing' && !r.isDrawer && !r.hasGuessed ? '输入你的猜测答案…' : '说点什么…';

  updateTimerDisplay();
}

function updateTimerDisplay() {
  if (state.mode !== 'online' || !state.room || !state.room.deadline) {
    ui.timerBadge.textContent = state.mode === 'free' ? '∞' : '--';
    ui.timerBadge.classList.remove('urgent');
    return;
  }
  const serverNow = Date.now() + state.serverTimeOffsetMs;
  const rem = Math.max(0, Math.ceil((state.room.deadline - serverNow) / 1000));
  ui.timerBadge.textContent = `${rem}s`;
  const urgent = state.room.phase === 'drawing' && rem <= 10;
  ui.timerBadge.classList.toggle('urgent', urgent);
  if (urgent && rem > 0 && state.lastTickSec !== rem) {
    state.lastTickSec = rem;
    drawAudio.playTick();
  }
}

function startClockTimer() {
  clearInterval(state.clockTimer);
  state.lastTickSec = null;
  state.clockTimer = setInterval(updateTimerDisplay, 250);
}

function createChatEl(m) {
  const div = document.createElement('div');
  if (m.type === 'system') {
    div.className = 'chat-msg system';
    div.textContent = m.text;
    return div;
  }
  div.className = 'chat-msg';
  const sender = document.createElement('span');
  sender.className = `chat-sender${m.isDrawer ? ' drawer' : ''}`;
  sender.textContent = `${m.sender}：`;
  const txt = document.createElement('span');
  txt.textContent = m.text;
  div.append(sender, txt);
  return div;
}

function renderChat(list) {
  ui.chatMessages.textContent = '';
  list.forEach((m) => ui.chatMessages.appendChild(createChatEl(m)));
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

function appendChat(m) {
  ui.chatMessages.appendChild(createChatEl(m));
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

function appendCloseHint(guess) {
  const div = document.createElement('div');
  div.className = 'chat-msg close';
  div.textContent = `「${guess}」很接近了！再试试～`;
  ui.chatMessages.appendChild(div);
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

// ============================================================
// Event Listeners
// ============================================================
document.querySelectorAll('[data-time]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-time]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.selectedTime = Number(b.dataset.time);
  });
});
document.querySelectorAll('[data-rounds]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-rounds]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.selectedRounds = Number(b.dataset.rounds);
  });
});
document.querySelectorAll('.size-btn').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.size-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.size = Number(b.dataset.size);
  });
});

ui.btnRandomName.addEventListener('click', () => {
  const n = randomName();
  ui.inputNickname.value = n;
  state.nickname = n;
  localStorage.setItem('yayin_nickname', n);
});

ui.btnCreateRoom.addEventListener('click', () => {
  ensureTransport(() => {
    sendMsg({
      type: 'dg_create_room',
      name: getEffectiveNickname(),
      drawTime: state.selectedTime,
      rounds: state.selectedRounds,
      category: ui.selectCategory.value,
    });
  });
});

ui.btnFreeDraw.addEventListener('click', () => {
  state.mode = 'free';
  updateUrlRoom(null);
  enterStudioView();
});

function joinByCode(raw, silent = false) {
  const code = extractRoomCode(raw);
  if (code.length < 4) {
    if (!silent) {
      ui.joinHint.textContent = '请输入有效的六位房号';
      ui.joinHint.className = 'field-hint error';
    }
    return;
  }
  ensureTransport(() => {
    sendMsg({ type: 'dg_join_room', code, name: getEffectiveNickname() });
  });
}

ui.btnJoinRoom.addEventListener('click', () => joinByCode(ui.inputRoomCode.value));
ui.inputRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinByCode(ui.inputRoomCode.value);
});
ui.btnInviteDismiss.addEventListener('click', () => {
  ui.inviteBanner.classList.add('hidden');
  ui.inputRoomCode.value = '';
  updateUrlRoom(null);
});

ui.btnBackLobby.addEventListener('click', leaveToLobby);
ui.btnStartGame.addEventListener('click', () => sendMsg({ type: 'dg_start_game' }));
ui.btnRerollWords.addEventListener('click', () => sendMsg({ type: 'dg_reroll_words' }));
ui.btnSkipReveal.addEventListener('click', () => sendMsg({ type: 'dg_skip_turn_end' }));
ui.btnPlayAgain.addEventListener('click', () => sendMsg({ type: 'dg_start_game' }));

ui.btnToolEraser.addEventListener('click', () => {
  state.tool = state.tool === 'eraser' ? 'pen' : 'eraser';
  ui.btnToolEraser.classList.toggle('active', state.tool === 'eraser');
});
ui.btnToolUndo.addEventListener('click', () => {
  if (state.localStrokes.length === 0) return;
  if (state.mode === 'online' && canDrawNow()) {
    state.localStrokes.pop();
    redrawAllStrokes(state.localStrokes);
    sendMsg({ type: 'dg_undo' });
  } else if (state.mode === 'free') {
    state.localStrokes.pop();
    redrawAllStrokes(state.localStrokes);
  }
});
ui.btnToolClear.addEventListener('click', () => {
  if (!canDrawNow()) return;
  state.localStrokes = [];
  clearCanvasVisual();
  if (state.mode === 'online') sendMsg({ type: 'dg_clear' });
});
ui.btnToolSave.addEventListener('click', saveCanvasAsPng);
ui.btnSavePngEnd.addEventListener('click', saveCanvasAsPng);

ui.btnCopyCode.addEventListener('click', () => {
  if (state.roomCode) copyText(state.roomCode, `已复制房号：${state.roomCode}`);
});
ui.btnCopyLink.addEventListener('click', () => {
  if (state.roomCode) {
    copyText(`${window.location.origin}/games/draw/?room=${state.roomCode}`, '已复制画室邀请链接');
  }
});

ui.btnSound.addEventListener('click', () => {
  const muted = drawAudio.toggleMute();
  ui.btnSound.classList.toggle('muted', muted);
  showToast(muted ? '已静音' : '已开启音效', 'info', 1300);
});
ui.btnRules.addEventListener('click', () => ui.rulesModal.classList.remove('hidden'));
ui.btnCloseRules.addEventListener('click', () => ui.rulesModal.classList.add('hidden'));
ui.rulesModal.addEventListener('click', (e) => {
  if (e.target === ui.rulesModal) ui.rulesModal.classList.add('hidden');
});

ui.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.mode !== 'online') return;
  const txt = ui.inputChat.value.trim();
  if (!txt) return;
  sendMsg({ type: 'dg_chat', text: txt });
  ui.inputChat.value = '';
});

// Check invite link on load
(async function checkInvite() {
  const params = new URLSearchParams(window.location.search);
  const code = extractRoomCode(params.get('room') || '');
  if (!code) return;
  ui.inputRoomCode.value = code;
  if (sessionStorage.getItem('yayin_dg_last_room') === code) {
    joinByCode(code, true);
    return;
  }
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    if (!res.ok) return;
    const info = await res.json();
    ui.inviteBanner.classList.remove('hidden');
    ui.inviteRoomCode.textContent = info.code;
    ui.inviteRoomMeta.textContent = `${info.seatedCount || 0} 人在画室`;
  } catch {
    // ignore
  }
})();
