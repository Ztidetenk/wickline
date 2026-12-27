"use client";
import { useEffect, useState } from "react";
import { ClipboardCopy, Eye, EyeOff, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { changeKey, keyModels } from "@/lib/ai";
import { AI_NAME } from "@/lib/brand";
import { modelName, type AiStatus } from "@/lib/aiProtocol";
import { chartContext } from "@/lib/ember";
import { useStill } from "@/lib/motion";
import { PROVIDERS, cleanKey, guessProvider, providerOf, type ProviderId } from "@/lib/providers";
import type { TraderProfile } from "@/lib/types";
import { buildContext, useTerminal } from "@/store/terminal";
import { Palette } from "./Palette";
import HoldButton from "./reactbits/HoldButton";
import LightRays from "./reactbits/LightRays";
import Stepper, { Step } from "./reactbits/Stepper";
import { IconButton } from "./ui/IconButton";
import { Modal } from "./ui/Modal";

export function Dialogs() {
  const dialog = useTerminal((s) => s.dialog);
  const close = () => useTerminal.setState({ dialog: null });
  return (
    <AnimatePresence>
      {(dialog === "palette" || dialog === "symbol" || dialog === "newTab") && <Palette key={dialog} mode={dialog} onClose={close} />}
      {dialog === "setup" && <SetupDialog key="setup" onClose={close} />}
      {dialog === "connect" && <ConnectDialog key="connect" onClose={close} />}
    </AnimatePresence>
  );
}

function Choice<T extends string | number>({ legend, options, value, onChange, format = String }: {
  legend: string; options: readonly { value: T; hint?: string }[]; value: T | undefined; onChange: (v: T) => void; format?: (v: T) => string;
}) {
  return (
    <fieldset>
      <legend className="mb-2.5 text-sm font-semibold tracking-[-0.015em]">{legend}</legend>
      <div className={options[0].hint ? "grid gap-1.5" : "flex gap-1.5"}>{options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={`flat relative flex flex-1 items-baseline gap-3 rounded-md border border-line px-3 py-2 text-left ${o.hint ? "row" : "tnum justify-center"} ${o.value === value ? "" : "hover:border-edge hover:bg-white/5"}`}>
          {o.value === value && <motion.span aria-hidden layoutId={legend} className="absolute -inset-px !translate-x-0 rounded-md border border-fg/60 bg-white/10" />}
          <span className="font-medium">{format(o.value)}</span>{o.hint && <span className="text-xs text-muted">{o.hint}</span>}
        </button>
      ))}</div>
    </fieldset>
  );
}

const STYLES = [{ value: "Scalping", hint: "Minutes to an hour, on the 15m" }, { value: "Day trading", hint: "In and out the same day, on the 1h" }, { value: "Swing trading", hint: "Held for days or weeks, on the 4h" }] as const;
const STYLE_NAME = { Scalping: "Scalp", "Day trading": "Intraday", "Swing trading": "Swing" } as const;
const STYLE_TF = { Scalping: "15m", "Day trading": "1h", "Swing trading": "4h" } as const;
const METHODS = [{ value: "SMC / ICT", hint: "Liquidity, gaps, breaks of structure" }, { value: "Price action", hint: "Swings, ranges, highs and lows" }, { value: "Indicators", hint: "Volatility and volume readings" }] as const;
const SESSIONS = [{ value: "India", hint: "09:15 to 15:30 IST" }, { value: "London", hint: "From 08:00 London" }, { value: "New York", hint: "From 09:30 New York" }, { value: "Any time", hint: "No fixed session" }] as const;

function SetupDialog({ onClose }: { onClose: () => void }) {
  const saved = useTerminal((s) => s.profile);
  const [p, setP] = useState<TraderProfile>({ style: "Day trading", riskPct: 1, detail: "Explain the reasoning", method: "SMC / ICT", session: "Any time", ...saved });
  const still = useStill();
  const save = () => {
    const s = useTerminal.getState();
    s.set({ profile: p, rangeRequest: null });
    s.updateTab({ timeframe: STYLE_TF[p.style] });
    s.toast(`Saved. This chart is now on ${STYLE_TF[p.style]}.`);
  };
  return (
    <Modal bare title={`Calibrate ${AI_NAME}`} onClose={onClose} width={540} className="!rounded-[24px] !bg-app">
      <div className="relative isolate p-2.5">
        <div aria-hidden className="absolute inset-0 -z-10">
          {!still && <LightRays raysOrigin="top-center" raysColor="#DDE3EE" raysSpeed={0.7} lightSpread={0.9} intensity={0.6} atmosphere={0} followMouse mouseInfluence={0.12} cursorShadow={false} clickPulse={false} maxDevicePixelRatio={1} />}
        </div>
        <IconButton label="Close" data-tip={undefined} className="!absolute right-3 top-3 z-10" onClick={onClose}><X size={16} /></IconButton>
        <header className="px-6 pb-6 pt-7 text-center">
          <h2 className="text-xl font-semibold tracking-[-0.02em]">Calibrate {AI_NAME}</h2>
          <p className="mt-1 text-pretty">Four quick questions, so its answers fit how you trade.</p>
        </header>
      <Stepper frame width="100%" radius={14} completeButtonText="Save" nextButtonText="Continue" onFinalStepCompleted={save}>
        <Step title="Style"><Choice legend="How do you trade?" options={STYLES} format={(v) => STYLE_NAME[v]} value={p.style} onChange={(style) => setP({ ...p, style })} /></Step>
        <Step title="Method"><Choice legend="What do you read on a chart?" options={METHODS} value={p.method} onChange={(method) => setP({ ...p, method })} /></Step>
        <Step title="Risk">
          <div className="space-y-5">
            <Choice legend="How much do you risk per trade?" options={[0.5, 1, 2, 3].map((value) => ({ value }))} format={(v) => `${v}%`} value={p.riskPct} onChange={(riskPct) => setP({ ...p, riskPct })} />
            <Choice legend={`How much should ${AI_NAME} say?`} options={[{ value: "Just the levels", hint: "Short answers" }, { value: "Explain the reasoning", hint: "The why behind each level" }] as const} value={p.detail} onChange={(detail) => setP({ ...p, detail })} />
          </div>
        </Step>
        <Step title="Session"><Choice legend="When do you trade?" options={SESSIONS} value={p.session} onChange={(session) => setP({ ...p, session })} /></Step>
      </Stepper>
      </div>
    </Modal>
  );
}

