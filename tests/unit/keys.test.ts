import { describe, expect, test } from "vite-plus/test";
import { literalKeys, moveCursor, remoteEditKeys, translate } from "../../engine/src/keys.ts";

const at = (line: number, character: number) => ({ line, character });
const segment = (before: string[], after: string[], undoStopBefore = false) => ({
  before,
  after,
  undoStopBefore,
});

describe("literal keys", () => {
  test("escape keycode and control characters", () => {
    expect(literalKeys("a<b\tc\nd\x01")).toBe("a<lt>b<C-V><Tab>c<CR>d<C-V>\x01");
  });
});

describe("cursor movement", () => {
  test("stays on the line with undo-safe arrows", () => {
    expect(moveCursor(["foo()"], at(0, 5), at(0, 4))).toBe("<C-G>U<Left>");
    expect(moveCursor(["foo()"], at(0, 3), at(0, 5))).toBe("<C-G>U<Right><C-G>U<Right>");
  });

  test("crosses lines through Home or End", () => {
    expect(moveCursor(["{", "  ", "}"], at(2, 0), at(1, 2))).toBe("<Up><End>");
    expect(moveCursor(["{", "  x", "}"], at(2, 0), at(1, 0))).toBe("<Up><Home>");
    expect(moveCursor(["{", "  xyz", "}"], at(0, 1), at(1, 1))).toBe("<Down><Home><C-G>U<Right>");
  });

  test("counts surrogate pairs as one character", () => {
    expect(moveCursor(["a😀b"], at(0, 4), at(0, 1))).toBe("<C-G>U<Left><C-G>U<Left>");
  });
});

describe("translate", () => {
  test("auto-close types the closer first so the typed opener is the last character inserted", () => {
    const result = translate([segment(["foo"], ["foo()"])], ["foo()"], at(0, 3), at(0, 4), false);
    expect(result).toEqual({ keys: ")<C-G>U<Left>(", remoteEdits: [] });
  });

  test("type-over only moves the cursor", () => {
    expect(translate([], ["foo()"], at(0, 4), at(0, 5), false)).toEqual({
      keys: "<C-G>U<Right>",
      remoteEdits: [],
    });
  });

  test("pair delete removes both sides of the cursor", () => {
    const result = translate([segment(["x()"], ["x"])], ["x"], at(0, 2), at(0, 1), false);
    expect(result.keys).toBe("<BS><Del>");
  });

  test("Enter between braces opens an indented line and returns to it", () => {
    const after = ["f() {", "  ", "}"];
    const result = translate([segment(["f() {}"], after)], after, at(0, 5), at(1, 2), false);
    expect(result.keys).toBe("<CR>  <CR><Up><End>");
  });

  test("outdent on a closing brace deletes the indentation before typing", () => {
    const result = translate(
      [segment(["{", "    "], ["{", "}"])],
      ["{", "}"],
      at(1, 4),
      at(1, 1),
      false,
    );
    expect(result.keys).toBe("<BS><BS><BS><BS>}");
  });

  test("deletes a surrogate pair with one Backspace", () => {
    const result = translate([segment(["a😀"], ["a"])], ["a"], at(0, 3), at(0, 1), false);
    expect(result.keys).toBe("<BS>");
  });

  test("edits away from the cursor become remote edits", () => {
    const before = ["a", "b", "c"];
    const after = ["A", "b", "c!"];
    const result = translate([segment(before, after)], after, at(2, 1), at(2, 2), false);
    expect(result.remoteEdits).toEqual([
      { kind: "text", row: 0, startCol: 0, endCol: 1, text: "A" },
    ]);
    expect(result.keys).toBe(`${remoteEditKeys(1)}!`);
  });

  test("undo stops become insert-mode undo breaks", () => {
    const segments = [segment(["foo"], ["foo("]), segment(["foo("], ["foo()"], true)];
    const result = translate(segments, ["foo()"], at(0, 3), at(0, 4), true);
    expect(result.keys).toBe("(<C-G>u)<C-G>U<Left><C-G>u");
  });
});

describe("line joins", () => {
  test("Backspace on an empty last line joins it to the line above", () => {
    const before = ["x", "  a", ""];
    const after = ["x", "  a"];
    expect(translate([segment(before, after)], after, at(2, 0), at(1, 3), false).keys).toBe("<BS>");
  });

  test("Delete at the end of a line pulls up an empty line", () => {
    const before = ["a", "", "b"];
    const after = ["a", "b"];
    expect(translate([segment(before, after)], after, at(0, 1), at(0, 1), false).keys).toBe(
      "<Del>",
    );
  });
});
