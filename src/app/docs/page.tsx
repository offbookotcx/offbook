import type { Metadata } from "next";
import { DocsClient } from "@/components/DocsClient";
import { readTokenCaConfig } from "@/lib/token-config";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Technical & Security Docs — Offbook Quantum OTC on X Layer (196)",
  description:
    "Architecture, immutable non-custodial escrow guarantees, native FIPS-204 ML-DSA-65 post-quantum verification pipeline, fee math, and open-source security scan reports for Offbook on X Layer (196).",
};

export default async function DocsPage() {
  const tokenCaConfig = await readTokenCaConfig();

  return <DocsClient initialTokenCa={tokenCaConfig} />;
}
