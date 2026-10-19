# Крестик (PWA для вышивки по PDF-схемам) - план реализации первой версии

> **Для агента-исполнителя:** обязательный под-скилл: superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans, задача за задачей. Шаги размечены чекбоксами (`- [ ]`).

**Цель:** веб-приложение с установкой на домашний экран (Android и iOS), которое разбирает PDF-схему вышивки из MacStitch / WinStitch, показывает её одним полотном, подсвечивает цвет по тапу, рисует направляющие, отмечает вышитое тапом и проведением пальцем с отменой, хранит прогресс локально и переносит прогресс из Pattern Keeper.

**Архитектура:** чистое ядро на TypeScript без React (`src/core/*`: разбор PDF, модель схемы, прогресс, импорт/экспорт), покрытое тестами Vitest на реальных файлах-примерах. Разбор PDF идёт в Web Worker через pdf.js. Интерфейс на React, полотно рисуется на `<canvas>` с отрисовкой только видимой области. Хранение в IndexedDB, сервера нет.

**Стек:** Vite, React 18, TypeScript (strict), pdfjs-dist, idb, @msgpack/msgpack, vite-plugin-pwa, Vitest (+ fake-indexeddb), Playwright не нужен.

**Спецификация:** `docs/superpowers/specs/2026-10-14-cross-stitch-pwa-design.md` (дизайн-документ). Исполнитель читает его целиком перед первой задачей: в нём проверенные факты о формате PDF и `.pk_progress`.

## Глобальные ограничения

- Всё работает на устройстве: никаких запросов к серверам с файлами схем или прогрессом.
- Работа офлайн после первой загрузки (service worker).
- Интерфейс на русском. Тема светлая / тёмная по `prefers-color-scheme`.
- Нельзя использовать `alert` / `confirm` / `prompt`: подтверждения строятся на самой странице.
- Идентичность символа = семейство шрифта (`courier` | `ursa`) + unicode-строка глифа. Семейство берётся из имени шрифта без префикса подмножества (`ECJNIK+`, `AAAAAB+`) и без начертания (`-Bold`). Никогда не сравнивать символы только по unicode.
- Схема 386×500 = 193 000 клеток должна листаться и масштабироваться плавно (60 fps на среднем телефоне при листании).
- Прогресс сохраняется не позже 500 мс после каждого действия и принудительно при `visibilitychange` → `hidden` и `pagehide`.
- Глубина отмены: не меньше 50 действий (берём 100).
- Для каждой клетки хранится время отметки (секунды Unix, `Uint32`), это задел под дневной прогресс и статистику.
- Длинное тире «—» в текстах интерфейса не использовать, только «-».
- Git и пакеты: если проект открыт через папку, примонтированную с машины автора, действуют её правила: git только на чтение с `git --no-optional-locks`, `add` / `commit` / `checkout` / `stash` не запускать, `npm install` не запускать (назвать команду автору). В локальном Claude Code в начале сессии спросить автора, кто делает коммиты и установку пакетов. Шаги «Коммит» ниже означают: закоммитить самому, если автор разрешил, иначе сообщить автору, что задача готова, и предложить сообщение коммита.

## Фикстуры

Автор кладёт в `tests/fixtures/` (файлы есть у неё, в репозиторий их класть можно, они только для тестов):
- `what-dwells.pdf` - What Dwells in the Dark (MacStitch, 154 стр.)
- `stained-glass-dragon.pdf` - Stained Glass Dragon (WinStitch, пересохранён через iOS, 30 стр.)
- `beach-huts-scan.pdf` - Beach Huts (скан, 4 стр. картинками)
- `what-dwells.pk_progress` - прогресс Pattern Keeper к What Dwells in the Dark

Проверенные прототипом значения, которые используются в тестах:

| Факт | What Dwells | Stained Glass Dragon |
|---|---|---|
| Размер схемы | 386 × 500 | 320 × 400 |
| Клеток с символом | 193 000 | 128 000 |
| Строк в ключе | 99 (стр. 149-151) | 124 (стр. 27-30) |
| Разных символов на схеме | 99 | 124 |
| Листы схемы | стр. 2-50, 51-99, 100-148 (три одинаковые копии по 49 листов) | стр. 2-26 (25 листов) |
| Клетка (0,0) | courier `I` | ursa `ƒ` |
| Клетка (385,0) | ursa `'` | - |
| Клетка (0,499) | courier `G` | - |
| Клетка (100,200) | courier `E` | - |

Число клеток по символам What Dwells совпадает с колонкой Stitches ключа: courier `K` → DMC 414, 5144; ursa `K` → DMC 644, 56; courier `M` → DMC 01, 3353; ursa `M` → DMC 400, 38; Ursa-глиф без нормального unicode (в pdftotext U+F024) → DMC 3033, 538; courier `A` → DMC 939, 22487; ursa `A` → DMC 311, 195; courier `B` → DMC 310, 19294; ursa `B` → DMC 3721, 172.

`.pk_progress`: 201 450 клеток = 395 × 510, сдвиг схемы внутри сетки PK dx = 5, dy = 5, вышито 8 980.

## На что смотреть при ревью

1. **PDF не из MacStitch/WinStitch и не скан** (другая программа, защищённый паролем, битый файл): понятное сообщение «Не удалось разобрать схему: ...», приложение не падает, ничего не сохраняется. Тест в задаче 6.
2. **Приложение закрыли сразу после жеста** (смахнули из списка задач): отметки последнего жеста сохранены. Тест в задаче 8 (сброс при `flush()` без ожидания таймера).
3. **Тот же PDF загрузили второй раз**: не создаётся дубль, открывается уже загруженная схема с её прогрессом. Тест в задаче 8 (поиск по SHA-256).
4. **Перенос из Pattern Keeper поверх уже начатого прогресса**: на экране подтверждения сказано, что текущие отметки будут заменены, после подтверждения прогресс заменяется целиком. Тест в задаче 10.
5. **iOS отказал в постоянном хранилище** (`navigator.storage.persist()` вернул `false`): в списке схем видна плашка «Сохраняйте прогресс в файл время от времени» со ссылкой на экспорт. Тест в задаче 15.

