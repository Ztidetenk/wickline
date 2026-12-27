import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import type {
  Block, Candle, Chat, Drawing, Fill, HigherTimeframe, Message, OverlayGroup, Position, PriceAlert, ReplyMode,
  SmcResult, Timeframe, Tool, TraderProfile,
} from "@/lib/types";
import { applyMotion } from "@/lib/motion";
import type { Ticker } from "@/lib/market";
import { analyse, higherTimeframe } from "@/lib/smc";
import { CooldownError, askModel, fetchAiStatus, messageText, parseBlocks } from "@/lib/ai";
import { modelName, type AiStatus } from "@/lib/aiProtocol";
import { COMMANDS, chartContext, detectIntent, levelItems, reply, type ChartContext } from "@/lib/ember";
import { formatPrice, formatSignedUsd, formatUsd, uid } from "@/lib/format";
import { SECTIONS, exchangeOf, marketOf, remember, ticker, type SymbolInfo } from "@/lib/symbols";
import { AI_NAME } from "@/lib/brand";
import { INDICATOR_IDS, type IndicatorId } from "@/lib/indicators";
import { keyName } from "@/lib/shortcuts";
import { OrderSchema, readSaved } from "@/lib/validate";

export interface ChartTab { id: string; symbol: string; timeframe: Timeframe }
export interface Toast { id: string; text: string; tone: "info" | "bull" | "bear" }
export type RightPanel = "watchlist" | "alerts" | "objects" | null;
export type Dialog = "palette" | "symbol" | "newTab" | "setup" | "connect" | null;
/** "open" and "closed" are for exchanges with trading hours, whose prices are refreshed rather than streamed. */
export type FeedStatus = "loading" | "live" | "reconnecting" | "simulated" | "open" | "closed" | "unavailable";

export const STARTING_CASH = 10_000;
const ALL_LAYERS = { levels: true, open: true, fvg: true, structure: true };
const EMPTY_SMC: SmcResult = { trend: "ranging", atr: 0, levels: [], fvgs: [], structure: [], swingHigh: null, swingLow: null };

interface State {
  /* layout */
  sidebarOpen: boolean;
  sidebarWidth: number | null;
  rightPanel: RightPanel;
  dialog: Dialog;
  toasts: Toast[];

  /* chart */
  tabs: ChartTab[];
  activeTab: string;
  candles: Candle[];
  hourly: Candle[];
  /** Changes whenever the whole series is replaced, so the chart knows to call setData. */
  dataKey: string;
  feed: FeedStatus;
  forceSimulated: boolean;
  smc: SmcResult;
  htf: HigherTimeframe | null;
  tickers: Record<string, Ticker>;
  /** Stocks opened from search, kept in the watchlist. */
  added: SymbolInfo[];
  /** Rupees per US dollar. */
  usdInr: number | null;
  showVolume: boolean;
  /** Switched-on indicators, always in the menu's order. */
  indicators: IndicatorId[];
  showWatermark: boolean;
  /** Whether Wickline may animate. Null follows the computer's own setting. */
  animations: boolean | null;
  /** The one-time notice about still animations has been answered. */
  motionAsked: boolean;
  /** Visible span requested by the 1D / 7D / ... buttons, applied once data is in. */
  rangeRequest: { label: string; timeframe: Timeframe; seconds: number | null; nonce: number } | null;
  replay: { index: number; playing: boolean } | null;

  /* Ember overlays */
  overlaysOn: boolean;
  groups: Record<OverlayGroup, boolean>;
  layerOpacity: number;
  revealNonce: number;
  highlight: string | null;

  /* drawings, keyed by symbol */
  tool: Tool;
  drawings: Record<string, Drawing[]>;
  /** What "delete my drawings" last took off each chart, so undo can put it back. */
  deleted: Record<string, Drawing[]>;
  savedDrawings: Record<string, Drawing[]>;
  unsaved: boolean;
  magnet: boolean;
  locked: boolean;
  hideDrawings: boolean;

  /* paper trading */
  tradeOpen: boolean;
  /** Where the trading panel is docked, and whether it is folded to a pill. */
  ticket: { side: "left" | "right"; y: number; folded: boolean };
  cash: number;
  orderUsd: number;
  positions: Record<string, Position>;
  fills: Fill[];
  alerts: PriceAlert[];
  agents: { levels: boolean; structure: boolean };

