import { createConfig, fallback, http } from "wagmi";
import { xLayer } from "viem/chains";
import { injected } from "wagmi/connectors";
import { XLAYER_RPC_FALLBACK, XLAYER_RPC_PRIMARY } from "./constants";

export const wagmiConfig = createConfig({
  chains: [xLayer],
  connectors: [injected()],
  multiInjectedProviderDiscovery: true,
  ssr: true,
  transports: {
    [xLayer.id]: fallback([
      http(XLAYER_RPC_PRIMARY, { timeout: 10_000 }),
      http(XLAYER_RPC_FALLBACK, { timeout: 10_000 }),
    ]),
  },
});
