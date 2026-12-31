import type { OfferStatus } from "@/lib/desk";
import { formatSpreadLabel } from "@/lib/format";
import { QuantumMark } from "./BrandMarks";

export function QuantumBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      title="Hybrid Post-Quantum Settlement Guard (ECDSA + FIPS 204 ML-DSA-65 verified by X Layer precompile 0x786c...0100)"
      className={`inline-flex items-center gap-1 rounded-full border border-[#7C3AED]/40 bg-gradient-to-r from-[#7C3AED]/15 via-[#A855F7]/15 to-[#EC4899]/15 font-mono font-bold tracking-wider text-[#6D28D9] ${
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
        className={`inline-flex items-center rounded-full border border-black/[0.08] bg-[#F4F3F8] font-mono tabular-nums tracking-wider text-[#747085] ${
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
          ? "border-[#DDD6FE] bg-[#F3E8FF] text-[#6D28D9]"
          : "border-[#FBCFE8] bg-[#FCE7F3] text-[#BE185D]"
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
      dot: "bg-[#7C3AED] status-dot-live",
      text: "text-[#6D28D9]",
      border: "border-[#DDD6FE] bg-[#F3E8FF]",
    },
    FILLED: {
      label: "SETTLED",
      dot: "bg-[#059669]",
      text: "text-[#047857]",
      border: "border-[#A7F3D0] bg-[#ECFDF5]",
    },
    CANCELLED: {
      label: "CANCELLED",
      dot: "bg-[#E11D48]",
      text: "text-[#BE123C]",
      border: "border-[#FECDD3] bg-[#FFF1F2]",
    },
    EXPIRED: {
      label: "EXPIRED",
      dot: "bg-[#E11D48]",
      text: "text-[#BE123C]",
      border: "border-[#FECDD3] bg-[#FFF1F2]",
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
      className="inline-flex items-center rounded-full border border-[#FBCFE8] bg-[#FCE7F3] px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#BE185D]"
    >
      SIZE &gt; 10% DEX LIQ
    </span>
  );
}
