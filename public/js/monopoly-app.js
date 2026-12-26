/**
 * 雅弈 · 大富翁 前端主程序
 * 支持 2–8 人联机、AI 补位、经典地产版 & 欢乐道具版、步进跳格动画、3D 骰子与移动端适配。
 */

import {
  BOARD_TILES,
  COLOR_GROUPS,
  ITEM_CARDS,
  JAIL_BAIL,
  MAX_LEVEL,
  MODES,
  canBuildOnTile,
  computeRent,
  getTileGridPos,
} from './monopoly-engine.js';
import { monoAudio } from './monopoly-audio.js';

const RANDOM_NAMES = [
  '沈万三', '陶朱公', '锦绣大亨', '翡翠掌柜', '松风客', '云端首富', '金算盘', '青瓷老板',
  '海派名流', '长安财主', '江南商圣', '星河大亨',
];

const PIP_MAP = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

// DOM references
const $ = (id) => document.getElementById(id);

const els = {
  lobbyView: $('lobby-view'),
  tableView: $('table-view'),
  headerRoomBar: $('header-room-bar'),
  headerRoomCode: $('header-room-code'),
  headerModeTag: $('header-mode-tag'),
  headerRoundTag: $('header-round-tag'),
  btnCopyRoom: $('btn-copy-room'),
  btnRules: $('btn-rules'),
  btnSound: $('btn-sound'),
  btnLeave: $('btn-leave'),

  inviteBanner: $('invite-banner'),
  inviteCodeText: $('invite-code-text'),
  btnClearInvite: $('btn-clear-invite'),
  inputNickname: $('input-nickname'),
  btnRandName: $('btn-rand-name'),
  modeSeg: $('mode-seg'),
  modeDesc: $('mode-desc'),
  selectPlayers: $('select-players'),
  cashSeg: $('cash-seg'),
  roundsSeg: $('rounds-seg'),
  btnQuickSolo: $('btn-quick-solo'),
  btnCreateRoom: $('btn-create-room'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  lobbyHint: $('lobby-hint'),

  monoBoard: $('mono-board'),
  tokensLayer: $('tokens-layer'),
  fxLayer: $('fx-layer'),
  mobilePlayersStrip: $('mobile-players-strip'),
  centerModePill: $('center-mode-pill'),
  centerRoundPill: $('center-round-pill'),
  centerJackpotPill: $('center-jackpot-pill'),
  turnBanner: $('turn-banner'),
  die1: $('die-1'),
  die2: $('die-2'),
  pendingBox: $('pending-box'),
  actionControls: $('action-controls'),
  centerTicker: $('center-ticker'),
  eventCardToast: $('event-card-toast'),
  ecDeck: $('ec-deck'),
  ecTitle: $('ec-title'),
  ecText: $('ec-text'),

  waitingOverlay: $('waiting-overlay'),
  ovRoomInfo: $('ov-room-info'),
  ovSeatsList: $('ov-seats-list'),
  btnOvCopy: $('btn-ov-copy'),
  btnOvFill: $('btn-ov-fill'),
  btnOvStart: $('btn-ov-start'),

  gameoverOverlay: $('gameover-overlay'),
  goTitle: $('go-title'),
  goRankings: $('go-rankings'),
  btnRematch: $('btn-rematch'),
  btnGoLeave: $('btn-go-leave'),

  cardsDock: $('cards-dock'),
  cardsCountLabel: $('cards-count-label'),
  myCardsList: $('my-cards-list'),
  playersList: $('players-list'),
  myAssetsList: $('my-assets-list'),
  logFeed: $('log-feed'),
  chatMessages: $('chat-messages'),
  chatForm: $('chat-form'),
  chatInput: $('chat-input'),

  tileModal: $('tile-modal'),
  tileModalHead: $('tile-modal-head'),
  tileModalTitle: $('tile-modal-title'),
  tileModalBody: $('tile-modal-body'),
  btnCloseTile: $('btn-close-tile'),

  cardModal: $('card-modal'),
  cardModalTitle: $('card-modal-title'),
  cardModalBody: $('card-modal-body'),
  btnCloseCard: $('btn-close-card'),

  rulesModal: $('rules-modal'),
  btnCloseRules: $('btn-close-rules'),
  toastContainer: $('toast-container'),
};

// App State
const state = {
  token: localStorage.getItem('yayin_mono_token') || `mn_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`,
  ws: null,
  wsConnected: false,
  useSse: false,
  sse: null,
  pendingAction: null,
  room: null,
  mode: 'fun',
  startCash: 15000,
  maxRounds: 40,
  inviteCode: null,
  visualPos: {}, // seat -> animated tile index
  animatingSeat: null,
  eventToastTimer: null,
  inspectedTile: null,
};

localStorage.setItem('yayin_mono_token', state.token);

function showToast(text, kind = '') {
  const div = document.createElement('div');
  div.className = `toast ${kind}`;
  div.textContent = text;
  els.toastContainer.appendChild(div);
  setTimeout(() => {
    div.style.opacity = '0';
    setTimeout(() => div.remove(), 220);
  }, 2400);
}

function getNickname() {
  const raw = (els.inputNickname.value || '').trim();
  const name = raw || '大亨';
  localStorage.setItem('yayin_nickname', name);
  return name;
}

function pickRandomName() {
  return RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
}

function renderDie(el, val, { hidden = false, remote = false } = {}) {
  if (!el) return;
  el.classList.toggle('hidden', hidden);
  el.classList.toggle('remote-die', remote);
  el.innerHTML = '';
  const pips = PIP_MAP[val] || PIP_MAP[1];
  for (let i = 0; i < 9; i += 1) {
    const cell = document.createElement('span');
    if (pips.includes(i)) {
      cell.className = `pip${val === 1 || val === 4 ? ' red' : ''}`;
    }
    el.appendChild(cell);
  }
}

function tileCenterPercent(tileIndex) {
  const { row, col } = getTileGridPos(tileIndex);
  return {
    x: ((col + 0.5) / 8) * 100,
    y: ((row + 0.5) / 8) * 100,
  };
}

// ================= NETWORK (WS + SSE FALLBACK) =================
function connectTransport() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${proto}//${location.host}/ws`;
  let settled = false;

  try {
    const ws = new WebSocket(wsUrl);
    state.ws = ws;

    const fallbackTimer = setTimeout(() => {
      if (!settled) {
        ws.close();
        enableSseFallback();
      }
    }, 3500);

    ws.addEventListener('open', () => {
      settled = true;
      clearTimeout(fallbackTimer);
      state.wsConnected = true;
      state.useSse = false;
      if (state.pendingAction) {
        const act = state.pendingAction;
        state.pendingAction = null;
        sendMsg(act);
      } else if (state.room?.code) {
        sendMsg({ type: 'mono_join_room', roomCode: state.room.code, name: getNickname() });
      }
    });

    ws.addEventListener('message', (ev) => {
      try {
        handleServerPayload(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });

    ws.addEventListener('close', () => {
      state.wsConnected = false;
      if (settled && !state.useSse) {
        setTimeout(() => connectTransport(), 2000);
      }
    });

    ws.addEventListener('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(fallbackTimer);
        enableSseFallback();
      }
    });
  } catch {
    enableSseFallback();
  }
}

