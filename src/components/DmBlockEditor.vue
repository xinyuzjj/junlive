<script setup lang="ts">
/**
 * 弹幕屏蔽编辑器（设置页 / 播放器「弹」面板 / 手机设置 sheet 共用）。
 *
 * 一条规则一个标签，点 × 删；输入框回车或点「添加」加一条。
 * 支持普通关键词（子串匹配）和 /正则/、/正则/i；写坏的正则标签标红。
 */
import { ref } from "vue";
import {
  addBlockRule,
  dmBlockOn,
  dmRules,
  isInvalidRule,
  removeBlockRule,
} from "../dmSettings";

const draft = ref("");
const inputRef = ref<HTMLInputElement | null>(null);

function add() {
  const v = draft.value.trim();
  if (!v) return;
  addBlockRule(v);
  draft.value = "";
  inputRef.value?.focus();
}
</script>

<template>
  <div class="dbe">
    <label class="dbe-sw">
      <input v-model="dmBlockOn" type="checkbox" />
      <span>启用屏蔽词</span>
      <span class="dbe-cnt">{{ dmRules.length }}</span>
    </label>

    <div v-if="dmRules.length" class="dbe-chips" :class="{ off: !dmBlockOn }">
      <span
        v-for="r in dmRules"
        :key="r"
        class="dbe-chip"
        :class="{ bad: isInvalidRule(r) }"
        :title="isInvalidRule(r) ? '正则写法有误，已自动跳过' : r"
      >
        <span class="dbe-chip-t">{{ r }}</span>
        <button class="dbe-x" aria-label="删除规则" @click="removeBlockRule(r)">×</button>
      </span>
    </div>
    <div v-else class="dbe-empty">还没有屏蔽规则</div>

    <div class="dbe-add">
      <input
        ref="inputRef"
        v-model="draft"
        placeholder="关键词（如 广告），或 /正则/i，回车添加"
        @keyup.enter="add"
      />
      <button :disabled="!draft.trim()" @click="add">添加</button>
    </div>
    <p class="dbe-hint">
      关键词按包含匹配（「哈哈哈」会命中「哈哈哈哈哈哈」）；/正则/ 或 /正则/i 按正则匹配。可以在弹幕列表里直接点 ⊘ 把某条弹幕加进屏蔽。
    </p>
  </div>
</template>

<style scoped>
.dbe {
  font-size: 12.5px;
}
.dbe-sw {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--fg);
  margin-bottom: 8px;
  cursor: pointer;
}
.dbe-cnt {
  font-size: 11px;
  color: var(--fg-dim);
  background: var(--chip, rgba(128, 128, 128, 0.15));
  border-radius: 999px;
  padding: 0 6px;
}
.dbe-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.dbe-chips.off {
  opacity: 0.45;
}
.dbe-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  background: var(--chip, rgba(128, 128, 128, 0.15));
  border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
  border-radius: 999px;
  padding: 2px 4px 2px 9px;
  color: var(--fg);
}
.dbe-chip.bad {
  border-color: var(--danger, #e5484d);
  color: var(--danger, #e5484d);
}
.dbe-chip-t {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbe-x {
  background: transparent;
  border: none;
  color: inherit;
  opacity: 0.6;
  font-size: 13px;
  line-height: 1;
  padding: 0 4px;
  height: auto;
}
.dbe-x:hover {
  opacity: 1;
}
.dbe-empty {
  color: var(--fg-dim);
  margin-bottom: 8px;
  font-size: 12px;
}
.dbe-add {
  display: flex;
  gap: 6px;
}
.dbe-add input {
  flex: 1;
  min-width: 0;
}
.dbe-add button {
  flex: none;
  height: 30px;
  padding: 0 12px;
  font-size: 12.5px;
}
.dbe-hint {
  margin: 6px 0 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--fg-dim);
}
</style>
