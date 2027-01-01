"use client";

import { useState } from "react";
import { getBuiltinLogoURI, normalizeLogoUrl } from "@/lib/tokens";

interface TokenAvatarProps {
  symbol: string;
  address?: string;
  logoURI?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TokenAvatarProps["size"]>, string> = {
  xs: "h-4 w-4 text-[8px]",
  sm: "h-5 w-5 text-[9px]",
  md: "h-7 w-7 text-[11px]",
  lg: "h-9 w-9 text-xs",
};

export function TokenAvatar({
  symbol,
  address,
  logoURI,
  size = "md",
  className = "",
}: TokenAvatarProps) {
  const [failed, setFailed] = useState(false);

  const resolvedSrc =
    normalizeLogoUrl(logoURI) ??
    (address ? getBuiltinLogoURI(address) : null);

  const initials =
    (symbol || "?")
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 2)
      .toUpperCase() || "?";

  if (!resolvedSrc || failed) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#7C3AED]/40 to-[#EC4899]/35 font-display font-bold tracking-tight text-[#EDE9FE] ring-1 ring-[#A78BFA]/35 ${SIZE_CLASSES[size]} ${className}`}
      >
        {initials}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolvedSrc}
      alt={`${symbol} logo`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`shrink-0 rounded-full bg-[#151225] object-cover ring-1 ring-white/15 ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}
