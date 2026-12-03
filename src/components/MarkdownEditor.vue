<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import MarkdownViewer from "./MarkdownViewer.vue";
import { renderMarkdown } from "../lib/api";

const PREVIEW_DELAY_MS = 150;

const props = defineProps<{ source: string; path: string | null; zoom: number }>();
const emit = defineEmits<{
  (e: "update:source", text: string): void;
  (e: "zoom-by", factor: number): void;
}>();

const html = ref("");
const viewer = ref<InstanceType<typeof MarkdownViewer> | null>(null);
let seq = 0;
let timer: number | undefined;

/** Only the newest render may update the preview; older answers can arrive late. */
async function refresh() {
  const mine = ++seq;
  const rendered = await renderMarkdown(props.source, props.path);
  if (mine === seq) html.value = rendered;
}

watch(
  () => [props.source, props.path] as const,
  () => {
    clearTimeout(timer);
    timer = window.setTimeout(refresh, PREVIEW_DELAY_MS);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearTimeout(timer);
  seq++;
});

/** Tab inserts two spaces instead of moving focus out of the editor. */
function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const ta = e.target as HTMLTextAreaElement;
  ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end");
  emit("update:source", ta.value);
}

function find(query: string, caseSensitive: boolean, backwards: boolean): boolean {
  return viewer.value?.find(query, caseSensitive, backwards) ?? false;
}

function resetScroll() {
  viewer.value?.resetScroll();
}

defineExpose({ find, resetScroll });
</script>

<template>
  <div class="editor">
    <textarea
      class="source"
      spellcheck="false"
      :value="source"
      @input="emit('update:source', ($event.target as HTMLTextAreaElement).value)"
      @keydown="onKeydown"
    />
    <MarkdownViewer ref="viewer" class="preview" :html="html" :zoom="zoom" @zoom-by="(f: number) => emit('zoom-by', f)" />
  </div>
</template>

<style scoped>
.editor {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.source {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 1em;
  resize: none;
  border: 0;
  border-right: 1px solid var(--border);
  border-radius: 0;
  background: var(--md-bg);
  color: var(--md-fg);
  font: 14px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  tab-size: 2;
  outline: none;
  white-space: pre;
  overflow: auto;
}
.preview {
  flex: 1;
  min-width: 0;
}
</style>