function enableSseFallback() {
  if (state.useSse) return;
  state.useSse = true;
  if (state.sse) state.sse.close();
  const sse = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
  state.sse = sse;
  sse.onmessage = (ev) => {
    try {
      handleServerPayload(JSON.parse(ev.data));
    } catch {
      // ignore
    }
  };
  if (state.pendingAction) {
    const act = state.pendingAction;
    state.pendingAction = null;
    sendMsg(act);
  }
}

async function sendMsg(payload) {
  const full = { ...payload, playerToken: state.token };
  if (state.wsConnected && state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(full));
    return;
  }
  if (state.useSse) {
    try {
      const res = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(full),
      });
      const data = await res.json();
      if (Array.isArray(data.events)) {
        data.events.forEach(handleServerPayload);
      }
    } catch {
      showToast('网络连接异常，请稍候重试', 'error');
    }
    return;
  }
  state.pendingAction = full;
}

// ================= SERVER PAYLOAD HANDLER =================
function handleServerPayload(msg) {
  if (!msg || typeof msg.type !== 'string') return;
  if (msg.type === 'error') {
    showToast(msg.message || '操作失败', 'error');
    if (els.lobbyHint && !state.room) {
      els.lobbyHint.textContent = msg.message || '';
      els.lobbyHint.classList.add('error');
    }
    return;
  }
  if (msg.type === 'mono_left') {
    state.room = null;
    state.visualPos = {};
    showLobby();
    return;
  }
  if (msg.type === 'mono_chat_message' && state.room) {
    state.room.chat = [...(state.room.chat || []), msg.message].slice(-40);
    renderChat(state.room.chat);
    return;
  }
  if (msg.type === 'mono_state') {
    const prevRoom = state.room;
    state.room = msg.state;
    showTable();

    // Sync URL query silently
    if (state.room.code) {
      const url = new URL(location.href);
      if (url.searchParams.get('room') !== state.room.code) {
        url.searchParams.set('room', state.room.code);
        history.replaceState(null, '', url.toString());
      }
    }

    // Initialize visual positions
    for (const s of state.room.seats) {
      if (s && state.visualPos[s.seat] === undefined) {
        state.visualPos[s.seat] = s.pos;
      }
    }

    const fx = msg.fx;
    renderAll();

    if (fx) {
      playFx(fx, prevRoom);
    } else {
      for (const s of state.room.seats) {
        if (s) state.visualPos[s.seat] = s.pos;
      }
      renderTokens();
    }

    // Refresh open tile modal if any
    if (state.inspectedTile !== null && !els.tileModal.classList.contains('hidden')) {
      openTileModal(state.inspectedTile);
    }
  }
}

function playFx(fx) {
  if (fx.dice) {
    monoAudio.playDice();
    els.die1.classList.add('rolling');
    els.die2.classList.add('rolling');
    setTimeout(() => {
      els.die1.classList.remove('rolling');
      els.die2.classList.remove('rolling');
      renderDie(els.die1, fx.dice.d1, { remote: fx.dice.isRemote });
      renderDie(els.die2, fx.dice.d2 || 1, { hidden: fx.dice.isRemote });
    }, 340);
  }

  if (Array.isArray(fx.movePath) && fx.movePath.length > 1 && fx.seat !== undefined) {
    animateTokenPath(fx.seat, fx.movePath);
  } else if (state.room) {
    for (const s of state.room.seats) {
      if (s) state.visualPos[s.seat] = s.pos;
    }
    renderTokens();
  }

  if (Array.isArray(fx.cashDeltas) && fx.cashDeltas.length > 0) {
    fx.cashDeltas.forEach((d, idx) => {
      if (!d.delta) return;
      setTimeout(() => {
        spawnCashFloat(d.seat, d.delta);
        if (d.seat === state.room?.mySeat) {
          if (d.delta > 0) monoAudio.playCashGain();
          else monoAudio.playCashLoss();
        }
      }, idx * 180 + (fx.movePath ? Math.min(900, fx.movePath.length * 110) : 80));
    });
  }

  if (fx.kind === 'upgrade' || fx.kind === 'buy') monoAudio.playBuild();
  if (fx.kind === 'card_used') monoAudio.playCard();
  if (fx.jailed) monoAudio.playJail();
  if (fx.kind === 'game_over') monoAudio.playWin();

  if (fx.card) {
    showEventCardPopup(fx.card);
  }
}

