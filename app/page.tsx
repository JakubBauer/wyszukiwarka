
"use client";

import React, { useEffect, useMemo, useState } from "react";

type MileageUnit = "mi" | "km";

type Filters = {
  make: string;
  model: string;
  yearFrom: string;
  yearTo: string;
  mileageMax: string;
  mileageUnit: MileageUnit;
  engine: string;
  fuel: string;
  transmission: string;
  drive: string;
  state: string;
  damage: string;
  keywords: string;
};

type TemplateConfig = {
  copartBaseUrl: string;
  iaaiBaseUrl: string;
  copartUseSearchCriteria: boolean;
  iaaiSavedUrl: string;
  copartParams: Record<string, string>;
  iaaiParams: Record<string, string>;
  copartAppendAsQuery: boolean;
  iaaiAppendAsQuery: boolean;
};

type AuctionSource = "copart" | "iaai";

type AuctionItem = {
  source: AuctionSource;
  id: string;
  title: string;
  year?: number;
  make?: string;
  model?: string;
  mileage?: number;
  location?: string;
  damage?: string;
  saleDate?: string;
  bidStatus?: string;
  price?: number;
  currency?: string;
  url: string;
  img?: string;
};

type SearchResponse = {
  source: AuctionSource;
  total?: number;
  items: AuctionItem[];
};

const kmToMiles = (km: number) => Math.round(km * 0.621371);

function safeNumber(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const n = Number(v.replace(/,/g, "."));
  return Number.isFinite(n) ? n : null;
}

function addParam(url: URL, key: string, value: string | number | null | undefined) {
  if (value === undefined || value === null) return;
  const s = String(value).trim();
  if (!s) return;
  url.searchParams.set(key, s);
}

function normalizeMakeModel(s: string) {
  return s.trim();
}

function buildCopartSearchCriteriaUrl(base: string, f: Filters) {
  const url = new URL(base);

  const make = normalizeMakeModel(f.make).toUpperCase();
  const model = normalizeMakeModel(f.model).toUpperCase();

  const yearFrom = safeNumber(f.yearFrom);
  const yearTo = safeNumber(f.yearTo);

  let mileageMax = safeNumber(f.mileageMax);
  if (mileageMax !== null && f.mileageUnit === "km") mileageMax = kmToMiles(mileageMax);

  const filter: Record<string, string[]> = {};

  if (make) filter.MAKE = [`lot_make_desc:\"${make}\"`];
  if (model) filter.MODL = [`manufacturer_model_desc:\"${model}\"`];

  if (yearFrom !== null || yearTo !== null) {
    const from = yearFrom ?? 0;
    const to = yearTo ?? 9999;
    filter.YEAR = [`lot_year:[${from} TO ${to}]`];
  }

  if (mileageMax !== null) {
    filter.ODM = [`odometer_reading_received:[0 TO ${mileageMax}]`];
  }

  const kw = f.keywords.trim().toLowerCase();
  if (kw.includes("cert-d") || kw.includes("clean title") || kw.includes("cert d")) {
    filter.FETI = ["lot_condition_code:CERT-D"];
  }

  const searchCriteriaObj = {
    query: ["*"],
    filter,
    searchName: "",
    watchListOnly: false,
    freeFormSearch: false,
  };

  url.searchParams.set("free", "true");
  url.searchParams.set("query", "");
  url.searchParams.set("searchCriteria", JSON.stringify(searchCriteriaObj));

  return url.toString();
}

