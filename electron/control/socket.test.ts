import { describe, it, expect, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createControlHandler, type ControlDeps } from './socket.js';

async function withServer(deps: ControlDeps, fn: (port: number) => Promise<void>) {
  const server = http.createServer(createControlHandler(deps));
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
  const port = (server.address() as AddressInfo).port;
  try {
    await fn(port);
  } finally {
    server.close();
  }
}

async function req<T = unknown>(
  port: number,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T }> {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: (await r.json().catch(() => null)) as T };
}

function baseDeps(overrides: Partial<ControlDeps> = {}): ControlDeps {
  return {
    getActiveAgentIds: () => ['aaaaaa11-0000', 'bbbbbb22-0000'],
    getAgentMeta: (id: string) => ({ taskId: `t-${id.slice(0, 6)}`, agentId: id, isShell: false }),
    getTaskName: (t: string) => `name-${t}`,
    getAgentScrollback: () => Buffer.from('\x1b[31mhello\x1b[0m world').toString('base64'),
    resolveAgentId: (input: string) =>
      input.startsWith('aaaaaa')
        ? { status: 'ok', agentId: 'aaaaaa11-0000' }
        : input.startsWith('dupe')
          ? { status: 'ambiguous' }
          : { status: 'not_found' },
    sendToAgent: vi.fn(async () => {}),
    createPane: vi.fn(async () => ({ taskId: 'newT', agentId: 'newA' })),
    subscribeToAgent: vi.fn(() => true),
    unsubscribeFromAgent: vi.fn(() => {}),
    onAgentExit: vi.fn(() => () => {}),
    ...overrides,
  };
}

describe('control handler', () => {
  it('GET /panes lists panes with names', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status, json } = await req<
        Array<{ agentId: string; taskName: string; isShell: boolean }>
      >(port, 'GET', '/panes');
      expect(status).toBe(200);
      expect(json).toHaveLength(2);
      expect(json[0]).toMatchObject({ agentId: 'aaaaaa11-0000', isShell: false });
      expect(json[0].taskName).toContain('name-');
    });
  });

  it('GET output resolves prefix and strips ANSI', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status, json } = await req(port, 'GET', '/panes/aaaaaa/output');
      expect(status).toBe(200);
      expect(json).toEqual({ agentId: 'aaaaaa11-0000', output: 'hello world' });
    });
  });

  it('send resolves prefix and forwards to sendToAgent', async () => {
    const deps = baseDeps();
    await withServer(deps, async (port) => {
      const { status } = await req(port, 'POST', '/panes/aaaaaa/send', { data: 'ls', enter: true });
      expect(status).toBe(200);
      expect(deps.sendToAgent).toHaveBeenCalledWith('aaaaaa11-0000', 'ls', {
        enter: true,
        raw: false,
      });
    });
  });

  it('unknown agent → 404', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status } = await req(port, 'POST', '/panes/zzzzzz/send', { data: 'x' });
      expect(status).toBe(404);
    });
  });

  it('ambiguous prefix → 409', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status } = await req(port, 'GET', '/panes/dupe/output');
      expect(status).toBe(409);
    });
  });

  it('oversized data → 413', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status } = await req(port, 'POST', '/panes/aaaaaa/send', { data: 'x'.repeat(5000) });
      expect(status).toBe(413);
    });
  });

  it('request body larger than 64KB → 413, not a hang/ECONNRESET', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status } = await req(port, 'POST', '/panes', {
        name: 'x',
        prompt: 'y'.repeat(70_000),
      });
      expect(status).toBe(413);
    });
  });

  it('malformed percent-encoded id → 400', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status } = await req(port, 'GET', '/panes/%zz/output');
      expect(status).toBe(400);
    });
  });

  it('missing data field → 400', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status } = await req(port, 'POST', '/panes/aaaaaa/send', { enter: true });
      expect(status).toBe(400);
    });
  });

  it('POST /panes creates a pane and returns ids', async () => {
    const deps = baseDeps();
    await withServer(deps, async (port) => {
      const { status, json } = await req(port, 'POST', '/panes', {
        name: 'x',
        prompt: 'go',
        fromTaskId: 't1',
      });
      expect(status).toBe(200);
      expect(json).toEqual({ taskId: 'newT', agentId: 'newA' });
      expect(deps.createPane).toHaveBeenCalled();
    });
  });

  it('POST /panes surfaces "no project" as 400', async () => {
    const deps = baseDeps({
      createPane: vi.fn(async () => {
        throw new Error('no project (pass --project)');
      }),
    });
    await withServer(deps, async (port) => {
      const { status, json } = await req<{ error: string }>(port, 'POST', '/panes', {
        name: 'x',
        prompt: 'go',
      });
      expect(status).toBe(400);
      expect(json.error).toContain('project');
    });
  });

  it('unknown route → 404', async () => {
    await withServer(baseDeps(), async (port) => {
      const { status } = await req(port, 'GET', '/nope');
      expect(status).toBe(404);
    });
  });

  it('GET /watch streams initial scrollback + live output, unsubscribes on close', async () => {
    let captured: ((encoded: string) => void) | null = null;
    const unsub = vi.fn(() => {});
    const deps = baseDeps({
      subscribeToAgent: (_id, cb) => {
        captured = cb;
        return true;
      },
      unsubscribeFromAgent: unsub,
    });
    const server = http.createServer(createControlHandler(deps));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;

    const lines: string[] = [];
    await new Promise<void>((resolve) => {
      const request = http.get({ host: '127.0.0.1', port, path: '/panes/aaaaaa/watch' }, (res) => {
        res.setEncoding('utf8');
        let buf = '';
        res.on('data', (chunk: string) => {
          buf += chunk;
          let i: number;
          while ((i = buf.indexOf('\n')) >= 0) {
            lines.push(buf.slice(0, i));
            buf = buf.slice(i + 1);
          }
          if (lines.length === 1 && captured) {
            captured(Buffer.from('LIVE').toString('base64')); // emit a live chunk
          } else if (lines.length >= 2) {
            request.destroy();
            resolve();
          }
        });
      });
    });
    await new Promise((r) => setTimeout(r, 30)); // let the server observe the close
    server.close();

    const parsed = lines.map((l) => JSON.parse(l) as { data: string });
    expect(parsed[0].data).toContain('hello world'); // initial scrollback, ANSI-stripped
    expect(parsed[1].data).toBe('LIVE');
    expect(unsub).toHaveBeenCalled();
  });

  it('GET /watch ends the stream when the pane exits (not just on client close)', async () => {
    let exitCb: (() => void) | null = null;
    const unsub = vi.fn(() => {});
    const deps = baseDeps({
      subscribeToAgent: () => true,
      unsubscribeFromAgent: unsub,
      onAgentExit: (_id, cb) => {
        exitCb = cb;
        return () => {};
      },
    });
    const server = http.createServer(createControlHandler(deps));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;

    let ended = false;
    await new Promise<void>((resolve) => {
      http.get({ host: '127.0.0.1', port, path: '/panes/aaaaaa/watch' }, (res) => {
        res.on('data', () => {
          // Connected + initial line delivered → simulate the pane exiting.
          if (exitCb) {
            const c = exitCb;
            exitCb = null;
            c();
          }
        });
        res.on('end', () => {
          ended = true;
          resolve();
        });
      });
    });
    server.close();
    expect(ended).toBe(true); // stream terminated on pane exit, did not hang
    expect(unsub).toHaveBeenCalled();
  });
});
