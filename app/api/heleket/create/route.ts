export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// app/api/heleket/create/route.ts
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

    const merchant = process.env.HELEKET_MERCHANT_ID;

// accept either HELEKET_API_KEY or HELEKET_PAYMENT_API_KEY
const apiKey =
  process.env.HELEKET_API_KEY || process.env.HELEKET_PAYMENT_API_KEY;

// again, support both names for base url
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_BASE_URL;


    if (!merchant || !apiKey || !siteUrl) {
      return NextResponse.json({ error: "Heleket env vars missing" }, { status: 500 });
    }

    const paymentRef = adminDb.collection("payments").doc();
    await paymentRef.set({
      userId,
      email: email || null,
      amount: Number(amount),
      method: "heleket",
      status: "pending",
      createdAt: adminFieldValue.serverTimestamp(),
    });

    const payload = {
      amount: String(amount),
      currency: "USD",
      order_id: paymentRef.id,
      url_return: `${siteUrl}/dashboard`,
      url_success: `${siteUrl}/dashboard`,
      url_callback: `${siteUrl}/api/heleket/webhook`,
    };

    const json = JSON.stringify(payload);
    const base64 = Buffer.from(json).toString("base64");
    const sign = crypto.createHash("md5").update(base64 + apiKey).digest("hex");

    const resp = await fetch("https://api.heleket.com/v1/payment", {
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
      console.error("Heleket create invoice error", data);
      return NextResponse.json(
        { error: "Failed to create Heleket invoice" },
        { status: 500 }
      );
    }

    const payUrl = data.result?.url;
    if (!payUrl) {
      return NextResponse.json(
        { error: "Heleket did not return payment URL" },
        { status: 500 }
      );
    }

    await paymentRef.update({
      gateway: "heleket",
      gatewayUuid: data.result.uuid || null,
    });

    return NextResponse.json({ ok: true, paymentUrl: payUrl, paymentId: paymentRef.id });
  } catch (err) {
    console.error("Heleket create route error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}


