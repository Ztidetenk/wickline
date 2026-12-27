import { symbolInfo } from "./symbols";

const cache = new Map<number, Intl.NumberFormat>();
export function formatNumber(n: number, digits: number) {
  let f = cache.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    cache.set(digits, f);
  }
  return f.format(n);
}
export const formatPrice = (n: number, symbol: string) => formatNumber(n, symbolInfo(symbol).precision);
export const formatUsd = (n: number) => `${n < 0 ? "-" : ""}$${formatNumber(Math.abs(n), 2)}`;
export const formatSignedUsd = (n: number) => `${n < 0 ? "-" : "+"}$${formatNumber(Math.abs(n), 2)}`;
export const formatPct = (n: number, digits = 2) => `${n < 0 ? "-" : "+"}${formatNumber(Math.abs(n), digits)}%`;
export const formatVolume = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(2)}K` : n.toFixed(2);

export function formatCountdown(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const p = (n: number) => String(n).padStart(2, "0");
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${p(h)}h`;
  if (h) return `${p(h)}:${p(m)}:${p(s % 60)}`;
  return `${p(m)}:${p(s % 60)}`;
}
export const uid = () => Math.random().toString(36).slice(2, 10);
