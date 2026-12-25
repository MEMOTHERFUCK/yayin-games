import { parseTile, HONOR_LABELS } from './mahjong-engine.js';

const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

const DOT_LAYOUTS = {
  1: [[50, 50, 25, '#b83b2a']],
  2: [[50, 28, 16, '#2b6f55'], [50, 72, 16, '#2b6f55']],
  3: [[26, 24, 13, '#2b5f8c'], [50, 50, 13, '#b83b2a'], [74, 76, 13, '#2b6f55']],
  4: [[30, 28, 14, '#2b5f8c'], [70, 28, 14, '#2b6f55'], [30, 72, 14, '#2b6f55'], [70, 72, 14, '#2b5f8c']],
  5: [[27, 25, 12.5, '#2b5f8c'], [73, 25, 12.5, '#2b6f55'], [50, 50, 13, '#b83b2a'], [27, 75, 12.5, '#2b6f55'], [73, 75, 12.5, '#2b5f8c']],
  6: [[31, 24, 12.5, '#2b6f55'], [69, 24, 12.5, '#2b6f55'], [31, 52, 12.5, '#b83b2a'], [69, 52, 12.5, '#b83b2a'], [31, 78, 12.5, '#b83b2a'], [69, 78, 12.5, '#b83b2a']],
  7: [[24, 21, 10.5, '#2b6f55'], [50, 29, 10.5, '#2b6f55'], [76, 37, 10.5, '#2b6f55'], [31, 59, 11.5, '#b83b2a'], [69, 59, 11.5, '#b83b2a'], [31, 83, 11.5, '#b83b2a'], [69, 83, 11.5, '#b83b2a']],
  8: [[32, 20, 10.5, '#2b5f8c'], [68, 20, 10.5, '#2b5f8c'], [32, 40, 10.5, '#2b5f8c'], [68, 40, 10.5, '#2b5f8c'], [32, 60, 10.5, '#2b5f8c'], [68, 60, 10.5, '#2b5f8c'], [32, 80, 10.5, '#2b5f8c'], [68, 80, 10.5, '#2b5f8c']],
  9: [[22, 22, 11, '#2b5f8c'], [50, 22, 11, '#2b5f8c'], [78, 22, 11, '#2b5f8c'], [22, 50, 11, '#b83b2a'], [50, 50, 11, '#b83b2a'], [78, 50, 11, '#b83b2a'], [22, 78, 11, '#2b6f55'], [50, 78, 11, '#2b6f55'], [78, 78, 11, '#2b6f55']],
};

function drawBambooStick(x, y, h, color) {
  const w = 11.2;
  const r = 4.2;
  return `<g transform="translate(${x},${y})">
    <rect x="${-w / 2 + 0.8}" y="${-h / 2 + 1.2}" width="${w}" height="${h}" rx="${r}" fill="rgba(25,35,28,0.16)"/>
    <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>
    <rect x="${-w / 2 + 1.4}" y="${-h / 2 + 2.2}" width="${w - 2.8}" height="3.2" rx="1.6" fill="rgba(255,255,255,0.48)"/>
    <line x1="${-w / 2 - 0.9}" y1="0" x2="${w / 2 + 0.9}" y2="0" stroke="#fffdf7" stroke-width="2.1"/>
    <circle cx="0" cy="${h * 0.25}" r="1.4" fill="rgba(255,255,255,0.32)"/>
  </g>`;
}

const BAMBOO_LAYOUTS = {
  2: [[50, 31, 30, '#237052'], [50, 69, 30, '#237052']],
  3: [[50, 29, 28, '#237052'], [30, 69, 28, '#237052'], [70, 69, 28, '#237052']],
  4: [[30, 30, 29, '#235e94'], [70, 30, 29, '#237052'], [30, 70, 29, '#237052'], [70, 70, 29, '#235e94']],
  5: [[26, 28, 27, '#237052'], [74, 28, 27, '#235e94'], [50, 50, 27, '#c03728'], [26, 72, 27, '#235e94'], [74, 72, 27, '#237052']],
  6: [[28, 30, 28, '#237052'], [50, 30, 28, '#237052'], [72, 30, 28, '#237052'], [28, 70, 28, '#237052'], [50, 70, 28, '#237052'], [72, 70, 28, '#237052']],
  7: [[50, 22, 22, '#c03728'], [28, 50, 22, '#237052'], [50, 50, 22, '#235e94'], [72, 50, 22, '#237052'], [28, 78, 22, '#237052'], [50, 78, 22, '#235e94'], [72, 78, 22, '#237052']],
  8: [[24, 28, 24, '#237052'], [50, 28, 24, '#237052'], [76, 28, 24, '#237052'], [38, 50, 21, '#235e94'], [62, 50, 21, '#235e94'], [24, 72, 24, '#237052'], [50, 72, 24, '#237052'], [76, 72, 24, '#237052']],
  9: [[25, 22, 21, '#237052'], [50, 22, 21, '#c03728'], [75, 22, 21, '#235e94'], [25, 50, 21, '#237052'], [50, 50, 21, '#c03728'], [75, 50, 21, '#235e94'], [25, 78, 21, '#237052'], [50, 78, 21, '#c03728'], [75, 78, 21, '#235e94']],
};

