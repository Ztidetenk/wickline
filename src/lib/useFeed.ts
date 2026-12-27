"use client";
import { useEffect } from "react";
import {
  fetchCandles, fetchIndia, fetchIndiaTickers, fetchRupeeRate, fetchTickers, fetchUsTickers, measureLatency, simulatedCandles, simulatedStream, streamBook, streamCandles,
} from "./market";
import { useLive } from "./live";
import { SYMBOLS, marketOf } from "./symbols";
import { canOpen, sections } from "./access";
import { activeTab, useTerminal } from "@/store/terminal";

/**
 * Loads history for the active tab, then keeps it current. Crypto falls back to simulated candles if Binance
 * is unreachable. Stocks never do: made-up prices for a real company would be misleading, so they wait and retry.
 */
export function useFeed() {
  const symbol = useTerminal((s) => activeTab(s).symbol);
  const timeframe = useTerminal((s) => activeTab(s).timeframe);
  const market = marketOf(symbol);
  const forceSimulated = useTerminal((s) => s.forceSimulated) && market === "crypto";

  useEffect(() => {
    if (!canOpen(symbol)) return; // Terminal is about to open another chart.
    const ctl = new AbortController();
    let stopStream = () => {};
    let retry: ReturnType<typeof setTimeout> | undefined;
    let drops = 0;
    const store = useTerminal.getState;
    const key = `${symbol}~${timeframe}~${forceSimulated}`;

    const unavailable = (again: () => void) => {
      if (store().feed !== "unavailable") store().loadSeries("", [], [], "unavailable");
      drops++;
      retry = setTimeout(again, Math.min(60_000, 2000 * 2 ** drops));
    };

    const simulate = () => {
      const candles = simulatedCandles(symbol, timeframe);
      store().loadSeries(`${key}~sim`, candles, simulatedCandles(symbol, "1h"), "simulated");
      stopStream = simulatedStream(symbol, timeframe, candles[candles.length - 1], (c) => store().pushCandle(c));
    };

    const connect = async (first: boolean) => {
      try {
        const [candles, hourly] = await Promise.all([
          fetchCandles(symbol, timeframe, ctl.signal), fetchCandles(symbol, "1h", ctl.signal),
        ]);
        if (ctl.signal.aborted) return;
        // During a replay, leave the bars alone; the next reconnect picks up the gap.
        if (first || !store().replay) store().loadSeries(`${key}~${first ? 0 : Date.now()}`, candles, hourly, "live");
        else store().set({ feed: "live" });
        const opened = Date.now();
        stopStream = streamCandles(symbol, timeframe, (c) => store().pushCandle(c), () => {
          if (ctl.signal.aborted) return;
          drops = Date.now() - opened > 60_000 ? 1 : drops + 1;
          store().set({ feed: "reconnecting" });
          retry = setTimeout(() => connect(false), Math.min(30_000, 1000 * 2 ** drops));
        });
      } catch {
        if (ctl.signal.aborted) return;
        if (first && market === "crypto") {
          simulate();
          store().toast("Binance is unreachable, so this chart uses simulated prices.");
        } else if (first) unavailable(() => connect(true));
        else {
          drops++;
          retry = setTimeout(() => connect(false), Math.min(30_000, 1000 * 2 ** drops));
        }
      }
    };

    /** NSE and BSE have no free stream, so ask again every 15 seconds while the exchange is open. */
    const poll = async (first: boolean) => {
      try {
        const since = first ? 0 : store().candles.at(-1)?.time ?? 0;
        const data = await fetchIndia(symbol, timeframe, since, ctl.signal);
        if (ctl.signal.aborted) return;
        const feed = data.open ? "open" : "closed";
        if (first) {
          if (!data.candles.length) throw new Error("No price history.");
          store().loadSeries(`${key}~0`, data.candles, data.hourly, feed);
        } else {
          if (store().feed !== feed) store().set({ feed });
          data.candles.forEach((c) => store().pushCandle(c));
          store().setHourly(data.hourly);
        }
        drops = 0;
        retry = setTimeout(() => poll(false), data.open ? 15_000 : 60_000);
      } catch {
        if (ctl.signal.aborted) return;
        if (first) return unavailable(() => poll(true));
        drops++;
        store().set({ feed: "reconnecting" });
        retry = setTimeout(() => poll(false), Math.min(60_000, 5000 * 2 ** drops));
      }
    };

    store().loadSeries("", [], [], "loading");
    if (forceSimulated) simulate();
    else if (market === "india") void poll(true);
    else void connect(true);

    // Previous-day levels roll over at 00:00 UTC, so keep the hourly bars fresh. Indian charts get theirs with each poll.
    const hourlyTimer = market === "india" ? undefined : setInterval(() => {
      if (store().feed === "unavailable") return;
      if (store().feed === "simulated") store().setHourly(simulatedCandles(symbol, "1h"));
      else fetchCandles(symbol, "1h", ctl.signal).then((h) => { if (!ctl.signal.aborted) store().setHourly(h); }).catch(() => {});
    }, 5 * 60_000);

    return () => { ctl.abort(); stopStream(); clearTimeout(retry); clearInterval(hourlyTimer); };
  }, [symbol, timeframe, forceSimulated, market]);

  useCryptoTickers();
  useStockTickers();
  useRupeeRate();
  useBook(symbol);
  useLatency(symbol);
}

