"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ESCROW_ADDRESS,
  explorerAddressUrl,
  NATIVE_TOKEN_ADDRESS,
  USDG_ADDRESS,
  WOKB_ADDRESS,
} from "@/lib/constants";
import {
  formatDecimalInput,
  formatQuoteRatio,
  formatSpreadLabel,
  formatUnitPrice,
  formatUsd,
  truncateAddress,
} from "@/lib/format";
import type { TokenPrice } from "@/lib/prices";
import { getBuiltinLogoURI } from "@/lib/tokens";
import { SpotlightCard } from "./SpotlightCard";
import { TokenAvatar } from "./TokenAvatar";

gsap.registerPlugin(ScrollTrigger);

export type SimulatorTokenKey = "OKB" | "WOKB" | "USDG";
export type SimulatorDiscountKey = "-10" | "-5" | "-2" | "0";

export interface DealPrefillPayload {
  sellAddress: string;
  buyAddress: string;
  sellAmount: string;
  pricePreset: SimulatorDiscountKey;
  nonce: number;
}

const SIM_TOKENS: Array<{
  key: SimulatorTokenKey;
  symbol: string;
  address: string;
  decimals: number;
  isNative: boolean;
}> = [
  {
    key: "OKB",
    symbol: "OKB",
    address: NATIVE_TOKEN_ADDRESS,
    decimals: 18,
    isNative: true,
  },
  {
    key: "WOKB",
    symbol: "WOKB",
    address: WOKB_ADDRESS,
    decimals: 18,
    isNative: false,
  },
  {
    key: "USDG",
    symbol: "USDG",
    address: USDG_ADDRESS,
    decimals: 6,
    isNative: false,
  },
];

const SIZE_CHIPS = [5_000, 25_000, 100_000, 250_000];

const DISCOUNTS: Array<{
  key: SimulatorDiscountKey;
  label: string;
  pct: number;
}> = [
  { key: "-10", label: "-10%", pct: -10 },
  { key: "-5", label: "-5%", pct: -5 },
  { key: "-2", label: "-2%", pct: -2 },
  { key: "0", label: "Spot", pct: 0 },
];

