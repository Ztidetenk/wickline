"use client";
import { useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Eye, EyeOff } from "lucide-react";
import { EmailSchema, MIN_PASSWORD, NewPasswordSchema, askAccount } from "@/lib/account";
import { AI_NAME, BRAND, MARK } from "@/lib/brand";
import { SPRING, useStill } from "@/lib/motion";
import BorderGlow from "../reactbits/BorderGlow";
import FoldText from "../reactbits/FoldText";
import LightRays from "../reactbits/LightRays";
import RubberSegment from "../reactbits/RubberSegment";
import SpecularButton from "../reactbits/SpecularButton";
import { Logo } from "../ui/Logo";

const ElasticMesh = dynamic(() => import("../reactbits/ElasticMesh"), { ssr: false });

type Mode = "signin" | "signup" | "reset";
const TITLE: Record<Mode, string> = { signin: "Welcome back", signup: "Create your account", reset: "Reset your password" };
const GO: Record<Mode, [string, string]> = { signin: ["Sign in", "Signing in"], signup: ["Create account", "Creating account"], reset: ["Email me a link", "Sending"] };

/** Why a trip to Google came back without a sign-in. The page's address only ever names one of these. */
const BACK: Record<string, string> = {
  again: "That took too long or was opened in another browser. Try Google again.",
  password: "You already have an account with this email. Sign in with your password.",
  unconfirmed: "Google hasn't confirmed that email address. Use another account, or sign up with your email.",
  failed: "Google sign-in didn't work. Try again, or use your email.",
};

export default function SignIn({ on, google }: { on: boolean; google: boolean }) {
  const still = useStill();
  return (
    <MotionConfig reducedMotion={still ? "always" : "never"} transition={SPRING}>
      <div key={String(still)} className="home relative isolate grid min-h-svh overflow-hidden bg-app text-fg lg:grid-cols-[1.15fr_1fr]">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          {!still && <LightRays raysOrigin="top-left" raysColor="#DDE3EE" raysSpeed={0.7} lightSpread={0.9} intensity={0.7} atmosphere={0} followMouse mouseInfluence={0.12} cursorShadow={false} clickPulse={false} maxDevicePixelRatio={1} />}
        </div>
        <Link href="/" aria-label={`${BRAND} home page`} className="logo-host absolute left-4 top-3 z-10 flex h-11 items-center gap-2.5 rounded-full px-2 font-medium sm:left-6"><Logo size={20} />{BRAND}</Link>
        <div className="grid place-items-center pt-16 lg:pt-0">
          <ElasticMesh src={MARK} material="chrome" inflate={1.1} wobble={0.8} className="!h-[clamp(88px,15svh,200px)] w-full lg:!h-[min(62svh,560px)]" aria-label={`${BRAND} logo. Press and drag to squash it`} />
        </div>
        <main className="flex items-start justify-center px-5 pb-14 pt-6 lg:items-center lg:py-20"><Form on={on} google={google} /></main>
      </div>
    </MotionConfig>
  );
}

