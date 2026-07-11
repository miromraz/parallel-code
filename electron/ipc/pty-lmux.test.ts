import { describe, it, expect } from 'vitest';
import { resolveAgentIdFrom } from './pty.js';

const IDS = [
  'abcdef01-1111-2222-3333-444444444444',
  'abcdef02-5555-6666-7777-888888888888',
  'ffffffff-9999-0000-1111-222222222222',
];

describe('resolveAgentIdFrom', () => {
  it('returns exact match', () => {
    const id = 'ffffffff-9999-0000-1111-222222222222';
    expect(resolveAgentIdFrom(IDS, id)).toEqual({ status: 'ok', agentId: id });
  });

  it('resolves an unambiguous >=6 char prefix', () => {
    expect(resolveAgentIdFrom(IDS, 'ffffff')).toEqual({
      status: 'ok',
      agentId: 'ffffffff-9999-0000-1111-222222222222',
    });
  });

  it('reports ambiguous prefix', () => {
    expect(resolveAgentIdFrom(IDS, 'abcdef')).toEqual({ status: 'ambiguous' });
  });

  it('rejects too-short prefix as not_found', () => {
    expect(resolveAgentIdFrom(IDS, 'abc')).toEqual({ status: 'not_found' });
  });

  it('reports not_found for unknown', () => {
    expect(resolveAgentIdFrom(IDS, 'zzzzzz')).toEqual({ status: 'not_found' });
  });

  it('prefers an exact match even when it is also a prefix of another id', () => {
    const ids = ['abcdef', 'abcdefghij'];
    expect(resolveAgentIdFrom(ids, 'abcdef')).toEqual({ status: 'ok', agentId: 'abcdef' });
  });
});
