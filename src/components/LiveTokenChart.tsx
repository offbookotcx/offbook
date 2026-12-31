"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import type { ChartApiResponse, ChartPoint, ChartRange } from "@/app/api/chart/route";
import { explorerAddressUrl, isNativeAddress } from "@/lib/constants";
import {
  formatSpreadLabel,
  formatUnitPrice,
  formatUsd,
  truncateAddress,
} from "@/lib/format";
import { CHART_QUICK_TOKENS } from "@/lib/tokens";
import { SpreadBadge } from "./Badges";
import { SpotlightCard } from "./SpotlightCard";
import { TokenAvatar } from "./TokenAvatar";

export interface OtcChartOverlay {
  priceUsd: number;
  spreadPct: number | null;
  label?: string;
}

interface LiveTokenChartProps {
  tokenAddress: string;
  otcOverlay?: OtcChartOverlay | null;
  onSelectQuickToken?: (address: string) => void;
  showQuickTabs?: boolean;
  subtitle?: string;
}

const RANGES: ChartRange[] = ["24H", "7D", "30D"];

function formatHoverTime(tsSec: number, range: ChartRange): string {
  const d = new Date(tsSec * 1000);
  if (range === "24H") {
    return d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: range === "7D" ? "2-digit" : undefined,
    hour12: false,
  });
}

