/**
 * 临时 CDP 浏览脚本：浏览雅弈象棋页面，逐步截图 + 抓控制台错误。
 * 用完即删，不属于项目代码。
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('D:/qihengyun/AI/yayin-games/package.json');
const WebSocket = require('ws');

const CDP_HTTP = 'http://127.0.0.1:9223';
const OUT_DIR = path.join(os.tmpdir(), 'xq-shots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const consoleLog = [];
const pageErrors = [];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const targets = await (await fetch(`${CDP_HTTP}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
  await new Promise((res, rej) => {
    ws.once('open', res);
    ws.once('error', rej);
  });

  let seq = 0;
  const pending = new Map();
  const eventWaiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      consoleLog.push(`[${msg.params.type}] ${text}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(`${d.text} ${d.exception?.description || ''}`.trim());
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      if (e.level === 'error') pageErrors.push(`[log] ${e.text} @ ${e.url || ''}`);
    }
    for (let i = eventWaiters.length - 1; i >= 0; i -= 1) {
      const w = eventWaiters[i];
      if (w.method === msg.method && (!w.pred || w.pred(msg))) {
        eventWaiters.splice(i, 1);
        w.resolve(msg);
      }
    }
  });

  function send(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  function waitEvent(method, pred, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`waitEvent timeout: ${method}`)), timeoutMs);
      eventWaiters.push({
        method,
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      });
    });
  }

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');

  async function navigate(url) {
    const loadPromise = waitEvent('Page.loadEventFired', null, 20000);
    await send('Page.navigate', { url });
    await loadPromise;
    await sleep(1200);
  }

  async function shot(name) {
    const res = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = path.join(OUT_DIR, name);
    fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
    console.log(`SHOT ${file}`);
  }

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true });
    return res.result?.value;
  }

  // 1. 大厅
  await navigate('http://127.0.0.1:19321/');
  const cardInfo = await evaluate(`(() => {
    const card = document.querySelector("a[href='/games/xiangqi/']");
    if (!card) return 'NO_XIANGQI_CARD';
    return 'card=' + card.querySelector('.game-card-title')?.textContent + ' status=' + (card.querySelector('.art-status')?.textContent || '');
  })()`);
  console.log('HALL_CARD:', cardInfo);
  await shot('01-hall.png');

  // 2. 进入象棋棋室大厅
  await evaluate(`document.querySelector("a[href='/games/xiangqi/']")?.click()`);
  await sleep(1400);
  console.log('URL_NOW:', await evaluate('location.pathname'));
  await shot('02-xiangqi-lobby.png');

  // 3. 人机开局
  await evaluate(`document.getElementById('btn-start-ai')?.click()`);
  await sleep(1600);
  const boardInfo = await evaluate(`(() => ({
    pieces: document.querySelectorAll('.xq-piece').length,
    seats: [document.getElementById('seat-top-name')?.textContent, document.getElementById('seat-bottom-name')?.textContent],
    turn: document.querySelector('.seat-card.active .seat-info strong')?.textContent || 'none',
    plane: !!document.querySelector('.xq-plane'),
  }))()`);
  console.log('BOARD_INIT:', JSON.stringify(boardInfo));
  await shot('03-board-open.png');

  // 4. 等 AI 应招
  await sleep(2600);
  const afterAi = await evaluate(`(() => {
    const ml = document.getElementById('move-list-body');
    return { movesText: ml?.textContent?.slice(0, 60), pieceCount: document.querySelectorAll('.xq-piece').length };
  })()`);
  console.log('AFTER_AI:', JSON.stringify(afterAi));
  await shot('04-after-ai.png');

  // 选中红方中炮并查看提示点
  const clicked = await evaluate(`(() => {
    const el = [...document.querySelectorAll('.xq-piece')].find((e) => e.querySelector('.xq-piece-char')?.textContent === '炮' && !e.classList.contains('black'));
    if (!el) return 'NO_CANNON';
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return 'CLICKED ' + el.dataset.r + ',' + el.dataset.c;
  })()`);
  console.log('SELECT_CANNON:', clicked);
  await sleep(500);
  const hints = await evaluate(`document.querySelectorAll('.xq-hint').length`);
  console.log('HINTS:', hints);
  await shot('05-selected.png');

  // 走炮二平五：点击 (py=7, px=4) 的提示点
  const moved = await evaluate(`(() => {
    const el = [...document.querySelectorAll('.xq-hint')].find((h) => h.style.getPropertyValue('--px') === '4' && h.style.getPropertyValue('--py') === '7');
    if (!el) return 'NO_TARGET_HINT';
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return 'MOVED';
  })()`);
  console.log('MOVE_CANNON:', moved);
  await sleep(900);
  const moveListAfter = await evaluate(`document.getElementById('move-list-body')?.textContent?.slice(0, 80)`);
  console.log('MOVE_LIST:', moveListAfter);
  await shot('06-after-my-move.png');

  // 等黑方 AI 再应招
  await sleep(2800);
  await shot('07-ai-reply2.png');

  console.log('CONSOLE_LOG_COUNT:', consoleLog.length);
  console.log('CONSOLE:', JSON.stringify(consoleLog.slice(0, 20)));
  console.log('PAGE_ERRORS_COUNT:', pageErrors.length);
  console.log('PAGE_ERRORS:', JSON.stringify(pageErrors.slice(0, 20)));
  ws.close();
  process.exit(0);
}

main().catch((e) => {
  console.log('BROWSE ERROR:', e.message);
  console.log('PAGE_ERRORS:', JSON.stringify(pageErrors.slice(0, 10)));
  process.exit(1);
});