function buildUrl(base: string, params: Record<string, string>, f: Filters, appendAsQuery: boolean) {
  const url = new URL(base);

  const make = normalizeMakeModel(f.make);
  const model = normalizeMakeModel(f.model);

  const yearFrom = safeNumber(f.yearFrom);
  const yearTo = safeNumber(f.yearTo);

  let mileageMax = safeNumber(f.mileageMax);
  if (mileageMax !== null && f.mileageUnit === "km") mileageMax = kmToMiles(mileageMax);

  const mapped: Array<[keyof Filters, string, string | number | null]> = [
    ["make", params.make ?? "make", make],
    ["model", params.model ?? "model", model],
    ["yearFrom", params.yearFrom ?? "yearFrom", yearFrom],
    ["yearTo", params.yearTo ?? "yearTo", yearTo],
    ["mileageMax", params.mileageMax ?? "mileageMax", mileageMax],
    ["engine", params.engine ?? "engine", f.engine.trim()],
    ["fuel", params.fuel ?? "fuel", f.fuel.trim()],
    ["transmission", params.transmission ?? "transmission", f.transmission.trim()],
    ["drive", params.drive ?? "drive", f.drive.trim()],
    ["state", params.state ?? "state", f.state.trim()],
    ["damage", params.damage ?? "damage", f.damage.trim()],
  ];

  if (appendAsQuery) {
    mapped.forEach(([, key, value]) => addParam(url, key, value));

    if (f.keywords.trim()) {
      addParam(url, params.keywords ?? "q", f.keywords.trim());
    }

    const globalSearchKey = params["globalSearch"];
    if (f.keywords.trim() && globalSearchKey) {
      addParam(url, globalSearchKey, [make, model, f.keywords.trim()].filter(Boolean).join(" "));
    }
  }

  return url.toString();
}

const DEFAULT_FILTERS: Filters = {
  make: "Audi",
  model: "Q5",
  yearFrom: "2020",
  yearTo: "2022",
  mileageMax: "80000",
  mileageUnit: "mi",
  engine: "",
  fuel: "",
  transmission: "",
  drive: "",
  state: "",
  damage: "",
  keywords: "premium plus",
};

const DEFAULT_TEMPLATES: TemplateConfig = {
  copartBaseUrl: "https://www.copart.com/lotSearchResults",
  iaaiBaseUrl: "https://www.iaai.com/Search",
  copartUseSearchCriteria: true,
  iaaiSavedUrl: "",
  copartAppendAsQuery: true,
  iaaiAppendAsQuery: true,
  copartParams: {
    make: "make",
    model: "model",
    yearFrom: "yearFrom",
    yearTo: "yearTo",
    mileageMax: "mileageMax",
    engine: "engine",
    fuel: "fuel",
    transmission: "transmission",
    drive: "drive",
    state: "state",
    damage: "damage",
    keywords: "q",
    globalSearch: "",
  },
  iaaiParams: {
    make: "make",
    model: "model",
    yearFrom: "yearFrom",
    yearTo: "yearTo",
    mileageMax: "mileageMax",
    engine: "engine",
    fuel: "fuel",
    transmission: "transmission",
    drive: "drive",
    state: "state",
    damage: "damage",
    keywords: "keyword",
    globalSearch: "",
  },
};

function useLocalStorageState<T>(key: string, initial: T) {
  const [state, setState] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(key, JSON.stringify(state));
    } catch {
      return;
    }
  }, [key, state]);

  return [state, setState] as const;
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1">
      <div className="text-sm font-medium text-neutral-800">{label}</div>
      {children}
      {hint ? <div className="text-xs text-neutral-500">{hint}</div> : null}
    </div>
  );
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={
        "w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-neutral-900/10 " +
        (props.className ?? "")
      }
    />
  );
}

function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={
        "w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-neutral-900/10 " +
        (props.className ?? "")
      }
    />
  );
}

function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={
        "w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-neutral-900/10 " +
        (props.className ?? "")
      }
    />
  );
}

function Button({
  children,
  variant = "primary",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
}) {
  const base = "rounded-xl px-3 py-2 text-sm font-medium transition active:scale-[0.99]";
  const styles =
    variant === "primary"
      ? "bg-neutral-900 text-white hover:bg-neutral-800"
      : variant === "secondary"
        ? "bg-neutral-100 text-neutral-900 hover:bg-neutral-200"
        : "bg-transparent text-neutral-900 hover:bg-neutral-100";

  return (
    <button className={`${base} ${styles}`} {...rest}>
      {children}
    </button>
  );
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      type="button"
      variant="secondary"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 900);
        } catch {
          return;
        }
      }}
      disabled={!value}
      title={value ? "Kopiuj link" : "Brak linku"}
    >
      {copied ? "Skopiowano" : "Kopiuj"}
    </Button>
  );
}

