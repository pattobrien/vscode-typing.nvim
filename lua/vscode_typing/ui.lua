local M = {}

local function completion_visible()
	if vim.fn.pumvisible() == 1 then
		return true
	end
	local cmp = package.loaded["cmp"]
	if cmp and cmp.visible() then
		return true
	end
	local blink = package.loaded["blink.cmp"]
	return blink ~= nil and blink.is_menu_visible()
end

local vim_modes = { i = "Insert", R = "Replace" }

function M.state(buf, mode)
	return {
		suggestWidgetVisible = completion_visible(),
		inSnippetMode = vim.snippet.active(),
		editorReadonly = vim.bo[buf].readonly or not vim.bo[buf].modifiable,
		vimMode = mode or vim_modes[vim.api.nvim_get_mode().mode:sub(1, 1)] or "Normal",
	}
end

return M
