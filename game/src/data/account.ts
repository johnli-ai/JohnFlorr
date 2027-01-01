// 客户端联网数据层：账号/存档/在线/公会/反馈/兑换码/管理员 全部走本机 Node 服务端。
// 战斗模拟在客户端进行，服务端只权威保存账号与社交数据（详见 server/server.js）。

import { PETAL_SLOTS, TALENTS } from './balance';
import type { PetalKind, Tier } from './balance';

export interface PetalInstance {
  kind: PetalKind;
  tier: Tier;
  /** 同一花瓣种类/稀有度可能有多个实例；方案切换时用它尽量精确匹配。 */
  uid?: string;
}

export interface BuildScheme {
  id: string;
  name: string;
  loadout: (PetalInstance | null)[];
  talents: Record<string, number>;
  createdAt: number;
}

export interface FeedbackItem {
  id: string;
  user: string;
  text: string;
  time: number;
  reply?: string;
}

export interface Account {
  user: string;
  isAdmin: boolean;
  stars: number;
  level: number;
  xp: number;
  petals: PetalInstance[];
  loadout: (PetalInstance | null)[];
  talents: Record<string, number>;
  buildSchemes: BuildScheme[];
  redeemed: string[];
  kills: Record<string, number>;
  guild: string | null;
  banned: boolean;
  kickUntil: number;
  invertAttack: boolean;
  invertDefense: boolean;
  useWasd: boolean;
  lastX: number;
  lastY: number;
  lastMap: number;
  lastZoneId: string;
}

export interface OnlinePlayer {
  user: string;
  x: number;
  y: number;
  map: number;
  zone: string;
  level: number;
  guild: string | null;
}

export interface GuildMember {
  user: string;
  level: number;
}

export interface GuildInfo {
  name: string;
  owner: string;
  memberCount: number;
  avgLevel: number;
  members: GuildMember[];
  pending: GuildMember[];
}

export interface RedeemCode {
  code: string;
  desc: string;
  mode: 'tier' | 'range' | 'all-omega';
  tier: Tier;
  from: Tier;
  to: Tier;
  count: number;
}

export interface AdminUser {
  user: string;
  isAdmin: boolean;
  level: number;
  guild: string | null;
  banned: boolean;
  kickUntil: number;
  online: boolean;
}

// 生产构建默认和网页同源；本地开发由 Vite 把 /api 代理到 Node 服务。
// 若前端和接口部署在不同域名，可在构建时设置 VITE_API_BASE=https://你的接口域名。
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/+$/, '');
const TOKEN_KEY = 'johnflorr.token.v1';
const LOCAL_ACCOUNT_KEY = 'johnflorr.local-account.v1';
const LOCAL_SESSION_KEY = 'johnflorr.local-session.v1';

let cachedAccount: Account | null = null;
let token: string | null = null;
let dirty = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let localSaveTimer: ReturnType<typeof setTimeout> | null = null;
let localMode = false;

try {
  token = localStorage.getItem(TOKEN_KEY);
} catch {
  token = null;
}

function defaultLocalAccount(): Account {
  return {
    user: '游客',
    isAdmin: false,
    stars: 0,
    level: 1,
    xp: 0,
    petals: [],
    loadout: [null, null, null, null, null],
    talents: {},
    buildSchemes: [],
    redeemed: [],
    kills: {},
    guild: null,
    banned: false,
    kickUntil: 0,
    invertAttack: false,
    invertDefense: false,
    useWasd: false,
    lastX: 0,
    lastY: 0,
    lastMap: 1,
    lastZoneId: 'down',
  };
}

function readLocalAccount(): Account | null {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNT_KEY);
    return raw ? normalizeAccount(JSON.parse(raw) as Account) : null;
  } catch {
    return null;
  }
}

function writeLocalAccount(account: Account): void {
  try {
    localStorage.setItem(LOCAL_ACCOUNT_KEY, JSON.stringify(account));
  } catch (error) {
    console.warn('本地存档写入失败', error);
  }
}

