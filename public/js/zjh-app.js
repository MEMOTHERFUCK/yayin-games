import { createPlayingCard } from './zjh-cards.js';
import { zjhAudio } from './zjh-audio.js';

const POETIC_NAMES = ['青衫客', '听风者', '松间月', '千帆客', '云山客', '竹溪友', '临水弈', '白鹭洲'];

function randomName() {
  return POETIC_NAMES[Math.floor(Math.random() * POETIC_NAMES.length)];
}

function getPlayerToken() {
  let tok = sessionStorage.getItem('yayin_zjh_token');
  if (!tok) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    tok = 'zjh_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem('yayin_zjh_token', tok);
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
  headerRuleTag: $('header-rule-tag'),
  btnCopyCode: $('btn-copy-code'),
  btnCopyLink: $('btn-copy-link'),
  connIndicator: $('conn-indicator'),
  connText: $('conn-text'),
  btnRules: $('btn-rules'),
  btnCloseRules: $('btn-close-rules'),
  rulesModal: $('rules-modal'),
  btnSound: $('btn-sound'),

  // Lobby
  lobbyView: $('zjh-lobby-view'),
  heroCardFan: $('hero-card-fan'),
  inviteBanner: $('invite-banner'),
  inviteRoomCode: $('invite-room-code'),
  inviteRoomMeta: $('invite-room-meta'),
  btnInviteDismiss: $('btn-invite-dismiss'),
  inputNickname: $('input-nickname'),
  btnRandomName: $('btn-random-name'),
  chk235: $('chk-235'),
  btnSoloStart: $('btn-solo-start'),
  btnCreateRoom: $('btn-create-room'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  joinHint: $('join-hint'),

  // Table
  tableView: $('zjh-table-view'),
  velvetTable: $('velvet-table'),
  fxLayer: $('fx-layer'),
  seatsRing: $('seats-ring'),
  potHub: $('pot-hub'),
  potPulseRing: $('pot-pulse-ring'),
  potRoundInfo: $('pot-round-info'),
  potValue: $('pot-value'),
  potStakeInfo: $('pot-stake-info'),
  potProgressFill: $('pot-progress-fill'),
  myZone: $('my-zone'),
  myCardsRow: $('my-cards-row'),
  myHandLabel: $('my-hand-label'),
  comparePicker: $('compare-picker'),
  compareTargets: $('compare-targets'),
  btnCancelCompare: $('btn-cancel-compare'),
  raisePicker: $('raise-picker'),
  raiseTiers: $('raise-tiers'),
  btnCancelRaise: $('btn-cancel-raise'),
  actionBar: $('action-bar'),
  myMetaPill: $('my-meta-pill'),

  waitingOverlay: $('waiting-overlay'),
  waitingCode: $('waiting-code'),
  waitingCount: $('waiting-count'),
  btnWaitCopy: $('btn-wait-copy'),
  btnFillBots: $('btn-fill-bots'),
  btnStartNow: $('btn-start-now'),

  compareOverlay: $('compare-overlay'),
  pkLeft: $('pk-left'),
  pkRight: $('pk-right'),
  pkSummary: $('pk-summary'),

  resultBanner: $('result-banner'),
  resultTitle: $('result-title'),
  btnNextHand: $('btn-next-hand'),
  btnTopupBanner: $('btn-topup-banner'),

  spectatorBar: $('spectator-bar'),
  btnTakeBot: $('btn-take-bot'),

  playersSummary: $('players-summary'),
  btnTopup: $('btn-topup'),
  chatMessages: $('chat-messages'),
  quickPhrases: $('quick-phrases'),
  chatForm: $('chat-form'),
  inputChat: $('input-chat'),
  toastContainer: $('toast-container'),
};

const state = {
  inTable: false,
  playerToken: getPlayerToken(),
  nickname: localStorage.getItem('yayin_nickname') || randomName(),
  ante: 10,
  maxRounds: 15,
  minCompareRound: 2,

  transport: 'ws',
  ws: null,
  wsConnected: false,
  wsEverOpened: false,
  wsFallbackTimer: null,
  eventSource: null,
  sseConnected: false,
  pendingAction: null,
  pingTimer: null,

  roomCode: null,
  room: null,
  comparePickerOpen: false,
  raisePickerOpen: false,
  compareTimer: null,

  // Visual / animation stability state
  lastMyCardsKey: '',
  lastMyHandLabel: '',
  lastDealtHand: 0,
  oppRevealedSet: new Set(),
  oppSeatNodes: new Map(),
  lastSeatSnap: new Map(),
  prevHandNumber: 0,
  prevPhase: '',
  prevPot: 0,
  displayPot: 0,
  potAnimRaf: 0,
  celebratedHand: 0,
  chatRenderedKeys: [],
};

ui.inputNickname.value = state.nickname;
ui.btnSound.classList.toggle('muted', zjhAudio.isMuted());

const reducedMotionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
function prefersReducedMotion() {
  return Boolean(reducedMotionMq && reducedMotionMq.matches);
}

// Render lobby decorative card fan (AAA 豹子!)
function renderHeroCards() {
  ui.heroCardFan.textContent = '';
  [
    { r: 14, s: 'S' },
    { r: 14, s: 'H' },
    { r: 14, s: 'D' },
  ].forEach((c) => {
    const el = createPlayingCard(c, { size: 'lg' });
    ui.heroCardFan.appendChild(el);
  });
}
renderHeroCards();

function showToast(msg, variant = 'info', ms = 2400) {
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

// ============================================================
// Dual Transport (WebSocket primary, SSE+POST fallback)
// ============================================================
function setConnStatus(status) {
  if (!state.inTable) {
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
          return;
        }
        handleMessage(msg);
      } catch { /* ignore */ }
    };
    es.onopen = () => {
      state.sseConnected = true;
      setConnStatus('connected');
    };
    es.onerror = () => {
      state.sseConnected = false;
      if (state.inTable) setConnStatus('reconnecting');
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
    clearInterval(state.pingTimer);
    state.pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
    }, 15_000);
    if (state.pendingAction) {
      const act = state.pendingAction;
      state.pendingAction = null;
      act();
    } else if (state.inTable && state.roomCode) {
      sendMsg({ type: 'zjh_join_room', code: state.roomCode, name: getEffectiveNickname() });
    }
  });
  ws.addEventListener('message', (e) => {
    try { handleMessage(JSON.parse(e.data)); } catch { /* ignore */ }
  });
  ws.addEventListener('close', () => {
    state.wsConnected = false;
    clearInterval(state.pingTimer);
    clearTimeout(state.wsFallbackTimer);
    if (!state.wsEverOpened) { fallback(); return; }
    if (state.inTable && state.roomCode) setConnStatus('reconnecting');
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
      .catch(() => showToast('连接失败，请重试', 'error'));
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(full));
}

