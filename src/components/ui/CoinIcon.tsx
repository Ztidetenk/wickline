import { symbolInfo } from "@/lib/symbols";

export function CoinIcon({ symbol, size = 16 }: { symbol: string; size?: number }) {
  const s = symbolInfo(symbol);
  return (
    <span aria-hidden key={symbol} className="coin animate-pop grid shrink-0 place-items-center rounded-full font-bold leading-none text-[#07080a]"
      style={{ width: size, height: size, background: s.color, fontSize: size * 0.62 }}>
      {s.glyph}
    </span>
  );
}
