const $ = (id) => document.getElementById(id);
let settings;

function showProvider() {
  const p = $("provider").value;
  const info = PROVIDERS[p];
  $("apiKey").value = settings.apiKeys[p] || "";
  $("model").value = settings.models[p] || "";
  $("model").placeholder = `kosongkan = ${info.defaultModel}`;
  $("keyLink").href = info.keyUrl;
  $("keyLink").textContent = info.keyUrl;
  $("geminiSteps").style.display = p === "gemini" ? "" : "none";
  $("classaiBox").style.display = p === "classai" ? "" : "none";
  $("classaiBase").value = settings.classaiBase || "https://router.classai.id";
  $("modelHint").textContent = p === "gemini"
    ? "Gemini punya kuota gratis. Jika muncul error 404 model, klik 'Muat daftar model' lalu pilih yang tersedia."
    : "Klik 'Muat daftar model' untuk melihat model yang tersedia untuk API key kamu.";
  $("modelList").innerHTML = "";
}

function collect() {
  const p = $("provider").value;
  settings.provider = p;
  settings.apiKeys[p] = $("apiKey").value.trim();
  settings.models[p] = $("model").value.trim();
  if (p === "classai") settings.classaiBase = $("classaiBase").value.trim() || "https://router.classai.id";
  settings.temperature = +$("temperature").value;
  settings.brand = $("brand").value.trim();
  settings.cta = $("cta").value.trim();
  settings.extraRules = $("extraRules").value.trim();
  settings.language = $("language").value;
  settings.appendHashtagsToCaption = $("appendHashtags").checked;
  settings.shopeeTemplate = $("shopeeTemplate").value.trim();
  settings.postizUrl = $("postizUrl").value.trim().replace(/\/+$/, "");
}

// ---------- situs Shopee Linker ----------
async function getSalSites() {
  const { salSites = [] } = await chrome.storage.local.get("salSites");
  return salSites;
}

async function renderSalSites() {
  const sites = await getSalSites();
  const box = $("salSites");
  box.innerHTML = sites.length ? "" : '<p class="small muted">Belum ada situs terhubung.</p>';
  sites.forEach((site, i) => {
    const row = document.createElement("div");
    row.className = "sal-site";
    row.innerHTML = `<b></b><span class="small muted"></span><span class="sal-stat small"></span>
      <button type="button" data-test>🧪 Tes</button><button type="button" data-del>🗑</button>`;
    row.querySelector("b").textContent = site.n;
    row.querySelector(".muted").textContent = site.u.replace(/\/wp-json\/.*$/, "");
    const stat = row.querySelector(".sal-stat");
    row.querySelector("[data-test]").onclick = async () => {
      stat.textContent = "Mengetes...";
      try {
        if (!(await chrome.permissions.contains({ origins: [siteOriginPattern(site)] }))) {
          if (!(await chrome.permissions.request({ origins: [siteOriginPattern(site)] }))) throw new Error("izin akses ditolak");
        }
        const r = await salPing(site);
        stat.textContent = `✅ ${r.products} produk · plugin v${r.version || "?"}`;
      } catch (e) { stat.textContent = "❌ " + e.message; }
    };
    row.querySelector("[data-del]").onclick = async () => {
      const list = await getSalSites();
      list.splice(i, 1);
      await chrome.storage.local.set({ salSites: list });
      await chrome.storage.local.remove("salCache");
      renderSalSites();
    };
    box.appendChild(row);
  });
}

async function addSalSite() {
  const msg = $("salMsg");
  msg.style.color = "";
  try {
    const site = parsePairCode($("salCode").value);
    // izin akses harus diminta langsung dari klik pengguna
    const granted = await chrome.permissions.request({ origins: [siteOriginPattern(site)] });
    if (!granted) throw new Error("Izin akses ke " + site.n + " ditolak. Tanpa izin, produk tidak bisa diambil.");
    msg.textContent = "Menghubungkan ke " + site.n + "...";
    const r = await salPing(site);
    const list = (await getSalSites()).filter((s) => s.u !== site.u);
    list.push(site);
    await chrome.storage.local.set({ salSites: list });
    await chrome.storage.local.remove("salCache");
    $("salCode").value = "";
    msg.textContent = `✅ ${site.n} terhubung (${r.products} produk).`;
    renderSalSites();
  } catch (e) {
    msg.style.color = "var(--err)";
    msg.textContent = "❌ " + e.message;
  }
}