function Form({ on, google }: { on: boolean; google: boolean }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<{ text: string; n: number } | null>(() => {
    const text = BACK[new URLSearchParams(location.search).get("google") ?? ""];
    return text ? { text, n: 0 } : null;
  });
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(0);
  const tries = useRef(0);
  const errorId = useId();

  useEffect(() => {
    if (location.search) history.replaceState(null, "", location.pathname);
    // Coming back with the browser's Back button can show this page exactly as it was left.
    const back = (e: PageTransitionEvent) => { if (e.persisted) { setLeaving(false); setBusy(false); } };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);

  const withGoogle = async () => {
    if (busy || leaving) return;
    setLeaving(true); setError(null);
    const r = await askAccount({ action: "google" });
    if (r.go) return location.assign(r.go);
    setLeaving(false); fail(r.error ?? BACK.failed);
  };
  const go = (m: Mode) => { setMode(m); setAgain(""); setError(null); setSent(false); setResent(0); };
  /** Typing clears the last message, so it never contradicts what is in the boxes now. */
  const typed = (set: (v: string) => void) => (v: string) => { set(v); setError(null); };
  const fail = (text: string) => setError({ text, n: ++tries.current });

  const submit = async () => {
    if (busy || leaving) return;
    const to = EmailSchema.safeParse(email);
    if (!to.success) return fail("Enter a full email address, like name@example.com.");
    if (mode === "signin" && !password) return fail("Enter your password.");
    if (mode === "signup") {
      const ok = NewPasswordSchema.safeParse(password);
      if (!ok.success) return fail(ok.error.issues[0].message);
      if (!again) return fail("Type your password again to confirm it.");
      if (again !== password) return fail("The two passwords don't match.");
    }
    setBusy(true); setError(null);
    const r = await askAccount(mode === "reset" ? { action: mode, email: to.data } : { action: mode, email: to.data, password });
    // The page is left while still busy, so the button can't be pressed twice.
    if (r.email) return location.assign("/terminal");
    setBusy(false);
    if (r.error) return fail(r.error);
    if (sent) setResent((n) => n + 1);
    setSent(true);
  };

  return (
    <div className="w-full max-w-[400px]">
      <h1 className="min-h-[1.15em] text-[clamp(1.9rem,4vw,2.6rem)] font-semibold leading-tight">
        <FoldText key={mode + sent} text={sent ? "Check your inbox" : TITLE[mode]} splitBy="word" hinge="top" foldAngle={90} duration={0.6} stagger={0.06} perspective={900} fontSize="inherit" fontWeight={600} color="#e6e8ec" />
      </h1>
      {sent ? (
        <motion.div role="status" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mt-4 text-[15px] leading-relaxed text-[#c3c8d2]">
          {mode === "signup"
            ? <p>We&apos;ve sent a link to <b className="break-words font-medium text-fg">{email.trim()}</b>. Open it, then come back here and sign in.</p>
            : <p>If <b className="font-medium text-fg">{email.trim()}</b> has an account, we&apos;ve sent it a link to choose a new password.</p>}
          <p className="mt-3"><b className="font-medium text-fg">Look in your spam folder too.</b> It often lands there.</p>
          {mode === "signup" && <p className="mt-3">Used this email here before? The link will be to reset your password instead. Choose a new one there, then sign in with it. That confirms your email too.</p>}
          <SpecularButton size="lg" radius={12} tint="#ffffff" tintOpacity={0.12} className="mt-7 w-full" onClick={() => go("signin")}>Go to sign in</SpecularButton>
          <button type="button" disabled={busy} aria-busy={busy} onClick={() => void submit()} className="mt-3 h-11 w-full text-muted transition-[color,scale] duration-200 hover:text-fg active:scale-95 disabled:animate-pulse">{busy ? "Sending" : "Send it again"}</button>
          <AnimatePresence mode="wait" initial={false}>
            {(error ?? resent > 0) && <motion.p key={error ? `e${error.n}` : resent} role={error ? "alert" : "status"} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} className={`mt-1 text-center text-[14px] leading-snug ${error ? "text-[#ff7d89]" : "text-bull"}`}>{error ? error.text : "Sent again."}</motion.p>}
          </AnimatePresence>
        </motion.div>
      ) : (
        <form noValidate className="mt-6 text-[15px]" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {mode === "reset"
            ? <p className="mb-5 leading-relaxed text-[#c3c8d2]">Enter your email and we&apos;ll send you a link to choose a new password.</p>
            : <RubberSegment aria-label="Sign in or create an account" radius={12} inset={4} className="mb-6 w-full" value={mode} items={[{ value: "signin", label: "Sign in" }, { value: "signup", label: "Create account" }]} onChange={(m) => go(m as Mode)} />}
          {google && mode !== "reset" && (
            <>
              <motion.button type="button" onClick={() => void withGoogle()} aria-busy={leaving} whileHover={{ scale: 1.015 }} whileTap={{ scale: 0.97 }}
                className="flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-fg font-medium text-app">
                <GoogleMark spin={leaving} />{leaving ? "Opening Google" : "Continue with Google"}
              </motion.button>
              <p className="my-4 text-center text-[13px] text-muted">or use your email</p>
            </>
          )}
          <Field label="Email" type="email" name="email" autoComplete="email" inputMode="email" value={email} onChange={typed(setEmail)} describedBy={error ? errorId : undefined} />
          {mode !== "reset" && (
            <Field label="Password" type="password" name="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={typed(setPassword)} describedBy={error ? errorId : undefined}
              hint={mode === "signup" ? `At least ${MIN_PASSWORD} characters` : undefined}
              aside={mode === "signin" ? <button type="button" onClick={() => go("reset")} className="-my-2 py-2 text-[13px] text-muted transition-colors hover:text-fg">Forgot password?</button> : undefined} />
          )}
          {mode === "signup" && (
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
              <Field label="Confirm password" type="password" name="confirm" autoComplete="new-password" value={again} onChange={typed(setAgain)} describedBy={error ? errorId : undefined}
                aside={<AnimatePresence initial={false}>{again !== "" && again === password && <motion.span role="status" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="text-[13px] text-bull">Passwords match</motion.span>}</AnimatePresence>} />
            </motion.div>
          )}
          <AnimatePresence mode="wait" initial={false}>
            {error && <motion.p key={error.n} id={errorId} role="alert" initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} className="mb-4 text-[14px] leading-snug text-[#ff7d89]">{error.text}</motion.p>}
          </AnimatePresence>
          {on
            ? <SpecularButton type="submit" size="lg" radius={12} tint="#ffffff" tintOpacity={0.14} intensity={1.2} idleIntensity={0.7} autoAnimate={busy} aria-busy={busy} className="w-full">{GO[mode][busy ? 1 : 0]}</SpecularButton>
            : <div className="rounded-xl border border-line bg-raised p-4 leading-relaxed text-[#c3c8d2]"><p>Email sign-in isn&apos;t switched on yet, so the terminal is open without it.</p><Link href="/terminal" className="mt-3 grid h-11 place-items-center rounded-lg !bg-fg font-medium text-app transition-[scale] duration-300 hover:scale-[1.02] active:scale-95">Open terminal</Link></div>}
          {mode === "reset" && <button type="button" onClick={() => go("signin")} className="mt-3 h-11 w-full text-muted transition-colors hover:text-fg">Back to sign in</button>}
          <p className="mt-6 text-[13px] leading-relaxed text-muted">Google&apos;s sign-in service keeps your email{google ? ", and your password if you make one" : " and password"}. Your charts, chats with {AI_NAME} and paper trades are saved in this browser only.</p>
        </form>
      )}
    </div>
  );
}

