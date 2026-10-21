import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Chart } from './types';
import { createProgress, type Progress } from './progress';

export interface StoredChart {
  id: string;
  pdfHash: string;
  chart: Chart;
  createdAt: number;
}

interface StoredProgress {
  stitched: Uint8Array;
  markedAt: Uint32Array;
}

interface KrestikDB extends DBSchema {
  charts: { key: string; value: StoredChart; indexes: { pdfHash: string } };
  pdfs: { key: string; value: Blob };
  progress: { key: string; value: StoredProgress };
}

const DB_NAME = 'krestik';
let dbPromise: Promise<IDBPDatabase<KrestikDB>> | null = null;

function db(): Promise<IDBPDatabase<KrestikDB>> {
  dbPromise ??= openDB<KrestikDB>(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore('charts', { keyPath: 'id' }).createIndex('pdfHash', 'pdfHash');
      d.createObjectStore('pdfs');
      d.createObjectStore('progress');
    },
  });
  return dbPromise;
}

/** Test helper: closes and deletes the database. */
export async function _resetDbForTests(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
  await deleteDB(DB_NAME);
}

export async function saveChart(c: StoredChart, pdf: Blob): Promise<void> {
  const tx = (await db()).transaction(['charts', 'pdfs'], 'readwrite');
  await Promise.all([tx.objectStore('charts').put(c), tx.objectStore('pdfs').put(pdf, c.id), tx.done]);
}

/** Replaces the chart record only (key edits); the PDF and progress stay. */
export async function updateChart(c: StoredChart): Promise<void> {
  await (await db()).put('charts', c);
}

export async function findChartByHash(hash: string): Promise<StoredChart | undefined> {
  return (await db()).getFromIndex('charts', 'pdfHash', hash);
}

export async function getChart(id: string): Promise<StoredChart | undefined> {
  return (await db()).get('charts', id);
}

export async function listCharts(): Promise<StoredChart[]> {
  return (await db()).getAll('charts');
}

export async function deleteChart(id: string): Promise<void> {
  const tx = (await db()).transaction(['charts', 'pdfs', 'progress'], 'readwrite');
  await Promise.all([
    tx.objectStore('charts').delete(id),
    tx.objectStore('pdfs').delete(id),
    tx.objectStore('progress').delete(id),
    tx.done,
  ]);
}

export async function loadProgress(id: string, size: number): Promise<Progress> {
  const s = await (await db()).get('progress', id);
  if (!s || s.stitched.length !== size || s.markedAt.length !== size) return createProgress(size);
  return createProgress(size, s.stitched, s.markedAt);
}

export async function saveProgress(id: string, p: Progress): Promise<void> {
  await (await db()).put('progress', { stitched: p.stitched, markedAt: p.markedAt }, id);
}

export async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
