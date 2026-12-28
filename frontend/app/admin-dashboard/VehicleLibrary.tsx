"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

type Illustration = {
  id: number;
  vehicle_model: string;
  vehicle_color: string;
  asset_key: string;
  model_aliases: string[];
  profile_image_url: string;
  tracking_image_url: string;
  is_active: boolean;
};

type MissingDriver = {
  id: number;
  full_name: string;
  vehicle_type: string;
  vehicle_color: string;
  operating_town: string;
};

type LibraryData = {
  illustrations: Illustration[];
  missing_drivers: MissingDriver[];
  total_drivers: number;
  matched_drivers: number;
};

const panel =
  "rounded-2xl bg-[#edf3fa] p-5 text-slate-800 shadow-[6px_6px_14px_#cbd5e1,-6px_-6px_14px_#ffffff]";

const field =
  "w-full rounded-xl bg-white px-4 py-3 text-sm text-slate-800 outline-none border border-slate-200";

function ImagePreview({ file }: { file: File | null }) {
  const [url, setUrl] = useState("");

  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);

    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return (
    <div className="flex h-36 items-center justify-center rounded-xl bg-white">
      {url ? (
        <img
          src={url}
          alt="Upload preview"
          className="h-full w-full object-contain p-3"
        />
      ) : (
        <span className="text-xs text-slate-400">
          No image selected
        </span>
      )}
    </div>
  );
}

