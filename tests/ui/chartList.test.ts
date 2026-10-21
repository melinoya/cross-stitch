// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { _resetDbForTests } from '../../src/core/storage';
import type { Persistence } from '../../src/ui/persist';
import { ChartList, DENIED_TEXT } from '../../src/ui/screens/ChartList';

const show = (persistence: Persistence | null) =>
  render(
    createElement(ChartList, {
      persistence,
      notice: null,
      onDismissNotice() {},
      onOpen() {},
      onUpload() {},
    }),
  );

beforeEach(async () => {
  await _resetDbForTests();
});
afterEach(cleanup);

describe('ChartList', () => {
  it.each(['denied', 'unsupported'] as const)('shows the export hint when persistence is %s', async (p) => {
    show(p);
    await screen.findByText(/Схем пока нет/);
    expect(screen.getByText(DENIED_TEXT, { exact: false })).toBeTruthy();
  });

  it('hides the export hint when persistence is granted', async () => {
    show('granted');
    await screen.findByText(/Схем пока нет/);
    expect(screen.queryByText(DENIED_TEXT, { exact: false })).toBeNull();
  });

  it('credits the thread colour data with links to the source and the license', async () => {
    show('granted');
    const footer = await screen.findByRole('contentinfo');
    expect(footer.textContent).toBe('Цвета ниток: craft-color-codes (MakeBead), CC BY 4.0');
    const source = screen.getByRole('link', { name: 'craft-color-codes' }) as HTMLAnchorElement;
    const license = screen.getByRole('link', { name: 'CC BY 4.0' }) as HTMLAnchorElement;
    expect(source.href).toBe('https://github.com/makebead/craft-color-codes');
    expect(license.href).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(source.target).toBe('_blank');
    expect(license.target).toBe('_blank');
  });
});
