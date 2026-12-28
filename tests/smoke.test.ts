import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasFixture } from './helpers/loadPdf';

const fixtures = [
  'what-dwells.pdf',
  'stained-glass-dragon.pdf',
  'beach-huts-scan.pdf',
  'what-dwells.pk_progress',
];

describe.skipIf(!hasFixture(...fixtures))('fixtures', () => {
  it.each(fixtures)('%s exists and is not empty', (name) => {
    expect(statSync(`tests/fixtures/${name}`).size).toBeGreaterThan(0);
  });
});
