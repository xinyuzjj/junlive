<script setup lang="ts">
import { useRouter } from "vue-router";
import { computed, nextTick, onMounted, ref } from "vue";
import { store, followRank } from "../store";
import { avatarUrl, getRoom } from "../api";
import { exportFollowsFile, importFollowsFile, importMessage } from "../followIO";

const router = useRouter();

/** 导入/导出的结果提示（几秒后自动消失） */
const ioMsg = ref("");
let ioMsgTimer = 0;
function showIoMsg(text: string) {
  ioMsg.value = text;
  window.clearTimeout(ioMsgTimer);
  ioMsgTimer = window.setTimeout(() => (ioMsg.value = ""), 4000);
}
async function doExport() {
  const r = await exportFollowsFile();
  if (!r.ok) {
    if (r.error) showIoMsg(`导出失败：${r.error}`);
    return; // 取消就不提示
  }
  showIoMsg(
    r.count
      ? `已导出 ${r.count} 个关注${r.path ? `到 ${r.path}` : "到 JSON 文件"}`
      : "关注列表是空的，已导出空文件",
  );
}
function doImport() {
  importFollowsFile((r) => showIoMsg(importMessage(r)));
}

/**
 * 关注列表状态。
 *
 * 和首页侧栏用同一套：状态存在关注记录里（store.follows[].live，持久化），
 * 所以一进页面顺序就是对的，这里只负责后台刷新。
 */
async function refreshStatus() {
  const list = [...store.follows];
  let idx = 0;
  const workers = Array.from(
    { length: Math.min(2, list.length) },
    async () => {
      while (idx < list.length) {
        const f = list[idx++];
        try {
          const d = await getRoom(f.platform, f.room_id);
          store.setFollowLive(
            f.platform,
            f.room_id,
            d.live ? "LIVE" : "OFFLINE",
          );
          store.setFollowInfo(f.platform, f.room_id, d.streamer, d.avatar);
        } catch {
          store.setFollowLive(f.platform, f.room_id, "UNKNOWN");
        }
      }
    },
  );
  await Promise.all(workers);
}

/** 手动刷新（拉状态期间置灰，避免连点并发一堆请求） */
const refreshing = ref(false);
async function doRefresh() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await refreshStatus();
  } finally {
    refreshing.value = false;
  }
}

/**
 * 滚动位置：从关注页进直播间、返回时 Follow 会被重建（router-view 的 :key），
 * 不恢复就弹回顶部。位置存在 store.followPageScroll。
 */
const boxRef = ref<HTMLDivElement | null>(null);
function onScroll(e: Event) {
  store.followPageScroll = (e.target as HTMLElement).scrollTop;
}
onMounted(() => {
  nextTick(() => {
    // 再等一个宏任务：onMounted 那一刻外层布局还没量完，容器高度可能还是 0，
    // 直接写 scrollTop 会被浏览器夹成 0（实测返回后仍停在顶部）。
    // 用 setTimeout 而不是 requestAnimationFrame —— 页面在后台/无头时 rAF 会被停掉。
    setTimeout(() => {
      if (boxRef.value) boxRef.value.scrollTop = store.followPageScroll;
    }, 0);
  });
  refreshStatus();
});

/** 展示用头像（关注时可能是空的，store 里会被实时刷新覆盖） */
function showAvatar(f: { platform: string; avatar?: string }) {
  return avatarUrl(f.platform, f.avatar);
}

/** 未开播 */
function isOff(f: { live?: string }) {
  return f.live === "OFFLINE";
}

/** 置顶 → 在播 → 未知 → 未开播 */
const sorted = computed(() =>
  [...store.follows].sort((a, b) => followRank(a) - followRank(b)),
);

function open(platform: string, roomId: string) {
  router.push(`/room/${platform}/${encodeURIComponent(roomId)}`);
}
</script>

