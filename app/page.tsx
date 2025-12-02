"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
} from "firebase/auth";
import { auth, db } from "../lib/firebase";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";

type Mode = "login" | "register";

export default function HomePage() {
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const year = new Date().getFullYear();

  // redirect if already logged in
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) router.push("/dashboard");
    });
    return () => unsub();
  }, [router]);

  const resetError = () => setError("");

  const ensureUserDoc = async (uid: string, email: string | null) => {
    const ref = doc(db, "users", uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        email,
        balance: 0,
        createdAt: serverTimestamp(),
      });
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetError();
    setLoading(true);

    try {
      if (!email || !password) {
        throw new Error("Email and password required.");
      }

      if (mode === "register") {
        const cred = await createUserWithEmailAndPassword(
          auth,
          email,
          password
        );
        const user = cred.user;

        try {
          await sendEmailVerification(user);
        } catch {
          // ignore
        }

        await ensureUserDoc(user.uid, user.email);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
      // onAuthStateChanged will redirect
    } catch (err: any) {
      console.error(err);
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    resetError();
    setLoading(true);
    const provider = new GoogleAuthProvider();

    try {
      const result = await signInWithPopup(auth, provider);
      const user = result.user;
      const ref = doc(db, "users", user.uid);

      if (mode === "register") {
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, {
            email: user.email,
            balance: 0,
            createdAt: serverTimestamp(),
            provider: "google",
          });
        }
      } else {
        // login mode: only allow if user already has a doc
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await signOut(auth);
          setError(
            "No ReKarm account found for this Google login. Please register first."
          );
          return;
        }
      }
      // redirect handled by onAuthStateChanged above
    } catch (err: any) {
      console.error(err);
      setError(err.message || "Google sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      {/* TOP NAV */}
      <header className="border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-2xl bg-gradient-to-br from-orange-400 via-red-500 to-rose-500 flex items-center justify-center text-sm font-bold text-slate-950">
              R
            </div>
            <div className="leading-tight">
              <div className="font-semibold text-lg tracking-tight">
                ReKarm
              </div>
              <div className="text-xs text-slate-400">
                Reddit post & comment service · rekarm.com
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-4 text-sm">
            <a
              href="#features"
              className="text-slate-300 hover:text-orange-300 transition"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="text-slate-300 hover:text-orange-300 transition"
            >
              How it works
            </a>
            <a
              href="#faq"
              className="text-slate-300 hover:text-orange-300 transition"
            >
              FAQ
            </a>
            <button
              onClick={() =>
                document
                  .getElementById("auth-card")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              className="px-4 py-1.5 rounded-full border border-orange-500 text-sm font-semibold text-orange-100 bg-gradient-to-r from-orange-500 via-orange-500 to-red-500 shadow-[0_10px_25px_rgba(248,113,22,0.45)] hover:brightness-110 active:scale-95 transition"
            >
              Login / Register
            </button>
          </nav>
        </div>
      </header>

      {/* MAIN */}
      <main className="flex-1">
        {/* HERO + AUTH */}
        <section className="relative">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-orange-500/5 via-transparent to-transparent" />
          <div className="max-w-6xl mx-auto px-4 py-10 lg:py-14 relative">
            <div className="grid lg:grid-cols-2 gap-10 items-center">
              {/* HERO COPY */}
              <div className="space-y-5">
                <h1 className="text-3xl md:text-4xl lg:text-5xl font-semibold leading-tight">
                  Buy Reddit posts & comments from{" "}
                  <span className="bg-gradient-to-r from-orange-400 via-red-500 to-rose-500 bg-clip-text text-transparent">
                    aged high-karma accounts
                  </span>
                  .
                </h1>

                <p className="text-base md:text-lg text-slate-300">
                  ReKarm is a focused{" "}
                  <strong>Reddit marketing panel</strong> for{" "}
                  <strong>Reddit post service</strong> and{" "}
                  <strong>Reddit comment service</strong>. We post from our
                  accounts so you don’t have to risk yours.
                </p>

                <ul className="space-y-2 text-base text-slate-200">
                  <li>• Order Reddit posts into specific subreddits.</li>
                  <li>• Order Reddit comments line-by-line on any thread.</li>
                  <li>
                    • No need to worry about your own accounts getting banned —
                    we handle the posting side.
                  </li>
                </ul>

                <p className="text-xs text-slate-500">
                  Keywords: reddit post service · reddit comment service ·
                  reddit marketing.
                </p>
              </div>

              {/* AUTH CARD */}
              <div
                id="auth-card"
                className="rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-[0_18px_45px_rgba(0,0,0,0.7)]"
              >
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-lg font-semibold text-slate-50">
                    {mode === "login"
                      ? "Login to ReKarm"
                      : "Create your ReKarm account"}
                  </h2>
                  <div className="flex gap-2 text-sm bg-slate-900 p-1 rounded-full border border-slate-700">
                    <button
                      onClick={() => {
                        setMode("login");
                        resetError();
                      }}
                      className={`px-3 py-1 rounded-full ${
                        mode === "login"
                          ? "bg-orange-500 text-slate-900 font-semibold"
                          : "text-slate-200"
                      }`}
                    >
                      Login
                    </button>
                    <button
                      onClick={() => {
                        setMode("register");
                        resetError();
                      }}
                      className={`px-3 py-1 rounded-full ${
                        mode === "register"
                          ? "bg-slate-100 text-slate-900 font-semibold"
                          : "text-slate-200"
                      }`}
                    >
                      Register
                    </button>
                  </div>
                </div>

                <p className="text-sm text-slate-400 mb-4">
                  One account gives you access to the Reddit post & comment
                  ordering panel at{" "}
                  <span className="font-mono text-slate-200">/dashboard</span>.
                </p>

                {error && (
                  <div className="mb-3 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/60 text-sm text-rose-100">
                    {error}
                  </div>
                )}

                <form onSubmit={handleEmailSubmit} className="space-y-4">
                  <div>
                    <label className="text-xs text-slate-200">
                      Email address
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onFocus={resetError}
                      placeholder="you@example.com"
                      className="mt-1 w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-50 focus:outline-none focus:border-orange-400"
                      required
                    />
                  </div>

                  <div>
                    <label className="text-xs text-slate-200">
                      Password
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onFocus={resetError}
                      placeholder="••••••••"
                      className="mt-1 w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-50 focus:outline-none focus:border-orange-400"
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full mt-1 py-2.5 rounded-full bg-gradient-to-r from-orange-400 via-orange-500 to-red-500 text-slate-950 font-semibold text-sm shadow-[0_12px_30px_rgba(248,113,22,0.55)] hover:brightness-110 active:scale-95 transition disabled:opacity-60 disabled:shadow-none"
                  >
                    {loading
                      ? mode === "login"
                        ? "Logging in..."
                        : "Creating account..."
                      : mode === "login"
                      ? "Login"
                      : "Register"}
                  </button>
                </form>

                <div className="mt-4">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="flex-1 h-px bg-slate-700" />
                    <span className="text-[11px] text-slate-400">
                      or continue with
                    </span>
                    <div className="flex-1 h-px bg-slate-700" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogle}
                    disabled={loading}
                    className="w-full py-2.5 rounded-full bg-slate-950 border border-slate-700 text-sm text-slate-100 hover:border-orange-400 hover:text-orange-200 active:scale-95 transition flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <span className="h-4 w-4 rounded bg-white" />
                    <span>
                      {mode === "login"
                        ? "Continue with Google"
                        : "Register with Google"}
                    </span>
                  </button>

                  <p className="mt-3 text-[11px] text-slate-500">
                    Email logins use standard Firebase security. Google login in{" "}
                    <strong>Login</strong> mode only works if your ReKarm
                    account already exists.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FEATURES – CARD STRIP */}
        <section
          id="features"
          className="border-t border-slate-900 bg-slate-950/95"
        >
          <div className="max-w-6xl mx-auto px-4 py-8">
            <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 shadow-[0_18px_45px_rgba(0,0,0,0.6)]">
              <h2 className="text-2xl font-semibold text-slate-50 mb-4">
                Focused Reddit post & comment service
              </h2>

              <div className="grid md:grid-cols-3 gap-4 text-sm">
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <h3 className="font-semibold text-slate-100 mb-1">
                    Aged, high-karma accounts
                  </h3>
                  <p className="text-slate-300">
                    Posts and comments come from seasoned Reddit profiles that
                    already look natural inside their subreddits.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <h3 className="font-semibold text-slate-100 mb-1">
                    Controlled Reddit posts
                  </h3>
                  <p className="text-slate-300">
                    You choose subreddit, title and body. We place one clean
                    post per order and send you the live URL.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <h3 className="font-semibold text-slate-100 mb-1">
                    Scripted Reddit comments
                  </h3>
                  <p className="text-slate-300">
                    Paste your comment script line-by-line. Each line becomes
                    one comment on the target Reddit post.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS – CARD STRIP */}
        <section
          id="how-it-works"
          className="border-t border-slate-900 bg-slate-950"
        >
          <div className="max-w-6xl mx-auto px-4 py-8">
            <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 shadow-[0_18px_45px_rgba(0,0,0,0.6)]">
              <h2 className="text-2xl font-semibold text-slate-50 mb-3">
                How ReKarm works
              </h2>
              <ol className="space-y-2 text-base text-slate-300">
                <li>1. Register or log in on this page.</li>
                <li>2. Go to the dashboard and add funds.</li>
                <li>3. Create a Reddit post order or comment order.</li>
                <li>
                  4. We post from our accounts based on your script and
                  subreddits.
                </li>
                <li>5. You see live links and status in “Your orders”.</li>
              </ol>
            </div>
          </div>
        </section>

        {/* FAQ – CARD STRIP */}
        <section
          id="faq"
          className="border-t border-slate-900 bg-slate-950/95"
        >
          <div className="max-w-6xl mx-auto px-4 py-8">
            <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 shadow-[0_18px_45px_rgba(0,0,0,0.6)]">
              <h2 className="text-2xl font-semibold text-slate-50 mb-3">
                Quick questions about ReKarm
              </h2>

              <div className="space-y-3 text-base text-slate-300">
                <div>
                  <h3 className="font-semibold text-slate-100 mb-1">
                    Do I have to use my own Reddit accounts?
                  </h3>
                  <p>
                    No. We use our own high-karma accounts, so you don’t have to
                    risk your profiles or warm up fresh accounts.
                  </p>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-100 mb-1">
                    Can I choose the subreddit and exact text?
                  </h3>
                  <p>
                    Yes. You control subreddit, titles, bodies and comments for
                    every order.
                  </p>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-100 mb-1">
                    Where do I manage orders?
                  </h3>
                  <p>
                    Inside the dashboard at{" "}
                    <span className="font-mono text-slate-200">
                      /dashboard
                    </span>{" "}
                    after you log in.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-slate-900 bg-slate-950">
        <div className="max-w-6xl mx-auto px-4 py-6 flex flex-col sm:flex-row justify-between gap-4 text-sm">
          <div className="space-y-1">
            <div className="font-semibold text-slate-100">
              Contact & support
            </div>
            <div className="text-slate-300">
              Telegram:{" "}
              <a
                href="https://t.me/damselincrypto"
                target="_blank"
                rel="noreferrer"
                className="text-orange-300 underline"
              >
                @damselincrypto
              </a>
            </div>
            <div className="text-slate-400 text-xs">
              For custom Reddit marketing, bulk orders or white-label work,
              reach out directly.
            </div>
          </div>

          <div className="text-slate-400 text-xs sm:text-right flex flex-col justify-end">
            <div>© {year} ReKarm. All rights reserved.</div>
            <div className="mt-1 text-[11px]">
              Reddit post service · Reddit comment service · Reddit marketing
              panel.
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