const addTickers = (t: ReturnType<typeof useTerminal.getState>["tickers"]) => useTerminal.getState().addTickers(t);

/** The best bid and ask, while the trading panel is there to show them. Only Binance publishes these for free. */
function useBook(symbol: string) {
  const wanted = useTerminal((s) => s.feed === "live" && !s.replay && s.tradeOpen && !s.ticket.folded);
  useEffect(() => {
    useLive.setState({ book: null });
    if (!wanted || marketOf(symbol) === "india") return;
    return streamBook(symbol, (book) => useLive.setState({ book }));
  }, [symbol, wanted]);
}

function useLatency(symbol: string) {
  const simulated = useTerminal((s) => s.feed === "simulated");
  useEffect(() => {
    useLive.setState({ latency: null });
    if (simulated || !canOpen(symbol)) return;
    const ctl = new AbortController();
    const run = () => {
      if (document.hidden) return;
      measureLatency(symbol, AbortSignal.any([ctl.signal, AbortSignal.timeout(8000)])).then((latency) => useLive.setState({ latency }))
        .catch(() => { if (!ctl.signal.aborted) useLive.setState({ latency: null }); });
    };
    run();
    const t = setInterval(run, 20_000);
    return () => { ctl.abort(); clearInterval(t); };
  }, [symbol, simulated]);
}

function useCryptoTickers() {
  const forceSimulated = useTerminal((s) => s.forceSimulated);
  useEffect(() => {
    const ctl = new AbortController();
    const simulated = () => Object.fromEntries(SYMBOLS.map((s) => {
      const bars = simulatedCandles(s.id, "15m");
      const last = bars[bars.length - 1].close;
      return [s.id, { price: last, changePct: (last / bars[bars.length - 97].close - 1) * 100 }];
    }));
    const load = async () => {
      if (forceSimulated) return addTickers(simulated());
      try {
        const tickers = await fetchTickers(ctl.signal);
        if (!ctl.signal.aborted) addTickers(tickers);
      } catch {
        if (!ctl.signal.aborted && !useTerminal.getState().tickers[SYMBOLS[0].id]) addTickers(simulated());
      }
    };
    void load();
    const t = setInterval(load, 10_000);
    return () => { ctl.abort(); clearInterval(t); };
  }, [forceSimulated]);
}

/** Stock prices away from the chart: the lists while one is open, and always the stocks you hold. */
function useStockTickers() {
  const wanted = useTerminal((s) => {
    const listed = s.rightPanel === "watchlist" || s.dialog === "symbol" || s.dialog === "newTab";
    const ids = [...(listed ? [...sections().flatMap((x) => x.symbols), ...s.added].map((x) => x.id) : []), ...Object.keys(s.positions)];
    return [...new Set(ids)].filter((id) => marketOf(id) !== "crypto" && canOpen(id)).sort().join(",");
  });
  useEffect(() => {
    const ids = wanted ? wanted.split(",") : [];
    const ctl = new AbortController();
    const every = (list: string[], ms: number, load: typeof fetchUsTickers) => {
      if (!list.length) return undefined;
      const run = () => load(list, ctl.signal).then((t) => { if (!ctl.signal.aborted) addTickers(t); }).catch(() => { /* the last prices stay */ });
      void run();
      return setInterval(run, ms);
    };
    const timers = [every(ids.filter((id) => marketOf(id) === "us"), 20_000, fetchUsTickers), every(ids.filter((id) => marketOf(id) === "india"), 60_000, fetchIndiaTickers)];
    return () => { ctl.abort(); timers.forEach(clearInterval); };
  }, [wanted]);
}

/** The paper account is in dollars, so rupee stocks need an exchange rate. */
function useRupeeRate() {
  const needed = useTerminal((s) => marketOf(activeTab(s).symbol) === "india" || Object.keys(s.positions).some((id) => marketOf(id) === "india"));
  useEffect(() => {
    if (!needed) return;
    const ctl = new AbortController();
    let retry: ReturnType<typeof setTimeout>;
    const load = () => fetchRupeeRate(ctl.signal)
      .then((usdInr) => { useTerminal.setState({ usdInr }); retry = setTimeout(load, 6 * 3600_000); })
      .catch(() => { if (!ctl.signal.aborted) retry = setTimeout(load, 30_000); });
    void load();
    return () => { ctl.abort(); clearTimeout(retry); };
  }, [needed]);
}
