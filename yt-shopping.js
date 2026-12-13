// SosmedGen AI - Urutkan produk berdasarkan komisi di dialog "Tag products" YouTube Studio.
// Tidak bergantung pada nama elemen YouTube: baris produk dikenali dari teks "x% commission" / "komisi x%".
// Urutan diubah lewat CSS `order` (DOM asli tidak dipindah) supaya YouTube tidak rusak.
(() => {
  if (window.__SG_YTSHOP) return;
  window.__SG_YTSHOP = true;

  const PCT_RE = /(\d+(?:[.,]\d+)?)\s*%/;
  const COMM_RE = /commission|komisi/i;
  const OOS_RE = /out of stock|stok habis|habis terjual|sold out|tidak tersedia/i;
  const STORE_KEY = "ytShopSort";
  const cfg = { mode: "off", hideOOS: false }; // mode: off | pct | rp
  let busy = false;
  let timer = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const fmtPct = (n) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 }) + "%";
  const fmtRp = (n) => "Rp" + Math.round(n).toLocaleString("id-ID");

  // ---------- deteksi ----------
  function findDialog() {
    let best = null;
    for (const d of document.querySelectorAll('tp-yt-paper-dialog, ytcp-dialog, [role="dialog"]')) {
      if (!isVisible(d)) continue;
      const t = d.innerText || "";
      if (COMM_RE.test(t) && PCT_RE.test(t)) best = d; // yang paling dalam/atas
    }
    return best;
  }

  // Elemen kecil yang berisi teks persen komisi
  function commissionEls(root) {
    const out = new Set();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!PCT_RE.test(n.nodeValue)) continue;
      let el = n.parentElement;
      if (!el || el.closest(".sg-ytshop-bar")) continue;
      for (let i = 0; i < 3 && el; i++, el = el.parentElement) {
        const txt = el.textContent || "";
        if (txt.length > 120) { el = null; break; }
        if (COMM_RE.test(txt)) break;
      }
      if (el && COMM_RE.test(el.textContent || "")) out.add(el);
    }
    return [...out];
  }

  // Kelompokkan: baris = anak langsung dari wadah yang memuat >= 2 teks komisi
  function findLists(root) {
    const cEls = commissionEls(root);
    const lists = new Map();
    for (const c of cEls) {
      let node = c;
      while (node.parentElement && node !== root) {
        const p = node.parentElement;
        let cnt = 0;
        for (const o of cEls) if (p.contains(o) && ++cnt >= 2) break;
        if (cnt >= 2) {
          if (!lists.has(p)) lists.set(p, new Set());
          lists.get(p).add(node);
          break;
        }
        node = p;
      }
    }
    // buang "baris" yang sebenarnya panel berisi banyak produk
    return [...lists]
      .filter(([, rows]) => rows.size >= 2 && [...rows].every((r) => cEls.filter((c) => r.contains(c)).length === 1))
      .map(([list, rows]) => ({ list, rows: [...rows] }));
  }

  // Daftar hasil pencarian = daftar paling kiri (panel kanan = produk yang sudah di-tag)
  function findResultList(dlg) {
    const lists = findLists(dlg);
    if (!lists.length) return null;
    lists.sort((a, b) => a.list.getBoundingClientRect().left - b.list.getBoundingClientRect().left);
    return lists[0];
  }

  function parseRow(row) {
    const t = row.innerText || row.textContent || "";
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
  .sg-ytshop-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;margin:6px 0;border-radius:10px;background:rgba(124,58,237,.14);border:1px solid rgba(124,58,237,.45);font:500 12px/1.3 Roboto,system-ui,sans-serif;color:inherit}
  .sg-ytshop-bar b{font-weight:700;margin-right:2px}
  .sg-ytshop-bar button{all:unset;cursor:pointer;padding:5px 10px;border-radius:999px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.25);font:600 12px Roboto,system-ui,sans-serif}
  .sg-ytshop-bar button:hover{background:rgba(124,58,237,.35)}
  .sg-ytshop-bar button.on{background:#7c3aed;border-color:#7c3aed;color:#fff}
  .sg-ytshop-bar button:disabled{opacity:.5;cursor:wait}
  .sg-ytshop-bar label{display:inline-flex;align-items:center;gap:4px;cursor:pointer}
  .sg-ytshop-bar .sg-info{opacity:.8;margin-left:auto}
  [data-sg-rank]{position:relative}
  [data-sg-rank]::after{content:attr(data-sg-rank);position:absolute;top:4px;left:4px;z-index:3;pointer-events:none;background:#7c3aed;color:#fff;font:700 11px/1 Roboto,system-ui,sans-serif;padding:3px 6px;border-radius:999px;box-shadow:0 1px 4px rgba(0,0,0,.4)}
  [data-sg-top]{box-shadow:inset 3px 0 0 #a78bfa}
  [data-sg-oos]{opacity:.55}`;

  function ensureStyle(node) {
    const root = node.getRootNode();
    const host = root instanceof ShadowRoot ? root : document.head;
    if (host.querySelector && host.querySelector("style[data-sg-ytshop]")) return;
    const st = document.createElement("style");
    st.dataset.sgYtshop = "1";
    st.textContent = CSS;
    host.appendChild(st);
  }

  function scrollerOf(el, stop) {
    for (let n = el; n && n !== stop.parentElement; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 5) return n;
    }
    return null;
  }

  // ---------- toolbar di dalam dialog ----------
  let bar = null;
  function ensureBar(dlg, list) {
    if (bar && bar.isConnected && dlg.contains(bar)) return bar;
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
    // jangan sampai klik di toolbar memicu handler YouTube (mis. menutup dialog)
    for (const ev of ["click", "mousedown", "mouseup", "keydown", "keyup", "pointerdown"]) {
      bar.addEventListener(ev, (e) => e.stopPropagation());
    }
    bar.querySelectorAll("[data-mode]").forEach((b) => {
      b.addEventListener("click", () => { cfg.mode = b.dataset.mode; save(); apply(); });
    });
    const oos = bar.querySelector("[data-oos]");
    oos.addEventListener("change", () => { cfg.hideOOS = oos.checked; save(); apply(); });
    bar.querySelector("[data-loadall]").addEventListener("click", (e) => loadAll(e.currentTarget));

    const scroller = scrollerOf(list, dlg);
    const anchor = scroller && scroller !== dlg ? scroller : list;
    anchor.parentElement.insertBefore(bar, anchor);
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
  function clearRow(r) {
    r.style.removeProperty("order");
    r.removeAttribute("data-sg-rank");
    r.removeAttribute("data-sg-top");
    r.removeAttribute("data-sg-oos");
    if (r.dataset.sgHidden) { r.style.removeProperty("display"); delete r.dataset.sgHidden; }
  }

  function restore(list) {
    for (const ch of list.children) {
      if (ch.classList.contains("sg-ytshop-bar")) continue;
      clearRow(ch);
    }
    if (list.dataset.sgFlex) {
      list.style.removeProperty("display");
      list.style.removeProperty("flex-direction");
      delete list.dataset.sgFlex;
    }
  }

  function apply() {
    if (busy) return;
    const dlg = findDialog();
    if (!dlg) return;
    const found = findResultList(dlg);
    if (!found) return;
    const { list, rows } = found;
    ensureBar(dlg, list);

    const items = rows.map((row, i) => ({ row, i, ...parseRow(row) }));
    const best = items.reduce((m, x) => (!x.oos && x.pct > m ? x.pct : m), 0);
    const info = `${items.length} produk · tertinggi ${fmtPct(best)}`;

    if (cfg.mode === "off" && !cfg.hideOOS) { restore(list); updateBar(info); return; }

    const cs = getComputedStyle(list);
    if (cfg.mode !== "off" && cs.display !== "flex" && cs.display !== "grid" && cs.display !== "inline-flex") {
      list.style.setProperty("display", "flex");
      list.style.setProperty("flex-direction", "column");
      list.dataset.sgFlex = "1";
    }

    const sorted = [...items];
    if (cfg.mode !== "off") {
      const key = cfg.mode === "rp" ? "rp" : "pct";
      sorted.sort((a, b) =>
        (a.oos - b.oos) ||               // stok habis selalu di bawah
        (b[key] - a[key]) ||
        (b[key === "pct" ? "rp" : "pct"] - a[key === "pct" ? "rp" : "pct"]) ||
        (a.i - b.i));
    }

    // elemen non-produk (judul, loader "muat lagi") tetap di posisi awal/akhir
    const rowSet = new Set(rows);
    let seenRow = false;
    for (const ch of list.children) {
      if (rowSet.has(ch)) { seenRow = true; continue; }
      if (cfg.mode !== "off") ch.style.setProperty("order", seenRow ? "99999" : "-1");
      else if (!ch.classList.contains("sg-ytshop-bar")) ch.style.removeProperty("order");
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
  }

  // Gulir daftar sampai tidak ada hasil baru (YouTube memuat hasil bertahap)
  async function loadAll(btn) {
    const dlg = findDialog();
    const found = dlg && findResultList(dlg);
    if (!found) return;
    const scroller = scrollerOf(found.list, dlg);
    if (!scroller) { updateBar("Semua hasil sudah termuat."); return; }
    btn.disabled = true;
    let prev = -1, same = 0;
    for (let i = 0; i < 20; i++) {
      const cur = (findResultList(dlg) || found).rows.length;
      updateBar(`Memuat... ${cur} produk`);
      if (cur === prev) { if (++same >= 2) break; } else same = 0;
      prev = cur;
      busy = true;
      scroller.scrollTop = scroller.scrollHeight;
      busy = false;
      await sleep(1200);
    }
    scroller.scrollTop = 0;
    btn.disabled = false;
    apply();
  }

  // ---------- simpan pilihan & pantau perubahan ----------
  function save() { try { chrome.storage.local.set({ [STORE_KEY]: { ...cfg } }); } catch {} }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(apply, 350);
  }

  try {
    chrome.storage.local.get(STORE_KEY, (r) => {
      Object.assign(cfg, r?.[STORE_KEY] || {});
      schedule();
    });
  } catch {}

  // Hanya perubahan struktur (childList) yang dipantau; perubahan style dari skrip ini tidak memicu ulang.
  new MutationObserver((muts) => {
    for (const m of muts) {
      const own = [...m.addedNodes, ...m.removedNodes].every((n) => n.nodeType === 1 && n.classList?.contains("sg-ytshop-bar"));
      if (!own) { schedule(); return; }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.__SG_YTSHOP_APPLY = apply;
})();
