/**
 * 雅弈 · 三国杀（经典标准版全套：25 武将 + 108 张标准牌堆）
 * 数据定义与纯函数工具，服务端与前端共用。
 */

export const FACTIONS = {
  wei: { id: 'wei', name: '魏', color: '#264d84', light: '#dce8f8', accent: '#5a8fd6' },
  shu: { id: 'shu', name: '蜀', color: '#a83226', light: '#f9e1de', accent: '#e05a47' },
  wu: { id: 'wu', name: '吴', color: '#1e6b4a', light: '#dcf3e8', accent: '#3aa878' },
  qun: { id: 'qun', name: '群', color: '#9a6d1f', light: '#f7ecd4', accent: '#d8a642' },
};

export const ROLES = {
  lord: { id: 'lord', name: '主公', color: '#c48b20', desc: '消灭所有反贼和内奸' },
  loyalist: { id: 'loyalist', name: '忠臣', color: '#2b6cb0', desc: '保护主公，消灭所有反贼和内奸' },
  rebel: { id: 'rebel', name: '反贼', color: '#b83227', desc: '击杀主公即可获胜' },
  renegade: { id: 'renegade', name: '内奸', color: '#6b46c1', desc: '先除反贼与忠臣，最后单挑击败主公' },
  teamA: { id: 'teamA', name: '红方', color: '#b83227', desc: '击败对方全部武将' },
  teamB: { id: 'teamB', name: '蓝方', color: '#264d84', desc: '击败对方全部武将' },
};

export const MODES = {
  duel1v1: { id: 'duel1v1', name: '1v1 演武', players: 2, desc: '双人单挑，3–6 分钟快节奏对决' },
  team2v2: { id: 'team2v2', name: '2v2 排位', players: 4, desc: '红蓝双人组队配合，击败敌方全员获胜' },
  id5: { id: 'id5', name: '5人身份局', players: 5, desc: '1主 1忠 2反 1内，经典身份博弈' },
  id8: { id: 'id8', name: '8人军争场', players: 8, desc: '1主 2忠 4反 1内，八人史诗大混战' },
};

export const SUIT_SYMBOL = {
  spade: '♠',
  heart: '♥',
  club: '♣',
  diamond: '♦',
};

export function isRedSuit(suit) {
  return suit === 'heart' || suit === 'diamond';
}

export function isBlackSuit(suit) {
  return suit === 'spade' || suit === 'club';
}

