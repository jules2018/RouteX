"use client";

import TownConnectChat from "../components/TownConnectChat";
import TownConnectNotifications from "../components/TownConnectNotifications";

import { useState, useEffect, useRef } from "react";
import { API_URL } from "../lib/api";

type DriverRoute = {
  route_id: number;
  status: string;
  origin_town: string;
  destination_town: string;
  route_active: boolean;
  maximum_seats: number;
  vehicle_category: string;
  standard_seat_fare: number | string;
  xl_seat_fare: number | string;
};


const townConnectMorphCSS = `
.tc-raised {
    box-shadow:
        6px 6px 12px #bfc5d0,
        -5px -5px 11px #ffffff !important;
}

.dark .tc-raised {
    box-shadow:
        6px 6px 12px #171b22,
        -5px -5px 11px #414956 !important;
}

button.tc-raised {
    border-radius: 9999px;
    transition: transform 150ms, box-shadow 150ms;
}

button.tc-raised.tc-pressed:active:not(:disabled) {
    transform: scale(0.98);
    box-shadow:
        inset 3px 3px 7px rgba(0,0,0,0.18),
        inset -3px -3px 7px rgba(255,255,255,0.22) !important;
}
`;

const surface = "rounded-[15px] bg-[#e9edf5] p-3 shadow-[4px_4px_8px_#c7cbd4,-2px_-2px_5px_rgba(255,255,255,0.55)] dark:bg-[#292e37] dark:shadow-[5px_5px_12px_#171b22,-5px_-5px_12px_#3b424e]";
const primary = "rounded-full bg-gradient-to-br from-[#ff896e] to-[#e95c3e] px-4 py-3 text-xs font-semibold text-white tc-raised transition-all active:scale-[0.98] tc-pressed disabled:active:scale-100";
const secondary = "rounded-full bg-[#e9edf5] dark:bg-[#292e37] px-3 py-2 text-xs font-semibold tc-raised transition-all active:scale-[0.98] tc-pressed disabled:active:scale-100";
const field = "w-full rounded-[20px] bg-[#e9edf5] dark:bg-[#292e37] px-4 py-2.5 text-sm outline-none shadow-[4px_4px_8px_#c7cbd4,-2px_-2px_5px_rgba(255,255,255,0.55)] dark:shadow-[6px_6px_13px_#171b22,-6px_-6px_13px_#3b424e]";

