<p align="center">
  <img src="build/logo-text-squared.svg" alt="Parallel Code" height="76">
</p>

<p align="center">
  <strong>Ten agents.<br>
  Ten branches.<br>
  One afternoon.</strong>
</p>

<p align="center">
  Dispatch AI coding agents in parallel, each in its own worktree.<br>
  Review the diffs, merge the wins, toss the rest.
</p>

<p align="center">
  Works with Claude Code, Codex, and Gemini · Every change isolated in its own git worktree · Free, open source, no extra platform fee
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-47848F?logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/SolidJS-2C4F7C?logo=solid&logoColor=white" alt="SolidJS">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Linux-lightgrey" alt="macOS | Linux">
  <img src="https://img.shields.io/github/license/johannesjo/parallel-code" alt="License">
</p>

<p align="center">
  <a href="https://youtu.be/sLf0tsQA3pU">
    <img src="https://img.shields.io/badge/Watch%20Intro-YouTube-red?logo=youtube&logoColor=white&style=for-the-badge" alt="Watch intro on YouTube">
  </a>
</p>

<p align="center">
  <img src="screens/longer-video.gif" alt="Parallel Code demo" width="800">
</p>

## Screenshots

| Multiple agents in parallel                           | Focused view on a single task                 |
| ----------------------------------------------------- | --------------------------------------------- |
| ![Overview](screens/islands-overview.png)             | ![Focus view](screens/islands-focus-view.png) |
| **Diff review with inline comments**                  | **AI Arena — race agents head-to-head**       |
| ![Diff review](screens/diff-dialog-code-comments.png) | ![AI Arena](screens/ai-arena-mode.png)        |

## Why Parallel Code?