---

## Структура файлов

```
src/
  core/
    types.ts              типы модели (SymbolId, Chart, KeyEntry, ...)
    fontFamily.ts         имя шрифта PDF -> семейство
    pdf/
      glyphs.ts           извлечение глифов с позициями из страницы pdf.js
      sheet.ts            лист: шаг сетки, номера линеек, клетки листа
      key.ts              разбор страниц ключа
      parseChart.ts       весь PDF -> ParseResult (склейка листов, копии, ключ, отчёт)
      parse.worker.ts     обёртка Web Worker
    dmc.ts                таблица DMC -> RGB
    reconcile.ts          спорные места ключа
    progress.ts           модель прогресса и отмены
    progressFile.ts       экспорт / импорт своего файла прогресса
    pkImport.ts           разбор и выравнивание .pk_progress
    storage.ts            IndexedDB
    saveScheduler.ts      отложенное сохранение + flush
  ui/
    router.ts             хеш-роутинг
    App.tsx
    screens/ChartList.tsx, Upload.tsx, KeyEdit.tsx, ChartScreen.tsx
    chart/viewport.ts     математика вида (чистые функции)
    chart/renderer.ts     отрисовка canvas
    chart/gestures.ts     распознавание жестов (чистая логика)
    chart/ChartCanvas.tsx
    chart/BottomPanel.tsx, KeyTable.tsx, Rulers.tsx
tests/
  fixtures/...
  core/*.test.ts, ui/*.test.ts
```

---

### Задача 1: Каркас проекта

**Файлы:**
- Создать: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/ui/App.tsx`, `vitest.config.ts`, `tests/smoke.test.ts`, `.gitignore`

**Интерфейсы:**
- Производит: скрипты `npm run dev`, `npm run build`, `npm test`; конфиг Vitest с `testTimeout: 60000` (разбор PDF на фикстурах долгий), окружение `node` по умолчанию.

- [ ] **Шаг 1: Создать проект Vite React TS вручную** (не через интерактивный `npm create`), зависимости: `react`, `react-dom`, `pdfjs-dist`, `idb`, `@msgpack/msgpack`; dev: `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `fake-indexeddb`, `vite-plugin-pwa`. TypeScript `strict: true`.
- [ ] **Шаг 2: Тест-заглушка** `tests/smoke.test.ts`: проверяет, что все четыре файла в `tests/fixtures/` существуют и не пустые.
- [ ] **Шаг 3: Установка пакетов** по правилам из «Глобальных ограничений», затем `npm test`. Ожидается: PASS (если фикстур нет, попросить автора их положить).
- [ ] **Шаг 4: `npm run build`**. Ожидается: сборка без ошибок.
- [ ] **Шаг 5: Коммит** `chore: scaffold vite react ts app`

### Задача 2: Типы модели и семейство шрифта

**Файлы:**
- Создать: `src/core/types.ts`, `src/core/fontFamily.ts`
- Тест: `tests/core/fontFamily.test.ts`

**Интерфейсы:**
- Производит:
```ts
export type FontFamily = 'courier' | 'ursa';
export type SymbolId = string;                 // `${FontFamily}:${unicode}`, напр. "ursa:K"; если unicode пустой или не печатается - `${FontFamily}:cid${код глифа}`
export interface KeyEntry {
  symbol: SymbolId; brand: string; code: string;  // brand 'DMC', code '414' | 'ECRU' | 'BLANC'
  name: string; strands?: number; stitches?: number;
}
export interface Chart {
  title: string; width: number; height: number;
  symbols: SymbolId[];                 // индекс 0 зарезервирован под «пустая клетка»
  cells: Uint16Array;                  // width*height, построчно, значение = индекс в symbols
  key: KeyEntry[];
}
export interface ParseReport { sheetCount: number; copiesFound: number; offLatticeGlyphs: number; declaredSize?: { width: number; height: number } }
export type ParseResult =
  | { kind: 'chart'; chart: Chart; report: ParseReport }
  | { kind: 'image-only' }
  | { kind: 'error'; message: string };
export function symbolId(family: FontFamily, unicode: string): SymbolId;
export function fontFamily(pdfFontName: string): FontFamily | null; // null для Arial и прочих
```

- [ ] **Шаг 1: Тесты**
```ts
expect(fontFamily('ECJNIK+Ursasoftware')).toBe('ursa');
expect(fontFamily('AAAAAB+Ursasoftware')).toBe('ursa');
expect(fontFamily('WKLLTD+Courier')).toBe('courier');
expect(fontFamily('AAAAAC+Courier-Bold')).toBe('courier');
expect(fontFamily('NXQKFZ+Arial')).toBeNull();
expect(fontFamily('AAAAAD+ArialMT')).toBeNull();
expect(symbolId('ursa', 'K')).toBe('ursa:K');
```
- [ ] **Шаг 2: Запустить** `npx vitest run tests/core/fontFamily.test.ts`, ожидается FAIL.
- [ ] **Шаг 3: Реализовать** оба файла.
- [ ] **Шаг 4: Запустить**, ожидается PASS.
- [ ] **Шаг 5: Коммит** `feat(core): model types and font family detection`

### Задача 3: Глифы страницы с позициями

**Файлы:**
- Создать: `src/core/pdf/glyphs.ts`, `tests/helpers/loadPdf.ts`
- Тест: `tests/core/glyphs.test.ts`

