import {
  countTiles,
  canWin,
  formatTileName,
  getDiscardTenpaiHints,
  indexToTile,
  isStandardWin,
  isSevenPairs,
  isThirteenOrphans,
} from './mahjong-engine.js';
import { buildTileFaceSvg } from './mahjong-tiles.js';

const byId = (id) => document.getElementById(id);
const seats = [
  { direction: 'south', wind: '东', name: '你', history: [8, 16], river: ['1s', '1s', '9m', '8p'] },
  { direction: 'west', wind: '南', name: '云川', history: [-4, -4], river: ['9p', '1p', '9s', '5p'], count: 10, melds: [{ type: 'peng', tiles: ['6m', '6m', '6m'] }] },
  { direction: 'north', wind: '西', name: '松月', history: [-2, -6], river: ['1p', '3m', '9m', '2s'], count: 13 },
  { direction: 'east', wind: '北', name: '望舒', history: [-2, -6], river: ['8s', '7s', '7m', '7z'], count: 13 },
];
const scoring = [
  { name: '自摸加番', detail: '自摸胡牌时，额外 +1 番。', icon: '✦' },
  { name: '门清加番', detail: '门前清胡牌时，额外 +1 番。', icon: '◇' },
  { name: '七对加番', detail: '七对或豪华七对，额外 +2 番。', icon: '⋮' },
  { name: '碰碰胡加番', detail: '碰碰胡额外 +1 番。', icon: '▤' },
  { name: '清一色加番', detail: '清一色额外 +2 番。', icon: '⬡' },
  { name: '杠上开花加番', detail: '杠上开花额外 +2 番。', icon: '✿' },
];
const demoAugments = {
  west: [
    { name: '同门双换', detail: '选 2 张同花色数牌，换成牌墙顶的 2 张牌。', icon: '⇄', type: 'active' },
    { name: '碰后换牌', detail: '每次碰牌后、出牌前，可以换一张暗手牌。', icon: '⟐' },
  ],
  north: [
    { name: '去幺择牌', detail: '选 1 张幺九牌或字牌，从牌墙顶 2 张中选 1 张换入。', icon: '⇄', type: 'active' },
    { name: '杠后择牌', detail: '开杠成立后，可以从牌墙尾 2 张中选 1 张补牌。', icon: '⟐' },
  ],
  east: [
    { name: '试摸', detail: '可以把本回合刚摸到的牌换成牌墙顶 1 张。', icon: '⇄', type: 'active' },
    { name: '碰后插队', detail: '其他玩家碰后出牌时，可以额外摸打一次。这张弃牌只允许胡。', icon: '⟐' },
  ],
};
const state = {
  hand: ['1m', '1m', '1m', '1m', '2m', '3m', '2p', '3p', '4p', '7p', '4s', '5s', '6s', '4m'],
  melds: [],
  flowers: ['1z'],
  wall: 66,
  latest: 'east',
  mode: 'discard',
  picked: -1,
  skillUses: 1,
  currentSeat: 0,
  won: false,
  busy: false,
  scoreCard: null,
  kongRefill: null,
  liveHexes: null,
  liveCity: null,
  liveEffect: null,
  serverState: null,
};

function tileMarkup(tile, { index, drawn, mark, selected, eligible, disabled, latest, refill } = {}) {
  const name = formatTileName(tile);
  const classes = ['tile', drawn && 'tile-drawn', eligible && 'tile-eligible', latest && 'tile-latest', refill && 'tile-refill'].filter(Boolean).join(' ');
  const label = name + (refill ? '，杠后补牌' : '') + (mark ? '，打出可听牌' : '');
  const content = buildTileFaceSvg(tile) + (mark ? '<span class="tile-mark">听</span>' : '') + (refill ? '<span class="tile-refill-mark" aria-hidden="true">补</span>' : '');
  if (index == null) return `<span class="${classes}" role="img" aria-label="${label}" title="${name}">${content}</span>`;
  return `<button type="button" class="${classes}" data-index="${index}" aria-label="${label}" aria-pressed="${selected}" ${disabled ? 'disabled' : ''}>${content}</button>`;
}

function meldMarkup({ type, tiles }) {
  const label = type === 'peng' ? '碰牌' : '杠牌';
  return `<div class="meld-group" role="group" aria-label="${label}">${tiles.map((tile) => tileMarkup(tile)).join('')}</div>`;
}

