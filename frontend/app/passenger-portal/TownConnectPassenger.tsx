"use client";

import TownConnectChat from "../components/TownConnectChat";
import TownConnectReservationActions from "../components/TownConnectReservationActions";
import TownConnectNotifications from "../components/TownConnectNotifications";

import { useEffect, useState } from "react";
import RouteXPassengerCapacity from "../components/RouteXPassengerCapacity";



type Route = {
  id: number;
  origin_town: string;
  destination_town: string;
};

type Departure = {
  departure_id: number;
  driver_name: string;
  profile_image?: string;
  vehicle_type: string;
  vehicle_color: string;
  vehicle_category: string;
  vehicle_capacity: number;
  available_seats: number;
  occupied_seats: number;
  seat_fare: number;
  private_fare: number;
  private_booking_allowed: boolean;
  departure_at: string;
  estimated_arrival_at?: string;
  minimum_passengers: number;
  status: string;
  luggage_policy: string;
  luggage_notes?: string;
};

type Point = {
  lat: number;
  lng: number;
};

type Reservation = {
  id: number;
  origin_town: string;
  destination_town: string;
  driver_name: string;
  departure_at: string;
  departure_status: string;
  driver_confirmed_at?: string;
  status: string;
  seat_count: number;
  total_fare: number;
  pickup_address: string;
  dropoff_address: string;
};

const field =
  "rx-inset w-full bg-transparent px-4 py-3 text-sm outline-none";

const primary =
  "rx-action w-full rounded-[14px] bg-[#ef6849] px-4 py-3 text-sm font-semibold text-white disabled:opacity-40";

const secondary =
  "rx-surface rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-40";

const muted =
  "text-xs text-[#657084] dark:text-[#b1bccb]";

function todaySA() {
  return new Date(
    Date.now() + 7200000
  ).toISOString().slice(0, 10);
}

function travelTime(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}



