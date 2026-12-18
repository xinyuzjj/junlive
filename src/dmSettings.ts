/**
 * 弹幕设置（全局单例）。
 *
 * 单独抽出来是因为播放器要在两个地方用同一份设置：
 * - 普通平台：控制栏里的「弹」按钮
 * - YouTube（官方 iframe）：iframe 自带控件，没有自定义控制栏，
 *   要在画面角上浮一个「弹」按钮
 *
 * 存 localStorage，刷新/重启后仍在。
 */
import { ref, watch } from "vue";

export const dmOn = ref(localStorage.getItem("dm_on") !== "0");
export const dmOpacity = ref(Number(localStorage.getItem("dm_opacity") || 0.9));
export const dmSize = ref(Number(localStorage.getItem("dm_size") || 20));
export const dmSpeed = ref(Number(localStorage.getItem("dm_speed") || 9));
/** 显示区域：弹幕只占画面上方这一部分 */
export const dmArea = ref(Number(localStorage.getItem("dm_area") || 0.5));
/** 屏蔽规则：一条一个，存 localStorage 的 dm_block（换行分隔）；关键词或 /正则/i */
export const dmRules = ref<string[]>(loadRuleList());
/** 屏蔽总开关：临时关掉屏蔽不用清空词表 */
export const dmBlockOn = ref(localStorage.getItem("dm_block_on") !== "0");
/**
 * 弹幕颜色模式：
 *   auto   跟随平台（平台带什么色用什么色，默认）
 *   white  统一纯白
 *   custom 统一用 dmCustom 指定的颜色
 */
export const dmColorMode = ref(localStorage.getItem("dm_color_mode") || "auto");
/** 自定义颜色（mode = custom 时生效） */
export const dmCustom = ref(localStorage.getItem("dm_custom") || "#ffd400");

watch(
  [dmOn, dmOpacity, dmSize, dmSpeed, dmArea, dmRules, dmBlockOn, dmColorMode, dmCustom],
  () => {
    localStorage.setItem("dm_on", dmOn.value ? "1" : "0");
    localStorage.setItem("dm_opacity", String(dmOpacity.value));
    localStorage.setItem("dm_size", String(dmSize.value));
    localStorage.setItem("dm_speed", String(dmSpeed.value));
    localStorage.setItem("dm_area", String(dmArea.value));
    localStorage.setItem("dm_block", dmRules.value.join("\n"));
    localStorage.setItem("dm_block_on", dmBlockOn.value ? "1" : "0");
    localStorage.setItem("dm_color_mode", dmColorMode.value);
    localStorage.setItem("dm_custom", dmCustom.value);
  },
);

/**
 * 把屏蔽词输入编译成规则表（改词表才重建，弹幕高频路径不重复解析/编译）。
 * 分隔符：英文/中文逗号或换行；空格不算分隔（词里可能有空格）。
 *   /pattern/   正则（引号内的逗号不切分，如 /^哈{3,}$/）
 *   /pattern/i  忽略大小写正则（编译失败只跳过这一条，不影响其它规则）
 *   其余        纯子串匹配
 */
/**
 * 把旧版存的那串文本拆成规则数组。
 * 兼容旧格式：逗号/换行分隔；`/正则/` 里的逗号不切（如 /^哈{3,}$/）。
 */
function splitRawRules(v: string): string[] {
  const out: string[] = [];
  let buf = "";
  const flush = () => {
    const k = buf.trim();
    buf = "";
    if (k) out.push(k);
  };
  let i = 0;
  while (i < v.length) {
    const ch = v[i];
    if (ch === "/" && !buf.trim()) {
      let j = i + 1;
      while (j < v.length) {
        if (v[j] === "\\" && j + 1 < v.length) {
          j += 2;
          continue;
        }
        if (v[j] === "/") break;
        j++;
      }
      if (j < v.length && j > i + 1) {
        let k = j + 1;
        while (k < v.length && /[a-z]/.test(v[k])) k++;
        out.push(v.slice(i, k));
        buf = "";
        i = k;
        continue;
      }
    }
    if (ch === "," || ch === "，" || ch === "\n") {
      flush();
      i++;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function loadRuleList(): string[] {
  return splitRawRules(localStorage.getItem("dm_block") || "");
}

/** 加一条屏蔽规则（去重、去空白） */
export function addBlockRule(raw: string) {
  const t = raw.trim();
  if (!t || dmRules.value.includes(t)) return;
  dmRules.value = [...dmRules.value, t];
}

/** 删一条屏蔽规则 */
export function removeBlockRule(raw: string) {
  dmRules.value = dmRules.value.filter((r) => r !== raw);
}

export function clearBlockRules() {
  dmRules.value = [];
}

/** 这条规则是不是写坏的正则（界面标红用） */
export function isInvalidRule(raw: string): boolean {
  const m = /^\/(.+)\/([a-z]*)$/.exec(raw);
  if (!m) return false;
  try {
    new RegExp(m[1], m[2]);
    return false;
  } catch {
    return true;
  }
}

type BlockRule = string | RegExp;

/** 单条规则编译成匹配器：`/.../` 是正则（写错则 null），其余是子串 */
function compileRule(raw: string): BlockRule | null {
  const m = /^\/(.+)\/([a-z]*)$/.exec(raw);
  if (!m) return raw;
  try {
    return new RegExp(m[1], m[2].includes("i") ? "i" : "");
  } catch {
    return null; // 写错的正则跳过，不拖垮其它规则
  }
}

let compiled: BlockRule[] = [];
watch(
  dmRules,
  (list) => {
    compiled = list.map(compileRule).filter((r): r is BlockRule => r !== null);
  },
  { immediate: true, flush: "sync" },
);

/** 命中屏蔽词就不显示 */
export function isBlocked(text: string) {
  if (!dmBlockOn.value) return false;
  return compiled.some((r) => (typeof r === "string" ? text.includes(r) : r.test(text)));
}

/**
 * 太暗的颜色在视频上根本看不清，统一换成白色。
 *
 * 斗鱼的 `col` 有时是**索引值**（1/2/3）而不是 RGB，直接当颜色用会得到接近黑色，
 * 表现就是「黑色的弹幕」。这里用感知亮度（BT.601）兜一层，所有平台都受益。
 */
export function readable(color: string): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(color || "");
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (299 * r + 587 * g + 114 * b) / 1000 >= 60 ? color : "#ffffff";
}

/**
 * 一条弹幕最终显示的颜色。
 *   auto   用平台给的色（过暗兜底成白色）
 *   white  统一纯白
 *   custom 统一用自定义色
 */
export function dmPickColor(platformColor: string): string {
  if (dmColorMode.value === "white") return "#ffffff";
  if (dmColorMode.value === "custom") return dmCustom.value || "#ffffff";
  return readable(platformColor);
}

/** 颜色模式的可选项（设置页和播放器面板共用） */
export const DM_COLOR_MODES: { id: string; name: string }[] = [
  { id: "auto", name: "跟随平台" },
  { id: "white", name: "纯白" },
  { id: "custom", name: "自定义" },
];
