#!/usr/bin/env node
// lmux — control the panes of a running Parallel Code (lmux) app over its Unix
// control socket. Any managed pane gets this on PATH plus LMUX_SOCK / LMUX_AGENT_ID
// / LMUX_TASK_ID in its env, so an agent can enumerate and drive sibling panes.

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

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

function die(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

const [cmd, ...rest] = process.argv.slice(2);

// Flags that take a value; everything else `--x` is a boolean.
const VALUE_FLAGS = new Set(['lines', 'name', 'prompt', 'project', 'agent', 'base']);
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
    console.log(JSON.stringify(body));
    return;
  }

  die('lmux <list | read <id> | send <id> "text" [--enter] | new --name X --prompt "…" | self>');
}

main().catch((e) => die(e.message));
