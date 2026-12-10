if vim.g.loaded_vscode_typing then
	return
end
vim.g.loaded_vscode_typing = true

local keymap = require("vscode_typing.keymap")
for _, key in ipairs(keymap.special) do
	keymap.define_plug(key)
end
keymap.define_open_plugs()

vim.keymap.set("i", "<Plug>(vscode-typing-retype)", function()
	require("vscode_typing.transaction").retype_pending()
end, { desc = "vscode-typing retype after abbreviation" })
