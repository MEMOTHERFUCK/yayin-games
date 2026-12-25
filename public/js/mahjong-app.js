import {
  WIND_LABELS,
  formatTileName,
  getDiscardTenpaiHints,
  countTiles,
  tileIndex,
} from './mahjong-engine.js';
import { createTileElement } from './mahjong-tiles.js';
import { mjAudio } from './mahjong-audio.js';

const POETIC_NAMES = [
  '青衫客', '听风者', '松间月', '煮雪人', '云山客', '竹溪友',
  '临水弈', '白鹭洲', '秋水心', '疏影客', '雀友甲', '望舒',
];

function randomName() {
  return POETIC_NAMES[Math.floor(Math.random() * POETIC_NAMES.length)];
}

function getPlayerToken() {
  let tok = sessionStorage.getItem('yayin_mj_token');
  if (!tok) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    tok = 'mj_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem('yayin_mj_token', tok);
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
  btnBackMjLobby: $('btn-back-mj-lobby'),
  roomHeaderInfo: $('room-header-info'),
  headerRoomCode: $('header-room-code'),
  headerRuleTag: $('header-rule-tag'),
  headerSpecTag: $('header-spec-tag'),
  btnCopyCode: $('btn-copy-code'),
  btnCopyLink: $('btn-copy-link'),
  connIndicator: $('conn-indicator'),
  connText: $('conn-text'),
  btnRules: $('btn-rules'),
  btnCloseRules: $('btn-close-rules'),
  rulesModal: $('rules-modal'),
  btnSound: $('btn-sound'),

  // Lobby
  lobbyView: $('mj-lobby-view'),
  heroTileFan: $('hero-tile-fan'),
  inviteBanner: $('invite-banner'),
  inviteRoomCode: $('invite-room-code'),
  inviteRoomMeta: $('invite-room-meta'),
  btnInviteDismiss: $('btn-invite-dismiss'),
  inputNickname: $('input-nickname'),
  btnRandomName: $('btn-random-name'),
  btnSoloStart: $('btn-solo-start'),
  btnCreateRoom: $('btn-create-room'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  joinHint: $('join-hint'),

  // Table
  tableView: $('mj-table-view'),
  feltTable: $('felt-table'),
  wallTop: $('wall-top'),
  wallBottom: $('wall-bottom'),
  wallLeft: $('wall-left'),
  wallRight: $('wall-right'),
  seatTop: $('seat-top'),
  seatLeft: $('seat-left'),
  seatRight: $('seat-right'),
  riverTop: $('river-top'),
  riverLeft: $('river-left'),
  riverRight: $('river-right'),
  riverBottom: $('river-bottom'),
  cdTop: $('cd-top'),
  cdLeft: $('cd-left'),
  cdRight: $('cd-right'),
  cdBottom: $('cd-bottom'),
  compassRound: $('compass-round'),
  wallCount: $('wall-count'),
  compassTurn: $('compass-turn'),
  fxOverlay: $('mj-fx-overlay'),
  turnBanner: $('turn-banner'),

  waitingOverlay: $('waiting-overlay'),
  waitingCode: $('waiting-code'),
  waitingCount: $('waiting-count'),
  waitingSeatsGrid: $('waiting-seats-grid'),
  btnWaitingCopy: $('btn-waiting-copy'),
  btnFillBots: $('btn-fill-bots'),
  waitingNonhostHint: $('waiting-nonhost-hint'),

  spectatorBar: $('spectator-bar'),
  btnTakeBot: $('btn-take-bot'),

  tenpaiPreview: $('tenpai-preview'),
  actionBar: $('action-bar'),
  myMetaRow: $('my-meta-row'),
  myMelds: $('my-melds'),
  myHand: $('my-hand'),
  handTip: $('hand-tip'),

  // Side
  sideDealerInfo: $('side-dealer-info'),
  scoreboardList: $('scoreboard-list'),
  chatMessages: $('chat-messages'),
  quickPhrases: $('quick-phrases'),
  chatForm: $('chat-form'),
  inputChat: $('input-chat'),

  // Settlement
  settlementModal: $('settlement-modal'),
  btnCloseSettle: $('btn-close-settle'),
  settleBanner: $('settle-banner'),
  settlePlayers: $('settle-players'),
  btnViewTable: $('btn-view-table'),
  btnNextRound: $('btn-next-round'),

  toastContainer: $('toast-container'),
};

const state = {
  inTable: false,
  playerToken: getPlayerToken(),
  nickname: localStorage.getItem('yayin_nickname') || randomName(),
  withHonors: true,
  allowDianpao: true,

  // Transport (WS primary + SSE fallback)
  transport: 'ws',
  ws: null,
  wsConnected: false,
  wsEverOpened: false,
  wsFallbackTimer: null,
  eventSource: null,
  sseConnected: false,
  pendingAction: null,
  reconnectTimer: null,
  pingTimer: null,

  roomCode: null,
  room: null,
  selectedTileIdx: -1,
  discardPending: false,
  settlementDismissedForRound: 0,
  fxTimer: null,
};

ui.inputNickname.value = state.nickname;
ui.btnSound.classList.toggle('muted', mjAudio.isMuted());

// Lobby decorative 3D tile fan
function renderHeroTiles() {
  const sample = ['1m', '2m', '3m', '5p', '5s', '5z', '6z', '7z'];
  ui.heroTileFan.textContent = '';
  sample.forEach((t, idx) => {
    const el = createTileElement(t, { size: 'lg' });
    const tilt = (idx - 3.5) * 2.2;
    const lift = Math.abs(idx - 3.5) * 2.6;
    el.style.transform = `rotateX(-10deg) rotateZ(${tilt}deg) translateY(${lift}px)`;
    ui.heroTileFan.appendChild(el);
  });
}
renderHeroTiles();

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

function getRelativePos(room, seatIdx) {
  if (!room || seatIdx == null || seatIdx < 0) return 'center';
  const baseSeat = room.mySeatIdx >= 0 ? room.mySeatIdx : 0;
  const diff = (seatIdx - baseSeat + 4) % 4;
  return diff === 0 ? 'bottom' : diff === 1 ? 'right' : diff === 2 ? 'top' : 'left';
}

function triggerFxStamp(mainText, subText = '', variant = 'peng', relPos = 'center', shake = false) {
  if (!ui.fxOverlay) return;
  clearTimeout(state.fxTimer);
  ui.fxOverlay.textContent = '';
  const el = document.createElement('div');
  el.className = `mj-fx-stamp fx-${variant} ${relPos !== 'center' ? `fx-pos-${relPos}` : ''}`;
  const main = document.createElement('span');
  main.className = 'fx-main';
  main.textContent = mainText;
  el.appendChild(main);
  if (subText) {
    const sub = document.createElement('span');
    sub.className = 'fx-sub';
    sub.textContent = subText;
    el.appendChild(sub);
  }
  ui.fxOverlay.appendChild(el);
  if (shake && ui.feltTable) {
    ui.feltTable.classList.remove('mj-shake');
    void ui.feltTable.offsetWidth;
    ui.feltTable.classList.add('mj-shake');
  }
  state.fxTimer = setTimeout(() => {
    ui.fxOverlay.textContent = '';
  }, 1500);
}

function renderTileWalls(wallCount, withHonors) {
  const maxTiles = withHonors ? 136 : 108;
  const ratio = Math.max(0, Math.min(1, wallCount / maxTiles));
  const fill = (el, maxPips) => {
    if (!el) return;
    const count = Math.ceil(ratio * maxPips);
    el.textContent = '';
    for (let i = 0; i < count; i += 1) {
      const pip = document.createElement('span');
      pip.className = 'wall-pip';
      el.appendChild(pip);
    }
  };
  fill(ui.wallTop, 16);
  fill(ui.wallBottom, 16);
  fill(ui.wallLeft, 10);
  fill(ui.wallRight, 10);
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
// Dual Transport (WebSocket primary, SSE+POST fallback)
// ============================================================
function setConnStatus(status) {
  if (!state.inTable) {
    ui.connIndicator.classList.add('hidden');
    return;
  }
  ui.connIndicator.classList.remove('hidden', 'reconnecting');
  if (status === 'connected') {
    ui.connText.textContent = '已连接';
  } else {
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
        setConnStatus('connected');
        return;
      }
      handleMessage(msg);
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
    } else if (state.inTable && state.roomCode) {
      sendMsg({ type: 'mj_join_room', code: state.roomCode, name: getEffectiveNickname() });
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
    if (state.inTable && state.roomCode) {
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
      .catch(() => showToast('网络请求失败，请重试', 'error'));
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(full));
  }
}

function handleMessage(msg) {
  if (msg.type === 'mj_error') {
    state.discardPending = false;
    showToast(msg.message || '操作失败', 'error');
    if (msg.code === 'ROOM_NOT_FOUND') {
      sessionStorage.removeItem('yayin_mj_last_room');
      leaveToLobby();
    }
    return;
  }

  if (msg.type === 'mj_joined') {
    state.inTable = true;
    state.roomCode = msg.state.code;
    state.room = msg.state;
    state.selectedTileIdx = -1;
    state.discardPending = false;
    state.settlementDismissedForRound = 0;
    sessionStorage.setItem('yayin_mj_last_room', msg.state.code);
    updateUrlRoom(msg.state.code);
    enterTableView();
    renderRoom();
    renderChat(msg.state.chat || []);
    return;
  }

  if (msg.type === 'mj_state') {
    const prev = state.room;
    state.room = msg.state;
    const meta = msg.meta || {};
    state.newMeldSeatIdx = -1;
    state.justDrawnForMe = false;
    if (meta.event === 'tile_discarded') {
      mjAudio.playTileClack(1);
      if (meta.seatIdx === msg.state.mySeatIdx) {
        state.discardPending = true;
      }
    } else if (meta.event === 'peng') {
      mjAudio.playPengOrGang();
      state.newMeldSeatIdx = meta.seatIdx;
      const actor = msg.state.seats[meta.seatIdx]?.name || '';
      triggerFxStamp('碰！', actor ? `${actor} · ${formatTileName(meta.tile)}` : formatTileName(meta.tile), 'peng', getRelativePos(msg.state, meta.seatIdx), false);
      if (meta.seatIdx === msg.state.mySeatIdx) {
        state.discardPending = false;
      }
    } else if (meta.event === 'gang') {
      mjAudio.playPengOrGang();
      state.newMeldSeatIdx = meta.seatIdx;
      const actor = msg.state.seats[meta.seatIdx]?.name || '';
      const gLabel = meta.gangType === 'angang' ? '暗杠！' : meta.gangType === 'bugang' ? '补杠！' : '杠！';
      triggerFxStamp(gLabel, actor ? `${actor} · ${formatTileName(meta.tile)}` : formatTileName(meta.tile), 'gang', getRelativePos(msg.state, meta.seatIdx), true);
      if (meta.seatIdx === msg.state.mySeatIdx) {
        state.discardPending = false;
      }
    } else if (meta.event === 'rob_kong_pending') {
      triggerFxStamp('抢杠胡！', `${formatTileName(meta.tile)} 可抢杠`, 'hu', 'center', true);
    } else if (meta.event === 'tile_drawn') {
      if (meta.seatIdx === msg.state.mySeatIdx) {
        state.discardPending = false;
        state.justDrawnForMe = true;
      }
    } else if (meta.event === 'round_end') {
      state.discardPending = false;
      if (msg.state.result?.type === 'hu') {
        mjAudio.playHu();
        const wNames = (msg.state.result.winners || []).map((w) => w.name).join('、');
        const label = msg.state.result.winType === 'zimo' ? '自摸！' : msg.state.result.winType === 'rob_kong' ? '抢杠胡！' : '胡！';
        triggerFxStamp(label, wNames, 'hu', 'center', true);
      } else {
        mjAudio.playDraw();
        triggerFxStamp('荒庄', '牌山已空', 'neutral', 'center', false);
      }
    } else if (meta.event === 'round_start') {
      state.selectedTileIdx = -1;
      state.discardPending = false;
      state.settlementDismissedForRound = 0;
      ui.settlementModal.classList.add('hidden');
      triggerFxStamp(`第 ${msg.state.roundNumber} 局`, '开局发牌', 'peng', 'center', false);
    }

    if (
      msg.state.phase === 'playing' &&
      msg.state.turnPhase === 'discard' &&
      msg.state.currentSeat === msg.state.mySeatIdx &&
      (msg.state.seats[msg.state.mySeatIdx]?.hand?.length || 0) % 3 === 2
    ) {
      state.discardPending = false;
    } else if (msg.state.turnPhase !== 'discard' || msg.state.currentSeat !== msg.state.mySeatIdx) {
      state.selectedTileIdx = -1;
    }

    if (prev && prev.currentSeat !== msg.state.currentSeat) {
      state.selectedTileIdx = -1;
    }

    renderRoom();
    if (msg.state.chat) renderChat(msg.state.chat);
    return;
  }

  if (msg.type === 'mj_chat_message' && msg.message) {
    if (state.room) state.room.chat = [...(state.room.chat || []), msg.message];
    appendChat(msg.message);
    return;
  }

  if (msg.type === 'mj_left') {
    state.room = null;
    state.roomCode = null;
    sessionStorage.removeItem('yayin_mj_last_room');
  }
}

function enterTableView() {
  ui.lobbyView.classList.add('hidden');
  ui.tableView.classList.remove('hidden');
  ui.linkBackHall.classList.add('hidden');
  ui.btnBackMjLobby.classList.remove('hidden');
  ui.roomHeaderInfo.classList.remove('hidden');
  setConnStatus(state.wsConnected || state.sseConnected ? 'connected' : 'reconnecting');
}

function leaveToLobby() {
  if (state.inTable && state.roomCode) {
    sendMsg({ type: 'mj_leave_room' });
    sessionStorage.removeItem('yayin_mj_last_room');
  }
  state.inTable = false;
  state.roomCode = null;
  state.room = null;
  state.selectedTileIdx = -1;
  updateUrlRoom(null);
  ui.tableView.classList.add('hidden');
  ui.lobbyView.classList.remove('hidden');
  ui.linkBackHall.classList.remove('hidden');
  ui.btnBackMjLobby.classList.add('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.connIndicator.classList.add('hidden');
  ui.settlementModal.classList.add('hidden');
}

// ============================================================
// Rendering Table (relative seat rotation so self is always bottom)
// ============================================================
function getVisibleCounts(room) {
  const list = [];
  for (const s of room.seats) {
    if (!s) continue;
    for (const d of s.discards) list.push(d.tile);
    for (const m of s.melds) {
      if (m.type !== 'angang') list.push(...m.tiles);
    }
    if (s.hand) list.push(...s.hand);
  }
  return countTiles(list);
}

function renderMeldGroup(meld, size = 'sm', isNew = false) {
  const g = document.createElement('div');
  g.className = `meld-group${isNew ? ' is-new' : ''}`;
  const isAnGang = meld.type === 'angang';
  meld.tiles.forEach((t, idx) => {
    const faceDown = isAnGang && idx !== 1;
    g.appendChild(createTileElement(t, { size, faceDown }));
  });
  return g;
}

function renderOpponentSeat(container, seat, isTurn, sideDir = 'top') {
  container.textContent = '';
  if (!seat) return;

  const badge = document.createElement('div');
  badge.className = `player-badge${isTurn ? ' active' : ''}`;
  const wind = document.createElement('span');
  wind.className = `wind-tag${seat.isDealer ? ' dealer' : ''}`;
  wind.textContent = seat.wind;
  const name = document.createElement('span');
  name.className = 'seat-name';
  name.textContent = seat.isBot ? seat.name.replace(/·AI$/i, '') : seat.name;
  badge.append(wind, name);
  if (seat.isBot) {
    const chip = document.createElement('span');
    chip.className = 'bot-chip';
    chip.textContent = 'AI';
    badge.appendChild(chip);
  }
  const sc = document.createElement('span');
  sc.className = 'seat-score';
  sc.textContent = `${seat.score >= 0 ? '+' : ''}${seat.score}`;
  badge.appendChild(sc);
  container.appendChild(badge);

  const isSide = sideDir === 'left' || sideDir === 'right';
  const handWrap = document.createElement('div');

  if (isSide) {
    const body = document.createElement('div');
    body.className = `side-seat-body side-${sideDir}`;

    if (seat.hand) {
      // Round finished: show revealed faces in a compact readable grid
      handWrap.className = 'opponent-tiles side-revealed';
      seat.hand.forEach((t) => handWrap.appendChild(createTileElement(t, { size: 'xs' })));
    } else {
      // Active play: single parallel vertical rack (no wrapping/stacking!)
      handWrap.className = 'opponent-rack-vertical';
      const cnt = seat.handCount || 0;
      for (let i = 0; i < cnt; i += 1) {
        handWrap.appendChild(createTileElement('1m', { size: 'side', faceDown: true }));
      }
    }
    body.appendChild(handWrap);

    if (seat.melds && seat.melds.length > 0) {
      const meldsWrap = document.createElement('div');
      meldsWrap.className = 'melds-row side-melds';
      seat.melds.forEach((m, mIdx) => {
        const isNew = state.newMeldSeatIdx === seat.seatIdx && mIdx === seat.melds.length - 1;
        meldsWrap.appendChild(renderMeldGroup(m, 'xs', isNew));
      });
      body.appendChild(meldsWrap);
    }
    container.appendChild(body);
    return;
  }

  // Top seat: single parallel horizontal row when concealed
  handWrap.className = 'opponent-tiles top-row';
  if (seat.hand) {
    seat.hand.forEach((t) => handWrap.appendChild(createTileElement(t, { size: 'sm' })));
  } else {
    const cnt = seat.handCount || 0;
    for (let i = 0; i < cnt; i += 1) {
      handWrap.appendChild(createTileElement('1m', { size: 'sm', faceDown: true }));
    }
  }
  container.appendChild(handWrap);

  if (seat.melds && seat.melds.length > 0) {
    const meldsWrap = document.createElement('div');
    meldsWrap.className = 'melds-row';
    seat.melds.forEach((m, mIdx) => {
      const isNew = state.newMeldSeatIdx === seat.seatIdx && mIdx === seat.melds.length - 1;
      meldsWrap.appendChild(renderMeldGroup(m, 'xs', isNew));
    });
    container.appendChild(meldsWrap);
  }
}

function renderRiver(container, seat, lastDiscard) {
  container.textContent = '';
  if (!seat) return;
  for (const d of seat.discards) {
    const isLast = lastDiscard && lastDiscard.id === d.id;
    container.appendChild(
      createTileElement(d.tile, {
        size: 'sm',
        isLastDiscard: isLast && !d.claimed,
        isClaimed: Boolean(d.claimed),
      })
    );
  }
}

function renderRoom() {
  const r = state.room;
  if (!r) return;

  // Header
  ui.headerRoomCode.textContent = r.code;
  const deckTag = r.rules.withHonors ? '136张' : '108张';
  const huTag = r.rules.allowDianpao ? '可点炮' : '只自摸';
  ui.headerRuleTag.textContent = `${deckTag} · ${huTag}`;
  ui.headerSpecTag.textContent = `${r.spectatorCount} 观战`;
  ui.headerSpecTag.classList.toggle('hidden', r.spectatorCount <= 0);

  // Relative rotation (self always bottom)
  const baseSeat = r.mySeatIdx >= 0 ? r.mySeatIdx : 0;
  const idxBottom = baseSeat;
  const idxRight = (baseSeat + 1) % 4;
  const idxTop = (baseSeat + 2) % 4;
  const idxLeft = (baseSeat + 3) % 4;

  const activeSeat = r.phase === 'playing' ? r.currentSeat : -1;
  renderOpponentSeat(ui.seatRight, r.seats[idxRight], activeSeat === idxRight, 'right');
  renderOpponentSeat(ui.seatTop, r.seats[idxTop], activeSeat === idxTop, 'top');
  renderOpponentSeat(ui.seatLeft, r.seats[idxLeft], activeSeat === idxLeft, 'left');

  renderRiver(ui.riverBottom, r.seats[idxBottom], r.lastDiscard);
  renderRiver(ui.riverRight, r.seats[idxRight], r.lastDiscard);
  renderRiver(ui.riverTop, r.seats[idxTop], r.lastDiscard);
  renderRiver(ui.riverLeft, r.seats[idxLeft], r.lastDiscard);

  // Center compass & shrinking 3D tile walls
  renderTileWalls(r.wallCount, r.rules.withHonors);
  if (ui.cdBottom) {
    ui.cdBottom.textContent = WIND_LABELS[idxBottom];
    ui.cdRight.textContent = WIND_LABELS[idxRight];
    ui.cdTop.textContent = WIND_LABELS[idxTop];
    ui.cdLeft.textContent = WIND_LABELS[idxLeft];
    ui.cdBottom.classList.toggle('lit', activeSeat === idxBottom);
    ui.cdRight.classList.toggle('lit', activeSeat === idxRight);
    ui.cdTop.classList.toggle('lit', activeSeat === idxTop);
    ui.cdLeft.classList.toggle('lit', activeSeat === idxLeft);
  }
  ui.compassRound.textContent = `第 ${r.roundNumber} 局${r.dealerStreak > 0 ? ` · 连${r.dealerStreak}` : ''}`;
  ui.wallCount.textContent = String(r.wallCount);
  if (r.phase === 'waiting') ui.compassTurn.textContent = '等待开局';
  else if (r.phase === 'finished') ui.compassTurn.textContent = '本局已结束';
  else if (r.turnPhase === 'claim' || r.turnPhase === 'rob_kong') ui.compassTurn.textContent = '响应中…';
  else if (r.turnPhase === 'advancing') ui.compassTurn.textContent = `${WIND_LABELS[r.currentSeat]}已出牌`;
  else ui.compassTurn.textContent = `${WIND_LABELS[r.currentSeat]}位回合`;

  // Waiting overlay
  const isWaiting = r.phase === 'waiting';
  ui.waitingOverlay.classList.toggle('hidden', !isWaiting);
  if (isWaiting) {
    ui.waitingCode.textContent = r.code;
    const filledCount = r.seats.filter(Boolean).length;
    ui.waitingCount.textContent = String(filledCount);
    ui.waitingSeatsGrid.textContent = '';
    r.seats.forEach((s, idx) => {
      const box = document.createElement('div');
      box.className = `wait-seat-box${s ? ' filled' : ''}`;
      box.textContent = s ? `${WIND_LABELS[idx]} · ${s.name}${s.isBot && !s.name.includes('AI') ? ' (AI)' : ''}` : `${WIND_LABELS[idx]} · 空位`;
      ui.waitingSeatsGrid.appendChild(box);
    });
    ui.btnFillBots.classList.toggle('hidden', !r.isHost);
    ui.waitingNonhostHint.classList.toggle('hidden', r.isHost);
  }

  // Spectator bar
  const isSpectator = r.myRole === 'spectator' && !isWaiting;
  ui.spectatorBar.classList.toggle('hidden', !isSpectator);
  ui.btnTakeBot.classList.toggle('hidden', !(isSpectator && r.hasBotSeat));

  // Bottom self seat
  const me = r.seats[idxBottom];
  ui.myMetaRow.textContent = '';
  if (me) {
    const badge = document.createElement('div');
    badge.className = `player-badge${activeSeat === idxBottom ? ' active' : ''}`;
    const wind = document.createElement('span');
    wind.className = `wind-tag${me.isDealer ? ' dealer' : ''}`;
    wind.textContent = me.wind;
    const nm = document.createElement('span');
    nm.className = 'seat-name';
    nm.textContent = me.isMe ? `${me.name}（我）` : me.name;
    const sc = document.createElement('span');
    sc.className = 'seat-score';
    sc.textContent = `${me.score >= 0 ? '+' : ''}${me.score}`;
    badge.append(wind, nm, sc);
    ui.myMetaRow.appendChild(badge);
  }

  // My melds
  ui.myMelds.textContent = '';
  if (me && me.melds) {
    me.melds.forEach((m, mIdx) => {
      const isNew = state.newMeldSeatIdx === idxBottom && mIdx === me.melds.length - 1;
      ui.myMelds.appendChild(renderMeldGroup(m, 'md', isNew));
    });
  }

  // My hand & Tenpai hints
  const hand = me?.hand || [];
  const isMyDiscardTurn =
    !state.discardPending &&
    r.phase === 'playing' &&
    r.turnPhase === 'discard' &&
    r.mySeatIdx === r.currentSeat &&
    hand.length % 3 === 2;
  let tenpaiHints = {};
  if (isMyDiscardTurn) {
    tenpaiHints = getDiscardTenpaiHints(hand, me.melds || [], r.rules);
  }

  ui.myHand.textContent = '';
  if (me && me.hand) {
    // Place lastDrawn tile on far right visually if it exists
    const visual = hand.slice();
    let drawnIdx = -1;
    if (me.lastDrawn) {
      const li = visual.lastIndexOf(me.lastDrawn);
      if (li >= 0) {
        const [dt] = visual.splice(li, 1);
        visual.push(dt);
        drawnIdx = visual.length - 1;
      }
    }

    visual.forEach((tile, vIdx) => {
      const waits = tenpaiHints[tile] || [];
      const isDrawnPos = vIdx === drawnIdx && visual.length % 3 === 2;
      const el = createTileElement(tile, {
        size: 'lg',
        isSelected: state.selectedTileIdx === vIdx,
        isDrawn: isDrawnPos,
        tenpaiCount: waits.length,
      });
      if (isDrawnPos && state.justDrawnForMe) el.classList.add('just-drawn');
      if (isMyDiscardTurn) {
        el.addEventListener('click', () => handleHandTileClick(vIdx, tile, waits, r));
      }
      ui.myHand.appendChild(el);
    });

    // Reserve invisible slot for the 14th drawn tile so discarding doesn't re-center/jitter remaining tiles
    if (r.phase === 'playing' && visual.length % 3 === 1) {
      const spacer = document.createElement('div');
      spacer.className = 'mj-tile-slot-spacer';
      spacer.setAttribute('aria-hidden', 'true');
      ui.myHand.appendChild(spacer);
    }
  } else if (me) {
    for (let i = 0; i < (me.handCount || 0); i += 1) {
      ui.myHand.appendChild(createTileElement('1m', { size: 'lg', faceDown: true }));
    }
  }
  state.newMeldSeatIdx = -1;
  state.justDrawnForMe = false;

  // Tenpai preview strip (with real mini 3D tiles)
  const renderTenpaiPreview = (discardTile, waits) => {
    if (!waits || waits.length === 0) {
      ui.tenpaiPreview.classList.add('hidden');
      return;
    }
    const visCounts = getVisibleCounts(r);
    ui.tenpaiPreview.textContent = '';
    const lead = document.createElement('span');
    lead.textContent = `打 ${formatTileName(discardTile)} 听：`;
    ui.tenpaiPreview.appendChild(lead);
    waits.forEach((w) => {
      const rem = Math.max(0, 4 - visCounts[tileIndex(w)]);
      const chip = document.createElement('span');
      chip.className = 'tenpai-wait-chip';
      chip.appendChild(createTileElement(w, { size: 'sm' }));
      const num = document.createElement('span');
      num.className = `tenpai-rem${rem === 0 ? ' empty' : ''}`;
      num.textContent = rem > 0 ? `余${rem}` : '绝';
      chip.appendChild(num);
      ui.tenpaiPreview.appendChild(chip);
    });
    ui.tenpaiPreview.classList.remove('hidden');
  };

  if (state.selectedTileIdx >= 0 && isMyDiscardTurn) {
    const selectedEl = ui.myHand.children[state.selectedTileIdx];
    const t = selectedEl?.dataset.tile;
    const waits = t ? tenpaiHints[t] : null;
    renderTenpaiPreview(t, waits);
  } else {
    ui.tenpaiPreview.classList.add('hidden');
  }

  // Prominent 3D Turn / Action Status Banner (uses .is-idle to reserve height -> zero layout jitter!)
  if (ui.turnBanner) {
    if (r.myActions && r.phase === 'playing') {
      const urgentHu = r.myActions.canHu || (r.myActions.options || []).includes('hu');
      ui.turnBanner.textContent = urgentHu
        ? '可胡牌！请点击下方按钮确认'
        : r.myActions.kind === 'self'
          ? '可杠牌或自摸！请选择操作'
          : `可响应【${formatTileName(r.myActions.tile)}】！`;
      ui.turnBanner.classList.remove('is-idle');
      ui.turnBanner.classList.toggle('is-urgent', urgentHu);
    } else if (isMyDiscardTurn) {
      ui.turnBanner.textContent = '轮到您出牌 · 单击选牌 / 再点打出';
      ui.turnBanner.classList.remove('is-idle', 'is-urgent');
    } else {
      ui.turnBanner.classList.add('is-idle');
      ui.turnBanner.classList.remove('is-urgent');
    }
  }

  // Hand tip
  if (r.phase === 'finished') ui.handTip.textContent = '本局已推倒亮牌，点击右上或结算窗继续下一局';
  else if (isMyDiscardTurn) ui.handTip.textContent = '单击选牌查看听牌（金标「听」可听牌），再次点击打出';
  else if (r.myActions) ui.handTip.textContent = '请先选择上方高亮操作按钮';
  else ui.handTip.textContent = '等待其他玩家出牌…';

  // Action Bar (胡 / 杠 / 碰 / 过)
  renderActionBar(r);

  // Side scoreboard
  ui.sideDealerInfo.textContent = `庄家：${WIND_LABELS[r.dealer]}`;
  ui.scoreboardList.textContent = '';
  r.seats.forEach((s, idx) => {
    const row = document.createElement('div');
    row.className = `score-row${activeSeat === idx ? ' is-turn' : ''}`;
    const wind = document.createElement('span');
    wind.className = `wind-tag${idx === r.dealer ? ' dealer' : ''}`;
    wind.textContent = WIND_LABELS[idx];
    const nm = document.createElement('span');
    nm.textContent = s ? `${s.name}${s.isBot && !s.name.includes('AI') ? ' (AI)' : ''}` : '空位';
    const val = document.createElement('span');
    const sc = s ? s.score : 0;
    val.className = `score-val${sc > 0 ? ' pos' : sc < 0 ? ' neg' : ''}`;
    val.textContent = s ? `${sc >= 0 ? '+' : ''}${sc}` : '--';
    row.append(wind, nm, val);
    ui.scoreboardList.appendChild(row);
  });

  // Settlement modal
  if (r.phase === 'finished' && r.result && state.settlementDismissedForRound !== r.roundNumber) {
    renderSettlementModal(r);
  }
}

function renderActionBar(r) {
  ui.actionBar.textContent = '';
  const act = r.myActions;
  if (!act) {
    ui.actionBar.classList.add('hidden');
    return;
  }
  ui.actionBar.classList.remove('hidden');

  if (act.kind === 'self') {
    if (act.canHu) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'action-btn action-hu';
      btn.textContent = '自摸胡';
      btn.addEventListener('click', () => sendMsg({ type: 'mj_self_hu' }));
      ui.actionBar.appendChild(btn);
    }
    for (const g of act.gangs || []) {
      const wrap = document.createElement('div');
      wrap.className = 'action-target-wrap';
      wrap.appendChild(createTileElement(g.tile, { size: 'md' }));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'action-btn action-gang';
      btn.textContent = g.type === 'angang' ? '暗杠' : '补杠';
      btn.addEventListener('click', () => sendMsg({ type: 'mj_self_gang', tile: g.tile, gangType: g.type }));
      wrap.appendChild(btn);
      ui.actionBar.appendChild(wrap);
    }
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'action-btn action-pass';
    skipBtn.textContent = '先打牌';
    skipBtn.addEventListener('click', () => ui.actionBar.classList.add('hidden'));
    ui.actionBar.appendChild(skipBtn);
    return;
  }

  // Claim / Rob Kong with prominent 3D target tile preview
  const targetWrap = document.createElement('div');
  targetWrap.className = 'action-target-wrap';
  targetWrap.appendChild(createTileElement(act.tile, { size: 'md' }));
  const label = document.createElement('span');
  label.className = 'action-target-label';
  label.textContent = act.kind === 'rob_kong' ? '抢杠' : '目标牌';
  targetWrap.appendChild(label);
  ui.actionBar.appendChild(targetWrap);

  if (act.options.includes('hu')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'action-btn action-hu';
    b.textContent = act.kind === 'rob_kong' ? '抢杠胡' : '胡！';
    b.addEventListener('click', () => sendMsg({ type: 'mj_claim', action: 'hu' }));
    ui.actionBar.appendChild(b);
  }
  if (act.options.includes('gang')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'action-btn action-gang';
    b.textContent = '杠！';
    b.addEventListener('click', () => sendMsg({ type: 'mj_claim', action: 'gang' }));
    ui.actionBar.appendChild(b);
  }
  if (act.options.includes('peng')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'action-btn action-peng';
    b.textContent = '碰！';
    b.addEventListener('click', () => sendMsg({ type: 'mj_claim', action: 'peng' }));
    ui.actionBar.appendChild(b);
  }
  const pass = document.createElement('button');
  pass.type = 'button';
  pass.className = 'action-btn action-pass';
  pass.textContent = '过';
  pass.addEventListener('click', () => sendMsg({ type: 'mj_claim', action: 'pass' }));
  ui.actionBar.appendChild(pass);
}

function handleHandTileClick(vIdx, tile, waits, r) {
  if (state.discardPending) return;
  if (state.selectedTileIdx === vIdx) {
    sendDiscard(tile);
  } else {
    const prevEl = state.selectedTileIdx >= 0 ? ui.myHand.children[state.selectedTileIdx] : null;
    if (prevEl) prevEl.classList.remove('selected');
    state.selectedTileIdx = vIdx;
    const nextEl = ui.myHand.children[vIdx];
    if (nextEl) nextEl.classList.add('selected');
    mjAudio.playTileClack(0.45);

    if (waits && waits.length > 0 && r) {
      const visCounts = getVisibleCounts(r);
      ui.tenpaiPreview.textContent = '';
      const lead = document.createElement('span');
      lead.textContent = `打 ${formatTileName(tile)} 听：`;
      ui.tenpaiPreview.appendChild(lead);
      waits.forEach((w) => {
        const rem = Math.max(0, 4 - visCounts[tileIndex(w)]);
        const chip = document.createElement('span');
        chip.className = 'tenpai-wait-chip';
        chip.appendChild(createTileElement(w, { size: 'sm' }));
        const num = document.createElement('span');
        num.className = `tenpai-rem${rem === 0 ? ' empty' : ''}`;
        num.textContent = rem > 0 ? `余${rem}` : '绝';
        chip.appendChild(num);
        ui.tenpaiPreview.appendChild(chip);
      });
      ui.tenpaiPreview.classList.remove('hidden');
    } else {
      ui.tenpaiPreview.classList.add('hidden');
    }
  }
}

function sendDiscard(tile) {
  if (state.discardPending) return;
  state.discardPending = true;
  state.selectedTileIdx = -1;
  ui.tenpaiPreview.classList.add('hidden');
  sendMsg({ type: 'mj_discard', tile });
}

function renderSettlementModal(r) {
  const res = r.result;
  if (res.type === 'draw') {
    ui.settleBanner.textContent = '荒庄流局 · 牌山已空，推倒亮牌';
  } else {
    const wNames = res.winners.map((w) => w.name).join('、');
    const mode = res.winType === 'zimo' ? '自摸胡牌' : res.winType === 'rob_kong' ? '抢杠胡' : '推倒胡牌';
    ui.settleBanner.textContent = `${wNames} ${mode}！（胡牌：${formatTileName(res.winTile)}）`;
  }

  ui.settlePlayers.textContent = '';
  const winnerMap = new Map(res.winners.map((w) => [w.seatIdx, w]));

  r.seats.forEach((s, idx) => {
    if (!s) return;
    const winInfo = winnerMap.get(idx);
    const delta = res.scoreDeltas[idx] || 0;
    const row = document.createElement('div');
    row.className = `settle-row${winInfo ? ' winner' : ''}`;

    const head = document.createElement('div');
    head.className = 'settle-row-head';
    const title = document.createElement('span');
    title.textContent = `${WIND_LABELS[idx]} · ${s.name}${s.isBot && !s.name.includes('AI') ? ' (AI)' : ''}${res.loserSeat === idx ? '（放铳）' : ''}`;
    head.appendChild(title);

    if (winInfo) {
      const tags = document.createElement('div');
      tags.className = 'settle-tags';
      winInfo.tags.forEach((t) => {
        const sp = document.createElement('span');
        sp.className = 'fan-tag';
        sp.textContent = `${t.label} +${t.bonus}`;
        tags.appendChild(sp);
      });
      head.appendChild(tags);
    } else if (res.type === 'draw' && s.tenpaiAtFinish) {
      const sp = document.createElement('span');
      sp.className = 'fan-tag';
      sp.textContent = '已听牌';
      head.appendChild(sp);
    }

    const dEl = document.createElement('span');
    dEl.className = `settle-delta${delta > 0 ? ' pos' : delta < 0 ? ' neg' : ''}`;
    dEl.textContent = `${delta > 0 ? '+' : ''}${delta}`;
    head.appendChild(dEl);

    const tilesRow = document.createElement('div');
    tilesRow.className = 'settle-hand';
    (s.melds || []).forEach((m) => tilesRow.appendChild(renderMeldGroup(m, 'xs')));
    (s.hand || []).forEach((t) => tilesRow.appendChild(createTileElement(t, { size: 'sm' })));

    row.append(head, tilesRow);
    ui.settlePlayers.appendChild(row);
  });

  ui.btnNextRound.classList.toggle('hidden', r.mySeatIdx < 0);
  ui.settlementModal.classList.remove('hidden');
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
  s.textContent = `[${m.seatWind || '观'}] ${m.sender}：`;
  const txt = document.createElement('span');
  txt.textContent = m.text;
  div.append(s, txt);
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

// ============================================================
// Event Listeners
// ============================================================
document.querySelectorAll('[data-honors]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-honors]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.withHonors = btn.dataset.honors === '1';
  });
});

