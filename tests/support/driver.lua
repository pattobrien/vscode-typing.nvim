local api = vim.api

local T = { seq = 0, notifications = {} }
_G.T = T

T.original_paste = vim.paste

local original_notify = vim.notify
vim.notify = function(message, level, opts)
	T.notifications[#T.notifications + 1] = message
	return original_notify(message, level, opts)
end

function T.setup(opts)
	require("vscode_typing").setup(opts)
end

function T.done()
	T.seq = T.seq + 1
end

local function byte_col(line, utf16)
	if utf16 == 0 then
		return 0
	end
	return vim.str_byteindex(line, "utf-16", utf16, false)
end

local function utf16_col(line, byte)
	return vim.str_utfindex(line, "utf-16", byte, false)
end

function T.open(spec)
	local previous = api.nvim_get_current_buf()
	local buf = api.nvim_create_buf(true, false)
	api.nvim_win_set_buf(0, buf)
	if previous ~= buf and api.nvim_buf_is_valid(previous) then
		api.nvim_buf_delete(previous, { force = true })
	end
	api.nvim_buf_set_lines(buf, 0, -1, true, spec.lines)
	vim.b[buf].vscode_typing_editor = spec.editor
	require("vscode_typing.config").options.filetypes[spec.filetype] = spec.language
	vim.bo[buf].filetype = spec.filetype
	vim.bo[buf].expandtab = spec.insertSpaces
	vim.bo[buf].tabstop = spec.tabSize
	vim.bo[buf].shiftwidth = spec.indentSize
	local opened = vim.wait(10000, function()
		local state = require("vscode_typing.buffer").states[buf]
		return state ~= nil and state.opened
	end, 1)
	if not opened then
		error("buffer did not attach for " .. spec.filetype)
	end
	return buf
end

function T.place(row, col)
	local line = api.nvim_buf_get_lines(0, row, row + 1, true)[1]
	api.nvim_win_set_cursor(0, { row + 1, byte_col(line, col) })
end

function T.state()
	local cursor = api.nvim_win_get_cursor(0)
	local lines = api.nvim_buf_get_lines(0, 0, -1, true)
	local row = cursor[1] - 1
	return {
		lines = lines,
		cursor = { row, utf16_col(lines[row + 1], cursor[2]) },
		mode = api.nvim_get_mode().mode,
		seq = T.seq,
	}
end

function T.mirror()
	local buf = api.nvim_get_current_buf()
	local helper = require("vscode_typing.helper")
	local mirror = helper.request("mirror", buf)
	return {
		buffer = api.nvim_buf_get_lines(buf, 0, -1, true),
		mirror = mirror,
		stats = helper.request("stats"),
	}
end

function T.register_test_language(spec)
	return require("vscode_typing.helper").request("register_test_language", spec)
end

function T.motion_keys(row, col, shifted)
	local function key(name)
		return shifted and ("<S-" .. name .. ">") or ("<" .. name .. ">")
	end
	local cursor = api.nvim_win_get_cursor(0)
	local from_row = cursor[1] - 1
	local target = api.nvim_buf_get_lines(0, row, row + 1, true)[1]
	local target_byte = byte_col(target, col)
	if from_row ~= row then
		return key(row < from_row and "Up" or "Down"):rep(math.abs(row - from_row))
			.. key("Home")
			.. key("Right"):rep(vim.fn.strchars(target:sub(1, target_byte), true))
	end
	if target_byte > cursor[2] then
		return key("Right"):rep(vim.fn.strchars(target:sub(cursor[2] + 1, target_byte), true))
	end
	return key("Left"):rep(vim.fn.strchars(target:sub(target_byte + 1, cursor[2]), true))
end

function T.selection_anchor()
	if api.nvim_get_mode().mode ~= "s" then
		return vim.NIL
	end
	local v = vim.fn.getpos("v")
	local line = api.nvim_buf_get_lines(0, v[2] - 1, v[2], true)[1]
	return { v[2] - 1, utf16_col(line, v[3] - 1) }
end

function T.use_select_mode()
	vim.o.selection = "exclusive"
	vim.o.selectmode = "key"
	vim.o.keymodel = "startsel,stopsel"
end

function T.set_text(edits)
	for _, edit in ipairs(edits) do
		local lines = api.nvim_buf_get_lines(0, 0, -1, true)
		local start_col = byte_col(lines[edit.start_row + 1], edit.start_col)
		local end_col = byte_col(lines[edit.end_row + 1], edit.end_col)
		api.nvim_buf_set_text(
			0,
			edit.start_row,
			start_col,
			edit.end_row,
			end_col,
			vim.split(edit.text, "\n", { plain = true })
		)
	end
end

function T.paste(text)
	vim.paste(vim.split(text, "\n", { plain = true }), -1)
end

local wrapper_desc = "completion wrapper"

local function buffer_mapping(mode, key)
	local normalized = api.nvim_replace_termcodes(key, true, true, true)
	for _, mapping in ipairs(api.nvim_buf_get_keymap(0, mode)) do
		if api.nvim_replace_termcodes(mapping.lhs, true, true, true) == normalized and mapping.desc ~= wrapper_desc then
			return mapping
		end
	end
end

local function run_wrapped(mapping, key)
	if not mapping then
		return api.nvim_replace_termcodes(key, true, true, true)
	end
	if type(mapping.callback) == "function" then
		if mapping.expr ~= 1 then
			vim.schedule(mapping.callback)
			return
		end
		local expr = mapping.callback()
		if type(expr) == "string" and mapping.replace_keycodes == 1 then
			expr = api.nvim_replace_termcodes(expr, true, true, true)
		end
		return expr
	end
	local rhs = api.nvim_replace_termcodes(mapping.rhs, true, true, true)
	if mapping.expr == 1 then
		rhs = api.nvim_eval(rhs)
	end
	return rhs
end

function T.wrap_mappings_on_insert(keys_by_mode)
	api.nvim_create_autocmd("InsertEnter", {
		callback = function()
			for _, mapping in ipairs(api.nvim_buf_get_keymap(0, "i")) do
				if mapping.desc == wrapper_desc then
					return
				end
			end
			for mode, keys in pairs(keys_by_mode) do
				for _, key in ipairs(keys) do
					local previous = buffer_mapping(mode, key)
					api.nvim_buf_set_keymap(0, mode, key, "", {
						callback = function()
							return run_wrapped(previous, key)
						end,
						expr = true,
						silent = true,
						noremap = true,
						replace_keycodes = false,
						desc = wrapper_desc,
					})
				end
			end
		end,
	})
end

function T.feed(keys)
	api.nvim_feedkeys(api.nvim_replace_termcodes(keys, true, false, true), "tx", false)
end

function T.wait_ready()
	require("vscode_typing.helper").start()
	return vim.wait(10000, function()
		return require("vscode_typing.helper").ready
	end, 1)
end

return T
