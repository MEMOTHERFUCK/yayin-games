import { matchPlay, formatHandLabel, findHints } from './ddz-engine.js';
import { createDdzCard } from './ddz-cards.js';
import { ddzAudio } from './ddz-audio.js';

const POETIC_NAMES = ['青衫客', '听风者', '松间月', '千帆客', '云山客', '竹溪友', '临水弈', '白鹭洲'];

function randomName() {
  return POETIC_NAMES[Math.floor(Math.random() * POETIC_NAMES.length)];
}

function getPlayerToken() {
  let tok = sessionStorage.getItem('yayin_ddz_token');
  if (!tok) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    tok = 'ddz_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem('yayin_ddz_token', tok);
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
  lobbyView: $('ddz-lobby-view'),
  heroCardFan: $('hero-card-fan'),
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
  tableView: $('ddz-table-view'),
  feltTable: $('felt-table'),
  bottomCards: $('bottom-cards'),
  hubHand: $('hub-hand'),
  hubAnte: $('hub-ante'),
  hubMulti: $('hub-multi'),
  oppLeft: $('opp-left'),
  oppRight: $('opp-right'),
  fxCenter: $('fx-center'),
  myPlayedZone: $('my-played-zone'),
  actionBar: $('action-bar'),
  selectionHint: $('selection-hint'),
  myHandRow: $('my-hand-row'),
  myMetaPill: $('my-meta-pill'),

  waitingOverlay: $('waiting-overlay'),
  waitingCode: $('waiting-code'),
  waitingCount: $('waiting-count'),
  btnWaitCopy: $('btn-wait-copy'),
  btnFillBots: $('btn-fill-bots'),
  btnStartNow: $('btn-start-now'),

  resultBanner: $('result-banner'),
  resultTitle: $('result-title'),
  resultBreakdown: $('result-breakdown'),
  resultScores: $('result-scores'),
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
  maxMulti: 0,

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
  selectedIds: new Set(),
  hintList: [],
  hintCursor: 0,
  lastHandKey: '',
  fxTimer: null,
  dragActive: false,
  dragTargetSelected: true,
};

ui.inputNickname.value = state.nickname;
ui.btnSound.classList.toggle('muted', ddzAudio.isMuted());

