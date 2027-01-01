#!/usr/bin/env node
/**
 * JohnFlorr 本机服务端（纯 Node 内置模块，零外部依赖）
 * 启动：node server/server.js   （默认端口 3000，可用环境变量 PORT 覆盖）
 * 职责：账号注册/登录/改密（密码 SHA-256 哈希存储）、存档、在线列表、
 *       公会、反馈、兑换码、管理员（踢出/封禁）。战斗模拟在客户端进行，
 *       服务端只权威保存账号与社交数据。
 */
'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const GUILDS_FILE = path.join(DATA_DIR, 'guilds.json');
const FEEDBACK_FILE = path.join(DATA_DIR, 'feedback.json');
const REDEEM_FILE = path.join(DATA_DIR, 'redeem.json');

// ---------- 工具 ----------
function hashPassword(pass) {
  return crypto.createHash('sha256').update('johnflorr:' + pass).digest('hex');
}

function uid() {
  return crypto.randomBytes(16).toString('hex');
}

function load(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function save(file, data) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (e) {
    console.error('[save] 写入失败', file, e);
  }
}

// ---------- 状态 ----------
const accounts = load(ACCOUNTS_FILE, {});
const guilds = load(GUILDS_FILE, {});
const feedback = load(FEEDBACK_FILE, []);
const redeemCodes = load(REDEEM_FILE, [
  { code: '63tb', desc: '随机 ultra 5 个', mode: 'tier', tier: 'ultra', count: 5 },
  { code: 'zpr', desc: '随机 super 3 个', mode: 'tier', tier: 'super', count: 3 },
  { code: '666', desc: '随机 mythic~eternal 3 个（等概率）', mode: 'range', from: 'mythic', to: 'eternal', count: 3 },
  { code: '123adminJohn', desc: '所有已实装花瓣的 omega 各 1 个', mode: 'all-omega', count: 1 },
]);

const sessions = new Map(); // token -> { user, expiry }
const online = new Map(); // user -> { x, y, map, zone, level, guild, lastSeen }

const ADMIN_SEED = [];
if (process.env.ADMIN_USER && process.env.ADMIN_PASS) {
  ADMIN_SEED.push({ user: process.env.ADMIN_USER, pass: process.env.ADMIN_PASS });
}

function ensureAdmins() {
  for (const a of ADMIN_SEED) {
    if (!accounts[a.user]) {
      accounts[a.user] = newAccount(a.user, hashPassword(a.pass), true);
    }
  }
}

function sanitizePetal(p) {
  if (!p || typeof p !== 'object') return null;
  const kind = String(p.kind || '').slice(0, 40);
  const tier = String(p.tier || '').slice(0, 20);
  if (!kind || !tier) return null;
  const out = { kind, tier };
  if (p.uid != null) out.uid = String(p.uid).slice(0, 64);
  return out;
}