- **Use the AI coding tools you already trust** — [Claude Code](https://docs.anthropic.com/en/docs/claude-code), [Codex CLI](https://github.com/openai/codex), [Gemini CLI](https://github.com/google-gemini/gemini-cli), and [Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli) — all from one interface.
- **Free and open source** — no extra subscription required. MIT licensed.
- **Keep every change isolated and reviewable** — each task gets its own git branch and worktree automatically.
- **Run agents in parallel, not in sequence** — five agents on five features at the same time, zero conflicts.
- **See every session in one place** — switch context without losing momentum.
- **Control everything keyboard-first** — every action has a shortcut, mouse optional.
- **Monitor progress from your phone** — scan a QR code, watch agents work over Wi-Fi or Tailscale.
- **Ask about code with any LLM** — the inline code Q&A feature supports [Claude Code](https://docs.anthropic.com/en/docs/claude-code) (default) or [MiniMax](https://www.minimax.io/) M2.7 (204K context) — configurable in Settings.

<details>
<summary><strong>How does it compare?</strong></summary>

| Approach                                           | What's missing                                                                          |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Multiple terminal windows / tmux**               | No GUI, no automatic git isolation — you manage worktrees, branches, and merges by hand |
| **VS Code extensions** (Kilo Code, Roo Code, etc.) | Tied to VS Code; no true parallel worktree isolation between agents                     |
| **Running agents sequentially**                    | One task at a time — blocks your workflow while each agent finishes                     |

</details>

## How it works

When you create a task, Parallel Code:

1. Creates a new git branch from your main branch
2. Sets up a [git worktree](https://git-scm.com/docs/git-worktree) so the agent works in a separate directory
3. Symlinks `node_modules` and other gitignored directories into the worktree
4. Spawns the AI agent in that worktree

When you're happy with the result, merge the branch back to main from the sidebar.

<details>
<summary><strong>More features</strong></summary>

- Tiled panel layout with drag-to-reorder
- **Focus mode** — single-task layout with a clean two-column view on wide screens (`Ctrl+Shift+F`)
- Built-in diff viewer with inline review comments and per-commit navigation
- **Steps tracking panel** — engineering-manager-style timeline of agent progress (writes to `.claude/steps.json`)
- **Notes panel per task** — jot ideas, then send the notes straight to the agent as a prompt
- **PR CI status watcher** — desktop notification when GitHub checks settle
- Shell terminals per task, scoped to the worktree
- **Direct mode** for working on the main branch without isolation, plus support for **folders without a git repo**
- **Existing worktree import** — bring already-created worktrees into Parallel Code
- **Sandboxing with project-specific Dockerfiles** — drop a `.parallel-code/Dockerfile` into the project and tasks run inside it
- **Coverage radar** — per-file test-coverage badges in the Changed Files panel
- **Configurable keyboard shortcuts** with per-agent presets
- 10 themes — Islands Dark, Minimal, Graphite, Midnight, Classic, Indigo, Ember, Glacier, Zenburnesque, Workbench
- State persists across restarts
- macOS and Linux

</details>

## Demo

<p align="center">
  <a href="screens/showcase.mp4">
    <img src="screens/best-video.gif" alt="Watch the demo" width="800">
  </a>
</p>

<p align="center">
  <em><a href="screens/showcase.mp4">▶ Watch the showcase (MP4)</a></em>
</p>

## Getting Started

1. **Download** the latest release for your platform from the [releases page](https://github.com/johannesjo/parallel-code/releases/latest):
   - **macOS** — `.dmg` (universal)
   - **Linux** — `.AppImage` or `.deb`

2. **Install at least one AI coding CLI:** [Claude Code](https://docs.anthropic.com/en/docs/claude-code), [Codex CLI](https://github.com/openai/codex), [Gemini CLI](https://github.com/google-gemini/gemini-cli), [Antigravity CLI](https://antigravity.google/), or [Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli)

3. **Open Parallel Code**, point it at a git repo, and start dispatching tasks.

<details>
<summary><strong>Antigravity CLI: run natively, not in Docker isolation</strong></summary>

Antigravity (`agy`) signs in interactively and caches credentials in your OS keyring (Keychain/libsecret). The keyring cannot be reached from inside a Linux container — it needs a secret-service daemon the agent container doesn't run — and `agy` has no API-key fallback, so **Docker-isolated Antigravity tasks cannot authenticate. Run Antigravity as a native (non-Docker) task.**

The bundled image still ships the `agy` binary, and `~/.gemini/antigravity-cli` (settings/plugins) is shared when "Share agent auth" is enabled, so Docker support is forward-compatible if a file-based or API-key auth path appears later.

</details>

<details>
<summary><strong>Build from source</strong></summary>

```sh
git clone https://github.com/johannesjo/parallel-code.git
cd parallel-code
npm install
npm run dev
```

Requires [Node.js](https://nodejs.org/) v18+.

</details>

<details>
<summary><strong>Keyboard Shortcuts</strong></summary>

`Ctrl` = `Cmd` on macOS.

| Shortcut               | Action                             |
| ---------------------- | ---------------------------------- |
| **Tasks**              |                                    |
| `Ctrl+N`               | New task                           |
| `Ctrl+Shift+A`         | New task (alternative)             |
| `Ctrl+Enter`           | Send prompt                        |
| `Ctrl+Shift+M`         | Merge task to main                 |
| `Ctrl+Shift+P`         | Push to remote                     |
| `Ctrl+W`               | Close focused terminal session     |
| `Ctrl+Shift+W`         | Close active task                  |
| **Navigation**         |                                    |
| `Alt+Arrows`           | Focus pane/task in arrow direction |
| `Alt+Shift+Left/Right` | Move task (macOS: `Ctrl+Shift`)    |
| `Ctrl+B`               | Toggle sidebar                     |
| `Ctrl+Shift+F`         | Toggle focus mode                  |
| **Terminals**          |                                    |
| `Ctrl+Shift+T`         | New shell terminal                 |
| `Ctrl+Shift+D`         | New standalone terminal            |
| **App**                |                                    |
| `Ctrl+,`               | Open settings                      |
| `Ctrl+/` or `F1`       | Show all shortcuts                 |
| `Ctrl+0`               | Reset zoom                         |
| `Ctrl+Scroll`          | Adjust zoom                        |
| `Escape`               | Close dialog                       |

</details>

## Multi-agent orchestration with `lmux`

This fork adds **`lmux`** — a cmux-style local control API so an agent running in
one pane can enumerate, drive, and read **other** panes using nothing but a
shell command. No external message queue, no MCP wiring: every pane the app
spawns is addressable over a Unix domain socket.

**How it works**

- On launch the app opens a control socket at
  `$XDG_RUNTIME_DIR/lmux/control.sock` (falls back to
  `~/.parallel-code/lmux/control.sock`).
- Every pane it spawns gets `lmux` on its `PATH` plus `LMUX_SOCK`,
  `LMUX_AGENT_ID` (the pane's own id), `LMUX_TASK_ID`, and `LMUX_CLI` (the
  absolute path to the CLI, a fallback for subagents whose `PATH` is reset) — so
  an agent inside a pane can call `lmux` and immediately address its siblings.
- `list` / `read` / `send` / `watch` are served straight from the app's PTYs;
  `new` creates a task + git worktree through the app's normal task-creation flow.
- **Agent auto-discovery:** run `lmux install-skill` to drop a Claude Code
  `SKILL.md` into `~/.claude/skills/lmux/` so skill-aware agents learn the CLI on
  their own (the skill also ships in-repo at `skills/lmux/SKILL.md`).

> **Security boundary (by design):** the socket has no token — access is gated by
> the `0700` socket directory. That means **any process running as your user has
> full control of every pane** (read its terminal contents, send it input). This
> matches cmux and is the point of the feature; don't enable it on a shared UID.

**Install the CLI on your PATH** (agents get it automatically; this is for your
own terminals):

```sh
ln -s "$(pwd)/cli/lmux" ~/.local/bin/lmux
```

**Commands**

| Command                                                                       | What it does                                                           |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `lmux list`                                                                   | List every pane: short id, kind, task name, last line                  |
| `lmux read <id> [--lines N]`                                                  | Print a pane's output (ANSI-stripped scrollback)                       |
| `lmux send <id> "<text>" [--enter] [--raw]`                                   | Send input to a pane (`--enter` presses Return; `--raw` = exact bytes) |
| `lmux new --name X --prompt "…" [--project P] [--agent claude] [--base main]` | Create a new pane with its own worktree; prints `{taskId, agentId}`    |
| `lmux watch <id>`                                                             | Stream a pane's live output (NDJSON) until interrupted                 |
| `lmux rpc <METHOD> <path> [json]`                                             | Raw escape hatch — call any control-socket endpoint directly           |
| `lmux install-skill [--dir D]`                                                | Install the `SKILL.md` so Claude Code agents auto-discover lmux        |
| `lmux self`                                                                   | Print this pane's own `agentId`/`taskId` (handy in scripts)            |

`<id>` may be a full agentId or any unambiguous prefix (≥ 6 chars). When run
inside a managed pane, `lmux new` infers the project from `LMUX_TASK_ID`; from a
plain terminal, pass `--project` (or it uses the only open project).

**The primary → helper workflow**

```sh
# inside pane A (a Claude Code pane, or any shell):
lmux list                                        # discover the other panes
B=$(lmux new --name tests --agent claude --prompt "run the tests" | \
      node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).agentId))')
lmux send "$B" "focus on the failing auth test" --enter
lmux read "$B" --lines 40                         # read what the helper did
```

**Live demo** (two shell panes, one driving the other — captured from a real run):

```text
### create two panes, each in its own git worktree
lmux new demoB -> {"taskId":"cb82eef0…","agentId":"fe034a82…"}
lmux new demoA -> {"taskId":"5f7df622…","agentId":"5ea58545…"}

### lmux list
fe034a82  agent  demoB  [realni@host demob-cb82ee]$
5ea58545  agent  demoA  [realni@host demoa-5f7df6]$

### pane A uses lmux to drive pane B:  lmux send A "lmux send B 'echo VIA_PANE_A' --enter"
### lmux read B  ->
    [realni@host demob-cb82ee]$ echo VIA_PANE_A
    VIA_PANE_A

### git worktree list  ->
    /home/…/lmux/.worktrees/task/demoa-5f7df6   [task/demoa-5f7df6]
    /home/…/lmux/.worktrees/task/demob-cb82ee   [task/demob-cb82ee]
```

Design and implementation notes live in
`docs/superpowers/specs/` and `docs/superpowers/plans/`.

---

If Parallel Code saves you time, consider giving it a [star on GitHub](https://github.com/johannesjo/parallel-code). It helps others find the project.

## License

MIT
