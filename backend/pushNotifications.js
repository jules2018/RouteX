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

    const isTownConnectAlert =
      String(type || "").startsWith("town_connect_");

    const isBookingAlert =
      isTownConnectAlert ||
      (
        role === "driver" &&
        ["new_fare_request", "new_delivery"].includes(type)
      );

    const bookingDevices = result.rows.filter(device => {
      return isBookingAlert &&
        ["20.15", "20.16"].includes(String(device.app_version || "").trim());
    });

    const bookingDeviceIds = new Set(
      bookingDevices.map(device => device.id)
    );

    const standardDevices = result.rows.filter(
      device => !bookingDeviceIds.has(device.id)
    );

    const batches = [];

    for (const group of [
      {
        devices: bookingDevices,
        channelId: "routex_booking_alerts",
        sound: "routex_booking"
      },
      {
        devices: standardDevices,
        channelId: "routex_updates",
        sound: "default"
      }
    ]) {
      for (let i = 0; i < group.devices.length; i += 500) {
        batches.push({
          devices: group.devices.slice(i, i + 500),
          channelId: group.channelId,
          sound: group.sound
        });
      }
    }

    for (const batch of batches) {
      const { devices, channelId, sound } = batch;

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
            channelId: channelId,
            sound: sound,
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
