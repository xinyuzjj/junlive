<script setup lang="ts">
/**
 * 设置页。
 *
 * 原则：**只留真正会写进后端 / 影响行为的设置**。
 * 之前这里有三张纯展示的卡片（本地流代理端口、支持平台表、致谢说明），
 * 既不可操作也不影响任何行为，已删除。
 *
 * 现在六组：
 *   1. 代理        —— 海外平台（YouTube / Twitch / SOOP）走这里
 *   2. 弹幕        —— 全局默认，改完立刻生效（和播放器里的「弹」按钮同一份数据）
 *   3. 账号 Cookie —— YouTube（含一键登录）、B站（弹幕风控用）
 *   4. 数据管理    —— 清空关注 / 清空 Cookie
 *   5. 关于        —— 版本号 / 项目链接
 *   6. 软件更新    —— 检查 / 下载 / 重启生效
 */
import { computed, onMounted, onUnmounted, ref } from "vue";
import QRCode from "qrcode";
import { useRouter } from "vue-router";
import {
  bilibiliQrPoll,
  bilibiliQrStart,
  getBilibiliCookie,
  getProxySetting,
  getYoutubeCookie,
  setBilibiliCookie,
  setProxySetting,
  setYoutubeCookie,
  youtubeLogin,
} from "../api";
import { store } from "../store";
import { trayMin } from "../trayMode";
import { soopMode } from "../soopMode";
import {
  checkUpdate,
  downloadUpdate,
  restartApp,
  updateError,
  updateNotes,
  updateProgress,
  updateState,
  newVersion,
} from "../updater";
import { appVersion, loadVersion } from "../version";
import {
  DM_COLOR_MODES,
  dmArea,
  dmBlockOn,
  dmColorMode,
  dmCustom,
  dmOn,
  dmOpacity,
  dmSize,
  dmSpeed,
  clearBlockRules,
} from "../dmSettings";
import DmBlockEditor from "../components/DmBlockEditor.vue";

const router = useRouter();

/** SOOP 三种播放方式：标题 + 一句话取舍，渲染成卡片式单选 */
const SOOP_OPTS = [
  {
    id: "native",
    t: "自建流",
    d: "画质四档可选（1080p / 720p / 540p / 360p），弹幕由本软件接入，界面完全可控。",
  },
  {
    id: "embed",
    t: "官方播放器",
    d: "最干净 —— 铺满画面、没有官网导航和聊天区；但官方把画质调节删掉了，画质由官方自动决定。",
  },
  {
    id: "official",
    t: "官方完整播放页",
    d: "画质菜单是官方的、能选到 1080p，代价是会带出 SOOP 整套网站界面。",
  },
] as const;

/** 预览用的颜色（auto 模式平台各不同，给个中性示意） */
const previewColor = computed(() => {
  if (dmColorMode.value === "white") return "#ffffff";
  if (dmColorMode.value === "custom") return dmCustom.value || "#ffffff";
  return "#7ec8ff";
});

/* ---------------- 代理 ---------------- */
const proxy = ref("");
const proxyMsg = ref("");
/** 当前是否配了代理（留空 = 跟随系统代理） */
const proxyOn = computed(() => !!proxy.value.trim());

async function saveProxy() {
  await setProxySetting(proxy.value.trim() || null);
  proxy.value = (await getProxySetting()) || "";
  proxyMsg.value = proxyOn.value
    ? "已保存，海外平台即刻生效"
    : "已清空，将自动使用系统代理";
  setTimeout(() => (proxyMsg.value = ""), 3000);
}

async function autoProxy() {
  await setProxySetting(null);
  proxy.value = (await getProxySetting()) || "";
  proxyMsg.value = proxy.value
    ? `已探测到系统代理：${proxy.value}`
    : "没有探测到系统代理（国内平台不受影响，海外平台需手动填）";
  setTimeout(() => (proxyMsg.value = ""), 4500);
}

/* ---------------- 弹幕 ---------------- */
/** 和播放器共用同一份设置，改完立刻生效（dmSettings 里的 watch 已落盘） */
const dmMsg = ref("");
function resetDm() {
  dmOn.value = true;
  dmOpacity.value = 0.9;
  dmSize.value = 20;
  dmSpeed.value = 9;
  dmArea.value = 0.5;
  clearBlockRules();
  dmBlockOn.value = true;
  dmColorMode.value = "auto";
  dmCustom.value = "#ffd400";
  dmMsg.value = "已恢复默认";
  setTimeout(() => (dmMsg.value = ""), 2500);
}

