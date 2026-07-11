// lmux control socket: a small HTTP-over-Unix-domain-socket server exposing the
// app's pane primitives so an agent in one pane can list/read/send/create other
// panes via the `lmux` CLI. Flat model — the socket file's 0700 dir is the only
// gate (any same-UID process has full authority; documented boundary).
//
// The request handler is dependency-injected so it can be unit-tested with fakes
// (see socket.test.ts). list/read/send are served purely from pty.ts primitives;
// createPane round-trips through the renderer bridge (register.ts).

import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { stripAnsi } from '../shared/prompt-detect.js';
import type { AgentIdResolution } from '../ipc/pty.js';
import { controlSocketPath } from './paths.js';

export interface CreatePaneRequest {
  name: string;
  prompt?: string;
  fromTaskId?: string;
  project?: string;
  agent?: string;
  base?: string;
}

export interface ControlDeps {
  getActiveAgentIds(): string[];
  getAgentMeta(agentId: string): { taskId: string; agentId: string; isShell: boolean } | null;
  getTaskName(taskId: string): string;
  getAgentScrollback(agentId: string): string | null;
  resolveAgentId(input: string): AgentIdResolution;
  sendToAgent(
    agentId: string,
    data: string,
    opts: { enter?: boolean; raw?: boolean },
  ): Promise<void>;
  createPane(req: CreatePaneRequest): Promise<{ taskId: string; agentId: string }>;
  subscribeToAgent(agentId: string, cb: (encoded: string) => void): boolean;
  unsubscribeFromAgent(agentId: string, cb: (encoded: string) => void): void;
  onAgentExit(agentId: string, cb: () => void): () => void;
}

const MAX_BODY_BYTES = 64 * 1024;
const MAX_SEND_BYTES = 4096;

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(payload);
}

function decodeScrollback(b64: string | null): string {
  if (!b64) return '';
  return stripAnsi(Buffer.from(b64, 'base64').toString('utf8'));
}

function tailLines(text: string, n: number | undefined): string {
  if (!n || n <= 0) return text;
  return text.split('\n').slice(-n).join('\n');
}

function lastLineOf(text: string): string {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim().length > 0);
  return (lines[lines.length - 1] ?? '').trim();
}

function readBody(
  req: http.IncomingMessage,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (c: Buffer) => {
      if (tooBig) return;
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        tooBig = true;
        // Settle now so the handler can send 413; stop accumulating. (Do NOT
        // req.destroy() — that fires neither 'end' nor 'error', hanging this
        // promise and sending a bare ECONNRESET instead of the 413.)
        resolve({ ok: false });
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooBig) return resolve({ ok: false });
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({ ok: true, value: {} });
      try {
        resolve({ ok: true, value: JSON.parse(raw) });
      } catch {
        resolve({ ok: false });
      }
    });
    req.on('error', () => resolve({ ok: false }));
  });
}

/** Resolve an agentId, writing the appropriate error response and returning null on failure. */
function resolveOrRespond(deps: ControlDeps, res: http.ServerResponse, raw: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    sendJson(res, 400, { error: `malformed pane id: ${raw}` });
    return null;
  }
  const r = deps.resolveAgentId(decoded);
  if (r.status === 'ok') return r.agentId;
  if (r.status === 'ambiguous') {
    sendJson(res, 409, { error: `ambiguous pane id: ${raw}` });
  } else {
    sendJson(res, 404, { error: `no such pane: ${raw}` });
  }
  return null;
}

function createPaneErrorStatus(message: string): number {
  if (/no project/i.test(message)) return 400;
  if (/did not respond/i.test(message)) return 504;
  if (/not available|not ready/i.test(message)) return 503;
  return 502;
}

