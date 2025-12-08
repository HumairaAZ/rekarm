// app/api/cryptomus/create/route.ts
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

const CRYPTOMUS_API_URL = "https://api.cryptomus.com/v1/payment";

export async function POST(req: NextRequest) {
  try {
    const { amount, paymentId } = await req.json();

    if (!amount || !paymentId) {
      return NextResponse.json(
        { error: "amount and paymentId required" },
        { status: 400 }
      );
    }

    const merchant = process.env.CRYPTOMUS_MERCHANT_ID;
    const apiKey = process.env.CRYPTOMUS_API_KEY;
    const callbackUrl =
      process.env.CRYPTOMUS_CALLBACK_URL ||
      `${process.env.NEXT_PUBLIC_BASE_URL}/api/cryptomus/webhook`;
    const successUrl = `${process.env.NEXT_PUBLIC_BASE_URL}/dashboard`;

    if (!merchant || !apiKey) {
      return NextResponse.json(
        { error: "Cryptomus env vars missing" },
        { status: 500 }
      );
    }

    const payload = {
      amount: String(amount),
      currency: "USD",
      order_id: paymentId, // we will identify payment by this in webhook
      url_success: successUrl,
      url_callback: callbackUrl,
    };

    const json = JSON.stringify(payload);
    const base64 = Buffer.from(json).toString("base64");
    const sign = crypto
      .createHash("md5")
      .update(base64 + apiKey)
      .digest("hex");

    const res = await fetch(CRYPTOMUS_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        merchant,
        sign,
      },
      body: json,
    });

    const data = await res.json();

    if (!res.ok || data.state !== 0) {
      console.error("Cryptomus create invoice error", data);
      return NextResponse.json(
        { error: "cryptomus_error", details: data },
        { status: 500 }
      );
    }

    // data.result.url is the payment page
    return NextResponse.json({ url: data.result.url });
  } catch (e) {
    console.error("Cryptomus create route error", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
