import * as XLSX from 'xlsx';
import type { IndicatorSeries, MacroDataset, MacroRecord } from '../types/macro';

const REQUIRED_COLUMNS = ['data', 'wskaznik', 'wartosc', 'jednostka'] as const;

export const SERIES_PALETTE = [
  { color: '#E11D48', accentGlow: '#FB7185' },
  { color: '#0EA5E9', accentGlow: '#38BDF8' },
];

export class ImportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportValidationError';
  }
}

function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l');
}

function parseNumericValue(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw).trim();
  if (str === '' || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'na' || str.toLowerCase() === 'n/a') {
    return null;
  }
  // Support Polish decimal comma and spaces as thousand separators
  const normalized = str.replace(/\s+/g, '').replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function extractYearNum(dateStr: string): number {
  const match = dateStr.match(/\d{4}/);
  if (match) return Number(match[0]);
  const num = Number(dateStr);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Splits a single CSV line respecting quoted fields and delimiter (comma or semicolon).
 */
function splitCsvLine(line: string, delimiter: ',' | ';'): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectCsvDelimiter(headerLine: string): ',' | ';' {
  const semicolons = (headerLine.match(/;/g) || []).length;
  const commas = (headerLine.match(/,/g) || []).length;
  return semicolons > commas ? ';' : ',';
}

function parseCsvTextToRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    throw new ImportValidationError('Plik CSV jest pusty.');
  }
  const delimiter = detectCsvDelimiter(lines[0]);
  return lines.map((line) => splitCsvLine(line, delimiter));
}

function parseRowsToRecords(rows: unknown[][]): MacroRecord[] {
  if (rows.length < 2) {
    throw new ImportValidationError(
      'Plik musi zawierać wiersz nagłówków oraz co najmniej jeden wiersz danych.'
    );
  }

  const rawHeaders = rows[0].map((cell) => normalizeHeader(String(cell ?? '')));
  const headerIndex: Record<string, number> = {};
  rawHeaders.forEach((h, idx) => {
    if (h) headerIndex[h] = idx;
  });

  const missing = REQUIRED_COLUMNS.filter((col) => headerIndex[col] === undefined);
  if (missing.length > 0) {
    throw new ImportValidationError(
      `Brakuje wymaganej kolumny: ${missing.join(', ')}. Oczekiwane nagłówki to: data, wskaznik, wartosc, jednostka.`
    );
  }

  const records: MacroRecord[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((cell) => String(cell ?? '').trim() === '')) continue;

    const dateRaw = String(row[headerIndex.data] ?? '').trim();
    const indicatorRaw = String(row[headerIndex.wskaznik] ?? '').trim();
    const unitRaw = String(row[headerIndex.jednostka] ?? '').trim() || '%';
    const valueParsed = parseNumericValue(row[headerIndex.wartosc]);

    if (!dateRaw || !indicatorRaw) continue;

    records.push({
      data: dateRaw,
      yearNum: extractYearNum(dateRaw),
      wskaznik: indicatorRaw,
      wartosc: valueParsed,
      jednostka: unitRaw,
    });
  }

  if (records.length === 0) {
    throw new ImportValidationError('Nie znaleziono żadnych poprawnych wierszy z datą i nazwą wskaźnika.');
  }

  return records;
}

/**
 * Builds a normalized MacroDataset (chronologically ordered, missing values kept as null).
 * Shared by both local file importer and public Eurostat API client.
 */
export function buildMacroDataset(
  records: MacroRecord[],
  meta: {
    sourceMode: 'api' | 'file';
    sourceName: string;
    sourceUrl?: string;
    updatedAt?: string;
    country?: string;
    frequency?: string;
    definitions?: Record<string, { code?: string; definition?: string }>;
  }
): MacroDataset {
  const sortedRecords = [...records].sort((a, b) => {
    if (a.yearNum !== b.yearNum) return a.yearNum - b.yearNum;
    return a.data.localeCompare(b.data, 'pl');
  });

  // Unique dates in ascending order
  const dateOrderMap = new Map<string, number>();
  for (const rec of sortedRecords) {
    if (!dateOrderMap.has(rec.data)) {
      dateOrderMap.set(rec.data, rec.yearNum);
    }
  }
  const dates = Array.from(dateOrderMap.keys()).sort((a, b) => {
    const ya = dateOrderMap.get(a) ?? 0;
    const yb = dateOrderMap.get(b) ?? 0;
    return ya !== yb ? ya - yb : a.localeCompare(b, 'pl');
  });

  // Preserve indicator discovery order (take first two indicators for the 2-car race & 2 charts)
  const indicatorNames: string[] = [];
  for (const rec of sortedRecords) {
    if (!indicatorNames.includes(rec.wskaznik)) {
      indicatorNames.push(rec.wskaznik);
    }
  }

  const selectedNames = indicatorNames.slice(0, 2);
  const series: IndicatorSeries[] = selectedNames.map((name, idx) => {
    const byDate = new Map<string, MacroRecord>();
    let unit = '%';
    for (const rec of sortedRecords) {
      if (rec.wskaznik === name) {
        byDate.set(rec.data, rec);
        if (rec.jednostka) unit = rec.jednostka;
      }
    }

    const palette = SERIES_PALETTE[idx % SERIES_PALETTE.length];
    const def = meta.definitions?.[name];

    return {
      name,
      unit,
      color: palette.color,
      accentGlow: palette.accentGlow,
      datasetCode: def?.code,
      definition: def?.definition,
      points: dates.map((d) => {
        const rec = byDate.get(d);
        return {
          date: d,
          yearNum: dateOrderMap.get(d) ?? extractYearNum(d),
          value: rec ? rec.wartosc : null,
        };
      }),
    };
  });

  return {
    sourceMode: meta.sourceMode,
    sourceName: meta.sourceName,
    sourceUrl: meta.sourceUrl,
    updatedAt: meta.updatedAt,
    country: meta.country ?? 'Polska (PL)',
    frequency: meta.frequency ?? 'Roczna',
    records: sortedRecords,
    dates,
    series,
  };
}

/**
 * Pure local browser importer for CSV, XLS, and XLSX files.
 * Completely decoupled from chart rendering and 3D scene logic.
 */
export async function importLocalDataFile(file: File): Promise<MacroDataset> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  let rows: unknown[][];

  if (ext === 'csv' || ext === 'txt') {
    const text = await file.text();
    rows = parseCsvTextToRows(text);
  } else if (ext === 'xls' || ext === 'xlsx') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new ImportValidationError('Arkusz Excel nie zawiera żadnej zakładki.');
    }
    const sheet = workbook.Sheets[firstSheetName];
    rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      raw: true,
      defval: '',
    }) as unknown[][];
  } else {
    throw new ImportValidationError(
      `Nieobsługiwany format pliku (.${ext}). Wybierz plik CSV, XLS lub XLSX.`
    );
  }

  const records = parseRowsToRecords(rows);
  return buildMacroDataset(records, {
    sourceMode: 'file',
    sourceName: `Plik lokalny: ${file.name}`,
    country: 'Dane z pliku lokalnego',
    frequency: 'Zgodnie z plikiem',
  });
}

/**
 * Helper to parse raw CSV text (e.g. bundled proba.csv or official CSV preview).
 */
export function importCsvString(csvText: string, label: string): MacroDataset {
  const rows = parseCsvTextToRows(csvText);
  const records = parseRowsToRecords(rows);
  return buildMacroDataset(records, {
    sourceMode: 'file',
    sourceName: label,
    country: label.includes('proba') ? 'Próbka testowa (fikcyjna)' : 'Polska (PL)',
    frequency: 'Roczna',
  });
}
