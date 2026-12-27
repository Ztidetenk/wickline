"use client";
import { useMemo } from "react";
import { ChevronsLeft, MessageSquareText, Plus, Trash2, X } from "lucide-react";
import { AI_NAME } from "@/lib/brand";
import { KEYS } from "@/lib/shortcuts";
import type { Chat } from "@/lib/types";
import { useTerminal } from "@/store/terminal";
import AnimatedList, { type AnimatedListEntry } from "../reactbits/AnimatedList";
import FadeContent from "../reactbits/FadeContent";
import GooeyNav from "../reactbits/GooeyNav";
import { IconButton } from "../ui/IconButton";
import { ChatView } from "./ChatView";
import { Welcome } from "./Welcome";

export function Sidebar() {
  const chat = useTerminal((s) => s.chats.find((c) => c.id === s.activeChat));
  const chatTab = useTerminal((s) => s.chatTab);
  const { set, newChat } = useTerminal.getState();
  return (
    <aside aria-label={`${AI_NAME} copilot`} className="flex h-full min-w-0 flex-1 flex-col bg-chrome">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-2">
        <GooeyNav size="sm" activeIndex={chatTab === "chat" ? 0 : 1} onChange={(i) => set({ chatTab: i ? "all" : "chat" })} items={[{ label: "Chat" }, { label: "All chats" }]}
          particleCount={10} spread={34} style={{ "--gn-pad": "3px", "--gn-y": "5px", "--gn-font": "12px" } as React.CSSProperties} />
        <span className="flex-1" />
        {chat && chatTab === "chat"
          ? <IconButton label="Close this chat" onClick={newChat}><X size={15} /></IconButton>
          : <IconButton label="New chat" onClick={newChat}><Plus size={15} /></IconButton>}
        <IconButton label="Collapse sidebar" keys={KEYS.sidebar} onClick={() => set({ sidebarOpen: false })}><ChevronsLeft size={16} /></IconButton>
      </div>
      <div key={chatTab === "all" ? "all" : chat?.id ?? "new"} className="flex min-h-0 flex-1 animate-view flex-col">{chatTab === "all" ? <AllChats /> : chat ? <ChatView chat={chat} /> : <Welcome />}</div>
      <p className="shrink-0 px-4 pb-2.5 pt-1 text-center text-[11px] leading-4 text-muted">
        {AI_NAME} can make mistakes. Check important results before you trade.
      </p>
    </aside>
  );
}

type ChatEntry = AnimatedListEntry & { chat: Chat };

function AllChats() {
  const chats = useTerminal((s) => s.chats);
  const folders = useTerminal((s) => s.folders);
  const { set, deleteChat } = useTerminal.getState();
  const items = useMemo(() => [...folders.map((f) => ({ name: f, items: chats.filter((c) => c.folder === f) })), { name: "No folder", items: chats.filter((c) => !c.folder || !folders.includes(c.folder)) }]
    .flatMap((g) => g.items.map((chat, i): ChatEntry => ({ id: chat.id, chat, title: chat.title, heading: i ? undefined : g.name }))), [chats, folders]);
  if (!items.length) return (
    <FadeContent className="grid flex-1 place-content-center gap-1 px-6 text-center">
      <p className="font-medium">No chats yet</p>
      <p className="text-pretty text-muted">Ask {AI_NAME} about your chart and the conversation is kept here.</p>
    </FadeContent>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col [&_[role=listbox]]:!max-h-full">
      <AnimatedList className="min-h-0 flex-1" label="All chats. Enter opens a chat, Delete removes it" items={items} maxHeight="100%"
        onItemSelect={(e) => set({ activeChat: (e as ChatEntry).chat.id, chatTab: "chat" })} onItemDelete={(e) => deleteChat((e as ChatEntry).chat.id)}
        renderItem={(e, _, on) => {
          const { chat } = e as ChatEntry;
          return (
            <div className="flex h-9 items-center gap-2 pl-2 pr-1">
              <MessageSquareText size={14} className="shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{chat.title}</span>
              {/* A pointer shortcut only: the keyboard has Delete, and a button inside an option can't be reached by screen readers. */}
              <span aria-hidden title="Delete chat" onClick={(ev) => { ev.stopPropagation(); deleteChat(chat.id); }}
                className={`grid size-7 place-items-center rounded-md text-muted hover:bg-white/10 hover:text-fg pointer-coarse:opacity-100 ${on ? "" : "opacity-0"}`}><Trash2 size={13} /></span>
            </div>
          );
        }} />
    </div>
  );
}
