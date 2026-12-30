let mode = "text", uploadedReference = null, currentJob = null;
let scenes = JSON.parse(localStorage.getItem("kd-scenes") || "[]");

const $ = id => document.getElementById(id);
const API_BASE = "https://kd-cartoon-ai-studio.onrender.com";

function msg(t) {
  $("message").textContent = t;
}

// Server-এ APP_ACCESS_CODE সেট থাকলে একবার code চাইবে, তারপর ফোনে মনে রাখবে।
async function api(path, options = {}) {
  const url = `${API_BASE}/${path.replace(/^\.?\//, "")}`;
  const send = code => fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), ...(code ? { "X-KD-Code": code } : {}) }
  });

  let code = "";
  try { code = localStorage.getItem("kd-code") || ""; } catch {}

  let r = await send(code);

  if (r.status === 401) {
    code = (window.prompt("Studio access code দাও:") || "").trim();
    if (code) {
      r = await send(code);
      if (r.status !== 401) {
        try { localStorage.setItem("kd-code", code); } catch {}
      }
    }
  }

  return r;
}

// Z.AI TEXT AI BUTTON
const aiTools = document.createElement("div");
aiTools.style.margin = "12px 0";
aiTools.innerHTML = `
  <button type="button" id="makeTextAI" class="secondary small">
    ✦ Generate Story / Improve Prompt
  </button>
  <button type="button" id="undoTextAI" class="ghost small hidden">↶ আগের লেখা</button>
  <p id="textAIStatus" class="message"></p>
`;

$("prompt").insertAdjacentElement("afterend", aiTools);

$("makeTextAI").addEventListener("click", async () => {
  const idea = $("prompt").value.trim();

  if (!idea) {
    $("textAIStatus").textContent = "আগে তোমার Story বা Scene Idea লেখো।";
    return;
  }

  $("makeTextAI").disabled = true;
  $("textAIStatus").textContent = "Z.AI Text AI কাজ করছে...";

  try {
    const r = await api("./api/ai/text", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt:
          "Create a polished family-friendly 3D cartoon video prompt. " +
          "Include character appearance, action, environment, camera movement, " +
          "lighting and visual style. Keep character appearance consistent. " +
          "Return only the final prompt. Idea: " + idea
      })
    });

    const data = await r.json();

    if (!r.ok) {
      throw Error(data.error || "Text AI failed.");
    }

    $("undoTextAI").onclick = () => {
      $("prompt").value = idea;
      $("undoTextAI").classList.add("hidden");
    };
    $("undoTextAI").classList.remove("hidden");
    $("prompt").value = data.text;
    $("textAIStatus").textContent = "✓ AI Prompt তৈরি হয়েছে!";

  } catch (error) {
    $("textAIStatus").textContent = error.message;
  } finally {
    $("makeTextAI").disabled = false;
  }
});

// NAVIGATION
function tab(name) {
  document.querySelectorAll(".tab").forEach(x =>
    x.classList.toggle("active", x.id === name)
  );

  document.querySelectorAll(".nav").forEach(x =>
    x.classList.toggle("active", x.dataset.tab === name)
  );

  if (name === "library") loadAssets();
  if (name === "history") loadHistory();
  if (name === "scenes") renderScenes();
}

document.querySelectorAll(".nav").forEach(b =>
  b.addEventListener("click", () => tab(b.dataset.tab))
);

// VIDEO MODE
document.querySelectorAll(".mode").forEach(b =>
  b.addEventListener("click", () => {
    mode = b.dataset.mode;

    document.querySelectorAll(".mode").forEach(x =>
      x.classList.toggle("active", x === b)
    );

    $("imagePicker").classList.toggle("hidden", mode !== "image");
  })
);

// IMAGE UPLOAD
$("reference").addEventListener("change", async e => {
  const f = e.target.files[0];
  if (!f) return;

  const fd = new FormData();
  fd.append("files", f);

  try {
    const r = await api("./api/upload", {
      method: "POST",
      body: fd
    });

    const a = await r.json();

    if (!r.ok) {
      throw Error(a.error || "Image upload failed.");
    }

    uploadedReference = a[0].name;

    $("referencePreview").innerHTML =
      `<img src="${API_BASE}${a[0].url}"><span>${f.name}</span>`;

  } catch (err) {
    msg(err.message);
  }
});