  /* Ember chat */
  chatTab: "chat" | "all";
  chats: Chat[];
  activeChat: string | null;
  folders: string[];
  draftFolder: string | null;
  mode: ReplyMode;
  ai: AiStatus;
  /** When Ember's AI can be asked again after too many questions. Milliseconds, or 0. */
  cooldownUntil: number;
  username: string;
  profile: TraderProfile | null;
  onboardingDismissed: boolean;

  set: (p: Partial<State>) => void;
  toast: (text: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: string) => void;

  addTab: (symbol: string) => void;
  /** Opens a symbol here or in a new tab, and adds it to the watchlist if it is new. */
  openSymbol: (s: SymbolInfo, newTab?: boolean) => void;
  removeAdded: (id: string) => void;
  closeTab: (id: string) => void;
  updateTab: (p: Partial<Pick<ChartTab, "symbol" | "timeframe">>) => void;
  loadSeries: (key: string, candles: Candle[], hourly: Candle[], feed: FeedStatus) => void;
  pushCandle: (c: Candle) => void;
  setHourly: (h: Candle[]) => void;

  startReplay: () => void;
  stepReplay: () => void;
  stopReplay: () => void;

  showOverlays: (on: boolean) => void;
  toggleLayer: (id: OverlayGroup) => void;
  toggleIndicator: (id: IndicatorId) => void;
  addDrawing: (d: Drawing) => void;
  removeDrawing: (id: string) => void;
  undoDrawing: () => void;
  clearDrawings: () => void;
  saveDrawings: () => void;

  placeOrder: (side: "buy" | "sell") => void;
  closePosition: (symbol: string, why?: string) => void;
  /** Sets or removes the prices that close a position on their own. */
  setExits: (symbol: string, exits: { stop?: number | null; target?: number | null }) => boolean;
  addTickers: (t: Record<string, Ticker>) => void;
  resetAccount: () => void;

  sendMessage: (text: string, image?: string) => void;
  stopReply: () => void;
  checkAi: () => Promise<AiStatus>;
  newChat: () => void;
  deleteChat: (id: string) => void;
}

const firstTab: ChartTab = { id: "tab-1", symbol: "BTCUSDT", timeframe: "15m" };

const seedChat: Chat = {
  id: "seed", title: "BTC 15m chart", folder: null, updatedAt: 0,
  messages: [
    { id: "s1", role: "user", blocks: [{ kind: "text", text: "What do the lines on my chart mean?" }] },
    { id: "s2", role: "ai", blocks: [
      { kind: "text", text: "I mark three kinds of things, and I recalculate them when a bar closes." },
      { kind: "list", items: [
        "PDH and PDL: the previous day's high and low. Midnight Open: the 00:00 New York price.",
        "FVG: a gap left by a fast three-bar move that price has not traded back through.",
        "BOS and MSS: a close beyond a swing point. BOS goes with the trend. MSS goes against it.",
      ] },
      { kind: "text", text: "Ask me to look at the chart for current prices." },
    ] },
  ],
};

export const activeTab = (s: State) => s.tabs.find((t) => t.id === s.activeTab) ?? s.tabs[0];

/** Bars on screen: everything, or up to the replay cursor. */
export const visibleCandles = (s: Pick<State, "candles" | "replay">) =>
  s.replay ? s.candles.slice(0, s.replay.index + 1) : s.candles;

/** Most recent live price for a symbol. Never the replay price. */
export function livePrice(s: State, symbol: string): number | null {
  if (activeTab(s).symbol === symbol && s.candles.length) return s.candles[s.candles.length - 1].close;
  return s.tickers[symbol]?.price ?? null;
}

/** Dollars for one unit of the symbol's own currency. Null until the rupee rate has loaded. */
export const usdRate = (s: Pick<State, "usdInr">, symbol: string) => (marketOf(symbol) !== "india" ? 1 : s.usdInr ? 1 / s.usdInr : null);

/** What a position was worth when it was opened, in dollars at today's exchange rate. */
export const positionUsd = (s: State, pos: Position) => pos.qty * pos.entry * (usdRate(s, pos.symbol) ?? 0);

/** Profit or loss in dollars. */
export function unrealised(s: State, symbol: string) {
  const pos = s.positions[symbol];
  const price = livePrice(s, symbol);
  if (!pos || price === null) return 0;
  return (price - pos.entry) * pos.qty * (pos.side === "long" ? 1 : -1) * (usdRate(s, symbol) ?? 0);
}

