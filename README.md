# UI Tagger

A Chrome extension for reviewing web pages. Click anything on a page, or select some of its text, type what should change, and carry on. When you're done, copy all your comments as one prompt and paste it into Claude. Works in Chrome and Edge, on Windows and Mac.

Nothing is sent anywhere. Comments stay in your browser, and the only output is your clipboard.

## Install

1. Download `ui-tagger-....zip` from the [latest release](https://github.com/ai-dev-tools-productivity/ui-tagger/releases/latest) and unzip it somewhere it can stay. The browser runs the extension from that folder.
2. Open `chrome://extensions` (in Edge, `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the folder that has `manifest.json` in it.
5. Pin UI Tagger to the toolbar.

To comment on local `.html` files, open the extension's **Details** and turn on **Allow access to file URLs**.

## Use

The switch at the top of the panel sets what you comment on. It is remembered for each site.

- **UI**: how a page looks and works. Claude is asked to find the code and change it.
- **Content**: the text itself, for example on a Confluence page or a blog. Claude is asked to write the new text.

### UI mode

1. Click the UI Tagger icon, or press `Alt+Shift+U`. You start in picking mode.
2. Click whatever should change. The page's own buttons and links don't react to the click. Use **Wider** to select the element around it.
3. Choose Change, Bug, Add, Remove or Question, type your comment and press `Enter`. `Shift+Enter` starts a new line.
4. Click the next thing. What you typed is saved as you move on, close the panel or reload; only `Esc`, **Cancel** and deleting discard it. If something can't be saved, its text stays on screen for you to copy until you dismiss it or leave the page. Press `Esc` or **Stop picking** to use the page normally, for example to open a menu or go to another page.
5. Click **Copy for Claude** and paste.

### Content mode

1. Switch to **Content**, then drag over the words to change. Double-click takes one word. A single click takes a whole paragraph, list item, table cell or picture. **Wider** goes from the words to their paragraph, and on to what is around it.
2. Choose Rewrite, Fix, Shorten, Expand, Remove, Add after or Question, type your comment and press `Enter`.
3. Click **Copy for Claude** and paste. Claude answers with new text for each comment. UI Tagger only copies notes; it never changes the page.

Claude gets the exact text (up to 20,000 characters for one comment), the headings it is under, the paragraph around it, and the page address. If you comment in both modes, both kinds are copied, as two parts.

A comment is matched to its text. If that text has been reworded or removed, the list says it isn't on the page now. The comment is still copied until you mark it **Done**.

### In both modes

**Whole page note** adds a comment that isn't about one element. **Whole site** lists and copies the comments from every page of the site.

When Claude has made a change, mark its comment **Done**. Done comments are no longer copied.

For each UI comment, Claude gets the page address, a selector, the element's text and HTML, its size and main styles, and your browser window size.

## Good to know

- The panel comes back when you reload or move around the same site. On another site, click the icon again.
- Comments are kept on this computer only. They don't sync.
- In Content mode, the text you pick and its paragraph are copied exactly as they are, also from an editor. Form fields can't be picked.
- In UI mode, text typed into fields and text boxes is left out, and so are secret-looking values in links, such as `?token=...`. A secret inside the path of a link, such as `/reset/abc123`, is not recognised. Visible page text is included, so check the prompt if the page shows private data.
- You can comment on an embedded frame as a whole, but not on things inside it. Frames inside web components aren't covered: a click there still goes to the frame.
- Content mode can't read text inside embedded frames, or text that a page draws as a picture, as Google Docs does.
- A few pages watch every click at the top level and may still notice one while you pick.
- After updating the extension, click its icon again on pages that were open.
- Browser pages and the extension store don't allow extensions.

What changed in each version is in the [changelog](CHANGELOG.md).

## Develop

No build step. After editing, click the reload arrow on `chrome://extensions`, then reload the page.

- `node --test test/core.test.js` tests the logic.
- `node test/run.js [screenshot folder]` runs the real extension in a hidden browser with a throwaway profile. Set `PART` to 1, 2 or 3 to run a third of it. It uses Chrome if installed, otherwise Edge. Set `BROWSER_PATH` to pick another browser.
- To publish a version: set it in `manifest.json`, describe it in `CHANGELOG.md`, commit, then push a tag such as `v1.2.0`. GitHub creates the release with those notes and a `.zip`.

## License

[MIT](LICENSE)
