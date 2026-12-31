import { NextResponse } from "next/server";
import { readTokenCaConfig } from "@/lib/token-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await readTokenCaConfig();
  return NextResponse.json(config, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
