// Puts the commenting tools on a page when the toolbar icon is clicked, and puts
// them back after a reload. activeTab access ends when the tab goes to another
// site; re-adding then fails and the tab is forgotten.
const key = (tabId) => `open:${tabId}`;

async function inject(tabId, action) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["core.js", "content.js"] });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (name) => globalThis.uiTagger[name](),
    args: [action],
  });
  if (result) await chrome.storage.session.set({ [key(tabId)]: true });
  else await chrome.storage.session.remove(key(tabId));
  return result;
}

async function toggle(tab) {
  try {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
    return await inject(tab.id, "toggle");
  } catch {
    // Browser pages, the extension store and (unless allowed) local files.
    await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#b3261e" });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "×" });
    await chrome.action.setTitle({
      tabId: tab.id,
      title: "UI Tagger can't run on this page. For local files, turn on \"Allow access to file URLs\" in the extension's details.",
    });
  }
}

chrome.action.onClicked.addListener(toggle);

chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (change.status !== "complete") return;
  if (!(await chrome.storage.session.get(key(tabId)))[key(tabId)]) return;
  try {
    await inject(tabId, "open");
  } catch {
    await chrome.storage.session.remove(key(tabId));
  }
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(key(tabId)));

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message === "closed" && sender.tab) chrome.storage.session.remove(key(sender.tab.id));
});
