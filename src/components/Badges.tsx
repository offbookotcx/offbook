import type { OfferStatus } from "@/lib/desk";
import { formatSpreadLabel } from "@/lib/format";
import { QuantumMark } from "./BrandMarks";

export function QuantumBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      title="Hybrid Post-Quantum Settlement Guard (ECDSA + FIPS 204 ML-DSA-65 verified by X Layer precompile 0x786c...0100)"
      className={`inline-flex items-center gap-1 rounded-full border border-[#A855F7]/45 bg-gradient-to-r from-[#7C3AED]/25 via-[#9333EA]/25 to-[#EC4899]/20 font-mono font-bold tracking-wider text-[#E9D5FF] ${
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]"
      }`}
    >
      <QuantumMark size={compact ? 11 : 12} />
      ML-DSA-65 PQ
    </span>
  );
}

export function SpreadBadge({
  spreadPct,
  compact = false,
}: {
  spreadPct: number | null;
  compact?: boolean;
}) {
  const label = formatSpreadLabel(spreadPct);

  if (spreadPct === null || !Number.isFinite(spreadPct)) {
    return (
      <span
        className={`inline-flex items-center rounded-full border border-white/[0.1] bg-white/[0.05] font-mono tabular-nums tracking-wider text-[#9C96B5] ${
          compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]"
        }`}
      >
        {label}
      </span>
    );
  }

  const isDiscount = spreadPct <= 0;
  return (
    <span
      className={`inline-flex items-center rounded-full border font-mono font-semibold tabular-nums tracking-wider ${
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]"
      } ${
        isDiscount
          ? "border-[#A78BFA]/35 bg-[#7C3AED]/20 text-[#DDD6FE]"
          : "border-[#F472B6]/35 bg-[#EC4899]/18 text-[#FBCFE8]"
      }`}
    >
      {label}
    </span>
  );
}

export function StatusBadge({ status }: { status: OfferStatus }) {
  const config: Record<
    OfferStatus,
    { label: string; dot: string; text: string; border: string }
  > = {
    OPEN: {
      label: "OPEN",
      dot: "bg-[#A78BFA] status-dot-live",
      text: "text-[#DDD6FE]",
      border: "border-[#A78BFA]/35 bg-[#7C3AED]/20",
    },
    FILLED: {
      label: "SETTLED",
      dot: "bg-[#34D399]",
      text: "text-[#6EE7B7]",
      border: "border-[#34D399]/35 bg-[#10B981]/15",
    },
    CANCELLED: {
      label: "CANCELLED",
      dot: "bg-[#FB7185]",
      text: "text-[#FDA4AF]",
      border: "border-[#FB7185]/35 bg-[#F43F5E]/15",
    },
    EXPIRED: {
      label: "EXPIRED",
      dot: "bg-[#FB7185]",
      text: "text-[#FDA4AF]",
      border: "border-[#FB7185]/35 bg-[#F43F5E]/15",
    },
  };

  const c = config[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${c.border} ${c.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
      {c.label}
    </span>
  );
}

export function LiquidityWarningBadge({
  sizeVsLiquidityPct,
}: {
  sizeVsLiquidityPct: number | null;
}) {
  if (sizeVsLiquidityPct === null || sizeVsLiquidityPct <= 10) return null;
  return (
    <span
      title={`Deal size is ${sizeVsLiquidityPct.toFixed(1)}% of live DEX liquidity`}
      className="inline-flex items-center rounded-full border border-[#F472B6]/40 bg-[#EC4899]/18 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#FBCFE8]"
    >
      SIZE &gt; 10% DEX LIQ
    </span>
  );
}
