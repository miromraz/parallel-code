// Pure path resolution for the lmux control socket + CLI. No side effects and no
// imports from pty/socket, so both the main process and pty.ts can import it
// without cycles.

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Unix socket path: $XDG_RUNTIME_DIR/lmux/control.sock, else ~/.parallel-code/lmux/control.sock */
export function controlSocketPath(): string {
  const base = process.env.XDG_RUNTIME_DIR || path.join(os.homedir(), '.parallel-code');
  return path.join(base, 'lmux', 'control.sock');
}

/** Directory holding the `lmux` executable to prepend to spawned panes' PATH. */
export function lmuxBinDir(): string {
  // Dev/from-source: this file compiles to dist-electron/control/paths.js, so the
  // repo `cli/` is two levels up (dist-electron/control -> dist-electron -> repo).
  const fromSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'cli');
  if (fs.existsSync(fromSource)) return fromSource;
  // Packaged build: `cli/` ships as an electron-builder extraResource under
  // process.resourcesPath (dist-electron lives inside app.asar, cli/ does not).
  if (process.resourcesPath) return path.join(process.resourcesPath, 'cli');
  return fromSource;
}

/** Absolute path to the `lmux` executable, for agents whose PATH is reset. */
export function lmuxCliPath(): string {
  return path.join(lmuxBinDir(), 'lmux');
}

// True once THIS process has successfully bound the control socket. Gates env
// injection: a second app instance whose bind failed ("already in use") must not
// hand its panes a foreign LMUX_SOCK / LMUX_AGENT_ID pointing at instance A.
let controlSocketActive = false;
export function setControlSocketActive(active: boolean): void {
  controlSocketActive = active;
}
export function isControlSocketActive(): boolean {
  return controlSocketActive;
}