**Интерфейсы:**
- Потребляет: `fontFamily` (задача 2).
- Производит:
```ts
export interface PageGlyph { fontName: string; family: FontFamily | null; unicode: string; x: number; y: number; size: number } // центр глифа в координатах страницы, y вниз; size - эффективный кегль
export async function extractGlyphs(page: PDFPageProxy): Promise<PageGlyph[]>;      // пробелы не возвращаются
export async function hasImages(page: PDFPageProxy): Promise<boolean>;
// tests/helpers/loadPdf.ts
export async function loadFixture(name: string): Promise<PDFDocumentProxy>;          // pdfjs-dist/legacy в Node
```

- [ ] **Шаг 1: Тесты** (на What Dwells стр. 51 и Dragon стр. 2):
```ts
const g = await extractGlyphs(await (await loadFixture('what-dwells.pdf')).getPage(51));
const sym = g.filter(x => x.family);
// все символы листа одного кегля 6.8 ± 0.2
expect(new Set(sym.map(x => Math.round(x.size * 10)))).toEqual(new Set([68]));
// оба семейства присутствуют
expect(sym.some(x => x.family === 'ursa')).toBe(true);
expect(sym.some(x => x.family === 'courier')).toBe(true);
// Dragon: кегль в шрифте 1.0, реальный 5.7 из матрицы
const d = await extractGlyphs(await (await loadFixture('stained-glass-dragon.pdf')).getPage(2));
expect(d.filter(x => x.family).every(x => Math.abs(x.size - 5.7) < 0.2)).toBe(true);
```
- [ ] **Шаг 2: Запустить**, ожидается FAIL.
- [ ] **Шаг 3: Реализовать `extractGlyphs`** через `page.getOperatorList()`: отслеживать состояние текста (`beginText`, `setTextMatrix`, `moveText`, `setLeadingMoveText`, `nextLine`, `setLeading`, `setCharSpacing`, `setWordSpacing`, `setHScale`, `setTextRise`, `setFont`) и CTM (`transform`, `save`, `restore`); для `showText` / `showSpacedText` продвигать позицию по `glyph.width` (числа в `showSpacedText` - сдвиг `-n/1000 * fontSize`). Имя шрифта брать из `page.commonObjs.get(fontRef).name` после получения списка операторов. Позицию переводить в координаты вьюпорта страницы (`page.getViewport({ scale: 1 })`, y вниз), возвращать центр глифа. Если `getTextContent` даёт ту же точность по-отдельным символам с именем шрифта, можно использовать его, главное - пройти тесты задач 3-6.
- [ ] **Шаг 4: Запустить**, ожидается PASS.
- [ ] **Шаг 5: Коммит** `feat(pdf): extract positioned glyphs with font family`

### Задача 4: Лист схемы

**Файлы:**
- Создать: `src/core/pdf/sheet.ts`
- Тест: `tests/core/sheet.test.ts`

**Интерфейсы:**
- Потребляет: `PageGlyph` (задача 3).
- Производит:
```ts
export interface SheetCell { col: number; row: number; symbol: SymbolId } // абсолютные, с 0
export interface Sheet { cells: SheetCell[]; pitch: number; offLattice: number }
export function readSheet(glyphs: PageGlyph[]): Sheet | null; // null, если на странице нет решётки символов
```

- [ ] **Шаг 1: Тесты**
```ts
// What Dwells стр. 51 - левый верхний лист: первая клетка (0,0) = courier I
const s = readSheet(await glyphsOf('what-dwells.pdf', 51))!;
expect(s.pitch).toBeCloseTo(8.5, 1);
expect(s.cells.find(c => c.col === 0 && c.row === 0)?.symbol).toBe('courier:I');
expect(s.offLattice).toBe(0);
// стр. 149 (ключ) - не лист
expect(readSheet(await glyphsOf('what-dwells.pdf', 149))).toBeNull();
```
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать `readSheet`**. Символы листа - глифы с `family !== null` и кеглем меньше 9. Шаг сетки - наименьшая устойчивая разница между соседними различными x центров (≈ 8.5 для MacStitch). Номера линеек - числа, собранные из цифр Arial: верхний ряд чисел (минимальный y) - номера столбцов, числа левее первой колонки символов - номера рядов. Номер N на линейке подписывает N-й столбец (с 1), то есть столбец с индексом N-1; привязка числа к колонке - по ближайшему центру колонки к правому краю числа или к линии сетки, калибровать по тесту клетки (0,0) и по тесту задачи 5 (клетки (385,0), (0,499), (100,200)). Глиф, центр которого дальше `0.25 * pitch` от узла решётки, считается `offLattice`, в клетки не попадает.
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(pdf): read chart sheet into absolute cells`

### Задача 5: Ключ

**Файлы:**
- Создать: `src/core/pdf/key.ts`
- Тест: `tests/core/key.test.ts`

**Интерфейсы:**
- Потребляет: `PageGlyph`, `KeyEntry`, `symbolId`.
- Производит:
```ts
export function readKeyPage(glyphs: PageGlyph[]): KeyEntry[];      // [] если это не страница ключа
export function readDeclaredSize(glyphs: PageGlyph[]): { width: number; height: number } | null; // из "386x500 Stitches"
```

- [ ] **Шаг 1: Тесты**
```ts
const wd = (await Promise.all([149,150,151].map(p => glyphsOf('what-dwells.pdf', p)))).flatMap(readKeyPage);
expect(wd).toHaveLength(99);
expect(wd.find(e => e.symbol === 'courier:K')).toMatchObject({ code: '414', name: 'Steel Grey dark', stitches: 5144 });
expect(wd.find(e => e.symbol === 'ursa:K')).toMatchObject({ code: '644', stitches: 56 });
expect(wd.find(e => e.code === '3033')!.symbol.startsWith('ursa:')).toBe(true); // глиф без нормального unicode (U+F024 или cid)
expect(wd.find(e => e.code === 'ECRU')).toBeDefined();
expect(wd.find(e => e.code === 'BLANC')).toBeDefined();
const dr = (await Promise.all([27,28,29,30].map(p => glyphsOf('stained-glass-dragon.pdf', p)))).flatMap(readKeyPage);
expect(dr).toHaveLength(124);
expect(dr.find(e => e.code === '503')).toMatchObject({ name: 'Blue Green medium' });
// легенда с образцами (стр. 153) - не ключ
expect(readKeyPage(await glyphsOf('what-dwells.pdf', 153))).toEqual([]);
expect(readDeclaredSize(await glyphsOf('what-dwells.pdf', 149))).toEqual({ width: 386, height: 500 });
```
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать**. Строка ключа: символьный глиф (`family !== null`) и на той же линии (±2 pt по y) правее него текст Arial, начинающийся с `DMC`, затем код (`\d+|ECRU|BLANC|White`), затем название; необязательные хвостовые колонки What Dwells (нити, длина «… cm», бусины, крестики) разбираются, если есть. `DMC01` слитно (легенда стр. 153-154) ключом не считается.
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(pdf): parse chart key`

