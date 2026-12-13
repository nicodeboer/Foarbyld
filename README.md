# Foarbyld

An open-source document and image previewer for Windows and Linux, in the
spirit of macOS Preview (it also runs on macOS). It is a prototype built on
Tauri and a PDFium-backed renderer; see
[ADR 0001](docs/adr/0001-tauri-as-application-shell.md).

Stack: Tauri 2 · Vue 3 + TypeScript · Rust · PDFium. See [docs/adr](docs/adr).

## Features

- **PDF**: zoom, virtual scrolling, page thumbnail sidebar, text selection and copy, find in document (Ctrl/Cmd+F).
- **Images**: PNG, JPEG, GIF, WebP, BMP, TIFF, shown as a one-page document (100% zoom is 1:1).
- **Markdown** (`.md`, `.markdown`): a sanitized reading view
  ([ADR 0004](docs/adr/0004-markdown-viewing-in-the-webview.md)), plus creating and editing documents
  ([ADR 0005](docs/adr/0005-markdown-editing.md)):
  - **New** (Ctrl/Cmd+N) starts an empty document; **Edit** opens an existing one; **Done** returns to the reading view.
  - Split editor: source on the left, live preview on the right, rendered by the same sanitizer as the viewer.
  - Formatting toolbar: bold (Ctrl/Cmd+B), italic (Ctrl/Cmd+I), strikethrough, inline code, headings H1–H3,
    link (Ctrl/Cmd+K), bullet / numbered / task lists, quote, code block, table and horizontal rule.
  - **Save** (Ctrl/Cmd+S) writes atomically (temporary file + rename); a new document asks where to save.
    Unsaved changes show a `•` next to the name, and opening another file, creating a new one or closing
    the window asks whether to save first.
- Open files with the toolbar or by drag & drop.

## Layout

```
crates/pdf-core/   PDFium engine on a worker thread, no UI dependencies (unit-testable)
crates/md-core/    Markdown -> sanitized HTML (pulldown-cmark + ammonia), no UI dependencies
src-tauri/         Tauri shell: commands open_document / open_markdown / read_markdown / render_markdown /
                   save_markdown / render_page / page_text / search_text / close_pdf
src/               Vue UI: virtual-scrolling viewer, zoom, text selection, find, drag & drop,
                   Markdown viewer and editor (source + formatting toolbar + live preview)
scripts/           fetch-pdfium.mjs (pinned + SHA-256 verified), make-test-pdf.mjs
docs/adr/          Architecture decision records
```

Pages are rendered by PDFium in Rust and sent to the webview as raw RGBA bytes
(`[w u32][h u32][pixels]`, no JSON/base64), then drawn on a `<canvas>`.

## Develop

Prerequisites: Node 22+, Rust (stable), and on Linux:

```sh
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev \
  libayatana-appindicator3-dev libssl-dev patchelf build-essential
```

```sh
npm install
npm run fetch:pdfium        # downloads the pinned PDFium into src-tauri/resources/pdfium
npm run make:testpdf        # creates testdata/200-pages.pdf
npm run tauri dev
```

Engine tests (real PDFium, skipped when the env vars are not set):

```sh
PDFIUM_LIB_DIR=$PWD/src-tauri/resources/pdfium \
TEST_PDF=$PWD/testdata/200-pages.pdf \
cargo test -p pdf-core -- --nocapture
```

On Apple Silicon with an x86_64 Rust toolchain, add `--target aarch64-apple-darwin`
(the fetched PDFium dylib is arm64).

Markdown renderer tests (no PDFium needed):

```sh
cargo test -p md-core
```

Frontend tests (selection / hit-testing helpers, Markdown toolbar edits):

```sh
npm test
```

## Releasing

Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`
(they must match the tag), then:

```sh
git tag -a v0.1.0 -m "Foarbyld 0.1.0" && git push origin v0.1.0
```

The `Release` workflow builds Linux (.deb, .rpm, .AppImage), Windows (.msi, .exe) and
macOS (.dmg, Apple Silicon only, ad-hoc signed, not notarized) installers and attaches them to a **draft** GitHub release. Review it and publish.
Builds are unsigned. Tags with a hyphen (`v0.2.0-rc1`) become pre-releases.

## Known limitations of the prototype

- Images (PNG, JPEG, GIF, WebP, BMP, TIFF) open as a one-page document: first frame only for animations, no text/search.
- Custom text selection and the Rust-side find are PDF-only. Selection is drawn by Foarbyld from PDFium glyph boxes (not native DOM selection);
  find is a plain substring search (case toggle, matches across line breaks), no OCR. Pages whose MediaBox does not start at (0,0) may show offset highlights.
- Markdown find uses the webview's `window.find`: it searches on Enter / Shift+Enter, not while typing, and is not yet tested on every platform.
- Only UTF-8 Markdown can be edited (other encodings can still be viewed). No auto-save, no undo beyond the
  text field's own history, and no live reload when the file changes on disk.
- No annotations.
- Rendering is serialised on one PDFium thread; bitmaps are converted BGRA → RGBA on the CPU.
- The page cache is limited by bytes (256 MB) but not yet by document count.
- Placeholder icon.

## License

Apache-2.0 (see ADR 0003). Bundled PDFium is BSD-3-Clause / Apache-2.0; its
license ships as `PDFIUM-LICENSE` next to the library.
