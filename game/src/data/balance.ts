// JohnFlorr 玩法数值与原型表（程序化 2D 版）
// 数值口径遵循 docs/game-spec.md；花瓣/怪物等级倍率在此统一计算。

export const VIEW_W = 1920;
export const VIEW_H = 1088;

// ---- 等级体系 ----
export const TIERS = [
  'common',
  'unusual',
  'rare',
  'epic',
  'legendary',
  'mythic',
  'ultra',
  'super',
  'eternal',
  'omega',
  'unique',
] as const;
export type Tier = (typeof TIERS)[number];

export interface TierMeta {
  name: string;
  color: string;
  killStars: number;
  buyStars: number;
  petalMul: number;
}

export const TIER_META: Record<Tier, TierMeta> = {
  common: { name: '普通', color: '#d8d8d8', killStars: 1, buyStars: 1, petalMul: 1 },
  unusual: { name: '罕见', color: '#7ed957', killStars: 3, buyStars: 8, petalMul: 3 },
  rare: { name: '稀有', color: '#5c9cff', killStars: 10, buyStars: 40, petalMul: 9 },
  epic: { name: '史诗', color: '#b56bff', killStars: 20, buyStars: 70, petalMul: 27 },
  legendary: { name: '传说', color: '#ff7f3f', killStars: 50, buyStars: 170, petalMul: 81 },
  mythic: { name: '神话', color: '#ff4d4d', killStars: 120, buyStars: 300, petalMul: 243 },
  ultra: { name: '超越', color: '#ff5fd6', killStars: 240, buyStars: 600, petalMul: 729 },
  super: { name: '超级', color: '#ffd23f', killStars: 500, buyStars: 1150, petalMul: 2187 },
  eternal: { name: '永恒', color: '#3fffd2', killStars: 1000, buyStars: 3000, petalMul: 6561 },
  omega: { name: '欧米伽', color: '#ff9d3f', killStars: 2000, buyStars: 6789, petalMul: 19683 },
  unique: { name: '无双', color: '#f0f0ff', killStars: 6666, buyStars: 12345, petalMul: 59049 },
};

export const tierIndex = (t: Tier): number => TIERS.indexOf(t);

// ---- 花瓣 ----
export type PetalCategory = 'attack' | 'heal' | 'support' | 'ranged';
export type DamageType = 'physical' | 'electric' | 'poison' | 'heal' | 'utility';
export type BodyType = 'organic' | 'mechanical' | 'armored' | 'aquatic';
export type PetalKind =
  | 'tooth' | 'fang' | 'tire' | 'rotor' | 'trash' | 'mandible' | 'battery'
  | 'meat' | 'leaf' | 'flower' | 'honey'
  | 'eye' | 'leg' | 'shell' | 'shock' | 'pollen'
  | 'venom' | 'algae' | 'dew' | 'coil' | 'iris';

export interface PetalDef {
  id: PetalKind;
  name: string;
  category: PetalCategory;
  desc: string;
  color: string;
  // common 基础值；高等级按 petalMul 放大
  damage?: number;
  healPerSec?: number;
  moveBonus?: number; // 0.02 = +2%
  visionBonus?: number; // 0.12
  armorBonus?: number;
  knockback?: number; // px
  lifesteal?: number; // 0.1 = 10%
  rangePx?: number; // ranged 射程
  cooldown?: number; // ranged 冷却秒
  damageType?: DamageType;
  tags?: string[];
}