export default function TownConnectPassenger({
  apiUrl,
  token
}: {
  apiUrl: string;
  token: string;
}) {
  const [routes, setRoutes] = useState<Route[]>([]);
  const [routeId, setRouteId] = useState("");
  const [date, setDate] = useState(todaySA);
  const [flexibleTime, setFlexibleTime] = useState(false);
  const [preferredMinutes, setPreferredMinutes] = useState(480);

  const preferredTime =
    String(Math.floor(preferredMinutes / 60)).padStart(2, "0") +
    ":" +
    String(preferredMinutes % 60).padStart(2, "0");

  const requestMorph =
    "rounded-full bg-[#e9edf5] text-[#263750] font-semibold " +
    "shadow-[4px_4px_8px_#c7cbd4,-4px_-4px_8px_#ffffff] " +
    "dark:bg-[#292e37] dark:text-white " +
    "dark:shadow-[4px_4px_8px_#171b22,-4px_-4px_8px_#414956] " +
    "active:scale-[0.97] transition-transform";
  const [seats, setSeats] = useState(1);
  const [bookingType, setBookingType] = useState("shared");
  const [luggage, setLuggage] = useState("none");
  const [bags, setBags] = useState(1);
  const [departures, setDepartures] = useState<Departure[]>([]);
  const [selected, setSelected] = useState<Departure | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>([]);

  const [chatReservation, setChatReservation] =
    useState<Reservation | null>(null);

  const chatPreview =
    process.env.NODE_ENV === "development" &&
    typeof window !== "undefined" &&
    window.location.hostname === "localhost" &&
    new URLSearchParams(window.location.search).get("townPreview") === "1";
  const [pickup, setPickup] = useState("");
  const [pickupGps, setPickupGps] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [locating, setLocating] = useState(false);
  const [dropoff, setDropoff] = useState("");
  const [tab, setTab] = useState("find");
  const [travelRequests, setTravelRequests] = useState<any[]>([]);
  const [previewRequests, setPreviewRequests] = useState<any[]>([]);
  const [cancelRequest, setCancelRequest] = useState<any>(null);
  const [requestFormOpen, setRequestFormOpen] = useState(false);

  const requestCard =
    "rounded-[20px] bg-[#e9edf5] p-4 " +
    "shadow-[6px_6px_12px_#c7cbd4,-5px_-5px_12px_#ffffff] " +
    "dark:bg-[#292e37] " +
    "dark:shadow-[6px_6px_12px_#171b22,-5px_-5px_12px_#414956]";
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [browseDate, setBrowseDate] = useState(todaySA);
  const [calendarStart, setCalendarStart] = useState(todaySA);
  const [calendarCounts, setCalendarCounts] =
    useState<Record<string, number>>({});
  const [calendarError, setCalendarError] = useState(false);
  const [calendarLoading, setCalendarLoading] = useState(true);

  const calendarDays = Array.from({ length: 14 }, (_, i) => {
    const day = new Date(`${calendarStart}T12:00:00+02:00`);
    day.setUTCDate(day.getUTCDate() + i);
    return day.toISOString().slice(0, 10);
  });

  const [browseLoading, setBrowseLoading] = useState(true);
  const [browseError, setBrowseError] = useState("");
  const [browseRefresh, setBrowseRefresh] = useState(0);
  const [browseRows, setBrowseRows] = useState<
    { departure: Departure; route: Route }[]
  >([]);
  const [bookingDetailsOpen, setBookingDetailsOpen] = useState(false);
  const [chosenDeparture, setChosenDeparture] = useState<Departure | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const route = routes.find(r => String(r.id) === routeId);

  async function api(path: string, body?: object) {

    const preview =
      process.env.NODE_ENV === "development" &&
      typeof window !== "undefined" &&
      window.location.hostname === "localhost" &&
      new URLSearchParams(window.location.search).get("townPreview") === "1";

    if (preview) {

      if (path === "/waitlist/mine" && !body) {
        return previewRequests;
      }

      if (path === "/waitlist" && body) {
        const payload = body as any;

        const selectedRoute = routes.find(
          r => String(r.id) === String(payload.route_id)
        );

        const existing = previewRequests.find(r =>
          String(r.route_id) === String(payload.route_id) &&
          r.travel_date === payload.travel_date &&
          r.status === "waiting"
        );

        const request = {
          ...payload,
          id: existing?.id || Date.now(),
          origin_town: selectedRoute?.origin_town || "",
          destination_town: selectedRoute?.destination_town || "",
          status: "waiting",
          created_at: new Date().toISOString(),
          is_preview: true
        };

        const next = [
          request,
          ...previewRequests.filter(r => r.id !== request.id)
        ];

        setPreviewRequests(next);
        setTravelRequests(next);

        return request;
      }

      if (
        path.startsWith("/waitlist/") &&
        path.endsWith("/cancel") &&
        body
      ) {
        const id = path.split("/")[2];

        const existing = previewRequests.find(
          r => String(r.id) === id && r.status === "waiting"
        );

        if (!existing) {
          throw new Error("Travel request unavailable.");
        }

        const cancelled = {...existing, status: "cancelled"};

        const next = previewRequests.map(r =>
          String(r.id) === id ? cancelled : r
        );

        setPreviewRequests(next);
        setTravelRequests(next);

        return cancelled;
      }

      if (body) {
        throw new Error("Preview only. No real bookings or requests are submitted.");
      }

      if (path === "/routes") {
        return [
          { id: 1, origin_town: "Upington", destination_town: "Kakamas" },
          { id: 2, origin_town: "Kakamas", destination_town: "Upington" }
        ];
      }

      if (path.startsWith("/departures?")) {

        const query = new URLSearchParams(path.split("?")[1]);
        const travelDate = query.get("date") || todaySA();
        const requestedSeats = Number(query.get("seats") || 1);

        return [
          {
            departure_id: 90001,
            driver_name: "Sample standard driver",
            vehicle_type: "Toyota Corolla",
            vehicle_color: "Silver",
            vehicle_category: "standard",
            vehicle_capacity: 4,
            available_seats: 4,
            occupied_seats: 0,
            seat_fare: 200,
            private_fare: 800,
            private_booking_allowed: true,
            departure_at: `${travelDate}T08:00:00+02:00`,
            minimum_passengers: 3,
            status: "published",
            luggage_policy: "limited"
          },
          {
            departure_id: 90002,
            driver_name: "Sample XL driver",
            vehicle_type: "Toyota Rumion",
            vehicle_color: "White",
            vehicle_category: "xl",
            vehicle_capacity: 6,
            available_seats: 6,
            occupied_seats: 0,
            seat_fare: 150,
            private_fare: 1000,
            private_booking_allowed: true,
            departure_at: `${travelDate}T11:00:00+02:00`,
            minimum_passengers: 4,
            status: "confirmed",
            luggage_policy: "allowed"
          }
        ].filter(d =>
          d.available_seats >= requestedSeats &&
          new Date(d.departure_at).getTime() > Date.now()
        );
      }

      if (path === "/reservations/mine") {
        return [{
          id: 99001,
          departure_id: 90002,
          driver_name: "Sample XL driver",
          origin_town: "Upington",
          destination_town: "Kakamas",
          departure_at: `${todaySA()}T11:00:00+02:00`,
          pickup_address: "Sample pickup address",
          dropoff_address: "Sample destination",
          seat_count: 3,
          total_fare: 450,
          status: "reserved",
          departure_status: "published",
          driver_confirmed_at: null,
          booking_type: "shared",
          payment_status: "unpaid"
        }];
      }

      throw new Error("This action is unavailable in preview mode.");
    }
    const response = await fetch(
      `${apiUrl}/regional-connect${path}`,
      {
        method: body ? "POST" : "GET",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to complete request.");
    }

    return data;
  }

  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");

    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;

    api("/routes")
      .then(data => {
        if (!active) return;
        setRoutes(data);
        if (data.length) setRouteId(String(data[0].id));
      })
      .catch(e => {
        if (active) setError(e.message);
      });

    return () => { active = false; };
  }, [apiUrl, token]);

  useEffect(() => {
    if (!routes.length || tab !== "find") return;

    let active = true;
    setBrowseLoading(true);
    setBrowseError("");
    setBrowseRows([]);

    Promise.all(routes.map(async r => {
      const query = new URLSearchParams({
        route_id: String(r.id),
        date: browseDate,
        seats: "1"
      });

      const rows: Departure[] = await api(`/departures?${query}`);

      if (!Array.isArray(rows)) {
        throw new Error("Invalid departure response.");
      }

      return rows.map(departure => ({ departure, route: r }));
    }))
      .then(groups => {
        if (!active) return;

        setBrowseRows(groups.flat().sort((a,b) =>
          new Date(a.departure.departure_at).getTime() -
          new Date(b.departure.departure_at).getTime()
        ));
      })
      .catch(e => {
        if (active) setBrowseError(e.message || "Unable to load departures.");
      })
      .finally(() => {
        if (active) setBrowseLoading(false);
      });

    return () => { active = false; };
  }, [routes, browseDate, browseRefresh, tab, apiUrl, token]);

  useEffect(() => {
    if (tab !== "find" || bookingDetailsOpen || selected) return;

    let active = true;
    let pending = false;

    setCalendarCounts({});
    setCalendarLoading(true);
    setCalendarError(false);

    async function loadCalendar() {
      if (!active || pending) return;
      pending = true;

      try {
        const rows = await api(
          `/availability-calendar?start=${encodeURIComponent(calendarStart)}`
        );

        if (!Array.isArray(rows) || rows.length !== 14) {
          throw new Error("Invalid calendar response.");
        }

        const counts: Record<string, number> = {};

        for (const row of rows) {
          const count = Number(row.departure_count);

          if (
            typeof row.date !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
            !Number.isInteger(count) ||
            count < 0
          ) {
            throw new Error("Invalid availability count.");
          }

          counts[row.date] = count;
        }

        if (active) {
          setCalendarCounts(counts);
          setCalendarError(false);
        }
      } catch {
        if (active) {
          setCalendarCounts({});
          setCalendarError(true);
        }
      } finally {
        pending = false;
        if (active) setCalendarLoading(false);
      }
    }

    void loadCalendar();

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadCalendar();
      }
    }, 30000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    calendarStart, browseRefresh, tab,
    bookingDetailsOpen, selected, apiUrl, token
  ]);

  useEffect(() => {
    if (tab !== "find" || bookingDetailsOpen || selected) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setBrowseRefresh(v => v + 1);
      }
    }, 30000);

    return () => window.clearInterval(timer);
  }, [tab, bookingDetailsOpen, selected]);

  function selectCalendarDate(value: string) {
    if (!value || value < todaySA()) return;

    setBrowseRows([]);
    setBrowseLoading(true);
    setBrowseError("");

    if (!calendarDays.includes(value)) {
      setCalendarCounts({});
      setCalendarLoading(true);
      setCalendarStart(value);
    }

    if (value === browseDate) {
      setBrowseRefresh(v => v + 1);
    } else {
      setBrowseDate(value);
    }
  }

  function moveCalendar(direction: number) {
    const next = new Date(`${calendarStart}T12:00:00+02:00`);
    next.setUTCDate(next.getUTCDate() + direction * 14);

    const value = next.toISOString().slice(0, 10);
    const start = value < todaySA() ? todaySA() : value;

    setCalendarStart(start);
    selectCalendarDate(start);
  }


  function resetSearch() {
    setDepartures([]);
    setSelected(null);
    setSearched(false);
    setNotice("");
    setError("");
  }

  function changeTravelDate(days: number) {
    const next = new Date(`${date}T12:00:00+02:00`);
    next.setUTCDate(next.getUTCDate() + days);
    const value = next.toISOString().slice(0, 10);

    if (value < todaySA()) return;

    setDate(value);
    resetSearch();
  }

  const formattedTravelDate = new Date(
    `${date}T12:00:00+02:00`
  ).toLocaleDateString("en-ZA", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "Africa/Johannesburg"
  });

  const stepButton =
    "flex h-12 items-center justify-center rounded-[14px] bg-[#e9edf5] dark:bg-[#242b39] text-[20px] font-bold shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:shadow-none transition active:scale-95 disabled:opacity-40";

  async function search() {
    await action(async () => {
      setSelected(null);
      setSearched(false);

      const query = new URLSearchParams({
        route_id: routeId,
        date,
        seats: String(seats)
      });

      const data: Departure[] = await api(
        `/departures?${query}`
      );

      const matching = data.filter(d => {
        const luggageOK =
          luggage === "none" ||
          d.luggage_policy === "allowed" ||
          (d.luggage_policy === "limited" && luggage === "small");

        const privateOK =
          bookingType !== "private" ||
          (d.private_booking_allowed && Number(d.occupied_seats) === 0);

        return luggageOK && privateOK;
      });

      if (chosenDeparture) {
        const current = matching.find(d =>
          String(d.departure_id) === String(chosenDeparture.departure_id)
        );

        if (!current) {
          throw new Error("This departure cannot accommodate your booking details. Change your requirements or select another departure.");
        }

        if (pickup.trim().length < 3 || dropoff.trim().length < 3) {
          throw new Error("Please enter your pickup and destination addresses.");
        }

        setSelected(current);
        setDepartures([current]);
      } else {
        setDepartures(matching);
      }

      setSearched(true); window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  function fare(d: Departure) {
    return bookingType === "private"
      ? Number(d.private_fare)
      : Number(d.seat_fare) * seats;
  }

  async function loadTravelRequests() {
    if (busy) return;

    await action(async () => {
      const rows = await api("/waitlist/mine");

      if (!Array.isArray(rows)) {
        throw new Error("Unable to load travel requests.");
      }

      setTravelRequests(rows);
      setTab("requests");
    });
  }

  async function confirmCancelRequest() {
    if (!cancelRequest || busy) return;

    const id = cancelRequest.id;
    setCancelRequest(null);

    await action(async () => {
      await api(`/waitlist/${id}/cancel`, {});

      setTravelRequests(current =>
        current.map(r =>
          String(r.id) === String(id)
            ? {...r, status: "cancelled"}
            : r
        )
      );

      setNotice("Travel request cancelled.");
    });
  }

  async function loadReservations() {
    await action(async () => {
      setReservations(await api("/reservations/mine"));
      setTab("mine");
    });
  }

  async function useCurrentPickupLocation() {
    if (locating || busy) return;

    if (!navigator.geolocation) {
      setError("Location services are unavailable. Please enter your pickup address.");
      return;
    }

    setLocating(true);
    setError("");
    setNotice("Finding your most accurate location...");

    try {
      const position = await new Promise<GeolocationPosition>(
        (resolve, reject) => {
          let best: GeolocationPosition | null = null;
          let watchId: number | null = null;
          let finished = false;

          const finish = (error?: Error) => {
            if (finished) return;
            finished = true;

            clearTimeout(timer);

            if (watchId !== null) {
              navigator.geolocation.clearWatch(watchId);
            }

            if (error) {
              reject(error);
            } else if (best) {
              resolve(best);
            } else {
              reject(new Error(
                "Could not detect your location. Check location permissions or enter your address manually."
              ));
            }
          };

          const timer = window.setTimeout(() => finish(), 25000);

          try {
            watchId = navigator.geolocation.watchPosition(
              current => {
                if (finished) return;

                const { latitude, longitude, accuracy } = current.coords;

                if (
                  !Number.isFinite(latitude) ||
                  !Number.isFinite(longitude) ||
                  !Number.isFinite(accuracy) ||
                  accuracy <= 0 ||
                  Math.abs(latitude) > 90 ||
                  Math.abs(longitude) > 180
                ) return;

                if (!best || accuracy < best.coords.accuracy) {
                  best = current;

                  setNotice(
                    `Finding your location... Accuracy: approximately ${Math.round(accuracy)} m`
                  );
                }

                // Stop early when a good GPS reading is obtained.
                if (accuracy <= 30) {
                  finish();
                }
              },
              error => {
                if (error.code === 1) {
                  finish(new Error(
                    "Location permission is disabled. Allow precise location in your phone and browser settings."
                  ));
                }
              },
              {
                enableHighAccuracy: true,
                timeout: 25000,
                maximumAge: 0
              }
            );

            if (finished && watchId !== null) {
              navigator.geolocation.clearWatch(watchId);
            }
          } catch {
            finish(new Error("Unable to access location services."));
          }
        }
      );

      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      const accuracy = Math.round(position.coords.accuracy);
      const reliable = position.coords.accuracy <= 100;

      setNotice("Checking your pickup address...");

      const response = await fetch(
        `${apiUrl}/addresses/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
        {
          cache: "no-store",
          signal: AbortSignal.timeout(15000)
        }
      );

      const data = await response.json();

      if (
        !response.ok ||
        typeof data.address !== "string" ||
        data.address.trim().length < 3 ||
        data.address === "Current Location"
      ) {
        throw new Error(
          "Could not identify your address. Please enter it manually."
        );
      }

      const address = data.address.trim().slice(0, 500);

      const message = reliable
        ? `Detected pickup address:\n\n${address}\n\nGPS accuracy: approximately ${accuracy} metres.\n\nIs this your correct pickup location?`
        : `Approximate pickup address:\n\n${address}\n\nGPS accuracy: approximately ${accuracy} metres.\n\nYour GPS reading is imprecise. Use this address as a starting point and correct it if necessary?\n\nInaccurate GPS coordinates will not be saved.`;

      if (!window.confirm(message)) {
        setNotice(
          "Location not applied. Try again or enter your pickup address manually."
        );
        return;
      }

      resetSearch();
      setPickup(address);
      setPickupGps(reliable ? { lat, lng } : null);

      setNotice(
        reliable
          ? "Pickup address and GPS location saved."
          : "Approximate address added. Please check and correct your street address before booking."
      );

    } catch (e) {
      setNotice("");
      setError(
        e instanceof Error
          ? e.message
          : "Could not detect your location. Please enter your pickup address manually."
      );
    } finally {
      setLocating(false);
    }
  }

  async function reserve() {
    if (!selected || pickup.trim().length < 3 || dropoff.trim().length < 3) return;

    await action(async () => {
      await api("/reservations", {
        departure_id: selected.departure_id,
        seat_count: seats,
        booking_type: bookingType,
        pickup_address: pickup.trim(),
        pickup_lat: pickupGps?.lat ?? null,
        pickup_lng: pickupGps?.lng ?? null,
        dropoff_address: dropoff.trim(),
        dropoff_lat: null,
        dropoff_lng: null,
        luggage_type: luggage,
        luggage_count: luggage === "none" ? 0 : bags,
        expected_total_fare: fare(selected)
      });

      setSelected(null);
      setChosenDeparture(null);
      setBookingDetailsOpen(false);
      setDepartures([]);
      setSearched(false);
      setBrowseRefresh(v => v + 1);
      setReservations(await api("/reservations/mine"));
      setTab("mine");
      setNotice("Seats reserved. Please wait for your driver and departure confirmation.");
    });
  }

  async function joinWaitlist() {
    if (!flexibleTime) {
      const requestedAt = new Date(
        `${date}T${preferredTime}:00+02:00`
      ).getTime();

      if (!Number.isFinite(requestedAt) ||
          requestedAt <= Date.now()) {
        setError("Please select a future departure time.");
        return;
      }
    }
    await action(async () => {
      await api("/waitlist", {
        route_id: routeId,
        travel_date: date,
        preferred_departure_time: flexibleTime ? null : preferredTime,
        seat_count: seats,
        preferred_category: seats > 4 ? "xl" : "any",
        booking_type: bookingType,
        luggage_type: luggage,
        luggage_count: luggage === "none" ? 0 : bags
      });

      setRequestFormOpen(false);
      setTab("requests");

      try {
        const isPreview =
          process.env.NODE_ENV === "development" &&
          typeof window !== "undefined" &&
          window.location.hostname === "localhost" &&
          new URLSearchParams(window.location.search)
            .get("townPreview") === "1";

        if (!isPreview) {
          const rows = await api("/waitlist/mine");

          if (!Array.isArray(rows)) {
            throw new Error("Invalid request list.");
          }

          setTravelRequests(rows);
        }

        setNotice("Travel request saved. You will be notified when a suitable departure becomes available.");
      } catch {
        setNotice("Travel request saved. Refresh My requests to view it.");
      }
    });
  }

  return (
    <section className="mx-auto max-w-xl space-y-3 pb-6">

      <div className="rounded-[18px] bg-gradient-to-br from-[#20364c] via-[#263750] to-[#b85f4c] px-4 py-3 text-white">
  <div className="flex items-center justify-between gap-3">
    <div>
      <h2 className="text-lg font-bold">Town Connect</h2>
      <p className="mt-0.5 text-[11px] text-[#ffc2ad]">
        Travel between towns
      </p>
        </div>

    <TownConnectNotifications
      role="passenger"
      preview={chatPreview}
      api={api}
      onOpenNotification={async n => {

        if (n.notification_type === "alternative_available") {
          setTab("find");
          return;
        }

        if (!n.reservation_id) return;

        const rows = await api("/reservations/mine");

        if (!Array.isArray(rows)) {
          throw new Error("Unable to load reservations.");
        }

        const reservation = rows.find(
          (r: Reservation) =>
            String(r.id) === String(n.reservation_id)
        );

        if (!reservation) {
          throw new Error("Reservation could not be found.");
        }

        setReservations(rows);
        setTab("mine");

        if (n.notification_type === "new_message") {
          setChatReservation(reservation);
        }
      }}
    />

  </div>
</div>
<div className="grid grid-cols-3 gap-2.5 py-2">
  <button
    type="button"
    disabled={busy}
    onClick={() => {
      setTab("find");
      setError("");
      setNotice("");
    }}
    className={requestMorph + " px-1 py-3 text-[10px] " +
      (tab === "find" ? "!bg-[#263750] !text-white" : "")}
  >
    Find transport
  </button>

  <button
    type="button"
    disabled={busy}
    onClick={loadReservations}
    className={requestMorph + " px-1 py-3 text-[10px] " +
      (tab === "mine" ? "!bg-[#263750] !text-white" : "")}
  >
    Reservations
  </button>

  <button
    type="button"
    disabled={busy}
    onClick={loadTravelRequests}
    className={requestMorph + " px-1 py-3 text-[10px] " +
      (tab === "requests" ? "!bg-[#263750] !text-white" : "")}
  >
    My requests
  </button>
</div>

{error && (
        <div role="alert" className="rx-inset p-4 text-sm text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="rx-surface p-4 text-sm text-green-700 dark:text-green-300">
          {notice}
        </div>
      )}

      {tab === "find" && (
        <>
          {!bookingDetailsOpen && !selected && (
  <section className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-xl font-bold">Available departures</h2>
      <button
        type="button"
        className={secondary + " text-xs"}
        disabled={browseLoading}
        onClick={() => setBrowseRefresh(v => v + 1)}
      >
        Refresh
      </button>
    </div>

    <div className="min-w-0 space-y-3 rounded-[20px] bg-[#e9edf5] p-3
      shadow-[5px_5px_10px_#c7cbd4,-4px_-4px_10px_#ffffff]
      dark:bg-[#292e37]
      dark:shadow-[5px_5px_10px_#171b22,-4px_-4px_10px_#414956]">

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous dates"
          disabled={calendarStart <= todaySA()}
          onClick={() => moveCalendar(-1)}
          className="rx-surface flex h-9 w-9 shrink-0 items-center
            justify-center text-lg disabled:opacity-30"
        >
          &lsaquo;
        </button>

        <div className="min-w-0 flex-1 text-center">
          <p className="text-sm font-bold">
            {new Date(`${calendarStart}T12:00:00+02:00`)
              .toLocaleDateString("en-ZA", {
                month: "long",
                year: "numeric",
                timeZone: "Africa/Johannesburg"
              })}
          </p>
          <p className="text-[10px] opacity-60">
            Select your travel date
          </p>
        </div>

        <button
          type="button"
          aria-label="Next dates"
          onClick={() => moveCalendar(1)}
          className="rx-surface flex h-9 w-9 shrink-0 items-center
            justify-center text-lg"
        >
          &rsaquo;
        </button>
      </div>

      <div className="flex min-w-0 gap-2 overflow-x-auto
        px-1 py-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">

        {calendarDays.map((day, i) => {
          const active = day === browseDate;
          const count = calendarCounts[day];
          const known = !calendarError && count !== undefined;
          const available = known && count > 0;
          const parsed = new Date(`${day}T12:00:00+02:00`);

          return (
            <button
              key={day}
              type="button"
              aria-pressed={active}
              aria-label={`${day}: ${known
                ? `${count} available departures`
                : "Availability unknown"}`}
              onClick={() => selectCalendarDate(day)}
              className={
                "flex w-[58px] shrink-0 snap-start flex-col " +
                "items-center gap-0.5 rounded-[12px] px-1 py-1.5 " +
                "transition-colors " +
                (active
                  ? "bg-[#263750] text-white shadow-md "
                  : "bg-[#e9edf5] text-slate-700 " +
                    "shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff] " +
                    "dark:bg-[#303640] dark:text-slate-100 " +
                    "dark:shadow-[3px_3px_7px_#171b22,-3px_-3px_7px_#414956]")
              }
            >
              <span className="text-[10px] font-medium opacity-80">
                {parsed.toLocaleDateString("en-ZA", {
                  weekday: "short",
                  timeZone: "Africa/Johannesburg"
                })}
              </span>

              <span className="text-lg font-bold leading-none">
                {day.slice(8)}
              </span>

              <span className="text-[10px] opacity-80">
                {parsed.toLocaleDateString("en-ZA", {
                  month: "short",
                  timeZone: "Africa/Johannesburg"
                })}
              </span>

              <span className={
                "h-1.5 w-1.5 rounded-full " +
                (!known
                  ? "border border-current opacity-40"
                  : available
                    ? "bg-emerald-500"
                    : "bg-slate-400")
              } />

              <span className={
                "whitespace-nowrap text-[10px] font-semibold " +
                (available
                  ? active
                    ? "text-emerald-300"
                    : "text-emerald-700 dark:text-emerald-300"
                  : "opacity-70")
              }>
                {!known
                  ? calendarLoading ? "..." : "Unknown"
                  : count === 0
                    ? "No trips"
                    : `${count} ${count === 1 ? "trip" : "trips"}`}
              </span>

              <span className="text-[9px] opacity-70">
                {day === todaySA()
                  ? "Today"
                  : i === 1 && calendarStart === todaySA()
                    ? "Tomorrow"
                    : "\u00a0"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center
        gap-x-4 gap-y-1 text-[10px]">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Available
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-slate-400" />
          No departures
        </span>
      </div>

      <div className="flex items-center justify-between gap-2
        border-t border-slate-400/20 pt-2">

        <span className="text-xs font-semibold">
          Choose another date
        </span>

        <input
          type="date"
          aria-label="Choose another travel date"
          min={todaySA()}
          value={browseDate}
          onChange={e => selectCalendarDate(e.target.value)}
          className="rx-inset min-w-0 max-w-[155px]
            bg-transparent px-2 py-2 text-xs outline-none"
        />
      </div>

      {calendarError && (
        <p className="text-center text-[10px] text-amber-700
          dark:text-amber-300">
          Availability temporarily unavailable. You can still select a date.
        </p>
      )}

      <p className="text-center text-[10px] opacity-60">
        Swipe to see more dates. Availability includes both directions.
      </p>
    </div>

    {browseLoading && (
      <p className="py-4 text-center text-xs opacity-70">
        Loading available departures...
      </p>
    )}

    {browseError && (
      <p className="rx-surface p-3 text-xs text-red-600">
        {browseError}
      </p>
    )}

    {!browseLoading && !browseError && !browseRows.length && (
      <div className="rx-surface space-y-2 p-4">
        <h3 className="font-semibold">No departures available</h3>
        <p className={muted}>
          Choose another date or request transport.
        </p>
      </div>
    )}

    {browseRows.map(({departure: d, route: r}) => (
      <article
        key={`${r.id}-${d.departure_id}`}
        className={requestCard + " space-y-3"}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">
            {r.origin_town} &rarr; {r.destination_town}
          </h3>
          <span className="text-lg font-bold text-[#29965d]">
            R{Number(d.seat_fare).toFixed(0)}
            <small className="block text-[9px] font-normal">Per seat</small>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#263750] px-3 py-2 text-white">
            {new Date(d.departure_at).toLocaleTimeString("en-ZA", {
              timeZone: "Africa/Johannesburg",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false
            })}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{d.driver_name}</p>
            <p className={muted}>{d.vehicle_type}</p>
          </div>

          {d.profile_image && (
            <img
              src={d.profile_image}
              alt={d.driver_name}
              className="h-10 w-10 rounded-full object-cover"
            />
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {Array.from({length: Number(d.vehicle_capacity)}, (_, i) => (
            <svg
              key={i}
              width="21"
              height="24"
              viewBox="0 0 26 28"
              fill="currentColor"
              aria-hidden="true"
              className={i < Number(d.available_seats)
                ? "text-[#29965d]"
                : "text-slate-400"}
            >
              <rect x="6" y="2" width="14" height="15" rx="4"/>
              <rect x="3" y="12" width="4" height="10" rx="2"/>
              <rect x="19" y="12" width="4" height="10" rx="2"/>
              <rect x="6" y="18" width="14" height="6" rx="2"/>
              <rect x="7" y="24" width="3" height="3" rx="1"/>
              <rect x="16" y="24" width="3" height="3" rx="1"/>
            </svg>
          ))}
          <span className={muted}>{d.available_seats} available</span>
        </div>

        <p className={d.status === "confirmed"
          ? "text-xs font-semibold text-green-700 dark:text-green-300"
          : "text-xs font-semibold text-amber-700 dark:text-amber-300"}>
          {d.status === "confirmed"
            ? "Departure confirmed"
            : "Awaiting departure confirmation"}
        </p>

        <button
          type="button"
          disabled={busy}
          className={primary}
          onClick={() => {
            resetSearch();
            setChosenDeparture(d);
            setRouteId(String(r.id));
            setDate(browseDate);
            setSeats(1);
            setBookingType("shared");
            setLuggage("none");
            setBags(1);
            setPickup("");
            setPickupGps(null);
            setDropoff("");
            setBookingDetailsOpen(true);
            window.scrollTo({top: 0, behavior: "smooth"});
          }}
        >
          Select departure
        </button>
      </article>
    ))}

    <button
      type="button"
      className={secondary + " w-full text-[#ef6849]"}
      onClick={() => {
        resetSearch();
        setChosenDeparture(null);
        setDate(browseDate);
        setBookingDetailsOpen(true);
      }}
    >
      Request transport / Find another departure
    </button>
  </section>
)}

{bookingDetailsOpen && !searched && !selected && (
<div className="space-y-3">
  <button
    type="button"
    disabled={busy}
    className={secondary + " w-full"}
    onClick={() => {
      resetSearch();
      setChosenDeparture(null);
      setBookingDetailsOpen(false);
      setBrowseRefresh(v => v + 1);
    }}
  >
    &larr; Back to departures
  </button>

  {chosenDeparture && (
    <div className="rounded-xl bg-[#263750] p-3 text-white">
      <p className="text-xs font-semibold">Selected departure</p>
      <p className="mt-1 text-sm">
        {route?.origin_town} &rarr; {route?.destination_town}
      </p>
      <p className="mt-1 text-xs">
        {travelTime(chosenDeparture.departure_at)}
        {" - "}{chosenDeparture.driver_name}
      </p>
    </div>
  )}

<fieldset disabled={busy} className="space-y-3">

  <div className="flex items-center justify-between gap-3">
  <div className="flex items-center gap-2">
    <span className="h-7 w-1 rounded-full bg-gradient-to-b from-[#263750] to-[#ff6846]"/>
    <h2 className="text-xl font-bold">Where to?</h2>
  </div>


</div>

<div className="rx-surface space-y-3 p-3">

  <div className="space-y-2 pb-3 border-b border-slate-300/60 dark:border-white/10">

    <p className="text-[10px] font-bold uppercase tracking-wider text-[#65758b] dark:text-white/60">
      Select your journey
    </p>

    <div className="grid grid-cols-[minmax(0,1fr)_36px_minmax(0,1fr)] items-end gap-2">

      <div className="min-w-0">
        <label className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#65758b] dark:text-white/60">
          From
        </label>

        <select
          aria-label="Departure town"
          value={route?.origin_town || ""}
          disabled={busy || locating || !!chosenDeparture}
          className="rx-inset w-full min-w-0 rounded-xl bg-transparent px-2 py-3 text-xs font-semibold text-[#263750] outline-none dark:text-white"
          onChange={e => {
            const next = routes.find(r =>
              r.origin_town === e.target.value &&
              r.destination_town === route?.destination_town
            ) || routes.find(r =>
              r.origin_town === e.target.value
            );

            if (!next) return;

            setRouteId(String(next.id));
            setPickup("");
            setPickupGps(null);
            setDropoff("");
            resetSearch();
          }}
        >
          {Array.from(new Set(
            routes.map(r => r.origin_town)
          )).sort().map(town => (
            <option key={town} value={town}
              className="bg-[#e9edf5] text-[#263750] dark:bg-[#292e37] dark:text-white">
              {town}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        aria-label="Reverse journey"
        disabled={
          busy || locating || !!chosenDeparture ||
          !routes.some(r =>
            r.origin_town === route?.destination_town &&
            r.destination_town === route?.origin_town
          )
        }
        onClick={() => {
          const reverse = routes.find(r =>
            r.origin_town === route?.destination_town &&
            r.destination_town === route?.origin_town
          );

          if (!reverse) return;

          setRouteId(String(reverse.id));
          setPickup("");
          setPickupGps(null);
          setDropoff("");
          resetSearch();
        }}
        className="mb-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#e9edf5] text-[#ef6849] shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] transition active:scale-95 active:shadow-inner disabled:opacity-40 dark:bg-[#292e37] dark:shadow-[4px_4px_9px_#161a21,-4px_-4px_9px_#3b424e]"
      >
        <svg width="19" height="19" viewBox="0 0 24 24"
          fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round"
          strokeLinejoin="round">
          <path d="M4 7h15m-4-4 4 4-4 4"/>
          <path d="M20 17H5m4-4-4 4 4 4"/>
        </svg>
      </button>

      <div className="min-w-0">
        <label className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#65758b] dark:text-white/60">
          To
        </label>

        <select
          aria-label="Destination town"
          value={routeId}
          disabled={busy || locating || !!chosenDeparture}
          className="rx-inset w-full min-w-0 rounded-xl bg-transparent px-2 py-3 text-xs font-semibold text-[#263750] outline-none dark:text-white"
          onChange={e => {
            setRouteId(e.target.value);
            setPickup("");
            setPickupGps(null);
            setDropoff("");
            resetSearch();
          }}
        >
          {routes.filter(r =>
            r.origin_town === route?.origin_town
          ).map(r => (
            <option key={r.id} value={String(r.id)}
              className="bg-[#e9edf5] text-[#263750] dark:bg-[#292e37] dark:text-white">
              {r.destination_town}
            </option>
          ))}
        </select>
      </div>

    </div>
  </div>

  <div className="flex items-center gap-3">
    <span className="h-3 w-3 shrink-0 rounded-full border-[3px] border-[#263750] dark:border-white"/>

    <div className="min-w-0 flex-1">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[#263750] dark:text-[#edf0f6]">
        Pickup - {route?.origin_town}
      </p>

      <input
        className="mt-1 w-full bg-transparent py-2 text-sm outline-none"
        value={pickup}
        maxLength={500}
        placeholder="Enter pickup address"
        disabled={locating}
        onChange={e => {
          setPickup(e.target.value);
          setPickupGps(null);
          resetSearch();
        }}
      />
    </div>


  </div>
  <div className="flex items-center gap-2 pl-6 pt-1">
    <button
      type="button"
      disabled={locating || busy}
      onClick={useCurrentPickupLocation}
      className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#e9edf5] px-2.5 py-1.5 text-[10px] font-semibold text-[#ef6849] shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff] transition active:scale-95 disabled:opacity-50 dark:bg-[#292e37] dark:shadow-[3px_3px_7px_#161a21,-3px_-3px_7px_#3b424e]"
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <circle cx="12" cy="12" r="7"/>
        <circle cx="12" cy="12" r="2"/>
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>
      </svg>

      {locating ? "Finding location..." : "Use my current location"}
    </button>

    {pickupGps && (
      <span className="text-[10px] font-medium text-green-700 dark:text-green-300">
        GPS confirmed
      </span>
    )}
  </div>





  <div className="flex items-center gap-3">
    <span className="h-3 w-3 shrink-0 rounded bg-[#ff6846]"/>

    <div className="min-w-0 flex-1">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[#c94c30] dark:text-[#ff9878]">
        Destination - {route?.destination_town}
      </p>

      <input
        className="mt-1 w-full bg-transparent py-2 text-sm outline-none"
        value={dropoff}
        maxLength={500}
        placeholder="Enter destination address"
        onChange={e => {
          setDropoff(e.target.value);
          resetSearch();
        }}
      />
    </div>


  </div>


</div>
<div className="rx-inset grid grid-cols-2 gap-1 p-1.5">
    {[
      {value:"shared", label:"Shared ride"},
      {value:"private", label:"Private ride"}
    ].map(option => (
      <button
        key={option.value}
        type="button"
        aria-pressed={bookingType === option.value}
        onClick={() => {
          setBookingType(option.value);
          resetSearch();
        }}
        className={`rounded-[13px] px-3 py-3 text-[12px] font-bold transition ${
          bookingType === option.value
            ? "bg-[#263750] text-white"
            : "text-[#6c7280] dark:text-white/73"
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>

  <section className="rounded-[24px] bg-[#e9edf5] p-4 shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:bg-[#242b39] dark:shadow-none">

    <p className="text-[8px] font-bold uppercase tracking-[0.14em] opacity-60">
      Trip details
    </p>

    <h2 className="mb-3 mt-1 text-[20px] font-bold tracking-tight">
      Travel date
    </h2>



    <div className="grid grid-cols-[42px_1fr_42px] gap-2">
      <button
        type="button"
        aria-label="Previous day"
        className={stepButton}
        disabled={date <= todaySA() || !!chosenDeparture}
        onClick={() => changeTravelDate(-1)}
      >
        &lsaquo;
      </button>

      <div className="flex h-11 flex-col items-center justify-center rounded-[12px] bg-[#263750] px-2 text-white">
  <p className="text-[15px] font-bold">
    {formattedTravelDate}
  </p>
  <p className="text-[9px] font-semibold text-[#ffb49c]">
    {date === todaySA() ? "Today" : date}
  </p>
</div>

      <button
        type="button"
        aria-label="Next day"
        className={stepButton}
        disabled={!!chosenDeparture} onClick={() => changeTravelDate(1)}
      >
        &rsaquo;
      </button>
    </div>

    <div className="rx-inset mt-3 rounded-[12px] border-l-[3px] border-[#ff6846] px-3 py-2.5">
      <p className="text-[10px] font-bold">
        Choose an available departure
      </p>
      <p className="mt-1 text-[9px] leading-4 opacity-70">
        Drivers publish their departure times.
        Select a journey that suits you.
      </p>
    </div>

  </section>

  <RouteXPassengerCapacity
    passengerCount={seats}
    disabled={busy}
    onChange={count => {
      setSeats(count);
      resetSearch();
    }}
  />

  <p className="px-1 text-[10px] opacity-60">
    Shared seats are available in both standard and XL vehicles,
    subject to availability.
  </p>

  <section className="rx-surface space-y-3 p-4">
    <p className="text-[9px] font-bold uppercase tracking-widest opacity-60">
      Luggage
    </p>

    <div className="rx-inset grid grid-cols-3 gap-1 p-1.5">
      {[
        {value:"none", label:"None"},
        {value:"small", label:"Small"},
        {value:"standard", label:"Standard"}
      ].map(option => (
        <button
          key={option.value}
          type="button"
          aria-pressed={luggage === option.value}
          onClick={() => {
            setLuggage(option.value);
            resetSearch();
          }}
          className={`rounded-xl px-2 py-3 text-[11px] font-semibold ${
            luggage === option.value
              ? "bg-[#263750] text-white"
              : "opacity-70"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>

    {luggage !== "none" && (
      <div className="flex items-center justify-between gap-3">
        <span className="flex-1 text-xs font-semibold">
          Number of bags
        </span>

        <button
          type="button"
          aria-label="Remove bag"
          className={stepButton + " w-10"}
          disabled={bags <= 1}
          onClick={() => {
            setBags(Math.max(1, bags - 1));
            resetSearch();
          }}
        >
          &minus;
        </button>

        <span className="rx-inset px-4 py-3 font-bold">
          {bags}
        </span>

        <button
          type="button"
          aria-label="Add bag"
          className={stepButton + " w-10"}
          disabled={bags >= 12}
          onClick={() => {
            setBags(Math.min(12, bags + 1));
            resetSearch();
          }}
        >
          +
        </button>
      </div>
    )}
  </section>

</fieldset>

            <button
              className={primary}
              disabled={busy || !routeId || !date || date < todaySA()}
              onClick={search}
            >
              {busy ? "Please wait..." : chosenDeparture ? "Review reservation" : "Find available drivers"}
</button>

<p className="text-center text-[11px] text-[#657084] dark:text-[#b1bccb]">
  Pay your driver directly in cash.
</p>
          </div>

           )}
          {searched && !selected && (
            <section className="space-y-3">

              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-bold tracking-tight">
                  Available drivers
                </h2>

                <button
                  type="button"
                  disabled={busy}
                  onClick={resetSearch}
                  className="rounded-[10px] bg-[#e9edf5] px-3 py-2 text-[11px] font-bold text-[#ef6849] shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] dark:bg-[#292e37] dark:shadow-[4px_4px_9px_#161a21,-4px_-4px_9px_#3b424e] active:scale-95"
                >
                  &larr; Change search
                </button>
              </div>

              <div className="rounded-[14px] border-l-[3px] border-[#ef6849] bg-[#dce4ef] px-3 py-2.5 text-[#263750] shadow-[4px_4px_10px_#c7cbd4,-4px_-4px_10px_#ffffff] dark:bg-[#303c4e] dark:text-white dark:shadow-none">
                <p className="text-sm font-semibold">
                  {route?.origin_town} &rarr; {route?.destination_town}
                </p>
                <p className="mt-1 text-[12px] font-medium text-[#52647c] dark:text-[#c5cfde]">
                  {formattedTravelDate} &middot; {seats} {seats === 1 ? "passenger" : "passengers"} &middot; {bookingType === "private" ? "Private" : "Shared"}
                </p>
              </div>

              <p className="px-1 text-[11px] font-semibold text-[#657084] dark:text-[#b1bccb]">
                {departures.length} {departures.length === 1 ? "departure" : "departures"} available
              </p>

              {departures.map(d => (
                <article
                  key={d.departure_id}
                  className="rounded-[18px] border border-white/80 bg-[#e9edf5] p-3.5 shadow-[6px_6px_15px_#c7cbd4,-6px_-6px_15px_#ffffff] dark:border-white/5 dark:bg-[#292e37] dark:shadow-[6px_6px_15px_#161a21,-6px_-6px_15px_#3b424e]"
                >

                  <div className="flex items-center gap-3">

                    {d.profile_image ? (
                      <img
                        src={d.profile_image}
                        alt={d.driver_name}
                        className="h-12 w-12 shrink-0 rounded-full border-2 border-white object-cover"
                      />
                    ) : (
                      <div className="rx-inset grid h-12 w-12 shrink-0 place-items-center rounded-full text-[#ef6849]">
                        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                          <circle cx="12" cy="8" r="4"/>
                          <path d="M4 21v-2a8 8 0 0 1 16 0v2"/>
                        </svg>
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <h3 className="text-[15px] font-bold">
                        {d.driver_name}
                      </h3>

                      <p className="text-[11px] text-[#657084] dark:text-[#b1bccb]">
                        {d.vehicle_color} {d.vehicle_type}
                      </p>

                      <p className="mt-0.5 text-[11px] font-medium text-[#657084] dark:text-[#b1bccb]">
                        {d.vehicle_category === "xl" ? "XL" : "Standard"}
                        {" - "}{d.available_seats} of {d.vehicle_capacity} seats available
</p>

<div
  className="mt-2 flex flex-wrap items-center gap-1.5"
  role="img"
  aria-label={`${d.available_seats} of ${d.vehicle_capacity} seats available`}
>
  {Array.from(
    { length: Number(d.vehicle_capacity) },
    (_, index) => (
      <svg
        key={index}
        width="19"
        height="21"
        viewBox="0 0 26 28"
        aria-hidden="true"
        className={
          index < Number(d.available_seats)
            ? "text-[#32966b] dark:text-[#65c99a]"
            : "text-[#a7afbc] dark:text-[#596474]"
        }
        fill="currentColor"
      >
        <rect x="6" y="2" width="14" height="15" rx="4"/>
        <rect x="3" y="12" width="4" height="10" rx="2"/>
        <rect x="19" y="12" width="4" height="10" rx="2"/>
        <rect x="6" y="18" width="14" height="6" rx="2"/>
        <rect x="7" y="24" width="3" height="3" rx="1"/>
        <rect x="16" y="24" width="3" height="3" rx="1"/>
      </svg>
    )
  )}
</div>
                    </div>

                  </div>

                  <div className="mt-3 grid grid-cols-[54px_minmax(0,1fr)_auto] items-center gap-2">

                    <div className="rounded-[10px] bg-[#263750] px-1.5 py-1.5 text-center text-white">
                      <p className="text-[9px] text-[#c5cfde]">
                        Departure
                      </p>
                      <p className="text-sm font-semibold tabular-nums">
                        {new Date(d.departure_at).toLocaleTimeString("en-ZA", {
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                          timeZone: "Africa/Johannesburg"
                        })}
                      </p>
                    </div>

                    <div className="min-w-0 space-y-1.5">



                      <div className="flex items-center gap-1.5 text-[10px] leading-tight text-[#657084] dark:text-[#b1bccb]">
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-4 w-4 shrink-0"
    aria-hidden="true"
  >
    <rect x="5" y="7" width="14" height="14" rx="2"/>
    <path d="M9 7V3h6v4M9 10v8M15 10v8"/>
    <path d="M8 21v1M16 21v1"/>
  </svg>

  <span>{d.luggage_policy === "allowed"
                          ? "Luggage allowed"
                          : d.luggage_policy === "limited"
                            ? "Limited luggage"
                            : "No luggage"}</span>
</div>

                    </div>

                    <div className="shrink-0 space-y-0.5 text-right">
                      <p className="text-xl font-bold leading-tight text-[#d45739] dark:text-[#ff9878]">
                        R{fare(d).toFixed(0)}
                      </p>

                      <p className="mt-0.5 text-[10px] font-semibold text-[#263750] dark:text-[#dce4ef]">
                        Total for {seats} {seats === 1 ? "passenger" : "passengers"}
                      </p>
                      <p className="text-[10px] text-[#657084] dark:text-[#b1bccb]">
                        {bookingType === "private"
                          ? "Private vehicle"
                          : `R${Number(d.seat_fare).toFixed(0)} per seat`}
                      </p>
                    </div>

                  </div>

                  <div className={
  "mt-3 rounded-xl px-3 py-2 " +
  (d.status === "confirmed"
    ? "bg-[#dcebe3] text-[#25835c] dark:bg-green-950/30 dark:text-green-300"
    : "bg-[#e5dfd2] text-[#92651e] dark:bg-amber-950/30 dark:text-amber-300")
}>
  <div className="flex items-center gap-2 text-[11px] font-semibold">
    <span className="h-2 w-2 shrink-0 rounded-full bg-current"/>
    {d.status === "confirmed"
      ? "Journey confirmed"
      : "Journey not yet confirmed"}
  </div>

  {d.status !== "confirmed" && (
    <p className="mt-1 text-[10px] leading-relaxed text-[#657084] dark:text-[#b1bccb]">
      Reserve now. Wait for driver confirmation.
    </p>
  )}
</div>

{d.luggage_notes && (
                    <p className="mt-2 text-[11px] text-[#657084] dark:text-[#b1bccb]">
                      {d.luggage_notes}
                    </p>
                  )}

                  <div className="mt-3 border-t border-slate-300/50 pt-3 dark:border-white/10">



                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setSelected(d);
                        setError("");
                        setNotice("");
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="w-full rounded-full bg-[#ef6849] px-4 py-2.5 text-[12px] font-semibold text-white shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] dark:shadow-[4px_4px_9px_#171b22,-4px_-4px_9px_#414956] transition active:scale-[0.98] disabled:opacity-50"
                    >
                      Select driver &rsaquo;
                    </button>

                  </div>
                </article>
              ))}

              <p className="text-center text-[11px] text-[#657084] dark:text-[#b1bccb]">
                Pay your driver directly in cash.
              </p>

            </section>
          )}

          {searched && !selected && departures.length > 0 && (
  <button
    type="button"
    disabled={busy}
    className={requestMorph + " w-full px-4 py-3 text-xs"}
    onClick={() => setRequestFormOpen(v => !v)}
  >
    {requestFormOpen
      ? "Close travel request"
      : "Need a different departure time?"}
  </button>
)}

{searched && !selected &&
  (!departures.length || requestFormOpen) && (
            <div className="rx-surface space-y-3 p-5">
              <h3 className="font-semibold">
  {departures.length
    ? "Request a different departure"
    : "No suitable departures yet"}
</h3>
              <p className={muted}>
                Let drivers know when you need transport.
              </p>
              <div className="space-y-4 py-2">
  <p className="text-xs font-semibold">
    Preferred departure time
  </p>

  <div className="grid grid-cols-2 gap-3">
    <button
      type="button"
      disabled={busy}
      aria-pressed={!flexibleTime}
      onClick={() => setFlexibleTime(false)}
      className={requestMorph + " px-3 py-2.5 text-xs " +
        (!flexibleTime ? "!bg-[#263750] !text-white" : "")}
    >
      Specific time
    </button>

    <button
      type="button"
      disabled={busy}
      aria-pressed={flexibleTime}
      onClick={() => setFlexibleTime(true)}
      className={requestMorph + " px-3 py-2.5 text-xs " +
        (flexibleTime ? "!bg-[#263750] !text-white" : "")}
    >
      Flexible time
    </button>
  </div>

  {!flexibleTime ? (
    <div className="flex items-center justify-center gap-4 py-2">
      <button
        type="button"
        aria-label="Earlier departure time"
        disabled={busy}
        className={requestMorph + " h-10 w-10 text-xl"}
        onClick={() =>
          setPreferredMinutes(m => (m + 1435) % 1440)
        }
      >
        &minus;
      </button>

      <div
        className="min-w-[100px] rounded-[16px] bg-[#263750] px-4 py-2.5 text-center text-white"
        style={{
          boxShadow: "4px 4px 9px rgba(0,0,0,0.22), -3px -3px 7px rgba(255,255,255,0.15)"
        }}
      >
        <span className="text-lg font-semibold tabular-nums">
          {preferredTime}
        </span>
      </div>

      <button
        type="button"
        aria-label="Later departure time"
        disabled={busy}
        className={requestMorph + " h-10 w-10 text-xl"}
        onClick={() =>
          setPreferredMinutes(m => (m + 5) % 1440)
        }
      >
        +
      </button>
    </div>
  ) : (
    <p className="text-xs leading-relaxed opacity-70">
      Any suitable departure on your selected travel date.
    </p>
  )}

  <div className="rounded-[14px] bg-[#dce4ef] p-3 text-xs leading-relaxed text-[#263750] dark:bg-[#303c4e] dark:text-white">
    Drivers will see your request and can publish a suitable
    departure. This is not a confirmed booking.
  </div>

  <button
    type="button"
    disabled={busy}
    onClick={joinWaitlist}
    className={requestMorph + " w-full !bg-[#ef6849] !text-white px-4 py-3 text-xs disabled:opacity-50"}
  >
    {busy ? "Please wait..." : "Submit travel request"}
  </button>
</div>
            </div>
          )}

          {selected && (
  <section className="mx-auto w-full max-w-[380px] space-y-3 rounded-[20px] border border-white/80 bg-[#e9edf5] p-3 shadow-[7px_7px_16px_#c7cbd4,-7px_-7px_16px_#ffffff] dark:border-white/5 dark:bg-[#292e37] dark:shadow-[7px_7px_16px_#161a21,-7px_-7px_16px_#3b424e]">

    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[13px] font-semibold">
        Review reservation
      </h3>

      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setSelected(null);
          setSearched(false);
          setError("");
          setNotice("");
        }}
        className="rounded-lg bg-[#e9edf5] px-3 py-2 text-[10px] font-semibold text-[#c94c30] shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff] dark:bg-[#292e37] dark:text-[#ff9878] dark:shadow-[3px_3px_7px_#161a21,-3px_-3px_7px_#3b424e] active:scale-95"
      >
        &larr; Edit booking
      </button>
    </div>

    <div className="flex items-center gap-2.5">

      {selected.profile_image ? (
        <img
          src={selected.profile_image}
          alt={selected.driver_name}
          className="h-10 w-10 shrink-0 rounded-full border border-white object-cover"
        />
      ) : (
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#e9edf5] text-[#ef6849] shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff] dark:bg-[#292e37] dark:shadow-[3px_3px_7px_#161a21,-3px_-3px_7px_#3b424e]">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
            <circle cx="12" cy="8" r="4"/>
            <path d="M4 21v-2a8 8 0 0 1 16 0v2"/>
          </svg>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold">
          {selected.driver_name}
        </p>

        <p className="text-[11px] text-[#657084] dark:text-[#b1bccb]">
          {selected.vehicle_color} {selected.vehicle_type}
        </p>

        <p className={`mt-0.5 text-[10px] font-medium ${
          selected.status === "confirmed"
            ? "text-[#278653] dark:text-green-300"
            : "text-[#956619] dark:text-amber-300"
        }`}>
          {selected.status === "confirmed"
            ? "Confirmed departure"
            : "Awaiting departure confirmation"}
        </p>
      </div>
    </div>

    <div className="flex items-center justify-between gap-2 rounded-[12px] bg-[#e9edf5] p-2.5 shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] dark:bg-[#292e37] dark:shadow-[4px_4px_9px_#161a21,-4px_-4px_9px_#3b424e]">

      <div>
        <p className="text-[10px] font-medium uppercase text-[#657084] dark:text-[#b1bccb]">
          Travel date
        </p>
        <p className="mt-0.5 text-[12px] font-semibold">
          {formattedTravelDate}
        </p>
      </div>

      <div className="rounded-lg bg-[#263750] px-3 py-1.5 text-center text-white">
        <p className="text-[9px] text-[#c5cfde]">
          Departure
        </p>
        <p className="text-[15px] font-semibold">
          {new Date(selected.departure_at).toLocaleTimeString("en-ZA", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: "Africa/Johannesburg"
          })}
        </p>
      </div>

    </div>

    <div className="rounded-[12px] bg-[#e9edf5] p-2.5 shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] dark:bg-[#292e37] dark:shadow-[4px_4px_9px_#161a21,-4px_-4px_9px_#3b424e]">

      <div className="relative space-y-2 pl-5">

        <div className="absolute bottom-5 left-[4px] top-3 border-l border-dashed border-[#a7b3c3]"/>

        <div className="relative">
          <span className="absolute -left-5 top-1 h-2.5 w-2.5 rounded-full border-2 border-[#263750] bg-[#e9edf5] dark:border-white dark:bg-[#292e37]"/>

          <p className="text-[10px] font-semibold uppercase text-[#263750] dark:text-white">
            Pickup - {route?.origin_town}
          </p>

          <p className="mt-0.5 break-words text-[12px] leading-4">
            {pickup || "Address required"}
          </p>
        </div>

        <div className="border-t border-slate-300/50 dark:border-white/10"/>

        <div className="relative">
          <span className="absolute -left-5 top-1 h-2.5 w-2.5 rounded-sm bg-[#ef6849]"/>

          <p className="text-[10px] font-semibold uppercase text-[#c94c30] dark:text-[#ff9878]">
            Destination - {route?.destination_town}
          </p>

          <p className="mt-0.5 break-words text-[12px] leading-4">
            {dropoff || "Address required"}
          </p>
        </div>

      </div>
    </div>

    {(pickup.trim().length < 3 || dropoff.trim().length < 3) && (
      <div className="flex flex-wrap items-center justify-between gap-1 px-1">

        <span className="text-[10px] font-medium text-[#956619] dark:text-amber-300">
          Pickup and destination required
        </span>

        <button
          type="button"
          disabled={busy}
          onClick={resetSearch}
          className="text-[10px] font-semibold text-[#c94c30] dark:text-[#ff9878]"
        >
          Edit locations &rsaquo;
        </button>

      </div>
    )}

    <div className="grid grid-cols-3 gap-2">

      <div className="flex flex-col items-center gap-1 rounded-lg bg-[#e9edf5] px-1 py-2 text-center shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff] dark:bg-[#292e37] dark:shadow-[3px_3px_7px_#161a21,-3px_-3px_7px_#3b424e]">

        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef6849" strokeWidth="1.7">
          <circle cx="9" cy="7" r="3"/>
          <path d="M2 21v-3a7 7 0 0 1 14 0v3M17 4a3 3 0 0 1 0 6M22 21v-3a6 6 0 0 0-4-6"/>
        </svg>

        <p className="text-[10px] font-medium">
          {seats} {seats === 1 ? "passenger" : "passengers"}
        </p>

      </div>

      <div className="flex flex-col items-center gap-1 rounded-lg bg-[#e9edf5] px-1 py-2 text-center shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff] dark:bg-[#292e37] dark:shadow-[3px_3px_7px_#161a21,-3px_-3px_7px_#3b424e]">

        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef6849" strokeWidth="1.7">
          <path d="M5 11 7 5h10l2 6M4 11h16v7H4zM7 18v2m10-2v2M7 14h.01M17 14h.01"/>
        </svg>

        <p className="text-[10px] font-medium">
          {bookingType === "private" ? "Private ride" : "Shared ride"}
        </p>

      </div>

      <div className="flex flex-col items-center gap-1 rounded-lg bg-[#e9edf5] px-1 py-2 text-center shadow-[3px_3px_7px_#c7cbd4,-3px_-3px_7px_#ffffff] dark:bg-[#292e37] dark:shadow-[3px_3px_7px_#161a21,-3px_-3px_7px_#3b424e]">

        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef6849" strokeWidth="1.7">
          <rect x="5" y="6" width="14" height="15" rx="3"/>
          <path d="M9 6V3h6v3M9 10v7m6-7v7"/>
        </svg>

        <p className="text-[10px] font-medium">
          {luggage === "none" ? "No luggage" : `${bags} bag(s)`}
        </p>

      </div>

    </div>

    <div className="relative border-t border-dashed border-[#a7b3c3]">
      <span className="absolute -left-4 -top-1.5 h-3 w-3 rounded-full bg-[#e9edf5] dark:bg-[#262b34]"/>
      <span className="absolute -right-4 -top-1.5 h-3 w-3 rounded-full bg-[#e9edf5] dark:bg-[#262b34]"/>
    </div>

    <div className="flex items-center justify-between gap-2">

      <div>
        <p className="text-[12px] font-semibold">
          Total fare
        </p>

        <p className="text-[10px] text-[#52647c] dark:text-[#b1bccb]">
          {bookingType === "private"
            ? "Private vehicle"
            : `${seats} seat(s) x R${Number(selected.seat_fare).toFixed(0)}`}
        </p>

        <p className="mt-1 text-[10px] font-medium text-[#278653] dark:text-green-300">
          Pay driver directly in cash
        </p>
      </div>

      <p className="text-[22px] font-bold text-[#c94c30] dark:text-[#ff9878]">
        R{fare(selected).toFixed(0)}
      </p>

    </div>

    <button
      type="button"
      className="w-full rounded-[10px] bg-[#ef6849] px-3 py-2.5 text-[12px] font-semibold text-white shadow-[3px_3px_8px_rgba(239,104,73,0.3)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
      disabled={
        busy ||
        pickup.trim().length < 3 ||
        dropoff.trim().length < 3
      }
      onClick={reserve}
    >
      Confirm reservation &rsaquo;
    </button>

  </section>
)}
        </>
      )}

      {tab === "requests" && (
  <div className="space-y-4">

    <div className="flex items-center justify-between gap-3 py-1">
      <div>
        <h3 className="text-base font-bold">My travel requests</h3>
        <p className="text-[11px] opacity-60">
          {travelRequests.filter(r => r.status === "waiting").length}
          {" active requests"}
        </p>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={loadTravelRequests}
        className={requestMorph + " px-4 py-2 text-xs"}
      >
        Refresh
      </button>
    </div>

    {!travelRequests.length && (
      <div className={requestCard + " space-y-4 text-center"}>
        <p className="text-sm font-semibold">
          No travel requests yet
        </p>

        <p className="text-xs opacity-70">
          Search for transport or request a suitable departure.
        </p>

        <button
          type="button"
          className={requestMorph + " w-full px-4 py-3 text-xs"}
          onClick={() => setTab("find")}
        >
          Find transport
        </button>
      </div>
    )}

    {travelRequests.map(item => {
      const waiting = item.status === "waiting";
      const matched = item.status === "matched";

      const travelDate = String(item.travel_date).slice(0, 10);

      const formattedDate = new Date(
        `${travelDate}T12:00:00+02:00`
      ).toLocaleDateString("en-ZA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "Africa/Johannesburg"
      });

      const time = item.preferred_departure_time
        ? String(item.preferred_departure_time).slice(0, 5)
        : "Flexible";

      const status = waiting
        ? "Waiting for departure"
        : matched
          ? "Reservation made"
          : item.status === "cancelled"
            ? "Cancelled"
            : item.status === "expired"
              ? "Expired"
              : String(item.status);

      const statusColor = waiting
        ? "text-amber-600 dark:text-amber-400"
        : matched
          ? "text-green-600 dark:text-green-400"
          : "text-slate-500 dark:text-slate-400";

      return (
        <article key={item.id} className={requestCard}>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide opacity-70">
              {formattedDate}
            </span>

            <span className="rounded-xl bg-[#263750] px-3 py-1.5 text-xs font-semibold text-white">
              {time}
            </span>
          </div>

          <div className="my-4 flex items-center justify-between gap-3">

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-green-500"/>
                <span className="text-sm font-semibold">
                  {item.origin_town}
                </span>
              </div>

              <div className="ml-[4px] h-3 border-l border-dashed border-slate-400"/>

              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#ef6849]"/>
                <span className="text-sm font-semibold">
                  {item.destination_town}
                </span>
              </div>
            </div>

            <div className="shrink-0 text-center text-green-600 dark:text-green-400">
              <div className="flex items-center justify-center gap-1.5">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  className="h-4 w-4"
                >
                  <circle cx="12" cy="7" r="3"/>
                  <path d="M5 21v-3a7 7 0 0 1 14 0v3"/>
                </svg>

                <span className="text-lg font-semibold">
                  {item.seat_count}
                </span>
              </div>

              <p className="text-[10px]">
                {Number(item.seat_count) === 1
                  ? "Seat needed"
                  : "Seats needed"}
              </p>
            </div>
          </div>

          <div className="border-t border-slate-300/70 pt-3 dark:border-white/10">

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] opacity-70">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                className="h-4 w-4"
              >
                <rect x="5" y="7" width="14" height="14" rx="2"/>
                <path d="M9 7V4h6v3M9 10v8M15 10v8"/>
              </svg>

              <span>
                {item.luggage_type === "none"
                  ? "No luggage"
                  : `${item.luggage_count} ${item.luggage_type} ${Number(item.luggage_count) === 1 ? "bag" : "bags"}`}
              </span>

              <span>&middot;</span>

              <span>
                {item.booking_type === "private"
                  ? "Private journey"
                  : "Shared journey"}
              </span>

              {item.is_preview && (
                <span className="text-[10px]">Sample request</span>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className={"flex items-center gap-1.5 text-[11px] font-semibold " + statusColor}>
                <span className="h-2 w-2 rounded-full bg-current"/>
                {status}
              </span>

              {waiting && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCancelRequest(item)}
                  className={requestMorph + " px-3 py-2 text-[11px] !text-red-600 dark:!text-red-400"}
                >
                  Cancel request
                </button>
              )}
            </div>
          </div>
        </article>
      );
    })}
  </div>
)}

{cancelRequest && (
  <div
    className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-5 backdrop-blur-sm"
    onClick={() => setCancelRequest(null)}
  >
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="cancel-travel-title"
      className={requestCard + " w-full max-w-[340px] space-y-4"}
      onClick={e => e.stopPropagation()}
    >
      <h3 id="cancel-travel-title" className="text-base font-bold">
        Cancel travel request?
      </h3>

      <p className="text-xs leading-relaxed opacity-80">
        Drivers will no longer see this request.
        You can submit another request at any time.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          className={requestMorph + " px-3 py-3 text-xs"}
          onClick={() => setCancelRequest(null)}
        >
          Keep request
        </button>

        <button
          type="button"
          disabled={busy}
          className={requestMorph + " !bg-[#ef6849] !text-white px-3 py-3 text-xs"}
          onClick={confirmCancelRequest}
        >
          Yes, cancel
        </button>
      </div>
    </div>
  </div>
)}

{chatReservation && (
  <TownConnectChat
    key={String(chatReservation.id)}
    role="passenger"
    reservationId={chatReservation.id}
    name={chatReservation.driver_name || "Your driver"}
    journey={`${chatReservation.origin_town} - ${chatReservation.destination_town} | ${travelTime(chatReservation.departure_at)}`}
    preview={chatPreview}
    previewCanSend={["reserved", "confirmed", "boarded"].includes(chatReservation.status)}
    api={api}
    onClose={() => setChatReservation(null)}
  />
)}

{tab === "mine" && (
        <>
          <button
            className={secondary}
            disabled={busy}
            onClick={loadReservations}
          >
            Refresh reservations
          </button>

          {!reservations.length && (
            <div className="rx-surface p-5 text-sm">
              No Town Connect reservations yet.
            </div>
          )}

          {reservations.map(r => (
            <article
              key={r.id}
              className="rounded-[22px] border border-white/80 bg-[#e9edf5] p-3.5 shadow-[7px_7px_16px_#c7cbd4,-7px_-7px_16px_#ffffff] dark:border-white/5 dark:bg-[#292e37] dark:shadow-[7px_7px_16px_#161a21,-7px_-7px_16px_#3b424e] space-y-3"
            >

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[9px] font-bold uppercase tracking-widest text-[#657084] dark:text-[#b1bccb]">
                  Town Connect
                </span>

                <span className={`text-[10px] font-semibold ${
                  ["reserved","confirmed"].includes(r.status)
                    ? r.driver_confirmed_at && r.departure_status === "confirmed"
                      ? "text-green-700 dark:text-green-300"
                      : "text-amber-700 dark:text-amber-300"
                    : r.status === "cancelled"
                      ? "text-red-600 dark:text-red-300"
                      : "text-slate-500 dark:text-slate-300"
                }`}>
                  {["reserved","confirmed"].includes(r.status)
                    ? !r.driver_confirmed_at
                      ? "Awaiting driver confirmation"
                      : r.departure_status === "published"
                        ? "Awaiting departure confirmation"
                        : r.departure_status === "confirmed"
                          ? "Confirmed"
                          : r.departure_status.replace(/_/g," ")
                    : r.status.replace(/_/g," ")}
                </span>
              </div>

              <h3 className="text-[17px] font-bold tracking-tight">
                {r.origin_town} &rarr; {r.destination_town}
              </h3>

              <div className="flex items-center justify-between gap-3">

                <div className="rounded-[13px] bg-[#263750] px-3 py-2 text-white">
                  <p className="text-[10px] text-[#c5cfde]">
                    {new Date(r.departure_at).toLocaleDateString("en-ZA", {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                      timeZone: "Africa/Johannesburg"
                    })}
                  </p>

                  <p className="text-[25px] font-bold leading-tight tabular-nums">
                    {new Date(r.departure_at).toLocaleTimeString("en-ZA", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                      timeZone: "Africa/Johannesburg"
                    })}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-[10px] opacity-60">Cash fare</p>
                  <p className="text-[25px] font-bold leading-tight text-[#d45739] dark:text-[#ff9878]">
                    R{Number(r.total_fare).toFixed(0)}
                  </p>
                  <p className="text-[11px] opacity-70">
                    {r.seat_count} {Number(r.seat_count) === 1 ? "passenger" : "passengers"}
                  </p>
                </div>

              </div>

              <div className="border-t border-dashed border-slate-300 dark:border-white/15"/>

              <div className="flex items-center gap-3">

                {(r as Reservation & {profile_image?: string}).profile_image ? (
                  <img
                    src={(r as Reservation & {profile_image?: string}).profile_image}
                    alt={r.driver_name}
                    className="h-10 w-10 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <div className="rx-surface grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#263750] dark:text-white">
                    <svg viewBox="0 0 24 24" className="h-5 w-5"
                      fill="none" stroke="currentColor" strokeWidth="1.7">
                      <circle cx="12" cy="7" r="4"/>
                      <path d="M4 21v-2a8 8 0 0 1 16 0v2"/>
                    </svg>
                  </div>
                )}

                <div className="min-w-0">
                  <p className="text-[10px] opacity-60">Your driver</p>
                  <p className="text-[13px] font-semibold">{r.driver_name}</p>
                </div>
              </div>

              <div className="rx-inset rounded-[14px] p-3">

                <div className="relative space-y-3 pl-6">

                  <div className="absolute bottom-5 left-[7px] top-3 border-l border-dashed border-slate-400"/>

                  <div className="relative">
                    <svg viewBox="0 0 24 24"
                      className="absolute -left-6 top-1 h-4 w-4 text-[#29965d]"
                      fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/>
                      <circle cx="12" cy="10" r="2.5"/>
                    </svg>

                    <p className="text-[9px] font-bold uppercase text-green-700 dark:text-green-300">
                      Pickup
                    </p>

                    <p className="break-words text-[12px] font-medium">
                      {r.pickup_address}
                    </p>
                  </div>

                  <div className="relative">
                    <svg viewBox="0 0 24 24"
                      className="absolute -left-6 top-1 h-4 w-4 text-[#ef6849]"
                      fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/>
                      <circle cx="12" cy="10" r="2.5"/>
                    </svg>

                    <p className="text-[9px] font-bold uppercase text-[#c94c30] dark:text-[#ff9878]">
                      Drop-off
                    </p>

                    <p className="break-words text-[12px] font-medium">
                      {r.dropoff_address}
                    </p>
                  </div>

                </div>
              </div>

              <div className="flex flex-wrap items-start gap-2 pt-1">

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setChatReservation(r)}
                  className="flex min-w-[125px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#263750] px-3 py-2.5 text-[11px] font-semibold text-white shadow-[4px_4px_9px_#c7cbd4,-4px_-4px_9px_#ffffff] dark:shadow-none active:scale-[0.98] disabled:opacity-50"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4"
                    fill="none" stroke="currentColor" strokeWidth="1.7">
                    <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l2-5a8.5 8.5 0 1 1 15-3.5Z"/>
                  </svg>

                  {["reserved","confirmed","boarded"].includes(r.status)
                    ? "Message driver"
                    : "View conversation"}
                </button>

                <div className="min-w-[125px] flex-1 [&_button]:!py-2.5 [&_button]:!text-[11px]">
<TownConnectReservationActions
  reservation={r}
  preview={chatPreview}
  api={api}
  onUpdated={async updated => {
    if (chatPreview) {
      setReservations(current =>
        current.map(item =>
          String(item.id) === String(r.id)
            ? { ...item, ...updated }
            : item
        )
      );
    } else {
      const rows = await api("/reservations/mine");

      if (!Array.isArray(rows)) {
        throw new Error("Unable to refresh reservations.");
      }

      setReservations(rows);
    }
  }}
/>
                </div>
              </div>

            </article>
          ))}
        </>
      )}



    </section>
  );
}
