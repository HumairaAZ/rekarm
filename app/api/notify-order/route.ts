import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";

const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN!;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID!;

export async function POST(req: NextRequest) {
  try {
    const { orderId } = await req.json();

    const snap = await adminDb.collection("orders").doc(orderId).get();
    if (!snap.exists) return NextResponse.json({ ok: true });

    const data = snap.data();

    const message =
      `🆕 New ReKarm Order\n` +
      `———————————————\n` +
      `User: ${data.email}\n` +
      `Type: ${data.serviceType}\n` +
      `Qty: ${data.quantity}\n` +
      `Cost: $${data.cost}\n` +
      `———————————————\n` +
      `Order ID: ${orderId}`;

    const url =
      `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage` +
      `?chat_id=${CHAT_ID}&text=${encodeURIComponent(message)}`;

    await fetch(url);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Telegram notify error:", err);
    return NextResponse.json({ ok: false });
  }
}
