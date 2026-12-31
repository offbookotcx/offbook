import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Abstract3DScene } from "@/components/Abstract3DScene";
import { Providers } from "@/components/Providers";
import { ESCROW_ADDRESS, explorerAddressUrl, X_SOCIAL_URL } from "@/lib/constants";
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
  return new URL("http://localhost:3000");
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
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen text-[#0B0B0F] antialiased selection:bg-[#7C3AED]/20 selection:text-[#0B0B0F]">
        <Abstract3DScene />
        <div className="relative z-10 flex min-h-screen flex-col">
          <div className="flex-1">
            <Providers>{children}</Providers>
          </div>
          <footer className="mt-16 border-t border-black/[0.08] bg-white/65 backdrop-blur-xl">
            <div className="mx-auto flex w-full max-w-[1680px] flex-col items-start justify-between gap-3 px-4 py-6 text-xs text-[#4B4859] sm:flex-row sm:items-center sm:px-6 lg:px-10">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                <span className="font-display font-bold text-[#0B0B0F]">Offbook</span>
                <span className="text-black/20">·</span>
                <span>Quantum OTC on X Layer (196)</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={explorerAddressUrl(ESCROW_ADDRESS)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Verified Offbook Escrow Contract on OKLink"
                  className="inline-flex items-center gap-2 rounded-full border border-black/[0.09] bg-white/85 px-3.5 py-1.5 font-mono text-xs font-semibold tabular-nums text-[#4B4859] transition-colors hover:border-[#7C3AED]/40 hover:text-[#0B0B0F]"
                >
                  <span className="font-sans font-semibold text-[#747085]">Escrow Contract:</span>
                  <span className="hidden md:inline">{ESCROW_ADDRESS}</span>
                  <span className="md:hidden">{truncateAddress(ESCROW_ADDRESS, 6, 4)}</span>
                  <span aria-hidden="true">↗</span>
                </a>
                <a
                  href={X_SOCIAL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#4B4859] transition-colors hover:text-[#0B0B0F]"
                >
                  @offbook_xlayer ↗
                </a>
              </div>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