/** Everything Ember computes from the bars, on this timeframe and the next one up. */
function study(candles: Candle[], hourly: Candle[], { symbol, timeframe }: ChartTab, feed: FeedStatus) {
  const done = feed === "closed";
  return { smc: analyse(candles, hourly, { session: marketOf(symbol) === "india", done }), htf: higherTimeframe(candles, hourly, timeframe, done) };
}

/** What today's closed trades made, plus what the open ones are worth right now. */
export function todayPnl(s: State) {
  const midnight = new Date().setHours(0, 0, 0, 0) / 1000;
  return s.fills.reduce((sum, f) => sum + (f.time >= midnight ? f.pnl ?? 0 : 0), 0) + Object.keys(s.positions).reduce((sum, id) => sum + unrealised(s, id), 0);
}

export const equity = (s: State) =>
  s.cash + Object.keys(s.positions).reduce((sum, sym) => sum + unrealised(s, sym), 0);

export function buildContext(s: State): ChartContext | null {
  const candles = visibleCandles(s);
  if (candles.length < 30) return null;
  const { symbol, timeframe } = activeTab(s);
  return { symbol, timeframe, candles, indicators: s.indicators, smc: s.smc, htf: s.htf, profile: s.profile, mode: s.mode, equity: equity(s), simulated: s.feed === "simulated", closed: s.feed === "closed" };
}

/** The store changes on every tick, so writes are batched and unchanged values are skipped. */
function batchedStorage(): StateStorage {
  let pending: { key: string; value: string } | null = null;
  let written = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending || pending.value === written) return;
    try { localStorage.setItem(pending.key, pending.value); written = pending.value; }
    catch { /* Storage full or blocked: the session still works, it just won't be remembered. */ }
  };
  if (typeof window !== "undefined") window.addEventListener("pagehide", flush);
  return {
    getItem: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
    setItem: (key, value) => { pending = { key, value }; timer ??= setTimeout(flush, 800); },
    removeItem: (key) => { try { localStorage.removeItem(key); } catch { /* blocked */ } },
  };
}

/** These only toggle drawings, so they never need a model call. */
const LOCAL_PROMPTS = new Set(COMMANDS.filter((c) => c.cmd === "/draw" || c.cmd === "/clear").map((c) => c.prompt));

