"use client";
import { useEffect, useRef, useState } from "react";
import { API_URL } from "../lib/api";
import RouteXCapacityLabel from "./RouteXCapacityLabel";
import type { RouteXStop } from "./RouteXStopSelector";

type FareOffer = { id: number; driver_id: number; driver_name?: string | null; driver_profile_image?: string | null; offered_fare: number; response: string; status: string; loyalty_discount?: number; passenger_amount?: number; giveaway_reward_id?: string | null; giveaway_discount?: number };
type FareRequest = {
  minimum_offer_fare?: number | string | null;
  pickup_allowance_max?: number | string | null;
  scheduled_pickup_at?: string | null; matching_opens_at?: string | null;
  pickup_address?: string;
  dropoff_address?: string;
  intermediate_stops?: Array<{
    stop_order: number;
    address: string;
    area?: string | null;
    lat: number;
    lng: number;
    arrived_at?: string | null;
    departed_at?: string | null;
  }>;
 pickup_lat?: number | string; pickup_lng?: number | string; passenger_count?: number | null; ride_category?: "normal" | "xl"; id: number; status: string; expires_at: string; passenger_offer: number; suggested_fare: number; offers: FareOffer[]; loyalty_discount?: number; expected_loyalty_discount?: number | string | null; expected_giveaway_reward_id?: string | null; expected_giveaway_discount?: number | string | null; booking_id?: number | string | null };
const headers = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
const MIN_OFFER = 20;
const MAX_OFFER = 10000;
const OFFER_STEP = 5;
const XL_MIN_OFFER = 100;

const minimumOffer = (category?: string | null, stored?: number | string | null) =>
  Math.max(category === "xl" ? XL_MIN_OFFER : MIN_OFFER, Number(stored) || 0);

const clampOffer = (value: number, minimum = MIN_OFFER) =>
  Math.min(MAX_OFFER, Math.max(minimum, Math.round(value / OFFER_STEP) * OFFER_STEP));

