import {
  BOARD_PX,
  COOP_MAPS,
  DIR_DOWN,
  DIR_LEFT,
  DIR_RIGHT,
  DIR_UP,
  DIR_VEC,
  PVP_MAPS,
  SUB_GRID,
  SUB_SIZE,
  TANK_HALF,
  TILE_BASE_A,
  TILE_BASE_B,
  TILE_BRICK,
  TILE_BUSH,
  TILE_ICE,
  TILE_STEEL,
  TILE_WATER,
  createGameState,
  encodeGrid,
  serializeSnapshot,
  stepGame,
} from './tank-engine.js';
import { tankAudio } from './tank-audio.js';

const CALLSIGNS = ['青隼', '铁壁', '苍狼', '玄武', '赤狐', '烽火', '破军', '惊鸿'];
const randomName = () => CALLSIGNS[Math.floor(Math.random() * CALLSIGNS.length)];

function getPlayerToken() {
  let tok = sessionStorage.getItem('yayin_tank_token');
  if (!tok) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    tok = 'tnk_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem('yayin_tank_token', tok);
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
  headerModeTag: $('header-mode-tag'),
  btnCopyCode: $('btn-copy-code'),
  btnCopyLink: $('btn-copy-link'),
  connIndicator: $('conn-indicator'),
  connText: $('conn-text'),
  connPing: $('conn-ping'),
  btnRules: $('btn-rules'),
  btnCloseRules: $('btn-close-rules'),
  rulesModal: $('rules-modal'),
  btnSound: $('btn-sound'),

  // Lobby
  lobbyView: $('tank-lobby-view'),
  inviteBanner: $('invite-banner'),
  inviteRoomCode: $('invite-room-code'),
  inviteRoomMeta: $('invite-room-meta'),
  btnInviteDismiss: $('btn-invite-dismiss'),
  inputNickname: $('input-nickname'),
  btnRandomName: $('btn-random-name'),
  pvpOptionsRow: $('pvp-options-row'),
  selectMap: $('select-map'),
  chkFf: $('chk-ff'),
  btnSoloStart: $('btn-solo-start'),
  btnLocal2p: $('btn-local-2p'),
  btnCreateRoom: $('btn-create-room'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  joinHint: $('join-hint'),

  // Battle
  battleView: $('tank-battle-view'),
  hudStageLabel: $('hud-stage-label'),
  hudTimer: $('hud-timer'),
  hudScoreLabel: $('hud-score-label'),
  hudAlertTag: $('hud-alert-tag'),
  canvas: $('tank-canvas'),
  waitingOverlay: $('waiting-overlay'),
  waitingCode: $('waiting-code'),
  waitingModeDesc: $('waiting-mode-desc'),
  waitingTeams: $('waiting-teams'),
  btnSwitchTeam: $('btn-switch-team'),
  btnWaitCopy: $('btn-wait-copy'),
  btnFillBots: $('btn-fill-bots'),
  btnStartNow: $('btn-start-now'),
  resultOverlay: $('result-overlay'),
  resultBadge: $('result-badge'),
  resultTitle: $('result-title'),
  resultSub: $('result-sub'),
  resultStats: $('result-stats'),
  btnNextAction: $('btn-next-action'),
  btnResultLobby: $('btn-result-lobby'),
  spectatorBar: $('spectator-bar'),
  btnTakeBot: $('btn-take-bot'),

  coopEnemiesCard: $('coop-enemies-card'),
  enemyCountNum: $('enemy-count-num'),
  enemyIconsGrid: $('enemy-icons-grid'),
  seriesScoreTag: $('series-score-tag'),
  rosterList: $('roster-list'),
  ctrlHint: $('ctrl-hint'),
  chatCard: $('chat-card'),
  chatMessages: $('chat-messages'),
  quickPhrases: $('quick-phrases'),
  chatForm: $('chat-form'),
  inputChat: $('input-chat'),
  touchControls: $('touch-controls'),
  touchDpad: $('touch-dpad'),
  touchFire: $('touch-fire'),
  touchAutofire: $('touch-autofire'),
  toastContainer: $('toast-container'),
};

const ctx = ui.canvas.getContext('2d');

const state = {
  inBattle: false,
  isLocal: false,
  playerToken: getPlayerToken(),
  nickname: localStorage.getItem('yayin_nickname') || randomName(),

  // Lobby options
  mode: 'coop', // 'coop' | 'pvp_base' | 'pvp_elim'
  teamSize: 1,
  bo: 1,
  mapIndex: 0,

  // Transport (online)
  transport: 'ws',
  ws: null,
  wsConnected: false,
  wsEverOpened: false,
  wsFallbackTimer: null,
  eventSource: null,
  sseConnected: false,
  pendingAction: null,
  pingTimer: null,
  pingMs: null,
  pingInFlight: false,

  roomCode: null,
  room: null,

  // Local simulation
  localGame: null,
  localSeriesWins: { 0: 0, 1: 0 },
  localStage: 1,

  // Rendering & VFX
  mapArr: new Uint8Array(SUB_GRID * SUB_GRID),
  prevSnap: null,
  currSnap: null,
  snapAt: 0,
  rafId: 0,
  lastFrameAt: 0,
  lastHudUpdateAt: 0,
  particles: [],
  tracks: [],
  shake: 0,
  chatKeys: [],
  announcedSuddenDeath: false,
  endPlayedForPhase: false,
};

ui.inputNickname.value = state.nickname;
ui.btnSound.classList.toggle('muted', tankAudio.isMuted());

// Populate map options for selected mode
function refreshLobbyOptions() {
  const isCoop = state.mode === 'coop';
  ui.pvpOptionsRow.classList.toggle('hidden', isCoop);
  const maps = isCoop ? COOP_MAPS : PVP_MAPS;
  ui.selectMap.textContent = '';
  maps.forEach((m, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = `${idx + 1}. ${m.name}`;
    ui.selectMap.appendChild(opt);
  });
  state.mapIndex = Math.min(state.mapIndex, maps.length - 1);
  ui.selectMap.value = String(state.mapIndex);
  ui.btnLocal2p.textContent = isCoop ? '同屏双人守城' : '同屏双人对决';
}
refreshLobbyOptions();

function showToast(msg, variant = 'info', ms = 2200) {
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.textContent = msg;
  ui.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, ms);
}

