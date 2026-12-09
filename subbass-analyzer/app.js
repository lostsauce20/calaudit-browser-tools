const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const statusBar = document.getElementById("statusBar");
const statusText = document.getElementById("statusText");
const progressFill = document.getElementById("progressFill");
const resultsSection = document.getElementById("resultsSection");
const tbody = document.querySelector("#resultsTable tbody");
const summaryPill = document.getElementById("summaryPill");
const chartCard = document.getElementById("chartCard");
const chartTitle = document.getElementById("chartTitle");
const chartMeta = document.getElementById("chartMeta");
const canvas = document.getElementById("spectrumCanvas");
const ctx = canvas.getContext("2d");

const hpfFreqSlider = document.getElementById("hpfFreqSlider");
const hpfFreqLabel = document.getElementById("hpfFreqLabel");
const hpfSlopeSelect = document.getElementById("hpfSlopeSelect");
const retentionPill = document.getElementById("retentionPill");

const worker = new Worker("worker.js");
worker.onerror = (err) => {
  statusBar.hidden = false;
  statusText.textContent = `Worker error: ${err.message}`;
};

let tracks = [];
let sortKey = "slamScore";
let sortAsc = false;
let selectedId = null;

function analyzeInWorker(payload) {
  return new Promise((resolve) => {
    const handler = (e) => {
      if (e.data.id === payload.id) {
        worker.removeEventListener("message", handler);
        resolve(e.data);
      }
    };
    worker.addEventListener("message", handler);
    worker.postMessage(payload, [payload.samples.buffer]);
  });
}

async function processFiles(fileList) {
  const files = Array.from(fileList).filter((f) => f.type.startsWith("audio/") || /\.(flac|mp3|wav|m4a|ogg)$/i.test(f.name));
  if (!files.length) return;

  statusBar.hidden = false;
  resultsSection.hidden = false;

  for (let idx = 0; idx < files.length; idx++) {
    const file = files[idx];
    statusText.textContent = `Decoding & scanning (${idx + 1}/${files.length}): ${file.name}`;
    progressFill.style.width = `${Math.round((idx / files.length) * 100)}%`;

    try {
      const arrayBuf = await file.arrayBuffer();
      const tempCtx = new AudioContext();
      const decoded = await tempCtx.decodeAudioData(arrayBuf);
      await tempCtx.close();

      let clippedSamples = 0;
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        const raw = decoded.getChannelData(ch);
        for (let i = 0; i < raw.length; i += 8) {
          if (Math.abs(raw[i]) >= 0.999) clippedSamples++;
        }
      }

      const targetSr = 4096;
      const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * targetSr), targetSr);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start();
      const rendered = await offline.startRendering();
      const mono = rendered.getChannelData(0);

      const result = await analyzeInWorker({
        id: `${Date.now()}-${idx}-${Math.random()}`,
        name: file.name,
        samples: mono,
        sampleRate: targetSr,
        clippedSamples
      });

      tracks.push(result);
      renderTable();
      if (tracks.length === 1) selectTrack(result.id);
    } catch (err) {
      console.error("Failed to decode:", file.name, err);
    }
  }

  progressFill.style.width = "100%";
  statusText.textContent = `Completed scanning ${files.length} file(s).`;
  setTimeout(() => { statusBar.hidden = true; }, 2000);
}

