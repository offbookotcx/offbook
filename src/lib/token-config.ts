import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { list, put } from "@vercel/blob";
import { getAddress, isAddress } from "viem";

export interface TokenCaConfig {
  ca: string | null;
  symbol: string | null;
  updatedAt: string | null;
}

export type PersistenceBackend = "vercel-blob" | "local-file";

const BLOB_PATHNAME = "config/offbook-token-ca.json";
const LOCAL_FILE_PATH = path.join(process.cwd(), ".offbook-token-ca.json");

export function isBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function getPersistenceBackend(): PersistenceBackend {
  return isBlobConfigured() ? "vercel-blob" : "local-file";
}

function sanitizeSymbol(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^\$/, "").slice(0, 12);
  return cleaned.length > 0 ? cleaned.toUpperCase() : null;
}

function normalizeConfig(raw: unknown): TokenCaConfig {
  if (!raw || typeof raw !== "object") {
    return { ca: null, symbol: null, updatedAt: null };
  }
  const obj = raw as Record<string, unknown>;
  const rawCa = typeof obj.ca === "string" ? obj.ca.trim() : "";
  const ca = rawCa && isAddress(rawCa) ? getAddress(rawCa) : null;
  const symbol = ca ? sanitizeSymbol(obj.symbol) : null;
  const updatedAt =
    typeof obj.updatedAt === "string" && obj.updatedAt.trim().length > 0
      ? obj.updatedAt.trim()
      : null;

  return { ca, symbol, updatedAt };
}

function envFallbackConfig(): TokenCaConfig {
  const envCa = process.env.NEXT_PUBLIC_TOKEN_CA?.trim();
  if (envCa && isAddress(envCa)) {
    return {
      ca: getAddress(envCa),
      symbol: sanitizeSymbol(process.env.NEXT_PUBLIC_TOKEN_SYMBOL),
      updatedAt: null,
    };
  }
  return { ca: null, symbol: null, updatedAt: null };
}

export async function readTokenCaConfig(): Promise<TokenCaConfig> {
  if (isBlobConfigured()) {
    try {
      const { blobs } = await list({ prefix: BLOB_PATHNAME, limit: 5 });
      const blob =
        blobs.find((b) => b.pathname === BLOB_PATHNAME) ?? blobs[0] ?? null;
      if (blob?.url) {
        const sep = blob.url.includes("?") ? "&" : "?";
        const res = await fetch(`${blob.url}${sep}t=${Date.now()}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const json: unknown = await res.json();
          return normalizeConfig(json);
        }
      }
    } catch {
      // Fall through to env fallback on transient Blob errors
    }
    return envFallbackConfig();
  }

  try {
    const raw = await readFile(LOCAL_FILE_PATH, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return normalizeConfig(parsed);
  } catch {
    return envFallbackConfig();
  }
}

export async function writeTokenCaConfig(next: {
  ca: string | null;
  symbol?: string | null;
}): Promise<TokenCaConfig> {
  const trimmedCa = typeof next.ca === "string" ? next.ca.trim() : "";
  const ca = trimmedCa ? getAddress(trimmedCa) : null;
  const symbol = ca ? sanitizeSymbol(next.symbol) : null;
  const cfg: TokenCaConfig = {
    ca,
    symbol,
    updatedAt: new Date().toISOString(),
  };

  if (isBlobConfigured()) {
    await put(BLOB_PATHNAME, JSON.stringify(cfg, null, 2), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 0,
    });
  } else {
    await writeFile(LOCAL_FILE_PATH, JSON.stringify(cfg, null, 2), "utf8");
  }

  return cfg;
}
