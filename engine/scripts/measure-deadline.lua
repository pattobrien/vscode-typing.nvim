local root = vim.env.VSCODE_TYPING_ROOT
vim.opt.rtp:prepend(root)
require("vscode_typing").setup({ timeout_ms = 2000 })
local transaction = require("vscode_typing.transaction")
local helper = require("vscode_typing.helper")
local api = vim.api

local function feed(keys)
	api.nvim_feedkeys(api.nvim_replace_termcodes(keys, true, true, true), "tx", false)
end

local function open(filetype, lines)
	vim.cmd("enew!")
	local buf = api.nvim_get_current_buf()
	api.nvim_buf_set_lines(buf, 0, -1, true, lines)
	vim.bo[buf].filetype = filetype
	vim.bo[buf].expandtab = true
	vim.bo[buf].shiftwidth = 2
	vim.bo[buf].tabstop = 2
	vim.wait(10000, function()
		local state = require("vscode_typing.buffer").states[buf]
		return state ~= nil and state.opened and helper.request("stats").warming == 0
	end, 5)
end

local function sample(keys, rounds)
	transaction.timings = {}
	for _ = 1, rounds do
		feed(keys)
	end
	return transaction.timings
end

vim.wait(10000, function()
	return helper.ready
end, 5)

local typescript = {}
for i = 1, 3000 do
	typescript[i] = ('const value%d = compute(%d, "text");'):format(i, i)
end
open("typescript", typescript)
feed("1500G")
sample('A<CR>if (a[i] > b) { call("x", [1, 2]); }', 5)
local ts = sample('A<CR>if (a[i] > b) { call("x", [1, 2]); }', 200)

open("markdown", { "# Notes", "", "1. one" })
feed("G")
sample("A<CR>item (a) [b]<CR><Tab>nested<CR><S-Tab>back", 3)
local md = sample("A<CR>item (a) [b]<CR><Tab>nested<CR><S-Tab>back", 200)

open("markdown", { "# Code", "", "```rust", "fn main() {}", "```" })
local cold = sample("4G$i(", 1)

io.stdout:write(vim.json.encode({
	typescript = ts,
	markdown = md,
	cold = cold,
	fallbacks = require("vscode_typing").status().fallbacks,
}))
vim.cmd("qa!")
