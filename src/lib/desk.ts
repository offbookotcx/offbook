import { formatUnits, hexToString, isAddress, type Address } from "viem";
import { BLOCKDESK_ESCROW_ABI, ERC20_ABI, ERC20_BYTES32_ABI } from "./abi";
import { xLayerPublicClient } from "./client";
import {
  ESCROW_ADDRESS,
  ESCROW_DEPLOY_BLOCK,
  getCanonicalToken,
  isNativeAddress,
  ZERO_BYTES32,
} from "./constants";
import { fetchTokenPrices, type TokenPrice } from "./prices";
import { getXLayerTokenListMap } from "./tokens";

export type OfferStatus = "OPEN" | "FILLED" | "CANCELLED" | "EXPIRED";

export interface TokenMeta {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  logoURI: string | null;
  isNative: boolean;
}

export interface HydratedOffer {
  id: string;
  maker: Address;
  taker: Address;
  isPrivate: boolean;
  sellToken: TokenMeta;
  buyToken: TokenMeta;
  initialSellAmount: string;
  remainingSellAmount: string;
  initialBuyAmount: string;
  totalBuyFilled: string;
  createdAt: number;
  expiry: number;
  allowPartialFill: boolean;
  cancelled: boolean;
  pqPubKeyHash: `0x${string}`;
  isQuantumGuarded: boolean;
  status: OfferStatus;
  fillProgressPct: number;
  otcUnitPriceInQuote: number | null;
  otcUnitPriceUsd: number | null;
  dexSpotUsd: number | null;
  quoteSpotUsd: number | null;
  spreadPct: number | null;
  dealValueUsd: number | null;
  initialDealValueUsd: number | null;
  dexLiquidityUsd: number | null;
  sizeVsLiquidityPct: number | null;
  priceSource: TokenPrice["source"];
}

export interface SettlementRecord {
  offerId: string;
  maker?: Address;
  taker: Address | null;
  fillSellAmount: string;
  buyPaid: string;
  feeAmount: string;
  remainingSellAmount: string;
  txHash: `0x${string}` | null;
  blockNumber: string | null;
  sellSymbol: string;
  sellDecimals: number;
  buySymbol: string;
  buyDecimals: number;
  isQuantumVerified?: boolean;
  quantumNonce?: string;
  quantumDigest?: `0x${string}`;
  isFullFill?: boolean;
  source?: "event_log" | "onchain_state";
}

export interface DeskSummary {
  totalOffers: number;
  openCount: number;
  openVolumeUsd: number;
  settledCount: number;
  quantumGuardedCount: number;
}

export interface DeskState {
  offers: HydratedOffer[];
  settlements: SettlementRecord[];
  summary: DeskSummary;
  updatedAt: number;
}

export interface DealDetailState {
  offer: HydratedOffer | null;
  settlements: SettlementRecord[];
  updatedAt: number;
}

interface RawOfferTuple {
  id: bigint;
  maker: Address;
  taker: Address;
  sellToken: Address;
  buyToken: Address;
  initialSellAmount: bigint;
  remainingSellAmount: bigint;
  initialBuyAmount: bigint;
  totalBuyFilled: bigint;
  createdAt: bigint;
  expiry: bigint;
  allowPartialFill: boolean;
  cancelled: boolean;
  pqPubKeyHash: `0x${string}`;
}

function cleanBytes32String(hex: `0x${string}`): string {
  try {
    return hexToString(hex, { size: 32 }).replace(/\0/g, "").trim();
  } catch {
    return "";
  }
}

