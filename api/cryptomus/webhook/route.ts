// app/api/cryptomus/webhook/route.ts
import { NextRequest, NextResponse } from "next/server";
import { adminDb, adminFieldValue } from "@/lib/firebaseAdmin";

export async function POST(req: NextRequest) {
  try {
    // Cryptomus sends JSON in the body
    const body = await req.json();

    // What Cryptomus sends according to docs:
    // type, uuid, order_id, amount, payment_amount, payment_amount_usd,
    // merchant_amount, commission, is_final, status, etc.
    const {
      order_id,
      status,
      payment_amount_usd,
      amount,
    } = body as {
      order_id?: string;
      status?: string;
      payment_amount_usd?: string;
      amount?: string;
    };

    // If for some reason there's no order_id, just acknowledge
    if (!order_id) {
      return NextResponse.json({ ok: true });
    }

    // We only care about "paid" or "paid_over"
    if (status !== "paid" && status !== "paid_over") {
      return NextResponse.json({ ok: true });
    }

    const paymentRef = adminDb.collection("payments").doc(order_id);

    await adminDb.runTransaction(async (t: any) => {

      const paySnap = await t.get(paymentRef);
      if (!paySnap.exists) return;

      const payData = paySnap.data() as any;

      // Avoid double-crediting if webhook is resent
      if (payData.status === "credited") return;

      const userId = payData.userId as string | undefined;
      if (!userId) return;

      const userRef = adminDb.collection("users").doc(userId);
      const userSnap = await t.get(userRef);
      if (!userSnap.exists) return;

      const userData = userSnap.data() as any;
      const oldBalance = Number(userData.walletBalance || 0);

      // Prefer real paid amount in USD if present, fall back to invoice amount
      const creditAmount = Number(
        payment_amount_usd || amount || payData.amount || 0
      );

      const newBalance = oldBalance + creditAmount;

      t.update(userRef, {
        walletBalance: newBalance,
        updatedAt: adminFieldValue.serverTimestamp(),
      });

      t.update(paymentRef, {
        status: "credited",
        gatewayStatus: status,
        paidAmount: creditAmount,
        updatedAt: adminFieldValue.serverTimestamp(),
      });
    });

    // Cryptomus only cares that we return 200
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Cryptomus webhook error:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

