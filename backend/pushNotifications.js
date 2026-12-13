const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getMessaging } = require("firebase-admin/messaging");
const pool = require("./db");
const { isPushAccountAllowed } = require("./pushPolicy");

function getPushMessaging() {
  if (process.env.ROUTEX_PUSH_ENABLED !== "true") {
    return null;
  }

  const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!credentials) {
    throw new Error("Firebase credentials not configured.");
  }

  const appName = "routex-push";

  const app = getApps().find(item => item.name === appName)
    || initializeApp({
      credential: cert(JSON.parse(credentials))
    }, appName);

  return getMessaging(app);
}

async function sendAccountPush({
  role,
  accountId,
  title,
  body,
  type,
  entityId,
  scheduledFare = false
}) {
  if (process.env.ROUTEX_PUSH_ENABLED !== "true") {
    return { sent: 0, disabled: true };
  }

  if (!["driver", "passenger"].includes(role)) {
    return { sent: 0 };
  }

  if (!Number.isSafeInteger(Number(accountId)) || Number(accountId) <= 0) {
    return { sent: 0 };
  }

  if (!isPushAccountAllowed(role, accountId)) {
    return { sent: 0, restricted: true };
  }

  try {
    const messaging = getPushMessaging();

    const column = role === "driver"
      ? "driver_id"
      : "passenger_id";

    const result = await pool.query(
      `SELECT id, device_token, app_version
       FROM public.routex_push_devices
       WHERE ${column} = $1
         AND enabled = true
         AND last_seen_at > now() - interval '7 days'`,
      [Number(accountId)]
    );

    if (scheduledFare) {
      const supportedVersions = String(
        process.env.ROUTEX_SCHEDULED_FARE_PUSH_VERSIONS || ""
      ).split(",").map(version => version.trim()).filter(Boolean);

      result.rows = result.rows.filter(device =>
        supportedVersions.includes(
          String(device.app_version || "").trim()
        )
      );
    }

    if (!result.rows.length) {
      return { sent: 0 };
    }

    let sent = 0;

    for (let i = 0; i < result.rows.length; i += 500) {
      const devices = result.rows.slice(i, i + 500);

      const response = await messaging.sendEachForMulticast({
        tokens: devices.map(device => device.device_token),

        notification: {
          title: String(title).slice(0, 100),
          body: String(body).slice(0, 200)
        },

        data: {
          type: String(type || "general"),
          role: String(role),
          account_id: String(accountId),
          entity_id: String(entityId || "")
        },

        android: {
          priority: "high",
          ttl: 120000,
          notification: {
            channelId: "routex_updates",
            sound: "default",
            visibility: "private"
          }
        }
      });

      sent += response.successCount;

      for (let index = 0; index < response.responses.length; index++) {
        const item = response.responses[index];

        if (item.success) continue;

        const errorCode = item.error?.code;

        if (
          errorCode === "messaging/registration-token-not-registered" ||
          errorCode === "messaging/invalid-registration-token"
        ) {
          await pool.query(
            `UPDATE public.routex_push_devices
             SET enabled = false,
                 disabled_at = now(),
                 updated_at = now()
             WHERE id = $1
               AND device_token = $2
               AND ${column} = $3`,
            [
              devices[index].id,
              devices[index].device_token,
              Number(accountId)
            ]
          );
        }
      }
    }

    return { sent };

  } catch (error) {
    console.error(
      "PUSH DELIVERY ERROR:",
      error.code || "delivery_failed"
    );

    return { sent: 0, failed: true };
  }
}

module.exports = { sendAccountPush };
