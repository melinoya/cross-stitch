import { describe, expect, it } from 'vitest';
import { dmcName } from '../../src/core/dmc';
import { reconcile } from '../../src/core/reconcile';
import { applyKeyFix, renameEntry } from '../../src/ui/keyEdit';
import { tinyOk, tinyWithDuplicate, tinyWithMissingKey } from '../helpers/tinyCharts';

const kinds = (issues: ReturnType<typeof reconcile>) => issues.map((i) => i.kind);

describe('applyKeyFix', () => {
  it('adds a key entry for a symbol missing from the key, name from dmcName', () => {
    const tiny = tinyWithMissingKey();
    expect(kinds(reconcile(tiny))).toContain('symbol-not-in-key');
    const fixed = applyKeyFix(tiny, 'ursa:Z', { code: '310' });
    expect(kinds(reconcile(fixed))).not.toContain('symbol-not-in-key');
    const entry = fixed.key.find((e) => e.symbol === 'ursa:Z');
    expect(entry).toEqual({ symbol: 'ursa:Z', brand: 'DMC', code: '310', name: dmcName('310') });
    expect(fixed.key).toHaveLength(2);
  });

  it('uses the given name, and the code when DMC does not know it', () => {
    const tiny = tinyWithMissingKey();
    expect(applyKeyFix(tiny, 'ursa:Z', { code: '310', name: 'Чёрный' }).key[1].name).toBe('Чёрный');
    expect(applyKeyFix(tiny, 'ursa:Z', { code: '99999' }).key[1].name).toBe('99999');
  });

  it('changes an existing entry in place, keeping strands and stitches', () => {
    const tiny = tinyOk();
    const fixed = applyKeyFix(tiny, 'courier:B', { code: '666' });
    expect(fixed.key[1]).toEqual({
      symbol: 'courier:B', brand: 'DMC', code: '666', name: dmcName('666'), strands: 2, stitches: 1,
    });
    expect(fixed.key[0]).toBe(tiny.key[0]);
    expect(reconcile(fixed)).toEqual([]);
  });

  it('collapses a duplicate symbol to the single fixed entry', () => {
    const tiny = tinyWithDuplicate();
    expect(kinds(reconcile(tiny))).toContain('duplicate-symbol');
    const fixed = applyKeyFix(tiny, 'ursa:A', { code: '321' });
    expect(fixed.key.filter((e) => e.symbol === 'ursa:A')).toEqual([
      { symbol: 'ursa:A', brand: 'DMC', code: '321', name: dmcName('321'), strands: 2, stitches: 1 },
    ]);
    expect(fixed.key.map((e) => e.symbol)).toEqual(['ursa:A', 'courier:B']);
    expect(kinds(reconcile(fixed))).not.toContain('duplicate-symbol');
  });

  it('collapsing to a code no duplicate had drops the stale stitch count', () => {
    const fixed = applyKeyFix(tinyWithDuplicate(), 'ursa:A', { code: 'blanc' });
    expect(fixed.key[0]).toEqual({ symbol: 'ursa:A', brand: 'DMC', code: 'blanc', name: dmcName('blanc'), strands: 2 });
  });

  it('does not mutate the input chart', () => {
    const tiny = tinyWithDuplicate();
    const before = structuredClone(tiny);
    const fixed = applyKeyFix(tiny, 'ursa:A', { code: '310' });
    expect(tiny).toEqual(before);
    expect(fixed).not.toBe(tiny);
    expect(fixed.key).not.toBe(tiny.key);
    expect(fixed.cells).toBe(tiny.cells);
  });
});

describe('renameEntry', () => {
  it('changes only the name', () => {
    const tiny = tinyOk();
    const renamed = renameEntry(tiny, 'ursa:A', 'Чёрный');
    expect(renamed.key[0]).toEqual({ ...tiny.key[0], name: 'Чёрный' });
    expect(renamed.key[1]).toBe(tiny.key[1]);
    expect({ ...renamed, key: tiny.key }).toEqual(tiny);
  });

  it('does not mutate the input chart', () => {
    const tiny = tinyOk();
    const before = structuredClone(tiny);
    renameEntry(tiny, 'ursa:A', 'x');
    expect(tiny).toEqual(before);
  });
});
