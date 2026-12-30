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

const ZAI_API_KEY = process.env.ZAI_API_KEY;
const AGNES_API_KEY = process.env.AGNES_API_KEY;

// SAFETY LOCKS: Default অবস্থায় Video Generation বন্ধ থাকবে।
const AGNES_GENERATION_ENABLED =
  process.env.ENABLE_AGNES_GENERATION === "true" &&
  process.env.AGNES_FREE_ACCESS_CONFIRMED === "true";

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use(express.json({ limit: "2mb" }));

// CORS
app.use((req, res, next) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    "https://mblowing611-svg.github.io"
  );
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, OPTIONS"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-KD-Code"
  );

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

// ACCESS CODE: APP_ACCESS_CODE সেট থাকলে অন্য কেউ তোমার API key ব্যবহার করতে পারবে না।
app.use((req, res, next) => {
  const code = process.env.APP_ACCESS_CODE;

  if (req.method === "POST" && code && req.get("X-KD-Code") !== code) {
    return res.status(401).json({ error: "Access code ভুল বা দেওয়া হয়নি।" });
  }

  next();
});

// JOB STORAGE
function readJobs() {
  try {
    return JSON.parse(fs.readFileSync(JOBS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function saveJobs(jobs) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs, null, 2));
}

function updateJob(id, updates) {
  const jobs = readJobs();
  const index = jobs.findIndex(job => job.id === id);

  if (index === -1) return;

  jobs[index] = {
    ...jobs[index],
    ...updates,
    updatedAt: new Date().toISOString()
  };

  saveJobs(jobs);
}

function publicAsset(file) {
  return {
    name: file,
    url: `/api/assets/${encodeURIComponent(file)}`
  };
}

// UPLOAD SETTINGS
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },

  filename: (_req, file, cb) => {
    const safe = path.basename(file.originalname)
      .replace(/[^a-zA-Z0-9._-]/g, "_");

    cb(
      null,
      `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safe}`
    );
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024,
    files: 10
  }
});

// SERVER STATUS
app.get("/api/status", (_req, res) => {
  res.json({
    server: "online",
    textAIConfigured: Boolean(ZAI_API_KEY),
    agnesKeyPresent: Boolean(AGNES_API_KEY),
    videoGenerationEnabled: AGNES_GENERATION_ENABLED,
    paidGenerationEnabled: false,

    message: AGNES_GENERATION_ENABLED
      ? "Agnes generation is enabled."
      : AGNES_API_KEY
        ? "Agnes key detected. Video generation is safely locked."
        : "Video provider is not enabled."
  });
});

// Z.AI TEXT AI
app.post("/api/ai/text", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();

  if (!prompt) {
    return res.status(400).json({
      error: "Please enter a prompt."
    });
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
              content:
                "You are a creative assistant for a family-friendly cartoon animation studio. Create original stories, scripts, titles and scene prompts."
            },
            {
              role: "user",
              content: prompt
            }
          ],

          stream: false
        })
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error("Z.AI error:", response.status);

      return res.status(502).json({
        error: response.status === 401
          ? "API Key authentication failed."
          : response.status === 429
            ? "Z.AI quota or rate limit issue."
            : "Z.AI request failed."
      });
    }

    const text = data?.choices?.[0]?.message?.content;

    if (!text) {
      return res.status(502).json({
        error: "Z.AI returned no text."
      });
    }

    res.json({
      text,
      model: "glm-4.7-flash"
    });

  } catch (error) {
    console.error("Z.AI connection error:", error.message);

    res.status(502).json({
      error: "Could not connect to Z.AI."
    });
  }
});

// UPLOAD FILES
app.post("/api/upload", upload.array("files", 10), (req, res) => {
  const files = (req.files || []).map(file => ({
    name: file.filename,
    originalName: file.originalname,
    url: `/api/assets/${encodeURIComponent(file.filename)}`
  }));

  res.json(files);
});

// ASSET LIST
app.get("/api/assets", (_req, res) => {
  const files = fs.existsSync(UPLOAD_DIR)
    ? fs.readdirSync(UPLOAD_DIR)
    : [];

  res.json(files.map(publicAsset));
});

// GET ASSET
app.get("/api/assets/:name", (req, res) => {
  const name = path.basename(req.params.name);
  const filePath = path.join(UPLOAD_DIR, name);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({
      error: "Asset not found."
    });
  }

  res.sendFile(filePath);
});

// GENERATION HISTORY
app.get("/api/jobs", (_req, res) => {
  res.json(readJobs());
});

app.get("/api/jobs/:id", (req, res) => {
  const job = readJobs().find(
    item => item.id === req.params.id
  );

  if (!job) {
    return res.status(404).json({
      error: "Job not found."
    });
  }

  res.json(job);
});

