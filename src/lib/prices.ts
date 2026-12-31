import { isAddress } from "viem";
import { isNativeAddress, WOKB_ADDRESS } from "./constants";

export type PriceSource = "dexpaprika" | "defillama" | "unpriced";

export interface TokenPrice {
  address: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  pools: number | null;
  source: PriceSource;
}

interface CacheEntry {
  value: Omit<TokenPrice, "address">;
  expiresAt: number;
}

const PRICE_TTL_MS = 30_000;
const priceCache = new Map<string, CacheEntry>();

function toFinitePositive(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
  if (typeof val === "string") {
    const parsed = Number(val);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function toFiniteNonNegInt(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
    return Math.floor(val);
  }
  return null;
}

async function fetchFromDexPaprika(
  lookupAddress: string
): Promise<Omit<TokenPrice, "address"> | null> {
  try {
    const url = `https://api.dexpaprika.com/networks/x_layer/tokens/${lookupAddress.toLowerCase()}`;
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      summary?: {
        price_usd?: number | string;
        liquidity_usd?: number | string;
        pools?: number;
      };
    };
    const priceUsd = toFinitePositive(data?.summary?.price_usd);
    if (priceUsd === null) return null;
    const liquidityUsd = toFinitePositive(data?.summary?.liquidity_usd);
    const pools = toFiniteNonNegInt(data?.summary?.pools);
    return {
      priceUsd,
      liquidityUsd,
      pools,
      source: "dexpaprika",
    };
  } catch {
    return null;
  }
}

async function fetchFromDefiLlama(
  lookupAddress: string
): Promise<Omit<TokenPrice, "address"> | null> {
  try {
    const lower = lookupAddress.toLowerCase();
    const key = `xlayer:${lower}`;
    const url = `https://coins.llama.fi/prices/current/${key}`;
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      coins?: Record<string, { price?: number }>;
    };
    const coin = data?.coins?.[key] ?? data?.coins?.[`xlayer:${lookupAddress}`];
    const priceUsd = toFinitePositive(coin?.price);
    if (priceUsd === null) return null;
    return {
      priceUsd,
      liquidityUsd: null,
      pools: null,
      source: "defillama",
    };
  } catch {
    return null;
  }
}

async function resolveSingleLookup(
  lookupLower: string
): Promise<Omit<TokenPrice, "address">> {
  const now = Date.now();
  const cached = priceCache.get(lookupLower);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  let resolved = await fetchFromDexPaprika(lookupLower);
  if (!resolved) {
    resolved = await fetchFromDefiLlama(lookupLower);
  }
  const finalValue: Omit<TokenPrice, "address"> = resolved ?? {
    priceUsd: null,
    liquidityUsd: null,
    pools: null,
    source: "unpriced",
  };

  priceCache.set(lookupLower, {
    value: finalValue,
    expiresAt: now + PRICE_TTL_MS,
  });

  return finalValue;
}

export async function fetchTokenPrice(address: string): Promise<TokenPrice> {
  const normalized = address.toLowerCase();
  if (!isAddress(address)) {
    return {
      address: normalized,
      priceUsd: null,
      liquidityUsd: null,
      pools: null,
      source: "unpriced",
    };
  }
  const lookupLower = isNativeAddress(normalized)
    ? WOKB_ADDRESS.toLowerCase()
    : normalized;
  const result = await resolveSingleLookup(lookupLower);
  return {
    address: normalized,
    ...result,
  };
}

export async function fetchTokenPrices(
  addresses: string[]
): Promise<Record<string, TokenPrice>> {
  const uniqueRequested = Array.from(
    new Set(addresses.filter((a) => isAddress(a)).map((a) => a.toLowerCase()))
  );

  // Deduplicate underlying lookup addresses (e.g. native OKB + WOKB hit one upstream call).
  const lookupMap = new Map<string, string>();
  const uniqueLookups = new Set<string>();
  for (const addr of uniqueRequested) {
    const lookup = isNativeAddress(addr) ? WOKB_ADDRESS.toLowerCase() : addr;
    lookupMap.set(addr, lookup);
    uniqueLookups.add(lookup);
  }

  const lookupResults = new Map<string, Omit<TokenPrice, "address">>();
  await Promise.all(
    Array.from(uniqueLookups).map(async (lookup) => {
      const value = await resolveSingleLookup(lookup);
      lookupResults.set(lookup, value);
    })
  );

  const output: Record<string, TokenPrice> = {};
  for (const addr of uniqueRequested) {
    const lookup = lookupMap.get(addr)!;
    const value = lookupResults.get(lookup) ?? {
      priceUsd: null,
      liquidityUsd: null,
      pools: null,
      source: "unpriced" as const,
    };
    output[addr] = {
      address: addr,
      ...value,
    };
  }
  return output;
}
