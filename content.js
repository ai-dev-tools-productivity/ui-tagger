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
  const MODE = "mode:"; // the last used mode of each site

  const CSS = `
    :host { all: initial; color-scheme: dark; }
    * { box-sizing: border-box; font: 13px/1.45 system-ui, "Segoe UI", sans-serif; letter-spacing: 0; }
    [hidden] { display: none !important; }
    .box, .pin, .panel, .editor, .toast { position: fixed; pointer-events: auto; }
    .shield { position: fixed; pointer-events: auto; }
    .box { pointer-events: none; border: 2px solid #3d63ff; background: #3d63ff22; border-radius: 3px; }
    .mark { position: fixed; pointer-events: none; background: #ffb30055; border-bottom: 2px solid #ffb300; }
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
  let mode = "ui"; // "ui" picks elements, "content" picks text
  let press = null; // the selection being made in Content mode: { x, y, from, range, moved, times }
  let lastPress = { at: 0 };
  let lastSearch = 0;
  let collapsed = false;
  let scope = "page";
  let comments = []; // every comment on this site
  let editing = null; // { comment?, mode, el, sel?, desc, narrower[], kind, page, url, title }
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

  // ---------- picking text ----------

  const FIELD = /^(input|textarea|select|option)$/;
  const PICTURE = /^(img|picture|svg|video|canvas)$/;
  const bare = (text) => text.replace(/[\s\u200b\ufeff]+/g, "").toLowerCase();

  // The paragraph, list item, cell or heading around a node.
  function blockOf(node) {
    let el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (el?.closest("svg")) el = el.closest("svg");
    if (el && PICTURE.test(el.localName)) return el;
    while (el && parentOf(el) && !/^t[dh]$/.test(el.localName) && (/^(inline|contents|ruby)/.test(getComputedStyle(el).display) || !bare(el.textContent))) el = parentOf(el);
    return el;
  }

  // The headings above an element, like "Setup > Install". Menus and side bars don't count.
  function sectionOf(el) {
    const ASIDE = "nav, aside, footer, [role=navigation], [role=complementary]";
    const path = [];
    for (const head of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
      if (!(head.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || head.contains(el)) continue;
      const aside = head.closest(ASIDE);
      if (aside && !aside.contains(el)) continue;
      const level = Number(head.localName[1]);
      const text = core.squash(head.innerText ?? head.textContent, 100);
      if (!text) continue;
      while (path.length && path.at(-1).level >= level) path.pop();
      path.push({ level, text });
    }
    return path.map((p) => p.text).join(" > ");
  }

  const cut = (text, max) => (text.length > max ? text.slice(0, max) + "… (cut)" : text);

  // The text of a range as it looks on the page, with its line breaks. Only a selection can tell.
  function textOf(range) {
    const chosen = getSelection();
    chosen.removeAllRanges();
    chosen.addRange(range);
    const text = chosen.toString();
    chosen.removeAllRanges();
    return (text.trim() ? text : range.toString()).replace(/^\s*\n|\s+$/g, "").replace(/\r/g, "");
  }

  function rangeOver(first, last) {
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(last, last.childNodes.length);
    return range;
  }

  // The passage around the selected words, and which one is meant if they appear in it more than once.
  function around(sel, el) {
    const all = rangeOver(el, sel.last);
    const passage = textOf(all);
    if (bare(passage) === bare(sel.text)) return {};
    all.setEnd(sel.range.startContainer, sel.range.startOffset);
    const near = all.collapsed ? 0 : textOf(all).length;
    let at = -1;
    for (let i = passage.indexOf(sel.text); i >= 0; i = passage.indexOf(sel.text, i + 1)) {
      if (at < 0 || Math.abs(i - near) < Math.abs(at - near)) at = i;
    }
    if (at < 0) return { passage: cut(passage, 2000) };
    const from = at > 1000 ? at - 800 : 0;
    const end = at + sel.text.length;
    const to = passage.length - end > 1000 ? end + 800 : passage.length;
    const part = passage.slice(from, to);
    const out = { passage: (from ? "… " : "") + part + (to < passage.length ? " …" : "") };
    const starts = [];
    for (let i = part.indexOf(sel.text); i >= 0; i = part.indexOf(sel.text, i + sel.text.length)) starts.push(i);
    if (starts.length > 1) out.which = [starts.filter((i) => i <= at - from).length, starts.length];
    // Repeating a very long text just to add a few words helps nobody.
    return sel.text.length > 4000 ? {} : out;
  }

  // sel is the selected part, starting in el, or nothing for all of el.
  function describeText(el, sel) {
    const own = { selector: selectorFor(el), tag: el.localName, section: sectionOf(el) };
    if (PICTURE.test(el.localName)) {
      const name = el.getAttribute("alt") || el.getAttribute("aria-label") || (el.currentSrc || "").split(/[?#]/)[0].split("/").pop().slice(0, 80);
      const text = `[picture${name ? ": " + name : ""}]`;
      return { ...own, text, quote: text };
    }
    const text = sel ? sel.text : (el.innerText ?? el.textContent).trim();
    if (!text) return { ...own, text: "[empty]", quote: "[empty]", passage: el.parentElement?.innerText.trim() };
    const out = { ...own, text: core.squash(text, 100), quote: cut(text, 20000), ...(sel ? around(sel, el) : {}) };
    // How to recognise it later: the words, and the start of the block they are in.
    const words = bare(sel ? sel.head : text).slice(0, 6000);
    if (words && bare(el.textContent).includes(words)) Object.assign(out, { probe: words, home: bare(el.textContent).slice(0, 6000) });
    return out;
  }

  // ---------- selecting ----------
  // Done here and not by the browser, which would drag links instead, move the cursor in
  // editors, and refuse text that a page marks as not selectable.

  function caretAt(x, y) {
    const at = document.caretRangeFromPoint(Math.max(0, Math.min(x, innerWidth - 1)), Math.max(0, Math.min(y, innerHeight - 1)));
    return at && at.startContainer !== host && !host.contains(at.startContainer) ? at : null;
  }

  function stretch(x, y) {
    const to = caretAt(x, y);
    // Over an embedded frame the browser would answer with the end of the page.
    if (!to || !press.from || /^(iframe|embed|object)$/.test(elementAt(x, y)?.localName)) return;
    const { startContainer: a, startOffset: i } = press.from;
    const range = document.createRange();
    range.setStart(a, i);
    range.setEnd(to.startContainer, to.startOffset);
    if (range.collapsed) {
      range.setStart(to.startContainer, to.startOffset);
      range.setEnd(a, i);
    }
    press.range = range;
  }

  function wordAt(x, y) {
    const at = caretAt(x, y);
    if (at?.startContainer.nodeType !== Node.TEXT_NODE) return null;
    const { data } = at.startContainer;
    const part = (i) => /[\p{L}\p{M}\p{N}_'’-]/u.test(data[i] || "");
    let from = at.startOffset;
    let to = from;
    while (part(from - 1)) from--;
    while (part(to)) to++;
    at.setStart(at.startContainer, from);
    at.setEnd(at.startContainer, to);
    return at;
  }

  // Trims a range to the text in it, and finds the blocks where that starts and ends.
  function pickRange(range) {
    if (!range || range.collapsed) return null;
    const top = range.commonAncestorContainer;
    const nodes = [];
    const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    for (let n = top.nodeType === Node.TEXT_NODE ? top : walk.nextNode(); n; n = walk.nextNode()) {
      if (!range.intersectsNode(n)) continue;
      const from = n === range.startContainer ? range.startOffset : 0;
      const to = n === range.endContainer ? range.endOffset : n.length;
      if (bare(n.data.slice(from, to)) && n.parentElement?.checkVisibility()) nodes.push({ n, from, to });
      if (n === top) break;
    }
    if (!nodes.length) return null;
    const [first, end] = [nodes[0], nodes.at(-1)];
    range.setStart(first.n, first.from);
    range.setEnd(end.n, end.to);
    const el = blockOf(first.n);
    const raw = textOf(range);
    const text = el?.closest("pre") ? raw : raw.trim(); // code keeps its first indent
    if (!text || !el) return null;
    const last = el.contains(end.n) ? el : blockOf(end.n);
    const head = nodes.filter(({ n }) => el.contains(n)).map(({ n, from, to }) => n.data.slice(from, to)).join("");
    return { el, sel: { text, range, last, head } };
  }

  function takeText({ x, y, moved, times, range }) {
    if (!isOpen || !picking || mode !== "content") return;
    const chosen = moved ? pickRange(range) : times === 2 ? pickRange(wordAt(x, y)) : null;
    if (chosen) return edit(chosen);
    if (moved) return toast("No text was selected. Click to take the whole paragraph.");
    const at = elementAt(x, y);
    if (!at) return;
    if (/^(iframe|embed|object)$/.test(at.localName)) return toast("UI Tagger can't read text inside an embedded frame.");
    const el = blockOf(at);
    if (el && el !== document.body && el !== document.documentElement) edit({ el });
    else toast("Click on some text, or drag over the words to change.");
  }

  // Scrolls while text is being selected near the top or bottom edge.
  function scrollEdge() {
    if (!press?.range) return;
    // Only when the mouse was moved towards the edge, not for a line that happens to be there.
    const { y, y0 } = press;
    const by = y < 24 && (y <= 0 || y < y0 - 24) ? -14 : y > innerHeight - 24 && (y >= innerHeight - 1 || y > y0 + 24) ? 14 : 0;
    if (!by) return;
    let box = press.from.startContainer.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    (box || document.scrollingElement).scrollBy({ top: by, behavior: "instant" });
    stretch(press.x, press.y);
  }

  const holds = (c, el) => bare(el.textContent).includes(c.el.probe);

  // The element of a saved comment. If its block moved, it is searched for; if the text was
  // reworded, it is gone. A few words alone are too easy to find in the wrong place.
  function locate(c, search) {
    const el = find(c.el.selector);
    if (!c.el.probe) return el;
    if (el && bare(el.textContent).slice(0, 6000) === c.el.home) return el;
    const all = search();
    if (!all) return undefined; // too soon to search again
    const same = all.find((b) => b.text.slice(0, 6000) === c.el.home);
    if (same) return same.el;
    if (el && holds(c, el)) return el;
    return (c.el.probe.length >= 25 && all.find((b) => b.text.includes(c.el.probe))?.el) || null;
  }

  const readBlocks = () =>
    [...document.querySelectorAll("p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, pre, dt, dd, figcaption, caption")]
      .map((el) => ({ el, text: bare(el.textContent) }))
      .sort((a, b) => a.text.length - b.text.length);

  const KIND_OF_BLOCK = { p: "Paragraph", li: "List item", td: "Table cell", th: "Table cell", tr: "Table row", table: "Table", ul: "List", ol: "List", pre: "Code", blockquote: "Quote", img: "Picture", svg: "Picture" };
  const textLabel = (el) => KIND_OF_BLOCK[el.localName] || (/^h[1-6]$/.test(el.localName) ? "Heading" : "Text");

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
          { class: "row", role: "radiogroup", "aria-label": "Comment on" },
          ...[["ui", "UI", "Comment on how the page looks and works"], ["content", "Content", "Comment on the text of the page"]].map(([id, text, title]) =>
            btn("mode", text, { "data-id": id, role: "radio", "aria-checked": String(mode === id), title })
          )
        ),
        h(
          "div",
          { class: "row" },
          btn("pick", mode === "ui" ? (picking ? "Stop picking" : "Pick element") : picking ? "Stop selecting" : "Select text", { "aria-pressed": String(picking) }),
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
        parts.push(h("div", { class: "empty" }, mode === "ui" ? "No comments yet. Click Pick element, then click whatever should change." : "No comments yet. Click Select text, then drag over the words to change, or click a paragraph to take all of it."));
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
      ...here.map((c) => btn("edit", c.done ? "✓" : String(c.n), { class: c.done ? "pin done" : "pin", "data-id": c.id, "data-beside": c.mode === "content", "aria-label": `Comment ${c.n}`, title: c.note, hidden: true }))
    );
    keepInside(ui.panel);
  }

  function where(c) {
    if (c.page !== page()) return c.page.replace(c.site, "") || "/";
    if (!c.el) return "whole page";
    return found.get(c.id) === null ? (c.mode === "content" ? `${c.el.text} (this text isn't on the page now)` : `${c.el.tag} (not on the page right now)`) : c.el.text || c.el.tag;
  }

  function renderEditor() {
    const { el, sel, comment, kind, narrower } = editing;
    const text = editing.mode === "content";
    const about = editing.desc || comment?.el;
    ui.what.textContent = !about ? "Whole page" : text ? about.text : el ? label(el) : about.selector;
    ui.wider.hidden = !el || (!sel && !parentOf(el)) || (text && Boolean(comment));
    ui.narrower.hidden = !narrower.length;
    ui.kinds.replaceChildren(
      ...(text ? core.TEXT_KINDS : core.KINDS).map((k) => h("button", { type: "button", role: "radio", "data-act": "kind", "data-id": k, "aria-checked": String(k === kind) }, k))
    );
    ui.save.textContent = comment ? "Save" : "Add";
  }

  function placeEditor() {
    const box = ui.editor.getBoundingClientRect();
    // Below the whole paragraph, so it can still be read, unless that is far from the words.
    let r = editing.el?.getBoundingClientRect();
    if (editing.sel && r.height > 240) r = editing.sel.range.getBoundingClientRect();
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

  // One strip per line of the selected text.
  function drawMarks() {
    const rects = [...((press ? press.range : editing?.sel?.range)?.getClientRects() || [])].slice(0, 400);
    while (ui.marks.children.length > rects.length) ui.marks.lastChild.remove();
    while (ui.marks.children.length < rects.length) ui.marks.append(h("div", { class: "mark" }));
    rects.forEach((r, i) => Object.assign(ui.marks.children[i].style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" }));
  }

  function drawBox() {
    const el = editing ? (editing.sel ? null : editing.el) : picking && !press ? hovered : null;
    ui.box.hidden = !el?.isConnected;
    if (ui.box.hidden) return;
    const r = el.getBoundingClientRect();
    ui.box.className = "box" + (editing ? " fixed" : "") + (r.top < 24 ? " low" : "");
    Object.assign(ui.box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    ui.boxLabel.textContent = (editing?.mode || mode) === "content" ? textLabel(el) : label(el);
  }

  function drawPins() {
    const taken = [];
    for (const pin of ui.pins.children) {
      const el = found.get(pin.dataset.id);
      const r = el?.isConnected ? el.getBoundingClientRect() : null;
      pin.hidden = !r || !(r.width || r.height);
      if (pin.hidden) continue;
      // Leave the screen with the element.
      if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) {
        pin.style.left = r.left + "px";
        pin.style.top = r.top - 40 + "px";
        continue;
      }
      // In the margin beside text, so its first words can still be selected. On the corner of
      // anything else, and where there is no margin.
      const beside = "beside" in pin.dataset && r.left > 34 && !el.closest("td, th");
      const step = beside ? -26 : 26;
      const start = Math.max(2, Math.min(beside ? r.left - 30 : r.left - 10, innerWidth - 28));
      let x = start;
      let y = Math.max(2, r.top - (beside ? 2 : "beside" in pin.dataset ? 18 : 12));
      while (taken.some((t) => Math.abs(t.x - x) < 25 && Math.abs(t.y - y) < 23)) {
        x += step;
        if (x < 2 || x > innerWidth - 28) {
          x = start;
          y += 24;
        }
      }
      taken.push({ x, y });
      pin.style.left = x + "px";
      pin.style.top = y + "px";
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
    scrollEdge();
    drawShields();
    drawBox();
    drawMarks();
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
        lastSearch = 0;
        hovered = null;
        render();
      }
    }
    let changed = false;
    // Reading the whole page is slow on long ones, so only now and then.
    let blocks = null;
    const maySearch = Date.now() - lastSearch > 3000;
    const search = () => {
      if (!blocks && maySearch) {
        blocks = readBlocks();
        lastSearch = Date.now();
      }
      return blocks;
    };
    for (const c of comments) {
      if (c.page !== page() || !c.el) continue;
      const was = found.get(c.id);
      if (was?.isConnected && (!c.el.probe || holds(c, was))) continue;
      const now = locate(c, search);
      if (now === undefined) continue;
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
    const as = target.comment ? target.comment.mode || "ui" : mode;
    editing = { mode: as, narrower: [], kind: (as === "content" ? core.TEXT_KINDS : core.KINDS)[0], page: page(), url: core.cleanUrl(location.href), title: document.title, ...target };
    // Described now, because the page may redraw the element while the comment is typed.
    if (target.el && !target.comment) editing.desc = as === "content" ? describeText(target.el, target.sel) : describe(target.el);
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
        mode: editing.mode,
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
    const { el, sel } = editing;
    // The first step from selected words is all of their paragraph, or what holds all of their paragraphs.
    const whole = sel && (sel.last === el ? el : blockOf(sel.range.commonAncestorContainer));
    const next = wider ? { el: whole || parentOf(el) } : editing.narrower.pop();
    if (!next?.el) return;
    if (wider) editing.narrower.push({ el, sel });
    editing.el = next.el;
    editing.sel = next.sel;
    editing.moved = true;
    editing.desc = editing.mode === "content" ? describeText(next.el, next.sel) : describe(next.el);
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
      case "mode":
        if (dirty()) commit();
        closeEditor();
        mode = id;
        hovered = press = null;
        chrome.storage.local.set({ [MODE + site()]: mode }).catch(() => {});
        return render();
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

  function finishPress() {
    const done = press;
    press = null;
    takeText(done);
  }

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
      if (press && !(e.buttons & 1)) return finishPress(); // let go outside the window
      if (press) {
        Object.assign(press, { x: e.clientX, y: e.clientY });
        press.moved ||= Math.hypot(e.clientX - press.x0, e.clientY - press.y0) > 5;
        // Over our own panel it stays as it was.
        if (press.moved && !ours) stretch(e.clientX, e.clientY);
      } else if (drag) {
        drag.box.style.left = e.clientX - drag.x + "px";
        drag.box.style.top = e.clientY - drag.y + "px";
        keepInside(drag.box);
      } else if (picking) {
        const at = ours ? null : elementAt(e.clientX, e.clientY);
        hovered = at && mode === "content" ? blockOf(at) : at;
        if (mode === "content" && hovered === document.body) hovered = null;
      }
      return; // the page still sees moves, so hover menus keep working
    }
    if (e.type === "pointerup" || e.type === "pointercancel") drag = null;
    if (press && e.type !== "pointerdown") {
      swallow(e);
      if (e.type === "pointerup") finishPress();
      else press = null;
      return;
    }
    if (ours) return;
    if (e.type === "pointerdown") downOnHost = false;
    if (!picking) return;
    if (mode === "content") {
      swallow(e);
      if (e.type !== "pointerdown" || e.button !== 0) return;
      const at = elementAt(e.clientX, e.clientY);
      if (at && FIELD.test(at.localName)) return toast("Text in form fields can't be selected.");
      const [x, y] = [e.clientX, e.clientY];
      const again = Date.now() - lastPress.at < 500 && Math.hypot(x - lastPress.x, y - lastPress.y) < 5;
      lastPress = { at: Date.now(), x, y, times: again ? lastPress.times + 1 : 1 };
      press = { x, y, x0: x, y0: y, from: caretAt(x, y), range: null, moved: false, times: lastPress.times };
      return;
    }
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
    ui.marks = h("div");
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
    root.append(ui.shields, ui.marks, ui.box, ui.pins, ui.panel, ui.editor, ui.rescue, ui.toast);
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
    chrome.storage.local.get(MODE + site()).then((saved) => {
      mode = saved[MODE + site()] || "ui";
      if (isOpen) render();
    });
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
    press = null;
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
