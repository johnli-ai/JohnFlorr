import { Script, Graphics, Container, Text, Rectangle, type Scene, type FederatedPointerEvent } from '@seastar/liko';
import { config } from '../config';
import {
  TIERS,
  TIER_META,
  tierIndex,
  PETALS,
  MONSTERS,
  MAPS,
  MAP_ZONES,
  rollTier,
  zoneDifficulty,
  ZONE_DIFF_COLOR,
  BODY_TYPE_HP_MULT,
  BODY_TYPE_LABELS,
  DAMAGE_TYPE_LABELS,
  damageMultiplier,
  monsterBodyType,
  petalDamageType,
  petalSourceText,
  formatPercent,
  PLAYER_BASE_SPEED,
  PLAYER_RADIUS,
  ATTACK_INTERVAL,
  INVULN_SEC,
  PETAL_SLOTS,
  playerMaxHp,
  xpToNext,
  POSTURE,
  TALENTS,
  type Tier,
  type MonsterKind,
  type PetalKind,
  type ZoneDef,
  type DamageType,
  type BodyType,
} from '../data/balance';
import { STYLE } from '../data/style';
import { currentAccount, saveCurrentAccount, heartbeat, apiOnline, type PetalInstance, type OnlinePlayer } from '../data/account';
import { drawPetal, drawMob, drawHero } from './art';

// 新的逻辑世界为 5600×5600 设计坐标，再按 MAP_SCALE 放大到 11200×11200。
// 现有地标、区域和手工障碍仍使用旧的 4000×4000 布局坐标，通过 LAYOUT_SCALE 等比放大，
// 因此中心点、出生点、传送门、碰撞体、刷怪区和小地图不会各自漂移。
const DESIGN_WORLD = 5600;
const MAP_SCALE = 2;
const WORLD = DESIGN_WORLD * MAP_SCALE;
const WORLD_CENTER = WORLD / 2;
const LEGACY_WORLD = 4000;
const LEGACY_CENTER = LEGACY_WORLD / 2;
const LAYOUT_SCALE = DESIGN_WORLD / LEGACY_WORLD;
/** 旧地图设计坐标 → 实际世界坐标的总倍率（2.8） */
const MAP_WORLD_SCALE = MAP_SCALE * LAYOUT_SCALE;
/** 旧地图布局中心；实际世界中心是 WORLD_CENTER，二者等比映射后重合。 */
const CENTER = LEGACY_CENTER;
const SPAWN_MARGIN = 520 * MAP_WORLD_SCALE;
/** 怪物移动与部分弹幕的既有速度倍率；本轮只随地图尺度修正坐标换算，不改变战斗手感。 */
const MOB_SPD = 1.4;
/** 攻击动作的持续时间：这段时间内花瓣接触怪物才结算伤害（每瓣每招每怪只命中一次）。 */
const ATTACK_ANIM_TIME = 0.34;

/**
 * 花瓣碰撞近似“胶囊”：从花瓣根部一直覆盖到尖端。
 * reach = 花瓣尖端到图形原点的距离（单位为绘制尺寸 s），half = 花瓣身体的半宽。
 * 判定时沿花瓣长轴采样若干点，再把怪物碰撞轮廓按半宽外扩，保证“整个花瓣碰到就算”。
 * 数值按 art.ts 里每种花瓣的实际绘制范围估算，略偏宽容，避免看着碰到却没判定。
 */
const PETAL_HIT_CAPSULES: Record<PetalKind, { reach: number; half: number }> = {
  tooth: { reach: 2.55, half: 0.55 },
  fang: { reach: 2.66, half: 0.58 },
  tire: { reach: 1.98, half: 0.92 },
  rotor: { reach: 2.16, half: 0.42 },
  trash: { reach: 2.02, half: 0.7 },
  mandible: { reach: 2.52, half: 0.58 },
  battery: { reach: 2.56, half: 0.5 },
  meat: { reach: 2.12, half: 0.7 },
  leaf: { reach: 2.48, half: 0.6 },
  flower: { reach: 1.88, half: 0.58 },
  honey: { reach: 2.18, half: 0.72 },
  eye: { reach: 1.94, half: 0.96 },
  leg: { reach: 2.86, half: 0.36 },
  shell: { reach: 1.78, half: 0.82 },
  shock: { reach: 2.18, half: 0.5 },
  pollen: { reach: 2.08, half: 0.78 },
  venom: { reach: 2.08, half: 0.72 },
  algae: { reach: 2.58, half: 0.6 },
  dew: { reach: 2.28, half: 0.62 },
  coil: { reach: 1.78, half: 0.72 },
  iris: { reach: 2.52, half: 0.56 },
};
/** 没有装备花瓣时的空槽位碰撞（基本不参与伤害，仅兜底）。 */
const PETAL_CAPSULE_EMPTY = { reach: 1.5, half: 0.5 };
/** 沿花瓣长轴的采样点数；配合半宽外扩，相邻采样点之间不会留下判定缝隙。 */
const PETAL_HIT_SAMPLES = 5;

/**
 * 三档姿态的环绕轨道半径（世界坐标，相对花朵中心）。
 * 攻击姿态在很高的固定轨道运行（不再向外一刺一刺），普通姿态中等，防御姿态贴近身体。
 * 数值集中在这里，方便整体调手感；实际半径还会叠加轻微漂浮与平滑过渡。
 */
const PETAL_ORBIT_DEFENSE = PLAYER_RADIUS + 12;
const PETAL_ORBIT_NORMAL = PLAYER_RADIUS + 27;
const PETAL_ORBIT_ATTACK = PLAYER_RADIUS + 52;
const PETAL_ORBIT_FLOAT = 3;

/**
 * 怪物贴身碰撞轮廓（单位为怪物显示半径 r = size * 0.5）。
 * rx/ry 是椭圆的横向、纵向半径，oy 是椭圆中心相对怪物原点的纵向偏移（负值偏上=头部方向）。
 * 只包住实心的身体/头部，细长的尾巴、腿、触角、翅膀等装饰不计入，避免“大圆圈”。
 * 怪物身体会朝向移动方向旋转，判定时会把花瓣坐标转到怪物本地坐标系，因此长条形身体也贴合。
 */
const MOB_HIT_PROFILES: Partial<Record<MonsterKind, { rx: number; ry: number; oy?: number }>> = {
  rat: { rx: 0.66, ry: 1.0, oy: -0.22 },
  sewerrat: { rx: 0.66, ry: 1.0, oy: -0.22 },
  dog: { rx: 0.78, ry: 1.02, oy: -0.2 },
  cat: { rx: 0.66, ry: 0.98, oy: -0.2 },
  roach: { rx: 0.56, ry: 1.0, oy: -0.08 },
  drone: { rx: 0.56, ry: 0.56, oy: -0.05 },
  patrol: { rx: 0.58, ry: 0.58, oy: 0 },
  watertruck: { rx: 0.88, ry: 0.62, oy: 0 },
  toycar: { rx: 0.72, ry: 0.72, oy: 0 },
  antnest: { rx: 0.92, ry: 0.72, oy: 0.05 },
  ant: { rx: 0.42, ry: 0.9, oy: -0.18 },
  toxisnail: { rx: 0.82, ry: 0.66, oy: 0.05 },
  leech: { rx: 0.42, ry: 0.98, oy: 0 },
  crab: { rx: 0.92, ry: 0.62, oy: -0.05 },
  frog: { rx: 0.74, ry: 0.8, oy: -0.12 },
  turtle: { rx: 0.86, ry: 0.74, oy: -0.12 },
  jelly: { rx: 0.8, ry: 0.6, oy: -0.18 },
  aphid: { rx: 0.62, ry: 0.9, oy: -0.12 },
  spider: { rx: 0.62, ry: 0.72, oy: 0 },
  ladybug: { rx: 0.82, ry: 0.92, oy: -0.05 },
  bee: { rx: 0.58, ry: 0.95, oy: -0.12 },
  wasp: { rx: 0.42, ry: 0.96, oy: -0.05 },
  worm: { rx: 0.44, ry: 0.84, oy: 0 },
  mantis: { rx: 0.34, ry: 1.06, oy: -0.15 },
  hive: { rx: 0.9, ry: 0.95, oy: 0.05 },
  trainingdummy: { rx: 0.72, ry: 0.86, oy: -0.1 },
};
/** 未单独配置的怪物使用的保守贴身椭圆。 */
const MOB_HIT_DEFAULT = { rx: 0.74, ry: 0.82, oy: 0 };
/** 怪物轮廓额外外扩的像素，保证手感公平：看着贴到身体就一定有伤害。 */
const MOB_HIT_PAD = 3;

function worldPoint(x: number, y: number): { x: number; y: number } {
  return { x: x * MAP_WORLD_SCALE, y: y * MAP_WORLD_SCALE };
}

function worldRect(rect: [number, number, number, number]): [number, number, number, number] {
  return [rect[0] * MAP_WORLD_SCALE, rect[1] * MAP_WORLD_SCALE, rect[2] * MAP_WORLD_SCALE, rect[3] * MAP_WORLD_SCALE];
}

/** 固定种子伪随机：地图装饰每次进入都一致，也避免 Math.random 造成密度忽多忽少。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface DesignRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: DesignRect, b: DesignRect, pad = 0): boolean {
  return a.x - pad < b.x + b.w + pad && a.x + a.w + pad > b.x - pad
    && a.y - pad < b.y + b.h + pad && a.y + a.h + pad > b.y - pad;
}

/** 粗网格连通性检查：用于拒绝会把出生点和传送门之间主路彻底堵死的新增障碍。 */
function gridReachable(
  blocked: Uint8Array,
  n: number,
  start: { x: number; y: number },
  goals: { x: number; y: number }[],
  cell: number,
): boolean {
  const sx = clamp(Math.floor(start.x / cell), 0, n - 1);
  const sy = clamp(Math.floor(start.y / cell), 0, n - 1);
  if (blocked[sy * n + sx]) return false;
  const seen = new Uint8Array(n * n);
  const queue = [sy * n + sx];
  seen[sy * n + sx] = 1;
  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head];
    const cx = idx % n;
    const cy = Math.floor(idx / n);
    const neighbors = [
      [cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const ni = ny * n + nx;
      if (seen[ni] || blocked[ni]) continue;
      seen[ni] = 1;
      queue.push(ni);
    }
  }
  return goals.every((p) => {
    const gx = clamp(Math.floor(p.x / cell), 0, n - 1);
    const gy = clamp(Math.floor(p.y / cell), 0, n - 1);
    return !!seen[gy * n + gx];
  });
}

// 各图出生点（[地图编号] 的默认安全点）
const MAP_SPAWNS: Record<number, { x: number; y: number }> = {
  1: worldPoint(CENTER, CENTER + 60),
  2: worldPoint(CENTER - 620, CENTER),
  3: worldPoint(CENTER, CENTER + 1500),
};

// 下水道：干燥平台（无水流/无毒水）
const SEWER_PLATFORM_RECTS: { x: number; y: number; w: number; h: number }[] = [
  { x: CENTER - 520, y: CENTER + 640, w: 220, h: 130 },
  { x: CENTER + 300, y: CENTER + 640, w: 220, h: 130 },
  { x: CENTER - 110, y: CENTER + 1080, w: 220, h: 140 },
  { x: CENTER + 980, y: CENTER + 150, w: 190, h: 130 },
  { x: CENTER - 360, y: CENTER - 1080, w: 220, h: 120 },
  { x: CENTER + 140, y: CENTER - 1080, w: 220, h: 120 },
];
const SEWER_ENTRY = { x: CENTER - 620, y: CENTER, r: 150 };

// 花园：荆棘丛（接触持续掉血）
const GARDEN_THORNS: { x: number; y: number; w: number; h: number }[] = [
  { x: CENTER + 900, y: CENTER + 900, w: 160, h: 160 },
  { x: CENTER - 1050, y: CENTER + 500, w: 140, h: 140 },
  { x: CENTER + 300, y: CENTER - 1600, w: 150, h: 120 },
];

// 下水道专有怪物（毒水中获得移速加成、免疫毒水）
const SEWER_KINDS = new Set<MonsterKind>([
  'sewerrat', 'toxisnail', 'leech', 'crab', 'frog', 'turtle', 'jelly', 'rat', 'roach',
]);

function hex(c: string): number {
  return parseInt(c.slice(1), 16);
}

