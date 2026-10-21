// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProgress } from '../../src/core/progress';
import { exportProgress } from '../../src/core/progressFile';
import { _resetDbForTests, saveChart } from '../../src/core/storage';
import type { Chart } from '../../src/core/types';
import { ChartScreen } from '../../src/ui/screens/ChartScreen';
import { tinyOk, tinyWithDuplicate } from '../helpers/tinyCharts';

// The canvas needs layout and a 2D context jsdom does not have; these tests are about the menu.
vi.mock('../../src/ui/chart/ChartCanvas', () => ({ ChartCanvas: () => null }));

const WARNING = 'Название не совпадает с этой схемой. Проверьте, что это нужный файл.';

async function open(chart: Chart = tinyOk(), tab: 'scheme' | 'key' = 'scheme') {
  await saveChart({ id: 'c1', pdfHash: 'h', chart, createdAt: 1 }, new Blob(['pdf']));
  const props = { chartId: 'c1', tab, onTabChange() {}, onEditKey() {}, onDeleted() {}, onBack() {} };
  const r = render(createElement(ChartScreen, props));
  await screen.findByRole('heading', { name: chart.title });
  return r;
}

async function importFile(container: HTMLElement, blob: Blob) {
  const input = container.querySelector<HTMLInputElement>('input[accept=".json,application/json"]')!;
  fireEvent.change(input, { target: { files: [new File([blob], 'p.krestik.json')] } });
  await screen.findByRole('alertdialog');
}

beforeEach(async () => {
  await _resetDbForTests();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ChartScreen progress import', () => {
  it("names the file's chart and warns when the title differs", async () => {
    const { container } = await open();
    await importFile(container, exportProgress({ ...tinyOk(), title: 'Другая' }, createProgress(4)));
    expect(screen.getByText('Файл от схемы «Другая»')).toBeTruthy();
    expect(screen.getByText(WARNING)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Загрузить' })).toBeTruthy();
  });

  it('shows no warning when the title matches', async () => {
    const { container } = await open();
    await importFile(container, exportProgress(tinyOk(), createProgress(4)));
    expect(screen.getByText('Файл от схемы «tiny»')).toBeTruthy();
    expect(screen.queryByText(WARNING)).toBeNull();
  });
});

describe('ChartScreen progress export', () => {
  const exportNow = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Меню схемы' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Сохранить прогресс в файл' }));
  };

  it('uses the share sheet when files can be shared', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    await open();
    exportNow();
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const file: File = share.mock.calls[0][0].files[0];
    expect(file.name).toMatch(/^tiny \d{4}-\d{2}-\d{2}\.krestik\.json$/);
    expect(click).not.toHaveBeenCalled();
  });

  it('stays silent when the user closes the share sheet', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share });
    await open();
    exportNow();
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Не удалось сохранить файл')).toBeNull();
  });

  it('falls back to a download link without file sharing', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toMatch(/^tiny \d{4}-\d{2}-\d{2}\.krestik\.json$/);
    });
    await open();
    exportNow();
    expect(click).toHaveBeenCalledTimes(1);
  });
});

describe('ChartScreen key tab', () => {
  it('shows the counts of a duplicated symbol on its first row only', async () => {
    await open(tinyWithDuplicate(), 'key');
    const rows = screen.getAllByRole('listitem').map((li) => li.querySelector('.key__num')!.textContent);
    expect(rows).toEqual(['0 / 2', '-', '0 / 1']);
  });
});
