// Runs the real extension in a hidden Edge or Chrome with a throwaway profile,
// using real mouse and key input. Usage: node test/run.js [screenshot folder]
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");

const BROWSER = [
  process.env.BROWSER_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p) => p && fs.existsSync(p));
const only = Number(process.env.PART); // 1 or 2 runs just that part
const shots = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;

// Two parts, each in a browser of its own. One after the other: two at once slow each other down.
async function main(part) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ui-tagger-"));
  // The toolbar icon can't be clicked from here, so this copy may run on the test server without it.
  const ext = path.join(tmp, "ext");
  fs.mkdirSync(ext);
  const source = path.join(__dirname, "..");
  for (const f of ["background.js", "core.js", "content.js", "icons"]) fs.cpSync(path.join(source, f), path.join(ext, f), { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(source, "manifest.json"), "utf8"));
  manifest.host_permissions = ["http://127.0.0.1/*"];
  fs.writeFileSync(path.join(ext, "manifest.json"), JSON.stringify(manifest));

  const html = fs.readFileSync(path.join(__dirname, "page.html"));
  const server = http.createServer((q, r) => {
    r.writeHead(200, { "content-type": "text/html", "content-security-policy": "default-src 'self' 'unsafe-inline'; require-trusted-types-for 'none'" });
    r.end(html);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;

  // Edge takes the extension as a switch. Chrome ignores that and only accepts it over a
  // debugging pipe, which Edge on Windows drops. Everything else goes over a port.
  const isChrome = /chrome/i.test(path.basename(BROWSER));
  const profile = path.join(tmp, "profile");
  const browser = spawn(
    BROWSER,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--load-extension=${ext}`,
      "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--no-default-browser-check", "--window-size=1200,800",
      ...(isChrome ? ["--remote-debugging-pipe", "--enable-unsafe-extension-debugging"] : []), "about:blank"],
    { stdio: isChrome ? ["ignore", "ignore", "ignore", "pipe", "pipe"] : "ignore", windowsHide: true }
  );
  let port, wsPath;
  for (let i = 0; i < 60 && !wsPath; i++) {
    await sleep(250);
    try {
      [port, wsPath] = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").trim().split("\n");
    } catch {}
  }
  assert.ok(wsPath, "The browser did not start");
  if (isChrome) {
    for (const pipe of browser.stdio.slice(3)) pipe.on("error", () => {});
    const answer = await new Promise((ok) => {
      let text = "";
      browser.stdio[4].on("data", (d) => (text += d).includes("\0") && ok(text));
      browser.stdio[3].write(JSON.stringify({ id: 1, method: "Extensions.loadUnpacked", params: { path: ext } }) + "\0");
      setTimeout(ok, 15000, "no answer").unref();
    });
    assert.ok(answer.includes('"result"'), `Chrome did not load the extension: ${answer}`);
  }
  const socket = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((ok, bad) => Object.assign(socket, { onopen: ok, onerror: () => bad(new Error("Could not connect to the browser")) }));

  let id = 0;
  const waiting = new Map();
  const contexts = [];
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const [ok, bad, method] = waiting.get(m.id) || [];
      waiting.delete(m.id);
      if (ok) m.error ? bad(new Error(`${method}: ${m.error.message}`)) : ok(m.result);
    } else if (m.method === "Runtime.executionContextCreated") contexts.push(m.params.context);
    else if (m.method === "Runtime.executionContextsCleared") contexts.length = 0;
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, bad) => {
      const mine = ++id;
      waiting.set(mine, [ok, bad, method]);
      setTimeout(() => waiting.delete(mine) && bad(new Error(`${method}: no answer in 15 s`)), 15000).unref();
      socket.send(JSON.stringify({ id: mine, method, params, sessionId }));
    });
  const limit = setTimeout(async () => {
    console.log("Timed out");
    await send("Browser.close").catch(() => {});
    process.exit(2);
  }, 58000);

  const check = async (name, fn) => {
    const start = Date.now();
    try {
      await fn();
      passed++;
      console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${name}\n     ${String(e.message).split("\n").slice(0, 8).join("\n     ")}`);
    }
  };

  try {
    const { targetId } = await send("Target.createTarget", { url: base + "/shop?token=abc" });
    const { sessionId: tab } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Runtime.enable", {}, tab);
    await send("Page.enable", {}, tab);
    await sleep(800);

    const run = async (expression, sessionId, contextId) => {
      const r = await send("Runtime.evaluate", { expression, contextId, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    // The browser has extensions of its own, so ours is found by name.
    let worker, extId;
    for (let i = 0; i < 25 && !worker; i++, await sleep(200)) for (const t of (await send("Target.getTargets")).targetInfos.filter((x) => x.type === "service_worker")) {
      const { sessionId } = await send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
      if ((await run("chrome.runtime.getManifest().name", sessionId).catch(() => "")) === "UI Tagger") [worker, extId] = [sessionId, new URL(t.url).host];
    }
    assert.ok(worker, "The extension did not load");
    const inWorker = (expression) => run(expression, worker);
    const evaluate = (expression, contextId) => run(expression, tab, contextId);
    const inPage = (e) => evaluate(e);
    const inExt = (e) => evaluate(`(() => { const root = globalThis.uiTagger?.root; const $ = (s) => root.querySelector(s); const $$ = (s) => [...root.querySelectorAll(s)]; return ${e}; })()`,
      contexts.findLast((c) => c.origin?.includes(extId))?.id);
    const until = async (find) => {
      for (let i = 0; i < 100; i++, await sleep(100)) if (await inExt(find).catch(() => false)) return;
      throw new Error("Never happened: " + find);
    };
    const press = async (x, y) => {
      const at = { x, y, button: "left", clickCount: 1 };
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, tab);
      await send("Input.dispatchMouseEvent", { type: "mousePressed", ...at }, tab);
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at }, tab);
      await sleep(150);
    };
    const mid = "(e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }";
    const clickPage = async (sel) => press(...(await inPage(`(${mid})(${sel.startsWith("(") ? sel : `document.querySelector(${JSON.stringify(sel)})`})`)));
    const clickExt = async (find) => press(...(await inExt(`(${mid})(${find})`)));
    const button = (act, text) => `$$('[data-act=${act}]').find((b) => !b.classList.contains('pin') && b.textContent.includes(${JSON.stringify(text || "")}))`;
    const type = (text) => send("Input.insertText", { text }, tab);
    const key = async (k, code, extra = {}) => {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, windowsVirtualKeyCode: code, ...extra }, tab);
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, windowsVirtualKeyCode: code }, tab);
      await sleep(200);
    };
    const enter = (extra) => key("Enter", 13, { text: "\r", ...extra });
    const saved = async () => Object.values(JSON.parse(await inWorker("chrome.storage.local.get(null).then(JSON.stringify)"))).sort((a, b) => a.n - b.n);
    const shot = async (name) => {
      if (!shots) return;
      const { data } = await send("Page.captureScreenshot", {}, tab);
      fs.writeFileSync(path.join(shots, name + ".png"), Buffer.from(data, "base64"));
    };
    const toggle = async () => {
      await inWorker(`chrome.tabs.query({}).then((t) => toggle(t.find((x) => x.url?.startsWith(${JSON.stringify(base)}))))`);
      await sleep(400);
    };

    await check("opens in picking mode, visible above the page", async () => {
      await toggle();
      assert.equal(await inExt("$('.panel').checkVisibility()"), true);
      assert.equal(await inExt(`${button("pick")}.textContent`), "Stop picking");
      assert.equal(await inPage("document.querySelector('ui-tagger').shadowRoot"), null);
    });

    if (part === 1) {
    await check("clicking a button comments on it without pressing it", async () => {
      await inPage("log.length = 0");
      await clickPage("#buy");
      assert.equal(await inExt("$('.editor').checkVisibility()"), true);
      await type("Make this green");
      await shot("1-editor");
      await enter();
      const [c] = await saved();
      assert.equal(c.note, "Make this green");
      assert.equal(c.el.selector, "#buy");
      assert.deepEqual(await inPage("log"), []);
    });

    await check("typing and shortcuts stay out of the page", async () => {
      await clickPage("h1");
      await key("k", 75, { text: "k" });
      await enter({ modifiers: 8 });
      await key("j", 74, { text: "j" });
      await enter();
      assert.equal((await saved())[1].note, "k\nj");
      assert.deepEqual(await inPage("log"), []);
    });

    await check("a disabled button can be picked", async () => {
      await clickPage("#off");
      await type("Explain why");
      await clickExt(button("kind", "Question"));
      await clickExt(button("save"));
      const c = (await saved())[2];
      assert.deepEqual([c.el.selector, c.kind], ["#off", "Question"]);
    });

    await check("selectors find the same element, with generated class names and shadow roots", async () => {
      await clickPage("(document.querySelectorAll('.card p')[1])");
      await type("second");
      await enter();
      await clickPage("(document.querySelector('#shadow').shadowRoot.querySelector('button'))");
      await type("deep");
      await enter();
      const [, , , p, deep] = await saved();
      assert.equal(await inPage(`document.querySelector(${JSON.stringify(p.el.selector)}).textContent`), "Second");
      assert.ok(!p.el.selector.includes("css-"), p.el.selector);
      assert.match(deep.el.selector, /^#shadow >>> /);
    });

    await check("Wider picks the parent, and typed or hidden field values are left out", async () => {
      await clickPage("[name=email]");
      await clickExt(button("wider"));
      await type("Form note");
      await enter();
      const c = (await saved())[5];
      assert.equal(c.el.tag, "form");
      assert.ok(!/secret\.test|HIDDENVALUE/.test(JSON.stringify(c)), c.el.html);
      assert.ok(!JSON.stringify(c).includes("token=abc"), c.url);
    });

    await check("the comment box can be dragged, and clicking the next element keeps what was typed", async () => {
      await clickPage("h1");
      await type("auto kept");
      const top = () => inExt("$('.editor').getBoundingClientRect().top");
      const before = await top();
      const [x, y] = await inExt(`(${mid})($('.editor .what .hint'))`);
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, tab);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: y + 50, button: "left", buttons: 1 }, tab);
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y: y + 50, button: "left", clickCount: 1 }, tab);
      assert.equal(Math.round((await top()) - before), 50);
      await press(700, 300); // clear of the comment box
      assert.equal((await saved())[6].note, "auto kept");
      await key("Escape", 27);
      assert.equal(await inExt("$('.editor').checkVisibility()"), false);
      assert.equal((await saved()).length, 7);
    });

    await check("pins sit on their elements and follow scrolling", async () => {
      await sleep(300);
      const at = () => inExt("$('.pin').getBoundingClientRect().top");
      const before = await at();
      await inPage("scrollTo(0, 60)");
      await sleep(200);
      assert.equal(Math.round(before - (await at())), 60);
      await inPage("scrollTo(0, 0)");
      await sleep(200);
      await shot("2-list");
    });

    await check("edit, done and delete", async () => {
      await clickExt(button("pick"));
      await clickExt(button("edit"));
      await send("Input.insertText", { text: "!" }, tab);
      await enter();
      assert.match((await saved())[0].note, /!/);
      await inExt("$('ul').scrollTop = 0");
      await clickExt(button("done", "Done"));
      assert.equal((await saved())[0].done, true);
      await inExt("$('ul').scrollTop = 0");
      await clickExt("$$('li')[1].querySelector('[data-act=delete]')");
      assert.deepEqual((await saved()).map((c) => c.n), [1, 3, 4, 5, 6, 7]);
    });

    await check("copy puts the open comments on the clipboard", async () => {
      await send("Browser.grantPermissions", { origin: base, permissions: ["clipboardReadWrite"] });
      await clickExt(button("copy"));
      const text = (await inPage("navigator.clipboard.readText()")).replace(/\r/g, "");
      assert.match(text, /left 5 comments/);
      assert.match(text, /### 3\. Question\nExplain why/);
      assert.ok(!text.includes("Make this green"));
      if (shots) fs.writeFileSync(path.join(shots, "prompt.md"), text);
    });

    await check("when not picking, the page works as usual", async () => {
      await inPage("log.length = 0");
      await clickPage("#buy");
      assert.ok((await inPage("log")).includes("buy"));
    });

    await check("comes back after a reload with its comments, not picking", async () => {
      await send("Page.reload", {}, tab);
      await sleep(300);
      await until("$('li') && document.readyState === 'complete'");
      assert.equal(await inExt("$$('li').length"), 6);
      assert.equal(await inExt(`${button("pick")}.textContent`), "Pick element");
    });

    await check("in-app navigation switches page; Whole site shows everything", async () => {
      await inPage("history.pushState({}, '', '/other')");
      await sleep(500);
      assert.equal(await inExt("$$('li').length"), 0);
      await clickExt(button("scope", "Whole site"));
      assert.equal(await inExt("$$('li').length"), 6);
      await inPage("history.pushState({}, '', '/shop')");
      await sleep(500);
    });

    await check("works over a modal dialog that traps focus", async () => {
      await inPage("document.querySelector('#dlg').showModal(); window.trap = true");
      await sleep(500);
      await clickExt(button("pick"));
      await clickPage("#dlg p");
      await type("dialog note");
      await shot("3-dialog");
      await enter();
      const c = (await saved()).at(-1);
      assert.deepEqual([c.note, c.el.tag, c.el.text], ["dialog note", "p", "Dialog text"]);
      await inPage("window.trap = false; document.querySelector('#dlg').close()");
      await sleep(500);
      assert.equal(await inExt("$('.panel').checkVisibility()"), true);
    });

    await check("the panel can be dragged and stays on screen", async () => {
      const [x, y] = await inExt(`(${mid})($('.panel header b'))`);
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, tab);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: -300, y: 100, button: "left", buttons: 1 }, tab);
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 5, y: 100, button: "left", clickCount: 1 }, tab);
      await sleep(100);
      assert.equal(await inExt("$('.panel').getBoundingClientRect().left"), 0);
    });

    await check("Delete all asks first, then deletes", async () => {
      await clickExt(button("clear"));
      assert.equal((await saved()).length, 7);
      assert.match(await inExt(`${button("clear")}.textContent`), /Delete 7\?/);
      await clickExt(button("clear"));
      assert.equal((await saved()).length, 0);
    });

    } else {
    const notes = async () => (await saved()).map((c) => `${c.n}:${c.note}${c.done ? "[done]" : ""}`);
    const pickAndType = async (sel, text) => { await clickPage(sel); await type(text); };

    await check("opening another comment keeps the draft", async () => {
      await pickAndType("h1", "one");
      await enter();
      await pickAndType("h1", "two");
      await clickExt(button("edit"));
      await key("Escape", 27);
      await pickAndType("h1", "three");
      await clickExt("$('.pin')");
      await key("Escape", 27);
      await pickAndType("h1", "four");
      await clickExt(button("whole"));
      await key("Escape", 27);
      assert.deepEqual(await notes(), ["1:one", "2:two", "3:three", "4:four"]);
    });

    await check("closing and reloading keep the draft", async () => {
      await pickAndType("h1", "five");
      await clickExt(button("close"));
      await sleep(200);
      await toggle();
      await pickAndType("h1", "six");
      await send("Page.reload", {}, tab);
      await sleep(300);
      await until("$('li') && document.readyState === 'complete'");
      assert.deepEqual((await notes()).slice(4), ["5:five", "6:six"]);
      await clickExt(button("pick"));
    });

    await check("saving an edit keeps Done, and a change from another tab", async () => {
      await clickExt(button("edit"));
      await type("one more");
      await clickExt(button("done", "Done"));
      await enter();
      assert.match((await notes())[0], /one more.*\[done\]|more.*\[done\]/);
      await inExt("$('ul').scrollTop = 0");
      await clickExt("$$('li')[1].querySelector('[data-act=edit]')");
      await type(" mine");
      await inWorker(`chrome.storage.local.get(null).then((all) => { const c = Object.values(all).find((x) => x.n === 2); return chrome.storage.local.set({ ["comment:" + c.id]: { ...c, note: "theirs" } }); })`);
      await sleep(200);
      await enter();
      const all = await notes();
      assert.equal(all[1], "2:theirs");
      assert.match(all[6], /^7:.*mine/);
    });

    await check("double-clicking Add saves once", async () => {
      await pickAndType("h1", "dbl");
      const [x, y] = await inExt(`(${mid})(${button("save")})`);
      for (const clickCount of [1, 2]) for (const t of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type: t, x, y, button: "left", clickCount }, tab);
      await sleep(300);
      await key("Escape", 27);
      assert.equal((await notes()).filter((n) => n.endsWith("dbl")).length, 1);
      if ((await inExt(`${button("pick")}.textContent`)) === "Pick element") await clickExt(button("pick"));
    });

    await check("an element redrawn while typing keeps its size and styles", async () => {
      await pickAndType("#redraw", "redrawn");
      await inPage("document.querySelector('#redraw').replaceWith(document.querySelector('#redraw').cloneNode(true))");
      await enter();
      const c = (await saved()).at(-1);
      assert.ok(c.el.size[0] > 0 && /font \d/.test(c.el.styles), JSON.stringify(c.el));
    });

    await check("text typed into a rich-text box is left out", async () => {
      await pickAndType("#ce", "rich");
      await enter();
      await clickPage("#rich > p");
      await clickExt(button("wider"));
      await type("rich parent");
      await enter();
      const all = await saved();
      assert.equal(all.at(-1).el.selector, "#rich");
      assert.ok(!JSON.stringify(all).includes("TYPEDSECRET"));
    });

    await check("clicking inside an embedded frame picks the frame and doesn't press it", async () => {
      await sleep(300);
      await inPage("log.length = 0");
      await pickAndType("#frame", "frame");
      await enter();
      assert.equal((await saved()).at(-1).el.selector, "#frame");
      assert.deepEqual(await inPage("log"), []);
      await clickExt(button("pick"));
      await clickPage("#frame");
      assert.deepEqual(await inPage("log"), ["frame"]);
    });

    await check("closing removes everything, and it stays closed after a reload", async () => {
      await toggle();
      assert.equal(await inPage("document.querySelector('ui-tagger')"), null);
      await send("Page.reload", {}, tab);
      await sleep(1000);
      assert.equal(await inPage("document.querySelector('ui-tagger')"), null);
    });

    await check("text that can't be saved stays on screen, all of it, until dismissed", async () => {
      await toggle();
      const before = (await saved()).length;
      await inExt("chrome.storage.local.set = () => Promise.reject(new Error('full'))");
      await pickAndType("h1", "lost one");
      await enter();
      await pickAndType("#redraw", "lost two");
      await enter();
      await pickAndType("#redraw", "lost three");
      await press(700, 300);
      await type("still typing");
      assert.equal(await inExt("$('[data-act=save]').closest('section').querySelector('textarea').value"), "still typing");
      await run("chrome.runtime.reload()", worker).catch(() => {});
      await sleep(5500);
      assert.equal(await inExt("$('.rescue textarea').value"), "lost one\n\nlost two\n\nlost three\n\nstill typing");
      assert.equal(await inExt("$('.rescue').checkVisibility()"), true);
      assert.equal(await inExt("$('.panel').checkVisibility()"), false);
      assert.ok(before > 5);
    });

    await check("after an extension update the old copy steps aside", async () => {
      await clickExt(button("dismiss"));
      await sleep(600);
      assert.equal(await inPage("document.querySelectorAll('ui-tagger').length"), 0);
    });
    }
  } finally {
    clearTimeout(limit);
    await send("Browser.close").catch(() => {});
    server.close();
    await sleep(800);
    try {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {}
  }
}

(async () => {
  for (const part of only ? [only] : [1, 2]) {
    await main(part).catch((e) => {
      failed++;
      console.error(e);
    });
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
