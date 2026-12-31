import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import { fetchTokenPrices } from "@/lib/prices";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("tokens") ?? "";
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return NextResponse.json(
      { error: "Missing tokens query parameter (comma-separated addresses)" },
      { status: 400 }
    );
  }

  const invalid = parts.filter((addr) => !isAddress(addr));
  if (invalid.length > 0) {
    return NextResponse.json(
      { error: `Invalid address(es): ${invalid.slice(0, 3).join(", ")}` },
      { status: 400 }
    );
  }

  const capped = parts.slice(0, 50);
  const prices = await fetchTokenPrices(capped);

  return NextResponse.json(
    {
      prices,
      updatedAt: Date.now(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "s-maxage=20, stale-while-revalidate=60",
      },
    }
  );
}
