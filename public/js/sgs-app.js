/**
 * 雅弈 · 三国杀（标准版全套：25 武将 + 108 张标准牌堆）前端主程序
 */

import {
  CARD_META,
  FACTIONS,
  GENERALS,
  GENERAL_MAP,
  MODES,
  ROLES,
  SUIT_SYMBOL,
  calcDistance,
  getAttackRange,
  hasSkill,
  isBlackSuit,
  isRedSuit,
  rankLabel,
} from './sgs-data.js';
import { sgsAudio } from './sgs-audio.js';

const RANDOM_NAMES = [
  '常山赵子龙', '卧龙先生', '江东小霸王', '魏武挥鞭', '锦帆甘兴霸',
  '虎牢战神', '洛神甄宓', '白衣吕子明', '青囊神医', '美髯公',
];

const $ = (id) => document.getElementById(id);

const els = {
  lobbyView: $('lobby-view'),
  tableView: $('table-view'),
  headerRoomBar: $('header-room-bar'),
  headerRoomCode: $('header-room-code'),
  headerModeTag: $('header-mode-tag'),
  headerRoundTag: $('header-round-tag'),
  btnCopyRoom: $('btn-copy-room'),
  btnCodex: $('btn-codex'),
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
  btnQuickSolo: $('btn-quick-solo'),
  btnCreateRoom: $('btn-create-room'),
  inputRoomCode: $('input-room-code'),
  btnJoinRoom: $('btn-join-room'),
  lobbyHint: $('lobby-hint'),

  opponentsZone: $('opponents-zone'),
  phasePill: $('phase-pill'),
  deckPill: $('deck-pill'),
  discardPill: $('discard-pill'),
  lastCardStage: $('last-card-stage'),
  wuguPool: $('wugu-pool'),
  promptText: $('prompt-text'),
  promptActions: $('prompt-actions'),
  fxStampLayer: $('fx-stamp-layer'),
  battleFxStage: $('battle-fx-stage'),
  battleFxSvg: $('battle-fx-svg'),

  waitingOverlay: $('waiting-overlay'),
  ovRoomInfo: $('ov-room-info'),
  ovSeatsList: $('ov-seats-list'),
  btnOvCopy: $('btn-ov-copy'),
  btnOvFill: $('btn-ov-fill'),
  btnOvStart: $('btn-ov-start'),

  heroPickOverlay: $('hero-pick-overlay'),
  pickRoleHint: $('pick-role-hint'),
  heroPickGrid: $('hero-pick-grid'),

  gameoverOverlay: $('gameover-overlay'),
  goTitle: $('go-title'),
  goSub: $('go-sub'),
  goSummary: $('go-summary'),
  btnRematch: $('btn-rematch'),
  btnGoLeave: $('btn-go-leave'),

  selfHeroPanel: $('self-hero-panel'),
  handCountLabel: $('hand-count-label'),
  selfSkillsBar: $('self-skills-bar'),
  handFan: $('hand-fan'),

  battleLog: $('battle-log'),
  chatMessages: $('chat-messages'),
  chatForm: $('chat-form'),
  chatInput: $('chat-input'),

  codexModal: $('codex-modal'),
  codexGrid: $('codex-grid'),
  btnCloseCodex: $('btn-close-codex'),
  rulesModal: $('rules-modal'),
  btnCloseRules: $('btn-close-rules'),
  toastContainer: $('toast-container'),
};

const state = {
  token: localStorage.getItem('yayin_sgs_token') || `sg_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`,
  ws: null,
  wsConnected: false,
  useSse: false,
  sse: null,
  pendingSend: null,
  room: null,
  mode: 'id5',
  inviteCode: null,
  selectedCardIds: [],
  activeSkill: null, // 'zhiheng' | 'rende' | 'qingnang' | 'jieyin' | 'fanjian' | 'lijian' | 'wusheng' | 'longdan' | 'qixi' | 'guose' | 'zhangba'
  selectedTargetSeat: null,
  fxQueue: [],
  fxPlaying: false,
  renderedTableCardUids: [],
};

localStorage.setItem('yayin_sgs_token', state.token);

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

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getNickname() {
  const v = (els.inputNickname.value || '').trim() || '主公';
  localStorage.setItem('yayin_nickname', v);
  return v;
}

function pickRandomName() {
  return RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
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
      if (state.pendingSend) {
        const act = state.pendingSend;
        state.pendingSend = null;
        sendMsg(act);
      } else if (state.room?.code) {
        sendMsg({ type: 'sgs_join_room', roomCode: state.room.code, name: getNickname() });
      }
    });

    ws.addEventListener('message', (ev) => {
      try { handleServerPayload(JSON.parse(ev.data)); } catch { /* ignore */ }
    });

    ws.addEventListener('close', () => {
      state.wsConnected = false;
      if (settled && !state.useSse) setTimeout(() => connectTransport(), 2000);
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
    try { handleServerPayload(JSON.parse(ev.data)); } catch { /* ignore */ }
  };
  if (state.pendingSend) {
    const act = state.pendingSend;
    state.pendingSend = null;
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
      if (Array.isArray(data.events)) data.events.forEach(handleServerPayload);
    } catch {
      showToast('网络连接异常，请稍候重试', 'error');
    }
    return;
  }
  state.pendingSend = full;
}

// ================= SERVER PAYLOAD =================
function handleServerPayload(msg) {
  if (!msg || typeof msg.type !== 'string') return;
  if (msg.type === 'error') {
    showToast(msg.message || '操作失败', 'error');
    if (!state.room && els.lobbyHint) {
      els.lobbyHint.textContent = msg.message || '';
      els.lobbyHint.classList.add('error');
    }
    return;
  }
  if (msg.type === 'sgs_left') {
    state.room = null;
    resetSelection();
    showLobby();
    return;
  }
  if (msg.type === 'sgs_chat_message' && state.room) {
    state.room.chat = [...(state.room.chat || []), msg.message].slice(-40);
    renderChat(state.room.chat);
    return;
  }
  if (msg.type === 'sgs_state') {
    state.room = msg.state;
    showTable();
    resetSelection();

    if (state.room.code) {
      const url = new URL(location.href);
      if (url.searchParams.get('room') !== state.room.code) {
        url.searchParams.set('room', state.room.code);
        history.replaceState(null, '', url.toString());
      }
    }

    renderAll();
    if (msg.fx) triggerFx(msg.fx);
  }
}

function resetSelection() {
  state.selectedCardIds = [];
  state.activeSkill = null;
  state.selectedTargetSeat = null;
}

function triggerFx(fx) {
  if (!fx || !fx.kind) return;
  if (fx.kind === 'game_over') {
    sgsAudio.playWin();
    return;
  }
  if (!['attack', 'trick', 'aoe', 'skill', 'equip', 'heal', 'respond', 'damage', 'wugu_pick'].includes(fx.kind)) {
    return;
  }
  // Keep queue bounded so rapid chains stay responsive
  if (state.fxQueue.length >= 4) state.fxQueue.shift();
  state.fxQueue.push(fx);
  if (!state.fxPlaying) playNextFx();
}