### Задача 6: Разбор всего PDF

**Файлы:**
- Создать: `src/core/pdf/parseChart.ts`, `src/core/pdf/parse.worker.ts`
- Тест: `tests/core/parseChart.test.ts`

**Интерфейсы:**
- Потребляет: `extractGlyphs`, `hasImages`, `readSheet`, `readKeyPage`, `readDeclaredSize`.
- Производит:
```ts
export async function parseChartPdf(data: ArrayBuffer, onProgress?: (done: number, total: number) => void): Promise<ParseResult>;
// worker: postMessage({ type: 'parse', data }) -> сообщения { type: 'progress', done, total } и { type: 'result', result: ParseResult }
```

- [ ] **Шаг 1: Тесты**
```ts
const r = await parseChartPdf(bytes('what-dwells.pdf'));
assert(r.kind === 'chart');
expect([r.chart.width, r.chart.height]).toEqual([386, 500]);
expect(countFilled(r.chart)).toBe(193000);
expect(symbolAt(r.chart, 385, 0)).toBe("ursa:'");
expect(symbolAt(r.chart, 0, 499)).toBe('courier:G');
expect(symbolAt(r.chart, 100, 200)).toBe('courier:E');
expect(r.report).toMatchObject({ copiesFound: 3, offLatticeGlyphs: 0 });
expect(r.chart.key).toHaveLength(99);
// число клеток каждого символа == stitches в ключе
for (const e of r.chart.key) expect(countSymbol(r.chart, e.symbol)).toBe(e.stitches);
expect(r.chart.title).toBe('What Dwells in the Dark');

const d = await parseChartPdf(bytes('stained-glass-dragon.pdf'));
assert(d.kind === 'chart');
expect([d.chart.width, d.chart.height]).toEqual([320, 400]);
expect(countFilled(d.chart)).toBe(128000);
expect(new Set(d.chart.key.map(e => e.symbol)).size).toBe(124);
expect(symbolAt(d.chart, 0, 0)).toBe('ursa:ƒ');

expect((await parseChartPdf(bytes('beach-huts-scan.pdf'))).kind).toBe('image-only');
const bad = await parseChartPdf(makeTextPdf('Hello'));
expect(bad.kind).toBe('error');
const junk = await parseChartPdf(new TextEncoder().encode('not a pdf').buffer);
expect(junk.kind).toBe('error');
```
(`bytes`, `countFilled`, `countSymbol`, `symbolAt`, `makeTextPdf` - хелперы в `tests/helpers`; `makeTextPdf(text)` собирает строкой минимальный валидный одностраничный PDF с текстом Helvetica.)
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать `parseChartPdf`**. Пройти все страницы; страницы с листом - в сетку, страницы с ключом - в ключ. Если клетка встречается повторно с тем же символом, это копия (считать `copiesFound` как максимальную кратность); с другим символом - `error` «Копии схемы в PDF не совпадают». Размер схемы - по крайним занятым клеткам; если есть `declaredSize` и он расходится, `error`. Документ без символьных глифов и с картинками - `image-only`; без символов и без картинок - `error` «В файле не найдена схема». Любое исключение pdf.js (пароль, битый файл) - `error` с текстом для человека. Заголовок - самая крупная строка Arial вверху листа. `onProgress` вызывать на каждой странице. Worker - тонкая обёртка над функцией.
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(pdf): parse whole chart pdf with copies, key and scan detection`

### Задача 7: Цвета DMC и спорные места ключа

**Файлы:**
- Создать: `src/core/dmc.ts`, `src/core/reconcile.ts`
- Тест: `tests/core/dmc.test.ts`, `tests/core/reconcile.test.ts`

**Интерфейсы:**
- Производит:
```ts
export function dmcColor(code: string): string | null;     // '#RRGGBB'
export function dmcName(code: string): string | null;      // полное название, для обрезанных названий из ключа
export type KeyIssue =
  | { kind: 'symbol-not-in-key'; symbol: SymbolId; cells: number }
  | { kind: 'key-not-on-chart'; entry: KeyEntry }
  | { kind: 'count-mismatch'; entry: KeyEntry; onChart: number }
  | { kind: 'duplicate-symbol'; symbol: SymbolId; entries: KeyEntry[] }
  | { kind: 'unknown-color'; entry: KeyEntry };
export function reconcile(chart: Chart): KeyIssue[];
```

- [ ] **Шаг 1: Тесты**
```ts
expect(dmcColor('310')).toBe('#000000');
expect(dmcColor('BLANC')).toBe('#FFFFFF');
expect(dmcColor('ECRU')).not.toBeNull();
expect(dmcColor('99999')).toBeNull();
// все коды обоих примеров известны
for (const e of [...wdKey, ...dragonKey]) expect(dmcColor(e.code)).not.toBeNull();
expect(reconcile(wdChart)).toEqual([]);
// искусственные случаи на маленькой схеме 2×2
expect(reconcile(tinyWithMissingKey)).toContainEqual({ kind: 'symbol-not-in-key', symbol: 'ursa:Z', cells: 1 });
expect(reconcile(tinyWithDuplicate).map(i => i.kind)).toContain('duplicate-symbol');
expect(reconcile(tinyWithWrongCount).map(i => i.kind)).toContain('count-mismatch');
```
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать**. Таблицу DMC взять из открытого источника (полный список DMC с RGB), лицензию источника указать комментарием в начале файла. `count-mismatch` только если в ключе есть `stitches`.
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(core): dmc colors and key reconciliation`

