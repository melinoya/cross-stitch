// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dmcName } from '../../src/core/dmc';
import { _resetDbForTests, getChart, saveChart } from '../../src/core/storage';
import type { Chart, ParseReport } from '../../src/core/types';
import { KeyEdit } from '../../src/ui/screens/KeyEdit';
import { tinyWithDuplicate, tinyWithMissingKey } from '../helpers/tinyCharts';

const report: ParseReport = { sheetCount: 1, copiesFound: 3, offLatticeGlyphs: 0 };

afterEach(cleanup);

describe('KeyEdit (new)', () => {
  it('fixes a symbol missing from the key with a DMC number and hands back the chart', async () => {
    const onDone = vi.fn();
    render(createElement(KeyEdit, { mode: 'new', chart: tinyWithMissingKey(), report, onDone, onCancel: () => {} }));
    expect(screen.getByText('Найдено копий схемы в файле: 3')).toBeTruthy();
    expect(screen.queryByText(/пока не поддерживаются/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Исправить' }));
    const code = screen.getByLabelText('Номер DMC');
    fireEvent.change(code, { target: { value: '99999' } });
    expect(screen.getByText('Такого номера DMC нет')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Применить' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(code, { target: { value: '310' } });
    expect(screen.getByText(dmcName('310')!)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    expect(screen.getByText('Ключ совпадает со схемой')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const chart: Chart = onDone.mock.calls[0][0];
    expect(chart.key.find((e) => e.symbol === 'ursa:Z')).toMatchObject({ code: '310', name: dmcName('310') });
  });

  it('shows the off-lattice line only when there are such glyphs', () => {
    render(createElement(KeyEdit, {
      mode: 'new', chart: tinyWithMissingKey(), report: { ...report, offLatticeGlyphs: 12 }, onDone: () => {}, onCancel: () => {},
    }));
    expect(screen.getByText(
      'Найдено 12 элементов, которые пока не поддерживаются (бэкстич, половинки клеток), они не показаны',
    )).toBeTruthy();
  });

  it('resolves a duplicate by picking a colour from the key', () => {
    const onDone = vi.fn();
    render(createElement(KeyEdit, { mode: 'new', chart: tinyWithDuplicate(), report, onDone, onCancel: () => {} }));
    fireEvent.click(screen.getByRole('button', { name: 'Исправить' }));
    fireEvent.change(screen.getByLabelText('Цвет из ключа'), { target: { value: '321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    expect(screen.queryByText(/Один символ у нескольких цветов/)).toBeNull();
    // The kept 321 entry says 1 stitch, the symbol has 2 cells: a count warning remains.
    expect(screen.getByText(/DMC 321: в ключе 1 крестик, на схеме 2/)).toBeTruthy();
  });
});

describe('KeyEdit (existing)', () => {
  beforeEach(async () => {
    await _resetDbForTests();
  });

  it('loads the stored chart and saves the edited key', async () => {
    await saveChart({ id: 'c1', pdfHash: 'h', chart: tinyWithMissingKey(), createdAt: 1 }, new Blob(['pdf']));
    const onDone = vi.fn();
    render(createElement(KeyEdit, { mode: 'existing', chartId: 'c1', onDone, onCancel: () => {} }));
    fireEvent.click(await screen.findByRole('button', { name: 'Исправить' }));
    fireEvent.change(screen.getByLabelText('Номер DMC'), { target: { value: 'blanc' } });
    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Белый' } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const key = (await getChart('c1'))!.chart.key;
    expect(key.find((e) => e.symbol === 'ursa:Z')).toMatchObject({ code: 'blanc', name: 'Белый' });
  });
});