async function copyText(text, okMsg) {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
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

function modeLabel(mode, teamSize = 1) {
  if (mode === 'coop') return '双人守城';
  if (mode === 'pvp_elim') return `PVP 歼灭 · ${teamSize === 2 ? '2v2' : '1v1'}`;
  return `PVP 基地 · ${teamSize === 2 ? '2v2' : '1v1'}`;
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

// ============================================================
// Dual Transport (WebSocket primary + SSE/POST fallback)
// ============================================================
function updatePingBadge() {
  if (!ui.connPing) return;
  if (!state.inBattle || state.isLocal || state.pingMs === null) {
    ui.connPing.classList.add('hidden');
    ui.connIndicator.classList.remove('ping-warn', 'ping-bad');
    return;
  }
  ui.connPing.textContent = `${state.pingMs}ms`;
  ui.connPing.classList.remove('hidden');
  ui.connIndicator.classList.remove('ping-warn', 'ping-bad');
  if (state.pingMs >= 180) ui.connIndicator.classList.add('ping-bad');
  else if (state.pingMs >= 80) ui.connIndicator.classList.add('ping-warn');
}

function sendPingProbe() {
  if (!state.inBattle || state.isLocal) return;
  if (state.transport === 'sse') {
    if (state.pingInFlight) return;
    state.pingInFlight = true;
    const t0 = performance.now();
    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'ping', clientTime: t0, playerToken: state.playerToken }),
    })
      .then((r) => r.json())
      .then(() => {
        state.pingMs = Math.max(1, Math.round(performance.now() - t0));
        updatePingBadge();
      })
      .catch(() => {})
      .finally(() => {
        state.pingInFlight = false;
      });
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'ping', clientTime: performance.now() }));
  }
}

function stopPingLoop() {
  if (state.pingTimer) {
    clearInterval(state.pingTimer);
    state.pingTimer = null;
  }
}

function startPingLoop() {
  stopPingLoop();
  if (state.isLocal) return;
  sendPingProbe();
  state.pingTimer = setInterval(sendPingProbe, 2000);
}

function setConnStatus(status) {
  if (!state.inBattle || state.isLocal) {
    ui.connIndicator.classList.add('hidden');
    return;
  }
  ui.connIndicator.classList.remove('hidden', 'reconnecting');
  if (status === 'connected') {
    ui.connText.textContent = '已连接';
    updatePingBadge();
  } else {
    ui.connIndicator.classList.remove('ping-warn', 'ping-bad');
    ui.connIndicator.classList.add('reconnecting');
    ui.connText.textContent = '重连中';
    ui.connPing?.classList.add('hidden');
  }
}