### Задача 8: Прогресс, отмена, хранилище

**Файлы:**
- Создать: `src/core/progress.ts`, `src/core/storage.ts`, `src/core/saveScheduler.ts`
- Тест: `tests/core/progress.test.ts`, `tests/core/storage.test.ts`

**Интерфейсы:**
- Производит:
```ts
export class Progress {
  constructor(size: number, stitched?: Uint8Array, markedAt?: Uint32Array);
  readonly stitched: Uint8Array; readonly markedAt: Uint32Array;
  isStitched(i: number): boolean;
  apply(cells: number[], value: boolean, now: number): void;   // одно действие отмены, пустой список не создаёт действие
  replaceAll(stitched: Uint8Array, markedAt: Uint32Array): void; // для импорта, сбрасывает стек отмены
  undo(): number[] | null;                                     // вернуть затронутые клетки
  canUndo(): boolean;
  countStitched(): number;
  countBySymbol(cells: Uint16Array): Map<number, { done: number; total: number }>;
}
// storage.ts (idb, база 'krestik', версия 1, хранилища 'charts', 'pdfs', 'progress')
export interface StoredChart { id: string; pdfHash: string; chart: Chart; createdAt: number }
export async function saveChart(c: StoredChart, pdf: Blob): Promise<void>;
export async function findChartByHash(hash: string): Promise<StoredChart | undefined>;
export async function listCharts(): Promise<StoredChart[]>;
export async function deleteChart(id: string): Promise<void>;          // удаляет и pdf, и progress
export async function loadProgress(id: string, size: number): Promise<Progress>;
export async function saveProgress(id: string, p: Progress): Promise<void>;
export async function sha256(data: ArrayBuffer): Promise<string>;
// saveScheduler.ts
export function createSaveScheduler(save: () => Promise<void>, delayMs = 400): { touch(): void; flush(): Promise<void> };
```

- [ ] **Шаг 1: Тесты** (`fake-indexeddb/auto`, фейковые таймеры Vitest)
```ts
const p = new Progress(10);
p.apply([1, 2, 3], true, 1000);
expect(p.countStitched()).toBe(3);
expect(p.markedAt[2]).toBe(1000);
p.apply([2, 3], false, 2000);
expect(p.undo()).toEqual([2, 3]);
expect(p.isStitched(2)).toBe(true);
expect(p.markedAt[2]).toBe(1000);                 // отмена возвращает и время
for (let i = 0; i < 120; i++) p.apply([i % 10], i % 2 === 0, i);
let n = 0; while (p.undo()) n++;
expect(n).toBe(100);
// хранилище
await saveChart(stored, pdfBlob);
expect(await findChartByHash(stored.pdfHash)).toMatchObject({ id: stored.id });
await saveProgress(stored.id, p);
expect((await loadProgress(stored.id, 10)).countStitched()).toBe(p.countStitched());
await deleteChart(stored.id);
expect(await listCharts()).toEqual([]);
// планировщик: flush сохраняет сразу, без ожидания таймера
const save = vi.fn().mockResolvedValue(undefined);
const s = createSaveScheduler(save);
s.touch(); await s.flush();
expect(save).toHaveBeenCalledTimes(1);
s.touch(); vi.advanceTimersByTime(400); await Promise.resolve();
expect(save).toHaveBeenCalledTimes(2);
```
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать**. Стек отмены ограничен 100 действиями. В действии хранить индексы клеток и прежние значения `stitched` / `markedAt`.
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(core): progress with undo, indexeddb storage, save scheduler`

### Задача 9: Свой файл прогресса

**Файлы:**
- Создать: `src/core/progressFile.ts`
- Тест: `tests/core/progressFile.test.ts`

**Интерфейсы:**
- Производит:
```ts
export function exportProgress(chart: Chart, p: Progress): Blob;   // JSON, application/json
export async function importProgress(file: Blob, chart: Chart): Promise<{ stitched: Uint8Array; markedAt: Uint32Array } | { error: string }>;
```
Формат: `{ "app": "krestik-progress", "version": 1, "chart": { "title", "width", "height" }, "stitched": "<base64 битовой маски>", "markedAt": "<base64 Uint32Array LE>" }`. Имя файла: `<title> <YYYY-MM-DD>.krestik.json`.

- [ ] **Шаг 1: Тесты**: экспорт и импорт обратно дают те же массивы; импорт к схеме другого размера возвращает `{ error: 'Файл прогресса от другой схемы (320×400), а эта 386×500' }`; импорт мусора - `{ error }` без исключения.
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать.**
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(core): export and import own progress file`

### Задача 10: Перенос прогресса из Pattern Keeper

**Файлы:**
- Создать: `src/core/pkImport.ts`
- Тест: `tests/core/pkImport.test.ts`

**Интерфейсы:**
- Потребляет: `Chart`, `Progress.replaceAll`.
- Производит:
```ts
export interface PkProgress { cells: { stitched: boolean; at: number }[]; stitchedCount: number }
export function readPkProgress(data: Uint8Array): PkProgress | { error: string };
export function alignPk(pk: PkProgress, chart: Chart): { width: number; height: number; dx: number; dy: number } | { error: string };
export function pkToProgress(pk: PkProgress, chart: Chart, a: { width: number; dx: number; dy: number }): { stitched: Uint8Array; markedAt: Uint32Array };
```

