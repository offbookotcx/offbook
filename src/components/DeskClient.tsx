"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import {
  CreateDealForm,
  type CreateDealDraftChartState,
} from "./CreateDealForm";
import { DeskHeader, type DeskViewMode } from "./DeskHeader";
import { HeroSwapStage, type HeroSwapDraftChange } from "./HeroSwapStage";
import { LiveTokenChart, type OtcChartOverlay } from "./LiveTokenChart";
import { QuantumVerifierLab } from "./QuantumVerifierLab";
import { TokenAvatar } from "./TokenAvatar";

type BookTab = "open" | "mine" | "settlements" | "quantum";
type DealFilter = "all" | "quantum" | "discounted" | "usdg" | "okb";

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

  const [desk, setDesk] = useState<DeskState>(initialDesk);
  const [viewMode, setViewMode] = useState<DeskViewMode>(initialView);
  const [activeTab, setActiveTab] = useState<BookTab>("open");
  const [filter, setFilter] = useState<DealFilter>("all");
  const [showClosed, setShowClosed] = useState(false);
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState<number>(() =>
    Math.floor(initialDesk.updatedAt / 1000)
  );

  // Chart synchronization: tracks live execution draft, clicked book deal, or quick token tab
  const [chartSource, setChartSource] = useState<"draft" | "deal" | "manual">(
    "draft"
  );
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null);
  const [manualChartToken, setManualChartToken] = useState<string>(
    NATIVE_TOKEN_ADDRESS
  );
  const [execDraft, setExecDraft] = useState<HeroSwapDraftChange | null>(null);

  // Honor #quantum-lab hash links from /docs directly into the Quantum Lab tab
  useEffect(() => {
    const syncHash = () => {
      if (typeof window !== "undefined" && window.location.hash === "#quantum-lab") {
        setActiveTab("quantum");
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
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

  const handleDraftChange = useCallback(
    (draft: HeroSwapDraftChange | CreateDealDraftChartState) => {
      setExecDraft(draft);
    },
    []
  );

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

  const openBookOffers = useMemo(() => {
    const q = search.trim().toLowerCase();

    return desk.offers.filter((offer) => {
      if (!showClosed && offer.status !== "OPEN") return false;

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
  }, [desk.offers, filter, showClosed, search]);

  const myOffers = useMemo(() => {
    if (!address) return [];
    const walletLower = address.toLowerCase();
    return desk.offers.filter(
      (offer) =>
        offer.maker.toLowerCase() === walletLower ||
        (offer.isPrivate && offer.taker.toLowerCase() === walletLower)
    );
  }, [desk.offers, address]);

  const selectedDeal = useMemo(() => {
    if (!selectedDealId) return null;
    return desk.offers.find((o) => o.id === selectedDealId) ?? null;
  }, [selectedDealId, desk.offers]);

  const chartBinding = useMemo((): {
    tokenAddress: string;
    overlay: OtcChartOverlay | null;
    subtitle?: string;
  } => {
    if (chartSource === "manual") {
      return {
        tokenAddress: manualChartToken,
        overlay: null,
        subtitle: "Market Spot Feed · Click any deal or edit ticket to overlay OTC strike",
      };
    }

    if (chartSource === "deal" && selectedDeal) {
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
        subtitle: `Deal #${selectedDeal.id} · ${selectedDeal.sellToken.symbol} → ${selectedDeal.buyToken.symbol}`,
      };
    }

    if (execDraft) {
      return {
        tokenAddress: execDraft.sellTokenAddress,
        overlay:
          execDraft.otcPriceUsd !== null
            ? {
                priceUsd: execDraft.otcPriceUsd,
                spreadPct: execDraft.spreadPct,
                label: "TICKET OTC STRIKE",
              }
            : null,
        subtitle: `Synced to Execution Ticket · ${execDraft.sellSymbol}`,
      };
    }

    return {
      tokenAddress: NATIVE_TOKEN_ADDRESS,
      overlay: null,
    };
  }, [chartSource, manualChartToken, selectedDeal, execDraft]);

  const isMakerOf = (offer: HydratedOffer) =>
    Boolean(address && offer.maker.toLowerCase() === address.toLowerCase());

  const canMakerCancel = (offer: HydratedOffer) =>
    isMakerOf(offer) &&
    !offer.cancelled &&
    BigInt(offer.remainingSellAmount) > 0n;

  return (
    <div className="relative min-h-screen text-[#F6F5FC]">
      <div
        aria-hidden="true"
        className="hero-mesh pointer-events-none absolute inset-x-0 top-0 h-[340px]"
      />

      <DeskHeader
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        initialTokenCa={initialTokenCa}
      />

      <main className="relative z-10 mx-auto w-full max-w-[1680px] px-4 pt-4 pb-10 sm:px-6 lg:px-8">
        {/* Compact Terminal Telemetry Top Bar */}
        <section
          aria-label="Terminal Telemetry"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.15] bg-[#2A2348]/80 px-4 py-2.5 shadow-[0_12px_32px_-18px_rgba(10,7,26,0.6)] backdrop-blur-2xl"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs tabular-nums">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9790B8]">
                Active
              </span>
              <span className="font-bold text-[#F6F5FC]">
                {desk.summary.openCount}
              </span>
              {desk.summary.openVolumeUsd > 0 ? (
                <span className="rounded-full bg-[#7C3AED]/25 px-2 py-0.5 text-[10px] font-bold text-[#DDD6FE]">
                  {formatUsd(desk.summary.openVolumeUsd, true)}
                </span>
              ) : null}
            </div>

            <span className="hidden h-3.5 w-px bg-white/[0.12] sm:inline-block" />

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9790B8]">
                Total Offers
              </span>
              <span className="font-bold text-[#F6F5FC]">
                {desk.summary.totalOffers}
              </span>
            </div>

            <span className="hidden h-3.5 w-px bg-white/[0.12] sm:inline-block" />

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9790B8]">
                Settled
              </span>
              <span className="font-bold text-[#F6F5FC]">
                {desk.summary.settledCount}
              </span>
            </div>

            <span className="hidden h-3.5 w-px bg-white/[0.12] md:inline-block" />

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9790B8]">
                Flat Fee
              </span>
              <span className="font-bold text-[#C4B5FD]">0.50%</span>
              <span className="hidden text-[10px] text-[#9790B8] sm:inline">
                (0% create/cancel)
              </span>
            </div>

            <span className="hidden h-3.5 w-px bg-white/[0.12] lg:inline-block" />

            <a
              href={explorerAddressUrl(ML_DSA_65_PRECOMPILE)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/35 bg-[#10B981]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#6EE7B7] transition-colors hover:border-[#6EE7B7]/60"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#34D399] status-dot-live" />
              <span>ML-DSA-65 Precompile: Active</span>
            </a>
          </div>

          <div className="flex items-center gap-2">
            {chartSource !== "draft" ? (
              <button
                type="button"
                onClick={() => setChartSource("draft")}
                className="cursor-pointer rounded-full border border-[#A78BFA]/40 bg-[#7C3AED]/20 px-3 py-1 font-mono text-[11px] font-semibold text-[#DDD6FE] hover:bg-[#7C3AED]/30"
              >
                Sync Chart to Ticket
              </button>
            ) : null}
            <button
              type="button"
              disabled={refreshing}
              onClick={refreshDesk}
              className="btn-secondary cursor-pointer px-3.5 py-1.5 font-mono text-[11px]"
            >
              {refreshing ? "Syncing..." : "Refresh"}
            </button>
          </div>
        </section>

        {actionError ? (
          <div className="mb-4 rounded-2xl border border-[#FB7185]/40 bg-[#F43F5E]/15 px-4 py-2.5 font-mono text-xs text-[#FDA4AF]">
            {actionError}
          </div>
        ) : null}

        {/* Above-the-Fold Split-Pane Trading Grid */}
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
          {/* LEFT / MAIN WORKSPACE PANE */}
          <div className="min-w-0 space-y-5">
            {/* Top Panel: Live Market Chart + Synced OTC Strike Overlay */}
            <LiveTokenChart
              tokenAddress={chartBinding.tokenAddress}
              otcOverlay={chartBinding.overlay}
              subtitle={chartBinding.subtitle}
              onSelectQuickToken={(addr) => {
                setManualChartToken(addr);
                setChartSource("manual");
              }}
            />

            {/* Bottom Panel: Cohesive Tabbed Terminal Book */}
            <section className="overflow-hidden rounded-2xl border border-white/[0.15] bg-[#2A2348]/80 shadow-[0_20px_50px_-24px_rgba(10,7,26,0.65)] backdrop-blur-2xl">
              {/* Terminal Tab Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.1] bg-white/[0.03] px-4 py-3">
                <div
                  role="tablist"
                  aria-label="Terminal Orderbook Views"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      {
                        id: "open",
                        label: "Open Deals",
                        count: desk.summary.openCount,
                      },
                      {
                        id: "mine",
                        label: "My Offers",
                        count: isConnected ? myOffers.length : undefined,
                      },
                      {
                        id: "settlements",
                        label: "Settlements",
                        count: desk.settlements.length,
                      },
                      {
                        id: "quantum",
                        label: "Quantum Lab",
                        count: undefined,
                      },
                    ] as const
                  ).map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-[-0.01em] transition-all ${
                          active
                            ? "border-[#A78BFA]/55 bg-[#7C3AED]/30 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
                            : "border-transparent bg-transparent text-[#C4BFE0] hover:bg-white/[0.06] hover:text-white"
                        }`}
                      >
                        <span>{tab.label}</span>
                        {tab.count !== undefined ? (
                          <span
                            className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                              active
                                ? "bg-white/15 text-white"
                                : "bg-white/[0.07] text-[#9790B8]"
                            }`}
                          >
                            {tab.count}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Inline Filters when on Open Deals Tab */}
                {activeTab === "open" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter symbol, #ID, 0x..."
                      aria-label="Filter open deals"
                      className="w-44 rounded-full border border-white/[0.15] bg-[#1A1533]/90 px-3.5 py-1.5 font-mono text-[11px] text-[#F8F7FE] placeholder-[#B0A8D4] focus:border-[#C4B5FD] focus:outline-none sm:w-52"
                    />
                    <button
                      type="button"
                      onClick={() => setShowClosed((v) => !v)}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                        showClosed
                          ? "border-[#A78BFA]/45 bg-[#7C3AED]/25 text-[#EDE9FE]"
                          : "border-white/[0.1] bg-white/[0.04] text-[#C4BFE0] hover:text-white"
                      }`}
                    >
                      {showClosed ? "All States" : "+ Closed"}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* TAB 1: OPEN DEALS ORDERBOOK */}
              {activeTab === "open" ? (
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] px-4 py-2.5">
                    {(
                      [
                        { id: "all", label: "All Pairs" },
                        { id: "quantum", label: "ML-DSA-65 Quantum" },
                        { id: "discounted", label: "Discounted" },
                        { id: "usdg", label: "USDG" },
                        { id: "okb", label: "OKB" },
                      ] as const
                    ).map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setFilter(chip.id)}
                        className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-[10.5px] font-semibold transition-colors ${
                          filter === chip.id
                            ? "border-[#A78BFA]/55 bg-[#7C3AED]/25 text-[#EDE9FE]"
                            : "border-white/[0.1] bg-white/[0.04] text-[#C4BFE0] hover:border-[#A78BFA]/35 hover:text-white"
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-white/[0.09] bg-white/[0.025] font-mono text-[10px] uppercase tracking-widest text-[#9790B8]">
                          <th className="px-4 py-3">Pair / ID</th>
                          <th className="px-4 py-3 text-right">Size (Sell)</th>
                          <th className="px-4 py-3 text-right">Ask (Quote)</th>
                          <th className="px-4 py-3 text-right">
                            OTC Price / Spread
                          </th>
                          <th className="px-4 py-3">Guard / Terms</th>
                          <th className="px-4 py-3 text-right">Expiry</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.07] font-mono text-xs tabular-nums">
                        {openBookOffers.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-4 py-10 text-center font-sans text-sm text-[#9790B8]"
                            >
                              {desk.summary.openCount === 0 && !showClosed
                                ? "No open OTC offers on X Layer right now. Use the docked execution ticket on the right to post the first fixed-price deal."
                                : "No deals match your active filter."}
                            </td>
                          </tr>
                        ) : (
                          openBookOffers.map((offer) => {
                            const remainingAskWei = computeRemainingAsk(offer);
                            const isFocused =
                              chartSource === "deal" &&
                              selectedDealId === offer.id;

                            return (
                              <tr
                                key={offer.id}
                                onClick={() => {
                                  setSelectedDealId(offer.id);
                                  setChartSource("deal");
                                }}
                                className={`cursor-pointer transition-colors ${
                                  isFocused
                                    ? "bg-[#7C3AED]/18"
                                    : "hover:bg-[#7C3AED]/10"
                                }`}
                              >
                                <td className="px-4 py-3.5">
                                  <div className="flex items-center gap-2.5">
                                    <TokenAvatar
                                      symbol={offer.sellToken.symbol}
                                      address={offer.sellToken.address}
                                      logoURI={offer.sellToken.logoURI}
                                      size="sm"
                                    />
                                    <div>
                                      <div className="flex items-center gap-1.5 font-display text-sm font-bold text-[#F6F5FC]">
                                        <span>
                                          {offer.sellToken.symbol} /{" "}
                                          {offer.buyToken.symbol}
                                        </span>
                                        <span className="font-mono text-[11px] font-semibold text-[#C4B5FD]">
                                          #{offer.id}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-[#9790B8]">
                                        {offer.sellToken.isNative
                                          ? "Native OKB"
                                          : truncateAddress(
                                              offer.sellToken.address
                                            )}
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                <td className="px-4 py-3.5 text-right">
                                  <div className="font-semibold text-[#F6F5FC]">
                                    {formatTokenAmount(
                                      offer.status === "OPEN"
                                        ? offer.remainingSellAmount
                                        : offer.initialSellAmount,
                                      offer.sellToken.decimals
                                    )}{" "}
                                    {offer.sellToken.symbol}
                                  </div>
                                  {offer.fillProgressPct > 0 ? (
                                    <div className="text-[10px] text-[#9790B8]">
                                      {offer.fillProgressPct.toFixed(0)}% filled
                                    </div>
                                  ) : null}
                                </td>

                                <td className="px-4 py-3.5 text-right">
                                  <div className="font-semibold text-[#F6F5FC]">
                                    {formatTokenAmount(
                                      remainingAskWei,
                                      offer.buyToken.decimals
                                    )}{" "}
                                    {offer.buyToken.symbol}
                                  </div>
                                  <div className="text-[10px] text-[#9790B8]">
                                    {formatUsd(offer.dealValueUsd)}
                                  </div>
                                </td>

                                <td className="px-4 py-3.5 text-right">
                                  <div className="font-semibold text-[#F6F5FC]">
                                    {offer.otcUnitPriceUsd !== null
                                      ? formatUnitPrice(offer.otcUnitPriceUsd)
                                      : `${formatQuoteRatio(offer.otcUnitPriceInQuote)} ${offer.buyToken.symbol}`}
                                  </div>
                                  <div className="mt-1 flex justify-end">
                                    <SpreadBadge
                                      spreadPct={offer.spreadPct}
                                      compact
                                    />
                                  </div>
                                </td>

                                <td className="px-4 py-3.5">
                                  <div className="flex flex-wrap items-center gap-1">
                                    {offer.isQuantumGuarded ? (
                                      <QuantumBadge compact />
                                    ) : (
                                      <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#C4BFE0]">
                                        ECDSA
                                      </span>
                                    )}
                                    <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#9790B8]">
                                      {offer.allowPartialFill
                                        ? "PARTIAL"
                                        : "AON"}
                                    </span>
                                    {offer.isPrivate ? (
                                      <span className="rounded-full border border-[#F472B6]/40 bg-[#EC4899]/18 px-2 py-0.5 text-[10px] text-[#FBCFE8]">
                                        PRIVATE
                                      </span>
                                    ) : null}
                                    <LiquidityWarningBadge
                                      sizeVsLiquidityPct={
                                        offer.sizeVsLiquidityPct
                                      }
                                    />
                                  </div>
                                </td>

                                <td className="px-4 py-3.5 text-right text-[#C4BFE0]">
                                  {offer.status === "OPEN" ? (
                                    formatCountdown(offer.expiry, nowSec)
                                  ) : (
                                    <StatusBadge status={offer.status} />
                                  )}
                                </td>

                                <td
                                  className="px-4 py-3.5 text-right"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="flex justify-end gap-1.5">
                                    {canMakerCancel(offer) ? (
                                      <button
                                        type="button"
                                        disabled={cancellingId === offer.id}
                                        onClick={() =>
                                          handleInlineCancel(offer)
                                        }
                                        className="btn-danger cursor-pointer px-2.5 py-1 text-[11px]"
                                      >
                                        {cancellingId === offer.id
                                          ? "..."
                                          : "Cancel"}
                                      </button>
                                    ) : null}
                                    <Link
                                      href={`/deal/${offer.id}`}
                                      className={
                                        offer.status === "OPEN"
                                          ? "btn-primary px-3 py-1 text-[11px]"
                                          : "btn-secondary px-3 py-1 text-[11px]"
                                      }
                                    >
                                      {offer.status === "OPEN"
                                        ? "Fill / Inspect ↗"
                                        : "Inspect ↗"}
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
                </div>
              ) : null}

              {/* TAB 2: MY OFFERS */}
              {activeTab === "mine" ? (
                <div>
                  {!isConnected ? (
                    <div className="px-6 py-12 text-center">
                      <div className="font-display text-base font-bold text-[#F6F5FC]">
                        Connect your wallet to manage your active and past OTC
                        offers.
                      </div>
                      <p className="mt-1.5 text-xs text-[#9790B8]">
                        Cancel any unfilled offer with 0% fee and instant 100%
                        escrow refund—even on Quantum-Guarded offers.
                      </p>
                    </div>
                  ) : myOffers.length === 0 ? (
                    <div className="px-6 py-12 text-center">
                      <div className="font-display text-base font-bold text-[#F6F5FC]">
                        No offers found for {truncateAddress(address || "")}
                      </div>
                      <p className="mt-1.5 text-xs text-[#9790B8]">
                        Offers you create or private deals assigned to your
                        address will appear here.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[740px] border-collapse text-left font-mono text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.09] bg-white/[0.025] text-[10px] uppercase tracking-widest text-[#9790B8]">
                            <th className="px-4 py-3">Deal</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Remaining</th>
                            <th className="px-4 py-3 text-right">Asking</th>
                            <th className="px-4 py-3">Guard</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.07]">
                          {myOffers.map((offer) => (
                            <tr
                              key={offer.id}
                              className="transition-colors hover:bg-[#7C3AED]/10"
                            >
                              <td className="px-4 py-3.5 font-bold text-[#F6F5FC]">
                                <Link
                                  href={`/deal/${offer.id}`}
                                  className="hover:text-[#C4B5FD]"
                                >
                                  #{offer.id} · {offer.sellToken.symbol}/
                                  {offer.buyToken.symbol}
                                </Link>
                              </td>
                              <td className="px-4 py-3.5">
                                <StatusBadge status={offer.status} />
                              </td>
                              <td className="px-4 py-3.5 text-right text-[#F6F5FC]">
                                {formatTokenAmount(
                                  offer.remainingSellAmount,
                                  offer.sellToken.decimals
                                )}{" "}
                                {offer.sellToken.symbol}
                              </td>
                              <td className="px-4 py-3.5 text-right text-[#C4BFE0]">
                                {formatTokenAmount(
                                  computeRemainingAsk(offer),
                                  offer.buyToken.decimals
                                )}{" "}
                                {offer.buyToken.symbol}
                              </td>
                              <td className="px-4 py-3.5">
                                {offer.isQuantumGuarded ? (
                                  <QuantumBadge compact />
                                ) : (
                                  <span className="text-[#9790B8]">ECDSA</span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                <div className="flex justify-end gap-2">
                                  {canMakerCancel(offer) ? (
                                    <button
                                      type="button"
                                      disabled={cancellingId === offer.id}
                                      onClick={() => handleInlineCancel(offer)}
                                      className="btn-danger cursor-pointer px-3 py-1 text-[11px]"
                                    >
                                      {cancellingId === offer.id
                                        ? "Refunding..."
                                        : "Cancel (0% Fee)"}
                                    </button>
                                  ) : null}
                                  <Link
                                    href={`/deal/${offer.id}`}
                                    className="btn-secondary px-3 py-1 text-[11px]"
                                  >
                                    Ticket ↗
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : null}

              {/* TAB 3: SETTLEMENTS */}
              {activeTab === "settlements" ? (
                <div>
                  {desk.settlements.length === 0 ? (
                    <div className="px-5 py-10 text-center font-mono text-xs text-[#9790B8]">
                      No OfferFilled settlements recorded yet on{" "}
                      {truncateAddress(ESCROW_ADDRESS)}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[700px] border-collapse text-left font-mono text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.09] bg-white/[0.025] text-[10px] uppercase tracking-widest text-[#9790B8]">
                            <th className="px-5 py-3">Deal</th>
                            <th className="px-5 py-3">Taker</th>
                            <th className="px-5 py-3 text-right">
                              Sell Filled
                            </th>
                            <th className="px-5 py-3 text-right">Quote Paid</th>
                            <th className="px-5 py-3 text-right">
                              Fee (0.50%)
                            </th>
                            <th className="px-5 py-3 text-right">
                              Settlement / Link
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.07]">
                          {desk.settlements.map((s, idx) => (
                            <tr
                              key={`${s.txHash ?? s.source ?? "state"}-${s.offerId}-${idx}`}
                              className="hover:bg-[#7C3AED]/10"
                            >
                              <td className="px-5 py-3.5 font-semibold text-[#F6F5FC]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Link
                                    href={`/deal/${s.offerId}`}
                                    className="hover:text-[#C4B5FD]"
                                  >
                                    Deal #{s.offerId}
                                  </Link>
                                  {s.isQuantumVerified ? (
                                    <QuantumBadge compact />
                                  ) : null}
                                </div>
                              </td>
                              <td className="px-5 py-3.5 text-[#C4BFE0]">
                                {s.taker ? (
                                  <a
                                    href={explorerAddressUrl(s.taker)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:text-[#C4B5FD]"
                                  >
                                    {truncateAddress(s.taker)} ↗
                                  </a>
                                ) : (
                                  <span className="text-[#9790B8]">
                                    Public Taker
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-right text-[#F6F5FC]">
                                {formatTokenAmount(
                                  s.fillSellAmount,
                                  s.sellDecimals
                                )}{" "}
                                {s.sellSymbol}
                              </td>
                              <td className="px-5 py-3.5 text-right text-[#F6F5FC]">
                                {formatTokenAmount(s.buyPaid, s.buyDecimals)}{" "}
                                {s.buySymbol}
                              </td>
                              <td className="px-5 py-3.5 text-right text-[#9790B8]">
                                {formatTokenAmount(s.feeAmount, s.buyDecimals)}{" "}
                                {s.buySymbol}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                  {s.txHash ? (
                                    <>
                                      <a
                                        href={explorerTxUrl(s.txHash)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-semibold text-[#C4B5FD] hover:underline"
                                      >
                                        OKLink Tx ↗
                                      </a>
                                      <Link
                                        href={`/deal/${s.offerId}`}
                                        className="btn-secondary px-2.5 py-1 text-[10.5px]"
                                      >
                                        View Deal ↗
                                      </Link>
                                    </>
                                  ) : (
                                    <>
                                      <span
                                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                          s.isFullFill === false
                                            ? "border-[#A78BFA]/40 bg-[#7C3AED]/20 text-[#DDD6FE]"
                                            : "border-[#34D399]/35 bg-[#10B981]/15 text-[#6EE7B7]"
                                        }`}
                                      >
                                        {s.isFullFill === false
                                          ? "Partial Fill"
                                          : "On-Chain Settled"}
                                      </span>
                                      <a
                                        href={explorerAddressUrl(ESCROW_ADDRESS)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[11px] font-semibold text-[#B0A8D4] hover:text-white hover:underline"
                                      >
                                        Escrow ↗
                                      </a>
                                      <Link
                                        href={`/deal/${s.offerId}`}
                                        className="btn-secondary px-2.5 py-1 text-[10.5px]"
                                      >
                                        Deal #{s.offerId} ↗
                                      </Link>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : null}

              {/* TAB 4: EMBEDDED QUANTUM VERIFIER LAB */}
              {activeTab === "quantum" ? (
                <QuantumVerifierLab embedded />
              ) : null}
            </section>
          </div>

          {/* RIGHT / DOCKED EXECUTION PANEL (Sticky on Desktop) */}
          <aside
            aria-label="OTC Execution Panel"
            className="min-w-0 xl:sticky xl:top-[100px]"
          >
            {viewMode === "basic" ? (
              <HeroSwapStage
                docked
                liveOffers={desk.offers}
                initialSpotPrices={initialSpotPrices}
                onDealCreated={refreshDesk}
                onDraftChange={handleDraftChange}
              />
            ) : (
              <CreateDealForm
                onDealCreated={refreshDesk}
                onDraftChange={handleDraftChange}
              />
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
