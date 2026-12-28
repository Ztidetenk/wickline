"use client";
import { type Account, askAccount, signOut, whoAmI } from "@/lib/account";
import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useShallow } from "zustand/react/shallow";
import { ChevronDown, PanelLeft, Plus, Settings, UserRound, X } from "lucide-react";
import { canOpen } from "@/lib/access";
import { BRAND } from "@/lib/brand";
import { formatSignedUsd, formatUsd } from "@/lib/format";
import { STARTING_CASH, equity, todayPnl, useTerminal } from "@/store/terminal";
import { useStill } from "@/lib/motion";
import { ticker } from "@/lib/symbols";
import { MARKET_TEXT, marketState } from "@/lib/marketStatus";
import { KEYS } from "@/lib/shortcuts";
import CountUp from "./reactbits/CountUp";
import Counter from "./reactbits/Counter";
import HoldButton from "./reactbits/HoldButton";
import RubberSegment from "./reactbits/RubberSegment";
import { IconButton } from "./ui/IconButton";
import { Logo } from "./ui/Logo";
import { MenuItem, MenuLabel, MenuRule, SwitchRow, Popover } from "./ui/Popover";
import { StatusDot } from "./ui/StatusDot";
import { tip } from "./ui/Tooltips";

/** Keeps the open chart's tab in view when there are more tabs than fit. */
const showTab = (el: HTMLDivElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });

export function Header() {
  const { sidebarOpen, tabs, active, feed, set, closeTab } = useTerminal(useShallow((s) => ({ sidebarOpen: s.sidebarOpen, tabs: s.tabs, active: s.activeTab, feed: s.feed, set: s.set, closeTab: s.closeTab })));
  const shown = tabs.filter((t) => canOpen(t.symbol));
  return (
    <header className="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-chrome px-2">
      <IconButton label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} keys={KEYS.sidebar} onClick={() => set({ sidebarOpen: !sidebarOpen })}><PanelLeft size={16} /></IconButton>
      <h1 className="text-sm font-semibold">
        <Link href="/" aria-label={`${BRAND}, home page`} className="logo-host mr-1 flex items-center gap-2 rounded-md bg-none px-1 py-1 transition-[background-color,scale] duration-200 hover:bg-white/5 active:scale-95">
          <Logo size={18} />
          <span className="hidden sm:block">{BRAND}</span>
        </Link>
      </h1>

      <nav aria-label="Chart tabs" className="no-bar flex h-full min-w-0 flex-1 items-center overflow-x-auto">
        <AnimatePresence initial={false}>
        {shown.map((t) => {
          const on = t.id === active;
          const state = marketState(t.symbol, on ? feed : undefined);
          return (
            <motion.div key={t.id} ref={on ? showTab : undefined} initial={{ width: 0, opacity: 0 }} animate={{ width: "auto", opacity: 1 }} exit={{ width: 0, opacity: 0, transition: { duration: 0.16 } }}
              className={`group relative flex h-full shrink-0 items-center overflow-clip whitespace-nowrap border-r border-line transition-colors ${on ? "bg-white/[0.04]" : "hover:bg-white/[0.03]"}`}>
              <button type="button" aria-current={on ? "page" : undefined} onClick={() => set({ activeTab: t.id })} {...tip(MARKET_TEXT[state])}
                className={`flat row flex h-full items-center gap-2 pl-3 ${shown.length > 1 ? "pr-7" : "pr-3"} text-[13px] ${on ? "text-fg" : "text-muted hover:text-fg"}`}>
                <StatusDot state={state} />
                <span className="font-medium">{ticker(t.symbol)}</span>
                <span className="tnum text-[11px] text-muted">{t.timeframe}</span>
              </button>
              {shown.length > 1 && (
                <button type="button" aria-label={`Close ${ticker(t.symbol)} ${t.timeframe}`} onClick={() => closeTab(t.id)}
                  className="absolute right-1.5 rounded-sm p-0.5 text-muted opacity-0 hover:bg-white/10 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"><X size={12} /></button>
              )}
              {on && <motion.span layoutId="tab-line" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-fg" />}
            </motion.div>
          );
        })}
        </AnimatePresence>
        <IconButton label="New chart tab" className="ml-1" onClick={() => set({ dialog: "newTab" })}><Plus size={14} /></IconButton>
      </nav>

      <FeedbackMenu />
      <SettingsMenu />
      <AccountMenu />
    </header>
  );
}

