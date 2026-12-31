import type { Address } from "viem";

export const XLAYER_CHAIN_ID = 196;

export const ESCROW_ADDRESS = (
  process.env.NEXT_PUBLIC_ESCROW_ADDRESS ||
  "0xb87419eAf34e71027377553c4733f80bDf9b198C"
) as Address;

export const ESCROW_DEPLOY_BLOCK = 79853540n;

export const ML_DSA_65_PRECOMPILE =
  "0x786c617965720000000000000000000000000100" as Address;

export const SLH_DSA_PRECOMPILE =
  "0x786c617965720000000000000000000000000101" as Address;

export const ZERO_BYTES32 =
  "0x0000000000000000000000000000000000000000000000000000000000000000" as `0x${string}`;

export const ML_DSA_65_PK_LEN = 1952;
export const ML_DSA_65_SIG_LEN = 3309;

export const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;

export const XLAYER_RPC_PRIMARY =
  process.env.NEXT_PUBLIC_XLAYER_RPC_URL || "https://rpc.xlayer.tech";

export const XLAYER_RPC_FALLBACK =
  process.env.NEXT_PUBLIC_XLAYER_RPC_FALLBACK || "https://xlayerrpc.okx.com";

export const EXPLORER_BASE_URL = "https://www.oklink.com/xlayer";

export const X_SOCIAL_URL =
  process.env.NEXT_PUBLIC_X_URL?.trim() || "https://x.com/offbook_xlayer";

export const GITHUB_REPO_URL = "https://github.com/offbookotcx/offbook";

export const NATIVE_TOKEN_ADDRESS =
  "0x0000000000000000000000000000000000000000" as Address;

export const WOKB_ADDRESS =
  "0xe538905cf8410324e03A5A23C1c177a474D59b2b" as Address;

export const USDG_ADDRESS =
  "0x4ae46a509F6b1D9056937BA4500cb143933D2dc8" as Address;

export const USDT0_ADDRESS =
  "0x779Ded0c9e1022225f8E0630b35a9b54bE713736" as Address;

export const USDC_ADDRESS =
  "0x74b7F16337b8972027F6196A17a631aC6dE26d22" as Address;

export const DAI_ADDRESS =
  "0xC5015b9d9161Dca7e18e32f6f25C4aD850731Fd4" as Address;

export const XETH_ADDRESS =
  "0xE7B000003A45145decf8a28FC755aD5eC5EA025A" as Address;

export const XSOL_ADDRESS =
  "0x505000008de8748dbd4422ff4687a4fc9beba15b" as Address;

export const FEE_BPS = 50;
export const BPS_DENOMINATOR = 10_000;

export interface CanonicalToken {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  logoURI: string;
  isNative?: boolean;
}

const WOKB_LOGO =
  "https://www.okx.com/cdn/web3/currency/token/small/196-0xe538905cf8410324e03a5a23c1c177a474d59b2b-107?v=1750421945476";

export const CANONICAL_TOKENS: readonly CanonicalToken[] = [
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
] as const;

export const QUOTE_QUICK_TOKENS: readonly CanonicalToken[] = [
  CANONICAL_TOKENS[1], // USDG
  CANONICAL_TOKENS[0], // OKB
  CANONICAL_TOKENS[4], // USDC
  CANONICAL_TOKENS[3], // USD₮0
] as const;

const CANONICAL_BY_LOWER = new Map<string, CanonicalToken>(
  CANONICAL_TOKENS.map((t) => [t.address.toLowerCase(), t])
);

export function getCanonicalToken(address: string): CanonicalToken | undefined {
  return CANONICAL_BY_LOWER.get(address.toLowerCase());
}

export function isNativeAddress(address: string): boolean {
  return address.toLowerCase() === NATIVE_TOKEN_ADDRESS;
}

export function explorerAddressUrl(address: string): string {
  return `${EXPLORER_BASE_URL}/address/${address}`;
}

export function explorerTxUrl(hash: string): string {
  return `${EXPLORER_BASE_URL}/tx/${hash}`;
}
