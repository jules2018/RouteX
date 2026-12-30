"use strict";

const { sendAccountPush } = require("./pushNotifications");


module.exports = function registerRegionalConnect(
  app,
  pool,
  authenticateDriver,
  authenticatePassenger,
  requireRouteXAdmin,
  routeXCachedRoadRoute
) {

  const base = "/regional-connect";

  async function calculateRegionalArrival(
    routeId, departure, db = pool
  ) {
    const result = await db.query(`
      SELECT
        o.latitude AS origin_lat,
        o.longitude AS origin_lng,
        t.latitude AS destination_lat,
        t.longitude AS destination_lng
      FROM public.routex_regional_routes r
      JOIN public.routex_regional_towns o
        ON o.town_name = r.origin_town
      JOIN public.routex_regional_towns t
        ON t.town_name = r.destination_town
      WHERE r.id = $1
        AND r.is_active = true
    `, [routeId]);

    const town = result.rows[0];

    if (!town) {
      regionalError(
        "Journey routing is not configured for this route."
      );
    }

    const road = await routeXCachedRoadRoute([
      {
        lat: Number(town.origin_lat),
        lng: Number(town.origin_lng)
      },
      {
        lat: Number(town.destination_lat),
        lng: Number(town.destination_lng)
      }
    ], 300000);

    const seconds = Number(road?.duration);

    if (!Number.isFinite(seconds) || seconds <= 0) {
      const error = new Error(
        "Journey routing is temporarily unavailable. Please try again."
      );
      error.code = "REGIONAL_ROUTING_UNAVAILABLE";
      throw error;
    }

    // Allow additional time for passenger collection
    // and drop-off within the towns.
    const durationMinutes =
      Math.ceil(seconds / 60) + 30;

    return new Date(
      new Date(departure).getTime() +
      durationMinutes * 60000
    );
  }

  function validId(value) {
    return /^[1-9]\d*$/.test(String(value)) &&
      Number.isSafeInteger(Number(value));
  }

  function handle(fn) {
    return async (req, res) => {
      try {
        res.set("Cache-Control", "no-store");
        await fn(req, res);
      } catch (error) {
        console.error("REGIONAL CONNECT:", error.code || "unknown");

        if (error.code === "REGIONAL_ROUTING_UNAVAILABLE") {
          return res.status(503).json({
            error: error.message
          });
        }

        if (error.code === "P0001") {
          return res.status(409).json({
            error: error.message
          });
        }

        return res.status(500).json({
          error: "Unable to process regional transport request."
        });
      }
    };
  }

  const enabled = handle(async (req, res) => {
    const result = await pool.query(`
      SELECT enabled
      FROM public.routex_regional_settings
      WHERE id = 1
    `);

    res.json({
      enabled: result.rows[0]?.enabled === true
    });
  });

  async function requireEnabled(req, res, next) {
    try {
      const result = await pool.query(`
        SELECT enabled
        FROM public.routex_regional_settings
        WHERE id = 1
      `);

      if (result.rows[0]?.enabled !== true) {
        return res.status(503).json({
          error: "Regional Connect is not yet available."
        });
      }

      next();
    } catch (error) {
      res.status(503).json({
        error: "Regional Connect is temporarily unavailable."
      });
    }
  }

  // Feature availability for web and Android.
  app.get(`${base}/status`, enabled);

  // Available routes and fares.
  app.get(`${base}/routes`,
    requireEnabled,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT id, origin_town, destination_town,
               standard_seat_fare, xl_seat_fare,
               standard_private_fare, xl_private_fare
        FROM public.routex_regional_routes
        WHERE is_active = true
        ORDER BY origin_town, destination_town
      `);

      res.json(result.rows);
    })
  );

  // Driver participation applications.
  app.post(`${base}/driver/apply`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {
      const driverId = req.authenticatedDriverId;
      const routeId = req.body?.route_id;

      if (!validId(routeId)) {
        return res.status(400).json({
          error: "Select a valid route."
        });
      }

      const result = await regionalTransaction(async client => {
        await client.query(
          "SELECT id FROM public.drivers WHERE id = $1 FOR UPDATE",
          [driverId]
        );

        const corridor = await client.query(`
          SELECT r.id
          FROM public.routex_regional_routes selected
          JOIN public.routex_regional_routes r
            ON (
              (r.origin_town = selected.origin_town
               AND r.destination_town = selected.destination_town)
              OR
              (r.origin_town = selected.destination_town
               AND r.destination_town = selected.origin_town)
            )
          WHERE selected.id = $1
            AND selected.is_active = true
            AND r.is_active = true
          ORDER BY r.id
          FOR SHARE OF r
        `, [routeId]);

        if (corridor.rowCount !== 2) {
          regionalError("Both directions must be active.");
        }

        const ids = corridor.rows.map(r => r.id);

        const blocked = await client.query(`
          SELECT id
          FROM public.routex_regional_drivers
          WHERE driver_id = $1
            AND route_id = ANY($2::bigint[])
            AND status IN ('rejected', 'suspended')
        `, [driverId, ids]);

        if (blocked.rowCount) {
          regionalError("Please contact RouteX support.");
        }

        return client.query(`
          INSERT INTO public.routex_regional_drivers
            (driver_id, route_id, status)
          SELECT d.id, r.id, 'pending'
          FROM public.drivers d
          CROSS JOIN public.routex_regional_routes r
          WHERE d.id = $1
            AND d.role = 'driver'
            AND r.id = ANY($2::bigint[])
            AND r.is_active = true
          ON CONFLICT (driver_id, route_id)
          DO NOTHING
          RETURNING *
        `, [driverId, ids]);
      });

      if (!result.rowCount) {
        return res.status(409).json({
          error: "Application already exists or route is unavailable."
        });
      }

      res.status(201).json(result.rows[0]);
    })
  );

  // Driver's approved and pending routes.
  app.get(`${base}/driver/routes`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT rd.id, r.id AS route_id,
               COALESCE(rd.status, 'available') AS status,
               r.origin_town, r.destination_town,
               r.standard_seat_fare, r.xl_seat_fare,
               r.standard_private_fare, r.xl_private_fare,
               r.is_active AS route_active,
               d.passenger_capacity,
               d.xl_approved,
               CASE
                 WHEN d.xl_approved IS TRUE
                   AND d.passenger_capacity BETWEEN 5 AND 6
                 THEN 'xl'
                 ELSE 'standard'
               END AS vehicle_category,
               CASE
                 WHEN d.xl_approved IS TRUE
                   AND d.passenger_capacity BETWEEN 5 AND 6
                 THEN d.passenger_capacity
                 ELSE LEAST(d.passenger_capacity, 4)
               END AS maximum_seats
        FROM public.routex_regional_routes r
        CROSS JOIN public.drivers d
        LEFT JOIN public.routex_regional_drivers rd
          ON rd.route_id = r.id
          AND rd.driver_id = d.id
        WHERE d.id = $1
          AND d.role = 'driver'
          AND (r.is_active = true OR rd.id IS NOT NULL)
        ORDER BY r.origin_town, r.destination_town
      `, [req.authenticatedDriverId]);

      res.json(result.rows);
    })
  );

  // Publish a departure.
  app.post(`${base}/driver/departures`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      const {
        route_id,
        departure_at,
        estimated_arrival_at,
        seats_offered,
        minimum_passengers,
        pickup_point,
        dropoff_point,
        private_booking_allowed = true,
        luggage_policy = "limited",
        luggage_notes = ""
      } = req.body || {};

      const seats = Number(seats_offered);
      const minimum = Number(minimum_passengers);
      const departure = new Date(departure_at);


      if (
        !validId(route_id) ||
        !Number.isInteger(seats) ||
        seats < 1 || seats > 6 ||
        !Number.isInteger(minimum) ||
        minimum < 1 || minimum > seats ||
        typeof private_booking_allowed !== "boolean" ||
        !validRegionalLuggagePolicy(
          luggage_policy, luggage_notes
        ) ||
        typeof departure_at !== "string" ||
        !/(Z|[+-]\d{2}:\d{2})$/i.test(departure_at) ||
        !Number.isFinite(departure.getTime()) ||
        departure.getTime() <= Date.now() + 3600000 ||
        typeof pickup_point !== "string" ||
        typeof dropoff_point !== "string" ||
        !pickup_point.trim() ||
        !dropoff_point.trim() ||
        pickup_point.length > 500 ||
        dropoff_point.length > 500
      ) {
        return res.status(400).json({
          error: "Check departure time, capacity and journey details."
        });
      }

      const arrival = await calculateRegionalArrival(
        route_id, departure
      );

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const editId = req.body?.edit_departure_id;
        let editing = null;

        if (editId != null) {
          if (!validId(editId)) {
            regionalError("Invalid departure.");
          }

          await client.query(`
            SELECT id FROM public.drivers
            WHERE id = $1 AND role = 'driver'
            FOR UPDATE
          `, [req.authenticatedDriverId]);

          const existing = await client.query(`
            SELECT *
            FROM public.routex_regional_departures
            WHERE id = $1
              AND driver_id = $2
              AND is_test = false
            FOR UPDATE
          `, [editId, req.authenticatedDriverId]);

          editing = existing.rows[0];

          if (!editing ||
              editing.status !== "published" ||
              new Date(editing.departure_at).getTime() <= Date.now()) {
            regionalError("This departure cannot be edited.");
          }

          const reservations = await client.query(`
            SELECT id
            FROM public.routex_regional_reservations
            WHERE departure_id = $1
            LIMIT 1
          `, [editId]);

          if (reservations.rowCount) {
            regionalError("This departure has reservation history and cannot be edited.");
          }

          const linked = await client.query(`
            SELECT id
            FROM public.routex_regional_departures
            WHERE outbound_departure_id = $1
              AND status <> 'cancelled'
            LIMIT 1
          `, [editId]);

          if (editing.outbound_departure_id || linked.rowCount) {
            regionalError("Linked return journeys cannot be edited.");
          }

          // Temporarily exclude the old departure from overlap validation.
          // This is invisible outside the transaction.
          await client.query(`
            UPDATE public.routex_regional_departures
            SET status = 'cancelled'
            WHERE id = $1
          `, [editId]);
        }

        const published = await client.query(`
          SELECT *
          FROM public.routex_publish_regional_departure(
            $1::integer,
            $2::bigint,
            $3::timestamptz,
            $4::timestamptz,
            $5::integer,
            $6::text,
            $7::text,
            $8::boolean,
            false
          )
        `, [
          req.authenticatedDriverId,
          route_id,
          departure.toISOString(),
          arrival.toISOString(),
          seats,
          pickup_point.trim(),
          dropoff_point.trim(),
          private_booking_allowed
        ]);

        const result = await client.query(`
          UPDATE public.routex_regional_departures
          SET minimum_passengers = $2,
              luggage_policy = $3,
              luggage_notes = $4,
              confirmation_deadline_at =
                departure_at - interval '1 hour',
              updated_at = now()
          WHERE id = $1
          RETURNING *
        `, [
          published.rows[0].id,
          minimum,
          luggage_policy,
          luggage_notes.trim()
        ]);

        if (editing) {
          const replacement = result.rows[0];

          // Preserve the original departure ID.
          await client.query(`
            DELETE FROM public.routex_regional_departures
            WHERE id = $1
          `, [replacement.id]);

          const edited = await client.query(`
            UPDATE public.routex_regional_departures
            SET route_id = $2,
                departure_at = $3,
                estimated_arrival_at = $4,
                seats_offered = $5,
                minimum_passengers = $6,
                pickup_point = $7,
                dropoff_point = $8,
                private_booking_allowed = $9,
                luggage_policy = $10,
                luggage_notes = $11,
                vehicle_category = $12,
                vehicle_capacity = $13,
                seat_fare = $14,
                private_fare = $15,
                confirmation_deadline_at =
                  $3::timestamptz - interval '1 hour',
                status = 'published',
                updated_at = now()
            WHERE id = $1
            RETURNING *
          `, [
            editing.id,
            replacement.route_id,
            replacement.departure_at,
            replacement.estimated_arrival_at,
            replacement.seats_offered,
            replacement.minimum_passengers,
            replacement.pickup_point,
            replacement.dropoff_point,
            replacement.private_booking_allowed,
            replacement.luggage_policy,
            replacement.luggage_notes,
            replacement.vehicle_category,
            replacement.vehicle_capacity,
            replacement.seat_fare,
            replacement.private_fare
          ]);

          result.rows[0] = edited.rows[0];
        }

        await client.query("COMMIT");

        res.status(201).json(result.rows[0]);

      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    })
  );

  // Driver's published journeys.
  app.get(`${base}/driver/departures`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT d.*, r.origin_town, r.destination_town,
               a.occupied_seats, a.available_seats
        FROM public.routex_regional_departures d
        JOIN public.routex_regional_routes r
          ON r.id = d.route_id
        JOIN public.routex_regional_availability a
          ON a.departure_id = d.id
        WHERE d.driver_id = $1
          AND d.is_test = false
        ORDER BY d.departure_at DESC
        LIMIT 100
      `, [req.authenticatedDriverId]);

      res.json(result.rows);
    })
  );

  // Passenger departure availability calendar.
  app.get(`${base}/availability-calendar`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {
      const start = String(req.query.start || "");
      const parsed = new Date(start + "T00:00:00Z");

      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== start
      ) {
        return res.status(400).json({
          error: "Invalid calendar date."
        });
      }

      const result = await pool.query(`
        WITH days AS (
          SELECT ($1::date + n)::date AS travel_date
          FROM generate_series(0, 13) AS g(n)
        ),
        available AS (
          SELECT
            (a.departure_at AT TIME ZONE
              'Africa/Johannesburg')::date AS travel_date,
            COUNT(DISTINCT a.departure_id)::integer
              AS departure_count
          FROM public.routex_regional_availability a
          JOIN public.routex_regional_departures d
            ON d.id = a.departure_id
          JOIN public.routex_regional_routes r
            ON r.id = a.route_id
          JOIN public.drivers dr
            ON dr.id = a.driver_id
          JOIN public.routex_regional_drivers rd
            ON rd.driver_id = a.driver_id
            AND rd.route_id = a.route_id
          WHERE a.departure_at >=
            ($1::date::timestamp AT TIME ZONE
              'Africa/Johannesburg')
            AND a.departure_at <
            (($1::date + 14)::timestamp AT TIME ZONE
              'Africa/Johannesburg')
            AND a.available_seats >= 1
            AND a.departure_at > now()
            AND d.status IN ('published', 'confirmed')
            AND (
              d.status = 'confirmed'
              OR d.confirmation_deadline_at > now()
            )
            AND a.is_test = false
            AND r.is_active = true
            AND rd.status = 'approved'
            AND dr.role = 'driver'
            AND dr.passenger_capacity >= d.vehicle_capacity
            AND (
              d.vehicle_category <> 'xl'
              OR dr.xl_approved = true
            )
          GROUP BY 1
        )
        SELECT
          TO_CHAR(days.travel_date, 'YYYY-MM-DD') AS date,
          COALESCE(available.departure_count, 0)::integer
            AS departure_count
        FROM days
        LEFT JOIN available USING (travel_date)
        ORDER BY days.travel_date
      `, [start]);

      res.json(result.rows);
    })
  );

  // Passenger searches for available journeys.
  app.get(`${base}/departures`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      const routeId = req.query.route_id;
      const date = String(req.query.date || "");
      const seats = Number(req.query.seats || 1);

      const parsedDate = new Date(date + "T00:00:00Z");

      if (
        !validId(routeId) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== date ||
        !Number.isInteger(seats) ||
        seats < 1 || seats > 6
      ) {
        return res.status(400).json({
          error: "Select a route, date and passenger count."
        });
      }

      const result = await pool.query(`
        SELECT
          a.departure_id,
          a.vehicle_category,
          a.vehicle_capacity,
          a.available_seats,
          a.occupied_seats,
          a.seat_fare,
          a.private_fare,
          a.departure_at,
          a.estimated_arrival_at,
          a.status,
          d.minimum_passengers,
          d.confirmation_deadline_at,
          d.private_booking_allowed,
          d.luggage_policy,
          d.luggage_notes,
          r.origin_town,
          r.destination_town,
          dr.id AS driver_id,
          dr.full_name AS driver_name,
          dr.vehicle_type,
          dr.vehicle_color,
          dr.profile_image
        FROM public.routex_regional_availability a
        JOIN public.routex_regional_departures d
          ON d.id = a.departure_id
        JOIN public.routex_regional_routes r
          ON r.id = a.route_id
        JOIN public.drivers dr
          ON dr.id = a.driver_id
        JOIN public.routex_regional_drivers rd
          ON rd.driver_id = a.driver_id
          AND rd.route_id = a.route_id
        WHERE a.route_id = $1
          AND (a.departure_at AT TIME ZONE
               'Africa/Johannesburg')::date = $2::date
          AND a.available_seats >= $3
          AND a.departure_at > now()
          AND (
            d.status = 'confirmed'
            OR d.confirmation_deadline_at > now()
          )
          AND a.is_test = false
          AND r.is_active = true
          AND rd.status = 'approved'
          AND dr.role = 'driver'
          AND dr.passenger_capacity >= d.vehicle_capacity
          AND (
            d.vehicle_category <> 'xl'
            OR dr.xl_approved = true
          )
        ORDER BY a.departure_at, a.seat_fare
        LIMIT 100
      `, [routeId, date, seats]);

      res.json(result.rows);
    })
  );

  // Admin participation applications.
  app.get("/admin/regional-connect/drivers",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT rd.*, d.full_name, d.vehicle_type,
               d.passenger_capacity, d.xl_approved,
               r.origin_town, r.destination_town
        FROM public.routex_regional_drivers rd
        JOIN public.drivers d ON d.id = rd.driver_id
        JOIN public.routex_regional_routes r
          ON r.id = rd.route_id
        ORDER BY rd.requested_at DESC
      `);

      res.json(result.rows);
    })
  );

  // Admin approves or rejects pending applications.
  app.patch("/admin/regional-connect/drivers/:id",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const id = req.params.id;
      const status = req.body?.status;

      if (!validId(id) ||
          !["approved", "rejected"].includes(status)) {
        return res.status(400).json({
          error: "Invalid application decision."
        });
      }

      const result = await regionalTransaction(async client => {
        const application = await client.query(`
          SELECT driver_id
          FROM public.routex_regional_drivers
          WHERE id = $1
        `, [id]);

        if (!application.rowCount) {
          regionalError("Application not found.");
        }

        await client.query(
          "SELECT id FROM public.drivers WHERE id = $1 FOR UPDATE",
          [application.rows[0].driver_id]
        );

        const corridor = await client.query(`
          SELECT rd.driver_id, r.id
          FROM public.routex_regional_drivers rd
          JOIN public.routex_regional_routes selected
            ON selected.id = rd.route_id
          JOIN public.routex_regional_routes r
            ON (
              (r.origin_town = selected.origin_town
               AND r.destination_town = selected.destination_town)
              OR
              (r.origin_town = selected.destination_town
               AND r.destination_town = selected.origin_town)
            )
          WHERE rd.id = $1
            AND rd.status = 'pending'
            AND r.is_active = true
          ORDER BY r.id
          FOR SHARE OF r
        `, [id]);

        if (corridor.rowCount !== 2) {
          regionalError("Pending two-way application not available.");
        }

        const driverId = corridor.rows[0].driver_id;
        const ids = corridor.rows.map(r => r.id);

        const existing = await client.query(`
          SELECT route_id, status
          FROM public.routex_regional_drivers
          WHERE driver_id = $1
            AND route_id = ANY($2::bigint[])
          FOR UPDATE
        `, [driverId, ids]);

        if (status === "approved" && (
          existing.rowCount !== 2 ||
          existing.rows.some(r =>
            !["pending", "approved"].includes(r.status)
          )
        )) {
          regionalError(
            "Both directions must be applied for and eligible before approval."
          );
        }

        return client.query(`
          UPDATE public.routex_regional_drivers
          SET status = $3,
              approved_at = CASE
                WHEN $3 = 'approved' THEN now()
                ELSE NULL
              END,
              updated_at = now()
          WHERE driver_id = $1
            AND route_id = ANY($2::bigint[])
            AND status = 'pending'
          RETURNING *
        `, [driverId, ids, status]);
      });

      if (!result.rowCount) {
        return res.status(409).json({
          error: "No pending application found."
        });
      }

      res.json(result.rows[0]);
    })
  );


  // Transaction helper.
  async function regionalTransaction(fn) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  function regionalError(message) {
    const error = new Error(message);
    error.code = "P0001";
    throw error;
  }

  // Persistent in-app notification.
  async function regionalNotification(client, data) {
    await client.query(`
      INSERT INTO public.routex_regional_notifications (
        recipient_type,
        recipient_id,
        departure_id,
        reservation_id,
        notification_type,
        title,
        message,
        is_test
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,false)
    `, [
      data.role,
      data.accountId,
      data.departureId,
      data.reservationId,
      data.type,
      data.title,
      data.message
    ]);

  }

  // Passenger reserves seats.
  app.post(`${base}/reservations`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      const {
        departure_id,
        seat_count,
        booking_type = "shared",
        pickup_address,
        pickup_lat,
        pickup_lng,
        dropoff_address,
        dropoff_lat,
        dropoff_lng,
        luggage_type = "none",
        luggage_count = 0,
        expected_total_fare
      } = req.body || {};

      const passengerId = req.farePassengerId;
      const seats = Number(seat_count);

      function validAddress(value) {
        return typeof value === "string" &&
          value.trim().length >= 3 &&
          value.trim().length <= 500;
      }

      function validCoordinates(lat, lng) {
        return typeof lat === "number" &&
          typeof lng === "number" &&
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          Math.abs(lat) <= 90 &&
          Math.abs(lng) <= 180;
      }

      if (
        !validId(departure_id) ||
        !Number.isInteger(seats) ||
        seats < 1 || seats > 6 ||
        !["shared", "private"].includes(booking_type) ||
        !validAddress(pickup_address) ||
        !validAddress(dropoff_address) ||
        ((pickup_lat != null || pickup_lng != null) && (pickup_lat == null || pickup_lng == null || !validCoordinates(pickup_lat, pickup_lng))) ||
        ((dropoff_lat != null || dropoff_lng != null) && (dropoff_lat == null || dropoff_lng == null || !validCoordinates(dropoff_lat, dropoff_lng))) ||
        !validRegionalLuggage(
          luggage_type, luggage_count
        ) ||
        typeof expected_total_fare !== "number" ||
        !Number.isFinite(expected_total_fare) ||
        expected_total_fare <= 0
      ) {
        return res.status(400).json({
          error: "Check passenger count, addresses and fare."
        });
      }

      const reservation = await regionalTransaction(
        async client => {

          await client.query(
            "SELECT pg_advisory_xact_lock($1::bigint)",
            [passengerId]
          );

          const departureResult = await client.query(`
            SELECT *
            FROM public.routex_regional_departures
            WHERE id = $1
              AND is_test = false
            FOR UPDATE
          `, [departure_id]);

          const departure = departureResult.rows[0];

          if (!departure) {
            regionalError("Departure not found.");
          }

          if (
            departure.status === "published" &&
            (
              !departure.confirmation_deadline_at ||
              new Date(departure.confirmation_deadline_at)
                .getTime() <= Date.now()
            )
          ) {
            regionalError(
              "This departure is awaiting a driver decision."
            );
          }

          const fare = booking_type === "private"
            ? Number(departure.private_fare)
            : Number(departure.seat_fare) * seats;

          if (
            Math.round(fare * 100) !==
            Math.round(expected_total_fare * 100)
          ) {
            regionalError(
              "The fare has changed. Refresh and confirm the new fare."
            );
          }

          if (!regionalLuggageCompatible(
            departure.luggage_policy,
            luggage_type
          )) {
            regionalError(
              "This driver cannot accommodate your luggage."
            );
          }

          // Prevent a passenger from reserving overlapping journeys.
          const conflict = await client.query(`
            SELECT rr.id
            FROM public.routex_regional_reservations rr
            JOIN public.routex_regional_departures rd
              ON rd.id = rr.departure_id
            WHERE rr.passenger_id = $1
              AND rr.is_test = false
              AND rd.is_test = false
              AND rr.status IN (
                'reserved', 'confirmed', 'boarded'
              )
              AND rd.status NOT IN (
                'cancelled', 'completed'
              )
              AND rd.departure_at <
                COALESCE(
                  $3::timestamptz,
                  $2::timestamptz + interval '2 hours'
                )
              AND COALESCE(
                rd.estimated_arrival_at,
                rd.departure_at + interval '2 hours'
              ) > $2::timestamptz
            LIMIT 1
          `, [
            passengerId,
            departure.departure_at,
            departure.estimated_arrival_at
          ]);

          if (conflict.rowCount) {
            regionalError(
              "You already have a conflicting regional reservation."
            );
          }

          // Existing atomic seat reservation function.
          const reserved = await client.query(`
            SELECT *
            FROM public.routex_reserve_regional_seats(
              $1::bigint,
              $2::integer,
              $3::integer,
              $4::text,
              false
            )
          `, [
            departure_id,
            passengerId,
            seats,
            booking_type
          ]);

          const result = await client.query(`
            UPDATE public.routex_regional_reservations
            SET pickup_address = $2,
                pickup_lat = $3,
                pickup_lng = $4,
                dropoff_address = $5,
                dropoff_lat = $6,
                dropoff_lng = $7,
                luggage_type = $8,
                luggage_count = $9,
                updated_at = now()
            WHERE id = $1
            RETURNING *
          `, [
            reserved.rows[0].id,
            pickup_address.trim(),
            pickup_lat ?? null,
            pickup_lng ?? null,
            dropoff_address.trim(),
            dropoff_lat ?? null, dropoff_lng ?? null,
            luggage_type,
            luggage_count
          ]);

          const row = result.rows[0];

          await regionalNotification(client, {
            role: "driver",
            accountId: departure.driver_id,
            departureId: departure.id,
            reservationId: row.id,
            type: "new_reservation",
            title: "New regional reservation",
            message: `${seats} seat(s) reserved. Open Regional Connect to view the pickup and drop-off details.`
          });

          return row;
        }
      );

      res.status(201).json(reservation);
    })
  );

  // Passenger's regional reservations.
  app.get(`${base}/reservations/mine`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      const result = await pool.query(`
        SELECT rr.*,
               d.departure_at,
               d.estimated_arrival_at,
               d.status AS departure_status,
               d.luggage_policy,
               d.luggage_notes,
               d.minimum_passengers,
               d.confirmation_deadline_at,
               r.origin_town,
               r.destination_town,
               dr.full_name AS driver_name,
               dr.vehicle_type,
               dr.vehicle_color,
               dr.profile_image
        FROM public.routex_regional_reservations rr
        JOIN public.routex_regional_departures d
          ON d.id = rr.departure_id
        JOIN public.routex_regional_routes r
          ON r.id = d.route_id
        JOIN public.drivers dr
          ON dr.id = d.driver_id
        WHERE rr.passenger_id = $1
          AND rr.is_test = false
          AND d.is_test = false
        ORDER BY d.departure_at DESC
        LIMIT 100
      `, [req.farePassengerId]);

      res.json(result.rows);
    })
  );

  // Driver views passengers reserved on their departure.
  app.get(`${base}/driver/departures/:id/reservations`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid departure."
        });
      }

      const result = await pool.query(`
        SELECT rr.*,
               p.full_name AS passenger_name
        FROM public.routex_regional_reservations rr
        JOIN public.routex_regional_departures d
          ON d.id = rr.departure_id
        JOIN public.passengers p
          ON p.id = rr.passenger_id
        WHERE d.id = $1
          AND d.driver_id = $2
          AND rr.is_test = false
          AND d.is_test = false
        ORDER BY rr.created_at
      `, [
        req.params.id,
        req.authenticatedDriverId
      ]);

      res.json(result.rows);
    })
  );


  // Confirm an individual passenger reservation.
  app.post(`${base}/driver/reservations/:id/confirm`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid reservation."
        });
      }

      const result = await regionalTransaction(async client => {

        const departureResult = await client.query(`
          SELECT d.*
          FROM public.routex_regional_departures d
          JOIN public.routex_regional_reservations rr
            ON rr.departure_id = d.id
          WHERE rr.id = $1
            AND d.driver_id = $2
            AND d.is_test = false
            AND rr.is_test = false
          FOR UPDATE OF d
        `, [
          req.params.id,
          req.authenticatedDriverId
        ]);

        const departure = departureResult.rows[0];

        if (!departure ||
            !["published", "confirmed"].includes(departure.status) ||
            new Date(departure.departure_at).getTime() <= Date.now()) {
          regionalError("Reservation is unavailable.");
        }

        const updated = await client.query(`
          UPDATE public.routex_regional_reservations
          SET driver_confirmed_at = now(),
              updated_at = now()
          WHERE id = $1
            AND departure_id = $2
            AND status IN ('reserved', 'confirmed')
            AND driver_confirmed_at IS NULL
            AND is_test = false
          RETURNING *
        `, [req.params.id, departure.id]);

        if (!updated.rowCount) {
          regionalError(
            "Reservation already confirmed or unavailable."
          );
        }

        const row = updated.rows[0];

        await regionalNotification(client, {
          role: "passenger",
          accountId: row.passenger_id,
          departureId: departure.id,
          reservationId: row.id,
          type: "reservation_confirmed",
          title: "Town Connect - Reservation accepted",
          message: departure.status === "confirmed"
            ? "Your driver has accepted your reservation. Your departure is confirmed."
            : "Your driver has accepted your reservation. Departure confirmation is still pending."
        });

        return row;
      });

      res.json(result);
    })
  );

  // Confirm the entire departure.
  app.post(`${base}/driver/departures/:id/confirm`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid departure."
        });
      }

      const result = await regionalTransaction(async client => {

        const found = await client.query(`
          SELECT *
          FROM public.routex_regional_departures
          WHERE id = $1
            AND driver_id = $2
            AND is_test = false
          FOR UPDATE
        `, [
          req.params.id,
          req.authenticatedDriverId
        ]);

        const departure = found.rows[0];

        if (!departure ||
            departure.status !== "published" ||
            new Date(departure.departure_at).getTime() <= Date.now()) {
          regionalError("Departure cannot be confirmed.");
        }

        const reservations = await client.query(`
          SELECT *
          FROM public.routex_regional_reservations
          WHERE departure_id = $1
            AND status = 'reserved'
            AND is_test = false
          FOR UPDATE
        `, [departure.id]);

        if (!reservations.rowCount) {
          regionalError("No passengers have reserved seats.");
        }

        if (reservations.rows.some(
          row => !row.driver_confirmed_at
        )) {
          regionalError(
            "Confirm all passenger reservations first."
          );
        }

        const occupied = reservations.rows.reduce(
          (sum, row) => sum + Number(row.seat_count), 0
        );

        const privateBooking = reservations.rows.some(
          row => row.booking_type === "private"
        );

        if (
          !privateBooking &&
          occupied < Number(departure.minimum_passengers) &&
          req.body?.accept_below_minimum !== true
        ) {
          regionalError(
            "Minimum passengers not reached. Confirm that you are willing to travel with fewer passengers."
          );
        }

        const updated = await client.query(`
          UPDATE public.routex_regional_departures
          SET status = 'confirmed',
              confirmed_at = now(),
              updated_at = now()
          WHERE id = $1
          RETURNING *
        `, [departure.id]);

        await client.query(`
          UPDATE public.routex_regional_reservations
          SET status = 'confirmed',
              confirmed_at = now(),
              updated_at = now()
          WHERE departure_id = $1
            AND status = 'reserved'
            AND is_test = false
        `, [departure.id]);

        for (const row of reservations.rows) {
          await regionalNotification(client, {
            role: "passenger",
            accountId: row.passenger_id,
            departureId: departure.id,
            reservationId: row.id,
            type: "departure_confirmed",
            title: "Town Connect - Journey confirmed",
            message: "Your journey is confirmed. Open Town Connect to view your departure and pickup details."
          });
        }

        return updated.rows[0];
      });

      res.json(result);
    })
  );

  // Driver cancels an entire departure.
  app.post(`${base}/driver/departures/:id/cancel`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      const reason = typeof req.body?.reason === "string"
        ? req.body.reason.trim()
        : "";

      const category = req.body?.category;

      if (
        !validId(req.params.id) ||
        !reason ||
        reason.length > 500 ||
        ![
          "insufficient_passengers",
          "vehicle_breakdown",
          "emergency",
          "other"
        ].includes(category)
      ) {
        return res.status(400).json({
          error: "Select a cancellation reason."
        });
      }

      const result = await regionalTransaction(async client => {

        const found = await client.query(`
          SELECT *
          FROM public.routex_regional_departures
          WHERE id = $1
            AND driver_id = $2
            AND is_test = false
          FOR UPDATE
        `, [
          req.params.id,
          req.authenticatedDriverId
        ]);

        const departure = found.rows[0];

        if (!departure ||
            !["published", "confirmed"].includes(departure.status)) {
          regionalError("Departure cannot be cancelled.");
        }

        if (
          departure.status === "confirmed" &&
          !["vehicle_breakdown", "emergency"].includes(category)
        ) {
          regionalError(
            "Confirmed departures may only be cancelled for exceptional circumstances."
          );
        }

        const reservations = await client.query(`
          SELECT *
          FROM public.routex_regional_reservations
          WHERE departure_id = $1
            AND status IN ('reserved', 'confirmed')
            AND is_test = false
          FOR UPDATE
        `, [departure.id]);

        const boarded = await client.query(`
          SELECT id
          FROM public.routex_regional_reservations
          WHERE departure_id = $1
            AND status IN ('boarded', 'completed')
          LIMIT 1
        `, [departure.id]);

        if (boarded.rowCount) {
          regionalError(
            "Contact RouteX support. Passengers have already boarded."
          );
        }

        const updated = await client.query(`
          UPDATE public.routex_regional_departures
          SET status = 'cancelled',
              cancelled_at = now(),
              cancellation_reason = $2,
              updated_at = now()
          WHERE id = $1
          RETURNING *
        `, [departure.id, reason]);

        await client.query(`
          UPDATE public.routex_regional_reservations
          SET status = 'cancelled',
              cancelled_by = 'driver',
              cancelled_at = now(),
              cancellation_reason = $2,
              updated_at = now()
          WHERE departure_id = $1
            AND status IN ('reserved', 'confirmed')
            AND is_test = false
        `, [departure.id, reason]);

        for (const row of reservations.rows) {
          await regionalNotification(client, {
            role: "passenger",
            accountId: row.passenger_id,
            departureId: departure.id,
            reservationId: row.id,
            type: "departure_cancelled",
            title: "Town Connect - Journey cancelled",
            message: row.payment_status === "paid"
              ? "Your journey was cancelled. Contact RouteX support regarding your payment before booking again."
              : "Your journey was cancelled. Open Town Connect to select another available driver."
          });
        }

        return {
          departure: updated.rows[0],
          affected_reservations: reservations.rowCount,
          refund_review_required: reservations.rows.filter(
            row => row.payment_status === "paid"
          ).length
        };
      });

      res.json(result);
    })
  );


  // Passenger cancels their own regional reservation.
  app.post(`${base}/reservations/:id/cancel`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      const reservationId = req.params.id;
      const passengerId = req.farePassengerId;

      const reason = typeof req.body?.reason === "string"
        ? req.body.reason.trim()
        : "";

      if (
        !validId(reservationId) ||
        !reason ||
        reason.length > 500
      ) {
        return res.status(400).json({
          error: "Please enter a cancellation reason."
        });
      }

      const result = await regionalTransaction(
        async client => {

          const found = await client.query(`
            SELECT d.*
            FROM public.routex_regional_departures d
            JOIN public.routex_regional_reservations rr
              ON rr.departure_id = d.id
            WHERE rr.id = $1
              AND rr.passenger_id = $2
              AND rr.is_test = false
              AND d.is_test = false
            FOR UPDATE OF d
          `, [reservationId, passengerId]);

          const departure = found.rows[0];

          if (!departure) {
            regionalError("Reservation not found.");
          }

          const existing = await client.query(`
            SELECT *
            FROM public.routex_regional_reservations
            WHERE id = $1
              AND passenger_id = $2
              AND is_test = false
            FOR UPDATE
          `, [reservationId, passengerId]);

          const reservation = existing.rows[0];

          if (!reservation) {
            regionalError("Reservation not found.");
          }

          // Prevent duplicate cancellation notifications.
          if (reservation.status === "cancelled") {
            return reservation;
          }

          // Paid reservations require refund assistance.
          if (reservation.payment_status === "paid") {
            regionalError(
              "Please contact RouteX support for cancellation and refund assistance."
            );
          }

          const cancelled = await client.query(`
            SELECT *
            FROM public.routex_cancel_regional_reservation(
              $1::bigint,
              $2::integer,
              $3::text,
              false
            )
          `, [
            reservationId,
            passengerId,
            reason
          ]);

          const updated = await client.query(`
            UPDATE public.routex_regional_reservations
            SET cancelled_by = 'passenger',
                updated_at = now()
            WHERE id = $1
            RETURNING *
          `, [cancelled.rows[0].id]);

          const row = updated.rows[0];

          await regionalNotification(client, {
            role: "driver",
            accountId: departure.driver_id,
            departureId: departure.id,
            reservationId: row.id,
            type: "reservation_cancelled",
            title: "Town Connect - Passenger cancelled",
            message: `${row.seat_count} reserved seat(s) have been released. Open Town Connect to view your updated passenger list.`
          });

          await regionalNotification(client, {
            role: "passenger",
            accountId: passengerId,
            departureId: departure.id,
            reservationId: row.id,
            type: "reservation_cancelled",
            title: "Town Connect - Reservation cancelled",
            message: "Your reservation has been successfully cancelled."
          });

          return row;
        }
      );

      res.json(result);
    })
  );


  // Find alternative drivers after a driver cancellation.
  app.get(`${base}/reservations/:id/alternatives`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid reservation."
        });
      }

      const original = await pool.query(`
        SELECT rr.*,
               d.route_id,
               d.departure_at,
               d.driver_id AS original_driver_id
        FROM public.routex_regional_reservations rr
        JOIN public.routex_regional_departures d
          ON d.id = rr.departure_id
        WHERE rr.id = $1
          AND rr.passenger_id = $2
          AND rr.status = 'cancelled'
          AND rr.cancelled_by IN ('driver', 'system')
          AND rr.is_test = false
          AND d.is_test = false
      `, [
        req.params.id,
        req.farePassengerId
      ]);

      const reservation = original.rows[0];

      if (!reservation) {
        regionalError(
          "No eligible cancelled reservation found."
        );
      }

      if (reservation.payment_status === "paid") {
        regionalError(
          "Contact RouteX support regarding your payment before rebooking."
        );
      }

      const alternatives = await pool.query(`
        SELECT
          a.departure_id,
          a.driver_id,
          dr.full_name AS driver_name,
          dr.profile_image,
          dr.vehicle_type,
          dr.vehicle_color,
          a.vehicle_category,
          a.vehicle_capacity,
          a.available_seats,
          a.occupied_seats,
          a.departure_at,
          a.estimated_arrival_at,
          a.status,
          a.seat_fare,
          a.private_fare,
          d.minimum_passengers,
          d.confirmation_deadline_at,
          d.private_booking_allowed,
          d.luggage_policy,
          d.luggage_notes,
          r.origin_town,
          r.destination_town,
          CASE
            WHEN $4::text = 'private'
            THEN a.private_fare
            ELSE a.seat_fare * $3::integer
          END AS total_fare
        FROM public.routex_regional_availability a
        JOIN public.routex_regional_departures d
          ON d.id = a.departure_id
        JOIN public.routex_regional_routes r
          ON r.id = a.route_id
        JOIN public.drivers dr
          ON dr.id = a.driver_id
        JOIN public.routex_regional_drivers rd
          ON rd.driver_id = a.driver_id
          AND rd.route_id = a.route_id
        WHERE a.route_id = $1
          AND (
            a.departure_at AT TIME ZONE
            'Africa/Johannesburg'
          )::date = (
            $2::timestamptz AT TIME ZONE
            'Africa/Johannesburg'
          )::date
          AND a.available_seats >= $3
          AND a.departure_at > now()
          AND a.status IN ('published', 'confirmed')
          AND (
            a.status = 'confirmed'
            OR d.confirmation_deadline_at > now()
          )
          AND a.driver_id <> $5
          AND (
            $6::text = 'none'
            OR d.luggage_policy = 'allowed'
            OR (
              d.luggage_policy = 'limited'
              AND $6::text = 'small'
            )
          )
          AND a.is_test = false
          AND d.is_test = false
          AND r.is_active = true
          AND rd.status = 'approved'
          AND dr.role = 'driver'
          AND dr.passenger_capacity >= d.vehicle_capacity
          AND (
            d.vehicle_category <> 'xl'
            OR dr.xl_approved = true
          )
          AND (
            $4::text = 'shared'
            OR (
              d.private_booking_allowed = true
              AND a.occupied_seats = 0
              AND a.available_seats = a.vehicle_capacity
            )
          )
        ORDER BY a.departure_at, total_fare
        LIMIT 100
      `, [
        reservation.route_id,
        reservation.departure_at,
        reservation.seat_count,
        reservation.booking_type,
        reservation.original_driver_id,
        reservation.luggage_type
      ]);

      res.json({
        original_reservation: reservation,
        alternatives: alternatives.rows
      });
    })
  );


  // Rebook a cancelled reservation with another driver.
  app.post(`${base}/reservations/:id/rebook`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      const originalId = req.params.id;
      const passengerId = req.farePassengerId;

      const {
        departure_id,
        expected_total_fare,
        expected_departure_at
      } = req.body || {};

      if (
        !validId(originalId) ||
        !validId(departure_id) ||
        typeof expected_total_fare !== "number" ||
        !Number.isFinite(expected_total_fare) ||
        expected_total_fare <= 0 ||
        typeof expected_departure_at !== "string" ||
        !/(Z|[+-]\d{2}:\d{2})$/i.test(expected_departure_at) ||
        !Number.isFinite(Date.parse(expected_departure_at))
      ) {
        return res.status(400).json({
          error: "Select a driver and confirm the new fare and departure time."
        });
      }

      const result = await regionalTransaction(
        async client => {

          // Serialise bookings belonging to this passenger.
          await client.query(
            "SELECT pg_advisory_xact_lock($1::bigint)",
            [passengerId]
          );

          const originalResult = await client.query(`
            SELECT rr.*,
                   d.route_id,
                   d.departure_at AS original_departure_at,
                   d.driver_id AS original_driver_id
            FROM public.routex_regional_reservations rr
            JOIN public.routex_regional_departures d
              ON d.id = rr.departure_id
            WHERE rr.id = $1
              AND rr.passenger_id = $2
              AND rr.status = 'cancelled'
              AND rr.cancelled_by IN ('driver', 'system')
              AND rr.is_test = false
              AND d.is_test = false
          `, [originalId, passengerId]);

          const original = originalResult.rows[0];

          if (!original) {
            regionalError(
              "No eligible cancelled reservation found."
            );
          }

          if (original.payment_status === "paid") {
            regionalError(
              "Your previous payment requires refund assistance."
            );
          }

          if (
            !original.pickup_address ||
            !original.dropoff_address
          ) {
            regionalError(
              "Please create a new reservation with complete addresses."
            );
          }

          // Prevent repeated replacement reservations.
          const replacement = await client.query(`
            SELECT id
            FROM public.routex_regional_reservations
            WHERE rebooked_from_reservation_id = $1
              AND status IN (
                'reserved',
                'confirmed',
                'boarded',
                'completed'
              )
              AND is_test = false
            LIMIT 1
          `, [originalId]);

          if (replacement.rowCount) {
            regionalError(
              "This reservation has already been rebooked."
            );
          }

          // Lock the replacement departure.
          const found = await client.query(`
            SELECT *
            FROM public.routex_regional_departures
            WHERE id = $1
              AND is_test = false
            FOR UPDATE
          `, [departure_id]);

          const departure = found.rows[0];

          if (
            !departure ||
            String(departure.route_id) !==
              String(original.route_id) ||
            String(departure.driver_id) ===
              String(original.original_driver_id) ||
            !["published", "confirmed"].includes(
              departure.status
            ) ||
            new Date(departure.departure_at)
              .getTime() <= Date.now()
          ) {
            regionalError(
              "The selected alternative is no longer available."
            );
          }

          if (
            departure.status === "published" &&
            (
              !departure.confirmation_deadline_at ||
              new Date(departure.confirmation_deadline_at)
                .getTime() <= Date.now()
            )
          ) {
            regionalError(
              "This departure is awaiting driver confirmation."
            );
          }

          const sameDate = await client.query(`
            SELECT (
              $1::timestamptz AT TIME ZONE
              'Africa/Johannesburg'
            )::date = (
              $2::timestamptz AT TIME ZONE
              'Africa/Johannesburg'
            )::date AS matches
          `, [
            original.original_departure_at,
            departure.departure_at
          ]);

          if (!sameDate.rows[0].matches) {
            regionalError(
              "Select an alternative on your original travel date."
            );
          }

          if (
            Date.parse(expected_departure_at) !==
            new Date(departure.departure_at).getTime()
          ) {
            regionalError(
              "Departure time changed. Refresh and confirm again."
            );
          }

          const fare = original.booking_type === "private"
            ? Number(departure.private_fare)
            : Number(departure.seat_fare) *
              Number(original.seat_count);

          if (
            Math.round(fare * 100) !==
            Math.round(expected_total_fare * 100)
          ) {
            regionalError(
              "The fare changed. Refresh and confirm the new fare."
            );
          }

          if (!regionalLuggageCompatible(
            departure.luggage_policy,
            original.luggage_type
          )) {
            regionalError(
              "The replacement driver cannot accommodate your luggage."
            );
          }

          // Check overlapping regional reservations.
          const conflict = await client.query(`
            SELECT rr.id
            FROM public.routex_regional_reservations rr
            JOIN public.routex_regional_departures d
              ON d.id = rr.departure_id
            WHERE rr.passenger_id = $1
              AND rr.is_test = false
              AND d.is_test = false
              AND rr.status IN (
                'reserved', 'confirmed', 'boarded'
              )
              AND d.status NOT IN (
                'cancelled', 'completed'
              )
              AND d.departure_at <
                COALESCE(
                  $3::timestamptz,
                  $2::timestamptz + interval '2 hours'
                )
              AND COALESCE(
                d.estimated_arrival_at,
                d.departure_at + interval '2 hours'
              ) > $2::timestamptz
            LIMIT 1
          `, [
            passengerId,
            departure.departure_at,
            departure.estimated_arrival_at
          ]);

          if (conflict.rowCount) {
            regionalError(
              "You already have a conflicting reservation."
            );
          }

          // Reserve replacement seats atomically.
          const reserved = await client.query(`
            SELECT *
            FROM public.routex_reserve_regional_seats(
              $1::bigint,
              $2::integer,
              $3::integer,
              $4::text,
              false
            )
          `, [
            departure.id,
            passengerId,
            original.seat_count,
            original.booking_type
          ]);

          // Preserve addresses and link the original booking.
          const updated = await client.query(`
            UPDATE public.routex_regional_reservations
            SET pickup_address = $2,
                pickup_lat = $3,
                pickup_lng = $4,
                dropoff_address = $5,
                dropoff_lat = $6,
                dropoff_lng = $7,
                rebooked_from_reservation_id = $8,
                luggage_type = $9,
                luggage_count = $10,
                updated_at = now()
            WHERE id = $1
            RETURNING *
          `, [
            reserved.rows[0].id,
            original.pickup_address,
            original.pickup_lat,
            original.pickup_lng,
            original.dropoff_address,
            original.dropoff_lat,
            original.dropoff_lng,
            originalId,
            original.luggage_type,
            original.luggage_count
          ]);

          const row = updated.rows[0];

          await regionalNotification(client, {
            role: "driver",
            accountId: departure.driver_id,
            departureId: departure.id,
            reservationId: row.id,
            type: "new_reservation",
            title: "Town Connect - New reservation",
            message: `${row.seat_count} seat(s) reserved. Open Town Connect to view the passenger details.`
          });

          await regionalNotification(client, {
            role: "passenger",
            accountId: passengerId,
            departureId: departure.id,
            reservationId: row.id,
            type: "new_reservation",
            title: "Town Connect - Rebooking successful",
            message: "Your replacement reservation has been created. Open Town Connect to view its confirmation status."
          });

          return row;
        }
      );

      res.status(201).json(result);
    })
  );


  // Verify ownership of a regional conversation.
  async function regionalChatAccess(
    client, reservationId, role, accountId, lock = false
  ) {

    const result = await client.query(`
      SELECT rr.id,
             rr.passenger_id,
             rr.status AS reservation_status,
             d.id AS departure_id,
             d.driver_id,
             d.status AS departure_status
      FROM public.routex_regional_reservations rr
      JOIN public.routex_regional_departures d
        ON d.id = rr.departure_id
      WHERE rr.id = $1
        AND rr.is_test = false
        AND d.is_test = false
        AND (
          ($2::text = 'passenger' AND rr.passenger_id = $3)
          OR
          ($2::text = 'driver' AND d.driver_id = $3)
        )
      ${lock ? "FOR UPDATE OF d, rr" : ""}
    `, [reservationId, role, accountId]);

    if (!result.rowCount) {
      regionalError("Conversation not available.");
    }

    return result.rows[0];
  }

  function regionalChatOpen(row) {
    return [
      "reserved", "confirmed", "boarded"
    ].includes(row.reservation_status) &&
    [
      "published", "confirmed", "boarding",
      "in_progress", "arrived"
    ].includes(row.departure_status);
  }

  // Register passenger and driver chat endpoints.
  for (const role of ["passenger", "driver"]) {

    const auth = role === "driver"
      ? authenticateDriver
      : authenticatePassenger;

    const prefix = role === "driver"
      ? `${base}/driver/reservations`
      : `${base}/reservations`;

    function accountId(req) {
      return role === "driver"
        ? req.authenticatedDriverId
        : req.farePassengerId;
    }

    // Read conversation.
    app.get(`${prefix}/:id/messages`,
      auth,
      requireEnabled,
      handle(async (req, res) => {

        if (!validId(req.params.id)) {
          return res.status(400).json({
            error: "Invalid reservation."
          });
        }

        const access = await regionalChatAccess(
          pool,
          req.params.id,
          role,
          accountId(req)
        );

        const messages = await pool.query(`
          SELECT *
          FROM (
            SELECT id,
                   reservation_id,
                   sender_type,
                   sender_id,
                   message,
                   is_read,
                   created_at
            FROM public.routex_regional_messages
            WHERE reservation_id = $1
            ORDER BY id DESC
            LIMIT 100
          ) recent
          ORDER BY id ASC
        `, [access.id]);

        res.json({
          can_send: regionalChatOpen(access),
          messages: messages.rows
        });
      })
    );

    // Send a private message.
    app.post(`${prefix}/:id/messages`,
      auth,
      requireEnabled,
      handle(async (req, res) => {

        const message = typeof req.body?.message === "string"
          ? req.body.message.trim()
          : "";

        if (
          !validId(req.params.id) ||
          !message ||
          message.length > 2000
        ) {
          return res.status(400).json({
            error: "Enter a valid message."
          });
        }

        const result = await regionalTransaction(
          async client => {

            // Preserve departure-first lock ordering.
            const initial = await regionalChatAccess(
              client,
              req.params.id,
              role,
              accountId(req)
            );

            await client.query(`
              SELECT id
              FROM public.routex_regional_departures
              WHERE id = $1
              FOR UPDATE
            `, [initial.departure_id]);

            const access = await regionalChatAccess(
              client,
              req.params.id,
              role,
              accountId(req),
              true
            );

            if (!regionalChatOpen(access)) {
              regionalError(
                "This conversation is closed."
              );
            }

            // Limit message flooding within a conversation.
            const limits = await client.query(`
              SELECT
                COUNT(*) FILTER (
                  WHERE created_at >
                    now() - interval '1 minute'
                ) AS minute_count,
                COUNT(*) AS hour_count
              FROM public.routex_regional_messages
              WHERE reservation_id = $1
                AND sender_type = $2
                AND sender_id = $3
                AND created_at >
                  now() - interval '1 hour'
            `, [
              access.id,
              role,
              accountId(req)
            ]);

            if (
              Number(limits.rows[0].minute_count) >= 15 ||
              Number(limits.rows[0].hour_count) >= 150
            ) {
              regionalError(
                "Too many messages. Please wait before sending again."
              );
            }

            const inserted = await client.query(`
              INSERT INTO public.routex_regional_messages (
                reservation_id,
                sender_type,
                sender_id,
                message
              )
              VALUES ($1,$2,$3,$4)
              RETURNING *
            `, [
              access.id,
              role,
              accountId(req),
              message
            ]);

            const recipientRole = role === "driver"
              ? "passenger"
              : "driver";

            const recipientId = role === "driver"
              ? access.passenger_id
              : access.driver_id;

            await regionalNotification(client, {
              role: recipientRole,
              accountId: recipientId,
              departureId: access.departure_id,
              reservationId: access.id,
              type: "new_message",
              title: "Town Connect - New message",
              message: "You have a new private message."
            });

            return inserted.rows[0];
          }
        );

        res.status(201).json(result);
      })
    );

    // Mark received messages as read.
    app.post(`${prefix}/:id/messages/read`,
      auth,
      requireEnabled,
      handle(async (req, res) => {

        const throughId = req.body?.through_message_id;

        if (
          !validId(req.params.id) ||
          !validId(throughId)
        ) {
          return res.status(400).json({
            error: "Invalid conversation or message."
          });
        }

        const access = await regionalChatAccess(
          pool,
          req.params.id,
          role,
          accountId(req)
        );

        const result = await pool.query(`
          UPDATE public.routex_regional_messages
          SET is_read = true
          WHERE reservation_id = $1
            AND sender_type <> $2
            AND id <= $3
            AND is_read = false
        `, [
          access.id,
          role,
          throughId
        ]);

        res.json({
          success: true,
          marked_read: result.rowCount
        });
      })
    );
  }


  // Publish a return journey linked to an outbound departure.
  app.post(`${base}/driver/departures/:id/return`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      const outboundId = req.params.id;
      const driverId = req.authenticatedDriverId;

      const {
        departure_at,
        estimated_arrival_at,
        seats_offered,
        minimum_passengers,
        pickup_point,
        dropoff_point,
        private_booking_allowed = true,
        luggage_policy = "limited",
        luggage_notes = ""
      } = req.body || {};

      const seats = Number(seats_offered);
      const minimum = Number(minimum_passengers);

      function validDate(value) {
        return typeof value === "string" &&
          /(Z|[+-]\d{2}:\d{2})$/i.test(value) &&
          Number.isFinite(Date.parse(value));
      }

      if (
        !validId(outboundId) ||
        !validDate(departure_at) ||

        Date.parse(departure_at) <= Date.now() + 3600000 ||

        !Number.isInteger(seats) ||
        seats < 1 || seats > 6 ||
        !Number.isInteger(minimum) ||
        minimum < 1 || minimum > seats ||
        typeof private_booking_allowed !== "boolean" ||
        !validRegionalLuggagePolicy(
          luggage_policy, luggage_notes
        ) ||
        typeof pickup_point !== "string" ||
        !pickup_point.trim() ||
        pickup_point.length > 500 ||
        typeof dropoff_point !== "string" ||
        !dropoff_point.trim() ||
        dropoff_point.length > 500
      ) {
        return res.status(400).json({
          error: "Check the return journey details."
        });
      }

      const result = await regionalTransaction(
        async client => {

          // Match the publishing function's driver-first lock.
          const driver = await client.query(`
            SELECT id
            FROM public.drivers
            WHERE id = $1
              AND role = 'driver'
            FOR UPDATE
          `, [driverId]);

          if (!driver.rowCount) {
            regionalError("Driver not available.");
          }

          const found = await client.query(`
            SELECT d.*,
                   r.origin_town,
                   r.destination_town
            FROM public.routex_regional_departures d
            JOIN public.routex_regional_routes r
              ON r.id = d.route_id
            WHERE d.id = $1
              AND d.driver_id = $2
              AND d.is_test = false
            FOR UPDATE OF d
          `, [outboundId, driverId]);

          const outbound = found.rows[0];

          if (
            !outbound ||
            ![
              "published",
              "confirmed",
              "boarding",
              "in_progress",
              "arrived",
              "completed"
            ].includes(outbound.status)
          ) {
            regionalError(
              "Outbound journey is unavailable."
            );
          }

          if (outbound.outbound_departure_id) {
            regionalError(
              "This journey is already a linked return."
            );
          }

          const existing = await client.query(`
            SELECT id
            FROM public.routex_regional_departures
            WHERE outbound_departure_id = $1
              AND status <> 'cancelled'
              AND is_test = false
            LIMIT 1
          `, [outboundId]);

          if (existing.rowCount) {
            regionalError(
              "A return journey already exists."
            );
          }

          const arrival = outbound.arrived_at
            || outbound.estimated_arrival_at;

          if (!arrival) {
            regionalError(
              "The outbound arrival estimate is unavailable."
            );
          }

          const earliestReturn =
            new Date(arrival).getTime() + 1800000;

          if (
            Date.parse(departure_at) < earliestReturn
          ) {
            regionalError(
              "Allow at least 30 minutes after arrival before the return departure."
            );
          }

          // Find the reverse route.
          const reverse = await client.query(`
            SELECT id
            FROM public.routex_regional_routes
            WHERE origin_town = $1
              AND destination_town = $2
              AND is_active = true
            LIMIT 1
          `, [
            outbound.destination_town,
            outbound.origin_town
          ]);

          if (!reverse.rowCount) {
            regionalError(
              "The return route is not available."
            );
          }

          const returnArrival = await calculateRegionalArrival(
            reverse.rows[0].id,
            departure_at,
            client
          );

          // Existing publishing function validates
          // approval, capacity, fares and conflicts.
          const published = await client.query(`
            SELECT *
            FROM public.routex_publish_regional_departure(
              $1::integer,
              $2::bigint,
              $3::timestamptz,
              $4::timestamptz,
              $5::integer,
              $6::text,
              $7::text,
              $8::boolean,
              false
            )
          `, [
            driverId,
            reverse.rows[0].id,
            departure_at,
            returnArrival.toISOString(),
            seats,
            pickup_point.trim(),
            dropoff_point.trim(),
            private_booking_allowed
          ]);

          const updated = await client.query(`
            UPDATE public.routex_regional_departures
            SET outbound_departure_id = $2,
                minimum_passengers = $3,
                luggage_policy = $4,
                luggage_notes = $5,
                confirmation_deadline_at =
                  departure_at - interval '1 hour',
                updated_at = now()
            WHERE id = $1
            RETURNING *
          `, [
            published.rows[0].id,
            outboundId,
            minimum,
            luggage_policy,
            luggage_notes.trim()
          ]);

          return updated.rows[0];
        }
      );

      res.status(201).json(result);
    })
  );


  // Passenger submits a travel request.
  app.post(`${base}/waitlist`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      const {
        route_id,
        travel_date,
        preferred_departure_time = null,
        seat_count,
        preferred_category = "any",
        booking_type = "shared",
        luggage_type = "none",
        luggage_count = 0
      } = req.body || {};

      const seats = Number(seat_count);
      const passengerId = req.farePassengerId;

      if (
        !validId(route_id) ||
        typeof travel_date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(travel_date) ||
        !Number.isFinite(Date.parse(travel_date)) ||
        new Date(travel_date).toISOString().slice(0,10)
          !== travel_date ||
        (
          preferred_departure_time !== null &&
          (
            typeof preferred_departure_time !== "string" ||
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(
              preferred_departure_time
            )
          )
        ) ||
        !Number.isInteger(seats) ||
        seats < 1 || seats > 6 ||
        !["any", "standard", "xl"].includes(
          preferred_category
        ) ||
        !["shared", "private"].includes(booking_type) ||
        (preferred_category === "standard" && seats > 4) ||
        !validRegionalLuggage(luggage_type, luggage_count)
      ) {
        return res.status(400).json({
          error: "Check your travel requirements."
        });
      }

      const result = await regionalTransaction(
        async client => {

          await client.query(
            "SELECT pg_advisory_xact_lock($1::bigint)",
            [passengerId]
          );

          const route = await client.query(`
            SELECT id
            FROM public.routex_regional_routes
            WHERE id = $1
              AND is_active = true
          `, [route_id]);

          if (!route.rowCount) {
            regionalError("Route unavailable.");
          }

          const dateCheck = await client.query(`
            SELECT $1::date BETWEEN
              (now() AT TIME ZONE
                'Africa/Johannesburg')::date
              AND
              (now() AT TIME ZONE
                'Africa/Johannesburg')::date + 90
              AS valid
          `, [travel_date]);

          if (!dateCheck.rows[0].valid) {
            regionalError(
              "Select a travel date within the next 90 days."
            );
          }

          if (preferred_departure_time !== null) {
            const timeCheck = await client.query(`
              SELECT (
                ($1::date + $2::time)
                AT TIME ZONE 'Africa/Johannesburg'
              ) > now() AS valid
            `, [
              travel_date,
              preferred_departure_time
            ]);

            if (!timeCheck.rows[0].valid) {
              regionalError(
                "Preferred departure time has passed."
              );
            }
          }

          const existing = await client.query(`
            SELECT id
            FROM public.routex_regional_waitlist
            WHERE passenger_id = $1
              AND route_id = $2
              AND travel_date = $3::date
              AND status = 'waiting'
              AND is_test = false
            FOR UPDATE
          `, [
            passengerId,
            route_id,
            travel_date
          ]);

          // Update an existing request instead of
          // inflating demand with duplicate requests.
          if (existing.rowCount) {

            const updated = await client.query(`
              UPDATE public.routex_regional_waitlist
              SET preferred_departure_time = $2::time,
                  seat_count = $3,
                  preferred_category = $4,
                  booking_type = $5,
                  luggage_type = $6,
                  luggage_count = $7,
                  updated_at = now()
              WHERE id = $1
              RETURNING *
            `, [
              existing.rows[0].id,
              preferred_departure_time,
              seats,
              preferred_category,
              booking_type,
              luggage_type,
              luggage_count
            ]);

            return updated.rows[0];
          }

          const inserted = await client.query(`
            INSERT INTO public.routex_regional_waitlist (
              passenger_id,
              route_id,
              travel_date,
              preferred_departure_time,
              seat_count,
              preferred_category,
              booking_type,
              luggage_type,
              luggage_count,
              status,
              is_test
            )
            VALUES (
              $1,$2,$3::date,$4::time,
              $5,$6,$7,$8,$9,'waiting',false
            )
            RETURNING *
          `, [
            passengerId,
            route_id,
            travel_date,
            preferred_departure_time,
            seats,
            preferred_category,
            booking_type,
            luggage_type,
            luggage_count
          ]);

          return inserted.rows[0];
        }
      );

      res.json(result);
    })
  );

  // Passenger views their travel requests.
  app.get(`${base}/waitlist/mine`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      const result = await pool.query(`
        SELECT w.*,
               r.origin_town,
               r.destination_town
        FROM public.routex_regional_waitlist w
        JOIN public.routex_regional_routes r
          ON r.id = w.route_id
        WHERE w.passenger_id = $1
          AND w.is_test = false
        ORDER BY w.travel_date, w.created_at DESC
        LIMIT 100
      `, [req.farePassengerId]);

      res.json(result.rows);
    })
  );

  // Passenger withdraws a travel request.
  app.post(`${base}/waitlist/:id/cancel`,
    authenticatePassenger,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid travel request."
        });
      }

      const result = await pool.query(`
        UPDATE public.routex_regional_waitlist
        SET status = 'cancelled',
            updated_at = now()
        WHERE id = $1
          AND passenger_id = $2
          AND status = 'waiting'
          AND is_test = false
        RETURNING *
      `, [
        req.params.id,
        req.farePassengerId
      ]);

      if (!result.rowCount) {
        regionalError("Travel request unavailable.");
      }

      res.json(result.rows[0]);
    })
  );

    // Approved drivers view individual travel requests.
  app.get(`${base}/driver/demand`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      const result = await pool.query(`
        SELECT
          w.id AS request_id,
          p.full_name AS passenger_name,
          p.profile_image AS passenger_photo,
          w.route_id,
          r.origin_town,
          r.destination_town,
          w.travel_date::text AS travel_date,
          TO_CHAR(w.preferred_departure_time, 'HH24:MI')
            AS preferred_departure_time,
          w.preferred_category,
          w.booking_type,
          w.seat_count::integer AS requested_seats,
          w.luggage_type,
          w.luggage_count,
          w.created_at
        FROM public.routex_regional_waitlist w
        JOIN public.passengers p
          ON p.id = w.passenger_id
        JOIN public.routex_regional_routes r
          ON r.id = w.route_id
        JOIN public.routex_regional_drivers rd
          ON rd.route_id = w.route_id
        WHERE rd.driver_id = $1
          AND rd.status = 'approved'
          AND r.is_active = true
          AND w.status = 'waiting'
          AND w.is_test = false
          AND w.travel_date BETWEEN
            (now() AT TIME ZONE
              'Africa/Johannesburg')::date
            AND
            (now() AT TIME ZONE
              'Africa/Johannesburg')::date + 90
          AND (
            w.preferred_departure_time IS NULL
            OR (
              (w.travel_date + w.preferred_departure_time)
              AT TIME ZONE 'Africa/Johannesburg'
            ) > now()
          )
        ORDER BY
          w.travel_date ASC,
          w.preferred_departure_time ASC NULLS LAST,
          w.created_at ASC,
          w.id ASC
      `, [req.authenticatedDriverId]);

      res.json(result.rows);
    })
  );

  function validRegionalLuggagePolicy(policy, notes) {
    return ["allowed", "limited", "none"].includes(policy)
      && typeof notes === "string"
      && notes.trim().length <= 300;
  }

  function validRegionalLuggage(type, count) {
    return ["none", "small", "standard"].includes(type)
      && Number.isInteger(count)
      && count >= 0
      && count <= 12
      && (
        (type === "none" && count === 0) ||
        (type !== "none" && count > 0)
      );
  }

  function regionalLuggageCompatible(policy, type) {
    return type === "none"
      || policy === "allowed"
      || (policy === "limited" && type === "small");
  }


  // Town Connect notification inbox.
  for (const role of ["passenger", "driver"]) {

    const auth = role === "driver"
      ? authenticateDriver
      : authenticatePassenger;

    const prefix = role === "driver"
      ? `${base}/driver/notifications`
      : `${base}/notifications`;

    function notificationAccount(req) {
      return role === "driver"
        ? req.authenticatedDriverId
        : req.farePassengerId;
    }

    app.get(prefix,
      auth,
      requireEnabled,
      handle(async (req, res) => {

        const accountId = notificationAccount(req);

        const result = await pool.query(`
          SELECT *
          FROM public.routex_regional_notifications
          WHERE recipient_type = $1
            AND recipient_id = $2
            AND is_test = false
          ORDER BY created_at DESC, id DESC
          LIMIT 100
        `, [role, accountId]);

        const unread = await pool.query(`
          SELECT COUNT(*)::integer AS unread_count
          FROM public.routex_regional_notifications
          WHERE recipient_type = $1
            AND recipient_id = $2
            AND is_read = false
            AND is_test = false
        `, [role, accountId]);

        res.json({
          notifications: result.rows,
          unread_count: unread.rows[0].unread_count
        });
      })
    );

    // Mark an individual notification as read.
    app.post(`${prefix}/:id/read`,
      auth,
      requireEnabled,
      handle(async (req, res) => {

        if (!validId(req.params.id)) {
          return res.status(400).json({
            error: "Invalid notification."
          });
        }

        const result = await pool.query(`
          UPDATE public.routex_regional_notifications
          SET is_read = true
          WHERE id = $1
            AND recipient_type = $2
            AND recipient_id = $3
            AND is_test = false
          RETURNING id
        `, [
          req.params.id,
          role,
          notificationAccount(req)
        ]);

        if (!result.rowCount) {
          regionalError("Notification not found.");
        }

        res.json({ success: true });
      })
    );

    // Mark all notifications as read.
    app.post(`${prefix}/read-all`,
      auth,
      requireEnabled,
      handle(async (req, res) => {

        const result = await pool.query(`
          UPDATE public.routex_regional_notifications
          SET is_read = true
          WHERE recipient_type = $1
            AND recipient_id = $2
            AND is_read = false
            AND is_test = false
        `, [
          role,
          notificationAccount(req)
        ]);

        res.json({
          success: true,
          marked_read: result.rowCount
        });
      })
    );
  }


  // Town Connect automatic deadline processor.
  let regionalDeadlineRunning = false;

  async function processRegionalDeadlines() {

    if (regionalDeadlineRunning) return;

    regionalDeadlineRunning = true;

    try {

      const result = await pool.query(`
        SELECT public.routex_process_regional_deadlines()
          AS result
      `);

      const summary = result.rows[0]?.result;

      // Match waiting passengers with available departures.
      if (summary?.enabled === true) {

        const matching = await pool.query(`
          SELECT public.routex_match_regional_waitlist()
            AS result
        `);

        const matches = matching.rows[0]?.result;

        if (matches?.notifications_created > 0) {
          console.log(
            "[Town Connect] Waitlist matches:",
            matches.notifications_created
          );
        }
      }


      if (
        summary?.enabled &&
        (
          summary.reminders_created > 0 ||
          summary.departures_cancelled > 0 ||
          summary.waitlist_expired > 0
        )
      ) {
        console.log(
          "[Town Connect] Deadline processing:",
          summary
        );
      }

    } catch (error) {

      console.error(
        "[Town Connect] Deadline processing failed:",
        error.message
      );

    } finally {

      regionalDeadlineRunning = false;

    }
  }


  // Persistent Town Connect push delivery.
  let regionalPushRunning = false;

  async function processRegionalPushes() {
    if (regionalPushRunning) return;
    if (process.env.ROUTEX_PUSH_ENABLED !== "true") return;

    regionalPushRunning = true;

    try {
      const settings = await pool.query(`
        SELECT enabled
        FROM public.routex_regional_settings
        WHERE id = 1
      `);

      if (settings.rows[0]?.enabled !== true) return;

      // Expire old notifications and abandoned attempts.
      await pool.query(`
        UPDATE public.routex_regional_notifications
        SET push_status = 'skipped',
            push_last_error = 'Expired or attempts exhausted'
        WHERE is_test = false
          AND (
            push_status IN ('pending', 'failed')
            OR (
              push_status = 'processing'
              AND push_attempted_at < now() - interval '10 minutes'
            )
          )
          AND (
            created_at < now() - interval '30 minutes'
            OR push_attempts >= 3
          )
      `);

      for (let i = 0; i < 20; i++) {
        const claimed = await pool.query(`
          WITH next_notice AS (
            SELECT id
            FROM public.routex_regional_notifications
            WHERE is_test = false
              AND push_attempts < 3
              AND created_at >= now() - interval '30 minutes'
              AND (
                push_status = 'pending'
                OR (
                  push_status = 'failed'
                  AND push_attempted_at <
                      now() - interval '60 seconds'
                )
                OR (
                  push_status = 'processing'
                  AND push_attempted_at <
                      now() - interval '10 minutes'
                )
              )
            ORDER BY created_at, id
            LIMIT 1
            FOR UPDATE SKIP LOCKED
          )
          UPDATE public.routex_regional_notifications n
          SET push_status = 'processing',
              push_attempts = n.push_attempts + 1,
              push_attempted_at = now()
          FROM next_notice
          WHERE n.id = next_notice.id
          RETURNING n.*
        `);

        const n = claimed.rows[0];

        if (!n) break;

        let status = "failed";
        let lastError = null;

        try {
          if (n.is_read) {
            status = "skipped";
            lastError = "Already read";
          } else {
            const result = await sendAccountPush({
              role: n.recipient_type,
              accountId: n.recipient_id,
              title: n.title,
              body: n.notification_type === "new_message"
                ? "You have a new private message."
                : n.message,
              type: `town_connect_${n.notification_type}`,
              entityId: n.reservation_id || n.departure_id
            });

            if (result?.sent > 0) {
              status = "sent";
            } else if (result?.failed || result?.disabled) {
              status = "failed";
              lastError = "Push delivery unavailable";
            } else {
              status = "skipped";
              lastError = "No eligible device or restricted account";
            }
          }
        } catch (error) {
          status = "failed";
          lastError = String(
            error.code || "delivery_failed"
          ).slice(0, 200);
        }

        await pool.query(`
          UPDATE public.routex_regional_notifications
          SET push_status = $2,
              push_last_error = $3,
              push_sent_at = CASE
                WHEN $2 = 'sent' THEN now()
                ELSE push_sent_at
              END
          WHERE id = $1
            AND push_status = 'processing'
            AND push_attempts = $4
        `, [n.id, status, lastError, n.push_attempts]);
      }

    } catch (error) {
      console.error(
        "[Town Connect] Push worker:",
        error.code || "unknown"
      );
    } finally {
      regionalPushRunning = false;
    }
  }

  const regionalPushTimer = setInterval(
    processRegionalPushes,
    5000
  );

  regionalPushTimer.unref();

  const regionalDeadlineTimer = setInterval(
    processRegionalDeadlines,
    60000
  );

  regionalDeadlineTimer.unref();


  // Town Connect journey controls.

  async function regionalOwnedDeparture(
    client, departureId, driverId
  ) {
    const result = await client.query(`
      SELECT *
      FROM public.routex_regional_departures
      WHERE id = $1
        AND driver_id = $2
        AND is_test = false
      FOR UPDATE
    `, [departureId, driverId]);

    if (!result.rowCount) {
      regionalError("Departure unavailable.");
    }

    return result.rows[0];
  }

  // Mark a passenger reservation as collected.
  app.post(`${base}/driver/reservations/:id/collect`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid reservation."
        });
      }

      const result = await regionalTransaction(
        async client => {

          const found = await client.query(`
            SELECT rr.departure_id
            FROM public.routex_regional_reservations rr
            JOIN public.routex_regional_departures d
              ON d.id = rr.departure_id
            WHERE rr.id = $1
              AND d.driver_id = $2
              AND rr.is_test = false
              AND d.is_test = false
          `, [
            req.params.id,
            req.authenticatedDriverId
          ]);

          if (!found.rowCount) {
            regionalError("Reservation unavailable.");
          }

          const departure = await regionalOwnedDeparture(
            client,
            found.rows[0].departure_id,
            req.authenticatedDriverId
          );

          if (!["confirmed", "boarding"].includes(
            departure.status
          )) {
            regionalError(
              "Confirm the departure before collecting passengers."
            );
          }

          if (
            Date.now() <
            new Date(departure.departure_at).getTime()
              - 3600000
          ) {
            regionalError(
              "Passenger collection opens one hour before departure."
            );
          }

          const updated = await client.query(`
            UPDATE public.routex_regional_reservations
            SET status = 'boarded',
                boarded_at = now(),
                updated_at = now()
            WHERE id = $1
              AND departure_id = $2
              AND status = 'confirmed'
              AND driver_confirmed_at IS NOT NULL
              AND is_test = false
            RETURNING *
          `, [req.params.id, departure.id]);

          if (!updated.rowCount) {
            regionalError(
              "Passenger reservation is not ready for collection."
            );
          }

          await client.query(`
            UPDATE public.routex_regional_departures
            SET status = 'boarding',
                boarding_started_at =
                  COALESCE(boarding_started_at, now()),
                updated_at = now()
            WHERE id = $1
          `, [departure.id]);

          const reservation = updated.rows[0];

          await regionalNotification(client, {
            role: "passenger",
            accountId: reservation.passenger_id,
            departureId: departure.id,
            reservationId: reservation.id,
            type: "passenger_collected",
            title: "Passenger collected",
            message: "Your driver marked you as collected. Contact RouteX support if this is incorrect."
          });

          return reservation;
        }
      );

      res.json(result);
    })
  );

  // Start the regional journey.
  app.post(`${base}/driver/departures/:id/start`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid departure."
        });
      }

      const result = await regionalTransaction(
        async client => {

          const departure = await regionalOwnedDeparture(
            client,
            req.params.id,
            req.authenticatedDriverId
          );

          if (departure.status !== "boarding") {
            regionalError(
              "Collect your passengers before starting."
            );
          }

          const counts = await client.query(`
            SELECT
              COUNT(*) FILTER (
                WHERE status = 'boarded'
              )::integer AS collected,
              COUNT(*) FILTER (
                WHERE status IN ('reserved', 'confirmed')
              )::integer AS outstanding
            FROM public.routex_regional_reservations
            WHERE departure_id = $1
              AND is_test = false
          `, [departure.id]);

          if (counts.rows[0].collected < 1) {
            regionalError("No passengers collected.");
          }

          if (counts.rows[0].outstanding > 0) {
            regionalError(
              "Resolve outstanding passenger pickups first."
            );
          }

          const updated = await client.query(`
            UPDATE public.routex_regional_departures
            SET status = 'in_progress',
                started_at = now(),
                updated_at = now()
            WHERE id = $1
            RETURNING *
          `, [departure.id]);

          return updated.rows[0];
        }
      );

      res.json(result);
    })
  );

  // Complete the regional journey.
  app.post(`${base}/driver/departures/:id/complete`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid departure."
        });
      }

      const result = await regionalTransaction(
        async client => {

          const departure = await regionalOwnedDeparture(
            client,
            req.params.id,
            req.authenticatedDriverId
          );

          if (!["in_progress", "arrived"].includes(
            departure.status
          )) {
            regionalError(
              "Start the journey before completing it."
            );
          }

          const completed = await client.query(`
            UPDATE public.routex_regional_reservations
            SET status = 'completed',
                completed_at = now(),
                updated_at = now()
            WHERE departure_id = $1
              AND status = 'boarded'
              AND is_test = false
            RETURNING id, passenger_id
          `, [departure.id]);

          if (!completed.rowCount) {
            regionalError("No collected passengers found.");
          }

          const updated = await client.query(`
            UPDATE public.routex_regional_departures
            SET status = 'completed',
                arrived_at = COALESCE(arrived_at, now()),
                completed_at = now(),
                updated_at = now()
            WHERE id = $1
            RETURNING *
          `, [departure.id]);

          for (const passenger of completed.rows) {

            await regionalNotification(client, {
              role: "passenger",
              accountId: passenger.passenger_id,
              departureId: departure.id,
              reservationId: passenger.id,
              type: "journey_completed",
              title: "Town Connect journey completed",
              message: "Thank you for travelling with RouteX Town Connect."
            });

          }

          return updated.rows[0];
        }
      );

      res.json(result);
    })
  );


  // Mark a passenger as unavailable.
  app.post(`${base}/driver/reservations/:id/no-show`,
    authenticateDriver,
    requireEnabled,
    handle(async (req, res) => {

      if (!validId(req.params.id)) {
        return res.status(400).json({
          error: "Invalid reservation."
        });
      }

      const result = await regionalTransaction(
        async client => {

          const found = await client.query(`
            SELECT rr.departure_id
            FROM public.routex_regional_reservations rr
            JOIN public.routex_regional_departures d
              ON d.id = rr.departure_id
            WHERE rr.id = $1
              AND d.driver_id = $2
              AND rr.is_test = false
              AND d.is_test = false
          `, [
            req.params.id,
            req.authenticatedDriverId
          ]);

          if (!found.rowCount) {
            regionalError("Reservation unavailable.");
          }

          const departure = await regionalOwnedDeparture(
            client,
            found.rows[0].departure_id,
            req.authenticatedDriverId
          );

          if (!["confirmed", "boarding"].includes(
            departure.status
          )) {
            regionalError(
              "Departure is not ready for boarding."
            );
          }

          if (
            Date.now() <
            new Date(departure.departure_at).getTime()
          ) {
            regionalError(
              "Please allow the passenger until departure time."
            );
          }

          const updated = await client.query(`
            UPDATE public.routex_regional_reservations
            SET status = 'no_show',
                updated_at = now()
            WHERE id = $1
              AND departure_id = $2
              AND status IN ('reserved', 'confirmed')
              AND payment_status = 'unpaid'
              AND is_test = false
            RETURNING *
          `, [req.params.id, departure.id]);

          if (!updated.rowCount) {
            regionalError(
              "Reservation cannot be marked unavailable."
            );
          }

          const reservation = updated.rows[0];

          await regionalNotification(client, {
            role: "passenger",
            accountId: reservation.passenger_id,
            departureId: departure.id,
            reservationId: reservation.id,
            type: "reservation_cancelled",
            title: "Passenger not available",
            message: "Your driver marked you as unavailable for collection. Contact RouteX support if this is incorrect."
          });

          return reservation;
        }
      );

      res.json(result);
    })
  );


  // Town Connect admin overview.
  app.get("/admin/regional-connect/overview",
    requireRouteXAdmin,
    handle(async (req, res) => {

      const result = await pool.query(`
        SELECT

          (
            SELECT COUNT(*)::integer
            FROM public.routex_regional_departures
            WHERE is_test = false
              AND status IN ('published', 'confirmed')
              AND departure_at > now()
          ) AS upcoming_departures,

          (
            SELECT COUNT(*)::integer
            FROM public.routex_regional_departures
            WHERE is_test = false
              AND status IN (
                'boarding', 'in_progress', 'arrived'
              )
          ) AS active_journeys,

          (
            SELECT COUNT(*)::integer
            FROM public.routex_regional_departures
            WHERE is_test = false
              AND status = 'completed'
          ) AS completed_journeys,

          (
            SELECT COALESCE(SUM(seat_count), 0)::integer
            FROM public.routex_regional_reservations
            WHERE is_test = false
              AND status IN (
                'reserved', 'confirmed', 'boarded'
              )
          ) AS reserved_seats,

          (
            SELECT COALESCE(SUM(seat_count), 0)::integer
            FROM public.routex_regional_reservations
            WHERE is_test = false
              AND status = 'completed'
          ) AS passengers_transported,

          (
            SELECT COALESCE(SUM(total_fare), 0)
            FROM public.routex_regional_reservations
            WHERE is_test = false
              AND status = 'completed'
          ) AS completed_fare_value,

          (
            SELECT COALESCE(SUM(seat_count), 0)::integer
            FROM public.routex_regional_waitlist
            WHERE is_test = false
              AND status = 'waiting'
              AND travel_date >= (
                now() AT TIME ZONE 'Africa/Johannesburg'
              )::date
          ) AS waiting_passengers,

          (
            SELECT COUNT(DISTINCT driver_id)::integer
            FROM public.routex_regional_drivers
            WHERE status = 'approved'
          ) AS approved_drivers,

          (
            SELECT COUNT(*)::integer
            FROM public.routex_regional_drivers
            WHERE status = 'pending'
          ) AS pending_applications,

          (
            SELECT enabled
            FROM public.routex_regional_settings
            WHERE id = 1
          ) AS enabled

      `);

      res.json(result.rows[0]);
    })
  );

  // Admin departure monitoring.
  app.get("/admin/regional-connect/departures",
    requireRouteXAdmin,
    handle(async (req, res) => {

      const result = await pool.query(`
        SELECT
          d.*,
          r.origin_town,
          r.destination_town,
          dr.full_name AS driver_name,
          dr.vehicle_type,
          dr.profile_image,
          a.occupied_seats,
          a.available_seats,

          COALESCE((
            SELECT SUM(rr.total_fare)
            FROM public.routex_regional_reservations rr
            WHERE rr.departure_id = d.id
              AND rr.is_test = false
              AND rr.status IN (
                'reserved', 'confirmed',
                'boarded', 'completed'
              )
          ), 0) AS fare_value

        FROM public.routex_regional_departures d

        JOIN public.routex_regional_routes r
          ON r.id = d.route_id

        JOIN public.drivers dr
          ON dr.id = d.driver_id

        JOIN public.routex_regional_availability a
          ON a.departure_id = d.id

        WHERE d.is_test = false

        ORDER BY d.departure_at DESC

        LIMIT 200
      `);

      res.json(result.rows);
    })
  );

  // Admin passenger demand by route and travel date.
  app.get("/admin/regional-connect/demand",
    requireRouteXAdmin,
    handle(async (req, res) => {

      const result = await pool.query(`
        SELECT
          w.route_id,
          r.origin_town,
          r.destination_town,
          w.travel_date,
          w.preferred_category,
          w.booking_type,
          COUNT(*)::integer AS total_requests,
          SUM(w.seat_count)::integer AS requested_seats

        FROM public.routex_regional_waitlist w

        JOIN public.routex_regional_routes r
          ON r.id = w.route_id

        WHERE w.is_test = false
          AND w.status = 'waiting'
          AND w.travel_date >= (
            now() AT TIME ZONE 'Africa/Johannesburg'
          )::date

        GROUP BY
          w.route_id,
          r.origin_town,
          r.destination_town,
          w.travel_date,
          w.preferred_category,
          w.booking_type

        ORDER BY
          w.travel_date,
          requested_seats DESC

        LIMIT 200
      `);

      res.json(result.rows);
    })
  );


  // Admin notification delivery monitoring.
  app.get("/admin/regional-connect/notifications",
    requireRouteXAdmin,
    handle(async (req, res) => {

      const summary = await pool.query(`
        SELECT
          COUNT(*)::integer AS total,
          COUNT(*) FILTER (
            WHERE push_status = 'pending'
          )::integer AS pending,
          COUNT(*) FILTER (
            WHERE push_status = 'processing'
          )::integer AS processing,
          COUNT(*) FILTER (
            WHERE push_status = 'sent'
          )::integer AS sent,
          COUNT(*) FILTER (
            WHERE push_status = 'failed'
          )::integer AS failed,
          COUNT(*) FILTER (
            WHERE push_status = 'skipped'
          )::integer AS skipped
        FROM public.routex_regional_notifications
        WHERE is_test = false
      `);

      const recent = await pool.query(`
        SELECT
          id,
          recipient_type,
          recipient_id,
          notification_type,
          title,
          departure_id,
          reservation_id,
          is_read,
          push_status,
          push_attempts,
          push_attempted_at,
          push_sent_at,
          push_last_error,
          created_at
        FROM public.routex_regional_notifications
        WHERE is_test = false
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      `);

      res.json({
        summary: summary.rows[0],
        notifications: recent.rows
      });

    })
  );

  console.log("Regional Connect routes registered.");
};
