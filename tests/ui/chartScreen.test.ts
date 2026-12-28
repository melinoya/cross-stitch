// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProgress } from '../../src/core/progress';
import { exportProgress } from '../../src/core/progressFile';
import * as storage from '../../src/core/storage';
import { _resetDbForTests, getChart, saveChart } from '../../src/core/storage';
import type { Chart } from '../../src/core/types';
import { ChartScreen } from '../../src/ui/screens/ChartScreen';
import { tinyOk, tinyWithDuplicate } from '../helpers/tinyCharts';

const { mockParseInWorker, lastCanvasState } = vi.hoisted(() => ({
  mockParseInWorker: vi.fn(),
  lastCanvasState: { current: null as { pageLayout?: unknown } | null },
}));

vi.mock('../../src/core/pdf/parseInWorker', () => ({ parseInWorker: mockParseInWorker }));

// The canvas needs layout and a 2D context jsdom does not have; capture the latest state.
vi.mock('../../src/ui/chart/ChartCanvas', () => ({
  ChartCanvas: ({ state }: { state: { pageLayout?: unknown } }) => {
    lastCanvasState.current = state;
    return null;
  },
}));

const WARNING = 'Название не совпадает с этой схемой. Проверьте, что это нужный файл.';

const open = async (chart: Chart = tinyOk(), tab: 'scheme' | 'key' = 'scheme') => {
  await saveChart({ id: 'c1', pdfHash: 'h', chart, createdAt: 1 }, new Blob(['pdf']));
  const props = { chartId: 'c1', tab, onTabChange() {}, onEditKey() {}, onDeleted() {}, onBack() {} };
  const r = render(createElement(ChartScreen, props));
  await screen.findByRole('heading', { name: chart.title });
  return r;
};

const importFile = async (container: HTMLElement, blob: Blob) => {
  const input = container.querySelector<HTMLInputElement>('input[accept=".json,application/json"]')!;
  fireEvent.change(input, { target: { files: [new File([blob], 'p.krestik.json')] } });
  await screen.findByRole('alertdialog');
};

beforeEach(async () => {
  lastCanvasState.current = null;
  mockParseInWorker.mockReset();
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

describe('ChartScreen page view', () => {
  it('toggles page layout immediately when chart.pages is already stored', async () => {
    const chart: Chart = {
      ...tinyOk(),
      pages: [
        { col: 0, row: 0, width: 1, height: 2 },
        { col: 1, row: 0, width: 1, height: 2 },
      ],
    };
    await open(chart);
    const btn = screen.getByRole('button', { name: 'Листы' });
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(lastCanvasState.current?.pageLayout).toBeNull();

    fireEvent.click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(lastCanvasState.current?.pageLayout).not.toBeNull();
    expect(mockParseInWorker).not.toHaveBeenCalled();

    fireEvent.click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(lastCanvasState.current?.pageLayout).toBeNull();
  });

  it('backfills pages and glyphPaths from the stored PDF when an older chart lacks them', async () => {
    const pages = [{ col: 0, row: 0, width: 2, height: 2 }];
    const glyphPaths = { 'ursa:A': 'M10 10L90 90Z', 'courier:B': 'M20 20L80 80Z' };
    // jsdom's Blob loses its prototype across fake-indexeddb's Node structuredClone;
    // real Blob round-trip is tested in tests/core/storage.test.ts.
    vi.spyOn(storage, 'getPdf').mockResolvedValue(new Blob(['pdf']));
    mockParseInWorker.mockResolvedValue({
      kind: 'chart',
      chart: { ...tinyOk(), pages, glyphPaths },
      report: { sheetCount: 1, copiesFound: 1, offLatticeGlyphs: 0 },
    });
    const { container } = await open(tinyOk(), 'key');
    await waitFor(() => expect(container.querySelector('svg.glyph__svg path')?.getAttribute('d')).toBe('M10 10L90 90Z'));
    expect(mockParseInWorker).toHaveBeenCalledTimes(1);
    const saved = await getChart('c1');
    expect(saved?.chart.pages).toEqual(pages);
    expect(saved?.chart.glyphPaths).toEqual(glyphPaths);
  });
});