function resetTableVisualState() {
  if (state.potAnimRaf) {
    cancelAnimationFrame(state.potAnimRaf);
    state.potAnimRaf = 0;
  }
  state.lastMyCardsKey = '';
  state.lastMyHandLabel = '';
  state.lastDealtHand = 0;
  state.oppRevealedSet.clear();
  state.oppSeatNodes.clear();
  state.lastSeatSnap.clear();
  state.prevHandNumber = 0;
  state.prevPhase = '';
  state.prevPot = 0;
  state.displayPot = 0;
  state.celebratedHand = 0;
  state.chatRenderedKeys = [];
  if (ui.seatsRing) ui.seatsRing.textContent = '';
  if (ui.fxLayer) ui.fxLayer.textContent = '';
  if (ui.potValue) ui.potValue.textContent = '0';
}

function getRelCenter(el) {
  if (!el || !ui.velvetTable) return null;
  const host = ui.velvetTable.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  return {
    x: rect.left - host.left + rect.width / 2,
    y: rect.top - host.top + rect.height / 2,
    top: rect.top - host.top,
    bottom: rect.bottom - host.top,
  };
}

function spawnChipFlight(fromEl, toEl, count = 2, wine = false) {
  if (prefersReducedMotion() || !ui.fxLayer) return;
  const start = getRelCenter(fromEl);
  const end = getRelCenter(toEl);
  if (!start || !end) return;
  const n = Math.min(Math.max(count, 1), 6);
  for (let i = 0; i < n; i += 1) {
    const chip = document.createElement('div');
    chip.className = `fx-chip${wine ? ' fx-chip-wine' : ''}`;
    chip.textContent = '筹';
    const spreadX = (Math.random() - 0.5) * 18;
    const spreadY = (Math.random() - 0.5) * 10;
    const sx = start.x + spreadX;
    const sy = start.y + spreadY;
    const ex = end.x + (Math.random() - 0.5) * 26;
    const ey = end.y + (Math.random() - 0.5) * 12;
    const mx = (sx + ex) / 2;
    const my = Math.min(sy, ey) - 34 - Math.random() * 18;
    chip.style.left = '0px';
    chip.style.top = '0px';
    ui.fxLayer.appendChild(chip);

    if (typeof chip.animate === 'function') {
      const anim = chip.animate(
        [
          { transform: `translate(${sx}px, ${sy}px) scale(0.75) rotate(0deg)`, opacity: 0.9 },
          { transform: `translate(${mx}px, ${my}px) scale(1.08) rotate(160deg)`, opacity: 1, offset: 0.52 },
          { transform: `translate(${ex}px, ${ey}px) scale(0.65) rotate(320deg)`, opacity: 0 },
        ],
        {
          duration: 480 + i * 35,
          delay: i * 55,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        }
      );
      anim.onfinish = () => chip.remove();
      setTimeout(() => chip.remove(), 950 + i * 60);
    } else {
      chip.remove();
    }
  }
}

