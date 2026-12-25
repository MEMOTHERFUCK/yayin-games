const preview = window.hexPreview;
const roomDialog = document.getElementById('room-dialog');
const roomStatus = document.getElementById('room-status');
const roomCodeInput = document.getElementById('live-room-code');
const augmentDialog = document.getElementById('augment-dialog');
const augmentChoices = document.getElementById('augment-choices');
const confirmAugment = document.getElementById('confirm-augment');
const augmentTime = document.getElementById('augment-time');
const fillLiveRoom = document.getElementById('fill-live-room');
const copyLiveLink = document.getElementById('copy-live-link');
const pengDialog = document.getElementById('peng-dialog');

let socket = null;
let playerToken = sessionStorage.getItem('yayin_hex_token');
let roomCode = new URLSearchParams(location.search).get('room')?.toUpperCase() || '';
let pendingSelection = null;
let selectedCandidate = -1;
let selectionTimer = null;
let revealedCityName = '';
let cityRevealTimer = null;
let delayedSelection = null;

document.body.classList.add('live-lobby');

if (!playerToken) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  playerToken = `hex_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  sessionStorage.setItem('yayin_hex_token', playerToken);
}

function setStatus(message, isError = false) {
  roomStatus.textContent = message;
  roomStatus.style.color = isError ? '#efac9e' : '';
}

function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function createRoom(solo) {
  connect();
  const message = {
    type: 'hx_create_room', name: localStorage.getItem('yayin_nickname') || '雀友', playerToken, solo,
  };
  if (socket.readyState === WebSocket.OPEN) send(message);
  else socket.addEventListener('open', () => send(message), { once: true });
  setStatus(solo ? '正在创建单人实战房' : '正在创建好友房');
}

function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${protocol}//${location.host}/ws`);
  socket.addEventListener('open', () => {
    setStatus(roomCode ? `正在加入房间 ${roomCode}` : '已连接，等待创建房间');
    if (roomCode) {
      send({ type: 'hx_join_room', code: roomCode, playerToken, name: localStorage.getItem('yayin_nickname') || '雀友' });
    }
  });
  socket.addEventListener('message', ({ data }) => handleMessage(JSON.parse(data)));
  socket.addEventListener('close', () => setStatus('连接已断开，重新打开实战房可恢复'));
  socket.addEventListener('error', () => setStatus('连接失败，请稍后重试', true));
}

function handleMessage(message) {
  if (message.type === 'hx_error') {
    setStatus(message.message || '操作失败', true);
    return;
  }
  if (message.type === 'hx_joined') {
    roomCode = message.state.code;
    roomCodeInput.value = roomCode;
    copyLiveLink.hidden = false;
    history.replaceState(null, '', `${location.pathname}?room=${roomCode}`);
    applyState(message.state);
    setStatus(message.state.phase === 'waiting' ? `房间 ${roomCode} 已创建，等待入座` : `已进入房间 ${roomCode}`);
    return;
  }
  if (message.type === 'hx_state') {
    applyState(message.state);
    if (message.meta?.event === 'round_start' && message.meta.city) {
      preview.setFeed(`城邦「${message.meta.city.name}」`, message.meta.city.description);
    } else if (message.meta?.event === 'flower_replacement' && message.meta.flowers?.length) {
      preview.setFeed('城邦「风牌补花」', `亮出 ${message.meta.flowers.length} 张风牌并完成补牌`);
    } else if (message.meta?.event === 'hex_effect') {
      preview.setFeed(
        message.meta.effect === 'kong_draw_opponent' ? '海克斯「对家补杠」' : '海克斯生效',
        message.meta.effect === 'kong_draw_opponent' ? '已从对家暗手抽牌，对家已从牌墙尾补牌' : '单张换牌已完成',
      );
    }
    return;
  }
}

function applyState(serverState) {
  preview.applyServerState(serverState);
  const city = serverState.hex?.city;
  if (city?.name && city.name !== revealedCityName) {
    revealedCityName = city.name;
    revealCity(city);
  }
  fillLiveRoom.hidden = !(serverState.phase === 'waiting' && serverState.isHost);
  const selection = serverState.hex?.selection;
  if (selection && !document.getElementById('city-dialog').open) {
    openSelection(selection);
  } else if (selection) {
    delayedSelection = selection;
  } else if (augmentDialog.open && pendingSelection) {
    augmentDialog.close();
    pendingSelection = null;
    delayedSelection = null;
    clearInterval(selectionTimer);
  }
  if (serverState.myActions?.kind === 'peng_queue') {
    if (!pengDialog.open) pengDialog.showModal();
  } else if (pengDialog.open) {
    pengDialog.close();
  }
  if (serverState.phase === 'playing') {
    document.body.classList.remove('live-lobby');
    roomDialog.close();
  }
}