// Router selain Classai: minta izin akses ke alamatnya (harus dari klik pengguna).
async function ensureRouterPermission() {
  if (settings.provider !== "classai") return true;
  let origin;
  try { origin = new URL(classaiBase(settings)).origin; } catch (e) { throw new Error("Base URL router tidak valid."); }
  if (origin === "https://router.classai.id") return true;
  const pattern = origin + "/*";
  if (await chrome.permissions.contains({ origins: [pattern] })) return true;
  return chrome.permissions.request({ origins: [pattern] });
}

async function save() {
  collect();
  // izin Postiz diminta paling awal, selagi masih dalam klik pengguna
  if (settings.postizUrl) {
    try {
      const origin = new URL(settings.postizUrl).origin;
      const ok = await chrome.permissions.request({ origins: [origin + "/*"] });
      if (!ok) $("saved").textContent = "⚠ Izin akses Postiz ditolak — isi otomatis tidak bisa jalan.";
    } catch { $("saved").textContent = "❌ Alamat Postiz tidak valid."; return; }
  }
  try {
    if (!(await ensureRouterPermission())) {
      $("saved").textContent = "⚠ Izin akses ke router ditolak — AI tidak bisa dihubungi.";
    }
  } catch (e) { $("saved").textContent = "❌ " + e.message; return; }
  await chrome.storage.local.set({ settings });
  $("saved").textContent = "✓ Tersimpan";
  setTimeout(() => ($("saved").textContent = ""), 2500);
}

async function init() {
  settings = await getSettings();
  $("provider").innerHTML = Object.entries(PROVIDERS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
  $("provider").value = settings.provider;
  $("temperature").value = settings.temperature;
  $("tempVal").textContent = settings.temperature;
  $("brand").value = settings.brand;
  $("cta").value = settings.cta;
  $("extraRules").value = settings.extraRules;
  $("language").value = settings.language;
  $("appendHashtags").checked = settings.appendHashtagsToCaption !== false;
  $("shopeeTemplate").value = settings.shopeeTemplate || SHOPEE_DEFAULT_TEMPLATE;
  $("postizUrl").value = settings.postizUrl || "";
  $("btnSalAdd").onclick = addSalSite;
  renderSalSites();
  showProvider();

  $("provider").addEventListener("change", () => {
    // simpan key provider sebelumnya dulu sebelum ganti
    showProvider();
  });
  $("apiKey").addEventListener("input", () => { settings.apiKeys[$("provider").value] = $("apiKey").value.trim(); });
  $("model").addEventListener("input", () => { settings.models[$("provider").value] = $("model").value.trim(); });
  $("temperature").addEventListener("input", () => ($("tempVal").textContent = $("temperature").value));
  $("btnShowKey").onclick = () => { $("apiKey").type = $("apiKey").type === "password" ? "text" : "password"; };
  $("btnSave").onclick = save;

  $("btnModels").onclick = async () => {
    $("modelHint").textContent = "Memuat...";
    try {
      collect();
      const list = await listModels($("provider").value, $("apiKey").value.trim(), settings);
      $("modelList").innerHTML = list.map((m) => `<option value="${m}"></option>`).join("");
      $("modelHint").textContent = `${list.length} model ditemukan. Klik kolom Model untuk memilih.`;
      $("model").focus();
    } catch (e) { $("modelHint").textContent = "❌ " + e.message; }
  };

  $("btnTest").onclick = async () => {
    await save();
    $("saved").textContent = "Mengetes...";
    try {
      const r = await generateMetadata({
        keyword: "tes koneksi", context: "", platform: "x", tone: "santai",
        language: settings.language, hashtagCount: 1, tagCount: 0
      });
      $("saved").textContent = "✅ Berhasil! Contoh: " + (r.caption || r.title).slice(0, 80);
    } catch (e) {
      $("saved").style.color = "var(--err)";
      $("saved").textContent = "❌ " + e.message;
      setTimeout(() => ($("saved").style.color = ""), 6000);
    }
  };
}

init();
