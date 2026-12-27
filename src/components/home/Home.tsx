"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MotionConfig, motion } from "motion/react";
import { canOpen, markets, sections } from "@/lib/access";
import { AI_NAME, BRAND, MARK, TAGLINE } from "@/lib/brand";
import { INDICATORS } from "@/lib/indicators";
import { barsOf, changeOf, chartPicture, formatChange, spanOf, viewOf } from "@/lib/homeMarkets";
import { SPRING, useStill } from "@/lib/motion";
import { PROVIDERS } from "@/lib/providers";
import { SHOWCASE, SYMBOLS, US, symbolInfo, type Market } from "@/lib/symbols";
import { useTerminal } from "@/store/terminal";
import CardSwap, { Card, type CardSwapHandle } from "../reactbits/CardSwap";
import CircularCarousel, { type CircularCarouselItem } from "../reactbits/CircularCarousel";
import Counter from "../reactbits/Counter";
import FadeContent from "../reactbits/FadeContent";
import FoldText from "../reactbits/FoldText";
import LatticeLoader from "../reactbits/LatticeLoader";
import Magnet from "../reactbits/Magnet";
import PillNav from "../reactbits/PillNav";
import RotatingText from "../reactbits/RotatingText";
import RubberSegment from "../reactbits/RubberSegment";
import ScrollExpand from "../reactbits/ScrollExpand";
import ScrollFloat from "../reactbits/ScrollFloat";
import SignalOrb from "../reactbits/SignalOrb";
import SpecularButton from "../reactbits/SpecularButton";
import TiltedCard, { TiltedCardLayer } from "../reactbits/TiltedCard";
import { Logo } from "../ui/Logo";
import { MotionNotice } from "../ui/MotionNotice";
import { SwitchRow } from "../ui/Popover";
import CandleValley, { type RowPrice } from "./CandleValley";

const Hyperspeed = dynamic(() => import("../reactbits/Hyperspeed"), { ssr: false });
const ElasticMesh = dynamic(() => import("../reactbits/ElasticMesh"), { ssr: false });

const NAV = [
  { label: "Markets", href: "#markets" },
  { label: "Terminal", href: "#terminal" },
  { label: AI_NAME, href: "#ember" },
  { label: "Tools", href: "#tools" },
];

export default function Home({ signIn }: { signIn: boolean }) {
  const still = useStill();
  // Turning animations on or off starts the page again, because the effects read that choice when they start.
  return (
    <MotionConfig reducedMotion={still ? "always" : "never"} transition={SPRING}>
      <Page key={String(still)} still={still} signIn={signIn} />
    </MotionConfig>
  );
}

/** Opens a market in the terminal: its own tab if there is one, otherwise a new tab, so no chart you had open is replaced. */
function useOpen() {
  const router = useRouter();
  return useCallback((id?: string) => {
    if (id) {
      const s = useTerminal.getState();
      const tab = s.tabs.find((t) => t.symbol === id);
      if (tab) s.set({ activeTab: tab.id }); else s.openSymbol(symbolInfo(id), true);
    }
    router.push("/terminal");
  }, [router]);
}

function Page({ still, signIn }: { still: boolean; signIn: boolean }) {
  const open = useOpen();
  return (
    <div className="home bg-app text-fg">
      <header className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-start justify-between gap-3 px-4 pb-8 pt-3 bg-linear-to-b from-app from-65% to-transparent sm:px-6">
        <a href="#top" aria-label={`${BRAND}, back to the top`} className="logo-host pointer-events-auto grid size-11 place-items-center rounded-full !bg-raised md:hidden"><Logo size={20} /></a>
        <div className="pointer-events-auto hidden text-sm md:block">
          <PillNav logo={<Logo size={20} />} logoAlt={`${BRAND}, back to the top`} logoHref="#top" items={NAV} activeHref="" indicator="none" ariaLabel="Page sections" highlightColor="#e6e8ec" highlightTextColor="#07080a" />
        </div>
        <div className="pointer-events-auto flex items-center gap-5">
          {signIn && <Link href="/signin" className="py-3 text-sm font-medium text-fg/80 transition-colors hover:text-fg">Sign in</Link>}
          <Link href="/terminal" className="grid h-11 place-items-center rounded-full !bg-fg px-5 text-sm font-medium text-app transition-[scale] duration-300 hover:scale-105 hover:!bg-white active:scale-95">Open terminal</Link>
        </div>
      </header>
      <main>
        <Hero open={open} still={still} />
        <Markets open={open} />
        <section id="terminal" aria-label="The terminal" className="relative pt-[clamp(80px,12vh,140px)]">
          <div className="px-5 text-center"><Heading>Everything on one screen</Heading></div>
          <ScrollExpand useWindowScroll src="/home/terminal.webp" alt={`${BRAND} showing a Bitcoin chart with ${AI_NAME}'s levels, the chat panel and the paper trading panel`} startWidth={62} startHeight={74} startRadius={28} endRadius={0} mediaZoom={1.12} overlayScrim={0.15} />
        </section>
        <Ember />
        <Tools />
        <Finish open={open} />
      </main>
    </div>
  );
}

