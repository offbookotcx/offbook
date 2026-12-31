"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import {
  useAccount,
  useChainId,
  usePublicClient,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { BLOCKDESK_ESCROW_ABI } from "@/lib/abi";
import {
  ESCROW_ADDRESS,
  explorerAddressUrl,
  explorerTxUrl,
  ML_DSA_65_PRECOMPILE,
  NATIVE_TOKEN_ADDRESS,
  USDG_ADDRESS,
  WOKB_ADDRESS,
  XLAYER_CHAIN_ID,
} from "@/lib/constants";
import type { DeskState, HydratedOffer } from "@/lib/desk";
import {
  formatCountdown,
  formatQuoteRatio,
  formatTokenAmount,
  formatUnitPrice,
  formatUsd,
  truncateAddress,
} from "@/lib/format";
import type { TokenPrice } from "@/lib/prices";
import type { TokenCaConfig } from "@/lib/token-config";
import {
  LiquidityWarningBadge,
  QuantumBadge,
  SpreadBadge,
  StatusBadge,
} from "./Badges";
import { DeskHeader, type DeskViewMode } from "./DeskHeader";
import { HeroSwapStage, type HeroSwapDraftChange } from "./HeroSwapStage";
import { LiveTokenChart, type OtcChartOverlay } from "./LiveTokenChart";
import {
  PayoffShowcase,
  type DealPrefillPayload,
} from "./PayoffShowcase";
import { QuantumVerifierLab } from "./QuantumVerifierLab";
import { SpotlightCard } from "./SpotlightCard";
import { TokenAvatar } from "./TokenAvatar";

type DealFilter = "all" | "quantum" | "discounted" | "usdg" | "okb" | "mine";

const HERO_LINE_1 = ["Quantum", "OTC", "on", "X", "Layer."];
const HERO_LINE_2 = ["Zero", "chart", "impact."];

