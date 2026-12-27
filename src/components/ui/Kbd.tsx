import { keyName, type Keys } from "@/lib/shortcuts";

export function Kbd({ keys, className = "" }: { keys: Keys; className?: string }) {
  return (
    <span aria-hidden className={`inline-flex shrink-0 gap-0.5 ${className}`}>
      {keys.map((k) => (
        <kbd key={k} className="grid h-[18px] min-w-[18px] place-items-center rounded-sm border border-line bg-white/5 px-1 font-mono text-[10px] leading-none text-muted">{keyName(k)}</kbd>
      ))}
    </span>
  );
}