- [ ] **Шаг 1: Тесты**
```ts
const pk = readPkProgress(bytes('what-dwells.pk_progress')) as PkProgress;
expect(pk.cells).toHaveLength(201450);
expect(pk.stitchedCount).toBe(8980);
expect(alignPk(pk, wdChart)).toEqual({ width: 395, height: 510, dx: 5, dy: 5 });
const out = pkToProgress(pk, wdChart, { width: 395, dx: 5, dy: 5 });
expect(out.stitched.reduce((a, b) => a + b, 0)).toBe(8980);
expect('error' in alignPk(pk, dragonChart)).toBe(true);
expect('error' in readPkProgress(new Uint8Array([1, 2, 3]))).toBe(true);
// перенос заменяет текущий прогресс целиком
const p = new Progress(386 * 500); p.apply([0], true, 1);
p.replaceAll(out.stitched, out.markedAt);
expect(p.countStitched()).toBe(8980);
expect(p.canUndo()).toBe(false);
```
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать**. Формат: MessagePack, корень `["PatternKeeperAndroid", "chart_progress", 1, body]`, `body[3]` - массив `[timestamp, bool]`; timestamp - расширение -1 (декодировать в секунды, отрицательные и прочие служебные значения хранить как 0). Остальные элементы `body` игнорировать. Выравнивание - как в спецификации: перебрать `W ≥ chart.width`, `len % W === 0`, `H = len / W ≥ chart.height`; для каждого - все `(dx, dy)`, при которых все отмеченные клетки внутри схемы; выбрать минимум числа разных символов под отмеченными клетками; если второй вариант меньше чем в 1.3 раза хуже лучшего, вернуть `error` «Файл Pattern Keeper не подходит к этой схеме». Если отмеченных клеток 0, выравнивать по `W - chart.width` пополам.
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(core): import pattern keeper progress`

### Задача 11: Вид полотна и жесты (чистая логика)

**Файлы:**
- Создать: `src/ui/chart/viewport.ts`, `src/ui/chart/gestures.ts`
- Тест: `tests/ui/viewport.test.ts`, `tests/ui/gestures.test.ts`

**Интерфейсы:**
- Производит:
```ts
export interface Viewport { scale: number; x: number; y: number }   // scale = пикселей CSS на клетку; x,y = сдвиг полотна в CSS px
export function cellAt(v: Viewport, px: number, py: number, w: number, h: number): { col: number; row: number } | null; // w,h - размер схемы в клетках
export function visibleRange(v: Viewport, viewW: number, viewH: number, w: number, h: number): { c0: number; r0: number; c1: number; r1: number };
export function zoomAt(v: Viewport, factor: number, px: number, py: number): Viewport;  // точка под пальцами остаётся на месте
export function clampScale(s: number): number;   // 1..48
export type Mode = 'view' | 'mark';
export type GestureEvent =
  | { type: 'tap'; px: number; py: number }
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'pinch'; factor: number; px: number; py: number }
  | { type: 'stroke-start' | 'stroke-move'; px: number; py: number }
  | { type: 'stroke-end' };
export function createGestureRecognizer(getMode: () => Mode): {
  down(id: number, x: number, y: number, t: number): GestureEvent[];
  move(id: number, x: number, y: number, t: number): GestureEvent[];
  up(id: number, x: number, y: number, t: number): GestureEvent[];
};
```

- [ ] **Шаг 1: Тесты**
```ts
expect(cellAt({ scale: 10, x: 0, y: 0 }, 15, 25, 386, 500)).toEqual({ col: 1, row: 2 });
expect(cellAt({ scale: 10, x: 0, y: 0 }, -1, 5, 386, 500)).toBeNull();
const z = zoomAt({ scale: 10, x: 0, y: 0 }, 2, 100, 100);
expect(cellAt(z, 100, 100, 386, 500)).toEqual({ col: 10, row: 10 });
// жесты: tap = смещение < 8 px и < 300 мс
const g = createGestureRecognizer(() => 'view');
g.down(1, 50, 50, 0); expect(g.up(1, 52, 51, 100)).toEqual([{ type: 'tap', px: 52, py: 51 }]);
// в режиме view один палец двигает
g.down(1, 0, 0, 0); expect(g.move(1, 30, 0, 50)).toContainEqual({ type: 'pan', dx: 30, dy: 0 });
// в режиме mark один палец рисует штрих, два пальца двигают / масштабируют без штриха
const m = createGestureRecognizer(() => 'mark');
m.down(1, 0, 0, 0);
expect(m.move(1, 30, 0, 50)[0].type).toMatch(/stroke-(start|move)/);
expect(m.up(1, 30, 0, 80)).toContainEqual({ type: 'stroke-end' });
m.down(1, 0, 0, 0); m.down(2, 100, 0, 5);
expect(m.move(2, 120, 0, 40).map(e => e.type)).not.toContain('stroke-move');
// тап в режиме mark - это tap, а не штрих
const m2 = createGestureRecognizer(() => 'mark');
m2.down(1, 10, 10, 0); expect(m2.up(1, 11, 10, 80)).toEqual([{ type: 'tap', px: 11, py: 10 }]);
```
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать.** Второй палец, опущенный во время штриха, завершает штрих (`stroke-end`) и переводит в pan/pinch.
- [ ] **Шаг 4: Запустить**, PASS.
- [ ] **Шаг 5: Коммит** `feat(ui): viewport math and gesture recognizer`

### Задача 12: Отрисовка полотна

**Файлы:**
- Создать: `src/ui/chart/renderer.ts`, `src/ui/chart/ChartCanvas.tsx`, `src/ui/chart/Rulers.tsx`
- Тест: `tests/ui/renderer.test.ts` (только чистые части)

**Интерфейсы:**
- Потребляет: `Viewport`, `visibleRange`, `Chart`, `Progress`, `dmcColor`.
- Производит:
```ts
export interface RenderState { chart: Chart; colors: string[]; progress: Progress; viewport: Viewport; selected: { col: number; row: number } | null; highlight: number | null } // highlight = индекс символа
export function drawChart(ctx: CanvasRenderingContext2D, s: RenderState, viewW: number, viewH: number, dpr: number): void;
export function levelOfDetail(scale: number): 'overview' | 'cells' | 'symbols'; // < 4 | 4..10 | ≥ 10 px на клетку
export function buildOverview(chart: Chart, colors: string[], p: Progress): ImageData; // 1 px на клетку
export function updateOverview(img: ImageData, chart: Chart, colors: string[], p: Progress, cells: number[]): void;
// ChartCanvas: props { state: RenderState; onViewport(v); onTap(col,row); onStroke(phase, col?, row?) }
```

- [ ] **Шаг 1: Тесты**: `levelOfDetail(3) === 'overview'`, `levelOfDetail(6) === 'cells'`, `levelOfDetail(12) === 'symbols'`; `buildOverview` на схеме 2×1, где клетка 0 вышита цветом `#ff0000`, даёт в пикселе 0 значения `[255,0,0,255]`, а невышитая - цвет фона полотна с прозрачностью 255.
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать.** Порядок слоёв: фон; при `overview` - `buildOverview`, растянутый с `imageSmoothingEnabled = false`; иначе только видимые клетки: вышитые - заливка цветом нитки и крестик контрастного цвета, невышитые при `symbols` - символ. Предпочтительно рисовать оригинальным шрифтом из PDF: при разборе сохранить данные встроенных шрифтов Courier и Ursasoftware и зарегистрировать их через `FontFace`, тогда символы выглядят как в PDF; запасной вариант - системный моноширинный шрифт по unicode, для символов `cid…` - номер в кружке; подсветка: при `highlight !== null` клетки других символов приглушены (полупрозрачный слой фона 70 %), клетки выбранного - фон цвета подсветки; сетка: тонкие линии при `scale ≥ 6`, линии каждые 10 клеток всегда; направляющие через `selected` - полупрозрачные полосы по всей ширине и высоте полотна плюс контур выбранной клетки. Линейки - отдельные элементы сверху и слева (sticky), номера каждые 10, номер выбранного столбца и ряда выделен. Перерисовка через `requestAnimationFrame`, не чаще одного кадра. Canvas размером с экран, умноженный на `devicePixelRatio`.
- [ ] **Шаг 4: Запустить** тесты, PASS. Вручную: `npm run dev`, открыть What Dwells, листать и масштабировать; в DevTools Performance при листании кадры не дольше 16 мс на ноутбуке с троттлингом CPU ×4.
- [ ] **Шаг 5: Коммит** `feat(ui): canvas chart renderer with lod, highlight and guides`

