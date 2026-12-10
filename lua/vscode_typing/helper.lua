local config = require("vscode_typing.config")

local M = {
	chan = nil,
	pid = nil,
	ready = false,
	given_up = false,
	failures = 0,
	next_id = 0,
	awaiting = nil,
	reply = nil,
	late = nil,
	notified = {},
	stderr = {},
	failing = false,
	started_at = nil,
	startup_ms = nil,
	fallbacks = { timeout = 0, busy = 0, error = 0, exit = 0, ["not-ready"] = 0, resync = 0 },
	recent_timeouts = {},
	timeout_notified_at = nil,
}

local max_failures = 5
local timeout_burst = 3
local timeout_window_ns = 10e9
local timeout_quiet_ns = 600e9
local late_drain_ms = 1

function M.notify_once(kind, message)
	if M.notified[kind] then
		return
	end
	M.notified[kind] = true
	vim.schedule(function()
		vim.notify("vscode-typing: " .. message, vim.log.levels.WARN)
	end)
end

function M.report_failure(message)
	if M.failing then
		return
	end
	M.failing = true
	vim.schedule(function()
		vim.notify("vscode-typing: " .. message, vim.log.levels.WARN)
	end)
end

local function note_timeout()
	local now = vim.uv.hrtime()
	local recent = vim.tbl_filter(function(at)
		return now - at < timeout_window_ns
	end, M.recent_timeouts)
	recent[#recent + 1] = now
	M.recent_timeouts = recent
	if #recent < timeout_burst then
		return
	end
	if M.timeout_notified_at and now - M.timeout_notified_at < timeout_quiet_ns then
		return
	end
	M.timeout_notified_at = now
	vim.schedule(function()
		vim.notify(
			("vscode-typing: the helper missed the %d ms deadline on %d keys in 10 s; %d keys were typed as plain Vim so far (require('vscode_typing').status().fallbacks)"):format(
				config.options.timeout_ms,
				#recent,
				M.fallbacks.timeout + M.fallbacks.busy
			),
			vim.log.levels.WARN
		)
	end)
end

function M.record_fallback(reason, detail)
	M.fallbacks[reason] = (M.fallbacks[reason] or 0) + 1
	if reason == "error" then
		M.report_failure("engine error, key inserted as plain Vim: " .. tostring(detail))
	elseif reason == "timeout" or reason == "busy" then
		note_timeout()
	end
end

local function restart_delay()
	return math.min(100 * 2 ^ (M.failures - 1), 5000)
end

local function on_exit(chan, code)
	if chan ~= M.chan then
		return
	end
	M.chan, M.pid, M.ready, M.late = nil, nil, false, nil
	if M.stopping then
		return
	end
	M.failures = M.failures + 1
	local detail = table.concat(M.stderr, "\n"):sub(-500)
	M.report_failure(
		("helper exited with code %d; typing falls back to plain Vim until it restarts%s"):format(
			code,
			detail ~= "" and (":\n" .. detail) or ""
		)
	)
	if M.failures > max_failures then
		M.given_up = true
		require("vscode_typing.buffer").detach_all()
		return
	end
	vim.defer_fn(M.start, restart_delay())
end

function M.start()
	if M.chan or M.given_up then
		return
	end
	if vim.fn.executable(config.options.node) == 0 then
		M.given_up = true
		M.notify_once("node", ("`%s` is not executable; VS Code typing is disabled"):format(config.options.node))
		return
	end
	if vim.uv.fs_stat(config.engine) == nil then
		M.given_up = true
		M.notify_once(
			"engine",
			"engine bundle missing at " .. config.engine .. "; run `pnpm install && pnpm build` in the plugin directory"
		)
		return
	end
	M.stderr = {}
	M.stopping = false
	M.started_at = vim.uv.hrtime()
	M.chan = vim.fn.jobstart({ config.options.node, config.engine }, {
		rpc = true,
		on_exit = on_exit,
		on_stderr = function(_, data)
			vim.list_extend(M.stderr, data)
		end,
	})
	if M.chan <= 0 then
		M.chan = nil
		M.given_up = true
		M.notify_once("spawn", "could not start the helper process")
	end
end

function M.stop()
	if M.chan then
		M.stopping = true
		vim.fn.jobstop(M.chan)
	end
end

function M.on_ready(pid)
	M.pid = pid
	M.ready = true
	M.startup_ms = (vim.uv.hrtime() - M.started_at) / 1e6
	require("vscode_typing.buffer").open_all()
end

function M.on_opened(buf, triggers, select_triggers, list_editing)
	require("vscode_typing.buffer").on_opened(buf, triggers, select_triggers, list_editing)
end

function M.on_open_failed(buf, reason)
	require("vscode_typing.buffer").on_open_failed(buf, reason)
end

function M.resolve(id, reply)
	if id == M.awaiting then
		M.reply = reply
	elseif id == M.late then
		M.late = nil
	end
end

function M.send(method, ...)
	if M.ready then
		pcall(vim.rpcnotify, M.chan, method, ...)
	end
end

function M.request(method, ...)
	return vim.rpcrequest(M.chan, method, ...)
end

---@return table?, string?
local function ask(method, ...)
	if not M.ready then
		return nil, "not-ready"
	end
	if M.awaiting then
		return nil, "busy"
	end
	if M.late then
		vim.wait(late_drain_ms, function()
			return M.late == nil
		end, 1)
	end
	if M.late then
		return nil, "busy"
	end
	M.next_id = M.next_id + 1
	local id = M.next_id
	M.awaiting, M.reply = id, nil
	if not pcall(vim.rpcnotify, M.chan, method, id, ...) then
		M.awaiting = nil
		return nil, "exit"
	end
	local done = vim.wait(config.options.timeout_ms, function()
		return M.reply ~= nil or not M.ready
	end, 1)
	local reply = M.reply
	M.awaiting, M.reply = nil, nil
	if reply ~= nil then
		M.failures = 0
		M.failing = false
		return reply
	end
	if done then
		return nil, "exit"
	end
	M.late = id
	return nil, "timeout"
end

---@return table?, string?
function M.key(buf, tick, row, col, key, extras)
	return ask("key", buf, tick, row, col, key, extras)
end

---@return table?, string?
function M.paste(buf, tick, start, finish, text)
	return ask("paste", buf, tick, start, finish, text)
end

return M
