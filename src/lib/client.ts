import { createPublicClient, fallback, http } from "viem";
import { xLayer } from "viem/chains";
import { XLAYER_RPC_FALLBACK, XLAYER_RPC_PRIMARY } from "./constants";

export const xLayerPublicClient = createPublicClient({
  chain: xLayer,
  transport: fallback(
    [
      http(XLAYER_RPC_PRIMARY, { timeout: 10_000, retryCount: 1 }),
      http(XLAYER_RPC_FALLBACK, { timeout: 10_000, retryCount: 1 }),
    ],
    { rank: false }
  ),
  batch: {
    multicall: true,
  },
});