// Lobby decorative fan (王炸 + 2 + A)
function renderHeroCards() {
  ui.heroCardFan.textContent = '';
  [
    { id: 'J17', r: 17, s: 'J' },
    { id: 'J16', r: 16, s: 'J' },
    { id: 'S15', r: 15, s: 'S' },
    { id: 'H15', r: 15, s: 'H' },
  ].forEach((c, idx) => {
    const el = createDdzCard(c, { size: 'lg' });
    const rot = (idx - 1.5) * 9;
    const dy = Math.abs(idx - 1.5) * 3;
    el.style.transform = `rotate(${rot}deg) translateY(${dy}px)`;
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

function showFx(text, shake = false) {
  clearTimeout(state.fxTimer);
  ui.fxCenter.textContent = '';
  const b = document.createElement('div');
  b.className = 'fx-banner';
  b.textContent = text;
  ui.fxCenter.appendChild(b);
  if (shake) {
    ui.feltTable.classList.remove('shake');
    void ui.feltTable.offsetWidth;
    ui.feltTable.classList.add('shake');
  }
  state.fxTimer = setTimeout(() => {
    ui.fxCenter.textContent = '';
  }, 1600);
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
      sendMsg({ type: 'ddz_join_room', code: state.roomCode, name: getEffectiveNickname() });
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

function handleMessage(msg) {
  if (msg.type === 'ddz_error') {
    showToast(msg.message || '操作失败', 'error');
    if (msg.code === 'ROOM_NOT_FOUND') {
      sessionStorage.removeItem('yayin_ddz_last_room');
      leaveToLobby();
    }
    return;
  }
  if (msg.type === 'ddz_fx') {
    if (msg.fx === 'play') ddzAudio.playCard();
    else if (msg.fx === 'pass') ddzAudio.playPass();
    else if (msg.fx === 'bid') ddzAudio.playBid();
    else if (msg.fx === 'bomb') { ddzAudio.playBomb(); showFx(msg.label || '炸弹！', true); }
    else if (msg.fx === 'rocket') { ddzAudio.playRocket(); showFx('王炸！', true); }
    else if (msg.fx === 'alert') ddzAudio.playAlert();
    else if (msg.fx === 'win' && state.room) {
      const meIdx = state.room.mySeatIdx;
      const iWon = meIdx >= 0 && ((meIdx === state.room.landlordIdx) === msg.landlordWon);
      ddzAudio.playWin(iWon);
    }
    return;
  }
  if (msg.type === 'ddz_joined') {
    state.inTable = true;
    state.roomCode = msg.state.code;
    state.room = msg.state;
    state.selectedIds.clear();
    state.hintList = [];
    state.hintCursor = 0;
    sessionStorage.setItem('yayin_ddz_last_room', msg.state.code);
    updateUrlRoom(msg.state.code);
    enterTableView();
    renderRoom();
    renderChat(msg.state.chat || []);
    return;
  }
  if (msg.type === 'ddz_state') {
    const prevPhase = state.room?.phase;
    state.room = msg.state;
    if (prevPhase !== msg.state.phase && msg.state.phase === 'bidding') {
      state.selectedIds.clear();
    }
    // 清除已不在手牌中的选中 ID
    const mySeat = msg.state.mySeatIdx >= 0 ? msg.state.seats[msg.state.mySeatIdx] : null;
    if (mySeat && Array.isArray(mySeat.cards)) {
      const alive = new Set(mySeat.cards.map((c) => c.id));
      for (const id of Array.from(state.selectedIds)) {
        if (!alive.has(id)) state.selectedIds.delete(id);
      }
    } else {
      state.selectedIds.clear();
    }
    state.hintList = [];
    state.hintCursor = 0;
    renderRoom();
    if (msg.state.chat) renderChat(msg.state.chat);
    return;
  }
  if (msg.type === 'ddz_chat_message') {
    appendChat(msg.message);
    return;
  }
  if (msg.type === 'ddz_left') {
    leaveToLobby();
  }
}

// ============================================================
// Views & Rendering
// ============================================================
function enterTableView() {
  ui.lobbyView.classList.add('hidden');
  ui.tableView.classList.remove('hidden');
  ui.btnBackLobby.classList.remove('hidden');
  ui.roomHeaderInfo.classList.remove('hidden');
  setConnStatus(state.wsConnected || state.sseConnected ? 'connected' : 'reconnecting');
}

function leaveToLobby() {
  state.inTable = false;
  state.roomCode = null;
  state.room = null;
  state.selectedIds.clear();
  ui.tableView.classList.add('hidden');
  ui.lobbyView.classList.remove('hidden');
  ui.btnBackLobby.classList.add('hidden');
  ui.roomHeaderInfo.classList.add('hidden');
  ui.connIndicator.classList.add('hidden');
  updateUrlRoom(null);
}

function renderPlayedContent(container, seat, isFinished) {
  container.textContent = '';
  if (!seat) return;
  if (isFinished && Array.isArray(seat.cards) && seat.cards.length > 0) {
    seat.cards.forEach((c) => container.appendChild(createDdzCard(c, { size: 'sm' })));
    return;
  }
  if (!seat.lastPlayed) return;
  if (seat.lastPlayed.type === 'play' && Array.isArray(seat.lastPlayed.cards)) {
    seat.lastPlayed.cards.forEach((c) => container.appendChild(createDdzCard(c, { size: 'md' })));
  } else if (seat.lastPlayed.text) {
    const bub = document.createElement('div');
    bub.className = `played-bubble${seat.lastPlayed.type === 'bid' ? ' bid-bubble' : ''}`;
    bub.textContent = seat.lastPlayed.text;
    container.appendChild(bub);
  }
}

function renderOpponentColumn(el, seat, room, isFinished) {
  el.textContent = '';
  const card = document.createElement('div');
  card.className = 'opp-card';
  if (!seat) {
    const empty = document.createElement('div');
    empty.className = 'opp-name-row';
    empty.textContent = '空位';
    card.appendChild(empty);
    el.appendChild(card);
    return;
  }
  if ((room.phase === 'bidding' || room.phase === 'playing') && room.currentSeat === seat.seatIdx) {
    card.classList.add('active-turn');
  }

  const nameRow = document.createElement('div');
  nameRow.className = 'opp-name-row';
  const nm = document.createElement('span');
  nm.textContent = seat.name;
  nameRow.appendChild(nm);
  if (seat.isBot) {
    const bt = document.createElement('span');
    bt.className = 'bot-tag';
    bt.textContent = 'AI';
    nameRow.appendChild(bt);
  }
  card.appendChild(nameRow);

  if (seat.role) {
    const rb = document.createElement('span');
    rb.className = `role-badge ${seat.role === 'landlord' ? 'role-landlord' : 'role-farmer'}`;
    rb.textContent = seat.role === 'landlord' ? '地主' : '农民';
    card.appendChild(rb);
  }

  const sc = document.createElement('div');
  sc.className = 'opp-score';
  sc.textContent = `${seat.score} 分`;
  card.appendChild(sc);

  if (room.phase !== 'waiting') {
    const cnt = document.createElement('div');
    cnt.className = `card-count-pill${seat.cardCount <= 2 && room.phase === 'playing' ? ' danger' : ''}`;
    cnt.textContent = room.phase === 'finished' ? (seat.cardCount === 0 ? '已出完' : `剩 ${seat.cardCount} 张`) : `剩 ${seat.cardCount} 张`;
    card.appendChild(cnt);
  }

  const played = document.createElement('div');
  played.className = 'played-zone';
  renderPlayedContent(played, seat, isFinished);

  el.append(card, played);
}

function getSelectedCards(mySeat) {
  if (!mySeat || !Array.isArray(mySeat.cards)) return [];
  return mySeat.cards.filter((c) => state.selectedIds.has(c.id));
}

function updateSelectionHint() {
  const room = state.room;
  if (!room || room.phase !== 'playing' || !room.isMyTurn) {
    ui.selectionHint.textContent = '';
    ui.selectionHint.classList.remove('bad');
    return;
  }
  const mySeat = room.mySeatIdx >= 0 ? room.seats[room.mySeatIdx] : null;
  const sel = getSelectedCards(mySeat);
  if (sel.length === 0) {
    ui.selectionHint.textContent = '';
    ui.selectionHint.classList.remove('bad');
    return;
  }
  const prevPlay = room.lastPlay && room.lastPlay.seatIdx !== room.mySeatIdx ? room.lastPlay.analysis : null;
  const m = matchPlay(sel, prevPlay);
  if (m) {
    ui.selectionHint.classList.remove('bad');
    ui.selectionHint.textContent = `已选：${formatHandLabel(m)}`;
  } else {
    ui.selectionHint.classList.add('bad');
    ui.selectionHint.textContent = prevPlay ? '无法压制上家牌型' : '当前组合不是合法牌型';
  }
}

function syncHandSelectionClasses() {
  const nodes = ui.myHandRow.querySelectorAll('.ddz-card');
  nodes.forEach((n) => {
    n.classList.toggle('selected', state.selectedIds.has(n.dataset.cardId));
  });
  updateSelectionHint();
  updatePlayButtonState();
}

function updatePlayButtonState() {
  const playBtn = ui.actionBar.querySelector('[data-act="play"]');
  if (!playBtn || !state.room) return;
  const mySeat = state.room.mySeatIdx >= 0 ? state.room.seats[state.room.mySeatIdx] : null;
  const sel = getSelectedCards(mySeat);
  const prevPlay = state.room.lastPlay && state.room.lastPlay.seatIdx !== state.room.mySeatIdx ? state.room.lastPlay.analysis : null;
  playBtn.disabled = sel.length === 0 || !matchPlay(sel, prevPlay);
}

function renderMyHand(room, mySeat) {
  const cards = mySeat && Array.isArray(mySeat.cards) ? mySeat.cards : [];
  const key = cards.map((c) => c.id).join(',');
  if (key === state.lastHandKey && ui.myHandRow.children.length === cards.length) {
    syncHandSelectionClasses();
    return;
  }
  state.lastHandKey = key;
  ui.myHandRow.textContent = '';

  const isLandlord = mySeat?.role === 'landlord';
  cards.forEach((card, idx) => {
    const el = createDdzCard(card, {
      size: 'hand',
      selected: state.selectedIds.has(card.id),
      isLandlord: isLandlord && idx === cards.length - 1,
    });
    ui.myHandRow.appendChild(el);
  });
  updateSelectionHint();
}

function renderActionBar(room, mySeat) {
  ui.actionBar.textContent = '';
  if (!mySeat) return;

  if (room.phase === 'bidding' && room.isMyTurn) {
    const passBtn = document.createElement('button');
    passBtn.type = 'button';
    passBtn.className = 'act-btn act-pass';
    passBtn.textContent = '不叫';
    passBtn.addEventListener('click', () => sendMsg({ type: 'ddz_bid', bid: 0 }));
    ui.actionBar.appendChild(passBtn);

    [1, 2, 3].forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'act-btn act-bid';
      btn.textContent = `${b} 分`;
      btn.disabled = b <= room.highestBid;
      btn.addEventListener('click', () => sendMsg({ type: 'ddz_bid', bid: b }));
      ui.actionBar.appendChild(btn);
    });
    return;
  }

  if (room.phase === 'playing' && room.isMyTurn) {
    if (room.canPass) {
      const passBtn = document.createElement('button');
      passBtn.type = 'button';
      passBtn.className = 'act-btn act-pass';
      passBtn.textContent = '不出';
      passBtn.addEventListener('click', () => {
        state.selectedIds.clear();
        sendMsg({ type: 'ddz_pass' });
      });
      ui.actionBar.appendChild(passBtn);
    }

    const hintBtn = document.createElement('button');
    hintBtn.type = 'button';
    hintBtn.className = 'act-btn act-hint';
    hintBtn.textContent = '提示';
    hintBtn.addEventListener('click', () => {
      const prevPlay = room.lastPlay && room.lastPlay.seatIdx !== room.mySeatIdx ? room.lastPlay.analysis : null;
      if (state.hintList.length === 0) {
        state.hintList = findHints(mySeat.cards || [], prevPlay);
        state.hintCursor = 0;
      }
      if (state.hintList.length === 0) {
        showToast('没有能压过上家的牌，请点「不出」', 'info', 1800);
        return;
      }
      const pick = state.hintList[state.hintCursor % state.hintList.length];
      state.hintCursor += 1;
      state.selectedIds = new Set(pick.cards.map((c) => c.id));
      ddzAudio.playSelect();
      syncHandSelectionClasses();
    });
    ui.actionBar.appendChild(hintBtn);

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.dataset.act = 'play';
    playBtn.className = 'act-btn act-play';
    playBtn.textContent = '出牌';
    playBtn.addEventListener('click', () => {
      const sel = getSelectedCards(mySeat);
      if (sel.length === 0) return;
      sendMsg({ type: 'ddz_play', cardIds: sel.map((c) => c.id) });
    });
    ui.actionBar.appendChild(playBtn);

    if (state.selectedIds.size > 0) {
      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'act-btn act-clear';
      clr.textContent = '重选';
      clr.addEventListener('click', () => {
        state.selectedIds.clear();
        syncHandSelectionClasses();
      });
      ui.actionBar.appendChild(clr);
    }
    updatePlayButtonState();
    return;
  }

  if (room.phase === 'bidding' || room.phase === 'playing') {
    const wait = document.createElement('span');
    wait.className = 'played-bubble';
    const curName = room.seats[room.currentSeat]?.name || '对手';
    wait.textContent = room.phase === 'bidding' ? `等待「${curName}」叫分…` : `等待「${curName}」出牌…`;
    ui.actionBar.appendChild(wait);
  }
}

function renderRoom() {
  const room = state.room;
  if (!room) return;

  const capText = room.rules.maxMulti > 0 ? `封顶 ${room.rules.maxMulti}倍` : '不限封顶';
  ui.headerRoomCode.textContent = room.code;
  ui.headerRuleTag.textContent = `底分 ${room.rules.ante} · ${capText}`;
  ui.hubHand.textContent = room.handNumber > 0 ? `第 ${room.handNumber} 局` : '等待开局';
  ui.hubAnte.textContent = room.rules.ante;
  ui.hubMulti.textContent = room.multiplier;

  // 底牌
  ui.bottomCards.textContent = '';
  if (Array.isArray(room.landlordCards) && room.landlordCards.length === 3) {
    room.landlordCards.forEach((c) => ui.bottomCards.appendChild(createDdzCard(c, { size: 'sm' })));
  } else {
    for (let i = 0; i < 3; i += 1) ui.bottomCards.appendChild(createDdzCard(null, { size: 'sm', faceDown: true }));
  }

  // 相对座位（左侧 = 下家还是上家？标准斗地主逆时针：右下家 (me+1)%3，左上家 (me+2)%3）
  const baseIdx = room.mySeatIdx >= 0 ? room.mySeatIdx : 0;
  const rightIdx = (baseIdx + 1) % 3;
  const leftIdx = (baseIdx + 2) % 3;
  const isFinished = room.phase === 'finished';

  renderOpponentColumn(ui.oppLeft, room.seats[leftIdx], room, isFinished);
  renderOpponentColumn(ui.oppRight, room.seats[rightIdx], room, isFinished);

  const mySeat = room.mySeatIdx >= 0 ? room.seats[room.mySeatIdx] : room.seats[baseIdx];
  renderPlayedContent(ui.myPlayedZone, mySeat, false);
  if (room.mySeatIdx >= 0) {
    renderMyHand(room, mySeat);
    renderActionBar(room, mySeat);
    ui.myMetaPill.classList.toggle('active-turn', Boolean(room.isMyTurn));
    ui.myMetaPill.textContent = '';
    if (mySeat.role) {
      const rb = document.createElement('span');
      rb.className = `role-badge ${mySeat.role === 'landlord' ? 'role-landlord' : 'role-farmer'}`;
      rb.textContent = mySeat.role === 'landlord' ? '地主' : '农民';
      ui.myMetaPill.appendChild(rb);
    }
    const txt = document.createElement('span');
    txt.textContent = `${mySeat.name} · 欢乐分 ${mySeat.score}`;
    ui.myMetaPill.appendChild(txt);
    ui.btnTopup.classList.toggle('hidden', mySeat.score >= 200);
  } else {
    ui.myHandRow.textContent = '';
    ui.actionBar.textContent = '';
    ui.myMetaPill.textContent = '围观视角';
    ui.btnTopup.classList.add('hidden');
  }

  // Overlays
  const seatedCount = room.seats.filter(Boolean).length;
  ui.waitingOverlay.classList.toggle('hidden', room.phase !== 'waiting');
  if (room.phase === 'waiting') {
    ui.waitingCode.textContent = room.code;
    ui.waitingCount.textContent = seatedCount;
    ui.btnFillBots.classList.toggle('hidden', !room.isHost);
    ui.btnStartNow.classList.toggle('hidden', seatedCount < 3);
  }

  ui.resultBanner.classList.toggle('hidden', room.phase !== 'finished' || !room.result);
  if (room.phase === 'finished' && room.result) {
    const r = room.result;
    const iAmLandlord = room.mySeatIdx >= 0 && room.mySeatIdx === room.landlordIdx;
    const iWon = room.mySeatIdx >= 0 && (iAmLandlord === r.landlordWon);
    ui.resultTitle.textContent = room.mySeatIdx >= 0
      ? (iWon ? (r.landlordWon ? '地主大胜！' : '农民大胜！') : '本局惜败')
      : (r.landlordWon ? '地主获胜' : '农民获胜');

    const parts = [`叫 ${r.baseBid} 分`];
    if (r.bombCount > 0) parts.push(`炸弹 ×${Math.pow(2, r.bombCount)}`);
    if (r.springType === 'spring') parts.push('春天 ×2');
    if (r.springType === 'anti_spring') parts.push('反春 ×2');
    ui.resultBreakdown.textContent = `${parts.join(' · ')} = ${r.multiplier} 倍（每份 ${r.unit} 分）`;

    ui.resultScores.textContent = '';
    room.seats.forEach((s, idx) => {
      if (!s) return;
      const row = document.createElement('div');
      row.className = 'res-row';
      const d = r.deltas[idx] || 0;
      const nm = document.createElement('span');
      nm.textContent = `${s.name}（${idx === room.landlordIdx ? '地主' : '农民'}）`;
      const delta = document.createElement('span');
      delta.className = d >= 0 ? 'res-plus' : 'res-minus';
      delta.textContent = d >= 0 ? `+${d}` : String(d);
      row.append(nm, delta);
      ui.resultScores.appendChild(row);
    });

    ui.btnNextHand.classList.toggle('hidden', room.mySeatIdx < 0);
    ui.btnTopupBanner.classList.toggle('hidden', !(room.mySeatIdx >= 0 && mySeat.score < 200));
  }

  ui.spectatorBar.classList.toggle('hidden', room.mySeatIdx >= 0);
  ui.btnTakeBot.classList.toggle('hidden', !room.hasBotSeat);

  // Side summary
  ui.playersSummary.textContent = '';
  room.seats.forEach((s) => {
    if (!s) return;
    const row = document.createElement('div');
    row.className = 'sum-row';
    const nameEl = document.createElement('span');
    const roleTxt = s.role === 'landlord' ? '·地主' : s.role === 'farmer' ? '·农民' : '';
    nameEl.textContent = `${s.name}${s.isBot ? ' [AI]' : ''}${roleTxt}`;
    const sc = document.createElement('span');
    sc.className = 'sum-score';
    sc.textContent = `${s.score}`;
    row.append(nameEl, sc);
    ui.playersSummary.appendChild(row);
  });
}

function renderChat(list) {
  ui.chatMessages.textContent = '';
  list.forEach((m) => appendChat(m, false));
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

function appendChat(entry, scroll = true) {
  const row = document.createElement('div');
  row.className = `chat-msg ${entry.type === 'system' ? 'system' : 'user'}`;
  if (entry.type === 'system') row.textContent = entry.text;
  else {
    const s = document.createElement('span');
    s.className = 'chat-sender';
    s.textContent = `${entry.sender}：`;
    row.append(s, document.createTextNode(entry.text));
  }
  ui.chatMessages.appendChild(row);
  if (scroll) ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

// ============================================================
// Pointer click + drag-sweep selection on hand fan
// ============================================================
function cardIdFromEvent(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.ddz-card');
  return el && ui.myHandRow.contains(el) ? el.dataset.cardId : null;
}

ui.myHandRow.addEventListener('pointerdown', (e) => {
  const id = cardIdFromEvent(e);
  if (!id) return;
  if (e.pointerType === 'touch') e.preventDefault();
  state.dragActive = true;
  state.dragTargetSelected = !state.selectedIds.has(id);
  if (state.dragTargetSelected) state.selectedIds.add(id);
  else state.selectedIds.delete(id);
  ddzAudio.playSelect();
  syncHandSelectionClasses();
});

ui.myHandRow.addEventListener('pointermove', (e) => {
  if (!state.dragActive) return;
  if (e.pointerType === 'touch') e.preventDefault();
  const id = cardIdFromEvent(e);
  if (!id) return;
  const has = state.selectedIds.has(id);
  if (has !== state.dragTargetSelected) {
    if (state.dragTargetSelected) state.selectedIds.add(id);
    else state.selectedIds.delete(id);
    syncHandSelectionClasses();
  }
});

window.addEventListener('pointerup', () => {
  state.dragActive = false;
});
window.addEventListener('pointercancel', () => {
  state.dragActive = false;
});

// ============================================================
// UI Events
// ============================================================
document.querySelectorAll('[data-ante]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-ante]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.ante = Number(btn.dataset.ante);
  });
});

document.querySelectorAll('[data-multi]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-multi]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.maxMulti = Number(btn.dataset.multi);
  });
});

