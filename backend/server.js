
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const crypto = require("crypto");
const { Pool } = require("pg");

const {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand
} = require("@aws-sdk/client-s3");

const app = express();
const PORT = process.env.PORT || 5000;

if (!process.env.DATABASE_URL ||
    !process.env.JWT_SECRET ||
    !process.env.ADMIN_PASSWORD_HASH) {
  throw new Error("Missing required environment variables");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
  }
});

app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL
    ? process.env.FRONTEND_URL.split(",").map(x => x.trim())
    : false
}));
app.use(express.json({ limit: "1mb" }));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024,
    files: 2
  }
});

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS apps (
      id UUID PRIMARY KEY,
      name VARCHAR(150) NOT NULL,
      category VARCHAR(60) NOT NULL,
      version VARCHAR(40) NOT NULL,
      description TEXT NOT NULL,
      icon_key TEXT NOT NULL,
      apk_key TEXT NOT NULL,
      apk_size BIGINT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      downloads BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS apps_status_created_idx
    ON apps(status, created_at DESC);
  `);

  console.log("Database initialized");
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ")
    ? auth.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Admin authentication required"
    });
  }

  try {
    req.admin = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired session"
    });
  }
}

async function storeFile(file, key, contentType) {
  await r2.send(new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    Body: file.buffer,
    ContentLength: file.size,
    ContentType: contentType
  }));

  return key;
}

async function deleteR2File(key) {
  if (!key) return;

  await r2.send(new DeleteObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key
  }));
}

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    service: "APKHAVEN API"
  });
});

// Admin login
app.post("/api/admin/login", loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (!email || !password ||
        email.toLowerCase() !== process.env.ADMIN_EMAIL.toLowerCase()) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password"
      });
    }

    const valid = await bcrypt.compare(
      password,
      process.env.ADMIN_PASSWORD_HASH
    );

    if (!valid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password"
      });
    }

    const token = jwt.sign(
      { role: "admin", email: process.env.ADMIN_EMAIL },
      process.env.JWT_SECRET,
      { expiresIn: "8h" }
    );

    res.json({
      success: true,
      token,
      admin: { email: process.env.ADMIN_EMAIL }
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({
      success: false,
      message: "Login failed"
    });
  }
});

// Public app catalogue
app.get("/api/apps", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, name, category, version, description,
             apk_size, downloads, created_at
      FROM apps
      WHERE status = 'published'
      ORDER BY created_at DESC
    `);

    res.json({
      success: true,
      apps: result.rows
    });
  } catch (error) {
    console.error("Catalogue error:", error);
    res.status(500).json({
      success: false,
      message: "Could not load applications"
    });
  }
});

// Admin application catalogue
app.get("/api/admin/apps", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM apps ORDER BY created_at DESC
    `);

    res.json({ success: true, apps: result.rows });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Could not load admin applications"
    });
  }
});

// Upload application
app.post(
  "/api/admin/apps",
  requireAdmin,
  upload.fields([
    { name: "icon", maxCount: 1 },
    { name: "apk", maxCount: 1 }
  ]),
  async (req, res) => {
    let iconKey;
    let apkKey;

    try {
      const { name, category, version, description } = req.body;
      const icon = req.files?.icon?.[0];
      const apk = req.files?.apk?.[0];

      const allowedCategories = [
        "Tools", "Games", "Social",
        "Education", "Entertainment"
      ];

      if (!name?.trim() || !version?.trim() ||
          !description?.trim() ||
          !allowedCategories.includes(category) ||
          !icon || !apk) {
        return res.status(400).json({
          success: false,
          message: "Complete all required fields"
        });
      }

      if (!["image/png", "image/jpeg", "image/webp"].includes(icon.mimetype)) {
        return res.status(400).json({
          success: false,
          message: "Icon must be PNG, JPEG or WebP"
        });
      }

      if (!apk.originalname.toLowerCase().endsWith(".apk")) {
        return res.status(400).json({
          success: false,
          message: "Only APK files are accepted"
        });
      }

      // Keep new uploads unpublished until they pass security review.
      const id = crypto.randomUUID();
      const prefix = `apps/${id}`;

      iconKey = `${prefix}/icon`;
      apkKey = `${prefix}/application.apk`;

      await storeFile(icon, iconKey, icon.mimetype);
      await storeFile(
        apk,
        apkKey,
        "application/vnd.android.package-archive"
      );

      await pool.query(`
        INSERT INTO apps
        (id, name, category, version, description,
         icon_key, apk_key, apk_size, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending')
      `, [
        id, name.trim(), category, version.trim(),
        description.trim(), iconKey, apkKey, apk.size
      ]);

      res.status(201).json({
        success: true,
        message: "APK uploaded and awaiting security review",
        id
      });

    } catch (error) {
      console.error("Upload error:", error);

      await Promise.allSettled([
        deleteR2File(iconKey),
        deleteR2File(apkKey)
      ]);

      res.status(500).json({
        success: false,
        message: "Application upload failed"
      });
    }
  }
);

// Publish only after an independent malware and permission review.
app.patch(
  "/api/admin/apps/:id/publish",
  requireAdmin,
  async (req, res) => {
    try {
      const result = await pool.query(`
        UPDATE apps
        SET status = 'published'
        WHERE id = $1 AND status = 'pending'
        RETURNING id
      `, [req.params.id]);

      if (!result.rowCount) {
        return res.status(404).json({
          success: false,
          message: "Pending application not found"
        });
      }

      res.json({
        success: true,
        message: "Application published"
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Publishing failed"
      });
    }
  }
);

// Delete application
app.delete(
  "/api/admin/apps/:id",
  requireAdmin,
  async (req, res) => {
    try {
      const result = await pool.query(
        "DELETE FROM apps WHERE id = $1 RETURNING icon_key, apk_key",
        [req.params.id]
      );

      if (!result.rowCount) {
        return res.status(404).json({
          success: false,
          message: "Application not found"
        });
      }

      const appRecord = result.rows[0];

      await Promise.allSettled([
        deleteR2File(appRecord.icon_key),
        deleteR2File(appRecord.apk_key)
      ]);

      res.json({
        success: true,
        message: "Application deleted"
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Deletion failed"
      });
    }
  }
);

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`APKHAVEN API running on port ${PORT}`);
    });
  })
  .catch(error => {
    console.error("Startup failed:", error);
    process.exit(1);
  });
