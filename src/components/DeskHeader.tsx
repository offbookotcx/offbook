"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount, useChainId, useSwitchChain } from "wagmi";
import { X_SOCIAL_URL, XLAYER_CHAIN_ID } from "@/lib/constants";
import { truncateAddress } from "@/lib/format";
import type { TokenCaConfig } from "@/lib/token-config";
import { XLayerMark, XSocialMark } from "./BrandMarks";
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

export function DeskHeader({
  viewMode,
  onViewModeChange,
  initialTokenCa,
}: DeskHeaderProps) {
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
      <header className="sticky top-0 z-40 border-b border-black/[0.08] bg-white/78 backdrop-blur-2xl">
        <div className="mx-auto flex h-20 w-full max-w-[1680px] items-center justify-between gap-2.5 px-4 sm:h-[84px] sm:gap-4 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link
              href="/"
              aria-label="Offbook Home"
              className="flex shrink-0 items-center transition-opacity hover:opacity-85"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/offbook-logo-horizontal-light.png"
                alt="Offbook"
                className="h-7 w-auto object-contain drop-shadow-sm sm:h-9 lg:h-10"
              />
            </Link>

            <span className="hidden h-5 w-px shrink-0 bg-black/[0.12] md:inline-block" />

            <div className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DDD6FE] bg-[#F3E8FF]/90 px-3 py-1.5 text-[#6D28D9] md:flex lg:gap-2 lg:px-3.5 lg:py-2">
              <XLayerMark size={16} />
              <span className="font-display text-xs font-bold tracking-[-0.015em] lg:text-sm">
                X Layer 196
              </span>
            </div>

            <TokenCaPill config={tokenCa} />
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Social Links */}
            <div className="hidden items-center gap-2 lg:flex">
              <a
                href={X_SOCIAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Offbook on X"
                title="Offbook on X"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-black/[0.09] bg-white/85 text-[#4B4859] transition-all hover:border-[#7C3AED]/35 hover:bg-white hover:text-[#0B0B0F]"
              >
                <XSocialMark size={19} />
              </a>
            </div>

            {viewMode && onViewModeChange ? (
              <div
                className="relative grid grid-cols-2 rounded-full border border-black/[0.09] bg-black/[0.05] p-1 text-sm font-bold"
                role="group"
                aria-label="Desk Display Mode"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-white shadow-[0_3px_12px_-3px_rgba(11,11,15,0.2)] transition-transform duration-200 ease-out"
                  style={{
                    transform:
                      viewMode === "pro" ? "translateX(100%)" : "translateX(0%)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => onViewModeChange("basic")}
                  className={`relative z-10 cursor-pointer px-4 py-1.5 tracking-[-0.015em] transition-colors ${
                    viewMode === "basic"
                      ? "text-[#0B0B0F]"
                      : "text-[#747085] hover:text-[#0B0B0F]"
                  }`}
                >
                  Basic
                </button>
                <button
                  type="button"
                  onClick={() => onViewModeChange("pro")}
                  className={`relative z-10 cursor-pointer px-4 py-1.5 tracking-[-0.015em] transition-colors ${
                    viewMode === "pro"
                      ? "text-[#0B0B0F]"
                      : "text-[#747085] hover:text-[#0B0B0F]"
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
                className="cursor-pointer rounded-full border border-[#FBCFE8] bg-[#FCE7F3] px-4 py-2.5 text-sm font-bold tracking-[-0.01em] text-[#BE185D] transition-all hover:bg-[#FBCFE8] active:scale-[0.975] disabled:opacity-50"
              >
                {isSwitching ? "Switching..." : "Switch to X Layer"}
              </button>
            ) : null}

            {isConnected && address ? (
              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                className="btn-secondary cursor-pointer px-4 py-2.5 font-mono text-xs font-bold tabular-nums sm:text-sm"
              >
                <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
                {truncateAddress(address, 6, 4)}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                className="btn-primary cursor-pointer px-5 py-2.5 text-sm sm:text-[15px]"
              >
                Connect Wallet
              </button>
            )}
          </div>
        </div>
      </header>

      <WalletModal open={walletOpen} onClose={() => setWalletOpen(false)} />
    </>
  );
}