function shadeColor(c: number, factor: number): number {
  const r = Math.min(255, Math.round(((c >> 16) & 0xff) * factor));
  const g = Math.min(255, Math.round(((c >> 8) & 0xff) * factor));
  const b = Math.min(255, Math.round((c & 0xff) * factor));
  return (r << 16) | (g << 8) | b;
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

interface Mob {
  kind: MonsterKind;
  tier: Tier;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  speed: number;
  size: number;
  atkCd: number;
  state: 'idle' | 'charge' | 'return';
  chargeT: number;
  chargeDx: number;
  chargeDy: number;
  flash: number;
  summonCd: number;
  antsLeft: number;
  /** 领地：出生区域中心与活动半径（世界坐标）；事件怪可为 null（自由活动） */
  home: { x: number; y: number; leash: number } | null;
  /** 呼吸浮动相位 */
  bobT: number;
  node: Container;
  body: Graphics;
  hpBar: Graphics;
  label: Container;
  poisonT: number; // 剩余毒伤时间（花瓣毒腺）
  poisonDps: number;
  poisonCd: number;
  envT: number; // 环境伤害节流计时
  bodyType: BodyType;
  floatCd: number;
}

interface Pickup {
  kind: PetalKind;
  tier: Tier;
  x: number;
  y: number;
  age: number;
  bobT: number;
  node: Container;
}

interface Proj {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  damageType: DamageType;
  fromPlayer: boolean;
  slow: boolean;
  life: number;
  node: Graphics;
}

interface Particle {
  node: Graphics;
  vx: number;
  vy: number;
  t: number;
  life: number;
}

interface Floater {
  node: Text;
  t: number;
  life: number;
  baseY: number;
}

interface AmbientMote {
  node: Graphics;
  t: number;
}

interface RemotePlayer {
  user: string;
  x: number;
  y: number;
  level: number;
  guild: string | null;
  node: Container;
  label: Text;
}

interface FlowerState {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  stars: number;
  aim: number;
  atkTimer: number;
  /** 当前挥瓣动作剩余时间；>0 时花瓣按当前姿态轨道实时接触怪物并结算伤害。 */
  attackAnimTimer: number;
  invuln: number;
  node: Container;
  body: Graphics;
  petals: Graphics[];
  ring: Graphics;
  hpBar: Graphics;
}

export class GameDirector extends Script<Scene> {
  static instance?: GameDirector = Script.useInstance<GameDirector>();

  private bg!: Graphics;
  private worldLayer!: Container;
  private fxLayer!: Container;
  private uiLayer!: Container;
  private minimap!: Graphics;
  private dimOverlay!: Graphics;
  private dangerOverlay!: Graphics;

  private flower: FlowerState | null = null;
  private mobs: Mob[] = [];
  private pickups: Pickup[] = [];
  private projs: Proj[] = [];
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private ambient: AmbientMote[] = [];
  private clientX = 0;
  private clientY = 0;
  private hoveredPickup: Pickup | null = null;
  private handleWindowPointerMove = (e: PointerEvent): void => {
    this.clientX = e.clientX;
    this.clientY = e.clientY;
  };
  private remotes: RemotePlayer[] = [];

  private lastPhase = '';
  private running = false;
  private elapsed = 0;
  private spawnTimer = 0;
  private eventTimer = 95;
  private blackoutT = 0;
  private noDropStreak = 0;
  private respawnTimer = 0;
  private aimAngle = 0;
  private orbit = 0;
  /** 花瓣当前环绕半径（世界坐标），在三档姿态目标半径之间平滑过渡，避免切姿态瞬间跳变。 */
  private petalOrbitCur = PETAL_ORBIT_NORMAL;
  private remoteTimer = 0;

  // 地图状态
  private mapId = 1; // 1 城市 / 2 下水道 / 3 花园
  private pollution = 0; // 下水道污染层数 0~10
  private poisonTick = 0;
  private flowBoost = 0; // 泵站过载剩余秒数
  private thornT = 0;
  private thornWarned = false;

  // 输入
  private mouseWX = WORLD_CENTER;
  private mouseWY = WORLD_CENTER + 168;
  private attackHeld = false;
  private defendHeld = false;
  private joyId: number | null = null;
  private joyOX = 0;
  private joyOY = 0;
  private joyDX = 0;
  private joyDY = 0;
  private keys = new Set<string>();

  /** rad 为圆角半径（设计/世界坐标随建图缩放）；缺省按直角矩形处理。 */
  private colliders: { x: number; y: number; w: number; h: number; rad?: number }[] = [];
  private safeX = CENTER;
  private safeY = CENTER - 80;
  private safeR = 130;
  private rangedCd: Partial<Record<PetalKind, number>> = {};
  /** 最近一帧每片花瓣的实时世界坐标/碰撞半径，动画绘制与伤害判定共用。 */
  private petalRuntime: {
    x: number; y: number; // 花瓣根部（环绕位置）
    dx: number; dy: number; // 花瓣长轴朝外的单位方向
    reach: number; half: number; // 胶囊长度 / 半宽（世界像素）
    active: boolean;
  }[] = [];
  /** 本次出招内，每只怪已经被哪些花瓣命中；避免持续重叠时每帧重复扣血。 */
  private attackHitMobs = new Map<Mob, Set<number>>();
  private attackLifeSteal = 0;
  private attackHealDone = false;
  private attackFxDone = false;

  onStart(): void {
    this.bg = new Graphics();
    this.worldLayer = new Container();
    this.fxLayer = new Container();
    this.uiLayer = new Container();
    this.minimap = new Graphics();
    this.dimOverlay = new Graphics();
    this.dangerOverlay = new Graphics();
    this.fxLayer.eventMode = 'none';
    this.uiLayer.eventMode = 'none';
    this.minimap.eventMode = 'none';
    this.dimOverlay.eventMode = 'none';
    this.dangerOverlay.eventMode = 'none';

    this.target.addChild(this.bg);
    this.target.addChild(this.worldLayer);
    this.target.addChild(this.fxLayer);
    this.target.addChild(this.uiLayer);
    this.uiLayer.addChild(this.dangerOverlay);
    this.uiLayer.addChild(this.minimap);
    this.target.addChild(this.dimOverlay);

    this.dimOverlay.rect(0, 0, 1920, 1088).fill({ color: 0x000000, alpha: 0.55 });
    this.dangerOverlay.rect(0, 0, 1920, 1088).fill({ color: 0xff2038, alpha: 0.4 });
    this.dangerOverlay.alpha = 0;
    window.addEventListener('pointermove', this.handleWindowPointerMove, { passive: true });
    this.drawAmbient();
  }

  onUpdate(delta: number): void {
    const phase = config.data.phase as string;
    if (phase !== this.lastPhase) {
      this.onPhaseChange(this.lastPhase, phase);
      this.lastPhase = phase;
    }

    if (this.running) {
      this.elapsed += delta;
      this.tick(delta);
    } else if (phase === 'login' || phase === 'mapselect') {
      this.tickAmbient(delta);
    }

    if (this.blackoutT > 0) {
      this.blackoutT -= delta;
      this.dimOverlay.visible = true;
    } else {
      this.dimOverlay.visible = false;
    }
  }

  // ---- 阶段切换 ----
  private onPhaseChange(_from: string, to: string): void {
    if (to === 'playing') {
      this.startGame();
    } else {
      this.teardownWorld();
      this.drawAmbient();
    }
  }

  private startGame(): void {
    const acct = currentAccount();
    this.teardownWorld();
    this.running = true;
    this.elapsed = 0;
    this.mapId = clamp(Math.round(acct?.lastMap ?? 1), 1, 3);
    this.buildMap();
    this.spawnPlayer();
    if (acct) {
      acct.lastMap = this.mapId;
      saveCurrentAccount(acct);
    }
    const cam = this.scene?.camera;
    if (cam) {
      cam.setWorldBounds(new Rectangle(0, 0, WORLD, WORLD));
      cam.followTarget(this.flower!.node, { followX: true, followY: true, immediate: true });
    }
    this.toast(`已进入 ${MAPS[this.mapId - 1].name}`);
    this.syncHud();
  }

  /** 换图（传送门/交互键/试玩验收均可用） */
  enterMap(id: number): void {
    const mapId = clamp(Math.round(id), 1, 3);
    if (mapId === this.mapId) return;
    const acct = currentAccount();
    if (acct) {
      acct.lastMap = mapId;
      acct.lastX = 0;
      acct.lastY = 0;
      saveCurrentAccount(acct);
    }
    this.teardownWorld();
    this.mapId = mapId;
    this.running = true;
    this.buildMap();
    this.spawnPlayer();
    const cam = this.scene?.camera;
    if (cam) {
      cam.setWorldBounds(new Rectangle(0, 0, WORLD, WORLD));
      cam.lookAt(this.flower!.x, this.flower!.y, true);
    }
    this.toast(`已进入 ${MAPS[mapId - 1].name}`);
    this.syncHud();
  }

  private teardownWorld(): void {
    this.running = false;
    this.attackHitMobs.clear();
    this.petalRuntime = [];
    this.worldLayer.removeChildren();
    this.fxLayer.removeChildren();
    this.mobs = [];
    this.pickups = [];
    this.projs = [];
    this.particles = [];
    this.floaters = [];
    this.hoveredPickup = null;
    this.hidePickupTooltip();
    this.remotes = [];
    this.flower = null;
    this.respawnTimer = 0;
    this.noDropStreak = 0;
    this.blackoutT = 0;
    this.spawnTimer = 0;
    this.eventTimer = 95;
    this.pollution = 0;
    this.flowBoost = 0;
    this.thornT = 0;
    this.thornWarned = false;
    this.dangerOverlay.alpha = 0;
    this.minimap.clear();
  }

  // ---- 环境背景 ----
  private drawAmbient(): void {
    this.bg.clear();
    this.bg.scale.set(1);
    const bands = ['#0b2433', '#0d2c40', '#103750', '#144a66', '#18618a', '#1d7eb0'];
    const bh = 1088 / bands.length;
    for (let i = 0; i < bands.length; i++) {
      this.bg.rect(0, i * bh, 1920, bh + 1).fill(hex(bands[i]));
    }
    this.bg.rect(0, 620, 1920, 468).fill(hex('#0a1c28'));
    let x = 0;
    while (x < 1920) {
      const w = 70 + ((x * 37) % 90);
      const h = 90 + ((x * 53) % 180);
      this.bg.rect(x, 1088 - h, w, h).fill(hex('#0d2a38'));
      x += w + 8;
    }
  }

  private tickAmbient(delta: number): void {
    if (Math.random() < delta * 8) {
      const g = new Graphics();
      g.circle(0, 0, 2).fill({ color: 0x9fe0ff, alpha: 0.7 });
      g.position.set(Math.random() * 1920, 1088);
      this.fxLayer.addChild(g);
      this.ambient.push({ node: g, t: 0 });
    }
    for (let i = this.ambient.length - 1; i >= 0; i--) {
      const m = this.ambient[i];
      m.t += delta;
      m.node.y -= 30 * delta;
      m.node.alpha = Math.max(0, 1 - m.t * 0.5);
      if (m.t > 2) {
        m.node.destroy();
        this.ambient.splice(i, 1);
      }
    }
  }

  // ---- 地图 ----
  private buildMap(): void {
    this.bg.clear();
    this.bg.scale.set(MAP_WORLD_SCALE);
    this.colliders = [];
    this.petalRuntime = [];
    this.attackHitMobs.clear();
    this.safeR = 130; // 先重置，防止换图反复放大
    if (this.mapId === 2) this.buildSewer();
    else if (this.mapId === 3) this.buildGarden();
    else this.buildCity();
    // 固定种子的额外障碍在旧设计坐标中生成，视觉矩形和 collider 共用同一个 rect。
    this.addProceduralObstacles();
    // 背景在地形设计坐标中绘制；逻辑坐标全部转换为放大后的世界坐标。
    this.colliders = this.colliders.map((c) => ({
      x: c.x * MAP_WORLD_SCALE,
      y: c.y * MAP_WORLD_SCALE,
      w: c.w * MAP_WORLD_SCALE,
      h: c.h * MAP_WORLD_SCALE,
      rad: c.rad === undefined ? 0 : Math.min(c.rad * MAP_WORLD_SCALE, c.w * MAP_WORLD_SCALE * 0.5, c.h * MAP_WORLD_SCALE * 0.5),
    }));
    this.safeX *= MAP_WORLD_SCALE;
    this.safeY *= MAP_WORLD_SCALE;
    this.safeR *= MAP_WORLD_SCALE;
    this.drawZoneBorders();
    this.drawZoneLabels();
    this.drawPortals();
  }

  /** 传送门（换图入口） */
  private portals(): { x: number; y: number; target: number; label: string; color: number }[] {
    if (this.mapId === 1) {
      return [
        { ...worldPoint(CENTER - 900, CENTER), target: 2, label: '下水道井盖', color: 0x4aa3c9 },
        { ...worldPoint(CENTER + 860, CENTER), target: 3, label: '公园侧门', color: 0x6fbf5a },
      ];
    }
    if (this.mapId === 2) {
      return [{ ...worldPoint(SEWER_ENTRY.x, SEWER_ENTRY.y), target: 1, label: '检修梯（回地面）', color: 0x8fa8b8 }];
    }
    return [{ ...worldPoint(CENTER, CENTER + 1500), target: 1, label: '花园木门（回街道）', color: 0x8a5a32 }];
  }

  /** 细分区域边框：按难度上色（绿=安全 黄=中等 橙=困难 红=高危），画在设计坐标系上随背景放大 */
  private drawZoneBorders(): void {
    const g = this.bg;
    for (const zone of MAP_ZONES[this.mapId] ?? []) {
      if (!zone.rect) continue;
      const [x0, y0, x1, y1] = zone.rect;
      const color = hex(ZONE_DIFF_COLOR[zoneDifficulty(zone)]);
      g.rect(x0, y0, x1 - x0, y1 - y0).fill({ color, alpha: 0.05 });
      g.rect(x0, y0, x1 - x0, y1 - y0).stroke({ color, width: 4, alpha: 0.5 });
    }
  }

  /** 每个细分区域都有自己的名字和难度标识，位置由区域数据决定。 */
  private drawZoneLabels(): void {
    for (const zone of MAP_ZONES[this.mapId] ?? []) {
      if (!zone.rect) continue;
      const [x0, y0, x1, y1] = worldRect(zone.rect);
      const label = new Text({
        text: zone.name,
        style: { fontSize: 40, fill: ZONE_DIFF_COLOR[zoneDifficulty(zone)], stroke: { color: '#0b1a24', width: 6 } },
      });
      label.alpha = 0.8;
      label.anchor.set(0.5, 0.5);
      label.position.set((x0 + x1) / 2, y0 + 64);
      this.worldLayer.addChild(label);
    }
  }

  private drawPortals(): void {
    for (const p of this.portals()) {
      const g = new Graphics();
      g.circle(p.x, p.y, 48).fill({ color: p.color, alpha: 0.28 }).stroke({ color: p.color, width: 4 });
      g.circle(p.x, p.y, 22).fill(p.color);
      g.circle(p.x, p.y, 9).fill(0xffffff);
      const label = new Text({ text: p.label + '（按 E）', style: { fontSize: 22, fill: '#ffffff', stroke: { color: '#0b1a24', width: 4 } } });
      label.anchor.set(0.5, 1.2);
      label.position.set(p.x, p.y - 60);
      this.worldLayer.addChild(g);
      this.worldLayer.addChild(label);
    }
  }

  /** 一次性绘制地面层次：固定种子的噪点、泥土/草簇、明暗块与碎石，不进入每帧渲染。 */
  private drawGroundDetail(g: Graphics, mapId: number): void {
    const rnd = mulberry32(0x51f0 + mapId * 7919);
    const W = LEGACY_WORLD;

    if (mapId === 1) {
      for (let i = 0; i < 1050; i++) {
        const x = rnd() * W;
        const y = rnd() * W;
        const s = 1 + rnd() * 4;
        g.rect(x, y, s, s * (0.5 + rnd())).fill({
          color: rnd() > 0.5 ? 0xffffff : 0x000000,
          alpha: 0.025 + rnd() * 0.04,
        });
      }
      for (let i = 0; i < 170; i++) {
        g.ellipse(rnd() * W, rnd() * W, 8 + rnd() * 28, 5 + rnd() * 18).fill({
          color: rnd() > 0.5 ? 0x46515b : 0x74808a,
          alpha: 0.045 + rnd() * 0.04,
        });
      }
      for (let i = 0; i < 80; i++) {
        const x = rnd() * W;
        const y = rnd() * W;
        g.moveTo(x, y).lineTo(x + 12 + rnd() * 28, y + (rnd() - 0.5) * 10).stroke({
          color: 0x303840,
          width: 1.5,
          alpha: 0.16,
        });
      }
      return;
    }

    if (mapId === 2) {
      for (let i = 0; i < 850; i++) {
        const x = rnd() * W;
        const y = rnd() * W;
        g.rect(x, y, 2 + rnd() * 5, 1 + rnd() * 3).fill({
          color: rnd() > 0.45 ? 0x6f8794 : 0x071016,
          alpha: 0.035 + rnd() * 0.05,
        });
      }
      for (let i = 0; i < 150; i++) {
        g.ellipse(rnd() * W, rnd() * W, 10 + rnd() * 34, 6 + rnd() * 20).fill({
          color: rnd() > 0.5 ? 0x2c5968 : 0x0d171d,
          alpha: 0.08 + rnd() * 0.08,
        });
      }
      for (let i = 0; i < 90; i++) {
        const x = rnd() * W;
        const y = rnd() * W;
        g.rect(x, y, 18 + rnd() * 46, 2 + rnd() * 4).fill({ color: 0x0b141a, alpha: 0.16 });
      }
      return;
    }

    for (let i = 0; i < 1250; i++) {
      const x = rnd() * W;
      const y = rnd() * W;
      g.rect(x, y, 2, 4 + rnd() * 8).fill({
        color: rnd() > 0.5 ? 0x67a85a : 0x1f4424,
        alpha: 0.16 + rnd() * 0.18,
      });
    }
    for (let i = 0; i < 190; i++) {
      g.ellipse(rnd() * W, rnd() * W, 12 + rnd() * 34, 8 + rnd() * 22).fill({
        color: rnd() > 0.45 ? 0x6b4a2d : 0x244b25,
        alpha: 0.1 + rnd() * 0.1,
      });
    }
    for (let i = 0; i < 120; i++) {
      const colors = [0xffd23f, 0xff8fd0, 0xf4f7f9, 0xb56bff];
      g.circle(rnd() * W, rnd() * W, 2 + rnd() * 2.5).fill({
        color: colors[Math.floor(rnd() * colors.length)],
        alpha: 0.55,
      });
    }
  }

  /** 城市道路边缘的碎石和磨损点，避免大色块边缘像硬切线。 */
  private drawRoadEdgeDetail(g: Graphics): void {
    const rnd = mulberry32(0x91cafe);
    for (let i = 0; i < 280; i++) {
      const horizontal = i % 2 === 0;
      const t = rnd() * LEGACY_WORLD;
      const edge = (rnd() < 0.5 ? -1 : 1) * (118 + rnd() * 20);
      const x = horizontal ? t : CENTER + edge;
      const y = horizontal ? CENTER + edge : t;
      g.rect(x, y, 3 + rnd() * 9, 2 + rnd() * 5).fill({
        color: rnd() > 0.5 ? 0x343a41 : 0x7b858d,
        alpha: 0.22 + rnd() * 0.18,
      });
    }
  }

  /** 下水道水道边缘的泡沫与湿痕。 */
  private drawWaterEdgeDetail(g: Graphics): void {
    const rnd = mulberry32(0x5e17);
    for (let i = 0; i < 260; i++) {
      const horizontal = i % 2 === 0;
      const side = rnd() < 0.5 ? -1 : 1;
      const t = rnd() * LEGACY_WORLD;
      const edge = CENTER + side * (276 + rnd() * 18);
      const x = horizontal ? t : edge;
      const y = horizontal ? edge : t;
      g.ellipse(x, y, 4 + rnd() * 13, 2 + rnd() * 5).fill({
        color: 0x9fc6d4,
        alpha: 0.16 + rnd() * 0.16,
      });
    }
  }

  /** 花园池塘岸边的小石子和草簇。 */
  private drawPondShoreDetail(g: Graphics): void {
    const rnd = mulberry32(0x70a5);
    for (let i = 0; i < 110; i++) {
      const a = rnd() * Math.PI * 2;
      const x = CENTER + Math.cos(a) * (462 + rnd() * 28);
      const y = CENTER - 1000 + Math.sin(a) * (302 + rnd() * 22);
      if (rnd() < 0.55) {
        g.ellipse(x, y, 4 + rnd() * 8, 3 + rnd() * 5).fill({ color: 0x8a806c, alpha: 0.55 });
      } else {
        g.rect(x, y - 4, 2, 8 + rnd() * 8).fill({ color: 0x5f9b48, alpha: 0.65 });
      }
    }
  }

  /** 新增障碍物：固定种子、避开出生点/安全区/传送门/主路，并做粗网格连通性兜底。 */
  private addProceduralObstacles(): void {
    const mapId = this.mapId;
    const rnd = mulberry32(0x0b57 + mapId * 104729);
    const W = LEGACY_WORLD;
    const C = CENTER;
    const CELL = 24;
    const N = Math.ceil(W / CELL);
    const playerDesignRadius = PLAYER_RADIUS / MAP_WORLD_SCALE;
    const gridPad = playerDesignRadius + 2;
    const blocked = new Uint8Array(N * N);

    const markRect = (r: DesignRect, pad: number): void => {
      const x0 = clamp(Math.floor((r.x - pad) / CELL), 0, N - 1);
      const x1 = clamp(Math.floor((r.x + r.w + pad) / CELL), 0, N - 1);
      const y0 = clamp(Math.floor((r.y - pad) / CELL), 0, N - 1);
      const y1 = clamp(Math.floor((r.y + r.h + pad) / CELL), 0, N - 1);
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) blocked[gy * N + gx] = 1;
      }
    };
    const unmarkRect = (r: DesignRect, pad: number): void => {
      const x0 = clamp(Math.floor((r.x - pad) / CELL), 0, N - 1);
      const x1 = clamp(Math.floor((r.x + r.w + pad) / CELL), 0, N - 1);
      const y0 = clamp(Math.floor((r.y - pad) / CELL), 0, N - 1);
      const y1 = clamp(Math.floor((r.y + r.h + pad) / CELL), 0, N - 1);
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) blocked[gy * N + gx] = 0;
      }
    };

    for (const c of this.colliders) markRect(c, gridPad);

    const spawnWorld = MAP_SPAWNS[mapId];
    const spawn = { x: spawnWorld.x / MAP_WORLD_SCALE, y: spawnWorld.y / MAP_WORLD_SCALE };
    const portals = this.portals().map((p) => ({ x: p.x / MAP_WORLD_SCALE, y: p.y / MAP_WORLD_SCALE }));
    // 现有地图本身若因粗网格误差被判为不连通，就保守地不额外放障碍，避免误堵。
    if (!gridReachable(blocked, N, spawn, portals, CELL)) return;

    const forbidden = (x: number, y: number, w: number, h: number): boolean => {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const nearCircle = (px: number, py: number, radius: number): boolean =>
        rectsOverlap({ x, y, w, h }, { x: px - radius, y: py - radius, w: radius * 2, h: radius * 2 }, 0);

      if (nearCircle(spawn.x, spawn.y, 215)) return true;
      if (nearCircle(this.safeX, this.safeY, this.safeR + 185)) return true;
      if (portals.some((p) => nearCircle(p.x, p.y, 185))) return true;

      if (mapId === 1) {
        // 中央十字道路始终清空。
        if (Math.abs(cx - C) < 120 + w / 2 + 12) return true;
        if (Math.abs(cy - C) < 120 + h / 2 + 12) return true;
      } else if (mapId === 2) {
        // 主水道、上方毒水池和下方蓄水池不摆障碍，避免挡住水流通道。
        if (Math.abs(cx - C) < 280 + w / 2 + 10 || Math.abs(cy - C) < 280 + h / 2 + 10) return true;
        if (cy - h / 2 < C - 420) return true;
        if (cy + h / 2 > C + 440) return true;
      } else {
        const pondX = 460 + w / 2 + 28;
        const pondY = 300 + h / 2 + 28;
        if (((cx - C) / pondX) ** 2 + ((cy - (C - 1000)) / pondY) ** 2 < 1) return true;
        const greenhouse: DesignRect = { x: C - 1200, y: C - 760, w: 560, h: 540 };
        if (rectsOverlap({ x, y, w, h }, greenhouse, 26)) return true;
        const maze: DesignRect = { x: C - 480, y: C - 480, w: 960, h: 960 };
        if (rectsOverlap({ x, y, w, h }, maze, 20)) return true;
        for (const t of GARDEN_THORNS) {
          if (rectsOverlap({ x, y, w, h }, t, 26)) return true;
        }
        // 南侧出生点到木门的必经短廊。
        if (Math.abs(cx - C) < 150 + w / 2 && cy + h / 2 > C + 1250 && cy - h / 2 < C + 1850) return true;
      }
      return false;
    };

    const targetCount = mapId === 1 ? 145 : mapId === 2 ? 115 : 155;
    let accepted = 0;
    let attempts = 0;
    while (accepted < targetCount && attempts < targetCount * 12) {
      attempts++;
      const variant = Math.floor(rnd() * 4);
      let w = 24 + rnd() * 34;
      let h = 24 + rnd() * 34;
      if (mapId === 1 && variant === 1) {
        w = 46 + rnd() * 30;
        h = 22 + rnd() * 12;
      } else if (mapId === 3 && variant === 0) {
        w = 34 + rnd() * 30;
        h = 34 + rnd() * 30;
      }
      const x = 72 + rnd() * (W - 144 - w);
      const y = 72 + rnd() * (W - 144 - h);
      const candidate: DesignRect = { x, y, w, h };
      if (forbidden(x, y, w, h)) continue;
      if (this.colliders.some((c) => rectsOverlap(candidate, c, 16))) continue;

      markRect(candidate, gridPad);
      if (!gridReachable(blocked, N, spawn, portals, CELL)) {
        unmarkRect(candidate, gridPad);
        continue;
      }

      // 视觉绘制与碰撞矩形使用同一个 x/y/w/h，且都在旧设计坐标系中。
      this.drawScatteredProp(candidate, mapId, variant);
      // 程序化障碍碰撞用的是圆角矩形（设计坐标半径 8），比直角方框更贴合圆润外观。
      this.colliders.push({ ...candidate, rad: 8 });
      accepted++;
    }
  }

  private drawScatteredProp(r: DesignRect, mapId: number, variant: number): void {
    const g = this.bg;
    const { x, y, w, h } = r;
    if (mapId === 1) {
      if (variant === 0) {
        g.roundRect(x, y, w, h, 6).fill(0x7a5434).stroke({ color: 0x4d331d, width: 3 });
        g.ellipse(x + w / 2, y + h * 0.42, w * 0.38, h * 0.28).fill(0x4f9a4f);
      } else if (variant === 1) {
        g.roundRect(x, y, w, h, 5).fill(0x8a6238).stroke({ color: 0x5a3d22, width: 3 });
        g.moveTo(x + 8, y + h / 2).lineTo(x + w - 8, y + h / 2).stroke({ color: 0x5a3d22, width: 2 });
      } else if (variant === 2) {
        g.roundRect(x, y, w, h, 8).fill(0x7b858d).stroke({ color: 0x343d44, width: 3 });
        g.rect(x + 6, y + 5, w - 12, 5).fill(0xaab3b9);
      } else {
        g.roundRect(x, y, w, h, 10).fill(0x59636b).stroke({ color: 0x30383e, width: 3 });
        g.circle(x + w * 0.35, y + h * 0.35, Math.min(w, h) * 0.18).fill(0x707b83);
      }
      return;
    }

    if (mapId === 2) {
      if (variant === 0) {
        g.roundRect(x, y, w, h, 6).fill(0x41505b).stroke({ color: 0x151b21, width: 3 });
        g.rect(x + 6, y + 5, w - 12, 4).fill(0x66747e);
      } else if (variant === 1) {
        g.circle(x + w / 2, y + h / 2, Math.min(w, h) * 0.42).fill(0x53616c).stroke({ color: 0x202930, width: 3 });
        g.circle(x + w / 2, y + h / 2, Math.min(w, h) * 0.16).fill(0xc98f3f);
      } else if (variant === 2) {
        g.roundRect(x, y, w, h, 9).fill(0x39444d).stroke({ color: 0x151b21, width: 3 });
        g.rect(x + 7, y + h - 10, w - 14, 4).fill(0x222b32);
      } else {
        g.ellipse(x + w / 2, y + h / 2, w * 0.44, h * 0.38).fill(0x4a555e).stroke({ color: 0x202930, width: 3 });
      }
      return;
    }

    if (variant === 0) {
      g.rect(x + w * 0.38, y + h * 0.48, w * 0.24, h * 0.42).fill(0x6a4a2a);
      g.circle(x + w / 2, y + h * 0.36, Math.min(w, h) * 0.34).fill(0x3f7a33).stroke({ color: 0x2a5422, width: 3 });
      g.circle(x + w * 0.38, y + h * 0.28, Math.min(w, h) * 0.12).fill(0x65b354);
    } else if (variant === 1) {
      g.roundRect(x, y, w, h, 7).fill(0x7a5434).stroke({ color: 0x4d331d, width: 3 });
      for (let i = 0; i < 5; i++) {
        g.circle(x + 8 + i * ((w - 16) / 4), y + h * 0.42, 3.5).fill([0xff8fd0, 0xffd23f, 0xf4f7f9][i % 3]);
      }
    } else if (variant === 2) {
      g.ellipse(x + w / 2, y + h / 2, w * 0.44, h * 0.38).fill(0x4f8a3f).stroke({ color: 0x2f6a2f, width: 3 });
      g.ellipse(x + w * 0.38, y + h * 0.38, w * 0.16, h * 0.12).fill(0x6fae5a);
    } else {
      g.roundRect(x, y, w, h, 8).fill(0x5a3f22).stroke({ color: 0x33230f, width: 3 });
      g.ellipse(x + w / 2, y + h * 0.35, w * 0.36, h * 0.22).fill(0x4f9a4f);
    }
  }

  private buildCity(): void {
    const g = this.bg;
    g.rect(0, 0, LEGACY_WORLD, LEGACY_WORLD).fill(hex(STYLE.ground));
    this.drawGroundDetail(g, 1);
    g.rect(0, CENTER - 120, LEGACY_WORLD, 240).fill(hex(STYLE.road));
    g.rect(CENTER - 120, 0, 240, LEGACY_WORLD).fill(hex(STYLE.road));
    this.drawRoadEdgeDetail(g);
    g.rect(0, CENTER - 4, LEGACY_WORLD, 8).fill(hex(STYLE.roadLine));
    g.rect(CENTER - 4, 0, 8, LEGACY_WORLD).fill(hex(STYLE.roadLine));
    for (let i = -3; i <= 3; i++) {
      g.rect(CENTER - 130 + i * 40, CENTER - 150, 24, 60).fill(hex(STYLE.crosswalk));
      g.rect(CENTER - 150, CENTER - 130 + i * 40, 60, 24).fill(hex(STYLE.crosswalk));
    }

    type CityRect = { x: number; y: number; w: number; h: number };
    const addBuilding = (b: CityRect): void => {
      // 大楼体用明显圆角 + 略柔和的描边，避免方块边缘显得生硬；碰撞圆角与画面一致。
      g.roundRect(b.x, b.y, b.w, b.h, 22).fill(hex(STYLE.building)).stroke({ color: hex(STYLE.buildingEdge), width: 5 });
      g.roundRect(b.x + 12, b.y + 12, b.w - 24, 22, 8).fill(0x4a5560).stroke({ color: 0x2b343c, width: 3 });
      for (let wy = b.y + 64; wy < b.y + b.h - 42; wy += 88) {
        for (let wx = b.x + 54; wx < b.x + b.w - 42; wx += 90) {
          g.roundRect(wx, wy, 44, 48, 8).fill(0x8fc7e8).stroke({ color: 0x26313a, width: 3 });
          g.moveTo(wx + 22, wy + 5).lineTo(wx + 22, wy + 43).stroke({ color: 0x26313a, width: 2, alpha: 0.55 });
        }
      }
      this.colliders.push({ ...b, rad: 22 });
    };
    const addWall = (b: CityRect): void => {
      g.roundRect(b.x, b.y, b.w, b.h, 12).fill(0x7b858d).stroke({ color: 0x343d44, width: 4 });
      g.roundRect(b.x + 8, b.y + 7, Math.max(10, b.w - 16), 10, 5).fill(0xaab3b9).stroke({ color: 0x59636b, width: 2 });
      if (b.w >= b.h) {
        for (let sx = b.x + 22; sx < b.x + b.w - 18; sx += 52) {
          g.rect(sx, b.y + b.h - 17, 26, 8).fill(0xe8c33c).stroke({ color: 0x7a5520, width: 1.5 });
        }
      } else {
        for (let sy = b.y + 22; sy < b.y + b.h - 18; sy += 52) {
          g.rect(b.x + b.w - 17, sy, 8, 26).fill(0xe8c33c).stroke({ color: 0x7a5520, width: 1.5 });
        }
      }
      this.colliders.push({ ...b, rad: 12 });
    };

    // 外圈大墙：让地图边界一眼可见，也避免玩家走到没有反馈的世界边缘。
    [
      { x: 0, y: 0, w: LEGACY_WORLD, h: 48 }, { x: 0, y: LEGACY_WORLD - 48, w: LEGACY_WORLD, h: 48 },
      { x: 0, y: 0, w: 48, h: LEGACY_WORLD }, { x: LEGACY_WORLD - 48, y: 0, w: 48, h: LEGACY_WORLD },
    ].forEach(addWall);

    // 四角主楼、南北沿街楼和入口内侧楼体，围出大块街区。
    [
      { x: 120, y: 120, w: 560, h: 620 },
      { x: 3320, y: 120, w: 560, h: 620 },
      { x: 120, y: 3320, w: 560, h: 560 },
      { x: 3320, y: 3320, w: 560, h: 560 },
      { x: 820, y: 120, w: 520, h: 420 },
      { x: 2660, y: 120, w: 520, h: 420 },
      { x: 820, y: 3460, w: 520, h: 420 },
      { x: 2660, y: 3460, w: 520, h: 420 },
      { x: 430, y: 1450, w: 650, h: 250 },
      { x: 430, y: 2300, w: 650, h: 250 },
      { x: 2920, y: 1450, w: 650, h: 250 },
      { x: 2920, y: 2300, w: 650, h: 250 },
    ].forEach(addBuilding);

    // 长墙与短墙组成巷道、转角和可绕行街区；中央十字道路保持畅通。
    [
      { x: 180, y: 820, w: 880, h: 64 }, { x: 180, y: 900, w: 64, h: 420 },
      { x: 2940, y: 820, w: 880, h: 64 }, { x: 3756, y: 900, w: 64, h: 420 },
      { x: 180, y: 2820, w: 880, h: 64 }, { x: 180, y: 2900, w: 64, h: 360 },
      { x: 2940, y: 2820, w: 880, h: 64 }, { x: 3756, y: 2900, w: 64, h: 360 },
      { x: 1210, y: 1450, w: 80, h: 300 }, { x: 1210, y: 2250, w: 80, h: 300 },
      { x: 2710, y: 1450, w: 80, h: 300 }, { x: 2710, y: 2250, w: 80, h: 300 },
    ].forEach(addWall);

    this.safeX = CENTER;
    this.safeY = CENTER - 80;
    this.safeR = 130;
    g.circle(this.safeX, this.safeY, this.safeR).fill({ color: hex(STYLE.safeZone), alpha: 0.25 }).stroke({ color: hex(STYLE.safeZoneEdge), width: 4 });
    g.circle(this.safeX, this.safeY, 34).fill(hex(STYLE.safeZone));
    g.rect(this.safeX - 70, this.safeY + 40, 140, 60).fill(hex(STYLE.safeZone));
  }

  /** 地图 2：下水道「奔流管网」 */
  private buildSewer(): void {
    const g = this.bg;
    g.rect(0, 0, LEGACY_WORLD, LEGACY_WORLD).fill(hex('#141d24'));
    this.drawGroundDetail(g, 2);
    // 地面石板纹
    for (let i = 0; i < 60; i++) {
      const x = (i * 613) % LEGACY_WORLD;
      const y = (i * 331) % LEGACY_WORLD;
      g.rect(x, y, 180, 120).stroke({ color: 0x1c2a33, width: 2, alpha: 0.6 });
    }
    // 主水道（横向两车道 + 纵向两列）
    g.rect(0, CENTER - 280, LEGACY_WORLD, 560).fill(hex('#1d3a4a'));
    g.rect(CENTER - 280, 0, 560, LEGACY_WORLD).fill(hex('#1d3a4a'));
    // 清水（左）与污染水（右）配色区分
    g.rect(0, CENTER - 280, CENTER - 420, 560).fill({ color: hex('#2f6f8f'), alpha: 0.85 });
    g.rect(CENTER + 420, CENTER - 280, LEGACY_WORLD - CENTER - 420, 560).fill({ color: hex('#7a2f3f'), alpha: 0.85 });
    // 处理池（上方，重度毒水）
    g.rect(0, 60, LEGACY_WORLD, CENTER - 480).fill({ color: hex('#8a3540'), alpha: 0.9 });
    g.rect(0, 60, LEGACY_WORLD, CENTER - 480).fill({ color: 0xff2038, alpha: 0.15 });
    // 蓄水池（下方）
    g.rect(0, CENTER + 440, LEGACY_WORLD, LEGACY_WORLD - CENTER - 500).fill({ color: hex('#1f4a5a'), alpha: 0.8 });
    // 水道边缘警示线
    g.rect(0, CENTER - 288, LEGACY_WORLD, 8).fill(hex('#2a3a44'));
    g.rect(0, CENTER + 280, LEGACY_WORLD, 8).fill(hex('#2a3a44'));
    this.drawWaterEdgeDetail(g);

    // 铁质管道墙（带缺口，形成环形通路）
    const pipes = [
      { x: CENTER - 900, y: CENTER - 296, w: 500, h: 20 },
      { x: CENTER + 400, y: CENTER - 296, w: 500, h: 20 },
      { x: CENTER - 900, y: CENTER + 276, w: 500, h: 20 },
      { x: CENTER + 400, y: CENTER + 276, w: 500, h: 20 },
      { x: CENTER - 296, y: CENTER - 900, w: 20, h: 500 },
      { x: CENTER - 296, y: CENTER + 400, w: 20, h: 500 },
      { x: CENTER + 276, y: CENTER - 900, w: 20, h: 500 },
      { x: CENTER + 276, y: CENTER + 400, w: 20, h: 500 },
      { x: CENTER - 70, y: CENTER - 70, w: 140, h: 140 }, // 中央阀门井
      // 两侧零星设备
      { x: 300, y: 320, w: 260, h: 90 },
      { x: 3440, y: 320, w: 260, h: 90 },
      { x: 320, y: 3600, w: 300, h: 100 },
      { x: 3380, y: 3600, w: 300, h: 100 },
    ];
    for (const p of pipes) {
      g.roundRect(p.x, p.y, p.w, p.h, 10).fill(hex('#41505b')).stroke({ color: hex('#151b21'), width: 4 });
      if (p.w >= p.h) {
        g.roundRect(p.x + 8, p.y + 4, Math.max(8, p.w - 16), 4, 2).fill(0x66747e);
      } else {
        g.roundRect(p.x + 4, p.y + 8, 4, Math.max(8, p.h - 16), 2).fill(0x66747e);
      }
      this.colliders.push({ ...p, rad: 10 });
    }
    // 中央阀门细节
    g.circle(CENTER, CENTER, 90).stroke({ color: hex('#8a5a2a'), width: 8, alpha: 0.9 });
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      g.circle(CENTER + Math.cos(a) * 66, CENTER + Math.sin(a) * 66, 8).fill(hex('#c98f3f'));
    }

    // 干燥平台
    const platColors = '#6a7680';
    for (const p of SEWER_PLATFORM_RECTS) {
      g.roundRect(p.x, p.y, p.w, p.h, 14).fill(hex(platColors)).stroke({ color: hex('#3a434b'), width: 4 });
      g.roundRect(p.x + 10, p.y + 10, p.w - 20, p.h - 20, 8).stroke({ color: hex('#4a555e'), width: 2, alpha: 0.7 });
    }
    g.circle(SEWER_ENTRY.x, SEWER_ENTRY.y, SEWER_ENTRY.r).fill(hex(platColors)).stroke({ color: hex('#3a434b'), width: 5 });
    for (let k = 0; k < 3; k++) {
      g.circle(SEWER_ENTRY.x, SEWER_ENTRY.y, SEWER_ENTRY.r * (0.35 + k * 0.25)).stroke({ color: hex('#4a555e'), width: 2, alpha: 0.7 });
    }

    this.safeX = SEWER_ENTRY.x;
    this.safeY = SEWER_ENTRY.y;
    this.safeR = 150;
    g.circle(this.safeX, this.safeY, 34).fill(hex(STYLE.safeZone));
    g.rect(this.safeX - 70, this.safeY + 44, 140, 56).fill(hex(STYLE.safeZone));
  }

  /** 地图 3：花园「密语花园」 */
  private buildGarden(): void {
    const g = this.bg;
    g.rect(0, 0, LEGACY_WORLD, LEGACY_WORLD).fill(hex('#2e5a2e'));
    this.drawGroundDetail(g, 3);
    // 草地斑块
    for (let i = 0; i < 90; i++) {
      const x = (i * 431) % LEGACY_WORLD;
      const y = (i * 277) % LEGACY_WORLD;
      g.circle(x, y, 60 + (i % 5) * 18).fill({ color: 0x3a6b38, alpha: 0.55 });
    }
    // 外围栅栏：视觉与碰撞边界保持一致，避免玩家贴着看不见的墙移动。
    const fenceRects: { x: number; y: number; w: number; h: number }[] = [
      { x: 20, y: 20, w: LEGACY_WORLD - 40, h: 18 },
      { x: 20, y: LEGACY_WORLD - 38, w: LEGACY_WORLD - 40, h: 18 },
      { x: 20, y: 20, w: 18, h: LEGACY_WORLD - 40 },
      { x: LEGACY_WORLD - 38, y: 20, w: 18, h: LEGACY_WORLD - 40 },
    ];
    for (const f of fenceRects) {
      g.roundRect(f.x, f.y, f.w, f.h, 8).fill(hex('#6a5036')).stroke({ color: hex('#3f2e1d'), width: 4 });
      this.colliders.push({ ...f, rad: 8 });
    }

    // 东侧高草丛
    for (let i = 0; i < 160; i++) {
      const x = CENTER + 640 + (i * 97) % 1320;
      const y = 200 + (i * 173) % 3600;
      g.ellipse(x, y, 26, 44).fill({ color: 0x4f8a3f, alpha: 0.85 });
      g.ellipse(x - 6, y - 8, 8, 16).fill({ color: 0x6fae5a, alpha: 0.8 });
    }

    // 北侧池塘
    g.ellipse(CENTER, CENTER - 1000, 460, 300).fill(hex('#3f7fb0')).stroke({ color: hex('#2a5a80'), width: 6 });
    g.ellipse(CENTER, CENTER - 1000, 380, 230).fill({ color: 0x5aa0d0, alpha: 0.5 });
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const px = CENTER + Math.cos(a) * 250;
      const py = CENTER - 1000 + Math.sin(a) * 150;
      g.circle(px, py, 30).fill(hex('#4f9a4f')).stroke({ color: hex('#2f6a2f'), width: 3 });
      g.rect(px - 12, py - 8, 24, 16).fill({ color: 0xffd9d9, alpha: 0.8 });
    }
    g.rect(CENTER - 60, CENTER - 1040, 120, 60).fill(hex('#8a6a42')).stroke({ color: hex('#5a4632'), width: 3 });
    this.drawPondShoreDetail(g);

    // 古树根区（最北）
    g.circle(CENTER, 260, 170).fill(hex('#6a4a2a')).stroke({ color: hex('#3f2a16'), width: 6 });
    g.circle(CENTER, 240, 90).fill(hex('#7a5a36'));
    const roots = [
      { x: CENTER - 420, y: 300, w: 260, h: 40 },
      { x: CENTER - 40, y: 300, w: 380, h: 40 },
      { x: CENTER + 420, y: 300, w: 320, h: 40 },
      { x: CENTER - 300, y: 60, w: 40, h: 240 },
      { x: CENTER + 260, y: 60, w:40, h: 240 },
      { x: CENTER - 110, y: 340, w: 220, h: 120 },
    ];
    for (const r of roots) {
      g.roundRect(r.x, r.y, r.w, r.h, 12).fill(hex('#5a3f22')).stroke({ color: hex('#33230f'), width: 4 });
      this.colliders.push({ ...r, rad: 12 });
    }

    // 中央树篱迷宫（双环带缺口，保证连通）
    const hedge = hex('#3f7a33');
    const hedgeEdge = hex('#2a5422');
    const hedges = [
      // 外环
      { x: CENTER - 450, y: CENTER - 450, w: 600, h: 40 },
      { x: CENTER + 330, y: CENTER - 450, w: 120, h: 40 },
      { x: CENTER - 450, y: CENTER + 410, w: 120, h: 40 },
      { x: CENTER - 150, y: CENTER + 410, w: 600, h: 40 },
      { x: CENTER - 450, y: CENTER - 450, w: 40, h: 120 },
      { x: CENTER - 450, y: CENTER - 150, w: 40, h: 600 },
      { x: CENTER + 410, y: CENTER - 450, w: 40, h: 600 },
      { x: CENTER + 410, y: CENTER + 330, w: 40, h: 120 },
      // 内环
      { x: CENTER - 220, y: CENTER - 220, w: 300, h: 30 },
      { x: CENTER + 200, y: CENTER - 220, w: 20, h: 30 },
      { x: CENTER - 220, y: CENTER + 190, w: 20, h: 30 },
      { x: CENTER - 80, y: CENTER + 190, w: 300, h: 30 },
      { x: CENTER - 220, y: CENTER - 220, w: 30, h: 20 },
      { x: CENTER - 220, y: CENTER - 80, w: 30, h: 300 },
      { x: CENTER + 190, y: CENTER - 220, w: 30, h: 300 },
      { x: CENTER + 190, y: CENTER + 200, w: 30, h: 20 },
      // 中央花坛
      { x: CENTER - 60, y: CENTER - 60, w: 120, h: 120 },
    ];
    for (const h of hedges) {
      g.roundRect(h.x, h.y, h.w, h.h, 14).fill(hedge).stroke({ color: hedgeEdge, width: 5 });
      if (h.w >= h.h) {
        g.roundRect(h.x + 8, h.y + 5, Math.max(8, h.w - 16), 5, 3).fill(0x65b354);
      } else {
        g.roundRect(h.x + 5, h.y + 8, 5, Math.max(8, h.h - 16), 3).fill(0x65b354);
      }
      this.colliders.push({ ...h, rad: 14 });
    }
    // 花坛花朵
    for (let k = 0; k < 9; k++) {
      const a = (k * Math.PI * 2) / 9;
      g.circle(CENTER + Math.cos(a) * 34, CENTER + Math.sin(a) * 34, 8).fill([0xff8fd0, 0xffd23f, 0xfff3f4, 0xb56bff][k % 4]);
    }

    // 西侧温室
    const glass = hex('#7fd6c9');
    g.rect(CENTER - 1180, CENTER - 760, 560, 24).fill(glass).stroke({ color: hex('#3a6a60'), width: 3 });
    g.rect(CENTER - 1180, CENTER - 760, 24, 480).fill(glass).stroke({ color: hex('#3a6a60'), width: 3 });
    g.rect(CENTER - 1180, CENTER - 220, 240, 24).fill(glass).stroke({ color: hex('#3a6a60'), width: 3 });
    g.rect(CENTER - 860, CENTER - 220, 300, 24).fill(glass).stroke({ color: hex('#3a6a60'), width: 3 });
    g.rect(CENTER - 620, CENTER - 760, 24, 480).fill(glass).stroke({ color: hex('#3a6a60'), width: 3 });
    g.rect(CENTER - 1150, CENTER - 730, 520, 420).fill({ color: 0x9fe8da, alpha: 0.25 });
    const pots = [
      { x: CENTER - 1080, y: CENTER - 660, w: 90, h: 70 },
      { x: CENTER - 900, y: CENTER - 420, w: 90, h: 70 },
      { x: CENTER - 760, y: CENTER - 640, w: 80, h: 80 },
      { x: CENTER - 1000, y: CENTER - 320, w: 100, h: 60 },
    ];
    for (const p of pots) {
      g.roundRect(p.x, p.y, p.w, p.h, 8).fill(hex('#8a5a32')).stroke({ color: hex('#5a3a1e'), width: 3 });
      g.ellipse(p.x + p.w / 2, p.y - 6, p.w * 0.45, 18).fill(hex('#4f9a4f'));
      this.colliders.push({ ...p, rad: 8 });
    }

    // 荆棘丛（带刺，不参与碰撞，仅作视觉）
    for (const t of GARDEN_THORNS) {
      g.roundRect(t.x, t.y, t.w, t.h, 6).fill({ color: 0x7a2f3f, alpha: 0.85 }).stroke({ color: 0x4a1822, width: 3 });
      for (let i = 0; i < 5; i++) {
        const sx = t.x + ((i + 0.5) * t.w) / 5;
        g.poly([sx - 8, t.y, sx, t.y - 16, sx + 8, t.y]).fill(0x9a3f52);
        g.poly([sx - 8, t.y + t.h, sx, t.y + t.h + 16, sx + 8, t.y + t.h]).fill(0x9a3f52);
      }
    }

    // 出生点木栅栏门（南侧）
    this.safeX = CENTER;
    this.safeY = CENTER + 1500;
    this.safeR = 130;
    g.circle(this.safeX, this.safeY, this.safeR).fill({ color: hex(STYLE.safeZone), alpha: 0.22 }).stroke({ color: hex(STYLE.safeZoneEdge), width: 4 });
    g.rect(this.safeX - 90, this.safeY - 12, 180, 24).fill(hex('#8a6a42')).stroke({ color: hex('#5a4632'), width: 3 });
    g.circle(this.safeX, this.safeY + 40, 30).fill(hex(STYLE.safeZone));
    g.rect(this.safeX - 70, this.safeY + 74, 140, 52).fill(hex(STYLE.safeZone));
  }

  // ---- 玩家 ----
  private spawnPlayer(): void {
    const acct = currentAccount();
    const level = acct?.level ?? 1;
    const maxHp = playerMaxHp(level) * (1 + this.talentMul('hp'));
    const node = new Container();
    node.label = 'player';
    const body = new Graphics();
    const ring = new Graphics();
    const hpBar = new Graphics();
    node.addChild(ring);
    node.addChild(body);
    this.worldLayer.addChild(hpBar); // 血条独立渲染，保持水平不随花朵旋转
    const petals: Graphics[] = [];
    for (let i = 0; i < PETAL_SLOTS; i++) {
      const p = new Graphics();
      // 花瓣放在世界层而不是花朵节点下：不再像贴在花身上的装饰，
      // 每帧用独立的漂浮、旋转和轻微缩放表现“绕着玩家飞”。
      this.worldLayer.addChild(p);
      petals.push(p);
    }
    this.worldLayer.addChild(node);

    const spawn = MAP_SPAWNS[this.mapId] ?? MAP_SPAWNS[1];
    const useSaved =
      acct?.lastMap === this.mapId &&
      acct.lastX > 0 &&
      acct.lastX < WORLD &&
      acct.lastY > 0 &&
      acct.lastY < WORLD &&
      !this.collideCircle(acct.lastX, acct.lastY, PLAYER_RADIUS); // 存档点卡进障碍就回出生点
    const x = useSaved ? acct!.lastX : spawn.x;
    const y = useSaved ? acct!.lastY : spawn.y;

    this.flower = {
      x,
      y,
      hp: maxHp,
      maxHp,
      level,
      xp: acct?.xp ?? 0,
      stars: acct?.stars ?? 0,
      aim: -Math.PI / 2,
      atkTimer: 0,
      attackAnimTimer: 0,
      invuln: 0,
      node,
      body,
      ring,
      hpBar,
      petals,
    };
    this.petalRuntime = Array.from({ length: PETAL_SLOTS }, () => ({
      x: 0, y: 0, dx: 0, dy: -1, reach: 0, half: 0, active: false,
    }));
    this.petalOrbitCur = PETAL_ORBIT_NORMAL;
    this.attackHitMobs.clear();
    this.attackLifeSteal = 0;
    this.attackHealDone = false;
    this.attackFxDone = false;
    this.mouseWX = x;
    this.mouseWY = y - 200;
    this.rebuildPlayerVisuals();
  }

  private talentMul(id: string): number {
    const acct = currentAccount();
    if (!acct) return 0;
    const points = acct.talents[id] ?? 0;
    const def = TALENTS.find((t) => t.id === id);
    return def ? points * def.perPoint : 0;
  }

  private equippedPetals(): PetalInstance[] {
    const acct = currentAccount();
    if (!acct) return [];
    return acct.loadout.filter((p): p is PetalInstance => p != null);
  }

  private playerSpeed(): number {
    let bonus = this.talentMul('speed');
    for (const p of this.equippedPetals()) {
      const def = PETALS[p.kind];
      bonus += (def.moveBonus ?? 0) * TIER_META[p.tier].petalMul;
    }
    return PLAYER_BASE_SPEED * POSTURE[this.effectivePosture()].speed * (1 + bonus);
  }

  private playerArmor(): number {
    let bonus = this.talentMul('armor');
    for (const p of this.equippedPetals()) {
      const def = PETALS[p.kind];
      bonus += (def.armorBonus ?? 0) * TIER_META[p.tier].petalMul;
    }
    return clamp(POSTURE[this.effectivePosture()].armor * (1 + bonus), 0.2, 8);
  }

  private playerAttackRange(): number {
    return 116 * (1 + this.talentMul('range')) * POSTURE[this.effectivePosture()].range;
  }

  private playerHealPerSec(): number {
    let h = 0;
    for (const p of this.equippedPetals()) {
      const def = PETALS[p.kind];
      h += (def.healPerSec ?? 0) * TIER_META[p.tier].petalMul;
    }
    return h;
  }

  private totalAttackDamage(): number {
    let d = 0;
    for (const p of this.equippedPetals()) {
      const def = PETALS[p.kind];
      d += (def.damage ?? 0) * TIER_META[p.tier].petalMul;
    }
    return d * (1 + this.talentMul('damage'));
  }

  private damageByType(): Record<DamageType, number> {
    const out: Record<DamageType, number> = { physical: 0, electric: 0, poison: 0, heal: 0, utility: 0 };
    const talentMul = 1 + this.talentMul('damage');
    for (const p of this.equippedPetals()) {
      const def = PETALS[p.kind];
      if (!def.damage) continue;
      const type = petalDamageType(p.kind);
      out[type] += def.damage * TIER_META[p.tier].petalMul * talentMul;
    }
    return out;
  }

  private effectivePosture(): 'normal' | 'attack' | 'defense' {
    const acct = currentAccount();
    const invA = acct?.invertAttack ?? false;
    const invD = acct?.invertDefense ?? false;
    if (this.defendHeld) return invD ? 'normal' : 'defense';
    if (this.attackHeld) return invA ? 'normal' : 'attack';
    if (invA) return 'attack';
    if (invD) return 'defense';
    return 'normal';
  }

  private rebuildPlayerVisuals(): void {
    const f = this.flower;
    if (!f) return;
    const equipped = this.equippedPetals();
    const items: (PetalInstance | null)[] = [];
    for (let i = 0; i < PETAL_SLOTS; i++) items.push(equipped[i] ?? null);
    // 主角：florr.io 式笑脸花朵
    drawHero(f.body, PLAYER_RADIUS);
    for (let i = 0; i < PETAL_SLOTS; i++) {
      const g = f.petals[i];
      g.clear();
      const p = items[i];
      if (!p) {
        // 空槽位：浅色小圆点
        g.circle(0, 0, 8).fill(0x1c2830).stroke({ color: 0x3a4650, width: 1.5, alpha: 0.6 });
        continue;
      }
      const s = 16 + tierIndex(p.tier) * 2;
      drawPetal(g, p.kind, p.tier, s);
    }
  }

  // ---- 地图机制 ----
  /** 世界坐标 → 旧地图设计坐标（背景与地形数据按 4000 设计、MAP_WORLD_SCALE 放大） */
  private dx(x: number): number {
    return x / MAP_WORLD_SCALE;
  }

  private dy(y: number): number {
    return y / MAP_WORLD_SCALE;
  }

  /** 下水道干燥平台判定 */
  private onSewerPlatform(x: number, y: number): boolean {
    const lx = this.dx(x);
    const ly = this.dy(y);
    if (Math.hypot(lx - SEWER_ENTRY.x, ly - SEWER_ENTRY.y) < SEWER_ENTRY.r) return true;
    return SEWER_PLATFORM_RECTS.some((p) => lx > p.x && lx < p.x + p.w && ly > p.y && ly < p.y + p.h);
  }

  /** 下水道水流推力（环形水道，顺时针） */
  private flowAt(x: number, y: number): { dx: number; dy: number } | null {
    if (this.mapId !== 2) return null;
    if (this.onSewerPlatform(x, y)) return null;
    const lx = this.dx(x);
    const ly = this.dy(y);
    const inLeft = lx >= CENTER - 280 && lx <= CENTER - 110 && Math.abs(ly - CENTER) <= 280;
    const inRight = lx >= CENTER + 110 && lx <= CENTER + 280 && Math.abs(ly - CENTER) <= 280;
    const inTop = ly >= CENTER - 280 && ly <= CENTER - 110 && Math.abs(lx - CENTER) > 110;
    const inBot = ly >= CENTER + 110 && ly <= CENTER + 280 && Math.abs(lx - CENTER) > 110;
    if (inLeft) return { dx: 0, dy: -1 };
    if (inRight) return { dx: 0, dy: 1 };
    if (inTop) return { dx: -1, dy: 0 };
    if (inBot) return { dx: 1, dy: 0 };
    return null;
  }

  /** 下水道毒水强度：0 无 / 1 轻度（右侧污染管网）/ 2 重度（上方处理池） */
  private poisonStrength(x: number, y: number): number {
    if (this.mapId !== 2) return 0;
    if (this.onSewerPlatform(x, y)) return 0;
    if (this.dy(y) < CENTER - 420) return 2;
    if (this.dx(x) > CENTER + 420) return 1;
    return 0;
  }

  private inDeepWater(x: number, y: number): boolean {
    if (this.mapId !== 2) return false;
    if (this.onSewerPlatform(x, y)) return false;
    const lx = this.dx(x);
    const ly = this.dy(y);
    return (Math.abs(ly - CENTER) <= 280 && Math.abs(lx - CENTER) > 110) || Math.abs(lx - CENTER) <= 280;
  }

  private inGrass(x: number, y: number): boolean {
    return this.mapId === 3 && this.dx(x) > CENTER + 620 && Math.abs(this.dy(y) - CENTER) < 900;
  }

  private inPond(x: number, y: number): boolean {
    if (this.mapId !== 3) return false;
    const ddx = (this.dx(x) - CENTER) / 460;
    const ddy = (this.dy(y) - (CENTER - 1000)) / 300;
    return ddx * ddx + ddy * ddy <= 1;
  }

  private inGreenhouse(x: number, y: number): boolean {
    return this.mapId === 3 && this.dx(x) > CENTER - 1200 && this.dx(x) < CENTER - 600 && this.dy(y) > CENTER - 760 && this.dy(y) < CENTER - 260;
  }

  private onThorns(x: number, y: number): boolean {
    if (this.mapId !== 3) return false;
    const lx = this.dx(x);
    const ly = this.dy(y);
    const playerDesignRadius = PLAYER_RADIUS / MAP_WORLD_SCALE;
    return GARDEN_THORNS.some(
      (t) => lx > t.x - playerDesignRadius && lx < t.x + t.w + playerDesignRadius
        && ly > t.y - playerDesignRadius && ly < t.y + t.h + playerDesignRadius,
    );
  }

  private hasPetal(kind: PetalKind): boolean {
    return this.equippedPetals().some((p) => p.kind === kind);
  }

  /** 下水道：水流 + 毒水 + 污染层 */
  private applySewerMechanics(delta: number): void {
    const f = this.flower!;
    const flow = this.flowAt(f.x, f.y);
    if (flow) {
      const strength = 130 * (1 + Math.max(0, this.flowBoost));
      const resist = this.hasPetal('algae') ? 0.3 : 1;
      const nx = f.x + flow.dx * strength * resist * delta;
      const ny = f.y + flow.dy * strength * resist * delta;
      if (!this.collideCircle(nx, ny, PLAYER_RADIUS)) {
        f.x = nx;
        f.y = ny;
      }
    }
    const ps = this.poisonStrength(f.x, f.y);
    if (ps > 0) {
      this.pollution = Math.min(10, this.pollution + ps * delta * 1.5);
      this.poisonTick -= delta;
      if (this.poisonTick <= 0) {
        this.poisonTick = 0.5;
        const hasDew = this.hasPetal('dew');
        const pct = (0.008 + 0.0007 * this.pollution) * ps * (hasDew ? 0.5 : 1);
        f.hp = Math.max(1, f.hp - f.maxHp * pct);
        this.spawnParticles(f.x, f.y, 2, 0xff3f6f);
        if (Math.random() < 0.25) this.toast('⚠ 毒水正在侵蚀！污染 ' + Math.round(this.pollution) + ' 层，快去干燥平台');
      }
    } else {
      const decay = this.hasPetal('dew') ? 1.2 : 0.35; // 离开后残留约 3 秒
      this.pollution = Math.max(0, this.pollution - delta * decay);
    }
    this.dangerOverlay.alpha = Math.min(0.5, this.pollution * 0.05);
  }

  /** 花园：荆棘割伤 */
  private applyGardenMechanics(delta: number): void {
    const f = this.flower!;
    if (this.onThorns(f.x, f.y)) {
      this.thornT -= delta;
      if (this.thornT <= 0) {
        this.thornT = 0.6;
        f.hp = Math.max(1, f.hp - 6);
        this.spawnParticles(f.x, f.y, 2, 0xff5b5b);
        this.syncHud();
      }
      if (!this.thornWarned) {
        this.thornWarned = true;
        this.toast('⚠ 荆棘丛造成割伤！尽快离开');
      }
    }
  }

  /** 附近传送门交互 */
  private tryInteract(): void {
    const f = this.flower;
    if (!f) return;
    for (const p of this.portals()) {
      if (Math.hypot(f.x - p.x, f.y - p.y) < 100) {
        this.enterMap(p.target);
        return;
      }
    }
    this.toast('附近没有可交互的入口');
  }

  // ---- 主循环 ----
  private tick(delta: number): void {
    const f = this.flower;
    if (!f) return;

    if (this.flowBoost > 0) this.flowBoost -= delta;

    // 地图氛围粒子（世界坐标）
    if (this.mapId === 2 && Math.random() < delta * 24) {
      const top = Math.random() < 0.5;
      const x = top ? 400 + Math.random() * (WORLD - 800) : (CENTER + 450) * MAP_WORLD_SCALE + Math.random() * WORLD * 0.28;
      const y = top ? 200 + Math.random() * (CENTER - 500) * MAP_WORLD_SCALE : (CENTER - 1500) * MAP_WORLD_SCALE + Math.random() * WORLD * 0.52;
      this.spawnParticles(x, y, 1, 0xff3f6f);
    }
    if (this.mapId === 3 && Math.random() < delta * 18) {
      this.spawnParticles(200 + Math.random() * (WORLD - 400), 200 + Math.random() * (WORLD - 400), 1, 0xffe08a);
    }

    if (this.respawnTimer > 0) {
      this.respawnTimer -= delta;
      if (this.respawnTimer <= 0) this.respawn();
      this.updateMobs(delta, true);
      this.updateRemotes(delta);
      return;
    }

    this.updatePlayer(delta);
    this.updateMobs(delta, false);
    this.updateProjectiles(delta);
    this.updatePickups(delta);
    this.updateSpawns(delta);
    this.updateEvents(delta);
    this.updateParticles(delta);
    this.updateFloaters(delta);
    this.updateRemotes(delta);
    this.updateCamera();
    this.drawMinimap();
    this.syncHud();
  }

  private updatePlayer(delta: number): void {
    const f = this.flower!;
    const acct = currentAccount();
    const useWasd = acct?.useWasd ?? false;

    let dx = 0;
    let dy = 0;
    if (useWasd) {
      if (this.keys.has('KeyW')) dy -= 1;
      if (this.keys.has('KeyS')) dy += 1;
      if (this.keys.has('KeyA')) dx -= 1;
      if (this.keys.has('KeyD')) dx += 1;
      // WASD 模式瞄准优先跟随鼠标指针（florr.io 式风筝走位），鼠标贴近自身时才按移动方向
      const md = Math.hypot(this.mouseWX - f.x, this.mouseWY - f.y);
      if (md > 48) this.aimAngle = Math.atan2(this.mouseWY - f.y, this.mouseWX - f.x);
      else if (dx !== 0 || dy !== 0) this.aimAngle = Math.atan2(dy, dx);
    } else if (this.joyId != null) {
      dx = this.joyDX / 90;
      dy = this.joyDY / 90;
      if (dx !== 0 || dy !== 0) this.aimAngle = Math.atan2(dy, dx);
    } else {
      const dist = Math.hypot(this.mouseWX - f.x, this.mouseWY - f.y);
      if (dist > 12) {
        dx = (this.mouseWX - f.x) / dist;
        dy = (this.mouseWY - f.y) / dist;
        this.aimAngle = Math.atan2(dy, dx);
      }
    }

    if (dx !== 0 || dy !== 0) {
      let sp = this.playerSpeed();
      // 地图地形影响
      if (this.mapId === 2 && this.inDeepWater(f.x, f.y) && !this.hasPetal('algae')) sp *= 0.78;
      if (this.mapId === 3) {
        if (this.inGrass(f.x, f.y)) sp *= 0.85;
        if (this.inPond(f.x, f.y)) sp *= 0.88;
        if (this.inGreenhouse(f.x, f.y)) sp *= 0.9;
      }
      const nx = f.x + dx * sp * delta;
      const ny = f.y + dy * sp * delta;
      if (!this.collideCircle(nx, ny, PLAYER_RADIUS)) {
        f.x = nx;
        f.y = ny;
      }
    }
    // 攻击方向始终跟随当前瞄准角（修复攻击固定朝上的问题）
    f.aim = this.aimAngle;

    // 地图机制（水流/毒水/荆棘）
    if (this.mapId === 2) this.applySewerMechanics(delta);
    if (this.mapId === 3) this.applyGardenMechanics(delta);

    if (f.hp < f.maxHp) f.hp = Math.min(f.maxHp, f.hp + this.playerHealPerSec() * delta);
    if (f.invuln > 0) f.invuln -= delta;
    f.atkTimer -= delta;
    if (f.attackAnimTimer > 0) {
      f.attackAnimTimer = Math.max(0, f.attackAnimTimer - delta);
      if (f.attackAnimTimer === 0) this.attackHitMobs.clear();
    }

    if (this.effectivePosture() === 'attack' && f.atkTimer <= 0) {
      f.atkTimer = ATTACK_INTERVAL;
      this.doPlayerAttack();
    }
    this.fireRanged(delta);

    this.orbit += delta * 1.2;
    f.node.position.set(f.x, f.y);
    f.node.rotation = this.aimAngle;
    const range = this.playerAttackRange();
    const posture = this.effectivePosture();
    const equipped = this.equippedPetals();
    // 攻击姿态在很高的固定轨道运行（不再向外一刺一刺），普通姿态中等，防御姿态贴近身体。
    // 用与帧率无关的指数平滑在三档半径之间过渡，切姿态时花瓣不会瞬间跳变。
    const targetOrbit = posture === 'attack'
      ? PETAL_ORBIT_ATTACK
      : posture === 'defense'
        ? PETAL_ORBIT_DEFENSE
        : PETAL_ORBIT_NORMAL;
    this.petalOrbitCur += (targetOrbit - this.petalOrbitCur) * (1 - Math.exp(-delta * 12));

    for (let i = 0; i < PETAL_SLOTS; i++) {
      const ang = this.orbit + (i * Math.PI * 2) / PETAL_SLOTS;
      const floatT = this.elapsed * 2.1 + i * 1.37;
      // 三档轨道半径 + 轻微上下浮动，让花瓣有独立漂浮感；旋转方向错开，避免像同一圈贴纸。
      const r = this.petalOrbitCur + Math.sin(floatT) * PETAL_ORBIT_FLOAT;
      const px = f.x + Math.cos(ang) * r;
      const py = f.y + Math.sin(ang) * r + Math.sin(floatT * 1.15) * 5;
      const idleRotation = this.elapsed * (i % 2 === 0 ? 0.55 : -0.48) + i * 0.9;
      // 攻击姿态下花瓣尖端始终朝外；普通/防御姿态恢复各自的漂浮旋转。
      const rotation = posture === 'attack' ? ang + Math.PI / 2 : idleRotation;
      f.petals[i].position.set(px, py);
      f.petals[i].rotation = rotation;
      const pop = 1 + Math.sin(floatT * 1.4) * 0.055;
      f.petals[i].scale.set(pop);

      const item = equipped[i];
      const visualS = item ? 16 + tierIndex(item.tier) * 2 : 16;
      const capsule = item ? PETAL_HIT_CAPSULES[item.kind] : PETAL_CAPSULE_EMPTY;
      // drawPetal 的图形原点在花瓣根部，局部 -y 朝向尖端；按当前旋转换算成世界方向，
      // 碰撞判定沿这根“胶囊”从根部采到尖端，整个花瓣碰到怪物都算命中。
      this.petalRuntime[i] = {
        x: px,
        y: py,
        dx: Math.sin(rotation),
        dy: -Math.cos(rotation),
        reach: capsule.reach * visualS * pop,
        half: capsule.half * visualS * pop,
        active: !!item && PETALS[item.kind].category !== 'ranged',
      };
    }

    // 攻击动作进行中，花瓣实时接触才结算；每瓣每招每怪只命中一次（去重在 resolvePetalHits 内）。
    if (f.attackAnimTimer > 0) this.resolvePetalHits(equipped);
    // 花朵下方绿血条（florr.io 式，始终水平）
    f.hpBar.clear();
    f.hpBar.position.set(f.x, f.y + PLAYER_RADIUS + 18);
    f.hpBar.rect(-26, -4, 52, 8).fill(0x18232b).stroke({ color: 0x0b1a24, width: 1, alpha: 0.8 });
    const ratio = clamp(f.hp / f.maxHp, 0, 1);
    if (ratio > 0) {
      f.hpBar.rect(-24, -2, 48 * ratio, 4).fill(ratio > 0.4 ? 0x5bd06a : 0xff5b5b);
    }
    const ringRange = range;
    f.ring.clear();
    f.ring.circle(0, 0, ringRange).stroke({
      color: posture === 'defense' ? 0x3fa8d8 : posture === 'attack' ? 0xffd23f : 0xffffff,
      width: 2,
      alpha: posture === 'normal' ? 0.12 : 0.4,
    });

    // 心跳与位置存档
    heartbeat(f.x, f.y, this.mapId, this.mapId === 1 ? 'city' : this.mapId === 2 ? 'sewer' : 'garden');
    if (acct && Math.random() < delta * 0.5) {
      acct.lastX = Math.round(f.x);
      acct.lastY = Math.round(f.y);
      saveCurrentAccount(acct);
    }
  }

  /** 出招瞬间只启动挥瓣计时并清空本次命中记录；实际伤害在花瓣实时接触时结算。 */
  private doPlayerAttack(): void {
    const f = this.flower!;
    f.attackAnimTimer = ATTACK_ANIM_TIME;
    this.attackHitMobs.clear();
    this.attackHealDone = false;
    this.attackFxDone = false;
    let lifeSteal = 0;
    for (const p of this.equippedPetals()) {
      const def = PETALS[p.kind];
      lifeSteal += (def.lifesteal ?? 0) * TIER_META[p.tier].petalMul;
    }
    this.attackLifeSteal = lifeSteal;
  }

  /**
   * 一瓣花瓣的完整胶囊是否碰到怪物的贴身椭圆。
   * 花瓣沿长轴采若干点；怪物椭圆跟随身体朝向旋转，并按花瓣半宽加少量宽容外扩，
   * 这样花瓣尖端、侧边擦到怪物身体都算命中，同时不再用明显偏大的整圆。
   */
  private petalTouchesMob(
    p: { x: number; y: number; dx: number; dy: number; reach: number; half: number },
    m: Mob,
  ): boolean {
    const r = m.size * 0.5;
    const prof = MOB_HIT_PROFILES[m.kind] ?? MOB_HIT_DEFAULT;
    const oy = r * (prof.oy ?? 0);
    const rx = r * prof.rx + p.half + MOB_HIT_PAD;
    const ry = r * prof.ry + p.half + MOB_HIT_PAD;
    const cos = Math.cos(m.body.rotation);
    const sin = Math.sin(m.body.rotation);
    for (let k = 0; k < PETAL_HIT_SAMPLES; k++) {
      // 从根部稍后方（花瓣图形原点约在根部）一直采到尖端，保证整瓣都参与判定。
      const t = -0.15 + (1.15 * k) / (PETAL_HIT_SAMPLES - 1);
      const px = p.x + p.dx * p.reach * t;
      const py = p.y + p.dy * p.reach * t;
      const wx = px - m.x;
      const wy = py - m.y;
      // 世界坐标转到怪物本地坐标（身体会朝向移动方向旋转），椭圆纵向偏移 oy 也在本地系中。
      const lx = cos * wx + sin * wy;
      const ly = -sin * wx + cos * wy - oy;
      if (lx * lx / (rx * rx) + ly * ly / (ry * ry) <= 1) return true;
    }
    return false;
  }

  /** 每帧用花瓣当前胶囊与怪物贴身椭圆做重叠判定；每片花瓣对每只怪一次出招只命中一次。 */
  private resolvePetalHits(equipped: PetalInstance[]): void {
    const f = this.flower!;
    const damageMul = 1 + this.talentMul('damage');

    for (let i = 0; i < PETAL_SLOTS; i++) {
      const p = equipped[i];
      const runtime = this.petalRuntime[i];
      if (!p || !runtime?.active) continue;
      const def = PETALS[p.kind];
      // 远程花瓣仍由 fireRanged 投射物处理，这里不能再按近战圆碰撞重复结算。
      if (def.category === 'ranged') continue;

      const tierMul = TIER_META[p.tier].petalMul;
      const dmg = (def.damage ?? 0) * tierMul * damageMul;
      if (dmg <= 0) continue;

      for (const m of [...this.mobs]) {
        if (m.hp <= 0) continue;
        if (!this.petalTouchesMob(runtime, m)) continue;

        let hitSet = this.attackHitMobs.get(m);
        if (!hitSet) {
          hitSet = new Set<number>();
          this.attackHitMobs.set(m, hitSet);
        }
        if (hitSet.has(i)) continue;
        hitSet.add(i);

        this.damageMob(
          m,
          dmg,
          runtime.x,
          runtime.y,
          petalDamageType(p.kind),
          true,
          def.knockback ?? 30,
        );

        if (p.kind === 'venom' && m.hp > 0 && !MONSTERS[m.kind].training) {
          m.poisonT = 2;
          m.poisonDps = Math.max(1, dmg * 0.12);
        }

        // 保留旧版“本次出招造成伤害后按总伤害与吸血率结算一次”的数值关系。
        if (!this.attackHealDone && this.attackLifeSteal > 0) {
          f.hp = Math.min(f.maxHp, f.hp + this.totalAttackDamage() * this.attackLifeSteal);
          this.attackHealDone = true;
        }
        if (!this.attackFxDone) {
          this.spawnParticles(runtime.x, runtime.y, 4, 0xfff3c4);
          this.attackFxDone = true;
        }
      }
    }
  }

  private fireRanged(delta: number): void {
    const f = this.flower!;
    for (const p of this.equippedPetals()) {
      const def = PETALS[p.kind];
      if (def.category !== 'ranged') continue;
      const dmg = (def.damage ?? 5) * TIER_META[p.tier].petalMul;
      const range = def.rangePx ?? 420;
      const cd = def.cooldown ?? 1;
      this.rangedCd[p.kind] = (this.rangedCd[p.kind] ?? 0) - delta;
      if ((this.rangedCd[p.kind] ?? 0) > 0) continue;
      let target: Mob | null = null;
      let best = range;
      for (const m of this.mobs) {
        const d = Math.hypot(m.x - f.x, m.y - f.y);
        if (d < best) {
          best = d;
          target = m;
        }
      }
      if (p.kind === 'pollen') {
        this.rangedCd[p.kind] = cd;
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + this.orbit;
          this.spawnProj(f.x, f.y, Math.cos(a) * 500, Math.sin(a) * 500, dmg, true, false, 320 * MAP_SCALE, petalDamageType(p.kind));
        }
      } else if (target) {
        this.rangedCd[p.kind] = cd;
        const a = Math.atan2(target.y - f.y, target.x - f.x);
        this.spawnProj(f.x, f.y, Math.cos(a) * 720, Math.sin(a) * 720, dmg, true, true, range * MAP_SCALE, petalDamageType(p.kind));
      }
    }
  }

  // ---- 怪物 ----
  /** 怪物移动：先走直线，被墙挡住时按单轴滑动绕行，避免卡墙 */
  private moveMob(m: Mob, vx: number, vy: number): void {
    const r = m.size * 0.5;
    const nx = m.x + vx;
    const ny = m.y + vy;
    if (!this.collideCircle(nx, ny, r)) {
      m.x = nx;
      m.y = ny;
      return;
    }
    if (vx !== 0 && !this.collideCircle(m.x + vx, m.y, r)) {
      m.x += vx;
      return;
    }
    if (vy !== 0 && !this.collideCircle(m.x, m.y + vy, r)) {
      m.y += vy;
    }
  }

  private updateMobs(delta: number, deadPause: boolean): void {
    const f = this.flower!;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (deadPause) continue;
      m.flash = Math.max(0, m.flash - delta);
      if (m.atkCd > 0) m.atkCd -= delta;
      if (m.summonCd > 0) m.summonCd -= delta;

      const dx = f.x - m.x;
      const dy = f.y - m.y;
      const dist = Math.hypot(dx, dy);
      const def = MONSTERS[m.kind];
      if (def.training) {
        m.floatCd = Math.max(0, m.floatCd - delta);
        m.node.position.set(m.x, m.y);
        m.body.scale.set(1 + m.flash * 0.32);
        m.body.alpha = m.flash > 0 ? 0.72 : 1;
        m.hpBar.visible = false;
        continue;
      }
      const ux = dist > 0 ? dx / dist : 0;
      const uy = dist > 0 ? dy / dist : 0;
      const inSafe = Math.hypot(m.x - this.safeX, m.y - this.safeY) < this.safeR + m.size * 0.5;

      // 花瓣毒腺毒伤
      if (m.poisonT > 0) {
        m.poisonT -= delta;
        if (m.poisonCd > 0) m.poisonCd -= delta;
        if (m.poisonCd <= 0) {
          m.poisonCd = 0.5;
          m.hp -= m.poisonDps * 0.5;
          m.flash = 0.15;
          if (m.hp <= 0) {
            this.killMob(m);
            continue;
          }
        }
      }
      // 下水道毒水：非下水道怪物持续掉血
      if (this.mapId === 2 && this.poisonStrength(m.x, m.y) > 0 && !SEWER_KINDS.has(m.kind)) {
        m.envT -= delta;
        if (m.envT <= 0) {
          m.envT = 0.5;
          m.hp -= m.maxHp * 0.01;
          m.flash = 0.12;
          if (m.hp <= 0) {
            this.killMob(m);
            continue;
          }
        }
      }
      const spd = this.mobSpeed(m);
      const home = m.home;
      const distHome = home ? Math.hypot(m.x - home.x, m.y - home.y) : 0;
      // 领地约束：玩家不在领地范围内、或自己被引出太远 → 脱战回家
      const playerInZone = !home || Math.hypot(f.x - home.x, f.y - home.y) < home.leash * 1.25;
      if (home && m.state !== 'return' && (distHome > home.leash || !playerInZone)) {
        m.state = 'return';
      }

      if (m.state === 'return' && home) {
        // 回家：不攻击，径直走回区域中心，到家后恢复待机
        const hx = home.x - m.x;
        const hy = home.y - m.y;
        const hd = Math.hypot(hx, hy) || 1;
        if (hd < 100) {
          m.state = 'idle';
        } else {
          this.moveMob(m, (hx / hd) * spd * 1.15 * delta, (hy / hd) * spd * 1.15 * delta);
        }
      } else if (m.state === 'charge') {
        m.chargeT -= delta;
        const sp = (def.chargeSpeed ?? 400) * MOB_SPD;
        const nx = m.x + m.chargeDx * sp * delta;
        const ny = m.y + m.chargeDy * sp * delta;
        if (this.collideCircle(nx, ny, m.size * 0.5)) {
          m.state = 'idle';
          m.atkCd = def.attackCooldown ?? 1;
        } else {
          m.x = nx;
          m.y = ny;
          if (!inSafe && dist < m.size * 0.5 + PLAYER_RADIUS) {
            this.hitPlayer(def.baseDamage * this.mobDmgMul(m.tier));
            m.state = 'idle';
            m.atkCd = def.attackCooldown ?? 1;
          }
        }
        if (m.chargeT <= 0) {
          m.state = 'idle';
          m.atkCd = def.attackCooldown ?? 1;
        }
      } else if (def.behavior === 'nest') {
        if (m.antsLeft > 0 && m.summonCd <= 0) {
          m.summonCd = 1.4;
          m.antsLeft--;
          this.spawnMob('ant', m.tier, m.x + (Math.random() - 0.5) * 80, m.y + (Math.random() - 0.5) * 80, m.home);
        }
        if (m.antsLeft <= 0) {
          this.damageMob(m, m.hp, f.x, f.y);
        }
      } else if (def.behavior === 'ranged' || def.behavior === 'summoner') {
        const ideal = def.attackRange ?? 300;
        if (playerInZone && dist > ideal) {
          this.moveMob(m, ux * spd * delta, uy * spd * delta);
        } else if (dist < ideal * 0.6) {
          this.moveMob(m, -ux * spd * delta, -uy * spd * delta);
        }
        if (!inSafe && playerInZone && dist <= ideal && m.atkCd <= 0) {
          m.atkCd = def.attackCooldown ?? 2;
          this.spawnProj(m.x, m.y, ux * (def.projectileSpeed ?? 380) * MOB_SPD, uy * (def.projectileSpeed ?? 380) * MOB_SPD, def.baseDamage * this.mobDmgMul(m.tier), false, def.id === 'drone' || def.id === 'watertruck', (def.attackRange ?? 340) * MAP_SCALE);
        }
        if (def.behavior === 'summoner' && m.summonCd <= 0 && m.tier !== 'common') {
          m.summonCd = 20;
          for (let k = 0; k < 2; k++) {
            this.spawnMob(def.summonKind ?? 'drone', this.lowerTier(m.tier), m.x + (Math.random() - 0.5) * 160, m.y + (Math.random() - 0.5) * 160, m.home);
          }
        }
      } else if (def.behavior === 'charger') {
        if (playerInZone && dist > (def.attackRange ?? 40)) {
          this.moveMob(m, ux * spd * delta, uy * spd * delta);
        }
        if (!inSafe && playerInZone && dist <= (def.attackRange ?? 40) + 60 && m.atkCd <= 0) {
          m.state = 'charge';
          m.chargeT = 0.6;
          m.chargeDx = ux;
          m.chargeDy = uy;
          m.atkCd = def.attackCooldown ?? 2;
        }
      } else {
        if (playerInZone && dist > (def.attackRange ?? 30)) {
          this.moveMob(m, ux * spd * delta, uy * spd * delta);
        }
        if (!inSafe && playerInZone && dist <= (def.attackRange ?? 30) + PLAYER_RADIUS && m.atkCd <= 0) {
          m.atkCd = def.attackCooldown ?? 0.7;
          this.hitPlayer(def.baseDamage * this.mobDmgMul(m.tier));
        }
      }

      m.node.position.set(m.x, m.y);
      // 只有身体随朝向旋转；血条与名字标签保持水平（florr.io 式）
      m.body.rotation = Math.atan2(dy, dx) + Math.PI / 2;
      // 呼吸浮动：轻微上下起伏，让怪物更生动
      m.bobT += delta * (2.2 + spd * 0.004);
      m.body.y = Math.sin(m.bobT) * 2.5;
      const hidden = this.mapId === 3 && this.inGrass(m.x, m.y) && !this.inGrass(f.x, f.y);
      if (hidden && Math.random() < delta * 3) this.spawnParticles(m.x, m.y, 1, 0x6fbf5a);
      m.body.alpha = (m.flash > 0 ? 0.5 : 1) * (hidden ? 0.35 : 1);
      m.body.scale.set(1 + m.flash * 0.28);
      const hpRatio = clamp(m.hp / m.maxHp, 0, 1);
      m.hpBar.clear();
      m.hpBar.rect(-24, -m.size - 12, 48, 6).fill(0x222a32).stroke({ color: 0x0b1a24, width: 1, alpha: 0.8 });
      m.hpBar.rect(-23, -m.size - 11, 46 * hpRatio, 4).fill(hpRatio > 0.4 ? 0x5bd06a : 0xff4d4d);
    }
  }

  private mobSpeed(m: Mob): number {
    let sp = m.speed * MOB_SPD;
    if (this.mapId === 2 && this.poisonStrength(m.x, m.y) > 0 && SEWER_KINDS.has(m.kind)) sp *= 1.25;
    return sp;
  }

  private lowerTier(t: Tier): Tier {
    return TIERS[Math.max(0, tierIndex(t) - 1)];
  }

  private mobDmgMul(tier: Tier): number {
    return Math.pow(5, tierIndex(tier));
  }

  private mobHpMul(tier: Tier): number {
    return Math.pow(4, tierIndex(tier));
  }

  private hitPlayer(raw: number): void {
    const f = this.flower!;
    if (f.invuln > 0) return;
    const dmg = Math.max(1, raw / this.playerArmor());
    f.hp -= dmg;
    f.invuln = INVULN_SEC;
    this.spawnParticles(f.x, f.y, 5, 0xff5b5b);
    if (f.hp <= 0) {
      f.hp = 0;
      this.respawnTimer = 3;
      this.spawnParticles(f.x, f.y, 16, 0xff8b8b);
    }
    this.syncHud();
  }

  private respawn(): void {
    const f = this.flower!;
    f.x = this.safeX;
    f.y = this.safeY;
    f.hp = f.maxHp;
    f.invuln = 1.5;
    this.respawnTimer = 0;
    this.scene?.camera.lookAt(f.x, f.y, true);
    this.toast('已在安全点满血复活');
  }

  private damageMob(
    m: Mob,
    dmg: number,
    fromX: number,
    fromY: number,
    damageType: DamageType = 'physical',
    applyKnockback = true,
    knockbackForce = 30,
  ): void {
    const def = MONSTERS[m.kind];
    const mult = damageMultiplier(damageType, m.bodyType);
    const real = Math.max(1, dmg * mult);

    if (def.training) {
      m.hp = Math.max(0, m.hp - real);
      m.flash = 0.12;
      if (m.floatCd <= 0) {
        m.floatCd = 0.11;
        const tag = mult >= 1.15 ? ' 克制!' : mult <= 0.85 ? ' 抵抗' : '';
        const color = mult >= 1.15 ? 0xffe066 : mult <= 0.85 ? 0xb8c4d0 : 0xffffff;
        this.spawnFloater(m.x, m.y - m.size - 18, `${Math.round(real)}${tag}`, color);
        this.spawnParticles(m.x, m.y, 3, color);
      }
      return;
    }

    m.hp -= real;
    m.flash = 0.1;
    if (applyKnockback) {
      const d = Math.hypot(m.x - fromX, m.y - fromY) || 1;
      const nx = m.x + ((m.x - fromX) / d) * knockbackForce;
      const ny = m.y + ((m.y - fromY) / d) * knockbackForce;
      if (!this.collideCircle(nx, ny, m.size * 0.5)) {
        m.x = nx;
        m.y = ny;
      }
    }
    if (m.hp <= 0) this.killMob(m);
  }

  private killMob(m: Mob): void {
    if (MONSTERS[m.kind].training) {
      m.hp = m.maxHp;
      return;
    }
    const idx = this.mobs.indexOf(m);
    if (idx >= 0) this.mobs.splice(idx, 1);
    m.node.destroy();
    const f = this.flower!;
    const acct = currentAccount();
    const stars = TIER_META[m.tier].killStars;
    const xp = MONSTERS[m.kind].baseXp * Math.pow(5, tierIndex(m.tier));
    if (acct) {
      acct.stars += stars;
      acct.kills[m.kind] = (acct.kills[m.kind] ?? 0) + 1;
      saveCurrentAccount(acct);
      this.gainXp(xp);
    }
    this.dropLoot(m);
    this.spawnParticles(m.x, m.y, 10, hex(MONSTERS[m.kind].color));
    this.syncHud();
  }

  private gainXp(xp: number): void {
    const acct = currentAccount();
    const f = this.flower!;
    if (!acct) return;
    acct.xp += xp;
    while (acct.xp >= xpToNext(acct.level)) {
      acct.xp -= xpToNext(acct.level);
      acct.level += 1;
      acct.stars += acct.level;
      f.level = acct.level;
      f.maxHp = playerMaxHp(acct.level) * (1 + this.talentMul('hp'));
      f.hp = f.maxHp;
      this.toast(`升级！Lv.${acct.level}，获得 ${acct.level} 星星和 1 天赋点`);
      this.spawnParticles(f.x, f.y, 20, 0xffd23f);
    }
    f.xp = acct.xp;
    f.level = acct.level;
    saveCurrentAccount(acct);
  }

  private dropLoot(m: Mob): void {
    const def = MONSTERS[m.kind];
    const luck = 1 + this.talentMul('luck');
    let dropped = 0;
    for (const d of def.drops) {
      if (Math.random() < d.chance * luck) {
        this.spawnPickup(d.petal, m.tier, m.x, m.y);
        dropped++;
      }
    }
    if (dropped === 0) {
      this.noDropStreak++;
      if (this.noDropStreak >= 6) {
        this.noDropStreak = 0;
        const d = def.drops[Math.floor(Math.random() * def.drops.length)];
        this.spawnPickup(d.petal, m.tier, m.x, m.y);
      }
    } else {
      this.noDropStreak = 0;
    }
  }

  private spawnMob(
    kind: MonsterKind,
    tier: Tier,
    x: number,
    y: number,
    home: { x: number; y: number; leash: number } | null = null,
    bodyOverride?: BodyType,
  ): void {
    const def = MONSTERS[kind];
    const bodyType = monsterBodyType(kind, bodyOverride);
    const hp = Math.round(def.baseHp * this.mobHpMul(tier) * (def.training ? 1 : BODY_TYPE_HP_MULT[bodyType]));
    const size = def.size * 120 * Math.pow(1.15, tierIndex(tier));

    const node = new Container();
    const body = new Graphics();
    const hpBar = new Graphics();
    // florr.io 式两行标签：上行名字（白字）、下行品质（等级色）
    const label = new Container();
    const nameT = new Text({
      text: def.name,
      style: { fontSize: 14, fill: '#ffffff', stroke: { color: '#0b1a24', width: 3 } },
    });
    nameT.anchor.set(0.5, 1);
    const tierT = new Text({
      text: def.training ? BODY_TYPE_LABELS[bodyType] : TIER_META[tier].name,
      style: {
        fontSize: 11,
        fill: def.training ? '#ffe8a3' : TIER_META[tier].color,
        stroke: { color: '#0b1a24', width: 2.5 },
      },
    });
    tierT.anchor.set(0.5, 0);
    tierT.y = 2;
    label.addChild(nameT);
    label.addChild(tierT);
    label.y = -size - 26;
    node.addChild(body);
    node.addChild(hpBar);
    node.addChild(label);
    hpBar.visible = !def.training;
    this.drawMobBody(body, kind, size, tier);
    this.worldLayer.addChild(node);

    this.mobs.push({
      kind,
      tier,
      x,
      y,
      hp,
      maxHp: hp,
      speed: def.speed * (0.9 + Math.random() * 0.2),
      size,
      atkCd: 0.5 + Math.random(),
      state: 'idle',
      chargeT: 0,
      chargeDx: 0,
      chargeDy: 0,
      flash: 0,
      summonCd: 0,
      antsLeft: kind === 'antnest' ? 6 : 0,
      home,
      bobT: Math.random() * Math.PI * 2,
      node,
      body,
      hpBar,
      label,
      poisonT: 0,
      poisonDps: 0,
      poisonCd: 0,
      envT: 0,
      bodyType,
      floatCd: 0,
    });
  }

  spawnTrainingDummies(): void {
    if (!this.flower || !this.running) {
      this.toast('进入地图后才能放置训练场靶子');
      return;
    }
    const bodies: BodyType[] = ['organic', 'mechanical', 'armored', 'aquatic'];
    const f = this.flower;
    bodies.forEach((body, i) => {
      const x = f.x + (i - 1.5) * 175;
      const y = f.y - 210;
      this.spawnMob('trainingdummy', 'common', x, y, null, body);
      this.spawnParticles(x, y - 30, 8, 0xffe08a);
    });
    this.toast('训练场靶子已放置：试试不同花瓣伤害标签');
  }

  clearTrainingDummies(): void {
    let removed = 0;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      if (!MONSTERS[this.mobs[i].kind].training) continue;
      this.mobs[i].node.destroy();
      this.mobs.splice(i, 1);
      removed += 1;
    }
    if (removed > 0) this.toast('训练场靶子已清空');
  }

  private drawMobBody(g: Graphics, kind: MonsterKind, size: number, tier: Tier): void {
    drawMob(g, kind, tier, size * 0.5);
  }

  // ---- 弹体 ----
  private spawnProj(
    x: number,
    y: number,
    vx: number,
    vy: number,
    dmg: number,
    fromPlayer: boolean,
    slow: boolean,
    range: number,
    damageType: DamageType = 'physical',
  ): void {
    const g = new Graphics();
    g.circle(0, 0, fromPlayer ? 7 : 9).fill(fromPlayer ? 0x7fd6ff : 0xff5b5b);
    if (slow) g.circle(0, 0, 13).stroke({ color: 0xffd23f, width: 2, alpha: 0.5 });
    this.fxLayer.addChild(g);
    this.projs.push({
      x, y, vx, vy, dmg, damageType, fromPlayer, slow,
      life: range / (Math.hypot(vx, vy) || 1), node: g,
    });
  }

  private updateProjectiles(delta: number): void {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      p.life -= delta;
      p.x += p.vx * delta;
      p.y += p.vy * delta;
      p.node.position.set(p.x, p.y);
      let dead = p.life <= 0 || this.outOfWorld(p.x, p.y);
      if (!dead) {
        if (p.fromPlayer) {
          for (const m of this.mobs) {
            if (Math.hypot(m.x - p.x, m.y - p.y) < m.size * 0.5 + 8) {
              this.damageMob(m, p.dmg, p.x - p.vx, p.y - p.vy, p.damageType);
              dead = true;
              break;
            }
          }
        } else {
          const f = this.flower;
          if (f && Math.hypot(f.x - p.x, f.y - p.y) < PLAYER_RADIUS + 8) {
            this.hitPlayer(p.dmg);
            dead = true;
          }
        }
      }
      if (dead) {
        p.node.destroy();
        this.projs.splice(i, 1);
      }
    }
  }

  // ---- 掉落物 ----
  private spawnPickup(kind: PetalKind, tier: Tier, x: number, y: number): void {
    const tierC = hex(TIER_META[tier].color);
    const node = new Container();
    // 落地阴影
    const shadow = new Graphics();
    shadow.ellipse(0, 5, 23, 8).fill({ color: 0x0b1a24, alpha: 0.28 });
    node.addChild(shadow);
    // 稀有度柔光
    const glow = new Graphics();
    glow.roundRect(-26, -26, 52, 52, 14).fill({ color: tierC, alpha: 0.18 });
    node.addChild(glow);
    // 方块卡片：奶白卡身 + 粗圆角描边 + 稀有度色边
    const card = new Graphics();
    card.roundRect(-22, -22, 44, 44, 11).fill(0xfff8e8).stroke({ color: 0x5b3a1e, width: 3 });
    card.roundRect(-18.5, -18.5, 37, 37, 8).stroke({ color: tierC, width: 2.4, alpha: 0.95 });
    node.addChild(card);
    // 卡片上的花瓣图画
    const icon = new Graphics();
    drawPetal(icon, kind, tier, 4.2);
    icon.position.set(0, -7);
    node.addChild(icon);
    // 稀有度圆点
    const rarityDot = new Graphics();
    rarityDot.circle(16, -16, 4.2).fill(tierC).stroke({ color: 0x5b3a1e, width: 1.6 });
    node.addChild(rarityDot);
    // 名称
    const nameT = new Text({
      text: PETALS[kind].name,
      style: { fontSize: 9.5, fontWeight: '800', fill: '#4a2f1c', stroke: { color: '#fff8e8', width: 3 } },
    });
    nameT.anchor.set(0.5, 0.5);
    nameT.y = 15;
    node.addChild(nameT);
    node.scale.set(0.01);
    this.worldLayer.addChild(node);
    this.pickups.push({ kind, tier, x, y, age: 0, bobT: Math.random() * Math.PI * 2, node });
  }

  private updatePickups(delta: number): void {
    const f = this.flower!;
    const acct = currentAccount();
    let hovered: Pickup | null = null;
    if (!config.data.panel) {
      for (const p of this.pickups) {
        if (Math.hypot(this.mouseWX - p.x, this.mouseWY - p.y) < 58) {
          hovered = p;
          break;
        }
      }
    }
    this.hoveredPickup = hovered;
    if (hovered) this.showPickupTooltip(hovered);
    else this.hidePickupTooltip();

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += delta;
      p.bobT += delta * 5;
      // 弹出动画 + 上下浮动（卡片保持正立，不旋转）
      const pop = Math.min(1, Math.max(p.node.scale.x / (this.hoveredPickup === p ? 1.12 : 1), 0.01) + delta * 6);
      const hoverScale = this.hoveredPickup === p ? 1.12 : 1;
      p.node.scale.set(pop * hoverScale);
      p.node.position.set(p.x, p.y + Math.sin(p.bobT) * 2.5);
      const d = Math.hypot(f.x - p.x, f.y - p.y);
      if (d < 220 && d > 0.01) {
        const pull = 340 * delta;
        p.x += ((f.x - p.x) / d) * pull;
        p.y += ((f.y - p.y) / d) * pull;
      }
      if (d < 50) {
        if (acct) {
          acct.petals.push({ kind: p.kind, tier: p.tier });
          saveCurrentAccount(acct);
          this.spawnParticles(p.x, p.y, 12, hex(TIER_META[p.tier].color));
          this.toast(`获得 ${TIER_META[p.tier].name}·${PETALS[p.kind].name}，已放入背包`);
          window.dispatchEvent(new CustomEvent('johnflorr:petal-acquired', {
            detail: { kind: p.kind, tier: p.tier },
          }));
        }
        p.node.destroy();
        this.pickups.splice(i, 1);
        continue;
      }
      if (p.age > 30) {
        p.node.destroy();
        this.pickups.splice(i, 1);
      }
    }
  }

  private showPickupTooltip(p: Pickup): void {
    const tip = document.getElementById('jf-petal-tip');
    if (!tip) return;
    const def = PETALS[p.kind];
    const type = petalDamageType(p.kind);
    const source = petalSourceText(p.kind, 3);
    tip.innerHTML = `
      <div class="jf-tip-head">
        <span class="jf-tip-name">${TIER_META[p.tier].name}·${def.name}</span>
        <span class="jf-tip-rarity" style="background:${TIER_META[p.tier].color}"></span>
      </div>
      <div class="jf-tip-desc">${def.desc}</div>
      <div class="jf-tip-meta">标签：${DAMAGE_TYPE_LABELS[type]}${def.category === 'heal' ? '治疗' : ''} · 靠近自动吸附</div>
      <div class="jf-tip-source">当前游戏内来源/基础掉落率：${source}</div>
      <div class="jf-tip-note">未计入运气天赋、怪物等级、保底与活动加成；不是官方公布概率。</div>`;
    tip.hidden = false;
    tip.classList.remove('hidden');
    tip.style.setProperty('--rarity', TIER_META[p.tier].color);
    const w = 286;
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, this.clientX + 16))}px`;
    tip.style.top = `${Math.max(8, Math.min(window.innerHeight - 120, this.clientY + 16))}px`;
  }

  private hidePickupTooltip(): void {
    const tip = document.getElementById('jf-petal-tip');
    if (!tip) return;
    tip.classList.add('hidden');
    tip.hidden = true;
  }

  private spawnFloater(x: number, y: number, text: string, color: number): void {
    const node = new Text({
      text,
      style: { fontSize: 18, fontWeight: '900', fill: color, stroke: { color: '#3a2414', width: 4 } },
    });
    node.anchor.set(0.5, 0.5);
    node.position.set(x, y);
    this.fxLayer.addChild(node);
    this.floaters.push({ node, t: 0, life: 0.72, baseY: y });
  }

  private updateFloaters(delta: number): void {
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.t += delta;
      f.node.y = f.baseY - f.t * 46;
      f.node.alpha = Math.max(0, 1 - f.t / f.life);
      if (f.t >= f.life) {
        f.node.destroy();
        this.floaters.splice(i, 1);
      }
    }
  }

  // ---- 刷怪 ----
  private updateSpawns(delta: number): void {
    this.spawnTimer -= delta;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = 0.8;
    const normalMobCount = this.mobs.reduce((n, m) => n + (MONSTERS[m.kind].training ? 0 : 1), 0);
    if (normalMobCount >= 34) return;
    const zones = MAP_ZONES[this.mapId] ?? MAP_ZONES[1];
    const zone = zones[Math.floor(Math.random() * zones.length)];
    const pos = this.zoneSpawnPos(zone);
    if (!pos) return;
    // 领地 = 区域中心 + 活动半径（区域对角线一半再加余量），怪物基本不出本区域
    const home = zone.rect
      ? (() => {
          const [x0, y0, x1, y1] = worldRect(zone.rect);
          return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, leash: Math.max(x1 - x0, y1 - y0) / 2 + 420 };
        })()
      : null;
    this.spawnMob(this.pickMonster(zone), rollTier(zone), pos.x, pos.y, home);
  }

  private zoneSpawnPos(zone: ZoneDef): { x: number; y: number } | null {
    const f = this.flower!;
    for (let t = 0; t < 8; t++) {
      let x = 0;
      let y = 0;
      if (zone.rect) {
        const [x0, y0, x1, y1] = worldRect(zone.rect);
        x = x0 + Math.random() * (x1 - x0);
        y = y0 + Math.random() * (y1 - y0);
      } else if (zone.dir === 'down') {
        x = (CENTER - 900 + Math.random() * 1800) * MAP_WORLD_SCALE;
        y = (CENTER + 300 + Math.random() * 1500) * MAP_WORLD_SCALE;
      } else if (zone.dir === 'up') {
        x = (CENTER - 900 + Math.random() * 1800) * MAP_WORLD_SCALE;
        y = (CENTER - 1500 - Math.random() * 300) * MAP_WORLD_SCALE;
      } else if (zone.dir === 'left') {
        x = (CENTER - 1500 - Math.random() * 300) * MAP_WORLD_SCALE;
        y = (CENTER - 900 + Math.random() * 1800) * MAP_WORLD_SCALE;
      } else {
        x = (CENTER + 300 + Math.random() * 1500) * MAP_WORLD_SCALE;
        y = (CENTER - 900 + Math.random() * 1800) * MAP_WORLD_SCALE;
      }
      if (x < 60 || y < 60 || x > WORLD - 60 || y > WORLD - 60) continue;
      if (Math.hypot(x - f.x, y - f.y) < SPAWN_MARGIN) continue;
      if (Math.hypot(x - this.safeX, y - this.safeY) < this.safeR + 80) continue;
      if (this.collideCircle(x, y, 30)) continue;
      return { x, y };
    }
    return null;
  }

  private pickMonster(zone: ZoneDef): MonsterKind {
    if (zone.monsters && zone.monsters.length > 0) {
      return zone.monsters[Math.floor(Math.random() * zone.monsters.length)];
    }
    const pool: MonsterKind[] = ['rat', 'roach', 'cat', 'dog'];
    if (zone.dir === 'down') pool.push('rat', 'roach', 'rat');
    else if (zone.dir === 'left') pool.push('cat', 'dog', 'rat');
    else if (zone.dir === 'right') pool.push('drone', 'toycar', 'cat');
    else pool.push('drone', 'patrol', 'watertruck', 'toycar');
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // ---- 随机事件 ----
  private updateEvents(delta: number): void {
    this.eventTimer -= delta;
    if (this.eventTimer > 0) return;
    this.eventTimer = 90 + Math.random() * 60;
    const f = this.flower!;
    if (this.mapId === 2) {
      const r = Math.random();
      if (r < 0.3) {
        this.pollution = 0;
        this.toast('🚿 净化冲洗：清水闸门打开，污染层数清零');
      } else if (r < 0.55) {
        for (let i = 0; i < 6; i++) {
          this.spawnMob('sewerrat', Math.random() < 0.5 ? 'unusual' : 'rare', f.x + (Math.random() - 0.5) * 1400, f.y + (Math.random() - 0.5) * 900);
        }
        this.toast('🐀 鼠群迁徙！大量老鼠涌入管道');
      } else if (r < 0.8) {
        this.pollution = Math.min(10, this.pollution + 4);
        this.toast('☠ 毒水倒灌！污染范围扩大，污染层数上升');
      } else {
        this.flowBoost = 30;
        this.toast('⚠ 泵站过载！水流加速 30 秒');
      }
    } else if (this.mapId === 3) {
      const r = Math.random();
      if (r < 0.35) {
        f.hp = f.maxHp;
        this.syncHud();
        this.toast('☀ 阳光照射：生命完全恢复');
      } else if (r < 0.65) {
        for (let i = 0; i < 6; i++) {
          this.spawnMob(Math.random() < 0.5 ? 'bee' : 'aphid', Math.random() < 0.4 ? 'unusual' : 'rare', f.x + (Math.random() - 0.5) * 800, f.y + (Math.random() - 0.5) * 800);
        }
        this.toast('🌼 花粉风暴！虫群被惊动');
      } else {
        for (let i = 0; i < 4; i++) {
          this.spawnMob(Math.random() < 0.5 ? 'worm' : 'mantis', 'rare', f.x + (Math.random() - 0.5) * 800, f.y + (Math.random() - 0.5) * 800);
        }
        this.toast('🌿 植物疯长！藤蔓怪苏醒');
      }
    } else {
      const r = Math.random();
      if (r < 0.4) {
        this.blackoutT = 35;
        this.toast('⚠ 停电！路灯熄灭，无人机数量增加');
      } else if (r < 0.8) {
        const a = Math.random() * Math.PI * 2;
        const airdropRadius = WORLD * 0.42;
        const x = clamp(WORLD_CENTER + Math.cos(a) * airdropRadius, 240, WORLD - 240);
        const y = clamp(WORLD_CENTER + Math.sin(a) * airdropRadius, 240, WORLD - 240);
        this.spawnPickup('battery', 'rare', x, y);
        this.spawnPickup('meat', 'rare', x + 40, y);
        this.toast('📦 空投补给已空降在地图边缘');
      } else {
        this.toast('🚧 施工封锁：部分道路临时封闭');
      }
    }
  }

  // ---- 粒子 ----
  private spawnParticles(x: number, y: number, n: number, color: number): void {
    for (let i = 0; i < n; i++) {
      const g = new Graphics();
      g.circle(0, 0, 3 + Math.random() * 3).fill({ color, alpha: 0.9 });
      g.position.set(x, y);
      this.fxLayer.addChild(g);
      this.particles.push({ node: g, vx: (Math.random() - 0.5) * 220, vy: (Math.random() - 0.5) * 220, t: 0, life: 0.4 + Math.random() * 0.4 });
    }
  }

  private updateParticles(delta: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += delta;
      p.node.x += p.vx * delta;
      p.node.y += p.vy * delta;
      p.node.alpha = Math.max(0, 1 - p.t / p.life);
      if (p.t >= p.life) {
        p.node.destroy();
        this.particles.splice(i, 1);
      }
    }
  }

  // ---- 在线玩家 ----
  private updateRemotes(delta: number): void {
    this.remoteTimer -= delta;
    if (this.remoteTimer > 0) return;
    this.remoteTimer = 1.5;
    void apiOnline()
      .then((players) => this.reconcileRemotes(players))
      .catch(() => {});
  }

  private reconcileRemotes(players: OnlinePlayer[]): void {
    const me = currentAccount()?.user;
    // 只显示同地图玩家
    const others = players.filter((p) => p.user !== me && p.map === this.mapId);
    const byUser = new Map<string, OnlinePlayer>();
    for (const p of others) byUser.set(p.user, p);

    // 更新/新增
    for (const p of others) {
      let r = this.remotes.find((x) => x.user === p.user);
      if (!r) {
        const node = new Container();
        const g = new Graphics();
        g.circle(0, 0, 22).fill(0x7fd6ff).stroke({ color: 0xffffff, width: 2 });
        g.circle(0, 0, 10).fill(0xffd23f);
        const label = new Text({ text: p.user, style: { fontSize: 16, fill: '#ffffff', stroke: { color: '#0b1a24', width: 3 } } });
        label.anchor.set(0.5, 1);
        label.y = -32;
        node.addChild(g);
        node.addChild(label);
        this.worldLayer.addChild(node);
        r = { user: p.user, x: p.x, y: p.y, level: p.level, guild: p.guild, node, label };
        this.remotes.push(r);
      }
      r.x = p.x;
      r.y = p.y;
      r.level = p.level;
      r.guild = p.guild;
      r.node.position.set(p.x, p.y);
      r.label.text = `${p.user} Lv.${p.level}${p.guild ? ' [' + p.guild + ']' : ''}`;
    }

    // 删除离线
    for (let i = this.remotes.length - 1; i >= 0; i--) {
      if (!byUser.has(this.remotes[i].user)) {
        this.remotes[i].node.destroy();
        this.remotes.splice(i, 1);
      }
    }
  }

  // ---- 相机与小地图 ----
  private updateCamera(): void {
    const cam = this.scene?.camera;
    if (!cam) return;
    this.uiLayer.position.set(cam.position.x, cam.position.y);
  }

  private drawMinimap(): void {
    const m = this.minimap;
    m.clear();
    const s = 180;
    const ox = 1920 - s - 20;
    const oy = 20;
    m.rect(ox, oy, s, s).fill({ color: 0x0b1a24, alpha: 0.75 }).stroke({ color: 0x3fa8d8, width: 2 });
    const scale = s / WORLD;
    // 细分区域难度底色（绿/黄/橙/红）
    for (const zone of MAP_ZONES[this.mapId] ?? []) {
      if (!zone.rect) continue;
      const [x0, y0, x1, y1] = worldRect(zone.rect);
      m.rect(ox + x0 * scale, oy + y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale)
        .fill({ color: hex(ZONE_DIFF_COLOR[zoneDifficulty(zone)]), alpha: 0.22 });
    }
    // 下水道毒水区
    if (this.mapId === 2) {
      m.rect(ox + (CENTER + 420) * MAP_WORLD_SCALE * scale, oy, (WORLD - (CENTER + 420) * MAP_WORLD_SCALE) * scale, s).fill({ color: 0xff3040, alpha: 0.28 });
      m.rect(ox, oy, s, (CENTER - 420) * MAP_WORLD_SCALE * scale).fill({ color: 0xff3040, alpha: 0.38 });
    }
    m.circle(ox + this.safeX * scale, oy + this.safeY * scale, 4).fill(0x3fa8d8);
    for (const p of this.portals()) {
      m.circle(ox + p.x * scale, oy + p.y * scale, 4).fill(p.color);
    }
    // 按需求不在小地图上显示怪物红点，只保留玩家、安全区和传送门等导航标记。
    const f = this.flower!;
    m.circle(ox + f.x * scale, oy + f.y * scale, 5).fill(0xffffff).stroke({ color: 0x7fd6ff, width: 2 });
  }

  // ---- 碰撞 ----
  private collideCircle(x: number, y: number, r: number): boolean {
    if (x - r < 0 || y - r < 0 || x + r > WORLD || y + r > WORLD) return true;
    for (const c of this.colliders) {
      // 圆角矩形：先把圆心夹到内缩的矩形区域；若圆心落在圆角外侧，
      // 再比较到圆角圆心的距离。这样碰撞边角与画面圆角一致，不会在视觉圆角外留隐形直角。
      const rad = c.rad ?? 0;
      if (rad > 0) {
        const qx = clamp(x, c.x + rad, c.x + c.w - rad);
        const qy = clamp(y, c.y + rad, c.y + c.h - rad);
        const dx = x - qx;
        const dy = y - qy;
        if (dx * dx + dy * dy < r * r) return true;
        continue;
      }
      const cx = clamp(x, c.x, c.x + c.w);
      const cy = clamp(y, c.y, c.y + c.h);
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  private outOfWorld(x: number, y: number): boolean {
    return x < 0 || y < 0 || x > WORLD || y > WORLD;
  }

  // ---- HUD 与提示 ----
  private syncHud(): void {
    const f = this.flower;
    if (!f) return;
    config.data.hp = Math.max(0, Math.round(f.hp));
    config.data.maxHp = Math.round(f.maxHp);
    config.data.level = f.level;
    config.data.xp = Math.round(f.xp);
    config.data.xpNext = xpToNext(f.level);
    config.data.stars = currentAccount()?.stars ?? 0;
    config.data.mapId = this.mapId;
  }

  private syncPlayerMaxHp(): void {
    const f = this.flower;
    const acct = currentAccount();
    if (!f || !acct) return;
    const next = playerMaxHp(acct.level) * (1 + this.talentMul('hp'));
    if (next > f.maxHp) f.hp = Math.min(next, f.hp + (next - f.maxHp));
    f.maxHp = next;
    this.syncHud();
  }

  private toast(text: string): void {
    config.data.toast = text;
    config.data.toastSeq += 1;
  }

  /** 只读运行快照（供试玩验收与排查使用） */
  snapshot(): {
    phase: string;
    map: number;
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    level: number;
    stars: number;
    pollution: number;
    mobCount: number;
    trainingCount: number;
    onlineCount: number;
    mobPositions: { x: number; y: number }[];
  } {
    const f = this.flower;
    return {
      phase: config.data.phase as string,
      map: this.mapId,
      x: f ? Math.round(f.x) : -1,
      y: f ? Math.round(f.y) : -1,
      hp: f ? Math.round(f.hp) : 0,
      maxHp: f ? Math.round(f.maxHp) : 0,
      level: f ? f.level : 0,
      stars: currentAccount() ? Math.round(currentAccount()!.stars) : 0,
      pollution: Math.round(this.pollution * 10) / 10,
      mobCount: this.mobs.length,
      trainingCount: this.mobs.filter((m) => MONSTERS[m.kind].training).length,
      onlineCount: this.remotes.length,
      mobPositions: this.mobs.slice(0, 12).map((m) => ({ x: Math.round(m.x), y: Math.round(m.y) })),
    };
  }

  // ---- 输入 ----
  onStagePointerMove(e: FederatedPointerEvent): void {
    const scene = this.scene;
    if (!scene) return;
    const p = scene.toLocal(e.global);
    this.mouseWX = p.x;
    this.mouseWY = p.y;
    if (this.joyId != null) {
      this.joyDX = e.global.x - this.joyOX;
      this.joyDY = e.global.y - this.joyOY;
      const len = Math.hypot(this.joyDX, this.joyDY);
      if (len > 90) {
        this.joyDX = (this.joyDX / len) * 90;
        this.joyDY = (this.joyDY / len) * 90;
      }
      if (len < 12) {
        this.joyDX = 0;
        this.joyDY = 0;
      }
    }
  }

  onStagePointerDown(e: FederatedPointerEvent): void {
    if (e.button === 2) {
      this.defendHeld = true;
      return;
    }
    if (e.button === 0) {
      if (e.pointerType === 'touch') {
        const w = this.stage?.stageWidth ?? 1920;
        if (e.global.x < w * 0.62) {
          this.joyId = e.pointerId;
          this.joyOX = e.global.x;
          this.joyOY = e.global.y;
          this.joyDX = 0;
          this.joyDY = 0;
        }
      } else {
        this.attackHeld = true;
      }
    }
  }

  onStagePointerUp(e: FederatedPointerEvent): void {
    if (e.button === 2) this.defendHeld = false;
    if (e.button === 0) {
      this.attackHeld = false;
      if (this.joyId === e.pointerId) {
        this.joyId = null;
        this.joyDX = 0;
        this.joyDY = 0;
      }
    }
  }

  onKeyDown(e: KeyboardEvent): void {
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'KeyR') {
      config.data.panel = config.data.panel === 'backpack' ? '' : 'backpack';
    } else if (e.code === 'KeyE') {
      this.tryInteract();
    }
  }

  onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  onBroadcast(type: string, params?: unknown): void {
    if (type === 'input-attack') {
      this.attackHeld = !!(params as { down?: boolean } | undefined)?.down;
    } else if (type === 'input-defend') {
      this.defendHeld = !!(params as { down?: boolean } | undefined)?.down;
    } else if (type === 'input-switch') {
      config.data.panel = config.data.panel === 'backpack' ? '' : 'backpack';
    } else if (type === 'settings-changed') {
      const p = params as { useWasd?: boolean } | undefined;
      const acct = currentAccount();
      if (acct && p && typeof p.useWasd === 'boolean' && acct.useWasd !== p.useWasd) {
        acct.useWasd = p.useWasd;
        saveCurrentAccount(acct);
      }
      if (this.running) {
        this.rebuildPlayerVisuals();
        this.syncHud();
      }
    } else if (type === 'loadout-changed' || type === 'account-refresh') {
      if (this.running) {
        this.rebuildPlayerVisuals();
        this.syncPlayerMaxHp();
        this.syncHud();
        if (type === 'loadout-changed' && this.flower) {
          this.spawnParticles(this.flower.x, this.flower.y, 10, 0xffe066);
        }
      }
    } else if (type === 'training-spawn') {
      this.spawnTrainingDummies();
    } else if (type === 'training-clear') {
      this.clearTrainingDummies();
    }
  }

  onDestroy(): void {
    window.removeEventListener('pointermove', this.handleWindowPointerMove);
    this.hidePickupTooltip();
    this.teardownWorld();
  }
}
