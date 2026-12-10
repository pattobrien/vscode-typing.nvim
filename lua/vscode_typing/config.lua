---@class vscode_typing.EditorOptions
---@field autoClosingBrackets? "always"|"languageDefined"|"beforeWhitespace"|"never"
---@field autoClosingQuotes? "always"|"languageDefined"|"beforeWhitespace"|"never"
---@field autoClosingComments? "always"|"languageDefined"|"beforeWhitespace"|"never"
---@field autoClosingDelete? "always"|"auto"|"never"
---@field autoClosingOvertype? "always"|"auto"|"never"
---@field autoSurround? "languageDefined"|"quotes"|"brackets"|"never"
---@field autoIndent? "none"|"keep"|"brackets"|"advanced"|"full"
---@field useTabStops? boolean
---@field stickyTabStops? boolean
---@field trimWhitespaceOnDelete? boolean
---@field trimAutoWhitespace? boolean
---@field wordSeparators? string

---@class vscode_typing.MarkdownOptions
---@field paste_url_as_link? "never"|"smartWithSelection"
---@field structure? boolean

---@class vscode_typing.Options
---@field node? string
---@field filetypes? table<string, string|false>
---@field default_mappings? boolean
---@field timeout_ms? integer
---@field editor? vscode_typing.EditorOptions
---@field verify? boolean
---@field markdown? vscode_typing.MarkdownOptions

local M = {}

---@type vscode_typing.Options
M.defaults = {
	node = "node",
	filetypes = {},
	default_mappings = true,
	timeout_ms = 100,
	editor = {},
	verify = false,
	markdown = { paste_url_as_link = "smartWithSelection", structure = false },
}

---@type vscode_typing.Options
M.options = vim.deepcopy(M.defaults)

M.root = vim.fn.fnamemodify(debug.getinfo(1, "S").source:sub(2), ":p:h:h:h")
M.engine = M.root .. "/engine/dist/main.mjs"

---@param opts vscode_typing.Options?
function M.set(opts)
	local options = vim.tbl_deep_extend("force", vim.deepcopy(M.defaults), opts or {})
	vim.validate("markdown.paste_url_as_link", options.markdown.paste_url_as_link, function(value)
		return value == "never" or value == "smartWithSelection"
	end, '"never" or "smartWithSelection"')
	M.options = options
end

---@return "never"|"smartWithSelection"
function M.paste_url_as_link()
	return M.options.markdown.paste_url_as_link
end

---@param language string
---@return boolean
function M.structure_for(language)
	return M.options.markdown.structure == true and language == "markdown"
end

---@param filetype string
---@return string?
function M.language_for(filetype)
	local override = M.options.filetypes[filetype]
	if override == false then
		return nil
	end
	return override or require("vscode_typing.filetypes")[filetype]
end

return M
