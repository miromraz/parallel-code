// lmux semantic send: mirror how the app itself delivers a prompt to a pane
// (FOCUS_IN, then the body wrapped in bracketed-paste markers when the pane has
// that mode on, then Enter after a short delay). Concurrent lmux sends to the
// same agent are serialized here so one send's focus/body/Enter can't interleave
// with another's. Note: this only orders lmux-originated writes — the renderer's
// own WriteToAgent and the coordinator's prompt writes bypass this queue and can
// still interleave (same limitation the app already has between those two).

import { writeToAgent, isBracketedPasteEnabled } from '../ipc/pty.js';

const FOCUS_IN = '\x1b[I';
const BRACKETED_PASTE_START = '\x1b[200~';
const BRACKETED_PASTE_END = '\x1b[201~';

// Small delay before Enter so TUIs register the paste as one unit. Mirrors the
// coordinator's pasteDelayMs intent without importing its private helper.
function pasteDelayMs(text: string): number {
  return Math.min(200, 10 + Math.floor(Buffer.byteLength(text, 'utf8') / 200));
}

const queues = new Map<string, Promise<void>>();

export interface SendOpts {
  enter?: boolean;
  raw?: boolean;
}

/** Enqueue a send to `agentId`, serialized per agent. Resolves when written. */
export function sendToAgent(agentId: string, data: string, opts: SendOpts): Promise<void> {
  const prev = queues.get(agentId) ?? Promise.resolve();
  const next = prev.then(() => doSend(agentId, data, opts));
  // The queue chains on a swallowed copy so one failed send doesn't break the
  // chain for the next caller; the returned promise still surfaces the error.
  queues.set(
    agentId,
    next.catch(() => undefined),
  );
  return next;
}

async function doSend(agentId: string, data: string, opts: SendOpts): Promise<void> {
  if (opts.raw) {
    writeToAgent(agentId, data);
    return;
  }
  writeToAgent(agentId, FOCUS_IN);
  const body = isBracketedPasteEnabled(agentId)
    ? `${BRACKETED_PASTE_START}${data}${BRACKETED_PASTE_END}`
    : data;
  writeToAgent(agentId, body);
  if (opts.enter) {
    await new Promise((r) => setTimeout(r, pasteDelayMs(data)));
    writeToAgent(agentId, '\r');
  }
}
