local renumber = require("vscode_typing.structure.renumber")
local resolver = require("vscode_typing.structure.resolver")

local api = vim.api

local M = {}

local function line_at(buf, row)
	return api.nvim_buf_get_lines(buf, row, row + 1, true)[1]
end

local function continue_in_quote(buf, item, row, col)
	if not item.quote or col < item.marker_end then
		return nil
	end
	local view = resolver.quote_view(buf, item.quote, row)
	return view and { view = view }
end

local function move_item(buf, item, row, col)
	local last = resolver.last_row(buf, item)
	if last == row or col <= item.col then
		return nil
	end
	local view
	if item.quote then
		view = resolver.quote_view(buf, item.quote, row)
	else
		view = resolver.list_view(item)
	end
	if not view or last >= view.first + #view.prefixes then
		return nil
	end
	return { view = view, itemLast = last }
end

local function open_above(buf, item, row)
	local line = line_at(buf, row)
	local marker = line:sub(item.col + 1, item.content_col or #line):gsub("%[[xX]%]", "[ ]")
	if not marker:find("%s$") then
		marker = marker .. " "
	end
	local own = { first = row, last = row, lines = { line:sub(1, item.col) .. marker } }
	local edits = { own }
	if item.number then
		local number = nil
		for _, sibling in ipairs(resolver.items(buf, item.node:parent())) do
			number = number or sibling.number
			local sibling_line = line_at(buf, sibling.row)
			if sibling.row == row then
				own.lines[1] = renumber.renumbered(own.lines[1], item, number)
				number = number + 1
			end
			local moved = renumber.renumbered(sibling_line, sibling, number)
			if moved ~= sibling_line and sibling.row == row then
				own.last, own.lines[2] = row + 1, moved
			elseif moved ~= sibling_line then
				edits[#edits + 1] = { first = sibling.row, last = sibling.row + 1, lines = { moved } }
			end
			number = number + 1
		end
	end
	return { edits = edits, cursor = { row, #own.lines[1] } }
end

---@param buf integer
---@param key string
---@param row integer
---@param col integer
---@return table?
function M.plan(buf, key, row, col)
	local root = resolver.root(buf)
	local item = root and resolver.item_at(buf, root, row)
	if not item then
		return nil
	end
	if key == "<CR>" or key == "<OpenBelow>" then
		return continue_in_quote(buf, item, row, col)
	elseif key == "<OpenAbove>" then
		return open_above(buf, item, row)
	end
	return move_item(buf, item, row, col)
end

return M
