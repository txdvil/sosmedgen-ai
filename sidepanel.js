const $ = (id) => document.getElementById(id);
const state = { tabId: null, tabUrl: "", result: null, variant: 0, manualPlatform: false, multi: null, sub: null, postizHost: "" };

// ---------- util UI ----------
function setStatus(msg, type = "") {
  const el = $("status");
  if (!msg) { el.hidden = true; return; }
  el.hidden = false;
  el.className = "status " + type;
  el.innerHTML = (type === "load" ? '<span class="spin"></span>' : "") + escapeHtml(msg);
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
const curPlatform = () => $("platform").value;
const isPostiz = () => curPlatform() === "postiz";
// Platform efektif: di mode Postiz = sub-platform yang sedang dibuka (YouTube/FB/IG/Threads)
const P = () => (isPostiz() && state.sub ? PLATFORMS[state.sub] : PLATFORMS[curPlatform()] || PLATFORMS.general);
function fieldsNow() {
  if (isPostiz()) return { title: state.sub === "youtube", caption: true, tags: state.sub === "youtube" };
  return P().fields;
}

function hashtagsText() { return $("outHashtags").value.trim(); }
function tagsList() { return $("outTags").value.split(",").map((t) => t.trim()).filter(Boolean); }
function captionFinal() {
  const cap = $("outCaption").value.trim();
  const h = hashtagsText();
  if ($("appendHashtags").checked && h && !cap.includes(h)) return cap + "\n\n" + h;
  return cap;
}

function updateCounters() {
  const p = P();
  const set = (id, len, max) => {
    const el = document.querySelector(`.counter[data-for="${id}"]`);
    el.textContent = max ? `${len}/${max}` : `${len}`;
    el.classList.toggle("over", !!max && len > max);
  };
  set("outTitle", $("outTitle").value.length, p.titleMax);
  set("outCaption", captionFinal().length, p.captionMax);
  set("outHashtags", hashtagsText() ? hashtagsText().split(/\s+/).length : 0, 0);
  const tags = tagsList();
  set("outTags", tags.join(",").length, p.tagsMaxChars || 0);
}

// ---------- platform & tab ----------
function fillPlatformSelect() {
  $("platform").innerHTML = Object.entries(PLATFORMS)
    .map(([k, p]) => `<option value="${k}">${p.icon} ${p.label}</option>`).join("");
}

async function applyPlatformDefaults() {
  const p = P();
  const { prefs = {} } = await chrome.storage.local.get("prefs");
  const c = prefs.counts?.[curPlatform()] || {};
  $("hashtagCount").value = c.h ?? p.defaultHashtags;
  $("tagCount").value = c.t ?? p.defaultTags;
  const f = fieldsNow();
  $("tagCount").disabled = !f.tags;
  $("fTags").hidden = !f.tags;
  $("fTitle").hidden = !f.title;
  $("hashtagCount").parentElement.hidden = isPostiz();
  $("tagCount").parentElement.hidden = isPostiz();
  $("subTabs").hidden = !isPostiz() || !state.multi;
  $("btnFill").textContent = isPostiz() ? "⚡ Isi semua channel di Postiz" : `⚡ Isi Otomatis ke ${p.label}`;
  $("btnSortCommission").hidden = curPlatform() !== "youtube";
  updateCounters();
}

async function refreshTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab) return;
    state.tabId = tab.id;
    state.tabUrl = tab.url || "";
    const det = detectPlatform(state.tabUrl, state.postizHost);
    $("detected").textContent = det === "general" ? "tidak terdeteksi" : `terdeteksi: ${PLATFORMS[det].label}`;
    if (!state.manualPlatform && det !== "general" && curPlatform() !== det) {
      $("platform").value = det;
      await applyPlatformDefaults();
    }
  } catch (e) { console.warn(e); }
}

async function refreshProviderBadge() {
  const s = await getSettings();
  $("providerBadge").textContent = `${PROVIDERS[s.provider].label.split(" ")[0]} · ${modelFor(s)}`;
  if (!s.apiKeys[s.provider]) {
    setStatus("API key belum diisi. Klik ⚙️ Pengaturan untuk memasukkan API key (Gemini gratis).", "warn");
  } else if ($("status").textContent.startsWith("API key belum")) {
    setStatus("");
  }
  return s;
}