/* ---------------- Cookie ---------------- */
const ytCookie = ref("");
const ytMsg = ref("");
const ytLogging = ref(false);
const biliCookie = ref("");
const biliMsg = ref("");

onMounted(async () => {
  void loadVersion();
  proxy.value = (await getProxySetting()) || "";
  ytCookie.value = (await getYoutubeCookie()) || "";
  biliCookie.value = (await getBilibiliCookie()) || "";
});

async function loginYt() {
  ytLogging.value = true;
  ytMsg.value = "";
  try {
    ytMsg.value = await youtubeLogin();
    ytCookie.value = (await getYoutubeCookie()) || "";
  } catch (e) {
    ytMsg.value = `登录未完成：${e}`;
  } finally {
    ytLogging.value = false;
  }
}

async function saveYt() {
  await setYoutubeCookie(ytCookie.value.trim() || null);
  ytCookie.value = (await getYoutubeCookie()) || "";
  ytMsg.value = ytCookie.value ? "已保存" : "已清空";
  setTimeout(() => (ytMsg.value = ""), 3000);
}

async function saveBili() {
  await setBilibiliCookie(biliCookie.value.trim() || null);
  biliCookie.value = (await getBilibiliCookie()) || "";
  // 同时落一份到 localStorage：后端只存内存，重启后由 main.ts 推回去
  localStorage.setItem("junlive.biliCookie", biliCookie.value);
  biliMsg.value = biliCookie.value
    ? "已保存，进入直播间会重连弹幕"
    : "已清空，恢复匿名访问";
  setTimeout(() => (biliMsg.value = ""), 3000);
}

/* ---------------- B站扫码登录 ---------------- */
const biliQr = ref("");
const biliQrKey = ref("");
let biliTimer: number | undefined;

async function startBiliQr() {
  biliMsg.value = "";
  stopBiliQr();
  try {
    const r = await bilibiliQrStart();
    biliQrKey.value = r.key;
    biliQr.value = await QRCode.toDataURL(r.url, { margin: 1, width: 200 });
    biliMsg.value = "用 B站 App 扫一扫";
    setTimeout(pollBili, 2000);
  } catch (e) {
    biliMsg.value = `获取二维码失败：${e}`;
  }
}

async function pollBili() {
  if (!biliQrKey.value) return;
  try {
    const r = await bilibiliQrPoll(biliQrKey.value);
    if (r.code === 0 && r.cookie) {
      biliQrKey.value = "";
      biliQr.value = "";
      biliCookie.value = r.cookie;
      localStorage.setItem("junlive.biliCookie", r.cookie);
      biliMsg.value = "登录成功，进直播间可看原画";
      return;
    }
    if (r.code === 86038) {
      stopBiliQr();
      biliMsg.value = "二维码已过期，请重新点扫码登录";
      return;
    }
    if (r.code === 86090) biliMsg.value = "已扫码，请在手机上确认";
  } catch {
    // 网络抖一下没关系，下一轮继续
  }
  biliTimer = window.setTimeout(pollBili, 2000);
}

function stopBiliQr() {
  clearTimeout(biliTimer);
  biliQrKey.value = "";
  biliQr.value = "";
}

onUnmounted(() => clearTimeout(biliTimer));

/* ---------------- 数据管理 ---------------- */
const dataMsg = ref("");
function clearFollows() {
  const n = store.follows.length;
  if (!n) {
    dataMsg.value = "关注列表已经是空的";
  } else {
    store.clearFollows();
    dataMsg.value = `已清空 ${n} 个关注`;
  }
  setTimeout(() => (dataMsg.value = ""), 3000);
}

/** B站退出登录：清后端内存 + 清 localStorage（否则重启会被 main.ts 推回去） */
async function logoutBili() {
  await setBilibiliCookie(null);
  biliCookie.value = "";
  localStorage.removeItem("junlive.biliCookie");
  biliMsg.value = "已退出 B站登录";
  setTimeout(() => (biliMsg.value = ""), 3000);
}

async function clearCookies() {
  await setYoutubeCookie(null);
  await setBilibiliCookie(null);
  ytCookie.value = "";
  biliCookie.value = "";
  localStorage.removeItem("junlive.biliCookie");
  dataMsg.value = "已清空 YouTube 和 B站 Cookie";
  setTimeout(() => (dataMsg.value = ""), 3000);
}
</script>

