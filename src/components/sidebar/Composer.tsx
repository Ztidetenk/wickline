"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ArrowUp, Camera, ChevronDown, FolderPlus, ImagePlus, Mic, Plus, Square, X } from "lucide-react";
import { AI_NAME } from "@/lib/brand";
import { COMMANDS } from "@/lib/ember";
import type { ReplyMode } from "@/lib/types";
import { toJpeg } from "@/lib/ai";
import { chartHandle, composerHandle } from "@/lib/chartHandle";
import { KEYS } from "@/lib/shortcuts";
import { useTerminal } from "@/store/terminal";
import AnimatedList from "../reactbits/AnimatedList";
import BorderGlow from "../reactbits/BorderGlow";
import GlideSelect from "../reactbits/GlideSelect";
import TextType from "../reactbits/TextType";
import { IconButton } from "../ui/IconButton";
import { Kbd } from "../ui/Kbd";
import { MenuItem, MenuLabel, MenuRule, Popover } from "../ui/Popover";
import { tip } from "../ui/Tooltips";

const IDEAS = [
  "Mark London session liquidity sweeps and bearish FVGs...", "Check HTF bias and nearest PDH/PDL...", "Calculate 1R risk to the nearest swing...",
];
const MODES: { id: ReplyMode; hint: string }[] = [
  { id: "Auto", hint: "Follows your profile" }, { id: "Fast", hint: "Short answers" }, { id: "Deep", hint: "Longer, slower" },
];

interface Recognition {
  lang: string; interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void; onerror: (e: { error: string }) => void;
  start(): void; stop(): void;
}

