import { describe, it, expect, vi, beforeEach } from 'vitest';

const writes: Array<[string, string]> = [];

vi.mock('../ipc/pty.js', () => ({
  writeToAgent: (id: string, d: string) => writes.push([id, d]),
  isBracketedPasteEnabled: (id: string) => id === 'bp',
}));

import { sendToAgent } from './send.js';

describe('sendToAgent', () => {
  beforeEach(() => {
    writes.length = 0;
  });

  it('semantic send writes FOCUS_IN, body, then CR', async () => {
    await sendToAgent('plain', 'hello', { enter: true });
    expect(writes).toEqual([
      ['plain', '\x1b[I'],
      ['plain', 'hello'],
      ['plain', '\r'],
    ]);
  });

  it('omits CR when enter is false', async () => {
    await sendToAgent('plain', 'hello', { enter: false });
    expect(writes).toEqual([
      ['plain', '\x1b[I'],
      ['plain', 'hello'],
    ]);
  });

  it('wraps body in bracketed paste when the pane has it enabled', async () => {
    await sendToAgent('bp', 'hi', { enter: true });
    expect(writes[1]).toEqual(['bp', '\x1b[200~hi\x1b[201~']);
  });

  it('raw send writes exact bytes with no focus/wrap/CR', async () => {
    await sendToAgent('plain', 'q', { raw: true, enter: true });
    expect(writes).toEqual([['plain', 'q']]);
  });

  it('serializes concurrent sends to the same agent (no interleave)', async () => {
    await Promise.all([
      sendToAgent('plain', 'A', { enter: true }),
      sendToAgent('plain', 'B', { enter: true }),
    ]);
    const bodies = writes.filter((w) => w[1] === 'A' || w[1] === 'B').map((w) => w[1]);
    expect(bodies).toEqual(['A', 'B']);
    const lastA = writes.map((w) => w[1]).lastIndexOf('A');
    const firstB = writes.findIndex((w) => w[1] === 'B');
    expect(lastA).toBeLessThan(firstB - 1); // A's trailing CR precedes B's focus
  });
});
