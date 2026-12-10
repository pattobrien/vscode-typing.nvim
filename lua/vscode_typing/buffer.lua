local config = require("vscode_typing.config")
local helper = require("vscode_typing.helper")
local keymap = require("vscode_typing.keymap")
local undo_stops = require("vscode_typing.undo_stops")

local api = vim.api

local M = { states = {} }

local buffer_guards = {
	autoindent = false,
	smartindent = false,
	cindent = false,
	lisp = false,
	indentexpr = "",
	indentkeys = "",
	cinkeys = "",
	softtabstop = 0,
}

local insert_guards = {
	smarttab = false,
	backspace = "indent,eol,start",
	delcombine = false,
	digraph = false,
	revins = false,
}

local guard

local function quietly(fn)
	local eventignore = vim.o.eventignore
	vim.o.eventignore = "OptionSet"
	fn()
	vim.o.eventignore = eventignore
end

local function enter_insert(buf)
	local state = M.states[buf]
	if not state or not state.opened or guard then
		return
	end
	local bo = vim.bo[buf]
	guard = { buf = buf, buffer = { formatoptions = bo.formatoptions }, global = {} }
	quietly(function()
		for name, value in pairs(buffer_guards) do
			guard.buffer[name] = bo[name]
			bo[name] = value
		end
		bo.formatoptions = (bo.formatoptions:gsub("[ro]", ""))
		for name, value in pairs(insert_guards) do
			guard.global[name] = vim.o[name]
			vim.o[name] = value
		end
	end)
end

M.enter_insert = enter_insert

local function leave_insert()
	if not guard then
		return
	end
	local saved = guard
	guard = nil
	quietly(function()
		if api.nvim_buf_is_valid(saved.buf) then
			for name, value in pairs(saved.buffer) do
				vim.bo[saved.buf][name] = value
			end
		end
		for name, value in pairs(saved.global) do
			vim.o[name] = value
		end
	end)
end

local function model_options(buf)
	local tabstop = vim.bo[buf].tabstop
	return {
		tabSize = tabstop,
		indentSize = vim.api.nvim_buf_call(buf, vim.fn.shiftwidth),
		insertSpaces = vim.bo[buf].expandtab,
	}
end

local function editor_options(buf)
	local options = vim.tbl_extend("force", config.options.editor or {}, vim.b[buf].vscode_typing_editor or {})
	return vim.tbl_isempty(options) and vim.empty_dict() or options
end

function M.reset(state)
	state.needs_reset = false
	helper.send(
		"reset",
		state.buf,
		api.nvim_buf_get_changedtick(state.buf),
		api.nvim_buf_get_lines(state.buf, 0, -1, true)
	)
end

local function is_typing()
	return api.nvim_get_mode().mode:sub(1, 1) == "i"
end

local function listen(state)
	if state.listening then
		return
	end
	state.listening = true
	local buf = state.buf
	api.nvim_buf_attach(buf, false, {
		on_lines = function(_, _, tick, first, last, new_last)
			if M.states[buf] ~= state then
				return true
			end
			if state.structure then
				local inserting = guard ~= nil and guard.buf == buf
				require("vscode_typing.structure.renumber").on_lines(buf, first, last, new_last, inserting)
			end
			local transaction = require("vscode_typing.transaction").active
			if transaction and transaction.buf == buf then
				transaction:touch(first, last, new_last)
				return
			end
			if state.open_sent then
				helper.send(
					"lines",
					buf,
					tick,
					first,
					last,
					api.nvim_buf_get_lines(buf, first, new_last, true),
					is_typing() and (state.edit_type or undo_stops.edit_types.typing_other)
				)
			end
		end,
		on_changedtick = function(_, _, tick)
			if M.states[buf] ~= state then
				return true
			end
			if state.open_sent then
				helper.send("tick", buf, tick)
			end
		end,
		on_reload = function()
			if M.states[buf] == state and state.open_sent then
				vim.schedule(function()
					M.reset(state)
					if state.structure then
						require("vscode_typing.structure.renumber").attach(buf)
					end
				end)
			end
		end,
		on_detach = function()
			state.listening = false
		end,
	})
end

local function open(state)
	state.opened = false
	state.open_sent = true
	helper.send(
		"open",
		state.buf,
		api.nvim_buf_get_changedtick(state.buf),
		state.language,
		api.nvim_buf_get_lines(state.buf, 0, -1, true),
		model_options(state.buf),
		editor_options(state.buf)
	)
	listen(state)
end

function M.open_all()
	for _, state in pairs(M.states) do
		if api.nvim_buf_is_valid(state.buf) then
			open(state)
		end
	end