ui.btnRandomName.addEventListener('click', () => {
  const n = randomName();
  ui.inputNickname.value = n;
  state.nickname = n;
  localStorage.setItem('yayin_nickname', n);
});

ui.btnSoloStart.addEventListener('click', () => {
  ddzAudio.ensureCtx();
  const name = getEffectiveNickname();
  ensureTransport(() => {
    sendMsg({
      type: 'ddz_create_room',
      name,
      ante: state.ante,
      maxMulti: state.maxMulti,
      solo: true,
    });
  });
});

ui.btnCreateRoom.addEventListener('click', () => {
  ddzAudio.ensureCtx();
  const name = getEffectiveNickname();
  ensureTransport(() => {
    sendMsg({
      type: 'ddz_create_room',
      name,
      ante: state.ante,
      maxMulti: state.maxMulti,
      solo: false,
    });
  });
});

ui.btnJoinRoom.addEventListener('click', () => {
  const code = extractRoomCode(ui.inputRoomCode.value);
  if (code.length < 4) {
    ui.joinHint.textContent = '请输入有效的六位房号';
    ui.joinHint.classList.add('error');
    return;
  }
  ui.joinHint.textContent = '';
  ddzAudio.ensureCtx();
  const name = getEffectiveNickname();
  ensureTransport(() => {
    sendMsg({ type: 'ddz_join_room', code, name });
  });
});

