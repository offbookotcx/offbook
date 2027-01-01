"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { getAddress, isAddress } from "viem";
import type { PersistenceBackend, TokenCaConfig } from "@/lib/token-config";
import { TokenCaPill } from "./TokenCaPill";

interface AdminClientProps {
  initialAuthenticated: boolean;
  initialConfig: TokenCaConfig | null;
  initialPersistenceBackend: PersistenceBackend | null;
  initialBlobConfigured: boolean;
}

interface AdminTokenCaResponse {
  config: TokenCaConfig;
  persistenceBackend: PersistenceBackend;
  blobConfigured: boolean;
  error?: string;
}

export function AdminClient({
  initialAuthenticated,
  initialConfig,
  initialPersistenceBackend,
  initialBlobConfigured,
}: AdminClientProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [passphrase, setPassphrase] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [config, setConfig] = useState<TokenCaConfig>(
    initialConfig ?? { ca: null, symbol: null, updatedAt: null }
  );
  const [persistenceBackend, setPersistenceBackend] =
    useState<PersistenceBackend | null>(initialPersistenceBackend);
  const [blobConfigured, setBlobConfigured] = useState(initialBlobConfigured);

  const [caInput, setCaInput] = useState(initialConfig?.ca ?? "");
  const [symbolInput, setSymbolInput] = useState(initialConfig?.symbol ?? "");
  const [saving, setSaving] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const trimmedCa = caInput.trim();
  const isInputCaValid = trimmedCa.length > 0 && isAddress(trimmedCa);
  const cleanPreviewSymbol =
    symbolInput.trim().replace(/^\$/, "").slice(0, 12).toUpperCase() || null;

  const previewConfig: TokenCaConfig = useMemo(() => {
    if (isInputCaValid) {
      return {
        ca: getAddress(trimmedCa),
        symbol: cleanPreviewSymbol,
        updatedAt: config.updatedAt,
      };
    }
    return config;
  }, [isInputCaValid, trimmedCa, cleanPreviewSymbol, config]);

  const loadAdminConfig = async () => {
    const res = await fetch("/api/admin/token-ca", { cache: "no-store" });
    if (res.status === 401) {
      setAuthenticated(false);
      return;
    }
    if (!res.ok) {
      throw new Error("Failed to load current token configuration");
    }
    const data = (await res.json()) as AdminTokenCaResponse;
    setConfig(data.config);
    setPersistenceBackend(data.persistenceBackend);
    setBlobConfigured(data.blobConfigured);
    setCaInput(data.config.ca ?? "");
    setSymbolInput(data.config.symbol ?? "");
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        setAuthError(data.error || "Invalid passphrase");
        return;
      }
      setPassphrase("");
      setAuthenticated(true);
      await loadAdminConfig();
    } catch {
      setAuthError("Unable to reach authentication endpoint");
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (!isInputCaValid) {
      setStatusMessage({
        kind: "error",
        text: "Enter a valid EVM contract address (0x followed by 40 hex characters).",
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/token-ca", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ca: trimmedCa,
          symbol: cleanPreviewSymbol,
        }),
      });
      const data = (await res.json()) as AdminTokenCaResponse;
      if (res.status === 401) {
        setAuthenticated(false);
        setAuthError("Session expired. Please unlock again.");
        return;
      }
      if (!res.ok) {
        setStatusMessage({
          kind: "error",
          text: data.error || "Failed to publish live CA",
        });
        return;
      }
      setConfig(data.config);
      setPersistenceBackend(data.persistenceBackend);
      setBlobConfigured(data.blobConfigured);
      setCaInput(data.config.ca ?? "");
      setSymbolInput(data.config.symbol ?? "");
      setStatusMessage({
        kind: "success",
        text: `Live CA published: ${data.config.ca}`,
      });
    } catch {
      setStatusMessage({
        kind: "error",
        text: "Network error while publishing token CA",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = async () => {
    setStatusMessage(null);
    setReverting(true);
    try {
      const res = await fetch("/api/admin/token-ca", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ca: null, symbol: null }),
      });
      const data = (await res.json()) as AdminTokenCaResponse;
      if (res.status === 401) {
        setAuthenticated(false);
        setAuthError("Session expired. Please unlock again.");
        return;
      }
      if (!res.ok) {
        setStatusMessage({
          kind: "error",
          text: data.error || "Failed to revert CA",
        });
        return;
      }
      setConfig(data.config);
      setPersistenceBackend(data.persistenceBackend);
      setBlobConfigured(data.blobConfigured);
      setCaInput("");
      setSymbolInput("");
      setStatusMessage({
        kind: "success",
        text: "Reverted topbar pill to CA: Coming Soon.",
      });
    } catch {
      setStatusMessage({
        kind: "error",
        text: "Network error while reverting token CA",
      });
    } finally {
      setReverting(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    setStatusMessage(null);
    try {
      await fetch("/api/admin/auth", { method: "DELETE" });
    } finally {
      setAuthenticated(false);
      setLoggingOut(false);
    }
  };

  return (
    <div className="relative min-h-screen text-[#F4F3FA]">
      <div
        aria-hidden="true"
        className="hero-mesh pointer-events-none absolute inset-x-0 top-0 h-[420px]"
      />

      <header className="sticky top-0 z-40 border-b border-white/[0.14] bg-[#1E1938]/82 backdrop-blur-2xl">
        <div className="mx-auto flex h-20 w-full max-w-[1120px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              aria-label="Offbook Home"
              className="flex items-center transition-opacity hover:opacity-85"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/offbook-logo-horizontal-dark.png"
                alt="Offbook"
                className="h-9 w-auto object-contain sm:h-10"
              />
            </Link>
            <span className="rounded-full border border-[#A78BFA]/35 bg-[#7C3AED]/20 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-[#DDD6FE]">
              Launch Desk
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link href="/terminal" className="btn-secondary px-4 py-2 text-xs">
              ← Back to Terminal
            </Link>
            {authenticated ? (
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="btn-danger cursor-pointer px-4 py-2 text-xs disabled:opacity-50"
              >
                {loggingOut ? "Logging Out..." : "Log Out"}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[1120px] flex-col items-center px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        {!authenticated ? (
          <div className="w-full max-w-md rounded-3xl border border-white/[0.15] bg-[#2A2348]/82 p-7 shadow-[0_28px_80px_-20px_rgba(10,7,26,0.72),0_0_48px_-18px_rgba(139,92,246,0.38)] backdrop-blur-2xl sm:p-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#A78BFA]/35 bg-[#7C3AED]/20 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-[#DDD6FE]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#A78BFA]" />
              Server-Gated Access
            </div>
            <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.04em] text-[#F4F3FA]">
              Offbook Launch Desk
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#B5B0CC]">
              Unlock to flip the live X Layer (196) token contract address pill
              across the entire site in real time.
            </p>

            <form onSubmit={handleUnlock} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="admin-passphrase"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C86A8]"
                >
                  Admin Passphrase
                </label>
                <input
                  id="admin-passphrase"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter admin passphrase"
                  className="mt-1.5 w-full rounded-2xl border border-white/[0.14] bg-white/[0.05] px-4 py-3 font-mono text-sm text-[#F4F3FA] placeholder-white/30 focus:border-[#A78BFA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/30"
                />
              </div>

              {authError ? (
                <div className="rounded-2xl border border-[#FB7185]/40 bg-[#F43F5E]/15 px-4 py-3 font-mono text-xs font-semibold text-[#FDA4AF]">
                  {authError}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={authLoading || passphrase.length === 0}
                className="btn-primary w-full cursor-pointer px-5 py-3.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                {authLoading ? "Verifying..." : "Unlock Launch Desk"}
              </button>
            </form>
          </div>
        ) : (
          <div className="w-full max-w-3xl space-y-6">
            {/* Status & Backend Banner */}
            <div className="rounded-3xl border border-white/[0.15] bg-[#2A2348]/82 p-6 shadow-[0_24px_70px_-20px_rgba(10,7,26,0.7)] backdrop-blur-2xl sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-mono text-xs font-bold tracking-wider ${
                      config.ca
                        ? "border-[#34D399]/40 bg-[#10B981]/15 text-[#6EE7B7]"
                        : "border-[#A78BFA]/35 bg-[#7C3AED]/20 text-[#DDD6FE]"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        config.ca
                          ? "bg-[#34D399] status-dot-live"
                          : "bg-[#A78BFA] status-dot-live"
                      }`}
                    />
                    {config.ca ? "STATUS: LIVE CA" : "STATUS: COMING SOON"}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] font-semibold ${
                      blobConfigured
                        ? "border-[#34D399]/35 bg-[#10B981]/12 text-[#6EE7B7]"
                        : "border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FCD34D]"
                    }`}
                  >
                    {blobConfigured
                      ? "Vercel Blob Connected"
                      : `Local File Fallback (${persistenceBackend ?? "local-file"})`}
                  </span>
                </div>

                {config.updatedAt ? (
                  <span className="font-mono text-[11px] text-[#8C86A8]">
                    Updated {new Date(config.updatedAt).toLocaleString()}
                  </span>
                ) : null}
              </div>

              {!blobConfigured ? (
                <div className="mt-4 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/12 px-4 py-3 text-xs leading-relaxed text-[#FDE68A]">
                  Running on local file fallback (
                  <span className="font-mono font-semibold">
                    .offbook-token-ca.json
                  </span>
                  ). Connect Vercel Blob (
                  <span className="font-mono font-semibold">
                    BLOB_READ_WRITE_TOKEN
                  </span>
                  ) in production so CA updates persist across serverless
                  instances.
                </div>
              ) : null}

              {/* Live Topbar Pill Preview */}
              <div className="mt-5 rounded-2xl border border-white/[0.13] bg-gradient-to-r from-[#1A1533] via-[#251E44] to-[#2F2354] p-5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#8C86A8]">
                  Live Topbar Pill Preview
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <TokenCaPill config={previewConfig} />
                  <span className="font-mono text-[11px] text-[#8C86A8]">
                    {isInputCaValid && trimmedCa !== (config.ca ?? "")
                      ? "Previewing unsaved CA"
                      : config.ca
                        ? "Currently live across /, /terminal, /docs, and /deal/[id]"
                        : "Currently showing Coming Soon"}
                  </span>
                </div>
              </div>
            </div>

            {/* Publish / Revert Form */}
            <div className="rounded-3xl border border-white/[0.16] bg-gradient-to-b from-[#1E183A] via-[#1B1634] to-[#17122D] p-6 text-white shadow-[0_30px_80px_-20px_rgba(10,7,26,0.72)] sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.09] pb-4">
                <div>
                  <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#C4B5FD]">
                    Token Launch Control
                  </div>
                  <h2 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.03em] text-white">
                    Publish Offbook Token Contract Address
                  </h2>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/offbook-mark.png"
                  alt="Offbook"
                  className="h-8 w-8 object-contain"
                />
              </div>

              <form onSubmit={handlePublish} className="mt-6 space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className="sm:col-span-8">
                    <label
                      htmlFor="token-ca-input"
                      className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-white/70"
                    >
                      Token Contract Address (0x...)
                    </label>
                    <input
                      id="token-ca-input"
                      type="text"
                      value={caInput}
                      onChange={(e) => setCaInput(e.target.value)}
                      placeholder="0x0000000000000000000000000000000000000000"
                      className="mt-1.5 w-full rounded-2xl border border-white/15 bg-white/[0.05] px-4 py-3 font-mono text-sm text-white placeholder-white/30 focus:border-[#A855F7] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/25"
                    />
                    {trimmedCa.length > 0 && !isInputCaValid ? (
                      <p className="mt-1.5 font-mono text-[11px] text-[#FDA4AF]">
                        Must be a valid 42-character EVM address starting with
                        0x.
                      </p>
                    ) : null}
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="token-symbol-input"
                      className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-white/70"
                    >
                      Token Symbol (Optional)
                    </label>
                    <input
                      id="token-symbol-input"
                      type="text"
                      maxLength={12}
                      value={symbolInput}
                      onChange={(e) => setSymbolInput(e.target.value)}
                      placeholder="OFFBOOK"
                      className="mt-1.5 w-full rounded-2xl border border-white/15 bg-white/[0.05] px-4 py-3 font-mono text-sm uppercase text-white placeholder-white/30 focus:border-[#A855F7] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/25"
                    />
                  </div>
                </div>

                {statusMessage ? (
                  <div
                    className={`rounded-2xl border px-4 py-3 font-mono text-xs font-semibold ${
                      statusMessage.kind === "success"
                        ? "border-[#34D399]/40 bg-[#10B981]/15 text-[#6EE7B7]"
                        : "border-[#FB7185]/45 bg-[#F43F5E]/15 text-[#FDA4AF]"
                    }`}
                  >
                    {statusMessage.text}
                  </div>
                ) : null}

                <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                  <button
                    type="submit"
                    disabled={saving || reverting || !isInputCaValid}
                    className="inline-flex flex-1 cursor-pointer items-center justify-center rounded-full bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] px-6 py-3.5 text-sm font-bold text-white shadow-[0_14px_34px_-10px_rgba(124,58,237,0.7),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {saving ? "Publishing..." : "Publish Live CA"}
                  </button>

                  <button
                    type="button"
                    disabled={saving || reverting || !config.ca}
                    onClick={handleRevert}
                    className="inline-flex cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/[0.06] px-5 py-3.5 text-xs font-bold text-white/85 transition-colors hover:border-white/30 hover:bg-white/[0.12] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {reverting ? "Reverting..." : "Revert to Coming Soon"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
