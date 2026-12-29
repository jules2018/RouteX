"use client";

import { useEffect, useRef, useState } from "react";

type ChatMessage = {
  id: number | string;
  sender_type: "driver" | "passenger";
  message: string;
  is_read: boolean;
  created_at: string;
};

type Props = {
  role: "driver" | "passenger";
  reservationId: number | string;
  name: string;
  journey: string;
  preview: boolean;
  previewCanSend?: boolean;
  api: (path: string, body?: object) => Promise<any>;
  onClose: () => void;
};

const raised =
  "bg-[#e9edf5] shadow-[5px_5px_10px_#c7cbd4,-4px_-4px_10px_#ffffff] dark:bg-[#292e37] dark:shadow-[5px_5px_10px_#171b22,-4px_-4px_10px_#414956]";

export default function TownConnectChat({
  role,
  reservationId,
  name,
  journey,
  preview,
  previewCanSend = true,
  api,
  onClose
}: Props) {

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [canSend, setCanSend] = useState(false);
  const [error, setError] = useState("");

  const apiRef = useRef(api);
  const sendingLock = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  apiRef.current = api;

  const endpoint =
    `${role === "driver" ? "/driver" : ""}/reservations/${reservationId}/messages`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();

    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {

    let active = true;
    let refreshing = false;

    if (preview) {
      setMessages([
        {
          id: 1,
          sender_type: role === "driver" ? "passenger" : "driver",
          message: role === "driver"
            ? "Hi, we will be ready at the pickup address."
            : "Hi, please confirm where I should collect you.",
          is_read: true,
          created_at: new Date().toISOString()
        }
      ]);

      setCanSend(previewCanSend);
      setLoading(false);
      return;
    }

    const refresh = async () => {

      if (!active || refreshing || document.hidden) return;

      refreshing = true;

      try {
        const data = await apiRef.current(endpoint);

        if (!active) return;

        if (!Array.isArray(data.messages)) {
          throw new Error("Invalid conversation response.");
        }

        setMessages(data.messages);
        setCanSend(data.can_send === true);
        setError("");

        const unread = (data.messages as ChatMessage[])
          .filter(m => m.sender_type !== role && !m.is_read);

        if (unread.length && !document.hidden) {
          await apiRef.current(`${endpoint}/read`, {
            through_message_id: unread[unread.length - 1].id
          });
        }

      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : "Unable to refresh messages.");
        }
      } finally {
        refreshing = false;
        if (active) setLoading(false);
      }
    };

    void refresh();

    const timer = window.setInterval(refresh, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };

  }, [endpoint, role, preview, previewCanSend]);

  const lastMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest"
    });
  }, [lastMessageId]);

  async function sendMessage() {

    const message = draft.trim();

    if (!message || !canSend || sendingLock.current) return;

    sendingLock.current = true;
    setSending(true);
    setError("");

    try {

      if (preview) {
        setMessages(current => [
          ...current,
          {
            id: Date.now(),
            sender_type: role,
            message,
            is_read: false,
            created_at: new Date().toISOString()
          }
        ]);

        setDraft("");
        return;
      }

      await apiRef.current(endpoint, { message });

      setDraft("");

      try {
        const data = await apiRef.current(endpoint);

        if (Array.isArray(data.messages)) {
          setMessages(data.messages);
          setCanSend(data.can_send === true);
        }
      } catch {
        setError("Message sent. Waiting for conversation refresh.");
      }

    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to send message.");
    } finally {
      sendingLock.current = false;
      setSending(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto w-[calc(100%-20px)] max-w-md overflow-hidden rounded-[24px] border-0 bg-[#e9edf5] p-0 text-[#263750] shadow-2xl backdrop:bg-black/50 dark:bg-[#292e37] dark:text-[#edf0f6]"
    >
      <section className="flex h-[75dvh] max-h-[650px] min-h-0 flex-col">

        <header className="flex shrink-0 items-center gap-3 p-4">

          <button
            type="button"
            aria-label="Close chat"
            onClick={onClose}
            className={raised + " grid h-10 w-10 shrink-0 place-items-center rounded-full active:scale-95"}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M19 12H5m7-7-7 7 7 7"/>
            </svg>
          </button>

          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-bold">{name}</h3>
            <p className="text-[11px] text-[#657084] dark:text-[#b1bccb]">
              Private reservation chat
            </p>
          </div>

          <svg viewBox="0 0 24 24" className="h-5 w-5 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" strokeWidth="1.7">
            <rect x="5" y="10" width="14" height="11" rx="3"/>
            <path d="M8 10V7a4 4 0 0 1 8 0v3"/>
          </svg>

        </header>

        <div className="mx-3 shrink-0 rounded-xl bg-[#dce4ef] px-3 py-2 text-center text-[11px] font-medium dark:bg-[#343e4e]">
          {journey}
          {preview && (
            <p className="mt-1 opacity-60">Preview conversation</p>
          )}
        </div>

        <div
          role="log"
          aria-label="Conversation"
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4"
        >

          {loading && (
            <p className="text-center text-xs opacity-60">
              Loading conversation...
            </p>
          )}

          {!loading && !messages.length && (
            <p className="py-8 text-center text-xs opacity-60">
              No messages yet. Start your conversation here.
            </p>
          )}

          {messages.map(m => {

            const own = m.sender_type === role;

            return (
              <div
                key={m.id}
                className={`flex ${own ? "justify-end" : "justify-start"}`}
              >
                <div className={`max-w-[85%] rounded-[16px] px-3 py-2.5 ${
                  own
                    ? "rounded-br-sm bg-[#263750] text-white"
                    : "rounded-bl-sm bg-[#d7deea] dark:bg-[#3a4556]"
                }`}>

                  <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">
                    {m.message}
                  </p>

                  <div className="mt-1 flex items-center justify-end gap-1.5 text-[9px] opacity-70">

                    {new Date(m.created_at).toLocaleTimeString("en-ZA", {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Africa/Johannesburg"
                    })}

                    {own && (
                      <span
                        aria-label={m.is_read ? "Read" : "Sent"}
                        className={m.is_read ? "text-[#6ee7b7]" : ""}
                      >
                        {m.is_read ? "\u2713\u2713" : "\u2713"}
                      </span>
                    )}

                  </div>

                </div>
              </div>
            );
          })}

          <div ref={bottomRef}/>

        </div>

        {error && (
          <p role="alert" className="px-4 py-2 text-xs text-red-600 dark:text-red-300">
            {error}
          </p>
        )}

        {!loading && canSend ? (

          <form
            onSubmit={e => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex shrink-0 items-end gap-2 border-t border-slate-300/50 p-3 dark:border-white/10"
          >

            <textarea
              rows={1}
              maxLength={2000}
              value={draft}
              disabled={sending}
              onChange={e => setDraft(e.target.value)}
              placeholder="Type a message..."
              aria-label="Message"
              className="max-h-24 min-h-11 min-w-0 flex-1 resize-none rounded-[18px] bg-transparent px-4 py-3 text-sm outline-none shadow-[inset_3px_3px_7px_#c7cbd4,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_7px_#171b22,inset_-3px_-3px_7px_#414956]"
            />

            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#ef6849] text-white shadow-[4px_4px_9px_#c7cbd4,-3px_-3px_8px_#ffffff] active:scale-95 disabled:opacity-40 dark:shadow-[4px_4px_9px_#171b22,-3px_-3px_8px_#414956]"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>
              </svg>
            </button>

          </form>

        ) : !loading && (

          <div className="shrink-0 border-t border-slate-300/50 p-4 text-center text-xs opacity-70 dark:border-white/10">
            This conversation is read-only.
          </div>

        )}

      </section>
    </dialog>
  );
}