document.querySelectorAll('[data-dianpao]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-dianpao]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.allowDianpao = btn.dataset.dianpao === '1';
  });
});

ui.btnRandomName.addEventListener('click', () => {
  const n = randomName();
  ui.inputNickname.value = n;
  state.nickname = n;
  localStorage.setItem('yayin_nickname', n);
});

ui.btnSoloStart.addEventListener('click', () => {
  ensureTransport(() => {
    sendMsg({
      type: 'mj_create_room',
      name: getEffectiveNickname(),
      withHonors: state.withHonors,
      allowDianpao: state.allowDianpao,
      solo: true,
    });
  });
});

ui.btnCreateRoom.addEventListener('click', () => {
  ensureTransport(() => {
    sendMsg({
      type: 'mj_create_room',
      name: getEffectiveNickname(),
      withHonors: state.withHonors,
      allowDianpao: state.allowDianpao,
      solo: false,
    });
  });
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
    sendMsg({ type: 'mj_join_room', code, name: getEffectiveNickname() });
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

ui.btnBackMjLobby.addEventListener('click', leaveToLobby);
ui.btnFillBots.addEventListener('click', () => sendMsg({ type: 'mj_fill_bots' }));
ui.btnTakeBot.addEventListener('click', () => sendMsg({ type: 'mj_take_bot_seat' }));

ui.btnCopyCode.addEventListener('click', () => {
  if (state.roomCode) copyText(state.roomCode, `已复制房号：${state.roomCode}`);
});

function copyInvite() {
  if (!state.roomCode) return;
  copyText(`${window.location.origin}/games/mahjong/?room=${state.roomCode}`, '已复制麻将房邀请链接');
}
ui.btnCopyLink.addEventListener('click', copyInvite);
ui.btnWaitingCopy.addEventListener('click', copyInvite);

ui.btnSound.addEventListener('click', () => {
  const muted = mjAudio.toggleMute();
  ui.btnSound.classList.toggle('muted', muted);
  showToast(muted ? '已静音' : '已开启麻将音效', 'info', 1300);
});

ui.btnRules.addEventListener('click', () => ui.rulesModal.classList.remove('hidden'));
ui.btnCloseRules.addEventListener('click', () => ui.rulesModal.classList.add('hidden'));
ui.rulesModal.addEventListener('click', (e) => {
  if (e.target === ui.rulesModal) ui.rulesModal.classList.add('hidden');
});

const dismissSettle = () => {
  if (state.room) state.settlementDismissedForRound = state.room.roundNumber;
  ui.settlementModal.classList.add('hidden');
};
ui.btnCloseSettle.addEventListener('click', dismissSettle);
ui.btnViewTable.addEventListener('click', dismissSettle);
ui.btnNextRound.addEventListener('click', () => sendMsg({ type: 'mj_next_round' }));

ui.quickPhrases.querySelectorAll('[data-phrase]').forEach((chip) => {
  chip.addEventListener('click', () => sendMsg({ type: 'mj_chat', text: chip.dataset.phrase }));
});
ui.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = ui.inputChat.value.trim();
  if (!txt) return;
  sendMsg({ type: 'mj_chat', text: txt });
  ui.inputChat.value = '';
});

// Auto-check invite link on load
(async function checkInvite() {
  const params = new URLSearchParams(window.location.search);
  const code = extractRoomCode(params.get('room') || '');
  if (!code) return;
  ui.inputRoomCode.value = code;
  if (sessionStorage.getItem('yayin_mj_last_room') === code) {
    joinByCode(code, true);
    return;
  }
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    if (!res.ok) return;
    const info = await res.json();
    ui.inviteBanner.classList.remove('hidden');
    ui.inviteRoomCode.textContent = info.code;
    ui.inviteRoomMeta.textContent = `${info.humanCount || 0} 位玩家 · ${info.botCount || 0} AI 补位`;
  } catch {
    // ignore
  }
})();