// VIDEO GENERATION
$("generateBtn").addEventListener("click", async () => {
  const prompt = $("prompt").value.trim();

  if (!prompt) {
    return msg("Please write a prompt.");
  }

  if (mode === "image" && !uploadedReference) {
    return msg("Please upload a reference image.");
  }

  // CHECK BACKEND SAFETY LOCK
  try {
    const sr = await api("./api/status");
    const ss = await sr.json();

    if (!sr.ok || !ss.videoGenerationEnabled) {
      $("generateBtn").disabled = true;
      return msg("Video generation is safely locked until free access is verified.");
    }

  } catch {
    $("generateBtn").disabled = true;
    return msg("Backend not connected. Generation is safely locked.");
  }

  $("generateBtn").disabled = true;
  msg("Sending request...");
  $("jobStatus").textContent = "";

  try {
    const r = await api("./api/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt,
        mode,
        imageName: uploadedReference,
        aspectRatio: $("ratio").value,
        resolution: $("resolution").value,
        durationFrames: $("frames").value
      })
    });

    const j = await r.json();

    if (!r.ok) {
      throw Error(j.error || "Generation failed.");
    }

    currentJob = j;
    msg("Generation started...");
    pollJob(j.id);

  } catch (e) {
    msg(e.message);
  } finally {
    await status();
  }
});

// JOB STATUS
async function pollJob(id) {
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 5000));

    try {
      const r = await api(`./api/jobs/${id}`);
      const j = await r.json();

      if (!r.ok) {
        throw Error(j.error || "Job status failed.");
      }

      $("jobStatus").textContent = `Status: ${j.status}`;

      if (j.status === "succeeded") {
        const url = j.localOutput || j.output;

        if (url) {
          $("resultVideo").src =
            url.startsWith("http") ? url : API_BASE + url;

          $("resultVideo").classList.remove("hidden");
          $("emptyPreview").classList.add("hidden");
          $("resultActions").classList.remove("hidden");
          $("downloadLink").href = $("resultVideo").src;
        }

        msg("Video generated successfully.");
        currentJob = j;
        return;
      }

      if (j.status === "failed" || j.status === "canceled") {
        msg(j.error || "Generation failed.");
        return;
      }

    } catch (e) {
      $("jobStatus").textContent = e.message;
      return;
    }
  }

  msg("Still processing. Check Generation History.");
}

// SCENE BUILDER
$("addSceneBtn").addEventListener("click", () => {
  if (!currentJob) return;

  scenes.push({
    id: currentJob.id,
    prompt: currentJob.prompt,
    url: currentJob.localOutput || currentJob.output ||
      $("resultVideo").src
  });

  saveScenes();
  tab("scenes");
});

function saveScenes() {
  localStorage.setItem("kd-scenes", JSON.stringify(scenes));
  renderScenes();
}

function renderScenes() {
  const box = $("sceneList");
  box.innerHTML = "";

  if (!scenes.length) {
    box.innerHTML =
      '<div class="empty compact">No clips added yet.</div>';
    return;
  }

  scenes.forEach((s, i) => {
    const el = document.createElement("div");
    el.className = "sceneitem";

    el.innerHTML = `
      <div class="grow">
        <b>Scene ${i + 1}</b>
        <small>${escapeHtml(s.prompt)}</small>
      </div>
      <button class="ghost" data-up="${i}">↑</button>
      <button class="ghost" data-down="${i}">↓</button>
      <button class="ghost" data-remove="${i}">✕</button>
    `;

    box.appendChild(el);
  });

  box.querySelectorAll("[data-up]").forEach(b =>
    b.onclick = () => {
      const i = +b.dataset.up;

      if (i > 0) {
        [scenes[i - 1], scenes[i]] =
          [scenes[i], scenes[i - 1]];

        saveScenes();
      }
    }
  );

  box.querySelectorAll("[data-down]").forEach(b =>
    b.onclick = () => {
      const i = +b.dataset.down;

      if (i < scenes.length - 1) {
        [scenes[i + 1], scenes[i]] =
          [scenes[i], scenes[i + 1]];

        saveScenes();
      }
    }
  );

  box.querySelectorAll("[data-remove]").forEach(b =>
    b.onclick = () => {
      scenes.splice(+b.dataset.remove, 1);
      saveScenes();
    }
  );
}

