const { sendAccountPush } = require("./pushNotifications");

function registerMonthlyTransportAccessRoutes(app, pool, authenticateDriver, requireRouteXAdmin, authenticatePassenger) {
  const termsVersion = "2.0";

  const selectedPlusCondition = (driverExpression) => `
    EXISTS (
      SELECT 1
      FROM public.driver_memberships dm
      JOIN public.driver_membership_plans dp
        ON dp.plan_code = dm.plan_code
      WHERE dm.driver_id = ${driverExpression}
        AND dm.plan_code = 'plus'
        AND dp.active = true
        AND dp.monthly_transport_access = true
        AND dm.status IN ('pending', 'active', 'grace')
        AND (now() AT TIME ZONE 'Africa/Johannesburg')::date
            BETWEEN dm.start_date AND dm.end_date
    )
  `;

  const handle = (fn) => async (req, res) => {
    try {
      res.set("Cache-Control", "no-store");
      await fn(req, res);
    } catch (error) {
      console.error("MONTHLY ACCESS ERROR:", error);
      res.status(500).json({
        error: "Unable to process monthly transport request."
      });
    }
  };

  // DRIVER PROGRAMME OVERVIEW
  app.get(
    "/driver/monthly-access",
    authenticateDriver,
    handle(async (req, res) => {
      const settings = await pool.query(`
        SELECT p.monthly_fee, s.enabled,
               b.billing_enabled,
               s.enforcement_enabled, s.billing_trigger
        FROM public.monthly_transport_access_settings s
        CROSS JOIN public.driver_membership_plans p
        CROSS JOIN public.driver_membership_settings b
        WHERE s.id = 1
          AND b.id = 1
          AND p.plan_code = 'plus'
          AND p.active = true
      `);

      const membership = await pool.query(`
        SELECT id, status, agreed_fee,
               agreement_version, agreement_accepted_at
        FROM public.monthly_transport_access_memberships
        WHERE driver_id = $1
      `, [req.authenticatedDriverId]);

      const eligibility = await pool.query(`
        SELECT approval_status,
               eligibility_status,
               passenger_capacity
        FROM public.monthly_transport_driver_eligibility
        WHERE driver_id = $1
      `, [req.authenticatedDriverId]);

      const planAccess = await pool.query(`
        SELECT ${selectedPlusCondition("$1")} AS plus_selected
      `, [req.authenticatedDriverId]);

      const currentMembership = membership.rows[0];
      const plusSelected = planAccess.rows[0]?.plus_selected === true;

      const canSubmitOffers =
        plusSelected &&
        settings.rows[0]?.enabled === true &&
        settings.rows[0]?.enforcement_enabled === false &&
        eligibility.rows[0]?.eligibility_status === "Eligible" &&
        ["pending", "active", "grace"].includes(currentMembership?.status) &&
        currentMembership?.agreement_version === termsVersion &&
        Boolean(currentMembership?.agreement_accepted_at);

      res.json({
        plus_selected: plusSelected,
        can_submit_offers: canSubmitOffers,
        eligibility: eligibility.rows[0] || {
          approval_status: "pending",
          eligibility_status: "Approval required"
        },
        settings: settings.rows[0],
        membership: membership.rows[0] || null,
        agreement_version: termsVersion
      });
    })
  );

  // JOIN PROGRAMME
  app.post(
    "/driver/monthly-access/join",
    authenticateDriver,
    handle(async (req, res) => {
      if (
        req.body?.accepted !== true ||
        req.body?.agreement_version !== termsVersion
      ) {
        return res.status(400).json({
          error: "Explicit acceptance of the current terms is required."
        });
      }

      const result = await pool.query(`
        INSERT INTO public.monthly_transport_access_memberships
          (driver_id, status, agreed_fee,
           agreement_version, agreement_accepted_at)
        SELECT d.id, 'pending', p.monthly_fee, $2, now()
        FROM public.drivers d
        CROSS JOIN public.monthly_transport_access_settings s
        CROSS JOIN public.driver_membership_plans p
        WHERE d.id = $1
          AND s.id = 1
          AND s.enabled = true
          AND p.plan_code = 'plus'
          AND p.active = true
          AND ${selectedPlusCondition("d.id")}
          AND EXISTS (
            SELECT 1
            FROM public.monthly_transport_driver_eligibility e
            WHERE e.driver_id = d.id
              AND (
                e.eligibility_status = 'Eligible'
                OR (
                  FALSE
                  AND e.driver_id = 30
                  AND e.approval_status = 'test_approved'
                  AND EXISTS (
                    SELECT 1
                    FROM public.monthly_transport_access_memberships existing
                    WHERE existing.driver_id = d.id
                      AND existing.agreement_version IS DISTINCT FROM $2
                      AND existing.status IN ('pending', 'active', 'grace')
                  )
                )
              )
          )
        ON CONFLICT (driver_id) DO UPDATE
        SET agreed_fee = EXCLUDED.agreed_fee,
            agreement_version = EXCLUDED.agreement_version,
            agreement_accepted_at = EXCLUDED.agreement_accepted_at,
            updated_at = now()
        WHERE monthly_transport_access_memberships.agreement_version
              IS DISTINCT FROM EXCLUDED.agreement_version
          AND monthly_transport_access_memberships.status
              IN ('pending', 'active', 'grace')
        RETURNING id, status, agreed_fee
      `, [req.authenticatedDriverId, termsVersion]);

      if (!result.rowCount) {
        return res.status(409).json({
          error: "Programme unavailable or membership already exists."
        });
      }

      res.status(201).json(result.rows[0]);
    })
  );

  // AVAILABLE CUSTOMER OPPORTUNITIES
  app.get(
    "/driver/monthly-access/opportunities",
    authenticateDriver,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT
          i.id,
          i.transport_type,
          p.pickup_display AS pickup_area,
          p.destination_display AS destination,
          i.schedule_type,
          COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'name', 'Shift ' || x.ordinality,
                  'departure_time', x.shift->'departure_time',
                  'return_time', x.shift->'return_time',
                  'return_next_day', x.shift->'return_next_day',
                  'operating_days', x.shift->'operating_days'
                )
                ORDER BY x.ordinality
              )
              FROM jsonb_array_elements(i.shift_schedules)
                WITH ORDINALITY AS x(shift, ordinality)
            ),
            '[]'::jsonb
          ) AS shift_schedules,
          i.roster_frequency,
          i.departure_time,
          i.return_time,
          i.needs_return,
          i.operating_days,
          i.passenger_count,
          i.preferred_start_date::text AS preferred_start_date,
          o.id AS offer_id,
          o.monthly_fare AS my_offer,
          o.status AS offer_status
        FROM public.monthly_transport_interests i
        JOIN public.monthly_transport_publications p
          ON p.interest_id = i.id
        LEFT JOIN public.monthly_transport_offers o
          ON o.interest_id = i.id
          AND o.driver_id = $1
        WHERE p.status = 'published'
          AND EXISTS (
            SELECT 1
            FROM public.monthly_transport_access_settings s
            WHERE s.id = 1
              AND s.enabled = true
              AND s.enforcement_enabled = false
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.monthly_transport_assignments a
            WHERE a.interest_id = i.id
              AND a.status IN ('confirmed', 'active', 'paused')
          )
        ORDER BY i.preferred_start_date NULLS LAST, i.id
      `, [req.authenticatedDriverId]);

      res.json({ opportunities: result.rows });
    })
  );

  // SUBMIT MONTHLY FARE OFFER
  app.post(
    "/driver/monthly-access/opportunities/:id/offer",
    authenticateDriver,
    handle(async (req, res) => {
      const id = req.params.id;
      const fare = String(req.body?.monthly_fare ?? "");
      const message = String(req.body?.message ?? "").trim();

      if (
        !/^[1-9]\d{0,17}$/.test(id) ||
        !/^\d{1,6}(\.\d{1,2})?$/.test(fare) ||
        Number(fare) <= 0 ||
        message.length > 500 ||
        req.body?.driver_confirmed !== true ||
        req.body?.contact_sharing_consented !== true
      ) {
        return res.status(400).json({
          error: "Enter a valid monthly fare and confirm your availability and contact sharing."
        });
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const publication = await client.query(`
          SELECT interest_id
          FROM public.monthly_transport_publications
          WHERE interest_id = $1
            AND status = 'published'
          FOR UPDATE
        `, [id]);

        if (!publication.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Opportunity is no longer available."
          });
        }

        const result = await client.query(`
          INSERT INTO public.monthly_transport_offers
            (interest_id, driver_id, monthly_fare, driver_message,
             driver_confirmed_at,
             driver_contact_sharing_consented_at)
          SELECT $1, m.driver_id, $3::numeric, $4, now(), now()
          FROM public.monthly_transport_access_memberships m
          JOIN public.drivers d ON d.id = m.driver_id
          CROSS JOIN public.monthly_transport_access_settings s
          WHERE m.driver_id = $2
            AND m.status IN ('pending', 'active', 'grace')
            AND m.agreement_version = $5
            AND m.agreement_accepted_at IS NOT NULL
            AND ${selectedPlusCondition("m.driver_id")}
            AND EXISTS (
              SELECT 1
              FROM public.monthly_transport_driver_eligibility e
              JOIN public.monthly_transport_interests i
                ON i.id = $1
              WHERE e.driver_id = d.id
                AND (e.eligibility_status = 'Eligible'
    OR (
        FALSE
        AND e.driver_id = 30
        AND e.approval_status = 'test_approved'
        AND i.id = 14
        AND i.passenger_id = 159
    ))
                AND e.passenger_capacity >= i.passenger_count
            )
            AND s.id = 1
            AND s.enabled = true
            AND s.enforcement_enabled = false
            AND NOT EXISTS (
              SELECT 1
              FROM public.monthly_transport_assignments a
              WHERE a.interest_id = $1
                AND a.status IN ('confirmed', 'active', 'paused')
            )
          ON CONFLICT (interest_id, driver_id)
          DO UPDATE SET
            monthly_fare = EXCLUDED.monthly_fare,
            driver_message = EXCLUDED.driver_message,
            driver_confirmed_at = EXCLUDED.driver_confirmed_at,
            driver_contact_sharing_consented_at =
              EXCLUDED.driver_contact_sharing_consented_at,
            updated_at = now()
          WHERE monthly_transport_offers.status = 'pending'
          RETURNING id, monthly_fare, status
        `, [
          id,
          req.authenticatedDriverId,
          fare,
          message,
          termsVersion
        ]);

        if (!result.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Offer cannot be submitted or changed."
          });
        }

        const pushRecipient = await client.query(
          "SELECT passenger_id FROM public.monthly_transport_interests WHERE id = $1",
          [id]
        );

        await client.query("COMMIT");

        if (pushRecipient.rows[0]?.passenger_id) {
          void sendAccountPush({
            role: "passenger",
            accountId: pushRecipient.rows[0].passenger_id,
            title: "RouteX - Monthly transport offer",
            body: "A driver submitted a monthly transport offer. Open RouteX to review it.",
            type: "monthly_offer",
            entityId: result.rows[0].id
          }).catch(() => {});
        }

        res.json(result.rows[0]);

      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    })
  );

  // ADMIN: VIEW CUSTOMER OPPORTUNITIES
  app.get(
    "/admin/monthly-access/publications",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT
          i.id,
          i.transport_type,
          i.pickup_area,
          i.destination,
          i.schedule_type,
          i.shift_schedules,
          i.roster_frequency,
          i.departure_time,
          i.return_time,
          i.operating_days,
          i.passenger_count,
          i.preferred_start_date::text AS preferred_start_date,
          i.whatsapp_number,
          i.whatsapp_consent,
          i.schedule_notes,
          i.needs_return,
          p.pickup_display,
          p.destination_display,
          COALESCE(p.status, 'draft') AS publication_status,
          p.customer_confirmed_at,
          (
            SELECT count(*)::int
            FROM public.monthly_transport_offers o
            WHERE o.interest_id = i.id
              AND o.status = 'pending'
          ) AS offer_count
        FROM public.monthly_transport_interests i
        LEFT JOIN public.monthly_transport_publications p
          ON p.interest_id = i.id
        ORDER BY i.created_at DESC
      `);

      res.json({ publications: result.rows });
    })
  );

  // ADMIN: PUBLISH VERIFIED CUSTOMER REQUEST
  app.post(
    "/admin/monthly-access/publications/:id/publish",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const id = req.params.id;
      const automatic = req.body?.automatic_approval === true;
      let pickup = String(req.body?.pickup_display ?? "").trim();
      let destination = String(req.body?.destination_display ?? "").trim();
      let startDate = String(req.body?.preferred_start_date ?? "");

      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Johannesburg",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(new Date());

      const part = type => parts.find(p => p.type === type)?.value;

      const today = `${part("year")}-${part("month")}-${part("day")}`;
      const date = new Date(startDate + "T00:00:00Z");

      if (
        !/^[1-9]\d{0,17}$/.test(id) ||
        (!automatic && (!pickup || pickup.length > 120 ||
        !destination || destination.length > 120 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0,10) !== startDate ||
        startDate < today ||
        req.body?.customer_confirmed !== true))
      ) {
        return res.status(400).json({
          error: "Confirm the customer, public areas and a valid current or future start date."
        });
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const interest = await client.query(`
          SELECT id, pickup_area, destination,
                 preferred_start_date::text AS preferred_start_date,
                 publication_consent_at
          FROM public.monthly_transport_interests
          WHERE id = $1
          FOR UPDATE
        `, [id]);

        if (!interest.rowCount) {
          await client.query("ROLLBACK");
          return res.status(404).json({
            error: "Customer enquiry not found."
          });
        }

        if (automatic) {
          const item = interest.rows[0];

          pickup = String(item.pickup_area || "").trim();
          destination = String(item.destination || "").trim();
          startDate = item.preferred_start_date || "";

          const generalArea = value =>
            value.length >= 2 &&
            value.length <= 120 &&
            /^[\p{L}\s.'-]+$/u.test(value);

          if (
            !item.publication_consent_at ||
            !generalArea(pickup) ||
            !generalArea(destination) ||
            !startDate ||
            startDate < today
          ) {
            await client.query("ROLLBACK");
            return res.status(409).json({
              error: "Manual review required: check publication consent, public areas and start date."
            });
          }
        }

        const publication = await client.query(`
          SELECT interest_id, status
          FROM public.monthly_transport_publications
          WHERE interest_id = $1
          FOR UPDATE
        `, [id]);

        const pending = await client.query(`
          SELECT id
          FROM public.monthly_transport_offers
          WHERE interest_id = $1
            AND status = 'pending'
        `, [id]);

        if (pending.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Existing driver offers must be resolved before changing this opportunity."
          });
        }

        const existing = await client.query(`
          SELECT id
          FROM public.monthly_transport_assignments
          WHERE interest_id = $1
            AND status IN ('confirmed','active','paused')
        `, [id]);

        if (
          existing.rowCount ||
          publication.rows[0]?.status === "closed"
        ) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Customer already has a closed or confirmed arrangement."
          });
        }

        await client.query(`
          UPDATE public.monthly_transport_interests
          SET preferred_start_date = $2::date
          WHERE id = $1
        `, [id,startDate]);

        const result = await client.query(`
          INSERT INTO public.monthly_transport_publications
          (
            interest_id,
            pickup_display,
            destination_display,
            status,
            customer_confirmed_at,
            published_at
          )
          VALUES ($1,$2,$3,'published',now(),now())
          ON CONFLICT (interest_id)
          DO UPDATE SET
            pickup_display = EXCLUDED.pickup_display,
            destination_display = EXCLUDED.destination_display,
            status = 'published',
            customer_confirmed_at = now(),
            published_at = now(),
            updated_at = now()
          RETURNING interest_id, status
        `, [id,pickup,destination]);

        await client.query("COMMIT");

        res.json(result.rows[0]);

      } catch(error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    })
  );

  // ADMIN: PAUSE OPPORTUNITY
  app.post(
    "/admin/monthly-access/publications/:id/pause",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const id = req.params.id;

      if (!/^[1-9]\d{0,17}$/.test(id)) {
        return res.status(400).json({
          error: "Invalid opportunity."
        });
      }

      const result = await pool.query(`
        UPDATE public.monthly_transport_publications
        SET status = 'paused', updated_at = now()
        WHERE interest_id = $1
          AND status = 'published'
        RETURNING interest_id, status
      `, [id]);

      if (!result.rowCount) {
        return res.status(409).json({
          error: "Opportunity is not currently published."
        });
      }

      res.json(result.rows[0]);
    })
  );

  // ADMIN: ACCEPT CUSTOMER'S CHOSEN OFFER
  app.post(
    "/admin/monthly-access/offers/:id/accept",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const offerId = req.params.id;
      const fare = String(req.body?.agreed_monthly_fare ?? "");
      const startDate = String(req.body?.start_date ?? "");
      const expectedVersion = req.body?.offer_version;

      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Johannesburg",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(new Date());

      const date = new Date(startDate + "T00:00:00Z");

      if (
        !/^[1-9]\d{0,17}$/.test(offerId) ||
        !/^\d{1,6}(\.\d{1,2})?$/.test(fare) ||
        Number(fare) <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0,10) !== startDate ||
        startDate < today ||
        typeof expectedVersion !== "string" ||
        req.body?.customer_confirmed !== true ||
        req.body?.driver_confirmed !== true ||
        req.body?.contact_sharing_consented !== true
      ) {
        return res.status(400).json({
          error: "Confirm the fare, start date, driver acceptance and customer consent."
        });
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const lookup = await client.query(`
          SELECT interest_id
          FROM public.monthly_transport_offers
          WHERE id = $1
        `, [offerId]);

        if (!lookup.rowCount) {
          await client.query("ROLLBACK");
          return res.status(404).json({
            error: "Offer not found."
          });
        }

        const interestId = lookup.rows[0].interest_id;

        const publication = await client.query(`
          SELECT interest_id
          FROM public.monthly_transport_publications
          WHERE interest_id = $1
            AND status = 'published'
            AND customer_confirmed_at IS NOT NULL
          FOR UPDATE
        `, [interestId]);

        if (!publication.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Opportunity is no longer published."
          });
        }

        const offer = await client.query(`
          SELECT o.id, o.interest_id, o.driver_id,
                 o.monthly_fare
          FROM public.monthly_transport_offers o
          JOIN public.monthly_transport_access_memberships m
            ON m.driver_id = o.driver_id
          JOIN public.drivers d ON d.id = o.driver_id
          CROSS JOIN public.monthly_transport_access_settings s
          WHERE o.id = $1
            AND o.status = 'pending'
            AND o.monthly_fare = $2::numeric
            AND o.updated_at::text = $3
            AND m.status IN ('pending','active','grace')
            AND m.agreement_version = $4
            AND m.agreement_accepted_at IS NOT NULL
            AND ${selectedPlusCondition("m.driver_id")}
            AND EXISTS (
              SELECT 1
              FROM public.monthly_transport_driver_eligibility e
              JOIN public.monthly_transport_interests i
                ON i.id = o.interest_id
              WHERE e.driver_id = d.id
                AND (e.eligibility_status = 'Eligible'
    OR (
        FALSE
        AND e.driver_id = 30
        AND e.approval_status = 'test_approved'
        AND i.id = 14
        AND i.passenger_id = 159
    ))
                AND e.passenger_capacity >= i.passenger_count
            )
            AND s.id = 1
            AND s.enabled = true
            AND s.enforcement_enabled = false
          FOR UPDATE OF o, m
        `, [offerId, fare, expectedVersion, termsVersion]);

        if (!offer.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Offer changed or driver is no longer eligible. Refresh and reconfirm."
          });
        }

        const selected = offer.rows[0];

        const existing = await client.query(`
          SELECT id
          FROM public.monthly_transport_assignments
          WHERE interest_id = $1
            AND status IN ('confirmed','active','paused')
        `, [interestId]);

        if (existing.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Customer already has a confirmed driver."
          });
        }

        const assignment = await client.query(`
          INSERT INTO public.monthly_transport_assignments
          (
            interest_id,
            driver_id,
            offer_id,
            agreed_monthly_fare,
            start_date,
            status,
            customer_confirmed_at,
            contact_sharing_consented_at,
            driver_confirmed_at
          )
          VALUES (
            $1,$2,$3,$4,$5,
            'confirmed',now(),now(),now()
          )
          RETURNING id, driver_id,
                    agreed_monthly_fare, start_date, status
        `, [
          interestId,
          selected.driver_id,
          offerId,
          selected.monthly_fare,
          startDate
        ]);

        await client.query(`
          UPDATE public.monthly_transport_offers
          SET status = 'accepted',
              responded_at = now(),
              updated_at = now()
          WHERE id = $1
        `, [offerId]);

        await client.query(`
          UPDATE public.monthly_transport_offers
          SET status = 'declined',
              responded_at = now(),
              updated_at = now()
          WHERE interest_id = $1
            AND id <> $2
            AND status = 'pending'
        `, [interestId, offerId]);

        await client.query(`
          UPDATE public.monthly_transport_publications
          SET status = 'closed',
              updated_at = now()
          WHERE interest_id = $1
        `, [interestId]);

        await client.query("COMMIT");

        void sendAccountPush({
          role: "driver",
          accountId: assignment.rows[0].driver_id,
          title: "RouteX - Monthly offer accepted",
          body: "Your monthly transport offer has been accepted. Open RouteX for details.",
          type: "monthly_offer_accepted",
          entityId: assignment.rows[0].id
        }).catch(() => {});

        res.status(201).json({
          success: true,
          assignment: assignment.rows[0]
        });

      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    })
  );

  app.post(
    "/passenger/monthly-transport/offers/:id/accept",
    authenticatePassenger,
    handle(async (req, res) => {
      const offerId = req.params.id;
      const fare = String(req.body?.agreed_monthly_fare ?? "");
      const startDate = String(req.body?.start_date ?? "");
      const expectedVersion = req.body?.offer_version;

      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Johannesburg",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(new Date());

      const date = new Date(startDate + "T00:00:00Z");

      if (
        !/^[1-9]\d{0,17}$/.test(offerId) ||
        !/^\d{1,6}(\.\d{1,2})?$/.test(fare) ||
        Number(fare) <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0,10) !== startDate ||
        startDate < today ||
        typeof expectedVersion !== "string" ||
        req.body?.customer_confirmed !== true ||
        
        req.body?.contact_sharing_consented !== true
      ) {
        return res.status(400).json({
          error: "Confirm the monthly fare, start date and contact sharing."
        });
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const lookup = await client.query(`
          SELECT o.interest_id
          FROM public.monthly_transport_offers o
          JOIN public.monthly_transport_interests i
            ON i.id = o.interest_id
          WHERE o.id = $1
            AND i.passenger_id = $2
        `, [offerId, req.farePassengerId]);

        if (!lookup.rowCount) {
          await client.query("ROLLBACK");
          return res.status(404).json({
            error: "Offer not found."
          });
        }

        const interestId = lookup.rows[0].interest_id;

        const publication = await client.query(`
          SELECT interest_id
          FROM public.monthly_transport_publications
          WHERE interest_id = $1
            AND status = 'published'
            AND customer_confirmed_at IS NOT NULL
          FOR UPDATE
        `, [interestId]);

        if (!publication.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Opportunity is no longer published."
          });
        }

        const offer = await client.query(`
          SELECT o.id, o.interest_id, o.driver_id,
                 o.monthly_fare, o.driver_confirmed_at
          FROM public.monthly_transport_offers o
          JOIN public.monthly_transport_access_memberships m
            ON m.driver_id = o.driver_id
          JOIN public.drivers d ON d.id = o.driver_id
          CROSS JOIN public.monthly_transport_access_settings s
          WHERE o.id = $1
            AND o.status = 'pending'
            AND o.driver_confirmed_at IS NOT NULL
            AND o.driver_contact_sharing_consented_at IS NOT NULL
            AND o.monthly_fare = $2::numeric
            AND o.updated_at::text = $3
            AND EXISTS (
                SELECT 1
                FROM public.monthly_transport_interests i
                WHERE i.id = o.interest_id
                  AND i.passenger_id = $5
                  AND COALESCE(
                    o.proposed_start_date,
                    i.preferred_start_date
                  ) = $6::date
            )
            AND m.status IN ('pending','active','grace')
            AND m.agreement_version = $4
            AND m.agreement_accepted_at IS NOT NULL
            AND ${selectedPlusCondition("m.driver_id")}
            AND EXISTS (
              SELECT 1
              FROM public.monthly_transport_driver_eligibility e
              JOIN public.monthly_transport_interests i
                ON i.id = o.interest_id
              WHERE e.driver_id = d.id
                AND (e.eligibility_status = 'Eligible'
    OR (
        FALSE
        AND e.driver_id = 30
        AND e.approval_status = 'test_approved'
        AND i.id = 14
        AND i.passenger_id = 159
    ))
                AND e.passenger_capacity >= i.passenger_count
            )
            AND s.id = 1
            AND s.enabled = true
            AND s.enforcement_enabled = false
          FOR UPDATE OF o, m
        `, [offerId, fare, expectedVersion, termsVersion, req.farePassengerId, startDate]);

        if (!offer.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Offer changed or driver is no longer eligible. Refresh and reconfirm."
          });
        }

        const selected = offer.rows[0];

        const existing = await client.query(`
          SELECT id
          FROM public.monthly_transport_assignments
          WHERE interest_id = $1
            AND status IN ('confirmed','active','paused')
        `, [interestId]);

        if (existing.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Customer already has a confirmed driver."
          });
        }

        const assignment = await client.query(`
          INSERT INTO public.monthly_transport_assignments
          (
            interest_id,
            driver_id,
            offer_id,
            agreed_monthly_fare,
            start_date,
            status,
            customer_confirmed_at,
            contact_sharing_consented_at,
            driver_confirmed_at
          )
          VALUES (
            $1,$2,$3,$4,$5,
            'confirmed',now(),now(),$6
          )
          RETURNING id, driver_id,
                    agreed_monthly_fare, start_date::text AS start_date, status
        `, [
          interestId,
          selected.driver_id,
          offerId,
          selected.monthly_fare,
          startDate,
          selected.driver_confirmed_at
        ]);

        await client.query(`
          UPDATE public.monthly_transport_offers
          SET status = 'accepted',
              responded_at = now(),
              updated_at = now()
          WHERE id = $1
        `, [offerId]);

        await client.query(`
          UPDATE public.monthly_transport_offers
          SET status = 'declined',
              responded_at = now(),
              updated_at = now()
          WHERE interest_id = $1
            AND id <> $2
            AND status = 'pending'
        `, [interestId, offerId]);

        await client.query(`
          UPDATE public.monthly_transport_publications
          SET status = 'closed',
              updated_at = now()
          WHERE interest_id = $1
        `, [interestId]);

        await client.query("COMMIT");

        void sendAccountPush({
          role: "driver",
          accountId: assignment.rows[0].driver_id,
          title: "RouteX - Monthly offer accepted",
          body: "Your monthly transport offer has been accepted. Open RouteX for details.",
          type: "monthly_offer_accepted",
          entityId: assignment.rows[0].id
        }).catch(() => {});

        res.status(201).json({
          success: true,
          assignment: assignment.rows[0]
        });

      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    })
  );


  // ADMIN: VIEW CONFIRMED CUSTOMERS
  app.get(
    "/admin/monthly-access/assignments",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT
          a.id,
          a.interest_id,
          a.driver_id,
          d.full_name AS driver_name,
          a.agreed_monthly_fare,
          a.start_date::text AS start_date,
          a.status,
          a.customer_confirmed_at,
          a.first_customer_payment_confirmed_at,
          i.transport_type,
          i.pickup_area,
          i.destination,
          i.whatsapp_number,
          i.passenger_count,
          i.schedule_type,
          i.shift_schedules,
          i.roster_frequency,
          i.departure_time,
          i.return_time,
          i.needs_return,
          i.operating_days
        FROM public.monthly_transport_assignments a
        JOIN public.drivers d
          ON d.id = a.driver_id
        JOIN public.monthly_transport_interests i
          ON i.id = a.interest_id
        ORDER BY a.created_at DESC
      `);

      res.json({ assignments: result.rows });
    })
  );

  // DRIVER: MY CONFIRMED CUSTOMERS
  app.get(
    "/driver/monthly-access/customers",
    authenticateDriver,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT
          a.id,
          a.agreed_monthly_fare,
          a.start_date::text AS start_date,
          a.status,
          passenger.full_name AS passenger_name,
          passenger.profile_image AS passenger_photo,
          CASE
            WHEN a.status IN ('confirmed','active')
              AND a.customer_confirmed_at IS NOT NULL
              AND a.contact_sharing_consented_at IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM public.monthly_transport_offers consent_offer
                WHERE consent_offer.id = a.offer_id
                  AND consent_offer.driver_id = a.driver_id
                  AND consent_offer.interest_id = a.interest_id
                  AND consent_offer.driver_confirmed_at IS NOT NULL
                  AND consent_offer.driver_contact_sharing_consented_at IS NOT NULL
              )
            AND EXISTS (
                SELECT 1
                FROM public.driver_membership_entitlements entitlement
                WHERE entitlement.driver_id = a.driver_id
                  AND entitlement.plus_active = true
              )
            THEN passenger.phone
            ELSE NULL
          END AS passenger_phone,
          i.transport_type,
          p.pickup_display AS pickup_area,
          p.destination_display AS destination,
          i.passenger_count,
          i.schedule_type,
          COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'name', 'Shift ' || x.ordinality,
                  'departure_time', x.shift->'departure_time',
                  'return_time', x.shift->'return_time',
                  'return_next_day', x.shift->'return_next_day',
                  'operating_days', x.shift->'operating_days'
                )
                ORDER BY x.ordinality
              )
              FROM jsonb_array_elements(i.shift_schedules)
                WITH ORDINALITY AS x(shift, ordinality)
            ),
            '[]'::jsonb
          ) AS shift_schedules,
          i.roster_frequency,
          i.departure_time,
          i.return_time,
          i.needs_return,
          i.operating_days
        FROM public.monthly_transport_assignments a
        JOIN public.monthly_transport_interests i
          ON i.id = a.interest_id
        LEFT JOIN public.passengers passenger
          ON passenger.id = i.passenger_id
        JOIN public.monthly_transport_publications p
          ON p.interest_id = i.id
        WHERE a.driver_id = $1
          AND a.status IN ('confirmed','active')
          AND a.customer_confirmed_at IS NOT NULL
          AND a.contact_sharing_consented_at IS NOT NULL
        ORDER BY a.start_date
      `, [req.authenticatedDriverId]);

      res.json({ customers: result.rows });
    })
  );

  // ADMIN: DRIVER APPROVALS
  app.get(
    "/admin/monthly-access/driver-approvals",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT
          e.driver_id,
          e.driver_name,
          e.vehicle_type,
          e.passenger_capacity,
          e.approval_status,
          e.eligibility_status,
          COALESCE(a.vehicle_capacity_verified,false)
            AS vehicle_capacity_verified,
          COALESCE(a.operating_licence_verified,false)
            AS operating_licence_verified,
          a.operating_licence_expiry,
          COALESCE(a.prdp_verified,false)
            AS prdp_verified,
          a.prdp_expiry,
          COALESCE(a.insurance_verified,false)
            AS insurance_verified,
          a.insurance_expiry,
          a.admin_notes,
          a.approved_at,
          a.updated_at
        FROM public.monthly_transport_driver_eligibility e
        LEFT JOIN public.monthly_transport_driver_approvals a
          ON a.driver_id = e.driver_id
        WHERE lower(trim(e.operating_town)) = 'upington'
        ORDER BY e.driver_name
      `);

      res.json({ drivers: result.rows });
    })
  );

  // ADMIN: SAVE DRIVER APPROVAL
  app.post(
    "/admin/monthly-access/driver-approvals/:id",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const id = req.params.id;
      const body = req.body || {};
      const status = body.status;
      const notes = String(body.admin_notes ?? "").trim();

      const statuses = [
        "pending",
        "approved",
        "rejected",
        "suspended"
      ];

      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Johannesburg",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(new Date());

      const part = type =>
        parts.find(p => p.type === type)?.value;

      const today =
        `${part("year")}-${part("month")}-${part("day")}`;

      const validDate = value => {
        if (
          typeof value !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(value)
        ) return false;

        const date = new Date(value + "T00:00:00Z");

        return !Number.isNaN(date.getTime()) &&
          date.toISOString().slice(0,10) === value;
      };

      const expiryDates = [
        body.operating_licence_expiry,
        body.prdp_expiry,
        body.insurance_expiry
      ];

      if (
        !/^[1-9]\d{0,9}$/.test(id) ||
        Number(id) > 2147483647 ||
        !statuses.includes(status) ||
        notes.length > 2000 ||
        expiryDates.some(d => d && !validDate(d))
      ) {
        return res.status(400).json({
          error: "Invalid driver approval details."
        });
      }

      const checks = [
        body.vehicle_capacity_verified === true,
        body.operating_licence_verified === true,
        body.prdp_verified === true,
        body.insurance_verified === true
      ];

      if (
        status === "approved" &&
        (
          !checks.every(Boolean) ||
          !expiryDates.every(d => validDate(d) && d >= today)
        )
      ) {
        return res.status(400).json({
          error: "All documents must be verified and valid before approval."
        });
      }

      const result = await pool.query(`
        INSERT INTO public.monthly_transport_driver_approvals
        (
          driver_id,
          status,
          vehicle_capacity_verified,
          operating_licence_verified,
          operating_licence_expiry,
          prdp_verified,
          prdp_expiry,
          insurance_verified,
          insurance_expiry,
          admin_notes,
          approved_at,
          approved_by
        )
        SELECT
          d.id,
          $2::text,
          $3::boolean,
          $4::boolean,
          $5::date,
          $6::boolean,
          $7::date,
          $8::boolean,
          $9::date,
          $10::text,
          CASE WHEN $2 = 'approved' THEN now() ELSE NULL END,
          CASE WHEN $2 = 'approved' THEN 'RouteX Admin' ELSE NULL END
        FROM public.drivers d
        WHERE d.id = $1
          AND lower(trim(d.operating_town)) = 'upington'
          AND (
            $2 <> 'approved'
            OR COALESCE(d.passenger_capacity,0) > 0
          )
        ON CONFLICT (driver_id)
        DO UPDATE SET
          status = EXCLUDED.status,
          vehicle_capacity_verified =
            EXCLUDED.vehicle_capacity_verified,
          operating_licence_verified =
            EXCLUDED.operating_licence_verified,
          operating_licence_expiry =
            EXCLUDED.operating_licence_expiry,
          prdp_verified = EXCLUDED.prdp_verified,
          prdp_expiry = EXCLUDED.prdp_expiry,
          insurance_verified = EXCLUDED.insurance_verified,
          insurance_expiry = EXCLUDED.insurance_expiry,
          admin_notes = EXCLUDED.admin_notes,
          approved_at = EXCLUDED.approved_at,
          approved_by = EXCLUDED.approved_by,
          updated_at = now()
        RETURNING driver_id, status
      `, [
        id,
        status,
        checks[0],
        checks[1],
        body.operating_licence_expiry || null,
        checks[2],
        body.prdp_expiry || null,
        checks[3],
        body.insurance_expiry || null,
        notes || null
      ]);

      if (!result.rowCount) {
        return res.status(409).json({
          error: "Driver unavailable or passenger capacity not configured."
        });
      }

      res.json({
        success: true,
        approval: result.rows[0]
      });
    })
  );

  // ADMIN: VIEW DRIVER OFFERS
  app.get(
    "/admin/monthly-access/offers",
    requireRouteXAdmin,
    handle(async (req, res) => {
      const result = await pool.query(`
        SELECT
          o.id,
          o.interest_id,
          o.driver_id,
          d.full_name AS driver_name,
          o.monthly_fare,
          o.driver_message,
          o.status,
          o.created_at,
          o.updated_at::text AS offer_version,
          i.pickup_area,
          i.destination
        FROM public.monthly_transport_offers o
        JOIN public.drivers d ON d.id = o.driver_id
        JOIN public.monthly_transport_interests i
          ON i.id = o.interest_id
        ORDER BY o.created_at DESC
      `);

      res.json({ offers: result.rows });
    })
  );
}

module.exports = registerMonthlyTransportAccessRoutes;