ui.btnBackLobby.addEventListener('click', () => {
  sendMsg({ type: 'ddz_leave_room' });
});

ui.btnCopyCode.addEventListener('click', () => state.roomCode && copyText(state.roomCode, `已复制房号 ${state.roomCode}`));
ui.btnCopyLink.addEventListener('click', () => {
  if (!state.roomCode) return;
  copyText(`${window.location.origin}/games/doudizhu/?room=${state.roomCode}`, '已复制邀请链接');
});
ui.btnWaitCopy.addEventListener('click', () => {
  if (!state.roomCode) return;
  copyText(`${window.location.origin}/games/doudizhu/?room=${state.roomCode}`, '已复制邀请链接');
});

ui.btnFillBots.addEventListener('click', () => sendMsg({ type: 'ddz_fill_bots' }));
ui.btnStartNow.addEventListener('click', () => sendMsg({ type: 'ddz_start_hand' }));
ui.btnNextHand.addEventListener('click', () => sendMsg({ type: 'ddz_start_hand' }));
ui.btnTakeBot.addEventListener('click', () => sendMsg({ type: 'ddz_take_bot_seat' }));
ui.btnTopup.addEventListener('click', () => sendMsg({ type: 'ddz_topup' }));
ui.btnTopupBanner.addEventListener('click', () => sendMsg({ type: 'ddz_topup' }));