<template>
  <div class="settings">
    <h2>设置</h2>

    <!-- 1. 代理 -->
    <section class="card">
      <div class="card-title">
        代理
        <span class="chip" :class="{ on: proxyOn }">
          {{ proxyOn ? "已配置" : "跟随系统" }}
        </span>
      </div>
      <p class="hint">
        国内平台（B站 / 斗鱼 / 虎牙 / 抖音）直连，不走代理。<br />
        海外平台（YouTube / Twitch / SOOP）走这里配置的代理；留空表示自动使用系统代理。
      </p>
      <div class="row">
        <input v-model="proxy" placeholder="http://127.0.0.1:7897" />
        <button class="primary" @click="saveProxy">保存</button>
        <button @click="autoProxy">自动探测</button>
      </div>
      <div v-if="proxyMsg" class="ok">{{ proxyMsg }}</div>
    </section>

    <!-- 2. SOOP 播放方式 -->
    <section class="card">
      <div class="card-title">
        SOOP 播放方式
        <span class="chip" :class="{ on: soopMode === 'native' }">
          {{ soopMode === "native" ? "自建流" : soopMode === "embed" ? "官方播放器" : "官方完整页" }}
        </span>
      </div>
      <p class="hint">
        SOOP 官方没给一个「又干净、画质又能调」的选项，三种方式各有取舍，所以交给你选。切换后重新进入 SOOP 房间生效。
      </p>
      <div class="opts">
        <label v-for="m in SOOP_OPTS" :key="m.id" class="opt" :class="{ on: soopMode === m.id }">
          <input v-model="soopMode" type="radio" :value="m.id" />
          <span class="opt-t">{{ m.t }}</span>
          <span class="opt-d">{{ m.d }}</span>
        </label>
      </div>
    </section>

    <!-- 3. 窗口（仅桌面端有意义，移动端照常显示开关但不生效） -->
    <section class="card">
      <div class="card-title">窗口</div>
      <label class="sw">
        <input v-model="trayMin" type="checkbox" />
        <span>关闭窗口时可缩到系统托盘</span>
      </label>
      <p class="hint">
        最小化始终缩到任务栏，不会进托盘。开启此项后，点关闭按钮会弹窗问「缩到托盘」还是「直接退出」；彻底退出选「直接退出」或右键托盘图标选「退出」。关闭此项则关闭窗口即直接退出。
      </p>
    </section>

    <!-- 4. 弹幕 -->
    <section class="card">
      <div class="card-title">弹幕</div>
      <p class="hint">
        全局默认值，进任何直播间都生效；播放器控制栏里的「弹」按钮改的是同一份设置。
      </p>

      <label class="sw">
        <input v-model="dmOn" type="checkbox" />
        <span>显示弹幕</span>
      </label>

      <div class="slider" :class="{ dim: !dmOn }">
        <label>
          <span class="k">不透明度</span>
          <input v-model.number="dmOpacity" type="range" min="0.2" max="1" step="0.05" />
          <span class="v">{{ Math.round(dmOpacity * 100) }}%</span>
        </label>
        <label>
          <span class="k">颜色</span>
          <span class="colwrap">
            <select v-model="dmColorMode">
              <option v-for="m in DM_COLOR_MODES" :key="m.id" :value="m.id">
                {{ m.name }}
              </option>
            </select>
            <input
              v-if="dmColorMode === 'custom'"
              v-model="dmCustom"
              class="pick"
              type="color"
              title="选择弹幕颜色"
            />
            <span class="pv" :style="{ color: previewColor }">弹幕效果</span>
          </span>
        </label>
        <label>
          <span class="k">字号</span>
          <input v-model.number="dmSize" type="range" min="12" max="36" step="1" />
          <span class="v">{{ dmSize }}px</span>
        </label>
        <label>
          <span class="k">速度</span>
          <input v-model.number="dmSpeed" type="range" min="4" max="20" step="1" />
          <span class="v">{{ dmSpeed }}s</span>
        </label>
        <label>
          <span class="k">显示区域</span>
          <input v-model.number="dmArea" type="range" min="0.2" max="1" step="0.05" />
          <span class="v">上方 {{ Math.round(dmArea * 100) }}%</span>
        </label>
      </div>

      <DmBlockEditor />
      <div class="row" style="margin-top: 10px">
        <button @click="resetDm">恢复默认</button>
      </div>
      <div v-if="dmMsg" class="ok">{{ dmMsg }}</div>
    </section>

    <!-- 2.5 平台导航栏 -->
    <section class="card">
      <div class="card-title">平台导航栏</div>
      <p class="hint">
        关掉的平台不出现在顶部导航栏；上下箭头调整顺序（至少留一个）。
      </p>
      <div v-for="p in store.platforms" :key="p.id" class="plat-row">
        <span class="plat-dot" :style="{ background: p.color }"></span>
        <span class="plat-name">{{ p.name }}</span>
        <button
          :disabled="
            store.navHidden.includes(p.id) ||
            store.navPlatforms[0]?.id === p.id
          "
          title="上移"
          @click="store.movePlatform(p.id, -1)"
        >
          ↑
        </button>
        <button
          :disabled="
            store.navHidden.includes(p.id) ||
            store.navPlatforms[store.navPlatforms.length - 1]?.id === p.id
          "
          title="下移"
          @click="store.movePlatform(p.id, 1)"
        >
          ↓
        </button>
        <label class="plat-show">
          <input
            type="checkbox"
            :checked="!store.navHidden.includes(p.id)"
            @change="
              store.setPlatformHidden(
                p.id,
                !($event.target as HTMLInputElement).checked,
              )
            "
          />
          显示
        </label>
      </div>
    </section>

    <!-- 3. 账号 Cookie -->
    <section class="card">
      <div class="card-title">账号 Cookie</div>

      <div class="sub">
        <div class="sub-head">
          <span>YouTube</span>
          <span class="chip" :class="{ on: !!ytCookie }">
            {{ ytCookie ? "已登录" : "未登录" }}
          </span>
        </div>
        <p class="hint">
          弹幕（live_chat）需要它；经常提示「确认你不是机器人」时也靠它。推荐直接点下面的登录窗口。
        </p>
        <div class="row">
          <input v-model="ytCookie" placeholder="粘贴 YouTube Cookie（可留空）" />
          <button class="primary" @click="saveYt">保存</button>
        </div>
        <div class="row" style="margin-top: 8px">
          <button :disabled="ytLogging" @click="loginYt">
            {{
              ytLogging
                ? "等待登录中…（登录后窗口自动关闭）"
                : "打开 YouTube 登录窗口"
            }}
          </button>
        </div>
        <div v-if="ytMsg" class="ok">{{ ytMsg }}</div>
      </div>

      <div class="sub">
        <div class="sub-head">
          <span>B站</span>
          <span class="chip" :class="{ on: !!biliCookie }">
            {{ biliCookie ? "已登录" : "未登录" }}
          </span>
        </div>
        <p class="hint">
          不登录也能看弹幕（画质上限超清）；扫码登录后画质可到「原画」。Cookie 只保存在本机。
        </p>
        <div class="row">
          <input v-model="biliCookie" placeholder="粘贴 B站 Cookie（可留空）" />
          <button class="primary" @click="saveBili">保存</button>
        </div>
        <div class="row" style="margin-top: 8px">
          <button @click="startBiliQr">扫码登录（可看原画）</button>
          <button v-if="biliCookie" class="danger" @click="logoutBili">退出登录</button>
        </div>
        <div v-if="biliQr" class="bili-qr">
          <img :src="biliQr" alt="B站登录二维码" />
          <span>用 B站手机客户端扫码</span>
        </div>
        <div v-if="biliMsg" class="ok">{{ biliMsg }}</div>
      </div>
    </section>

    <!-- 6. 软件更新 -->
    <section class="card">
      <div class="card-title">软件更新</div>

      <!-- 待下载 -->
      <template v-if="updateState === 'available'">
        <p class="hint">
          发现新版本 <b>v{{ newVersion }}</b>
          <span v-if="appVersion === newVersion">（当前已是此版本）</span>
        </p>
        <div v-if="updateNotes" class="notes">{{ updateNotes }}</div>
        <div class="row">
          <button class="primary" @click="downloadUpdate">下载更新</button>
          <button @click="checkUpdate(false)">重新检查</button>
        </div>
      </template>

      <!-- 下载中 -->
      <template v-else-if="updateState === 'downloading'">
        <p class="hint">正在下载 v{{ newVersion }}…（下载完会提示重启，不影响当前观看）</p>
        <div class="bar"><i :style="{ width: updateProgress + '%' }"></i></div>
      </template>

      <!-- 已下载，等重启 -->
      <template v-else-if="updateState === 'ready'">
        <p class="hint">v{{ newVersion }} 已下载完成，重启后生效。</p>
        <div class="row">
          <button class="primary" @click="restartApp">立即重启</button>
          <button @click="updateState = 'available'">稍后</button>
        </div>
      </template>

      <!-- 检查中 -->
      <template v-else-if="updateState === 'checking'">
        <p class="hint">正在检查更新…</p>
      </template>

      <!-- 已是最新 -->
      <template v-else-if="updateState === 'latest'">
        <p class="hint">已是最新版本（v{{ appVersion }}）。</p>
        <div class="row">
          <button @click="checkUpdate(false)">重新检查</button>
        </div>
      </template>

      <!-- 出错 -->
      <template v-else-if="updateState === 'error'">
        <p class="hint err-text">检查更新失败：{{ updateError }}</p>
        <div class="row">
          <button @click="checkUpdate(false)">重试</button>
        </div>
      </template>

      <!-- 初始 -->
      <template v-else>
        <p class="hint">
          应用会自动检查新版本，下载完成后由你决定何时重启。
        </p>
        <div class="row">
          <button @click="checkUpdate(false)">检查更新</button>
        </div>
      </template>
    </section>
    <!-- 4. 数据管理 -->
    <section class="card">
      <div class="card-title">数据管理</div>
      <p class="hint">清理本地保存的数据，不可撤销。</p>
      <div class="row">
        <button class="danger" @click="clearFollows">
          清空关注列表（{{ store.follows.length }}）
        </button>
        <button class="danger" @click="clearCookies">清空全部 Cookie</button>
      </div>
      <div v-if="dataMsg" class="ok">{{ dataMsg }}</div>
    </section>

    <!-- 5. 关于 -->
    <section class="card about">
      <div class="about-main">
        <b>JunLive</b> v{{ appVersion }} · Tauri 2 + Vue 3 · 本地流代理 + 自建弹幕
      </div>
      <div class="dim">仅供个人学习交流，请遵守各平台的服务条款。</div>
      <div class="row">
        <button @click="router.push('/about')">项目介绍 / GitHub</button>
      </div>
    </section>

  </div>
