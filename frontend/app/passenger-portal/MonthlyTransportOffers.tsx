"use client";

import { useEffect, useState } from "react";

type Offer = {
    id: string;
    interest_id: string;
    driver_name: string;
    driver_photo: string | null;
    vehicle_type: string | null;
    vehicle_color: string | null;
    monthly_fare: string;
    driver_message: string | null;
    offer_version: string;
    start_date: string;
};

export default function MonthlyTransportOffers({
    apiUrl,
    requestId,
    onAccepted
}: {
    apiUrl: string;
    requestId: number;
    onAccepted: () => void;
}) {
    const [offers,setOffers] = useState<Offer[]>([]);
    const [loading,setLoading] = useState(true);
    const [error,setError] = useState("");
    const [selected,setSelected] = useState<Offer|null>(null);
    const [consent,setConsent] = useState(false);
    const [busy,setBusy] = useState(false);

    function token(){
        const p = JSON.parse(
            localStorage.getItem("passenger") || "null"
        );
        if(!p?.token) throw new Error("Please log in again.");
        return p.token;
    }

    async function load(){
        setLoading(true);
        setError("");

        try {
            const response = await fetch(
                apiUrl + "/passenger/monthly-transport/offers",
                {
                    headers:{Authorization:"Bearer "+token()},
                    cache:"no-store"
                }
            );

            const data = await response.json();

            if(!response.ok)
                throw new Error(data.error || "Unable to load offers.");

            setOffers((data.offers || []).filter(
                (o:Offer)=>String(o.interest_id)===String(requestId)
            ));

        } catch(e){
            setError(e instanceof Error ? e.message : "Unable to load offers.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(()=>{void load();},[apiUrl,requestId]);

    async function accept(){
        if(!selected || !consent || busy) return;

        setBusy(true);
        setError("");

        try {
            const response = await fetch(
                apiUrl + "/passenger/monthly-transport/offers/" +
                selected.id + "/accept",
                {
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json",
                        Authorization:"Bearer "+token()
                    },
                    body:JSON.stringify({
                        agreed_monthly_fare:selected.monthly_fare,
                        start_date:selected.start_date,
                        offer_version:selected.offer_version,
                        customer_confirmed:true,
                        contact_sharing_consented:true
                    })
                }
            );

            const data = await response.json();

            if(!response.ok)
                throw new Error(data.error || "Unable to accept offer.");

            setSelected(null);
            setOffers([]);
            setConsent(false);
            onAccepted();

        } catch(e){
            setError(e instanceof Error ? e.message : "Unable to accept offer.");
        } finally {
            setBusy(false);
        }
    }

    function money(value:string){
        return "R"+Number(value).toLocaleString("en-ZA",{
            maximumFractionDigits:2
        });
    }

    return (
        <section className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold">
                    Available driver offers
                </span>
                <button type="button"
                    disabled={busy}
                    onClick={load}
                    className="rx-surface rounded-lg px-3 py-2 text-[10px]">
                    Refresh
                </button>
            </div>

            {loading &&
                <p className="text-[12px] opacity-70">Loading offers...</p>}

            {error &&
                <p role="alert" className="text-[12px] text-red-500">
                    {error}
                </p>}

            {!loading && !error && offers.length===0 &&
                <p className="text-[12px] opacity-70">
                    No eligible driver offers yet.
                </p>}

            {!loading && offers.map(o=>(
                <article key={o.id}
                    className="rx-surface overflow-hidden rounded-2xl"
                    style={{padding:0}}>

                    <div className="flex items-center gap-3 p-4"
                        style={{
                            background:"linear-gradient(125deg,#233653,#53658e 45%,#8d779e 80%,#bd7d88)",
                            color:"white"
                        }}>

                        <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full"
                            style={{
                                background:"linear-gradient(145deg,#ffffff44,#ffffff15)",
                                boxShadow:"3px 3px 8px #17223b44"
                            }}>
                            {o.driver_photo
                                ? <img src={o.driver_photo}
                                    alt=""
                                    className="h-full w-full object-cover"/>
                                : <span className="text-[16px]">
                                    {o.driver_name.charAt(0)}
                                  </span>}
                        </div>

                        <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-medium">
                                {o.driver_name}
                            </div>
                            <div className="mt-1 text-[10px] opacity-80">
                                {[o.vehicle_color,o.vehicle_type]
                                    .filter(Boolean).join(" ") || "RouteX driver"}
                            </div>
                        </div>

                        <div className="text-right">
                            <div className="text-[20px] font-medium">
                                {money(o.monthly_fare)}
                            </div>
                            <div className="text-[10px] opacity-80">
                                per month
                            </div>
                        </div>
                    </div>

                    <div className="space-y-3 p-4">
                        <div className="flex items-center gap-3">
                            <div className="rx-surface grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                                style={{
                                    background:"var(--rx-monthly-button-bg)",
                                    color:"var(--rx-monthly-purple)"
                                }}>
                                <svg width="18" height="18"
                                    viewBox="0 0 24 24" fill="none"
                                    stroke="currentColor" strokeWidth="1.6">
                                    <rect x="3" y="5" width="18" height="16" rx="3"/>
                                    <path d="M8 2v6M16 2v6M3 10h18"/>
                                </svg>
                            </div>
                            <div>
                                <div className="text-[11px] font-bold">
                                    Start date
                                </div>
                                <div className="text-[12px] opacity-80">
                                    {o.start_date}
                                </div>
                            </div>
                        </div>

                        {o.driver_message &&
                            <div className="rounded-xl p-3 text-[11px]"
                                style={{
                                    background:"linear-gradient(110deg,#7769a522,#53658e0d)"
                                }}>
                                {o.driver_message}
                            </div>}

                        <button type="button"
                            disabled={busy}
                            onClick={()=>{
                                setSelected(o);
                                setConsent(false);
                                setError("");
                            }}
                            className="w-full rounded-xl p-3 text-[12px] font-medium text-white"
                            style={{
                                background:"linear-gradient(115deg,#344766,#7769a5)",
                                boxShadow:"4px 4px 10px #53658e33"
                            }}>
                            Accept offer
                        </button>
                    </div>
                </article>
            ))}

            {selected &&
                <div className="rx-surface space-y-3 rounded-2xl p-4">
                    <h4 className="text-[15px] font-semibold">
                        Confirm your transport
                    </h4>

                    <p className="text-[13px]">
                        {selected.driver_name} - {money(selected.monthly_fare)} per month.
                        Start date: {selected.start_date}.
                    </p>

                    <p className="text-[12px] opacity-70">
                        Accepting this offer will close the other offers
                        for this request.
                    </p>

                    <label className="flex items-start gap-2 text-[12px]">
                        <input type="checkbox"
                            checked={consent}
                            disabled={busy}
                            onChange={e=>setConsent(e.target.checked)}/>
                        I accept the monthly fare and agree that RouteX
                        may share my contact details with this driver.
                    </label>

                    {error &&
                        <p role="alert" className="text-[12px] text-red-500">
                            {error}
                        </p>}

                    <div className="flex gap-3">
                        <button type="button"
                            disabled={busy}
                            onClick={()=>setSelected(null)}
                            className="rx-surface flex-1 rounded-xl p-3 text-[11px]">
                            Cancel
                        </button>

                        <button type="button"
                            disabled={!consent || busy}
                            onClick={accept}
                            className="flex-1 rounded-xl p-3 text-[12px] text-white disabled:opacity-40"
                            style={{
                                background:"linear-gradient(115deg,#344766,#7769a5)"
                            }}>
                            {busy?"Confirming...":"Confirm offer"}
                        </button>
                    </div>
                </div>
            }
        </section>
    );
}
