// app/api/notify-order/route.ts
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "../../../lib/firebaseAdmin";

export async function POST(req: NextRequest) {
  try {
    const { orderId } = await req.json();

    if (!orderId) {
      return NextResponse.json({ error: "Missing orderId" }, { status: 400 });
    }

    const orderRef = adminDb.collection("orders").doc(orderId);
    const snap = await orderRef.get();

    if (!snap.exists) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const data = snap.data() as any; // safe after snap.exists

    const text =
      `🆕 New ReKarm Order\n` +
      `———————————————\n` +
      `User: ${data.email || data.userId}\n` +
      `Type: ${data.serviceType}\n` +
      `Qty: ${data.quantity}\n` +
      `Cost: $${data.cost}\n` +
      `Status: ${data.status}\n` +
      `Order ID: ${orderId}\n`;

    // If you already send to Telegram here, keep your send logic below.
    // If you don't have Telegram sending code in this file yet, this route can just return ok.

    return NextResponse.json({ ok: true, message: "Notification prepared", text });
  } catch (err) {
    console.error("notify-order error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