export async function resolveTokenMetadataBatch(
  addresses: Address[]
): Promise<Map<string, TokenMeta>> {
  const result = new Map<string, TokenMeta>();
  const customAddresses: Address[] = [];
  const seenCustom = new Set<string>();
  const tokenList = await getXLayerTokenListMap();

  for (const addr of addresses) {
    const lower = addr.toLowerCase();
    if (result.has(lower)) continue;
    const canonical = getCanonicalToken(lower);
    if (canonical) {
      result.set(lower, {
        address: canonical.address,
        symbol: canonical.symbol,
        name: canonical.name,
        decimals: canonical.decimals,
        logoURI: canonical.logoURI,
        isNative: Boolean(canonical.isNative),
      });
    } else {
      const listed = tokenList.get(lower);
      if (listed) {
        result.set(lower, {
          address: listed.address,
          symbol: listed.symbol,
          name: listed.name,
          decimals: listed.decimals,
          logoURI: listed.logoURI,
          isNative: Boolean(listed.isNative),
        });
      } else if (isAddress(addr) && !seenCustom.has(lower)) {
        seenCustom.add(lower);
        customAddresses.push(addr);
      }
    }
  }

  if (customAddresses.length === 0) return result;

  const calls = customAddresses.flatMap((address) => [
    { address, abi: ERC20_ABI, functionName: "symbol" as const },
    { address, abi: ERC20_ABI, functionName: "name" as const },
    { address, abi: ERC20_ABI, functionName: "decimals" as const },
  ]);

  let responses: Array<{ status: "success"; result: unknown } | { status: "failure"; error: Error }> =
    [];
  try {
    responses = await xLayerPublicClient.multicall({
      contracts: calls,
      allowFailure: true,
    });
  } catch {
    responses = [];
  }

  const bytes32FallbackIndices: number[] = [];

  for (let i = 0; i < customAddresses.length; i++) {
    const addr = customAddresses[i];
    const symRes = responses[i * 3];
    const nameRes = responses[i * 3 + 1];
    const decRes = responses[i * 3 + 2];

    const symbol =
      symRes?.status === "success" && typeof symRes.result === "string" && symRes.result.trim()
        ? symRes.result.trim()
        : "";
    const name =
      nameRes?.status === "success" && typeof nameRes.result === "string" && nameRes.result.trim()
        ? nameRes.result.trim()
        : "";
    const decimals =
      decRes?.status === "success" && typeof decRes.result === "number"
        ? decRes.result
        : 18;

    if (!symbol || !name) {
      bytes32FallbackIndices.push(i);
    }

    result.set(addr.toLowerCase(), {
      address: addr,
      symbol: symbol || "ERC20",
      name: name || "Unknown Token",
      decimals,
      logoURI: tokenList.get(addr.toLowerCase())?.logoURI ?? null,
      isNative: false,
    });
  }

  if (bytes32FallbackIndices.length > 0) {
    try {
      const b32Calls = bytes32FallbackIndices.flatMap((idx) => {
        const address = customAddresses[idx];
        return [
          { address, abi: ERC20_BYTES32_ABI, functionName: "symbol" as const },
          { address, abi: ERC20_BYTES32_ABI, functionName: "name" as const },
        ];
      });
      const b32Res = await xLayerPublicClient.multicall({
        contracts: b32Calls,
        allowFailure: true,
      });

      for (let j = 0; j < bytes32FallbackIndices.length; j++) {
        const addr = customAddresses[bytes32FallbackIndices[j]];
        const existing = result.get(addr.toLowerCase());
        if (!existing) continue;
        const symB32 = b32Res[j * 2];
        const nameB32 = b32Res[j * 2 + 1];
        if (existing.symbol === "ERC20" && symB32?.status === "success") {
          const decoded = cleanBytes32String(symB32.result as `0x${string}`);
          if (decoded) existing.symbol = decoded;
        }
        if (existing.name === "Unknown Token" && nameB32?.status === "success") {
          const decoded = cleanBytes32String(nameB32.result as `0x${string}`);
          if (decoded) existing.name = decoded;
        }
      }
    } catch {
      // Keep graceful fallback metadata
    }
  }

  return result;
}

