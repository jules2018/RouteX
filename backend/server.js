const express = require("express");
const cors = require("cors");
console.log("SERVER VERSION: DISCOUNT TEST");
const crypto = require("crypto");

const pool = require("./db");
const { registerPushRoutes } = require("./pushDevices");
const { sendAccountPush } = require("./pushNotifications");
const multer = require("multer");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

async function sendResetEmail(email, code) {
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": process.env.BREVO_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: {
        name: "RouteX",
        email: "julietta.esterhuizen@outlook.com",
      },
      to: [
        {
          email: email,
        },
      ],
      subject: "Your RouteX password reset code",
      htmlContent: `
        <div style="font-family: Arial, sans-serif; max-width: 500px;">
          <h2>RouteX Password Reset</h2>
          <p>Your password reset code is:</p>
          <h1 style="letter-spacing: 6px;">${code}</h1>
          <p>This code expires in 10 minutes.</p>
          <p>If you did not request a password reset, you can ignore this email.</p>
        </div>
      `,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Brevo email failed: ${response.status} ${errorText}`);
  }
}

function hashResetCode(code) {
  return crypto.createHash("sha256").update(code).digest("hex");
}

require("dotenv").config();

async function sendWhatsAppBookingAlert(phone, pickup, destination, fare) {
  try {
    let whatsappPhone = String(phone).replace(/\D/g, "");

    if (whatsappPhone.startsWith("0")) {
      whatsappPhone = "27" + whatsappPhone.substring(1);
    }
    const response = await fetch(
      `https://graph.facebook.com/v25.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: whatsappPhone,
          type: "template",

          template: {
            name: "routex_new_booking",

            language: {
              code: "en",
            },

            components: [
              {
                type: "body",

                parameters: [
                  {
                    type: "text",
                    text: String(pickup),
                  },
                  {
                    type: "text",
                    text: String(destination),
                  },
                  {
                    type: "text",
                    text: String(fare),
                  },
                ],
              },
            ],
          },
        }),
      },
    );

    const data = await response.json();

    console.log("WHATSAPP RESPONSE:", data);

    if (!response.ok) {
      console.error("WHATSAPP ERROR:", response.status, data);
    }

    return data;
  } catch (error) {
    console.error("WHATSAPP SEND ERROR:", error);
  }
}

async function sendWhatsAppDriverApproved(phone, driverName, setupLink) {
  try {
    let whatsappPhone = String(phone).replace(/\D/g, "");

    if (whatsappPhone.startsWith("0")) {
      whatsappPhone = "27" + whatsappPhone.substring(1);
    }

    const response = await fetch(
      `https://graph.facebook.com/v25.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",

        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: whatsappPhone,
          type: "template",

          template: {
            name: "routex_driver_approved",

            language: {
              code: "en",
            },

            components: [
              {
                type: "body",

                parameters: [
                  {
                    type: "text",
                    text: String(driverName),
                  },
                  {
                    type: "text",
                    text: String(setupLink),
                  },
                ],
              },
            ],
          },
        }),
      },
    );

    const data = await response.json();

    console.log("DRIVER APPROVAL WHATSAPP RESPONSE:", data);

    if (!response.ok) {
      console.error("DRIVER APPROVAL WHATSAPP ERROR:", response.status, data);
    }

    return data;
  } catch (error) {
    console.error("DRIVER APPROVAL WHATSAPP SEND ERROR:", error);
  }
}
const app = express();



// Trust Render's reverse proxy for accurate client IP handling
app.set("trust proxy", 1);
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

if (!fs.existsSync("uploads")) {
  fs.mkdirSync("uploads", { recursive: true });
}

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
  },

  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed."));
    }
  },
});

const allowedOrigins = [
  "https://localhost",
  "https://routex-frontend.onrender.com",
];

if (process.env.NODE_ENV !== "production") {
  allowedOrigins.push("http://localhost:3000");
}

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json());

app.get("/vehicle-illustrations", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        vehicle_model,
        vehicle_color,
        asset_key,
        model_aliases,
        profile_image_url,
        tracking_image_url,
        updated_at
      FROM public.routex_vehicle_illustrations
      WHERE is_active = true
      ORDER BY vehicle_model, vehicle_color
    `);

    res.set("Cache-Control", "public, max-age=300");

    return res.json({
      illustrations: result.rows
    });
  } catch (error) {
    console.error("VEHICLE LIBRARY ERROR:", error.message);

    return res.status(500).json({
      error: "Vehicle illustrations unavailable"
    });
  }
});
function authenticateDriver(req, res, next) {
  const authHeader = req.headers.authorization || "";

  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Driver authentication required. Please sign in again.",
    });
  }

  const token = authHeader.slice(7);

  try {
    const decoded = jwt.verify(
      token,
      process.env.DRIVER_JWT_SECRET,
      { algorithms: ["HS256"] }
    );

    if (decoded.role !== "driver" || !decoded.driverId) {
      return res.status(403).json({
        error: "Invalid driver permissions.",
      });
    }

    req.authenticatedDriverId = String(decoded.driverId);
    next();
  } catch (error) {
    return res.status(401).json({
      error: "Driver session expired or invalid. Please sign in again.",
    });
  }
}
app.use("/uploads", express.static("uploads"));

// =====================================
// WHATSAPP WEBHOOK VERIFICATION
// =====================================

app.get("/whatsapp-webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    console.log("WHATSAPP WEBHOOK VERIFIED");

    return res.status(200).send(challenge);
  }

  console.log("WHATSAPP WEBHOOK VERIFICATION FAILED");

  return res.sendStatus(403);
});

// =====================================
// WHATSAPP WEBHOOK EVENTS
// =====================================

app.post("/whatsapp-webhook", (req, res) => {
  try {
    const entries = req.body?.entry || [];

    for (const entry of entries) {
      if (req.body?.object === "whatsapp_business_account") {
        console.log("WHATSAPP BUSINESS ACCOUNT ID:", entry.id);
      }
      const changes = entry.changes || [];

      for (const change of changes) {
        const statuses = change.value?.statuses || [];

        for (const status of statuses) {
          console.log("WHATSAPP DELIVERY STATUS:", {
            message_id: status.id,
            recipient_id: status.recipient_id,
            status: status.status,
            timestamp: status.timestamp,
            errors: status.errors || null,
          });
        }
      }
    }

    return res.sendStatus(200);
  } catch (error) {
    console.error("WHATSAPP WEBHOOK ERROR:", error);

    return res.sendStatus(200);
  }
});
app.get("/", (req, res) => {
  res.json({
    message: "ROUTEX BUILD 20260812",
  });
});

app.get("/areas", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT area_name
      FROM areas
      ORDER BY area_name
    `);

    res.json(result.rows);
  } catch (error) {
    console.error("AREAS ERROR:", error);

    res.status(500).json({
      error: "Failed to load areas",
    });
  }
});

app.get("/test-db", async (req, res) => {
  try {
    const result = await pool.query("SELECT NOW()");

    res.json({
      success: true,
      databaseTime: result.rows[0].now,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

app.get("/passengers", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM passengers ORDER BY id DESC",
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/passengers", (req, res) => {
  return res.status(410).json({
    error: "This registration endpoint is no longer available. Please use passenger registration."
  });
});

app.post("/passengers-disabled", async (req, res) => {
  try {
    const {
      full_name,
      phone,
      pickup_town,
      pickup_address,
      dropoff_town,
      dropoff_address,
      travel_date,
    } = req.body;

    const result = await pool.query(
      `
      INSERT INTO passengers
      (
        full_name,
        phone,
        pickup_town,
        pickup_address,
        dropoff_town,
        dropoff_address,
        fare,
        payment_status,
        travel_date
      )
      VALUES ($1,$2,$3,$4,$5,$6,650,'Pending',$7)
      RETURNING *
      `,
      [
        full_name,
        phone,
        pickup_town,
        pickup_address,
        dropoff_town,
        dropoff_address,
        travel_date,
      ],
    );
    console.log(result.rows[0]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: error.message,
    });
  }
});

app.get("/vehicles", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM vehicles ORDER BY id DESC");

    res.json(result.rows);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/vehicles", async (req, res) => {
  try {
    const { registration, capacity } = req.body;

    const result = await pool.query(
      `
      INSERT INTO vehicles
      (
        registration,
        capacity
      )
      VALUES ($1, $2)
      RETURNING *
      `,
      [registration, capacity],
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/drivers", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM drivers ORDER BY id DESC");

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/auth/forgot-password", async (req, res) => {
  try {
    const { phone } = req.body;

    if (!phone) {
      return res.status(400).json({
        success: false,
        message: "Mobile number is required",
      });
    }

    // Normalize South African mobile numbers
    const normalizedPhone = phone.replace(/\D/g, "");

    let phoneVariants = [normalizedPhone];

    if (normalizedPhone.startsWith("27")) {
      phoneVariants.push("0" + normalizedPhone.substring(2));
    }

    if (normalizedPhone.startsWith("0")) {
      phoneVariants.push("27" + normalizedPhone.substring(1));
    }

    const passengerResult = await pool.query(
      `SELECT u.id, u.email, u.role
       FROM public.users u
       JOIN public.passengers p ON p.email = u.email
       WHERE REGEXP_REPLACE(p.phone, '[^0-9]', '', 'g') = ANY($1)
         AND u.role = 'passenger'
       LIMIT 1`,
      [phoneVariants],
    );

    if (passengerResult.rows.length === 0) {
      return res.json({
        success: true,
        message: "If an account exists, a verification code has been sent.",
      });
    }

    const user = passengerResult.rows[0];

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const codeHash = hashResetCode(code);

    await pool.query(
      `UPDATE password_reset_codes
       SET used = TRUE
       WHERE user_id = $1
         AND role = 'passenger'
         AND used = FALSE`,
      [user.id],
    );

    await pool.query(
      `INSERT INTO password_reset_codes
       (user_id, role, code_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')`,
      [user.id, "passenger", codeHash],
    );

    await sendResetEmail(user.email, code);

    return res.json({
      success: true,
      message: "If an account exists, a verification code has been sent.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process password reset request.",
    });
  }
});

app.post("/drivers", async (req, res) => {
  try {
    const {
      full_name,
      phone,
      license_number,
      vehicle_type,
      vehicle_color,
      license_plate,
    } = req.body;

    const result = await pool.query(
      `
  INSERT INTO drivers
  (
    full_name,
    phone,
    license_number,
    vehicle_type,
    vehicle_color,
    license_plate,
    driver_terms_accepted_at,
    driver_terms_version,
    privacy_accepted_at,
    privacy_version
  )
  VALUES (
    $1,$2,$3,$4,$5,$6,
    NOW(),$7,
    NOW(),$8
  )
  RETURNING *
  `,
      [
        full_name,
        phone,
        license_number,
        vehicle_type,
        vehicle_color,
        license_plate,
        "2026-09-14",
        "2026-09-14",
      ],
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/trips", async (req, res) => {
  try {
    const { route_name, departure_date, vehicle_id, driver_id } = req.body;
    const vehicleCheck = await pool.query(
      `
  SELECT *
  FROM vehicles
  WHERE id = $1
  AND status = 'Available'
  `,
      [vehicle_id],
    );

    if (vehicleCheck.rows.length === 0) {
      return res.status(400).json({
        message: "Vehicle not available",
      });
    }

    const driverCheck = await pool.query(
      `
  SELECT *
  FROM drivers
  WHERE id = $1
  AND status = 'Available'
  `,
      [driver_id],
    );

    if (driverCheck.rows.length === 0) {
      return res.status(400).json({
        message: "Driver not available",
      });
    }
    const result = await pool.query(
      `
      INSERT INTO trips
      (
        route_name,
        departure_date,
        vehicle_id,
        driver_id
      )
      VALUES ($1,$2,$3,$4)
      RETURNING *
      `,
      [route_name, departure_date, vehicle_id, driver_id],
    );
    await pool.query(
      `
  UPDATE vehicles
  SET status = 'Assigned'
  WHERE id = $1
  `,
      [vehicle_id],
    );

    await pool.query(
      `
  UPDATE drivers
  SET status = 'Assigned'
  WHERE id = $1
  `,
      [driver_id],
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/trip-bookings", async (req, res) => {
  try {
    const { trip_id, passenger_id, promo_code } = req.body;

    const result = await pool.query(
      `
    INSERT INTO trip_bookings
(
  trip_id,
  passenger_id,
  promo_code
)
VALUES ($1,$2,$3)
      RETURNING *
      `,
      [trip_id, passenger_id, promo_code || null],
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.post(
  "/driver/upload-photo",
  authenticateDriver,
  upload.single("photo"),
  async (req, res) => {
  try {
    console.log("DRIVER UPLOAD ROUTE HIT");

    const { driverId } = req.body;
if (String(driverId) !== req.authenticatedDriverId) {
  return res.status(403).json({
    success: false,
    error: "You are not authorized to update another driver's photo.",
  });
}
    if (!driverId) {
      return res.status(400).json({
        success: false,
        error: "Driver ID is missing",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "No file received",
      });
    }

    const fileExt = req.file.originalname.split(".").pop() || "jpg";

    const fileName = `drivers/${driverId}-${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from("profile-photos")
      .upload(fileName, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: true,
      });

    if (uploadError) {
      console.error("SUPABASE UPLOAD ERROR:", uploadError);

      return res.status(500).json({
        success: false,
        error: "Failed to upload driver photo",
      });
    }

    const { data: publicUrlData } = supabase.storage
      .from("profile-photos")
      .getPublicUrl(fileName);

    const imageUrl = publicUrlData.publicUrl;

    const result = await pool.query(
      `
        UPDATE drivers
        SET profile_image = $1
        WHERE id = $2
        RETURNING id, profile_image
        `,
      [imageUrl, driverId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: "Driver not found",
      });
    }

    res.json({
      success: true,
      image: imageUrl,
      driver: result.rows[0],
    });
  } catch (error) {
    console.error("DRIVER UPLOAD PHOTO ERROR:", error);

    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});
/* =========================================================
   PASSENGER PROFILE PHOTO
========================================================= */

app.post(
  "/passenger/upload-photo",
  upload.single("photo"),
  async (req, res) => {
    try {
      const { passengerId } = req.body;
      const file = req.file;

      console.log("PASSENGER PHOTO UPLOAD START");
      console.log("Passenger ID:", passengerId);

      // -----------------------------------------------------
      // VALIDATE PASSENGER
      // -----------------------------------------------------

      if (!passengerId) {
        return res.status(400).json({
          success: false,
          error: "Passenger ID is required.",
        });
      }

      // -----------------------------------------------------
      // VALIDATE FILE
      // -----------------------------------------------------

      if (!file) {
        return res.status(400).json({
          success: false,
          error: "No photo was uploaded.",
        });
      }

      console.log("File name:", file.originalname);
      console.log("File type:", file.mimetype);
      console.log("File size:", file.size);

      // -----------------------------------------------------
      // CHECK PASSENGER EXISTS
      // -----------------------------------------------------

      const passengerCheck = await pool.query(
        `
        SELECT id
        FROM passengers
        WHERE id = $1
        `,
        [passengerId],
      );

      if (passengerCheck.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: "Passenger not found.",
        });
      }

      // -----------------------------------------------------
      // CREATE SAFE FILE NAME
      // -----------------------------------------------------

      const extension =
        file.originalname.split(".").pop()?.toLowerCase() || "jpg";

      const fileName = `passengers/${passengerId}-${Date.now()}.${extension}`;

      console.log("Uploading to Supabase:", fileName);

      // -----------------------------------------------------
      // UPLOAD TO SUPABASE STORAGE
      // -----------------------------------------------------

      const { error: uploadError } = await supabase.storage
        .from("profile-photos")
        .upload(fileName, file.buffer, {
          contentType: file.mimetype,
          upsert: true,
        });

      if (uploadError) {
        console.error("SUPABASE UPLOAD ERROR:", uploadError);

        return res.status(500).json({
          success: false,
          error: uploadError.message,
        });
      }

      // -----------------------------------------------------
      // GET PUBLIC PHOTO URL
      // -----------------------------------------------------

      const { data: publicUrlData } = supabase.storage
        .from("profile-photos")
        .getPublicUrl(fileName);

      const imageUrl = publicUrlData?.publicUrl;

      if (!imageUrl) {
        console.error("Could not create public image URL.");

        return res.status(500).json({
          success: false,
          error: "Could not create profile photo URL.",
        });
      }

      console.log("PROFILE IMAGE URL:", imageUrl);

      // -----------------------------------------------------
      // SAVE URL TO POSTGRESQL
      // -----------------------------------------------------

      const result = await pool.query(
        `
        UPDATE passengers
        SET profile_image = $1
        WHERE id = $2
        RETURNING *
        `,
        [imageUrl, passengerId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: "Passenger not found.",
        });
      }

      console.log("PASSENGER PHOTO SAVED");

      // -----------------------------------------------------
      // RETURN SAVED PASSENGER + IMAGE
      // -----------------------------------------------------

      return res.json({
        success: true,

        // Makes data.image available
        image: result.rows[0].profile_image,

        // Also returns updated passenger
        passenger: result.rows[0],
      });
    } catch (error) {
      console.error("PASSENGER PHOTO UPLOAD ERROR:", error);

      return res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to upload profile photo.",
      });
    }
  },
);

// Signed, short-lived fare quotes ensure the passenger's displayed fare
// is the same fare verified when the booking is submitted.
const ROUTEX_FARE_QUOTE_TTL_MS = 10 * 60 * 1000;

// RouteX XL - passenger capacity and pricing
function isRouteXXLEnabled() {
  return process.env.ROUTEX_XL_ENABLED === "true";
}

function getRouteXRideCategory(value) {
  const validType =
    typeof value === "number" ||
    (typeof value === "string" && /^[1-6]$/.test(value));

  const count = Number(value);

  if (!validType || !Number.isInteger(count) || count < 1 || count > 6) {
    const error = new Error(
      "Select between 1 and 6 passengers."
    );
    error.statusCode = 400;
    throw error;
  }

  return {
    passenger_count: count,
    ride_category: count >= 5 ? "xl" : "normal"
  };
}

function calculateRouteXXLFare(normalFare, category) {
  const fare = Number(normalFare);

  if (!Number.isFinite(fare) || fare <= 0) {
    throw new Error("Invalid RouteX fare.");
  }

  if (category === "normal") return fare;

  if (category !== "xl") {
    throw new Error("Invalid ride category.");
  }

  return Math.max(100, Math.ceil(fare * 170 / 500) * 5);
}

function canDriverAcceptRouteXCapacity(driver, ride) {
  const count = Number(ride.passenger_count);
  const capacity = Number(driver.passenger_capacity);

  // Preserve historical bookings without a passenger count.
  if (ride.passenger_count == null) {
    return ride.ride_category === "normal";
  }

  if (!Number.isInteger(count) || count < 1 || count > 6) {
    return false;
  }

  if (!Number.isInteger(capacity) || capacity < count) {
    return false;
  }

  if (count >= 5) {
    return ride.ride_category === "xl" &&
      driver.xl_approved === true;
  }

  return ride.ride_category === "normal";
}

function routeXFareQuoteSecret() {
  const secret =
    process.env.ROUTEX_FARE_QUOTE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("A stable ROUTEX_FARE_QUOTE_SECRET must be configured.");
  }
  return secret;
}

function signRouteXFareQuote(payload) {
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString(
    "base64url",
  );
  const signature = crypto
    .createHmac("sha256", routeXFareQuoteSecret())
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

function verifyRouteXFareQuote(token) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, suppliedSignature] = parts;
  const expectedSignature = crypto
    .createHmac("sha256", routeXFareQuoteSecret())
    .update(encodedPayload)
    .digest();

  let actualSignature;
  try {
    actualSignature = Buffer.from(suppliedSignature, "base64url");
  } catch {
    return null;
  }

  if (
    actualSignature.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(actualSignature, expectedSignature)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    );
    if (
      !Number.isFinite(payload.expires_at) ||
      payload.expires_at < Date.now()
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function routeXPickupSurcharge(distanceKm) {
  if (distanceKm <= 2) return 0;
  if (distanceKm <= 5) return 5;
  if (distanceKm <= 8) return 10;
  return 20;
}

async function calculateRouteXPickupDistance(pickupLat, pickupLng) {
  const candidatesResult = await pool.query(
    `
    SELECT
      id,
      current_lat,
      current_lng,
      (
        6371 * ACOS(
          LEAST(1, GREATEST(-1,
            COS(RADIANS($1)) * COS(RADIANS(current_lat)) *
            COS(RADIANS(current_lng) - RADIANS($2)) +
            SIN(RADIANS($1)) * SIN(RADIANS(current_lat))
          ))
        )
      ) AS straight_distance_km
    FROM drivers
    WHERE status = 'Available'
      AND is_online = true
      AND current_lat IS NOT NULL
      AND current_lng IS NOT NULL
      AND (
        6371 * ACOS(
          LEAST(1, GREATEST(-1,
            COS(RADIANS($1)) * COS(RADIANS(current_lat)) *
            COS(RADIANS(current_lng) - RADIANS($2)) +
            SIN(RADIANS($1)) * SIN(RADIANS(current_lat))
          ))
        )
      ) <= 30
    ORDER BY straight_distance_km ASC
    LIMIT 8
    `,
    [pickupLat, pickupLng],
  );

  const candidates = candidatesResult.rows;
  if (!candidates.length) {
    const error = new Error(
      "No available driver with a recent GPS location can be used to estimate this pickup fee. Please try again later.",
    );
    error.statusCode = 503;
    throw error;
  }

  // Ask OSRM for road distances from the eight closest GPS candidates to pickup.
  // This compares road distance rather than relying on straight-line distance.
  const coordinates = [
    ...candidates.map(
      (driver) => `${Number(driver.current_lng)},${Number(driver.current_lat)}`,
    ),
    `${pickupLng},${pickupLat}`,
  ].join(";");
  const destinationIndex = candidates.length;
  const sources = candidates.map((_, index) => index).join(";");
  const tableUrl =
    `https://router.project-osrm.org/table/v1/driving/${coordinates}` +
    `?sources=${sources}&destinations=${destinationIndex}&annotations=distance`;

  const response = await fetch(tableUrl);
  if (!response.ok) {
    const error = new Error(
      "Driver pickup distance could not be calculated. Please try again later.",
    );
    error.statusCode = 503;
    throw error;
  }

  const table = await response.json();
  const distances = Array.isArray(table.distances) ? table.distances : [];
  const ranked = candidates
    .map((driver, index) => ({
      driver_id: Number(driver.id),
      distance_km: Number(distances[index]?.[0]) / 1000,
    }))
    .filter(
      (entry) => Number.isFinite(entry.distance_km) && entry.distance_km >= 0,
    )
    .sort((a, b) => a.distance_km - b.distance_km);

  if (table.code !== "Ok" || !ranked.length) {
    const error = new Error(
      "Driver pickup distance could not be calculated. Please try again later.",
    );
    error.statusCode = 503;
    throw error;
  }

  return {
    driver_id: ranked[0].driver_id,
    distance_km: Number(ranked[0].distance_km.toFixed(2)),
    surcharge: routeXPickupSurcharge(ranked[0].distance_km),
  };
}

// ------------------------------------------------------------
// SHARED SERVER-SIDE ROUTEX FARE CALCULATION
// Keep this function as the single source of truth for both
// fare quotes and booking creation.
// ------------------------------------------------------------
const ROUTEX_UPINGTON_CENTRE_LAT = -28.4575;
const ROUTEX_UPINGTON_CENTRE_LNG = 21.2427;

function routeXDistanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calculateRouteXPickupAllowance(distanceKm) {
  if (
    distanceKm == null ||
    !Number.isFinite(Number(distanceKm)) ||
    Number(distanceKm) < 0
  ) return null;

  const km = Number(distanceKm);

  if (km <= 2) return 0;
  if (km <= 4) return 10;
  if (km <= 6) return 20;
  if (km <= 8) return 30;
  return 40;
}

function routeXPickupAllowanceEnabled() {
  return process.env.ROUTEX_PICKUP_ALLOWANCE_ENABLED === "true";
}

function routeXPickupAllowanceEligible(quote) {
  if (!routeXPickupAllowanceEnabled()) return false;
  if (!quote || quote.ride_type !== "now") return false;

  const fare = quote.fare;

  if (!fare || fare.pricing_method !== "distance") return false;

  if (fare.out_of_town_fee == null) return false;
  if (Number(fare.out_of_town_fee) !== 0) return false;

  if (Number(fare.pickup_surcharge || 0) !== 0) return false;

  return true;
}

function validateRouteXPickupAllowanceMax(value) {
  if (value === undefined || value === null) return 0;

  if (typeof value !== "number") return null;

  return [0, 10, 20, 30, 40].includes(value)
    ? value
    : null;
}

const routeXDriverRouteCache = new Map();
const routeXDriverRoutePending = new Map();
let routeXDriverRouteNextStart = 0;
async function routeXCachedRoadRoute(points, ttl = 30000) {
  if (points.some(p => !p || p.lat == null || p.lng == null || p.lat === "" || p.lng === "" || !Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lng)) || Math.abs(Number(p.lat)) > 90 || Math.abs(Number(p.lng)) > 180)) return null;
  const coordinates = points.map(p => `${Number(p.lng).toFixed(5)},${Number(p.lat).toFixed(5)}`).join(";");
  const cached = routeXDriverRouteCache.get(coordinates);
  if (cached && Date.now() < cached.expires) return cached.value;
  if (routeXDriverRoutePending.has(coordinates)) return routeXDriverRoutePending.get(coordinates);
  // Bound queue and pace calls to the public routing service.
  if (routeXDriverRoutePending.size >= 8) return null;
  const job = (async () => {
    let value = null;
    try {
      const start = Math.max(Date.now(), routeXDriverRouteNextStart);
      routeXDriverRouteNextStart = start + 1100;
      await new Promise(resolve => setTimeout(resolve, Math.max(0, start - Date.now())));
      const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=false&steps=false`, {signal: AbortSignal.timeout(5000)});
      if (response.ok) {
        const data = await response.json();
        const r = data.routes?.[0];
        if (data.code === "Ok" && r && Number.isFinite(r.distance) && Number.isFinite(r.duration) && r.distance >= 0 && r.duration >= 0) value = {distance:r.distance,duration:r.duration};
      }
    } catch (_) { /* unavailable, retry after short negative cache */ }
    if (routeXDriverRouteCache.size >= 2000) routeXDriverRouteCache.delete(routeXDriverRouteCache.keys().next().value);
    routeXDriverRouteCache.set(coordinates, {value, expires: Date.now() + (value ? ttl : 10000)});
    return value;
  })();
  routeXDriverRoutePending.set(coordinates, job);
  try { return await job; } finally { routeXDriverRoutePending.delete(coordinates); }
}
// Future reservations are not active assignments. Validate actual route timing
// under the driver row lock before confirming any additional passenger ride.
async function routeXDriverScheduleConflict(client, driverId, ride) {
  const existing = await client.query(`SELECT tb.*,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('lat',bs.latitude,'lng',bs.longitude) ORDER BY bs.stop_order)
      FROM public.routex_booking_stops bs WHERE bs.booking_id=tb.id),'[]'::jsonb) AS intermediate_stops
    FROM public.trip_bookings tb WHERE assigned_driver_id=$1
      AND trip_status IN ('Accepted','In Progress')`, [driverId]);
  if (!existing.rowCount) return false;
  const now = Date.now();
  if (existing.rows.some(r => r.trip_status === 'In Progress' || r.ride_type !== 'scheduled' || !r.scheduled_pickup_at || new Date(r.scheduled_pickup_at).getTime() <= now)) return true;
  const point = (r, end=false) => end ? {lat:r.dropoff_lat ?? r.destination_lat,lng:r.dropoff_lng ?? r.destination_lng} : {lat:r.pickup_lat,lng:r.pickup_lng};
  const start = ride.ride_type === 'scheduled' ? new Date(ride.scheduled_pickup_at).getTime() : now;
  if (!Number.isFinite(start)) return true;
  const location = await client.query('SELECT current_lat,current_lng,location_updated_at FROM drivers WHERE id=$1',[driverId]);
  const d = location.rows[0];
  for (const reserved of existing.rows) {
    const reservedAt = new Date(reserved.scheduled_pickup_at).getTime();
    const first = start <= reservedAt ? ride : reserved;
    const second = first === ride ? reserved : ride;
    const firstAt = Math.min(start,reservedAt), secondAt = Math.max(start,reservedAt);
    const points = [point(first), ...(first.intermediate_stops || []), point(first,true), point(second)];
    if (first === ride && ride.ride_type !== 'scheduled') {
      if (!d || !d.location_updated_at || now-new Date(d.location_updated_at).getTime()>120000) return true;
      points.unshift({lat:d.current_lat,lng:d.current_lng});
    }
    const route = await routeXCachedRoadRoute(points,15000);
    if (!route || firstAt + route.duration*1000 + 15*60000 > secondAt) return true;
  }
  return false;
}

async function routeXDriverDistanceFields(driver, request) {
  const pickup = {lat:request.pickup_lat,lng:request.pickup_lng};
  const dropoff = {lat:request.dropoff_lat ?? request.destination_lat,lng:request.dropoff_lng ?? request.destination_lng};
  const stops = Array.isArray(request.intermediate_stops) ? [...request.intermediate_stops].sort((a,b)=>a.stop_order-b.stop_order) : [];
  const [estimate, journey] = await Promise.all([
    getRouteXDriverPickupEstimate(driver,pickup.lat,pickup.lng),
    routeXCachedRoadRoute([pickup,...stops,dropoff],300000)
  ]);
  const cap = Number(request.pickup_allowance_max || 0);
  const eligible = routeXPickupAllowanceEnabled() && request.ride_type === "now" && cap > 0;
  const extra = eligible ? estimate?.pickup_allowance ?? null : 0;
  return {...request,
    distance_km:journey ? Number((journey.distance/1000).toFixed(1)) : null,
    pickup_distance_km:estimate?.pickup_distance_km ?? null,
    pickup_duration_min:estimate?.pickup_eta_minutes ?? null,
    trip_duration_min:journey ? Math.ceil(journey.duration/60) : null,
    total_distance_km:estimate && journey ? Number((estimate.pickup_distance_km+journey.distance/1000).toFixed(1)) : null,
    total_duration_min:estimate && journey ? estimate.pickup_eta_minutes+Math.ceil(journey.duration/60) : null,
    estimated_pickup_allowance:extra,
    pickup_allowance_within_cap:extra !== null && extra <= cap
  };
}
async function routeXEnrichDriverBookings(driverId, rows) {
  const result = await pool.query("SELECT current_lat,current_lng,location_updated_at FROM drivers WHERE id=$1",[driverId]);
  return Promise.all(rows.map(row=>routeXDriverDistanceFields(result.rows[0],row)));
}

async function getRouteXDriverPickupEstimate(
  driver,
  pickupLat,
  pickupLng
) {
  if (!driver || !driver.location_updated_at) return null;

  const updatedAt = new Date(
    driver.location_updated_at
  ).getTime();

  const age = Date.now() - updatedAt;

  if (
    !Number.isFinite(age) ||
    age < 0 ||
    age > 120000
  ) return null;

  const rawCoordinates = [
    driver.current_lat,
    driver.current_lng,
    pickupLat,
    pickupLng
  ];

  if (rawCoordinates.some(
    value => value == null || value === ""
  )) return null;

  const [dLat, dLng, pLat, pLng] =
    rawCoordinates.map(Number);

  if (
    ![dLat, dLng, pLat, pLng].every(Number.isFinite) ||
    Math.abs(dLat) > 90 ||
    Math.abs(pLat) > 90 ||
    Math.abs(dLng) > 180 ||
    Math.abs(pLng) > 180
  ) return null;

  try {
    const route = await routeXCachedRoadRoute([{lat:dLat,lng:dLng},{lat:pLat,lng:pLng}],15000);
    if (!route) return null;
    if (Date.now() - updatedAt > 120000) return null;

    const durationMinutes = route.duration / 60;

    const allowance =
      calculateRouteXPickupAllowance(route.distance / 1000);

    if (allowance === null) return null;

    return {
      pickup_distance_km:
        Number((route.distance / 1000).toFixed(2)),
      pickup_eta_minutes:
        Math.ceil(durationMinutes),
      pickup_allowance: allowance
    };

  } catch (error) {
    console.warn(
      "RouteX pickup estimate unavailable:",
      error.message
    );

    return null;
  }
}

function calculateRouteXMinimumOffer(fare, rideCategory) {
  const categoryMinimum = minimumRouteXOffer(rideCategory);

  if (!fare || fare.out_of_town_fee == null) {
    return categoryMinimum;
  }

  const outOfTownFee = Number(fare.out_of_town_fee);
  const suggestedFare = Number(fare.fare);

  if (
    !Number.isFinite(outOfTownFee) ||
    outOfTownFee <= 0 ||
    !Number.isFinite(suggestedFare) ||
    suggestedFare <= 0
  ) {
    return categoryMinimum;
  }

  const protectedMinimum =
    Math.floor((suggestedFare * 90) / 500) * 5;

  return Math.max(categoryMinimum, protectedMinimum);
}

function getRouteXStoredMinimumOffer(request) {
  const categoryMinimum =
    minimumRouteXOffer(request.ride_category);

  const storedMinimum =
    Number(request.minimum_offer_fare || 0);

  return Math.max(
    categoryMinimum,
    Number.isFinite(storedMinimum) ? storedMinimum : 0
  );
}

function routeXDistanceFare(distanceKm, passengerPricing = false) {
  // Upington road-distance base fares; surcharges are calculated separately.
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error("Invalid route distance for fare calculation.");
  }

  if (distanceKm <= 2) return 45 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 4) return 50 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 5) return 60 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 6) return 65 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 7) return 70 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 9) return 80 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 12) return 95 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 15) return 110 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 20) return 130 + (passengerPricing ? 10 : 0);
  if (distanceKm <= 25) return 160 + (passengerPricing ? 10 : 0);

  if (passengerPricing) {
    return Math.ceil((170 + (distanceKm - 25) * 2) / 5) * 5;
  }

  return Math.ceil((160 + (distanceKm - 25) * 2) / 5) * 5;
}
// RouteX night fare pricing (South African time)
function calculateRouteXNightFare(baseFare, pickupDate, passengerPricing = false, progressiveRidePricing = false, earlyMorningSurcharge = true) {
  const date = new Date(pickupDate);

  if (!Number.isFinite(date.getTime())) {
    throw new Error("Invalid pickup date for fare calculation.");
  }

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Johannesburg",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(date)
  );

  let percentage = 0;
  let minimumSurcharge = 0;
  let minimumFare = 0;

  if (progressiveRidePricing) {
    if (hour < 5) { percentage = 0.80; minimumFare = 100; }
    else if (hour >= 22) { percentage = 0.60; minimumFare = 100; }
    else if (hour >= 20) { percentage = 0.40; minimumSurcharge = 15; }
  } else if (hour >= 22 || hour < 5) {
    percentage = 0.40;
    minimumFare = passengerPricing ? 110 : 100;
  } else if (hour >= 20 && hour < 22) {
    percentage = passengerPricing ? 0.40 : 0.25;
    minimumSurcharge = 15;
  } else if (earlyMorningSurcharge && passengerPricing && hour >= 5 && hour < 7) {
    percentage = 0.20;
  }

  const surcharge =
    percentage === 0
      ? 0
      : Math.max(
          minimumSurcharge,
          Math.ceil((baseFare * percentage) / 5) * 5
        );

  const totalFare = Math.max(baseFare + surcharge, minimumFare);

  return {
    night_surcharge: totalFare - baseFare,
    night_percentage: percentage * 100,
    night_minimum_fare: minimumFare,
    journey_fare: totalFare,
  };
}
// Minimum journey fare for trips starting or ending in Louisvale.
// Applies to both Ride Now and scheduled bookings.
function applyLouisvaleMinimumFare(fare, pickupArea, dropoffArea, passengerPricing = false) {
  const isLouisvale = (area) =>
   /^(louisvale|louisevale|lousivale)(\s+weg)?(\s*-\s*upington)?$/i.test(
      String(area || "").trim()
    );

  if (!isLouisvale(pickupArea) && !isLouisvale(dropoffArea)) {
    return fare;
  }

  return {
    ...fare,
    louisvale_minimum_applied: Number(fare.fare) < (passengerPricing ? 110 : 100),
    fare: Math.max(Number(fare.fare), passengerPricing ? 110 : 100),
  };
}
const {
  normalizeStops,
  buildRouteCoordinates,
  sameStops,
  isRouteXMultiStopEnabled
} = require("./routexMultiStop");

async function calculateRouteXFare({
  passengerPricing = false,
  stops: rawStops,
  pickup_area,
  dropoff_area,
  pickup_lat,
  pickup_lng,
  dropoff_lat,
  dropoff_lng,
}) {
  const stops = normalizeStops(rawStops);
  const pickupLat = Number(pickup_lat);
  const pickupLng = Number(pickup_lng);
  const dropoffLat = Number(dropoff_lat);
  const dropoffLng = Number(dropoff_lng);
  const hasCoordinates =
    pickup_lat != null &&
    pickup_lng != null &&
    dropoff_lat != null &&
    dropoff_lng != null &&
    Number.isFinite(pickupLat) &&
    Number.isFinite(pickupLng) &&
    Number.isFinite(dropoffLat) &&
    Number.isFinite(dropoffLng) &&
    pickupLat >= -90 &&
    pickupLat <= 90 &&
    dropoffLat >= -90 &&
    dropoffLat <= 90 &&
    pickupLng >= -180 &&
    pickupLng <= 180 &&
    dropoffLng >= -180 &&
    dropoffLng <= 180;

  if (stops.length > 0 && !hasCoordinates) {
    const error = new Error(
      "Valid GPS coordinates are required for multi-stop rides."
    );
    error.statusCode = 400;
    throw error;
  }

  if (hasCoordinates) {
    try {
      const coordinates = buildRouteCoordinates(
        { lat: pickupLat, lng: pickupLng },
        stops,
        { lat: dropoffLat, lng: dropoffLng }
      );

      const routeUrl =
        `https://router.project-osrm.org/route/v1/driving/` +
        `${coordinates}?overview=false`;
      const routeResponse = await fetch(routeUrl);
      if (routeResponse.ok) {
        const routeData = await routeResponse.json();
        if (
          routeData.code === "Ok" &&
          Array.isArray(routeData.routes) &&
          routeData.routes.length > 0
        ) {
          const distanceKm = Number(routeData.routes[0].distance) / 1000;
          if (Number.isFinite(distanceKm) && distanceKm >= 0) {
            const standardBaseFare = routeXDistanceFare(distanceKm, passengerPricing);
            const pickupDistanceFromUpington = routeXDistanceKm(
              pickupLat,
              pickupLng,
              ROUTEX_UPINGTON_CENTRE_LAT,
              ROUTEX_UPINGTON_CENTRE_LNG,
            );
            const dropoffDistanceFromUpington = routeXDistanceKm(
              dropoffLat,
              dropoffLng,
              ROUTEX_UPINGTON_CENTRE_LAT,
              ROUTEX_UPINGTON_CENTRE_LNG,
            );
            const furthestDistanceFromUpington = Math.max(
              pickupDistanceFromUpington,
              dropoffDistanceFromUpington,
              ...stops.map(stop =>
                routeXDistanceKm(
                  stop.lat,
                  stop.lng,
                  ROUTEX_UPINGTON_CENTRE_LAT,
                  ROUTEX_UPINGTON_CENTRE_LNG
                )
              )
            );

            // Progressive return travel allowance.
            let returnAllowanceRate = 0;

            if (furthestDistanceFromUpington > 30) {
              returnAllowanceRate = 1.50;
            } else if (furthestDistanceFromUpington > 20) {
              returnAllowanceRate = 1.25;
            } else if (furthestDistanceFromUpington > 12) {
              returnAllowanceRate = 1.00;
            }

            const outOfTownFee =
              Math.ceil(
                (standardBaseFare * returnAllowanceRate) / 5
              ) * 5;

            // Additional road-distance allowance.
            const longOutOfTownAllowance =
              furthestDistanceFromUpington > 20 &&
              distanceKm > 20
                ? Math.ceil((8 * (distanceKm - 20)) / 5) * 5
                : 0;

            const baseFare = standardBaseFare + longOutOfTownAllowance;
            let journeyFare = applyLouisvaleMinimumFare({
              pricing_method: "distance",
              distance_km: Number(distanceKm.toFixed(2)),
              base_fare: baseFare,
              out_of_town_fee: outOfTownFee,
              pickup_distance_from_upington: Number(
                pickupDistanceFromUpington.toFixed(2),
              ),
              discount: 0,
              fare: baseFare + outOfTownFee,
          }, pickup_area, dropoff_area, passengerPricing);

            for (const stop of stops) {
              const adjusted = applyLouisvaleMinimumFare(
                journeyFare, stop.area, "", passengerPricing
              );

              journeyFare = {
                ...adjusted,
                louisvale_minimum_applied:
                  Boolean(journeyFare.louisvale_minimum_applied) ||
                  Boolean(adjusted.louisvale_minimum_applied)
              };
            }

            return journeyFare;
          }
        }
      }

      console.warn("OSRM route unavailable for coordinate-based fare.");
    } catch (error) {
      console.error("OSRM fare calculation failed:", error.message);
    }

    const error = new Error(
      "Road distance could not be calculated. Please try again later.",
    );
    error.statusCode = 503;
    throw error;
  }

  const pickupResult = await pool.query(
    `SELECT category FROM public.areas WHERE area_name = $1`,
    [pickup_area],
  );
  const dropoffResult = await pool.query(
    `SELECT category FROM public.areas WHERE area_name = $1`,
    [dropoff_area],
  );

  if (pickupResult.rows.length === 0 || dropoffResult.rows.length === 0) {
    const error = new Error(
      "Pickup or drop-off area was not recognised. Please select an address from the search results.",
    );
    error.statusCode = 400;
    throw error;
  }

  const pickupCategory = pickupResult.rows[0].category;
  const dropoffCategory = dropoffResult.rows[0].category;
  let baseFare;

  if (pickup_area === dropoff_area) {
    baseFare = passengerPricing ? 55 : 45;
  } else {
    const fareResult = await pool.query(
      `SELECT fare FROM public.fare_matrix WHERE from_category = $1 AND to_category = $2`,
      [pickupCategory, dropoffCategory],
    );
    if (fareResult.rows.length === 0) {
      const error = new Error(
        "Fare is not configured for this route yet. Please try another address or contact RouteX.",
      );
      error.statusCode = 400;
      throw error;
    }
    baseFare = Number(fareResult.rows[0].fare);
    if (!Number.isFinite(baseFare) || baseFare <= 0) {
      throw new Error("The configured fare for this route is invalid.");
    }

    if (passengerPricing) {
      baseFare = Math.max(55, baseFare + 10);
    }
  }

  // Keep the area-matrix fallback shape consistent with distance pricing.
return applyLouisvaleMinimumFare({
    pricing_method: "area",
    distance_km: null,
    pickup_category: pickupCategory,
    dropoff_category: dropoffCategory,
    base_fare: baseFare,
    out_of_town_fee: 0,
    pickup_distance_from_upington: null,
    discount: 0,
    fare: baseFare,
 }, pickup_area, dropoff_area, passengerPricing);
}

function isRouteXLoyaltyEnabledFor(passengerId) {
  if (process.env.ROUTEX_LOYALTY_ENABLED !== "true") {
    return false;
  }

  const id = Number(passengerId);

  return Number.isSafeInteger(id) && id > 0;
}

function getRouteXAuthenticatedPassenger(req) {
  const match = /^Bearer (.+)$/i.exec(
    String(req.headers.authorization || "")
  );

  const secret = process.env.PASSENGER_JWT_SECRET;

  if (!match || !secret) return null;

  try {
    const identity = jwt.verify(match[1], secret, {
      algorithms: ["HS256"]
    });

    const passengerId = Number(identity.passengerId);

    if (
      identity.role !== "passenger" ||
      !Number.isSafeInteger(passengerId) ||
      passengerId <= 0
    ) {
      return null;
    }

    return passengerId;
  } catch {
    return null;
  }
}

function authenticateLoyaltyBooking(req, res, next) {
  if (!isRouteXLoyaltyEnabledFor(req.body?.passenger_id)) {
    return next();
  }

  const secret = process.env.PASSENGER_JWT_SECRET;

  if (!secret) {
    return res.status(503).json({
      error: "Passenger authentication is temporarily unavailable."
    });
  }

  const match = /^Bearer (.+)$/i.exec(
    String(req.headers.authorization || "")
  );

  if (!match) {
    return res.status(401).json({
      error: "Please sign in again before booking."
    });
  }

  try {
    const identity = jwt.verify(match[1], secret, {
      algorithms: ["HS256"]
    });

    const passengerId = Number(identity.passengerId);

    if (
      identity.role !== "passenger" ||
      !Number.isSafeInteger(passengerId) ||
      passengerId <= 0 ||
      passengerId !== Number(req.body?.passenger_id)
    ) {
      return res.status(403).json({
        error: "Passenger access denied."
      });
    }

    req.authenticatedPassengerId = passengerId;
    return next();

  } catch {
    return res.status(401).json({
      error: "Passenger session expired. Please sign in again."
    });
  }
}

function authenticateRouteXMultiStopBooking(req, res, next) {
  let stops;

  try {
    stops = normalizeStops(req.body?.stops);
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      error: error.message
    });
  }

  req.routexStops = stops;

  if (!stops.length) {
    return next();
  }

  return authenticatePackagePassenger(req, res, () => {
    if (
      Number(req.authenticatedPassengerId) !==
      Number(req.body?.passenger_id)
    ) {
      return res.status(403).json({
        error: "Passenger access denied."
      });
    }

    return next();
  });
}



async function notifyDriverOpportunity(kind, entityId, scheduledFare = false) {
  const pushEnabled = process.env.ROUTEX_PUSH_ENABLED === "true";
  const whatsappEnabled =
    kind === "fare" &&
    Boolean(process.env.WHATSAPP_ACCESS_TOKEN) &&
    Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID);

  if (!pushEnabled && !whatsappEnabled) return;

  try {
    const isFare = kind === "fare";

    const source = isFare
      ? "public.routex_fare_requests"
      : "public.package_deliveries";

    const conditions = isFare
      ? `
        AND r.status = 'open'
        AND r.expires_at > NOW()
        AND d.current_lat IS NOT NULL
        AND d.current_lng IS NOT NULL
        AND (
          (r.passenger_count IS NULL AND r.ride_category = 'normal')
          OR (
            d.passenger_capacity >= r.passenger_count
            AND (
              (r.ride_category = 'normal' AND r.passenger_count BETWEEN 1 AND 4)
              OR (
                r.ride_category = 'xl'
                AND r.passenger_count BETWEEN 5 AND 6
                AND d.xl_approved = true
              )
            )
          )
        )
        AND (
          6371 * ACOS(LEAST(1, GREATEST(-1,
            COS(RADIANS(d.current_lat)) *
            COS(RADIANS(r.pickup_lat)) *
            COS(RADIANS(r.pickup_lng) - RADIANS(d.current_lng)) +
            SIN(RADIANS(d.current_lat)) *
            SIN(RADIANS(r.pickup_lat))
          )))
        ) <= 30
        AND NOT EXISTS (
          SELECT 1 FROM public.routex_driver_offers o
          WHERE o.request_id = r.id
            AND o.driver_id = d.id
            AND o.status = 'rejected'
        )
      `
      : `
        AND r.status = 'pending'
        AND r.driver_id IS NULL
      `;

    const result = await pool.query(`
      SELECT d.id, d.phone, d.status, d.is_online,
        ${isFare
          ? "r.pickup_address, r.dropoff_address, r.passenger_offer,"
          : ""}
        EXISTS (
          SELECT 1
          FROM public.routex_push_devices device
          WHERE device.driver_id = d.id
            AND device.enabled = true
            AND device.last_seen_at > NOW() - INTERVAL '7 days'
        ) AS has_push_device
      FROM public.drivers d
      JOIN ${source} r ON r.id = $1
      WHERE d.role = 'driver' AND d.status IN ('Available', 'Offline')
        AND NOT EXISTS (
          SELECT 1 FROM public.trip_bookings tb
          WHERE tb.assigned_driver_id = d.id
            AND tb.trip_status IN ('Accepted', 'In Progress')
            AND (tb.trip_status = 'In Progress' OR tb.ride_type IS DISTINCT FROM 'scheduled' OR tb.scheduled_pickup_at IS NULL OR tb.scheduled_pickup_at <= NOW())
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.package_deliveries pd
          WHERE pd.driver_id = d.id
            AND pd.status IN ('accepted', 'collected', 'in_transit')
        )
        ${conditions}
    `, [entityId]);

    for (let i = 0; i < result.rows.length; i += 10) {
      await Promise.allSettled(
        result.rows.slice(i, i + 10).filter(driver => pushEnabled && driver.has_push_device).map(driver =>
          sendAccountPush({
            role: "driver",
            accountId: driver.id,
            title: "RouteX - New earning opportunity!",
            body: isFare
              ? "A passenger submitted a fare offer. Open RouteX to respond."
              : "A delivery is available. Open RouteX to view the request.",
            type: isFare ? "new_fare_request" : "new_delivery",
            entityId,
            scheduledFare
          })
        )
      );
    }

    if (whatsappEnabled) {
      const whatsappDrivers = result.rows.filter(driver =>
        driver.status === "Available" &&
        driver.is_online === true &&
        driver.phone
      );

      console.log(
        "FARE WHATSAPP ALERTS:",
        entityId,
        "eligible drivers:",
        whatsappDrivers.length
      );

      for (let i = 0; i < whatsappDrivers.length; i += 10) {
        await Promise.allSettled(
          whatsappDrivers.slice(i, i + 10).map(driver =>
            sendWhatsAppBookingAlert(
              driver.phone,
              driver.pickup_address,
              driver.dropoff_address,
              Number(driver.passenger_offer).toFixed(2)
            )
          )
        );
      }
    }
  } catch (error) {
    console.error("OPPORTUNITY PUSH ERROR:", error.code || "delivery_failed");
  }
}

async function notifyEligibleDriversOfBooking(bookingId, scheduled = false) {
  if (process.env.ROUTEX_PUSH_ENABLED !== "true") return;

  try {
    const result = await pool.query(`
      SELECT d.id
      FROM public.drivers d
      JOIN public.trip_bookings tb ON tb.id = $1
      WHERE tb.booking_status = 'Waiting'
        AND tb.assigned_driver_id IS NULL
        AND tb.ride_type = $2
        AND (tb.expires_at IS NULL OR tb.expires_at > NOW())
        -- Include offline drivers without active assignments.
        AND d.status IN ('Available', 'Offline')
        AND d.current_lat IS NOT NULL
        AND d.current_lng IS NOT NULL
        AND (
          6371 * ACOS(LEAST(1, GREATEST(-1,
            COS(RADIANS(d.current_lat)) *
            COS(RADIANS(tb.pickup_lat)) *
            COS(RADIANS(tb.pickup_lng) - RADIANS(d.current_lng)) +
            SIN(RADIANS(d.current_lat)) *
            SIN(RADIANS(tb.pickup_lat))
          )))
        ) <= 30
        AND (
          (
            tb.passenger_count IS NULL
            AND tb.ride_category = 'normal'
          )
          OR (
            d.passenger_capacity >= tb.passenger_count
            AND (
              (
                tb.ride_category = 'normal'
                AND tb.passenger_count BETWEEN 1 AND 4
              )
              OR (
                tb.ride_category = 'xl'
                AND tb.passenger_count BETWEEN 5 AND 6
                AND d.xl_approved = true
              )
            )
          )
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.routex_ride_cancellations rc
          WHERE rc.booking_id = tb.id
            AND rc.driver_id = d.id
            AND rc.cancelled_by = 'driver'
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.trip_bookings active
          WHERE active.assigned_driver_id = d.id
            AND active.trip_status IN ('Accepted', 'In Progress')
            AND (active.trip_status = 'In Progress' OR active.ride_type IS DISTINCT FROM 'scheduled' OR active.scheduled_pickup_at IS NULL OR active.scheduled_pickup_at <= NOW())
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.package_deliveries pd
          WHERE pd.driver_id = d.id
            AND pd.status IN ('accepted', 'collected', 'in_transit')
        )
        AND EXISTS (
          SELECT 1 FROM public.routex_push_devices device
          WHERE device.driver_id = d.id
            AND device.enabled = true
            AND device.last_seen_at > NOW() - INTERVAL '7 days'
        )
    `, [bookingId, scheduled ? "scheduled" : "now"]);

    for (let i = 0; i < result.rows.length; i += 10) {
      await Promise.allSettled(
        result.rows.slice(i, i + 10).map(driver =>
          sendAccountPush({
            role: "driver",
            accountId: driver.id,
            title: scheduled
              ? "RouteX - Scheduled ride available"
              : "RouteX - New earning opportunity!",
            body: scheduled
              ? "A scheduled ride is now available. Open RouteX and go online to accept it."
              : "A new ride has been requested. Open RouteX and go online to accept it if still available.",
            type: scheduled ? "scheduled_ride_available" : "new_ride",
            entityId: bookingId
          })
        )
      );
    }
  } catch (error) {
    console.error("BOOKING PUSH FAILED:", error.code || "delivery_failed");
  }
}

app.post("/bookings", authenticateRouteXMultiStopBooking, authenticateLoyaltyBooking, async (req, res) => {
  try {
    console.log("BOOKINGS ROUTE HIT");

    const {
      passenger_id,
      pickup_area,
      dropoff_area,
      pickup_address,
      dropoff_address,

      pickup_lat,
      pickup_lng,
      dropoff_lat,
      dropoff_lng,

      travel_date,
      pickup_time,
      ride_type = "now",
      fare_amount,
      fare_quote_token,
      promo_code,
    } = req.body;

    const stops = req.routexStops || [];
    const isScheduledRide = ride_type === "scheduled";

    if (!passenger_id || !pickup_address || !dropoff_address) {
      return res.status(400).json({
        error:
          "Passenger, pickup address and destination address are required.",
      });
    }

    if (!Number.isFinite(Number(fare_amount)) || Number(fare_amount) <= 0) {
      return res.status(400).json({
        error:
          "A valid quoted fare is required. Please recalculate the fare and try again.",
      });
    }

    if (ride_type !== "now" && ride_type !== "scheduled") {
      return res.status(400).json({ error: "Invalid ride type." });
    }

    let scheduledPickupAt = null;
    let matchingOpensAt = null;

    if (isScheduledRide) {
      if (!travel_date || !pickup_time) {
        return res.status(400).json({
          error:
            "Travel date and pickup time are required for a scheduled ride.",
        });
      }

      // RouteX operates in South Africa (UTC+2).
      // Store the scheduled instant as timestamptz.
      scheduledPickupAt = new Date(`${travel_date}T${pickup_time}:00+02:00`);

      if (Number.isNaN(scheduledPickupAt.getTime())) {
        return res.status(400).json({
          error: "Invalid scheduled pickup date or time.",
        });
      }

      matchingOpensAt = routexScheduledMatchingOpens(scheduledPickupAt);

      if (scheduledPickupAt.getTime() < Date.now() + 5 * 60 * 1000) {
        return res.status(400).json({
          error: "Scheduled pickup must be at least 5 minutes from now.",
        });
      }
    }

    // Ride Now requires confirmed passenger GPS.
    // Scheduled rides use the selected pickup address coordinates instead.
    const pickupLatNumber = Number(pickup_lat);
    const pickupLngNumber = Number(pickup_lng);

    if (
      !isScheduledRide &&
      (pickup_lat == null ||
        pickup_lng == null ||
        !Number.isFinite(pickupLatNumber) ||
        !Number.isFinite(pickupLngNumber) ||
        pickupLatNumber < -90 ||
        pickupLatNumber > 90 ||
        pickupLngNumber < -180 ||
        pickupLngNumber > 180)
    ) {
      return res.status(400).json({
        error:
          "A valid passenger GPS pickup location is required to create a Ride Now booking.",
      });
    }

    console.log("Pickup Area:", pickup_area);
    console.log("Dropoff Area:", dropoff_area);

    const pickupAreaResult = await pool.query(
      `
  SELECT latitude, longitude
  FROM areas
  WHERE area_name = $1
  `,
      [pickup_area],
    );

    const dropoffAreaResult = await pool.query(
      `
  SELECT latitude, longitude
  FROM areas
  WHERE area_name = $1
  `,
      [dropoff_area],
    );
    console.log("Pickup Lookup:", pickupAreaResult.rows);

    console.log("Dropoff Lookup:", dropoffAreaResult.rows);
    // Ride Now uses confirmed passenger GPS.
    // Scheduled rides use the coordinates selected with the pickup address,
    // falling back to the pickup area's coordinates if necessary.
    const scheduledPickupLat =
      pickup_lat != null && Number.isFinite(Number(pickup_lat))
        ? Number(pickup_lat)
        : Number(pickupAreaResult.rows[0]?.latitude);

    const scheduledPickupLng =
      pickup_lng != null && Number.isFinite(Number(pickup_lng))
        ? Number(pickup_lng)
        : Number(pickupAreaResult.rows[0]?.longitude);

    const pickupLat = isScheduledRide ? scheduledPickupLat : pickupLatNumber;

    const pickupLng = isScheduledRide ? scheduledPickupLng : pickupLngNumber;

    if (!Number.isFinite(pickupLat) || !Number.isFinite(pickupLng)) {
      return res.status(400).json({
        error: isScheduledRide
          ? "The selected scheduled pickup address does not have valid coordinates."
          : "A valid pickup location is required.",
      });
    }

    // Use the selected destination's coordinates when available.
    // Fall back to the area's coordinates if necessary.
    const destinationLat =
      dropoff_lat != null
        ? Number(dropoff_lat)
        : dropoffAreaResult.rows[0]?.latitude;

    const destinationLng =
      dropoff_lng != null
        ? Number(dropoff_lng)
        : dropoffAreaResult.rows[0]?.longitude;

    if (
      !Number.isFinite(Number(pickupLat)) ||
      Number(pickupLat) < -90 ||
      Number(pickupLat) > 90 ||
      !Number.isFinite(Number(pickupLng)) ||
      Number(pickupLng) < -180 ||
      Number(pickupLng) > 180 ||
      !Number.isFinite(Number(destinationLat)) ||
      Number(destinationLat) < -90 ||
      Number(destinationLat) > 90 ||
      !Number.isFinite(Number(destinationLng)) ||
      Number(destinationLng) < -180 ||
      Number(destinationLng) > 180
    ) {
      return res.status(400).json({
        error:
          "The pickup or destination address has invalid GPS coordinates. Please select the address again.",
      });
    }

    console.log("FINAL PICKUP GPS:", {
      lat: pickupLat,
      lng: pickupLng,
    });

    console.log("FINAL DESTINATION GPS:", {
      lat: destinationLat,
      lng: destinationLng,
    });

    // Verify the signed quote created by GET /calculate-fare. The token locks
    // the fare components and route for ten minutes, including the driver pickup estimate.
    let verifiedFare;
    let quotePayload;
    try {
      quotePayload = verifyRouteXFareQuote(fare_quote_token);
    } catch (quoteError) {
      console.error("FARE QUOTE VERIFICATION ERROR:", quoteError.message);
      quotePayload = null;
    }

    const sameCoordinate = (a, b) =>
      Number.isFinite(Number(a)) &&
      Number.isFinite(Number(b)) &&
      Math.abs(Number(a) - Number(b)) < 0.000001;

      // Verify that the pickup time matches the signed fare quote.
      const quoteMatchesPickupTime =
        isScheduledRide
    ? scheduledPickupAt instanceof Date &&
      !Number.isNaN(scheduledPickupAt.getTime()) &&
      quotePayload?.scheduled_pickup_at ===
        scheduledPickupAt.toISOString()
    : quotePayload?.scheduled_pickup_at == null;

      const quoteMatchesRoute =
      quotePayload &&
      quoteMatchesPickupTime &&
      sameCoordinate(quotePayload.pickup_lat, pickupLat) &&
      sameCoordinate(quotePayload.pickup_lng, pickupLng) &&
      sameCoordinate(quotePayload.dropoff_lat, destinationLat) &&
      sameCoordinate(quotePayload.dropoff_lng, destinationLng) &&
      String(quotePayload.pickup_area || "") === String(pickup_area || "") &&
      String(quotePayload.dropoff_area || "") === String(dropoff_area || "") &&
      quotePayload.ride_type === ride_type;

    if (
      !quoteMatchesRoute ||
      !sameStops(quotePayload?.stops ?? [], stops)
    ) {
      return res.status(409).json({
        quote_expired: true,
        error:
          "Your fare quote has expired or no longer matches this route. Please review a refreshed fare before booking again.",
      });
    }

    if (isRouteXLoyaltyEnabledFor(passenger_id) || Number(quotePayload.loyalty?.discount || 0) > 0) {
      if (
        !quotePayload.loyalty ||
        Number(quotePayload.loyalty.passenger_id) !==
          req.authenticatedPassengerId
      ) {
        return res.status(409).json({
          quote_expired: true,
          error: "Please refresh your personalised fare quote."
        });
      }
    }

    const xlEnabled = isRouteXXLEnabled();

    let bookingCapacity = {
      passenger_count: null,
      ride_category: "normal"
    };

    if (xlEnabled || req.body.passenger_count !== undefined) {
      try {
        const requested = getRouteXRideCategory(
          req.body.passenger_count
        );

        if (!xlEnabled && requested.ride_category === "xl") {
          return res.status(503).json({
            error: "RouteX XL is not available yet."
          });
        }

        if (xlEnabled) bookingCapacity = requested;

      } catch (capacityError) {
        return res.status(400).json({
          error: capacityError.message
        });
      }
    }

    if (
      (quotePayload.passenger_count ?? null) !==
        bookingCapacity.passenger_count ||
      (quotePayload.ride_category ?? "normal") !==
        bookingCapacity.ride_category
    ) {
      return res.status(409).json({
        quote_expired: true,
        error: "Passenger count has changed. Refresh your fare quote."
      });
    }

    verifiedFare = quotePayload.fare;
    const quotedFare = Number(fare_amount);
    const baseFare = Number(verifiedFare.fare);

    if (!Number.isFinite(baseFare) || baseFare <= 0) {
      return res
        .status(400)
        .json({ error: "The fare could not be verified. Please try again." });
    }

    if (Math.abs(quotedFare - baseFare) > 0.01) {
      return res.status(409).json({
        fare_changed: true,
        error:
          "The fare does not match the signed quote. Please review the updated fare and submit your booking again.",
        fare: baseFare,
        base_fare: verifiedFare.base_fare,
        pickup_surcharge: verifiedFare.pickup_surcharge,
        pickup_distance_km: verifiedFare.pickup_distance_km,
        out_of_town_fee: verifiedFare.out_of_town_fee,
        distance_km: verifiedFare.distance_km,
        fare_quote_token,
      });
    }

    const approvedPickupAllowance =
      validateRouteXPickupAllowanceMax(
        req.body.pickup_allowance_max
      );

    const signedPickupAllowanceMax =
      Number(quotePayload.pickup_allowance_max || 0);

    if (
      approvedPickupAllowance === null ||
      approvedPickupAllowance > signedPickupAllowanceMax ||
      (
        approvedPickupAllowance > 0 &&
        !routeXPickupAllowanceEligible(quotePayload)
      )
    ) {
      return res.status(409).json({
        code: "invalid_pickup_allowance",
        error: "Please review and approve the updated maximum fare."
      });
    }

let discountAmount = 0;
    let giveawayRewardId = null;
    let giveawayDiscount = 0;

    const giveawayEnabled =
      process.env.ROUTEX_GIVEAWAY_ENABLED === "true";

    const quotedGiveawayId =
      quotePayload.giveaway?.reward_id ?? null;

    const quotedGiveawayDiscount =
      Number(quotePayload.giveaway?.discount || 0);

    const hasQuotedGiveaway =
      quotedGiveawayId !== null || quotedGiveawayDiscount > 0;

    const giveawayPassengerId =
      getRouteXAuthenticatedPassenger(req);

    if (
      hasQuotedGiveaway &&
      (
        !giveawayEnabled ||
        giveawayPassengerId === null ||
        giveawayPassengerId !== Number(passenger_id) ||
        giveawayPassengerId !== Number(
          quotePayload.giveaway?.passenger_id
        )
      )
    ) {
      return res.status(409).json({
        quote_expired: true,
        error: "Please refresh your Lucky Friday fare quote."
      });
    }

    if (
      !hasQuotedGiveaway &&
      promo_code &&
      promo_code.trim().toUpperCase() === "WELCOME20"
    ) {
      // Check if this passenger has already used WELCOME20
      const existingPassengerPromo = await pool.query(
        `
    SELECT id
    FROM trip_bookings
    WHERE passenger_id = $1
      AND UPPER(TRIM(promo_code)) = 'WELCOME20'
      AND discount_amount > 0
    LIMIT 1
    `,
        [passenger_id],
      );

      // Check how many times WELCOME20 has been used in total
      const totalPromoUses = await pool.query(
        `
    SELECT COUNT(*)::int AS total
    FROM trip_bookings
    WHERE UPPER(TRIM(promo_code)) = 'WELCOME20'
      AND discount_amount > 0
    `,
      );

      const promoUses = totalPromoUses.rows[0]?.total || 0;

      if (existingPassengerPromo.rows.length > 0) {
        return res.status(400).json({
          error: "You have already used WELCOME20.",
        });
      }
      if (promoUses >= 10) {
        return res.status(400).json({
          error: "WELCOME20 has reached its 10-person limit.",
        });
      }

      // Apply discount only if:
      // 1. Passenger has never used it
      // 2. Fewer than 10 people have used it
      if (existingPassengerPromo.rows.length === 0 && promoUses < 10) {
        discountAmount = 20;
      }
    }

    let passengerAmount = Math.max(0, baseFare - discountAmount);
    let loyaltyRewardId = null;
    let loyaltyDiscount = 0;

    console.log("Base Fare:", baseFare);
    console.log("Discount:", discountAmount);
    console.log("Passenger Pays:", passengerAmount);
    console.log("Driver Fare:", baseFare);

    console.log("Original Fare:", fare_amount);
    console.log("Promo Code:", promo_code);
    console.log("Passenger Pays:", passengerAmount);

    // -----------------------------------------------------
    // CREATE EXACTLY ONE ACTIVE BOOKING PER PASSENGER
    // -----------------------------------------------------
    // The transaction + advisory lock prevents two nearly simultaneous
    // POST /bookings requests from creating duplicate active bookings.
    const bookingClient = await pool.connect();
    let newBooking;

    try {
      await bookingClient.query("BEGIN");

      // Lock booking creation for this passenger for this transaction.
      await bookingClient.query("SELECT pg_advisory_xact_lock($1)", [
        Number(passenger_id),
      ]);

      // Prevent a normal Ride Now booking while a fare negotiation is open.
      // Uses the same passenger advisory lock as fare-request creation.
      if (!isScheduledRide) {
        const negotiating = await bookingClient.query(`
          SELECT id FROM routex_fare_requests
          WHERE passenger_id = $1 AND status = 'open' AND expires_at > NOW() AND COALESCE(ride_type,'now')='now'
          LIMIT 1
        `, [passenger_id]);
        if (negotiating.rowCount) {
          await bookingClient.query("ROLLBACK");
          return res.status(409).json({
            error: "You have an open fare offer. Finish or cancel it before booking at the suggested fare.",
            request_id: negotiating.rows[0].id
          });
        }
      }

      if (isScheduledRide) {
        const negotiating = await bookingClient.query(`SELECT id FROM routex_fare_requests WHERE passenger_id=$1 AND status='open' AND expires_at>NOW() AND ride_type='scheduled' AND scheduled_pickup_at > $2::timestamptz - INTERVAL '30 minutes' AND scheduled_pickup_at < $2::timestamptz + INTERVAL '30 minutes'`, [passenger_id, scheduledPickupAt]);
        if (negotiating.rowCount) { await bookingClient.query('ROLLBACK'); return res.status(409).json({error:'Cancel your overlapping scheduled fare offer first.'}); }
      }
      // Expire any old waiting request before checking for an active ride.
      await bookingClient.query(
        `
    UPDATE trip_bookings
    SET
      booking_status = 'Expired',
      trip_status = 'Expired'
    WHERE passenger_id = $1
      AND booking_status = 'Waiting'
      AND expires_at IS NOT NULL
      AND expires_at <= NOW()
    `,
        [passenger_id],
      );

      // A passenger may only have one live ride request at a time.
      let activeBookingResult;

      if (isScheduledRide) {
        // A current Ride Now must NOT prevent the passenger
        // from booking a future scheduled ride.
        //
        // Only check for another future scheduled booking.
        activeBookingResult = await bookingClient.query(
          `
    SELECT
      id,
      booking_status,
      trip_status,
      ride_type,
      scheduled_pickup_at
    FROM trip_bookings
    WHERE passenger_id = $1
      AND ride_type = 'scheduled'
AND scheduled_pickup_at > ($2::timestamptz - INTERVAL '30 minutes')
AND scheduled_pickup_at < ($2::timestamptz + INTERVAL '30 minutes')
      AND trip_status IN ('Scheduled', 'Waiting', 'Accepted', 'In Progress')
    ORDER BY scheduled_pickup_at ASC
    LIMIT 1
    `,
        [passenger_id, scheduledPickupAt],
        );

        if (activeBookingResult.rows.length > 0) {
          await bookingClient.query("ROLLBACK");

          return res.status(409).json({
         error: "You already have a scheduled RouteX ride within 30 minutes of this pickup time.",
            booking: activeBookingResult.rows[0],
          });
        }
      } else {
        // Ride Now:
        // prevent multiple simultaneous immediate rides,
        // but ignore future Scheduled rides.
        activeBookingResult = await bookingClient.query(
          `
    SELECT
      id,
      booking_status,
      trip_status,
      ride_type
    FROM trip_bookings
    WHERE passenger_id = $1
      AND COALESCE(ride_type, 'now') = 'now'
      AND trip_status IN ('Waiting', 'Accepted', 'In Progress')
    ORDER BY id DESC
    LIMIT 1
    `,
          [passenger_id],
        );

        if (activeBookingResult.rows.length > 0) {
          await bookingClient.query("ROLLBACK");

          return res.status(409).json({
            error: "You already have an active RouteX ride.",
            booking: activeBookingResult.rows[0],
          });
        }
      }
      // RouteX Lucky Friday reward validation
      if (
        giveawayEnabled &&
        giveawayPassengerId !== null &&
        giveawayPassengerId === Number(passenger_id)
      ) {
        const reward = await getRouteXGiveawayReward(
          bookingClient,
          giveawayPassengerId,
          baseFare,
          scheduledPickupAt,
          true
        );

        const actualRewardId = reward?.reward_id ?? null;
        const actualDiscount = reward?.discount ?? 0;

        if (
          quotedGiveawayId !== actualRewardId ||
          Math.abs(
            quotedGiveawayDiscount - actualDiscount
          ) > 0.01
        ) {
          await bookingClient.query("ROLLBACK");

          return res.status(409).json({
            quote_expired: true,
            error: "Your Lucky Friday reward has changed. Please refresh your fare."
          });
        }

        if (reward) {
          giveawayRewardId = reward.reward_id;
          giveawayDiscount = reward.discount;
          discountAmount = giveawayDiscount;
          passengerAmount = Math.max(
            0,
            Number(baseFare) - discountAmount
          );
        }
      }

      // RouteX automatic loyalty discount
      if (
        isRouteXLoyaltyEnabledFor(passenger_id) &&
        discountAmount === 0 &&
        Number(baseFare) >= 20
      ) {
        const loyaltyResult = await bookingClient.query(`
          SELECT id, reward_amount
          FROM public.routex_loyalty_rewards
          WHERE passenger_id = $1
            AND status = 'available'
            AND reward_amount <= $2
          ORDER BY milestone_rides ASC
          LIMIT 1
          FOR UPDATE
        `, [passenger_id, baseFare]);

        if (loyaltyResult.rows.length > 0) {
          const reward = loyaltyResult.rows[0];

          loyaltyRewardId = reward.id;
          loyaltyDiscount = Number(reward.reward_amount);
          discountAmount = loyaltyDiscount;
          passengerAmount = Math.max(
            0,
            Number(baseFare) - discountAmount
          );
        }
      }

      if (isRouteXLoyaltyEnabledFor(passenger_id) || Number(quotePayload.loyalty?.discount || 0) > 0) {
        const quotedRewardId =
          quotePayload.loyalty?.reward_id ?? null;

        const actualRewardId =
          loyaltyRewardId === null
            ? null
            : String(loyaltyRewardId);

        const quotedDiscount =
          Number(quotePayload.loyalty?.discount || 0);

        if (
          quotedRewardId !== actualRewardId ||
          Math.abs(quotedDiscount - loyaltyDiscount) > 0.01
        ) {
          await bookingClient.query("ROLLBACK");

          return res.status(409).json({
            quote_expired: true,
            error: "Your loyalty discount has changed. Please review your refreshed fare."
          });
        }
      }

      if (!isScheduledRide) {
        const capacityAvailability = await bookingClient.query(`
          SELECT d.id
          FROM public.drivers d
          WHERE (
            (
              d.status = 'Available'
              AND d.is_online = true
              AND d.last_online_at > NOW() - INTERVAL '30 minutes'
            )
            OR (
              $5::boolean = true
              AND d.status IN ('Available', 'Offline')
              AND EXISTS (
                SELECT 1
                FROM public.routex_push_devices device
                WHERE device.driver_id = d.id
                  AND device.enabled = true
                  AND device.last_seen_at > NOW() - INTERVAL '7 days'
              )
            )
          )
            AND d.current_lat IS NOT NULL
            AND d.current_lng IS NOT NULL
            AND ($1::integer IS NULL OR d.passenger_capacity >= $1::integer)
            AND ($2::text = 'normal' OR d.xl_approved = true)
            AND NOT EXISTS (
              SELECT 1 FROM public.trip_bookings tb
              WHERE tb.assigned_driver_id = d.id
                AND tb.trip_status IN ('Accepted', 'In Progress')
            AND (tb.trip_status = 'In Progress' OR tb.ride_type IS DISTINCT FROM 'scheduled' OR tb.scheduled_pickup_at IS NULL OR tb.scheduled_pickup_at <= NOW())
            )
            AND NOT EXISTS (
              SELECT 1 FROM public.package_deliveries pd
              WHERE pd.driver_id = d.id
                AND pd.status IN ('accepted', 'collected', 'in_transit')
            )
            AND (
              6371 * ACOS(
                LEAST(1, GREATEST(-1,
                  COS(RADIANS($3::double precision)) *
                  COS(RADIANS(d.current_lat)) *
                  COS(
                    RADIANS(d.current_lng) -
                    RADIANS($4::double precision)
                  ) +
                  SIN(RADIANS($3::double precision)) *
                  SIN(RADIANS(d.current_lat))
                ))
              )
            ) <= 30
          LIMIT 1
        `, [
          bookingCapacity.passenger_count,
          bookingCapacity.ride_category,
          pickupLat,
          pickupLng,
          (
            process.env.ROUTEX_PUSH_ENABLED === "true" &&
            process.env.ROUTEX_PUSH_PUBLIC_ENABLED === "true" &&
            process.env.ROUTEX_OFFLINE_REQUESTS_ENABLED === "true"
          )
        ]);

        if (!capacityAvailability.rowCount) {
          await bookingClient.query("ROLLBACK");

          return res.status(409).json({
            code: "no_suitable_driver",
            error: bookingCapacity.ride_category === "xl"
              ? "No RouteX XL drivers are currently available. Please try again later or schedule your ride."
              : "No suitable RouteX drivers are currently available."
          });
        }
      }

      const bookingResult = await bookingClient.query(
        `
      INSERT INTO trip_bookings
      (
        passenger_id,
        fare_amount,
        discount_amount,
        passenger_amount,
        promo_code,
        pickup_address,
        dropoff_address,
        travel_date,
        trip_status,
        booking_status,
        pickup_lat,
        pickup_lng,
        destination_lat,
        destination_lng,
        expires_at,
        ride_type,
        scheduled_pickup_at,
        matching_opens_at,
        passenger_count,
        ride_category,
        pickup_allowance_max,
        fare_before_pickup_allowance
      )
      VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
        $15,$16,$17,$18,$19,$20,$21,$22
      )
      RETURNING *
    `,
        [
          passenger_id,
          baseFare,
          discountAmount,
          passengerAmount,
          giveawayRewardId !== null || loyaltyRewardId !== null ? null : (promo_code || null),
          pickup_address,
          dropoff_address,
          travel_date,
          isScheduledRide ? "Scheduled" : "Waiting",
          isScheduledRide ? "Scheduled" : "Waiting",
          pickupLat,
          pickupLng,
          destinationLat,
          destinationLng,
          isScheduledRide ? null : new Date(Date.now() + 10 * 60 * 1000),
          isScheduledRide ? "scheduled" : "now",
          isScheduledRide ? scheduledPickupAt : null,
          isScheduledRide ? matchingOpensAt : null,
          bookingCapacity.passenger_count,
          bookingCapacity.ride_category,
          approvedPickupAllowance,
          baseFare,
        ],
      );

      newBooking = bookingResult.rows[0];

      for (const stop of stops) {
        await bookingClient.query(`
          INSERT INTO public.routex_booking_stops (
            booking_id,
            stop_order,
            stop_address,
            stop_area,
            latitude,
            longitude
          )
          VALUES ($1, $2, $3, $4, $5, $6)
        `, [
          newBooking.id,
          stop.stop_order,
          stop.address,
          stop.area || null,
          stop.lat,
          stop.lng
        ]);
      }

      if (giveawayRewardId !== null) {
        const reservedGiveaway = await bookingClient.query(`
          UPDATE public.routex_giveaway_rewards
          SET status = 'reserved',
              booking_id = $1,
              reserved_at = NOW()
          WHERE id = $2
            AND passenger_id = $3
            AND status = 'available'
            AND expires_at > clock_timestamp()
            AND (
              $4::timestamptz IS NULL
              OR expires_at > $4::timestamptz
            )
          RETURNING id
        `, [
          newBooking.id,
          giveawayRewardId,
          passenger_id,
          scheduledPickupAt
        ]);

        if (reservedGiveaway.rowCount !== 1) {
          await bookingClient.query("ROLLBACK");

          return res.status(409).json({
            quote_expired: true,
            error: "Your Lucky Friday reward is no longer available. Please refresh your fare."
          });
        }
      }

      if (loyaltyRewardId !== null) {
        const reservedReward = await bookingClient.query(`
          UPDATE public.routex_loyalty_rewards
          SET status = 'reserved',
              booking_id = $1,
              reserved_at = NOW()
          WHERE id = $2
            AND status = 'available'
            AND passenger_id = $3
          RETURNING id
        `, [newBooking.id, loyaltyRewardId, passenger_id]);

        if (reservedReward.rowCount !== 1) {
          throw new Error("Unable to reserve loyalty reward.");
        }
      }
      await bookingClient.query("COMMIT");
    } catch (bookingError) {
      await bookingClient.query("ROLLBACK");
      throw bookingError;
    } finally {
      bookingClient.release();
    }

    if (!isScheduledRide) {
      void notifyEligibleDriversOfBooking(newBooking.id);
    }

    // RouteX address learning: save only after booking creation succeeds.
    // These records are private and are NOT added to public.addresses.
    // Failure must never prevent a valid booking from succeeding.
    try {
      const saveLocation = async (role, label, lat, lng) => {
        const latitude = Number(lat);
        const longitude = Number(lng);
        const safeLabel = String(label || "").trim().slice(0, 500);
        if (
          !safeLabel || /^(current location|gps pickup|gps destination)$/i.test(safeLabel) ||
          !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
          latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
        ) return;

        // Deduplicate within approximately 40 metres for the same passenger.
        // Keep the first saved label/coordinates as the stable reference.
        await pool.query(`
          INSERT INTO public.passenger_saved_locations
            (passenger_id, booking_id, label, full_address, latitude, longitude,
             location_role, source, is_public)
          SELECT $1, $2, $3, $3, $4, $5, $6, 'confirmed_booking', FALSE
          WHERE NOT EXISTS (
            SELECT 1 FROM public.passenger_saved_locations
            WHERE passenger_id = $1
              AND (6371000 * 2 * ASIN(LEAST(1, SQRT(
                POWER(SIN(RADIANS(latitude - $4) / 2), 2) +
                COS(RADIANS($4)) * COS(RADIANS(latitude)) *
                POWER(SIN(RADIANS(longitude - $5) / 2), 2)
              )))) < 40
          )
        `, [passenger_id, newBooking.id, safeLabel, latitude, longitude, role]);
      };
      await saveLocation('pickup', pickup_address, pickupLat, pickupLng);
      await saveLocation('destination', dropoff_address, destinationLat, destinationLng);
    } catch (locationSaveError) {
      console.error('PRIVATE ADDRESS LEARNING SKIPPED:', locationSaveError.message);
    }

    if (!isScheduledRide) {
      try {
        console.log("LOOKING FOR NEARBY DRIVERS FOR WHATSAPP");

        const nearbyDrivers = await pool.query(
          `
  SELECT
    id,
    full_name,
    phone
  FROM drivers
  WHERE status = 'Available'
    AND is_online = true
    AND phone IS NOT NULL
    AND (
      $1::integer IS NULL
      OR (
        passenger_capacity >= $1::integer
        AND ($2::text = 'normal' OR xl_approved = true)
      )
    )
  `,
          [
            bookingCapacity.passenger_count,
            bookingCapacity.ride_category
          ],
        );
        console.log(`FOUND ${nearbyDrivers.rows.length} NEARBY DRIVERS`);

        await Promise.allSettled(
          nearbyDrivers.rows.map((driver) => {
            console.log(`SENDING WHATSAPP TO DRIVER: ${driver.full_name}`);

            return sendWhatsAppBookingAlert(
              driver.phone,
              newBooking.pickup_address || newBooking.pickup_area,
              newBooking.dropoff_address || newBooking.dropoff_area,
              Number(newBooking.fare_amount).toFixed(2),
            );
          }),
        );

        console.log("WHATSAPP DRIVER ALERTS FINISHED");
      } catch (whatsappError) {
        console.error("WHATSAPP ALERTS SKIPPED:", whatsappError.message);
      }
    }

    res.status(201).json({
      message: "Booking created",
      fare: baseFare,
      discount: discountAmount,
      loyalty_discount: loyaltyDiscount,
      loyalty_applied: loyaltyRewardId !== null,
      giveaway_discount: giveawayDiscount,
      giveaway_applied: giveawayRewardId !== null,
      passenger_amount: passengerAmount,
      pricing_method: verifiedFare.pricing_method,
      distance_km: verifiedFare.distance_km,
      out_of_town_fee: verifiedFare.out_of_town_fee,
      booking: newBooking,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
// ============================================================
// CONFIRM SCHEDULED RIDE PICKUP GPS
// ============================================================
//
// Passenger confirms their actual physical pickup position
// before a scheduled ride.
//
// IMPORTANT:
// This updates navigation coordinates ONLY.
// It must NOT change:
// - pickup_lat
// - pickup_lng
// - fare_amount
// ============================================================

app.post("/bookings/:id/confirm-pickup-location", authenticatePackagePassenger, async (req, res) => {
  try {
    const bookingId = req.params.id;

    const { lat, lng } = req.body;

    const confirmedLat = Number(lat);
    const confirmedLng = Number(lng);

    // --------------------------------------------------------
    // Validate GPS coordinates
    // --------------------------------------------------------

    if (lat == null || lng == null || String(lat).trim() === "" || String(lng).trim() === "" || !Number.isFinite(confirmedLat) || !Number.isFinite(confirmedLng) || Math.abs(confirmedLat) > 90 || Math.abs(confirmedLng) > 180) {
      return res.status(400).json({
        error: "Valid pickup GPS coordinates are required.",
      });
    }

    // --------------------------------------------------------
    // Confirm that this is an existing scheduled ride
    // --------------------------------------------------------

    const bookingResult = await pool.query(
      `
      SELECT
        id,
        ride_type,
        booking_status,
        fare_amount,
        pickup_lat,
        pickup_lng
      FROM trip_bookings
      WHERE id = $1 AND passenger_id = $2
      LIMIT 1
      `,
      [bookingId, req.authenticatedPassengerId],
    );

    if (bookingResult.rows.length === 0) {
      return res.status(404).json({
        error: "Booking not found.",
      });
    }

    const booking = bookingResult.rows[0];

    if (booking.ride_type !== "scheduled") {
      return res.status(400).json({
        error: "Pickup confirmation is only available for scheduled rides.",
      });
    }

    // --------------------------------------------------------
    // Save confirmed GPS for DRIVER NAVIGATION ONLY
    // --------------------------------------------------------

    const result = await pool.query(
      `
      UPDATE trip_bookings
      SET
        confirmed_pickup_lat = $1,
        confirmed_pickup_lng = $2,
        pickup_location_confirmed_at = NOW()
      WHERE id = $3 AND passenger_id = $4
        AND ride_type = 'scheduled'
        AND trip_status IN ('Scheduled', 'Waiting', 'Accepted')
        AND booking_status IN ('Scheduled', 'Waiting', 'Accepted')
        AND started_at IS NULL
        AND completed_at IS NULL
        AND pickup_location_confirmed_at IS NULL
        AND (expires_at IS NULL OR expires_at > NOW())
      RETURNING
        id,
        ride_type,
        booking_status,
        fare_amount,
        pickup_lat,
        pickup_lng,
        confirmed_pickup_lat,
        confirmed_pickup_lng,
        pickup_location_confirmed_at
      `,
      [confirmedLat, confirmedLng, bookingId, req.authenticatedPassengerId],
    );

    if (result.rowCount !== 1) {
      return res.status(409).json({
        error: "Pickup location is already confirmed or this ride no longer allows pickup confirmation.",
      });
    }

    console.log("SCHEDULED PICKUP GPS CONFIRMED:", {
      booking_id: bookingId,

    });

    return res.json({
      success: true,
      message: "Pickup location confirmed.",
      booking: result.rows[0],
    });
  } catch (error) {
    console.error("CONFIRM SCHEDULED PICKUP GPS ERROR:", error);

    return res.status(500).json({
      error: "Could not confirm pickup location.",
    });
  }
});
/* =========================================================
   SCHEDULED RIDES - PROTOTYPE
   =========================================================
   Scheduled -> Waiting 30 minutes before pickup.
   Once released, the normal 10-minute Waiting window applies.
========================================================= */

// ROUTEX AUTOMATIC SCHEDULED RELEASE
let scheduledReleaseRunning = false;

setInterval(async () => {
  if (process.env.ROUTEX_PUSH_ENABLED !== "true") return;
  if (scheduledReleaseRunning) return;

  scheduledReleaseRunning = true;

  try {
    await releaseScheduledBookings();
    await releaseScheduledFareOffers();
  } catch (error) {
    console.error(
      "AUTOMATIC SCHEDULED RELEASE ERROR:",
      error.code || "release_failed"
    );
  } finally {
    scheduledReleaseRunning = false;
  }
}, 30 * 1000);

async function releaseScheduledFareOffers() {
  const released = await pool.query(`
    UPDATE public.routex_fare_requests
    SET
      matching_notified_at = NOW(),
      matching_opens_at = LEAST(matching_opens_at, NOW())
    WHERE ride_type = 'scheduled'
      AND status = 'open'
      AND booking_id IS NULL
      AND matching_notified_at IS NULL
      AND (
        matching_opens_at <= NOW()
      )
      AND scheduled_pickup_at > NOW()
      AND expires_at > NOW()
    RETURNING id
  `);

  for (const request of released.rows) {
    await notifyDriverOpportunity("fare", request.id, true);
  }

  if (released.rowCount > 0) {
    console.log(
      `RELEASED ${released.rowCount} SCHEDULED FARE OFFER(S)`
    );
  }
}

async function releaseScheduledBookings() {
  try {
    // =====================================================
    // 1. RELEASE SCHEDULED RIDES INTO DRIVER MATCHING
    // =====================================================

    const released = await pool.query(
      `
        UPDATE trip_bookings
        SET
          booking_status = 'Waiting',
          trip_status = 'Waiting',
          matching_opens_at = LEAST(matching_opens_at, NOW()),
          expires_at = scheduled_pickup_at
        WHERE booking_status = 'Scheduled'
          AND trip_status = 'Scheduled'
          AND matching_opens_at IS NOT NULL
          AND (
        matching_opens_at <= NOW()
      )
          AND scheduled_pickup_at > NOW()
        RETURNING *
      `,
    );

    if (released.rows.length > 0) {
      for (const ride of released.rows) {
        void notifyEligibleDriversOfBooking(ride.id, true);
      }

      console.log(
        `RELEASED ${released.rows.length} SCHEDULED BOOKING(S) FOR DRIVER MATCHING`,
      );

      // =====================================================
      // SEND WHATSAPP ALERTS TO AVAILABLE DRIVERS
      // =====================================================

      try {
        const availableDrivers = await pool.query(
          `
            SELECT
              id,
              full_name,
              phone
            FROM drivers
            WHERE status = 'Available'
              AND is_online = true
              AND phone IS NOT NULL
          `,
        );

        console.log(
          `FOUND ${availableDrivers.rows.length} AVAILABLE DRIVER(S) FOR SCHEDULED RIDES`,
        );

        for (const ride of released.rows) {
          console.log(
            `SENDING SCHEDULED RIDE WHATSAPP ALERTS FOR BOOKING ${ride.id}`,
          );

          await Promise.allSettled(
            availableDrivers.rows.map((driver) => {
              console.log(
                `SENDING SCHEDULED RIDE WHATSAPP TO DRIVER: ${driver.full_name}`,
              );

              return sendWhatsAppBookingAlert(
                driver.phone,
                ride.pickup_address || ride.pickup_area,
                ride.dropoff_address || ride.dropoff_area,
                Number(ride.fare_amount).toFixed(2),
              );
            }),
          );
        }

        console.log("SCHEDULED RIDE WHATSAPP DRIVER ALERTS FINISHED");
      } catch (whatsappError) {
        console.error(
          "SCHEDULED RIDE WHATSAPP ALERTS SKIPPED:",
          whatsappError.message,
        );
      }
    }

    // =====================================================
    // 2. EXPIRE SCHEDULED RIDES WHOSE PICKUP TIME PASSED
    // =====================================================

    const missed = await pool.query(
      `
        UPDATE trip_bookings
        SET
          booking_status = 'Expired',
          trip_status = 'Expired',
          expires_at = NOW()
        WHERE ride_type = 'scheduled'
          AND scheduled_pickup_at IS NOT NULL
          AND scheduled_pickup_at <= NOW()
          AND booking_status IN ('Scheduled', 'Waiting')
          AND trip_status IN ('Scheduled', 'Waiting')
        RETURNING *
      `,
    );

    if (missed.rows.length > 0) {
      console.log(`EXPIRED ${missed.rows.length} MISSED SCHEDULED BOOKING(S)`);
    }

    return released.rows;
  } catch (error) {
    console.error("SCHEDULED BOOKING RELEASE ERROR:", error);

    throw error;
  }
}

// Passenger scheduled rides.
app.get("/passenger-scheduled-bookings/:passengerId", authenticatePackagePassenger, async (req, res) => {
  try {
    const passengerId = req.authenticatedPassengerId; if (Number(req.params.passengerId) !== passengerId) return res.status(403).json({ error: "Access denied." });

    await releaseScheduledBookings();
    await releaseScheduledFareOffers();

    const result = await pool.query(
      `
        SELECT
          tb.*,
COALESCE(
    (
        SELECT jsonb_agg(
            jsonb_build_object(
                'stop_order', bs.stop_order,
                'address', bs.stop_address,
                'area', bs.stop_area,
                'lat', bs.latitude,
                'lng', bs.longitude,
                'arrived_at', bs.arrived_at,
                'departed_at', bs.departed_at
            )
            ORDER BY bs.stop_order
        )
        FROM public.routex_booking_stops bs
        WHERE bs.booking_id = tb.id
    ),
    '[]'::jsonb
) AS intermediate_stops,

          EXISTS (
            SELECT 1
            FROM public.routex_loyalty_rewards lr
            WHERE lr.booking_id = tb.id
              AND lr.passenger_id = tb.passenger_id
              AND lr.status IN ('reserved', 'redeemed')
          ) AS loyalty_applied,

          d.full_name AS driver_name,
          d.phone AS driver_phone,
          d.vehicle_type,
          d.vehicle_color,
          d.license_plate,
          d.profile_image AS driver_profile_image

        FROM trip_bookings tb

        LEFT JOIN drivers d
          ON d.id = tb.assigned_driver_id

        WHERE tb.passenger_id = $1
          AND tb.ride_type = 'scheduled'
          AND tb.trip_status IN (
            'Scheduled',
            'Waiting',
            'Accepted',
            'In Progress',
            'Completed'
          )

        ORDER BY tb.scheduled_pickup_at ASC
      `,
      [passengerId],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("PASSENGER SCHEDULED BOOKINGS ERROR:", error);

    res.status(500).json({
      error: "Failed to load scheduled bookings.",
    });
  }
});
// Driver preview of future scheduled rides.
// Scheduled rows are visible before matching opens, but are not yet acceptable.
app.get("/scheduled-rides", authenticateDriver, async (req, res) => {
  try {
    await releaseScheduledBookings();
    await releaseScheduledFareOffers();

    const result = await pool.query(
      `
       SELECT
        tb.*,
COALESCE(
    (
        SELECT jsonb_agg(
            jsonb_build_object(
                'stop_order', bs.stop_order,
                'address', bs.stop_address,
                'area', bs.stop_area,
                'lat', bs.latitude,
                'lng', bs.longitude,
                'arrived_at', bs.arrived_at,
                'departed_at', bs.departed_at
            )
            ORDER BY bs.stop_order
        )
        FROM public.routex_booking_stops bs
        WHERE bs.booking_id = tb.id
    ),
    '[]'::jsonb
) AS intermediate_stops,

        p.full_name AS passenger_name,
        p.phone AS passenger_phone,
        p.profile_image AS passenger_profile_image
      FROM trip_bookings tb
        LEFT JOIN passengers p
          ON p.id = tb.passenger_id
        WHERE tb.ride_type = 'scheduled'
          AND tb.assigned_driver_id IS NULL
          AND EXISTS (
            SELECT 1 FROM drivers capacity_driver
            WHERE capacity_driver.id = $1
              AND (
                (
                  tb.passenger_count IS NULL
                  AND tb.ride_category = 'normal'
                )
                OR (
                  capacity_driver.passenger_capacity >= tb.passenger_count
                  AND (
                    (tb.ride_category = 'normal'
                      AND tb.passenger_count BETWEEN 1 AND 4)
                    OR
                    (tb.ride_category = 'xl'
                      AND tb.passenger_count BETWEEN 5 AND 6
                      AND capacity_driver.xl_approved = true)
                  )
                )
              )
          )
          AND NOT EXISTS (
              SELECT 1
              FROM public.routex_ride_cancellations rc
              WHERE rc.booking_id = tb.id
                AND rc.driver_id = $1
                AND rc.cancelled_by = 'driver'
          )
          AND tb.trip_status IN ('Scheduled', 'Waiting')
          AND tb.scheduled_pickup_at > NOW()
          AND (tb.scheduled_pickup_at AT TIME ZONE 'Africa/Johannesburg')::date
              = (NOW() AT TIME ZONE 'Africa/Johannesburg')::date
        ORDER BY tb.scheduled_pickup_at ASC
      `, [req.authenticatedDriverId]);

    res.json(await routeXEnrichDriverBookings(req.authenticatedDriverId, result.rows));
  } catch (error) {
    console.error("SCHEDULED RIDES ERROR:", error);
    res.status(500).json({
      error: "Failed to load scheduled rides.",
    });
  }
});

// Scheduled rides can be cancelled while still Scheduled or Waiting.
app.patch("/scheduled-bookings/:id/cancel", authenticatePackagePassenger, async (req, res) => {
  try {
    const { id } = req.params;

    const rawReason = req.body?.reason;

    if (
      rawReason !== undefined &&
      (typeof rawReason !== "string" ||
       !rawReason.trim() ||
       rawReason.trim().length > 500)
    ) {
      return res.status(400).json({
        error: "Please provide a valid cancellation reason.",
      });
    }

    const reason = rawReason === undefined
      ? "Reason not provided"
      : rawReason.trim();

    const result = await pool.query(
      `
        WITH eligible AS (
          SELECT id, trip_status AS previous_status
          FROM trip_bookings
          WHERE id = $1 AND passenger_id = $2
          AND ride_type = 'scheduled'
          AND trip_status IN ('Scheduled', 'Waiting')
          AND assigned_driver_id IS NULL
          FOR UPDATE
        ),
        cancelled AS (
          UPDATE trip_bookings AS tb
          SET
            booking_status = 'Cancelled',
            trip_status = 'Cancelled', expires_at = NULL
          FROM eligible AS e
          WHERE tb.id = e.id
          RETURNING tb.*, e.previous_status
        ),
        cancellation_log AS (
          INSERT INTO public.routex_ride_cancellations (
            booking_id,
            passenger_id,
            driver_id,
            cancelled_by,
            reason,
            previous_status,
            fare_amount,
            driver_arrived,
            outcome
          )
          SELECT
            id,
            passenger_id,
            assigned_driver_id,
            'passenger',
            $3,
            previous_status,
            fare_amount,
            false,
            'cancelled'
          FROM cancelled
          RETURNING booking_id
        )
        SELECT c.*
        FROM cancelled c
        JOIN cancellation_log l
          ON l.booking_id = c.id
      `,
      [id, req.authenticatedPassengerId, reason],
    );

    if (result.rows.length === 0) {
      return res.status(400).json({
        error: "Scheduled booking cannot be cancelled.",
      });
    }

    res.json({
      message: "Scheduled booking cancelled",
      booking: result.rows[0],
    });
  } catch (error) {
    console.error("CANCEL SCHEDULED BOOKING ERROR:", error);
    res.status(500).json({
      error: "Failed to cancel scheduled booking.",
    });
  }
});

app.get("/test-route", (req, res) => {
  res.json({ message: "NEW CODE IS RUNNING" });
});

// Shared protection for all RouteX admin API endpoints.
// Keep ADMIN_DASHBOARD_KEY private in backend environment variables.
function requireRouteXAdmin(req, res, next) {
  const expected = process.env.ADMIN_DASHBOARD_KEY;
  const provided = req.get("X-RouteX-Admin-Key") || "";
  if (!expected || !provided) {
    return res.status(403).json({ error: "Admin access required" });
  }
  const expectedHash = crypto.createHash("sha256").update(expected).digest();
  const providedHash = crypto.createHash("sha256").update(provided).digest();
  if (!crypto.timingSafeEqual(expectedHash, providedHash)) {
    return res.status(403).json({ error: "Admin access denied" });
  }
  next();
}

// Must appear before the first /admin route. Protects GET, POST and future admin routes.
app.use("/admin", requireRouteXAdmin);

require("./vehicleLibrary")(app, pool, supabase);

require("./regionalConnect")(
  app,
  pool,
  authenticateDriver,
  authenticateFarePassenger,
  requireRouteXAdmin,
  routeXCachedRoadRoute
);

const registerDriverMembershipRoutes = require("./driverMembership");

const registerMonthlyTransportAccessRoutes = require("./monthlyTransportAccess");

registerMonthlyTransportAccessRoutes(
  app,
  pool,
  authenticateDriver,
  requireRouteXAdmin,
  authenticateFarePassenger
);


registerDriverMembershipRoutes(
  app,
  pool,
  authenticateDriver,
  requireRouteXAdmin
);


app.get("/admin/passengers", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, full_name, phone
      FROM passengers
      ORDER BY created_at DESC NULLS LAST, id DESC
    `);

    res.json(result.rows);
  } catch (error) {
    console.error("PASSENGERS ERROR:", error);
    res.status(500).json({ error: "Failed to load passengers" });
  }
});

app.post("/passenger-register", async (req, res) => {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    const { full_name, phone, email, password, referral_code, acceptedTerms, acceptedPrivacy } = req.body || {};
    if (acceptedTerms !== true || acceptedPrivacy !== true) {
      return res.status(400).json({ error: "Terms & Conditions and Privacy Policy must be accepted." });
    }

    const cleanName = String(full_name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const digits = String(phone || "").replace(/\D/g, "");
    const localPhone = digits.startsWith("27") && digits.length === 11
      ? "0" + digits.slice(2) : digits;
    if (!cleanName || !cleanEmail || !password || !/^0[0-9]{9}$/.test(localPhone)) {
      return res.status(400).json({ error: "Enter your name, email, password and a valid South African cellphone number." });
    }

    // One transaction and a lock for each normalized phone/email combination.
    // This prevents two simultaneous requests from both passing the duplicate check.
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["routex-passenger-phone:" + localPhone]);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["routex-passenger-email:" + cleanEmail]);

    const existing = await client.query(`
      SELECT id FROM passengers
      WHERE (CASE
        WHEN LEFT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 2) = '27'
          THEN '0' || SUBSTRING(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g') FROM 3)
        ELSE REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g')
      END) = $1
      OR LOWER(TRIM(COALESCE(email, ''))) = $2
      LIMIT 1
    `, [localPhone, cleanEmail]);
    const existingLogin = await client.query(
      "SELECT id FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1",
      [cleanEmail]
    );
    if (existing.rows.length || existingLogin.rows.length) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return res.status(409).json({
        error: "This cellphone number or email is already registered with RouteX. Please log in instead.",
        code: "PASSENGER_ALREADY_REGISTERED"
      });
    }

    const hashedPassword = await bcrypt.hash(String(password), 12);
    const passengerResult = await client.query(`
      INSERT INTO passengers
        (full_name, phone, email, referral_code, terms_accepted_at, terms_version,
         privacy_accepted_at, privacy_version)
      VALUES ($1, $2, $3, $4, NOW(), $5, NOW(), $6)
      RETURNING *
    `, [cleanName, localPhone, cleanEmail, referral_code || null, "2026-09-14", "2026-09-14"]);
    await client.query(`
      INSERT INTO users (full_name, email, password, role)
      VALUES ($1, $2, $3, 'passenger')
    `, [cleanName, cleanEmail, hashedPassword]);

    await client.query("COMMIT");
    transactionStarted = false;
    return res.status(201).json({
      message: "Passenger registered successfully",
      passenger: passengerResult.rows[0]
    });
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK").catch(console.error);
    console.error("PASSENGER REGISTRATION ERROR:", error);
    if (error.code === "23505") {
      return res.status(409).json({ error: "This account is already registered. Please log in instead." });
    }
    return res.status(500).json({ error: "Unable to register passenger. Please try again." });
  } finally {
    client.release();
  }
});

app.get("/trips/:id/occupancy", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          t.id,
          t.route_name,
          v.capacity,
          COUNT(tb.id) AS passengers_assigned,
          v.capacity - COUNT(tb.id) AS seats_available
      FROM trips t
      JOIN vehicles v
          ON t.vehicle_id = v.id
      LEFT JOIN trip_bookings tb
          ON t.id = tb.trip_id
      WHERE t.id = $1
      GROUP BY
          t.id,
          t.route_name,
          v.capacity
      `,
      [tripId],
    );

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.post("/auto-assign/:passengerId", async (req, res) => {
  try {
    const passengerId = req.params.passengerId;

    const tripId = tripResult.rows[0].id;

    const existingBooking = await pool.query(
      `
      SELECT *
      FROM trip_bookings
      WHERE passenger_id = $1
      `,
      [passengerId],
    );

    if (existingBooking.rows.length > 0) {
      return res.status(400).json({
        message: "Passenger already assigned",
      });
    }

    const bookingResult = await pool.query(
      `
      INSERT INTO trip_bookings
      (
        trip_id,
        passenger_id
      )
      VALUES ($1,$2)
      RETURNING *
      `,
      [tripId, passengerId],
    );
    const occupancyCheck = await pool.query(
      `
  SELECT
      v.capacity,
      COUNT(tb.id) AS passenger_count
  FROM trips t
  JOIN vehicles v
      ON t.vehicle_id = v.id
  LEFT JOIN trip_bookings tb
      ON tb.trip_id = t.id
  WHERE t.id = $1
  GROUP BY v.capacity
  `,
      [tripId],
    );

    const capacity = Number(occupancyCheck.rows[0].capacity);

    const passengerCount = Number(occupancyCheck.rows[0].passenger_count);

    if (passengerCount >= capacity) {
      await pool.query(
        `
    UPDATE trips
    SET status = 'READY_TO_DEPART'
    WHERE id = $1
    `,
        [tripId],
      );
    }

    res.json({
      message: "Passenger assigned",
      trip_id: tripId,
      booking: bookingResult.rows[0],
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/manifest", async (req, res) => {
  try {
    const tripId = req.params.id;

    const tripResult = await pool.query(
      `
      SELECT
          t.id,
          t.route_name,
          t.departure_date,
          d.full_name AS driver_name,
          v.registration,
          v.capacity
      FROM trips t
      JOIN drivers d
          ON t.driver_id = d.id
      JOIN vehicles v
          ON t.vehicle_id = v.id
      WHERE t.id = $1
      `,
      [tripId],
    );

    const passengerResult = await pool.query(
      `
      SELECT
          p.id,
          p.full_name,
          p.phone,
          p.pickup_town,
          p.dropoff_town
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      WHERE tb.trip_id = $1
      `,
      [tripId],
    );

    res.json({
      trip: tripResult.rows[0],
      passengers: passengerResult.rows,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.patch("/bookings/:id/cancel", authenticatePackagePassenger, async (req, res) => {
  try {
    const { id } = req.params;

    // If the waiting window has already ended, expire this booking first.
    await pool.query(
      `
      UPDATE trip_bookings
      SET
        booking_status = 'Expired',
        trip_status = 'Expired'
      WHERE id = $1 AND passenger_id = $2
        AND booking_status = 'Waiting'
        AND expires_at IS NOT NULL
        AND expires_at <= NOW()
      `,
      [id, req.authenticatedPassengerId],
    );

    const rawReason = req.body?.reason;

    if (
      rawReason !== undefined &&
      (typeof rawReason !== "string" ||
       !rawReason.trim() ||
       rawReason.trim().length > 500)
    ) {
      return res.status(400).json({
        error: "Please provide a valid cancellation reason.",
      });
    }

    const reason = rawReason === undefined
      ? "Reason not provided"
      : rawReason.trim();

    const result = await pool.query(
      `
        WITH eligible AS (
          SELECT id, trip_status AS previous_status
          FROM trip_bookings
          WHERE id = $1 AND passenger_id = $2
          AND booking_status = 'Waiting'
          AND assigned_driver_id IS NULL
          AND (expires_at IS NULL OR expires_at > NOW())
          FOR UPDATE
        ),
        cancelled AS (
          UPDATE trip_bookings AS tb
          SET
            booking_status = 'Cancelled',
            trip_status = 'Cancelled'
          FROM eligible AS e
          WHERE tb.id = e.id
          RETURNING tb.*, e.previous_status
        ),
        cancellation_log AS (
          INSERT INTO public.routex_ride_cancellations (
            booking_id,
            passenger_id,
            driver_id,
            cancelled_by,
            reason,
            previous_status,
            fare_amount,
            driver_arrived,
            outcome
          )
          SELECT
            id,
            passenger_id,
            assigned_driver_id,
            'passenger',
            $3,
            previous_status,
            fare_amount,
            false,
            'cancelled'
          FROM cancelled
          RETURNING booking_id
        )
        SELECT c.*
        FROM cancelled c
        JOIN cancellation_log l
          ON l.booking_id = c.id
      `,
      [id, req.authenticatedPassengerId, reason],
    );

    if (result.rows.length === 0) {
      return res.status(400).json({
        error: "Booking cannot be cancelled.",
      });
    }

    res.json({
      message: "Booking cancelled",
      booking: result.rows[0],
    });
  } catch (error) {
    console.error("CANCEL BOOKING ERROR:", error);

    res.status(500).json({
      error: "Failed to cancel booking.",
    });
  }
});
app.get("/trips/:id/drop-order", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          p.full_name,
          p.dropoff_town,
          t.route_position
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      JOIN town_order t
          ON p.dropoff_town = t.town_name
      WHERE tb.trip_id = $1
      ORDER BY t.route_position
      `,
      [tripId],
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/route-manifest", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          p.full_name,
          p.phone,
          p.pickup_town,
          p.dropoff_town,
          t.route_position
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      JOIN town_order t
          ON p.dropoff_town = t.town_name
      WHERE tb.trip_id = $1
      ORDER BY t.route_position
      `,
      [tripId],
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
// =====================================================
// GEOAPIFY ADDRESS AUTOCOMPLETE
// =====================================================

async function searchGeoapifyAddress(searchText) {
  try {
    const apiKey = process.env.GEOAPIFY_API_KEY;

    if (!apiKey) {
      console.log("GEOAPIFY_API_KEY NOT CONFIGURED");
      return [];
    }

    const url =
      "https://api.geoapify.com/v1/geocode/autocomplete" +
      `?text=${encodeURIComponent(searchText)}` +
      "&format=json" +
      "&filter=countrycode:za" +
      "&limit=6" +
      `&apiKey=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url);

    if (!response.ok) {
      console.log("GEOAPIFY ERROR:", response.status);
      return [];
    }

    const data = await response.json();

    return Array.isArray(data.results) ? data.results : [];
  } catch (error) {
    console.error("GEOAPIFY SEARCH FAILED:", error.message);
    return [];
  }
}

async function searchGeoapifyPlaces(searchText) {
  try {
    const apiKey = process.env.GEOAPIFY_API_KEY;

    if (!apiKey) return [];

    const url =
      "https://api.geoapify.com/v1/geocode/search" +
      `?text=${encodeURIComponent(searchText + ", Upington, South Africa")}` +
      "&format=json" +
      "&filter=countrycode:za" +
      "&limit=10" +
      `&apiKey=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url);

    if (!response.ok) {
      console.log("GEOAPIFY PLACES ERROR:", response.status);
      return [];
    }

    const data = await response.json();

    return Array.isArray(data.results) ? data.results : [];
  } catch (error) {
    console.error("GEOAPIFY PLACES SEARCH FAILED:", error.message);
    return [];
  }
}

app.get("/addresses/search", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();

    if (query.length < 2) {
      return res.json([]);
    }

    const getRoadType = (value) => {
      const text = String(value || "").toLowerCase();

      if (/\b(street|st|straat)\b\.?/i.test(text)) {
        return "street";
      }

      if (/\b(road|rd|weg)\b\.?/i.test(text)) {
        return "road";
      }

      if (/\b(avenue|ave|laan)\b\.?/i.test(text)) {
        return "avenue";
      }

      if (/\b(crescent|singel)\b/i.test(text)) {
        return "crescent";
      }

      if (/\b(drive|dr|rylaan)\b\.?/i.test(text)) {
        return "drive";
      }

      return null;
    };
    console.log("ADDRESS SEARCH:", query);
    // =====================================================
    // ROUTEX LOCAL SEARCH NORMALIZATION
    // =====================================================

    // Remove a leading house number.
    // Example: "11B Schroder Street" -> "Schroder Street"
    const localQueryWithoutHouseNumber = query
      .replace(/^\s*\d+[A-Za-z]?\s+/, "")
      .trim();

    // Afrikaans -> English road terminology.
    const localEnglishVariant = localQueryWithoutHouseNumber
      .replace(/\bsingel\b/gi, "Crescent")
      .replace(/\bstraat\b/gi, "Street")
      .replace(/\bweg\b/gi, "Road")
      .replace(/\blaan\b/gi, "Avenue")
      .replace(/\brylaan\b/gi, "Drive")
      .trim();

    // English -> Afrikaans road terminology.
    const localAfrikaansVariant = localQueryWithoutHouseNumber
      .replace(/\bcrescent\b/gi, "Singel")
      .replace(/\bstreet\b/gi, "Straat")
      .replace(/\broad\b/gi, "Weg")
      .replace(/\bavenue\b/gi, "Laan")
      .replace(/\bdrive\b/gi, "Rylaan")
      .trim();

    // Remove road terminology completely.
    // Example: "Saturnus Avenue" -> "Saturnus"
    const localBareStreet = localQueryWithoutHouseNumber
      .replace(
        /\b(avenue|ave|laan|street|st|straat|road|rd|weg|crescent|singel|drive|dr|rylaan)\b\.?/gi,
        "",
      )
      .replace(/\s+/g, " ")
      .trim();

    const localSearchVariants = [
      query,
      localQueryWithoutHouseNumber,
      localEnglishVariant,
      localAfrikaansVariant,
      localBareStreet,
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .filter(
        (value, index, array) =>
          array.findIndex(
            (other) => other.toLowerCase() === value.toLowerCase(),
          ) === index,
      );

    const knownAreas = [
      "Augrabies Park",
      "Bellvue",
      "Blydeville",
      "Die Rand",
      "Flora Park",
      "Hillside",
      "Keidebees",
      "Klippunt",
      "Laboria",
      "Lemoendraai",
      "Louisvale Weg",
      "Louisvale",
      "Middelpos",
      "Morning Glory",
      "Mountain View",
      "Nuwerus",
      "Olyfvenhoudtsdrift",
      "Oosterville",
      "Paballelo",
      "Progress",
      "Raaswater",
      "Rosedale",
      "Ses Brugge",
      "Straussburg",
      "Swartkop",
      "Upington Central",
      "Vaalkroek",
    ];
    const isRouteXRegionalCoordinate = (lat, lng) => {
      if (lat == null || lng == null ||
          String(lat).trim() === "" ||
          String(lng).trim() === "") return false;

      const latitude = Number(lat);
      const longitude = Number(lng);

      return Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        latitude >= -30 && latitude <= -27 &&
        longitude >= 19 && longitude <= 23;
    };

    // RouteX regional destination search.
    const regionalTowns = [
      "Keimoes",
      "Kakamas",
      "Kanoneiland",
      "Groblershoop"
    ];

    const regionalQuery = query.toLowerCase().trim();

    const regionalTown = regionalTowns.find((town) => {
      const name = town.toLowerCase();

      return regionalQuery === name ||
        regionalQuery.endsWith(" " + name) ||
        regionalQuery.endsWith(", " + name);
    });

    if (regionalTown) {
      const townName = regionalTown.toLowerCase();

      const regionalResults = await searchGeoapifyAddress(
        `${query}, Northern Cape, South Africa`
      );

      const validRegionalResults = regionalResults.filter((item) => {
        const locations = [
          item.city,
          item.town,
          item.village,
          item.suburb,
          item.name
        ].filter(Boolean).map(value =>
          String(value).trim().toLowerCase()
        );

        return isRouteXRegionalCoordinate(item.lat, item.lon) &&
          locations.includes(townName) &&
          !["country", "state", "county", "postcode"].includes(
            String(item.result_type || "").toLowerCase()
          );
      });

      validRegionalResults.sort((a, b) => {
        const score = (item) =>
          regionalQuery === townName &&
          ["city", "town", "village"].includes(item.result_type)
            ? 1 : 0;

        return score(b) - score(a);
      });

      if (validRegionalResults.length > 0) {
        return res.json(validRegionalResults.slice(0, 8).map(item => ({
          address: item.name || item.address_line1 || regionalTown,
          full_address: item.formatted || regionalTown,
          area_name: regionalTown,
          place_type: item.result_type || "place",
          lat: Number(item.lat),
          lng: Number(item.lon),
          source: "geoapify-regional"
        })));
      }

      if (regionalQuery !== "kanoneiland") {
        return res.json([]);
      }
    }

    const isUpingtonGeoResult = (item) => {
      const searchableLocation = [
        item.city,
        item.town,
        item.suburb,
        item.district,
        item.county,
        item.formatted,
        item.address_line1,
        item.address_line2,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return isRouteXRegionalCoordinate(item.lat, item.lon) && searchableLocation.includes("upington");
    };

    const geoResultMatchesStreet = (item, searchQuery) => {
  const roadTypes = {
    street: "street",
    st: "street",
    straat: "street",
    road: "road",
    rd: "road",
    weg: "road",
    avenue: "avenue",
    ave: "avenue",
    laan: "avenue",
    crescent: "crescent",
    singel: "crescent",
    drive: "drive",
    dr: "drive",
    rylaan: "drive",
    lane: "lane",
    ln: "lane",
  };

  const roadTypePattern =
    /\b(street|straat|st|road|rd|weg|avenue|ave|laan|crescent|singel|drive|dr|rylaan|lane|ln)\b\.?/gi;

  const normalize = (value) =>
    String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/^\s*\d+[a-z]?\s+/, "")
      .replace(/[.,]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const getRoadType = (value) => {
    const words = normalize(value).split(" ");

    for (const word of words) {
      const type = roadTypes[word];
      if (type) return type;
    }

    return null;
  };

  const getStreetName = (value) =>
    normalize(value)
      .replace(roadTypePattern, " ")
      .replace(/\s+/g, " ")
      .trim();

  const queryName = getStreetName(searchQuery);

  const candidates = [
    item.street,
    item.address_line1,
  ].filter(Boolean);

  if (queryName.length < 3) {
    return false;
  }

  return candidates.some((candidate) => {
    const resultName = getStreetName(candidate);

    if (resultName.length < 3) {
      return false;
    }

    const nameMatches =
      resultName === queryName ||
      resultName.startsWith(queryName + " ") ||
      queryName.startsWith(resultName + " ");

    if (!nameMatches) {
      return false;
    }

    const requestedType = getRoadType(searchQuery);
    const returnedType = getRoadType(candidate);

    if (
      requestedType &&
      returnedType &&
      requestedType !== returnedType &&
      !(["street", "road"].includes(requestedType) &&
        ["street", "road"].includes(returnedType))
    ) {
      return false;
    }

    return true;
  });
};
    // =====================================================
    // 1. SEARCH ROUTEX LOCAL DATABASE FIRST
    // =====================================================

    const localResult = await pool.query(
      `
    SELECT
      id,
      address,
      full_address,
      area_name,
      latitude,
      longitude,
      place_type,

      GREATEST(
        similarity(LOWER(address), LOWER($2)),
        similarity(LOWER(address), LOWER($3)),
        similarity(LOWER(address), LOWER($4)),
        similarity(
  LOWER(
    regexp_replace(
      address,
      '\s+(avenue|ave|laan|street|st|straat|road|rd|weg|crescent|singel|drive|dr|rylaan)\.?$',
      '',
      'i'
    )
  ),
  LOWER($5)
),
        similarity(
          LOWER(COALESCE(full_address, '')),
          LOWER($2)
        )
      ) AS similarity_score

    FROM public.addresses

    WHERE
  -- Direct match against what the passenger actually typed
  address ILIKE $1
  OR full_address ILIKE $1

  -- English/Afrikaans variants are useful, but only when
  -- they contain enough characters to be meaningful.
  OR (
    LENGTH($3) >= 5
    AND address ILIKE '%' || $3 || '%'
  )

  OR (
    LENGTH($4) >= 5
    AND address ILIKE '%' || $4 || '%'
  )

  -- Bare street-name matching.
  OR (
    LENGTH($5) >= 5
    AND address ILIKE '%' || $5 || '%'
  )

  -- Fuzzy matching must be reasonably strong.
  OR similarity(
    LOWER(address),
    LOWER($2)
  ) > 0.65

  OR (
    LENGTH($3) >= 5
    AND similarity(
      LOWER(address),
      LOWER($3)
    ) > 0.65
  )

  OR (
    LENGTH($4) >= 5
    AND similarity(
      LOWER(address),
      LOWER($4)
    ) > 0.65
  )

  OR (
    LENGTH($5) >= 5
    AND similarity(
      LOWER(
        regexp_replace(
          address,
          '\s+(avenue|ave|laan|street|st|straat|road|rd|weg|crescent|singel|drive|dr|rylaan)\.?$',
          '',
          'i'
        )
      ),
      LOWER($5)
    ) > 0.65
  )

    ORDER BY
      CASE
        WHEN LOWER(address) = LOWER($2) THEN 0

        WHEN LOWER(address) = LOWER($3)
          OR LOWER(address) = LOWER($4) THEN 1

        WHEN LOWER(address) LIKE LOWER($2 || '%') THEN 2

        WHEN address ILIKE $1 THEN 3

        ELSE 4
      END,

      similarity_score DESC,
      address

    LIMIT 10
  `,
      [
        `%${query}%`,
        query,
        localEnglishVariant,
        localAfrikaansVariant,
        localBareStreet,
      ],
    );
    // Return usable local matches immediately.
    const localWithCoordinates = localResult.rows.filter((item) => {
      if (!isRouteXRegionalCoordinate(item.latitude, item.longitude)) {
        return false;
      }

      const score = Number(item.similarity_score || 0);

      const address = String(item.address || "").toLowerCase();

      const originalQuery = query.toLowerCase();

      const englishVariant = localEnglishVariant.toLowerCase();

      const afrikaansVariant = localAfrikaansVariant.toLowerCase();

      const bareVariant = localBareStreet.toLowerCase();

      const directMatch =
        address.includes(originalQuery) ||
        originalQuery.includes(address) ||
        address.includes(englishVariant) ||
        address.includes(afrikaansVariant) ||
        (bareVariant.length >= 4 && address.includes(bareVariant));

      // Make sure different road types are not confused.
      // Examples:
      // Quarry Street != Quarry Road
      // Saturnus Laan == Saturnus Avenue
      // Hantam Singel == Hantam Crescent

      const requestedRoadType = getRoadType(query);
      const resultRoadType = getRoadType(item.address);

      if (
        requestedRoadType &&
        resultRoadType &&
        requestedRoadType !== resultRoadType &&
        !(["street", "road"].includes(requestedRoadType) &&
          ["street", "road"].includes(resultRoadType))
      ) {
        return false;
      }

      // Only show genuinely relevant local results.
      return directMatch || score >= 0.75;
    });

    if (localWithCoordinates.length > 0) {
      console.log("LOCAL ADDRESS RESULTS:", localWithCoordinates.length);

      return res.json(
        localWithCoordinates.map((item) => ({
          address: item.address,
          full_address: item.full_address || item.address,
          area_name: item.area_name || "",
          place_type: item.place_type,
          lat: Number(item.latitude),
          lng: Number(item.longitude),
          source: "local",
        })),
      );
    }

    // =====================================================
    // NAMED PLACES: schools, shops, offices, clinics, buildings
    // =====================================================
    // Forward geocoding may resolve named POIs, but is not a complete
    // business directory. Require a matching name and an Upington location.
    const roadWords = /\b(street|st|straat|road|rd|weg|avenue|ave|laan|crescent|singel|drive|dr|rylaan|lane|ln)\b/i;
    const hasHouseNumber = /^\s*\d+[a-z]?\s+/i.test(query);
    const normalizePlaceName = (value) =>
      String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

    if (!roadWords.test(query) && !hasHouseNumber && query.length >= 4) {
      const placeCandidates = await searchGeoapifyPlaces(query);
      const wanted = normalizePlaceName(query);
      const namedPlaces = placeCandidates.filter((item) => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        const name = normalizePlaceName(item.name || "");
        const type = String(item.result_type || "").toLowerCase();
        const isNamedPlace = name.length >= 4 &&
          (name === wanted || name.startsWith(wanted + " ") ||
           name.includes(" " + wanted + " ") || name.endsWith(" " + wanted));
        return Number.isFinite(lat) && Number.isFinite(lng) &&
          isUpingtonGeoResult(item) && isNamedPlace &&
          !["city", "county", "state", "country", "street", "postcode"].includes(type);
      });

      if (namedPlaces.length > 0) {
        return res.json(namedPlaces.slice(0, 6).map((item) => {
          const locationText = [item.suburb, item.district, item.formatted]
            .filter(Boolean).join(" ").toLowerCase();
          const area = knownAreas.find((name) => locationText.includes(name.toLowerCase()));
          return {
            address: item.name,
            full_address: item.formatted || item.name,
            area_name: area || item.suburb || "Upington",
            place_type: item.result_type || "place",
            lat: Number(item.lat),
            lng: Number(item.lon),
            source: "geoapify-place",
          };
        }));
      }
    }

    // =====================================================
    // GEOAPIFY FAST AUTOCOMPLETE
    // =====================================================
    // Clean location information that RouteX already adds itself.
    // Example:
    // "3 Mouton St, Upington, 8801"
    // becomes:
    // "3 Mouton St"

    const cleanedQuery = query
      .replace(/,\s*upington\b/gi, "")
      .replace(/,\s*8\d{3}\b/g, "")
      .replace(/,\s*south africa\b/gi, "")
      .replace(/\s+/g, " ")
      .replace(/,\s*$/, "")
      .trim();

    // Remove leading house number for fallback searches.
    // "11B Schroder Street" -> "Schroder Street"
    // "06 Hantam Singel"    -> "Hantam Singel"
    const queryWithoutHouseNumber = cleanedQuery
      .replace(/^\s*\d+[A-Za-z]?\s+/, "")
      .trim();

    // Afrikaans -> English street terminology fallback.
    const translatedStreetQuery = queryWithoutHouseNumber
      .replace(/\bsingel\b/gi, "Crescent")
      .replace(/\bstraat\b/gi, "Street")
      .replace(/\bweg\b/gi, "Road")
      .replace(/\blaan\b/gi, "Avenue")
      .replace(/\brylaan\b/gi, "Drive")
      .replace(/\bst\.?\b/gi, "Street")
      .replace(/\brd\.?\b/gi, "Road")
      .replace(/\bave\.?\b/gi, "Avenue")
      .replace(/\bdr\.?\b/gi, "Drive");

    // English -> Afrikaans street terminology fallback.
    // Some Upington streets are mapped under their Afrikaans road type.
    const afrikaansStreetQuery = queryWithoutHouseNumber
      .replace(/\bcrescent\b/gi, "Singel")
      .replace(/\bstreet\b/gi, "Straat")
      .replace(/\broad\b/gi, "Weg")
      .replace(/\bavenue\b/gi, "Laan")
      .replace(/\bdrive\b/gi, "Rylaan")
      .trim();

    // Street name without the road type.
    // Example: "Saturnus Avenue" -> "Saturnus"
    const bareStreetQuery = queryWithoutHouseNumber
      .replace(
        /\b(avenue|laan|street|straat|road|weg|crescent|singel|drive|rylaan)\b/gi,
        "",
      )
      .replace(/\s+/g, " ")
      .trim();
    // -----------------------------------------------------
    // First try exactly what the passenger entered
    // -----------------------------------------------------

    let geoResults = await searchGeoapifyAddress(
      `${query}, Upington, South Africa`,
    );
    console.log(
      "RAW GEOAPIFY RESULTS:",
      query,
      geoResults.map((item) => ({
        address_line1: item.address_line1,
        street: item.street,
        formatted: item.formatted,
        suburb: item.suburb,
        district: item.district,
        city: item.city,
        result_type: item.result_type,
        lat: item.lat,
        lon: item.lon,
      })),
    );

    // -----------------------------------------------------
    // Check whether Geoapify returned a useful location
    // Do NOT accept a city-only result.
    // -----------------------------------------------------

   let usefulGeoResults = geoResults.filter((item) => {
  const lat = Number(item.lat);
  const lng = Number(item.lon);

  const normalized = (value) =>
    String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();

  const searchName = normalized(queryWithoutHouseNumber);

  const placeNames = [
    item.name,
    item.address_line1,
  ]
    .filter(Boolean)
    .map(normalized);

  const landmarkMatches =
    searchName.length >= 4 &&
    !/\b(street|st|straat|road|rd|weg|avenue|ave|laan|crescent|singel|drive|dr|rylaan|lane|ln)\b/i.test(queryWithoutHouseNumber) &&
    placeNames.some(
      (name) =>
        name === searchName ||
        name.startsWith(searchName + " ") ||
        name.includes(" " + searchName)
    );

  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    isUpingtonGeoResult(item) &&
    !["city", "county", "state", "country"].includes(
      String(item.result_type || "").toLowerCase()
    ) &&
    (
      geoResultMatchesStreet(item, queryWithoutHouseNumber) ||
      landmarkMatches
    )
  );
});

    // -----------------------------------------------------
    // If exact search failed, try our RouteX normalization.
    //
    // Example:
    // 06 Hantam Singel
    //        Γåô
    // Hantam Crescent
    // -----------------------------------------------------

    // -----------------------------------------------------
    // ROUTEX SMART GEOAPIFY FALLBACKS
    // -----------------------------------------------------

    const geoapifyFallbackQueries = [
      queryWithoutHouseNumber,
      translatedStreetQuery,
      afrikaansStreetQuery,
      bareStreetQuery,
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .filter(
        (value, index, array) =>
          array.findIndex(
            (other) => other.toLowerCase() === value.toLowerCase(),
          ) === index,
      );

    if (usefulGeoResults.length === 0) {
      for (const fallbackQuery of geoapifyFallbackQueries) {
        // Exact passenger query was already attempted above.
        if (fallbackQuery.toLowerCase() === query.toLowerCase()) {
          continue;
        }

        console.log("GEOAPIFY SMART FALLBACK:", query, "->", fallbackQuery);

        const fallbackResults = await searchGeoapifyAddress(
          `${fallbackQuery}, Upington, South Africa`,
        );

        const validFallbackResults = fallbackResults.filter((item) => {
          const lat = Number(item.lat);
          const lng = Number(item.lon);

          return (
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            isUpingtonGeoResult(item) &&
           (
  geoResultMatchesStreet(item, fallbackQuery) ||
  (
    fallbackQuery.trim().length >= 4 &&
    [item.name, item.address_line1]
      .filter(Boolean)
      .some((value) => {
        const normalize = (text) =>
          String(text)
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .trim();

        const name = normalize(value);
        const search = normalize(fallbackQuery);

        return (
          name === search ||
          name.startsWith(search + " ") ||
          name.includes(" " + search)
        );
      })
  )
) &&
            !["city", "county", "state", "country"].includes(
              String(item.result_type || "").toLowerCase(),
            )
          );
        });

        if (validFallbackResults.length > 0) {
          geoResults = fallbackResults;
          usefulGeoResults = validFallbackResults;

          console.log(
            "GEOAPIFY FALLBACK SUCCESS:",
            fallbackQuery,
            validFallbackResults.length,
          );

          break;
        }
      }
    }

    // -----------------------------------------------------
    // Return Geoapify suggestions immediately when useful.
    // -----------------------------------------------------

    if (usefulGeoResults.length > 0) {
      const formattedGeoResults = usefulGeoResults.slice(0, 6).map((item) => ({
        // Keep what the passenger typed when we had
        // to normalize the address.
        address: item.address_line1 || query,

        full_address: item.formatted || item.address_line1 || query,

        area_name: (() => {
          const locationText = [
            item.suburb,
            item.district,
            item.city,
            item.town,
            item.address_line1,
            item.address_line2,
            item.formatted,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

          // Prefer RouteX's known passenger-facing area names.
          for (const knownArea of knownAreas) {
            if (locationText.includes(knownArea.toLowerCase())) {
              return knownArea;
            }
          }

          // Geoapify sometimes returns municipal wards instead
          // of a useful suburb name.
          const rawArea = item.suburb || item.district || "";

          if (/ward\s*\d+/i.test(rawArea) || /khara hais ward/i.test(rawArea)) {
            return "Upington";
          }

          return rawArea || "Upington";
        })(),

        place_type: item.result_type || null,

        lat: Number(item.lat),
        lng: Number(item.lon),

        source: "geoapify",

        confidence: item.rank?.confidence ?? null,

        confidence_building: item.rank?.confidence_building_level ?? null,
      }));

      console.log("GEOAPIFY RESULTS:", query, formattedGeoResults.length);

      // =====================================================
      // CACHE GOOD GEOAPIFY RESULTS IN ROUTEX
      // =====================================================

      for (const result of formattedGeoResults) {
        try {
          // Safety check: never cache unusable coordinates.
          if (!Number.isFinite(result.lat) || !Number.isFinite(result.lng)) {
            continue;
          }

          // Check whether RouteX already knows this location.
          const existing = await pool.query(
            `
        SELECT id
        FROM public.addresses
        WHERE
          LOWER(TRIM(address)) = LOWER(TRIM($1))
          AND ABS(latitude - $2) < 0.0001
          AND ABS(longitude - $3) < 0.0001
        LIMIT 1
      `,
            [result.address, result.lat, result.lng],
          );

          if (existing.rows.length > 0) {
            continue;
          }

          await pool.query(
            `
        INSERT INTO public.addresses (
          address,
          full_address,
          area_name,
          latitude,
          longitude,
          place_type
        )
        VALUES (
          $1,
          $2,
          $3,
          $4,
          $5,
          $6
        )
      `,
            [
              result.address,
              result.full_address,
              result.area_name || "",
              result.lat,
              result.lng,
              result.place_type,
            ],
          );

          console.log(
            "CACHED GEOAPIFY ADDRESS:",
            result.address,
            result.area_name || "",
            result.lat,
            result.lng,
          );
        } catch (cacheError) {
          // A caching failure must never stop a passenger
          // from receiving valid search results.
          console.error(
            "FAILED TO CACHE GEOAPIFY ADDRESS:",
            result.address,
            cacheError.message,
          );
        }
      }

      return res.json(formattedGeoResults);
    }
    // =====================================================
    // 2. TRY TO GEOCODE LOCAL MATCHES WITHOUT COORDINATES
    // =====================================================

    const localWithoutCoordinates = localResult.rows.filter((item) => {
      const missingCoordinates =
        item.latitude === null || item.longitude === null;

      if (!missingCoordinates) {
        return false;
      }

      const score = Number(item.similarity_score || 0);

      const address = String(item.address || "").toLowerCase();

      const originalQuery = query.toLowerCase();

      const englishVariant = localEnglishVariant.toLowerCase();

      const afrikaansVariant = localAfrikaansVariant.toLowerCase();

      const bareVariant = localBareStreet.toLowerCase();

      const directMatch =
        address.includes(originalQuery) ||
        originalQuery.includes(address) ||
        address.includes(englishVariant) ||
        address.includes(afrikaansVariant) ||
        (bareVariant.length >= 4 && address.includes(bareVariant));

      // Only geocode genuinely relevant local records.
      return directMatch || score >= 0.75;
    });

    for (const place of localWithoutCoordinates) {
      const geocodeQueries = [
        place.full_address ? `${place.full_address}, South Africa` : null,

        place.area_name
          ? `${place.address}, ${place.area_name}, Upington, South Africa`
          : null,

        `${place.address}, Upington, South Africa`,
      ].filter(Boolean);

      for (const geocodeQuery of geocodeQueries) {
        try {
          const geocodeUrl =
            `https://nominatim.openstreetmap.org/search` +
            `?q=${encodeURIComponent(geocodeQuery)}` +
            `&format=jsonv2` +
            `&addressdetails=1` +
            `&namedetails=1` +
            `&limit=3` +
            `&countrycodes=za`;

          const geocodeResponse = await fetch(geocodeUrl, {
            headers: {
              "User-Agent": "RouteX/1.0",
              "Accept-Language": "en",
            },
          });

          if (!geocodeResponse.ok) {
            continue;
          }

          const geocodeData = await geocodeResponse.json();

          if (!geocodeData.length) {
            continue;
          }

          // Prefer a result that is actually around Upington.
          const match =
            geocodeData.find((item) =>
              String(item.display_name || "")
                .toLowerCase()
                .includes("upington"),
            );

          if (!match || !isRouteXRegionalCoordinate(match.lat, match.lon)) continue;
          const lat = Number(match.lat);
          const lng = Number(match.lon);

          if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            continue;
          }

          await pool.query(
            `
            UPDATE public.addresses
            SET
              latitude = $1,
              longitude = $2,
              full_address = COALESCE(
                NULLIF(full_address, ''),
                $3
              )
            WHERE id = $4
            `,
            [lat, lng, match.display_name, place.id],
          );

          console.log("GEOCODED LOCAL PLACE:", place.address, lat, lng);

          return res.json([
            {
              address: place.address,
              full_address:
                place.full_address || match.display_name || place.address,
              area_name: place.area_name || "",
              place_type:
                place.place_type || match.type || match.category || null,
              lat,
              lng,
              source: "local-geocoded",
            },
          ]);
        } catch (geocodeError) {
          console.error(
            "LOCAL GEOCODING ATTEMPT FAILED:",
            geocodeError.message,
          );
        }
      }
    }

    // IMPORTANT:
    // If a local result exists but still has no coordinates,
    // DO NOT return it.
    // Continue to the wider OSM search.

    // =====================================================
    // 3. OPENSTREETMAP / NOMINATIM SEARCH
    // =====================================================

    // Remove a leading house number for fallback searching.
    // Examples:
    // "11B Schroder Street" -> "Schroder Street"
    // "06 Hantam Single"    -> "Hantam Single"
    // =====================================================
    // ADDRESS SEARCH FALLBACKS
    // =====================================================

    // Build our different search attempts
    const searchQueries = [
      // 1. Exact passenger address
      `${query}, Upington, South Africa`,
      `${query}, Upington`,

      // 2. Without house number
      `${queryWithoutHouseNumber}, Upington, South Africa`,
      `${queryWithoutHouseNumber}, Upington`,

      // 3. Afrikaans -> English road terminology
      `${translatedStreetQuery}, Upington, South Africa`,
      `${translatedStreetQuery}, Upington`,

      // 4. English -> Afrikaans road terminology
      `${afrikaansStreetQuery}, Upington, South Africa`,
      `${afrikaansStreetQuery}, Upington`,

      // 5. Street name only
      `${bareStreetQuery}, Upington, South Africa`,
      `${bareStreetQuery}, Upington`,

      // 6. Wider fallbacks
      `${query}, Northern Cape, South Africa`,
      query,
    ]
      .map((value) => value.trim())
      .filter(Boolean)
      .filter(
        (value, index, array) =>
          array.findIndex(
            (other) => other.toLowerCase() === value.toLowerCase(),
          ) === index,
      );
    const allOsmResults = [];

    for (const searchQuery of searchQueries) {
      try {
        console.log("OSM SEARCH:", searchQuery);

        const url =
          `https://nominatim.openstreetmap.org/search` +
          `?q=${encodeURIComponent(searchQuery)}` +
          `&format=jsonv2` +
          `&addressdetails=1` +
          `&namedetails=1` +
          `&limit=8` +
          `&countrycodes=za`;

        const response = await fetch(url, {
          headers: {
            "User-Agent": "RouteX/1.0",
            "Accept-Language": "en",
          },
        });

        if (response.status === 429) {
          console.log("Nominatim rate limited");

          break;
        }

        if (!response.ok) {
          console.log("Nominatim search failed:", response.status);

          continue;
        }

        const data = await response.json();

        for (const item of data) {
          const displayName = String(item.display_name || "");

          // We only want results relevant to Upington.
          if (!isRouteXRegionalCoordinate(item.lat, item.lon) || !displayName.toLowerCase().includes("upington")) {
            continue;
          }

          const duplicate = allOsmResults.some(
            (existing) =>
              String(existing.osm_type) === String(item.osm_type) &&
              String(existing.osm_id) === String(item.osm_id),
          );

          if (!duplicate) {
            allOsmResults.push(item);
          }
        }

        // Once we have enough useful results,
        // don't keep hitting Nominatim.
        if (allOsmResults.length >= 6) {
          break;
        }
      } catch (searchError) {
        console.error("OSM SEARCH ATTEMPT FAILED:", searchError.message);
      }
    }

    // =====================================================
    // 4. FORMAT RESULTS
    // =====================================================

    const results = [];

    for (const item of allOsmResults) {
      const address = item.address || {};
      const namedetails = item.namedetails || {};

      let areaName =
        address.suburb ||
        address.neighbourhood ||
        address.residential ||
        address.village ||
        address.quarter ||
        address.city_district ||
        address.town ||
        "";

      let normalizedArea = areaName;

      for (const knownArea of knownAreas) {
        if (
          String(item.display_name || "")
            .toLowerCase()
            .includes(knownArea.toLowerCase())
        ) {
          normalizedArea = knownArea;
          break;
        }
      }

      const fullAddress = String(item.display_name || "").toLowerCase();

      if (
        fullAddress.includes("extension 1") ||
        fullAddress.includes("extension 2")
      ) {
        normalizedArea = "Rosedale";
      }

      if (areaName === "Louisvale - Upington") {
        normalizedArea = "Louisvale";
      }

      // Upington business/POI results do not
      // always expose a suburb.
      if (!normalizedArea) {
        normalizedArea = "Upington Central";
      }

      const street = address.road || address.pedestrian || "";

      const houseNumber = address.house_number || "";

      const streetAddress =
        houseNumber && street ? `${houseNumber} ${street}` : street;

      // Prefer actual POI/business names.
      const placeName =
        namedetails.name ||
        namedetails["name:en"] ||
        address.shop ||
        address.amenity ||
        address.office ||
        address.tourism ||
        address.healthcare ||
        address.leisure ||
        item.name ||
        "";

      // For numbered address searches, prefer the actual
      // house number + street returned by OSM.
      // This prevents POI names such as schools from being
      // learned as fake residential addresses.

      const passengerEnteredHouseNumber = /^\s*\d+[A-Za-z]?\s+/.test(query);

      let shortAddress;

      if (passengerEnteredHouseNumber && streetAddress) {
        shortAddress = streetAddress;
      } else {
        shortAddress = placeName || streetAddress || query;
      }

      // If we had to fall back by removing the house number,
      // keep the customer's original typed address.
      // Example:
      // Search coordinates using "Schroder Street"
      // Display/save "11B Schroder Street"
      // If RouteX had to use either:
      // - a house-number fallback, or
      // - an Afrikaans/English street-name fallback,
      // keep the passenger's original typed address.
      //
      // Example:
      // Passenger types: "06 Hantam Singel"
      // Coordinates found using: "Hantam Crescent"
      // Address saved/displayed: "06 Hantam Singel"

      if (
        queryWithoutHouseNumber !== query ||
        translatedStreetQuery.toLowerCase() !==
          queryWithoutHouseNumber.toLowerCase()
      ) {
        shortAddress = query;
      }

      // If Nominatim doesn't expose item.name,
      // display_name's first section is often`
      // the POI/business name.
      if (!passengerEnteredHouseNumber && !placeName && item.display_name) {
        const firstPart = item.display_name.split(",")[0].trim();

        if (firstPart) {
          shortAddress = firstPart;
        }
      }

      const lat = Number(item.lat);
      const lng = Number(item.lon);

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        continue;
      }

      const result = {
        address: shortAddress,
        full_address: item.display_name || shortAddress,
        area_name: normalizedArea,
        place_type: item.type || item.category || null,
        lat,
        lng,
        source: "osm",
      };

      results.push(result);

      // ===================================================
      // 5. CACHE RESULT IN ROUTEX DATABASE
      // ===================================================

      try {
        await pool.query(
          `
          INSERT INTO public.addresses (
            address,
            full_address,
            area_name,
            latitude,
            longitude,
            place_type
          )
          VALUES (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6
          )
          ON CONFLICT DO NOTHING
          `,
          [
            result.address,
            result.full_address,
            result.area_name,
            result.lat,
            result.lng,
            result.place_type,
          ],
        );
      } catch (saveError) {
        console.error("FAILED TO CACHE ADDRESS:", saveError.message);
      }
    }

    console.log("ADDRESS SEARCH RESULTS:", query, results.length);

    return res.json(results.slice(0, 10));
  } catch (error) {
    console.error("ADDRESS SEARCH ERROR:", error);

    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/addresses/reverse", async (req, res) => {
  try {
    const { lat, lng } = req.query;

    if (!lat || !lng) {
      return res.status(400).json({
        error: "Latitude and longitude are required",
      });
    }

    const apiKey = process.env.GEOAPIFY_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "Geoapify API key is not configured",
      });
    }

    const url =
      `https://api.geoapify.com/v1/geocode/reverse` +
      `?lat=${encodeURIComponent(lat)}` +
      `&lon=${encodeURIComponent(lng)}` +
      `&apiKey=${apiKey}`;

    const response = await fetch(url);
    const data = await response.json();

    if (!response.ok) {
      console.error("GEOAPIFY REVERSE ERROR:", data);

      return res.status(502).json({
        error: "Could not resolve pickup address",
      });
    }

    const feature = data?.features?.[0];
    const properties = feature?.properties;

    if (!properties) {
      return res.json({
        address: "Current Location",
        area_name: null,
      });
    }

    const address =
      properties.formatted || properties.address_line1 || "Current Location";

    const areaName =
      properties.suburb || properties.district || properties.city || null;

    res.json({
      address,
      area_name: areaName,
      lat: Number(lat),
      lng: Number(lng),
    });
  } catch (error) {
    console.error("REVERSE ADDRESS ERROR:", error);

    res.status(500).json({
      error: "Could not resolve pickup address",
    });
  }
});
app.get("/dashboard", async (req, res) => {
  try {
    const passengerCount = await pool.query("SELECT COUNT(*) FROM passengers");

    const vehicleCount = await pool.query("SELECT COUNT(*) FROM vehicles");

    const driverCount = await pool.query("SELECT COUNT(*) FROM drivers");

    const tripCount = await pool.query("SELECT COUNT(*) FROM trips");

    res.json({
      passengers: passengerCount.rows[0].count,
      vehicles: vehicleCount.rows[0].count,
      drivers: driverCount.rows[0].count,
      trips: tripCount.rows[0].count,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/summary", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          t.id,
          t.route_name,
          d.full_name AS driver_name,
          v.registration,
          v.capacity,
          COUNT(tb.id) AS passengers_assigned,
          v.capacity - COUNT(tb.id) AS seats_available
      FROM trips t
      JOIN drivers d
          ON t.driver_id = d.id
      JOIN vehicles v
          ON t.vehicle_id = v.id
      LEFT JOIN trip_bookings tb
          ON tb.trip_id = t.id
      WHERE t.id = $1
      GROUP BY
          t.id,
          t.route_name,
          d.full_name,
          v.registration,
          v.capacity
      `,
      [tripId],
    );

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/status", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          t.id,
          t.route_name,
          v.capacity,
          COUNT(tb.id) AS passengers_assigned,
          CASE
            WHEN COUNT(tb.id) >= v.capacity
            THEN 'FULL'
            ELSE 'OPEN'
          END AS trip_status
      FROM trips t
      JOIN vehicles v
          ON t.vehicle_id = v.id
      LEFT JOIN trip_bookings tb
          ON tb.trip_id = t.id
      WHERE t.id = $1
      GROUP BY
          t.id,
          t.route_name,
          v.capacity
      `,
      [tripId],
    );

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trip-capacity", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
          t.id,
          t.route_name,
          v.registration,
          v.capacity,
          COUNT(tb.id) AS passengers_assigned,
          v.capacity - COUNT(tb.id) AS seats_available
      FROM trips t
      JOIN vehicles v
          ON t.vehicle_id = v.id
      LEFT JOIN trip_bookings tb
          ON tb.trip_id = t.id
      GROUP BY
          t.id,
          t.route_name,
          v.registration,
          v.capacity
      ORDER BY t.id
    `);

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
    t.id,
    t.route_name,
    t.status,
    d.full_name AS driver_name,
    v.registration,
    v.capacity,
    COUNT(tb.id) AS passengers_assigned
      FROM trips t
      JOIN drivers d
          ON t.driver_id = d.id
      JOIN vehicles v
          ON t.vehicle_id = v.id
      LEFT JOIN trip_bookings tb
          ON tb.trip_id = t.id
      GROUP BY
          t.id,
          t.route_name,
          t.status,
          d.full_name,
          v.registration,
          v.capacity
      ORDER BY t.id
    `);

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/passengers", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          p.id,
          p.full_name,
          p.phone,
          p.pickup_town,
          p.dropoff_town
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      WHERE tb.trip_id = $1
      ORDER BY p.full_name
      `,
      [tripId],
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/pickup-order", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          p.full_name,
          p.pickup_town,
          p.dropoff_town,
          pickup.route_position
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      JOIN town_order pickup
          ON p.pickup_town = pickup.town_name
      WHERE tb.trip_id = $1
      ORDER BY pickup.route_position
      `,
      [tripId],
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/pickup-stops", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
  SELECT
      p.pickup_town,
      COUNT(*) AS passenger_count,
      t.route_position
  FROM trip_bookings tb
  JOIN passengers p
      ON tb.passenger_id = p.id
  JOIN town_order t
      ON p.pickup_town = t.town_name
  WHERE tb.trip_id = $1
  GROUP BY
      p.pickup_town,
      t.route_position
  ORDER BY
      t.route_position
  `,
      [tripId],
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/dropoff-stops", async (req, res) => {
  try {
    const tripId = req.params.id;

    const result = await pool.query(
      `
      SELECT
          p.dropoff_town,
          COUNT(*) AS passenger_count,
          t.route_position
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      JOIN town_order t
          ON p.dropoff_town = t.town_name
      WHERE tb.trip_id = $1
      GROUP BY
          p.dropoff_town,
          t.route_position
      ORDER BY
          t.route_position
      `,
      [tripId],
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trips/:id/driver-manifest", async (req, res) => {
  try {
    const tripId = req.params.id;
    const tripInfo = await pool.query(
      `
  SELECT
      t.id,
      t.route_name,
      t.status,
      d.full_name AS driver_name,
      v.registration,
      v.capacity
  FROM trips t
  JOIN drivers d
      ON t.driver_id = d.id
  JOIN vehicles v
      ON t.vehicle_id = v.id
  WHERE t.id = $1
  `,
      [tripId],
    );

    const pickupStops = await pool.query(
      `
      SELECT
          p.pickup_town,
          COUNT(*) AS passenger_count,
          t.route_position
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      JOIN town_order t
          ON p.pickup_town = t.town_name
      WHERE tb.trip_id = $1
      GROUP BY
          p.pickup_town,
          t.route_position
      ORDER BY
          t.route_position
      `,
      [tripId],
    );

    const dropoffStops = await pool.query(
      `
      SELECT
          p.dropoff_town,
          COUNT(*) AS passenger_count,
          t.route_position
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      JOIN town_order t
          ON p.dropoff_town = t.town_name
      WHERE tb.trip_id = $1
      GROUP BY
          p.dropoff_town,
          t.route_position
      ORDER BY
          t.route_position
      `,
      [tripId],
    );

    res.json({
      trip: tripInfo.rows[0],
      pickup_stops: pickupStops.rows,
      dropoff_stops: dropoffStops.rows,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/available-vehicles", async (req, res) => {
  try {
    const result = await pool.query(
      `
      SELECT *
      FROM vehicles
      WHERE status = 'Available'
      ORDER BY id
      `,
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.get("/trip-bookings", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
          tb.id,
          p.full_name,
          t.id AS trip_id,
          t.route_name
      FROM trip_bookings tb
      JOIN passengers p
          ON tb.passenger_id = p.id
      JOIN trips t
          ON tb.trip_id = t.id
      ORDER BY tb.id
    `);

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.post("/trips/:id/depart", async (req, res) => {
  try {
    const tripId = req.params.id;

    await pool.query(
      `
      UPDATE trips
      SET status = 'IN_TRANSIT'
      WHERE id = $1
      `,
      [tripId],
    );

    res.json({
      message: "Trip departed",
      trip_id: tripId,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.post("/trips/:id/complete", async (req, res) => {
  try {
    const tripId = req.params.id;

    const tripResult = await pool.query(
      `
      SELECT
          vehicle_id,
          driver_id
      FROM trips
      WHERE id = $1
      `,
      [tripId],
    );

    const vehicleId = tripResult.rows[0].vehicle_id;
    const driverId = tripResult.rows[0].driver_id;

    await pool.query(
      `
      UPDATE trips
      SET status = 'COMPLETED'
      WHERE id = $1
      `,
      [tripId],
    );

    await pool.query(
      `
      UPDATE vehicles
      SET status = 'Available'
      WHERE id = $1
      `,
      [vehicleId],
    );

    await pool.query(
      `
      UPDATE drivers
      SET status = 'Available'
      WHERE id = $1
      `,
      [driverId],
    );

    res.json({
      message: "Trip completed",
      trip_id: tripId,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const result = await pool.query(
      `
      SELECT *
      FROM users
      WHERE email = $1
      AND password = $2
      `,
      [email, password],
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        message: "Invalid email or password",
      });
    }

    res.json({
      message: "Login successful",
      user: {
        id: result.rows[0].id,
        full_name: result.rows[0].full_name,
        email: result.rows[0].email,
        role: result.rows[0].role,
      },
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/revenue-summary", async (req, res) => {
  try {
    const totalRevenue = await pool.query(`
      SELECT
        COALESCE(SUM(fare), 0) AS revenue
      FROM passengers
      WHERE payment_status = 'Paid'
    `);

    const outstandingPayments = await pool.query(`
      SELECT
        COALESCE(SUM(fare), 0) AS outstanding
      FROM passengers
      WHERE payment_status = 'Pending'
    `);

    res.json({
      revenue: totalRevenue.rows[0].revenue,
      outstanding: outstandingPayments.rows[0].outstanding,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.post("/passengers/:id/pay", async (req, res) => {
  try {
    const passengerId = req.params.id;

    await pool.query(
      `
      UPDATE passengers
      SET payment_status = 'Paid'
      WHERE id = $1
      `,
      [passengerId],
    );

    res.json({
      message: "Payment recorded",
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/trip-requests", authenticateDriver, async (req, res) => {
  try {
    // Expire overdue waiting requests before drivers receive the queue.
    await pool.query(`
      UPDATE trip_bookings
      SET
        booking_status = 'Expired',
        trip_status = 'Expired'
      WHERE booking_status = 'Waiting'
        AND expires_at IS NOT NULL
        AND expires_at <= NOW()
    `);

    const result = await pool.query(`
  SELECT
      tb.id,
COALESCE(
    (
        SELECT jsonb_agg(
            jsonb_build_object(
                'stop_order', bs.stop_order,
                'address', bs.stop_address,
                'area', bs.stop_area,
                'lat', bs.latitude,
                'lng', bs.longitude,
                'arrived_at', bs.arrived_at,
                'departed_at', bs.departed_at
            )
            ORDER BY bs.stop_order
        )
        FROM public.routex_booking_stops bs
        WHERE bs.booking_id = tb.id
    ),
    '[]'::jsonb
) AS intermediate_stops,

      tb.passenger_id,
      tb.trip_id,
      tb.fare_amount,
      tb.ride_type,
      tb.pickup_allowance_max,
      tb.passenger_count,
      tb.ride_category,
      tb.discount_amount,
      tb.passenger_amount,
      tb.promo_code,
      p.full_name,
      p.phone,
      p.profile_image AS passenger_profile_image,
      tb.pickup_address,
      tb.dropoff_address,
      tb.pickup_lat,
      tb.pickup_lng,
      tb.destination_lat,
      tb.destination_lng,
      tb.travel_date,
      tb.trip_status,
      tb.expires_at
  FROM trip_bookings tb
  JOIN passengers p
      ON tb.passenger_id = p.id
 WHERE tb.booking_status = 'Waiting'
AND tb.assigned_driver_id IS NULL
AND tb.ride_type = 'now'
AND NOT EXISTS (
    SELECT 1 FROM public.routex_ride_cancellations rc
    WHERE rc.booking_id = tb.id
      AND rc.driver_id = $1
      AND rc.cancelled_by = 'driver'
)
AND EXISTS (
    SELECT 1
    FROM drivers eligible_driver
    WHERE eligible_driver.id = $1
      AND eligible_driver.status = 'Available'
      AND eligible_driver.is_online = true
      AND (
        (
          tb.passenger_count IS NULL
          AND tb.ride_category = 'normal'
        )
        OR (
          eligible_driver.passenger_capacity >= tb.passenger_count
          AND (
            (tb.ride_category = 'normal'
              AND tb.passenger_count BETWEEN 1 AND 4)
            OR
            (tb.ride_category = 'xl'
              AND tb.passenger_count BETWEEN 5 AND 6
              AND eligible_driver.xl_approved = true)
          )
        )
      )
      AND eligible_driver.last_online_at > NOW() - INTERVAL '30 minutes'
)
AND (tb.expires_at IS NULL OR tb.expires_at > NOW())
  ORDER BY tb.id DESC
`, [req.authenticatedDriverId]);
    res.json(await routeXEnrichDriverBookings(req.authenticatedDriverId, result.rows));
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.post("/trip-requests/:id/accept", authenticateDriver, async (req, res) => {
  const client = await pool.connect();

  try {
    const bookingId = req.params.id;
    const { driverId } = req.body;
    if (String(driverId) !== req.authenticatedDriverId) {
  return res.status(403).json({
    error: "You are not authorized to accept rides for another driver.",
  });
}

    if (!driverId) {
      return res.status(400).json({
        error: "Driver ID is required.",
      });
    }

    await client.query("BEGIN");

    // Lock this driver to prevent simultaneous acceptances.
    const driverResult = await client.query(
      `
      SELECT id
      FROM drivers
      WHERE id = $1
        AND status = 'Available'
        AND is_online = true AND last_online_at > NOW() - INTERVAL '30 minutes'
      FOR UPDATE
      `,
      [driverId],
    );

    if (driverResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "You are not available to accept another ride.",
      });
    }

    const activeAssignment = await client.query(`
      SELECT 1 FROM public.package_deliveries
      WHERE driver_id = $1
        AND status IN ('accepted', 'collected', 'in_transit')
      LIMIT 1
    `, [driverId]);

    if (activeAssignment.rows.length > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "Complete your active ride or delivery first.",
      });
    }

    // Expire an outdated waiting request.
    await client.query(
      `
      UPDATE trip_bookings
      SET booking_status = 'Expired',
          trip_status = 'Expired'
      WHERE id = $1
        AND booking_status = 'Waiting'
        AND expires_at IS NOT NULL
        AND expires_at <= NOW()
      `,
      [bookingId],
    );

    const routeStops = await client.query(`
      SELECT stop_order, stop_address AS address
      FROM public.routex_booking_stops
      WHERE booking_id = $1
      ORDER BY stop_order
    `, [bookingId]);

    if (routeStops.rowCount > 0) {
      const expected = routeStops.rows.map(s => ({
        stop_order: Number(s.stop_order),
        address: s.address
      }));

      const acknowledged = req.body?.acknowledged_stops;

      const matches = Array.isArray(acknowledged) &&
        acknowledged.length === expected.length &&
        expected.every((s, i) =>
          acknowledged[i]?.stop_order === s.stop_order &&
          acknowledged[i]?.address === s.address
        );

      if (!matches) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "Review and confirm all intermediate stops before accepting. Refresh your RouteX app if necessary.",
          code: "route_acknowledgement_required"
        });
      }
    }

    const pickupAllowanceBooking = await client.query(`
      SELECT *
      FROM public.trip_bookings
      WHERE id = $1
        AND booking_status = 'Waiting'
        AND assigned_driver_id IS NULL
      FOR UPDATE
    `, [bookingId]);

    if (!pickupAllowanceBooking.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This booking is no longer available."
      });
    }

    const allowanceBooking = pickupAllowanceBooking.rows[0];
    const scheduleStops = await client.query('SELECT latitude AS lat, longitude AS lng FROM public.routex_booking_stops WHERE booking_id=$1 ORDER BY stop_order',[bookingId]);
    if (await routeXDriverScheduleConflict(client, driverId, {...allowanceBooking, intermediate_stops:scheduleStops.rows})) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'This ride conflicts with your existing booking.'});
    }

    const approvedMax =
      Number(allowanceBooking.pickup_allowance_max || 0);

    let acceptedPickupAllowance = 0;
    let acceptedPickupEta = null;
    let acceptedPickupDistance = null;

    if (
      routeXPickupAllowanceEnabled() &&
      allowanceBooking.ride_type === "now" &&
      approvedMax > 0
    ) {
      const driverLocation = await client.query(`
        SELECT current_lat, current_lng, location_updated_at
        FROM public.drivers
        WHERE id = $1
      `, [driverId]);

      const estimate = await getRouteXDriverPickupEstimate(
        driverLocation.rows[0],
        allowanceBooking.pickup_lat,
        allowanceBooking.pickup_lng
      );

      if (!estimate) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          code: "pickup_estimate_unavailable",
          error: "Please refresh your GPS location and try again."
        });
      }

      if (estimate.pickup_allowance > approvedMax) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          code: "pickup_allowance_exceeds_maximum",
          error: "Your pickup allowance exceeds the passenger's approved maximum."
        });
      }

      if (
        req.body.accepted_pickup_allowance !==
        estimate.pickup_allowance
      ) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          code: "pickup_allowance_confirmation_required",
          ...estimate,
          error: "Please review the updated pickup allowance."
        });
      }

      acceptedPickupAllowance = estimate.pickup_allowance;
      acceptedPickupEta = estimate.pickup_eta_minutes;
      acceptedPickupDistance = estimate.pickup_distance_km;
    }

// Only one driver can claim a waiting booking.
    const result = await client.query(
      `
      UPDATE trip_bookings
      SET booking_status = 'Accepted',
          trip_status = 'Accepted',
          assigned_driver_id = $2,
          fare_before_pickup_allowance = CASE
            WHEN $4::integer IS NOT NULL
              THEN COALESCE(fare_before_pickup_allowance, fare_amount)
            ELSE fare_before_pickup_allowance
          END,
          fare_amount = CASE
            WHEN $4::integer IS NOT NULL
              THEN COALESCE(fare_before_pickup_allowance, fare_amount)
                   + $3::numeric
            ELSE fare_amount
          END,
          passenger_amount = CASE
            WHEN $4::integer IS NOT NULL
              THEN GREATEST(
                0,
                COALESCE(fare_before_pickup_allowance, fare_amount)
                - COALESCE(discount_amount, 0)
              ) + $3::numeric
            ELSE passenger_amount
          END,
          pickup_allowance = $3,
          pickup_eta_minutes = $4,
          pickup_distance_km = $5,
          pickup_allowance_locked_at =
            CASE WHEN $4::integer IS NOT NULL
              THEN NOW() ELSE NULL END
      WHERE id = $1
        AND booking_status = 'Waiting'
        AND assigned_driver_id IS NULL
        AND EXISTS (
          SELECT 1 FROM drivers capacity_driver
          WHERE capacity_driver.id = $2
            AND (
              (
                trip_bookings.passenger_count IS NULL
                AND trip_bookings.ride_category = 'normal'
              )
              OR (
                capacity_driver.passenger_capacity >=
                  trip_bookings.passenger_count
                AND (
                  (trip_bookings.ride_category = 'normal'
                    AND trip_bookings.passenger_count BETWEEN 1 AND 4)
                  OR
                  (trip_bookings.ride_category = 'xl'
                    AND trip_bookings.passenger_count BETWEEN 5 AND 6
                    AND capacity_driver.xl_approved = true)
                )
              )
            )
        )
        AND NOT EXISTS (
            SELECT 1 FROM public.routex_ride_cancellations rc
            WHERE rc.booking_id = trip_bookings.id
              AND rc.driver_id = $2
              AND rc.cancelled_by = 'driver'
        )
        AND (expires_at IS NULL OR expires_at > NOW())
      RETURNING *
      `,
      [
        bookingId,
        driverId,
        acceptedPickupAllowance,
        acceptedPickupEta,
        acceptedPickupDistance
      ],
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This trip is no longer available.",
      });
    }

    const booking = result.rows[0];

    await client.query(
      `
      UPDATE drivers
      SET status = CASE WHEN $2 THEN status ELSE 'Busy' END,
          is_online = true
      WHERE id = $1
      `,
      [driverId, booking.ride_type === 'scheduled'],
    );

    await client.query(
      `
      INSERT INTO notifications
        (recipient_type, recipient_id, title, message)
      VALUES ($1, $2, $3, $4)
      `,
      [
        "passenger",
        booking.passenger_id,
        "Driver Assigned",
        "Your driver is on the way to collect you.",
      ],
    );

    await client.query("COMMIT");

    void sendAccountPush({
      role: "passenger",
      accountId: booking.passenger_id,
      title: "RouteX - Ride accepted",
      body: "Your driver has accepted your ride.",
      type: "ride_accepted",
      entityId: booking.id
    }).catch(() => {});

    console.log(`DRIVER ${driverId} STATUS -> BUSY`);

    return res.json({
      message: "Trip accepted",
      booking,
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("ACCEPT ROLLBACK ERROR:", rollbackError);
    }

    console.error("ACCEPT TRIP ERROR:", error);

    return res.status(500).json({
      error: "Could not accept trip. Please try again.",
    });
  } finally {
    client.release();
  }
});

app.get("/notifications/:userId", authenticatePackagePassenger, async (req, res) => {
  try {
    const userId = req.authenticatedPassengerId; if (Number(req.params.userId) !== userId) return res.status(403).json({ error: "Access denied." });

    const result = await pool.query(
      `
      SELECT *
        FROM notifications
        WHERE recipient_type = 'passenger'
        AND recipient_id = $1
        ORDER BY created_at DESC
      `,
      [userId],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("NOTIFICATIONS ERROR:", error);
    res.status(500).json({
      error: "Failed to load notifications",
    });
  }
});

app.get("/driver/cancellation-notifications", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, title, message, created_at
      FROM public.notifications
      WHERE recipient_type = 'driver'
        AND recipient_id = $1
        AND title = 'Ride Cancelled'
        AND COALESCE(is_read, false) = false
      ORDER BY id ASC
      LIMIT 20
    `, [req.authenticatedDriverId]);

    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({
      error: "Unable to load notifications."
    });
  }
});

app.patch("/driver/cancellation-notifications/:id/read", authenticateDriver, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "Invalid notification."
    });
  }

  try {
    const result = await pool.query(`
      UPDATE public.notifications
      SET is_read = true
      WHERE id = $1
        AND recipient_type = 'driver'
        AND recipient_id = $2
        AND title = 'Ride Cancelled'
      RETURNING id
    `, [id, req.authenticatedDriverId]);

    if (!result.rowCount) {
      return res.status(404).json({
        error: "Notification not found."
      });
    }

    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({
      error: "Unable to update notification."
    });
  }
});

app.get("/passenger/cancellation-notifications", authenticatePackagePassenger, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, title, message, created_at
      FROM public.notifications
      WHERE recipient_type = 'passenger'
        AND recipient_id = $1
        AND title = 'Ride Cancelled'
        AND COALESCE(is_read, false) = false
      ORDER BY id ASC
      LIMIT 20
    `, [req.authenticatedPassengerId]);

    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({
      error: "Unable to load notifications."
    });
  }
});

app.patch("/passenger/cancellation-notifications/:id/read", authenticatePackagePassenger, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "Invalid notification."
    });
  }

  try {
    const result = await pool.query(`
      UPDATE public.notifications
      SET is_read = true
      WHERE id = $1
        AND recipient_type = 'passenger'
        AND recipient_id = $2
        AND title = 'Ride Cancelled'
      RETURNING id
    `, [id, req.authenticatedPassengerId]);

    if (!result.rowCount) {
      return res.status(404).json({
        error: "Notification not found."
      });
    }

    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({
      error: "Unable to update notification."
    });
  }
});

async function cancelAcceptedRouteXRide(req, res, actor) {
  const bookingId = Number(req.params.id);
  const actorId = Number(actor === "passenger"
    ? req.authenticatedPassengerId
    : req.authenticatedDriverId);

  const reason = typeof req.body?.reason === "string"
    ? req.body.reason.trim() : "";

  if (!Number.isSafeInteger(bookingId) || bookingId <= 0 ||
      !Number.isSafeInteger(actorId) || actorId <= 0 ||
      !reason || reason.length > 500) {
    return res.status(400).json({
      error: "A valid booking and cancellation reason are required."
    });
  }

  const ownerColumn = actor === "passenger"
    ? "passenger_id" : "assigned_driver_id";

  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const initial = await client.query(`
      SELECT id, passenger_id, assigned_driver_id
      FROM public.trip_bookings
      WHERE id = $1 AND ${ownerColumn} = $2
        AND trip_status = 'Accepted'
        AND booking_status = 'Accepted'
        AND assigned_driver_id IS NOT NULL
    `, [bookingId, actorId]);

    if (!initial.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This ride cannot be cancelled."
      });
    }

    const first = initial.rows[0];

    await client.query(
      "SELECT pg_advisory_xact_lock($1)",
      [first.passenger_id]
    );

    const driverLock = await client.query(`
      SELECT id FROM public.drivers
      WHERE id = $1 FOR UPDATE
    `, [first.assigned_driver_id]);

    if (!driverLock.rowCount) {
      throw new Error("Assigned driver not found.");
    }

    const locked = await client.query(`
      SELECT *,
        (ride_type = 'now' OR
         (ride_type = 'scheduled'
          AND scheduled_pickup_at > NOW())) AS can_requeue,
        (ride_type = 'scheduled'
          AND matching_opens_at > NOW()) AS matching_not_open
      FROM public.trip_bookings
      WHERE id = $1 AND ${ownerColumn} = $2
        AND assigned_driver_id = $3
        AND trip_status = 'Accepted'
        AND booking_status = 'Accepted'
        AND started_at IS NULL
        AND completed_at IS NULL
      FOR UPDATE
    `, [bookingId, actorId, first.assigned_driver_id]);

    if (!locked.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "The ride has already started or changed."
      });
    }

    const ride = locked.rows[0];
    const safetyConcern = actor === "driver" &&
      req.body?.safety_concern === true;

    const requeue = actor === "driver" &&
      ride.can_requeue === true &&
      !safetyConcern;

    const replacementStatus =
      ride.matching_not_open === true ? "Scheduled" : "Waiting";

    await client.query(`
      INSERT INTO public.routex_ride_cancellations
        (booking_id, passenger_id, driver_id,
         cancelled_by, reason, previous_status,
         fare_amount, driver_arrived, outcome)
      VALUES ($1,$2,$3,$4,$5,'Accepted',$6,$7,$8)
    `, [
      bookingId,
      ride.passenger_id,
      ride.assigned_driver_id,
      actor,
      safetyConcern ? ("[SAFETY] " + reason).slice(0, 500) : reason,
      ride.fare_amount,
      Boolean(ride.driver_arrived_at),
      requeue ? "requeued" : "cancelled"
    ]);

    let result;

    if (requeue) {
      result = await client.query(`
        UPDATE public.trip_bookings
        SET booking_status = $2,
            trip_status = $2,
            assigned_driver_id = NULL,
            fare_amount = CASE
              WHEN pickup_allowance_locked_at IS NOT NULL
                THEN fare_before_pickup_allowance
              ELSE fare_amount
            END,
            passenger_amount = CASE
              WHEN pickup_allowance_locked_at IS NOT NULL
                THEN GREATEST(
                  0,
                  fare_before_pickup_allowance -
                  COALESCE(discount_amount, 0)
                )
              ELSE passenger_amount
            END,
            pickup_allowance = 0,
            pickup_eta_minutes = NULL,
            pickup_distance_km = NULL,
            pickup_allowance_locked_at = NULL,
            accepted_at = NULL,
            arrived_at = NULL,
            driver_arrived_at = NULL,
            passenger_coming_at = NULL,
            expires_at = CASE
              WHEN ride_type = 'scheduled'
                THEN scheduled_pickup_at
              ELSE NOW() + INTERVAL '10 minutes'
            END
        WHERE id = $1
        RETURNING *
      `, [bookingId, replacementStatus]);
    } else {
      result = await client.query(`
        UPDATE public.trip_bookings
        SET booking_status = 'Cancelled',
            trip_status = 'Cancelled',
            expires_at = NULL
        WHERE id = $1
        RETURNING *
      `, [bookingId]);
    }

    if (!requeue) {
      await client.query(`
        UPDATE public.routex_fare_requests
        SET status = 'cancelled',
            updated_at = NOW()
        WHERE booking_id = $1
          AND status = 'confirmed'
      `, [bookingId]);
    }

    await client.query(`
      UPDATE public.drivers d
      SET status = CASE
        WHEN d.is_online = true THEN 'Available'
        ELSE 'Offline'
      END
      WHERE d.id = $1
        AND NOT EXISTS (
          SELECT 1 FROM public.trip_bookings tb
          WHERE tb.assigned_driver_id = d.id
            AND tb.trip_status IN ('Accepted','In Progress')
            AND (tb.trip_status = 'In Progress' OR tb.ride_type IS DISTINCT FROM 'scheduled' OR tb.scheduled_pickup_at IS NULL OR tb.scheduled_pickup_at <= NOW())
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.package_deliveries pd
          WHERE pd.driver_id = d.id
            AND pd.status IN ('accepted','collected','in_transit')
        )
    `, [ride.assigned_driver_id]);

    const recipientType = actor === "passenger"
      ? "driver" : "passenger";

    const recipientId = actor === "passenger"
      ? ride.assigned_driver_id : ride.passenger_id;

    const message = actor === "passenger"
      ? `Passenger cancelled booking BK-${String(bookingId).padStart(4, "0")}.\n\nCancellation reason: ${reason}`
      : requeue
        ? `Your driver cancelled booking BK-${bookingId}. RouteX is looking for another driver.\n\nCancellation reason: ${reason}`
        : `Your driver cancelled booking BK-${bookingId}. Please contact RouteX if you need assistance.\n\nCancellation reason: ${reason}`;

    await client.query(`
      INSERT INTO public.notifications
        (recipient_type, recipient_id, title, message)
      VALUES ($1,$2,$3,$4)
    `, [
      recipientType,
      recipientId,
      "Ride Cancelled",
      message
    ]);

    await client.query("COMMIT");

    void sendAccountPush({
      role: recipientType,
      accountId: recipientId,
      title: "RouteX - Ride update",
      body: "Your ride has been cancelled or returned to matching. Open RouteX for details.",
      type: "ride_cancelled",
      entityId: bookingId
    }).catch(() => {});

    if (requeue) {
      void notifyEligibleDriversOfBooking(bookingId);
    }

    return res.json({
      message: requeue
        ? "Ride returned to matching."
        : "Ride cancelled.",
      outcome: requeue ? "requeued" : "cancelled",
      booking: result.rows[0]
    });

  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch (_) {}
    }

    console.error("ACCEPTED RIDE CANCELLATION ERROR:", error);
    return res.status(500).json({
      error: "Unable to cancel this ride."
    });
  } finally {
    if (client) client.release();
  }
}

app.patch(
  "/bookings/:id/cancel-accepted",
  authenticatePackagePassenger,
  (req, res) => cancelAcceptedRouteXRide(req, res, "passenger")
);

app.patch(
  "/trip-requests/:id/cancel",
  authenticateDriver,
  (req, res) => cancelAcceptedRouteXRide(req, res, "driver")
);

app.post("/trip-requests/:id/start", authenticateDriver, async (req, res) => {
  const client = await pool.connect();
  try {
    const bookingId = req.params.id;
    const { driverId } = req.body;
if (String(driverId) !== req.authenticatedDriverId) {
  return res.status(403).json({
    error: "You are not authorized to start rides for another driver.",
  });
}

    if (!driverId) {
      return res.status(400).json({
        error: "Driver ID is required.",
      });
    }

    await client.query('BEGIN');
    await client.query('SELECT id FROM drivers WHERE id=$1 FOR UPDATE',[driverId]);
    const conflict = await client.query(`SELECT 1 FROM trip_bookings WHERE assigned_driver_id=$1 AND id<>$2 AND (trip_status='In Progress' OR (trip_status='Accepted' AND (ride_type IS DISTINCT FROM 'scheduled' OR scheduled_pickup_at IS NULL OR scheduled_pickup_at<=NOW()))) UNION ALL SELECT 1 FROM public.package_deliveries WHERE driver_id=$1 AND status IN ('accepted','collected','in_transit') LIMIT 1`,[driverId,bookingId]);
    if (conflict.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({error:'Complete your active ride or delivery first.'}); }
    const result = await client.query(
      `
        UPDATE trip_bookings
        SET
          booking_status = 'In Progress',
          trip_status = 'In Progress',
          assigned_driver_id = assigned_driver_id,
          started_at = NOW()
        WHERE id = $1
          AND trip_status = 'Accepted'
          AND assigned_driver_id = $2
        RETURNING *
        `,
      [bookingId, driverId],
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This ride cannot be started by this driver.",
      });
    }

    await client.query("UPDATE drivers SET status='Busy' WHERE id=$1",[driverId]);
    await client.query("COMMIT");
    res.json({
      message: "Trip started",
      booking: result.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("START RIDE ERROR:", error);

    res.status(500).json({
      error: error.message,
    });
  } finally { client.release(); }
});
app.patch(
  "/trip-requests/:id/stops/:order/progress",
  authenticateDriver,
  async (req, res) => {
    const bookingId = Number(req.params.id);
    const order = Number(req.params.order);
    const action = req.body?.action;

    if (
      !Number.isSafeInteger(bookingId) ||
      bookingId <= 0 ||
      !Number.isInteger(order) ||
      order < 1 ||
      order > 3 ||
      !["arrive", "depart"].includes(action)
    ) {
      return res.status(400).json({
        error: "Invalid stop or action."
      });
    }

    let client;

    try {
      client = await pool.connect();
      await client.query("BEGIN");

      const booking = await client.query(`
        SELECT id, trip_status, booking_status
        FROM public.trip_bookings
        WHERE id = $1
          AND assigned_driver_id = $2
        FOR UPDATE
      `, [bookingId, req.authenticatedDriverId]);

      if (!booking.rowCount) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          error: "Ride not found."
        });
      }

      if (
        booking.rows[0].trip_status !== "In Progress" ||
        booking.rows[0].booking_status !== "In Progress"
      ) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "Start the ride before visiting stops."
        });
      }

      const result = await client.query(`
        SELECT *
        FROM public.routex_booking_stops
        WHERE booking_id = $1
        ORDER BY stop_order
        FOR UPDATE
      `, [bookingId]);

      const stops = result.rows;
      const current = stops.find(
        stop => Number(stop.stop_order) === order
      );

      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          error: "Stop not found."
        });
      }

      // Repeated requests must not change recorded timestamps.
      if (
        (action === "arrive" && current.arrived_at) ||
        (action === "depart" && current.departed_at)
      ) {
        await client.query("COMMIT");
        return res.json({
          success: true,
          stops
        });
      }

      const next = stops.find(stop => !stop.departed_at);

      if (!next || Number(next.stop_order) !== order) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "Complete the previous stop first."
        });
      }

      if (action === "depart" && !current.arrived_at) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "Mark your arrival before continuing."
        });
      }

      if (action === "arrive") {
        await client.query(`
          UPDATE public.routex_booking_stops
          SET arrived_at = NOW()
          WHERE id = $1
            AND arrived_at IS NULL
        `, [current.id]);
      } else {
        await client.query(`
          UPDATE public.routex_booking_stops
          SET departed_at = NOW()
          WHERE id = $1
            AND arrived_at IS NOT NULL
            AND departed_at IS NULL
        `, [current.id]);
      }

      const updated = await client.query(`
        SELECT *
        FROM public.routex_booking_stops
        WHERE booking_id = $1
        ORDER BY stop_order
      `, [bookingId]);

      await client.query("COMMIT");

      return res.json({
        success: true,
        stops: updated.rows
      });

    } catch (error) {
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch (_) {}
      }

      console.error("MULTI-STOP PROGRESS:", error.code);

      return res.status(500).json({
        error: "Unable to update stop progress."
      });

    } finally {
      if (client) client.release();
    }
  }
);


app.post("/trip-requests/:id/complete", authenticateDriver, async (req, res) => {
  const client = await pool.connect();

  try {
    const bookingId = req.params.id;
    const { driverId } = req.body;
    if (String(driverId) !== req.authenticatedDriverId) {
  return res.status(403).json({
    error: "You are not authorized to complete rides for another driver.",
  });
}

    if (!driverId) {
      return res.status(400).json({
        error: "Driver ID is required.",
      });
    }

    await client.query("BEGIN");

    // Find the assigned driver without changing the booking yet.
    const bookingResult = await client.query(
      `
      SELECT id, assigned_driver_id
      FROM trip_bookings
      WHERE id = $1
        AND trip_status = 'In Progress'
        AND assigned_driver_id = $2
      `,
      [bookingId, driverId],
    );

    if (bookingResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This trip cannot be completed by this driver.",
      });
    }

    // Lock the driver before changing the booking.
    const driverResult = await client.query(
      `
      SELECT id
      FROM drivers
      WHERE id = $1
      FOR UPDATE
      `,
      [driverId],
    );

    if (driverResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "Assigned driver could not be found.",
      });
    }

    const result = await client.query(
      `
      UPDATE trip_bookings
      SET booking_status = 'Completed',
          trip_status = 'Completed',
          completed_at = NOW()
      WHERE id = $1
        AND trip_status = 'In Progress'
        AND assigned_driver_id = $2
      RETURNING *
      `,
      [bookingId, driverId],
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This trip has already been completed or changed.",
      });
    }

    const booking = result.rows[0];

    await client.query(
      `
      UPDATE drivers
      SET status = CASE WHEN is_online = true THEN 'Available' ELSE 'Offline' END
      WHERE id = $1
      `,
      [driverId],
    );

    await client.query("COMMIT");

    console.log(`DRIVER ${driverId} STATUS -> AVAILABLE`);

    return res.json({
      message: "Trip completed",
      booking,
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("COMPLETE ROLLBACK ERROR:", rollbackError);
    }

    console.error("COMPLETE TRIP ERROR:", error);

    return res.status(500).json({
      error: "Could not complete trip. Please try again.",
    });
  } finally {
    client.release();
  }
});

/* =========================
   DRIVER ARRIVAL CONFIRMATION
========================= */

app.post("/trip-requests/:id/arrived", authenticateDriver, async (req, res) => {
  try {
    const bookingId = Number(req.params.id);
    const driverId = Number(req.authenticatedDriverId);

    if (!Number.isSafeInteger(bookingId) || bookingId <= 0 ||
        !Number.isSafeInteger(driverId) || driverId <= 0) {
      return res.status(400).json({ error: "Invalid booking or driver ID." });
    }

    const result = await pool.query(
      `
      UPDATE trip_bookings AS tb
      SET driver_arrived_at = NOW()
      FROM drivers AS d
      WHERE tb.id = $1
        AND tb.assigned_driver_id = $2
        AND d.id = $2
        AND tb.trip_status = 'Accepted'
        AND tb.driver_arrived_at IS NULL
        AND d.current_lat IS NOT NULL
        AND d.current_lng IS NOT NULL
        AND d.location_updated_at >= NOW() - INTERVAL '60 seconds'
        AND tb.pickup_lat IS NOT NULL
        AND tb.pickup_lng IS NOT NULL
        AND (
          6371000 * 2 * ASIN(
            LEAST(1, SQRT(
              POWER(SIN(RADIANS((tb.pickup_lat - d.current_lat) / 2)), 2) +
              COS(RADIANS(d.current_lat)) *
              COS(RADIANS(tb.pickup_lat)) *
              POWER(SIN(RADIANS((tb.pickup_lng - d.current_lng) / 2)), 2)
            ))
          )
        ) <= 150
      RETURNING tb.*
      `,
      [bookingId, driverId]
    );

    if (!result.rows.length) {
      return res.status(409).json({
        error: "Arrival unavailable. Move within 150 metres of pickup and ensure GPS is active."
      });
    }

    void sendAccountPush({
      role: "passenger",
      accountId: result.rows[0].passenger_id,
      title: "RouteX - Driver arrived",
      body: "Your driver has arrived.",
      type: "driver_arrived",
      entityId: result.rows[0].id
    }).catch(() => {});

    return res.json({
      success: true,
      booking: result.rows[0]
    });
  } catch (error) {
    console.error("DRIVER ARRIVAL ERROR:", error);
    return res.status(500).json({
      error: "Unable to confirm driver arrival."
    });
  }
});

/* =========================
   PASSENGER COMING CONFIRMATION
========================= */

app.post(
  "/passenger-bookings/:id/coming",
  authenticatePackagePassenger,
  async (req, res) => {
    try {
      const bookingId = Number(req.params.id);
      const passengerId = req.authenticatedPassengerId;

      if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({ error: "Invalid booking ID." });
      }

      const result = await pool.query(
        `
        UPDATE trip_bookings
        SET passenger_coming_at = NOW()
        WHERE id = $1
          AND passenger_id = $2
          AND trip_status = 'Accepted'
          AND driver_arrived_at IS NOT NULL
          AND passenger_coming_at IS NULL
        RETURNING *
        `,
        [bookingId, passengerId]
      );

      if (!result.rows.length) {
        return res.status(409).json({
          error: "Passenger confirmation is not available for this booking."
        });
      }

      return res.json({
        success: true,
        booking: result.rows[0]
      });
    } catch (error) {
      console.error("PASSENGER COMING ERROR:", error);
      return res.status(500).json({
        error: "Unable to confirm passenger response."
      });
    }
  }
);

app.get("/accepted-trips", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
 SELECT
  tb.*,
COALESCE(
    (
        SELECT jsonb_agg(
            jsonb_build_object(
                'stop_order', bs.stop_order,
                'address', bs.stop_address,
                'area', bs.stop_area,
                'lat', bs.latitude,
                'lng', bs.longitude,
                'arrived_at', bs.arrived_at,
                'departed_at', bs.departed_at
            )
            ORDER BY bs.stop_order
        )
        FROM public.routex_booking_stops bs
        WHERE bs.booking_id = tb.id
    ),
    '[]'::jsonb
) AS intermediate_stops,

  p.full_name,
  p.phone,
  p.full_name AS passenger_name,
  p.phone AS passenger_phone,
  p.profile_image AS passenger_profile_image,
  d.full_name AS driver_name,
d.phone AS driver_phone,
d.profile_image AS driver_profile_image,
d.vehicle_type,
d.vehicle_color,
d.license_plate
  FROM trip_bookings tb
  JOIN passengers p
    ON tb.passenger_id = p.id
  LEFT JOIN drivers d
    ON tb.assigned_driver_id = d.id
  WHERE tb.trip_status = 'Accepted'
  AND tb.assigned_driver_id = $1
  ORDER BY tb.id DESC
`, [req.authenticatedDriverId]);

    res.json(result.rows);
  } catch (error) {
    console.error("ACCEPTED-TRIPS ERROR:", error);
    res.json([]);
  }
});

app.get("/in-progress-trips", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
  SELECT
  tb.*,
COALESCE(
    (
        SELECT jsonb_agg(
            jsonb_build_object(
                'stop_order', bs.stop_order,
                'address', bs.stop_address,
                'area', bs.stop_area,
                'lat', bs.latitude,
                'lng', bs.longitude,
                'arrived_at', bs.arrived_at,
                'departed_at', bs.departed_at
            )
            ORDER BY bs.stop_order
        )
        FROM public.routex_booking_stops bs
        WHERE bs.booking_id = tb.id
    ),
    '[]'::jsonb
) AS intermediate_stops,

  p.full_name,
  p.phone,
  p.full_name AS passenger_name,
  p.phone AS passenger_phone,
  p.profile_image AS passenger_profile_image,
  d.full_name AS driver_name,
d.phone AS driver_phone,
d.profile_image AS driver_profile_image,
d.vehicle_type,
d.vehicle_color,
d.license_plate
  FROM trip_bookings tb
  JOIN passengers p
    ON tb.passenger_id = p.id
  LEFT JOIN drivers d
    ON tb.assigned_driver_id = d.id
  WHERE tb.trip_status = 'In Progress'
  AND tb.assigned_driver_id = $1
  ORDER BY tb.id DESC
`, [req.authenticatedDriverId]);

    res.json(result.rows);
  } catch (error) {
    console.error("IN-PROGRESS-TRIPS ERROR:", error);
    res.json([]);
  }
});
// Driver-only earnings summary. Gross completed fares include RouteX-funded promos.
app.get("/drivers/me/earnings", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT COALESCE(
               TO_CHAR(completed_at AT TIME ZONE 'Africa/Johannesburg', 'YYYY-MM'),
               TO_CHAR(created_at, 'YYYY-MM')
             ) AS month,
             COUNT(*)::integer AS trips,
             COALESCE(SUM(fare_amount), 0)::numeric AS gross_fares,
             COALESCE(SUM(passenger_amount), 0)::numeric AS passenger_portion,
             COALESCE(SUM(discount_amount), 0)::numeric AS promo_portion
      FROM trip_bookings
      WHERE assigned_driver_id = $1
        AND trip_status = 'Completed'
        AND (completed_at IS NOT NULL OR created_at IS NOT NULL)
      GROUP BY 1
      ORDER BY month DESC
    `, [req.authenticatedDriverId]);
    return res.json({ months: result.rows });
  } catch (error) {
    console.error("DRIVER EARNINGS ERROR:", error);
    return res.status(500).json({ error: "Could not load earnings" });
  }
});

app.get("/completed-trips", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
  SELECT
  tb.*,
COALESCE(
    (
        SELECT jsonb_agg(
            jsonb_build_object(
                'stop_order', bs.stop_order,
                'address', bs.stop_address,
                'area', bs.stop_area,
                'lat', bs.latitude,
                'lng', bs.longitude,
                'arrived_at', bs.arrived_at,
                'departed_at', bs.departed_at
            )
            ORDER BY bs.stop_order
        )
        FROM public.routex_booking_stops bs
        WHERE bs.booking_id = tb.id
    ),
    '[]'::jsonb
) AS intermediate_stops,

  p.full_name,
  p.phone,
  p.full_name AS passenger_name,
  p.phone AS passenger_phone,
  p.profile_image AS passenger_profile_image,
  d.full_name AS driver_name,
  d.phone AS driver_phone,
  d.profile_image AS driver_profile_image,
  d.vehicle_type,
  d.vehicle_color,
  d.license_plate
  FROM trip_bookings tb
  JOIN passengers p
    ON tb.passenger_id = p.id
  LEFT JOIN drivers d
    ON tb.assigned_driver_id = d.id
  WHERE tb.trip_status = 'Completed'
  AND tb.assigned_driver_id = $1
  ORDER BY tb.id DESC
`, [req.authenticatedDriverId]);

    res.json(result.rows);
  } catch (error) {
    console.error("COMPLETED-TRIPS ERROR:", error);
    res.json([]);
  }
});
app.get("/driver-list", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, full_name, status
      FROM drivers
      ORDER BY full_name
    `);

    res.json(result.rows);
  } catch (error) {
    console.error("DRIVER LIST ERROR:", error);
    res.json([]);
  }
});

app.get("/online-drivers", async (req, res) => {
  try {
    const result = await pool.query(`
  SELECT COUNT(*) AS total
  FROM drivers
  WHERE status = 'Available'
    AND is_online = true
`);

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});


app.get("/ride-request-availability", async (req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const lat = Number(req.query.pickup_lat);
    const lng = Number(req.query.pickup_lng);

    if (
      !req.query.pickup_lat ||
      !req.query.pickup_lng ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      return res.status(400).json({
        error: "Valid pickup coordinates are required."
      });
    }

    let capacity;

    try {
      capacity = getRouteXRideCategory(
        req.query.passenger_count || 1
      );
    } catch {
      return res.status(400).json({
        error: "Invalid passenger count."
      });
    }

    if (
      capacity.ride_category === "xl" &&
      !isRouteXXLEnabled()
    ) {
      return res.status(503).json({
        error: "RouteX XL is not available yet."
      });
    }

    if ((
      process.env.ROUTEX_PUSH_ENABLED !== "true" ||
      process.env.ROUTEX_PUSH_PUBLIC_ENABLED !== "true" ||
      process.env.ROUTEX_OFFLINE_REQUESTS_ENABLED !== "true"
    )) {
      return res.json({
        push_enabled: false,
        reachable_drivers: 0,
        request_allowed: false
      });
    }

    const result = await pool.query(`
      SELECT COUNT(*)::integer AS total
      FROM public.drivers d
      WHERE d.status IN ('Available', 'Offline')
        AND d.passenger_capacity >= $3::integer
        AND ($4::text = 'normal' OR d.xl_approved = true)
        AND d.current_lat IS NOT NULL
        AND d.current_lng IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.trip_bookings tb
          WHERE tb.assigned_driver_id = d.id
            AND tb.trip_status IN ('Accepted', 'In Progress')
            AND (tb.trip_status = 'In Progress' OR tb.ride_type IS DISTINCT FROM 'scheduled' OR tb.scheduled_pickup_at IS NULL OR tb.scheduled_pickup_at <= NOW())
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.package_deliveries pd
          WHERE pd.driver_id = d.id
            AND pd.status IN ('accepted', 'collected', 'in_transit')
        )
        AND EXISTS (
          SELECT 1 FROM public.routex_push_devices device
          WHERE device.driver_id = d.id
            AND device.enabled = true
            AND device.last_seen_at > NOW() - INTERVAL '7 days'
        )
        AND (
          6371 * ACOS(
            LEAST(1, GREATEST(-1,
              COS(RADIANS($1::double precision)) *
              COS(RADIANS(d.current_lat)) *
              COS(
                RADIANS(d.current_lng) -
                RADIANS($2::double precision)
              ) +
              SIN(RADIANS($1::double precision)) *
              SIN(RADIANS(d.current_lat))
            ))
          )
        ) <= 30
    `, [
      lat,
      lng,
      capacity.passenger_count,
      capacity.ride_category
    ]);

    const total = Number(result.rows[0].total);

    return res.json({
      push_enabled: true,
      reachable_drivers: total,
      request_allowed: total > 0
    });

  } catch (error) {
    console.error(
      "RIDE REQUEST AVAILABILITY:",
      error.code || "query_failed"
    );

    return res.status(503).json({
      error: "Ride availability temporarily unavailable."
    });
  }
});

app.get("/available-drivers", async (req, res) => {
  try {
    const { pickup_lat, pickup_lng } = req.query;

    let requestedCapacity = {
      passenger_count: null,
      ride_category: "normal"
    };

    if (req.query.passenger_count !== undefined) {
      try {
        const requested = getRouteXRideCategory(
          req.query.passenger_count
        );

        if (!isRouteXXLEnabled() && requested.ride_category === "xl") {
          return res.status(503).json({
            error: "RouteX XL is not available yet."
          });
        }

        if (isRouteXXLEnabled()) requestedCapacity = requested;

      } catch (error) {
        return res.status(400).json({
          error: error.message
        });
      }
    }

    if (!pickup_lat || !pickup_lng) {
      return res.status(400).json({
        error: "Pickup location is required",
      });
    }

    const result = await pool.query(
      `
      SELECT
        id,
        split_part(full_name, ' ', 1) AS first_name,
        phone,
        profile_image,
        vehicle_type,
        vehicle_color,
        license_plate,
       ROUND(
  (
    6371 * ACOS(
      LEAST(
        1,
        GREATEST(
          -1,
          COS(RADIANS($1)) *
          COS(RADIANS(current_lat)) *
          COS(
            RADIANS(current_lng) -
            RADIANS($2)
          ) +
          SIN(RADIANS($1)) *
          SIN(RADIANS(current_lat))
        )
      )
    )
  )::numeric,
  1
) AS distance_km
      FROM drivers
  WHERE status = 'Available'
  AND is_online = true
   AND (
     $3::integer IS NULL
     OR (
       passenger_capacity >= $3::integer
       AND ($4::text = 'normal' OR xl_approved = true)
     )
   )
  AND (
     $3::integer IS NULL
     OR (
       last_online_at > NOW() - INTERVAL '30 minutes'
       AND NOT EXISTS (
         SELECT 1 FROM public.trip_bookings tb
         WHERE tb.assigned_driver_id = drivers.id
           AND tb.trip_status IN ('Accepted', 'In Progress')
            AND (tb.trip_status = 'In Progress' OR tb.ride_type IS DISTINCT FROM 'scheduled' OR tb.scheduled_pickup_at IS NULL OR tb.scheduled_pickup_at <= NOW())
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.package_deliveries pd
         WHERE pd.driver_id = drivers.id
           AND pd.status IN ('accepted', 'collected', 'in_transit')
       )
     )
   )
   AND current_lat IS NOT NULL
  AND current_lng IS NOT NULL
  AND (
    6371 * ACOS(
      LEAST(
        1,
        GREATEST(
          -1,
          COS(RADIANS($1)) *
          COS(RADIANS(current_lat)) *
          COS(
            RADIANS(current_lng) -
            RADIANS($2)
          ) +
          SIN(RADIANS($1)) *
          SIN(RADIANS(current_lat))
        )
      )
    )
  ) <= 30
ORDER BY distance_km ASC
      `,
      [
        Number(pickup_lat),
        Number(pickup_lng),
        requestedCapacity.passenger_count,
        requestedCapacity.ride_category
      ],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("AVAILABLE DRIVERS ERROR:", error);

    res.status(500).json({
      error: error.message,
    });
  }
});
// =====================================
// DRIVER SET INITIAL PASSWORD
// =====================================

app.post("/driver-set-password", async (req, res) => {
  try {
    const { token, password } = req.body;

    if (
      typeof token !== "string" ||
      !token.trim() ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        error: "Token and password are required",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: "Password must be at least 8 characters",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `
      UPDATE drivers
      SET
        password = $1,
        password_setup_token = NULL,
        password_setup_expires = NULL
      WHERE password_setup_token = $2
        AND password_setup_expires > NOW()
      RETURNING id
      `,
      [hashedPassword, token],
    );

    if (result.rows.length === 0) {
      return res.status(400).json({
        error: "This password setup link is invalid or has expired",
      });
    }

    return res.json({
      message: "Password created successfully",
    });
  } catch (error) {
    console.error("DRIVER SET PASSWORD ERROR:", error);

    return res.status(500).json({
      error: "Unable to create password",
    });
  }
});
app.post("/driver-login", async (req, res) => {
  try {
    const { phone, password } = req.body;

    if (!phone || !password) {
      return res.status(400).json({
        error: "Phone and password are required",
      });
    }

    const result = await pool.query(
      `
      SELECT *
      FROM drivers
      WHERE phone = $1
      LIMIT 1
      `,
      [phone],
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid credentials",
      });
    }

    const driver = result.rows[0];

    let passwordMatches = false;

    // Driver already has a bcrypt password
    if (driver.password?.startsWith("$2")) {
      passwordMatches = await bcrypt.compare(password, driver.password);
    } else {
      // Temporary support for existing plaintext passwords
      passwordMatches = password === driver.password;

      // Upgrade existing driver password after successful login
      if (passwordMatches) {
        const hashedPassword = await bcrypt.hash(password, 12);

        await pool.query(
          `
          UPDATE drivers
          SET password = $1
          WHERE id = $2
          `,
          [hashedPassword, driver.id],
        );

        console.log(`DRIVER PASSWORD UPGRADED: ${driver.id}`);
      }
    }

    if (!passwordMatches) {
      return res.status(401).json({
        error: "Invalid credentials",
      });
    }

   // Never send the password back to the frontend
const { password: _password, ...safeDriver } = driver;

const secret = process.env.DRIVER_JWT_SECRET;

if (!secret) {
  console.error("DRIVER_JWT_SECRET is not configured");
  return res.status(503).json({
    error: "Driver authentication is temporarily unavailable",
  });
}

const token = jwt.sign(
  {
    driverId: driver.id,
    role: "driver",
  },
  secret,
  {
    expiresIn: "7d",
    algorithm: "HS256",
  }
);

res.json({
  ...safeDriver,
  token,
});

  } catch (error) {
    console.error("DRIVER LOGIN ERROR:", error);

    res.status(500).json({
      error: "Unable to log in",
    });
  }
});

app.post("/auth/verify-reset-code", async (req, res) => {
  try {
    const { phone, code } = req.body;

    if (!phone || !code) {
      return res.status(400).json({
        success: false,
        message: "Mobile number and verification code are required",
      });
    }

    // Normalize South African mobile number
    const normalizedPhone = phone.replace(/\D/g, "");

    let phoneVariants = [normalizedPhone];

    if (normalizedPhone.startsWith("27")) {
      phoneVariants.push("0" + normalizedPhone.substring(2));
    }

    if (normalizedPhone.startsWith("0")) {
      phoneVariants.push("27" + normalizedPhone.substring(1));
    }

    // Find passenger
    const passengerResult = await pool.query(
      `SELECT u.id, u.email, u.role
       FROM public.users u
       JOIN public.passengers p ON p.email = u.email
       WHERE REGEXP_REPLACE(p.phone, '[^0-9]', '', 'g') = ANY($1)
         AND u.role = 'passenger'
       LIMIT 1`,
      [phoneVariants],
    );

    if (passengerResult.rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code",
      });
    }

    const user = passengerResult.rows[0];

    const resetResult = await pool.query(
      `SELECT id, code_hash, expires_at, used
       FROM password_reset_codes
       WHERE user_id = $1
         AND role = 'passenger'
         AND used = FALSE
         AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [user.id],
    );

    if (resetResult.rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code",
      });
    }

    const resetCode = resetResult.rows[0];
    const codeHash = hashResetCode(code.toString());

    if (codeHash !== resetCode.code_hash) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code",
      });
    }

    await pool.query(
      `UPDATE password_reset_codes
       SET verified_at = NOW()
       WHERE id = $1`,
      [resetCode.id],
    );

    return res.json({
      success: true,
      message: "Verification code confirmed",
    });
  } catch (error) {
    console.error("Verify reset code error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify code",
    });
  }
});

app.post("/auth/reset-password", async (req, res) => {
  try {
    const { phone, code, newPassword } = req.body;

    if (!phone || !code || !newPassword) {
      return res.status(400).json({
        success: false,
        message:
          "Mobile number, verification code and new password are required",
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters",
      });
    }

    // Normalize South African mobile number
    const normalizedPhone = phone.replace(/\D/g, "");

    let phoneVariants = [normalizedPhone];

    if (normalizedPhone.startsWith("27")) {
      phoneVariants.push("0" + normalizedPhone.substring(2));
    }

    if (normalizedPhone.startsWith("0")) {
      phoneVariants.push("27" + normalizedPhone.substring(1));
    }

    // Find passenger
    const passengerResult = await pool.query(
      `SELECT u.id, u.email, u.role
       FROM public.users u
       JOIN public.passengers p ON p.email = u.email
       WHERE REGEXP_REPLACE(p.phone, '[^0-9]', '', 'g') = ANY($1)
         AND u.role = 'passenger'
       LIMIT 1`,
      [phoneVariants],
    );

    if (passengerResult.rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Unable to reset password",
      });
    }

    const user = passengerResult.rows[0];

    // Find verified reset code
    const resetResult = await pool.query(
      `SELECT id, code_hash, expires_at, verified_at
       FROM password_reset_codes
       WHERE user_id = $1
         AND role = 'passenger'
         AND used = FALSE
         AND verified_at IS NOT NULL
         AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [user.id],
    );

    if (resetResult.rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Verification has expired. Please request a new code.",
      });
    }

    const resetCode = resetResult.rows[0];
    const codeHash = hashResetCode(code.toString());

    if (codeHash !== resetCode.code_hash) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification code",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await pool.query(
      `UPDATE public.users
       SET password = $1
       WHERE id = $2
         AND role = 'passenger'`,
      [hashedPassword, user.id],
    );

    await pool.query(
      `UPDATE password_reset_codes
       SET used = TRUE
       WHERE id = $1`,
      [resetCode.id],
    );

    return res.json({
      success: true,
      message: "Password reset successfully",
    });
  } catch (error) {
    console.error("Reset password error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reset password",
    });
  }
});

app.post("/drivers/:id/status", authenticateDriver, async (req, res) => {
  try {
    const driverId = req.params.id;
    const { status, current_lat, current_lng } = req.body;
    if (String(driverId) !== req.authenticatedDriverId) {
  return res.status(403).json({
    error: "You are not authorized to change another driver's status.",
  });
}
    const goingOnline = status === "Available";

    const result = await pool.query(
      `
      UPDATE drivers
      SET
  status = $1,
  is_online = $2,
  current_lat = $3,
  current_lng = $4,
  last_online_at = CASE
    WHEN $2 = true THEN NOW()
    ELSE last_online_at
  END
      WHERE id = $5
      RETURNING *
      `,
      [status, goingOnline, current_lat ?? null, current_lng ?? null, driverId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Driver not found." });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error("DRIVER STATUS ERROR:", error);
    res.status(500).json({ error: error.message });
  }
});

// =============================================
// DRIVER DASHBOARD STATS
// =============================================

/* =========================
   DRIVER LIVE LOCATION
========================= */

app.post("/drivers/:id/heartbeat", authenticateDriver, async (req, res) => {
  try {
    const driverId = req.params.id;
if (String(driverId) !== req.authenticatedDriverId) {
  return res.status(403).json({
    error: "You are not authorized to update another driver's heartbeat.",
  });
}
    const result = await pool.query(
      `
      UPDATE drivers
      SET last_online_at = NOW()
      WHERE id = $1
        AND is_online = true
      RETURNING id, last_online_at
      `,
      [driverId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "Driver is not online.",
      });
    }

    res.json({
      success: true,
      last_online_at: result.rows[0].last_online_at,
    });
  } catch (error) {
    console.error("DRIVER HEARTBEAT ERROR:", error);

    res.status(500).json({
      error: "Unable to update driver activity",
    });
  }
});

app.post("/drivers/:id/location", authenticateDriver, async (req, res) => {
  try {
    const driverId = req.params.id;
    const { latitude, longitude } = req.body;
if (String(driverId) !== req.authenticatedDriverId) {
  return res.status(403).json({
    error: "You are not authorized to update another driver's location.",
  });
}
    const lat = Number(latitude);
    const lng = Number(longitude);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return res.status(400).json({
        error: "Invalid driver location",
      });
    }

    const result = await pool.query(
      `
      UPDATE drivers
      SET
        current_lat = $1,
        current_lng = $2,
        location_updated_at = NOW()
      WHERE id = $3
      RETURNING id, current_lat, current_lng
      `,
      [lat, lng, driverId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "Driver not found",
      });
    }

    res.json({
      success: true,
      location: result.rows[0],
    });
  } catch (error) {
    console.error("DRIVER LOCATION ERROR:", error);

    res.status(500).json({
      error: "Unable to update driver location",
    });
  }
});
app.post("/ambassador-login", async (req, res) => {
  try {
    const { phone, password } = req.body;


    const result = await pool.query(
      `
      SELECT *
      FROM ambassadors
      WHERE phone = $1
      AND password = $2
      `,
      [phone, password],
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid credentials",
      });
    }

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/ambassador/:code/stats", async (req, res) => {
  try {
    const referralCode = req.params.code;

    const registrations = await pool.query(
      `
      SELECT COUNT(*) AS total
      FROM passengers
      WHERE referral_code = $1
      `,
      [referralCode],
    );
    const bookings = await pool.query(
      `
  SELECT COUNT(*) AS total
  FROM trip_bookings tb
  JOIN passengers p
    ON tb.passenger_id = p.id
  WHERE p.referral_code = $1
  `,
      [referralCode],
    );

    res.json({
      registrations: Number(registrations.rows[0].total),
      bookings: Number(bookings.rows[0].total),
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
app.get("/ambassador/:code/referrals", async (req, res) => {
  try {
    const referralCode = req.params.code;

    const result = await pool.query(
      `
  SELECT
    p.full_name,
    p.phone,
    CASE
      WHEN COUNT(tb.id) > 0 THEN TRUE
      ELSE FALSE
    END AS booked
  FROM passengers p
  LEFT JOIN trip_bookings tb
    ON tb.passenger_id = p.id
  WHERE p.referral_code = $1
  GROUP BY
    p.id,
    p.full_name,
    p.phone
  ORDER BY p.full_name
  `,
      [referralCode],
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

// Private learned-address search: the signed token, not a supplied passenger ID,
// determines whose saved locations may be returned.
app.get("/passenger/saved-locations", async (req, res) => {
  const secret = process.env.PASSENGER_JWT_SECRET;
  const match = /^Bearer (.+)$/i.exec(String(req.headers.authorization || ""));
  if (!secret || !match) return res.status(401).json({ error: "Passenger sign-in required" });
  let identity;
  try {
    identity = jwt.verify(match[1], secret, { algorithms: ["HS256"] });
    if (identity.role !== "passenger" || !Number.isSafeInteger(Number(identity.passengerId))) {
      return res.status(403).json({ error: "Passenger access required" });
    }
  } catch (_) {
    return res.status(401).json({ error: "Passenger session expired. Please sign in again." });
  }
  const q = String(req.query.q || "").trim().slice(0, 120);
  if (q.length < 3) return res.json([]);
  try {
    const result = await pool.query(`
      SELECT label AS address, COALESCE(full_address, label) AS full_address,
             area_name, latitude AS lat, longitude AS lng,
             'saved' AS place_type, 'private' AS source
      FROM public.passenger_saved_locations
      WHERE passenger_id = $1
        AND (label ILIKE $2 OR full_address ILIKE $2 OR area_name ILIKE $2)
      ORDER BY created_at DESC
      LIMIT 12
    `, [Number(identity.passengerId), '%' + q.replace(/[\%_]/g, '\\$&') + '%']);
    return res.json(result.rows);
  } catch (error) {
    console.error("SAVED LOCATION SEARCH ERROR:", error);
    return res.status(500).json({ error: "Saved address search unavailable" });
  }
});

app.post("/passenger-login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password are required",
      });
    }

    // Find passenger account by email only.
    // Never compare the password inside the SQL query.
    const result = await pool.query(
      `
      SELECT id, email, password, role
      FROM users
      WHERE email = $1
        AND role = 'passenger'
      LIMIT 1
      `,
      [email],
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid credentials",
      });
    }

    const user = result.rows[0];
    let passwordMatches = false;

    // New bcrypt password
    if (user.password?.startsWith("$2")) {
      passwordMatches = await bcrypt.compare(password, user.password);
    } else {
      // Temporary support for existing plaintext accounts
      passwordMatches = password === user.password;

      // Automatically upgrade the password after successful login
      if (passwordMatches) {
        const hashedPassword = await bcrypt.hash(password, 12);

        await pool.query(
          `
          UPDATE users
          SET password = $1
          WHERE id = $2
          `,
          [hashedPassword, user.id],
        );

        console.log(`PASSENGER PASSWORD UPGRADED: ${user.id}`);
      }
    }

    if (!passwordMatches) {
      return res.status(401).json({
        error: "Invalid credentials",
      });
    }

    const passengerResult = await pool.query(
      `
      SELECT *
      FROM passengers
      WHERE email = $1
      LIMIT 1
      `,
      [email],
    );

    if (passengerResult.rows.length === 0) {
      return res.status(404).json({
        error: "Passenger profile not found",
      });
    }

    // Issue a signed passenger session for private address access.
    const passengerSecret = process.env.PASSENGER_JWT_SECRET;
    if (!passengerSecret) {
      console.error("PASSENGER_JWT_SECRET is not configured");
      return res.status(503).json({ error: "Passenger login temporarily unavailable" });
    }
    const passenger = passengerResult.rows[0];
    const passengerToken = jwt.sign(
      { passengerId: passenger.id, role: "passenger" },
      passengerSecret,
      { expiresIn: "7d", algorithm: "HS256" }
    );
    res.json({ ...passenger, token: passengerToken });
  } catch (error) {
    console.error("PASSENGER LOGIN ERROR:", error);

    res.status(500).json({
      error: "Unable to log in",
    });
  }
});

app.post(
  "/driver-application",
  upload.fields([
    { name: "vehicle_photo", maxCount: 1 },
    { name: "profile_photo", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const {
        full_name,
        phone,
        vehicle_type,
        vehicle_color,
        license_plate,
        referral_code,
        acceptedDriverTerms,
        acceptedPrivacy,
        residential_address,
        id_passport_number,
        operating_town,
      } = req.body;
      if (
        !full_name?.trim() ||
        !phone?.trim() ||
        !residential_address?.trim() ||
        !id_passport_number?.trim() ||
        !vehicle_type?.trim() ||
        !vehicle_color?.trim() ||
        !license_plate?.trim()
      ) {
        return res.status(400).json({
          error: "Please complete all required driver information.",
        });
      }

      if (!req.files?.vehicle_photo?.[0]) {
        return res.status(400).json({
          error: "A vehicle photo is required.",
        });
      }

      if (!req.files?.profile_photo?.[0]) {
        return res.status(400).json({
          error: "A profile photo is required.",
        });
      }

      const operatingTown = String(operating_town || "Upington").trim();
      if (!operatingTown || operatingTown.length > 100) {
        return res.status(400).json({ error: "Please enter a valid operating town." });
      }

      // =========================================
      // REQUIRE LEGAL ACCEPTANCE
      // =========================================
      if (acceptedDriverTerms !== "true" || acceptedPrivacy !== "true") {
        return res.status(400).json({
          error: "Driver Terms and Privacy Policy must be accepted.",
        });
      }

      console.log("DRIVER APPLICATION FILES:", req.files);
      // =========================================
      // UPLOAD DRIVER PHOTOS TO SUPABASE STORAGE
      // =========================================

      let vehicleImage = null;
      let profileImage = null;

      // Vehicle photo
      const vehicleFile = req.files?.vehicle_photo?.[0];

      if (vehicleFile) {
        const fileExtension = vehicleFile.originalname.split(".").pop();

        const fileName = `vehicle-${Date.now()}-${Math.random()
          .toString(36)
          .substring(2, 8)}.${fileExtension}`;

        const { error: uploadError } = await supabase.storage
          .from("vehicle-photos")
          .upload(fileName, vehicleFile.buffer, {
            contentType: vehicleFile.mimetype,
            upsert: false,
          });

        if (uploadError) {
          console.error("VEHICLE PHOTO UPLOAD ERROR:", uploadError);

          return res.status(500).json({
            error: "Unable to upload vehicle photo",
          });
        }

        const { data: publicUrlData } = supabase.storage
          .from("vehicle-photos")
          .getPublicUrl(fileName);

        vehicleImage = publicUrlData?.publicUrl || null;
      }

      // Profile photo
      const profileFile = req.files?.profile_photo?.[0];

      if (profileFile) {
        const fileExtension = profileFile.originalname.split(".").pop();

        const fileName = `driver-${Date.now()}-${Math.random()
          .toString(36)
          .substring(2, 8)}.${fileExtension}`;

        const { error: uploadError } = await supabase.storage
          .from("profile-photos")
          .upload(fileName, profileFile.buffer, {
            contentType: profileFile.mimetype,
            upsert: false,
          });

        if (uploadError) {
          console.error("PROFILE PHOTO UPLOAD ERROR:", uploadError);

          return res.status(500).json({
            error: "Unable to upload profile photo",
          });
        }

        const { data: publicUrlData } = supabase.storage
          .from("profile-photos")
          .getPublicUrl(fileName);

        profileImage = publicUrlData?.publicUrl || null;
      }

      const result = await pool.query(
        `
        INSERT INTO driver_applications
        (
          full_name,
          phone,
          operating_town,
           residential_address,
          id_passport_number,
          vehicle_type,
          vehicle_color,
          license_plate,
          referral_code,
          vehicle_image,
          profile_image,
          driver_terms_accepted_at,
          driver_terms_version,
          privacy_accepted_at,
          privacy_version
        )
        VALUES
(
  $1,
  $2,
  $13,
  $3,
  $4,
  $5,
  $6,
  $7,
  $8,
  $9,
  $10,
  NOW(),
  $11,
  NOW(),
  $12
)
RETURNING *
`,
        [
          full_name,
          phone,
          residential_address,
          id_passport_number,
          vehicle_type,
          vehicle_color,
          license_plate,
          referral_code,
          vehicleImage,
          profileImage,
          "2026-09-14",
          "2026-09-14",
          operatingTown,
        ],
      );
      res.json(result.rows[0]);
    } catch (error) {
      console.error("DRIVER APPLICATION ERROR:", error);

      res.status(500).json({
        error: error.message,
      });
    }
  },
);

app.get("/admin/bookings", async (req, res) => {
  const expected = process.env.ADMIN_DASHBOARD_KEY;
  const provided = req.get("X-RouteX-Admin-Key") || "";

  if (!expected || !provided) {
    return res.status(403).json({ error: "Admin access required" });
  }

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: "Admin access denied" });
  }

  try {
    const result = await pool.query(`
      SELECT
        tb.id,
        tb.passenger_id,
        tb.pickup_address,
        tb.dropoff_address,
        tb.booking_status,
        tb.trip_status,
        tb.assigned_driver_id,
        d.full_name AS driver_name
      FROM trip_bookings tb
      LEFT JOIN drivers d
        ON tb.assigned_driver_id = d.id
      ORDER BY tb.id DESC
      LIMIT 200
    `);

    return res.json(result.rows);
  } catch (error) {
    console.error("ADMIN BOOKINGS ERROR:", error);
    return res.status(500).json({
      error: "Unable to load booking history",
    });
  }
});
function authenticateReimbursementAdmin(req, res, next) {
  const expected = process.env.ADMIN_DASHBOARD_KEY;
  const provided = req.get("X-RouteX-Admin-Key") || "";

  if (!expected || !provided) {
    return res.status(403).json({
      error: "Admin access required"
    });
  }

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({
      error: "Admin access denied"
    });
  }

  next();
}

app.get("/admin/live-negotiations",
  authenticateReimbursementAdmin,
  async (req, res) => {
    try {
      const result = await pool.query(`
        WITH recent_requests AS (
          SELECT r.*
          FROM public.routex_fare_requests r
          WHERE (
            r.created_at >= NOW() - INTERVAL '30 days'
            OR (r.status = 'open' AND r.expires_at > NOW())
          )
          ORDER BY
            CASE
              WHEN r.status = 'open' AND r.expires_at > NOW()
              THEN 0 ELSE 1
            END,
            r.created_at DESC
          LIMIT 200
        )
        SELECT
          r.id,
          r.passenger_id,
          p.full_name AS passenger_name,
          p.profile_image AS passenger_profile_image,
          r.pickup_address,
          r.dropoff_address,
          r.intermediate_stops,
          r.passenger_count,
          r.ride_category,
          r.ride_type,
          r.suggested_fare,
          r.passenger_offer,
          r.agreed_fare,
          r.selected_driver_id,
          sd.full_name AS selected_driver_name,
          r.booking_id,
          r.status,
          r.created_at,
          r.updated_at,
          r.expires_at,
          r.scheduled_pickup_at,
          r.matching_opens_at,

          CASE
            WHEN r.status = 'open'
              AND (
                r.expires_at <= NOW()
                OR (
                  r.ride_type = 'scheduled'
                  AND r.scheduled_pickup_at <= NOW()
                )
              )
              THEN 'expired'
            WHEN r.status = 'open'
              AND r.ride_type = 'scheduled'
              AND r.matching_opens_at > NOW()
              THEN 'awaiting_matching'
            ELSE r.status
          END AS display_status,

          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', o.id,
                'driver_id', o.driver_id,
                'driver_name', d.full_name,
                'driver_profile_image', d.profile_image,
                'offered_fare', o.offered_fare,
                'response', o.response,
                'status', o.status,
                'created_at', o.created_at,
                'updated_at', o.updated_at
              )
              ORDER BY o.updated_at DESC, o.id DESC
            )
            FROM public.routex_driver_offers o
            LEFT JOIN public.drivers d
              ON d.id = o.driver_id
            WHERE o.request_id = r.id
          ), '[]'::jsonb) AS driver_offers,

          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', e.id,
                'event_type', e.event_type,
                'driver_id', e.driver_id,
                'driver_name', ed.full_name,
                'previous_fare', e.previous_fare,
                'new_fare', e.new_fare,
                'previous_status', e.previous_status,
                'new_status', e.new_status,
                'booking_id', e.booking_id,
                'created_at', e.created_at
              )
              ORDER BY e.id ASC
            )
            FROM public.routex_negotiation_events e
            LEFT JOIN public.drivers ed
              ON ed.id = e.driver_id
            WHERE e.request_id = r.id
          ), '[]'::jsonb) AS events

        FROM recent_requests r
        LEFT JOIN public.passengers p
          ON p.id = r.passenger_id
        LEFT JOIN public.drivers sd
          ON sd.id = r.selected_driver_id

        ORDER BY
          CASE
            WHEN r.status = 'open' AND r.expires_at > NOW()
            THEN 0 ELSE 1
          END,
          r.created_at DESC
      `);

      res.set("Cache-Control", "no-store");

      return res.json({
        server_time: new Date().toISOString(),
        requests: result.rows
      });

    } catch (error) {
      console.error("ADMIN LIVE NEGOTIATIONS ERROR:", error);

      return res.status(500).json({
        error: "Unable to load live negotiations."
      });
    }
  }
);
app.get("/admin/scheduled-requests",
  authenticateReimbursementAdmin,
  async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT
          r.id,
          r.passenger_id,
          p.full_name AS passenger_name,
          p.phone AS passenger_phone,
          r.pickup_address,
          r.dropoff_address,
          r.passenger_offer,
          r.suggested_fare,
          r.passenger_count,
          r.ride_category,
          r.scheduled_pickup_at,
          r.matching_opens_at,
          r.matching_notified_at,
          r.created_at,
          r.expires_at,
          CASE
            WHEN r.matching_opens_at <= NOW()
            THEN 'Awaiting driver'
            ELSE 'Awaiting matching'
          END AS display_status
        FROM public.routex_fare_requests r
        LEFT JOIN public.passengers p
          ON p.id = r.passenger_id
        WHERE r.ride_type = 'scheduled'
          AND r.status = 'open'
          AND r.booking_id IS NULL
          AND r.expires_at > NOW()
          AND r.scheduled_pickup_at > NOW()
        ORDER BY r.scheduled_pickup_at ASC
      `);

      return res.json(result.rows);
    } catch (error) {
      console.error("ADMIN SCHEDULED REQUESTS ERROR:", error);
      return res.status(500).json({
        error: "Unable to load scheduled requests"
      });
    }
  }
);
app.get("/admin/driver-reimbursements",
  authenticateReimbursementAdmin,
  async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT
          r.id,
          r.booking_id,
          r.driver_id,
          d.full_name AS driver_name,
          r.reimbursement_type,
          r.amount,
          r.status,
          r.created_at,
          r.paid_at,
          r.payment_reference,
          b.fare_amount,
          b.passenger_amount
        FROM public.routex_driver_reimbursements r
        JOIN public.drivers d
          ON d.id = r.driver_id
        JOIN public.trip_bookings b
          ON b.id = r.booking_id
        ORDER BY
          CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END,
          r.created_at DESC
      `);

      return res.json(result.rows);
    } catch (error) {
      console.error("ADMIN REIMBURSEMENTS ERROR:", error);

      return res.status(500).json({
        error: "Unable to load reimbursements"
      });
    }
  }
);

app.post("/admin/driver-reimbursements/:id/paid",
  authenticateReimbursementAdmin,
  async (req, res) => {
    try {
      const id = req.params.id;

      if (!/^[1-9]\d{0,17}$/.test(id)) {
        return res.status(400).json({
          error: "Invalid reimbursement ID"
        });
      }

      const reference = String(
        req.body?.payment_reference || ""
      ).trim();

      if (reference.length > 200) {
        return res.status(400).json({
          error: "Payment reference is too long"
        });
      }

      const result = await pool.query(`
        UPDATE public.routex_driver_reimbursements
        SET
          status = 'paid',
          paid_at = NOW(),
          payment_reference = $2
        WHERE id = $1
          AND status = 'pending'
        RETURNING *
      `, [id, reference || null]);

      if (result.rowCount !== 1) {
        return res.status(409).json({
          error: "Reimbursement already paid or not found"
        });
      }

      return res.json({
        message: "Reimbursement marked as paid",
        reimbursement: result.rows[0]
      });
    } catch (error) {
      console.error("REIMBURSEMENT PAYMENT ERROR:", error);

      return res.status(500).json({
        error: "Unable to record payment"
      });
    }
  }
);

app.get("/admin/package-deliveries", async (req, res) => {
  const expected = process.env.ADMIN_DASHBOARD_KEY;
  const provided = req.get("X-RouteX-Admin-Key") || "";

  if (!expected || !provided) {
    return res.status(403).json({ error: "Admin access required" });
  }

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: "Admin access denied" });
  }

  try {
    const result = await pool.query(`
      SELECT
        pd.id,
        pd.passenger_id,
        p.full_name AS passenger_name,
        p.phone AS passenger_phone,
        pd.driver_id,
        d.full_name AS driver_name,
        pd.delivery_type,
        pd.pickup_address,
        pd.dropoff_address,
        pd.parcel_description,
        pd.parcel_size,
        pd.scheduled_pickup_at,
        pd.fare_amount,
        pd.status,
        pd.created_at,
        pd.accepted_at,
        pd.collected_at,
        pd.delivered_at
      FROM public.package_deliveries pd
      LEFT JOIN drivers d ON d.id = pd.driver_id
      LEFT JOIN passengers p ON p.id = pd.passenger_id
      ORDER BY pd.created_at DESC
      LIMIT 200
    `);

    return res.json(result.rows);
  } catch (error) {
    console.error("ADMIN PACKAGE DELIVERIES ERROR:", error);
    return res.status(500).json({
      error: "Unable to load package deliveries",
    });
  }
});

// ROUTEX ADMIN DRIVER DIRECTORY ΓÇö add before app.get("/admin/stats", ...)
// Set ADMIN_DASHBOARD_KEY as a strong, private Render environment variable.
app.get("/admin/driver-directory", async (req, res) => {
  const expected = process.env.ADMIN_DASHBOARD_KEY;
  const provided = req.get("X-RouteX-Admin-Key") || "";
  if (!expected || !provided)
    return res.status(403).json({ error: "Admin access required" });
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
    return res.status(403).json({ error: "Admin access denied" });
  try {
    const result = await pool.query(`
      SELECT id, full_name, vehicle_type, vehicle_color, license_plate,
             status, is_online, last_online_at
      FROM drivers ORDER BY full_name ASC
    `);
    return res.json(result.rows);
  } catch (error) {
    console.error("ADMIN DRIVER DIRECTORY ERROR:", error);
    return res.status(500).json({ error: "Unable to load driver directory" });
  }
});
// ADMIN: Generate a password reset link for an existing driver
app.post("/admin/drivers/:id/reset-password", async (req, res) => {
  const expected = process.env.ADMIN_DASHBOARD_KEY;
  const provided = req.get("X-RouteX-Admin-Key") || "";

  if (!expected || !provided) {
    return res.status(403).json({ error: "Admin access required" });
  }

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: "Admin access denied" });
  }

  const driverId = Number(req.params.id);

  if (!Number.isSafeInteger(driverId) || driverId <= 0) {
    return res.status(400).json({ error: "Invalid driver ID" });
  }

  try {
    const resetToken = crypto.randomBytes(32).toString("hex");

    const result = await pool.query(
      `
      UPDATE drivers
      SET
        password_setup_token = $1,
        password_setup_expires = NOW() + INTERVAL '15 minutes'
      WHERE id = $2
      RETURNING id, full_name
      `,
      [resetToken, driverId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Driver not found" });
    }

    const driver = result.rows[0];

    const resetLink =
      `https://routex-frontend.onrender.com/driver-set-password?token=${resetToken}`;

    res.set("Cache-Control", "no-store");

    return res.json({
      message: "Password reset link generated",
      driver_id: driver.id,
      driver_name: driver.full_name,
      reset_link: resetLink,
      expires_in_minutes: 15,
    });
  } catch (error) {
    console.error("ADMIN DRIVER PASSWORD RESET ERROR:", error);

    return res.status(500).json({
      error: "Unable to generate password reset link",
    });
  }
});
app.get("/admin/stats", async (req, res) => {
  try {
    const passengers = await pool.query(
      "SELECT COUNT(*) AS total FROM passengers",
    );

    const drivers = await pool.query("SELECT COUNT(*) AS total FROM drivers");

    const bookings = await pool.query(
      "SELECT COUNT(*) AS total FROM trip_bookings",
    );

    const onlineDrivers = await pool.query(
      `
      SELECT COUNT(*) AS total
      FROM drivers
      WHERE status = 'Available'
        AND is_online = true
      `,
    );

    const applications = await pool.query(
      `
      SELECT COUNT(*) AS total
      FROM driver_applications
      WHERE status = 'Pending'
      `,
    );

    res.json({
      passengers: Number(passengers.rows[0].total),
      drivers: Number(drivers.rows[0].total),
      bookings: Number(bookings.rows[0].total),
      onlineDrivers: Number(onlineDrivers.rows[0].total),
      pendingApplications: Number(applications.rows[0].total),
    });
  } catch (error) {
    console.error("ADMIN STATS ERROR:", error);

    res.status(500).json({
      error: "Unable to load admin statistics",
    });
  }
});

// =====================================================
// AVAILABLE DRIVER COUNT
// =====================================================
app.get("/drivers/available-count", async (req, res) => {
  try {
    const result = await pool.query(
      `
      SELECT COUNT(*) AS total
      FROM drivers
      WHERE status = 'Available'
        AND is_online = true
      `,
    );

    res.json({
      onlineDrivers: Number(result.rows[0].total),
    });
  } catch (error) {
    console.error("AVAILABLE DRIVER COUNT ERROR:", error);

    res.status(500).json({
      error: "Unable to load available driver count",
    });
  }
});

app.get("/admin/applications", async (req, res) => {
  try {
    const result = await pool.query(
      `
      SELECT *
      FROM driver_applications
      WHERE status = 'Pending'
      ORDER BY created_at DESC
      `,
    );

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/admin/applications/:id/approve", async (req, res) => {
  try {
    const applicationId = req.params.id;

    const application = await pool.query(
      `
      SELECT *
      FROM driver_applications
      WHERE id = $1
      `,
      [applicationId],
    );

    if (application.rows.length === 0) {
      return res.status(404).json({
        error: "Application not found",
      });
    }

    const appData = application.rows[0];

    // Create a secure one-time password setup token
    const setupToken = crypto.randomBytes(32).toString("hex");

    // Token expires after 24 hours
    const setupExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await pool.query(
      `
  INSERT INTO drivers
  (
    full_name,
    phone,
    operating_town,
    status,
    password,
    role,
    vehicle_type,
    vehicle_color,
    license_plate,
    referral_code,
    profile_image,
    residential_address,
    id_passport_number,
    password_setup_token,
    password_setup_expires
  )
  VALUES
  (
    $1,
    $2,
    $12,
    'Offline',
    NULL,
    'driver',
    $3,
    $4,
    $5,
    $6,
    $7,
    $8,
    $9,
    $10,
    $11
  )
  `,
      [
        appData.full_name,
        appData.phone,
        appData.vehicle_type,
        appData.vehicle_color,
        appData.license_plate,
        appData.referral_code,
        appData.profile_image,
        appData.residential_address,
        appData.id_passport_number,
        setupToken,
        setupExpires,
        appData.operating_town || "Upington",
      ],
    );
    await pool.query(
      `
      UPDATE driver_applications
      SET status = 'Approved'
      WHERE id = $1
      `,
      [applicationId],
    );

    const setupLink = `https://routex-frontend.onrender.com/driver-set-password?token=${setupToken}`;

    // Send the approved driver their RouteX account setup link
    try {
      await sendWhatsAppDriverApproved(
        appData.phone,
        appData.full_name,
        setupLink,
      );

      console.log(`DRIVER APPROVAL WHATSAPP SENT TO: ${appData.full_name}`);
    } catch (whatsappError) {
      console.error("DRIVER APPROVAL WHATSAPP FAILED:", whatsappError);
    }

    res.json({
      message: "Application approved",
      setup_link: setupLink,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/admin/applications/:id/reject", async (req, res) => {
  try {
    const applicationId = req.params.id;

    await pool.query(
      `
      UPDATE driver_applications
      SET status = 'Rejected'
      WHERE id = $1
      `,
      [applicationId],
    );

    res.json({
      message: "Application rejected",
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});
// =====================================
// ROUTEX PACKAGE DELIVERY
// Shared fares, signed quotes and passenger-authenticated bookings.
// =====================================

function packageDeliveryCoordinate(value, min, max) {
  return value !== undefined && value !== null &&
    String(value).trim() !== "" && Number.isFinite(Number(value)) &&
    Number(value) >= min && Number(value) <= max;
}

function packageDeliveryValidCoordinates(data) {
  return packageDeliveryCoordinate(data.pickup_lat, -90, 90) &&
    packageDeliveryCoordinate(data.pickup_lng, -180, 180) &&
    packageDeliveryCoordinate(data.dropoff_lat, -90, 90) &&
    packageDeliveryCoordinate(data.dropoff_lng, -180, 180);
}

function parsePackageDeliverySchedule(value) {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    const error = new Error("A valid scheduled collection date and time are required.");
    error.statusCode = 400;
    throw error;
  }
  const date = new Date(`${value}:00+02:00`);
  // Detect impossible calendar dates (e.g. 31 February) that JS normalises.
  if (!Number.isFinite(date.getTime()) ||
      new Date(date.getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 16) !== value ||
      date <= new Date()) {
    const error = new Error("Scheduled collection must be a valid future date and time.");
    error.statusCode = 400;
    throw error;
  }
  return date;
}

async function calculatePackageDeliveryFare({
  delivery_type, pickup_area, dropoff_area, pickup_lat, pickup_lng,
  dropoff_lat, dropoff_lng, scheduled_pickup_at,
}) {
  if (!["now", "scheduled"].includes(delivery_type)) {
    const error = new Error("Invalid delivery type.");
    error.statusCode = 400;
    throw error;
  }
  if (!packageDeliveryValidCoordinates({ pickup_lat, pickup_lng, dropoff_lat, dropoff_lng })) {
    const error = new Error("Valid collection and delivery coordinates are required.");
    error.statusCode = 400;
    throw error;
  }

  const pickupAt = delivery_type === "scheduled"
    ? parsePackageDeliverySchedule(scheduled_pickup_at)
    : new Date();

  const routeFare = await calculateRouteXFare({
    passengerPricing: true,
    pickup_area, dropoff_area, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
  });
  const nightPricing = calculateRouteXNightFare(Number(routeFare.fare), pickupAt, true, false, false);

  // Driver availability is independent of delivery pricing.
  let driverAvailable = delivery_type === "scheduled";

  if (delivery_type === "now") {
    const availability = await pool.query(`
      SELECT EXISTS (
        SELECT 1
        FROM public.drivers d
        WHERE d.status = 'Available'
          AND d.is_online = true
          AND d.last_online_at > NOW() - INTERVAL '30 minutes'
          AND NOT EXISTS (
            SELECT 1
            FROM public.trip_bookings tb
            WHERE tb.assigned_driver_id = d.id
              AND tb.trip_status IN ('Accepted', 'In Progress')
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.package_deliveries pd
            WHERE pd.driver_id = d.id
              AND pd.status IN ('accepted', 'collected', 'in_transit')
          )
      ) AS available
    `);

    driverAvailable = availability.rows[0]?.available === true;
  }

  // Collection surcharges are disabled.
  const pickupSurcharge = 0;
  const fareAmount = Number(nightPricing.journey_fare);
  if (!Number.isFinite(fareAmount) || fareAmount <= 0) {
    const error = new Error("Unable to calculate delivery fare.");
    error.statusCode = 400;
    throw error;
  }
  return {
    ...routeFare,
    delivery_type,
    scheduled_pickup_at: delivery_type === "scheduled" ? pickupAt.toISOString() : null,
    night_surcharge: nightPricing.night_surcharge,
    night_percentage: nightPricing.night_percentage,
    night_minimum_fare: nightPricing.night_minimum_fare,
    journey_fare: nightPricing.journey_fare,
    pickup_surcharge: pickupSurcharge,
    pickup_distance_km: null,
    quote_status: driverAvailable ? "confirmed" : "provisional",
    pickup_fee_available: driverAvailable,
    booking_allowed: driverAvailable,
    fare_amount: fareAmount,
    currency: "ZAR",
  };
}

function authenticatePackagePassenger(req, res, next) {
  const secret = process.env.PASSENGER_JWT_SECRET;
  if (!secret) {
    return res.status(503).json({ error: "Passenger authentication is temporarily unavailable." });
  }
  const match = /^Bearer (.+)$/i.exec(String(req.headers.authorization || ""));
  if (!match) {
    return res.status(401).json({ error: "Please sign in to continue." });
  }
  try {
    const identity = jwt.verify(match[1], secret, { algorithms: ["HS256"] });
    const passengerId = Number(identity.passengerId);
    if (identity.role !== "passenger" || !Number.isSafeInteger(passengerId) || passengerId <= 0) {
      return res.status(403).json({ error: "Passenger access required." });
    }
    req.authenticatedPassengerId = passengerId;
    return next();
  } catch {
    return res.status(401).json({ error: "Passenger session expired. Please sign in again." });
  }
}

// Fare quote: a provisional estimate cannot be booked.
// A confirmed quote includes a short-lived signed token for explicit acceptance.
registerPushRoutes(app, authenticateDriver, authenticatePackagePassenger);

app.get("/package-deliveries/calculate-fare", async (req, res) => {
  try {
    const delivery_type = req.query.delivery_type || "now";
    const { pickup_area, dropoff_area, pickup_lat, pickup_lng,
      dropoff_lat, dropoff_lng, scheduled_pickup_at } = req.query;
    const fare = await calculatePackageDeliveryFare({
      delivery_type, pickup_area, dropoff_area, pickup_lat, pickup_lng,
      dropoff_lat, dropoff_lng, scheduled_pickup_at,
    });
    const quoteToken = fare.booking_allowed
      ? signRouteXFareQuote({
          purpose: "package_delivery",
          delivery_type,
          pickup_area: String(pickup_area || ""),
          dropoff_area: String(dropoff_area || ""),
          pickup_lat: Number(pickup_lat),
          pickup_lng: Number(pickup_lng),
          dropoff_lat: Number(dropoff_lat),
          dropoff_lng: Number(dropoff_lng),
          scheduled_pickup_at: fare.scheduled_pickup_at,
          fare_amount: fare.fare_amount,
          expires_at: Date.now() + ROUTEX_FARE_QUOTE_TTL_MS,
        })
      : null;
    return res.json({ ...fare, fare_quote_token: quoteToken });
  } catch (error) {
    console.error("PACKAGE DELIVERY FARE ERROR:", error);
    return res.status(error.statusCode || 500).json({
      error: error.statusCode ? error.message : "Unable to calculate package delivery fare.",
    });
  }
});

app.post("/package-deliveries", authenticatePackagePassenger, async (req, res) => {
  try {
    const passenger_id = req.authenticatedPassengerId;
    const {
      delivery_type, pickup_area, dropoff_area, pickup_address, pickup_lat,
      pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
      parcel_description, parcel_size, recipient_name, recipient_phone,
      scheduled_pickup_at, fare_quote_token, accepted_fare_amount,
    } = req.body || {};

    const requiredText = (value, max) =>
      typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
    if (!requiredText(pickup_address, 500) || !requiredText(dropoff_address, 500) ||
        !requiredText(parcel_description, 1000) || !requiredText(recipient_name, 150) ||
        !requiredText(recipient_phone, 30)) {
      return res.status(400).json({ error: "Required delivery information is missing or too long." });
    }
    if (!["now", "scheduled"].includes(delivery_type) ||
        !["small", "medium"].includes(parcel_size)) {
      return res.status(400).json({ error: "Invalid delivery type or parcel size." });
    }
    if (!packageDeliveryValidCoordinates({ pickup_lat, pickup_lng, dropoff_lat, dropoff_lng })) {
      return res.status(400).json({ error: "Valid collection and delivery coordinates are required." });
    }
    const scheduledPickup = delivery_type === "scheduled"
      ? parsePackageDeliverySchedule(scheduled_pickup_at) : null;

    // Require the passenger to submit the exact confirmed quote they accepted.
    const acceptedFare = Number(accepted_fare_amount);
    if (accepted_fare_amount == null || !Number.isFinite(acceptedFare) || acceptedFare <= 0) {
      return res.status(400).json({ error: "Please review and accept a confirmed delivery fare." });
    }
    let quote;
    try { quote = verifyRouteXFareQuote(fare_quote_token); }
    catch { quote = null; }
    const sameCoordinate = (a, b) =>
      Number.isFinite(Number(a)) && Number.isFinite(Number(b)) &&
      Math.abs(Number(a) - Number(b)) < 0.000001;
    const quoteMatches = quote && quote.purpose === "package_delivery" &&
      quote.delivery_type === delivery_type &&
      quote.pickup_area === String(pickup_area || "") &&
      quote.dropoff_area === String(dropoff_area || "") &&
      sameCoordinate(quote.pickup_lat, pickup_lat) &&
      sameCoordinate(quote.pickup_lng, pickup_lng) &&
      sameCoordinate(quote.dropoff_lat, dropoff_lat) &&
      sameCoordinate(quote.dropoff_lng, dropoff_lng) &&
      quote.scheduled_pickup_at === (scheduledPickup ? scheduledPickup.toISOString() : null) &&
      Number.isFinite(Number(quote.fare_amount)) && Number(quote.fare_amount) > 0 &&
      Math.abs(Number(quote.fare_amount) - acceptedFare) < 0.01;
    if (!quoteMatches) {
      return res.status(409).json({
        error: "Delivery quote expired or changed. Please review a new quote before booking.",
        quote_expired: true,
      });
    }

    // Recheck the live pickup fee and night pricing before saving the booking.
    const deliveryFare = await calculatePackageDeliveryFare({
      delivery_type, pickup_area, dropoff_area, pickup_lat, pickup_lng,
      dropoff_lat, dropoff_lng, scheduled_pickup_at,
    });
    if (!deliveryFare.booking_allowed) {
      return res.status(409).json({
        error: "No driver is currently available for an immediate delivery. Please try again later or schedule a delivery.",
        quote_status: "provisional", estimated_fare: deliveryFare.fare_amount,
      });
    }
    if (Math.abs(Number(deliveryFare.fare_amount) - acceptedFare) >= 0.01) {
      return res.status(409).json({
        error: "The delivery fare has changed. Please review the new price before booking.",
        fare_changed: true, updated_fare: deliveryFare.fare_amount,
      });
    }

    // The recipient must give this one-time PIN to the driver at handover.
    // Only the passenger receives the plaintext PIN; never return it to drivers.
    const deliveryPin = String(crypto.randomInt(100000, 1000000));
    const deliveryPinHash = crypto.createHash("sha256").update(deliveryPin).digest("hex");

    const result = await pool.query(`
      INSERT INTO public.package_deliveries (
        passenger_id, delivery_type, pickup_address, pickup_lat, pickup_lng,
        dropoff_address, dropoff_lat, dropoff_lng, parcel_description,
        parcel_size, recipient_name, recipient_phone, scheduled_pickup_at,
        fare_amount, status, delivery_pin_hash
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pending',$15
      ) RETURNING id, delivery_type, fare_amount, status, scheduled_pickup_at, created_at
    `, [
      passenger_id, delivery_type, pickup_address.trim(), Number(pickup_lat),
      Number(pickup_lng), dropoff_address.trim(), Number(dropoff_lat),
      Number(dropoff_lng), parcel_description.trim(), parcel_size,
      recipient_name.trim(), recipient_phone.trim(), scheduledPickup, acceptedFare, deliveryPinHash,
    ]);
    void notifyDriverOpportunity("delivery", result.rows[0].id);

    return res.status(201).json({
      message: "Package delivery request created. Save the handover PIN and share it with the recipient.", delivery: result.rows[0], delivery_pin: deliveryPin,
    });
  } catch (error) {
    console.error("PACKAGE DELIVERY BOOKING ERROR:", error);
    if (error.code === "23503") {
      return res.status(400).json({ error: "Passenger account was not found." });
    }
    return res.status(error.statusCode || 500).json({
      error: error.statusCode ? error.message : "Unable to create package delivery.",
    });
  }
});


// Passenger package history: authenticated owner only, with assigned driver details.
// The PIN hash is never returned; the one-time PIN is shown at booking confirmation.
app.get("/passenger/package-deliveries", authenticatePackagePassenger, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT p.id, p.delivery_type, p.pickup_address, p.pickup_lat, p.pickup_lng,
             p.dropoff_address, p.dropoff_lat, p.dropoff_lng, p.parcel_description,
             p.parcel_size, p.recipient_name, p.scheduled_pickup_at, p.fare_amount,
             p.status, p.driver_id, p.created_at, p.accepted_at, p.collected_at,
             p.delivered_at,
             d.full_name AS driver_name, d.phone AS driver_phone,
             d.profile_image AS driver_profile_image, d.vehicle_type,
             d.vehicle_color, d.license_plate, d.current_lat AS driver_lat,
             d.current_lng AS driver_lng
      FROM public.package_deliveries p
      LEFT JOIN public.drivers d ON d.id = p.driver_id
      WHERE p.passenger_id = $1
      ORDER BY p.created_at DESC, p.id DESC LIMIT 100
    `, [req.authenticatedPassengerId]);
    return res.json(result.rows);
  } catch (error) {
    console.error("PASSENGER PACKAGE HISTORY ERROR:", error);
    return res.status(500).json({ error: "Unable to load package deliveries." });
  }
});

// Passenger-only PIN replacement. The old PIN becomes invalid atomically.
// The plaintext PIN is returned once and never written to logs or driver responses.
app.post("/passenger/package-deliveries/:id/cancel", authenticatePackagePassenger, async (req, res) => {
  const deliveryId = Number(req.params.id);

  if (!Number.isSafeInteger(deliveryId) || deliveryId <= 0) {
    return res.status(400).json({ error: "Invalid delivery reference." });
  }

  try {
    const result = await pool.query(`
      UPDATE public.package_deliveries
      SET status = 'cancelled'
      WHERE id = $1
        AND passenger_id = $2
        AND status = 'pending'
        AND driver_id IS NULL
        AND accepted_at IS NULL
      RETURNING id, status
    `, [deliveryId, req.authenticatedPassengerId]);

    if (result.rowCount !== 1) {
      return res.status(409).json({
        error: "This delivery is no longer available for cancellation."
      });
    }

    return res.json({
      success: true,
      message: "Delivery cancelled successfully.",
      delivery: result.rows[0]
    });
  } catch (error) {
    console.error("PACKAGE DELIVERY CANCEL ERROR:", error);
    return res.status(500).json({
      error: "Unable to cancel delivery."
    });
  }
});

app.post("/passenger/package-deliveries/:id/reset-pin", authenticatePackagePassenger, async (req, res) => {
  const deliveryId = Number(req.params.id);
  if (!Number.isSafeInteger(deliveryId) || deliveryId <= 0) {
    return res.status(400).json({ error: "Invalid delivery reference." });
  }

  try {
    const pin = String(crypto.randomInt(100000, 1000000));
    const pinHash = crypto.createHash("sha256").update(pin).digest("hex");

    const result = await pool.query(`
      UPDATE public.package_deliveries
      SET delivery_pin_hash = $1
      WHERE id = $2
        AND passenger_id = $3
        AND status IN ('pending', 'accepted', 'collected', 'in_transit')
      RETURNING id
    `, [pinHash, deliveryId, req.authenticatedPassengerId]);

    if (result.rowCount !== 1) {
      return res.status(404).json({
        error: "Active delivery not found, or this delivery cannot have its PIN reset.",
      });
    }

    res.set("Cache-Control", "no-store");
    return res.json({
      success: true,
      pin,
      message: "New handover PIN generated. The previous PIN is no longer valid.",
    });
  } catch (error) {
    console.error("PACKAGE PIN RESET ERROR:", error.message);
    return res.status(500).json({ error: "Unable to reset the handover PIN." });
  }
});

// =====================================
// PACKAGE DELIVERY — DRIVER WORKFLOW
// =====================================
// Only authenticated drivers can view and act on deliveries.
// Scheduled deliveries are visible and available for acceptance immediately after booking.
app.get("/driver/package-deliveries/available", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT pd.id, pd.delivery_type, pd.pickup_address, pd.pickup_lat, pd.pickup_lng,
             pd.dropoff_address, pd.dropoff_lat, pd.dropoff_lng, pd.parcel_description,
             pd.parcel_size, pd.scheduled_pickup_at, pd.fare_amount, pd.created_at,
             p.full_name AS passenger_name,
             p.phone AS passenger_phone,
             p.profile_image AS passenger_profile_image
      FROM public.package_deliveries pd
      LEFT JOIN public.passengers p ON p.id = pd.passenger_id
      WHERE pd.status = 'pending' AND pd.driver_id IS NULL

      ORDER BY CASE WHEN pd.delivery_type = 'now' THEN 0 ELSE 1 END,
               pd.scheduled_pickup_at NULLS FIRST, pd.created_at
      LIMIT 50
    `);
    return res.json(result.rows);
  } catch (error) {
    console.error("PACKAGE DELIVERY AVAILABLE ERROR:", error);
    return res.status(500).json({ error: "Unable to load available deliveries." });
  }
});

app.get("/driver/package-deliveries/mine", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, delivery_type, pickup_address, pickup_lat, pickup_lng,
             dropoff_address, dropoff_lat, dropoff_lng, parcel_description,
             parcel_size, recipient_name, recipient_phone, scheduled_pickup_at,
             fare_amount, status, accepted_at, collected_at, delivered_at
      FROM public.package_deliveries
      WHERE driver_id = $1
      ORDER BY CASE WHEN status = 'delivered' THEN 1 ELSE 0 END, id DESC
      LIMIT 100
    `, [req.authenticatedDriverId]);
    return res.json(result.rows);
  } catch (error) {
    console.error("PACKAGE DELIVERY MINE ERROR:", error);
    return res.status(500).json({ error: "Unable to load your deliveries." });
  }
});

app.post("/driver/package-deliveries/:id/accept", authenticateDriver, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const driverResult = await client.query(`
      SELECT id FROM drivers WHERE id = $1 AND status = 'Available'
        AND is_online = true AND last_online_at > NOW() - INTERVAL '30 minutes' FOR UPDATE
    `, [req.authenticatedDriverId]);
    if (!driverResult.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Go online and become available before accepting a delivery." });
    }
    const activeRide = await client.query(`
      SELECT 1 FROM trip_bookings WHERE assigned_driver_id = $1
        AND trip_status IN ('Accepted', 'In Progress') LIMIT 1
    `, [req.authenticatedDriverId]);
    const activeParcel = await client.query(`
      SELECT 1 FROM public.package_deliveries WHERE driver_id = $1
        AND status IN ('accepted', 'collected', 'in_transit') LIMIT 1
    `, [req.authenticatedDriverId]);
    if (activeRide.rows.length || activeParcel.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Complete your active trip or delivery first." });
    }
    const result = await client.query(`
      UPDATE public.package_deliveries
      SET driver_id = $2, status = 'accepted', accepted_at = NOW()
      WHERE id = $1 AND status = 'pending' AND driver_id IS NULL

      RETURNING id, passenger_id, delivery_type, pickup_address, pickup_lat,
                pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
                recipient_name, recipient_phone, parcel_description,
                parcel_size, scheduled_pickup_at, fare_amount, status
    `, [req.params.id, req.authenticatedDriverId]);
    if (!result.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "This delivery is no longer available for acceptance." });
    }
    await client.query(`UPDATE drivers SET status = 'Busy' WHERE id = $1`,
      [req.authenticatedDriverId]);
    await client.query("COMMIT");

    void sendAccountPush({
      role: "passenger",
      accountId: result.rows[0].passenger_id,
      title: "RouteX - Delivery accepted",
      body: "A driver accepted your delivery. Open RouteX for details.",
      type: "delivery_accepted",
      entityId: result.rows[0].id
    }).catch(() => {});

    return res.json({ message: "Delivery accepted. Navigate to the collection address.", delivery: result.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("PACKAGE DELIVERY ACCEPT ERROR:", error);
    return res.status(500).json({ error: "Unable to accept delivery." });
  } finally { client.release(); }
});

app.post("/driver/package-deliveries/:id/collect", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
      UPDATE public.package_deliveries
      SET status = 'collected', collected_at = NOW()
      WHERE id = $1 AND driver_id = $2 AND status = 'accepted'
      RETURNING id, status, dropoff_address, dropoff_lat, dropoff_lng,
                recipient_name, recipient_phone
    `, [req.params.id, req.authenticatedDriverId]);
    if (!result.rows.length) return res.status(409).json({ error: "Delivery cannot be collected in its current state." });
    return res.json({ message: "Parcel collected. Navigate to the recipient.", delivery: result.rows[0] });
  } catch (error) {
    console.error("PACKAGE DELIVERY COLLECT ERROR:", error);
    return res.status(500).json({ error: "Unable to mark parcel collected." });
  }
});

app.post("/driver/package-deliveries/:id/in-transit", authenticateDriver, async (req, res) => {
  try {
    const result = await pool.query(`
      UPDATE public.package_deliveries SET status = 'in_transit'
      WHERE id = $1 AND driver_id = $2 AND status = 'collected'
      RETURNING id, status
    `, [req.params.id, req.authenticatedDriverId]);
    if (!result.rows.length) return res.status(409).json({ error: "Collect the parcel before starting delivery." });
    return res.json({ delivery: result.rows[0] });
  } catch (error) {
    console.error("PACKAGE DELIVERY IN TRANSIT ERROR:", error);
    return res.status(500).json({ error: "Unable to start delivery." });
  }
});

app.post("/driver/package-deliveries/:id/complete", authenticateDriver, async (req, res) => {
  const pin = String(req.body?.delivery_pin || "").trim();
  if (!/^\d{6}$/.test(pin)) return res.status(400).json({ error: "Enter the recipient's six-digit delivery PIN." });
  const suppliedHash = crypto.createHash("sha256").update(pin).digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(`
      UPDATE public.package_deliveries
      SET status = 'delivered', delivered_at = NOW(), pin_verified_at = NOW()
      WHERE id = $1 AND driver_id = $2
        AND status IN ('collected', 'in_transit')
        AND delivery_pin_hash = $3
      RETURNING id, status, fare_amount, delivered_at
    `, [req.params.id, req.authenticatedDriverId, suppliedHash]);
    if (!result.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Incorrect PIN or delivery is not ready for completion." });
    }
    await client.query(`
      UPDATE drivers SET status = CASE WHEN is_online = true THEN 'Available' ELSE 'Offline' END
      WHERE id = $1 AND status = 'Busy'
    `, [req.authenticatedDriverId]);
    await client.query("COMMIT");
    return res.json({ message: "Parcel delivered and recipient PIN verified.", delivery: result.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("PACKAGE DELIVERY COMPLETE ERROR:", error);
    return res.status(500).json({ error: "Unable to complete delivery." });
  } finally { client.release(); }
});


// ===== RouteX negotiated regional fares (feature gated; no booking confirmation yet) =====
// RouteX secure passenger-driver messaging.
require("./routexChat")(
  app,
  pool,
  authenticatePackagePassenger,
  authenticateDriver
);

function authenticateFarePassenger(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    const data = jwt.verify(token, process.env.PASSENGER_JWT_SECRET, { algorithms: ['HS256'] });
    if (data.role !== 'passenger' || !data.passengerId) throw new Error('Invalid passenger');
    req.farePassengerId = String(data.passengerId);
    next();
  } catch { res.status(401).json({ error: 'Passenger login required.' }); }
}
function fareOffersEnabled(req, res, next) {
  if (process.env.ROUTEX_REGIONAL_OFFERS_ENABLED !== 'true')
    return res.status(503).json({ error: 'Regional fare offers are not yet available.' });
  next();
}
function minimumRouteXOffer(category) {
  return category === "xl" ? 100 : 20;
}

function positiveFare(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 20 && n <= 10000 && Math.round(n * 100) === n * 100 ? n : null;
}
const routexFareDistanceSQL = `(6371 * ACOS(LEAST(1, GREATEST(-1,
  COS(RADIANS($1)) * COS(RADIANS(current_lat)) * COS(RADIANS(current_lng) - RADIANS($2)) +
  SIN(RADIANS($1)) * SIN(RADIANS(current_lat)) ))))`;

async function negotiatedPassengerConflict(client, passengerId, pickupAt) {
  const result = await client.query(`SELECT id FROM trip_bookings WHERE passenger_id=$1
    AND ride_type='scheduled' AND scheduled_pickup_at > $2::timestamptz - INTERVAL '30 minutes'
    AND scheduled_pickup_at < $2::timestamptz + INTERVAL '30 minutes'
    AND trip_status IN ('Scheduled','Waiting','Accepted','In Progress') LIMIT 1`, [passengerId,pickupAt]);
  return result.rowCount > 0;
}
function routexScheduledMatchingOpens(pickupAt) {
  // Allow drivers to secure scheduled rides immediately,
  // regardless of the scheduled pickup date.
  return new Date();
}
function negotiatedWindowOpen(request) {
  return request.ride_type !== 'scheduled' || ((
    new Date(request.matching_opens_at).getTime() <= Date.now()

) && new Date(request.scheduled_pickup_at).getTime() > Date.now());
}

app.post('/regional-fare-requests', fareOffersEnabled, authenticateFarePassenger, async (req, res) => {
  try {
    const { fare_quote_token, pickup_address, dropoff_address, passenger_offer } = req.body;
    const offer = positiveFare(passenger_offer);
    if (!offer || !pickup_address?.trim() || !dropoff_address?.trim())
      return res.status(400).json({ error: 'Valid addresses and offer of R20–R10,000 required.' });
    let quote;
    try { quote = verifyRouteXFareQuote(fare_quote_token); } catch { return res.status(409).json({ error: 'Fare quote expired. Refresh the suggested price.' }); }
    if (!quote || !['now','scheduled'].includes(quote.ride_type) || !quote.fare || !Number.isFinite(Number(quote.fare.fare)))
      return res.status(400).json({ error: 'A signed ride quote is required.' });
    const approvedPickupAllowance =
      validateRouteXPickupAllowanceMax(
        req.body.pickup_allowance_max
      );

    const signedPickupAllowanceMax =
      Number(quote.pickup_allowance_max || 0);

    if (
      approvedPickupAllowance === null ||
      approvedPickupAllowance > signedPickupAllowanceMax ||
      (
        approvedPickupAllowance > 0 &&
        !routeXPickupAllowanceEligible(quote)
      )
    ) {
      return res.status(409).json({
        code: "invalid_pickup_allowance",
        error: "Please review and approve your maximum fare."
      });
    }

const scheduledPickup = quote.ride_type === 'scheduled' ? new Date(quote.scheduled_pickup_at) : null;
    if (scheduledPickup && (!Number.isFinite(scheduledPickup.getTime()) || scheduledPickup.getTime() < Date.now() + 300000)) {
      return res.status(400).json({error: 'Scheduled pickup must be at least 5 minutes from now.'});
    }
    const matchingOpens = scheduledPickup ? routexScheduledMatchingOpens(scheduledPickup) : null;
    let stops;

    try {
      stops = normalizeStops(req.body?.stops);
    } catch (error) {
      return res.status(error.statusCode || 400).json({
        error: error.message
      });
    }

    if (!sameStops(quote.stops ?? [], stops)) {
      return res.status(409).json({
        code: "fare_review_required",
        error: "Your route has changed. Refresh your fare quote."
      });
    }

    let offerCapacity = {
      passenger_count: null,
      ride_category: "normal"
    };

    if (isRouteXXLEnabled()) {
      try {
        offerCapacity = getRouteXRideCategory(
          quote.passenger_count
        );
      } catch (error) {
        return res.status(409).json({
          error: "Refresh your fare quote and passenger count."
        });
      }
    }

    if (
      (quote.passenger_count ?? null) !==
        offerCapacity.passenger_count ||
      (quote.ride_category ?? "normal") !==
        offerCapacity.ride_category
    ) {
      return res.status(409).json({
        error: "Passenger capacity or ride category has changed. Refresh your quote."
      });
    }

    if (req.body.passenger_count !== undefined) {
      try {
        const requested = getRouteXRideCategory(
          req.body.passenger_count
        );

        if (
          requested.ride_category !== offerCapacity.ride_category ||
          (isRouteXXLEnabled() &&
            requested.passenger_count !== offerCapacity.passenger_count)
        ) {
          return res.status(409).json({
            error: "Passenger count has changed. Refresh your quote."
          });
        }
      } catch (error) {
        return res.status(400).json({
          error: error.message
        });
      }
    }

    const minimumOfferFare =
      calculateRouteXMinimumOffer(
        quote.fare,
        offerCapacity.ride_category
      );

    if (offer < minimumOfferFare) {
      return res.status(400).json({
        code: "offer_below_minimum",
        minimum_offer_fare: minimumOfferFare,
        error: `The minimum offer for this journey is R${minimumOfferFare}.`
      });
    }

    const coords = ['pickup_lat','pickup_lng','dropoff_lat','dropoff_lng'].map(k => Number(quote[k]));
    if (coords.some(n => !Number.isFinite(n)) || Math.abs(coords[0]) > 90 || Math.abs(coords[2]) > 90 || Math.abs(coords[1]) > 180 || Math.abs(coords[3]) > 180)
      return res.status(400).json({ error: 'Invalid route coordinates.' });
    // Scheduled negotiations use the signed pickup time and matching window.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [Number(req.farePassengerId)]);
      const existing = await client.query(`SELECT id FROM routex_fare_requests WHERE passenger_id=$1 AND status='open' AND expires_at>NOW() LIMIT 1`, [req.farePassengerId]);
      if (existing.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'You already have an active fare offer.', request_id: existing.rows[0].id }); }
      const activeRide = await client.query(`SELECT id FROM trip_bookings WHERE passenger_id=$1 AND ride_type='now' AND trip_status IN ('Waiting','Accepted','In Progress') LIMIT 1`, [req.farePassengerId]);
      if (!scheduledPickup && activeRide.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'You already have an active Ride Now booking.' }); }
      if (scheduledPickup && await negotiatedPassengerConflict(client, req.farePassengerId, scheduledPickup)) {
        await client.query('ROLLBACK');
        return res.status(409).json({error: 'A scheduled ride already exists within 30 minutes.'});
      }
      let expectedLoyaltyDiscount = null;
      let expectedGiveawayRewardId = null;
      let expectedGiveawayDiscount = null;

      if (
        process.env.ROUTEX_GIVEAWAY_ENABLED === "true" &&
        supportsRouteXGiveaway(req)
      ) {
        const reward = await getRouteXGiveawayReward(
          client,
          req.farePassengerId,
          offer,
          scheduledPickup,
          true
        );

        if (reward) {
          if (
            typeof req.body.expected_giveaway_discount !== "number" ||
            req.body.expected_giveaway_discount !== reward.discount ||
            String(req.body.expected_giveaway_reward_id ?? "") !== reward.reward_id
          ) {
            await client.query("ROLLBACK");

            return res.status(409).json({
              code: "fare_review_required",
              error: "Please review your Lucky Friday discount before submitting your offer."
            });
          }

          expectedGiveawayRewardId = reward.reward_id;
          expectedGiveawayDiscount = reward.discount;
          expectedLoyaltyDiscount = 0;

        } else if (
          Number(req.body.expected_giveaway_discount || 0) !== 0 ||
          req.body.expected_giveaway_reward_id != null
        ) {
          await client.query("ROLLBACK");

          return res.status(409).json({
            code: "fare_review_required",
            error: "Your Lucky Friday reward is no longer available."
          });
        }
      } else if (
        Number(req.body.expected_giveaway_discount || 0) !== 0 ||
        req.body.expected_giveaway_reward_id != null
      ) {
        await client.query("ROLLBACK");

        return res.status(409).json({
          code: "fare_review_required",
          error: "Lucky Friday is currently unavailable."
        });
      }

      if (
        expectedGiveawayRewardId === null &&
        isRouteXLoyaltyEnabledFor(req.farePassengerId)
      ) {
        const reward = await client.query(`
          SELECT reward_amount
          FROM public.routex_loyalty_rewards
          WHERE passenger_id = $1
            AND status = 'available'
            AND reward_amount <= $2
          ORDER BY milestone_rides ASC
          LIMIT 1
          FOR UPDATE
        `, [req.farePassengerId, offer]);

        expectedLoyaltyDiscount = Number(reward.rows[0]?.reward_amount || 0);

        if (
          typeof req.body.expected_loyalty_discount !== 'number' ||
          req.body.expected_loyalty_discount !== expectedLoyaltyDiscount
        ) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            code: 'fare_review_required',
            error: 'Your loyalty discount has changed. Please review your offer.'
          });
        }
      }

      const result = await client.query(`INSERT INTO routex_fare_requests
        (passenger_id,pickup_address,dropoff_address,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,suggested_fare,passenger_offer,expires_at,expected_loyalty_discount,passenger_count,ride_category,intermediate_stops,expected_giveaway_reward_id,expected_giveaway_discount,ride_type,scheduled_pickup_at,matching_opens_at,pickup_allowance_max,minimum_offer_fare)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($17::timestamptz,NOW() + INTERVAL '15 minutes'),$10,$11,$12,$13::jsonb,$14,$15,$16,$17,$18,$19,$20)
        RETURNING id,status,expires_at,suggested_fare,passenger_offer,pickup_allowance_max,minimum_offer_fare,expected_loyalty_discount,passenger_count,ride_category,intermediate_stops,expected_giveaway_reward_id,expected_giveaway_discount,ride_type,scheduled_pickup_at,matching_opens_at`,
        [req.farePassengerId,pickup_address.trim().slice(0,300),dropoff_address.trim().slice(0,300),...coords,Number(quote.fare.fare),offer,expectedLoyaltyDiscount,offerCapacity.passenger_count,offerCapacity.ride_category,JSON.stringify(stops),expectedGiveawayRewardId,expectedGiveawayDiscount,quote.ride_type,scheduledPickup,matchingOpens,approvedPickupAllowance,minimumOfferFare]);
      await client.query('COMMIT');

      if (!scheduledPickup) {
        void notifyDriverOpportunity("fare", result.rows[0].id);
      }

      return res.status(201).json(result.rows[0]);
    } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  } catch(e) { console.error('REGIONAL FARE CREATE',e); return res.status(500).json({error:'Unable to create fare request.'}); }
});

app.get('/regional-fare-requests/mine', fareOffersEnabled, authenticateFarePassenger, async (req,res) => {
  try {
    const data = await pool.query(`SELECT r.*, COALESCE(
        json_agg(json_build_object(
          'id', o.id,
          'driver_id', o.driver_id,
          'driver_name', d.full_name,
          'driver_profile_image', d.profile_image,
          'offered_fare', o.offered_fare,
          'response', o.response,
          'status', o.status
        )) FILTER (WHERE o.id IS NOT NULL), '[]'
      ) AS offers
      FROM routex_fare_requests r
      LEFT JOIN routex_driver_offers o ON o.request_id = r.id
      LEFT JOIN public.drivers d ON d.id = o.driver_id
      WHERE r.passenger_id=$1 AND (COALESCE(r.ride_type,'now')='now' OR $2::boolean) GROUP BY r.id ORDER BY r.created_at DESC LIMIT 15`,[req.farePassengerId, req.query.supports_scheduled_offers === '1']);
    let loyaltyDiscount = 0;

    if (isRouteXLoyaltyEnabledFor(req.farePassengerId)) {
      const reward = await pool.query(`
        SELECT reward_amount
        FROM public.routex_loyalty_rewards
        WHERE passenger_id = $1
          AND status = 'available'
        ORDER BY milestone_rides ASC
        LIMIT 1
      `, [req.farePassengerId]);

      loyaltyDiscount = Number(reward.rows[0]?.reward_amount || 0);
    }

    const giveawayEnabled =
      process.env.ROUTEX_GIVEAWAY_ENABLED === "true" &&
      supportsRouteXGiveaway(req);

    const giveawayReward = giveawayEnabled
      ? await getRouteXGiveawayReward(
          pool,
          req.farePassengerId,
          Number.MAX_SAFE_INTEGER
        )
      : null;

    res.json(data.rows.map(request => ({
      ...request,
      loyalty_discount: loyaltyDiscount,
      offers: (request.offers || []).map(offer => {
        const fare = Number(offer.offered_fare);
        const discount = loyaltyDiscount > 0 && loyaltyDiscount <= fare
          ? loyaltyDiscount
          : 0;

        const giveawayDiscount =
          giveawayReward &&
          (!request.scheduled_pickup_at || new Date(giveawayReward.expires_at) > new Date(request.scheduled_pickup_at)) &&
          request.status === "open" &&
          new Date(request.expires_at).getTime() > Date.now() &&
          offer.status === "active" &&
          ["accept", "counter"].includes(offer.response) &&
          Number.isFinite(fare) &&
          fare > 0
            ? Math.min(fare, giveawayReward.discount)
            : 0;

        return {
          ...offer,
          loyalty_discount: discount,
          passenger_amount: fare - discount,
          ...(giveawayEnabled ? {
            giveaway_reward_id: giveawayDiscount > 0
              ? giveawayReward.reward_id
              : null,
            giveaway_discount: giveawayDiscount,
            giveaway_expires_at: giveawayDiscount > 0
              ? giveawayReward.expires_at
              : null,
            giveaway_passenger_amount: fare - giveawayDiscount
          } : {})
        };
      })
    })));
  } catch(e) { console.error(e); res.status(500).json({error:'Unable to load offers.'}); }
});

app.get('/driver/regional-fare-requests', fareOffersEnabled, authenticateDriver, async (req, res) => {
  try {
    const driver = await pool.query(
      `SELECT id, current_lat, current_lng, location_updated_at
       FROM drivers
       WHERE id = $1
         AND status = 'Available'
         AND is_online = true
         AND current_lat IS NOT NULL
         AND current_lng IS NOT NULL
         AND (
           last_online_at IS NULL
           OR last_online_at > NOW() - INTERVAL '2 minutes'
         )`,
      [req.authenticatedDriverId]
    );

    if (!driver.rowCount) {
      return res.json([]);
    }

    const { current_lat, current_lng } = driver.rows[0];

    // Get available requests, excluding offers declined by this driver
    const rows = await pool.query(
      `SELECT
         r.id,
         r.pickup_address,
         r.dropoff_address,
         r.pickup_lat,
         r.pickup_lng,
         r.dropoff_lat,
         r.dropoff_lng,
         r.suggested_fare,
         r.passenger_count,
         r.ride_category,
         r.intermediate_stops,
         r.passenger_offer,
          r.pickup_allowance_max,
          r.minimum_offer_fare,
         r.expires_at,
         r.created_at, r.ride_type, r.scheduled_pickup_at, r.matching_opens_at,
         o.response AS my_response,
         o.offered_fare AS my_fare,
         o.status AS my_status,
         p.full_name AS passenger_name,
         p.profile_image AS passenger_profile_image
       FROM routex_fare_requests r
       LEFT JOIN public.passengers p
         ON p.id = r.passenger_id
       LEFT JOIN routex_driver_offers o
         ON o.request_id = r.id
         AND o.driver_id = $3
       WHERE r.status = 'open'
         AND r.expires_at > NOW()
         AND (COALESCE(r.ride_type,'now') = 'now' OR ($4::boolean AND (
    r.matching_opens_at <= NOW()
) AND r.scheduled_pickup_at > NOW()))
         AND EXISTS (
           SELECT 1 FROM public.drivers capacity_driver
           WHERE capacity_driver.id = $3
             AND (
               (
                 r.passenger_count IS NULL
                 AND r.ride_category = 'normal'
               )
               OR (
                 capacity_driver.passenger_capacity >= r.passenger_count
                 AND (
                   (r.ride_category = 'normal'
                     AND r.passenger_count BETWEEN 1 AND 4)
                   OR
                   (r.ride_category = 'xl'
                     AND r.passenger_count BETWEEN 5 AND 6
                     AND capacity_driver.xl_approved = true)
                 )
               )
             )
         )

         -- Hide requests declined by this driver
         AND (
           o.id IS NULL
           OR o.status <> 'rejected'
         )

         -- Only show requests within 30 km of the driver
         AND (
           6371 * ACOS(
             LEAST(1, GREATEST(-1,
               COS(RADIANS($1)) *
               COS(RADIANS(r.pickup_lat)) *
               COS(RADIANS(r.pickup_lng) - RADIANS($2)) +
               SIN(RADIANS($1)) *
               SIN(RADIANS(r.pickup_lat))
             ))
           )
         ) <= 30

       ORDER BY r.created_at DESC
       LIMIT 30`,
      [current_lat, current_lng, req.authenticatedDriverId, req.query.supports_scheduled_offers === "1"]
    );

    const results = await Promise.all(rows.rows.map(request => routeXDriverDistanceFields(driver.rows[0], request)));
    return res.json(results);

  } catch (error) {
    console.error("Regional fare requests error:", error);

    return res.status(500).json({
      error: 'Unable to load regional requests.'
    });
  }
});

async function saveNegotiatedRouteXStops(client, bookingId, request) {
  const stops = request.intermediate_stops ?? [];

  if (!Array.isArray(stops) || stops.length > 3) {
    throw new Error("Invalid stored negotiated route.");
  }

  for (let index = 0; index < stops.length; index++) {
    const stop = stops[index];

    if (
      !stop ||
      stop.stop_order !== index + 1 ||
      typeof stop.address !== "string" ||
      !stop.address.trim() ||
      stop.address.length > 500 ||
      !Number.isFinite(stop.lat) ||
      !Number.isFinite(stop.lng) ||
      Math.abs(stop.lat) > 90 ||
      Math.abs(stop.lng) > 180
    ) {
      throw new Error("Invalid stored negotiated stop.");
    }

    await client.query(`
      INSERT INTO public.routex_booking_stops (
        booking_id,
        stop_order,
        stop_address,
        stop_area,
        latitude,
        longitude
      )
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      bookingId,
      index + 1,
      stop.address,
      stop.area || null,
      stop.lat,
      stop.lng
    ]);
  }
}

async function applyNegotiatedRideGiveaway(
  client,
  booking,
  expectedRewardId,
  expectedDiscount
) {
  if (process.env.ROUTEX_GIVEAWAY_ENABLED !== "true") {
    throw new Error("Lucky Friday is unavailable.");
  }

  const fare = Number(booking.fare_amount);

  if (
    !Number.isFinite(fare) ||
    fare <= 0 ||
    Number(booking.discount_amount || 0) !== 0
  ) {
    throw new Error("Invalid negotiated giveaway booking.");
  }

  const reward = await getRouteXGiveawayReward(
    client,
    booking.passenger_id,
    fare,
    booking.scheduled_pickup_at || null,
    true
  );

  if (
    !reward ||
    reward.reward_id !== String(expectedRewardId) ||
    Math.abs(reward.discount - Number(expectedDiscount)) > 0.01
  ) {
    const error = new Error(
      "Your Lucky Friday reward has changed. Please review your fare."
    );
    error.code = "fare_review_required";
    throw error;
  }

  const reserved = await client.query(`
    UPDATE public.routex_giveaway_rewards
    SET status = 'reserved',
        booking_id = $1,
        reserved_at = NOW()
    WHERE id = $2
      AND passenger_id = $3
      AND status = 'available'
      AND expires_at > clock_timestamp()
    RETURNING id
  `, [
    booking.id,
    reward.reward_id,
    booking.passenger_id
  ]);

  if (reserved.rowCount !== 1) {
    throw new Error("Unable to reserve negotiated giveaway reward.");
  }

  const updated = await client.query(`
    UPDATE public.trip_bookings
    SET discount_amount = $1,
        passenger_amount = fare_amount - $1,
        promo_code = NULL
    WHERE id = $2
      AND passenger_id = $3
      AND trip_status = 'Accepted'
      AND COALESCE(discount_amount, 0) = 0
    RETURNING *
  `, [
    reward.discount,
    booking.id,
    booking.passenger_id
  ]);

  if (updated.rowCount !== 1) {
    throw new Error("Unable to apply negotiated giveaway reward.");
  }

  return updated.rows[0];
}

async function applyNegotiatedRideLoyalty(client, booking) {
  if (!isRouteXLoyaltyEnabledFor(booking.passenger_id)) {
    return booking;
  }

  const fare = Number(booking.fare_amount);

  if (!Number.isFinite(fare) || fare <= 0) {
    throw new Error("Invalid negotiated booking fare.");
  }

  if (Number(booking.discount_amount || 0) !== 0) {
    return booking;
  }

  const result = await client.query(`
    SELECT id, reward_amount
    FROM public.routex_loyalty_rewards
    WHERE passenger_id = $1
      AND status = 'available'
      AND reward_amount <= $2
    ORDER BY milestone_rides ASC
    LIMIT 1
    FOR UPDATE
  `, [booking.passenger_id, fare]);

  if (!result.rowCount) {
    return booking;
  }

  const reward = result.rows[0];
  const discount = Number(reward.reward_amount);

  if (!Number.isFinite(discount) || discount <= 0 || discount > fare) {
    throw new Error("Invalid loyalty reward amount.");
  }

  const reserved = await client.query(`
    UPDATE public.routex_loyalty_rewards
    SET status = 'reserved',
        booking_id = $1,
        reserved_at = NOW()
    WHERE id = $2
      AND passenger_id = $3
      AND status = 'available'
    RETURNING id
  `, [booking.id, reward.id, booking.passenger_id]);

  if (reserved.rowCount !== 1) {
    throw new Error("Unable to reserve loyalty reward.");
  }

  const updated = await client.query(`
    UPDATE public.trip_bookings
    SET discount_amount = $1,
        passenger_amount = fare_amount - $1
    WHERE id = $2
      AND passenger_id = $3
      AND trip_status = 'Accepted'
      AND COALESCE(discount_amount, 0) = 0
    RETURNING *
  `, [discount, booking.id, booking.passenger_id]);

  if (updated.rowCount !== 1) {
    throw new Error("Unable to apply negotiated loyalty reward.");
  }

  return updated.rows[0];
}

function matchesRegionalRouteAcknowledgement(request, acknowledged) {
  const stops = request.intermediate_stops;

  if (!Array.isArray(stops)) return false;
  if (stops.length === 0) return true;

  return Array.isArray(acknowledged) &&
    acknowledged.length === stops.length &&
    stops.every((stop, i) =>
      acknowledged[i]?.stop_order === Number(stop.stop_order) &&
      acknowledged[i]?.address === stop.address
    );
}

app.post('/driver/regional-fare-requests/:id/respond', fareOffersEnabled, authenticateDriver, async (req,res) => {
  const {response,offered_fare}=req.body;
  if (!['accept','counter','decline'].includes(response)) return res.status(400).json({error:'Invalid response.'});
  const fare = response==='decline' ? 20 : positiveFare(offered_fare);
  if (response==='counter' && !fare) return res.status(400).json({error:'Enter a valid counteroffer.'});
  // Accepting the passenger's exact price confirms the booking immediately.
  // Counteroffers and declines continue through the existing negotiation flow.
  if (response === 'accept') {
    const requestId = Number(req.params.id);
    if (!Number.isSafeInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'Invalid fare request ID.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Match the passenger-confirm endpoint's lock order:
      // passenger advisory lock -> driver row -> fare request row.
      const preliminary = await client.query(
        `SELECT passenger_id FROM routex_fare_requests WHERE id = $1`,
        [requestId]
      );
      if (!preliminary.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Fare request not found.' });
      }
      const passengerId = preliminary.rows[0].passenger_id;
      await client.query('SELECT pg_advisory_xact_lock($1)', [Number(passengerId)]);
      const driverResult = await client.query(`
        SELECT id, current_lat, current_lng, location_updated_at, passenger_capacity, xl_approved FROM drivers
        WHERE id = $1 AND status = 'Available' AND is_online = true
          AND current_lat IS NOT NULL AND current_lng IS NOT NULL
          AND last_online_at > NOW() - INTERVAL '2 minutes'
        FOR UPDATE
      `, [req.authenticatedDriverId]);
      if (!driverResult.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Go online and set Available first.' });
      }
      const requestResult = await client.query(`
        SELECT * FROM routex_fare_requests
        WHERE id = $1 AND passenger_id = $2 FOR UPDATE
      `, [requestId, passengerId]);
      const request = requestResult.rows[0];
      if (!request || request.status !== 'open' ||
          (request.ride_type === "scheduled" && req.body.supports_scheduled_offers !== true) || !negotiatedWindowOpen(request) || request.booking_id != null || new Date(request.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Another driver accepted this fare, or the request expired.' });
      }
      if (!matchesRegionalRouteAcknowledgement(
        request, req.body?.acknowledged_stops
      )) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          code: 'route_acknowledgement_required',
          error: 'Review and confirm all intermediate stops. Refresh your RouteX app if necessary.'
        });
      }

      const d = driverResult.rows[0];

      if (!canDriverAcceptRouteXCapacity(d, request)) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: 'Your vehicle is not approved for this passenger capacity.'
        });
      }
      const distanceResult = await client.query(`
        SELECT (6371 * ACOS(LEAST(1, GREATEST(-1,
          COS(RADIANS($1)) * COS(RADIANS($2)) *
          COS(RADIANS($3) - RADIANS($4)) +
          SIN(RADIANS($1)) * SIN(RADIANS($2))
        )))) AS km
      `, [d.current_lat, request.pickup_lat, d.current_lng, request.pickup_lng]);
      if (Number(distanceResult.rows[0].km) > 30) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Pickup is outside your 30 km service radius.' });
      }
      const agreedFare = Number(request.passenger_offer);

      if (!positiveFare(offered_fare) || Number(offered_fare) !== agreedFare) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          code: 'fare_review_required',
          error: 'The passenger has revised their fare. Please review the updated offer.'
        });
      }
      if (!positiveFare(agreedFare) ||
          agreedFare < getRouteXStoredMinimumOffer(request)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Passenger fare is invalid.' });
      }
      const negotiatedPickupMax =
        Number(request.pickup_allowance_max || 0);

      let negotiatedPickupEstimate = null;
      let negotiatedPickupAllowance = 0;

      if (
        routeXPickupAllowanceEnabled() &&
        request.ride_type === "now" &&
        negotiatedPickupMax > 0
      ) {
        negotiatedPickupEstimate =
          await getRouteXDriverPickupEstimate(
            d,
            request.pickup_lat,
            request.pickup_lng
          );

        if (!negotiatedPickupEstimate) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            code: "pickup_estimate_unavailable",
            error: "Refresh your GPS location and try again."
          });
        }

        negotiatedPickupAllowance =
          negotiatedPickupEstimate.pickup_allowance;

        if (negotiatedPickupAllowance > negotiatedPickupMax) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            code: "pickup_allowance_exceeds_maximum",
            error: "Pickup allowance exceeds the passenger's approved maximum."
          });
        }

        if (
          req.body.accepted_pickup_allowance !==
          negotiatedPickupAllowance
        ) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            code: "pickup_allowance_confirmation_required",
            ...negotiatedPickupEstimate,
            final_fare: agreedFare + negotiatedPickupAllowance,
            error: "Please review the updated pickup allowance."
          });
        }
      }

      const finalAgreedFare =
        agreedFare + negotiatedPickupAllowance;

const previousResponse = await client.query(`
        SELECT id FROM routex_driver_offers
        WHERE request_id = $1 AND driver_id = $2 AND status NOT IN ('superseded', 'passenger_rejected')
        LIMIT 1
      `, [requestId, d.id]);
      if (previousResponse.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'You already responded to this passenger offer.' });
      }
      const activeRide = await client.query(`
        SELECT id FROM trip_bookings WHERE passenger_id = $1
          AND COALESCE(ride_type, 'now') = 'now'
          AND trip_status IN ('Waiting', 'Accepted', 'In Progress') LIMIT 1
      `, [passengerId]);
      const driverRide = {rowCount: await routeXDriverScheduleConflict(client, d.id, request)};
      const driverParcel = await client.query(`
        SELECT id FROM public.package_deliveries WHERE driver_id = $1
          AND status IN ('accepted', 'collected', 'in_transit') LIMIT 1
      `, [d.id]);
      if ((request.ride_type === 'scheduled' ? await negotiatedPassengerConflict(client, passengerId, request.scheduled_pickup_at) : activeRide.rowCount) || driverRide.rowCount || driverParcel.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Passenger or driver already has an active trip or delivery.' });
      }
      const bookingResult = await client.query(`
        INSERT INTO trip_bookings
          (passenger_id, fare_amount, discount_amount, passenger_amount,
           pickup_address, dropoff_address, travel_date,
           booking_status, trip_status, assigned_driver_id,
           pickup_lat, pickup_lng, destination_lat, destination_lng,
           ride_type, accepted_at, passenger_count, ride_category, scheduled_pickup_at, matching_opens_at)
        VALUES ($1,$2,0,$2,$3,$4,(COALESCE($13::timestamptz,NOW()) AT TIME ZONE 'Africa/Johannesburg')::date,
                'Accepted','Accepted',$5,$6,$7,$8,$9,$12,NOW(),$10,$11,$13,$14)
        RETURNING *
      `, [passengerId, agreedFare, request.pickup_address, request.dropoff_address,
          d.id, request.pickup_lat, request.pickup_lng,
          request.dropoff_lat, request.dropoff_lng, request.passenger_count, request.ride_category, request.ride_type || "now", request.scheduled_pickup_at || null, request.matching_opens_at || null]);
      await saveNegotiatedRouteXStops(
        client,
        bookingResult.rows[0].id,
        request
      );

      let booking = bookingResult.rows[0];

      const expectedGiveawayId =
        request.expected_giveaway_reward_id ?? null;

      const expectedGiveawayDiscount =
        Number(request.expected_giveaway_discount || 0);

      const hasGiveaway = expectedGiveawayId !== null;

      if (hasGiveaway) {
        try {
          if (
            !Number.isFinite(expectedGiveawayDiscount) ||
            expectedGiveawayDiscount <= 0 ||
            expectedGiveawayDiscount > agreedFare
          ) {
            throw new Error("Invalid expected giveaway discount.");
          }

          booking = await applyNegotiatedRideGiveaway(
            client,
            booking,
            expectedGiveawayId,
            expectedGiveawayDiscount
          );

        } catch (rewardError) {
          await client.query("ROLLBACK");

          console.error(
            "NEGOTIATED GIVEAWAY ACCEPT:",
            rewardError.message
          );

          return res.status(409).json({
            code: "fare_review_required",
            error: "The passenger needs to review their Lucky Friday reward before this ride can be confirmed."
          });
        }
      } else {
        booking = await applyNegotiatedRideLoyalty(
          client,
          booking
        );
      }

      if (
        !hasGiveaway &&
        (
          isRouteXLoyaltyEnabledFor(passengerId) ||
          Number(request.expected_loyalty_discount || 0) > 0
        )
      ) {
        const expectedDiscount = request.expected_loyalty_discount === null
          || request.expected_loyalty_discount === undefined
          ? null
          : Number(request.expected_loyalty_discount);

        const actualDiscount = Number(booking.discount_amount || 0);

        if (
          expectedDiscount === null ||
          !Number.isFinite(expectedDiscount) ||
          actualDiscount < expectedDiscount
        ) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            code: 'fare_review_required',
            error: 'The passenger needs to review their fare before this booking can be confirmed.'
          });
        }
      }
      if (negotiatedPickupEstimate !== null) {
        const adjustedBooking = await client.query(`
          UPDATE public.trip_bookings
          SET fare_before_pickup_allowance = fare_amount,
              fare_amount = fare_amount + $2::numeric,
              passenger_amount = passenger_amount + $2::numeric,
              pickup_allowance = $2,
              pickup_allowance_max = $3,
              pickup_eta_minutes = $4,
              pickup_distance_km = $5,
              pickup_allowance_locked_at = NOW()
          WHERE id = $1
          RETURNING *
        `, [
          booking.id,
          negotiatedPickupAllowance,
          negotiatedPickupMax,
          negotiatedPickupEstimate.pickup_eta_minutes,
          negotiatedPickupEstimate.pickup_distance_km
        ]);

        if (adjustedBooking.rowCount !== 1) {
          throw new Error("Unable to lock pickup allowance.");
        }

        booking = adjustedBooking.rows[0];
      }

// The unique (request_id, driver_id) offer row may be superseded
      // from a previous negotiation round.
      const offerResult = await client.query(`
        INSERT INTO routex_driver_offers
          (request_id, driver_id, offered_fare, response, status, acknowledged_stops, route_acknowledged_at)
        VALUES ($1, $2, $3, 'accept', 'selected', $4::jsonb, CASE WHEN jsonb_array_length($4::jsonb) > 0 THEN NOW() ELSE NULL END)
        ON CONFLICT (request_id, driver_id) DO UPDATE
          SET offered_fare = EXCLUDED.offered_fare,
              response = 'accept', status = 'selected', acknowledged_stops = EXCLUDED.acknowledged_stops, route_acknowledged_at = EXCLUDED.route_acknowledged_at, updated_at = NOW()
          WHERE routex_driver_offers.status IN ('superseded', 'passenger_rejected')
        RETURNING id
      `, [requestId, d.id, finalAgreedFare, JSON.stringify(Array.isArray(req.body.acknowledged_stops) ? req.body.acknowledged_stops.map(s => ({stop_order: s?.stop_order, address: s?.address})) : [])]);
      if (!offerResult.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'You already responded to this passenger offer.' });
      }
      await client.query(`
        UPDATE routex_driver_offers
        SET status = 'superseded', updated_at = NOW()
        WHERE request_id = $1 AND id <> $2 AND status = 'active'
      `, [requestId, offerResult.rows[0].id]);
      if (negotiatedPickupEstimate !== null) {
        await client.query(`
          UPDATE public.routex_driver_offers
          SET pickup_allowance = $2,
              pickup_eta_minutes = $3,
              pickup_distance_km = $4,
              fare_before_pickup_allowance = $5
          WHERE id = $1
        `, [
          offerResult.rows[0].id,
          negotiatedPickupAllowance,
          negotiatedPickupEstimate.pickup_eta_minutes,
          negotiatedPickupEstimate.pickup_distance_km,
          agreedFare
        ]);
      }

if (request.ride_type !== 'scheduled') await client.query(`UPDATE drivers SET status = 'Busy' WHERE id = $1`, [d.id]);
      await client.query(`
        UPDATE routex_fare_requests
        SET status = 'confirmed', selected_driver_id = $2, agreed_fare = $3,
            booking_id = $4, updated_at = NOW()
        WHERE id = $1
      `, [requestId, d.id, finalAgreedFare, booking.id]);
      await client.query(`
        INSERT INTO notifications (recipient_type, recipient_id, title, message)
        VALUES ('passenger', $1, 'Ride Confirmed',
                'A driver accepted your fare. Your RouteX booking is confirmed.')
      `, [passengerId]);
      await client.query('COMMIT');

      void sendAccountPush({
        role: "passenger",
        accountId: passengerId,
        title: "RouteX - Fare accepted",
        body: "A driver accepted your fare. Open RouteX to view your confirmed ride.",
        type: "fare_accepted",
        entityId: booking.id
      }).catch(() => {});

      return res.status(201).json({
        status: 'confirmed', auto_confirmed: true, booking,
        agreed_fare: finalAgreedFare, driver_id: d.id
      });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      console.error('REGIONAL FARE AUTO ACCEPT ERROR:', error);
      return res.status(500).json({ error: 'Unable to confirm accepted fare.' });
    } finally {
      client.release();
    }
  }
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const driver=await client.query(`SELECT id,current_lat,current_lng,passenger_capacity,xl_approved FROM drivers WHERE id=$1 AND status='Available' AND is_online=true AND current_lat IS NOT NULL AND current_lng IS NOT NULL AND (last_online_at IS NULL OR last_online_at > NOW()-INTERVAL '2 minutes') FOR UPDATE`,[req.authenticatedDriverId]);
    if (!driver.rowCount) {await client.query('ROLLBACK');return res.status(409).json({error:'Go online and set Available first.'});}
    const request=await client.query(`SELECT * FROM routex_fare_requests WHERE id=$1 AND status='open' AND expires_at>NOW() FOR UPDATE`,[req.params.id]);
    if (!request.rowCount) {await client.query('ROLLBACK');return res.status(409).json({error:'Offer is no longer open.'});}
    const d=driver.rows[0],r=request.rows[0];
    if ((r.ride_type === "scheduled" && req.body.supports_scheduled_offers !== true) || !negotiatedWindowOpen(r)) { await client.query('ROLLBACK'); return res.status(409).json({error:'Scheduled matching is not open.'}); }
    if (response === 'counter' && await routeXDriverScheduleConflict(client,d.id,r)) { await client.query('ROLLBACK'); return res.status(409).json({error:'This ride conflicts with your existing booking.'}); }
    if (response === 'counter' &&
        !matchesRegionalRouteAcknowledgement(
          r, req.body?.acknowledged_stops
        )) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        code: 'route_acknowledgement_required',
        error: 'Review and confirm all intermediate stops before submitting your counteroffer.'
      });
    }


    if (!canDriverAcceptRouteXCapacity(d, r)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        error: 'Your vehicle is not approved for this passenger capacity.'
      });
    }
    const nearby=await client.query(`SELECT (6371*ACOS(LEAST(1,GREATEST(-1,COS(RADIANS($1))*COS(RADIANS($2))*COS(RADIANS($3)-RADIANS($4))+SIN(RADIANS($1))*SIN(RADIANS($2)))))) AS km`,[d.current_lat,r.pickup_lat,d.current_lng,r.pickup_lng]);
    if (Number(nearby.rows[0].km)>30) {await client.query('ROLLBACK');return res.status(403).json({error:'Pickup is outside your 30 km service radius.'});}
    if (response === 'counter' &&
        fare < getRouteXStoredMinimumOffer(r)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        code: "offer_below_minimum",
        minimum_offer_fare: getRouteXStoredMinimumOffer(r),
        error: `The minimum counteroffer is R${getRouteXStoredMinimumOffer(r)}.`
      });
    }

    const finalFare=response==='accept'?Number(r.passenger_offer):response==='counter'?fare:20;
    const result=await client.query(`INSERT INTO routex_driver_offers (request_id,driver_id,offered_fare,response,status,acknowledged_stops,route_acknowledged_at)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,CASE WHEN jsonb_array_length($6::jsonb)>0 THEN NOW() ELSE NULL END)
      ON CONFLICT(request_id,driver_id) DO UPDATE
      SET offered_fare=EXCLUDED.offered_fare,response=EXCLUDED.response,status=EXCLUDED.status,acknowledged_stops=EXCLUDED.acknowledged_stops,route_acknowledged_at=EXCLUDED.route_acknowledged_at,updated_at=NOW()
      WHERE routex_driver_offers.status IN ('superseded', 'passenger_rejected')
      RETURNING *`,[r.id,d.id,finalFare,response,response==='decline'?'rejected':'active',JSON.stringify(response==='counter' && r.intermediate_stops.length > 0 ? req.body.acknowledged_stops.map(s => ({stop_order:s.stop_order,address:s.address})) : [])]);
    if (!result.rowCount) {await client.query('ROLLBACK');return res.status(409).json({error:'You have already responded to the current passenger offer.'});}
    await client.query('COMMIT');

    if (response === "counter") {
      void sendAccountPush({
        role: "passenger",
        accountId: r.passenger_id,
        title: "RouteX - New counteroffer",
        body: "A driver has submitted a counteroffer. Open RouteX to review it.",
        type: "fare_counteroffer",
        entityId: r.id,
        scheduledFare: r.ride_type === "scheduled"
      }).catch(() => {});
    }

    res.status(201).json(result.rows[0]);
  } catch(e) {await client.query('ROLLBACK');console.error(e);res.status(500).json({error:'Unable to submit response.'});} finally {client.release();}
});

/* Passenger rejects one driver's counteroffer. */
app.post('/regional-fare-requests/:id/offers/:offerId/reject',
  fareOffersEnabled,
  authenticateFarePassenger,
  async (req, res) => {
    const requestId = Number(req.params.id);
    const offerId = Number(req.params.offerId);

    if (!Number.isSafeInteger(requestId) || requestId <= 0 ||
        !Number.isSafeInteger(offerId) || offerId <= 0) {
      return res.status(400).json({ error: 'Invalid request or offer ID.' });
    }

    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const request = await client.query(
        `SELECT id FROM routex_fare_requests
         WHERE id=$1 AND passenger_id=$2
           AND status='open' AND expires_at>NOW()
         FOR UPDATE`,
        [requestId, req.farePassengerId]
      );

      if (!request.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Fare request is closed or expired.' });
      }

      const updated = await client.query(
        `UPDATE routex_driver_offers
         SET status='passenger_rejected', updated_at=NOW()
         WHERE id=$1 AND request_id=$2
           AND response='counter' AND status='active'
         RETURNING id,driver_id,status`,
        [offerId, requestId]
      );

      if (!updated.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Counteroffer is no longer available.' });
      }

      await client.query('COMMIT');

      return res.json({
        success: true,
        offer: updated.rows[0],
        message: 'Driver counteroffer rejected.'
      });

    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      console.error('PASSENGER OFFER REJECTION ERROR:', error);
      return res.status(500).json({ error: 'Unable to reject counteroffer.' });
    } finally {
      client.release();
    }
  }
);

// Passenger revises the price during the original 15-minute window.
// Existing driver replies become superseded, requiring fresh responses.
app.post('/regional-fare-requests/:id/revise', fareOffersEnabled, authenticateFarePassenger, async (req,res) => {
  const id = Number(req.params.id);
  const fare = positiveFare(req.body?.passenger_offer);

  if (!Number.isSafeInteger(id) || id <= 0 || fare === null || fare % 5 !== 0) {
    return res.status(400).json({
      error: 'Enter a fare between R20 and R10,000 in R5 steps.'
    });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    await client.query(
      'SELECT pg_advisory_xact_lock($1)',
      [Number(req.farePassengerId)]
    );

    const found = await client.query(`
      SELECT id, passenger_offer, expected_loyalty_discount, expected_giveaway_reward_id, expected_giveaway_discount, ride_category, scheduled_pickup_at, ride_type, pickup_allowance_max, minimum_offer_fare
      FROM routex_fare_requests
      WHERE id = $1
        AND passenger_id = $2
        AND status = 'open'
        AND expires_at > NOW()
      FOR UPDATE
    `, [id, req.farePassengerId]);

    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Fare request is closed or expired.'
      });
    }

    const previous = found.rows[0];

    const previousPickupAllowance =
      Number(previous.pickup_allowance_max || 0);

    const revisedPickupAllowance =
      validateRouteXPickupAllowanceMax(
        req.body.pickup_allowance_max
      );

    if (
      revisedPickupAllowance === null ||
      revisedPickupAllowance > previousPickupAllowance ||
      (
        revisedPickupAllowance > 0 &&
        (
          !routeXPickupAllowanceEnabled() ||
          previous.ride_type !== "now"
        )
      )
    ) {
      await client.query("ROLLBACK");

      return res.status(409).json({
        code: "invalid_pickup_allowance",
        error: "Please refresh your quote and approve your maximum fare."
      });
    }

    const pickupAllowanceChanged =
      previousPickupAllowance !== revisedPickupAllowance;


    if (fare < getRouteXStoredMinimumOffer(previous)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        code: "offer_below_minimum",
        minimum_offer_fare: getRouteXStoredMinimumOffer(previous),
        error: `The minimum offer is R${getRouteXStoredMinimumOffer(previous)}.`
      });
    }
    let expectedDiscount = null;
    let expectedGiveawayRewardId = null;
    let expectedGiveawayDiscount = null;

    const giveawaySupported =
      supportsRouteXGiveaway(req);

    const giveawayRequested =
      req.body.expected_giveaway_reward_id != null ||
      Number(req.body.expected_giveaway_discount || 0) !== 0;

    if (
      giveawaySupported &&
      process.env.ROUTEX_GIVEAWAY_ENABLED === "true"
    ) {
      const reward = await getRouteXGiveawayReward(
        client,
        req.farePassengerId,
        fare,
        previous.scheduled_pickup_at || null,
        true
      );

      expectedGiveawayRewardId = reward?.reward_id ?? null;
      expectedGiveawayDiscount = reward?.discount ?? 0;

      if (
        req.body.expected_giveaway_discount !== expectedGiveawayDiscount ||
        String(req.body.expected_giveaway_reward_id ?? "") !==
          String(expectedGiveawayRewardId ?? "")
      ) {
        await client.query("ROLLBACK");

        return res.status(409).json({
          code: "fare_review_required",
          error: "Your Lucky Friday discount has changed. Please review your updated fare."
        });
      }

      if (expectedGiveawayRewardId !== null) {
        expectedDiscount = 0;
      }
    } else if (
      giveawayRequested ||
      previous.expected_giveaway_reward_id != null
    ) {
      await client.query("ROLLBACK");

      return res.status(409).json({
        code: "fare_review_required",
        error: "Please refresh your fare using the latest RouteX version."
      });
    }

    if (
      expectedGiveawayRewardId === null &&
      isRouteXLoyaltyEnabledFor(req.farePassengerId)
    ) {
      const reward = await client.query(`
        SELECT reward_amount
        FROM public.routex_loyalty_rewards
        WHERE passenger_id = $1
          AND status = 'available'
          AND reward_amount <= $2
        ORDER BY milestone_rides ASC
        LIMIT 1
        FOR UPDATE
      `, [req.farePassengerId, fare]);

      expectedDiscount = Number(
        reward.rows[0]?.reward_amount || 0
      );

      if (
        typeof req.body.expected_loyalty_discount !== 'number' ||
        req.body.expected_loyalty_discount !== expectedDiscount
      ) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          code: 'fare_review_required',
          error: 'Your loyalty discount has changed. Please review your updated fare.'
        });
      }
    }

    const fareChanged = Number(previous.passenger_offer) !== fare;

    const previousDiscount =
      previous.expected_loyalty_discount == null
        ? null
        : Number(previous.expected_loyalty_discount);

    const previousGiveawayDiscount =
      previous.expected_giveaway_discount == null
        ? null
        : Number(previous.expected_giveaway_discount);

    const giveawayChanged =
      String(previous.expected_giveaway_reward_id ?? "") !==
        String(expectedGiveawayRewardId ?? "") ||
      previousGiveawayDiscount !== expectedGiveawayDiscount;

    if (
      !fareChanged && !pickupAllowanceChanged &&
      previousDiscount === expectedDiscount &&
      !giveawayChanged
    ) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Choose a different fare.'
      });
    }

    if (fareChanged || pickupAllowanceChanged) {
      await client.query(`
        UPDATE routex_driver_offers
        SET status = 'superseded', updated_at = NOW()
        WHERE request_id = $1
          AND status IN ('active','rejected','passenger_rejected')
      `, [id]);
    }

    const updated = await client.query(`
      UPDATE routex_fare_requests
      SET passenger_offer = $2,
          expected_loyalty_discount = $3,
          expected_giveaway_reward_id = $4,
          expected_giveaway_discount = $5, pickup_allowance_max = $6,
          updated_at = NOW()
      WHERE id = $1
      RETURNING id, passenger_offer, expires_at, pickup_allowance_max,
                status, expected_loyalty_discount,
                expected_giveaway_reward_id,
                expected_giveaway_discount
    `, [
      id,
      fare,
      expectedDiscount,
      expectedGiveawayRewardId,
      expectedGiveawayDiscount,
      revisedPickupAllowance
    ]);

    await client.query('COMMIT');

    return res.json({
      ...updated.rows[0],
      fare_changed: fareChanged, pickup_allowance_changed: pickupAllowanceChanged
    });

  } catch (e) {
    await client.query('ROLLBACK');
    console.error('REGIONAL FARE REVISE', e);

    return res.status(500).json({
      error: 'Unable to revise fare.'
    });

  } finally {
    client.release();
  }
});

// Cancel an unconfirmed fare negotiation. This does not cancel a trip booking.
app.post('/regional-fare-requests/:id/cancel', fareOffersEnabled, authenticateFarePassenger, async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ error: 'Invalid fare request ID.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [Number(req.farePassengerId)]);
    const found = await client.query(`
      SELECT id, status, booking_id FROM routex_fare_requests
      WHERE id = $1 AND passenger_id = $2 FOR UPDATE
    `, [requestId, req.farePassengerId]);
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Fare request not found.' });
    }
    const current = found.rows[0];
    if (current.booking_id != null || current.status === 'confirmed') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This offer is already booked. Use the normal booking cancellation process.' });
    }
    if (current.status === 'cancelled') {
      await client.query('COMMIT');
      return res.json({ id: requestId, status: 'cancelled', message: 'Fare request already cancelled.' });
    }
    if (current.status !== 'open') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This fare request can no longer be cancelled.' });
    }
    const updated = await client.query(`
      UPDATE routex_fare_requests
      SET status = 'cancelled',
          cancellation_reason = $3,
          cancelled_at = NOW(),
          updated_at = NOW()
      WHERE id = $1 AND passenger_id = $2 AND status = 'open' AND booking_id IS NULL
      RETURNING id, status, cancellation_reason, cancelled_at
    `, [
      requestId,
      req.farePassengerId,
      String(req.body?.reason || '').trim().slice(0, 500)
        || 'No reason provided.'
    ]);
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Fare request state changed. Refresh and try again.' });
    }
    await client.query(`
      INSERT INTO public.notifications
        (recipient_type, recipient_id, title, message)
      SELECT DISTINCT
        'driver',
        o.driver_id,
        'Ride Cancelled',
        'Fare request #' || $1::bigint::text ||
        ' was cancelled by the passenger. Reason: ' || $2::text
      FROM public.routex_driver_offers o
      WHERE o.request_id = $1
        AND o.response IN ('accept', 'counter')
        AND o.status = 'active'
    `, [
      requestId,
      updated.rows[0].cancellation_reason
    ]);

    await client.query('COMMIT');
    return res.json({ ...updated.rows[0], message: 'Fare request cancelled.' });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('REGIONAL FARE CANCEL ERROR:', error);
    return res.status(500).json({ error: 'Unable to cancel fare request.' });
  } finally {
    client.release();
  }
});

// Passenger selects one accepted/countered driver offer and creates a real booking.
// Driver row lock serializes this against normal Ride Now and parcel acceptance.
app.post('/regional-fare-requests/:id/confirm', fareOffersEnabled, authenticateFarePassenger, async (req, res) => {
  const requestId = Number(req.params.id);
  const offerId = Number(req.body?.offer_id);
  const loyaltyEnabled = isRouteXLoyaltyEnabledFor(req.farePassengerId);
  const expectedFare = req.body?.expected_fare;
  const expectedDiscount = req.body?.expected_loyalty_discount;
  const expectedGiveawayId =
    req.body?.expected_giveaway_reward_id ?? null;
  const expectedGiveawayDiscount =
    req.body?.expected_giveaway_discount ?? 0;

  const hasGiveaway = expectedGiveawayId !== null;

  if (
    (hasGiveaway || expectedGiveawayDiscount !== 0) &&
    (
      process.env.ROUTEX_GIVEAWAY_ENABLED !== "true" ||
      !supportsRouteXGiveaway(req) ||
      !hasGiveaway ||
      String(expectedGiveawayId).trim() === "" ||
      typeof expectedFare !== "number" ||
      !Number.isFinite(expectedFare) ||
      expectedFare <= 0 ||
      typeof expectedGiveawayDiscount !== "number" ||
      !Number.isFinite(expectedGiveawayDiscount) ||
      expectedGiveawayDiscount <= 0 ||
      expectedGiveawayDiscount > expectedFare ||
      (expectedDiscount !== undefined && expectedDiscount !== 0)
    )
  ) {
    return res.status(409).json({
      code: "fare_review_required",
      error: "Please review your Lucky Friday reward before accepting."
    });
  }

  if (!hasGiveaway && loyaltyEnabled && (
      typeof expectedFare !== 'number' ||
      typeof expectedDiscount !== 'number' ||
      !Number.isFinite(expectedFare) ||
      !Number.isFinite(expectedDiscount) ||
      expectedFare <= 0 ||
      expectedDiscount < 0 ||
      expectedDiscount > expectedFare
  )) {
    return res.status(409).json({
      code: 'fare_review_required',
      error: 'Please refresh and review your fare before accepting.'
    });
  }
  if (!Number.isSafeInteger(requestId) || requestId <= 0 ||
      !Number.isSafeInteger(offerId) || offerId <= 0) {
    return res.status(400).json({ error: 'Valid fare request and driver offer IDs are required.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [Number(req.farePassengerId)]);

    // Read IDs first, then lock driver before request: same lock order as driver response.
    const preliminary = await client.query(`
      SELECT r.passenger_id, o.driver_id
      FROM routex_fare_requests r
      JOIN routex_driver_offers o ON o.request_id = r.id
      WHERE r.id = $1 AND o.id = $2
    `, [requestId, offerId]);
    if (!preliminary.rowCount || String(preliminary.rows[0].passenger_id) !== req.farePassengerId) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Fare request or offer not found.' });
    }
    const driverId = preliminary.rows[0].driver_id;
    const driver = await client.query(`
      SELECT id, passenger_capacity, xl_approved FROM drivers WHERE id = $1 AND status = 'Available' AND is_online = true
        AND last_online_at > NOW() - INTERVAL '2 minutes' FOR UPDATE
    `, [driverId]);
    if (!driver.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This driver is no longer available. Select another offer.' });
    }
    const requestResult = await client.query(`
      SELECT * FROM routex_fare_requests WHERE id = $1 AND passenger_id = $2 FOR UPDATE
    `, [requestId, req.farePassengerId]);
    const request = requestResult.rows[0];
    if (!request || request.status !== 'open' || !negotiatedWindowOpen(request) || new Date(request.expires_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This fare request is closed or expired.' });
    }
    if (!canDriverAcceptRouteXCapacity(driver.rows[0], request)) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'This vehicle no longer meets your passenger capacity requirements.'
      });
    }

    const offerResult = await client.query(`
      SELECT * FROM routex_driver_offers
      WHERE id = $1 AND request_id = $2 AND driver_id = $3 AND status = 'active'
        AND response IN ('accept', 'counter') FOR UPDATE
    `, [offerId, requestId, driverId]);
    const offer = offerResult.rows[0];
    const agreedFare = Number(offer?.offered_fare);
    if (!offer || !positiveFare(agreedFare) ||
        agreedFare < getRouteXStoredMinimumOffer(request)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This driver offer is no longer valid.' });
    }
    if (
      !Array.isArray(request.intermediate_stops) ||
      (
        request.intermediate_stops.length > 0 &&
        (
          !offer.route_acknowledged_at ||
          !matchesRegionalRouteAcknowledgement(
            request,
            offer.acknowledged_stops
          )
        )
      )
    ) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        code: 'route_acknowledgement_required',
        error: 'This driver has not confirmed the full journey. Please select another offer.'
      });
    }

    if ((loyaltyEnabled || expectedFare !== undefined) && expectedFare !== agreedFare) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        code: 'fare_review_required',
        error: 'The driver fare has changed. Please review the updated offer.'
      });
    }

    const activeRide = await client.query(`
      SELECT id FROM trip_bookings WHERE passenger_id = $1
        AND COALESCE(ride_type,'now') = 'now'
        AND trip_status IN ('Waiting','Accepted','In Progress') LIMIT 1
    `, [req.farePassengerId]);
    const driverRide = {rowCount: await routeXDriverScheduleConflict(client, driverId, request)};
    const driverParcel = await client.query(`
      SELECT id FROM public.package_deliveries WHERE driver_id = $1
        AND status IN ('accepted','collected','in_transit') LIMIT 1
    `, [driverId]);
    if ((request.ride_type === 'scheduled' ? await negotiatedPassengerConflict(client, req.farePassengerId, request.scheduled_pickup_at) : activeRide.rowCount) || driverRide.rowCount || driverParcel.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Passenger or driver already has an active trip or delivery.' });
    }
    const bookingResult = await client.query(`
      INSERT INTO trip_bookings
        (passenger_id, fare_amount, discount_amount, passenger_amount,
         pickup_address, dropoff_address, travel_date,
         booking_status, trip_status, assigned_driver_id,
         pickup_lat, pickup_lng, destination_lat, destination_lng,
         ride_type, accepted_at, passenger_count, ride_category, scheduled_pickup_at, matching_opens_at)
      VALUES ($1,$2,0,$2,$3,$4,(COALESCE($13::timestamptz,NOW()) AT TIME ZONE 'Africa/Johannesburg')::date,
              'Accepted','Accepted',$5,$6,$7,$8,$9,$12,NOW(),$10,$11,$13,$14)
      RETURNING *
    `, [req.farePassengerId, agreedFare, request.pickup_address, request.dropoff_address,
        driverId, request.pickup_lat, request.pickup_lng, request.dropoff_lat, request.dropoff_lng, request.passenger_count, request.ride_category, request.ride_type || "now", request.scheduled_pickup_at || null, request.matching_opens_at || null]);
    await saveNegotiatedRouteXStops(
        client,
        bookingResult.rows[0].id,
        request
      );

    let booking = bookingResult.rows[0];

    if (hasGiveaway) {
      try {
        booking = await applyNegotiatedRideGiveaway(
          client,
          booking,
          expectedGiveawayId,
          expectedGiveawayDiscount
        );
      } catch (rewardError) {
        await client.query("ROLLBACK");

        console.error(
          "COUNTEROFFER GIVEAWAY CONFIRM:",
          rewardError.message
        );

        return res.status(409).json({
          code: "fare_review_required",
          error: "Your Lucky Friday reward has changed. Please review the updated fare."
        });
      }
    } else {
      booking = await applyNegotiatedRideLoyalty(
        client,
        booking
      );
    }

    const actualDiscount = Number(booking.discount_amount || 0);

    if (
      !hasGiveaway &&
      (loyaltyEnabled || expectedDiscount !== undefined) &&
      actualDiscount !== expectedDiscount
    ) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        code: 'fare_review_required',
        error: 'Your loyalty reward availability has changed. Please review the updated fare.'
      });
    }
    if (request.ride_type !== 'scheduled') await client.query(`UPDATE drivers SET status = 'Busy' WHERE id = $1`, [driverId]);
    await client.query(`
      UPDATE routex_fare_requests
      SET status = 'confirmed', selected_driver_id = $2, agreed_fare = $3,
          booking_id = $4, updated_at = NOW()
      WHERE id = $1
    `, [requestId, driverId, agreedFare, booking.id]);
    await client.query(`
      UPDATE routex_driver_offers
      SET status = CASE WHEN id = $2 THEN 'selected' ELSE 'superseded' END,
          updated_at = NOW()
      WHERE request_id = $1
    `, [requestId, offerId]);
    await client.query(`
      INSERT INTO notifications (recipient_type, recipient_id, title, message)
      VALUES ('passenger', $1, 'Driver Assigned', 'Your negotiated fare is confirmed. View your booking for pickup details.')
    `, [req.farePassengerId]);
    await client.query('COMMIT');

    void sendAccountPush({
      role: "driver",
      accountId: driverId,
      title: "RouteX - Offer accepted",
      body: "The passenger accepted your offer. Open RouteX to view your ride.",
      type: "driver_offer_accepted",
      entityId: booking.id
    }).catch(() => {});

    return res.status(201).json({ booking, agreed_fare: agreedFare, driver_id: driverId });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('REGIONAL FARE CONFIRM ERROR:', error);
    return res.status(500).json({ error: 'Unable to confirm the negotiated fare.' });
  } finally { client.release(); }
});

// ===== End regional fare requests =====

// ===== RouteX Lucky Friday API =====

function authenticateRouteXGiveawayPassenger(req, res, next) {
  const passengerId = getRouteXAuthenticatedPassenger(req);

  if (passengerId === null) {
    return res.status(401).json({
      error: "Passenger login required."
    });
  }

  req.giveawayPassengerId = passengerId;
  next();
}

app.get(
  "/giveaway/status",
  authenticateRouteXGiveawayPassenger,
  async (req, res) => {
    try {
      res.set("Cache-Control", "no-store");

      if (process.env.ROUTEX_GIVEAWAY_ENABLED !== "true") {
        return res.json({
          enabled: false,
          can_enter: false,
          server_time: new Date().toISOString()
        });
      }

      const settingsResult = await pool.query(`
        SELECT enabled, prize_amount, draw_day,
               draw_time, reward_validity_days
        FROM public.routex_giveaway_settings
        WHERE id = 1
      `);

      const settings = settingsResult.rows[0];

      if (!settings?.enabled) {
        return res.json({
          enabled: false,
          can_enter: false,
          server_time: new Date().toISOString()
        });
      }

      const result = await pool.query(`
        SELECT
          d.id::text AS draw_id,
          d.draw_date,
          d.opens_at,
          d.draw_at,
          d.prize_amount,
          d.status,
          EXISTS (
            SELECT 1
            FROM public.routex_giveaway_entries e
            WHERE e.draw_id = d.id
              AND e.passenger_id = $1
          ) AS already_entered,
          (
            d.opens_at <= clock_timestamp()
            AND d.draw_at > clock_timestamp()
          ) AS entries_open
        FROM public.routex_giveaway_draws d
        WHERE d.status = 'open'
          AND d.draw_at > clock_timestamp()
        ORDER BY d.draw_at ASC
        LIMIT 1
      `, [req.giveawayPassengerId]);

      const draw = result.rows[0] || null;

      return res.json({
        enabled: true,
        competition_name: "RouteX Lucky Friday",
        prize_amount: Number(
          draw?.prize_amount ?? settings.prize_amount
        ),
        draw_day: settings.draw_day,
        draw_time: settings.draw_time,
        timezone: "Africa/Johannesburg",
        reward_validity_days: settings.reward_validity_days,
        draw_id: draw?.draw_id ?? null,
        draw_at: draw?.draw_at ?? null,
        opens_at: draw?.opens_at ?? null,
        already_entered: draw?.already_entered ?? false,
        entries_open: draw?.entries_open ?? false,
        can_enter: Boolean(
          draw?.entries_open && !draw?.already_entered
        ),
        server_time: new Date().toISOString()
      });

    } catch (error) {
      console.error("LUCKY FRIDAY STATUS:", error.message);

      return res.status(500).json({
        error: "Unable to load Lucky Friday."
      });
    }
  }
);

app.post(
  "/giveaway/enter",
  authenticateRouteXGiveawayPassenger,
  async (req, res) => {
    try {
      res.set("Cache-Control", "no-store");

      if (process.env.ROUTEX_GIVEAWAY_ENABLED !== "true") {
        return res.status(503).json({
          success: false,
          message: "Lucky Friday is currently unavailable."
        });
      }

      const result = await pool.query(`
        SELECT public.routex_enter_giveaway($1::bigint)
          AS entry_result
      `, [req.giveawayPassengerId]);

      const entry = result.rows[0]?.entry_result;

      if (!entry) {
        return res.status(500).json({
          success: false,
          message: "Unable to enter Lucky Friday."
        });
      }

      if (!entry.success) {
        return res.status(409).json(entry);
      }

      return res.json(entry);

    } catch (error) {
      console.error("LUCKY FRIDAY ENTRY:", error.message);

      return res.status(500).json({
        success: false,
        message: "Unable to enter Lucky Friday. Please try again."
      });
    }
  }
);

app.get(
  "/giveaway/rewards",
  authenticateRouteXGiveawayPassenger,
  async (req, res) => {
    try {
      res.set("Cache-Control", "no-store");

      if (process.env.ROUTEX_GIVEAWAY_ENABLED !== "true") {
        return res.json({
          enabled: false,
          rewards: []
        });
      }

      const settingsResult = await pool.query(`
        SELECT enabled
        FROM public.routex_giveaway_settings
        WHERE id = 1
      `);

      if (!settingsResult.rows[0]?.enabled) {
        return res.json({
          enabled: false,
          rewards: []
        });
      }

      const result = await pool.query(`
        SELECT
          r.id::text AS reward_id,
          r.draw_id::text AS draw_id,
          r.reward_amount,
          CASE
            WHEN r.status = 'available'
              AND r.expires_at <= clock_timestamp()
            THEN 'expired'
            ELSE r.status
          END AS status,
          r.booking_id::text AS booking_id,
          r.earned_at,
          r.expires_at,
          r.reserved_at,
          r.redeemed_at,
          d.draw_date
        FROM public.routex_giveaway_rewards r
        JOIN public.routex_giveaway_draws d
          ON d.id = r.draw_id
        WHERE r.passenger_id = $1
        ORDER BY r.earned_at DESC, r.id DESC
      `, [req.giveawayPassengerId]);

      const rewards = result.rows.map(reward => ({
        ...reward,
        reward_amount: Number(reward.reward_amount),
        reward_type: "giveaway"
      }));

      return res.json({
        enabled: true,
        rewards,
        server_time: new Date().toISOString()
      });

    } catch (error) {
      console.error("LUCKY FRIDAY REWARDS:", error.message);

      return res.status(500).json({
        error: "Unable to load Lucky Friday rewards."
      });
    }
  }
);

app.get("/admin/giveaway", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");

    const settingsResult = await pool.query(`
      SELECT *
      FROM public.routex_giveaway_settings
      WHERE id = 1
    `);

    const drawsResult = await pool.query(`
      SELECT
        d.id::text AS draw_id,
        d.draw_date,
        d.opens_at,
        d.draw_at,
        d.drawn_at,
        d.prize_amount,
        d.status,
        d.winner_passenger_id::text,
        p.full_name AS winner_name,
        (
          SELECT COUNT(*)::integer
          FROM public.routex_giveaway_entries e
          WHERE e.draw_id = d.id
        ) AS total_entries
      FROM public.routex_giveaway_draws d
      LEFT JOIN public.passengers p
        ON p.id = d.winner_passenger_id
      ORDER BY d.draw_at DESC
      LIMIT 52
    `);

    const statsResult = await pool.query(`
      SELECT
        COUNT(*)::integer AS total_rewards,
        COUNT(*) FILTER (
          WHERE status = 'available'
            AND expires_at > NOW()
        )::integer AS available_rewards,
        COUNT(*) FILTER (
          WHERE status = 'reserved'
        )::integer AS reserved_rewards,
        COUNT(*) FILTER (
          WHERE status = 'redeemed'
        )::integer AS redeemed_rewards,
        COUNT(*) FILTER (
          WHERE status = 'expired'
            OR (
              status = 'available'
              AND expires_at <= NOW()
            )
        )::integer AS expired_rewards,
        COALESCE(SUM(reward_amount), 0)
          AS total_prize_value,
        COALESCE(SUM(reward_amount) FILTER (
          WHERE status = 'available'
            AND expires_at > NOW()
        ), 0) AS available_prize_value
      FROM public.routex_giveaway_rewards
    `);

    const financeResult = await pool.query(`
      SELECT
        COUNT(*)::integer AS total_reimbursements,
        COUNT(*) FILTER (
          WHERE status = 'pending'
        )::integer AS pending_reimbursements,
        COUNT(*) FILTER (
          WHERE status = 'paid'
        )::integer AS paid_reimbursements,
        COALESCE(SUM(amount), 0)
          AS total_giveaway_expenses,
        COALESCE(SUM(amount) FILTER (
          WHERE status = 'pending'
        ), 0) AS pending_amount,
        COALESCE(SUM(amount) FILTER (
          WHERE status = 'paid'
        ), 0) AS paid_amount
      FROM public.routex_driver_reimbursements
      WHERE reimbursement_type = 'giveaway'
    `);

    return res.json({
      finances: financeResult.rows[0],
      backend_enabled:
        process.env.ROUTEX_GIVEAWAY_ENABLED === "true",
      database_enabled:
        settingsResult.rows[0]?.enabled === true,
      settings: settingsResult.rows[0] || null,
      draws: drawsResult.rows,
      statistics: statsResult.rows[0],
      server_time: new Date().toISOString()
    });

  } catch (error) {
    console.error("ADMIN LUCKY FRIDAY:", error.message);

    return res.status(500).json({
      error: "Unable to load Lucky Friday administration."
    });
  }
});

// ===== End RouteX Lucky Friday API =====

async function getRouteXGiveawayReward(
  db,
  passengerId,
  baseFare,
  pickupAt = null,
  lockReward = false
) {
  const fare = Number(baseFare);

  if (
    !Number.isSafeInteger(Number(passengerId)) ||
    Number(passengerId) <= 0 ||
    !Number.isFinite(fare) ||
    fare <= 0
  ) {
    return null;
  }

  const result = await db.query(`
    SELECT r.id, r.reward_amount, r.expires_at
    FROM public.routex_giveaway_rewards r
    WHERE r.passenger_id = $1
      AND r.status = 'available'
      AND r.expires_at > clock_timestamp()
      AND (
        $2::timestamptz IS NULL
        OR r.expires_at > $2::timestamptz
      )
      AND EXISTS (
        SELECT 1
        FROM public.routex_giveaway_settings
        WHERE id = 1 AND enabled = true
      )
    ORDER BY r.expires_at ASC, r.id ASC
    LIMIT 1
    ${lockReward ? "FOR UPDATE OF r" : ""}
  `, [passengerId, pickupAt]);

  if (!result.rowCount) return null;

  const reward = result.rows[0];

  return {
    reward_id: String(reward.id),
    reward_amount: Number(reward.reward_amount),
    discount: Math.min(fare, Number(reward.reward_amount)),
    expires_at: reward.expires_at,
    reward_type: "giveaway"
  };
}

function supportsRouteXGiveaway(req) {
  return (
    req.query?.supports_giveaway === "1" ||
    req.body?.supports_giveaway === true
  );
}

async function getRouteXGiveawayPreview(
  req,
  baseFare,
  pickupAt = null
) {
  const preview = {
    passenger_id: null,
    reward_id: null,
    reward_amount: 0,
    discount: 0,
    expires_at: null
  };

  if (
    process.env.ROUTEX_GIVEAWAY_ENABLED !== "true" ||
    !supportsRouteXGiveaway(req)
  ) {
    return preview;
  }

  const passengerId = getRouteXAuthenticatedPassenger(req);

  if (passengerId === null) return preview;

  preview.passenger_id = passengerId;

  const reward = await getRouteXGiveawayReward(
    pool,
    passengerId,
    baseFare,
    pickupAt
  );

  if (reward) {
    preview.reward_id = reward.reward_id;
    preview.reward_amount = reward.reward_amount;
    preview.discount = reward.discount;
    preview.expires_at = reward.expires_at;
  }

  return preview;
}

async function getRouteXLoyaltyPreview(req, baseFare) {
  const preview = {
    passenger_id: null,
    reward_id: null,
    discount: 0
  };

  if (process.env.ROUTEX_LOYALTY_ENABLED !== "true") {
    return preview;
  }

  const match = /^Bearer (.+)$/i.exec(
    String(req.headers.authorization || "")
  );

  if (!match) return preview;

  const secret = process.env.PASSENGER_JWT_SECRET;

  if (!secret) {
    throw new Error("Passenger authentication unavailable.");
  }

  let identity;

  try {
    identity = jwt.verify(match[1], secret, {
      algorithms: ["HS256"]
    });
  } catch {
    return preview;
  }

  const passengerId = Number(identity.passengerId);

  if (
    identity.role !== "passenger" ||
    !Number.isSafeInteger(passengerId) ||
    passengerId <= 0
  ) {
    return preview;
  }

  if (!isRouteXLoyaltyEnabledFor(passengerId)) {
    return preview;
  }

  preview.passenger_id = passengerId;

  if (
    String(req.query.promo_code || "").trim().toUpperCase()
      === "WELCOME20" ||
    Number(baseFare) < 20
  ) {
    return preview;
  }

  const result = await pool.query(`
    SELECT id, reward_amount
    FROM public.routex_loyalty_rewards
    WHERE passenger_id = $1
      AND status = 'available'
      AND reward_amount <= $2
    ORDER BY milestone_rides ASC
    LIMIT 1
  `, [passengerId, baseFare]);

  if (result.rows.length > 0) {
    preview.reward_id = String(result.rows[0].id);
    preview.discount = Number(result.rows[0].reward_amount);
  }

  return preview;
}

app.get("/calculate-fare", async (req, res) => {
  console.log("FARE INPUT:", {
    pickup_area: req.query.pickup_area,
    dropoff_area: req.query.dropoff_area,
    pickup_lat: req.query.pickup_lat,
    pickup_lng: req.query.pickup_lng,
    dropoff_lat: req.query.dropoff_lat,
    dropoff_lng: req.query.dropoff_lng,
  });
  try {
    const stops = normalizeStops(req.query.stops);

    const xlEnabled = isRouteXXLEnabled();

    let rideCapacity = {
      passenger_count: null,
      ride_category: "normal"
    };

    try {
      if (xlEnabled || req.query.passenger_count !== undefined) {
        const requested = getRouteXRideCategory(
          req.query.passenger_count
        );

        if (!xlEnabled && requested.ride_category === "xl") {
          return res.status(503).json({
            error: "RouteX XL is not available yet."
          });
        }

        if (xlEnabled) rideCapacity = requested;
      }
    } catch (error) {
      return res.status(400).json({
        error: error.message
      });
    }

    const pickupLat = Number(req.query.pickup_lat);
    const pickupLng = Number(req.query.pickup_lng);
    const dropoffLat = Number(req.query.dropoff_lat);
    const dropoffLng = Number(req.query.dropoff_lng);

    if (
      !Number.isFinite(pickupLat) ||
      pickupLat < -90 ||
      pickupLat > 90 ||
      !Number.isFinite(pickupLng) ||
      pickupLng < -180 ||
      pickupLng > 180 ||
      !Number.isFinite(dropoffLat) ||
      dropoffLat < -90 ||
      dropoffLat > 90 ||
      !Number.isFinite(dropoffLng) ||
      dropoffLng < -180 ||
      dropoffLng > 180
    ) {
      return res.status(400).json({
        error: "Valid pickup and destination coordinates are required.",
      });
    }

    const routeFare = await calculateRouteXFare({
      passengerPricing: true,
      stops,
      pickup_area: req.query.pickup_area,
      dropoff_area: req.query.dropoff_area,
      pickup_lat: req.query.pickup_lat,
      pickup_lng: req.query.pickup_lng,
      dropoff_lat: req.query.dropoff_lat,
      dropoff_lng: req.query.dropoff_lng,
    });

    const rideType = String(req.query.ride_type || "now");
    if (rideType !== "now" && rideType !== "scheduled") {
      return res.status(400).json({ error: "Invalid ride type." });
    }
// Determine pickup time for RouteX night pricing.
let farePickupAt = new Date();

if (rideType === "scheduled") {
  const travelDate = String(req.query.travel_date || "");
  const pickupTime = String(req.query.pickup_time || "");

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(travelDate) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime)
  ) {
    return res.status(400).json({
      error: "A valid scheduled pickup date and time are required.",
    });
  }

  farePickupAt = new Date(
    `${travelDate}T${pickupTime}:00+02:00`
  );

  if (
    Number.isNaN(farePickupAt.getTime()) ||
    farePickupAt.getTime() < Date.now() + 5 * 60 * 1000
  ) {
    return res.status(400).json({
      error: "Scheduled pickup must be at least 5 minutes from now.",
    });
  }
}

const nightPricing = calculateRouteXNightFare(
  Number(routeFare.fare),
  farePickupAt,
  true,
  true
);
    // Passenger fares are independent of live driver availability.
// Passenger pickup surcharges are disabled.
const pickupEstimate = null;
const pickupSurcharge = 0;
 const fare = {
  ...routeFare,

  // Night pricing
  night_surcharge: nightPricing.night_surcharge,
  night_percentage: nightPricing.night_percentage,
  night_minimum_fare: nightPricing.night_minimum_fare,
  journey_fare: nightPricing.journey_fare,

  // Driver pickup fee — Ride Now only
  pickup_surcharge: pickupSurcharge,
  pickup_distance_km: pickupEstimate?.distance_km ?? null,
  pickup_driver_id: pickupEstimate?.driver_id ?? null,

  // Final passenger fare
  fare: nightPricing.journey_fare + pickupSurcharge,
};

   const normalFare = Number(fare.fare);

    fare.fare = calculateRouteXXLFare(
      normalFare,
      rideCapacity.ride_category
    );

    fare.normal_fare = normalFare;
    fare.xl_surcharge = fare.fare - normalFare;
    fare.passenger_count = rideCapacity.passenger_count;
    fare.ride_category = rideCapacity.ride_category;

    const loyaltyPreview = await getRouteXLoyaltyPreview(
      req,
      Number(fare.fare)
    );

    const giveawayPreview = await getRouteXGiveawayPreview(
      req,
      Number(fare.fare),
      rideType === "scheduled" ? farePickupAt : null
    );

    if (giveawayPreview.discount > 0) {
      loyaltyPreview.reward_id = null;
      loyaltyPreview.discount = 0;
    }

    const quotePayload = {
      stops,
      giveaway: giveawayPreview,
      loyalty: loyaltyPreview,
      passenger_count: rideCapacity.passenger_count,
      ride_category: rideCapacity.ride_category,
  pickup_area: String(req.query.pickup_area || ""),
  dropoff_area: String(req.query.dropoff_area || ""),
  pickup_lat: pickupLat,
  pickup_lng: pickupLng,
  dropoff_lat: dropoffLat,
  dropoff_lng: dropoffLng,
  fare,
  ride_type: rideType,

  // Lock scheduled pickup time into the signed quote.
  scheduled_pickup_at:
    rideType === "scheduled"
      ? farePickupAt.toISOString()
      : null,

  expires_at: Date.now() + ROUTEX_FARE_QUOTE_TTL_MS,
};
    const pickupAllowanceSupported =
      req.query.supports_pickup_allowance === "1";

    const pickupAllowanceMax =
      pickupAllowanceSupported &&
      routeXPickupAllowanceEligible({
        ...quotePayload,
        ride_type: rideType,
        fare
      })
        ? 40
        : 0;

    quotePayload.pickup_allowance_max = pickupAllowanceMax;

    fare.pickup_allowance_max = pickupAllowanceMax;

    fare.maximum_fare =
      Number(fare.fare) + pickupAllowanceMax;

const minimumOfferFare =
      calculateRouteXMinimumOffer(
        fare,
        rideCapacity.ride_category
      );

    fare.minimum_offer_fare = minimumOfferFare;
    quotePayload.minimum_offer_fare = minimumOfferFare;

const fare_quote_token = signRouteXFareQuote(quotePayload);
    console.log("RouteX fare quote:", {
      ...fare,
      pickup_driver_id: pickupEstimate?.driver_id ?? null,
      quote_expires_at: quotePayload.expires_at,
    });
    return res.json({
      stops,
      stop_count: stops.length,
      giveaway_reward_id: giveawayPreview.reward_id ?? null,
      giveaway_reward_amount: giveawayPreview.reward_amount ?? 0,
      giveaway_discount: giveawayPreview.discount,
      giveaway_applied: giveawayPreview.discount > 0,
      giveaway_expires_at: giveawayPreview.expires_at,
      loyalty_discount: loyaltyPreview.discount,
      loyalty_applied: loyaltyPreview.discount > 0,
      passenger_amount: Math.max(
        0,
        Number(fare.fare)
          - loyaltyPreview.discount
          - giveawayPreview.discount
      ),
      ...fare,
      fare_quote_token,
      quote_expires_at: quotePayload.expires_at,
    });
  } catch (error) {
    console.error("CALCULATE FARE ERROR:", error);
    return res.status(error.statusCode || 500).json({
      error: error.statusCode
        ? error.message
        : "Fare calculation is temporarily unavailable. Please try again later.",
    });
  }
});

app.get("/passenger-trips/:id", async (req, res) => {
  try {
    const passengerId = req.params.id;

    const result = await pool.query(
      `
      SELECT *
      FROM trip_bookings
      WHERE passenger_id = $1
      ORDER BY id DESC
      `,
      [passengerId],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("PASSENGER TRIPS ERROR:", error);

    res.status(500).json({
      error: error.message,
    });
  }
});

app.get("/passenger-bookings/:id", authenticatePackagePassenger, async (req, res) => {
  try {
    const passengerId = req.authenticatedPassengerId; if (Number(req.params.id) !== passengerId) return res.status(403).json({ error: "Access denied." });

    // Mark waiting bookings as expired after 10 minutes
    await pool.query(
      `
      UPDATE trip_bookings
      SET
        booking_status = 'Expired',
        trip_status = 'Expired'
      WHERE passenger_id = $1
        AND booking_status = 'Waiting'
        AND expires_at IS NOT NULL
        AND expires_at <= NOW()
      `,
      [passengerId],
    );

    // Load passenger booking history
    const result = await pool.query(
      `
       SELECT
  tb.*,
COALESCE(
    (
        SELECT jsonb_agg(
            jsonb_build_object(
                'stop_order', bs.stop_order,
                'address', bs.stop_address,
                'area', bs.stop_area,
                'lat', bs.latitude,
                'lng', bs.longitude,
                'arrived_at', bs.arrived_at,
                'departed_at', bs.departed_at
            )
            ORDER BY bs.stop_order
        )
        FROM public.routex_booking_stops bs
        WHERE bs.booking_id = tb.id
    ),
    '[]'::jsonb
) AS intermediate_stops,

  EXISTS (
    SELECT 1
    FROM public.routex_loyalty_rewards lr
    WHERE lr.booking_id = tb.id
      AND lr.passenger_id = tb.passenger_id
      AND lr.status IN ('reserved', 'redeemed')
  ) AS loyalty_applied,
  d.full_name AS driver_name,
  d.phone AS driver_phone,
  d.profile_image AS driver_profile_image,
  d.vehicle_type,
  d.vehicle_color,
  d.license_plate,

  (
    SELECT ROUND(AVG(dr.rating)::numeric, 1)
    FROM driver_reviews dr
    WHERE dr.driver_id = d.id
  ) AS average_rating,

  (
    SELECT COUNT(*)::integer
    FROM driver_reviews dr
    WHERE dr.driver_id = d.id
  ) AS review_count
,
EXISTS (
  SELECT 1
  FROM driver_reviews dr
  WHERE dr.booking_id = tb.id
) AS has_reviewed
FROM trip_bookings tb
      LEFT JOIN drivers d
        ON tb.assigned_driver_id = d.id
      WHERE tb.passenger_id = $1
      ORDER BY tb.id DESC
      `,
      [passengerId],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("PASSENGER BOOKINGS ERROR:", error);

    res.status(500).json({
      error: error.message,
    });
  }
});

/* =========================
   PASSENGER LIVE DRIVER TRACKING
========================= */


const routeXTrackingRouteCache = new Map();
const routeXTrackingPending = new Map();

app.get(
  "/passenger-bookings/:passengerId/:bookingId/live-route",
  authenticatePackagePassenger,
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    try {
      const passengerId = req.authenticatedPassengerId;
      const bookingId = Number(req.params.bookingId);

      if (Number(req.params.passengerId) !== passengerId) {
        return res.status(403).json({ error: "Access denied." });
      }

      if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({ error: "Invalid booking." });
      }

      const result = await pool.query(`
        SELECT
          tb.id,
          tb.trip_status,
          tb.pickup_lat,
          tb.pickup_lng,
          tb.destination_lat,
          tb.destination_lng,
          tb.driver_arrived_at,
          d.id AS driver_id,
          d.current_lat,
          d.current_lng,
          d.location_updated_at,
          EXTRACT(EPOCH FROM (
            NOW() - d.location_updated_at
          )) AS gps_age_seconds,
          COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'stop_order', bs.stop_order,
                  'lat', bs.latitude,
                  'lng', bs.longitude,
                  'arrived_at', bs.arrived_at,
                  'departed_at', bs.departed_at
                )
                ORDER BY bs.stop_order
              )
              FROM public.routex_booking_stops bs
              WHERE bs.booking_id = tb.id
            ),
            '[]'::jsonb
          ) AS stops
        FROM trip_bookings tb
        JOIN drivers d ON d.id = tb.assigned_driver_id
        WHERE tb.id = $1
          AND tb.passenger_id = $2
          AND tb.trip_status IN ('Accepted', 'In Progress')
        LIMIT 1
      `, [bookingId, passengerId]);

      if (!result.rowCount) {
        return res.status(404).json({
          error: "Active trip not found."
        });
      }

      const trip = result.rows[0];

      const valid = (value, limit) =>
        value !== null &&
        value !== undefined &&
        String(value).trim() !== "" &&
        Number.isFinite(Number(value)) &&
        Math.abs(Number(value)) <= limit;

      const validPoint = (point) =>
        valid(point.lat, 90) &&
        valid(point.lng, 180);

      const inProgress = trip.trip_status === "In Progress";

      const remainingStops = trip.stops.filter(
        stop => !stop.departed_at
      );

      const base = {
        booking_id: bookingId,
        driver_id: trip.driver_id,
        location_updated_at: trip.location_updated_at,
        geometry: null,
        distance_km: null,
        duration_seconds: null,
        next_stop_duration_seconds: null
      };

      if (!inProgress && trip.driver_arrived_at) {
        return res.json({
          ...base,
          state: "arrived"
        });
      }

      if (
        inProgress &&
        remainingStops[0]?.arrived_at
      ) {
        return res.json({
          ...base,
          state: "at_stop",
          stop_order: remainingStops[0].stop_order
        });
      }

      const age = Number(trip.gps_age_seconds);

      if (
        trip.gps_age_seconds == null ||
        !Number.isFinite(age) ||
        age < 0 ||
        age > 30
      ) {
        return res.json({
          ...base,
          state: "gps_delayed"
        });
      }

      const origin = {
        lat: trip.current_lat,
        lng: trip.current_lng
      };

      const target = inProgress
        ? {
            lat: trip.destination_lat,
            lng: trip.destination_lng
          }
        : {
            lat: trip.pickup_lat,
            lng: trip.pickup_lng
          };

      const points = [
        origin,
        ...(inProgress ? remainingStops : []),
        target
      ];

      if (
        points.length > 12 ||
        !points.every(validPoint)
      ) {
        return res.json({
          ...base,
          state: "route_unavailable"
        });
      }

      const coordinates = points.map(
        p => `${Number(p.lng)},${Number(p.lat)}`
      ).join(";");

      const phase = inProgress
        ? "destination"
        : "pickup";

      const targetKey = points.slice(1).map(
        p => `${Number(p.lng)},${Number(p.lat)}`
      ).join(";");

      const cacheKey =
        `${bookingId}:${trip.driver_id}:${phase}:${targetKey}`;

      const now = Date.now();

      for (const [key, value] of routeXTrackingRouteCache) {
        if (now - value.createdAt > 60000) {
          routeXTrackingRouteCache.delete(key);
        }
      }

      const cached = routeXTrackingRouteCache.get(cacheKey);

      if (cached && now - cached.createdAt < 30000) {
        return res.json(cached.data);
      }

      let pending = routeXTrackingPending.get(cacheKey);

      if (!pending) {
        if (routeXTrackingPending.size >= 20) {
          return res.json({
            ...base,
            state: "route_unavailable"
          });
        }

        pending = (async () => {
          const url =
            `https://router.project-osrm.org/route/v1/driving/` +
            `${coordinates}?overview=full&geometries=geojson&steps=false`;

          const response = await fetch(url, {
            signal: AbortSignal.timeout(8000)
          });

          if (!response.ok) {
            throw new Error("Routing unavailable.");
          }

          const data = await response.json();
          const route = data.routes?.[0];

          if (
            data.code !== "Ok" ||
            !route ||
            route.geometry?.type !== "LineString" ||
            !Array.isArray(route.geometry.coordinates) ||
            route.geometry.coordinates.length < 2 ||
            !Number.isFinite(route.distance) ||
            !Number.isFinite(route.duration) ||
            route.distance < 0 ||
            route.duration < 0
          ) {
            throw new Error("Invalid route.");
          }

          const firstLeg = route.legs?.[0]?.duration;

          const output = {
            ...base,
            state: "routing",
            phase,
            calculated_at: new Date().toISOString(),
            geometry: route.geometry.coordinates,
            distance_km: Number(
              (route.distance / 1000).toFixed(2)
            ),
            duration_seconds: Math.round(route.duration),
            next_stop_duration_seconds:
              inProgress &&
              remainingStops.length > 0 &&
              Number.isFinite(firstLeg)
                ? Math.round(firstLeg)
                : null
          };

          routeXTrackingRouteCache.set(cacheKey, {
            createdAt: Date.now(),
            data: output
          });

          return output;
        })();

        routeXTrackingPending.set(cacheKey, pending);
      }

      try {
        return res.json(await pending);
      } catch {
        return res.json({
          ...base,
          state: "route_unavailable"
        });
      } finally {
        if (routeXTrackingPending.get(cacheKey) === pending) {
          routeXTrackingPending.delete(cacheKey);
        }
      }

    } catch (error) {
      console.error("LIVE ROUTE ERROR:", error.code || "unknown");

      return res.status(500).json({
        error: "Unable to calculate live route."
      });
    }
  }
);
app.get(
  "/passenger-bookings/:passengerId/:bookingId/driver-location",
  authenticatePackagePassenger,
  async (req, res) => {
    try {
      const { bookingId } = req.params; const passengerId = req.authenticatedPassengerId; if (Number(req.params.passengerId) !== passengerId) return res.status(403).json({ error: "Access denied." });

      const result = await pool.query(
        `
        SELECT
          tb.id AS booking_id,
          tb.trip_status,
          tb.booking_status,
          tb.pickup_lat,
          tb.pickup_lng,

          d.id AS driver_id,
          split_part(d.full_name, ' ', 1) AS driver_name,
          d.profile_image AS driver_profile_image,
          d.vehicle_type,
          d.vehicle_color,
          d.license_plate,
          d.current_lat AS driver_lat,
          d.current_lng AS driver_lng,
          d.location_updated_at,
          EXTRACT(EPOCH FROM (
            NOW() - d.location_updated_at
          )) AS gps_age_seconds,
          tb.destination_lat,
          tb.destination_lng,
          tb.driver_arrived_at,
          tb.passenger_coming_at,
          tb.started_at,
          tb.pickup_address,
          tb.dropoff_address,
          COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'stop_order', bs.stop_order,
                  'address', bs.stop_address,
                  'lat', bs.latitude,
                  'lng', bs.longitude,
                  'arrived_at', bs.arrived_at,
                  'departed_at', bs.departed_at
                )
                ORDER BY bs.stop_order
              )
              FROM public.routex_booking_stops bs
              WHERE bs.booking_id = tb.id
            ),
            '[]'::jsonb
          ) AS intermediate_stops

        FROM trip_bookings tb

        JOIN drivers d
          ON d.id = tb.assigned_driver_id

        WHERE tb.id = $1
          AND tb.passenger_id = $2
          AND tb.assigned_driver_id IS NOT NULL
          AND tb.trip_status IN ('Accepted', 'In Progress')

        LIMIT 1
        `,
        [bookingId, passengerId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "Active trip not found",
        });
      }

      res.json(result.rows[0]);
    } catch (error) {
      console.error("PASSENGER DRIVER LOCATION ERROR:", error);

      res.status(500).json({
        error: "Unable to load driver location",
      });
    }
  },
);
const PORT = process.env.PORT || 5000;

app.post("/driver-reviews", authenticatePackagePassenger, async (req, res) => {
  try {
    const { booking_id, rating, review_text } = req.body; const passenger_id = req.authenticatedPassengerId; if (req.body.passenger_id != null && Number(req.body.passenger_id) !== passenger_id) return res.status(403).json({ error: "Access denied." });

    // Check that this was a completed trip
    // belonging to this passenger and that a driver was assigned.
    const bookingResult = await pool.query(
      `
      SELECT id, passenger_id, assigned_driver_id, trip_status
      FROM trip_bookings
      WHERE id = $1
        AND passenger_id = $2
        AND trip_status = 'Completed'
        AND assigned_driver_id IS NOT NULL
      `,
      [booking_id, passenger_id],
    );

    if (bookingResult.rows.length === 0) {
      return res.status(400).json({
        error: "Only completed trips can be reviewed.",
      });
    }

    const booking = bookingResult.rows[0];

    const numericRating = Number(rating);

    if (
      !Number.isInteger(numericRating) ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      return res.status(400).json({
        error: "Rating must be between 1 and 5.",
      });
    }

    const result = await pool.query(
      `
      INSERT INTO driver_reviews
        (
          booking_id,
          driver_id,
          passenger_id,
          rating,
          review_text
        )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
      `,
      [
        booking.id,
        booking.assigned_driver_id,
        passenger_id,
        numericRating,
        review_text?.trim() || null,
      ],
    );

    res.status(201).json({
      message: "Review submitted successfully.",
      review: result.rows[0],
    });
  } catch (error) {
    console.error("DRIVER REVIEW ERROR:", error);

    // booking_id is UNIQUE, so prevent a second review.
    if (error.code === "23505") {
      return res.status(409).json({
        error: "You have already reviewed this trip.",
      });
    }

    res.status(500).json({
      error: "Failed to submit review.",
    });
  }
});

app.get("/drivers/:id/rating", async (req, res) => {
  try {
    const driverId = req.params.id;

    const result = await pool.query(
      `
      SELECT
        ROUND(AVG(rating)::numeric, 1) AS average_rating,
        COUNT(*)::integer AS review_count
      FROM driver_reviews
      WHERE driver_id = $1
      `,
      [driverId],
    );

    res.json({
      average_rating: result.rows[0].average_rating
        ? Number(result.rows[0].average_rating)
        : null,
      review_count: Number(result.rows[0].review_count) || 0,
    });
  } catch (error) {
    console.error("DRIVER RATING ERROR:", error);

    res.json({ average_rating: null, review_count: 0 });
  }
});

app.get("/drivers/:id/reviews", async (req, res) => {
  try {
    const driverId = req.params.id;

    const result = await pool.query(
      `
      SELECT
        dr.id,
        dr.rating,
        dr.review_text,
        dr.created_at
      FROM driver_reviews dr
      WHERE dr.driver_id = $1
      ORDER BY dr.created_at DESC
      `,
      [driverId],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("DRIVER REVIEWS ERROR:", error);

    res.json([]);
  }
});

setInterval(async () => {
  try {
    await pool.query(`
      UPDATE drivers
      SET
        is_online = false,
        status = 'Offline'
      WHERE is_online = true
        AND last_online_at IS NOT NULL
        AND last_online_at < NOW() - INTERVAL '30 minutes'
    `);
  } catch (error) {
    console.error("DRIVER ONLINE CLEANUP ERROR:", error);
  }
}, 60 * 1000);


// ============================================================
// MONTHLY SHARED TRANSPORT - driver route management (phase 2)
// Independent of Ride Now and Scheduled Rides.
// ============================================================
const monthlyDaysValid = (days) => Array.isArray(days) && days.length > 0 && days.length <= 7 && days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7) && new Set(days).size === days.length;
const monthlyTimeValid = (time) => typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const monthlyLabelValid = (value) => typeof value === "string" && value.trim().length >= 2 && value.trim().length <= 180;
const monthlyCoordinateValid = (value, max) => value == null || (typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max);

// ============================================
// ROUTEX MONTHLY TRANSPORT INTEREST REGISTRATION
// Work and school transport enquiries
// ============================================

const monthlyRateLimitSecret = process.env.MONTHLY_RATE_LIMIT_SECRET;

if (!monthlyRateLimitSecret) {
  console.warn("MONTHLY_RATE_LIMIT_SECRET is not configured");
}

app.post("/monthly-transport/interests", (req, res, next) => {
  if (req.headers.authorization) {
    return authenticateFarePassenger(req, res, next);
  }
  next();
}, async (req, res) => {
  try {
    // Persistent rate limiting: 5 attempts per hour per IP
if (!monthlyRateLimitSecret) {
  return res.status(503).json({
    error: "Registration is temporarily unavailable.",
  });
}

const ip = req.ip || req.socket.remoteAddress || "unknown";

const ipHash = crypto
  .createHmac("sha256", monthlyRateLimitSecret)
  .update(ip)
  .digest("hex");

const rateLimitResult = await pool.query(
  `SELECT public.check_monthly_transport_rate_limit($1, $2) AS allowed`,
  [ipHash, 5]
);

if (rateLimitResult.rows[0]?.allowed !== true) {
  return res.status(429).json({
    error: "Too many requests. Please try again later.",
  });
}

    const {
      transport_type,
      pickup_area,
      destination,
      departure_time,
      return_time,
      needs_return,
      operating_days,
      passenger_count,
      whatsapp_number,
    whatsapp_consent,
    preferred_start_date,
    schedule_type = "fixed",
    shift_schedules = [],
    roster_frequency = null,
    schedule_notes = null
    } = req.body || {};

    const validTime = (value) =>
      typeof value === "string" &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

    const validLabel = (value) =>
      typeof value === "string" &&
      value.trim().length >= 2 &&
      value.trim().length <= 150;
// Validate the preferred start date
const validStartDate = (value) => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return false;
  }

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  return value >= today;
};
    if (
     !["work", "school"].includes(transport_type) ||
!validStartDate(preferred_start_date) ||
      !validLabel(pickup_area) ||
      !validLabel(destination) ||
      !validTime(departure_time) ||
      typeof needs_return !== "boolean" ||
      (needs_return && !validTime(return_time)) ||
      !Array.isArray(operating_days) ||
      operating_days.length < 1 ||
      operating_days.length > 7 ||
      !operating_days.every(
        (day) => Number.isInteger(day) && day >= 1 && day <= 7
      ) ||
      new Set(operating_days).size !== operating_days.length ||
      !Number.isInteger(passenger_count) ||
      passenger_count < 1 ||
      passenger_count > 30 ||
      whatsapp_consent !== true
    ) {
      return res.status(400).json({
        error: "Please check your transport details and consent.",
      });
    }

        const validShiftDays = (value) =>
      Array.isArray(value) &&
      value.length >= 1 &&
      value.length <= 7 &&
      value.every(day =>
        Number.isInteger(day) && day >= 1 && day <= 7
      ) &&
      new Set(value).size === value.length;

    const validShiftSchedules =
      Array.isArray(shift_schedules) &&
      shift_schedules.length <= 14 &&
      shift_schedules.every(shift =>
        shift &&
        typeof shift.name === "string" &&
        shift.name.trim().length >= 1 &&
        shift.name.trim().length <= 80 &&
        validTime(shift.departure_time) &&
        validShiftDays(shift.operating_days) &&
        typeof shift.return_next_day === "boolean" &&
        (
          needs_return
            ? validTime(shift.return_time)
            : shift.return_time === null &&
              shift.return_next_day === false
        ) &&
        (
          !needs_return ||
          shift.return_next_day ||
          shift.return_time > shift.departure_time
        )
      );

    if (
      !["fixed", "shift", "rotating"].includes(schedule_type) ||
      !validShiftSchedules ||
      (schedule_type === "fixed" && shift_schedules.length !== 0) ||
      (schedule_type !== "fixed" && shift_schedules.length === 0) ||
      (
        schedule_type === "rotating" &&
        !["weekly", "fortnightly", "monthly", "irregular"]
          .includes(roster_frequency)
      ) ||
      (
        schedule_notes !== null &&
        (
          typeof schedule_notes !== "string" ||
          schedule_notes.length > 500
        )
      )
    ) {
      return res.status(400).json({
        error: "Please check your shift schedule and travel days."
      });
    }

    const cleanShifts = shift_schedules.map(shift => ({
      name: shift.name.trim(),
      departure_time: shift.departure_time,
      return_time: needs_return ? shift.return_time : null,
      return_next_day: needs_return && shift.return_next_day,
      operating_days: [...shift.operating_days].sort((a,b) => a-b)
    }));

// Normalise South African WhatsApp numbers
    let phone = String(whatsapp_number || "").replace(/\D/g, "");

    if (phone.startsWith("0") && phone.length === 10) {
      phone = "27" + phone.slice(1);
    }

    if (!/^27[1-9]\d{8}$/.test(phone)) {
      return res.status(400).json({
        error: "Please enter a valid South African WhatsApp number.",
      });
    }

    const result = await pool.query(
      `
      INSERT INTO public.monthly_transport_interests
      (
        transport_type,
        pickup_area,
        destination,
        departure_time,
        return_time,
        needs_return,
        operating_days,
        passenger_count,
       whatsapp_number,
        whatsapp_consent,
        preferred_start_date,
        schedule_type,
        shift_schedules,
        roster_frequency,
        schedule_notes,
        passenger_id,
        transport_month,
        publication_consent_at
      )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16,date_trunc('month',$11::date::timestamp)::date,CASE WHEN $17::boolean THEN now() ELSE NULL END)
      RETURNING id
      `,
      [
        transport_type,
        pickup_area.trim(),
        destination.trim(),
        departure_time,
        needs_return ? return_time : null,
        needs_return,
        operating_days,
        passenger_count,
        phone,
        true,
        preferred_start_date || null,
        schedule_type,
        JSON.stringify(cleanShifts),
        schedule_type === "rotating" ? roster_frequency : null,
        schedule_notes ? schedule_notes.trim() : null,
        req.farePassengerId || null,
        req.body?.publication_consent === true,
              ]
    );



    return res.status(201).json({
      success: true,
      id: result.rows[0].id,
      message:
        "Thank you! RouteX has received your monthly transport interest.",
    });
  } catch (error) {
    console.error("MONTHLY INTEREST ERROR:", error);

    return res.status(500).json({
      error: "Unable to submit your request. Please try again later.",
    });
  }
});



app.get("/passenger/monthly-transport/offers",
    authenticateFarePassenger,
    async (req,res) => {
        try {
            res.set("Cache-Control","no-store");

            const result = await pool.query(`
                SELECT
                    o.id,
                    o.interest_id,
                    o.driver_id,
                    d.full_name AS driver_name,
                    d.profile_image AS driver_photo,
                    d.vehicle_type,
                    d.vehicle_color,
                    o.monthly_fare,
                    o.driver_message,
                    o.status,
                    o.updated_at::text AS offer_version,
                    COALESCE(
                        o.proposed_start_date,
                        i.preferred_start_date
                    )::text AS start_date
                FROM public.monthly_transport_offers o
                JOIN public.monthly_transport_interests i
                    ON i.id = o.interest_id
                JOIN public.drivers d
                    ON d.id = o.driver_id
                JOIN public.monthly_transport_publications p
                    ON p.interest_id = i.id
                JOIN public.monthly_transport_driver_eligibility e
                    ON e.driver_id = o.driver_id
                JOIN public.monthly_transport_access_memberships m
                    ON m.driver_id = o.driver_id
                JOIN public.monthly_transport_access_settings s
                    ON s.id = 1
                WHERE i.passenger_id = $1
                    AND o.status='pending'
    AND o.driver_confirmed_at IS NOT NULL
    AND o.driver_contact_sharing_consented_at IS NOT NULL
                    AND p.status = 'published'
                    AND p.customer_confirmed_at IS NOT NULL
                    AND (e.eligibility_status = 'Eligible'
    OR (
        FALSE
        AND e.driver_id = 30
        AND e.approval_status = 'test_approved'
        AND i.id = 14
        AND i.passenger_id = 159
    ))
                    AND e.passenger_capacity >= i.passenger_count
                    AND m.status IN ('pending','active','grace')
                    AND m.agreement_accepted_at IS NOT NULL
                    AND m.agreement_version = '2.0'
                    AND s.enabled = true
                    AND s.enforcement_enabled = false
                    AND COALESCE(
                        o.proposed_start_date,
                        i.preferred_start_date
                    ) >= (now() AT TIME ZONE 'Africa/Johannesburg')::date
                    AND NOT EXISTS (
                        SELECT 1
                        FROM public.monthly_transport_assignments a
                        WHERE a.interest_id = i.id
                        AND a.status IN ('confirmed','active','paused')
                    )
                ORDER BY o.monthly_fare ASC, o.id ASC
            `, [req.farePassengerId]);

            return res.json({offers:result.rows});

        } catch(error) {
            console.error("PASSENGER MONTHLY OFFERS:",error);
            return res.status(500).json({
                error:"Unable to load driver offers."
            });
        }
    }
);

app.get("/passenger/monthly-transport/requests",
  authenticateFarePassenger,
  async (req, res) => {
    try {
      res.set("Cache-Control", "no-store");

      const result = await pool.query(
        `
        SELECT
          i.id,
          i.transport_type,
          i.pickup_area,
          i.destination,
          i.departure_time,
          i.return_time,
          i.needs_return,
          i.operating_days,
          i.passenger_count,
          i.schedule_type,
          i.shift_schedules,
          i.roster_frequency,
          i.preferred_start_date::text AS preferred_start_date,
          i.transport_month::text AS transport_month,
          i.created_at,
          CASE
            WHEN a.id IS NOT NULL THEN a.status
            WHEN p.status = 'published' THEN 'awaiting_offers'
            WHEN p.status = 'paused' THEN 'paused'
            WHEN p.status = 'closed' THEN 'closed'
            ELSE 'pending_approval'
          END AS request_status,
          a.agreed_monthly_fare,
          a.start_date AS agreed_start_date,
          a.driver_name,
          a.driver_photo,
          a.driver_phone,
          a.vehicle_type,
          a.vehicle_color,
          (
            SELECT COUNT(*)::integer
            FROM public.monthly_transport_offers o
            JOIN public.monthly_transport_driver_eligibility e
              ON e.driver_id = o.driver_id
            JOIN public.monthly_transport_access_memberships m
              ON m.driver_id = o.driver_id
            JOIN public.monthly_transport_access_settings s
              ON s.id = 1
            WHERE o.interest_id = i.id
              AND o.status = 'pending'
              AND o.driver_confirmed_at IS NOT NULL
              AND o.driver_contact_sharing_consented_at IS NOT NULL
              AND p.status = 'published'
              AND p.customer_confirmed_at IS NOT NULL
              AND (e.eligibility_status = 'Eligible'
    OR (
        FALSE
        AND e.driver_id = 30
        AND e.approval_status = 'test_approved'
        AND i.id = 14
        AND i.passenger_id = 159
    ))
              AND e.passenger_capacity >= i.passenger_count
              AND m.status IN ('pending','active','grace')
              AND m.agreement_accepted_at IS NOT NULL
              AND m.agreement_version = '2.0'
              AND s.enabled = true
              AND s.enforcement_enabled = false
              AND COALESCE(o.proposed_start_date,i.preferred_start_date)
                >= (now() AT TIME ZONE 'Africa/Johannesburg')::date
              AND NOT EXISTS (
                SELECT 1
                FROM public.monthly_transport_assignments ma
                WHERE ma.interest_id = i.id
                  AND ma.status IN ('confirmed','active','paused')
              )
          ) AS offer_count
        FROM public.monthly_transport_interests i
        LEFT JOIN public.monthly_transport_publications p
          ON p.interest_id = i.id
        LEFT JOIN LATERAL (
          SELECT
            ma.id,
            ma.status,
            ma.agreed_monthly_fare,
            ma.start_date::text AS start_date,
            d.full_name AS driver_name,
            d.profile_image AS driver_photo,
            NULL::text AS driver_phone,
            d.vehicle_type,
            d.vehicle_color
          FROM public.monthly_transport_assignments ma
          LEFT JOIN public.drivers d
            ON d.id = ma.driver_id
          WHERE ma.interest_id = i.id
          ORDER BY ma.id DESC
          LIMIT 1
        ) a ON true
        WHERE i.passenger_id = $1
        ORDER BY i.created_at DESC
        `,
        [req.farePassengerId]
      );

      return res.json({ requests: result.rows });

    } catch (error) {
      console.error("PASSENGER MONTHLY REQUESTS:", error);
      return res.status(500).json({
        error: "Unable to load monthly transport requests."
      });
    }
  }
);

app.get("/monthly-transport/my-routes", authenticateDriver, async (req, res) => {
  try {
   const result = await pool.query(`
  SELECT
    r.*,
    a.occupied_seats,
    a.available_seats,
    COALESCE((
      SELECT json_agg(
        json_build_object(
          'id', s.id,
          'stop_label', s.stop_label,
          'latitude', s.latitude,
          'longitude', s.longitude,
          'stop_order', s.stop_order,
          'driver_approved', s.driver_approved
        )
        ORDER BY s.stop_order, s.id
      )
      FROM public.monthly_route_stops s
      WHERE s.route_id = r.id
    ), '[]'::json) AS stops
  FROM public.monthly_routes r
  JOIN public.monthly_route_availability a ON a.route_id = r.id
  WHERE r.driver_id = $1
  ORDER BY r.created_at DESC
`, [req.authenticatedDriverId]);
    res.json(result.rows);
  } catch (error) {
    console.error("MONTHLY MY ROUTES ERROR:", error);
    res.status(500).json({ error: "Unable to load monthly routes." });
  }
});

app.post("/monthly-transport/my-routes", authenticateDriver, async (req, res) => {
  try {
    const {
      route_name, origin_label, destination_label,
      origin_lat = null, origin_lng = null,
      destination_lat = null, destination_lng = null,
      morning_departure, afternoon_return,
      operating_days = [1,2,3,4,5], seat_capacity, monthly_fare
    } = req.body || {};
    const seats = Number(seat_capacity);
    const fare = Number(monthly_fare);
    if (![route_name, origin_label, destination_label].every(monthlyLabelValid) ||
        !monthlyTimeValid(morning_departure) || !monthlyTimeValid(afternoon_return) ||
        !monthlyDaysValid(operating_days) ||
        !Number.isInteger(seats) || seats < 1 || seats > 30 ||
        !Number.isFinite(fare) || fare <= 0 || fare > 100000 ||
        !monthlyCoordinateValid(origin_lat, 90) || !monthlyCoordinateValid(origin_lng, 180) ||
        !monthlyCoordinateValid(destination_lat, 90) || !monthlyCoordinateValid(destination_lng, 180)) {
      return res.status(400).json({ error: "Please provide valid route, schedule, seat and fare details." });
    }
    const result = await pool.query(`
      INSERT INTO public.monthly_routes
        (driver_id, route_name, origin_label, destination_label, origin_lat, origin_lng,
         destination_lat, destination_lng, morning_departure, afternoon_return,
         operating_days, seat_capacity, monthly_fare, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'draft') RETURNING *
    `, [req.authenticatedDriverId, route_name.trim(), origin_label.trim(), destination_label.trim(),
        origin_lat, origin_lng, destination_lat, destination_lng,
        morning_departure, afternoon_return, operating_days, seats, fare]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error("MONTHLY CREATE ROUTE ERROR:", error);
    res.status(500).json({ error: "Unable to create monthly route." });
  }
});

app.patch("/monthly-transport/my-routes/:id/status", authenticateDriver, async (req, res) => {
  try {
    const { status } = req.body || {};
    if (!['draft', 'active', 'paused', 'closed'].includes(status) || !/^\d+$/.test(req.params.id)) {
      return res.status(400).json({ error: "Invalid route or status." });
    }
    // A route may only be activated after its pickup points have been approved.
    if (status === 'active') {
      const stops = await pool.query(`
        SELECT COUNT(*)::int AS total FROM public.monthly_route_stops
        WHERE route_id=$1 AND driver_approved=true
      `, [req.params.id]);
      if (stops.rows[0].total < 1) {
        return res.status(409).json({ error: "Add and approve a safe pickup point before activating this route." });
      }
    }
    const result = await pool.query(`
      UPDATE public.monthly_routes SET status=$1, updated_at=now()
      WHERE id=$2 AND driver_id=$3 RETURNING *
    `, [status, req.params.id, req.authenticatedDriverId]);
    if (!result.rowCount) return res.status(404).json({ error: "Route not found." });
    res.json(result.rows[0]);
  } catch (error) {
    console.error("MONTHLY STATUS ERROR:", error);
    res.status(500).json({ error: "Unable to update monthly route." });
  }
});

app.post("/monthly-transport/my-routes/:id/stops", authenticateDriver, async (req, res) => {
  try {
    const { stop_label, latitude, longitude, stop_order, pickup_allowed = true, dropoff_allowed = true } = req.body || {};
    if (!/^\d+$/.test(req.params.id) || !monthlyLabelValid(stop_label) ||
        !monthlyCoordinateValid(latitude, 90) || latitude == null ||
        !monthlyCoordinateValid(longitude, 180) || longitude == null ||
        !Number.isInteger(stop_order) || stop_order < 0 || stop_order > 100 ||
        typeof pickup_allowed !== 'boolean' || typeof dropoff_allowed !== 'boolean') {
      return res.status(400).json({ error: "Invalid pickup point details." });
    }
    const result = await pool.query(`
      INSERT INTO public.monthly_route_stops
        (route_id, stop_label, latitude, longitude, stop_order, pickup_allowed, dropoff_allowed, driver_approved)
      SELECT r.id, $3, $4, $5, $6, $7, $8, false
      FROM public.monthly_routes r WHERE r.id=$1 AND r.driver_id=$2 AND r.status IN ('draft','paused')
      RETURNING *
    `, [req.params.id, req.authenticatedDriverId, stop_label.trim(), latitude, longitude, stop_order, pickup_allowed, dropoff_allowed]);
    if (!result.rowCount) return res.status(404).json({ error: "Draft or paused route not found." });
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: "A stop with this order already exists." });
    console.error("MONTHLY STOP ERROR:", error);
    res.status(500).json({ error: "Unable to save pickup point." });
  }
});

app.patch("/monthly-transport/my-routes/:routeId/stops/:stopId/approve", authenticateDriver, async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.routeId) || !/^\d+$/.test(req.params.stopId)) return res.status(400).json({ error: "Invalid pickup point." });
    const result = await pool.query(`
      UPDATE public.monthly_route_stops s SET driver_approved=true
      FROM public.monthly_routes r
      WHERE s.id=$1 AND s.route_id=r.id AND r.id=$2 AND r.driver_id=$3
      RETURNING s.*
    `, [req.params.stopId, req.params.routeId, req.authenticatedDriverId]);
    if (!result.rowCount) return res.status(404).json({ error: "Pickup point not found." });
    res.json(result.rows[0]);
  } catch (error) {
    console.error("MONTHLY APPROVE STOP ERROR:", error);
    res.status(500).json({ error: "Unable to approve pickup point." });
  }
});

app.get("/monthly-transport/routes", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT r.id, r.route_name, r.origin_label, r.destination_label,
             r.origin_lat, r.origin_lng, r.destination_lat, r.destination_lng,
             r.morning_departure, r.afternoon_return, r.operating_days,
             r.monthly_fare, a.available_seats, a.seat_capacity,
             COALESCE((SELECT json_agg(json_build_object(
               'id', s.id, 'label', s.stop_label, 'latitude', s.latitude,
               'longitude', s.longitude, 'pickup_allowed', s.pickup_allowed,
               'dropoff_allowed', s.dropoff_allowed) ORDER BY s.stop_order)
               FROM public.monthly_route_stops s
               WHERE s.route_id=r.id AND s.driver_approved=true), '[]'::json) AS stops
      FROM public.monthly_routes r
      JOIN public.monthly_route_availability a ON a.route_id=r.id
      WHERE r.status='active'
      ORDER BY r.created_at DESC LIMIT 100
    `);
    res.json(result.rows);
  } catch (error) {
    console.error("MONTHLY PUBLIC ROUTES ERROR:", error);
    res.status(500).json({ error: "Unable to load monthly transport routes." });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// Add to backend/server.js, alongside the other /admin routes.
// Uses the existing admin dashboard access key, not the public interest form.
app.get("/admin/monthly-transport/interests", async (req, res) => {
  try {
    const configuredKey = process.env.ADMIN_DASHBOARD_KEY;
    const suppliedKey = req.get("X-RouteX-Admin-Key") || "";
    if (!configuredKey || !suppliedKey ||
        !crypto.timingSafeEqual(
          Buffer.from(crypto.createHash("sha256").update(suppliedKey).digest()),
          Buffer.from(crypto.createHash("sha256").update(configuredKey).digest())
        )) {
      return res.status(403).json({ error: "Admin access denied." });
    }
    const result = await pool.query(`
      SELECT id, transport_type, pickup_area, destination,
             departure_time, return_time, needs_return, operating_days,
             passenger_count, whatsapp_number, preferred_start_date, created_at
      FROM public.monthly_transport_interests
      ORDER BY id DESC
      LIMIT 500
    `);
    return res.json(result.rows);
  } catch (error) {
    console.error("ADMIN MONTHLY INTERESTS ERROR:", error);
    return res.status(500).json({ error: "Unable to load monthly transport interests." });
  }
});



app.get("/driver/growth-partner/stats", authenticateDriver, async (req, res) => {
  try {
    const driverId = req.authenticatedDriverId;

    const partner = await pool.query(
      `SELECT id, full_name, referral_code
       FROM drivers
       WHERE id = $1 AND id IN (26, 39)`,
      [driverId]
    );

    if (!partner.rows.length) {
      return res.status(403).json({
        error: "Growth Partner access not enabled."
      });
    }

    const driver = partner.rows[0];
    const code = driver.referral_code;

    const passengers = await pool.query(
      `SELECT COUNT(*) AS total
       FROM passengers
       WHERE UPPER(TRIM(referral_code)) = UPPER($1)`,
      [code]
    );

    const applications = await pool.query(
      `SELECT COUNT(*) AS total
       FROM driver_applications
       WHERE UPPER(TRIM(referral_code)) = UPPER($1)`,
      [code]
    );

    const trips = await pool.query(
      `SELECT COUNT(*) AS total
       FROM trip_bookings tb
       JOIN passengers p ON p.id = tb.passenger_id
       WHERE UPPER(TRIM(p.referral_code)) = UPPER($1)
         AND tb.booking_status = 'Completed'
         AND tb.trip_status = 'Completed'`,
      [code]
    );

    res.json({
      partner_name: driver.full_name.trim(),
      referral_code: code,
      passengers_recruited: Number(passengers.rows[0].total),
      driver_applications: Number(applications.rows[0].total),
      completed_trips: Number(trips.rows[0].total)
    });

  } catch (error) {
    console.error("GROWTH PARTNER STATS ERROR:", error);
    res.status(500).json({
      error: "Unable to load Growth Partner statistics."
    });
  }
});
