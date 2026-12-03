use std::io::Write;
use std::path::{Path, PathBuf};

use std::sync::Arc;

use pdf_core::{DocInfo, PageText, PdfEngine, SearchMatch};
use tauri::{ipc::Response, Manager, State};

/// App state. The engine is a `Result` so the UI can show a helpful message
/// when PDFium is missing instead of the whole app failing to start.
struct AppState {
    engine: Result<PdfEngine, String>,
    initial_file: Option<String>,
}

impl AppState {
    fn engine(&self) -> Result<&PdfEngine, String> {
        self.engine.as_ref().map_err(|e| e.clone())
    }
}

/// Where to look for the PDFium shared library, in priority order.
fn pdfium_search_dirs(app: &tauri::App) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(dir) = std::env::var_os("PDFIUM_LIB_DIR") {
        dirs.push(PathBuf::from(dir));
    }
    if let Ok(res) = app.path().resource_dir() {
        dirs.push(res.join("resources").join("pdfium"));
        dirs.push(res.join("pdfium"));
    }
    // `tauri dev`: resources live next to Cargo.toml.
    dirs.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources").join("pdfium"));
    dirs
}

/// First command-line argument that points to an existing file
/// (used for "Open with" / file associations).
fn initial_file_from_args() -> Option<String> {
    std::env::args()
        .skip(1)
        .find(|a| !a.starts_with('-') && Path::new(a).is_file())
}

// NOTE: `command(async)` runs on the thread pool. Plain sync commands run on
// the main thread in Tauri 2 and would freeze the UI while PDFium renders.

/// Opens a PDF or a raster image; the engine decides by extension / magic bytes.
#[tauri::command(async)]
fn open_document(state: State<'_, AppState>, path: String) -> Result<DocInfo, String> {
    state.engine()?.open(Path::new(&path)).map_err(|e| e.to_string())
}

/// Largest Markdown file we render; anything bigger is almost certainly not prose.
const MAX_MARKDOWN_BYTES: u64 = 50 * 1024 * 1024;

/// Renders a Markdown file to sanitized HTML. Independent of PDFium, so it
/// works even when the PDF engine failed to load.
#[tauri::command(async)]
fn open_markdown(path: String) -> Result<String, String> {
    let path = Path::new(&path);
    let len = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if len > MAX_MARKDOWN_BYTES {
        return Err(format!("File is too large to render ({} MB)", len / (1024 * 1024)));
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(md_core::render(&text, path.parent()))
}

fn is_markdown_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("markdown"))
}

/// Writes to a temp file next to `path` and renames it over `path`, so a failed
/// write never leaves a truncated document behind.
fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let dir = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let tmp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    let result = (|| {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// Reads a Markdown file as text for the editor. Invalid UTF-8 is an error, so
/// saving cannot silently replace bytes the user never saw.
#[tauri::command(async)]
fn read_markdown(path: String) -> Result<String, String> {
    let path = Path::new(&path);
    if !is_markdown_path(path) {
        return Err("Not a Markdown file".into());
    }
    let len = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if len > MAX_MARKDOWN_BYTES {
        return Err(format!("File is too large to edit ({} MB)", len / (1024 * 1024)));
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    String::from_utf8(bytes).map_err(|_| "File is not valid UTF-8 and cannot be edited".to_string())
}

/// Renders unsaved editor text for the live preview. Relative images resolve
/// against the directory of `path`, if the document has been saved somewhere.
#[tauri::command(async)]
fn render_markdown(text: String, path: Option<String>) -> String {
    let base = path.as_deref().map(Path::new).and_then(Path::parent);
    md_core::render(&text, base)
}

/// Saves editor text to a Markdown file. Only `.md` and `.markdown` paths are written.
#[tauri::command(async)]
fn save_markdown(path: String, text: String) -> Result<(), String> {
    let path = Path::new(&path);
    if !is_markdown_path(path) {
        return Err("Only .md and .markdown files can be saved".into());
    }
    write_atomic(path, text.as_bytes()).map_err(|e| e.to_string())
}

/// Returns raw bytes: `[width: u32 LE][height: u32 LE][RGBA pixels...]`.
/// Raw binary responses avoid JSON/base64 overhead on the IPC channel.
#[tauri::command(async)]
fn render_page(
    state: State<'_, AppState>,
    doc: u64,
    page: usize,
    width: u32,
) -> Result<Response, String> {
    let r = state.engine()?.render(doc, page, width).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(8 + r.rgba.len());
    buf.extend_from_slice(&r.width.to_le_bytes());
    buf.extend_from_slice(&r.height.to_le_bytes());
    buf.extend_from_slice(&r.rgba);
    Ok(Response::new(buf))
}

/// Characters + per-character boxes of one page (JSON; ~20 bytes per character).
#[tauri::command(async)]
fn page_text(state: State<'_, AppState>, doc: u64, page: usize) -> Result<Arc<PageText>, String> {
    state.engine()?.page_text(doc, page).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn search_text(
    state: State<'_, AppState>,
    doc: u64,
    query: String,
    case_sensitive: bool,
) -> Result<Vec<SearchMatch>, String> {
    state
        .engine()?
        .search(doc, &query, case_sensitive)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn close_pdf(state: State<'_, AppState>, doc: u64) -> Result<(), String> {
    state.engine()?.close(doc);
    Ok(())
}

/// Engine status for the UI: `null` when OK, otherwise an error message.
#[tauri::command]
fn engine_error(state: State<'_, AppState>) -> Option<String> {
    state.engine.as_ref().err().cloned()
}

#[tauri::command]
fn initial_file(state: State<'_, AppState>) -> Option<String> {
    state.initial_file.clone()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let engine = PdfEngine::new(&pdfium_search_dirs(app)).map_err(|e| e.to_string());
            app.manage(AppState {
                engine,
                initial_file: initial_file_from_args(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_document,
            open_markdown,
            read_markdown,
            render_markdown,
            save_markdown,
            page_text,
            search_text,
            render_page,
            close_pdf,
            engine_error,
            initial_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Foarbyld");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("foarbyld-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn accepts_only_markdown_extensions() {
        assert!(is_markdown_path(Path::new("notes.md")));
        assert!(is_markdown_path(Path::new("notes.MARKDOWN")));
        assert!(!is_markdown_path(Path::new("notes.txt")));
        assert!(!is_markdown_path(Path::new("notes")));
        assert!(!is_markdown_path(Path::new("notes.md.exe")));
    }

    #[test]
    fn atomic_write_replaces_file_and_leaves_no_temp_file() {
        let dir = temp_dir("atomic");
        let file = dir.join("doc.md");
        write_atomic(&file, b"first").unwrap();
        write_atomic(&file, "tweede ü".as_bytes()).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "tweede ü");
        let entries = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(entries, 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn save_rejects_non_markdown_paths() {
        let dir = temp_dir("reject");
        let file = dir.join("doc.txt");
        assert!(save_markdown(file.to_string_lossy().into_owned(), "x".into()).is_err());
        assert!(!file.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn read_rejects_non_utf8_but_round_trips_text() {
        let dir = temp_dir("read");
        let good = dir.join("good.md");
        let bad = dir.join("bad.md");
        save_markdown(good.to_string_lossy().into_owned(), "# Hallo ü".into()).unwrap();
        std::fs::write(&bad, [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(read_markdown(good.to_string_lossy().into_owned()).unwrap(), "# Hallo ü");
        assert!(read_markdown(bad.to_string_lossy().into_owned()).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