function renderTable() {
  byId('seats').innerHTML = seats.slice(1).map((seat) => {
    const { direction, name, count, melds = [] } = seat;
    return `
    <div class="seat seat-${direction}">
      <div class="seat-label">
        ${seatCard(seat)}
        <button class="corner-button rival-augments" type="button" data-augment-seat="${direction}" aria-label="查看${name}已选海克斯" aria-haspopup="dialog">海克斯</button>
      </div>
      <div class="rival-hand" role="group" aria-label="${name}的手牌">
        ${Array.from({ length: count }, (_, index) => (
          index === state.kongRefill?.oppositeIndex ||
          (state.liveEffect?.opponentSeat === seat.seatIdx && index === count - 1)
        )
          ? '<span class="tile tile-back tile-refill" role="img" aria-label="对家补入的暗手牌"><span class="tile-refill-mark" aria-hidden="true">补</span></span>'
          : '<span class="tile tile-back" aria-hidden="true"></span>').join('')}
        ${melds.map(meldMarkup).join('')}
      </div>
    </div>`;
  }).join('');
  byId('rivers').innerHTML = seats.map(({ direction, wind, river }) => `
    <div class="river river-${direction}" role="group" aria-label="${wind}家弃牌">
      ${river.map((tile, index) => {
        const latest = state.latest === direction && index === river.length - 1;
        return latest
          ? `<span class="river-latest">${tileMarkup(tile, { latest })}<span class="discard-marker" aria-label="最新弃牌">▼</span></span>`
          : tileMarkup(tile);
      }).join('')}
    </div>`).join('');
  byId('wall-count').textContent = state.wall;
  byId('wall-count').setAttribute('aria-label', `剩余 ${state.wall} 张`);
}

function signed(value) {
  return value > 0 ? `+${value}` : String(value);
}

function pointClass(value) {
  return value > 0 ? 'score-plus' : value < 0 ? 'score-minus' : '';
}

function totalScore({ history }) {
  return history.reduce((sum, value) => sum + value, 0);
}

function seatCard(seat) {
  const score = totalScore(seat);
  return `<button class="seat-card" type="button" data-score-seat aria-haspopup="dialog" aria-label="${seat.wind}家 ${seat.name}，累计积分 ${signed(score)}，查看历史积分">
    <span class="seat-wind">${seat.wind}</span>
    <span class="seat-info"><strong>${seat.name}${seat === seats[0] ? ' <small>庄</small>' : ''}</strong><span class="seat-score ${pointClass(score)}">${signed(score)}</span></span>
  </button>`;
}