export const PETALS: Record<PetalKind, PetalDef> = {
  tooth: { id: 'tooth', name: '牙', category: 'attack', desc: '伤害较低，能吸血', color: '#f2f2f2', damage: 4, lifesteal: 0.1 },
  fang: { id: 'fang', name: '尖牙', category: 'attack', desc: '伤害中等，吸血更强', color: '#ffe08a', damage: 7, lifesteal: 0.2 },
  tire: { id: 'tire', name: '轮胎', category: 'attack', desc: '伤害中等，附带强击退', color: '#3a3a3a', damage: 6, knockback: 70 },
  rotor: { id: 'rotor', name: '旋翼', category: 'attack', desc: '伤害高，加快速度', color: '#c9d4e0', damage: 10, moveBonus: 0.08 },
  trash: { id: 'trash', name: '垃圾', category: 'attack', desc: '伤害较高', color: '#6d7a55', damage: 9 },
  mandible: { id: 'mandible', name: '大颚', category: 'attack', desc: '伤害高', color: '#8a5a32', damage: 11 },
  battery: { id: 'battery', name: '电池', category: 'attack', desc: '范围伤害，水中更强', color: '#ffd23f', damage: 5, knockback: 10 },
  meat: { id: 'meat', name: '肉', category: 'heal', desc: '缓慢回血', color: '#ff8b8b', healPerSec: 0.6 },
  leaf: { id: 'leaf', name: '叶子', category: 'heal', desc: '中等回血', color: '#6fbf5a', healPerSec: 1 },
  flower: { id: 'flower', name: '花朵', category: 'heal', desc: '较高回血', color: '#ff8fd0', healPerSec: 1.5 },
  honey: { id: 'honey', name: '蜜', category: 'heal', desc: '回血很高，但更容易引怪', color: '#ffc14d', healPerSec: 2.2 },
  eye: { id: 'eye', name: '眼', category: 'support', desc: '放大视野范围', color: '#9fd8ff', visionBonus: 0.12 },
  leg: { id: 'leg', name: '腿', category: 'support', desc: '加快移动速度', color: '#b9e04a', moveBonus: 0.02 },
  shell: { id: 'shell', name: '甲壳', category: 'support', desc: '大幅提高护甲值', color: '#b0986a', armorBonus: 0.5 },
  shock: { id: 'shock', name: '电流弹', category: 'ranged', desc: '自动锁定最近怪，命中硬直', color: '#7fd6ff', damage: 6, rangePx: 420, cooldown: 1.2 },
  pollen: { id: 'pollen', name: '花粉', category: 'ranged', desc: '向四个方向发射', color: '#ffe08a', damage: 5, rangePx: 320, cooldown: 0.9 },
  venom: { id: 'venom', name: '毒腺', category: 'attack', desc: '攻击附带毒伤（下水道特产）', color: '#9dff57', damage: 6 },
  algae: { id: 'algae', name: '水藻', category: 'support', desc: '大幅降低水流推力与减速', color: '#3fbf7f', moveBonus: 0.05 },
  dew: { id: 'dew', name: '净化露珠', category: 'heal', desc: '回血，并持续清除污染层数', color: '#7fd6ff', healPerSec: 0.8 },
  coil: { id: 'coil', name: '电磁花', category: 'ranged', desc: '自动锁定最近怪的电球', color: '#b3f0ff', damage: 8, rangePx: 380, cooldown: 1.1 },
  iris: { id: 'iris', name: '鸢尾', category: 'support', desc: '大幅放大视野范围（花园特产）', color: '#c9a0ff', visionBonus: 0.18 },
};

// ---- 怪物 ----
export type MonsterKind =
  | 'rat' | 'dog' | 'cat' | 'roach' | 'drone' | 'watertruck' | 'toycar'
  | 'antnest' | 'ant' | 'patrol'
  // 下水道「奔流管网」
  | 'sewerrat' | 'toxisnail' | 'leech' | 'crab' | 'frog' | 'turtle' | 'jelly'
  // 花园「密语花园」
  | 'aphid' | 'spider' | 'ladybug' | 'bee' | 'wasp' | 'worm' | 'mantis' | 'hive'
  // 训练场专用靶子，不进入普通刷怪池
  | 'trainingdummy';

export type MonsterBehavior = 'melee' | 'ranged' | 'charger' | 'nest' | 'summoner';

export interface MonsterDrop {
  petal: PetalKind;
  chance: number;
}

