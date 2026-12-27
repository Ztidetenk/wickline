"use client";
import { useState } from "react";
import { Plug } from "lucide-react";
import { modelName } from "@/lib/aiProtocol";
import { AI_NAME } from "@/lib/brand";
import { statusLine } from "@/lib/ember";
import { MARKET_TEXT, marketState } from "@/lib/marketStatus";
import { ticker } from "@/lib/symbols";
import { activeTab, buildContext, useTerminal } from "@/store/terminal";
import BlurText from "../reactbits/BlurText";
import DecryptedText from "../reactbits/DecryptedText";
import FadeContent from "../reactbits/FadeContent";
import SignalOrb from "../reactbits/SignalOrb";
import { StatusDot } from "../ui/StatusDot";
import { Composer } from "./Composer";

export function Welcome() {
  const { symbol, timeframe } = useTerminal(activeTab);
  const state = marketState(symbol, useTerminal((s) => s.feed));
  const line = useTerminal((s) => { const ctx = buildContext(s); return ctx ? statusLine(ctx) : null; });
  const ai = useTerminal((s) => s.ai);
  const [listening, setListening] = useState(false);
  const { set } = useTerminal.getState();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pt-4">
      <FadeContent className="flex flex-col gap-3">
        <header className="space-y-2.5 px-1">
          <div className="flex items-center gap-2.5">
            <SignalOrb size={44} state={listening ? "listening" : line ? "idle" : "thinking"} ariaLabel={listening ? `${AI_NAME} is listening` : AI_NAME} className="-ml-1 shrink-0" />
            <span key={`${symbol} ${timeframe}`} className="tnum flex min-w-0 animate-pop items-center gap-1.5 rounded-sm border border-line bg-white/[0.03] px-2 py-1 text-[11px] leading-none">
              <StatusDot state={state} /><span className="truncate">{ticker(symbol)} · {timeframe} · {MARKET_TEXT[state]}</span>
            </span>
          </div>
          <h2 className="text-[15px] font-medium leading-[1.45]">
            {/* The key replays the reveal for each new chart, never for a price change. */}
            <BlurText blur={0} key={`${symbol} ${timeframe} ${!!line}`} text={line ?? (state === "offline" ? "Prices for this chart couldn't be loaded." : "Reading the chart…")} />
          </h2>
        </header>
      </FadeContent>
    </div>
    <div className="shrink-0 px-3 pb-1 pt-3">
      <button type="button" onClick={() => set({ dialog: "connect" })} className="flat row mb-1.5 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-muted hover:bg-white/5 hover:text-fg">
        {ai.state === "connected" ? <><i className="mx-1 size-1.5 shrink-0 rounded-full bg-bull" /><span className="truncate">Running on <DecryptedText key={ai.model} text={modelName(ai.model)} animateOn="view" sequential speed={28} /></span></> : <><Plug size={13} className="shrink-0" /> Connect your AI</>}
      </button>
      <Composer onListening={setListening} />
    </div>
    </div>
  );
}
