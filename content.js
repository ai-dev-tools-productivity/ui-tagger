// The commenting tools shown on the page. Everything lives in a closed shadow root,
// so page styles can't reach it and page scripts can't read the comments.
//
// Page scripts must not react while someone is commenting (menus closing, shortcuts
// firing, focus being pulled back into a dialog). So events are caught at the window,
// and clicks on our own buttons are looked up by position (see onClick). Only a page
// script that listens at the window itself, and started before us, still sees them.
(() => {
  const previous = globalThis.uiTagger;
  if (previous?.alive()) return;

  const core = globalThis.uiTaggerCore;
  const PREFIX = "comment:";

  const CSS = `
    :host { all: initial; color-scheme: dark; }
    * { box-sizing: border-box; font: 13px/1.45 system-ui, "Segoe UI", sans-serif; letter-spacing: 0; }
    [hidden] { display: none !important; }
    .box, .pin, .panel, .editor, .toast { position: fixed; pointer-events: auto; }
    .shield { position: fixed; pointer-events: auto; }
    .box { pointer-events: none; border: 2px solid #3d63ff; background: #3d63ff22; border-radius: 3px; }
    .box.fixed { border-color: #ffb300; background: #ffb30022; }
    .box span { position: absolute; left: -2px; bottom: 100%; margin-bottom: 2px; padding: 1px 6px; background: #1d2333; color: #fff; border-radius: 4px; font-size: 11px; white-space: nowrap; }
    .box.low span { bottom: auto; top: 2px; left: 2px; }
    .pin { min-width: 24px; height: 24px; padding: 0 6px; border: 2px solid #fff; border-radius: 12px 12px 12px 2px; background: #2340c7; color: #fff; font-weight: 700; font-size: 12px; line-height: 18px; cursor: pointer; box-shadow: 0 1px 5px #0007; }
    .pin.done { background: #1b7a43; }
    .panel, .editor, .toast { background: #1d2333; color: #f1f3fa; border: 1px solid #465070; border-radius: 10px; box-shadow: 0 8px 28px #0008; }
    .panel { width: 320px; max-width: calc(100vw - 16px); max-height: min(560px, calc(100vh - 32px)); display: flex; flex-direction: column; }
    .panel header { display: flex; align-items: center; gap: 4px; padding: 8px 8px 8px 12px; cursor: move; touch-action: none; user-select: none; }
    .panel header b { flex: 1; font-weight: 650; font-size: 14px; }
    .row { display: flex; gap: 6px; padding: 0 12px 10px; }
    .row > * { flex: 1; }
    .panel footer { display: flex; gap: 6px; padding: 10px 12px; border-top: 1px solid #353e58; }
    button { border: 1px solid #55607f; border-radius: 7px; background: #2b3349; color: #f1f3fa; padding: 5px 10px; cursor: pointer; }
    button:hover { background: #3a4460; }
    button:focus-visible, textarea:focus-visible { outline: 2px solid #8fa6ff; outline-offset: 1px; }
    button:disabled { opacity: .5; cursor: default; }
    button.main, button[aria-pressed=true], button[aria-checked=true] { background: #3d5cf0; border-color: #3d5cf0; }
    button.main { font-weight: 650; }
    button.main.grow { flex: 1; }
    button.plain { border-color: transparent; background: none; padding: 3px 7px; }
    button.plain:hover { background: #3a4460; }
    button.danger { background: #b3261e; border-color: #b3261e; }
    ul { list-style: none; margin: 0; padding: 0; overflow: auto; border-top: 1px solid #353e58; }
    li { display: flex; gap: 8px; padding: 9px 8px 9px 12px; border-bottom: 1px solid #2c344b; }
    li .n { font-weight: 700; color: #a9b9ff; min-width: 18px; }
    li .body { flex: 1; min-width: 0; }
    li .note { white-space: pre-wrap; overflow-wrap: anywhere; }
    li.done .note { text-decoration: line-through; opacity: .65; }
    li small, .hint { display: block; color: #aeb7d0; font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    li .acts { display: flex; margin: 3px 0 0 -7px; }
    li .acts button { font-size: 12px; padding: 1px 7px; color: #c6cfe8; }
    .empty { padding: 16px 14px; color: #aeb7d0; border-top: 1px solid #353e58; }
    .editor { width: 330px; max-width: calc(100vw - 16px); padding: 12px; }
    .editor .what { cursor: move; touch-action: none; user-select: none; display: flex; align-items: center; gap: 4px; margin-bottom: 8px; }
    .editor .what .hint { flex: 1; font-size: 12px; }
    .rescue { left: 16px; top: 16px; border-color: #ffb300; }
    .kinds { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
    .kinds button { padding: 2px 9px; font-size: 12px; }
    textarea { display: block; width: 100%; min-height: 76px; max-height: 40vh; resize: vertical; padding: 8px; border: 1px solid #55607f; border-radius: 7px; background: #12172380; color: #fff; cursor: text; user-select: text; }
    textarea::placeholder { color: #98a2bf; }
    .end { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
    .end .hint { flex: 1; }
    .toast { left: 50%; bottom: 24px; transform: translateX(-50%); padding: 9px 16px; max-width: 90vw; }
    .toast textarea { width: 420px; max-width: 80vw; margin-top: 8px; }
  `;

  let host, root, ui, timer, frame;
  let isOpen = false;
  let picking = false;
  let collapsed = false;
  let scope = "page";
  let comments = []; // every comment on this site
  let editing = null; // { comment? , el, narrower[], kind, page, url, title }
  let hovered = null;
  let downOnHost = false;
  let drag = null;
  let confirming = 0;
  let toastTimer;
  let href = "";
  let frames = []; // embedded pages, covered while picking because they keep clicks to themselves
  const found = new Map(); // comment id -> element on the page, or null

  const alive = () => {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  };

  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue;
      if (name === "class") node.className = value;
      else node.setAttribute(name, value === true ? "" : value);
    }
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  }

  // ---------- describing an element ----------

  const parentOf = (el) => el.parentElement || (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  const madeUp = (name) => /\d{3,}|[:[\]/@!%]|^(css|sc|jsx|svelte|ng|emotion)-|__[\w-]{5,}$|^_/.test(name);

  function selectorIn(el, scopeNode) {
    const unique = (s) => scopeNode.querySelectorAll(s).length === 1;
    const own = (node) => {
      if (node.id && !madeUp(node.id)) return "#" + window.CSS.escape(node.id);
      for (const attr of ["data-testid", "data-test", "data-cy", "name", "aria-label"]) {
        const value = node.getAttribute(attr);
        if (value && value.length < 60) return `${node.localName}[${attr}="${window.CSS.escape(value)}"]`;
      }
      const classes = [...node.classList].filter((c) => !madeUp(c)).slice(0, 2);
      return window.CSS.escape(node.localName) + classes.map((c) => "." + window.CSS.escape(c)).join("");
    };
    let tail = "";
    for (let node = el; node; node = node.parentElement) {
      let step = own(node);
      if (unique(step + tail)) return step + tail;
      const twins = node.parentNode ? [...node.parentNode.children].filter((c) => c.localName === node.localName) : [];
      if (twins.length > 1) {
        if (step.startsWith("#")) step = window.CSS.escape(node.localName);
        step += `:nth-of-type(${twins.indexOf(node) + 1})`;
        if (unique(step + tail)) return step + tail;
      }
      tail = " > " + step + tail;
    }
    return tail.slice(3);
  }

  function selectorFor(el) {
    const parts = [];
    for (let node = el; node; ) {
      const scopeNode = node.getRootNode();
      parts.unshift(selectorIn(node, scopeNode));
      node = scopeNode instanceof ShadowRoot ? scopeNode.host : null;
    }
    return parts.join(" >>> ");
  }

  function find(selector) {
    try {
      let scopeNode = document;
      let el = null;
      for (const part of selector.split(" >>> ")) {
        el = scopeNode?.querySelector(part);
        scopeNode = el?.shadowRoot;
      }
      return el || null;
    } catch {
      return null;
    }
  }

  const EDITABLE = '[contenteditable]:not([contenteditable="false" i])';

  // HTML without anything typed into fields, secrets, scripts or very long attributes.
  function htmlOf(el) {
    const big = el.getElementsByTagName("*").length > 60;
    const copy = document.implementation.createHTMLDocument("").importNode(el, !big);
    copy.querySelectorAll("script, style, noscript").forEach((n) => n.remove());
    if (el.isContentEditable) copy.textContent = "";
    for (const node of [copy, ...copy.querySelectorAll("*")]) {
      if (node.localName === "textarea" || node.matches(EDITABLE)) node.textContent = "";
      const fixedValue = /^(button|option|li|meter|progress|data)$/.test(node.localName) || /^(submit|button|reset)$/i.test(node.getAttribute("type"));
      if (!fixedValue) node.removeAttribute("value");
      for (const { name, value } of [...node.attributes]) {
        if (/token|nonce|csrf|secret|passw/i.test(name) || (name === "content" && node.localName === "meta")) node.removeAttribute(name);
        else if (value.length > 160) node.setAttribute(name, core.redact(value).slice(0, 160) + "…");
      }
    }
    const full = core.redact(copy.outerHTML.replace(/\s+/g, " "));
    if (!big && full.length <= 700) return full;
    copy.textContent = "…";
    return core.redact(copy.outerHTML.replace(/\s+/g, " ")).slice(0, 700);
  }

  function describe(el) {
    const rect = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    const typed = el.isContentEditable || /^(textarea|select)$/.test(el.localName) || el.querySelector(EDITABLE);
    return {
      selector: selectorFor(el),
      tag: el.localName,
      text: typed ? "" : core.squash(core.redact(el.innerText ?? el.textContent), 100),
      html: htmlOf(el),
      size: [Math.round(rect.width), Math.round(rect.height)],
      styles: [
        `font ${s.fontSize}/${s.lineHeight} weight ${s.fontWeight}`,
        `color ${s.color}`,
        `background ${s.backgroundColor}`,
        `padding ${s.padding}`,
        `margin ${s.margin}`,
        `radius ${s.borderRadius}`,
        `display ${s.display}`,
      ].join("; "),
    };
  }

  const label = (el) => {
    const r = el.getBoundingClientRect();
    return `${el.localName}  ${Math.round(r.width)}×${Math.round(r.height)}`;
  };

  function elementAt(x, y) {
    let el = document.elementsFromPoint(x, y).find((n) => n !== host);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el || inner === host) break;
      el = inner;
    }
    return el || null;
  }

  // ---------- saved comments ----------

  const site = () => core.siteOf(location.href);
  const page = () => core.pageOf(location.href);
  const inScope = () => comments.filter((c) => scope === "site" || c.page === page());

  async function load() {
    const all = await chrome.storage.local.get(null);
    comments = Object.entries(all)
      .filter(([k, c]) => k.startsWith(PREFIX) && c.site === site())
      .map(([, c]) => c)
      .sort((a, b) => a.n - b.n);
    if (isOpen) render();
  }

  // Runs a change to storage. Says so if it could not be saved.
  async function store(change) {
    try {
      if (!alive()) throw new Error("updated");
      await change();
      await load();
      return true;
    } catch (error) {
      toast(
        alive()
          ? `Not saved: ${error.message}`
          : "UI Tagger was updated. Reload this page to keep commenting (copy any text you were typing first)."
      );
      return false;
    }
  }

  const put = (comment) => store(() => chrome.storage.local.set({ [PREFIX + comment.id]: comment }));
  const drop = (list) => store(() => chrome.storage.local.remove(list.map((c) => PREFIX + c.id)));

  const onStored = (changes, area) => {
    if (area === "local" && Object.keys(changes).some((k) => k.startsWith(PREFIX))) load();
  };

  // ---------- drawing ----------

  function render() {
    const list = inScope();
    const open = list.filter((c) => !c.done);
    const btn = (act, text, props = {}) => h("button", { type: "button", "data-act": act, ...props }, text);

    const header = h(
      "header",
      { "data-drag": true },
      h("b", {}, collapsed ? `UI Tagger (${open.length})` : "UI Tagger"),
      btn("collapse", collapsed ? "▴" : "▾", { class: "plain", "aria-label": collapsed ? "Expand" : "Minimise", title: collapsed ? "Expand" : "Minimise" }),
      btn("close", "✕", { class: "plain", "aria-label": "Close", title: "Close (comments are kept)" })
    );
    const parts = [header];
    if (!collapsed) {
      parts.push(
        h(
          "div",
          { class: "row" },
          btn("pick", picking ? "Stop picking" : "Pick element", { "aria-pressed": String(picking) }),
          btn("whole", "Whole page note")
        ),
        h(
          "div",
          { class: "row", role: "radiogroup", "aria-label": "Show comments from" },
          ...[["page", "This page"], ["site", "Whole site"]].map(([id, text]) =>
            btn("scope", `${text} (${comments.filter((c) => !c.done && (id === "site" || c.page === page())).length})`, {
              "data-id": id,
              role: "radio",
              "aria-checked": String(scope === id),
            })
          )
        )
      );
      if (list.length) {
        parts.push(
          h(
            "ul",
            {},
            ...list.map((c) =>
              h(
                "li",
                { class: c.done ? "done" : undefined },
                h("span", { class: "n" }, String(c.n)),
                h(
                  "div",
                  { class: "body" },
                  h("div", { class: "note" }, c.note),
                  h("small", {}, `${c.kind} · ${where(c)}`),
                  h(
                    "div",
                    { class: "acts" },
                    c.page === page() && c.el ? btn("show", "Show", { class: "plain", "data-id": c.id }) : null,
                    btn("edit", "Edit", { class: "plain", "data-id": c.id }),
                    btn("done", c.done ? "Reopen" : "Done", { class: "plain", "data-id": c.id }),
                    btn("delete", "Delete", { class: "plain", "data-id": c.id })
                  )
                )
              )
            )
          )
        );
      } else {
        parts.push(h("div", { class: "empty" }, "No comments yet. Click Pick element, then click whatever should change."));
      }
      parts.push(
        h(
          "footer",
          {},
          btn("copy", open.length ? `Copy ${open.length} for Claude` : "Copy for Claude", { class: "main grow", disabled: !open.length }),
          btn("clear", confirming ? `Delete ${list.length}?` : "Delete all", { class: confirming ? "danger" : undefined, disabled: !list.length })
        )
      );
    }
    const scrolled = ui.panel.querySelector("ul")?.scrollTop || 0;
    ui.panel.replaceChildren(...parts);
    const newList = ui.panel.querySelector("ul");
    if (newList) newList.scrollTop = scrolled;

    const here = comments.filter((c) => c.page === page() && c.el);
    ui.pins.replaceChildren(
      ...here.map((c) => btn("edit", c.done ? "✓" : String(c.n), { class: c.done ? "pin done" : "pin", "data-id": c.id, "aria-label": `Comment ${c.n}`, title: c.note, hidden: true }))
    );
    keepInside(ui.panel);
  }

  function where(c) {
    if (c.page !== page()) return c.page.replace(c.site, "") || "/";
    if (!c.el) return "whole page";
    return found.get(c.id) === null ? `${c.el.tag} (not on the page right now)` : c.el.text || c.el.tag;
  }

  function renderEditor() {
    const { el, comment, kind, narrower } = editing;
    ui.what.textContent = el ? label(el) : comment?.el ? comment.el.selector : "Whole page";
    ui.wider.hidden = !el || !parentOf(el);
    ui.narrower.hidden = !narrower.length;
    ui.kinds.replaceChildren(
      ...core.KINDS.map((k) => h("button", { type: "button", role: "radio", "data-act": "kind", "data-id": k, "aria-checked": String(k === kind) }, k))
    );
    ui.save.textContent = comment ? "Save" : "Add";
  }

  function placeEditor() {
    const box = ui.editor.getBoundingClientRect();
    const r = editing.el?.getBoundingClientRect();
    let left = (innerWidth - box.width) / 2;
    let top = (innerHeight - box.height) / 3;
    if (r) {
      left = r.left;
      top = r.bottom + 10;
      if (top + box.height > innerHeight - 8) top = r.top - box.height - 10;
    }
    ui.editor.style.left = Math.max(8, Math.min(left, innerWidth - box.width - 8)) + "px";
    ui.editor.style.top = Math.max(8, Math.min(top, innerHeight - box.height - 8)) + "px";
  }

  function keepInside(box) {
    if (!box.style.left) return;
    const r = box.getBoundingClientRect();
    box.style.left = Math.max(0, Math.min(r.left, innerWidth - r.width)) + "px";
    box.style.top = Math.max(0, Math.min(r.top, innerHeight - 44)) + "px";
  }

  function drawBox() {
    const el = editing ? editing.el : picking ? hovered : null;
    ui.box.hidden = !el?.isConnected;
    if (ui.box.hidden) return;
    const r = el.getBoundingClientRect();
    ui.box.className = "box" + (editing ? " fixed" : "") + (r.top < 24 ? " low" : "");
    Object.assign(ui.box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    ui.boxLabel.textContent = label(el);
  }

  function drawPins() {
    const stacked = new Map();
    for (const pin of ui.pins.children) {
      const el = found.get(pin.dataset.id);
      const r = el?.isConnected ? el.getBoundingClientRect() : null;
      pin.hidden = !r || !(r.width || r.height);
      if (pin.hidden) continue;
      const nth = stacked.get(el) || 0;
      stacked.set(el, nth + 1);
      // Stay readable when the element touches the edge, but leave the screen with it.
      const gone = r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth;
      pin.style.left = (gone ? r.left : Math.max(2, Math.min(r.left - 10 + nth * 26, innerWidth - 28))) + "px";
      pin.style.top = (gone ? r.top - 40 : Math.max(2, r.top - 12)) + "px";
    }
  }

  function drawShields() {
    const wanted = picking ? frames : [];
    while (ui.shields.children.length > wanted.length) ui.shields.lastChild.remove();
    while (ui.shields.children.length < wanted.length) ui.shields.append(h("div", { class: "shield" }));
    wanted.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      Object.assign(ui.shields.children[i].style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    });
  }

  function draw() {
    drawShields();
    drawBox();
    drawPins();
    frame = requestAnimationFrame(draw);
  }

  // Slower upkeep: page changes, elements coming and going, dialogs.
  function tick() {
    if (!alive()) return retire();
    frames = picking ? [...document.querySelectorAll("iframe, embed, object")] : [];
    if (location.href !== href) {
      const before = href && core.pageOf(href);
      href = location.href;
      if (before !== page()) {
        found.clear();
        hovered = null;
        render();
      }
    }
    let changed = false;
    for (const c of comments) {
      if (c.page !== page() || !c.el) continue;
      const was = found.get(c.id);
      if (was?.isConnected) continue;
      const now = find(c.el.selector);
      found.set(c.id, now);
      if (was === undefined || Boolean(was) !== Boolean(now)) changed = true;
    }
    if (changed) render();

    // A modal dialog blocks everything outside it, so move in while one is open.
    const home = [...document.querySelectorAll("dialog:modal")].pop() || document.documentElement;
    if (host.parentNode !== home) {
      const typing = root.activeElement === ui.text;
      home.append(host);
      if (typing) ui.text.focus({ preventScroll: true });
    }
    if (!host.matches(":popover-open")) host.showPopover();
  }

  // The extension was updated or removed, so this copy can't save any more. It steps aside
  // for the new one, but first leaves time to rescue a draft.
  function retire() {
    if (!ui.panel.hidden) {
      picking = false;
      ui.panel.hidden = ui.pins.hidden = true;
      if (dirty()) rescue(ui.text.value);
      closeEditor();
      toast("UI Tagger was updated. Click its icon to start again.");
    }
    if (ui.toast.hidden && ui.rescue.hidden) close();
  }

  // Keeps text that could not be saved on screen until it is dismissed.
  function rescue(note) {
    ui.unsaved.value += (ui.unsaved.value ? "\n\n" : "") + note;
    ui.rescue.hidden = false;
    if (editing) return; // don't take the cursor from a comment being typed
    ui.unsaved.focus();
    ui.unsaved.select();
  }

  function toast(text, copyText) {
    clearTimeout(toastTimer);
    ui.toast.replaceChildren(text);
    if (copyText) {
      const area = h("textarea", { readonly: true, "aria-label": "Text to copy" });
      area.value = copyText;
      ui.toast.append(area);
    }
    ui.toast.hidden = false;
    if (copyText) {
      ui.toast.querySelector("textarea").focus();
      ui.toast.querySelector("textarea").select();
    }
    toastTimer = setTimeout(() => (ui.toast.hidden = true), copyText ? 60000 : 4000);
  }

  // ---------- actions ----------

  function edit(target) {
    if (dirty()) commit(); // only Cancel, Esc and Delete throw a draft away
    if (target.comment) target.comment = comments.find((c) => c.id === target.comment.id) || target.comment;
    editing = { narrower: [], kind: core.KINDS[0], page: page(), url: core.cleanUrl(location.href), title: document.title, ...target };
    // Described now, because the page may redraw the element while the comment is typed.
    if (target.el && !target.comment) editing.desc = describe(target.el);
    ui.text.value = target.comment?.note || "";
    ui.editor.hidden = false;
    renderEditor();
    placeEditor();
    ui.text.focus({ preventScroll: true });
  }

  function closeEditor() {
    editing = null;
    ui.editor.hidden = true;
    ui.text.value = "";
  }

  // Something typed or changed that isn't stored yet.
  const dirty = () => {
    const note = ui.text.value.trim();
    const old = editing?.comment;
    return Boolean(editing && note && (!old || note !== old.note || editing.kind !== old.kind || editing.moved));
  };

  // Takes the draft out of the editor and stores it. Everything up to the write happens
  // at once, so a double click can't add it twice and it still works as the page unloads.
  async function commit() {
    const { comment: old, el, desc, kind, moved, ...where } = editing;
    const note = ui.text.value.trim();
    let current = old && (comments.find((c) => c.id === old.id) || old);
    if (current && current.note !== old.note && current.note !== note) {
      current = null; // reworded in another tab meanwhile: keep both
      toast("This comment was changed in another tab, so yours was added as a new one.");
    }
    const comment = {
      ...(current || {
        id: crypto.randomUUID(),
        n: core.nextNumber(comments),
        site: site(),
        page: old?.page || where.page,
        url: old?.url || where.url,
        title: old?.title || where.title,
        created: Date.now(),
        done: false,
        viewport: [innerWidth, innerHeight],
        el: old?.el || null,
      }),
      kind,
      note,
    };
    if (desc && (!old || moved)) comment.el = desc;
    if (el) found.set(comment.id, el);
    comments = [...comments.filter((c) => c.id !== comment.id), comment].sort((x, y) => x.n - y.n);
    closeEditor();
    if (await put(comment)) return;
    if (!isOpen && alive()) open();
    rescue(note);
    if (alive()) await load().catch(() => {});
  }

  function save() {
    if (ui.text.value.trim()) return dirty() ? commit() : closeEditor();
    toast("Type what should change first.");
    ui.text.focus();
  }

  function resize(wider) {
    const next = wider ? parentOf(editing.el) : editing.narrower.pop();
    if (!next) return;
    if (wider) editing.narrower.push(editing.el);
    editing.el = next;
    editing.moved = true;
    editing.desc = describe(next);
    renderEditor();
    ui.text.focus({ preventScroll: true });
  }

  async function copy() {
    const text = core.buildPrompt(inScope());
    const count = inScope().filter((c) => !c.done).length;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // Pages on plain http have no clipboard API.
      const area = h("textarea");
      area.value = text;
      root.append(area);
      area.select();
      ok = document.execCommand("copy");
      area.remove();
    }
    if (ok) toast(`Copied ${count} comment${count > 1 ? "s" : ""}. Paste into Claude.`);
    else toast("The browser blocked copying. Press Ctrl+C to copy this:", text);
  }

  async function act(name, id) {
    const comment = comments.find((c) => c.id === id);
    if (name !== "clear" && confirming) {
      clearTimeout(confirming);
      confirming = 0;
      render();
    }
    switch (name) {
      case "close": return close();
      case "collapse": collapsed = !collapsed; return render();
      case "pick": picking = !picking; hovered = null; tick(); return render();
      case "scope": scope = id; return render();
      case "whole": return edit({ el: null });
      case "wider": return resize(true);
      case "narrower": return resize(false);
      case "kind": editing.kind = id; renderEditor(); return ui.text.focus();
      case "save": return save();
      case "cancel": return closeEditor();
      case "dismiss": ui.unsaved.value = ""; ui.rescue.hidden = true; return;
      case "copy": return copy();
      case "show": {
        const el = found.get(id);
        if (!el?.isConnected) return toast("That element isn't on the page right now.");
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        return el.animate?.([{ outline: "4px solid #ffb300" }, { outline: "4px solid #ffb30000" }], { duration: 1600 });
      }
      case "edit": return comment && edit({ comment, kind: comment.kind, el: comment.page === page() ? found.get(id) || null : null });
      case "done":
        if (comment) await put({ ...comment, done: !comment.done });
        if (editing) ui.text.focus({ preventScroll: true });
        return;
      case "delete":
        if (editing?.comment?.id === id) closeEditor();
        return comment && drop([comment]);
      case "clear":
        if (confirming) {
          clearTimeout(confirming);
          confirming = 0;
          if (inScope().some((c) => c.id === editing?.comment?.id)) closeEditor();
          return drop(inScope());
        }
        confirming = setTimeout(() => { confirming = 0; if (isOpen) render(); }, 4000);
        return render();
    }
  }

  // ---------- events ----------

  const swallow = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  const onOurs = (e) => e.target === host && !root.elementFromPoint(e.clientX, e.clientY)?.classList.contains("shield");

  function onPointer(e) {
    const ours = onOurs(e);
    if (ours) {
      e.stopImmediatePropagation(); // the browser still does its own part: focus, caret, scrolling
      const at = root.elementFromPoint(e.clientX, e.clientY);
      if (e.type === "pointerdown") {
        downOnHost = true;
        if (at?.closest("[data-drag]") && !at.closest("button")) {
          const box = at.closest("section");
          const r = box.getBoundingClientRect();
          drag = { box, x: e.clientX - r.left, y: e.clientY - r.top };
          Object.assign(box.style, { left: r.left + "px", top: r.top + "px", right: "auto", bottom: "auto" });
        }
      }
    }
    if (e.type === "pointermove") {
      if (drag) {
        drag.box.style.left = e.clientX - drag.x + "px";
        drag.box.style.top = e.clientY - drag.y + "px";
        keepInside(drag.box);
      } else if (picking) {
        hovered = ours ? null : elementAt(e.clientX, e.clientY);
      }
      return; // the page still sees moves, so hover menus keep working
    }
    if (e.type === "pointerup" || e.type === "pointercancel") drag = null;
    if (ours) return;
    if (e.type === "pointerdown") downOnHost = false;
    if (!picking) return;
    swallow(e);
    // Picked on press, because a disabled button never sends a click.
    if (e.type === "pointerdown" && e.button === 0) {
      const el = elementAt(e.clientX, e.clientY);
      if (el) edit({ el }); // clicking the next thing keeps what was already typed
    }
  }

  function onClick(e) {
    if (e.target !== host || (e.detail && !onOurs(e))) {
      if (picking) swallow(e);
      return;
    }
    e.stopImmediatePropagation();
    if (e.type !== "click") return;
    // detail is 0 for keyboard clicks. A press that began on the page is not a click on us,
    // even if the editor has just opened under the mouse.
    const byKeyboard = e.detail === 0;
    if (!byKeyboard && !downOnHost) return;
    const at = byKeyboard ? root.activeElement : root.elementFromPoint(e.clientX, e.clientY);
    const button = at?.closest("[data-act]");
    if (button && !button.disabled) act(button.dataset.act, button.dataset.id);
  }

  function onKey(e) {
    if (e.type === "keydown" && e.key === "Escape" && !e.isComposing && (editing || picking)) {
      swallow(e);
      if (editing) closeEditor();
      else act("pick");
      return;
    }
    if (e.target !== host) return;
    e.stopImmediatePropagation();
    if (e.type === "keydown" && e.key === "Enter" && !e.shiftKey && !e.isComposing && root.activeElement === ui.text) {
      e.preventDefault();
      if (!e.repeat) save();
    }
  }

  // Stops dialogs on the page from pulling focus back out of our text box.
  function onFocus(e) {
    if (e.target === host || e.relatedTarget === host) e.stopImmediatePropagation();
  }

  const LISTENERS = [
    [["pointerdown", "pointerup", "pointermove", "pointercancel"], onPointer],
    [["mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend"], onClick],
    [["keydown", "keyup", "keypress"], onKey],
    [["focusin", "focusout", "focus", "blur"], onFocus],
    [["pagehide"], () => dirty() && commit()],
    [["copy", "cut", "paste"], (e) => e.target === host && e.stopImmediatePropagation()],
  ];
  const listen = (method) => {
    for (const [types, fn] of LISTENERS) for (const type of types) window[method](type, fn, { capture: true, passive: false });
  };

  // ---------- open and close ----------

  function build() {
    host = document.createElement("ui-tagger");
    host.setAttribute("popover", "manual"); // top layer, above any z-index
    for (const [name, value] of Object.entries({
      all: "initial", display: "block", position: "fixed", inset: "0 auto auto 0", width: "0", height: "0",
      margin: "0", padding: "0", border: "0", overflow: "visible", background: "none", "z-index": "2147483647",
    })) host.style.setProperty(name, value, "important");
    root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];

    ui = {};
    ui.box = h("div", { class: "box", hidden: true }, (ui.boxLabel = h("span")));
    ui.pins = h("div");
    ui.shields = h("div");
    ui.panel = h("section", { class: "panel", role: "region", "aria-label": "UI Tagger" });
    Object.assign(ui.panel.style, { right: "16px", bottom: "16px" });
    ui.what = h("span", { class: "hint" });
    ui.wider = h("button", { type: "button", class: "plain", "data-act": "wider", title: "Select the element around this one" }, "Wider");
    ui.narrower = h("button", { type: "button", class: "plain", "data-act": "narrower", title: "Go back to the smaller element" }, "Narrower");
    ui.kinds = h("div", { class: "kinds", role: "radiogroup", "aria-label": "Type" });
    ui.text = h("textarea", { placeholder: "What should change?", "aria-label": "Comment" });
    ui.save = h("button", { type: "button", class: "main", "data-act": "save" });
    ui.editor = h(
      "section",
      { class: "editor", role: "dialog", "aria-label": "Comment", hidden: true },
      h("div", { class: "what", "data-drag": true }, ui.what, ui.narrower, ui.wider),
      ui.kinds,
      ui.text,
      h("div", { class: "end" }, h("span", { class: "hint" }, "Enter to save, Esc to cancel"), h("button", { type: "button", "data-act": "cancel" }, "Cancel"), ui.save)
    );
    ui.toast = h("div", { class: "toast", role: "status", hidden: true });
    ui.unsaved = h("textarea", { readonly: true, "aria-label": "Text that was not saved" });
    ui.rescue = h(
      "section",
      { class: "editor rescue", role: "alertdialog", "aria-label": "Not saved", hidden: true },
      h("div", { class: "what", "data-drag": true }, "This could not be saved. Press Ctrl+C to copy it."),
      ui.unsaved,
      h("div", { class: "end" }, h("span", { class: "hint" }), h("button", { type: "button", "data-act": "dismiss" }, "Dismiss"))
    );
    root.append(ui.shields, ui.box, ui.pins, ui.panel, ui.editor, ui.rescue, ui.toast);
  }

  function open(startPicking = false) {
    if (isOpen) return true;
    if (!host) build();
    isOpen = true;
    picking = startPicking;
    href = location.href;
    listen("addEventListener");
    chrome.storage.onChanged.addListener(onStored);
    render();
    tick();
    timer = setInterval(tick, 250);
    draw();
    load();
    return true;
  }

  function close() {
    if (!isOpen) return false;
    if (dirty()) {
      if (!alive()) {
        retire();
        return true;
      }
      commit();
    }
    isOpen = picking = false;
    closeEditor();
    listen("removeEventListener");
    clearInterval(timer);
    cancelAnimationFrame(frame);
    host.remove();
    if (alive()) {
      chrome.storage.onChanged.removeListener(onStored);
      chrome.runtime.sendMessage("closed").catch(() => {});
    }
    return false;
  }

  globalThis.uiTagger = {
    alive,
    open: () => open(),
    close,
    toggle: () => (isOpen ? close() : open(true)),
    // Only this extension's own scripts can see this object; the tests use it.
    get root() { return root; },
  };
})();
