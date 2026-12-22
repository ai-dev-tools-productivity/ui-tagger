const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");

const make = (over = {}) => ({
  id: "a", n: 1, site: "http://localhost:3000", page: "http://localhost:3000/", url: "http://localhost:3000/",
  title: "Home", kind: "Change", note: "Make it bigger", done: false, viewport: [1280, 800],
  el: { selector: "#go", tag: "button", text: "Go", html: '<button id="go">Go</button>', size: [80, 32], styles: "font 14px" },
  ...over,
});

test("pages ignore the query and section links but keep app routes", () => {
  assert.equal(core.pageOf("http://x.test/a?tab=1#top"), "http://x.test/a");
  assert.equal(core.pageOf("http://x.test/#/settings?x=1"), "http://x.test/#/settings");
  assert.equal(core.siteOf("file:///C:/a/b.html"), "file://");
  assert.equal(core.pageOf("file:///C:/a/b.html"), "file:///C:/a/b.html");
});

test("secrets are removed from URLs", () => {
  const url = core.cleanUrl("https://me:pw@x.test/a?tab=1&access_token=abc123#id_token=zzz");
  assert.equal(url, "https://x.test/a?tab=1&access_token=REDACTED#id_token=REDACTED");
  assert.equal(core.redact('<a href="/x?b=1&amp;apiKey=q9">'), '<a href="/x?b=1&amp;apiKey=REDACTED">');
});

test("short, nested and user:password secrets are removed, look-alikes are kept", () => {
  assert.equal(core.redact("/x?sid=a1&side=left&pwd=b&otp=123"), "/x?sid=REDACTED&side=left&pwd=REDACTED&otp=REDACTED");
  assert.equal(core.redact("/x?next=%2Fcb%3Ftoken%3Dabc%26tab%3D2"), "/x?next=%2Fcb%3Ftoken%3DREDACTED%26tab%3D2");
  assert.equal(core.redact('href="https://me:pw@x.test/a"'), 'href="https://x.test/a"');
  assert.equal(core.redact("https://TOKEN@x.test/a?next=https%3A%2F%2Fme%3Apw%40y.test"), "https://x.test/a?next=https%3A%2F%2Fy.test");
  assert.equal(core.redact("?user_pwd=a&bearer=b&code=c&accessKey=d"), "?user_pwd=REDACTED&bearer=REDACTED&code=REDACTED&accessKey=REDACTED");
  for (const name of ["oobCode", "resetCode", "inviteCode", "verification_code", "passcode", "authcode", "accesskey", "oauth_verifier", "auth_code", "access_key", "apiKey"])
    assert.equal(core.redact(`?${name}=SECR`), `?${name}=REDACTED`);
  assert.ok(core.redact("?a=".repeat(3000)));
  const fine = "?author=raj&keyword=shoes&design=blue&country_code=IN&zipcode=110001&errorCode=5";
  assert.equal(core.redact(fine), fine);
  assert.equal(core.redact("http://localhost:3000/@me"), "http://localhost:3000/@me");
});

test("the prompt groups by page, skips done comments and keeps numbers", () => {
  const text = core.buildPrompt([
    make({ n: 3, page: "http://localhost:3000/b", url: "http://localhost:3000/b", title: "B", el: null, note: "Too busy" }),
    make({ n: 2, done: true, note: "hidden one" }),
    make(),
  ]);
  assert.match(text, /left 2 comments/);
  assert.ok(text.indexOf("### 1. Change") < text.indexOf("### 3. Change"));
  assert.ok(!text.includes("hidden one"));
  assert.match(text, /Applies to: the whole page/);
  assert.match(text, /Selector: `#go`/);
  assert.equal(core.buildPrompt([make({ done: true })]), "");
});

test("content comments get their own instructions, and both kinds can be copied together", () => {
  const text = make({
    n: 2, mode: "content", kind: "Shorten", note: "Too long",
    el: { selector: "p", tag: "p", section: "Guide > Setup", text: "one two", quote: "one\ntwo", passage: "zero one\ntwo three" },
  });
  const only = core.buildPrompt([text]);
  assert.match(only, /not the code/);
  assert.ok(!only.includes("source code"));
  assert.match(only, /### 2\. Shorten\nToo long\n\nSection: Guide > Setup\n\nText to change:\n\n> one\n> two\n\nIt is part of this passage:\n\n> zero one\n> two three/);
  assert.match(core.buildPrompt([{ ...text, el: { ...text.el, which: [1, 2] } }]), /appears there 2 times; this is about number 1\):/);
  const both = core.buildPrompt([text, make()]);
  assert.ok(both.indexOf("# Part 1: UI") < both.indexOf("source code") && both.indexOf("source code") < both.indexOf("# Part 2: Content"));
  assert.match(core.buildPrompt([{ ...text, el: null }]), /Applies to: the whole page/);
});

test("backticks in the page can't break the formatting", () => {
  assert.equal(core.code("a`b"), "`` a`b ``");
  assert.equal(core.code("ab"), "`ab`");
});

test("numbers go up from the highest one", () => {
  assert.equal(core.nextNumber([]), 1);
  assert.equal(core.nextNumber([{ n: 1 }, { n: 5 }]), 6);
});