// CHECK AGNES VIDEO TASK
async function monitorAgnesJob(jobId, videoId) {
  const maxAttempts = 180;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 3000));

    try {
      const response = await fetch(
        "https://apihub.agnes-ai.com/agnesapi" +
        `?video_id=${encodeURIComponent(videoId)}` +
        "&model_name=agnes-video-2.5-flash",

        {
          headers: {
            "Authorization": `Bearer ${AGNES_API_KEY}`
          }
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        continue;
      }

      const status = String(
        data?.status ||
        data?.data?.status ||
        ""
      ).toLowerCase();

      const output =
        data?.url ||
        data?.video_url ||
        data?.data?.url ||
        data?.data?.video_url ||
        data?.output?.url;

      if (
        ["completed", "complete", "success", "succeeded", "finished"].includes(status)
        || output
      ) {
        updateJob(jobId, {
          status: "succeeded",
          output: output || null,
          localOutput: null,
          providerResponse: data
        });

        return;
      }

      if (
        ["failed", "error", "canceled", "cancelled"].includes(status)
      ) {
        updateJob(jobId, {
          status: "failed",
          error: data?.error || data?.message || "Video generation failed."
        });

        return;
      }

    } catch (error) {
      console.error("Agnes polling error:", error.message);
    }
  }

  updateJob(jobId, {
    status: "failed",
    error: "Video task timed out. Check provider dashboard."
  });
}

// VIDEO GENERATION
app.post("/api/generate", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();

  if (!prompt) {
    return res.status(400).json({
      error: "Please write a prompt."
    });
  }

  // SAFETY LOCK
  if (!AGNES_GENERATION_ENABLED) {
    return res.status(503).json({
      error: AGNES_API_KEY
        ? "Agnes key detected, but video generation is locked. Verify free access first."
        : "Video generation is not enabled."
    });
  }

  if (!AGNES_API_KEY) {
    return res.status(503).json({
      error: "AGNES_API_KEY is missing."
    });
  }

  const mode = req.body?.mode === "image"
    ? "image"
    : "text";

  const ratio = String(
    req.body?.aspectRatio || "9:16"
  );

  const allowedRatios = [
    "21:9",
    "16:9",
    "4:3",
    "1:1",
    "3:4",
    "9:16"
  ];

  const aspectRatio = allowedRatios.includes(ratio)
    ? ratio
    : "9:16";
const durationPreset = String(req.body?.durationFrames || "");

const durationMap = {
  "81": 5,
  "97": 6,
  "121": 8
};

const requestedSeconds = Number(req.body?.durationSeconds);

const seconds = durationMap[durationPreset] ||
  (Number.isFinite(requestedSeconds) &&
   requestedSeconds >= 4 &&
   requestedSeconds <= 12
    ? Math.round(requestedSeconds)
    : 5);
  const jobId = crypto.randomUUID();

  const job = {
    id: jobId,
    prompt,
    mode,
    status: "processing",
    output: null,
    localOutput: null,
    createdAt: new Date().toISOString()
  };

  const jobs = readJobs();
  jobs.unshift(job);
  saveJobs(jobs);

  try {
    const body = {
      mode: mode === "image" ? "keyframe" : "text",
      prompt,
      seconds: String(seconds),
      size: "720P",
      aspect_ratio: aspectRatio,
      n: 1
    };

    // Image-to-Video: uploaded image must be publicly reachable.
    if (mode === "image") {
      const imageName = path.basename(
        String(req.body?.imageName || "")
      );

      const imagePath = path.join(UPLOAD_DIR, imageName);

      if (!imageName || !fs.existsSync(imagePath)) {
        updateJob(jobId, {
          status: "failed",
          error: "Reference image not found."
        });

        return res.status(400).json({
          error: "Please upload a reference image."
        });
      }

      const baseUrl =
        process.env.RENDER_EXTERNAL_URL ||
        `${req.protocol}://${req.get("host")}`;

      body.first_frame =
        `${baseUrl}/api/assets/${encodeURIComponent(imageName)}`;
    }

    const response = await fetch(
      "https://apihub.agnes-ai.com/v1/videos",
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${AGNES_API_KEY}`
        },

        body: JSON.stringify(body)
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      updateJob(jobId, {
        status: "failed",
        error: "Agnes video request failed."
      });

      console.error("Agnes API error:", response.status);

      return res.status(502).json({
        error: "Agnes request failed. Check account and API limits."
      });
    }

    const videoId =
      data?.video_id ||
      data?.id ||
      data?.data?.video_id;

    if (!videoId) {
      updateJob(jobId, {
        status: "failed",
        error: "Agnes did not return a video task ID."
      });

      return res.status(502).json({
        error: "No video task ID returned by Agnes."
      });
    }

    updateJob(jobId, {
      providerId: String(videoId)
    });

    // Background status checking
    monitorAgnesJob(jobId, String(videoId));

    return res.status(202).json({
      id: jobId,
      status: "processing",
      message: "Video task submitted."
    });

  } catch (error) {
    console.error("Video generation error:", error.message);

    updateJob(jobId, {
      status: "failed",
      error: "Could not connect to Agnes."
    });

    return res.status(502).json({
      error: "Could not connect to video provider."
    });
  }
});

// HOME
app.get("/", (_req, res) => {
  res.type("text").send(
    "KD Cartoon AI Studio backend is online."
  );
});

// START SERVER
app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `KD Cartoon AI Studio listening on port ${PORT}`
  );
});