// ---------- generate ----------
async function savePrefs() {
  const { prefs = {} } = await chrome.storage.local.get("prefs");
  prefs.language = $("language").value;
  prefs.tone = $("tone").value;
  prefs.counts = prefs.counts || {};
  prefs.counts[curPlatform()] = { h: +$("hashtagCount").value, t: +$("tagCount").value };
  prefs.context = $("context").value;
  await chrome.storage.local.set({ prefs });
}

async function doGenerate(isRegen = false) {
  const keyword = $("keyword").value.trim();
  if (!keyword) { setStatus("Isi kata kunci dulu.", "err"); $("keyword").focus(); return; }
  const clamp = (id, max) => {
    const el = $(id); const v = Math.max(0, Math.min(max, +el.value || 0));
    const changed = v !== (+el.value || 0); el.value = v; return changed;
  };
  const fixedH = clamp("hashtagCount", 30);
  const fixedT = clamp("tagCount", 40);
  state.variant = isRegen ? state.variant + 1 : 0;
  if (isPostiz()) return doGeneratePostiz(keyword);
  const btns = [$("btnGenerate"), $("btnRegen")];
  btns.forEach((b) => (b.disabled = true));
  setStatus(`Sedang membuat untuk ${P().label}...`, "load");
  await savePrefs();
  try {
    const result = await generateMetadata({
      keyword,
      context: $("context").value.trim(),
      platform: curPlatform(),
      tone: $("tone").value,
      language: $("language").value,
      hashtagCount: +$("hashtagCount").value || 0,
      tagCount: +$("tagCount").value || 0,
      variant: state.variant
    });
    renderResult(result);
    await addHistory(keyword, result);
    setStatus((fixedH || fixedT ? "Catatan: jumlah tag dibatasi maks 40 & hashtag maks 30 (YouTube hanya menerima total 500 karakter tag).\n" : "") +
      "Selesai! Edit bila perlu, lalu klik ⚡ Isi Otomatis atau 📍 Pilih kolom.", fixedH || fixedT ? "warn" : "ok");
  } catch (e) {
    setStatus(e.message || String(e), "err");
  } finally {
    btns.forEach((b) => (b.disabled = false));
  }
}

function renderResult(r, { scroll = true } = {}) {
  state.result = r;
  $("results").hidden = false;
  $("outTitle").value = r.title || "";
  $("outCaption").value = r.caption || "";
  $("outHashtags").value = (r.hashtags || []).join(" ");
  $("outTags").value = (r.tags || []).join(", ");
  const alt = $("altTitles");
  alt.innerHTML = "";
  (r.alt_titles || []).forEach((t) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.title = "Klik untuk pakai judul ini";
    b.textContent = t;
    b.onclick = () => {
      const cur = $("outTitle").value;
      $("outTitle").value = t;
      b.textContent = cur;
      updateCounters();
    };
    alt.appendChild(b);
  });
  updateCounters();
  if (typeof shpMatch === "function") shpMatch();
  if (scroll) $("results").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---------- Mode Postiz: satu hasil per channel ----------
const SUB_LABEL = { youtube: "▶️ YouTube", facebook: "📘 Facebook", instagram: "📸 Instagram", threads: "🧵 Threads" };

function saveSub() {
  if (!isPostiz() || !state.multi || !state.sub || !state.multi[state.sub]) return;
  const cur = state.multi[state.sub];
  cur.title = $("outTitle").value;
  cur.caption = $("outCaption").value;
  cur.hashtags = hashtagsText() ? hashtagsText().split(/\s+/) : [];
  cur.tags = tagsList();
}

function renderSubTabs() {
  const box = $("subTabs");
  box.innerHTML = "";
  for (const key of Object.keys(state.multi || {})) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = SUB_LABEL[key] || key;
    b.className = key === state.sub ? "on" : "";
    b.onclick = () => showSub(key);
    box.appendChild(b);
  }
  box.hidden = !isPostiz() || !state.multi;
}

async function showSub(key) {
  saveSub();
  state.sub = key;
  renderSubTabs();
  renderResult(state.multi[key], { scroll: false });
  await applyPlatformDefaults();
}