export interface MonsterDef {
  id: MonsterKind;
  name: string;
  baseHp: number;
  baseDamage: number;
  baseXp: number;
  speed: number;
  size: number; // 相对主角 120px 的显示高度倍率
  color: string;
  behavior: MonsterBehavior;
  drops: MonsterDrop[];
  attackRange?: number;
  attackCooldown?: number;
  projectileSpeed?: number;
  chargeSpeed?: number;
  chargeCooldown?: number;
  summonKind?: MonsterKind; // summoner 召唤的怪物种类，默认 drone
  bodyType?: BodyType;
  tags?: string[];
  training?: boolean;
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  rat: { id: 'rat', name: '老鼠', baseHp: 24, baseDamage: 4, baseXp: 5, speed: 130, size: 0.35, color: '#8a7a72', behavior: 'melee', attackRange: 34, attackCooldown: 0.7, drops: [{ petal: 'tooth', chance: 0.2 }, { petal: 'trash', chance: 0.1 }, { petal: 'meat', chance: 0.15 }] },
  dog: { id: 'dog', name: '野狗', baseHp: 70, baseDamage: 12, baseXp: 12, speed: 175, size: 0.53, color: '#6b5a4a', behavior: 'charger', attackRange: 40, attackCooldown: 1.4, chargeSpeed: 430, drops: [{ petal: 'fang', chance: 0.12 }, { petal: 'meat', chance: 0.15 }, { petal: 'tooth', chance: 0.05 }] },
  cat: { id: 'cat', name: '野猫', baseHp: 45, baseDamage: 8, baseXp: 10, speed: 200, size: 0.43, color: '#c9905a', behavior: 'melee', attackRange: 30, attackCooldown: 0.8, drops: [{ petal: 'fang', chance: 0.08 }, { petal: 'eye', chance: 0.06 }, { petal: 'leg', chance: 0.06 }, { petal: 'meat', chance: 0.1 }] },
  roach: { id: 'roach', name: '蟑螂', baseHp: 16, baseDamage: 2, baseXp: 4, speed: 120, size: 0.27, color: '#4a3226', behavior: 'melee', attackRange: 22, attackCooldown: 0.4, drops: [{ petal: 'trash', chance: 0.15 }, { petal: 'leaf', chance: 0.08 }, { petal: 'meat', chance: 0.1 }] },
  drone: { id: 'drone', name: '军用无人机', baseHp: 60, baseDamage: 10, baseXp: 20, speed: 120, size: 0.83, color: '#3a4650', behavior: 'ranged', attackRange: 300, attackCooldown: 1.8, projectileSpeed: 420, drops: [{ petal: 'battery', chance: 0.12 }, { petal: 'rotor', chance: 0.08 }, { petal: 'shock', chance: 0.06 }] },
  watertruck: { id: 'watertruck', name: '洒水车', baseHp: 180, baseDamage: 6, baseXp: 30, speed: 90, size: 1.0, color: '#4a8fd0', behavior: 'ranged', attackRange: 340, attackCooldown: 2.2, projectileSpeed: 300, drops: [{ petal: 'tire', chance: 0.15 }, { petal: 'battery', chance: 0.05 }, { petal: 'meat', chance: 0.08 }] },
  toycar: { id: 'toycar', name: '玩具汽车', baseHp: 80, baseDamage: 15, baseXp: 18, speed: 140, size: 0.58, color: '#d84a4a', behavior: 'charger', attackRange: 50, attackCooldown: 2.0, chargeSpeed: 520, drops: [{ petal: 'tire', chance: 0.12 }, { petal: 'battery', chance: 0.08 }] },
  antnest: { id: 'antnest', name: '蚂蚁洞', baseHp: 120, baseDamage: 0, baseXp: 30, speed: 0, size: 1.0, color: '#a5723f', behavior: 'nest', attackRange: 0, drops: [{ petal: 'mandible', chance: 0.25 }, { petal: 'meat', chance: 0.1 }] },
  ant: { id: 'ant', name: '蚂蚁', baseHp: 10, baseDamage: 3, baseXp: 2, speed: 110, size: 0.2, color: '#2f2018', behavior: 'melee', attackRange: 18, attackCooldown: 0.5, drops: [{ petal: 'mandible', chance: 0.05 }, { petal: 'meat', chance: 0.05 }] },
  patrol: { id: 'patrol', name: '巡逻无人机', baseHp: 220, baseDamage: 14, baseXp: 60, speed: 100, size: 1.17, color: '#e0a02f', behavior: 'summoner', attackRange: 360, attackCooldown: 2.6, projectileSpeed: 380, drops: [{ petal: 'battery', chance: 0.15 }, { petal: 'rotor', chance: 0.1 }, { petal: 'shock', chance: 0.05 }] },
  // ---- 下水道「奔流管网」 ----
  sewerrat: { id: 'sewerrat', name: '下水道老鼠', baseHp: 20, baseDamage: 5, baseXp: 6, speed: 150, size: 0.32, color: '#6a7a68', behavior: 'melee', attackRange: 30, attackCooldown: 0.6, drops: [{ petal: 'venom', chance: 0.12 }, { petal: 'tooth', chance: 0.15 }, { petal: 'meat', chance: 0.1 }] },
  toxisnail: { id: 'toxisnail', name: '毒蜗牛', baseHp: 40, baseDamage: 6, baseXp: 9, speed: 60, size: 0.4, color: '#7fc97f', behavior: 'melee', attackRange: 26, attackCooldown: 0.9, drops: [{ petal: 'venom', chance: 0.2 }, { petal: 'shell', chance: 0.1 }, { petal: 'leaf', chance: 0.08 }] },
  leech: { id: 'leech', name: '水蛭', baseHp: 30, baseDamage: 7, baseXp: 10, speed: 140, size: 0.3, color: '#8a3f4a', behavior: 'charger', attackRange: 34, attackCooldown: 1.6, chargeSpeed: 460, drops: [{ petal: 'venom', chance: 0.15 }, { petal: 'meat', chance: 0.12 }, { petal: 'dew', chance: 0.08 }] },
  crab: { id: 'crab', name: '螃蟹', baseHp: 90, baseDamage: 10, baseXp: 16, speed: 90, size: 0.5, color: '#d0785a', behavior: 'melee', attackRange: 32, attackCooldown: 1.0, drops: [{ petal: 'shell', chance: 0.18 }, { petal: 'algae', chance: 0.15 }, { petal: 'dew', chance: 0.1 }] },
  frog: { id: 'frog', name: '绿青蛙', baseHp: 55, baseDamage: 12, baseXp: 14, speed: 120, size: 0.45, color: '#6fbf5a', behavior: 'charger', attackRange: 40, attackCooldown: 1.8, chargeSpeed: 500, drops: [{ petal: 'venom', chance: 0.15 }, { petal: 'algae', chance: 0.12 }, { petal: 'meat', chance: 0.1 }] },
  turtle: { id: 'turtle', name: '铁壳鳄龟', baseHp: 240, baseDamage: 14, baseXp: 30, speed: 70, size: 0.8, color: '#5a7a4a', behavior: 'melee', attackRange: 40, attackCooldown: 1.2, drops: [{ petal: 'shell', chance: 0.2 }, { petal: 'algae', chance: 0.15 }, { petal: 'dew', chance: 0.1 }] },
  jelly: { id: 'jelly', name: '漂流水母', baseHp: 45, baseDamage: 9, baseXp: 15, speed: 100, size: 0.5, color: '#c98fd8', behavior: 'ranged', attackRange: 280, attackCooldown: 1.7, projectileSpeed: 320, drops: [{ petal: 'coil', chance: 0.15 }, { petal: 'battery', chance: 0.1 }, { petal: 'algae', chance: 0.12 }] },
  // ---- 花园「密语花园」 ----
  aphid: { id: 'aphid', name: '蚜虫', baseHp: 12, baseDamage: 2, baseXp: 3, speed: 130, size: 0.2, color: '#a8d84a', behavior: 'melee', attackRange: 16, attackCooldown: 0.4, drops: [{ petal: 'leaf', chance: 0.15 }, { petal: 'meat', chance: 0.08 }, { petal: 'iris', chance: 0.04 }] },
  spider: { id: 'spider', name: '蜘蛛', baseHp: 35, baseDamage: 8, baseXp: 11, speed: 110, size: 0.35, color: '#2f2a33', behavior: 'melee', attackRange: 24, attackCooldown: 0.8, drops: [{ petal: 'iris', chance: 0.12 }, { petal: 'leaf', chance: 0.1 }, { petal: 'leg', chance: 0.08 }] },
  ladybug: { id: 'ladybug', name: '瓢虫', baseHp: 80, baseDamage: 12, baseXp: 18, speed: 130, size: 0.45, color: '#e0503f', behavior: 'charger', attackRange: 36, attackCooldown: 1.5, chargeSpeed: 480, drops: [{ petal: 'shell', chance: 0.15 }, { petal: 'iris', chance: 0.1 }, { petal: 'leaf', chance: 0.08 }] },
  bee: { id: 'bee', name: '蜜蜂', baseHp: 25, baseDamage: 10, baseXp: 13, speed: 160, size: 0.3, color: '#ffd23f', behavior: 'ranged', attackRange: 260, attackCooldown: 1.6, projectileSpeed: 400, drops: [{ petal: 'pollen', chance: 0.18 }, { petal: 'honey', chance: 0.12 }, { petal: 'iris', chance: 0.06 }] },
  wasp: { id: 'wasp', name: '黄蜂', baseHp: 40, baseDamage: 14, baseXp: 17, speed: 190, size: 0.34, color: '#e8b21f', behavior: 'charger', attackRange: 36, attackCooldown: 1.4, chargeSpeed: 540, drops: [{ petal: 'pollen', chance: 0.12 }, { petal: 'honey', chance: 0.08 }, { petal: 'fang', chance: 0.1 }] },
  worm: { id: 'worm', name: '蚯蚓', baseHp: 50, baseDamage: 8, baseXp: 12, speed: 80, size: 0.4, color: '#c9888a', behavior: 'melee', attackRange: 24, attackCooldown: 0.8, drops: [{ petal: 'meat', chance: 0.15 }, { petal: 'iris', chance: 0.1 }, { petal: 'leaf', chance: 0.1 }] },
  mantis: { id: 'mantis', name: '螳螂', baseHp: 65, baseDamage: 16, baseXp: 20, speed: 140, size: 0.5, color: '#7fc93f', behavior: 'melee', attackRange: 34, attackCooldown: 0.9, drops: [{ petal: 'mandible', chance: 0.15 }, { petal: 'iris', chance: 0.12 }, { petal: 'fang', chance: 0.1 }] },
  hive: { id: 'hive', name: '蜂巢', baseHp: 200, baseDamage: 0, baseXp: 40, speed: 0, size: 1.0, color: '#c98f3f', behavior: 'summoner', attackRange: 300, attackCooldown: 2.4, summonKind: 'bee', drops: [{ petal: 'honey', chance: 0.25 }, { petal: 'pollen', chance: 0.15 }, { petal: 'iris', chance: 0.08 }] },
  trainingdummy: {
    id: 'trainingdummy',
    name: '训练场靶子',
    baseHp: 1_000_000,
    baseDamage: 0,
    baseXp: 0,
    speed: 0,
    size: 0.82,
    color: '#d9a441',
    behavior: 'nest',
    attackRange: 0,
    drops: [],
    bodyType: 'armored',
    tags: ['训练场', '无掉落'],
    training: true,
  },
};

