"use client";

import { useEffect, useState } from "react";
import MonthlyTransportOffers from "./MonthlyTransportOffers";

type Request = {
    id: number;
    transport_type: string;
    pickup_area: string;
    destination: string;
    preferred_start_date: string;
    departure_time: string;
    return_time: string | null;
    needs_return: boolean;
    operating_days: number[];
    passenger_count: number;
    schedule_type: string;
    request_status: string;
    offer_count: number;
    driver_name?: string | null;
    driver_photo?: string | null;
  driver_phone?: string | null;
    vehicle_type?: string | null;
    vehicle_color?: string | null;
    agreed_monthly_fare?: string | null;
    agreed_start_date?: string | null;
};

const labels: Record<string,string> = {
    pending_approval: "Pending approval",
    awaiting_offers: "Awaiting driver offers",
    confirmed: "Driver confirmed",
    active: "Active transport",
    paused: "Paused",
    closed: "Closed",
    completed: "Completed",
    cancelled: "Cancelled"
};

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


function monthlyWhatsAppLink(phone?: string | null): string | null {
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

  return "https://wa.me/" + number;
}

export default function MonthlyTransportRequests({
    apiUrl
}: { apiUrl: string }) {

    const [expandedRequest,setExpandedRequest] = useState<number|null>(null);
    const [requests,setRequests] = useState<Request[]>([]);
    const [loading,setLoading] = useState(true);
    const [error,setError] = useState("");

    async function load(){
        setLoading(true);
        setError("");

        try {
            const passenger = JSON.parse(
                localStorage.getItem("passenger") || "null"
            );

            if(!passenger?.token)
                throw new Error("Please log in again.");

            const response = await fetch(
                apiUrl + "/passenger/monthly-transport/requests",
                {
                    headers: {
                        Authorization: "Bearer " + passenger.token
                    },
                    cache: "no-store"
                }
            );

            const data = await response.json();

            if(!response.ok)
                throw new Error(data.error || "Unable to load requests.");

            setRequests(data.requests || []);

        } catch(e) {
            setError(e instanceof Error ? e.message : "Unable to load requests.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { void load(); }, [apiUrl]);

    const days = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

    return (
        <section className="mt-3 space-y-3 text-[12px] font-normal">
            <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold tracking-tight">My Requests</h3>
                <button type="button"
                    className="rx-surface px-4 py-2 text-[10px] font-medium"
                    onClick={load}>
                    Refresh
                </button>
            </div>

            {loading && <p className="text-[12px] opacity-60">Loading requests...</p>}

            {error && <p className="text-[12px] text-red-500">{error}</p>}

            {!loading && !error && requests.length === 0 &&
                <div className="rx-inset p-5 text-[12px] opacity-70">
                    You have not submitted any transport requests yet.
                </div>
            }

            {!loading && !error && requests.map(r => (
    <article key={r.id}
        className="rx-surface overflow-hidden rounded-2xl bg-gradient-to-br from-[#f7f8fc] via-[#e9edf5] to-[#dce3ef] dark:from-[#28354c] dark:via-[#303b52] dark:to-[#39415b]"
        style={{padding:0}}>

        <div style={{
            background:"linear-gradient(125deg,#233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%)",
            color:"#ffffff",
            padding:"16px 18px"
        }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] capitalize font-medium"
                    style={{color:"#c5dce8"}}>
                    {r.transport_type} transport - #{r.id}
                </span>

                <span className="rounded-full px-3 py-1 text-[10px]"
                    style={{
                        background:"rgba(35,54,83,0.35)",color:"#ffffff",fontWeight:500
                    }}>
                    {labels[r.request_status] || r.request_status}
                </span>
            </div>

            <div className="mt-4 flex items-center gap-4">
                <div className="min-w-0 flex-1">
                    <div className="text-[10px]"
                        style={{color:"#b0cbdc"}}>Pickup</div>
                    <div className="mt-1 text-[14px] font-medium">
                        {r.pickup_area}
                    </div>
                </div>

                <svg width="28" height="24" viewBox="0 0 24 24"
                    fill="none" stroke="#f4a27e" strokeWidth="1.6">
                    <path d="M3 12h17M14 6l6 6-6 6"/>
                </svg>

                <div className="min-w-0 flex-1">
                    <div className="text-[10px]"
                        style={{color:"#b0cbdc"}}>Destination</div>
                    <div className="mt-1 text-[14px] font-medium">
                        {r.destination}
                    </div>
                </div>
            </div>
        </div>

        <div className="p-4">

            {(r.request_status === "confirmed" ||
              r.request_status === "active" ||
              r.request_status === "paused") &&
              r.driver_name && (
                <div className="mb-4 flex items-center gap-3 rounded-2xl p-3"
                    style={{
                        background:"linear-gradient(135deg,#e5eaf3,#f4f5f9)",
                        boxShadow:"4px 4px 9px #cbd0d8,-4px -4px 9px #ffffff"
                    }}>

                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full"
                        style={{
                            background:"#344c65",
                            display:"grid",
                            placeItems:"center",
                            color:"white"
                        }}>
                        {r.driver_photo ? (
                            <img src={r.driver_photo}
                                alt={r.driver_name}
                                className="h-full w-full object-cover"/>
                        ) : (
                            <span className="text-lg font-semibold">
                                {r.driver_name.charAt(0).toUpperCase()}
                            </span>
                        )}
                    </div>

                    <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-medium opacity-60">
                            YOUR ROUTEX DRIVER
                        </p>
                        <p className="mt-1 text-[14px] font-semibold">
                            {r.driver_name}
                        </p>
                        <p className="mt-1 text-[11px] opacity-70">
                            {[r.vehicle_color,r.vehicle_type]
                                .filter(Boolean).join(" ") || "Vehicle details pending"}
                        </p>
                    </div>

                    <div className="text-right">
                        <p className="text-[10px] opacity-60">Monthly fare</p>
                        <p className="text-[16px] font-bold"
                            style={{color:"#ff6846"}}>
                            {r.agreed_monthly_fare
                                ? "R" + Number(r.agreed_monthly_fare).toLocaleString("en-ZA",{
                                    minimumFractionDigits:2,
                                    maximumFractionDigits:2
                                })
                                : "Pending"}
                        </p>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-2 gap-x-4 gap-y-5">
                {[
                    {
                        label:"Start date",
                        value:r.preferred_start_date
                            ? new Date(r.preferred_start_date+"T12:00:00")
                                .toLocaleDateString("en-ZA",{
                                    day:"numeric",month:"short",year:"numeric"
                                })
                            : "Not selected",
                        path:"M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z"
                    },
                    {
                        label:"Passengers",
                        value:String(r.passenger_count),
                        path:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-4"
                    },
                    {
                        label:"Schedule",
                        value:r.schedule_type === "fixed"
                            ? r.departure_time.slice(0,5) +
                                (r.needs_return && r.return_time
                                    ? " - "+r.return_time.slice(0,5)
                                    : " (One way)")
                            : r.schedule_type === "rotating"
                                ? "Rotating roster"
                                : "Shift work",
                        path:"M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20"
                    },
                    {
                        label:"Travel days",
                        value:(r.operating_days || [])
                            .map(d=>days[d-1]).join(", "),
                        path:"M4 5h16v16H4zM8 2v6M16 2v6M4 10h16M8 14h2M14 14h2M8 17h2"
                    }
                ].map(item=>(
                    <div key={item.label}
                        className="flex items-start gap-3">

                        <div className="rx-surface shrink-0 rounded-xl"
                            style={{
                                width:34,height:34,
    background:transportIconColors[item.label]?.background || "#e9edf5",
    boxShadow:"4px 4px 9px #b9c2d080,-4px -4px 9px #ffffff90",
                                display:"grid",placeItems:"center",
                                color:transportIconColors[item.label]?.color || "#368c91"
                            }}>
                            <svg width="18" height="18"
                                viewBox="0 0 24 24"
                                fill="none" stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round">
                                <path d={item.path}/>
                            </svg>
                        </div>

                        <div className="min-w-0">
                            <div className="text-[11px]"
                                style={{fontWeight:700}}>
                                {item.label}
                            </div>
                            <div className="mt-1 text-[12px] font-normal opacity-80">
                                {item.value}
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {r.request_status === "awaiting_offers" && (
<div className="mt-5 flex items-center justify-between border-t border-gray-400/20 pt-3">
                <div className="flex items-center gap-2">
                    <svg width="18" height="18" viewBox="0 0 24 24"
                        fill="none" stroke="#368c91" strokeWidth="1.6">
                        <path d="M3 3h18v14H9l-6 4zM7 8h10M7 12h7"/>
                    </svg>
                    <span className="text-[12px] font-semibold">
                        Driver offers
                    </span>
                </div>

                <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium" style={{color:"#53658e"}}>
                        {r.offer_count} {r.offer_count === 1 ? "offer" : "offers"}
                    </span>
                    <span
                        role="status"
                        aria-label={r.offer_count + " driver offers"}
                        title={r.offer_count + " driver offers"}
                        className="relative flex h-10 w-10 items-center justify-center rounded-full"
                        style={{
                            background:"linear-gradient(145deg,#f2f5fb,#e0e6f0)",
                            boxShadow:"5px 5px 10px #bdc6d580,-5px -5px 10px #ffffff",
                            color:"#53658e"
                        }}
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24"
                            fill="none" stroke="currentColor"
                            strokeWidth="1.7" strokeLinecap="round"
                            strokeLinejoin="round">
                            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/>
                            <path d="M10 21h4"/>
                        </svg>
                        {r.offer_count > 0 && (
                            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
                                style={{
                                    background:"linear-gradient(135deg,#ff6846,#d94e70)",
                                    boxShadow:"2px 2px 5px #bd667080"
                                }}>
                                {r.offer_count > 99 ? "99+" : r.offer_count}
                            </span>
                        )}
                    </span>
                </div>
            </div>
)}

            {r.request_status === "awaiting_offers" && (
        <div className="mt-3">
            <button
                type="button"
                aria-expanded={expandedRequest === r.id}
                onClick={()=>setExpandedRequest(
                    expandedRequest === r.id ? null : r.id
                )}
                className="rx-surface flex w-full items-center justify-between rounded-xl px-4 py-3 text-[12px] font-medium"
                style={{
                    background:"linear-gradient(135deg,#f6f7fc,#dce2ef)",
                    color:"#52658e",
                    boxShadow:"5px 5px 11px #b9c2d080,-5px -5px 11px #ffffff90"
                }}>
                <span>
                    {expandedRequest === r.id
                        ? "Hide driver offers"
                        : "View driver offers"}
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" strokeWidth="1.8"
                    style={{
                        transform:expandedRequest === r.id
                            ? "rotate(180deg)" : "rotate(0deg)"
                    }}>
                    <path d="m6 9 6 6 6-6"/>
                </svg>
            </button>

            {expandedRequest === r.id && (
                <MonthlyTransportOffers
                    apiUrl={apiUrl}
                    requestId={r.id}
                    onAccepted={()=>{
                        setExpandedRequest(null);
                        void load();
                    }}
                />
            )}
        </div>
    )}

    {r.request_status === "pending_approval" &&
                <div className="mt-3 flex items-center gap-2 rounded-xl p-3"
                    style={{background:"rgba(54,140,145,0.10)"}}>
                    <span style={{color:"#368c91"}}>i</span>
                    <span className="text-[11px] opacity-80">
                        Your request is awaiting RouteX approval.
                    </span>
                </div>
            }

            {r.request_status === "awaiting_offers" &&
                <div className="mt-3 rounded-xl p-3 text-[11px]"
                    style={{background:"rgba(54,140,145,0.10)"}}>
                    Your request is available to eligible drivers.
                </div>
            }
        </div>
    <div className="px-4 pb-4">
    {["confirmed", "active"].includes(r.request_status) && (
  <div className="mt-3 flex items-start gap-3 rounded-2xl p-4"
    style={{
      background:"linear-gradient(145deg,#edf2fa,#dce4f2)",
      color:"#53658e",
      boxShadow:"4px 4px 9px #b9c2d080,-4px -4px 9px #ffffff90"
    }}>
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/60">
      <svg width="20" height="20" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.7"
        strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l2-4a8.5 8.5 0 1 1 15-4.5Z"/>
        <path d="M9 11h7m-7 4h4"/>
      </svg>
    </span>
    <div>
      <p className="text-[13px] font-semibold">
        What happens next?
      </p>
      <p className="mt-1 text-[12px] leading-relaxed">
        Your RouteX driver will contact you directly to confirm your
        monthly transport arrangements, pickup location and travel times.
      </p>
    </div>
  </div>
)}
  </div></article>
))}
        </section>
    );
}