function animateTokenPath(seat, path) {
  state.animatingSeat = seat;
  let step = 0;
  state.visualPos[seat] = path[0];
  renderTokens();

  const nextStep = () => {
    step += 1;
    if (step >= path.length) {
      state.animatingSeat = null;
      if (state.room?.seats[seat]) {
        state.visualPos[seat] = state.room.seats[seat].pos;
      }
      renderTokens();
      return;
    }
    state.visualPos[seat] = path[step];
    monoAudio.playStep(step);
    renderTokens(seat);
    setTimeout(nextStep, 125);
  };
  setTimeout(nextStep, 220);
}

function spawnCashFloat(seat, delta) {
  if (!state.room) return;
  const p = state.room.seats[seat];
  if (!p) return;
  const pos = state.visualPos[seat] ?? p.pos;
  const { x, y } = tileCenterPercent(pos);
  const el = document.createElement('div');
  el.className = `fx-float ${delta >= 0 ? 'plus' : 'minus'}`;
  el.textContent = `${delta >= 0 ? '+' : '-'}¥${Math.abs(delta)}`;
  el.style.left = `${x}%`;
  el.style.top = `${y}%`;
  els.fxLayer.appendChild(el);
  setTimeout(() => el.remove(), 1400);
}

function showEventCardPopup(card) {
  clearTimeout(state.eventToastTimer);
  els.ecDeck.textContent = card.deck || '事件卡';
  els.ecTitle.textContent = card.title || '';
  els.ecText.textContent = `${card.playerName ? `${card.playerName}：` : ''}${card.text || ''}`;
  els.eventCardToast.classList.remove('hidden');
  state.eventToastTimer = setTimeout(() => {
    els.eventCardToast.classList.add('hidden');
  }, 3000);
}

// ================= VIEW SWITCHING =================
function showLobby() {
  document.body.classList.remove('in-table');
  els.lobbyView.classList.remove('hidden');
  els.tableView.classList.add('hidden');
  els.headerRoomBar.classList.add('hidden');
  els.btnLeave.classList.add('hidden');
}

function showTable() {
  document.body.classList.add('in-table');
  els.lobbyView.classList.add('hidden');
  els.tableView.classList.remove('hidden');
  els.headerRoomBar.classList.remove('hidden');
  els.btnLeave.classList.remove('hidden');
}

// ================= BOARD & UI RENDERING =================
const tileElements = new Map();

function initBoardTiles() {
  for (const tile of BOARD_TILES) {
    const { row, col, side } = getTileGridPos(tile.index);
    const el = document.createElement('div');
    el.className = `board-tile${side === 'corner' ? ' corner-tile' : ''}`;
    el.style.gridRow = String(row + 1);
    el.style.gridColumn = String(col + 1);
    el.dataset.tile = String(tile.index);
    el.addEventListener('click', () => openTileModal(tile.index));
    els.monoBoard.appendChild(el);
    tileElements.set(tile.index, el);
  }
}

function renderBoardTiles() {
  const room = state.room;
  if (!room) return;
  const curPlayer = room.seats[room.currentSeat];
  const curPos = curPlayer && room.phase === 'playing' ? curPlayer.pos : -1;

  for (const tile of BOARD_TILES) {
    const el = tileElements.get(tile.index);
    const st = room.tileStates[tile.index] || {};
    const owner = st.owner !== null && st.owner !== undefined ? room.seats[st.owner] : null;

    el.classList.toggle('active-land', tile.index === curPos);
    el.classList.toggle('is-mortgaged', Boolean(st.mortgaged));

    let html = '';
    if (tile.type === 'property') {
      const grp = COLOR_GROUPS[tile.group];
      const level = st.level || 0;
      const bld = level >= MAX_LEVEL ? '🏨' : level > 0 ? '🏠'.repeat(level) : '';
      html += `<div class="tile-color-bar" style="background:${grp.color}">${bld}</div>`;
      html += `<div class="tile-name">${tile.name}</div>`;
      const rentNow = owner && !st.mortgaged ? computeRent(tile.index, room.tileStates, room.mode) : tile.price;
      html += `<div class="tile-price">${owner ? `租¥${rentNow}` : `¥${tile.price}`}</div>`;
    } else if (tile.type === 'station') {
      html += `<div class="tile-icon">${tile.icon}</div>`;
      html += `<div class="tile-name">${tile.name}</div>`;
      const rentNow = owner && !st.mortgaged ? computeRent(tile.index, room.tileStates, room.mode) : tile.price;
      html += `<div class="tile-price">${owner ? `租¥${rentNow}` : `¥${tile.price}`}</div>`;
    } else {
      html += `<div class="tile-icon">${tile.icon || '⭐'}</div>`;
      html += `<div class="tile-name">${tile.name}</div>`;
    }

    if (owner) {
      html += `<div class="tile-owner-stripe" style="background:${owner.color}"></div>`;
    }
    if (st.mortgaged) {
      html += `<span class="tile-mortgage-tag">抵押</span>`;
    }
    if (st.roadblock) {
      html += `<span class="tile-roadblock" title="路障">🚧</span>`;
    }

    el.innerHTML = html;
  }
}

