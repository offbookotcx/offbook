import { readFileSync } from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { fetchDealById } from "@/lib/desk";
import {
  formatQuoteRatio,
  formatSpreadLabel,
  formatTokenAmount,
  formatUnitPrice,
  truncateAddress,
} from "@/lib/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cachedMarkDataUri: string | null = null;

function getOffbookMarkDataUri(): string {
  if (!cachedMarkDataUri) {
    const buf = readFileSync(
      path.join(process.cwd(), "public/brand/offbook-mark.png")
    );
    cachedMarkDataUri = `data:image/png;base64,${buf.toString("base64")}`;
  }
  return cachedMarkDataUri;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const offerId = /^\d+$/.test(id) ? BigInt(id) : 0n;
  const detail = offerId > 0n ? await fetchDealById(offerId) : null;
  const offer = detail?.offer ?? null;
  const offbookMark = getOffbookMarkDataUri();

  if (!offer) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "1200px",
            height: "630px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            background:
              "linear-gradient(135deg, #FAFAFD 0%, #FDF2F8 45%, #F3E8FF 100%)",
            color: "#0B0B0F",
            padding: "56px 64px",
            fontFamily: "sans-serif",
            border: "2px solid rgba(11,11,15,0.08)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={offbookMark}
                width={42}
                height={44}
                alt="Offbook"
                style={{ objectFit: "contain" }}
              />
              <span
                style={{
                  fontSize: "32px",
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                }}
              >
                Offbook
              </span>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: "rgba(255,255,255,0.85)",
                border: "1px solid rgba(124,58,237,0.25)",
                borderRadius: "9999px",
                padding: "10px 18px",
                fontSize: "17px",
                fontWeight: 700,
                color: "#6D28D9",
                letterSpacing: "0.06em",
              }}
            >
              <div
                style={{
                  width: "10px",
                  height: "10px",
                  borderRadius: "9999px",
                  backgroundColor: "#7C3AED",
                }}
              />
              <span>X LAYER 196</span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div
              style={{
                fontSize: "19px",
                color: "#7C3AED",
                letterSpacing: "0.12em",
                fontWeight: 700,
              }}
            >
              NON-CUSTODIAL ATOMIC P2P OTC ESCROW
            </div>
            <div
              style={{
                fontSize: "58px",
                fontWeight: 800,
                letterSpacing: "-0.04em",
                lineHeight: 1.06,
                color: "#0B0B0F",
              }}
            >
              Move size on X Layer. Zero chart impact.
            </div>
            <div style={{ fontSize: "24px", color: "#4B4859" }}>
              Fixed-price block deals · Live DEX spread benchmarks · Zero admin custody
            </div>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderTop: "1px solid rgba(11,11,15,0.1)",
              paddingTop: "24px",
              fontSize: "18px",
              color: "#4B4859",
              fontWeight: 600,
            }}
          >
            <span>ESCROW: 0xb874...198C · ML-DSA-65 PRECOMPILE</span>
            <span>0.50% FILL FEE · 0% CREATE/CANCEL</span>
          </div>
        </div>
      ),
      { width: 1200, height: 630 }
    );
  }

  const sellAmtFormatted = formatTokenAmount(
    offer.remainingSellAmount === "0"
      ? offer.initialSellAmount
      : offer.remainingSellAmount,
    offer.sellToken.decimals
  );
  const askAmtFormatted = formatTokenAmount(
    offer.initialBuyAmount,
    offer.buyToken.decimals
  );

  const spreadLabel = formatSpreadLabel(offer.spreadPct);
  const spreadColor =
    offer.spreadPct === null
      ? "#4B4859"
      : offer.spreadPct <= 0
        ? "#6D28D9"
        : "#BE185D";
  const spreadBg =
    offer.spreadPct === null
      ? "#F3F4F6"
      : offer.spreadPct <= 0
        ? "#F3E8FF"
        : "#FCE7F3";
  const spreadBorder =
    offer.spreadPct === null
      ? "#D1D5DB"
      : offer.spreadPct <= 0
        ? "#DDD6FE"
        : "#FBCFE8";

  const statusText =
    offer.status === "FILLED"
      ? "SETTLED"
      : offer.status === "OPEN"
        ? "OPEN"
        : offer.status;
  const statusColor =
    offer.status === "OPEN"
      ? "#6D28D9"
      : offer.status === "FILLED"
        ? "#0B0B0F"
        : "#BE123C";

  const unitPriceText =
    offer.otcUnitPriceUsd !== null
      ? `${formatUnitPrice(offer.otcUnitPriceUsd)} / ${offer.sellToken.symbol}`
      : `${formatQuoteRatio(offer.otcUnitPriceInQuote)} ${offer.buyToken.symbol} / ${offer.sellToken.symbol}`;

  const sellCaText = offer.sellToken.isNative
    ? "NATIVE OKB"
    : truncateAddress(offer.sellToken.address, 6, 4);

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background:
            "linear-gradient(135deg, #FAFAFD 0%, #FDF2F8 42%, #F3E8FF 80%, #FCE7F3 100%)",
          color: "#0B0B0F",
          padding: "50px 58px",
          fontFamily: "sans-serif",
          border: "2px solid rgba(11,11,15,0.08)",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={offbookMark}
              width={38}
              height={40}
              alt="Offbook"
              style={{ objectFit: "contain" }}
            />
            <span
              style={{
                fontSize: "28px",
                fontWeight: 800,
                letterSpacing: "-0.035em",
              }}
            >
              Offbook
            </span>
            <span style={{ fontSize: "20px", color: "rgba(11,11,15,0.22)" }}>
              /
            </span>
            <span
              style={{
                fontSize: "18px",
                color: "#4B4859",
                fontWeight: 600,
              }}
            >
              X LAYER 196
            </span>
            <span style={{ fontSize: "20px", color: "rgba(11,11,15,0.22)" }}>
              /
            </span>
            <span
              style={{
                fontSize: "22px",
                fontWeight: 800,
                color: "#0B0B0F",
              }}
            >
              DEAL #{offer.id}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {offer.isQuantumGuarded ? (
              <div
                style={{
                  padding: "8px 14px",
                  borderRadius: "9999px",
                  backgroundColor: "#F3E8FF",
                  border: "1.5px solid #7C3AED",
                  color: "#6D28D9",
                  fontSize: "15px",
                  fontWeight: 800,
                }}
              >
                ML-DSA-65 QUANTUM GUARD
              </div>
            ) : null}
            {offer.allowPartialFill && offer.status === "OPEN" ? (
              <div
                style={{
                  padding: "8px 14px",
                  borderRadius: "9999px",
                  backgroundColor: "rgba(255,255,255,0.85)",
                  border: "1px solid rgba(11,11,15,0.1)",
                  color: "#4B4859",
                  fontSize: "15px",
                  fontWeight: 700,
                }}
              >
                PARTIAL OK
              </div>
            ) : null}
            {offer.isPrivate ? (
              <div
                style={{
                  padding: "8px 14px",
                  borderRadius: "9999px",
                  backgroundColor: "#FCE7F3",
                  border: "1px solid #FBCFE8",
                  color: "#BE185D",
                  fontSize: "15px",
                  fontWeight: 700,
                }}
              >
                PRIVATE
              </div>
            ) : null}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "9999px",
                backgroundColor: "rgba(255,255,255,0.92)",
                border: `1.5px solid ${statusColor}`,
                color: statusColor,
                fontSize: "15px",
                fontWeight: 800,
              }}
            >
              <div
                style={{
                  width: "8px",
                  height: "8px",
                  borderRadius: "9999px",
                  backgroundColor: statusColor,
                }}
              />
              <span>{statusText}</span>
            </div>
          </div>
        </div>

        {/* Center: Frosted Porcelain 2-Sided Trade Ticket */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "24px",
            backgroundColor: "rgba(255,255,255,0.88)",
            border: "1.5px solid rgba(11,11,15,0.09)",
            borderRadius: "24px",
            padding: "36px 40px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "28px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", flex: 1 }}>
              <span
                style={{
                  fontSize: "15px",
                  color: "#747085",
                  letterSpacing: "0.12em",
                  fontWeight: 700,
                }}
              >
                SELLING
              </span>
              <span
                style={{
                  fontSize: "48px",
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                  color: "#0B0B0F",
                  lineHeight: 1.05,
                }}
              >
                {sellAmtFormatted} {offer.sellToken.symbol}
              </span>
            </div>

            <div
              style={{
                fontSize: "44px",
                color: "#7C3AED",
                fontWeight: 400,
              }}
            >
              →
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                flex: 1,
                alignItems: "flex-end",
              }}
            >
              <span
                style={{
                  fontSize: "15px",
                  color: "#747085",
                  letterSpacing: "0.12em",
                  fontWeight: 700,
                }}
              >
                ASKING
              </span>
              <span
                style={{
                  fontSize: "48px",
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                  color: "#0B0B0F",
                  lineHeight: 1.05,
                }}
              >
                {askAmtFormatted} {offer.buyToken.symbol}
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid rgba(11,11,15,0.08)",
              paddingTop: "22px",
            }}
          >
            <div
              style={{
                padding: "10px 18px",
                borderRadius: "9999px",
                backgroundColor: spreadBg,
                border: `1.5px solid ${spreadBorder}`,
                color: spreadColor,
                fontSize: "21px",
                fontWeight: 800,
                letterSpacing: "0.04em",
              }}
            >
              {spreadLabel}
            </div>

            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
              <span style={{ fontSize: "14px", color: "#747085", letterSpacing: "0.1em", fontWeight: 700 }}>
                OTC UNIT PRICE
              </span>
              <span style={{ fontSize: "24px", fontWeight: 800, color: "#0B0B0F" }}>
                {unitPriceText}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "18px",
            color: "#4B4859",
            fontWeight: 600,
            letterSpacing: "0.04em",
          }}
        >
          <span>SELL CA: {sellCaText}</span>
          <span>0.50% FILL FEE · ATOMIC ESCROW</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
