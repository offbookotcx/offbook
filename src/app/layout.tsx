import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { Abstract3DScene } from "@/components/Abstract3DScene";
import { Providers } from "@/components/Providers";
import {
  ESCROW_ADDRESS,
  explorerAddressUrl,
  GITHUB_REPO_URL,
  X_SOCIAL_URL,
} from "@/lib/constants";
import { truncateAddress } from "@/lib/format";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const SECURITY_SCAN_URL = `${GITHUB_REPO_URL}/tree/main/security-scan`;

function resolveSiteUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) {
    return new URL(
      explicit.startsWith("http") ? explicit : `https://${explicit}`
    );
  }
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prod) {
    return new URL(prod.startsWith("http") ? prod : `https://${prod}`);
  }
  const preview = process.env.VERCEL_URL?.trim();
  if (preview) {
    return new URL(preview.startsWith("http") ? preview : `https://${preview}`);
  }
  return new URL("https://www.offbookotc.xyz");
}

export const metadata: Metadata = {
  metadataBase: resolveSiteUrl(),
  title: "Offbook — Quantum OTC on X Layer (196). Zero Chart Impact.",
  description:
    "Move size on X Layer (196) at fixed USDG or OKB prices with native ML-DSA-65 post-quantum settlement guards and zero chart impact.",
  openGraph: {
    title: "Offbook — Quantum OTC on X Layer (196). Zero Chart Impact.",
    description:
      "Move size on X Layer (196) at fixed USDG or OKB prices with native ML-DSA-65 post-quantum settlement guards and zero chart impact.",
    type: "website",
    siteName: "Offbook",
  },
  twitter: {
    card: "summary_large_image",
    title: "Offbook — Quantum OTC on X Layer (196). Zero Chart Impact.",
    description:
      "Move size on X Layer (196) at fixed USDG or OKB prices with native ML-DSA-65 post-quantum settlement guards and zero chart impact.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-[#1D1836] text-[#F8F7FE] antialiased selection:bg-[#7C3AED]/35 selection:text-white">
        <Abstract3DScene />
        <div className="relative z-10 flex min-h-screen flex-col">
          <div className="flex-1">
            <Providers>{children}</Providers>
          </div>
          <footer className="mt-16 border-t border-white/[0.14] bg-[#1E1938]/82 backdrop-blur-xl">
            <div className="mx-auto flex w-full max-w-[1680px] flex-col items-start justify-between gap-4 px-4 py-6 text-xs text-[#D8D3F0] sm:flex-row sm:items-center sm:px-6 lg:px-10">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                <span className="font-display font-bold text-[#F8F7FE]">
                  Offbook
                </span>
                <span className="text-white/25">·</span>
                <span>Quantum OTC on X Layer (196)</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
                <a
                  href={explorerAddressUrl(ESCROW_ADDRESS)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Verified Offbook Escrow Contract on OKLink"
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.16] bg-white/[0.08] px-3.5 py-1.5 font-mono text-xs font-semibold tabular-nums text-[#ECE8FC] transition-colors hover:border-[#C4B5FD]/55 hover:bg-white/[0.12] hover:text-white"
                >
                  <span className="font-sans font-semibold text-[#B0A8D4]">
                    Escrow Contract:
                  </span>
                  <span className="hidden md:inline">{ESCROW_ADDRESS}</span>
                  <span className="md:hidden">
                    {truncateAddress(ESCROW_ADDRESS, 6, 4)}
                  </span>
                  <span aria-hidden="true">↗</span>
                </a>
                <Link
                  href="/docs"
                  className="font-semibold text-[#D8D3F0] transition-colors hover:text-white"
                >
                  Docs
                </Link>
                <a
                  href={SECURITY_SCAN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#D8D3F0] transition-colors hover:text-white"
                >
                  Security Scan ↗
                </a>
                <a
                  href={X_SOCIAL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#D8D3F0] transition-colors hover:text-white"
                >
                  @offbook_xlayer ↗
                </a>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#D8D3F0] transition-colors hover:text-white"
                >
                  GitHub ↗
                </a>
              </div>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
