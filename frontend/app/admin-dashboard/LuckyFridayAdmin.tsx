"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Gift, Trophy, Users, Wallet, Clock3,
  RefreshCw, CheckCircle2, CalendarDays
} from "lucide-react";
import { API_URL } from "../lib/api";

type Amount = number | string;

type GiveawayDraw = {
  draw_id: string;
  draw_date: string;
  draw_at: string;
  drawn_at: string | null;
  prize_amount: Amount;
  status: string;
  winner_name: string | null;
  total_entries: number;
};

type GiveawayData = {
  backend_enabled: boolean;
  database_enabled: boolean;
  settings: {
    prize_amount: Amount;
    draw_day: number;
    draw_time: string;
    reward_validity_days: number;
  } | null;
  draws: GiveawayDraw[];
  statistics: {
    total_rewards: number;
    available_rewards: number;
    reserved_rewards: number;
    redeemed_rewards: number;
    expired_rewards: number;
    total_prize_value: Amount;
    available_prize_value: Amount;
  };
  finances: {
    total_reimbursements: number;
    pending_reimbursements: number;
    paid_reimbursements: number;
    total_giveaway_expenses: Amount;
    pending_amount: Amount;
    paid_amount: Amount;
  };
};

const money = (value: Amount = 0) =>
  `R${Number(value).toFixed(2)}`;

const formatDate = (value: string) =>
  new Date(value).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "medium",
    timeStyle: "short"
  });

const days = [
  "", "Monday", "Tuesday", "Wednesday",
  "Thursday", "Friday", "Saturday", "Sunday"
];

