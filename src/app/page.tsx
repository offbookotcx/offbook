import { LandingClient } from "@/components/LandingClient";
import {
  NATIVE_TOKEN_ADDRESS,
  USDG_ADDRESS,
  WOKB_ADDRESS,
} from "@/lib/constants";
import { fetchDeskState } from "@/lib/desk";
import { fetchTokenPrices } from "@/lib/prices";
import { readTokenCaConfig } from "@/lib/token-config";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [desk, spotPrices, tokenCaConfig] = await Promise.all([
    fetchDeskState(),
    fetchTokenPrices([NATIVE_TOKEN_ADDRESS, WOKB_ADDRESS, USDG_ADDRESS]),
    readTokenCaConfig(),
  ]);

  return (
    <LandingClient
      initialDesk={desk}
      initialSpotPrices={spotPrices}
      initialTokenCa={tokenCaConfig}
    />
  );
}