function startSse(onReady) {
  state.transport = 'sse';
  clearTimeout(state.wsFallbackTimer);
  stopPingLoop();
  if (state.ws) {
    try {
      state.ws.onclose = null;
      state.ws.onerror = null;
      state.ws.close();
    } catch { /* ignore */ }
    state.ws = null;
  }
  if (!state.eventSource || state.eventSource.readyState === EventSource.CLOSED) {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(state.playerToken)}`);
    state.eventSource = es;
    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'sse_ready') {
          state.sseConnected = true;
          setConnStatus('connected');
          startPingLoop();
          return;
        }
        handleMessage(msg);
      } catch { /* ignore */ }
    };
    es.onopen = () => {
      state.sseConnected = true;
      setConnStatus('connected');
      startPingLoop();
    };
    es.onerror = () => {
      state.sseConnected = false;
      stopPingLoop();
      if (state.inBattle && !state.isLocal) setConnStatus('reconnecting');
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
    if (switched) { ws.close(); return; }
    clearTimeout(state.wsFallbackTimer);
    state.wsEverOpened = true;
    state.wsConnected = true;
    setConnStatus('connected');
    startPingLoop();
    if (state.pendingAction) {
      const act = state.pendingAction;
      state.pendingAction = null;
      act();
    } else if (state.inBattle && !state.isLocal && state.roomCode) {
      sendMsg({ type: 'tank_join_room', code: state.roomCode, name: getEffectiveNickname() });
    }
  });
  ws.addEventListener('message', (e) => {
    try { handleMessage(JSON.parse(e.data)); } catch { /* ignore */ }
  });
  ws.addEventListener('close', () => {
    state.wsConnected = false;
    stopPingLoop();
    clearTimeout(state.wsFallbackTimer);
    if (!state.wsEverOpened) { fallback(); return; }
    if (state.inBattle && !state.isLocal && state.roomCode) setConnStatus('reconnecting');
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
      .then((d) => {
        if (d && Array.isArray(d.events)) d.events.forEach((evt) => handleMessage(evt));
      })
      .catch(() => {});
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(full));
}

// ============================================================
// Keyboard & Touch Input
// ============================================================
const keys = new Set();
const touchState = { up: false, down: false, left: false, right: false, fire: false, autoFire: false };
let lastSentInputSig = '';

function readPlayer1Input() {
  return {
    up: keys.has('KeyW') || (!state.isLocal && keys.has('ArrowUp')) || touchState.up,
    down: keys.has('KeyS') || (!state.isLocal && keys.has('ArrowDown')) || touchState.down,
    left: keys.has('KeyA') || (!state.isLocal && keys.has('ArrowLeft')) || touchState.left,
    right: keys.has('KeyD') || (!state.isLocal && keys.has('ArrowRight')) || touchState.right,
    fire: keys.has('KeyJ') || keys.has('Space') || touchState.fire || touchState.autoFire,
  };
}

function readPlayer2Input() {
  return {
    up: keys.has('ArrowUp'),
    down: keys.has('ArrowDown'),
    left: keys.has('ArrowLeft'),
    right: keys.has('ArrowRight'),
    fire: keys.has('Enter') || keys.has('Period') || keys.has('Numpad0'),
  };
}

function sendOnlineInputIfChanged(force = false) {
  if (!state.inBattle || state.isLocal || !state.room || state.room.phase !== 'playing') return;
  if (state.room.myRole !== 'player') return;
  const inp = readPlayer1Input();
  const sig = `${+inp.up}${+inp.down}${+inp.left}${+inp.right}${+inp.fire}`;
  if (!force && sig === lastSentInputSig) return;
  lastSentInputSig = sig;
  sendMsg({ type: 'tank_input', ...inp });
}

window.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    if (state.inBattle) e.preventDefault();
  }
  keys.add(e.code);
  sendOnlineInputIfChanged();
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  sendOnlineInputIfChanged();
});

const dpadButtons = {};
ui.touchControls.querySelectorAll('[data-dir]').forEach((btn) => {
  dpadButtons[btn.dataset.dir] = btn;
});

function setTouchDirection(dir) {
  const dirs = ['up', 'down', 'left', 'right'];
  for (const d of dirs) {
    const active = d === dir;
    touchState[d] = active;
    dpadButtons[d]?.classList.toggle('pressed', active);
  }
  sendOnlineInputIfChanged();
}

function resetTouchControls() {
  setTouchDirection(null);
  touchState.fire = false;
  touchState.autoFire = false;
  ui.touchFire?.classList.remove('pressed');
  ui.touchAutofire?.classList.remove('active');
  ui.touchAutofire?.setAttribute('aria-pressed', 'false');
}

window.addEventListener('blur', () => {
  keys.clear();
  resetTouchControls();
  sendOnlineInputIfChanged(true);
});

// Continuous thumb-slide D-pad (supports seamless thumb sliding across directions)
let dpadPointerId = null;
function resolveDpadDirection(e) {
  if (!ui.touchDpad) return null;
  const directDir = e.type === 'pointerdown' ? e.target?.closest?.('[data-dir]')?.dataset?.dir : null;
  if (directDir) return directDir;
  const rect = ui.touchDpad.getBoundingClientRect();
  const dx = e.clientX - (rect.left + rect.width / 2);
  const dy = e.clientY - (rect.top + rect.height / 2);
  if (Math.hypot(dx, dy) < 10) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

if (ui.touchDpad) {
  ui.touchDpad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dpadPointerId = e.pointerId;
    ui.touchDpad.setPointerCapture?.(e.pointerId);
    setTouchDirection(resolveDpadDirection(e));
  });
  ui.touchDpad.addEventListener('pointermove', (e) => {
    if (dpadPointerId !== e.pointerId) return;
    e.preventDefault();
    setTouchDirection(resolveDpadDirection(e));
  });
  const releaseDpad = (e) => {
    if (dpadPointerId !== e.pointerId) return;
    dpadPointerId = null;
    setTouchDirection(null);
  };
  ui.touchDpad.addEventListener('pointerup', releaseDpad);
  ui.touchDpad.addEventListener('pointercancel', releaseDpad);
}

// Multi-touch independent fire button
let firePointerId = null;
ui.touchFire.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  firePointerId = e.pointerId;
  ui.touchFire.setPointerCapture?.(e.pointerId);
  touchState.fire = true;
  ui.touchFire.classList.add('pressed');
  sendOnlineInputIfChanged();
});
const releaseFire = (e) => {
  if (firePointerId !== null && e.pointerId !== firePointerId) return;
  firePointerId = null;
  touchState.fire = false;
  ui.touchFire.classList.remove('pressed');
  sendOnlineInputIfChanged();
};
ui.touchFire.addEventListener('pointerup', releaseFire);
ui.touchFire.addEventListener('pointercancel', releaseFire);

// Auto-fire toggle for effortless phone play
if (ui.touchAutofire) {
  ui.touchAutofire.addEventListener('click', () => {
    touchState.autoFire = !touchState.autoFire;
    ui.touchAutofire.classList.toggle('active', touchState.autoFire);
    ui.touchAutofire.setAttribute('aria-pressed', String(touchState.autoFire));
    sendOnlineInputIfChanged(true);
  });
}

// ============================================================
// Message Handling
// ============================================================
function applyMapString(str) {
  if (!str || str.length < SUB_GRID * SUB_GRID) return;
  for (let i = 0; i < SUB_GRID * SUB_GRID; i += 1) {
    state.mapArr[i] = str.charCodeAt(i) - 48;
  }
}

function handleEvents(events) {
  if (!Array.isArray(events)) return;
  for (const ev of events) {
    if (ev.type === 'fire') {
      tankAudio.playFire();
      spawnMuzzleParticles(ev.x, ev.y, ev.dir);
    } else if (ev.type === 'hit_brick') {
      tankAudio.playBrick();
      spawnDebris(ev.x, ev.y, '#b65438', 7, 110);
    } else if (ev.type === 'hit_steel' || ev.type === 'armor_hit') {
      tankAudio.playSteel();
      spawnDebris(ev.x, ev.y, '#ffe4a1', 5, 95);
    } else if (ev.type === 'bullet_clash') {
      tankAudio.playSteel();
      spawnDebris(ev.x, ev.y, '#fff0c4', 8, 130);
    } else if (ev.type === 'explode') {
      tankAudio.playExplode(Boolean(ev.big));
      spawnExplosion(ev.x, ev.y, ev.big ? 22 : 12);
      state.shake = Math.max(state.shake, ev.big ? 7 : 3);
    } else if (ev.type === 'base_hit') {
      tankAudio.playExplode(true);
      spawnExplosion(ev.x, ev.y, 34);
      state.shake = 12;
    } else if (ev.type === 'powerup') {
      tankAudio.playPowerup();
      spawnDebris(ev.x, ev.y, '#f5d17a', 12, 130);
      showToast(powerupText(ev.kind), 'success', 1700);
    } else if (ev.type === 'friendly_stun') {
      tankAudio.playStun();
      spawnDebris(ev.x, ev.y, '#88d4ff', 8, 80);
    } else if (ev.type === 'sudden_death') {
      if (!state.announcedSuddenDeath) {
        state.announcedSuddenDeath = true;
        showToast('钢板已酥化！任意炮弹均可击穿！', 'error', 2800);
      }
    }
  }
}

function powerupText(kind) {
  if (kind === 'star') return '★ 火力强化升级！';
  if (kind === 'shield') return '🛡 获得无敌护盾！';
  if (kind === 'freeze') return '⏱ 敌方冻结！';
  if (kind === 'shovel') return '🧱 基地钢墙加固！';
  if (kind === 'bomb') return '💣 高爆清屏冲击！';
  if (kind === 'life') return '+1 生命增援！';
  return '获得补给！';
}

function handleMessage(msg) {
  if (msg.type === 'pong') {
    if (Number.isFinite(msg.clientTime)) {
      state.pingMs = Math.max(1, Math.round(performance.now() - msg.clientTime));
      updatePingBadge();
    }
    return;
  }
  if (msg.type === 'tank_error') {
    showToast(msg.message || '操作失败', 'error');
    if (msg.code === 'ROOM_NOT_FOUND') {
      sessionStorage.removeItem('yayin_tank_last_room');
      leaveToLobby();
    }
    return;
  }
  if (msg.type === 'tank_joined') {
    state.isLocal = false;
    state.inBattle = true;
    state.roomCode = msg.room.code;
    state.room = msg.room;
    state.prevSnap = null;
    state.currSnap = null;
    state.particles = [];
    state.tracks = [];
    state.announcedSuddenDeath = false;
    state.endPlayedForPhase = false;
    lastSentInputSig = '';
    sessionStorage.setItem('yayin_tank_last_room', msg.room.code);
    updateUrlRoom(msg.room.code);
    enterBattleView();
    startPingLoop();
    renderRoomOverlays();
    syncChat(msg.room.chat || [], true);
    return;
  }
  if (msg.type === 'tank_room_state') {
    state.room = msg.room;
    if (msg.room.phase === 'playing' && !state.endPlayedForPhase) {
      // Fresh round reset check
    }
    if (msg.room.phase === 'playing') {
      state.endPlayedForPhase = false;
      state.announcedSuddenDeath = false;
    }
    renderRoomOverlays();
    if (msg.room.chat) syncChat(msg.room.chat, false);
    return;
  }
  if (msg.type === 'tank_snapshot' && msg.snap) {
    state.prevSnap = state.currSnap;
    state.currSnap = msg.snap;
    state.snapAt = performance.now();
    if (msg.snap.mapStr) applyMapString(msg.snap.mapStr);
    handleEvents(msg.snap.events);
    if (msg.snap.phase === 'ended' && !state.endPlayedForPhase) {
      state.endPlayedForPhase = true;
      const myTeam = state.room ? state.room.myTeam : 0;
      tankAudio.playOutcome(msg.snap.winnerTeam === myTeam || msg.snap.winnerTeam === -1);
      renderRoomOverlays();
    }
    return;
  }
  if (msg.type === 'tank_chat_message' && msg.message) {
    if (state.room) state.room.chat = [...(state.room.chat || []), msg.message];
    appendChat(msg.message);
    return;
  }
  if (msg.type === 'tank_left') {
    state.room = null;
    state.roomCode = null;
    sessionStorage.removeItem('yayin_tank_last_room');
  }
}

// ============================================================
// Local Same-Screen 2-Player Mode
// ============================================================
function startLocalMatch({ advanceStage = false, resetSeries = true } = {}) {
  state.isLocal = true;
  state.inBattle = true;
  state.roomCode = null;
  state.room = null;
  state.particles = [];
  state.tracks = [];
  state.announcedSuddenDeath = false;
  state.endPlayedForPhase = false;
  if (resetSeries) {
    state.localSeriesWins = { 0: 0, 1: 0 };
    state.localStage = 1;
  } else if (advanceStage && state.mode === 'coop') {
    state.localStage += 1;
    state.mapIndex = (state.mapIndex + 1) % COOP_MAPS.length;
  }

  const isCoop = state.mode === 'coop';
  const players = isCoop
    ? [
        { id: 'p_0', name: 'P1 蓝金', team: 0, isBot: false },
        { id: 'p_1', name: 'P2 苍青', team: 0, isBot: false },
      ]
    : [
        { id: 'p_0', name: 'P1 蓝金', team: 0, isBot: false },
        { id: 'p_1', name: 'P2 朱红', team: 1, isBot: false },
      ];

  state.localGame = createGameState({
    mode: state.mode,
    mapIndex: state.mapIndex,
    friendlyFire: ui.chkFf.checked,
    targetKills: 5,
    durationSec: 90,
    stage: state.localStage,
    players,
  });
  const initSnap = serializeSnapshot(state.localGame, true);
  state.prevSnap = initSnap;
  state.currSnap = initSnap;
  state.snapAt = performance.now();
  applyMapString(initSnap.mapStr);

  enterBattleView();
  renderRoomOverlays();
  showToast(
    isCoop ? 'P1: WASD+J / P2: 方向键+回车' : '同屏对决：P1 WASD+J vs P2 方向键+回车',
    'success',
    2800
  );
}

// ============================================================
// Views & HUD Rendering
// ============================================================
function enterBattleView() {
  ui.lobbyView.classList.add('hidden');
  ui.battleView.classList.remove('hidden');
  ui.linkBackHall.classList.add('hidden');
  ui.btnBackLobby.classList.remove('hidden');
  ui.roomHeaderInfo.classList.toggle('hidden', state.isLocal);
  ui.chatCard.classList.toggle('hidden', state.isLocal);
  ui.ctrlHint.innerHTML = state.isLocal
    ? 'P1：<code>WASD</code> + <code>J</code>/<code>空格</code>　P2：<code>↑↓←→</code> + <code>回车</code>'
    : '移动：<code>WASD</code> / <code>方向键</code>　开火：<code>空格</code> / <code>J</code>';
  setConnStatus(state.wsConnected || state.sseConnected ? 'connected' : 'reconnecting');
  if (!state.rafId) {
    state.lastFrameAt = performance.now();
    state.rafId = requestAnimationFrame(renderLoop);
  }
}

function leaveToLobby() {
  if (state.inBattle && !state.isLocal && state.roomCode) {
    sendMsg({ type: 'tank_leave_room' });
    sessionStorage.removeItem('yayin_tank_last_room');
  }
  state.inBattle = false;
  state.isLocal = false;
  state.roomCode = null;
  state.room = null;
  state.localGame = null;
  state.pingMs = null;
  stopPingLoop();
  state.prevSnap = null;
  state.currSnap = null;
  state.particles = [];
  state.tracks = [];
  state.chatKeys = [];
  lastSentInputSig = '';
  keys.clear();
  resetTouchControls();
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }
  updateUrlRoom(null);
  ui.battleView.classList.add('hidden');
  ui.lobbyView.classList.remove('hidden');
  ui.linkBackHall.classList.remove('hidden');
  ui.btnBackLobby.classList.add('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.connIndicator.classList.add('hidden');
  ui.waitingOverlay.classList.add('hidden');
  ui.resultOverlay.classList.add('hidden');
}

function renderRoomOverlays() {
  const isLocal = state.isLocal;
  const snap = state.currSnap;
  const r = state.room;

  if (!isLocal && r) {
    ui.headerRoomCode.textContent = r.code;
    ui.headerModeTag.textContent = modeLabel(r.rules.mode, r.rules.teamSize);
  }

  // Spectator bar
  const isSpec = !isLocal && r && r.myRole === 'spectator' && r.phase !== 'waiting';
  ui.spectatorBar.classList.toggle('hidden', !isSpec);
  ui.btnTakeBot.classList.toggle('hidden', !(isSpec && r.hasBotSeat));

  // Waiting overlay
  const showWait = !isLocal && r && r.phase === 'waiting';
  ui.waitingOverlay.classList.toggle('hidden', !showWait);
  if (showWait) {
    ui.waitingCode.textContent = r.code;
    ui.waitingModeDesc.textContent = `${modeLabel(r.rules.mode, r.rules.teamSize)}${r.rules.friendlyFire ? ' · 误伤定身' : ''}`;
    ui.waitingTeams.textContent = '';

    const teams = r.rules.mode === 'coop' ? [0] : [0, 1];
    const perTeam = r.rules.mode === 'coop' ? 2 : r.rules.teamSize === 2 ? 2 : 1;
    teams.forEach((team) => {
      const box = document.createElement('div');
      box.className = `team-box team-${team}`;
      const title = document.createElement('div');
      title.className = 'team-title';
      title.textContent = r.rules.mode === 'coop' ? '守城搭档（蓝金）' : team === 0 ? '蓝金阵营（下）' : '朱红阵营（上）';
      box.appendChild(title);
      const members = r.seats.filter((s) => s && s.team === team);
      for (let i = 0; i < perTeam; i += 1) {
        const chip = document.createElement('div');
        if (members[i]) {
          chip.className = 'seat-chip';
          chip.textContent = `${members[i].name}${members[i].isBot ? ' (AI)' : ''}${members[i].isMe ? ' · 我' : ''}`;
        } else {
          chip.className = 'seat-chip empty';
          chip.textContent = '空位（可由 AI 补位）';
        }
        box.appendChild(chip);
      }
      ui.waitingTeams.appendChild(box);
    });

    ui.btnSwitchTeam.classList.toggle('hidden', r.rules.mode === 'coop' || r.myRole !== 'player');
    ui.btnFillBots.classList.toggle('hidden', !r.isHost);
    const humanCount = r.seats.filter((s) => s && !s.isBot).length;
    ui.btnStartNow.classList.toggle('hidden', !(r.isHost && humanCount >= 2));
  }

  // Result overlay
  const phaseEnded = isLocal ? state.localGame?.phase === 'ended' : r?.phase === 'ended' || snap?.phase === 'ended';
  ui.resultOverlay.classList.toggle('hidden', !phaseEnded);
  if (phaseEnded && snap) {
    const mode = snap.mode;
    const winTeam = snap.winnerTeam;
    const myTeam = isLocal ? 0 : r?.myTeam ?? 0;
    const isVictory = winTeam === myTeam;
    ui.resultBadge.className = `result-badge${isVictory || winTeam === -1 ? '' : ' loss'}`;
    ui.resultBadge.textContent = winTeam === -1 ? '平' : isVictory ? '胜' : '败';

    if (mode === 'coop') {
      ui.resultTitle.textContent = winTeam === 0 ? `第 ${snap.stage} 关守城成功！` : '守城失利';
      ui.resultSub.textContent = winTeam === 0 ? '全灭敌方波次，整备迎战下一关！' : snap.endReason === 'base_lost' ? '鹰堡基地被摧毁' : '所有坦克已耗尽生命';
      ui.btnNextAction.textContent = winTeam === 0 ? '下一关' : '重新挑战';
    } else {
      const winnerLabel = winTeam === 0 ? '蓝金阵营' : winTeam === 1 ? '朱红阵营' : '双方平局';
      ui.resultTitle.textContent = winTeam === -1 ? '激战平局' : `${winnerLabel}获胜！`;
      const sw = isLocal ? state.localSeriesWins : r?.seriesWins || { 0: 0, 1: 0 };
      ui.resultSub.textContent =
        snap.endReason === 'base_destroyed'
          ? '成功摧毁对方基地'
          : snap.endReason === 'kill_target'
            ? `率先达成 ${snap.targetKills} 次击毁`
            : '时间到，按击毁数结算';
      if (!isLocal && r?.rules?.bo === 3) {
        ui.resultSub.textContent += `（BO3 大比分 ${sw[0]} : ${sw[1]}）`;
      }
      ui.btnNextAction.textContent = !isLocal && r?.rules?.bo === 3 && r.seriesWinner === null ? '下一局' : '再来一局';
    }

    ui.resultStats.textContent = '';
    snap.tanks
      .filter((t) => !t.isEnemy)
      .forEach((t) => {
        const row = document.createElement('div');
        row.className = 'stat-row';
        row.innerHTML = `<span>${t.name}${t.isBot ? ' (AI)' : ''}</span><span>击毁 ${t.kills} · ${t.score} 分</span>`;
        ui.resultStats.appendChild(row);
      });
  }
}

function updateHud(snap) {
  if (!snap) return;
  const isCoop = snap.mode === 'coop';
  ui.coopEnemiesCard.classList.toggle('hidden', !isCoop);
  ui.hudStageLabel.textContent = isCoop
    ? `第 ${snap.stage} 关 · ${snap.mapName}`
    : `${modeLabel(snap.mode, state.room?.rules?.teamSize || 1)} · ${snap.mapName}`;
  ui.hudTimer.textContent = snap.countdown > 0 ? `准备 ${Math.ceil(snap.countdown)}` : formatTime(snap.timeLeft);
  ui.hudScoreLabel.textContent = isCoop
    ? `总分 ${snap.teamScore[0]} · 基地${snap.bases[0] ? '完好' : '失守'}`
    : `蓝金 ${snap.teamKills[0]} : ${snap.teamKills[1]} 朱红`;
  ui.hudAlertTag.classList.toggle('hidden', !snap.steelSoft);

  if (isCoop) {
    ui.enemyCountNum.textContent = String(snap.enemiesLeft);
    ui.enemyIconsGrid.textContent = '';
    const total = Math.max(snap.enemiesLeft, 14);
    for (let i = 0; i < Math.min(total, 21); i += 1) {
      const pip = document.createElement('span');
      pip.className = `enemy-pip${i >= snap.enemiesLeft ? ' empty' : ''}`;
      ui.enemyIconsGrid.appendChild(pip);
    }
  }

  const showSeries = !state.isLocal && state.room && state.room.rules.bo === 3;
  ui.seriesScoreTag.classList.toggle('hidden', !showSeries);
  if (showSeries) ui.seriesScoreTag.textContent = `BO3 ${state.room.seriesWins[0]}:${state.room.seriesWins[1]}`;

  ui.rosterList.textContent = '';
  snap.tanks
    .filter((t) => !t.isEnemy)
    .forEach((t) => {
      const row = document.createElement('div');
      row.className = `roster-row team-${t.team}`;
      const nm = document.createElement('span');
      nm.textContent = `${t.name}${t.isBot ? '(AI)' : ''}`;
      const meta = document.createElement('span');
      meta.className = 'roster-meta';
      meta.textContent = isCoop ? `命${t.lives} ★${t.tier} 杀${t.kills}` : `★${t.tier} 杀${t.kills}`;
      row.append(nm, meta);
      ui.rosterList.appendChild(row);
    });
}

// ============================================================
// Particles & Canvas Renderer (Retro Sand-Table Aesthetic)
// ============================================================
function spawnMuzzleParticles(x, y, dir) {
  const v = DIR_VEC[dir] || { x: 0, y: -1 };
  for (let i = 0; i < 4; i += 1) {
    state.particles.push({
      x,
      y,
      vx: v.x * (60 + Math.random() * 80) + (Math.random() - 0.5) * 50,
      vy: v.y * (60 + Math.random() * 80) + (Math.random() - 0.5) * 50,
      r: 2.5 + Math.random() * 2.5,
      color: i < 2 ? '#fff4cc' : '#f4a442',
      life: 0.14 + Math.random() * 0.08,
      maxLife: 0.22,
    });
  }
}

function spawnDebris(x, y, color, count = 8, speed = 100) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.35 + Math.random() * 0.8);
    state.particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      r: 2 + Math.random() * 3,
      color,
      life: 0.25 + Math.random() * 0.2,
      maxLife: 0.45,
    });
  }
}

function spawnExplosion(x, y, count = 18) {
  const cols = ['#fff6cf', '#ffcf5c', '#e66c2e', '#6f4e41'];
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const sp = 40 + Math.random() * 145;
    state.particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      r: 3 + Math.random() * 6,
      color: cols[i % cols.length],
      life: 0.28 + Math.random() * 0.34,
      maxLife: 0.62,
    });
  }
  state.particles.push({
    x,
    y,
    vx: 0,
    vy: 0,
    r: 10,
    ring: true,
    color: '#ffe5a3',
    life: 0.28,
    maxLife: 0.28,
  });
}

function drawTerrainBase(timeSec) {
  // Olive-ochre retro sand-table base
  ctx.fillStyle = '#384330';
  ctx.fillRect(0, 0, BOARD_PX, BOARD_PX);

  // Subtle macro-tile relief grid
  ctx.strokeStyle = 'rgba(255, 240, 200, 0.045)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 13; i += 1) {
    const p = i * SUB_SIZE * 2;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, BOARD_PX);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(BOARD_PX, p);
    ctx.stroke();
  }

  // Draw fading tread marks
  for (let i = state.tracks.length - 1; i >= 0; i -= 1) {
    const tr = state.tracks[i];
    ctx.fillStyle = `rgba(24, 28, 20, ${tr.alpha * 0.28})`;
    ctx.fillRect(tr.x - 2, tr.y - 2, 4, 4);
  }

  const steelSoft = Boolean(state.currSnap?.steelSoft);
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 6);

  for (let r = 0; r < SUB_GRID; r += 1) {
    for (let c = 0; c < SUB_GRID; c += 1) {
      const t = state.mapArr[r * SUB_GRID + c];
      if (t === 0 || t === TILE_BUSH || t === TILE_BASE_A || t === TILE_BASE_B) continue;
      const x = c * SUB_SIZE;
      const y = r * SUB_SIZE;

      if (t === TILE_BRICK) {
        ctx.fillStyle = '#9f442c';
        ctx.fillRect(x, y, SUB_SIZE, SUB_SIZE);
        // Mortar seams
        ctx.fillStyle = '#5c2618';
        ctx.fillRect(x, y + 11, SUB_SIZE, 2);
        ctx.fillRect(x + ((r % 2) * 12), y, 2, 11);
        ctx.fillRect(x + (((r + 1) % 2) * 12), y + 13, 2, 11);
        // Top highlight bevel
        ctx.fillStyle = 'rgba(255, 198, 155, 0.2)';
        ctx.fillRect(x + 1, y + 1, SUB_SIZE - 2, 3);
      } else if (t === TILE_STEEL) {
        ctx.fillStyle = steelSoft ? `rgb(${132 + Math.round(pulse * 55)}, ${96 - Math.round(pulse * 12)}, 76)` : '#7c8791';
        ctx.fillRect(x, y, SUB_SIZE, SUB_SIZE);
        ctx.fillStyle = steelSoft ? 'rgba(255, 224, 150, 0.25)' : 'rgba(255, 255, 255, 0.24)';
        ctx.fillRect(x + 2, y + 2, SUB_SIZE - 4, SUB_SIZE - 4);
        ctx.fillStyle = '#3c454e';
        ctx.strokeStyle = '#3a4249';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.75, y + 0.75, SUB_SIZE - 1.5, SUB_SIZE - 1.5);
        ctx.fillRect(x + 3, y + 3, 3, 3);
        ctx.fillRect(x + SUB_SIZE - 6, y + 3, 3, 3);
        ctx.fillRect(x + 3, y + SUB_SIZE - 6, 3, 3);
        ctx.fillRect(x + SUB_SIZE - 6, y + SUB_SIZE - 6, 3, 3);
      } else if (t === TILE_WATER) {
        ctx.fillStyle = '#245873';
        ctx.fillRect(x, y, SUB_SIZE, SUB_SIZE);
        const shift = ((timeSec * 18 + r * 5) % SUB_SIZE);
        ctx.fillStyle = 'rgba(130, 208, 240, 0.28)';
        ctx.fillRect(x + ((shift) % 16), y + 5, 8, 2);
        ctx.fillRect(x + ((shift + 9) % 16), y + 15, 7, 2);
      } else if (t === TILE_ICE) {
        ctx.fillStyle = '#b9d4df';
        ctx.fillRect(x, y, SUB_SIZE, SUB_SIZE);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.beginPath();
        ctx.moveTo(x + 3, y + SUB_SIZE - 3);
        ctx.lineTo(x + SUB_SIZE - 3, y + 3);
        ctx.lineTo(x + SUB_SIZE - 8, y + 3);
        ctx.lineTo(x + 3, y + SUB_SIZE - 8);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

function drawBaseFort(team, alive) {
  const mode = state.currSnap?.mode;
  if (team === 1 && mode !== 'pvp_base') return;
  if (team === 0 && mode === 'pvp_elim') return;

  const x = 12 * SUB_SIZE;
  const y = team === 0 ? 24 * SUB_SIZE : 0;
  const s = SUB_SIZE * 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = alive ? (team === 0 ? '#1b2b38' : '#3a1b1b') : '#231f1b';
  ctx.fillRect(1, 1, s - 2, s - 2);
  ctx.strokeStyle = alive ? (team === 0 ? '#f4d17a' : '#f4a27a') : '#5d5044';
  ctx.lineWidth = 2;
  ctx.strokeRect(3, 3, s - 6, s - 6);

  if (alive) {
    // Eagle / Phoenix emblem
    ctx.fillStyle = team === 0 ? '#f4d17a' : '#ffad7a';
    ctx.beginPath();
    ctx.moveTo(s / 2, 10);
    ctx.lineTo(s - 10, 20);
    ctx.lineTo(s - 14, 28);
    ctx.lineTo(s / 2 + 6, 25);
    ctx.lineTo(s / 2 + 8, s - 10);
    ctx.lineTo(s / 2, s - 14);
    ctx.lineTo(s / 2 - 8, s - 10);
    ctx.lineTo(s / 2 - 6, 25);
    ctx.lineTo(14, 28);
    ctx.lineTo(10, 20);
    ctx.closePath();
    ctx.fill();
  } else {
    // Scorched ruin X
    ctx.strokeStyle = '#734436';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(11, 11);
    ctx.lineTo(s - 11, s - 11);
    ctx.moveTo(s - 11, 11);
    ctx.lineTo(11, s - 11);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBushLayer() {
  for (let r = 0; r < SUB_GRID; r += 1) {
    for (let c = 0; c < SUB_GRID; c += 1) {
      if (state.mapArr[r * SUB_GRID + c] !== TILE_BUSH) continue;
      const x = c * SUB_SIZE;
      const y = r * SUB_SIZE;
      ctx.fillStyle = 'rgba(38, 92, 52, 0.86)';
      ctx.beginPath();
      ctx.arc(x + 8, y + 9, 8.5, 0, Math.PI * 2);
      ctx.arc(x + 17, y + 10, 7.5, 0, Math.PI * 2);
      ctx.arc(x + 12, y + 17, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(92, 166, 98, 0.34)';
      ctx.beginPath();
      ctx.arc(x + 9, y + 7, 3.5, 0, Math.PI * 2);
      ctx.arc(x + 18, y + 9, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawTank(t, timeSec) {
  if (!t.alive) return;
  let hull = '#2f7299';
  let turret = '#4794bf';
  let trim = '#f4d17a';

  if (t.isEnemy) {
    if (t.carrier && Math.floor(timeSec * 8) % 2 === 0) {
      hull = '#b83c32';
      turret = '#e0634f';
      trim = '#ffe4a6';
    } else if (t.kind === 'heavy') {
      hull = t.hp >= 3 ? '#465445' : t.hp === 2 ? '#736544' : '#6c493f';
      turret = '#5c6b5a';
      trim = '#d9c89f';
    } else if (t.kind === 'rapid') {
      hull = '#5d6b75';
      turret = '#7b8d99';
      trim = '#e5dac1';
    } else if (t.kind === 'sniper') {
      hull = '#6b4d63';
      turret = '#8b6882';
      trim = '#f0d7a0';
    } else {
      hull = '#677160';
      turret = '#848f7c';
      trim = '#dfd5c0';
    }
  } else if (t.team === 1) {
    hull = '#9f332c';
    turret = '#c74c42';
    trim = '#f7c88d';
  } else if (t.id === 'p_1') {
    hull = '#2e7d6c';
    turret = '#42a38d';
    trim = '#f4d17a';
  }

  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate((t.dir * Math.PI) / 2);

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.fillRect(-16, -15, 36, 36);

  // Treads
  ctx.fillStyle = '#1b1d1e';
  ctx.fillRect(-19, -17, 9, 34);
  ctx.fillRect(10, -17, 9, 34);
  ctx.fillStyle = '#43484c';
  const offset = t.moving ? Math.floor(timeSec * 22) % 6 : 0;
  for (let ty = -15 + offset; ty <= 13; ty += 6) {
    ctx.fillRect(-18, ty, 7, 2);
    ctx.fillRect(11, ty, 7, 2);
  }

  // Body hull
  ctx.fillStyle = hull;
  ctx.strokeStyle = '#1e1c18';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-12, -13, 24, 26, 4);
  ctx.fill();
  ctx.stroke();

  // Tier trim stripes for upgraded players
  if (!t.isEnemy && t.tier >= 2) {
    ctx.fillStyle = trim;
    ctx.fillRect(-10, 7, 20, 2.5);
    if (t.tier >= 3) ctx.fillRect(-10, -9, 20, 2.5);
  }

  // Cannon barrel with recoil kickback
  const recoilPx = (t.recoil || 0) * 5;
  ctx.fillStyle = trim;
  ctx.strokeStyle = '#241c10';
  ctx.lineWidth = 1;
  ctx.fillRect(-3, -24 + recoilPx, 6, 20);
  ctx.strokeRect(-3, -24 + recoilPx, 6, 20);
  if (!t.isEnemy && t.tier >= 4) {
    ctx.fillStyle = '#ffe9b0';
    ctx.fillRect(-4.5, -25 + recoilPx, 9, 3);
  }

  // Turret dome
  ctx.fillStyle = turret;
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = trim;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.restore();

  // Status overlays (unrotated)
  if (t.shield) {
    ctx.save();
    ctx.strokeStyle = `rgba(244, 209, 122, ${0.45 + 0.4 * Math.sin(timeSec * 14)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(t.x, t.y, TANK_HALF + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (t.frozen) {
    ctx.fillStyle = 'rgba(130, 214, 245, 0.38)';
    ctx.fillRect(t.x - 19, t.y - 19, 38, 38);
  }
  if (t.stunned) {
    ctx.strokeStyle = '#ffe282';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t.x, t.y - 24, 5, timeSec * 8, timeSec * 8 + Math.PI * 1.3);
    ctx.stroke();
  }
}

function drawPowerup(pu, timeSec) {
  const pulse = 0.88 + 0.14 * Math.sin(timeSec * 6);
  ctx.save();
  ctx.translate(pu.x, pu.y);
  ctx.scale(pulse, pulse);
  ctx.fillStyle =
    pu.kind === 'star'
      ? '#c98e1e'
      : pu.kind === 'shield'
        ? '#2e6d94'
        : pu.kind === 'freeze'
          ? '#3b8ea5'
          : pu.kind === 'shovel'
            ? '#5b6d3c'
            : pu.kind === 'bomb'
              ? '#9f332c'
              : '#2c7a56';
  ctx.strokeStyle = '#fff0c4';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-14, -14, 28, 28, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyph =
    pu.kind === 'star'
      ? '★'
      : pu.kind === 'shield'
        ? '盾'
        : pu.kind === 'freeze'
          ? '冻'
          : pu.kind === 'shovel'
            ? '锹'
            : pu.kind === 'bomb'
              ? '爆'
              : '+1';
  ctx.fillText(glyph, 0, 1);
  ctx.restore();
}

function renderLoop(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - state.lastFrameAt) / 1000));
  state.lastFrameAt = now;
  const timeSec = now / 1000;

  // Step local simulation smoothly at 60 fps
  if (state.isLocal && state.localGame) {
    const p1 = readPlayer1Input();
    const p2 = readPlayer2Input();
    stepGame(state.localGame, dt, { p_0: p1, p_1: p2 });
    const snap = serializeSnapshot(state.localGame, false);
    if (state.localGame.mapVersion !== state.currSnap?.mapVersion) {
      applyMapString(encodeGrid(state.localGame.grid));
    }
    state.prevSnap = snap;
    state.currSnap = snap;
    state.snapAt = now;
    handleEvents(state.localGame.events);
    if (state.localGame.phase === 'ended' && !state.endPlayedForPhase) {
      state.endPlayedForPhase = true;
      if (state.localGame.mode !== 'coop' && (state.localGame.winnerTeam === 0 || state.localGame.winnerTeam === 1)) {
        state.localSeriesWins[state.localGame.winnerTeam] += 1;
      }
      tankAudio.playOutcome(state.localGame.winnerTeam === 0 || state.localGame.winnerTeam === -1);
      renderRoomOverlays();
    }
  } else {
    sendOnlineInputIfChanged();
  }

  // Interpolate positions between prevSnap & currSnap for smooth online motion
  const curr = state.currSnap;
  const prev = state.prevSnap;
  const alpha = state.isLocal ? 1 : Math.min(1, Math.max(0, (now - state.snapAt) / 40));

  ctx.save();
  if (state.shake > 0.1) {
    ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    state.shake *= 0.85;
  }

  drawTerrainBase(timeSec);

  if (curr) {
    drawBaseFort(0, curr.bases[0]);
    drawBaseFort(1, curr.bases[1]);

    // Draw tanks with linear interpolation
    for (const t of curr.tanks) {
      let drawT = t;
      if (prev && alpha < 1) {
        const pt = prev.tanks.find((x) => x.id === t.id);
        if (pt && pt.alive && Math.hypot(t.x - pt.x, t.y - pt.y) < 40) {
          drawT = { ...t, x: pt.x + (t.x - pt.x) * alpha, y: pt.y + (t.y - pt.y) * alpha };
        }
      }
      if (drawT.alive && drawT.moving && Math.random() < 0.35) {
        state.tracks.push({ x: drawT.x + (Math.random() - 0.5) * 20, y: drawT.y + (Math.random() - 0.5) * 20, alpha: 0.75 });
      }
      drawTank(drawT, timeSec);
    }

    // Draw bullets
    for (const b of curr.bullets) {
      let bx = b.x;
      let by = b.y;
      if (prev && alpha < 1) {
        const pb = prev.bullets.find((x) => x.id === b.id);
        if (pb && Math.hypot(b.x - pb.x, b.y - pb.y) < 40) {
          bx = pb.x + (b.x - pb.x) * alpha;
          by = pb.y + (b.y - pb.y) * alpha;
        }
      }
      ctx.fillStyle = b.breakSteel ? '#fff4d6' : b.team === 0 ? '#ffe08a' : '#ffad85';
      ctx.strokeStyle = '#331c0e';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bx, by, b.breakSteel ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    drawBushLayer();

    // Power-ups always drawn on top of bushes so players can spot them!
    for (const pu of curr.powerups) drawPowerup(pu, timeSec);

    // Countdown banner directly on canvas
    if (curr.countdown > 0 && curr.phase === 'playing') {
      ctx.fillStyle = 'rgba(20, 24, 16, 0.52)';
      ctx.fillRect(0, BOARD_PX / 2 - 42, BOARD_PX, 84);
      ctx.fillStyle = '#f4d17a';
      ctx.font = 'bold 42px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(curr.countdown > 0.45 ? String(Math.ceil(curr.countdown - 0.25)) : '开战！', BOARD_PX / 2, BOARD_PX / 2);
    }
  }

  // Update & draw tracks
  for (let i = state.tracks.length - 1; i >= 0; i -= 1) {
    state.tracks[i].alpha -= dt * 0.28;
    if (state.tracks[i].alpha <= 0) state.tracks.splice(i, 1);
  }
  if (state.tracks.length > 260) state.tracks.splice(0, state.tracks.length - 260);

  // Update & draw particles
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    const ratio = p.life / p.maxLife;
    if (p.ring) {
      p.r += dt * 130;
      ctx.strokeStyle = `rgba(255, 229, 163, ${ratio})`;
      ctx.lineWidth = 3 * ratio;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.globalAlpha = ratio;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  ctx.restore();

  if (now - state.lastHudUpdateAt > 120) {
    updateHud(curr);
    state.lastHudUpdateAt = now;
  }

  if (state.inBattle) state.rafId = requestAnimationFrame(renderLoop);
}

// ============================================================
// Chat Sync
// ============================================================
function createChatEl(m) {
  const div = document.createElement('div');
  if (m.type === 'system') {
    div.className = 'chat-msg system';
    div.textContent = m.text;
    return div;
  }
  div.className = 'chat-msg';
  const s = document.createElement('span');
  s.className = 'chat-sender';
  s.textContent = `${m.sender}：`;
  const txt = document.createElement('span');
  txt.textContent = m.text;
  div.append(s, txt);
  return div;
}

function chatKey(m) {
  return `${m.id || ''}|${m.ts || ''}|${m.text || ''}`;
}

function syncChat(list, reset = false) {
  const arr = Array.isArray(list) ? list : [];
  const nextKeys = arr.map(chatKey);
  const canAppend = !reset && nextKeys.length >= state.chatKeys.length && state.chatKeys.every((k, i) => nextKeys[i] === k);
  if (canAppend) {
    if (nextKeys.length === state.chatKeys.length) return;
    for (let i = state.chatKeys.length; i < arr.length; i += 1) ui.chatMessages.appendChild(createChatEl(arr[i]));
  } else {
    ui.chatMessages.textContent = '';
    arr.forEach((m) => ui.chatMessages.appendChild(createChatEl(m)));
  }
  state.chatKeys = nextKeys;
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

function appendChat(m) {
  state.chatKeys.push(chatKey(m));
  ui.chatMessages.appendChild(createChatEl(m));
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

// ============================================================
// Lobby & Control Event Listeners
// ============================================================
document.querySelectorAll('[data-mode]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-mode]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.mode = b.dataset.mode;
    state.mapIndex = 0;
    refreshLobbyOptions();
  });
});