export function rankLabel(rank) {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

/**
 * 标准版全套 25 位经典武将
 */
export const GENERALS = [
  // 魏 (7)
  {
    id: 'caocao', name: '曹操', title: '魏武帝', faction: 'wei', hp: 4, gender: 'M', seal: '操',
    skills: [
      { id: 'jianxiong', name: '奸雄', type: 'trigger', desc: '每当你受到伤害后，可获得对你造成伤害的牌。' },
      { id: 'hujia', name: '护驾', type: 'lord', desc: '主公技：当你需要出【闪】时，可令其他魏势力角色替你出【闪】。' },
    ],
  },
  {
    id: 'simayi', name: '司马懿', title: '狼顾之鬼', faction: 'wei', hp: 3, gender: 'M', seal: '懿',
    skills: [
      { id: 'fankui', name: '反馈', type: 'trigger', desc: '每当你受到伤害后，可获得伤害来源的一张牌。' },
      { id: 'guicai', name: '鬼才', type: 'trigger', desc: '判定牌生效前，可用手牌替换判定牌。' },
    ],
  },
  {
    id: 'xiahoudun', name: '夏侯惇', title: '独眼的罗刹', faction: 'wei', hp: 4, gender: 'M', seal: '惇',
    skills: [
      { id: 'ganglie', name: '刚烈', type: 'trigger', desc: '受到伤害后判定，若不为红桃，来源须弃 2 张手牌或受 1 点伤害。' },
    ],
  },
  {
    id: 'zhangliao', name: '张辽', title: '前将军', faction: 'wei', hp: 4, gender: 'M', seal: '辽',
    skills: [
      { id: 'tuxi', name: '突袭', type: 'trigger', desc: '摸牌阶段可改为从至多 2 名有手牌的对手处各抽取 1 张手牌。' },
    ],
  },
  {
    id: 'xuchu', name: '许褚', title: '虎痴', faction: 'wei', hp: 4, gender: 'M', seal: '褚',
    skills: [
      { id: 'luoyi', name: '裸衣', type: 'trigger', desc: '摸牌阶段少摸 1 张牌，本回合【杀】或【决斗】伤害 +1。' },
    ],
  },
  {
    id: 'guojia', name: '郭嘉', title: '早终的先知', faction: 'wei', hp: 3, gender: 'M', seal: '嘉',
    skills: [
      { id: 'tiandu', name: '天妒', type: 'trigger', desc: '你的判定牌生效后，你立即获得之。' },
      { id: 'yiji', name: '遗计', type: 'trigger', desc: '每受到 1 点伤害，立即摸 2 张牌。' },
    ],
  },
  {
    id: 'zhenji', name: '甄姬', title: '薄幸的美人', faction: 'wei', hp: 3, gender: 'F', seal: '甄',
    skills: [
      { id: 'qingguo', name: '倾国', type: 'convert', desc: '你可以将任意黑色手牌当【闪】使用或打出。' },
      { id: 'luoshen', name: '洛神', type: 'trigger', desc: '准备阶段连续判定，若为黑色则收入手牌并可继续判定。' },
    ],
  },

  // 蜀 (7)
  {
    id: 'liubei', name: '刘备', title: '乱世的枭雄', faction: 'shu', hp: 4, gender: 'M', seal: '备',
    skills: [
      { id: 'rende', name: '仁德', type: 'active', desc: '出牌阶段将手牌交给其他角色，本回合累计给满 2 张时回复 1 点体力。' },
      { id: 'jijiang', name: '激将', type: 'lord', desc: '主公技：需要出【杀】时，可令蜀势力角色代出。' },
    ],
  },
  {
    id: 'guanyu', name: '关羽', title: '美髯公', faction: 'shu', hp: 4, gender: 'M', seal: '羽',
    skills: [
      { id: 'wusheng', name: '武圣', type: 'convert', desc: '你可以将任意红色牌当【杀】使用或打出。' },
    ],
  },
  {
    id: 'zhangfei', name: '张飞', title: '万夫不当', faction: 'shu', hp: 4, gender: 'M', seal: '飞',
    skills: [
      { id: 'paoxiao', name: '咆哮', type: 'lock', desc: '锁定技：出牌阶段使用【杀】无次数限制。' },
    ],
  },
  {
    id: 'zhugeliang', name: '诸葛亮', title: '迟暮的丞相', faction: 'shu', hp: 3, gender: 'M', seal: '亮',
    skills: [
      { id: 'guanxing', name: '观星', type: 'trigger', desc: '准备阶段观察牌堆顶并优化本回合摸牌顺序。' },
      { id: 'kongcheng', name: '空城', type: 'lock', desc: '锁定技：若你没有手牌，不能成为【杀】或【决斗】的目标。' },
    ],
  },
  {
    id: 'zhaoyun', name: '赵云', title: '少年将军', faction: 'shu', hp: 4, gender: 'M', seal: '云',
    skills: [
      { id: 'longdan', name: '龙胆', type: 'convert', desc: '你可以将【杀】当【闪】、【闪】当【杀】使用或打出。' },
    ],
  },
  {
    id: 'machao', name: '马超', title: '一骑当千', faction: 'shu', hp: 4, gender: 'M', seal: '超',
    skills: [
      { id: 'mashu', name: '马术', type: 'lock', desc: '锁定技：你计算与其他角色的距离始终 -1。' },
      { id: 'tieji', name: '铁骑', type: 'trigger', desc: '使用【杀】指定目标后判定，若为红色则该【杀】不可闪避。' },
    ],
  },
  {
    id: 'huangyueying', name: '黄月英', title: '归隐的杰女', faction: 'shu', hp: 3, gender: 'F', seal: '英',
    skills: [
      { id: 'jizhi', name: '集智', type: 'trigger', desc: '每当你使用一张非延时锦囊牌时，摸 1 张牌。' },
      { id: 'qicai', name: '奇才', type: 'lock', desc: '锁定技：你使用锦囊牌无距离限制。' },
    ],
  },

  // 吴 (8)
  {
    id: 'sunquan', name: '孙权', title: '年轻的贤君', faction: 'wu', hp: 4, gender: 'M', seal: '权',
    skills: [
      { id: 'zhiheng', name: '制衡', type: 'active', desc: '出牌阶段限一次：弃置任意张牌，然后摸等量的牌。' },
      { id: 'jiuyuan', name: '救援', type: 'lord', desc: '主公技：吴势力角色对你使用【桃】时额外回复 1 点体力。' },
    ],
  },
  {
    id: 'ganning', name: '甘宁', title: '锦帆游侠', faction: 'wu', hp: 4, gender: 'M', seal: '宁',
    skills: [
      { id: 'qixi', name: '奇袭', type: 'convert', desc: '出牌阶段你可以将任意黑色牌当【过河拆桥】使用。' },
    ],
  },
  {
    id: 'lumeng', name: '吕蒙', title: '白衣渡江', faction: 'wu', hp: 4, gender: 'M', seal: '蒙',
    skills: [
      { id: 'keji', name: '克己', type: 'trigger', desc: '若你于出牌阶段未使用或打出过【杀】，跳过本回合弃牌阶段。' },
    ],
  },
  {
    id: 'huanggai', name: '黄盖', title: '轻身为国', faction: 'wu', hp: 4, gender: 'M', seal: '盖',
    skills: [
      { id: 'kurou', name: '苦肉', type: 'active', desc: '出牌阶段失去 1 点体力，然后摸 2 张牌。' },
    ],
  },
  {
    id: 'zhouyu', name: '周瑜', title: '大都督', faction: 'wu', hp: 3, gender: 'M', seal: '瑜',
    skills: [
      { id: 'yingzi', name: '英姿', type: 'lock', desc: '摸牌阶段你可以额外摸 1 张牌。' },
      { id: 'fanjian', name: '反间', type: 'active', desc: '出牌阶段限一次：令一名角色抽取你 1 张手牌并猜花色，猜错受 1 点伤害。' },
    ],
  },
  {
    id: 'daqiao', name: '大乔', title: '矜持之花', faction: 'wu', hp: 3, gender: 'F', seal: '乔',
    skills: [
      { id: 'guose', name: '国色', type: 'convert', desc: '出牌阶段你可以将任意方块牌当【乐不思蜀】使用。' },
      { id: 'liuli', name: '流离', type: 'trigger', desc: '成为【杀】的目标时，可弃 1 张牌将其转移给攻击范围内的另一名角色。' },
    ],
  },
  {
    id: 'luxun', name: '陆逊', title: '儒生雄才', faction: 'wu', hp: 3, gender: 'M', seal: '逊',
    skills: [
      { id: 'qianxun', name: '谦逊', type: 'lock', desc: '锁定技：你不能成为【顺手牵羊】和【乐不思蜀】的目标。' },
      { id: 'lianying', name: '连营', type: 'trigger', desc: '每当你失去最后一张手牌时，立即摸 1 张牌。' },
    ],
  },
  {
    id: 'sunshangxiang', name: '孙尚香', title: '弓腰姬', faction: 'wu', hp: 3, gender: 'F', seal: '香',
    skills: [
      { id: 'jieyin', name: '结姻', type: 'active', desc: '出牌阶段限一次：弃置 2 张手牌，令你与一名已受伤的男性各回复 1 点体力。' },
      { id: 'xiaoji', name: '枭姬', type: 'trigger', desc: '每当你失去装备区里的一张牌时，立即摸 2 张牌。' },
    ],
  },

  // 群 (3)
  {
    id: 'huatuo', name: '华佗', title: '神医', faction: 'qun', hp: 3, gender: 'M', seal: '佗',
    skills: [
      { id: 'jijiu', name: '急救', type: 'convert', desc: '你的回合外，可将任意红色牌当【桃】使用。' },
      { id: 'qingnang', name: '青囊', type: 'active', desc: '出牌阶段限一次：弃置 1 张手牌，令一名已受伤角色回复 1 点体力。' },
    ],
  },
  {
    id: 'lvbu', name: '吕布', title: '武的化身', faction: 'qun', hp: 4, gender: 'M', seal: '布',
    skills: [
      { id: 'wushuang', name: '无双', type: 'lock', desc: '锁定技：你的【杀】需 2 张【闪】抵消；与你【决斗】对方每次需出 2 张【杀】。' },
    ],
  },
  {
    id: 'diaochan', name: '貂蝉', title: '绝世的舞姬', faction: 'qun', hp: 3, gender: 'F', seal: '蝉',
    skills: [
      { id: 'lijian', name: '离间', type: 'active', desc: '出牌阶段限一次：弃置 1 张牌，令两名男性角色进行【决斗】。' },
      { id: 'biyue', name: '闭月', type: 'trigger', desc: '结束阶段，你摸 1 张牌。' },
    ],
  },
];

export const GENERAL_MAP = Object.fromEntries(GENERALS.map((g) => [g.id, g]));

/**
 * 卡牌类型元数据
 */
export const CARD_META = {
  // 基本牌
  sha: { key: 'sha', name: '杀', category: 'basic', tag: '基本', short: '造成1伤', icon: '⚔️', target: 'attack_range', desc: '对攻击范围内一名角色造成 1 点伤害（需出【闪】抵消）。' },
  shan: { key: 'shan', name: '闪', category: 'basic', tag: '基本', short: '抵消杀', icon: '🛡️', target: 'none', desc: '抵消对你使用的一张【杀】。' },
  tao: { key: 'tao', name: '桃', category: 'basic', tag: '基本', short: '回复1血', icon: '🍑', target: 'self_injured', desc: '回复 1 点体力，或于濒死时救命。' },

  // 即时锦囊
  wuzhong: { key: 'wuzhong', name: '无中生有', category: 'trick', tag: '锦囊', short: '摸2张牌', icon: '📜', target: 'self', desc: '出牌阶段使用，立即摸 2 张牌。' },
  guohe: { key: 'guohe', name: '过河拆桥', category: 'trick', tag: '锦囊', short: '拆对手1牌', icon: '🔥', target: 'other_with_cards', desc: '弃置任意一名有牌角色的一张手牌或装备牌。' },
  shunshou: { key: 'shunshou', name: '顺手牵羊', category: 'trick', tag: '距1锦囊', short: '顺走1牌', icon: '🦊', target: 'dist1_with_cards', desc: '获得距离为 1 的一名角色的一张手牌或装备牌。' },
  juedou: { key: 'juedou', name: '决斗', category: 'trick', tag: '锦囊', short: '轮流出杀', icon: '⚡', target: 'other', desc: '与目标轮流出【杀】，先不出【杀】者受 1 点伤害。' },
  nanman: { key: 'nanman', name: '南蛮入侵', category: 'trick', tag: '群体锦囊', short: '全员出杀', icon: '🐘', target: 'all_others', desc: '所有其他角色依次需打出一张【杀】，否则受 1 点伤害。' },
  wanjian: { key: 'wanjian', name: '万箭齐发', category: 'trick', tag: '群体锦囊', short: '全员出闪', icon: '🏹', target: 'all_others', desc: '所有其他角色依次需打出一张【闪】，否则受 1 点伤害。' },
  taoyuan: { key: 'taoyuan', name: '桃园结义', category: 'trick', tag: '群体锦囊', short: '全员回1血', icon: '🌸', target: 'all', desc: '所有已受伤角色各回复 1 点体力。' },
  wugu: { key: 'wugu', name: '五谷丰登', category: 'trick', tag: '群体锦囊', short: '亮牌选1张', icon: '🌾', target: 'all', desc: '亮出存活人数张牌，按座次每人挑选 1 张收入手牌。' },
  jiedao: { key: 'jiedao', name: '借刀杀人', category: 'trick', tag: '锦囊', short: '缴获武器', icon: '🗡️', target: 'jiedao', desc: '令一名装备武器的角色对其攻击范围内目标出【杀】，否则交出武器。' },
  wuxie: { key: 'wuxie', name: '无懈可击', category: 'trick', tag: '反制锦囊', short: '抵消锦囊', icon: '🌀', target: 'none', desc: '抵消一张目标锦囊牌的效果。' },

  // 延时锦囊
  lebusishu: { key: 'lebusishu', name: '乐不思蜀', category: 'delay', tag: '延时锦囊', short: '跳出牌阶段', icon: '🎭', target: 'other_no_le', desc: '置于目标判定区，判定非红桃则跳过本回合出牌阶段。' },
  shandian: { key: 'shandian', name: '闪电', category: 'delay', tag: '延时锦囊', short: '黑桃2-9雷3', icon: '🌩️', target: 'self_no_shandian', desc: '置于判定区，判定黑桃 2–9 受 3 点雷电伤害，否则传给下家。' },

  // 装备牌 - 武器
  zhuge: { key: 'zhuge', name: '诸葛连弩', category: 'equip', slot: 'weapon', range: 1, tag: '武器·射1', short: '出杀无限', icon: '🏹', desc: '攻击范围 1；出牌阶段使用【杀】无次数限制。' },
  cixiong: { key: 'cixiong', name: '雌雄双股剑', category: 'equip', slot: 'weapon', range: 2, tag: '武器·射2', short: '异性摸牌', icon: '⚔️', desc: '攻击范围 2；对异性出【杀】可令其弃 1 手牌或你摸 1 牌。' },
  qinggang: { key: 'qinggang', name: '青釭剑', category: 'equip', slot: 'weapon', range: 2, tag: '武器·射2', short: '无视防具', icon: '🗡️', desc: '攻击范围 2；出【杀】无视目标防具。' },
  hanbing: { key: 'hanbing', name: '寒冰剑', category: 'equip', slot: 'weapon', range: 2, tag: '武器·射2', short: '弃2代伤害', icon: '❄️', desc: '攻击范围 2；【杀】命中可改为弃置目标至多 2 张牌。' },
  qinglong: { key: 'qinglong', name: '青龙偃月刀', category: 'equip', slot: 'weapon', range: 3, tag: '武器·射3', short: '被闪追杀', icon: '🔱', desc: '攻击范围 3；【杀】被【闪】抵消时可追出一张【杀】。' },
  zhangba: { key: 'zhangba', name: '丈八蛇矛', category: 'equip', slot: 'weapon', range: 3, tag: '武器·射3', short: '2手牌当杀', icon: '🐍', desc: '攻击范围 3；可将任意 2 张手牌当【杀】使用或打出。' },
  guanshi: { key: 'guanshi', name: '贯石斧', category: 'equip', slot: 'weapon', range: 3, tag: '武器·射3', short: '弃2强命中', icon: '🪓', desc: '攻击范围 3；【杀】被闪后可弃 2 张牌强制命中。' },
  fangtian: { key: 'fangtian', name: '方天画戟', category: 'equip', slot: 'weapon', range: 4, tag: '武器·射4', short: '末杀指3人', icon: '⚜️', desc: '攻击范围 4；最后一张手牌是【杀】时可额外指定 2 名目标。' },
  qilin: { key: 'qilin', name: '麒麟弓', category: 'equip', slot: 'weapon', range: 5, tag: '武器·射5', short: '命中弃坐骑', icon: '🎯', desc: '攻击范围 5；【杀】命中可弃置目标一匹坐骑。' },

  // 装备牌 - 防具
  bagua: { key: 'bagua', name: '八卦阵', category: 'equip', slot: 'armor', tag: '防具', short: '判红当闪', icon: '☯️', desc: '需出【闪】时可判定，若为红色视为打出【闪】。' },
  renwang: { key: 'renwang', name: '仁王盾', category: 'equip', slot: 'armor', tag: '防具', short: '免疫黑杀', icon: '🛡️', desc: '锁定技：黑色的【杀】对你无效。' },

  // 装备牌 - 坐骑
  dilu: { key: 'dilu', name: '的卢', category: 'equip', slot: 'plusHorse', tag: '+1 防御马', short: '他人距你+1', icon: '🐎', desc: '+1 坐骑：其他角色计算与你的距离 +1。' },
  jueying: { key: 'jueying', name: '绝影', category: 'equip', slot: 'plusHorse', tag: '+1 防御马', short: '他人距你+1', icon: '🐎', desc: '+1 坐骑：其他角色计算与你的距离 +1。' },
  zhuahuang: { key: 'zhuahuang', name: '爪黄飞电', category: 'equip', slot: 'plusHorse', tag: '+1 防御马', short: '他人距你+1', icon: '🐎', desc: '+1 坐骑：其他角色计算与你的距离 +1。' },
  chitu: { key: 'chitu', name: '赤兔', category: 'equip', slot: 'minusHorse', tag: '-1 进攻马', short: '你距他人-1', icon: '🏇', desc: '-1 坐骑：你计算与其他角色的距离 -1。' },
  dawan: { key: 'dawan', name: '大宛', category: 'equip', slot: 'minusHorse', tag: '-1 进攻马', short: '你距他人-1', icon: '🏇', desc: '-1 坐骑：你计算与其他角色的距离 -1。' },
  zixing: { key: 'zixing', name: '紫骍', category: 'equip', slot: 'minusHorse', tag: '-1 进攻马', short: '你距他人-1', icon: '🏇', desc: '-1 坐骑：你计算与其他角色的距离 -1。' },
};

/**
 * 构建完整 108 张标准版+EX 牌堆
 */
export function buildStandardDeck() {
  const specs = [
    // 杀 (30)
    ['spade', 7, 'sha'], ['spade', 8, 'sha'], ['spade', 8, 'sha'], ['spade', 9, 'sha'], ['spade', 9, 'sha'], ['spade', 10, 'sha'], ['spade', 10, 'sha'],
    ['club', 2, 'sha'], ['club', 3, 'sha'], ['club', 4, 'sha'], ['club', 5, 'sha'], ['club', 6, 'sha'], ['club', 7, 'sha'], ['club', 8, 'sha'],
    ['club', 8, 'sha'], ['club', 9, 'sha'], ['club', 9, 'sha'], ['club', 10, 'sha'], ['club', 10, 'sha'], ['club', 11, 'sha'], ['club', 11, 'sha'],
    ['heart', 10, 'sha'], ['heart', 10, 'sha'], ['heart', 11, 'sha'],
    ['diamond', 6, 'sha'], ['diamond', 7, 'sha'], ['diamond', 8, 'sha'], ['diamond', 9, 'sha'], ['diamond', 10, 'sha'], ['diamond', 13, 'sha'],
    // 闪 (15)
    ['heart', 2, 'shan'], ['heart', 2, 'shan'], ['heart', 13, 'shan'],
    ['diamond', 2, 'shan'], ['diamond', 2, 'shan'], ['diamond', 3, 'shan'], ['diamond', 4, 'shan'], ['diamond', 5, 'shan'],
    ['diamond', 6, 'shan'], ['diamond', 7, 'shan'], ['diamond', 8, 'shan'], ['diamond', 9, 'shan'], ['diamond', 10, 'shan'], ['diamond', 11, 'shan'], ['diamond', 11, 'shan'],
    // 桃 (8)
    ['heart', 3, 'tao'], ['heart', 4, 'tao'], ['heart', 6, 'tao'], ['heart', 7, 'tao'], ['heart', 8, 'tao'], ['heart', 9, 'tao'], ['heart', 12, 'tao'], ['diamond', 12, 'tao'],
    // 无中生有 (4)
    ['heart', 7, 'wuzhong'], ['heart', 8, 'wuzhong'], ['heart', 9, 'wuzhong'], ['heart', 11, 'wuzhong'],
    // 过河拆桥 (6)
    ['spade', 3, 'guohe'], ['spade', 4, 'guohe'], ['spade', 12, 'guohe'], ['club', 3, 'guohe'], ['club', 4, 'guohe'], ['heart', 12, 'guohe'],
    // 顺手牵羊 (5)
    ['spade', 3, 'shunshou'], ['spade', 4, 'shunshou'], ['spade', 11, 'shunshou'], ['diamond', 3, 'shunshou'], ['diamond', 4, 'shunshou'],
    // 决斗 (3)
    ['spade', 1, 'juedou'], ['club', 1, 'juedou'], ['diamond', 1, 'juedou'],
    // 南蛮入侵 (3)
    ['spade', 7, 'nanman'], ['spade', 13, 'nanman'], ['club', 7, 'nanman'],
    // 万箭齐发 (1)
    ['heart', 1, 'wanjian'],
    // 桃园结义 (1)
    ['heart', 1, 'taoyuan'],
    // 五谷丰登 (2)
    ['heart', 3, 'wugu'], ['heart', 4, 'wugu'],
    // 借刀杀人 (2)
    ['club', 12, 'jiedao'], ['club', 13, 'jiedao'],
    // 无懈可击 (4 - 含EX)
    ['spade', 11, 'wuxie'], ['club', 12, 'wuxie'], ['club', 13, 'wuxie'], ['diamond', 12, 'wuxie'],
    // 乐不思蜀 (3)
    ['spade', 6, 'lebusishu'], ['club', 6, 'lebusishu'], ['heart', 6, 'lebusishu'],
    // 闪电 (2 - 含EX)
    ['spade', 1, 'shandian'], ['heart', 12, 'shandian'],
    // 武器 (10)
    ['club', 1, 'zhuge'], ['diamond', 1, 'zhuge'],
    ['spade', 2, 'cixiong'],
    ['spade', 6, 'qinggang'],
    ['spade', 2, 'hanbing'],
    ['spade', 5, 'qinglong'],
    ['spade', 12, 'zhangba'],
    ['diamond', 5, 'guanshi'],
    ['diamond', 12, 'fangtian'],
    ['heart', 5, 'qilin'],
    // 防具 (3)
    ['spade', 2, 'bagua'], ['club', 2, 'bagua'],
    ['club', 2, 'renwang'],
    // +1马 (3)
    ['club', 5, 'dilu'], ['spade', 5, 'jueying'], ['heart', 13, 'zhuahuang'],
    // -1马 (3)
    ['heart', 5, 'chitu'], ['spade', 13, 'dawan'], ['diamond', 13, 'zixing'],
  ];

  return specs.map(([suit, rank, key], idx) => ({
    id: `c_${idx + 1}`,
    suit,
    rank,
    key,
  }));
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function getRolesForMode(modeId) {
  if (modeId === 'duel1v1') return ['teamA', 'teamB'];
  if (modeId === 'team2v2') return ['teamA', 'teamB', 'teamA', 'teamB'];
  if (modeId === 'id8') return ['lord', 'loyalist', 'loyalist', 'rebel', 'rebel', 'rebel', 'rebel', 'renegade'];
  return ['lord', 'loyalist', 'rebel', 'rebel', 'renegade']; // id5
}

/**
 * 计算存活角色 fromSeat 到 toSeat 的距离
 */
export function calcDistance(seats, fromSeat, toSeat) {
  if (fromSeat === toSeat) return 0;
  const alive = seats.filter((s) => s && s.alive);
  const idxA = alive.findIndex((s) => s.seat === fromSeat);
  const idxB = alive.findIndex((s) => s.seat === toSeat);
  if (idxA === -1 || idxB === -1) return 99;
  const n = alive.length;
  const raw = Math.min((idxB - idxA + n) % n, (idxA - idxB + n) % n);

  const src = alive[idxA];
  const dst = alive[idxB];
  let dist = raw;
  if (dst.equip?.plusHorse) dist += 1;
  if (src.equip?.minusHorse) dist -= 1;
  if (src.generalId === 'machao') dist -= 1;
  return Math.max(1, dist);
}

export function getAttackRange(player) {
  if (!player) return 1;
  const w = player.equip?.weapon;
  if (w && CARD_META[w.key]?.range) return CARD_META[w.key].range;
  return 1;
}

export function hasSkill(player, skillId) {
  const g = player?.generalId ? GENERAL_MAP[player.generalId] : null;
  if (!g) return false;
  return g.skills.some((sk) => sk.id === skillId);
}