function captionFor(key) {
  const r = state.multi[key];
  const cap = (r.caption || "").trim();
  const h = (r.hashtags || []).join(" ").trim();
  if ($("appendHashtags").checked && h && !cap.includes(h)) return cap + "\n\n" + h;
  return cap;
}

async function postizChannelKeys() {
  try {
    await refreshTab();
    await inject();
    const res = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: () => (window.__SG && window.__SG.postizChannels ? window.__SG.postizChannels() : [])
    });
    const keys = [];
    for (const r of res) for (const c of r.result || []) if (c.key && !keys.includes(c.key)) keys.push(c.key);
    return keys;
  } catch { return []; }
}

async function doGeneratePostiz(keyword) {
  const btns = [$("btnGenerate"), $("btnRegen")];
  btns.forEach((b) => (b.disabled = true));
  await savePrefs();
  let keys = await postizChannelKeys();
  const fromPage = keys.length > 0;
  if (!keys.length) keys = PLATFORMS.postiz.subs.slice();
  setStatus(`Sedang membuat untuk ${keys.map((k) => PLATFORMS[k].label).join(", ")}...`, "load");
  const { prefs = {} } = await chrome.storage.local.get("prefs");
  try {
    const out = await Promise.allSettled(keys.map((k) => {
      const c = prefs.counts?.[k] || {};
      return generateMetadata({
        keyword,
        context: $("context").value.trim(),
        platform: k,
        tone: $("tone").value,
        language: $("language").value,
        hashtagCount: Math.min(30, c.h ?? PLATFORMS[k].defaultHashtags),
        tagCount: k === "youtube" ? 3 : 0, // Postiz hanya menerima 3 tag YouTube
        variant: state.variant
      });
    }));
    const multi = {};
    const errs = [];
    out.forEach((r, i) => {
      if (r.status === "fulfilled") multi[keys[i]] = r.value;
      else errs.push(`${PLATFORMS[keys[i]].label}: ${r.reason?.message || r.reason}`);
    });
    if (!Object.keys(multi).length) throw new Error(errs.join("\n"));
    state.multi = multi;
    state.sub = Object.keys(multi)[0];
    renderSubTabs();
    renderResult(multi[state.sub]);
    await applyPlatformDefaults();
    for (const [k, r] of Object.entries(multi)) await addHistory(keyword, r, k);
    setStatus((fromPage ? "" : "Channel di Postiz belum terbaca, jadi dibuat untuk keempatnya.\n") +
      (errs.length ? "Sebagian gagal:\n" + errs.join("\n") + "\n" : "") +
      "Selesai! Cek tiap tab channel di atas hasil, lalu klik ⚡ Isi semua channel di Postiz.", errs.length || !fromPage ? "warn" : "ok");
  } catch (e) {
    setStatus(e.message || String(e), "err");
  } finally {
    btns.forEach((b) => (b.disabled = false));
  }
}

async function doFillPostiz() {
  if (!state.multi) { setStatus("Klik ✨ Generate dulu.", "err"); return; }
  saveSub();
  const items = {};
  for (const k of Object.keys(state.multi)) {
    items[k] = {
      caption: captionFor(k),
      title: k === "youtube" ? (state.multi[k].title || "").trim() : "",
      tags: k === "youtube" ? (state.multi[k].tags || []) : []
    };
  }
  const globalKey = items.facebook ? "facebook" : Object.keys(items)[0];
  const data = { global: items[globalKey].caption, items };
  $("btnFill").disabled = true;
  setStatus("Mengisi Postiz per channel... jangan klik halaman dulu.", "load");
  try {
    await refreshTab();
    await inject();
    const res = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: (d) => (window.__SG && window.__SG.fillPostiz ? window.__SG.fillPostiz(d) : null),
      args: [data]
    });
    const hit = res.map((r) => r.result).find((r) => r && !r.error);
    if (!hit) {
      setStatus("Channel Postiz tidak ditemukan. Buka jendela Create Post di Postiz dan pilih channel (YouTube/FB/IG/Threads) dulu.", "err");
      return;
    }
    const lines = [];
    let bad = 0;
    for (const [ident, r] of Object.entries(hit.results)) {
      if (ident === "global") continue;
      if (r.skipped) { lines.push(`– ${ident}: dilewati (belum didukung)`); continue; }
      const parts = [`caption ${r.caption ? "✅" : "❌"}`];
      if ("title" in r) parts.push(`judul ${r.title ? "✅" : "❌"}`);
      if ("tags" in r) parts.push(`tag ${r.tags ? "✅" : "❌"}`);
      if (!r.caption || r.title === false || r.tags === false) bad++;
      lines.push(`${ident}: ${parts.join(" · ")}`);
    }
    const note = items.youtube?.tags?.length > 3 ? "\nCatatan: Postiz hanya menerima 3 tag YouTube, jadi 3 tag pertama yang dipakai." : "";
    setStatus(`${bad ? "Sebagian kolom gagal" : "Semua channel terisi"}:\n${lines.join("\n")}${note}\nPeriksa preview tiap channel sebelum posting.`, bad ? "warn" : "ok");
  } catch (e) {
    setStatus(e.message || String(e), "err");
  } finally {
    $("btnFill").disabled = false;
  }
}

