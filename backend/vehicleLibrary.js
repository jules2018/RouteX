const multer = require("multer");
const crypto = require("crypto");

module.exports = function registerVehicleLibrary(app, pool, supabase) {

  const bucket = "vehicle-illustrations";

  const normalize = value =>
    String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");

  const normalizeColor = value =>
    normalize(value)
      .replace(/^wit$/, "white")
      .replace(/^swart$/, "black")
      .replace(/^rooi$/, "red")
      .replace(/^siver$/, "silver")
      .replace(/^gray$/, "grey")
      .replace(/^navy blue$/, "navy")
      .replace(/^dark blue$/, "navy");

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 2 * 1024 * 1024,
      files: 2,
      fields: 5,
      fieldSize: 4096
    },
    fileFilter(req, file, callback) {
      const allowed = [
        "image/webp",
        "image/png",
        "image/jpeg"
      ];

      if (!allowed.includes(file.mimetype)) {
        return callback(new Error("Unsupported image format"));
      }

      callback(null, true);
    }
  }).fields([
    { name: "profile", maxCount: 1 },
    { name: "tracking", maxCount: 1 }
  ]);

  function validImage(file) {
    if (!file || !Buffer.isBuffer(file.buffer)) return false;

    const b = file.buffer;

    if (file.mimetype === "image/webp") {
      return b.length >= 12 &&
        b.toString("ascii", 0, 4) === "RIFF" &&
        b.toString("ascii", 8, 12) === "WEBP";
    }

    if (file.mimetype === "image/png") {
      return b.length >= 8 &&
        b.subarray(0, 8).equals(
          Buffer.from([137,80,78,71,13,10,26,10])
        );
    }

    if (file.mimetype === "image/jpeg") {
      return b.length >= 3 &&
        b[0] === 255 && b[1] === 216 && b[2] === 255;
    }

    return false;
  }

  app.get("/admin/vehicle-library", async (req, res) => {
    try {
      const [library, drivers] = await Promise.all([
        pool.query(`
          SELECT *
          FROM public.routex_vehicle_illustrations
          ORDER BY vehicle_model, vehicle_color
        `),
        pool.query(`
          SELECT id, full_name, vehicle_type,
                 vehicle_color, operating_town
          FROM public.drivers
          WHERE role = 'driver'
          ORDER BY full_name
        `)
      ]);

      const active = library.rows.filter(
        item => item.is_active
      );

      const missing = drivers.rows.filter(driver =>
        !active.some(item =>
          normalizeColor(item.vehicle_color) ===
            normalizeColor(driver.vehicle_color) &&
          [
            item.vehicle_model,
            ...(item.model_aliases || [])
          ].some(name =>
            normalize(name) === normalize(driver.vehicle_type)
          )
        )
      );

      return res.json({
        illustrations: library.rows,
        missing_drivers: missing,
        total_drivers: drivers.rows.length,
        matched_drivers: drivers.rows.length - missing.length
      });

    } catch (error) {
      console.error("ADMIN VEHICLE LIBRARY:", error.message);
      return res.status(500).json({
        error: "Could not load vehicle library"
      });
    }
  });

  app.post("/admin/vehicle-library", (req, res) => {
    upload(req, res, async uploadError => {
      if (uploadError) {
        return res.status(400).json({
          error: uploadError.message
        });
      }

      const uploadedPaths = [];

      try {
        const model = normalize(req.body.vehicle_model);
        const color = normalizeColor(req.body.vehicle_color);

        const aliases = [
          ...new Set(
            String(req.body.model_aliases || "")
              .split(",")
              .map(normalize)
              .filter(Boolean)
          )
        ];

        const assetKey = `${model}-${color}`
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");

        const profile = req.files?.profile?.[0];
        const tracking = req.files?.tracking?.[0];

        if (
          !model || !color || !assetKey ||
          model.length > 100 ||
          color.length > 50 ||
          aliases.length > 30 ||
          aliases.some(alias => alias.length > 100)
        ) {
          return res.status(400).json({
            error: "Invalid vehicle model, colour or aliases"
          });
        }

        if (!validImage(profile) || !validImage(tracking)) {
          return res.status(400).json({
            error: "Two valid vehicle images are required"
          });
        }

        const existing = await pool.query(`
          SELECT id
          FROM public.routex_vehicle_illustrations
          WHERE asset_key = $1
             OR (vehicle_model = $2 AND vehicle_color = $3)
        `, [assetKey, model, color]);

        if (existing.rowCount) {
          return res.status(409).json({
            error: "This vehicle illustration already exists"
          });
        }

        const uploadImage = async (file, folder) => {
          const ext = {
            "image/webp": "webp",
            "image/png": "png",
            "image/jpeg": "jpg"
          }[file.mimetype];

          const suffix = crypto.randomUUID();
          const path = `${folder}/${assetKey}-${suffix}.${ext}`;

          const { error } = await supabase.storage
            .from(bucket)
            .upload(path, file.buffer, {
              contentType: file.mimetype,
              upsert: false
            });

          if (error) throw error;

          uploadedPaths.push(path);

          const { data } = supabase.storage
            .from(bucket)
            .getPublicUrl(path);

          return data.publicUrl;
        };

        const profileUrl = await uploadImage(profile, "profiles");
        const trackingUrl = await uploadImage(tracking, "tracking");

        const result = await pool.query(`
          INSERT INTO public.routex_vehicle_illustrations (
            vehicle_model,
            vehicle_color,
            asset_key,
            model_aliases,
            profile_image_url,
            tracking_image_url
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING *
        `, [
          model,
          color,
          assetKey,
          aliases,
          profileUrl,
          trackingUrl
        ]);

        return res.status(201).json(result.rows[0]);

      } catch (error) {
        if (uploadedPaths.length) {
          try {
            const cleanup = await supabase.storage
              .from(bucket)
              .remove(uploadedPaths);

            if (cleanup.error) {
              console.error(
                "VEHICLE CLEANUP:",
                cleanup.error.message
              );
            }
          } catch (cleanupError) {
            console.error(
              "VEHICLE CLEANUP:",
              cleanupError.message
            );
          }
        }

        console.error("VEHICLE UPLOAD:", error.message);

        return res.status(error.code === "23505" ? 409 : 500)
          .json({
            error: error.code === "23505"
              ? "Vehicle illustration already exists"
              : "Could not save vehicle illustration"
          });
      }
    });
  });
};