export function Composer({ compact = false, onListening }: { compact?: boolean; /** Told when voice input starts and stops. */ onListening?: (on: boolean) => void }) {
  const { mode, folders, draftFolder, activeChat, chats, cooldownUntil, connected, charted } = useTerminal(useShallow((s) => ({
    mode: s.mode, folders: s.folders, draftFolder: s.draftFolder, activeChat: s.activeChat, chats: s.chats, cooldownUntil: s.cooldownUntil, connected: s.ai.state === "connected", charted: s.candles.length > 0,
  })));
  const { sendMessage, stopReply, toast, set } = useTerminal.getState();
  const chat = chats.find((c) => c.id === activeChat);
  const folder = chat ? chat.folder : draftFolder;
  const busy = !!chat?.messages.some((m) => m.thinking || m.shown !== undefined || m.streaming);
  const stoppable = !!chat?.messages.at(-1)?.streaming;
  const [text, setText] = useState("");
  const [image, setImage] = useState<string>();
  const [pick, setPick] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  useEffect(() => { onListening?.(listening); }, [listening, onListening]);
  const [focused, setFocused] = useState(false);
  const wait = useCountdown(connected ? cooldownUntil : 0);
  const listId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const rec = useRef<Recognition | null>(null);

  const matches = /^\/\w*$/.test(text) && closedFor !== text ? COMMANDS.filter((c) => c.cmd.startsWith(text.toLowerCase())) : [];
  const selected = Math.min(pick, Math.max(0, matches.length - 1));

  useEffect(() => {
    const el = area.current!;
    el.style.height = "auto";
    el.style.height = `${Math.min(160, el.scrollHeight)}px`;
  }, [text]);
  useEffect(() => () => rec.current?.stop(), []);
  useEffect(() => {
    composerHandle.focus = (value) => { if (value !== undefined) { setText(value); setClosedFor(null); setPick(0); } area.current?.focus(); };
    return () => { delete composerHandle.focus; };
  }, []);

  const send = (value = text) => {
    const cmd = COMMANDS.find((c) => c.cmd === value.trim().toLowerCase());
    const body = (cmd?.prompt ?? value).trim();
    if (!body || busy || wait) return;
    void sendMessage(body, image);
    setText(""); setImage(undefined); setPick(0);
  };

  const attach = async (src: string) => {
    try { setImage(await toJpeg(src)); } catch { toast("That file could not be opened as an image."); }
  };

  const setFolder = (f: string | null) => {
    if (chat) set({ chats: chats.map((c) => (c.id === chat.id ? { ...c, folder: f } : c)) });
    else set({ draftFolder: f });
  };

  const dictate = () => {
    if (listening) return rec.current?.stop();
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return toast("This browser does not support voice input.");
    const r = new Ctor();
    const before = text ? `${text.trimEnd()} ` : "";
    r.lang = navigator.language;
    r.interimResults = true;
    r.onresult = (e) => setText(before + Array.from(e.results, (x) => x[0].transcript).join(""));
    r.onerror = (e) => toast(e.error === "not-allowed" ? "Microphone access is blocked. Allow it in your browser's site settings." : "Voice input stopped. Try again.");
    r.onend = () => { setListening(false); area.current?.focus(); };
    rec.current = r;
    r.start();
    setListening(true);
  };

  return (
    <div className="w-full">
      {!compact && (
        <div className="@container mb-1.5"><div className="flex h-6 items-center gap-1 px-0.5 text-xs text-muted">
          <Popover label="Folder" width={200} trigger={({ open, toggle }) => (
            <button type="button" aria-expanded={open} onClick={toggle} className="flex h-6 min-w-0 items-center gap-1.5 rounded-md px-1.5 hover:bg-white/5 hover:text-fg">
              <FolderPlus size={13} className="shrink-0" /> <span className="truncate">{folder ?? "Folder"}</span> <ChevronDown size={12} className="shrink-0" />
            </button>
          )}>
            {(close) => (
              <>
                {folders.map((f) => <MenuItem key={f} checked={folder === f} onClick={() => { setFolder(folder === f ? null : f); close(); }}>{f}</MenuItem>)}
                <MenuRule />
                <form className="p-1" onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(new FormData(e.currentTarget).get("name")).trim();
                  if (!name) return;
                  if (!folders.includes(name)) set({ folders: [...folders, name] });
                  setFolder(name); close();
                }}>
                  <input name="name" aria-label="New folder name" placeholder="New folder, then Enter" maxLength={30}
                    className="field w-full rounded-md border border-line bg-app px-2 py-1 placeholder:text-muted" />
                </form>
              </>
            )}
          </Popover>
          <button type="button" onClick={() => { setText("/"); setClosedFor(null); area.current?.focus(); }} className="flex h-6 items-center gap-1.5 rounded-md px-1.5 hover:bg-white/5 hover:text-fg">
            <Kbd keys={KEYS.commands} /> commands
          </button>
          <span {...tip(charted ? `${AI_NAME} gets this chart's levels and last 80 bars with every question` : "Waiting for this chart's prices")} className="ml-auto flex h-5 shrink-0 items-center gap-1.5 rounded-sm border border-line px-1.5 text-[11px]">
            <i key={String(charted)} className={`animate-pop size-1.5 rounded-full ${charted ? "bg-bull" : "bg-muted"}`} /> <span className="@max-[310px]:sr-only">Chart</span> Vision: {charted ? "On" : "Off"}
          </span>
        </div></div>
      )}

      <BorderGlow active={focused || busy} sweeping={busy}>
      <div onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
        className="relative rounded-xl">
        {matches.length > 0 && (
          <div className="hud absolute inset-x-0 bottom-full z-20 mb-2 animate-rise rounded-xl">
            <AnimatedList id={listId} label="Commands" items={matches.map((c) => ({ id: c.cmd, title: c.cmd, description: c.hint }))} maxHeight={264} selectedIndex={selected} onSelectedIndexChange={setPick}
              onItemSelect={(_, i) => send(matches[i].cmd)}
              renderItem={(_, i) => <div className="flex h-8 items-center gap-3 px-2"><span className="w-[74px] shrink-0 font-mono text-xs">{matches[i]?.cmd}</span><span className="truncate text-xs text-muted">{matches[i]?.hint}</span></div>} />
          </div>
        )}
        {image && (
          <div className="relative m-2 mb-0 w-fit animate-pop">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt="Attached" className="h-14 rounded-md border border-line object-cover" />
            <button type="button" aria-label="Remove attachment" onClick={() => setImage(undefined)} className="absolute -right-1.5 -top-1.5 rounded-full border border-edge bg-raised p-0.5"><X size={11} /></button>
          </div>
        )}
        <div className="relative flex items-start gap-2 px-3 pt-2.5">
          {/* A textarea placeholder can't end in an ellipsis, so the hint is drawn here instead. */}
          {!text && <span aria-hidden className={`pointer-events-none absolute left-3 truncate text-sm leading-6 text-muted ${compact ? "right-3" : "right-14"}`}>{compact ? "Ask a follow-up, or type /" : <TextType as="span" text={IDEAS} paused={focused} typingSpeed={34} deletingSpeed={14} pauseDuration={2600} initialDelay={400} cursorStyle="bar" cursorColor="#E6E8EC" className="!whitespace-pre" />}</span>}
          <textarea ref={area} rows={1} value={text} aria-label={`Message ${AI_NAME}`} aria-controls={matches.length ? listId : undefined} aria-activedescendant={matches.length ? `${listId}-${selected}` : undefined}
            onChange={(e) => { setText(e.target.value); setPick(0); }}
            onKeyDown={(e) => {
              if (matches.length) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return setPick((selected + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length); }
                if (e.key === "Escape") return setClosedFor(text);
                if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return send(matches[selected].cmd); }
              }
              // Tab accepts the suggested prompt once; with text in the box it moves focus as usual.
              if (e.key === "Tab" && !e.shiftKey && !text && !compact) { e.preventDefault(); setText(IDEAS[0].replace("...", ".")); }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
            }}
            className={`${compact ? "min-h-6" : "min-h-12"} flex-1 resize-none bg-transparent text-sm leading-6`} />
          {!text && !compact && <Kbd keys={["Tab"]} className="mt-0.5" />}
        </div>
        <div className="flex items-center gap-1 p-2 pt-1.5">
          <Popover label="Attach" width={210} trigger={({ open, toggle }) => (
            <IconButton label="Attach" aria-expanded={open} onClick={toggle}><Plus size={15} /></IconButton>
          )}>
            {(close) => (
              <>
                <MenuItem icon={<Camera size={14} />} onClick={() => { const shot = chartHandle.snapshot?.(); if (shot) void attach(shot); else toast("The chart is still loading."); close(); }}>Chart snapshot</MenuItem>
                <MenuItem icon={<ImagePlus size={14} />} onClick={() => { file.current?.click(); close(); }}>Upload an image</MenuItem>
              </>
            )}
          </Popover>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (f.size > 25_000_000) return toast("That picture is over 25 MB. Choose a smaller one.");
            const r = new FileReader();
            r.onload = () => void attach(String(r.result));
            r.readAsDataURL(f);
          }} />
          <GlideSelect size="sm" radius={9} menuWidth={214} placement="top" ariaLabel={`Reply mode, ${mode}`} value={mode} onChange={(m) => set({ mode: m as ReplyMode })}
            options={MODES.map((m) => ({ value: m.id, label: m.id, tag: m.hint }))} />
          <span className="flex-1" />
          {wait > 0 && <span role="status" className="tnum pr-1 text-[11px] text-fg">Ready in {wait}s</span>}
          <IconButton label={listening ? "Stop voice input" : "Voice input"} side="top" active={listening} className={listening ? "animate-glow !text-fg" : ""} onClick={dictate}><Mic size={15} /></IconButton>
          {stoppable
            ? <button type="button" aria-label="Stop reply" {...tip("Stop reply", undefined, "top")} onClick={stopReply} className="grid size-7 place-items-center rounded-md bg-fg text-app"><Square size={11} fill="currentColor" /></button>
            : <button type="button" aria-label="Send" {...tip("Send", ["Enter"], "top")} disabled={busy || !text.trim() || listening || wait > 0} onClick={() => send()} className="grid size-7 place-items-center rounded-md bg-fg text-app hover:bg-white disabled:bg-white/10 disabled:text-muted"><ArrowUp size={15} /></button>}
        </div>
      </div>
      </BorderGlow>
    </div>
  );
}

/** Whole seconds left until `until`, or 0. */
function useCountdown(until: number) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const read = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    read();
    if (until <= Date.now()) return;
    const t = setInterval(() => { read(); if (until <= Date.now()) clearInterval(t); }, 500);
    return () => clearInterval(t);
  }, [until]);
  return left;
}
