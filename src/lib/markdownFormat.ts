/** Text and selection after a formatting step. Offsets are UTF-16 code units, as in a textarea. */
export interface Edit {
  text: string;
  selStart: number;
  selEnd: number;
}

export type Action = (text: string, start: number, end: number) => Edit;

export type BlockKind = "h1" | "h2" | "h3" | "quote" | "bullet" | "numbered" | "task";

interface LineFormat {
  /** Matches a line that already has this block format. */
  active: RegExp;
  prefix: (index: number) => string;
}

/** Any block prefix that a different block format replaces. */
const BLOCK_PREFIX = /^(?:#{1,6} |> |- \[[ xX]\] |[-*+] |\d+\. )/;

function heading(level: number): LineFormat {
  const hashes = "#".repeat(level);
  return { active: new RegExp(`^${hashes} `), prefix: () => `${hashes} ` };
}

const BLOCK_FORMATS: Record<BlockKind, LineFormat> = {
  h1: heading(1),
  h2: heading(2),
  h3: heading(3),
  quote: { active: /^> /, prefix: () => "> " },
  bullet: { active: /^- (?!\[[ xX]\] )/, prefix: () => "- " },
  numbered: { active: /^\d+\. /, prefix: (n) => `${n + 1}. ` },
  task: { active: /^- \[[ xX]\] /, prefix: () => "- [ ] " },
};

/**
 * Wraps the selection in `marker` (`**`, `*`, `~~`, `` ` ``), or removes the
 * markers again when they already surround it. A run of the same character
 * (e.g. `*` inside `**`) does not count as a marker, so bold and italic nest.
 */
export function toggleInline(text: string, start: number, end: number, marker: string): Edit {
  const m = marker.length;
  const run = marker[0].repeat(m + 1);
  const before = text.slice(0, start);
  const after = text.slice(end);
  const selected = text.slice(start, end);

  if (before.endsWith(marker) && !before.endsWith(run) && after.startsWith(marker) && !after.startsWith(run)) {
    const at = start - m;
    return { text: before.slice(0, -m) + selected + after.slice(m), selStart: at, selEnd: at + selected.length };
  }
  if (
    selected.length >= 2 * m &&
    selected.startsWith(marker) &&
    selected.endsWith(marker) &&
    !selected.startsWith(run) &&
    !selected.endsWith(run)
  ) {
    const inner = selected.slice(m, -m);
    return { text: before + inner + after, selStart: start, selEnd: start + inner.length };
  }
  return { text: before + marker + selected + marker + after, selStart: start + m, selEnd: end + m };
}

/**
 * Applies a block format to every line the selection touches. Non-empty lines
 * are toggled off when all of them already have the format; otherwise any other
 * block prefix is replaced. Numbered lists count only non-empty lines.
 */
export function toggleBlock(text: string, start: number, end: number, kind: BlockKind): Edit {
  const format = BLOCK_FORMATS[kind];
  const lineStart = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  // A selection that ends just after a newline does not include the next line.
  const stop = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const found = text.indexOf("\n", stop);
  const lineEnd = found === -1 ? text.length : found;

  const lines = text.slice(lineStart, lineEnd).split("\n");
  const content = lines.filter((line) => line.trim() !== "");
  const active = content.length > 0 && content.every((line) => format.active.test(line));

  let n = 0;
  const out = lines.map((line) => {
    if (line.trim() === "") return line;
    if (active) return line.replace(format.active, "");
    return format.prefix(n++) + line.replace(BLOCK_PREFIX, "");
  });
  const block = out.join("\n");
  return {
    text: text.slice(0, lineStart) + block + text.slice(lineEnd),
    selStart: lineStart,
    selEnd: lineStart + block.length,
  };
}

/** Inserts `[label](url)` around the selection and selects `url`. */
export function insertLink(text: string, start: number, end: number): Edit {
  const label = text.slice(start, end) || "tekst";
  const markdown = `[${label}](url)`;
  const at = start + label.length + 3;
  return {
    text: text.slice(0, start) + markdown + text.slice(end),
    selStart: at,
    selEnd: at + 3,
  };
}

/**
 * Puts `block` on its own lines, separated from the surrounding text by blank
 * lines, and selects `block[from..to]`. Blank lines keep Markdown from reading
 * the block as part of a paragraph (for example `---` as a heading underline).
 */
function placeBlock(text: string, start: number, end: number, block: string, from: number, to: number): Edit {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const trailingNewlines = /\n*$/.exec(before)?.[0].length ?? 0;
  const lead = before === "" ? "" : "\n".repeat(Math.max(0, 2 - trailingNewlines));
  const leadingNewlines = /^\n*/.exec(after)?.[0].length ?? 0;
  const trail = after === "" ? "" : "\n".repeat(Math.max(0, 2 - leadingNewlines));
  const at = start + lead.length;
  return { text: before + lead + block + trail + after, selStart: at + from, selEnd: at + to };
}

/** Fenced code block; the selection becomes the body, or `code` if nothing is selected. */
export function insertCodeBlock(text: string, start: number, end: number): Edit {
  const body = text.slice(start, end) || "code";
  return placeBlock(text, start, end, "```\n" + body + "\n```", 4, 4 + body.length);
}

/** Two-column table after the selection; the first header cell is selected for typing. */
export function insertTable(text: string, _start: number, end: number): Edit {
  const block = "| Kop 1 | Kop 2 |\n| --- | --- |\n| Cel 1 | Cel 2 |";
  return placeBlock(text, end, end, block, 2, 7);
}

/** Horizontal rule after the selection. */
export function insertRule(text: string, _start: number, end: number): Edit {
  return placeBlock(text, end, end, "---", 3, 3);
}