// 花瓣伤害标签：治疗/辅助不参与伤害克制。
export const PETAL_DAMAGE_TYPES: Partial<Record<PetalKind, DamageType>> = {
  tooth: 'physical',
  fang: 'physical',
  tire: 'physical',
  rotor: 'physical',
  trash: 'physical',
  mandible: 'physical',
  battery: 'electric',
  shock: 'electric',
  coil: 'electric',
  venom: 'poison',
  pollen: 'physical',
};

export const DAMAGE_TYPE_LABELS: Record<DamageType, string> = {
  physical: '物理',
  electric: '电击',
  poison: '毒素',
  heal: '治疗',
  utility: '辅助',
};

export const BODY_TYPE_LABELS: Record<BodyType, string> = {
  organic: '有机身体',
  mechanical: '机械身体',
  armored: '甲壳/装甲',
  aquatic: '水生身体',
};

// 标签基础平衡：克制倍率只做温和修正，避免新手期战斗节奏大幅漂移。
export const DAMAGE_TYPE_MATRIX: Record<DamageType, Record<BodyType, number>> = {
  physical: { organic: 1.0, mechanical: 0.9, armored: 0.72, aquatic: 1.0 },
  electric: { organic: 0.95, mechanical: 1.32, armored: 1.0, aquatic: 1.18 },
  poison: { organic: 1.22, mechanical: 0.55, armored: 0.82, aquatic: 1.08 },
  heal: { organic: 1.0, mechanical: 1.0, armored: 1.0, aquatic: 1.0 },
  utility: { organic: 1.0, mechanical: 1.0, armored: 1.0, aquatic: 1.0 },
};

