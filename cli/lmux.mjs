#!/usr/bin/env node
// lmux — control the panes of a running Parallel Code (lmux) app over its Unix
// control socket. Any managed pane gets this on PATH plus LMUX_SOCK / LMUX_AGENT_ID
// / LMUX_TASK_ID in its env, so an agent can enumerate and drive sibling panes.

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Exit quietly when our reader goes away (e.g. `lmux watch | head`) instead of
// crashing with an unhandled EPIPE — this is a stream error, not a rejection.
process.stdout.on('error', (e) => {
  if (e.code === 'EPIPE') process.exit(0);
  throw e;
});

function sockPath() {
  if (process.env.LMUX_SOCK) return process.env.LMUX_SOCK;
  const base = process.env.XDG_RUNTIME_DIR || path.join(os.homedir(), '.parallel-code');
  return path.join(base, 'lmux', 'control.sock');
}

function call(method, p, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath: sockPath(), method, path: p, headers: { 'content-type': 'application/json' } },
      (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = d ? JSON.parse(d) : null;
          } catch {
            parsed = d;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      },
    );
    req.on('error', (e) =>
      reject(
        e.code === 'ENOENT' || e.code === 'ECONNREFUSED'
          ? new Error('lmux: control socket not found — is Parallel Code running?')
          : e,
      ),
    );
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

// Open a streaming GET over the socket; call onLine(obj) per NDJSON line. Runs
// until the process is interrupted or the server closes.
function stream(p, onLine) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: sockPath(), method: 'GET', path: p }, (res) => {
      if (res.statusCode !== 200) {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => reject(new Error(`lmux: ${res.statusCode} ${d}`)));
        return;
      }
      res.setEncoding('utf8');
      let buf = '';
      res.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (line) {
            try {
              onLine(JSON.parse(line));
            } catch {
              /* skip malformed line */
            }
          }
        }
      });
      res.on('end', resolve);
    });
    req.on('error', (e) =>
      reject(
        e.code === 'ENOENT' || e.code === 'ECONNREFUSED'
          ? new Error('lmux: control socket not found — is Parallel Code running?')
          : e,
      ),
    );
    req.end();
  });
}

function die(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

const [cmd, ...rest] = process.argv.slice(2);

// Flags that take a value; everything else `--x` is a boolean.
const VALUE_FLAGS = new Set(['lines', 'name', 'prompt', 'project', 'agent', 'base', 'dir']);
const positionals = [];
const flags = {};
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a.startsWith('--')) {
    const key = a.slice(2);
    if (VALUE_FLAGS.has(key)) flags[key] = rest[++i];
    else flags[key] = true;
  } else {
    positionals.push(a);
  }
}
const flag = (name) => flags[name];
const has = (name) => flags[name] === true;

async function main() {
  if (cmd === 'self') {
    console.log(
      JSON.stringify({
        agentId: process.env.LMUX_AGENT_ID ?? null,
        taskId: process.env.LMUX_TASK_ID ?? null,
        sock: sockPath(),
      }),
    );
    return;
  }

  if (cmd === 'list') {
    const { status, body } = await call('GET', '/panes');
    if (status !== 200) die(`lmux: ${body?.error ?? status}`);
    if (!body.length) {
      console.log('(no panes)');
      return;
    }
    for (const p of body) {
      const kind = p.isShell ? 'shell' : 'agent';
      console.log(
        `${p.agentId.slice(0, 8)}  ${kind.padEnd(5)}  ${p.taskName}  ${p.lastLine ?? ''}`,
      );
    }
    return;
  }

  if (cmd === 'read') {
    const id = positionals[0];
    if (!id) die('usage: lmux read <agentId> [--lines N]');
    const lines = flag('lines');
    const q = lines ? `?lines=${encodeURIComponent(lines)}` : '';
    const { status, body } = await call('GET', `/panes/${encodeURIComponent(id)}/output${q}`);
    if (status !== 200) die(`lmux: ${body?.error ?? status}`);
    const out = body.output ?? '';
    process.stdout.write(out.endsWith('\n') || out === '' ? out : out + '\n');
    return;
  }

  if (cmd === 'send') {
    const id = positionals[0];
    const text = positionals[1];
    if (!id || text === undefined) die('usage: lmux send <agentId> "<text>" [--enter] [--raw]');
    const { status, body } = await call('POST', `/panes/${encodeURIComponent(id)}/send`, {
      data: text,
      enter: has('enter'),
      raw: has('raw'),
    });
    if (status !== 200) die(`lmux: ${body?.error ?? status}`);
    return;
  }

  if (cmd === 'new') {
    const name = flag('name');
    if (!name) die('usage: lmux new --name X --prompt "…" [--project P] [--agent A] [--base B]');
    const { status, body } = await call('POST', '/panes', {
      name,
      prompt: flag('prompt'),
      project: flag('project'),
      agent: flag('agent'),
      base: flag('base'),
      fromTaskId: process.env.LMUX_TASK_ID,
    });
    if (status !== 200) die(`lmux: ${body?.error ?? status}`, status === 503 ? 3 : 1);
    // The pane's PTY spawns a beat after the task is created (reactive render →
    // SpawnAgent IPC). Wait until it's addressable so an immediate `lmux send`
    // from the recipe won't 404. Best-effort: give up after ~5s and print anyway.
    if (body?.agentId) {
      for (let i = 0; i < 50; i++) {
        const { body: panes } = await call('GET', '/panes');
        if (Array.isArray(panes) && panes.some((p) => p.agentId === body.agentId)) break;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    console.log(JSON.stringify(body));
    return;
  }

  if (cmd === 'watch') {
    const id = positionals[0];
    if (!id) die('usage: lmux watch <agentId>');
    await stream(`/panes/${encodeURIComponent(id)}/watch`, (obj) => {
      if (typeof obj.data === 'string') process.stdout.write(obj.data);
    });
    return;
  }

  if (cmd === 'rpc') {
    const m = positionals[0];
    const p = positionals[1];
    if (!m || !p) die('usage: lmux rpc <METHOD> <path> [jsonBody]');
    let body;
    if (positionals[2] !== undefined) {
      try {
        body = JSON.parse(positionals[2]);
      } catch {
        die('lmux rpc: body must be valid JSON');
      }
    }
    const { status, body: resp } = await call(m.toUpperCase(), p, body);
    console.log(typeof resp === 'string' ? resp : JSON.stringify(resp, null, 2));
    if (status >= 400) process.exit(1);
    return;
  }

  if (cmd === 'install-skill') {
    const src = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'skills',
      'lmux',
      'SKILL.md',
    );
    if (!fs.existsSync(src)) die(`lmux: skill file not found at ${src}`);
    const destDir = flag('dir') || path.join(os.homedir(), '.claude', 'skills', 'lmux');
    fs.mkdirSync(destDir, { recursive: true });
    const dest = path.join(destDir, 'SKILL.md');
    fs.copyFileSync(src, dest);
    console.log(`installed lmux skill -> ${dest}`);
    return;
  }

  die(
    'lmux <list | read <id> [--lines N] | send <id> "text" [--enter|--raw] | ' +
      'new --name X --prompt "…" [--agent A] | watch <id> | rpc <METHOD> <path> [json] | ' +
      'install-skill [--dir D] | self>',
  );
}

main().catch((e) => die(e.message));
