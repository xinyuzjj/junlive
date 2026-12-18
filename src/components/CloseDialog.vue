<script setup lang="ts">
/**
 * 点关闭按钮（×）时的确认弹窗：挂后台（缩托盘）还是直接退出。
 *
 * 触发链路：Rust 拦下 CloseRequested 后 emit "tray-close-asked"；
 * 前端选完调 close_action 命令，由 Rust 执行 hide / app.exit(0)。
 */
import { onMounted, onUnmounted, ref } from "vue";
import { listen } from "@tauri-apps/api/event";
import { closeAction } from "../api";

const open = ref(false);
let un: (() => void) | null = null;

onMounted(async () => {
  try {
    un = await listen("tray-close-asked", () => (open.value = true));
  } catch {
    /* 纯浏览器调试没有 Tauri 事件 */
  }
});
onUnmounted(() => un?.());

async function pick(action: "tray" | "quit") {
  open.value = false;
  try {
    await closeAction(action);
  } catch (e) {
    console.error(e);
  }
}
</script>

<template>
  <div v-if="open" class="cd-mask" @click.self="open = false">
    <div class="cd" role="dialog" aria-modal="true" aria-label="关闭窗口">
      <div class="cd-t">关闭 JunLive</div>
      <div class="cd-d">要缩到系统托盘继续后台运行，还是直接退出？</div>
      <div class="cd-btns">
        <button class="cd-btn" @click="pick('tray')">缩到托盘</button>
        <button class="cd-btn danger" @click="pick('quit')">直接退出</button>
        <button class="cd-btn ghost" @click="open = false">取消</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cd-mask {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
}
.cd {
  width: 320px;
  max-width: calc(100vw - 32px);
  background: var(--panel, #1c2029);
  color: var(--fg, #e8e8e8);
  border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
  border-radius: 12px;
  padding: 18px 18px 14px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45);
}
.cd-t {
  font-size: 15px;
  font-weight: 600;
  margin-bottom: 6px;
}
.cd-d {
  font-size: 12.5px;
  color: var(--fg-dim, #9aa0aa);
  margin-bottom: 14px;
  line-height: 1.5;
}
.cd-btns {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  flex-wrap: wrap;
}
.cd-btn {
  height: 32px;
  padding: 0 12px;
  font-size: 13px;
  border-radius: 8px;
}
.cd-btn.danger {
  color: #fff;
  background: var(--danger, #e5484d);
  border-color: transparent;
}
.cd-btn.ghost {
  background: transparent;
  border-color: transparent;
  color: var(--fg-dim, #9aa0aa);
}
</style>
