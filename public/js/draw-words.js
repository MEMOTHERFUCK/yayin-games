/**
 * 你画我猜 — 精选中文可画词库
 * 每个词条包含 word（答案）、category（分类）、hint（半程提示）
 */

export const DRAW_CATEGORIES = [
  { id: 'all', label: '全部混合' },
  { id: 'animal', label: '动物植物' },
  { id: 'food', label: '美食饮品' },
  { id: 'item', label: '日常物品' },
  { id: 'nature', label: '自然景点' },
  { id: 'idiom', label: '成语故事' },
];

const CATEGORY_LABELS = Object.fromEntries(
  DRAW_CATEGORIES.filter((c) => c.id !== 'all').map((c) => [c.id, c.label])
);

export const DRAW_WORDS = [
  // 动物植物
  { word: '大熊猫', category: 'animal', hint: '爱吃竹子的黑白国宝' },
  { word: '长颈鹿', category: 'animal', hint: '脖子超长的草原动物' },
  { word: '向日葵', category: 'animal', hint: '总是面向太阳的大黄花' },
  { word: '企鹅', category: 'animal', hint: '不会飞却很会游泳的鸟' },
  { word: '仙人掌', category: 'animal', hint: '沙漠里浑身长刺的植物' },
  { word: '萤火虫', category: 'animal', hint: '夏天尾巴会发光的小虫' },
  { word: '章鱼', category: 'animal', hint: '长着八条触手的海底生物' },
  { word: '袋鼠', category: 'animal', hint: '肚子上有育儿袋的跳高选手' },
  { word: '蝴蝶', category: 'animal', hint: '毛毛虫破茧后变身' },
  { word: '螃蟹', category: 'animal', hint: '横着走路、有两只大钳子' },
  { word: '蜗牛', category: 'animal', hint: '背着房子慢慢爬的小动物' },
  { word: '猫头鹰', category: 'animal', hint: '白天睡觉、晚上值班的大眼鸟' },
  { word: '刺猬', category: 'animal', hint: '遇险就缩成带刺小球' },
  { word: '乌龟', category: 'animal', hint: '长寿、背着坚硬龟壳' },
  { word: '变色龙', category: 'animal', hint: '能随环境改变肤色的蜥蜴' },
  { word: '蒲公英', category: 'animal', hint: '一吹就能飘满天的白色绒球' },
  { word: '啄木鸟', category: 'animal', hint: '森林里的树木医生' },
  { word: '孔雀', category: 'animal', hint: '擅长开屏炫耀的华丽大鸟' },
  { word: '海豚', category: 'animal', hint: '聪明又爱跳出水面微笑' },
  { word: '树懒', category: 'animal', hint: '动作超级缓慢、爱倒挂树枝' },
  { word: '蝙蝠', category: 'animal', hint: '夜里倒吊睡觉的哺乳动物' },
  { word: '河马', category: 'animal', hint: '嘴巴张得巨大的水边胖墩' },
  { word: '蜻蜓', category: 'animal', hint: '拥有两对透明翅膀的飞行高手' },
  { word: '松鼠', category: 'animal', hint: '拖着大尾巴抱松果' },
  { word: '火烈鸟', category: 'animal', hint: '粉红色、喜欢单腿站立' },
  { word: '含羞草', category: 'animal', hint: '手指一碰叶子就合拢' },
  { word: '蘑菇', category: 'animal', hint: '雨后林间长出的小伞' },
  { word: '莲花', category: 'animal', hint: '出淤泥而不染的水上名花' },
  { word: '青蛙', category: 'animal', hint: '荷叶上呱呱叫的游泳健将' },
  { word: '骆驼', category: 'animal', hint: '沙漠之舟，背上有驼峰' },
  { word: '梅花鹿', category: 'animal', hint: '身上有斑点、头顶分叉角' },
  { word: '水母', category: 'animal', hint: '透明像伞一样在海里漂浮' },

  // 美食饮品
  { word: '糖葫芦', category: 'food', hint: '竹签串起的红彤彤甜小吃' },
  { word: '小笼包', category: 'food', hint: '皮薄馅多还会爆汁的点心' },
  { word: '珍珠奶茶', category: 'food', hint: '吸管里总能吸到Q弹黑球' },
  { word: '火锅', category: 'food', hint: '冬天围坐一起边涮边吃' },
  { word: '披萨', category: 'food', hint: '切分成三角形的芝士圆饼' },
  { word: '甜甜圈', category: 'food', hint: '中间有个洞的甜点圆环' },
  { word: '冰淇淋', category: 'food', hint: '夏天怕化掉的冰凉甜筒' },
  { word: '西瓜', category: 'food', hint: '绿皮红瓤黑籽的消暑水果' },
  { word: '寿司', category: 'food', hint: '海苔紫菜卷起的米饭料理' },
  { word: '爆米花', category: 'food', hint: '看电影必备的松脆零食' },
  { word: '烤串', category: 'food', hint: '夜市里滋滋冒油的签子美食' },
  { word: '面条', category: 'food', hint: '用筷子挑得长长的热食' },
  { word: '煎饼果子', category: 'food', hint: '早上街头摊开加脆饼卷起' },
  { word: '月饼', category: 'food', hint: '中秋团圆赏月时吃的圆点心' },
  { word: '粽子', category: 'food', hint: '端午节用粽叶包成的三角形' },
  { word: '汉堡', category: 'food', hint: '两片面包夹着肉饼和生菜' },
  { word: '薯条', category: 'food', hint: '沾番茄酱的金黄土豆条' },
  { word: '菠萝', category: 'food', hint: '头上戴绿冠、果皮满是鳞片' },
  { word: '草莓', category: 'food', hint: '红色爱心形、籽长在外面' },
  { word: '棉花糖', category: 'food', hint: '像云朵一样入口即化' },
  { word: '饺子', category: 'food', hint: '元宝形状的传统节庆面食' },
  { word: '咖啡', category: 'food', hint: '提神醒脑的深色香醇饮品' },
  { word: '牛角包', category: 'food', hint: '形状弯弯像牛角的酥脆面包' },
  { word: '葡萄', category: 'food', hint: '一串串紫莹莹的小圆果' },
  { word: '荷包蛋', category: 'food', hint: '平底锅里煎出的圆圆蛋白黄' },
  { word: '香蕉', category: 'food', hint: '弯弯黄色、要剥皮吃' },
  { word: '樱桃', category: 'food', hint: '两颗常连在同一根小茎上' },
  { word: '热狗', category: 'food', hint: '长面包夹着香肠挤芥末酱' },

  // 日常物品
  { word: '雨伞', category: 'item', hint: '下雨天撑开挡水的小棚' },
  { word: '耳机', category: 'item', hint: '戴在头上独享音乐' },
  { word: '望远镜', category: 'item', hint: '能把远方拉到眼前的镜筒' },
  { word: '闹钟', category: 'item', hint: '每天早上准时催你起床' },
  { word: '吹风机', category: 'item', hint: '洗完头呼呼吹热风' },
  { word: '帆船', category: 'item', hint: '借着风力鼓帆航行的船' },
  { word: '吉他', category: 'item', hint: '六根琴弦抱着弹唱' },
  { word: '沙漏', category: 'item', hint: '细沙漏完就算计时结束' },
  { word: '风筝', category: 'item', hint: '靠一根细线在天空翱翔' },
  { word: '热气球', category: 'item', hint: '下面挂着篮子的巨大彩色球' },
  { word: '自行车', category: 'item', hint: '踩着脚踏前进的两轮交通' },
  { word: '照相机', category: 'item', hint: '按下快门就能留住瞬间' },
  { word: '放大镜', category: 'item', hint: '侦探手里常用的圆镜片' },
  { word: '牙刷', category: 'item', hint: '早晚配合泡沫清洁牙齿' },
  { word: '灭火器', category: 'item', hint: '红色瓶身、关键时刻扑火' },
  { word: '书包', category: 'item', hint: '学生背着装满课本去上学' },
  { word: '剪刀', category: 'item', hint: '交叉双刃用来剪纸剪布' },
  { word: '台灯', category: 'item', hint: '晚上伏案读写时照亮桌面' },
  { word: '指南针', category: 'item', hint: '永远为你指明南北方向' },
  { word: '手套', category: 'item', hint: '冬天把五根手指都包起来' },
  { word: '眼镜', category: 'item', hint: '架在鼻梁上的两片透明镜' },
  { word: '行李箱', category: 'item', hint: '出门旅行拖着走的带轮大箱' },
  { word: '电风扇', category: 'item', hint: '夏天转着扇叶吹来凉风' },
  { word: '蜡烛', category: 'item', hint: '生日许愿时吹灭的小火苗' },
  { word: '钥匙', category: 'item', hint: '能打开锁头的小金属齿片' },
  { word: '篮球', category: 'item', hint: '橙色带纹、拍着往篮筐里投' },
  { word: '钢琴', category: 'item', hint: '黑白琴键排列的乐器之王' },
  { word: '毛笔', category: 'item', hint: '写书法画水墨的文房四宝' },

  // 自然景点
  { word: '彩虹', category: 'nature', hint: '雨过天晴挂在天边的七色拱桥' },
  { word: '长城', category: 'nature', hint: '蜿蜒在山脊上的古代防御奇迹' },
  { word: '金字塔', category: 'nature', hint: '沙漠中耸立的巨大三角形建筑' },
  { word: '火山', category: 'nature', hint: '山顶喷发滚烫岩浆与烟柱' },
  { word: '雪人', category: 'nature', hint: '冬天用雪球堆出的圆胖朋友' },
  { word: '瀑布', category: 'nature', hint: '水流从悬崖飞流直下' },
  { word: '摩天轮', category: 'nature', hint: '游乐园里缓缓转动的大圆环' },
  { word: '灯塔', category: 'nature', hint: '海边夜晚为船只照亮航向' },
  { word: '月亮', category: 'nature', hint: '时圆时弯挂在夜空' },
  { word: '流星', category: 'nature', hint: '划过夜空让人许愿的光尾' },
  { word: '冰山', category: 'nature', hint: '浮在海上大部分藏在水下' },
  { word: '海岛', category: 'nature', hint: '四面环海的椰林沙滩' },
  { word: '闪电', category: 'nature', hint: '雷雨天撕裂乌云的折线亮光' },
  { word: '龙卷风', category: 'nature', hint: '连接天地的巨大漏斗气旋' },
  { word: '日出', category: 'nature', hint: '清晨太阳从海平面缓缓升起' },
  { word: '极光', category: 'nature', hint: '极地夜空飘舞的绿色光带' },
  { word: '拱桥', category: 'nature', hint: '倒映在水里像一轮满月' },
  { word: '风车', category: 'nature', hint: '迎着微风旋转的巨大叶片' },

  // 成语故事
  { word: '画蛇添足', category: 'idiom', hint: '四字成语：多此一举反而坏事' },
  { word: '守株待兔', category: 'idiom', hint: '四字成语：靠在树桩等撞来的猎物' },
  { word: '对牛弹琴', category: 'idiom', hint: '四字成语：对着听不懂的人演奏' },
  { word: '井底之蛙', category: 'idiom', hint: '四字成语：以为天空只有井口大' },
  { word: '掩耳盗铃', category: 'idiom', hint: '四字成语：捂住自己耳朵去偷东西' },
  { word: '刻舟求剑', category: 'idiom', hint: '四字成语：在行船上做记号找兵器' },
  { word: '龟兔赛跑', category: 'idiom', hint: '经典寓言：慢的反而先到终点' },
  { word: '狐假虎威', category: 'idiom', hint: '四字成语：借着猛兽的威风吓人' },
  { word: '盲人摸象', category: 'idiom', hint: '四字成语：只凭局部判断整体' },
  { word: '一箭双雕', category: 'idiom', hint: '四字成语：射出一支箭同时获利' },
  { word: '乌鸦喝水', category: 'idiom', hint: '经典寓言：丢石子让水位升高' },
  { word: '亡羊补牢', category: 'idiom', hint: '四字成语：出了损失赶快修补篱笆' },
  { word: '叶公好龙', category: 'idiom', hint: '四字成语：嘴上喜欢真来了却害怕' },
  { word: '画龙点睛', category: 'idiom', hint: '四字成语：关键一笔让作品活起来' },
  { word: '杯弓蛇影', category: 'idiom', hint: '四字成语：把倒影错认成小虫' },
  { word: '骑虎难下', category: 'idiom', hint: '四字成语：事情做到一半进退两难' },
  { word: '草船借箭', category: 'idiom', hint: '三国故事：大雾天用稻草船收箭' },
  { word: '鸡飞狗跳', category: 'idiom', hint: '四字成语：场面一片慌乱喧闹' },
];

export function getCategoryLabel(id) {
  return CATEGORY_LABELS[id] || '综合词库';
}

export function pickWordChoices(category = 'all', usedWords = new Set(), count = 3) {
  let pool =
    category && category !== 'all'
      ? DRAW_WORDS.filter((w) => w.category === category)
      : DRAW_WORDS;
  if (pool.length === 0) pool = DRAW_WORDS;

  const fresh = pool.filter((w) => !usedWords.has(w.word));
  const source = fresh.length >= count ? fresh : pool;

  const copy = source.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length)).map((item) => ({
    ...item,
    categoryLabel: getCategoryLabel(item.category),
  }));
}
