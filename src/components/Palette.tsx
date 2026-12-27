"use client";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Bell, ChartSpline, Clock3, History, Layers, List, PanelLeft, Search, SlidersHorizontal, X } from "lucide-react";
import { examples, sections } from "@/lib/access";
import { AI_NAME } from "@/lib/brand";
import { COMMANDS } from "@/lib/ember";
import { formatNumber, formatPct, formatPrice } from "@/lib/format";
import { INDICATORS } from "@/lib/indicators";
import { layersFor } from "@/lib/layers";
import { searchStocks } from "@/lib/market";
import { KEYS, type Keys } from "@/lib/shortcuts";
import { SYMBOLS, TIMEFRAMES, exchangeOf, marketOf, ticker, type SymbolInfo } from "@/lib/symbols";
import { MAX_ORDER, MIN_ORDER } from "@/lib/validate";
import { activeTab, livePrice, useTerminal } from "@/store/terminal";
import AnimatedList, { type AnimatedListEntry } from "./reactbits/AnimatedList";
import { togglePanel, toggleReplay } from "./Shortcuts";
import { CoinIcon } from "./ui/CoinIcon";
import { Kbd } from "./ui/Kbd";
import { EmberMark } from "./ui/Logo";
import { Modal } from "./ui/Modal";
import { Tick } from "./ui/Tick";

interface Entry extends AnimatedListEntry { id: string; run: () => void; symbol?: SymbolInfo; keys?: Keys; hint?: string; section: string; words: string }
type Found = { q: string; results: SymbolInfo[]; note: string };
const MARKET_LABEL = { india: "India", us: "US stock", crypto: "Crypto" } as const;

const cryptoMatches = (q: string) => SYMBOLS.filter((x) => `${x.id} ${x.name}`.toLowerCase().includes(q.toLowerCase()));

async function findSymbols(q: string, signal?: AbortSignal): Promise<Found> {
  const coins = cryptoMatches(q);
  try {
    const { results, missing } = await searchStocks(q, signal);
    const exact = results.filter((x) => ticker(x.id).toLowerCase() === q.toLowerCase());
    return { q, results: [...exact, ...coins, ...results.filter((x) => !exact.includes(x))], note: missing.length ? `${missing[0]} stocks can't be searched right now.` : "" };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { q, results: coins, note: "Stocks can't be searched right now. Try again in a moment." };
  }
}

/** "buy 500", "sell $2k": an amount typed after the side. */
function typedOrder(q: string) {
  const m = /^(buy|sell)\s+\$?(\d+(?:\.\d+)?)(k?)$/i.exec(q);
  if (!m) return null;
  const usd = Number(m[2]) * (m[3] ? 1000 : 1);
  return usd >= MIN_ORDER && usd <= MAX_ORDER ? { side: m[1].toLowerCase() as "buy" | "sell", usd } : null;
}