export function PassengerRegionalOffers({ scheduledPickupAt, stops, passengerCount, suggestedFare, minimumOfferFare = 0, pickupAllowanceMax = 0, loyaltyDiscount = 0, quoteToken, pickupAddress, dropoffAddress, pickupLat, pickupLng }: { scheduledPickupAt?: string; stops?: RouteXStop[]; passengerCount?: number; suggestedFare: number; minimumOfferFare?: number; pickupAllowanceMax?: number; loyaltyDiscount?: number; quoteToken: string; pickupAddress: string; dropoffAddress: string; pickupLat: number; pickupLng: number }) {
  const initialMinimum = minimumOffer(Number(passengerCount) >= 5 ? "xl" : "normal", minimumOfferFare);
  const [approvedAllowance, setApprovedAllowance] = useState(0);
  useEffect(() => { setApprovedAllowance(0); }, [quoteToken]);
  const approvedCap = Math.min(approvedAllowance, pickupAllowanceMax);
  const [amount, setAmount] = useState(() => clampOffer(Number.isFinite(suggestedFare) ? suggestedFare : initialMinimum, initialMinimum));
  const [request, setRequest] = useState<FareRequest | null>(null);
  const [giveaway, setGiveaway] = useState<{
    id: string;
    amount: number;
    expires: string;
  } | null>(null);
  const activeMinimum = request?.status === "open"
    ? minimumOffer(request.ride_category, request.minimum_offer_fare)
    : initialMinimum;
  const trackedRequestId = useRef<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingOfferId, setConfirmingOfferId] = useState<number | null>(null);
  const [confirmedBookingId, setConfirmedBookingId] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [nearbyDrivers, setNearbyDrivers] = useState<any[]>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [revising, setRevising] = useState(false);
  const token = () => { try { return JSON.parse(localStorage.getItem("passenger") || "null")?.token || ""; } catch { return ""; } };

  useEffect(() => {
    if (request?.status === "open") {
      setAmount(clampOffer(Number(request.passenger_offer), activeMinimum));
      return;
    }

    setAmount(clampOffer(
      Number.isFinite(suggestedFare) ? suggestedFare : activeMinimum, activeMinimum
    ));
  }, [suggestedFare, request?.id, request?.status, request?.passenger_offer, activeMinimum]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const t = token(); if (!t) return;
      try {
        const r = await fetch(`${API_URL}/regional-fare-requests/mine?supports_giveaway=1&supports_scheduled_offers=1`, { headers: headers(t), cache: "no-store" });
        if (!r.ok) return;
        const data = await r.json();
        if (active && Array.isArray(data)) {
          const openRequest = data.find(
            (x: FareRequest) =>
              x.status === "open" &&
              new Date(x.expires_at).getTime() > Date.now()
          ) || null;

          const trackedId = trackedRequestId.current;

          if (trackedId !== null) {
            const confirmed = data.find(
              (x: FareRequest) =>
                Number(x.id) === trackedId &&
                x.status === "confirmed"
            );

            const bookingId = Number(confirmed?.booking_id);

            if (
              confirmed &&
              Number.isSafeInteger(bookingId) &&
              bookingId > 0
            ) {
              active = false;
              setConfirmedBookingId(bookingId);
              window.location.href =
                `/passenger-portal?booking=${bookingId}`;
              return;
            }
          }

          if (openRequest) {
            trackedRequestId.current = Number(openRequest.id);
          }

          setRequest(openRequest);
        }
      } catch { /* retry on next poll */ }
    };
    void refresh();
    const pollTimer = window.setInterval(() => { void refresh(); }, 3000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; window.clearInterval(pollTimer); window.clearInterval(clockTimer); };
  }, []);

  useEffect(() => {
    let active = true;
    let pending = false;

    const refreshReward = async () => {
      const t = token();
      if (!t || pending) return;
      pending = true;

      try {
        const response = await fetch(`${API_URL}/giveaway/rewards`, {
          headers: headers(t),
          cache: "no-store"
        });

        if (!response.ok) {
          if (active) setGiveaway(null);
          return;
        }

        const data = await response.json();
        const rewards = Array.isArray(data.rewards) ? data.rewards : [];

        const reward = rewards
          .filter((r: any) =>
            r.status === "available" &&
            (r.reward_id ?? r.id) != null &&
            Number(r.reward_amount) > 0 &&
            new Date(r.expires_at).getTime() > Date.now()
          )
          .sort((a: any, b: any) =>
            new Date(a.expires_at).getTime() -
            new Date(b.expires_at).getTime()
          )[0];

        if (active) {
          setGiveaway(reward ? {
            id: String(reward.reward_id ?? reward.id),
            amount: Number(reward.reward_amount),
            expires: reward.expires_at
          } : null);
        }
      } catch {
        if (active) setGiveaway(null);
      } finally {
        pending = false;
      }
    };

    void refreshReward();
    const timer = window.setInterval(refreshReward, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const expectedGiveaway =
    giveaway && new Date(giveaway.expires).getTime() > Math.max(now, new Date(request?.scheduled_pickup_at || scheduledPickupAt || 0).getTime())
      ? Math.min(amount, giveaway.amount)
      : 0;

  const giveawayPayload = {
    supports_giveaway: true,
    expected_giveaway_reward_id:
      expectedGiveaway > 0 ? giveaway?.id : null,
    expected_giveaway_discount: expectedGiveaway
  };

  const availableLoyalty = expectedGiveaway > 0
    ? 0
    : Number(request?.loyalty_discount ?? loyaltyDiscount);
  const expectedDiscount = Number.isFinite(availableLoyalty) &&
    availableLoyalty > 0 && availableLoyalty <= amount
    ? availableLoyalty : 0;

  const giveawayUnchanged =
    String(request?.expected_giveaway_reward_id ?? "") ===
      String(giveawayPayload.expected_giveaway_reward_id ?? "") &&
    Number(request?.expected_giveaway_discount ?? 0) === expectedGiveaway;

  const searching = Boolean(request?.status === "open" && new Date(request.expires_at).getTime() > now);
  const activeCapacity = request?.passenger_count ?? null;
  const activePickupLat = Number(request?.pickup_lat ?? pickupLat);
  const activePickupLng = Number(request?.pickup_lng ?? pickupLng);

  const secondsLeft = searching && request ? Math.max(0, Math.ceil((new Date(request.expires_at).getTime() - now) / 1000)) : 0;
  useEffect(() => {
    if (!searching) return;

    let alive = true;
    let pending = false;
    const controller = new AbortController();

    setOnlineCount(0);
    setNearbyDrivers([]);

    const update = async () => {
      if (!alive || pending) return;
      pending = true;

      try {
        const params = new URLSearchParams({
          pickup_lat: String(activePickupLat),
          pickup_lng: String(activePickupLng),
        });

        if (activeCapacity !== null) {
          params.set("passenger_count", String(activeCapacity));
        }

        const nearby = await fetch(
          `${API_URL}/available-drivers?${params.toString()}`,
          { cache: "no-store", signal: controller.signal }
        );

        if (!nearby.ok) throw new Error("Availability check failed");

        const data = await nearby.json();
        if (!alive) return;

        const drivers = Array.isArray(data) ? data : [];
        setNearbyDrivers(drivers);

        if (activeCapacity !== null) {
          setOnlineCount(drivers.length);
        } else {
          const online = await fetch(
            `${API_URL}/online-drivers`,
            { cache: "no-store", signal: controller.signal }
          );

          if (online.ok) {
            const total = await online.json();
            if (alive) setOnlineCount(Number(total.total) || 0);
          }
        }
      } catch {
        if (alive) {
          setNearbyDrivers([]);
          setOnlineCount(0);
        }
      } finally {
        pending = false;
      }
    };

    if (
      Number.isFinite(activePickupLat) &&
      Number.isFinite(activePickupLng)
    ) {
      void update();
    }

    const timer = window.setInterval(update, 5000);

    return () => {
      alive = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [searching, activePickupLat, activePickupLng, activeCapacity, request?.id]);

  async function cancelOffer() {
    if (!request || cancelling) return;
    const t = token(); if (!t) { setError("Please sign in again."); return; }
    setCancelling(true); setError("");
    try {
      const response = await fetch(`${API_URL}/regional-fare-requests/${request.id}/cancel`, { method: "POST", headers: headers(t) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to cancel fare request.");
      trackedRequestId.current = null;
      setRequest(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to cancel fare request."); }
    finally { setCancelling(false); }
  }

  async function submit() {
    if (!quoteToken) {
      setError("Wait for your fare quote before submitting an offer.");
      return;
    }
    setError("");
    if (!Number.isFinite(amount) || amount < activeMinimum || amount > MAX_OFFER) {
      setError(`Choose an offer between R${activeMinimum} and R10,000.`); return;
    }
    const t = token(); if (!t) { setError("Please sign in again."); return; }
    setBusy(true);
    try {
      const r = await fetch(`${API_URL}/regional-fare-requests`, {
        method: "POST", headers: headers(t),
        body: JSON.stringify({ fare_quote_token: quoteToken, ...(stops?.length ? { stops } : {}), ...(passengerCount !== undefined ? { passenger_count: passengerCount } : {}), pickup_address: pickupAddress, dropoff_address: dropoffAddress, passenger_offer: amount, pickup_allowance_max: approvedCap, expected_loyalty_discount: expectedDiscount, ...giveawayPayload }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not submit offer.");
      trackedRequestId.current = Number(data.id);
      setRequest({ ...data, offers: [] });
      setAmount(Number(data.passenger_offer));
    } catch (e) { setError(e instanceof Error ? e.message : "Request failed."); }
    finally { setBusy(false); }
  }

  async function reviseOffer() {
    if (!request || revising || cancelling || confirmingOfferId !== null) return;
    if (!Number.isFinite(amount) || amount < activeMinimum || amount > MAX_OFFER) {
      setError(`Choose an offer between R${activeMinimum} and R10,000.`);
      return;
    }
    if (amount === Number(request.passenger_offer) && request.expected_loyalty_discount != null && Number(request.expected_loyalty_discount) === expectedDiscount && giveawayUnchanged) { setError('Choose a different fare first.'); return; }
    const t=token(); if (!t) { setError('Please sign in again.'); return; }
    setRevising(true);setError('');
    try {
      const r=await fetch(`${API_URL}/regional-fare-requests/${request.id}/revise`, {
        method:'POST',headers:headers(t),body:JSON.stringify({passenger_offer:amount,pickup_allowance_max:Number(request.pickup_allowance_max || 0),expected_loyalty_discount:expectedDiscount,...giveawayPayload})
      });
      const data=await r.json();if (!r.ok) throw new Error(data.error || 'Unable to revise offer.');
      setRequest(old=>old?{...old,...data,passenger_offer:Number(data.passenger_offer),offers:data.fare_changed === false ? old.offers : []}:old);
    } catch(e) {setError(e instanceof Error?e.message:'Unable to revise offer.');}
    finally {setRevising(false);}
  }

  async function confirmOffer(offer: FareOffer) {
    const offerId = offer.id;
    if (!request || confirmingOfferId !== null) return;
    const t = token();
    if (!t) { setError("Please sign in again."); return; }
    setError("");
    setConfirmingOfferId(offerId);
    try {
      const r = await fetch(`${API_URL}/regional-fare-requests/${request.id}/confirm`, {
        method: "POST", headers: headers(t), body: JSON.stringify({ offer_id: offerId, expected_fare: Number(offer.offered_fare), supports_giveaway: true,
          expected_giveaway_reward_id: offer.giveaway_reward_id ?? null,
          expected_giveaway_discount: Number(offer.giveaway_discount || 0),
          expected_loyalty_discount: Number(offer.giveaway_discount || 0) > 0
            ? 0 : Number(offer.loyalty_discount || 0) }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Unable to confirm booking.");
      setConfirmedBookingId(Number(data.booking.id));
       window.location.href = `/passenger-portal?booking=${Number(data.booking.id)}`;
      setRequest(old => old ? { ...old, status: "confirmed" } : old);
    } catch (e) { setError(e instanceof Error ? e.message : "Booking confirmation failed."); }
    finally { setConfirmingOfferId(null); }
  }

  const rejectDriverOffer = async (offerId: number) => {
    if (!request || confirmingOfferId !== null || cancelling) return;

    try {
      setError("");

      const savedPassenger = JSON.parse(
        localStorage.getItem("passenger") || "null"
      );

      const token = savedPassenger?.token;

      if (!token) throw new Error("Please sign in again.");

      const response = await fetch(
        `${API_URL}/regional-fare-requests/${request.id}/offers/${offerId}/reject`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Unable to reject offer.");
      }

      setRequest((previous) =>
        previous
          ? {
              ...previous,
              offers: previous.offers.map((offer) =>
                offer.id === offerId
                  ? { ...offer, status: "passenger_rejected" }
                  : offer
              ),
            }
          : previous
      );

    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to reject offer."
      );
    }
  };


  // Compact scheduled fare offer layout
  if (searching && request) {
    const matchingPending =
      Boolean(request.matching_opens_at) &&
      new Date(request.matching_opens_at!).getTime() > now;

    const formatDate = (value: string) =>
      new Date(value).toLocaleString("en-ZA", {
        timeZone: "Africa/Johannesburg",
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit"
      });

    const responses = (request.offers || []).filter(
      o => o.status === "active" &&
        (o.response === "accept" || o.response === "counter")
    );

    const raised = "rounded-[22px] bg-[#e9edf5] shadow-[8px_8px_18px_#c4cdda,-8px_-8px_18px_#ffffff] dark:bg-[#29364b] dark:shadow-[5px_5px_12px_#151d2c,-4px_-4px_10px_#35445c]";

    const control = "flex h-10 items-center justify-center rounded-xl bg-[#edf1f7] text-lg font-bold shadow-[3px_3px_7px_#cbd3df,-3px_-3px_7px_#ffffff] disabled:opacity-40 dark:bg-[#35445c] dark:shadow-none";

    return (
      <div className="fixed inset-0 z-[90] overflow-y-auto bg-[#e9edf5] text-[#263750] dark:bg-[#10141e] dark:text-white">
        <div className="mx-auto w-full max-w-md space-y-3 px-4 pb-6 pt-5">

{request.scheduled_pickup_at && (<>
          {/* Compact header */}
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#263750] text-white shadow-md">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-6 w-6">
                <rect x="3" y="5" width="18" height="16" rx="3" />
                <path d="M7 3v4M17 3v4M3 10h18M8 15h3M14 15h3" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold">Scheduled ride</h2>
              <p className="text-xs opacity-70">
                {formatDate(request.scheduled_pickup_at!)}
              </p>
            </div>
            <span className="rounded-full bg-gradient-to-br from-[#ff805d] to-[#e95432] px-3 py-1.5 text-[10px] font-bold text-white shadow-[3px_4px_8px_#c4b6b2]">
              {matchingPending ? "Pending" : "Matching"}
            </span>
          </div>


</>)}
          {/* Animated matching status */}
          <div className="flex flex-col items-center px-2 pb-4 pt-3 text-center">

            <div className="relative flex h-16 w-16 items-center justify-center">
              {!matchingPending && (
                <>
                  <span className="absolute h-16 w-16 animate-ping rounded-full bg-[#ed704d]/25" />
                  <span className="absolute h-14 w-14 animate-pulse rounded-full bg-[#ed704d]/20" />
                </>
              )}

              <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#ff805d] to-[#e95432] text-white shadow-[5px_6px_12px_#c4b6b2]">

                {matchingPending ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-6 w-6">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                ) : (
                  <span className="h-4 w-4 rounded-full border-[3px] border-white" />
                )}

              </span>
            </div>

            <h2 className="mt-3 text-[21px] font-bold tracking-tight">
              {matchingPending
                ? "Scheduled fare offer"
                : "Finding your driver..."}
            </h2>

            <p className="mt-2 max-w-[300px] text-xs leading-relaxed text-[#657184] dark:text-white/70">
              {matchingPending && request.matching_opens_at
                ? `Matching opens ${formatDate(request.matching_opens_at)}`
                : "Drivers can accept your offer or send a counteroffer."}
            </p>

          </div>

          {!request.scheduled_pickup_at && (
            <div className="flex items-center justify-between gap-2 px-2 pb-1">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-green-700 dark:text-green-400">
                <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
                {onlineCount} drivers online
              </span>
              <span className="rounded-xl bg-[#263750] px-3 py-2 text-xs font-bold tabular-nums text-white shadow-md">
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2,"0")} remaining
              </span>
            </div>
          )}

          {/* Raised trip card */}
          <div className={`${raised} p-4`}>
            <div className="flex items-center gap-3">
              <span className="h-3 w-3 shrink-0 rounded-full border-2 border-[#263750] dark:border-white" />
              <p className="break-words text-sm font-medium">
                {request.pickup_address}
              </p>
            </div>

            {(request.intermediate_stops || [])
              .slice()
              .sort((a,b) => a.stop_order-b.stop_order)
              .map(stop => (
                <div key={stop.stop_order} className="mt-3 flex items-center gap-3">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#ed704d] text-[9px] text-white">
                    {stop.stop_order}
                  </span>
                  <p className="break-words text-sm">{stop.address}</p>
                </div>
              ))}

            <div className="my-1 ml-[5px] h-3 border-l border-dashed border-[#ed704d]" />

            <div className="flex items-center gap-3">
              <span className="h-3 w-3 shrink-0 rounded-[3px] bg-[#e95432]" />
              <p className="break-words text-sm font-medium">
                {request.dropoff_address}
              </p>
            </div>

            {activeCapacity !== null && (
              <p className="mt-3 text-[11px] opacity-70">
                {request.ride_category === "xl" ? "RouteX XL" : "RouteX Normal"}
                {" | "}{activeCapacity} {activeCapacity === 1 ? "passenger" : "passengers"}
              </p>
            )}

            <details className="mt-3 border-t border-[#cbd3df]/70 pt-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                <div>
                  <p className="text-[10px] opacity-60">Your fare offer</p>
                  <p className="text-[10px]">Maximum automatic fare R{Number(request.passenger_offer) + Number(request.pickup_allowance_max || 0)}</p>
                  <p className="text-2xl font-bold text-[#e95432]">
                    R{Number(request.passenger_offer).toFixed(2)}
                  </p>
                </div>
                <span className="rounded-xl bg-[#e9edf5] px-3 py-2.5 text-xs font-bold shadow-[3px_3px_7px_#cbd3df,-3px_-3px_7px_#ffffff] dark:bg-[#35445c] dark:shadow-none">
                  Adjust fare
                </span>
              </summary>

              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-[44px_1fr_44px] items-center gap-2">
                  <button type="button"
                    aria-label="Decrease fare by R5"
                    disabled={revising || amount <= activeMinimum}
                    onClick={() => setAmount(v => Math.max(activeMinimum,v-5))}
                    className={control}>
                    -
                  </button>
                  <p className="flex h-12 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#405674] to-[#202e43] text-xl font-bold text-white tabular-nums shadow-[5px_5px_10px_#b5c0d0,-4px_-4px_9px_#ffffff] dark:shadow-none">
                    R{amount.toFixed(2)}
                  </p>
                  <button type="button"
                    aria-label="Increase fare by R5"
                    disabled={revising || amount >= MAX_OFFER}
                    onClick={() => setAmount(v => Math.min(MAX_OFFER,v+5))}
                    className={control}>
                    +
                  </button>
                </div>

                <button type="button"
                  onClick={reviseOffer}
                  disabled={revising || cancelling || confirmingOfferId !== null ||
                    (amount === Number(request.passenger_offer) &&
                    Number(request.expected_loyalty_discount ?? 0) === expectedDiscount &&
                    request.expected_loyalty_discount != null && giveawayUnchanged)}
                  className="w-full rounded-xl bg-[#e95432] px-3 py-3 text-xs font-bold text-white shadow-md disabled:opacity-40">
                  {revising ? "Updating..." : "Confirm updated fare"}
                  {" | "}Maximum automatic payment R{Math.max(0,amount-(expectedGiveaway || expectedDiscount)) + Number(request.pickup_allowance_max || 0)}
                </button>

                {(expectedGiveaway > 0 || expectedDiscount > 0) && (
                  <p className="text-xs font-semibold text-green-700 dark:text-green-300">
                    {expectedGiveaway > 0
                      ? `R${expectedGiveaway} Lucky Friday reward`
                      : `R${expectedDiscount} loyalty available`}
                  </p>
                )}

                <p className="text-[10px] opacity-60">
                  Changing your fare replaces previous driver offers.
                </p>
              </div>
            </details>
          </div>

          {!request.scheduled_pickup_at && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between px-1">
                <p className="text-xs font-bold">Nearby drivers</p>
                <span className="text-[10px] opacity-60">
                  {onlineCount} online
                </span>
              </div>

              {nearbyDrivers.length > 0 ? (
                <div className="grid grid-cols-3 gap-3">
                  {nearbyDrivers.slice(0,3).map((driver:any) => {
    const reply = responses.find(o => String(o.driver_id) === String(driver.id));
    return (
                    <div key={driver.id}
                      className={`${raised} flex min-w-0 flex-col items-center px-2 py-3 text-center ${reply ? "ring-2 ring-[#e95432]" : ""}`}>

                      <div className="relative">
                        <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-[#263750] text-sm font-bold text-white shadow-md">
                          {driver.profile_image ? (
                            <img
                              src={driver.profile_image}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (driver.first_name?.[0] || "D")}
                        </div>
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-green-500" />
                      </div>

                      <p className="mt-2 w-full truncate text-[11px] font-bold">
                        {driver.first_name || driver.full_name || "RouteX driver"}
                      </p>

                      <p className="mt-0.5 text-[10px] opacity-60">
                        {driver.distance_km != null
                          ? `${driver.distance_km} km`
                          : "Online"}
                      </p>
{reply && (
  <span className="mt-2 rounded-lg bg-[#263750] px-2 py-1.5 text-[10px] font-bold text-white shadow-md">
    {reply.response === "accept" ? "Accepted" : "Offered"} R{Number(reply.offered_fare)}
  </span>
)}
</div>
);
})}
                </div>
              ) : (
                <p className="px-1 text-[11px] opacity-60">
                  Checking nearby drivers...
                </p>
              )}
            </div>
          )}

          {/* Driver responses */}
          <div className="flex items-center justify-between px-1 pt-1">
            <p className="text-xs font-bold">Driver responses</p>
            <span className="text-xs opacity-60">
              {responses.length} {responses.length === 1 ? "response" : "responses"}
            </span>
          </div>

          {responses.length === 0 && (
            <p className="px-1 text-[11px] opacity-60">
              No driver responses yet.
            </p>
          )}

          {responses.map(o => (
            <div key={o.id} className={`${raised} p-3`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#263750] text-xs font-bold text-white shadow-[3px_3px_7px_#bfc9d8,-3px_-3px_7px_#ffffff] dark:shadow-none">
    {o.driver_profile_image ? (
      <img src={o.driver_profile_image} alt="" className="h-full w-full object-cover" />
    ) : (
      o.driver_name?.trim()?.[0] || "D"
    )}
  </div>
  <div className="min-w-0">
    <p className="text-xs font-bold">
      {o.driver_name?.trim() || `Driver #${o.driver_id}`}
    </p>
    <p className="mt-0.5 text-[10px] font-medium text-[#e95432]">
      {o.response === "accept" ? "Accepted your fare" : "Sent a counteroffer"}
    </p>
  </div>
</div>
                </div>
                <p className="text-xl font-bold text-[#e95432]">
                  R{Number(o.offered_fare).toFixed(2)}
                </p>
              </div>

              {Number(o.giveaway_discount || o.loyalty_discount || 0) > 0 && (
                <p className="mt-2 text-[11px] font-semibold text-green-700 dark:text-green-300">
                  {Number(o.giveaway_discount || 0) > 0
                    ? `R${Number(o.giveaway_discount)} Lucky Friday reward`
                    : `R${Number(o.loyalty_discount)} loyalty applied`}
                </p>
              )}

              <div className="mt-3 flex gap-2">
                <button type="button"
                  disabled={confirmingOfferId !== null || cancelling || revising}
                  onClick={() => confirmOffer(o)}
                  className="flex-1 rounded-[15px] bg-gradient-to-br from-[#405674] via-[#293d58] to-[#202e43] px-3 py-3 text-xs font-bold text-white shadow-[6px_6px_12px_#b4bfce,-5px_-5px_11px_#ffffff,inset_1px_1px_2px_#62758f] transition active:scale-95 disabled:opacity-40 dark:shadow-[5px_5px_10px_#10141e]">
                  {confirmingOfferId === o.id
                    ? "Confirming..."
                    : `Accept | Pay R${Math.max(0,Number(o.offered_fare)-Number(o.giveaway_discount || o.loyalty_discount || 0))}`}
                </button>

                {o.response === "counter" && (
                  <button type="button"
                    onClick={() => rejectDriverOffer(o.id)}
                    disabled={confirmingOfferId !== null || cancelling || revising}
                    className="rounded-[15px] bg-gradient-to-br from-[#ff805d] to-[#e95432] px-4 py-3 text-xs font-bold text-white shadow-[5px_5px_10px_#c8b5b0,-5px_-5px_10px_#ffffff,inset_1px_1px_2px_#ffab91] transition active:scale-95 disabled:opacity-40 dark:shadow-[5px_5px_10px_#10141e]">
                    Reject
                  </button>
                )}
              </div>
            </div>
          ))}

          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
              {error}
            </p>
          )}

          <button type="button"
            disabled={cancelling || confirmingOfferId !== null || revising}
            onClick={cancelOffer}
            className="w-full rounded-[16px] bg-[#e9edf5] py-3 text-xs font-bold text-[#e95432] shadow-[6px_6px_14px_#c4cdda,-6px_-6px_14px_#ffffff] disabled:opacity-40 dark:bg-[#29364b] dark:shadow-none">
            {cancelling ? "Cancelling..." : request.scheduled_pickup_at ? "Cancel scheduled ride" : "Cancel fare request"}
          </button>

        </div>
      </div>
    );
  }

  if (searching && request) return (
    <div className="fixed inset-0 z-[90] overflow-y-auto bg-[#edf0f6] text-[#202c40] dark:bg-[#10141e] dark:text-white">
      <div className={`mx-auto min-h-screen w-full max-w-md bg-[#e9edf5] dark:bg-[#202736] ${request.scheduled_pickup_at ? "px-3 pb-5 pt-4" : "px-5 pb-10 pt-7"}`}>

        <div className="flex flex-col items-center text-center">
          <div className={request.scheduled_pickup_at ? "hidden" : "relative flex h-16 w-16 items-center justify-center"}>
            <span className="absolute h-16 w-16 animate-ping rounded-full bg-[#ed704d]/15" />
            <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-[#ed704d] shadow-lg"><span className="h-4 w-4 rounded-full border-[3px] border-white" /></span>
          </div>
          <h2 className={request.scheduled_pickup_at ? "mt-1 text-lg font-bold" : "mt-5 text-[23px] font-semibold"}>{request.scheduled_pickup_at ? "Scheduled fare offer" : "Finding your driver..."}</h2>

          {activeCapacity !== null && (
            <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#ff754d]/10 px-3 py-1.5 text-xs font-semibold text-[#ff754d]">
              <span>
                {request.ride_category === "xl" ? "RouteX XL" : "RouteX Normal"}
              </span>
              <span>·</span>
              <span>
                {activeCapacity} {activeCapacity === 1 ? "passenger" : "passengers"}
              </span>
            </div>
          )}
          <p className="mt-2 text-xs text-[#6c7280] dark:text-white/70">{request.scheduled_pickup_at ? "Drivers can accept your fare or send a counteroffer once matching opens." : "Your fare offer is being sent to nearby RouteX drivers."}</p>
        </div>
        <div className="mt-3 rounded-[20px] bg-[#e9edf5] p-3 shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:bg-[#24262e] dark:shadow-none">
          <div className="flex items-center justify-between"><span className="text-[9px] font-bold uppercase tracking-widest text-[#e95432]">Your trip</span>{!request.scheduled_pickup_at && (<span className="text-[9px] text-[#6c7280] dark:text-white/70"><span className="mr-2 inline-block h-2 w-2 rounded-full bg-green-500" />{onlineCount} online</span>)}</div>
          <div className="mt-3 rounded-[14px] p-3 shadow-[inset_3px_3px_7px_rgba(0,0,0,0.10),inset_-3px_-3px_7px_rgba(255,255,255,0.9)] dark:bg-[#263244] dark:shadow-none">
            <div className="flex items-start gap-3"><span className="mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-[#263750] dark:border-white" /><div className="min-w-0"><p className="break-words text-sm font-medium">{request.pickup_address || "Loading pickup..."}</p><p className="mt-1 text-[8px] uppercase tracking-widest opacity-60">Pickup</p></div></div>
            {(Array.isArray(request.intermediate_stops)
              ? [...request.intermediate_stops].sort(
                  (a, b) => a.stop_order - b.stop_order
                )
              : []).map(stop => (
                <div key={stop.stop_order}>
                  <div className="ml-[5px] my-2 h-4 border-l border-dashed border-[#ed704d]/60" />
                  <div className="flex items-start gap-3">
                    <span className="-ml-[3px] flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full bg-[#ed704d] text-[10px] font-bold text-white">
                      {stop.stop_order}
                    </span>
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium">
                        {stop.address}
                      </p>
                      <p className="mt-1 text-[8px] uppercase tracking-widest opacity-60">
                        Stop {stop.stop_order}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            <div className="ml-[5px] my-2 h-6 w-px bg-[#e95432]/50" />
            <div className="flex items-start gap-3"><span className="mt-1 h-3 w-3 shrink-0 rounded-[3px] bg-[#e95432]" /><div className="min-w-0"><p className="break-words text-sm font-medium">{request.dropoff_address || "Loading destination..."}</p><p className="mt-1 text-[8px] uppercase tracking-widest opacity-60">Destination</p></div></div>
          </div>
          <p className="mt-3 px-1 text-[10px] leading-relaxed text-[#657184] dark:text-white/60">
            {request.scheduled_pickup_at && (
  <span className="mb-2 block text-xs font-bold text-[#e95432]">
    Scheduled pickup: {new Date(request.scheduled_pickup_at).toLocaleString("en-ZA", {
      timeZone: "Africa/Johannesburg",
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    })}
  </span>
)}
Your submitted route is fixed. Cancel this offer to change your journey.
          </p>
          <div className="mt-5 flex items-end justify-between"><div><p className="text-[8px] uppercase tracking-widest opacity-60">Your offer</p><p className="mt-1 text-[28px] font-bold text-[#e95432]">R{Number(request.passenger_offer).toFixed(2)}</p></div><div className="text-right"><p className="text-[8px] uppercase tracking-widest opacity-60">Ride type</p><p className="mt-1 text-[10px] font-semibold">{request.scheduled_pickup_at ? "Scheduled Fare Offer" : "Offer Your Fare"}</p></div></div>
          <div className="mt-3 flex items-center justify-between rounded-[14px] bg-[#e1e3e9] px-3 py-3 shadow-[inset_3px_3px_7px_rgba(0,0,0,0.22),6px_6px_12px_rgba(0,0,0,0.08)] dark:bg-[#202126]"><div><p className="text-[9px] font-semibold uppercase tracking-widest"><span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-[#ed704d]" />{request.matching_opens_at && new Date(request.matching_opens_at).getTime() > now ? "Scheduled offer pending" : request.scheduled_pickup_at ? "Awaiting driver offers" : "Finding your driver"}</p><p className="mt-1 text-[9px] opacity-60">{request.matching_opens_at && new Date(request.matching_opens_at).getTime() > now ? `Matching opens ${new Date(request.matching_opens_at).toLocaleString("en-ZA", {timeZone:"Africa/Johannesburg", weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})}` : "Waiting for driver responses"}</p></div><div className={request.scheduled_pickup_at ? "hidden" : "text-right"}><p className="text-[23px] font-bold tabular-nums">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2,"0")}</p></div></div>
          {!request.scheduled_pickup_at && (<><p className="mb-2 mt-5 text-[9px] font-bold uppercase tracking-widest opacity-60">Available nearby</p>
          {nearbyDrivers.length ? nearbyDrivers.slice(0,3).map((driver:any) => <div key={driver.id} className="mb-2 flex items-center gap-3 rounded-[16px] p-3 shadow-[5px_5px_12px_#c8d0dc,-5px_-5px_12px_#ffffff] dark:bg-[#263244] dark:shadow-none"><div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-[#e95432]">{driver.profile_image ? <img src={driver.profile_image} alt="" className="h-full w-full object-cover"/> : (driver.first_name?.[0] || "D")}</div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{driver.first_name || driver.full_name || "RouteX driver"}</p><p className="text-[9px] opacity-60">{driver.distance_km != null ? `${driver.distance_km} km away` : "Online"}</p></div><span className="text-[9px] text-[#e95432]">Available</span></div>) : <p className="text-xs opacity-60">Checking nearby drivers...</p>}</>)}
          <details open={request.scheduled_pickup_at ? undefined : true} className="mt-3">
  <summary className={request.scheduled_pickup_at ? "cursor-pointer rounded-xl bg-[#dce3ed] px-4 py-3 text-xs font-bold text-[#263750] dark:bg-[#29364b] dark:text-white" : "hidden"}>
    Adjust fare
  </summary>
<div className="mt-6 rounded-[28px] bg-[#e9edf5] p-4 shadow-[9px_9px_22px_#c5cdda,-9px_-9px_22px_#ffffff] dark:bg-[#242e40] dark:shadow-[8px_8px_18px_#131b29,-8px_-8px_18px_#35445c]">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div><p className="text-[15px] font-bold tracking-tight">Make another offer</p><p className="mt-1 text-[10px] opacity-60">Adjust your fare in R5 steps</p></div>
              <span className="rounded-full bg-[#e9edf5] px-3 py-1.5 text-[9px] font-bold uppercase tracking-wider text-[#e95432] shadow-[3px_3px_8px_#c7cfdb,-3px_-3px_8px_#ffffff] dark:bg-[#29364b] dark:shadow-none">Your price</span>
            </div>
            <div className="grid grid-cols-[58px_minmax(0,1fr)_58px] items-center gap-3">
              <button type="button" aria-label="Decrease revised fare" disabled={revising || amount<=activeMinimum} onClick={()=>setAmount(v=>Math.max(activeMinimum,v-5))} className="flex h-[58px] items-center justify-center rounded-[19px] bg-[#e9edf5] text-[27px] font-semibold text-[#263750] shadow-[6px_6px_13px_#c4cdda,-6px_-6px_13px_#ffffff] transition active:scale-95 active:shadow-[inset_4px_4px_9px_#c4cdda,inset_-4px_-4px_9px_#ffffff] disabled:opacity-40 dark:bg-[#29364b] dark:text-white dark:shadow-[5px_5px_12px_#151d2c,-5px_-5px_12px_#394a64]">−</button>
              <div aria-live="polite" aria-label={`Revised fare R${amount.toFixed(2)}`} className="flex h-[64px] min-w-0 items-center justify-center rounded-[20px] bg-[#e1e6ef] px-1 text-[23px] font-extrabold tracking-tight text-[#263750] tabular-nums shadow-[inset_5px_5px_11px_#c2cad6,inset_-5px_-5px_11px_#ffffff] dark:bg-[#1e293a] dark:text-white dark:shadow-[inset_5px_5px_11px_#111827,inset_-5px_-5px_11px_#35445c]">R{amount.toFixed(2)}</div>
              <button type="button" aria-label="Increase revised fare" disabled={revising || amount>=MAX_OFFER} onClick={()=>setAmount(v=>Math.min(MAX_OFFER,v+5))} className="flex h-[58px] items-center justify-center rounded-[19px] bg-[#e9edf5] text-[27px] font-semibold text-[#263750] shadow-[6px_6px_13px_#c4cdda,-6px_-6px_13px_#ffffff] transition active:scale-95 active:shadow-[inset_4px_4px_9px_#c4cdda,inset_-4px_-4px_9px_#ffffff] disabled:opacity-40 dark:bg-[#29364b] dark:text-white dark:shadow-[5px_5px_12px_#151d2c,-5px_-5px_12px_#394a64]">+</button>
            </div>
            <button type="button"
        onClick={reviseOffer}
        disabled={revising || cancelling || confirmingOfferId !== null || (amount === Number(request.passenger_offer) && Number(request.expected_loyalty_discount ?? 0) === expectedDiscount && request.expected_loyalty_discount != null && giveawayUnchanged)}
        className="mt-5 flex w-full items-center justify-between gap-3 rounded-[18px] bg-gradient-to-br from-[#ff805d] to-[#e95432] px-4 py-3.5 text-left font-bold text-white shadow-[5px_6px_14px_rgba(216,75,43,0.27),-3px_-3px_10px_rgba(255,255,255,0.75),inset_2px_2px_4px_#ff9b80,inset_-3px_-3px_6px_#c9472b] transition active:scale-[0.98] disabled:opacity-40 dark:shadow-[5px_6px_14px_#121b2a]">
        <span>
          <span className="block text-[12px]">
            {revising ? "Updating..." : amount === Number(request.passenger_offer) ? "Confirm updated price" : "Send revised fare"}
          </span>
          {(expectedGiveaway > 0 || expectedDiscount > 0) && (
            <span className="mt-1 block text-[10px]">
              {expectedGiveaway > 0 ? `R${expectedGiveaway} Lucky Friday reward` : `R${expectedDiscount} loyalty available`}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-[9px]">You pay</span>
          <span className="text-[20px]">R{Math.max(0, amount - (expectedGiveaway || expectedDiscount)) + (request?.status === "open" ? Number(request.pickup_allowance_max || 0) : approvedCap)}</span>
        </span>
      </button>
            <p className="mt-3 px-1 text-[10px] leading-relaxed text-[#657184] dark:text-white/60">Revising your fare replaces previous driver offers. Drivers can respond again. Your offer expiry does not change.</p>
          </div>

</details>
<div className="mt-3 rounded-[16px] bg-[#e9edf5] p-3 shadow-[8px_8px_18px_#c5cdda,-8px_-8px_18px_#ffffff] dark:bg-[#242e40] dark:shadow-[7px_7px_16px_#131b29,-7px_-7px_16px_#35445c]">
            <div className="mb-3 flex items-center justify-between"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#53637b] dark:text-white/70">Driver responses</p><span className="rounded-full bg-[#e1e6ef] px-2.5 py-1 text-[10px] font-bold text-[#e95432] shadow-[inset_2px_2px_5px_#c3cbd8,inset_-2px_-2px_5px_#ffffff] dark:bg-[#1e293a] dark:shadow-none">{request.offers?.filter(o => o.status === "active" && (o.response === "accept" || o.response === "counter")).length || 0}</span></div>
            {request.offers?.filter(o => o.status === "active" && (o.response === "accept" || o.response === "counter")).length ? request.offers.filter(o => o.status === "active" && (o.response === "accept" || o.response === "counter")).map(o => <div key={o.id} className="mb-3 rounded-[20px] bg-[#e3e8f1] p-3 shadow-[inset_4px_4px_9px_#c5cdd9,inset_-4px_-4px_9px_#ffffff] last:mb-0 dark:bg-[#1e293a] dark:shadow-[inset_4px_4px_9px_#131b29,inset_-4px_-4px_9px_#35445c]"><div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-[11px] font-semibold">{o.driver_name?.trim() || `Driver #${o.driver_id}`}</p><p className="mt-1 text-[10px] opacity-60">{o.response === "accept" ? "Accepted your fare" : "Counteroffer"}</p><p className="mt-2 text-[22px] font-extrabold tabular-nums text-[#263750] dark:text-white">R{Number(o.offered_fare).toFixed(2)}</p></div>
    <div className="flex flex-col gap-2">
      <button type="button"
        disabled={confirmingOfferId !== null || cancelling || revising}
        onClick={() => confirmOffer(o)}
        className="flex min-w-[145px] flex-col items-start gap-1 rounded-[16px] border border-[#52647d]/40 bg-gradient-to-br from-[#354761] via-[#293a53] to-[#202e43] px-3 py-3 text-left text-white shadow-[5px_5px_10px_#aab5c6,-4px_-4px_9px_#ffffff,inset_2px_2px_4px_#53647d,inset_-3px_-3px_6px_#192538] transition active:scale-95 disabled:opacity-50 dark:shadow-[5px_5px_10px_#111722,-4px_-4px_9px_#354052]">
        <span className="text-[11px] font-bold">
          {confirmingOfferId === o.id ? "Confirming..." : "Accept offer"}
        </span>
        {Number(o.giveaway_discount || o.loyalty_discount || 0) > 0 && (
          <span className="flex items-center gap-1 text-[9px] font-bold text-[#69e6a6]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-3.5 w-3.5" aria-hidden="true">
              <rect x="3" y="8" width="18" height="4" rx="1" />
              <path d="M5 12v9h14v-9M12 8v13M12 8C3 8 6 0 12 8M12 8c9 0 6-8 0 0" />
            </svg>
            {Number(o.giveaway_discount || 0) > 0 ? `R${Number(o.giveaway_discount)} Lucky Friday reward` : `R${Number(o.loyalty_discount)} loyalty applied`}
          </span>
        )}
        <span className="flex w-full items-center justify-between gap-2">
          <span>
            <span className="block text-[9px] text-white/70">You pay</span>
            <span className="text-[21px] font-bold">
              R{Math.max(0, Number(o.offered_fare) - Number(o.giveaway_discount || o.loyalty_discount || 0))}
            </span>
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#ff9878] to-[#e95432] shadow-[3px_3px_6px_#182438,inset_1px_1px_2px_#ffb39c]">
            &#8594;
          </span>
        </span>
      </button>
      {o.response === "counter" && (
        <button
          type="button"
          onClick={() => rejectDriverOffer(o.id)}
          disabled={confirmingOfferId !== null || cancelling}
          className="rounded-[14px] border border-[#f15a36] px-3 py-2 text-[11px] font-bold text-[#d64c32] disabled:opacity-50"
        >
          Reject Offer
        </button>
      )}
    </div></div></div>) : <div className="rounded-[18px] bg-[#e2e7f0] px-3 py-3 text-center shadow-[inset_4px_4px_9px_#c5cdd9,inset_-4px_-4px_9px_#ffffff] dark:bg-[#1e293a] dark:shadow-[inset_4px_4px_9px_#131b29,inset_-4px_-4px_9px_#35445c]"><p className="text-[12px] font-medium text-[#66758b] dark:text-white/60">No driver has responded yet.</p><p className="mt-1 text-[10px] text-[#8490a2] dark:text-white/40">New offers will appear here automatically.</p></div>}
          </div>
          {error && <p role="alert" className="mt-4 rounded-[14px] bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
          <button type="button" disabled={cancelling || confirmingOfferId !== null} onClick={cancelOffer} className="mt-6 w-full rounded-[20px] bg-[#e9edf5] px-5 py-4 text-[13px] font-bold text-[#d64c32] shadow-[7px_7px_16px_#c5cdda,-7px_-7px_16px_#ffffff] transition active:scale-[0.98] active:shadow-[inset_4px_4px_9px_#c5cdda,inset_-4px_-4px_9px_#ffffff] disabled:opacity-50 dark:bg-[#29364b] dark:text-[#ff8b74] dark:shadow-[6px_6px_14px_#131b29,-6px_-6px_14px_#35445c]">{cancelling ? "Cancelling..." : "Cancel fare request"}</button>
        </div>
      </div>
    </div>
  );



  if (suggestedFare <= 0 || (!quoteToken && passengerCount === undefined)) return null;

  return <section className="mt-0 rounded-[24px] bg-[#e9edf5] p-3 text-[#202c40] shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:bg-[#242b39] dark:text-white dark:shadow-[7px_7px_18px_rgba(0,0,0,0.07),-7px_-7px_18px_rgba(48,51,61,0.85)]">
    <h3 className="text-sm font-bold">{scheduledPickupAt ? "Schedule your ride" : "Offer your fare"}</h3>
    <p className="mt-1 text-xs">RouteX suggested fare: <strong>R{suggestedFare.toFixed(2)}</strong></p>
    <p className="mt-1 text-xs">Minimum offer: R{activeMinimum}</p>
    {pickupAllowanceMax > 0 && !request && quoteToken && <label className="mt-3 block text-xs">Optional pickup allowance
      <select className="ml-2 rounded-lg p-2 text-slate-900" value={approvedCap} onChange={e => setApprovedAllowance(Number(e.target.value))}>
        {[0,10,20,30,40].filter(v => v <= pickupAllowanceMax).map(v => <option key={v} value={v}>Up to R{v}</option>)}
      </select>
      <span className="mt-1 block">Maximum automatic fare: R{amount + approvedCap}. Counteroffers require separate approval.</span>
    </label>}
    {confirmedBookingId !== null ? <div className="mt-3 rounded-xl bg-white/70 p-4 text-sm">
      <p className="font-bold">Booking confirmed · #{confirmedBookingId}</p>
      <p className="mt-1">Your driver has been assigned. View your booking in the passenger portal.</p>
    </div> : request?.status === "confirmed" ? <div className="mt-3 rounded-xl bg-white/70 p-4 text-sm">
      <p className="font-bold">Booking confirmed</p>
      <p className="mt-1">Your driver has been assigned. View your booking in the passenger portal.</p>
    </div> : request && request.status === "open" && new Date(request.expires_at).getTime() > now ? <div className="mt-3 space-y-2 text-xs">
      <p className="font-semibold">Your offer: R{Number(request.passenger_offer).toFixed(2)} · {request.status === "open" && new Date(request.expires_at).getTime() > now ? "Waiting for drivers" : request.status === "open" ? "Offer expired" : `Status: ${request.status}`}</p>
      <p>{new Date(request.expires_at).getTime() > now ? "Expires" : "Expired"}: {new Date(request.expires_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}</p>
      {request.offers.filter(o => o.status === "active" && (o.response === "accept" || o.response === "counter")).map(o =>
        <div key={o.id} className="rounded-2xl bg-[#e9edf5] p-3 shadow-[inset_3px_3px_7px_#cbd3df,inset_-3px_-3px_7px_#ffffff]">
          <div className="flex items-center justify-between gap-2">
            <div><p className="font-semibold">{o.driver_name?.trim() || `Driver #${o.driver_id}`} · {o.response === "accept" ? "Accepted" : "Counteroffer"}</p>
              <p className="mt-1 text-base font-bold">R{Number(o.offered_fare).toFixed(2)}</p></div>

    <div className="flex flex-col gap-2">
      <button type="button"
        disabled={confirmingOfferId !== null || cancelling || revising}
        onClick={() => confirmOffer(o)}
        className="flex min-w-[145px] flex-col items-start gap-1 rounded-[16px] border border-[#52647d]/40 bg-gradient-to-br from-[#354761] via-[#293a53] to-[#202e43] px-3 py-3 text-left text-white shadow-[5px_5px_10px_#aab5c6,-4px_-4px_9px_#ffffff,inset_2px_2px_4px_#53647d,inset_-3px_-3px_6px_#192538] transition active:scale-95 disabled:opacity-50 dark:shadow-[5px_5px_10px_#111722,-4px_-4px_9px_#354052]">
        <span className="text-[11px] font-bold">
          {confirmingOfferId === o.id ? "Confirming..." : "Accept offer"}
        </span>
        {Number(o.giveaway_discount || o.loyalty_discount || 0) > 0 && (
          <span className="flex items-center gap-1 text-[9px] font-bold text-[#69e6a6]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-3.5 w-3.5" aria-hidden="true">
              <rect x="3" y="8" width="18" height="4" rx="1" />
              <path d="M5 12v9h14v-9M12 8v13M12 8C3 8 6 0 12 8M12 8c9 0 6-8 0 0" />
            </svg>
            {Number(o.giveaway_discount || 0) > 0 ? `R${Number(o.giveaway_discount)} Lucky Friday reward` : `R${Number(o.loyalty_discount)} loyalty applied`}
          </span>
        )}
        <span className="flex w-full items-center justify-between gap-2">
          <span>
            <span className="block text-[9px] text-white/70">You pay</span>
            <span className="text-[21px] font-bold">
              R{Math.max(0, Number(o.offered_fare) - Number(o.giveaway_discount || o.loyalty_discount || 0))}
            </span>
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#ff9878] to-[#e95432] shadow-[3px_3px_6px_#182438,inset_1px_1px_2px_#ffb39c]">
            &#8594;
          </span>
        </span>
      </button>
      {o.response === "counter" && (
        <button
          type="button"
          onClick={() => rejectDriverOffer(o.id)}
          disabled={confirmingOfferId !== null || cancelling}
          className="rounded-[14px] border border-[#f15a36] px-3 py-2 text-[11px] font-bold text-[#d64c32] disabled:opacity-50"
        >
          Reject Offer
        </button>
      )}
    </div>
          </div>
        </div>)}
      <p className="text-slate-600">A trip is booked only after you select a driver and confirmation succeeds.</p>
    </div> : <div className="mt-4 space-y-3">
      {request && <p className="text-xs text-slate-600">Your previous offer has expired or closed. You can submit a new offer below.</p>}
      <div className="grid w-full grid-cols-[42px_minmax(0,1fr)_42px] gap-2">
        <button
          type="button"
          aria-label="Decrease offer by R5"
          disabled={busy || !quoteToken || amount <= activeMinimum}
          onClick={() => setAmount(v => Math.max(activeMinimum, v - OFFER_STEP))}
          className="flex h-12 items-center justify-center rounded-[14px] bg-[#e9edf5] text-[20px] font-bold text-[#202c40] shadow-[5px_5px_9px_#bcc5d3,-5px_-5px_9px_#ffffff] transition active:scale-95 active:shadow-[inset_3px_3px_6px_#bcc5d3,inset_-3px_-3px_6px_#ffffff] disabled:opacity-40 dark:bg-[#242b39] dark:text-white dark:shadow-[4px_4px_10px_rgba(0,0,0,0.09),-4px_-4px_10px_rgba(48,51,61,0.85)]"
        >−</button>
        <div aria-live="polite" aria-label={`Your offer R${amount.toFixed(2)}`} className="flex h-12 min-w-0 items-center justify-center rounded-[13px] bg-[#263750] px-3 text-[20px] font-semibold text-white tabular-nums">
          R{amount.toFixed(2)}
        </div>
        <button
          type="button"
          aria-label="Increase offer by R5"
          disabled={busy || !quoteToken || amount >= MAX_OFFER}
          onClick={() => setAmount(v => Math.min(MAX_OFFER, v + OFFER_STEP))}
          className="flex h-12 items-center justify-center rounded-[14px] bg-[#e9edf5] text-[20px] font-bold text-[#202c40] shadow-[5px_5px_9px_#bcc5d3,-5px_-5px_9px_#ffffff] transition active:scale-95 active:shadow-[inset_3px_3px_6px_#bcc5d3,inset_-3px_-3px_6px_#ffffff] disabled:opacity-40 dark:bg-[#242b39] dark:text-white dark:shadow-[4px_4px_10px_rgba(0,0,0,0.09),-4px_-4px_10px_rgba(48,51,61,0.85)]"
        >+</button>
      </div>
      <button type="button" disabled={busy || !quoteToken} onClick={submit}
        className="flex w-full items-center gap-3 rounded-[17px] border border-[#ff9878]/50 bg-gradient-to-br from-[#ff805d] to-[#e95432] px-4 py-3.5 text-left text-white shadow-[5px_5px_11px_#c5b9b5,-4px_-4px_9px_#ffffff,inset_2px_2px_4px_#ff9b80,inset_-3px_-3px_6px_#c9472b] transition active:scale-[0.98] disabled:opacity-40 dark:shadow-[5px_5px_10px_#151b25]">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold">
            {busy ? (scheduledPickupAt ? "Scheduling..." : "Sending...") : scheduledPickupAt ? `Schedule ride R${amount}` : `Send offer R${amount}`}
          </span>
          {(expectedGiveaway > 0 || expectedDiscount > 0) && (
            <span className="mt-1 flex items-center gap-1.5 text-[10px] font-bold text-white">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4" aria-hidden="true">
                <rect x="3" y="8" width="18" height="4" rx="1" />
                <path d="M5 12v9h14v-9M12 8v13M12 8C3 8 6 0 12 8M12 8c9 0 6-8 0 0" />
              </svg>
              {expectedGiveaway > 0 ? `R${expectedGiveaway} Lucky Friday reward` : `R${expectedDiscount} loyalty available`}
            </span>
          )}
        </span>
        {(expectedGiveaway > 0 || expectedDiscount > 0) && (
          <span className="shrink-0 text-right">
            <span className="block text-[9px] font-medium">You pay</span>
            <span className="text-[21px] font-bold">R{Math.max(0, amount - (expectedGiveaway || expectedDiscount)) + (request?.status === "open" ? Number(request.pickup_allowance_max || 0) : approvedCap)}</span>
          </span>
        )}
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ffffff]/20 text-lg shadow-[2px_2px_5px_#bd452d]">
          &#8594;
        </span>
      </button>
    </div>}
    {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
  </section>;
}

type DriverRequest = {
  minimum_offer_fare?: number | string | null;
  pickup_allowance_max?: number | string | null;
  passenger_name?: string | null;
  passenger_profile_image?: string | null;
  scheduled_pickup_at?: string | null;
  intermediate_stops?: Array<{
    stop_order: number;
    address: string;
    area?: string | null;
    lat: number;
    lng: number;
    arrived_at?: string | null;
    departed_at?: string | null;
  }>;
 passenger_count?: number | null; ride_category?: "normal" | "xl"; id: number; pickup_address: string; dropoff_address: string; suggested_fare: number; passenger_offer: number; expires_at: string; distance_km?: number | null; pickup_distance_km?: number | null; pickup_duration_min?: number | null; trip_duration_min?: number | null; total_distance_km?: number | null; total_duration_min?: number | null; my_response?: string | null; my_fare?: number | null; my_status?: string | null };
export function DriverRegionalOffers({ isAvailable }: { isAvailable: boolean }) {
  const [requests, setRequests] = useState<DriverRequest[]>([]);
  const [counter, setCounter] = useState<Record<number, number>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const hiddenDeclines = useRef(new Set<number>());
  useEffect(() => {
    if (!isAvailable) { setRequests([]); setError(""); return; }
    let active = true;
    let inFlight = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (!active || inFlight) return;
      const token = localStorage.getItem("driverToken");
      if (!token) { setError("Driver session missing. Please sign in again."); return; }
      inFlight = true;
      try {
        const r = await fetch(`${API_URL}/driver/regional-fare-requests?supports_scheduled_offers=1`, {
          headers: headers(token), cache: "no-store", signal: controller.signal,
        });
        if (!r.ok) {
          if (r.status === 401 || r.status === 403) throw new Error("Driver session expired. Please sign in again.");
          throw new Error(`Unable to load fare offers (HTTP ${r.status}).`);
        }
        const data = await r.json();
        if (active) {
          if (Array.isArray(data)) {
            for (const item of data as DriverRequest[]) {
              if (item.my_status === "superseded") hiddenDeclines.current.delete(item.id);
            }
          }
          setRequests(Array.isArray(data) ? data.filter((item: DriverRequest) => item.my_status !== "rejected" && !hiddenDeclines.current.has(item.id)) : []);
          setError("");
        }
      } catch (e) {
        if (active && !controller.signal.aborted) {
          setError(e instanceof Error ? e.message : "Unable to refresh fare offers.");
        }
      } finally { inFlight = false; }
    };
    const onFocus = () => { void refresh(); };
    const onVisibility = () => { if (document.visibilityState === "visible") void refresh(); };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 3000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isAvailable]);
  async function respond(id: number, response: "accept" | "counter" | "decline", passengerOffer: number) {

    const routeRequest = requests.find(r => r.id === id);

    if (!routeRequest) {
      setError("Fare request unavailable. Please refresh.");
      return;
    }

    const routeStops = Array.isArray(routeRequest.intermediate_stops)
      ? [...routeRequest.intermediate_stops].sort(
          (a, b) => a.stop_order - b.stop_order
        )
      : [];

    const acknowledgedStops = routeStops.map(s => ({
      stop_order: Number(s.stop_order),
      address: s.address
    }));

    if (response !== "decline" && routeStops.length > 0) {
      const route = [
        `Pickup: ${routeRequest.pickup_address}`,
        ...routeStops.map(s => `Stop ${s.stop_order}: ${s.address}`),
        `Destination: ${routeRequest.dropoff_address}`
      ].join("\n");

      if (!window.confirm(
        `Confirm the full RouteX journey:\n\n${route}\n\nContinue with your response?`
      )) return;
    }

    setError(""); const token = localStorage.getItem("driverToken"); if (!token) { setError("Sign in again."); return; }
    const fare = response === "counter" ? (counter[id] ?? clampOffer(passengerOffer, minimumOffer(routeRequest.ride_category, routeRequest.minimum_offer_fare))) : passengerOffer;
    if (response === "counter" && (!Number.isFinite(fare) || fare < minimumOffer(routeRequest.ride_category, routeRequest.minimum_offer_fare) || fare > 10000 || Math.round(fare * 100) !== fare * 100)) { setError(`Enter a valid counteroffer (R${minimumOffer(routeRequest.ride_category, routeRequest.minimum_offer_fare)} to R10,000).`); return; }
    setBusy(id);
    try {
      const send = (allowance?: number) => fetch(`${API_URL}/driver/regional-fare-requests/${id}/respond`, { method: "POST", headers: headers(token), body: JSON.stringify({ supports_scheduled_offers: true, response, offered_fare: fare, acknowledged_stops: acknowledgedStops, accepted_pickup_allowance: allowance }) });
      let r = await send();
      let data = await r.json();
      if (r.status === 409 && response === "accept" && data.pickup_allowance != null && data.final_fare != null) {
        const extra = Number(data.pickup_allowance);
        if ([0,10,20,30,40].includes(extra) && extra <= Number(routeRequest.pickup_allowance_max || 0) && Number(data.final_fare) === fare + extra) {
          if (!window.confirm(`Pickup: ${data.pickup_distance_km} km / ${data.pickup_eta_minutes} min.\nPickup allowance: R${extra}\nTotal earnings: R${fare + extra}\nAccept this fare?`)) return;
          r = await send(extra); data = await r.json();
        }
      }
      if (!r.ok) throw Error(data.error || "Unable to respond.");
      if (response === "decline") {
        hiddenDeclines.current.add(id);
        setRequests(old => old.filter(x => x.id !== id));
      } else if (data.auto_confirmed) {
        setRequests(old => old.filter(x => x.id !== id));
      } else {
        setRequests(old => old.map(x => x.id === id ? {
          ...x, my_response: response, my_fare: fare, my_status: "active"
        } : x));
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to respond."); }
    finally { setBusy(null); }
  }
  return <section className="my-4 rounded-[24px] bg-[#e9eef6] p-3 text-[#172334] shadow-[9px_9px_22px_#c8d0dc,-9px_-9px_22px_#ffffff] dark:bg-[#28384d] dark:text-white dark:shadow-[8px_8px_18px_#172334,-8px_-8px_18px_#354a64]">
    <h3 className="text-[16px] font-bold">Fare offers</h3>
    <p className="mt-1 text-xs opacity-70">Review passenger offers and respond with your price.</p>
    {!isAvailable ? <p className="mt-2 text-xs">Go online and set Available to view requests.</p> : requests.length === 0 ? <p className="mt-2 text-xs">No fare offers available right now.</p> : requests.map(r => <div key={r.id} className="mt-5 rounded-[24px] bg-[#e9eef6] p-4 text-xs shadow-[8px_8px_18px_#c5cedb,-8px_-8px_18px_#ffffff] dark:bg-[#28384d] dark:shadow-[7px_7px_16px_#172334,-7px_-7px_16px_#354a64]">
      <div className="mb-4 flex items-center gap-3">
  <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e9eef6] p-1 shadow-[5px_5px_10px_#c5cedb,-5px_-5px_10px_#ffffff] dark:bg-[#28384d] dark:shadow-[5px_5px_10px_#172334,-5px_-5px_10px_#354a64]">
    <span className="absolute text-lg font-extrabold text-[#64748b] dark:text-slate-200">
      {(r.passenger_name || "RouteX Passenger").trim().split(/\s+/).slice(0,2).map(n => n.charAt(0)).join("").toUpperCase()}
    </span>
    {r.passenger_profile_image && (
      <img
        src={r.passenger_profile_image}
        alt={r.passenger_name || "Passenger"}
        className="relative h-full w-full rounded-full object-cover"
        onError={e => { e.currentTarget.style.display = "none"; }}
      />
    )}
  </div>
  <div className="min-w-0 flex-1">
    <p className="text-[15px] font-extrabold leading-tight text-[#203149] dark:text-white">
      {r.passenger_name || "RouteX Passenger"}
    </p>
    <p className="mt-1 text-[11px] font-medium text-[#64748b] dark:text-slate-300">
      RouteX passenger
    </p>
  </div>
</div>

<div className="mb-4 rounded-[20px] bg-[#263750] p-4 text-white shadow-[7px_7px_14px_#bcc6d5,-6px_-6px_14px_#ffffff] dark:shadow-[7px_7px_14px_#172334,-6px_-6px_14px_#354a64]">
  <div className="flex items-start justify-between gap-3">
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-300">
        Passenger offer
      </p>
      <p className="mt-1 text-[32px] font-extrabold leading-none tabular-nums">
        R{Number(r.passenger_offer).toFixed(2)}
      </p>
    </div>
    <div className="max-w-[45%] text-right">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#ff9878]">
        {r.scheduled_pickup_at ? "Scheduled ride" : "Ride now"}
      </p>
      <p className="mt-1 text-[11px] font-semibold text-slate-200">
        {r.scheduled_pickup_at
          ? new Date(r.scheduled_pickup_at).toLocaleString("en-ZA", {
              timeZone: "Africa/Johannesburg",
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false
            })
          : "Immediate pickup"}
      </p>
    </div>
  </div>

  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/15 pt-3">
    <div>
      <p className="text-[10px] font-medium text-slate-300">
        Distance to pickup
      </p>
      <p className="mt-1 text-[21px] font-extrabold tabular-nums">
        {r.pickup_distance_km != null && Number.isFinite(Number(r.pickup_distance_km))
          ? `${Number(r.pickup_distance_km).toFixed(1)} km`
          : "Unavailable"}
      </p>
      <p className="mt-1 text-[11px] text-slate-300">
        {r.pickup_duration_min != null
          ? `${r.pickup_duration_min} min away`
          : "ETA unavailable"}
      </p>
    </div>

    <div className="border-l border-white/15 pl-3">
      <p className="text-[10px] font-medium text-slate-300">
        Passenger journey
      </p>
      <p className="mt-1 text-[21px] font-extrabold tabular-nums">
        {r.distance_km != null && Number.isFinite(Number(r.distance_km))
          ? `${Number(r.distance_km).toFixed(1)} km`
          : "Unavailable"}
      </p>
      <p className="mt-1 text-[11px] text-slate-300">
        {r.trip_duration_min != null
          ? `${r.trip_duration_min} min drive`
          : "ETA unavailable"}
      </p>
    </div>
  </div>
</div>
<div className="space-y-3">
  <div>
    <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider opacity-70"><span className="h-2.5 w-2.5 rounded-full bg-[#16a34a]" />Pickup</p>
    <p className="font-semibold">{r.pickup_address}</p>

  </div>

  {Array.isArray(r.intermediate_stops) &&
    [...r.intermediate_stops]
      .sort((a, b) => a.stop_order - b.stop_order)
      .map(stop => (
        <div key={stop.stop_order} className="flex items-center gap-3">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ed704d] text-[10px] font-bold text-white">
            {stop.stop_order}
          </span>
          <div>
            <p className="text-[9px] font-bold uppercase tracking-wider opacity-60">
              Stop {stop.stop_order}
            </p>
            <p className="font-semibold">{stop.address}</p>
          </div>
        </div>
      ))}

  <div>
    <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider opacity-70"><span className="h-2.5 w-2.5 rounded-full bg-[#ff6846]" />Destination</p>
    <p className="font-semibold">{r.dropoff_address}</p>
  </div>
</div>
      <RouteXCapacityLabel ride={r} />
      <div className="mt-3 rounded-[16px] bg-[#e9eef6] px-3 py-3 shadow-[5px_5px_10px_#c5cedb,-5px_-5px_10px_#ffffff] dark:bg-[#28384d] dark:shadow-[5px_5px_10px_#172334,-5px_-5px_10px_#354a64]">
  <div className="flex items-center justify-between gap-2">
    <span className="text-[11px] font-semibold opacity-70">
      Total driving distance
    </span>
    <span className="text-[15px] font-extrabold tabular-nums">
      {r.total_distance_km != null
        ? `${Number(r.total_distance_km).toFixed(1)} km`
        : "Unavailable"}
    </span>
  </div>
  <div className="mt-1 flex items-center justify-between gap-2">
    <span className="text-[10px] opacity-70">
      Estimated driving time
    </span>
    <span className="text-[11px] font-bold">
      {r.total_duration_min != null
        ? `${r.total_duration_min} min`
        : "Unavailable"}
    </span>
  </div>
  {r.scheduled_pickup_at && (
    <p className="mt-2 text-[10px] opacity-60">
      Pickup estimate based on your current location.
    </p>
  )}
</div>


      {r.my_status === "active" ? <p className="mt-3 rounded-xl bg-white/60 p-3 font-semibold dark:bg-[#34465e]">Your {r.my_response === "counter" ? "counteroffer" : "accepted fare"}: R{Number(r.my_fare).toFixed(2)} · Awaiting passenger decision</p> : r.my_status === "passenger_rejected"
  ? <div role="alert" className="mt-3 flex items-start gap-3 rounded-[16px] border-l-[4px] border-[#e95432] bg-[#e9edf5] px-4 py-3 shadow-[6px_6px_12px_#bfc9d8,-5px_-5px_12px_#ffffff] dark:bg-[#29364b] dark:shadow-[5px_5px_10px_#151d2c]">

  <div className="relative mt-1 flex h-8 w-8 shrink-0 items-center justify-center">
    <span className="absolute h-8 w-8 animate-ping rounded-full bg-[#e95432]/30 motion-reduce:animate-none" />
    <span className="relative flex h-6 w-6 items-center justify-center rounded-full bg-[#e95432] text-sm font-bold text-white shadow-md">
      !
    </span>
  </div>

  <div className="min-w-0 flex-1">
    <p className="text-[9px] font-extrabold uppercase tracking-widest text-[#c44529] dark:text-[#ff9878]">
      Action required
    </p>
    <p className="mt-1 text-sm font-extrabold text-[#d64c32] dark:text-[#ff805d]">
      Counteroffer rejected
    </p>
    <p className="mt-1 text-xs font-medium leading-relaxed text-[#263750] dark:text-white/80">
      Accept the passenger's fare, decline, or send another counteroffer.
    </p>
  </div>

</div>
  : r.my_status === "rejected" ? <p className="mt-3 text-xs opacity-70">You declined this offer. Waiting for any revised fare.</p> : null}
      {!r.my_status || r.my_status === "superseded" || r.my_status === "passenger_rejected" ? <><div className="mt-4 grid grid-cols-[2fr_1fr] gap-3">
        <button
  disabled={busy === r.id}
  onClick={() => respond(r.id, "accept", Number(r.passenger_offer))}
  className="
    rounded-xl
    bg-[#16a34a]
    px-3 py-2
    font-semibold
    text-white
    shadow-[4px_4px_9px_#c8d0dc,-4px_-4px_9px_#ffffff]
    transition-all duration-200
    hover:bg-[#15803d]
    active:scale-95
    active:shadow-inner
    disabled:opacity-50
    dark:bg-[#15803d]
    dark:text-white
    dark:shadow-[4px_4px_9px_#172334,-4px_-4px_9px_#354a64]
    dark:hover:bg-[#166534]
  "
>
  Accept R{Number(r.passenger_offer).toFixed(0)}
</button>
        <button disabled={busy === r.id} onClick={() => respond(r.id, "decline", Number(r.passenger_offer))} className="rounded-xl bg-[#e9eef6] px-3 py-2 font-semibold text-[#59677d] shadow-[4px_4px_9px_#c8d0dc,-4px_-4px_9px_#ffffff] transition active:shadow-inner disabled:opacity-50 dark:bg-[#34465e] dark:text-white dark:shadow-[4px_4px_9px_#172334,-4px_-4px_9px_#354a64]">Decline</button>
      </div>
      <p className="mb-1 mt-3 text-[10px] font-bold uppercase tracking-[0.12em] text-[#59677d] dark:text-white/70">Your counteroffer</p>
      <div className="grid w-full grid-cols-[42px_minmax(0,1fr)_42px] gap-2">
        <button type="button" aria-label="Decrease counteroffer by R5" disabled={busy === r.id || (counter[r.id] ?? clampOffer(Number(r.passenger_offer), minimumOffer(r.ride_category, r.minimum_offer_fare))) <= minimumOffer(r.ride_category, r.minimum_offer_fare)} onClick={() => setCounter(old => ({ ...old, [r.id]: Math.max(minimumOffer(r.ride_category, r.minimum_offer_fare), (old[r.id] ?? clampOffer(Number(r.passenger_offer), minimumOffer(r.ride_category, r.minimum_offer_fare))) - OFFER_STEP) }))} className="h-11 rounded-[14px] bg-[#e9eef6] text-xl font-bold text-[#263750] shadow-[4px_4px_9px_#c8d0dc,-4px_-4px_9px_#ffffff] active:shadow-inner disabled:opacity-40 dark:bg-[#34465e] dark:text-white dark:shadow-[4px_4px_9px_#172334,-4px_-4px_9px_#354a64]">−</button>
        <div className="flex h-11 items-center justify-center rounded-[14px] bg-[#e9eef6] text-xl font-extrabold tabular-nums text-[#203149] shadow-[5px_5px_10px_#c5cedb,-5px_-5px_10px_#ffffff] dark:bg-[#28384d] dark:text-white dark:shadow-[5px_5px_10px_#172334,-5px_-5px_10px_#354a64]">R{(counter[r.id] ?? clampOffer(Number(r.passenger_offer), minimumOffer(r.ride_category, r.minimum_offer_fare))).toFixed(2)}</div>
        <button type="button" aria-label="Increase counteroffer by R5" disabled={busy === r.id || (counter[r.id] ?? clampOffer(Number(r.passenger_offer), minimumOffer(r.ride_category, r.minimum_offer_fare))) >= MAX_OFFER} onClick={() => setCounter(old => ({ ...old, [r.id]: Math.min(MAX_OFFER, (old[r.id] ?? clampOffer(Number(r.passenger_offer), minimumOffer(r.ride_category, r.minimum_offer_fare))) + OFFER_STEP) }))} className="h-11 rounded-[14px] bg-[#e9eef6] text-xl font-bold text-[#263750] shadow-[4px_4px_9px_#c8d0dc,-4px_-4px_9px_#ffffff] active:shadow-inner disabled:opacity-40 dark:bg-[#34465e] dark:text-white dark:shadow-[4px_4px_9px_#172334,-4px_-4px_9px_#354a64]">+</button>
      </div>
      <div className="mt-2">
        <button disabled={busy === r.id} onClick={() => respond(r.id, "counter", counter[r.id] ?? clampOffer(Number(r.passenger_offer), minimumOffer(r.ride_category, r.minimum_offer_fare)))} className="w-full rounded-[14px] bg-[#ff6846] px-3 py-2.5 font-semibold text-white shadow-[5px_5px_11px_#c5cedb,-5px_-5px_11px_#ffffff] dark:shadow-[5px_5px_11px_#172334,-5px_-5px_11px_#354a64] transition active:scale-[.99] disabled:opacity-50">Send counteroffer</button>
      </div></> : null}
    </div>)}
    {error && <p role="alert" className="mt-2 text-xs text-red-500">{error}</p>}
  </section>;
}
