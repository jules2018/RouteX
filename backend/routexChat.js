const { sendAccountPush } = require("./pushNotifications");

module.exports = function registerRouteXChat(
  app,
  pool,
  authenticatePackagePassenger,
  authenticateDriver
) {
  function chatEnabled(req, res, next) {
    if (process.env.ROUTEX_CHAT_ENABLED !== "true") {
      return res.status(503).json({
        error: "RouteX Chat is not yet available."
      });
    }
    next();
  }

  function validId(value) {
    return /^[1-9]\d*$/.test(String(value)) &&
      Number.isSafeInteger(Number(value)) &&
      Number(value) <= 2147483647;
  }

  function chatHandler(role, action) {
    return async (req, res) => {
      const bookingId = req.params.bookingId;

      const actorId = role === "passenger"
        ? req.authenticatedPassengerId
        : req.authenticatedDriverId;

      if (!validId(bookingId) || !validId(actorId)) {
        return res.status(400).json({
          error: "Invalid booking or identity."
        });
      }

      let message;

      if (action === "send") {
        message = typeof req.body?.message === "string"
          ? req.body.message.trim()
          : "";

        if (!message || Array.from(message).length > 2000) {
          return res.status(400).json({
            error: "Enter a message of 1 to 2000 characters."
          });
        }
      }

      let client;

      try {
        client = await pool.connect();
        await client.query("BEGIN");

        const bookingResult = await client.query(
          `SELECT id, passenger_id, assigned_driver_id,
                  booking_status, trip_status
           FROM public.trip_bookings
           WHERE id = $1
           FOR UPDATE`,
          [bookingId]
        );

        const booking = bookingResult.rows[0];

        const ownerId = role === "passenger"
          ? booking?.passenger_id
          : booking?.assigned_driver_id;

        if (!booking || Number(ownerId) !== Number(actorId)) {
          await client.query("ROLLBACK");

          return res.status(404).json({
            error: "Conversation not available."
          });
        }

        const activeStatuses = ["Accepted", "In Progress"];

        if (
          !activeStatuses.includes(booking.trip_status) ||
          !activeStatuses.includes(booking.booking_status)
        ) {
          await client.query("ROLLBACK");

          return res.status(409).json({
            error: "This conversation is closed."
          });
        }

        const sessionResult = await client.query(
          `SELECT id
           FROM public.routex_chat_sessions
           WHERE booking_id = $1
             AND passenger_id = $2
             AND driver_id = $3
             AND closed_at IS NULL
           FOR UPDATE`,
          [
            bookingId,
            booking.passenger_id,
            booking.assigned_driver_id
          ]
        );

        const session = sessionResult.rows[0];

        if (!session) {
          await client.query("ROLLBACK");

          return res.status(409).json({
            error: "No active conversation."
          });
        }

        let response;

        if (action === "send" || action === "read") {
          if (String(req.body?.chat_session_id) !== String(session.id)) {
            await client.query("ROLLBACK");

            return res.status(409).json({
              error: "Conversation changed. Please refresh the chat."
            });
          }
        }

        if (action === "send") {
          const rateResult = await client.query(
            `SELECT
               COUNT(*) FILTER (
                 WHERE created_at >= NOW() - INTERVAL '1 minute'
               )::integer AS minute_count,
               COUNT(*)::integer AS hour_count
             FROM public.trip_messages
             WHERE chat_session_id = $1
               AND sender_type = $2
               AND sender_id = $3
               AND created_at >= NOW() - INTERVAL '1 hour'`,
            [session.id, role, actorId]
          );

          const rate = rateResult.rows[0];

          if (rate.minute_count >= 15 || rate.hour_count >= 150) {
            await client.query("ROLLBACK");

            res.set("Retry-After",
              rate.hour_count >= 150 ? "3600" : "60"
            );

            return res.status(429).json({
              error: "Too many messages. Please wait before sending again."
            });
          }

          const result = await client.query(
            `INSERT INTO public.trip_messages (
               booking_id,
               chat_session_id,
               sender_type,
               sender_id,
               message,
               is_read
             )
             VALUES ($1, $2, $3, $4, $5, FALSE)
             RETURNING id, sender_type, message,
                       is_read, created_at`,
            [
              bookingId,
              session.id,
              role,
              actorId,
              message
            ]
          );

          response = {
            chat_session_id: session.id,
            message: result.rows[0]
          };

        } else if (action === "read") {
          const throughId = String(req.body?.through_message_id || "");

          if (!/^[1-9]\d{0,18}$/.test(throughId) ||
              BigInt(throughId) > 9223372036854775807n) {
            await client.query("ROLLBACK");

            return res.status(400).json({
              error: "Invalid message reference."
            });
          }

          const result = await client.query(
            `UPDATE public.trip_messages
             SET is_read = TRUE
             WHERE chat_session_id = $1
               AND sender_type <> $2
               AND is_read = FALSE
               AND id <= $3`,
            [session.id, role, throughId]
          );

          response = {
            success: true,
            updated: result.rowCount
          };

        } else {
          const result = await client.query(
            `SELECT *
             FROM (
               SELECT id, sender_type, message,
                      is_read, created_at
               FROM public.trip_messages
               WHERE chat_session_id = $1
               ORDER BY id DESC
               LIMIT 100
             ) recent
             ORDER BY id ASC`,
            [session.id]
          );

          const unread = await client.query(
            `SELECT COUNT(*)::integer AS total
             FROM public.trip_messages
             WHERE chat_session_id = $1
               AND sender_type <> $2
               AND is_read = FALSE`,
            [session.id, role]
          );

          response = {
            chat_session_id: session.id,
            messages: result.rows,
            unread_count: unread.rows[0].total
          };
        }

        await client.query("COMMIT");

        if (action === "send") {
          void sendAccountPush({
            role: role === "passenger" ? "driver" : "passenger",
            accountId: role === "passenger"
              ? booking.assigned_driver_id
              : booking.passenger_id,
            title: "RouteX - New message",
            body: "You have a new message. Open RouteX to view it.",
            type: "chat_message",
            entityId: booking.id
          }).catch(() => {});
        }

        res.set("Cache-Control", "no-store");

        return res.status(action === "send" ? 201 : 200)
          .json(response);

      } catch (error) {
        if (client) {
          await client.query("ROLLBACK").catch(() => {});
        }

        console.error("ROUTEX CHAT ERROR:", error.code || "unknown");

        return res.status(500).json({
          error: "Unable to process chat request."
        });

      } finally {
        if (client) client.release();
      }
    };
  }

  for (const [role, authenticate] of [
    ["passenger", authenticatePackagePassenger],
    ["driver", authenticateDriver]
  ]) {
    const base = `/${role}/chat/:bookingId`;

    app.get(
      base,
      chatEnabled,
      authenticate,
      chatHandler(role, "list")
    );

    app.post(
      `${base}/messages`,
      chatEnabled,
      authenticate,
      chatHandler(role, "send")
    );

    app.patch(
      `${base}/read`,
      chatEnabled,
      authenticate,
      chatHandler(role, "read")
    );
  }
};