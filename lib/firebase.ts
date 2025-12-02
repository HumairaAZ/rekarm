// lib/firebase.ts
import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
} from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyD30tgr11LxS_7C1Us_yPZONslyptR3e8o",
  authDomain: "redditsmm-88e84.firebaseapp.com",
  projectId: "redditsmm-88e84",
  storageBucket: "redditsmm-88e84.firebasestorage.app",
  messagingSenderId: "1048285578400",
  appId: "1:1048285578400:web:0042280f4e9b4534c5b5c5",
  measurementId: "G-FG1G85D2MT"
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

export const auth = getAuth(app);
export const db = getFirestore(app);

// 🔹 Google provider for Rekarm
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account",
});