function spawnCallout(anchorEl, text, variant = '') {
  if (prefersReducedMotion() || !ui.fxLayer || !text) return;
  const isSelf = anchorEl === ui.myMetaPill || anchorEl === ui.myZone;
  const pt = getRelCenter(isSelf ? ui.myZone : anchorEl);
  if (!pt) return;
  const el = document.createElement('div');
  el.className = `fx-callout${variant ? ` is-${variant}` : ''}${!isSelf ? ' from-opp' : ''}`;
  el.textContent = text;
  el.style.left = `${pt.x}px`;
  el.style.top = isSelf ? `${Math.max(12, pt.top - 22)}px` : `${pt.bottom + 4}px`;
  ui.fxLayer.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

function spawnVictoryFx(winnerEl) {
  if (prefersReducedMotion() || !ui.fxLayer || !ui.velvetTable) return;
  if (winnerEl && ui.potHub) {
    spawnChipFlight(ui.potHub, winnerEl, 6, false);
  }
  const rect = ui.velvetTable.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height * 0.44;
  const colors = ['#f5d17a', '#fff1c9', '#c83b46', '#3a9b6f', '#e5a94c'];
  for (let i = 0; i < 28; i += 1) {
    const piece = document.createElement('div');
    piece.className = 'fx-confetti';
    piece.style.background = colors[i % colors.length];
    piece.style.left = `${cx}px`;
    piece.style.top = `${cy}px`;
    const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.35;
    const dist = 110 + Math.random() * 190;
    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist * 0.65 - 45 + Math.random() * 120;
    const rot = (Math.random() > 0.5 ? 1 : -1) * (220 + Math.random() * 340);
    ui.fxLayer.appendChild(piece);

    if (typeof piece.animate === 'function') {
      const anim = piece.animate(
        [
          { transform: 'translate(-50%, -50%) scale(0.4) rotate(0deg)', opacity: 0 },
          { transform: `translate(${tx * 0.55}px, ${ty * 0.55 - 24}px) scale(1) rotate(${rot * 0.45}deg)`, opacity: 1, offset: 0.28 },
          { transform: `translate(${tx}px, ${ty + 110}px) scale(0.85) rotate(${rot}deg)`, opacity: 0 },
        ],
        {
          duration: 1350 + Math.random() * 650,
          delay: Math.random() * 180,
          easing: 'cubic-bezier(0.18, 0.88, 0.32, 1)',
          fill: 'forwards',
        }
      );
      anim.onfinish = () => piece.remove();
      setTimeout(() => piece.remove(), 2300);
    } else {
      piece.remove();
    }
  }
}

function pulsePotHub() {
  if (prefersReducedMotion() || !ui.potHub) return;
  ui.potHub.classList.remove('is-bumping');
  void ui.potHub.offsetWidth;
  ui.potHub.classList.add('is-bumping');
  if (ui.potPulseRing) {
    ui.potPulseRing.classList.remove('pulse-go');
    void ui.potPulseRing.offsetWidth;
    ui.potPulseRing.classList.add('pulse-go');
  }
}

function animatePotTo(target, shouldBump) {
  if (state.potAnimRaf) {
    cancelAnimationFrame(state.potAnimRaf);
    state.potAnimRaf = 0;
  }
  const from = state.displayPot;
  if (shouldBump) pulsePotHub();
  if (prefersReducedMotion() || from === target || Math.abs(target - from) === 0) {
    state.displayPot = target;
    ui.potValue.textContent = String(target);
    return;
  }
  const startTime = performance.now();
  const duration = 340;
  const tick = (now) => {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const val = Math.round(from + (target - from) * eased);
    state.displayPot = val;
    ui.potValue.textContent = String(val);
    if (t < 1) state.potAnimRaf = requestAnimationFrame(tick);
    else {
      state.displayPot = target;
      ui.potValue.textContent = String(target);
      state.potAnimRaf = 0;
    }
  };
  state.potAnimRaf = requestAnimationFrame(tick);
}

function createOppSeatNode(seatIdx) {
  const el = document.createElement('div');
  el.className = 'opp-seat';
  el.dataset.seatIdx = String(seatIdx);

  const turnFlag = document.createElement('span');
  turnFlag.className = 'opp-turn-flag';
  turnFlag.textContent = '出牌中';

  const head = document.createElement('div');
  head.className = 'opp-head';
  const avatarEl = document.createElement('span');
  avatarEl.className = 'opp-avatar';
  const nameEl = document.createElement('span');
  nameEl.className = 'opp-name';
  const dealerBadge = document.createElement('span');
  dealerBadge.className = 'dealer-badge hidden';
  dealerBadge.textContent = '庄';
  const botTag = document.createElement('span');
  botTag.className = 'bot-tag hidden';
  botTag.textContent = 'AI';
  const seenBadge = document.createElement('span');
  seenBadge.className = 'opp-seen-badge hidden';
  seenBadge.textContent = '看牌';
  head.append(avatarEl, nameEl, dealerBadge, botTag, seenBadge);

  const chipsEl = document.createElement('div');
  chipsEl.className = 'opp-chips';

  const cardsEl = document.createElement('div');
  cardsEl.className = 'opp-cards';

  const statusEl = document.createElement('div');
  statusEl.className = 'opp-status';

  el.append(turnFlag, head, chipsEl, cardsEl, statusEl);
  return {
    el,
    avatarEl,
    nameEl,
    dealerBadge,
    botTag,
    seenBadge,
    chipsEl,
    cardsEl,
    statusEl,
    cardsKey: '',
  };
}

function handleMessage(msg) {
  if (msg.type === 'zjh_error') {
    showToast(msg.message || '操作失败', 'error');
    if (msg.code === 'ROOM_NOT_FOUND') {
      sessionStorage.removeItem('yayin_zjh_last_room');
      leaveToLobby();
    }
    return;
  }
  if (msg.type === 'zjh_fx' && msg.fx === 'chip') {
    zjhAudio.playChip();
    return;
  }
  if (msg.type === 'zjh_joined') {
    state.inTable = true;
    state.roomCode = msg.state.code;
    state.room = msg.state;
    state.comparePickerOpen = false;
    state.raisePickerOpen = false;
    resetTableVisualState();
    sessionStorage.setItem('yayin_zjh_last_room', msg.state.code);
    updateUrlRoom(msg.state.code);
    enterTableView();
    renderRoom();
    syncChat(msg.state.chat || [], true);
    return;
  }
  if (msg.type === 'zjh_state') {
    state.room = msg.state;
    const meta = msg.meta || {};
    if (meta.event === 'hand_start') {
      state.comparePickerOpen = false;
      state.raisePickerOpen = false;
      state.lastMyCardsKey = '';
      state.lastMyHandLabel = '';
      state.oppRevealedSet.clear();
      zjhAudio.playCardFlip();
    } else if (meta.event === 'player_look') {
      zjhAudio.playCardFlip();
    } else if (meta.event === 'hand_end') {
      zjhAudio.playWin();
    }
    if (!msg.state.isMyTurn) {
      state.comparePickerOpen = false;
      state.raisePickerOpen = false;
    }
    renderRoom();
    if (msg.state.chat) syncChat(msg.state.chat, false);
    return;
  }
  if (msg.type === 'zjh_compare_result') {
    zjhAudio.playCompare();
    showCompareOverlay(msg);
    return;
  }
  if (msg.type === 'zjh_chat_message' && msg.message) {
    if (state.room) state.room.chat = [...(state.room.chat || []), msg.message];
    appendChat(msg.message);
    return;
  }
  if (msg.type === 'zjh_left') {
    state.room = null;
    state.roomCode = null;
    sessionStorage.removeItem('yayin_zjh_last_room');
  }
}

function showCompareOverlay(info) {
  clearTimeout(state.compareTimer);
  const renderSide = (container, name, cards, handName, won) => {
    container.textContent = '';
    container.classList.remove('is-winner', 'is-loser');
    container.classList.add(won ? 'is-winner' : 'is-loser');
    const title = document.createElement('div');
    title.style.fontWeight = '700';
    title.style.color = won ? '#f5d17a' : '#d5cac0';
    title.textContent = `${name}${won ? '（胜）' : '（败）'}`;
    const cardRow = document.createElement('div');
    cardRow.className = 'pk-cards';
    if (cards && cards.length === 3) {
      cards.forEach((c, idx) =>
        cardRow.appendChild(createPlayingCard(c, { size: 'md', flipped: true, delayMs: 140 + idx * 90 }))
      );
    } else {
      for (let i = 0; i < 3; i += 1) {
        cardRow.appendChild(createPlayingCard(null, { size: 'md', faceDown: true }));
      }
    }
    container.append(title, cardRow);
    if (handName) {
      const sub = document.createElement('div');
      sub.style.fontSize = '12px';
      sub.style.color = '#f0d7a0';
      sub.textContent = handName;
      container.appendChild(sub);
    }
  };

  renderSide(ui.pkLeft, info.challengerName, info.challengerCards, info.challengerHandName, info.aWon);
  renderSide(ui.pkRight, info.targetName, info.targetCards, info.targetHandName, !info.aWon);
  ui.pkSummary.textContent = `${info.winnerName} 比牌胜出，${info.loserName} 出局`;

  // Restart CSS clash animations cleanly each time PK opens
  ui.compareOverlay.classList.add('hidden');
  void ui.compareOverlay.offsetWidth;
  ui.compareOverlay.classList.remove('hidden');

  state.compareTimer = setTimeout(() => {
    ui.compareOverlay.classList.add('hidden');
  }, 2400);
}

function enterTableView() {
  ui.lobbyView.classList.add('hidden');
  ui.tableView.classList.remove('hidden');
  ui.linkBackHall.classList.add('hidden');
  ui.btnBackLobby.classList.remove('hidden');
  ui.roomHeaderInfo.classList.remove('hidden');
  setConnStatus(state.wsConnected || state.sseConnected ? 'connected' : 'reconnecting');
}

function leaveToLobby() {
  clearTimeout(state.compareTimer);
  if (state.inTable && state.roomCode) {
    sendMsg({ type: 'zjh_leave_room' });
    sessionStorage.removeItem('yayin_zjh_last_room');
  }
  state.inTable = false;
  state.roomCode = null;
  state.room = null;
  resetTableVisualState();
  updateUrlRoom(null);
  ui.tableView.classList.add('hidden');
  ui.lobbyView.classList.remove('hidden');
  ui.linkBackHall.classList.remove('hidden');
  ui.btnBackLobby.classList.add('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.connIndicator.classList.add('hidden');
  ui.compareOverlay.classList.add('hidden');
}

function renderRoom() {
  const r = state.room;
  if (!r) return;

  const isFreshJoin = state.prevPhase === '';
  const isNewHand = r.phase === 'playing' && r.handNumber > 0 && r.handNumber !== state.lastDealtHand;
  const sameHand = state.prevHandNumber === r.handNumber && r.handNumber > 0;
  const dealNow = isNewHand && !isFreshJoin;

  ui.headerRoomCode.textContent = r.code;
  ui.headerRuleTag.textContent = `底注 ${r.rules.ante}${r.rules.special235 ? ' · 235吃豹子' : ''}`;

  ui.potRoundInfo.textContent =
    r.phase === 'waiting'
      ? `底注 ${r.rules.ante} · 封顶 ${r.rules.maxRounds} 轮`
      : `第 ${r.roundNum}/${r.rules.maxRounds} 轮 · 第 ${r.handNumber} 局`;
  ui.potStakeInfo.textContent = `当前单注 ${r.currentStake}（闷牌 ${r.currentStake} / 看牌 ${r.currentStake * 2}）`;
  if (ui.potProgressFill) {
    const pct = r.phase === 'waiting' ? 0 : Math.min(100, Math.round((r.roundNum / Math.max(1, r.rules.maxRounds)) * 100));
    ui.potProgressFill.style.width = `${pct}%`;
  }

  const potIncreased = r.pot > state.prevPot && r.phase === 'playing';
  if (r.phase === 'waiting') {
    animatePotTo(0, false);
  } else {
    animatePotTo(r.pot, !isFreshJoin && potIncreased);
  }

  // Opponents ring: patch in-place so cards never flicker or rebuild on turn switches
  const isFinished = r.phase === 'finished' && r.result;
  const activeOppIndices = new Set();
  const baseIdx = r.mySeatIdx >= 0 ? r.mySeatIdx : 0;
  let oppDealSlot = 0;

  for (let offset = 1; offset < 6; offset += 1) {
    const idx = (baseIdx + offset) % 6;
    const s = r.seats[idx];
    if (!s) continue;
    activeOppIndices.add(idx);

    let node = state.oppSeatNodes.get(idx);
    if (!node) {
      node = createOppSeatNode(idx);
      state.oppSeatNodes.set(idx, node);
    }
    if (ui.seatsRing.children[oppDealSlot] !== node.el) {
      ui.seatsRing.insertBefore(node.el, ui.seatsRing.children[oppDealSlot] || null);
    }

    const isTurn = r.phase === 'playing' && r.currentSeat === idx;
    const isWinnerSeat = Boolean(isFinished && r.result.winnerSeatIdx === idx);
    node.el.classList.toggle('active-turn', isTurn);
    node.el.classList.toggle('folded', s.status === 'folded');
    node.el.classList.toggle('lost', s.status === 'lost');
    node.el.classList.toggle('is-winner', isWinnerSeat);

    const firstChar = (s.name || '客').trim().slice(0, 1);
    if (node.avatarEl.textContent !== firstChar) node.avatarEl.textContent = firstChar;
    if (node.nameEl.textContent !== s.name) node.nameEl.textContent = s.name;
    node.dealerBadge.classList.toggle('hidden', !s.isDealer);
    node.botTag.classList.toggle('hidden', !s.isBot);
    node.seenBadge.classList.toggle('hidden', !(s.seen && s.status === 'active'));

    const chipsTxt = `积分 ${s.chips}${s.betTotal ? ` · 已下 ${s.betTotal}` : ''}`;
    if (node.chipsEl.textContent !== chipsTxt) node.chipsEl.textContent = chipsTxt;

    const statusTxt = s.handName || s.lastAction || (s.status === 'waiting' ? '准备中' : '');
    if (node.statusEl.textContent !== statusTxt) node.statusEl.textContent = statusTxt;

    // Only rebuild this opponent's cards when face/count/hand actually changes!
    let oppCardsKey = 'none';
    if (s.cards && s.cards.length === 3) {
      oppCardsKey = `face:${r.handNumber}:${s.cards.map((c) => `${c.s}${c.r}`).join(',')}`;
    } else if (s.cardCount === 3 && s.status !== 'folded') {
      oppCardsKey = `back:${r.handNumber}:${s.cardCount}`;
    }

    if (oppCardsKey !== node.cardsKey) {
      node.cardsKey = oppCardsKey;
      node.cardsEl.textContent = '';
      if (s.cards && s.cards.length === 3) {
        const revKey = `${r.handNumber}:${idx}:${s.cards.map((c) => `${c.s}${c.r}`).join(',')}`;
        const isFirstReveal = !state.oppRevealedSet.has(revKey);
        if (isFirstReveal) state.oppRevealedSet.add(revKey);
        s.cards.forEach((c, ci) =>
          node.cardsEl.appendChild(
            createPlayingCard(c, { size: 'sm', flipped: isFirstReveal, delayMs: isFirstReveal ? ci * 80 : 0 })
          )
        );
      } else if (s.cardCount === 3 && s.status !== 'folded') {
        for (let ci = 0; ci < 3; ci += 1) {
          node.cardsEl.appendChild(
            createPlayingCard(null, {
              size: 'sm',
              faceDown: true,
              dealIn: dealNow,
              delayMs: dealNow ? oppDealSlot * 70 + ci * 55 : 0,
            })
          );
        }
      }
    }

    oppDealSlot += 1;
  }

  for (const [seatIdx, node] of state.oppSeatNodes.entries()) {
    if (!activeOppIndices.has(seatIdx)) {
      node.el.remove();
      state.oppSeatNodes.delete(seatIdx);
    }
  }

  // Self zone (only rebuild card DOM & animate when cards / hand / face-up state actually change!)
  const me = r.mySeatIdx >= 0 ? r.seats[r.mySeatIdx] : null;
  let myCardsKey = 'none';
  if (me) {
    if (me.cards && me.cards.length === 3) {
      myCardsKey = `face:${r.handNumber}:${me.cards.map((c) => `${c.s}${c.r}`).join(',')}`;
    } else if (me.cardCount === 3) {
      myCardsKey = `back:${r.handNumber}:${me.cardCount}`;
    }
  }
  if (myCardsKey !== state.lastMyCardsKey) {
    const flipNow =
      state.lastMyCardsKey.startsWith(`back:${r.handNumber}:`) &&
      myCardsKey.startsWith(`face:${r.handNumber}:`);
    state.lastMyCardsKey = myCardsKey;
    ui.myCardsRow.textContent = '';
    if (me && me.cards && me.cards.length === 3) {
      me.cards.forEach((c, ci) =>
        ui.myCardsRow.appendChild(
          createPlayingCard(c, { size: 'lg', flipped: flipNow, delayMs: flipNow ? ci * 90 : 0 })
        )
      );
    } else if (me && me.cardCount === 3) {
      for (let ci = 0; ci < 3; ci += 1) {
        ui.myCardsRow.appendChild(
          createPlayingCard(null, { size: 'lg', faceDown: true, dealIn: dealNow, delayMs: dealNow ? ci * 90 : 0 })
        );
      }
    }
  }

  if (isNewHand) state.lastDealtHand = r.handNumber;

  // Hand label pill + strength highlighting
  let handLabel = '';
  if (me) {
    if (me.cards && me.cards.length === 3) {
      handLabel = me.handName || '';
    } else if (me.cardCount === 3) {
      handLabel = me.status === 'folded' ? '已弃牌' : me.status === 'lost' ? '比牌出局' : '暗牌（闷牌中）';
    }
  }
  ui.myHandLabel.classList.toggle('has-pill', Boolean(handLabel));
  ui.myHandLabel.classList.toggle('is-epic', /豹子|顺金|235/.test(handLabel));
  ui.myHandLabel.classList.toggle('is-strong', !/豹子|顺金|235/.test(handLabel) && /金花|顺子|对子/.test(handLabel));
  if (handLabel !== state.lastMyHandLabel) {
    ui.myHandLabel.textContent = handLabel;
    if (handLabel && !isFreshJoin && !prefersReducedMotion()) {
      ui.myHandLabel.classList.remove('badge-pop');
      void ui.myHandLabel.offsetWidth;
      ui.myHandLabel.classList.add('badge-pop');
    }
    state.lastMyHandLabel = handLabel;
  }

  // Self meta pill + active turn dot
  const isMyWinner = Boolean(isFinished && me && r.result.winnerSeatIdx === r.mySeatIdx);
  ui.myMetaPill.classList.toggle('active-turn', Boolean(r.isMyTurn));
  ui.myMetaPill.classList.toggle('is-winner', isMyWinner);
  ui.myMetaPill.textContent = '';
  if (me) {
    if (r.isMyTurn) {
      const dot = document.createElement('span');
      dot.className = 'my-turn-dot';
      ui.myMetaPill.appendChild(dot);
    }
    const metaText = document.createElement('span');
    metaText.textContent = `${r.isMyTurn ? '轮到你 · ' : ''}${me.name}${me.isDealer ? ' [庄]' : ''} · 积分 ${me.chips}${me.betTotal ? ` · 本局投入 ${me.betTotal}` : ''}`;
    ui.myMetaPill.appendChild(metaText);
  }

  // Waiting overlay
  const seatedCount = r.seats.filter(Boolean).length;
  ui.waitingOverlay.classList.toggle('hidden', r.phase !== 'waiting');
  if (r.phase === 'waiting') {
    ui.waitingCode.textContent = r.code;
    ui.waitingCount.textContent = String(seatedCount);
    ui.btnFillBots.classList.toggle('hidden', !r.isHost);
    ui.btnStartNow.classList.toggle('hidden', !(r.isHost && seatedCount >= 2));
  }

  // Spectator bar
  const isSpec = r.myRole === 'spectator' && r.phase !== 'waiting';
  ui.spectatorBar.classList.toggle('hidden', !isSpec);
  ui.btnTakeBot.classList.toggle('hidden', !(isSpec && r.hasBotSeat));

  // Result banner
  ui.resultBanner.classList.toggle('hidden', !isFinished);
  if (isFinished) {
    const winTxt = r.result.winHandName
      ? `「${r.result.winnerName}」以 ${r.result.winHandName} 赢走 ${r.result.potWon} 分！`
      : `「${r.result.winnerName}」赢走底池 ${r.result.potWon} 分！`;
    ui.resultTitle.textContent = winTxt;
    ui.btnTopupBanner.classList.toggle('hidden', !(me && me.chips < 500));
  }

  // Action bar
  renderActionBar(r, me);

  // Side summary & topup
  ui.btnTopup.classList.toggle('hidden', !(me && me.chips < 500));
  ui.playersSummary.textContent = '';
  r.seats.filter(Boolean).forEach((s) => {
    const row = document.createElement('div');
    row.className = `sum-row${r.phase === 'playing' && r.currentSeat === s.seatIdx ? ' is-active' : ''}`;
    const nm = document.createElement('span');
    nm.textContent = `${s.name}${s.isDealer ? '（庄）' : ''}${s.isBot ? ' (AI)' : ''}${s.isMe ? '（我）' : ''}`;
    const ch = document.createElement('span');
    ch.className = 'sum-chips';
    ch.textContent = String(s.chips);
    row.append(nm, ch);
    ui.playersSummary.appendChild(row);
  });

  // Trigger seat chip flights, callouts & victory confetti AFTER layout settles
  if (!isFreshJoin) {
    const nextSnap = new Map();
    r.seats.forEach((s, idx) => {
      if (!s) return;
      const prev = state.lastSeatSnap.get(idx);
      const anchorEl = s.isMe ? ui.myMetaPill : state.oppSeatNodes.get(idx)?.el;
      if (dealNow && s.betTotal > 0 && anchorEl) {
        spawnChipFlight(anchorEl, ui.potHub, 1, false);
      } else if (sameHand && prev && anchorEl) {
        if (s.betTotal > prev.betTotal) {
          const isRaise = Boolean(s.lastAction && s.lastAction.includes('加'));
          spawnChipFlight(anchorEl, ui.potHub, isRaise ? 4 : 2, isRaise);
          if (s.lastAction) spawnCallout(anchorEl, s.lastAction, isRaise ? 'raise' : '');
        } else if (!prev.seen && s.seen && s.status === 'active') {
          spawnCallout(anchorEl, '看牌', 'look');
        } else if (prev.status !== 'folded' && s.status === 'folded') {
          spawnCallout(anchorEl, '弃牌', 'fold');
        } else if (prev.status !== 'lost' && s.status === 'lost') {
          spawnCallout(anchorEl, '出局', 'fold');
        }
      }
      nextSnap.set(idx, {
        betTotal: s.betTotal,
        seen: s.seen,
        status: s.status,
        lastAction: s.lastAction,
      });
    });
    state.lastSeatSnap = nextSnap;

    if (isFinished && r.handNumber > 0 && state.celebratedHand !== r.handNumber) {
      state.celebratedHand = r.handNumber;
      const winIdx = r.result.winnerSeatIdx;
      const winnerAnchor =
        winIdx === r.mySeatIdx ? ui.myMetaPill : state.oppSeatNodes.get(winIdx)?.el;
      spawnVictoryFx(winnerAnchor);
    }
  } else {
    const initSnap = new Map();
    r.seats.forEach((s, idx) => {
      if (s) initSnap.set(idx, { betTotal: s.betTotal, seen: s.seen, status: s.status, lastAction: s.lastAction });
    });
    state.lastSeatSnap = initSnap;
    if (r.handNumber > 0) state.lastDealtHand = r.handNumber;
    if (isFinished && r.handNumber > 0) state.celebratedHand = r.handNumber;
  }

  state.prevHandNumber = r.handNumber;
  state.prevPhase = r.phase;
  state.prevPot = r.pot;
}

function renderActionBar(r, me) {
  ui.actionBar.textContent = '';
  ui.comparePicker.classList.add('hidden');
  ui.raisePicker.classList.add('hidden');
  if (r.phase !== 'playing' || !me || me.status !== 'active') return;

  // Peek button available anytime while active and not seen yet!
  if (!me.seen) {
    const lookBtn = document.createElement('button');
    lookBtn.type = 'button';
    lookBtn.className = 'act-btn act-look';
    lookBtn.textContent = '看牌';
    lookBtn.addEventListener('click', () => sendMsg({ type: 'zjh_look' }));
    ui.actionBar.appendChild(lookBtn);
  }

  const callBtn = document.createElement('button');
  callBtn.type = 'button';
  callBtn.className = `act-btn act-call${r.isMyTurn ? ' turn-sheen' : ''}`;
  callBtn.textContent = `${me.seen ? '跟注' : '闷跟'} ${r.callCost}`;
  callBtn.disabled = !r.isMyTurn;
  callBtn.addEventListener('click', () => sendMsg({ type: 'zjh_call' }));
  ui.actionBar.appendChild(callBtn);

  const higherTiers = (r.stakeTiers || []).filter((t) => t > r.currentStake);
  const raiseBtn = document.createElement('button');
  raiseBtn.type = 'button';
  raiseBtn.className = 'act-btn act-raise';
  raiseBtn.textContent = '加注';
  raiseBtn.disabled = !r.isMyTurn || higherTiers.length === 0;
  raiseBtn.addEventListener('click', () => {
    state.comparePickerOpen = false;
    state.raisePickerOpen = !state.raisePickerOpen;
    renderActionBar(r, me);
  });
  ui.actionBar.appendChild(raiseBtn);

  const cmpBtn = document.createElement('button');
  cmpBtn.type = 'button';
  cmpBtn.className = 'act-btn act-compare';
  cmpBtn.textContent = r.roundNum < r.rules.minCompareRound ? `第${r.rules.minCompareRound}轮可比` : '比牌';
  cmpBtn.disabled = !r.canCompare;
  cmpBtn.addEventListener('click', () => {
    state.raisePickerOpen = false;
    state.comparePickerOpen = !state.comparePickerOpen;
    renderActionBar(r, me);
  });
  ui.actionBar.appendChild(cmpBtn);

  const foldBtn = document.createElement('button');
  foldBtn.type = 'button';
  foldBtn.className = 'act-btn act-fold';
  foldBtn.textContent = '弃牌';
  foldBtn.disabled = !r.isMyTurn;
  foldBtn.addEventListener('click', () => sendMsg({ type: 'zjh_fold' }));
  ui.actionBar.appendChild(foldBtn);

  if (state.raisePickerOpen && r.isMyTurn) {
    ui.raiseTiers.textContent = '';
    higherTiers.forEach((base) => {
      const actual = me.seen ? base * 2 : base;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini-btn mini-accent';
      b.disabled = me.chips < actual;
      b.textContent = `${actual}`;
      b.addEventListener('click', () => {
        state.raisePickerOpen = false;
        sendMsg({ type: 'zjh_raise', stake: base });
      });
      ui.raiseTiers.appendChild(b);
    });
    ui.raisePicker.classList.remove('hidden');
  }

  if (state.comparePickerOpen && r.canCompare) {
    ui.compareTargets.textContent = '';
    r.seats
      .filter((s) => s && s.status === 'active' && !s.isMe)
      .forEach((opp) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mini-btn mini-accent';
        b.textContent = opp.name;
        b.addEventListener('click', () => {
          state.comparePickerOpen = false;
          sendMsg({ type: 'zjh_compare', targetSeat: opp.seatIdx });
        });
        ui.compareTargets.appendChild(b);
      });
    ui.comparePicker.classList.remove('hidden');
  }
}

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

function chatKeyOf(m) {
  return `${m.id || ''}|${m.ts || ''}|${m.type || ''}|${m.sender || ''}|${m.text || ''}`;
}

function syncChat(list, forceReset = false) {
  const arr = Array.isArray(list) ? list : [];
  const nextKeys = arr.map(chatKeyOf);
  const prevKeys = state.chatRenderedKeys;
  const canAppend =
    !forceReset &&
    nextKeys.length >= prevKeys.length &&
    prevKeys.every((k, i) => nextKeys[i] === k);

  if (canAppend) {
    if (nextKeys.length === prevKeys.length) return;
    for (let i = prevKeys.length; i < arr.length; i += 1) {
      ui.chatMessages.appendChild(createChatEl(arr[i]));
    }
  } else {
    ui.chatMessages.textContent = '';
    arr.forEach((m) => ui.chatMessages.appendChild(createChatEl(m)));
  }
  state.chatRenderedKeys = nextKeys;
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

function appendChat(m) {
  state.chatRenderedKeys.push(chatKeyOf(m));
  ui.chatMessages.appendChild(createChatEl(m));
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

// ============================================================
// Event Listeners
// ============================================================
document.querySelectorAll('[data-ante]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-ante]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.ante = Number(b.dataset.ante);
  });
});
document.querySelectorAll('[data-rounds]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-rounds]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.maxRounds = Number(b.dataset.rounds);
  });
});
document.querySelectorAll('[data-compare]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-compare]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.minCompareRound = Number(b.dataset.compare);
  });
});

