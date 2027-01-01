import { UiScript } from '@seastar/liko';
import { config } from '../config';
import {
  TIERS,
  TIER_META,
  tierIndex,
  PETALS,
  MONSTERS,
  TALENTS,
  craftSuccessRate,
  CRAFT_COUNT,
  MAPS,
  REDEEM_CODES,
  xpToNext,
  DAMAGE_TYPE_MATRIX,
  BODY_TYPE_LABELS,
  DAMAGE_TYPE_LABELS,
  petalDamageType,
  petalSourceText,
  monsterBodyType,
  formatPercent,
  type Tier,
  type PetalKind,
  type BodyType,
  type DamageType,
} from '../data/balance';
import { SynthSfx } from '../lib/synth-sfx';
import {
  currentAccount,
  apiLogin,
  apiRegister,
  apiLogout,
  apiChangePassword,
  saveCurrentAccount,
  pushAccountNow,
  tryRestoreSession,
  ensureStarterPetals,
  saveBuildScheme,
  applyBuildScheme,
  deleteBuildScheme,
  apiOnline,
  apiGuilds,
  apiGuildCreate,
  apiGuildJoin,
  apiGuildApprove,
  apiGuildLeave,
  apiSubmitFeedback,
  apiFeedback,
  apiFeedbackReply,
  apiRedeem,
  apiRedeemCodes,
  apiRedeemAdmin,
  apiUsers,
  apiKick,
  apiBan,
  apiUnban,
  ApiError,
  type PetalInstance,
  type Account,
  type OnlinePlayer,
  type GuildInfo,
  type RedeemCode,
  type FeedbackItem,
  type AdminUser,
} from '../data/account';

const SHOP_MS = 15 * 60 * 1000;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ShopItem {
  kind: PetalKind;
  tier: Tier;
  price: number;
  key: string;
}

export class AppUi extends UiScript {
  private doc: Document = document;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private acquireTimer: ReturnType<typeof setTimeout> | null = null;
  private shopRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private windowKeydown: ((e: KeyboardEvent) => void) | null = null;
  private sfx = new SynthSfx();
  private petalAcquiredHandler: ((e: Event) => void) | null = null;

  onMount(): void {
    this.doc = this.root.ownerDocument;
    this.petalAcquiredHandler = (event: Event) => {
      const detail = (event as CustomEvent<{ kind: PetalKind; tier: Tier }>).detail;
      if (detail?.kind && detail.tier) this.showAcquireCard(detail.kind, detail.tier);
    };
    window.addEventListener('johnflorr:petal-acquired', this.petalAcquiredHandler);

    // 认证
    this.on('click', '[data-auth]', (el) => {
      void this.doAuth(el.getAttribute('data-auth') === 'login' ? 'login' : 'register');
    });

    // 面板开关
    this.on('click', '[data-panel]', (el) => {
      const p = el.getAttribute('data-panel') || '';
      config.data.panel = config.data.panel === p ? '' : p;
    });

    // 弹窗关闭
    this.on('click', '#jf-modal-close', () => {
      config.data.panel = '';
    });
    this.on('click', '.modal-mask', () => {
      config.data.panel = '';
    });

    // 面板内动态动作（统一委托）
    this.on('click', '[data-action]', (el, e) => this.dispatchAction(el, e));

    // 槽位点击
    this.on('click', '[data-slot]', (el) => {
      const i = Number(el.getAttribute('data-slot'));
      this.onSlotClick(i);
    });

    // 触屏按钮
    this.bindHoldButton('#jf-atk', 'input-attack');
    this.bindHoldButton('#jf-def', 'input-defend');
    this.on('click', '#jf-switch', () => {
      this.broadcast('input-switch');
    });

    // 触屏检测
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (isTouch) this.setStyle('#jf-touch', { display: 'flex' });

    // 窗口键盘（登录回车 / 选图快捷键）
    this.windowKeydown = (e: KeyboardEvent) => {
      this.onWindowKey(e);
    };
    window.addEventListener('keydown', this.windowKeydown);

    // 恢复会话
    void this.restore();
  }

  onShow(): void {
    this.syncScreens();
    this.renderHud();
    this.renderSlots();
  }

  onDataChange(key: string, _value: unknown): void {
    if (key === 'phase') {
      this.syncScreens();
      this.renderHud();
      this.renderSlots();
      if (config.data.phase === 'mapselect') this.renderMaps();
    } else if (key === 'panel') {
      this.syncModal();
    } else if (key === 'toastSeq') {
      this.showToast(config.data.toast);
    } else if (key === 'hp' || key === 'maxHp' || key === 'level' || key === 'xp' || key === 'xpNext' || key === 'stars' || key === 'username' || key === 'isAdmin' || key === 'mapId') {
      this.renderHud();
    }
  }

  onBroadcast(type: string): void {
    if (type === 'account-refresh' || type === 'loadout-changed') {
      this.renderHud();
      this.renderSlots();
    }
  }

