"use client";

import { useEffect, useState } from "react";
import {
  useAccount,
  useChainId,
  useConnect,
  useConnectors,
  useDisconnect,
  useSwitchChain,
} from "wagmi";
import { explorerAddressUrl, XLAYER_CHAIN_ID } from "@/lib/constants";
import { truncateAddress } from "@/lib/format";

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
}

export function WalletModal({ open, onClose }: WalletModalProps) {
  const { address, isConnected, connector: activeConnector } = useAccount();
  const chainId = useChainId();
  const connectors = useConnectors();
  const { connect, isPending, error, reset } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const wrongChain = isConnected && chainId !== XLAYER_CHAIN_ID;

  const dedupedConnectors = (() => {
    const named = connectors.filter(
      (c) => c.id !== "injected" && c.name.toLowerCase() !== "injected"
    );
    const seen = new Set<string>();
    const list = [];
    for (const c of named) {
      const key = c.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(c);
      }
    }
    const generic = connectors.find(
      (c) => c.id === "injected" || c.name.toLowerCase() === "injected"
    );
    if (generic) {
      list.push(generic);
    }
    return list;
  })();

  const handleCopy = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Wallet Connection"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-white/[0.16] bg-[#2A2348]/95 text-[#F8F7FE] shadow-[0_32px_90px_-18px_rgba(10,7,26,0.75),0_0_48px_-14px_rgba(139,92,246,0.45)] backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-[#A78BFA]" />
            <span className="font-display text-base font-bold tracking-[-0.025em] text-[#F4F3FA]">
              {isConnected ? "Connected Wallet" : "Connect Wallet"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            className="cursor-pointer rounded-full px-2.5 py-1 text-base text-[#9C96B5] transition-colors hover:bg-white/[0.08] hover:text-white"
            aria-label="Close wallet dialog"
          >
            ×
          </button>
        </div>

        <div className="p-5">
          {isConnected && address ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[#9C96B5]">
                  <span>{activeConnector?.name || "Browser Wallet"}</span>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      wrongChain ? "text-[#FDA4AF]" : "text-[#C4B5FD]"
                    }`}
                  >
                    {wrongChain ? `CHAIN ${chainId}` : "X LAYER 196"}
                  </span>
                </div>
                <div className="mt-2 font-mono text-sm tabular-nums text-[#F4F3FA] break-all">
                  {address}
                </div>
                <div className="mt-3.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="btn-secondary cursor-pointer px-3.5 py-1.5 text-xs"
                  >
                    {copied ? "Copied" : "Copy Address"}
                  </button>
                  <a
                    href={explorerAddressUrl(address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary px-3.5 py-1.5 text-xs"
                  >
                    OKLink ↗
                  </a>
                </div>
              </div>

              {wrongChain ? (
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={() => switchChain({ chainId: XLAYER_CHAIN_ID })}
                  className="btn-primary w-full cursor-pointer px-4 py-2.5 text-sm"
                >
                  {isSwitching
                    ? "Switching Network..."
                    : "Switch to X Layer (196)"}
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  disconnect();
                  onClose();
                }}
                className="btn-danger w-full cursor-pointer px-4 py-2.5 text-xs"
              >
                Disconnect {truncateAddress(address)}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="mb-3 text-xs leading-relaxed text-[#B5B0CC]">
                Native EIP-6963 browser wallet discovery for X Layer Mainnet
                (196). Works with OKX Wallet, MetaMask, Rabby, and compatible
                injected signers.
              </p>

              {dedupedConnectors.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4 text-xs text-[#B5B0CC]">
                  No injected EVM wallet detected in this browser. Install OKX
                  Wallet, MetaMask, or Rabby to sign deals on X Layer (196).
                </div>
              ) : (
                dedupedConnectors.map((connector) => (
                  <button
                    key={connector.uid}
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      connect(
                        { connector, chainId: XLAYER_CHAIN_ID },
                        {
                          onSuccess: () => onClose(),
                        }
                      )
                    }
                    className="flex w-full cursor-pointer items-center justify-between rounded-2xl border border-white/[0.09] bg-white/[0.04] px-4 py-3.5 text-left transition-all hover:border-[#A78BFA]/45 hover:bg-[#7C3AED]/15 active:scale-[0.985] disabled:opacity-50"
                  >
                    <span className="text-sm font-semibold tracking-[-0.01em] text-[#F4F3FA]">
                      {connector.name === "Injected"
                        ? "Browser Injected Wallet"
                        : connector.name}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-[#C4B5FD]">
                      {isPending ? "Connecting..." : "Connect →"}
                    </span>
                  </button>
                ))
              )}

              {error ? (
                <div className="mt-3 rounded-2xl border border-[#FB7185]/35 bg-[#F43F5E]/15 p-3 font-mono text-[11px] text-[#FDA4AF]">
                  {error.message.split("\n")[0]}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
