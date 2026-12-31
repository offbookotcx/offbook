import type { Address } from "viem";
import {
  DAI_ADDRESS,
  isNativeAddress,
  NATIVE_TOKEN_ADDRESS,
  USDC_ADDRESS,
  USDG_ADDRESS,
  USDT0_ADDRESS,
  WOKB_ADDRESS,
  XETH_ADDRESS,
  XSOL_ADDRESS,
} from "./constants";

export interface KnownToken {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  logoURI: string | null;
  isNative?: boolean;
}

const OKX_TOKENLIST_URL =
  "https://raw.githubusercontent.com/okx/xlayer-tokenlist/main/xlayer.tokenlist.json";

const TOKENLIST_TTL_MS = 60 * 60 * 1000; // 1 hour

export function normalizeLogoUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("https://okx.com/")) {
    return trimmed.replace("https://okx.com/", "https://www.okx.com/");
  }
  if (trimmed.startsWith("http://okx.com/")) {
    return trimmed.replace("http://okx.com/", "https://www.okx.com/");
  }
  return trimmed;
}

const WOKB_LOGO =
  "https://www.okx.com/cdn/web3/currency/token/small/196-0xe538905cf8410324e03a5a23c1c177a474d59b2b-107?v=1750421945476";

export const BUILTIN_XLAYER_TOKENS: readonly KnownToken[] = [
  {
    address: NATIVE_TOKEN_ADDRESS,
    symbol: "OKB",
    name: "OKB (Native)",
    decimals: 18,
    logoURI: WOKB_LOGO,
    isNative: true,
  },
  {
    address: USDG_ADDRESS,
    symbol: "USDG",
    name: "Global Dollar",
    decimals: 6,
    logoURI:
      "https://www.okx.com/cdn/web3/currency/token/large/196-0x4ae46a509f6b1d9056937ba4500cb143933d2dc8-107/type=default_90_0?v=1759823460266",
  },
  {
    address: WOKB_ADDRESS,
    symbol: "WOKB",
    name: "Wrapped OKB",
    decimals: 18,
    logoURI: WOKB_LOGO,
  },
  {
    address: USDT0_ADDRESS,
    symbol: "USD₮0",
    name: "Tether USD₮0",
    decimals: 6,
    logoURI:
      "https://www.okx.com/cdn/web3/currency/token/large/196-0x779ded0c9e1022225f8e0630b35a9b54be713736-107/type=default_90_0?v=1758597811461",
  },
  {
    address: USDC_ADDRESS,
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    logoURI:
      "https://www.okx.com/cdn/web3/currency/token/large/637-0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b-107/type=default_90_0?v=1756203256814",
  },
  {
    address: DAI_ADDRESS,
    symbol: "DAI",
    name: "Dai Stablecoin",
    decimals: 18,
    logoURI:
      "https://www.okx.com/cdn/web3/currency/token/small/196-0xc5015b9d9161dca7e18e32f6f25c4ad850731fd4-1?v=1744949565136",
  },
  {
    address: XETH_ADDRESS,
    symbol: "xETH",
    name: "OKX Wrapped ETH",
    decimals: 18,
    logoURI:
      "https://static.coinall.ltd/cdn/assets/imgs/984/F7DAB453A54E41668348307090146E36.png",
  },
  {
    address: XSOL_ADDRESS,
    symbol: "xSOL",
    name: "OKX Wrapped SOL",
    decimals: 9,
    logoURI:
      "https://static.coinall.ltd/cdn/assets/imgs/787/817E899F4586412D85B0AB3771E8CCB4.png",
  },
] as const;

export const CHART_QUICK_TOKENS: readonly KnownToken[] = [
  BUILTIN_XLAYER_TOKENS[0], // OKB
  BUILTIN_XLAYER_TOKENS[1], // USDG
  BUILTIN_XLAYER_TOKENS[6], // xETH
  BUILTIN_XLAYER_TOKENS[7], // xSOL
] as const;

const BUILTIN_MAP = new Map<string, KnownToken>(
  BUILTIN_XLAYER_TOKENS.map((t) => [t.address.toLowerCase(), t])
);

export function getBuiltinToken(address: string): KnownToken | undefined {
  return BUILTIN_MAP.get(address.toLowerCase());
}

export function getBuiltinLogoURI(address: string): string | null {
  return BUILTIN_MAP.get(address.toLowerCase())?.logoURI ?? null;
}

interface TokenListCache {
  map: Map<string, KnownToken>;
  expiresAt: number;
}

let tokenListCache: TokenListCache | null = null;

export async function getXLayerTokenListMap(): Promise<Map<string, KnownToken>> {
  const now = Date.now();
  if (tokenListCache && tokenListCache.expiresAt > now) {
    return tokenListCache.map;
  }

  const merged = new Map<string, KnownToken>(BUILTIN_MAP);
  try {
    const res = await fetch(OKX_TOKENLIST_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        tokens?: Array<{
          address?: string;
          symbol?: string;
          name?: string;
          decimals?: number;
          logoURI?: string;
        }>;
      };
      for (const tok of data.tokens ?? []) {
        if (!tok.address || !tok.symbol) continue;
        const lower = tok.address.toLowerCase();
        const existing = merged.get(lower);
        const normalizedLogo = normalizeLogoUrl(tok.logoURI);
        if (existing) {
          if (!existing.logoURI && normalizedLogo) {
            merged.set(lower, { ...existing, logoURI: normalizedLogo });
          }
        } else {
          merged.set(lower, {
            address: tok.address as Address,
            symbol: tok.symbol,
            name: tok.name || tok.symbol,
            decimals: typeof tok.decimals === "number" ? tok.decimals : 18,
            logoURI: normalizedLogo,
            isNative: isNativeAddress(lower),
          });
        }
      }
    }
  } catch {
    // Keep built-in tokens if GitHub tokenlist is unreachable
  }

  tokenListCache = {
    map: merged,
    expiresAt: now + TOKENLIST_TTL_MS,
  };
  return merged;
}

export async function resolveTokenFromList(
  address: string
): Promise<KnownToken | undefined> {
  const lower = address.toLowerCase();
  const builtin = BUILTIN_MAP.get(lower);
  if (builtin) return builtin;
  const list = await getXLayerTokenListMap();
  return list.get(lower);
}
