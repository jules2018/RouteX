"use client";

import { useEffect, useRef, useState } from "react";

type Notice = {
  id: number | string;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
  reservation_id?: number | string;
  departure_id?: number | string;
};

type Props = {
  role: "driver" | "passenger";
  preview: boolean;
  api: (path: string, body?: object) => Promise<any>;
  onOpenNotification?: (notice: Notice) => Promise<void> | void;
};

const raised =
  "bg-[#e9edf5] shadow-[5px_5px_10px_#c7cbd4,-4px_-4px_10px_#ffffff] dark:bg-[#292e37] dark:shadow-[5px_5px_10px_#171b22,-4px_-4px_10px_#414956]";

export default function TownConnectNotifications({
  role,
  preview,
  api,
  onOpenNotification
}: Props) {

  const [notifications, setNotifications] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [alert, setAlert] = useState("");

  const audioRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    const unlockAudio = () => {
      try {
        if (!audioRef.current) {
          audioRef.current = new AudioContext();
        }

        if (audioRef.current.state === "suspended") {
          void audioRef.current.resume().catch(() => {});
        }
      } catch {}
    };

    window.addEventListener("pointerdown", unlockAudio);
    window.addEventListener("keydown", unlockAudio);

    return () => {
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);

      const ctx = audioRef.current;
      audioRef.current = null;

      if (ctx) void ctx.close().catch(() => {});
    };
  }, []);

  function playNotificationSound() {
    try {
      const ctx = audioRef.current;

      if (!ctx || ctx.state !== "running") return;

      const start = ctx.currentTime;

      [880, 1175, 1568].forEach((frequency, index) => {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();

        const time = start + index * 0.24;

        oscillator.type = "triangle";
        oscillator.frequency.value = frequency;

        gain.gain.setValueAtTime(0.001, time);
        gain.gain.exponentialRampToValueAtTime(0.85, time + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.21);

        oscillator.connect(gain);
        gain.connect(ctx.destination);

        oscillator.start(time);
        oscillator.stop(time + 0.23);
      });

    } catch {}
  }

  const apiRef = useRef(api);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const latestId = useRef<string | null>(null);
  const actionLock = useRef(false);
  const revision = useRef(0);

  apiRef.current = api;

  const endpoint = role === "driver"
    ? "/driver/notifications"
    : "/notifications";

  useEffect(() => {

    if (preview) {

      setNotifications([
        {
          id: 99003,
          notification_type: "new_message",
          title: "New message",
          message: role === "driver"
            ? "You have a new message from your passenger."
            : "You have a new message from your driver.",
          is_read: false,
          created_at: new Date().toISOString(),
          reservation_id: 99001
        },
        {
          id: 99002,
          notification_type: role === "driver"
            ? "new_reservation"
            : "departure_confirmed",
          title: role === "driver"
            ? "New reservation"
            : "Journey confirmed",
          message: role === "driver"
            ? "A passenger has reserved a seat."
            : "Your Town Connect journey is confirmed.",
          is_read: false,
          created_at: new Date().toISOString()
        }
      ]);

      setUnread(2);
      return;
    }

    let active = true;
    let refreshing = false;

    latestId.current = null;

    async function refresh() {

      if (!active || refreshing || document.hidden ||
          actionLock.current) return;

      refreshing = true;
      const currentRevision = revision.current;

      try {

        const data = await apiRef.current(endpoint);

        if (!active || currentRevision !== revision.current) return;

        if (!Array.isArray(data.notifications) ||
            !Number.isFinite(Number(data.unread_count))) {
          throw new Error("Invalid notification response.");
        }

        const rows = data.notifications as Notice[];
        const newest = rows[0];

        if (
          newest &&
          latestId.current !== null &&
          String(newest.id) !== latestId.current &&
          !newest.is_read
        ) {
          setAlert(newest.title);
          playNotificationSound();
        }

        if (newest) {
          latestId.current = String(newest.id);
        }

        setNotifications(rows);
        setUnread(Number(data.unread_count));
        setError("");

      } catch (e) {

        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to refresh notifications."
          );
        }

      } finally {
        refreshing = false;
      }
    }

    void refresh();

    const timer = window.setInterval(refresh, 5000);

    const resume = () => {
      if (!document.hidden) void refresh();
    };

    document.addEventListener("visibilitychange", resume);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };

  }, [endpoint, preview, role]);

  useEffect(() => {

    if (!alert) return;

    const timer = window.setTimeout(() => {
      setAlert("");
    }, 5000);

    return () => window.clearTimeout(timer);

  }, [alert]);

  useEffect(() => {

    const dialog = dialogRef.current;

    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();

  }, [open]);

  async function markRead(item: Notice) {

    if (actionLock.current) return;

    actionLock.current = true;
    revision.current += 1;
    setBusy(true);
    setError("");

    try {

      if (!item.is_read) {

        if (!preview) {
          await apiRef.current(
            `${endpoint}/${item.id}/read`, {}
          );
        }

        setNotifications(current =>
          current.map(n =>
            n.id === item.id
              ? { ...n, is_read: true }
              : n
          )
        );

        setUnread(current => Math.max(0, current - 1));
      }

      if (onOpenNotification) {
        await onOpenNotification(item);
        setOpen(false);
      }

    } catch (e) {
      setError(e instanceof Error
        ? e.message
        : "Unable to open notification.");
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  async function markAllRead() {

    if (actionLock.current) return;

    actionLock.current = true;
    revision.current += 1;
    setBusy(true);
    setError("");

    try {

      if (!preview) {
        await apiRef.current(`${endpoint}/read-all`, {});
      }

      setNotifications(current =>
        current.map(n => ({ ...n, is_read: true }))
      );

      setUnread(0);

    } catch (e) {
      setError(e instanceof Error
        ? e.message
        : "Unable to mark notifications as read.");
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  return (
    <>

      <button
        type="button"
        aria-label={`Notifications, ${unread} unread`}
        onClick={() => {
          if (preview) playNotificationSound();
          setAlert("");
          setOpen(true);
        }}
        className={(role === "passenger" ? "bg-[#e9edf5] shadow-none dark:bg-[#292e37]" : raised) + " relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#263750] transition active:scale-95 dark:text-white"}
      >

        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
        </svg>

        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-[#dc3545] px-1 text-[10px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}

      </button>

      {alert && !open && (
        <button
          type="button"
          role="status"
          onClick={() => {
            setAlert("");
            setOpen(true);
          }}
          className="fixed left-1/2 top-4 z-[9999] w-[calc(100%-32px)] max-w-sm -translate-x-1/2 rounded-[16px] bg-[#263750] px-4 py-3 text-left text-white shadow-xl"
        >
          <span className="block text-xs font-bold">
            {alert}
          </span>
          <span className="mt-1 block text-[10px] opacity-80">
            Tap to view notifications
          </span>
        </button>
      )}

      <dialog
        ref={dialogRef}
        onCancel={e => {
          e.preventDefault();
          setOpen(false);
        }}
        className="fixed inset-0 m-auto w-[calc(100%-20px)] max-w-md overflow-hidden rounded-[24px] border-0 bg-[#e9edf5] p-0 text-[#263750] shadow-2xl backdrop:bg-black/50 dark:bg-[#292e37] dark:text-white"
      >

        <section className="flex max-h-[80dvh] min-h-0 flex-col">

          <header className="flex items-center gap-3 p-4">

            <button
              type="button"
              aria-label="Close notifications"
              onClick={() => setOpen(false)}
              className={raised + " grid h-9 w-9 shrink-0 place-items-center rounded-full"}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4"
                fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M19 12H5m7-7-7 7 7 7"/>
              </svg>
            </button>

            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold">
                Notifications
              </h3>
              <p className="text-[11px] opacity-60">
                {unread} unread
              </p>
            </div>

            <button
              type="button"
              disabled={busy || unread === 0}
              onClick={() => void markAllRead()}
              className={raised + " rounded-full px-3 py-2 text-[10px] font-semibold disabled:opacity-40"}
            >
              Mark all read
            </button>

          </header>

          {preview && (
            <p className="px-4 pb-2 text-center text-[10px] opacity-60">
              Preview notifications
            </p>
          )}

          {error && (
            <p role="alert" className="px-4 py-2 text-xs text-red-600 dark:text-red-300">
              {error}
            </p>
          )}

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">

            {!notifications.length && (
              <p className="py-8 text-center text-sm opacity-60">
                No notifications yet.
              </p>
            )}

            {notifications.map(n => (

              <button
                key={n.id}
                type="button"
                disabled={busy}
                onClick={() => void markRead(n)}
                className={raised + " flex w-full items-start gap-3 rounded-[18px] p-3 text-left transition active:scale-[0.98]"}
              >

                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#d7e0ec] dark:bg-[#3a4556]">

                  {n.notification_type === "new_message" ? (

                    <svg viewBox="0 0 24 24" className="h-4 w-4"
                      fill="none" stroke="currentColor" strokeWidth="1.8">
                      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l2-5a8.5 8.5 0 1 1 15-3.5Z"/>
                    </svg>

                  ) : (

                    <svg viewBox="0 0 24 24" className="h-4 w-4"
                      fill="none" stroke="currentColor" strokeWidth="1.8">
                      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
                    </svg>

                  )}

                </div>

                <div className="min-w-0 flex-1">

                  <p className="break-words text-xs font-bold">
                    {n.title.replace(/^Town Connect\s*-\s*/i, "")}
                  </p>

                  <p className="mt-1 break-words text-[11px] leading-relaxed text-[#657084] dark:text-[#b1bccb]">
                    {n.message}
                  </p>

                  <p className="mt-2 text-[10px] opacity-60">
                    {new Date(n.created_at).toLocaleString("en-ZA", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Africa/Johannesburg"
                    })}
                  </p>

                </div>

                {!n.is_read && (
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-[#dc3545]"/>
                )}

              </button>

            ))}

          </div>

        </section>

      </dialog>

    </>
  );
}