function hydrateOffer(
  raw: RawOfferTuple,
  metaMap: Map<string, TokenMeta>,
  priceMap: Record<string, TokenPrice>,
  nowSec: number
): HydratedOffer {
  const sellLower = raw.sellToken.toLowerCase();
  const buyLower = raw.buyToken.toLowerCase();

  const sellMeta: TokenMeta = metaMap.get(sellLower) ?? {
    address: raw.sellToken,
    symbol: isNativeAddress(sellLower) ? "OKB" : "ERC20",
    name: isNativeAddress(sellLower) ? "OKB (Native)" : "Unknown Token",
    decimals: 18,
    logoURI: null,
    isNative: isNativeAddress(sellLower),
  };
  const buyMeta: TokenMeta = metaMap.get(buyLower) ?? {
    address: raw.buyToken,
    symbol: isNativeAddress(buyLower) ? "OKB" : "ERC20",
    name: isNativeAddress(buyLower) ? "OKB (Native)" : "Unknown Token",
    decimals: 18,
    logoURI: null,
    isNative: isNativeAddress(buyLower),
  };

  const sellPrice = priceMap[sellLower] ?? {
    address: sellLower,
    priceUsd: null,
    liquidityUsd: null,
    pools: null,
    source: "unpriced" as const,
  };
  const buyPrice = priceMap[buyLower] ?? {
    address: buyLower,
    priceUsd: null,
    liquidityUsd: null,
    pools: null,
    source: "unpriced" as const,
  };

  const expiryNum = Number(raw.expiry);
  let status: OfferStatus = "OPEN";
  if (raw.cancelled) status = "CANCELLED";
  else if (raw.remainingSellAmount === 0n) status = "FILLED";
  else if (expiryNum < nowSec) status = "EXPIRED";

  const filledSell = raw.initialSellAmount - raw.remainingSellAmount;
  const fillProgressPct =
    raw.initialSellAmount > 0n
      ? Number((filledSell * 10_000n) / raw.initialSellAmount) / 100
      : 0;

  const initialSellFloat = Number(
    formatUnits(raw.initialSellAmount, sellMeta.decimals)
  );
  const remainingSellFloat = Number(
    formatUnits(raw.remainingSellAmount, sellMeta.decimals)
  );
  const initialBuyFloat = Number(
    formatUnits(raw.initialBuyAmount, buyMeta.decimals)
  );

  const otcUnitPriceInQuote =
    initialSellFloat > 0 && Number.isFinite(initialBuyFloat / initialSellFloat)
      ? initialBuyFloat / initialSellFloat
      : null;

  const otcUnitPriceUsd =
    otcUnitPriceInQuote !== null && buyPrice.priceUsd !== null
      ? otcUnitPriceInQuote * buyPrice.priceUsd
      : null;

  const dexSpotUsd = sellPrice.priceUsd;
  const quoteSpotUsd = buyPrice.priceUsd;

  const spreadPct =
    otcUnitPriceUsd !== null && dexSpotUsd !== null && dexSpotUsd > 0
      ? ((otcUnitPriceUsd - dexSpotUsd) / dexSpotUsd) * 100
      : null;

  const initialDealValueUsd =
    buyPrice.priceUsd !== null
      ? initialBuyFloat * buyPrice.priceUsd
      : sellPrice.priceUsd !== null
        ? initialSellFloat * sellPrice.priceUsd
        : null;

  const remainingRatio =
    initialSellFloat > 0 ? remainingSellFloat / initialSellFloat : 0;

  const dealValueUsd =
    initialDealValueUsd !== null ? initialDealValueUsd * remainingRatio : null;

  const dexLiquidityUsd = sellPrice.liquidityUsd;
  const sizeVsLiquidityPct =
    dealValueUsd !== null && dexLiquidityUsd !== null && dexLiquidityUsd > 0
      ? (dealValueUsd / dexLiquidityUsd) * 100
      : null;

  return {
    id: raw.id.toString(),
    maker: raw.maker,
    taker: raw.taker,
    isPrivate: !isNativeAddress(raw.taker),
    sellToken: sellMeta,
    buyToken: buyMeta,
    initialSellAmount: raw.initialSellAmount.toString(),
    remainingSellAmount: raw.remainingSellAmount.toString(),
    initialBuyAmount: raw.initialBuyAmount.toString(),
    totalBuyFilled: raw.totalBuyFilled.toString(),
    createdAt: Number(raw.createdAt),
    expiry: expiryNum,
    allowPartialFill: raw.allowPartialFill,
    cancelled: raw.cancelled,
    pqPubKeyHash: raw.pqPubKeyHash ?? ZERO_BYTES32,
    isQuantumGuarded:
      Boolean(raw.pqPubKeyHash) && raw.pqPubKeyHash !== ZERO_BYTES32,
    status,
    fillProgressPct,
    otcUnitPriceInQuote,
    otcUnitPriceUsd,
    dexSpotUsd,
    quoteSpotUsd,
    spreadPct,
    dealValueUsd,
    initialDealValueUsd,
    dexLiquidityUsd,
    sizeVsLiquidityPct,
    priceSource: sellPrice.source,
  };
}