export default function VehicleLibrary({
  apiUrl,
  adminKey
}: {
  apiUrl: string;
  adminKey: string;
}) {
  const [data, setData] = useState<LibraryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [model, setModel] = useState("");
  const [color, setColor] = useState("");
  const [aliases, setAliases] = useState("");
  const [profile, setProfile] = useState<File | null>(null);
  const [tracking, setTracking] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${apiUrl}/admin/vehicle-library`,
        {
          cache: "no-store",
          headers: {
            "X-RouteX-Admin-Key": adminKey
          }
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Library unavailable");
      }

      setData(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load library"
      );
    } finally {
      setLoading(false);
    }
  }, [apiUrl, adminKey]);

  useEffect(() => {
    void load();
  }, [load]);

  function openForm(driver?: MissingDriver) {
    setModel(driver?.vehicle_type || "");
    setColor(driver?.vehicle_color || "");
    setAliases("");
    setProfile(null);
    setTracking(null);
    setSuccess("");
    setError("");
    setShowForm(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (saving) return;

    if (!profile || !tracking) {
      setError("Select both vehicle illustrations.");
      return;
    }

    if ([profile, tracking].some(file => file.size > 2097152)) {
      setError("Each image must be smaller than 2 MB.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const form = new FormData();

      form.append("vehicle_model", model.trim());
      form.append("vehicle_color", color.trim());
      form.append("model_aliases", aliases.trim());
      form.append("profile", profile);
      form.append("tracking", tracking);

      const response = await fetch(
        `${apiUrl}/admin/vehicle-library`,
        {
          method: "POST",
          headers: {
            "X-RouteX-Admin-Key": adminKey
          },
          body: form
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Upload failed");
      }

      setSuccess("Vehicle illustration saved successfully.");
      setShowForm(false);
      setProfile(null);
      setTracking(null);

      await load();

    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save illustration"
      );
    } finally {
      setSaving(false);
    }
  }

  const illustrations = (data?.illustrations || []).filter(item =>
    `${item.vehicle_model} ${item.vehicle_color} ${(item.model_aliases || []).join(" ")}`
      .toLowerCase()
      .includes(search.toLowerCase().trim())
  );

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Vehicle Library</h2>
          <p className="mt-1 text-sm opacity-70">
            Manage reusable passenger and tracking illustrations.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => void load()}
            disabled={loading || saving}
            className="rounded-xl bg-slate-200 px-4 py-3 text-sm font-semibold text-slate-700"
          >
            Refresh
          </button>

          <button
            onClick={() => openForm()}
            disabled={saving}
            className="rounded-xl bg-teal-600 px-4 py-3 text-sm font-semibold text-white"
          >
            + Add Illustration
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-100 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      {success && (
        <div role="status" className="rounded-xl bg-emerald-100 p-4 text-sm text-emerald-800">
          {success}
        </div>
      )}

      {loading && (
        <p className="text-sm opacity-70">Loading vehicle library...</p>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ["Active illustrations", data?.illustrations.filter(i => i.is_active).length],
          ["Registered drivers", data?.total_drivers],
          ["Matched drivers", data?.matched_drivers],
          ["Missing exact match", data?.missing_drivers.length]
        ].map(([label, value]) => (
          <div key={label} className={panel}>
            <p className="text-xs font-semibold text-slate-500">
              {label}
            </p>
            <p className="mt-2 text-3xl font-bold">
              {value ?? "-"}
            </p>
          </div>
        ))}
      </div>

      {showForm && (
        <form onSubmit={save} className={`${panel} space-y-4`}>
          <h3 className="text-lg font-bold">
            Add vehicle illustration
          </h3>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-2 text-sm font-semibold">
              <span>Vehicle model</span>
              <input
                required
                maxLength={100}
                value={model}
                onChange={e => setModel(e.target.value)}
                placeholder="Renault Triber"
                className={field}
              />
            </label>

            <label className="space-y-2 text-sm font-semibold">
              <span>Vehicle colour</span>
              <input
                required
                maxLength={50}
                value={color}
                onChange={e => setColor(e.target.value)}
                placeholder="White"
                className={field}
              />
            </label>
          </div>

          <label className="block space-y-2 text-sm font-semibold">
            <span>Alternative model names</span>
            <input
              value={aliases}
              onChange={e => setAliases(e.target.value)}
              placeholder="Separate alternative names with commas"
              className={field}
            />
          </label>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-3 text-sm font-semibold">
              <span>Profile illustration</span>
              <ImagePreview file={profile} />
              <input
                required
                type="file"
                accept="image/webp,image/png,image/jpeg"
                onChange={e => setProfile(e.target.files?.[0] || null)}
                className={field}
              />
            </label>

            <label className="space-y-3 text-sm font-semibold">
              <span>Top-down tracking illustration</span>
              <ImagePreview file={tracking} />
              <input
                required
                type="file"
                accept="image/webp,image/png,image/jpeg"
                onChange={e => setTracking(e.target.files?.[0] || null)}
                className={field}
              />
            </label>
          </div>

          <p className="text-xs text-slate-500">
            WebP, PNG or JPG. Maximum 2 MB per image.
            Tracking illustrations should face upwards.
          </p>

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-600 px-5 py-3 font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Illustration"}
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => setShowForm(false)}
              className="rounded-xl bg-slate-200 px-5 py-3 text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <section className={panel}>
        <h3 className="text-lg font-bold">
          Drivers missing exact illustrations
        </h3>

        <p className="mb-4 mt-1 text-sm text-slate-500">
          Optional artwork improvements. Drivers can still accept bookings.
        </p>

        {data && data.missing_drivers.length === 0 && (
          <p className="text-sm text-emerald-700">
            All registered drivers have matching illustrations.
          </p>
        )}

        <div className="space-y-3">
          {data?.missing_drivers.map(driver => (
            <div
              key={driver.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4"
            >
              <div>
                <p className="font-semibold">{driver.full_name}</p>
                <p className="text-sm text-slate-600">
                  {driver.vehicle_color} {driver.vehicle_type}
                </p>
                <p className="text-xs text-slate-400">
                  {driver.operating_town}
                </p>
              </div>

              <button
                onClick={() => openForm(driver)}
                disabled={saving}
                className="rounded-xl bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-700"
              >
                + Add Illustration
              </button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold">
            Registered illustrations ({illustrations.length})
          </h3>

          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search model or colour"
            className={`${field} max-w-xs`}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {illustrations.map(item => (
            <article key={item.id} className={panel}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h4 className="font-bold capitalize">
                  {item.vehicle_model}
                </h4>

                <span className="rounded-full bg-white px-3 py-1 text-xs">
                  {item.is_active ? "Active" : "Inactive"}
                </span>
              </div>

              <p className="mb-3 text-sm capitalize text-slate-500">
                {item.vehicle_color}
              </p>

              <div className="grid grid-cols-2 gap-3">
                {[
                  ["Profile", item.profile_image_url],
                  ["Tracking", item.tracking_image_url]
                ].map(([label, url]) => (
                  <div key={label}>
                    <div className="rounded-xl bg-white p-2">
                      <img
                        src={url}
                        alt={`${item.vehicle_model} ${label}`}
                        loading="lazy"
                        className="h-28 w-full object-contain"
                      />
                    </div>

                    <p className="mt-2 text-center text-xs text-slate-500">
                      {label}
                    </p>
                  </div>
                ))}
              </div>

              {!!item.model_aliases?.length && (
                <p className="mt-3 text-xs text-slate-500">
                  Also matches: {item.model_aliases.join(", ")}
                </p>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}