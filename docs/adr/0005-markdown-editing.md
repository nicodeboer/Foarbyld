# ADR 0005: Markdown editing

- Status: Accepted
- Date: 2026-12-03

## Context

ADR 0004 made Markdown viewable. Users also need to create new Markdown
documents and edit existing ones in Foarbyld, and save them back to disk
without losing content.

## Decision

Add a split editor: a source textarea next to a live preview, built on the
same sanitized renderer as the viewer.

- Rust commands in `src-tauri`:
  - `read_markdown(path)` returns the source. Files larger than the render
    limit are refused, and non-UTF-8 files are refused with an error, so a
    save can never silently replace bytes the user did not see.
  - `render_markdown(text, path?)` renders unsaved source with `md-core`.
    Relative images resolve against the directory of the saved file, if any.
  - `save_markdown(path, text)` accepts only `.md` and `.markdown` paths. It
    writes to a temporary file in the same directory and renames it over the
    target, so a failed write never leaves a truncated document.
- `MarkdownEditor.vue` shows the source and `MarkdownViewer.vue` side by side.
  The preview is debounced (150 ms). Each render carries a sequence number and
  only the newest answer is shown, so a slow old render cannot overwrite a
  newer one. Tab inserts two spaces.
- `App.vue` keeps the document path (`null` for a new, unsaved document), the
  source, and the last saved source. A document is dirty when the two differ.
  Opening another file, creating a new document, or closing the window asks
  whether to save first. Save without a path shows a save dialog filtered to
  Markdown. Ctrl/Cmd+N and Ctrl/Cmd+S are shortcuts; a dirty document shows a
  `•` next to its name.
- Capabilities add `dialog:allow-save`, `dialog:allow-ask` and
  `core:window:allow-destroy`. The Content Security Policy does not change.

## Alternatives considered

- **Write through the frontend `fs` plugin**: would add broad filesystem
  permissions to the webview. Rust commands keep access limited to the
  extension check.
- **Rich text (WYSIWYG) editing**: a much larger surface, and the saved file
  would depend on editor-specific round-tripping of Markdown.
- **Save directly without atomic rename**: simpler, but a crash or full disk
  during the write could leave a truncated document.

## Consequences

- Editing and viewing share one renderer, so the preview matches what the
  reading view shows after Done.
- Only UTF-8 Markdown can be edited. Other encodings can still be viewed.
- The editor does not auto-save, and there is no undo beyond the textarea's
  own history. Live reload from disk is not supported.