function renderTokens(hoppingSeat = null) {
  const room = state.room;
  if (!room) return;
  els.tokensLayer.innerHTML = '';

  const byTile = new Map();
  for (const s of room.seats) {
    if (!s || s.bankrupt) continue;
    const pos = state.visualPos[s.seat] ?? s.pos;
    if (!byTile.has(pos)) byTile.set(pos, []);
    byTile.get(pos).push(s);
  }

  for (const [pos, list] of byTile.entries()) {
    const base = tileCenterPercent(pos);
    list.forEach((s, i) => {
      const count = list.length;
      let ox = 0;
      let oy = 0;
      if (count > 1) {
        const angle = (i / count) * Math.PI * 2;
        const radius = count <= 4 ? 2.1 : 2.6;
        ox = Math.cos(angle) * radius;
        oy = Math.sin(angle) * radius;
      }
      const tok = document.createElement('div');
      tok.className = `board-token${s.seat === room.currentSeat && room.phase === 'playing' ? ' is-current' : ''}${s.seat === hoppingSeat ? ' is-hopping' : ''}`;
      tok.style.left = `${base.x + ox}%`;
      tok.style.top = `${base.y + oy}%`;
      tok.style.background = s.color;
      tok.textContent = s.emoji;
      tok.title = s.name;
      els.tokensLayer.appendChild(tok);
    });
  }
}

function renderAll() {
  const room = state.room;
  if (!room) return;

  const modeLabel = MODES[room.mode]?.name || '大富翁';
  const roundLabel = room.maxRounds > 0 ? `第 ${room.round} / ${room.maxRounds} 轮` : `第 ${room.round} 轮`;

  els.headerRoomCode.textContent = room.code;
  els.headerModeTag.textContent = modeLabel;
  els.headerRoundTag.textContent = roundLabel;
  els.centerModePill.textContent = modeLabel;
  els.centerRoundPill.textContent = roundLabel;

  if (room.mode === 'fun') {
    els.centerJackpotPill.classList.remove('hidden');
    els.centerJackpotPill.textContent = `🏖️ 奖池 ¥${room.jackpot || 0}`;
  } else {
    els.centerJackpotPill.classList.add('hidden');
  }

  if (room.lastDice) {
    renderDie(els.die1, room.lastDice.d1, { remote: room.lastDice.isRemote });
    renderDie(els.die2, room.lastDice.d2 || 1, { hidden: room.lastDice.isRemote });
  } else {
    renderDie(els.die1, 6);
    renderDie(els.die2, 6);
  }

  renderBoardTiles();
  renderCenterControls();
  renderOverlays();
  renderPlayers();
  renderMyCards();
  renderMyAssets();
  renderLogs();
  renderChat(room.chat || []);
}

function renderCenterControls() {
  const room = state.room;
  const cur = room.seats[room.currentSeat];
  const isMyTurn = room.phase === 'playing' && room.mySeat !== -1 && room.currentSeat === room.mySeat;
  const me = room.mySeat >= 0 ? room.seats[room.mySeat] : null;

  if (room.phase === 'playing' && cur) {
    els.turnBanner.textContent = `${cur.emoji} ${cur.name}${isMyTurn ? '（你的回合）' : ' 行动中…'}`;
  } else if (room.phase === 'waiting') {
    els.turnBanner.textContent = '等待开局';
  } else {
    els.turnBanner.textContent = '本局已结束';
  }

  const lastLog = room.logs?.[room.logs.length - 1];
  if (lastLog) els.centerTicker.textContent = lastLog.text;

  // Pending decision / debt box
  els.pendingBox.classList.add('hidden');
  els.actionControls.innerHTML = '';

  if (room.phase !== 'playing') return;

  if (!isMyTurn) {
    const info = document.createElement('span');
    info.style.fontSize = '12px';
    info.style.opacity = '0.8';
    info.textContent = cur?.isBot ? 'AI 正在思考决策…' : '等待当前玩家操作…';
    els.actionControls.appendChild(info);
    return;
  }

  if (room.turnStep === 'debt') {
    els.pendingBox.classList.remove('hidden');
    els.pendingBox.innerHTML = `现金不足（当前 <strong>¥${me.cash}</strong>）！请在「我的地产」拆房或抵押筹资，或宣布破产。`;
    const btnAssets = makeBtn('去变现筹资', 'btn-gold', () => switchSideTab('assets'));
    const btnBankrupt = makeBtn('宣布破产', 'btn-primary', () => sendMsg({ type: 'mono_declare_bankrupt' }));
    els.actionControls.append(btnAssets, btnBankrupt);
    return;
  }

  if (room.turnStep === 'roll') {
    if (me?.inJail) {
      els.pendingBox.classList.remove('hidden');
      els.pendingBox.innerHTML = `你在拘留所中（第 ${me.jailTurns + 1}/3 回合），可交 <strong>¥${JAIL_BAIL}</strong> 保释或掷豹子出狱。`;
      if (me.cash >= JAIL_BAIL) {
        els.actionControls.appendChild(makeBtn(`交 ¥${JAIL_BAIL} 保释`, 'btn-gold', () => sendMsg({ type: 'mono_pay_bail' })));
      }
    }
    const label = me?.primedDice ? `🎯 掷遥控骰（${me.primedDice}点）` : '🎲 掷骰子';
    els.actionControls.appendChild(makeBtn(label, 'btn-primary', () => sendMsg({ type: 'mono_roll_dice' })));
    return;
  }

  if (room.turnStep === 'decision' && room.pendingTile) {
    const tile = BOARD_TILES[room.pendingTile.tileIndex];
    els.pendingBox.classList.remove('hidden');
    if (room.pendingTile.action === 'buy') {
      els.pendingBox.innerHTML = `是否花费 <strong>¥${room.pendingTile.price}</strong> 购买「${tile.name}」？`;
      els.actionControls.append(
        makeBtn(`买下 ¥${room.pendingTile.price}`, 'btn-gold', () => sendMsg({ type: 'mono_buy_property' })),
        makeBtn('放弃', 'btn-subtle', () => sendMsg({ type: 'mono_skip_buy' }))
      );
    } else if (room.pendingTile.action === 'upgrade') {
      els.pendingBox.innerHTML = `是否花费 <strong>¥${room.pendingTile.price}</strong> 升级「${tile.name}」？`;
      els.actionControls.append(
        makeBtn(`升级 ¥${room.pendingTile.price}`, 'btn-gold', () => sendMsg({ type: 'mono_upgrade_property', tileIndex: tile.index })),
        makeBtn('暂不升级', 'btn-subtle', () => sendMsg({ type: 'mono_skip_buy' }))
      );
    }
    return;
  }

  if (room.turnStep === 'end') {
    els.actionControls.append(
      makeBtn('结束回合 →', 'btn-gold', () => sendMsg({ type: 'mono_end_turn' }))
    );
  }
}

