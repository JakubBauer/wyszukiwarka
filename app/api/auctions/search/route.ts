import { NextResponse } from "next/server";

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

function safeNumber(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v) return null;
  const n = Number(v.replace(/,/g, "."));
  return Number.isFinite(n) ? n : null;
}

function norm(s: unknown) {
  return (typeof s === "string" ? s : "").trim();
}

function containsCI(hay: string, needle: string) {
  return hay.toLowerCase().includes(needle.toLowerCase());
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        const next = text[i + 1];
        if (next === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
      continue;
    }

    if (c === ",") {
      row.push(field);
      field = "";
      continue;
    }

    if (c === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
      continue;
    }

    if (c === "\r") continue;

    field += c;
  }

  row.push(field);
  rows.push(row);

  return rows.map((r) => r.map((x) => x ?? "")).filter((r) => r.some((x) => x.trim() !== ""));
}

function headerIndexMap(header: string[]) {
  const map = new Map<string, number>();
  header.forEach((h, i) => map.set(h.trim().toLowerCase(), i));
  return map;
}

function getCell(row: string[], map: Map<string, number>, key: string) {
  const idx = map.get(key.toLowerCase());
  if (idx === undefined) return "";
  return (row[idx] ?? "").trim();
}

let cache: { at: number; text: string } | null = null;

async function fetchCopartCsv(): Promise<string> {
  const now = Date.now();
  if (cache && now - cache.at < 8 * 60 * 1000) return cache.text;

  const csvUrl =
    process.env.COPART_CSV_URL || "https://www.copart.com/data/sales/downloadSalesData/";

  const headers: Record<string, string> = {
    "User-Agent": process.env.AUCTIONS_UA || "Mozilla/5.0",
    Accept: "text/csv,text/plain,*/*",
  };

  const cookie = process.env.COPART_COOKIE;
  if (cookie) headers.Cookie = cookie;

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 25000);

  let res: Response;
  try {
    res = await fetch(csvUrl, {
      headers,
      cache: "no-store",
      redirect: "follow",
      signal: controller.signal,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "fetch failed";
    throw new Error(`Copart CSV: fetch failed (${msg}).`);
  } finally {
    clearTimeout(t);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Copart CSV HTTP ${res.status}: ${text.slice(0, 200)}`);
  }

  const ct = res.headers.get("content-type") || "";
  const text = await res.text();

  if (!text || text.length < 200) throw new Error("Copart CSV: pusta odpowiedź");

  if (ct.includes("text/html") || /<html/i.test(text)) {
    throw new Error("Copart CSV: dostałem HTML (wymaga zalogowania / COPART_COOKIE).");
  }

  cache = { at: now, text };
  return text;
}

function filterCopartRows(rows: string[][], filters: Filters, limit: number): SearchResponse {
  const header = rows[0] ?? [];
  const map = headerIndexMap(header);
  const data = rows.slice(1);

  const make = norm(filters.make);
  const model = norm(filters.model);

  const yearFrom = safeNumber(filters.yearFrom);
  const yearTo = safeNumber(filters.yearTo);

  let mileageMax = safeNumber(filters.mileageMax);
  if (mileageMax !== null && filters.mileageUnit === "km") mileageMax = kmToMiles(mileageMax);

  const state = norm(filters.state);
  const damage = norm(filters.damage);
  const keywords = norm(filters.keywords);

  const items: AuctionItem[] = [];

  for (const r of data) {
    const lot = getCell(r, map, "lot number") || getCell(r, map, "lot");
    if (!lot) continue;

    const rMake = getCell(r, map, "make");
    const rModel = getCell(r, map, "model");
    const rYear = safeNumber(getCell(r, map, "year"));

    const rOdo =
      safeNumber(getCell(r, map, "odometer")) ?? safeNumber(getCell(r, map, "odometer reading"));

    const rDamage = getCell(r, map, "damage") || getCell(r, map, "primary damage");

    const rLoc =
      getCell(r, map, "location") || getCell(r, map, "yard") || getCell(r, map, "sale location");

    const rSale = getCell(r, map, "sale date") || getCell(r, map, "sale time");

    if (make && !containsCI(rMake, make)) continue;
    if (model && !containsCI(rModel, model)) continue;

    if (yearFrom !== null && rYear !== null && rYear < yearFrom) continue;
    if (yearTo !== null && rYear !== null && rYear > yearTo) continue;

    if (mileageMax !== null && rOdo !== null && rOdo > mileageMax) continue;

    if (state && !containsCI(rLoc, state)) continue;
    if (damage && !containsCI(rDamage, damage)) continue;

    if (keywords) {
      const hay = [
        rMake,
        rModel,
        rDamage,
        rLoc,
        getCell(r, map, "body style"),
        getCell(r, map, "fuel type"),
        getCell(r, map, "title"),
      ]
        .filter(Boolean)
        .join(" ");
      if (!containsCI(hay, keywords)) continue;
    }

    const title = [rYear ?? "", rMake, rModel].filter(Boolean).join(" ").trim() || `Lot ${lot}`;
    const url = `https://www.copart.com/lot/${encodeURIComponent(lot)}`;

    items.push({
      source: "copart",
      id: lot,
      title,
      year: rYear ?? undefined,
      make: rMake || undefined,
      model: rModel || undefined,
      mileage: rOdo ?? undefined,
      location: rLoc || undefined,
      damage: rDamage || undefined,
      saleDate: rSale || undefined,
      url,
    });

    if (items.length >= limit) break;
  }

  return { source: "copart", total: items.length, items };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as
      | { source?: AuctionSource; filters?: Filters; limit?: number }
      | null;

    const source = body?.source;
    const filters = body?.filters;
    const limit = Math.min(100, Math.max(1, Number(body?.limit ?? 24)));

    if (!source || !filters) {
      return NextResponse.json({ error: "Brak source/filters" }, { status: 400 });
    }

    if (source === "copart") {
      const text = await fetchCopartCsv();
      const rows = parseCsv(text);
      if (rows.length < 2) throw new Error("Copart CSV: brak danych");
      const resp = filterCopartRows(rows, filters, limit);
      return NextResponse.json(resp);
    }

    const resp: SearchResponse = { source: "iaai", total: 0, items: [] };
    return NextResponse.json(resp);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Błąd";
    return new NextResponse(msg, { status: 500 });
  }
}