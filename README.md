# Grand Prix Portfela — 3D Dashboard Makroekonomiczny Polski (2015–2025)

Interaktywna, w 100% statyczna aplikacja **React Three Fiber (Three.js)** + **TypeScript** + **Vite**, która odpowiada na pytanie makroekonomiczne:

> **„Kto wygrywa wyścig po Twój portfel? Ceny mieszkań (HPI) vs Inflacja (HICP) w Polsce w latach 2015–2025.”**

Podczas scrollowania strony dwa realistyczne, proceduralne bolidy Formuły 1 (Czerwony **HPI** vs Cyjanowy **HICP**) ścigają się wzdłuż nocnego toru 3D przez 11 bramek lat (`2015–2025`) z wyprzedzaniami napędzanymi realnymi danymi, otwieranym skrzydłem DRS, skręcającymi przednimi kołami, rozgrzewającymi się hamulcami, iskrami z płyty podłogowej i shaderem dopalacza GLSL — po czym zjeżdżają do **Pit-Stopu Telemetrii** z dwoma wykresami liniowymi, wspólnym filtrem lat, importem plików CSV/XLS/XLSX oraz panelem obliczeń.

---

## 1. Dane, źródło i definicje wskaźników

* **Kraj:** Polska (`PL`)
* **Okres:** `2015–2025` (11 lat, częstotliwość roczna)
* **Źródło danych (publiczne API bez klucza, CORS `Access-Control-Allow-Origin: *`):**
  1. **Ceny mieszkań (HPI)** — Eurostat `prc_hpi_a` (`purchase=TOTAL`, `unit=RCH_A_AVG`, średnioroczna zmiana cen lokali mieszkalnych w `%`):
     `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hpi_a?geo=PL&purchase=TOTAL&unit=RCH_A_AVG&sinceTimePeriod=2015`
  2. **Inflacja (HICP)** — Eurostat `prc_hicp_aind` (`coicop=CP00`, `unit=RCH_A_AVG`, średnioroczna zmiana zharmonizowanego indeksu cen konsumpcyjnych w `%`):
     `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_aind?geo=PL&coicop=CP00&unit=RCH_A_AVG&sinceTimePeriod=2015`

### Pliki w repozytorium
* `data/polska_mieszkania_vs_inflacja_2015_2025.csv` — oficjalny zbiór danych z Eurostatu (`data,wskaznik,wartosc,jednostka`, UTF-8)
* `data/proba.csv` — próbka testowa od prowadzącego (z pustą wartością bezrobocia dla 2024 r.)
* `postman/eurostat_polska_hpi_hicp.postman_collection.json` — kompletna kolekcja Postmana v2.1 z opisem parametrów, zapisanymi odpowiedziami z API i testami `pm.test` (status HTTP, CORS, struktura JSON-stat, typ i zakres pól)

### Porównanie wspólnej obserwacji: CSV vs Eurostat API
Dla roku **2024**:
* `Ceny mieszkań (HPI)`: arkusz CSV = **15,0%**, Eurostat API (`prc_hpi_a`) = **15,0%** (zgodność 100%)
* `Inflacja (HICP)`: arkusz CSV = **3,7%**, Eurostat API (`prc_hicp_aind`) = **3,7%** (zgodność 100%)

---

## 2. Architektura i oddzielenie warstw

* `src/data/fileImporter.ts` — lokalny parser plików **CSV** (automatyczne wykrywanie separatora `,` lub `;`, UTF-8) oraz **XLS/XLSX** (odczyt pierwszego arkusza przez SheetJS), walidacja wymaganych kolumn (`data, wskaznik, wartosc, jednostka`), zachowanie pustych wartości jako `null` (brak danych).
* `src/data/eurostatApi.ts` — klient publicznego **Eurostat Dissemination API v1.0**, mapujący odpowiedź JSON-stat 2.0 do wspólnego modelu danych.
* `src/data/analytics.ts` — czyste funkcje filtrowania zakresu lat i obliczeń po stronie klienta.
* `src/components/charts/LineChartCard.tsx` — niezależny komponent wykresu liniowego (jeden wykres na wskaźnik, luki w linii dla braków danych, podpisy osi i jednostek).
* `src/three/` — scena 3D w React Three Fiber (`F1CarModel.tsx`, `TrackEnvironment.tsx`, `RaceEffects.tsx`, `RaceScene.tsx`, `trackMath.ts`).

---

## 3. Obliczenia po stronie klienta i ręczna weryfikacja

1. **Zmiana rok do roku (r/r) w punktach procentowych (`p.p.`):**
   $$\Delta_{\text{r/r}} = W(t) - W(t - 1)$$
   *Przykład (Ceny mieszkań HPI, 2024 vs 2023):* $15{,}0\% - 8{,}8\% = +6{,}2\text{ p.p.}$
   *Przykład (Ceny mieszkań HPI, 2025 vs 2024):* $4{,}9\% - 15{,}0\% = -10{,}1\text{ p.p.}$
2. **Realna przewaga (spread) serii 1 nad serią 2:**
   $$S(t) = W_{\text{HPI}}(t) - W_{\text{HICP}}(t)$$
   *Przykład (rok 2024):* $15{,}0\% - 3{,}7\% = +11{,}3\text{ p.p.}$
3. **Skumulowany wzrost względny (indeks łańcuchowy `%`):**
   $$G = \left(\prod_{i} \left(1 + \frac{r_i}{100}\right) - 1\right) \cdot 100\%$$

---

## 4. Uruchomienie lokalne i wdrożenie na GitHub Pages

```bash
npm install
npm run dev      # podgląd lokalny
npm run build    # statyczny build do katalogu dist/
```

Repozytorium zawiera gotowy workflow `.github/workflows/deploy-pages.yml` oraz `base: './'` w `vite.config.ts`. Po wypchnięciu na gałąź `main` i włączeniu **Settings → Pages → Source: GitHub Actions**, aplikacja publikuje się automatycznie jako w 100% statyczna strona.
