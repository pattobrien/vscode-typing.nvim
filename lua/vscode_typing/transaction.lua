local config = require("vscode_typing.config")
local helper = require("vscode_typing.helper")
local keymap = require("vscode_typing.keymap")

local api = vim.api

local M = { active = nil, retype = nil, timings = {} }

local max_timings = 20000

local function termcodes(keys)
	return api.nvim_replace_termcodes(keys, true, true, true)
end

local commit_keys = termcodes('<Cmd>lua require("vscode_typing.transaction").commit()<CR>')
local retype_keys = termcodes("<Plug>(vscode-typing-retype)")
local expand_abbreviation_keys = termcodes("<C-]>")

local Transaction = {}
Transaction.__index = Transaction

function Transaction:touch(first, last, new_last)
	if not self.first then
		self.first, self.last = first, new_last
		return
	end
	if self.last <= first then
		self.last = new_last
	elseif self.last >= last then
		self.last = self.last + new_last - last
	else
		self.last = new_last
	end
	self.last = math.max(self.last, new_last)
	self.first = math.min(self.first, first)
end

function Transaction:restore()
	if self.formatoptions and api.nvim_buf_is_valid(self.buf) then
		vim.bo[self.buf].formatoptions = self.formatoptions
	end
end

local function suspend_auto_wrap(transaction)
	local bo = vim.bo[transaction.buf]
	if (bo.textwidth > 0 or bo.wrapmargin > 0) and bo.formatoptions:find("[tca]") then
		transaction.formatoptions = bo.formatoptions
		bo.formatoptions = (bo.formatoptions:gsub("[tca]", ""))
	end
end

local function plain(key)
	api.nvim_feedkeys(termcodes(keymap.lhs(key)), "ni", false)
end

local function is_special(key)
	return #key > 1 and key:sub(1, 1) == "<"
end

function M.abbreviation_ahead(key)
	if key == "<BS>" or key == "<Del>" or key == "<S-Tab>" then
		return false
	end
	if not is_special(key) and vim.fn.match(key, [[\k]]) == 0 then
		return false
	end
	local col = api.nvim_win_get_cursor(0)[2]
	local word = vim.fn.matchstr(api.nvim_get_current_line():sub(1, col), [[\k\+$]])
	return word ~= "" and vim.fn.maparg(word, "i", true) ~= ""
end