/** Settings and paper position, in words, for the model. The trader's name is deliberately left out. */
function traderNote(s: State) {
  const { symbol } = activeTab(s);
  const pos = s.positions[symbol];
  const p = s.profile;
  return [
    p ? `Style: ${p.style}. Risk per trade: ${p.riskPct}%. Prefers: ${p.detail.toLowerCase()}.${p.method ? ` Method: ${p.method}.` : ""}${p.session && p.session !== "Any time" ? ` Trades the ${p.session} session.` : ""}` : "No trading profile set.",
    `Paper equity: ${formatUsd(equity(s))}.`,
    pos ? `Open paper position: ${pos.side} ${formatUsd(positionUsd(s, pos))} of ${ticker(symbol)} from ${formatPrice(pos.entry, symbol)}, ${formatSignedUsd(unrealised(s, symbol))} unrealised.${pos.stop ? ` Stop ${formatPrice(pos.stop, symbol)}.` : ""}${pos.target ? ` Target ${formatPrice(pos.target, symbol)}.` : ""}` : `No open paper position in ${ticker(symbol)}.`,
    marketOf(symbol) === "india" && s.usdInr ? `The paper account is in US dollars. One dollar is ${s.usdInr} rupees.` : "",
    s.replay ? "The chart is in replay mode: the last bar is in the past, and the trader can't see what came next." : "",
    `Ember's drawings are ${s.overlaysOn ? "visible" : "hidden"} on the chart.`,
  ].filter(Boolean).join("\n");
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Model requests in flight, by chat, so they can be stopped. */
const running = new Map<string, AbortController>();

export const useTerminal = create<State>()(
  persist(
    (set, get) => {
      const patchMessage = (chatId: string, msgId: string, patch: Partial<Message>) =>
        set((s) => ({
          chats: s.chats.map((c) => c.id !== chatId ? c : {
            ...c, messages: c.messages.map((m) => (m.id === msgId ? { ...m, ...patch } : m)),
          }),
        }));

      /** Alerts and agents run on price crossings between two consecutive ticks. */
      const watchPrice = (prev: number, next: number) => {
        const s = get();
        const { symbol } = activeTab(s);
        const crossed = (p: number) => prev !== next && ((prev < p && next >= p) || (prev > p && next <= p));
        const hit = s.alerts.filter((a) => a.symbol === symbol && crossed(a.price));
        if (hit.length) {
          set({ alerts: s.alerts.filter((a) => !hit.includes(a)) });
          hit.forEach((a) => s.toast(`Alert: ${ticker(symbol)} reached ${formatPrice(a.price, symbol)}`));
        }
        if (s.agents.levels && !s.replay)
          s.smc.levels.filter((l) => crossed(l.price)).forEach((l) =>
            s.toast(`Level watcher: ${ticker(symbol)} crossed ${l.label} at ${formatPrice(l.price, symbol)}`));
      };

      /** Closes a position whose stop or target has been reached. */
      const checkExits = (symbol: string, price: number) => {
        const s = get();
        const pos = s.positions[symbol];
        if (!pos || (!pos.stop && !pos.target) || !(price > 0) || !usdRate(s, symbol)) return;
        const long = pos.side === "long";
        if (pos.stop && (long ? price <= pos.stop : price >= pos.stop)) s.closePosition(symbol, "Stop reached");
        else if (pos.target && (long ? price >= pos.target : price <= pos.target)) s.closePosition(symbol, "Target reached");
      };

      return {
        sidebarOpen: true, sidebarWidth: null, rightPanel: null, dialog: null, toasts: [],

        tabs: [firstTab], activeTab: firstTab.id,
        candles: [], hourly: [], dataKey: "", feed: "loading", forceSimulated: false, smc: EMPTY_SMC, htf: null, tickers: {}, added: [], usdInr: null,
        showVolume: true, indicators: [], showWatermark: true, animations: null, motionAsked: false, rangeRequest: null, replay: null,

        overlaysOn: true, groups: { ...ALL_LAYERS, htf: false }, layerOpacity: 1, revealNonce: 0, highlight: null,

        tool: "cursor", drawings: {}, deleted: {}, savedDrawings: {}, unsaved: false, magnet: false, locked: false, hideDrawings: false,

        tradeOpen: true, ticket: { side: "left", y: 66, folded: false }, cash: STARTING_CASH, orderUsd: 1000, positions: {}, fills: [], alerts: [],
        agents: { levels: false, structure: false },

        chatTab: "chat", chats: [seedChat], activeChat: null, folders: ["Setups", "Journal"], draftFolder: null,
        mode: "Auto", ai: { engine: "openrouter", state: "checking", model: "", vision: false }, cooldownUntil: 0, username: "Trader", profile: null, onboardingDismissed: false,

        set: (p) => set(p),
        toast: (text, tone = "info") => {
          // Each notice closes itself, so it can wait while someone is reading it.
          set((s) => ({ toasts: [...s.toasts.slice(-2), { id: uid(), text, tone }] }));
        },
        dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

        addTab: (symbol) => {
          const id = uid();
          set((s) => ({ tabs: [...s.tabs, { id, symbol, timeframe: activeTab(s).timeframe }], activeTab: id, dialog: null }));
        },
        openSymbol: (info, newTab) => {
          remember(info);
          if (!SECTIONS.some((x) => x.symbols.some((y) => y.id === info.id)))
            set((s) => ({ added: s.added.some((x) => x.id === info.id) ? s.added : [...s.added, info].slice(-20) }));
          if (newTab) get().addTab(info.id); else get().updateTab({ symbol: info.id });
        },
        removeAdded: (id) => set((s) => ({ added: s.added.filter((x) => x.id !== id) })),
        closeTab: (id) => set((s) => {
          if (s.tabs.length === 1) return s;
          const i = s.tabs.findIndex((t) => t.id === id);
          const tabs = s.tabs.filter((t) => t.id !== id);
          return { tabs, activeTab: s.activeTab === id ? tabs[Math.max(0, i - 1)].id : s.activeTab };
        }),
        updateTab: (p) => set((s) => ({
          tabs: s.tabs.map((t) => (t.id === activeTab(s).id ? { ...t, ...p } : t)), dialog: null,
        })),

        loadSeries: (key, candles, hourly, feed) => set((s) => ({
          dataKey: key, candles, hourly, feed, replay: null,
          ...(candles.length ? study(candles, hourly, activeTab(s), feed) : { smc: EMPTY_SMC, htf: null }),
        })),
        pushCandle: (c) => {
          const s = get();
          const last = s.candles[s.candles.length - 1];
          if (!last || c.time < last.time) return;
          const isNew = c.time > last.time;
          const candles = isNew ? [...s.candles, c] : [...s.candles.slice(0, -1), c];
          if (isNew && !s.replay) {
            const read = study(candles, s.hourly, activeTab(s), s.feed);
            set({ candles, ...read });
            const { smc } = read;
            const br = smc.structure[smc.structure.length - 1];
            if (s.agents.structure && br && br.to === last.time) {
              const { symbol, timeframe } = activeTab(s);
              s.toast(`Structure watcher: ${br.direction} ${br.type} on ${ticker(symbol)} ${timeframe}`, br.direction === "bullish" ? "bull" : "bear");
            }
          } else set({ candles });
          watchPrice(last.close, c.close);
          checkExits(activeTab(s).symbol, c.close);
        },
        setHourly: (hourly) => set((s) => ({
          hourly, ...(s.replay || !s.candles.length ? {} : study(s.candles, hourly, activeTab(s), s.feed)),
        })),

        startReplay: () => {
          const s = get();
          if (s.candles.length < 200) return;
          const index = s.candles.length - 121;
          set({ replay: { index, playing: true }, tool: "cursor", ...study(s.candles.slice(0, index + 1), s.hourly, activeTab(s), "live") });
        },
        stepReplay: () => {
          const s = get();
          if (!s.replay) return;
          const index = s.replay.index + 1;
          if (index >= s.candles.length - 1) { s.stopReplay(); s.toast("Replay reached the latest bar."); return; }
          set({ replay: { ...s.replay, index }, ...study(s.candles.slice(0, index + 1), s.hourly, activeTab(s), "live") });
        },
        stopReplay: () => set((s) => ({ replay: null, ...study(s.candles, s.hourly, activeTab(s), s.feed) })),

        showOverlays: (on) => set((s) => ({
          overlaysOn: on, revealNonce: on ? s.revealNonce + 1 : s.revealNonce,
          ...(on && !Object.values(s.groups).some(Boolean) ? { groups: { ...ALL_LAYERS, htf: false } } : {}),
        })),
        toggleIndicator: (id) => set((s) => ({ indicators: INDICATOR_IDS.filter((x) => (x === id ? !s.indicators.includes(x) : s.indicators.includes(x))) })),
        toggleLayer: (id) => set((s) => {
          // With everything cleared, picking a layer shows that one alone.
          const groups = s.overlaysOn ? { ...s.groups, [id]: !s.groups[id] } : { levels: false, open: false, fvg: false, structure: false, htf: false, [id]: true };
          return { groups, overlaysOn: Object.values(groups).some(Boolean) };
        }),
        addDrawing: (d) => set((s) => {
          const sym = activeTab(s).symbol;
          return { drawings: { ...s.drawings, [sym]: [...(s.drawings[sym] ?? []), d] }, deleted: { ...s.deleted, [sym]: [] }, unsaved: true };
        }),
        removeDrawing: (id) => set((s) => {
          if (s.locked) return s;
          const sym = activeTab(s).symbol;
          return { drawings: { ...s.drawings, [sym]: (s.drawings[sym] ?? []).filter((d) => d.id !== id) }, unsaved: true };
        }),
        undoDrawing: () => {
          const s = get();
          const sym = activeTab(s).symbol;
          const list = s.drawings[sym] ?? [];
          const gone = s.deleted[sym] ?? [];
          if (list.length) s.removeDrawing(list[list.length - 1].id);
          else if (gone.length) set({ drawings: { ...s.drawings, [sym]: gone }, deleted: { ...s.deleted, [sym]: [] }, unsaved: true });
        },
        clearDrawings: () => {
          const s = get();
          const sym = activeTab(s).symbol;
          const n = s.drawings[sym]?.length ?? 0;
          if (s.locked) return s.toast("Drawings are locked. Unlock them to delete.");
          if (!n) return s.toast("You have no drawings on this chart.");
          set({ drawings: { ...s.drawings, [sym]: [] }, deleted: { ...s.deleted, [sym]: s.drawings[sym] }, unsaved: true });
          s.toast(`Deleted ${n} drawing${n > 1 ? "s" : ""}. ${keyName("Mod")}+Z brings ${n > 1 ? "them" : "it"} back.`);
        },
        saveDrawings: () => {
          set((s) => ({ savedDrawings: s.drawings, unsaved: false }));
          get().toast("Saved in this browser.");
        },

        placeOrder: (side) => {
          const s = get();
          const { symbol } = activeTab(s);
          const price = livePrice(s, symbol);
          if (s.replay) return s.toast("Exit replay to trade at the live price.");
          if (price === null) return s.toast("Prices are still loading. Try again in a moment.");
          if (!(s.orderUsd > 0)) return s.toast("Enter an amount above 0 USD.");
          if (!OrderSchema.safeParse({ symbol, side, usd: s.orderUsd, price }).success) return s.toast("That order can't be placed. Check the amount and try again.");

          const rate = usdRate(s, symbol);
          if (!rate) return s.toast("The rupee exchange rate hasn't loaded yet. Try again in a moment.");

          const pos = s.positions[symbol];
          const dir = side === "buy" ? "long" : "short";
          const qty = s.orderUsd / (price * rate);
          const signed = (pos ? pos.qty * (pos.side === "long" ? 1 : -1) : 0) + qty * (side === "buy" ? 1 : -1);
          const exposure = Object.values(s.positions).reduce(
            (sum, p) => sum + (p.symbol === symbol ? 0 : p.qty * (livePrice(s, p.symbol) ?? p.entry) * (usdRate(s, p.symbol) ?? 0)), Math.abs(signed) * price * rate);
          const reducing = pos && Math.abs(signed) < pos.qty;
          if (!reducing && exposure > equity(s) + 0.01)
            return s.toast(`That would put exposure at ${formatUsd(exposure)}. Paper equity is ${formatUsd(equity(s))}.`);

          const positions = { ...s.positions };
          let cash = s.cash;
          if (!pos || pos.side === dir) {
            const total = (pos?.qty ?? 0) + qty;
            positions[symbol] = { ...pos, symbol, side: dir, qty: total, entry: ((pos?.entry ?? 0) * (pos?.qty ?? 0) + price * qty) / total };
          } else {
            const closed = Math.min(pos.qty, qty);
            cash += (price - pos.entry) * closed * (pos.side === "long" ? 1 : -1) * rate;
            const left = Math.abs(signed);
            // Anything worth under a cent is rounding, not a position.
            if (left * price * rate < 0.01) delete positions[symbol];
            else if (qty < pos.qty) positions[symbol] = { ...pos, qty: left };
            else positions[symbol] = { symbol, side: dir, qty: left, entry: price };
          }
          const pnl = cash - s.cash;
          const fill: Fill = { id: uid(), symbol, side, price, usd: s.orderUsd, time: Math.floor(Date.now() / 1000), pnl };
          set({ positions, cash, fills: [...s.fills.slice(-99), fill] });
          s.toast(`Paper ${side === "buy" ? "bought" : "sold"} ${formatUsd(s.orderUsd)} of ${ticker(symbol)} at ${formatPrice(price, symbol)}${pnl ? `. Realised ${formatSignedUsd(pnl)}` : ""}${s.feed === "closed" ? `. ${exchangeOf(symbol)} is closed, so this used the last price` : ""}`, side === "buy" ? "bull" : "bear");
        },
        closePosition: (symbol, why) => {
          const s = get();
          const pos = s.positions[symbol];
          const price = livePrice(s, symbol);
          if (!pos || price === null) return;
          const rate = usdRate(s, symbol);
          if (!rate) return s.toast("The rupee exchange rate hasn't loaded yet. Try again in a moment.");
          const pnl = unrealised(s, symbol);
          const positions = { ...s.positions };
          delete positions[symbol];
          const fill: Fill = { id: uid(), symbol, side: pos.side === "long" ? "sell" : "buy", price, usd: pos.qty * price * rate, time: Math.floor(Date.now() / 1000), pnl };
          set({ positions, cash: s.cash + pnl, fills: [...s.fills.slice(-99), fill] });
          s.toast(`${why ? `${why}. ` : ""}Closed ${ticker(symbol)} at ${formatPrice(price, symbol)}. Realised ${formatSignedUsd(pnl)}`, pnl >= 0 ? "bull" : "bear");
        },
        setExits: (symbol, exits) => {
          const s = get();
          const pos = s.positions[symbol];
          const price = livePrice(s, symbol);
          if (!pos || price === null) return false;
          const next = { ...pos };
          for (const key of ["stop", "target"] as const) {
            const at = exits[key];
            if (at === undefined) continue;
            if (at === null) { delete next[key]; continue; }
            const below = (key === "stop") === (pos.side === "long");
            if (!Number.isFinite(at) || at <= 0 || (below ? at >= price : at <= price)) {
              s.toast(`A ${pos.side} position's ${key} has to be ${below ? "below" : "above"} the current price, ${formatPrice(price, symbol)}.`);
              return false;
            }
            next[key] = at;
          }
          set({ positions: { ...s.positions, [symbol]: next } });
          return true;
        },
        addTickers: (t) => {
          set((s) => ({ tickers: { ...s.tickers, ...t } }));
          // The open chart's own position is checked on every tick instead.
          const open = activeTab(get()).symbol;
          for (const id of Object.keys(get().positions)) if (id !== open && t[id]) checkExits(id, t[id].price);
        },
        resetAccount: () => {
          set({ cash: STARTING_CASH, positions: {}, fills: [] });
          get().toast(`Paper account reset to ${formatUsd(STARTING_CASH)}.`);
        },

        stopReply: () => { const id = get().activeChat; if (id) running.get(id)?.abort(); },
        checkAi: async () => {
          const ai = await fetchAiStatus();
          set({ ai });
          return ai;
        },
        newChat: () => set({ activeChat: null, chatTab: "chat" }),
        deleteChat: (id) => {
          running.get(id)?.abort();
          set((s) => ({ chats: s.chats.filter((c) => c.id !== id), activeChat: s.activeChat === id ? null : s.activeChat }));
        },
        sendMessage: async (text, image) => {
          const s = get();
          const tab = activeTab(s);
          const chatId = s.activeChat ?? uid();
          const user: Message = { id: uid(), role: "user", blocks: [{ kind: "text", text }], image };
          const aiId = uid();
          const ai: Message = { id: aiId, role: "ai", blocks: [], shown: 0, thinking: `Reading ${ticker(tab.symbol)} ${tab.timeframe}` };
          set((p) => {
            const existing = p.chats.find((c) => c.id === chatId);
            const chat: Chat = existing
              ? { ...existing, messages: [...existing.messages, user, ai], updatedAt: Date.now() }
              : { id: chatId, title: detectIntent(text) === "overview" ? `${ticker(tab.symbol).replace(/USDT$/, "")} ${tab.timeframe} chart` : text.length > 42 ? `${text.slice(0, 40).trimEnd()}…` : text, folder: p.draftFolder, messages: [user, ai], updatedAt: Date.now() };
            return { chats: [chat, ...p.chats.filter((c) => c.id !== chatId)], activeChat: chatId, chatTab: "chat", draftFolder: null };
          });

          let engine = get().ai;
          if (engine.state !== "connected") engine = await get().checkAi();
          let failure = engine.state === "used_up" ? "Today's free AI requests are used up." : "";

          if (engine.state === "connected" && !LOCAL_PROMPTS.has(text)) {
            const ctx = buildContext(get());
            if (ctx) {
              const abort = new AbortController();
              running.set(chatId, abort);
              patchMessage(chatId, aiId, { streaming: true, shown: undefined, source: engine.engine, model: engine.model });
              // Text and level tables, in the order they arrive.
              const parts: (string | Block)[] = image && !engine.vision ? [{ kind: "text", text: `${modelName(engine.model)} can't read images, so this answer comes from the chart data only.` }] : [];
              const render = () => parts.flatMap((p) => (typeof p === "string" ? parseBlocks(p) : [p]));
              try {
                const before = get().chats.find((c) => c.id === chatId)?.messages.slice(0, -2) ?? [];
                const history = before.map((m) => ({ role: m.role === "ai" ? ("assistant" as const) : ("user" as const), text: messageText(m) })).filter((m) => m.text);
                await askModel({
                  mode: s.mode === "Auto" && s.profile?.detail === "Just the levels" ? "Fast" : s.mode,
                  chart: chartContext(ctx, engine.engine === "ollama" ? 40 : 80), trader: traderNote(get()),
                  messages: [...history.slice(-20), { role: "user", text }],
                  image: engine.vision ? image?.split(",")[1] : undefined,
                }, abort.signal, (e) => {
                  if (e.type === "text") {
                    if (typeof parts.at(-1) === "string") parts[parts.length - 1] += e.delta;
                    else parts.push(e.delta);
                  } else if (e.type === "overlays") {
                    const on = { levels: e.groups.includes("levels"), open: e.groups.includes("levels"), fvg: e.groups.includes("fvg"), structure: e.groups.includes("structure"), htf: e.groups.includes("htf") };
                    if (e.action === "show" && e.groups.length) {
                      set({ groups: on });
                      const items = levelItems(ctx, on);
                      if (items.length) parts.push({ kind: "levels", items });
                      get().showOverlays(true);
                    } else if (e.action === "hide") get().showOverlays(false);
                  } else if (e.type === "done") {
                    patchMessage(chatId, aiId, { model: e.model });
                    if (e.truncated) parts.push({ kind: "text", text: "This reply reached its length limit." });
                  }
                  const blocks = render();
                  if (blocks.length) patchMessage(chatId, aiId, { blocks, thinking: undefined });
                });
                const blocks = render();
                if (!parts.some((p) => typeof p === "string" && p.trim())) throw new Error("The model sent an empty reply.");
                if (blocks.some((b) => b.kind === "levels")) blocks.push({ kind: "actions", items: ["clear"] });
                patchMessage(chatId, aiId, { blocks, streaming: undefined, thinking: undefined });
                return;
              } catch (err) {
                if (abort.signal.aborted) {
                  patchMessage(chatId, aiId, { blocks: [...render(), { kind: "text", text: "Stopped." }], streaming: undefined, thinking: undefined });
                  return;
                }
                if (err instanceof CooldownError) set({ cooldownUntil: Date.now() + err.seconds * 1000 });
                failure = err instanceof Error ? err.message : "The model could not be reached.";
                patchMessage(chatId, aiId, { blocks: [], streaming: undefined, shown: 0 });
                if (!(err instanceof CooldownError)) void get().checkAi();
              } finally {
                running.delete(chatId);
              }
            }
          }

          const pace = s.mode === "Fast" ? 0.4 : 1;
          patchMessage(chatId, aiId, { source: "rules", model: undefined, thinking: "Finding swings, breaks and open gaps" });
          await wait(650 * pace);

          const ctx = buildContext(get());
          let blocks: Block[] = [{ kind: "text", text: "The chart has not finished loading, so I have nothing to read yet. Try again in a moment." }];
          if (ctx) {
            const r = reply(text, ctx);
            blocks = r.blocks;
            if (image) blocks = [{ kind: "text", text: `${AI_NAME} needs a connected AI to read images, so this answer comes from the chart data only.` }, ...blocks];
            if (r.draw) {
              if (r.draw === "show") set((p) => ({ groups: { ...ALL_LAYERS, htf: p.groups.htf || r.intent === "htf" } }));
              get().showOverlays(r.draw === "show");
            }
          }
          if (failure) blocks = [{ kind: "text", text: `${failure} Here is my rule-based read instead.` }, ...blocks];
          patchMessage(chatId, aiId, { blocks, thinking: undefined });
          for (let n = 1; n <= blocks.length; n++) {
            patchMessage(chatId, aiId, { shown: n });
            await wait(220 * pace);
          }
          patchMessage(chatId, aiId, { shown: undefined });
        },
      };
    },
    {
      name: "wickline",
      version: 1,
      storage: createJSONStorage(batchedStorage),
      partialize: (s) => ({
        sidebarWidth: s.sidebarWidth, tabs: s.tabs, activeTab: s.activeTab, forceSimulated: s.forceSimulated, added: s.added, usdInr: s.usdInr,
        showVolume: s.showVolume, indicators: s.indicators, showWatermark: s.showWatermark, animations: s.animations, motionAsked: s.motionAsked, savedDrawings: s.savedDrawings,
        cash: s.cash, orderUsd: s.orderUsd, positions: s.positions, fills: s.fills, alerts: s.alerts, agents: s.agents,
        // A reply cut off by a reload is stored without its half-finished state.
        chats: s.chats.map((c) => ({ ...c, messages: c.messages.filter((m) => m.blocks.length).map(({ shown: _s, thinking: _t, streaming: _r, image: _i, ...m }) => m) })),
        groups: s.groups, layerOpacity: s.layerOpacity, ticket: s.ticket,
        folders: s.folders, mode: s.mode, username: s.username, profile: s.profile, onboardingDismissed: s.onboardingDismissed,
      }),
      merge: (saved, current) => {
        // Anything on this page's address can write to localStorage, so nothing from it is trusted unchecked.
        const p = readSaved(saved);
        p.added?.forEach(remember);
        return { ...current, ...p, drawings: p.savedDrawings ?? {} };
      },
    },
  ),
);

// Saved state is already loaded here, so the choice is in place before anything is drawn.
if (typeof window !== "undefined") {
  applyMotion(useTerminal.getState().animations);
  useTerminal.subscribe((s, p) => { if (s.animations !== p.animations) applyMotion(s.animations); });
}

if (typeof window !== "undefined" && process.env.NODE_ENV === "development")
  (window as unknown as { __wickline: typeof useTerminal }).__wickline = useTerminal;