function revealCity(city) {
  const dialog = document.getElementById('city-dialog');
  const title = document.getElementById('city-title');
  const description = document.getElementById('city-description');
  title.textContent = city.name;
  description.textContent = city.description || '本局城邦规则已生效。';
  if (!dialog.open) dialog.showModal();
  clearTimeout(cityRevealTimer);
  cityRevealTimer = setTimeout(() => {
    if (dialog.open) dialog.close();
    if (delayedSelection) {
      const selection = delayedSelection;
      delayedSelection = null;
      openSelection(selection);
    }
  }, 3000);
}

function openSelection(selection) {
  if (pendingSelection?.stage === selection.stage && pendingSelection.deadline === selection.deadline && augmentDialog.open) return;
  pendingSelection = selection;
  selectedCandidate = -1;
  const poolLabel = selection.pool === 'active' ? '主动池' : selection.pool === 'passive' ? '被动池' : '加番池';
  augmentDialog.querySelector('.section-kicker').textContent = `第 ${selection.stage} 轮 · ${poolLabel}`;
  augmentChoices.innerHTML = selection.candidates.map((candidate, index) => `
    <button type="button" class="choice" data-live-candidate="${index}" aria-pressed="false">
      <span class="augment-icon ${selection.pool === 'active' ? 'active' : selection.pool === 'scoring' ? 'score' : ''}" aria-hidden="true">${selection.pool === 'active' ? '⇄' : selection.pool === 'scoring' ? '✦' : '⟐'}</span>
      <strong>${candidate.name}</strong><small>${candidate.description}</small>
    </button>`).join('');
  confirmAugment.disabled = true;
  if (!augmentDialog.open) augmentDialog.showModal();
  clearInterval(selectionTimer);
  const updateTimer = () => {
    const remaining = Math.max(0, Math.ceil((selection.deadline - Date.now()) / 1000));
    augmentTime.textContent = `${remaining} 秒`;
    if (remaining <= 0) clearInterval(selectionTimer);
  };
  updateTimer();
  selectionTimer = setInterval(updateTimer, 250);
}

augmentChoices.addEventListener('click', (event) => {
  const choice = event.target.closest('[data-live-candidate]');
  if (!choice) return;
  selectedCandidate = Number(choice.dataset.liveCandidate);
  augmentChoices.querySelectorAll('[data-live-candidate]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button === choice));
  });
  confirmAugment.disabled = false;
});

confirmAugment.addEventListener('click', () => {
  if (!pendingSelection || selectedCandidate < 0) return;
  send({ type: 'hx_choose_hex', stage: pendingSelection.stage, candidateIndex: selectedCandidate });
  confirmAugment.disabled = true;
});

document.getElementById('live-room').addEventListener('click', () => {
  connect();
  roomDialog.showModal();
});

document.getElementById('create-live-solo').addEventListener('click', () => {
  createRoom(true);
});

document.getElementById('create-live-room').addEventListener('click', () => {
  createRoom(false);
});

document.getElementById('fill-live-room').addEventListener('click', () => {
  send({ type: 'hx_fill_bots' });
  setStatus('正在安排 AI 补位');
});

document.getElementById('join-live-room').addEventListener('click', () => {
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code) return setStatus('请输入房号', true);
  roomCode = code;
  connect();
  const join = () => send({ type: 'hx_join_room', code, playerToken, name: localStorage.getItem('yayin_nickname') || '雀友' });
  if (socket.readyState === WebSocket.OPEN) join();
  else socket.addEventListener('open', join, { once: true });
  setStatus(`正在加入房间 ${code}`);
});

copyLiveLink.addEventListener('click', async () => {
  if (!roomCode) return;
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  try {
    await navigator.clipboard.writeText(link);
    setStatus(`邀请链接已复制：${roomCode}`);
  } catch {
    setStatus(`房号：${roomCode}，请手动复制地址栏链接`);
  }
});

window.addEventListener('hex-discard', (event) => {
  if (!roomCode) return;
  send({ type: 'hx_discard', tile: event.detail.tile });
});

window.addEventListener('hex-action', (event) => {
  if (!roomCode) return;
  send(event.detail);
});

document.getElementById('accept-peng-queue').addEventListener('click', () => {
  send({ type: 'hx_peng_queue', action: 'accept' });
  pengDialog.close();
});
document.getElementById('skip-peng-queue').addEventListener('click', () => {
  send({ type: 'hx_peng_queue', action: 'pass' });
  pengDialog.close();
});

if (roomCode) {
  connect();
  roomDialog.showModal();
} else {
  roomDialog.showModal();
}
