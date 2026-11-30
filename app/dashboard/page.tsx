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
const POST_REMOVAL_PRICE = 800; // $ per Reddit post removal

type FundMethod = "cryptomus" | "heleket";

type ServiceType = "post" | "comment" | "post_removal";

const serviceLabels: Record<ServiceType, string> = {
  post: "Post",
  comment: "Comments",
  post_removal: "Reddit Post Removal",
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