function actions(q: string, ask: (prompt: string) => void): Entry[] {
  const s = useTerminal.getState();
  const tab = activeTab(s);
  const name = ticker(tab.symbol);
  const typed = typedOrder(q);
  const usd = typed?.usd ?? s.orderUsd;
  const money = `$${formatNumber(usd, usd % 1 ? 2 : 0)}`;
  const order = (side: "buy" | "sell"): Entry => ({
    id: side, section: "Paper trading", icon: side === "buy" ? <ArrowUpRight size={15} className="text-bull" /> : <ArrowDownRight size={15} className="text-bear" />,
    title: `${side === "buy" ? "Buy" : "Sell"} ${money} of ${name} at market`, hint: "Paper", words: `${side} order market trade paper`,
    run: () => { s.set({ orderUsd: usd, dialog: null }); useTerminal.getState().placeOrder(side); },
  });
  if (typed) return [order(typed.side)];
  const view = (id: string, title: string, icon: ReactNode, words: string, run: () => void, keys?: Keys): Entry =>
    ({ id, section: "View", title, icon, words, keys, run: () => { s.set({ dialog: null }); run(); } });
  return [
    ...COMMANDS.map((c): Entry => ({ id: c.cmd, section: AI_NAME, icon: <EmberMark size={13} />, title: c.hint, hint: c.cmd, words: `${c.cmd} ${c.cmd.slice(1)} ${c.hint} ember ask`, run: () => ask(c.prompt) })),
    ...TIMEFRAMES.map((t): Entry => ({
      id: `tf-${t}`, section: "Timeframe", icon: <Clock3 size={14} />, title: `Switch to ${t}`, hint: t === tab.timeframe ? "Current" : undefined, words: `timeframe switch ${t}`,
      run: () => { s.set({ rangeRequest: null }); s.updateTab({ timeframe: t }); },
    })),
    order("buy"), order("sell"),
    ...(s.positions[tab.symbol] ? [{ id: "flatten", section: "Paper trading", icon: <X size={14} />, title: `Close the ${name} position`, hint: "Paper", words: "close flatten exit position trade paper", run: () => { s.set({ dialog: null }); s.closePosition(tab.symbol); } }] : []),
    ...layersFor(tab.symbol).map((l): Entry => ({
      id: `layer-${l.id}`, section: `${AI_NAME}'s drawings`, icon: <Layers size={14} />, title: `${s.overlaysOn && s.groups[l.id] ? "Hide" : "Show"} ${l.label}`, hint: l.hint,
      words: `show hide toggle layer drawings ${l.label} ${l.hint}`, run: () => { s.set({ dialog: null }); s.toggleLayer(l.id); },
    })),
    ...INDICATORS.map((i): Entry => ({
      id: `ind-${i.id}`, section: "Indicators", icon: <ChartSpline size={14} />, title: `${s.indicators.includes(i.id) ? "Remove" : "Add"} ${i.label}`, hint: i.hint,
      words: `add remove indicator ${i.label} ${i.id}`, run: () => { s.set({ dialog: null }); s.toggleIndicator(i.id); },
    })),
    view("sidebar", `${s.sidebarOpen ? "Hide" : "Show"} ${AI_NAME}`, <PanelLeft size={14} />, "sidebar ember chat hide show", () => s.set({ sidebarOpen: !s.sidebarOpen }), KEYS.sidebar),
    view("watchlist", "Watchlist", <List size={14} />, "watchlist panel", () => togglePanel("watchlist"), KEYS.watchlist),
    view("alerts", "Alerts", <Bell size={14} />, "alerts panel price", () => togglePanel("alerts"), KEYS.alerts),
    view("replay", s.replay ? "Exit replay" : "Replay the last 120 bars", <History size={14} />, "replay bars history", () => (s.replay ? s.stopReplay() : toggleReplay()), s.replay ? undefined : KEYS.replay),
    view("ticket", `${s.tradeOpen ? "Hide" : "Show"} the trading panel`, <SlidersHorizontal size={14} />, "trading panel paper hide show", () => s.set({ tradeOpen: !s.tradeOpen })),
  ];
}

