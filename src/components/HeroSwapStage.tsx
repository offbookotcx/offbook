"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import gsap from "gsap";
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
  ESCROW_ADDRESS,
  explorerTxUrl,
  FEE_BPS,
  isNativeAddress,
  NATIVE_TOKEN_ADDRESS,
  USDG_ADDRESS,
  XLAYER_CHAIN_ID,
} from "@/lib/constants";
import type { HydratedOffer, TokenMeta } from "@/lib/desk";
import {
  formatDecimalInput,
  formatQuoteRatio,
  formatSpreadLabel,
  formatTokenAmount,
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
import { BUILTIN_XLAYER_TOKENS, getBuiltinToken } from "@/lib/tokens";
import { QuantumMark } from "./BrandMarks";
import { FloatingAssetCard } from "./FloatingAssetCard";
import type { DealPrefillPayload } from "./PayoffShowcase";
import { TokenAvatar } from "./TokenAvatar";
import { WalletModal } from "./WalletModal";

type PricePreset = "-10" | "-5" | "-2" | "0" | "custom";
type ExpiryPreset = "6h" | "24h" | "7d" | "30d";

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

export interface HeroSwapDraftChange {
  sellTokenAddress: string;
  sellSymbol: string;
  otcPriceUsd: number | null;
  spreadPct: number | null;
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

function buildInitialTokenState(
  addr: Address,
  initialPrices: Record<string, TokenPrice>
): ResolvedTokenState {
  const builtin = getBuiltinToken(addr) ?? BUILTIN_XLAYER_TOKENS[0];
  const price = initialPrices[addr.toLowerCase()] ?? {
    address: addr.toLowerCase(),
    priceUsd: null,
    liquidityUsd: null,
    pools: null,
    source: "unpriced" as const,
  };
  return {
    meta: {
      address: builtin.address,
      symbol: builtin.symbol,
      name: builtin.name,
      decimals: builtin.decimals,
      logoURI: builtin.logoURI,
      isNative: Boolean(builtin.isNative),
    },
    price,
    balance: null,
    loading: false,
    error: null,
  };
}

export function HeroSwapStage({
  liveOffers,
  initialSpotPrices,
  prefill,
  onDealCreated,
  onDraftChange,
  docked = false,
}: {
  liveOffers: HydratedOffer[];
  initialSpotPrices: Record<string, TokenPrice>;
  prefill?: DealPrefillPayload | null;
  onDealCreated?: () => void;
  onDraftChange?: (draft: HeroSwapDraftChange) => void;
  docked?: boolean;
}) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient({ chainId: XLAYER_CHAIN_ID });
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();

  const stageRef = useRef<HTMLDivElement>(null);
  const leftCardRef = useRef<HTMLDivElement>(null);
  const rightCardRef = useRef<HTMLDivElement>(null);
  const isNearRef = useRef<boolean>(false);

  const [walletOpen, setWalletOpen] = useState(false);
  const [openSelector, setOpenSelector] = useState<"sell" | "buy" | null>(null);
  const [customCaInput, setCustomCaInput] = useState("");
  const [hoveredSatellite, setHoveredSatellite] = useState<
    "sell" | "buy" | null
  >(null);

  const [sellAddress, setSellAddress] = useState<string>(NATIVE_TOKEN_ADDRESS);
  const [sellState, setSellState] = useState<ResolvedTokenState>(() =>
    buildInitialTokenState(NATIVE_TOKEN_ADDRESS, initialSpotPrices)
  );
  const [sellAmountInput, setSellAmountInput] = useState<string>("");

  const [buyAddress, setBuyAddress] = useState<string>(USDG_ADDRESS);
  const [buyState, setBuyState] = useState<ResolvedTokenState>(() =>
    buildInitialTokenState(USDG_ADDRESS, initialSpotPrices)
  );
  const [buyAmountInput, setBuyAmountInput] = useState<string>("");

  const [pricePreset, setPricePreset] = useState<PricePreset>("-5");
  const [allowPartialFill, setAllowPartialFill] = useState<boolean>(true);
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>("24h");
  const [quantumGuard, setQuantumGuard] = useState<boolean>(false);
  const [showPrivateInput, setShowPrivateInput] = useState<boolean>(false);
  const [privateBuyerInput, setPrivateBuyerInput] = useState<string>("");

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

  // Close token selector popover on outside Escape
  useEffect(() => {
    if (!openSelector) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenSelector(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSelector]);

  // Apply external prefill from PayoffShowcase
  useEffect(() => {
    if (!prefill) return;
    setSellAddress(prefill.sellAddress);
    setBuyAddress(prefill.buyAddress);
    setPricePreset(prefill.pricePreset);
    if (prefill.sellAmount) {
      setSellAmountInput(prefill.sellAmount);
    }
  }, [prefill]);

  // GSAP initial resting state & idle float for desktop overlapping satellite cards
  useEffect(() => {
    const stage = stageRef.current;
    const leftEl = leftCardRef.current;
    const rightEl = rightCardRef.current;
    if (!stage || !leftEl || !rightEl) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    if (!isDesktop) return;

    const ctx = gsap.context(() => {
      gsap.set(leftEl, { x: 26, y: 0, scale: 0.94, rotation: 0, opacity: 0.92 });
      gsap.set(rightEl, {
        x: -26,
        y: 0,
        scale: 0.94,
        rotation: 0,
        opacity: 0.92,
      });

      if (!reducedMotion) {
        gsap.to(leftEl, {
          y: "+=6",
          duration: 3.1,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
        gsap.to(rightEl, {
          y: "-=6",
          duration: 3.4,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
      }
    }, stage);

    return () => ctx.revert();
  }, []);

  // Micro-scale pulse when switching sell or buy token
  const pulseSatellite = useCallback((side: "sell" | "buy") => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const target = side === "sell" ? leftCardRef.current : rightCardRef.current;
    if (!target) return;
    gsap.fromTo(
      target,
      { scale: 0.96 },
      {
        scale: isNearRef.current ? 1.03 : 0.94,
        duration: 0.36,
        ease: "back.out(1.8)",
      }
    );
  }, []);

  const handleStageMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !window.matchMedia("(min-width: 1024px)").matches
    ) {
      return;
    }
    const stage = stageRef.current;
    const leftEl = leftCardRef.current;
    const rightEl = rightCardRef.current;
    if (!stage || !leftEl || !rightEl) return;

    isNearRef.current = true;
    const rect = stage.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2;

    gsap.to(leftEl, {
      x: -18 + nx * 8,
      y: 10 + ny * 6,
      scale: 1.03,
      rotation: -1.5 + nx * 0.6,
      opacity: 1,
      duration: 0.55,
      ease: "power3.out",
      overwrite: "auto",
    });

    gsap.to(rightEl, {
      x: 18 + nx * 8,
      y: -10 + ny * 6,
      scale: 1.03,
      rotation: 1.5 + nx * 0.6,
      opacity: 1,
      duration: 0.55,
      ease: "power3.out",
      overwrite: "auto",
    });
  };

  const handleStageMouseLeave = () => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !window.matchMedia("(min-width: 1024px)").matches
    ) {
      return;
    }
    const leftEl = leftCardRef.current;
    const rightEl = rightCardRef.current;
    if (!leftEl || !rightEl) return;

    isNearRef.current = false;
    setHoveredSatellite(null);

    gsap.to(leftEl, {
      x: 26,
      y: 0,
      scale: 0.94,
      rotation: 0,
      opacity: 0.92,
      duration: 0.6,
      ease: "power3.out",
      overwrite: "auto",
    });
    gsap.to(rightEl, {
      x: -26,
      y: 0,
      scale: 0.94,
      rotation: 0,
      opacity: 0.92,
      duration: 0.6,
      ease: "power3.out",
      overwrite: "auto",
    });
  };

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
    void fetchTokenInfo(buyAddress, address, setBuyState);
  }, [buyAddress, address, fetchTokenInfo]);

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
    const pct = PRICE_PRESETS.find((p) => p.key === pricePreset)?.pct ?? 0;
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
      ? "Private buyer must be a valid 0x address"
      : null;

  const sellBalanceBigInt =
    sellState.balance !== null ? BigInt(sellState.balance) : null;
  const buyBalanceBigInt =
    buyState.balance !== null ? BigInt(buyState.balance) : null;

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

  const otcUnitPriceInQuote = useMemo(() => {
    if (sellFloat && sellFloat > 0 && buyFloat && buyFloat > 0) {
      return buyFloat / sellFloat;
    }
    if (canAutoPrice) {
      const pct =
        pricePreset === "custom"
          ? 0
          : (PRICE_PRESETS.find((p) => p.key === pricePreset)?.pct ?? 0);
      return (
        (sellState.price.priceUsd! / buyState.price.priceUsd!) *
        (1 + pct / 100)
      );
    }
    return null;
  }, [
    sellFloat,
    buyFloat,
    canAutoPrice,
    pricePreset,
    sellState.price.priceUsd,
    buyState.price.priceUsd,
  ]);

  const otcUnitPriceUsd = useMemo(() => {
    if (otcUnitPriceInQuote !== null && buyState.price.priceUsd !== null) {
      return otcUnitPriceInQuote * buyState.price.priceUsd;
    }
    return null;
  }, [otcUnitPriceInQuote, buyState.price.priceUsd]);

  const spreadPct = useMemo(() => {
    if (
      otcUnitPriceUsd !== null &&
      sellState.price.priceUsd !== null &&
      sellState.price.priceUsd > 0
    ) {
      return (
        ((otcUnitPriceUsd - sellState.price.priceUsd) /
          sellState.price.priceUsd) *
        100
      );
    }
    return null;
  }, [otcUnitPriceUsd, sellState.price.priceUsd]);

  useEffect(() => {
    onDraftChange?.({
      sellTokenAddress: sellState.meta.address,
      sellSymbol: sellState.meta.symbol,
      otcPriceUsd: otcUnitPriceUsd,
      spreadPct,
    });
  }, [
    onDraftChange,
    sellState.meta.address,
    sellState.meta.symbol,
    otcUnitPriceUsd,
    spreadPct,
  ]);

  // Live On-Chain Match Detection (100% real hydrated offers)
  const matchedLiveOffer = useMemo(() => {
    const sLower = sellState.meta.address.toLowerCase();
    const bLower = buyState.meta.address.toLowerCase();
    const candidates = liveOffers.filter(
      (o) =>
        o.status === "OPEN" &&
        o.sellToken.address.toLowerCase() === sLower &&
        o.buyToken.address.toLowerCase() === bLower
    );
    if (candidates.length === 0) return null;
    return candidates.sort(
      (a, b) => (a.spreadPct ?? 999) - (b.spreadPct ?? 999)
    )[0];
  }, [liveOffers, sellState.meta.address, buyState.meta.address]);

  const makerNetProceedsWei = useMemo(() => {
    if (!buyAmountWei) return null;
    const fee = (buyAmountWei * BigInt(FEE_BPS)) / BigInt(BPS_DENOMINATOR);
    return buyAmountWei - fee;
  }, [buyAmountWei]);

  const wrongChain = isConnected && chainId !== XLAYER_CHAIN_ID;

  const handleSelectToken = (side: "sell" | "buy", addr: string) => {
    if (side === "sell") {
      if (addr.toLowerCase() === buyAddress.toLowerCase()) {
        setBuyAddress(sellAddress);
        pulseSatellite("buy");
      }
      setSellAddress(addr);
      pulseSatellite("sell");
    } else {
      if (addr.toLowerCase() === sellAddress.toLowerCase()) {
        setSellAddress(buyAddress);
        pulseSatellite("sell");
      }
      setBuyAddress(addr);
      pulseSatellite("buy");
    }
    setOpenSelector(null);
    setCustomCaInput("");
  };

  const handleFlipTokens = () => {
    const prevSell = sellAddress;
    const prevBuy = buyAddress;
    setSellAddress(prevBuy);
    setBuyAddress(prevSell);
    setSellAmountInput("");
    setBuyAmountInput("");
    pulseSatellite("sell");
    pulseSatellite("buy");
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
            // Maker can always re-mint a pass on /deal/[id] from stored key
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
      setTxError(
        err instanceof Error ? err.message.split("\n")[0] : "Transaction failed"
      );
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

  const handleCopyLink = async (kind: "public" | "quantum", target: string) => {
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
    if (!isConnected) return "Connect Wallet";
    if (wrongChain)
      return isSwitching ? "Switching Network..." : "Switch to X Layer (196)";
    if (sameTokenError) return "Sell & Quote Tokens Must Differ";
    if (sellState.error || buyState.error) return "Fix Token Contract Address";
    if (privateBuyerError) return "Invalid Private Buyer Address";
    if (!sellAmountWei) return "Enter Amount to Escrow";
    if (insufficientBalance) return `Insufficient ${sellState.meta.symbol} Balance`;
    if (!buyAmountWei) return "Enter Asking Amount";
    if (txPhase === "approving") return `Approving ${sellState.meta.symbol}...`;
    if (txPhase === "posting")
      return quantumGuard
        ? "Signing ML-DSA-65 & Posting Deal..."
        : "Locking & Posting OTC Deal...";
    if (needsApproval) return `Approve ${sellState.meta.symbol}`;
    return quantumGuard ? "Lock & Post Quantum Deal" : "Lock & Post OTC Deal";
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

  const buyBalanceFormatted =
    isConnected && buyBalanceBigInt !== null
      ? formatTokenAmount(buyBalanceBigInt, buyState.meta.decimals)
      : null;

  return (
    <div
      id="hero-swap"
      ref={stageRef}
      onMouseMove={docked ? undefined : handleStageMouseMove}
      onMouseLeave={docked ? undefined : handleStageMouseLeave}
      className={
        docked
          ? "relative w-full scroll-mt-24"
          : "relative mx-auto w-full max-w-[940px] scroll-mt-20 px-1 py-4 sm:px-6 lg:px-16 lg:py-8"
      }
    >
      {/* Luminous Violet-Periwinkle-Pink Atmospheric Aura behind Dark Center Card */}
      {!docked ? (
        <div
          aria-hidden="true"
          className="hero-stage-aura pointer-events-none absolute inset-x-8 inset-y-2 rounded-full"
        />
      ) : null}

      {/* Satellite Card 1 — Bottom-Left (From / Selling Asset) */}
      {!docked ? (
        <div
          ref={leftCardRef}
          className={`hidden lg:block lg:absolute lg:bottom-5 lg:left-0 lg:w-[265px] ${
            hoveredSatellite === "sell" ? "lg:z-30" : "lg:z-10"
          }`}
        >
          <FloatingAssetCard
            variant="sell"
            tokenAddress={sellState.meta.address}
            symbol={sellState.meta.symbol}
            logoURI={sellState.meta.logoURI}
            spotPriceUsd={sellState.price.priceUsd}
            liquidityUsd={sellState.price.liquidityUsd}
            isHovered={hoveredSatellite === "sell"}
            onHoverChange={(h) => setHoveredSatellite(h ? "sell" : null)}
          />
        </div>
      ) : null}

      {/* Satellite Card 2 — Top-Right (To / Asking Asset) */}
      {!docked ? (
        <div
          ref={rightCardRef}
          className={`hidden lg:block lg:absolute lg:top-6 lg:right-0 lg:w-[260px] ${
            hoveredSatellite === "buy" ? "lg:z-30" : "lg:z-10"
          }`}
        >
          <FloatingAssetCard
            variant="buy"
            tokenAddress={buyState.meta.address}
            symbol={buyState.meta.symbol}
            logoURI={buyState.meta.logoURI}
            spotPriceUsd={buyState.price.priceUsd}
            liquidityUsd={buyState.price.liquidityUsd}
            balanceLabel={buyBalanceFormatted}
            spreadPct={spreadPct}
            isHovered={hoveredSatellite === "buy"}
            onHoverChange={(h) => setHoveredSatellite(h ? "buy" : null)}
          />
        </div>
      ) : null}

      {/* Centerpiece / Docked Dark-Glass OTC Swap Card */}
      <div
        className={`relative z-20 w-full border bg-gradient-to-b from-[#1E183A] via-[#1B1634] to-[#17122D] text-white transition-all duration-300 ${
          docked
            ? "rounded-2xl p-4 sm:p-5"
            : "mx-auto max-w-[470px] rounded-[28px] p-5 sm:p-6"
        } ${
          quantumGuard
            ? "border-[#A855F7]/70 shadow-[0_24px_70px_-18px_rgba(124,58,237,0.55),0_0_40px_-8px_rgba(217,70,239,0.34),inset_0_1px_0_rgba(216,180,254,0.35)]"
            : "border-white/[0.16] shadow-[0_24px_70px_-20px_rgba(10,7,26,0.7),inset_0_1px_0_rgba(255,255,255,0.16)]"
        }`}
      >
        {/* Card Header */}
        <div className="flex items-center justify-between gap-2 pb-4">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/offbook-mark.png"
              alt="Offbook"
              className="h-6 w-6 object-contain"
            />
            <h2 className="font-display text-xl font-bold tracking-[-0.03em] text-white">
              OTC Swap
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[#818CF8]/35 bg-[#4F46E5]/20 px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#C7D2FE]">
              0% SLIPPAGE
            </span>
            <span className="font-mono text-[10px] font-medium tracking-wider text-white/50">
              0.50% FILL FEE
            </span>
          </div>
        </div>

        {/* Inline Created Deal Receipt */}
        {createdReceipt ? (
          <div className="mb-4 rounded-[18px] border border-[#818CF8]/45 bg-[#4F46E5]/18 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-[#C7D2FE]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
                {createdReceipt.offerId
                  ? `Deal #${createdReceipt.offerId} Live on X Layer 196`
                  : "Deal Live on X Layer 196"}
              </span>
              <button
                type="button"
                onClick={() => setCreatedReceipt(null)}
                className="cursor-pointer font-mono text-xs text-white/50 hover:text-white"
              >
                ×
              </button>
            </div>
            <div className="mt-1.5 font-display text-sm font-bold tabular-nums text-white">
              {createdReceipt.sellAmountLabel} {createdReceipt.sellSymbol} →{" "}
              {createdReceipt.buyAmountLabel} {createdReceipt.buySymbol}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {createdReceipt.offerId ? (
                <>
                  {quantumPassUrl ? (
                    <button
                      type="button"
                      onClick={() => handleCopyLink("quantum", quantumPassUrl)}
                      className="cursor-pointer rounded-full bg-gradient-to-r from-[#7C3AED] to-[#D946EF] px-3 py-1 font-mono text-[11px] font-bold text-white shadow-sm hover:brightness-110"
                    >
                      {copiedLink === "quantum"
                        ? "Quantum Pass Copied"
                        : "Copy Quantum Pass Link"}
                    </button>
                  ) : null}
                  <Link
                    href={
                      createdReceipt.quantumPassFragment
                        ? `/deal/${createdReceipt.offerId}#pq=${createdReceipt.quantumPassFragment}`
                        : `/deal/${createdReceipt.offerId}`
                    }
                    className="rounded-full border border-[#A78BFA]/50 bg-[#7C3AED] px-3 py-1 font-mono text-[11px] font-bold text-white hover:bg-[#8B5CF6]"
                  >
                    Open Ticket ↗
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleCopyLink("public", dealUrl)}
                    className="cursor-pointer rounded-full border border-white/20 bg-white/10 px-3 py-1 font-mono text-[11px] font-semibold text-white hover:bg-white/15"
                  >
                    {copiedLink === "public"
                      ? "Copied"
                      : "Copy Public Deal Link"}
                  </button>
                  <a
                    href={tweetIntentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-white/15 bg-white/5 px-3 py-1 font-mono text-[11px] text-white/80 hover:text-white"
                  >
                    Share on X ↗
                  </a>
                </>
              ) : null}
              <a
                href={explorerTxUrl(createdReceipt.txHash)}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto font-mono text-[10px] text-white/60 hover:text-white"
              >
                Tx ↗
              </a>
            </div>
          </div>
        ) : null}

        {/* FROM (Selling) Inner Well */}
        <div className="relative rounded-[20px] border border-white/[0.08] bg-white/[0.045] p-4">
          <div className="flex items-center justify-between text-xs text-white/55">
            <span className="font-medium">From (Escrow)</span>
            <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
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
                  className="cursor-pointer rounded-full border border-[#818CF8]/40 bg-[#4F46E5]/25 px-2 py-0.5 text-[10px] font-bold text-[#C7D2FE] hover:bg-[#4F46E5]/40"
                >
                  MAX
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setCustomCaInput("");
                setOpenSelector((prev) => (prev === "sell" ? null : "sell"));
              }}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.07] py-1.5 pr-3 pl-2 text-sm font-bold text-white transition-colors hover:border-white/25 hover:bg-white/[0.12]"
            >
              <TokenAvatar
                symbol={sellState.meta.symbol}
                address={sellState.meta.address}
                logoURI={sellState.meta.logoURI}
                size="sm"
                className="ring-white/20"
              />
              <span>{sellState.meta.symbol}</span>
              <span className="text-[11px] text-white/60">▾</span>
            </button>

            <input
              type="text"
              inputMode="decimal"
              value={sellAmountInput}
              onChange={(e) => setSellAmountInput(e.target.value)}
              placeholder="0.00"
              aria-label="From Sell Amount"
              className="w-full min-w-0 bg-transparent text-right font-display text-2xl font-bold tracking-[-0.03em] tabular-nums text-white placeholder-white/25 focus:outline-none sm:text-3xl"
            />
          </div>

          <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-white/45">
            <span>
              {sellState.loading
                ? "Resolving..."
                : sellState.price.priceUsd !== null
                  ? `Spot ${formatUsd(sellState.price.priceUsd)}`
                  : "Unpriced on DEX"}
            </span>
            <span>
              {sellValueUsd !== null ? `≈ ${formatUsd(sellValueUsd)}` : "$0.00"}
            </span>
          </div>

          {sellState.error ? (
            <div className="mt-1.5 font-mono text-[11px] text-[#FDA4AF]">
              {sellState.error}
            </div>
          ) : null}

          {/* Dark Token Selector Popover for FROM */}
          {openSelector === "sell" ? (
            <div className="absolute right-0 left-0 top-full z-40 mt-2 rounded-2xl border border-white/[0.18] bg-[#1E183A] p-3 shadow-[0_24px_60px_rgba(10,7,26,0.78)]">
              <div className="flex items-center justify-between pb-2 text-[11px] font-semibold text-white/60">
                <span>Select Sell Token (X Layer 196)</span>
                <button
                  type="button"
                  onClick={() => setOpenSelector(null)}
                  className="cursor-pointer px-1 text-white/50 hover:text-white"
                >
                  ×
                </button>
              </div>
              <input
                type="text"
                value={customCaInput}
                onChange={(e) => {
                  const v = e.target.value;
                  setCustomCaInput(v);
                  if (isAddress(v.trim())) {
                    handleSelectToken("sell", v.trim());
                  }
                }}
                placeholder="Paste any X Layer ERC-20 CA (0x...)"
                className="mb-2.5 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs text-white placeholder-white/35 focus:border-[#818CF8] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                {BUILTIN_XLAYER_TOKENS.map((tok) => (
                  <button
                    key={tok.address}
                    type="button"
                    onClick={() => handleSelectToken("sell", tok.address)}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      sellAddress.toLowerCase() === tok.address.toLowerCase()
                        ? "border-[#818CF8]/50 bg-[#4F46E5]/25 text-white"
                        : "border-white/[0.06] bg-white/[0.03] text-white/80 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    <TokenAvatar
                      symbol={tok.symbol}
                      address={tok.address}
                      logoURI={tok.logoURI}
                      size="sm"
                      className="ring-white/20"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold">
                        {tok.symbol}
                      </div>
                      <div className="truncate text-[10px] text-white/45">
                        {tok.name}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Center Flip Button */}
        <div className="relative z-10 -my-3 flex justify-center">
          <button
            type="button"
            onClick={handleFlipTokens}
            title="Flip Sell and Quote Tokens"
            aria-label="Flip Sell and Quote Tokens"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#192038] font-mono text-sm font-bold text-white shadow-lg transition-all hover:border-white/30 hover:bg-[#232D4F] active:scale-95"
          >
            ↕
          </button>
        </div>

        {/* TO (Asking) Inner Well */}
        <div className="relative rounded-[20px] border border-white/[0.08] bg-white/[0.045] p-4">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-white/55">
            <span className="font-medium">To (Fixed Ask)</span>
            <div className="flex items-center gap-1">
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
                    className={`cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
                      active
                        ? "border-[#818CF8]/60 bg-[#4F46E5]/30 text-white"
                        : "border-white/[0.08] bg-white/[0.03] text-white/55 hover:text-white"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setCustomCaInput("");
                setOpenSelector((prev) => (prev === "buy" ? null : "buy"));
              }}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.07] py-1.5 pr-3 pl-2 text-sm font-bold text-white transition-colors hover:border-white/25 hover:bg-white/[0.12]"
            >
              <TokenAvatar
                symbol={buyState.meta.symbol}
                address={buyState.meta.address}
                logoURI={buyState.meta.logoURI}
                size="sm"
                className="ring-white/20"
              />
              <span>{buyState.meta.symbol}</span>
              <span className="text-[11px] text-white/60">▾</span>
            </button>

            <input
              type="text"
              inputMode="decimal"
              value={buyAmountInput}
              onChange={(e) => {
                setPricePreset("custom");
                setBuyAmountInput(e.target.value);
              }}
              placeholder="0.00"
              aria-label="To Asking Amount"
              className="w-full min-w-0 bg-transparent text-right font-display text-2xl font-bold tracking-[-0.03em] tabular-nums text-white placeholder-white/25 focus:outline-none sm:text-3xl"
            />
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                spreadPct === null
                  ? "bg-white/[0.06] text-white/50"
                  : spreadPct <= 0
                    ? "bg-[#4F46E5]/30 text-[#C7D2FE]"
                    : "bg-[#EC4899]/25 text-[#FBCFE8]"
              }`}
            >
              {formatSpreadLabel(spreadPct)}
            </span>
            <span className="text-white/50">
              {askValueUsd !== null ? `≈ ${formatUsd(askValueUsd)}` : "$0.00"}
            </span>
          </div>

          {buyState.error ? (
            <div className="mt-1.5 font-mono text-[11px] text-[#FDA4AF]">
              {buyState.error}
            </div>
          ) : null}

          {/* Dark Token Selector Popover for TO */}
          {openSelector === "buy" ? (
            <div className="absolute right-0 left-0 top-full z-40 mt-2 rounded-2xl border border-white/[0.18] bg-[#1E183A] p-3 shadow-[0_24px_60px_rgba(10,7,26,0.78)]">
              <div className="flex items-center justify-between pb-2 text-[11px] font-semibold text-white/60">
                <span>Select Quote Asset (X Layer 196)</span>
                <button
                  type="button"
                  onClick={() => setOpenSelector(null)}
                  className="cursor-pointer px-1 text-white/50 hover:text-white"
                >
                  ×
                </button>
              </div>
              <input
                type="text"
                value={customCaInput}
                onChange={(e) => {
                  const v = e.target.value;
                  setCustomCaInput(v);
                  if (isAddress(v.trim())) {
                    handleSelectToken("buy", v.trim());
                  }
                }}
                placeholder="Paste any X Layer ERC-20 CA (0x...)"
                className="mb-2.5 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs text-white placeholder-white/35 focus:border-[#818CF8] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                {BUILTIN_XLAYER_TOKENS.map((tok) => (
                  <button
                    key={tok.address}
                    type="button"
                    onClick={() => handleSelectToken("buy", tok.address)}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      buyAddress.toLowerCase() === tok.address.toLowerCase()
                        ? "border-[#818CF8]/50 bg-[#4F46E5]/25 text-white"
                        : "border-white/[0.06] bg-white/[0.03] text-white/80 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    <TokenAvatar
                      symbol={tok.symbol}
                      address={tok.address}
                      logoURI={tok.logoURI}
                      size="sm"
                      className="ring-white/20"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold">
                        {tok.symbol}
                      </div>
                      <div className="truncate text-[10px] text-white/45">
                        {tok.name}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Bottom Dark Quote / Live Match & Deal Terms Well */}
        <div className="mt-3 space-y-2.5 rounded-[18px] border border-white/[0.11] bg-[#141028]/80 p-3.5">
          {/* Live On-Chain Match Row */}
          {matchedLiveOffer ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#818CF8]/35 bg-[#4F46E5]/18 px-3 py-2">
              <div className="flex items-center gap-2 font-mono text-[11px] font-semibold text-[#E0E7FF]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
                <span>
                  LIVE MATCH · Deal #{matchedLiveOffer.id} ·{" "}
                  {formatSpreadLabel(matchedLiveOffer.spreadPct)}
                </span>
              </div>
              <Link
                href={`/deal/${matchedLiveOffer.id}`}
                className="font-mono text-[11px] font-bold text-[#93C5FD] hover:text-white"
              >
                Fill Deal →
              </Link>
            </div>
          ) : null}

          {/* OTC Unit Rate + Maker Net Proceeds */}
          <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
            <span className="text-white/50">OTC Rate</span>
            <span className="font-semibold text-white">
              {otcUnitPriceInQuote !== null
                ? `1 ${sellState.meta.symbol} = ${formatQuoteRatio(otcUnitPriceInQuote)} ${buyState.meta.symbol}`
                : "—"}
            </span>
          </div>

          {makerNetProceedsWei !== null ? (
            <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
              <span className="text-white/50">Maker Net (0.50% fill fee)</span>
              <span className="font-semibold text-[#C7D2FE]">
                {formatTokenAmount(makerNetProceedsWei, buyState.meta.decimals)}{" "}
                {buyState.meta.symbol}
              </span>
            </div>
          ) : null}

          {/* Compact Terms Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={allowPartialFill}
              onClick={() => setAllowPartialFill((v) => !v)}
              className={`cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold transition-colors ${
                allowPartialFill
                  ? "border-[#818CF8]/45 bg-[#4F46E5]/25 text-[#E0E7FF]"
                  : "border-white/10 bg-white/[0.04] text-white/55"
              }`}
            >
              Partial: {allowPartialFill ? "ON" : "OFF"}
            </button>

            <div className="flex items-center gap-1">
              {(["6h", "24h", "7d", "30d"] as const).map((exp) => (
                <button
                  key={exp}
                  type="button"
                  onClick={() => setExpiryPreset(exp)}
                  className={`cursor-pointer rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums transition-colors ${
                    expiryPreset === exp
                      ? "border-[#818CF8]/50 bg-[#4F46E5]/25 text-white"
                      : "border-white/10 bg-white/[0.03] text-white/50 hover:text-white"
                  }`}
                >
                  {exp}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowPrivateInput((v) => !v)}
              className="cursor-pointer font-mono text-[10px] font-semibold text-white/60 hover:text-white"
            >
              {showPrivateInput || trimmedPrivateBuyer
                ? "− Private"
                : "+ Private (0x)"}
            </button>
          </div>

          {/* Native X Layer ML-DSA-65 Quantum Guard Toggle */}
          <div className="border-t border-white/[0.07] pt-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={quantumGuard}
              onClick={() => setQuantumGuard((v) => !v)}
              className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left transition-all ${
                quantumGuard
                  ? "border-[#A855F7]/65 bg-gradient-to-r from-[#7C3AED]/30 via-[#9333EA]/25 to-[#EC4899]/20 text-white"
                  : "border-white/[0.08] bg-white/[0.03] text-white/70 hover:border-white/20 hover:text-white"
              }`}
            >
              <span className="inline-flex items-center gap-2 font-mono text-[11px] font-bold">
                <QuantumMark size={13} />
                <span>Quantum Guard (ML-DSA-65)</span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                  quantumGuard
                    ? "bg-[#A855F7] text-white"
                    : "bg-white/10 text-white/60"
                }`}
              >
                {quantumGuard ? "ON" : "OFF"}
              </span>
            </button>
            {quantumGuard ? (
              <p className="mt-2 font-mono text-[10px] leading-relaxed text-[#E9D5FF]">
                Hybrid Post-Quantum (ECDSA + FIPS 204 ML-DSA-65): Requires
                ML-DSA-65 pass verified by X Layer precompile 0x786c...0100 ·
                Maker cancel always free.
              </p>
            ) : null}
          </div>

          {showPrivateInput ? (
            <div className="pt-1">
              <input
                type="text"
                value={privateBuyerInput}
                onChange={(e) => setPrivateBuyerInput(e.target.value)}
                placeholder="Optional counterparty 0x address..."
                className="w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 font-mono text-[11px] text-white placeholder-white/35 focus:border-[#818CF8] focus:outline-none"
              />
              {privateBuyerError ? (
                <div className="mt-1 font-mono text-[10px] text-[#FDA4AF]">
                  {privateBuyerError}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {txError ? (
          <div className="mt-3 rounded-xl border border-[#F43F5E]/40 bg-[#F43F5E]/15 px-3 py-2 font-mono text-[11px] text-[#FDA4AF]">
            {txError}
          </div>
        ) : null}

        {/* Electric Cobalt -> Indigo -> Violet Primary Pill CTA */}
        <button
          type="button"
          disabled={isCtaDisabled}
          onClick={handleSubmit}
          className="btn-swap-primary mt-4 w-full cursor-pointer py-4 text-sm"
        >
          {primaryCtaLabel}
        </button>

        <div className="mt-3 flex items-center justify-between font-mono text-[10px] text-white/40">
          <span>0% create &amp; cancel fee</span>
          <span>Atomic Escrow · {truncateAddress(ESCROW_ADDRESS)}</span>
        </div>
      </div>

      {/* Mobile / Tablet Responsive Grid for the 2 Satellite Cards (Zero Overlap) */}
      {!docked ? (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
          <FloatingAssetCard
            variant="sell"
            tokenAddress={sellState.meta.address}
            symbol={sellState.meta.symbol}
            logoURI={sellState.meta.logoURI}
            spotPriceUsd={sellState.price.priceUsd}
            liquidityUsd={sellState.price.liquidityUsd}
          />
          <FloatingAssetCard
            variant="buy"
            tokenAddress={buyState.meta.address}
            symbol={buyState.meta.symbol}
            logoURI={buyState.meta.logoURI}
            spotPriceUsd={buyState.price.priceUsd}
            liquidityUsd={buyState.price.liquidityUsd}
            balanceLabel={buyBalanceFormatted}
            spreadPct={spreadPct}
          />
        </div>
      ) : null}

      <WalletModal open={walletOpen} onClose={() => setWalletOpen(false)} />
    </div>
  );
}