function flushLocalAccount(): void {
  if (!localMode || !cachedAccount) return;
  writeLocalAccount(cachedAccount);
}

function scheduleLocalSave(): void {
  if (localSaveTimer) clearTimeout(localSaveTimer);
  localSaveTimer = setTimeout(() => {
    localSaveTimer = null;
    flushLocalAccount();
  }, 300);
}

window.addEventListener('pagehide', () => flushLocalAccount());

/** 进入纯前端游客模式；进度只保存在当前浏览器。 */
export function enterGuestMode(): Account {
  const account = normalizeAccount(readLocalAccount() ?? defaultLocalAccount());
  if (!account) throw new Error('本地存档初始化失败');
  localMode = true;
  token = 'local';
  cachedAccount = account;
  try {
    localStorage.setItem(LOCAL_SESSION_KEY, '1');
  } catch {
    /* ignore */
  }
  writeLocalAccount(account);
  return account;
}

export function isGuestMode(): boolean {
  return localMode;
}

let guestLoginPending = false;
const originalFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
  if (guestLoginPending && url.includes('/api/login')) {
    guestLoginPending = false;
    const account = enterGuestMode();
    return new Response(JSON.stringify({
      ok: true,
      data: { token: 'local', account },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return originalFetch(input, init);
}) as typeof fetch;

function injectGuestEntry(): boolean {
  const card = document.querySelector('.login-card');
  if (!card || card.querySelector('[data-guest-entry]')) return false;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn gold';
  button.setAttribute('data-guest-entry', '1');
  button.textContent = '游客直接玩（存档存在本机）';
  button.addEventListener('click', () => {
    const user = document.querySelector<HTMLInputElement>('#jf-user');
    const pass = document.querySelector<HTMLInputElement>('#jf-pass');
    if (user) user.value = '游客';
    if (pass) pass.value = 'guest-local';
    guestLoginPending = true;
    document.querySelector<HTMLButtonElement>('[data-auth="login"]')?.click();
  });

  const hint = card.querySelector('.login-hint');
  if (hint) hint.textContent = '游客模式无需服务器；账号、花瓣和地图进度保存在当前浏览器。';
  card.appendChild(button);
  return true;
}

const guestEntryTimer = window.setInterval(() => {
  if (injectGuestEntry()) window.clearInterval(guestEntryTimer);
}, 200);

async function request<T>(path: string, opts?: { method?: string; body?: unknown }): Promise<T> {
  if (localMode) {
    throw new ApiError('游客模式只保存本机进度；在线公会、反馈、兑换码等功能需要联网版。');
  }
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method: opts?.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    const target = API_BASE || '当前网站';
    throw new ApiError(`无法连接游戏服务（${target}），请确认服务已启动或接口地址配置正确。`);
  }
  let json: { ok: boolean; data?: T; error?: string };
  try {
    json = (await res.json()) as { ok: boolean; data?: T; error?: string };
  } catch {
    throw new ApiError('服务端返回异常');
  }
  if (!json.ok) throw new ApiError(json.error || '请求失败');
  return json.data as T;
}

export class ApiError extends Error {}

export function getToken(): string | null {
  return token;
}

export function currentAccount(): Account | null {
  return cachedAccount;
}

let petalUidSeq = 0;
export function makePetalUid(): string {
  petalUidSeq += 1;
  return `p_${Date.now().toString(36)}_${petalUidSeq.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizePetal(p: unknown): PetalInstance | null {
  if (!p || typeof p !== 'object') return null;
  const raw = p as Partial<PetalInstance>;
  if (typeof raw.kind !== 'string' || typeof raw.tier !== 'string') return null;
  return { kind: raw.kind as PetalKind, tier: raw.tier as Tier, uid: raw.uid || makePetalUid() };
}

function normalizeScheme(s: unknown): BuildScheme | null {
  if (!s || typeof s !== 'object') return null;
  const raw = s as Partial<BuildScheme>;
  if (typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  const loadout = Array.isArray(raw.loadout)
    ? raw.loadout.slice(0, PETAL_SLOTS).map(normalizePetal)
    : [];
  while (loadout.length < PETAL_SLOTS) loadout.push(null);
  const talents: Record<string, number> = {};
  if (raw.talents && typeof raw.talents === 'object') {
    for (const [id, value] of Object.entries(raw.talents)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) talents[id] = value;
    }
  }
  return {
    id: raw.id,
    name: raw.name.slice(0, 16) || '未命名方案',
    loadout,
    talents,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
  };
}

/** 兼容旧服务端存档：补方案字段、槽位长度和花瓣唯一 ID。 */
export function normalizeAccount(account: Account | null): Account | null {
  if (!account) return null;
  if (!Array.isArray(account.petals)) account.petals = [];
  if (!Array.isArray(account.loadout)) account.loadout = [];
  account.petals = account.petals.map(normalizePetal).filter((p): p is PetalInstance => p !== null);
  account.loadout = account.loadout
    .slice(0, PETAL_SLOTS)
    .map(normalizePetal);
  while (account.loadout.length < PETAL_SLOTS) account.loadout.push(null);
  if (!account.talents || typeof account.talents !== 'object') account.talents = {};
  if (!Array.isArray(account.buildSchemes)) account.buildSchemes = [];
  account.buildSchemes = account.buildSchemes
    .map(normalizeScheme)
    .filter((s): s is BuildScheme => s !== null)
    .slice(0, 12);
  return account;
}

/** 新账号首次进入时发放初始花瓣与 5 槽装备（牙×2、轮胎、肉、腿） */
export function ensureStarterPetals(account: Account): boolean {
  if (account.petals.length > 0) return false;
  const starter: PetalInstance[] = [
    { kind: 'tooth', tier: 'common' },
    { kind: 'tooth', tier: 'common' },
    { kind: 'tire', tier: 'common' },
    { kind: 'meat', tier: 'common' },
    { kind: 'leg', tier: 'common' },
  ];
  account.petals = starter.map((p) => ({ ...p }));
  account.loadout = starter.map((p) => ({ ...p })).slice(0, 5);
  return true;
}

export function isLoggedIn(): boolean {
  return cachedAccount != null;
}

function setSession(newToken: string | null, account: Account | null): void {
  token = newToken;
  cachedAccount = normalizeAccount(account);
  try {
    if (newToken) localStorage.setItem(TOKEN_KEY, newToken);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

/** 保存到本地缓存并延迟同步到服务端（GameDirector 高频调用安全） */
export function saveCurrentAccount(account: Account): void {
  cachedAccount = normalizeAccount(account);
  dirty = true;
  if (localMode) {
    scheduleLocalSave();
    return;
  }
  if (!pushTimer) {
    pushTimer = setTimeout(() => {
      pushTimer = null;
      void pushAccountNow();
    }, 600);
  }
}

export async function pushAccountNow(): Promise<void> {
  if (localMode) {
    flushLocalAccount();
    dirty = false;
    return;
  }
  if (!cachedAccount || !token) return;
  const acc = normalizeAccount(cachedAccount);
  if (!acc) return;
  await request('/api/save', {
    method: 'POST',
    body: {
      stars: acc.stars,
      level: acc.level,
      xp: acc.xp,
      petals: acc.petals,
      loadout: acc.loadout,
      talents: acc.talents,
      buildSchemes: acc.buildSchemes,
      kills: acc.kills,
      invertAttack: acc.invertAttack,
      invertDefense: acc.invertDefense,
      useWasd: acc.useWasd,
      lastX: acc.lastX,
      lastY: acc.lastY,
      lastMap: acc.lastMap,
      lastZoneId: acc.lastZoneId,
    },
  }).catch(() => {
    dirty = true;
  });
  dirty = false;
}

export function saveBuildScheme(
  account: Account,
  name: string,
  id?: string,
): BuildScheme {
  const acc = normalizeAccount(account);
  if (!acc) throw new Error('账号未登录');
  const schemeName = name.trim().slice(0, 16) || `方案 ${acc.buildSchemes.length + 1}`;
  const snapshot: BuildScheme = {
    id: id || `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: schemeName,
    loadout: acc.loadout.slice(0, PETAL_SLOTS).map((p) => (p ? { ...p } : null)),
    talents: { ...acc.talents },
    createdAt: Date.now(),
  };
  const idx = id ? acc.buildSchemes.findIndex((s) => s.id === id) : -1;
  if (idx >= 0) acc.buildSchemes[idx] = snapshot;
  else acc.buildSchemes.unshift(snapshot);
  acc.buildSchemes = acc.buildSchemes.slice(0, 12);
  return snapshot;
}

