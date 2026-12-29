"use client";

import { useRef, useState } from "react";

type Props = {
  reservation: any;
  preview: boolean;
  api: (path: string, body?: object) => Promise<any>;
  onUpdated: (updated: any) => Promise<void> | void;
};

const raised =
  "rounded-full bg-[#e9edf5] px-4 py-3 text-xs font-semibold text-[#263750] shadow-[5px_5px_10px_#c7cbd4,-4px_-4px_10px_#ffffff] dark:bg-[#292e37] dark:text-white dark:shadow-[5px_5px_10px_#171b22,-4px_-4px_10px_#414956] disabled:opacity-50";

const coral =
  "rounded-full bg-gradient-to-br from-[#ff896e] to-[#e95c3e] px-4 py-3 text-xs font-semibold text-white disabled:opacity-50";

export default function TownConnectReservationActions({
  reservation: r,
  preview,
  api,
  onUpdated
}: Props) {

  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);

  const [mode, setMode] = useState<"cancel" | "alternatives">("cancel");
  const [reason, setReason] = useState("");
  const [alternatives, setAlternatives] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [committed, setCommitted] = useState(false);

  const canCancel =
    ["reserved", "confirmed"].includes(r.status) &&
    ["published", "confirmed", "boarding"].includes(r.departure_status) &&
    !["paid", "refunded"].includes(r.payment_status);

  const canRebook =
    r.status === "cancelled" &&
    ["driver", "system"].includes(r.cancelled_by) &&
    ["unpaid", "refunded"].includes(r.payment_status);

  function close() {
    if (!lock.current) dialog.current?.close();
  }

  function openCancel() {
    setMode("cancel");
    setReason("");
    setError("");
    setNotice("");
    dialog.current?.showModal();
  }

  async function refreshAfterSuccess(updated: any) {
    try {
      await onUpdated(updated);
    } catch {
      setNotice(
        "Your request was successful. Please refresh reservations."
      );
    }
  }

  async function cancelReservation() {

    if (lock.current || committed || !reason.trim()) return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {

      if (!preview) {
        await api(`/reservations/${r.id}/cancel`, {
          reason: reason.trim()
        });
      }

      setCommitted(true);
      dialog.current?.close();

      setNotice("Reservation cancelled.");

      await refreshAfterSuccess({
        status: "cancelled",
        cancelled_by: "passenger",
        cancellation_reason: reason.trim()
      });

    } catch (e) {
      setError(e instanceof Error
        ? e.message
        : "Unable to cancel reservation.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function findAlternatives() {

    if (lock.current || committed) return;

    lock.current = true;
    setBusy(true);
    setMode("alternatives");
    setError("");
    setSelected(null);
    setAlternatives([]);

    dialog.current?.showModal();

    try {

      if (preview) {

        const departure = new Date(r.departure_at);

        departure.setTime(departure.getTime() + 3600000);

        setAlternatives([{
          departure_id: 99005,
          driver_name: "Sample alternative driver",
          departure_at: departure.toISOString(),
          seat_fare: Number(r.total_fare) / Number(r.seat_count),
          private_fare: Number(r.total_fare),
          available_seats: Number(r.seat_count)
        }]);

      } else {

        const data = await api(
          `/reservations/${r.id}/alternatives`
        );

        if (!Array.isArray(data.alternatives)) {
          throw new Error("Invalid alternatives response.");
        }

        setAlternatives(data.alternatives);
      }

    } catch (e) {
      setError(e instanceof Error
        ? e.message
        : "Unable to find alternative transport.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function fare(d: any) {
    return r.booking_type === "private"
      ? Number(d.private_fare)
      : Number(d.seat_fare) * Number(r.seat_count);
  }

  async function rebook() {

    if (!selected || lock.current || committed) return;

    const total = fare(selected);
    const departureId = selected.departure_id ?? selected.id;

    if (!departureId || !Number.isFinite(total) || total <= 0) {
      setError("Invalid departure or fare.");
      return;
    }

    lock.current = true;
    setBusy(true);
    setError("");

    try {

      if (!preview) {
        await api(`/reservations/${r.id}/rebook`, {
          departure_id: departureId,
          expected_total_fare: total,
          expected_departure_at: selected.departure_at
        });
      }

      setCommitted(true);
      dialog.current?.close();

      setNotice("Replacement reservation created.");

      await refreshAfterSuccess({
        id: 99006,
        driver_name: selected.driver_name,
        departure_at: selected.departure_at,
        departure_status: "published",
        driver_confirmed_at: null,
        status: "reserved",
        cancelled_by: null,
        total_fare: total
      });

    } catch (e) {
      setError(e instanceof Error
        ? e.message
        : "Unable to reserve alternative transport.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">

      {notice && (
        <p role="status" className="text-xs text-green-700 dark:text-green-300">
          {notice}
        </p>
      )}

      {!committed && canCancel && (
        <button
          type="button"
          disabled={busy}
          onClick={openCancel}
          className={raised + " w-full !text-[#c94b36] dark:!text-[#ff9878]"}
        >
          Cancel reservation
        </button>
      )}

      {!committed && canRebook && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void findAlternatives()}
          className={coral + " w-full"}
        >
          Find alternative transport
        </button>
      )}

      <dialog
        ref={dialog}
        onCancel={e => {
          e.preventDefault();
          close();
        }}
        aria-label="Manage reservation"
        className="fixed inset-0 m-auto w-[calc(100%-24px)] max-w-md rounded-[24px] border-0 bg-[#e9edf5] p-5 text-[#263750] shadow-2xl backdrop:bg-black/50 dark:bg-[#292e37] dark:text-white"
      >

        <div className="max-h-[75dvh] space-y-4 overflow-y-auto">

          <h3 className="text-base font-bold">
            {mode === "cancel"
              ? "Cancel reservation?"
              : "Alternative transport"}
          </h3>

          <p className="text-xs opacity-70">
            {r.origin_town} &rarr; {r.destination_town}
          </p>

          {preview && (
            <p className="text-[10px] opacity-60">
              Preview only. No real reservation will change.
            </p>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-300">
              {error}
            </p>
          )}

          {mode === "cancel" ? (

            <>

              <p className="text-xs leading-relaxed">
                Your reserved seats will be released and the
                driver will be notified.
              </p>

              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="Reason for cancellation"
                maxLength={500}
                rows={3}
                disabled={busy}
                className="w-full resize-none rounded-[16px] bg-transparent p-3 text-sm outline-none shadow-[inset_3px_3px_7px_#c7cbd4,inset_-3px_-3px_7px_#ffffff] dark:shadow-none dark:border dark:border-white/10"
              />

              <div className="grid grid-cols-2 gap-3">

                <button
                  type="button"
                  disabled={busy}
                  className={raised}
                  onClick={close}
                >
                  Keep reservation
                </button>

                <button
                  type="button"
                  disabled={busy || !reason.trim()}
                  className={coral}
                  onClick={() => void cancelReservation()}
                >
                  {busy ? "Cancelling..." : "Yes, cancel"}
                </button>

              </div>

            </>

          ) : (

            <>

              {busy && !alternatives.length && (
                <p className="text-xs">
                  Searching for available transport...
                </p>
              )}

              {!busy && !alternatives.length && !error && (
                <p className="text-xs leading-relaxed">
                  No alternative departures are currently
                  available for your journey.
                </p>
              )}

              {alternatives.map(d => (

                <button
                  key={d.departure_id ?? d.id}
                  type="button"
                  disabled={busy}
                  onClick={() => setSelected(d)}
                  className={raised + " !rounded-[16px] w-full text-left " +
                    (selected === d
                      ? "ring-2 ring-[#219b50]"
                      : "")}
                >

                  <div className="flex justify-between gap-3">

                    <span>
                      {d.driver_name || "Available driver"}
                    </span>

                    <span className="text-green-700 dark:text-green-300">
                      R{fare(d).toFixed(0)}
                    </span>

                  </div>

                  <p className="mt-2 text-[11px] opacity-70">
                    {new Date(d.departure_at).toLocaleString(
                      "en-ZA", {
                        timeZone: "Africa/Johannesburg",
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit"
                      }
                    )}
                  </p>

                  <p className="mt-1 text-[10px] opacity-60">
                    {r.seat_count} reserved seats
                  </p>

                </button>

              ))}

              {selected && (
                <div className="space-y-2 text-xs">
                  <p>
                    Pickup: {r.pickup_address}
                  </p>
                  <p>
                    Drop-off: {r.dropoff_address}
                  </p>
                  <p className="font-bold">
                    New total cash fare: R{fare(selected).toFixed(0)}
                  </p>
                  <p className="opacity-70">
                    Your replacement reservation must still
                    be confirmed by the driver.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">

                <button
                  type="button"
                  disabled={busy}
                  className={raised}
                  onClick={close}
                >
                  Close
                </button>

                <button
                  type="button"
                  disabled={busy || !selected}
                  className={coral}
                  onClick={() => void rebook()}
                >
                  {busy ? "Please wait..." : "Reserve"}
                </button>

              </div>

            </>

          )}

        </div>

      </dialog>

    </div>
  );
}