"use client";
import { modelName } from "@/lib/aiProtocol";
import { useEffect, useRef, useState } from "react";
import { Eraser, PenLine } from "lucide-react";
import { AI_NAME } from "@/lib/brand";
import type { Block, Chat, Message } from "@/lib/types";
import { chartHandle } from "@/lib/chartHandle";
import { ticker } from "@/lib/symbols";
import { activeTab, useTerminal } from "@/store/terminal";
import BorderGlow from "../reactbits/BorderGlow";
import ShinyText from "../reactbits/ShinyText";
import ThoughtLine from "../reactbits/ThoughtLine";
import CallChip from "../reactbits/CallChip";
import SignalOrb from "../reactbits/SignalOrb";
import { EmberMark } from "../ui/Logo";
import { Composer } from "./Composer";

export function ChatView({ chat }: { chat: Chat }) {
  const list = useRef<HTMLDivElement>(null);
  const last = chat.messages[chat.messages.length - 1];
  const working = !!last && (!!last.thinking || !!last.streaming);
  // Follow the reply as it grows, unless the trader has scrolled up to read.
  const follow = useRef(true);
  useEffect(() => { follow.current = true; }, [chat.id, chat.messages.length]);
  useEffect(() => {
    if (follow.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat.id, chat.messages.length, last?.shown, last?.thinking, last?.blocks]);

  return (
    <>
      <h2 className="shrink-0 truncate border-b border-line px-4 py-2 text-[13px] font-medium">{chat.title}</h2>
      {working && <AnalysisBanner thinking={last.thinking} />}
      <div ref={list} role="log" aria-live="polite" aria-busy={!!last?.streaming} onScroll={(e) => { const t = e.currentTarget; follow.current = t.scrollHeight - t.scrollTop - t.clientHeight < 48; }} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {chat.messages.map((m) => (m.role === "user" ? <UserMessage key={m.id} m={m} /> : <AiMessage key={m.id} m={m} />))}
      </div>
      <div className="shrink-0 px-3 pb-1 pt-2"><Composer compact /></div>
    </>
  );
}

/** Shown while Ember is reading the chart or writing. */
function AnalysisBanner({ thinking }: { thinking?: string }) {
  const { symbol, timeframe } = useTerminal(activeTab);
  return (
    <div className="shrink-0 px-3 pt-2.5">
      <BorderGlow active sweeping borderRadius={8}>
        <div role="status" className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
          <SignalOrb size={22} state={thinking ? "thinking" : "speaking"} ariaLabel="" className="shrink-0" /><span className="flex-1 truncate"><ShinyText text={`${thinking ?? "Writing"}…`} speed={1.6} delay={0.3} glow={0} /></span><span className="tnum shrink-0 text-[11px] text-muted">{ticker(symbol)} · {timeframe}</span>
        </div>
      </BorderGlow>
    </div>
  );
}

/** Each step Ember reports while it works. Folds into "Thought for 3.2s" once the reply starts. */
function Thinking({ m }: { m: Message }) {
  const [steps, setSteps] = useState<string[]>([]);
  if (m.thinking && steps[steps.length - 1] !== m.thinking) setSteps([...steps, m.thinking]);
  if (!steps.length) return null;
  return <div className="text-muted"><ThoughtLine label={m.thinking ? `${m.thinking}…` : steps[steps.length - 1]} doneLabel="Thought for" glyph="none" working={!!m.thinking} steps={steps.length > 1 ? steps : undefined} fontSize={13} /></div>;
}

function UserMessage({ m }: { m: Message }) {
  return (
    <div className="ml-8 flex animate-pop origin-bottom-right flex-col items-end gap-1.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {m.image && <img src={m.image} alt="Attached chart" className="max-h-36 rounded-lg border border-line" />}
      <div className="whitespace-pre-wrap break-words rounded-xl border border-line bg-panel px-3 py-2 leading-5">{m.blocks.map((b) => ("text" in b ? b.text : ""))}</div>
    </div>
  );
}

function AiMessage({ m }: { m: Message }) {
  return (
    <article aria-label={`${AI_NAME}'s reply`} className="flex animate-view gap-2.5">
      <EmberMark size={15} className={`mt-0.5 ${m.thinking || m.streaming ? "animate-glow" : ""}`} />
      <div className="min-w-0 flex-1 space-y-2.5 leading-[1.55]">
        <Thinking m={m} />
        {m.blocks.slice(0, m.shown ?? m.blocks.length).map((b, i) => <div key={i} className="animate-rise"><BlockView b={b} /></div>)}
        {m.source && !m.streaming && m.shown === undefined && !m.thinking && <p className="animate-view text-[11px] text-muted">{m.source === "rules" ? "Rule-based reply" : `Written by ${modelName(m.model ?? "an AI model")}`}</p>}
      </div>
    </article>
  );
}

/** Renders **bold** and leaves everything else as plain text, so model output is never treated as HTML. */
function Rich({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/g).map((t, i) => (i % 2 ? <strong key={i} className="font-semibold">{t}</strong> : t))}</>;
}

