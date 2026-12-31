"use client";

import { useState } from "react";
import { explorerAddressUrl } from "@/lib/constants";
import { truncateAddress } from "@/lib/format";
import type { TokenCaConfig } from "@/lib/token-config";

interface TokenCaPillProps {
  config: TokenCaConfig;
  className?: string;
}

export function TokenCaPill({ config, className = "" }: TokenCaPillProps) {
  const [copied, setCopied] = useState(false);

  if (!config.ca) {
    return (
      <div
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DDD6FE] bg-[#F3E8FF]/80 px-3 py-1.5 font-mono text-[11px] font-semibold tracking-tight text-[#6D28D9] backdrop-blur-md sm:px-3.5 sm:py-2 sm:text-xs ${className}`}
        title="Offbook token contract address coming soon"
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#7C3AED] status-dot-live" />
        <span>CA: Coming Soon</span>
      </div>
    );
  }

  const ca = config.ca;
  const prefix = config.symbol ? `$${config.symbol} CA` : "CA";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ca);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border transition-colors backdrop-blur-md ${
        copied
          ? "border-[#6EE7B7] bg-[#ECFDF5]/95 text-[#047857]"
          : "border-[#DDD6FE] bg-white/90 text-[#0B0B0F] hover:border-[#7C3AED]/45"
      } ${className}`}
    >
      <button
        type="button"
        onClick={handleCopy}
        title={`Copy ${prefix}: ${ca}`}
        className="inline-flex cursor-pointer items-center gap-1.5 py-1.5 pl-3 pr-2 font-mono text-[11px] font-semibold tabular-nums sm:py-2 sm:pl-3.5 sm:pr-2.5 sm:text-xs"
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            copied ? "bg-[#10B981]" : "bg-[#7C3AED]"
          }`}
        />
        {copied ? (
          <span>Copied ✓</span>
        ) : (
          <span>
            <span className="text-[#6D28D9]">{prefix}:</span>{" "}
            {truncateAddress(ca, 6, 4)}
          </span>
        )}
      </button>
      <a
        href={explorerAddressUrl(ca)}
        target="_blank"
        rel="noopener noreferrer"
        title={`View ${prefix} on OKLink`}
        aria-label={`View ${prefix} on OKLink`}
        className="inline-flex items-center border-l border-black/[0.08] py-1.5 pl-2 pr-2.5 font-mono text-[11px] font-semibold text-[#747085] transition-colors hover:text-[#6D28D9] sm:py-2 sm:pr-3 sm:text-xs"
      >
        ↗
      </a>
    </div>
  );
}
