import { RANK_LABELS, SUIT_SYMBOLS } from './ddz-engine.js';

const SUIT_IS_RED = new Set(['H', 'D']);

/**
 * 构建经典斗地主纸牌 DOM 元素（支持大小王、底牌小尺寸、手牌大尺寸、牌背）
 */
export function createDdzCard(card, { size = 'md', faceDown = false, selected = false, isLandlord = false } = {}) {
  const el = document.createElement('div');
  el.className = `ddz-card ddz-card-${size}`;
  if (selected) el.classList.add('selected');

  if (faceDown || !card) {
    el.classList.add('face-down');
    const pat = document.createElement('div');
    pat.className = 'ddz-back-pattern';
    const mark = document.createElement('span');
    mark.className = 'ddz-back-mark';
    mark.textContent = '牌';
    pat.appendChild(mark);
    el.appendChild(pat);
    return el;
  }

  el.dataset.cardId = card.id;
  if (isLandlord) el.classList.add('landlord-mark');

  // 大王 / 小王
  if (card.r === 16 || card.r === 17) {
    const isBig = card.r === 17;
    el.classList.add(isBig ? 'joker-big' : 'joker-small');

    const corner = document.createElement('div');
    corner.className = 'dc-joker-col';
    for (const ch of (isBig ? ['大', '王'] : ['小', '王'])) {
      const sp = document.createElement('span');
      sp.textContent = ch;
      corner.appendChild(sp);
    }

    const center = document.createElement('div');
    center.className = 'dc-joker-emblem';
    center.innerHTML = isBig
      ? `<svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true"><path d="M5 26 L9 11 L18 18 L27 11 L31 26 Z" fill="#d9a12b" stroke="#8f1d21" stroke-width="1.5" stroke-linejoin="round"/><circle cx="9" cy="9" r="2.2" fill="#c72c2a"/><circle cx="18" cy="6" r="2.4" fill="#c72c2a"/><circle cx="27" cy="9" r="2.2" fill="#c72c2a"/><rect x="6" y="25" width="24" height="4" rx="1.5" fill="#b82c26"/></svg>`
      : `<svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true"><path d="M18 6 L28 19 L18 30 L8 19 Z" fill="#2c7a56" stroke="#183f2d" stroke-width="1.5"/><circle cx="18" cy="18" r="4" fill="#f2d282"/></svg>`;

    el.append(corner, center);
    return el;
  }

  const isRed = SUIT_IS_RED.has(card.s);
  el.classList.add(isRed ? 'suit-red' : 'suit-black');

  const rankText = RANK_LABELS[card.r] || String(card.r);
  const suitText = SUIT_SYMBOLS[card.s] || '';

  const top = document.createElement('div');
  top.className = 'dc-corner top';
  const r1 = document.createElement('span');
  r1.className = 'dc-rank';
  r1.textContent = rankText;
  const s1 = document.createElement('span');
  s1.className = 'dc-suit';
  s1.textContent = suitText;
  top.append(r1, s1);

  const center = document.createElement('div');
  center.className = 'dc-center';
  if (card.r >= 11 && card.r <= 13) {
    center.classList.add('dc-court');
    const glyph = document.createElement('span');
    glyph.textContent = rankText;
    const sub = document.createElement('small');
    sub.textContent = suitText;
    center.append(glyph, sub);
  } else {
    center.textContent = suitText;
  }

  el.append(top, center);
  return el;
}
