"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChartApiResponse, ChartPoint } from "@/app/api/chart/route";
import {
  formatSpreadLabel,
  formatUnitPrice,
  formatUsd,
} from "@/lib/format";
import { TokenAvatar } from "./TokenAvatar";

interface FloatingAssetCardProps {
  variant: "sell" | "buy";
  tokenAddress: string;
  symbol: string;
  logoURI?: string | null;
  spotPriceUsd?: number | null;
  liquidityUsd?: number | null;
  balanceLabel?: string | null;
  spreadPct?: number | null;
  isHovered?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  className?: string;
}

export function FloatingAssetCard({
  variant,
  tokenAddress,
  symbol,
  logoURI,
  spotPriceUsd = null,
  liquidityUsd = null,
  balanceLabel = null,
  spreadPct = null,
  isHovered = false,
  onHoverChange,
  className = "",
}: FloatingAssetCardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [chart, setChart] = useState<ChartApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [canvasW, setCanvasW] = useState<number>(224);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const res = await fetch(
          `/api/chart?token=${encodeURIComponent(tokenAddress)}&range=24H`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          if (!cancelled) setChart(null);
          return;
        }
        const json = (await res.json()) as ChartApiResponse;
        if (!cancelled) setChart(json);
      } catch {
        if (!cancelled) setChart(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tokenAddress]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setCanvasW(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const points: ChartPoint[] = useMemo(() => chart?.points ?? [], [chart]);
  const chartHeight = 82;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(canvasW, 180);
    const height = chartHeight;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (points.length < 2) return;

    const padX = 6;
    const padTop = 26;
    const padBottom = 8;
    const plotW = width - padX * 2;
    const plotH = height - padTop - padBottom;

    let minP = Infinity;
    let maxP = -Infinity;
    let peakIdx = 0;

    for (let i = 0; i < points.length; i++) {
      const p = points[i].price;
      if (p < minP) minP = p;
      if (p > maxP) {
        maxP = p;
        peakIdx = i;
      }
    }

    const span = maxP - minP || maxP * 0.015 || 1;
    const yMin = minP - span * 0.14;
    const yMax = maxP + span * 0.18;

    const getX = (i: number) =>
      padX + (i / Math.max(points.length - 1, 1)) * plotW;
    const getY = (price: number) =>
      padTop + (1 - (price - yMin) / Math.max(yMax - yMin, 1e-12)) * plotH;

    // Area fill gradient
    const areaGrad = ctx.createLinearGradient(0, padTop, 0, height);
    if (variant === "sell") {
      areaGrad.addColorStop(0, "rgba(56, 189, 248, 0.34)");
      areaGrad.addColorStop(0.6, "rgba(124, 58, 237, 0.14)");
      areaGrad.addColorStop(1, "rgba(124, 58, 237, 0.0)");
    } else {
      areaGrad.addColorStop(0, "rgba(255, 255, 255, 0.36)");
      areaGrad.addColorStop(0.65, "rgba(255, 255, 255, 0.1)");
      areaGrad.addColorStop(1, "rgba(255, 255, 255, 0.0)");
    }

    ctx.beginPath();
    ctx.moveTo(getX(0), getY(points[0].price));
    for (let i = 1; i < points.length; i++) {
      const prevX = getX(i - 1);
      const prevY = getY(points[i - 1].price);
      const currX = getX(i);
      const currY = getY(points[i].price);
      ctx.quadraticCurveTo(prevX, prevY, (prevX + currX) / 2, (prevY + currY) / 2);
    }
    const lastIdx = points.length - 1;
    ctx.lineTo(getX(lastIdx), getY(points[lastIdx].price));
    ctx.lineTo(getX(lastIdx), height);
    ctx.lineTo(getX(0), height);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Smooth curve stroke
    const lineGrad = ctx.createLinearGradient(padX, 0, width - padX, 0);
    if (variant === "sell") {
      lineGrad.addColorStop(0, "#38BDF8");
      lineGrad.addColorStop(0.55, "#818CF8");
      lineGrad.addColorStop(1, "#C084FC");
    } else {
      lineGrad.addColorStop(0, "rgba(255, 255, 255, 0.72)");
      lineGrad.addColorStop(1, "rgba(255, 255, 255, 1)");
    }

    ctx.beginPath();
    ctx.moveTo(getX(0), getY(points[0].price));
    for (let i = 1; i < points.length; i++) {
      const prevX = getX(i - 1);
      const prevY = getY(points[i - 1].price);
      const currX = getX(i);
      const currY = getY(points[i].price);
      ctx.quadraticCurveTo(prevX, prevY, (prevX + currX) / 2, (prevY + currY) / 2);
    }
    ctx.lineTo(getX(lastIdx), getY(points[lastIdx].price));
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    // Peak highlight dot + floating rounded price pill
    const peakX = getX(peakIdx);
    const peakY = getY(maxP);

    ctx.beginPath();
    ctx.arc(peakX, peakY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = variant === "sell" ? "rgba(56, 189, 248, 0.28)" : "rgba(255, 255, 255, 0.3)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(peakX, peakY, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();

    const pillText = formatUnitPrice(maxP);
    ctx.font = "700 10px var(--font-jetbrains-mono), ui-monospace, monospace";
    const tw = ctx.measureText(pillText).width;
    const pillW = tw + 12;
    const pillH = 18;
    const pillX = Math.max(4, Math.min(width - pillW - 4, peakX - pillW / 2));
    const pillY = Math.max(2, peakY - pillH - 6);

    ctx.fillStyle =
      variant === "sell"
        ? "rgba(255, 255, 255, 0.14)"
        : "rgba(15, 10, 35, 0.42)";
    ctx.strokeStyle =
      variant === "sell"
        ? "rgba(255, 255, 255, 0.26)"
        : "rgba(255, 255, 255, 0.38)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, pillX + 6, pillY + pillH / 2 + 0.5);
  }, [points, canvasW, variant]);

  const effectiveSpot = spotPriceUsd ?? chart?.spotPriceUsd ?? null;
  const effectiveLiq = liquidityUsd ?? chart?.liquidityUsd ?? null;
  const changePct = chart?.changePct ?? null;
  const isUp = (changePct ?? 0) >= 0;

  const surfaceClass =
    variant === "sell"
      ? "bg-gradient-to-br from-[#0D1326] via-[#090D1A] to-[#13112B] border-white/[0.14] shadow-[0_24px_60px_-15px_rgba(15,23,42,0.55)]"
      : "bg-gradient-to-br from-[#9333EA] via-[#C026D3]/90 to-[#1E1B4B] border-white/[0.24] shadow-[0_24px_60px_-15px_rgba(147,51,234,0.48)]";

  return (
    <div
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
      className={`rounded-[24px] border p-4 text-white backdrop-blur-xl transition-[border-color,box-shadow] duration-200 ${surfaceClass} ${
        isHovered
          ? "border-white/40 shadow-[0_28px_72px_-12px_rgba(79,70,229,0.62)]"
          : ""
      } ${className}`}
    >
      {/* Top Token Identity */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <TokenAvatar
            symbol={symbol}
            address={tokenAddress}
            logoURI={logoURI ?? chart?.token.logoURI}
            size="md"
            className="ring-white/25"
          />
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-extrabold tracking-[-0.02em] text-white">
              {symbol}
            </div>
            <div className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-white/65">
              {variant === "sell" ? "SELLING ASSET" : "ASKING ASSET"}
            </div>
          </div>
        </div>

        {variant === "sell" ? (
          changePct !== null ? (
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                isUp
                  ? "bg-[#10B981]/20 text-[#6EE7B7]"
                  : "bg-[#F43F5E]/20 text-[#FDA4AF]"
              }`}
            >
              {isUp ? "+" : ""}
              {changePct.toFixed(1)}%
            </span>
          ) : null
        ) : spreadPct !== null ? (
          <span className="shrink-0 rounded-full border border-white/25 bg-white/15 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-white">
            {formatSpreadLabel(spreadPct)}
          </span>
        ) : null}
      </div>

      {/* Live Price + Sub-Telemetry */}
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <div className="font-display text-2xl font-extrabold tracking-[-0.035em] tabular-nums text-white">
          {formatUnitPrice(effectiveSpot)}
        </div>
        <div className="truncate font-mono text-[10.5px] font-medium tabular-nums text-white/75">
          {variant === "sell"
            ? effectiveLiq !== null
              ? `${formatUsd(effectiveLiq, true)} Liq`
              : "DEX Liq —"
            : balanceLabel
              ? `Bal ${balanceLabel}`
              : effectiveLiq !== null
                ? `${formatUsd(effectiveLiq, true)} Liq`
                : "24H Spot"}
        </div>
      </div>

      {/* Mini 24H Sparkline Canvas */}
      <div ref={wrapRef} className="mt-2.5 w-full" style={{ height: `${chartHeight}px` }}>
        {loading && points.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl bg-white/[0.04] font-mono text-[10px] text-white/50">
            Syncing 24H...
          </div>
        ) : points.length < 2 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-white/10 bg-black/20 px-2 text-center font-mono text-[10px] text-white/65">
            Unindexed on DEX
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            className="block h-full w-full"
            aria-label={`${symbol} 24H sparkline`}
          />
        )}
      </div>
    </div>
  );
}
