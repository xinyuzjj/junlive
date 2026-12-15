<script setup lang="ts">
/**
 * B站扫码登录弹窗（直播间画质菜单里点「登录提高画质」时弹出）。
 *
 * 后端命令 bilibili_qr_poll 在 code=0 时已经把 Cookie 写进内存，
 * 这里只负责落一份 localStorage（重启后由 main.ts 推回后端）并通知上层重解析。
 */
import QRCode from "qrcode";
import { onBeforeUnmount, onMounted, ref } from "vue";
import { bilibiliQrPoll, bilibiliQrStart } from "../api";

const emit = defineEmits<{ (e: "done"): void; (e: "close"): void }>();

const img = ref("");
const msg = ref("正在获取二维码…");
const expired = ref(false);
let key = "";
let timer: number | undefined;

function stop() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  key = "";
}

async function poll() {
  if (!key) return;
  try {
    const r = await bilibiliQrPoll(key);
    if (r.code === 0 && r.cookie) {
      stop();
      localStorage.setItem("junlive.biliCookie", r.cookie);
      emit("done");
      return;
    }
    if (r.code === 86038) {
      stop();
      expired.value = true;
      msg.value = "二维码已过期，点这里重新获取";
      return;
    }
    if (r.code === 86090) msg.value = "已扫码，请在手机上确认";
  } catch {
    /* 网络抖一下，下一轮继续 */
  }
  timer = window.setTimeout(poll, 2000);
}

async function start() {
  stop();
  expired.value = false;
  img.value = "";
  msg.value = "正在获取二维码…";
  try {
    const r = await bilibiliQrStart();
    key = r.key;
    img.value = await QRCode.toDataURL(r.url, { margin: 1, width: 200 });
    msg.value = "用 B站 App 扫一扫";
    timer = window.setTimeout(poll, 2000);
  } catch (e) {
    msg.value = `获取二维码失败：${e}`;
  }
}

onMounted(start);
onBeforeUnmount(stop);
</script>

<template>
  <div class="mask" @click.self="emit('close')">
    <div class="box">
      <div class="hd">
        <span>B站扫码登录</span>
        <button class="x" title="关闭" @click="emit('close')">✕</button>
      </div>
      <img v-if="img" class="qr" :src="img" alt="B站登录二维码" />
      <div class="tip" :class="{ link: expired }" @click="expired && start()">{{ msg }}</div>
      <div class="sub">登录后画质升到「原画」</div>
    </div>
  </div>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.55);
}
.box {
  width: 300px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 18px 20px 16px;
  border-radius: 16px;
  background: var(--panel);
  box-shadow: var(--shadow);
}
.hd {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 15px;
  font-weight: 600;
}
.x {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--fg-dim);
}
.qr {
  width: 200px;
  height: 200px;
  padding: 4px;
  border-radius: 10px;
  background: #fff;
}
.tip {
  font-size: 13px;
  color: var(--fg);
}
.tip.link {
  color: var(--brand);
  cursor: pointer;
}
.sub {
  font-size: 12px;
  color: var(--fg-dim);
}
</style>
