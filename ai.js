// Pemanggil AI: Gemini, OpenAI, Claude (Anthropic), Classai Router (Claude lewat router), OpenRouter
const PROVIDERS = {
  gemini: { label: "Google Gemini", defaultModel: "gemini-3.5-flash", keyUrl: "https://aistudio.google.com/apikey" },
  openai: { label: "OpenAI (ChatGPT)", defaultModel: "gpt-5-mini", keyUrl: "https://platform.openai.com/api-keys" },
  anthropic: { label: "Anthropic (Claude)", defaultModel: "claude-haiku-5-5", keyUrl: "https://console.anthropic.com/settings/keys" },
  classai: { label: "Classai Router (Claude)", defaultModel: "claude-haiku-5.5", keyUrl: "https://router.classai.id" },
  openrouter: { label: "OpenRouter (banyak model)", defaultModel: "google/gemini-3.5-flash", keyUrl: "https://openrouter.ai/keys" }
};

const DEFAULT_SETTINGS = {
  provider: "gemini",
  apiKeys: { gemini: "", openai: "", anthropic: "", classai: "", openrouter: "" },
  classaiBase: "https://router.classai.id",
  models: {},
  language: "id",
  tone: "santai",
  brand: "",
  cta: "",
  extraRules: "",
  appendHashtagsToCaption: true,
  shopeeTemplate: "",
  postizUrl: "",
  temperature: 0.8
};

async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  s.apiKeys = { ...DEFAULT_SETTINGS.apiKeys, ...(s.apiKeys || {}) };
  s.models = { ...(s.models || {}) };
  return s;
}

// Base URL router format Anthropic Messages (tanpa /v1 di ujung). Kosong = Classai.
function classaiBase(s) {
  const u = String(s.classaiBase || "").trim().replace(/\/+$/, "").replace(/\/v1(\/messages)?$/i, "");
  return u || "https://router.classai.id";
}

function modelFor(s, provider = s.provider) {
  return (s.models[provider] || "").trim() || PROVIDERS[provider].defaultModel;
}

const LANG_NAMES = {
  id: "Bahasa Indonesia (natural, tidak kaku)",
  en: "English",
  mix: "campuran Bahasa Indonesia dan English (gaya anak muda Indonesia)",
  jv: "Bahasa Jawa santai",
  ms: "Bahasa Melayu"
};

function buildPrompt({ keyword, context, platform, tone, language, hashtagCount, tagCount, brand, cta, extraRules, variant }) {
  const p = PLATFORMS[platform] || PLATFORMS.general;
  hashtagCount = Math.max(0, Math.min(30, hashtagCount | 0));
  tagCount = Math.max(0, Math.min(40, tagCount | 0));
  return `Kamu adalah ahli SEO media sosial dan copywriter konten kreator.
Buat metadata untuk sebuah video/postingan.

KATA KUNCI / TOPIK: ${keyword}
${context ? `KONTEKS TAMBAHAN: ${context}\n` : ""}${brand ? `NAMA CHANNEL/BRAND/WEBSITE: ${brand}\n` : ""}${cta ? `CTA YANG DIINGINKAN: ${cta}\n` : ""}BAHASA: ${LANG_NAMES[language] || language}
GAYA/TONE: ${tone}
JUMLAH HASHTAG: ${hashtagCount}
JUMLAH TAG: ${p.fields.tags ? tagCount : 0}

${p.rules}
${extraRules ? `\nATURAN TAMBAHAN DARI USER:\n${extraRules}\n` : ""}${variant ? `\nBuat versi yang BERBEDA dari sebelumnya (variasi ke-${variant}), dengan sudut pandang/hook lain.\n` : ""}
Jangan mengarang spesifikasi, harga, atau fakta yang tidak diberikan user; tulis secara umum bila tidak yakin.
Balas HANYA dengan JSON valid (tanpa markdown, tanpa penjelasan) dengan format persis:
{"title": "string", "caption": "string", "tags": ["string"], "hashtags": ["#string"], "alt_titles": ["string", "string", "string"]}`;
}

function extractJson(text) {
  if (!text) throw new Error("AI tidak mengembalikan teks.");
  let t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  try { return JSON.parse(t); } catch {}
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(t.slice(start, end + 1)); } catch {}
  }
  throw new Error("Format jawaban AI tidak lengkap/terpotong. Kurangi jumlah tag/hashtag atau generate ulang.");
}