/* ---------- Opening ---------- */

function Hero({ open, still }: { open: (id?: string) => void; still: boolean }) {
  const track = useRef<HTMLElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const [row, setRow] = useState<RowPrice | null>(null);

  useEffect(() => {
    if (still) return;
    const read = () => {
      const el = track.current;
      if (!el || !copy.current) return;
      const p = Math.min(1, Math.max(0, scrollY / Math.max(1, el.offsetHeight - innerHeight)));
      progress.current = p;
      const gone = Math.min(1, p * 2.6);
      copy.current.style.opacity = String(1 - gone);
      copy.current.style.translate = `0 ${-60 * gone}px`;
      copy.current.inert = gone === 1;
    };
    read();
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", read);
    return () => { removeEventListener("scroll", read); removeEventListener("resize", read); };
  }, [still]);

  return (
    <section ref={track} id="top" className={still ? "relative h-svh" : "relative h-[230svh]"}>
      <div className="sticky top-0 isolate h-svh overflow-hidden">
        <CandleValley progress={progress} onRow={setRow} onPick={open} />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[64%] bg-linear-to-b from-app via-app/75 to-transparent" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/4 bg-linear-to-t from-app to-transparent" />
        <div ref={copy} className="pointer-events-none absolute inset-x-0 top-[clamp(88px,15svh,150px)] flex flex-col items-center px-5 text-center">
          <h1 className="max-w-[min(1000px,92vw)] text-balance">
            <FoldText text={TAGLINE} splitBy="word" hinge="top" foldAngle={96} duration={0.9} stagger={0.09} perspective={900} hoverRefold fontSize="clamp(2.6rem, 6.4vw, 5.6rem)" fontWeight={600} color="#e6e8ec" />
          </h1>
          <div className="mt-5 flex flex-wrap items-baseline justify-center gap-x-[0.35em] text-[clamp(1rem,1.5vw,1.25rem)] text-[#c3c8d2]">
            <span>Live charts for</span>
            <RotatingText texts={canOpen("NSE:NIFTY") ? ["Bitcoin", "Nifty 50", "NVIDIA", "Reliance", "Tesla", "Ethereum"] : ["Bitcoin", "NVIDIA", "Ethereum", "Tesla", "Solana", "Apple"]} effect="flip" rotationInterval={2200} staggerDuration={0.025} mainClassName="font-medium text-fg" />
          </div>
          <div className="pointer-events-auto mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
            <Magnet padding={70} magnetStrength={3} tilt={10}>
              <SpecularButton size="lg" radius={999} tint="#ffffff" tintOpacity={0.12} blur={10} intensity={1.2} idleIntensity={0.7} autoAnimate onClick={() => open()}>Open the terminal</SpecularButton>
            </Magnet>
            <a href="#markets" className="py-3 text-[15px] font-medium text-fg underline decoration-white/25 underline-offset-[6px] transition-colors hover:decoration-white">Pick a market</a>
          </div>
        </div>
        {row && (
          <motion.button type="button" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} onClick={() => open(row.id)}
            className="hud absolute bottom-6 left-1/2 z-10 flex h-12 -translate-x-1/2 items-center gap-3 rounded-full pl-5 pr-4 text-sm hover:bg-raised" aria-label={`Open ${symbolInfo(row.id).name} in the terminal`}>
            <span key={row.id} className="roll whitespace-nowrap font-medium">{symbolInfo(row.id).name}</span>
            <Counter value={row.price} decimals={2} fontSize={14} motionBlur={false} />
            {row.change !== null && <span className={`tnum text-[13px] ${row.change >= 0 ? "text-bull" : "text-bear"}`}>{formatChange(row.change)}</span>}
          </motion.button>
        )}
        {/* Beside the price when there is room for both, above it when there is not. */}
        <div className="pointer-events-none absolute inset-x-4 bottom-[88px] z-10 mx-auto max-w-[340px] text-[13px] min-[1120px]:bottom-6 min-[1120px]:left-auto min-[1120px]:right-6 min-[1120px]:mx-0 min-[1120px]:w-[340px]"><MotionNotice /></div>
      </div>
    </section>
  );
}