type Help = { title: string; body: string };

/** What to say for each way the AI behind this copy of Wickline can stand. */
function aiHelp({ engine, state }: AiStatus): Help {
  const rules = `Until you connect one, ${AI_NAME} answers with its built-in rules.`;
  switch (state) {
    case "connected": return { title: "Connected", body: "" };
    case "checking": return { title: "Checking the connection", body: "This takes a few seconds." };
    case "unreachable": return { title: "The AI can't be reached", body: "Check your internet connection, or add your own key below." };
    case "used_up": return { title: "The free allowance is used up", body: "Add your own key below to carry on." };
    case "offline": return { title: "Ollama isn't running", body: `Open Ollama on this computer, or add a key below. ${rules}` };
    case "no_access": case "no_model": return { title: "No model is available", body: engine === "ollama" ? "Install a model in Ollama, or add a key below." : "Add your own key below to carry on." };
    case "rejected": case "missing": return { title: "No AI connected yet", body: `Paste a key from any AI below. ${rules}` };
  }
}

const PRIVACY: Record<AiStatus["engine"], string> = {
  openrouter: "Each question goes to OpenRouter and the company running the free model: the chart's levels and last 80 bars, this chat, any image you attach, your trading profile and your paper position. Free providers may keep it or train on it, so don't type anything private. Your name is not sent.",
  nvidia: "Each question goes to NVIDIA: the chart's levels and last 80 bars, this chat, any image you attach, your trading profile and your paper position. NVIDIA can use it to improve its AI models, and its trial terms forbid sending personal or confidential information. Your name is not sent.",
  ollama: "Your questions, chart and paper position stay on this computer. Small models make more mistakes than large ones, so check prices against the chart.",
  claude: "Each question sends Claude the chart's levels and last 80 bars, this chat, any image you attach, your trading profile and your paper position. Your name is not sent.",
  own: "Each question goes to the service your key is from: the chart's levels and last 80 bars, this chat, any image you attach, your trading profile and your paper position. Your name is not sent.",
};

function ConnectDialog({ onClose }: { onClose: () => void }) {
  const s = useTerminal();
  const [copied, setCopied] = useState(false);
  const own = s.ai.engine === "own";
  const connected = s.ai.state === "connected";
  const help = aiHelp(s.ai);
  const ctx = buildContext(s);
  // The day's allowance changes with every question, so read it afresh.
  useEffect(() => { void useTerminal.getState().checkAi(); }, []);
  return (
    <Modal title={`Connect your AI to ${AI_NAME}`} onClose={onClose} width={500}>
      <section className="space-y-3 p-4 text-pretty">
        <h3 role="status" className="flex items-center gap-2 font-semibold">
          <i key={s.ai.state} className={`animate-pop size-2 rounded-full ${connected ? "bg-bull" : s.ai.state === "unreachable" ? "bg-bear" : "bg-muted"}`} />
          {connected ? `${AI_NAME} is running on ${modelName(s.ai.model)}` : help.title}
        </h3>
        <p className="text-muted">{!connected ? help.body : own ? `Using your ${s.ai.provider} key. ${s.ai.provider} may charge you for what you use.` : s.ai.engine === "claude" ? "Shared by whoever runs this copy of Wickline."
          : `Free${s.ai.limit !== undefined ? `, with ${s.ai.left} of ${s.ai.limit} requests left today` : ""}. Add your own key below to use a different AI.`}</p>
        {own && <OwnKey />}
      </section>
      {!own && <AddKey />}
      <p className="border-t border-line p-4 text-pretty text-xs text-muted">{PRIVACY[own || !connected ? "own" : s.ai.engine]}</p>
      <section className="space-y-3 border-t border-line p-4 text-pretty">
        <h3 className="font-semibold">No key?</h3>
        <p className="text-muted">Copy a summary of the open chart and paste it into ChatGPT, Claude or any other chat.</p>
        <button type="button" disabled={!ctx} onClick={async () => {
          try { await navigator.clipboard.writeText(chartContext(ctx!)); setCopied(true); } catch { s.toast("Your browser blocked the clipboard."); }
        }} className="flex w-full items-center justify-center gap-2 rounded-md border border-edge py-2 font-medium hover:bg-white/5 disabled:opacity-40">
          <ClipboardCopy size={14} /> <span key={String(copied)} className="animate-pop">{copied ? "Copied" : "Copy chart summary"}</span>
        </button>
      </section>
    </Modal>
  );
}

