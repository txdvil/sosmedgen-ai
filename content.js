// Disuntikkan ke halaman upload. Mendefinisikan window.__SG untuk mengisi kolom.
(() => {
  if (window.__SG) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // querySelectorAll yang juga menembus shadow DOM
  function deepQueryAll(selector, root = document) {
    const out = [];
    const walk = (node) => {
      if (!node) return;
      try { node.querySelectorAll(selector).forEach((el) => out.push(el)); } catch {}
      const all = node.querySelectorAll ? node.querySelectorAll("*") : [];
      for (const el of all) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(root);
    return [...new Set(out)];
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
  }

  function findFirst(selectors, { root = document, visible = true } = {}) {
    for (const sel of selectors) {
      const els = deepQueryAll(sel, root);
      const el = els.find((e) => (visible ? isVisible(e) : true));
      if (el) return el;
    }
    return null;
  }

  function topDialog() {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(isVisible);
    return dialogs[dialogs.length - 1] || null;
  }

  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const contains = (el, text) => {
    const cur = norm(el.value !== undefined && !el.isContentEditable ? el.value : el.innerText);
    const want = norm(text).slice(0, 25);
    return want.length === 0 || cur.includes(want);
  };

  // Isi <input>/<textarea> dengan cara yang dikenali React/Vue
  function setNativeValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    el.focus();
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function selectAllIn(el) {
    el.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function pasteInto(el, text) {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
  }

  // Isi editor contenteditable (YouTube, TikTok/Draft.js, Instagram/Lexical, X, Threads, FB)
  async function setEditable(el, text, mode = "replace") {
    el.focus();
    await sleep(60);
    if (mode === "replace") {
      selectAllIn(el);
      document.execCommand("delete");
      await sleep(40);
    } else {
      // taruh kursor di akhir
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    // Cara 1: execCommand insertText (memicu beforeinput/input seperti ketikan)
    document.execCommand("insertText", false, text);
    await sleep(150);
    if (contains(el, text)) return true;

    // Cara 2: simulasi paste
    if (mode === "replace") { selectAllIn(el); document.execCommand("delete"); }
    pasteInto(el, text);
    await sleep(200);
    if (contains(el, text)) return true;

    // Cara 3: paksa isi teks
    el.textContent = text;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    await sleep(100);
    return contains(el, text);
  }

  async function setField(el, text, mode = "replace") {
    if (!el) return false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      setNativeValue(el, mode === "append" && el.value ? el.value + "\n\n" + text : text);
      return true;
    }
    const editable = el.isContentEditable ? el : el.querySelector('[contenteditable="true"]');
    if (editable) return setEditable(editable, text, mode);
    return false;
  }

  function pressKey(el, key) {
    const code = key === "Enter" ? "Enter" : key === "," ? "Comma" : key;
    const keyCode = key === "Enter" ? 13 : key === "," ? 188 : 0;
    for (const type of ["keydown", "keypress", "keyup"]) {
      el.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true }));
    }
  }

  // Kolom tag berbentuk "chip" (YouTube, Pinterest, FB)
  async function addChips(input, tags, { commaJoin = false } = {}) {
    if (!input || !tags.length) return false;
    input.scrollIntoView({ block: "center" });
    input.focus();
    if (commaJoin) {
      setNativeValue(input, tags.join(",") + ",");
      await sleep(150);
      pressKey(input, "Enter");
      await sleep(150);
      input.blur();
      return true;
    }
    for (const t of tags) {
      setNativeValue(input, t);
      await sleep(120);
      pressKey(input, "Enter");
      await sleep(220);
    }
    input.blur();
    return true;
  }

  // ---------- Selector per platform (dipakai pengisi & diagnosa) ----------
  const SEL = {
    youtube: {
      title: [
        "#title-textarea #textbox",
        "ytcp-social-suggestions-textbox#title-textarea [contenteditable]",
        'div#textbox[aria-label*="title" i]', 'div#textbox[aria-label*="judul" i]'
      ],
      caption: [
        "#description-textarea #textbox",
        "ytcp-social-suggestions-textbox#description-textarea [contenteditable]",
        'div#textbox[aria-label*="description" i]', 'div#textbox[aria-label*="deskripsi" i]'
      ],
      tags: [
        "#tags-container input#text-input",
        "ytcp-free-text-chip-bar input",
        'input[aria-label*="tag" i]'
      ]
    },
    tiktok: {
      title: ["input[placeholder*='title' i]", "input[placeholder*='judul' i]"],
      caption: [
        ".public-DraftEditor-content[contenteditable='true']",
        "[data-e2e='caption_container'] [contenteditable='true']",
        ".caption-editor [contenteditable='true']",
        "div[contenteditable='true'][role='combobox']",
        "div[contenteditable='true']"
      ]
    },
    instagram: {
      dialog: true,
      caption: [
        'div[contenteditable="true"][aria-label*="caption" i]',
        'div[contenteditable="true"][aria-label*="keterangan" i]',
        'div[contenteditable="true"][role="textbox"]',
        "textarea"
      ]
    },
    facebook: {
      dialog: true,
      title: [
        'input[aria-label*="title" i]', 'input[aria-label*="judul" i]',
        'input[placeholder*="title" i]', 'input[placeholder*="judul" i]'
      ],
      caption: [
        'div[contenteditable="true"][aria-label*="description" i]',
        'div[contenteditable="true"][aria-label*="deskripsi" i]',
        'textarea[aria-label*="description" i]', 'textarea[aria-label*="deskripsi" i]',
        'div[contenteditable="true"][role="textbox"]', "textarea"
      ],
      tags: ['input[aria-label*="tag" i]', 'input[placeholder*="tag" i]']
    },
    threads: {
      dialog: true,
      caption: ['div[contenteditable="true"][role="textbox"]', 'div[contenteditable="true"]']
    },
    x: {
      caption: ['[data-testid="tweetTextarea_0"]', 'div[contenteditable="true"][role="textbox"]']
    },
    pinterest: {
      title: [
        "#storyboard-selector-title",
        'input[id*="pin-draft-title"]', 'textarea[id*="pin-draft-title"]',
        'input[placeholder*="title" i]', 'input[placeholder*="judul" i]'
      ],
      caption: [
        '[data-test-id="pin-draft-description"] [contenteditable="true"]',
        '#storyboard-selector-description [contenteditable="true"]',
        'div[contenteditable="true"][aria-label*="desc" i]',
        'div[contenteditable="true"][aria-label*="deskripsi" i]',
        'textarea[id*="pin-draft-description"]'
      ],
      tags: [
        "#storyboard-selector-interest-tags",
        'input[id*="interest-tags"]', 'input[placeholder*="tag" i]', 'input[placeholder*="topik" i]'
      ]
    }
  };

  function findField(platform, field, visible = true) {
    const conf = SEL[platform];
    if (!conf || !conf[field]) return null;
    const root = (conf.dialog && topDialog()) || document;
    return findFirst(conf[field], { root, visible });
  }

  // Jumlah chip tag YouTube di sekitar input (untuk cek apakah tag benar-benar masuk)
  function chipCount(input) {
    const box = input.closest("ytcp-free-text-chip-bar, #tags-container, ytcp-form-input-container") || input.parentElement?.parentElement;
    return box ? box.querySelectorAll("ytcp-chip, .chip, [class*='chip-text']").length : 0;
  }

  // ---------- Pengisi per platform ----------
  const fillers = {
    async youtube(d, log) {
      if (d.title) log("title", await setField(findField("youtube", "title"), d.title));
      if (d.caption) log("caption", await setField(findField("youtube", "caption"), d.caption));

      if (d.tags?.length) {
        let tagInput = findField("youtube", "tags");
        if (!tagInput) {
          // buka "Tampilkan lainnya / Show more"
          const more = findFirst(["ytcp-button#toggle-button", "#toggle-button"]);
          if (more) { more.click(); await sleep(900); }
          tagInput = findField("youtube", "tags");
        }
        if (!tagInput) { log("tags", false); return; }
        const before = chipCount(tagInput);
        await addChips(tagInput, d.tags, { commaJoin: true });
        await sleep(300);
        const after = chipCount(tagInput);
        // Kalau gabungan koma tidak dipecah jadi chip, isi satu per satu
        if (d.tags.length > 1 && (after - before < 2) && (tagInput.value || "").includes(",")) {
          setNativeValue(tagInput, "");
          await addChips(tagInput, d.tags);
        }
        log("tags", true);
      }
    },

    async tiktok(d, log) {
      const titleInput = findField("tiktok", "title");
      if (titleInput && d.title) log("title", await setField(titleInput, d.title));
      if (d.caption) log("caption", await setField(findField("tiktok", "caption"), d.caption));
    },

    async instagram(d, log) {
      if (d.caption) log("caption", await setField(findField("instagram", "caption"), d.caption));
    },

    async facebook(d, log) {
      const titleEl = findField("facebook", "title");
      if (titleEl && d.title) log("title", await setField(titleEl, d.title));
      if (d.caption) log("caption", await setField(findField("facebook", "caption"), d.caption));
      const tagInput = findField("facebook", "tags");
      if (tagInput && d.tags?.length) log("tags", await addChips(tagInput, d.tags));
    },

    async threads(d, log) {
      if (d.caption) log("caption", await setField(findField("threads", "caption"), d.caption));
    },

    async x(d, log) {
      if (d.caption) log("caption", await setField(findField("x", "caption"), d.caption));
    },

    async pinterest(d, log) {
      if (d.title) log("title", await setField(findField("pinterest", "title"), d.title));
      if (d.caption) log("caption", await setField(findField("pinterest", "caption"), d.caption));
      const tagInput = findField("pinterest", "tags");
      if (tagInput && d.tags?.length) log("tags", await addChips(tagInput, d.tags.slice(0, 10)));
    },

    async general(d, log) {
      // isi ke kolom yang sedang fokus
      const el = document.activeElement;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName))) {
        log("caption", await setField(el, d.caption));
      }
    }
  };

  // ---------- Diagnosa: kolom mana yang ketemu di frame ini ----------
  function describe(el) {
    let s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    const lab = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("data-testid") || el.getAttribute("data-e2e");
    if (lab) s += ` "${lab.slice(0, 40)}"`;
    return s;
  }
  function diagnose(platform) {
    const conf = SEL[platform];
    if (!conf) return { frame: location.href, fields: {} };
    const fields = {};
    for (const f of ["title", "caption", "tags"]) {
      if (!conf[f]) continue;
      const vis = findField(platform, f, true);
      if (vis) { fields[f] = { ok: true, info: describe(vis) }; continue; }
      const hid = findField(platform, f, false);
      fields[f] = { ok: false, info: hid ? "ada tapi tersembunyi: " + describe(hid) : "tidak ditemukan" };
    }
    return { frame: location.href, fields };
  }

  async function fill(platform, data) {
    const results = {};
    const log = (k, ok) => { results[k] = !!ok; };
    const fn = fillers[platform] || fillers.general;
    try {
      await fn(data, log);
    } catch (e) {
      return { frame: location.href, error: String(e), results };
    }
    return { frame: location.href, results };
  }

  // ---------- Mode pilih kolom manual ----------
  let pickCleanup = null;
  function startPick(text) {
    stopPick();
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;border:3px solid #7c3aed;border-radius:6px;background:rgba(124,58,237,.12);transition:all .05s;display:none";
    const tip = document.createElement("div");
    tip.textContent = "SosmedGen: klik kolom tujuan (Esc = batal)";
    tip.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#7c3aed;color:#fff;font:600 13px system-ui;padding:8px 14px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25)";
    document.documentElement.append(box, tip);

    const targetOf = (e) => {
      let el = e.composedPath ? e.composedPath()[0] : e.target;
      while (el && el.nodeType === 1) {
        if (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|url|)$/i.test(el.type))) {
          // naik ke root contenteditable
          if (el.isContentEditable) {
            while (el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
          }
          return el;
        }
        el = el.parentElement || (el.getRootNode && el.getRootNode().host);
      }
      return null;
    };
    const onMove = (e) => {
      const t = targetOf(e);
      if (!t) { box.style.display = "none"; return; }
      const r = t.getBoundingClientRect();
      Object.assign(box.style, { display: "block", left: r.left - 3 + "px", top: r.top - 3 + "px", width: r.width + 6 + "px", height: r.height + 6 + "px" });
    };
    const onClick = async (e) => {
      const t = targetOf(e);
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      stopPick();
      await setField(t, text);
      chrome.runtime.sendMessage({ type: "sg-picked", ok: true }).catch(() => {});
    };
    const onKey = (e) => { if (e.key === "Escape") stopPick(); };
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    pickCleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      box.remove(); tip.remove();
    };
    return true;
  }
  function stopPick() { if (pickCleanup) { pickCleanup(); pickCleanup = null; } }

  // Baca konteks dari halaman (nama file video / judul yang sudah ada) untuk bantu AI
  function readContext() {
    const bits = [];
    const fileName = findFirst(["ytcp-video-info .value", ".filename", "[data-e2e='upload-file-name']"], { visible: false });
    if (fileName?.innerText) bits.push("Nama file: " + fileName.innerText.trim());
    const yTitle = findFirst(["#title-textarea #textbox"]);
    if (yTitle?.innerText?.trim()) bits.push("Judul saat ini: " + yTitle.innerText.trim());
    return bits.join(" | ");
  }

  // ---------- Postiz (self-hosted): isi semua channel sekaligus ----------
  // Tab channel = gambar avatar dengan alt = identifier provider Postiz.
  const POSTIZ_IDS = { youtube: "youtube", facebook: "facebook", instagram: "instagram", "instagram-standalone": "instagram", threads: "threads" };

  function postizTabs() {
    const out = [];
    const seen = new Set();
    for (const img of document.querySelectorAll("img[alt]")) {
      const ident = (img.getAttribute("alt") || "").trim();
      if (!(ident in POSTIZ_IDS) || !isVisible(img)) continue;
      const tab = img.closest("div.cursor-pointer");
      if (!tab || seen.has(tab)) continue;
      const r = tab.getBoundingClientRect();
      if (r.height > 64 || r.width > 200) continue; // tab channel kecil, bukan kartu/preview
      seen.add(tab);
      out.push({ el: tab, ident, key: POSTIZ_IDS[ident] });
    }
    return out;
  }

  function postizChannels() {
    return postizTabs().map((t) => ({ ident: t.ident, key: t.key }));
  }

  function postizGlobalTab(tabs) {
    const bar = tabs[0]?.el.parentElement;
    const first = bar?.firstElementChild;
    if (first && !tabs.some((t) => t.el === first) && !first.querySelector("img")) return first;
    return null;
  }

  function visibleEditor() {
    return [...document.querySelectorAll('.ProseMirror[contenteditable="true"]')].find(isVisible) || null;
  }

  // ID channel yang sedang aktif dibaca dari <style> milik Postiz: #social-settings [data-id="..."]
  function postizCurrentId() {
    for (const st of document.querySelectorAll("style")) {
      const m = (st.textContent || "").match(/#social-settings \[data-id="([^"]+)"\]/);
      if (m) return m[1];
    }
    return "";
  }

  async function setProseMirror(el, text) {
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.focus();
    await sleep(80);
    selectAllIn(el);
    await sleep(80); // biarkan ProseMirror membaca seleksi baru
    // tempel sebagai HTML per baris supaya baris kosong (jarak paragraf) tidak hilang
    const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = text.split("\n").map((l) => `<p>${esc(l)}</p>`).join("");
    const dt = new DataTransfer();
    dt.setData("text/html", html);
    dt.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(300);
    if (contains(el, text)) return true;
    selectAllIn(el);
    await sleep(60);
    document.execCommand("insertText", false, text);
    await sleep(300);
    return contains(el, text);
  }

  async function postizYoutubeSettings(d) {
    const id = postizCurrentId();
    const box = (id && document.querySelector(`#social-settings [data-id="${CSS.escape(id)}"]`)) || document.querySelector("#social-settings");
    if (!box) return { title: false, tags: false };
    const res = { title: false, tags: false };
    const titleEl = box.querySelector('input[name="title"]');
    if (titleEl && d.title) { setNativeValue(titleEl, d.title); res.title = titleEl.value === d.title; }
    const tagInput = box.querySelector("input.react-tags__combobox-input, .medium-tags input");
    if (tagInput && d.tags?.length) {
      const have = [...box.querySelectorAll(".react-tags__tag, [class*='react-tags__tag']")].map((x) => (x.innerText || "").trim().toLowerCase());
      for (const t of d.tags.slice(0, 3)) { // Postiz membatasi tag YouTube maks 3
        if (have.includes(t.toLowerCase())) continue;
        setNativeValue(tagInput, t);
        await sleep(200);
        pressKey(tagInput, "ArrowDown");
        await sleep(80);
        pressKey(tagInput, "Enter");
        await sleep(200);
      }
      const now = box.querySelectorAll(".react-tags__tag, [class*='react-tags__tag']").length;
      res.tags = now > 0;
    }
    return res;
  }

  async function fillPostiz(data) {
    const tabs = postizTabs();
    const results = {};
    if (!tabs.length) return { frame: location.href, error: "notabs", results };
    const glob = postizGlobalTab(tabs);
    if (glob && data.global) {
      glob.click();
      await sleep(600);
      results.global = await setProseMirror(visibleEditor(), data.global);
    }
    for (const t of tabs) {
      const d = data.items[t.key];
      if (!d) { results[t.ident] = { skipped: true }; continue; }
      t.el.click();
      await sleep(700);
      // keluar dari mode global: tombol "Edit content" (warna #D82D7E)
      const unlock = [...document.querySelectorAll("div")].find((x) => /D82D7E/i.test(x.className || "") && isVisible(x));
      if (unlock) { unlock.click(); await sleep(900); }
      const r = { caption: await setProseMirror(visibleEditor(), d.caption) };
      if (t.key === "youtube") Object.assign(r, await postizYoutubeSettings(d));
      results[t.ident] = r;
    }
    if (glob) { glob.click(); await sleep(300); }
    return { frame: location.href, results };
  }

  window.__SG = { fill, startPick, stopPick, readContext, diagnose, postizChannels, fillPostiz };
})();