function renderTable() {
  const sorted = [...tracks].sort((a, b) => {
    const v1 = a[sortKey];
    const v2 = b[sortKey];
    if (typeof v1 === "string") return sortAsc ? v1.localeCompare(v2) : v2.localeCompare(v1);
    return sortAsc ? v1 - v2 : v2 - v1;
  });

  summaryPill.textContent = `${tracks.length} track${tracks.length === 1 ? "" : "s"} analyzed`;
  tbody.innerHTML = "";

  for (const t of sorted) {
    const tr = document.createElement("tr");
    if (t.id === selectedId) tr.classList.add("selected");
    tr.onclick = () => selectTrack(t.id);

    const clipBadge =
      t.clippedSamples === 0
        ? `<span class="badge badge-ok">Clean</span>`
        : t.clippedSamples < 25
        ? `<span class="badge badge-warn">Minor (${t.clippedSamples})</span>`
        : `<span class="badge badge-clip">Clipped (${t.clippedSamples})</span>`;

    tr.innerHTML = `
      <td class="track-cell" title="${t.name}">${t.name}</td>
      <td><strong>${t.lowestHz} Hz</strong></td>
      <td>${t.lowestNote}</td>
      <td>${t.lowestTime}</td>
      <td>${t.peakHz} Hz</td>
      <td>${t.maxMag}</td>
      <td><strong>${t.slamScore}</strong></td>
      <td>${clipBadge}</td>
    `;
    tbody.appendChild(tr);
  }
}

function hpfGain(hz, cutoff, order) {
  if (order === 0) return 1.0;
  return 1.0 / Math.sqrt(1.0 + Math.pow(cutoff / hz, 2 * order));
}

function selectTrack(id) {
  selectedId = id;
  renderTable();
  const track = tracks.find((t) => t.id === id);
  if (!track) return;

  chartCard.hidden = false;
  chartTitle.textContent = `${track.name} — Sub-Bass Profile`;
  chartMeta.textContent = `Lowest Drop: ${track.lowestHz} Hz (${track.lowestNote}) at ${track.lowestTime} • Peak Slam: ${track.peakHz} Hz`;

  drawSpectrum(track);
}

