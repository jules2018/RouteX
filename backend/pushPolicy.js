function isPushAccountAllowed(role, accountId) {
  if (!["driver", "passenger"].includes(role)) return false;

  if (process.env.ROUTEX_PUSH_ENABLED !== "true") return false;

  if (process.env.ROUTEX_PUSH_PUBLIC_ENABLED === "true") return true;

  const key = role === "driver"
    ? "ROUTEX_PUSH_TEST_DRIVER_IDS"
    : "ROUTEX_PUSH_TEST_PASSENGER_IDS";

  return String(process.env[key] || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean)
    .includes(String(accountId));
}

module.exports = { isPushAccountAllowed };
