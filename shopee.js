// Link Shopee affiliate dari plugin WordPress "Shopee Auto Affiliate Linker".
// Memakai endpoint yang sama dengan ekstensi Cari Komisi: GET /wp-json/sal/v1/ext/products (header X-SAL-Key).
// Kode pairing diambil dari WordPress: Shopee Linker -> Cari Komisi -> "Salin kode" (format SAL1:<base64 JSON>).

const SHOPEE_DEFAULT_TEMPLATE = "🛒 Cek harga {nama} di Shopee: {link} #afiliasi #shopee";
const SAL_CACHE_KEY = "salCache";
const SAL_CACHE_MS = 10 * 60 * 1000;

function parsePairCode(code) {
  const raw = String(code || "").trim();
  const m = raw.match(/SAL1:([A-Za-z0-9+/=_-]+)/);
  if (!m) throw new Error("Kode tidak dikenali. Salin dari WordPress: Shopee Linker → Cari Komisi → Salin kode (diawali SAL1:).");
  let data;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    data = JSON.parse(decodeURIComponent(escape(atob(b64))));
  } catch {
    throw new Error("Kode rusak atau terpotong. Salin ulang kodenya.");
  }
  if (!data.u || !data.k) throw new Error("Kode tidak lengkap (alamat atau kunci kosong).");
  const u = String(data.u).replace(/\/+$/, "") + "/";
  if (!/^https:\/\//i.test(u)) throw new Error("Alamat situs harus https.");
  let name = data.n;
  try { name = name || new URL(u).hostname.replace(/^www\./, ""); } catch {}
  return { u, k: String(data.k), n: name || u };
}

function siteOriginPattern(site) {
  return new URL(site.u).origin + "/*";
}

async function salRequest(site, path) {
  let res;
  try {
    res = await fetch(site.u + path, { headers: { "X-SAL-Key": site.k, Accept: "application/json" }, cache: "no-store" });
  } catch (e) {
    throw new Error(`${site.n}: tidak bisa dihubungi (${e.message}). Cek izin akses situs di Pengaturan.`);
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const msg = (data && (data.message || data.code)) || `HTTP ${res.status}`;
    throw new Error(`${site.n}: ${msg}`);
  }
  return data;
}

async function salPing(site) {
  return salRequest(site, "ping");
}

// Ambil produk dari semua situs (pakai cache 10 menit kecuali force)
async function loadShopeeProducts(sites, force = false) {
  if (!sites || !sites.length) return { items: [], errors: [], ts: 0 };
  const sig = sites.map((s) => s.u).join("|");
  if (!force) {
    const { [SAL_CACHE_KEY]: c } = await chrome.storage.local.get(SAL_CACHE_KEY);
    if (c && c.sig === sig && Date.now() - c.ts < SAL_CACHE_MS) return c;
  }
  const items = [];
  const errors = [];
  await Promise.all(sites.map(async (site) => {
    try {
      const data = await salRequest(site, "products");
      for (const p of data.items || []) {
        if (!p.url || p.active === 0) continue;
        items.push({ name: p.name, url: p.url, site: site.n, id: p.id });
      }
    } catch (e) { errors.push(e.message); }
  }));
  const out = { sig, ts: Date.now(), items, errors };
  if (!errors.length) await chrome.storage.local.set({ [SAL_CACHE_KEY]: out });
  return out;
}

// ---------- pencocokan produk dengan teks video ----------
const SHOPEE_STOP = new Set(["di", "dan", "yang", "untuk", "dengan", "ini", "itu", "the", "and", "for", "review", "unboxing", "hp", "harga", "terbaru", "vs", "tes", "test"]);
const normText = (s) => " " + String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim() + " ";
const tokens = (s) => normText(s).trim().split(" ").filter((t) => t && !SHOPEE_STOP.has(t));

function matchShopeeProducts(text, items, limit = 8) {
  const nt = normText(text);
  const ntJoined = nt.replace(/ /g, "");
  const textTok = new Set(nt.trim().split(" "));
  const scored = [];
  for (const it of items) {
    const nn = normText(it.name);
    const nameTok = tokens(it.name);
    if (!nameTok.length) continue;
    let score = 0;
    if (nn.trim().length >= 3 && nt.includes(nn)) {
      score = 100 + nn.length; // nama lengkap muncul di teks
    } else if (nn.replace(/ /g, "").length >= 5 && ntJoined.includes(nn.replace(/ /g, ""))) {
      score = 90 + nn.length; // "g77power" vs "g77 power"
    } else {
      const hit = nameTok.filter((t) => textTok.has(t));
      const numTok = nameTok.filter((t) => /\d/.test(t));
      const numOk = numTok.every((t) => textTok.has(t)); // nomor model wajib cocok
      const ratio = hit.length / nameTok.length;
      const enough = nameTok.length === 1 ? hit.length === 1 && nameTok[0].length >= 4 : hit.length >= 2 && ratio >= 0.6;
      if (numOk && enough) score = Math.round(ratio * 60) + hit.length * 3;
    }
    if (score) scored.push({ ...it, score });
  }
  scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length);
  // satu nama cukup sekali (kalau ada di beberapa situs, ambil yang pertama)
  const seen = new Set();
  return scored.filter((x) => { const k = x.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
}

function searchShopeeProducts(query, items, limit = 10) {
  const q = tokens(query);
  if (!q.length) return [];
  return items
    .filter((it) => { const n = normText(it.name); return q.every((t) => n.includes(t)); })
    .slice(0, limit);
}

function shopeeLine(template, item) {
  return String(template || SHOPEE_DEFAULT_TEMPLATE)
    .replace(/\{nama\}|\{name\}/gi, item.name)
    .replace(/\{link\}|\{url\}/gi, item.url)
    .replace(/\{situs\}|\{site\}/gi, item.site || "");
}
