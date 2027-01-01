"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount, useChainId, useSwitchChain } from "wagmi";
import { GITHUB_REPO_URL, X_SOCIAL_URL, XLAYER_CHAIN_ID } from "@/lib/constants";
import { truncateAddress } from "@/lib/format";
import type { TokenCaConfig } from "@/lib/token-config";
import { GitHubMark, XLayerMark, XSocialMark } from "./BrandMarks";
import { TokenCaPill } from "./TokenCaPill";
import { WalletModal } from "./WalletModal";

export type DeskViewMode = "basic" | "pro";

interface DeskHeaderProps {
  viewMode?: DeskViewMode;
  onViewModeChange?: (mode: DeskViewMode) => void;
  initialTokenCa?: TokenCaConfig;
}

const DEFAULT_TOKEN_CA: TokenCaConfig = {
  ca: null,
  symbol: null,
  updatedAt: null,
};

const NAV_ITEMS = [
  { href: "/terminal", label: "Terminal" },
  { href: "/docs", label: "Docs" },
] as const;

export function DeskHeader({
  viewMode,
  onViewModeChange,
  initialTokenCa,
}: DeskHeaderProps) {
  const pathname = usePathname();
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const [walletOpen, setWalletOpen] = useState(false);
  const [tokenCa, setTokenCa] = useState<TokenCaConfig>(
    initialTokenCa ?? DEFAULT_TOKEN_CA
  );

  useEffect(() => {
    if (initialTokenCa) {
      setTokenCa(initialTokenCa);
    }
  }, [initialTokenCa]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/token-ca", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as TokenCaConfig;
        if (!cancelled && data && "ca" in data) {
          setTokenCa(data);
        }
      } catch {
        // Keep initial SSR token CA state on network hiccup
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const wrongChain = isConnected && chainId !== XLAYER_CHAIN_ID;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/[0.14] bg-[#1E1938]/82 backdrop-blur-2xl">
        <div className="mx-auto flex h-[74px] w-full max-w-[1680px] items-center justify-between gap-2.5 px-4 sm:h-[82px] sm:gap-4 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link
              href="/"
              aria-label="Offbook Home"
              className="flex shrink-0 items-center transition-opacity hover:opacity-90"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/offbook-logo-horizontal-dark.png"
                alt="Offbook"
                className="h-7 w-auto object-contain sm:h-9 lg:h-10"
              />
            </Link>

            <span className="hidden h-5 w-px shrink-0 bg-white/[0.12] sm:inline-block" />

            {/* Desktop Primary Navigation */}
            <nav
              aria-label="Primary Navigation"
              className="hidden items-center gap-1 sm:flex"
            >
              {NAV_ITEMS.map((item) => {
                const active =
                  pathname === item.href ||
                  pathname?.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-full px-3.5 py-1.5 text-sm font-semibold tracking-[-0.015em] transition-all ${
                      active
                        ? "border border-[#A78BFA]/35 bg-[#7C3AED]/20 text-[#EDE9FE] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                        : "border border-transparent text-[#D8D3F0] hover:bg-white/[0.09] hover:text-white"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#7C3AED]/35 bg-[#7C3AED]/15 px-3 py-1.5 text-[#DDD6FE] lg:flex lg:gap-2 lg:px-3.5">
              <XLayerMark size={15} />
              <span className="font-display text-xs font-bold tracking-[-0.015em]">
                X Layer 196
              </span>
            </div>

            <TokenCaPill config={tokenCa} className="hidden xl:inline-flex" />
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Social & Code Links */}
            <div className="hidden items-center gap-2 lg:flex">
              <a
                href={X_SOCIAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Offbook on X"
                title="Offbook on X"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.07] text-[#D8D3F0] transition-all hover:border-[#C4B5FD]/55 hover:bg-white/[0.13] hover:text-white"
              >
                <XSocialMark size={18} />
              </a>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Offbook on GitHub"
                title="Offbook Source & Escrow Code on GitHub"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.07] text-[#D8D3F0] transition-all hover:border-[#C4B5FD]/55 hover:bg-white/[0.13] hover:text-white"
              >
                <GitHubMark size={18} />
              </a>
            </div>

            {viewMode && onViewModeChange ? (
              <div
                className="relative grid grid-cols-2 rounded-full border border-white/[0.1] bg-white/[0.05] p-1 text-xs font-bold sm:text-sm"
                role="group"
                aria-label="Desk Display Mode"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-[#7C3AED]/85 shadow-[0_4px_14px_-3px_rgba(124,58,237,0.75)] transition-transform duration-200 ease-out"
                  style={{
                    transform:
                      viewMode === "pro" ? "translateX(100%)" : "translateX(0%)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => onViewModeChange("basic")}
                  className={`relative z-10 cursor-pointer px-3 py-1 tracking-[-0.015em] transition-colors sm:px-4 sm:py-1.5 ${
                    viewMode === "basic"
                      ? "text-white"
                      : "text-[#9C96B5] hover:text-white"
                  }`}
                >
                  Basic
                </button>
                <button
                  type="button"
                  onClick={() => onViewModeChange("pro")}
                  className={`relative z-10 cursor-pointer px-3 py-1 tracking-[-0.015em] transition-colors sm:px-4 sm:py-1.5 ${
                    viewMode === "pro"
                      ? "text-white"
                      : "text-[#9C96B5] hover:text-white"
                  }`}
                >
                  Pro
                </button>
              </div>
            ) : null}

            {wrongChain ? (
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => switchChain({ chainId: XLAYER_CHAIN_ID })}
                className="cursor-pointer rounded-full border border-[#FB7185]/40 bg-[#F43F5E]/15 px-3.5 py-2 text-xs font-bold tracking-[-0.01em] text-[#FDA4AF] transition-all hover:bg-[#F43F5E]/25 active:scale-[0.975] disabled:opacity-50 sm:px-4 sm:py-2.5 sm:text-sm"
              >
                {isSwitching ? "Switching..." : "Switch to X Layer"}
              </button>
            ) : null}

            {isConnected && address ? (
              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                className="btn-secondary cursor-pointer px-3.5 py-2 font-mono text-xs font-bold tabular-nums sm:px-4 sm:py-2.5 sm:text-sm"
              >
                <span className="h-2 w-2 rounded-full bg-[#A78BFA] status-dot-live" />
                {truncateAddress(address, 6, 4)}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                className="btn-primary cursor-pointer px-4 py-2 text-xs sm:px-5 sm:py-2.5 sm:text-sm"
              >
                Connect Wallet
              </button>
            )}
          </div>
        </div>

        {/* Mobile / Compact Sub-Bar for Navigation + Token CA Pill */}
        <div className="border-t border-white/[0.1] bg-[#1E1938]/76 px-4 py-2 sm:px-6 xl:hidden">
          <div className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center justify-between gap-2">
            <nav
              aria-label="Mobile Navigation"
              className="flex items-center gap-1.5 sm:hidden"
            >
              {NAV_ITEMS.map((item) => {
                const active =
                  pathname === item.href ||
                  pathname?.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                      active
                        ? "border border-[#A78BFA]/35 bg-[#7C3AED]/20 text-[#EDE9FE]"
                        : "border border-white/[0.08] bg-white/[0.04] text-[#A19BB8] hover:text-white"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-full border border-[#7C3AED]/30 bg-[#7C3AED]/15 px-2.5 py-1 text-[#DDD6FE] lg:hidden">
                <XLayerMark size={12} />
                <span className="font-mono text-[10px] font-bold">196</span>
              </div>
              <TokenCaPill config={tokenCa} />
            </div>
          </div>
        </div>
      </header>

      <WalletModal open={walletOpen} onClose={() => setWalletOpen(false)} />
    </>
  );
}