<template>
  <div ref="boxRef" class="follow" @scroll="onScroll">
    <div class="head">
      <div class="title">我的关注（{{ store.follows.length }}）</div>
      <div class="actions">
        <button :disabled="refreshing" @click="doRefresh">
          {{ refreshing ? "刷新中…" : "刷新" }}
        </button>
        <button @click="doExport">导出</button>
        <button @click="doImport">导入</button>
      </div>
    </div>
    <div v-if="ioMsg" class="iomsg">{{ ioMsg }}</div>

    <div v-if="!store.follows.length" class="empty">
      还没有关注任何主播 —— 在播放页点「☆ 关注」即可添加
    </div>

    <div v-else class="grid">
      <div
        v-for="f in sorted"
        :key="f.platform + f.room_id"
        class="item"
        :class="{ off: isOff(f) }"
        @click="open(f.platform, f.room_id)"
      >
        <div class="avatar">
          <img
            v-if="showAvatar(f)"
            :src="showAvatar(f)"
            referrerpolicy="no-referrer"
            @error="($event.target as HTMLImageElement).style.display = 'none'"
          />
          <span v-else>{{ (f.streamer || "?").slice(0, 1) }}</span>
        </div>
        <div class="info">
          <div class="name ellipsis">{{ f.streamer || f.room_id }}</div>
          <div class="sub">
            <span class="dot" :style="{ background: store.platformColor(f.platform) }"></span>
            {{ store.platformName(f.platform) }} · {{ f.room_id }}
          </div>
        </div>
        <span v-if="isOff(f)" class="badge-off">未开播</span>
        <span v-else-if="f.replay" class="badge-replay">录播</span>
        <button
          class="pin"
          :class="{ on: f.pinned }"
          :title="f.pinned ? '取消置顶' : '置顶'"
          @click.stop="store.togglePin(f.platform, f.room_id)"
        >
          📌
        </button>
        <button class="del" @click.stop="store.toggleFollow({ platform: f.platform, room_id: f.room_id } as any)">
          ✕
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.follow {
  height: 100%;
  overflow-y: auto;
  padding: 20px 24px 32px;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.title {
  font-weight: 600;
  font-size: 17px;
}
.actions {
  display: flex;
  gap: 8px;
}
.iomsg {
  margin: -8px 0 12px;
  font-size: 12px;
  color: var(--fg-dim);
}
.empty {
  color: var(--fg-dim);
  text-align: center;
  padding: 60px 0;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}
.item {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--bg-2);
  border: 1px solid transparent;
  border-radius: 14px;
  padding: 12px;
  box-shadow: var(--shadow-sm), var(--ring);
  transition:
    transform 0.16s,
    box-shadow 0.16s,
    border-color 0.16s;
  cursor: pointer;
}
.item:hover {
  border-color: var(--accent);
  box-shadow: var(--shadow);
  transform: translateY(-2px);
}
/* 未开播：整条压暗 */
.item.off {
  opacity: 0.55;
  background: var(--bg-3);
}
.item.off .avatar {
  filter: grayscale(1);
}
.item.off:hover {
  opacity: 0.8;
}
.badge-off {
  flex: none;
  font-size: 11px;
  color: var(--fg-dim);
  background: var(--chip);
  border-radius: 4px;
  padding: 2px 6px;
}
/* 在放录播（斗鱼视频轮播）：房间在推流但内容是录像 */
.badge-replay {
  flex: none;
  font-size: 11px;
  color: #fff;
  background: var(--warn);
  border-radius: 4px;
  padding: 2px 6px;
}
/* 置顶：平时淡着，已置顶的常亮 */
.pin {
  flex: none;
  background: transparent;
  border: none;
  padding: 2px 4px;
  font-size: 12px;
  line-height: 1;
  opacity: 0.4;
  transition:
    opacity 0.15s,
    color 0.15s;
}
.pin:hover,
.pin.on {
  opacity: 0.95;
  color: var(--brand);
}
.avatar {
  width: 42px;
  height: 42px;
  flex: none;
  border-radius: 50%;
  background: var(--bg-3);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  font-weight: 600;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.info {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 13px;
  margin-bottom: 3px;
}
.sub {
  font-size: 11px;
  color: var(--fg-dim);
  display: flex;
  align-items: center;
  gap: 5px;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.del {
  padding: 2px 8px;
  font-size: 12px;
  background: transparent;
  border-color: transparent;
  color: var(--fg-dim);
}
.del:hover {
  color: var(--danger);
  border-color: var(--danger);
}
</style>
