import { NextRequest, NextResponse } from "next/server";
import { fetchDealById } from "@/lib/desk";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "Invalid deal ID" }, { status: 400 });
  }

  const offerId = BigInt(id);
  if (offerId <= 0n) {
    return NextResponse.json({ error: "Invalid deal ID" }, { status: 400 });
  }

  const detail = await fetchDealById(offerId);
  if (!detail.offer) {
    return NextResponse.json(
      { error: `Deal #${id} not found on Offbook` },
      { status: 404 }
    );
  }

  return NextResponse.json(detail, {
    status: 200,
    headers: {
      "Cache-Control": "s-maxage=10, stale-while-revalidate=30",
    },
  });
}
