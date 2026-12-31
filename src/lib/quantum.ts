import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { fromHex, isAddress, isHex, keccak256, toHex, type Address } from "viem";
import { ML_DSA_65_PK_LEN, ML_DSA_65_SIG_LEN } from "./constants";

export interface QuantumKeypair {
  publicKeyHex: `0x${string}`;
  secretKeyHex: `0x${string}`;
  pqPubKeyHash: `0x${string}`;
}

export interface StoredMakerQuantumKey extends QuantumKeypair {
  nextNonce: number;
  createdAt: number;
}

export interface QuantumPassPayload {
  offerId: string;
  signedTaker: Address;
  maxFillAmount: string;
  nonce: string;
  sigDeadline: number;
  pqPublicKey: `0x${string}`;
  pqSignature: `0x${string}`;
}

function getSecureRandomSeed(bytes = 32): Uint8Array {
  const buf = new Uint8Array(bytes);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  throw new Error("Secure WebCrypto randomness unavailable in this environment");
}

/**
 * Generates a fresh FIPS 204 ML-DSA-65 keypair (1,952 B public key, 4,032 B secret key)
 * and computes `pqPubKeyHash = keccak256(publicKey)`.
 */
export function generateQuantumKeypair(): QuantumKeypair {
  const seed = getSecureRandomSeed(32);
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  const publicKeyHex = toHex(publicKey);
  const secretKeyHex = toHex(secretKey);
  const pqPubKeyHash = keccak256(publicKeyHex);
  return {
    publicKeyHex,
    secretKeyHex,
    pqPubKeyHash,
  };
}

/**
 * Signs a 32-byte digest with a 4,032-byte ML-DSA-65 secret key.
 * Returns a `0x`-prefixed 3,309-byte FIPS 204 signature.
 */
export function signQuantumDigest(
  digestHex: `0x${string}`,
  secretKeyHex: `0x${string}`
): `0x${string}` {
  const msgBytes = fromHex(digestHex, "bytes");
  const skBytes = fromHex(secretKeyHex, "bytes");

  let sigBytes: Uint8Array;
  try {
    // @noble/post-quantum v0.5+ / v0.8.x: sign(msg, secretKey)
    sigBytes = ml_dsa65.sign(msgBytes, skBytes);
  } catch {
    // Fallback for earlier minor versions: sign(secretKey, msg)
    const fallbackSign = ml_dsa65.sign as unknown as (
      a: Uint8Array,
      b: Uint8Array
    ) => Uint8Array;
    sigBytes = fallbackSign(skBytes, msgBytes);
  }

  if (sigBytes.length !== ML_DSA_65_SIG_LEN) {
    throw new Error(
      `Unexpected ML-DSA-65 signature length: ${sigBytes.length} (expected ${ML_DSA_65_SIG_LEN})`
    );
  }

  return toHex(sigBytes);
}

/**
 * Local in-browser FIPS 204 ML-DSA-65 verification helper.
 */
export function verifyQuantumDigestLocal(
  signatureHex: `0x${string}`,
  digestHex: `0x${string}`,
  publicKeyHex: `0x${string}`
): boolean {
  try {
    const sigBytes = fromHex(signatureHex, "bytes");
    const msgBytes = fromHex(digestHex, "bytes");
    const pkBytes = fromHex(publicKeyHex, "bytes");
    if (pkBytes.length !== ML_DSA_65_PK_LEN || sigBytes.length !== ML_DSA_65_SIG_LEN) {
      return false;
    }
    try {
      return ml_dsa65.verify(sigBytes, msgBytes, pkBytes);
    } catch {
      const fallbackVerify = ml_dsa65.verify as unknown as (
        a: Uint8Array,
        b: Uint8Array,
        c: Uint8Array
      ) => boolean;
      return fallbackVerify(pkBytes, msgBytes, sigBytes);
    }
  } catch {
    return false;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (str.length % 4)) % 4);
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(padded, "base64"));
  }
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function encodeQuantumPass(pass: QuantumPassPayload): string {
  const json = JSON.stringify(pass);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function decodeQuantumPass(rawInput: string): QuantumPassPayload | null {
  try {
    let cleaned = rawInput.trim();
    if (!cleaned) return null;

    // Support full URLs or `#pq=<encoded>` fragments directly
    const hashIdx = cleaned.indexOf("#pq=");
    if (hashIdx !== -1) {
      cleaned = cleaned.slice(hashIdx + 4);
    } else if (cleaned.startsWith("pq=")) {
      cleaned = cleaned.slice(3);
    }

    const bytes = base64UrlToBytes(cleaned);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<QuantumPassPayload>;

    if (
      typeof parsed.offerId !== "string" ||
      !/^\d+$/.test(parsed.offerId) ||
      typeof parsed.signedTaker !== "string" ||
      !isAddress(parsed.signedTaker) ||
      typeof parsed.maxFillAmount !== "string" ||
      !/^\d+$/.test(parsed.maxFillAmount) ||
      typeof parsed.nonce !== "string" ||
      !/^\d+$/.test(parsed.nonce) ||
      typeof parsed.sigDeadline !== "number" ||
      !Number.isFinite(parsed.sigDeadline) ||
      typeof parsed.pqPublicKey !== "string" ||
      !isHex(parsed.pqPublicKey) ||
      typeof parsed.pqSignature !== "string" ||
      !isHex(parsed.pqSignature)
    ) {
      return null;
    }

    const pkBytes = fromHex(parsed.pqPublicKey, "bytes");
    const sigBytes = fromHex(parsed.pqSignature, "bytes");
    if (pkBytes.length !== ML_DSA_65_PK_LEN || sigBytes.length !== ML_DSA_65_SIG_LEN) {
      return null;
    }

    return {
      offerId: parsed.offerId,
      signedTaker: parsed.signedTaker as Address,
      maxFillAmount: parsed.maxFillAmount,
      nonce: parsed.nonce,
      sigDeadline: Math.floor(parsed.sigDeadline),
      pqPublicKey: parsed.pqPublicKey,
      pqSignature: parsed.pqSignature,
    };
  } catch {
    return null;
  }
}

function storageKey(escrowAddress: string, offerId: string): string {
  return `offbook:pq:v2:${escrowAddress.toLowerCase()}:${offerId}`;
}

function legacyStorageKey(escrowAddress: string, offerId: string): string {
  return `blockdesk:pq:v2:${escrowAddress.toLowerCase()}:${offerId}`;
}

export function saveMakerQuantumKey(
  escrowAddress: string,
  offerId: string,
  key: StoredMakerQuantumKey
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      storageKey(escrowAddress, offerId),
      JSON.stringify(key)
    );
  } catch {
    // Storage quota or private mode
  }
}

export function loadMakerQuantumKey(
  escrowAddress: string,
  offerId: string
): StoredMakerQuantumKey | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.localStorage.getItem(storageKey(escrowAddress, offerId)) ??
      window.localStorage.getItem(legacyStorageKey(escrowAddress, offerId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredMakerQuantumKey>;
    if (
      typeof parsed.publicKeyHex !== "string" ||
      typeof parsed.secretKeyHex !== "string" ||
      typeof parsed.pqPubKeyHash !== "string"
    ) {
      return null;
    }
    return {
      publicKeyHex: parsed.publicKeyHex as `0x${string}`,
      secretKeyHex: parsed.secretKeyHex as `0x${string}`,
      pqPubKeyHash: parsed.pqPubKeyHash as `0x${string}`,
      nextNonce: typeof parsed.nextNonce === "number" ? parsed.nextNonce : 2,
      createdAt:
        typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}
