<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import MarkdownViewer from "./MarkdownViewer.vue";
import { renderMarkdown } from "../lib/api";
import {
  insertCodeBlock,
  insertLink,
  insertRule,
  insertTable,
  toggleBlock,
  toggleInline,
  type Action,
  type BlockKind,
  type Edit,
} from "../lib/markdownFormat";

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

const textarea = ref<HTMLTextAreaElement | null>(null);

const bold: Action = (t, s, e) => toggleInline(t, s, e, "**");
const italic: Action = (t, s, e) => toggleInline(t, s, e, "*");
const strike: Action = (t, s, e) => toggleInline(t, s, e, "~~");
const code: Action = (t, s, e) => toggleInline(t, s, e, "`");
const block = (kind: BlockKind): Action => (t, s, e) => toggleBlock(t, s, e, kind);

const buttons: { label: string; title: string; action: Action }[] = [
  { label: "B", title: "Bold (Ctrl/Cmd+B)", action: bold },
  { label: "I", title: "Italic (Ctrl/Cmd+I)", action: italic },
  { label: "S", title: "Strikethrough", action: strike },
  { label: "Code", title: "Inline code", action: code },
  { label: "H1", title: "Heading 1", action: block("h1") },
  { label: "H2", title: "Heading 2", action: block("h2") },
  { label: "H3", title: "Heading 3", action: block("h3") },
  { label: "Link", title: "Link (Ctrl/Cmd+K)", action: (t, s, e) => insertLink(t, s, e) },
  { label: "•", title: "Bullet list", action: block("bullet") },
  { label: "1.", title: "Numbered list", action: block("numbered") },
  { label: "[ ]", title: "Task list", action: block("task") },
  { label: "Quote", title: "Quote", action: block("quote") },
  { label: "{ }", title: "Code block", action: (t, s, e) => insertCodeBlock(t, s, e) },
  { label: "Table", title: "Table", action: (t, s, e) => insertTable(t, s, e) },
  { label: "—", title: "Horizontal rule", action: (t, s, e) => insertRule(t, s, e) },
];

const SHORTCUTS: Record<string, Action> = { b: bold, i: italic, k: (t, s, e) => insertLink(t, s, e) };

/**
 * Replaces only the part of the text that changed, so the browser's undo stack
 * still works. Falls back to a plain replacement where execCommand is missing.
 */
function apply(edit: Edit) {
  const ta = textarea.value;
  if (!ta) return;
  const old = ta.value;
  const next = edit.text;
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  let oldEnd = old.length;
  let newEnd = next.length;
  while (oldEnd > start && newEnd > start && old[oldEnd - 1] === next[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const inserted = next.slice(start, newEnd);
  ta.focus();
  ta.setSelectionRange(start, oldEnd);
  const done = document.execCommand("insertText", false, inserted);
  if (!done || ta.value !== next) ta.setRangeText(inserted, start, oldEnd, "end");
  ta.setSelectionRange(edit.selStart, edit.selEnd);
  emit("update:source", next);
}

function run(action: Action) {
  const ta = textarea.value;
  if (!ta) return;
  apply(action(ta.value, ta.selectionStart, ta.selectionEnd));
}

/** Tab inserts two spaces instead of moving focus out of the editor; Ctrl/Cmd+B, I and K format the selection. */
function onKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
    const shortcut = SHORTCUTS[e.key.toLowerCase()];
    if (shortcut) {
      e.preventDefault();
      run(shortcut);
      return;
    }
  }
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
    <div class="source-pane">
      <div class="format-bar" role="toolbar" aria-label="Formatting">
        <button
          v-for="b in buttons"
          :key="b.title"
          type="button"
          :title="b.title"
          :aria-label="b.title"
          @mousedown.prevent
          @click="run(b.action)"
        >
          {{ b.label }}
        </button>
      </div>
      <textarea
        ref="textarea"
        class="source"
        spellcheck="false"
        :value="source"
        @input="emit('update:source', ($event.target as HTMLTextAreaElement).value)"
        @keydown="onKeydown"
      />
    </div>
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
.source-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--border);
}
.format-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px 6px;
  border-bottom: 1px solid var(--border);
  background: var(--md-bg);
}
.format-bar button {
  min-width: 2em;
  padding: 2px 6px;
}
.source {
  flex: 1;
  min-width: 0;
  min-height: 0;
  margin: 0;
  padding: 1em;
  resize: none;
  border: 0;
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