// ---------- isi ke halaman ----------
async function inject() {
  if (!state.tabId) await refreshTab();
  if (/^(chrome|edge|about|chrome-extension):/i.test(state.tabUrl) || state.tabUrl.startsWith("https://chromewebstore.google.com")) {
    throw new Error("Halaman ini tidak bisa diisi oleh ekstensi. Buka halaman upload media sosial dulu.");
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId: state.tabId, allFrames: true }, files: ["content.js"] });
  } catch (e) {
    throw new Error("Tidak bisa mengakses halaman ini. Pastikan tab aktif adalah halaman upload YouTube/TikTok/IG/FB/Threads/X/Pinterest, lalu muat ulang (F5) halamannya.\nDetail: " + e.message);
  }
}

async function doFill() {
  if (isPostiz()) return doFillPostiz();
  const platform = curPlatform();
  const p = P();
  const data = {
    title: p.fields.title ? $("outTitle").value.trim() : "",
    caption: captionFinal(),
    tags: p.fields.tags ? tagsList() : []
  };
  if (!data.caption && !data.title) { setStatus("Belum ada hasil untuk diisi.", "err"); return; }
  $("btnFill").disabled = true;
  setStatus("Mengisi kolom di halaman...", "load");
  try {
    await refreshTab();
    await inject();
    const res = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: (pf, d) => (window.__SG ? window.__SG.fill(pf, d) : { results: {} }),
      args: [platform, data]
    });
    const merged = {};
    for (const r of res) {
      for (const [k, v] of Object.entries(r.result?.results || {})) merged[k] = merged[k] || v;
    }
    const names = { title: "Judul", caption: "Caption", tags: "Tag" };
    const want = Object.keys(data).filter((k) => (Array.isArray(data[k]) ? data[k].length : data[k]));
    const ok = want.filter((k) => merged[k]);
    const fail = want.filter((k) => !merged[k]);
    if (!ok.length) {
      setStatus(`Kolom tidak ditemukan. Pastikan form upload/posting ${p.label} sudah terbuka (video sudah dipilih).\nAlternatif: pakai tombol 📍 Pilih kolom lalu klik kolomnya.`, "err");
    } else if (fail.length) {
      setStatus(`Berhasil: ${ok.map((k) => names[k]).join(", ")}.\nGagal: ${fail.map((k) => names[k]).join(", ")} — pakai 📍 Pilih kolom atau 📋 Salin.${fail.includes("tags") && platform === "youtube" ? "\n(YouTube: klik 'Tampilkan lainnya' agar kolom Tag muncul.)" : ""}`, "warn");
    } else {
      setStatus(`Berhasil diisi: ${ok.map((k) => names[k]).join(", ")}. Periksa lagi sebelum publish ya.`, "ok");
    }
  } catch (e) {
    setStatus(e.message || String(e), "err");
  } finally {
    $("btnFill").disabled = false;
  }
}

function pickText(kind) {
  if (kind === "title") return $("outTitle").value.trim();
  if (kind === "caption") return captionFinal();
  if (kind === "hashtags") return hashtagsText();
  if (kind === "tags") return tagsList().join(", ");
  return "";
}

