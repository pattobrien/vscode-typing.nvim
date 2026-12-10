local api = vim.api

local M = {}

---@class vscode_typing.structure.Item
---@field node TSNode
---@field row integer
---@field col integer
---@field marker_end integer
---@field content_col? integer
---@field task boolean
---@field number? integer
---@field delimiter? string
---@field quote? TSNode

local opaque = {
	fenced_code_block = true,
	indented_code_block = true,
	html_block = true,
	pipe_table = true,
	minus_metadata = true,
	plus_metadata = true,
}

---@param buf integer
---@return TSNode?
function M.root(buf)
	local ok, parser = pcall(vim.treesitter.get_parser, buf, "markdown")
	if not ok or not parser then
		return nil
	end
	local tree = parser:parse()[1]
	return tree and tree:root()
end

local function line_at(buf, row)
	return api.nvim_buf_get_lines(buf, row, row + 1, true)[1]
end

local function enclosing(node, kind)
	node = node:parent()
	while node and node:type() ~= kind do
		node = node:parent()
	end
	return node
end

---@param buf integer
---@param node TSNode
---@return vscode_typing.structure.Item?
function M.describe(buf, node)
	local item = { node = node, task = false }
	for child in node:iter_children() do
		local kind = child:type()
		local row, col, _, end_col = child:range()
		if not item.row and kind:find("^list_marker") then
			local indent, number, delimiter = line_at(buf, row):sub(col + 1, end_col):match("^(%s*)(%d*)([.)]?)")
			item.row, item.col, item.marker_end = row, col + #indent, end_col
			number = tonumber(number)
			if number then
				item.number, item.delimiter = number, delimiter
			end
		elseif item.row and kind:find("^task_list_marker") then
			item.task = true
		elseif item.row and kind ~= "block_continuation" then
			if row == item.row then
				item.content_col = col
			end
			break
		end
	end
	if not item.row then
		return nil
	end
	item.quote = enclosing(node, "block_quote")
	return item
end

---@param buf integer
---@param root TSNode
---@param row integer
---@return TSNode?
local function innermost(buf, root, row)
	local stripped = line_at(buf, row):gsub("%s+$", "")
	local col = math.max(#stripped - 1, 0)
	return root:named_descendant_for_range(row, col, row, col)
end

---@param buf integer
---@param root TSNode
---@param row integer
---@return vscode_typing.structure.Item?
function M.item_at(buf, root, row)
	local node = innermost(buf, root, row)
	while node do
		local kind = node:type()
		if opaque[kind] then
			return nil
		end
		if kind == "list_item" then
			local item = M.describe(buf, node)
			return item and item.row == row and item or nil
		end
		node = node:parent()
	end
	return nil
end

---@param buf integer
---@param root TSNode
---@param row integer
---@return TSNode[]
function M.lists_at(buf, root, row)
	local lists = {}
	local node = innermost(buf, root, row)
	while node do
		if node:type() == "list" then
			lists[#lists + 1] = node
		end
		node = node:parent()
	end
	return lists
end

---@param buf integer
---@param list TSNode
---@return vscode_typing.structure.Item[]
function M.items(buf, list)
	local items = {}
	for child in list:iter_children() do
		if child:type() == "list_item" then
			items[#items + 1] = M.describe(buf, child)
		end
	end
	return items
end

local function is_blank(line)
	return line:find("^[%s>]*$") ~= nil
end

---@param buf integer
---@param item vscode_typing.structure.Item
---@return integer
function M.last_row(buf, item)
	local first, _, last = item.node:range()
	local lines = api.nvim_buf_get_lines(buf, first, last, false)
	local count = #lines
	while count > 1 and is_blank(lines[count]) do
		count = count - 1
	end
	return first + count - 1
end

---@class vscode_typing.structure.View
---@field first integer
---@field prefixes integer[]

---@param item vscode_typing.structure.Item
---@return vscode_typing.structure.View
function M.list_view(item)
	local list = item.node:parent()
	local node = list
	while node do
		if node:type() == "list" then
			list = node
		end
		node = node:parent()
	end
	local first, _, last = list:range()
	local prefixes = {}
	for index = 1, last - first do
		prefixes[index] = 0
	end
	return { first = first, prefixes = prefixes }
end

---@param buf integer
---@param quote TSNode
---@param row integer
---@return vscode_typing.structure.View?
function M.quote_view(buf, quote, row)
	local depth = 0
	local node = quote
	while node do
		if node:type() == "block_quote" then
			depth = depth + 1
		end
		node = node:parent()
	end
	local pattern = "^" .. ("[ \t]*>"):rep(depth) .. " ?"
	local first, _, last = quote:range()
	local prefixes = {}
	for index, line in ipairs(api.nvim_buf_get_lines(buf, first, last, false)) do
		local _, prefix_end = line:find(pattern)
		if not prefix_end then
			if first + index - 1 <= row then
				return nil
			end
			break
		end
		prefixes[index] = prefix_end
	end
	return { first = first, prefixes = prefixes }
end

return M
