import { NextRequest, NextResponse } from "next/server";
import { isAddress, type Address } from "viem";
import { isNativeAddress, WOKB_ADDRESS } from "@/lib/constants";
import { resolveTokenMetadataBatch, type TokenMeta } from "@/lib/desk";
import { fetchTokenPrice } from "@/lib/prices";

export const dynamic = "force-dynamic";

export type ChartRange = "24H" | "7D" | "30D";
export type ChartSource = "defillama" | "geckoterminal" | "unindexed";

export interface ChartPoint {
  timestamp: number;
  price: number;
}

export interface ChartApiResponse {
  token: TokenMeta;
  range: ChartRange;
  points: ChartPoint[];
  changePct: number | null;
  spotPriceUsd: number | null;
  liquidityUsd: number | null;
  pools: number | null;
  source: ChartSource;
  updatedAt: number;
}

const RANGE_CONFIG: Record<
  ChartRange,
  {
    seconds: number;
    span: number;
    period: string;
    searchWidth: string;
    gtTimeframe: "hour" | "day";
    gtAggregate: number;
    gtLimit: number;
  }
> = {
  "24H": {
    seconds: 24 * 3600,
    span: 24,
    period: "1h",
    searchWidth: "6h",
    gtTimeframe: "hour",
    gtAggregate: 1,
    gtLimit: 24,
  },
  "7D": {
    seconds: 7 * 86_400,
    span: 42,
    period: "4h",
    searchWidth: "12h",
    gtTimeframe: "hour",
    gtAggregate: 4,
    gtLimit: 42,
  },
  "30D": {
    seconds: 30 * 86_400,
    span: 30,
    period: "1d",
    searchWidth: "1d",
    gtTimeframe: "day",
    gtAggregate: 1,
    gtLimit: 30,
  },
};

const FETCH_TIMEOUT_MS = 6_500;
const CHART_TTL_MS = 60_000;
const POOL_TTL_MS = 10 * 60_000;
const GECKO_ACCEPT_HEADER = "application/json;version=20230203";

const chartCache = new Map<
  string,
  { points: ChartPoint[]; source: "defillama" | "geckoterminal"; expiresAt: number }
>();

const geckoPoolCache = new Map<
  string,
  { poolAddress: string; tokenSide: "base" | "quote"; expiresAt: number }
>();

function normalizePoints(raw: ChartPoint[]): ChartPoint[] {
  const byTs = new Map<number, number>();
  for (const pt of raw) {
    if (
      Number.isFinite(pt.timestamp) &&
      pt.timestamp > 0 &&
      Number.isFinite(pt.price) &&
      pt.price > 0
    ) {
      byTs.set(pt.timestamp, pt.price);
    }
  }
  return Array.from(byTs.entries())
    .map(([timestamp, price]) => ({ timestamp, price }))
    .sort((a, b) => a.timestamp - b.timestamp);
}

async function fetchDefiLlamaChart(
  lookupLower: string,
  range: ChartRange
): Promise<{ points: ChartPoint[]; source: "defillama" | "unindexed" }> {
  const cfg = RANGE_CONFIG[range];
  const coinKey = `xlayer:${lookupLower}`;
  const url = `https://coins.llama.fi/chart/${coinKey}?span=${cfg.span}&period=${cfg.period}&searchWidth=${cfg.searchWidth}`;

  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      return { points: [], source: "unindexed" };
    }

    const data = (await res.json()) as {
      coins?: Record<
        string,
        { prices?: Array<{ timestamp?: number; price?: number }> }
      >;
    };
    const rawPrices = data?.coins?.[coinKey]?.prices ?? [];
    const points = normalizePoints(
      rawPrices.map((p) => ({
        timestamp: Number(p.timestamp),
        price: Number(p.price),
      }))
    );

    if (points.length >= 2) {
      return { points, source: "defillama" };
    }
  } catch {
    // Fall through to GeckoTerminal fallback
  }

  return { points: [], source: "unindexed" };
}

async function resolveGeckoTerminalPool(
  lookupLower: string
): Promise<{ poolAddress: string; tokenSide: "base" | "quote" } | null> {
  const now = Date.now();
  const cached = geckoPoolCache.get(lookupLower);
  if (cached && cached.expiresAt > now) {
    return {
      poolAddress: cached.poolAddress,
      tokenSide: cached.tokenSide,
    };
  }

  const url = `https://api.geckoterminal.com/api/v2/networks/x-layer/tokens/${lookupLower}/pools?page=1`;

  try {
    const res = await fetch(url, {
      headers: { Accept: GECKO_ACCEPT_HEADER },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        attributes?: { address?: string };
        relationships?: {
          base_token?: { data?: { id?: string } };
          quote_token?: { data?: { id?: string } };
        };
      }>;
    };

    const topPool = json?.data?.[0];
    if (!topPool) return null;

    const rawAddress =
      topPool.attributes?.address?.trim() ||
      (topPool.id?.includes("_") ? topPool.id.split("_").pop()?.trim() : "");

    if (!rawAddress || !isAddress(rawAddress)) {
      return null;
    }

    const poolAddress = rawAddress.toLowerCase();
    const quoteId = (
      topPool.relationships?.quote_token?.data?.id ?? ""
    ).toLowerCase();
    const tokenSide: "base" | "quote" = quoteId.endsWith(`_${lookupLower}`)
      ? "quote"
      : "base";

    geckoPoolCache.set(lookupLower, {
      poolAddress,
      tokenSide,
      expiresAt: now + POOL_TTL_MS,
    });

    return { poolAddress, tokenSide };
  } catch {
    return null;
  }
}