function sanitizeBuildSchemes(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).map((raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const loadout = Array.isArray(raw.loadout)
      ? raw.loadout.slice(0, 5).map(sanitizePetal)
      : [];
    while (loadout.length < 5) loadout.push(null);
    const talents = {};
    if (raw.talents && typeof raw.talents === 'object') {
      for (const [id, val] of Object.entries(raw.talents).slice(0, 20)) {
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 20) {
          talents[String(id).slice(0, 32)] = val;
        }
      }
    }
    return {
      id: String(raw.id || `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 64),
      name: String(raw.name || '未命名方案').slice(0, 16),
      loadout,
      talents,
      createdAt: Number(raw.createdAt) || Date.now(),
    };
  }).filter(Boolean);
}

function newAccount(user, passHash, isAdmin) {
  return {
    user,
    passHash,
    isAdmin: !!isAdmin,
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

function seedAdminGuild() {
  if (ADMIN_SEED.length === 0) return;
  if (!guilds['admin']) {
    guilds['admin'] = { name: 'admin', owner: ADMIN_SEED[0].user, members: [], pending: [] };
  }
  for (const a of ADMIN_SEED) {
    const g = guilds['admin'];
    if (!g.members.includes(a.user)) g.members.push(a.user);
  }
}

function persistAccounts() { save(ACCOUNTS_FILE, accounts); }
function persistGuilds() { save(GUILDS_FILE, guilds); }
function persistFeedback() { save(FEEDBACK_FILE, feedback); }
function persistRedeem() { save(REDEEM_FILE, redeemCodes); }

function publicAccount(a) {
  return {
    user: a.user,
    isAdmin: a.isAdmin,
    stars: a.stars,
    level: a.level,
    xp: a.xp,
    petals: a.petals,
    loadout: a.loadout,
    talents: a.talents,
    buildSchemes: Array.isArray(a.buildSchemes) ? a.buildSchemes : [],
    redeemed: a.redeemed,
    kills: a.kills,
    guild: a.guild,
    banned: a.banned,
    kickUntil: a.kickUntil,
    invertAttack: a.invertAttack,
    invertDefense: a.invertDefense,
    useWasd: a.useWasd,
    lastX: a.lastX,
    lastY: a.lastY,
    lastMap: a.lastMap,
    lastZoneId: a.lastZoneId,
  };
}

function auth(req) {
  const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (Date.now() > s.expiry) {
    sessions.delete(token);
    return null;
  }
  const a = accounts[s.user];
  return a || null;
}

function requireAdmin(req) {
  const a = auth(req);
  if (!a || !a.isAdmin) return null;
  return a;
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 2 * 1024 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  });
  res.end(body);
}

function ok(res, data) { send(res, 200, { ok: true, data }); }
function fail(res, status, error) { send(res, status, { ok: false, error }); }

// ---------- 在线与心跳 ----------
const ONLINE_TTL = 6000;

function touchOnline(a, x, y, map, zone) {
  online.set(a.user, {
    user: a.user,
    x, y, map, zone,
    level: a.level,
    guild: a.guild,
    lastSeen: Date.now(),
  });
}

function onlineList() {
  const now = Date.now();
  const out = [];
  for (const [user, o] of online) {
    if (now - o.lastSeen > ONLINE_TTL) {
      online.delete(user);
      continue;
    }
    out.push({ user: o.user, x: o.x, y: o.y, map: o.map, zone: o.zone, level: o.level, guild: o.guild });
  }
  return out;
}

// ---------- 反馈 ----------
function canSubmitFeedback(user) {
  const today = new Date().toDateString();
  const todayCount = feedback.filter((f) => f.user === user && new Date(f.time).toDateString() === today).length;
  return todayCount < 3;
}

// ---------- 路由 ----------
async function handle(req, res, url) {
  const pathname = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    });
    res.end();
    return;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    return ok(res, { status: 'ok', accounts: Object.keys(accounts).length, online: onlineList().length });
  }

  // 注册
  if (req.method === 'POST' && pathname === '/api/register') {
    const body = await readBody(req);
    if (!body || typeof body.user !== 'string' || typeof body.pass !== 'string') return fail(res, 400, '缺少用户名或密码');
    const user = body.user.trim();
    if (!/^[\w\u4e00-\u9fa5]{1,16}$/.test(user)) return fail(res, 400, '用户名需为 1~16 位字母、数字、下划线或中文');
    if (body.pass.length < 4 || body.pass.length > 64) return fail(res, 400, '密码长度需为 4~64 位');
    if (accounts[user]) return fail(res, 409, '用户名已存在');
    accounts[user] = newAccount(user, hashPassword(body.pass), false);
    persistAccounts();
    return ok(res, { user });
  }

  // 登录
  if (req.method === 'POST' && pathname === '/api/login') {
    const body = await readBody(req);
    if (!body || typeof body.user !== 'string' || typeof body.pass !== 'string') return fail(res, 400, '缺少用户名或密码');
    const a = accounts[body.user];
    if (!a || a.passHash !== hashPassword(body.pass)) return fail(res, 401, '用户名或密码错误');
    if (a.banned) return fail(res, 403, '该账号已被永久封禁');
    if (Date.now() < a.kickUntil) return fail(res, 403, '该账号已被暂时踢出，请稍后再试');
    const token = uid();
    sessions.set(token, { user: a.user, expiry: Date.now() + 30 * 24 * 3600 * 1000 });
    return ok(res, { token, account: publicAccount(a) });
  }

  // 改密
  if (req.method === 'POST' && pathname === '/api/change-pass') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    const body = await readBody(req);
    if (!body || typeof body.oldPass !== 'string' || typeof body.newPass !== 'string') return fail(res, 400, '缺少参数');
    if (a.passHash !== hashPassword(body.oldPass)) return fail(res, 403, '原密码错误');
    if (body.newPass.length < 4 || body.newPass.length > 64) return fail(res, 400, '新密码长度需为 4~64 位');
    a.passHash = hashPassword(body.newPass);
    persistAccounts();
    return ok(res, {});
  }

  // 当前账号
  if (req.method === 'GET' && pathname === '/api/me') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    if (a.banned) return fail(res, 403, '已被封禁');
    if (Date.now() < a.kickUntil) return fail(res, 403, '已被暂时踢出');
    return ok(res, { account: publicAccount(a) });
  }

  // 存档
  if (req.method === 'POST' && pathname === '/api/save') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    const body = await readBody(req);
    if (!body) return fail(res, 400, '无效请求');
    const fields = ['stars', 'level', 'xp', 'petals', 'loadout', 'talents', 'kills', 'invertAttack', 'invertDefense', 'useWasd', 'lastX', 'lastY', 'lastMap', 'lastZoneId'];
    for (const f of fields) {
      if (f in body) a[f] = body[f];
    }
    if ('buildSchemes' in body) a.buildSchemes = sanitizeBuildSchemes(body.buildSchemes);
    persistAccounts();
    return ok(res, { account: publicAccount(a) });
  }

  // 心跳
  if (req.method === 'POST' && pathname === '/api/heartbeat') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    if (a.banned) return fail(res, 403, '已被封禁');
    if (Date.now() < a.kickUntil) return fail(res, 403, '已被暂时踢出');
    const body = await readBody(req);
    touchOnline(a, Number(body && body.x) || 0, Number(body && body.y) || 0, Number(body && body.map) || 1, String(body && body.zone) || 'down');
    return ok(res, {});
  }

  // 在线列表
  if (req.method === 'GET' && pathname === '/api/online') {
    return ok(res, { players: onlineList() });
  }

  // 公会列表
  if (req.method === 'GET' && pathname === '/api/guilds') {
    const a = auth(req);
    const list = Object.values(guilds).map((g) => {
      const lvls = g.members.map((m) => (accounts[m] ? accounts[m].level : 1));
      const avg = lvls.length ? Math.round(lvls.reduce((s, v) => s + v, 0) / lvls.length) : 0;
      const members = g.members.map((m) => ({ user: m, level: accounts[m] ? accounts[m].level : 1 }));
      const canManage = a && (a.isAdmin || g.owner === a.user);
      return {
        name: g.name,
        owner: g.owner,
        memberCount: g.members.length,
        avgLevel: avg,
        members,
        pending: canManage ? g.pending.map((m) => ({ user: m, level: accounts[m] ? accounts[m].level : 1 })) : [],
      };
    });
    return ok(res, { guilds: list });
  }

  // 创建公会
  if (req.method === 'POST' && pathname === '/api/guild-create') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    const body = await readBody(req);
    const name = String(body && body.name || '').trim();
    if (!/^[\w\u4e00-\u9fa5]{3,6}$/.test(name)) return fail(res, 400, '公会名需为 3~6 个字符');
    if (guilds[name]) return fail(res, 409, '公会名已存在');
    if (a.guild) return fail(res, 409, '你已在公会中');
    guilds[name] = { name, owner: a.user, members: [a.user], pending: [] };
    a.guild = name;
    persistGuilds();
    persistAccounts();
    return ok(res, { guild: name });
  }

  // 申请加入
  if (req.method === 'POST' && pathname === '/api/guild-join') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    const body = await readBody(req);
    const name = String(body && body.name || '');
    const g = guilds[name];
    if (!g) return fail(res, 404, '公会不存在');
    if (a.guild) return fail(res, 409, '你已在公会中');
    if (g.pending.includes(a.user)) return fail(res, 409, '已提交申请，等待会长批准');
    g.pending.push(a.user);
    persistGuilds();
    return ok(res, {});
  }

  // 会长/管理员批准申请
  if (req.method === 'POST' && pathname === '/api/guild-approve') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    const body = await readBody(req);
    const name = String(body && body.name || '');
    const target = String(body && body.target || '');
    const g = guilds[name];
    if (!g) return fail(res, 404, '公会不存在');
    if (g.owner !== a.user && !a.isAdmin) return fail(res, 403, '无权限');
    const idx = g.pending.indexOf(target);
    if (idx < 0) return fail(res, 404, '申请不存在');
    g.pending.splice(idx, 1);
    g.members.push(target);
    if (accounts[target]) accounts[target].guild = name;
    persistGuilds();
    persistAccounts();
    return ok(res, {});
  }

  // 离开公会
  if (req.method === 'POST' && pathname === '/api/guild-leave') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    if (!a.guild) return fail(res, 409, '你不在任何公会');
    const g = guilds[a.guild];
    if (g) {
      g.members = g.members.filter((m) => m !== a.user);
      g.pending = g.pending.filter((m) => m !== a.user);
      if (g.owner === a.user) {
        if (g.members.length > 0) {
          g.owner = g.members[0];
        } else {
          delete guilds[a.guild];
        }
      }
    }
    a.guild = null;
    persistGuilds();
    persistAccounts();
    return ok(res, {});
  }

  // 反馈
  if (req.method === 'POST' && pathname === '/api/feedback') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    const body = await readBody(req);
    const text = String(body && body.text || '').trim();
    if (!text) return fail(res, 400, '内容为空');
    if (text.length > 200) return fail(res, 400, '每次最多 200 字');
    if (!canSubmitFeedback(a.user)) return fail(res, 429, '今日反馈次数已达上限（3 次）');
    feedback.push({ id: uid(), user: a.user, text, time: Date.now() });
    persistFeedback();
    return ok(res, {});
  }

  // 管理员查看反馈
  if (req.method === 'GET' && pathname === '/api/feedback') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    return ok(res, { feedback });
  }

  // 管理员回复反馈
  if (req.method === 'POST' && pathname === '/api/feedback-reply') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    const body = await readBody(req);
    const item = feedback.find((f) => f.id === String(body && body.id || ''));
    if (!item) return fail(res, 404, '反馈不存在');
    item.reply = String(body && body.reply || '').slice(0, 200);
    persistFeedback();
    return ok(res, {});
  }

  // 兑换码
  if (req.method === 'POST' && pathname === '/api/redeem') {
    const a = auth(req);
    if (!a) return fail(res, 401, '未登录');
    const body = await readBody(req);
    const code = String(body && body.code || '').trim();
    const rc = redeemCodes.find((c) => c.code === code);
    if (!rc) return fail(res, 404, '兑换码不存在');
    if (a.redeemed.includes(code)) return fail(res, 409, '该兑换码你已使用过');
    a.redeemed.push(code);
    persistAccounts();
    return ok(res, { reward: rc });
  }

  // 管理员兑换码管理
  if (req.method === 'GET' && pathname === '/api/redeem') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    return ok(res, { codes: redeemCodes });
  }

  if (req.method === 'POST' && pathname === '/api/redeem-admin') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    const body = await readBody(req);
    const action = String(body && body.action || '');
    if (action === 'delete') {
      const code = String(body.code || '');
      const i = redeemCodes.findIndex((c) => c.code === code);
      if (i < 0) return fail(res, 404, '兑换码不存在');
      redeemCodes.splice(i, 1);
      persistRedeem();
      return ok(res, { codes: redeemCodes });
    }
    if (action === 'create' || action === 'update') {
      const code = String(body.code || '').trim();
      if (!/^[a-zA-Z0-9]{1,32}$/.test(code)) return fail(res, 400, '兑换码格式不正确');
      const rc = {
        code,
        desc: String(body.desc || ''),
        mode: body.mode === 'range' ? 'range' : body.mode === 'all-omega' ? 'all-omega' : 'tier',
        tier: String(body.tier || 'common'),
        from: String(body.from || 'common'),
        to: String(body.to || 'common'),
        count: Math.max(1, Math.min(100, Number(body.count) || 1)),
      };
      const i = redeemCodes.findIndex((c) => c.code === code);
      if (i >= 0) redeemCodes[i] = rc;
      else redeemCodes.push(rc);
      persistRedeem();
      return ok(res, { codes: redeemCodes });
    }
    return fail(res, 400, '未知操作');
  }

  // 管理员：用户列表
  if (req.method === 'GET' && pathname === '/api/users') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    const users = Object.values(accounts).map((u) => ({
      user: u.user,
      isAdmin: u.isAdmin,
      level: u.level,
      guild: u.guild,
      banned: u.banned,
      kickUntil: u.kickUntil,
      online: online.has(u.user),
    }));
    return ok(res, { users });
  }

  // 管理员：踢出 5 分钟
  if (req.method === 'POST' && pathname === '/api/kick') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    const body = await readBody(req);
    const target = accounts[String(body && body.user || '')];
    if (!target) return fail(res, 404, '用户不存在');
    if (target.isAdmin) return fail(res, 403, '不能踢出管理员');
    target.kickUntil = Date.now() + 5 * 60 * 1000;
    sessions.forEach((s, token) => { if (s.user === target.user) sessions.delete(token); });
    online.delete(target.user);
    persistAccounts();
    return ok(res, {});
  }

  // 管理员：永久封禁 / 解封
  if (req.method === 'POST' && pathname === '/api/ban') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    const body = await readBody(req);
    const target = accounts[String(body && body.user || '')];
    if (!target) return fail(res, 404, '用户不存在');
    if (target.isAdmin) return fail(res, 403, '不能封禁管理员');
    target.banned = true;
    sessions.forEach((s, token) => { if (s.user === target.user) sessions.delete(token); });
    online.delete(target.user);
    persistAccounts();
    return ok(res, {});
  }

  if (req.method === 'POST' && pathname === '/api/unban') {
    const a = requireAdmin(req);
    if (!a) return fail(res, 403, '需要管理员权限');
    const body = await readBody(req);
    const target = accounts[String(body && body.user || '')];
    if (!target) return fail(res, 404, '用户不存在');
    target.banned = false;
    target.kickUntil = 0;
    persistAccounts();
    return ok(res, {});
  }

  return fail(res, 404, '接口不存在');
}

// ---------- 启动 ----------
ensureAdmins();
seedAdminGuild();
persistAccounts();
persistGuilds();

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return fail(res, 400, '无效请求');
  }
  handle(req, res, url).catch((e) => {
    console.error('[server] 处理异常', e);
    try { fail(res, 500, '服务器内部错误'); } catch { /* ignore */ }
  });
});

server.listen(PORT, () => {
  console.log(`[JohnFlorr] 服务端已启动：http://localhost:${PORT}`);
  console.log(`[JohnFlorr] 数据目录：${DATA_DIR}`);
});