export function DeskClient({
  initialDesk,
  initialView = "basic",
  initialSpotPrices,
  initialTokenCa,
}: {
  initialDesk: DeskState;
  initialView?: DeskViewMode;
  initialSpotPrices: Record<string, TokenPrice>;
  initialTokenCa?: TokenCaConfig;
}) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient({ chainId: XLAYER_CHAIN_ID });
  const { switchChain } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();

  const heroRef = useRef<HTMLDivElement>(null);

  const [desk, setDesk] = useState<DeskState>(initialDesk);
  const [viewMode, setViewMode] = useState<DeskViewMode>(initialView);
  const [filter, setFilter] = useState<DealFilter>("all");
  const [showClosed, setShowClosed] = useState(false);
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<DealPrefillPayload | null>(null);
  const [nowSec, setNowSec] = useState<number>(() =>
    Math.floor(initialDesk.updatedAt / 1000)
  );

  // Right-side chart binding: selected deal or manual coin tab or hero swap draft fallback
  const firstOpenOffer = useMemo(
    () => desk.offers.find((o) => o.status === "OPEN") ?? desk.offers[0] ?? null,
    [desk.offers]
  );
  const [selectedDealId, setSelectedDealId] = useState<string | null>(
    () => firstOpenOffer?.id ?? null
  );
  const [manualChartToken, setManualChartToken] = useState<string | null>(null);
  const [heroDraft, setHeroDraft] = useState<HeroSwapDraftChange | null>(null);

  // On-load GSAP staggered display reveal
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

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const handleViewModeChange = (mode: DeskViewMode) => {
    setViewMode(mode);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (mode === "pro") url.searchParams.set("view", "pro");
      else url.searchParams.delete("view");
      window.history.replaceState({}, "", url.toString());
    }
  };

  const refreshDesk = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/desk", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as DeskState;
        setDesk(next);
        setNowSec(Math.floor(Date.now() / 1000));
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const scrollToHeroSwap = () => {
    document
      .getElementById("hero-swap")
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const handleApplyPreset = (payload: DealPrefillPayload) => {
    setPrefill(payload);
    scrollToHeroSwap();
  };

  const handleInlineCancel = async (offer: HydratedOffer) => {
    setActionError(null);
    if (!isConnected) return;
    if (chainId !== XLAYER_CHAIN_ID) {
      switchChain({ chainId: XLAYER_CHAIN_ID });
      return;
    }
    try {
      setCancellingId(offer.id);
      const hash = await writeContractAsync({
        address: ESCROW_ADDRESS,
        abi: BLOCKDESK_ESCROW_ABI,
        functionName: "cancelOffer",
        args: [BigInt(offer.id)],
        chainId: XLAYER_CHAIN_ID,
      });
      if (publicClient) {
        await publicClient.waitForTransactionReceipt({ hash });
      }
      await refreshDesk();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message.split("\n")[0] : "Cancel failed"
      );
    } finally {
      setCancellingId(null);
    }
  };

  const filteredOffers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const walletLower = address?.toLowerCase() ?? "";

    return desk.offers.filter((offer) => {
      if (filter === "mine") {
        if (!walletLower) return false;
        const isMine =
          offer.maker.toLowerCase() === walletLower ||
          (offer.isPrivate && offer.taker.toLowerCase() === walletLower);
        if (!isMine) return false;
      } else {
        if (!showClosed && offer.status !== "OPEN") return false;
      }

      if (filter === "quantum") {
        if (!offer.isQuantumGuarded) return false;
      } else if (filter === "discounted") {
        if (offer.spreadPct === null || offer.spreadPct >= 0) return false;
      } else if (filter === "usdg") {
        const usdg = USDG_ADDRESS.toLowerCase();
        if (
          offer.sellToken.address.toLowerCase() !== usdg &&
          offer.buyToken.address.toLowerCase() !== usdg
        ) {
          return false;
        }
      } else if (filter === "okb") {
        const wokb = WOKB_ADDRESS.toLowerCase();
        const involvesOkb =
          offer.sellToken.isNative ||
          offer.buyToken.isNative ||
          offer.sellToken.address.toLowerCase() === wokb ||
          offer.buyToken.address.toLowerCase() === wokb;
        if (!involvesOkb) return false;
      }

      if (q) {
        const haystack = [
          offer.id,
          `#${offer.id}`,
          offer.sellToken.symbol,
          offer.sellToken.name,
          offer.sellToken.address,
          offer.buyToken.symbol,
          offer.buyToken.name,
          offer.buyToken.address,
          offer.maker,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [desk.offers, filter, showClosed, search, address]);

  const selectedDeal = useMemo(() => {
    if (!selectedDealId) return firstOpenOffer;
    return desk.offers.find((o) => o.id === selectedDealId) ?? firstOpenOffer;
  }, [selectedDealId, desk.offers, firstOpenOffer]);

  const chartBinding = useMemo((): {
    tokenAddress: string;
    overlay: OtcChartOverlay | null;
    subtitle?: string;
  } => {
    if (manualChartToken) {
      return {
        tokenAddress: manualChartToken,
        overlay: null,
      };
    }

    if (selectedDeal) {
      return {
        tokenAddress: selectedDeal.sellToken.address,
        overlay:
          selectedDeal.otcUnitPriceUsd !== null
            ? {
                priceUsd: selectedDeal.otcUnitPriceUsd,
                spreadPct: selectedDeal.spreadPct,
                label: `DEAL #${selectedDeal.id} OTC`,
              }
            : null,
        subtitle: `Inspecting Deal #${selectedDeal.id} · ${selectedDeal.sellToken.symbol} → ${selectedDeal.buyToken.symbol}`,
      };
    }

    if (heroDraft) {
      return {
        tokenAddress: heroDraft.sellTokenAddress,
        overlay:
          heroDraft.otcPriceUsd !== null
            ? {
                priceUsd: heroDraft.otcPriceUsd,
                spreadPct: heroDraft.spreadPct,
                label: "DRAFT OTC ASK",
              }
            : null,
        subtitle: `Hero Swap Draft · ${heroDraft.sellSymbol}`,
      };
    }

    return {
      tokenAddress: NATIVE_TOKEN_ADDRESS,
      overlay: null,
    };
  }, [manualChartToken, selectedDeal, heroDraft]);

  const isMakerOf = (offer: HydratedOffer) =>
    Boolean(address && offer.maker.toLowerCase() === address.toLowerCase());

  const canMakerCancel = (offer: HydratedOffer) =>
    isMakerOf(offer) &&
    !offer.cancelled &&
    BigInt(offer.remainingSellAmount) > 0n;

  const okbSpot = initialSpotPrices[NATIVE_TOKEN_ADDRESS.toLowerCase()];
  const usdgSpot = initialSpotPrices[USDG_ADDRESS.toLowerCase()];

  return (
    <div className="relative min-h-screen text-[#0B0B0F]">
      <div
        aria-hidden="true"
        className="hero-mesh pointer-events-none absolute inset-x-0 top-0 h-[560px]"
      />

      <DeskHeader
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        initialTokenCa={initialTokenCa}
      />

      <main className="relative z-10 mx-auto w-full max-w-[1680px] px-4 pt-6 pb-8 sm:px-6 lg:px-10">
        {/* SECTION 1 — Hero Above the Fold: Commanding Apple Display Headline + Floating Dark-Glass OTC Swap Stage */}
        <section ref={heroRef} className="pb-12">
          <div className="mx-auto max-w-5xl text-center">
            <h1 className="font-display text-5xl font-extrabold leading-[1.01] tracking-[-0.045em] text-[#0B0B0F] sm:text-6xl lg:text-[4.65rem] xl:text-[5.25rem]">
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
              <span className="inline-flex flex-wrap justify-center gap-x-[0.24em] bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#EC4899] bg-clip-text text-transparent">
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
              className="mx-auto mt-4 max-w-3xl text-lg font-medium leading-relaxed text-[#4B4859] sm:text-xl"
            >
              Lock any X Layer token at a fixed USDG or OKB price, guard
              settlements with X Layer&apos;s native FIPS 204 ML-DSA-65
              precompile, and settle atomically in one transaction.
            </p>
          </div>

          <div className="mt-5">
            <HeroSwapStage
              liveOffers={desk.offers}
              initialSpotPrices={initialSpotPrices}
              prefill={prefill}
              onDealCreated={refreshDesk}
              onDraftChange={setHeroDraft}
            />
          </div>
        </section>

        {/* SECTION 2 — Live Telemetry Strip + Open Deals Desk */}
        <section className="space-y-5 border-t border-black/[0.08] pt-8">
          {/* Live Telemetry Strip + Desk Header Row */}
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.04em] text-[#0B0B0F] sm:text-4xl lg:text-[2.85rem]">
                Open Deals Desk
              </h2>
              <span className="rounded-full border border-[#DDD6FE] bg-[#F3E8FF] px-3.5 py-1 font-mono text-xs font-bold tabular-nums text-[#6D28D9]">
                {desk.summary.openCount} LIVE
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-black/[0.08] bg-white/82 p-3.5 shadow-[0_12px_32px_-16px_rgba(124,58,237,0.16)] backdrop-blur-2xl sm:grid-cols-5">
              <div className="px-2">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#747085]">
                  Open Deals
                </div>
                <div className="mt-0.5 font-display text-lg font-extrabold tracking-[-0.03em] tabular-nums text-[#0B0B0F]">
                  {desk.summary.openCount}
                </div>
              </div>
              <div className="border-l border-black/[0.07] px-3">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#747085]">
                  Active Liquidity
                </div>
                <div className="mt-0.5 font-display text-lg font-extrabold tracking-[-0.03em] tabular-nums text-[#0B0B0F]">
                  {desk.summary.openVolumeUsd > 0
                    ? formatUsd(desk.summary.openVolumeUsd, true)
                    : "$0.00"}
                </div>
              </div>
              <div className="border-t border-black/[0.07] px-2 pt-2 sm:border-t-0 sm:border-l sm:px-3 sm:pt-0">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#747085]">
                  Settled Trades
                </div>
                <div className="mt-0.5 font-display text-lg font-extrabold tracking-[-0.03em] tabular-nums text-[#0B0B0F]">
                  {desk.summary.settledCount}
                </div>
              </div>
              <div className="border-t border-l border-black/[0.07] px-3 pt-2 sm:border-t-0 sm:pt-0">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#747085]">
                  Protocol Fee
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold tabular-nums text-[#6D28D9]">
                  0.50% fill
                </div>
                <div className="font-mono text-[10px] text-[#747085]">
                  0% create/cancel
                </div>
              </div>
              <div className="col-span-2 border-t border-black/[0.07] px-2 pt-2 sm:col-span-1 sm:border-t-0 sm:border-l sm:px-3 sm:pt-0">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#747085]">
                  ML-DSA-65 Precompile
                </div>
                <a
                  href={explorerAddressUrl(ML_DSA_65_PRECOMPILE)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[#6D28D9] hover:underline"
                >
                  <span className="status-dot-live h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
                  {truncateAddress(ML_DSA_65_PRECOMPILE, 6, 4)} · LIVE
                </a>
              </div>
            </div>
          </div>

          {/* Filter Bar + Actions */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "quantum", label: "Quantum" },
                  { id: "discounted", label: "Discounted" },
                  { id: "usdg", label: "USDG" },
                  { id: "okb", label: "OKB" },
                  { id: "mine", label: "My Deals" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold tracking-[-0.01em] transition-all active:scale-[0.975] ${
                    filter === item.id
                      ? "border-[#7C3AED]/50 bg-[#F3E8FF] text-[#6D28D9]"
                      : "border-black/[0.08] bg-white/80 text-[#4B4859] hover:border-[#7C3AED]/25 hover:text-[#0B0B0F]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search symbol, #ID, or 0x CA..."
                aria-label="Filter deals"
                className="w-full rounded-full border border-black/[0.09] bg-white/85 px-4 py-2 font-mono text-xs text-[#0B0B0F] placeholder-[#747085]/70 transition-colors focus:border-[#7C3AED] focus:outline-none sm:w-64"
              />
              <button
                type="button"
                onClick={() => setShowClosed((v) => !v)}
                className={`cursor-pointer rounded-full border px-3.5 py-2 text-xs font-semibold transition-all ${
                  showClosed
                    ? "border-[#DDD6FE] bg-[#F3E8FF] text-[#6D28D9]"
                    : "border-black/[0.08] bg-white/80 text-[#4B4859] hover:text-[#0B0B0F]"
                }`}
              >
                {showClosed ? "All States" : "Include Closed"}
              </button>
              <button
                type="button"
                disabled={refreshing}
                onClick={refreshDesk}
                className="btn-secondary cursor-pointer px-4 py-2 text-xs"
              >
                {refreshing ? "Syncing..." : "Refresh"}
              </button>
              <button
                type="button"
                onClick={scrollToHeroSwap}
                className="btn-primary cursor-pointer px-4 py-2 text-xs"
              >
                Create Deal ↑
              </button>
            </div>
          </div>

          {actionError ? (
            <div className="rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 font-mono text-xs text-[#BE123C]">
              {actionError}
            </div>
          ) : null}

          {viewMode === "basic" ? (
            /* Basic Mode: 2-Column Split (Left Open Deal Cards + Sticky Right Live Token Chart) */
            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.12fr)_minmax(440px,0.88fr)]">
              <div className="min-w-0">
                {filteredOffers.length === 0 ? (
                  <SpotlightCard className="p-6 sm:p-7">
                    {desk.summary.openCount === 0 &&
                    filter === "all" &&
                    !search.trim() &&
                    !showClosed ? (
                      <div className="space-y-4">
                        <div className="inline-flex items-center gap-2 rounded-full border border-[#DDD6FE] bg-[#F3E8FF] px-3 py-1 font-mono text-[11px] font-semibold text-[#6D28D9]">
                          <span className="status-dot-live h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
                          LIVE ESCROW READY · 0 OPEN DEALS
                        </div>
                        <h3 className="font-display text-2xl font-extrabold tracking-[-0.03em] text-[#0B0B0F]">
                          Post the first fixed-price OTC deal on X Layer 196.
                        </h3>
                        <p className="text-sm font-medium text-[#4B4859]">
                          Use the OTC Swap box above to escrow any X Layer
                          ERC-20 or native OKB at your exact asking price.
                        </p>
                        <div className="flex flex-wrap items-center gap-2.5 font-mono text-xs tabular-nums">
                          <div className="rounded-full border border-black/[0.08] bg-white/90 px-3 py-1.5">
                            <span className="text-[#747085]">OKB Spot </span>
                            <strong className="text-[#0B0B0F]">
                              {formatUnitPrice(okbSpot?.priceUsd ?? null)}
                            </strong>
                          </div>
                          <div className="rounded-full border border-black/[0.08] bg-white/90 px-3 py-1.5">
                            <span className="text-[#747085]">USDG Spot </span>
                            <strong className="text-[#0B0B0F]">
                              {formatUnitPrice(usdgSpot?.priceUsd ?? null)}
                            </strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={scrollToHeroSwap}
                          className="btn-primary cursor-pointer px-5 py-3 text-sm"
                        >
                          Post the First OTC Deal ↑
                        </button>
                      </div>
                    ) : (
                      <div className="py-6 text-center">
                        <div className="font-display text-lg font-bold tracking-[-0.02em] text-[#0B0B0F]">
                          {filter === "mine" && !isConnected
                            ? "Connect a wallet to inspect your posted and private deals"
                            : "No deals match the current filter"}
                        </div>
                        <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setFilter("all");
                              setSearch("");
                            }}
                            className="btn-secondary cursor-pointer px-4 py-2 text-xs"
                          >
                            Reset Filters
                          </button>
                          <button
                            type="button"
                            onClick={scrollToHeroSwap}
                            className="btn-primary cursor-pointer px-4 py-2 text-xs"
                          >
                            Create Deal ↑
                          </button>
                        </div>
                      </div>
                    )}
                  </SpotlightCard>
                ) : (
                  <div className="grid grid-cols-1 gap-4">
                    {filteredOffers.map((offer) => {
                      const displaySellAmt =
                        offer.status === "OPEN"
                          ? offer.remainingSellAmount
                          : offer.initialSellAmount;
                      const remainingAskWei =
                        offer.status === "OPEN" &&
                        BigInt(offer.initialSellAmount) > 0n
                          ? (BigInt(offer.remainingSellAmount) *
                              BigInt(offer.initialBuyAmount) +
                              BigInt(offer.initialSellAmount) -
                              1n) /
                            BigInt(offer.initialSellAmount)
                          : BigInt(offer.initialBuyAmount);
                      const isSelected =
                        !manualChartToken && selectedDeal?.id === offer.id;

                      return (
                        <SpotlightCard
                          as="article"
                          key={offer.id}
                          onClick={() => {
                            setSelectedDealId(offer.id);
                            setManualChartToken(null);
                          }}
                          className={`cursor-pointer p-5 ${
                            isSelected
                              ? "ring-2 ring-[#7C3AED]/45 border-[#7C3AED]/40"
                              : ""
                          }`}
                        >
                          {/* Top Row */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href={`/deal/${offer.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="font-display text-sm font-extrabold tabular-nums text-[#0B0B0F] hover:text-[#7C3AED]"
                              >
                                #{offer.id}
                              </Link>
                              {offer.status !== "OPEN" ? (
                                <StatusBadge status={offer.status} />
                              ) : null}
                              {offer.isQuantumGuarded ? (
                                <QuantumBadge compact />
                              ) : null}
                              <span className="rounded-full border border-black/[0.08] bg-[#FAF9FD] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#4B4859]">
                                {offer.allowPartialFill
                                  ? "PARTIAL OK"
                                  : "ALL-OR-NONE"}
                              </span>
                              {offer.isPrivate ? (
                                <span className="rounded-full border border-[#FBCFE8] bg-[#FCE7F3] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#BE185D]">
                                  PRIVATE
                                </span>
                              ) : null}
                              <LiquidityWarningBadge
                                sizeVsLiquidityPct={offer.sizeVsLiquidityPct}
                              />
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] tabular-nums text-[#747085]">
                                {formatCountdown(offer.expiry, nowSec)}
                              </span>
                              <SpreadBadge
                                spreadPct={offer.spreadPct}
                                compact
                              />
                            </div>
                          </div>

                          {/* Middle 2-Sided Quote */}
                          <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-y border-black/[0.07] py-4">
                            <div className="min-w-0">
                              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#747085]">
                                SELLING
                              </div>
                              <div className="mt-1.5 flex items-center gap-2.5">
                                <TokenAvatar
                                  symbol={offer.sellToken.symbol}
                                  address={offer.sellToken.address}
                                  logoURI={offer.sellToken.logoURI}
                                  size="md"
                                />
                                <div className="truncate font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#0B0B0F]">
                                  {formatTokenAmount(
                                    displaySellAmt,
                                    offer.sellToken.decimals
                                  )}{" "}
                                  <span className="text-base font-bold text-[#4B4859]">
                                    {offer.sellToken.symbol}
                                  </span>
                                </div>
                              </div>
                              <div className="mt-1 font-mono text-[11px] text-[#747085]">
                                {offer.sellToken.isNative ? (
                                  <span>Native OKB</span>
                                ) : (
                                  <a
                                    href={explorerAddressUrl(
                                      offer.sellToken.address
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="hover:text-[#7C3AED]"
                                  >
                                    {truncateAddress(offer.sellToken.address)} ↗
                                  </a>
                                )}
                              </div>
                            </div>

                            <div className="font-display text-xl text-[#7C3AED]">
                              →
                            </div>

                            <div className="min-w-0 text-right">
                              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#747085]">
                                ASKING
                              </div>
                              <div className="mt-1.5 flex items-center justify-end gap-2.5">
                                <div className="truncate font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#0B0B0F]">
                                  {formatTokenAmount(
                                    remainingAskWei,
                                    offer.buyToken.decimals
                                  )}{" "}
                                  <span className="text-base font-bold text-[#4B4859]">
                                    {offer.buyToken.symbol}
                                  </span>
                                </div>
                                <TokenAvatar
                                  symbol={offer.buyToken.symbol}
                                  address={offer.buyToken.address}
                                  logoURI={offer.buyToken.logoURI}
                                  size="md"
                                />
                              </div>
                              <div className="mt-1 font-mono text-[11px] tabular-nums text-[#747085]">
                                {offer.dealValueUsd !== null
                                  ? formatUsd(offer.dealValueUsd)
                                  : offer.buyToken.isNative
                                    ? "Native OKB"
                                    : truncateAddress(offer.buyToken.address)}
                              </div>
                            </div>
                          </div>

                          {/* Partial Fill Bar */}
                          {offer.fillProgressPct > 0 &&
                          offer.fillProgressPct < 100 ? (
                            <div className="mt-3">
                              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#747085]">
                                <span>Filled</span>
                                <span className="tabular-nums">
                                  {offer.fillProgressPct.toFixed(1)}%
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#EC4899]"
                                  style={{
                                    width: `${Math.min(100, offer.fillProgressPct)}%`,
                                  }}
                                />
                              </div>
                            </div>
                          ) : null}

                          {/* Bottom Row */}
                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
                            <div className="font-mono text-xs tabular-nums text-[#747085]">
                              <span>
                                {formatQuoteRatio(offer.otcUnitPriceInQuote)}{" "}
                                {offer.buyToken.symbol}/{offer.sellToken.symbol}
                              </span>
                              {offer.otcUnitPriceUsd !== null ? (
                                <span className="ml-2 font-bold text-[#0B0B0F]">
                                  ({formatUnitPrice(offer.otcUnitPriceUsd)})
                                </span>
                              ) : null}
                            </div>

                            <div
                              className="flex items-center gap-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {canMakerCancel(offer) ? (
                                <button
                                  type="button"
                                  disabled={cancellingId === offer.id}
                                  onClick={() => handleInlineCancel(offer)}
                                  className="btn-danger cursor-pointer px-3.5 py-1.5 text-xs"
                                >
                                  {cancellingId === offer.id
                                    ? "Refunding..."
                                    : "Cancel & Refund"}
                                </button>
                              ) : null}
                              <Link
                                href={`/deal/${offer.id}`}
                                className={
                                  offer.status === "OPEN"
                                    ? "btn-primary px-4 py-1.5 text-xs"
                                    : "btn-secondary px-4 py-1.5 text-xs"
                                }
                              >
                                {offer.status === "OPEN"
                                  ? "Fill Deal →"
                                  : "View Ticket →"}
                              </Link>
                            </div>
                          </div>
                        </SpotlightCard>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Sticky Right-Side Live Token Chart + OTC Overlay */}
              <div className="xl:sticky xl:top-20">
                <LiveTokenChart
                  tokenAddress={chartBinding.tokenAddress}
                  otcOverlay={chartBinding.overlay}
                  subtitle={chartBinding.subtitle}
                  onSelectQuickToken={(addr) => setManualChartToken(addr)}
                />
              </div>
            </div>
          ) : (
            /* Pro Mode: Full-Width Institutional Table + Recent On-Chain Settlements */
            <div className="space-y-5">
              <div className="overflow-x-auto rounded-2xl border border-black/[0.08] bg-white/80 shadow-[0_14px_40px_-14px_rgba(124,58,237,0.14)] backdrop-blur-2xl">
                <table className="w-full min-w-[1060px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-black/[0.07] bg-[#FAF9FD] font-mono text-[10px] uppercase tracking-widest text-[#747085]">
                      <th className="px-4 py-3">ID</th>
                      <th className="px-4 py-3">Sell Asset (CA ↗)</th>
                      <th className="px-4 py-3 text-right">Remaining</th>
                      <th className="px-4 py-3 text-right">Ask Asset</th>
                      <th className="px-4 py-3 text-right">OTC Unit</th>
                      <th className="px-4 py-3 text-right">
                        DEX Spot / Spread
                      </th>
                      <th className="px-4 py-3 text-right">DEX Liq</th>
                      <th className="px-4 py-3">Terms</th>
                      <th className="px-4 py-3 text-right">Expiry</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] font-mono text-xs tabular-nums">
                    {filteredOffers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={10}
                          className="px-4 py-8 text-center font-sans text-sm text-[#747085]"
                        >
                          No deals match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredOffers.map((offer) => {
                        const remainingAskWei =
                          offer.status === "OPEN" &&
                          BigInt(offer.initialSellAmount) > 0n
                            ? (BigInt(offer.remainingSellAmount) *
                                BigInt(offer.initialBuyAmount) +
                                BigInt(offer.initialSellAmount) -
                                1n) /
                              BigInt(offer.initialSellAmount)
                            : BigInt(offer.initialBuyAmount);

                        return (
                          <tr
                            key={offer.id}
                            className="transition-colors hover:bg-[#F3E8FF]/35"
                          >
                            <td className="px-4 py-3.5 font-bold text-[#0B0B0F]">
                              <Link
                                href={`/deal/${offer.id}`}
                                className="hover:text-[#7C3AED]"
                              >
                                #{offer.id}
                              </Link>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-2.5">
                                <TokenAvatar
                                  symbol={offer.sellToken.symbol}
                                  address={offer.sellToken.address}
                                  logoURI={offer.sellToken.logoURI}
                                  size="sm"
                                />
                                <div>
                                  <div className="font-display text-sm font-bold text-[#0B0B0F]">
                                    {offer.sellToken.symbol}
                                  </div>
                                  <div className="text-[10px] text-[#747085]">
                                    {offer.sellToken.isNative ? (
                                      "Native OKB"
                                    ) : (
                                      <a
                                        href={explorerAddressUrl(
                                          offer.sellToken.address
                                        )}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="hover:text-[#7C3AED]"
                                      >
                                        {truncateAddress(
                                          offer.sellToken.address
                                        )}{" "}
                                        ↗
                                      </a>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="font-semibold text-[#0B0B0F]">
                                {formatTokenAmount(
                                  offer.remainingSellAmount,
                                  offer.sellToken.decimals
                                )}
                              </div>
                              {offer.fillProgressPct > 0 ? (
                                <div className="text-[10px] text-[#747085]">
                                  {offer.fillProgressPct.toFixed(0)}% filled
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5 font-semibold text-[#0B0B0F]">
                                <span>
                                  {formatTokenAmount(
                                    remainingAskWei,
                                    offer.buyToken.decimals
                                  )}{" "}
                                  {offer.buyToken.symbol}
                                </span>
                                <TokenAvatar
                                  symbol={offer.buyToken.symbol}
                                  address={offer.buyToken.address}
                                  logoURI={offer.buyToken.logoURI}
                                  size="xs"
                                />
                              </div>
                              <div className="text-[10px] text-[#747085]">
                                {formatUsd(offer.dealValueUsd)}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="font-semibold text-[#0B0B0F]">
                                {formatUnitPrice(offer.otcUnitPriceUsd)}
                              </div>
                              <div className="text-[10px] text-[#747085]">
                                {formatQuoteRatio(offer.otcUnitPriceInQuote)}{" "}
                                {offer.buyToken.symbol}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="text-[#747085]">
                                {formatUnitPrice(offer.dexSpotUsd)}
                              </div>
                              <div className="mt-1 flex justify-end">
                                <SpreadBadge
                                  spreadPct={offer.spreadPct}
                                  compact
                                />
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="text-[#0B0B0F]">
                                {offer.dexLiquidityUsd !== null
                                  ? formatUsd(offer.dexLiquidityUsd, true)
                                  : "—"}
                              </div>
                              <div className="mt-1 flex justify-end">
                                <LiquidityWarningBadge
                                  sizeVsLiquidityPct={offer.sizeVsLiquidityPct}
                                />
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-wrap gap-1">
                                {offer.isQuantumGuarded ? (
                                  <QuantumBadge compact />
                                ) : null}
                                <span className="rounded-full border border-black/[0.08] bg-[#FAF9FD] px-2 py-0.5 text-[10px] text-[#4B4859]">
                                  {offer.allowPartialFill ? "PARTIAL" : "AON"}
                                </span>
                                {offer.isPrivate ? (
                                  <span className="rounded-full border border-[#FBCFE8] bg-[#FCE7F3] px-2 py-0.5 text-[10px] text-[#BE185D]">
                                    PRIVATE
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right text-[#747085]">
                              {offer.status === "OPEN" ? (
                                formatCountdown(offer.expiry, nowSec)
                              ) : (
                                <StatusBadge status={offer.status} />
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="flex justify-end gap-1.5">
                                {canMakerCancel(offer) ? (
                                  <button
                                    type="button"
                                    disabled={cancellingId === offer.id}
                                    onClick={() => handleInlineCancel(offer)}
                                    className="btn-danger cursor-pointer px-2.5 py-1 text-[11px]"
                                  >
                                    {cancellingId === offer.id
                                      ? "..."
                                      : "Cancel"}
                                  </button>
                                ) : null}
                                <Link
                                  href={`/deal/${offer.id}`}
                                  className="btn-primary px-3 py-1 text-[11px]"
                                >
                                  {offer.status === "OPEN"
                                    ? "Fill →"
                                    : "View →"}
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Recent On-Chain Settlements */}
              <section className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white/80 shadow-[0_14px_40px_-14px_rgba(124,58,237,0.12)] backdrop-blur-2xl">
                <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
                    <h3 className="font-display text-sm font-bold tracking-[-0.02em] text-[#0B0B0F]">
                      Recent On-Chain Settlements
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] text-[#747085]">
                    Live OfferFilled Events · X Layer 196
                  </span>
                </div>

                {desk.settlements.length === 0 ? (
                  <div className="px-5 py-6 font-mono text-xs text-[#747085]">
                    No OfferFilled settlements recorded yet on{" "}
                    {truncateAddress(ESCROW_ADDRESS)}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] border-collapse text-left font-mono text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-black/[0.07] bg-[#FAF9FD] text-[10px] uppercase tracking-widest text-[#747085]">
                          <th className="px-5 py-2.5">Deal</th>
                          <th className="px-5 py-2.5">Taker</th>
                          <th className="px-5 py-2.5 text-right">
                            Sell Filled
                          </th>
                          <th className="px-5 py-2.5 text-right">Quote Paid</th>
                          <th className="px-5 py-2.5 text-right">
                            Fee (0.50%)
                          </th>
                          <th className="px-5 py-2.5 text-right">Tx</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.06]">
                        {desk.settlements.map((s) => (
                          <tr
                            key={`${s.txHash}-${s.offerId}`}
                            className="hover:bg-[#F3E8FF]/35"
                          >
                            <td className="px-5 py-3 font-semibold text-[#0B0B0F]">
                              <Link
                                href={`/deal/${s.offerId}`}
                                className="hover:text-[#7C3AED]"
                              >
                                #{s.offerId}
                              </Link>
                            </td>
                            <td className="px-5 py-3 text-[#4B4859]">
                              <a
                                href={explorerAddressUrl(s.taker)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:text-[#7C3AED]"
                              >
                                {truncateAddress(s.taker)} ↗
                              </a>
                            </td>
                            <td className="px-5 py-3 text-right text-[#0B0B0F]">
                              {formatTokenAmount(
                                s.fillSellAmount,
                                s.sellDecimals
                              )}{" "}
                              {s.sellSymbol}
                            </td>
                            <td className="px-5 py-3 text-right text-[#0B0B0F]">
                              {formatTokenAmount(s.buyPaid, s.buyDecimals)}{" "}
                              {s.buySymbol}
                            </td>
                            <td className="px-5 py-3 text-right text-[#747085]">
                              {formatTokenAmount(s.feeAmount, s.buyDecimals)}{" "}
                              {s.buySymbol}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <a
                                href={explorerTxUrl(s.txHash)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-[#7C3AED] hover:underline"
                              >
                                {truncateAddress(s.txHash, 6, 4)} ↗
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </section>

        {/* SECTION 3 — Live Mainnet ML-DSA-65 Precompile Verifier Lab */}
        <QuantumVerifierLab />

        {/* SECTION 4 — Scrollable Below-the-Fold Interactive Payoff Showcase */}
        <PayoffShowcase
          initialPrices={initialSpotPrices}
          onApplyPreset={handleApplyPreset}
        />
      </main>
    </div>
  );
}