export function deleteBuildScheme(account: Account, id: string): void {
  const acc = normalizeAccount(account);
  if (!acc) return;
  acc.buildSchemes = acc.buildSchemes.filter((s) => s.id !== id);
}

export type ApplyBuildResult =
  | { ok: true; scheme: BuildScheme }
  | { ok: false; error: string };

export function applyBuildScheme(account: Account, id: string): ApplyBuildResult {
  const acc = normalizeAccount(account);
  if (!acc) return { ok: false, error: '账号未登录' };
  const scheme = acc.buildSchemes.find((s) => s.id === id);
  if (!scheme) return { ok: false, error: '方案不存在或已被删除' };

  const totalPoints = Math.max(0, acc.level - 1);
  const schemeSpent = TALENTS.reduce((sum, t) => sum + (scheme.talents[t.id] ?? 0), 0);
  if (schemeSpent > totalPoints) {
    return { ok: false, error: `天赋点不足：该方案需要 ${schemeSpent} 点，当前等级共 ${totalPoints} 点` };
  }
  for (const def of TALENTS) {
    if ((scheme.talents[def.id] ?? 0) > def.max) {
      return { ok: false, error: `${def.name}天赋超过上限` };
    }
  }

  // 先把当前已装备花瓣放回待匹配池，再按唯一 ID（旧存档退化为种类+稀有度）取回方案花瓣。
  const pool: PetalInstance[] = [
    ...acc.petals,
    ...acc.loadout.filter((p): p is PetalInstance => p !== null),
  ];
  const nextLoadout: (PetalInstance | null)[] = [];
  let missing = 0;
  for (const wanted of scheme.loadout) {
    if (!wanted) {
      nextLoadout.push(null);
      continue;
    }
    const idx = pool.findIndex((p) => {
      if (wanted.uid && p.uid) return p.uid === wanted.uid;
      return p.kind === wanted.kind && p.tier === wanted.tier;
    });
    if (idx < 0) {
      missing += 1;
      nextLoadout.push(null);
    } else {
      nextLoadout.push(pool.splice(idx, 1)[0]);
    }
  }
  if (missing > 0) {
    return { ok: false, error: `有 ${missing} 个方案花瓣当前不在背包里，未切换，避免重复生成` };
  }

  while (nextLoadout.length < PETAL_SLOTS) nextLoadout.push(null);
  acc.petals = pool;
  acc.loadout = nextLoadout.slice(0, PETAL_SLOTS);
  acc.talents = { ...scheme.talents };
  return { ok: true, scheme };
}

