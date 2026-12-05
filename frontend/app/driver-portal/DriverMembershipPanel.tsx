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
  const nextMonth = false;

  
  const [selectedPlan, setSelectedPlan] = useState("standard");

  useEffect(() => {
    setPaymentConfirmed(false);
  }, [selectedPlan]);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);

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


  const card = "rounded-[24px] border border-white/60 bg-[#e9edf4] p-3 shadow-[5px_5px_12px_#c6ccd5,-5px_-5px_12px_#ffffff] dark:bg-[#252830] dark:shadow-[5px_5px_12px_#14161b,-4px_-4px_10px_#30343d]";

  const primary = "w-full rounded-xl bg-gradient-to-r from-[#233653] via-[#747395] to-[#b88089] px-3 py-2.5 text-[13px] font-semibold text-white shadow-md disabled:opacity-40";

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
    const existing = nextMonth
      ? membershipData.next_membership
      : membershipData.current_membership;
    if (existing?.plan_code) {
      setSelectedPlan(existing.plan_code);
    }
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

  const planChanged = !!membership &&
    (membership.plan_code || "standard") !== selectedPlan;

  const selectedFee = Number(
    overview.plans?.find((p: any) =>
      p.plan_code === selectedPlan
    )?.monthly_fee ?? (selectedPlan === "plus" ? 149 : 99)
  );

  const fee = Number(
    !planChanged && membership
      ? membership.outstanding_balance ?? membership.fee_amount
      : selectedFee
  );

  const canUpgrade =
    selectedPlan === "plus" &&
    membership?.plan_code === "standard" &&
    paid &&
    !pending &&
    overview.billing_enabled;

  const upgradeAmount = Math.max(
    selectedFee - Number(membership?.verified_amount ?? 0),
    0
  );

  return (
    <section className="mt-3 space-y-3 text-[#344152] dark:text-[#e8ecf2]">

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

      {!pending && !paid && (
<div className="space-y-3">
        <h3 className="text-[16px] font-semibold">
          Choose your membership
        </h3>
        <p className="text-[12px] opacity-70">
          Choose the plan that suits the way you want to earn.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            {
              id: "standard",
              name: "RouteX",
              price: Number(overview.plans?.find((p: any) => p.plan_code === "standard")?.monthly_fee ?? 99),
              tagline: "Drive. Deliver. Earn.",
              gradient: "linear-gradient(110deg,#233653,#536d89,#747395)",
              benefits: [
                "Immediate ride requests",
                "Scheduled bookings",
                "Passenger fare offers",
                "Package deliveries",
                "Driver earnings dashboard",
                "No commission on rides",
                "Flexible working hours"
              ]
            },
            {
              id: "plus",
              name: "RouteX Plus",
              price: Number(overview.plans?.find((p: any) => p.plan_code === "plus")?.monthly_fee ?? 149),
              tagline: "Build your customer base.",
              gradient: "linear-gradient(110deg,#233653,#747395,#b88089)",
              benefits: [
                "All RouteX benefits",
                "Monthly transport opportunities",
                "Submit your own monthly fares",
                "Build a regular customer base",
                "No additional fee per customer",
                "Recurring income potential",
                "No monthly fare commission",
                "Direct customer contact after activation"
              ]
            }
          ].map(plan => (
            <div
              key={plan.id}
              className={card + " flex flex-col gap-2"}
              
            >
              <div
                className="relative rounded-[18px] px-4 py-3 text-white shadow-[inset_2px_2px_5px_#ffffff18,inset_-2px_-2px_5px_#00000018]"
                style={{background:plan.gradient}}
              >
                <svg className="absolute right-4 top-4 opacity-90" width="26" height="26"
                  viewBox="0 0 24 24" fill="none"
                  stroke={plan.id === "plus" ? "#f8cfaa" : "#ffffff"}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round">
                  {plan.id === "plus" ? (
                    <path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2z"/>
                  ) : (
                    <path d="M5 17H3V11l3-6h12l3 6v6h-2M5 17h14M5 17v2M19 17v2M3 11h18M7 14h2M15 14h2"/>
                  )}
                </svg>

                <h3 className="pr-9 text-[17px] font-semibold">
                  {plan.name}
                </h3>

                <p className="mt-1 text-[11px] opacity-80">
                  {plan.tagline}
                </p>

                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-[26px] font-semibold">
                    R{plan.price}
                  </span>
                  <span className="text-[11px] opacity-80">
                    / month
                  </span>
                </div>
              </div>

              <div className="flex-1 space-y-1.5 px-1 py-1">
                {plan.benefits.map((benefit, index) => (
                  <div key={benefit}
                    className="flex items-center gap-2 text-[12px] leading-snug">
                    <span
    className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] shadow-[2px_2px_5px_#c6ccd5,-2px_-2px_5px_#ffffff] dark:shadow-none"
    style={{
      background: [
        "linear-gradient(145deg,#f0f2ff,#d8dfff)",
        "linear-gradient(145deg,#fff4e9,#f7dfc7)",
        "linear-gradient(145deg,#e6f7ef,#cde9dd)",
        "linear-gradient(145deg,#f6edff,#e5d8f3)"
      ][index % 4],
      color: ["#5965c4","#dc793b","#278e70","#9560bb"][index % 4]
    }}
  >
  <svg width="15" height="15"
                      viewBox="0 0 24 24"
                      fill="none" stroke="currentColor"
                      strokeWidth="1.8"
                      className="shrink-0">
                      <circle cx="12" cy="12" r="9"/>
                      <path d="m8 12 3 3 5-6"/>
                    </svg></span>
                    <span>{benefit}</span>
                  </div>
                ))}

                {plan.id === "standard" && (
                  <div className="border-t border-slate-400/20 pt-2 text-[11px] opacity-60">
                    Monthly transport access not included
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelectedPlan(plan.id);
                  setError("");
                  setMessage("");
                }}
                className="w-full rounded-xl px-3 py-2.5 text-[12px] font-semibold text-white"
                style={{
                  background:plan.gradient,
                  boxShadow:"3px 3px 7px #b9c2d080"
                }}
              >
                {selectedPlan === plan.id
                  ? "Selected"
                  : plan.id === "plus" &&
                    membership?.plan_code === "standard" &&
                    paid
                    ? "Upgrade to Plus"
                    : "Choose " + plan.name}
              </button>
            </div>
          ))}
        </div>

        {selectedPlan === "plus" && (
          <div className={card}>
            <h3 className="text-[14px] font-semibold text-[#82668f]">
              RouteX Plus
            </h3>
            <p className="mt-2 text-[12px] leading-relaxed">
              Browse monthly transport opportunities and submit offers.
              Membership activation is required to unlock confirmed
              customer contact details.
            </p>
            <p className="mt-2 text-[12px] font-medium">
              Payment verification is required before customer contact is unlocked.
            </p>
          </div>
        )}
      </div>
)}

      {(!pending || !agreement?.accepted) && (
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
)}

      <div className={card}>
        <h3 className="text-[14px] font-semibold">
          Membership payment
        </h3>

        {canUpgrade ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl bg-[#82668f]/10 p-4">
              <h4 className="text-[14px] font-semibold text-[#82668f]">
                Upgrade to RouteX Plus
              </h4>
              <div className="mt-3 flex justify-between text-[12px]">
                <span>RouteX Plus membership</span>
                <strong>R{selectedFee.toFixed(2)}</strong>
              </div>
              <div className="mt-3 flex justify-between text-[12px]">
                <span>Membership already paid</span>
                <strong className="text-[#278e70]">
                  -R{Number(membership.verified_amount).toFixed(2)}
                </strong>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-slate-400/20 pt-3">
                <span className="text-[12px]">Upgrade amount</span>
                <strong className="text-[23px] text-[#82668f]">
                  R{upgradeAmount.toFixed(2)}
                </strong>
              </div>
              <p className="mt-3 text-[11px] opacity-70">
                Your existing RouteX benefits remain active.
                Plus benefits unlock after payment verification.
              </p>
            </div>
            <button
              className="w-full rounded-xl bg-[#65557f] px-4 py-3 text-[13px] font-semibold text-white disabled:opacity-40"
              disabled={busy}
              onClick={() => void action(async () => {
                await api("/driver/membership/upgrade", {
                  billing_month: selectedMonth
                });
                setMessage("Upgrade requested. Please pay the outstanding balance.");
              })}
            >
              Upgrade for R{upgradeAmount.toFixed(2)}
            </button>
          </div>
        ) : planChanged && (paid || pending) ? (
          <p className="mt-3 text-[12px]">
            {pending
              ? "Please wait for your existing payment to be verified."
              : "Paid membership changes are not available yet."}
          </p>
        ) : paid ? (
          <div className="mt-3 overflow-hidden rounded-2xl bg-gradient-to-br from-[#f7f8fc] via-[#e9edf5] to-[#dce3ef]"
    style={{boxShadow:"5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"}}>

    <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#233653] via-[#747395] to-[#b88089] p-4 text-white">
      <div>
        <h4 className="text-[15px] font-semibold">
          {membership?.plan_code === "plus" ? "RouteX Plus" : "RouteX Membership"}
        </h4>
        <p className="mt-1 text-[12px] opacity-80">Membership active</p>
      </div>
      <span className="rounded-full bg-white/20 px-3 py-1.5 text-[11px] font-semibold">
        Active
      </span>
    </div>

    <div className="space-y-4 p-4 text-[#344152]">

      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#d7eee4] text-[#278e70] shadow-md">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9"/>
            <path d="m8 12 3 3 5-6"/>
          </svg>
        </span>
        <div>
          <p className="text-[13px] font-semibold text-[#278e70]">Payment verified</p>
          <p className="text-[11px] opacity-70">Your membership is active.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 text-[12px]">
        <div>
          <p className="opacity-70">Amount paid</p>
          <p className="mt-1 font-semibold">R{Number(membership?.verified_amount ?? 0).toFixed(2)}</p>
        </div>
        <div>
          <p className="opacity-70">Valid until</p>
          <p className="mt-1 font-semibold">{formatDate(membership?.end_date)}</p>
        </div>
        <div>
          <p className="opacity-70">Outstanding balance</p>
          <p className="mt-1 font-semibold text-[#278e70]">R0.00</p>
        </div>
        <div>
          <p className="opacity-70">Payment reference</p>
          <p className="mt-1 break-all font-semibold">{membership?.invoice_reference}</p>
        </div>
      </div>

      {membership?.plan_code === "standard" && overview.billing_enabled && (
        <div className="border-t border-[#c6ccd5]/60 pt-4">
          <button
            type="button"
            className={primary}
            onClick={() => setSelectedPlan("plus")}
          >
            Upgrade to RouteX Plus
          </button>
          <p className="mt-2 text-center text-[11px] opacity-70">
            Unlock monthly transport opportunities for R50 more.
          </p>
        </div>
      )}
    </div>
  </div>
        ) : pending ? (
  <div className="mt-2 overflow-hidden rounded-2xl bg-gradient-to-br from-[#f7f8fc] via-[#e9edf5] to-[#dce3ef]"
    style={{
      boxShadow:"5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"
    }}>

    <div style={{
      background:"linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)",
      color:"#ffffff",
      padding:"14px 16px"
    }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-medium">
          {membership.plan_code === "plus" ? "RouteX Plus" : "RouteX"} membership
        </span>

        <span className="rounded-full bg-white/20 px-3 py-1 text-[10px]">
          Awaiting verification
        </span>
      </div>
    </div>

    <div className="space-y-3 p-4 text-[#233653]">

      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
          style={{
            background:"linear-gradient(145deg,#fff1e7,#f8d9c4)",
            color:"#dc793b",
            boxShadow:"4px 4px 9px #b9c2d080,-4px -4px 9px #ffffff90"
          }}>
          <svg width="22" height="22" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round">
            <circle cx="12" cy="12" r="9"/>
            <path d="M12 7v5l3 2"/>
          </svg>
        </div>

        <div>
          <p className="text-[13px] font-semibold">
            Payment confirmation received
          </p>
          <p className="mt-1 text-[11px]">
            Your payment is awaiting bank verification.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-[#c5cddd] pt-3">
        <div>
          <p className="text-[11px] font-semibold">
            Amount awaiting verification
          </p>
          <p className="mt-1 text-[14px] font-medium text-[#dc793b]">
            R{Number(membership.outstanding_balance ?? membership.fee_amount).toFixed(2)}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-semibold">
            Payment reference
          </p>
          <p className="mt-1 break-all text-[12px]">
            {membership.invoice_reference}
          </p>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-xl bg-[#d8ebe3] p-3 text-[#28694f]">
        <svg className="shrink-0" width="18" height="18"
          viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.7">
          <circle cx="12" cy="12" r="9"/>
          <path d="m8 12 3 3 5-6"/>
        </svg>

        <p className="text-[11px] leading-relaxed">
          No further action is required at this stage.
          Your membership will activate once RouteX verifies
          the payment received.
        </p>
      </div>

    </div>
  </div>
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
        ) : (!membership || planChanged) ? (
          <button
            className={primary + " mt-4"}
            disabled={busy}
            onClick={() => void action(async () => {
              await api("/driver/membership/request", {
                billing_month: selectedMonth,
                plan_code: selectedPlan,
              });
            })}
          >
            {planChanged ? "Change to " : "Request "}{selectedPlan === "plus" ? "RouteX Plus" : "RouteX"}
          </button>
        ) : (
          
<div className="mt-2 overflow-hidden rounded-2xl bg-gradient-to-br from-[#f7f8fc] via-[#e9edf5] to-[#dce3ef]"
  style={{
    boxShadow:"5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"
  }}>

  <div style={{
    background:"linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)",
    color:"#ffffff",
    padding:"14px 16px"
  }}>
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-medium" style={{color:"#c5dce8"}}>
        Membership details
      </span>
      <span className="rounded-full px-3 py-1 text-[10px]"
        style={{background:"rgba(35,54,83,0.35)",color:"#ffffff"}}>
        Awaiting payment
      </span>
    </div>

    <div className="mt-3 flex items-center gap-4">
      <div className="flex-1">
        <div className="text-[10px]" style={{color:"#c5dce8"}}>
          Selected membership
        </div>
        <div className="mt-1 text-[14px] font-medium">
          {membership.plan_code === "plus" ? "RouteX Plus" : "RouteX"}
        </div>
      </div>
      <div className="flex-1 text-right">
        <div className="text-[10px]" style={{color:"#c5dce8"}}>
          Amount payable
        </div>
        <div className="mt-1 text-[14px] font-medium">
          R{fee.toFixed(2)}
        </div>
      </div>
    </div>
  </div>

  <div className="p-4 text-[#233653]">
    {overview.bank_details ? (
      <>
        <div className="mb-4 flex items-center gap-3 rounded-2xl p-3"
          style={{
            background:"linear-gradient(135deg,#e5eaf3,#f4f5f9)",
            boxShadow:"4px 4px 9px #cbd0d8,-4px -4px 9px #ffffff"
          }}>

          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
            style={{
              background:"linear-gradient(145deg,#eafaf2,#cce8dc)",
              color:"#278e70"
            }}>
            <svg width="24" height="24" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.6"
              strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-6 9 6H3zM5 11v7m5-7v7m4-7v7m5-7v7M3 21h18"/>
            </svg>
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium text-[#53658e]">
              BUSINESS BANK ACCOUNT
            </p>
            <p className="mt-1 text-[14px] font-semibold">
              {overview.bank_details.bank_name}
            </p>
            <p className="mt-1 text-[11px] text-[#344360]">
              {overview.bank_details.account_holder}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          {[
            {
              label:"Account number",
              value:overview.bank_details.account_number,
              background:"linear-gradient(145deg,#f0f2ff,#d8dfff)",
              color:"#5965c4",
              path:"M3 5h18v14H3zM3 10h18M7 15h4",
              copy:true
            },
            {
              label:"Account type",
              value:overview.bank_details.account_type,
              background:"linear-gradient(145deg,#fff1e7,#f8d9c4)",
              color:"#dc793b",
              path:"M4 5h16v14H4zM4 9h16M8 15h8",
              copy:false
            },
            {
              label:"Branch code",
              value:overview.bank_details.branch_code,
              background:"linear-gradient(145deg,#eafaf2,#cce8dc)",
              color:"#278e70",
              path:"M3 9l9-6 9 6H3zM6 11v7m6-7v7m6-7v7M3 21h18",
              copy:false
            },
            {
              label:"Payment reference",
              value:membership.invoice_reference,
              background:"linear-gradient(145deg,#f7efff,#e5d4f3)",
              color:"#9560bb",
              path:"M10 3L6 21M18 3l-4 18M4 9h17M3 15h17",
              copy:true
            }
          ].map(item => (
            <div key={item.label} className="flex min-w-0 items-start gap-2">

              <div className="shrink-0 rounded-full"
                style={{
                  width:34,height:34,
                  background:item.background,
                  color:item.color,
                  boxShadow:"4px 4px 9px #b9c2d080,-4px -4px 9px #ffffff90",
                  display:"grid",placeItems:"center"
                }}>
                <svg width="18" height="18" viewBox="0 0 24 24"
                  fill="none" stroke="currentColor" strokeWidth="1.6"
                  strokeLinecap="round" strokeLinejoin="round">
                  <path d={item.path}/>
                </svg>
              </div>

              <div className="min-w-0">
                <div className="text-[11px] font-bold">
                  {item.label}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="break-all text-[12px] font-medium">
                    {item.value}
                  </span>
                  {item.copy && (
                    <button type="button"
                      aria-label={"Copy " + item.label}
                      title={"Copy " + item.label}
                      className="rounded-md p-1 text-[#53658e]"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(String(item.value));
                          setMessage(item.label + " copied.");
                        } catch {
                          setError("Unable to copy. Please copy manually.");
                        }
                      }}>
                      <svg width="15" height="15" viewBox="0 0 24 24"
                        fill="none" stroke="currentColor" strokeWidth="1.7">
                        <rect x="8" y="8" width="12" height="12" rx="2"/>
                        <path d="M16 8V4H4v12h4"/>
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-start gap-2 border-t border-[#c5cddd] pt-3">
          <svg className="shrink-0" width="18" height="18"
            viewBox="0 0 24 24" fill="none"
            stroke="#278e70" strokeWidth="1.7">
            <path d="M12 3l8 4v5c0 5-8 9-8 9s-8-4-8-9V7l8-4zM8 12l3 3 5-6"/>
          </svg>
          <p className="text-[11px] leading-snug">
            Pay the exact amount using your unique reference.
            Membership activates after bank verification.
          </p>
        </div>
      </>
    ) : (
      <p className="text-[12px] font-medium text-red-600">
        Banking details are unavailable. Please do not make a payment.
      </p>
    )}

    <label className="mt-4 flex cursor-pointer items-start gap-2">
      <input
        type="checkbox"
        checked={paymentConfirmed}
        onChange={(e) => setPaymentConfirmed(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[#278e70]"
      />
      <span className="text-[12px] font-medium">
        I have paid the full amount using my unique payment reference.
      </span>
    </label>

    <button
      type="button"
      className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-3 py-3 text-[12px] font-medium transition-all active:scale-[0.98] disabled:opacity-50"
      style={{
        background:"linear-gradient(145deg,#e7f7ed,#c9e7d6)",
        color:"#16834b",
        boxShadow:"4px 4px 9px #b9c2d080,-4px -4px 9px #ffffff90"
      }}
      disabled={busy || !paymentConfirmed || !overview.bank_details}
      onClick={() => void action(async () => {
        await api("/driver/membership/payment", {
          membership_id:membership.membership_id,
          amount:fee,
          payment_reference:membership.invoice_reference
        });
        setPaymentConfirmed(false);
        setMessage("Payment submitted for verification.");
      })}
    >
      <svg width="19" height="19" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.7"
        strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9"/>
        <path d="m8 12 3 3 5-6"/>
      </svg>
      I have made my payment
    </button>
  </div>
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
          <span className="text-[12px] font-semibold text-[#5965c4]">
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
    className="overflow-hidden rounded-2xl bg-gradient-to-br from-[#f7f8fc] via-[#e9edf5] to-[#dce3ef]"
    style={{
      boxShadow:"5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"
    }}
  >
    <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#233653] via-[#747395] to-[#b88089] px-4 py-3 text-white">
      <strong className="text-[13px]">
        {formatMonth(payment.billing_month)}
      </strong>
      <strong className="text-[14px]">
        R{Number(payment.amount).toFixed(2)}
      </strong>
    </div>

    <div className="space-y-4 p-4 text-[#344152]">

      <div className="flex items-center gap-3">
        <span className={
          "grid h-9 w-9 shrink-0 place-items-center rounded-xl shadow-md " +
          (payment.status === "verified"
            ? "bg-[#d7eee4] text-[#278e70]"
            : payment.status === "rejected"
              ? "bg-[#f4dada] text-[#c94c4c]"
              : "bg-[#f8e5d3] text-[#dc793b]")
        }>
          <svg width="20" height="20" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9"/>
            {payment.status === "verified" ? (
              <path d="m8 12 3 3 5-6"/>
            ) : payment.status === "rejected" ? (
              <path d="m9 9 6 6m0-6-6 6"/>
            ) : (
              <path d="M12 7v5l3 2"/>
            )}
          </svg>
        </span>

        <div>
          <p className={
            "text-[13px] font-semibold " +
            (payment.status === "verified"
              ? "text-[#278e70]"
              : payment.status === "rejected"
                ? "text-[#c94c4c]"
                : "text-[#dc793b]")
          }>
            {payment.status === "verified"
              ? "Payment verified"
              : payment.status === "rejected"
                ? "Payment rejected"
                : "Awaiting verification"}
          </p>
          <p className="text-[11px] opacity-70">
            Membership payment
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">

        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#dce3f7] text-[#5965c4] shadow-md">
            <svg width="18" height="18" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.8">
              <rect x="3" y="5" width="18" height="16" rx="3"/>
              <path d="M7 3v4m10-4v4M3 10h18"/>
            </svg>
          </span>
          <div>
            <p className="text-[11px] opacity-70">Submitted on</p>
            <p className="text-[12px] font-semibold">
              {formatDate(payment.submitted_at)}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#e5d8f3] text-[#9560bb] shadow-md">
            <svg width="18" height="18" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M10 3 6 21M18 3l-4 18M4 9h17M3 15h17"/>
            </svg>
          </span>
          <div className="min-w-0">
            <p className="text-[11px] opacity-70">Reference</p>
            <p className="break-all text-[12px] font-semibold">
              {payment.payment_reference || "-"}
            </p>
          </div>
        </div>

      </div>

      {payment.rejection_reason && (
        <div className="rounded-xl bg-red-500/10 p-3 text-[12px] text-[#c94c4c]">
          <p className="font-semibold">Rejection reason</p>
          <p className="mt-1">{payment.rejection_reason}</p>
        </div>
      )}

    </div>
  </div>
))
            )}
          </div>
        )}
      </div>
<div className={card} hidden={pending || paid}>
        <h3 className="text-[14px] font-semibold">
          Your membership supports
        </h3>

        <div className="mt-2 grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-2">
          {[
            "Platform hosting and running costs",
            "Live tracking and booking services",
            "System maintenance and security",
            "Future improvements and platform growth",
          ].map((item) => (
            <div key={item} className="flex items-center gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-[#e5d8f3] font-bold text-[#9560bb] shadow-[2px_2px_5px_#c6ccd5,-2px_-2px_5px_#ffffff] dark:shadow-none">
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
