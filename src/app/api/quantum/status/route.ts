import { NextResponse } from "next/server";
import type { Address } from "viem";
import { BLOCKDESK_ESCROW_ABI } from "@/lib/abi";
import { xLayerPublicClient } from "@/lib/client";
import {
  ESCROW_ADDRESS,
  ML_DSA_65_PK_LEN,
  ML_DSA_65_PRECOMPILE,
  ML_DSA_65_SIG_LEN,
  SLH_DSA_PRECOMPILE,
  XLAYER_CHAIN_ID,
} from "@/lib/constants";

export const dynamic = "force-dynamic";

export interface QuantumStatusResponse {
  chainId: number;
  escrowAddress: Address;
  mlDsa65: {
    address: Address;
    active: boolean;
    pkBytes: number;
    sigBytes: number;
  };
  slhDsa: {
    address: Address;
    active: boolean;
  };
  checkedAt: number;
}

async function probePrecompile(address: Address): Promise<boolean> {
  try {
    const res = await xLayerPublicClient.call({
      to: address,
      data: "0x",
    });
    // X Layer PQ precompiles return a 32-byte ABI-encoded uint256 (66 hex chars including 0x)
    return typeof res.data === "string" && res.data.length === 66;
  } catch {
    return false;
  }
}

export async function GET() {
  let escrowPrecompileAddress: Address = ML_DSA_65_PRECOMPILE;
  try {
    const onChainPrecompile = await xLayerPublicClient.readContract({
      address: ESCROW_ADDRESS,
      abi: BLOCKDESK_ESCROW_ABI,
      functionName: "ML_DSA_65_PRECOMPILE",
    });
    if (typeof onChainPrecompile === "string") {
      escrowPrecompileAddress = onChainPrecompile as Address;
    }
  } catch {
    // Keep canonical constant if RPC temporarily fails
  }

  const [mlActive, slhActive] = await Promise.all([
    probePrecompile(escrowPrecompileAddress),
    probePrecompile(SLH_DSA_PRECOMPILE),
  ]);

  const payload: QuantumStatusResponse = {
    chainId: XLAYER_CHAIN_ID,
    escrowAddress: ESCROW_ADDRESS,
    mlDsa65: {
      address: escrowPrecompileAddress,
      active: mlActive,
      pkBytes: ML_DSA_65_PK_LEN,
      sigBytes: ML_DSA_65_SIG_LEN,
    },
    slhDsa: {
      address: SLH_DSA_PRECOMPILE,
      active: slhActive,
    },
    checkedAt: Date.now(),
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "s-maxage=60, stale-while-revalidate=300",
    },
  });
}