export async function apiRegister(user: string, pass: string): Promise<void> {
  await request('/api/register', { method: 'POST', body: { user, pass } });
}

export async function apiLogin(user: string, pass: string): Promise<Account> {
  const data = await request<{ token: string; account: Account }>('/api/login', {
    method: 'POST',
    body: { user, pass },
  });
  setSession(data.token, data.account);
  return data.account;
}

export async function apiLogout(): Promise<void> {
  if (localMode) {
    flushLocalAccount();
    localMode = false;
    token = null;
    cachedAccount = null;
    try {
      localStorage.removeItem(LOCAL_SESSION_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  setSession(null, null);
}

export async function apiChangePassword(oldPass: string, newPass: string): Promise<void> {
  await request('/api/change-pass', { method: 'POST', body: { oldPass, newPass } });
}

export async function apiMe(): Promise<Account> {
  if (localMode && cachedAccount) return cachedAccount;
  const data = await request<{ account: Account }>('/api/me');
  cachedAccount = data.account;
  return data.account;
}

export async function tryRestoreSession(): Promise<boolean> {
  if (token && token !== 'local') {
    try {
      await apiMe();
      return true;
    } catch {
      setSession(null, null);
    }
  }

  try {
    if (localStorage.getItem(LOCAL_SESSION_KEY) === '1') {
      const local = readLocalAccount();
      if (local) {
        enterGuestMode();
        return true;
      }
    }
  } catch {
    /* ignore */
  }
  return false;
}

let hbTimer: ReturnType<typeof setTimeout> | null = null;
export function heartbeat(x: number, y: number, map: number, zone: string): void {
  if (!token || localMode) return;
  if (hbTimer) return;
  hbTimer = setTimeout(() => {
    hbTimer = null;
    void request('/api/heartbeat', { method: 'POST', body: { x: Math.round(x), y: Math.round(y), map, zone } }).catch(() => {});
  }, 500);
}

export async function apiOnline(): Promise<OnlinePlayer[]> {
  const data = await request<{ players: OnlinePlayer[] }>('/api/online');
  return data.players;
}

export async function apiGuilds(): Promise<GuildInfo[]> {
  const data = await request<{ guilds: GuildInfo[] }>('/api/guilds');
  return data.guilds;
}

export async function apiGuildCreate(name: string): Promise<void> {
  await request('/api/guild-create', { method: 'POST', body: { name } });
}

export async function apiGuildJoin(name: string): Promise<void> {
  await request('/api/guild-join', { method: 'POST', body: { name } });
}

export async function apiGuildApprove(name: string, target: string): Promise<void> {
  await request('/api/guild-approve', { method: 'POST', body: { name, target } });
}

export async function apiGuildLeave(): Promise<void> {
  await request('/api/guild-leave', { method: 'POST', body: {} });
}

export async function apiSubmitFeedback(text: string): Promise<void> {
  await request('/api/feedback', { method: 'POST', body: { text } });
}

export async function apiFeedback(): Promise<FeedbackItem[]> {
  const data = await request<{ feedback: FeedbackItem[] }>('/api/feedback');
  return data.feedback;
}

export async function apiFeedbackReply(id: string, reply: string): Promise<void> {
  await request('/api/feedback-reply', { method: 'POST', body: { id, reply } });
}

export async function apiRedeem(code: string): Promise<RedeemCode> {
  const data = await request<{ reward: RedeemCode }>('/api/redeem', { method: 'POST', body: { code } });
  return data.reward;
}

export async function apiRedeemCodes(): Promise<RedeemCode[]> {
  const data = await request<{ codes: RedeemCode[] }>('/api/redeem');
  return data.codes;
}

export async function apiRedeemAdmin(action: 'create' | 'update' | 'delete', code?: RedeemCode, oldCode?: string): Promise<RedeemCode[]> {
  const data = await request<{ codes: RedeemCode[] }>('/api/redeem-admin', {
    method: 'POST',
    body: action === 'delete' ? { action, code: oldCode } : { action, ...code },
  });
  return data.codes;
}

export async function apiUsers(): Promise<AdminUser[]> {
  const data = await request<{ users: AdminUser[] }>('/api/users');
  return data.users;
}

export async function apiKick(user: string): Promise<void> {
  await request('/api/kick', { method: 'POST', body: { user } });
}

export async function apiBan(user: string): Promise<void> {
  await request('/api/ban', { method: 'POST', body: { user } });
}

export async function apiUnban(user: string): Promise<void> {
  await request('/api/unban', { method: 'POST', body: { user } });
}