const LOG_SPAN_BLOCKS = 95n;
const MAX_SETTLEMENTS = 50;

// Warm-instance cache keyed by `${offerId}:${txHash}` so recent fills retain exact
// txHash/taker/blockNumber even after X Layer's 100-block eth_getLogs window moves past.
const eventLogSettlementCache = new Map<string, SettlementRecord>();

async function fetchOfferFilledLogs(
  offerLookup: Map<string, HydratedOffer>,
  offerIdFilter?: bigint
): Promise<SettlementRecord[]> {
  try {
    const latestBlock = await xLayerPublicClient.getBlockNumber();
    const candidateFrom =
      latestBlock > LOG_SPAN_BLOCKS ? latestBlock - LOG_SPAN_BLOCKS : 0n;
    const fromBlock =
      candidateFrom < ESCROW_DEPLOY_BLOCK ? ESCROW_DEPLOY_BLOCK : candidateFrom;

    if (fromBlock <= latestBlock) {
      const [logs, pqLogs] = await Promise.all([
        xLayerPublicClient.getContractEvents({
          address: ESCROW_ADDRESS,
          abi: BLOCKDESK_ESCROW_ABI,
          eventName: "OfferFilled",
          args:
            offerIdFilter !== undefined ? { offerId: offerIdFilter } : undefined,
          fromBlock,
          toBlock: latestBlock,
        }),
        xLayerPublicClient
          .getContractEvents({
            address: ESCROW_ADDRESS,
            abi: BLOCKDESK_ESCROW_ABI,
            eventName: "QuantumFillVerified",
            args:
              offerIdFilter !== undefined
                ? { offerId: offerIdFilter }
                : undefined,
            fromBlock,
            toBlock: latestBlock,
          })
          .catch(() => []),
      ]);

      const pqByTx = new Map<
        string,
        { nonce: string; digest: `0x${string}` }
      >();
      for (const pqLog of pqLogs) {
        if (pqLog.transactionHash) {
          pqByTx.set(pqLog.transactionHash.toLowerCase(), {
            nonce: (pqLog.args.nonce ?? 0n).toString(),
            digest: (pqLog.args.digest ?? ZERO_BYTES32) as `0x${string}`,
          });
        }
      }

      for (const log of logs) {
        const offerIdStr = log.args.offerId?.toString() ?? "0";
        const matchedOffer = offerLookup.get(offerIdStr);
        const pqInfo = log.transactionHash
          ? pqByTx.get(log.transactionHash.toLowerCase())
          : undefined;
        const rawTaker = log.args.taker as Address | undefined;
        const remainingWei = log.args.remainingSellAmount ?? 0n;
        const record: SettlementRecord = {
          offerId: offerIdStr,
          maker: matchedOffer?.maker,
          taker: rawTaker && !isNativeAddress(rawTaker) ? rawTaker : null,
          fillSellAmount: (log.args.fillSellAmount ?? 0n).toString(),
          buyPaid: (log.args.buyPaid ?? 0n).toString(),
          feeAmount: (log.args.feeAmount ?? 0n).toString(),
          remainingSellAmount: remainingWei.toString(),
          txHash: log.transactionHash ?? null,
          blockNumber:
            log.blockNumber !== null && log.blockNumber !== undefined
              ? log.blockNumber.toString()
              : null,
          sellSymbol: matchedOffer?.sellToken.symbol ?? "TOKEN",
          sellDecimals: matchedOffer?.sellToken.decimals ?? 18,
          buySymbol: matchedOffer?.buyToken.symbol ?? "QUOTE",
          buyDecimals: matchedOffer?.buyToken.decimals ?? 18,
          isQuantumVerified:
            Boolean(pqInfo) || Boolean(matchedOffer?.isQuantumGuarded),
          quantumNonce: pqInfo?.nonce,
          quantumDigest: pqInfo?.digest,
          isFullFill: remainingWei === 0n,
          source: "event_log",
        };
        if (log.transactionHash) {
          eventLogSettlementCache.set(
            `${offerIdStr}:${log.transactionHash.toLowerCase()}`,
            record
          );
        }
      }
    }
  } catch {
    // Fall back to warm cache + authoritative on-chain Offer state
  }

  const filterIdStr = offerIdFilter !== undefined ? offerIdFilter.toString() : null;
  const cachedEventLogs: SettlementRecord[] = [];
  for (const record of eventLogSettlementCache.values()) {
    if (filterIdStr !== null && record.offerId !== filterIdStr) continue;
    const matchedOffer = offerLookup.get(record.offerId);
    cachedEventLogs.push(
      matchedOffer
        ? {
            ...record,
            maker: record.maker ?? matchedOffer.maker,
            sellSymbol: matchedOffer.sellToken.symbol,
            sellDecimals: matchedOffer.sellToken.decimals,
            buySymbol: matchedOffer.buyToken.symbol,
            buyDecimals: matchedOffer.buyToken.decimals,
          }
        : record
    );
  }

  return cachedEventLogs;
}

