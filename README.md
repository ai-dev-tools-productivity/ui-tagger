# UI Tagger

A Chrome extension for reviewing a UI. Click anything on a page, type what should change, and carry on. When you're done, copy all your comments as one prompt and paste it into Claude. Works in Chrome and Edge, on Windows and Mac.

Nothing is sent anywhere. Comments stay in your browser, and the only output is your clipboard.

## Install

1. On GitHub, click **Code**, then **Download ZIP**, and unzip it somewhere it can stay. The browser runs the extension from that folder.
2. Open `chrome://extensions` (in Edge, `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the folder that has `manifest.json` in it.
5. Pin UI Tagger to the toolbar.

To comment on local `.html` files, open the extension's **Details** and turn on **Allow access to file URLs**.

## Use

1. Click the UI Tagger icon, or press `Alt+Shift+U`. You start in picking mode.
2. Click whatever should change. The page's own buttons and links don't react to the click. Use **Wider** to select the element around it.
3. Choose Change, Bug, Add, Remove or Question, type your comment and press `Enter`. `Shift+Enter` starts a new line.
4. Click the next thing. What you typed is saved as you move on, close the panel or reload; only `Esc`, **Cancel** and deleting discard it. If something can't be saved, its text stays on screen for you to copy until you dismiss it or leave the page. Press `Esc` or **Stop picking** to use the page normally, for example to open a menu or go to another page.
5. Click **Copy for Claude** and paste.

**Whole page note** adds a comment that isn't about one element. **Whole site** lists and copies the comments from every page of the site.

When Claude has made a change, mark its comment **Done**. Done comments are no longer copied.

For each comment, Claude gets the page address, a selector, the element's text and HTML, its size and main styles, and your browser window size.

## Good to know

- The panel comes back when you reload or move around the same site. On another site, click the icon again.
- Comments are kept on this computer only. They don't sync.
- Text typed into fields and text boxes is left out, and so are secret-looking values in links, such as `?token=...`. A secret inside the path of a link, such as `/reset/abc123`, is not recognised. Visible page text is included, so check the prompt if the page shows private data.
- You can comment on an embedded frame as a whole, but not on things inside it. Frames inside web components aren't covered: a click there still goes to the frame.
- A few pages watch every click at the top level and may still notice one while you pick.
- After updating the extension, click its icon again on pages that were open.
- Browser pages and the extension store don't allow extensions.

## Develop

No build step. After editing, click the reload arrow on `chrome://extensions`, then reload the page.

- `node --test test/core.test.js` tests the logic.
- `node test/run.js [screenshot folder]` runs the real extension in a hidden browser with a throwaway profile. Set `PART=1` or `PART=2` to run half of it. Recent Chrome versions ignore the switch it uses to load the extension, so point `BROWSER_PATH` at Edge or Chromium if it says the extension did not load.

## License

[MIT](LICENSE)
