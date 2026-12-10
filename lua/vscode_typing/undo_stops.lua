local M = {}

local api = vim.api

local edit_types = {
	other = 0,
	deleting_left = 2,
	deleting_right = 3,
	typing_other = 4,
	typing_first_space = 5,
	typing_consecutive_space = 6,
}
M.edit_types = edit_types

local function is_typing(type)
	return type == edit_types.typing_other
		or type == edit_types.typing_first_space
		or type == edit_types.typing_consecutive_space
end

local function normalized(type)
	if type == edit_types.typing_first_space or type == edit_types.typing_consecutive_space then
		return "space"
	end
	return type
end

function M.typing_operation(char, previous)
	if char ~= " " then
		return edit_types.typing_other
	end
	if previous == edit_types.typing_first_space or previous == edit_types.typing_consecutive_space then
		return edit_types.typing_consecutive_space
	end
	return edit_types.typing_first_space
end

function M.should_push_between(previous, current)
	if is_typing(previous) and not is_typing(current) then
		return true
	end
	if previous == edit_types.typing_first_space then
		return false
	end
	return normalized(previous) ~= normalized(current)
end

local undo_break = api.nvim_replace_termcodes("<C-G>u", true, true, true)
local expand_abbreviation = api.nvim_replace_termcodes("<C-]>", true, true, true)

function M.on_insert_char(state)
	local char = vim.v.char
	if state.refeeding == char then
		state.refeeding = nil
		return
	end
	local previous = state.edit_type
	local current = M.typing_operation(char, previous)
	state.edit_type = current
	if previous == nil or not M.should_push_between(previous, current) then
		return
	end
	local abbreviation = require("vscode_typing.transaction").abbreviation_ahead(char)
	state.refeeding = char
	vim.v.char = ""
	api.nvim_feedkeys(char, "ni", false)
	api.nvim_feedkeys(undo_break, "ni", false)
	if abbreviation then
		api.nvim_feedkeys(expand_abbreviation, "ni", false)
	end
end

return M