$("clearScenes").onclick = () => {
  scenes = [];
  saveScenes();
};

// MEDIA LIBRARY
$("libraryFiles").addEventListener("change", async e => {
  const fd = new FormData();

  [...e.target.files].forEach(f =>
    fd.append("files", f)
  );

  try {
    const r = await api("./api/upload", {
      method: "POST",
      body: fd
    });

    const j = await r.json();

    if (!r.ok) {
      throw Error(j.error || "Upload failed.");
    }

    loadAssets();

  } catch (err) {
    alert(err.message);
  }
});

async function loadAssets() {
  try {
    const r = await api("./api/assets");
    const a = await r.json();

    if (!r.ok) {
      throw Error("Could not load media.");
    }

    const box = $("assetGrid");
    box.innerHTML = "";

    a.forEach(x => {
      const d = document.createElement("div");
      d.className = "asset";

      const ext = x.name.split(".").pop().toLowerCase();

      const isImg = [
        "png", "jpg", "jpeg", "webp", "gif"
      ].includes(ext);

      const url = x.url.startsWith("http")
        ? x.url
        : API_BASE + x.url;

      d.innerHTML = `
        ${isImg
          ? `<img src="${url}">`
          : `<div class="previewmini">MEDIA FILE</div>`}
        <small>${escapeHtml(x.name)}</small>
      `;

      box.appendChild(d);
    });

  } catch (e) {
    $("assetGrid").textContent =
      "Media library needs the backend server.";
  }
}

// GENERATION HISTORY
async function loadHistory() {
  try {
    const r = await api("./api/jobs");
    const rows = await r.json();

    if (!r.ok) {
      throw Error("Could not load history.");
    }

    const box = $("historyList");
    box.innerHTML = "";

    if (!rows.length) {
      box.innerHTML =
        '<div class="empty compact">No generation jobs yet.</div>';
      return;
    }

    rows.forEach(j => {
      const d = document.createElement("div");
      d.className = "historyitem";

      d.innerHTML = `
        <div class="grow">
          <b>${escapeHtml((j.mode || "").toUpperCase())} ·
          ${escapeHtml(j.status)}</b>
          <small>${escapeHtml(j.prompt)}</small>
        </div>
      `;

      const out = j.localOutput || j.output;

      if (j.status === "succeeded" && out) {
        const a = document.createElement("a");
        a.className = "secondary small";
        a.textContent = "▶ দেখো";
        a.target = "_blank";
        a.rel = "noopener";
        a.href = out.startsWith("http") ? out : API_BASE + out;
        d.appendChild(a);
      }

      box.appendChild(d);
    });

  } catch (e) {
    $("historyList").textContent =
      "Generation history needs the backend server.";
  }
}

// SECURITY
function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

// BACKEND STATUS
async function status() {
  $("engineStatus").textContent = "Server জাগছে… (১ মিনিট লাগতে পারে)";

  try {
    const r = await api("./api/status");

    if (!r.ok) {
      throw Error("Backend status unavailable.");
    }

    const s = await r.json();

    const labels = [];

    labels.push(
      s.textAIConfigured
        ? "Text AI connected"
        : "Text AI not connected"
    );

    labels.push(
      s.videoGenerationEnabled
        ? "Video generation enabled"
        : "Video generation safely locked"
    );

    $("engineStatus").textContent = labels.join(" · ");

    $("generateBtn").disabled = !s.videoGenerationEnabled;

    if (!s.videoGenerationEnabled) {
      msg(
        "Video generation is safely locked until free access is verified. No video request or charge will be made."
      );
    }

  } catch {
    $("engineStatus").textContent = "Backend not connected";
    $("generateBtn").disabled = true;
  }
}

// REFRESH BUTTON
$("refreshBtn").addEventListener("click", status);

// Text mode-এ reference image box লুকানো
$("imagePicker").classList.toggle("hidden", mode !== "image");

// Server আসলে 121 frames = 8 seconds পাঠায়
const longClip = document.querySelector('#frames option[value="121"]');
if (longClip) longClip.textContent = "About 8 seconds";

// INITIAL BACKEND CHECK
status();
