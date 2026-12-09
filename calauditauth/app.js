if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then(r => r.forEach(x => x.unregister()));
}

const memStore = {};
async function dbGet(k) {
  try {
    return await new Promise((res, rej) => {
      const t = setTimeout(() => rej(), 600);
      const req = indexedDB.open("CalAuditAuthDB", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("vault");
      req.onsuccess = () => {
        const q = req.result.transaction("vault", "readonly").objectStore("vault").get(k);
        q.onsuccess = () => { clearTimeout(t); res(q.result); };
        q.onerror = () => { clearTimeout(t); rej(); };
      };
      req.onerror = () => { clearTimeout(t); rej(); };
    });
  } catch { return memStore[k]; }
}

async function dbSet(k, v) {
  memStore[k] = v;
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(), 600);
      const req = indexedDB.open("CalAuditAuthDB", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("vault");
      req.onsuccess = () => {
        const tx = req.result.transaction("vault", "readwrite");
        tx.objectStore("vault").put(v, k);
        tx.oncomplete = () => { clearTimeout(t); res(); };
        tx.onerror = () => { clearTimeout(t); rej(); };
      };
      req.onerror = () => { clearTimeout(t); rej(); };
    });
  } catch {}
}

async function deriveKey(pass, salt) {
  if (!crypto.subtle) throw new Error("Open via https:// or http://localhost (not 0.0.0.0)");
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function encryptVault(obj, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const buf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  const b64 = u => btoa(String.fromCharCode(...u));
  return { format: "calauditauth-aes256gcm-v1", salt: b64(salt), iv: b64(iv), ciphertext: b64(new Uint8Array(buf)) };
}

async function decryptVault(data, pass) {
  const u8 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const key = await deriveKey(pass, u8(data.salt));
  const buf = await crypto.subtle.decrypt({ name: "AES-GCM", iv: u8(data.iv) }, key, u8(data.ciphertext));
  return JSON.parse(new TextDecoder().decode(buf));
}

let sessionPass = null, entries = [], copiedId = null;
const saveVault = () => sessionPass && encryptVault(entries, sessionPass).then(v => dbSet("primary_vault", v));

dbGet("primary_vault").then(ex => {
  if (ex) {
    document.getElementById("lockTitle").textContent = "Unlock Encrypted Vault";
    document.getElementById("lockDesc").textContent = "Enter your master password to decrypt your 2FA tokens.";
    document.getElementById("unlockSubmitBtn").textContent = "Unlock Vault";
  }
});

document.getElementById("unlockForm").onsubmit = async (e) => {
  e.preventDefault();
  const lockErr = document.getElementById("lockErr");
  lockErr.hidden = true;
  const pass = document.getElementById("masterPassInput").value;
  try {
    const ex = await dbGet("primary_vault");
    entries = ex ? await decryptVault(ex, pass) : [];
    if (!ex) await dbSet("primary_vault", await encryptVault(entries, pass));
    sessionPass = pass;
    document.getElementById("masterPassInput").value = "";
    document.getElementById("lockScreen").hidden = true;
    ["vaultApp", "lockBtn", "importBtn", "exportBtn"].forEach(id => document.getElementById(id).hidden = false);
    renderTokens();
  } catch (err) {
    lockErr.textContent = err.name === "OperationError" ? "Incorrect master password." : err.message;
    lockErr.hidden = false;
  }
};

document.getElementById("lockBtn").onclick = () => {
  sessionPass = null; entries = [];
  ["vaultApp", "lockBtn", "importBtn", "exportBtn"].forEach(id => document.getElementById(id).hidden = true);
  document.getElementById("lockScreen").hidden = false;
};

function base32ToBytes(b32) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = b32.toUpperCase().replace(/=+$/, "").replace(/[\s-]+/g, "");
  if (!clean) throw new Error("Empty Base32 secret");
  let bits = 0, val = 0, out = [];
  for (const ch of clean) {
    const idx = alpha.indexOf(ch);
    if (idx === -1) throw new Error("Invalid Base32 char: " + ch);
    val = (val << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return new Uint8Array(out);
}

function parseInput(raw, label = "") {
  const t = raw.trim();
  if (t.toLowerCase().startsWith("otpauth://")) {
    const u = new URL(t);
    const sec = u.searchParams.get("secret");
    if (!sec) throw new Error("Missing secret in URI");
    base32ToBytes(sec);
    const path = decodeURIComponent(u.pathname.replace(/^\/+/, ""));
    const iss = u.searchParams.get("issuer");
    return { label: label.trim() || (iss && !path.startsWith(iss) ? `${iss} (${path})` : path) || "Token", secret: sec.toUpperCase(), digits: Number(u.searchParams.get("digits")) || 6, period: Number(u.searchParams.get("period")) || 30 };
  }
  base32ToBytes(t);
  return { label: label.trim() || "2FA Account", secret: t.toUpperCase().replace(/\s+/g, ""), digits: 6, period: 30 };
}

async function computeTOTP(secret, period = 30, digits = 6) {
  const keyBytes = base32ToBytes(secret);
  const now = Math.floor(Date.now() / 1000);
  const buf = new ArrayBuffer(8);
  new DataView(buf).setUint32(4, Math.floor(now / period) >>> 0, false);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const hmac = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf));
  const off = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[off] & 0x7f) << 24) | ((hmac[off + 1] & 0xff) << 16) | ((hmac[off + 2] & 0xff) << 8) | (hmac[off + 3] & 0xff);
  return { code: String(bin % (10 ** digits)).padStart(digits, "0"), rem: period - (now % period), period };
}