export function buildTileFaceSvg(tile) {
  const p = parseTile(tile);
  if (!p) return '';

  if (p.suit === 'm') {
    return `<svg viewBox="0 0 100 100" class="mj-tile-svg" aria-hidden="true">
      <text x="51" y="43.5" text-anchor="middle" font-family="'Noto Serif SC',serif" font-size="40" font-weight="900" fill="rgba(25,20,15,0.16)">${CN_NUM[p.rank]}</text>
      <text x="50" y="42" text-anchor="middle" font-family="'Noto Serif SC',serif" font-size="40" font-weight="900" fill="#1b1f24">${CN_NUM[p.rank]}</text>
      <text x="51" y="85.5" text-anchor="middle" font-family="'Noto Serif SC',serif" font-size="39" font-weight="900" fill="rgba(120,24,18,0.18)">萬</text>
      <text x="50" y="84" text-anchor="middle" font-family="'Noto Serif SC',serif" font-size="39" font-weight="900" fill="#be3324">萬</text>
    </svg>`;
  }

  if (p.suit === 'p') {
    const dots = DOT_LAYOUTS[p.rank] || [];
    const inner = dots
      .map(([cx, cy, r, col]) => {
        if (p.rank === 1) {
          return `<circle cx="50" cy="51.5" r="35" fill="rgba(20,30,25,0.16)"/>
            <circle cx="${cx}" cy="${cy}" r="35" fill="#fdfaf2" stroke="#226e50" stroke-width="5.2"/>
            <circle cx="${cx}" cy="${cy}" r="28" fill="none" stroke="#d9a648" stroke-width="2" stroke-dasharray="3.5 3.2"/>
            <circle cx="${cx}" cy="${cy}" r="22" fill="#be3324"/>
            <circle cx="${cx}" cy="${cy}" r="13" fill="none" stroke="#fffdf7" stroke-width="2.6" stroke-dasharray="4 3"/>
            <circle cx="${cx}" cy="${cy}" r="6" fill="#f7d278"/>
            <circle cx="${cx - 2}" cy="${cy - 2}" r="2" fill="#fffdf7"/>`;
        }
        return `<circle cx="${cx + 0.8}" cy="${cy + 1.2}" r="${r}" fill="rgba(20,24,20,0.18)"/>
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/>
          <circle cx="${cx}" cy="${cy}" r="${r * 0.56}" fill="none" stroke="#fffdf7" stroke-width="2.1"/>
          <circle cx="${cx}" cy="${cy}" r="${r * 0.22}" fill="#fffdf7"/>
          <circle cx="${cx - r * 0.24}" cy="${cy - r * 0.28}" r="${r * 0.14}" fill="rgba(255,255,255,0.55)"/>`;
      })
      .join('');
    return `<svg viewBox="0 0 100 100" class="mj-tile-svg" aria-hidden="true">${inner}</svg>`;
  }

  if (p.suit === 's') {
    if (p.rank === 1) {
      // Ornate emerald, crimson & gold bird medallion for 一条
      return `<svg viewBox="0 0 100 100" class="mj-tile-svg" aria-hidden="true">
        <circle cx="50" cy="51.5" r="35" fill="rgba(18,38,28,0.15)"/>
        <circle cx="50" cy="50" r="35" fill="#edf5ef" stroke="#226e50" stroke-width="3.2"/>
        <circle cx="50" cy="50" r="29" fill="none" stroke="#d9a648" stroke-width="1.6" stroke-dasharray="4 3"/>
        <path d="M28 66 Q50 82 72 64 Q60 66 50 56 Q38 64 28 66 Z" fill="#1b5940"/>
        <path d="M50 20 C64 20, 69 34, 58 46 C73 48, 77 66, 56 76 C44 82, 29 74, 31 58 C33 45, 44 41, 46 35 C39 35, 35 29, 39 24 Z" fill="#237052"/>
        <path d="M40 28 C37 22, 43 17, 48 21" fill="none" stroke="#be3324" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="48" cy="30" r="3.4" fill="#fffdf7"/>
        <circle cx="48.5" cy="30" r="1.5" fill="#1b1f24"/>
        <path d="M58 44 L74 39 L66 51 Z" fill="#c03728"/>
        <path d="M35 61 Q48 54 61 65" fill="none" stroke="#e4b24e" stroke-width="3.4" stroke-linecap="round"/>
        <circle cx="44" cy="70" r="2.2" fill="#e4b24e"/>
        <circle cx="55" cy="70" r="2.2" fill="#c03728"/>
      </svg>`;
    }
    const sticks = BAMBOO_LAYOUTS[p.rank] || [];
    const body = sticks.map(([x, y, h, col]) => drawBambooStick(x, y, h, col)).join('');
    return `<svg viewBox="0 0 100 100" class="mj-tile-svg" aria-hidden="true">${body}</svg>`;
  }

  // Honors (风箭)
  if (tile === '7z') {
    // Carved jade-sapphire 白板 frame
    return `<svg viewBox="0 0 100 100" class="mj-tile-svg" aria-hidden="true">
      <rect x="20" y="17.5" width="60" height="68" rx="7" fill="rgba(25,45,70,0.12)"/>
      <rect x="19" y="15" width="62" height="70" rx="7" fill="#fafcff" stroke="#265a8a" stroke-width="5.2"/>
      <rect x="28" y="24" width="44" height="52" rx="3.5" fill="none" stroke="#4780b4" stroke-width="2" stroke-dasharray="6 4"/>
      <circle cx="24" cy="20" r="1.8" fill="#d9a648"/>
      <circle cx="76" cy="20" r="1.8" fill="#d9a648"/>
      <circle cx="24" cy="80" r="1.8" fill="#d9a648"/>
      <circle cx="76" cy="80" r="1.8" fill="#d9a648"/>
    </svg>`;
  }

  const label = HONOR_LABELS[tile] || tile;
  const color = tile === '5z' ? '#be3324' : tile === '6z' ? '#1e6e4d' : '#1b1d21';
  const shadow = tile === '5z' ? 'rgba(130,24,18,0.22)' : tile === '6z' ? 'rgba(20,76,50,0.2)' : 'rgba(20,20,20,0.18)';
  const accentRing = tile === '5z'
    ? `<rect x="12" y="12" width="76" height="76" rx="10" fill="none" stroke="rgba(190,51,36,0.16)" stroke-width="2"/>`
    : tile === '6z'
      ? `<rect x="12" y="12" width="76" height="76" rx="10" fill="none" stroke="rgba(30,110,77,0.16)" stroke-width="2"/>`
      : '';
  return `<svg viewBox="0 0 100 100" class="mj-tile-svg" aria-hidden="true">
    ${accentRing}
    <text x="51.4" y="68" text-anchor="middle" font-family="'Noto Serif SC',serif" font-size="62" font-weight="900" fill="${shadow}">${label}</text>
    <text x="50" y="66" text-anchor="middle" font-family="'Noto Serif SC',serif" font-size="62" font-weight="900" fill="${color}">${label}</text>
  </svg>`;
}

export function createTileElement(tile, { size = 'md', faceDown = false, isSelected = false, isDrawn = false, isLastDiscard = false, isClaimed = false, tenpaiCount = 0 } = {}) {
  const el = document.createElement('div');
  el.className = `mj-tile mj-tile-${size}`;
  if (faceDown) {
    el.classList.add('mj-tile-back');
    return el;
  }
  el.dataset.tile = tile;
  if (isSelected) el.classList.add('selected');
  if (isDrawn) el.classList.add('drawn-gap');
  if (isLastDiscard) el.classList.add('last-discard');
  if (isClaimed) el.classList.add('claimed');
  el.innerHTML = buildTileFaceSvg(tile);

  if (tenpaiCount > 0) {
    const dot = document.createElement('span');
    dot.className = 'tenpai-dot';
    dot.title = `打出此牌可听 ${tenpaiCount} 种牌`;
    dot.textContent = '听';
    el.appendChild(dot);
  }
  return el;
}
