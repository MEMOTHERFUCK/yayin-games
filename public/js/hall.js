import { GAME_CATEGORIES, GAMES } from './games-registry.js';

const POETIC_NAMES = [
  '青衫客',
  '听风者',
  '松间月',
  '煮雪人',
  '云山客',
  '竹溪友',
  '临水弈',
  '白鹭洲',
  '秋水心',
  '疏影客',
  '望舒',
  '墨痕',
];

function randomName() {
  return POETIC_NAMES[Math.floor(Math.random() * POETIC_NAMES.length)];
}

function getNickname() {
  let name = localStorage.getItem('yayin_nickname');
  if (!name) {
    name = randomName();
    localStorage.setItem('yayin_nickname', name);
  }
  return name;
}

function extractRoomCode(raw) {
  if (!raw) return '';
  const trimmed = raw.trim();
  const m = trimmed.match(/[?&]room=([A-Za-z0-9]{4,8})/i);
  if (m) return m[1].toUpperCase();
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

// Bespoke inline vector art for each game card (zero external image dependencies)
function buildGameArtworkSvg(artId) {
  if (artId === 'gomoku') {
    return `
      <svg viewBox="0 0 420 180" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="gmWood" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ebd09e"/>
            <stop offset="55%" stop-color="#dfb97c"/>
            <stop offset="100%" stop-color="#c99c5a"/>
          </linearGradient>
          <radialGradient id="gmBlk" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#625f5c"/>
            <stop offset="40%" stop-color="#211f1d"/>
            <stop offset="100%" stop-color="#090908"/>
          </radialGradient>
          <radialGradient id="gmWht" cx="32%" cy="28%" r="75%">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="65%" stop-color="#f2ece0"/>
            <stop offset="100%" stop-color="#c7baa2"/>
          </radialGradient>
        </defs>
        <rect width="420" height="180" fill="url(#gmWood)"/>
        <g stroke="#4f3318" stroke-opacity="0.52" stroke-width="1.2">
          <path d="M0 30 H420 M0 60 H420 M0 90 H420 M0 120 H420 M0 150 H420"/>
          <path d="M30 0 V180 M70 0 V180 M110 0 V180 M150 0 V180 M190 0 V180 M230 0 V180 M270 0 V180 M310 0 V180 M350 0 V180 M390 0 V180"/>
        </g>
        <circle cx="150" cy="90" r="3" fill="#3a230e"/>
        <circle cx="270" cy="90" r="3" fill="#3a230e"/>
        <!-- Decorative winning diagonal -->
        <line x1="150" y1="60" x2="270" y2="120" stroke="#b83b2a" stroke-opacity="0.28" stroke-width="12" stroke-linecap="round"/>
        <g>
          <circle cx="152" cy="63" r="13" fill="rgba(40,22,8,.3)"/>
          <circle cx="150" cy="60" r="13" fill="url(#gmBlk)"/>
          <circle cx="192" cy="63" r="13" fill="rgba(40,22,8,.28)"/>
          <circle cx="190" cy="60" r="13" fill="url(#gmWht)" stroke="#9b8a6f" stroke-width="0.7"/>
          <circle cx="192" cy="93" r="13" fill="rgba(40,22,8,.3)"/>
          <circle cx="190" cy="90" r="13" fill="url(#gmBlk)"/>
          <circle cx="232" cy="93" r="13" fill="rgba(40,22,8,.28)"/>
          <circle cx="230" cy="90" r="13" fill="url(#gmWht)" stroke="#9b8a6f" stroke-width="0.7"/>
          <circle cx="232" cy="123" r="13" fill="rgba(40,22,8,.3)"/>
          <circle cx="230" cy="120" r="13" fill="url(#gmBlk)"/>
          <circle cx="272" cy="123" r="13" fill="rgba(40,22,8,.3)"/>
          <circle cx="270" cy="120" r="13" fill="url(#gmBlk)"/>
          <circle cx="270" cy="120" r="3.4" fill="#c93a2b"/>
          <circle cx="152" cy="123" r="13" fill="rgba(40,22,8,.28)"/>
          <circle cx="150" cy="120" r="13" fill="url(#gmWht)" stroke="#9b8a6f" stroke-width="0.7"/>
        </g>
      </svg>`;
  }

  if (artId === 'mahjong') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="mjBg" cx="45%" cy="35%" r="80%">
            <stop offset="0%" stop-color="#296d52"/>
            <stop offset="100%" stop-color="#174131"/>
          </radialGradient>
        </defs>
        <rect width="360" height="150" fill="url(#mjBg)"/>
        <g transform="translate(64,34)">
          <rect x="0" y="0" width="52" height="72" rx="7" fill="#fbf6eb" stroke="#c8baa0" stroke-width="1.5"/>
          <rect x="0" y="70" width="52" height="6" rx="3" fill="#1d543e"/>
          <text x="26" y="47" text-anchor="middle" font-family="serif" font-size="30" font-weight="900" fill="#b83b2a">中</text>
        </g>
        <g transform="translate(124,28)">
          <rect x="0" y="0" width="52" height="72" rx="7" fill="#fbf6eb" stroke="#c8baa0" stroke-width="1.5"/>
          <rect x="0" y="70" width="52" height="6" rx="3" fill="#1d543e"/>
          <text x="26" y="47" text-anchor="middle" font-family="serif" font-size="30" font-weight="900" fill="#24684b">發</text>
        </g>
        <g transform="translate(184,34)">
          <rect x="0" y="0" width="52" height="72" rx="7" fill="#fbf6eb" stroke="#c8baa0" stroke-width="1.5"/>
          <rect x="0" y="70" width="52" height="6" rx="3" fill="#1d543e"/>
          <rect x="11" y="13" width="30" height="46" rx="4" fill="none" stroke="#2b5f8c" stroke-width="3.2"/>
        </g>
        <g transform="translate(244,40)">
          <rect x="0" y="0" width="52" height="72" rx="7" fill="#fbf6eb" stroke="#c8baa0" stroke-width="1.5"/>
          <rect x="0" y="70" width="52" height="6" rx="3" fill="#1d543e"/>
          <circle cx="26" cy="36" r="18" fill="none" stroke="#24684b" stroke-width="3"/>
          <circle cx="26" cy="36" r="11" fill="#b83b2a"/>
          <circle cx="26" cy="36" r="3.5" fill="#fffdf8"/>
        </g>
      </svg>`;
  }

  if (artId === 'draw') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <rect width="360" height="150" fill="#efe4d0"/>
        <rect x="46" y="16" width="268" height="118" rx="10" fill="#fffdf8" stroke="#cbbba1" stroke-width="2"/>
        <path d="M84 102 Q128 42 178 78 T268 50" fill="none" stroke="#c2592c" stroke-width="4.5" stroke-linecap="round"/>
        <circle cx="114" cy="54" r="16" fill="#ecc34e" opacity="0.88"/>
        <path d="M126 106 C138 86, 162 84, 176 102 C188 90, 212 92, 224 108" fill="none" stroke="#2c7a56" stroke-width="3.6" stroke-linecap="round"/>
        <g transform="translate(262,48) rotate(-26)">
          <rect x="0" y="0" width="46" height="10" rx="3" fill="#d98a1c"/>
          <polygon points="0,0 -12,5 0,10" fill="#f2d5a7"/>
          <polygon points="-8,3 -12,5 -8,7" fill="#1e1c1a"/>
          <rect x="38" y="0" width="10" height="10" rx="2" fill="#d9758d"/>
        </g>
        <g transform="translate(66,110)">
          <circle cx="0" cy="0" r="7" fill="#b83b2a"/>
          <circle cx="18" cy="0" r="7" fill="#2c7a56"/>
          <circle cx="36" cy="0" r="7" fill="#2b699e"/>
        </g>
      </svg>`;
  }

  if (artId === 'zjh') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="zjhBg" cx="50%" cy="42%" r="78%">
            <stop offset="0%" stop-color="#6c1f29"/>
            <stop offset="100%" stop-color="#350d14"/>
          </radialGradient>
        </defs>
        <rect width="360" height="150" fill="url(#zjhBg)"/>
        <rect x="16" y="14" width="328" height="122" rx="60" fill="none" stroke="#d9b25f" stroke-opacity="0.45" stroke-width="2"/>
        <circle cx="84" cy="112" r="14" fill="#d9a648" stroke="#f7e2a8" stroke-width="2"/>
        <circle cx="84" cy="112" r="9" fill="none" stroke="#8f2d36" stroke-width="1.2" stroke-dasharray="3 2"/>
        <circle cx="276" cy="40" r="12" fill="#b83b2a" stroke="#f7e2a8" stroke-width="1.8"/>
        <g transform="translate(180,96)">
          <g transform="rotate(-16) translate(-46,-60)">
            <rect width="58" height="86" rx="7" fill="#fdfaf2" stroke="#cbbba1" stroke-width="1.5"/>
            <text x="9" y="21" font-family="serif" font-size="16" font-weight="900" fill="#1e1b18">A</text>
            <text x="29" y="55" font-size="27" fill="#1e1b18" text-anchor="middle">♠</text>
          </g>
          <g transform="rotate(0) translate(-29,-68)">
            <rect width="58" height="86" rx="7" fill="#fffdf8" stroke="#cbbba1" stroke-width="1.5"/>
            <text x="9" y="21" font-family="serif" font-size="16" font-weight="900" fill="#b42934">A</text>
            <text x="29" y="55" font-size="27" fill="#b42934" text-anchor="middle">♥</text>
          </g>
          <g transform="rotate(16) translate(-12,-60)">
            <rect width="58" height="86" rx="7" fill="#fdfaf2" stroke="#cbbba1" stroke-width="1.5"/>
            <text x="9" y="21" font-family="serif" font-size="16" font-weight="900" fill="#b42934">A</text>
            <text x="29" y="55" font-size="27" fill="#b42934" text-anchor="middle">♦</text>
          </g>
        </g>
      </svg>`;
  }

  if (artId === 'xiangqi') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <rect width="360" height="150" fill="#e9d2aa"/>
        <g stroke="#6c4522" stroke-opacity="0.45" stroke-width="1.2">
          <path d="M24 25 H336 M24 55 H336 M24 95 H336 M24 125 H336"/>
          <path d="M24 25 V125 M68 25 V55 M68 95 V125 M112 25 V55 M112 95 V125 M156 25 V55 M156 95 V125 M200 25 V55 M200 95 V125 M244 25 V55 M244 95 V125 M288 25 V55 M288 95 V125 M336 25 V125"/>
        </g>
        <text x="112" y="80" font-family="serif" font-size="16" font-weight="700" fill="#6b4423" fill-opacity="0.65" text-anchor="middle">楚 河</text>
        <text x="246" y="80" font-family="serif" font-size="16" font-weight="700" fill="#6b4423" fill-opacity="0.65" text-anchor="middle">汉 界</text>
        <g transform="translate(156,42)">
          <circle cx="2" cy="3" r="19" fill="rgba(45,28,12,.22)"/>
          <circle r="19" fill="#f7e6c4" stroke="#8a5a2c" stroke-width="2"/>
          <circle r="15" fill="none" stroke="#b83b2a" stroke-width="1"/>
          <text y="6" font-family="serif" font-size="17" font-weight="900" fill="#b83b2a" text-anchor="middle">帅</text>
        </g>
        <g transform="translate(288,112)">
          <circle cx="2" cy="3" r="19" fill="rgba(45,28,12,.22)"/>
          <circle r="19" fill="#f7e6c4" stroke="#5f472e" stroke-width="2"/>
          <circle r="15" fill="none" stroke="#2c241b" stroke-width="1"/>
          <text y="6" font-family="serif" font-size="17" font-weight="900" fill="#211d18" text-anchor="middle">車</text>
        </g>
      </svg>`;
  }

  if (artId === 'go') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <rect width="360" height="150" fill="#e2c590"/>
        <g stroke="#4b3218" stroke-opacity="0.5" stroke-width="1.2">
          <path d="M0 30 H360 M0 60 H360 M0 90 H360 M0 120 H360"/>
          <path d="M40 0 V150 M80 0 V150 M120 0 V150 M160 0 V150 M200 0 V150 M240 0 V150 M280 0 V150 M320 0 V150"/>
        </g>
        <circle cx="120" cy="60" r="3" fill="#3a230e"/>
        <circle cx="240" cy="90" r="3" fill="#3a230e"/>
        <circle cx="120" cy="60" r="12" fill="#1b1917"/>
        <circle cx="160" cy="60" r="12" fill="#f7f2e7" stroke="#998b73"/>
        <circle cx="160" cy="90" r="12" fill="#1b1917"/>
        <circle cx="200" cy="60" r="12" fill="#1b1917"/>
        <circle cx="200" cy="90" r="12" fill="#f7f2e7" stroke="#998b73"/>
        <circle cx="240" cy="60" r="12" fill="#f7f2e7" stroke="#998b73"/>
      </svg>`;
  }

  if (artId === 'reversi') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <rect width="360" height="150" fill="#2f624d"/>
        <g stroke="#1b3e30" stroke-width="1.5">
          <path d="M90 0 V150 M135 0 V150 M180 0 V150 M225 0 V150 M270 0 V150"/>
          <path d="M90 30 H270 M90 75 H270 M90 120 H270"/>
        </g>
        <circle cx="157.5" cy="52.5" r="16" fill="#f7f3ea"/>
        <circle cx="202.5" cy="52.5" r="16" fill="#171614"/>
        <circle cx="157.5" cy="97.5" r="16" fill="#171614"/>
        <circle cx="202.5" cy="97.5" r="16" fill="#f7f3ea"/>
        <circle cx="247.5" cy="52.5" r="5" fill="#d9efe3" fill-opacity="0.55"/>
      </svg>`;
  }

  if (artId === 'connect4') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <rect width="360" height="150" fill="#e6d6bc"/>
        <rect x="75" y="20" width="210" height="114" rx="12" fill="#8b5a2b"/>
        <g>
          <circle cx="110" cy="48" r="12" fill="#e6d6bc"/>
          <circle cx="145" cy="48" r="12" fill="#e6d6bc"/>
          <circle cx="180" cy="48" r="12" fill="#e6d6bc"/>
          <circle cx="215" cy="48" r="12" fill="#e6d6bc"/>
          <circle cx="250" cy="48" r="12" fill="#e6d6bc"/>

          <circle cx="110" cy="80" r="12" fill="#e6d6bc"/>
          <circle cx="145" cy="80" r="12" fill="#d9a648"/>
          <circle cx="180" cy="80" r="12" fill="#b83b2a"/>
          <circle cx="215" cy="80" r="12" fill="#e6d6bc"/>
          <circle cx="250" cy="80" r="12" fill="#e6d6bc"/>

          <circle cx="110" cy="112" r="12" fill="#b83b2a"/>
          <circle cx="145" cy="112" r="12" fill="#b83b2a"/>
          <circle cx="180" cy="112" r="12" fill="#d9a648"/>
          <circle cx="215" cy="112" r="12" fill="#b83b2a"/>
          <circle cx="250" cy="112" r="12" fill="#d9a648"/>
        </g>
      </svg>`;
  }

  if (artId === 'tank') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="tankHallBg" cx="50%" cy="48%" r="78%">
            <stop offset="0%" stop-color="#4e5c42"/>
            <stop offset="100%" stop-color="#283121"/>
          </radialGradient>
        </defs>
        <rect width="360" height="150" fill="url(#tankHallBg)"/>
        <rect x="14" y="12" width="332" height="126" rx="12" fill="none" stroke="#d4af5c" stroke-opacity="0.45" stroke-width="1.8"/>
        <g fill="#a44830" stroke="#5a2315" stroke-width="1">
          <rect x="34" y="28" width="22" height="11"/><rect x="56" y="28" width="22" height="11"/>
          <rect x="34" y="39" width="22" height="11"/><rect x="56" y="39" width="22" height="11"/>
          <rect x="282" y="96" width="22" height="11"/><rect x="304" y="96" width="22" height="11"/>
          <rect x="282" y="107" width="22" height="11"/><rect x="304" y="107" width="22" height="11"/>
        </g>
        <g fill="#7c8791" stroke="#363e45" stroke-width="1.4">
          <rect x="132" y="64" width="24" height="24" rx="2"/>
          <rect x="204" y="64" width="24" height="24" rx="2"/>
        </g>
        <g transform="translate(104,106)">
          <rect x="-17" y="-15" width="8" height="30" rx="2" fill="#1e242a"/>
          <rect x="9" y="-15" width="8" height="30" rx="2" fill="#1e242a"/>
          <rect x="-10" y="-11" width="20" height="22" rx="3" fill="#2d6e96" stroke="#f2cb72" stroke-width="1.4"/>
          <circle cx="0" cy="0" r="6.5" fill="#4290be" stroke="#f2cb72" stroke-width="1.2"/>
          <rect x="-2.4" y="-22" width="4.8" height="18" rx="1" fill="#f2cb72"/>
        </g>
        <g transform="translate(256,42) rotate(180)">
          <rect x="-17" y="-15" width="8" height="30" rx="2" fill="#261614"/>
          <rect x="9" y="-15" width="8" height="30" rx="2" fill="#261614"/>
          <rect x="-10" y="-11" width="20" height="22" rx="3" fill="#9c2f34" stroke="#f4c27f" stroke-width="1.4"/>
          <circle cx="0" cy="0" r="6.5" fill="#c24646" stroke="#f4c27f" stroke-width="1.2"/>
          <rect x="-2.4" y="-22" width="4.8" height="18" rx="1" fill="#f4c27f"/>
        </g>
        <line x1="104" y1="78" x2="104" y2="48" stroke="#ffe194" stroke-width="3" stroke-linecap="round" stroke-dasharray="9 6"/>
        <line x1="256" y1="68" x2="256" y2="98" stroke="#ff9a76" stroke-width="3" stroke-linecap="round" stroke-dasharray="9 6"/>
        <g fill="#2e7043" fill-opacity="0.86">
          <circle cx="52" cy="112" r="13"/><circle cx="68" cy="108" r="11"/>
          <circle cx="308" cy="36" r="12"/><circle cx="322" cy="44" r="10"/>
        </g>
      </svg>`;
  }

  if (artId === 'monopoly') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="monoHallBg" cx="45%" cy="40%" r="78%">
            <stop offset="0%" stop-color="#287a58"/>
            <stop offset="100%" stop-color="#113c2b"/>
          </radialGradient>
        </defs>
        <rect width="360" height="150" fill="url(#monoHallBg)"/>
        <rect x="12" y="10" width="336" height="130" rx="12" fill="none" stroke="#f5d17a" stroke-opacity="0.52" stroke-width="1.8"/>
        <g transform="translate(26,24)">
          <rect x="0" y="0" width="66" height="102" rx="8" fill="#fbf8f2" stroke="#d9cebc" stroke-width="1.5"/>
          <rect x="0" y="0" width="66" height="22" rx="8" fill="#c93832"/>
          <text x="33" y="15" text-anchor="middle" fill="#fff" font-size="10.5" font-weight="700">外滩</text>
          <text x="33" y="54" text-anchor="middle" font-size="22">🏨</text>
          <text x="33" y="84" text-anchor="middle" fill="#5c5348" font-size="10.5" font-weight="700">¥2200</text>
        </g>
        <g transform="translate(102,24)">
          <rect x="0" y="0" width="66" height="102" rx="8" fill="#fbf8f2" stroke="#d9cebc" stroke-width="1.5"/>
          <rect x="0" y="0" width="66" height="22" rx="8" fill="#2d4799"/>
          <text x="33" y="15" text-anchor="middle" fill="#fff" font-size="10.5" font-weight="700">金融街</text>
          <text x="33" y="54" text-anchor="middle" font-size="22">🏛️</text>
          <text x="33" y="84" text-anchor="middle" fill="#5c5348" font-size="10.5" font-weight="700">¥4000</text>
        </g>
        <g transform="translate(198,32)">
          <rect x="0" y="0" width="44" height="44" rx="9" fill="#fffdf8" stroke="#c9ba9e" stroke-width="1.8"/>
          <circle cx="12" cy="12" r="3.6" fill="#c93832"/><circle cx="32" cy="12" r="3.6" fill="#c93832"/>
          <circle cx="22" cy="22" r="3.6" fill="#c93832"/>
          <circle cx="12" cy="32" r="3.6" fill="#c93832"/><circle cx="32" cy="32" r="3.6" fill="#c93832"/>
        </g>
        <g transform="translate(256,42) rotate(12)">
          <rect x="0" y="0" width="44" height="44" rx="9" fill="#fffdf8" stroke="#c9ba9e" stroke-width="1.8"/>
          <circle cx="13" cy="13" r="3.5" fill="#211d18"/><circle cx="31" cy="13" r="3.5" fill="#211d18"/>
          <circle cx="13" cy="22" r="3.5" fill="#211d18"/><circle cx="31" cy="22" r="3.5" fill="#211d18"/>
          <circle cx="13" cy="31" r="3.5" fill="#211d18"/><circle cx="31" cy="31" r="3.5" fill="#211d18"/>
        </g>
        <rect x="194" y="98" width="140" height="28" rx="14" fill="rgba(255,255,255,0.14)" stroke="rgba(245,209,122,0.55)"/>
        <text x="264" y="116" text-anchor="middle" fill="#f7d983" font-size="11.5" font-weight="700">2–8人 · 地产/欢乐双版</text>
      </svg>`;
  }

  if (artId === 'sgs') {
    return `
      <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="sgsHallBg" cx="45%" cy="40%" r="78%">
            <stop offset="0%" stop-color="#1e4938"/>
            <stop offset="100%" stop-color="#0b1d15"/>
          </radialGradient>
        </defs>
        <rect width="360" height="150" fill="url(#sgsHallBg)"/>
        <rect x="12" y="10" width="336" height="130" rx="12" fill="none" stroke="#f5d17a" stroke-opacity="0.52" stroke-width="1.8"/>
        <g transform="translate(26,26)">
          <rect x="0" y="0" width="36" height="36" rx="8" fill="#264d84" stroke="#f5d17a" stroke-width="1.2"/>
          <text x="18" y="24" text-anchor="middle" fill="#fff8ea" font-size="17" font-weight="900">魏</text>
          <rect x="44" y="0" width="36" height="36" rx="8" fill="#a83226" stroke="#f5d17a" stroke-width="1.2"/>
          <text x="62" y="24" text-anchor="middle" fill="#fff8ea" font-size="17" font-weight="900">蜀</text>
          <rect x="0" y="44" width="36" height="36" rx="8" fill="#1e6b4a" stroke="#f5d17a" stroke-width="1.2"/>
          <text x="18" y="68" text-anchor="middle" fill="#fff8ea" font-size="17" font-weight="900">吴</text>
          <rect x="44" y="44" width="36" height="36" rx="8" fill="#9a6d1f" stroke="#f5d17a" stroke-width="1.2"/>
          <text x="62" y="68" text-anchor="middle" fill="#fff8ea" font-size="17" font-weight="900">群</text>
        </g>
        <g transform="translate(148,28) rotate(-8)">
          <rect x="0" y="0" width="58" height="86" rx="7" fill="#fbf5e8" stroke="#c59c4d" stroke-width="1.8"/>
          <text x="10" y="17" fill="#211d18" font-size="11" font-weight="900">♠A</text>
          <text x="29" y="56" text-anchor="middle" fill="#9c241b" font-size="28" font-weight="900">杀</text>
        </g>
        <g transform="translate(206,24) rotate(2)">
          <rect x="0" y="0" width="58" height="86" rx="7" fill="#fbf5e8" stroke="#c59c4d" stroke-width="1.8"/>
          <text x="10" y="17" fill="#c03126" font-size="11" font-weight="900">♦2</text>
          <text x="29" y="56" text-anchor="middle" fill="#255d8f" font-size="28" font-weight="900">闪</text>
        </g>
        <g transform="translate(264,28) rotate(10)">
          <rect x="0" y="0" width="58" height="86" rx="7" fill="#fbf5e8" stroke="#c59c4d" stroke-width="1.8"/>
          <text x="10" y="17" fill="#c03126" font-size="11" font-weight="900">♥8</text>
          <text x="29" y="56" text-anchor="middle" fill="#227a52" font-size="28" font-weight="900">桃</text>
        </g>
        <text x="66" y="128" text-anchor="middle" fill="#f7d983" font-size="11" font-weight="700">25 标包名将</text>
      </svg>`;
  }

  // doudizhu (bamboo-jade felt table with 王炸 + 2 fan)
  return `
    <svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="ddzBg" cx="50%" cy="40%" r="80%">
          <stop offset="0%" stop-color="#297556"/>
          <stop offset="100%" stop-color="#103828"/>
        </radialGradient>
      </defs>
      <rect width="360" height="150" fill="url(#ddzBg)"/>
      <rect x="16" y="14" width="328" height="122" rx="60" fill="none" stroke="#d9b25f" stroke-opacity="0.46" stroke-width="2"/>
      <g transform="translate(180,98)">
        <g transform="rotate(-17) translate(-52,-60)">
          <rect width="58" height="86" rx="7" fill="#fffdf8" stroke="#c3b49b" stroke-width="1.5"/>
          <text x="10" y="20" font-family="serif" font-size="11" font-weight="900" fill="#b82924">大</text>
          <text x="10" y="33" font-family="serif" font-size="11" font-weight="900" fill="#b82924">王</text>
          <path d="M22 60 L25 46 L33 53 L41 46 L44 60 Z" fill="#d9a12b" stroke="#8f1d21" stroke-width="1.3"/>
        </g>
        <g transform="rotate(-1) translate(-29,-68)">
          <rect width="58" height="86" rx="7" fill="#fffdf8" stroke="#c3b49b" stroke-width="1.5"/>
          <text x="10" y="20" font-family="serif" font-size="11" font-weight="900" fill="#1d583e">小</text>
          <text x="10" y="33" font-family="serif" font-size="11" font-weight="900" fill="#1d583e">王</text>
          <path d="M33 43 L42 54 L33 65 L24 54 Z" fill="#2c7a56" stroke="#183f2d" stroke-width="1.2"/>
        </g>
        <g transform="rotate(15) translate(-6,-60)">
          <rect width="58" height="86" rx="7" fill="#fdfaf2" stroke="#c3b49b" stroke-width="1.5"/>
          <text x="10" y="22" font-family="serif" font-size="16" font-weight="900" fill="#1e1b18">2</text>
          <text x="29" y="55" font-size="26" fill="#1e1b18" text-anchor="middle">♠</text>
        </g>
      </g>
    </svg>`;
}

// UI references
const ui = {
  featuredSlot: document.getElementById('featured-slot'),
  categoryTabs: document.getElementById('category-tabs'),
  gamesGrid: document.getElementById('games-grid'),
  statPlayable: document.getElementById('stat-playable'),
  statUpcoming: document.getElementById('stat-upcoming'),
  statOnlineRooms: document.getElementById('stat-online-rooms'),

  quickJoinForm: document.getElementById('quick-join-form'),
  quickRoomInput: document.getElementById('quick-room-input'),

  btnEditNickname: document.getElementById('btn-edit-nickname'),
  nickLabel: document.getElementById('hall-nickname-label'),

  nicknameModal: document.getElementById('nickname-modal'),
  btnCloseNick: document.getElementById('btn-close-nick'),
  nicknameForm: document.getElementById('nickname-form'),
  inputHallNick: document.getElementById('input-hall-nick'),
  btnRandomHallNick: document.getElementById('btn-random-hall-nick'),

  previewModal: document.getElementById('preview-modal'),
  previewModalSeal: document.getElementById('preview-modal-seal'),
  previewModalTitle: document.getElementById('preview-modal-title'),
  previewModalDesc: document.getElementById('preview-modal-desc'),
  previewModalRoadmap: document.getElementById('preview-modal-roadmap'),
  btnClosePreview: document.getElementById('btn-close-preview'),
  btnPreviewOk: document.getElementById('btn-preview-ok'),

  toastContainer: document.getElementById('toast-container'),
};

let activeCategory = 'all';
let liveStats = {};

function showToast(message, variant = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.textContent = message;
  ui.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.25s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 260);
  }, 2500);
}

function renderNickname() {
  const n = getNickname();
  ui.nickLabel.textContent = n;
}

function renderFeatured() {
  const featured = GAMES.find((g) => g.featured && g.status === 'playable') || GAMES.find((g) => g.status === 'playable');
  if (!featured) return;

  const s = liveStats[featured.id];
  const liveText = s && s.rooms > 0 ? `${s.rooms} 间对局中` : '免注册 · 秒开房';

  ui.featuredSlot.innerHTML = '';

  const art = document.createElement('div');
  art.className = 'featured-art';
  art.innerHTML = buildGameArtworkSvg(featured.art);

  const badge = document.createElement('span');
  badge.className = 'featured-badge';
  badge.textContent = '主打推荐';
  art.appendChild(badge);

  const livePill = document.createElement('span');
  livePill.className = 'featured-live-pill';
  livePill.textContent = liveText;
  art.appendChild(livePill);

  const body = document.createElement('div');
  body.className = 'featured-body';

  const head = document.createElement('div');
  head.className = 'featured-head';
  const seal = document.createElement('span');
  seal.className = 'mini-seal';
  seal.style.background = featured.sealColor;
  seal.textContent = featured.seal;
  const title = document.createElement('h2');
  title.className = 'featured-title';
  title.textContent = featured.name;
  head.append(seal, title);

  const desc = document.createElement('p');
  desc.className = 'featured-desc';
  desc.textContent = featured.description;

  const tags = document.createElement('div');
  tags.className = 'card-tags';
  for (const t of featured.tags) {
    const tag = document.createElement('span');
    tag.className = 'card-tag';
    tag.textContent = t;
    tags.appendChild(tag);
  }

  const footer = document.createElement('div');
  footer.className = 'featured-footer';
  const meta = document.createElement('span');
  meta.className = 'featured-meta';
  meta.textContent = `${featured.players} · ${featured.duration}`;
  const cta = document.createElement('a');
  cta.className = 'btn btn-primary';
  cta.href = featured.route;
  cta.textContent = '进入五子棋 →';
  footer.append(meta, cta);

  body.append(head, desc, tags, footer);
  ui.featuredSlot.append(art, body);
}

function renderCategories() {
  ui.categoryTabs.textContent = '';
  for (const cat of GAME_CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-tab${activeCategory === cat.id ? ' active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', activeCategory === cat.id ? 'true' : 'false');
    btn.textContent = cat.label;
    btn.addEventListener('click', () => {
      activeCategory = cat.id;
      renderCategories();
      renderCatalog();
    });
    ui.categoryTabs.appendChild(btn);
  }
}

function openPreviewModal(game) {
  ui.previewModalSeal.textContent = game.seal;
  ui.previewModalSeal.style.background = game.sealColor;
  ui.previewModalTitle.textContent = game.name;
  ui.previewModalDesc.textContent = game.description;
  ui.previewModalRoadmap.textContent = game.roadmap || '即将开放房号联机与本地练习模式。';
  ui.previewModal.classList.remove('hidden');
}

function renderCatalog() {
  const filtered = activeCategory === 'all' ? GAMES : GAMES.filter((g) => g.category === activeCategory);
  ui.gamesGrid.textContent = '';

  for (const game of filtered) {
    const isPlayable = game.status === 'playable';
    const card = document.createElement(isPlayable ? 'a' : 'div');
    card.className = `game-card${isPlayable ? '' : ' is-soon'}`;
    if (isPlayable) {
      card.href = game.route;
    } else {
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.addEventListener('click', () => openPreviewModal(game));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPreviewModal(game);
        }
      });
    }

    const art = document.createElement('div');
    art.className = 'game-card-art';
    art.innerHTML = buildGameArtworkSvg(game.art);

    const statusBadge = document.createElement('span');
    statusBadge.className = `status-badge art-status ${isPlayable ? 'status-live' : 'status-soon'}`;
    const stat = liveStats[game.id];
    statusBadge.textContent = isPlayable
      ? stat && stat.rooms > 0
        ? `${stat.rooms} 桌进行中`
        : '立即开玩'
      : '筹备中';
    art.appendChild(statusBadge);

    const body = document.createElement('div');
    body.className = 'game-card-body';

    const titleRow = document.createElement('div');
    titleRow.className = 'game-card-title-row';
    const seal = document.createElement('span');
    seal.className = 'mini-seal';
    seal.style.width = '24px';
    seal.style.height = '24px';
    seal.style.fontSize = '13px';
    seal.style.background = game.sealColor;
    seal.textContent = game.seal;
    const h3 = document.createElement('h3');
    h3.className = 'game-card-title';
    h3.textContent = game.name;
    const catLabel = document.createElement('span');
    catLabel.className = 'game-card-cat';
    catLabel.textContent = game.categoryLabel;
    titleRow.append(seal, h3, catLabel);

    const desc = document.createElement('p');
    desc.className = 'game-card-desc';
    desc.textContent = game.description;

    const foot = document.createElement('div');
    foot.className = 'game-card-foot';
    const info = document.createElement('span');
    info.textContent = `${game.players} · ${game.duration}`;
    const cta = document.createElement('span');
    cta.className = 'game-card-cta';
    cta.textContent = isPlayable ? '进入对弈 →' : '查看预告';
    foot.append(info, cta);

    body.append(titleRow, desc, foot);
    card.append(art, body);
    ui.gamesGrid.appendChild(card);
  }

  // Subtle future expansion slot when viewing all games
  if (activeCategory === 'all') {
    const slot = document.createElement('div');
    slot.className = 'add-slot-card';
    slot.innerHTML = `
      <div class="add-slot-icon" aria-hidden="true">＋</div>
      <div class="add-slot-title">更多游戏持续扩充</div>
      <div class="add-slot-desc">后续新增的游戏将自动出现在大厅目录，共享昵称与房号直达入口。</div>
    `;
    ui.gamesGrid.appendChild(slot);
  }
}

function updateSummaryCounts() {
  const playable = GAMES.filter((g) => g.status === 'playable').length;
  const upcoming = GAMES.length - playable;
  ui.statPlayable.textContent = `${playable} 款已上线`;
  ui.statUpcoming.textContent = `${upcoming} 款筹备中`;

  const totalRooms = Object.values(liveStats).reduce((acc, s) => acc + (s?.rooms || 0), 0);
  ui.statOnlineRooms.textContent = totalRooms > 0 ? `当前 ${totalRooms} 间活跃房间` : '随时开房联机';
}

async function fetchLiveStats() {
  try {
    const res = await fetch('/api/games/stats');
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.stats) {
      liveStats = data.stats;
      updateSummaryCounts();
      renderFeatured();
      renderCatalog();
    }
  } catch {
    // non-fatal
  }
}

// Quick room jump from hall header
ui.quickJoinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = extractRoomCode(ui.quickRoomInput.value);
  if (code.length < 4) {
    showToast('请输入有效的六位房号', 'error');
    ui.quickRoomInput.focus();
    return;
  }
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    if (!res.ok) {
      showToast('未找到该房间，请核对六位房号', 'error');
      return;
    }
    const info = await res.json();
    const gameType = info.gameType || 'gomoku';
    window.location.href = `/games/${encodeURIComponent(gameType)}/?room=${encodeURIComponent(info.code)}`;
  } catch {
    showToast('查询房间失败，请稍后重试', 'error');
  }
});

// Nickname modal
ui.btnEditNickname.addEventListener('click', () => {
  ui.inputHallNick.value = getNickname();
  ui.nicknameModal.classList.remove('hidden');
  ui.inputHallNick.focus();
});
ui.btnCloseNick.addEventListener('click', () => ui.nicknameModal.classList.add('hidden'));
ui.nicknameModal.addEventListener('click', (e) => {
  if (e.target === ui.nicknameModal) ui.nicknameModal.classList.add('hidden');
});
ui.btnRandomHallNick.addEventListener('click', () => {
  ui.inputHallNick.value = randomName();
});
ui.nicknameForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const next = ui.inputHallNick.value.trim().slice(0, 16) || randomName();
  localStorage.setItem('yayin_nickname', next);
  renderNickname();
  ui.nicknameModal.classList.add('hidden');
  showToast(`已更新昵称为「${next}」`, 'success');
});

// Preview modal
const closePreview = () => ui.previewModal.classList.add('hidden');
ui.btnClosePreview.addEventListener('click', closePreview);
ui.btnPreviewOk.addEventListener('click', closePreview);
ui.previewModal.addEventListener('click', (e) => {
  if (e.target === ui.previewModal) closePreview();
});

// Initial render
renderNickname();
updateSummaryCounts();
renderFeatured();
renderCategories();
renderCatalog();
fetchLiveStats();
setInterval(fetchLiveStats, 20_000);