async function renderTokens() {
  if (!sessionPass) return;
  const grid = document.getElementById("tokenGrid");
  document.getElementById("emptyState").hidden = entries.length > 0;
  grid.innerHTML = "";
  for (const item of entries) {
    const { code, rem, period } = await computeTOTP(item.secret, item.period, item.digits);
    const fmt = code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
    const card = document.createElement("div");
    card.className = "token-card";
    card.onclick = () => { navigator.clipboard.writeText(code); copiedId = item.id; renderTokens(); setTimeout(() => { copiedId = null; renderTokens(); }, 1200); };
    card.innerHTML = `<div class="token-head"><span class="issuer">${item.label}</span><div class="card-btns"><button class="mini-btn uri-btn">URI</button><button class="mini-btn del">✕</button></div></div><div class="code-row"><span class="code">${fmt}</span><span class="copied">${copiedId === item.id ? "Copied!" : rem + "s"}</span></div><div class="bar-track"><div class="bar-fill" style="width:${Math.round((rem / period) * 100)}%; background:${rem <= 5 ? "var(--red)" : rem <= 10 ? "var(--amber)" : "var(--green)"}"></div></div>`;
    card.querySelector(".uri-btn").onclick = e => {
      e.stopPropagation();
      const uri = `otpauth://totp/${encodeURIComponent(item.label)}?secret=${item.secret}&digits=${item.digits}&period=${item.period}`;
      document.getElementById("qrModalTitle").textContent = item.label;
      document.getElementById("qrUriText").textContent = uri;
      document.getElementById("qrModalBackdrop").hidden = false;
    };
    card.querySelector(".del").onclick = async e => { e.stopPropagation(); entries = entries.filter(x => x.id !== item.id); await saveVault(); renderTokens(); };
    grid.appendChild(card);
  }
}

document.getElementById("closeQrModalBtn").onclick = () => document.getElementById("qrModalBackdrop").hidden = true;
document.getElementById("copyUriBtn").onclick = () => navigator.clipboard.writeText(document.getElementById("qrUriText").textContent);

document.getElementById("addForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    entries.push({ id: crypto.randomUUID(), ...parseInput(document.getElementById("secretInput").value, document.getElementById("labelInput").value) });
    document.getElementById("secretInput").value = ""; document.getElementById("labelInput").value = "";
    await saveVault(); renderTokens();
  } catch (err) { const b = document.getElementById("errorMsg"); b.textContent = err.message; b.hidden = false; }
};