async function doPick(kind) {
  const text = pickText(kind);
  if (!text) { setStatus("Teks kosong.", "err"); return; }
  try {
    await refreshTab();
    await inject();
    await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: (t) => window.__SG && window.__SG.startPick(t),
      args: [text]
    });
    setStatus("Arahkan mouse ke halaman, lalu KLIK kolom tujuan (kotak ungu). Tekan Esc untuk batal.", "load");
  } catch (e) {
    setStatus(e.message || String(e), "err");
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "sg-picked") {
    setStatus("Teks berhasil dimasukkan ke kolom.", "ok");
    if (state.tabId) {
      chrome.scripting.executeScript({
        target: { tabId: state.tabId, allFrames: true },
        func: () => window.__SG && window.__SG.stopPick()
      }).catch(() => {});
    }
  }
});

async function readFromPage() {
  try {
    await refreshTab();
    await inject();
    const res = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: () => (window.__SG ? window.__SG.readContext() : "")
    });
    const text = res.map((r) => r.result).filter(Boolean).join(" | ");
    if (text) {
      $("context").value = ($("context").value ? $("context").value + "\n" : "") + text;
      setStatus("Info dari halaman ditambahkan ke konteks.", "ok");
    } else {
      setStatus("Tidak ada info yang bisa dibaca dari halaman ini.", "warn");
    }
  } catch (e) { setStatus(e.message, "err"); }
}

// ---------- YouTube Shopping: urutkan komisi ----------
async function doSortCommission() {
  try {
    await refreshTab();
    if (!/^https:\/\/(studio|www)\.youtube\.com\//.test(state.tabUrl)) {
      setStatus("Buka YouTube Studio dan dialog Tag products dulu.", "warn");
      return;
    }
    await chrome.scripting.executeScript({ target: { tabId: state.tabId, allFrames: true }, files: ["yt-shopping.js"] });
    const res = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: () => (window.__SG_YTSHOP ? window.__SG_YTSHOP.apply("pct") : null)
    });
    const reps = res.map((r) => r.result).filter(Boolean);
    const hit = reps.find((r) => r.products > 0);
    if (hit) {
      setStatus(`Diurutkan: ${hit.products} produk, komisi tertinggi di atas. Bar 💰 di atas daftar produk bisa dipakai untuk ganti ke "Rp tertinggi", sembunyikan stok habis, atau muat semua.`, "ok");
    } else {
      const lines = reps.map((r) => `${r.frame} · teks komisi: ${r.commissionTexts} · daftar: [${r.lists.join(", ")}]${r.sample.length ? " · contoh: " + r.sample.join(" / ") : ""}`);
      const text = `Daftar produk tidak dikenali (v${chrome.runtime.getManifest().version}).\nPastikan dialog Tag products terbuka dan hasil pencarian sudah tampil.\n` + lines.join("\n");
      try { await navigator.clipboard.writeText(text); } catch {}
      setStatus(text + "\n(Laporan ini sudah disalin ke clipboard)", "warn");
    }
  } catch (e) {
    setStatus("Gagal: " + e.message + "\nCoba muat ulang (F5) halaman YouTube Studio.", "err");
  }
}

// ---------- Link Shopee affiliate (dari plugin WordPress) ----------
const shp = { items: [], matches: [], picked: new Map(), unpicked: new Set(), loaded: false, timer: null };

function shpText() {
  return [$("keyword").value, $("outTitle").value, $("context").value].join(" ");
}

async function shpTemplate() {
  const s = await getSettings();
  return s.shopeeTemplate || SHOPEE_DEFAULT_TEMPLATE;
}

function shpRow(it, { checkable = true, addable = false } = {}) {
  const row = document.createElement("div");
  row.className = "shp-item";
  const key = it.name.toLowerCase();
  if (checkable) {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = shp.picked.has(key);
    cb.onchange = () => {
      if (cb.checked) { shp.picked.set(key, it); shp.unpicked.delete(key); }
      else { shp.picked.delete(key); shp.unpicked.add(key); }
    };
    row.appendChild(cb);
  }
  const nm = document.createElement("div");
  nm.className = "shp-name";
  nm.textContent = it.name;
  const sub = document.createElement("small");
  sub.textContent = `${it.site} · ${it.url}`;
  nm.appendChild(sub);
  row.appendChild(nm);
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.textContent = "📋";
  copyBtn.title = "Salin kalimat link produk ini";
  copyBtn.onclick = async () => copy(shopeeLine(await shpTemplate(), it), "Link " + it.name);
  row.appendChild(copyBtn);
  if (addable) {
    const add = document.createElement("button");
    add.type = "button";
    add.textContent = "＋";
    add.title = "Masukkan ke daftar terpilih";
    add.onclick = () => {
      shp.picked.set(key, it);
      shp.unpicked.delete(key);
      if (!shp.matches.some((m) => m.name.toLowerCase() === key)) shp.matches.push(it);
      $("shpSearch").value = "";
      $("shpSearchList").innerHTML = "";
      shpRender();
    };
    row.appendChild(add);
  }
  return row;
}

