"use client";

import { useEffect, useState } from "react";
import { fromHex, keccak256, stringToHex, toHex } from "viem";
import type { QuantumStatusResponse } from "@/app/api/quantum/status/route";
import { BLOCKDESK_ESCROW_ABI } from "@/lib/abi";
import { xLayerPublicClient } from "@/lib/client";
import {
  ESCROW_ADDRESS,
  explorerAddressUrl,
  ML_DSA_65_PRECOMPILE,
  SLH_DSA_PRECOMPILE,
} from "@/lib/constants";
import { truncateAddress } from "@/lib/format";
import { generateQuantumKeypair, signQuantumDigest } from "@/lib/quantum";
import { QuantumMark } from "./BrandMarks";
import { SpotlightCard } from "./SpotlightCard";

interface LabRunState {
  publicKeyHex: `0x${string}`;
  signatureHex: `0x${string}`;
  digestHex: `0x${string}`;
  pqPubKeyHash: `0x${string}`;
  tampered: boolean;
  verifiedOnChain: boolean;
  cryptoMs: number;
  rpcMs: number;
  checkedAt: string;
}

export function QuantumVerifierLab({
  embedded = false,
}: {
  embedded?: boolean;
} = {}) {
  const [status, setStatus] = useState<QuantumStatusResponse | null>(null);
  const [busy, setBusy] = useState<"idle" | "verifying" | "tampering">("idle");
  const [run, setRun] = useState<LabRunState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/quantum/status", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as QuantumStatusResponse;
        if (!cancelled) setStatus(json);
      } catch {
        // Non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGenerateAndVerify = async () => {
    setError(null);
    setBusy("verifying");
    try {
      const t0 = performance.now();
      const kp = generateQuantumKeypair();
      const digestHex = keccak256(
        stringToHex(`offbook-xlayer-196-mldsa65-${Date.now()}-${Math.random()}`)
      );
      const signatureHex = signQuantumDigest(digestHex, kp.secretKeyHex);
      const cryptoMs = Math.max(1, Math.round(performance.now() - t0));

      const tRpc = performance.now();
      const ok = await xLayerPublicClient.readContract({
        address: ESCROW_ADDRESS,
        abi: BLOCKDESK_ESCROW_ABI,
        functionName: "verifyMlDsa65",
        args: [kp.publicKeyHex, signatureHex, digestHex],
      });
      const rpcMs = Math.max(1, Math.round(performance.now() - tRpc));

      setRun({
        publicKeyHex: kp.publicKeyHex,
        signatureHex,
        digestHex,
        pqPubKeyHash: kp.pqPubKeyHash,
        tampered: false,
        verifiedOnChain: Boolean(ok),
        cryptoMs,
        rpcMs,
        checkedAt: new Date().toLocaleTimeString("en-US", { hour12: false }),
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.split("\n")[0]
          : "Precompile RPC call failed"
      );
    } finally {
      setBusy("idle");
    }
  };

  const handleTamperAndReverify = async () => {
    if (!run) return;
    setError(null);
    setBusy("tampering");
    try {
      const bytes = new Uint8Array(fromHex(run.signatureHex, "bytes"));
      bytes[42] = bytes[42] ^ 0xff;
      const tamperedSigHex = toHex(bytes);

      const tRpc = performance.now();
      const ok = await xLayerPublicClient.readContract({
        address: ESCROW_ADDRESS,
        abi: BLOCKDESK_ESCROW_ABI,
        functionName: "verifyMlDsa65",
        args: [run.publicKeyHex, tamperedSigHex, run.digestHex],
      });
      const rpcMs = Math.max(1, Math.round(performance.now() - tRpc));

      setRun({
        ...run,
        signatureHex: tamperedSigHex,
        tampered: true,
        verifiedOnChain: Boolean(ok),
        rpcMs,
        checkedAt: new Date().toLocaleTimeString("en-US", { hour12: false }),
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.split("\n")[0]
          : "Precompile RPC call failed"
      );
    } finally {
      setBusy("idle");
    }
  };

  const mlAddr = status?.mlDsa65.address ?? ML_DSA_65_PRECOMPILE;
  const slhAddr = status?.slhDsa.address ?? SLH_DSA_PRECOMPILE;

  return (
    <section
      id="quantum-lab"
      className={
        embedded
          ? "space-y-5 p-4 sm:p-5"
          : "mt-14 space-y-6 border-t border-white/[0.1] pt-12"
      }
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#A78BFA]/35 bg-[#7C3AED]/18 px-3 py-1 font-mono text-[11px] font-bold tracking-wider text-[#DDD6FE]">
            <QuantumMark size={13} />
            HYBRID POST-QUANTUM (ECDSA + FIPS 204 ML-DSA-65)
          </div>
          {!embedded ? (
            <h2 className="font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.04em] text-[#F6F5FC] sm:text-4xl lg:text-[2.65rem]">
              Verified on X Layer&apos;s Post-Quantum Precompile.
            </h2>
          ) : null}
          <p className="max-w-3xl text-xs font-medium leading-relaxed text-[#C4BFE0] sm:text-sm">
            Generate a real 1,952-byte ML-DSA-65 public key and 3,309-byte
            lattice signature in your browser and verify it live against X Layer
            Mainnet (196) precompile{" "}
            <span className="font-mono text-[#DDD6FE]">0x786c...0100</span>—no
            wallet required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <a
            href={explorerAddressUrl(mlAddr)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-[#A78BFA]/35 bg-[#7C3AED]/15 px-3.5 py-1.5 font-semibold text-[#F4F3FA] transition-colors hover:border-[#C4B5FD]"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                status?.mlDsa65.active === false
                  ? "bg-[#FB7185]"
                  : "bg-[#A78BFA] status-dot-live"
              }`}
            />
            <span>ML-DSA-65 ({truncateAddress(mlAddr, 6, 4)})</span>
            <span className="text-[#DDD6FE]">
              {status ? (status.mlDsa65.active ? "LIVE" : "OFFLINE") : "196"} ↗
            </span>
          </a>

          <a
            href={explorerAddressUrl(slhAddr)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.05] px-3.5 py-1.5 font-semibold text-[#B5B0CC] transition-colors hover:border-[#A78BFA]/45 hover:text-white"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                status?.slhDsa.active === false
                  ? "bg-[#FB7185]"
                  : "bg-[#34D399]"
              }`}
            />
            <span>SLH-DSA-128s ({truncateAddress(slhAddr, 6, 4)})</span>
            <span>
              {status ? (status.slhDsa.active ? "LIVE" : "OFFLINE") : "196"} ↗
            </span>
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left: Dark Glass Controls & Architecture Summary */}
        <SpotlightCard className="flex flex-col justify-between p-6 sm:p-7 lg:col-span-5">
          <div className="space-y-4">
            <div className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#C4B5FD]">
              LIVE MAINNET PRECOMPILE PROBE
            </div>
            <h3 className="font-display text-2xl font-extrabold tracking-[-0.03em] text-[#F4F3FA]">
              Real ML-DSA-65 keygen, sign &amp; on-chain staticcall in one click.
            </h3>
            <p className="text-sm leading-relaxed text-[#B5B0CC]">
              Generates a real{" "}
              <strong className="text-[#F4F3FA]">1,952-byte</strong> public key
              and <strong className="text-[#F4F3FA]">3,309-byte</strong> FIPS
              204 signature in your browser via{" "}
              <span className="font-mono text-xs text-[#DDD6FE]">
                @noble/post-quantum
              </span>
              , then executes{" "}
              <span className="font-mono text-xs text-[#DDD6FE]">
                verifyMlDsa65()
              </span>{" "}
              against live X Layer Mainnet (196).
            </p>

            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 font-mono text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#8C86A8]">
                  Calldata Payload
                </div>
                <div className="mt-1 font-bold text-[#F4F3FA]">5,293 bytes</div>
                <div className="text-[10px] text-[#8C86A8]">
                  1952 PK + 3309 Sig + 32 B
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#8C86A8]">
                  Escrow Contract
                </div>
                <a
                  href={explorerAddressUrl(ESCROW_ADDRESS)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 block font-bold text-[#C4B5FD] hover:underline"
                >
                  {truncateAddress(ESCROW_ADDRESS)} ↗
                </a>
                <div className="text-[10px] text-[#8C86A8]">
                  Maker cancel always 0%
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={busy !== "idle"}
              onClick={handleGenerateAndVerify}
              className="btn-primary flex-1 cursor-pointer px-5 py-3.5 text-sm"
            >
              {busy === "verifying"
                ? "Signing & Calling 196..."
                : "Generate & Verify ML-DSA-65 on 196"}
            </button>
            <button
              type="button"
              disabled={!run || busy !== "idle"}
              onClick={handleTamperAndReverify}
              className="btn-secondary cursor-pointer px-4 py-3.5 text-xs font-bold"
            >
              {busy === "tampering"
                ? "Re-Verifying..."
                : "Tamper 1 Byte & Re-Verify"}
            </button>
          </div>
        </SpotlightCard>

        {/* Right: Obsidian Precompile Telemetry Terminal */}
        <div className="flex flex-col justify-between rounded-3xl border border-white/[0.16] bg-gradient-to-b from-[#1E183A] via-[#1B1634] to-[#17122D] p-6 text-white shadow-[0_28px_72px_-20px_rgba(10,7,26,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] sm:p-7 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-4 font-mono text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  run
                    ? run.verifiedOnChain
                      ? "bg-[#34D399]"
                      : "bg-[#FB7185]"
                    : "bg-[#A78BFA]"
                }`}
              />
              <span className="font-bold text-white">
                staticcall → {mlAddr}
              </span>
            </div>
            <span className="text-white/50">
              {run
                ? `Keygen+Sign ${run.cryptoMs}ms · RPC ${run.rpcMs}ms · ${run.checkedAt}`
                : "X Layer Mainnet (196) · Ready"}
            </span>
          </div>

          {error ? (
            <div className="my-4 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/15 p-3.5 font-mono text-xs text-[#FDA4AF]">
              {error}
            </div>
          ) : null}

          {!run ? (
            <div className="my-8 space-y-3 font-mono text-xs text-white/60">
              <div>
                <span className="text-[#A78BFA]">$</span> awaiting live FIPS 204
                ML-DSA-65 verification run...
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 leading-relaxed text-white/55">
                Click{" "}
                <strong className="text-white">
                  &quot;Generate &amp; Verify ML-DSA-65 on 196&quot;
                </strong>{" "}
                to generate a fresh lattice keypair in your browser, sign a
                32-byte digest, and verify the full 5,293-byte payload directly
                on X Layer&apos;s live mainnet precompile. Then click{" "}
                <strong className="text-white">
                  &quot;Tamper 1 Byte &amp; Re-Verify&quot;
                </strong>{" "}
                to watch the precompile reject a 1-byte bit flip.
              </div>
            </div>
          ) : (
            <div className="my-4 space-y-3 font-mono text-xs">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 ${
                  run.verifiedOnChain
                    ? "border-[#34D399]/45 bg-[#10B981]/15 text-[#6EE7B7]"
                    : "border-[#FB7185]/45 bg-[#F43F5E]/15 text-[#FDA4AF]"
                }`}
              >
                <span className="font-bold tracking-wider">
                  {run.verifiedOnChain
                    ? "MAINNET RETURN: TRUE (0x0000...0001)"
                    : "MAINNET RETURN: FALSE (0x0000...0000)"}
                </span>
                <span className="rounded-full border border-current/30 px-2.5 py-0.5 text-[10px] font-bold">
                  {run.tampered
                    ? "1 BYTE TAMPERED · REJECTED"
                    : "VALID FIPS 204 SIG"}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-white/[0.12] bg-[#141028]/80 p-4 text-[11px] tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-white/45">
                    ML-DSA-65 Public Key (1,952 B)
                  </span>
                  <span className="text-white/90">
                    {run.publicKeyHex.slice(0, 22)}...
                    {run.publicKeyHex.slice(-12)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-white/45">
                    pqPubKeyHash (keccak256)
                  </span>
                  <span className="text-[#C7D2FE]">
                    {run.pqPubKeyHash.slice(0, 22)}...
                    {run.pqPubKeyHash.slice(-12)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-white/45">
                    ML-DSA-65 Signature (3,309 B)
                  </span>
                  <span
                    className={
                      run.tampered ? "text-[#FDA4AF]" : "text-white/90"
                    }
                  >
                    {run.signatureHex.slice(0, 22)}...
                    {run.signatureHex.slice(-12)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-white/45">Signed 32-Byte Digest</span>
                  <span className="text-white/90">
                    {run.digestHex.slice(0, 22)}...{run.digestHex.slice(-12)}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3.5 font-mono text-[10.5px] text-white/45">
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/offbook-logo-horizontal-dark.png"
                alt="Offbook"
                className="h-4 w-auto object-contain opacity-90"
              />
              <span>
                · ABI: verifyMlDsa65(bytes pk, bytes sig, bytes32 digest)
              </span>
            </div>
            <span>Precompile Layout: pk || sig || digest (5,293 B)</span>
          </div>
        </div>
      </div>
    </section>
  );
}