export default function LuckyFridayAdmin({
  adminKey
}: {
  adminKey: string;
}) {
  const [data, setData] = useState<GiveawayData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!adminKey) {
      setData(null);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/admin/giveaway`,
        {
          cache: "no-store",
          headers: {
            "X-RouteX-Admin-Key": adminKey
          },
          signal
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to load Lucky Friday."
        );
      }

      if (!signal?.aborted) {
        setData(result);
      }

    } catch (err) {
      if (!signal?.aborted) {
        setData(null);
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load Lucky Friday."
        );
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const timer = setInterval(
      () => setNow(Date.now()), 1000
    );
    return () => clearInterval(timer);
  }, []);

  const enabled = Boolean(
    data?.backend_enabled && data?.database_enabled
  );

  const upcoming = data?.draws
    .filter(draw =>
      draw.status === "open" &&
      new Date(draw.draw_at).getTime() > now
    )
    .sort((a, b) =>
      new Date(a.draw_at).getTime() -
      new Date(b.draw_at).getTime()
    )[0];

  const remaining = upcoming
    ? Math.max(
        0,
        Math.floor(
          (new Date(upcoming.draw_at).getTime() - now) / 1000
        )
      )
    : 0;

  const countdown = [
    `${Math.floor(remaining / 86400)}d`,
    `${Math.floor((remaining % 86400) / 3600)}h`,
    `${Math.floor((remaining % 3600) / 60)}m`,
    `${remaining % 60}s`
  ].join(" ");

  const stats = data?.statistics;
  const finances = data?.finances;

  const metrics = [
    {
      label: "Current entries",
      value: upcoming?.total_entries ?? 0,
      icon: Users
    },
    {
      label: "Rewards issued",
      value: stats?.total_rewards ?? 0,
      icon: Gift
    },
    {
      label: "Available",
      value: stats?.available_rewards ?? 0,
      icon: Gift
    },
    {
      label: "Reserved",
      value: stats?.reserved_rewards ?? 0,
      icon: Clock3
    },
    {
      label: "Redeemed",
      value: stats?.redeemed_rewards ?? 0,
      icon: CheckCircle2
    },
    {
      label: "Expired",
      value: stats?.expired_rewards ?? 0,
      icon: CalendarDays
    }
  ];

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
            Passenger rewards
          </p>
          <h2 className="mt-1 text-2xl font-black text-slate-900">
            Lucky Friday
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Weekly competitions, winners and giveaway expenses.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={!adminKey || loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold disabled:opacity-50"
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>

      {!adminKey ? (
        <p className="rounded-2xl bg-white p-5 text-sm">
          Enter your admin access key to view Lucky Friday.
        </p>
      ) : error ? (
        <p role="alert" className="rounded-2xl bg-red-50 p-5 text-sm text-red-700">
          {error}
        </p>
      ) : !data ? (
        <p className="p-5 text-sm text-slate-500">
          Loading Lucky Friday...
        </p>
      ) : (
        <>
          <div className="rounded-[22px] bg-slate-900 p-6 text-white">
            <div className="flex items-center justify-between">
              <Gift size={28} className="text-[#ff754d]" />

              <span className={`rounded-full px-3 py-1 text-xs font-bold ${
                enabled
                  ? "bg-green-500/20 text-green-300"
                  : "bg-orange-500/20 text-orange-300"
              }`}>
                {enabled ? "Active" : "Disabled"}
              </span>
            </div>

            <p className="mt-5 text-xs uppercase tracking-widest text-slate-400">
              Weekly prize
            </p>

            <h3 className="mt-1 text-4xl font-black text-[#ff754d]">
              {money(data.settings?.prize_amount)}
            </h3>

            <p className="mt-2 text-sm text-slate-300">
              {days[data.settings?.draw_day ?? 5]} at{" "}
              {data.settings?.draw_time?.slice(0, 5) ?? "12:00"}
              {" "}SA time
            </p>

            <p className="mt-1 text-xs text-slate-400">
              Reward validity: {data.settings?.reward_validity_days} days
            </p>

            <div className="mt-5 border-t border-slate-700 pt-4">
              <p className="text-xs text-slate-400">
                Next competition
              </p>
              <p className="mt-1 font-bold">
                {!enabled
                  ? "Competition disabled"
                  : upcoming
                    ? countdown
                    : "Awaiting next competition"}
              </p>
              {upcoming && (
                <p className="mt-1 text-xs text-slate-400">
                  {formatDate(upcoming.draw_at)}
                </p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-400">
              <span>
                Backend: {data.backend_enabled ? "On" : "Off"}
              </span>
              <span>
                Database: {data.database_enabled ? "On" : "Off"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {metrics.map(item => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-[20px] border border-slate-200 bg-white p-4"
                >
                  <Icon size={18} className="text-[#ff754d]" />
                  <p className="mt-3 text-xs text-slate-500">
                    {item.label}
                  </p>
                  <p className="mt-1 text-2xl font-black text-slate-900">
                    {item.value}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="rounded-[22px] border border-slate-200 bg-white p-5">
            <h3 className="flex items-center gap-2 font-black text-slate-900">
              <Wallet size={19} className="text-[#ff754d]" />
              Giveaway finances
            </h3>

            <div className="mt-4 grid grid-cols-2 gap-4">
              {[
                ["Prizes issued", money(stats?.total_prize_value)],
                ["Actual expenses", money(finances?.total_giveaway_expenses)],
                ["Outstanding", money(finances?.pending_amount)],
                ["Paid to drivers", money(finances?.paid_amount)]
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-slate-50 p-4">
                  <p className="text-xs text-slate-500">{label}</p>
                  <p className="mt-1 text-lg font-black text-slate-900">
                    {value}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[22px] border border-slate-200 bg-white p-5">
            <h3 className="flex items-center gap-2 font-black text-slate-900">
              <Trophy size={19} className="text-[#ff754d]" />
              Competition history
            </h3>

            {data.draws.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No competitions recorded yet.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {data.draws.map(draw => (
                  <article
                    key={draw.draw_id}
                    className="rounded-xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900">
                        {formatDate(draw.draw_at)}
                      </p>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold capitalize">
                        {draw.status.replace(/_/g, " ")}
                      </span>
                    </div>

                    <p className="mt-2 text-sm text-slate-600">
                      {draw.total_entries} entries · {money(draw.prize_amount)}
                    </p>

                    {draw.winner_name && (
                      <p className="mt-2 text-sm font-bold text-green-700">
                        Winner: {draw.winner_name}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}