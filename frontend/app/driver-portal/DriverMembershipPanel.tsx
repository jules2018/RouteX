"use client";

import { useEffect, useState } from "react";
import { API_URL } from "../lib/api";

export default function DriverMembershipPanel() {
  const [overview, setOverview] = useState<any>(null);
  const [agreement, setAgreement] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showAgreement, setShowAgreement] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [nextMonth, setNextMonth] = useState(false);
  const [reference, setReference] = useState("");

  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  async function toggleHistory() {
    if (showHistory) {
      setShowHistory(false);
      return;
    }

    setShowHistory(true);
    setHistoryLoading(true);
    setHistoryError("");

    try {
      const data = await api("/driver/membership/history");
      setPaymentHistory(Array.isArray(data.payments) ? data.payments : []);
    } catch (e: any) {
      setHistoryError(e.message || "Unable to load payment history.");
    } finally {
      setHistoryLoading(false);
    }
  }


  const card = "rounded-2xl bg-[#e9edf4] p-4 shadow-[5px_5px_12px_#c6ccd5,-5px_-5px_12px_#ffffff] dark:bg-[#252830] dark:shadow-[5px_5px_12px_#14161b,-4px_-4px_10px_#30343d]";

  const primary = "w-full rounded-xl bg-[#ff6846] px-4 py-3 text-[13px] font-semibold text-white shadow-md disabled:opacity-40";

  const secondary = "rounded-xl px-3 py-2.5 text-[13px] font-semibold shadow-[3px_3px_7px_#c6ccd5,-3px_-3px_7px_#ffffff] dark:shadow-[3px_3px_7px_#15171c,-3px_-3px_7px_#30343d]";

  async function api(path: string, body?: any) {
    const token =
      localStorage.getItem("driverToken") ||
      sessionStorage.getItem("driverToken");

    if (!token) throw new Error("Please sign in again.");

    const response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : {
        body: JSON.stringify(body)
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Request unsuccessful.");
    }

    return data;
  }

  async function load() {
    const [membershipData, agreementData] = await Promise.all([
      api("/driver/membership"),
      api("/driver/membership/agreement"),
    ]);

    setOverview(membershipData);
    setAgreement(agreementData.agreement);
  }

  useEffect(() => {
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message || "Unable to complete request.");
    } finally {
      setBusy(false);
    }
  }

  function formatDate(value: string) {
    if (!value) return "-";

    return new Date(value.slice(0, 10) + "T12:00:00Z")
      .toLocaleDateString("en-ZA", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Johannesburg",
      });
  }

  function formatMonth(value: string) {
    return new Date(value.slice(0, 10) + "T12:00:00Z")
      .toLocaleDateString("en-ZA", {
        month: "long",
        year: "numeric",
        timeZone: "Africa/Johannesburg",
      });
  }

  if (loading) {
    return <div className={card}>Loading membership...</div>;
  }

  if (!overview) {
    return (
      <div className={card}>
        <p className="text-sm">{error || "Membership unavailable."}</p>
        <button
          className={secondary + " mt-3"}
          disabled={busy}
          onClick={() => void action(async () => {})}
        >
          Try again
        </button>
      </div>
    );
  }

  const currentMonth = String(overview.current_month).slice(0, 10);
  const following = new Date(currentMonth + "T12:00:00Z");
  following.setUTCMonth(following.getUTCMonth() + 1);

  const followingMonth = following.toISOString().slice(0, 10);
  const selectedMonth = nextMonth ? followingMonth : currentMonth;

  const membership = nextMonth
    ? overview.next_membership
    : overview.current_membership;

  const paid = membership?.status === "Paid";
  const pending = membership?.status === "Awaiting verification";
  const cancelled = membership?.status === "Cancelled";

  const fee = Number(membership?.fee_amount ?? overview.monthly_fee);

  return (
    <section className="mt-6 space-y-4 text-[#344152] dark:text-[#e8ecf2]">

      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#596779] dark:text-[#aab5c4]">
            Driver account
          </p>
          <h2 className="mt-1 text-[21px] font-semibold">
            Membership &amp; Payments
          </h2>
        </div>

        <button
          type="button"
          className={secondary}
          disabled={busy}
          onClick={() => void action(async () => {})}
        >
          Refresh
        </button>
      </div>

      {!overview.billing_enabled && (
        <div className={card}>
          <p className="text-[13px] font-semibold">
            Membership launching soon
          </p>
          <p className="mt-1 text-[12px] text-[#596779] dark:text-[#aab5c4]">
            Payments are not open yet.
            Launch date: {formatDate(overview.launch_date)}.
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {[false, true].map((next) => (
          <button
            key={String(next)}
            type="button"
            onClick={() => {
              setNextMonth(next);
              setReference("");
              setMessage("");
              setError("");
            }}
            className={`${secondary} ${
              nextMonth === next
                ? "text-[#ff6846] ring-1 ring-[#ff6846]"
                : ""
            }`}
          >
            {formatMonth(next ? followingMonth : currentMonth)}
          </button>
        ))}
      </div>

      <div className={card}>
        <div className="flex items-center justify-between">
          <p className="text-[12px] font-semibold">
            Monthly membership
          </p>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            paid
              ? "bg-[#ff6846] text-white"
              : "bg-slate-500/15"
          }`}>
            {membership?.status || "Not purchased"}
          </span>
        </div>

        <div className="mt-4 flex items-baseline gap-2">
          <span className="text-[30px] font-semibold tracking-tight">
            R{fee.toFixed(2)}
          </span>
          <span className="text-[12px] text-[#596779] dark:text-[#aab5c4]">
            / month
          </span>
        </div>

        <p className="mt-1 text-[12px] text-[#596779] dark:text-[#aab5c4]">
          {membership
            ? `${formatDate(membership.start_date)} - ${formatDate(membership.end_date)}`
            : formatMonth(selectedMonth)}
        </p>

        <div className="mt-4 flex justify-between border-t border-slate-400/20 pt-3 text-[13px]">
          <span>Ride commission</span>
          <strong className="text-[#ff6846]">0%</strong>
        </div>

        <div className="mt-3 flex justify-between text-[13px]">
          <span>Registration fee</span>
          <strong>R0.00</strong>
        </div>
      </div>

      <div className={card}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-semibold">
              Driver agreement
            </h3>
            <p className="mt-1 text-[12px] text-[#596779] dark:text-[#aab5c4]">
              {!agreement
                ? "Not published yet"
                : agreement.accepted
                  ? "Accepted"
                  : "Acceptance required"}
            </p>
          </div>

          {agreement && (
            <button
              className={secondary}
              onClick={() => setShowAgreement(!showAgreement)}
            >
              {showAgreement ? "Close" : "View"}
            </button>
          )}
        </div>

        {showAgreement && agreement && (
          <div className="mt-4 space-y-4">
            <h3 className="text-sm font-semibold">
              {agreement.title}
            </h3>
            <p className="text-[12px]">
              Version {agreement.version}
            </p>

            <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-xl bg-black/5 p-3 text-[13px] leading-relaxed dark:bg-black/20">
              {agreement.content}
            </div>

            {!agreement.accepted && (
              <>
                <label className="flex items-start gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={accepted}
                    onChange={(e) => setAccepted(e.target.checked)}
                    className="mt-1 accent-[#ff6846]"
                  />
                  I have read and agree to the driver agreement.
                </label>

                <button
                  className={primary}
                  disabled={!accepted || busy}
                  onClick={() => void action(async () => {
                    await api("/driver/membership/agreement/accept", {
                      agreement_id: agreement.id,
                      accepted: true,
                    });
                    setShowAgreement(false);
                    setMessage("Agreement accepted successfully.");
                  })}
                >
                  Accept agreement
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className={card}>
        <h3 className="text-[14px] font-semibold">
          Membership payment
        </h3>

        {paid ? (
          <p className="mt-3 text-[13px] font-semibold text-[#ff6846]">
            Your membership payment has been verified.
          </p>
        ) : pending ? (
          <p className="mt-3 text-[13px]">
            Payment submitted. Awaiting bank verification.
          </p>
        ) : cancelled ? (
          <p className="mt-3 text-[13px]">
            This membership has been cancelled. Contact RouteX support.
          </p>
        ) : !overview.billing_enabled ? (
          <p className="mt-3 text-[13px] text-[#596779] dark:text-[#aab5c4]">
            Payments are currently disabled.
          </p>
        ) : !agreement?.accepted ? (
          <p className="mt-3 text-[13px]">
            Accept your driver agreement before purchasing membership.
          </p>
        ) : !membership ? (
          <button
            className={primary + " mt-4"}
            disabled={busy}
            onClick={() => void action(async () => {
              await api("/driver/membership/request", {
                billing_month: selectedMonth,
              });
            })}
          >
            Request membership
          </button>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex justify-between text-[13px]">
              <span>Amount</span>
              <strong>R{fee.toFixed(2)}</strong>
            </div>

            <div className="flex flex-wrap justify-between gap-2 text-[13px]">
              <span>Payment reference</span>
              <strong>{membership.invoice_reference}</strong>
            </div>

            {overview.bank_details ? (
              <div className="space-y-3 rounded-xl p-3 shadow-[inset_3px_3px_7px_#c6ccd5,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_7px_#15171c,inset_-3px_-3px_7px_#30343d]">

                <h4 className="text-[13px] font-semibold text-[#ff6846]">
                  Business banking details
                </h4>

                {[
                  ["Bank", overview.bank_details.bank_name],
                  ["Account holder", overview.bank_details.account_holder],
                  ["Account number", overview.bank_details.account_number],
                  ["Account type", overview.bank_details.account_type],
                  ["Branch code", overview.bank_details.branch_code],
                  ["Payment reference", membership.invoice_reference],
                ].map(([label, value]) => (
                  <div key={label} className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="opacity-70">{label}</span>
                    <div className="flex items-center gap-2">
                      <strong>{value}</strong>
                      {["Account number", "Payment reference"].includes(label) && (
                        <button
                          type="button"
                          className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[#ff6846]"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(String(value));
                              setMessage(`${label} copied.`);
                            } catch {
                              setError("Unable to copy. Please copy manually.");
                            }
                          }}
                        >
                          Copy
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                <p className="border-t border-slate-400/20 pt-3 text-[11px] leading-relaxed">
                  Pay the exact membership amount using your unique
                  payment reference. Your membership will be confirmed
                  after bank verification.
                </p>
              </div>
            ) : (
              <p className="rounded-xl bg-[#ff6846]/10 p-3 text-[12px]">
                Business banking details are not available yet.
                Please do not make a payment.
              </p>
            )}

            <label className="block text-[12px] font-semibold">
              Your EFT payment reference
              <input
                value={reference}
                maxLength={120}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Enter payment reference"
                className="mt-2 w-full rounded-xl bg-transparent p-3 text-[13px] outline-none shadow-[inset_3px_3px_7px_#c6ccd5,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_7px_#15171c,inset_-3px_-3px_7px_#30343d]"
              />
            </label>

            <button
              className={primary}
              disabled={busy || !reference.trim() || !overview.bank_details}
              onClick={() => void action(async () => {
                await api("/driver/membership/payment", {
                  membership_id: membership.membership_id,
                  amount: fee,
                  payment_reference: reference.trim(),
                });
                setReference("");
                setMessage("Payment submitted for verification.");
              })}
            >
              Submit payment details
            </button>
          </div>
        )}
      </div>

            <div className={card}>
        <button
          type="button"
          onClick={() => void toggleHistory()}
          aria-expanded={showHistory}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <div>
            <h3 className="text-[14px] font-semibold">
              Payment history
            </h3>
            <p className="mt-1 text-[11px] opacity-70">
              View your membership payments
            </p>
          </div>
          <span className="text-[12px] font-semibold text-[#ff6846]">
            {showHistory ? "Hide" : "View"}
          </span>
        </button>

        {showHistory && (
          <div className="mt-4 space-y-3">
            {historyLoading ? (
              <p className="text-[12px]">Loading payments...</p>
            ) : historyError ? (
              <p className="text-[12px] text-red-500">{historyError}</p>
            ) : paymentHistory.length === 0 ? (
              <p className="rounded-xl bg-black/5 p-3 text-center text-[12px] opacity-70 dark:bg-black/20">
                No membership payments yet.
              </p>
            ) : (
              paymentHistory.map((payment) => (
                <div
                  key={payment.payment_id}
                  className="rounded-xl p-3 shadow-[inset_3px_3px_7px_#c6ccd5,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_7px_#15171c,inset_-3px_-3px_7px_#30343d]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[13px]">
                      {formatMonth(payment.billing_month)}
                    </strong>
                    <strong className="text-[15px] text-[#ff6846]">
                      R{Number(payment.amount).toFixed(2)}
                    </strong>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="opacity-70">
                      {formatDate(payment.submitted_at)}
                    </span>
                    <span className={`rounded-full px-2 py-1 font-semibold ${
                      payment.status === "rejected"
                        ? "bg-red-500/10 text-red-500"
                        : "bg-[#ff6846]/10 text-[#ff6846]"
                    }`}>
                      {payment.status === "verified"
                        ? "Verified"
                        : payment.status === "rejected"
                          ? "Rejected"
                          : "Awaiting verification"}
                    </span>
                  </div>

                  <p className="mt-2 break-all text-[11px] opacity-70">
                    Reference: {payment.payment_reference || "-"}
                  </p>

                  {payment.rejection_reason && (
                    <p className="mt-2 text-[11px] text-red-500">
                      {payment.rejection_reason}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
<div className={card}>
        <h3 className="text-[14px] font-semibold">
          Your membership supports
        </h3>

        <div className="mt-3 space-y-3 text-[13px]">
          {[
            "Platform hosting and running costs",
            "Live tracking and booking services",
            "System maintenance and security",
            "Future improvements and platform growth",
          ].map((item) => (
            <div key={item} className="flex items-center gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#ff6846]/10 font-bold text-[#ff6846]">
                +
              </span>
              {item}
            </div>
          ))}
        </div>


      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[13px] text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {message && (
        <p role="status" className="rounded-xl bg-[#ff6846]/10 p-3 text-[13px] text-[#ff6846] dark:text-[#ff6846]">
          {message}
        </p>
      )}

    </section>
  );
}
