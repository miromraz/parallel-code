---
name: lmux
description: Use when you need to coordinate, spawn, inspect, or drive other AI coding agent panes or terminal panes in this parallel-code / lmux environment — multi-agent orchestration, delegating a subtask to a helper agent, checking another pane's output, sending it input, or spinning up a new pane with its own git worktree.
---

# lmux

`lmux` is a CLI that talks to a local Unix control socket to list, read, and drive sibling terminal panes (each pane = one agent or shell, usually in its own git worktree). Any pane can read or drive any other pane — there's no per-pane auth, just Unix socket file permissions on this machine. The addressable unit everywhere below is a pane's `agentId`.

## How to know your own identity

Every managed pane gets these injected into its environment:

- `LMUX_AGENT_ID` — this pane's own id
- `LMUX_TASK_ID` — this pane's task id
- `LMUX_SOCK` — path to the control socket
- `LMUX_CLI` — absolute path to the `lmux` binary (use this if `lmux` isn't on PATH)

Or ask the CLI directly:

```sh
lmux self
# {"agentId":"...", "taskId":"...", "sock":"..."}
```

## Enumerate other panes

```sh
lmux list
```

Prints every pane: short agentId, kind (`agent`/`shell`), task name, and its last output line. Start here before addressing anything by id.

## Drive another pane

```sh
lmux send <agentId> "some text"            # types text, no Enter
lmux send <agentId> "some text" --enter    # types text then presses Return
lmux send <agentId> $'\x03' --raw          # sends exact raw bytes, no focus/paste wrapping (here: Ctrl-C)
lmux read <agentId> --lines 40             # print last 40 lines of scrollback
```

`<agentId>` accepts a full id or any unambiguous prefix (6+ chars) — `lmux list` output is enough to address a pane. Use `--enter` for normal "type a command and run it" sends; use `--raw` only when you need literal control bytes (e.g. `$'\x03'` for Ctrl-C) or want to bypass paste-wrapping.

## Spawn a helper pane

```sh
lmux new --name tests --prompt "run the test suite" [--project P] [--agent claude|codex|gemini] [--base main]
```

Creates a brand-new pane with its own git worktree and prints JSON: `{"taskId":"...","agentId":"..."}`. When run from inside a managed pane, `--project` is inferred automatically from that pane's own project — omit it unless you're targeting a different project. `--agent` defaults if omitted; `--base` picks the git ref to branch the worktree from.

## Watch live output

```sh
lmux watch <agentId>
```

Streams a pane's live output until you interrupt it. Use this instead of polling `read` in a loop when you need to react to output as it happens.

## Raw escape hatch

```sh
lmux rpc GET /panes
lmux rpc POST /panes/<agentId>/send '{"data":"hello","enter":true}'
```

Direct HTTP call to the control socket for anything not covered by the subcommands above.

## Orchestration recipe

Spawn a helper, hand it a task, nudge it, then check its progress:

```sh
B=$(lmux new --name tests --agent claude --prompt "run the test suite" | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).agentId))')
lmux send "$B" "focus on the failing auth test" --enter
lmux read "$B" --lines 40
```

Poll with repeated `lmux read "$B" --lines N` (or `lmux watch "$B"` for a live stream) until the helper's output shows it's done, then read its final output before acting on it.

## Gotchas

- `read` returns ANSI-stripped terminal scrollback — good for reading, but may still show readline redraw artifacts (partial lines, repeated prompts) since it's a scrollback dump, not clean logs.
- Prefer full agentIds (not short prefixes) in scripts/automation — prefixes are for humans and can become ambiguous as more panes spawn.
- If the bare `lmux` command isn't found, invoke `"$LMUX_CLI"` instead — it's always set and always correct.