function shpRender() {
  const box = $("shpList");
  box.innerHTML = "";
  shp.matches.forEach((it) => box.appendChild(shpRow(it)));
}

async function shpLoad(force = false) {
  const { salSites = [] } = await chrome.storage.local.get("salSites");
  const st = $("shpStatus");
  if (!salSites.length) {
    st.textContent = "Belum terhubung ke WordPress. Buka ⚙️ Pengaturan → bagian 3, tempel kode dari Shopee Linker → Cari Komisi.";
    shp.items = []; shp.loaded = false;
    shpMatch();
    return;
  }
  st.textContent = "Memuat produk...";
  try {
    const r = await loadShopeeProducts(salSites, force);
    shp.items = r.items;
    shp.loaded = true;
    st.textContent = `${r.items.length} produk dari ${salSites.map((x) => x.n).join(", ")}` + (r.errors.length ? `\n⚠ ${r.errors.join("\n⚠ ")}` : "");
  } catch (e) {
    st.textContent = "❌ " + e.message;
  }
  shpMatch();
}

// Cocokkan produk dengan kata kunci/judul. Produk yang dipilih manual tetap dipertahankan.
function shpMatch() {
  const found = shp.loaded ? matchShopeeProducts(shpText(), shp.items) : [];
  const manual = shp.matches.filter((m) => shp.picked.has(m.name.toLowerCase()) && !found.some((f) => f.name.toLowerCase() === m.name.toLowerCase()));
  const keepPicked = new Map([...shp.picked].filter(([k]) => manual.some((m) => m.name.toLowerCase() === k) || found.some((f) => f.name.toLowerCase() === k)));
  shp.picked = keepPicked;
  // centang otomatis: semua yang namanya muncul utuh, atau minimal hasil teratas
  // nama yang lebih pendek kalah dari nama yang lebih spesifik ("Motorola G77" vs "Motorola G77 Power")
  const strong = found.filter((f) => f.score >= 90 && !found.some((g) => g !== f && g.score >= 90 &&
    g.name.length > f.name.length && g.name.toLowerCase().includes(f.name.toLowerCase())));
  (strong.length ? strong : found.slice(0, 1)).forEach((f) => { const k = f.name.toLowerCase(); if (!shp.picked.has(k) && !shp.unpicked.has(k)) shp.picked.set(k, f); });
  shp.matches = [...found, ...manual];
  shpRender();
  if (shp.loaded && !shp.matches.length && $("keyword").value.trim()) {
    $("shpList").innerHTML = '<p class="small muted">Tidak ada produk yang cocok dengan kata kunci. Cari manual di bawah.</p>';
  }
}

function shpPickedLinesNeeded() {
  const list = shp.matches.filter((m) => shp.picked.has(m.name.toLowerCase()));
  if (!list.length) { setStatus("Centang dulu produk yang mau dipakai (atau cari manual).", "warn"); return null; }
  return list;
}

async function shpCopy() {
  const list = shpPickedLinesNeeded();
  if (!list) return;
  const tpl = await shpTemplate();
  copy(list.map((it) => shopeeLine(tpl, it)).join("\n"), `${list.length} link Shopee`);
}