function makeBtn(text, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn ${cls}`;
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function renderOverlays() {
  const room = state.room;
  if (room.phase === 'waiting') {
    els.waitingOverlay.classList.remove('hidden');
    els.gameoverOverlay.classList.add('hidden');
    const seated = room.seats.filter(Boolean);
    els.ovRoomInfo.textContent = `房号：${room.code} · ${MODES[room.mode]?.name || ''} · ${seated.length}/${room.maxPlayers} 人`;
    els.ovSeatsList.innerHTML = seated
      .map((s) => `<span class="ov-seat-chip">${s.emoji} ${escapeHtml(s.name)}${s.isBot ? ' 🤖' : ''}</span>`)
      .join('');
    els.btnOvFill.classList.toggle('hidden', !room.isHost || seated.length >= room.maxPlayers);
    els.btnOvStart.classList.toggle('hidden', !room.isHost);
  } else if (room.phase === 'finished') {
    els.waitingOverlay.classList.add('hidden');
    els.gameoverOverlay.classList.remove('hidden');
    const winner = room.seats[room.winnerSeat];
    els.goTitle.textContent = winner ? `${winner.emoji} ${winner.name} 夺冠！` : '本局结束';
    els.goRankings.innerHTML = (room.rankings || [])
      .map((r, i) => `
        <div class="go-rank-row${i === 0 ? ' is-winner' : ''}">
          <span>#${i + 1} ${r.emoji} ${escapeHtml(r.name)}</span>
          <span class="go-rank-worth">${r.bankrupt ? '破产' : `总资产 ¥${r.netWorth}`}</span>
        </div>`)
      .join('');
    els.btnRematch.classList.toggle('hidden', !room.isHost);
  } else {
    els.waitingOverlay.classList.add('hidden');
    els.gameoverOverlay.classList.add('hidden');
  }
}

function renderPlayers() {
  const room = state.room;
  const seated = room.seats.filter(Boolean);

  els.playersList.innerHTML = seated
    .map((s) => {
      const propCnt = BOARD_TILES.filter((t) => room.tileStates[t.index]?.owner === s.seat).length;
      const tags = [];
      if (s.seat === room.mySeat) tags.push('<span class="mini-tag">我</span>');
      if (s.isBot) tags.push('<span class="mini-tag">AI</span>');
      if (s.inJail) tags.push('<span class="mini-tag warn">⛓️狱中</span>');
      if (s.sleepTurns > 0) tags.push('<span class="mini-tag warn">💤冬眠</span>');
      if (s.fortuneTurns > 0) tags.push(`<span class="mini-tag">🧧财神${s.fortuneTurns}</span>`);
      if (s.rentFreeCount > 0) tags.push(`<span class="mini-tag">🛡️免租×${s.rentFreeCount}</span>`);
      if (s.bankrupt) tags.push('<span class="mini-tag warn">已破产</span>');

      return `
        <div class="player-row${s.seat === room.currentSeat && room.phase === 'playing' ? ' active-turn' : ''}${s.bankrupt ? ' bankrupt' : ''}">
          <div class="pr-token" style="background:${s.color}">${s.emoji}</div>
          <div class="pr-info">
            <div class="pr-name">${escapeHtml(s.name)} ${tags.join('')}</div>
            <div class="pr-sub">地产 ${propCnt} 处${room.mode === 'fun' ? ` · 道具 ${s.cardCount} 张` : ''}</div>
          </div>
          <div class="pr-money">
            <div class="pr-cash${s.cash < 0 ? ' negative' : ''}">¥${s.cash}</div>
            <div class="pr-worth">净 ¥${s.netWorth}</div>
          </div>
        </div>`;
    })
    .join('');

  els.mobilePlayersStrip.innerHTML = seated
    .map(
      (s) => `
      <div class="mobile-chip${s.seat === room.currentSeat && room.phase === 'playing' ? ' active-turn' : ''}${s.bankrupt ? ' bankrupt' : ''}">
        <span>${s.emoji}</span>
        <strong>${escapeHtml(s.name)}</strong>
        <span style="color:${s.cash < 0 ? '#b83b2a' : '#1e6248'};font-family:ui-monospace,monospace">¥${s.cash}</span>
      </div>`
    )
    .join('');
}

function renderMyCards() {
  const room = state.room;
  const me = room.mySeat >= 0 ? room.seats[room.mySeat] : null;
  if (room.mode !== 'fun' || !me || me.bankrupt || room.phase !== 'playing') {
    els.cardsDock.classList.add('hidden');
    return;
  }
  els.cardsDock.classList.remove('hidden');
  const cards = me.cards || [];
  els.cardsCountLabel.textContent = `(${cards.length}/5)`;
  const canUse = room.currentSeat === room.mySeat && room.turnStep !== 'debt';

  if (cards.length === 0) {
    els.myCardsList.innerHTML = '<div class="field-hint">暂无道具卡（经过起点、踩机会/命运或休假区可获得）</div>';
    return;
  }

  els.myCardsList.innerHTML = '';
  cards.forEach((cid, idx) => {
    const def = ITEM_CARDS[cid];
    if (!def) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'item-card-btn';
    btn.disabled = !canUse || (cid === 'remote_dice' && room.turnStep !== 'roll');
    btn.innerHTML = `
      <div class="ic-head"><span>${def.icon}</span><span>${def.name}</span></div>
      <div class="ic-desc">${def.desc}</div>
    `;
    btn.addEventListener('click', () => handleCardClick(idx, def));
    els.myCardsList.appendChild(btn);
  });
}

function handleCardClick(cardIndex, def) {
  if (def.targetType === 'self') {
    sendMsg({ type: 'mono_use_card', cardIndex });
    return;
  }
  openCardTargetModal(cardIndex, def);
}

function openCardTargetModal(cardIndex, def) {
  const room = state.room;
  els.cardModalTitle.textContent = `${def.icon} 使用【${def.name}】`;
  els.cardModalBody.innerHTML = `<p style="margin:0 0 8px;font-size:13px;color:var(--ink-secondary)">${def.desc}</p>`;

  if (def.targetType === 'dice') {
    const grid = document.createElement('div');
    grid.className = 'picker-grid';
    for (let v = 1; v <= 6; v += 1) {
      const b = makeBtn(`🎲 ${v} 点`, 'btn-gold', () => {
        sendMsg({ type: 'mono_use_card', cardIndex, diceValue: v });
        els.cardModal.classList.add('hidden');
      });
      grid.appendChild(b);
    }
    els.cardModalBody.appendChild(grid);
  } else if (def.targetType === 'player') {
    const list = document.createElement('div');
    list.className = 'picker-list';
    const rivals = room.seats.filter((s) => s && !s.bankrupt && s.seat !== room.mySeat);
    rivals.forEach((r) => {
      list.appendChild(
        makeBtn(`${r.emoji} ${r.name}（现金 ¥${r.cash}）`, 'btn-subtle', () => {
          sendMsg({ type: 'mono_use_card', cardIndex, targetSeat: r.seat });
          els.cardModal.classList.add('hidden');
        })
      );
    });
    els.cardModalBody.appendChild(list);
  } else if (def.targetType === 'own_property') {
    const list = document.createElement('div');
    list.className = 'picker-list';
    const own = BOARD_TILES.filter((t) => {
      const st = room.tileStates[t.index];
      return t.type === 'property' && st?.owner === room.mySeat && !st.mortgaged && (st.level || 0) < MAX_LEVEL;
    });
    if (own.length === 0) {
      list.innerHTML = '<p class="field-hint">你目前没有可免费升级的地产。</p>';
    } else {
      own.forEach((t) => {
        const lvl = room.tileStates[t.index].level || 0;
        list.appendChild(
          makeBtn(`${t.name}（当前 ${lvl} 级 → ${lvl + 1} 级）`, 'btn-gold', () => {
            sendMsg({ type: 'mono_use_card', cardIndex, targetTile: t.index });
            els.cardModal.classList.add('hidden');
          })
        );
      });
    }
    els.cardModalBody.appendChild(list);
  } else if (def.targetType === 'enemy_property') {
    const list = document.createElement('div');
    list.className = 'picker-list';
    const targets = BOARD_TILES.filter((t) => {
      const st = room.tileStates[t.index];
      return t.type === 'property' && st?.owner !== null && st.owner !== room.mySeat && (st.level || 0) < MAX_LEVEL;
    });
    if (targets.length === 0) {
      list.innerHTML = '<p class="field-hint">暂无可强购的他人普通地产。</p>';
    } else {
      targets.forEach((t) => {
        const owner = room.seats[room.tileStates[t.index].owner];
        const cost = Math.round(t.price * 1.3);
        list.appendChild(
          makeBtn(`${t.name}（${owner?.name || ''} · 强购 ¥${cost}）`, 'btn-primary', () => {
            sendMsg({ type: 'mono_use_card', cardIndex, targetTile: t.index });
            els.cardModal.classList.add('hidden');
          })
        );
      });
    }
    els.cardModalBody.appendChild(list);
  } else if (def.targetType === 'tile') {
    const list = document.createElement('div');
    list.className = 'picker-list';
    BOARD_TILES.filter((t) => !room.tileStates[t.index]?.roadblock && t.index !== 0).forEach((t) => {
      const owner = room.tileStates[t.index]?.owner !== null ? room.seats[room.tileStates[t.index].owner]?.name : '';
      list.appendChild(
        makeBtn(`#${t.index} ${t.name}${owner ? `（${owner}）` : ''}`, 'btn-subtle', () => {
          sendMsg({ type: 'mono_use_card', cardIndex, targetTile: t.index });
          els.cardModal.classList.add('hidden');
        })
      );
    });
    els.cardModalBody.appendChild(list);
  }

  els.cardModal.classList.remove('hidden');
}

