// Pure path resolution for the lmux control socket + CLI. No side effects and no
// imports from pty/socket, so both the main process and pty.ts can import it
// without cycles.

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Unix socket path: $XDG_RUNTIME_DIR/lmux/control.sock, else ~/.parallel-code/lmux/control.sock */
export function controlSocketPath(): string {
  const base = process.env.XDG_RUNTIME_DIR || path.join(os.homedir(), '.parallel-code');
  return path.join(base, 'lmux', 'control.sock');
}

/** Directory holding the `lmux` executable to prepend to spawned panes' PATH. */
export function lmuxBinDir(): string {
  // This file compiles to dist-electron/control/paths.js; repo `cli/` is two
  // levels up (dist-electron/control -> dist-electron -> repo root -> cli).
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'cli');
}

/** Absolute path to the `lmux` executable, for agents whose PATH is reset. */
export function lmuxCliPath(): string {
  return path.join(lmuxBinDir(), 'lmux');
}