  onDestroy(): void {
    if (this.windowKeydown) window.removeEventListener('keydown', this.windowKeydown);
    if (this.petalAcquiredHandler) window.removeEventListener('johnflorr:petal-acquired', this.petalAcquiredHandler);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.acquireTimer) clearTimeout(this.acquireTimer);
    if (this.shopRefreshTimer) clearTimeout(this.shopRefreshTimer);
    this.sfx.dispose();
  }

  // ---------- 会话与认证 ----------
  private async restore(): Promise<void> {
    const ok = await tryRestoreSession();
    if (ok) {
      const acc = currentAccount();
      if (acc) this.afterAuth(acc, false);
    }
  }

  private async doAuth(mode: 'login' | 'register'): Promise<void> {
    const user = this.input('#jf-user').trim();
    const pass = this.input('#jf-pass');
    const pass2 = this.input('#jf-pass2');
    this.setError('');
    if (!user) return this.setError('请输入用户名');
    if (!pass) return this.setError('请输入密码');
    if (mode === 'register' && pass !== pass2) return this.setError('两次输入的密码不一致');
    try {
      if (mode === 'register') {
        await apiRegister(user, pass);
        const acc = await apiLogin(user, pass);
        this.afterAuth(acc, true);
      } else {
        const acc = await apiLogin(user, pass);
        this.afterAuth(acc, false);
      }
    } catch (e) {
      this.setError(e instanceof ApiError ? e.message : '操作失败，请重试');
    }
  }

  private async afterAuth(acc: Account, fresh: boolean): Promise<void> {
    const changed = ensureStarterPetals(acc);
    saveCurrentAccount(acc);
    if (changed) await pushAccountNow();
    config.data.username = acc.user;
    config.data.isAdmin = acc.isAdmin;
    if (fresh) this.showToast(`欢迎，${acc.user}！`);
    config.data.phase = 'mapselect';
    this.renderMaps();
  }

  private async logout(): Promise<void> {
    await pushAccountNow().catch(() => {});
    await apiLogout();
    config.data.phase = 'login';
    config.data.panel = '';
    config.data.username = '';
    config.data.isAdmin = false;
    this.showToast('已退出登录');
  }

  // ---------- 屏幕与面板 ----------
  private syncScreens(): void {
    const phase = config.data.phase;
    this.setClass('[data-screen="login"]', 'hidden', phase !== 'login');
    this.setClass('[data-screen="map"]', 'hidden', phase !== 'mapselect');
    this.setClass('[data-hud]', 'hidden', phase !== 'playing');
    if (phase === 'playing') this.renderHud();
  }

  private syncModal(): void {
    const panel = config.data.panel;
    const modal = this.$('#jf-modal');
    if (!panel) {
      modal?.classList.add('hidden');
      return;
    }
    modal?.classList.remove('hidden');
    this.setText('#jf-modal-title', this.panelTitle(panel));
    this.renderPanel(panel);
  }

  private panelTitle(panel: string): string {
    const map: Record<string, string> = {
      shop: '星星商店',
      codex: '怪物图鉴',
      feedback: '反馈',
      redeem: '兑换码',
      players: '在线玩家',
      guild: '公会',
      admin: '管理员后台',
      settings: '设置',
      backpack: '背包',
      craft: '合成',
      talents: '天赋',
      builds: '配装方案',
      training: '训练场',
    };
    return map[panel] || panel;
  }

  private renderPanel(panel: string): void {
    switch (panel) {
      case 'shop': this.renderShop(); break;
      case 'codex': this.renderCodex(); break;
      case 'feedback': void this.renderFeedback(); break;
      case 'redeem': void this.renderRedeem(); break;
      case 'players': void this.renderPlayers(); break;
      case 'guild': void this.renderGuild(); break;
      case 'admin': void this.renderAdmin(); break;
      case 'settings': this.renderSettings(); break;
      case 'backpack': this.renderBackpack(); break;
      case 'craft': this.renderCraft(); break;
      case 'talents': this.renderTalents(); break;
      case 'builds': this.renderBuilds(); break;
      case 'training': this.renderTraining(); break;
      default: this.body().replaceChildren();
    }
  }

  // ---------- HUD ----------
  private renderHud(): void {
    const d = config.data;
    this.setText('#jf-hud-user', d.username || '');
    this.setText('#jf-hud-level', `Lv.${d.level}`);
    this.setText('#jf-hud-map', MAPS[((d.mapId as number) || 1) - 1]?.name ?? '');
    const hpRatio = d.maxHp > 0 ? Math.max(0, Math.min(1, d.hp / d.maxHp)) : 0;
    this.setStyle('#jf-hpbar', { width: `${Math.round(hpRatio * 100)}%` });
    this.setText('#jf-hpnum', `${Math.max(0, Math.round(d.hp))}/${Math.round(d.maxHp)}`);
    const xpRatio = d.xpNext > 0 ? Math.max(0, Math.min(1, d.xp / d.xpNext)) : 0;
    this.setStyle('#jf-xpbar', { width: `${Math.round(xpRatio * 100)}%` });
    this.setText('#jf-xpnum', `${Math.round(d.xp)}/${Math.round(d.xpNext)}`);
    this.setText('#jf-stars', String(Math.floor(d.stars)));
    this.setClass('#jf-admin-btn', 'hidden', !d.isAdmin);
  }

  private renderSlots(popIndex = -1): void {
    const acc = currentAccount();
    const container = this.$('#jf-slots');
    if (!container) return;
    container.replaceChildren();
    for (let i = 0; i < 5; i++) {
      const p = acc?.loadout[i];
      const div = this.mk('div', 'slot');
      div.setAttribute('data-slot', String(i));
      if (p) {
        div.classList.add('equipped');
        div.draggable = true;
        div.textContent = `${TIER_META[p.tier].name.slice(0, 1)}·${PETALS[p.kind].name}`;
        div.style.borderColor = TIER_META[p.tier].color;
        div.dataset.petalUid = p.uid ?? '';
        div.dataset.petalKind = p.kind;
        div.dataset.petalTier = p.tier;
        div.addEventListener('dragstart', (e) => {
          e.preventDefault();
          if (!e.dataTransfer) return;
          e.dataTransfer.setData('application/x-johnflorr-petal', JSON.stringify({
            source: 'slot',
            index: i,
            kind: p.kind,
            tier: p.tier,
            uid: p.uid,
          }));
          e.dataTransfer.effectAllowed = 'move';
          div.classList.add('dragging');
        });
        div.addEventListener('dragend', () => {
          div.classList.remove('dragging');
          this.root.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
        });
      } else {
        div.textContent = '空';
      }
      div.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        div.classList.add('drag-over');
      });
      div.addEventListener('dragleave', () => div.classList.remove('drag-over'));
      div.addEventListener('drop', (e) => {
        e.preventDefault();
        div.classList.remove('drag-over');
        const payload = this.readPetalDrag(e);
        if (!payload) return;
        if (payload.source === 'bag') this.equip(payload.kind, payload.tier, i, payload.uid);
        else if (typeof payload.index === 'number') this.moveSlot(payload.index, i);
      });
      container.appendChild(div);
    }
    if (popIndex >= 0) {
      requestAnimationFrame(() => {
        container.querySelector<HTMLElement>(`[data-slot="${popIndex}"]`)?.classList.add('slot-pop');
      });
    }
  }

  private readPetalDrag(e: DragEvent): {
    source: 'bag' | 'slot';
    kind: PetalKind;
    tier: Tier;
    uid?: string;
    index?: number;
  } | null {
    try {
      const raw = e.dataTransfer?.getData('application/x-johnflorr-petal');
      if (!raw) return null;
      const data = JSON.parse(raw) as {
        source?: 'bag' | 'slot';
        kind?: PetalKind;
        tier?: Tier;
        uid?: string;
        index?: number;
      };
      if (!data.kind || !data.tier || (data.source !== 'bag' && data.source !== 'slot')) return null;
      return {
        source: data.source,
        kind: data.kind,
        tier: data.tier,
        uid: data.uid,
        index: data.index,
      };
    } catch {
      return null;
    }
  }

  private moveSlot(from: number, to: number): void {
    const acc = currentAccount();
    if (!acc || from === to) return;
    const next = [...acc.loadout];
    const tmp = next[from];
    next[from] = next[to];
    next[to] = tmp;
    acc.loadout = next;
    saveCurrentAccount(acc);
    this.sfx.playConfirm();
    this.renderSlots(to);
    this.broadcast('loadout-changed');
  }

  private onSlotClick(i: number): void {
    const acc = currentAccount();
    if (!acc) return;
    if (acc.loadout[i]) {
      const p = acc.loadout[i] as PetalInstance;
      acc.loadout[i] = null;
      acc.petals.push(p);
      saveCurrentAccount(acc);
      this.sfx.playClick();
      this.renderSlots();
      this.broadcast('loadout-changed');
    } else {
      config.data.panel = 'backpack';
    }
  }

  // ---------- 商店 ----------
  private shopItems(): ShopItem[] {
    const round = Math.floor(Date.now() / SHOP_MS);
    const kinds = Object.keys(PETALS) as PetalKind[];
    const out: ShopItem[] = [];
    TIERS.forEach((tier, ti) => {
      const rnd = mulberry32(round * 97 + ti * 13);
      const shuffled = kinds.slice();
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      for (const k of shuffled.slice(0, 10)) {
        out.push({ kind: k, tier, price: TIER_META[tier].buyStars, key: `${tier}:${k}` });
      }
    });
    return out;
  }

  private purchasedStore(): { get: (key: string) => boolean; add: (key: string) => void } {
    const acc = currentAccount();
    const round = Math.floor(Date.now() / SHOP_MS);
    const storeKey = `johnflorr.shop.${acc?.user ?? 'anon'}.${round}`;
    let set: string[] = [];
    try {
      set = JSON.parse(localStorage.getItem(storeKey) || '[]');
    } catch { set = []; }
    const store = new Set<string>(set);
    return {
      get: (key) => store.has(key),
      add: (key) => {
        store.add(key);
        try { localStorage.setItem(storeKey, JSON.stringify(Array.from(store))); } catch { /* ignore */ }
      },
    };
  }

  private renderShop(): void {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    const purchased = this.purchasedStore();
    const secLeft = SHOP_MS / 1000 - (Math.floor(Date.now() / 1000) % (SHOP_MS / 1000));

    const head = this.mk('div', 'row mb8');
    head.appendChild(this.mk('span', 'muted flex1', `本轮商店剩余 ${this.fmtTime(secLeft)} 刷新 · 每级 10 种、每商品限购 1`));
    head.appendChild(this.mk('span', 'gold', `⭐ ${Math.floor(acc?.stars ?? 0)}`));
    body.appendChild(head);

    const grid = this.mk('div', 'grid cols-3');
    for (const item of this.shopItems()) {
      const bought = purchased.get(item.key);
      const card = this.mk('div', 'item');
      card.appendChild(this.mk('div', 'name', `${TIER_META[item.tier].name}·${PETALS[item.kind].name}`));
      card.appendChild(this.mk('div', 'sub', `${PETALS[item.kind].desc}`));
      const btn = this.mk('button', 'btn primary mt8');
      btn.textContent = bought ? '已购买' : `⭐ ${item.price} 购买`;
      btn.disabled = bought || (acc?.stars ?? 0) < item.price;
      btn.setAttribute('data-action', 'buy');
      btn.setAttribute('data-kind', item.kind);
      btn.setAttribute('data-tier', item.tier);
      card.appendChild(btn);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  }

  private buyShop(kind: string, tier: string): void {
    const acc = currentAccount();
    if (!acc) return;
    const tk = tier as Tier;
    const price = TIER_META[tk].buyStars;
    if (acc.stars < price) return this.showToast('星星不足');
    acc.stars -= price;
    acc.petals.push({ kind: kind as PetalKind, tier: tk });
    saveCurrentAccount(acc);
    this.purchasedStore().add(`${tk}:${kind}`);
    this.renderShop();
    this.renderHud();
    this.showToast(`已购买 ${TIER_META[tk].name}·${PETALS[kind as PetalKind].name}`);
  }

  // ---------- 图鉴 ----------
  private renderCodex(query = ''): void {
    const body = this.body();
    body.replaceChildren();
    const search = this.mk('input', 'search') as HTMLInputElement;
    search.placeholder = '搜索怪物或花瓣名称…';
    search.value = query;
    search.addEventListener('input', () => this.renderCodex(search.value));
    body.appendChild(search);

    const q = query.trim().toLowerCase();
    const acc = currentAccount();
    body.appendChild(this.mk('div', 'section-title', '怪物图鉴'));
    const monGrid = this.mk('div', 'grid cols-2');
    for (const m of Object.values(MONSTERS)) {
      if (q && !m.name.includes(q)) continue;
      const kills = acc?.kills[m.id] ?? 0;
      const bodyType = monsterBodyType(m.id);
      const card = this.mk('div', 'item');
      card.appendChild(this.mk('div', 'name', `${m.name} ${kills > 0 ? '· 已击杀 ' + kills + ' 次' : '· 未发现'}`));
      card.appendChild(this.mk('div', 'tag-line', `身体标签：${BODY_TYPE_LABELS[bodyType]} · 当前游戏内基础掉落率`));
      card.appendChild(this.mk('div', 'sub', `掉落：${m.drops.map((d) => PETALS[d.petal].name + ' ' + formatPercent(d.chance, 0)).join('、')}`));
      monGrid.appendChild(card);
    }
    body.appendChild(monGrid);

    body.appendChild(this.mk('div', 'section-title', '花瓣图鉴'));
    const petGrid = this.mk('div', 'grid cols-2');
    for (const p of Object.values(PETALS)) {
      if (q && !p.name.includes(q)) continue;
      const card = this.mk('div', 'item');
      card.appendChild(this.mk('div', 'name', p.name));
      card.appendChild(this.mk('div', 'sub', `${p.desc}`));
      card.appendChild(this.mk('div', 'tag-line', `${DAMAGE_TYPE_LABELS[petalDamageType(p.id)]}标签 · 来源：${petalSourceText(p.id, 3)}`));
      petGrid.appendChild(card);
    }
    body.appendChild(petGrid);
  }

  // ---------- 反馈 ----------
  private async renderFeedback(): Promise<void> {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    const ta = this.mk('textarea', 'search') as HTMLTextAreaElement;
    ta.maxLength = 200;
    ta.rows = 3;
    ta.placeholder = '写下你的反馈（每次最多 200 字，每日限 3 次）';
    const row = this.mk('div', 'row mb8');
    row.appendChild(ta);
    const send = this.mk('button', 'btn primary', '提交');
    send.setAttribute('data-action', 'feedback-send');
    send.addEventListener('click', async () => {
      try {
        await apiSubmitFeedback(ta.value.trim());
        this.showToast('反馈已提交');
        ta.value = '';
        void this.renderFeedback();
      } catch (e) {
        this.showToast(e instanceof ApiError ? e.message : '提交失败');
      }
    });
    row.appendChild(send);
    body.appendChild(row);

    if (!acc?.isAdmin) return;
    body.appendChild(this.mk('div', 'section-title', '全部反馈（管理员）'));
    try {
      const list = await apiFeedback();
      for (const f of list.slice().reverse()) {
        const item = this.mk('div', 'item mb8');
        item.appendChild(this.mk('div', 'sub', `${f.user} · ${new Date(f.time).toLocaleString()}${f.reply ? ' · 已回复' : ''}`));
        item.appendChild(this.mk('div', '', f.text));
        if (f.reply) item.appendChild(this.mk('div', 'gold', `回复：${f.reply}`));
        const replyInput = this.mk('input', 'search mt8') as HTMLInputElement;
        replyInput.placeholder = '输入回复…';
        const rb = this.mk('button', 'btn primary', '回复');
        rb.setAttribute('data-action', 'feedback-reply');
        rb.setAttribute('data-id', f.id);
        rb.addEventListener('click', async () => {
          try {
            await apiFeedbackReply(f.id, replyInput.value);
            this.showToast('已回复');
            void this.renderFeedback();
          } catch (e) {
            this.showToast(e instanceof ApiError ? e.message : '回复失败');
          }
        });
        item.appendChild(replyInput);
        item.appendChild(rb);
        body.appendChild(item);
      }
    } catch {
      this.mk('div', 'muted', '加载反馈失败');
    }
  }

  // ---------- 兑换码 ----------
  private async renderRedeem(): Promise<void> {
    const body = this.body();
    body.replaceChildren();
    const row = this.mk('div', 'field-row');
    const input = this.mk('input') as HTMLInputElement;
    input.placeholder = '输入兑换码';
    const btn = this.mk('button', 'btn primary', '兑换');
    btn.setAttribute('data-action', 'redeem');
    btn.addEventListener('click', async () => {
      try {
        const reward = await apiRedeem(input.value.trim());
        this.applyRedeem(reward);
      } catch (e) {
        this.showToast(e instanceof ApiError ? e.message : '兑换失败');
      }
    });
    row.appendChild(input);
    row.appendChild(btn);
    body.appendChild(row);

    body.appendChild(this.mk('div', 'section-title', '已知兑换码（每账号限一次）'));
    const acc = currentAccount();
    for (const c of REDEEM_CODES) {
      const used = acc?.redeemed.includes(c.code);
      const item = this.mk('div', 'item mb8');
      item.appendChild(this.mk('span', 'gold', c.code));
      item.appendChild(this.mk('span', 'muted', ` · ${c.desc}${used ? '（已使用）' : ''}`));
      body.appendChild(item);
    }
  }

  private applyRedeem(reward: RedeemCode): void {
    const acc = currentAccount();
    if (!acc) return;
    const kinds = Object.keys(PETALS) as PetalKind[];
    if (reward.mode === 'all-omega') {
      for (const k of kinds) acc.petals.push({ kind: k, tier: 'omega' });
      this.showToast('已获得全部花瓣的 omega 各 1 个');
    } else if (reward.mode === 'range') {
      const from = tierIndex(reward.from);
      const to = tierIndex(reward.to);
      for (let i = 0; i < reward.count; i++) {
        const ti = from + Math.floor(Math.random() * (to - from + 1));
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        acc.petals.push({ kind, tier: TIERS[ti] });
      }
      this.showToast(`已获得随机花瓣 ${reward.count} 个`);
    } else {
      for (let i = 0; i < reward.count; i++) {
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        acc.petals.push({ kind, tier: reward.tier });
      }
      this.showToast(`已获得 ${TIER_META[reward.tier].name} 花瓣 ${reward.count} 个`);
    }
    saveCurrentAccount(acc);
    void pushAccountNow();
    this.renderHud();
  }

  // ---------- 玩家 ----------
  private async renderPlayers(): Promise<void> {
    const body = this.body();
    body.replaceChildren();
    body.appendChild(this.mk('div', 'section-title', '在线玩家'));
    try {
      const players = await apiOnline();
      if (players.length === 0) {
        body.appendChild(this.mk('div', 'muted', '当前没有其他在线玩家'));
        return;
      }
      for (const p of players) {
        const item = this.mk('div', 'item mb8');
        const name = this.mk('span', 'name', p.user);
        item.appendChild(name);
        item.appendChild(this.mk('span', 'muted', ` · Lv.${p.level} · ${MAPS[p.map - 1]?.name ?? '未知地图'}${p.guild ? ' · [' + p.guild + ']' : ''}`));
        body.appendChild(item);
      }
    } catch {
      body.appendChild(this.mk('div', 'muted', '加载在线玩家失败'));
    }
  }

  // ---------- 公会 ----------
  private async renderGuild(): Promise<void> {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    if (!acc) return;

    if (acc.guild) {
      body.appendChild(this.mk('div', 'section-title', `我的公会：${acc.guild}`));
      const leave = this.mk('button', 'btn danger', '离开公会');
      leave.setAttribute('data-action', 'guild-leave');
      body.appendChild(leave);
    } else {
      body.appendChild(this.mk('div', 'section-title', '创建公会'));
      const row = this.mk('div', 'field-row');
      const input = this.mk('input') as HTMLInputElement;
      input.placeholder = '公会名（3~6 个字符）';
      const create = this.mk('button', 'btn primary', '创建');
      create.setAttribute('data-action', 'guild-create');
      create.addEventListener('click', async () => {
        try {
          await apiGuildCreate(input.value.trim());
          this.showToast('公会创建成功');
          void this.renderGuild();
        } catch (e) {
          this.showToast(e instanceof ApiError ? e.message : '创建失败');
        }
      });
      row.appendChild(input);
      row.appendChild(create);
      body.appendChild(row);
    }

    body.appendChild(this.mk('div', 'section-title', '公会列表'));
    try {
      const guilds = await apiGuilds();
      for (const g of guilds) {
        const item = this.mk('div', 'item mb8');
        item.appendChild(this.mk('span', 'name', g.name));
        item.appendChild(this.mk('span', 'muted', ` · 会长 ${g.owner} · ${g.memberCount} 人 · 均级 ${g.avgLevel}`));
        if (!acc.guild && g.name !== 'admin') {
          const join = this.mk('button', 'btn primary', '申请加入');
          join.setAttribute('data-action', 'guild-join');
          join.setAttribute('data-name', g.name);
          item.appendChild(join);
        }
        if (g.members.length) {
          const members = this.mk('div', 'sub mt8', `成员：${g.members.map((m) => m.user + '(Lv.' + m.level + ')').join('、')}`);
          item.appendChild(members);
        }
        if (g.pending.length) {
          item.appendChild(this.mk('div', 'sub gold mt8', `待批准：${g.pending.map((m) => m.user).join('、')}`));
          for (const p of g.pending) {
            const approve = this.mk('button', 'btn primary', `批准 ${p.user}`);
            approve.setAttribute('data-action', 'guild-approve');
            approve.setAttribute('data-name', g.name);
            approve.setAttribute('data-target', p.user);
            item.appendChild(approve);
          }
        }
        body.appendChild(item);
      }
    } catch {
      body.appendChild(this.mk('div', 'muted', '加载公会列表失败'));
    }
  }

  // ---------- 管理员 ----------
  private async renderAdmin(): Promise<void> {
    const body = this.body();
    body.replaceChildren();
    body.appendChild(this.mk('div', 'section-title', '用户管理'));
    try {
      const users = await apiUsers();
      for (const u of users) {
        const item = this.mk('div', 'item mb8');
        item.appendChild(this.mk('span', 'name', u.user));
        item.appendChild(this.mk('span', 'muted', ` Lv.${u.level}${u.guild ? ' [' + u.guild + ']' : ''}`));
        if (u.online) item.appendChild(this.mk('span', 'tag online', '在线'));
        if (u.isAdmin) item.appendChild(this.mk('span', 'tag admin', '管理员'));
        if (!u.isAdmin) {
          const kick = this.mk('button', 'btn gold', '踢出5分钟');
          kick.setAttribute('data-action', 'kick');
          kick.setAttribute('data-user', u.user);
          const ban = this.mk('button', 'btn danger', u.banned ? '已封禁' : '永久封禁');
          ban.setAttribute('data-action', u.banned ? 'unban' : 'ban');
          ban.setAttribute('data-user', u.user);
          item.appendChild(kick);
          item.appendChild(ban);
        }
        body.appendChild(item);
      }
    } catch {
      body.appendChild(this.mk('div', 'muted', '加载用户失败'));
    }

    body.appendChild(this.mk('div', 'section-title', '兑换码管理'));
    try {
      const codes = await apiRedeemCodes();
      for (const c of codes) {
        const item = this.mk('div', 'item mb8');
        item.appendChild(this.mk('span', 'gold', c.code));
        item.appendChild(this.mk('span', 'muted', ` · ${c.desc} · 数量${c.count}`));
        const del = this.mk('button', 'btn danger', '删除');
        del.setAttribute('data-action', 'redeem-del');
        del.setAttribute('data-code', c.code);
        item.appendChild(del);
        body.appendChild(item);
      }
      const form = this.mk('div', 'item');
      form.appendChild(this.mk('div', 'section-title', '新增/更新兑换码'));
      const f1 = this.mk('div', 'field-row');
      const codeInput = this.mk('input') as HTMLInputElement;
      codeInput.placeholder = '兑换码';
      const descInput = this.mk('input') as HTMLInputElement;
      descInput.placeholder = '描述';
      f1.appendChild(codeInput);
      f1.appendChild(descInput);
      const f2 = this.mk('div', 'field-row');
      const modeSel = this.mk('select') as HTMLSelectElement;
      for (const m of ['tier', 'range', 'all-omega']) {
        const opt = this.mk('option') as HTMLOptionElement;
        opt.value = m;
        opt.textContent = m;
        modeSel.appendChild(opt);
      }
      const tierSel = this.mk('select') as HTMLSelectElement;
      for (const t of TIERS) {
        const opt = this.mk('option') as HTMLOptionElement;
        opt.value = t;
        opt.textContent = t;
        tierSel.appendChild(opt);
      }
      const countInput = this.mk('input') as HTMLInputElement;
      countInput.type = 'number';
      countInput.value = '1';
      f2.appendChild(modeSel);
      f2.appendChild(tierSel);
      f2.appendChild(countInput);
      const saveBtn = this.mk('button', 'btn primary', '保存');
      saveBtn.setAttribute('data-action', 'redeem-save');
      saveBtn.addEventListener('click', async () => {
        try {
          const mode = modeSel.value as RedeemCode['mode'];
          const code: RedeemCode = {
            code: codeInput.value.trim(),
            desc: descInput.value.trim(),
            mode,
            tier: tierSel.value as Tier,
            from: tierSel.value as Tier,
            to: tierSel.value as Tier,
            count: Math.max(1, Number(countInput.value) || 1),
          };
          await apiRedeemAdmin(code.code ? 'create' : 'update', code);
          this.showToast('已保存');
          void this.renderAdmin();
        } catch (e) {
          this.showToast(e instanceof ApiError ? e.message : '保存失败');
        }
      });
      f2.appendChild(saveBtn);
      form.appendChild(f1);
      form.appendChild(f2);
      body.appendChild(form);
    } catch {
      body.appendChild(this.mk('div', 'muted', '加载兑换码失败'));
    }
  }

  // ---------- 设置 ----------
  private renderSettings(): void {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    if (!acc) return;

    const toggles = this.mk('div', 'section');
    toggles.appendChild(this.mk('div', 'section-title', '操作偏好'));
    for (const [key, label] of [['invertAttack', '反转攻击（按住=普通，松开=攻击）'], ['invertDefense', '反转防御（按住=普通，松开=防御）'], ['useWasd', '使用 WASD 键移动']] as const) {
      const row = this.mk('div', 'field-row');
      row.appendChild(this.mk('span', 'flex1', label));
      const btn = this.mk('button', 'btn', (acc[key] ? '开' : '关'));
      btn.setAttribute('data-action', 'toggle-pref');
      btn.setAttribute('data-pref', key);
      row.appendChild(btn);
      toggles.appendChild(row);
    }
    body.appendChild(toggles);

    const pass = this.mk('div', 'section');
    pass.appendChild(this.mk('div', 'section-title', '修改密码'));
    const oldI = this.mk('input', 'search mb8') as HTMLInputElement;
    oldI.type = 'password';
    oldI.placeholder = '原密码';
    const newI = this.mk('input', 'search mb8') as HTMLInputElement;
    newI.type = 'password';
    newI.placeholder = '新密码';
    const newI2 = this.mk('input', 'search mb8') as HTMLInputElement;
    newI2.type = 'password';
    newI2.placeholder = '确认新密码';
    const chg = this.mk('button', 'btn primary', '确认修改');
    chg.setAttribute('data-action', 'change-pass');
    chg.addEventListener('click', async () => {
      try {
        if (newI.value !== newI2.value) return this.showToast('两次新密码不一致');
        await apiChangePassword(oldI.value, newI.value);
        this.showToast('密码已修改');
        oldI.value = newI.value = newI2.value = '';
      } catch (e) {
        this.showToast(e instanceof ApiError ? e.message : '修改失败');
      }
    });
    pass.appendChild(oldI);
    pass.appendChild(newI);
    pass.appendChild(newI2);
    pass.appendChild(chg);
    body.appendChild(pass);

    const about = this.mk('div', 'section');
    const logout = this.mk('button', 'btn danger', '退出登录');
    logout.setAttribute('data-action', 'logout');
    about.appendChild(logout);
    about.appendChild(this.mk('div', 'muted mt8', 'copyright JohnLi · JohnFlorr 联网完整版'));
    body.appendChild(about);
  }

  // ---------- 背包 ----------
  private renderBackpack(): void {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    if (!acc) return;
    const groups = new Map<string, { kind: PetalKind; tier: Tier; count: number }>();
    for (const p of acc.petals) {
      const k = `${p.kind}:${p.tier}`;
      const g = groups.get(k) || { kind: p.kind, tier: p.tier, count: 0 };
      g.count++;
      groups.set(k, g);
    }
    const sorted = Array.from(groups.values()).sort((a, b) => tierIndex(b.tier) - tierIndex(a.tier));
    if (sorted.length === 0) {
      body.appendChild(this.mk('div', 'muted', '背包是空的，去击杀怪物收集花瓣吧！'));
      return;
    }
    const grid = this.mk('div', 'grid cols-3');
    for (const g of sorted) {
      const def = PETALS[g.kind];
      const card = this.mk('div', 'item petal-card');
      card.draggable = true;
      card.style.setProperty('--rarity', TIER_META[g.tier].color);
      card.dataset.petalKind = g.kind;
      card.dataset.petalTier = g.tier;
      card.appendChild(this.mk('div', 'name', `${TIER_META[g.tier].name}·${def.name}`));
      card.appendChild(this.mk('div', 'sub', `持有 ${g.count} 个 · ${def.desc}`));
      const source = petalSourceText(g.kind, 2);
      card.appendChild(this.mk('div', 'tag-line', `${DAMAGE_TYPE_LABELS[petalDamageType(g.kind)]}标签 · ${source}`));
      const btn = this.mk('button', 'btn primary mt8', '点击/拖到槽位');
      btn.setAttribute('data-action', 'equip');
      btn.setAttribute('data-kind', g.kind);
      btn.setAttribute('data-tier', g.tier);
      card.appendChild(btn);
      card.addEventListener('dragstart', (e) => {
        e.preventDefault();
        if (!e.dataTransfer) return;
        e.dataTransfer.setData('application/x-johnflorr-petal', JSON.stringify({
          source: 'bag',
          kind: g.kind,
          tier: g.tier,
        }));
        e.dataTransfer.effectAllowed = 'copy';
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        this.root.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
      });
      grid.appendChild(card);
    }
    body.appendChild(grid);
  }

  private equip(kind: string, tier: string, targetSlot?: number, uid?: string): void {
    const acc = currentAccount();
    if (!acc) return;
    const tk = tier as Tier;
    const kd = kind as PetalKind;
    let idx = acc.petals.findIndex((p) => (
      (uid && p.uid === uid) || (!uid && p.kind === kd && p.tier === tk)
    ));
    if (idx < 0) {
      this.showToast('这个花瓣已经不在背包里了');
      this.sfx.playError();
      return;
    }
    let slot = typeof targetSlot === 'number' ? targetSlot : acc.loadout.findIndex((p) => p == null);
    if (slot < 0 || slot >= acc.loadout.length) {
      this.showToast('5 个槽位已满，先点击槽位卸下再装备');
      this.sfx.playError();
      return;
    }
    if (acc.loadout[slot]) {
      acc.petals.push(acc.loadout[slot] as PetalInstance);
    }
    acc.loadout[slot] = acc.petals.splice(idx, 1)[0];
    saveCurrentAccount(acc);
    this.sfx.playConfirm();
    this.renderBackpack();
    this.renderSlots(slot);
    this.broadcast('loadout-changed');
  }

  // ---------- 合成 ----------
  private renderCraft(): void {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    if (!acc) return;
    const groups = new Map<string, { kind: PetalKind; tier: Tier; count: number }>();
    for (const p of acc.petals) {
      const k = `${p.kind}:${p.tier}`;
      const g = groups.get(k) || { kind: p.kind, tier: p.tier, count: 0 };
      g.count++;
      groups.set(k, g);
    }
    const rows = Array.from(groups.values())
      .filter((g) => g.count >= CRAFT_COUNT && tierIndex(g.tier) < TIERS.length - 1)
      .sort((a, b) => tierIndex(a.tier) - tierIndex(b.tier));
    if (rows.length === 0) {
      body.appendChild(this.mk('div', 'muted', `没有可合成的花瓣（需要 ${CRAFT_COUNT} 个同等级同种类花瓣）`));
      return;
    }
    const grid = this.mk('div', 'grid cols-2');
    for (const g of rows) {
      const next = TIERS[tierIndex(g.tier) + 1];
      const rate = craftSuccessRate(g.tier);
      const card = this.mk('div', 'item');
      card.appendChild(this.mk('div', 'name', `${TIER_META[g.tier].name}·${PETALS[g.kind].name} → ${TIER_META[next].name}`));
      card.appendChild(this.mk('div', 'sub', `消耗 ${CRAFT_COUNT} 个 · 成功率 ${Math.round(rate * 100)}%`));
      const btn = this.mk('button', 'btn primary mt8', '合成');
      btn.setAttribute('data-action', 'craft');
      btn.setAttribute('data-kind', g.kind);
      btn.setAttribute('data-tier', g.tier);
      card.appendChild(btn);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  }

  private craft(kind: string, tier: string): void {
    const acc = currentAccount();
    if (!acc) return;
    const tk = tier as Tier;
    const k = kind as PetalKind;
    let removed = 0;
    acc.petals = acc.petals.filter((p) => {
      if (removed < CRAFT_COUNT && p.kind === k && p.tier === tk) {
        removed++;
        return false;
      }
      return true;
    });
    if (removed < CRAFT_COUNT) return;
    const next = TIERS[tierIndex(tk) + 1];
    const ok = Math.random() < craftSuccessRate(tk);
    if (ok) acc.petals.push({ kind: k, tier: next });
    saveCurrentAccount(acc);
    this.renderCraft();
    this.renderBackpack();
    this.showToast(ok ? `合成成功！获得 ${TIER_META[next].name}·${PETALS[k].name}` : '合成失败，材料已消耗');
  }

  // ---------- 配装方案 ----------
  private renderBuilds(): void {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    if (!acc) return;

    const currentLoadout = acc.loadout
      .filter(Boolean)
      .map((p) => `${TIER_META[p!.tier].name.slice(0, 1)}·${PETALS[p!.kind].name}`)
      .join(' / ') || '空槽位';
    const currentTalents = TALENTS
      .filter((t) => (acc.talents[t.id] || 0) > 0)
      .map((t) => `${t.name}${acc.talents[t.id]}`)
      .join(' / ') || '未加点';

    const saveBox = this.mk('div', 'item build-save-box');
    saveBox.appendChild(this.mk('div', 'section-title', '保存当前配装 + 天赋'));
    saveBox.appendChild(this.mk('div', 'sub', `当前花瓣：${currentLoadout}`));
    saveBox.appendChild(this.mk('div', 'sub', `当前天赋：${currentTalents}`));
    const row = this.mk('div', 'field-row mt8');
    const nameInput = this.mk('input', 'search') as HTMLInputElement;
    nameInput.id = 'jf-build-name';
    nameInput.maxLength = 24;
    nameInput.placeholder = '方案名，例如：挂机电击流';
    nameInput.value = `方案 ${acc.buildSchemes.length + 1}`;
    const saveBtn = this.mk('button', 'btn primary', '保存新方案');
    saveBtn.setAttribute('data-action', 'build-save');
    row.appendChild(nameInput);
    row.appendChild(saveBtn);
    saveBox.appendChild(row);
    body.appendChild(saveBox);

    const list = acc.buildSchemes || [];
    if (list.length === 0) {
      body.appendChild(this.mk('div', 'muted', '还没有方案。保存后可以一键切换花瓣槽和天赋加点。'));
      return;
    }

    for (const scheme of list) {
      const card = this.mk('div', 'item build-card');
      const head = this.mk('div', 'build-head');
      head.appendChild(this.mk('div', 'name', scheme.name));
      head.appendChild(this.mk('div', 'muted small', new Date(scheme.createdAt).toLocaleString('zh-CN')));
      card.appendChild(head);
      const petals = scheme.loadout
        .filter(Boolean)
        .map((p) => `${TIER_META[p!.tier].name.slice(0, 1)}·${PETALS[p!.kind].name}`)
        .join(' / ') || '空槽位';
      const talents = TALENTS
        .filter((t) => (scheme.talents[t.id] || 0) > 0)
        .map((t) => `${t.name}${scheme.talents[t.id]}`)
        .join(' / ') || '未加点';
      card.appendChild(this.mk('div', 'sub', `花瓣：${petals}`));
      card.appendChild(this.mk('div', 'sub', `天赋：${talents}`));
      const actions = this.mk('div', 'field-row mt8');
      const apply = this.mk('button', 'btn primary', '应用');
      apply.setAttribute('data-action', 'build-apply');
      apply.setAttribute('data-id', scheme.id);
      const overwrite = this.mk('button', 'btn', '覆盖保存');
      overwrite.setAttribute('data-action', 'build-overwrite');
      overwrite.setAttribute('data-id', scheme.id);
      const del = this.mk('button', 'btn danger-ghost', '删除');
      del.setAttribute('data-action', 'build-delete');
      del.setAttribute('data-id', scheme.id);
      actions.append(apply, overwrite, del);
      card.appendChild(actions);
      body.appendChild(card);
    }
  }

  private saveCurrentBuild(overwriteId?: string): void {
    const acc = currentAccount();
    if (!acc) return;
    const input = this.$<HTMLInputElement>('#jf-build-name');
    const name = input?.value.trim() || `方案 ${acc.buildSchemes.length + 1}`;
    try {
      saveBuildScheme(acc, name, overwriteId);
      saveCurrentAccount(acc);
      void pushAccountNow();
      this.sfx.playConfirm();
      this.showToast(overwriteId ? '方案已覆盖' : '方案已保存');
      this.renderBuilds();
    } catch (e) {
      this.sfx.playError();
      this.showToast(e instanceof Error ? e.message : '保存方案失败');
    }
  }

  private applyBuild(id: string): void {
    const acc = currentAccount();
    if (!acc) return;
    try {
      const result = applyBuildScheme(acc, id);
      if (!result.ok) {
        this.sfx.playError();
        this.showToast(result.error || '无法应用方案');
        return;
      }
      saveCurrentAccount(acc);
      void pushAccountNow();
      this.sfx.playConfirm();
      this.showToast(`已应用方案：${result.scheme?.name ?? ''}`);
      this.renderBuilds();
      this.renderSlots();
      this.renderBackpack();
      this.renderTalents();
      this.broadcast('loadout-changed');
      this.broadcast('account-refresh');
    } catch (e) {
      this.sfx.playError();
      this.showToast(e instanceof Error ? e.message : '应用方案失败');
    }
  }

  private deleteBuild(id: string): void {
    const acc = currentAccount();
    if (!acc) return;
    const scheme = acc.buildSchemes.find((s) => s.id === id);
    if (!scheme) return;
    if (!window.confirm(`确定删除方案「${scheme.name}」吗？当前装备不会被删除。`)) return;
    deleteBuildScheme(acc, id);
    saveCurrentAccount(acc);
    void pushAccountNow();
    this.sfx.playClick();
    this.renderBuilds();
    this.showToast('方案已删除');
  }

  // ---------- 训练场 ----------
  private renderTraining(): void {
    const body = this.body();
    body.replaceChildren();

    const intro = this.mk('div', 'item training-intro');
    intro.appendChild(this.mk('div', 'section-title', '克制表与训练场'));
    intro.appendChild(this.mk('div', 'sub', '靶子不会掉落、不加经验，也不会进入普通刷怪上限。用它确认伤害标签和命中飘字。'));
    const actions = this.mk('div', 'field-row mt8');
    const spawn = this.mk('button', 'btn primary', '在身边放 4 个靶子');
    spawn.setAttribute('data-action', 'training-spawn');
    const clear = this.mk('button', 'btn', '清空靶子');
    clear.setAttribute('data-action', 'training-clear');
    actions.append(spawn, clear);
    intro.appendChild(actions);
    body.appendChild(intro);

    const damageTypes: DamageType[] = ['physical', 'electric', 'poison'];
    const bodyTypes: BodyType[] = ['organic', 'mechanical', 'armored', 'aquatic'];
    const tableWrap = this.mk('div', 'table-wrap');
    const table = this.mk('table', 'matrix-table');
    const thead = this.mk('thead');
    const headRow = this.mk('tr');
    headRow.appendChild(this.mk('th', '', '伤害＼身体'));
    for (const b of bodyTypes) headRow.appendChild(this.mk('th', '', BODY_TYPE_LABELS[b]));
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = this.mk('tbody');
    for (const dt of damageTypes) {
      const tr = this.mk('tr');
      tr.appendChild(this.mk('th', '', DAMAGE_TYPE_LABELS[dt]));
      for (const bt of bodyTypes) {
        const value = DAMAGE_TYPE_MATRIX[dt][bt];
        const cell = this.mk('td', value >= 1.15 ? 'strong' : value <= 0.85 ? 'weak' : 'neutral', formatPercent(value, 0));
        cell.title = value >= 1.15 ? '克制：伤害提高' : value <= 0.85 ? '抵抗：伤害降低' : '普通倍率';
        tr.appendChild(cell);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    body.appendChild(tableWrap);

    const tags = this.mk('div', 'item');
    tags.appendChild(this.mk('div', 'section-title', '当前花瓣标签'));
    const acc = currentAccount();
    const equipped = acc?.loadout.filter(Boolean) ?? [];
    if (equipped.length === 0) {
      tags.appendChild(this.mk('div', 'muted', '还没有装备花瓣。'));
    } else {
      for (const p of equipped) {
        const def = PETALS[p!.kind];
        const line = this.mk('div', 'tag-line', `${def.name} · ${DAMAGE_TYPE_LABELS[petalDamageType(p!.kind)]} · ${petalSourceText(p!.kind, 1)}`);
        tags.appendChild(line);
      }
    }
    body.appendChild(tags);

    const note = this.mk('div', 'muted small', '数值为当前游戏内基础平衡；掉落概率来自现有掉落表权重，未计入运气、等级、保底或活动加成，不是官方概率。');
    body.appendChild(note);
  }

  // ---------- 天赋 ----------
  private renderTalents(): void {
    const body = this.body();
    body.replaceChildren();
    const acc = currentAccount();
    if (!acc) return;
    const spent = TALENTS.reduce((s, t) => s + (acc.talents[t.id] ?? 0), 0);
    const available = Math.max(0, (acc.level - 1) - spent);
    body.appendChild(this.mk('div', 'section-title', `可分配天赋点：${available}`));
    const grid = this.mk('div', 'grid cols-2');
    for (const t of TALENTS) {
      const cur = acc.talents[t.id] ?? 0;
      const card = this.mk('div', 'item');
      card.appendChild(this.mk('div', 'name', `${t.name} ${cur}/${t.max}`));
      card.appendChild(this.mk('div', 'sub', t.desc));
      const btn = this.mk('button', 'btn primary mt8', '加 1 点');
      btn.disabled = available <= 0 || cur >= t.max;
      btn.setAttribute('data-action', 'talent');
      btn.setAttribute('data-id', t.id);
      card.appendChild(btn);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  }

  private addTalent(id: string): void {
    const acc = currentAccount();
    if (!acc) return;
    const spent = TALENTS.reduce((s, t) => s + (acc.talents[t.id] ?? 0), 0);
    const available = (acc.level - 1) - spent;
    const def = TALENTS.find((t) => t.id === id);
    if (!def) return;
    if (available <= 0 || (acc.talents[id] ?? 0) >= def.max) return;
    acc.talents[id] = (acc.talents[id] ?? 0) + 1;
    saveCurrentAccount(acc);
    this.renderTalents();
    this.broadcast('account-refresh');
  }

  // ---------- 统一动作分发 ----------
  private dispatchAction(el: HTMLElement, e: Event): void {
    e.stopPropagation();
    const action = el.getAttribute('data-action');
    switch (action) {
      case 'buy': this.buyShop(el.getAttribute('data-kind') || '', el.getAttribute('data-tier') || ''); break;
      case 'equip': this.equip(el.getAttribute('data-kind') || '', el.getAttribute('data-tier') || ''); break;
      case 'craft': this.craft(el.getAttribute('data-kind') || '', el.getAttribute('data-tier') || ''); break;
      case 'talent': this.addTalent(el.getAttribute('data-id') || ''); break;
      case 'build-save': this.saveCurrentBuild(); break;
      case 'build-overwrite': this.saveCurrentBuild(el.getAttribute('data-id') || undefined); break;
      case 'build-apply': this.applyBuild(el.getAttribute('data-id') || ''); break;
      case 'build-delete': this.deleteBuild(el.getAttribute('data-id') || ''); break;
      case 'training-spawn':
        this.broadcast('training-spawn');
        this.showToast('靶子已放在身边，攻击它们查看克制提示');
        break;
      case 'training-clear':
        this.broadcast('training-clear');
        this.showToast('训练场靶子已清空');
        break;
      case 'logout': void this.logout(); break;
      case 'toggle-pref': this.togglePref(el.getAttribute('data-pref') || ''); break;
      case 'guild-leave': void this.leaveGuild(); break;
      case 'kick': void this.adminKick(el.getAttribute('data-user') || ''); break;
      case 'ban': void this.adminBan(el.getAttribute('data-user') || ''); break;
      case 'unban': void this.adminUnban(el.getAttribute('data-user') || ''); break;
      case 'redeem-del': void this.redeemDel(el.getAttribute('data-code') || ''); break;
      default: break;
    }
  }

  private togglePref(pref: string): void {
    const acc = currentAccount();
    if (!acc) return;
    if (pref === 'invertAttack') acc.invertAttack = !acc.invertAttack;
    else if (pref === 'invertDefense') acc.invertDefense = !acc.invertDefense;
    else if (pref === 'useWasd') acc.useWasd = !acc.useWasd;
    saveCurrentAccount(acc);
    this.renderSettings();
    this.broadcast('settings-changed');
  }

  private async leaveGuild(): Promise<void> {
    try {
      await apiGuildLeave();
      this.showToast('已离开公会');
      const acc = currentAccount();
      if (acc) { acc.guild = null; saveCurrentAccount(acc); }
      void this.renderGuild();
    } catch (e) {
      this.showToast(e instanceof ApiError ? e.message : '操作失败');
    }
  }

  private async adminKick(user: string): Promise<void> {
    try { await apiKick(user); this.showToast(`已踢出 ${user}`); void this.renderAdmin(); } catch (e) { this.showToast(e instanceof ApiError ? e.message : '操作失败'); }
  }
  private async adminBan(user: string): Promise<void> {
    try { await apiBan(user); this.showToast(`已永久封禁 ${user}`); void this.renderAdmin(); } catch (e) { this.showToast(e instanceof ApiError ? e.message : '操作失败'); }
  }
  private async adminUnban(user: string): Promise<void> {
    try { await apiUnban(user); this.showToast(`已解除封禁 ${user}`); void this.renderAdmin(); } catch (e) { this.showToast(e instanceof ApiError ? e.message : '操作失败'); }
  }
  private async redeemDel(code: string): Promise<void> {
    try { await apiRedeemAdmin('delete', undefined, code); this.showToast('已删除'); void this.renderAdmin(); } catch (e) { this.showToast(e instanceof ApiError ? e.message : '删除失败'); }
  }

  // ---------- 选图 ----------
  private renderMaps(): void {
    const container = this.$('#jf-maps');
    if (!container) return;
    container.replaceChildren();
    MAPS.forEach((m, i) => {
      const card = this.mk('div', 'map-card' + (m.locked ? ' locked' : ''));
      card.setAttribute('data-map', String(m.id));
      card.appendChild(this.mk('div', 'map-name', `${i + 1}. ${m.name}${m.locked ? '（开发中）' : ''}`));
      for (let d = 0; d < 3; d++) {
        const tag = ['地图特点', '推荐花瓣', '主要掉落'][d];
        card.appendChild(this.mk('div', 'map-desc', `${tag}：${m.desc[d]}`));
      }
      card.addEventListener('click', () => {
        if (m.locked) return;
        const acc = currentAccount();
        if (acc) {
          acc.lastMap = m.id;
          saveCurrentAccount(acc);
        }
        config.data.phase = 'playing';
      });
      container.appendChild(card);
    });
  }

  private onWindowKey(e: KeyboardEvent): void {
    const phase = config.data.phase;
    if (phase === 'login') {
      if (e.key === 'Enter') void this.doAuth('login');
    } else if (phase === 'mapselect') {
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        const map = MAPS[Number(e.key) - 1];
        if (map && !map.locked) {
          const acc = currentAccount();
          if (acc) {
            acc.lastMap = map.id;
            saveCurrentAccount(acc);
          }
          config.data.phase = 'playing';
        }
      } else if (e.key === 'Enter') {
        config.data.phase = 'playing';
      }
    }
  }

  // ---------- 小工具 ----------
  private mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
    const n = this.doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  private body(): HTMLElement {
    return this.$<HTMLElement>('#jf-modal-body') as HTMLElement;
  }

  private input(sel: string): string {
    return (this.$<HTMLInputElement>(sel)?.value ?? '').trim();
  }

  private setError(text: string): void {
    this.setText('#jf-login-error', text);
  }

  private showToast(text: string): void {
    const t = this.$('#jf-toast');
    if (!t) return;
    t.textContent = text;
    t.classList.remove('hidden');
    void t.offsetWidth;
    t.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      t.classList.remove('show');
      this.toastTimer = setTimeout(() => t.classList.add('hidden'), 300);
    }, 2600);
  }

  private showAcquireCard(kind: PetalKind, tier: Tier): void {
    const def = PETALS[kind];
    const rarity = TIER_META[tier];
    let card = this.doc.getElementById('jf-acquire') as HTMLDivElement | null;
    if (!card) {
      card = this.doc.createElement('div');
      card.id = 'jf-acquire';
      this.root.appendChild(card);
    }
    card.classList.remove('show');
    card.style.setProperty('--rarity', rarity.color);
    card.replaceChildren();

    const icon = this.mk('div', 'acquire-icon', def.name.slice(0, 1));
    icon.style.background = rarity.color;
    const text = this.mk('div', 'acquire-text');
    text.appendChild(this.mk('div', 'acquire-title', `获得 ${rarity.name}·${def.name}`));
    text.appendChild(this.mk('div', 'acquire-sub', def.desc));
    card.appendChild(icon);
    card.appendChild(text);
    void card.offsetWidth;
    card.classList.add('show');
    this.sfx.playConfirm(0.22);

    if (this.acquireTimer) clearTimeout(this.acquireTimer);
    this.acquireTimer = setTimeout(() => card?.classList.remove('show'), 1900);
  }

  private fmtTime(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}分${s.toString().padStart(2, '0')}秒`;
  }

  private bindHoldButton(sel: string, event: string): void {
    const set = (down: boolean) => this.broadcast(event, { down });
    this.on('pointerdown', sel, (el, e) => { e.preventDefault(); set(true); });
    this.on('pointerup', sel, () => set(false));
    this.on('pointercancel', sel, () => set(false));
    this.on('pointerleave', sel, () => set(false));
  }
}