function FeedbackMenu() {
  const toast = useTerminal((s) => s.toast);
  const [kind, setKind] = useState("Idea");
  const [text, setText] = useState("");
  return (
    <Popover align="end" width={280} label="Feedback"
      trigger={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-expanded={open}
          className="hidden h-7 items-center gap-1 rounded-md px-2 text-muted hover:bg-white/5 hover:text-fg sm:flex">
          Feedback <ChevronDown size={13} />
        </button>
      )}>
      {(close) => (
        <form className="space-y-2 p-2" onSubmit={async (e) => {
          e.preventDefault();
          try { await navigator.clipboard.writeText(`[${kind}] ${text.trim()}`); toast("Feedback copied. Paste it wherever you track issues."); setText(""); close(); }
          catch { toast("Your browser blocked the clipboard. Select the text and copy it."); }
        }}>
          <RubberSegment aria-label="Type" size="sm" radius={9} inset={3} className="w-full" value={kind} items={["Idea", "Bug", "Praise"].map((k) => ({ value: k, label: k }))} onChange={setKind} />
          <textarea aria-label="Your feedback" autoFocus rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened, or what would help?"
            className="field w-full resize-none rounded-md border border-line bg-app p-2 placeholder:text-muted" />
          <button disabled={!text.trim()} className="w-full rounded-md bg-fg py-1.5 font-medium text-app disabled:opacity-40">Copy feedback</button>
        </form>
      )}
    </Popover>
  );
}

function SettingsMenu() {
  const s = useTerminal();
  const still = useStill();
  return (
    <Popover align="end" width={260} label="Settings"
      trigger={({ open, toggle }) => <IconButton label="Settings" aria-expanded={open} onClick={toggle}><Settings size={16} /></IconButton>}>
      {(close) => (
        <>
          <MenuLabel>Your name</MenuLabel>
          <div className="px-2 pb-2">
            <input aria-label="Your name" value={s.username} maxLength={24} onChange={(e) => s.set({ username: e.target.value })}
              className="field w-full rounded-md border border-line bg-app px-2 py-1.5" />
          </div>
          <MenuRule />
          <SwitchRow checked={s.showVolume} onChange={(showVolume) => s.set({ showVolume })}>Volume bars</SwitchRow>
          <SwitchRow checked={s.showWatermark} onChange={(showWatermark) => s.set({ showWatermark })}>Symbol watermark</SwitchRow>
          <SwitchRow checked={!still} onChange={(animations) => s.set({ animations, motionAsked: true })}>Animations</SwitchRow>
          <SwitchRow checked={s.forceSimulated} onChange={(forceSimulated) => s.set({ forceSimulated })}>Use simulated crypto prices</SwitchRow>
          <MenuRule />
          <MenuItem onClick={() => { close(); s.set({ dialog: "setup" }); }}>Edit trading profile</MenuItem>
        </>
      )}
    </Popover>
  );
}

