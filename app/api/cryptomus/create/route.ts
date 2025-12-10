export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/// app/api/cryptomus/create/route.ts
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { adminDb, adminFieldValue } from "@/lib/firebaseAdmin";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { amount, userId, email } = body;

    if (!amount || !userId) {
      return NextResponse.json({ error: "Missing amount or userId" }, { status: 400 });
    }

    const merchant = process.env.CRYPTOMUS_MERCHANT_ID;
const apiKey = process.env.CRYPTOMUS_API_KEY;

// accept either NEXT_PUBLIC_SITE_URL or NEXT_PUBLIC_BASE_URL
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_BASE_URL;


    if (!merchant || !apiKey || !siteUrl) {
      return NextResponse.json({ error: "Cryptomus env vars missing" }, { status: 500 });
    }

    // 1) Create payment doc in Firestore (pending)
    const paymentRef = adminDb.collection("payments").doc();
    await paymentRef.set({
      userId,
      email: email || null,
      amount: Number(amount),
      method: "cryptomus",
      status: "pending",
      createdAt: adminFieldValue.serverTimestamp(),
    });

    const payload = {
      amount: String(amount),
      currency: "USD",
      order_id: paymentRef.id,
      url_return: `${siteUrl}/dashboard`,
      url_success: `${siteUrl}/dashboard`,
      url_callback: `${siteUrl}/api/cryptomus/webhook`,
    };

    const json = JSON.stringify(payload);
    const base64 = Buffer.from(json).toString("base64");
    const sign = crypto.createHash("md5").update(base64 + apiKey).digest("hex");

    const resp = await fetch("https://api.cryptomus.com/v1/payment", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        merchant,
        sign,
      } as any,
      body: json,
    });

    const data = await resp.json();

    if (!resp.ok || data.state !== 0) {
      console.error("Cryptomus create invoice error", data);
      return NextResponse.json(
        { error: "Failed to create Cryptomus invoice" },
        { status: 500 }
      );
    }

    const payUrl = data.result?.url;
    if (!payUrl) {
      return NextResponse.json(
        { error: "Cryptomus did not return payment URL" },
        { status: 500 }
      );
    }

    // store gateway info on the payment
    await paymentRef.update({
      gateway: "cryptomus",
      gatewayUuid: data.result.uuid || null,
    });

    return NextResponse.json({ ok: true, paymentUrl: payUrl, paymentId: paymentRef.id });
  } catch (err) {
    console.error("Cryptomus create route error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}


