"use client";

import { useEffect, useState } from "react";
import { API_URL } from "../lib/api";

type ShiftSchedule = {
  name: string;
  departure_time: string;
  return_time: string | null;
  return_next_day: boolean;
  operating_days: number[];
};

type Opportunity = {
  schedule_type?: "fixed" | "shift" | "rotating";
  shift_schedules?: ShiftSchedule[];
  roster_frequency?: string | null;
  id: string;
  transport_type: string;
  pickup_area: string;
  destination: string;
  departure_time: string;
  return_time: string | null;
  needs_return: boolean;
  operating_days: number[];
  passenger_count: number;
  preferred_start_date: string | null;
  my_offer: string | null;
  offer_status: string | null;
};

type ConfirmedCustomer = Omit<
  Opportunity,
  "my_offer" | "offer_status" | "preferred_start_date"
> & {
  agreed_monthly_fare: string;
  start_date: string;
  status: string;
  passenger_name: string | null;
  passenger_photo: string | null;
  passenger_phone?: string | null;
};

type Overview = {
  plus_selected?: boolean;
  can_submit_offers?: boolean;
  settings: {
    monthly_fee: string;
    enabled: boolean;
    billing_enabled: boolean;
    billing_trigger: string;
  };
  membership: {
    status: string;
    agreed_fee: string;
    agreement_version: string;
  } | null;
  agreement_version: string;
};

const dayNames = [
  "", "Mon", "Tue", "Wed",
  "Thu", "Fri", "Sat", "Sun"
];

const transportIconColors: Record<string, {background:string; color:string}> = {
  "Start date": {
    background:"linear-gradient(145deg,#f0f2ff,#d8dfff)",
    color:"#5965c4"
  },
  "Passengers": {
    background:"linear-gradient(145deg,#fff1e7,#f8d9c4)",
    color:"#dc793b"
  },
  "Schedule": {
    background:"linear-gradient(145deg,#eafaf2,#cce8dc)",
    color:"#278e70"
  },
  "Travel days": {
    background:"linear-gradient(145deg,#f7efff,#e5d4f3)",
    color:"#9560bb"
  }
};


function monthlyWhatsAppLink(phone?: string | null, message = ""): string | null {
  let number = String(phone || "").replace(/[^0-9]/g, "");

  if (number.startsWith("0027")) {
    number = number.slice(2);
  }

  if (/^0[0-9]{9}$/.test(number)) {
    number = "27" + number.slice(1);
  }

  if (!/^27[0-9]{9}$/.test(number)) {
    return null;
  }

  return "https://wa.me/" + number + (message ? "?text=" + encodeURIComponent(message) : "");
}


function transportConfirmationMessage(
  item: ConfirmedCustomer,
  driverName: string
): string {
  const passenger = item.passenger_name?.trim().split(/\s+/)[0];
  const fare = Number(item.agreed_monthly_fare).toFixed(2);

  return [
    passenger ? "Goeiedag " + passenger + "!" : "Goeiedag!",
    "",
    "My naam is " + driverName + ", en ek sal jou RouteX-bestuurder wees vir jou maandelikse vervoer.",
    "",
    "Dankie dat jy my aanbod van R" + fare + " per maand aanvaar het.",
    "",
    "Ek wil graag ons vervoerreeling, optelplek, reistye en begindatum met jou bevestig.",
    "",
    "Ek sien uit daarna om jou van diens te wees.",
    "",
    "Groete",
    driverName,
    "RouteX Mobility"
  ].join("\n");
}

