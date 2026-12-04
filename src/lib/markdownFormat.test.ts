import { describe, expect, it } from "vitest";
import {
  insertCodeBlock,
  insertLink,
  insertRule,
  insertTable,
  toggleBlock,
  toggleInline,
} from "./markdownFormat";

const selected = (e: { text: string; selStart: number; selEnd: number }) => e.text.slice(e.selStart, e.selEnd);

describe("toggleInline", () => {
  it("wraps the selection and keeps the inner text selected", () => {
    const e = toggleInline("hallo wereld", 0, 5, "**");
    expect(e.text).toBe("**hallo** wereld");
    expect(selected(e)).toBe("hallo");
  });

  it("removes markers that surround the selection", () => {
    const e = toggleInline("**hallo** wereld", 2, 7, "**");
    expect(e.text).toBe("hallo wereld");
    expect(selected(e)).toBe("hallo");
  });

  it("removes markers that are part of the selection", () => {
    const e = toggleInline("**hallo**", 0, 9, "**");
    expect(e.text).toBe("hallo");
    expect(selected(e)).toBe("hallo");
  });

  it("inserts a marker pair with the cursor between them when nothing is selected", () => {
    const e = toggleInline("a ", 2, 2, "**");
    expect(e.text).toBe("a ****");
    expect(e.selStart).toBe(4);
    expect(e.selEnd).toBe(4);
  });

  it("nests italic inside bold instead of removing the bold markers", () => {
    const e = toggleInline("**x**", 2, 3, "*");
    expect(e.text).toBe("***x***");
    expect(selected(e)).toBe("x");
  });
});

describe("toggleBlock", () => {
  it("turns a line into a heading and back", () => {
    const on = toggleBlock("tekst", 0, 5, "h2");
    expect(on.text).toBe("## tekst");
    expect(selected(on)).toBe("## tekst");
    expect(toggleBlock(on.text, on.selStart, on.selEnd, "h2").text).toBe("tekst");
  });

  it("replaces another heading level", () => {
    expect(toggleBlock("## tekst", 0, 8, "h1").text).toBe("# tekst");
  });

  it("applies a bullet list to every selected line and removes it again", () => {
    const on = toggleBlock("a\nb", 0, 3, "bullet");
    expect(on.text).toBe("- a\n- b");
    expect(selected(on)).toBe("- a\n- b");
    expect(toggleBlock(on.text, on.selStart, on.selEnd, "bullet").text).toBe("a\nb");
  });

  it("numbers only non-empty lines of a numbered list", () => {
    expect(toggleBlock("a\n\nb", 0, 4, "numbered").text).toBe("1. a\n\n2. b");
  });

  it("adds a task marker and replaces a bullet with a task", () => {
    expect(toggleBlock("a", 0, 1, "task").text).toBe("- [ ] a");
    expect(toggleBlock("- [ ] a", 0, 7, "bullet").text).toBe("- a");
  });

  it("toggles a quote off", () => {
    expect(toggleBlock("> a", 0, 3, "quote").text).toBe("a");
  });

  it("does not include the line after a selection that ends with a newline", () => {
    expect(toggleBlock("a\nb", 0, 2, "bullet").text).toBe("- a\nb");
  });

  it("only changes the line the cursor is on", () => {
    expect(toggleBlock("one\ntwo\nthree", 5, 5, "quote").text).toBe("one\n> two\nthree");
  });
});

describe("insertLink", () => {
  it("wraps the selection as the link text and selects the url", () => {
    const e = insertLink("site", 0, 4);
    expect(e.text).toBe("[site](url)");
    expect(selected(e)).toBe("url");
  });

  it("inserts placeholder text when nothing is selected", () => {
    const e = insertLink("", 0, 0);
    expect(e.text).toBe("[tekst](url)");
    expect(selected(e)).toBe("url");
  });
});

describe("block inserts", () => {
  it("puts a code block on its own lines with the body selected", () => {
    const empty = insertCodeBlock("x", 1, 1);
    expect(empty.text).toBe("x\n\n```\ncode\n```");
    expect(selected(empty)).toBe("code");

    const wrapped = insertCodeBlock("x = 1", 0, 5);
    expect(wrapped.text).toBe("```\nx = 1\n```");
    expect(selected(wrapped)).toBe("x = 1");
  });

  it("inserts a table and selects the first header cell", () => {
    const e = insertTable("a", 1, 1);
    expect(e.text).toBe("a\n\n| Kop 1 | Kop 2 |\n| --- | --- |\n| Cel 1 | Cel 2 |");
    expect(selected(e)).toBe("Kop 1");
  });

  it("inserts a horizontal rule with blank lines around it", () => {
    expect(insertRule("a", 1, 1).text).toBe("a\n\n---");
    expect(insertRule("a\nb", 1, 1).text).toBe("a\n\n---\n\nb");
  });
});