export const BODY_TYPE_HP_MULT: Record<BodyType, number> = {
  organic: 1.0,
  mechanical: 1.04,
  armored: 1.18,
  aquatic: 0.96,
};

export const MONSTER_BODY_TYPES: Record<MonsterKind, BodyType> = {
  rat: 'organic',
  dog: 'organic',
  cat: 'organic',
  roach: 'organic',
  drone: 'mechanical',
  watertruck: 'mechanical',
  toycar: 'mechanical',
  antnest: 'armored',
  ant: 'organic',
  patrol: 'mechanical',
  sewerrat: 'organic',
  toxisnail: 'armored',
  leech: 'aquatic',
  crab: 'armored',
  frog: 'aquatic',
  turtle: 'armored',
  jelly: 'aquatic',
  aphid: 'organic',
  spider: 'organic',
  ladybug: 'armored',
  bee: 'organic',
  wasp: 'organic',
  worm: 'organic',
  mantis: 'organic',
  hive: 'armored',
  trainingdummy: 'armored',
};

export function petalDamageType(kind: PetalKind): DamageType {
  return PETAL_DAMAGE_TYPES[kind] ?? 'utility';
}

export function monsterBodyType(kind: MonsterKind, override?: BodyType | null): BodyType {
  return override ?? MONSTER_BODY_TYPES[kind] ?? 'organic';
}

