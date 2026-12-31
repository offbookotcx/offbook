import { DeskClient } from "@/components/DeskClient";
import type { DeskViewMode } from "@/components/DeskHeader";
import {
  NATIVE_TOKEN_ADDRESS,
  USDG_ADDRESS,
  WOKB_ADDRESS,
} from "@/lib/constants";
import { fetchDeskState } from "@/lib/desk";
import { fetchTokenPrices } from "@/lib/prices";
import { readTokenCaConfig } from "@/lib/token-config";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const [desk, spotPrices, tokenCaConfig, params] = await Promise.all([
    fetchDeskState(),
    fetchTokenPrices([NATIVE_TOKEN_ADDRESS, WOKB_ADDRESS, USDG_ADDRESS]),
    readTokenCaConfig(),
    searchParams,
  ]);
  const initialView: DeskViewMode = params.view === "pro" ? "pro" : "basic";

  return (
    <DeskClient
      initialDesk={desk}
      initialView={initialView}
      initialSpotPrices={spotPrices}
      initialTokenCa={tokenCaConfig}
    />
  );
}
