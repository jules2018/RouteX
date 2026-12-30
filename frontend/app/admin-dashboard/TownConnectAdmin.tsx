"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "../lib/api";
import {
  CarFront,
  Users,
  CalendarDays,
  Bell,
  RefreshCw,
  Activity,
  CheckCircle2,
  Clock3,
  Wallet,
  ClipboardList
} from "lucide-react";

type Tab =
  | "overview"
  | "drivers"
  | "departures"
  | "demand"
  | "notifications";

type DataRow = Record<string, any>;

const tabs = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "drivers", label: "Drivers", icon: Users },
  { id: "departures", label: "Departures", icon: CarFront },
  { id: "demand", label: "Travel demand", icon: CalendarDays },
  { id: "notifications", label: "Notifications", icon: Bell }
] as const;

const panel =
  "rounded-2xl border border-[#353942] bg-[#1e2127] p-4";

const button =
  "rounded-xl border border-white/10 bg-[#292d35] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#353b46] disabled:opacity-40";

function money(value: unknown) {
  if (value == null || !Number.isFinite(Number(value))) return "-";

  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 2
  }).format(Number(value));
}

function dateTime(value: unknown) {
  if (!value) return "-";

  const date = new Date(String(value));

  if (Number.isNaN(date.getTime())) return "-";

  return date.toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function Status({ value }: { value: unknown }) {
  const status = String(value || "unknown");

  const green = [
    "approved", "confirmed", "completed", "sent"
  ].includes(status);

  const red = [
    "cancelled", "rejected", "failed"
  ].includes(status);

  const amber = [
    "pending", "published", "processing", "boarding"
  ].includes(status);

  return (
    <span className={
      "inline-flex rounded-full px-3 py-1 text-[11px] font-bold capitalize " +
      (green
        ? "bg-emerald-500/10 text-emerald-400"
        : red
        ? "bg-red-500/10 text-red-400"
        : amber
        ? "bg-amber-500/10 text-amber-400"
        : "bg-white/10 text-slate-300")
    }>
      {status.replace(/_/g, " ")}
    </span>
  );
}

function Metric({
  label,
  value,
  icon: Icon
}: {
  label: string;
  value: unknown;
  icon: typeof Activity;
}) {
  return (
    <div className={panel}>
      <Icon size={18} className="mb-3 text-[#ff987a]" />
      <p className="break-words text-xl font-black text-white">
        {value == null ? "-" : String(value)}
      </p>
      <p className="mt-1 text-xs text-slate-400">{label}</p>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className={panel + " py-10 text-center text-sm text-slate-400"}>
      {text}
    </div>
  );
}

function Detail({
  label,
  value
}: {
  label: string;
  value: unknown;
}) {
  return (
    <div>
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-semibold text-slate-200">
        {value == null ? "-" : String(value)}
      </p>
    </div>
  );
}

export default function TownConnectAdmin({
  adminKey
}: {
  adminKey: string;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<DataRow | null>(null);
  const [drivers, setDrivers] = useState<DataRow[]>([]);
  const [departures, setDepartures] = useState<DataRow[]>([]);
  const [demand, setDemand] = useState<DataRow[]>([]);
  const [notifications, setNotifications] = useState<DataRow[]>([]);
  const [pushSummary, setPushSummary] = useState<DataRow | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [updated, setUpdated] = useState("");
  const [loaded, setLoaded] = useState(false);

  const loadLock = useRef(false);
  const saveLock = useRef(false);

  const api = useCallback(async (
    path: string,
    method = "GET",
    body?: object
  ) => {
    if (!adminKey) {
      throw new Error("Enter your administrator access key first.");
    }

    const response = await fetch(
      `${API_URL}/admin/regional-connect${path}`,
      {
        method,
        cache: "no-store",
        headers: {
          "X-RouteX-Admin-Key": adminKey,
          "Content-Type": "application/json"
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20000)
      }
    );

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        data?.error || `Town Connect request failed (${response.status})`
      );
    }

    if (data === null) {
      throw new Error("Invalid backend response.");
    }

    return data;
  }, [adminKey]);

  const refresh = useCallback(async () => {
    if (!adminKey || loadLock.current) return;

    loadLock.current = true;
    setLoading(true);
    setError("");

    try {
      const [o, d, j, w, n] = await Promise.all([
        api("/overview"),
        api("/drivers"),
        api("/departures"),
        api("/demand"),
        api("/notifications")
      ]);

      if (
        !o || typeof o !== "object" ||
        !Array.isArray(d) ||
        !Array.isArray(j) ||
        !Array.isArray(w) ||
        !n?.summary ||
        !Array.isArray(n.notifications)
      ) {
        throw new Error("Unexpected Town Connect response.");
      }

      setOverview(o);
      setDrivers(d);
      setDepartures(j);
      setDemand(w);
      setNotifications(n.notifications);
      setPushSummary(n.summary);
      setUpdated(new Date().toISOString());
      setLoaded(true);

    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to load Town Connect."
      );
    } finally {
      loadLock.current = false;
      setLoading(false);
    }
  }, [adminKey, api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function decide(
    driver: DataRow,
    status: "approved" | "rejected"
  ) {
    if (saveLock.current || loadLock.current) return;

    const action = status === "approved" ? "Approve" : "Reject";

    const confirmed = window.confirm(
      `${action} ${driver.full_name} for the corridor between ${driver.origin_town} and ${driver.destination_town}?` +
      (status === "approved"
        ? "\nConfirm operating licence coverage for both directions and driver documents have been checked."
        : "")
    );

    if (!confirmed) return;

    saveLock.current = true;
    setSaving(true);
    setNotice("");
    setError("");

    try {
      const result = await api(
        `/drivers/${driver.id}`,
        "PATCH",
        { status }
      );

      setDrivers(current => current.map(item =>
        String(item.id) === String(driver.id)
          ? { ...item, ...result }
          : item
      ));

      setNotice(`Application ${status}.`);
      await refresh();

    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to update application."
      );
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  function matches(row: DataRow, field = "status") {
    const statusMatches =
      filter === "all" || String(row[field]) === filter;

    const query = search.trim().toLowerCase();

    const searchMatches = !query || [
      row.id,
      row.driver_name,
      row.full_name,
      row.origin_town,
      row.destination_town,
      row.title,
      row.notification_type,
      row.recipient_type,
      row.recipient_id,
      row.travel_date
    ].some(value =>
      String(value ?? "").toLowerCase().includes(query)
    );

    return statusMatches && searchMatches;
  }

  const visibleDrivers = drivers.filter(row => matches(row));
  const visibleDepartures = departures.filter(row => matches(row));
  const visibleDemand = demand.filter(row => matches(row, "booking_type"));
  const visibleNotifications = notifications.filter(row =>
    matches(row, "push_status")
  );

  const filterOptions =
    tab === "drivers"
      ? ["pending", "approved", "rejected", "suspended"]
      : tab === "departures"
      ? ["published", "confirmed", "boarding", "in_progress",
         "arrived", "completed", "cancelled"]
      : tab === "notifications"
      ? ["pending", "processing", "sent", "failed", "skipped"]
      : ["shared", "private"];

  return (
    <section className="space-y-5 text-white">

      <header className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#243951] to-[#1e2127] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#ff987a]">
              RouteX Mobility
            </p>
            <h1 className="mt-1 text-2xl font-black">Town Connect</h1>
            <p className="mt-1 text-xs text-slate-300">
              Regional transport control centre
            </p>
          </div>

          <button
            className={button}
            disabled={loading || saving || !adminKey}
            onClick={() => void refresh()}
          >
            <span className="flex items-center gap-2">
              <RefreshCw
                size={15}
                className={loading ? "animate-spin" : ""}
              />
              Refresh
            </span>
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className={
            "rounded-full px-3 py-1 text-xs font-bold " +
            (overview?.enabled === true
              ? "bg-emerald-500/10 text-emerald-400"
              : "bg-amber-500/10 text-amber-400")
          }>
            {overview
              ? overview.enabled === true
                ? "Service enabled"
                : "Service disabled"
              : "Service status unknown"}
          </span>

          {updated && (
            <span className="text-[11px] text-slate-400">
              Updated {dateTime(updated)}
            </span>
          )}
        </div>
      </header>

      <nav className="flex flex-wrap gap-2">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id);
              setFilter("all");
              setSearch("");
            }}
            className={
              "flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-bold " +
              (tab === id
                ? "bg-[#ff754d] text-[#17202c]"
                : "border border-white/10 bg-[#242830] text-slate-300")
            }
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>

      {!adminKey && (
        <Empty text="Enter your administrator access key to view Town Connect." />
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
          {loaded && (
            <p className="mt-1 text-xs">
              Previously loaded information may be outdated.
            </p>
          )}
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-xl bg-emerald-500/10 p-4 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      {loading && !loaded && (
        <Empty text="Loading Town Connect..." />
      )}

      {adminKey && loaded && (
        <>
          {tab !== "overview" && (
            <div className="flex flex-wrap gap-3">
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search records..."
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#1e2127] px-4 py-3 text-sm outline-none"
              />
              <select
                aria-label="Filter records"
                value={filter}
                onChange={e => setFilter(e.target.value)}
                className="rounded-xl border border-white/10 bg-[#1e2127] px-4 py-3 text-sm capitalize"
              >
                <option value="all">All records</option>
                {filterOptions.map(value => (
                  <option key={value} value={value}>
                    {value.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </div>
          )}

          {tab === "overview" && overview && (
            <>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
                <Metric label="Upcoming departures" value={overview.upcoming_departures} icon={CalendarDays} />
                <Metric label="Active journeys" value={overview.active_journeys} icon={CarFront} />
                <Metric label="Completed journeys" value={overview.completed_journeys} icon={CheckCircle2} />
                <Metric label="Reserved seats" value={overview.reserved_seats} icon={ClipboardList} />
                <Metric label="Passengers transported" value={overview.passengers_transported} icon={Users} />
                <Metric label="Completed fare value" value={money(overview.completed_fare_value)} icon={Wallet} />
                <Metric label="Requested passenger seats" value={overview.waiting_passengers} icon={Clock3} />
                <Metric label="Approved drivers" value={overview.approved_drivers} icon={Users} />
                <Metric label="Pending applications" value={overview.pending_applications} icon={ClipboardList} />
              </div>

              <div className={panel + " text-xs leading-relaxed text-slate-400"}>
                Completed fare value represents completed reservation
                fares, not verified cash received or RouteX revenue.
                Driver counts include existing regional approvals.
              </div>
            </>
          )}

          {tab === "drivers" && (
            <div className="space-y-3">
              {!visibleDrivers.length && (
                <Empty text="No matching regional driver applications." />
              )}

              {Array.from<DataRow>(
                (visibleDrivers as DataRow[]).reduce<Map<string, DataRow>>((groups, driver) => {
                  const key = JSON.stringify([
                    driver.driver_id,
                    ...[driver.origin_town, driver.destination_town].sort()
                  ]);
                  const previous = groups.get(key);

                  if (!previous ||
                      (driver.status === "pending" &&
                       previous.status !== "pending")) {
                    groups.set(key, driver);
                  }

                  return groups;
                }, new Map<string, DataRow>()).values()
              ).map(driver => (
                <article key={driver.id} className={panel}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-bold">{driver.full_name}</h3>
                      <p className="mt-1 text-sm text-slate-400">
                        {driver.origin_town} &harr; {driver.destination_town}
                      </p>
                    </div>
                    <Status value={driver.status} />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <Detail label="Vehicle" value={driver.vehicle_type} />
                    <Detail label="Capacity" value={driver.passenger_capacity} />
                    <Detail label="XL approved" value={driver.xl_approved ? "Yes" : "No"} />
                    <Detail label="Requested" value={dateTime(driver.requested_at)} />
                  </div>

                  {driver.admin_notes && (
                    <p className="mt-3 text-xs text-amber-300">
                      {driver.admin_notes}
                    </p>
                  )}

                  {driver.status === "pending" && (
                    <div className="mt-4 flex gap-3">
                      <button
                        disabled={saving || loading}
                        onClick={() => void decide(driver, "approved")}
                        className="rounded-xl bg-gradient-to-br from-[#36ef83] to-[#13c65b] px-5 py-2.5 text-xs font-bold text-[#064b25] shadow-[5px_5px_10px_#151922,-4px_-4px_9px_#394453] transition active:scale-95 active:shadow-inner disabled:opacity-40"
                      >
                        Approve
                      </button>
                      <button
                        disabled={saving || loading}
                        onClick={() => void decide(driver, "rejected")}
                        className="rounded-xl bg-red-500/10 px-5 py-2.5 text-xs font-bold text-red-300 disabled:opacity-40"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {tab === "departures" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                Latest 200 departures
              </p>

              {!visibleDepartures.length && (
                <Empty text="No matching regional departures." />
              )}

              {visibleDepartures.map(d => (
                <article key={d.id} className={panel}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-bold">
                        {d.origin_town} &rarr; {d.destination_town}
                      </h3>
                      <p className="mt-1 text-xs text-slate-400">
                        Departure #{d.id} - {dateTime(d.departure_at)}
                      </p>
                    </div>
                    <Status value={d.status} />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                    <Detail label="Driver" value={d.driver_name} />
                    <Detail label="Vehicle" value={d.vehicle_type} />
                    <Detail label="Category" value={d.vehicle_category} />
                    <Detail label="Seats offered" value={d.seats_offered} />
                    <Detail label="Occupied seats" value={d.occupied_seats} />
                    <Detail label="Available seats" value={d.available_seats} />
                    <Detail label="Minimum passengers" value={d.minimum_passengers} />
                    <Detail label="Seat fare" value={money(d.seat_fare)} />
                    <Detail label="Reservation fare value" value={money(d.fare_value)} />
                  </div>

                  {d.cancellation_reason && (
                    <p className="mt-4 rounded-xl bg-red-500/10 p-3 text-xs text-red-300">
                      {d.cancellation_reason}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}

          {tab === "demand" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                Waiting requests grouped by route, date and booking type.
              </p>

              {!visibleDemand.length && (
                <Empty text="No matching passenger travel requests." />
              )}

              {visibleDemand.map((d, index) => (
                <article
                  key={`${d.route_id}-${d.travel_date}-${d.preferred_category}-${d.booking_type}-${index}`}
                  className={panel}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-bold">
                        {d.origin_town} &rarr; {d.destination_town}
                      </h3>
                      <p className="mt-1 text-xs text-slate-400">
                        {String(d.travel_date).slice(0, 10)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#ff754d]/10 px-4 py-2 text-right">
                      <p className="text-xl font-black text-[#ff987a]">
                        {d.requested_seats}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Requested seats
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <Detail label="Requests" value={d.total_requests} />
                    <Detail label="Category" value={d.preferred_category} />
                    <Detail label="Booking type" value={d.booking_type} />
                  </div>
                </article>
              ))}
            </div>
          )}

          {tab === "notifications" && (
            <div className="space-y-4">
              {pushSummary && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {["total", "pending", "processing", "sent", "failed", "skipped"].map(name => (
                    <Metric
                      key={name}
                      label={name.charAt(0).toUpperCase() + name.slice(1)}
                      value={pushSummary[name]}
                      icon={Bell}
                    />
                  ))}
                </div>
              )}

              <p className="text-xs text-slate-400">
                Latest 100 notifications. Sent means accepted by Firebase,
                not confirmed delivery to a phone.
              </p>

              {!visibleNotifications.length && (
                <Empty text="No matching notification records." />
              )}

              {visibleNotifications.map(n => (
                <article key={n.id} className={panel}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold">{n.title}</h3>
                      <p className="mt-1 text-xs text-slate-400">
                        {dateTime(n.created_at)}
                      </p>
                    </div>
                    <Status value={n.push_status} />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <Detail label="Recipient" value={`${n.recipient_type} #${n.recipient_id}`} />
                    <Detail label="Attempts" value={n.push_attempts} />
                    <Detail label="In-app status" value={n.is_read ? "Read" : "Unread"} />
                    <Detail label="Sent at" value={dateTime(n.push_sent_at)} />
                  </div>

                  {n.push_last_error && (
                    <p className="mt-3 text-xs text-amber-300">
                      {n.push_last_error}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}