function renderScores() {
  const totals = seats.map(totalScore);
  byId('your-seat').innerHTML = seatCard(seats[0]);
  const point = (value) => `<td class="${pointClass(value)}">${signed(value)}</td>`;
  byId('score-history').innerHTML = `
    <table class="history-table">
      <thead><tr><th scope="col">小局</th>${seats.map(({ name }) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
      <tbody>${[0, 1].map((round) => `<tr><th scope="row">第 ${round + 1} 小局</th>${seats.map(({ history }) => point(history[round])).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">累计</th>${totals.map(point).join('')}</tr></tfoot>
    </table>`;
}

function renderEffects() {
  byId('augment-count').textContent = state.liveHexes ? `${state.liveHexes.length} / 3` : state.scoreCard ? '3 / 3' : '2 / 3';
  byId('flowers').innerHTML = state.flowers.map((tile) => tileMarkup(tile)).join('') + `<span>花牌 +${state.flowers.length} 番</span>`;
}

function showOwnedAugments(seat) {
  const visibleHexes = state.liveHexes ? (seat === seats[0] ? state.liveHexes : seat.hexes || []) : null;
  const cards = visibleHexes
    ? visibleHexes.map((item) => ({
        name: item.name,
        detail: item.description || '本小局已生效。',
        icon: item.pool === 'active' ? '⇄' : item.pool === 'scoring' ? '✦' : '⟐',
        type: item.pool === 'active' ? 'active' : item.pool === 'scoring' ? 'score' : '',
      }))
    : [
        { name: '单张换牌', detail: `换一张暗手牌，剩余 ${state.skillUses} 次。`, icon: '⇄', type: 'active' },
        { name: '对家补杠', detail: '开杠后可从对家暗手抽 1 张，对家从牌墙尾补 1 张。', icon: '⟐' },
      ];
  if (!state.liveHexes && state.scoreCard) cards.push({ ...state.scoreCard, type: 'score' });
  const own = seat === seats[0];
  byId('owned-augments-title').textContent = own ? '我的海克斯' : `${seat.wind}家 · ${seat.name}的海克斯`;
  byId('augments-list').innerHTML = (own ? cards : demoAugments[seat.direction]).map(({ name, detail, icon, type = '' }) => `
    <div class="augment-row">
      <span class="augment-icon ${type}" aria-hidden="true">${icon}</span>
      <div><strong>${name}<span>${type === 'active' ? '主动' : type === 'score' ? '加番' : '被动'}</span></strong><small>${detail}</small></div>
    </div>`).join('');
  byId('owned-augments-dialog').showModal();
}

let feedTimer;

function clearFeed() {
  clearTimeout(feedTimer);
  byId('table-feed').replaceChildren();
}

function setFeed(source, message) {
  clearFeed();
  const prefix = document.createElement('strong');
  prefix.textContent = source;
  byId('table-feed').replaceChildren(prefix, document.createTextNode(` · ${message}`));
  feedTimer = setTimeout(clearFeed, 3200);
}

function getKongTile() {
  return state.hand.find((tile) => state.hand.filter((other) => other === tile).length === 4);
}

function describeRoutes(hand) {
  const counts = countTiles([...hand, ...state.melds.flatMap((meld) => meld.tiles)]);
  const routes = [{ label: '平胡', check: isStandardWin }];
  if (state.melds.length === 0) routes.push({ label: '七对', check: isSevenPairs }, { label: '十三幺', check: isThirteenOrphans });
  return routes.flatMap(({ label, check }) => {
    const waits = [];
    for (let i = 0; i < 34; i += 1) {
      const tile = indexToTile(i);
      if (!isWind(tile) && counts[i] < 4 && check([...hand, tile])) waits.push(tile);
    }
    return waits.length
      ? `<span class="wait-route"><b>${label}</b>${waits.map((tile) => tileMarkup(tile)).join('')}</span>`
      : [];
  }).join('');
}

function isWind(tile) {
  return /^[1-4]z$/.test(tile);
}

function renderHand() {
  const { hand, busy, mode } = state;
  const canPlay = state.currentSeat === 0;
  const hints = canPlay ? getDiscardTenpaiHints(hand, state.melds) : {};
  const canAct = canPlay && !busy && !state.won && (!state.serverState || (
    state.serverState.phase === 'playing' && state.serverState.turnPhase === 'discard' && !state.serverState.hex?.selection
  ));
  const handElement = byId('hand');
  const tileCount = state.melds.reduce((total, meld) => total + meld.tiles.length, hand.length);
  handElement.style.setProperty('--hand-slots', Math.max(14, tileCount));
  handElement.style.setProperty('--meld-count', state.melds.length);
  handElement.innerHTML =
    state.melds.map(meldMarkup).join('') +
    hand.map((tile, index) => tileMarkup(tile, {
      index,
      drawn: canPlay && index === hand.length - 1,
      refill: index === state.kongRefill?.ownIndex || (
        state.liveEffect?.ownTile && state.liveEffect.ownTile === tile &&
        state.hand.findIndex((candidate) => candidate === state.liveEffect.ownTile) === index
      ),
      mark: mode === 'discard' && hints[tile]?.some((wait) => !isWind(wait)),
      selected: state.picked === index,
      eligible: mode === 'swap' || (mode === 'kong' && tile === getKongTile()),
      disabled: mode === 'kong' || !canAct,
    })).join('');
  const activeHex = state.liveHexes?.find((item) => item.pool === 'active') || null;
  const activeLabel = activeHex?.name || '单张换牌';
  const activeIcon = activeHex?.id === 'three_peng_swap' ? '⇄' : '⇄';
  byId('use-skill').innerHTML = `<span class="active-skill-icon" aria-hidden="true">${activeIcon}</span><span>${activeLabel}</span><small id="skill-uses">${activeHex?.used ? '0' : state.skillUses} 次</small>`;
  byId('use-skill').disabled = !canAct || !state.skillUses;
  byId('use-skill').setAttribute('aria-pressed', String(mode === 'swap'));
  byId('skill-uses').textContent = `${state.skillUses} 次`;
  byId('kong').hidden = Boolean(state.serverState) || !getKongTile() || !canPlay;
  byId('kong').disabled = !canAct;
  byId('win').hidden = Boolean(state.serverState) || !canAct || mode !== 'discard' || !canWin(hand, state.melds);
  byId('choose-augment').disabled = busy || Boolean(state.scoreCard);
  byId('table').dataset.turn = state.won ? '' : seats[state.currentSeat]?.direction ?? '';
  updateSelection();
}

function renderLiveActions() {
  const container = byId('live-actions');
  const server = state.serverState;
  container.replaceChildren();
  container.hidden = !server || server.phase !== 'playing' || Boolean(server.hex?.selection);
  if (container.hidden) return;
  const actions = server.myActions;
  const addAction = (label, message, primary = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `action${primary ? ' action-primary' : ''}`;
    button.textContent = label;
    button.addEventListener('click', () => {
      container.querySelectorAll('button').forEach((control) => { control.disabled = true; });
      window.dispatchEvent(new CustomEvent('hex-action', { detail: message }));
    });
    container.append(button);
  };
  if (actions?.kind === 'claim' || actions?.kind === 'rob_kong') {
    const labels = { peng: '碰', gang: '杠', hu: '胡' };
    for (const option of actions.options) {
      addAction(labels[option], { type: 'hx_claim', action: option }, option === 'hu');
    }
    addAction('跳过', { type: 'hx_claim', action: 'pass' });
  }
  if (actions?.kind !== 'self' || state.mode !== 'discard') return;
  if (actions.canHu) addAction('自摸', { type: 'hx_self_hu' }, true);
  for (const gang of actions.gangs || []) {
    addAction(`${gang.type === 'bugang' ? '补杠' : '暗杠'} ${formatTileName(gang.tile)}`, {
      type: 'hx_self_gang', tile: gang.tile, gangType: gang.type,
    });
  }
  const tile = state.hand[state.picked];
  if (!tile) return;
  if (actions.flowers?.includes(tile)) {
    addAction('补花', { type: 'hx_replace_flower', tile }, true);
  }
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.className = 'action';
  discard.textContent = '打出';
  discard.addEventListener('click', () => discardTile(state.picked));
  container.append(discard);
}

function updateSelection() {
  const { hand, picked, busy, mode } = state;
  const canPlay = state.currentSeat === 0;
  for (const button of byId('hand').querySelectorAll('button[data-index]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.index) === picked));
  }
  byId('confirm-swap').hidden = mode !== 'swap';
  byId('confirm-swap').disabled = busy || !canPlay || picked < 0;
  const hint = byId('hand-hint');
  const waitHint = byId('wait-hint');
  const waits = canPlay && !busy && mode === 'discard' && picked >= 0
    ? describeRoutes(hand.filter((_, index) => index !== picked))
    : '';
  waitHint.innerHTML = waits ? '<strong>打出后听牌</strong>' + waits : '';
  waitHint.hidden = !waits;
  if (busy) hint.textContent = '正在处理杠后补牌';
  else if (state.won) hint.textContent = '本局已结束';
  else if (mode === 'swap') hint.textContent = '海克斯「单张换牌」· 选择一张暗手牌';
  else if (mode === 'kong') hint.textContent = '暗杠 · 高亮的四张牌将组成一杠';
  else if (state.serverState?.hex?.selection) hint.textContent = '等待全桌完成海克斯选择';
  else if (['claim', 'rob_kong'].includes(state.serverState?.myActions?.kind)) hint.textContent = '请选择碰、杠、胡或跳过';
  else if (['claim', 'rob_kong'].includes(state.serverState?.turnPhase)) hint.textContent = '等待其他玩家响应';
  else if (state.serverState?.turnPhase === 'advancing') hint.textContent = '等待下家摸牌';
  else if (state.serverState && !canPlay) hint.textContent = `等待${seats[state.currentSeat]?.wind || ''}家出牌`;
  else if (!canPlay) hint.textContent = `已打出${formatTileName(seats[0].river.at(-1))} · 等待下家`;
  else if (picked >= 0) hint.textContent = '';
  else hint.innerHTML = '<b>轮到你</b><span>单击选牌 · 双击出牌</span>';
  renderLiveActions();
}

function addFlower(tile) {
  state.flowers.push(tile);
  state.wall -= 1;
  renderEffects();
  renderTable();
  setFeed('城邦「风牌补花」', `${formatTileName(tile)}风已亮花，花牌 +1 番`);
}

// Keep the hand buttons mounted during selection so both taps target the same tile.
let lastTap = null;
byId('hand').addEventListener('click', (event) => {
  const tile = event.target.closest('button[data-index]');
  if (!tile || tile.disabled || state.busy || state.currentSeat !== 0) return;
  const index = Number(tile.dataset.index);
  const now = performance.now();
  const isDoubleTap = lastTap?.tile === tile && now - lastTap.at <= 420;
  const keyboardConfirm = event.detail === 0 && state.picked === index;
  if (state.mode === 'discard' && (isDoubleTap || keyboardConfirm)) {
    discardTile(index);
    return;
  }
  lastTap = state.mode === 'discard' && event.detail !== 0 ? { tile, at: now } : null;
  state.picked = index;
  updateSelection();
});

byId('use-skill').addEventListener('click', () => {
  const activeHex = state.liveHexes?.find((item) => item.pool === 'active');
  if (activeHex && activeHex.id !== 'single_swap') {
    setFeed(`海克斯「${activeHex.name}」`, '效果按钮已显示，具体操作规则正在接入');
    return;
  }
  state.mode = state.mode === 'swap' ? 'discard' : 'swap';
  state.picked = -1;
  renderHand();
});

byId('confirm-swap').addEventListener('click', () => {
  const tile = state.hand[state.picked];
  if (!tile || state.busy || state.currentSeat !== 0 || state.mode !== 'swap' || !state.skillUses) return;
  if (state.serverState) {
    window.dispatchEvent(new CustomEvent('hex-action', { detail: { type: 'hx_use_hex', hexId: 'single_swap', tile } }));
    return;
  }
  state.hand[state.picked] = '8p';
  if (state.kongRefill?.ownIndex === state.picked) state.kongRefill.ownIndex = null;
  state.skillUses -= 1;
  state.mode = 'discard';
  state.picked = -1;
  renderEffects();
  setFeed('海克斯「单张换牌」', `已将${formatTileName(tile)}换成八筒`);
  renderHand();
});

function discardTile(index) {
  const tileToDiscard = state.hand[index];
  if (!tileToDiscard) return;
  if (state.serverState && (state.serverState.phase !== 'playing' || state.serverState.turnPhase !== 'discard' ||
      state.serverState.currentSeat !== state.serverState.mySeatIdx || state.serverState.hex?.selection)) return;
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hex-discard', { detail: { tile: tileToDiscard } }));
  }
  if (state.serverState) {
    state.picked = -1;
    lastTap = null;
    return;
  }
  const [tile] = state.hand.splice(index, 1);
  seats[0].river.push(tile);
  state.latest = 'south';
  state.currentSeat = 3;
  state.picked = -1;
  state.kongRefill = null;
  lastTap = null;
  renderTable();
  clearFeed();
  renderHand();
}

byId('win').addEventListener('click', () => {
  if (state.currentSeat !== 0 || state.busy || state.mode !== 'discard' || !canWin(state.hand, state.melds)) return;
  state.won = true;
  state.currentSeat = null;
  state.picked = -1;
  state.kongRefill = null;
  renderTable();
  setFeed('东家自摸', '胡牌');
  renderHand();
});

function startCountdown(seconds, onTick, onExpire) {
  const deadline = Date.now() + seconds * 1000;
  onTick(seconds);
  const timer = setInterval(() => {
    const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    onTick(remaining);
    if (remaining === 0) {
      clearInterval(timer);
      onExpire();
    }
  }, 200);
  return () => clearInterval(timer);
}

const augmentDialog = byId('augment-dialog');
let cancelAugmentTimer;
let candidates = [];
let selectedCard = -1;

function chooseScoreCard(index) {
  if (state.serverState || !candidates[index]) return;
  state.scoreCard = candidates[index];
  byId('round-label').textContent = '第 5 轮';
  byId('choose-augment').textContent = '已选加番海克斯';
  setFeed(`海克斯「${state.scoreCard.name}」`, '已选取，胡牌时按条件结算');
  renderEffects();
  renderHand();
  augmentDialog.close();
}

byId('choose-augment').addEventListener('click', () => {
  const pool = scoring.slice();
  candidates = Array.from({ length: 3 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  selectedCard = -1;
  byId('confirm-augment').disabled = true;
  byId('augment-choices').innerHTML = candidates.map(({ icon, name, detail }, i) => `
    <button type="button" class="choice" data-card="${i}" aria-pressed="false">
      <span class="augment-icon score" aria-hidden="true">${icon}</span><strong>${name}</strong><small>${detail}</small>
    </button>`).join('');
  augmentDialog.showModal();
  cancelAugmentTimer = startCountdown(20, (seconds) => {
    byId('augment-time').textContent = `${seconds} 秒`;
  }, () => chooseScoreCard(Math.floor(Math.random() * candidates.length)));
});
byId('augment-choices').addEventListener('click', (event) => {
  const option = event.target.closest('button[data-card]');
  if (!option) return;
  selectedCard = Number(option.dataset.card);
  for (const button of byId('augment-choices').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button === option));
  }
  byId('confirm-augment').disabled = false;
});
byId('confirm-augment').addEventListener('click', () => chooseScoreCard(selectedCard));
augmentDialog.addEventListener('close', () => cancelAugmentTimer?.());
byId('show-city').addEventListener('click', () => byId('city-dialog').showModal());
byId('table').addEventListener('click', (event) => {
  if (event.target.closest('[data-score-seat]')) byId('scores-dialog').showModal();
  const button = event.target.closest('[data-augment-seat]');
  if (button) showOwnedAugments(seats.find(({ direction }) => direction === button.dataset.augmentSeat));
});

const kongDialog = byId('kong-dialog');
const oppositeDialog = byId('opposite-dialog');
let cancelKongTimer;

byId('kong').addEventListener('click', () => {
  state.mode = 'kong';
  state.picked = -1;
  renderHand();
  kongDialog.showModal();
  cancelKongTimer = startCountdown(5, (seconds) => {
    byId('kong-time').textContent = `${seconds} 秒后普通补牌`;
  }, () => finishKong(false));
});
byId('skip-kong').addEventListener('click', () => finishKong(false));
byId('confirm-kong').addEventListener('click', () => finishKong(true));
byId('opposite-preview').addEventListener('click', () => {
  cancelKongTimer?.();
  kongDialog.close();
  byId('lost-tile').innerHTML = tileMarkup('7p', { latest: true });
  byId('replacement-tile').innerHTML = tileMarkup('8m', { refill: true });
  oppositeDialog.showModal();
  const options = { duration: 470, fill: 'both', easing: 'ease-out' };
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    byId('lost-tile').animate([{ transform: 'translateY(0)' }, { transform: 'translate(23px, -12px) rotate(-9deg)', opacity: .45 }], options);
    byId('replacement-tile').animate([{ transform: 'translate(-22px, -12px) rotate(9deg)', opacity: .12 }, { transform: 'translateY(0)', opacity: 1 }], { ...options, delay: 330 });
  }
});
kongDialog.addEventListener('close', () => {
  cancelKongTimer?.();
  if (state.mode === 'kong') {
    state.mode = 'discard';
    renderHand();
  }
});

async function moveTile(source, destination, tile) {
  if (!source || !destination || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const start = source.getBoundingClientRect();
  const end = destination.getBoundingClientRect();
  const display = document.createElement('div');
  display.className = 'transfer';
  display.innerHTML = tile ? tileMarkup(tile) : '<span class="tile tile-back"></span>';
  display.style.left = `${start.left + start.width / 2 - 11}px`;
  display.style.top = `${start.top + start.height / 2 - 13}px`;
  display.setAttribute('aria-hidden', 'true');
  document.body.append(display);
  try {
    await display.animate([
      { transform: 'translate(0, 0) scale(.76)', opacity: .7 },
      { transform: `translate(${(end.left - start.left) * .44}px, ${(end.top - start.top) * .42 - 23}px) rotate(-9deg) scale(1.18)`, opacity: 1, offset: .5 },
      { transform: `translate(${end.left + end.width / 2 - start.left - start.width / 2}px, ${end.top + end.height / 2 - start.top - start.height / 2}px) scale(.93)`, opacity: .85 },
    ], { duration: 470, easing: 'ease-in-out' }).finished;
  } finally {
    display.remove();
  }
}

async function finishKong(usePassive) {
  const tile = getKongTile();
  if (!tile || state.busy) return;
  const refillIndex = state.kongRefill?.ownIndex;
  if (refillIndex != null) {
    state.kongRefill.ownIndex = state.hand[refillIndex] === tile
      ? null
      : state.hand.slice(0, refillIndex).filter((value) => value !== tile).length;
  }
  state.busy = true;
  state.mode = 'discard';
  kongDialog.close();
  state.melds.push({ type: 'angang', tiles: Array(4).fill(tile) });
  state.hand = state.hand.filter((value) => value !== tile);
  renderHand();
  if (usePassive) {
    setFeed('海克斯「对家补杠」', '从西家抽牌，西家将补一张牌');
    const oppositeIndex = 6;
    const oppositeTile = document.querySelectorAll('.seat-north .rival-hand > .tile-back')[oppositeIndex];
    oppositeTile.classList.add('tile-highlight');
    await moveTile(oppositeTile, byId('hand'), '7p');
    oppositeTile.classList.add('tile-in-transit');
    await moveTile(byId('wall-count'), oppositeTile);
    state.kongRefill = { ownIndex: state.hand.length, oppositeIndex };
    state.wall -= 1;
    state.hand.push('7p');
    setFeed('海克斯「对家补杠」', '你抽到七筒，西家已从牌墙尾补牌');
  } else {
    await moveTile(byId('wall-count'), byId('hand'), '4z');
    addFlower('4z');
    await moveTile(byId('wall-count'), byId('hand'), '6p');
    state.wall -= 1;
    state.hand.push('6p');
  }
  state.busy = false;
  renderTable();
  renderHand();
}

function applyServerState(serverState) {
  state.serverState = serverState;
  state.mode = 'discard';
  state.picked = -1;
  state.won = serverState.phase === 'finished';
  lastTap = null;
  const liveSeats = serverState.seats || [];
  const mySeatIdx = Math.max(0, serverState.mySeatIdx);
  seats.forEach((seat, index) => {
    const seatIdx = (mySeatIdx + index) % 4;
    const remote = liveSeats[seatIdx];
    if (!remote) return;
    seat.seatIdx = seatIdx;
    seat.name = remote.name;
    seat.wind = remote.wind;
    seat.score = remote.score;
    seat.count = remote.handCount;
    seat.river = (remote.discards || []).map((discard) => discard.tile || discard);
    seat.melds = remote.melds || [];
    seat.history = [remote.score || 0, 0];
  });
  const mine = liveSeats[serverState.mySeatIdx];
  if (mine?.hand) {
    state.hand = mine.hand.slice();
    state.melds = mine.melds || [];
    state.liveHexes = mine.hexes || [];
    state.flowers = mine.flowers || [];
    const activeHex = state.liveHexes.find((item) => item.pool === 'active');
    state.skillUses = activeHex && !activeHex.used ? 1 : 0;
  }
  state.currentSeat = (serverState.currentSeat - mySeatIdx + 4) % 4;
  state.latest = serverState.lastDiscard
    ? seats[(serverState.lastDiscard.seatIdx - mySeatIdx + 4) % 4].direction
    : null;
  state.wall = serverState.wallCount;
  state.liveCity = serverState.hex?.city || null;
  const effect = serverState.hexEffect;
  state.liveEffect = effect?.effect === 'kong_draw_opponent'
    ? {
        ...effect,
        ownTile: effect.seatIdx === serverState.mySeatIdx
          ? effect.stolenTile
          : effect.opponentSeat === serverState.mySeatIdx
            ? effect.replacementTile
            : null,
      }
    : null;
  if (state.liveCity?.name) byId('city-name').textContent = state.liveCity.name;
  byId('choose-augment').hidden = true;
  byId('round-label').textContent = `第 ${serverState.hex?.turnCount || 1} 次摸牌`;
  renderTable();
  renderScores();
  renderEffects();
  renderHand();
}

renderTable();
renderScores();
renderEffects();
renderHand();

if (typeof window !== 'undefined') {
  window.hexPreview = {
    applyServerState,
    setFeed,
    byId,
    getState: () => state,
  };
}