</template>

<style scoped>
.settings {
  height: 100%;
  overflow-y: auto;
  padding: 20px 24px 48px;
  max-width: 1080px;
  margin: 0 auto;
}
h2 {
  margin: 0 0 18px;
  font-size: 20px;
}
.card {
  background: var(--bg-2);
  border: 1px solid transparent;
  border-radius: 14px;
  padding: 16px 18px;
  margin-bottom: 14px;
  box-shadow: var(--shadow-sm), var(--ring);
}
.card-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 15px;
  font-weight: 600;
  margin-bottom: 10px;
}
/* 标题前的品牌色小竖条：扫一眼就能分出是哪一组 */
.card-title::before {
  content: "";
  width: 3px;
  height: 15px;
  border-radius: 2px;
  background: var(--brand);
  flex: none;
}
.card-title .chip {
  margin-left: auto;
}
.chip {
  font-size: 11.5px;
  font-weight: 500;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--chip);
  color: var(--fg-dim);
}
.chip.on {
  background: rgba(0, 200, 83, 0.12);
  color: var(--green);
}
.hint {
  color: var(--fg-dim);
  font-size: 12.5px;
  line-height: 1.75;
  margin: 0 0 12px;
  max-width: 78ch;
}
.hint b {
  color: var(--fg-2);
  font-weight: 600;
}
.row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.row input {
  flex: 1;
  min-width: 220px;
  max-width: 420px;
}
.ok {
  margin-top: 10px;
  color: var(--green);
  font-size: 12.5px;
}
.hint code {
  background: var(--chip);
  border-radius: 4px;
  padding: 1px 5px;
  font-family: Consolas, monospace;
  font-size: 11.5px;
}

