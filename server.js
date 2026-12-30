const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "https://mblowing611-svg.github.io");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const JOBS_FILE = path.join(DATA_DIR, "jobs.json");
const ZAI_API_KEY = process.env.ZAI_API_KEY;
const JSON2VIDEO_API_KEY = process.env.JSON2VIDEO_API_KEY;
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use(express.json({ limit: "2mb" }));

function readJobs() {
  try {
    return JSON.parse(fs.readFileSync(JOBS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function publicAsset(file) {
  return {
    name: file,
    url: `/api/assets/${encodeURIComponent(file)}`
  };
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safe = path.basename(file.originalname)
      .replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safe}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024, files: 10 }
});

app.get("/api/status", (_req, res) => {
  res.json({
    server: "online",
    configured: false,
    textAIConfigured: Boolean(ZAI_API_KEY),
    paidGenerationEnabled: false,
    message: ZAI_API_KEY
      ? "Z.AI text API key is present. Video provider is not connected."
      : "Add ZAI_API_KEY in Render Environment."
  });
});

// Z.AI text generation: stories, scripts and prompts only.
app.post("/api/ai/text", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();

  if (!prompt) {
    return res.status(400).json({ error: "Please enter a prompt." });
  }

  if (!ZAI_API_KEY) {
    return res.status(503).json({
      error: "ZAI_API_KEY is missing from Render Environment."
    });
  }

  try {
    const response = await fetch(
      "https://api.z.ai/api/paas/v4/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${ZAI_API_KEY}`
        },
        body: JSON.stringify({
          model: "glm-4.7-flash",
          messages: [
            {
              role: "system",
              content: "You are a creative assistant for a family-friendly cartoon animation studio. Create original stories, scripts, titles and scene prompts."
            },
            { role: "user", content: prompt }
          ],
          stream: false
        })
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
  console.error("Z.AI API ERROR:", {
    httpStatus: response.status,
    errorCode: data?.error?.code,
    errorMessage: data?.error?.message
  });

  return res.status(502).json({
    error: response.status === 401
      ? "API Key authentication failed."
      : response.status === 429
        ? `Z.AI Error ${data?.error?.code || 429}: ${data?.error?.message || "Quota or rate limit issue."}`
        : `Z.AI Error ${data?.error?.code || response.status}: ${data?.error?.message || "Request failed."}`
  });
}

    const text = data?.choices?.[0]?.message?.content;

    if (!text) {
      return res.status(502).json({
        error: "Z.AI returned no text."
      });
    }

    res.json({ text, model: "glm-4.7-flash" });

  } catch (error) {
    console.error("Z.AI connection error:", error.message);
    res.status(502).json({
      error: "Could not connect to Z.AI."
    });
  }
});

app.post("/api/upload", upload.array("files", 10), (req, res) => {
  const files = (req.files || []).map(f => ({
    name: f.filename,
    originalName: f.originalname,
    url: `/api/assets/${encodeURIComponent(f.filename)}`
  }));
  res.json(files);
});

app.get("/api/assets", (_req, res) => {
  const files = fs.existsSync(UPLOAD_DIR)
    ? fs.readdirSync(UPLOAD_DIR)
    : [];
  res.json(files.map(publicAsset));
});

app.get("/api/assets/:name", (req, res) => {
  const name = path.basename(req.params.name);
  const filePath = path.join(UPLOAD_DIR, name);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Asset not found." });
  }

  res.sendFile(filePath);
});

app.get("/api/jobs", (_req, res) => res.json(readJobs()));

app.get("/api/jobs/:id", (req, res) => {
  const job = readJobs().find(j => j.id === req.params.id);

  if (!job) {
    return res.status(404).json({ error: "Job not found." });
  }

  res.json(job);
});

app.post("/api/generate", (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();

  if (!prompt) {
    return res.status(400).json({ error: "Please write a prompt." });
  }

  res.status(503).json({
    error: "Video generation is not connected. Z.AI text API cannot generate video. No paid video API has been enabled."
  });
});

app.get("/", (_req, res) => {
  res.type("text").send("KD Cartoon AI Studio backend is online.");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`KD Cartoon AI Studio listening on ${PORT}`);
});