export function LiveTokenChart({
  tokenAddress,
  otcOverlay = null,
  onSelectQuickToken,
  showQuickTabs = true,
  subtitle,
}: LiveTokenChartProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [range, setRange] = useState<ChartRange>("24H");
  const [data, setData] = useState<ChartApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [canvasWidth, setCanvasWidth] = useState<number>(520);

  const fetchChart = useCallback(async (addr: string, r: ChartRange) => {
    setLoading(true);
    setHoverIdx(null);
    try {
      const res = await fetch(
        `/api/chart?token=${encodeURIComponent(addr)}&range=${r}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const json = (await res.json()) as ChartApiResponse;
        setData(json);
      }
    } catch {
      // Preserve last valid chart or empty state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchChart(tokenAddress, range);
  }, [tokenAddress, range, fetchChart]);

  // Responsive ResizeObserver for crisp DPR canvas rendering
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setCanvasWidth(Math.floor(w));
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  const points: ChartPoint[] = useMemo(() => data?.points ?? [], [data]);
  const canvasHeight = 250;

  // Draw smooth DPR-scaled HTML5 canvas line + translucent orchid-violet area + dashed OTC price overlay
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(canvasWidth, 260);
    const height = canvasHeight;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (points.length < 2) return;

    const padLeft = 10;
    const padRight = 10;
    const padTop = 22;
    const padBottom = 22;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    let minP = Infinity;
    let maxP = -Infinity;
    for (const pt of points) {
      if (pt.price < minP) minP = pt.price;
      if (pt.price > maxP) maxP = pt.price;
    }

    // Include OTC price line in domain if within sensible visual proximity (<= 65% away)
    const otcPrice = otcOverlay?.priceUsd ?? null;
    const includeOtcInDomain =
      otcPrice !== null &&
      Number.isFinite(otcPrice) &&
      otcPrice > 0 &&
      otcPrice >= minP * 0.35 &&
      otcPrice <= maxP * 1.65;

    if (includeOtcInDomain && otcPrice !== null) {
      minP = Math.min(minP, otcPrice);
      maxP = Math.max(maxP, otcPrice);
    }

    const span = maxP - minP || maxP * 0.02 || 1;
    const yMin = minP - span * 0.14;
    const yMax = maxP + span * 0.16;

    const getX = (i: number) =>
      padLeft + (i / Math.max(points.length - 1, 1)) * plotW;
    const getY = (price: number) =>
      padTop + (1 - (price - yMin) / Math.max(yMax - yMin, 1e-12)) * plotH;

    // Subtle horizontal guide hairlines
    ctx.strokeStyle = "rgba(11, 11, 15, 0.06)";
    ctx.lineWidth = 1;
    for (let g = 0; g <= 3; g++) {
      const gy = padTop + (g / 3) * plotH;
      ctx.beginPath();
      ctx.moveTo(padLeft, gy);
      ctx.lineTo(width - padRight, gy);
      ctx.stroke();
    }

    // Area gradient under curve
    const areaGrad = ctx.createLinearGradient(0, padTop, 0, height - padBottom);
    areaGrad.addColorStop(0, "rgba(124, 58, 237, 0.24)");
    areaGrad.addColorStop(0.55, "rgba(217, 70, 239, 0.09)");
    areaGrad.addColorStop(1, "rgba(236, 72, 153, 0.0)");

    ctx.beginPath();
    ctx.moveTo(getX(0), getY(points[0].price));
    for (let i = 1; i < points.length; i++) {
      const prevX = getX(i - 1);
      const prevY = getY(points[i - 1].price);
      const currX = getX(i);
      const currY = getY(points[i].price);
      const midX = (prevX + currX) / 2;
      ctx.quadraticCurveTo(prevX, prevY, midX, (prevY + currY) / 2);
    }
    const lastIdx = points.length - 1;
    ctx.lineTo(getX(lastIdx), getY(points[lastIdx].price));
    ctx.lineTo(getX(lastIdx), height - padBottom);
    ctx.lineTo(getX(0), height - padBottom);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Smooth stroke line
    const strokeGrad = ctx.createLinearGradient(padLeft, 0, width - padRight, 0);
    strokeGrad.addColorStop(0, "#7C3AED");
    strokeGrad.addColorStop(0.55, "#A855F7");
    strokeGrad.addColorStop(1, "#EC4899");

    ctx.beginPath();
    ctx.moveTo(getX(0), getY(points[0].price));
    for (let i = 1; i < points.length; i++) {
      const prevX = getX(i - 1);
      const prevY = getY(points[i - 1].price);
      const currX = getX(i);
      const currY = getY(points[i].price);
      const midX = (prevX + currX) / 2;
      ctx.quadraticCurveTo(prevX, prevY, midX, (prevY + currY) / 2);
    }
    ctx.lineTo(getX(lastIdx), getY(points[lastIdx].price));
    ctx.strokeStyle = strokeGrad;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    // Latest live spot pulsing anchor dot
    const lastX = getX(lastIdx);
    const lastY = getY(points[lastIdx].price);
    ctx.beginPath();
    ctx.arc(lastX, lastY, 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(236, 72, 153, 0.22)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = "#EC4899";
    ctx.fill();

    // Dashed OTC Price Overlay Line
    if (otcPrice !== null && Number.isFinite(otcPrice) && otcPrice > 0) {
      const rawOtcY = getY(otcPrice);
      const clampedOtcY = Math.max(padTop + 12, Math.min(height - padBottom - 12, rawOtcY));
      const isDiscount = (otcOverlay?.spreadPct ?? 0) <= 0;
      const lineColor = isDiscount ? "#6D28D9" : "#BE185D";
      const pillBg = isDiscount ? "#F3E8FF" : "#FCE7F3";
      const pillBorder = isDiscount ? "#C4B5FD" : "#F9A8D4";

      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(padLeft, clampedOtcY);
      ctx.lineTo(width - padRight, clampedOtcY);
      ctx.stroke();
      ctx.restore();

      const spreadSuffix =
        otcOverlay?.spreadPct !== null && otcOverlay?.spreadPct !== undefined
          ? ` (${formatSpreadLabel(otcOverlay.spreadPct)})`
          : "";
      const tagText = `OTC PRICE · ${formatUnitPrice(otcPrice)}${spreadSuffix}`;
      ctx.font = "600 10.5px var(--font-jetbrains-mono), ui-monospace, monospace";
      const textW = ctx.measureText(tagText).width;
      const pillW = Math.min(textW + 16, plotW - 8);
      const pillH = 20;
      const pillX = padLeft + 6;
      const pillY =
        clampedOtcY - pillH - 5 >= padTop
          ? clampedOtcY - pillH - 5
          : clampedOtcY + 5;

      ctx.fillStyle = pillBg;
      ctx.strokeStyle = pillBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = lineColor;
      ctx.textBaseline = "middle";
      ctx.fillText(tagText, pillX + 8, pillY + pillH / 2 + 0.5, pillW - 14);
    }

    // Interactive Hover Crosshair
    if (hoverIdx !== null && points[hoverIdx]) {
      const hx = getX(hoverIdx);
      const hy = getY(points[hoverIdx].price);

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(11, 11, 15, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, height - padBottom);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = "#7C3AED";
      ctx.stroke();
    }
  }, [points, canvasWidth, hoverIdx, otcOverlay]);

  const handleMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
    if (points.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, (x - 10) / Math.max(rect.width - 20, 1)));
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIdx(idx);
  };

  const activePoint =
    hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const displayPrice =
    activePoint?.price ??
    data?.spotPriceUsd ??
    (points.length > 0 ? points[points.length - 1].price : null);

  const tokenMeta = data?.token;
  const isPositiveChange = (data?.changePct ?? 0) >= 0;

  return (
    <SpotlightCard className="flex flex-col p-5 sm:p-6">
      {/* Quick Coin Switcher Tabs */}
      {showQuickTabs && onSelectQuickToken ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.07] pb-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {CHART_QUICK_TOKENS.map((tok) => {
              const active =
                tokenAddress.toLowerCase() === tok.address.toLowerCase();
              return (
                <button
                  key={tok.address}
                  type="button"
                  onClick={() => onSelectQuickToken(tok.address)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-all active:scale-[0.97] ${
                    active
                      ? "border-[#7C3AED]/45 bg-[#F3E8FF] text-[#6D28D9]"
                      : "border-black/[0.08] bg-white/80 text-[#4B4859] hover:border-[#7C3AED]/25 hover:text-[#0B0B0F]"
                  }`}
                >
                  <TokenAvatar
                    symbol={tok.symbol}
                    address={tok.address}
                    logoURI={tok.logoURI}
                    size="xs"
                  />
                  <span>{tok.symbol}</span>
                </button>
              );
            })}
          </div>

          <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#747085]">
            LIVE X LAYER SPOT
          </span>
        </div>
      ) : null}

      {/* Token Header + Timeframe Pills */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <TokenAvatar
            symbol={tokenMeta?.symbol ?? "OKB"}
            address={tokenAddress}
            logoURI={tokenMeta?.logoURI}
            size="lg"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg font-extrabold tracking-[-0.03em] text-[#0B0B0F]">
                {tokenMeta?.symbol ?? "Loading..."}
              </h3>
              <span className="text-xs font-medium text-[#747085]">
                {tokenMeta?.name ?? "X Layer Asset"}
              </span>
              {!isNativeAddress(tokenAddress) ? (
                <a
                  href={explorerAddressUrl(tokenAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-[11px] text-[#7C3AED] hover:underline"
                >
                  {truncateAddress(tokenAddress, 6, 4)} ↗
                </a>
              ) : null}
            </div>
            {subtitle ? (
              <div className="mt-0.5 font-mono text-[11px] font-medium text-[#6D28D9]">
                {subtitle}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] p-0.5">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`cursor-pointer rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold transition-all ${
                range === r
                  ? "bg-white text-[#0B0B0F] shadow-sm"
                  : "text-[#747085] hover:text-[#0B0B0F]"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Live Price Readout + Change + OTC Badge */}
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="font-display text-3xl font-extrabold tracking-[-0.04em] tabular-nums text-[#0B0B0F]">
              {formatUnitPrice(displayPrice)}
            </span>
            {activePoint ? (
              <span className="font-mono text-xs font-medium text-[#747085]">
                {formatHoverTime(activePoint.timestamp, range)}
              </span>
            ) : data?.changePct !== null && data?.changePct !== undefined ? (
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                  isPositiveChange
                    ? "bg-[#ECFDF5] text-[#047857]"
                    : "bg-[#FCE7F3] text-[#BE185D]"
                }`}
              >
                {isPositiveChange ? "+" : ""}
                {data.changePct.toFixed(2)}% ({range})
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-[#747085]">
            <span>
              LIVE SPOT:{" "}
              <strong className="text-[#0B0B0F]">
                {formatUnitPrice(data?.spotPriceUsd ?? null)}
              </strong>
            </span>
            <span>
              DEX LIQ:{" "}
              <strong className="text-[#0B0B0F]">
                {data?.liquidityUsd ? formatUsd(data.liquidityUsd, true) : "—"}
              </strong>
            </span>
          </div>
        </div>

        {otcOverlay ? (
          <div className="flex flex-col items-end gap-1">
            <SpreadBadge spreadPct={otcOverlay.spreadPct} compact />
            <span className="font-mono text-[11px] font-semibold tabular-nums text-[#6D28D9]">
              {otcOverlay.label || "OTC"}: {formatUnitPrice(otcOverlay.priceUsd)}
            </span>
          </div>
        ) : null}
      </div>

      {/* HTML5 Canvas Plot Area */}
      <div
        ref={wrapRef}
        className="relative mt-4 w-full overflow-hidden rounded-2xl border border-black/[0.06] bg-white/75"
        style={{ height: `${canvasHeight}px` }}
      >
        {loading && points.length === 0 ? (
          <div className="flex h-full items-center justify-center font-mono text-xs text-[#747085]">
            Loading live X Layer price history...
          </div>
        ) : points.length < 2 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <span className="rounded-full border border-black/[0.08] bg-[#F4F3F8] px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#747085]">
              UNINDEXED ON DEFILLAMA CHART
            </span>
            <p className="mt-2.5 text-xs font-medium text-[#4B4859]">
              No historical chart candles exist for this token yet.
              {data?.spotPriceUsd !== null && data?.spotPriceUsd !== undefined
                ? ` Live DEX spot is ${formatUnitPrice(data.spotPriceUsd)}.`
                : " Live DEX spot is also unpriced."}
            </p>
            {otcOverlay ? (
              <div className="mt-3 rounded-full border border-[#DDD6FE] bg-[#F3E8FF] px-3 py-1 font-mono text-xs font-semibold text-[#6D28D9]">
                Fixed OTC Price: {formatUnitPrice(otcOverlay.priceUsd)}
              </div>
            ) : null}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            className="block h-full w-full cursor-crosshair"
            aria-label={`${tokenMeta?.symbol ?? "Token"} live price chart`}
          />
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#747085]">
        <span>
          Source:{" "}
          {data?.source === "defillama"
            ? "DefiLlama History + DexPaprika Spot"
            : "DexPaprika Live Spot"}
        </span>
        <span>Hover chart to inspect historical price vs. fixed OTC ask</span>
      </div>
    </SpotlightCard>
  );
}
