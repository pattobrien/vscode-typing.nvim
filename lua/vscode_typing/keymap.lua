local M = {}

local named = {
	["<CR>"] = "cr",
	["<BS>"] = "bs",
	["<Del>"] = "del",
	["<Tab>"] = "tab",
	["<S-Tab>"] = "s-tab",
}

M.special = { "<CR>", "<BS>", "<Del>", "<Tab>", "<S-Tab>" }

M.open_lines = { o = "below", O = "above" }

local escaped = {
	["<"] = "<lt>",
	["|"] = "<Bar>",
	["\\"] = "<Bslash>",
	[" "] = "<Space>",
}

function M.lhs(key)
	return escaped[key] or key
end

local keys_by_name = {}
for key, name in pairs(named) do
	keys_by_name[name] = key
end

local function name_of(key)
	return named[key] or ("char-" .. vim.fn.char2nr(key))
end

function M.plug(key)
	return "<Plug>(vscode-typing-" .. name_of(key) .. ")"
end

function M.press(name)
	local key = keys_by_name[name] or vim.fn.nr2char(tonumber(name:match("^char%-(%d+)$")))
	require("vscode_typing.transaction").run(key)
end

local function press_command(key)
	return ('<Cmd>lua require("vscode_typing.keymap").press("%s")<CR>'):format(name_of(key))
end

function M.open_plug(key)
	return "<Plug>(vscode-typing-open-" .. M.open_lines[key] .. ")"
end

local function open_line(key)
	return function()
		require("vscode_typing.transaction").open_line(M.open_lines[key])
	end
end

local defined = {}

function M.define_plug(key)
	if defined[key] then
		return
	end
	defined[key] = true
	vim.keymap.set("i", M.plug(key), press_command(key), { desc = "vscode-typing " .. key })
end

function M.define_open_plugs()
	for key, direction in pairs(M.open_lines) do
		vim.keymap.set("n", M.open_plug(key), open_line(key), { desc = "vscode-typing open line " .. direction })
	end
end

function M.keys_for(triggers)
	local keys = vim.list_extend({}, M.special)
	return vim.list_extend(keys, triggers)
end

local mapped_variables = {
	i = "vscode_typing_mapped",
	s = "vscode_typing_select_mapped",
	n = "vscode_typing_normal_mapped",
}

local rhs_for = { i = press_command, s = press_command, n = open_line }

local function buffer_mapping(buf, mode, lhs)
	return vim.api.nvim_buf_call(buf, function()
		return vim.fn.maparg(lhs, mode, false, true)
	end)
end

local function is_ours(mapping, key)
	return mapping.buffer == 1 and mapping.desc == "vscode-typing " .. key
end

local function install_mode(buf, mode, keys)
	local mapped = {}
	for _, key in ipairs(keys) do
		if mode ~= "n" then
			M.define_plug(key)
		end
		local lhs = M.lhs(key)
		if buffer_mapping(buf, mode, lhs).buffer ~= 1 then
			vim.keymap.set(mode, lhs, rhs_for[mode](key), { buffer = buf, desc = "vscode-typing " .. key })
			mapped[#mapped + 1] = key
		end
	end
	vim.b[buf][mapped_variables[mode]] = mapped
end

function M.install(buf, triggers, select_triggers)
	M.uninstall(buf)
	install_mode(buf, "i", M.keys_for(triggers))
	install_mode(buf, "s", M.keys_for(select_triggers or triggers))
	install_mode(buf, "n", vim.tbl_keys(M.open_lines))
end

function M.uninstall(buf)
	for mode, variable in pairs(mapped_variables) do
		for _, key in ipairs(vim.b[buf][variable] or {}) do
			if is_ours(buffer_mapping(buf, mode, M.lhs(key)), key) then
				vim.keymap.del(mode, M.lhs(key), { buffer = buf })
			end
		end
		vim.b[buf][variable] = nil
	end
end

return M