document.getElementById("exportBtn").onclick = async () => {
  const blob = new Blob([JSON.stringify(await encryptVault(entries, sessionPass), null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `calauditauth-${new Date().toISOString().slice(0, 10)}.json`; a.click();
};

const importFile = document.getElementById("importFile");
document.getElementById("importBtn").onclick = () => importFile.click();
importFile.onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const txt = (await f.text()).trim();
    let list = [];
    if (txt.startsWith("otpauth://")) {
      txt.split(/\r?\n/).forEach(l => l.trim().startsWith("otpauth://") && list.push({ id: crypto.randomUUID(), ...parseInput(l.trim()) }));
    } else {
      const d = JSON.parse(txt);
      if (d.format && d.ciphertext) list = await decryptVault(d, prompt("Enter backup master password:"));
      else if (d.db?.entries) d.db.entries.forEach(x => x.type === "totp" && x.info?.secret && list.push({ id: crypto.randomUUID(), label: x.issuer || x.name || "Aegis", secret: x.info.secret.toUpperCase(), digits: x.info.digits || 6, period: x.info.period || 30 }));
else if (Array.isArray(d.services)) d.services.forEach(x => x.secret && list.push({ id: crypto.randomUUID(), label: x.name || "2FAS", secret: x.secret.toUpperCase(), digits: x.otp?.digits || 6, period: x.otp?.period || 30 }));
else if (Array.isArray(d.entries)) d.entries.forEach(x => (x.content?.uri || x.uri)?.startsWith("otpauth://") && list.push({ id: crypto.randomUUID(), ...parseInput(x.content?.uri || x.uri) }));
}
entries.push(...list); await saveVault(); renderTokens();
} catch (err) { alert("Import failed: " + err.message); }
importFile.value = "";
};
setInterval(renderTokens, 1000);

async function decodeQrFile(file) {
  const errBox = document.getElementById("errorMsg");
  const okBox = document.getElementById("statusMsg");
  errBox.hidden = true;
  okBox.hidden = true;

  if (!("BarcodeDetector" in window)) {
    errBox.textContent = "QR image scanning requires Chrome, Edge, or Brave. On Floorp/Firefox, paste the Base32 key or otpauth:// link manually.";
    errBox.hidden = false;
    return;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const codes = await new BarcodeDetector({ formats: ["qr_code"] }).detect(bitmap);
    bitmap.close();

    if (!codes.length) {
      errBox.textContent = "No QR code found in that image.";
      errBox.hidden = false;
      return;
    }

    const parsed = parseInput(codes[0].rawValue, document.getElementById("labelInput").value);
    entries.push({ id: crypto.randomUUID(), ...parsed });
    document.getElementById("labelInput").value = "";
    await saveVault();
    renderTokens();

    okBox.textContent = `Imported "${parsed.label}" from QR image.`;
    okBox.hidden = false;
    setTimeout(() => { okBox.hidden = true; }, 3500);
  } catch (err) {
    errBox.textContent = "QR decode failed: " + err.message;
    errBox.hidden = false;
  }
}

const entryCard = document.getElementById("entryCard");
const qrFileInput = document.getElementById("qrFileInput");

document.getElementById("qrBrowseBtn").onclick = () => qrFileInput.click();
qrFileInput.onchange = (e) => {
  if (e.target.files[0]) decodeQrFile(e.target.files[0]);
  qrFileInput.value = "";
};

entryCard.ondragover = (e) => { e.preventDefault(); entryCard.classList.add("dragover"); };
entryCard.ondragleave = () => entryCard.classList.remove("dragover");
entryCard.ondrop = (e) => {
  e.preventDefault();
  entryCard.classList.remove("dragover");
  const img = Array.from(e.dataTransfer.files).find(f => f.type.startsWith("image/"));
  if (img) decodeQrFile(img);
};

document.addEventListener("paste", (e) => {
  if (!sessionPass) return;
  const item = Array.from(e.clipboardData?.items || []).find(i => i.type.startsWith("image/"));
  if (item) {
    e.preventDefault();
    decodeQrFile(item.getAsFile());
  }
});
