"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { auth, db } from "../../lib/firebase";
import { onAuthStateChanged, User, signOut } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";

type OrderDoc = {
  id: string;
  userId: string;
  email?: string | null;
  serviceType: "post" | "comment" | "post_removal";
  quantity: number;
  cost: number;
  status: "pending" | "completed" | "cancelled";
  createdAt?: any;
  subreddit?: string;
  postTitle?: string;
  postBody?: string;
  postFlair?: string | null;
  postLink?: string;
  commentText?: string;

  delivery?: string; // admin writes links or removal confirmation here
  completedAt?: any;

  cancelledAt?: any;
  cancelReason?: string;
  refunded?: boolean;
  refundedAmount?: number;
};

const ADMIN_UIDS = ["DMu9Q7oIEZUbCyUGlJgdmMpbpWa2"]; // your UID

function formatDate(ts: any) {
  try {
    const d = ts?.toDate?.() ?? null;
    if (!d) return "";
    return d.toLocaleString();
  } catch {
    return "";
  }
}

export default function AdminPage() {
  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // orders
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [tab, setTab] = useState<"pending" | "completed" | "all">("pending");

  // delivery submit
  const [deliveryText, setDeliveryText] = useState<Record<string, string>>({});

  // cancel modal state
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelOrder, setCancelOrder] = useState<OrderDoc | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRefund, setCancelRefund] = useState(false);
  const [savingCancel, setSavingCancel] = useState(false);

  // general saving
  const [savingComplete, setSavingComplete] = useState<Record<string, boolean>>(
    {}
  );

  // Auth + Admin guard
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (!u) {
        setUser(null);
        setAuthLoading(false);
        router.push("/");
        return;
      }

      // only allow admin UID(s)
      if (!ADMIN_UIDS.includes(u.uid)) {
        setUser(u);
        setAuthLoading(false);
        router.push("/dashboard");
        return;
      }

      setUser(u);
      setAuthLoading(false);
    });

    return () => unsub();
  }, [router]);

  // Subscribe orders
  useEffect(() => {
    if (!user) return;
    if (!ADMIN_UIDS.includes(user.uid)) return;

    const q = query(collection(db, "orders"), orderBy("createdAt", "desc"));

    const unsub = onSnapshot(q, (snap) => {
      const arr: any[] = [];
      snap.forEach((d) => arr.push({ id: d.id, ...d.data() }));
      setOrders(arr as OrderDoc[]);
    });

    return () => unsub();
  }, [user]);

  const filtered = useMemo(() => {
    if (tab === "all") return orders;
    return orders.filter((o) => o.status === tab);
  }, [orders, tab]);

  const totalRevenue = useMemo(() => {
    // revenue = completed, not cancelled
    return orders
      .filter((o) => o.status === "completed")
      .reduce((sum, o) => sum + Number(o.cost || 0), 0);
  }, [orders]);

  const pendingCount = useMemo(
    () => orders.filter((o) => o.status === "pending").length,
    [orders]
  );

  // Copy helper
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  };

  const openCancel = (o: OrderDoc) => {
    setCancelOrder(o);
    setCancelReason(
      o.serviceType === "post_removal" ? "Removal unsuccessful" : ""
    );
    setCancelRefund(o.serviceType === "post_removal");
    setCancelOpen(true);
  };

  const doCancel = async () => {
    if (!cancelOrder) return;
    if (!user) return;

    setSavingCancel(true);

    try {
      const orderRef = doc(db, "orders", cancelOrder.id);

      await runTransaction(db, async (tx) => {
        const oSnap = await tx.get(orderRef);
        if (!oSnap.exists()) throw new Error("Order not found.");
        const oData = oSnap.data() as any;

        if (oData.status !== "pending") {
          throw new Error("Only pending orders can be cancelled.");
        }

        // Unsuccessful Reddit Post Removal orders are always fully refunded.
        const shouldRefund =
          oData.serviceType === "post_removal" || cancelRefund;
        const refundAmount = Number(oData.cost || 0);

        // Read the wallet before writing, as required by Firestore transactions.
        let userRef: any = null;
        let userSnap: any = null;

        if (shouldRefund) {
          if (!oData.userId) {
            throw new Error("Customer account is missing; refund was not processed.");
          }

          userRef = doc(db, "users", oData.userId);
          userSnap = await tx.get(userRef);

          if (!userSnap.exists()) {
            throw new Error("Customer wallet not found; refund was not processed.");
          }
        }

        tx.update(orderRef, {
          status: "cancelled",
          cancelledAt: serverTimestamp(),
          cancelReason: cancelReason.trim() || "Cancelled by admin",
          refunded: shouldRefund,
          refundedAmount: shouldRefund ? refundAmount : 0,
        });

        if (shouldRefund && userRef && userSnap?.exists()) {
          const current = Number(userSnap.data()?.balance || 0);
          tx.update(userRef, { balance: current + refundAmount });
        }
      });

      setCancelOpen(false);
      setCancelOrder(null);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || "Failed to cancel.");
    } finally {
      setSavingCancel(false);
    }
  };

  const markCompleted = async (o: OrderDoc) => {
    const links = (deliveryText[o.id] || "").trim();
    if (!links) {
      alert(
        o.serviceType === "post_removal"
          ? "Add confirmation or proof that the Reddit post was removed."
          : "Paste the delivered post/comment link(s) first."
      );
      return;
    }

    setSavingComplete((p) => ({ ...p, [o.id]: true }));

    try {
      const ref = doc(db, "orders", o.id);
      await updateDoc(ref, {
        status: "completed",
        delivery: links,
        completedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
      alert("Failed to complete order.");
    } finally {
      setSavingComplete((p) => ({ ...p, [o.id]: false }));
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center text-sm">
        Loading admin…
      </div>
    );
  }

  // if not admin, they get redirected; show nothing
  if (!user || !ADMIN_UIDS.includes(user.uid)) return null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-gradient-to-br from-orange-400 via-red-500 to-rose-500 flex items-center justify-center font-bold text-slate-950 text-lg">
              R
            </div>
            <div>
              <div className="font-semibold text-lg">ReKarm Admin</div>
              <div className="text-xs text-slate-400">
                Pending: {pendingCount} · Revenue: ${totalRevenue.toFixed(2)}
              </div>
            </div>
          </div>

          <button
            onClick={async () => {
              await signOut(auth);
              router.push("/");
            }}
            className="px-4 py-1.5 text-sm rounded-full border border-slate-600 bg-slate-900 hover:border-rose-400 hover:text-rose-200 transition"
          >
            Logout
          </button>
        </div>
      </header>

      {/* Main */}
      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        {/* Tabs */}
        <div className="flex gap-3">
          {[
            { k: "pending", label: "Pending" },
            { k: "completed", label: "Completed" },
            { k: "all", label: "All" },
          ].map((t) => (
            <button
              key={t.k}
              onClick={() => setTab(t.k as any)}
              className={`px-4 py-1.5 rounded-full text-sm border transition ${
                tab === t.k
                  ? "bg-orange-500 text-slate-900 border-orange-400 shadow-[0_0_12px_rgba(249,115,22,0.8)] font-semibold"
                  : "bg-slate-900 text-slate-200 border-slate-700 hover:border-slate-600"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Orders */}
        <div className="space-y-4">
          {filtered.length === 0 && (
            <div className="text-slate-400 text-sm">
              No orders in this view.
            </div>
          )}

          {filtered.map((o) => (
            <div
              key={o.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/95 p-5 shadow-xl"
            >
              <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="font-semibold text-base">
                      {o.serviceType === "post"
                        ? `Post: r/${o.subreddit || ""}`
                        : o.serviceType === "post_removal"
                        ? "Reddit Post Removal"
                        : "Comments"}
                    </div>

                    <span
                      className={`px-3 py-1 rounded-full text-[11px] uppercase ${
                        o.status === "completed"
                          ? "bg-emerald-600/20 text-emerald-300"
                          : o.status === "cancelled"
                          ? "bg-slate-700/40 text-slate-300"
                          : "bg-orange-500/20 text-orange-300"
                      }`}
                    >
                      {o.status}
                    </span>
                  </div>

                  <div className="text-slate-300 text-sm">
                    {o.email || o.userId}
                  </div>

                  <div className="text-slate-400 text-xs">
                    Qty: {o.quantity} · Cost: ${Number(o.cost || 0).toFixed(2)}
                    {o.createdAt ? ` · ${formatDate(o.createdAt)}` : ""}
                  </div>

                  {o.status === "cancelled" && (
                    <div className="mt-2 text-[12px] text-slate-200 bg-slate-800/60 border border-slate-700 rounded-xl p-3">
                      <div className="font-semibold">Cancelled</div>
                      <div className="text-slate-300">
                        Reason: {o.cancelReason || "—"}
                      </div>
                      <div className="text-slate-400">
                        Refund: {o.refunded ? "Yes" : "No"}
                        {o.refunded
                          ? ` ($${Number(o.refundedAmount || 0).toFixed(2)})`
                          : ""}
                      </div>
                    </div>
                  )}
                </div>

                {/* Actions */}
                {o.status === "pending" && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => openCancel(o)}
                      className="px-4 py-2 rounded-full text-sm font-semibold border border-slate-600 bg-slate-900 hover:border-rose-400 hover:text-rose-200 transition"
                    >
                      {o.serviceType === "post_removal"
                        ? "Mark Unsuccessful & Refund"
                        : "Cancel"}
                    </button>
                  </div>
                )}
              </div>

              {/* Details + Copy */}
              <div className="mt-4 grid md:grid-cols-2 gap-4">
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3">
                  <div className="font-semibold text-sm">Order details</div>

                  {o.serviceType === "post" ? (
                    <>
                      <FieldRow label="Subreddit" value={`r/${o.subreddit || ""}`} />
                      <FieldRow label="Title" value={o.postTitle || ""} />
                      <FieldRow label="Body" value={o.postBody || ""} />
                      <FieldRow label="Flair" value={o.postFlair || ""} />
                      <CopyButton
                        label="Copy post content"
                        text={[
                          `Subreddit: r/${o.subreddit || ""}`,
                          `Title: ${o.postTitle || ""}`,
                          `Body:\n${o.postBody || ""}`,
                          o.postFlair ? `Flair: ${o.postFlair}` : "",
                        ]
                          .filter(Boolean)
                          .join("\n\n")}
                        copyText={copyText}
                      />
                    </>
                  ) : o.serviceType === "post_removal" ? (
                    <>
                      <FieldRow
                        label="Reddit post to remove"
                        value={o.postLink || ""}
                      />
                      {o.postLink && (
                        <a
                          href={o.postLink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-orange-300 underline text-sm"
                        >
                          Open target Reddit post
                        </a>
                      )}
                      <div className="text-xs text-emerald-200">
                        $800 flat rate · Full refund if unsuccessful
                      </div>
                    </>
                  ) : (
                    <>
                      <FieldRow label="Post link" value={o.postLink || ""} />
                      <FieldRow
                        label="Comment lines"
                        value={o.commentText || ""}
                        multiline
                      />
                      <CopyButton
                        label="Copy comment lines"
                        text={o.commentText || ""}
                        copyText={copyText}
                      />
                    </>
                  )}
                </div>

                <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3">
                  <div className="font-semibold text-sm">
                    {o.serviceType === "post_removal"
                      ? "Removal confirmation / proof"
                      : "Delivery (paste delivered links)"}
                  </div>

                  <textarea
                    rows={6}
                    value={deliveryText[o.id] ?? (o.delivery || "")}
                    onChange={(e) =>
                      setDeliveryText((p) => ({ ...p, [o.id]: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400 text-sm"
                    placeholder={
                      o.serviceType === "post_removal"
                        ? "Add confirmation or proof that the Reddit post was removed."
                        : "Paste the delivered post link and/or comment link(s).\nOne per line is fine."
                    }
                    disabled={o.status !== "pending"}
                  />

                  {o.status === "pending" ? (
                    <button
                      onClick={() => markCompleted(o)}
                      disabled={!!savingComplete[o.id]}
                      className="w-full py-2 rounded-full bg-gradient-to-r from-orange-400 via-orange-500 to-red-500 text-slate-900 font-semibold shadow hover:brightness-110 active:scale-95 transition disabled:opacity-70"
                    >
                      {savingComplete[o.id] ? "Saving..." : "Mark Completed"}
                    </button>
                  ) : (
                    <div className="text-xs text-slate-400">
                      {o.delivery
                        ? o.serviceType === "post_removal"
                          ? "Removal confirmation is saved and visible to the buyer."
                          : "Buyer can see the delivered links."
                        : "No delivery text saved."}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </main>

      {/* Cancel Modal */}
      {cancelOpen && cancelOrder && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-950 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-lg font-semibold">
                  {cancelOrder.serviceType === "post_removal"
                    ? "Mark Removal Unsuccessful"
                    : "Cancel order"}
                </div>
                <div className="text-sm text-slate-400">
                  This will move the order to{" "}
                  <span className="font-semibold">cancelled</span>.
                </div>
              </div>

              <button
                onClick={() => setCancelOpen(false)}
                className="px-3 py-1 rounded-full border border-slate-700 bg-slate-900 text-slate-200 text-sm"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="text-sm text-slate-300">
                Order:{" "}
                <span className="font-semibold">
                  {cancelOrder.serviceType === "post"
                    ? `Post r/${cancelOrder.subreddit || ""}`
                    : cancelOrder.serviceType === "post_removal"
                    ? "Reddit Post Removal"
                    : "Comments"}
                </span>{" "}
                · ${Number(cancelOrder.cost || 0).toFixed(2)}
              </div>

              <div>
                <label className="text-sm font-medium">Cancel reason</label>
                <textarea
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-rose-400 text-sm"
                  placeholder="Example: Not deliverable / wrong subreddit / spam risk / user requested cancel"
                />
              </div>

              {cancelOrder.serviceType === "post_removal" ? (
                <div className="rounded-lg border border-emerald-700 bg-emerald-950/50 p-3 text-sm text-emerald-200">
                  The full ${Number(cancelOrder.cost || 0).toFixed(2)} will
                  automatically be refunded to the customer’s wallet when this
                  order is marked unsuccessful.
                </div>
              ) : (
                <label className="flex items-center gap-2 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={cancelRefund}
                    onChange={(e) => setCancelRefund(e.target.checked)}
                  />
                  Refund wallet automatically (+${Number(cancelOrder.cost || 0).toFixed(2)})
                </label>
              )}

              <div className="flex gap-2 mt-4">
                <button
                  onClick={doCancel}
                  disabled={savingCancel}
                  className="flex-1 py-2 rounded-full bg-rose-500 text-slate-950 font-semibold hover:brightness-110 active:scale-95 transition disabled:opacity-70"
                >
                  {savingCancel
                    ? "Cancelling..."
                    : cancelOrder.serviceType === "post_removal"
                    ? "Mark Unsuccessful & Refund"
                    : "Confirm Cancel"}
                </button>

                <button
                  onClick={() => setCancelOpen(false)}
                  className="flex-1 py-2 rounded-full border border-slate-700 bg-slate-900 text-slate-200 font-semibold hover:border-slate-600 transition"
                >
                  Keep Order
                </button>
              </div>

              <div className="text-[11px] text-slate-500 mt-2">
                {cancelOrder.serviceType === "post_removal"
                  ? "Marking this order unsuccessful automatically returns the full amount to the customer’s wallet."
                  : "Tip: If you cancel without refund, the wallet stays deducted."}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FieldRow({
  label,
  value,
  multiline,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  return (
    <div>
      <div className="text-[11px] text-slate-400">{label}</div>
      <div
        className={`text-sm text-slate-100 ${
          multiline ? "whitespace-pre-wrap" : "truncate"
        }`}
      >
        {value || <span className="text-slate-500">—</span>}
      </div>
    </div>
  );
}

function CopyButton({
  label,
  text,
  copyText,
}: {
  label: string;
  text: string;
  copyText: (t: string) => Promise<boolean>;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex items-center justify-between gap-3 pt-2">
      <div className="text-xs text-slate-400">{label}</div>
      <button
        type="button"
        onClick={async () => {
          const ok = await copyText(text || "");
          setCopied(ok);
          setTimeout(() => setCopied(false), 1200);
        }}
        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
          copied
            ? "border-emerald-500 bg-emerald-500/15 text-emerald-200"
            : "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600"
        }`}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
