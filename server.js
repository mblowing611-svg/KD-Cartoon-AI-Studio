const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const JOBS_FILE = path.join(DATA_DIR, "jobs.json");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use(express.json({ limit: "2mb" }));

function readJobs() {
  try { return JSON.parse(fs.readFileSync(JOBS_FILE, "utf8")); }
  catch { return []; }
}
function writeJobs(jobs) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs, null, 2));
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
    const safe = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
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
    paidGenerationEnabled: false,
    message: "Backend is running. An AI video provider has not been connected."
  });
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
  const files = fs.existsSync(UPLOAD_DIR) ? fs.readdirSync(UPLOAD_DIR) : [];
  res.json(files.map(publicAsset));
});

app.get("/api/assets/:name", (req, res) => {
  const name = path.basename(req.params.name);
  const filePath = path.join(UPLOAD_DIR, name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: "Asset not found." });
  res.sendFile(filePath);
});

app.get("/api/jobs", (_req, res) => res.json(readJobs()));

app.get("/api/jobs/:id", (req, res) => {
  const job = readJobs().find(j => j.id === req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found." });
  res.json(job);
});

app.post("/api/generate", (req, res) => {
  const { prompt, mode } = req.body || {};
  if (!String(prompt || "").trim()) {
    return res.status(400).json({ error: "Please write a prompt." });
  }
  // Deliberately do not pretend to generate video or call a paid provider.
  return res.status(503).json({
    error: "Backend is online, but AI video generation is not connected yet. No paid API has been enabled."
  });
});

app.get("/", (_req, res) => {
  res.type("text").send("KD Cartoon AI Studio backend is online.");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`KD Cartoon AI Studio backend listening on ${PORT}`);
});