export default function TownConnectDriver() {
  const [tab, setTab] = useState("departures");

  const [chatPassenger, setChatPassenger] = useState<{
    reservation: any;
    departure: any;
  } | null>(null);
  const [direction, setDirection] = useState("1");
  const [seats, setSeats] = useState(4);
  const [minimum, setMinimum] = useState(3);
  const [selected, setSelected] = useState(false);
  const [departures, setDepartures] = useState<any[]>([]);
  const [reservations, setReservations] = useState<Record<string, any[]>>({});
  const [openDeparture, setOpenDeparture] = useState<string | null>(null);
  const [departuresLoading, setDeparturesLoading] = useState(false);
  const [departuresError, setDeparturesError] = useState("");
  const [routes, setRoutes] = useState<DriverRoute[]>([]);
  const [applicationRoutes, setApplicationRoutes] = useState<DriverRoute[]>([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationBusy, setApplicationBusy] = useState<string | null>(null);
  const [applicationError, setApplicationError] = useState("");
  const applicationLock = useRef(false);
  const [preview, setPreview] = useState(false);
  const [loadingRoutes, setLoadingRoutes] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [luggage, setLuggage] = useState("limited");
  const [privateAllowed, setPrivateAllowed] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const publishingLock = useRef(false);
  const actionLock = useRef(false);
  const [acting, setActing] = useState(false);
  const [confirmation, setConfirmation] = useState<{title:string; message:string; label:string; positive:boolean; run:()=>void} | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (confirmation && dialog && !dialog.open) dialog.showModal();
    else if (!confirmation && dialog?.open) dialog.close();
  }, [confirmation]);

  const [returnFrom, setReturnFrom] = useState<any>(null);
  const [editingDeparture, setEditingDeparture] = useState<any>(null);

  const route = routes.find(r => String(r.route_id) === direction);
  const capacity = Math.min(6, Math.max(0, Number(route?.maximum_seats || 0)));
  const seatFare = Number(route?.vehicle_category === "xl"
    ? route.xl_seat_fare
    : route?.standard_seat_fare || 0);

  useEffect(() => {
    let active = true;
    const localPreview =
      process.env.NODE_ENV === "development" &&
      window.location.hostname === "localhost" &&
      (window.location.pathname.startsWith("/town-connect-driver-preview") ||
       new URLSearchParams(window.location.search).get("townPreview") === "1");

    setPreview(localPreview);

    async function loadRoutes() {
      try {
        let data: DriverRoute[];

        if (localPreview) {
          data = [
            {
              route_id: 1, status: "approved",
              origin_town: "Upington", destination_town: "Kakamas",
              route_active: true, maximum_seats: 4,
              vehicle_category: "standard",
              standard_seat_fare: 200, xl_seat_fare: 150
            },
            {
              route_id: 2, status: "approved",
              origin_town: "Kakamas", destination_town: "Upington",
              route_active: true, maximum_seats: 4,
              vehicle_category: "standard",
              standard_seat_fare: 200, xl_seat_fare: 150
            }
          ];
        } else {
          const token = localStorage.getItem("driverToken");
          if (!token) throw new Error("Please sign in again.");

          const response = await fetch(`${API_URL}/regional-connect/driver/routes`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store"
          });

          const result = await response.json();
          if (!response.ok) {
            throw new Error(result.error || "Town Connect is unavailable.");
          }
          if (!Array.isArray(result)) {
            throw new Error("Invalid route response.");
          }
          data = result;
        }

        if (!active) return;

        const approved = data.filter(r =>
          r.status === "approved" &&
          r.route_active === true &&
          Number(r.maximum_seats) >= 1
        );

        setRoutes(approved);

        if (approved.length) {
          const max = Math.min(6, Number(approved[0].maximum_seats));
          setDirection(String(approved[0].route_id));
          setSeats(max);
          setMinimum(Math.min(3, max));
        } else {
          setError("No approved Town Connect routes are available.");
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Unable to load routes.");
      } finally {
        if (active) setLoadingRoutes(false);
      }
    }

    void loadRoutes();
    return () => { active = false; };
  }, []);

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const earliestDeparture = () =>
    Math.ceil((Date.now() + 60 * 60 * 1000 + 1000) / 300000) * 300000;

  const [departure, setDeparture] = useState(earliestDeparture);


  const changeScheduledDate = (days: number) => {
    setDeparture(current =>
      Math.max(earliestDeparture(), current + days * 86400000)
    );
  };

  const changeScheduledTime = (minutes: number) => {
    setDeparture(current =>
      Math.max(earliestDeparture(), current + minutes * 60000)
    );
  };

  const formattedTravelDate = new Date(departure).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    day: "2-digit",
    month: "short"
  });

  const travelDate = new Date(departure + 7200000).toISOString().slice(0, 10);

  const formatTime = (timestamp: number) =>
    new Date(timestamp).toLocaleTimeString("en-GB", {
      timeZone: "Africa/Johannesburg",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });

  const pickupTime = formatTime(departure);


  const scheduledTimeIsValid = departure > now + 3600000;

  const regionalApi = async (path: string, body?: object) => {
    if (preview) throw new Error("Live requests disabled in preview.");

    const token = localStorage.getItem("driverToken");
    if (!token) throw new Error("Please sign in again.");

    const response = await fetch(`${API_URL}/regional-connect${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to load Town Connect records.");
    }

    return data;
  };

  const [demand, setDemand] = useState<any[]>([]);
  const [demandLoading, setDemandLoading] = useState(false);
  const [demandError, setDemandError] = useState("");

  const loadDemand = async () => {
    if (preview || loadingRoutes || demandLoading) return;

    setDemandLoading(true);
    setDemandError("");

    try {
      const data = await regionalApi("/driver/demand");

      if (!Array.isArray(data)) {
        throw new Error("Invalid travel demand response.");
      }

      setDemand(data);
    } catch (err) {
      setDemand([]);
      setDemandError(
        err instanceof Error
          ? err.message
          : "Unable to load travel demand."
      );
    } finally {
      setDemandLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "demand" && !preview && !loadingRoutes) {
      void loadDemand();
    }
  }, [tab, preview, loadingRoutes]);

  const demandRows = preview ? [
    {
      request_id: 1,
      route_id: 1,
      origin_town: "Upington",
      destination_town: "Kakamas",
      travel_date: new Date(Date.now() + 86400000 + 7200000).toISOString().slice(0,10),
      preferred_departure_time: "07:00",
      requested_seats: 2,
      preferred_category: "any",
      booking_type: "shared",
      luggage_type: "small",
      luggage_count: 2
    },
    {
      request_id: 2,
      route_id: 1,
      origin_town: "Upington",
      destination_town: "Kakamas",
      travel_date: new Date(Date.now() + 86400000 + 7200000).toISOString().slice(0,10),
      preferred_departure_time: "08:30",
      requested_seats: 3,
      preferred_category: "any",
      booking_type: "shared",
      luggage_type: "none",
      luggage_count: 0
    },
    {
      request_id: 3,
      route_id: 2,
      origin_town: "Kakamas",
      destination_town: "Upington",
      travel_date: new Date(Date.now() + 172800000 + 7200000).toISOString().slice(0,10),
      preferred_departure_time: "15:00",
      requested_seats: 5,
      preferred_category: "xl",
      booking_type: "shared",
      luggage_type: "standard",
      luggage_count: 3
    }
  ] : demand;

  const loadDepartures = async () => {
    if (preview || loadingRoutes) return;

    setDeparturesLoading(true);
    setDeparturesError("");

    try {
      const data = await regionalApi("/driver/departures");

      if (!Array.isArray(data)) {
        throw new Error("Invalid departure response.");
      }

      setDepartures(data);
      setReservations({});
      setOpenDeparture(null);
    } catch (e) {
      setDeparturesError(e instanceof Error ? e.message : "Unable to load departures.");
    } finally {
      setDeparturesLoading(false);
    }
  };

  useEffect(() => {
    if (!loadingRoutes && !preview) {
      void loadDepartures();
    }
  }, [loadingRoutes, preview]);

  const viewPassengers = async (id: string) => {
    if (openDeparture === id) {
      setOpenDeparture(null);
      return;
    }

    setOpenDeparture(id);
    setDeparturesError("");

    if (preview) {
      setReservations(current => ({ ...current, [id]: current[id] || [] }));
      return;
    }

    setReservations(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });

    try {
      const data = await regionalApi(`/driver/departures/${id}/reservations`);

      if (!Array.isArray(data)) {
        throw new Error("Invalid reservation response.");
      }

      setReservations(current => ({ ...current, [id]: data }));
    } catch (e) {
      setDeparturesError(e instanceof Error ? e.message : "Unable to load passengers.");
      setOpenDeparture(null);
    }
  };

  const simulateReservations = (d: any) => {
    if (!preview || d.status !== "published" || reservations[String(d.id)]?.length) return;
    const id = String(d.id);
    const count = Math.min(3, Number(d.seats_offered));
    const rows = Array.from({ length: count }, (_, i) => ({
      id: `${id}-${i}`, passenger_name: `Sample passenger ${i + 1}`,
      seat_count: 1, total_fare: Number(d.seat_fare), status: "reserved",
      booking_type: "shared", driver_confirmed_at: null,
      pickup_address: `Sample pickup, ${d.origin_town}`,
      dropoff_address: `Sample destination, ${d.destination_town}`
    }));
    setReservations(current => ({ ...current, [id]: rows }));
    setDepartures(current => current.map(x => String(x.id) === id ? {
      ...x, occupied_seats: count, available_seats: Number(x.seats_offered) - count
    } : x));
    setOpenDeparture(id);
    setNotice("Sample reservations added. No live records changed.");
  };

  const reservationAction = async (d: any, passenger?: any, approved = false) => {
    if (actionLock.current || departuresLoading || new Date(d.departure_at).getTime() <= Date.now()) return;
    const id = String(d.id);
    const rows = reservations[id] || [];
    const active = rows.filter(p => ["reserved", "confirmed"].includes(p.status));
    const below = active.reduce((n, p) => n + Number(p.seat_count), 0) < Number(d.minimum_passengers)
      && !active.some(p => p.booking_type === "private");
    if (passenger) {
      if (!["published", "confirmed"].includes(d.status) || passenger.driver_confirmed_at || !active.some(p => p.id === passenger.id)) return;
    } else {
      if (d.status !== "published" || !active.length || active.some(p => !p.driver_confirmed_at)) return;
      if (below && !approved) {
        setConfirmation({title:"Confirm departure?", message:"Proceed with fewer than the minimum passengers?", label:"Confirm departure", positive:true, run:()=>void reservationAction(d, undefined, true)});
        return;
      }
    }
    actionLock.current = true;
    setActing(true);
    setDeparturesError("");
    setNotice("");
    try {
      if (preview) {
        setReservations(current => ({ ...current, [id]: (current[id] || []).map(p => passenger
          ? p.id === passenger.id ? { ...p, driver_confirmed_at: new Date().toISOString() } : p
          : ["reserved", "confirmed"].includes(p.status) ? { ...p, status: "confirmed" } : p) }));
        if (!passenger) setDepartures(current => current.map(x => String(x.id) === id ? { ...x, status: "confirmed" } : x));
      } else {
        await regionalApi(passenger ? `/driver/reservations/${passenger.id}/confirm` : `/driver/departures/${id}/confirm`, passenger ? {} : { accept_below_minimum: below });
        // The action succeeded even if refreshing subsequently fails.
        try {
          const [nextDepartures, nextReservations] = await Promise.all([
            regionalApi("/driver/departures"), regionalApi(`/driver/departures/${id}/reservations`)
          ]);
          if (!Array.isArray(nextDepartures) || !Array.isArray(nextReservations)) throw new Error("Invalid refresh response");
          setDepartures(nextDepartures);
          setReservations(current => ({ ...current, [id]: nextReservations }));
        } catch {
          setReservations(current => { const next = { ...current }; delete next[id]; return next; });
          setOpenDeparture(null);
          setDeparturesError("Action saved. Refresh departures to see the latest status.");
        }
      }
      setNotice((passenger ? "Passenger accepted." : "Departure confirmed.") + (preview ? " Preview only." : ""));
    } catch (e) {
      setDeparturesError(e instanceof Error ? e.message : "Unable to complete action.");
    } finally {
      actionLock.current = false;
      setActing(false);
    }
  };

  const journeyAction = async (d: any, action: "collect" | "no-show" | "start" | "complete", passenger?: any, approved = false) => {
    if (actionLock.current || publishingLock.current || departuresLoading) return;
    const id = String(d.id);
    const cachedRows = reservations[id];
    if (!cachedRows && (preview || action !== "complete")) return;
    const rows = cachedRows || [];
    const boarding = ["confirmed", "boarding"].includes(d.status);
    const time = new Date(d.departure_at).getTime();
    if (action === "collect" && (!boarding || passenger?.status !== "confirmed" || !passenger.driver_confirmed_at || (!preview && Date.now() < time - 3600000))) return;
    if (action === "no-show" && (!boarding || !["reserved", "confirmed"].includes(passenger?.status) || (!preview && Date.now() < time))) return;
    if (action === "start" && (d.status !== "boarding" || !rows.some(p => p.status === "boarded") || rows.some(p => ["reserved", "confirmed"].includes(p.status)))) return;
    if (action === "complete" && !["in_progress", "arrived"].includes(d.status)) return;
    if (["no-show", "start", "complete"].includes(action) && !approved) {
      setConfirmation({
        title: action === "no-show" ? "Passenger no-show?" : action === "start" ? "Start journey?" : "Complete journey?",
        message: action === "no-show" ? `Confirm that ${passenger?.passenger_name || "this passenger"} has not arrived for the scheduled journey.` : action === "start" ? "Confirm that all collected passengers are ready to depart." : "Confirm that you have reached the destination and completed the journey.",
        label: action === "no-show" ? "Confirm no-show" : action === "start" ? "Start journey" : "Complete journey",
        positive: action !== "no-show",
        run: () => void journeyAction(d, action, passenger, true)
      });
      return;
    }
    actionLock.current = true;
    setActing(true); setNotice(""); setDeparturesError("");
    try {
      if (preview) {
        const nextRows = rows.map(p => passenger && p.id === passenger.id ? {...p, status: action === "collect" ? "boarded" : "no_show"} : action === "complete" && p.status === "boarded" ? {...p, status: "completed"} : p);
        const nextStatus = action === "collect" ? "boarding" : action === "start" ? "in_progress" : action === "complete" ? "completed" : d.status;
        setReservations(current => ({...current, [id]: nextRows}));
        setDepartures(current => current.map(x => String(x.id) === id ? {...x, status: nextStatus, available_seats: 0, occupied_seats: nextRows.filter(p => ["reserved", "confirmed", "boarded", "completed"].includes(p.status)).reduce((n,p) => n + Number(p.seat_count), 0), ...(action === "complete" ? {arrived_at: new Date().toISOString()} : {})} : x));
      } else {
        await regionalApi(passenger ? `/driver/reservations/${passenger.id}/${action}` : `/driver/departures/${id}/${action}`, {});
        try {
          const [ds, rs] = await Promise.all([regionalApi("/driver/departures"), regionalApi(`/driver/departures/${id}/reservations`)]);
          if (!Array.isArray(ds) || !Array.isArray(rs)) throw new Error("Invalid refresh response");
          setDepartures(ds); setReservations(current => ({...current, [id]: rs}));
        } catch {
          setReservations(current => {const next = {...current}; delete next[id]; return next;});
          setOpenDeparture(null); setDeparturesError("Action saved. Refresh departures before continuing.");
        }
      }
      setNotice(({collect:"Passenger collected.", "no-show":"Passenger marked no-show.", start:"Journey started.", complete:"Journey completed."})[action] + (preview ? " Preview only." : ""));
    } catch(e) {setDeparturesError(e instanceof Error ? e.message : "Unable to update journey.");}
    finally {actionLock.current = false; setActing(false);}
  };

  const returnEarliest = (d: any) => Math.ceil(Math.max(earliestDeparture(), new Date(d.arrived_at || d.estimated_arrival_at).getTime() + 1800000) / 300000) * 300000;
  const prepareReturn = (d: any) => {
    if (!d.arrived_at && !d.estimated_arrival_at) {
      setDeparturesError(
        "The outbound arrival estimate is unavailable."
      );
      return;
    }
    const reverse = routes.find(r => r.origin_town === d.destination_town && r.destination_town === d.origin_town);
    if (!reverse) {setDeparturesError("No approved return route."); return;}
    const max = Math.min(6, Number(reverse.maximum_seats));
    setReturnFrom(d); setDirection(String(reverse.route_id)); setSeats(max); setMinimum(Math.min(3,max));
    setDeparture(returnEarliest(d)); setError(""); setNotice(""); setTab("publish");
  };

  const loadApplicationRoutes = async () => {
    setApplicationsLoading(true);
    setApplicationError("");

    try {
      if (preview) {
        setApplicationRoutes(routes);
        return;
      }

      const token = localStorage.getItem("driverToken");
      if (!token) throw new Error("Please sign in again.");

      const response = await fetch(
        `${API_URL}/regional-connect/driver/routes`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store"
        }
      );

      const result = await response.json();

      if (!response.ok || !Array.isArray(result)) {
        throw new Error(result.error || "Unable to load routes.");
      }

      setApplicationRoutes(result);

      setRoutes(result.filter((r: DriverRoute) =>
        r.status === "approved" &&
        r.route_active === true &&
        Number(r.maximum_seats) >= 1
      ));

    } catch (e) {
      setApplicationError(
        e instanceof Error ? e.message : "Unable to load routes."
      );
    } finally {
      setApplicationsLoading(false);
    }
  };

  const applyForRoute = async (r: DriverRoute) => {
    if (applicationLock.current || r.status !== "available" ||
        !r.route_active || preview) return;

    applicationLock.current = true;
    setApplicationBusy(String(r.route_id));
    setApplicationError("");

    try {
      const token = localStorage.getItem("driverToken");
      if (!token) throw new Error("Please sign in again.");

      const response = await fetch(
        `${API_URL}/regional-connect/driver/apply`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ route_id: Number(r.route_id) })
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Application failed.");
      }

      await loadApplicationRoutes();

    } catch (e) {
      setApplicationError(
        e instanceof Error ? e.message : "Application failed."
      );
    } finally {
      applicationLock.current = false;
      setApplicationBusy(null);
    }
  };

  const corridorGroups = Array.from(
    applicationRoutes.reduce((groups, r) => {
      const key = JSON.stringify(
        [r.origin_town, r.destination_town].sort()
      );
      const items = groups.get(key) || [];
      items.push(r);
      groups.set(key, items);
      return groups;
    }, new Map<string, DriverRoute[]>()).values()
  ).map(items => {
    const base = items.find(r => r.origin_town === "Upington")
      || items[0];

    const active = items.length === 2 &&
      items.every(r => r.route_active);

    const blocked = items.find(r =>
      ["rejected", "suspended"].includes(r.status)
    );

    const available = items.find(r => r.status === "available");

    const status = !active ? "inactive"
      : blocked ? blocked.status
      : available ? "available"
      : items.every(r => r.status === "approved") ? "approved"
      : "pending";

    return {
      ...base,
      route_id: available?.route_id ?? base.route_id,
      route_active: active,
      status
    };
  }).sort((x, y) =>
    x.destination_town.localeCompare(y.destination_town)
  );

  const planDemandDeparture = (item: any) => {
    if (publishing || acting || loadingRoutes) return;

    const matchedRoute = routes.find(
      r => String(r.route_id) === String(item.route_id)
    );

    const max = Math.min(
      6,
      Math.max(0, Number(matchedRoute?.maximum_seats || 0))
    );

    if (!matchedRoute || max < 1) {
      setError("You are not approved to publish this route.");
      return;
    }

    const requestedSeats = Number(item.requested_seats);

    if (requestedSeats > max) {
      setError("This request requires a vehicle with more seats.");
      return;
    }

    if (item.preferred_category === "xl" && max < 5) {
      setError("This request requires an XL vehicle.");
      return;
    }

    const date = String(item.travel_date).slice(0, 10);
    const time = item.preferred_departure_time || "08:00";
    const requestedTime = new Date(
      `${date}T${time}:00+02:00`
    ).getTime();

    if (!Number.isFinite(requestedTime)) {
      setError("Invalid requested travel date or time.");
      return;
    }

    const earliest = earliestDeparture();
    const plannedTime = Math.max(
      earliest,
      Math.ceil(requestedTime / 300000) * 300000
    );

    const plannedDate = new Date(plannedTime + 7200000)
      .toISOString().slice(0, 10);

    if (plannedDate !== date) {
      setError("It is too late to publish a departure for this date.");
      return;
    }

    setReturnFrom(null); setEditingDeparture(null);
    setDirection(String(item.route_id));
    setDeparture(plannedTime);
    setSeats(max);
    setMinimum(Math.min(3, max));

    setLuggage(
      item.luggage_type === "standard"
        ? "allowed"
        : item.luggage_type === "small"
          ? "limited"
          : "none"
    );

    setPrivateAllowed(true);
    setError("");

    setNotice(
      plannedTime !== requestedTime
        ? "Departure time adjusted. Review the details before publishing."
        : !item.preferred_departure_time
          ? "Flexible request. Choose a suitable departure time."
          : "Travel request details loaded. Review before publishing."
    );

    setTab("publish");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const activeDepartures = departures.filter(d =>
    ["published", "confirmed", "boarding", "in_progress", "arrived"].includes(d.status)
  );

  const historyDepartures = departures.filter(d =>
    ["completed", "cancelled"].includes(d.status)
  );

  const visibleDepartures =
    tab === "history" ? historyDepartures : activeDepartures;

  const reservedSeats = activeDepartures.reduce(
    (total, d) => total + Number(d.occupied_seats || 0), 0
  );

  const prepareEdit = (d: any) => {
    if (acting || publishing || d.status !== "published" ||
        Number(d.occupied_seats) !== 0) return;

    setReturnFrom(null);
    setEditingDeparture(d);
    setDirection(String(d.route_id));
    setDeparture(new Date(d.departure_at).getTime());
    setSeats(Number(d.seats_offered));
    setMinimum(Number(d.minimum_passengers));
    setLuggage(d.luggage_policy || "limited");
    setPrivateAllowed(Boolean(d.private_booking_allowed));
    setError("");
    setNotice("");
    setTab("publish");
    window.scrollTo({top: 0, behavior: "smooth"});
  };

  const cancelDeparture = async (d: any) => {
    if (actionLock.current || publishingLock.current ||
        departuresLoading) return;

    const options = d.status === "confirmed"
      ? [
          ["vehicle_breakdown", "Vehicle breakdown"],
          ["emergency", "Emergency"]
        ]
      : [
          ["insufficient_passengers", "Insufficient passengers"],
          ["vehicle_breakdown", "Vehicle breakdown"],
          ["emergency", "Emergency"],
          ["other", "Other reason"]
        ];

    const choice = window.prompt(
      "Select cancellation reason:\n\n" +
      options.map((x, i) => `${i + 1}. ${x[1]}`).join("\n")
    );

    if (choice === null) return;

    const selected = options[Number(choice) - 1];

    if (!selected) {
      setDeparturesError("Please select a valid cancellation reason.");
      return;
    }

    const reason = window.prompt(
      "Cancellation reason:", selected[1]
    )?.trim();

    if (!reason) return;

    if (reason.length > 500) {
      setDeparturesError("Cancellation reason is too long.");
      return;
    }

    setConfirmation({
      title: "Cancel departure?",
      message: "This departure will no longer be available. Any affected passengers will be notified.",
      label: "Cancel departure",
      positive: false,
      run: () => {
        void (async () => {
          if (actionLock.current || publishingLock.current) return;

          actionLock.current = true;
          setActing(true);
          setDeparturesError("");
          setNotice("");

          try {
            if (!preview) {
              await regionalApi(
                `/driver/departures/${d.id}/cancel`,
                {category: selected[0], reason}
              );
            }

            setDepartures(current => current.map(x =>
              String(x.id) === String(d.id)
                ? {...x, status: "cancelled", available_seats: 0, occupied_seats: 0}
                : x
            ));

            setReservations(current => ({
              ...current,
              [String(d.id)]: (current[String(d.id)] || []).map(p =>
                ["reserved", "confirmed"].includes(p.status)
                  ? {...p, status: "cancelled"}
                  : p
              )
            }));

            setNotice("Departure cancelled successfully.");

            if (!preview) {
              try {
                await loadDepartures();
              } catch {
                setNotice("Departure cancelled. Refresh to update your list.");
              }
            }
          } catch (e) {
            setDeparturesError(e instanceof Error
              ? e.message : "Unable to cancel departure.");
          } finally {
            actionLock.current = false;
            setActing(false);
          }
        })();
      }
    });
  };

  const publishDeparture = async () => {
    if (publishingLock.current || loadingRoutes || !route) return;

    setError("");
    setNotice("");

    if (departure <= Date.now() + 3600000) {
      setError("Choose a departure more than one hour from now.");
      return;
    }

    if (returnFrom && departure < returnEarliest(returnFrom)) {
      setError("Choose a return time at least 30 minutes after arrival and more than one hour from now."); return;
    }
    if (seats < 1 || seats > capacity || minimum < 1 || minimum > seats) {
      setError("Please check your seat selection.");
      return;
    }

    publishingLock.current = true;
    setPublishing(true);

    try {
      const payload = {
        ...(editingDeparture
          ? {edit_departure_id: editingDeparture.id}
          : {}),
        route_id: Number(route.route_id),
        departure_at: new Date(departure).toISOString(),
        ...(preview ? {
          estimated_arrival_at: new Date(
            departure + 120 * 60000
          ).toISOString()
        } : {}),
        seats_offered: seats,
        minimum_passengers: minimum,
        pickup_point: route.origin_town,
        dropoff_point: route.destination_town,
        private_booking_allowed: privateAllowed && seats === capacity,
        luggage_policy: luggage,
        luggage_notes: ""
      };

      if (preview && editingDeparture) {
        setDepartures(current => current.map(x =>
          String(x.id) === String(editingDeparture.id)
            ? {...x, ...payload,
                origin_town: route.origin_town,
                destination_town: route.destination_town,
                seat_fare: seatFare,
                available_seats: seats}
            : x
        ));
        setEditingDeparture(null);
        setNotice("Preview departure updated.");
        setTab("departures");
        return;
      }

      if (preview) {
        setDepartures(current => [{
          ...payload,
          outbound_departure_id: returnFrom?.id ?? null,
          id: `preview-${Date.now()}`,
          origin_town: route.origin_town,
          destination_town: route.destination_town,
          seat_fare: seatFare,
          occupied_seats: 0,
          available_seats: seats,
          status: "published"
        }, ...current]);

        setReturnFrom(null); setEditingDeparture(null);
        setNotice("Preview successful. No live departure was created.");
        setTab("departures");
        return;
      }

      const token = localStorage.getItem("driverToken");
      if (!token) throw new Error("Please sign in again.");

      const response = await fetch(`${API_URL}/regional-connect/driver/departures${returnFrom ? `/${returnFrom.id}/return` : ""}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to publish departure.");
      }

      setReturnFrom(null); setEditingDeparture(null);
      setNotice(editingDeparture ? "Departure updated successfully." : "Departure published successfully.");
      setTab("departures");
      await loadDepartures();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to publish departure.");
    } finally {
      publishingLock.current = false;
      setPublishing(false);
    }
  };

  const scheduleButton = "flex h-12 items-center justify-center rounded-[20px] bg-[#e9edf5] dark:bg-[#242b39] text-[20px] font-bold text-[#202c40] dark:text-[#f5f6f8] shadow-[4px_4px_8px_#c7cbd4,-2px_-2px_5px_rgba(255,255,255,0.55)] dark:shadow-[4px_4px_10px_#171b22,-4px_-4px_10px_#3b424e] transition active:scale-95";

  return (
    <div className="mx-auto max-w-[420px] space-y-3 pb-8">
      <dialog ref={dialogRef} aria-labelledby="town-confirm-title" aria-describedby="town-confirm-message"
        onCancel={e => { e.preventDefault(); setConfirmation(null); }}
        style={{ position: "fixed", top: "50%", left: "50%", right: "auto", bottom: "auto", margin: 0, transform: "translate(-50%, -50%)", width: "calc(100% - 32px)", maxWidth: 360, maxHeight: "calc(100dvh - 32px)", overflowY: "auto" }}
        className=" rounded-[26px] border-0 bg-[#e9edf5] p-5 text-[#263750] shadow-[8px_8px_24px_rgba(0,0,0,0.28),-3px_-3px_9px_rgba(255,255,255,0.35)] backdrop:bg-[#17263b]/50 dark:bg-[#292e37] dark:text-white">
        {confirmation && <div className="space-y-4 text-center">
          <div className={"mx-auto flex h-12 w-12 items-center justify-center rounded-full " + (confirmation.positive ? "bg-green-100 text-green-700" : "bg-[#f8dcd4] text-[#ef6849]")}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {confirmation.positive ? <path d="m5 12 4 4L19 6"/> : <><circle cx="9" cy="7" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M17 8l5 5m0-5-5 5"/></>}
            </svg>
          </div>
          <h3 id="town-confirm-title" className="text-lg font-bold">{confirmation.title}</h3>
          <p id="town-confirm-message" className="text-sm leading-relaxed opacity-80">{confirmation.message}</p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button type="button" autoFocus className={secondary + " !rounded-full py-3"} onClick={()=>setConfirmation(null)}>Cancel</button>
            <button type="button" disabled={acting || departuresLoading} className={"rounded-full px-3 py-3 text-xs font-semibold text-white tc-raised transition-all active:scale-[0.98] tc-pressed disabled:active:scale-100 disabled:opacity-50 " + (confirmation.positive ? "bg-gradient-to-br from-[#219b50] to-[#126b35]" : "bg-gradient-to-br from-[#ff896e] to-[#e95c3e]")} onClick={()=>{const run=confirmation.run; setConfirmation(null); run();}}>{confirmation.label}</button>
          </div>
        </div>}
      </dialog>


      {chatPassenger && (
  <TownConnectChat
    key={String(chatPassenger.reservation.id)}
    role="driver"
    reservationId={chatPassenger.reservation.id}
    name={chatPassenger.reservation.passenger_name || "Passenger"}
    journey={`${chatPassenger.departure.origin_town} - ${chatPassenger.departure.destination_town} | ${new Date(chatPassenger.departure.departure_at).toLocaleString("en-ZA", {timeZone:"Africa/Johannesburg"})}`}
    preview={preview}
    previewCanSend={["reserved", "confirmed", "boarded"].includes(chatPassenger.reservation.status) && ["published", "confirmed", "boarding", "in_progress", "arrived"].includes(chatPassenger.departure.status)}
    api={regionalApi}
    onClose={() => setChatPassenger(null)}
  />
)}

<style>{townConnectMorphCSS}</style><header className="flex items-center justify-between px-1 py-2">
  <div>
    <h2 className="text-lg font-bold text-[#263750] dark:text-white">
      Town Connect
    </h2>
    <p className="text-[10px] opacity-60">
      Travel between towns
    </p>
  </div>
  <div className="flex items-center gap-3">

  <span className="text-[9px] opacity-60">
    {preview ? "Preview" : "RouteX Mobility"}
  </span>

  <TownConnectNotifications
    role="driver"
    preview={preview}
    api={regionalApi}
    onOpenNotification={async n => {

      if (preview) {

        if (n.notification_type === "new_message") {

          setChatPassenger({
            reservation: {
              id: 99001,
              passenger_name: "Sample passenger",
              status: "reserved"
            },
            departure: {
              origin_town: "Upington",
              destination_town: "Kakamas",
              departure_at: new Date(
                Date.now() + 7200000
              ).toISOString(),
              status: "published"
            }
          });

        } else {
          setTab("departures");
        }

        return;
      }

      if (!n.departure_id) return;

      const departureId = String(n.departure_id);

      const [ds, rs] = await Promise.all([
        regionalApi("/driver/departures"),
        regionalApi(`/driver/departures/${departureId}/reservations`)
      ]);

      if (!Array.isArray(ds) || !Array.isArray(rs)) {
        throw new Error("Unable to load journey details.");
      }

      const departure = ds.find(
        d => String(d.id) === departureId
      );

      if (!departure) {
        throw new Error("Journey could not be found.");
      }

      const passenger = n.reservation_id
        ? rs.find(p =>
            String(p.id) === String(n.reservation_id)
          )
        : null;

      if (n.notification_type === "new_message" && !passenger) {
        throw new Error("Conversation could not be found.");
      }

      setDepartures(ds);

      setReservations(current => ({
        ...current,
        [departureId]: rs
      }));

      setTab(
        ["completed", "cancelled"].includes(departure.status)
          ? "history"
          : "departures"
      );

      setOpenDeparture(departureId);

      if (n.notification_type === "new_message" && passenger) {

        setChatPassenger({
          reservation: passenger,
          departure
        });

      }
    }}
  />

</div>
</header>

<div className="rounded-[20px] bg-[#263750] px-3 py-3 text-white shadow-[4px_4px_9px_#c7cbd4,-2px_-2px_5px_rgba(255,255,255,0.55)] dark:shadow-[4px_4px_9px_#171b22,-3px_-3px_7px_#3b424e]">

  <p className="mb-3 text-[10px] text-white/60">
    Your journey overview
  </p>

  <div className="grid grid-cols-3 divide-x divide-white/15">
    {[
      [String(activeDepartures.length), "Departures"],
      [String(reservedSeats), "Reserved seats"],
      [String(activeDepartures.reduce(
        (sum, d) => sum + Number(d.available_seats || 0), 0
      )), "Available seats"]
    ].map(([value, label]) => (
      <div key={label} className="px-1 text-center">
        <p className="text-xl font-semibold">{value}</p>
        <p className="mt-1 text-[9px] text-white/70">{label}</p>
      </div>
    ))}
  </div>
</div>

<nav className="grid grid-cols-4 border-b border-[#cbd3df] dark:border-[#424b59]">
  <button
    className={"border-b-2 py-3 text-xs font-semibold transition-colors " +
      (tab === "departures"
        ? "border-[#ef6849] text-[#ef6849]"
        : "border-transparent opacity-70")}
    onClick={() => {
      setTab("departures");
      setOpenDeparture(null);
    }}
  >
    Departures
  </button>

  <button
    className={"border-b-2 py-3 text-xs font-semibold transition-colors " +
      (tab === "demand"
        ? "border-[#ef6849] text-[#ef6849]"
        : "border-transparent opacity-70")}
    onClick={() => setTab("demand")}
  >
    Trip Requests
  </button>
  <button
    className={"border-b-2 py-3 text-xs font-semibold transition-colors " +
      (tab === "history"
        ? "border-[#ef6849] text-[#ef6849]"
        : "border-transparent opacity-70")}
    onClick={() => {
      setTab("history");
      setOpenDeparture(null);
    }}
  >
    History
  </button>

  <button
    type="button"
    className={"border-b-2 py-3 text-xs font-semibold transition-colors " +
      (tab === "routes"
        ? "border-[#ef6849] text-[#ef6849]"
        : "border-transparent opacity-70")}
    onClick={() => {
      setTab("routes");
      void loadApplicationRoutes();
    }}
  >
    My Routes
  </button>
</nav>

{tab === "routes" && (
  <section className="space-y-3 py-2">

    <div className="flex items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-bold">My Routes</h2>
        <p className="mt-1 text-xs opacity-70">
          Apply for routes you would like to operate.
        </p>
      </div>

      <button
        type="button"
        disabled={applicationsLoading || !!applicationBusy}
        onClick={() => void loadApplicationRoutes()}
        className="rounded-xl bg-[#e9edf5] px-3 py-2 text-xs font-semibold text-[#ef6849] shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] dark:bg-[#292e37] dark:shadow-none disabled:opacity-40"
      >
        Refresh
      </button>
    </div>

    {applicationError && (
      <p role="alert" className="text-xs text-red-600 dark:text-red-300">
        {applicationError}
      </p>
    )}

    {applicationsLoading && (
      <p className="py-3 text-center text-xs opacity-70">
        Loading routes...
      </p>
    )}

    {!applicationsLoading && !applicationRoutes.length && (
      <p className="py-3 text-center text-xs opacity-70">
        No routes available.
      </p>
    )}

    {!applicationsLoading && corridorGroups.map(r => (
      <div
        key={r.route_id}
        className="rounded-[18px] bg-[#e9edf5] p-3 shadow-[5px_5px_12px_#c7cbd4,-5px_-5px_12px_#ffffff] dark:bg-[#292e37] dark:shadow-[5px_5px_12px_#161a21,-5px_-5px_12px_#3b424e]"
      >
        <div className="flex items-center justify-between gap-3">

          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[#263750] dark:text-white">
              {r.origin_town} &harr; {r.destination_town}
            </p>

            <p className="mt-1 text-xs font-semibold text-[#ef6849]">
              R{Number(
                r.vehicle_category === "xl"
                  ? r.xl_seat_fare
                  : r.standard_seat_fare
              ).toFixed(0)} per seat
            </p>

            <p className="mt-1 text-[10px] opacity-70">
              {!r.route_active
                ? "Route inactive"
                : r.status === "approved"
                  ? "Both directions approved"
                  : r.status === "pending"
                    ? "Awaiting approval"
                    : r.status === "available"
                      ? "Both directions included"
                      : "Contact RouteX support"}
            </p>
          </div>

          {r.route_active && r.status === "available" ? (
            <button
              type="button"
              disabled={!!applicationBusy || preview}
              onClick={() => void applyForRoute(r)}
              className="shrink-0 rounded-[14px] bg-gradient-to-br from-[#ffe0d5] to-[#f4b29d] px-4 py-3 text-xs font-bold text-[#963e29] shadow-[5px_5px_10px_#c7cbd4,-5px_-5px_10px_#ffffff] transition active:scale-95 active:shadow-inner disabled:opacity-40 dark:from-[#f7b49f] dark:to-[#df8b73] dark:shadow-[5px_5px_10px_#161a21,-5px_-5px_10px_#3b424e]"
            >
              {applicationBusy === String(r.route_id)
                ? "Applying..."
                : "Apply"}
            </button>
          ) : (
            <span className={"shrink-0 rounded-[12px] px-3 py-2.5 text-[11px] font-bold capitalize shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] dark:shadow-[4px_4px_9px_#161a21,-4px_-4px_9px_#3b424e] " +
              (r.status === "approved" && r.route_active
                ? "bg-gradient-to-br from-[#36ef83] to-[#13c65b] text-[#064b25]"
                : r.status === "pending"
                  ? "bg-gradient-to-br from-[#ffe6a3] to-[#f9c45d] text-[#855000]"
                  : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200")}>
              {r.route_active ? r.status : "Inactive"}
            </span>
          )}

        </div>
      </div>
    ))}

    <p className="px-1 text-[10px] opacity-70">
      Applications require RouteX approval and applicable operating
      licences. One application covers both directions.
    </p>

  </section>
)}

{tab !== "publish" && tab !== "routes" && (
  <div className="flex justify-end py-1">
    <button
      className="flex items-center gap-2 rounded-full bg-[#ef6849] px-4 py-2.5 text-xs font-semibold text-white shadow-[4px_4px_9px_rgba(0,0,0,0.16)] transition active:scale-95"
      onClick={() => {setReturnFrom(null); setEditingDeparture(null); setDeparture(earliestDeparture()); setTab("publish");}}
    >
      <span className="text-lg leading-none">+</span>
      New departure
    </button>
  </div>
)}

{tab === "publish" && (
  <button
    className="px-1 py-2 text-xs font-semibold text-[#263750] dark:text-white"
    onClick={() => setTab("departures")}
  >
    &larr; Back to departures
  </button>
)}

{(tab === "departures" || tab === "history") && (
        <section className="space-y-3">

          {notice && (
            <p role="status" className="text-xs text-green-700 dark:text-green-300">
              {notice}
            </p>
          )}

          {departuresError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-300">
              {departuresError}
            </p>
          )}

          {!preview && (
            <button
              disabled={departuresLoading || acting}
              className={secondary + " w-full"}
              onClick={() => void loadDepartures()}
            >
              {departuresLoading ? "Loading..." : "Refresh departures"}
            </button>
          )}

          {!departuresLoading && visibleDepartures.length === 0 && (
            <div className={surface + " py-6 text-center"}>
              <p className="text-sm font-semibold">{tab === "history" ? "No previous journeys" : "No active departures"}</p>
              <p className="mt-2 text-xs opacity-70">
                {tab === "history" ? "Completed and cancelled journeys will appear here." : "Publish a departure to get started."}
              </p>
            </div>
          )}

          {visibleDepartures.map(d => {
            const id = String(d.id);
            const occupied = Number(d.occupied_seats || 0);
            const offered = Number(d.seats_offered || 0);
            const passengers = reservations[id];

            const reservedFare = passengers?.filter(p =>
              ["reserved", "confirmed", "boarded", "completed"].includes(p.status)
            ).reduce((sum, p) => sum + Number(p.total_fare || 0), 0);

            return (
              <article key={id} className={surface + " space-y-3"}>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-wider opacity-60">
                    {preview ? "Preview journey" : "Town Connect journey"}
                  </span>

                  <span className="text-[10px] font-semibold text-[#ef6849] capitalize">
                    {d.status === "published"
                      ? "Awaiting confirmation"
                      : String(d.status).replace(/_/g, " ")}
                  </span>
                </div>

                <h3 className="text-lg font-semibold">
                  {d.origin_town} &rarr; {d.destination_town}
                </h3>

                <div className="rounded-[20px] bg-[#e9edf5] p-3 dark:bg-[#292e37] tc-raised">
                  <p className="text-xs">
                    {new Date(d.departure_at).toLocaleDateString("en-ZA", {
                      timeZone: "Africa/Johannesburg",
                      weekday: "long",
                      day: "numeric",
                      month: "long"
                    })}
                  </p>
                  <p className="mt-1 text-xl font-semibold">
                    {formatTime(new Date(d.departure_at).getTime())}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {Array.from({length: offered}, (_, i) => (
                      <svg key={i} width="24" height="28" viewBox="0 0 24 28"
                        fill={i < Number(d.available_seats || 0) ? "#22c55e" : "#aab3c2"}>
                        <rect x="5" y="2" width="14" height="15" rx="4"/>
                        <rect x="3" y="17" width="18" height="7" rx="3"/>
                        <rect x="1" y="10" width="3" height="12" rx="1.5"/>
                        <rect x="20" y="10" width="3" height="12" rx="1.5"/>
                      </svg>
                    ))}
                  </div>

                  <div className="text-right">
                    <p className="text-lg font-semibold text-[#29965d]">
                      R{reservedFare ?? Number(d.seat_fare || 0)}
                    </p>
                    <p className="text-[10px] opacity-60">
                      {reservedFare !== undefined ? "Reserved fares" : "Per passenger"}
                    </p>
                  </div>
                </div>

                <p className="text-xs opacity-70">
                  {Number(d.available_seats || 0) === 0 ? (occupied >= offered || d.status === "published" || d.status === "confirmed" ? "No seats available" : "Booking closed") : `${d.available_seats} of ${offered} seats available`}
                </p>

                <div className="h-2 overflow-hidden rounded-full bg-[#cbd3df] dark:bg-[#171b22]">
                  <div
                    className="h-full rounded-full bg-[#29965d]"
                    style={{ width: `${offered ? Math.min(100, occupied / offered * 100) : 0}%` }}
                  />
                </div>

                <p className="text-[10px] opacity-70">
                  Minimum passengers: {d.minimum_passengers}
                </p>

                <button
                  className={secondary + " w-full"}
                  disabled={acting || departuresLoading}
                  onClick={() => void viewPassengers(id)}
                >
                  {openDeparture === id ? "Hide passengers" : "View passengers"}
                </button>

                {preview && d.status === "published" && !passengers?.length && (
                  <button className={secondary + " w-full text-[#16803d] dark:text-[#4ade80]"}
                    onClick={() => simulateReservations(d)}>Add sample passengers</button>
                )}

                {openDeparture === id && (
                  <div className="space-y-3">
                    {!passengers && (
                      <p className="text-xs opacity-70">Loading passengers...</p>
                    )}

                    {passengers?.length === 0 && (
                      <p className="text-xs opacity-70">No reservations yet.</p>
                    )}

                    {passengers?.map(p => (
                      <div key={p.id} className="rounded-[18px] bg-[#e9edf5] p-3 dark:bg-[#292e37] tc-raised">
                        <div className="flex items-start gap-2">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e9edf5] text-[#263750] dark:bg-[#292e37] dark:text-white tc-raised">
                            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="8" r="3"/><path d="M5 21v-3a7 7 0 0 1 14 0v3"/></svg>
                          </div>
                          <div className="min-w-0 flex-1 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 break-words text-sm font-semibold">{p.passenger_name}</p>
                              <p className="shrink-0 text-xs font-bold text-[#16803d] dark:text-[#4ade80]">R{p.total_fare}</p>
                            </div>
                            <p className="flex items-start gap-2 text-xs leading-relaxed opacity-90"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#22c55e]"/><span className="min-w-0 break-words"><span className="block text-[10px] opacity-70">Pickup</span><span className="block">{p.pickup_address || "Not provided"}</span></span></p>

                            {["reserved","confirmed"].includes(p.status) &&
                              (p.pickup_address || (p.pickup_lat != null && p.pickup_lng != null)) && (
                              <a
                                href={`https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=${encodeURIComponent(
                                  p.pickup_lat != null &&
                                  p.pickup_lng != null &&
                                  Number.isFinite(Number(p.pickup_lat)) &&
                                  Number.isFinite(Number(p.pickup_lng)) &&
                                  Math.abs(Number(p.pickup_lat)) <= 90 &&
                                  Math.abs(Number(p.pickup_lng)) <= 180 &&
                                  !(Number(p.pickup_lat) === 0 && Number(p.pickup_lng) === 0)
                                    ? `${p.pickup_lat},${p.pickup_lng}`
                                    : `${p.pickup_address}, ${d.origin_town}, South Africa`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-[#29965d] to-[#197442] px-3 py-2.5 text-[11px] font-semibold text-white tc-raised active:scale-[0.98]"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  className="h-4 w-4"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="m21 3-7 18-4-7-7-4 18-7Z"/>
                                </svg>
                                Navigate to passenger
                              </a>
                            )}
                            <p className="flex items-start gap-2 text-xs leading-relaxed opacity-90"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#ef6849]"/><span className="min-w-0 break-words"><span className="block text-[10px] opacity-70">Drop-off</span><span className="block">{p.dropoff_address || "Not provided"}</span></span></p>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                              <span className="opacity-70">{p.seat_count} {Number(p.seat_count) === 1 ? "seat" : "seats"}</span>
                              <span className={"font-medium capitalize " + (["reserved", "confirmed"].includes(p.status) && p.driver_confirmed_at ? "text-[#16803d] dark:text-[#4ade80]" : "opacity-80")}>
                                {["reserved", "confirmed"].includes(p.status) ? (p.driver_confirmed_at ? "Accepted" : "Awaiting acceptance") : p.status === "boarded" ? "Collected" : String(p.status).replace(/_/g, " ")}
                              </span>
                            </div>
                          </div>
                        </div>
                        <button
  type="button"
  disabled={acting || departuresLoading}
  onClick={() => setChatPassenger({
    reservation: p,
    departure: d
  })}
  className={secondary + " mt-3 flex w-full items-center justify-center gap-2 py-2.5 text-[#263750] dark:text-white"}
>
  <svg viewBox="0 0 24 24" className="h-4 w-4"
    fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true">
    <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l2-5a8.5 8.5 0 1 1 15-3.5Z"/>
  </svg>

  {["reserved", "confirmed", "boarded"].includes(p.status)
    ? "Message passenger"
    : "View conversation"}
</button>
{["published", "confirmed"].includes(d.status) && new Date(d.departure_at).getTime() > now && ["reserved", "confirmed"].includes(p.status) && !p.driver_confirmed_at && (
                          <button disabled={acting || departuresLoading} onClick={() => void reservationAction(d, p)}
                            className="mt-3 w-full rounded-full bg-gradient-to-br from-[#219b50] to-[#126b35] px-4 py-2.5 text-xs font-semibold text-white tc-raised transition-all active:scale-[0.98] tc-pressed disabled:active:scale-100 disabled:opacity-50">
                            Accept passenger
                          </button>
                        )}
                        {["confirmed", "boarding"].includes(d.status) && ["reserved", "confirmed"].includes(p.status) && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {p.status === "confirmed" && p.driver_confirmed_at && (preview || now >= new Date(d.departure_at).getTime() - 3600000) && <button disabled={acting || departuresLoading} className="flex-1 rounded-full bg-gradient-to-br from-[#219b50] to-[#126b35] px-3 py-2.5 text-xs font-semibold text-white tc-raised transition-all active:scale-[0.98] tc-pressed disabled:active:scale-100 disabled:opacity-50" onClick={() => void journeyAction(d,"collect",p)}>Passenger collected</button>}
                            {(preview || now >= new Date(d.departure_at).getTime()) && <button disabled={acting || departuresLoading} className={secondary + " text-[#b45309] disabled:opacity-50"} onClick={() => void journeyAction(d,"no-show",p)}>No-show</button>}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                    {d.status === "boarding" && passengers?.some(p => p.status === "boarded") && !passengers.some(p => ["reserved","confirmed"].includes(p.status)) && <button disabled={acting || departuresLoading} className={primary + " w-full !rounded-full disabled:opacity-50"} onClick={() => void journeyAction(d,"start")}>Start journey</button>}
                    {["in_progress","arrived"].includes(d.status) && (!preview || passengers) && <button disabled={acting || departuresLoading} className={primary + " w-full !rounded-full disabled:opacity-50"} onClick={() => void journeyAction(d,"complete")}>Complete journey</button>}
                    {d.status === "published" && new Date(d.departure_at).getTime() > now && (
                      <>
                      <p className="text-center text-[11px] opacity-70">
                        {!passengers
                          ? "Open View passengers to check reservations."
                          : !passengers.some(p => ["reserved","confirmed"].includes(p.status))
                            ? "Waiting for passenger reservations."
                            : passengers.some(p => ["reserved","confirmed"].includes(p.status) && !p.driver_confirmed_at)
                              ? "Accept all reservations before confirming."
                              : "Ready to confirm your departure."}
                      </p>
                      <button disabled={acting || departuresLoading || !passengers?.some(p => ["reserved", "confirmed"].includes(p.status)) || passengers?.some(p => ["reserved", "confirmed"].includes(p.status) && !p.driver_confirmed_at)}
                        onClick={() => void reservationAction(d)} className="w-full rounded-full bg-[#219b50] px-4 py-3 text-sm font-semibold text-white disabled:bg-slate-400 disabled:opacity-60">
                        Confirm departure
                      </button>
                      </>
                    )}

                {["published", "confirmed", "completed"].includes(d.status) && !d.outbound_departure_id && !departures.some(x => String(x.outbound_departure_id) === id && x.status !== "cancelled") && routes.some(r => r.origin_town === d.destination_town && r.destination_town === d.origin_town) && <button disabled={acting || departuresLoading} className={secondary + " w-full !rounded-full"} onClick={() => { setEditingDeparture(null); prepareReturn(d); }}>Publish return journey</button>}

                {["published", "confirmed"].includes(d.status) && (
                  <div className="grid grid-cols-2 gap-2 pt-2">

                    {d.status === "published" &&
                     Number(d.occupied_seats) === 0 &&
                     !d.outbound_departure_id &&
                     !departures.some(x =>
                       String(x.outbound_departure_id) === String(d.id) &&
                       x.status !== "cancelled"
                     ) && (
                      <button
                        type="button"
                        disabled={acting || publishing || departuresLoading}
                        onClick={() => prepareEdit(d)}
                        className="rounded-xl bg-[#263750] px-3 py-3 text-[11px] font-semibold text-white tc-raised disabled:opacity-50"
                      >
                        Edit departure
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={acting || publishing || departuresLoading}
                      onClick={() => void cancelDeparture(d)}
                      className="rounded-xl border border-[#ef6849]/40 px-3 py-3 text-[11px] font-semibold text-[#c94c30] dark:text-[#ff9878] tc-raised disabled:opacity-50"
                    >
                      Cancel departure
                    </button>

                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

{tab === "publish" && (
        <section className={surface + " space-y-3"}>
          <h3 className="text-lg font-semibold">{editingDeparture ? "Edit departure" : returnFrom ? "Publish return journey" : "Publish departure"}</h3>

          {editingDeparture && (
            <button
              type="button"
              disabled={publishing}
              className={secondary + " w-full"}
              onClick={() => {
                setEditingDeparture(null);
                setTab("departures");
              }}
            >
              Discard changes
            </button>
          )}

          <label className="block space-y-2.5 pb-1 text-xs font-medium text-[#263750] dark:text-[#f5f6f8]">
            <span>Travel direction</span>
            <select className={field} value={direction} disabled={!!returnFrom}
              onChange={e => {
                const next = routes.find(r => String(r.route_id) === e.target.value);
                const max = Math.min(6, Number(next?.maximum_seats || 0));
                setDirection(e.target.value);
                setSeats(max);
                setMinimum(Math.min(3, max));
              }}>
              {routes.map(r => (
                <option key={r.route_id} value={r.route_id}>
                  {r.origin_town} to {r.destination_town}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-3">

  <div>
    <p className="mb-2 text-[9px] font-bold uppercase tracking-wider opacity-60">
      Departure date
    </p>

    <div className="grid grid-cols-[42px_1fr_42px] gap-2">

      <button type="button" className={scheduleButton}
        aria-label="Previous day"
        onClick={() => changeScheduledDate(-1)}>
        &lsaquo;
      </button>

      <div className="flex h-12 min-w-0 flex-col items-center justify-center rounded-[20px] bg-[#e9edf5] px-2 shadow-[4px_4px_8px_#c7cbd4,-2px_-2px_5px_rgba(255,255,255,0.55)] dark:bg-[#242b39] dark:shadow-[6px_6px_13px_#171b22,-6px_-6px_13px_#3b424e]">
        <p className="text-[13px] font-semibold">{formattedTravelDate}</p>
        <p className="text-[8px] opacity-60">{travelDate}</p>
      </div>

      <button type="button" className={scheduleButton}
        aria-label="Next day"
        onClick={() => changeScheduledDate(1)}>
        &rsaquo;
      </button>

    </div>
  </div>

  <div>
    <div className="mb-2 flex items-center justify-between">
      <p className="text-[9px] font-bold uppercase tracking-wider opacity-60">
        Departure time
      </p>
      <p className="text-[8px] opacity-60">5 min intervals</p>
    </div>

    <div className="grid grid-cols-[42px_1fr_42px] gap-2">

      <button type="button" className={scheduleButton}
        aria-label="5 minutes earlier"
        onClick={() => changeScheduledTime(-5)}>
        &minus;
      </button>

      <div className="flex h-12 items-center justify-center rounded-[20px] bg-[#263750] text-[20px] font-semibold text-white">
        {pickupTime}
      </div>

      <button type="button" className={scheduleButton}
        aria-label="5 minutes later"
        onClick={() => changeScheduledTime(5)}>
        +
      </button>

    </div>
  </div>



  <p className="border-l-[3px] border-[#ef6849] pl-2 text-[10px] opacity-70">
    Publish departures at least 1 hour in advance.
  </p>

  {scheduledTimeIsValid && (
  <p className="flex items-center gap-1.5 text-[10px] font-semibold text-[#16a34a] dark:text-[#4ade80]">
    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#22c55e] text-white">
      &#10003;
    </span>
    Departure time meets notice requirement
  </p>
)}

{!scheduledTimeIsValid && (
    <p className="text-[10px] font-semibold text-[#ef6849]">
      Please select a later departure time.
    </p>
  )}

</div>

          <div className="grid grid-cols-2 gap-3"><label className="block space-y-2.5 pb-1 text-xs font-medium text-[#263750] dark:text-[#f5f6f8]">
            <span className="flex items-center gap-1.5">
  <svg
    aria-hidden="true"
    className="h-4 w-4 shrink-0 text-[#16a34a] dark:text-[#4ade80]"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="6" y="2" width="12" height="13" rx="3"/><rect x="4" y="16" width="16" height="6" rx="2"/><path d="M3 10v8M21 10v8"/>
  </svg>
  Available seats
</span>
            <select className={field} value={seats}
              onChange={e => {
                const n = Number(e.target.value);
                setSeats(n);
                setMinimum(Math.min(minimum,n));
              }}>
              {Array.from({length: capacity}, (_, i) => i + 1).map(n =>
                 <option key={n}>{n}</option>)}
            </select>
          </label><label className="block space-y-2.5 pb-1 text-xs font-medium text-[#263750] dark:text-[#f5f6f8]">
            <span className="flex items-center gap-1.5">
  <svg
    aria-hidden="true"
    className="h-4 w-4 shrink-0 text-[#16a34a] dark:text-[#4ade80]"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="9" cy="7" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M17 4a3 3 0 0 1 0 6M19 14a5 5 0 0 1 3 5v2"/>
  </svg>
  Minimum passengers
</span>
            <select className={field} value={minimum}
              onChange={e => setMinimum(Number(e.target.value))}>
              {Array.from({length: seats}, (_,i) => i+1).map(n =>
                <option key={n}>{n}</option>)}
            </select>
          </label></div>




          <label className="block space-y-2.5 pb-1 text-xs font-medium text-[#263750] dark:text-[#f5f6f8]">
            <span className="flex items-center gap-1.5">
  <svg
    aria-hidden="true"
    className="h-4 w-4 shrink-0 text-[#16a34a] dark:text-[#4ade80]"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="5" y="6" width="14" height="15" rx="3"/><path d="M9 6V3h6v3M9 10v7M15 10v7M8 21v1M16 21v1"/>
  </svg>
  Luggage allowance
</span>
            <select className={field} value={luggage} onChange={e => setLuggage(e.target.value)}>
              <option value="limited">Small luggage only</option>
              <option value="allowed">Luggage allowed</option>
              <option value="none">No luggage</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-xs">
            <span className="relative inline-flex h-6 w-11 shrink-0">
  <input
    type="checkbox"
    checked={privateAllowed && seats === capacity}
    disabled={seats !== capacity}
    onChange={e => setPrivateAllowed(e.target.checked)}
    className="peer sr-only"
  />
  <span className="absolute inset-0 rounded-full bg-[#c7cbd4] shadow-[inset_2px_2px_4px_#aeb5c0] transition-colors peer-checked:bg-[#22c55e] peer-focus-visible:ring-2 peer-focus-visible:ring-[#ef6849] dark:bg-[#424b59] dark:peer-checked:bg-[#22c55e]" />
  <span className="pointer-events-none absolute left-1 top-1 h-4 w-4 rounded-full bg-[#f5f6fa] shadow-[2px_2px_4px_rgba(0,0,0,0.18)] transition-transform peer-checked:translate-x-5" />
</span>
            Allow private bookings
          </label>

          <div className="rounded-[20px] bg-[#263750] p-4 text-white shadow-[5px_5px_10px_#c7cbd4,-3px_-3px_7px_rgba(255,255,255,0.6)] dark:shadow-[5px_5px_10px_#171b22,-3px_-3px_7px_#3b424e]">
  <p className="text-xs text-white/80">
    Fare per passenger: R{seatFare}
  </p>
  <p className="mt-1 text-2xl font-bold text-[#4ade80]">
    R{seats * seatFare}
  </p>
  <p className="mt-1 text-[10px] text-white/65">
    Potential fare with all offered seats filled
  </p>
</div>

          {loadingRoutes && <p className="text-xs">Loading approved routes...</p>}

          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-300">
              {error}
            </p>
          )}

          {notice && (
            <p role="status" className="text-xs font-medium text-green-700 dark:text-green-300">
              {notice}
            </p>
          )}

          <button
            type="button"
            disabled={publishing || loadingRoutes || !route || !scheduledTimeIsValid}
            onClick={publishDeparture}
            className="w-full rounded-full bg-gradient-to-br from-[#ff896e] to-[#e95c3e] px-5 py-3.5 text-xs font-semibold text-white shadow-[5px_6px_12px_#bfc5d0,-4px_-4px_9px_rgba(255,255,255,0.85),inset_1px_1px_2px_rgba(255,255,255,0.35)] transition-all active:scale-[0.98] active:shadow-[inset_3px_3px_7px_#c74e35,inset_-3px_-3px_7px_#ff9a80] dark:shadow-[5px_5px_10px_#171b22,-4px_-4px_8px_#3b424e] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {publishing ? "Publishing..." : preview ? "Publish departure (preview)" : "Publish departure"}
          </button>
        </section>
      )}

      {tab === "demand" && (
        <section className={surface + " space-y-5"}>
          <h3 className="text-lg font-semibold">Travel demand</h3>
          <p className="text-xs opacity-70">See where passengers need transport.</p>
          {!preview && (
  <button
    className={secondary + " tc-raised w-full"}
    disabled={demandLoading || loadingRoutes}
    onClick={() => void loadDemand()}
  >
    {demandLoading ? "Loading requests..." : "Refresh travel demand"}
  </button>
)}

{demandError && (
  <p role="alert" className="text-xs text-red-600 dark:text-red-300">
    {demandError}
  </p>
)}

{!preview && !loadingRoutes && !demandLoading && !demandError && demandRows.length === 0 && (
  <div className="tc-raised rounded-[20px] p-5 text-center">
    <p className="text-sm font-semibold">No travel requests yet</p>
    <p className="mt-2 text-xs opacity-70">
      Passenger transport requests will appear here.
    </p>
  </div>
)}

{demandRows.map((item) => {
  const route = `${item.origin_town} to ${item.destination_town}`;
  const date = new Date(
    String(item.travel_date).slice(0,10) + "T12:00:00+02:00"
  ).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "long",
    timeZone: "Africa/Johannesburg"
  });
  const time = item.preferred_departure_time || "Flexible time";
  const count = Number(item.requested_seats);

  return (
            <div
  key={item.request_id}
  className="tc-raised rounded-[22px] bg-[#e9edf5] p-4 dark:bg-[#292e37]"
>
  <div className="flex items-center justify-between gap-3">
    <p className="text-[10px] font-medium uppercase tracking-wide opacity-70">
      {new Date(
        String(item.travel_date).slice(0,10) + "T12:00:00+02:00"
      ).toLocaleDateString("en-ZA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "Africa/Johannesburg"
      })}
    </p>

    <div className="tc-raised shrink-0 rounded-[14px] bg-[#263750] px-3 py-1.5 text-center text-white">
      <span className="text-sm font-semibold">
        {item.preferred_departure_time || "Flexible"}
      </span>
    </div>
  </div>

  <div className="my-3 flex items-center justify-between gap-3">
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-3">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#22c55e]"/>
        <span className="text-sm font-semibold">
          {item.origin_town}
        </span>
      </div>

      <div className="ml-[4px] h-3 border-l-2 border-dotted border-[#aab3c2]"/>

      <div className="flex items-center gap-3">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#ef6849]"/>
        <span className="text-sm font-semibold">
          {item.destination_town}
        </span>
      </div>
    </div>

    <div className="shrink-0 text-center text-[#16a34a] dark:text-[#4ade80]">
      <div className="flex items-center justify-center gap-2">
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="7" r="4"/>
          <path d="M4 21v-3a8 8 0 0 1 16 0v3"/>
        </svg>
        <span className="text-lg font-semibold">
          {count}
        </span>
      </div>

      <p className="mt-1 text-[11px] font-medium">
        {count === 1 ? "Seat needed" : "Seats needed"}
      </p>
    </div>
  </div>

  <div className="mb-3 flex items-center gap-3 rounded-xl
    bg-[#e9edf5] p-2
    shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff]
    dark:bg-[#303640]
    dark:shadow-[3px_3px_7px_#171b22,-3px_-3px_7px_#414956]">

    {(() => {
      const passenger = item as typeof item & {
        passenger_name?: string;
        passenger_photo?: string | null;
      };

      return (
        <>
          {passenger.passenger_photo ? (
            <img
              src={passenger.passenger_photo}
              alt="Passenger"
              className="h-10 w-10 shrink-0 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center
              justify-center rounded-full bg-[#263750]
              text-sm font-bold text-white">
              {(passenger.passenger_name || "P")
                .trim().charAt(0).toUpperCase()}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {passenger.passenger_name || "Passenger"}
            </p>
            <p className="text-[10px] opacity-60">
              Transport requested
            </p>
          </div>
        </>
      );
    })()}
  </div>

  <div className="border-t border-[#cbd3df] pt-3 dark:border-[#414956]">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2">
        <svg
          className="h-4 w-4 shrink-0 opacity-70"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <rect x="5" y="6" width="14" height="15" rx="3"/>
          <path d="M9 6V3h6v3M9 10v7M15 10v7"/>
        </svg>

        <span>
          {item.luggage_type === "none"
            ? "No luggage"
            : `${item.luggage_count} ${item.luggage_type === "small" ? "small" : "standard"} ${Number(item.luggage_count) === 1 ? "bag" : "bags"}`}
        </span>
      </div>

      <span className="font-medium">
        {item.booking_type === "private"
          ? "Private journey"
          : "Shared journey"}
      </span>
    </div>

    <div className="mt-3 flex items-center justify-between gap-2 text-[11px] opacity-70">
      <span>
        {count > 4 || item.preferred_category === "xl"
          ? "XL vehicle required"
          : item.preferred_category === "standard"
            ? "Standard vehicle"
            : "Any vehicle"}
      </span>

      {preview && <span>Sample request</span>}
    </div>
  </div>

  <button
    type="button"
    className={secondary + " tc-raised tc-pressed mt-4 w-full rounded-full py-2.5"}
    disabled={publishing || acting || loadingRoutes}
    onClick={() => planDemandDeparture(item)}
  >
    + Plan departure
  </button>
</div>
          );
        })}
        </section>
      )}
    </div>
  );
}
