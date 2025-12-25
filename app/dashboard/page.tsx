"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import React from "react";

import { auth, db } from "../../lib/firebase";
import {
  User,
  onAuthStateChanged,
  signOut,
} from "firebase/auth";
import {
  collection,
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

const POST_PRICE = 10; // $ per post
const COMMENT_PRICE = 5; // $ per comment

// adjust these vote prices as you like
const POST_UPVOTE_PRICE = 0.25; // $ per post upvote
const POST_DOWNVOTE_PRICE = 0.25; // $ per post downvote
const COMMENT_UPVOTE_PRICE = 0.20; // $ per comment upvote
const COMMENT_DOWNVOTE_PRICE = 0.20; // $ per comment downvote

type FundMethod = "cryptomus" | "heleket";

type ServiceType =
  | "post"
  | "comment"
  | "post_upvotes"
  | "post_downvotes"
  | "comment_upvotes"
  | "comment_downvotes";

const serviceLabels: Record<ServiceType, string> = {
  post: "Post",
  comment: "Comments",
  post_upvotes: "Post upvotes",
  post_downvotes: "Post downvotes",
  comment_upvotes: "Comment upvotes",
  comment_downvotes: "Comment downvotes",
};

export default function DashboardPage() {
  const router = useRouter();

  // auth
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

  // user profile + live data
  const [userDoc, setUserDoc] = useState<any | null>(null);
  const [orders, setOrders] = useState<DocumentData[]>([]);
  const [payments, setPayments] = useState<DocumentData[]>([]);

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

  // tabs
  const [activeTab, setActiveTab] = useState<
    "order" | "wallet" | "orders" | "services"
  >("order");

  // order form
  const [serviceType, setServiceType] = useState<ServiceType>("post");

  // content services
  const [postSubreddit, setPostSubreddit] = useState("");
  const [postTitle, setPostTitle] = useState("");
  const [postBody, setPostBody] = useState("");
  const [postFlair, setPostFlair] = useState("");

  const [commentPostLink, setCommentPostLink] = useState("");
  const [commentText, setCommentText] = useState("");

  // vote services
  const [voteLink, setVoteLink] = useState("");
  const [voteQuantity, setVoteQuantity] = useState<number>(50);

  const [loadingOrder, setLoadingOrder] = useState(false);
  const [orderSuccessMsg, setOrderSuccessMsg] = useState("");

  // wallet
  const [fundAmount, setFundAmount] = useState<number>(30);
  const [fundMethod, setFundMethod] = useState<FundMethod>("cryptomus");
  const [fundLoading, setFundLoading] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [lastPaymentUrl, setLastPaymentUrl] = useState<string | null>(null);

  // helpers
  const getCommentQty = () => {
    if (!commentText.trim()) return 1;
    return commentText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0).length;
  };

  const isVoteService =
    serviceType === "post_upvotes" ||
    serviceType === "post_downvotes" ||
    serviceType === "comment_upvotes" ||
    serviceType === "comment_downvotes";

  const quantity =
    serviceType === "post"
      ? 1
      : serviceType === "comment"
      ? getCommentQty()
      : voteQuantity || 0;

  const unitPrice = (() => {
    switch (serviceType) {
      case "post":
        return POST_PRICE;
      case "comment":
        return COMMENT_PRICE;
      case "post_upvotes":
        return POST_UPVOTE_PRICE;
      case "post_downvotes":
        return POST_DOWNVOTE_PRICE;
      case "comment_upvotes":
        return COMMENT_UPVOTE_PRICE;
      case "comment_downvotes":
        return COMMENT_DOWNVOTE_PRICE;
      default:
        return 0;
    }
  })();

  const cost = quantity * unitPrice;
  const balance = Number(userDoc?.balance || 0);
  const insufficient = balance < cost;

  // place order
  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderSuccessMsg("");

    if (!user) return;

    if (serviceType === "post") {
      if (!postSubreddit.trim() || !postTitle.trim() || !postBody.trim()) {
        alert("Fill subreddit, title and body.");
        return;
      }
    } else if (serviceType === "comment") {
      if (!commentPostLink.trim() || !commentText.trim()) {
        alert("Fill the post link and comment lines.");
        return;
      }
    } else {
      // vote services
      if (!voteLink.trim() || !voteQuantity || voteQuantity <= 0) {
        alert("Fill the target link and quantity.");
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
          quantity,
          unitPrice,
          cost,
          status: "pending",
          createdAt: serverTimestamp(),
        };

        if (serviceType === "post") {
          base.subreddit = postSubreddit.trim();
          base.postTitle = postTitle.trim();
          base.postBody = postBody.trim();
          base.postFlair = postFlair.trim() || null;
        } else if (serviceType === "comment") {
          base.postLink = commentPostLink.trim();
          base.commentText = commentText.trim();
        } else {
          base.voteLink = voteLink.trim();
          base.voteQuantity = voteQuantity;
          base.voteTargetType =
            serviceType === "post_upvotes" || serviceType === "post_downvotes"
              ? "post"
              : "comment";
          base.voteDirection =
            serviceType === "post_upvotes" || serviceType === "comment_upvotes"
              ? "up"
              : "down";
        }

        transaction.set(newRef, base);
      });

      setPostSubreddit("");
      setPostTitle("");
      setPostBody("");
      setPostFlair("");
      setCommentPostLink("");
      setCommentText("");
      setVoteLink("");
      setVoteQuantity(50);

      setOrderSuccessMsg("Order placed successfully.");
      setActiveTab("orders");
    } catch (err: any) {
      console.error(err);
      alert(err.message);
    }

    setLoadingOrder(false);
  };

  // add funds via cryptomus / heleket
  const handleAddFunds = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentMessage("");
    setLastPaymentUrl(null);

    if (!userDoc || !userDoc.id) {
      alert("User profile not loaded yet, please wait a second.");
      return;
    }

    if (!fundAmount || Number.isNaN(fundAmount) || fundAmount <= 0) {
      alert("Please enter a valid amount.");
      return;
    }

    if (!fundMethod) {
      alert("Please select a payment method.");
      return;
    }

    try {
      setFundLoading(true);

      const endpoint =
        fundMethod === "cryptomus"
          ? "/api/cryptomus/create"
          : "/api/heleket/create";

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(fundAmount),
          userId: userDoc.id,
          email: userDoc.email || user?.email || null,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.paymentUrl) {
        console.error("Add funds error", data);
        alert(data.error || "Error creating payment.");
        return;
      }

      setPaymentMessage(
        "We opened the secure payment page. After it shows PAID, your ReKarm wallet will auto-update (it can take a few minutes)."
      );
      setLastPaymentUrl(data.paymentUrl);

      window.location.href = data.paymentUrl;
    } catch (err) {
      console.error("Add funds error", err);
      alert("Error creating payment request.");
    } finally {
      setFundLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center text-sm">
        Loading dashboard…
      </div>
    );
  }

  if (!user) return null;

  const walletBalance = Number(userDoc?.balance || 0);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      {/* HEADER */}
      <header className="border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Image
              src="/rekarm-logo.png"
              alt="ReKarm logo"
              width={40}
              height={40}
              className="rounded-2xl"
            />
            <div>
              <div className="font-semibold text-lg">ReKarm</div>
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
          <div className="flex flex-col sm:flex-row justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold">Dashboard</h1>
              <p className="text-slate-400 text-sm">
                Buy Reddit posts, comments, and votes from aged high-karma
                accounts.
              </p>
            </div>

            <div className="rounded-2xl border border-orange-400/70 bg-gradient-to-br from-orange-500/25 via-red-500/25 to-rose-500/25 px-6 py-3 shadow-[0_0_30px_rgba(248,113,113,0.35)] min-w-[190px] text-right">
              <div className="text-xs text-orange-50/90">
                Wallet Balance
              </div>
              <div className="text-3xl font-bold text-orange-50">
                ${walletBalance.toFixed(2)}
              </div>
              <div className="text-[11px] text-orange-50/70 mt-1">
                Posts ${POST_PRICE} · Comments ${COMMENT_PRICE} · Votes from $
                {POST_UPVOTE_PRICE}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/95 p-5 shadow-xl">
            <div className="flex gap-3 mb-6">
              {["order", "wallet", "orders", "services"].map((tab) => (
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
                    : tab === "orders"
                    ? "Your Orders"
                    : "Services"}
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

                <div className="flex flex-col gap-3">
                  <div className="flex justify-between items-center">
                    <div>
                      <h3 className="text-lg font-semibold mb-1">
                        Create Reddit Order
                      </h3>
                      <p className="text-slate-400 text-sm">
                        Select what you want and fill the details.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 bg-slate-800 p-1 rounded-2xl border border-slate-700">
                    {(Object.keys(serviceLabels) as ServiceType[]).map(
                      (key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setServiceType(key)}
                          className={`px-3 py-1.5 rounded-full text-xs sm:text-sm transition ${
                            serviceType === key
                              ? "bg-orange-500 text-slate-900 font-semibold shadow"
                              : "text-slate-200"
                          }`}
                        >
                          {serviceLabels[key]}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <form onSubmit={handlePlaceOrder} className="space-y-4">
                  {/* POST */}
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

                  {/* COMMENTS */}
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

                  {/* VOTES */}
                  {isVoteService && (
                    <>
                      <div>
                        <label className="text-sm font-medium">
                          {serviceType === "post_upvotes" ||
                          serviceType === "post_downvotes"
                            ? "Reddit post link"
                            : "Reddit comment link"}
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          placeholder="https://reddit.com/..."
                          value={voteLink}
                          onChange={(e) => setVoteLink(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Quantity (votes)
                        </label>
                        <input
                          type="number"
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          value={voteQuantity}
                          onChange={(e) =>
                            setVoteQuantity(Number(e.target.value))
                          }
                          min={1}
                        />
                      </div>
                    </>
                  )}

                  <div className="rounded-xl bg-slate-950 border border-slate-700 p-4 space-y-3">
                    <div className="flex justify-between items-center">
                      <div className="text-sm">
                        <div>
                          Service:{" "}
                          <span className="font-semibold">
                            {serviceLabels[serviceType]}
                          </span>
                        </div>
                        <div>
                          Quantity:{" "}
                          <span className="font-semibold">
                            {quantity || 0}
                          </span>
                        </div>
                        <div>
                          Cost:{" "}
                          <span className="font-semibold text-orange-300">
                            ${cost.toFixed(2)}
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

                    <div className="mt-1 px-3 py-3 rounded-lg bg-rose-950 border border-rose-500/80 text-[11px] text-rose-100 font-medium space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs">⚠</span>
                        <span className="uppercase tracking-wide">
                          IMPORTANT – NO REFUNDS
                        </span>
                      </div>
                      <p>
                        We do <span className="font-bold underline">not</span>{" "}
                        issue refunds if your post, comments, or votes are
                        removed by Reddit moderators or filtered by the site.
                      </p>
                      <p>
                        It is <span className="font-semibold">your job</span> to
                        understand each subreddit’s rules: what is allowed,
                        what is not, whether links are allowed, and how strict
                        they are about promotions or self-promo.
                      </p>
                    </div>
                  </div>
                </form>
              </div>
            )}

            {/* SERVICES TAB */}
            {activeTab === "services" && (
              <div className="space-y-4 text-sm">
                <div>
                  <h3 className="text-lg font-semibold">Services</h3>
                  <p className="text-slate-400">
                    Choose a service, fund your wallet, then place your order in
                    seconds.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* POST SERVICE */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-base font-semibold">
                          Reddit Post Service
                        </div>
                        <div className="text-slate-400 text-xs mt-1">
                          For visibility, credibility, and discovery.
                        </div>
                      </div>
                      <div className="px-3 py-1 rounded-full text-xs font-semibold bg-orange-500/20 text-orange-300 border border-orange-500/30">
                        ${POST_PRICE} / post
                      </div>
                    </div>

                    <ul className="mt-4 space-y-2 text-slate-200 text-sm">
                      <li className="flex gap-2">
                        <span className="text-orange-300">•</span>
                        <span>
                          You provide: subreddit, title, body (flair optional).
                        </span>
                      </li>
                      <li className="flex gap-2">
                        <span className="text-orange-300">•</span>
                        <span>1 post per order.</span>
                      </li>
                      <li className="flex gap-2">
                        <span className="text-orange-300">•</span>
                        <span>Estimated time: 0–12 hours.</span>
                      </li>
                    </ul>
                  </div>

                  {/* COMMENT SERVICE */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-base font-semibold">
                          Reddit Comment Service
                        </div>
                        <div className="text-slate-400 text-xs mt-1">
                          For seeding threads and supporting posts.
                        </div>
                      </div>
                      <div className="px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        ${COMMENT_PRICE} / comment
                      </div>
                    </div>

                    <ul className="mt-4 space-y-2 text-slate-200 text-sm">
                      <li className="flex gap-2">
                        <span className="text-rose-300">•</span>
                        <span>
                          You provide: target post link + comment lines.
                        </span>
                      </li>
                      <li className="flex gap-2">
                        <span className="text-rose-300">•</span>
                        <span>1 line = 1 comment.</span>
                      </li>
                      <li className="flex gap-2">
                        <span className="text-rose-300">•</span>
                        <span>Estimated time: 0–6 hours.</span>
                      </li>
                    </ul>
                  </div>

                  {/* POST VOTES */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-base font-semibold">
                          Post Upvotes / Downvotes
                        </div>
                        <div className="text-slate-400 text-xs mt-1">
                          For boosting or damping post visibility.
                        </div>
                      </div>
                      <div className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-500/30">
                        from ${POST_UPVOTE_PRICE} / vote
                      </div>
                    </div>

                    <ul className="mt-4 space-y-2 text-slate-200 text-sm">
                      <li className="flex gap-2">
                        <span className="text-indigo-300">•</span>
                        <span>You provide: Reddit post link.</span>
                      </li>
                      <li className="flex gap-2">
                        <span className="text-indigo-300">•</span>
                        <span>
                          Choose upvotes or downvotes and quantity.
                        </span>
                      </li>
                    </ul>
                  </div>

                  {/* COMMENT VOTES */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-base font-semibold">
                          Comment Upvotes / Downvotes
                        </div>
                        <div className="text-slate-400 text-xs mt-1">
                          For pushing key comments up or down.
                        </div>
                      </div>
                      <div className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-500/30">
                        from ${COMMENT_UPVOTE_PRICE} / vote
                      </div>
                    </div>

                    <ul className="mt-4 space-y-2 text-slate-200 text-sm">
                      <li className="flex gap-2">
                        <span className="text-indigo-300">•</span>
                        <span>You provide: Reddit comment link.</span>
                      </li>
                      <li className="flex gap-2">
                        <span className="text-indigo-300">•</span>
                        <span>
                          Choose upvotes or downvotes and quantity.
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>

                {/* IMPORTANT NOTICE */}
                <div className="rounded-2xl border border-rose-500/70 bg-rose-950 p-5">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">⚠</span>
                    <div className="font-semibold uppercase tracking-wide text-rose-100">
                      Important: no refunds
                    </div>
                  </div>

                  <div className="text-rose-100 text-sm mt-3 space-y-2">
                    <p>
                      Posts, comments, or votes can be removed by moderators or
                      Reddit filters based on each community’s rules.
                    </p>
                    <p>
                      It is your responsibility to check subreddit rules (links
                      allowed, promo allowed, age of thread, formatting, etc.).
                    </p>
                    <p className="font-semibold underline">
                      We don’t make refunds for removals or filtering.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* WALLET TAB */}
            {activeTab === "wallet" && (
              <div className="space-y-4 text-sm">
                <h3 className="text-lg font-semibold">Add Funds</h3>
                <p className="text-slate-400">
                  Pay via Cryptomus or Heleket. After the invoice shows{" "}
                  <span className="font-semibold">PAID</span>, your ReKarm
                  wallet auto-updates (can take a few minutes).
                </p>

                <form onSubmit={handleAddFunds} className="space-y-4">
                  <div>
                    <label className="text-sm font-medium">Amount</label>
                    <input
                      type="number"
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                      value={fundAmount}
                      onChange={(e) =>
                        setFundAmount(Number(e.target.value))
                      }
                    />
                  </div>

                  <div>
                    <label className="text-sm font-medium">
                      Payment Method
                    </label>
                    <select
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                      value={fundMethod}
                      onChange={(e) =>
                        setFundMethod(e.target.value as FundMethod)
                      }
                    >
                      <option value="cryptomus">
                        Crypto (Cryptomus)
                      </option>
                      <option value="heleket">
                        Crypto (Heleket)
                      </option>
                    </select>
                  </div>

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
                    {fundLoading ? "Processing..." : "Add Funds"}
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

                {orders.map((o: any) => {
                  let title = "";
                  let subtitle: React.ReactNode = null;


                  if (o.serviceType === "post") {
                    title = `Reddit Post in r/${o.subreddit || "?"}`;
                    subtitle = o.postTitle || "";
                  } else if (o.serviceType === "comment") {
                    title = "Reddit Comments";
                    subtitle = o.postLink ? (
                      <a
                        href={o.postLink}
                        target="_blank"
                        className="text-orange-300 underline"
                      >
                        Target Thread
                      </a>
                    ) : null;
                  } else if (o.serviceType === "post_upvotes") {
                    title = "Post upvotes";
                    subtitle = o.voteLink ? (
                      <a
                        href={o.voteLink}
                        target="_blank"
                        className="text-orange-300 underline"
                      >
                        Target Post
                      </a>
                    ) : null;
                  } else if (o.serviceType === "post_downvotes") {
                    title = "Post downvotes";
                    subtitle = o.voteLink ? (
                      <a
                        href={o.voteLink}
                        target="_blank"
                        className="text-orange-300 underline"
                      >
                        Target Post
                      </a>
                    ) : null;
                  } else if (o.serviceType === "comment_upvotes") {
                    title = "Comment upvotes";
                    subtitle = o.voteLink ? (
                      <a
                        href={o.voteLink}
                        target="_blank"
                        className="text-orange-300 underline"
                      >
                        Target Comment
                      </a>
                    ) : null;
                  } else if (o.serviceType === "comment_downvotes") {
                    title = "Comment downvotes";
                    subtitle = o.voteLink ? (
                      <a
                        href={o.voteLink}
                        target="_blank"
                        className="text-orange-300 underline"
                      >
                        Target Comment
                      </a>
                    ) : null;
                  }

                  return (
                    <div
                      key={o.id}
                      className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-1"
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="font-semibold">{title}</div>
                          {subtitle && (
                            <div className="text-slate-300 text-xs mt-1">
                              {subtitle}
                            </div>
                          )}
                          <div className="text-slate-400 text-xs mt-1">
                            Qty: {o.quantity} — ${o.cost}
                          </div>
                        </div>

                        <div
                          className={`px-3 py-1 rounded-full text-xs uppercase ${
                            o.status === "completed"
                              ? "bg-emerald-600/20 text-emerald-300"
                              : o.status === "cancelled"
                              ? "bg-slate-700/40 text-slate-300"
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
                  );
                })}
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
