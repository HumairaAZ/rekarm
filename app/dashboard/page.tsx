"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { User, onAuthStateChanged, signOut } from "firebase/auth";
import { auth, db } from "../../lib/firebase";
import {
  collection,
  addDoc,
  serverTimestamp,
  query,
  where,
  onSnapshot,
  DocumentData,
  doc,
  getDoc,
  setDoc,
  runTransaction,
} from "firebase/firestore";

const POST_PRICE = 10; // $10 per post
const COMMENT_PRICE = 5; // $5 per comment

// Auto gateways – replace with your real links
const PAYMENT_LINKS: Record<
  "heleket" | "maxelpay" | "cryptomus" | "wise",
  string
> = {
  heleket: "https://your-heleket-checkout-link-here",
  maxelpay: "https://your-maxelpay-checkout-link-here",
  cryptomus: "https://your-cryptomus-checkout-link-here",
  wise: "https://wise.com/pay/me/humairaa38",
};


// Manual crypto addresses – replace with your real wallets
type ManualNetwork = "BEP20" | "TRC20" | "ERC20" | "SOL";

const MANUAL_ADDRESSES: Record<ManualNetwork, string> = {
  BEP20: "0xYOUR_BEP20_ADDRESS_HERE",
  TRC20: "TXYOUR_TRC20_ADDRESS_HERE",
  ERC20: "0xYOUR_ERC20_ADDRESS_HERE",
  SOL: "YOUR_SOL_ADDRESS_HERE",
};

export default function DashboardPage() {
  const router = useRouter();

  // ───────────────────────────────────────────────
  // AUTH
  // ───────────────────────────────────────────────

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setUser(null);
        setAuthLoading(false);
        router.push("/");
        return;
      }

      setUser(firebaseUser);
      setAuthLoading(false);

      // ensure wallet doc exists
      const ref = doc(db, "users", firebaseUser.uid);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          email: firebaseUser.email,
          balance: 0,
          createdAt: serverTimestamp(),
        });
      }
    });

    return () => unsub();
  }, [router]);

  // ───────────────────────────────────────────────
  // STATE
  // ───────────────────────────────────────────────

  const [activeTab, setActiveTab] = useState<"order" | "wallet" | "orders">(
    "order"
  );

  const [userDoc, setUserDoc] = useState<any | null>(null);
  const [orders, setOrders] = useState<DocumentData[]>([]);
  const [payments, setPayments] = useState<DocumentData[]>([]);

  // order form
  const [serviceType, setServiceType] = useState<"post" | "comment">("post");
  const [postSubreddit, setPostSubreddit] = useState("");
  const [postTitle, setPostTitle] = useState("");
  const [postBody, setPostBody] = useState("");
  const [postFlair, setPostFlair] = useState("");

  const [commentPostLink, setCommentPostLink] = useState("");
  const [commentText, setCommentText] = useState("");

  const [loadingOrder, setLoadingOrder] = useState(false);
  const [orderSuccessMsg, setOrderSuccessMsg] = useState("");

  // add funds form
  const [fundAmount, setFundAmount] = useState(30);
  const [fundMethod, setFundMethod] = useState<
  "heleket" | "maxelpay" | "cryptomus" | "wise" | "manual"