async function shpAppend() {
  const list = shpPickedLinesNeeded();
  if (!list) return;
  if (!$("outCaption").value.trim() && $("results").hidden) {
    $("results").hidden = false;
  }
  const tpl = await shpTemplate();
  if (isPostiz() && state.multi) {
    saveSub();
    const lines = list.map((it) => shopeeLine(tpl, it));
    let n = 0;
    for (const r of Object.values(state.multi)) {
      const c = (r.caption || "").replace(/\s+$/, "");
      const add = lines.filter((l) => !c.includes(l));
      if (add.length) { r.caption = (c ? c + "\n\n" : "") + add.join("\n"); n++; }
    }
    renderResult(state.multi[state.sub], { scroll: false });
    setStatus(n ? `Link Shopee ditambahkan ke caption ${n} channel.` : "Link produk itu sudah ada di semua caption.", "ok");
    return;
  }
  const cap = $("outCaption").value.replace(/\s+$/, "");
  const lines = list.map((it) => shopeeLine(tpl, it)).filter((l) => !cap.includes(l));
  if (!lines.length) { setStatus("Link produk itu sudah ada di caption.", "ok"); return; }
  $("outCaption").value = (cap ? cap + "\n\n" : "") + lines.join("\n");
  updateCounters();
  setStatus(`${lines.length} link Shopee ditambahkan ke caption.`, "ok");
}

function shpInit() {
  $("shpRefresh").onclick = () => shpLoad(true);
  $("shpCopy").onclick = shpCopy;
  $("shpAppend").onclick = shpAppend;
  $("shpSearch").addEventListener("input", () => {
    const box = $("shpSearchList");
    box.innerHTML = "";
    const q = $("shpSearch").value;
    if (!q.trim()) return;
    const res = searchShopeeProducts(q, shp.items);
    if (!res.length) { box.innerHTML = '<p class="small muted">Tidak ditemukan.</p>'; return; }
    res.forEach((it) => box.appendChild(shpRow(it, { checkable: false, addable: true })));
  });
  const later = () => { clearTimeout(shp.timer); shp.timer = setTimeout(shpMatch, 500); };
  ["keyword", "outTitle", "context"].forEach((id) => $(id).addEventListener("input", later));
  chrome.storage.onChanged.addListener((ch) => { if (ch.salSites) shpLoad(true); });
  shpLoad(false);
}

// ---------- diagnosa kolom ----------
async function doDiagnose() {
  const platform = curPlatform();
  if (platform === "general") { setStatus("Pilih platform dulu (atau buka halaman upload-nya).", "warn"); return; }
  try {
    await refreshTab();
    await inject();
    const res = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: (pf) => (window.__SG && window.__SG.diagnose ? window.__SG.diagnose(pf) : null),
      args: [platform]
    });
    const names = { title: "Judul", caption: "Caption", tags: "Tag" };
    const merged = {};
    for (const r of res) {
      for (const [k, v] of Object.entries(r.result?.fields || {})) {
        if (!merged[k] || (!merged[k].ok && (v.ok || v.info !== "tidak ditemukan"))) merged[k] = v;
      }
    }
    const lines = Object.entries(merged).map(([k, v]) => `${v.ok ? "✅" : "❌"} ${names[k]}: ${v.info}`);
    const text = `Diagnosa ${P().label} (v${chrome.runtime.getManifest().version})\n${state.tabUrl.split("?")[0]}\n` + lines.join("\n");
    try { await navigator.clipboard.writeText(text); } catch {}
    const allOk = lines.length && Object.values(merged).every((v) => v.ok);
    setStatus(text + "\n(Hasil ini sudah disalin ke clipboard)", allOk ? "ok" : "warn");
  } catch (e) { setStatus(e.message, "err"); }
}

// ---------- salin ----------
async function copy(text, label = "Teks") {
  try {
    await navigator.clipboard.writeText(text);
    setStatus(`${label} disalin ke clipboard.`, "ok");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); ta.remove();
    setStatus(`${label} disalin.`, "ok");
  }
}

function copyAll() {
  const parts = [];
  if ($("outTitle").value) parts.push("JUDUL:\n" + $("outTitle").value);
  parts.push("CAPTION:\n" + captionFinal());
  if (!$("appendHashtags").checked && hashtagsText()) parts.push("HASHTAG:\n" + hashtagsText());
  if (P().fields.tags && tagsList().length) parts.push("TAG:\n" + tagsList().join(", "));
  copy(parts.join("\n\n"), "Semua hasil");
}

// ---------- riwayat ----------
async function addHistory(keyword, result, platform = curPlatform()) {
  const { history = [] } = await chrome.storage.local.get("history");
  history.unshift({ ts: Date.now(), platform, keyword, result });
  await chrome.storage.local.set({ history: history.slice(0, 30) });
  renderHistory();
}