function buildUnifiedSettlements(
  offers: HydratedOffer[],
  eventLogs: SettlementRecord[]
): SettlementRecord[] {
  const coveredOfferIds = new Set<string>(eventLogs.map((s) => s.offerId));
  const synthesized: SettlementRecord[] = [];

  for (const offer of offers) {
    if (coveredOfferIds.has(offer.id)) continue;

    const initialSell = BigInt(offer.initialSellAmount);
    const remainingSell = BigInt(offer.remainingSellAmount);
    const filledSell = initialSell > remainingSell ? initialSell - remainingSell : 0n;
    const totalBuyFilled = BigInt(offer.totalBuyFilled);

    if (totalBuyFilled > 0n || filledSell > 0n) {
      const feeAmount = (totalBuyFilled * 50n) / 10_000n;
      synthesized.push({
        offerId: offer.id,
        maker: offer.maker,
        taker: !isNativeAddress(offer.taker) ? offer.taker : null,
        fillSellAmount: filledSell.toString(),
        buyPaid: offer.totalBuyFilled,
        feeAmount: feeAmount.toString(),
        remainingSellAmount: offer.remainingSellAmount,
        txHash: null,
        blockNumber: null,
        sellSymbol: offer.sellToken.symbol,
        sellDecimals: offer.sellToken.decimals,
        buySymbol: offer.buyToken.symbol,
        buyDecimals: offer.buyToken.decimals,
        isQuantumVerified: offer.isQuantumGuarded,
        isFullFill: remainingSell === 0n,
        source: "onchain_state",
      });
    }
  }

  const combined = [...eventLogs, ...synthesized];
  combined.sort((a, b) => {
    const idDiff = Number(b.offerId) - Number(a.offerId);
    if (idDiff !== 0) return idDiff;
    const blockA = BigInt(a.blockNumber ?? "0");
    const blockB = BigInt(b.blockNumber ?? "0");
    if (blockB > blockA) return 1;
    if (blockB < blockA) return -1;
    return 0;
  });

  return combined.slice(0, MAX_SETTLEMENTS);
}

