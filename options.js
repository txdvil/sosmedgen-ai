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
  settings.temperature = +$("temperature").value;
  settings.brand = $("brand").value.trim();
  settings.cta = $("cta").value.trim();
  settings.extraRules = $("extraRules").value.trim();
  settings.language = $("language").value;
  settings.appendHashtagsToCaption = $("appendHashtags").checked;
}

async function save() {
  collect();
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
      const list = await listModels($("provider").value, $("apiKey").value.trim());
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