ui.btnRandomName.addEventListener('click', () => {
  const n = randomName();
  ui.inputNickname.value = n;
  state.nickname = n;
  localStorage.setItem('yayin_nickname', n);
});

function createRoom(solo) {
  ensureTransport(() => {
    sendMsg({
      type: 'zjh_create_room',
      name: getEffectiveNickname(),
      ante: state.ante,
      maxRounds: state.maxRounds,
      minCompareRound: state.minCompareRound,
      special235: ui.chk235.checked,
      solo,
    });
  });
}

ui.btnSoloStart.addEventListener('click', () => createRoom(true));
ui.btnCreateRoom.addEventListener('click', () => createRoom(false));

function joinByCode(raw, silent = false) {
  const code = extractRoomCode(raw);
  if (code.length < 4) {
    if (!silent) {
      ui.joinHint.textContent = '请输入有效的六位房号';
      ui.joinHint.className = 'field-hint error';
    }
    return;
  }
  ensureTransport(() => sendMsg({ type: 'zjh_join_room', code, name: getEffectiveNickname() }));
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
ui.btnFillBots.addEventListener('click', () => sendMsg({ type: 'zjh_fill_bots' }));
ui.btnStartNow.addEventListener('click', () => sendMsg({ type: 'zjh_start_hand' }));
ui.btnNextHand.addEventListener('click', () => sendMsg({ type: 'zjh_start_hand' }));
ui.btnTakeBot.addEventListener('click', () => sendMsg({ type: 'zjh_take_bot_seat' }));
ui.btnTopup.addEventListener('click', () => sendMsg({ type: 'zjh_topup' }));
ui.btnTopupBanner.addEventListener('click', () => sendMsg({ type: 'zjh_topup' }));
ui.btnCancelCompare.addEventListener('click', () => {
  state.comparePickerOpen = false;
  renderRoom();
});
ui.btnCancelRaise.addEventListener('click', () => {
  state.raisePickerOpen = false;
  renderRoom();
});

ui.btnCopyCode.addEventListener('click', () => {
  if (state.roomCode) copyText(state.roomCode, `已复制房号：${state.roomCode}`);
});
function copyInvite() {
  if (state.roomCode) copyText(`${window.location.origin}/games/zjh/?room=${state.roomCode}`, '已复制拼三张邀请链接');
}
ui.btnCopyLink.addEventListener('click', copyInvite);
ui.btnWaitCopy.addEventListener('click', copyInvite);

ui.btnSound.addEventListener('click', () => {
  const muted = zjhAudio.toggleMute();
  ui.btnSound.classList.toggle('muted', muted);
  showToast(muted ? '已静音' : '已开启音效', 'info', 1300);
});
ui.btnRules.addEventListener('click', () => ui.rulesModal.classList.remove('hidden'));
ui.btnCloseRules.addEventListener('click', () => ui.rulesModal.classList.add('hidden'));
ui.rulesModal.addEventListener('click', (e) => {
  if (e.target === ui.rulesModal) ui.rulesModal.classList.add('hidden');
});

ui.quickPhrases.querySelectorAll('[data-phrase]').forEach((chip) => {
  chip.addEventListener('click', () => sendMsg({ type: 'zjh_chat', text: chip.dataset.phrase }));
});
ui.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = ui.inputChat.value.trim();
  if (!txt) return;
  sendMsg({ type: 'zjh_chat', text: txt });
  ui.inputChat.value = '';
});

(async function checkInvite() {
  const params = new URLSearchParams(window.location.search);
  const code = extractRoomCode(params.get('room') || '');
  if (!code) return;
  ui.inputRoomCode.value = code;
  if (sessionStorage.getItem('yayin_zjh_last_room') === code) {
    joinByCode(code, true);
    return;
  }
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    if (!res.ok) return;
    const info = await res.json();
    ui.inviteBanner.classList.remove('hidden');
    ui.inviteRoomCode.textContent = info.code;
    ui.inviteRoomMeta.textContent = `${info.humanCount || 0} 位玩家 · ${info.botCount || 0} AI`;
  } catch { /* ignore */ }
})();
