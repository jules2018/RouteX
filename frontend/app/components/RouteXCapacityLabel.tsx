import { Users } from "lucide-react";

export default function RouteXCapacityLabel({
  ride,
}: {
  ride: unknown;
}) {
  const data = ride as {
    passenger_count?: number | string | null;
    ride_category?: string;
  };

  const count = Number(data?.passenger_count);

  if (!Number.isInteger(count) || count < 1 || count > 6) {
    return null;
  }

  const isXL = data.ride_category === "xl";

  return (
    <span
      className={`mt-2 inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[10px] font-semibold ${
        isXL
          ? "bg-[#ff754d]/15 text-[#d9512e] dark:text-[#ff987b]"
          : "bg-slate-200 text-slate-700 dark:bg-[#394657] dark:text-slate-200"
      }`}
    >
      <Users size={13} />
      {isXL ? "RouteX XL" : "RouteX Normal"}
      <span>·</span>
      {count} {count === 1 ? "passenger" : "passengers"}
    </span>
  );
}