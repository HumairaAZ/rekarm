// app/api/notify-order/route.ts
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "../../../lib/firebaseAdmin";

export async function POST(req: NextRequest) {
  console.log("notify-order hit"); // 
  
  try {
    const { orderId } = await req.json();
    if (!orderId) {
      return NextResponse.json({ error: "Missing orderId" }, { status: 400 });
    }

    const snap = await adminDb.collection("orders").doc(orderId).get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const data = snap.data() as any;

    const text =
      `New ReKarm Order\n` +
      `-----------------\n` +
      `User: ${data.email || data.userId || "unknown"}\n` +
      `Type: ${data.serviceType || "unknown"}\n` +
      `Qty: ${data.quantity ?? "unknown"}\n` +
      `Cost: $${data.cost ?? "unknown"}\n` +
      `Status: ${data.status || "unknown"}\n` +
      `Order ID: ${orderId}\n`;

    // ✅ Telegram send
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;

    if (!token || !chatId) {
      console.error("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
      return NextResponse.json(
        { ok: false, error: "Telegram env vars not set", text },
        { status: 500 }
      );
    }

    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });

    const tgJson = await tgRes.json();
    if (!tgRes.ok) {
      console.error("Telegram send failed:", tgJson);
      return NextResponse.json(
        { ok: false, error: "Telegram send failed", details: tgJson },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, message: "Sent", telegram: tgJson });
  } catch (err) {
    console.error("notify-order error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