async function renderHistory() {
  const { history = [] } = await chrome.storage.local.get("history");
  const box = $("history");
  if (!history.length) { box.innerHTML = '<p class="muted small">Belum ada riwayat.</p>'; return; }
  box.innerHTML = "";
  history.forEach((h) => {
    const d = document.createElement("div");
    d.className = "hist-item";
    const pf = PLATFORMS[h.platform] || PLATFORMS.general;
    d.innerHTML = `<b>${escapeHtml(h.result.title || h.result.caption.slice(0, 60))}</b><span>${pf.icon} ${pf.label} · ${escapeHtml(h.keyword)} · ${new Date(h.ts).toLocaleString("id-ID")}</span>`;
    d.onclick = async () => {
      state.manualPlatform = true;
      $("platform").value = h.platform;
      await applyPlatformDefaults();
      $("keyword").value = h.keyword;
      renderResult(h.result);
      setStatus("Dimuat dari riwayat.", "ok");
    };
    box.appendChild(d);
  });
}

// ---------- kata kunci dari menu klik kanan ----------
async function consumePendingKeyword() {
  const { pendingKeyword } = await chrome.storage.local.get("pendingKeyword");
  if (pendingKeyword) {
    $("keyword").value = pendingKeyword.trim();
    await chrome.storage.local.remove("pendingKeyword");
    $("keyword").focus();
  }
}

// ---------- init ----------
async function init() {
  fillPlatformSelect();
  const { prefs = {} } = await chrome.storage.local.get("prefs");
  if (prefs.language) $("language").value = prefs.language;
  if (prefs.tone) $("tone").value = prefs.tone;
  if (prefs.context) $("context").value = prefs.context;

  const s = await refreshProviderBadge();
  $("appendHashtags").checked = s.appendHashtagsToCaption !== false;
  if (s.language && !prefs.language) $("language").value = s.language;
  if (s.tone && !prefs.tone) $("tone").value = s.tone;

  try { state.postizHost = s.postizUrl ? new URL(s.postizUrl).hostname : ""; } catch { state.postizHost = ""; }
  $("platform").value = "general";
  await refreshTab();
  await applyPlatformDefaults();
  await consumePendingKeyword();
  renderHistory();
  shpInit();

  $("platform").addEventListener("change", async () => {
    state.manualPlatform = true;
    if (!isPostiz()) state.sub = null;
    else if (state.multi) { state.sub = state.sub || Object.keys(state.multi)[0]; renderSubTabs(); renderResult(state.multi[state.sub], { scroll: false }); }
    await applyPlatformDefaults();
  });
  $("btnGenerate").onclick = () => doGenerate(false);
  $("btnRegen").onclick = () => doGenerate(true);
  $("btnFill").onclick = doFill;
  $("btnCopyAll").onclick = copyAll;
  $("btnDiagnose").onclick = doDiagnose;
  $("btnSortCommission").onclick = doSortCommission;
  $("btnSettings").onclick = () => chrome.runtime.openOptionsPage();
  $("btnReadPage").onclick = readFromPage;
  $("btnClearHistory").onclick = async () => { await chrome.storage.local.set({ history: [] }); renderHistory(); };
  $("keyword").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) doGenerate(false); });
  ["outTitle", "outCaption", "outHashtags", "outTags"].forEach((id) => $(id).addEventListener("input", updateCounters));
  $("appendHashtags").addEventListener("change", updateCounters);

  document.querySelectorAll("[data-copy]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.copy;
      copy(id === "outCaption" ? captionFinal() : $(id).value, b.closest(".field").querySelector("label").textContent);
    };
  });
  document.querySelectorAll("[data-pick]").forEach((b) => { b.onclick = () => doPick(b.dataset.pick); });

  chrome.tabs.onActivated.addListener(() => { state.manualPlatform = false; refreshTab(); });
  chrome.tabs.onUpdated.addListener((id, info) => { if (id === state.tabId && info.url) { state.manualPlatform = false; refreshTab(); } });
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.pendingKeyword?.newValue) consumePendingKeyword();
    if (ch.settings) {
      refreshProviderBadge();
      const u = ch.settings.newValue?.postizUrl;
      try { state.postizHost = u ? new URL(u).hostname : ""; } catch { state.postizHost = ""; }
    }
  });
}

init();
