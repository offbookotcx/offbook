import { NextRequest, NextResponse } from "next/server";
import { formatUnits, isAddress, type Address } from "viem";
import { ERC20_ABI } from "@/lib/abi";
import { xLayerPublicClient } from "@/lib/client";
import { isNativeAddress } from "@/lib/constants";
import { resolveTokenMetadataBatch } from "@/lib/desk";
import { fetchTokenPrice } from "@/lib/prices";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ address: string }> }
) {
  const { address } = await context.params;
  if (!isAddress(address)) {
    return NextResponse.json(
      { error: "Invalid EVM token address" },
      { status: 400 }
    );
  }

  const ownerParam = request.nextUrl.searchParams.get("owner");
  const owner =
    ownerParam && isAddress(ownerParam) ? (ownerParam as Address) : null;
  const tokenAddr = address as Address;
  const isNative = isNativeAddress(tokenAddr);

  if (!isNative) {
    try {
      const code = await xLayerPublicClient.getCode({ address: tokenAddr });
      if (!code || code === "0x") {
        return NextResponse.json(
          { error: "Address has no contract bytecode on X Layer (196)" },
          { status: 400 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Unable to verify contract bytecode on X Layer RPC" },
        { status: 502 }
      );
    }
  }

  const [metaMap, price, balanceRaw] = await Promise.all([
    resolveTokenMetadataBatch([tokenAddr]),
    fetchTokenPrice(tokenAddr),
    (async (): Promise<bigint | null> => {
      if (!owner) return null;
      try {
        if (isNative) {
          return await xLayerPublicClient.getBalance({ address: owner });
        }
        return await xLayerPublicClient.readContract({
          address: tokenAddr,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [owner],
        });
      } catch {
        return null;
      }
    })(),
  ]);

  const token = metaMap.get(tokenAddr.toLowerCase());
  if (!token) {
    return NextResponse.json(
      { error: "Failed to resolve token metadata" },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      token,
      price,
      balance: balanceRaw !== null ? balanceRaw.toString() : null,
      formattedBalance:
        balanceRaw !== null ? formatUnits(balanceRaw, token.decimals) : null,
      updatedAt: Date.now(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "s-maxage=15, stale-while-revalidate=45",
      },
    }
  );
}
