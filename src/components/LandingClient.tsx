"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import gsap from "gsap";
import {
  ESCROW_ADDRESS,
  explorerAddressUrl,
  GITHUB_REPO_URL,
  ML_DSA_65_PRECOMPILE,
  NATIVE_TOKEN_ADDRESS,
  USDG_ADDRESS,
} from "@/lib/constants";
import type { DeskState, HydratedOffer } from "@/lib/desk";
import {
  formatQuoteRatio,
  formatSpreadLabel,
  formatTokenAmount,
  formatUsd,
  truncateAddress,
} from "@/lib/format";
import type { TokenPrice } from "@/lib/prices";
import type { TokenCaConfig } from "@/lib/token-config";
import { getBuiltinLogoURI } from "@/lib/tokens";
import { QuantumMark } from "./BrandMarks";
import { DeskHeader } from "./DeskHeader";
import { FloatingAssetCard } from "./FloatingAssetCard";
import { SpotlightCard } from "./SpotlightCard";
import { TokenAvatar } from "./TokenAvatar";

const SECURITY_SCAN_URL = `${GITHUB_REPO_URL}/tree/main/security-scan`;

const HERO_LINE_1 = ["Quantum", "OTC", "on", "X", "Layer."];
const HERO_LINE_2 = ["Zero", "chart", "impact."];

const PREVIEW_PRESETS = ["-10%", "-5%", "-2%", "Spot", "Custom"] as const;

function computeRemainingAsk(offer: HydratedOffer): bigint {
  if (offer.status === "OPEN" && BigInt(offer.initialSellAmount) > 0n) {
    return (
      (BigInt(offer.remainingSellAmount) * BigInt(offer.initialBuyAmount) +
        BigInt(offer.initialSellAmount) -
        1n) /
      BigInt(offer.initialSellAmount)
    );
  }
  return BigInt(offer.initialBuyAmount);
}

