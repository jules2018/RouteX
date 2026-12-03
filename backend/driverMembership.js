function getMembershipBankDetails() {
  const details = {
    bank_name: process.env.ROUTEX_MEMBERSHIP_BANK_NAME,
    account_holder: process.env.ROUTEX_MEMBERSHIP_ACCOUNT_HOLDER,
    account_number: process.env.ROUTEX_MEMBERSHIP_ACCOUNT_NUMBER,
    account_type: process.env.ROUTEX_MEMBERSHIP_ACCOUNT_TYPE,
    branch_code: process.env.ROUTEX_MEMBERSHIP_BRANCH_CODE,
  };

  const configured = Object.values(details).every(
    value => typeof value === "string" && value.trim().length > 0
  );

  return configured ? details : null;
}

function registerDriverMembershipRoutes(app, pool, authenticateDriver, requireRouteXAdmin) {

  const handle = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      console.error("MEMBERSHIP ERROR:", error);

      if (error.code === "P0001") {
        return res.status(400).json({ error: error.message });
      }

      return res.status(500).json({
        error: "Unable to process membership request."
      });
    }
  };

  // DRIVER MEMBERSHIP OVERVIEW
  app.get("/driver/membership", authenticateDriver, handle(async (req, res) => {
    const result = await pool.query(
      "SELECT public.get_driver_membership_overview($1) AS data",
      [req.authenticatedDriverId]
    );

    res.json({
      ...result.rows[0].data,
      bank_details: getMembershipBankDetails()
    });
  }));

    // DRIVER MEMBERSHIP PAYMENT HISTORY
  app.get("/driver/membership/history", authenticateDriver, handle(async (req, res) => {
    const result = await pool.query(`
      SELECT
        p.id AS payment_id,
        m.billing_month,
        m.invoice_reference,
        m.start_date,
        m.end_date,
        p.amount,
        p.payment_reference,
        p.payment_method,
        p.status,
        p.submitted_at,
        p.verified_at,
        p.rejected_at,
        p.rejection_reason
      FROM public.driver_membership_payments p
      JOIN public.driver_memberships m
        ON m.id = p.membership_id
      WHERE m.driver_id = $1
      ORDER BY p.submitted_at DESC, p.id DESC
    `, [req.authenticatedDriverId]);

    res.json({ payments: result.rows });
  }));

  // VIEW DRIVER AGREEMENT
  app.get("/driver/membership/agreement", authenticateDriver, handle(async (req, res) => {
    const result = await pool.query(`
      SELECT
        g.id,
        g.version,
        g.title,
        g.content,
        g.effective_from,
        a.accepted_at,
        (a.id IS NOT NULL) AS accepted
      FROM public.driver_agreements g
      LEFT JOIN public.driver_agreement_acceptances a
        ON a.agreement_id = g.id
        AND a.driver_id = $1
      WHERE g.is_active = true
      ORDER BY g.effective_from DESC
      LIMIT 1
    `, [req.authenticatedDriverId]);

    res.json({
      agreement: result.rows[0] || null
    });
  }));

  // ACCEPT DRIVER AGREEMENT
  app.post("/driver/membership/agreement/accept", authenticateDriver, handle(async (req, res) => {
    const { agreement_id, accepted } = req.body;

    if (accepted !== true || !/^[1-9]\d*$/.test(String(agreement_id))) {
      return res.status(400).json({
        error: "Explicit agreement acceptance is required."
      });
    }

    const result = await pool.query(
      "SELECT public.accept_driver_agreement($1, $2) AS data",
      [req.authenticatedDriverId, agreement_id]
    );

    res.json(result.rows[0].data);
  }));

  // REQUEST CURRENT OR NEXT MONTH MEMBERSHIP
  app.post("/driver/membership/request", authenticateDriver, handle(async (req, res) => {
    const { billing_month } = req.body;

    if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(String(billing_month))) {
      return res.status(400).json({
        error: "A valid billing month is required."
      });
    }

    const result = await pool.query(
      "SELECT public.request_driver_membership($1, $2::date) AS data",
      [req.authenticatedDriverId, billing_month]
    );

    res.json(result.rows[0].data);
  }));

  // SUBMIT MEMBERSHIP PAYMENT
  app.post("/driver/membership/payment", authenticateDriver, handle(async (req, res) => {

    if (!getMembershipBankDetails()) {
      return res.status(503).json({
        error: "Business banking details are not available yet."
      });
    }

    const billingSettings = await pool.query(
      "SELECT billing_enabled FROM public.driver_membership_settings WHERE id = 1"
    );

    if (billingSettings.rows[0]?.billing_enabled !== true) {
      return res.status(403).json({
        error: "Membership payments are not open yet."
      });
    }

    const {
      membership_id,
      amount,
      payment_reference
    } = req.body;

    if (
      !/^[1-9]\d*$/.test(String(membership_id)) ||
      !/^\d+(\.\d{1,2})?$/.test(String(amount)) ||
      Number(amount) <= 0 ||
      typeof payment_reference !== "string" ||
      !payment_reference.trim() ||
      payment_reference.length > 120
    ) {
      return res.status(400).json({
        error: "Valid membership and payment details are required."
      });
    }

    const result = await pool.query(
      `SELECT public.submit_driver_membership_payment(
        $1, $2, $3, $4, NULL
      ) AS data`,
      [
        req.authenticatedDriverId,
        membership_id,
        amount,
        payment_reference.trim()
      ]
    );

    res.json(result.rows[0].data);
  }));

  // ADMIN MEMBERSHIP DIRECTORY
  app.get("/admin/memberships", requireRouteXAdmin, handle(async (req, res) => {
    const result = await pool.query(`
      SELECT
        m.id AS membership_id,
        m.driver_id,
        TRIM(d.full_name) AS driver_name,
        m.billing_month,
        m.fee_amount,
        m.invoice_reference,
        m.start_date,
        m.end_date,
        m.paid_at,
        CASE
          WHEN m.status = 'cancelled' THEN 'Cancelled'
          WHEN m.status = 'active'
            AND m.paid_at IS NOT NULL THEN 'Paid'
          WHEN p.status = 'pending' THEN 'Awaiting verification'
          WHEN m.end_date <
            (NOW() AT TIME ZONE 'Africa/Johannesburg')::date
            THEN 'Not renewed'
          ELSE 'Awaiting payment'
        END AS membership_status,
        p.id AS payment_id,
        p.amount AS submitted_amount,
        p.payment_reference,
        p.status AS payment_status,
        p.submitted_at,
        p.rejection_reason
      FROM public.driver_memberships m
      JOIN public.drivers d ON d.id = m.driver_id
      LEFT JOIN LATERAL (
        SELECT *
        FROM public.driver_membership_payments
        WHERE membership_id = m.id
        ORDER BY
          CASE status
            WHEN 'verified' THEN 1
            WHEN 'pending' THEN 2
            ELSE 3
          END,
          submitted_at DESC
        LIMIT 1
      ) p ON true
      ORDER BY m.billing_month DESC, d.full_name
    `);

    res.json({ memberships: result.rows });
  }));

  // ADMIN VERIFY PAYMENT
  app.post("/admin/memberships/payments/:id/verify", requireRouteXAdmin, handle(async (req, res) => {
    const {
      bank_transaction_id,
      bank_payment_date,
      bank_received_amount,
      admin_notes
    } = req.body;

    if (
      !/^[1-9]\d*$/.test(req.params.id) ||
      typeof bank_transaction_id !== "string" ||
      !bank_transaction_id.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(bank_payment_date)) ||
      !/^\d+(\.\d{1,2})?$/.test(String(bank_received_amount)) ||
      Number(bank_received_amount) <= 0
    ) {
      return res.status(400).json({
        error: "Valid bank transaction details are required."
      });
    }

    const result = await pool.query(
      `SELECT public.verify_driver_membership_payment(
        $1, $2, $3, $4::date, $5, $6
      ) AS data`,
      [
        req.params.id,
        "RouteX Admin",
        bank_transaction_id.trim(),
        bank_payment_date,
        bank_received_amount,
        typeof admin_notes === "string" ? admin_notes : null
      ]
    );

    res.json(result.rows[0].data);
  }));

  // ADMIN REJECT PAYMENT
  app.post("/admin/memberships/payments/:id/reject", requireRouteXAdmin, handle(async (req, res) => {
    const { rejection_reason } = req.body;

    if (
      !/^[1-9]\d*$/.test(req.params.id) ||
      typeof rejection_reason !== "string" ||
      !rejection_reason.trim()
    ) {
      return res.status(400).json({
        error: "A rejection reason is required."
      });
    }

    const result = await pool.query(
      "SELECT public.reject_driver_membership_payment($1, $2, $3) AS data",
      [
        req.params.id,
        "RouteX Admin",
        rejection_reason.trim()
      ]
    );

    res.json(result.rows[0].data);
  }));

}

module.exports = registerDriverMembershipRoutes;
