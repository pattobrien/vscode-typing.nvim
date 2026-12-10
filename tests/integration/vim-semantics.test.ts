import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vite-plus/test";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { expectBuffer, openTypeScript } from "../support/typescript.ts";

let nvim: Nvim;
beforeAll(async () => {
  nvim = await startNvim();
});
afterAll(async () => {
  await nvim.quit();
});

describe("dot-repeat", () => {
  beforeEach(async () => {
    await openTypeScript(nvim, ["a", "b"]);
  });

  test("after auto-close", async () => {
    await nvim.input("Afoo(<Esc>j.");
    await expectBuffer(nvim, ["afoo()", "bfoo()"]);
  });

  test("after type-over", async () => {
    await nvim.input("A(x)y<Esc>j.");
    await expectBuffer(nvim, ["a(x)y", "b(x)y"]);
  });

  test("after pair delete", async () => {
    await nvim.input("A(<BS>z<Esc>j.");
    await expectBuffer(nvim, ["az", "bz"]);
  });

  test("after Enter between brackets", async () => {
    await nvim.input("A {<CR>x<Esc>G.");
    await expectBuffer(nvim, ["a {", "  x", "}", "b {", "  x", "}"]);
  });

  test("after Enter following an open brace", async () => {
    await openTypeScript(nvim, ["a {", "b {"]);
    await nvim.input("A<CR>x<Esc>G.");
    await expectBuffer(nvim, ["a {", "  x", "b {", "  x"]);
  });
});

describe("counts, undo and macros", () => {
  test("count insert repeats the typed text", async () => {
    await openTypeScript(nvim);
    await nvim.input("3ia(<Esc>");
    await expectBuffer(nvim, ["a(a(a()))"]);
  });

  test("one undo after foo(bar) leaves foo, as VS Code's undo stops do", async () => {
    await openTypeScript(nvim);
    await nvim.input("ifoo(bar)<Esc>");
    await expectBuffer(nvim, ["foo(bar)"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["foo"]);
    await nvim.input("u");
    await expectBuffer(nvim, [""]);
  });

  test("undo stops between typed words follow VS Code without breaking dot-repeat", async () => {
    await openTypeScript(nvim, ["x", "y"]);
    await nvim.input("Aab cd  ef<Esc>");
    await nvim.input("j.");
    await expectBuffer(nvim, ["xab cd  ef", "yab cd  ef"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["xab cd  ef", "y"]);
    await nvim.input("ku");
    await expectBuffer(nvim, ["xab cd  ", "y"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["xab cd", "y"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["xab", "y"]);
  });

  test("undo stops between typed words survive macro replay", async () => {
    await openTypeScript(nvim, ["x", "y"]);
    await nvim.input("qqAab cd<Esc>jq@q");
    await expectBuffer(nvim, ["xab cd", "yab cd"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["xab cd", "yab"]);
  });

  test("macro record and replay", async () => {
    await openTypeScript(nvim, ["a", "b", "c"]);
    await nvim.input("qqA(x<Esc>jq@q");
    await nvim.input("j@@");
    await expectBuffer(nvim, ["a(x)", "b(x)", "c(x)"]);
  });
});

describe("Vim insert-mode features", () => {
  test("abbreviation on an unmapped trigger key", async () => {
    await openTypeScript(nvim);
    await nvim.lua("vim.cmd('iabbrev <buffer> fn function')");
    await nvim.input("ifn x");
    await expectBuffer(nvim, ["function x"]);
  });

  test("abbreviation on a mapped trigger key", async () => {
    await openTypeScript(nvim);
    await nvim.lua("vim.cmd('iabbrev <buffer> fn function')");
    await nvim.input("ifn(");
    await expectBuffer(nvim, ["function()"]);
  });

  test("InsertCharPre fires for unmapped keys", async () => {
    await openTypeScript(nvim);
    await nvim.lua(
      "_G.typed = {}; vim.api.nvim_create_autocmd('InsertCharPre', { buffer = 0, callback = function() table.insert(_G.typed, vim.v.char) end })",
    );
    await nvim.input("iab(c");
    await expectBuffer(nvim, ["ab(c)"]);
    expect(await nvim.lua("return _G.typed")).toEqual(expect.arrayContaining(["a", "b", "c"]));
  });

  test("an auto-closed opener is the last character Vim sees before the text change", async () => {
    await openTypeScript(nvim);
    await nvim.lua(
      `vim.g.typed_before_change = {}
       local last = ""
       local group = vim.api.nvim_create_augroup("typed_before_change", {})
       vim.api.nvim_create_autocmd("InsertCharPre", { group = group, buffer = 0, callback = function() last = vim.v.char end })
       vim.api.nvim_create_autocmd("TextChangedI", { group = group, buffer = 0, callback = function()
         local seen = vim.g.typed_before_change
         seen[#seen + 1] = last
         vim.g.typed_before_change = seen
       end })`,
    );
    await nvim.input("ifoo(");
    await expectBuffer(nvim, ["foo()"]);
    await nvim.input('"');
    await expectBuffer(nvim, ['foo("")']);
    expect(
      await nvim.lua(
        "local seen = vim.g.typed_before_change return { seen[#seen - 1], seen[#seen] }",
      ),
    ).toEqual(["(", '"']);
    await nvim.input("<Esc>");
  });

  test("insert-mode register paste is literal and keeps the mirror", async () => {
    await openTypeScript(nvim);
    await nvim.lua("vim.fn.setreg('a', 'x(y')");
    await nvim.input("i<C-R>a)");
    await expectBuffer(nvim, ["x(y)"]);
  });

  test("<C-o> command mid-insert keeps type-over working", async () => {
    await openTypeScript(nvim);
    await nvim.input("ifoo(<C-o>:let g:mid = 1<CR>bar)");
    await expectBuffer(nvim, ["foo(bar)"]);
    expect((await nvim.state()).cursor).toEqual([0, 8]);
  });

  test("visual-block insert does not corrupt the mirror", async () => {
    await openTypeScript(nvim, [" a", " b", " c"]);
    await nvim.input("<C-v>jjI(<Esc>");
    await expectBuffer(nvim, ["() a", "() b", "() c"]);
    await nvim.input("A(");
    await expectBuffer(nvim, ["() a()", "() b", "() c"]);
  });
});

describe("normal mode keeps Vim's own indentation", () => {
  test("cc uses the buffer's indent settings outside insert mode", async () => {
    await openTypeScript(nvim, ["function f() {", "  a;", "}"]);
    await nvim.input("jccy;<Esc>");
    await expectBuffer(nvim, ["function f() {", "  y;", "}"]);
  });
});