ui.quickPhrases.querySelectorAll('.phrase-chip').forEach((chip) => {
  chip.addEventListener('click', () => sendMsg({ type: 'ddz_chat', text: chip.dataset.phrase }));
});

ui.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const t = ui.inputChat.value.trim();
  if (!t) return;
  sendMsg({ type: 'ddz_chat', text: t });
  ui.inputChat.value = '';
});

ui.btnRules.addEventListener('click', () => ui.rulesModal.classList.remove('hidden'));
ui.btnCloseRules.addEventListener('click', () => ui.rulesModal.classList.add('hidden'));
ui.rulesModal.addEventListener('click', (e) => {
  if (e.target === ui.rulesModal) ui.rulesModal.classList.add('hidden');
});

ui.btnSound.addEventListener('click', () => {
  const muted = ddzAudio.toggleMute();
  ui.btnSound.classList.toggle('muted', muted);
});

ui.btnInviteDismiss.addEventListener('click', () => {
  ui.inviteBanner.classList.add('hidden');
  updateUrlRoom(null);
});

// Check URL invite ?room=XXXXXX
(async function initInvite() {
  const params = new URLSearchParams(window.location.search);
  const code = extractRoomCode(params.get('room') || '');
  if (code.length < 4) return;
  ui.inputRoomCode.value = code;
  ui.inviteRoomCode.textContent = code;
  ui.inviteBanner.classList.remove('hidden');
  try {
    const r = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    if (r.ok) {
      const info = await r.json();
      if (info.gameType === 'doudizhu') {
        ui.inviteRoomMeta.textContent = ` · ${info.seatedCount}/3 人`;
      } else {
        ui.inviteRoomMeta.textContent = ' · 房号属于其他游戏';
      }
    }
  } catch { /* ignore */ }
})();