export function PayoffShowcase({
  initialPrices,
  onApplyPreset,
}: {
  initialPrices: Record<string, TokenPrice>;
  onApplyPreset: (payload: DealPrefillPayload) => void;
}) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);

  const [prices, setPrices] =
    useState<Record<string, TokenPrice>>(initialPrices);
  const [selectedToken, setSelectedToken] = useState<SimulatorTokenKey>("OKB");
  const [sizeUsd, setSizeUsd] = useState<number>(25_000);
  const [discountKey, setDiscountKey] = useState<SimulatorDiscountKey>("-5");
  const [tilt, setTilt] = useState<{
    rx: number;
    ry: number;
    gx: number;
    gy: number;
  }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 35,
  });

  useEffect(() => {
    const okbPrice = prices[NATIVE_TOKEN_ADDRESS.toLowerCase()]?.priceUsd;
    const usdgPrice = prices[USDG_ADDRESS.toLowerCase()]?.priceUsd;
    if (okbPrice && usdgPrice) return;

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/prices?tokens=${NATIVE_TOKEN_ADDRESS},${WOKB_ADDRESS},${USDG_ADDRESS}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          prices?: Record<string, TokenPrice>;
        };
        if (!cancelled && data.prices) {
          setPrices(data.prices);
        }
      } catch {
        // Keep existing state
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [prices]);

  useEffect(() => {
    const container = sectionRef.current;
    if (!container) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      gsap.from("[data-reveal='payoff-head']", {
        y: 26,
        opacity: 0,
        duration: 0.72,
        ease: "power3.out",
        scrollTrigger: {
          trigger: "[data-reveal='payoff-head']",
          start: "top 88%",
          once: true,
        },
      });

      gsap.from("[data-reveal='payoff-split']", {
        y: 30,
        opacity: 0,
        duration: 0.76,
        stagger: 0.12,
        ease: "power3.out",
        scrollTrigger: {
          trigger: "[data-reveal='payoff-split-wrap']",
          start: "top 86%",
          once: true,
        },
      });

      gsap.to("[data-parallax='ticket']", {
        y: -16,
        ease: "none",
        scrollTrigger: {
          trigger: "[data-reveal='payoff-split-wrap']",
          start: "top bottom",
          end: "bottom top",
          scrub: 0.8,
        },
      });

      gsap.from("[data-reveal='bento-card']", {
        y: 28,
        opacity: 0,
        duration: 0.72,
        stagger: 0.1,
        ease: "power3.out",
        scrollTrigger: {
          trigger: "[data-reveal='bento-grid']",
          start: "top 86%",
          once: true,
        },
      });
    }, container);

    return () => ctx.revert();
  }, []);

  const sellTokenObj =
    SIM_TOKENS.find((t) => t.key === selectedToken) ?? SIM_TOKENS[0];
  const quoteTokenObj =
    selectedToken === "USDG" ? SIM_TOKENS[0] : SIM_TOKENS[2];

  const sellPriceObj = prices[sellTokenObj.address.toLowerCase()];
  const quotePriceObj = prices[quoteTokenObj.address.toLowerCase()];

  const sellSpotUsd = sellPriceObj?.priceUsd ?? null;
  const quoteSpotUsd = quotePriceObj?.priceUsd ?? null;
  const dexLiquidityUsd = sellPriceObj?.liquidityUsd ?? null;

  const discountPct =
    DISCOUNTS.find((d) => d.key === discountKey)?.pct ?? -5;

  const computed = useMemo(() => {
    const sellQty =
      sellSpotUsd && sellSpotUsd > 0 ? sizeUsd / sellSpotUsd : null;
    const askUsd = sizeUsd * (1 + discountPct / 100);
    const askQty =
      quoteSpotUsd && quoteSpotUsd > 0 ? askUsd / quoteSpotUsd : null;
    const otcUnitUsd =
      sellSpotUsd && sellSpotUsd > 0
        ? sellSpotUsd * (1 + discountPct / 100)
        : null;
    const otcUnitInQuote =
      sellQty && sellQty > 0 && askQty && askQty > 0 ? askQty / sellQty : null;
    const sizeVsLiqPct =
      dexLiquidityUsd && dexLiquidityUsd > 0
        ? (sizeUsd / dexLiquidityUsd) * 100
        : null;
    const makerReceivesQuote = askQty !== null ? askQty * 0.995 : null;

    return {
      sellQty,
      askUsd,
      askQty,
      otcUnitUsd,
      otcUnitInQuote,
      sizeVsLiqPct,
      makerReceivesQuote,
    };
  }, [sizeUsd, sellSpotUsd, quoteSpotUsd, discountPct, dexLiquidityUsd]);

  const handleCardMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = tiltRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 8,
      ry: (px - 0.5) * 10,
      gx: px * 100,
      gy: py * 100,
    });
  };

  const handleCardMouseLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 35 });
  };

  const handleApplyToForm = () => {
    const sellAmount =
      computed.sellQty !== null
        ? formatDecimalInput(computed.sellQty, sellTokenObj.decimals)
        : "";
    onApplyPreset({
      sellAddress: sellTokenObj.address,
      buyAddress: quoteTokenObj.address,
      sellAmount,
      pricePreset: discountKey,
      nonce: Date.now(),
    });
  };

  const formatQty = (qty: number | null) => {
    if (qty === null || !Number.isFinite(qty)) return "—";
    if (qty >= 10_000) {
      return new Intl.NumberFormat("en-US", {
        maximumFractionDigits: 2,
      }).format(qty);
    }
    if (qty >= 100) {
      return new Intl.NumberFormat("en-US", {
        maximumFractionDigits: 3,
      }).format(qty);
    }
    return new Intl.NumberFormat("en-US", {
      maximumFractionDigits: 4,
    }).format(qty);
  };

  const liqBarWidth =
    computed.sizeVsLiqPct !== null
      ? Math.min(100, Math.max(2, computed.sizeVsLiqPct * 4))
      : 0;

  return (
    <div
      ref={sectionRef}
      className="mt-14 space-y-14 border-t border-black/[0.08] pt-12 pb-16"
    >
      {/* Section A: Interactive Deal Slip & X Card Preview */}
      <section className="space-y-6">
        <div
          data-reveal="payoff-head"
          className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#DDD6FE] bg-white/85 px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-[#6D28D9]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
              INTERACTIVE PREVIEW · LIVE X LAYER SPOT
            </div>
            <h2 className="font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.04em] text-[#0B0B0F] sm:text-4xl lg:text-[2.85rem]">
              What you mint in one click.
            </h2>
            <p className="max-w-2xl text-sm font-medium text-[#4B4859] sm:text-base">
              Simulate any block size against live X Layer DEX liquidity—no
              wallet required. Every posted deal generates an atomic settlement
              ticket and shareable X/Telegram slip.
            </p>
          </div>
          <div className="font-mono text-xs text-[#747085]">
            {sellSpotUsd !== null ? (
              <span>
                Live {sellTokenObj.symbol}:{" "}
                <span className="font-bold text-[#0B0B0F]">
                  {formatUnitPrice(sellSpotUsd)}
                </span>{" "}
                {dexLiquidityUsd !== null
                  ? `· DEX Liq ${formatUsd(dexLiquidityUsd, true)}`
                  : ""}
              </span>
            ) : (
              <span>Live DEX feed syncing...</span>
            )}
          </div>
        </div>

        <div
          data-reveal="payoff-split-wrap"
          className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12"
        >
          {/* Left: Interactive Simulator Controls */}
          <SpotlightCard
            data-reveal="payoff-split"
            className="flex flex-col justify-between p-5 sm:p-7 lg:col-span-5"
          >
            <div className="space-y-6">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#4B4859]">
                  <span>Sell Asset (X Layer 196)</span>
                  <span className="font-mono text-[11px] text-[#747085]">
                    Quote: {quoteTokenObj.symbol}
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  {SIM_TOKENS.map((t) => {
                    const active = selectedToken === t.key;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setSelectedToken(t.key)}
                        className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border py-2.5 text-sm font-bold tracking-[-0.015em] transition-all active:scale-[0.975] ${
                          active
                            ? "border-[#7C3AED]/55 bg-[#F3E8FF] text-[#6D28D9]"
                            : "border-black/[0.08] bg-white/85 text-[#4B4859] hover:border-[#7C3AED]/30 hover:text-[#0B0B0F]"
                        }`}
                      >
                        <TokenAvatar
                          symbol={t.symbol}
                          address={t.address}
                          logoURI={getBuiltinLogoURI(t.address)}
                          size="xs"
                        />
                        {t.symbol}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-[#4B4859]">
                    Block Size (USD Value)
                  </span>
                  <span className="font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#0B0B0F]">
                    {formatUsd(sizeUsd)}
                  </span>
                </div>
                <div className="mt-3">
                  <input
                    type="range"
                    min={1_000}
                    max={250_000}
                    step={1_000}
                    value={sizeUsd}
                    onChange={(e) => setSizeUsd(Number(e.target.value))}
                    aria-label="Simulated OTC Block Size in USD"
                    className="desk-slider"
                  />
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {SIZE_CHIPS.map((amt) => {
                    const active = sizeUsd === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setSizeUsd(amt)}
                        className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                          active
                            ? "border-[#7C3AED]/50 bg-[#F3E8FF] text-[#6D28D9]"
                            : "border-black/[0.08] bg-white/80 text-[#4B4859] hover:text-[#0B0B0F]"
                        }`}
                      >
                        {formatUsd(amt, true)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#4B4859]">
                  <span>Fixed Spread vs. DEX Spot</span>
                  <span className="font-mono text-[11px] font-semibold text-[#6D28D9]">
                    {formatSpreadLabel(discountPct)}
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-4 gap-2">
                  {DISCOUNTS.map((d) => {
                    const active = discountKey === d.key;
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => setDiscountKey(d.key)}
                        className={`cursor-pointer rounded-full border py-2 font-mono text-xs font-semibold tabular-nums transition-all active:scale-[0.975] ${
                          active
                            ? "border-[#7C3AED]/50 bg-[#F3E8FF] text-[#6D28D9]"
                            : "border-black/[0.08] bg-white/80 text-[#4B4859] hover:text-[#0B0B0F]"
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-black/[0.07] bg-[#FAF9FD] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#4B4859]">
                    Size vs. X Layer DEX Depth
                  </span>
                  <span
                    className={`font-mono text-xs font-bold tabular-nums ${
                      computed.sizeVsLiqPct !== null &&
                      computed.sizeVsLiqPct > 10
                        ? "text-[#BE185D]"
                        : "text-[#6D28D9]"
                    }`}
                  >
                    {computed.sizeVsLiqPct !== null
                      ? `${computed.sizeVsLiqPct.toFixed(2)}% of DEX Liq`
                      : "Unpriced on DEX"}
                  </span>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-black/[0.06]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      computed.sizeVsLiqPct !== null &&
                      computed.sizeVsLiqPct > 10
                        ? "bg-gradient-to-r from-[#EC4899] to-[#BE123C]"
                        : "bg-gradient-to-r from-[#7C3AED] to-[#D946EF]"
                    }`}
                    style={{ width: `${liqBarWidth}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#747085]">
                  <span>
                    Indexed DEX Liq:{" "}
                    {dexLiquidityUsd !== null
                      ? formatUsd(dexLiquidityUsd, true)
                      : "—"}
                  </span>
                  <span>OTC Chart Impact: 0.00%</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleApplyToForm}
              className="btn-primary mt-6 w-full cursor-pointer px-5 py-3.5 text-sm"
            >
              Use These Terms in Create Deal →
            </button>
          </SpotlightCard>

          {/* Right: 3D Pointer-Tilting Live Ticket & X Share Card Preview */}
          <div
            data-reveal="payoff-split"
            data-parallax="ticket"
            className="flex flex-col justify-center lg:col-span-7"
            style={{ perspective: "1200px" }}
          >
            <div
              ref={tiltRef}
              onMouseMove={handleCardMouseMove}
              onMouseLeave={handleCardMouseLeave}
              className="relative overflow-hidden rounded-3xl border border-black/[0.09] bg-gradient-to-br from-white/95 via-[#FDF2F8]/92 to-[#F3E8FF]/92 p-6 shadow-[0_28px_72px_-20px_rgba(124,58,237,0.25),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-2xl transition-transform duration-200 ease-out sm:p-8"
              style={{
                transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                transformStyle: "preserve-3d",
              }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-80"
                style={{
                  background: `radial-gradient(520px circle at ${tilt.gx}% ${tilt.gy}%, rgba(124, 58, 237, 0.14), rgba(236, 72, 153, 0.06) 40%, transparent 70%)`,
                }}
              />

              <div className="relative z-10 flex flex-col justify-between gap-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/brand/offbook-logo-horizontal-light.png"
                      alt="Offbook"
                      className="h-6 w-auto object-contain"
                    />
                    <span className="text-black/20">/</span>
                    <span className="font-mono text-xs font-medium text-[#747085]">
                      X LAYER 196
                    </span>
                    <span className="text-black/20">/</span>
                    <span className="font-mono text-xs font-bold text-[#0B0B0F]">
                      PREVIEW SLIP
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-black/[0.08] bg-white/85 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider text-[#4B4859]">
                      PARTIAL OK
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD6FE] bg-[#F3E8FF] px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider text-[#6D28D9]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
                      ATOMIC ESCROW
                    </span>
                  </div>
                </div>

                {/* 2-Sided Trade Ticket Body */}
                <div className="rounded-2xl border border-black/[0.08] bg-white/90 p-5 sm:p-6">
                  <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
                    <div>
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#747085]">
                        SELLING
                      </div>
                      <div className="mt-2 flex items-center gap-2.5">
                        <TokenAvatar
                          symbol={sellTokenObj.symbol}
                          address={sellTokenObj.address}
                          logoURI={getBuiltinLogoURI(sellTokenObj.address)}
                          size="lg"
                        />
                        <div className="font-display text-3xl font-extrabold tracking-[-0.04em] tabular-nums text-[#0B0B0F] sm:text-4xl">
                          {formatQty(computed.sellQty)}{" "}
                          <span className="text-xl font-bold text-[#4B4859]">
                            {sellTokenObj.symbol}
                          </span>
                        </div>
                      </div>
                      <div className="mt-1.5 font-mono text-xs tabular-nums text-[#747085]">
                        Spot Value {formatUsd(sizeUsd)}
                      </div>
                    </div>

                    <div className="hidden font-display text-3xl font-light text-[#7C3AED] sm:block">
                      →
                    </div>

                    <div className="sm:text-right">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#747085]">
                        ASKING
                      </div>
                      <div className="mt-2 flex items-center gap-2.5 sm:justify-end">
                        <div className="font-display text-3xl font-extrabold tracking-[-0.04em] tabular-nums text-[#0B0B0F] sm:text-4xl">
                          {formatQty(computed.askQty)}{" "}
                          <span className="text-xl font-bold text-[#4B4859]">
                            {quoteTokenObj.symbol}
                          </span>
                        </div>
                        <TokenAvatar
                          symbol={quoteTokenObj.symbol}
                          address={quoteTokenObj.address}
                          logoURI={getBuiltinLogoURI(quoteTokenObj.address)}
                          size="lg"
                        />
                      </div>
                      <div className="mt-1.5 font-mono text-xs font-semibold tabular-nums text-[#6D28D9]">
                        Net to Maker: {formatQty(computed.makerReceivesQuote)}{" "}
                        {quoteTokenObj.symbol}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.07] pt-4">
                    <span className="inline-flex items-center rounded-full border border-[#DDD6FE] bg-[#F3E8FF] px-3.5 py-1.5 font-mono text-xs font-bold tracking-wider text-[#6D28D9]">
                      {formatSpreadLabel(discountPct)}
                    </span>

                    <div className="text-right">
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#747085]">
                        OTC UNIT PRICE
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#0B0B0F]">
                        {computed.otcUnitUsd !== null
                          ? `${formatUnitPrice(computed.otcUnitUsd)} / ${sellTokenObj.symbol}`
                          : "—"}
                        {computed.otcUnitInQuote !== null ? (
                          <span className="ml-2 text-xs font-normal text-[#747085]">
                            ({formatQuoteRatio(computed.otcUnitInQuote)}{" "}
                            {quoteTokenObj.symbol})
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.08] pt-4 font-mono text-[11px] text-[#4B4859]">
                  <span>
                    SELL CA:{" "}
                    <span className="font-bold text-[#0B0B0F]">
                      {sellTokenObj.isNative
                        ? "NATIVE OKB"
                        : truncateAddress(sellTokenObj.address, 6, 4)}
                    </span>
                  </span>
                  <span>
                    OUTPUT:{" "}
                    <span className="font-bold text-[#6D28D9]">/deal/[id]</span>{" "}
                    + 1200×630 X/TG OG CARD
                  </span>
                  <span>0.50% FILL FEE · 0% CREATE/CANCEL</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section B: 3-Card Full-Width Bento Grid */}
      <section className="space-y-6">
        <div className="space-y-1.5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7C3AED]">
            EXECUTION ARCHITECTURE
          </span>
          <h2 className="font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.04em] text-[#0B0B0F] sm:text-4xl lg:text-[2.85rem]">
            Why traders use Offbook over dumping the pool.
          </h2>
        </div>

        <div
          data-reveal="bento-grid"
          className="grid grid-cols-1 gap-5 md:grid-cols-3"
        >
          <SpotlightCard data-reveal="bento-card" className="p-6">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold tracking-wider text-[#7C3AED]">
                01 · ZERO SLIPPAGE
              </span>
              <span className="rounded-full border border-[#DDD6FE] bg-[#F3E8FF] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#6D28D9]">
                FIXED PRICE
              </span>
            </div>
            <h3 className="mt-4 font-display text-xl font-bold tracking-[-0.03em] text-[#0B0B0F]">
              Fixed Price, Zero Slippage
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#4B4859]">
              Lock your exact exit price before a buyer touches your tokens. No
              sandwich bots, no multi-hop routing loss, and zero red candles
              printed on the DEX chart.
            </p>
          </SpotlightCard>

          <SpotlightCard data-reveal="bento-card" className="p-6">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold tracking-wider text-[#7C3AED]">
                02 · DISTRIBUTION
              </span>
              <span className="rounded-full border border-[#FBCFE8] bg-[#FCE7F3] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#BE185D]">
                PUBLIC OR PRIVATE
              </span>
            </div>
            <h3 className="mt-4 font-display text-xl font-bold tracking-[-0.03em] text-[#0B0B0F]">
              Shareable Link + Private Counterparty Mode
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#4B4859]">
              Post publicly to the open X Layer desk or lock a deal to a single{" "}
              <span className="font-mono font-semibold text-[#0B0B0F]">0x</span>{" "}
              buyer address. Every offer mints an instant{" "}
              <span className="font-mono font-semibold text-[#0B0B0F]">
                /deal/[id]
              </span>{" "}
              ticket and live X/Telegram OpenGraph slip.
            </p>
          </SpotlightCard>

          <SpotlightCard data-reveal="bento-card" className="p-6">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold tracking-wider text-[#7C3AED]">
                03 · ZERO ADMIN CUSTODY
              </span>
              <a
                href={explorerAddressUrl(ESCROW_ADDRESS)}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#4B4859] hover:text-[#0B0B0F]"
              >
                {truncateAddress(ESCROW_ADDRESS)} ↗
              </a>
            </div>
            <h3 className="mt-4 font-display text-xl font-bold tracking-[-0.03em] text-[#0B0B0F]">
              Non-Custodial Hybrid PQ Escrow
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#4B4859]">
              Verified on X Layer 196 with optional native{" "}
              <span className="font-mono font-semibold text-[#0B0B0F]">
                ML-DSA-65
              </span>{" "}
              precompile verification. Zero admin sweep keys, 0% create fee,
              instant 100% maker refund on{" "}
              <span className="font-mono font-semibold text-[#0B0B0F]">
                cancelOffer()
              </span>
              , and a flat 0.50% fee on settled fills only.
            </p>
          </SpotlightCard>
        </div>
      </section>
    </div>
  );
}