function BlockView({ b }: { b: Block }) {
  const overlaysOn = useTerminal((s) => s.overlaysOn);
  const { set, showOverlays, toast } = useTerminal.getState();
  if (b.kind === "text") return <p className="text-pretty"><Rich text={b.text} /></p>;
  if (b.kind === "heading") return <h3 className="pt-1 font-semibold">{b.text}</h3>;
  if (b.kind === "list") return <ul className="space-y-1.5">{b.items.map((t) => <li key={t} className="relative pl-3.5 before:absolute before:left-0 before:top-[9px] before:h-px before:w-2 before:bg-ember"><Rich text={t} /></li>)}</ul>;
  if (b.kind === "levels") return (
    <ul className="stagger overflow-hidden rounded-xl border border-line bg-panel shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]" onMouseLeave={() => set({ highlight: null })}>
      {b.items.map((r) => (
        <li key={r.id} className="border-b border-line last:border-0">
          {/* Pointing at a row lights up the same level on the chart; pressing it brings that level into view. */}
          <button type="button" aria-label={`${r.label}, ${r.price}, ${r.distance}. Show on chart`} onMouseEnter={() => set({ highlight: r.id })} onFocus={() => set({ highlight: r.id })} onBlur={() => set({ highlight: null })}
            onClick={() => {
              if (!overlaysOn) showOverlays(true);
              if (!chartHandle.focus?.(r.id)) toast("That level isn't on the chart that's open now.");
            }}
            className="flat row group flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-white/[0.03] focus-visible:-outline-offset-2">
            <span className={`h-3.5 w-0.5 shrink-0 rounded-full ${r.tone === "bull" ? "bg-bull" : r.tone === "bear" ? "bg-bear" : "bg-muted"}`} />
            <span className="tnum min-w-0 flex-1 truncate text-xs">{r.label}</span>
            <span className="tnum shrink-0 rounded-sm border border-line bg-white/5 px-1.5 py-0.5 text-[11px] leading-4 group-hover:border-edge group-hover:bg-white/10">{r.price}</span>
            <span className="tnum w-14 shrink-0 text-right text-[11px] text-muted">{r.distance}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  // One button that always reflects the chart, so an old message never offers a stale action.
  return (
    <div className="flex flex-wrap items-center gap-2">
    <CallChip icon="edit" name="Chart levels" argument={overlaysOn ? "drawn" : "hidden"} status={overlaysOn ? "done" : "idle"} showTimer={false} size={28} radius={8} />
    <button type="button" onClick={() => showOverlays(!overlaysOn)} className="flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs hover:bg-white/5">
      {overlaysOn ? <><Eraser size={12} /> Clear from chart</> : <><PenLine size={12} className="text-ember" /> Draw on chart</>}
    </button>
    </div>
  );
}