export function LandingClient({
  initialDesk,
  initialSpotPrices,
  initialTokenCa,
}: {
  initialDesk: DeskState;
  initialSpotPrices: Record<string, TokenPrice>;
  initialTokenCa?: TokenCaConfig;
}) {
  const router = useRouter();
  const heroRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const leftCardRef = useRef<HTMLDivElement>(null);
  const rightCardRef = useRef<HTMLDivElement>(null);
  const [hoveredSatellite, setHoveredSatellite] = useState<
    "sell" | "buy" | null
  >(null);

  const featuredOffer = useMemo(
    () => initialDesk.offers.find((o) => o.status === "OPEN") ?? null,
    [initialDesk.offers]
  );

  const okbPriceObj = initialSpotPrices[NATIVE_TOKEN_ADDRESS.toLowerCase()];
  const usdgPriceObj = initialSpotPrices[USDG_ADDRESS.toLowerCase()];

  // Read-only visual showcase data derived from live SSR state
  const preview = useMemo(() => {
    if (featuredOffer) {
      const askWei = computeRemainingAsk(featuredOffer);
      const sellLabel = formatTokenAmount(
        featuredOffer.remainingSellAmount,
        featuredOffer.sellToken.decimals
      );
      const buyLabel = formatTokenAmount(askWei, featuredOffer.buyToken.decimals);
      const netMakerWei = (askWei * 9950n) / 10000n;
      return {
        sellAddress: featuredOffer.sellToken.address,
        sellSymbol: featuredOffer.sellToken.symbol,
        sellLogo: featuredOffer.sellToken.logoURI,
        sellSpotUsd: featuredOffer.dexSpotUsd,
        sellLiquidityUsd: featuredOffer.dexLiquidityUsd,
        sellAmountLabel: sellLabel,
        sellValueUsd: featuredOffer.dealValueUsd,
        buyAddress: featuredOffer.buyToken.address,
        buySymbol: featuredOffer.buyToken.symbol,
        buyLogo: featuredOffer.buyToken.logoURI,
        buySpotUsd: featuredOffer.quoteSpotUsd,
        buyLiquidityUsd: usdgPriceObj?.liquidityUsd ?? null,
        buyAmountLabel: buyLabel,
        askValueUsd: featuredOffer.dealValueUsd,
        spreadPct: featuredOffer.spreadPct,
        unitRate:
          featuredOffer.otcUnitPriceInQuote !== null
            ? `1 ${featuredOffer.sellToken.symbol} = ${formatQuoteRatio(featuredOffer.otcUnitPriceInQuote)} ${featuredOffer.buyToken.symbol}`
            : "Fixed OTC Terms",
        makerNetLabel: `${formatTokenAmount(netMakerWei, featuredOffer.buyToken.decimals)} ${featuredOffer.buyToken.symbol}`,
        isQuantum: featuredOffer.isQuantumGuarded,
        liveMatchBanner: `LIVE MATCH · Deal #${featuredOffer.id} · ${formatSpreadLabel(featuredOffer.spreadPct)}`,
      };
    }

    const okbSpot = okbPriceObj?.priceUsd ?? 50;
    const usdgSpot = usdgPriceObj?.priceUsd ?? 1;
    const sampleOkb = 250;
    const sampleSpotUsd = sampleOkb * okbSpot;
    const sampleDiscountPct = -5;
    const sampleAskUsd = sampleSpotUsd * (1 + sampleDiscountPct / 100);
    const sampleUsdg = sampleAskUsd / Math.max(usdgSpot, 0.01);
    const sampleNetUsdg = sampleUsdg * 0.995;
    const unitRatio = sampleUsdg / sampleOkb;

    return {
      sellAddress: NATIVE_TOKEN_ADDRESS,
      sellSymbol: "OKB",
      sellLogo: getBuiltinLogoURI(NATIVE_TOKEN_ADDRESS),
      sellSpotUsd: okbPriceObj?.priceUsd ?? null,
      sellLiquidityUsd: okbPriceObj?.liquidityUsd ?? null,
      sellAmountLabel: "250",
      sellValueUsd: okbPriceObj?.priceUsd ? sampleSpotUsd : null,
      buyAddress: USDG_ADDRESS,
      buySymbol: "USDG",
      buyLogo: getBuiltinLogoURI(USDG_ADDRESS),
      buySpotUsd: usdgPriceObj?.priceUsd ?? 1,
      buyLiquidityUsd: usdgPriceObj?.liquidityUsd ?? null,
      buyAmountLabel: new Intl.NumberFormat("en-US", {
        maximumFractionDigits: 2,
      }).format(sampleUsdg),
      askValueUsd: okbPriceObj?.priceUsd ? sampleAskUsd : null,
      spreadPct: sampleDiscountPct,
      unitRate: `1 OKB = ${formatQuoteRatio(unitRatio)} USDG`,
      makerNetLabel: `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(sampleNetUsdg)} USDG`,
      isQuantum: true,
      liveMatchBanner:
        initialDesk.summary.openCount > 0
          ? `${initialDesk.summary.openCount} LIVE ON-CHAIN OFFERS READY IN TERMINAL`
          : "NATIVE ML-DSA-65 QUANTUM GUARD · X LAYER 196 READY",
    };
  }, [featuredOffer, okbPriceObj, usdgPriceObj, initialDesk.summary.openCount]);

  // Staggered Apple-style hero typography reveal
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      gsap.from("[data-hero-word]", {
        yPercent: 105,
        opacity: 0,
        duration: 0.72,
        stagger: 0.055,
        ease: "power4.out",
        clearProps: "transform,opacity",
      });
      gsap.from("[data-hero-sub]", {
        y: 14,
        opacity: 0,
        duration: 0.65,
        delay: 0.2,
        ease: "power3.out",
        clearProps: "transform,opacity",
      });
    }, el);

    return () => ctx.revert();
  }, []);

  // Desktop idle float for the flanking OKB / USDG FloatingAssetCards
  useEffect(() => {
    const stage = stageRef.current;
    const leftEl = leftCardRef.current;
    const rightEl = rightCardRef.current;
    if (!stage || !leftEl || !rightEl) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    if (!isDesktop) return;

    const ctx = gsap.context(() => {
      gsap.set(leftEl, { x: 24, y: 0, scale: 0.94, rotation: 0, opacity: 0.94 });
      gsap.set(rightEl, {
        x: -24,
        y: 0,
        scale: 0.94,
        rotation: 0,
        opacity: 0.94,
      });

      if (!reducedMotion) {
        gsap.to(leftEl, {
          y: "+=6",
          duration: 3.1,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
        gsap.to(rightEl, {
          y: "-=6",
          duration: 3.4,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
      }
    }, stage);

    return () => ctx.revert();
  }, []);

  const handleStageMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !window.matchMedia("(min-width: 1024px)").matches
    ) {
      return;
    }
    const stage = stageRef.current;
    const leftEl = leftCardRef.current;
    const rightEl = rightCardRef.current;
    if (!stage || !leftEl || !rightEl) return;

    const rect = stage.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2;

    gsap.to(leftEl, {
      x: -18 + nx * 8,
      y: 10 + ny * 6,
      scale: 1.03,
      rotation: -1.5 + nx * 0.6,
      opacity: 1,
      duration: 0.55,
      ease: "power3.out",
      overwrite: "auto",
    });

    gsap.to(rightEl, {
      x: 18 + nx * 8,
      y: -10 + ny * 6,
      scale: 1.03,
      rotation: 1.5 + nx * 0.6,
      opacity: 1,
      duration: 0.55,
      ease: "power3.out",
      overwrite: "auto",
    });
  };

  const handleStageMouseLeave = () => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !window.matchMedia("(min-width: 1024px)").matches
    ) {
      return;
    }
    const leftEl = leftCardRef.current;
    const rightEl = rightCardRef.current;
    if (!leftEl || !rightEl) return;

    setHoveredSatellite(null);

    gsap.to(leftEl, {
      x: 24,
      y: 0,
      scale: 0.94,
      rotation: 0,
      opacity: 0.94,
      duration: 0.6,
      ease: "power3.out",
      overwrite: "auto",
    });
    gsap.to(rightEl, {
      x: -24,
      y: 0,
      scale: 0.94,
      rotation: 0,
      opacity: 0.94,
      duration: 0.6,
      ease: "power3.out",
      overwrite: "auto",
    });
  };

  const goTerminal = () => router.push("/terminal");

  return (
    <div className="relative min-h-screen text-[#F6F5FC]">
      <div
        aria-hidden="true"
        className="hero-mesh pointer-events-none absolute inset-x-0 top-0 h-[620px]"
      />

      <DeskHeader initialTokenCa={initialTokenCa} />

      <main className="relative z-10 mx-auto w-full max-w-[1680px] px-4 pt-8 pb-12 sm:px-6 lg:px-10 lg:pt-10">
        {/* SECTION 1 — Iconic Hero Headline (Verbatim from v1) + Non-Functional Showcase Stage */}
        <section ref={heroRef} className="pb-14">
          <div className="mx-auto max-w-5xl text-center">
            <h1 className="font-display text-5xl font-extrabold leading-[1.01] tracking-[-0.045em] text-[#F6F5FC] sm:text-6xl lg:text-[4.65rem] xl:text-[5.25rem]">
              <span className="inline-flex flex-wrap justify-center gap-x-[0.24em]">
                {HERO_LINE_1.map((word, idx) => (
                  <span
                    key={`l1-${idx}`}
                    className="inline-block overflow-hidden pb-1"
                  >
                    <span data-hero-word className="inline-block">
                      {word}
                    </span>
                  </span>
                ))}
              </span>{" "}
              <span className="inline-flex flex-wrap justify-center gap-x-[0.24em] bg-gradient-to-r from-[#A78BFA] via-[#D946EF] to-[#EC4899] bg-clip-text text-transparent">
                {HERO_LINE_2.map((word, idx) => (
                  <span
                    key={`l2-${idx}`}
                    className="inline-block overflow-hidden pb-1"
                  >
                    <span data-hero-word className="inline-block">
                      {word}
                    </span>
                  </span>
                ))}
              </span>
            </h1>
            <p
              data-hero-sub
              className="mx-auto mt-4 max-w-3xl text-base font-medium leading-relaxed text-[#C4BFE0] sm:text-lg lg:text-xl"
            >
              Lock any X Layer token at a fixed USDG or OKB price, guard
              settlements with X Layer&apos;s native FIPS 204 ML-DSA-65
              precompile, and settle atomically in one transaction.
            </p>
          </div>

          {/* Floating Visual Stage Preview (Clean Read-Only Showcase Funneling into /terminal) */}
          <div
            ref={stageRef}
            onMouseMove={handleStageMouseMove}
            onMouseLeave={handleStageMouseLeave}
            className="relative mx-auto mt-6 w-full max-w-[940px] px-1 py-4 sm:px-6 lg:px-16 lg:py-8"
          >
            <div
              aria-hidden="true"
              className="hero-stage-aura pointer-events-none absolute inset-x-8 inset-y-2 rounded-full"
            />

            {/* Flanking Satellite Card 1 — Bottom-Left (Selling Asset) */}
            <div
              ref={leftCardRef}
              onClick={goTerminal}
              className={`hidden cursor-pointer lg:block lg:absolute lg:bottom-5 lg:left-0 lg:w-[265px] ${
                hoveredSatellite === "sell" ? "lg:z-30" : "lg:z-10"
              }`}
            >
              <FloatingAssetCard
                variant="sell"
                tokenAddress={preview.sellAddress}
                symbol={preview.sellSymbol}
                logoURI={preview.sellLogo}
                spotPriceUsd={preview.sellSpotUsd}
                liquidityUsd={preview.sellLiquidityUsd}
                isHovered={hoveredSatellite === "sell"}
                onHoverChange={(h) => setHoveredSatellite(h ? "sell" : null)}
              />
            </div>

            {/* Flanking Satellite Card 2 — Top-Right (Asking Asset) */}
            <div
              ref={rightCardRef}
              onClick={goTerminal}
              className={`hidden cursor-pointer lg:block lg:absolute lg:top-6 lg:right-0 lg:w-[260px] ${
                hoveredSatellite === "buy" ? "lg:z-30" : "lg:z-10"
              }`}
            >
              <FloatingAssetCard
                variant="buy"
                tokenAddress={preview.buyAddress}
                symbol={preview.buySymbol}
                logoURI={preview.buyLogo}
                spotPriceUsd={preview.buySpotUsd}
                liquidityUsd={preview.buyLiquidityUsd}
                spreadPct={preview.spreadPct}
                isHovered={hoveredSatellite === "buy"}
                onHoverChange={(h) => setHoveredSatellite(h ? "buy" : null)}
              />
            </div>

            {/* Centerpiece Dark-Glass OTC Swap Showcase Card */}
            <div className="relative z-20 mx-auto w-full max-w-[470px] rounded-[28px] border border-white/[0.16] bg-gradient-to-b from-[#1E183A] via-[#1B1634] to-[#17122D] p-5 text-white shadow-[0_32px_90px_-18px_rgba(10,7,26,0.75),0_0_54px_-12px_rgba(139,92,246,0.48),inset_0_1px_0_rgba(255,255,255,0.18)] sm:p-6">
              {/* Card Header */}
              <div className="flex items-center justify-between gap-2 pb-4">
                <div className="flex items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/brand/offbook-mark.png"
                    alt="Offbook"
                    className="h-6 w-6 object-contain"
                  />
                  <span className="font-display text-xl font-bold tracking-[-0.03em] text-white">
                    OTC Swap
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-[#818CF8]/40 bg-[#4F46E5]/25 px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#C7D2FE]">
                    0% SLIPPAGE
                  </span>
                  <span className="font-mono text-[10px] font-medium tracking-wider text-white/55">
                    0.50% FILL FEE
                  </span>
                </div>
              </div>

              {/* FROM Read-Only Preview Well */}
              <div className="rounded-[20px] border border-white/[0.1] bg-white/[0.05] p-4">
                <div className="flex items-center justify-between text-xs text-white/60">
                  <span className="font-medium">From (Escrow)</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#C4B5FD]">
                    {featuredOffer
                      ? `Live Deal #${featuredOffer.id}`
                      : "X Layer 196 Spot"}
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={goTerminal}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.08] py-1.5 pr-3 pl-2 text-sm font-bold text-white transition-colors hover:border-[#A78BFA]/50 hover:bg-white/[0.14]"
                  >
                    <TokenAvatar
                      symbol={preview.sellSymbol}
                      address={preview.sellAddress}
                      logoURI={preview.sellLogo}
                      size="sm"
                      className="ring-white/20"
                    />
                    <span>{preview.sellSymbol}</span>
                  </button>

                  <div className="truncate text-right font-display text-2xl font-bold tracking-[-0.03em] tabular-nums text-white sm:text-3xl">
                    {preview.sellAmountLabel}
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-white/50">
                  <span>
                    {preview.sellSpotUsd !== null
                      ? `Spot ${formatUsd(preview.sellSpotUsd)}`
                      : "Live X Layer Spot"}
                  </span>
                  <span>
                    {preview.sellValueUsd !== null
                      ? `≈ ${formatUsd(preview.sellValueUsd)}`
                      : "Fixed Terms"}
                  </span>
                </div>
              </div>

              {/* Center Direction Pill */}
              <div className="relative z-10 -my-3 flex justify-center">
                <button
                  type="button"
                  onClick={goTerminal}
                  aria-label="Open OTC Terminal"
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#1D2442] font-mono text-sm font-bold text-white shadow-lg transition-all hover:border-[#A78BFA]/60 hover:bg-[#273158]"
                >
                  ↓
                </button>
              </div>

              {/* TO Read-Only Preview Well */}
              <div className="rounded-[20px] border border-white/[0.1] bg-white/[0.05] p-4">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-white/60">
                  <span className="font-medium">To (Fixed Ask)</span>
                  <div className="flex items-center gap-1">
                    {PREVIEW_PRESETS.map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={goTerminal}
                        className={`cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums transition-colors ${
                          label === "-5%"
                            ? "border-[#818CF8]/60 bg-[#4F46E5]/35 text-white"
                            : "border-white/[0.1] bg-white/[0.04] text-white/60 hover:border-white/25 hover:text-white"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={goTerminal}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.08] py-1.5 pr-3 pl-2 text-sm font-bold text-white transition-colors hover:border-[#A78BFA]/50 hover:bg-white/[0.14]"
                  >
                    <TokenAvatar
                      symbol={preview.buySymbol}
                      address={preview.buyAddress}
                      logoURI={preview.buyLogo}
                      size="sm"
                      className="ring-white/20"
                    />
                    <span>{preview.buySymbol}</span>
                  </button>

                  <div className="truncate text-right font-display text-2xl font-bold tracking-[-0.03em] tabular-nums text-white sm:text-3xl">
                    {preview.buyAmountLabel}
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                  <span className="rounded-full bg-[#4F46E5]/30 px-2 py-0.5 text-[10px] font-bold text-[#C7D2FE]">
                    {formatSpreadLabel(preview.spreadPct)}
                  </span>
                  <span className="text-white/55">
                    {preview.askValueUsd !== null
                      ? `≈ ${formatUsd(preview.askValueUsd)}`
                      : "0% Slippage"}
                  </span>
                </div>
              </div>

              {/* Live Match / Quote Telemetry Preview Well */}
              <div className="mt-3 space-y-2.5 rounded-[18px] border border-white/[0.12] bg-[#141028]/80 p-3.5">
                <button
                  type="button"
                  onClick={goTerminal}
                  className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl border border-[#818CF8]/40 bg-[#4F46E5]/20 px-3 py-2 text-left transition-colors hover:border-[#A78BFA]/65 hover:bg-[#4F46E5]/30"
                >
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold text-[#E0E7FF]">
                    <span className="status-dot-live h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
                    <span>{preview.liveMatchBanner}</span>
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#93C5FD]">
                    Open →
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                  <span className="text-white/55">OTC Rate</span>
                  <span className="font-semibold text-white">
                    {preview.unitRate}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                  <span className="text-white/55">
                    Maker Net (0.50% fill fee)
                  </span>
                  <span className="font-semibold text-[#C7D2FE]">
                    {preview.makerNetLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-[#A855F7]/45 bg-gradient-to-r from-[#7C3AED]/25 via-[#9333EA]/20 to-[#EC4899]/18 px-3 py-2 font-mono text-[11px]">
                  <span className="inline-flex items-center gap-2 font-bold text-[#F3E8FF]">
                    <QuantumMark size={13} />
                    <span>Quantum Guard (ML-DSA-65)</span>
                  </span>
                  <span className="rounded-full bg-[#A855F7]/85 px-2 py-0.5 text-[10px] font-bold text-white">
                    {preview.isQuantum ? "READY" : "OPTIONAL"}
                  </span>
                </div>
              </div>

              {/* Primary Funnel CTAs */}
              <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <Link
                  href="/terminal"
                  className="btn-swap-primary flex-1 py-4 text-sm sm:text-[15px]"
                >
                  Launch OTC Terminal →
                </Link>
                <Link
                  href="/docs"
                  className="btn-secondary px-5 py-4 text-xs sm:text-sm"
                >
                  Read Docs
                </Link>
              </div>

              <div className="mt-3 flex items-center justify-between font-mono text-[10px] text-white/45">
                <span>0% create &amp; cancel fee</span>
                <span>Atomic Escrow · {truncateAddress(ESCROW_ADDRESS)}</span>
              </div>
            </div>

            {/* Mobile / Tablet Responsive Grid for the 2 Flanking Cards */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
              <div onClick={goTerminal} className="cursor-pointer">
                <FloatingAssetCard
                  variant="sell"
                  tokenAddress={preview.sellAddress}
                  symbol={preview.sellSymbol}
                  logoURI={preview.sellLogo}
                  spotPriceUsd={preview.sellSpotUsd}
                  liquidityUsd={preview.sellLiquidityUsd}
                />
              </div>
              <div onClick={goTerminal} className="cursor-pointer">
                <FloatingAssetCard
                  variant="buy"
                  tokenAddress={preview.buyAddress}
                  symbol={preview.buySymbol}
                  logoURI={preview.buyLogo}
                  spotPriceUsd={preview.buySpotUsd}
                  liquidityUsd={preview.buyLiquidityUsd}
                  spreadPct={preview.spreadPct}
                />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2 — Compact Live Protocol Strip (4 KPI Pills) */}
        <section className="mx-auto max-w-5xl pb-14">
          <div className="grid grid-cols-2 gap-3 rounded-3xl border border-white/[0.15] bg-[#2A2348]/80 p-4 shadow-[0_20px_50px_-24px_rgba(10,7,26,0.6)] backdrop-blur-2xl sm:grid-cols-4 lg:p-5">
            <div className="px-2">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#9790B8]">
                Active Deals
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#F6F5FC]">
                  {initialDesk.summary.openCount}
                </span>
                <span className="font-mono text-[11px] text-[#C4B5FD]">
                  {initialDesk.summary.openVolumeUsd > 0
                    ? formatUsd(initialDesk.summary.openVolumeUsd, true)
                    : "LIVE"}
                </span>
              </div>
            </div>

            <div className="border-l border-white/[0.1] px-3">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#9790B8]">
                Total Deals
              </div>
              <div className="mt-1 font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#F6F5FC]">
                {initialDesk.summary.totalOffers}
              </div>
            </div>

            <div className="border-t border-white/[0.1] px-2 pt-3 sm:border-t-0 sm:border-l sm:px-3 sm:pt-0">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#9790B8]">
                Settlement Fee
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#C4B5FD]">
                  0.50%
                </span>
                <span className="font-mono text-[10px] text-[#9790B8]">
                  fills only
                </span>
              </div>
            </div>

            <div className="border-t border-l border-white/[0.1] px-3 pt-3 sm:border-t-0 sm:pt-0">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#9790B8]">
                Security Tests
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                <span className="font-display text-xl font-extrabold tracking-[-0.03em] tabular-nums text-[#6EE7B7]">
                  36/36 Passed
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 — Three Core Pillars */}
        <section className="space-y-6 border-t border-white/[0.1] py-14">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C4B5FD]">
                PROTOCOL GUARANTEES
              </span>
              <h2 className="mt-1.5 font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.04em] text-[#F6F5FC] sm:text-4xl">
                Built for block size. Hardened for the quantum era.
              </h2>
            </div>
            <Link
              href="/docs"
              className="font-mono text-xs font-semibold text-[#C4B5FD] hover:text-white hover:underline"
            >
              Read Full Architecture →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <SpotlightCard className="p-6 sm:p-7">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold tracking-wider text-[#C4B5FD]">
                  01 · EXECUTION
                </span>
                <span className="rounded-full border border-[#A78BFA]/40 bg-[#7C3AED]/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#DDD6FE]">
                  0% SLIPPAGE
                </span>
              </div>
              <h3 className="mt-4 font-display text-xl font-extrabold tracking-[-0.03em] text-[#F6F5FC]">
                Zero Chart Impact
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#C4BFE0]">
                Direct wallet-to-wallet block settlement at fixed USDG, OKB, or
                ERC-20 terms—no AMM slippage, no sandwich bots, and no public
                candle wick on the DEX chart.
              </p>
            </SpotlightCard>

            <SpotlightCard className="p-6 sm:p-7">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold tracking-wider text-[#E9D5FF]">
                  02 · POST-QUANTUM
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#D946EF]/45 bg-[#D946EF]/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#F5D0FE]">
                  <QuantumMark size={10} />
                  FIPS-204
                </span>
              </div>
              <h3 className="mt-4 font-display text-xl font-extrabold tracking-[-0.03em] text-[#F6F5FC]">
                Native ML-DSA-65 Quantum Guard
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#C4BFE0]">
                Calls X Layer&apos;s native post-quantum precompile (
                <a
                  href={explorerAddressUrl(ML_DSA_65_PRECOMPILE)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-xs text-[#DDD6FE] hover:underline"
                >
                  0x786C...0100
                </a>
                ) to verify 3,309-byte lattice signatures on-chain before
                releasing high-value fills.
              </p>
            </SpotlightCard>

            <SpotlightCard className="p-6 sm:p-7">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold tracking-wider text-[#6EE7B7]">
                  03 · CUSTODY
                </span>
                <span className="rounded-full border border-[#34D399]/40 bg-[#10B981]/18 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#6EE7B7]">
                  IMMUTABLE
                </span>
              </div>
              <h3 className="mt-4 font-display text-xl font-extrabold tracking-[-0.03em] text-[#F6F5FC]">
                Immutable Non-Custodial Escrow
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#C4BFE0]">
                Zero owner, zero pause, zero admin sweep, zero upgrade proxy.
                Hardcoded 0.50% fill fee, 0% create fee, and 0% unconditional
                maker cancel anytime.
              </p>
            </SpotlightCard>
          </div>
        </section>

        {/* SECTION 4 — "Scanned. In the open." Security Terminal Card */}
        <section className="border-t border-white/[0.1] pt-14">
          <div className="overflow-hidden rounded-3xl border border-white/[0.16] bg-gradient-to-b from-[#2A2348]/90 via-[#231D3E]/92 to-[#1D1836]/95 shadow-[0_32px_90px_-20px_rgba(10,7,26,0.72),0_0_54px_-22px_rgba(139,92,246,0.45),inset_0_1px_0_rgba(255,255,255,0.14)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.1] bg-white/[0.04] px-5 py-3.5">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-3 w-3 rounded-full bg-[#F43F5E]/85" />
                  <span className="h-3 w-3 rounded-full bg-[#F59E0B]/85" />
                  <span className="h-3 w-3 rounded-full bg-[#10B981]/85" />
                </div>
                <span className="font-mono text-xs font-semibold text-[#C4BFE0]">
                  offbook/security-scan — commit{" "}
                  <span className="text-[#C4B5FD]">81939fa</span>
                </span>
              </div>
              <span className="rounded-full border border-[#34D399]/40 bg-[#10B981]/18 px-3 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#6EE7B7]">
                PUBLIC VERIFICATION REPORT
              </span>
            </div>

            <div className="grid grid-cols-1 gap-8 p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
              <div className="space-y-4 lg:col-span-5">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#C4B5FD]">
                  OPEN-SOURCE ESCROW VERIFICATION
                </span>
                <h2 className="font-display text-3xl font-extrabold leading-[1.06] tracking-[-0.04em] text-[#F6F5FC] sm:text-4xl">
                  Scanned. In the open.
                </h2>
                <p className="text-sm leading-relaxed text-[#C4BFE0]">
                  Every line of{" "}
                  <span className="font-mono text-xs text-[#F6F5FC]">
                    BlockDeskEscrowPQ.sol
                  </span>{" "}
                  and{" "}
                  <span className="font-mono text-xs text-[#F6F5FC]">
                    BlockDeskEscrow.sol
                  </span>{" "}
                  is public, verified on X Layer Mainnet (196), and accompanied
                  by reproducible Foundry, Slither, and Aderyn scan outputs.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={SECURITY_SCAN_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary px-5 py-3 text-xs sm:text-sm"
                  >
                    View Scan Report on GitHub ↗
                  </a>
                  <Link
                    href="/docs"
                    className="btn-secondary px-5 py-3 text-xs sm:text-sm"
                  >
                    Explore Security &amp; Quantum Docs →
                  </Link>
                </div>
              </div>

              <div className="space-y-3 font-mono text-xs lg:col-span-7">
                <div className="space-y-3 rounded-2xl border border-white/[0.12] bg-[#1A1533]/85 p-5">
                  <div className="text-[#9790B8]">
                    <span className="text-[#A78BFA]">$</span> offbook-scan
                    --commit 81939fa --targets BlockDeskEscrowPQ.sol
                    BlockDeskEscrow.sol
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#34D399]/35 bg-[#10B981]/12 px-4 py-3">
                      <span className="font-bold text-[#6EE7B7]">
                        ✓ Forge Tests: 36/36 passed (21 PQ + 15 v1)
                      </span>
                      <span className="text-[10px] text-[#A7F3D0]">
                        256-RUN FUZZ SOLVENCY
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-3">
                      <span className="font-bold text-[#F6F5FC]">
                        ✓ Slither 0.11.6:{" "}
                        <span className="text-[#6EE7B7]">
                          0 confirmed issues
                        </span>
                      </span>
                      <span className="text-[11px] text-[#9790B8]">
                        2 High / 9 Med / 5 Low / 19 Info triaged
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-3">
                      <span className="font-bold text-[#F6F5FC]">
                        ✓ Aderyn 0.6.8:{" "}
                        <span className="text-[#6EE7B7]">
                          0 confirmed issues
                        </span>
                      </span>
                      <span className="text-[11px] text-[#9790B8]">
                        2 High / 3 Low triaged
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-1 px-1 sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-semibold text-[#DDD6FE]">
                    No finding lets anyone but maker or taker move escrow.
                  </span>
                  <span className="text-[10.5px] text-[#9790B8]">
                    Automated static analysis of the public source. Not a
                    third-party audit.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
