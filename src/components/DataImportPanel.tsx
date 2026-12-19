import { useRef, useState } from 'react';
import { AlertTriangle, Database, Download, FileSpreadsheet, RefreshCw, Upload } from 'lucide-react';
import type { DataSourceMode } from '../types/macro';

interface DataImportPanelProps {
  sourceMode: DataSourceMode;
  sourceName: string;
  isLoadingApi: boolean;
  importError: string | null;
  onSelectFile: (file: File) => void;
  onLoadProbaFixture: () => void;
  onSwitchToApi: () => void;
}

export function DataImportPanel({
  sourceMode,
  sourceName,
  isLoadingApi,
  importError,
  onSelectFile,
  onLoadProbaFixture,
  onSwitchToApi,
}: DataImportPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onSelectFile(file);
  };

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/70 p-5 backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="font-mono-tech text-[10.5px] font-semibold uppercase tracking-widest text-zinc-400">
            ŹRÓDŁO DANYCH · IMPORT &amp; API
          </span>
          <h3 className="font-display mt-0.5 text-lg font-bold text-zinc-50">
            Przełącz Eurostat API lub wczytaj własny plik CSV / XLS / XLSX
          </h3>
          <p className="mt-1 text-xs text-zinc-400">
            Aktywne źródło:{' '}
            <strong className="font-mono-tech text-zinc-200">{sourceName}</strong>
          </p>
        </div>

        {/* Source Switcher Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSwitchToApi}
            disabled={isLoadingApi}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              sourceMode === 'api'
                ? 'border-white/20 bg-white/10 text-zinc-50'
                : 'border-white/[0.08] bg-zinc-950/60 text-zinc-400 hover:border-white/15 hover:text-zinc-100'
            }`}
          >
            {isLoadingApi ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Database className="h-3.5 w-3.5" />
            )}
            Eurostat API (na żywo)
          </button>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-white cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Wybierz plik
          </button>

          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      </div>

      {/* Drag & Drop + Quick Test Bar */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 text-xs transition ${
          isDragging
            ? 'border-zinc-200 bg-white/10 text-zinc-50'
            : 'border-white/10 bg-zinc-950/55 text-zinc-300'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-zinc-400" />
          <span>
            Przeciągnij tutaj plik <strong className="text-zinc-100">.csv</strong> (przecinek lub średnik),{' '}
            <strong className="text-zinc-100">.xls</strong> lub <strong className="text-zinc-100">.xlsx</strong> (pierwszy arkusz). Wymagane kolumny:{' '}
            <code className="font-mono-tech rounded bg-white/[0.08] px-1.5 py-0.5 text-[11px] text-zinc-100">
              data, wskaznik, wartosc, jednostka
            </code>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLoadProbaFixture}
            className="font-mono-tech rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-zinc-100 transition hover:bg-white/[0.12] cursor-pointer"
          >
            Testuj próbkę proba.csv
          </button>
          <a
            href="./data/proba.csv"
            download="proba.csv"
            className="font-mono-tech inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950/60 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100"
          >
            <Download className="h-3 w-3" />
            proba.csv
          </a>
          <a
            href="./data/polska_mieszkania_vs_inflacja_2015_2025.csv"
            download="polska_mieszkania_vs_inflacja_2015_2025.csv"
            className="font-mono-tech inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950/60 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100"
          >
            <Download className="h-3 w-3" />
            dane_eurostat.csv
          </a>
        </div>
      </div>

      {/* Clear Validation Error Message */}
      {importError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-xs text-rose-100"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div>
            <strong className="font-semibold text-rose-200">Błąd importu pliku:</strong>{' '}
            {importError}
          </div>
        </div>
      )}
    </div>
  );
}