/* 软件更新 */
.err-text {
  color: var(--danger);
}
/* 更新说明：等宽可滚，版本说明长了不至于把卡片撑爆 */
.notes {
  background: var(--chip);
  border-radius: 6px;
  padding: 8px 10px;
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--fg-dim);
  white-space: pre-wrap;
  max-height: 160px;
  overflow: auto;
}
/* 下载进度条 */
.bar {
  height: 6px;
  border-radius: 3px;
  background: var(--chip);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width 0.2s;
}

/* SOOP 三选一：卡片式单选，选项名和取舍写在一起 */
.opts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 10px;
}
.opt {
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: 10px;
  align-items: start;
  padding: 12px 14px;
  border: 1px solid var(--border-2);
  border-radius: 12px;
  cursor: pointer;
  transition:
    border-color 0.15s,
    background 0.15s;
}
.opt:hover {
  border-color: var(--brand);
}
.opt.on {
  border-color: var(--brand);
  background: var(--brand-soft);
}
.opt input {
  appearance: auto;
  width: 16px;
  height: 16px;
  margin: 2px 0 0;
  padding: 0;
  border: none;
  background: none;
  accent-color: var(--brand);
}
.opt-t {
  font-size: 13.5px;
  font-weight: 600;
}
.opt-d {
  grid-column: 2;
  margin-top: 4px;
  color: var(--fg-dim);
  font-size: 12px;
  line-height: 1.6;
}