### Задача 13: Экран схемы

**Файлы:**
- Создать: `src/ui/screens/ChartScreen.tsx`, `src/ui/chart/BottomPanel.tsx`, `src/ui/chart/KeyTable.tsx`, `src/ui/useChartSession.ts`
- Тест: `tests/ui/chartSession.test.ts`

**Интерфейсы:**
- Потребляет: всё из задач 8-12.
- Производит:
```ts
export interface ChartSession {
  mode: Mode; selected: { col: number; row: number } | null; highlight: number | null;
  tap(col: number, row: number): void;        // view: выбрать клетку и её символ; mark: переключить клетку, только если её символ == highlight
  strokeStart(col: number, row: number): void; // направление по первой клетке: невышитая -> отмечать, вышитая -> снимать
  strokeMove(col: number, row: number): void;  // затрагивает только клетки символа highlight
  strokeEnd(): void;                           // одно действие отмены
  setMode(m: Mode): void;                      // 'mark' недоступен без highlight
  clearSelection(): void;
  undo(): void;
}
export function createChartSession(chart: Chart, progress: Progress, onChange: (cells: number[]) => void, now: () => number): ChartSession;
```

- [ ] **Шаг 1: Тесты** на схеме 3×1 с символами `[A, B, A]`:
```ts
s.tap(0, 0);                       // view
expect(s.highlight).toBe(idx('A')); expect(s.selected).toEqual({ col: 0, row: 0 });
s.setMode('mark');
s.strokeStart(0, 0); s.strokeMove(1, 0); s.strokeMove(2, 0); s.strokeEnd();
expect([...progress.stitched]).toEqual([1, 0, 1]);   // B не тронут
s.tap(1, 0); expect(progress.isStitched(1)).toBe(false);  // чужой символ в mark не отмечается
s.strokeStart(0, 0); s.strokeMove(2, 0); s.strokeEnd();   // начали с вышитой -> снимаем
expect([...progress.stitched]).toEqual([0, 0, 0]);
s.undo(); expect([...progress.stitched]).toEqual([1, 0, 1]);
s.clearSelection(); expect(s.mode).toBe('view');
```
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать** сессию и экран: сверху название и «вышито X из Y (Z %)», вкладки «Схема» и «Ключ»; на «Схеме» панель инструментов: «Смотреть / Отмечать», «Отменить» (неактивна без действий); снизу панель выбранного цвета: символ, образец, DMC, название, «вышито X из Y», кнопка «Сбросить»; тап мимо схемы тоже сбрасывает выделение. Вкладка «Ключ»: таблица (символ, образец, DMC, название, вышито / всего), фильтры «Все», «Есть на схеме», «Спорные»; тап по строке открывает «Схему» с этим цветом. Меню схемы (⋯): «Сохранить прогресс в файл», «Загрузить прогресс из файла», «Перенести прогресс из Pattern Keeper», «Править ключ», «Удалить схему». Каждое изменение прогресса - `saveScheduler.touch()`; `flush()` на `visibilitychange` hidden и `pagehide`. Экран подтверждения переноса из PK: «Найдено N вышитых клеток. Текущие отметки (M) будут заменены.» и кнопки «Перенести» / «Отмена». Удаление схемы - подтверждение на странице.
- [ ] **Шаг 4: Запустить** тесты, PASS. Вручную в `npm run dev` с эмуляцией телефона: полный цикл тап - подсветка - отмечать - провести пальцем - отменить - перезагрузить страницу - отметки на месте.
- [ ] **Шаг 5: Коммит** `feat(ui): chart screen with marking, undo, key tab and menu`

