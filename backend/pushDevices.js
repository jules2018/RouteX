const pool = require("./db");
const { isPushAccountAllowed } = require("./pushPolicy");

function registerPushRoutes(app, authenticateDriver, authenticatePassenger) {
  function handler(role, unregister = false) {
    return async (req, res) => {
      res.set("Cache-Control", "no-store");

      const accountId = Number(
        role === "driver"
          ? req.authenticatedDriverId
          : req.authenticatedPassengerId
      );

      if (!Number.isSafeInteger(accountId) || accountId <= 0) {
        return res.status(403).json({ error: "Invalid account." });
      }

      const token = req.body?.device_token;

      if (
        typeof token !== "string" ||
        token.length < 20 ||
        token.length > 4096 ||
        /\s/.test(token)
      ) {
        return res.status(400).json({ error: "Invalid device token." });
      }

      const driverId = role === "driver" ? accountId : null;
      const passengerId = role === "passenger" ? accountId : null;

      try {
        if (unregister) {
          await pool.query(
            `UPDATE public.routex_push_devices
             SET enabled = false,
                 disabled_at = now(),
                 updated_at = now()
             WHERE device_token = $1
               AND driver_id IS NOT DISTINCT FROM $2::integer
               AND passenger_id IS NOT DISTINCT FROM $3::integer`,
            [token, driverId, passengerId]
          );

          return res.json({ success: true });
        }

        if (process.env.ROUTEX_PUSH_ENABLED !== "true") {
          return res.status(503).json({
            error: "Push notifications are not enabled yet."
          });
        }

        if (!isPushAccountAllowed(role, accountId)) {
          return res.status(403).json({
            error: "Push notifications are currently in pilot testing."
          });
        }

        const rate = await pool.query(
          "SELECT public.check_routex_auth_rate_limit($1, $2) AS allowed",
          ["push_register:" + role + ":" + accountId, 30]
        );

        if (rate.rows[0]?.allowed !== true) {
          return res.status(429).json({
            error: "Too many registration attempts. Try again later."
          });
        }

        const version = String(req.body?.app_version || "")
          .slice(0, 50);

        await pool.query(
          `INSERT INTO public.routex_push_devices
             (driver_id, passenger_id, device_token,
              platform, app_version, enabled)
           VALUES ($1, $2, $3, 'android', $4, true)
           ON CONFLICT (device_token)
           DO UPDATE SET
             driver_id = EXCLUDED.driver_id,
             passenger_id = EXCLUDED.passenger_id,
             app_version = EXCLUDED.app_version,
             enabled = true,
             disabled_at = NULL,
             updated_at = now(),
             last_seen_at = now()`,
          [driverId, passengerId, token, version]
        );

        return res.json({ success: true });
      } catch (error) {
        console.error("PUSH DEVICE ERROR:", error.code || "unknown");

        return res.status(503).json({
          error: "Notification registration temporarily unavailable."
        });
      }
    };
  }

  app.post(
    "/push/driver/register",
    authenticateDriver,
    handler("driver")
  );

  app.post(
    "/push/driver/unregister",
    authenticateDriver,
    handler("driver", true)
  );

  app.post(
    "/push/passenger/register",
    authenticatePassenger,
    handler("passenger")
  );

  app.post(
    "/push/passenger/unregister",
    authenticatePassenger,
    handler("passenger", true)
  );
}

module.exports = { registerPushRoutes };
