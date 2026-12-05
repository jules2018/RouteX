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
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const card = "dma-card";

  const input = "dma-input";

  const button = "dma-btn green";

  const secondary = "dma-btn";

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
    setNotes("");
    setConfirmed(false);
    setError("");
    setMessage("");
  }

  async function processPayment() {
    if (!selected?.payment_id || busy || !adminKey) return;

    if (mode === "verify") {
      if (!confirmed) return;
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
              ? { confirmed: true }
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

  const revenue = monthlyRows.reduce(
    (sum, r) => sum + Number(r.verified_amount || 0), 0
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
        r.membership_status !== "Not renewed" &&
        r.membership_status !== "Expired");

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
    <section className="dma"><style>{MEMBERSHIP_STYLE}</style>

      
      <header className="dma-request-header dma-dashboard-header">
        <div className="dma-heading">
          <div>
            <small>ROUTEX MOBILITY / ADMIN</small>
            <h2>Driver Memberships</h2>
            <p>Manage membership payments and verification.</p>
          </div>
          <button className="dma-refresh"
            disabled={loading || busy}
            onClick={() => void load()}>
            Refresh
          </button>
        </div>
      </header>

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

      
      <div className="dma-metrics">
        {[
          {label:"Verified revenue",value:money(revenue),tone:"green",icon:"M3 6h18v12H3z M7 12h.01 M17 12h.01 M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6"},
          {label:"Paid memberships",value:paid.length,tone:"blue",icon:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M7 12l3 3 7-7"},
          {label:"Awaiting verification",value:pending.length,tone:"orange",icon:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 2"},
          {label:"Membership requests",value:monthlyRows.length,tone:"purple",icon:"M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5"}
        ].map(metric => (
          <div className="dma-card dma-summary" key={metric.label}>
            <MembershipIcon tone={metric.tone} icon={metric.icon}/>
            <div>
              <small>{metric.label}</small>
              <strong>{loading || error ? "-" : metric.value}</strong>
            </div>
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
        
        <div className="dma-list">
          {visible.map(item => (
            <article className="dma-card dma-request-card"
              key={item.membership_id}>

              <div className="dma-request-header">
                <div className="dma-heading">
                  <strong>{item.driver_name}</strong>
                  <span className="dma-status">
                    {item.membership_status}
                  </span>
                </div>

                <div className="dma-plan-heading">
                  <div>
                    <small>Membership plan</small>
                    <b>{item.plan_code === "plus" ? "RouteX Plus" : "RouteX"}</b>
                  </div>
                  <div>
                    <small>Membership month</small>
                    <b>{monthLabel(item.billing_month)}</b>
                  </div>
                </div>
              </div>

              <div className="dma-request-body">
                <div className="dma-request-details">
                  {[
                    {label:"Membership fee",value:money(item.fee_amount),tone:"blue",icon:"M3 6h18v12H3z M7 12h10"},
                    {label:"Verified payments",value:money(item.verified_amount),tone:"green",icon:"M4 12l5 5L20 6"},
                    {label:"Outstanding balance",value:money(item.outstanding_balance),tone:"orange",icon:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 7v5 M12 16h.01"},
                    {label:item.payment_status === "pending" ? "Awaiting verification" : "Latest payment",value:money(item.submitted_amount),tone:"purple",icon:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 2"}
                  ].map(detail => (
                    <div className="dma-request-detail" key={detail.label}>
                      <MembershipIcon tone={detail.tone} icon={detail.icon}/>
                      <div>
                        <strong>{detail.label}</strong>
                        <small>{detail.value}</small>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="dma-reference">
                  <MembershipIcon tone="purple"
                    icon="M9 3L5 21 M19 3l-4 18 M4 9h17 M2 15h17"/>
                  <div>
                    <strong>Membership reference</strong>
                    <small>{item.invoice_reference || "-"}</small>
                    {item.payment_reference &&
                     item.payment_reference !== item.invoice_reference && (
                      <small>EFT: {item.payment_reference}</small>
                    )}
                  </div>
                </div>

                {item.rejection_reason && (
                  <p className="dma-error">
                    Rejection reason: {item.rejection_reason}
                  </p>
                )}

                {item.payment_status === "pending" && (
                  <div className="dma-actions">
                    <button className="dma-btn dma-verify"
                      disabled={busy}
                      onClick={() => openPayment(item,"verify")}>
                      Verify payment
                    </button>
                    <button className="dma-btn dma-reject"
                      disabled={busy}
                      onClick={() => openPayment(item,"reject")}>
                      Reject
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
          <div className={`${card} dma-modal max-h-[90vh] w-full max-w-lg overflow-y-auto space-y-4`}>

            <h3 className="text-lg font-semibold">
              {mode === "verify" ? "Verify bank payment" : "Reject payment"}
            </h3>

            <p className="text-[13px]">
              {selected.driver_name} - {selected.plan_code === "plus" ? "RouteX Plus" : "RouteX"}
            </p>
            <p className="text-[13px] font-semibold text-[#008c88]">
              Expected bank payment: {money(selected.submitted_amount)}
            </p>

            {mode === "verify" && (
              <>
                

                

                

                <label className="flex items-start gap-2 text-[12px]">
                  <input
                    type="checkbox"
                    className="mt-1 accent-[#008c88]"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  I confirm that the full expected amount has been received in the RouteX business bank account, with the correct payment reference, and has not already been allocated.
                </label>
              </>
            )}

            {mode === "reject" && (
<label className="block text-[12px]">
              Rejection reason
              <textarea
                className={`${input} mt-1`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
              />
            </label>
)}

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
                    ? !confirmed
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


function MembershipIcon({tone,icon}:{
  tone:string;
  icon:string;
}) {
  return (
    <span className={"dma-raised-icon dma-tone-"+tone}>
      <svg width="18" height="18" viewBox="0 0 24 24"
        fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round"
        strokeLinejoin="round">
        <path d={icon}/>
      </svg>
    </span>
  );
}

const MEMBERSHIP_STYLE = `

.dma{
  --surface:#e9edf2;
  --ink:#283b50;
  --muted:#5c6b7c;
  --raised:6px 6px 13px #c3cad4,-6px -6px 13px #fff;
  --inset:inset 4px 4px 9px #c8cfd9,inset -4px -4px 9px #fff;
  color:var(--ink);
  background:var(--surface);
  border-radius:24px;
  padding:20px;
  margin-bottom:25px;
  font-size:13px;
}
.dark .dma{
  --surface:#252830;
  --ink:#e8edf5;
  --muted:#b1bdcc;
  --raised:6px 6px 13px #191b21,-5px -5px 12px #343842;
  --inset:inset 4px 4px 9px #191b21,inset -4px -4px 9px #343842;
}
.dma *{box-sizing:border-box;overflow-wrap:anywhere}
.dma h2{font-size:23px;font-weight:700;margin:8px 0}
.dma h3{font-size:15px;font-weight:650;margin:8px 0}
.dma p{margin:8px 0}
.dma small,.dma-small{font-size:11px;color:var(--muted)}
.dma-hero{
  padding:23px;
  border-radius:22px;
  background:linear-gradient(125deg,#263d54,#465a70,#936b65);
  color:white;
  box-shadow:var(--raised);
}
.dma-hero small{color:#ffb58c;letter-spacing:2px}
.dma-hero p{color:#e1e6ee}
.dma-refresh{
  background:#ffffff20;
  border:1px solid #ffffff40;
  border-radius:10px;
  padding:8px 14px;
  margin-top:10px;
  color:white;
}
.dma-metrics{
  display:grid;
  grid-template-columns:repeat(4,minmax(0,1fr));
  gap:15px;
  margin:20px 0;
}
.dma-card{
  padding:18px;
  border-radius:19px;
  background:var(--surface);
  box-shadow:var(--raised);
}
.dma-metric strong{
  display:block;
  font-size:28px;
  font-weight:650;
  color:#ed8153;
}
.dma-metric small{display:block}
.dma-tabs{
  display:flex;
  flex-wrap:wrap;
  gap:8px;
  padding:8px;
  border-radius:15px;
  box-shadow:var(--inset);
  margin:20px 0;
}
.dma-tabs button{
  flex:1;
  min-width:100px;
  border:0;
  padding:11px;
  border-radius:11px;
  font-size:12px;
  color:var(--ink);
}
.dma-tabs button.active{
  background:linear-gradient(130deg,#3c526d,#24354b);
  color:white;
  box-shadow:3px 4px 8px #18283b40;
}
.dma-list{
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:18px;
}
.dma-heading{
  display:flex;
  justify-content:space-between;
  align-items:center;
  flex-wrap:wrap;
  gap:10px;
}
.dma-heading strong{text-transform:capitalize}
.dma-status{
  padding:5px 10px;
  border-radius:20px;
  font-size:11px;
  background:#6589a51a;
  text-transform:capitalize;
}
.dma-journey{
  border-left:3px solid #ef8153;
  padding-left:13px;
  margin:16px 0;
}
.dma-journey small,.dma-journey b{display:block}
.dma-journey b{margin-bottom:8px}
.dma-inset{
  padding:14px;
  border-radius:15px;
  background:var(--surface);
  box-shadow:var(--inset);
  margin:12px 0;
}
.dma-times{
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:12px;
  margin:12px 0;
}
.dma-times small,.dma-times b{display:block}
.dma-times b{font-size:20px;font-weight:650}
.dma-days{display:flex;flex-wrap:wrap;gap:5px}
.dma-day{
  padding:6px 8px;
  border-radius:8px;
  font-size:10px;
  color:var(--muted);
  box-shadow:var(--inset);
}
.dma-day.active{
  background:linear-gradient(135deg,#405a75,#263d54);
  color:white;
  box-shadow:2px 3px 5px #18283b30;
}
.dma-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:15px}
.dma-btn{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  border:0;
  border-radius:12px;
  padding:11px 14px;
  font-size:12px;
  font-weight:650;
  background:var(--surface);
  color:var(--ink);
  box-shadow:var(--raised);
  text-decoration:none;
  cursor:pointer;
}
.dma-btn.primary{
  background:linear-gradient(135deg,#ff9862,#ed693a);
  color:white;
  box-shadow:3px 4px 9px #d76c4340;
}
.dma-btn.green{
  background:linear-gradient(135deg,#438d79,#28705f);
  color:white;
  box-shadow:3px 4px 9px #28705f30;
}
.dma button:disabled{opacity:.45;cursor:not-allowed}
.dma-form{margin-top:15px}
.dma-form label{display:block;margin:10px 0 6px;font-size:12px}
.dma-form input:not([type=checkbox]){
  display:block;
  width:100%;
  padding:12px;
  border:0;
  border-radius:11px;
  background:var(--surface);
  color:var(--ink);
  box-shadow:var(--inset);
}
.dma-form .dma-check{
  display:flex;
  gap:10px;
  align-items:flex-start;
  margin:14px 0;
}
.dma-check input{
  accent-color:#ed8153;
  width:17px;
  height:17px;
  flex-shrink:0;
}
.dma-driver-toolbar{
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:15px;
  margin-bottom:22px;
}
.dma-form select,.dma-form textarea{
  display:block;
  width:100%;
  padding:12px;
  border:0;
  border-radius:12px;
  background:var(--surface);
  color:var(--ink);
  box-shadow:var(--inset);
  font:inherit;
}
.dma-progress{
  height:9px;
  border-radius:20px;
  box-shadow:var(--inset);
  overflow:hidden;
  margin:10px 0;
}
.dma-progress>div{
  height:100%;
  border-radius:20px;
  background:linear-gradient(90deg,#438d79,#68b7a0);
  transition:width .25s ease;
}
.dma-eligible{
  color:#26866b;
  background:#438d7920;
}
.dma-awaiting{
  color:#b47b36;
  background:#edb36620;
}
.dark .dma-eligible{color:#8edbc4}
.dark .dma-awaiting{color:#f5c28b}
@media(max-width:600px){
  .dma-driver-toolbar{grid-template-columns:1fr}
}
.dma-price{font-size:19px;color:#e88051;font-weight:650}
.dma-error,.dma-success{
  border-radius:12px;
  padding:13px;
  margin:12px 0;
}
.dma-error{background:#fce2df;color:#9a342a}
.dma-success{background:#dcefe5;color:#25634a}
.dma button:focus-visible,.dma input:focus-visible,.dma a:focus-visible{
  outline:2px solid #ed8153;
  outline-offset:3px;
}
@media(max-width:900px){
  .dma-list{grid-template-columns:1fr}
  .dma-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:480px){
  .dma{padding:12px}
  .dma-card{padding:14px}
  .dma-hero{padding:17px}
  .dma h2{font-size:19px}
  .dma-times b{font-size:17px}
}

/* Compact neomorphic transport cards */

.dma .dma-list{
  align-items:start;
  gap:16px;
}

.dma .dma-list > .dma-card{
  align-self:start;
  height:auto;
  min-height:0;
  padding:15px;
  border-radius:22px;
  background:var(--surface);
  box-shadow:var(--raised);
}

.dma .dma-heading{
  gap:8px;
  margin-bottom:10px;
}

.dma .dma-heading h3{
  font-size:13px;
  font-weight:600;
  margin:0;
}

.dma .dma-schedules{
  display:grid;
  gap:10px;
  margin:12px 0;
}

.dma .dma-schedules .dma-inset{
  padding:11px 13px;
  border-radius:14px;
  box-shadow:var(--inset);
}

.dma .dma-schedules strong{
  font-size:12px;
  font-weight:600;
}

.dma .dma-times{
  margin:8px 0;
  gap:10px;
}

.dma .dma-times b{
  font-size:15px;
  font-weight:550;
}

.dma .dma-times small{
  font-size:10px;
}

.dma .dma-days{
  gap:5px;
  margin-top:8px;
}

.dma .dma-day{
  min-width:29px;
  padding:6px;
  border-radius:9px;
  font-size:10px;
}

.dma .dma-actions{
  gap:9px;
  margin-top:12px;
}

.dma .dma-btn{
  font-size:11px;
  padding:10px 13px;
  border-radius:12px;
}

.dma .dma-small{
  font-size:11px;
  line-height:1.5;
}


/* Passenger-style neomorphic admin requests */

.dma .dma-list > .dma-request-card{
  padding:0;
  overflow:hidden;
  border-radius:22px;
  background:linear-gradient(145deg,#f0f3f9,#e2e7f0);
  box-shadow:9px 9px 20px #bac3d080,
             -9px -9px 20px #ffffffa0;
  border:1px solid #ffffff70;
}

.dma-request-header{
  padding:15px 17px;
  color:white;
  background:linear-gradient(125deg,
    #233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%);
}

.dma-request-header .dma-heading{
  margin-bottom:16px;
}

.dma-request-header .dma-heading strong{
  font-size:12px;
  font-weight:550;
  text-transform:capitalize;
  color:#f0f3fa;
}

.dma-request-header .dma-status{
  background:#ffffff20;
  color:#fff0e5;
  font-size:10px;
  padding:5px 10px;
  border-radius:20px;
  text-transform:capitalize;
}

.dma-route-horizontal{
  display:grid;
  grid-template-columns:minmax(0,1fr) 23px minmax(0,1fr);
  align-items:center;
  gap:12px;
}

.dma-route-horizontal small{
  display:block;
  color:#d5deed;
  font-size:10px;
  margin-bottom:5px;
}

.dma-route-horizontal b{
  display:block;
  font-size:14px;
  font-weight:550;
  color:white;
  overflow-wrap:anywhere;
}

.dma-request-body{
  padding:15px;
  color:#26364b;
}

.dma-request-details{
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:16px 12px;
  margin-bottom:15px;
}

.dma-request-detail{
  display:flex;
  align-items:center;
  gap:10px;
  min-width:0;
}

.dma-raised-icon{
  width:34px;
  height:34px;
  flex-shrink:0;
  display:grid;
  place-items:center;
  border-radius:50%;
  color:#368c91;
  background:linear-gradient(145deg,#ffffff,#dce1ef);
  box-shadow:4px 4px 9px #b9c2d080,
             -4px -4px 9px #ffffff90;
}

.dma-request-detail strong{
  display:block;
  font-size:11px;
  font-weight:650;
}

.dma-request-detail small{
  display:block;
  font-size:11px;
  color:#526075;
  margin-top:4px;
  line-height:1.5;
}

.dma-schedule-toggle{
  border-radius:12px;
  padding:10px 12px;
  background:#e7ebf3;
  box-shadow:inset 3px 3px 7px #c3cad580,
             inset -3px -3px 7px #ffffff90;
}

.dma-schedule-toggle summary{
  cursor:pointer;
  font-size:11px;
  font-weight:550;
  color:#52658e;
}

.dma-request-card .dma-btn{
  background:linear-gradient(145deg,#f6f8fc,#dce2ed);
  color:#344766;
  box-shadow:4px 4px 9px #bac3d080,
             -4px -4px 9px #ffffff90;
}

.dma-request-card .dma-btn.primary{
  background:linear-gradient(115deg,#344766,#7769a5);
  color:white;
}

.dma-request-card .dma-btn:disabled{
  opacity:.5;
}

@media(max-width:420px){
  .dma-request-body{padding:12px}
  .dma-request-details{gap:12px 8px}
  .dma-request-detail{gap:7px}
  .dma-raised-icon{width:30px;height:30px}
}



.dma{
  padding:16px;
  display:flex;
  flex-direction:column;
  gap:14px;
  background:#e9edf2;
}

.dma .dma-dashboard-header{
  border-radius:19px;
  box-shadow:var(--raised);
  padding:16px 18px;
}

.dma-dashboard-header small{
  color:#d9e2f0;
  font-size:10px;
  letter-spacing:1px;
}

.dma-dashboard-header h2{
  font-size:18px;
  margin:5px 0;
}

.dma-dashboard-header p{
  font-size:12px;
  margin:0;
  color:#edf0f6;
}

.dma .dma-metrics{
  margin:0;
  gap:12px;
}

.dma .dma-summary{
  display:flex;
  align-items:center;
  gap:11px;
  padding:13px;
}

.dma-summary small{
  display:block;
  font-size:11px;
}

.dma-summary strong{
  display:block;
  font-size:17px;
  font-weight:650;
  margin-top:3px;
}

.dma-input{
  width:100%;
  padding:11px 13px;
  border:0;
  border-radius:12px;
  background:var(--surface);
  color:var(--ink);
  box-shadow:var(--raised);
  font-size:12px;
  outline:none;
}

.dma-input:focus-visible{
  outline:2px solid #747395;
}

.dma-plan-heading{
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:12px;
}

.dma-plan-heading small{
  display:block;
  color:#dce4f0;
  font-size:10px;
}

.dma-plan-heading b{
  display:block;
  color:white;
  font-size:14px;
  margin-top:5px;
  font-weight:550;
}

.dma-plan-heading > div:last-child{
  text-align:right;
}

.dma .dma-request-details{
  gap:16px 10px;
}

.dma .dma-request-detail small{
  font-size:13px;
  color:#344152;
}

.dma-tone-blue{
  background:linear-gradient(145deg,#f0f1ff,#d9dff6);
  color:#5965c4;
}

.dma-tone-green{
  background:linear-gradient(145deg,#e9faf2,#cce8da);
  color:#278e70;
}

.dma-tone-orange{
  background:linear-gradient(145deg,#fff4e8,#f5dcc8);
  color:#dc793b;
}

.dma-tone-purple{
  background:linear-gradient(145deg,#f8efff,#e7d9f2);
  color:#9560bb;
}

.dma-reference{
  display:flex;
  align-items:center;
  gap:10px;
  padding:12px 0;
  border-top:1px solid #c9d0dc;
}

.dma-reference strong,
.dma-reference small{
  display:block;
}

.dma-reference strong{
  font-size:11px;
}

.dma-reference small{
  font-size:12px;
  margin-top:4px;
  color:#344152;
}

.dma .dma-request-card .dma-verify{
  flex:2;
  background:linear-gradient(145deg,#e4f7eb,#cce7d8);
  color:#21765a;
}

.dma .dma-request-card .dma-reject{
  flex:1;
  background:linear-gradient(145deg,#fff0ee,#ecd6d8);
  color:#a65358;
}

.dma-modal{
  background:#e9edf2;
  color:#283b50;
  padding:20px;
  border-radius:22px;
}

.dma-modal h3{
  padding:13px;
  border-radius:12px;
  background:linear-gradient(125deg,#233653,#747395,#b88089);
  color:white;
}

.dma-modal label{
  font-weight:550;
}

.dma-modal input[type=checkbox]{
  accent-color:#278e70;
}

@media(max-width:800px){
  .dma .dma-metrics{
    grid-template-columns:repeat(2,minmax(0,1fr));
  }
  .dma .dma-list{
    grid-template-columns:1fr;
  }
}

@media(max-width:420px){
  .dma{padding:10px}
  .dma .dma-summary{padding:10px;gap:7px}
  .dma-summary strong{font-size:15px}
}
`;
