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
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#A78BFA]/30 bg-[#7C3AED]/15 px-3 py-1.5 font-mono text-[11px] font-semibold tracking-tight text-[#DDD6FE] backdrop-blur-md sm:px-3.5 sm:text-xs ${className}`}
        title="Offbook token contract address coming soon"
      >
        <span className="status-dot-live h-1.5 w-1.5 shrink-0 rounded-full bg-[#A78BFA]" />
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
          ? "border-[#34D399]/45 bg-[#10B981]/15 text-[#6EE7B7]"
          : "border-white/[0.12] bg-white/[0.06] text-[#F4F3FA] hover:border-[#A78BFA]/45"
      } ${className}`}
    >
      <button
        type="button"
        onClick={handleCopy}
        title={`Copy ${prefix}: ${ca}`}
        className="inline-flex cursor-pointer items-center gap-1.5 py-1.5 pl-3 pr-2 font-mono text-[11px] font-semibold tabular-nums sm:pl-3.5 sm:pr-2.5 sm:text-xs"
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            copied ? "bg-[#34D399]" : "bg-[#A78BFA]"
          }`}
        />
        {copied ? (
          <span>Copied ✓</span>
        ) : (
          <span>
            <span className="text-[#C4B5FD]">{prefix}:</span>{" "}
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
        className="inline-flex items-center border-l border-white/[0.1] py-1.5 pl-2 pr-2.5 font-mono text-[11px] font-semibold text-[#9C96B5] transition-colors hover:text-[#DDD6FE] sm:pr-3 sm:text-xs"
      >
        ↗
      </a>
    </div>
  );
}