function ParamEditor({
  title,
  baseUrl,
  setBaseUrl,
  appendAsQuery,
  setAppendAsQuery,
  params,
  setParams,
}: {
  title: string;
  baseUrl: string;
  setBaseUrl: (v: string) => void;
  appendAsQuery: boolean;
  setAppendAsQuery: (v: boolean) => void;
  params: Record<string, string>;
  setParams: (v: Record<string, string>) => void;
}) {
  const keys: Array<[string, string]> = [
    ["make", "Marka"],
    ["model", "Model"],
    ["yearFrom", "Rok od"],
    ["yearTo", "Rok do"],
    ["mileageMax", "Przebieg max"],
    ["engine", "Silnik"],
    ["fuel", "Paliwo"],
    ["transmission", "Skrzynia"],
    ["drive", "Napęd"],
    ["state", "Stan"],
    ["damage", "Szkoda"],
    ["keywords", "Słowa kluczowe"],
    ["globalSearch", "Jedno pole (opcjonalne)"],
  ];

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-base font-semibold text-neutral-900">{title}</div>
          <div className="text-xs text-neutral-500">
            Ustaw bazowy adres oraz nazwy parametrów querystring, jakie widzisz w pasku adresu po ustawieniu filtrów.
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field label="Base URL">
          <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://..." />
        </Field>

        <Field
          label="Dopinaj parametry jako querystring"
          hint="Jeśli wyłączysz, aplikacja będzie zwracała tylko base URL (bez filtrów)."
        >
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={appendAsQuery}
              onChange={(e) => setAppendAsQuery(e.target.checked)}
              className="h-4 w-4 rounded border-neutral-300"
            />
            <span className="text-sm text-neutral-700">Włączone</span>
          </div>
        </Field>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {keys.map(([k, label]) => (
          <Field key={k} label={label} hint={k === "globalSearch" ? "Zostaw puste jeśli nie używasz." : undefined}>
            <Input
              value={params[k] ?? ""}
              onChange={(e) => setParams({ ...params, [k]: e.target.value })}
              placeholder={k}
            />
          </Field>
        ))}
      </div>
    </div>
  );
}