>("heleket");

  const [manualNetwork, setManualNetwork] =
    useState<ManualNetwork>("BEP20");
  const [fundLoading, setFundLoading] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [lastPaymentUrl, setLastPaymentUrl] = useState<string | null>(null);


  // ───────────────────────────────────────────────
  // LIVE FIRESTORE SUBSCRIPTIONS
  // ───────────────────────────────────────────────

  useEffect(() => {
    if (!user) return;

    const userRef = doc(db, "users", user.uid);

    const unsubUser = onSnapshot(userRef, (snap) => {
      if (snap.exists()) setUserDoc({ id: snap.id, ...snap.data() });
    });

    const qOrders = query(
      collection(db, "orders"),
      where("userId", "==", user.uid)
    );
    const unsubOrders = onSnapshot(qOrders, (snap) => {
      const arr: any[] = [];
      snap.forEach((d) => arr.push({ id: d.id, ...d.data() }));
      arr.sort((a, b) => {
        const ta = a.createdAt?.seconds || 0;
        const tb = b.createdAt?.seconds || 0;
        return tb - ta;
      });
      setOrders(arr);
    });

    const qPay = query(
      collection(db, "payments"),
      where("userId", "==", user.uid)
    );
    const unsubPay = onSnapshot(qPay, (snap) => {
      const arr: any[] = [];
      snap.forEach((d) => arr.push({ id: d.id, ...d.data() }));
      arr.sort((a, b) => {
        const ta = a.createdAt?.seconds || 0;
        const tb = b.createdAt?.seconds || 0;
        return tb - ta;
      });
      setPayments(arr);
    });

    return () => {
      unsubUser();
      unsubOrders();
      unsubPay();
    };
  }, [user]);

  // ───────────────────────────────────────────────
  // ORDER COST CALC
  // ───────────────────────────────────────────────

  const getCommentQty = () => {
    if (!commentText.trim()) return 1;
    return commentText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0).length;
  };

  const qty = serviceType === "post" ? 1 : getCommentQty();
  const cost =
    qty * (serviceType === "post" ? POST_PRICE : COMMENT_PRICE);
  const balance = Number(userDoc?.balance || 0);
  const insufficient = balance < cost;

  // ───────────────────────────────────────────────
  // PLACE ORDER
  // ───────────────────────────────────────────────

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderSuccessMsg("");

    if (!user) return;

    if (serviceType === "post") {
      if (!postSubreddit.trim() || !postTitle.trim() || !postBody.trim()) {
        alert("Fill subreddit, title and body.");
        return;
      }
    } else {
      if (!commentPostLink.trim() || !commentText.trim()) {
        alert("Fill the post link and comment lines.");
        return;
      }
    }

    if (balance < cost) return;

    setLoadingOrder(true);

    try {
      await runTransaction(db, async (transaction) => {
        const ref = doc(db, "users", user.uid);
        const snap = await transaction.get(ref);

        if (!snap.exists()) throw new Error("Wallet missing.");

        const bal = Number(snap.data().balance || 0);
        if (bal < cost) throw new Error("Insufficient funds.");

        transaction.update(ref, { balance: bal - cost });

        const oRef = collection(db, "orders");
        const newRef = doc(oRef);

        const base: any = {
          userId: user.uid,
          email: user.email,
          serviceType,
          quantity: qty,
          cost,
          status: "pending",
          createdAt: serverTimestamp(),
        };

        if (serviceType === "post") {
          base.subreddit = postSubreddit.trim();
          base.postTitle = postTitle.trim();
          base.postBody = postBody.trim();
          base.postFlair = postFlair.trim() || null;
        } else {
          base.postLink = commentPostLink.trim();
          base.commentText = commentText.trim();
        }

        transaction.set(newRef, base);
      });

      setPostSubreddit("");
      setPostTitle("");
      setPostBody("");
      setPostFlair("");
      setCommentPostLink("");
      setCommentText("");

      setOrderSuccessMsg("Order placed successfully.");
      setActiveTab("orders");
    } catch (err: any) {
      console.error(err);
      alert(err.message);
    }

    setLoadingOrder(false);
  };

  // ───────────────────────────────────────────────
  // ADD FUNDS
  // ───────────────────────────────────────────────

  const handleAddFunds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (fundAmount <= 0) {
      alert("Enter a valid amount.");
      return;
    }
    if (fundMethod === "manual" && !manualNetwork) {
      alert("Select a network.");
      return;
    }

    setFundLoading(true);
    setPaymentMessage("");

    try {
      const paymentRef = await addDoc(collection(db, "payments"), {
        userId: user.uid,
        email: user.email,
        amount: fundAmount,
        method: fundMethod,
        network: fundMethod === "manual" ? manualNetwork : null,
        status: "pending",
        createdAt: serverTimestamp(),
      });

      if (fundMethod === "manual") {
        const addr = MANUAL_ADDRESSES[manualNetwork];
        setPaymentMessage(
          `Thank your payment. After network confirmation we will approve it from admin and your ReKarm wallet will update.`
        );
      } else {
       const baseLink = PAYMENT_LINKS[fundMethod];
if (baseLink) {
  let payUrl = baseLink;

  // Wise uses a fixed pay link – no extra query params
  if (fundMethod !== "wise") {
    payUrl = `${baseLink}?amount=${encodeURIComponent(
      fundAmount
    )}&payment_id=${encodeURIComponent(paymentRef.id)}`;
  }

  setLastPaymentUrl(payUrl);
  setPaymentMessage(
    "Redirecting you to secure checkout… If it doesn’t open automatically, tap the button below."
  );

  // Try auto-redirect. Mobile often blocks window.open, so we use location.href there.
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(
    navigator.userAgent || ""
  );

  if (isMobile) {
    window.location.href = payUrl;
  } else {
    window.open(payUrl, "_blank");
  }
} else {
  alert("Payment created, but no gateway link configured.");
}

      }
    } catch (err) {
      console.error(err);
      alert("Error creating payment request.");
    }

    setFundLoading(false);
  };

  // ───────────────────────────────────────────────
  // AUTH LOADING
  // ───────────────────────────────────────────────

  if (authLoading)
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center text-sm">
        Loading dashboard…
      </div>
    );

  if (!user) return null;

  // ───────────────────────────────────────────────
  // UI
  // ───────────────────────────────────────────────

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
              <div className="font-semibold text-lg">ReKarm</div>
              <div className="text-xs text-slate-400">
                Reddit post & comment service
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

      {/* MAIN */}
      <main className="flex-1">
        <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
          {/* HEADER ROW */}
          <div className="flex flex-col sm:flex-row justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold">Dashboard</h1>
              <p className="text-slate-400 text-sm">
                Buy Reddit posts & comments from aged high-karma accounts.
              </p>
            </div>

            {/* WALLET CARD */}
            <div className="rounded-2xl border border-orange-400/70 bg-gradient-to-br from-orange-500/25 via-red-500/25 to-rose-500/25 px-6 py-3 shadow-[0_0_30px_rgba(248,113,113,0.35)] min-w-[190px] text-right">
              <div className="text-xs text-orange-50/90">Wallet Balance</div>
              <div className="text-3xl font-bold text-orange-50">
                ${balance.toFixed(2)}
              </div>

              <div className="text-[11px] text-orange-50/70 mt-1">
                Posts ${POST_PRICE} · Comments ${COMMENT_PRICE}
              </div>

              <div className="text-[10px] text-orange-200 mt-2">
                🔥 Only 4 posting slots left today
                <br />
                ⏳ Comment queue 60% full
              </div>
            </div>
          </div>

          {/* TABS */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/95 p-5 shadow-xl">
            <div className="flex gap-3 mb-6">
              {["order", "wallet", "orders"].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab as any)}
                  className={`px-4 py-1.5 rounded-full text-sm border transition ${
                    activeTab === tab
                      ? "bg-orange-500 text-slate-900 border-orange-400 shadow-[0_0_12px_rgba(249,115,22,0.8)] font-semibold"
                      : "bg-slate-900 text-slate-200 border-slate-700 hover:border-slate-600"
                  }`}
                >
                  {tab === "order"
                    ? "New Order"
                    : tab === "wallet"
                    ? "Add Funds"
                    : "Your Orders"}
                </button>
              ))}
            </div>

            {/* ORDER TAB */}
            {activeTab === "order" && (
              <div className="space-y-5 text-sm">
                {orderSuccessMsg && (
                  <div className="px-4 py-3 rounded-lg bg-emerald-600/15 border border-emerald-600 text-emerald-200">
                    {orderSuccessMsg}
                  </div>
                )}

                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-lg font-semibold mb-1">
                      Create Reddit Order
                    </h3>
                    <p className="text-slate-400 text-sm">
                      Choose type, fill the details, and submit.
                    </p>
                  </div>

                  <div className="flex bg-slate-800 p-1 rounded-full border border-slate-700">
                    <button
                      onClick={() => setServiceType("post")}
                      className={`px-4 py-1 rounded-full transition ${
                        serviceType === "post"
                          ? "bg-orange-500 text-slate-900 font-semibold shadow"
                          : "text-slate-200"
                      }`}
                    >
                      Post
                    </button>
                    <button
                      onClick={() => setServiceType("comment")}
                      className={`px-4 py-1 rounded-full transition ${
                        serviceType === "comment"
                          ? "bg-rose-500 text-slate-900 font-semibold shadow"
                          : "text-slate-200"
                      }`}
                    >
                      Comments
                    </button>
                  </div>
                </div>

                <form onSubmit={handlePlaceOrder} className="space-y-4">
                  {serviceType === "post" && (
                    <>
                      <div>
                        <label className="text-sm font-medium">
                          Subreddit (no r/)
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          placeholder="AskReddit"
                          value={postSubreddit}
                          onChange={(e) => setPostSubreddit(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Post Title
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          value={postTitle}
                          onChange={(e) => setPostTitle(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Post Body
                        </label>
                        <textarea
                          rows={5}
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          value={postBody}
                          onChange={(e) => setPostBody(e.target.value)}
                        ></textarea>
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Flair (optional)
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          value={postFlair}
                          onChange={(e) => setPostFlair(e.target.value)}
                        />
                      </div>
                    </>
                  )}

                  {serviceType === "comment" && (
                    <>
                      <div>
                        <label className="text-sm font-medium">
                          Reddit Post Link
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-rose-400"
                          placeholder="https://reddit.com/r/..."
                          value={commentPostLink}
                          onChange={(e) => setCommentPostLink(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Comment Lines (one per line)
                        </label>
                        <textarea
                          rows={5}
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-rose-400"
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                        ></textarea>
                      </div>
                    </>
                  )}

                  <div className="rounded-xl bg-slate-950 border border-slate-700 p-4 space-y-3">
                    <div className="flex justify-between items-center">
                      <div className="text-sm">
                        <div>
                          Quantity:{" "}
                          <span className="font-semibold">{qty}</span>
                        </div>
                        <div>
                          Cost:{" "}
                          <span className="font-semibold text-orange-300">
                            ${cost}
                          </span>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loadingOrder || insufficient}
                        className={`px-6 py-2 rounded-full font-semibold transition ${
                          insufficient
                            ? "bg-slate-700 text-slate-400 cursor-not-allowed"
                            : "bg-gradient-to-r from-orange-400 via-orange-500 to-red-500 text-slate-900 shadow hover:brightness-110 active:scale-95"
                        }`}
                      >
                        {insufficient
                          ? "Insufficient Funds"
                          : loadingOrder
                          ? "Placing..."
                          : "Place Order"}
                      </button>
                    </div>

                    {/* IMPORTANT REFUND POLICY */}
                    <div className="mt-1 px-3 py-3 rounded-lg bg-rose-950 border border-rose-500/80 text-[11px] text-rose-100 font-medium space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs">⚠</span>
                        <span className="uppercase tracking-wide">
                          IMPORTANT – NO REFUNDS
                        </span>
                      </div>
                      <p>
                        We do{" "}
                        <span className="font-bold underline">not</span> issue
                        refunds if your post or comments are removed by Reddit
                        moderators or filtered by the site.
                      </p>
                      <p>
                        It is <span className="font-semibold">your job</span> to
                        understand each subreddit’s rules: what is allowed,
                        what is not, whether links are allowed, how strict they
                        are about promotions, self-promo, products, services,
                        etc.
                      </p>
                      <p>
                        Examples that may trigger removal or flags: comments
                        with links, comments on very old posts, heavy
                        promotions, spammy patterns, or anything that breaks
                        that community’s rules.
                      </p>
                      <p className="font-semibold">
                        By placing an order, you agree that{" "}
                        <span className="underline">
                          we don’t make refunds
                        </span>{" "}
                        for moderator removals or Reddit’s automated filters.
                      </p>
                    </div>
                  </div>
                </form>
              </div>
            )}

            {/* WALLET TAB */}
            {activeTab === "wallet" && (
              <div className="space-y-4 text-sm">
                <h3 className="text-lg font-semibold">Add Funds</h3>
                <p className="text-slate-400">
                  Use Heleket, MaxelPay, Cryptomus or send crypto directly.
                  
                </p>

                <form onSubmit={handleAddFunds} className="space-y-4">
                  <div>
                    <label className="text-sm font-medium">Amount</label>
                    <input
                      type="number"
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                      value={fundAmount}
                      onChange={(e) => setFundAmount(Number(e.target.value))}
                    />
                  </div>

                  <div>
                    <label className="text-sm font-medium">
                      Payment Method
                    </label>
                    <select
  className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
  value={fundMethod}
  onChange={(e) => setFundMethod(e.target.value as any)}
>
  <option value="heleket">Heleket (auto)</option>
  <option value="maxelpay">MaxelPay (auto)</option>
  <option value="cryptomus">Cryptomus (auto)</option>
  <option value="wise">Wise (manual card/bank via Wise)</option>
  <option value="manual">
    Manual crypto transfer (you send, we approve)
  </option>
</select>

                  </div>

                  {fundMethod === "manual" && (
                    <div className="rounded-xl bg-slate-950 border border-slate-700 p-4 space-y-3">
                      <div className="flex justify-between gap-3 items-center">
                        <div>
                          <div className="text-sm font-semibold">
                            Manual crypto transfer
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1">
                            Choose a network, send funds to the address shown,
                            then we approve the payment from admin.
                          </div>
                        </div>
                        <select
                          className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                          value={manualNetwork}
                          onChange={(e) =>
                            setManualNetwork(
                              e.target.value as ManualNetwork
                            )
                          }
                        >
                          <option value="BEP20">BEP20</option>
                          <option value="TRC20">TRC20</option>
                          <option value="ERC20">ERC20</option>
                          <option value="SOL">SOL</option>
                        </select>
                      </div>

                      <div className="text-[11px] text-slate-300">
                        Selected network:{" "}
                        <span className="font-semibold">
                          {manualNetwork}
                        </span>
                      </div>

                      <div className="mt-1">
                        <div className="text-[11px] text-slate-400 mb-1">
                          Send funds to this address:
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 text-[11px] break-all bg-slate-900 border border-slate-700 rounded-md px-2 py-1">
                            {MANUAL_ADDRESSES[manualNetwork]}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              navigator.clipboard.writeText(
                                MANUAL_ADDRESSES[manualNetwork]
                              )
                            }
                            className="px-3 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-[11px]"
                          >
                            Copy
                          </button>
                        </div>
                      </div>

                      <div className="text-[11px] text-amber-300 mt-1">
                        Make sure you send the correct network and amount.
                        Wrong network = lost funds.
                      </div>
                    </div>
                  )}

                  {paymentMessage && (
                    <div className="w-full p-3 rounded-lg bg-emerald-700/15 border border-emerald-500 text-emerald-200 text-[13px]">
                      {paymentMessage}
                    </div>
                  )}
                   {lastPaymentUrl && (
  <div className="mt-2">
    <a
      href={lastPaymentUrl}
      target="_blank"
      className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 border border-slate-600"
    >
      Open payment page
    </a>
  </div>
)}

                  <button
                    type="submit"
                    disabled={fundLoading}
                    className="w-full py-2 rounded-full bg-gradient-to-r from-orange-400 via-orange-500 to-red-500 text-slate-900 font-semibold shadow hover:brightness-110 active:scale-95 transition disabled:opacity-70"
                  >
                    {fundLoading
                      ? "Processing..."
                      : fundMethod === "manual"
                      ? "I SENT PAYMENT ALREADY"
                      : "Add Funds"}
                  </button>
                </form>
              </div>
            )}

            {/* ORDERS TAB */}
            {activeTab === "orders" && (
              <div className="space-y-3 text-sm">
                <h3 className="text-lg font-semibold">Your Orders</h3>

                {orders.length === 0 && (
                  <div className="text-slate-400">No orders yet.</div>
                )}

                {orders.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-1"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        {o.serviceType === "post" ? (
                          <>
                            <div className="font-semibold">
                              Reddit Post in r/{o.subreddit}
                            </div>
                            <div className="text-slate-300">
                              {o.postTitle}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-semibold">
                              Reddit Comments
                            </div>
                            <a
                              href={o.postLink}
                              target="_blank"
                              className="text-orange-300 underline"
                            >
                              Target Thread
                            </a>
                          </>
                        )}
                        <div className="text-slate-400 text-xs">
                          Qty: {o.quantity} — ${o.cost}
                        </div>
                      </div>

                      <div
                        className={`px-3 py-1 rounded-full text-xs uppercase ${
                          o.status === "completed"
                            ? "bg-emerald-600/20 text-emerald-300"
                            : "bg-orange-500/20 text-orange-300"
                        }`}
                      >
                        {o.status}
                      </div>
                    </div>

                    {o.delivery && (
                      <div className="border-t border-slate-800 pt-2 mt-2 text-slate-300 whitespace-pre-wrap">
                        {o.delivery}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* CONTACT CARD */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/95 p-4 mt-6">
            <h3 className="font-semibold text-base">Need help?</h3>
            <p className="text-slate-300 text-sm mt-1">
              Want us to write posts, craft comments, or handle Reddit
              marketing? Contact the developer directly:
            </p>

            <div className="flex items-center gap-2 mt-3">
              <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-orange-400 via-red-500 to-rose-500 flex items-center justify-center text-slate-900 font-bold text-sm">
                TG
              </div>
              <a
                href="https://t.me/damselincrypto"
                target="_blank"
                className="text-orange-300 underline font-semibold"
              >
                @damselincrypto
              </a>
            </div>

            <p className="text-[11px] text-slate-500 mt-2">
              Fast replies · Custom scripts · Reddit growth service
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