document.querySelectorAll('[data-size]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-size]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.teamSize = Number(b.dataset.size);
  });
});

document.querySelectorAll('[data-bo]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-bo]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.bo = Number(b.dataset.bo);
  });
});

ui.selectMap.addEventListener('change', () => {
  state.mapIndex = Number(ui.selectMap.value) || 0;
});

ui.btnRandomName.addEventListener('click', () => {
  const n = randomName();
  ui.inputNickname.value = n;
  state.nickname = n;
  localStorage.setItem('yayin_nickname', n);
});

function createOnlineRoom(solo) {
  ensureTransport(() => {
    sendMsg({
      type: 'tank_create_room',
      name: getEffectiveNickname(),
      mode: state.mode,
      teamSize: state.teamSize,
      bo: state.bo,
      mapIndex: state.mapIndex,
      friendlyFire: ui.chkFf.checked,
      solo,
    });
  });
}

ui.btnSoloStart.addEventListener('click', () => createOnlineRoom(true));
ui.btnCreateRoom.addEventListener('click', () => createOnlineRoom(false));
ui.btnLocal2p.addEventListener('click', () => startLocalMatch({ resetSeries: true }));

function joinByCode(raw, silent = false) {
  const code = extractRoomCode(raw);
  if (code.length < 4) {
    if (!silent) {
      ui.joinHint.textContent = '请输入有效的六位房号';
      ui.joinHint.className = 'field-hint error';
    }
    return;
  }
  ensureTransport(() => sendMsg({ type: 'tank_join_room', code, name: getEffectiveNickname() }));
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
ui.btnResultLobby.addEventListener('click', leaveToLobby);
ui.btnFillBots.addEventListener('click', () => sendMsg({ type: 'tank_fill_bots' }));
ui.btnStartNow.addEventListener('click', () => sendMsg({ type: 'tank_start_match' }));
ui.btnTakeBot.addEventListener('click', () => sendMsg({ type: 'tank_take_bot_seat' }));
ui.btnSwitchTeam.addEventListener('click', () => {
  if (!state.room) return;
  sendMsg({ type: 'tank_switch_team', team: state.room.myTeam === 0 ? 1 : 0 });
});
ui.btnNextAction.addEventListener('click', () => {
  if (state.isLocal) {
    const g = state.localGame;
    if (g && g.mode === 'coop' && g.winnerTeam === 0) startLocalMatch({ advanceStage: true, resetSeries: false });
    else startLocalMatch({ resetSeries: true });
    return;
  }
  if (!state.room || !state.currSnap) return;
  if (state.room.rules.mode === 'coop') sendMsg({ type: 'tank_next_stage' });
  else sendMsg({ type: 'tank_rematch' });
});

ui.btnCopyCode.addEventListener('click', () => {
  if (state.roomCode) copyText(state.roomCode, `已复制房号：${state.roomCode}`);
});
function copyInvite() {
  if (state.roomCode) copyText(`${window.location.origin}/games/tank/?room=${state.roomCode}`, '已复制坦克大战邀请链接');
}
ui.btnCopyLink.addEventListener('click', copyInvite);
ui.btnWaitCopy.addEventListener('click', copyInvite);

ui.btnSound.addEventListener('click', () => {
  const muted = tankAudio.toggleMute();
  ui.btnSound.classList.toggle('muted', muted);
  showToast(muted ? '已静音' : '已开启音效', 'info', 1200);
});
ui.btnRules.addEventListener('click', () => ui.rulesModal.classList.remove('hidden'));
ui.btnCloseRules.addEventListener('click', () => ui.rulesModal.classList.add('hidden'));
ui.rulesModal.addEventListener('click', (e) => {
  if (e.target === ui.rulesModal) ui.rulesModal.classList.add('hidden');
});

ui.quickPhrases.querySelectorAll('[data-phrase]').forEach((chip) => {
  chip.addEventListener('click', () => sendMsg({ type: 'tank_chat', text: chip.dataset.phrase }));
});
ui.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = ui.inputChat.value.trim();
  if (!txt) return;
  sendMsg({ type: 'tank_chat', text: txt });
  ui.inputChat.value = '';
});

(async function checkInvite() {
  const params = new URLSearchParams(window.location.search);
  const code = extractRoomCode(params.get('room') || '');
  if (!code) return;
  ui.inputRoomCode.value = code;
  if (sessionStorage.getItem('yayin_tank_last_room') === code) {
    joinByCode(code, true);
    return;
  }
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    if (!res.ok) return;
    const info = await res.json();
    ui.inviteBanner.classList.remove('hidden');
    ui.inviteRoomCode.textContent = info.code;
    ui.inviteRoomMeta.textContent = `${modeLabel(info.mode, info.maxPlayers === 4 ? 2 : 1)} · ${info.humanCount || 0} 人`;
  } catch { /* ignore */ }
})();
