/**
 * 桌面端「最小化/关闭窗口缩到系统托盘」开关（全局单例）。
 *
 * 持久化在 localStorage，并同步给 Rust 侧（TrayIcon 与关闭拦截都在后端）。
 * main.ts 直接 import 本模块，启动时就会把上次的选择推给后端；
 * Rust 侧默认也是开启，两者一致。
 */
import { ref, watch } from "vue";
import { setTrayMode } from "./api";

export const trayMin = ref(localStorage.getItem("junlive.tray_min") !== "0");

watch(trayMin, (v) => {
  localStorage.setItem("junlive.tray_min", v ? "1" : "0");
  void setTrayMode(v);
});

void setTrayMode(trayMin.value);