### Задача 14: Загрузка схемы и правка ключа

**Файлы:**
- Создать: `src/ui/screens/Upload.tsx`, `src/ui/screens/KeyEdit.tsx`, `src/ui/keyEdit.ts`
- Тест: `tests/ui/keyEdit.test.ts`

**Интерфейсы:**
- Производит:
```ts
export function applyKeyFix(chart: Chart, symbol: SymbolId, fix: { code: string; name?: string }): Chart; // назначить символу цвет; новая строка ключа, если её не было
export function renameEntry(chart: Chart, symbol: SymbolId, name: string): Chart;
```

- [ ] **Шаг 1: Тесты**: после `applyKeyFix(tiny, 'ursa:Z', { code: '310' })` у `reconcile` пропадает `symbol-not-in-key`, у записи `name` берётся из `dmcName('310')`, если не передан; `renameEntry` меняет только `name`.
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать** функции и экраны. Загрузка: выбор файла (`accept="application/pdf"`), SHA-256, если схема с таким хешем уже есть - открыть её; иначе разбор в worker с полосой прогресса «Лист N из M»; `image-only` - «Это схема-картинка (скан или фото). Такие схемы пока не поддерживаются.»; `error` - текст ошибки. После разбора - экран правки ключа: сводка (размер, число цветов, найдено копий, `offLatticeGlyphs` - если > 0, строка «Найдено N элементов, которые пока не поддерживаются (бэкстич, половинки клеток), они не показаны»), список проблем `reconcile` сверху с действиями (выбрать цвет из ключа или DMC по номеру, поправить название), ниже весь ключ. Кнопка «Готово» сохраняет схему и PDF и открывает схему. Если у записи из ключа название обрезано (совпадает с началом `dmcName`, но короче), показывать полное.
- [ ] **Шаг 4: Запустить** тесты, PASS. Вручную загрузить три фикстуры: What Dwells и Dragon открываются без проблем в списке, Beach Huts даёт сообщение про скан.
- [ ] **Шаг 5: Коммит** `feat(ui): upload flow and key editing`

### Задача 15: Список схем, роутинг, PWA, публикация

**Файлы:**
- Создать: `src/ui/router.ts`, `src/ui/screens/ChartList.tsx`, `src/ui/persist.ts`, `public/icons/*`, `.github/workflows/deploy.yml`
- Изменить: `vite.config.ts`, `src/ui/App.tsx`
- Тест: `tests/ui/router.test.ts`, `tests/ui/persist.test.ts`

**Интерфейсы:**
- Производит:
```ts
export type Route = { name: 'list' } | { name: 'upload' } | { name: 'chart'; id: string; tab: 'scheme' | 'key' } | { name: 'key-edit'; id: string };
export function parseRoute(hash: string): Route;   // '#/' | '#/upload' | '#/chart/<id>' | '#/chart/<id>/key' | '#/chart/<id>/edit-key'
export function routeToHash(r: Route): string;
export async function requestPersistence(storage = navigator.storage): Promise<'granted' | 'denied' | 'unsupported'>;
```

- [ ] **Шаг 1: Тесты**: `parseRoute('#/chart/abc/key')` → `{ name: 'chart', id: 'abc', tab: 'key' }`; неизвестный хеш → `list`; `routeToHash(parseRoute(h)) === h` для всех форм; `requestPersistence({ persist: async () => false, persisted: async () => false })` → `'denied'`; без `storage` → `'unsupported'`.
- [ ] **Шаг 2: Запустить**, FAIL.
- [ ] **Шаг 3: Реализовать.** Список схем: название, размер, процент вышитого, кнопка «Загрузить PDF»; при `denied` - плашка «Телефон может удалить данные приложения при нехватке места. Сохраняйте прогресс в файл время от времени.». PWA: `vite-plugin-pwa` с `registerType: 'autoUpdate'`, кеширование всех ассетов сборки (включая worker pdf.js), манифест: `name: 'Крестик'`, `short_name: 'Крестик'`, `display: 'standalone'`, `lang: 'ru'`, иконки 192 и 512 и `apple-touch-icon` 180. Публикация: GitHub Actions на push в `main` собирает и выкладывает в GitHub Pages; `base` в Vite из переменной окружения с именем репозитория.
- [ ] **Шаг 4: Запустить** все тесты (`npm test`) - PASS; `npm run build` - без ошибок; `npx vite preview`, в DevTools → Application: манифест валиден, service worker активен, после отключения сети приложение открывается.
- [ ] **Шаг 5: Коммит** `feat: chart list, routing, pwa and pages deploy`

### Задача 16: Проверка на телефонах

**Файлы:** нет новых (только исправления по результатам).

- [ ] **Шаг 1:** Автор включает GitHub Pages в настройках репозитория (Source: GitHub Actions), исполнитель проверяет, что workflow прошёл и сайт открывается.
- [ ] **Шаг 2:** На Android (Chrome) и iPhone (Safari): «Установить» / «На экран Домой», открыть с иконки - без адресной строки.
- [ ] **Шаг 3:** Загрузить What Dwells, перенести `.pk_progress`: на схеме 8 980 вышитых, картинка совпадает со скриншотом Pattern Keeper (тёмная область вверху слева).
- [ ] **Шаг 4:** Цикл: тап по клетке - подсветка и направляющие; «Отмечать» - провести пальцем; «Отменить»; закрыть приложение смахиванием сразу после штриха, открыть снова - отметки на месте.
- [ ] **Шаг 5:** Режим полёта: приложение открывается и работает.
- [ ] **Шаг 6:** Экспорт прогресса в файл и импорт обратно на другом телефоне (знакомой).
- [ ] **Шаг 7: Коммит** исправлений `fix: device testing issues`
