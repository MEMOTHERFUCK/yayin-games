import {
  BOARD_SIZE,
  EMPTY,
  BLACK,
  WHITE,
  COLUMN_LABELS,
  checkForbidden,
} from './gomoku-engine.js';

const STAR_POINTS = [
  [3, 3],
  [3, 11],
  [7, 7],
  [11, 3],
  [11, 11],
];

// Simple deterministic pseudo-random generator for organic wood grain
function mulberry32(seed) {
  let a = seed;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class GomokuBoardCanvas {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onIntersectionClick = options.onIntersectionClick || (() => {});
    this.interactive = options.interactive !== false;
    this.showCoords = options.showCoords !== false;
    this.showMoveNumbers = Boolean(options.showMoveNumbers);
    this.showForbiddenHints = options.showForbiddenHints !== false;

    this.board = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(EMPTY));
    this.moves = [];
    this.lastMove = null;
    this.winLine = [];
    this.hoverCell = null;
    this.turnColor = BLACK;
    this.canPlace = false;
    this.rule = 'standard';
    this.forbiddenCache = new Map();

    // Animation state
    this.dropAnim = null; // { r, c, startTs }
    this.rippleAnim = null; // { r, c, startTs, color }
    this.winAnimStart = 0;
    this.rafId = null;

    // Offscreen wood texture cache
    this.woodCanvas = null;
    this.woodSizePx = 0;

    // Layout metrics (CSS pixels)
    this.cssSize = 600;
    this.dpr = 1;
    this.framePad = 14;
    this.coordMargin = 24;
    this.cellSize = 36;
    this.gridOrigin = 40;

    this._bindEvents();
    this.resize();
  }

  _bindEvents() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas.parentElement);
    }

    if (this.interactive) {
      this._onPointerMove = (e) => {
        if (e.pointerType === 'touch') return;
        const cell = this._pointToCell(e.clientX, e.clientY);
        const changed =
          (cell?.r ?? -1) !== (this.hoverCell?.r ?? -1) ||
          (cell?.c ?? -1) !== (this.hoverCell?.c ?? -1);
        if (changed) {
          this.hoverCell = cell;
          this.render();
        }
      };
      this._onPointerLeave = () => {
        if (this.hoverCell) {
          this.hoverCell = null;
          this.render();
        }
      };
      this._onClick = (e) => {
        const cell = this._pointToCell(e.clientX, e.clientY);
        if (cell) {
          this.hoverCell = null;
          this.onIntersectionClick(cell.r, cell.c);
        }
      };
      this.canvas.addEventListener('pointermove', this._onPointerMove);
      this.canvas.addEventListener('pointerleave', this._onPointerLeave);
      this.canvas.addEventListener('click', this._onClick);
    }
  }

  destroy() {
    window.removeEventListener('resize', this._onResize);
    if (this._resizeObserver) this._resizeObserver.disconnect();
    if (this.interactive) {
      this.canvas.removeEventListener('pointermove', this._onPointerMove);
      this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
      this.canvas.removeEventListener('click', this._onClick);
    }
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(240, Math.floor(Math.min(rect.width || 560, rect.height || rect.width || 560)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    if (size === this.cssSize && dpr === this.dpr && this.woodCanvas) {
      this.render();
      return;
    }

    this.cssSize = size;
    this.dpr = dpr;
    this.canvas.width = Math.floor(size * dpr);
    this.canvas.height = Math.floor(size * dpr);

    // Responsive margins proportional to board size
    this.framePad = Math.max(8, Math.round(size * 0.022));
    this.coordMargin = this.showCoords ? Math.max(18, Math.round(size * 0.048)) : Math.max(12, Math.round(size * 0.028));
    const innerSpan = size - (this.framePad + this.coordMargin) * 2;
    this.cellSize = innerSpan / (BOARD_SIZE - 1);
    this.gridOrigin = this.framePad + this.coordMargin;

    this._buildWoodTexture(Math.floor(size * dpr));
    this.render();
  }

  _buildWoodTexture(pixelSize) {
    if (this.woodCanvas && this.woodSizePx === pixelSize) return;
    this.woodSizePx = pixelSize;
    const off = document.createElement('canvas');
    off.width = pixelSize;
    off.height = pixelSize;
    const octx = off.getContext('2d');
    const rand = mulberry32(20261223);

    // Base warm Kaya/Hinoki wood tone gradient (sunlit top-left to warm amber bottom-right)
    const baseGrad = octx.createLinearGradient(0, 0, pixelSize, pixelSize);
    baseGrad.addColorStop(0, '#E8CB97');
    baseGrad.addColorStop(0.35, '#DFBC82');
    baseGrad.addColorStop(0.7, '#D4AE71');
    baseGrad.addColorStop(1, '#C79F60');
    octx.fillStyle = baseGrad;
    octx.fillRect(0, 0, pixelSize, pixelSize);

    // Organic longitudinal wood grain bands
    const numGrains = 110;
    for (let i = 0; i < numGrains; i += 1) {
      const yBase = (i / numGrains) * pixelSize;
      const amp = (2 + rand() * 8) * (pixelSize / 600);
      const freq = 0.004 + rand() * 0.007;
      const phase = rand() * Math.PI * 2;
      const alpha = 0.025 + rand() * 0.055;
      const darker = rand() > 0.25;

      octx.beginPath();
      octx.strokeStyle = darker
        ? `rgba(116, 76, 30, ${alpha})`
        : `rgba(255, 240, 205, ${alpha * 0.7})`;
      octx.lineWidth = (0.8 + rand() * 2.4) * (pixelSize / 600);

      const step = Math.max(8, Math.floor(pixelSize / 50));
      for (let x = -step; x <= pixelSize + step; x += step) {
        const y =
          yBase +
          Math.sin(x * freq + phase) * amp +
          Math.sin(x * freq * 0.42 + phase * 1.7) * amp * 0.65;
        if (x === -step) octx.moveTo(x, y);
        else octx.lineTo(x, y);
      }
      octx.stroke();
    }

    // Subtle knot / cathedrals warmth sheen
    const sheen = octx.createRadialGradient(
      pixelSize * 0.28,
      pixelSize * 0.22,
      pixelSize * 0.04,
      pixelSize * 0.42,
      pixelSize * 0.45,
      pixelSize * 0.85
    );
    sheen.addColorStop(0, 'rgba(255, 248, 228, 0.19)');
    sheen.addColorStop(0.55, 'rgba(255, 240, 210, 0.03)');
    sheen.addColorStop(1, 'rgba(72, 44, 16, 0.14)');
    octx.fillStyle = sheen;
    octx.fillRect(0, 0, pixelSize, pixelSize);

    // Subtle bevel edge along wood surface perimeter
    const edgeW = Math.max(4, Math.floor(pixelSize * 0.018));
    octx.strokeStyle = 'rgba(255, 244, 218, 0.42)';
    octx.lineWidth = edgeW * 0.4;
    octx.beginPath();
    octx.moveTo(edgeW * 0.3, pixelSize - edgeW * 0.3);
    octx.lineTo(edgeW * 0.3, edgeW * 0.3);
    octx.lineTo(pixelSize - edgeW * 0.3, edgeW * 0.3);
    octx.stroke();

    octx.strokeStyle = 'rgba(74, 45, 18, 0.38)';
    octx.lineWidth = edgeW * 0.45;
    octx.beginPath();
    octx.moveTo(pixelSize - edgeW * 0.3, edgeW * 0.3);
    octx.lineTo(pixelSize - edgeW * 0.3, pixelSize - edgeW * 0.3);
    octx.lineTo(edgeW * 0.3, pixelSize - edgeW * 0.3);
    octx.stroke();

    this.woodCanvas = off;
  }

  _pointToCell(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const c = Math.round((x - this.gridOrigin) / this.cellSize);
    const r = Math.round((y - this.gridOrigin) / this.cellSize);
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) return null;
    const cx = this.gridOrigin + c * this.cellSize;
    const cy = this.gridOrigin + r * this.cellSize;
    const dist = Math.hypot(x - cx, y - cy);
    if (dist > this.cellSize * 0.52) return null;
    return { r, c };
  }

  _cellCenter(r, c) {
    return {
      x: this.gridOrigin + c * this.cellSize,
      y: this.gridOrigin + r * this.cellSize,
    };
  }

  setOptions({ showCoords, showMoveNumbers, showForbiddenHints }) {
    let needResize = false;
    if (typeof showCoords === 'boolean' && showCoords !== this.showCoords) {
      this.showCoords = showCoords;
      needResize = true;
    }
    if (typeof showMoveNumbers === 'boolean') {
      this.showMoveNumbers = showMoveNumbers;
    }
    if (typeof showForbiddenHints === 'boolean') {
      this.showForbiddenHints = showForbiddenHints;
    }
    if (needResize) this.resize();
    else this.render();
  }

  setState({ board, moves, winLine, turnColor, canPlace, rule, animateLastMove = false }) {
    const prevMoveCount = this.moves.length;
    this.board = board;
    this.moves = moves || [];
    this.lastMove = this.moves.length > 0 ? this.moves[this.moves.length - 1] : null;
    const hadWinLine = this.winLine.length > 0;
    this.winLine = winLine || [];
    this.turnColor = turnColor || BLACK;
    this.canPlace = Boolean(canPlace);
    this.rule = rule || 'standard';

    // Refresh forbidden hover cache lazily only when needed
    this.forbiddenCache.clear();

    const now = performance.now();
    if (animateLastMove && this.lastMove && this.moves.length > prevMoveCount) {
      this.dropAnim = { r: this.lastMove.r, c: this.lastMove.c, startTs: now };
      this.rippleAnim = {
        r: this.lastMove.r,
        c: this.lastMove.c,
        startTs: now,
        color: this.lastMove.color,
      };
    }

    if (this.winLine.length >= 5 && !hadWinLine) {
      this.winAnimStart = now;
    } else if (this.winLine.length === 0) {
      this.winAnimStart = 0;
    }

    this._ensureAnimationLoop();
    this.render();
  }

  _needsAnimation(now) {
    if (this.dropAnim && now - this.dropAnim.startTs < 240) return true;
    if (this.rippleAnim && now - this.rippleAnim.startTs < 560) return true;
    if (this.winLine.length >= 5) return true;
    return false;
  }

  _ensureAnimationLoop() {
    if (this.rafId) return;
    const tick = (now) => {
      this.render(now);
      if (this._needsAnimation(now)) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.dropAnim = null;
        this.rippleAnim = null;
        this.rafId = null;
      }
    };
    if (this._needsAnimation(performance.now())) {
      this.rafId = requestAnimationFrame(tick);
    }
  }

  _getForbiddenReasonCached(r, c) {
    if (this.rule !== 'renju' || this.turnColor !== BLACK || this.board[r][c] !== EMPTY) return null;
    const key = r * BOARD_SIZE + c;
    if (!this.forbiddenCache.has(key)) {
      this.forbiddenCache.set(key, checkForbidden(this.board, r, c));
    }
    return this.forbiddenCache.get(key);
  }

  render(now = performance.now()) {
    const ctx = this.ctx;
    const size = this.cssSize;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, size, size);

    // 1. Cached wood surface
    if (this.woodCanvas) {
      ctx.drawImage(this.woodCanvas, 0, 0, size, size);
    } else {
      ctx.fillStyle = '#DFBC82';
      ctx.fillRect(0, 0, size, size);
    }

    // 2. Grid lines (engraved walnut ink)
    const origin = this.gridOrigin;
    const end = origin + (BOARD_SIZE - 1) * this.cellSize;
    ctx.strokeStyle = 'rgba(54, 34, 15, 0.84)';
    ctx.lineWidth = Math.max(0.85, size < 420 ? 0.9 : 1.05);

    ctx.beginPath();
    for (let i = 0; i < BOARD_SIZE; i += 1) {
      const pos = Math.round((origin + i * this.cellSize) * 2) / 2;
      // Horizontal
      ctx.moveTo(origin, pos);
      ctx.lineTo(end, pos);
      // Vertical
      ctx.moveTo(pos, origin);
      ctx.lineTo(pos, end);
    }
    ctx.stroke();

    // Slightly firmer outer border line
    ctx.strokeStyle = 'rgba(42, 24, 9, 0.92)';
    ctx.lineWidth = Math.max(1.3, size < 420 ? 1.4 : 1.8);
    ctx.strokeRect(origin, origin, end - origin, end - origin);

    // 3. Star points (Tengen + 4 hoshi)
    const starRadius = Math.max(2.4, this.cellSize * 0.11);
    ctx.fillStyle = '#2B1A0B';
    for (const [sr, sc] of STAR_POINTS) {
      const { x, y } = this._cellCenter(sr, sc);
      ctx.beginPath();
      ctx.arc(x, y, starRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Coordinates
    if (this.showCoords) {
      const fontSize = Math.max(9, Math.round(this.cellSize * 0.31));
      ctx.fillStyle = 'rgba(66, 42, 19, 0.78)';
      ctx.font = `600 ${fontSize}px "Noto Sans SC", "PingFang SC", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const offset = Math.max(11, this.coordMargin * 0.56);
      for (let i = 0; i < BOARD_SIZE; i += 1) {
        const px = origin + i * this.cellSize;
        ctx.fillText(COLUMN_LABELS[i], px, origin - offset);
        ctx.fillText(COLUMN_LABELS[i], px, end + offset);

        const py = origin + i * this.cellSize;
        const rowLabel = String(BOARD_SIZE - i);
        ctx.fillText(rowLabel, origin - offset, py);
        ctx.fillText(rowLabel, end + offset, py);
      }
    }

    // 5. Placement wooden ripple
    if (this.rippleAnim) {
      const elapsed = now - this.rippleAnim.startTs;
      const progress = Math.min(1, elapsed / 560);
      if (progress < 1) {
        const { x, y } = this._cellCenter(this.rippleAnim.r, this.rippleAnim.c);
        const radius = this.cellSize * (0.42 + progress * 0.72);
        const alpha = (1 - progress) * 0.48;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.strokeStyle =
          this.rippleAnim.color === BLACK
            ? `rgba(184, 59, 42, ${alpha})`
            : `rgba(255, 250, 232, ${alpha * 1.25})`;
        ctx.lineWidth = Math.max(1.2, 2.6 * (1 - progress));
        ctx.stroke();
      }
    }

    // 6. Move index lookup for numbers
    const moveStepMap = this.showMoveNumbers ? new Map() : null;
    if (moveStepMap) {
      for (const m of this.moves) {
        moveStepMap.set(m.r * BOARD_SIZE + m.c, m.step);
      }
    }

    // 7. Stones
    const stoneRadius = this.cellSize * 0.455;
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const cellVal = this.board[r][c];
        if (cellVal === EMPTY) continue;

        let scale = 1;
        if (this.dropAnim && this.dropAnim.r === r && this.dropAnim.c === c) {
          const p = Math.min(1, (now - this.dropAnim.startTs) / 210);
          // Smooth snap settle from 1.22 -> 0.96 -> 1.0
          if (p < 0.7) {
            const ease = 1 - Math.pow(1 - p / 0.7, 3);
            scale = 1.22 - 0.26 * ease;
          } else {
            const t = (p - 0.7) / 0.3;
            scale = 0.96 + 0.04 * t;
          }
        }

        const { x, y } = this._cellCenter(r, c);
        this._drawStone(ctx, x, y, stoneRadius * scale, cellVal, 1);

        if (moveStepMap) {
          const step = moveStepMap.get(r * BOARD_SIZE + c);
          if (step) {
            const isLast = this.lastMove && this.lastMove.r === r && this.lastMove.c === c;
            ctx.font = `700 ${Math.max(8.5, Math.round(stoneRadius * (step >= 100 ? 0.72 : 0.88)))}px "Noto Sans SC", system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (cellVal === BLACK) {
              ctx.fillStyle = isLast ? '#FFD9A8' : 'rgba(248, 245, 238, 0.92)';
            } else {
              ctx.fillStyle = isLast ? '#B83B2A' : 'rgba(30, 28, 26, 0.88)';
            }
            ctx.fillText(String(step), x, y + 0.5);
          }
        }
      }
    }

    // 8. Last move marker (when move numbers are hidden)
    if (this.lastMove && !this.showMoveNumbers && this.board[this.lastMove.r][this.lastMove.c] !== EMPTY) {
      const { x, y } = this._cellCenter(this.lastMove.r, this.lastMove.c);
      const rDot = Math.max(2.6, stoneRadius * 0.22);
      ctx.beginPath();
      ctx.arc(x, y, rDot, 0, Math.PI * 2);
      ctx.fillStyle = '#C93A2B';
      ctx.fill();
      ctx.lineWidth = Math.max(1, rDot * 0.35);
      ctx.strokeStyle = this.lastMove.color === BLACK ? 'rgba(255, 232, 210, 0.85)' : 'rgba(255, 255, 255, 0.92)';
      ctx.stroke();
    }

    // 9. Hover preview & Forbidden X mark
    if (
      this.interactive &&
      this.canPlace &&
      this.hoverCell &&
      this.board[this.hoverCell.r][this.hoverCell.c] === EMPTY
    ) {
      const { r, c } = this.hoverCell;
      const { x, y } = this._cellCenter(r, c);
      const forbidden = this.showForbiddenHints ? this._getForbiddenReasonCached(r, c) : null;

      if (forbidden) {
        this._drawForbiddenMark(ctx, x, y, stoneRadius * 0.58);
      } else {
        this._drawHoverBrackets(ctx, x, y, this.cellSize * 0.44);
        this._drawStone(ctx, x, y, stoneRadius, this.turnColor, 0.48);
      }
    }

    // 10. Winning five highlight & glowing connecting ink-gold line
    if (this.winLine.length >= 5) {
      const pulse = 0.7 + 0.3 * Math.sin(((now - this.winAnimStart) / 600) * Math.PI);
      const first = this._cellCenter(this.winLine[0][0], this.winLine[0][1]);
      const last = this._cellCenter(
        this.winLine[this.winLine.length - 1][0],
        this.winLine[this.winLine.length - 1][1]
      );

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      ctx.lineTo(last.x, last.y);
      ctx.strokeStyle = `rgba(214, 152, 46, ${0.42 + pulse * 0.25})`;
      ctx.lineWidth = Math.max(6, stoneRadius * 0.58);
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.strokeStyle = '#C93A2B';
      ctx.lineWidth = Math.max(2.2, stoneRadius * 0.2);
      ctx.stroke();

      for (const [wr, wc] of this.winLine) {
        const { x, y } = this._cellCenter(wr, wc);
        ctx.beginPath();
        ctx.arc(x, y, stoneRadius * (1.02 + pulse * 0.08), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(201, 58, 43, ${0.65 + pulse * 0.3})`;
        ctx.lineWidth = Math.max(2, stoneRadius * 0.14);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  _drawStone(ctx, x, y, r, color, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // Grounded drop shadow
    ctx.beginPath();
    ctx.arc(x + r * 0.14, y + r * 0.18, r * 0.99, 0, Math.PI * 2);
    ctx.fillStyle = alpha < 1 ? 'rgba(32, 20, 8, 0.18)' : 'rgba(32, 20, 8, 0.36)';
    ctx.fill();

    if (color === BLACK) {
      // Nachiguro slate obsidian stone
      const grad = ctx.createRadialGradient(
        x - r * 0.32,
        y - r * 0.32,
        r * 0.08,
        x,
        y,
        r * 1.04
      );
      grad.addColorStop(0, '#5A5856');
      grad.addColorStop(0.28, '#2C2A28');
      grad.addColorStop(0.75, '#141312');
      grad.addColorStop(1, '#090908');

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle top-left specular crescent
      const spec = ctx.createRadialGradient(
        x - r * 0.34,
        y - r * 0.36,
        r * 0.02,
        x - r * 0.32,
        y - r * 0.34,
        r * 0.42
      );
      spec.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
      spec.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = spec;
      ctx.fill();
    } else {
      // Hamaguri ivory pearl clamshell stone
      const grad = ctx.createRadialGradient(
        x - r * 0.3,
        y - r * 0.34,
        r * 0.08,
        x + r * 0.08,
        y + r * 0.12,
        r * 1.12
      );
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.42, '#F7F3EA');
      grad.addColorStop(0.78, '#E4DAC8');
      grad.addColorStop(1, '#C9BCA6');

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.lineWidth = Math.max(0.6, r * 0.045);
      ctx.strokeStyle = 'rgba(130, 112, 86, 0.46)';
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawHoverBrackets(ctx, x, y, half) {
    const len = half * 0.42;
    ctx.save();
    ctx.strokeStyle = 'rgba(184, 59, 42, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    // TL
    ctx.moveTo(x - half, y - half + len);
    ctx.lineTo(x - half, y - half);
    ctx.lineTo(x - half + len, y - half);
    // TR
    ctx.moveTo(x + half - len, y - half);
    ctx.lineTo(x + half, y - half);
    ctx.lineTo(x + half, y - half + len);
    // BR
    ctx.moveTo(x + half, y + half - len);
    ctx.lineTo(x + half, y + half);
    ctx.lineTo(x + half - len, y + half);
    // BL
    ctx.moveTo(x - half + len, y + half);
    ctx.lineTo(x - half, y + half);
    ctx.lineTo(x - half, y + half - len);
    ctx.stroke();
    ctx.restore();
  }

  _drawForbiddenMark(ctx, x, y, half) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, half * 1.18, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(184, 59, 42, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#B83B2A';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - half * 0.65, y - half * 0.65);
    ctx.lineTo(x + half * 0.65, y + half * 0.65);
    ctx.moveTo(x + half * 0.65, y - half * 0.65);
    ctx.lineTo(x - half * 0.65, y + half * 0.65);
    ctx.stroke();
    ctx.restore();
  }
}