local function record_timing(started)
	if #M.timings >= max_timings then
		M.timings = {}
	end
	M.timings[#M.timings + 1] = (vim.uv.hrtime() - started) / 1e6
end

local run_selected_keys = termcodes('<Cmd>lua require("vscode_typing.transaction").run_selected()<CR>')

local function is_after(a, b)
	return a[1] > b[1] or (a[1] == b[1] and a[2] > b[2])
end

local function line_at(row)
	return api.nvim_buf_get_lines(0, row, row + 1, true)[1]
end

local function current_selection()
	if api.nvim_get_mode().mode ~= "s" then
		return nil
	end
	local v = vim.fn.getpos("v")
	local cursor = api.nvim_win_get_cursor(0)
	local anchor, active = { v[2] - 1, v[3] - 1 }, { cursor[1] - 1, cursor[2] }
	if vim.o.selection ~= "exclusive" then
		local later = is_after(anchor, active) and anchor or active
		local line = line_at(later[1])
		if later[2] < #line then
			later[2] = later[2] + vim.str_utf_end(line, later[2] + 1) + 1
		end
	end
	return { anchor = anchor, active = active }
end

local function select_keys(anchor)
	local cursor = api.nvim_win_get_cursor(0)
	local start, finish = { anchor[1], anchor[2] }, { cursor[1] - 1, cursor[2] }
	if vim.o.selection ~= "exclusive" then
		local later = is_after(start, finish) and start or finish
		if later[2] == 0 then
			return ""
		end
		later[2] = later[2] - 1 + vim.str_utf_start(line_at(later[1]), later[2])
	end
	api.nvim_buf_set_mark(0, "<", start[1] + 1, start[2], {})
	api.nvim_buf_set_mark(0, ">", finish[1] + 1, finish[2], {})
	return "<C-O>gv<C-G>"
end

function M.reselect(row, col)
	api.nvim_feedkeys(termcodes(select_keys({ row, col })), "ni", false)
end

local list_keys = { ["<CR>"] = true, ["<Tab>"] = true, ["<S-Tab>"] = true, ["<BS>"] = true }

local structure_keys =
	{ ["<CR>"] = true, ["<Tab>"] = true, ["<S-Tab>"] = true, ["<OpenBelow>"] = true, ["<OpenAbove>"] = true }

local function key_extras(state, key, cursor, anchor, mode)
	local extras = vim.empty_dict()
	extras.anchor = anchor
	if state.list_editing and (list_keys[key] or mode) then
		extras.ui = require("vscode_typing.ui").state(state.buf, mode)
	end
	if state.structure and structure_keys[key] and not anchor then
		extras.structure = require("vscode_typing.structure.rules").plan(state.buf, key, cursor[1], cursor[2])
	end
	return extras
end

function M.exchange(state, send)
	local reply, failure = send()
	if reply and reply.resync then
		require("vscode_typing.buffer").reset(state)
		reply, failure = send()
	end
	if reply and not reply.resync and not reply.error then
		return reply
	end
	state.needs_reset = true
	helper.record_fallback(reply and reply.error and "error" or failure or "resync", reply and reply.error)
end

local function request(state, key, cursor, extras)
	local buf = state.buf
	return M.exchange(state, function()
		return helper.key(buf, api.nvim_buf_get_changedtick(buf), cursor[1], cursor[2], key, extras)
	end)
end

local function begin(state, reply)
	state.tracking = reply.tracking
	state.edit_type = reply.editType
	local transaction = setmetatable({ buf = state.buf, remote = reply.remote }, Transaction)
	suspend_auto_wrap(transaction)
	M.active = transaction
end

local snippet_jumps = { ["<Tab>"] = 1, ["<S-Tab>"] = -1 }

function M.run(key, retyping)
	local started = vim.uv.hrtime()
	local buf = api.nvim_get_current_buf()
	local buffer = require("vscode_typing.buffer")
	local state = buffer.states[buf]
	local anchor = M.anchor
	M.anchor = nil
	if M.active then
		M.abandon()
	end
	if not state or not state.opened or not helper.ready then
		return plain(key)
	end
	if key == "<CR>" and vim.fn.pumvisible() == 1 then
		return plain(key)
	end
	local jump = snippet_jumps[key]
	if jump and vim.snippet.active({ direction = jump }) then
		return vim.snippet.jump(jump)
	end
	local selection = current_selection()
	if selection then
		M.selected = { key = key, anchor = selection.anchor }
		local enter = ("<C-\\><C-N>i<Cmd>call nvim_win_set_cursor(0, [%d, %d])<CR>"):format(
			selection.active[1] + 1,
			selection.active[2]
		)
		api.nvim_feedkeys(termcodes(enter) .. run_selected_keys, "ni", false)
		return
	end
	if not retyping and M.abbreviation_ahead(key) then
		M.retype = key
		api.nvim_feedkeys(retype_keys, "mi", false)
		api.nvim_feedkeys(expand_abbreviation_keys, "ni", false)
		return
	end
	if state.needs_reset then
		buffer.reset(state)
	end
	local cursor = api.nvim_win_get_cursor(0)
	cursor[1] = cursor[1] - 1
	local reply = request(state, key, cursor, key_extras(state, key, cursor, anchor))
	if not reply then
		if anchor then
			return api.nvim_feedkeys(termcodes(select_keys(anchor) .. keymap.lhs(key)), "ni", false)
		end
		return plain(key)
	end
	begin(state, reply)
	local reselect = reply.anchor
			and termcodes(
				('<Cmd>lua require("vscode_typing.transaction").reselect(%d, %d)<CR>'):format(
					reply.anchor[1],
					reply.anchor[2]
				)
			)
		or ""
	api.nvim_feedkeys(termcodes(reply.keys) .. commit_keys .. reselect, "ni", false)
	record_timing(started)
end

local open_lines = {
	below = { key = "<OpenBelow>", native = "o", enter = "A" },
	above = { key = "<OpenAbove>", native = "O", enter = "O0<C-D>" },
}

function M.open_line(direction)
	local spec = open_lines[direction]
	local count = vim.v.count
	local mode = api.nvim_get_mode().mode
	local function native()
		local prefix = mode == "n" and "" or termcodes("<C-O>")
		api.nvim_feedkeys(prefix .. (count > 1 and count or "") .. spec.native, "ni", false)
	end
	local buffer = require("vscode_typing.buffer")
	local state = buffer.states[api.nvim_get_current_buf()]
	if count > 1 or mode ~= "n" or not state or not state.opened or not helper.ready then
		return native()
	end
	if M.active then
		M.abandon()
	end
	if state.needs_reset then
		buffer.reset(state)
	end
	local row = api.nvim_win_get_cursor(0)[1] - 1
	local col = direction == "below" and #api.nvim_get_current_line() or 0
	local cursor = { row, col }
	local reply = request(state, spec.key, cursor, key_extras(state, spec.key, cursor, nil, "Insert"))
	if not reply then
		return native()
	end
	begin(state, reply)
	buffer.enter_insert(state.buf)
	api.nvim_feedkeys(termcodes(spec.enter .. reply.keys) .. commit_keys, "ni", false)
end

function M.run_selected()
	local selected = M.selected
	M.selected = nil
	if selected then
		M.anchor = selected.anchor
		M.run(selected.key, true)
	end
end

function M.retype_pending()
	local key = M.retype
	M.retype = nil
	if key then
		M.run(key, true)
	end
end

function M.apply_remote(index)
	local transaction = M.active
	local edit = transaction and transaction.remote[index]
	if not edit then
		return
	end
	if edit.kind == "text" then
		api.nvim_buf_set_text(transaction.buf, edit.row, edit.startCol, edit.row, edit.endCol, { edit.text })
	else
		api.nvim_buf_set_lines(transaction.buf, edit.start, edit["end"], true, edit.lines)
	end
end

function M.commit()
	local transaction = M.active
	if not transaction then
		return
	end
	M.active = nil
	transaction:restore()
	local buf = transaction.buf
	if not api.nvim_buf_is_valid(buf) then
		return
	end
	local line_count = api.nvim_buf_line_count(buf)
	local tick = api.nvim_buf_get_changedtick(buf)
	if config.options.verify then
		helper.send("commit", buf, tick, 0, api.nvim_buf_get_lines(buf, 0, -1, true), line_count)
	elseif not transaction.first then
		helper.send("commit", buf, tick, 0, {}, line_count)
	else
		local last = math.min(transaction.last, line_count)
		helper.send(
			"commit",
			buf,
			tick,
			transaction.first,
			api.nvim_buf_get_lines(buf, transaction.first, last, true),
			line_count
		)
	end
end

function M.abandon()
	local transaction = M.active
	if not transaction then
		return
	end
	M.active = nil
	transaction:restore()
	local state = require("vscode_typing.buffer").states[transaction.buf]
	if state then
		state.needs_reset = true
	end
end

return M