/* 弹幕 */
.sw {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  margin-bottom: 12px;
  cursor: pointer;
  user-select: none;
}
/* 开关：把原生 checkbox 画成拨杆（弹幕开关、平台显示共用） */
.sw input,
.plat-show input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  flex: none;
  width: 34px;
  height: 20px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: var(--border-2);
  cursor: pointer;
  transition: background 0.15s;
}
.sw input::after,
.plat-show input::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  transition: transform 0.15s;
}
.sw input:checked,
.plat-show input:checked {
  background: var(--brand);
}
.sw input:checked::after,
.plat-show input:checked::after {
  transform: translateX(14px);
}
/* 滑杆组：浅底内嵌成一块，每行一条分隔线 */
.slider {
  display: flex;
  flex-direction: column;
  background: var(--bg);
  border-radius: 12px;
  padding: 2px 14px;
  transition: opacity 0.15s;
}
.slider label {
  padding: 9px 0;
}
.slider label + label {
  border-top: 1px solid var(--border);
}
.slider.dim {
  opacity: 0.4;
  pointer-events: none;
}
.slider label {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
}
.slider .k {
  width: 76px;
  color: var(--fg-2);
  flex: none;
}
.slider input[type="range"] {
  flex: 1;
  max-width: 320px;
  accent-color: var(--accent);
}
.slider .v {
  width: 76px;
  color: var(--fg-2);
  text-align: right;
  font-variant-numeric: tabular-nums;
  flex: none;
}
/* 颜色：模式下拉 + 自定义色块 + 实时预览 */
.slider .colwrap {
  display: flex;
  align-items: center;
  gap: 10px;
}
.slider select {
  background: var(--chip);
  border: 1px solid var(--border-2);
  color: var(--fg);
  border-radius: 6px;
  font-size: 12.5px;
  padding: 3px 6px;
}
.slider .pick {
  width: 30px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--border-2);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}
.slider .pick::-webkit-color-swatch-wrapper {
  padding: 2px;
}
.slider .pick::-webkit-color-swatch {
  border: none;
  border-radius: 4px;
}
/* 弹幕是压在视频上的，所以预览也给深底，颜色才看得出来 */
.slider .pv {
  padding: 3px 12px;
  border-radius: 6px;
  background: #16181c;
  font-weight: 600;
  font-size: 12.5px;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
}

/* 下拉框旁边的普通说明文字（**不要**用 .pv —— 那是给深色背景上的弹幕预览用的，
   放到浅色的设置页上会变成黑底黑字，完全看不清） */
.slider .tip {
  color: var(--fg-dim);
  font-size: 12.5px;
}

/* Cookie 子块 */
.sub + .sub {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}
.sub-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 6px;
}

/* 平台导航栏设置 */
.plat-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 10px;
  font-size: 13px;
  transition: background 0.12s;
}
.plat-row:hover {
  background: var(--bg);
}
.plat-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.plat-name {
  flex: 1;
  min-width: 0;
}
.plat-row button {
  width: 28px;
  height: 26px;
  padding: 0;
  font-size: 12px;
}
.plat-show {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--fg-2);
  cursor: pointer;
  user-select: none;
}
.bili-qr {
  margin-top: 12px;
  display: inline-flex;
  align-items: center;
  gap: 14px;
  padding: 12px;
  border-radius: 12px;
  background: var(--bg);
  font-size: 12.5px;
  color: var(--fg-2);
}
.bili-qr img {
  width: 168px;
  height: 168px;
  background: #fff;
  border-radius: 8px;
  padding: 6px;
}

/* 数据管理：不可撤销的操作单独标红 */
.danger {
  color: var(--danger);
}
.danger:hover {
  background: rgba(245, 63, 63, 0.1);
  color: var(--danger);
}

/* 关于：页脚卡片 */
.about {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--fg-2);
}
.about .dim {
  color: var(--fg-dim);
  font-size: 12px;
}
.about .row {
  margin-top: 6px;
}
</style>
