import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import {
  getPersistenceBackend,
  isBlobConfigured,
  readTokenCaConfig,
  writeTokenCaConfig,
} from "@/lib/token-config";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const config = await readTokenCaConfig();
  return NextResponse.json(
    {
      config,
      persistenceBackend: getPersistenceBackend(),
      blobConfigured: isBlobConfigured(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawCa =
    body && typeof body === "object"
      ? (body as { ca?: unknown }).ca
      : undefined;
  const rawSymbol =
    body && typeof body === "object"
      ? (body as { symbol?: unknown }).symbol
      : undefined;

  let normalizedCa: string | null = null;
  if (rawCa !== null && rawCa !== undefined) {
    if (typeof rawCa !== "string") {
      return NextResponse.json(
        { error: "ca must be an EVM address string or null" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    const trimmed = rawCa.trim();
    if (trimmed.length > 0) {
      if (!isAddress(trimmed)) {
        return NextResponse.json(
          { error: "Invalid EVM contract address (expected 0x + 40 hex chars)" },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      normalizedCa = getAddress(trimmed);
    }
  }

  const symbol =
    normalizedCa && typeof rawSymbol === "string"
      ? rawSymbol.trim().replace(/^\$/, "").slice(0, 12) || null
      : null;

  try {
    const config = await writeTokenCaConfig({ ca: normalizedCa, symbol });
    revalidatePath("/");
    revalidatePath("/deal/[id]", "page");

    return NextResponse.json(
      {
        config,
        persistenceBackend: getPersistenceBackend(),
        blobConfigured: isBlobConfigured(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to persist token CA configuration",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
