"use client";

import { useEffect, useState } from "react";

type Offer = {
  id: string;
  driver_id: string;
  driver_name: string | null;
  driver_profile_image: string | null;
  offered_fare: number | string | null;
  response: string;
  status: string;
  updated_at: string;
};

type NegotiationEvent = {
  id: string;
  event_type: string;
  driver_name: string | null;
  previous_fare: number | string | null;
  new_fare: number | string | null;
  created_at: string;
};

type Negotiation = {
  id: string;
  passenger_name: string | null;
  passenger_profile_image: string | null;
  pickup_address: string;
  dropoff_address: string;
  suggested_fare: number | string;
  passenger_offer: number | string;
  agreed_fare: number | string | null;
  selected_driver_name: string | null;
  booking_id: string | null;
  display_status: string;
  ride_type: string;
  passenger_count: number;
  created_at: string;
  expires_at: string;
  scheduled_pickup_at: string | null;
  driver_offers: Offer[];
  events: NegotiationEvent[];
};

const surface =
  "rounded-2xl border border-white/10 bg-[#18212f] shadow-[6px_6px_14px_#0c111a,-4px_-4px_12px_#263344]";

const money = (value: number | string | null) =>
  value == null ? "-" : `R${Number(value).toFixed(2)}`;

const dateTime = (value: string) =>
  new Date(value).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const readable = (value: string) =>
  value.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

const eventLabels: Record<string, string> = {
  request_created: "Passenger submitted offer",
  passenger_fare_revised: "Passenger revised fare",
  driver_accepted: "Driver accepted fare",
  driver_counteroffer: "Driver submitted counteroffer",
  driver_declined: "Driver declined",
  driver_selected: "Driver selected",
  passenger_rejected_counteroffer: "Passenger rejected counteroffer",
  offer_superseded: "Offer superseded",
  booking_confirmed: "Booking confirmed",
  request_cancelled: "Request cancelled",
  request_expired: "Request expired",
};

