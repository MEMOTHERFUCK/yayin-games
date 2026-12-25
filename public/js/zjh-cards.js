import { SUIT_SYMBOLS, SUIT_COLORS, RANK_LABELS } from './zjh-engine.js';

export function createPlayingCard(
  card,
  { size = 'md', faceDown = false, flipped = false, dealIn = false, delayMs = 0 } = {}
) {
  const el = document.createElement('div');
  el.className = `zjh-card zjh-card-${size}`;
  if (dealIn) {
    el.classList.add('card-deal-in');
    if (delayMs > 0) el.style.animationDelay = `${delayMs}ms`;
  }
  if (faceDown || !card) {
    el.classList.add('face-down');
    const inner = document.createElement('div');
    inner.className = 'card-back-pattern';
    inner.innerHTML = `<span class="back-emblem">金</span>`;
    el.appendChild(inner);
    return el;
  }

  const color = SUIT_COLORS[card.s] || 'black';
  const suitSym = SUIT_SYMBOLS[card.s] || '';
  const rankLbl = RANK_LABELS[card.r] || String(card.r);
  el.classList.add(color === 'red' ? 'suit-red' : 'suit-black');
  if (flipped) {
    el.classList.add('card-flip-in');
    if (delayMs > 0) el.style.animationDelay = `${delayMs}ms`;
  }

  const topCorner = document.createElement('div');
  topCorner.className = 'card-corner top';
  topCorner.innerHTML = `<span class="c-rank">${rankLbl}</span><span class="c-suit">${suitSym}</span>`;

  const center = document.createElement('div');
  center.className = 'card-center-pip';
  center.textContent = card.r === 11 ? 'J' : card.r === 12 ? 'Q' : card.r === 13 ? 'K' : suitSym;
  if (card.r >= 11 && card.r <= 13) {
    const face = document.createElement('div');
    face.className = 'card-court-badge';
    face.innerHTML = `<span>${rankLbl}</span><small>${suitSym}</small>`;
    center.textContent = '';
    center.appendChild(face);
  }

  const botCorner = document.createElement('div');
  botCorner.className = 'card-corner bottom';
  botCorner.innerHTML = `<span class="c-rank">${rankLbl}</span><span class="c-suit">${suitSym}</span>`;

  el.append(topCorner, center, botCorner);
  return el;
}
