import type { MacroDataset, MacroRecord } from '../types/macro';
import { buildMacroDataset } from './fileImporter';

export const EUROSTAT_ENDPOINTS = {
  hpi: {
    code: 'prc_hpi_a',
    name: 'Ceny mieszkań (HPI)',
    unit: '%',
    definition:
      'Indeks cen lokali mieszkalnych (House Price Index, rynek pierwotny i wtórny łącznie, średnioroczna zmiana w %, Eurostat prc_hpi_a).',
    url: 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hpi_a?geo=PL&purchase=TOTAL&unit=RCH_A_AVG&sinceTimePeriod=2015',
  },
  hicp: {
    code: 'prc_hicp_aind',
    name: 'Inflacja (HICP)',
    unit: '%',
    definition:
      'Zharmonizowany wskaźnik cen konsumpcyjnych (HICP, koszyk ogółem CP00, średnioroczna zmiana w %, Eurostat prc_hicp_aind).',
    url: 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_aind?geo=PL&coicop=CP00&unit=RCH_A_AVG&sinceTimePeriod=2015',
  },
} as const;

interface JsonStatResponse {
  label?: string;
  updated?: string;
  value: Record<string, number | null>;
  dimension: {
    time: {
      category: {
        index: Record<string, number>;
      };
    };
  };
}

function parseJsonStatSeries(
  payload: JsonStatResponse,
  indicatorName: string,
  unit: string
): MacroRecord[] {
  const timeIndex = payload?.dimension?.time?.category?.index;
  const values = payload?.value;
  if (!timeIndex || !values) {
    throw new Error(`Nieprawidłowa struktura odpowiedzi JSON-stat z Eurostat API dla serii ${indicatorName}.`);
  }

  return Object.entries(timeIndex).map(([dateStr, idx]) => {
    const rawVal = values[String(idx)];
    const numericVal = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
    const yearMatch = dateStr.match(/\d{4}/);
    return {
      data: dateStr,
      yearNum: yearMatch ? Number(yearMatch[0]) : Number(dateStr) || 0,
      wskaznik: indicatorName,
      wartosc: numericVal,
      jednostka: unit,
    };
  });
}

/**
 * Fetches live official Poland HPI & HICP annual series directly in the browser from Eurostat API.
 * No private API key required; Eurostat serves Access-Control-Allow-Origin: *.
 */
export async function fetchEurostatDataset(signal?: AbortSignal): Promise<MacroDataset> {
  const [hpiRes, hicpRes] = await Promise.all([
    fetch(EUROSTAT_ENDPOINTS.hpi.url, { signal, headers: { Accept: 'application/json' } }),
    fetch(EUROSTAT_ENDPOINTS.hicp.url, { signal, headers: { Accept: 'application/json' } }),
  ]);

  if (!hpiRes.ok) {
    throw new Error(`Błąd Eurostat API (prc_hpi_a): HTTP ${hpiRes.status} ${hpiRes.statusText}`);
  }
  if (!hicpRes.ok) {
    throw new Error(`Błąd Eurostat API (prc_hicp_aind): HTTP ${hicpRes.status} ${hicpRes.statusText}`);
  }

  const [hpiJson, hicpJson] = (await Promise.all([
    hpiRes.json(),
    hicpRes.json(),
  ])) as [JsonStatResponse, JsonStatResponse];

  const hpiRecords = parseJsonStatSeries(
    hpiJson,
    EUROSTAT_ENDPOINTS.hpi.name,
    EUROSTAT_ENDPOINTS.hpi.unit
  );
  const hicpRecords = parseJsonStatSeries(
    hicpJson,
    EUROSTAT_ENDPOINTS.hicp.name,
    EUROSTAT_ENDPOINTS.hicp.unit
  );

  // Intersect to common periods so both indicators share the exact same timeline (2015–2025)
  const hpiDates = new Set(hpiRecords.map((r) => r.data));
  const commonRecords = [
    ...hpiRecords,
    ...hicpRecords.filter((r) => hpiDates.has(r.data)),
  ];

  const updatedAt = hpiJson.updated || hicpJson.updated;

  return buildMacroDataset(commonRecords, {
    sourceMode: 'api',
    sourceName: 'Eurostat Dissemination API v1.0 (na żywo)',
    sourceUrl: EUROSTAT_ENDPOINTS.hpi.url,
    updatedAt,
    country: 'Polska (PL)',
    frequency: 'Roczna (średnioroczna zmiana %)',
    definitions: {
      [EUROSTAT_ENDPOINTS.hpi.name]: {
        code: EUROSTAT_ENDPOINTS.hpi.code,
        definition: EUROSTAT_ENDPOINTS.hpi.definition,
      },
      [EUROSTAT_ENDPOINTS.hicp.name]: {
        code: EUROSTAT_ENDPOINTS.hicp.code,
        definition: EUROSTAT_ENDPOINTS.hicp.definition,
      },
    },
  });
}