export default function MonthlyTransportPanel({
    driverName,
    onOpenMembership
  }: {
    driverName: string;
    onOpenMembership: () => void;
  }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [customers, setCustomers] = useState<ConfirmedCustomer[]>([]);
  const [customerView, setCustomerView] = useState<"opportunities" | "customers" | "membership">("opportunities");
  const [fares, setFares] = useState<Record<string, string>>({});
    const [editingOffers, setEditingOffers] = useState<Record<string, boolean>>({});
  const [offerConsent, setOfferConsent] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function request(path: string, body?: object) {
    const token = localStorage.getItem("driverToken");

    if (!token) throw new Error("Please sign in again.");

    const response = await fetch(`${API_URL}${path}`, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || "Request unsuccessful.");
    }

    return data;
  }

  async function load() {
    setLoading(true);
    setError("");

    try {
      const data: Overview = await request("/driver/monthly-access");
      setOverview(data);

      if (data.membership) {
        const customerResult = await request(
          "/driver/monthly-access/customers"
        );

        setCustomers(customerResult.customers || []);
      } else {
        setCustomers([]);
      }

      if (
        data.settings?.enabled
      ) {
        const result = await request(
          "/driver/monthly-access/opportunities"
        );

        setOpportunities(result.opportunities || []);
      } else {
        setOpportunities([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function join() {
    if (!accepted || !overview || busy) return;

    setBusy("join");
    setError("");
    setNotice("");

    try {
      await request("/driver/monthly-access/join", {
        accepted: true,
        agreement_version: overview.agreement_version
      });

      setNotice("RouteX Plus terms accepted successfully.");
      setAccepted(false);
      setCustomerView("opportunities");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to join.");
    } finally {
      setBusy("");
    }
  }

  async function submitOffer(item: Opportunity) {
    if (!offerConsent[item.id]) {
      setError("Please confirm your availability and contact sharing.");
      return;
    }
    if (busy) return;

    const fare = fares[item.id] ?? item.my_offer ?? "";

    if (!/^\d{1,6}(\.\d{1,2})?$/.test(fare) || Number(fare) <= 0) {
      setError("Please enter a valid monthly fare.");
      return;
    }

    setBusy(String(item.id));
    setError("");
    setNotice("");

    try {
      await request(
        `/driver/monthly-access/opportunities/${item.id}/offer`,
        {
          monthly_fare: fare,
          message: messages[item.id] || "",
          driver_confirmed: offerConsent[item.id] === true,
          contact_sharing_consented: offerConsent[item.id] === true
        }
      );

      setOfferConsent(old => ({...old, [item.id]: false}));
      setEditingOffers(old => ({...old,[item.id]:false}));
    setNotice("Your monthly offer has been submitted.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to submit offer.");
    } finally {
      setBusy("");
    }
  }

  const monthlyCustomerValue = customers.reduce(
    (total,customer) => total + Number(customer.agreed_monthly_fare || 0),
    0
  );

  const panel = "rounded-[22px] border border-white/60 bg-[#edf0f4] p-4 shadow-[7px_7px_15px_#cbd0d8,-7px_-7px_15px_#ffffff] dark:border-white/5 dark:bg-[#252830] dark:shadow-[7px_7px_15px_#191b21,-5px_-5px_12px_#323640]";
  const button = "w-full rounded-[16px] bg-[linear-gradient(125deg,#233653_0%,#53658e_42%,#8d779e_76%,#bd7d88_100%)] px-4 py-3.5 text-[12px] font-medium text-white shadow-[5px_5px_12px_#53658e40,-4px_-4px_10px_#ffffff90,inset_1px_1px_2px_#ffffff40] transition-all active:scale-[0.985] disabled:opacity-60 disabled:cursor-not-allowed";
  const input = "w-full rounded-[15px] border border-transparent bg-[#edf0f4] px-3 py-3 text-sm shadow-[inset_4px_4px_9px_#cbd0d8,inset_-4px_-4px_9px_#ffffff] outline-none focus:ring-2 focus:ring-orange-400/50 dark:bg-[#22252d] dark:shadow-[inset_4px_4px_9px_#191b21,inset_-4px_-4px_9px_#30343d]";

  return (
    <section className="space-y-4 text-[#344152] dark:text-white">

      <div className="rounded-2xl px-4 py-4 text-white"
    style={{background:"linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)",boxShadow:"5px 5px 12px #53658e25"}}>
        <p className="text-[10px] font-medium tracking-widest text-[#c5dce8]">
          ROUTEX MOBILITY
        </p>
        <h2 className="mt-2 text-[15px] font-semibold">
          Monthly Transport Opportunities
        </h2>
        <p className="mt-1.5 text-[11px] leading-relaxed text-white/80">
          Find regular customers and offer your own monthly transport price.
        </p>
      </div>

      {!loading && overview?.membership && (
        <div className="grid grid-cols-3 gap-2 py-1">
          {([
            ["opportunities","Opportunities"],
            ["customers","My customers"],
            ["membership","Membership"]
          ] as const).map(([id,label]) => (
            <button
              key={id}
              type="button"
              disabled={!!busy}
              onClick={() => setCustomerView(id)}
              
className="rounded-xl px-2 py-3 text-[11px] font-medium transition-all active:scale-[0.98] disabled:opacity-60"
style={{
  background:customerView === id
    ? "linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)"
    : "linear-gradient(135deg,#f6f7fc,#dce2ef)",
  color:customerView === id ? "#ffffff" : "#52658e",
  boxShadow:customerView === id
    ? "4px 4px 10px #53658e35"
    : "5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"
}}

            >
              {label}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {notice && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </p>
      )}

      {loading && <p className="text-sm">Loading opportunities...</p>}

      {!loading && !overview && (
        <button className={button} onClick={() => void load()}>
          Try again
        </button>
      )}

      {!loading && overview?.membership && customerView === "customers" && (
        <div className="space-y-4 rounded-[24px] border border-white/70 bg-[#e9edf5] p-5 shadow-[8px_8px_18px_#cbd0d8,-8px_-8px_18px_#ffffff] dark:border-white/5 dark:bg-[#252830] dark:shadow-none">

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[17px] bg-[#edf0f4] p-3 shadow-[5px_5px_10px_#cbd0d8,-5px_-5px_10px_#ffffff] dark:bg-[#252830] dark:shadow-[5px_5px_10px_#191b21,-5px_-5px_10px_#323640]">
              <p className="text-xs opacity-70">My customers</p>
              <p className="mt-1 text-2xl font-semibold">
                {customers.length}
              </p>
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                Confirmed or active
              </p>
            </div>

            <div className="rounded-[17px] bg-[#edf0f4] p-3 shadow-[5px_5px_10px_#cbd0d8,-5px_-5px_10px_#ffffff] dark:bg-[#252830] dark:shadow-[5px_5px_10px_#191b21,-5px_-5px_10px_#323640]">
              <p className="text-xs opacity-70">Monthly fare value</p>
              <p className="mt-1 text-lg font-semibold text-[#ff6846]">
                R{monthlyCustomerValue.toLocaleString("en-ZA",{
                  maximumFractionDigits:2
                })}
              </p>
              <p className="mt-1 text-xs opacity-70">
                Agreed fares, not verified earnings
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <h3 className="font-semibold">My transport arrangements</h3>
            <button
              className="rounded-full px-4 py-2 text-[11px] font-medium active:scale-[0.98]"
    style={{
      background:"linear-gradient(135deg,#f6f7fc,#dce2ef)",
      color:"#52658e",
      boxShadow:"5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"
    }}
              onClick={() => void load()}
            >
              Refresh
            </button>
          </div>

          {customers.length === 0 && (
            <div className={panel}>
              <h3 className="font-semibold">No confirmed customers yet</h3>
              <p className="mt-2 text-sm opacity-70">
                Once a customer accepts your monthly fare and RouteX
                confirms the arrangement, they will appear here.
              </p>
              <button
                className={`${button} mt-4`}
                onClick={() => setCustomerView("opportunities")}
              >
                View available opportunities
              </button>
            </div>
          )}

          
{customers.map(item => (
  <article
    key={item.id}
    className="rx-surface overflow-hidden rounded-2xl bg-gradient-to-br from-[#f7f8fc] via-[#e9edf5] to-[#dce3ef] dark:from-[#28354c] dark:via-[#303b52] dark:to-[#39415b] shadow-[7px_7px_15px_#cbd0d8,-7px_-7px_15px_#ffffff] dark:shadow-none"
    style={{padding:0}}
  >
    <div style={{
      background:"linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)",
      color:"#ffffff",
      padding:"16px 18px"
    }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] capitalize font-medium"
          style={{color:"#c5dce8"}}>
          {item.transport_type} transport
        </span>

        <span className="rounded-full px-3 py-1 text-[10px] capitalize"
          style={{
            background:"rgba(35,54,83,0.35)",
            color:"#ffffff",
            fontWeight:500
          }}>
          {item.status}
        </span>
      </div>

      <div className="mt-4 flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-[10px]" style={{color:"#b0cbdc"}}>
            Pickup
          </div>
          <div className="mt-1 text-[14px] font-medium">
            {item.pickup_area}
          </div>
        </div>

        <svg width="28" height="24" viewBox="0 0 24 24"
          className="shrink-0"
          fill="none" stroke="#f4a27e" strokeWidth="1.6">
          <path d="M3 12h17M14 6l6 6-6 6"/>
        </svg>

        <div className="min-w-0 flex-1">
          <div className="text-[10px]" style={{color:"#b0cbdc"}}>
            Destination
          </div>
          <div className="mt-1 text-[14px] font-medium">
            {item.destination}
          </div>
        </div>
      </div>
    </div>

    <div className="p-4">

      <div className="mb-4 flex items-center gap-3 rounded-2xl bg-gradient-to-br from-[#e5eaf3] to-[#f4f5f9] p-3 shadow-[4px_4px_9px_#cbd0d8,-4px_-4px_9px_#ffffff] dark:from-[#303b52] dark:to-[#39415b] dark:shadow-none">

        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full"
          style={{
            background:"#344c65",
            display:"grid",
            placeItems:"center",
            color:"white"
          }}>
          {item.passenger_photo ? (
            <img
              src={item.passenger_photo}
              alt={item.passenger_name || "Passenger"}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="text-lg font-semibold">
              {(item.passenger_name || "P").charAt(0).toUpperCase()}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium opacity-60">
            YOUR PASSENGER
          </p>
          <p className="mt-1 break-words text-[14px] font-semibold">
            {item.passenger_name || "Passenger"}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-[10px] opacity-60">
            Monthly fare
          </p>
          <p className="text-[16px] font-bold"
            style={{color:"#ff6846"}}>
            R{Number(item.agreed_monthly_fare).toLocaleString("en-ZA",{
              minimumFractionDigits:2,
              maximumFractionDigits:2
            })}
          </p>
        </div>

      </div>

<div className="grid grid-cols-2 gap-x-4 gap-y-3">
      {[
        {
          label:"Start date",
          value:item.start_date
            ? new Date(item.start_date.slice(0,10)+"T12:00:00")
                .toLocaleDateString("en-ZA",{
                  day:"numeric",month:"short",year:"numeric"
                })
            : "To confirm",
          path:"M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z"
        },
        {
          label:"Passengers",
          value:String(item.passenger_count),
          path:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-4"
        },
        {
          label:"Schedule",
          value:!item.schedule_type || item.schedule_type==="fixed"
            ? (item.departure_time?.slice(0,5)||"To confirm") +
              (item.needs_return
                ? " - "+(item.return_time?.slice(0,5)||"To confirm")
                : " (One way)")
            : item.schedule_type==="rotating" ? "Rotating roster" : "Shift work",
          path:"M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20"
        },
        {
          label:"Travel days",
          value:(item.operating_days||[]).map(d=>dayNames[d]).join(", ") || "See schedule",
          path:"M4 5h16v16H4zM8 2v6M16 2v6M4 10h16M8 14h2M14 14h2M8 17h2"
        }
      ].map(info=>(
        <div key={info.label} className="flex items-start gap-3">
          <div className="rx-surface shrink-0 rounded-xl" style={{
            width:34,height:34,
            background:transportIconColors[info.label]?.background || "#e9edf5",
            boxShadow:"5px 5px 10px #b9c2d0,-5px -5px 10px #ffffff",
            display:"grid",placeItems:"center",color:transportIconColors[info.label]?.color || "#368c91"
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.6"
              strokeLinecap="round" strokeLinejoin="round">
              <path d={info.path}/>
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold">{info.label}</div>
            <div className="mt-1 text-[12px] font-normal opacity-80">
              {info.value}
            </div>
          </div>
        </div>
      ))}
    </div>

    {item.schedule_type && item.schedule_type !== "fixed" && (
      <details className="mt-4 rounded-xl border border-[#b9c2d060] p-3">
        <summary className="cursor-pointer text-[12px] font-medium">
          View detailed shift schedule
        </summary>
        <div className="mt-3">
          
    <div className="space-y-3">

      <div className="rounded-[18px] bg-gradient-to-br from-[#344c65] to-[#1d3046] p-4 text-white shadow-[5px_6px_12px_#18283b40,inset_1px_1px_2px_#ffffff25]">
        <p className="text-xs font-semibold tracking-wide text-[#ff987f]">
          FLEXIBLE TRANSPORT
        </p>

        <h4 className="mt-1 text-sm font-semibold">
          {item.schedule_type === "rotating"
            ? "Rotating work roster"
            : "Multiple shift patterns"}
        </h4>

        {item.schedule_type === "rotating" && (
          <p className="mt-1 text-xs text-white/70">
            Roster changes: {item.roster_frequency || "To confirm"}
          </p>
        )}
      </div>

      {(item.shift_schedules || []).map((shift,index) => (
        <div
          key={index}
          className="rounded-[18px] border border-white/50 bg-[#edf0f4] p-3 shadow-[5px_5px_11px_#cbd0d8,-5px_-5px_11px_#ffffff] dark:border-white/5 dark:bg-[#252830] dark:shadow-[5px_5px_11px_#191b21,-4px_-4px_10px_#323640]"
        >
          <h4 className="mb-3 text-sm font-semibold text-[#ff6846]">
            Shift {index + 1}
          </h4>

          <div className="grid grid-cols-2 gap-3">

            <div className="rounded-[16px] bg-[#e9edf2] p-3 shadow-[4px_4px_9px_#cbd0d8,-4px_-4px_9px_#ffffff] dark:bg-[#252830] dark:shadow-[4px_4px_9px_#191b21,-4px_-4px_9px_#323640]">
              <p className="text-xs opacity-60">Pickup</p>
              <p className="mt-1 text-xl font-semibold">
                {shift.departure_time?.slice(0,5)}
              </p>
            </div>

            <div className="rounded-[16px] bg-[#e9edf2] p-3 shadow-[4px_4px_9px_#cbd0d8,-4px_-4px_9px_#ffffff] dark:bg-[#252830] dark:shadow-[4px_4px_9px_#191b21,-4px_-4px_9px_#323640]">
              <p className="text-xs opacity-60">Return</p>
              <p className="mt-1 text-xl font-semibold">
                {shift.return_time?.slice(0,5) || "One way"}
              </p>

              {shift.return_next_day && (
                <p className="mt-1 text-xs font-medium text-[#ff6846]">
                  Following day
                </p>
              )}
            </div>

          </div>

          <p className="mb-2 mt-3 text-xs opacity-60">
            {item.schedule_type === "rotating"
              ? "Possible pickup days"
              : "Required pickup days"}
          </p>

          <div className="flex flex-wrap gap-1.5">
            {[1,2,3,4,5,6,7].map(day => (
              <span
                key={day}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium ${
                  (shift.operating_days || []).includes(day)
                    ? "bg-gradient-to-br from-[#3c526d] to-[#24354b] text-white shadow-[3px_3px_6px_#18283b35,inset_1px_1px_2px_#ffffff25]"
                    : "bg-slate-100 text-slate-400 dark:bg-white/5"
                }`}
              >
                {dayNames[day]}
              </span>
            ))}
          </div>
        </div>
      ))}

      {!(item.shift_schedules || []).length && (
        <p className="text-sm text-amber-600">
          Contact RouteX to confirm the shift details.
        </p>
      )}

      <p className="text-xs opacity-70">
        Review all agreed transport shifts.
        Confirm the actual roster with the customer before transport begins.
      </p>

    </div>
  
        </div>
      </details>
    )}

    
</div>
<div className="px-4 pb-4">
    {!monthlyWhatsAppLink(item.passenger_phone) && (
      <div className="mt-3 space-y-3 rounded-2xl bg-[#82668f]/10 p-4">
        <div className="flex items-center gap-2 text-[#82668f]">
          <svg width="19" height="19" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="5" y="10" width="14" height="11" rx="3"/>
            <path d="M8 10V7a4 4 0 0 1 8 0v3"/>
          </svg>
          <span className="text-sm font-semibold">
            Customer contact locked
          </span>
        </div>

        <p className="text-xs leading-relaxed">
          Activate RouteX Plus to unlock customer contact details.
          If your Plus membership is already active, contact RouteX
          support to check the customer contact information.
        </p>

        <p className="text-xs opacity-70">
          R149 per month, or R50 to upgrade your paid
          standard membership.
        </p>

        <button
          type="button"
          onClick={onOpenMembership}
          className="w-full rounded-xl bg-[#65557f] px-4 py-3 text-xs font-semibold text-white"
        >
          Manage RouteX Plus membership
        </button>
      </div>
    )}

    {monthlyWhatsAppLink(item.passenger_phone) && (
      <a
        href={monthlyWhatsAppLink(item.passenger_phone, transportConfirmationMessage(item, driverName)) || undefined}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl px-3 py-3 text-[12px] font-medium transition-all active:scale-[0.98]"
        style={{
          background:"linear-gradient(145deg,#e7f7ed,#c9e7d6)",
          color:"#16834b",
          boxShadow:"4px 4px 9px #b9c2d080,-4px -4px 9px #ffffff90"
        }}
      >
        <svg width="19" height="19" viewBox="0 0 24 24"
          fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round"
          strokeLinejoin="round">
          <path d="M20.5 11.7a8.5 8.5 0 0 1-12.7 7.4L3 20.5l1.4-4.8a8.5 8.5 0 1 1 16.1-4Z"/>
          <path d="M8 8c0 4 4 8 8 8l1-2-3-1-1 1c-2-1-3-2-4-4l1-1-1-3Z"/>
        </svg>
        Confirm arrangements via WhatsApp
      </a>
    )}
  </div>

            </article>
          ))}
        </div>
      )}

      {!loading && overview && (
        <>
          <div className={`${panel} ${
            overview.membership && customerView !== "membership" ? "hidden" : ""
          }`}>
            <p className="text-xs font-medium opacity-70">
              RouteX Plus membership
            </p>

            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-3xl font-semibold text-[#ff6846]">
                R{Number(overview.settings.monthly_fee).toFixed(0)}
              </span>
              <span className="text-sm opacity-70">/ month</span>
            </div>

            <p className="mt-3 text-sm">
              Set your own monthly fares. No commission on these
              monthly transport arrangements.
            </p>

            {overview.membership && (
              <p className="mt-3 text-sm font-semibold capitalize">
                Programme enrolment: {overview.membership.status === 'pending' ? 'Registered' : overview.membership.status}
              </p>
            )}
          </div>

          {!overview.settings.enabled ? (
            <div className={panel}>
              <h3 className="font-semibold">Coming soon</h3>
              <p className="mt-2 text-sm opacity-70">
                Monthly transport opportunities are not open yet.
              </p>
            </div>
          ) : (customerView !== "opportunities" && overview.plus_selected !== true) ? (
            <div className={panel}>
              <h3 className="font-semibold">RouteX Plus required</h3>
              <p className="mt-2 text-sm opacity-80">
                Select or upgrade to RouteX Plus under Membership to submit monthly transport offers.
              </p>
              <p className="mt-2 text-xs opacity-70">
                You can browse opportunities before upgrading. Once you select Plus and accept the programme terms, you can submit offers before paying.
              </p>
              <button
                type="button"
                className={button}
                onClick={() => setCustomerView("opportunities")}
              >
                Browse opportunities
              </button>
            </div>
          ) : (customerView !== "opportunities" && (!overview.membership || overview.membership.agreement_version !== overview.agreement_version)) ? (
            <div className={panel}>
              <h3 className="font-semibold">
                {overview.membership
                  ? "Accept updated RouteX Plus terms"
                  : "Join RouteX Plus"}
              </h3>
              <p className="mt-2 text-xs opacity-70">
                Agreement version {overview.agreement_version}
              </p>

              <div className="mt-3 space-y-2 text-sm">
                <p>All standard RouteX benefits are included.</p>
   <p>Browse opportunities and submit offers before paying.</p>
   <p>Activate RouteX Plus when your first customer accepts your offer.</p>
   <p>Already paid your R99 membership? Upgrade for only R50.</p>
   <p>No additional membership fee for more customers.</p>
                <p>Drivers determine their own monthly fares.</p>
                <p>Customers must accept the proposed arrangement.</p>
                <p>RouteX Plus activation is required when your first customer accepts your offer. Customer contact details remain locked until your membership payment is verified.</p>
                <p>Drivers remain responsible for their transport arrangements and legal operating requirements.</p>
                <p>Customer information may only be used for authorised transport arrangements.</p>
              </div>

              <label className="my-4 flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={e => setAccepted(e.target.checked)}
                  className="mt-1 accent-[#ff6846]"
                />
                I accept the monthly transport programme terms
                and the RouteX Plus membership fee of R{Number(overview.settings.monthly_fee).toFixed(0)} per month. Payment is required to unlock confirmed customer contact details.
              </label>

              <button
                className={button}
                disabled={!accepted || !!busy}
                onClick={() => void join()}
              >
                {busy === "join" ? "Joining..." : "Join programme"}
              </button>
            </div>
          ) : customerView === "opportunities" ? (
            <>
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-medium">
                  Available opportunities ({opportunities.length})
                </h3>
                <button
                  onClick={() => void load()}
                  className="rounded-full px-4 py-2 text-[11px] font-medium active:scale-[0.98]"
    style={{
      background:"linear-gradient(135deg,#f6f7fc,#dce2ef)",
      color:"#52658e",
      boxShadow:"5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"
    }}
                >
                  Refresh
                </button>
              </div>

              {opportunities.length === 0 && (
                <div className={panel}>
                  <p className="text-sm">
                    No available opportunities at the moment.
                  </p>
                </div>
              )}

              {opportunities.map(item => (
                
<article
  key={item.id}
  className="rx-surface overflow-hidden from-[#f7f8fc] via-[#e9edf5] to-[#dce3ef] dark:from-[#28354c] dark:via-[#303b52] dark:to-[#39415b] relative overflow-hidden rounded-[24px] border border-white/70 bg-[#e7ebf3] shadow-[10px_10px_22px_#bfc6d3,-9px_-9px_20px_#ffffff] dark:border-white/5 dark:bg-[#252830] dark:shadow-[9px_9px_20px_#17191f,-7px_-7px_16px_#343842]"
  style={{padding:0}}
>
  <div style={{
    background:"linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)",
    color:"#ffffff",
    padding:"16px 18px"
  }}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[11px] capitalize font-medium" style={{color:"#c5dce8"}}>
        {item.transport_type} transport - #{item.id}
      </span>
      <span className="rounded-full px-3 py-1 text-[10px]"
        style={{background:"rgba(35,54,83,0.35)",color:"#ffffff",fontWeight:500}}>
        {item.offer_status === "pending" ? "Offer submitted" : item.offer_status || "Available"}
      </span>
    </div>

    <div className="mt-4 flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <div className="text-[10px]" style={{color:"#b0cbdc"}}>Pickup</div>
        <div className="mt-1 text-[14px] font-medium">{item.pickup_area}</div>
      </div>

      <svg width="28" height="24" viewBox="0 0 24 24" fill="none"
        stroke="#f4a27e" strokeWidth="1.6">
        <path d="M3 12h17M14 6l6 6-6 6"/>
      </svg>

      <div className="min-w-0 flex-1">
        <div className="text-[10px]" style={{color:"#b0cbdc"}}>Destination</div>
        <div className="mt-1 text-[14px] font-medium">{item.destination}</div>
      </div>
    </div>
  </div>

  <div className="p-4">
    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
      {[
        {
          label:"Start date",
          value:item.preferred_start_date
            ? new Date(item.preferred_start_date.slice(0,10)+"T12:00:00")
                .toLocaleDateString("en-ZA",{
                  day:"numeric",month:"short",year:"numeric"
                })
            : "To confirm",
          path:"M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z"
        },
        {
          label:"Passengers",
          value:String(item.passenger_count),
          path:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-4"
        },
        {
          label:"Schedule",
          value:!item.schedule_type || item.schedule_type==="fixed"
            ? (item.departure_time?.slice(0,5)||"To confirm") +
              (item.needs_return
                ? " - "+(item.return_time?.slice(0,5)||"To confirm")
                : " (One way)")
            : item.schedule_type==="rotating" ? "Rotating roster" : "Shift work",
          path:"M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20"
        },
        {
          label:"Travel days",
          value:(item.operating_days||[]).map(d=>dayNames[d]).join(", ") || "See schedule",
          path:"M4 5h16v16H4zM8 2v6M16 2v6M4 10h16M8 14h2M14 14h2M8 17h2"
        }
      ].map(info=>(
        <div key={info.label} className="flex items-start gap-3">
          <div className="rx-surface shrink-0 rounded-xl" style={{
            width:34,height:34,
            background:transportIconColors[info.label]?.background || "#e9edf5",
            boxShadow:"5px 5px 10px #b9c2d0,-5px -5px 10px #ffffff",
            display:"grid",placeItems:"center",color:transportIconColors[info.label]?.color || "#368c91"
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.6"
              strokeLinecap="round" strokeLinejoin="round">
              <path d={info.path}/>
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold">{info.label}</div>
            <div className="mt-1 text-[12px] font-normal opacity-80">
              {info.value}
            </div>
          </div>
        </div>
      ))}
    </div>

    {item.schedule_type && item.schedule_type !== "fixed" && (
      <details className="mt-4 rounded-xl border border-[#b9c2d060] p-3">
        <summary className="cursor-pointer text-[12px] font-medium">
          View detailed shift schedule
        </summary>
        <div className="mt-3">
          
    <div className="space-y-3">

      <div className="rounded-[18px] bg-gradient-to-br from-[#344c65] to-[#1d3046] p-4 text-white shadow-[5px_6px_12px_#18283b40,inset_1px_1px_2px_#ffffff25]">
        <p className="text-xs font-semibold tracking-wide text-[#ff987f]">
          FLEXIBLE TRANSPORT
        </p>

        <h4 className="mt-1 text-sm font-semibold">
          {item.schedule_type === "rotating"
            ? "Rotating work roster"
            : "Multiple shift patterns"}
        </h4>

        {item.schedule_type === "rotating" && (
          <p className="mt-1 text-xs text-white/70">
            Roster changes: {item.roster_frequency || "To confirm"}
          </p>
        )}
      </div>

      {(item.shift_schedules || []).map((shift,index) => (
        <div
          key={index}
          className="rounded-[18px] border border-white/50 bg-[#edf0f4] p-3 shadow-[5px_5px_11px_#cbd0d8,-5px_-5px_11px_#ffffff] dark:border-white/5 dark:bg-[#252830] dark:shadow-[5px_5px_11px_#191b21,-4px_-4px_10px_#323640]"
        >
          <h4 className="mb-3 text-sm font-semibold text-[#ff6846]">
            Shift {index + 1}
          </h4>

          <div className="grid grid-cols-2 gap-3">

            <div className="rounded-[16px] bg-[#e9edf2] p-3 shadow-[4px_4px_9px_#cbd0d8,-4px_-4px_9px_#ffffff] dark:bg-[#252830] dark:shadow-[4px_4px_9px_#191b21,-4px_-4px_9px_#323640]">
              <p className="text-xs opacity-60">Pickup</p>
              <p className="mt-1 text-xl font-semibold">
                {shift.departure_time?.slice(0,5)}
              </p>
            </div>

            <div className="rounded-[16px] bg-[#e9edf2] p-3 shadow-[4px_4px_9px_#cbd0d8,-4px_-4px_9px_#ffffff] dark:bg-[#252830] dark:shadow-[4px_4px_9px_#191b21,-4px_-4px_9px_#323640]">
              <p className="text-xs opacity-60">Return</p>
              <p className="mt-1 text-xl font-semibold">
                {shift.return_time?.slice(0,5) || "One way"}
              </p>

              {shift.return_next_day && (
                <p className="mt-1 text-xs font-medium text-[#ff6846]">
                  Following day
                </p>
              )}
            </div>

          </div>

          <p className="mb-2 mt-3 text-xs opacity-60">
            {item.schedule_type === "rotating"
              ? "Possible pickup days"
              : "Required pickup days"}
          </p>

          <div className="flex flex-wrap gap-1.5">
            {[1,2,3,4,5,6,7].map(day => (
              <span
                key={day}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium ${
                  (shift.operating_days || []).includes(day)
                    ? "bg-gradient-to-br from-[#3c526d] to-[#24354b] text-white shadow-[3px_3px_6px_#18283b35,inset_1px_1px_2px_#ffffff25]"
                    : "bg-slate-100 text-slate-400 dark:bg-white/5"
                }`}
              >
                {dayNames[day]}
              </span>
            ))}
          </div>
        </div>
      ))}

      {!(item.shift_schedules || []).length && (
        <p className="text-sm text-amber-600">
          Shift details must be confirmed with RouteX before making an offer.
        </p>
      )}

      <p className="text-xs opacity-70">
        Review all required shifts before submitting your monthly fare.
        Confirm the actual roster with the customer before transport begins.
      </p>

    </div>
  
        </div>
      </details>
    )}

    <div className="mt-3 border-t border-[#b9c2d060] pt-3">
      <div className="flex items-center gap-3">
        <svg width="20" height="20" viewBox="0 0 24 24"
          fill="none" stroke="#368c91" strokeWidth="1.6">
          <path d="M3 3h18v14H8l-5 4V3zM7 8h10M7 12h7"/>
        </svg>
        <span className="text-[12px] font-medium">Your monthly offer</span>
      </div>
    </div>
  </div>

  <div className="px-4 pb-4">
{overview.plus_selected === true && (!overview.membership || overview.membership.agreement_version !== overview.agreement_version) && (
  <button
    type="button"
    className={button}
    onClick={() => setCustomerView("membership")}
  >
    Join RouteX Plus
  </button>
)}

{overview.plus_selected !== true && (
          <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-3 text-xs text-slate-700 dark:text-slate-200">
            Upgrade to RouteX Plus under Membership to submit monthly transport offers.
          </div>
        )}

        {overview.can_submit_offers === true && (!item.offer_status || (item.offer_status === "pending" && editingOffers[item.id])) && (
                    <div className="space-y-2.5">
                      <label className="block text-[11px] font-medium">
                        Your monthly fare (R)
                      </label>

                      <input
                        className="w-full rounded-xl bg-[#edf0f4] dark:bg-[#22252d] px-3 py-2.5 text-[12px] text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 shadow-[inset_3px_3px_7px_#cbd0d8,inset_-3px_-3px_7px_#ffffff] dark:shadow-none outline-none focus:ring-2 focus:ring-[#53658e]/40"
                        inputMode="decimal"
                        aria-label="Your monthly fare in rand"
                        placeholder="e.g. 850"
                        value={fares[item.id] ?? item.my_offer ?? ""}
                        onChange={e => setFares(old => ({
                          ...old, [item.id]: e.target.value
                        }))}
                      />

                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        Message to passenger (optional)
                      </label>

                      <textarea rows={2}
                        className="w-full rounded-xl bg-[#edf0f4] dark:bg-[#22252d] px-3 py-2.5 text-[12px] text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 shadow-[inset_3px_3px_7px_#cbd0d8,inset_-3px_-3px_7px_#ffffff] dark:shadow-none outline-none focus:ring-2 focus:ring-[#53658e]/40"
                        maxLength={500}
                        aria-label="Optional message to passenger"
                        placeholder="Add details about your offer"
                        value={messages[item.id] || ""}
                        onChange={e => setMessages(old => ({
                          ...old, [item.id]: e.target.value
                        }))}
                      />

                      <label className="flex cursor-pointer items-start gap-2 rounded-xl p-2.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300"
                        style={{
                          boxShadow:"inset 3px 3px 7px #aab4c330,inset -3px -3px 7px #ffffff30"
                        }}>
                        <input
                          type="checkbox"
                          checked={!!offerConsent[item.id]}
                          onChange={e => setOfferConsent(old => ({
                            ...old,
                            [item.id]:e.target.checked
                          }))}
                          disabled={!!busy}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[#53658e]"
                        />
                        <span>
                          I confirm that I can provide the requested transport
                          at my offered monthly price and agree to share my
                          contact details with the passenger if my offer is accepted.
                        </span>
                      </label>

                      <button
                        className={button}
                        disabled={!!busy || !offerConsent[item.id]}
                        onClick={() => void submitOffer(item)}
                      >
                        {busy === String(item.id)
                          ? "Submitting..."
                          : item.my_offer
                            ? "Update monthly offer"
                            : "Submit monthly offer"}
                      </button>
                    </div>
                  )}

                  
    {item.my_offer && (
      <div className="space-y-2 rounded-[18px] bg-gradient-to-br from-[#f1f4fa] to-[#e1e6ef] p-3 border border-white/60 shadow-[6px_6px_14px_#b9c2d090,-6px_-6px_14px_#ffffff90] dark:from-[#292d36] dark:to-[#22252d] dark:border-white/5 dark:shadow-[6px_6px_14px_#17191f,-6px_-6px_14px_#30343d]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] opacity-70">
              Your submitted monthly fare
            </p>
            <p className="mt-1 text-[25px] font-bold tracking-tight text-[#344c65] dark:text-[#c5dce8]">
              R{Number(item.my_offer).toFixed(2)}
            </p>
          </div>

          {overview.can_submit_offers === true && item.offer_status === "pending" && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => setEditingOffers(old => ({
                ...old,[item.id]:!old[item.id]
              }))}
              className="rounded-xl px-4 py-2.5 text-[11px] font-medium text-white active:scale-[0.98] disabled:opacity-60"
              style={{
                background:"linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)",
                boxShadow:"6px 6px 12px #53658e55,-4px -4px 10px #ffffff90,inset 1px 1px 2px #ffffff40"
              }}
            >
              {editingOffers[item.id] ? "Close editor" : "Edit offer"}
            </button>
          )}
        </div>

        {item.offer_status === "pending" && (
          <div className="flex items-center gap-2 text-[11px] font-medium text-[#287c80] dark:text-[#7dd3d5]">
            <svg width="14" height="14" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="12" cy="12" r="9"/>
              <path d="M12 6v6l4 2"/>
            </svg>
            Awaiting passenger response
          </div>
        )}
      </div>
    )}

                </div>
</article>
              ))}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
