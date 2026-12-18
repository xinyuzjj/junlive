/**
 * 关注列表的导出 / 导入（PC 与移动端共用）。
 *
 * 导出：桌面端弹系统「另存为」对话框让用户选位置（再经 Rust 写盘）；
 * 纯浏览器里跑（vite dev 直接开）退回浏览器下载。
 * 导入：选文件 → 校验信封/版本 → 合并进 store。
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { store } from "./store";

export type ExportResult =
  | { ok: true; count: number; path?: string }
  | { ok: false; error: string };

export type ImportResult =
  | { ok: true; added: number; skipped: number; invalid: number }
  | { ok: false; error: string };

export async function exportFollowsFile(): Promise<ExportResult> {
  const content = store.exportFollows();
  const name = `junlive-follows-${new Date().toISOString().slice(0, 10)}.json`;
  // 移动端没有系统「另存为」，沿用浏览器下载；桌面端走系统保存对话框
  const isMobileUA = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isTauri() && !isMobileUA) {
    try {
      const path = await save({
        defaultPath: name,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return { ok: false, error: "" }; // 用户取消
      await invoke<void>("write_text_file", { path, content });
      return { ok: true, count: store.follows.length, path };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, count: store.follows.length };
}

export function importFollowsFile(done: (r: ImportResult) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      done({ ok: true, ...store.importFollows(await f.text()) });
    } catch (e) {
      done({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  };
  input.click();
}

/** 导入结果的一句话提示（成功/失败两种都拼好，页面只负责显示） */
export function importMessage(r: ImportResult): string {
  if (!r.ok) return `导入失败：${r.error}`;
  const parts = [`已导入 ${r.added} 个关注`];
  if (r.skipped) parts.push(`跳过已关注 ${r.skipped} 个`);
  if (r.invalid) parts.push(`忽略无效条目 ${r.invalid} 条`);
  return parts.join("，");
}
