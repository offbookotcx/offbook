import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  createSessionToken,
  getAdminCookieOptions,
  verifyPassphrase,
} from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { authenticated: false, error: "Invalid JSON body" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const passphrase =
    body && typeof body === "object"
      ? (body as { passphrase?: unknown }).passphrase
      : undefined;

  if (!verifyPassphrase(passphrase)) {
    return NextResponse.json(
      { authenticated: false, error: "Invalid passphrase" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = createSessionToken();
  const res = NextResponse.json(
    { authenticated: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  res.cookies.set(ADMIN_COOKIE_NAME, token, getAdminCookieOptions());
  return res;
}

export async function DELETE() {
  const res = NextResponse.json(
    { authenticated: false },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  res.cookies.set(ADMIN_COOKIE_NAME, "", getAdminCookieOptions(0));
  return res;
}