function renderMyAssets() {
  const room = state.room;
  if (room.mySeat < 0) {
    els.myAssetsList.innerHTML = '<div class="field-hint">观战模式无名下地产</div>';
    return;
  }
  const isMyTurn = room.phase === 'playing' && room.currentSeat === room.mySeat;
  const owned = BOARD_TILES.filter((t) => room.tileStates[t.index]?.owner === room.mySeat);

  if (owned.length === 0) {
    els.myAssetsList.innerHTML = '<div class="field-hint">尚未拥有任何地产，快去买地置业吧！</div>';
    return;
  }

  els.myAssetsList.innerHTML = '';
  owned.forEach((t) => {
    const st = room.tileStates[t.index];
    const grp = t.group ? COLOR_GROUPS[t.group] : null;
    const rent = st.mortgaged ? 0 : computeRent(t.index, room.tileStates, room.mode);
    const card = document.createElement('div');
    card.className = 'asset-card';
    card.innerHTML = `
      <div class="asset-head">
        <span>${grp ? `<span class="asset-dot" style="background:${grp.color}"></span>` : `${t.icon} `}${t.name}</span>
        <span>${st.mortgaged ? '已抵押' : t.type === 'property' ? (st.level >= MAX_LEVEL ? '🏨 金酒店' : `Lv.${st.level || 0}`) : '车站'}</span>
      </div>
      <div class="asset-meta">过路费 ¥${rent} · 原价 ¥${t.price}</div>
    `;

    if (isMyTurn) {
      const acts = document.createElement('div');
      acts.className = 'asset-actions';
      if (t.type === 'property' && !st.mortgaged && room.turnStep !== 'debt') {
        const chk = canBuildOnTile(t.index, room.tileStates, room.mySeat, room.mode);
        if (chk.ok) {
          acts.appendChild(makeBtn(`建房 ¥${chk.cost}`, 'btn-gold btn-sm', () => sendMsg({ type: 'mono_upgrade_property', tileIndex: t.index })));
        }
      }
      if (t.type === 'property' && (st.level || 0) > 0) {
        acts.appendChild(makeBtn(`拆房 +¥${Math.round(t.buildCost * 0.5)}`, 'btn-subtle btn-sm', () => sendMsg({ type: 'mono_sell_house', tileIndex: t.index })));
      }
      if (!st.mortgaged && (st.level || 0) === 0) {
        acts.appendChild(makeBtn(`抵押 +¥${Math.round(t.price * 0.5)}`, 'btn-subtle btn-sm', () => sendMsg({ type: 'mono_mortgage', tileIndex: t.index })));
      }
      if (st.mortgaged && room.turnStep !== 'debt') {
        acts.appendChild(makeBtn(`赎回 ¥${Math.round(t.price * 0.55)}`, 'btn-jade btn-sm', () => sendMsg({ type: 'mono_unmortgage', tileIndex: t.index })));
      }
      if (acts.childNodes.length > 0) card.appendChild(acts);
    }

    els.myAssetsList.appendChild(card);
  });
}

