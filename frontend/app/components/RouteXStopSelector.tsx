"use client";

import { useEffect, useState } from "react";

export type RouteXStop = {
  address: string;
  area: string;
  lat: number;
  lng: number;
};

type Props = {
  stops: RouteXStop[];
  onChange: (stops: RouteXStop[]) => void;
  apiUrl: string;
  token?: string;
  disabled?: boolean;
};

export default function RouteXStopSelector({
  stops, onChange, apiUrl, token, disabled
}: Props) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setResults([]);
    setError("");
    setBusy(false);

    if (!searching || query.trim().length < 3) return;

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setBusy(true);

      try {
        const q = encodeURIComponent(query.trim());

        const response = await fetch(
          `${apiUrl}/addresses/search?q=${q}`,
          { signal: controller.signal }
        );

        if (!response.ok) throw new Error("Search unavailable");

        const data = await response.json();
        const publicResults = Array.isArray(data)
          ? data
          : data.results || data.items || [];

        let saved: any[] = [];

        if (token) {
          try {
            const response = await fetch(
              `${apiUrl}/passenger/saved-locations?q=${q}`,
              {
                signal: controller.signal,
                headers: { Authorization: `Bearer ${token}` }
              }
            );

            if (response.ok) {
              const data = await response.json();
              if (Array.isArray(data)) saved = data;
            }
          } catch (_) {}
        }

        if (!controller.signal.aborted) {
          setResults([...saved, ...publicResults].filter(item =>
            item.address &&
            item.lat != null &&
            item.lng != null &&
            Number.isFinite(Number(item.lat)) &&
            Number.isFinite(Number(item.lng)) &&
            Math.abs(Number(item.lat)) <= 90 &&
            Math.abs(Number(item.lng)) <= 180
          ));
        }
      } catch (_) {
        if (!controller.signal.aborted) {
          setError("Address search unavailable. Try again.");
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, searching, apiUrl, token]);

  const move = (index: number, direction: number) => {
    const target = index + direction;
    if (target < 0 || target >= stops.length) return;

    const next = [...stops];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="bg-[#e9edf5] px-5 py-2 dark:bg-[#242b39]">
      {stops.map((stop, index) => (
        <div
          key={index}
          className="flex items-center gap-3 border-b border-black/5 py-3 dark:border-white/10"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ed704d] text-[11px] font-bold text-white">
            {index + 1}
          </span>

          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-wider opacity-60">
              Stop {index + 1}
            </p>
            <p className="mt-1 break-words text-[13px] font-medium">
              {stop.address}
            </p>
          </div>

          <div className="flex shrink-0 gap-1">
            <button type="button"
              aria-label="Move stop up"
              disabled={disabled || index === 0}
              onClick={() => move(index, -1)}
              className="h-8 w-7 rounded-lg bg-[#ed704d]/15 text-lg font-bold text-[#c94e2d] hover:bg-[#ed704d]/25 disabled:bg-black/5 disabled:text-slate-500 disabled:opacity-100 disabled:cursor-not-allowed dark:text-[#ff9675] dark:disabled:bg-white/10 dark:disabled:text-slate-400">
              {"\u2191"}
            </button>

            <button type="button"
              aria-label="Move stop down"
              disabled={disabled || index === stops.length - 1}
              onClick={() => move(index, 1)}
              className="h-8 w-7 rounded-lg bg-[#ed704d]/15 text-lg font-bold text-[#c94e2d] hover:bg-[#ed704d]/25 disabled:bg-black/5 disabled:text-slate-500 disabled:opacity-100 disabled:cursor-not-allowed dark:text-[#ff9675] dark:disabled:bg-white/10 dark:disabled:text-slate-400">
              {"\u2193"}
            </button>

            <button type="button"
              aria-label="Remove stop"
              disabled={disabled}
              onClick={() => onChange(stops.filter((_, i) => i !== index))}
              className="h-8 w-7 rounded-lg text-lg text-[#ed704d] disabled:opacity-20">
              {"\u00d7"}
            </button>
          </div>
        </div>
      ))}

      {stops.length < 3 && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setSearching(!searching);
            setQuery("");
          }}
          className="flex w-full items-center gap-3 py-3 text-left text-[12px] font-semibold text-[#ed704d] disabled:opacity-40"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#ed704d] text-lg">
            {searching ? "-" : "+"}
          </span>
          {searching ? "Close search" : "Add a stop"}
        </button>
      )}

      {searching && stops.length < 3 && !disabled && (
        <div className="mb-3 rounded-[14px] bg-white/60 p-3 dark:bg-black/15">
          <input
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search for a stop"
            className="w-full rounded-xl bg-white px-3 py-3 text-[13px] outline-none dark:bg-[#292e37]"
          />

          {busy && (
            <p className="p-2 text-xs opacity-60">Searching...</p>
          )}

          {error && (
            <p className="p-2 text-xs text-red-500">{error}</p>
          )}

          {!busy && !error && query.trim().length >= 3 && !results.length && (
            <p className="p-2 text-xs opacity-60">No matching addresses.</p>
          )}

          <div className="max-h-56 overflow-y-auto">
            {results.map((item, index) => (
              <button
                type="button"
                key={index}
                onClick={() => {
                  if (stops.length >= 3) return;

                  onChange([...stops, {
                    address: String(item.address),
                    area: String(item.area_name || ""),
                    lat: Number(item.lat),
                    lng: Number(item.lng)
                  }]);

                  setSearching(false);
                  setQuery("");
                }}
                className="block w-full border-b border-black/5 px-2 py-3 text-left dark:border-white/10"
              >
                <p className="text-[13px] font-medium">{item.address}</p>
                <p className="text-[10px] opacity-60">{item.area_name}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}