export function damageMultiplier(damageType: DamageType, bodyType: BodyType): number {
  return DAMAGE_TYPE_MATRIX[damageType]?.[bodyType] ?? 1;
}

export function formatPercent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export interface PetalSource {
  monster: MonsterKind;
  name: string;
  chance: number;
  bodyType: BodyType;
}

/** 从当前怪物掉落表反查来源；这是游戏内基础掉落率，不是官方公布概率。 */
export function petalSources(kind: PetalKind): PetalSource[] {
  return Object.values(MONSTERS)
    .filter((m) => !m.training)
    .flatMap((m) =>
      m.drops
        .filter((d) => d.petal === kind)
        .map((d) => ({
          monster: m.id,
          name: m.name,
          chance: d.chance,
          bodyType: monsterBodyType(m.id),
        })),
    )
    .sort((a, b) => b.chance - a.chance);
}

export function petalSourceText(kind: PetalKind, limit = 3): string {
  const sources = petalSources(kind).slice(0, limit);
  if (sources.length === 0) return '当前掉落表没有直接来源，可能来自合成、商店或兑换。';
  return sources.map((s) => `${s.name} ${formatPercent(s.chance, 0)}`).join('、');
}

// ---- 区域 ----
export interface ZoneDef {
  id: string;
  name: string;
  dir: 'up' | 'down' | 'left' | 'right';
  tierWeights: Partial<Record<Tier, number>>;
  /** 刷怪矩形 [x0, y0, x1, y1]（设计坐标 4000×4000）；有值优先于 dir 使用 */
  rect?: [number, number, number, number];
  /** 本区域的怪物池；缺省走通用池 */
  monsters?: MonsterKind[];
}

/** 区域难度色：绿=安全起步，黄=中等，橙=困难，红=高危 */
export type ZoneDifficulty = 'easy' | 'medium' | 'hard' | 'extreme';
export const ZONE_DIFF_COLOR: Record<ZoneDifficulty, string> = {
  easy: '#7ed957',
  medium: '#ffd23f',
  hard: '#ff7f3f',
  extreme: '#ff4d4d',
};

export function zoneDifficulty(zone: ZoneDef): ZoneDifficulty {
  const top = Object.keys(zone.tierWeights)
    .map((t) => tierIndex(t as Tier))
    .reduce((a, b) => Math.max(a, b), 0);
  if (top <= 1) return 'easy';
  if (top <= 3) return 'medium';
  if (top <= 4) return 'hard';
  return 'extreme';
}

// 地图 1：城市十字路口（出生点在中部「商业街」——周围一圈全是绿/黄难度区，
// 高难度区域全部推到城市四角，离出生点足够远）
export const ZONES: ZoneDef[] = [
  { id: 'c-start', name: '商业街', dir: 'down', tierWeights: { common: 0.55, unusual: 0.45 }, rect: [1300, 1400, 2700, 2700], monsters: ['rat', 'roach', 'cat'] },
  { id: 'c-west', name: '老旧居民区', dir: 'left', tierWeights: { unusual: 0.6, rare: 0.4 }, rect: [60, 1400, 1300, 2700], monsters: ['cat', 'rat', 'roach', 'dog'] },
  { id: 'c-east', name: '城市公园外围', dir: 'right', tierWeights: { unusual: 0.55, rare: 0.45 }, rect: [2700, 1400, 3940, 2700], monsters: ['cat', 'roach', 'antnest', 'dog'] },
  { id: 'c-south', name: '城南集市', dir: 'down', tierWeights: { unusual: 0.6, rare: 0.4 }, rect: [1300, 2700, 2700, 3940], monsters: ['rat', 'roach', 'cat', 'antnest'] },
  { id: 'c-north', name: '环城北路', dir: 'up', tierWeights: { rare: 0.55, epic: 0.45 }, rect: [1300, 60, 2700, 1400], monsters: ['dog', 'drone', 'toycar'] },
  { id: 'c-nw', name: '主干道西段', dir: 'left', tierWeights: { epic: 0.55, legendary: 0.45 }, rect: [60, 60, 1300, 1400], monsters: ['drone', 'watertruck', 'toycar'] },
  { id: 'c-ne', name: '主干道东段', dir: 'right', tierWeights: { epic: 0.55, legendary: 0.45 }, rect: [2700, 60, 3940, 1400], monsters: ['drone', 'toycar', 'watertruck'] },
  { id: 'c-sw', name: '西郊货场', dir: 'left', tierWeights: { legendary: 0.5, mythic: 0.5 }, rect: [60, 2700, 1300, 3940], monsters: ['dog', 'drone', 'patrol', 'toycar'] },
  { id: 'c-se', name: '东郊高架桥下', dir: 'right', tierWeights: { legendary: 0.5, mythic: 0.5 }, rect: [2700, 2700, 3940, 3940], monsters: ['drone', 'patrol', 'watertruck', 'toycar'] },
];