function openTileModal(tileIndex) {
  const room = state.room;
  if (!room) return;
  state.inspectedTile = tileIndex;
  const tile = BOARD_TILES[tileIndex];
  const st = room.tileStates[tileIndex] || {};
  const owner = st.owner !== null && st.owner !== undefined ? room.seats[st.owner] : null;
  const grp = tile.group ? COLOR_GROUPS[tile.group] : null;

  els.tileModalHead.style.borderTop = grp ? `5px solid ${grp.color}` : '5px solid var(--jade)';
  els.tileModalTitle.textContent = `${tile.icon || '🏙️'} ${tile.name}`;

  let html = '';
  if (tile.type === 'property') {
    html += `<p style="margin:0 0 8px;font-size:13px">街区：<strong>${grp.name}</strong> · 售价：<strong>¥${tile.price}</strong> · 建房费：<strong>¥${tile.buildCost}</strong></p>`;
    html += `<p style="margin:0 0 8px;font-size:13px">归属：<strong>${owner ? `${owner.emoji} ${escapeHtml(owner.name)}` : '银行待售'}</strong>${st.mortgaged ? '（已抵押）' : ''}</p>`;
    html += '<table class="rent-table">';
    const labels = ['空地租金', '1 栋房屋', '2 栋房屋', '3 栋房屋', '4 栋房屋', '金酒店 🏨'];
    tile.rents.forEach((r, idx) => {
      const active = owner && (st.level || 0) === idx && !st.mortgaged;
      html += `<tr style="${active ? 'background:#fdf3dc;font-weight:700' : ''}"><td>${labels[idx]}</td><td>¥${r}</td></tr>`;
    });
    html += '</table>';
  } else if (tile.type === 'station') {
    html += `<p style="margin:0 0 8px;font-size:13px">交通枢纽 · 售价：<strong>¥${tile.price}</strong></p>`;
    html += `<p style="margin:0 0 8px;font-size:13px">归属：<strong>${owner ? `${owner.emoji} ${escapeHtml(owner.name)}` : '银行待售'}</strong></p>`;
    html += '<table class="rent-table">';
    tile.rents.forEach((r, idx) => {
      html += `<tr><td>拥有 ${idx + 1} 座车站</td><td>¥${r}</td></tr>`;
    });
    html += '</table>';
  } else {
    html += `<p style="margin:0;font-size:13.5px;line-height:1.6">${tile.desc || ''}</p>`;
  }

  els.tileModalBody.innerHTML = html;

  // Quick manage buttons if owner & my turn
  if (owner && owner.seat === room.mySeat && room.phase === 'playing' && room.currentSeat === room.mySeat) {
    const acts = document.createElement('div');
    acts.className = 'asset-actions';
    acts.style.marginTop = '12px';
    if (tile.type === 'property' && !st.mortgaged && room.turnStep !== 'debt') {
      const chk = canBuildOnTile(tile.index, room.tileStates, room.mySeat, room.mode);
      if (chk.ok) acts.appendChild(makeBtn(`升级建房 ¥${chk.cost}`, 'btn-gold', () => sendMsg({ type: 'mono_upgrade_property', tileIndex: tile.index })));
    }
    if (tile.type === 'property' && (st.level || 0) > 0) {
      acts.appendChild(makeBtn(`拆房 +¥${Math.round(tile.buildCost * 0.5)}`, 'btn-subtle', () => sendMsg({ type: 'mono_sell_house', tileIndex: tile.index })));
    }
    if (!st.mortgaged && (st.level || 0) === 0) {
      acts.appendChild(makeBtn(`抵押 +¥${Math.round(tile.price * 0.5)}`, 'btn-subtle', () => sendMsg({ type: 'mono_mortgage', tileIndex: tile.index })));
    }
    if (st.mortgaged && room.turnStep !== 'debt') {
      acts.appendChild(makeBtn(`赎回 ¥${Math.round(tile.price * 0.55)}`, 'btn-jade', () => sendMsg({ type: 'mono_unmortgage', tileIndex: tile.index })));
    }
    if (acts.childNodes.length > 0) els.tileModalBody.appendChild(acts);
  }

  els.tileModal.classList.remove('hidden');
}

