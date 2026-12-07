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

  // ---------- Pengisi per platform ----------
  const fillers = {
    async youtube(d, log) {
      const titleEl = findFirst([
        "#title-textarea #textbox",
        "ytcp-social-suggestions-textbox#title-textarea [contenteditable]",
        'div#textbox[aria-label*="title" i]', 'div#textbox[aria-label*="judul" i]'
      ]);
      const descEl = findFirst([
        "#description-textarea #textbox",
        "ytcp-social-suggestions-textbox#description-textarea [contenteditable]",
        'div#textbox[aria-label*="description" i]', 'div#textbox[aria-label*="deskripsi" i]'
      ]);
      if (d.title) log("title", await setField(titleEl, d.title));
      if (d.caption) log("caption", await setField(descEl, d.caption));

      if (d.tags?.length) {
        const tagSel = [
          "#tags-container input#text-input",
          "ytcp-free-text-chip-bar input",
          'input[aria-label*="tag" i]'
        ];
        let tagInput = findFirst(tagSel);
        if (!tagInput) {
          // buka "Tampilkan lainnya / Show more"
          const more = findFirst(["ytcp-button#toggle-button", "#toggle-button"]);
          if (more) { more.click(); await sleep(900); }
          tagInput = findFirst(tagSel);
        }
        log("tags", await addChips(tagInput, d.tags, { commaJoin: true }));
      }
    },

    async tiktok(d, log) {
      const cap = findFirst([
        ".public-DraftEditor-content[contenteditable='true']",
        "[data-e2e='caption_container'] [contenteditable='true']",
        ".caption-editor [contenteditable='true']",
        "div[contenteditable='true'][role='combobox']",
        "div[contenteditable='true']"
      ]);
      const titleInput = findFirst(["input[placeholder*='title' i]", "input[placeholder*='judul' i]"]);
      if (titleInput && d.title) log("title", await setField(titleInput, d.title));
      if (d.caption) log("caption", await setField(cap, d.caption));
    },

    async instagram(d, log) {
      const root = topDialog() || document;
      const cap = findFirst([
        'div[contenteditable="true"][aria-label*="caption" i]',
        'div[contenteditable="true"][aria-label*="keterangan" i]',
        'div[contenteditable="true"][role="textbox"]',
        "textarea"
      ], { root });
      if (d.caption) log("caption", await setField(cap, d.caption));
    },

    async facebook(d, log) {
      const root = topDialog() || document;
      const titleEl = findFirst([
        'input[aria-label*="title" i]', 'input[aria-label*="judul" i]',
        'input[placeholder*="title" i]', 'input[placeholder*="judul" i]'
      ], { root });
      const descEl = findFirst([
        'div[contenteditable="true"][aria-label*="description" i]',
        'div[contenteditable="true"][aria-label*="deskripsi" i]',
        'textarea[aria-label*="description" i]', 'textarea[aria-label*="deskripsi" i]',
        'div[contenteditable="true"][role="textbox"]', "textarea"
      ], { root });
      if (titleEl && d.title) log("title", await setField(titleEl, d.title));
      if (d.caption) log("caption", await setField(descEl, d.caption));
      const tagInput = findFirst(['input[aria-label*="tag" i]', 'input[placeholder*="tag" i]'], { root });
      if (tagInput && d.tags?.length) log("tags", await addChips(tagInput, d.tags));
    },

    async threads(d, log) {
      const root = topDialog() || document;
      const el = findFirst(['div[contenteditable="true"][role="textbox"]', 'div[contenteditable="true"]'], { root });
      if (d.caption) log("caption", await setField(el, d.caption));
    },

    async x(d, log) {
      const el = findFirst([
        '[data-testid="tweetTextarea_0"]',
        'div[contenteditable="true"][role="textbox"]'
      ]);
      if (d.caption) log("caption", await setField(el, d.caption));
    },

    async pinterest(d, log) {
      const titleEl = findFirst([
        "#storyboard-selector-title",
        'input[id*="pin-draft-title"]', 'textarea[id*="pin-draft-title"]',
        'input[placeholder*="title" i]', 'input[placeholder*="judul" i]'
      ]);
      const descEl = findFirst([
        '[data-test-id="pin-draft-description"] [contenteditable="true"]',
        '#storyboard-selector-description [contenteditable="true"]',
        'div[contenteditable="true"][aria-label*="desc" i]',
        'div[contenteditable="true"][aria-label*="deskripsi" i]',
        'textarea[id*="pin-draft-description"]'
      ]);
      if (d.title) log("title", await setField(titleEl, d.title));
      if (d.caption) log("caption", await setField(descEl, d.caption));
      const tagInput = findFirst([
        "#storyboard-selector-interest-tags",
        'input[id*="interest-tags"]', 'input[placeholder*="tag" i]', 'input[placeholder*="topik" i]'
      ]);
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

  window.__SG = { fill, startPick, stopPick, readContext };
})();
