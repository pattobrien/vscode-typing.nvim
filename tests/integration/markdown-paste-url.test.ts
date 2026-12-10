import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import { configurationDefaults } from "../../markdown/src/language-features-manifest.ts";
import { luaJson, startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { mirrorFailures } from "../support/scenarios.ts";

const url = "https://example.com";
const pasteUrlAsLink = "paste_url_as_link";

const Outcome = z.object({
  lines: z.array(z.string()),
  cursor: z.tuple([z.number(), z.number()]),
  mode: z.string(),
  registers: z.record(z.string(), z.string()),
});
type Outcome = z.infer<typeof Outcome>;

type RegisterType = "c" | "l" | "b";

type Scenario = {
  lines: string[];
  keys: string;
  filetype?: string;
  unnamed?: string;
  named?: [name: string, text: string, type?: RegisterType];
  terminalPaste?: string;
  selection?: "inclusive" | "exclusive" | "old";
};

const watchedRegisters = ['"', "-", "0", "1", "a", "z"];

let linking: Nvim;
let native: Nvim;
beforeAll(async () => {
  linking = await startNvim({ markdown: { [pasteUrlAsLink]: "smartWithSelection" } });
  native = await startNvim({ markdown: { [pasteUrlAsLink]: "never" } });
});
afterAll(async () => {
  await linking.quit();
  await native.quit();
});

async function outcome(nvim: Nvim): Promise<Outcome> {
  const state = await nvim.state();
  const registers = await nvim.lua(`
    local registers = {}
    for _, name in ipairs(${luaJson(watchedRegisters)}) do
      registers[name] = vim.fn.getreg(name)
    end
    return registers
  `);
  return Outcome.parse({ lines: state.lines, cursor: state.cursor, mode: state.mode, registers });
}

async function play(nvim: Nvim, scenario: Scenario): Promise<Outcome> {
  const filetype = scenario.filetype ?? "markdown";
  await nvim.open({
    filetype,
    language: filetype,
    lines: scenario.lines,
    tabSize: 2,
    indentSize: 2,
    insertSpaces: true,
  });
  const [name, text, type] = scenario.named ?? ["a", ""];
  await nvim.lua(`
    vim.o.selection = ${luaJson(scenario.selection ?? "inclusive")}
    for _, name in ipairs({ "a", "z", "-", "1" }) do
      vim.fn.setreg(name, {})
    end
    vim.fn.setreg("0", ${luaJson(scenario.unnamed ?? "")}, 'c"')
    vim.fn.setreg(${luaJson(name)}, ${luaJson(text)}, ${luaJson(type ?? "c")})
  `);
  await nvim.input(scenario.keys);
  if (scenario.terminalPaste !== undefined)
    await nvim.client.request("nvim_paste", [scenario.terminalPaste, true, -1]);
  const result = await outcome(nvim);
  expect(mirrorFailures(await nvim.mirror(), "mirror")).toEqual([]);
  return result;
}

type Source = "unnamed" | "named" | "terminalPaste";

function pastedText(scenario: Scenario, source: Source): string | undefined {
  return source === "named" ? scenario.named?.[1] : scenario[source];
}

function withText(scenario: Scenario, source: Source, text: string): Scenario {
  if (source !== "named") return { ...scenario, [source]: text };
  const [name, , type] = scenario.named ?? ["a", ""];
  return { ...scenario, named: [name, text, type] };
}

async function expectSameAsNativePasteOf(
  link: string,
  scenario: Scenario,
  source: Source,
): Promise<Outcome> {
  const linked = await play(linking, scenario);
  const pasted = await play(native, withText(scenario, source, link));
  const registers = Object.fromEntries(
    Object.entries(linked.registers).map(([name, text]) => [
      name,
      text === pastedText(scenario, source) ? link : text,
    ]),
  );
  expect({ ...linked, registers }).toEqual(pasted);
  return linked;
}

async function expectUntouched(scenario: Scenario): Promise<Outcome> {
  const withFeature = await play(linking, scenario);
  expect(withFeature).toEqual(await play(native, scenario));
  return withFeature;
}

describe("pasting a URL over a Visual selection in Markdown makes a link", () => {
  test("p from the unnamed register links the selection and leaves it in the unnamed register", async () => {
    const result = await expectSameAsNativePasteOf(
      `[the](${url})`,
      { lines: ["see the docs now"], unnamed: url, keys: "wvep" },
      "unnamed",
    );
    expect(result.lines).toEqual([`see [the](${url}) docs now`]);
    expect(result.mode).toBe("n");
    expect(result.registers).toMatchObject({ '"': "the", "-": "the", "0": url, z: "" });
  });

  test("P links the selection and keeps every register", async () => {
    const result = await expectSameAsNativePasteOf(
      `[the](${url})`,
      { lines: ["see the docs now"], unnamed: url, keys: "wveP" },
      "unnamed",
    );
    expect(result.lines).toEqual([`see [the](${url}) docs now`]);
    expect(result.registers).toMatchObject({ '"': url, "-": "", "0": url, z: "" });
  });

  test("p from a named register links the selection", async () => {
    const result = await expectSameAsNativePasteOf(
      `[the docs](${url})`,
      { lines: ["see the docs now"], unnamed: "kept", named: ["a", url], keys: 'wvee"ap' },
      "named",
    );
    expect(result.lines).toEqual([`see [the docs](${url}) now`]);
    expect(result.registers).toMatchObject({ '"': "the docs", a: url, "0": "kept" });
  });

  test("P from a named register links the selection and keeps the unnamed register", async () => {
    const result = await expectSameAsNativePasteOf(
      `[the docs](${url})`,
      { lines: ["see the docs now"], unnamed: "kept", named: ["a", url], keys: 'wvee"aP' },
      "named",
    );
    expect(result.lines).toEqual([`see [the docs](${url}) now`]);
    expect(result.registers).toMatchObject({ '"': "kept", a: url, "-": "" });
  });

  test("the register borrowed for the put is restored when it is the source", async () => {
    const result = await play(linking, {
      lines: ["see the docs now"],
      named: ["z", url],
      keys: 'wve"zp',
    });
    expect(result.lines).toEqual([`see [the](${url}) docs now`]);
    expect(result.registers).toMatchObject({ '"': "the", z: url });
  });

  test("a terminal paste over a Visual selection links it", async () => {
    const result = await expectSameAsNativePasteOf(
      `[the](${url})`,
      { lines: ["see the docs now"], unnamed: "kept", keys: "wve", terminalPaste: url },
      "terminalPaste",
    );
    expect(result.lines).toEqual([`see [the](${url}) docs now`]);
    expect(result.mode).toBe("n");
    expect(result.registers).toMatchObject({ '"': "the", "-": "the" });
  });

  test("a terminal paste over a Select selection links it", async () => {
    const result = await expectSameAsNativePasteOf(
      `[the](${url})`,
      { lines: ["see the docs now"], keys: "wve<C-G>", terminalPaste: url },
      "terminalPaste",
    );
    expect(result.lines).toEqual([`see [the](${url}) docs now`]);
  });

  test("an exclusive selection links exactly the selected text", async () => {
    const put = await expectSameAsNativePasteOf(
      `[the](${url})`,
      { lines: ["see the docs now"], unnamed: url, keys: "wvlllp", selection: "exclusive" },
      "unnamed",
    );
    expect(put.lines).toEqual([`see [the](${url}) docs now`]);
    const pasted = await expectSameAsNativePasteOf(
      `[the](${url})`,
      {
        lines: ["see the docs now"],
        keys: "wvlll<C-G>",
        terminalPaste: url,
        selection: "exclusive",
      },
      "terminalPaste",
    );
    expect(pasted.lines).toEqual([`see [the](${url}) docs now`]);
  });

  test("a selection ending in a multibyte character is linked whole", async () => {
    const result = await expectSameAsNativePasteOf(
      `[thé döcs](${url})`,
      { lines: ["see thé döcs now"], unnamed: url, keys: "wveep" },
      "unnamed",
    );
    expect(result.lines).toEqual([`see [thé döcs](${url}) now`]);
  });

  test("a selection made backwards is linked", async () => {
    const result = await expectSameAsNativePasteOf(
      `[the](${url})`,
      { lines: ["see the docs now"], unnamed: url, keys: "wevbp" },
      "unnamed",
    );
    expect(result.lines).toEqual([`see [the](${url}) docs now`]);
  });

  test("one undo removes the link and one redo restores it", async () => {
    for (const scenario of [
      { lines: ["see the docs now"], unnamed: url, keys: "wvep" },
      { lines: ["see the docs now"], unnamed: url, keys: "wveP" },
      { lines: ["see the docs now"], keys: "wve", terminalPaste: url },
    ]) {
      await play(linking, scenario);
      await linking.input("u");
      expect((await outcome(linking)).lines).toEqual(["see the docs now"]);
      await linking.input("<C-R>");
      expect((await outcome(linking)).lines).toEqual([`see [the](${url}) docs now`]);
    }
  });

  test("a URL yanked as a whole line is linked inline, as VS Code does", async () => {
    const result = await play(linking, {
      lines: ["see the docs now"],
      named: ["a", url, "l"],
      keys: 'wve"ap',
    });
    expect(result.lines).toEqual([`see [the](${url}) docs now`]);
  });

  test("an image URL becomes an image, as VS Code does", async () => {
    const result = await play(linking, {
      lines: ["see the docs now"],
      unnamed: `${url}/cat.png`,
      keys: "wvep",
    });
    expect(result.lines).toEqual([`see ![the](${url}/cat.png) docs now`]);
  });

  test.each(["mdx", "rmd", "quarto"])("the link is made in a %s buffer", async (filetype) => {
    await linking.open({
      filetype,
      language: "markdown",
      lines: ["see the docs now"],
      tabSize: 2,
      indentSize: 2,
      insertSpaces: true,
    });
    await linking.lua(`vim.fn.setreg("a", ${luaJson(url)})`);
    await linking.input('wve"aP');
    expect((await outcome(linking)).lines).toEqual([`see [the](${url}) docs now`]);
  });
});

describe("repeating and replaying a link paste", () => {
  const lines = ["see the docs now", "and all rest too"];

  test("dot after P from a named register links the same amount of text again", async () => {
    await play(linking, { lines, named: ["a", url], keys: 'wve"aP' });
    await linking.input("j0w.");
    expect((await outcome(linking)).lines).toEqual([
      `see [the](${url}) docs now`,
      `and [all](${url}) rest too`,
    ]);
    await linking.input("u");
    expect((await outcome(linking)).lines).toEqual([`see [the](${url}) docs now`, lines[1]]);
  });

  test("dot after p from the unnamed register puts the replaced text, as Vim does", async () => {
    await play(linking, { lines, unnamed: url, keys: "wvep" });
    await linking.input("j0w.");
    const repeated = await outcome(linking);
    const link = `[the](${url})`;
    await play(native, { lines, unnamed: link, keys: "wvep" });
    await native.input("j0w.");
    expect({ ...repeated, registers: { ...repeated.registers, "0": link } }).toEqual(
      await outcome(native),
    );
    expect(repeated.lines).toEqual([`see [the](${url}) docs now`, "and the rest too"]);
    expect(repeated.registers).toMatchObject({ '"': "all" });
  });

  test("dot where a link is not wanted puts the register as plain Vim does", async () => {
    await play(linking, {
      lines: [lines[0] ?? "", "```", "and all rest too", "```"],
      named: ["a", url],
      keys: 'wve"aP',
    });
    await linking.input("jj0w.");
    expect((await outcome(linking)).lines).toEqual([
      `see [the](${url}) docs now`,
      "```",
      `and ${url} rest too`,
      "```",
    ]);
  });

  test("dot in a buffer that is not Markdown puts the register as plain Vim does", async () => {
    await play(linking, { lines, named: ["a", url], keys: 'wve"aP' });
    await linking.open({
      filetype: "typescript",
      language: "typescript",
      lines: ["const all = rest;"],
      tabSize: 2,
      indentSize: 2,
      insertSpaces: true,
    });
    await linking.input("w.");
    expect((await outcome(linking)).lines).toEqual([`const ${url} = rest;`]);
  });

  test("dot after a terminal paste inserts the pasted text, as Neovim does", async () => {
    await play(linking, { lines, keys: "wve", terminalPaste: url });
    await linking.input("j0w.");
    const repeated = await outcome(linking);
    expect(repeated.lines).toEqual([`see [the](${url}) docs now`, `and a${url}ll rest too`]);
    await play(native, { lines, keys: "wve", terminalPaste: url });
    await native.input("j0w.");
    expect((await outcome(native)).lines[1]).toBe(repeated.lines[1]);
  });

  test("a recorded macro replays the link paste", async () => {
    await play(linking, { lines, named: ["a", url], keys: 'qqwve"aPq' });
    await linking.input("j0@q");
    expect((await outcome(linking)).lines).toEqual([
      `see [the](${url}) docs now`,
      `and [all](${url}) rest too`,
    ]);
  });

  test("an explicit count of one still links", async () => {
    const result = await play(linking, { lines, unnamed: url, keys: "wve1P" });
    expect(result.lines[0]).toBe(`see [the](${url}) docs now`);
  });
});

describe("mappings and registers the user owns", () => {
  test.each(["p", "P"])("an existing Visual mapping of %s is left in place", async (key) => {
    await linking.lua(`vim.keymap.set("x", ${luaJson(key)}, "<Esc>", { desc = "mine" })`);
    try {
      const result = await play(linking, {
        lines: ["see the docs now"],
        unnamed: url,
        keys: `wve${key}`,
      });
      expect(result.lines).toEqual(["see the docs now"]);
      expect(
        await linking.lua(`return vim.fn.maparg(${luaJson(key)}, "x", false, true).desc`),
      ).toBe("mine");
    } finally {
      await linking.lua(`vim.keymap.del("x", ${luaJson(key)})`);
    }
  });

  test("the Visual mappings are removed when the buffer stops being Markdown", async () => {
    await play(linking, { lines: ["see the docs now"], keys: "" });
    expect(await linking.lua("return vim.fn.maparg('p', 'x', false, true).desc")).toBe(
      "vscode-typing paste p",
    );
    await linking.lua("vim.bo.filetype = 'text'");
    expect(
      await linking.lua("return { vim.fn.maparg('p', 'x'), vim.fn.maparg('P', 'x') }"),
    ).toEqual(["", ""]);
  });

  test("the unnamed register keeps pointing away from the borrowed register", async () => {
    await linking.open({
      filetype: "markdown",
      language: "markdown",
      lines: [url, "see the docs now"],
      tabSize: 2,
      indentSize: 2,
      insertSpaces: true,
    });
    await linking.input('"zy$jwvep');
    const result = await outcome(linking);
    expect(result.lines[1]).toBe(`see [the](${url}) docs now`);
    expect(result.registers).toMatchObject({ '"': "the", z: url });
  });
});

describe("the clipboard registers", () => {
  let clipboard: Nvim;
  beforeAll(async () => {
    clipboard = await startNvim({ markdown: { [pasteUrlAsLink]: "smartWithSelection" } });
    const provider = await clipboard.lua(`
      T.clipboard = { ["+"] = { { ${luaJson(url)} }, "v" }, ["*"] = { { "" }, "v" } }
      local function copy(name)
        return function(lines, regtype)
          T.clipboard[name] = { lines, regtype }
        end
      end
      local function paste(name)
        return function()
          return T.clipboard[name]
        end
      end
      vim.g.clipboard = {
        name = "vscode-typing-test",
        copy = { ["+"] = copy("+"), ["*"] = copy("*") },
        paste = { ["+"] = paste("+"), ["*"] = paste("*") },
      }
      return vim.fn["provider#clipboard#Executable"]()
    `);
    expect(provider).toBe("vscode-typing-test");
  });
  afterAll(async () => {
    await clipboard.quit();
  });

  async function openDocs() {
    await clipboard.open({
      filetype: "markdown",
      language: "markdown",
      lines: ["see the docs now"],
      tabSize: 2,
      indentSize: 2,
      insertSpaces: true,
    });
  }

  test("P from the plus register links the selection and leaves the clipboard alone", async () => {
    await openDocs();
    await clipboard.input('wve"+P');
    expect((await clipboard.state()).lines).toEqual([`see [the](${url}) docs now`]);
    expect(await clipboard.lua('return T.clipboard["+"]')).toEqual([[url], "v"]);
  });

  test("p with clipboard=unnamedplus links the selection and copies it, as Vim does", async () => {
    await openDocs();
    await clipboard.lua("vim.o.clipboard = 'unnamedplus'");
    await clipboard.input("wvep");
    expect((await clipboard.state()).lines).toEqual([`see [the](${url}) docs now`]);
    expect(await clipboard.lua('return T.clipboard["+"]')).toEqual([["the"], "v"]);
  });
});

describe("every other paste is the same as without the feature", () => {
  test.each<[string, Scenario]>([
    [
      "p of text that is not a URL",
      { lines: ["see the docs now"], unnamed: "plain text", keys: "wvep" },
    ],
    [
      "P of text that is not a URL",
      { lines: ["see the docs now"], unnamed: "plain text", keys: "wveP" },
    ],
    ["p of two URLs", { lines: ["see the docs now"], unnamed: `${url} ${url}`, keys: "wvep" }],
    ["p with no selection", { lines: ["see the docs now"], unnamed: url, keys: "wp" }],
    ["P with no selection", { lines: ["see the docs now"], unnamed: url, keys: "wP" }],
    [
      "p inside a fenced code block",
      { lines: ["```", "see the docs now", "```"], unnamed: url, keys: "jwvep" },
    ],
    [
      "P inside a fenced code block",
      { lines: ["```", "see the docs now", "```"], unnamed: url, keys: "jwveP" },
    ],
    ["p inside inline code", { lines: ["see `the docs` now"], unnamed: url, keys: "wlvep" }],
    [
      "p over an existing URL",
      { lines: ["see http://old.example now"], unnamed: url, keys: "wvEp" },
    ],
    [
      "p in a buffer that is not Markdown",
      { lines: ["see the docs now"], filetype: "typescript", unnamed: url, keys: "wvep" },
    ],
    [
      "p over a linewise selection",
      { lines: ["see the docs now", "more"], unnamed: url, keys: "Vp" },
    ],
    [
      "p over a blockwise selection",
      { lines: ["see the docs now", "and the rest too"], unnamed: url, keys: "w<C-V>ejp" },
    ],
    [
      "p over a selection spanning two lines",
      { lines: ["see the docs now", "and the rest too"], unnamed: url, keys: "wvjp" },
    ],
    [
      "p over a selection that includes the line break",
      { lines: ["see the docs now", "and the rest too"], unnamed: url, keys: "wv$p" },
    ],
    ["p over an empty line", { lines: ["", "next"], unnamed: url, keys: "vp" }],
    ["p with a count", { lines: ["see the docs now"], unnamed: url, keys: "wve3p" }],
    ["P with a count", { lines: ["see the docs now"], unnamed: url, keys: "wve2P" }],
    [
      "p from the black hole register",
      { lines: ["see the docs now"], unnamed: url, keys: 'wve"_p' },
    ],
    ["gp over a selection", { lines: ["see the docs now"], unnamed: url, keys: "wvegp" }],
    [
      "p over a selection in exclusive mode outside a link context",
      {
        lines: ["```", "see the docs now", "```"],
        unnamed: url,
        keys: "jwvlllp",
        selection: "exclusive",
      },
    ],
    [
      "a register paste in Insert mode",
      { lines: ["see the docs now"], named: ["a", url], keys: "wi<C-R>a<Esc>" },
    ],
    [
      "a terminal paste in Insert mode",
      { lines: ["see the docs now"], keys: "wi", terminalPaste: url },
    ],
    [
      "a terminal paste in Normal mode",
      { lines: ["see the docs now"], keys: "w", terminalPaste: url },
    ],
    [
      "a terminal paste of text that is not a URL over a selection",
      { lines: ["see the docs now"], keys: "wve", terminalPaste: "plain text" },
    ],
    [
      "a terminal paste of several lines over a selection",
      { lines: ["see the docs now"], keys: "wve", terminalPaste: `${url}\nsecond` },
    ],
    [
      "a terminal paste over a selection inside a fenced code block",
      { lines: ["```", "see the docs now", "```"], keys: "jwve", terminalPaste: url },
    ],
    [
      "a terminal paste over a linewise selection",
      { lines: ["see the docs now", "more"], keys: "V", terminalPaste: url },
    ],
    [
      "a terminal paste over a selection in a buffer that is not Markdown",
      { lines: ["see the docs now"], filetype: "typescript", keys: "wve", terminalPaste: url },
    ],
  ])("%s", async (_name, scenario) => {
    await expectUntouched(scenario);
  });

  test("a non-URL paste replaces the selection with the text", async () => {
    const result = await play(linking, {
      lines: ["see the docs now"],
      unnamed: "plain text",
      keys: "wvep",
    });
    expect(result.lines).toEqual(["see plain text docs now"]);
  });

  test("a URL pasted inside a fenced code block replaces the selection", async () => {
    const result = await play(linking, {
      lines: ["```", "see the docs now", "```"],
      unnamed: url,
      keys: "jwvep",
    });
    expect(result.lines).toEqual(["```", `see ${url} docs now`, "```"]);
  });

  test("a URL pasted with no selection is inserted as it is", async () => {
    const result = await play(linking, { lines: ["see the docs now"], unnamed: url, keys: "wP" });
    expect(result.lines).toEqual([`see ${url}the docs now`]);
  });

  test("a URL pasted over a selection in a buffer that is not Markdown replaces it", async () => {
    const result = await play(linking, {
      lines: ["see the docs now"],
      filetype: "typescript",
      unnamed: url,
      keys: "wvep",
    });
    expect(result.lines).toEqual([`see ${url} docs now`]);
  });

  test("no failure or fallback is recorded along the way", async () => {
    expect(await linking.lua("return T.notifications")).toEqual([]);
    const fallbacks = z
      .record(z.string(), z.number())
      .parse(await linking.lua("return require('vscode_typing.helper').fallbacks"));
    expect(Object.values(fallbacks).every((count) => count === 0)).toBe(true);
  });
});

describe("the option", () => {
  test("defaults to the default of VS Code's own setting", async () => {
    const upstream = configurationDefaults.get("markdown.editor.pasteUrlAsFormattedLink.enabled");
    expect(upstream).toBe("smartWithSelection");
    expect(
      await linking.lua(
        `return require("vscode_typing.config").defaults.markdown.${pasteUrlAsLink}`,
      ),
    ).toBe(upstream);
  });

  test("with never, a URL pasted over a selection replaces it", async () => {
    const put = await play(native, { lines: ["see the docs now"], unnamed: url, keys: "wvep" });
    expect(put.lines).toEqual([`see ${url} docs now`]);
    const pasted = await play(native, {
      lines: ["see the docs now"],
      keys: "wve",
      terminalPaste: url,
    });
    expect(pasted.lines).toEqual([`see ${url} docs now`]);
  });

  test("with never, no Visual mapping is installed and vim.paste is not wrapped", async () => {
    await play(native, { lines: ["text"], keys: "" });
    expect(
      await native.lua(
        "return { vim.fn.maparg('p', 'x'), vim.fn.maparg('P', 'x'), T.original_paste == vim.paste }",
      ),
    ).toEqual(["", "", true]);
  });

  test("a value without upstream tests is rejected", async () => {
    for (const value of ["smart", "always", "sometimes"]) {
      const [ok, message] = z
        .tuple([z.boolean(), z.string()])
        .parse(
          await linking.lua(
            `return { pcall(require("vscode_typing.config").set, { markdown = { ${pasteUrlAsLink} = ${luaJson(value)} } }) }`,
          ),
        );
      expect(ok).toBe(false);
      expect(message).toContain(pasteUrlAsLink);
    }
    expect(
      await linking.lua(
        `return require("vscode_typing.config").options.markdown.${pasteUrlAsLink}`,
      ),
    ).toBe("smartWithSelection");
  });
});