// 地图 2：下水道「奔流管网」（入口平台在 (1380,2000)，周边是清水低难度区）
export const SEWER_ZONES: ZoneDef[] = [
  { id: 's-entry', name: '清水检修站', dir: 'left', tierWeights: { unusual: 0.6, rare: 0.4 }, rect: [700, 1200, 2100, 2800], monsters: ['sewerrat', 'crab', 'toxisnail', 'jelly'] },
  { id: 's-clean', name: '西侧清水管', dir: 'left', tierWeights: { rare: 0.55, epic: 0.45 }, rect: [60, 1200, 700, 2800], monsters: ['sewerrat', 'crab', 'toxisnail'] },
  { id: 's-mid', name: '中部泵房走廊', dir: 'right', tierWeights: { rare: 0.5, epic: 0.5 }, rect: [2100, 1200, 2900, 2800], monsters: ['sewerrat', 'toxisnail', 'leech', 'frog'] },
  { id: 's-polluted', name: '污染管网', dir: 'right', tierWeights: { epic: 0.55, legendary: 0.45 }, rect: [2900, 1200, 3940, 2800], monsters: ['sewerrat', 'toxisnail', 'leech', 'frog', 'crab'] },
  { id: 's-pool', name: '废弃污水处理池', dir: 'up', tierWeights: { legendary: 0.5, mythic: 0.5 }, rect: [60, 60, 3940, 1200], monsters: ['turtle', 'frog', 'jelly', 'toxisnail', 'leech'] },
  { id: 's-reservoir', name: '蓄水池泵站', dir: 'down', tierWeights: { legendary: 0.5, mythic: 0.5 }, rect: [60, 2800, 3940, 3940], monsters: ['leech', 'crab', 'turtle', 'jelly', 'frog'] },
];

// 地图 3：花园「密语花园」（南门出生，南部草坪为新手区）
export const GARDEN_ZONES: ZoneDef[] = [
  { id: 'g-south', name: '南门草坪', dir: 'down', tierWeights: { common: 0.5, unusual: 0.5 }, rect: [1300, 2900, 2700, 3940], monsters: ['aphid', 'worm', 'spider'] },
  { id: 'g-maze', name: '中央树篱迷宫', dir: 'down', tierWeights: { unusual: 0.55, rare: 0.45 }, rect: [1300, 1350, 2700, 2900], monsters: ['aphid', 'spider', 'ladybug', 'worm'] },
  { id: 'g-grass', name: '东侧高草丛', dir: 'right', tierWeights: { rare: 0.55, epic: 0.45 }, rect: [2700, 1100, 3940, 2900], monsters: ['aphid', 'spider', 'mantis', 'worm', 'bee'] },
  { id: 'g-green', name: '西侧温室', dir: 'left', tierWeights: { rare: 0.55, epic: 0.45 }, rect: [60, 1100, 1300, 2900], monsters: ['spider', 'mantis', 'bee', 'wasp', 'aphid'] },
  { id: 'g-pond', name: '北侧池塘', dir: 'up', tierWeights: { epic: 0.55, legendary: 0.45 }, rect: [1100, 500, 2900, 1100], monsters: ['ladybug', 'wasp', 'bee', 'mantis'] },
  { id: 'g-tree', name: '古树根区', dir: 'up', tierWeights: { legendary: 0.5, mythic: 0.5 }, rect: [60, 60, 3940, 500], monsters: ['hive', 'wasp', 'mantis', 'spider'] },
];

export const MAP_ZONES: Record<number, ZoneDef[]> = {
  1: ZONES,
  2: SEWER_ZONES,
  3: GARDEN_ZONES,
};

export function rollTier(zone: ZoneDef, rnd: () => number = Math.random): Tier {
  const r = rnd();
  let acc = 0;
  for (const t of TIERS) {
    const w = zone.tierWeights[t] ?? 0;
    acc += w;
    if (r <= acc) return t;
  }
  return 'common';
}

