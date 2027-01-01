"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ESCROW_ADDRESS,
  explorerAddressUrl,
  GITHUB_REPO_URL,
  ML_DSA_65_PRECOMPILE,
} from "@/lib/constants";
import type { TokenCaConfig } from "@/lib/token-config";
import { QuantumMark } from "./BrandMarks";
import { DeskHeader } from "./DeskHeader";
import { SpotlightCard } from "./SpotlightCard";

const SECURITY_SCAN_BASE = `${GITHUB_REPO_URL}/tree/main/security-scan`;
const SECURITY_SCAN_BLOB_BASE = `${GITHUB_REPO_URL}/blob/main/security-scan`;
const PRECOMPILE_DISPLAY = "0x786C617965720000000000000000000000000100";

const DOC_SECTIONS = [
  { id: "overview", label: "01. Protocol Overview" },
  { id: "escrow-security", label: "02. Non-Custodial Escrow" },
  { id: "post-quantum", label: "03. Native ML-DSA-65" },
  { id: "fees-math", label: "04. Fees & Math" },
  { id: "security-scan", label: "05. Open Security Scan" },
  { id: "verify-onchain", label: "06. Verify On-Chain" },
] as const;

const TRUST_GUARANTEES = [
  {
    title: "No Owner / Admin Key",
    tag: "ZERO CUSTODY",
    body: "There is no Ownable role and zero privileged custody functions. Escrowed balances can only move to a valid taker or back to the original maker.",
  },
  {
    title: "No Pause Switch",
    tag: "UNSTOPPABLE",
    body: "No circuit-breaker or pause modifier exists anywhere in the contract. Active deals and maker cancellations cannot be frozen.",
  },
  {
    title: "No Emergency Sweep",
    tag: "NO DRAIN PATH",
    body: "The escrow has no token sweep, rescue, or arbitrary withdraw method. Every wei in custody is strictly accounted per offerId.",
  },
  {
    title: "No Upgrade Proxy",
    tag: "IMMUTABLE CODE",
    body: "Deployed directly as immutable bytecode on X Layer Mainnet (196)—not a UUPS, Transparent, or Beacon proxy.",
  },
  {
    title: "Unconditional Maker Cancel",
    tag: "0% FEE REFUND",
    body: "cancelOffer(offerId) returns 100% of unfilled tokens at 0% fee anytime, even on Quantum-Guarded offers—so a lost PQ key never traps funds.",
  },
] as const;

const SCAN_TABS = [
  {
    id: "summary",
    label: "Scan Summary",
    command:
      "forge test -vv && slither contracts/ && aderyn . # commit 81939fa",
    lines: [
      {
        status: "pass",
        text: "Forge Tests: 36/36 passed (21 PQ + 15 v1) — incl. 256-run fuzz solvency invariants",
      },
      {
        status: "pass",
        text: "Slither 0.11.6: 0 confirmed issues (2 High / 9 Medium / 5 Low / 19 Info triaged)",
      },
      {
        status: "pass",
        text: "Aderyn 0.6.8: 0 confirmed issues (2 High / 3 Low triaged)",
      },
      {
        status: "note",
        text: "Verdict: No finding lets anyone but maker or taker move escrow.",
      },
    ],
  },
  {
    id: "forge",
    label: "Forge (36/36)",
    command: "forge test --match-contract BlockDeskEscrow -vv",
    lines: [
      {
        status: "pass",
        text: "BlockDeskEscrowPQTest: 21 passed, 0 failed (ML-DSA-65 precompile, replay nonce, expiry, partial fills, fee-on-transfer, fuzz solvency)",
      },
      {
        status: "pass",
        text: "BlockDeskEscrowTest (v1): 15 passed, 0 failed (atomic DvP, private taker, maker refund, ceil rounding)",
      },
      {
        status: "note",
        text: "Fuzz runs: 256 randomized partial-fill sequences verifying zero dust loss and exact escrow solvency.",
      },
    ],
  },
  {
    id: "static",
    label: "Slither & Aderyn",
    command: "slither contracts/BlockDeskEscrowPQ.sol && aderyn .",
    lines: [
      {
        status: "pass",
        text: "abi.encodePacked precompile call: fixed-length inputs (1,952B PK + 3,309B Sig + 32B digest) — zero hash-collision vector",
      },
      {
        status: "pass",
        text: "Balance-delta ERC-20 accounting: wrapped in OpenZeppelin ReentrancyGuard (CEI + nonReentrant) for fee-on-transfer safety",
      },
      {
        status: "pass",
        text: "External native OKB transfer: direct push to maker/feeRecipient inside nonReentrant; standard EOAs & OKB-capable multisigs supported",
      },
    ],
  },
] as const;

const CAST_COMMANDS = [
  {
    id: "code",
    title: "1. Inspect Deployed Immutable Bytecode",
    description:
      "Confirm non-empty bytecode at the verified X Layer Mainnet (196) escrow address.",
    cmd: `cast code ${ESCROW_ADDRESS} --rpc-url https://rpc.xlayer.tech`,
  },
  {
    id: "fee",
    title: "2. Verify Hardcoded 0.50% Settlement Fee (FEE_BPS = 50)",
    description:
      "Read the compile-time constant directly from chain state (50 / 10,000 = 0.50%).",
    cmd: `cast call ${ESCROW_ADDRESS} "FEE_BPS()(uint16)" --rpc-url https://rpc.xlayer.tech`,
  },
  {
    id: "offers",
    title: "3. Read Live On-Chain Offer Counter",
    description:
      "Query nextOfferId() to see how many OTC offers have been created on mainnet.",
    cmd: `cast call ${ESCROW_ADDRESS} "nextOfferId()(uint256)" --rpc-url https://rpc.xlayer.tech`,
  },
] as const;

function ShieldCheckIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-[#C4B5FD]"
    >
      <path
        d="M12 3L4.5 6.2V11.8C4.5 16.4 7.7 20.4 12 21.6C16.3 20.4 19.5 16.4 19.5 11.8V6.2L12 3Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M9 12.2L11.1 14.3L15.4 9.8"
        stroke="#6EE7B7"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DocsClient({
  initialTokenCa,
}: {
  initialTokenCa?: TokenCaConfig;
}) {
  const [activeScanTab, setActiveScanTab] =
    useState<(typeof SCAN_TABS)[number]["id"]>("summary");
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const currentScanTab =
    SCAN_TABS.find((t) => t.id === activeScanTab) ?? SCAN_TABS[0];

  const handleCopyCommand = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(id);
      setTimeout(() => setCopiedCmd(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="relative min-h-screen text-[#F4F3FA]">
      <div
        aria-hidden="true"
        className="hero-mesh pointer-events-none absolute inset-x-0 top-0 h-[520px]"
      />

      <DeskHeader initialTokenCa={initialTokenCa} />

      <main className="relative z-10 mx-auto w-full max-w-[1680px] px-4 pt-8 pb-16 sm:px-6 lg:px-10 lg:pt-12">
        {/* Top Hero Banner */}
        <div className="mb-8 flex flex-col justify-between gap-6 border-b border-white/[0.08] pb-8 lg:flex-row lg:items-end">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-[#A78BFA]/35 bg-[#7C3AED]/15 px-3.5 py-1.5 font-mono text-[11px] font-bold tracking-wider text-[#DDD6FE]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/offbook-mark.png"
                alt="Offbook"
                className="h-4 w-4 object-contain"
              />
              <span>TECHNICAL &amp; SECURITY DOCUMENTATION · X LAYER (196)</span>
            </div>
            <h1 className="font-display text-4xl font-extrabold leading-[1.04] tracking-[-0.045em] text-[#F4F3FA] sm:text-5xl lg:text-[3.5rem]">
              Non-custodial OTC escrow,{" "}
              <span className="bg-gradient-to-r from-[#A78BFA] via-[#D946EF] to-[#EC4899] bg-clip-text text-transparent">
                verified down to the bytecode.
              </span>
            </h1>
            <p className="text-base font-medium leading-relaxed text-[#B5B0CC] sm:text-lg">
              Everything makers, takers, and integrators need to verify
              Offbook&apos;s atomic Delivery-vs-Payment settlement, native
              FIPS-204 ML-DSA-65 post-quantum guards, and open-source scan
              reports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link href="/terminal" className="btn-swap-primary px-5 py-3 text-xs sm:text-sm">
              Launch Terminal →
            </Link>
            <a
              href={explorerAddressUrl(ESCROW_ADDRESS)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary px-5 py-3 text-xs sm:text-sm"
            >
              Inspect Escrow on OKLink ↗
            </a>
          </div>
        </div>

        {/* Mobile Compact Pill Section Index */}
        <nav
          aria-label="Documentation Sections"
          className="mb-8 flex gap-2 overflow-x-auto pb-2 lg:hidden"
        >
          {DOC_SECTIONS.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="shrink-0 rounded-full border border-white/[0.1] bg-white/[0.04] px-3.5 py-1.5 font-mono text-[11px] font-semibold text-[#B5B0CC] transition-colors hover:border-[#A78BFA]/45 hover:text-white"
            >
              {sec.label}
            </a>
          ))}
        </nav>

        {/* Main 2-Column Documentation Layout */}
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)]">
          {/* Desktop Sticky Left Index */}
          <aside className="hidden lg:sticky lg:top-28 lg:block">
            <div className="rounded-2xl border border-white/[0.14] bg-[#2A2348]/80 p-4 backdrop-blur-2xl">
              <div className="mb-3 flex items-center gap-2 px-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#8C86A8]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#A78BFA]" />
                On This Page
              </div>
              <nav className="space-y-1">
                {DOC_SECTIONS.map((sec) => (
                  <a
                    key={sec.id}
                    href={`#${sec.id}`}
                    className="block rounded-xl px-3 py-2 font-mono text-xs font-medium text-[#B5B0CC] transition-colors hover:bg-[#7C3AED]/15 hover:text-white"
                  >
                    {sec.label}
                  </a>
                ))}
              </nav>

              <div className="mt-4 border-t border-white/[0.08] pt-4 px-2 space-y-2.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#8C86A8]">
                  Quick Links
                </div>
                <a
                  href={explorerAddressUrl(ESCROW_ADDRESS)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block font-mono text-[11px] font-semibold text-[#C4B5FD] hover:underline"
                >
                  OKLink Escrow Contract ↗
                </a>
                <a
                  href={SECURITY_SCAN_BASE}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block font-mono text-[11px] font-semibold text-[#C4B5FD] hover:underline"
                >
                  GitHub Security Scan ↗
                </a>
                <Link
                  href="/terminal#quantum-lab"
                  className="block font-mono text-[11px] font-semibold text-[#6EE7B7] hover:underline"
                >
                  Live ML-DSA-65 Lab →
                </Link>
              </div>
            </div>
          </aside>

          {/* Right Documentation Content Column */}
          <div className="min-w-0 space-y-14">
            {/* SECTION 1: Protocol Overview & Zero-Chart-Impact Settlement */}
            <section id="overview" className="scroll-mt-28 space-y-5">
              <div className="space-y-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#C4B5FD]">
                  01 · PROTOCOL OVERVIEW
                </span>
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.035em] text-[#F4F3FA] sm:text-3xl">
                  Zero-Chart-Impact Settlement on X Layer (196)
                </h2>
                <p className="max-w-3xl text-sm leading-relaxed text-[#B5B0CC] sm:text-base">
                  Selling a large token position through an AMM pool drains
                  liquidity curves, invites MEV sandwiching, and prints a public
                  red candle that spooks the market. Offbook replaces pool
                  routing with deterministic{" "}
                  <strong className="text-[#F4F3FA]">
                    Delivery-vs-Payment (DvP)
                  </strong>{" "}
                  escrow: the maker locks tokens at an exact fixed price in
                  USDG, native OKB, or any ERC-20, and a counterparty settles
                  atomically in a single X Layer transaction.
                </p>
              </div>

              {/* Visual #1 — Inline SVG Architecture Diagram ("Atomic Delivery-vs-Payment Flow") */}
              <SpotlightCard className="p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#DDD6FE]">
                    Architecture Diagram · Atomic Delivery-vs-Payment Flow
                  </div>
                  <span className="rounded-full border border-[#34D399]/35 bg-[#10B981]/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#6EE7B7]">
                    SINGLE-TX ATOMIC SWAP
                  </span>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-white/[0.14] bg-[#1A1533] p-3 sm:p-4">
                  <svg
                    viewBox="0 0 920 340"
                    className="h-auto w-full min-w-[680px]"
                    role="img"
                    aria-label="Atomic Delivery-vs-Payment Flow diagram showing Maker locking sellToken in BlockDeskEscrowPQ, sharing a deal ticket, Taker settling with buyToken for 99.50% to Maker and 0.50% fee while receiving 100% of filled sellToken, plus Maker unconditional 0% cancel refund path"
                  >
                    <defs>
                      <linearGradient id="dvpViolet" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#7C3AED" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#D946EF" stopOpacity="0.12" />
                      </linearGradient>
                      <linearGradient id="dvpEmerald" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.1" />
                      </linearGradient>
                      <marker
                        id="arrowViolet"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M0 1L10 5L0 9Z" fill="#A78BFA" />
                      </marker>
                      <marker
                        id="arrowEmerald"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M0 1L10 5L0 9Z" fill="#34D399" />
                      </marker>
                      <marker
                        id="arrowCyan"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M0 1L10 5L0 9Z" fill="#38BDF8" />
                      </marker>
                      <marker
                        id="arrowRose"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M0 1L10 5L0 9Z" fill="#FB7185" />
                      </marker>
                    </defs>

                    {/* Maker Node */}
                    <rect
                      x="24"
                      y="36"
                      width="190"
                      height="112"
                      rx="16"
                      fill="#120E22"
                      stroke="#A78BFA"
                      strokeOpacity="0.5"
                      strokeWidth="1.5"
                    />
                    <text x="44" y="64" fill="#C4B5FD" fontSize="11" fontFamily="monospace" fontWeight="700">
                      01 · MAKER
                    </text>
                    <text x="44" y="88" fill="#F4F3FA" fontSize="16" fontFamily="sans-serif" fontWeight="700">
                      Seller Wallet
                    </text>
                    <text x="44" y="110" fill="#B5B0CC" fontSize="11.5" fontFamily="monospace">
                      Locks sellToken
                    </text>
                    <text x="44" y="128" fill="#8C86A8" fontSize="10.5" fontFamily="monospace">
                      0% Create Fee
                    </text>

                    {/* Immutable Escrow Core Node */}
                    <rect
                      x="325"
                      y="24"
                      width="270"
                      height="136"
                      rx="18"
                      fill="url(#dvpViolet)"
                      stroke="#C084FC"
                      strokeOpacity="0.7"
                      strokeWidth="1.6"
                    />
                    <text x="348" y="52" fill="#E9D5FF" fontSize="11" fontFamily="monospace" fontWeight="700">
                      02 · IMMUTABLE ESCROW
                    </text>
                    <text x="348" y="76" fill="#FFFFFF" fontSize="16" fontFamily="sans-serif" fontWeight="800">
                      BlockDeskEscrowPQ
                    </text>
                    <text x="348" y="98" fill="#DDD6FE" fontSize="11" fontFamily="monospace">
                      0xb874...198C · X Layer 196
                    </text>
                    <text x="348" y="118" fill="#B5B0CC" fontSize="11" fontFamily="monospace">
                      ReentrancyGuard · Non-Upgradeable
                    </text>
                    <text x="348" y="138" fill="#6EE7B7" fontSize="11" fontFamily="monospace">
                      Mints /deal/[id] settlement slip
                    </text>

                    {/* Taker Node */}
                    <rect
                      x="706"
                      y="36"
                      width="190"
                      height="112"
                      rx="16"
                      fill="url(#dvpEmerald)"
                      stroke="#34D399"
                      strokeOpacity="0.55"
                      strokeWidth="1.5"
                    />
                    <text x="726" y="64" fill="#6EE7B7" fontSize="11" fontFamily="monospace" fontWeight="700">
                      03 · TAKER
                    </text>
                    <text x="726" y="88" fill="#F4F3FA" fontSize="16" fontFamily="sans-serif" fontWeight="700">
                      Buyer Wallet
                    </text>
                    <text x="726" y="110" fill="#B5B0CC" fontSize="11.5" fontFamily="monospace">
                      Sends buyToken
                    </text>
                    <text x="726" y="128" fill="#6EE7B7" fontSize="10.5" fontFamily="monospace">
                      Receives 100% sellToken
                    </text>

                    {/* Arrow: Maker -> Escrow */}
                    <path
                      d="M214 78 L319 78"
                      stroke="#A78BFA"
                      strokeWidth="2"
                      markerEnd="url(#arrowViolet)"
                    />
                    <text x="228" y="68" fill="#DDD6FE" fontSize="10.5" fontFamily="monospace">
                      createOffer()
                    </text>

                    {/* Arrow: Taker -> Escrow (buyToken) */}
                    <path
                      d="M706 72 L601 72"
                      stroke="#38BDF8"
                      strokeWidth="2"
                      markerEnd="url(#arrowCyan)"
                    />
                    <text x="612" y="62" fill="#7DD3FC" fontSize="10.5" fontFamily="monospace">
                      buyToken (100%)
                    </text>

                    {/* Arrow: Escrow -> Taker (sellToken) */}
                    <path
                      d="M595 112 L700 112"
                      stroke="#34D399"
                      strokeWidth="2"
                      markerEnd="url(#arrowEmerald)"
                    />
                    <text x="606" y="130" fill="#6EE7B7" fontSize="10.5" fontFamily="monospace">
                      sellToken (100%)
                    </text>

                    {/* Atomic Settlement Distribution Box (Bottom Right) */}
                    <rect
                      x="325"
                      y="214"
                      width="360"
                      height="100"
                      rx="16"
                      fill="#0E1120"
                      stroke="#38BDF8"
                      strokeOpacity="0.45"
                      strokeWidth="1.4"
                    />
                    <text x="346" y="240" fill="#7DD3FC" fontSize="11" fontFamily="monospace" fontWeight="700">
                      ATOMIC SINGLE-TX QUOTE SPLIT
                    </text>
                    <text x="346" y="264" fill="#F4F3FA" fontSize="13" fontFamily="monospace" fontWeight="700">
                      → 99.50% buyToken → Maker Wallet
                    </text>
                    <text x="346" y="286" fill="#C4B5FD" fontSize="12" fontFamily="monospace">
                      →  0.50% fee (FEE_BPS=50) → feeRecipient
                    </text>
                    <text x="346" y="304" fill="#8C86A8" fontSize="10.5" fontFamily="monospace">
                      Zero AMM routing · Zero chart price impact
                    </text>

                    {/* Arrow Escrow -> Atomic Split */}
                    <path
                      d="M460 160 L460 208"
                      stroke="#38BDF8"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                      markerEnd="url(#arrowCyan)"
                    />

                    {/* Escape Hatch Box (Bottom Left) */}
                    <rect
                      x="24"
                      y="214"
                      width="255"
                      height="100"
                      rx="16"
                      fill="#190E18"
                      stroke="#FB7185"
                      strokeOpacity="0.45"
                      strokeWidth="1.4"
                    />
                    <text x="44" y="240" fill="#FDA4AF" fontSize="11" fontFamily="monospace" fontWeight="700">
                      UNCONDITIONAL ESCAPE PATH
                    </text>
                    <text x="44" y="264" fill="#F4F3FA" fontSize="13" fontFamily="monospace" fontWeight="700">
                      Maker → cancelOffer(id)
                    </text>
                    <text x="44" y="286" fill="#FBCFE8" fontSize="11.5" fontFamily="monospace">
                      100% Unfilled Refund · 0% Fee
                    </text>
                    <text x="44" y="304" fill="#8C86A8" fontSize="10.5" fontFamily="monospace">
                      Works anytime, no PQ key needed
                    </text>

                    {/* Arrow Escrow -> Escape Hatch */}
                    <path
                      d="M365 160 C365 190 152 178 152 208"
                      fill="none"
                      stroke="#FB7185"
                      strokeWidth="1.8"
                      strokeDasharray="5 4"
                      markerEnd="url(#arrowRose)"
                    />
                  </svg>
                </div>
              </SpotlightCard>
            </section>

            {/* SECTION 2: Non-Custodial Escrow Security */}
            <section id="escrow-security" className="scroll-mt-28 space-y-6">
              <div className="space-y-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#C4B5FD]">
                  02 · NON-CUSTODIAL ESCROW SECURITY
                </span>
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.035em] text-[#F4F3FA] sm:text-3xl">
                  BlockDeskEscrowPQ.sol Contract Specification
                </h2>
                <p className="max-w-3xl text-sm leading-relaxed text-[#B5B0CC] sm:text-base">
                  Designed around minimal surface area and strict custody
                  isolation. Every deposit is measured via post-transfer
                  balance-delta accounting so fee-on-transfer ERC-20 tokens
                  cannot create insolvencies, and partial fills round quote
                  requirements up via{" "}
                  <span className="font-mono text-xs text-[#DDD6FE]">
                    Math.mulDiv(..., Math.Rounding.Ceil)
                  </span>{" "}
                  so makers never suffer rounding extraction.
                </p>
              </div>

              {/* Contract Details Table */}
              <div className="overflow-x-auto rounded-2xl border border-white/[0.14] bg-[#2A2348]/80 backdrop-blur-2xl">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <tbody className="divide-y divide-white/[0.07]">
                    <tr>
                      <th className="w-56 bg-white/[0.025] px-5 py-3.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Network
                      </th>
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#F4F3FA]">
                        X Layer Mainnet (Chain ID 196)
                      </td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Escrow Contract
                      </th>
                      <td className="px-5 py-3.5 font-mono font-semibold">
                        <a
                          href={explorerAddressUrl(ESCROW_ADDRESS)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#C4B5FD] hover:underline break-all"
                        >
                          {ESCROW_ADDRESS} ↗
                        </a>
                        <span className="ml-2 inline-flex rounded-full border border-[#34D399]/35 bg-[#10B981]/15 px-2 py-0.5 text-[10px] text-[#6EE7B7]">
                          Sourcify Verified
                        </span>
                      </td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Reentrancy Protection
                      </th>
                      <td className="px-5 py-3.5 text-[#D4CEE8]">
                        OpenZeppelin{" "}
                        <span className="font-mono text-[#F4F3FA]">
                          ReentrancyGuard
                        </span>{" "}
                        + Checks-Effects-Interactions across create, fill, and
                        cancel paths.
                      </td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Fee-on-Transfer Safety
                      </th>
                      <td className="px-5 py-3.5 text-[#D4CEE8]">
                        Balance-delta accounting records exact received tokens
                        on deposit, preventing deficit accounting on taxed
                        ERC-20s.
                      </td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Partial Fill Rounding
                      </th>
                      <td className="px-5 py-3.5 text-[#D4CEE8]">
                        <span className="font-mono text-[#F4F3FA]">
                          Math.mulDiv(fillSellAmount, initialBuyAmount,
                          initialSellAmount, Math.Rounding.Ceil)
                        </span>{" "}
                        protects makers against dust-fill rounding drain.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Visual #2 — "What Nobody Can Do" Trust Matrix Grid */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#F4F3FA]">
                    &ldquo;What Nobody Can Do&rdquo; — Custody Trust Matrix
                  </h3>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#6EE7B7]">
                    VERIFIED IN CONTRACT SOURCE
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {TRUST_GUARANTEES.map((item) => (
                    <SpotlightCard key={item.title} className="p-5">
                      <div className="flex items-center justify-between gap-2">
                        <ShieldCheckIcon />
                        <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#C4B5FD]">
                          {item.tag}
                        </span>
                      </div>
                      <h4 className="mt-3.5 font-display text-base font-extrabold tracking-[-0.02em] text-[#F4F3FA]">
                        {item.title}
                      </h4>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#B5B0CC]">
                        {item.body}
                      </p>
                    </SpotlightCard>
                  ))}
                </div>
              </div>
            </section>

            {/* SECTION 3: Post-Quantum Security (Native FIPS-204 ML-DSA-65) */}
            <section id="post-quantum" className="scroll-mt-28 space-y-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#E9D5FF]">
                    <QuantumMark size={13} />
                    <span>03 · POST-QUANTUM SECURITY</span>
                  </div>
                  <h2 className="font-display text-2xl font-extrabold tracking-[-0.035em] text-[#F4F3FA] sm:text-3xl">
                    Native FIPS-204 ML-DSA-65 Settlement Guards
                  </h2>
                </div>
                <Link
                  href="/terminal#quantum-lab"
                  className="btn-primary shrink-0 px-4 py-2.5 text-xs"
                >
                  Test Live Precompile in Terminal →
                </Link>
              </div>

              <p className="max-w-3xl text-sm leading-relaxed text-[#B5B0CC] sm:text-base">
                High-value OTC escrows often sit open across public channels and
                institutional desks. While outer EVM transactions still rely on
                secp256k1 ECDSA, Offbook adds defense-in-depth against future
                ECDSA key-recovery (&ldquo;harvest now, decrypt later&rdquo;)
                and compromised hot signers by letting makers bind an offer to a{" "}
                <strong className="text-[#F4F3FA]">
                  NIST FIPS-204 ML-DSA-65
                </strong>{" "}
                lattice public key. Instead of slow, gas-prohibitive Solidity
                emulation,{" "}
                <span className="font-mono text-xs text-[#DDD6FE]">
                  BlockDeskEscrowPQ
                </span>{" "}
                executes a direct{" "}
                <span className="font-mono text-xs text-[#DDD6FE]">
                  staticcall
                </span>{" "}
                to X Layer&apos;s native post-quantum precompile at{" "}
                <span className="font-mono text-xs text-[#DDD6FE]">
                  {PRECOMPILE_DISPLAY}
                </span>
                .
              </p>

              {/* Visual #3 — Inline SVG Diagram ("ML-DSA-65 On-Chain Verification Pipeline") */}
              <SpotlightCard className="p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#E9D5FF]">
                    Pipeline Diagram · ML-DSA-65 On-Chain Verification
                  </div>
                  <span className="rounded-full border border-[#D946EF]/40 bg-[#D946EF]/18 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#F5D0FE]">
                    5,293-BYTE PRECOMPILE PAYLOAD
                  </span>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-white/[0.14] bg-[#1A1533] p-3 sm:p-4">
                  <svg
                    viewBox="0 0 940 270"
                    className="h-auto w-full min-w-[700px]"
                    role="img"
                    aria-label="ML-DSA-65 On-Chain Verification Pipeline showing createOfferQuantum storing keccak256 public key hash, Maker signing domain-separated QUANTUM_FILL_TYPEHASH digest, fillOfferQuantum invoking native X Layer precompile 0x786C...0100 with 1952B PK + 3309B Sig + 32B Digest returning 1, consuming single-use nonce, and executing atomic DvP fill"
                  >
                    <defs>
                      <linearGradient id="pqCard" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#9333EA" stopOpacity="0.3" />
                        <stop offset="100%" stopColor="#EC4899" stopOpacity="0.14" />
                      </linearGradient>
                      <marker
                        id="pqArrow"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M0 1L10 5L0 9Z" fill="#C084FC" />
                      </marker>
                      <marker
                        id="pqArrowGreen"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M0 1L10 5L0 9Z" fill="#34D399" />
                      </marker>
                    </defs>

                    {/* Step 1 */}
                    <rect
                      x="18"
                      y="32"
                      width="196"
                      height="148"
                      rx="15"
                      fill="#120E22"
                      stroke="#A78BFA"
                      strokeOpacity="0.5"
                      strokeWidth="1.5"
                    />
                    <text x="34" y="58" fill="#C4B5FD" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                      STEP 1 · COMMIT KEY
                    </text>
                    <text x="34" y="80" fill="#FFFFFF" fontSize="13.5" fontFamily="monospace" fontWeight="700">
                      createOfferQuantum()
                    </text>
                    <text x="34" y="106" fill="#B5B0CC" fontSize="11" fontFamily="monospace">
                      Stores on-chain:
                    </text>
                    <text x="34" y="126" fill="#DDD6FE" fontSize="11" fontFamily="monospace">
                      pqPubKeyHash =
                    </text>
                    <text x="34" y="144" fill="#DDD6FE" fontSize="11" fontFamily="monospace">
                      keccak256(1,952B PK)
                    </text>
                    <text x="34" y="166" fill="#8C86A8" fontSize="10" fontFamily="monospace">
                      32 bytes in storage
                    </text>

                    {/* Arrow 1->2 */}
                    <path
                      d="M214 106 L246 106"
                      stroke="#C084FC"
                      strokeWidth="2"
                      markerEnd="url(#pqArrow)"
                    />

                    {/* Step 2 */}
                    <rect
                      x="252"
                      y="32"
                      width="210"
                      height="148"
                      rx="15"
                      fill="#120E22"
                      stroke="#D946EF"
                      strokeOpacity="0.55"
                      strokeWidth="1.5"
                    />
                    <text x="268" y="58" fill="#F0ABFC" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                      STEP 2 · SIGN PASS
                    </text>
                    <text x="268" y="80" fill="#FFFFFF" fontSize="13" fontFamily="monospace" fontWeight="700">
                      QUANTUM_FILL_TYPEHASH
                    </text>
                    <text x="268" y="104" fill="#B5B0CC" fontSize="10.5" fontFamily="monospace">
                      Domain-separated digest:
                    </text>
                    <text x="268" y="122" fill="#E9D5FF" fontSize="10.5" fontFamily="monospace">
                      chainId · escrow · offerId
                    </text>
                    <text x="268" y="140" fill="#E9D5FF" fontSize="10.5" fontFamily="monospace">
                      signedTaker · maxFillAmount
                    </text>
                    <text x="268" y="158" fill="#E9D5FF" fontSize="10.5" fontFamily="monospace">
                      nonce · sigDeadline
                    </text>

                    {/* Arrow 2->3 */}
                    <path
                      d="M462 106 L494 106"
                      stroke="#C084FC"
                      strokeWidth="2"
                      markerEnd="url(#pqArrow)"
                    />

                    {/* Step 3 */}
                    <rect
                      x="500"
                      y="24"
                      width="224"
                      height="164"
                      rx="16"
                      fill="url(#pqCard)"
                      stroke="#E879F9"
                      strokeOpacity="0.7"
                      strokeWidth="1.6"
                    />
                    <text x="516" y="50" fill="#F5D0FE" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                      STEP 3 · NATIVE PRECOMPILE
                    </text>
                    <text x="516" y="72" fill="#FFFFFF" fontSize="13.5" fontFamily="monospace" fontWeight="700">
                      fillOfferQuantum()
                    </text>
                    <text x="516" y="94" fill="#DDD6FE" fontSize="10.5" fontFamily="monospace">
                      staticcall 0x786C...0100
                    </text>
                    <text x="516" y="116" fill="#FFFFFF" fontSize="10.5" fontFamily="monospace">
                      [1,952B PK || 3,309B Sig
                    </text>
                    <text x="516" y="132" fill="#FFFFFF" fontSize="10.5" fontFamily="monospace">
                      || 32B Digest] = 5,293B
                    </text>
                    <rect
                      x="516"
                      y="148"
                      width="190"
                      height="26"
                      rx="8"
                      fill="#10B981"
                      fillOpacity="0.22"
                      stroke="#34D399"
                      strokeOpacity="0.6"
                    />
                    <text x="530" y="165" fill="#6EE7B7" fontSize="11" fontFamily="monospace" fontWeight="700">
                      RETURNS 0x000...0001
                    </text>

                    {/* Arrow 3->4 */}
                    <path
                      d="M724 106 L756 106"
                      stroke="#34D399"
                      strokeWidth="2"
                      markerEnd="url(#pqArrowGreen)"
                    />

                    {/* Step 4 */}
                    <rect
                      x="762"
                      y="32"
                      width="160"
                      height="148"
                      rx="15"
                      fill="#0C1B18"
                      stroke="#34D399"
                      strokeOpacity="0.55"
                      strokeWidth="1.5"
                    />
                    <text x="778" y="58" fill="#6EE7B7" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                      STEP 4 · SETTLE
                    </text>
                    <text x="778" y="82" fill="#FFFFFF" fontSize="13.5" fontFamily="sans-serif" fontWeight="700">
                      Atomic DvP Fill
                    </text>
                    <text x="778" y="106" fill="#A7F3D0" fontSize="10.5" fontFamily="monospace">
                      Nonce burned:
                    </text>
                    <text x="778" y="124" fill="#D1FAE5" fontSize="10" fontFamily="monospace">
                      usedQuantumNonces
                    </text>
                    <text x="778" y="140" fill="#D1FAE5" fontSize="10" fontFamily="monospace">
                      [offerId][nonce]=1
                    </text>
                    <text x="778" y="164" fill="#6EE7B7" fontSize="10.5" fontFamily="monospace">
                      Zero replay possible
                    </text>

                    {/* Bottom note bar */}
                    <rect
                      x="18"
                      y="212"
                      width="904"
                      height="38"
                      rx="12"
                      fill="#100D1C"
                      stroke="#FFFFFF"
                      strokeOpacity="0.09"
                    />
                    <text x="36" y="235" fill="#B5B0CC" fontSize="11.5" fontFamily="monospace">
                      Quantum Pass URLs carry the signed lattice payload in the client-side #pq=... fragment so signatures never hit web server logs.
                    </text>
                  </svg>
                </div>
              </SpotlightCard>

              {/* ML-DSA-65 Specifications Table */}
              <div className="overflow-x-auto rounded-2xl border border-white/[0.14] bg-[#2A2348]/80 backdrop-blur-2xl">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <tbody className="divide-y divide-white/[0.07] font-mono">
                    <tr>
                      <th className="w-56 bg-white/[0.025] px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Algorithm
                      </th>
                      <td className="px-5 py-3.5 font-semibold text-[#F4F3FA]">
                        NIST FIPS-204 ML-DSA-65 (Dilithium3 lattice signature)
                      </td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Native Precompile
                      </th>
                      <td className="px-5 py-3.5 font-semibold">
                        <a
                          href={explorerAddressUrl(ML_DSA_65_PRECOMPILE)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#C4B5FD] hover:underline break-all"
                        >
                          {PRECOMPILE_DISPLAY} ↗
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Public Key Length
                      </th>
                      <td className="px-5 py-3.5 text-[#F4F3FA]">1,952 bytes</td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Signature Length
                      </th>
                      <td className="px-5 py-3.5 text-[#F4F3FA]">3,309 bytes</td>
                    </tr>
                    <tr>
                      <th className="bg-white/[0.025] px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]">
                        Replay Protection
                      </th>
                      <td className="px-5 py-3.5 text-[#DDD6FE]">
                        usedQuantumNonces[offerId][nonce] (single-use per offer)
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* SECTION 4: Fee Structure & Settlement Math */}
            <section id="fees-math" className="scroll-mt-28 space-y-6">
              <div className="space-y-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#C4B5FD]">
                  04 · FEE STRUCTURE &amp; SETTLEMENT MATH
                </span>
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.035em] text-[#F4F3FA] sm:text-3xl">
                  Hardcoded 0.50% Fill Fee. Zero Hidden Friction.
                </h2>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-white/[0.14] bg-[#2A2348]/80 backdrop-blur-2xl">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-white/[0.03] font-mono text-[10px] uppercase tracking-widest text-[#8C86A8]">
                      <th className="px-5 py-3.5">Action</th>
                      <th className="px-5 py-3.5">Protocol Fee</th>
                      <th className="px-5 py-3.5">Mechanism</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.07]">
                    <tr>
                      <td className="px-5 py-3.5 font-semibold text-[#F4F3FA]">
                        Create Offer
                      </td>
                      <td className="px-5 py-3.5 font-mono font-bold text-[#6EE7B7]">
                        0%
                      </td>
                      <td className="px-5 py-3.5 text-[#B5B0CC]">
                        Escrow full sell amount with zero listing fee.
                      </td>
                    </tr>
                    <tr>
                      <td className="px-5 py-3.5 font-semibold text-[#F4F3FA]">
                        Cancel Offer
                      </td>
                      <td className="px-5 py-3.5 font-mono font-bold text-[#6EE7B7]">
                        0%
                      </td>
                      <td className="px-5 py-3.5 text-[#B5B0CC]">
                        Maker reclaims 100% of unfilled balance anytime.
                      </td>
                    </tr>
                    <tr>
                      <td className="px-5 py-3.5 font-semibold text-[#F4F3FA]">
                        Settled Fill
                      </td>
                      <td className="px-5 py-3.5 font-mono font-bold text-[#C4B5FD]">
                        0.50% (FEE_BPS = 50)
                      </td>
                      <td className="px-5 py-3.5 text-[#B5B0CC]">
                        Compile-time constant deducted solely from filled quote
                        amount (99.50% to Maker, 0.50% to feeRecipient).
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <SpotlightCard className="p-5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#C4B5FD]">
                    SOLE PRIVILEGED ROLE
                  </div>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#F4F3FA]">
                    2-Step feeRecipient Rotation Only
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#B5B0CC]">
                    The only mutable configuration in{" "}
                    <span className="font-mono text-[#F4F3FA]">
                      BlockDeskEscrowPQ
                    </span>{" "}
                    is the address that receives the 0.50% settlement fee,
                    protected by a 2-step handover (
                    <span className="font-mono text-[#DDD6FE]">
                      proposeFeeRecipient
                    </span>{" "}
                    →{" "}
                    <span className="font-mono text-[#DDD6FE]">
                      acceptFeeRecipient
                    </span>
                    ). This role has zero ability to touch escrowed principal,
                    alter <span className="font-mono">FEE_BPS</span>, or pause
                    offers.
                  </p>
                </SpotlightCard>

                <SpotlightCard className="p-5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#F9A8D4]">
                    SMART-CONTRACT WALLET NOTE
                  </div>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#F4F3FA]">
                    Native OKB Compatibility
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#B5B0CC]">
                    Standard EOAs and OKB-capable multisigs work seamlessly with
                    both native OKB and ERC-20 offers. Custom smart-contract
                    makers that cannot receive native OKB (missing{" "}
                    <span className="font-mono text-[#F4F3FA]">receive()</span>/
                    <span className="font-mono text-[#F4F3FA]">fallback()</span>
                    ) should use ERC-20 tokens (such as WOKB or USDG) rather
                    than native OKB, as native OKB payouts and refunds push
                    directly to the maker address.
                  </p>
                </SpotlightCard>
              </div>
            </section>

            {/* SECTION 5: Automated Security Scan (Open Source) */}
            <section id="security-scan" className="scroll-mt-28 space-y-6">
              <div className="space-y-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#6EE7B7]">
                  05 · AUTOMATED SECURITY SCAN (OPEN SOURCE)
                </span>
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.035em] text-[#F4F3FA] sm:text-3xl">
                  Reproducible Public Reports — Commit{" "}
                  <span className="font-mono text-[#C4B5FD]">81939fa</span>
                </h2>
              </div>

              {/* Visual #4 — Interactive Dark Terminal Scan Card */}
              <div className="overflow-hidden rounded-3xl border border-white/[0.16] bg-gradient-to-b from-[#2A2348]/90 via-[#231D3E]/92 to-[#1D1836]/95 shadow-[0_28px_72px_-20px_rgba(10,7,26,0.72)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-white/[0.03] px-5 py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#F43F5E]/80" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]/80" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]/80" />
                    </div>
                    <span className="font-mono text-xs text-[#9C96B5]">
                      security-scan · commit 81939fa
                    </span>
                  </div>

                  <div className="flex items-center gap-1 rounded-full border border-white/[0.1] bg-black/40 p-1">
                    {SCAN_TABS.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveScanTab(tab.id)}
                        className={`cursor-pointer rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition-colors ${
                          activeScanTab === tab.id
                            ? "bg-[#7C3AED] text-white"
                            : "text-[#8C86A8] hover:text-white"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-4 p-5 font-mono text-xs sm:p-6">
                  <div className="text-[#8C86A8]">
                    <span className="text-[#A78BFA]">$</span>{" "}
                    {currentScanTab.command}
                  </div>
                  <div className="space-y-2.5">
                    {currentScanTab.lines.map((line, i) => (
                      <div
                        key={i}
                        className={`rounded-xl border px-4 py-3 ${
                          line.status === "pass"
                            ? "border-[#34D399]/25 bg-[#10B981]/10 text-[#D1FAE5]"
                            : "border-[#A78BFA]/25 bg-[#7C3AED]/12 text-[#EDE9FE]"
                        }`}
                      >
                        <span className="mr-2 font-bold">
                          {line.status === "pass" ? "✓" : "→"}
                        </span>
                        {line.text}
                      </div>
                    ))}
                  </div>

                  {/* Direct links to all 4 public files */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { file: "README.md", label: "README.md ↗" },
                          { file: "slither.txt", label: "slither.txt ↗" },
                          {
                            file: "aderyn-report.md",
                            label: "aderyn-report.md ↗",
                          },
                          { file: "forge-test.txt", label: "forge-test.txt ↗" },
                        ] as const
                      ).map((f) => (
                        <a
                          key={f.file}
                          href={`${SECURITY_SCAN_BLOB_BASE}/${f.file}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-full border border-white/[0.12] bg-white/[0.05] px-3 py-1 text-[11px] font-semibold text-[#DDD6FE] transition-colors hover:border-[#A78BFA]/50 hover:bg-[#7C3AED]/20 hover:text-white"
                        >
                          {f.label}
                        </a>
                      ))}
                    </div>
                    <a
                      href={SECURITY_SCAN_BASE}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold text-[#C4B5FD] hover:underline"
                    >
                      Browse /security-scan ↗
                    </a>
                  </div>
                </div>
              </div>

              {/* Triaged Static-Analysis Summary Table */}
              <div className="overflow-x-auto rounded-2xl border border-white/[0.14] bg-[#2A2348]/80 backdrop-blur-2xl">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-white/[0.03] font-mono text-[10px] uppercase tracking-widest text-[#8C86A8]">
                      <th className="px-5 py-3">Tool</th>
                      <th className="px-5 py-3">Flagged Detector</th>
                      <th className="px-5 py-3">Triage Resolution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.07]">
                    <tr>
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#C4B5FD]">
                        Slither / Aderyn
                      </td>
                      <td className="px-5 py-3.5 font-mono text-[#F4F3FA]">
                        abi.encodePacked() on precompile call
                      </td>
                      <td className="px-5 py-3.5 text-[#B5B0CC]">
                        False positive. Input lengths are strictly enforced
                        beforehand (1,952B PK, 3,309B Sig, 32B digest) to match
                        X Layer&apos;s raw byte precompile ABI.
                      </td>
                    </tr>
                    <tr>
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#C4B5FD]">
                        Slither 0.11.6
                      </td>
                      <td className="px-5 py-3.5 font-mono text-[#F4F3FA]">
                        Reentrancy / external calls in balance-delta deposit
                      </td>
                      <td className="px-5 py-3.5 text-[#B5B0CC]">
                        Mitigated. All state-mutating functions carry
                        OpenZeppelin{" "}
                        <span className="font-mono text-[#F4F3FA]">
                          nonReentrant
                        </span>{" "}
                        and follow Checks-Effects-Interactions.
                      </td>
                    </tr>
                    <tr>
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#C4B5FD]">
                        Aderyn 0.6.8
                      </td>
                      <td className="px-5 py-3.5 font-mono text-[#F4F3FA]">
                        Native value push in fill / cancel
                      </td>
                      <td className="px-5 py-3.5 text-[#B5B0CC]">
                        Expected behavior for EOAs and OKB-capable multisigs;
                        smart-contract wallets unable to receive native OKB
                        should quote/sell ERC-20 tokens.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 font-mono text-[11px] text-[#9C96B5]">
                <strong className="text-[#F4F3FA]">Transparency Notice:</strong>{" "}
                Automated static analysis of the public source code. Not a
                third-party manual audit.
              </div>
            </section>

            {/* SECTION 6: Verify On-Chain Yourself */}
            <section id="verify-onchain" className="scroll-mt-28 space-y-5">
              <div className="space-y-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#C4B5FD]">
                  06 · VERIFY ON-CHAIN YOURSELF
                </span>
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.035em] text-[#F4F3FA] sm:text-3xl">
                  Don&apos;t trust the UI—query X Layer directly.
                </h2>
                <p className="max-w-3xl text-sm leading-relaxed text-[#B5B0CC]">
                  Run these Foundry{" "}
                  <span className="font-mono text-xs text-[#DDD6FE]">cast</span>{" "}
                  commands against X Layer Mainnet (196) to independently verify
                  the deployed bytecode, hardcoded fee basis points, and live
                  offer counter.
                </p>
              </div>

              <div className="space-y-4">
                {CAST_COMMANDS.map((item) => (
                  <div
                    key={item.id}
                    className="overflow-hidden rounded-2xl border border-white/[0.14] bg-[#1A1533]/92 shadow-[0_16px_40px_-20px_rgba(10,7,26,0.68)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-white/[0.025] px-4 py-3">
                      <div>
                        <div className="font-display text-sm font-bold text-[#F4F3FA]">
                          {item.title}
                        </div>
                        <div className="text-xs text-[#8C86A8]">
                          {item.description}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyCommand(item.id, item.cmd)}
                        className={`cursor-pointer rounded-full border px-3.5 py-1.5 font-mono text-[11px] font-semibold transition-all ${
                          copiedCmd === item.id
                            ? "border-[#34D399]/50 bg-[#10B981]/18 text-[#6EE7B7]"
                            : "border-white/[0.12] bg-white/[0.05] text-[#DDD6FE] hover:border-[#A78BFA]/50 hover:text-white"
                        }`}
                      >
                        {copiedCmd === item.id ? "Copied ✓" : "Copy Command"}
                      </button>
                    </div>
                    <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[#E9D5FF]">
                      <code>
                        <span className="select-none text-[#7C3AED]">$ </span>
                        {item.cmd}
                      </code>
                    </pre>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