function ResultCard({ title, url, items, loading, error }: { title: string; url: string; items: AuctionItem[]; loading: boolean; error: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-base font-semibold text-neutral-900">{title}</div>
          <div className="mt-1 text-xs text-neutral-500 break-all">{url}</div>
        </div>
        <div className="flex gap-2">
          <CopyButton value={url} />
          <a href={url} target="_blank" rel="noreferrer">
            <Button type="button" variant="primary">
              Otwórz
            </Button>
          </a>
        </div>
      </div>

      <div className="mt-4">
        {loading ? <div className="text-sm text-neutral-600">Ładowanie wyników…</div> : null}
        {!loading && error ? <div className="text-sm text-red-700">{error}</div> : null}
        {!loading && !error && items.length === 0 ? <div className="text-sm text-neutral-600">Brak wyników.</div> : null}

        {!loading && !error && items.length > 0 ? (
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {items.map((it) => (
              <a
                key={`${it.source}:${it.id}`}
                href={it.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-2xl border border-neutral-200 bg-neutral-50 p-3 hover:bg-neutral-100 transition"
              >
                <div className="flex gap-3">
                  <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-white border border-neutral-200">
                    {it.img ? <img src={it.img} alt={it.title} className="h-full w-full object-cover" /> : null}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-neutral-900 truncate">{it.title}</div>
                    <div className="mt-1 text-xs text-neutral-600">
                      {[it.location, it.damage, it.mileage ? `${it.mileage} mi` : "", it.saleDate].filter(Boolean).join(" • ")}
                    </div>
                    <div className="mt-1 text-xs text-neutral-500">
                      {[it.bidStatus, it.price !== undefined ? `${it.price}${it.currency ? ` ${it.currency}` : ""}` : ""].filter(Boolean).join(" • ")}
                    </div>
                  </div>
                </div>
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function App() {
  const [filters, setFilters] = useLocalStorageState<Filters>("auction_link_filters_v1", DEFAULT_FILTERS);
  const [tpl, setTpl] = useLocalStorageState<TemplateConfig>("auction_link_templates_v1", DEFAULT_TEMPLATES);
  const [showTemplates, setShowTemplates] = useState(false);

  const [copartItems, setCopartItems] = useState<AuctionItem[]>([]);
  const [iaaiItems, setIaaiItems] = useState<AuctionItem[]>([]);
  const [copartLoading, setCopartLoading] = useState(false);
  const [iaaiLoading, setIaaiLoading] = useState(false);
  const [copartError, setCopartError] = useState("");
  const [iaaiError, setIaaiError] = useState("");
  const [limit, setLimit] = useLocalStorageState<string>("auction_link_limit_v1", "24");

  const copartUrl = useMemo(() => {
    if (tpl.copartUseSearchCriteria) {
      return buildCopartSearchCriteriaUrl(tpl.copartBaseUrl, filters);
    }
    return buildUrl(tpl.copartBaseUrl, tpl.copartParams, filters, tpl.copartAppendAsQuery);
  }, [tpl.copartUseSearchCriteria, tpl.copartBaseUrl, tpl.copartParams, tpl.copartAppendAsQuery, filters]);

  const iaaiUrl = useMemo(() => {
    if (tpl.iaaiSavedUrl.trim()) return tpl.iaaiSavedUrl.trim();
    return buildUrl(tpl.iaaiBaseUrl, tpl.iaaiParams, filters, tpl.iaaiAppendAsQuery);
  }, [tpl.iaaiSavedUrl, tpl.iaaiBaseUrl, tpl.iaaiParams, tpl.iaaiAppendAsQuery, filters]);

  const summary = useMemo(() => {
    const parts: string[] = [];
    if (filters.make.trim()) parts.push(filters.make.trim());
    if (filters.model.trim()) parts.push(filters.model.trim());
    if (filters.yearFrom.trim() || filters.yearTo.trim()) parts.push(`${filters.yearFrom || "…"}-${filters.yearTo || "…"}`);
    if (filters.mileageMax.trim()) parts.push(`<= ${filters.mileageMax} ${filters.mileageUnit}`);
    if (filters.engine.trim()) parts.push(filters.engine.trim());
    if (filters.fuel.trim()) parts.push(filters.fuel.trim());
    if (filters.transmission.trim()) parts.push(filters.transmission.trim());
    if (filters.drive.trim()) parts.push(filters.drive.trim());
    if (filters.state.trim()) parts.push(filters.state.trim());
    if (filters.damage.trim()) parts.push(filters.damage.trim());
    if (filters.keywords.trim()) parts.push(`"${filters.keywords.trim()}"`);
    return parts.join(" • ") || "Brak filtrów";
  }, [filters]);

  const parsedLimit = Math.min(100, Math.max(1, safeNumber(limit) ?? 24));

  async function fetchSource(source: AuctionSource) {
    const body = {
      source,
      filters,
      limit: parsedLimit,
      templates: {
        copartBaseUrl: tpl.copartBaseUrl,
        copartUseSearchCriteria: tpl.copartUseSearchCriteria,
        iaaiBaseUrl: tpl.iaaiBaseUrl,
        iaaiSavedUrl: tpl.iaaiSavedUrl,
      },
      links: {
        copartUrl,
        iaaiUrl,
      },
    };

    const res = await fetch("/api/auctions/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(text || `HTTP ${res.status}`);
    }

    const json = (await res.json()) as SearchResponse;
    return json;
  }

  async function runSearch() {
    setCopartError("");
    setIaaiError("");

    setCopartLoading(true);
    setIaaiLoading(true);

    const p1 = fetchSource("copart")
      .then((r) => setCopartItems(r.items ?? []))
      .catch((e: unknown) => {
        setCopartItems([]);
        setCopartError(e instanceof Error ? e.message : "Błąd pobierania danych");
      })
      .finally(() => setCopartLoading(false));

    const p2 = fetchSource("iaai")
      .then((r) => setIaaiItems(r.items ?? []))
      .catch((e: unknown) => {
        setIaaiItems([]);
        setIaaiError(e instanceof Error ? e.message : "Błąd pobierania danych");
      })
      .finally(() => setIaaiLoading(false));

    await Promise.all([p1, p2]);
  }

  return (
    <div className="min-h-screen bg-neutral-50">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-col gap-2">
          <div className="text-2xl font-bold tracking-tight text-neutral-900">Wyszukiwarka: Copart + IAAI</div>
          <div className="text-sm text-neutral-600">Generator linków + pobieranie listy wyników przez backend (/api/auctions/search).</div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-base font-semibold text-neutral-900">Filtry</div>
                <div className="text-xs text-neutral-500">Uzupełnij tyle, ile chcesz — a potem kliknij „Szukaj”.</div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => setFilters(DEFAULT_FILTERS)} title="Ustaw przykładowe dane">
                  Przykład
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    setFilters({
                      make: "",
                      model: "",
                      yearFrom: "",
                      yearTo: "",
                      mileageMax: "",
                      mileageUnit: "mi",
                      engine: "",
                      fuel: "",
                      transmission: "",
                      drive: "",
                      state: "",
                      damage: "",
                      keywords: "",
                    })
                  }
                  title="Wyczyść wszystkie pola"
                >
                  Wyczyść
                </Button>
              </div>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Field label="Marka (make)">
                <Input value={filters.make} onChange={(e) => setFilters({ ...filters, make: e.target.value })} placeholder="np. Audi" />
              </Field>
              <Field label="Model (model)">
                <Input value={filters.model} onChange={(e) => setFilters({ ...filters, model: e.target.value })} placeholder="np. Q5" />
              </Field>

              <Field label="Rok od">
                <Input value={filters.yearFrom} onChange={(e) => setFilters({ ...filters, yearFrom: e.target.value })} placeholder="np. 2020" />
              </Field>
              <Field label="Rok do">
                <Input value={filters.yearTo} onChange={(e) => setFilters({ ...filters, yearTo: e.target.value })} placeholder="np. 2022" />
              </Field>

              <Field label="Przebieg max">
                <Input value={filters.mileageMax} onChange={(e) => setFilters({ ...filters, mileageMax: e.target.value })} placeholder="np. 80000" />
              </Field>
              <Field label="Jednostka przebiegu">
                <Select value={filters.mileageUnit} onChange={(e) => setFilters({ ...filters, mileageUnit: e.target.value as MileageUnit })}>
                  <option value="mi">mi (mile)</option>
                  <option value="km">km</option>
                </Select>
              </Field>

              <Field label="Silnik (opcjonalnie)">
                <Input value={filters.engine} onChange={(e) => setFilters({ ...filters, engine: e.target.value })} placeholder="np. 2.0 TFSI" />
              </Field>
              <Field label="Paliwo (opcjonalnie)">
                <Input value={filters.fuel} onChange={(e) => setFilters({ ...filters, fuel: e.target.value })} placeholder="np. Gas / Hybrid / Diesel" />
              </Field>

              <Field label="Skrzynia (opcjonalnie)">
                <Input value={filters.transmission} onChange={(e) => setFilters({ ...filters, transmission: e.target.value })} placeholder="np. Automatic" />
              </Field>
              <Field label="Napęd (opcjonalnie)">
                <Input value={filters.drive} onChange={(e) => setFilters({ ...filters, drive: e.target.value })} placeholder="np. AWD" />
              </Field>

              <Field label="Stan / lokalizacja (opcjonalnie)">
                <Input value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })} placeholder="np. CA" />
              </Field>
              <Field label="Rodzaj szkody (opcjonalnie)">
                <Input value={filters.damage} onChange={(e) => setFilters({ ...filters, damage: e.target.value })} placeholder="np. Front End" />
              </Field>

              <Field label="Słowa kluczowe (opcjonalnie)">
                <Input value={filters.keywords} onChange={(e) => setFilters({ ...filters, keywords: e.target.value })} placeholder="np. premium plus" />
              </Field>

              <Field label="Limit wyników" hint="Backend może ograniczać inaczej; tutaj max 100">
                <Input value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="24" />
              </Field>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button type="button" variant="primary" onClick={runSearch}>
                Szukaj
              </Button>
              <div className="text-xs text-neutral-500">Aktualne filtry: {summary}</div>
            </div>
          </div>

          <div className="space-y-6">
            <ResultCard title="Copart" url={copartUrl} items={copartItems} loading={copartLoading} error={copartError} />
            <ResultCard title="IAAI" url={iaaiUrl} items={iaaiItems} loading={iaaiLoading} error={iaaiError} />

            <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="text-base font-semibold text-neutral-900">Szablony URL</div>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => setShowTemplates((v) => !v)}>
                  {showTemplates ? "Ukryj" : "Pokaż"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setTpl(DEFAULT_TEMPLATES)} title="Resetuj szablony do domyślnych">
                  Reset
                </Button>
              </div>

              {showTemplates ? (
                <div className="mt-4 space-y-6">
                  <ParamEditor
                    title="Copart – szablon"
                    baseUrl={tpl.copartBaseUrl}
                    setBaseUrl={(v) => setTpl({ ...tpl, copartBaseUrl: v })}
                    appendAsQuery={tpl.copartAppendAsQuery}
                    setAppendAsQuery={(v) => setTpl({ ...tpl, copartAppendAsQuery: v })}
                    params={tpl.copartParams}
                    setParams={(v) => setTpl({ ...tpl, copartParams: v })}
                  />

                  <ParamEditor
                    title="IAAI – szablon"
                    baseUrl={tpl.iaaiBaseUrl}
                    setBaseUrl={(v) => setTpl({ ...tpl, iaaiBaseUrl: v })}
                    appendAsQuery={tpl.iaaiAppendAsQuery}
                    setAppendAsQuery={(v) => setTpl({ ...tpl, iaaiAppendAsQuery: v })}
                    params={tpl.iaaiParams}
                    setParams={(v) => setTpl({ ...tpl, iaaiParams: v })}
                  />

                  <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
                    <div className="text-base font-semibold text-neutral-900">Ustawienia</div>

                    <div className="mt-3 grid gap-4 md:grid-cols-2">
                      <Field label="Copart: używaj trybu searchCriteria">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={tpl.copartUseSearchCriteria}
                            onChange={(e) => setTpl({ ...tpl, copartUseSearchCriteria: e.target.checked })}
                            className="h-4 w-4 rounded border-neutral-300"
                          />
                          <span className="text-sm text-neutral-700">Włączone</span>
                        </div>
                      </Field>

                      <Field label="IAAI: Saved URL (opcjonalnie)">
                        <Textarea
                          rows={3}
                          value={tpl.iaaiSavedUrl}
                          onChange={(e) => setTpl({ ...tpl, iaaiSavedUrl: e.target.value })}
                          placeholder="Wklej pełny link IAAI…"
                        />
                      </Field>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mt-10 text-xs text-neutral-500">Ta wersja UI zakłada istnienie endpointu POST /api/auctions/search, który zwraca JSON z listą wyników.</div>
      </div>
    </div>
  );
}