// ---- 玩家 ----
// 基础生命温和上调约 40%，让前期被怪物擦到后仍有反应时间；升级/天赋继续按原公式成长。
export const PLAYER_BASE_HP = 140;
export const PLAYER_BASE_SPEED = 340;
export const PLAYER_RADIUS = 26;
export const ATTACK_INTERVAL = 0.45;
export const INVULN_SEC = 0.35;
export const PETAL_SLOTS = 5;
export const XP_BASE = 50;

export function playerMaxHp(level: number): number {
  return Math.round(PLAYER_BASE_HP * Math.pow(1.05, level - 1));
}
export function xpToNext(level: number): number {
  return Math.round(XP_BASE * Math.pow(1.1, level - 1));
}

// ---- 姿态 ----
export type Posture = 'normal' | 'attack' | 'defense';
export const POSTURE = {
  normal: { range: 1.0, armor: 1.0, speed: 1.0 },
  attack: { range: 1.25, armor: 0.9, speed: 1.0 },
  defense: { range: 0.75, armor: 1.5, speed: 1.1 },
} as const;

// ---- 天赋 ----
export interface TalentDef {
  id: string;
  name: string;
  desc: string;
  perPoint: number;
  max: number;
}
export const TALENTS: TalentDef[] = [
  { id: 'hp', name: '生命', desc: '每点 +3% 生命上限', perPoint: 0.03, max: 20 },
  { id: 'damage', name: '伤害', desc: '每点 +2% 伤害', perPoint: 0.02, max: 20 },
  { id: 'speed', name: '移速', desc: '每点 +1% 移速', perPoint: 0.01, max: 20 },
  { id: 'armor', name: '抗性', desc: '每点 +2% 护甲', perPoint: 0.02, max: 20 },
  { id: 'range', name: '攻击范围', desc: '每点 +1.5% 范围', perPoint: 0.015, max: 20 },
  { id: 'luck', name: '运气', desc: '每点 +2% 掉落', perPoint: 0.02, max: 20 },
];

// ---- 合成 ----
export function craftSuccessRate(fromTier: Tier): number {
  // common->unusual 0.64，此后逐级 ÷2
  let rate = 0.64;
  const idx = tierIndex(fromTier);
  for (let i = 0; i < idx; i++) rate /= 2;
  return rate;
}
export const CRAFT_COUNT = 5;

// ---- 兑换码 ----
export interface RedeemCodeDef {
  code: string;
  desc: string;
  tiers: Tier[];
  count: number;
  randomTierRange?: [Tier, Tier]; // 含两端，各等级等概率
}
export const REDEEM_CODES: RedeemCodeDef[] = [
  { code: '63tb', desc: '随机 ultra 5 个', tiers: ['ultra'], count: 5 },
  { code: 'zpr', desc: '随机 super 3 个', tiers: ['super'], count: 3 },
  { code: '666', desc: '随机 mythic~eternal 3 个（等概率）', tiers: [], count: 3, randomTierRange: ['mythic', 'eternal'] },
  { code: '123adminJohn', desc: '所有已实装花瓣的 omega 各 1 个', tiers: ['omega'], count: 1, randomTierRange: ['omega', 'omega'] },
];

// ---- 管理员 ----
export const ADMIN_ACCOUNTS: { user: string; pass: string }[] = [];
export const ADMIN_GUILD = 'admin';

// ---- 地图 ----
export interface MapInfo {
  id: number;
  name: string;
  desc: [string, string, string]; // 地图特点 / 推荐花瓣 / 主要掉落
  locked: boolean;
}
export const MAPS: MapInfo[] = [
  {
    id: 1,
    name: '城市街道「十字路口」',
    desc: [
      '道路宽阔、障碍物多，适合利用路障和狭窄巷道拉扯。',
      '推荐护盾、击退、移速、范围伤害、抗碰撞类花瓣。',
      '主要掉落击退、护盾、范围类花瓣。',
    ],
    locked: false,
  },
  {
    id: 2,
    name: '下水道「奔流管网」',
    desc: ['道路由管道、蓄水池和毒水区组成，玩家会被水流推动。', '推荐解毒（净化露珠）、抗减速（水藻）、位移、范围清怪类花瓣。', '主要掉落毒腺、水藻、甲壳、净化、电磁类花瓣。'],
    locked: false,
  },
  {
    id: 3,
    name: '花园草丛「密语花园」',
    desc: ['高草、花坛、灌木迷宫与温室组成，地形会随植物生长变化。', '推荐视野放大（鸢尾）、范围攻击、加速花瓣。', '主要掉落攻击范围、视野、净化、加速类花瓣。'],
    locked: false,
  },
];
