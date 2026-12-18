import { reactive, ref } from "vue";
import type { PlatformInfo, Room } from "./api";

export interface FollowItem {
  platform: string;
  room_id: string;
  streamer: string;
  avatar: string;
  added: number;
  /**
   * 在放录播（斗鱼视频轮播）。跟 live 一起持久化 —— 绿点表示真在直播、
   * 黄点表示房间在播但内容是录像，刷新出来之前顺序/颜色就是对的。
   */
  replay?: boolean;
  /**
   * 直播状态，**持久化**在关注记录里。
   *
   * 参考 DTV：不要在进页面时临时拉一次就丢 —— 那样刷新出来之前顺序是乱的。
   * 存下来后一进页面顺序就是对的，后台再刷新覆盖。
   *   LIVE    在播
   *   OFFLINE 未开播
   *   UNKNOWN 还没查到（拉失败也算，按 DTV 的规则不能当成「在播」）
   */
  live?: "LIVE" | "OFFLINE" | "UNKNOWN";
  /** 置顶：不受开播状态影响，永远排在最前面 */
  pinned?: boolean;
}

/** 置顶的排最前，其余按开播状态排 */
export function followRank(f: FollowItem): number {
  return (f.pinned ? -10 : 0) + liveRank(f.live);
}

/** 排序权重：在播最前，未知中间，未开播最后（和 DTV 一致） */
export function liveRank(s?: FollowItem["live"]): number {
  if (s === "LIVE") return 0;
  if (s === "UNKNOWN" || s === undefined) return 1;
  return 2;
}

/** 三档主题：跟随系统 / 浅色 / 深色 —— 对齐 Simple Live 的三选做法（非两态开关） */
export type ThemeMode = "system" | "light" | "dark";

/** 主题新键与旧键（旧键待迁移） */
const THEME_KEY = "junlive.theme";
const LEGACY_DARK_KEY = "junlive.dark";

/**
 * 系统是否偏好深色。由 main.ts 的 matchMedia 监听器写入。
 * 为什么用 ref 而不是每次现场读 window：theme="system" 时，系统切换要能
 * 触发依赖 store.dark 的组件（顶栏按钮图标）重渲染，读 window 不会建立响应式依赖。
 */
export const systemPrefersDark = ref(false);

/**
 * 读取主题并完成旧键迁移（一次性）：
 *   - junlive.theme 已是合法值 → 直接用
 *   - 否则回退读旧键 junlive.dark："1" → dark，"0" → light
 *   - 新旧都没有 → system（跟随系统，最不打扰）
 * 结果立即写回新键、删掉旧键，之后不再依赖旧键。
 */
function loadTheme(): ThemeMode {
  const v = localStorage.getItem(THEME_KEY);
  let t: ThemeMode;
  if (v === "system" || v === "light" || v === "dark") {
    t = v;
  } else {
    const old = localStorage.getItem(LEGACY_DARK_KEY);
    t = old === "1" ? "dark" : old === "0" ? "light" : "system";
  }
  localStorage.setItem(THEME_KEY, t);
  localStorage.removeItem(LEGACY_DARK_KEY);
  return t;
}

const FOLLOW_KEY = "junlive.follows";
/** 关注导出文件的格式标识与版本号（加可选字段不用升版本，破坏性变更才升） */
const FOLLOW_EXPORT_FORMAT = "junlive-follows";
const FOLLOW_EXPORT_VERSION = 1;
/** 平台导航栏偏好：隐藏哪些平台 + 自定义顺序（存平台 id 数组） */
const NAV_PREF_KEY = "junlive.navPrefs";
function loadNavPrefs(): { hidden: string[]; order: string[] } {
  try {
    const v = JSON.parse(localStorage.getItem(NAV_PREF_KEY) || "{}");
    return {
      hidden: Array.isArray(v.hidden) ? v.hidden.map(String) : [],
      order: Array.isArray(v.order) ? v.order.map(String) : [],
    };
  } catch {
    return { hidden: [], order: [] };
  }
}
/**
 * 原始数据备份键 —— 只在「读失败」时写。
 *
 * 为什么需要：localStorage 里的数据一旦解析失败，`loadFollows()` 返回空数组，
 * 用户之后随便做一次写操作（加关注/刷新状态）就会 `setItem(FOLLOW_KEY, "[]")`
 * **把原始内容永久覆盖掉**，之后谁都救不回来。
 * （WebView2 的 localStorage 在清缓存时同样会丢——这个坑已经实际踩过一次。）
 *
 * 所以读失败时先把原始字符串挪到备份键，后续写入不动它；
 * 等用户下次能正常读出来（或者手动恢复）再说。
 */