async function handle(
  deps: ControlDeps,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const parts = url.pathname.split('/').filter((p) => p.length > 0);
  const method = req.method ?? 'GET';

  // GET /panes
  if (method === 'GET' && parts.length === 1 && parts[0] === 'panes') {
    const list = deps.getActiveAgentIds().map((id) => {
      const m = deps.getAgentMeta(id);
      const taskId = m?.taskId ?? '';
      return {
        agentId: id,
        taskId,
        taskName: deps.getTaskName(taskId),
        isShell: m?.isShell ?? false,
        lastLine: lastLineOf(decodeScrollback(deps.getAgentScrollback(id))),
      };
    });
    return sendJson(res, 200, list);
  }

  // GET /panes/:id/output
  if (method === 'GET' && parts.length === 3 && parts[0] === 'panes' && parts[2] === 'output') {
    const agentId = resolveOrRespond(deps, res, parts[1]);
    if (!agentId) return;
    const linesParam = url.searchParams.get('lines');
    const lines = linesParam ? Number.parseInt(linesParam, 10) : undefined;
    const text = tailLines(
      decodeScrollback(deps.getAgentScrollback(agentId)),
      Number.isFinite(lines) ? lines : undefined,
    );
    return sendJson(res, 200, { agentId, output: text });
  }

  // GET /panes/:id/watch — stream live output as NDJSON until the client disconnects.
  if (method === 'GET' && parts.length === 3 && parts[0] === 'panes' && parts[2] === 'watch') {
    const agentId = resolveOrRespond(deps, res, parts[1]);
    if (!agentId) return;
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
    // Seed with the current scrollback so a watcher has immediate context.
    const initial = decodeScrollback(deps.getAgentScrollback(agentId));
    if (initial) res.write(JSON.stringify({ agentId, data: initial }) + '\n');
    const cb = (encoded: string): void => {
      // Bound memory: if a slow reader lets the write buffer back up, drop this
      // batch rather than growing the buffer without limit. A watch is a tail,
      // not a guaranteed-delivery log.
      if (res.writableLength > 1024 * 1024) return;
      const text = stripAnsi(Buffer.from(encoded, 'base64').toString('utf8'));
      res.write(JSON.stringify({ agentId, data: text }) + '\n');
    };
    if (!deps.subscribeToAgent(agentId, cb)) {
      res.end();
      return;
    }
    let done = false;
    let offExit = (): void => {};
    const cleanup = (): void => {
      if (done) return;
      done = true;
      deps.unsubscribeFromAgent(agentId, cb);
      offExit();
    };
    // End the stream (not hang) when the watched pane itself exits — the
    // subscription is dropped on the PTY side without any client disconnect.
    offExit = deps.onAgentExit(agentId, () => {
      cleanup();
      res.end();
    });
    req.on('close', cleanup);
    res.on('close', cleanup);
    return; // response stays open — do not end it here
  }

  // POST /panes/:id/send
  if (method === 'POST' && parts.length === 3 && parts[0] === 'panes' && parts[2] === 'send') {
    const body = await readBody(req);
    if (!body.ok) return sendJson(res, 413, { error: 'body too large or malformed' });
    const b = body.value as Record<string, unknown>;
    if (typeof b.data !== 'string') return sendJson(res, 400, { error: 'data must be a string' });
    if (Buffer.byteLength(b.data, 'utf8') > MAX_SEND_BYTES) {
      return sendJson(res, 413, { error: `data exceeds ${MAX_SEND_BYTES} bytes` });
    }
    const agentId = resolveOrRespond(deps, res, parts[1]);
    if (!agentId) return;
    try {
      await deps.sendToAgent(agentId, b.data, { enter: !!b.enter, raw: !!b.raw });
    } catch (err) {
      return sendJson(res, 502, { error: err instanceof Error ? err.message : String(err) });
    }
    return sendJson(res, 200, { ok: true, agentId });
  }

  // POST /panes
  if (method === 'POST' && parts.length === 1 && parts[0] === 'panes') {
    const body = await readBody(req);
    if (!body.ok) return sendJson(res, 413, { error: 'body too large or malformed' });
    const b = body.value as Record<string, unknown>;
    if (typeof b.name !== 'string' || !b.name.trim()) {
      return sendJson(res, 400, { error: 'name is required' });
    }
    try {
      const result = await deps.createPane({
        name: b.name,
        prompt: typeof b.prompt === 'string' ? b.prompt : undefined,
        fromTaskId: typeof b.fromTaskId === 'string' ? b.fromTaskId : undefined,
        project: typeof b.project === 'string' ? b.project : undefined,
        agent: typeof b.agent === 'string' ? b.agent : undefined,
        base: typeof b.base === 'string' ? b.base : undefined,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return sendJson(res, createPaneErrorStatus(message), { error: message });
    }
  }

  return sendJson(res, 404, { error: 'not found' });
}

export function createControlHandler(deps: ControlDeps): http.RequestListener {
  return (req, res) => {
    handle(deps, req, res).catch((err) => {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    });
  };
}

export interface ControlSocketHandle {
  close(): Promise<void>;
  sockPath: string;
}

/** Probe an existing socket; throw if a live instance owns it, unlink if stale. */
async function ensureFreeSocket(sockPath: string): Promise<void> {
  if (!fs.existsSync(sockPath)) return;
  const alive = await new Promise<boolean>((resolve) => {
    const c = net.connect(sockPath);
    c.once('connect', () => {
      c.destroy();
      resolve(true);
    });
    c.once('error', () => resolve(false));
  });
  if (alive) {
    throw new Error(`lmux: control socket ${sockPath} is already in use by another instance`);
  }
  fs.unlinkSync(sockPath);
}

/** Start the control socket server. Idempotency/lifecycle per spec §4.1. */
export async function startControlSocket(deps: ControlDeps): Promise<ControlSocketHandle> {
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const sockPath = controlSocketPath();
  const dir = path.dirname(sockPath);

  // Directory must be private to us. This is lmux's security boundary: the flat
  // "any same-UID process has full authority" model is enforced by these file
  // permissions. We deliberately do NOT do a per-connection SO_PEERCRED check —
  // Node exposes no such API, and it would be redundant: a 0700 dir + 0600
  // socket already restricts connections to this UID, which is exactly the
  // boundary we accept. So we verify (not just attempt) the perms and refuse to
  // serve if the directory isn't private.
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const dirSt = fs.statSync(dir);
  if (uid !== null && dirSt.uid !== uid) {
    throw new Error(`lmux: control dir ${dir} is not owned by the current user`);
  }
  if ((dirSt.mode & 0o077) !== 0) {
    throw new Error(`lmux: control dir ${dir} is group/other-accessible; refusing to start`);
  }
  await ensureFreeSocket(sockPath);

  const server = http.createServer(createControlHandler(deps));
  await new Promise<void>((resolve, reject) => {
    const onError = (e: Error) => reject(e);
    server.once('error', onError);
    server.listen({ path: sockPath }, () => {
      server.removeListener('error', onError);
      resolve();
    });
  });

  // Lock the socket file to 0600 and verify it landed; bail (closing the server)
  // rather than serve a world-connectable socket.
  fs.chmodSync(sockPath, 0o600);
  const sockSt = fs.statSync(sockPath);
  if ((uid !== null && sockSt.uid !== uid) || (sockSt.mode & 0o077) !== 0) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      fs.unlinkSync(sockPath);
    } catch {
      // ignore
    }
    throw new Error(`lmux: control socket ${sockPath} is not private (uid/mode check failed)`);
  }

  const conns = new Set<net.Socket>();
  server.on('connection', (c) => {
    conns.add(c);
    c.on('close', () => conns.delete(c));
  });

  return {
    sockPath,
    async close() {
      for (const c of conns) c.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        fs.unlinkSync(sockPath);
      } catch {
        // already gone
      }
    },
  };
}
