local M = {}

---@param opts vscode_typing.Options?
function M.setup(opts)
	require("vscode_typing.config").set(opts)
	require("vscode_typing.buffer").setup_autocmds()
	require("vscode_typing.paste").setup()
end

function M.run(key)
	require("vscode_typing.transaction").run(key)
end

function M.cr()
	M.run("<CR>")
end

function M.bs()
	M.run("<BS>")
end

function M.del()
	M.run("<Del>")
end

function M.tab()
	M.run("<Tab>")
end

function M.s_tab()
	M.run("<S-Tab>")
end

function M.type(char)
	M.run(char)
end

function M.mapped_keys(buf)
	return vim.b[buf or 0].vscode_typing_mapped or {}
end

function M.status()
	local helper = require("vscode_typing.helper")
	local buffers = {}
	for buf, state in pairs(require("vscode_typing.buffer").states) do
		buffers[#buffers + 1] =
			{ buf = buf, language = state.language, opened = state.opened, list_editing = state.list_editing }
	end
	return {
		ready = helper.ready,
		pid = helper.pid,
		given_up = helper.given_up,
		failures = helper.failures,
		failing = helper.failing,
		startup_ms = helper.startup_ms,
		timeout_ms = require("vscode_typing.config").options.timeout_ms,
		fallbacks = vim.deepcopy(helper.fallbacks),
		buffers = buffers,
		timings = require("vscode_typing.transaction").timings,
	}
end

return M