const FOLLOW_BACKUP_KEY = "junlive.follows.unreadable";

function loadFollows(): FollowItem[] {
  const raw = localStorage.getItem(FOLLOW_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as FollowItem[];
  } catch {
    // 解析失败：**绝不能丢掉原始数据**。
    // 存一份到备份键（只在没备份过时存，避免反复覆盖掉唯一一份能读的副本），
    // 然后返回空数组让界面正常显示「还没有关注」。
    if (!localStorage.getItem(FOLLOW_BACKUP_KEY)) {
      try {
        localStorage.setItem(FOLLOW_BACKUP_KEY, raw);
        console.warn(
          "[junlive] 关注列表解析失败，已把原始数据备份到 " +
            FOLLOW_BACKUP_KEY +
            "，请勿清除浏览器数据",
        );
      } catch {
        /* 存不下就算了，至少别覆盖原数据 */
      }
    }
    return [];
  }
}

/**
 * 写关注列表。
 *
 * 除了「清空关注」那一次（用户主动点的），其余写入都在这里做一层保护：
 * 如果之前解析失败过、主键里躺着一份读不出来的原始数据，
 * 就**不要**用内存里的（可能是空的）列表去覆盖它 ——
 * 那样等于把仅存的那份原始数据彻底销毁。
 * 这种情况下只更新备份键，主键原样留着，等用户/我们能恢复时再用。
 */
function saveFollows(list: FollowItem[], opts?: { force?: boolean }) {
  const json = JSON.stringify(list);
  if (!opts?.force && localStorage.getItem(FOLLOW_BACKUP_KEY)) {
    // 上次读失败过 —— 主键里那份（虽然读不出来）比内存里的更值得保留
    localStorage.setItem(FOLLOW_BACKUP_KEY, json);
    return;
  }
  localStorage.setItem(FOLLOW_KEY, json);
}