end

function M.on_opened(buf, triggers, select_triggers, list_editing)
	local state = M.states[buf]
	if not state then
		return
	end
	state.opened = true
	state.triggers = triggers
	state.list_editing = list_editing
	state.structure = list_editing and config.structure_for(state.language)
	if state.structure then
		require("vscode_typing.structure.renumber").attach(buf)
	end
	if config.options.default_mappings then
		keymap.install(buf, triggers, select_triggers)
		require("vscode_typing.paste").install(buf)
	end
	if api.nvim_get_current_buf() == buf and is_typing() then
		enter_insert(buf)
	end
end

function M.on_open_failed(buf, reason)
	local state = M.states[buf]
	if state then
		M.detach(buf)
	end
	if reason ~= "unknown-language" then
		helper.notify_once("open-" .. reason, ("buffer %d not attached (%s)"):format(buf, reason))
	end
end

function M.attach(buf)
	local language = config.language_for(vim.bo[buf].filetype)
	local existing = M.states[buf]
	if existing and existing.language == language then
		return
	end
	if existing then
		M.detach(buf)
	end
	if not language or helper.given_up or vim.bo[buf].buftype ~= "" then
		return
	end
	local state = { buf = buf, language = language, opened = false, tracking = false }
	M.states[buf] = state
	helper.start()
	if helper.ready then
		open(state)
	end
end

function M.detach(buf)
	local state = M.states[buf]
	if not state then
		return
	end
	M.states[buf] = nil
	if state.structure then
		require("vscode_typing.structure.renumber").detach(buf)
	end
	if guard and guard.buf == buf then
		leave_insert()
	end
	if api.nvim_buf_is_valid(buf) then
		keymap.uninstall(buf)
		require("vscode_typing.paste").uninstall(buf)
	end
	helper.send("close", buf)
end

function M.detach_all()
	for buf in pairs(M.states) do
		M.detach(buf)
	end
end

function M.send_cursor(buf)
	local state = M.states[buf]
	if not state or not state.opened or not state.tracking then
		return
	end
	local cursor = api.nvim_win_get_cursor(0)
	helper.send("cursor", buf, cursor[1] - 1, cursor[2])
end

function M.send_options(buf)
	local state = M.states[buf]
	if state and state.open_sent then
		helper.send("options", buf, model_options(buf))
	end
end

function M.setup_autocmds()
	local group = api.nvim_create_augroup("vscode_typing", { clear = true })
	api.nvim_create_autocmd("FileType", {
		group = group,
		callback = function(event)
			M.attach(event.buf)
		end,
	})
	api.nvim_create_autocmd({ "BufWipeout", "BufUnload" }, {
		group = group,
		callback = function(event)
			M.detach(event.buf)
		end,
	})
	api.nvim_create_autocmd("InsertEnter", {
		group = group,
		callback = function(event)
			enter_insert(event.buf)
			local state = M.states[event.buf]
			if state then
				state.edit_type, state.refeeding = nil, nil
			end
		end,
	})
	api.nvim_create_autocmd("InsertCharPre", {
		group = group,
		callback = function(event)
			local state = M.states[event.buf]
			local transaction = require("vscode_typing.transaction").active
			if state and state.opened and not transaction and api.nvim_get_mode().mode == "i" then
				undo_stops.on_insert_char(state)
			end
		end,
	})
	api.nvim_create_autocmd("InsertLeave", {
		group = group,
		callback = function(event)
			require("vscode_typing.transaction").abandon()
			leave_insert()
			M.send_cursor(event.buf)
		end,
	})
	api.nvim_create_autocmd({ "CursorMoved", "CursorMovedI" }, {
		group = group,
		callback = function(event)
			M.send_cursor(event.buf)
		end,
	})
	if config.options.markdown.structure then
		api.nvim_create_autocmd("TextChanged", {
			group = group,
			callback = function(event)
				local state = M.states[event.buf]
				if state and state.structure then
					require("vscode_typing.structure.renumber").flush(event.buf)
				end
			end,
		})
	end
	api.nvim_create_autocmd("OptionSet", {
		group = group,
		pattern = { "shiftwidth", "tabstop", "expandtab" },
		callback = function()
			M.send_options(api.nvim_get_current_buf())
		end,
	})
	api.nvim_create_autocmd("VimLeavePre", {
		group = group,
		callback = helper.stop,
	})
	for _, buf in ipairs(api.nvim_list_bufs()) do
		if api.nvim_buf_is_loaded(buf) and vim.bo[buf].filetype ~= "" then
			M.attach(buf)
		end
	end
end

return M
