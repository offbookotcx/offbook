import { formatUnits, parseUnits } from "viem";
import { BPS_DENOMINATOR, FEE_BPS } from "./constants";

export function truncateAddress(address: string, start = 6, end = 4): string {
  if (!address || address.length <= start + end + 3) return address;
  return `${address.slice(0, start)}...${address.slice(-end)}`;
}

export function formatTokenAmount(
  raw: string | bigint,
  decimals: number,
  maxFractionDigits?: number
): string {
  const value = typeof raw === "bigint" ? raw : BigInt(raw || "0");
  if (value === 0n) return "0";
  const formatted = formatUnits(value, decimals);
  const num = Number(formatted);
  if (!Number.isFinite(num)) return formatted;

  const abs = Math.abs(num);
  let digits = maxFractionDigits;
  if (digits === undefined) {
    if (abs >= 10_000) digits = 2;
    else if (abs >= 100) digits = 3;
    else if (abs >= 1) digits = 4;
    else if (abs >= 0.01) digits = 5;
    else if (abs >= 0.0001) digits = 6;
    else digits = 8;
  }

  if (abs > 0 && abs < Math.pow(10, -digits)) {
    return `< ${Math.pow(10, -digits).toFixed(digits)}`;
  }

  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(num);
}

export function formatUsd(value: number | null, compact = false): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (compact) {
    if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `$${(value / 1_000).toFixed(1)}K`;
  }
  if (abs >= 1) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }
  return formatUnitPrice(value);
}

export function formatUnitPrice(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return "—";
  if (value >= 1_000) {
    return `$${new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value)}`;
  }
  if (value >= 1) {
    return `$${new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(value)}`;
  }
  if (value >= 0.01) {
    return `$${value.toFixed(4)}`;
  }
  if (value >= 0.0001) {
    return `$${value.toFixed(6)}`;
  }
  if (value >= 0.000001) {
    return `$${value.toFixed(8)}`;
  }
  return `$${value.toPrecision(4)}`;
}

export function formatQuoteRatio(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return "—";
  if (value >= 1_000) {
    return new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  }
  if (value >= 1) {
    return new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    }).format(value);
  }
  if (value >= 0.0001) {
    return value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  }
  return value.toPrecision(4);
}

export function formatSpreadLabel(spreadPct: number | null): string {
  if (spreadPct === null || !Number.isFinite(spreadPct)) {
    return "UNPRICED ON DEX";
  }
  const rounded = Math.round(spreadPct * 10) / 10;
  if (Object.is(rounded, -0) || rounded === 0) {
    return "0.0% VS DEX";
  }
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded.toFixed(1)}% VS DEX`;
}

export function formatCountdown(expirySec: number, nowSec?: number): string {
  const now = nowSec ?? Math.floor(Date.now() / 1000);
  const diff = expirySec - now;
  if (diff <= 0) return "EXPIRED";
  const days = Math.floor(diff / 86_400);
  const hours = Math.floor((diff % 86_400) / 3_600);
  const mins = Math.floor((diff % 3_600) / 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return "< 1m";
}

export function parseTokenUnitsSafe(
  input: string,
  decimals: number
): bigint | null {
  const cleaned = input.trim().replace(/,/g, "");
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  try {
    const parsed = parseUnits(cleaned, decimals);
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

export function computePreviewFillMath(
  fillSellAmount: bigint,
  initialBuyAmount: bigint,
  initialSellAmount: bigint
): { buyRequired: bigint; feeAmount: bigint; makerProceeds: bigint } {
  if (fillSellAmount <= 0n || initialBuyAmount <= 0n || initialSellAmount <= 0n) {
    return { buyRequired: 0n, feeAmount: 0n, makerProceeds: 0n };
  }
  // Exact BigInt mirror of OpenZeppelin Math.mulDiv(..., Math.Rounding.Ceil)
  const numerator = fillSellAmount * initialBuyAmount;
  const buyRequired = (numerator + initialSellAmount - 1n) / initialSellAmount;
  const feeAmount = (buyRequired * BigInt(FEE_BPS)) / BigInt(BPS_DENOMINATOR);
  const makerProceeds = buyRequired - feeAmount;
  return { buyRequired, feeAmount, makerProceeds };
}

export function formatDecimalInput(value: number, decimals: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  const cap = Math.min(decimals, value >= 100 ? 4 : value >= 1 ? 6 : 8);
  return value.toFixed(cap).replace(/\.?0+$/, "");
}