function renderLogs() {
  const logs = state.room?.logs || [];
  els.logFeed.innerHTML = logs.map((l) => `<div class="log-item">• ${escapeHtml(l.text)}</div>`).join('');
  els.logFeed.scrollTop = els.logFeed.scrollHeight;
}

function renderChat(messages) {
  els.chatMessages.innerHTML = messages
    .map((m) => {
      if (m.type === 'system') return `<div class="chat-msg system">${escapeHtml(m.text)}</div>`;
      return `<div class="chat-msg"><span class="chat-sender" style="color:${m.color || '#1e6248'}">${escapeHtml(m.sender)}:</span>${escapeHtml(m.text)}</div>`;
    })
    .join('');
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function switchSideTab(tabName) {
  document.querySelectorAll('.side-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
  document.querySelectorAll('.side-panel-body').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabName}`));
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function copyInviteLink() {
  if (!state.room?.code) return;
  const link = `${location.origin}/games/monopoly/?room=${state.room.code}`;
  navigator.clipboard?.writeText(link).then(
    () => showToast(`已复制邀请链接（房号 ${state.room.code}）`, 'success'),
    () => showToast(`房号：${state.room.code}`, 'success')
  );
}

// ================= EVENT BINDINGS =================
function bindSegmented(container, onChange) {
  container.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      onChange(btn.dataset.val);
    });
  });
}

function init() {
  initBoardTiles();

  els.inputNickname.value = localStorage.getItem('yayin_nickname') || pickRandomName();
  els.btnRandName.addEventListener('click', () => {
    els.inputNickname.value = pickRandomName();
  });

  bindSegmented(els.modeSeg, (val) => {
    state.mode = val;
    els.modeDesc.textContent = MODES[val]?.desc || '';
  });
  bindSegmented(els.cashSeg, (val) => { state.startCash = Number(val); });
  bindSegmented(els.roundsSeg, (val) => { state.maxRounds = Number(val); });

  const createPayload = (autoStart) => ({
    type: 'mono_create_room',
    name: getNickname(),
    mode: state.mode,
    maxPlayers: Number(els.selectPlayers.value) || 4,
    startCash: state.startCash,
    maxRounds: state.maxRounds,
    autoStart,
  });

  els.btnQuickSolo.addEventListener('click', () => sendMsg(createPayload(true)));
  els.btnCreateRoom.addEventListener('click', () => sendMsg(createPayload(false)));

  const doJoin = () => {
    const code = (els.inputRoomCode.value || state.inviteCode || '').trim().toUpperCase();
    if (code.length < 4) {
      els.lobbyHint.textContent = '请输入 6 位房号';
      els.lobbyHint.classList.add('error');
      return;
    }
    els.lobbyHint.textContent = '';
    els.lobbyHint.classList.remove('error');
    sendMsg({ type: 'mono_join_room', roomCode: code, name: getNickname() });
  };

  els.btnJoinRoom.addEventListener('click', doJoin);
  els.inputRoomCode.addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });

  els.btnClearInvite.addEventListener('click', () => {
    state.inviteCode = null;
    els.inviteBanner.classList.add('hidden');
    els.inputRoomCode.value = '';
  });

  els.btnCopyRoom.addEventListener('click', copyInviteLink);
  els.btnOvCopy.addEventListener('click', copyInviteLink);
  els.btnOvFill.addEventListener('click', () => sendMsg({ type: 'mono_fill_bots' }));
  els.btnOvStart.addEventListener('click', () => sendMsg({ type: 'mono_start_game' }));
  els.btnRematch.addEventListener('click', () => sendMsg({ type: 'mono_rematch' }));

  const doLeave = () => {
    sendMsg({ type: 'mono_leave_room' });
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url.toString());
  };
  els.btnLeave.addEventListener('click', doLeave);
  els.btnGoLeave.addEventListener('click', doLeave);

  // Side tabs
  document.querySelectorAll('.side-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchSideTab(btn.dataset.tab));
  });

  // Chat
  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = (els.chatInput.value || '').trim();
    if (!text) return;
    sendMsg({ type: 'mono_chat', text });
    els.chatInput.value = '';
  });
  document.querySelectorAll('.phrase-chip').forEach((chip) => {
    chip.addEventListener('click', () => sendMsg({ type: 'mono_chat', text: chip.dataset.phrase }));
  });

  // Modals & sound
  els.btnSound.classList.toggle('muted', monoAudio.muted);
  els.btnSound.addEventListener('click', () => {
    const muted = monoAudio.toggleMute();
    els.btnSound.classList.toggle('muted', muted);
    showToast(muted ? '音效已静音' : '音效已开启');
  });

  els.btnRules.addEventListener('click', () => els.rulesModal.classList.remove('hidden'));
  els.btnCloseRules.addEventListener('click', () => els.rulesModal.classList.add('hidden'));
  els.rulesModal.addEventListener('click', (e) => { if (e.target === els.rulesModal) els.rulesModal.classList.add('hidden'); });

  els.btnCloseTile.addEventListener('click', () => { state.inspectedTile = null; els.tileModal.classList.add('hidden'); });
  els.tileModal.addEventListener('click', (e) => { if (e.target === els.tileModal) { state.inspectedTile = null; els.tileModal.classList.add('hidden'); } });

  els.btnCloseCard.addEventListener('click', () => els.cardModal.classList.add('hidden'));
  els.cardModal.addEventListener('click', (e) => { if (e.target === els.cardModal) els.cardModal.classList.add('hidden'); });

  // Check invite room code in URL
  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom && urlRoom.trim().length >= 4) {
    state.inviteCode = urlRoom.trim().toUpperCase();
    els.inviteCodeText.textContent = state.inviteCode;
    els.inputRoomCode.value = state.inviteCode;
    els.inviteBanner.classList.remove('hidden');
  }

  connectTransport();
}

init();