function Avatar({
  name,
  image,
  small = false,
}: {
  name: string | null;
  image: string | null;
  small?: boolean;
}) {
  const initials = (name || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map(word => word[0])
    .join("")
    .toUpperCase();

  return (
    <div className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-700 font-bold text-white ${
      small ? "h-9 w-9 text-xs" : "h-12 w-12 text-sm"
    }`}>
      {initials}
      {image && (
        <img
          src={image}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          onError={e => {
            e.currentTarget.style.display = "none";
          }}
        />
      )}
    </div>
  );
}

function Status({ status }: { status: string }) {
  const colors: Record<string, string> = {
    open: "bg-emerald-500/15 text-emerald-300",
    confirmed: "bg-blue-500/15 text-blue-300",
    cancelled: "bg-red-500/15 text-red-300",
    expired: "bg-slate-500/15 text-slate-300",
    awaiting_matching: "bg-amber-500/15 text-amber-300",
  };

  return (
    <span className={`rounded-full px-3 py-1 text-xs font-bold ${
      colors[status] || "bg-white/10 text-slate-300"
    }`}>
      {status === "open" ? "Negotiating" : readable(status)}
    </span>
  );
}

export default function LiveNegotiations({
  apiUrl,
  adminKey,
}: {
  apiUrl: string;
  adminKey: string;
}) {
  const [requests, setRequests] = useState<Negotiation[]>([]);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);

  useEffect(() => {
    setRequests([]);
    setLastUpdated("");
    setError("");
    setLoading(true);

    if (!adminKey) {
      setLoading(false);
      return;
    }

    let stopped = false;
    let timer: number | undefined;
    let controller: AbortController | undefined;

    async function refresh() {
      controller = new AbortController();

      try {
        const response = await fetch(
          `${apiUrl}/admin/live-negotiations`,
          {
            cache: "no-store",
            headers: {
              "X-RouteX-Admin-Key": adminKey,
            },
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          throw new Error(`Unable to load negotiations (${response.status})`);
        }

        const data = await response.json();

        if (!stopped) {
          setRequests(data.requests || []);
          setLastUpdated(data.server_time);
          setError("");
        }
      } catch (err) {
        if (!stopped) {
          setError(
            err instanceof Error ? err.message : "Unable to refresh"
          );
        }
      } finally {
        if (!stopped) {
          setLoading(false);
          timer = window.setTimeout(refresh, 3000);
        }
      }
    }

    void refresh();

    return () => {
      stopped = true;
      controller?.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [apiUrl, adminKey]);

  const active = requests.filter(
    r => r.display_status === "open"
  ).length;

  const confirmed = requests.filter(
    r => r.display_status === "confirmed"
  ).length;

  const counters = requests
    .filter(r => r.display_status === "open")
    .reduce(
      (total, r) =>
        total + r.driver_offers.filter(
          o => o.response === "counter" && o.status === "active"
        ).length,
      0
    );

  const visible = requests.filter(r => {
    if (filter !== "all" && r.display_status !== filter) return false;

    const text = [
      r.id,
      r.passenger_name,
      r.pickup_address,
      r.dropoff_address,
      r.selected_driver_name,
      ...r.driver_offers.map(o => o.driver_name),
    ].join(" ").toLowerCase();

    return text.includes(search.trim().toLowerCase());
  });

  const toggle = (id: string) =>
    setExpanded(previous =>
      previous.includes(id)
        ? previous.filter(value => value !== id)
        : [...previous, id]
    );

  return (
    <div className="space-y-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">
            RouteX Intelligence
          </p>
          <h1 className="mt-1 text-2xl font-bold">
            Live Negotiations
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Monitor passenger offers and driver responses.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className={`h-2.5 w-2.5 rounded-full ${
            error || !lastUpdated
              ? "bg-amber-400"
              : "animate-pulse bg-emerald-400"
          }`} />
          {error
            ? "Connection interrupted"
            : lastUpdated
              ? `Updated ${dateTime(lastUpdated)}`
              : "Connecting"}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Active negotiations", active, "text-emerald-400"],
          ["Active counteroffers", counters, "text-amber-400"],
          ["Confirmed requests", confirmed, "text-cyan-400"],
          ["Loaded requests", requests.length, "text-white"],
        ].map(([label, value, color]) => (
          <div key={label} className={`${surface} p-4`}>
            <p className="text-xs text-slate-400">{label}</p>
            <p className={`mt-2 text-3xl font-bold ${color}`}>
              {value}
            </p>
          </div>
        ))}
      </div>

      <p className="text-xs text-slate-500">
        Recent 30-day requests and active negotiations.
        Maximum 200 requests.
      </p>

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search passenger, driver or address..."
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-sm outline-none focus:border-cyan-400"
        />

        <select
          value={filter}
          onChange={e => setFilter(e.target.value)}
          className="rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-sm"
        >
          <option value="all">All negotiations</option>
          <option value="open">Active negotiations</option>
          <option value="awaiting_matching">Awaiting matching</option>
          <option value="confirmed">Confirmed</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
      </div>

      {!adminKey && (
        <p className="text-sm text-amber-300">
          Admin authentication is required.
        </p>
      )}

      {error && (
        <div className="rounded-xl bg-red-500/10 p-4 text-sm text-red-300">
          {error}. Previously loaded data may be outdated.
        </div>
      )}

      {loading && (
        <p className="py-6 text-center text-slate-400">
          Loading negotiations...
        </p>
      )}

      {!loading && !error && adminKey && visible.length === 0 && (
        <p className="py-8 text-center text-slate-400">
          No matching negotiations.
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        {visible.map(r => (
          <article key={r.id} className={`${surface} p-5`}>
            <div className="flex items-center gap-3">
              <Avatar
                name={r.passenger_name}
                image={r.passenger_profile_image}
              />
              <div className="min-w-0 flex-1">
                <h3 className="truncate font-bold">
                  {r.passenger_name || "Unknown passenger"}
                </h3>
                <p className="text-xs text-slate-400">
                  #{r.id} · {r.passenger_count || 1} passenger(s)
                </p>
              </div>
              <Status status={r.display_status} />
            </div>

            <div className="mt-4 space-y-2 text-sm">
              <div className="flex items-start gap-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                {r.pickup_address}
              </div>
              <div className="flex items-start gap-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange-400" />
                {r.dropoff_address}
              </div>
            </div>

            <div className="mt-3 text-xs text-slate-400">
              {r.ride_type === "scheduled" && r.scheduled_pickup_at
                ? `Scheduled: ${dateTime(r.scheduled_pickup_at)}`
                : `Requested: ${dateTime(r.created_at)}`}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-black/20 p-3 shadow-inner">
              <div>
                <p className="text-[11px] text-slate-400">Suggested</p>
                <p className="mt-1 font-bold">{money(r.suggested_fare)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Passenger offer</p>
                <p className="mt-1 font-bold text-cyan-300">
                  {money(r.passenger_offer)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Agreed fare</p>
                <p className="mt-1 font-bold text-emerald-300">
                  {money(r.agreed_fare)}
                </p>
              </div>
            </div>

            <div className="mt-5">
              <h4 className="mb-3 text-sm font-bold">
                Driver responses ({r.driver_offers.length})
              </h4>

              {r.driver_offers.length === 0 && (
                <p className="text-xs text-slate-400">
                  No recorded driver responses.
                </p>
              )}

              <div className="space-y-2">
                {r.driver_offers.map(o => (
                  <div
                    key={o.id}
                    className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.03] p-3"
                  >
                    <Avatar
                      small
                      name={o.driver_name}
                      image={o.driver_profile_image}
                    />

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {o.driver_name || "Unknown driver"}
                      </p>
                      <p className={`text-xs ${
                        o.response === "counter"
                          ? "text-amber-300"
                          : o.response === "accept"
                            ? "text-emerald-300"
                            : "text-red-300"
                      }`}>
                        {o.response === "counter"
                          ? "Counteroffer"
                          : readable(o.response)}
                        {" · "}{readable(o.status)}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-sm font-bold">
                        {money(o.offered_fare)}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {dateTime(o.updated_at)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {r.selected_driver_name && (
              <div className="mt-4 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-300">
                Selected driver: {r.selected_driver_name}
                {r.booking_id && ` · Booking #${r.booking_id}`}
              </div>
            )}

            <button
              type="button"
              onClick={() => toggle(r.id)}
              className="mt-4 w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-3 text-xs font-bold shadow-md hover:bg-slate-700"
            >
              {expanded.includes(r.id)
                ? "Hide negotiation timeline"
                : `View negotiation timeline (${r.events.length})`}
            </button>

            {expanded.includes(r.id) && (
              <div className="mt-4 space-y-4 border-l border-slate-600 pl-4">
                {r.events.length === 0 && (
                  <p className="text-xs text-slate-400">
                    No history recorded since event logging was enabled.
                  </p>
                )}

                {r.events.map(e => (
                  <div key={e.id} className="relative">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-cyan-400" />
                    <p className="text-xs text-slate-400">
                      {dateTime(e.created_at)}
                    </p>
                    <p className="mt-1 text-sm font-semibold">
                      {eventLabels[e.event_type] || readable(e.event_type)}
                    </p>
                    {e.driver_name && (
                      <p className="text-xs text-slate-400">
                        {e.driver_name}
                      </p>
                    )}
                    {e.new_fare != null && (
                      <p className="mt-1 text-sm font-bold text-cyan-300">
                        {e.previous_fare != null &&
                         Number(e.previous_fare) !== Number(e.new_fare)
                          ? `${money(e.previous_fare)} to `
                          : ""}
                        {money(e.new_fare)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}