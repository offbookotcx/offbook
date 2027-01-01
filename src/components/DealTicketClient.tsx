"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { formatUnits, isAddress, keccak256, type Address } from "viem";
import {
  useAccount,
  useBalance,
  useChainId,
  usePublicClient,
  useReadContract,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { BLOCKDESK_ESCROW_ABI, ERC20_ABI } from "@/lib/abi";
import {
  ESCROW_ADDRESS,
  explorerAddressUrl,
  explorerTxUrl,
  ML_DSA_65_PRECOMPILE,
  NATIVE_TOKEN_ADDRESS,
  XLAYER_CHAIN_ID,
} from "@/lib/constants";
import type { DealDetailState } from "@/lib/desk";
import type { TokenCaConfig } from "@/lib/token-config";
import {
  computePreviewFillMath,
  formatCountdown,
  formatQuoteRatio,
  formatTokenAmount,
  formatUnitPrice,
  formatUsd,
  parseTokenUnitsSafe,
  truncateAddress,
} from "@/lib/format";
import {
  decodeQuantumPass,
  encodeQuantumPass,
  loadMakerQuantumKey,
  saveMakerQuantumKey,
  signQuantumDigest,
  type QuantumPassPayload,
  type StoredMakerQuantumKey,
} from "@/lib/quantum";
import {
  LiquidityWarningBadge,
  QuantumBadge,
  SpreadBadge,
  StatusBadge,
} from "./Badges";
import { QuantumMark } from "./BrandMarks";
import { DeskHeader } from "./DeskHeader";
import { LiveTokenChart } from "./LiveTokenChart";
import { SpotlightCard } from "./SpotlightCard";
import { TokenAvatar } from "./TokenAvatar";
import { WalletModal } from "./WalletModal";

export function DealTicketClient({
  initialDetail,
  initialTokenCa,
}: {
  initialDetail: DealDetailState;
  initialTokenCa?: TokenCaConfig;
}) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient({ chainId: XLAYER_CHAIN_ID });
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();

  const containerRef = useRef<HTMLDivElement>(null);

  const [detail, setDetail] = useState<DealDetailState>(initialDetail);
  const [walletOpen, setWalletOpen] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [txPhase, setTxPhase] = useState<
    "idle" | "approving" | "filling" | "cancelling"
  >("idle");
  const [txError, setTxError] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<`0x${string}` | null>(null);
  const [nowSec, setNowSec] = useState<number>(() =>
    Math.floor(initialDetail.updatedAt / 1000)
  );

  // Post-Quantum Pass state (URL fragment or pasted input)
  const [passInput, setPassInput] = useState<string>("");
  const [quantumPass, setQuantumPass] = useState<QuantumPassPayload | null>(
    null
  );
  const [passParseError, setPassParseError] = useState<string | null>(null);

  // Maker Quantum Pass Minter drawer state
  const [storedMakerKey, setStoredMakerKey] =
    useState<StoredMakerQuantumKey | null>(null);
  const [mintTakerInput, setMintTakerInput] = useState<string>("");
  const [mintMaxFillInput, setMintMaxFillInput] = useState<string>("");
  const [mintDeadlineHours, setMintDeadlineHours] = useState<number>(24);
  const [mintingPass, setMintingPass] = useState<boolean>(false);
  const [mintedPassUrl, setMintedPassUrl] = useState<string | null>(null);
  const [mintError, setMintError] = useState<string | null>(null);

  const offer = detail.offer;

  const [fillInput, setFillInput] = useState<string>(() =>
    offer
      ? formatUnits(
          BigInt(offer.remainingSellAmount),
          offer.sellToken.decimals
        )
      : ""
  );

  // Load #pq=... fragment from URL hash & stored maker PQ key from localStorage
  useEffect(() => {
    if (!offer || !offer.isQuantumGuarded) return;

    const parseHash = () => {
      if (typeof window === "undefined") return;
      const hash = window.location.hash;
      if (hash && hash.includes("pq=")) {
        const decoded = decodeQuantumPass(hash);
        if (decoded) {
          setQuantumPass(decoded);
          setPassInput(hash);
          setPassParseError(null);
        }
      }
    };

    parseHash();
    window.addEventListener("hashchange", parseHash);

    const key = loadMakerQuantumKey(ESCROW_ADDRESS, offer.id);
    setStoredMakerKey(key);
    setMintMaxFillInput(
      formatUnits(BigInt(offer.remainingSellAmount), offer.sellToken.decimals)
    );

    return () => window.removeEventListener("hashchange", parseHash);
  }, [offer]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      gsap.from("[data-ticket-reveal]", {
        y: 20,
        opacity: 0,
        duration: 0.65,
        stagger: 0.08,
        ease: "power3.out",
        clearProps: "transform,opacity",
      });
    }, el);

    return () => ctx.revert();
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const refreshDeal = useCallback(async () => {
    if (!offer) return;
    const res = await fetch(`/api/deal/${offer.id}`, { cache: "no-store" });
    if (res.ok) {
      const next = (await res.json()) as DealDetailState;
      setDetail(next);
      setNowSec(Math.floor(Date.now() / 1000));
      if (next.offer) {
        setFillInput(
          formatUnits(
            BigInt(next.offer.remainingSellAmount),
            next.offer.sellToken.decimals
          )
        );
      }
    }
  }, [offer]);

  const remainingSellWei = offer ? BigInt(offer.remainingSellAmount) : 0n;
  const initialSellWei = offer ? BigInt(offer.initialSellAmount) : 0n;
  const initialBuyWei = offer ? BigInt(offer.initialBuyAmount) : 0n;

  const fillSellAmountWei = useMemo(() => {
    if (!offer) return 0n;
    if (!offer.allowPartialFill) return remainingSellWei;
    const parsed = parseTokenUnitsSafe(fillInput, offer.sellToken.decimals);
    return parsed ?? 0n;
  }, [offer, fillInput, remainingSellWei]);

  const isFillRangeValid =
    offer !== null &&
    offer.status === "OPEN" &&
    fillSellAmountWei > 0n &&
    fillSellAmountWei <= remainingSellWei;

  const { data: onChainPreview } = useReadContract({
    address: ESCROW_ADDRESS,
    abi: BLOCKDESK_ESCROW_ABI,
    functionName: "previewFill",
    args:
      offer && isFillRangeValid
        ? [BigInt(offer.id), fillSellAmountWei]
        : undefined,
    chainId: XLAYER_CHAIN_ID,
    query: {
      enabled: Boolean(offer && isFillRangeValid),
    },
  });

  // Live on-chain Quantum Pass verification against BlockDeskEscrowPQ + X Layer precompile 0x786c...0100
  const passMatchesOffer = Boolean(
    offer && quantumPass && quantumPass.offerId === offer.id
  );
  const passKeyHashMatches = Boolean(
    offer &&
      quantumPass &&
      keccak256(quantumPass.pqPublicKey).toLowerCase() ===
        offer.pqPubKeyHash.toLowerCase()
  );

  const { data: onChainDigest } = useReadContract({
    address: ESCROW_ADDRESS,
    abi: BLOCKDESK_ESCROW_ABI,
    functionName: "getQuantumFillDigest",
    args:
      offer && quantumPass && passMatchesOffer
        ? [
            BigInt(offer.id),
            quantumPass.signedTaker,
            BigInt(quantumPass.maxFillAmount),
            BigInt(quantumPass.nonce),
            BigInt(quantumPass.sigDeadline),
          ]
        : undefined,
    chainId: XLAYER_CHAIN_ID,
    query: {
      enabled: Boolean(offer?.isQuantumGuarded && quantumPass && passMatchesOffer),
    },
  });

  const { data: onChainNonceUsed } = useReadContract({
    address: ESCROW_ADDRESS,
    abi: BLOCKDESK_ESCROW_ABI,
    functionName: "usedQuantumNonces",
    args:
      offer && quantumPass && passMatchesOffer
        ? [BigInt(offer.id), BigInt(quantumPass.nonce)]
        : undefined,
    chainId: XLAYER_CHAIN_ID,
    query: {
      enabled: Boolean(offer?.isQuantumGuarded && quantumPass && passMatchesOffer),
    },
  });

  const { data: onChainPrecompileValid, isFetching: verifyingPrecompile } =
    useReadContract({
      address: ESCROW_ADDRESS,
      abi: BLOCKDESK_ESCROW_ABI,
      functionName: "verifyMlDsa65",
      args:
        quantumPass && onChainDigest
          ? [
              quantumPass.pqPublicKey,
              quantumPass.pqSignature,
              onChainDigest as `0x${string}`,
            ]
          : undefined,
      chainId: XLAYER_CHAIN_ID,
      query: {
        enabled: Boolean(
          offer?.isQuantumGuarded &&
            quantumPass &&
            passMatchesOffer &&
            passKeyHashMatches &&
            onChainDigest
        ),
      },
    });

  const quantumPassIssue = useMemo((): string | null => {
    if (!offer?.isQuantumGuarded) return null;
    if (!quantumPass) return "Quantum Pass required to settle this deal";
    if (!passMatchesOffer)
      return `Pass is for Deal #${quantumPass.offerId}, not Deal #${offer.id}`;
    if (!passKeyHashMatches)
      return "Public key hash does not match offer.pqPubKeyHash";
    if (quantumPass.sigDeadline < nowSec) return "Quantum Pass deadline expired";
    if (onChainNonceUsed === true)
      return `Quantum nonce #${quantumPass.nonce} already consumed`;
    if (
      quantumPass.signedTaker.toLowerCase() !== NATIVE_TOKEN_ADDRESS &&
      isConnected &&
      address &&
      quantumPass.signedTaker.toLowerCase() !== address.toLowerCase()
    ) {
      return `Pass bound to ${truncateAddress(quantumPass.signedTaker)}`;
    }
    if (fillSellAmountWei > BigInt(quantumPass.maxFillAmount)) {
      return `Fill exceeds pass max (${formatTokenAmount(quantumPass.maxFillAmount, offer.sellToken.decimals)} ${offer.sellToken.symbol})`;
    }
    if (onChainPrecompileValid === false) {
      return "X Layer precompile 0x786c...0100 rejected ML-DSA-65 signature (0x00)";
    }
    return null;
  }, [
    offer,
    quantumPass,
    passMatchesOffer,
    passKeyHashMatches,
    nowSec,
    onChainNonceUsed,
    isConnected,
    address,
    fillSellAmountWei,
    onChainPrecompileValid,
  ]);

  const isQuantumReady =
    !offer?.isQuantumGuarded ||
    (Boolean(quantumPass) &&
      quantumPassIssue === null &&
      onChainPrecompileValid === true);

  const mirroredPreview = useMemo(
    () =>
      computePreviewFillMath(fillSellAmountWei, initialBuyWei, initialSellWei),
    [fillSellAmountWei, initialBuyWei, initialSellWei]
  );

  const previewTuple = onChainPreview as
    | readonly [bigint, bigint, bigint]
    | undefined;
  const buyRequiredWei = previewTuple?.[0] ?? mirroredPreview.buyRequired;
  const feeAmountWei = previewTuple?.[1] ?? mirroredPreview.feeAmount;
  const makerProceedsWei = previewTuple?.[2] ?? mirroredPreview.makerProceeds;

  const isBuyNative = Boolean(offer?.buyToken.isNative);

  const { data: nativeBalance } = useBalance({
    address,
    chainId: XLAYER_CHAIN_ID,
    query: {
      enabled: Boolean(isConnected && address && offer && isBuyNative),
    },
  });

  const { data: erc20BuyBalance, refetch: refetchBuyBalance } = useReadContract(
    {
      address: offer?.buyToken.address,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: address ? [address] : undefined,
      chainId: XLAYER_CHAIN_ID,
      query: {
        enabled: Boolean(isConnected && address && offer && !isBuyNative),
      },
    }
  );

  const { data: erc20Allowance, refetch: refetchAllowance } = useReadContract({
    address: offer?.buyToken.address,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: address ? [address, ESCROW_ADDRESS] : undefined,
    chainId: XLAYER_CHAIN_ID,
    query: {
      enabled: Boolean(isConnected && address && offer && !isBuyNative),
    },
  });

  const takerQuoteBalance = isBuyNative
    ? (nativeBalance?.value ?? null)
    : ((erc20BuyBalance as bigint | undefined) ?? null);

  const insufficientQuoteBalance =
    isConnected &&
    takerQuoteBalance !== null &&
    buyRequiredWei > 0n &&
    takerQuoteBalance < buyRequiredWei;

  const needsApproval =
    !isBuyNative &&
    buyRequiredWei > 0n &&
    ((erc20Allowance as bigint | undefined) ?? 0n) < buyRequiredWei;

  const wrongChain = isConnected && chainId !== XLAYER_CHAIN_ID;

  const isMaker = Boolean(
    offer && address && offer.maker.toLowerCase() === address.toLowerCase()
  );
  const canMakerCancel = Boolean(
    offer && isMaker && !offer.cancelled && remainingSellWei > 0n
  );
  const isWrongPrivateTaker = Boolean(
    offer &&
      offer.isPrivate &&
      isConnected &&
      address &&
      offer.taker.toLowerCase() !== address.toLowerCase()
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(key);
      setTimeout(() => setCopiedTarget(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const handlePassInputChange = (val: string) => {
    setPassInput(val);
    if (!val.trim()) {
      setQuantumPass(null);
      setPassParseError(null);
      return;
    }
    const decoded = decodeQuantumPass(val);
    if (!decoded) {
      setQuantumPass(null);
      setPassParseError("Invalid Quantum Pass format or ML-DSA-65 byte lengths");
    } else {
      setQuantumPass(decoded);
      setPassParseError(null);
    }
  };

  const handleMintCounterpartyPass = async () => {
    if (!offer || !storedMakerKey || !publicClient) return;
    setMintError(null);
    setMintedPassUrl(null);

    const trimmedTaker = mintTakerInput.trim();
    if (trimmedTaker && !isAddress(trimmedTaker)) {
      setMintError("Counterparty address must be a valid 0x address");
      return;
    }
    const signedTaker = (
      trimmedTaker ? trimmedTaker : NATIVE_TOKEN_ADDRESS
    ) as Address;

    const maxFillWei = parseTokenUnitsSafe(
      mintMaxFillInput,
      offer.sellToken.decimals
    );
    if (!maxFillWei || maxFillWei > remainingSellWei) {
      setMintError("Max fill amount must be > 0 and <= remaining balance");
      return;
    }

    const nonceNum = Math.max(1, storedMakerKey.nextNonce);
    const sigDeadline = Math.min(
      offer.expiry,
      Math.floor(Date.now() / 1000) + mintDeadlineHours * 3600
    );

    setMintingPass(true);
    try {
      const digest = await publicClient.readContract({
        address: ESCROW_ADDRESS,
        abi: BLOCKDESK_ESCROW_ABI,
        functionName: "getQuantumFillDigest",
        args: [
          BigInt(offer.id),
          signedTaker,
          maxFillWei,
          BigInt(nonceNum),
          BigInt(sigDeadline),
        ],
      });

      const pqSignature = signQuantumDigest(
        digest,
        storedMakerKey.secretKeyHex
      );
      const passObj: QuantumPassPayload = {
        offerId: offer.id,
        signedTaker,
        maxFillAmount: maxFillWei.toString(),
        nonce: nonceNum.toString(),
        sigDeadline,
        pqPublicKey: storedMakerKey.publicKeyHex,
        pqSignature,
      };
      const encoded = encodeQuantumPass(passObj);

      const updatedKey: StoredMakerQuantumKey = {
        ...storedMakerKey,
        nextNonce: nonceNum + 1,
      };
      saveMakerQuantumKey(ESCROW_ADDRESS, offer.id, updatedKey);
      setStoredMakerKey(updatedKey);

      const base =
        typeof window !== "undefined"
          ? `${window.location.origin}/deal/${offer.id}`
          : `/deal/${offer.id}`;
      const fullPassUrl = `${base}#pq=${encoded}`;
      setMintedPassUrl(fullPassUrl);
      setQuantumPass(passObj);
      setPassInput(`#pq=${encoded}`);
      await handleCopy("mintedPass", fullPassUrl);
    } catch (err) {
      setMintError(
        err instanceof Error ? err.message.split("\n")[0] : "Pass signing failed"
      );
    } finally {
      setMintingPass(false);
    }
  };

  const setFillPercent = (pct: number) => {
    if (!offer || remainingSellWei === 0n) return;
    const amt =
      pct === 100
        ? remainingSellWei
        : (remainingSellWei * BigInt(pct)) / 100n;
    const safeAmt = amt > 0n ? amt : 1n;
    setFillInput(formatUnits(safeAmt, offer.sellToken.decimals));
  };

  const handleFillAction = async () => {
    if (!offer) return;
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
      !isFillRangeValid ||
      isWrongPrivateTaker ||
      insufficientQuoteBalance ||
      buyRequiredWei <= 0n ||
      !isQuantumReady
    ) {
      return;
    }

    try {
      if (needsApproval) {
        setTxPhase("approving");
        const approveHash = await writeContractAsync({
          address: offer.buyToken.address,
          abi: ERC20_ABI,
          functionName: "approve",
          args: [ESCROW_ADDRESS, buyRequiredWei],
          chainId: XLAYER_CHAIN_ID,
        });
        if (publicClient) {
          await publicClient.waitForTransactionReceipt({ hash: approveHash });
        }
        await refetchAllowance();
        setTxPhase("idle");
        return;
      }

      setTxPhase("filling");
      const hash =
        offer.isQuantumGuarded && quantumPass
          ? await writeContractAsync({
              address: ESCROW_ADDRESS,
              abi: BLOCKDESK_ESCROW_ABI,
              functionName: "fillOfferQuantum",
              args: [
                BigInt(offer.id),
                fillSellAmountWei,
                quantumPass.signedTaker,
                BigInt(quantumPass.maxFillAmount),
                BigInt(quantumPass.nonce),
                BigInt(quantumPass.sigDeadline),
                quantumPass.pqPublicKey,
                quantumPass.pqSignature,
              ],
              value: isBuyNative ? buyRequiredWei : 0n,
              chainId: XLAYER_CHAIN_ID,
            })
          : await writeContractAsync({
              address: ESCROW_ADDRESS,
              abi: BLOCKDESK_ESCROW_ABI,
              functionName: "fillOffer",
              args: [BigInt(offer.id), fillSellAmountWei],
              value: isBuyNative ? buyRequiredWei : 0n,
              chainId: XLAYER_CHAIN_ID,
            });
      if (publicClient) {
        await publicClient.waitForTransactionReceipt({ hash });
      }
      setLastTxHash(hash);
      await Promise.all([refreshDeal(), refetchBuyBalance(), refetchAllowance()]);
    } catch (err) {
      setTxError(
        err instanceof Error ? err.message.split("\n")[0] : "Settlement failed"
      );
    } finally {
      setTxPhase("idle");
    }
  };

  const handleCancelDeal = async () => {
    if (!offer || !canMakerCancel) return;
    setTxError(null);
    if (wrongChain) {
      switchChain({ chainId: XLAYER_CHAIN_ID });
      return;
    }
    try {
      setTxPhase("cancelling");
      const hash = await writeContractAsync({
        address: ESCROW_ADDRESS,
        abi: BLOCKDESK_ESCROW_ABI,
        functionName: "cancelOffer",
        args: [BigInt(offer.id)],
        chainId: XLAYER_CHAIN_ID,
      });
      if (publicClient) {
        await publicClient.waitForTransactionReceipt({ hash });
      }
      setLastTxHash(hash);
      await refreshDeal();
    } catch (err) {
      setTxError(
        err instanceof Error ? err.message.split("\n")[0] : "Cancel failed"
      );
    } finally {
      setTxPhase("idle");
    }
  };

  if (!offer) {
    return (
      <div className="relative min-h-screen text-[#F4F3FA]">
        <div
          aria-hidden="true"
          className="hero-mesh pointer-events-none absolute inset-x-0 top-0 h-[420px]"
        />
        <DeskHeader initialTokenCa={initialTokenCa} />
        <main className="relative z-10 mx-auto w-full max-w-[1680px] px-4 py-14 sm:px-6 lg:px-10">
          <SpotlightCard className="mx-auto max-w-2xl p-10 text-center">
            <div className="font-mono text-xs font-semibold uppercase tracking-widest text-[#FDA4AF]">
              Deal Not Found
            </div>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-[-0.035em] text-[#F4F3FA]">
              This deal ID does not exist on Offbook.
            </h1>
            <p className="mt-2 text-sm text-[#B5B0CC]">
              Verify the deal link or browse live X Layer Mainnet (196) offers
              in the OTC terminal.
            </p>
            <Link
              href="/terminal"
              className="btn-primary mt-6 px-5 py-2.5 text-xs"
            >
              ← Back to Terminal
            </Link>
          </SpotlightCard>
        </main>
      </div>
    );
  }

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/deal/${offer.id}`
      : `/deal/${offer.id}`;

  const tweetText = `Offbook OTC Deal #${offer.id} (X Layer 196${offer.isQuantumGuarded ? " · ML-DSA-65 PQ Guard" : ""}): ${formatTokenAmount(
    offer.remainingSellAmount === "0"
      ? offer.initialSellAmount
      : offer.remainingSellAmount,
    offer.sellToken.decimals
  )} ${offer.sellToken.symbol} → ${formatTokenAmount(
    offer.initialBuyAmount,
    offer.buyToken.decimals
  )} ${offer.buyToken.symbol}${
    offer.spreadPct !== null
      ? ` (${offer.spreadPct > 0 ? "+" : ""}${offer.spreadPct.toFixed(1)}% vs DEX)`
      : ""
  }. Atomic escrow.`;

  const shareOnXUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(
    tweetText
  )}&url=${encodeURIComponent(shareUrl)}`;

  const fillCtaLabel = (() => {
    if (offer.status === "FILLED") return "Deal Fully Settled";
    if (offer.status === "CANCELLED") return "Deal Cancelled";
    if (offer.status === "EXPIRED") return "Deal Expired";
    if (!isConnected) return "Connect Wallet to Fill";
    if (wrongChain)
      return isSwitching ? "Switching Network..." : "Switch to X Layer (196)";
    if (isWrongPrivateTaker)
      return `Private Deal Reserved for ${truncateAddress(offer.taker)}`;
    if (!isFillRangeValid) return "Enter Valid Fill Amount";
    if (offer.isQuantumGuarded && quantumPassIssue) return quantumPassIssue;
    if (offer.isQuantumGuarded && verifyingPrecompile)
      return "Verifying ML-DSA-65 on 196...";
    if (insufficientQuoteBalance)
      return `Insufficient ${offer.buyToken.symbol} Balance`;
    if (txPhase === "approving")
      return `Approving ${offer.buyToken.symbol}...`;
    if (txPhase === "filling")
      return offer.isQuantumGuarded
        ? "Settling Quantum Fill..."
        : "Settling Atomic Fill...";
    if (needsApproval) return `Approve ${offer.buyToken.symbol}`;
    return `${offer.isQuantumGuarded ? "Fill Quantum Deal" : "Fill Deal"} · Pay ${formatTokenAmount(buyRequiredWei, offer.buyToken.decimals)} ${offer.buyToken.symbol}`;
  })();

  const isFillDisabled =
    offer.status !== "OPEN" ||
    txPhase !== "idle" ||
    isSwitching ||
    (isConnected &&
      !wrongChain &&
      (isWrongPrivateTaker ||
        !isFillRangeValid ||
        !isQuantumReady ||
        insufficientQuoteBalance ||
        buyRequiredWei <= 0n));

  return (
    <div className="relative min-h-screen text-[#F4F3FA]">
      <div
        aria-hidden="true"
        className="hero-mesh pointer-events-none absolute inset-x-0 top-0 h-[440px]"
      />
      <DeskHeader initialTokenCa={initialTokenCa} />

      <main
        ref={containerRef}
        className="relative z-10 mx-auto w-full max-w-[1680px] px-4 py-7 sm:px-6 lg:px-10"
      >
        {/* Top Action Bar */}
        <div
          data-ticket-reveal
          className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5"
        >
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/terminal" className="btn-secondary px-4 py-2 text-xs">
              ← Back to Terminal
            </Link>
            <h1 className="font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.04em] tabular-nums text-[#F4F3FA] sm:text-4xl lg:text-[2.65rem]">
              Deal #{offer.id}
            </h1>
            <StatusBadge status={offer.status} />
            {offer.isQuantumGuarded ? <QuantumBadge /> : null}
            <span className="rounded-full border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B5B0CC]">
              {offer.allowPartialFill ? "PARTIAL OK" : "ALL-OR-NONE"}
            </span>
            {offer.isPrivate ? (
              <span className="rounded-full border border-[#F472B6]/40 bg-[#EC4899]/18 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#FBCFE8]">
                PRIVATE
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleCopy("dealLink", shareUrl)}
              className="btn-secondary cursor-pointer px-4 py-2 text-xs"
            >
              {copiedTarget === "dealLink" ? "Copied Link" : "Copy Deal Link"}
            </button>
            <a
              href={shareOnXUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary px-4 py-2 text-xs"
            >
              Share on X ↗
            </a>
          </div>
        </div>

        {/* Post-Quantum Settlement Guard Panel (for ML-DSA-65 Guarded Deals) */}
        {offer.isQuantumGuarded ? (
          <section
            data-ticket-reveal
            className="mt-5 rounded-3xl border border-[#A78BFA]/35 bg-gradient-to-br from-[#1E183A] via-[#261D48] to-[#2C1E52] p-5 text-white shadow-[0_24px_60px_-18px_rgba(124,58,237,0.42)] sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.1] pb-4">
              <div>
                <div className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-widest text-[#C4B5FD]">
                  <QuantumMark size={13} />
                  POST-QUANTUM SETTLEMENT GUARD · HYBRID (ECDSA + FIPS 204
                  ML-DSA-65)
                </div>
                <div className="mt-1.5 font-mono text-xs text-white/75">
                  pqPubKeyHash:{" "}
                  <span className="font-bold text-white">
                    {truncateAddress(offer.pqPubKeyHash, 12, 10)}
                  </span>
                </div>
              </div>

              <a
                href={explorerAddressUrl(ML_DSA_65_PRECOMPILE)}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full border border-white/20 bg-white/10 px-3 py-1 font-mono text-[11px] font-semibold text-[#E9D5FF] hover:bg-white/15"
              >
                X Layer Precompile {truncateAddress(ML_DSA_65_PRECOMPILE, 6, 4)}{" "}
                ↗
              </a>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-2.5 lg:col-span-7">
                <label className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-white/70">
                  Counterparty Quantum Pass (Auto-Loaded from #pq= URL Fragment
                  or Paste Below)
                </label>
                <input
                  type="text"
                  value={passInput}
                  onChange={(e) => handlePassInputChange(e.target.value)}
                  placeholder="Paste full Quantum Pass URL (#pq=...) or base64url pass token..."
                  className="w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 font-mono text-xs text-white placeholder-white/35 focus:border-[#A855F7] focus:outline-none"
                />
                {passParseError ? (
                  <div className="font-mono text-xs text-[#FDA4AF]">
                    {passParseError}
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col justify-center rounded-2xl border border-white/10 bg-black/40 p-4 font-mono text-xs lg:col-span-5">
                {!quantumPass ? (
                  <div className="text-white/65">
                    Awaiting ML-DSA-65 Quantum Pass from deal maker. Pass
                    payloads live in URL fragments (
                    <span className="text-white">#pq=...</span>) and never hit
                    server logs.
                  </div>
                ) : verifyingPrecompile ? (
                  <div className="text-[#C4B5FD]">
                    Calling verifyMlDsa65() on X Layer 196...
                  </div>
                ) : quantumPassIssue ? (
                  <div className="space-y-1 text-[#FDA4AF]">
                    <div className="font-bold">PASS REJECTED</div>
                    <div>{quantumPassIssue}</div>
                  </div>
                ) : onChainPrecompileValid ? (
                  <div className="space-y-1.5 text-[#6EE7B7]">
                    <div className="font-bold tracking-wide">
                      VERIFIED BY X LAYER 0x786c...0100 (0x01)
                    </div>
                    <div className="text-[11px] text-white/75">
                      Nonce #{quantumPass.nonce} · Max Fill{" "}
                      {formatTokenAmount(
                        quantumPass.maxFillAmount,
                        offer.sellToken.decimals
                      )}{" "}
                      {offer.sellToken.symbol} ·{" "}
                      {quantumPass.signedTaker.toLowerCase() ===
                      NATIVE_TOKEN_ADDRESS
                        ? "Bearer Pass"
                        : `Bound to ${truncateAddress(quantumPass.signedTaker)}`}
                    </div>
                  </div>
                ) : (
                  <div className="text-white/65">
                    Verifying digest with X Layer 196...
                  </div>
                )}
              </div>
            </div>

            {/* Maker Drawer: Mint Fresh Counterparty Quantum Pass from Stored Local Key */}
            {isMaker && storedMakerKey && offer.status === "OPEN" ? (
              <div className="mt-5 border-t border-white/[0.1] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-display text-sm font-bold text-white">
                    Mint Counterparty Quantum Pass (Stored Maker ML-DSA-65 Key)
                  </div>
                  <span className="font-mono text-[11px] text-[#C4B5FD]">
                    Next Nonce: #{storedMakerKey.nextNonce}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    value={mintTakerInput}
                    onChange={(e) => setMintTakerInput(e.target.value)}
                    placeholder="Optional buyer 0x (blank = bearer)"
                    className="rounded-xl border border-white/15 bg-black/45 px-3 py-2 font-mono text-xs text-white placeholder-white/35 focus:border-[#A855F7] focus:outline-none sm:col-span-2"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={mintMaxFillInput}
                    onChange={(e) => setMintMaxFillInput(e.target.value)}
                    placeholder={`Max ${offer.sellToken.symbol}`}
                    className="rounded-xl border border-white/15 bg-black/45 px-3 py-2 font-mono text-xs text-white placeholder-white/35 focus:border-[#A855F7] focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <select
                      value={mintDeadlineHours}
                      onChange={(e) =>
                        setMintDeadlineHours(Number(e.target.value))
                      }
                      aria-label="Pass deadline"
                      className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-2 font-mono text-xs text-white focus:outline-none"
                    >
                      <option value={1}>1h</option>
                      <option value={6}>6h</option>
                      <option value={24}>24h</option>
                      <option value={168}>7d</option>
                    </select>
                    <button
                      type="button"
                      disabled={mintingPass}
                      onClick={handleMintCounterpartyPass}
                      className="btn-swap-primary flex-1 cursor-pointer px-3 py-2 text-xs"
                    >
                      {mintingPass ? "Signing..." : "Mint Pass"}
                    </button>
                  </div>
                </div>

                {mintError ? (
                  <div className="mt-2 font-mono text-xs text-[#FDA4AF]">
                    {mintError}
                  </div>
                ) : null}

                {mintedPassUrl ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#34D399]/35 bg-[#10B981]/12 px-3.5 py-2 font-mono text-xs text-[#6EE7B7]">
                    <span>
                      Fresh ML-DSA-65 Pass minted and loaded (ready to share).
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy("mintedPass", mintedPassUrl)}
                      className="cursor-pointer rounded-full border border-[#34D399]/50 bg-[#10B981]/25 px-3 py-1 text-[11px] font-bold text-[#D1FAE5] hover:bg-[#10B981]/35"
                    >
                      {copiedTarget === "mintedPass"
                        ? "Copied Pass Link"
                        : "Copy Quantum Pass Link"}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Anti-Spoof Token Verification Strip */}
        <section
          data-ticket-reveal
          className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2"
        >
          <SpotlightCard className="p-4 sm:p-5">
            <div className="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8C86A8]">
              <span>Sell Token Verification</span>
              <span>{offer.sellToken.decimals} decimals</span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <TokenAvatar
                  symbol={offer.sellToken.symbol}
                  address={offer.sellToken.address}
                  logoURI={offer.sellToken.logoURI}
                  size="md"
                />
                <span className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#F4F3FA]">
                  {offer.sellToken.symbol}
                </span>
              </div>
              <span className="truncate text-xs font-medium text-[#8C86A8]">
                {offer.sellToken.name}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
              {offer.sellToken.isNative ? (
                <span className="font-semibold text-[#C4B5FD]">
                  Native OKB · X Layer Gas Asset
                </span>
              ) : (
                <>
                  <span className="tabular-nums text-[#B5B0CC]">
                    {truncateAddress(offer.sellToken.address, 10, 8)}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy("sellCa", offer.sellToken.address)
                      }
                      className="cursor-pointer text-[#8C86A8] hover:text-white"
                    >
                      {copiedTarget === "sellCa" ? "Copied" : "Copy CA"}
                    </button>
                    <a
                      href={explorerAddressUrl(offer.sellToken.address)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#C4B5FD] hover:underline"
                    >
                      Verify on OKLink ↗
                    </a>
                  </div>
                </>
              )}
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-4 sm:p-5">
            <div className="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8C86A8]">
              <span>Quote Token Verification</span>
              <span>{offer.buyToken.decimals} decimals</span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <TokenAvatar
                  symbol={offer.buyToken.symbol}
                  address={offer.buyToken.address}
                  logoURI={offer.buyToken.logoURI}
                  size="md"
                />
                <span className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#F4F3FA]">
                  {offer.buyToken.symbol}
                </span>
              </div>
              <span className="truncate text-xs font-medium text-[#8C86A8]">
                {offer.buyToken.name}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
              {offer.buyToken.isNative ? (
                <span className="font-semibold text-[#C4B5FD]">
                  Native OKB · X Layer Gas Asset
                </span>
              ) : (
                <>
                  <span className="tabular-nums text-[#B5B0CC]">
                    {truncateAddress(offer.buyToken.address, 10, 8)}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy("buyCa", offer.buyToken.address)
                      }
                      className="cursor-pointer text-[#8C86A8] hover:text-white"
                    >
                      {copiedTarget === "buyCa" ? "Copied" : "Copy CA"}
                    </button>
                    <a
                      href={explorerAddressUrl(offer.buyToken.address)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#C4B5FD] hover:underline"
                    >
                      Verify on OKLink ↗
                    </a>
                  </div>
                </>
              )}
            </div>
          </SpotlightCard>
        </section>

        {lastTxHash ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#34D399]/35 bg-[#10B981]/15 px-4 py-3 font-mono text-xs font-semibold text-[#6EE7B7]">
            <span>Transaction confirmed on X Layer (196).</span>
            <a
              href={explorerTxUrl(lastTxHash)}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              View Tx {truncateAddress(lastTxHash, 8, 6)} ↗
            </a>
          </div>
        ) : null}

        {/* Ticket Overview + Live Chart + Fill Calculator */}
        <div
          data-ticket-reveal
          className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12"
        >
          <div className="space-y-5 lg:col-span-7">
            <SpotlightCard className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#8C86A8]">
                  Escrowed Balance
                </span>
                <div className="flex items-center gap-2">
                  <SpreadBadge spreadPct={offer.spreadPct} />
                  <LiquidityWarningBadge
                    sizeVsLiquidityPct={offer.sizeVsLiquidityPct}
                  />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 items-center gap-4 border-y border-white/[0.08] py-5 sm:grid-cols-[1fr_auto_1fr]">
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8C86A8]">
                    REMAINING TO BUY
                  </div>
                  <div className="mt-1.5 flex items-center gap-2.5">
                    <TokenAvatar
                      symbol={offer.sellToken.symbol}
                      address={offer.sellToken.address}
                      logoURI={offer.sellToken.logoURI}
                      size="lg"
                    />
                    <div className="font-display text-3xl font-extrabold tracking-[-0.04em] tabular-nums text-[#F4F3FA] sm:text-4xl">
                      {formatTokenAmount(
                        offer.remainingSellAmount,
                        offer.sellToken.decimals
                      )}{" "}
                      <span className="text-xl text-[#B5B0CC]">
                        {offer.sellToken.symbol}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-[#8C86A8]">
                    Initial:{" "}
                    {formatTokenAmount(
                      offer.initialSellAmount,
                      offer.sellToken.decimals
                    )}{" "}
                    {offer.sellToken.symbol}
                  </div>
                </div>

                <div className="hidden font-display text-3xl text-[#A78BFA] sm:block">
                  →
                </div>

                <div className="sm:text-right">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8C86A8]">
                    FULL DEAL ASK
                  </div>
                  <div className="mt-1.5 flex items-center gap-2.5 sm:justify-end">
                    <div className="font-display text-3xl font-extrabold tracking-[-0.04em] tabular-nums text-[#F4F3FA] sm:text-4xl">
                      {formatTokenAmount(
                        offer.initialBuyAmount,
                        offer.buyToken.decimals
                      )}{" "}
                      <span className="text-xl text-[#B5B0CC]">
                        {offer.buyToken.symbol}
                      </span>
                    </div>
                    <TokenAvatar
                      symbol={offer.buyToken.symbol}
                      address={offer.buyToken.address}
                      logoURI={offer.buyToken.logoURI}
                      size="lg"
                    />
                  </div>
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-[#8C86A8]">
                    Remaining Value: {formatUsd(offer.dealValueUsd)}
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C86A8]">
                    Maker
                  </div>
                  <a
                    href={explorerAddressUrl(offer.maker)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block font-mono text-xs font-semibold tabular-nums text-[#F4F3FA] hover:text-[#C4B5FD]"
                  >
                    {truncateAddress(offer.maker)} ↗
                  </a>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C86A8]">
                    Counterparty
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#F4F3FA]">
                    {offer.isPrivate ? truncateAddress(offer.taker) : "Public"}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C86A8]">
                    Expiry
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#F4F3FA]">
                    {formatCountdown(offer.expiry, nowSec)}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C86A8]">
                    Filled
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#F4F3FA]">
                    {offer.fillProgressPct.toFixed(1)}%
                  </div>
                </div>
              </div>
            </SpotlightCard>

            {/* Live Chart for this Deal's Sell Asset + Fixed OTC Overlay */}
            <LiveTokenChart
              tokenAddress={offer.sellToken.address}
              showQuickTabs={false}
              subtitle={`Deal #${offer.id} Fixed OTC Benchmark vs. Live X Layer Market`}
              otcOverlay={
                offer.otcUnitPriceUsd !== null
                  ? {
                      priceUsd: offer.otcUnitPriceUsd,
                      spreadPct: offer.spreadPct,
                      label: `DEAL #${offer.id} OTC`,
                    }
                  : null
              }
            />

            {/* Maker Controls (Always Direct Cancel, Zero PQ Key Dependency) */}
            {canMakerCancel ? (
              <div className="rounded-2xl border border-[#FB7185]/40 bg-[#2C192E]/82 p-5 shadow-sm backdrop-blur-xl">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="font-display text-base font-bold tracking-[-0.02em] text-[#F4F3FA]">
                      Maker Controls
                    </div>
                    <p className="mt-1 text-xs text-[#B5B0CC]">
                      Reclaim 100% of remaining{" "}
                      <span className="font-mono font-semibold text-[#F4F3FA]">
                        {formatTokenAmount(
                          offer.remainingSellAmount,
                          offer.sellToken.decimals
                        )}{" "}
                        {offer.sellToken.symbol}
                      </span>{" "}
                      with 0% cancel fee (always directly callable without a PQ
                      key, before or after expiry).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={txPhase !== "idle"}
                    onClick={handleCancelDeal}
                    className="btn-danger cursor-pointer px-4 py-2.5 text-xs"
                  >
                    {txPhase === "cancelling"
                      ? "Cancelling..."
                      : "Cancel Deal & Refund 100%"}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Right: Settlement Calculator & CTA */}
          <div className="lg:col-span-5">
            <SpotlightCard className="sticky top-24 p-5 sm:p-6">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
                <h2 className="font-display text-lg font-extrabold tracking-[-0.025em] text-[#F4F3FA]">
                  Settlement Ticket
                </h2>
                <span className="font-mono text-xs tabular-nums text-[#8C86A8]">
                  {isConnected && takerQuoteBalance !== null
                    ? `Bal: ${formatTokenAmount(takerQuoteBalance, offer.buyToken.decimals)} ${offer.buyToken.symbol}`
                    : "0.50% Fee Included"}
                </span>
              </div>

              {offer.status === "OPEN" && offer.allowPartialFill ? (
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#B5B0CC]">
                    <span>Fill Amount ({offer.sellToken.symbol})</span>
                    <div className="flex gap-1.5">
                      {[25, 50, 75, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setFillPercent(pct)}
                          className="cursor-pointer rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B5B0CC] hover:border-[#A78BFA]/45 hover:text-white"
                        >
                          {pct === 100 ? "MAX" : `${pct}%`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-2 rounded-2xl border border-white/[0.14] bg-[#1A1533]/80 px-3.5 py-3">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={fillInput}
                      onChange={(e) => setFillInput(e.target.value)}
                      aria-label="Fill Amount"
                      className="w-full bg-transparent font-display text-2xl font-extrabold tracking-[-0.03em] tabular-nums text-[#F4F3FA] focus:outline-none"
                    />
                  </div>
                </div>
              ) : null}

              <dl className="mt-5 space-y-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#B5B0CC]">You Pay</dt>
                  <dd className="font-display text-lg font-extrabold tracking-[-0.02em] tabular-nums text-[#F4F3FA]">
                    {buyRequiredWei > 0n
                      ? `${formatTokenAmount(buyRequiredWei, offer.buyToken.decimals)} ${offer.buyToken.symbol}`
                      : "—"}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#B5B0CC]">You Receive</dt>
                  <dd className="font-display text-lg font-extrabold tracking-[-0.02em] tabular-nums text-[#C4B5FD]">
                    {fillSellAmountWei > 0n
                      ? `${formatTokenAmount(fillSellAmountWei, offer.sellToken.decimals)} ${offer.sellToken.symbol}`
                      : "—"}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
                  <dt className="text-[#8C86A8]">OTC Unit Price</dt>
                  <dd className="font-mono text-xs font-semibold tabular-nums text-[#F4F3FA]">
                    {formatQuoteRatio(offer.otcUnitPriceInQuote)}{" "}
                    {offer.buyToken.symbol}/{offer.sellToken.symbol}
                    {offer.otcUnitPriceUsd !== null
                      ? ` (${formatUnitPrice(offer.otcUnitPriceUsd)})`
                      : ""}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#8C86A8]">Live DEX Spot</dt>
                  <dd className="font-mono text-xs font-semibold tabular-nums text-[#F4F3FA]">
                    {formatUnitPrice(offer.dexSpotUsd)}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#8C86A8]">DEX Liquidity</dt>
                  <dd className="font-mono text-xs font-semibold tabular-nums text-[#F4F3FA]">
                    {offer.dexLiquidityUsd !== null
                      ? formatUsd(offer.dexLiquidityUsd, true)
                      : "—"}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
                  <dt className="text-[#8C86A8]">
                    Protocol Fee (0.50% included)
                  </dt>
                  <dd className="font-mono text-xs tabular-nums text-[#8C86A8]">
                    {buyRequiredWei > 0n
                      ? `${formatTokenAmount(feeAmountWei, offer.buyToken.decimals)} ${offer.buyToken.symbol}`
                      : "—"}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#8C86A8]">Maker Net Proceeds</dt>
                  <dd className="font-mono text-xs tabular-nums text-[#8C86A8]">
                    {buyRequiredWei > 0n
                      ? `${formatTokenAmount(makerProceedsWei, offer.buyToken.decimals)} ${offer.buyToken.symbol}`
                      : "—"}
                  </dd>
                </div>
              </dl>

              {isWrongPrivateTaker ? (
                <div className="mt-4 rounded-xl border border-[#F472B6]/40 bg-[#EC4899]/18 p-3 font-mono text-xs text-[#FBCFE8]">
                  Private deal reserved for {offer.taker}. Connected wallet{" "}
                  {truncateAddress(address || "")} cannot fill.
                </div>
              ) : null}

              {txError ? (
                <div className="mt-4 rounded-xl border border-[#FB7185]/40 bg-[#F43F5E]/15 p-3 font-mono text-xs text-[#FDA4AF]">
                  {txError}
                </div>
              ) : null}

              <button
                type="button"
                disabled={isFillDisabled}
                onClick={handleFillAction}
                className="btn-swap-primary mt-5 w-full cursor-pointer px-5 py-3.5 text-sm"
              >
                {fillCtaLabel}
              </button>
            </SpotlightCard>
          </div>
        </div>

        {/* On-Chain Fill History */}
        <section
          data-ticket-reveal
          className="mt-6 overflow-hidden rounded-2xl border border-white/[0.15] bg-[#2A2348]/80 shadow-[0_20px_50px_-24px_rgba(10,7,26,0.65)] backdrop-blur-2xl"
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
            <h2 className="font-display text-sm font-bold tracking-[-0.02em] text-[#F4F3FA]">
              On-Chain Fill History
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#8C86A8]">
              {detail.settlements.length} settlement
              {detail.settlements.length === 1 ? "" : "s"}
            </span>
          </div>

          {detail.settlements.length === 0 ? (
            <div className="px-5 py-6 font-mono text-xs text-[#8C86A8]">
              No fills recorded for Deal #{offer.id} yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-white/[0.03] text-[10px] uppercase tracking-widest text-[#8C86A8]">
                    <th className="px-5 py-2.5">Taker</th>
                    <th className="px-5 py-2.5 text-right">Sell Filled</th>
                    <th className="px-5 py-2.5 text-right">Quote Paid</th>
                    <th className="px-5 py-2.5 text-right">Fee</th>
                    <th className="px-5 py-2.5 text-right">Verification</th>
                    <th className="px-5 py-2.5 text-right">Settlement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {detail.settlements.map((s, idx) => (
                    <tr
                      key={`${s.txHash ?? s.source ?? "state"}-${s.offerId}-${idx}`}
                      className="hover:bg-[#7C3AED]/10"
                    >
                      <td className="px-5 py-3 text-[#B5B0CC]">
                        {s.taker ? (
                          <a
                            href={explorerAddressUrl(s.taker)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-[#C4B5FD]"
                          >
                            {truncateAddress(s.taker)} ↗
                          </a>
                        ) : (
                          <span className="text-[#9790B8]">Public Taker</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right text-[#F4F3FA]">
                        {formatTokenAmount(s.fillSellAmount, s.sellDecimals)}{" "}
                        {s.sellSymbol}
                      </td>
                      <td className="px-5 py-3 text-right text-[#F4F3FA]">
                        {formatTokenAmount(s.buyPaid, s.buyDecimals)}{" "}
                        {s.buySymbol}
                      </td>
                      <td className="px-5 py-3 text-right text-[#8C86A8]">
                        {formatTokenAmount(s.feeAmount, s.buyDecimals)}{" "}
                        {s.buySymbol}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {s.isQuantumVerified ? (
                          <QuantumBadge compact />
                        ) : (
                          <span className="text-[#8C86A8]">ECDSA</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {s.txHash ? (
                          <a
                            href={explorerTxUrl(s.txHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-[#C4B5FD] hover:underline"
                          >
                            {truncateAddress(s.txHash, 6, 4)} ↗
                          </a>
                        ) : (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                s.isFullFill === false
                                  ? "border-[#A78BFA]/40 bg-[#7C3AED]/20 text-[#DDD6FE]"
                                  : "border-[#34D399]/35 bg-[#10B981]/15 text-[#6EE7B7]"
                              }`}
                            >
                              {s.isFullFill === false
                                ? "Partial Fill"
                                : "On-Chain Settled"}
                            </span>
                            <a
                              href={explorerAddressUrl(ESCROW_ADDRESS)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-[#C4B5FD] hover:underline"
                            >
                              Escrow ↗
                            </a>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <WalletModal open={walletOpen} onClose={() => setWalletOpen(false)} />
    </div>
  );
}
