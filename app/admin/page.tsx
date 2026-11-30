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
