import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [vue()],

  build: {
    /**
     * 降级到 Chrome 61 / Safari 11 的语法。
     *
     * 安卓版的界面跑在**系统 WebView** 里，国内机型（红米 / OPPO）常年不更新，
     * 实测 Android 9 上还是 Chrome 66 左右。而 Vite 默认打包目标是 es2020，
     * 产物里全是 `?.`、`??`、`||=`（后者要 Chrome 85）—— 旧 WebView 一解析
     * 就抛 SyntaxError，表现就是**启动后一直白屏**，连错误提示都出不来。
     *
     * 桌面端的 WebView2 一直是新版，降级没有任何副作用（体积略增）。
     */
    target: ["chrome61", "safari11"],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