function normalizeResult(r) {
  const arr = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\n]/) : [])
    .map((x) => String(x).trim()).filter(Boolean);
  const hashtags = arr(r.hashtags).map((h) => "#" + h.replace(/^#+/, "").replace(/\s+/g, ""));
  return {
    title: String(r.title || "").trim(),
    caption: String(r.caption || "").trim(),
    tags: arr(r.tags).map((t) => t.replace(/^#/, "")),
    hashtags: [...new Set(hashtags)],
    alt_titles: arr(r.alt_titles)
  };
}

async function httpJson(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (e) {
    throw new Error("Gagal terhubung ke server AI. Cek koneksi internet / apakah jaringan memblokir domain API.");
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = data?.error?.message || data?.error?.type || data?.message || text.slice(0, 300);
    if (res.status === 401 || res.status === 403) throw new Error(`API key ditolak (${res.status}): ${msg}`);
    if (res.status === 429) throw new Error(`Kuota/limit habis (429): ${msg}`);
    if (res.status === 404) throw new Error(`Model tidak ditemukan (404). Ganti model di Pengaturan. Detail: ${msg}`);
    throw new Error(`Error ${res.status}: ${msg}`);
  }
  return data;
}

// Jika model menolak parameter temperature (model baru), ulangi tanpa temperature
async function callAI(prompt, s) {
  try {
    return await callAIOnce(prompt, s, true);
  } catch (e) {
    if (/temperature/i.test(e.message || "")) return await callAIOnce(prompt, s, false);
    throw e;
  }
}

async function callAIOnce(prompt, s, useTemp) {
  const provider = s.provider;
  const key = (s.apiKeys[provider] || "").trim();
  if (!key) throw new Error(`API key ${PROVIDERS[provider].label} belum diisi. Buka Pengaturan (ikon ⚙️).`);
  const model = modelFor(s);
  const temperature = Number(s.temperature) || 0.8;

  if (provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const data = await httpJson(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { ...(useTemp ? { temperature } : {}), responseMimeType: "application/json" }
      })
    });
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("");
    if (!text && data?.candidates?.[0]?.finishReason === "MAX_TOKENS") throw new Error("Jawaban AI terpotong. Kurangi jumlah tag/hashtag.");
    if (!text) throw new Error("Gemini tidak memberi jawaban (mungkin terblokir filter keamanan). Ubah kata kunci.");
    return text;
  }

  if (provider === "openai" || provider === "openrouter") {
    const url = provider === "openai"
      ? "https://api.openai.com/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions";
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = "https://github.com/sosmedgen-ai";
      headers["X-Title"] = "SosmedGen AI";
    }
    const body = {
      model,
      messages: [
        { role: "system", content: "Kamu hanya membalas dengan JSON valid." },
        { role: "user", content: prompt }
      ],
      response_format: { type: "json_object" }
    };
    // beberapa model reasoning OpenAI tidak menerima temperature custom
    if (useTemp && !/^(o\d|gpt-5)/i.test(model)) body.temperature = temperature;
    const data = await httpJson(url, { method: "POST", headers, body: JSON.stringify(body) });
    const out = data?.choices?.[0]?.message?.content || "";
    if (!out && data?.choices?.[0]?.finish_reason === "length") throw new Error("Jawaban AI terpotong. Kurangi jumlah tag/hashtag.");
    return out;
  }

  if (provider === "anthropic" || provider === "classai") {
    const viaRouter = provider === "classai";
    const headers = {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    };
    if (viaRouter) headers.Authorization = `Bearer ${key}`; // sebagian router membaca kunci dari sini
    const data = await httpJson(viaRouter ? `${classaiBase(s)}/v1/messages` : "https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        max_tokens: 8000,
        ...(useTemp ? { temperature: Math.min(temperature, 1) } : {}),
        messages: [{ role: "user", content: prompt }]
      })
    });
    // Sebagian router membalas format OpenAI (choices[0].message.content).
    const text = (data?.content || []).filter((c) => c.type === "text").map((c) => c.text).join("") || data?.choices?.[0]?.message?.content || "";
    if (!text.trim()) {
      if (data?.stop_reason === "max_tokens") throw new Error("Jawaban AI terpotong (terlalu panjang). Kurangi jumlah tag/hashtag lalu coba lagi.");
      if (data?.stop_reason === "refusal") throw new Error("AI menolak permintaan ini. Coba ubah kata kunci.");
      throw new Error(`AI tidak mengembalikan teks (stop_reason: ${data?.stop_reason || "?"}). Coba generate lagi.`);
    }
    return text;
  }

  throw new Error("Provider tidak dikenal.");
}

async function generateMetadata(opts) {
  const s = await getSettings();
  const prompt = buildPrompt({
    ...opts,
    brand: s.brand,
    cta: s.cta,
    extraRules: s.extraRules
  });
  const raw = await callAI(prompt, s);
  return normalizeResult(extractJson(raw));
}

// Ambil daftar model dari provider (supaya tidak tergantung nama model yang sudah usang)
async function listModels(provider, key, s = {}) {
  if (!key) throw new Error("Isi API key dulu.");
  if (provider === "gemini") {
    const data = await httpJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": key }
    });
    return (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => /gemini/i.test(n) && !/(image|tts|audio|live|embedding|transcribe|veo|lyria)/i.test(n));
  }
  if (provider === "openai") {
    const data = await httpJson("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` } });
    return (data.data || []).map((m) => m.id)
      .filter((id) => /^(gpt|o\d|chatgpt)/i.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding)/i.test(id))
      .sort();
  }
  if (provider === "anthropic") {
    const data = await httpJson("https://api.anthropic.com/v1/models?limit=100", {
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }
    });
    return (data.data || []).map((m) => m.id);
  }
  if (provider === "classai") {
    const data = await httpJson(`${classaiBase(s)}/v1/models`, {
      headers: { "x-api-key": key, Authorization: `Bearer ${key}`, "anthropic-version": "2023-06-01" }
    });
    return (data.data || data.models || []).map((m) => m.id || m.name || m).filter((m) => typeof m === "string").sort();
  }
  if (provider === "openrouter") {
    const data = await httpJson("https://openrouter.ai/api/v1/models", {});
    return (data.data || []).map((m) => m.id).sort();
  }
  return [];
}
