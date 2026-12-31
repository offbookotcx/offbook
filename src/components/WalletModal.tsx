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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0B0F]/35 p-4 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Wallet Connection"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-black/[0.08] bg-white/95 text-[#0B0B0F] shadow-[0_28px_80px_-18px_rgba(124,58,237,0.28)] backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
            <span className="font-display text-base font-bold tracking-[-0.025em] text-[#0B0B0F]">
              {isConnected ? "Connected Wallet" : "Connect Wallet"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            className="cursor-pointer rounded-full px-2.5 py-1 text-base text-[#747085] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0F]"
            aria-label="Close wallet dialog"
          >
            ×
          </button>
        </div>

        <div className="p-5">
          {isConnected && address ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-black/[0.07] bg-[#FAF9FD] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[#747085]">
                  <span>{activeConnector?.name || "Browser Wallet"}</span>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      wrongChain ? "text-[#BE185D]" : "text-[#6D28D9]"
                    }`}
                  >
                    {wrongChain ? `CHAIN ${chainId}` : "X LAYER 196"}
                  </span>
                </div>
                <div className="mt-2 font-mono text-sm tabular-nums text-[#0B0B0F] break-all">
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
                    className="btn-secondary px-3.5 py-1.5 text-xs text-[#4B4859] hover:text-[#0B0B0F]"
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
              <p className="mb-3 text-xs leading-relaxed text-[#4B4859]">
                Native EIP-6963 browser wallet discovery for X Layer Mainnet
                (196). Works with OKX Wallet, MetaMask, Rabby, and compatible
                injected signers.
              </p>

              {dedupedConnectors.length === 0 ? (
                <div className="rounded-2xl border border-black/[0.08] bg-[#FAF9FD] p-4 text-xs text-[#4B4859]">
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
                    className="flex w-full cursor-pointer items-center justify-between rounded-2xl border border-black/[0.08] bg-[#FAF9FD] px-4 py-3.5 text-left transition-all hover:border-[#7C3AED]/40 hover:bg-[#F3E8FF]/45 active:scale-[0.985] disabled:opacity-50"
                  >
                    <span className="text-sm font-semibold tracking-[-0.01em] text-[#0B0B0F]">
                      {connector.name === "Injected"
                        ? "Browser Injected Wallet"
                        : connector.name}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-[#7C3AED]">
                      {isPending ? "Connecting..." : "Connect →"}
                    </span>
                  </button>
                ))
              )}

              {error ? (
                <div className="mt-3 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-3 font-mono text-[11px] text-[#BE123C]">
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
