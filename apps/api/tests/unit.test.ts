import { describe, it, expect } from 'vitest';
import { computeNewPosition, canManage, POSITION_GAP } from '../src/utils/helpers.js';

describe('computeNewPosition', () => {
  it('returns gap for empty column', () => { expect(computeNewPosition(null, null)).toBe(POSITION_GAP); });
  it('inserts before first', () => { expect(computeNewPosition(null, 1000)).toBe(0); });
  it('inserts after last', () => { expect(computeNewPosition(2000, null)).toBe(3000); });
  it('uses midpoint between neighbours', () => { expect(computeNewPosition(1000, 2000)).toBe(1500); });
  it('midpoint stays ordered after repeated inserts', () => {
    let a = 1000; const b = 2000;
    for (let i = 0; i < 10; i++) { const mid = computeNewPosition(a, b); expect(mid).toBeGreaterThan(a); expect(mid).toBeLessThan(b); a = mid; }
  });
});

describe('canManage (RBAC)', () => {
  it('owner can manage admin-level actions', () => { expect(canManage('owner', 'admin')).toBe(true); });
  it('admin cannot do owner-only actions', () => { expect(canManage('admin', 'owner')).toBe(false); });
  it('member cannot do admin actions', () => { expect(canManage('member', 'admin')).toBe(false); });
  it('member can do member actions', () => { expect(canManage('member', 'member')).toBe(true); });
  it('undefined role is denied', () => { expect(canManage(undefined, 'member')).toBe(false); });
});

// Mentions are identity-bound (mentionUserIds validated server-side);
// free-text @name matching was removed in IMP-7, so there is no
// parseMentions helper to unit-test anymore. See fix-round.test.ts.
