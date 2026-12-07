"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, X, ShieldCheck, Check, CheckCheck } from "lucide-react";

type ChatMessage = {
  id: string;
  sender_type: "passenger" | "driver";
  message: string;
  is_read: boolean;
  created_at: string;
};

type Props = {
  bookingId: number | string;
  role: "passenger" | "driver";
  apiUrl: string;
  token: string;
};

export default function RouteXChat(props: Props) {
  if (process.env.NEXT_PUBLIC_ROUTEX_CHAT_ENABLED !== "true" || !props.token) {
    return null;
  }

  return (
    <ChatPanel
      key={`${props.role}-${props.bookingId}-${props.token}`}
      {...props}
    />
  );
}

function ChatPanel({ bookingId, role, apiUrl, token }: Props) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState("");

  const bottomRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef("");
  const sendBusy = useRef(false);
  const mounted = useRef(false);
  const lastAlertRef = useRef("");
  const audioRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    function unlockAudio() {
      try {
        if (!audioRef.current) {
          const AudioConstructor =
            window.AudioContext ||
            (window as any).webkitAudioContext;

          if (!AudioConstructor) return;

          audioRef.current = new AudioConstructor();
        }
        if (audioRef.current.state === "suspended") {
          void audioRef.current.resume().catch(() => {});
        }
      } catch {}
    }

    document.addEventListener("pointerdown", unlockAudio);
    document.addEventListener("keydown", unlockAudio);

    return () => {
      document.removeEventListener("pointerdown", unlockAudio);
      document.removeEventListener("keydown", unlockAudio);
      const audio = audioRef.current;
      audioRef.current = null;
      if (audio) void audio.close().catch(() => {});
    };
  }, []);

  function playMessageAlert() {
    try {
      navigator.vibrate?.([150, 80, 150]);
    } catch {}

    try {
      const audio = audioRef.current;

      if (!audio || audio.state !== "running") return;

      const notes = [659, 880, 1318];
      const startTime = audio.currentTime;

      notes.forEach((frequency, index) => {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        const time = startTime + index * 0.13;

        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, time);

        gain.gain.setValueAtTime(0.001, time);
        gain.gain.exponentialRampToValueAtTime(
          0.22, time + 0.015
        );
        gain.gain.exponentialRampToValueAtTime(
          0.001, time + 0.20
        );

        oscillator.connect(gain);
        gain.connect(audio.destination);

        oscillator.start(time);
        oscillator.stop(time + 0.22);

        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
        };
      });
    } catch {}
  }

  const endpoint = `${apiUrl}/${role}/chat/${bookingId}`;

  const quickReplies = role === "passenger"
    ? ["I'm outside", "I'm coming", "Where are you?", "Thank you"]
    : ["I'm on my way", "I've arrived", "Where are you?", "Thank you"];

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();

    async function refresh() {
      try {
        const response = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal
        });

        const data = await response.json();

        if (!active) return;

        if (!response.ok) {
          setAvailable(false);

          if ([401, 403, 404, 409, 503].includes(response.status)) {
            setMessages([]);
            setSessionId("");
            sessionRef.current = "";
            setUnread(0);
            setDraft("");
          }

          setError(data.error || "Chat unavailable.");
          return;
        }

        const nextSession = String(data.chat_session_id);

        if (sessionRef.current !== nextSession) {
          setDraft("");
          sessionRef.current = nextSession;
        }

        const nextMessages: ChatMessage[] = Array.isArray(data.messages)
          ? data.messages
          : [];

        setSessionId(nextSession);
        setMessages(nextMessages);
        const unreadCount = Number(data.unread_count) || 0;
        setUnread(unreadCount);

        const incoming = nextMessages.filter(
          item => item.sender_type !== role && !item.is_read
        );

        const latestIncoming = incoming[incoming.length - 1];

        if (unreadCount > 0 && latestIncoming) {
          const alertKey = nextSession + ":" + latestIncoming.id;

          if (lastAlertRef.current !== alertKey) {
            lastAlertRef.current = alertKey;

            playMessageAlert();
          }
        }
        setAvailable(true);
        setError("");

        if (
          open &&
          document.visibilityState === "visible" &&
          data.unread_count > 0 &&
          nextMessages.length > 0
        ) {
          const readResponse = await fetch(`${endpoint}/read`, {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              chat_session_id: nextSession,
              through_message_id: nextMessages[nextMessages.length - 1].id
            }),
            signal: controller.signal
          });

          if (active && readResponse.ok) {
            setUnread(0);
          }
        }
      } catch {
        if (active) {
          setAvailable(false);
          setError("Connection interrupted. Reconnecting...");
        }
      } finally {
        if (active) {
          timer = setTimeout(
            refresh,
            document.visibilityState === "visible" ? (open ? 1000 : 2000) : 5000
          );
        }
      }
    }

    refresh();

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [endpoint, token, open]);

  const lastMessageId = messages[messages.length - 1]?.id;

  const incomingUnread = messages.filter(
    item => item.sender_type !== role && !item.is_read
  );

  const latestUnread = incomingUnread[incomingUnread.length - 1];

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [open, lastMessageId]);

  async function sendMessage() {
    const message = draft.trim();
    const currentSession = sessionId;

    if (!message || !available || !currentSession || sendBusy.current) {
      return;
    }

    sendBusy.current = true;
    setSending(true);
    setError("");

    try {
      const response = await fetch(`${endpoint}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          chat_session_id: currentSession,
          message
        })
      });

      const data = await response.json();

      if (!mounted.current || sessionRef.current !== currentSession) return;

      if (!response.ok) {
        if ([401, 403, 404, 409, 503].includes(response.status)) {
          setAvailable(false);
          setMessages([]);
          setSessionId("");
          sessionRef.current = "";
          setUnread(0);
          setDraft("");
        }

        throw new Error(data.error || "Message could not be sent.");
      }

      setMessages(previous =>
        previous.some(item => item.id === data.message.id)
          ? previous
          : [...previous, data.message]
      );

      setDraft("");

    } catch (err) {
      if (mounted.current) {
        setError(err instanceof Error ? err.message : "Unable to send message.");
      }
    } finally {
      sendBusy.current = false;

      if (mounted.current) {
        setSending(false);
      }
    }
  }

  function formatTime(value: string) {
    return new Date(value).toLocaleTimeString("en-ZA", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Africa/Johannesburg"
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#ed542e] px-3 py-2 text-xs font-semibold text-white transition active:scale-[0.98]"
      >
        <MessageCircle size={16} />
        Chat
        {unread > 0 && (
          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#dc2626] px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {!open && unread > 0 && latestUnread && (
        <div
          className="fixed inset-x-3 top-[max(16px,env(safe-area-inset-top))] z-[9998] mx-auto max-w-md"
          aria-live="polite"
        >
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-[#202e43] p-3 text-left text-white shadow-xl"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#354761]">
              <MessageCircle size={20} />
            </span>

            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold">
                New message from your {role === "passenger" ? "driver" : "passenger"}
              </span>

              <span className="mt-1 block truncate text-xs text-[#d3dce8]">
                {latestUnread.message}
              </span>

              <span className="mt-1 block text-[10px] text-[#a9bdd7]">
                Tap to reply
              </span>
            </span>

            <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-[#dc2626] px-1 text-[11px] font-bold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/50 p-2 backdrop-blur-sm sm:items-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="RouteX Chat"
            className="flex h-[min(620px,85dvh)] w-full max-w-md flex-col overflow-hidden rounded-[24px] bg-[#edf1f7] text-[#202b3c] shadow-2xl dark:bg-[#17191e] dark:text-white"
          >
            <header className="flex items-center gap-3 border-b border-black/5 p-4 dark:border-white/10">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#ff6846]/15 text-[#ff6846]">
                <MessageCircle size={20} />
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold">RouteX Chat</h3>
                <p className="text-[10px] opacity-60">
                  {role === "passenger" ? "Your driver" : "Your passenger"}
                  {" - Booking #"}{bookingId}
                </p>
              </div>

              <ShieldCheck size={18} className="text-green-500" />

              <button
                type="button"
                aria-label="Close chat"
                onClick={() => setOpen(false)}
                className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X size={18} />
              </button>
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <p className="text-center text-[10px] opacity-50">
                Private booking conversation
              </p>

              {messages.length === 0 && available && (
                <p className="py-8 text-center text-xs opacity-60">
                  Start a conversation with a quick reply.
                </p>
              )}

              {messages.map(message => {
                const own = message.sender_type === role;

                return (
                  <div
                    key={message.id}
                    className={`flex ${own ? "justify-end" : "justify-start"}`}
                  >
                    <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${
                      own
                        ? "rounded-br-sm bg-[#ed684b] text-white"
                        : "rounded-bl-sm bg-white shadow-sm dark:bg-[#30333b]"
                    }`}>
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">
                        {message.message}
                      </p>

                      <div className="mt-1 flex items-center justify-end gap-1 text-[9px] opacity-70">
                        {formatTime(message.created_at)}
                        {own && (
                          message.is_read
                            ? <CheckCheck size={13} />
                            : <Check size={13} />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              <div ref={bottomRef} />
            </div>

            {error && (
              <p role="status" className="px-4 py-2 text-center text-[11px] text-[#ed684b]">
                {error}
              </p>
            )}

            <div className="border-t border-black/5 p-3 dark:border-white/10">
              <div className="mb-3 flex flex-wrap gap-1.5">
                {quickReplies.map(reply => (
                  <button
                    type="button"
                    key={reply}
                    disabled={!available || sending}
                    onClick={() => setDraft(reply)}
                    className="rounded-full bg-white px-3 py-1.5 text-[10px] font-medium text-[#ed684b] shadow-sm disabled:opacity-40 dark:bg-[#30333b]"
                  >
                    {reply}
                  </button>
                ))}
              </div>

              <form
                className="flex items-end gap-2"
                onSubmit={event => {
                  event.preventDefault();
                  void sendMessage();
                }}
              >
                <textarea
                  rows={1}
                  maxLength={2000}
                  value={draft}
                  disabled={!available || sending}
                  onChange={event => setDraft(event.target.value)}
                  placeholder="Type a message..."
                  aria-label="Message"
                  className="min-h-10 min-w-0 flex-1 resize-none rounded-2xl bg-white px-4 py-3 text-xs outline-none shadow-inner dark:bg-[#292e37]"
                />

                <button
                  type="submit"
                  aria-label="Send message"
                  disabled={!available || !draft.trim() || sending}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#ff6846] text-white disabled:opacity-40"
                >
                  <Send size={17} />
                </button>
              </form>

              <p className="mt-2 text-center text-[9px] opacity-50">
                Chat closes when your ride ends.
              </p>
            </div>
          </section>
        </div>
      )}
    </>
  );
}