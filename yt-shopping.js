// SosmedGen AI - Urutkan produk berdasarkan komisi di dialog "Tag products" YouTube Studio.
// Tidak bergantung pada nama elemen YouTube: baris produk dikenali dari teks "x% commission" / "komisi x%".
// Menembus shadow DOM. Urutan diubah lewat CSS `order` (DOM asli tidak dipindah) supaya YouTube tidak rusak.
(() => {
  if (window.__SG_YTSHOP) return;

  const PCT_RE = /(\d+(?:[.,]\d+)?)\s*%/;
  const COMM_RE = /commission|komisi/i;
  const OOS_RE = /out of stock|stok habis|habis terjual|sold out|tidak tersedia/i;
  const STORE_KEY = "ytShopSort";
  const cfg = { mode: "off", hideOOS: false }; // mode: off | pct | rp
  let busy = false;
  let timer = null;
  let bar = null;
  let lastSig = "";

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fmtPct = (n) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 }) + "%";
  const fmtRp = (n) => "Rp" + Math.round(n).toLocaleString("id-ID");

  // ---------- helper lintas shadow DOM ----------
  const parentOf = (n) => n.parentElement || (n.parentNode instanceof ShadowRoot ? n.parentNode.host : null);
  function deepContains(a, b) {
    for (let n = b; n; n = parentOf(n)) if (n === a) return true;
    return false;
  }
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }
  // baris yang disembunyikan skrip ini (stok habis) tetap dihitung
  function hiddenByUs(el) {
    for (let n = el; n; n = parentOf(n)) if (n.dataset && n.dataset.sgHidden) return true;
    return false;
  }
  function walkText(root, cb) {
    const visit = (node) => {
      if (node.shadowRoot) visit(node.shadowRoot);
      const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let n = w.nextNode();
      while (n) {
        if (n.nodeType === 3) cb(n);
        else if (n.shadowRoot) visit(n.shadowRoot);
        n = w.nextNode();
      }
    };
    visit(root);
  }
  function deepText(el) {
    // innerText tidak ikut isi shadow root, jadi kumpulkan manual bila perlu
    const t = el.innerText || "";
    if (PCT_RE.test(t)) return t;
    const parts = [];
    walkText(el, (n) => parts.push(n.nodeValue));
    return parts.join("\n");
  }

  // ---------- deteksi ----------
  function commissionEls() {
    const out = new Set();
    walkText(document.body, (n) => {
      const v = n.nodeValue;
      if (!v || v.length > 120 || !PCT_RE.test(v)) return;
      let el = n.parentElement || (n.parentNode && n.parentNode.host);
      if (!el || (el.closest && el.closest(".sg-ytshop-bar"))) return;
      for (let i = 0; i < 3 && el; i++) {
        const txt = el.textContent || "";
        if (txt.length > 160) { el = null; break; }
        if (COMM_RE.test(txt)) break;
        el = parentOf(el);
      }
      if (el && COMM_RE.test(el.textContent || "") && (isVisible(el) || hiddenByUs(el))) out.add(el);
    });
    return [...out];
  }

  // Baris = anak langsung dari wadah terdekat yang memuat >= 2 teks komisi
  function findLists() {
    const cEls = commissionEls();
    const lists = new Map();
    for (const c of cEls) {
      let node = c;
      for (let p = parentOf(node); p && p !== document.documentElement; node = p, p = parentOf(p)) {
        let cnt = 0;
        for (const o of cEls) if (deepContains(p, o) && ++cnt >= 2) break;
        if (cnt >= 2) {
          if (!lists.has(p)) lists.set(p, new Set());
          lists.get(p).add(node);
          break;
        }
      }
    }
    const res = [...lists]
      .filter(([, rows]) => rows.size >= 2 && [...rows].every((r) => cEls.filter((c) => deepContains(r, c)).length === 1))
      .map(([list, rows]) => ({ list, rows: [...rows] }));
    return { cEls, lists: res };
  }

  // Daftar hasil pencarian = daftar paling kiri (panel kanan = produk yang sudah di-tag)
  function findResultList() {
    const { cEls, lists } = findLists();
    lists.sort((a, b) => a.list.getBoundingClientRect().left - b.list.getBoundingClientRect().left);
    return { cEls, found: lists[0] || null, lists };
  }

  function parseRow(row) {
    const t = deepText(row);
    let pct = 0;
    for (const line of t.split("\n")) {
      if (!COMM_RE.test(line)) continue;
      const m = line.match(PCT_RE);
      if (m) { pct = parseFloat(m[1].replace(",", ".")); break; }
    }
    if (!pct) { const m = t.match(PCT_RE); if (m) pct = parseFloat(m[1].replace(",", ".")); }
    let price = 0;
    const pm = t.match(/(?:Rp|IDR|\$|US\$|€|¥|£)\s?(\d[\d.,]*)/i); // harga pertama = harga sekarang
    if (pm) price = parseInt(pm[1].replace(/[.,]\d{1,2}$/, "").replace(/\D/g, ""), 10) || 0;
    const oos = OOS_RE.test(t);
    return { pct, price, oos, rp: (price * pct) / 100 };
  }

  // ---------- gaya ----------
  const CSS = `
  .sg-ytshop-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;margin:6px 0;border-radius:10px;background:rgba(124,58,237,.18);border:1px solid rgba(124,58,237,.6);font:500 12px/1.3 Roboto,system-ui,sans-serif;color:#fff;box-sizing:border-box;width:100%;flex:0 0 auto}
  .sg-ytshop-bar b{font-weight:700;margin-right:2px}
  .sg-ytshop-bar button{all:unset;cursor:pointer;padding:5px 10px;border-radius:999px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.25);font:600 12px Roboto,system-ui,sans-serif;color:#fff}
  .sg-ytshop-bar button:hover{background:rgba(124,58,237,.45)}
  .sg-ytshop-bar button.on{background:#7c3aed;border-color:#7c3aed}
  .sg-ytshop-bar button:disabled{opacity:.5;cursor:wait}
  .sg-ytshop-bar label{display:inline-flex;align-items:center;gap:4px;cursor:pointer}
  .sg-ytshop-bar .sg-info{opacity:.85;margin-left:auto}
  [data-sg-rank]{position:relative}
  [data-sg-rank]::after{content:attr(data-sg-rank);position:absolute;top:4px;left:4px;z-index:3;pointer-events:none;background:#7c3aed;color:#fff;font:700 11px/1 Roboto,system-ui,sans-serif;padding:3px 6px;border-radius:999px;box-shadow:0 1px 4px rgba(0,0,0,.4)}
  [data-sg-top]{box-shadow:inset 3px 0 0 #a78bfa}
  [data-sg-oos]{opacity:.55}`;

  function ensureStyle(node) {
    const root = node.getRootNode();
    const host = root instanceof ShadowRoot ? root : document.head;
    if (host.querySelector("style[data-sg-ytshop]")) return;
    const st = document.createElement("style");
    st.setAttribute("data-sg-ytshop", "1");
    st.textContent = CSS;
    host.appendChild(st);
  }

  function scrollerOf(el) {
    for (let n = el, i = 0; n && n !== document.body && i < 12; n = parentOf(n), i++) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 5) return n;
    }
    return null;
  }

  // ---------- toolbar di atas daftar produk ----------
  function ensureBar(list) {
    if (bar && bar.isConnected) {
      const p = parentOf(bar);
      if (p && deepContains(p, list)) return bar;
      bar.remove();
    }
    bar = document.createElement("div");
    bar.className = "sg-ytshop-bar";
    bar.innerHTML = `
      <b>💰 Urutkan komisi:</b>
      <button data-mode="off" title="Urutan asli dari YouTube">Asli</button>
      <button data-mode="pct" title="Persentase komisi tertinggi di atas">% tertinggi</button>
      <button data-mode="rp" title="Perkiraan komisi rupiah (harga × %) tertinggi di atas">Rp tertinggi</button>
      <label title="Sembunyikan produk yang stoknya habis"><input type="checkbox" data-oos> Sembunyikan stok habis</label>
      <button data-loadall title="Gulir otomatis sampai semua hasil termuat, lalu urutkan">⤓ Muat semua</button>
      <span class="sg-info"></span>`;
    for (const ev of ["click", "mousedown", "mouseup", "keydown", "keyup", "pointerdown", "pointerup"]) {
      bar.addEventListener(ev, (e) => e.stopPropagation());
    }
    bar.querySelectorAll("[data-mode]").forEach((b) => {
      b.addEventListener("click", () => { cfg.mode = b.dataset.mode; save(); apply(true); });
    });
    const oos = bar.querySelector("[data-oos]");
    oos.addEventListener("change", () => { cfg.hideOOS = oos.checked; save(); apply(true); });
    bar.querySelector("[data-loadall]").addEventListener("click", (e) => loadAll(e.currentTarget));

    const scroller = scrollerOf(list);
    const anchor = scroller || list;
    if (anchor.parentNode) anchor.parentNode.insertBefore(bar, anchor);
    ensureStyle(bar);
    return bar;
  }

  function updateBar(info) {
    if (!bar) return;
    bar.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === cfg.mode));
    bar.querySelector("[data-oos]").checked = cfg.hideOOS;
    bar.querySelector(".sg-info").textContent = info || "";
  }

  // ---------- urutkan ----------
  function clearEl(r) {
    r.style.removeProperty("order");
    r.removeAttribute("data-sg-rank");
    r.removeAttribute("data-sg-top");
    r.removeAttribute("data-sg-oos");
    if (r.dataset.sgHidden) { r.style.removeProperty("display"); delete r.dataset.sgHidden; }
  }

  function restore(list) {
    for (const ch of list.children) if (!ch.classList.contains("sg-ytshop-bar")) clearEl(ch);
    if (list.dataset.sgFlex) {
      list.style.removeProperty("display");
      list.style.removeProperty("flex-direction");
      delete list.dataset.sgFlex;
    }
  }

  function apply(force = false) {
    if (busy) return null;
    const { found, cEls } = findResultList();
    if (!found) {
      if (bar && !cEls.length) { bar.remove(); bar = null; lastSig = ""; }
      return null;
    }
    const { list, rows } = found;
    const items = rows.map((row, i) => ({ row, i, ...parseRow(row) }));

    // jangan kerjakan ulang kalau tidak ada yang berubah (cek berkala tiap 1,5 detik)
    const sig = cfg.mode + cfg.hideOOS + items.map((x) => x.pct + ":" + x.price).join(",") + !!(bar && bar.isConnected);
    if (!force && sig === lastSig) return found;

    ensureBar(list);
    lastSig = cfg.mode + cfg.hideOOS + items.map((x) => x.pct + ":" + x.price).join(",") + true;
    const best = items.reduce((m, x) => (!x.oos && x.pct > m ? x.pct : m), 0);
    const info = `${items.length} produk · tertinggi ${fmtPct(best)}`;

    if (cfg.mode === "off" && !cfg.hideOOS) { restore(list); updateBar(info); return found; }

    if (cfg.mode !== "off" && !/flex|grid/.test(getComputedStyle(list).display)) {
      list.style.setProperty("display", "flex");
      list.style.setProperty("flex-direction", "column");
      list.dataset.sgFlex = "1";
    }

    const sorted = [...items];
    if (cfg.mode !== "off") {
      const key = cfg.mode === "rp" ? "rp" : "pct";
      const alt = key === "pct" ? "rp" : "pct";
      sorted.sort((a, b) => (a.oos - b.oos) || (b[key] - a[key]) || (b[alt] - a[alt]) || (a.i - b.i));
    }

    // elemen non-produk (judul, loader "muat lagi") tetap di posisi awal/akhir
    const rowSet = new Set(rows);
    let seenRow = false;
    for (const ch of list.children) {
      if (rowSet.has(ch)) { seenRow = true; continue; }
      if (ch.classList.contains("sg-ytshop-bar")) continue;
      if (cfg.mode !== "off") ch.style.setProperty("order", seenRow ? "99999" : "-1");
      else ch.style.removeProperty("order");
    }

    sorted.forEach((it, idx) => {
      const r = it.row;
      if (cfg.mode !== "off") {
        r.style.setProperty("order", String(idx));
        const label = cfg.mode === "rp" && it.rp ? `#${idx + 1} · ±${fmtRp(it.rp)}` : `#${idx + 1} · ${fmtPct(it.pct)}`;
        r.setAttribute("data-sg-rank", label);
        if (idx < 3 && !it.oos) r.setAttribute("data-sg-top", ""); else r.removeAttribute("data-sg-top");
      } else {
        r.style.removeProperty("order");
        r.removeAttribute("data-sg-rank");
        r.removeAttribute("data-sg-top");
      }
      if (it.oos) r.setAttribute("data-sg-oos", ""); else r.removeAttribute("data-sg-oos");
      if (cfg.hideOOS && it.oos) {
        r.style.setProperty("display", "none");
        r.dataset.sgHidden = "1";
      } else if (r.dataset.sgHidden) {
        r.style.removeProperty("display");
        delete r.dataset.sgHidden;
      }
    });
    ensureStyle(list);
    const hidden = cfg.hideOOS ? items.filter((x) => x.oos).length : 0;
    updateBar(info + (hidden ? ` · ${hidden} stok habis disembunyikan` : ""));
    return found;
  }

  // Gulir daftar sampai tidak ada hasil baru (YouTube memuat hasil bertahap)
  async function loadAll(btn) {
    const { found } = findResultList();
    if (!found) return;
    const scroller = scrollerOf(found.list);
    if (!scroller) { updateBar("Semua hasil sudah termuat."); return; }
    if (btn) btn.disabled = true;
    let prev = -1, same = 0;
    for (let i = 0; i < 20; i++) {
      const cur = (findResultList().found || found).rows.length;
      updateBar(`Memuat... ${cur} produk`);
      if (cur === prev) { if (++same >= 2) break; } else same = 0;
      prev = cur;
      busy = true;
      scroller.scrollTop = scroller.scrollHeight;
      busy = false;
      await sleep(1200);
    }
    scroller.scrollTop = 0;
    if (btn) btn.disabled = false;
    apply(true);
  }

  // Laporan untuk tombol di panel samping
  function debug() {
    const { cEls, lists, found } = findResultList();
    return {
      frame: location.href.split("?")[0],
      commissionTexts: cEls.length,
      lists: lists.map((l) => l.rows.length),
      products: found ? found.rows.length : 0,
      bar: !!(bar && bar.isConnected),
      sample: cEls.slice(0, 3).map((e) => (e.textContent || "").trim().slice(0, 60))
    };
  }

  // ---------- simpan pilihan & pantau perubahan ----------
  function save() { try { chrome.storage.local.set({ [STORE_KEY]: { ...cfg } }); } catch {} }
  function schedule() { clearTimeout(timer); timer = setTimeout(() => apply(), 350); }

  try {
    chrome.storage.local.get(STORE_KEY, (r) => { Object.assign(cfg, (r && r[STORE_KEY]) || {}); schedule(); });
  } catch {}

  new MutationObserver((muts) => {
    for (const m of muts) {
      const own = [...m.addedNodes, ...m.removedNodes].every((n) => n.nodeType === 1 && n.classList &&
        (n.classList.contains("sg-ytshop-bar") || n.hasAttribute("data-sg-ytshop")));
      if (!own) { schedule(); return; }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Perubahan di dalam shadow DOM tidak terlihat oleh MutationObserver, jadi cek berkala juga
  setInterval(() => { if (document.visibilityState === "visible") apply(); }, 1500);

  window.__SG_YTSHOP = {
    apply: (mode) => {
      if (mode) { cfg.mode = mode; save(); }
      apply(true);
      return debug();
    },
    debug,
    loadAll: () => loadAll(bar && bar.querySelector("[data-loadall]"))
  };
})();