function playNextFx() {
  if (state.fxQueue.length === 0) {
    state.fxPlaying = false;
    return;
  }
  state.fxPlaying = true;
  const fx = state.fxQueue.shift();

  if (fx.kind === 'attack') sgsAudio.playSha();
  else if (fx.kind === 'damage') sgsAudio.playDamage();
  else if (fx.kind === 'heal') sgsAudio.playTao();
  else if (fx.kind === 'equip' || fx.kind === 'wugu_pick') sgsAudio.playEquip();
  else sgsAudio.playSkill();

  const isDamage = fx.kind === 'damage';
  const durationMs = isDamage ? 1350 : 1950;
  const el = buildFxElement(fx, isDamage);
  els.fxStampLayer.innerHTML = '';
  els.fxStampLayer.appendChild(el);

  playBattlefieldFx(fx, durationMs);

  setTimeout(() => {
    el.remove();
    playNextFx();
  }, durationMs);
}

function getSeatEl(seat) {
  if (seat === null || seat === undefined) return null;
  return document.querySelector(`.battle-main [data-seat="${seat}"]`);
}

function getCenterInStage(el) {
  if (!el || !els.battleFxStage) return null;
  const stageRect = els.battleFxStage.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  if (stageRect.width === 0 || rect.width === 0) return null;
  return {
    x: rect.left - stageRect.left + rect.width / 2,
    y: rect.top - stageRect.top + rect.height / 2,
  };
}

function pulseSeat(seat, roleClass, badgeText, durationMs) {
  const seatEl = getSeatEl(seat);
  if (!seatEl) return;
  seatEl.classList.remove('seat-fx-actor', 'seat-fx-target-attack', 'seat-fx-target-heal', 'seat-fx-target-trick');
  // Force reflow so rapid consecutive pulses restart cleanly
  void seatEl.offsetWidth;
  seatEl.classList.add(roleClass);
  setTimeout(() => seatEl.classList.remove(roleClass), Math.max(900, durationMs - 150));

  if (badgeText && els.battleFxStage) {
    const pt = getCenterInStage(seatEl);
    if (!pt) return;
    const badge = document.createElement('div');
    badge.className = `fx-seat-badge ${roleClass}`;
    badge.textContent = badgeText;
    badge.style.left = `${pt.x}px`;
    badge.style.top = `${Math.max(18, pt.y - 42)}px`;
    els.battleFxStage.appendChild(badge);
    setTimeout(() => badge.remove(), durationMs);
  }
}

function drawEnergyArc(fromPt, toPt, color, durationMs) {
  if (!fromPt || !toPt || !els.battleFxSvg || !els.battleFxStage) return;
  const stageRect = els.battleFxStage.getBoundingClientRect();
  if (stageRect.width === 0) return;

  els.battleFxSvg.setAttribute('viewBox', `0 0 ${stageRect.width} ${stageRect.height}`);
  const NS = 'http://www.w3.org/2000/svg';

  const dx = toPt.x - fromPt.x;
  const dy = toPt.y - fromPt.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 18) return;

  // Curve gracefully perpendicular to the line
  const mx = (fromPt.x + toPt.x) / 2;
  const my = (fromPt.y + toPt.y) / 2;
  const bend = Math.min(84, Math.max(28, dist * 0.22));
  const nx = -dy / dist;
  const ny = dx / dist;
  const cx = mx + nx * bend;
  const cy = my + ny * bend;

  const d = `M ${fromPt.x.toFixed(1)} ${fromPt.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${toPt.x.toFixed(1)} ${toPt.y.toFixed(1)}`;
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'fx-arc-group');

  // Outer glow path
  const glow = document.createElementNS(NS, 'path');
  glow.setAttribute('d', d);
  glow.setAttribute('fill', 'none');
  glow.setAttribute('stroke', color);
  glow.setAttribute('stroke-width', '8');
  glow.setAttribute('stroke-opacity', '0.28');
  glow.setAttribute('stroke-linecap', 'round');

  // Crisp core path
  const core = document.createElementNS(NS, 'path');
  core.setAttribute('d', d);
  core.setAttribute('fill', 'none');
  core.setAttribute('stroke', color);
  core.setAttribute('stroke-width', '3.2');
  core.setAttribute('stroke-linecap', 'round');
  core.setAttribute('class', 'fx-arc-core');

  // Arrowhead at target end (aligned with tangent from control point to toPt)
  const angle = Math.atan2(toPt.y - cy, toPt.x - cx);
  const aLen = 13;
  const ax1 = toPt.x - aLen * Math.cos(angle - 0.42);
  const ay1 = toPt.y - aLen * Math.sin(angle - 0.42);
  const ax2 = toPt.x - aLen * Math.cos(angle + 0.42);
  const ay2 = toPt.y - aLen * Math.sin(angle + 0.42);
  const arrow = document.createElementNS(NS, 'polygon');
  arrow.setAttribute('points', `${toPt.x.toFixed(1)},${toPt.y.toFixed(1)} ${ax1.toFixed(1)},${ay1.toFixed(1)} ${ax2.toFixed(1)},${ay2.toFixed(1)}`);
  arrow.setAttribute('fill', color);
  arrow.setAttribute('class', 'fx-arc-arrow');

  // Impact ripple ring at target
  const ring = document.createElementNS(NS, 'circle');
  ring.setAttribute('cx', toPt.x.toFixed(1));
  ring.setAttribute('cy', toPt.y.toFixed(1));
  ring.setAttribute('r', '10');
  ring.setAttribute('fill', 'none');
  ring.setAttribute('stroke', color);
  ring.setAttribute('stroke-width', '2.5');
  ring.setAttribute('class', 'fx-arc-ring');

  g.appendChild(glow);
  g.appendChild(core);
  g.appendChild(arrow);
  g.appendChild(ring);
  els.battleFxSvg.appendChild(g);

  const len = core.getTotalLength();
  glow.style.strokeDasharray = `${len}`;
  glow.style.strokeDashoffset = `${len}`;
  core.style.strokeDasharray = `${len}`;
  core.style.strokeDashoffset = `${len}`;

  requestAnimationFrame(() => {
    glow.style.transition = 'stroke-dashoffset 0.52s cubic-bezier(0.22, 1, 0.36, 1)';
    core.style.transition = 'stroke-dashoffset 0.52s cubic-bezier(0.22, 1, 0.36, 1)';
    glow.style.strokeDashoffset = '0';
    core.style.strokeDashoffset = '0';
  });

  setTimeout(() => {
    g.style.opacity = '0';
    setTimeout(() => g.remove(), 260);
  }, Math.max(950, durationMs - 300));
}