function drawSpectrum(track) {
  const cutoff = Number(hpfFreqSlider.value);
  const order = Number(hpfSlopeSelect.value);
  hpfFreqLabel.textContent = order === 0 ? "Bypass" : `${cutoff} Hz`;

  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = 230 * dpr;
  ctx.scale(dpr, dpr);

  const w = rect.width;
  const h = 230;
  const padBottom = 26;
  const padTop = 16;
  const plotH = h - padBottom - padTop;

  ctx.clearRect(0, 0, w, h);

  const vals = track.spectrum;
  const maxVal = Math.max(...vals, 1);
  const barW = w / vals.length;

  let rawSub30 = 0;
  let filteredSub30 = 0;

  vals.forEach((val, idx) => {
    const hz = 18 + idx;
    const gain = hpfGain(hz, cutoff, order);
    const filteredVal = val * gain;

    if (hz <= 32) {
      rawSub30 += val;
      filteredSub30 += filteredVal;
    }

    const rawBarH = (val / maxVal) * plotH;
    const filtBarH = (filteredVal / maxVal) * plotH;
    const x = idx * barW;

    if (order > 0 && rawBarH > filtBarH) {
      ctx.fillStyle = "rgba(239, 68, 68, 0.22)";
      ctx.fillRect(x + 1, padTop + (plotH - rawBarH), Math.max(barW - 2, 1), rawBarH - filtBarH);
    }

    if (hz < 30) ctx.fillStyle = "#10b981";
    else if (hz >= 33 && hz <= 45) ctx.fillStyle = "#3b82f6";
    else ctx.fillStyle = "#4b5563";

    ctx.fillRect(x + 1, padTop + (plotH - filtBarH), Math.max(barW - 2, 1), filtBarH);

    if (hz % 5 === 0) {
      ctx.fillStyle = "#8b96a5";
      ctx.font = "11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${hz}`, x + barW / 2, h - 8);
    }
  });

  if (order > 0) {
    ctx.beginPath();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 2;
    vals.forEach((_, idx) => {
      const hz = 18 + idx;
      const gain = hpfGain(hz, cutoff, order);
      const x = idx * barW + barW / 2;
      const y = padTop + plotH * (1 - gain);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    if (cutoff >= 18 && cutoff <= 85) {
      const cutX = (cutoff - 18) * barW + barW / 2;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(245, 158, 11, 0.65)";
      ctx.beginPath();
      ctx.moveTo(cutX, padTop);
      ctx.lineTo(cutX, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  const pct = rawSub30 > 0 ? Math.round((filteredSub30 / rawSub30) * 100) : 100;
  const color = pct >= 85 ? "#10b981" : pct >= 60 ? "#f59e0b" : "#ef4444";
  retentionPill.innerHTML = `Deep Bass (≤32Hz) Kept: <strong style="color:${color}">${pct}%</strong>`;
}

hpfFreqSlider.addEventListener("input", () => {
  const track = tracks.find((t) => t.id === selectedId);
  if (track) drawSpectrum(track);
});
hpfSlopeSelect.addEventListener("change", () => {
  const track = tracks.find((t) => t.id === selectedId);
  if (track) drawSpectrum(track);
});
window.addEventListener("resize", () => {
  const track = tracks.find((t) => t.id === selectedId);
  if (track) drawSpectrum(track);
});

document.querySelectorAll("th[data-key]").forEach((th) => {
  th.addEventListener("click", () => {
    const key = th.dataset.key;
    if (sortKey === key) sortAsc = !sortAsc;
    else { sortKey = key; sortAsc = key === "lowestHz" || key === "name"; }
    renderTable();
  });
});

dropzone.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("dragover"); });
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  processFiles(e.dataTransfer.files);
});
fileInput.addEventListener("change", (e) => processFiles(e.target.files));

document.getElementById("exportCsvBtn").addEventListener("click", () => {
  const header = "Track,Lowest_Hz,Note,Drop_Timestamp,Peak_Slam_Hz,Peak_Mag,Slam_Score,Clipped_Samples\n";
  const rows = tracks.map((t) =>
    `"${t.name.replace(/"/g, '""')}",${t.lowestHz},${t.lowestNote},${t.lowestTime},${t.peakHz},${t.maxMag},${t.slamScore},${t.clippedSamples}`
  ).join("\n");
  downloadBlob(header + rows, "subbass_analysis.csv", "text/csv");
});

document.getElementById("exportM3uBtn").addEventListener("click", () => {
  const sorted = [...tracks].sort((a, b) => {
    const v1 = a[sortKey], v2 = b[sortKey];
    return typeof v1 === "string" ? (sortAsc ? v1.localeCompare(v2) : v2.localeCompare(v1)) : (sortAsc ? v1 - v2 : v2 - v1);
  });
  const lines = ["#EXTM3U"];
  for (const t of sorted) {
    lines.push(`#EXTINF:-1,${t.name} [${t.lowestHz}Hz ${t.lowestNote} | Slam ${t.slamScore}]`);
    lines.push(t.name);
  }
downloadBlob(lines.join("\n"), "SubBass_Sorted_Demo.m3u", "audio/x-mpegurl");
});
document.getElementById("clearBtn").addEventListener("click", () => {
tracks = [];
selectedId = null;
tbody.innerHTML = "";
resultsSection.hidden = true;
chartCard.hidden = true;
fileInput.value = "";
});
function downloadBlob(content, filename, mime) {
const blob = new Blob([content], { type: mime });
const url = URL.createObjectURL(blob);
const a = document.createElement("a");
a.href = url;
a.download = filename;
a.click();
URL.revokeObjectURL(url);
}

// Up / Down arrow key navigation through sorted tracks
document.addEventListener("keydown", (e) => {
  if (!tracks.length) return;
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;

  e.preventDefault();
  const sorted = [...tracks].sort((a, b) => {
    const v1 = a[sortKey], v2 = b[sortKey];
    return typeof v1 === "string"
      ? (sortAsc ? v1.localeCompare(v2) : v2.localeCompare(v1))
      : (sortAsc ? v1 - v2 : v2 - v1);
  });

  const curIdx = sorted.findIndex((t) => t.id === selectedId);
  const nextIdx =
    e.key === "ArrowDown"
      ? (curIdx + 1) % sorted.length
      : (curIdx - 1 + sorted.length) % sorted.length;

  selectTrack(sorted[nextIdx].id);
  const selectedRow = tbody.querySelector("tr.selected");
  if (selectedRow) selectedRow.scrollIntoView({ block: "nearest" });
});
