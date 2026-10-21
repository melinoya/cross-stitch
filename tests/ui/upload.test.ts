// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseInWorker } from '../../src/core/pdf/parseInWorker';
import { _resetDbForTests, listCharts, saveChart, sha256 } from '../../src/core/storage';
import type { ParseResult } from '../../src/core/types';
import { Upload } from '../../src/ui/screens/Upload';
import { tinyOk } from '../helpers/tinyCharts';

vi.mock('../../src/core/pdf/parseInWorker', () => ({ parseInWorker: vi.fn() }));
const parse = vi.mocked(parseInWorker);

const PDF = '%PDF-1.4 test';

function show() {
  const onOpen = vi.fn();
  const onCancel = vi.fn();
  const r = render(createElement(Upload, { onOpen, onCancel }));
  const pick = () => {
    const input = r.container.querySelector<HTMLInputElement>('input[type=file]')!;
    fireEvent.change(input, { target: { files: [new File([PDF], 'chart.pdf', { type: 'application/pdf' })] } });
  };
  return { ...r, onOpen, onCancel, pick };
}

/** parseInWorker that never finishes; returns the signal it got. */
function hangingParse(): () => AbortSignal | undefined {
  let signal: AbortSignal | undefined;
  parse.mockImplementation((_data, _progress, s) => {
    signal = s;
    return new Promise<ParseResult>(() => {});
  });
  return () => signal;
}

beforeEach(async () => {
  await _resetDbForTests();
  parse.mockReset();
});
afterEach(cleanup);

describe('Upload', () => {
  it('shows a parse error and saves nothing', async () => {
    parse.mockResolvedValue({ kind: 'error', message: 'Не удалось разобрать схему: нет листов' });
    const { pick, onOpen } = show();
    pick();
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Не удалось разобрать схему: нет листов');
    expect(screen.getByText('Выбрать другой файл')).toBeTruthy();
    expect(parse).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    expect(await listCharts()).toEqual([]);
  });

  it('opens an already stored PDF without parsing it again', async () => {
    const hash = await sha256(await new Blob([PDF]).arrayBuffer());
    await saveChart({ id: 'old', pdfHash: hash, chart: tinyOk(), createdAt: 1 }, new Blob([PDF]));
    const { pick, onOpen } = show();
    pick();
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('old'));
    expect(parse).not.toHaveBeenCalled();
    expect((await listCharts()).map((c) => c.id)).toEqual(['old']);
  });

  it('«Отмена» stops the running parse', async () => {
    const signal = hangingParse();
    const { pick, onCancel } = show();
    pick();
    await waitFor(() => expect(signal()).toBeDefined());
    expect(signal()!.aborted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(signal()!.aborted).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('leaving the screen stops the running parse', async () => {
    const signal = hangingParse();
    const { pick, unmount } = show();
    pick();
    await waitFor(() => expect(signal()).toBeDefined());
    unmount();
    expect(signal()!.aborted).toBe(true);
  });
});
