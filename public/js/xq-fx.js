/**
 * 中国象棋特效 · xq-fx.js（雅弈游艺厅 · 中国象棋独立模块）
 * DOM/WAAPI 特效函数库：印章、震屏、红光、木屑迸溅、冲击波、炮弹弹道、礼花。
 * 只动 transform / opacity，尊重 prefers-reduced-motion。
 */

const reducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

/** 书法大印章（screen-space，容器应为 .xq-overlay-fx） */
export function playStamp(container, text, tone = 'red') {
  if (!container) return;
  const el = document.createElement('div');
  el.className = `xq-stamp xq-stamp-${tone}`;
  el.textContent = text;
  container.appendChild(el);
  el.addEventListener('animationend', (e) => {
    if (e.animationName === 'xqStampOut') el.remove();
  });
  setTimeout(() => el.remove(), 1600);
}

/** 全盘红光脉冲（screen-space） */
export function vignetteBurst(container) {
  if (!container || reducedMotion()) return;
  const el = document.createElement('div');
  el.className = 'xq-vignette';
  container.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
  setTimeout(() => el.remove(), 1200);
}

/** 棋台震动 */
export function shakeScene(sceneEl, big = false) {
  if (!sceneEl || reducedMotion()) return;
  const cls = big ? 'xq-shake-lg' : 'xq-shake-sm';
  sceneEl.classList.remove('xq-shake-sm', 'xq-shake-lg');
  void sceneEl.offsetWidth; // 重启动画
  sceneEl.classList.add(cls);
  setTimeout(() => sceneEl.classList.remove(cls), 500);
}

/** 木屑/墨点迸溅（layer 内相对坐标 px） */
export function burstAt(layer, x, y, { count = 9, palette = ['#c99c5a', '#8a5a2c', '#5f472e', '#b83b2a'] } = {}) {
  if (!layer || reducedMotion()) return;
  for (let i = 0; i < count; i += 1) {
    const p = document.createElement('span');
    p.className = 'xq-chip';
    const size = rand(3, 7);
    p.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size * rand(0.6, 1.4)}px;background:${
      palette[i % palette.length]
    };`;
    layer.appendChild(p);
    const dx = rand(-70, 70);
    const dy = rand(-90, -20);
    p.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx * 0.6}px, ${dy}px) rotate(${rand(-160, 160)}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx * 1.4}px, ${dy + rand(70, 130)}px) rotate(${rand(-260, 260)}deg)`, opacity: 0 },
      ],
      { duration: rand(520, 820), easing: 'cubic-bezier(.2,.6,.4,1)' }
    ).onfinish = () => p.remove();
  }
}

/** 冲击波光环（layer 内相对坐标 px） */
export function shockwaveAt(layer, x, y, { color = 'rgba(184,59,42,.55)' } = {}) {
  if (!layer || reducedMotion()) return;
  const ring = document.createElement('span');
  ring.className = 'xq-shockwave';
  ring.style.cssText = `left:${x}px;top:${y}px;border-color:${color};`;
  layer.appendChild(ring);
  ring.animate(
    [
      { transform: 'translate(-50%,-50%) scale(0.25)', opacity: 0.9 },
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 },
    ],
    { duration: 520, easing: 'cubic-bezier(.2,.7,.3,1)' }
  ).onfinish = () => ring.remove();
}

/** 被吃棋子击飞翻出（作用于棋子元素本身，结束后不移除 DOM，由调用方处理） */
export function flyAway(pieceEl) {
  if (!pieceEl) return;
  const dir = Math.random() < 0.5 ? -1 : 1;
  pieceEl.style.setProperty('--fx-tx', `${rand(40, 90) * dir}px`);
  pieceEl.style.setProperty('--fx-ty', `${rand(-130, -70)}px`);
  pieceEl.style.setProperty('--fx-r', `${rand(-220, 220)}deg`);
  pieceEl.classList.add('is-dying');
}

/** 炮弹弹道（layer 内相对坐标）：抛物线光点命中后回调 */
export function projectile(layer, fromX, fromY, toX, toY, onHit) {
  if (!layer) {
    if (onHit) onHit();
    return;
  }
  if (reducedMotion()) {
    if (onHit) setTimeout(onHit, 60);
    return;
  }
  const shell = document.createElement('span');
  shell.className = 'xq-cannonball';
  shell.style.cssText = `left:${fromX}px;top:${fromY}px;`;
  layer.appendChild(shell);
  const midX = (fromX + toX) / 2;
  const midY = Math.min(fromY, toY) - rand(70, 120);
  shell.animate(
    [
      { transform: 'translate(-50%,-50%) translate(0,0) scale(0.7)', opacity: 0.9 },
      { transform: `translate(-50%,-50%) translate(${midX - fromX}px, ${midY - fromY}px) scale(1.15)`, opacity: 1, offset: 0.5 },
      { transform: `translate(-50%,-50%) translate(${toX - fromX}px, ${toY - fromY}px) scale(0.9)`, opacity: 1 },
    ],
    { duration: 420, easing: 'cubic-bezier(.3,.1,.6,1)' }
  ).onfinish = () => {
    shell.remove();
    if (onHit) onHit();
  };
}

/** 金红礼花（screen-space，终局） */
export function confettiBurst(container) {
  if (!container || reducedMotion()) return;
  const palette = ['#b83b2a', '#d9a648', '#f7e6c4', '#24684b', '#f2d5a7'];
  for (let i = 0; i < 42; i += 1) {
    const p = document.createElement('span');
    p.className = 'xq-confetti';
    p.style.cssText = `left:${rand(8, 92)}%;background:${palette[i % palette.length]};width:${rand(5, 9)}px;height:${rand(
      8,
      14
    )}px;`;
    container.appendChild(p);
    const drift = rand(-60, 60);
    p.animate(
      [
        { transform: 'translateY(-20px) rotate(0deg)', opacity: 1 },
        { transform: `translateY(${rand(280, 460)}px) translateX(${drift}px) rotate(${rand(360, 720)}deg)`, opacity: 0 },
      ],
      { duration: rand(1400, 2400), delay: rand(0, 500), easing: 'cubic-bezier(.2,.5,.6,1)' }
    ).onfinish = () => p.remove();
  }
}

/** 计算棋子元素相对某容器中心的坐标（fx 层坐标） */
export function piecePosIn(layer, pieceEl) {
  if (!layer || !pieceEl) return { x: 0, y: 0 };
  const lr = layer.getBoundingClientRect();
  const pr = pieceEl.getBoundingClientRect();
  return { x: pr.left + pr.width / 2 - lr.left, y: pr.top + pr.height / 2 - lr.top };
}
