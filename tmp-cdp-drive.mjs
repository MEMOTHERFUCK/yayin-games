/* CDP 驱动：进入象棋页面 → 人机试炼 → 点红棋 → 点落点，抓状态与报错 */
const DBG = 'http://127.0.0.1:9334';
const PAGE_URL = 'http://localhost:8080/games/xiangqi/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = await (await fetch(`${DBG}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
if (!page) throw new Error('no page target');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let msgId = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
  } else if (m.method) {
    events.push(m);
  }
};
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const i = ++msgId;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });

const evalJs = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value;

const shot = async (file) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: PAGE_URL });
await sleep(1800);

const out = {};

out.lobby = await evalJs(
  `({lobbyVisible: !document.getElementById('xq-lobby').classList.contains('hidden'),
     startBtn: !!document.getElementById('btn-start-ai')})`
);

await evalJs(`document.getElementById('btn-start-ai').click()`);
await sleep(1400);

out.table = await evalJs(
  `({tableVisible: !document.getElementById('xq-table').classList.contains('hidden'),
     pieces: document.querySelectorAll('.xq-piece').length,
     svgEls: document.querySelectorAll('#board-svg *').length,
     u: getComputedStyle(document.getElementById('xq-scene')).getPropertyValue('--xq-u').trim(),
     planeFlat: document.getElementById('xq-plane').classList.contains('flat')})`
);
out.shotTable = await shot('xq-debug-1-table.png');

// 点第 17 枚棋子 = 第一个红子（前 16 枚是黑方）
out.clickRed = await evalJs(
  `(function () {
     const p = document.querySelectorAll('.xq-pieces-layer > .xq-piece')[16];
     if (!p) return { error: 'no piece #17' };
     const txt = p.textContent;
     p.click();
     return { clicked: txt };
   })()`
);
await sleep(600);

out.selection = await evalJs(
  `({selected: document.querySelectorAll('.xq-piece.selected').length,
     hints: document.querySelectorAll('.xq-hint').length})`
);
out.shotSelect = await shot('xq-debug-2-select.png');

// 点第一个落点走子
if (out.selection.hints > 0) {
  await evalJs(`document.querySelector('.xq-hint').click()`);
  await sleep(900);
}
out.afterMove = await evalJs(
  `({moveRows: document.querySelectorAll('.move-row').length,
     selected: document.querySelectorAll('.xq-piece.selected').length})`
);
await sleep(2600); // 等AI回应
out.afterAi = await evalJs(`({moveRows: document.querySelectorAll('.move-row').length})`);
out.shotAfterMove = await shot('xq-debug-3-after-move.png');

out.exceptions = events
  .filter((e) => e.method === 'Runtime.exceptionThrown')
  .map((e) => {
    const d = e.params.exceptionDetails;
    return `${d.text} ${d.exception?.description || ''}`.trim();
  })
  .slice(0, 8);
out.consoleErrors = events
  .filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
  .map((e) => e.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
  .slice(0, 8);

console.log(JSON.stringify(out, null, 2));
ws.close();
process.exit(0);