/* ---------- Markets ---------- */

const RING: Record<Market, string[]> = {
  india: [...SHOWCASE],
  us: US.map((s) => s.id),
  crypto: SYMBOLS.map((s) => s.id),
};

/** True from the moment the element is about to scroll into view. */
function useNear(margin = "500px") {
  const ref = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [margin]);
  return [ref, near] as const;
}

const Heading = ({ children, left }: { children: string; left?: boolean }) => (
  <ScrollFloat effect="flip" splitBy="chars" stagger={0.02} scrollStart="top bottom-=8%" scrollEnd="top center+=12%" ease="power2.out"
    containerClassName="!my-0" textClassName={`!text-[clamp(2.2rem,5.4vw,4.5rem)] !font-semibold !leading-[1.05] tracking-[-0.035em] ${left ? "!text-left" : ""}`}>{children}</ScrollFloat>
);

function Markets({ open }: { open: (id: string) => void }) {
  const [ref, near] = useNear();
  const [market, setMarket] = useState<Market>(() => markets()[0]);
  const [made, setMade] = useState<Partial<Record<Market, { id: string; item: CircularCarouselItem }[]>>>({});
  const [failed, setFailed] = useState<Market | null>(null);
  const [wide, setWide] = useState(() => innerWidth >= 768);
  useEffect(() => { const f = () => setWide(innerWidth >= 768); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []);

  useEffect(() => {
    if (!near || made[market]) return;
    let gone = false;
    void (async () => {
      await Promise.allSettled([document.fonts.load('600 38px "Inter Variable"'), document.fonts.load('500 32px "JetBrains Mono Variable"')]);
      const got = await Promise.allSettled(RING[market].map(async (id, i) => {
        const view = viewOf(i);
        const bars = (await barsOf(id, view.tf)).slice(-view.count);
        const info = symbolInfo(id);
        return { id, item: { src: chartPicture(id, bars, view), alt: `${info.name} chart`, title: info.name, subtitle: `${formatChange(changeOf(bars))} over the last ${spanOf(view, bars.length)}` } };
      }));
      if (gone) return;
      const ok = got.flatMap((g) => (g.status === "fulfilled" ? [g.value] : []));
      if (ok.length) setMade((m) => ({ ...m, [market]: ok })); else setFailed(market);
    })();
    return () => { gone = true; };
  }, [near, market, made]);

  const cards = made[market];
  const items = useMemo(() => cards?.map((c) => c.item), [cards]);
  return (
    <section ref={ref} id="markets" className="relative overflow-x-clip pb-10 pt-[clamp(90px,14vh,160px)] text-center">
      <div className="px-5">
        <Heading>Pick a market</Heading>
        <p className="mx-auto mt-4 max-w-[44ch] text-pretty text-muted">Real prices, drawn just now. Drag the ring to spin it, then click a chart to open it.</p>
        <div className="mt-7 flex justify-center">
          <RubberSegment aria-label="Market" size="lg" value={market} onChange={(v) => { setFailed(null); setMarket(v as Market); }}
            items={sections().map((s) => ({ value: s.market, label: s.label }))} trackColor="#13161c" thumbColor="#e6e8ec" textColor="#8f96a6" activeTextColor="#07080a" />
        </div>
      </div>
      <div className="relative left-1/2 mt-2 grid h-[clamp(400px,58vh,600px)] w-[210vw] -translate-x-1/2 place-items-center md:w-[128vw]">
        {items ? (
          <CircularCarousel key={wide ? "wide" : "narrow"} items={items} className="size-full" cardWidth={wide ? 330 : 230} aspectRatio={1.44} gap={wide ? 26 : 18} tilt={-9} perspective={wide ? 1900 : 1300} speed={11} depthFade={0.7} fadeColor="#07080a" innerShade={0.78} cornerRadius={16} captions focusOnClick={false}
            onItemClick={(_, i) => { const c = cards![i]; if (c) open(c.id); }} />
        ) : failed === market ? (
          <div>
            <p className="text-muted">These prices didn&apos;t load.</p>
            <button type="button" onClick={() => { setFailed(null); setMade((m) => ({ ...m })); }} className="mt-3 h-11 rounded-full bg-raised px-5 text-sm font-medium hover:bg-white/15">Try again</button>
          </div>
        ) : <LatticeLoader label="Drawing charts" />}
      </div>
    </section>
  );
}

/* ---------- Ember ---------- */

const SKILLS = [
  { img: "structure", title: "Marks the levels", text: "Breaks of structure, fair value gaps, session highs and lows, drawn straight on your chart." },
  { img: "plan", title: "Talks it through", text: "Ask in plain words. It answers from the chart you have open, with the prices it used." },
  { img: "layers", title: "Shows only what you want", text: "Turn each kind of marking on or off, or clear them all with Alt + A." },
  { img: "agents", title: "Keeps watch", text: "Agents tell you when price reaches a level or the structure breaks." },
];

function Ember() {
  const swap = useRef<CardSwapHandle>(null);
  const [front, setFront] = useState(0);
  const [ref, near] = useNear();
  const queue = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => queue.current.forEach(clearTimeout), []);
  const show = (i: number) => {
    queue.current.forEach(clearTimeout);
    const steps = (i - front + SKILLS.length) % SKILLS.length;
    queue.current = Array.from({ length: steps }, (_, k) => setTimeout(() => swap.current?.next(), k * 170));
  };
  return (
    <section ref={ref} id="ember" className="relative mx-auto grid max-w-[1240px] items-center gap-x-10 gap-y-14 px-5 py-[clamp(90px,16vh,190px)] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div>
        <div className="mb-5 size-24">{near && <SignalOrb state="thinking" size={96} />}</div>
        <Heading left>{`${AI_NAME} reads it with you`}</Heading>
        <ul className="mt-8 -ml-4 flex flex-col gap-1">
          {SKILLS.map((s, i) => (
            <li key={s.img} className="relative">
              {front === i && <motion.span layoutId="skill" className="absolute inset-0 rounded-xl bg-panel" />}
              <button type="button" aria-pressed={front === i} onClick={() => show(i)} className="flat relative w-full rounded-xl px-4 py-3 text-left">
                <span className={`block text-lg font-medium transition-colors ${front === i ? "text-fg" : "text-muted"}`}>{s.title}</span>
                <span className={`mt-1 block text-pretty text-[15px] leading-normal transition-colors ${front === i ? "text-[#c3c8d2]" : "text-muted"}`}>{s.text}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-h-[300px]">
        {near && (
          <CardSwap ref={swap} width={600} height={430} cardDistance={46} verticalDistance={56} depth={120} skewAmount={5} delay={4600} cardRadius={18} onChange={setFront}>
            {SKILLS.map((s) => (
              <Card key={s.img} className="!bg-panel">
                <img src={`/home/${s.img}.webp`} alt={s.title} draggable={false} className="size-full object-cover" />
              </Card>
            ))}
          </CardSwap>
        )}
      </div>
    </section>
  );
}

/* ---------- Tools ---------- */

const TOOLS: { img: string; title: string; text: string; wide?: boolean }[] = [
  { img: "indicators", title: `${INDICATORS.length} indicators`, text: "Moving averages, VWAP, RSI, MACD and more, on the chart or in their own pane.", wide: true },
  { img: "ticket", title: "$10,000 of paper money", text: "Buy and sell at live prices without risking anything." },
  { img: "replay", title: "Replay the market", text: "Step back in time and trade it bar by bar." },
  { img: "connect", title: `Your own AI, from ${PROVIDERS.length} services`, text: "Paste a key and it works. It is encrypted, and one click clears it.", wide: true },
];

function Tools() {
  return (
    <section id="tools" className="mx-auto max-w-[1240px] px-5 pb-[clamp(90px,16vh,190px)] pt-10">
      <Heading left>Practise without the risk</Heading>
      <div className="mt-12 grid gap-5 md:grid-cols-5">
        {TOOLS.map((t) => (
          <FadeContent key={t.img} duration={700} className={t.wide ? "md:col-span-3" : "md:col-span-2"}>
            <TiltedCard containerWidth="100%" containerHeight={400} imageWidth="100%" imageHeight={400} rotateAmplitude={9} scaleOnHover={1.02} radius={22} glare={0.35} glareColor="#ffffff" perspective={1000} gyroscope={false}>
              <div className="absolute inset-0 bg-panel [transform-style:preserve-3d]">
                <TiltedCardLayer depth={-18} className="!bottom-[132px] overflow-hidden">
                  <img src={`/home/${t.img}.webp`} alt="" draggable={false} className={`size-full object-cover ${t.img === "replay" ? "object-bottom" : "object-left-top"}`} />
                  <span aria-hidden className="absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-panel to-transparent" />
                </TiltedCardLayer>
                <TiltedCardLayer depth={42} className="!top-auto h-[132px] px-6 pt-3">
                  <h3 className="text-2xl font-semibold tracking-[-0.02em]">{t.title}</h3>
                  <p className="mt-1.5 max-w-[46ch] text-pretty text-[15px] leading-normal text-[#c3c8d2]">{t.text}</p>
                </TiltedCardLayer>
              </div>
            </TiltedCard>
          </FadeContent>
        ))}
      </div>
    </section>
  );
}

/* ---------- Finish ---------- */

function Finish({ open }: { open: () => void }) {
  const [ref, near] = useNear("400px");
  const animations = useStill();
  return (
    <section ref={ref} className="relative overflow-hidden">
      <div className="flex flex-col items-center px-5 pt-10 text-center">
        <div className="h-[clamp(200px,32vh,300px)] w-[min(420px,80vw)]">{near && <ElasticMesh src={MARK} material="chrome" inflate={1.1} wobble={0.8} className="size-full" aria-label={`${BRAND} logo. Press and drag to squash it`} />}</div>
        <Heading>Your first trade is free</Heading>
        <p className="mt-4 max-w-[40ch] text-pretty text-[#c3c8d2]">So is every one after it. It&apos;s all paper money.</p>
        <div className="mt-7">
          <Magnet padding={70} magnetStrength={3} tilt={10}>
            <SpecularButton size="lg" radius={999} tint="#07080a" tintOpacity={0.55} blur={12} intensity={1.2} idleIntensity={0.7} autoAnimate onClick={open}>Open the terminal</SpecularButton>
          </Magnet>
        </div>
      </div>
      <div className="mt-10 h-[clamp(300px,48vh,460px)] [mask-image:linear-gradient(transparent,#000_30%)]">
        {/* Red lights drive away, green ones come towards you. */}
        {near && <Hyperspeed className="size-full" tailColors={["#f23645", "#c81e3a", "#ff5c6a"]} headColors={["#00d084", "#12b981", "#7dffce"]} poleColors={["#e6e8ec"]} roadColor="#07080a" background="#07080a" lineColor="#2a2f38" curve="winding" speed={0.9} glow={0.55} dust={0} />}
      </div>
      <footer className="relative flex flex-wrap items-center justify-between gap-x-8 gap-y-2 bg-app px-6 py-4 text-[13px] text-muted">
        <p>Paper trading only, not financial advice. {AI_NAME} can make mistakes.</p>
        <div className="w-44"><SwitchRow checked={!animations} onChange={(on) => useTerminal.getState().set({ animations: on, motionAsked: true })}>Animations</SwitchRow></div>
      </footer>
    </section>
  );
}