/** Google's own logo, in its own colours, as its rules for this button ask. */
function GoogleMark({ spin }: { spin: boolean }) {
  return (
    <motion.svg aria-hidden width="18" height="18" viewBox="0 0 48 48" animate={{ rotate: spin ? 360 : 0 }} transition={spin ? { repeat: Infinity, duration: 0.9, ease: "linear" } : { duration: 0 }}>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </motion.svg>
  );
}

function Field({ label, type, value, onChange, hint, aside, describedBy, ...rest }: {
  label: string; type: "email" | "password"; name: string; autoComplete: string; inputMode?: "email"; value: string; onChange: (v: string) => void; hint?: string; aside?: React.ReactNode; describedBy?: string;
}) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-baseline justify-between"><label htmlFor={id} className="font-medium">{label}</label>{aside ?? (hint && <span className="text-[13px] text-muted">{hint}</span>)}</div>
      <BorderGlow active={focused} borderRadius={12}>
        <div className="field flex items-center rounded-xl border border-line bg-raised">
          <input id={id} {...rest} type={shown ? "text" : type} value={value} maxLength={type === "email" ? 254 : 128} spellCheck={false} autoCapitalize="none" aria-describedby={describedBy}
            onChange={(e) => onChange(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} className="h-12 min-w-0 flex-1 bg-transparent px-4 outline-none" />
          {type === "password" && <button type="button" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} onClick={() => setShown(!shown)} className="grid size-12 shrink-0 place-items-center text-muted transition-[color,scale] hover:text-fg active:scale-90">{shown ? <EyeOff size={17} /> : <Eye size={17} />}</button>}
        </div>
      </BorderGlow>
    </div>
  );
}