export const store = reactive({
  platforms: [] as PlatformInfo[],
  current: localStorage.getItem("junlive.platform") || "bilibili",
  follows: loadFollows(),

  /**
   * 每个平台上次浏览的版块（父分类 + 子分类）。
   *
   * 为什么放在 store：路由切换时 App.vue 的 `<router-view :key="$route.fullPath">`
   * 会把 Home 整个销毁重建，组件里的 activeParent 会被重置成第一个分类 ——
   * 表现就是「看完直播点返回，跳回平台首页，而不是刚才那个版块」。
   * 状态放这里，重建后就能恢复。
   */
  catSel: {} as Record<string, { parent: string; sub: string; subsub?: string }>,

  /** 平台导航栏偏好（持久化，键 junlive.navPrefs） */
  navHidden: loadNavPrefs().hidden,
  navOrder: loadNavPrefs().order,

  /** 导航栏实际显示的平台：隐藏的剔掉，按自定义顺序排（没排过的按原顺序兜底） */
  get navPlatforms(): PlatformInfo[] {
    const rank = (id: string) => {
      const i = this.navOrder.indexOf(id);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return this.platforms
      .filter((p) => !this.navHidden.includes(p.id))
      .map((p, i) => ({ p, i }))
      .sort((a, b) => rank(a.p.id) - rank(b.p.id) || a.i - b.i)
      .map((x) => x.p);
  },

  saveNavPrefs() {
    localStorage.setItem(
      NAV_PREF_KEY,
      JSON.stringify({ hidden: this.navHidden, order: this.navOrder }),
    );
  },

  setPlatformHidden(id: string, hidden: boolean) {
    // 不能把最后一个显示中的平台也关掉，否则导航栏空掉
    if (hidden && this.navPlatforms.every((p) => p.id === id)) return;
    this.navHidden = hidden
      ? [...new Set([...this.navHidden, id])]
      : this.navHidden.filter((x) => x !== id);
    this.saveNavPrefs();
    // 把当前平台藏起来时，落到第一个还显示的平台，否则导航栏没有选中项
    if (hidden && this.current === id) {
      const next = this.navPlatforms[0];
      if (next) this.setPlatform(next.id);
    }
  },

  /** 在导航栏里把某个平台上移/下移一格（-1 上移，+1 下移） */
  movePlatform(id: string, dir: -1 | 1) {
    // 先把当前显示顺序固化成数组，再交换相邻两项
    const ids = this.navPlatforms.map((p) => p.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    this.navOrder = ids;
    this.saveNavPrefs();
  },

  /**
   * 关注列表的滚动位置（首页侧栏 / 关注页各一份，单位像素）。
   *
   * 进直播间再返回时整个页面会被重建（router-view 的 :key），滚动位置丢了
   * 就会被弹回顶部 —— 关注几十个人的时候要找刚才那个很烦。放 store 里，
   * 重建后 onMounted 读回来即可；不用持久化，关掉应用从头开始无所谓。
   */
  homeSideScroll: 0,
  followPageScroll: 0,

  /**
   * 主题模式：跟随系统 / 浅色 / 深色。
   *
   * 为什么把状态放在 store 而不是组件里：顶栏按钮、启动时的主题应用、
   * 刷新后的恢复，三处都要读同一个值，放这里只有一份真相。
   * 持久化键 junlive.theme，启动时由 loadTheme() 完成旧键 junlive.dark 的迁移。
   * 注意：这里**只负责状态与持久化**，真正往 <html> 上挂 class 的动作交给
   * main.ts —— 保持 store 不直接碰 DOM，方便以后在别处复用。
   */
  theme: loadTheme(),

  /**
   * 兼容旧调用：当前是否"实际"处于深色。
   * Shell.vue 仍读 store.dark 决定按钮图标，此 getter 保证它无需改动即可工作：
   * theme=system 时跟随系统偏好（systemPrefersDark 由 main.ts 维护，可响应式更新）。
   */
  get dark(): boolean {
    if (this.theme === "dark") return true;
    if (this.theme === "light") return false;
    return systemPrefersDark.value;
  },

  /** 设置主题并持久化（切换立即由 main.ts 的 watch 应用到 <html>） */
  setTheme(t: ThemeMode) {
    this.theme = t;
    localStorage.setItem(THEME_KEY, t);
  },

  /**
   * 保留给 Shell.vue 顶栏按钮的旧入口，按 跟随系统 → 深色 → 浅色 → 循环。
   * 绝不能删除：对方 agent 的 Shell.vue 仍调用 store.toggleDark()，删了构建会挂。
   */
  toggleDark() {
    const next: ThemeMode =
      this.theme === "system"
        ? "dark"
        : this.theme === "dark"
          ? "light"
          : "system";
    this.setTheme(next);
  },

  setPlatform(id: string) {
    this.current = id;
    localStorage.setItem("junlive.platform", id);
  },

  /** 记住这个平台当前在看的版块，返回首页时用来恢复。 */
  setCatSel(platform: string, parent: string, sub: string, subsub = "") {
    this.catSel[platform] = { parent, sub, subsub };
  },

  isFollowed(platform: string, roomId: string) {
    return this.follows.some(
      (f) => f.platform === platform && f.room_id === roomId,
    );
  },

  toggleFollow(room: Room) {
    const i = this.follows.findIndex(
      (f) => f.platform === room.platform && f.room_id === room.room_id,
    );
    if (i >= 0) {
      this.follows.splice(i, 1);
    } else {
      this.follows.unshift({
        platform: room.platform,
        room_id: room.room_id,
        streamer: room.streamer,
        avatar: room.avatar,
        added: Date.now(),
        // 还没查过，先记 UNKNOWN（排序时排在「在播」之后）
        live: "UNKNOWN",
      });
    }
    saveFollows(this.follows);
  },

  /**
   * 写入某个关注主播的直播状态（同时落盘）。
   * 状态持久化后，下次进页面不用等异步就能排对顺序。
   */
  setFollowLive(
    platform: string,
    roomId: string,
    live: FollowItem["live"],
    replay = false,
  ) {
    const f = this.follows.find(
      (x) => x.platform === platform && x.room_id === roomId,
    );
    if (!f) return;
    // replay 要跟 live 一起判：只看 live 不变就 return 的话，
    // 房间从「直播」切成「录播」时黄点不会出现。
    if (f.live === live && !!f.replay === !!replay) return;
    f.live = live;
    f.replay = replay;
    saveFollows(this.follows);
  },

  /**
   * 导出关注列表：带格式/版本号信封，方便以后加字段、跨版本读。
   * 导入端同时兼容旧版直接导出数组的文件。
   */
  exportFollows(): string {
    return JSON.stringify(
      {
        format: FOLLOW_EXPORT_FORMAT,
        version: FOLLOW_EXPORT_VERSION,
        exported_at: new Date().toISOString(),
        counts: { follows: this.follows.length },
        follows: this.follows,
      },
      null,
      2,
    );
  },

  /**
   * 导入关注列表。接受新版信封或旧版裸数组；未知字段忽略，已关注的跳过。
   * `pinned` / `replay` 等字段原样保留。
   */
  importFollows(raw: string): { added: number; skipped: number; invalid: number } {
    const data = JSON.parse(raw);
    let arr: unknown;
    if (Array.isArray(data)) {
      arr = data;
    } else if (data && typeof data === "object") {
      const d = data as Record<string, unknown>;
      if (d.format !== undefined && d.format !== FOLLOW_EXPORT_FORMAT) {
        throw new Error("不是 JunLive 关注列表导出文件");
      }
      if (d.version !== undefined) {
        if (!Number.isInteger(d.version) || (d.version as number) < 1) {
          throw new Error("文件版本号无效");
        }
        if ((d.version as number) > FOLLOW_EXPORT_VERSION) {
          throw new Error("文件来自更新版本的 JunLive，请先升级应用");
        }
      }
      arr = d.follows;
    }
    if (!Array.isArray(arr)) throw new Error("文件格式不对：需要关注列表导出的 JSON");
    let added = 0;
    let skipped = 0;
    let invalid = 0;
    for (const item of arr) {
      const platform = typeof item?.platform === "string" ? item.platform.trim() : "";
      const roomId =
        typeof item?.room_id === "string" || typeof item?.room_id === "number"
          ? String(item.room_id).trim()
          : "";
      if (!platform || !roomId) {
        invalid++;
        continue;
      }
      if (this.isFollowed(platform, roomId)) {
        skipped++;
        continue;
      }
      const live = item.live === "LIVE" || item.live === "OFFLINE" ? item.live : "UNKNOWN";
      this.follows.push({
        platform,
        room_id: roomId,
        streamer: typeof item.streamer === "string" ? item.streamer : "",
        avatar: typeof item.avatar === "string" ? item.avatar : "",
        added: typeof item.added === "number" ? item.added : Date.now(),
        live,
        ...(item.pinned ? { pinned: true } : {}),
        ...(item.replay ? { replay: true } : {}),
      });
      added++;
    }
    if (added) saveFollows(this.follows, { force: true });
    return { added, skipped, invalid };
  },

  /** 清空关注列表（设置页的「数据管理」用） */
  clearFollows() {
    this.follows.splice(0, this.follows.length);
    saveFollows([], { force: true });
  },

  /** 置顶 / 取消置顶某个关注 */
  togglePin(platform: string, roomId: string) {
    const f = this.follows.find(
      (x) => x.platform === platform && x.room_id === roomId,
    );
    if (!f) return;
    f.pinned = !f.pinned;
    saveFollows(this.follows);
  },

  /** 顺带更新头像/昵称（关注时可能是空的，或平台换了头像） */
  setFollowInfo(platform: string, roomId: string, streamer: string, avatar: string) {
    const f = this.follows.find(
      (x) => x.platform === platform && x.room_id === roomId,
    );
    if (!f) return;
    let changed = false;
    if (avatar && f.avatar !== avatar) {
      f.avatar = avatar;
      changed = true;
    }
    if (streamer && f.streamer !== streamer) {
      f.streamer = streamer;
      changed = true;
    }
    if (changed) saveFollows(this.follows);
  },

  platformName(id: string) {
    return this.platforms.find((p) => p.id === id)?.name || id;
  },

  platformColor(id: string) {
    return this.platforms.find((p) => p.id === id)?.color || "#888";
  },
});
