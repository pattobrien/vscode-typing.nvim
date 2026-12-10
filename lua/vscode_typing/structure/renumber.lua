local resolver = require("vscode_typing.structure.resolver")

local api = vim.api

local M = {}

---@class vscode_typing.structure.Tracker
---@field shadow string[]
---@field seq integer
---@field pending? { first: integer, old_last: integer, new_last: integer, skip: boolean?, command: boolean? }
---@field applying? boolean

---@type table<integer, vscode_typing.structure.Tracker>
local trackers = {}

---@param buf integer
function M.attach(buf)
	trackers[buf] = {
		shadow = api.nvim_buf_get_lines(buf, 0, -1, true),
		seq = vim.fn.undotree(buf).seq_last,
	}
end

---@param buf integer
function M.detach(buf)
	trackers[buf] = nil
end

local function in_history(tracker)
	local seq = vim.fn.changenr()
	if seq < tracker.seq then
		return true
	end
	tracker.seq = seq
	return false
end

local function splice(lines, first, last, replacement)
	local shift = #replacement - (last - first)
	if shift ~= 0 then
		table.move(lines, last + 1, #lines, last + 1 + shift)
		for index = #lines, #lines + shift + 1, -1 do
			lines[index] = nil
		end
	end
	for index, line in ipairs(replacement) do
		lines[first + index] = line
	end
end

---@param buf integer
---@param first integer
---@param last integer
---@param new_last integer
---@param inserting boolean
function M.on_lines(buf, first, last, new_last, inserting)
	local tracker = trackers[buf]
	if not tracker then
		return M.attach(buf)
	end
	if tracker.applying then
		return splice(tracker.shadow, first, last, api.nvim_buf_get_lines(buf, first, new_last, true))
	end
	local pending = tracker.pending
	if not pending then
		pending = { first = first, old_last = last, new_last = new_last }
		tracker.pending = pending
	else
		if last > pending.new_last then
			pending.old_last = last - (pending.new_last - pending.old_last)
			pending.new_last = new_last
		else
			pending.new_last = pending.new_last + new_last - last
		end
		pending.first = math.min(pending.first, first)
	end
	if buf ~= api.nvim_get_current_buf() or in_history(tracker) then
		pending.skip = true
	elseif not (inserting and api.nvim_get_mode().mode:find("^[iR]")) then
		pending.command = true
	end
end

local function ordered_marker(line)
	local prefix, number, delimiter = line:match("^([ \t>]*)(%d+)([.)])")
	if prefix and line:find("^%s", #prefix + #number + 2) or prefix and #line == #prefix + #number + 1 then
		return prefix, tonumber(number), delimiter
	end
end

local function marker_signatures(lines)
	local signatures = {}
	for _, line in ipairs(lines) do
		local prefix, number, delimiter = ordered_marker(line)
		if prefix then
			signatures[#signatures + 1] = prefix .. number .. delimiter
		end
	end
	return signatures
end

local function marker_prefixes(lines)
	local prefixes
	for _, line in ipairs(lines) do
		local prefix = ordered_marker(line)
		if prefix then
			prefixes = prefixes or {}
			prefixes[prefix] = true
		end
	end
	return prefixes
end

---@param line string
---@param item vscode_typing.structure.Item
---@param number integer
---@return { row: integer, col: integer, end_col: integer, text: string }?
function M.marker_edit(line, item, number)
	if item.number == number then
		return nil
	end
	local old, gap = line:match("^(%d+[.)])( *)", item.col + 1)
	local text = number .. item.delimiter
	local width = #old + #gap
	if gap ~= "" then
		text = text .. (" "):rep(math.max(1, width - #text))
	end
	return { row = item.row, col = item.col, end_col = item.col + width, text = text }
end

---@param line string
---@param item vscode_typing.structure.Item
---@param number integer
---@return string
function M.renumbered(line, item, number)
	local edit = M.marker_edit(line, item, number)
	return edit and line:sub(1, edit.col) .. edit.text .. line:sub(edit.end_col + 1) or line
end

local function has_prefix(buf, items, prefixes)
	for _, item in ipairs(items) do
		if prefixes[api.nvim_buf_get_lines(buf, item.row, item.row + 1, true)[1]:sub(1, item.col)] then
			return true
		end
	end
	return false
end

local function changed_lists(buf, root, change)
	local lists, seen = {}, {}
	local function add(list, items)
		if not seen[list:id()] then
			seen[list:id()] = true
			lists[#lists + 1] = items or resolver.items(buf, list)
		end
	end
	for offset, line in ipairs(change.new) do
		if ordered_marker(line) then
			local item = resolver.item_at(buf, root, change.first + offset - 1)
			if item and item.number then
				add(item.node:parent())
			end
		end
	end
	if change.old_prefixes then
		for _, row in ipairs({ change.first - 1, change.new_last }) do
			if row >= 0 and row < change.line_count then
				for _, list in ipairs(resolver.lists_at(buf, root, row)) do
					local items = resolver.items(buf, list)
					if items[1] and items[1].number and has_prefix(buf, items, change.old_prefixes) then
						add(list, items)
					end
				end
			end
		end
	end
	return lists
end

local function old_start(buf, items, change)
	for _, line in ipairs(change.old) do
		local prefix, number = ordered_marker(line)
		if prefix and has_prefix(buf, items, { [prefix] = true }) then
			return number
		end
	end
end

local function start_number(buf, items, change)
	local head = items[1]
	if head.row < change.first then
		return head.number
	end
	local replaced = old_start(buf, items, change)
	if head.row >= change.new_last then
		return replaced or head.number
	end
	if replaced then
		local head_line = api.nvim_buf_get_lines(buf, head.row, head.row + 1, true)[1]
		return vim.list_contains(change.old, head_line) and replaced or head.number
	end
	for _, item in ipairs(items) do
		if item.row >= change.new_last then
			return item.number
		end
	end
	return head.number
end

local function tight(shadow_lines, new_lines, first)
	local head = 0
	while head < #shadow_lines and head < #new_lines and shadow_lines[head + 1] == new_lines[head + 1] do
		head = head + 1
	end
	local tail = 0
	while
		tail < #shadow_lines - head
		and tail < #new_lines - head
		and shadow_lines[#shadow_lines - tail] == new_lines[#new_lines - tail]
	do
		tail = tail + 1
	end
	return {
		first = first + head,
		new_last = first + #new_lines - tail,
		old = vim.list_slice(shadow_lines, head + 1, #shadow_lines - tail),
		new = vim.list_slice(new_lines, head + 1, #new_lines - tail),
	}
end

local function marker_edits(buf, change)
	if vim.deep_equal(marker_signatures(change.old), marker_signatures(change.new)) then
		return {}
	end
	local root = resolver.root(buf)
	if not root then
		return {}
	end
	change.old_prefixes = marker_prefixes(change.old)
	change.line_count = api.nvim_buf_line_count(buf)
	local edits = {}
	for _, items in ipairs(changed_lists(buf, root, change)) do
		local start = start_number(buf, items, change)
		for index, item in ipairs(items) do
			local line = api.nvim_buf_get_lines(buf, item.row, item.row + 1, true)[1]
			edits[#edits + 1] = M.marker_edit(line, item, start + index - 1)
		end
	end
	return edits
end

local function apply(buf, tracker, edits)
	if not pcall(vim.cmd.undojoin) then
		return
	end
	local start_mark, end_mark = api.nvim_buf_get_mark(buf, "["), api.nvim_buf_get_mark(buf, "]")
	table.sort(edits, function(a, b)
		return a.row > b.row or (a.row == b.row and a.col > b.col)
	end)
	tracker.applying = true
	for _, edit in ipairs(edits) do
		api.nvim_buf_set_text(buf, edit.row, edit.col, edit.row, edit.end_col, { edit.text })
	end
	tracker.applying = false
	api.nvim_buf_set_mark(buf, "[", start_mark[1], start_mark[2], {})
	api.nvim_buf_set_mark(buf, "]", end_mark[1], end_mark[2], {})
end

---@param buf integer
function M.flush(buf)
	local tracker = trackers[buf]
	local pending = tracker and tracker.pending
	if not pending then
		return
	end
	tracker.pending = nil
	if #tracker.shadow + pending.new_last - pending.old_last ~= api.nvim_buf_line_count(buf) then
		return M.attach(buf)
	end
	local old = vim.list_slice(tracker.shadow, pending.first + 1, pending.old_last)
	local new = api.nvim_buf_get_lines(buf, pending.first, pending.new_last, true)
	splice(tracker.shadow, pending.first, pending.old_last, new)
	if pending.skip or not pending.command or buf ~= api.nvim_get_current_buf() or in_history(tracker) then
		return
	end
	local change = tight(old, new, pending.first)
	if #change.old == 0 and #change.new == 0 then
		return
	end
	local edits = marker_edits(buf, change)
	if #edits > 0 then
		apply(buf, tracker, edits)
	end
end

return M