async function fetchGeckoTerminalChart(
  lookupLower: string,
  range: ChartRange
): Promise<{ points: ChartPoint[]; source: "geckoterminal" | "unindexed" }> {
  const pool = await resolveGeckoTerminalPool(lookupLower);
  if (!pool) {
    return { points: [], source: "unindexed" };
  }

  const cfg = RANGE_CONFIG[range];
  const url = `https://api.geckoterminal.com/api/v2/networks/x-layer/pools/${pool.poolAddress}/ohlcv/${cfg.gtTimeframe}?aggregate=${cfg.gtAggregate}&limit=${cfg.gtLimit}&currency=usd&token=${pool.tokenSide}`;

  try {
    const res = await fetch(url, {
      headers: { Accept: GECKO_ACCEPT_HEADER },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      return { points: [], source: "unindexed" };
    }

    const json = (await res.json()) as {
      data?: {
        attributes?: {
          ohlcv_list?: Array<
            [number, number, number, number, number, number] | number[]
          >;
        };
      };
    };

    const rows = json?.data?.attributes?.ohlcv_list ?? [];
    const points = normalizePoints(
      rows.map((row) => ({
        timestamp: Number(row[0]),
        price: Number(row[4]),
      }))
    );

    if (points.length >= 2) {
      return { points, source: "geckoterminal" };
    }
  } catch {
    // Return unindexed on failure without poisoning cache
  }

  return { points: [], source: "unindexed" };
}

async function fetchTokenChart(
  lookupLower: string,
  range: ChartRange
): Promise<{ points: ChartPoint[]; source: ChartSource }> {
  const cacheKey = `${lookupLower}:${range}`;
  const now = Date.now();
  const cached = chartCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { points: cached.points, source: cached.source };
  }

  const llama = await fetchDefiLlamaChart(lookupLower, range);
  if (llama.points.length >= 2 && llama.source === "defillama") {
    chartCache.set(cacheKey, {
      points: llama.points,
      source: "defillama",
      expiresAt: Date.now() + CHART_TTL_MS,
    });
    return llama;
  }

  const gecko = await fetchGeckoTerminalChart(lookupLower, range);
  if (gecko.points.length >= 2 && gecko.source === "geckoterminal") {
    chartCache.set(cacheKey, {
      points: gecko.points,
      source: "geckoterminal",
      expiresAt: Date.now() + CHART_TTL_MS,
    });
    return gecko;
  }

  return { points: [], source: "unindexed" };
}

export async function GET(request: NextRequest) {
  const tokenParam = (request.nextUrl.searchParams.get("token") ?? "").trim();
  const rangeParam = (
    request.nextUrl.searchParams.get("range") ?? "24H"
  ).toUpperCase();

  if (!isAddress(tokenParam)) {
    return NextResponse.json(
      { error: "Invalid or missing token address" },
      { status: 400 }
    );
  }

  const range: ChartRange =
    rangeParam === "7D" || rangeParam === "30D" ? rangeParam : "24H";

  const tokenAddr = tokenParam as Address;
  const lookupLower = isNativeAddress(tokenAddr)
    ? WOKB_ADDRESS.toLowerCase()
    : tokenAddr.toLowerCase();

  const [metaMap, livePrice, chartData] = await Promise.all([
    resolveTokenMetadataBatch([tokenAddr]),
    fetchTokenPrice(tokenAddr),
    fetchTokenChart(lookupLower, range),
  ]);

  const tokenMeta: TokenMeta = metaMap.get(tokenAddr.toLowerCase()) ?? {
    address: tokenAddr,
    symbol: isNativeAddress(tokenAddr) ? "OKB" : "ERC20",
    name: isNativeAddress(tokenAddr) ? "OKB (Native)" : "Unknown Token",
    decimals: 18,
    logoURI: null,
    isNative: isNativeAddress(tokenAddr),
  };

  let changePct: number | null = null;
  if (chartData.points.length >= 2) {
    const first = chartData.points[0].price;
    const last = chartData.points[chartData.points.length - 1].price;
    if (first > 0) {
      changePct = ((last - first) / first) * 100;
    }
  }

  const payload: ChartApiResponse = {
    token: tokenMeta,
    range,
    points: chartData.points,
    changePct,
    spotPriceUsd: livePrice.priceUsd,
    liquidityUsd: livePrice.liquidityUsd,
    pools: livePrice.pools,
    source: chartData.source,
    updatedAt: Date.now(),
  };

  const cacheControl =
    chartData.points.length >= 2
      ? "s-maxage=45, stale-while-revalidate=120"
      : "no-store";

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": cacheControl,
    },
  });
}
