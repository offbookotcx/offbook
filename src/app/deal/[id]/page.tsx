import type { Metadata } from "next";
import { DealTicketClient } from "@/components/DealTicketClient";
import { fetchDealById } from "@/lib/desk";
import { formatSpreadLabel, formatTokenAmount } from "@/lib/format";
import { readTokenCaConfig } from "@/lib/token-config";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const offerId = /^\d+$/.test(id) ? BigInt(id) : 0n;
  const detail = offerId > 0n ? await fetchDealById(offerId) : null;
  const offer = detail?.offer ?? null;

  const title = offer
    ? `Deal #${offer.id}: ${formatTokenAmount(
        offer.remainingSellAmount === "0"
          ? offer.initialSellAmount
          : offer.remainingSellAmount,
        offer.sellToken.decimals
      )} ${offer.sellToken.symbol} → ${formatTokenAmount(
        offer.initialBuyAmount,
        offer.buyToken.decimals
      )} ${offer.buyToken.symbol} | Offbook`
    : `Deal #${id} | Offbook X Layer OTC`;

  const description = offer
    ? `${formatSpreadLabel(offer.spreadPct)} · Atomic P2P OTC Escrow on X Layer (196). 0.50% settlement fee on fill only.`
    : "Non-custodial atomic P2P OTC escrow on X Layer Mainnet (196).";

  const ogUrl = `/api/og/deal/${id}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [
        {
          url: ogUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogUrl],
    },
  };
}

export default async function DealPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const offerId = /^\d+$/.test(id) ? BigInt(id) : 0n;
  const [detail, tokenCaConfig] = await Promise.all([
    offerId > 0n
      ? fetchDealById(offerId)
      : Promise.resolve({ offer: null, settlements: [], updatedAt: Date.now() }),
    readTokenCaConfig(),
  ]);

  return (
    <DealTicketClient
      initialDetail={detail}
      initialTokenCa={tokenCaConfig}
    />
  );
}