function flyCardBetween(fromPt, toPt, card, labelText, durationMs) {
  if (!fromPt || !toPt || !els.battleFxStage) return;
  const el = document.createElement('div');
  el.className = 'fx-flying-card';
  if (card && card.key) {
    const red = isRedSuit(card.suit);
    const suitSym = SUIT_SYMBOL[card.suit] || '';
    const rTxt = card.rank ? rankLabel(card.rank) : '';
    el.innerHTML = `
      <img src="/assets/sgs/cards/${escapeHtml(card.key)}.png" alt="" />
      ${suitSym ? `<span class="fx-card-suit ${red ? 'red' : 'black'}">${suitSym}${rTxt}</span>` : ''}
      ${labelText ? `<span class="fx-flying-label">${escapeHtml(labelText)}</span>` : ''}
    `;
  } else {
    el.classList.add('card-back');
    el.innerHTML = `<span class="fx-flying-back-seal">杀</span>${labelText ? `<span class="fx-flying-label">${escapeHtml(labelText)}</span>` : ''}`;
  }

  el.style.left = `${fromPt.x}px`;
  el.style.top = `${fromPt.y}px`;
  els.battleFxStage.appendChild(el);

  const dx = toPt.x - fromPt.x;
  const dy = toPt.y - fromPt.y;
  const flightMs = Math.min(1150, Math.max(760, durationMs - 650));

  el.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.75) rotate(-8deg)', opacity: 0.25 },
      { transform: `translate(calc(-50% + ${(dx * 0.5).toFixed(1)}px), calc(-50% + ${(dy * 0.5 - 32).toFixed(1)}px)) scale(1.16) rotate(3deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(0.88) rotate(0deg)`, opacity: 0.96, offset: 0.85 },
      { transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(0.72) rotate(0deg)`, opacity: 0 },
    ],
    {
      duration: flightMs,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    }
  );

  setTimeout(() => el.remove(), flightMs + 60);
}

function playBattlefieldFx(fx, durationMs) {
  if (!els.battleFxStage) return;

  const actorSeat = fx.actorSeat ?? null;
  const targetSeat = fx.targetSeat ?? null;
  const actorPt = getCenterInStage(getSeatEl(actorSeat));
  const targetPt = getCenterInStage(getSeatEl(targetSeat));
  const tablePt = getCenterInStage(els.lastCardStage);
  const wuguVisible = els.wuguPool && !els.wuguPool.classList.contains('hidden');
  const wuguPt = wuguVisible ? getCenterInStage(els.wuguPool) : tablePt;

  const colorMap = {
    attack: '#ff5c4d',
    damage: '#ff3b30',
    trick: '#c88aff',
    aoe: '#c88aff',
    skill: '#f5cc6c',
    heal: '#4cd98b',
    equip: '#5aa9f2',
    respond: '#7dd3fc',
    wugu_pick: '#f5cc6c',
  };
  const arcColor = colorMap[fx.kind] || '#f5cc6c';
  const targetClass =
    fx.kind === 'heal'
      ? 'seat-fx-target-heal'
      : fx.kind === 'attack' || fx.kind === 'damage'
        ? 'seat-fx-target-attack'
        : 'seat-fx-target-trick';

  // 1. Wugu Fengdeng card claim: fly exact claimed card from center pool -> claiming player's seat
  if (fx.kind === 'wugu_pick') {
    const startPt = wuguPt || tablePt;
    if (actorSeat !== null) {
      pulseSeat(actorSeat, 'seat-fx-actor', fx.label || '领取牌', durationMs);
    }
    if (startPt && actorPt) {
      drawEnergyArc(startPt, actorPt, arcColor, durationMs);
      flyCardBetween(startPt, actorPt, fx.card, fx.actorName ? `${fx.actorName} 领取` : '领取', durationMs);
    }
    return;
  }

  // 2. Actor seat highlight & floating tag
  if (actorSeat !== null && fx.kind !== 'damage') {
    const actorTag = fx.kind === 'skill' ? `发动 · ${fx.label}` : `出牌 · ${fx.label}`;
    pulseSeat(actorSeat, 'seat-fx-actor', actorTag, durationMs);
  }

  // 3. Target seat highlight & energy arc from actor -> target
  if (targetSeat !== null && targetSeat !== actorSeat) {
    const tgtTag =
      fx.kind === 'damage'
        ? fx.label || `-${fx.amount || 1}`
        : fx.kind === 'heal'
          ? '回复 +1'
          : fx.steal
            ? '被取牌'
            : fx.transfer
              ? '获得手牌'
              : '目标';
    pulseSeat(targetSeat, targetClass, tgtTag, durationMs);
    if (actorPt && targetPt) {
      drawEnergyArc(actorPt, targetPt, arcColor, durationMs);
    }
  } else if (fx.kind === 'damage' && targetSeat !== null) {
    pulseSeat(targetSeat, 'seat-fx-target-attack', fx.label || `-${fx.amount || 1}`, durationMs);
  }

  // 4. Multi-target / AOE arcs (南蛮入侵, 万箭齐发, 桃园结义, 五谷丰登, 离间)
  if (Array.isArray(fx.targetSeats) && fx.targetSeats.length > 0 && actorPt) {
    fx.targetSeats.forEach((sIdx) => {
      if (sIdx === actorSeat) return;
      const pt = getCenterInStage(getSeatEl(sIdx));
      if (pt) {
        drawEnergyArc(actorPt, pt, arcColor, durationMs);
        pulseSeat(sIdx, targetClass, '', durationMs);
      }
    });
  }
  if (Array.isArray(fx.clashSeats) && fx.clashSeats.length === 2) {
    const pA = getCenterInStage(getSeatEl(fx.clashSeats[0]));
    const pB = getCenterInStage(getSeatEl(fx.clashSeats[1]));
    if (pA && pB) drawEnergyArc(pA, pB, '#ff5c4d', durationMs);
  }

  // 5. Flying card visual: steal (target -> actor), transfer (actor -> target), or normal play (actor -> table)
  if (fx.steal && targetPt && actorPt) {
    flyCardBetween(targetPt, actorPt, fx.card, `${fx.actorName} 夺牌`, durationMs);
  } else if (fx.transfer && actorPt && targetPt) {
    flyCardBetween(actorPt, targetPt, fx.card, `${fx.actorName} → ${fx.targetName}`, durationMs);
  } else if (fx.card && actorPt && tablePt && fx.kind !== 'damage') {
    flyCardBetween(actorPt, tablePt, fx.card, fx.actorName || '', durationMs);
  }
}

function buildFxElement(fx, isDamage) {
  if (isDamage) {
    const el = document.createElement('div');
    el.className = 'fx-damage-stamp';
    el.innerHTML = `
      <div class="fx-damage-num">${escapeHtml(fx.label || `-${fx.amount || 1}`)}</div>
      ${fx.sub ? `<div class="fx-damage-sub">${escapeHtml(fx.sub)}</div>` : ''}
    `;
    return el;
  }

  const el = document.createElement('div');
  el.className = `fx-showcase fx-kind-${fx.kind}`;

  let mediaHtml = '';
  if (fx.card && fx.card.key) {
    const red = isRedSuit(fx.card.suit);
    const suitSym = SUIT_SYMBOL[fx.card.suit] || '';
    const rTxt = fx.card.rank ? rankLabel(fx.card.rank) : '';
    mediaHtml = `
      <div class="fx-card-thumb">
        <img src="/assets/sgs/cards/${escapeHtml(fx.card.key)}.png" alt="${escapeHtml(fx.label)}" />
        ${suitSym ? `<span class="fx-card-suit ${red ? 'red' : 'black'}">${suitSym}${rTxt}</span>` : ''}
      </div>
    `;
  } else if (fx.actorGeneralId) {
    mediaHtml = `
      <div class="fx-hero-thumb">
        <img src="/assets/sgs/generals/${escapeHtml(fx.actorGeneralId)}.jpg" alt="${escapeHtml(fx.actorName)}" />
      </div>
    `;
  }

  const kindTagMap = {
    attack: '出牌 · 攻击',
    trick: '锦囊牌',
    aoe: '群体锦囊',
    equip: '装备牌',
    heal: '回复',
    skill: '武将技能',
    respond: '响应出牌',
    wugu_pick: '五谷丰登 · 领牌',
  };
  const kindTag = kindTagMap[fx.kind] || '出牌';
  const actorAvatar = (fx.card && fx.actorGeneralId)
    ? `<img class="fx-mini-avatar" src="/assets/sgs/generals/${escapeHtml(fx.actorGeneralId)}.jpg" alt="" />`
    : '';

  el.innerHTML = `
    ${mediaHtml}
    <div class="fx-showcase-body">
      <div class="fx-kind-tag">${kindTag}</div>
      <div class="fx-showcase-title">${escapeHtml(fx.label || '')}</div>
      ${fx.sub ? `<div class="fx-showcase-sub">${actorAvatar}<span>${escapeHtml(fx.sub)}</span></div>` : ''}
    </div>
  `;
  return el;
}

// ================= VIEW SWITCH =================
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

// ================= HELPER LOGIC =================
function getMe() {
  const r = state.room;
  if (!r || r.mySeat < 0) return null;
  return r.seats[r.mySeat] || null;
}

function getEffectiveCardKey() {
  const me = getMe();
  if (!me) return null;
  if (state.activeSkill === 'wusheng' || state.activeSkill === 'longdan' || state.activeSkill === 'zhangba') return 'sha';
  if (state.activeSkill === 'qixi') return 'guohe';
  if (state.activeSkill === 'guose') return 'lebusishu';
  if (state.selectedCardIds.length === 1) {
    const c = me.hand?.find((h) => h.id === state.selectedCardIds[0]);
    return c ? c.key : null;
  }
  return null;
}

function needsTarget() {
  const r = state.room;
  const me = getMe();
  if (!r || !me || r.phase !== 'playing' || r.pending) return false;
  if (r.currentSeat !== me.seat || r.turnPhase !== 'play') return false;
  if (['rende', 'qingnang', 'jieyin', 'fanjian', 'lijian'].includes(state.activeSkill)) return true;
  const eff = getEffectiveCardKey();
  if (!eff) return false;
  const meta = CARD_META[eff];
  if (!meta) return false;
  return ['attack_range', 'other_with_cards', 'dist1_with_cards', 'other', 'other_no_le', 'jiedao'].includes(meta.target);
}

function isTargetValid(targetSeat) {
  const r = state.room;
  const me = getMe();
  const target = r?.seats[targetSeat];
  if (!r || !me || !target || !target.alive) return false;

  if (state.activeSkill === 'qingnang') return target.hp < target.maxHp;
  if (targetSeat === me.seat) return false;
  if (state.activeSkill === 'rende' || state.activeSkill === 'fanjian') return true;
  if (state.activeSkill === 'jieyin') return target.gender === 'M' && target.hp < target.maxHp;
  if (state.activeSkill === 'lijian') return target.gender === 'M';

  const eff = getEffectiveCardKey();
  const meta = eff ? CARD_META[eff] : null;
  if (!meta) return false;

  const dist = calcDistance(r.seats, me.seat, targetSeat);
  const targetCardCount = target.handCount + Object.values(target.equip || {}).filter(Boolean).length;

  if (meta.target === 'attack_range') {
    if (hasSkill(target, 'kongcheng') && target.handCount === 0) return false;
    return dist <= getAttackRange(me);
  }
  if (meta.target === 'other_with_cards') return targetCardCount > 0;
  if (meta.target === 'dist1_with_cards') {
    if (hasSkill(target, 'qianxun')) return false;
    return targetCardCount > 0 && (dist <= 1 || hasSkill(me, 'qicai'));
  }
  if (meta.target === 'other') {
    if (eff === 'juedou' && hasSkill(target, 'kongcheng') && target.handCount === 0) return false;
    return true;
  }
  if (meta.target === 'other_no_le') {
    if (hasSkill(target, 'qianxun')) return false;
    return !(target.judges || []).some((j) => j.key === 'lebusishu');
  }
  if (meta.target === 'jiedao') return Boolean(target.equip?.weapon);
  return false;
}

// ================= RENDERING =================
function renderHpMagatama(hp, maxHp) {
  let html = '<div class="hp-magatama">';
  const low = hp <= 1;
  for (let i = 0; i < maxHp; i += 1) {
    html += `<span class="gouyu${i < hp ? (low ? ' low' : '') : ' empty'}"></span>`;
  }
  html += `<span style="font-size:10.5px;margin-left:3px;color:var(--gold-bright)">${hp}/${maxHp}</span></div>`;
  return html;
}

function renderCardHtml(c, { selected = false, dimmed = false } = {}) {
  const meta = CARD_META[c.key] || { name: c.key, category: 'basic', tag: '牌', short: '', icon: '🃏' };
  const red = isRedSuit(c.suit);
  const imgUrl = `/assets/sgs/cards/${c.key}.png`;
  return `
    <div class="sgs-card cat-${meta.category}${selected ? ' selected' : ''}${dimmed ? ' dimmed' : ''}" data-card-id="${c.id}" title="${escapeHtml(`${meta.name}（${meta.tag || ''}）：${meta.desc || ''}`)}">
      <img class="card-art-img" src="${imgUrl}" alt="${escapeHtml(meta.name)}" loading="lazy" />
      <div class="card-top-overlay">
        <div class="card-corner ${red ? 'red' : 'black'}">
          <span class="suit-sym">${SUIT_SYMBOL[c.suit] || ''}</span>
          <span class="rank-num">${rankLabel(c.rank)}</span>
        </div>
        <span class="card-type-pill pill-${meta.category}">${meta.tag || ''}</span>
      </div>
      <div class="card-bottom-plate">
        <div class="card-title">${meta.name}</div>
        <div class="card-short">${meta.short || ''}</div>
      </div>
    </div>`;
}

function renderAll() {
  const r = state.room;
  if (!r) return;

  els.headerRoomCode.textContent = r.code;
  els.headerModeTag.textContent = MODES[r.mode]?.name || '三国杀';
  els.headerRoundTag.textContent = `第 ${r.round} 轮`;
  els.deckPill.textContent = `牌堆 ${r.deckCount}`;
  els.discardPill.textContent = `弃牌 ${r.discardCount}`;

  const cur = r.seats[r.currentSeat];
  const phaseNames = { judge: '判定阶段', draw: '摸牌阶段', play: '出牌阶段', discard: '弃牌阶段' };
  els.phasePill.textContent =
    r.phase === 'playing' && cur
      ? `${cur.generalName || cur.name} · ${phaseNames[r.turnPhase] || ''}`
      : r.phase === 'pick_hero'
        ? '点将阶段'
        : r.phase === 'finished'
          ? '战局结束'
          : '等待开战';

  renderOpponents();
  renderArenaCenter();
  renderSelfDock();
  renderPromptBar();
  renderOverlays();
  renderBattleLog();
  renderChat(r.chat || []);
}

function renderOpponents() {
  const r = state.room;
  const me = getMe();
  const showTargetMode = needsTarget();
  const opps = r.seats.filter((s) => s && s.seat !== r.mySeat);

  els.opponentsZone.innerHTML = '';
  opps.forEach((s) => {
    const g = s.generalId ? GENERAL_MAP[s.generalId] : null;
    const fac = g ? FACTIONS[g.faction] : FACTIONS.qun;
    const roleInfo = ROLES[s.role];
    const valid = showTargetMode && isTargetValid(s.seat);
    const dist = me && s.alive ? calcDistance(r.seats, me.seat, s.seat) : null;
    const portraitUrl = g ? `/assets/sgs/generals/${g.id}.jpg` : '';

    const eqTags = [];
    if (s.equip?.weapon) eqTags.push(`<span class="eq-tag">⚔️${CARD_META[s.equip.weapon.key].name}</span>`);
    if (s.equip?.armor) eqTags.push(`<span class="eq-tag">🛡️${CARD_META[s.equip.armor.key].name}</span>`);
    if (s.equip?.plusHorse) eqTags.push(`<span class="eq-tag">+1马</span>`);
    if (s.equip?.minusHorse) eqTags.push(`<span class="eq-tag">-1马</span>`);
    (s.judges || []).forEach((j) => eqTags.push(`<span class="judge-tag">${CARD_META[j.key]?.icon || ''}${CARD_META[j.key]?.name || ''}</span>`));

    const card = document.createElement('div');
    card.dataset.seat = String(s.seat);
    card.className = `opp-card fac-${g ? g.faction : 'qun'}${s.seat === r.currentSeat && r.phase === 'playing' ? ' active-turn' : ''}${!s.alive ? ' dead' : ''}${valid ? ' targetable' : ''}${state.selectedTargetSeat === s.seat ? ' selected-target' : ''}`;
    card.innerHTML = `
      ${portraitUrl ? `<img class="hero-bg-art" src="${portraitUrl}" alt="${escapeHtml(g.name)}" loading="lazy" />` : ''}
      <div class="hero-scrim"></div>
      ${dist !== null ? `<span class="dist-chip">距 ${dist}</span>` : ''}
      <div class="hero-card-content">
        <div class="opp-top">
          <span class="faction-crest" style="background:${fac.color}">${fac.name}</span>
          <div class="opp-names">
            <div class="opp-gname">
              <span>${g ? g.name : '选将中'}</span>
              ${roleInfo ? `<span class="role-chip" style="background:${roleInfo.color}">${roleInfo.name}</span>` : '<span class="role-chip" style="background:rgba(30,30,30,0.85)">暗</span>'}
            </div>
            <div class="opp-pname">${escapeHtml(s.name)}${s.isBot ? ' · AI' : ''}</div>
          </div>
          <span class="hand-badge" title="手牌数">🃏${s.handCount}</span>
        </div>
        <div class="hero-card-foot">
          ${renderHpMagatama(s.hp, s.maxHp)}
          ${!s.alive ? '<span class="dead-stamp">阵亡</span>' : ''}
          ${eqTags.length ? `<div class="equip-tags">${eqTags.join('')}</div>` : ''}
        </div>
      </div>
    `;

    if (valid) {
      card.addEventListener('click', () => {
        state.selectedTargetSeat = s.seat;
        executeSelectedAction();
      });
    }
    els.opponentsZone.appendChild(card);
  });
}

function renderArenaCenter() {
  const r = state.room;
  const tableCards = Array.isArray(r.tableCards) ? r.tableCards : (r.lastDiscard ? [r.lastDiscard] : []);

  if (tableCards.length === 0) {
    if (state.renderedTableCardUids.length > 0 || !els.lastCardStage.querySelector('.empty-pile-hint')) {
      state.renderedTableCardUids = [];
      els.lastCardStage.classList.remove('compact-stack');
      els.lastCardStage.innerHTML = '<div class="empty-pile-hint">出牌区</div>';
    }
  } else {
    const nextUids = tableCards.map((c, idx) => c.uid || `${c.id}_${idx}`);
    const prevSet = new Set(state.renderedTableCardUids);
    const sameList =
      nextUids.length === state.renderedTableCardUids.length &&
      nextUids.every((u, i) => u === state.renderedTableCardUids[i]);

    if (!sameList) {
      els.lastCardStage.classList.toggle('compact-stack', tableCards.length >= 5);
      els.lastCardStage.innerHTML = '';
      tableCards.forEach((c, idx) => {
        const uid = nextUids[idx];
        const slot = document.createElement('div');
        slot.className = `table-card-slot${prevSet.has(uid) ? '' : ' card-deal-in'}`;
        const badgeText = [c.actorName, c.tag].filter(Boolean).join(' · ');
        slot.innerHTML = `
          ${renderCardHtml(c)}
          ${badgeText ? `<div class="table-card-actor">${escapeHtml(badgeText)}</div>` : ''}
        `;
        els.lastCardStage.appendChild(slot);
      });
      state.renderedTableCardUids = nextUids;
    }
  }

  if (r.pending?.type === 'wugu_pick' && Array.isArray(r.pending.pool)) {
    els.wuguPool.classList.remove('hidden');
    const isMe = r.pending.responderSeat === r.mySeat;
    els.wuguPool.innerHTML = '';
    r.pending.pool.forEach((c) => {
      const wrap = document.createElement('div');
      wrap.innerHTML = renderCardHtml(c);
      const cardEl = wrap.firstElementChild;
      if (isMe) {
        cardEl.addEventListener('click', () => sendMsg({ type: 'sgs_respond', cardId: c.id }));
      }
      els.wuguPool.appendChild(cardEl);
    });
  } else {
    els.wuguPool.classList.add('hidden');
  }
}

function renderSelfDock() {
  const r = state.room;
  const me = getMe();
  if (!me) {
    els.selfHeroPanel.innerHTML = '<div class="field-hint">观战模式</div>';
    els.handFan.innerHTML = '';
    els.selfSkillsBar.innerHTML = '';
    return;
  }

  const g = me.generalId ? GENERAL_MAP[me.generalId] : null;
  const fac = g ? FACTIONS[g.faction] : FACTIONS.qun;
  const roleInfo = ROLES[me.role];
  const portraitUrl = g ? `/assets/sgs/generals/${g.id}.jpg` : '';
  const eqTags = [];
  if (me.equip?.weapon) eqTags.push(`<span class="eq-tag">⚔️${CARD_META[me.equip.weapon.key].name}(射${getAttackRange(me)})</span>`);
  if (me.equip?.armor) eqTags.push(`<span class="eq-tag">🛡️${CARD_META[me.equip.armor.key].name}</span>`);
  if (me.equip?.plusHorse) eqTags.push(`<span class="eq-tag">+1马</span>`);
  if (me.equip?.minusHorse) eqTags.push(`<span class="eq-tag">-1马</span>`);
  (me.judges || []).forEach((j) => eqTags.push(`<span class="judge-tag">${CARD_META[j.key]?.icon || ''}${CARD_META[j.key]?.name || ''}</span>`));

  els.selfHeroPanel.dataset.seat = String(me.seat);
  els.selfHeroPanel.className = `self-hero-panel fac-${g ? g.faction : 'qun'}`;
  els.selfHeroPanel.innerHTML = `
    ${portraitUrl ? `<img class="hero-bg-art" src="${portraitUrl}" alt="${escapeHtml(g.name)}" />` : ''}
    <div class="hero-scrim"></div>
    <div class="hero-card-content">
      <div class="opp-top">
        <span class="faction-crest" style="background:${fac.color}">${fac.name}</span>
        <div class="opp-names">
          <div class="opp-gname">
            <span>${g ? g.name : '选将中'}</span>
            ${roleInfo ? `<span class="role-chip" style="background:${roleInfo.color}">${roleInfo.name}</span>` : ''}
          </div>
          <div class="opp-pname">${g ? `${g.title} · ` : ''}射程 ${getAttackRange(me)}</div>
        </div>
      </div>
      <div class="hero-card-foot">
        ${renderHpMagatama(me.hp, me.maxHp)}
        ${eqTags.length ? `<div class="equip-tags">${eqTags.join('')}</div>` : '<div class="opp-pname">暂无装备</div>'}
      </div>
    </div>
  `;

  // Active & conversion skill buttons
  els.selfSkillsBar.innerHTML = '';
  const canActPlay = r.phase === 'playing' && r.currentSeat === me.seat && r.turnPhase === 'play' && !r.pending;
  if (g) {
    const clickableSkills = ['zhiheng', 'rende', 'kurou', 'qingnang', 'jieyin', 'fanjian', 'lijian', 'wusheng', 'longdan', 'qixi', 'guose'];
    g.skills.forEach((sk) => {
      if (!clickableSkills.includes(sk.id)) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `skill-btn${state.activeSkill === sk.id ? ' active' : ''}`;
      btn.textContent = sk.name;
      btn.title = sk.desc;
      btn.disabled = !canActPlay || Boolean(me.skillUsed?.[sk.id]);
      btn.addEventListener('click', () => {
        if (sk.id === 'kurou') {
          sendMsg({ type: 'sgs_use_skill', skillId: 'kurou' });
          return;
        }
        state.activeSkill = state.activeSkill === sk.id ? null : sk.id;
        state.selectedCardIds = [];
        state.selectedTargetSeat = null;
        renderAll();
      });
      els.selfSkillsBar.appendChild(btn);
    });
    if (me.equip?.weapon?.key === 'zhangba') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `skill-btn${state.activeSkill === 'zhangba' ? ' active' : ''}`;
      btn.textContent = '丈八蛇矛';
      btn.disabled = !canActPlay || (me.hand?.length || 0) < 2;
      btn.addEventListener('click', () => {
        state.activeSkill = state.activeSkill === 'zhangba' ? null : 'zhangba';
        state.selectedCardIds = [];
        renderAll();
      });
      els.selfSkillsBar.appendChild(btn);
    }
  }

  // Hand cards
  const hand = me.hand || [];
  els.handCountLabel.textContent = `手牌 (${hand.length})`;
  els.handFan.innerHTML = '';
  hand.forEach((c) => {
    const selected = state.selectedCardIds.includes(c.id);
    const dimmed = !isCardSelectableNow(c);
    const wrap = document.createElement('div');
    wrap.innerHTML = renderCardHtml(c, { selected, dimmed });
    const cardEl = wrap.firstElementChild;
    cardEl.addEventListener('click', () => onHandCardClick(c));
    els.handFan.appendChild(cardEl);
  });
}

function isCardSelectableNow(card) {
  const r = state.room;
  const me = getMe();
  if (!r || !me || r.phase !== 'playing') return false;
  if (r.pending) {
    if (r.pending.responderSeat !== me.seat) return false;
    if (r.pending.type === 'discard') return true;
    if (r.pending.type === 'respond_shan') return card.key === 'shan' || (hasSkill(me, 'qingguo') && isBlackSuit(card.suit)) || (hasSkill(me, 'longdan') && card.key === 'sha');
    if (r.pending.type === 'respond_sha') return card.key === 'sha' || (hasSkill(me, 'wusheng') && isRedSuit(card.suit)) || (hasSkill(me, 'longdan') && card.key === 'shan');
    if (r.pending.type === 'respond_tao') return card.key === 'tao' || (hasSkill(me, 'jijiu') && r.currentSeat !== me.seat && isRedSuit(card.suit));
    if (r.pending.type === 'respond_wuxie') return card.key === 'wuxie';
    return false;
  }
  if (r.currentSeat !== me.seat || r.turnPhase !== 'play') return false;
  if (state.activeSkill === 'wusheng') return isRedSuit(card.suit);
  if (state.activeSkill === 'longdan') return card.key === 'shan';
  if (state.activeSkill === 'qixi') return isBlackSuit(card.suit);
  if (state.activeSkill === 'guose') return card.suit === 'diamond';
  if (state.activeSkill) return true;
  return card.key !== 'shan' && card.key !== 'wuxie';
}

function onHandCardClick(card) {
  if (!isCardSelectableNow(card)) return;
  const r = state.room;

  // Immediate response click for single-card responses
  if (r.pending && ['respond_shan', 'respond_sha', 'respond_tao', 'respond_wuxie'].includes(r.pending.type)) {
    sendMsg({ type: 'sgs_respond', cardId: card.id });
    return;
  }

  // Multi-select for discard, zhiheng, rende, jieyin, zhangba
  const multiMode =
    r.pending?.type === 'discard' ||
    ['zhiheng', 'rende', 'jieyin', 'zhangba'].includes(state.activeSkill);

  const idx = state.selectedCardIds.indexOf(card.id);
  if (idx !== -1) {
    state.selectedCardIds.splice(idx, 1);
  } else if (multiMode) {
    state.selectedCardIds.push(card.id);
  } else {
    state.selectedCardIds = [card.id];
  }

  renderAll();
}

function executeSelectedAction() {
  const r = state.room;
  if (!r) return;

  if (['zhiheng', 'rende', 'qingnang', 'jieyin', 'fanjian', 'lijian'].includes(state.activeSkill)) {
    sendMsg({
      type: 'sgs_use_skill',
      skillId: state.activeSkill,
      cardIds: state.selectedCardIds,
      targetSeat: state.selectedTargetSeat,
    });
    return;
  }

  if (state.selectedCardIds.length === 0) return;
  sendMsg({
    type: 'sgs_play_card',
    cardIds: state.selectedCardIds,
    asSkill: state.activeSkill,
    targetSeat: state.selectedTargetSeat,
  });
}

function renderPromptBar() {
  const r = state.room;
  const me = getMe();
  els.promptActions.innerHTML = '';

  if (!r || r.phase !== 'playing') {
    els.promptText.textContent = r?.phase === 'pick_hero' ? '请选择你的出战武将' : '等待战局开始…';
    return;
  }

  if (r.pending) {
    const isMe = me && r.pending.responderSeat === me.seat;
    const resp = r.seats[r.pending.responderSeat];
    if (!isMe) {
      els.promptText.textContent = `等待 ${resp?.generalName || resp?.name || '玩家'} 响应…`;
      return;
    }

    if (r.pending.type === 'discard') {
      els.promptText.textContent = `弃牌阶段：请点选 ${r.pending.needCount} 张手牌弃置（已选 ${state.selectedCardIds.length}/${r.pending.needCount}）`;
      const btn = makeBtn('确认弃牌', 'btn-primary btn-sm', () => {
        sendMsg({ type: 'sgs_respond', cardIds: state.selectedCardIds });
      });
      btn.disabled = state.selectedCardIds.length !== r.pending.needCount;
      els.promptActions.appendChild(btn);
      return;
    }

    if (r.pending.type === 'wugu_pick') {
      els.promptText.textContent = '🌾 五谷丰登：请点击中央牌池挑选 1 张牌';
      return;
    }

    if (r.pending.type === 'respond_wuxie') {
      els.promptText.textContent = `🌀 是否对【${r.pending.trickName}】打出【无懈可击】？（点手牌打出）`;
      els.promptActions.appendChild(makeBtn('不使用', 'btn-subtle btn-sm', () => sendMsg({ type: 'sgs_respond', pass: true })));
      return;
    }

    if (r.pending.type === 'respond_tao') {
      const dying = r.seats[r.pending.dyingSeat];
      els.promptText.textContent = `🆘 ${dying?.generalName || dying?.name} 濒死求【桃】！点击手牌【桃】施救`;
      els.promptActions.appendChild(makeBtn('不救', 'btn-subtle btn-sm', () => sendMsg({ type: 'sgs_respond', pass: true })));
      return;
    }

    els.promptText.textContent = r.pending.reason || '请点击对应手牌响应';
    els.promptActions.appendChild(makeBtn('放弃响应', 'btn-subtle btn-sm', () => sendMsg({ type: 'sgs_respond', pass: true })));
    return;
  }

  const cur = r.seats[r.currentSeat];
  if (!me || r.currentSeat !== me.seat) {
    els.promptText.textContent = `${cur?.generalName || cur?.name || ''} 正在出牌思考中…`;
    return;
  }

  if (state.activeSkill === 'zhiheng') {
    els.promptText.textContent = `【制衡】请选择任意张手牌弃置并摸等量牌（已选 ${state.selectedCardIds.length}）`;
    const btn = makeBtn('发动制衡', 'btn-gold btn-sm', executeSelectedAction);
    btn.disabled = state.selectedCardIds.length === 0;
    els.promptActions.append(btn, makeBtn('取消', 'btn-subtle btn-sm', () => { resetSelection(); renderAll(); }));
    return;
  }

  if (needsTarget()) {
    els.promptText.textContent = '请点击上方高亮的武将卡片指定目标（或先选所需手牌）';
    els.promptActions.appendChild(makeBtn('取消', 'btn-subtle btn-sm', () => { resetSelection(); renderAll(); }));
    return;
  }

  if (state.selectedCardIds.length > 0) {
    const eff = getEffectiveCardKey();
    const meta = eff ? CARD_META[eff] : null;
    els.promptText.textContent = `已选中【${meta?.name || ''}】：${meta?.desc || ''}`;
    els.promptActions.append(
      makeBtn(`使用【${meta?.name || ''}】`, 'btn-gold btn-sm', executeSelectedAction),
      makeBtn('取消', 'btn-subtle btn-sm', () => { resetSelection(); renderAll(); })
    );
    return;
  }

  els.promptText.textContent = '你的出牌阶段：点选下方手牌出牌，或发动武将技能';
  els.promptActions.appendChild(makeBtn('结束出牌 →', 'btn-primary btn-sm', () => sendMsg({ type: 'sgs_end_play' })));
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
  const r = state.room;
  els.waitingOverlay.classList.toggle('hidden', r.phase !== 'waiting');
  els.heroPickOverlay.classList.toggle('hidden', r.phase !== 'pick_hero');
  els.gameoverOverlay.classList.toggle('hidden', r.phase !== 'finished');

  if (r.phase === 'waiting') {
    const seated = r.seats.filter(Boolean);
    els.ovRoomInfo.textContent = `房号：${r.code} · ${MODES[r.mode]?.name || ''} · ${seated.length}/${r.maxPlayers} 人`;
    els.ovSeatsList.innerHTML = seated
      .map((s) => `<span class="ov-seat-chip">${escapeHtml(s.name)}${s.isBot ? ' 🤖' : ''}</span>`)
      .join('');
    els.btnOvFill.classList.toggle('hidden', !r.isHost || seated.length >= r.maxPlayers);
    els.btnOvStart.classList.toggle('hidden', !r.isHost);
  }

  if (r.phase === 'pick_hero') {
    const me = getMe();
    const roleInfo = me ? ROLES[me.role] : null;
    els.pickRoleHint.textContent = roleInfo
      ? `你的身份：【${roleInfo.name}】— ${roleInfo.desc}${me.role === 'lord' && (r.mode === 'id5' || r.mode === 'id8') ? '（主公体力上限 +1）' : ''}`
      : '等待各位玩家选将…';

    els.heroPickGrid.innerHTML = '';
    if (me && !me.picked && Array.isArray(me.pickChoices)) {
      me.pickChoices.forEach((gid) => {
        const g = GENERAL_MAP[gid];
        if (!g) return;
        const fac = FACTIONS[g.faction];
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `pick-hero-card fac-${g.faction}`;
        card.innerHTML = `
          <div class="ph-art-box">
            <img class="ph-portrait" src="/assets/sgs/generals/${g.id}.jpg" alt="${escapeHtml(g.name)}" />
            <div class="ph-art-scrim"></div>
            <div class="ph-top-bar">
              <span class="faction-crest" style="background:${fac.color}">${fac.name}</span>
              ${renderHpMagatama(g.hp, g.hp)}
            </div>
            <div class="ph-nameplate">
              <span class="ph-title">${g.title}</span>
              <span class="ph-name">${g.name}</span>
            </div>
          </div>
          <div class="ph-skills-scroll">
            ${g.skills.map((sk) => `<div class="ph-skill"><strong>【${sk.name}】</strong>${sk.desc}</div>`).join('')}
          </div>
        `;
        card.addEventListener('click', () => sendMsg({ type: 'sgs_pick_hero', generalId: gid }));
        els.heroPickGrid.appendChild(card);
      });
    } else {
      els.heroPickGrid.innerHTML = '<div class="ov-sub">已选将，等待其他玩家完成点将…</div>';
    }
  }

  if (r.phase === 'finished') {
    els.goTitle.textContent = r.winnerTeam ? `${ROLES[r.winnerTeam]?.name || ''}阵营获胜！` : '战局结束';
    els.goSub.textContent = r.winnerText || '';
    els.goSummary.innerHTML = r.seats
      .filter(Boolean)
      .map((s) => `<span class="ov-seat-chip">${s.generalName || ''}（${escapeHtml(s.name)} · ${ROLES[s.role]?.name || ''} · ${s.alive ? '存活' : '阵亡'}）</span>`)
      .join('');
    els.btnRematch.classList.toggle('hidden', !r.isHost);
  }
}

function renderBattleLog() {
  const logs = state.room?.logs || [];
  els.battleLog.innerHTML = logs.map((l) => `<div class="log-line">${escapeHtml(l.text)}</div>`).join('');
  els.battleLog.scrollTop = els.battleLog.scrollHeight;
}

function renderChat(messages) {
  els.chatMessages.innerHTML = messages
    .map((m) =>
      m.type === 'system'
        ? `<div class="chat-msg system">${escapeHtml(m.text)}</div>`
        : `<div class="chat-msg"><span class="chat-sender">${escapeHtml(m.sender)}:</span>${escapeHtml(m.text)}</div>`
    )
    .join('');
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function renderCodex(faction = 'all') {
  const list = faction === 'all' ? GENERALS : GENERALS.filter((g) => g.faction === faction);
  els.codexGrid.innerHTML = list
    .map((g) => {
      const fac = FACTIONS[g.faction];
      return `
        <div class="codex-item fac-${g.faction}">
          <div class="ph-art-box codex-art-box">
            <img class="ph-portrait" src="/assets/sgs/generals/${g.id}.jpg" alt="${escapeHtml(g.name)}" loading="lazy" />
            <div class="ph-art-scrim"></div>
            <div class="ph-top-bar">
              <span class="faction-crest" style="background:${fac.color}">${fac.name}</span>
              ${renderHpMagatama(g.hp, g.hp)}
            </div>
            <div class="ph-nameplate">
              <span class="ph-title">${g.title}</span>
              <span class="ph-name">${g.name}</span>
            </div>
          </div>
          <div class="ph-skills-scroll">
            ${g.skills.map((sk) => `<div class="ph-skill"><strong>【${sk.name}】</strong>${sk.desc}</div>`).join('')}
          </div>
        </div>`;
    })
    .join('');
}

function copyInviteLink() {
  if (!state.room?.code) return;
  const link = `${location.origin}/games/sgs/?room=${state.room.code}`;
  navigator.clipboard?.writeText(link).then(
    () => showToast(`已复制邀请链接（房号 ${state.room.code}）`),
    () => showToast(`房号：${state.room.code}`)
  );
}

// ================= INIT =================
function init() {
  els.inputNickname.value = localStorage.getItem('yayin_nickname') || pickRandomName();
  els.btnRandName.addEventListener('click', () => { els.inputNickname.value = pickRandomName(); });

  els.modeSeg.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.modeSeg.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.val;
      els.modeDesc.textContent = MODES[state.mode]?.desc || '';
    });
  });

  els.btnQuickSolo.addEventListener('click', () => {
    sendMsg({ type: 'sgs_create_room', name: getNickname(), mode: state.mode, autoStart: true });
  });
  els.btnCreateRoom.addEventListener('click', () => {
    sendMsg({ type: 'sgs_create_room', name: getNickname(), mode: state.mode, autoStart: false });
  });

  const doJoin = () => {
    const code = (els.inputRoomCode.value || state.inviteCode || '').trim().toUpperCase();
    if (code.length < 4) {
      els.lobbyHint.textContent = '请输入 6 位房号';
      els.lobbyHint.classList.add('error');
      return;
    }
    els.lobbyHint.textContent = '';
    els.lobbyHint.classList.remove('error');
    sendMsg({ type: 'sgs_join_room', roomCode: code, name: getNickname() });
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
  els.btnOvFill.addEventListener('click', () => sendMsg({ type: 'sgs_fill_bots' }));
  els.btnOvStart.addEventListener('click', () => sendMsg({ type: 'sgs_start_game' }));
  els.btnRematch.addEventListener('click', () => sendMsg({ type: 'sgs_rematch' }));

  const doLeave = () => {
    sendMsg({ type: 'sgs_leave_room' });
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url.toString());
  };
  els.btnLeave.addEventListener('click', doLeave);
  els.btnGoLeave.addEventListener('click', doLeave);

  document.querySelectorAll('.side-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.side-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.side-body').forEach((p) => p.classList.toggle('active', p.id === `tab-${btn.dataset.tab}`));
    });
  });

  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = (els.chatInput.value || '').trim();
    if (!text) return;
    sendMsg({ type: 'sgs_chat', text });
    els.chatInput.value = '';
  });
  document.querySelectorAll('.phrase-chip').forEach((chip) => {
    chip.addEventListener('click', () => sendMsg({ type: 'sgs_chat', text: chip.dataset.phrase }));
  });

  els.btnSound.classList.toggle('muted', sgsAudio.muted);
  els.btnSound.addEventListener('click', () => {
    const muted = sgsAudio.toggleMute();
    els.btnSound.classList.toggle('muted', muted);
    showToast(muted ? '音效已静音' : '音效已开启');
  });

  els.btnCodex.addEventListener('click', () => {
    renderCodex('all');
    els.codexModal.classList.remove('hidden');
  });
  els.btnCloseCodex.addEventListener('click', () => els.codexModal.classList.add('hidden'));
  els.codexModal.addEventListener('click', (e) => { if (e.target === els.codexModal) els.codexModal.classList.add('hidden'); });
  document.querySelectorAll('.codex-tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.codex-tab').forEach((b) => b.classList.remove('active'));
      t.classList.add('active');
      renderCodex(t.dataset.faction);
    });
  });

  els.btnRules.addEventListener('click', () => els.rulesModal.classList.remove('hidden'));
  els.btnCloseRules.addEventListener('click', () => els.rulesModal.classList.add('hidden'));
  els.rulesModal.addEventListener('click', (e) => { if (e.target === els.rulesModal) els.rulesModal.classList.add('hidden'); });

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
