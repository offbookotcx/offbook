import { NextRequest, NextResponse } from "next/server";
import { isAddress, type Address } from "viem";
import { isNativeAddress, WOKB_ADDRESS } from "@/lib/constants";
import { resolveTokenMetadataBatch, type TokenMeta } from "@/lib/desk";
import { fetchTokenPrice } from "@/lib/prices";

export const dynamic = "force-dynamic";

export type ChartRange = "24H" | "7D" | "30D";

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
  source: "defillama" | "unindexed";
  updatedAt: number;
}

const RANGE_CONFIG: Record<
  ChartRange,
  { seconds: number; span: number; period: string }
> = {
  "24H": { seconds: 24 * 3600, span: 24, period: "1h" },
  "7D": { seconds: 7 * 86_400, span: 42, period: "4h" },
  "30D": { seconds: 30 * 86_400, span: 30, period: "1d" },
};

const CHART_TTL_MS = 60_000;
const chartCache = new Map<
  string,
  { points: ChartPoint[]; source: "defillama" | "unindexed"; expiresAt: number }
>();

async function fetchDefiLlamaChart(
  lookupLower: string,
  range: ChartRange
): Promise<{ points: ChartPoint[]; source: "defillama" | "unindexed" }> {
  const cacheKey = `${lookupLower}:${range}`;
  const now = Date.now();
  const cached = chartCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { points: cached.points, source: cached.source };
  }

  const cfg = RANGE_CONFIG[range];
  const coinKey = `xlayer:${lookupLower}`;
  const url = `https://coins.llama.fi/chart/${coinKey}?span=${cfg.span}&period=${cfg.period}`;

  let points: ChartPoint[] = [];
  let source: "defillama" | "unindexed" = "unindexed";

  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(7_000),
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        coins?: Record<
          string,
          { prices?: Array<{ timestamp?: number; price?: number }> }
        >;
      };
      const rawPrices = data?.coins?.[coinKey]?.prices ?? [];
      points = rawPrices
        .filter(
          (p): p is { timestamp: number; price: number } =>
            typeof p.timestamp === "number" &&
            Number.isFinite(p.timestamp) &&
            typeof p.price === "number" &&
            Number.isFinite(p.price) &&
            p.price > 0
        )
        .map((p) => ({ timestamp: p.timestamp, price: p.price }))
        .sort((a, b) => a.timestamp - b.timestamp);

      if (points.length > 0) {
        source = "defillama";
      }
    }
  } catch {
    points = [];
    source = "unindexed";
  }

  chartCache.set(cacheKey, {
    points,
    source,
    expiresAt: now + CHART_TTL_MS,
  });

  return { points, source };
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
    fetchDefiLlamaChart(lookupLower, range),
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

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "s-maxage=45, stale-while-revalidate=120",
    },
  });
}
