local config = require("vscode_typing.config")
local helper = require("vscode_typing.helper")

local api = vim.api

local M = {}

local language = "markdown"
local scratch_register = "z"
local mapped_variable = "vscode_typing_paste_mapped"
local operators = { p = "put_after", P = "put_before" }
local reselect_marks = { char = "`[v`]", line = "'[V']", block = "`[\22`]" }

local pending

local function enabled()
	return config.paste_url_as_link() == "smartWithSelection"
end

local function attached(buf)
	local state = require("vscode_typing.buffer").states[buf]
	if enabled() and state and state.opened and state.language == language then
		return state
	end
end

local function is_after(a, b)
	return a[1] > b[1] or (a[1] == b[1] and a[2] > b[2])
end

---@param first integer[]
---@param second integer[]
---@param selection string
---@return integer[], integer[]
local function byte_range(first, second, selection)
	local start, finish = first, second
	if is_after(start, finish) then
		start, finish = finish, start
	end
	local from = { start[1] - 1, start[2] - 1 }
	local same = start[1] == finish[1] and start[2] == finish[2]
	if selection == "exclusive" and not same then
		return from, { finish[1] - 1, finish[2] - 1 }
	end
	local line = api.nvim_buf_get_lines(0, finish[1] - 1, finish[1], true)[1]
	if finish[2] <= #line then
		return from, { finish[1] - 1, finish[2] + vim.str_utf_end(line, finish[2]) }
	end
	if selection ~= "old" and finish[1] < api.nvim_buf_line_count(0) then
		return from, { finish[1], 0 }
	end
	return from, { finish[1] - 1, #line }
end

local function visual_range()
	local anchor, cursor = vim.fn.getpos("v"), vim.fn.getpos(".")
	if anchor[4] ~= 0 or cursor[4] ~= 0 then
		return nil
	end
	return byte_range({ anchor[2], anchor[3] }, { cursor[2], cursor[3] }, vim.o.selection)
end

local function operated_range()
	local start, finish = api.nvim_buf_get_mark(0, "["), api.nvim_buf_get_mark(0, "]")
	return byte_range({ start[1], start[2] + 1 }, { finish[1], finish[2] + 1 }, "inclusive")
end

---@return string?
local function link_for(start, finish, text)
	local buf = api.nvim_get_current_buf()
	local state = attached(buf)
	if not state or not start or text == "" then
		return nil
	end
	local reply = require("vscode_typing.transaction").exchange(state, function()
		return helper.paste(buf, api.nvim_buf_get_changedtick(buf), start, finish, text)
	end)
	return reply and reply.link or nil
end

local function put(reselect, register, key)
	vim.cmd.normal({ reselect .. '"' .. register .. key, bang = true })
end

local function put_link(reselect, link, key)
	local saved = vim.fn.getreginfo(scratch_register)
	saved.isunnamed = nil
	vim.fn.setreg(scratch_register, link, "c")
	local ok, failure = pcall(put, reselect, scratch_register, key)
	vim.fn.setreg(scratch_register, saved)
	if not ok then
		error(failure, 0)
	end
end

local function with_inclusive_selection(run)
	local selection = vim.o.selection
	vim.cmd("noautocmd set selection=inclusive")
	local ok, failure = pcall(run)
	vim.cmd("noautocmd set selection=" .. selection)
	if not ok then
		error(failure, 0)
	end
end

local function take_pending()
	local taken = pending
	pending = nil
	local buf = api.nvim_get_current_buf()
	if taken and taken.buf == buf and taken.tick == api.nvim_buf_get_changedtick(buf) then
		return taken.link
	end
end

local function operator(key)
	return function(kind)
		local link = take_pending()
		if link then
			return put_link("gv", link, key)
		end
		local register = vim.v.register
		if kind == "char" and register ~= "=" then
			local start, finish = operated_range()
			link = link_for(start, finish, vim.fn.getreg(register))
		end
		with_inclusive_selection(function()
			if link then
				put_link(reselect_marks[kind], link, key)
			else
				put(reselect_marks[kind], register, key)
			end
		end)
	end
end

for key, name in pairs(operators) do
	M[name] = operator(key)
end

local function visual_put(key)
	return function()
		local register = vim.v.register
		if vim.fn.mode() ~= "v" or vim.v.count > 1 or register == "=" then
			return key
		end
		local start, finish = visual_range()
		local link = link_for(start, finish, vim.fn.getreg(register))
		if not link then
			return key
		end
		local buf = api.nvim_get_current_buf()
		pending = { buf = buf, tick = api.nvim_buf_get_changedtick(buf), link = link }
		vim.o.operatorfunc = "v:lua.require'vscode_typing.paste'." .. operators[key]
		return "g@"
	end
end

local function description(key)
	return "vscode-typing paste " .. key
end

local function mapping(buf, key)
	return api.nvim_buf_call(buf, function()
		return vim.fn.maparg(key, "x", false, true)
	end)
end

function M.install(buf)
	M.uninstall(buf)
	local state = require("vscode_typing.buffer").states[buf]
	if not enabled() or not state or state.language ~= language then
		return
	end
	local mapped = {}
	for key in pairs(operators) do
		if next(mapping(buf, key)) == nil then
			vim.keymap.set("x", key, visual_put(key), { buffer = buf, expr = true, desc = description(key) })
			mapped[#mapped + 1] = key
		end
	end
	vim.b[buf][mapped_variable] = mapped
end

function M.uninstall(buf)
	for _, key in ipairs(vim.b[buf][mapped_variable] or {}) do
		local existing = mapping(buf, key)
		if existing.buffer == 1 and existing.desc == description(key) then
			vim.keymap.del("x", key, { buffer = buf })
		end
	end
	vim.b[buf][mapped_variable] = nil
end

local function pasted_lines(lines, phase)
	if phase ~= -1 or not api.nvim_get_mode().mode:find("^[vs]") then
		return lines
	end
	local start, finish = visual_range()
	local link = link_for(start, finish, table.concat(lines, "\n"))
	return link and { link } or lines
end

local hooked = false

function M.setup()
	if hooked or not enabled() then
		return
	end
	hooked = true
	vim.paste = (function(overridden)
		return function(lines, phase)
			return overridden(pasted_lines(lines, phase), phase)
		end
	end)(vim.paste)
end

return M
