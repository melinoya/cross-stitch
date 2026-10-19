import { describe, expect, it } from 'vitest';
import { dmcColor, dmcName } from '../../src/core/dmc';
import { parsedDragon, parsedWhatDwells } from '../helpers/parsed';

describe('dmc', () => {
  it('looks up colors', () => {
    expect(dmcColor('310')).toBe('#000000');
    expect(dmcColor('BLANC')).toBe('#FFFFFF');
    expect(dmcColor('ECRU')).not.toBeNull();
    expect(dmcColor('99999')).toBeNull();
  });
  it('is case-insensitive; WHITE is BLANC', () => {
    expect(dmcColor('ecru')).toBe(dmcColor('ECRU'));
    expect(dmcColor('white')).toBe(dmcColor('BLANC'));
  });
  it('normalises leading zeros', () => {
    expect(dmcColor('01')).not.toBeNull();
    expect(dmcColor('1')).toBe(dmcColor('01'));
    expect(dmcColor('001')).toBe(dmcColor('01'));
    expect(dmcColor('0310')).toBe('#000000');
    expect(dmcColor('0')).toBeNull();
    expect(dmcColor('00')).toBeNull();
  });
  it('returns full names', () => {
    expect(dmcName('01')).toBe('White Tin');
    expect(dmcName('310')).toBe('Black');
    expect(dmcName('nope')).toBeNull();
    expect(dmcName('BLANC')).toBe('White');
    expect(dmcName('WHITE')).toBe('White');
    expect(dmcName('B5200')).toBe('Snow White');
  });
  it('knows every code of both fixture keys', async () => {
    const wdKey = (await parsedWhatDwells()).chart.key;
    const dragonKey = (await parsedDragon()).chart.key;
    for (const e of [...wdKey, ...dragonKey]) expect(dmcColor(e.code), e.code).not.toBeNull();
  });
});