/** Paste a key, and the service it is from is recognised where its style allows. */
function AddKey() {
  const [key, setKey] = useState("");
  const [from, setFrom] = useState<ProviderId | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const { set, toast } = useTerminal.getState();
  const provider = from && providerOf(from);
  const submit = async () => {
    if (busy || !key) return;
    if (!from) return setError("Choose which AI this key is from.");
    setBusy(true); setError("");
    const r = await changeKey("PUT", { provider: from, key });
    setBusy(false);
    if (!r.status) return setError(r.error ?? "That key can't be used.");
    setKey("");
    set({ ai: r.status });
    toast(`${AI_NAME} is now running on ${modelName(r.status.model)}.`);
  };
  return (
    <form className="space-y-3 border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label className="block font-semibold" htmlFor="ai-key">Paste your API key</label>
      <div className="field flex items-center rounded-lg border border-line bg-app pr-1">
        <input id="ai-key" type={visible ? "text" : "password"} value={key} maxLength={1000} autoComplete="off" spellCheck={false} placeholder="Any AI from the list below" aria-describedby="ai-key-note" aria-invalid={!!error}
          onChange={(e) => { const k = cleanKey(e.target.value); setKey(k); setError(""); const g = guessProvider(k); if (g) setFrom(g); }}
          className="tnum min-w-0 flex-1 bg-transparent px-3 py-2.5 text-[13px] outline-none placeholder:font-sans placeholder:text-muted" />
        <IconButton label={visible ? "Hide the key" : "Show the key"} data-tip={undefined} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={15} /> : <Eye size={15} />}</IconButton>
      </div>
      <div role="group" aria-label="Which AI the key is from" className="grid grid-cols-4 gap-1.5 max-sm:grid-cols-3">
        {PROVIDERS.map((p) => (
          <button key={p.id} type="button" aria-pressed={from === p.id} onClick={() => { setFrom(p.id); setError(""); }}
            className={`relative rounded-md border border-line px-1.5 py-1.5 text-xs font-medium ${from === p.id ? "text-app" : "hover:border-edge hover:bg-white/5"}`}>
            {from === p.id && <motion.span aria-hidden layoutId="key-from" className="absolute -inset-px rounded-md bg-fg" />}<span className="relative block truncate">{p.name}</span></button>
        ))}
      </div>
      {error && <p key={error} role="alert" className="animate-shake text-bear">{error}</p>}
      <button type="submit" disabled={!key || busy} className="flex h-10 w-full items-center justify-center rounded-lg bg-fg font-semibold text-app hover:bg-white disabled:opacity-40"><span key={String(busy)} className={busy ? "animate-glow" : "animate-pop"}>{busy ? `Checking with ${provider?.name}…` : "Connect"}</span></button>
      <p id="ai-key-note" className="text-pretty text-xs text-muted">
        {provider ? <>Need one? <a href={provider.keys} target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2">Get a key from {provider.name}</a>. </> : null}
        Your key is encrypted and kept only in this browser. Pages can&apos;t read it, and you can remove it here at any time.
      </p>
    </form>
  );
}

/** Change the model, or forget the key. */
function OwnKey() {
  const model = useTerminal((s) => s.ai.model);
  const { set, checkAi, toast } = useTerminal.getState();
  const [models, setModels] = useState<string[]>([]);
  const [trying, setTrying] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void keyModels().then(setModels); }, []);
  const change = async (next: string) => {
    setTrying(next); setError("");
    const r = await changeKey("PATCH", { model: next });
    setTrying(null);
    if (r.status) set({ ai: r.status }); else setError(r.error ?? "That model can't be used.");
  };
  return (
    <div className="space-y-3">
      <label className="block space-y-1.5"><span className="block text-xs text-muted">{trying ? "Checking that model…" : "Model"}</span>
        <select value={trying ?? model} disabled={!!trying || models.length < 2} onChange={(e) => void change(e.target.value)} className="field w-full rounded-lg border border-line bg-app px-2.5 py-2.5 disabled:opacity-60">
          {[...new Set([model, ...models])].map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
      {error && <p key={error} role="alert" className="animate-shake text-bear">{error}</p>}
      <HoldButton size="sm" holdTime={900} doneLabel="Key removed" className="w-full !text-xs" onHold={async () => { const r = await changeKey("DELETE"); if (r.error) return setError(r.error); await checkAi(); toast("Your key was removed from this browser."); }}>Hold to remove my key</HoldButton>
    </div>
  );
}