function AccountMenu() {
  const fills = useTerminal((s) => s.fills.length);
  const resetAccount = useTerminal((s) => s.resetAccount);
  const eq = useTerminal(equity);
  const today = useTerminal(todayPnl);
  const name = useTerminal((s) => s.username.trim());
  const [who, setWho] = useState<Account | null>(null);
  const email = who?.email;
  const [leaving, setLeaving] = useState(false);
  return (
    <Popover align="end" width={240} label="Paper account"
      trigger={({ open, toggle }) => (
        <button type="button" aria-label="Paper account" {...tip("Paper account")} aria-expanded={open} onClick={() => { toggle(); if (!open) { setLeaving(false); void whoAmI().then(setWho); } }}
          className="grid size-6 shrink-0 place-items-center rounded-full border border-line bg-white/5 text-muted hover:text-fg"><UserRound size={13} /></button>
      )}>
      {() => email && leaving ? <DeleteAccount key="leave" email={email} google={!!who.google} onBack={() => setLeaving(false)} /> : (
        <>
          {name && <MenuLabel>{name}</MenuLabel>}
          <dl className="grid grid-cols-2 gap-y-1.5 p-2 text-[13px]">
            <dt className="text-muted">Paper equity</dt><dd className="tnum text-right"><Counter value={eq} prefix="$" decimals={2} fontSize={13} motionBlur={false} /></dd>
            <dt className="text-muted">Today&apos;s P&amp;L</dt>
            <dd className={`tnum text-right ${today >= 0 ? "text-bull" : "text-bear"}`}>{formatSignedUsd(today)}</dd>
            <dt className="text-muted">Total P&amp;L</dt>
            <dd className={`tnum text-right ${eq >= STARTING_CASH ? "text-bull" : "text-bear"}`}>{formatSignedUsd(eq - STARTING_CASH)}</dd>
            <dt className="text-muted">Orders filled</dt><dd className="tnum text-right">{fills}</dd>
          </dl>
          <MenuRule />
          <HoldButton size="sm" holdTime={1100} onHold={resetAccount} doneLabel="Account reset" className="w-full !text-xs">Hold to reset to {formatUsd(STARTING_CASH)}</HoldButton>
          {email && (
            <>
              <MenuRule />
              <p className="truncate px-2 py-1.5 text-[12px] text-muted" title={email}>{email}</p>
              <MenuItem onClick={() => void signOut().then(() => location.assign("/"))}>Sign out</MenuItem>
              <MenuItem onClick={() => setLeaving(true)}>Delete account</MenuItem>
            </>
          )}
        </>
      )}
    </Popover>
  );
}

/**
 * Asks for the password again, so nobody can delete an account just by finding the page open. Google accounts must have just signed in.
 * It takes the whole menu, because lower down a phone's keyboard covers the button.
 */
function DeleteAccount({ email, google, onBack }: { email: string; google: boolean; onBack: () => void }) {
  const [password, setPassword] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  return (
    <form className="roll w-full space-y-2 p-2" onSubmit={async (e) => {
      e.preventDefault();
      setState({ busy: true });
      const r = await askAccount({ action: "delete", ...(google ? {} : { password }) });
      if (r.error) setState({ error: r.error }); else location.assign("/");
    }}>
      <p className="truncate text-[13px] font-medium" title={email}>Delete {email}</p>
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      {google ? <p className="text-[12px] leading-snug text-muted">This deletes your Wickline account for good. Your Google account stays as it is.</p> : <label className="block text-[12px] leading-snug text-muted">Your password, to delete the account for good
        <input type="password" autoFocus enterKeyHint="go" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className="field mt-1.5 w-full rounded-md border border-line bg-app px-2 py-1.5 text-[13px] text-fg pointer-coarse:text-base" />
      </label>}
      {state.error && <p role="alert" className="text-[12px] leading-snug text-bear">{state.error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onBack} disabled={state.busy} className="flex-1 rounded-md bg-white/5 py-1.5 text-[13px] transition-[background-color,scale] hover:bg-white/10 active:scale-[0.97] disabled:opacity-40 pointer-coarse:py-2.5">Cancel</button>
        <button disabled={(!google && !password) || state.busy} className="flex-1 rounded-md bg-bear/15 py-1.5 text-[13px] font-medium text-bear transition-[background-color,scale] hover:bg-bear/25 active:scale-[0.97] disabled:opacity-40 pointer-coarse:py-2.5">{state.busy ? "Deleting" : "Delete"}</button>
      </div>
    </form>
  );
}
