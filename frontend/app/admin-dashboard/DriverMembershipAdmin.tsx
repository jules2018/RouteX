"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL } from "../lib/api";

export default function DriverMembershipAdmin({
  adminKey,
}: {
  adminKey: string;
}) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [month, setMonth] = useState("all");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<any>(null);
  const [mode, setMode] = useState<"verify" | "reject">("verify");
  const [transaction, setTransaction] = useState("");
  const [bankDate, setBankDate] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const card = "rounded-2xl border border-[#dce6f0] bg-white p-5 text-[#173d73] shadow-[0_4px_14px_rgba(23,61,115,0.06)]";

  const input = "w-full rounded-xl border border-[#dce6f0] bg-white px-3 py-2.5 text-[13px] text-[#173d73] outline-none focus:border-[#008c88]";

  const button = "rounded-xl bg-[#008c88] px-4 py-2.5 text-[12px] font-semibold text-white transition hover:bg-[#007570] disabled:opacity-40";

  const secondary = "rounded-xl border border-[#dce6f0] bg-white px-3 py-2 text-[12px] font-semibold text-[#173d73] hover:bg-slate-50 disabled:opacity-40";

  const load = useCallback(async () => {
    if (!adminKey) {
      setRows([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_URL}/admin/memberships`, {
        cache: "no-store",
        headers: { "X-RouteX-Admin-Key": adminKey },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load memberships.");
      }

      setRows(Array.isArray(data.memberships) ? data.memberships : []);
    } catch (e: any) {
      setRows([]);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    void load();
  }, [load]);

  function openPayment(item: any, action: "verify" | "reject") {
    setSelected(item);
    setMode(action);
    setTransaction("");
    setBankDate("");
    setAmount("");
    setNotes("");
    setConfirmed(false);
    setError("");
    setMessage("");
  }

  async function processPayment() {
    if (!selected?.payment_id || busy || !adminKey) return;

    if (mode === "verify") {
      if (!confirmed || !transaction.trim() || !bankDate) return;

      if (Number(amount) !== Number(selected.fee_amount)) {
        setError("The received amount must equal the membership fee.");
        return;
      }
    } else if (!notes.trim()) {
      setError("Enter a rejection reason.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `${API_URL}/admin/memberships/payments/${selected.payment_id}/${mode}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-RouteX-Admin-Key": adminKey,
          },
          body: JSON.stringify(
            mode === "verify"
              ? {
                  bank_transaction_id: transaction.trim(),
                  bank_payment_date: bankDate,
                  bank_received_amount: Number(amount),
                  admin_notes: notes.trim(),
                }
              : { rejection_reason: notes.trim() }
          ),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to process payment.");
      }

      setSelected(null);
      setMessage(
        mode === "verify"
          ? "Payment verified successfully."
          : "Payment rejected."
      );

      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const money = (value: any) => `R${Number(value || 0).toFixed(2)}`;

  const monthLabel = (value: string) =>
    new Date(String(value).slice(0, 10) + "T12:00:00Z")
      .toLocaleDateString("en-ZA", {
        month: "long",
        year: "numeric",
        timeZone: "Africa/Johannesburg",
      });

  const months = Array.from(
    new Set(rows.map((r) => String(r.billing_month).slice(0, 10)))
  ).sort().reverse();

  const monthlyRows = rows.filter(
    (r) => month === "all" || String(r.billing_month).slice(0, 10) === month
  );

  const paid = monthlyRows.filter(
    (r) => r.membership_status === "Paid"
  );

  const pending = monthlyRows.filter(
    (r) => r.payment_status === "pending"
  );

  const revenue = paid.reduce(
    (sum, r) => sum + Number(r.fee_amount || 0), 0
  );

  const visible = monthlyRows.filter((r) => {
    const matchesSearch =
      `${r.driver_name} ${r.invoice_reference || ""}`
        .toLowerCase()
        .includes(search.toLowerCase());

    const matchesFilter =
      filter === "all" ||
      (filter === "paid" && r.membership_status === "Paid") ||
      (filter === "pending" && r.payment_status === "pending") ||
      (filter === "unpaid" &&
        r.membership_status !== "Paid" &&
        r.payment_status !== "pending" &&
        r.membership_status !== "Cancelled" &&
        r.membership_status !== "Not renewed");

    return matchesSearch && matchesFilter;
  });

  if (!adminKey) {
    return (
      <div className={card}>
        Enter your administrator access key to manage memberships.
      </div>
    );
  }

  return (
    <section className="space-y-5 text-[#173d73]">

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#008c88]">
            Revenue management
          </p>
          <h2 className="mt-1 text-2xl font-bold text-[#173d73]">
            Driver Memberships
          </h2>
        </div>

        <button
          className={secondary}
          disabled={loading || busy}
          onClick={() => void load()}
        >
          Refresh
        </button>
      </div>

      <select
        className={input}
        value={month}
        onChange={(e) => setMonth(e.target.value)}
      >
        <option value="all">All membership months</option>
        {months.map((m) => (
          <option key={m} value={m}>{monthLabel(m)}</option>
        ))}
      </select>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Verified revenue", money(revenue)],
          ["Paid memberships", paid.length],
          ["Awaiting verification", pending.length],
          ["Membership requests", monthlyRows.length],
        ].map(([label, value]) => (
          <div key={label} className={card}>
            <p className="text-[12px] text-slate-500">{label}</p>
            <p className="mt-2 text-[26px] font-bold text-[#173d73]">
              {loading || error ? "-" : value}
            </p>
          </div>
        ))}
      </div>

      <div className={card}>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            className={input}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search driver or reference"
          />

          <select
            className={input}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Awaiting verification</option>
            <option value="unpaid">Awaiting payment</option>
          </select>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[13px] text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {message && (
        <p role="status" className="rounded-xl bg-[#008c88]/10 p-3 text-[13px]">
          {message}
        </p>
      )}

      {loading ? (
        <div className={card}>Loading memberships...</div>
      ) : error ? null : visible.length === 0 ? (
        <div className={card}>
          <h3 className="text-sm font-semibold">No membership requests</h3>
          <p className="mt-2 text-[12px]">
            Matching driver membership requests will appear here.
          </p>
        </div>
      ) : (
        visible.map((item) => (
          <div key={item.membership_id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold">
                  {item.driver_name}
                </h3>
                <p className="mt-1 text-[12px]">
                  {monthLabel(item.billing_month)}
                </p>
              </div>

              <span className="rounded-full bg-[#008c88]/10 px-3 py-1 text-[11px] font-semibold">
                {item.membership_status}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
              <div>
                <p className="opacity-70">Membership fee</p>
                <strong>{money(item.fee_amount)}</strong>
              </div>
              <div>
                <p className="opacity-70">Membership reference</p>
                <strong>{item.invoice_reference || "-"}</strong>
              </div>
              <div>
                <p className="opacity-70">Submitted amount</p>
                <strong>{money(item.submitted_amount)}</strong>
              </div>
              <div>
                <p className="opacity-70">EFT reference</p>
                <strong>{item.payment_reference || "-"}</strong>
              </div>
            </div>

            {item.rejection_reason && (
              <p className="mt-3 text-[12px] text-red-500">
                Rejection reason: {item.rejection_reason}
              </p>
            )}

            {item.payment_status === "pending" && (
              <div className="mt-4 flex gap-3">
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => openPayment(item, "verify")}
                >
                  Verify payment
                </button>
                <button
                  className={secondary}
                  disabled={busy}
                  onClick={() => openPayment(item, "reject")}
                >
                  Reject
                </button>
              </div>
            )}
          </div>
        ))
      )}

      {selected && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
          <div className={`${card} max-h-[90vh] w-full max-w-lg overflow-y-auto space-y-4`}>

            <h3 className="text-lg font-semibold">
              {mode === "verify" ? "Verify bank payment" : "Reject payment"}
            </h3>

            <p className="text-[13px]">
              {selected.driver_name} - {money(selected.fee_amount)}
            </p>

            {mode === "verify" && (
              <>
                <label className="block text-[12px]">
                  Bank transaction ID
                  <input
                    className={`${input} mt-1`}
                    value={transaction}
                    onChange={(e) => setTransaction(e.target.value)}
                    placeholder="Actual bank transaction identifier"
                  />
                </label>

                <label className="block text-[12px]">
                  Bank payment date
                  <input
                    type="date"
                    className={`${input} mt-1`}
                    value={bankDate}
                    onChange={(e) => setBankDate(e.target.value)}
                  />
                </label>

                <label className="block text-[12px]">
                  Actual amount received (R)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className={`${input} mt-1`}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>

                <label className="flex items-start gap-2 text-[12px]">
                  <input
                    type="checkbox"
                    className="mt-1 accent-[#008c88]"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  I have confirmed this transaction in the RouteX business bank account.
                </label>
              </>
            )}

            <label className="block text-[12px]">
              {mode === "verify" ? "Admin notes (optional)" : "Rejection reason"}
              <textarea
                className={`${input} mt-1`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
              />
            </label>

            {error && (
              <p role="alert" className="text-[12px] text-red-500">{error}</p>
            )}

            <div className="flex justify-end gap-3">
              <button
                className={secondary}
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>

              <button
                className={button}
                disabled={
                  busy ||
                  (mode === "verify"
                    ? !confirmed || !transaction.trim() || !bankDate ||
                      Number(amount) !== Number(selected.fee_amount)
                    : !notes.trim())
                }
                onClick={() => void processPayment()}
              >
                {busy ? "Processing..." : mode === "verify"
                  ? "Confirm payment"
                  : "Reject payment"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
