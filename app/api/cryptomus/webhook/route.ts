export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// app/api/cryptomus/webhook/route.ts
import { NextRequest, NextResponse } from "next/server";
import { adminDb, adminFieldValue } from "@/lib/firebaseAdmin";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const {
      order_id,
      status,
      is_final,
      amount,
      payment_amount_usd,
      merchant_amount,
    } = body;

    if (!order_id) {
      return NextResponse.json({ ok: true });
    }

    // Accept both "paid" and "paid_over"
    const successStatus = status === "paid" || status === "paid_over";

    // Accept boolean, number or string for is_final
    const finalValues = [true, 1, "1", "true", "True", "TRUE"];
    const isFinal = finalValues.includes(is_final);

    if (!successStatus || !isFinal) {
      // Not a final successful payment -> do nothing
      return NextResponse.json({ ok: true });
    }

    const paymentRef = adminDb.collection("payments").doc(order_id);

    await adminDb.runTransaction(async (t) => {
      const paySnap = await t.get(paymentRef);
      if (!paySnap.exists) return;

      const payData = paySnap.data() as any;
      if (payData.status === "confirmed") {
        // already processed
        return;
      }

      const userId = payData.userId;
      if (!userId) return;

      const userRef = adminDb.collection("users").doc(userId);
      const userSnap = await t.get(userRef);
      if (!userSnap.exists) return;

      const currentBalance = Number(userSnap.data()?.balance || 0);

      // Prefer webhook amount; fall back to stored amount
      const creditedAmount =
        Number(payment_amount_usd || amount || merchant_amount || payData.amount || 0);

      if (!creditedAmount || isNaN(creditedAmount)) return;

      t.update(userRef, {
        balance: adminFieldValue.increment(creditedAmount),
      });

      t.update(paymentRef, {
        status: "confirmed",
        creditedAmount,
        webhookStatus: status,
        webhookIsFinal: is_final,
        updatedAt: adminFieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Cryptomus webhook error", err);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}

