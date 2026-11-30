"use client";

import { Minus, Plus, Users, CarFront } from "lucide-react";
import { useState } from "react";

type Props = {
  passengerCount: number;
  onChange: (count: number) => void;
  disabled?: boolean;
};

export default function RouteXPassengerCapacity({
  passengerCount,
  onChange,
  disabled = false,
}: Props) {
  const isXL = passengerCount >= 5;
  const [failedImage, setFailedImage] = useState("");

  const image = isXL
    ? "/images/routex-xl.webp"
    : "/images/routex-normal.webp";

  return (
    <section className="mt-3 rounded-[20px] border border-white/80 bg-[#e9edf4] p-3 shadow-[6px_6px_15px_#c7cbd4,-6px_-6px_15px_#ffffff] dark:border-[#424b59] dark:bg-[#292e37] dark:shadow-none">

      <div className="flex items-center gap-2">
        <Users size={18} className="text-[#ff754d]" />

        <div className="flex-1">
          <p className="text-xs font-bold text-slate-800 dark:text-white">How many passengers?</p>
          <p className="text-[10px] text-slate-500 dark:text-white/50">
            Including children
          </p>
        </div>

        <button
          type="button"
          aria-label="Remove passenger"
          disabled={disabled || passengerCount <= 1}
          onClick={() => onChange(passengerCount - 1)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/80 bg-gradient-to-br from-[#f7f9fc] to-[#dce2eb] text-slate-700 shadow-[3px_3px_6px_#c1c7d2,-3px_-3px_6px_#ffffff] transition-all active:scale-95 disabled:opacity-50 dark:border-[#454d59] dark:from-[#414854] dark:to-[#303641] dark:text-white dark:shadow-[3px_3px_6px_#1c2027,-2px_-2px_5px_#414854]"
        >
          <Minus size={15} />
        </button>

        <span
          aria-live="polite"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e3e8f0] text-lg font-bold text-slate-800 shadow-[inset_3px_3px_6px_#c7cdd8,inset_-3px_-3px_6px_#ffffff] dark:bg-[#252a33] dark:text-white dark:shadow-[inset_3px_3px_6px_#191d24,inset_-2px_-2px_5px_#3b424d]"
        >
          {passengerCount}
        </span>

        <button
          type="button"
          aria-label="Add passenger"
          disabled={disabled || passengerCount >= 6}
          onClick={() => onChange(passengerCount + 1)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#ffab91] bg-gradient-to-br from-[#ff9878] to-[#f45e38] text-white shadow-[3px_3px_7px_#c1c7d2,-3px_-3px_6px_#ffffff,inset_0_1px_2px_#ffffff60] transition-all active:scale-95 disabled:opacity-50 dark:shadow-[3px_3px_7px_#1c2027,-2px_-2px_5px_#414854]"
        >
          <Plus size={15} />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-3 rounded-xl bg-white/60 p-2 dark:bg-[#343943]">

        <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white">
          {failedImage !== image ? (
            <img
              src={image}
              alt={isXL ? "Example XL vehicle" : "Example standard vehicle"}
              className="h-full w-full object-contain"
              onError={() => setFailedImage(image)}
            />
          ) : (
            <CarFront size={36} className="text-slate-500" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-800 dark:text-white">
            {isXL ? "RouteX XL" : "RouteX Normal"}
          </p>

          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-white/65">
            {isXL ? "5-6 passengers" : "1-4 passengers"}
          </p>
        </div>
      </div>

      <p className="mt-2 text-[9px] text-slate-400 dark:text-white/40">
        Vehicle shown is an example.
      </p>

    </section>
  );
}