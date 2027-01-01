"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  formatUnits,
  isAddress,
  parseEventLogs,
  type Address,
} from "viem";
import {
  useAccount,
  useChainId,
  usePublicClient,
  useReadContract,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { BLOCKDESK_ESCROW_ABI, ERC20_ABI } from "@/lib/abi";
import {
  BPS_DENOMINATOR,
  CANONICAL_TOKENS,
  ESCROW_ADDRESS,
  explorerAddressUrl,
  explorerTxUrl,
  FEE_BPS,
  isNativeAddress,
  NATIVE_TOKEN_ADDRESS,
  QUOTE_QUICK_TOKENS,
  USDG_ADDRESS,
  XLAYER_CHAIN_ID,
} from "@/lib/constants";
import type { TokenMeta } from "@/lib/desk";
import {
  formatDecimalInput,
  formatQuoteRatio,
  formatTokenAmount,
  formatUnitPrice,
  formatUsd,
  parseTokenUnitsSafe,
  truncateAddress,
} from "@/lib/format";
import type { TokenPrice } from "@/lib/prices";
import {
  encodeQuantumPass,
  generateQuantumKeypair,
  saveMakerQuantumKey,
  signQuantumDigest,
} from "@/lib/quantum";
import { LiquidityWarningBadge, SpreadBadge } from "./Badges";
import { QuantumMark } from "./BrandMarks";
import type { DealPrefillPayload } from "./PayoffShowcase";
import { SpotlightCard } from "./SpotlightCard";
import { TokenAvatar } from "./TokenAvatar";
import { WalletModal } from "./WalletModal";

type PricePreset = "-10" | "-5" | "-2" | "0" | "custom";
type ExpiryPreset = "6h" | "24h" | "7d" | "30d";

export interface CreateDealDraftChartState {
  sellTokenAddress: string;
  sellSymbol: string;
  otcPriceUsd: number | null;
  spreadPct: number | null;
}

interface ResolvedTokenState {
  meta: TokenMeta;
  price: TokenPrice;
  balance: string | null;
  loading: boolean;
  error: string | null;
}

interface CreatedReceipt {
  offerId: string;
  txHash: `0x${string}`;
  sellAmountLabel: string;
  buyAmountLabel: string;
  sellSymbol: string;
  buySymbol: string;
  spreadPct: number | null;
  isQuantumGuarded: boolean;
  quantumPassFragment?: string;
}

const EXPIRY_SECONDS: Record<ExpiryPreset, number> = {
  "6h": 6 * 3600,
  "24h": 24 * 3600,
  "7d": 7 * 86_400,
  "30d": 30 * 86_400,
};

const PRICE_PRESETS: Array<{
  key: PricePreset;
  label: string;
  pct: number | null;
}> = [
  { key: "-10", label: "-10%", pct: -10 },
  { key: "-5", label: "-5%", pct: -5 },
  { key: "-2", label: "-2%", pct: -2 },
  { key: "0", label: "Spot", pct: 0 },
  { key: "custom", label: "Custom", pct: null },
];

function initialTokenState(addr: Address): ResolvedTokenState {
  const c =
    CANONICAL_TOKENS.find(
      (t) => t.address.toLowerCase() === addr.toLowerCase()
    ) ?? CANONICAL_TOKENS[0];
  return {
    meta: {
      address: c.address,
      symbol: c.symbol,
      name: c.name,
      decimals: c.decimals,
      logoURI: c.logoURI,
      isNative: Boolean(c.isNative),
    },
    price: {
      address: c.address.toLowerCase(),
      priceUsd: null,
      liquidityUsd: null,
      pools: null,
      source: "unpriced",
    },
    balance: null,
    loading: false,
    error: null,
  };
}

export function CreateDealForm({
  onDealCreated,
  prefill,
  onDraftChange,
}: {
  onDealCreated?: () => void;
  prefill?: DealPrefillPayload | null;
  onDraftChange?: (draft: CreateDealDraftChartState) => void;
}) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient({ chainId: XLAYER_CHAIN_ID });
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();

  const [walletOpen, setWalletOpen] = useState(false);

  const [sellAddress, setSellAddress] = useState<string>(NATIVE_TOKEN_ADDRESS);
  const [sellCustomInput, setSellCustomInput] = useState<string>("");
  const [sellState, setSellState] = useState<ResolvedTokenState>(() =>
    initialTokenState(NATIVE_TOKEN_ADDRESS)
  );
  const [sellAmountInput, setSellAmountInput] = useState<string>("");

  const [buyAddress, setBuyAddress] = useState<string>(USDG_ADDRESS);
  const [buyCustomInput, setBuyCustomInput] = useState<string>("");
  const [buyState, setBuyState] = useState<ResolvedTokenState>(() =>
    initialTokenState(USDG_ADDRESS)
  );
  const [buyAmountInput, setBuyAmountInput] = useState<string>("");

  const [pricePreset, setPricePreset] = useState<PricePreset>("-5");
  const [allowPartialFill, setAllowPartialFill] = useState<boolean>(true);
  const [privateBuyerInput, setPrivateBuyerInput] = useState<string>("");
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>("24h");
  const [quantumGuard, setQuantumGuard] = useState<boolean>(false);

  const [txPhase, setTxPhase] = useState<"idle" | "approving" | "posting">(
    "idle"
  );
  const [txError, setTxError] = useState<string | null>(null);
  const [createdReceipt, setCreatedReceipt] = useState<CreatedReceipt | null>(
    null
  );
  const [copiedLink, setCopiedLink] = useState<"public" | "quantum" | null>(
    null
  );

  useEffect(() => {
    if (!prefill) return;
    setSellAddress(prefill.sellAddress);
    setSellCustomInput("");
    setBuyAddress(prefill.buyAddress);
    setBuyCustomInput("");
    setPricePreset(prefill.pricePreset);
    if (prefill.sellAmount) {
      setSellAmountInput(prefill.sellAmount);
    }
  }, [prefill]);

  const fetchTokenInfo = useCallback(
    async (
      addr: string,
      owner: Address | undefined,
      setter: React.Dispatch<React.SetStateAction<ResolvedTokenState>>
    ) => {
      if (!isAddress(addr)) return;
      setter((prev) => ({ ...prev, loading: true, error: null }));
      try {
        const qs = owner ? `?owner=${owner}` : "";
        const res = await fetch(`/api/token/${addr}${qs}`);
        const data = (await res.json()) as {
          error?: string;
          token?: TokenMeta;
          price?: TokenPrice;
          balance?: string | null;
        };
        if (!res.ok || !data.token || !data.price) {
          setter((prev) => ({
            ...prev,
            loading: false,
            error: data.error || "Unable to resolve token on X Layer (196)",
          }));
          return;
        }
        setter({
          meta: data.token,
          price: data.price,
          balance: data.balance ?? null,
          loading: false,
          error: null,
        });
      } catch {
        setter((prev) => ({
          ...prev,
          loading: false,
          error: "Network error resolving token",
        }));
      }
    },
    []
  );

  useEffect(() => {
    void fetchTokenInfo(sellAddress, address, setSellState);
  }, [sellAddress, address, fetchTokenInfo]);

  useEffect(() => {
    void fetchTokenInfo(buyAddress, undefined, setBuyState);
  }, [buyAddress, fetchTokenInfo]);

  const sellAmountWei = useMemo(
    () => parseTokenUnitsSafe(sellAmountInput, sellState.meta.decimals),
    [sellAmountInput, sellState.meta.decimals]
  );

  const canAutoPrice =
    sellState.price.priceUsd !== null &&
    sellState.price.priceUsd > 0 &&
    buyState.price.priceUsd !== null &&
    buyState.price.priceUsd > 0;

  useEffect(() => {
    if (pricePreset === "custom" || !canAutoPrice) return;
    const sellFloat = Number(sellAmountInput.trim().replace(/,/g, ""));
    if (!Number.isFinite(sellFloat) || sellFloat <= 0) {
      setBuyAmountInput("");
      return;
    }
    const presetObj = PRICE_PRESETS.find((p) => p.key === pricePreset);
    const pct = presetObj?.pct ?? 0;
    const spotAsk =
      sellFloat * (sellState.price.priceUsd! / buyState.price.priceUsd!);
    const discountedAsk = spotAsk * (1 + pct / 100);
    setBuyAmountInput(formatDecimalInput(discountedAsk, buyState.meta.decimals));
  }, [
    pricePreset,
    canAutoPrice,
    sellAmountInput,
    sellState.price.priceUsd,
    buyState.price.priceUsd,
    buyState.meta.decimals,
  ]);

  const buyAmountWei = useMemo(
    () => parseTokenUnitsSafe(buyAmountInput, buyState.meta.decimals),
    [buyAmountInput, buyState.meta.decimals]
  );

  const isSellNative = isNativeAddress(sellState.meta.address);

  const { data: currentAllowance, refetch: refetchAllowance } = useReadContract({
    address: sellState.meta.address,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: address ? [address, ESCROW_ADDRESS] : undefined,
    chainId: XLAYER_CHAIN_ID,
    query: {
      enabled: Boolean(
        isConnected && address && !isSellNative && !sellState.error
      ),
    },
  });

  const needsApproval = useMemo(() => {
    if (isSellNative || !sellAmountWei) return false;
    const allowance = (currentAllowance as bigint | undefined) ?? 0n;
    return allowance < sellAmountWei;
  }, [isSellNative, sellAmountWei, currentAllowance]);

  const sameTokenError =
    sellState.meta.address.toLowerCase() === buyState.meta.address.toLowerCase();

  const trimmedPrivateBuyer = privateBuyerInput.trim();
  const privateBuyerError =
    trimmedPrivateBuyer.length > 0 && !isAddress(trimmedPrivateBuyer)
      ? "Private buyer must be a valid 0x EVM address"
      : null;

  const sellBalanceBigInt =
    sellState.balance !== null ? BigInt(sellState.balance) : null;
  const insufficientBalance =
    sellAmountWei !== null &&
    sellBalanceBigInt !== null &&
    sellAmountWei > sellBalanceBigInt;

  const sellFloat =
    sellAmountWei !== null
      ? Number(formatUnits(sellAmountWei, sellState.meta.decimals))
      : null;
  const buyFloat =
    buyAmountWei !== null
      ? Number(formatUnits(buyAmountWei, buyState.meta.decimals))
      : null;

  const sellValueUsd =
    sellFloat !== null && sellState.price.priceUsd !== null
      ? sellFloat * sellState.price.priceUsd
      : null;
  const askValueUsd =
    buyFloat !== null && buyState.price.priceUsd !== null
      ? buyFloat * buyState.price.priceUsd
      : null;

  const otcUnitPriceInQuote =
    sellFloat !== null && sellFloat > 0 && buyFloat !== null && buyFloat > 0
      ? buyFloat / sellFloat
      : null;

  const otcUnitPriceUsd =
    otcUnitPriceInQuote !== null && buyState.price.priceUsd !== null
      ? otcUnitPriceInQuote * buyState.price.priceUsd
      : null;

  const spreadPct =
    otcUnitPriceUsd !== null &&
    sellState.price.priceUsd !== null &&
    sellState.price.priceUsd > 0
      ? ((otcUnitPriceUsd - sellState.price.priceUsd) /
          sellState.price.priceUsd) *
        100
      : null;

  // Compute implied chart overlay even before typing an amount when a discount preset is chosen
  const chartOverlayPriceUsd = useMemo(() => {
    if (otcUnitPriceUsd !== null) return otcUnitPriceUsd;
    if (
      pricePreset !== "custom" &&
      sellState.price.priceUsd !== null &&
      sellState.price.priceUsd > 0
    ) {
      const pct = PRICE_PRESETS.find((p) => p.key === pricePreset)?.pct ?? 0;
      return sellState.price.priceUsd * (1 + pct / 100);
    }
    return null;
  }, [otcUnitPriceUsd, pricePreset, sellState.price.priceUsd]);

  const chartOverlaySpreadPct = useMemo(() => {
    if (spreadPct !== null) return spreadPct;
    if (
      pricePreset !== "custom" &&
      sellState.price.priceUsd !== null &&
      sellState.price.priceUsd > 0
    ) {
      return PRICE_PRESETS.find((p) => p.key === pricePreset)?.pct ?? 0;
    }
    return null;
  }, [spreadPct, pricePreset, sellState.price.priceUsd]);

  useEffect(() => {
    onDraftChange?.({
      sellTokenAddress: sellState.meta.address,
      sellSymbol: sellState.meta.symbol,
      otcPriceUsd: chartOverlayPriceUsd,
      spreadPct: chartOverlaySpreadPct,
    });
  }, [
    onDraftChange,
    sellState.meta.address,
    sellState.meta.symbol,
    chartOverlayPriceUsd,
    chartOverlaySpreadPct,
  ]);

  const sizeVsLiquidityPct =
    (askValueUsd ?? sellValueUsd) !== null &&
    sellState.price.liquidityUsd !== null &&
    sellState.price.liquidityUsd > 0
      ? ((askValueUsd ?? sellValueUsd)! / sellState.price.liquidityUsd) * 100
      : null;

  const makerProceedsOnFullFill = useMemo(() => {
    if (!buyAmountWei) return null;
    const fee = (buyAmountWei * BigInt(FEE_BPS)) / BigInt(BPS_DENOMINATOR);
    return buyAmountWei - fee;
  }, [buyAmountWei]);

  const wrongChain = isConnected && chainId !== XLAYER_CHAIN_ID;

  const handleSelectCustomSell = (val: string) => {
    setSellCustomInput(val);
    const trimmed = val.trim();
    if (isAddress(trimmed)) {
      setSellAddress(trimmed);
    }
  };

  const handleSelectCustomBuy = (val: string) => {
    setBuyCustomInput(val);
    const trimmed = val.trim();
    if (isAddress(trimmed)) {
      setBuyAddress(trimmed);
    }
  };

  const handleMaxSell = () => {
    if (sellBalanceBigInt === null) return;
    if (isSellNative) {
      const reserve = 5_000_000_000_000_000n;
      const usable =
        sellBalanceBigInt > reserve ? sellBalanceBigInt - reserve : 0n;
      setSellAmountInput(formatUnits(usable, sellState.meta.decimals));
    } else {
      setSellAmountInput(formatUnits(sellBalanceBigInt, sellState.meta.decimals));
    }
  };

  const handleSubmit = async () => {
    setTxError(null);
    if (!isConnected) {
      setWalletOpen(true);
      return;
    }
    if (wrongChain) {
      switchChain({ chainId: XLAYER_CHAIN_ID });
      return;
    }
    if (
      !sellAmountWei ||
      !buyAmountWei ||
      sameTokenError ||
      privateBuyerError ||
      sellState.error ||
      buyState.error ||
      insufficientBalance
    ) {
      return;
    }

    try {
      if (needsApproval) {
        setTxPhase("approving");
        const approveHash = await writeContractAsync({
          address: sellState.meta.address,
          abi: ERC20_ABI,
          functionName: "approve",
          args: [ESCROW_ADDRESS, sellAmountWei],
          chainId: XLAYER_CHAIN_ID,
        });
        if (publicClient) {
          await publicClient.waitForTransactionReceipt({ hash: approveHash });
        }
        await refetchAllowance();
        setTxPhase("idle");
        return;
      }

      setTxPhase("posting");
      const takerArg = (
        trimmedPrivateBuyer ? trimmedPrivateBuyer : NATIVE_TOKEN_ADDRESS
      ) as Address;
      const expirySec =
        Math.floor(Date.now() / 1000) + EXPIRY_SECONDS[expiryPreset];
      const expiryArg = BigInt(expirySec);
      const generatedKp = quantumGuard ? generateQuantumKeypair() : null;

      const txHash = generatedKp
        ? await writeContractAsync({
            address: ESCROW_ADDRESS,
            abi: BLOCKDESK_ESCROW_ABI,
            functionName: "createOfferQuantum",
            args: [
              sellState.meta.address,
              sellAmountWei,
              buyState.meta.address,
              buyAmountWei,
              allowPartialFill,
              takerArg,
              expiryArg,
              generatedKp.pqPubKeyHash,
            ],
            value: isSellNative ? sellAmountWei : 0n,
            chainId: XLAYER_CHAIN_ID,
          })
        : await writeContractAsync({
            address: ESCROW_ADDRESS,
            abi: BLOCKDESK_ESCROW_ABI,
            functionName: "createOffer",
            args: [
              sellState.meta.address,
              sellAmountWei,
              buyState.meta.address,
              buyAmountWei,
              allowPartialFill,
              takerArg,
              expiryArg,
            ],
            value: isSellNative ? sellAmountWei : 0n,
            chainId: XLAYER_CHAIN_ID,
          });

      let offerId = "";
      let actualEscrowedSell = sellAmountWei;
      let quantumPassFragment: string | undefined;

      if (publicClient) {
        const receipt = await publicClient.waitForTransactionReceipt({
          hash: txHash,
        });
        const decoded = parseEventLogs({
          abi: BLOCKDESK_ESCROW_ABI,
          eventName: "OfferCreated",
          logs: receipt.logs,
        });
        if (decoded.length > 0 && decoded[0].args.offerId !== undefined) {
          offerId = decoded[0].args.offerId.toString();
          if (decoded[0].args.sellAmount !== undefined) {
            actualEscrowedSell = decoded[0].args.sellAmount;
          }
        }

        if (generatedKp && offerId) {
          saveMakerQuantumKey(ESCROW_ADDRESS, offerId, {
            ...generatedKp,
            nextNonce: 2,
            createdAt: Date.now(),
          });

          try {
            const digest = await publicClient.readContract({
              address: ESCROW_ADDRESS,
              abi: BLOCKDESK_ESCROW_ABI,
              functionName: "getQuantumFillDigest",
              args: [
                BigInt(offerId),
                takerArg,
                actualEscrowedSell,
                1n,
                expiryArg,
              ],
            });
            const pqSignature = signQuantumDigest(
              digest,
              generatedKp.secretKeyHex
            );
            quantumPassFragment = encodeQuantumPass({
              offerId,
              signedTaker: takerArg,
              maxFillAmount: actualEscrowedSell.toString(),
              nonce: "1",
              sigDeadline: expirySec,
              pqPublicKey: generatedKp.publicKeyHex,
              pqSignature,
            });
          } catch {
            // Maker can always re-mint a pass on /deal/[id]
          }
        }
      }

      setCreatedReceipt({
        offerId,
        txHash,
        sellAmountLabel: formatTokenAmount(
          actualEscrowedSell,
          sellState.meta.decimals
        ),
        buyAmountLabel: formatTokenAmount(buyAmountWei, buyState.meta.decimals),
        sellSymbol: sellState.meta.symbol,
        buySymbol: buyState.meta.symbol,
        spreadPct,
        isQuantumGuarded: Boolean(generatedKp),
        quantumPassFragment,
      });
      setSellAmountInput("");
      setBuyAmountInput("");
      void fetchTokenInfo(sellAddress, address, setSellState);
      onDealCreated?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message.split("\n")[0] : "Transaction failed";
      setTxError(msg);
    } finally {
      setTxPhase("idle");
    }
  };

  const dealUrl =
    createdReceipt?.offerId && typeof window !== "undefined"
      ? `${window.location.origin}/deal/${createdReceipt.offerId}`
      : createdReceipt?.offerId
        ? `/deal/${createdReceipt.offerId}`
        : "";

  const quantumPassUrl =
    dealUrl && createdReceipt?.quantumPassFragment
      ? `${dealUrl}#pq=${createdReceipt.quantumPassFragment}`
      : "";

  const handleCopyDealLink = async (
    kind: "public" | "quantum",
    target: string
  ) => {
    if (!target) return;
    try {
      await navigator.clipboard.writeText(target);
      setCopiedLink(kind);
      setTimeout(() => setCopiedLink(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const tweetIntentUrl = useMemo(() => {
    if (!createdReceipt?.offerId) return "";
    const spreadText =
      createdReceipt.spreadPct !== null
        ? ` (${createdReceipt.spreadPct > 0 ? "+" : ""}${createdReceipt.spreadPct.toFixed(1)}% vs DEX)`
        : "";
    const text = `OTC Deal #${createdReceipt.offerId} on Offbook (X Layer 196): Selling ${createdReceipt.sellAmountLabel} ${createdReceipt.sellSymbol} for ${createdReceipt.buyAmountLabel} ${createdReceipt.buySymbol}${spreadText}. Atomic escrow, 0% slippage.`;
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/deal/${createdReceipt.offerId}`
        : `/deal/${createdReceipt.offerId}`;
    return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  }, [createdReceipt]);

  const primaryCtaLabel = (() => {
    if (!isConnected) return "Connect Wallet to Post Deal";
    if (wrongChain)
      return isSwitching ? "Switching Network..." : "Switch to X Layer (196)";
    if (sameTokenError) return "Sell & Quote Tokens Must Differ";
    if (sellState.error || buyState.error) return "Fix Token Contract Address";
    if (privateBuyerError) return "Invalid Private Buyer Address";
    if (!sellAmountWei) return "Enter Sell Amount";
    if (insufficientBalance) return `Insufficient ${sellState.meta.symbol} Balance`;
    if (!buyAmountWei) return "Enter Asking Amount";
    if (txPhase === "approving") return `Approving ${sellState.meta.symbol}...`;
    if (txPhase === "posting")
      return quantumGuard
        ? "Signing ML-DSA-65 & Posting..."
        : "Posting Deal On-Chain...";
    if (needsApproval) return `Approve ${sellState.meta.symbol}`;
    return quantumGuard
      ? "Post Quantum Deal & Mint Pass →"
      : "Post Deal & Mint Link →";
  })();

  const isCtaDisabled =
    txPhase !== "idle" ||
    isSwitching ||
    (isConnected &&
      !wrongChain &&
      (sameTokenError ||
        Boolean(sellState.error) ||
        Boolean(buyState.error) ||
        Boolean(privateBuyerError) ||
        !sellAmountWei ||
        !buyAmountWei ||
        insufficientBalance));

  return (
    <div className="space-y-4">
      {createdReceipt ? (
        <div className="rounded-2xl border border-[#A78BFA]/35 bg-[#7C3AED]/15 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="status-dot-live h-2 w-2 rounded-full bg-[#A78BFA]" />
              <span className="font-display text-sm font-bold tracking-[-0.02em] text-[#DDD6FE]">
                {createdReceipt.offerId
                  ? `Deal #${createdReceipt.offerId} Live on X Layer (196)`
                  : "Deal Posted on X Layer (196)"}
              </span>
            </div>
            <a
              href={explorerTxUrl(createdReceipt.txHash)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-xs text-[#B5B0CC] hover:text-white"
            >
              Tx {truncateAddress(createdReceipt.txHash, 8, 6)} ↗
            </a>
          </div>
          <p className="mt-2 font-display text-lg font-bold tracking-[-0.025em] tabular-nums text-[#F4F3FA]">
            Selling {createdReceipt.sellAmountLabel} {createdReceipt.sellSymbol}{" "}
            → Asking {createdReceipt.buyAmountLabel} {createdReceipt.buySymbol}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            {createdReceipt.offerId ? (
              <>
                {quantumPassUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyDealLink("quantum", quantumPassUrl)
                    }
                    className="btn-primary cursor-pointer px-4 py-2 text-xs"
                  >
                    {copiedLink === "quantum"
                      ? "Quantum Pass Copied"
                      : "Copy Quantum Pass Link"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => handleCopyDealLink("public", dealUrl)}
                  className={
                    quantumPassUrl
                      ? "btn-secondary cursor-pointer px-4 py-2 text-xs"
                      : "btn-primary cursor-pointer px-4 py-2 text-xs"
                  }
                >
                  {copiedLink === "public"
                    ? "Deal Link Copied"
                    : "Copy Deal Link"}
                </button>
                <Link
                  href={
                    createdReceipt.quantumPassFragment
                      ? `/deal/${createdReceipt.offerId}#pq=${createdReceipt.quantumPassFragment}`
                      : `/deal/${createdReceipt.offerId}`
                  }
                  className="btn-secondary px-4 py-2 text-xs"
                >
                  Open Deal Ticket ↗
                </Link>
                <a
                  href={tweetIntentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary px-4 py-2 text-xs"
                >
                  Share on X ↗
                </a>
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setCreatedReceipt(null)}
              className="ml-auto cursor-pointer text-xs font-semibold text-[#8C86A8] hover:text-white"
            >
              Dismiss ×
            </button>
          </div>
        </div>
      ) : null}

      {/* Step 1: Sell Asset */}
      <SpotlightCard className="p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C4B5FD]">
              STEP 01
            </span>
            <h3 className="mt-0.5 font-display text-lg font-bold tracking-[-0.025em] text-[#F4F3FA]">
              You Sell (Escrowed)
            </h3>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#8C86A8]">
            {sellState.loading
              ? "Syncing on-chain..."
              : sellState.price.priceUsd !== null
                ? `DEX Spot ${formatUnitPrice(sellState.price.priceUsd)}`
                : "Unpriced on DEX"}
          </span>
        </div>

        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {CANONICAL_TOKENS.map((tok) => {
            const active =
              sellState.meta.address.toLowerCase() === tok.address.toLowerCase();
            return (
              <button
                key={tok.address}
                type="button"
                onClick={() => {
                  setSellAddress(tok.address);
                  setSellCustomInput("");
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.975] ${
                  active
                    ? "border-[#A78BFA]/50 bg-[#7C3AED]/25 text-[#EDE9FE]"
                    : "border-white/[0.1] bg-white/[0.04] text-[#B5B0CC] hover:border-[#A78BFA]/35 hover:text-white"
                }`}
              >
                <TokenAvatar
                  symbol={tok.symbol}
                  address={tok.address}
                  logoURI={tok.logoURI}
                  size="xs"
                />
                <span>{tok.symbol}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3">
          <input
            type="text"
            value={sellCustomInput}
            onChange={(e) => handleSelectCustomSell(e.target.value)}
            placeholder="Or paste any X Layer ERC-20 token CA (0x...)"
            className="w-full rounded-xl border border-white/[0.15] bg-[#1A1533]/85 px-3.5 py-2.5 font-mono text-xs text-[#F8F7FE] placeholder-[#B0A8D4] transition-colors focus:border-[#C4B5FD] focus:outline-none"
          />
        </div>

        {sellState.error ? (
          <div className="mt-2 font-mono text-xs text-[#FDA4AF]">
            {sellState.error}
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8C86A8]">
            <span className="font-mono text-[11px]">
              {sellState.meta.symbol} · {sellState.meta.name} (
              {sellState.meta.decimals}d)
              {!sellState.meta.isNative ? (
                <>
                  {" · "}
                  <a
                    href={explorerAddressUrl(sellState.meta.address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#C4B5FD] hover:underline"
                  >
                    {truncateAddress(sellState.meta.address)} ↗
                  </a>
                </>
              ) : null}
            </span>
            {sellState.price.liquidityUsd !== null ? (
              <span className="font-mono text-[11px] tabular-nums">
                DEX Liq {formatUsd(sellState.price.liquidityUsd, true)}
              </span>
            ) : null}
          </div>
        )}

        <div className="mt-3 rounded-2xl border border-white/[0.13] bg-[#1A1533]/75 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <input
              type="text"
              inputMode="decimal"
              value={sellAmountInput}
              onChange={(e) => setSellAmountInput(e.target.value)}
              placeholder="0.00"
              aria-label="Sell Amount"
              className="w-full bg-transparent font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#F4F3FA] placeholder-white/25 focus:outline-none sm:text-3xl"
            />
            <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 font-display text-sm font-bold text-[#F4F3FA]">
              <TokenAvatar
                symbol={sellState.meta.symbol}
                address={sellState.meta.address}
                logoURI={sellState.meta.logoURI}
                size="sm"
              />
              {sellState.meta.symbol}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#8C86A8]">
            <span className="font-mono text-[11px] tabular-nums">
              {sellValueUsd !== null
                ? `≈ ${formatUsd(sellValueUsd)}`
                : "USD value unavailable"}
            </span>
            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
              <span>
                Bal:{" "}
                {sellBalanceBigInt !== null
                  ? formatTokenAmount(sellBalanceBigInt, sellState.meta.decimals)
                  : "—"}
              </span>
              {sellBalanceBigInt !== null && sellBalanceBigInt > 0n ? (
                <button
                  type="button"
                  onClick={handleMaxSell}
                  className="cursor-pointer rounded-full border border-[#A78BFA]/40 bg-[#7C3AED]/25 px-2 py-0.5 text-[10px] font-bold text-[#DDD6FE] hover:bg-[#7C3AED]/40"
                >
                  MAX
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </SpotlightCard>

      {/* Step 2: Quote Asset & Pricing */}
      <SpotlightCard className="p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C4B5FD]">
              STEP 02
            </span>
            <h3 className="mt-0.5 font-display text-lg font-bold tracking-[-0.025em] text-[#F4F3FA]">
              Asking Quote Asset
            </h3>
          </div>
          <SpreadBadge spreadPct={spreadPct} />
        </div>

        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {QUOTE_QUICK_TOKENS.map((tok) => {
            const active =
              buyState.meta.address.toLowerCase() === tok.address.toLowerCase();
            return (
              <button
                key={tok.address}
                type="button"
                onClick={() => {
                  setBuyAddress(tok.address);
                  setBuyCustomInput("");
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.975] ${
                  active
                    ? "border-[#A78BFA]/50 bg-[#7C3AED]/25 text-[#EDE9FE]"
                    : "border-white/[0.1] bg-white/[0.04] text-[#B5B0CC] hover:border-[#A78BFA]/35 hover:text-white"
                }`}
              >
                <TokenAvatar
                  symbol={tok.symbol}
                  address={tok.address}
                  logoURI={tok.logoURI}
                  size="xs"
                />
                <span>{tok.symbol}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3">
          <input
            type="text"
            value={buyCustomInput}
            onChange={(e) => handleSelectCustomBuy(e.target.value)}
            placeholder="Or paste custom quote ERC-20 CA (0x...)"
            className="w-full rounded-xl border border-white/[0.15] bg-[#1A1533]/85 px-3.5 py-2.5 font-mono text-xs text-[#F8F7FE] placeholder-[#B0A8D4] transition-colors focus:border-[#C4B5FD] focus:outline-none"
          />
        </div>

        {buyState.error ? (
          <div className="mt-2 font-mono text-xs text-[#FDA4AF]">
            {buyState.error}
          </div>
        ) : null}

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#B5B0CC]">
            Pricing Preset
          </span>
          <div className="flex flex-wrap gap-1.5">
            {PRICE_PRESETS.map((preset) => {
              const disabled = preset.key !== "custom" && !canAutoPrice;
              const active =
                pricePreset === preset.key ||
                (!canAutoPrice && preset.key === "custom");
              return (
                <button
                  key={preset.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => setPricePreset(preset.key)}
                  className={`cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? "border-[#A78BFA]/50 bg-[#7C3AED]/25 text-[#EDE9FE]"
                      : "border-white/[0.1] bg-white/[0.04] text-[#B5B0CC] hover:text-white"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 rounded-2xl border border-white/[0.13] bg-[#1A1533]/75 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <input
              type="text"
              inputMode="decimal"
              value={buyAmountInput}
              onChange={(e) => {
                setPricePreset("custom");
                setBuyAmountInput(e.target.value);
              }}
              placeholder="0.00"
              aria-label="Asking Amount"
              className="w-full bg-transparent font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#F4F3FA] placeholder-white/25 focus:outline-none sm:text-3xl"
            />
            <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 font-display text-sm font-bold text-[#F4F3FA]">
              <TokenAvatar
                symbol={buyState.meta.symbol}
                address={buyState.meta.address}
                logoURI={buyState.meta.logoURI}
                size="sm"
              />
              {buyState.meta.symbol}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#8C86A8]">
            <span className="font-mono text-[11px] tabular-nums">
              {askValueUsd !== null
                ? `≈ ${formatUsd(askValueUsd)}`
                : "Enter exact total asking amount"}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              {buyState.price.priceUsd !== null
                ? `${buyState.meta.symbol} Spot ${formatUnitPrice(buyState.price.priceUsd)}`
                : "Unpriced on DEX"}
            </span>
          </div>
        </div>
      </SpotlightCard>

      {/* Step 3: Terms + Execution Summary */}
      <SpotlightCard className="p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C4B5FD]">
              STEP 03
            </span>
            <h3 className="mt-0.5 font-display text-lg font-bold tracking-[-0.025em] text-[#F4F3FA]">
              Settlement Terms &amp; Summary
            </h3>
          </div>
          <LiquidityWarningBadge sizeVsLiquidityPct={sizeVsLiquidityPct} />
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-[#F4F3FA]">
                  Allow Partial Fills
                </div>
                <div className="mt-0.5 text-xs text-[#8C86A8]">
                  {allowPartialFill
                    ? "Buyers may fill any slice"
                    : "All-or-none single fill"}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowPartialFill}
                onClick={() => setAllowPartialFill((v) => !v)}
                className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-xs font-bold uppercase transition-all ${
                  allowPartialFill
                    ? "border-[#A78BFA]/45 bg-[#7C3AED]/25 text-[#EDE9FE]"
                    : "border-white/[0.1] bg-white/[0.04] text-[#8C86A8]"
                }`}
              >
                {allowPartialFill ? "ON" : "OFF"}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
            <div className="text-sm font-semibold text-[#F4F3FA]">Expiry</div>
            <div className="mt-2 grid grid-cols-4 gap-1">
              {(["6h", "24h", "7d", "30d"] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setExpiryPreset(preset)}
                  className={`cursor-pointer rounded-full border py-1 font-mono text-[11px] font-semibold tabular-nums transition-all ${
                    expiryPreset === preset
                      ? "border-[#A78BFA]/45 bg-[#7C3AED]/25 text-[#EDE9FE]"
                      : "border-white/[0.1] bg-white/[0.04] text-[#B5B0CC] hover:text-white"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3">
          <label className="block text-xs font-semibold text-[#B5B0CC]">
            Private Buyer (Optional 0x Address)
          </label>
          <input
            type="text"
            value={privateBuyerInput}
            onChange={(e) => setPrivateBuyerInput(e.target.value)}
            placeholder="Leave blank for public desk deal, or lock to one counterparty 0x..."
            className="mt-1.5 w-full rounded-xl border border-white/[0.15] bg-[#1A1533]/85 px-3.5 py-2.5 font-mono text-xs text-[#F8F7FE] placeholder-[#B0A8D4] transition-colors focus:border-[#C4B5FD] focus:outline-none"
          />
          {privateBuyerError ? (
            <div className="mt-1 font-mono text-xs text-[#FDA4AF]">
              {privateBuyerError}
            </div>
          ) : null}
        </div>

        <div className="mt-3">
          <button
            type="button"
            role="switch"
            aria-checked={quantumGuard}
            onClick={() => setQuantumGuard((v) => !v)}
            className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all ${
              quantumGuard
                ? "border-[#A855F7]/70 bg-gradient-to-r from-[#7C3AED]/30 via-[#9333EA]/25 to-[#EC4899]/20 text-white"
                : "border-white/[0.11] bg-white/[0.04] text-[#C4BFE0] hover:border-white/25 hover:text-white"
            }`}
          >
            <span className="inline-flex items-center gap-2 font-mono text-[11px] font-bold">
              <QuantumMark size={13} />
              <span>Quantum Guard (ML-DSA-65)</span>
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                quantumGuard
                  ? "bg-[#A855F7] text-white"
                  : "bg-white/10 text-[#C4BFE0]"
              }`}
            >
              {quantumGuard ? "ON" : "OFF"}
            </span>
          </button>
          {quantumGuard ? (
            <p className="mt-1.5 font-mono text-[10px] leading-relaxed text-[#E9D5FF]">
              Requires FIPS-204 ML-DSA-65 pass verified by X Layer precompile
              0x786c...0100. Maker cancel remains 0% &amp; unconditional.
            </p>
          ) : null}
        </div>

        <dl className="mt-4 space-y-2 border-t border-white/[0.08] pt-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#8C86A8]">OTC Unit Price</dt>
            <dd className="font-mono font-semibold tabular-nums text-[#F4F3FA]">
              {otcUnitPriceInQuote !== null
                ? `${formatQuoteRatio(otcUnitPriceInQuote)} ${buyState.meta.symbol} / ${sellState.meta.symbol}`
                : "—"}
              {otcUnitPriceUsd !== null
                ? ` (${formatUnitPrice(otcUnitPriceUsd)})`
                : ""}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#8C86A8]">Maker Receives on Full Fill</dt>
            <dd className="font-mono font-bold tabular-nums text-[#C4B5FD]">
              {makerProceedsOnFullFill !== null
                ? `${formatTokenAmount(makerProceedsOnFullFill, buyState.meta.decimals)} ${buyState.meta.symbol} (after 0.50% fee)`
                : "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#8C86A8]">Create &amp; Cancel Fee</dt>
            <dd className="font-mono font-semibold text-[#F4F3FA]">
              0% · Instant 100% Refund
            </dd>
          </div>
        </dl>

        {txError ? (
          <div className="mt-3.5 rounded-xl border border-[#FB7185]/40 bg-[#F43F5E]/15 p-3 font-mono text-xs text-[#FDA4AF]">
            {txError}
          </div>
        ) : null}

        <button
          type="button"
          disabled={isCtaDisabled}
          onClick={handleSubmit}
          className="btn-primary mt-4 w-full cursor-pointer px-5 py-3.5 text-sm"
        >
          {primaryCtaLabel}
        </button>
      </SpotlightCard>

      <WalletModal open={walletOpen} onClose={() => setWalletOpen(false)} />
    </div>
  );
}
