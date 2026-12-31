import { NextResponse } from "next/server";
import { fetchDeskState } from "@/lib/desk";

export const dynamic = "force-dynamic";

export async function GET() {
  const desk = await fetchDeskState();
  return NextResponse.json(desk, {
    status: 200,
    headers: {
      "Cache-Control": "s-maxage=10, stale-while-revalidate=30",
    },
  });
}
