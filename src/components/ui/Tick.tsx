"use client";
import { useState } from "react";

/** A live number that nudges up or down when it changes, in the direction it moved. */
export function Tick({ value, children }: { value: number | null | undefined; children: React.ReactNode }) {
  const [seen, setSeen] = useState({ value, n: 0, way: "" });
  if (value !== seen.value) setSeen({ value, n: seen.n + 1, way: value == null || seen.value == null ? "" : value > seen.value ? "tick-up" : "tick-down" });
  return <span key={seen.n} className={`inline-block ${seen.way}`}>{children}</span>;
}