export function Palette({ mode, onClose }: { mode: "palette" | "symbol" | "newTab"; onClose: () => void }) {
  const added = useTerminal((s) => s.added);
  const listId = useId();
  const [text, setText] = useState("");
  const [pick, setPick] = useState(0);
  const q = text.trim();
  const [found, setFound] = useState<Found>({ q: "", results: [], note: "" });
  useEffect(() => {
    if (!q) return;
    const ctl = new AbortController();
    const t = setTimeout(() => { findSymbols(q, ctl.signal).then((f) => { if (!ctl.signal.aborted) setFound(f); }).catch(() => {}); }, 180);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  const searching = !!q && found.q !== q;

  const entries = useMemo(() => {
    const open = (x: SymbolInfo, section: string): Entry => ({ id: x.id, section, symbol: x, title: x.name, words: "", run: () => useTerminal.getState().openSymbol(x, mode === "newTab") });
    const ask = (prompt: string) => { const s = useTerminal.getState(); s.set({ dialog: null, sidebarOpen: true }); void s.sendMessage(prompt); };
    let list: Entry[];
    if (!q) {
      const every = sections().map((x) => ({ label: x.label, symbols: [...x.symbols, ...added.filter((i) => marketOf(i.id) === x.market)] }));
      list = mode === "palette" ? [...actions("", ask), ...every.flatMap((x) => x.symbols.map((i) => open(i, x.label)))] : every.flatMap((x) => x.symbols.map((i) => open(i, x.label)));
    } else {
      const tokens = q.toLowerCase().split(/\s+/);
      const hits = mode !== "palette" ? [] : typedOrder(q) ? actions(q, ask) : actions(q, ask).filter((a) => { const words = a.words.toLowerCase().split(/[\s/]+/); return tokens.every((t) => t === "/" || words.some((w) => w.startsWith(t.replace(/^\//, "")))); });
      const symbols = (searching ? (found.results.length ? found.results : cryptoMatches(q)) : found.results).map((x) => open(x, "Symbols"));
      const exact = symbols.filter((x) => ticker(x.id).toLowerCase() === q.toLowerCase());
      list = [...exact, ...hits, ...symbols.filter((x) => !exact.includes(x))];
    }
    return list.map((e, i) => (e.section !== list[i - 1]?.section ? { ...e, heading: e.section } : e));
  }, [q, mode, added, found, searching]);

  const selected = Math.min(pick, entries.length - 1);
  const submit = async () => {
    const e = entries[selected];
    // Enter can come before the search does. Unless a command is chosen, wait for results that match what was typed.
    if (searching && (!e || e.symbol) && pick === 0) {
      const { results } = await findSymbols(q);
      if (results[0] && useTerminal.getState().dialog) useTerminal.getState().openSymbol(results[0], mode === "newTab");
    } else e?.run();
  };

  return (
    <Modal bare width={560} title={mode === "newTab" ? "Open a new chart" : mode === "symbol" ? "Change symbol" : "Command palette"} onClose={onClose} className="!mt-[12dvh]">
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        <Search size={16} className={`shrink-0 ${q ? "scale-110 -rotate-12 text-fg" : "text-muted"} ${searching ? "animate-glow" : ""}`} />
        <input autoFocus role="combobox" aria-expanded aria-controls={listId} aria-autocomplete="list" aria-activedescendant={selected >= 0 ? `${listId}-${selected}` : undefined}
          aria-label={mode === "palette" ? "Search symbols and commands" : "Search symbols"} maxLength={60} value={text}
          placeholder={mode === "newTab" ? `Which chart? ${examples()}` : mode === "symbol" ? examples() : "Symbol, timeframe, /command, or “buy 500”"}
          onChange={(e) => { setText(e.target.value); setPick(0); }}
          onKeyDown={(e) => {
            const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (step && entries.length) { e.preventDefault(); setPick((selected + step + entries.length) % entries.length); }
            if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
          }}
          className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted" />
        <Kbd keys={["Esc"]} />
      </div>
      <AnimatedList id={listId} label="Results" items={entries} selectedIndex={selected} onSelectedIndexChange={setPick} onItemSelect={(e) => (e as Entry).run()} maxHeight="min(440px, 58dvh)"
        renderItem={(e) => <Row e={e as Entry} />} />
      {q && !entries.length && <p role="status" className="animate-view px-4 pb-6 pt-3 text-center text-muted">{searching ? "Searching…" : found.note || <>Nothing matches &ldquo;{q}&rdquo;. Try the company&apos;s name or its exchange symbol.</>}</p>}
      {q && !searching && found.note && entries.length > 0 && <p role="status" className="border-t border-line px-4 py-2 text-center text-xs text-muted">{found.note}</p>}
    </Modal>
  );
}

function Row({ e }: { e: Entry }) {
  if (e.symbol) return <SymbolRow info={e.symbol} />;
  return (
    <div className="flex h-9 items-center gap-3 px-2.5">
      <span className="grid w-5 place-items-center text-muted">{e.icon}</span>
      <span className="min-w-0 flex-1 truncate">{e.title}</span>
      {e.hint && <span className={`shrink-0 text-xs text-muted ${e.hint.startsWith("/") ? "font-mono" : ""}`}>{e.hint}</span>}
      {e.keys && <Kbd keys={e.keys} />}
    </div>
  );
}

export function SymbolRow({ info }: { info: SymbolInfo }) {
  const { id } = info;
  const price = useTerminal((s) => livePrice(s, id));
  const pct = useTerminal((s) => s.tickers[id]?.changePct);
  const market = marketOf(id);
  return (
    <div className="flex h-11 items-center gap-3 px-2.5">
      <CoinIcon symbol={id} size={20} />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium leading-[18px]">{ticker(id)}</span>
        {(market !== "crypto" || info.name !== ticker(id)) && <span className="block truncate text-[11px] leading-4 text-muted">{market === "india" ? `${exchangeOf(id)} · ` : ""}{info.name}</span>}</span>
      {price === null ? <span className="text-xs text-muted">{market === "india" ? exchangeOf(id) : MARKET_LABEL[market]}</span> : (
        <span className="tnum text-right text-[11px] leading-4"><Tick value={price}>{formatPrice(price, id)}</Tick><br />
          <span className={pct === undefined ? "text-muted" : pct >= 0 ? "text-bull" : "text-bear"}>{pct === undefined ? "–" : formatPct(pct)}</span></span>
      )}
    </div>
  );
}