export async function fetchDeskState(): Promise<DeskState> {
  const nowSec = Math.floor(Date.now() / 1000);

  let rawOffers: readonly RawOfferTuple[] = [];
  let totalOffers = 0n;

  try {
    const [offersTuple, total] = await xLayerPublicClient.readContract({
      address: ESCROW_ADDRESS,
      abi: BLOCKDESK_ESCROW_ABI,
      functionName: "getRecentOffers",
      args: [60n],
    });
    rawOffers = offersTuple as readonly RawOfferTuple[];
    totalOffers = total;
  } catch {
    return {
      offers: [],
      settlements: [],
      summary: {
        totalOffers: 0,
        openCount: 0,
        openVolumeUsd: 0,
        settledCount: 0,
        quantumGuardedCount: 0,
      },
      updatedAt: Date.now(),
    };
  }

  const tokenAddresses: Address[] = [];
  for (const offer of rawOffers) {
    tokenAddresses.push(offer.sellToken, offer.buyToken);
  }

  const [metaMap, priceMap] = await Promise.all([
    resolveTokenMetadataBatch(tokenAddresses),
    fetchTokenPrices(tokenAddresses),
  ]);

  const offers = rawOffers.map((raw) =>
    hydrateOffer(raw, metaMap, priceMap, nowSec)
  );
  const offerLookup = new Map<string, HydratedOffer>(
    offers.map((o) => [o.id, o])
  );

  const eventLogs = await fetchOfferFilledLogs(offerLookup);
  const settlements = buildUnifiedSettlements(offers, eventLogs);

  let openCount = 0;
  let openVolumeUsd = 0;
  let filledOffersCount = 0;
  let quantumGuardedCount = 0;

  for (const offer of offers) {
    if (offer.isQuantumGuarded) {
      quantumGuardedCount++;
    }
    if (offer.status === "OPEN") {
      openCount++;
      if (offer.dealValueUsd !== null && Number.isFinite(offer.dealValueUsd)) {
        openVolumeUsd += offer.dealValueUsd;
      }
    }
    if (offer.status === "FILLED") {
      filledOffersCount++;
    }
  }

  const settledCount = Math.max(settlements.length, filledOffersCount);

  return {
    offers,
    settlements,
    summary: {
      totalOffers: Number(totalOffers),
      openCount,
      openVolumeUsd,
      settledCount,
      quantumGuardedCount,
    },
    updatedAt: Date.now(),
  };
}

export async function fetchDealById(offerId: bigint): Promise<DealDetailState> {
  if (offerId <= 0n) {
    return { offer: null, settlements: [], updatedAt: Date.now() };
  }
  const nowSec = Math.floor(Date.now() / 1000);

  let raw: RawOfferTuple;
  try {
    raw = (await xLayerPublicClient.readContract({
      address: ESCROW_ADDRESS,
      abi: BLOCKDESK_ESCROW_ABI,
      functionName: "getOffer",
      args: [offerId],
    })) as RawOfferTuple;
  } catch {
    return { offer: null, settlements: [], updatedAt: Date.now() };
  }

  if (!raw || raw.id === 0n) {
    return { offer: null, settlements: [], updatedAt: Date.now() };
  }

  const tokenAddresses: Address[] = [raw.sellToken, raw.buyToken];
  const [metaMap, priceMap] = await Promise.all([
    resolveTokenMetadataBatch(tokenAddresses),
    fetchTokenPrices(tokenAddresses),
  ]);

  const offer = hydrateOffer(raw, metaMap, priceMap, nowSec);
  const offerLookup = new Map<string, HydratedOffer>([[offer.id, offer]]);
  const eventLogs = await fetchOfferFilledLogs(offerLookup, offerId);
  const settlements = buildUnifiedSettlements([offer], eventLogs);

  return {
    offer,
    settlements,
    updatedAt: Date.now(),
  };
}
