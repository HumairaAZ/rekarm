"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { User, onAuthStateChanged, signOut } from "firebase/auth";
import { auth, db } from "../../lib/firebase";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  updateDoc,
  runTransaction,
  serverTimestamp,
  orderBy,
} from "firebase/firestore";

// 🔒 ONLY THESE EMAILS CAN ACCESS /admin
const ADMIN_EMAILS = [
  "humairaazmi100@gmail.com", // ⬅️ REPLACE THIS WITH YOUR EMAIL
];

type Order = {
  id: string;
  userId: string;
  email?: string;
  serviceType: "post" | "comment";
  quantity: number;
  cost: number;
  status: string;
  subreddit?: string;
  postTitle?: string;
  postBody?: string;
  postFlair?: string | null;
  postLink?: string;
  commentText?: string;
  delivery?: string;
  createdAt?: { seconds: number; nanoseconds: number };
};

type Payment = {
  id: string;
  userId: string;
  email?: string;
  amount: number;
  method: string;
  status: string;
  createdAt?: { seconds: number; nanoseconds: number };
};

const POST_PRICE = 10;
const COMMENT_PRICE = 5;

export default function AdminPage() {
  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [ordersFilter, setOrdersFilter] = useState<"all" | "pending" | "completed">("pending");

  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [updatingPaymentId, setUpdatingPaymentId] = useState<string | null>(null);
  const [deliveryDrafts, setDeliveryDrafts] = useState<Record<string, string>>({});

  // ───────────────── AUTH ─────────────────
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (!firebaseUser) {
        setUser(null);
        setAuthLoading(false);
        setIsAdmin(false);
        router.push("/");
        return;
      }
      setUser(firebaseUser);
      setAuthLoading(false);

      const email = firebaseUser.email || "";
      const allowed = ADMIN_EMAILS.includes(email);
      setIsAdmin(allowed);

      if (!allowed) {
        // non-admin logged in user → kick them to dashboard
        router.push("/dashboard");
      }
    });

    return () => unsub();
  }, [router]);

  // ───────────────── FIRESTORE SUBSCRIPTIONS ─────────────────
  useEffect(() => {
    if (!user || !isAdmin) return;

    const qOrders = query(
      collection(db, "orders"),
      orderBy("createdAt", "desc")
    );
    const unsubOrders = onSnapshot(qOrders, (snap) => {
      const arr: Order[] = [];
      snap.forEach((d) =>
        arr.push({ id: d.id, ...(d.data() as any) })
      );
      setOrders(arr);
    });

    const qPayments = query(
      collection(db, "payments"),
      orderBy("createdAt", "desc")
    );
    const unsubPayments = onSnapshot(qPayments, (snap) => {
      const arr: Payment[] = [];
      snap.forEach((d) =>
        arr.push({ id: d.id, ...(d.data() as any) })
      );
      setPayments(arr);
    });

    return () => {
      unsubOrders();
      unsubPayments();
    };
  }, [user, isAdmin]);

  // ───────────────── HELPERS ─────────────────
  const formatDate = (ts?: { seconds: number; nanoseconds: number }) => {
    if (!ts) return "";
    const d = new Date(ts.seconds * 1000);
    return d.toLocaleString();
  };

  const handleLogout = async () => {
    await signOut(auth);
    router.push("/");
  };

  const filteredOrders =
    ordersFilter === "all"
      ? orders
      : orders.filter((o) => o.status === ordersFilter);

  const totalRevenue = orders.reduce((sum, o) => sum + (o.cost || 0), 0);
  const pendingCount = orders.filter((o) => o.status === "pending").length;
  const completedCount = orders.filter((o) => o.status === "completed").length;

  // ───────────────── ORDER ACTIONS ─────────────────

  const handleCopy = (text: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
  };

  const handleSaveDelivery = async (order: Order) => {
    const delivery = deliveryDrafts[order.id] ?? order.delivery ?? "";
    setUpdatingOrderId(order.id);
    try {
      await updateDoc(doc(db, "orders", order.id), {
        delivery,
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      console.error(e);
      alert("Failed to save delivery.");
    }
    setUpdatingOrderId(null);
  };

  const handleMarkCompleted = async (order: Order) => {
    const delivery = deliveryDrafts[order.id] ?? order.delivery ?? "";
    const ref = doc(db, "orders", order.id);
    setUpdatingOrderId(order.id);
    try {
      await updateDoc(ref, {
        status: "completed",
        delivery,
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      console.error(e);
      alert("Failed to update order.");
    }
    setUpdatingOrderId(null);
  };

  // ───────────────── PAYMENT ACTIONS ─────────────────

  const handleConfirmPayment = async (payment: Payment) => {
    if (payment.status === "confirmed") return;

    setUpdatingPaymentId(payment.id);
    try {
      await runTransaction(db, async (tx) => {
        const userRef = doc(db, "users", payment.userId);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) {
          throw new Error("User wallet not found.");
        }
        const currentBal = Number(userSnap.data().balance || 0);
        const newBal = currentBal + Number(payment.amount || 0);

        tx.update(userRef, { balance: newBal });
        tx.update(doc(db, "payments", payment.id), {
          status: "confirmed",
          confirmedAt: serverTimestamp(),
        });
      });
    } catch (e: any) {
      console.error(e);
      alert(e.message || "Failed to confirm payment.");
    }
    setUpdatingPaymentId(null);
  };

  const handleMarkPaymentFailed = async (payment: Payment) => {
    setUpdatingPaymentId(payment.id);
    try {
      await updateDoc(doc(db, "payments", payment.id), {
        status: "failed",
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      console.error(e);
      alert("Failed to update payment.");
    }
    setUpdatingPaymentId(null);
  };

  // ───────────────── UI CONDITIONS ─────────────────

  if (authLoading || isAdmin === null) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-50 flex items-center justify-center">
        Checking admin access…
      </div>
    );
  }

  // not admin → nothing to show (they will be redirected by useEffect)
  if (!user || !isAdmin) return null;

  // ───────────────── UI ─────────────────

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      {/* HEADER */}
      <header className="border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-gradient-to-br from-orange-400 via-red-500 to-rose-500 flex items-center justify-center font-bold text-slate-950 text-lg">
              R
            </div>
            <div>
              <div className="font-semibold text-lg">ReKarm Admin</div>
              <div className="text-xs text-slate-400">
                Orders & payments overview
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs sm:text-sm">
            <span className="hidden sm:inline text-slate-300">
              {user.email}
            </span>
            <button
              onClick={handleLogout}
              className="px-4 py-1.5 text-sm rounded-full border border-slate-600 bg-slate-900 hover:border-rose-400 hover:text-rose-200 transition"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      {/* MAIN */}
      <main className="flex-1">
        <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
          {/* SUMMARY CARDS */}
          <div className="grid md:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4">
              <div className="text-xs text-slate-400 mb-1">Total revenue</div>
              <div className="text-2xl font-semibold">
                ${totalRevenue.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                At ${POST_PRICE}/post and ${COMMENT_PRICE}/comment.
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4">
              <div className="text-xs text-slate-400 mb-1">
                Pending orders
              </div>
              <div className="text-2xl font-semibold">{pendingCount}</div>
              <div className="text-[11px] text-slate-500 mt-1">
                Handle these first for fastest delivery.
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4">
              <div className="text-xs text-slate-400 mb-1">
                Completed orders
              </div>
              <div className="text-2xl font-semibold">{completedCount}</div>
              <div className="text-[11px] text-slate-500 mt-1">
                Good to know how much has been delivered.
              </div>
            </div>
          </div>

          {/* TWO MAIN PANELS */}
          <div className="grid lg:grid-cols-3 gap-6">
            {/* LEFT: ORDERS PANEL */}
            <div className="lg:col-span-2 space-y-4">
              <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4 shadow-xl">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-lg font-semibold">Orders</h2>
                  <div className="flex gap-2 text-xs sm:text-sm bg-slate-950 p-1 rounded-full border border-slate-700">
                    <button
                      onClick={() => setOrdersFilter("pending")}
                      className={`px-3 py-1 rounded-full ${
                        ordersFilter === "pending"
                          ? "bg-orange-500 text-slate-900 font-semibold"
                          : "text-slate-200"
                      }`}
                    >
                      Pending
                    </button>
                    <button
                      onClick={() => setOrdersFilter("completed")}
                      className={`px-3 py-1 rounded-full ${
                        ordersFilter === "completed"
                          ? "bg-emerald-500 text-slate-900 font-semibold"
                          : "text-slate-200"
                      }`}
                    >
                      Completed
                    </button>
                    <button
                      onClick={() => setOrdersFilter("all")}
                      className={`px-3 py-1 rounded-full ${
                        ordersFilter === "all"
                          ? "bg-slate-100 text-slate-900 font-semibold"
                          : "text-slate-200"
                      }`}
                    >
                      All
                    </button>
                  </div>
                </div>

                {filteredOrders.length === 0 ? (
                  <div className="text-sm text-slate-400">
                    No orders in this view.
                  </div>
                ) : (
                  <div className="space-y-3 text-sm">
                    {filteredOrders.map((o) => {
                      const isPost = o.serviceType === "post";
                      return (
                        <div
                          key={o.id}
                          className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3"
                        >
                          {/* Header row */}
                          <div className="flex justify-between items-start gap-3">
                            <div>
                              <div className="text-xs text-slate-400">
                                {o.email || o.userId}
                              </div>
                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-xs uppercase px-2 py-0.5 rounded-full bg-slate-800 text-slate-200">
                                  {isPost ? "POST" : "COMMENTS"}
                                </span>
                                <span className="text-xs text-slate-400">
                                  {formatDate(o.createdAt)}
                                </span>
                              </div>
                            </div>

                            <div className="text-right text-xs">
                              <div className="font-semibold text-slate-100">
                                Qty: {o.quantity}
                              </div>
                              <div className="text-orange-300 font-semibold">
                                ${o.cost?.toFixed ? o.cost.toFixed(2) : o.cost}
                              </div>
                              <div
                                className={`mt-1 inline-flex px-2 py-1 rounded-full uppercase ${
                                  o.status === "completed"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-orange-500/20 text-orange-300"
                                }`}
                              >
                                {o.status}
                              </div>
                            </div>
                          </div>

                          {/* Content info */}
                          {isPost ? (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-400">Subreddit:</span>
                                <span className="font-mono text-slate-100">
                                  r/{o.subreddit}
                                </span>
                                <button
                                  onClick={() =>
                                    handleCopy(`r/${o.subreddit || ""}`)
                                  }
                                  className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700"
                                >
                                  Copy
                                </button>
                              </div>

                              <div className="flex justify-between gap-2">
                                <div className="flex-1">
                                  <div className="text-xs text-slate-400">
                                    Title
                                  </div>
                                  <div className="text-slate-100 text-sm break-words">
                                    {o.postTitle}
                                  </div>
                                </div>
                                <button
                                  onClick={() =>
                                    handleCopy(o.postTitle || "")
                                  }
                                  className="self-start text-[11px] px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700"
                                >
                                  Copy
                                </button>
                              </div>

                              <div className="flex justify-between gap-2">
                                <div className="flex-1">
                                  <div className="text-xs text-slate-400">
                                    Body
                                  </div>
                                  <div className="text-slate-100 text-xs whitespace-pre-wrap max-h-32 overflow-auto border border-slate-800 rounded-lg p-2 bg-slate-950">
                                    {o.postBody}
                                  </div>
                                </div>
                                <button
                                  onClick={() =>
                                    handleCopy(o.postBody || "")
                                  }
                                  className="self-start text-[11px] px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700"
                                >
                                  Copy
                                </button>
                              </div>

                              {o.postFlair && (
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="text-slate-400">
                                    Flair:
                                  </span>
                                  <span className="text-slate-100">
                                    {o.postFlair}
                                  </span>
                                  <button
                                    onClick={() =>
                                      handleCopy(o.postFlair || "")
                                    }
                                    className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700"
                                  >
                                    Copy
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-400">
                                  Target thread:
                                </span>
                                {o.postLink && (
                                  <a
                                    href={o.postLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-orange-300 underline break-all text-xs"
                                  >
                                    {o.postLink}
                                  </a>
                                )}
                                {o.postLink && (
                                  <button
                                    onClick={() =>
                                      handleCopy(o.postLink || "")
                                    }
                                    className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700"
                                  >
                                    Copy URL
                                  </button>
                                )}
                              </div>

                              <div className="flex justify-between gap-2">
                                <div className="flex-1">
                                  <div className="text-xs text-slate-400">
                                    Comment script (one per line)
                                  </div>
                                  <div className="text-slate-100 text-xs whitespace-pre-wrap max-h-32 overflow-auto border border-slate-800 rounded-lg p-2 bg-slate-950">
                                    {o.commentText}
                                  </div>
                                </div>
                                <button
                                  onClick={() =>
                                    handleCopy(o.commentText || "")
                                  }
                                  className="self-start text-[11px] px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700"
                                >
                                  Copy
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Delivery editor */}
                          <div className="border-t border-slate-800 pt-3 space-y-2">
                            <div className="flex justify-between items-center">
                              <span className="text-xs text-slate-400">
                                Delivery links / notes (visible to client)
                              </span>
                              <span className="text-[11px] text-slate-500">
                                Paste final Reddit URLs here
                              </span>
                            </div>
                            <textarea
                              rows={3}
                              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs"
                              value={
                                deliveryDrafts[o.id] ??
                                (o.delivery || "")
                              }
                              onChange={(e) =>
                                setDeliveryDrafts((prev) => ({
                                  ...prev,
                                  [o.id]: e.target.value,
                                }))
                              }
                            />
                            <div className="flex justify-end gap-2 text-xs">
                              <button
                                onClick={() => handleSaveDelivery(o)}
                                disabled={updatingOrderId === o.id}
                                className="px-3 py-1 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-60"
                              >
                                {updatingOrderId === o.id
                                  ? "Saving..."
                                  : "Save Notes"}
                              </button>
                              <button
                                onClick={() => handleMarkCompleted(o)}
                                disabled={updatingOrderId === o.id}
                                className="px-3 py-1 rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600 text-slate-950 font-semibold disabled:opacity-60"
                              >
                                {updatingOrderId === o.id
                                  ? "Updating..."
                                  : "Mark Completed"}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: PAYMENTS PANEL */}
            <div className="space-y-4">
              <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4 shadow-xl">
                <h2 className="text-lg font-semibold mb-2">Payments</h2>
                <p className="text-xs text-slate-400 mb-3">
                  Confirm payments to add balance to wallets.
                </p>

                {payments.length === 0 ? (
                  <div className="text-sm text-slate-400">
                    No payments yet.
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    {payments.slice(0, 12).map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-slate-950 border border-slate-800 p-3 space-y-1"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <div>
                            <div className="text-slate-200">
                              ${Number(p.amount || 0).toFixed(2)} ·{" "}
                              {p.method}
                            </div>
                            <div className="text-slate-400 text-[11px]">
                              {p.email || p.userId}
                            </div>
                            <div className="text-slate-500 text-[11px]">
                              {formatDate(p.createdAt)}
                            </div>
                          </div>
                          <div
                            className={`px-2 py-1 rounded-full uppercase text-[10px] ${
                              p.status === "confirmed"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : p.status === "failed"
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-orange-500/20 text-orange-300"
                            }`}
                          >
                            {p.status}
                          </div>
                        </div>

                        <div className="pt-2 flex gap-2 justify-end">
                          <button
                            onClick={() => handleMarkPaymentFailed(p)}
                            disabled={updatingPaymentId === p.id}
                            className="px-3 py-1 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-60"
                          >
                            {updatingPaymentId === p.id &&
                            p.status !== "confirmed"
                              ? "Updating..."
                              : "Mark Failed"}
                          </button>
                          <button
                            onClick={() => handleConfirmPayment(p)}
                            disabled={
                              updatingPaymentId === p.id ||
                              p.status === "confirmed"
                            }
                            className="px-3 py-1 rounded-full bg-gradient-to-r from-orange-400 via-orange-500 to-red-500 text-slate-950 font-semibold disabled:opacity-60"
                          >
                            {updatingPaymentId === p.id &&
                            p.status !== "confirmed"
                              ? "Saving..."
                              : p.status === "confirmed"
                              ? "Confirmed"
                              : "Confirm & Add Balance"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SERVICE RULE REMINDER */}
              <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4 text-xs">
                <h3 className="font-semibold text-slate-100 mb-1">
                  Service rules reminder
                </h3>
                <p className="text-slate-300 mb-1">
                  • Price: ${POST_PRICE} per post, ${COMMENT_PRICE} per comment.
                </p>
                <p className="text-slate-300 mb-1">
                  • No refunds if moderators remove posts or comments.
                </p>
                <p className="text-slate-400">
                  Clients are responsible for researching subreddit rules,
                  what’s allowed, and whether links or promotions are accepted
                  in that community.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
