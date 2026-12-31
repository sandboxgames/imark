# Changelog

**English** | [简体中文](CHANGELOG.zh-CN.md)

## 0.4.0 (2026-12-31)
- **Light and dark on their own.** The sun / moon button in the editor header (or *iMark: Switch Between Light and Dark*) switches at once and no longer depends on the VS Code theme. `imark.theme.mode` now has `system` (follow the operating system, the new default), `light`, `dark` and `auto` (follow VS Code, the previous behaviour). If your editor looks lighter or darker after the update, pick your choice in the header.
- **Outline.** A sidebar on the right lists the headings of the note, marks the section you are reading, jumps on click, filters, collapses and can be resized. Close it with its button, the header button or `Cmd/Ctrl+Shift+O` (`imark.outline.visible`, `imark.outline.width`). In a narrow editor it floats above the text.
- **Diagrams at a sensible size.** Mermaid diagrams keep their natural size and are reduced only when they are too tall or too wide (`imark.diagram.size`: `small`, `medium`, `large`, `full`). They use the colours of the current theme with matching text sizes, can be zoomed one by one, and stay visible below the source while you edit it. Drawing them again no longer makes the page jump.
- **Better reading.** New *Appearance* panel in the header for text size, line height, line width and diagram size (`imark.editor.lineHeight`, `imark.editor.lineWidth`, `imark.editor.fontFamily` are new). Chinese, Japanese and Korean notes get a more generous line height. The file name is no longer repeated above a note that starts with a level 1 heading. Images can be viewed full screen.
- **Editing closer to Obsidian.** Heading sections fold in every view and nested lists in the editor; a context menu with formatting, paragraph types, insertions (footnotes, diagrams …) and folding, and menus for links, images and diagrams; `[[Note#` completes headings; links to headings jump there; switching views keeps your place; arrow keys move into tables.
- **Paste as Markdown.** Rich text from web pages and documents is converted to Markdown (`imark.editor.convertPastedHtml`), a URL pasted over selected text makes a link, and `Cmd/Ctrl+Shift+V` pastes plain text.
- **Find and replace** has a new bar in the look of the editor with the number of matches and options for case, whole words and regular expressions. It works in the reading view as well, finds text in diagrams and code, and unfolds the section or callout a match is in.
- **Interface.** Reworked header, menus, code blocks (language and copy button), table controls and notices with one set of icons, keyboard access and Chinese texts throughout. The theme manager shows samples of the built-in themes and has a tidier layout.
- Fixed: shortcuts such as `Cmd/Ctrl+B` also triggered the VS Code command on the same keys; after closing the command palette or coming back to the tab the arrow keys did nothing until you clicked into the text; opening a note with a single click took the focus away from the Explorer; the cursor could stay at its old height after the layout changed; code blocks in quotes showed extra `>` characters; some themes broke nested lists and code blocks in live preview.
- **Removed: Sublime Text support.** The Sublime Text package, its browser bridge and the related build, test and release steps are gone; iMark is a VS Code extension only. 0.3.0 is the last version with a Sublime Text package.

## 0.3.0 (2026-10-09)
- **Table editing.** Copy, cut and paste now work inside table cells in VS Code: the table no longer swallows every key, so `Cmd/Ctrl+C` / `V` / `X` / `S` reach VS Code again. Cells can be selected as ranges (drag, `Shift`+click, `Shift`+arrows, `Cmd/Ctrl+A` twice, row / column handles) and copied as a Markdown + HTML table, cut, cleared with `Delete`, or pasted over with TSV from spreadsheets, Markdown tables or copied cells (the table grows as needed). Hover handles on each row and column open row / column menus (insert, duplicate, move, copy, clear, delete, align). New shortcuts: `Cmd/Ctrl+Shift+Backspace` deletes the row, `Cmd/Ctrl+Alt+Shift+Backspace` the column, `Cmd/Ctrl+Shift+Enter` inserts a row above, `Alt+Up/Down` moves the row. The context menu adds *Copy table as Markdown* and *Delete table*. Fixed: a structural change while a cell was focused could rebuild the table and drop the caret into the raw source.
- **Theme manager** (*iMark: Manage Themes…* / *Browse Community Themes…*): browse all Obsidian community themes with screenshots, search and a dark / light filter, install them from GitHub like Obsidian does, switch, check for updates, update, remove, and clean up unused themes and the download cache. Downloads use VS Code's proxy settings with a fallback to `http.proxy` / `HTTPS_PROXY`.
- **Theme protection** (`imark.theme.protection`, default `auto`): a guard stylesheet in a CSS cascade layer keeps the editor structure, scroll containers, the table width model, table editing and iMark's menus working with any theme (it wins over theme `!important` rules), and a check after each theme change repairs squeezed or off-screen text columns, unusable font sizes, hidden or invisible text, with a notice naming the theme and the problem. `guard` keeps only the layer, `off` loads themes untouched.
- **Sublime Text: in-editor preview.** *iMark: Toggle Reading Sheet* (`Cmd/Ctrl+Alt+R`) opens a read-only rendering of the active note in the right-hand group that follows the active Markdown file and refreshes as you type (headings, lists, task lists, callouts, code, quotes, properties, links, wikilinks, embeds, tags, footnotes, highlights; tables as aligned monospace text, math and Mermaid as source with an "Open in iMark" hint). Markdown buffers show images below image links / embeds and a hint under Mermaid blocks; hovering a wikilink, image, link or footnote reference shows a popup (note excerpt, image, URL, footnote text). Rendered with Sublime's minihtml, so it is a companion to the browser editor, not a replacement. Settings: `preview.inline_images`, `preview.block_hints`, `preview.hover_popups`, `preview.max_image_width`, `preview.refresh_delay_ms`, `preview.max_size_kb`, `preview.show_title`.
- Pasted / dropped images keep their real file name (`diagram.png` stays `diagram.png`, de-duplicated as `diagram 1.png`); only clipboard-style names (`image.png`, `image 2`, `blob`, `screenshot …`, `Pasted image …`) get the `Pasted image <timestamp>` name. Previously every single-word name was renamed. Same rule in the VS Code extension and the Sublime Text package (`src/shared/attachmentName.ts`).
- **Sublime Text support**: iMark now ships as a Sublime Text 4 package (`release/iMark-<version>.sublime-package`, `npm run build:sublime`). Sublime Text has no web view, so the package runs a small local server (Python standard library only, `127.0.0.1`, per-run token) inside the plugin host that serves the same editor to your browser and mirrors the buffer over a WebSocket: edits sync both ways with undo history, `Cmd/Ctrl+S` saves in Sublime Text, links / wikilinks open the target note and navigate the tab, pasted images land in the attachments folder. Commands: Open in iMark (`Cmd+Alt+M` / `Ctrl+Alt+M`, context / tab / sidebar menus), toggle reading / source mode, theme import / select / remove (library in `Packages/User/iMark`), "Follow Sublime Text" theme derived from the color scheme, `browser: "app"` for a Chromium app window.
- Browser bridge for non-VS Code hosts (`dist/sublime/bridge.js`): reconnects automatically, shows connection status, and intercepts `Cmd/Ctrl+S`.

## 0.2.11 (2026-09-08)
- Tables wrap again: by default (`imark.editor.tableLayout: fit`) a table uses up to the available width, long cells wrap by words and horizontal scrolling is only a last resort; `natural` keeps the previous never-wrap behaviour.

## 0.2.10 (2026-09-08)
- Table width model now takes precedence over theme rules (e.g. Monokai Syntax caps reading-view tables at 62rem and stretches tables to 100%), so tables show their natural width and scroll in both reading view and live preview with any theme.

## 0.2.9 (2026-09-08)
- Table cells are no longer capped at 40em: a cell wraps only when it is wider than the table container, so tables show their full natural width in reading view and live preview when the readable line width is off (scrolling only when the table is wider than the view).

## 0.2.8 (2026-09-08)
- Tables are edited in place in live preview: click a cell to edit its Markdown, `Tab` / `Enter` / arrow keys move between cells, `Tab` on the last cell adds a row, hover "+" buttons add columns / rows, and the context menu inserts / deletes rows and columns, sets alignment or opens the table source. Cursor motion skips rendered tables.
- Tables are laid out at their natural width (cells wider than `--imark-table-cell-max-width` wrap), limited to the text column and scrolled horizontally when wider (`imark.editor.wideTables` now defaults to off); long links wrap anywhere instead of widening columns.

## 0.2.7 (2026-09-08)
- Extension publisher is now `PORTWAYLABS` (extension ID `PORTWAYLABS.imark`); repository, homepage and issue links point to github.com/sandboxgames/imark. If you installed an earlier build, uninstall the old `imark.imark` extension after upgrading.

## 0.2.6 (2026-09-08)
- Extension icon: the "M" is now filled with the cyan→violet gradient of the sparkle so the icon reads clearly on light and dark backgrounds.

## 0.2.5 (2026-09-08)
- Extension icon now has a transparent background (navy square removed, anti-aliased edges preserved).

## 0.2.4 (2026-09-08)
- New extension icon (smaller file, 128×128-friendly artwork).

## 0.2.3 (2026-09-08)
- Built-in **Monokai Syntax** theme (by lat3ncy, MIT) shipped with the extension and used as the default theme; the theme picker lists built-in themes separately.

## 0.2.2 (2026-09-08)
- Release script (`npm run release -- <patch|minor|major|x.y.z>`): bumps the version, dates the bilingual changelogs, runs type check / unit tests / VS Code integration tests / production build, packages the VSIX into `release/`, commits and tags; optional `--push`, `--publish` (Marketplace) and `--github-release`.

## 0.2.1

- Tables: column widths are computed from words instead of single characters, so long cells no longer squeeze other columns; tables wider than the readable line width grow towards the editor width (setting `imark.editor.wideTables`) and scroll horizontally only as a last resort.

## 0.2.0

- Theme library: import Obsidian themes, CSS snippets and vault appearance settings through a file dialog into iMark's own global storage; select, remove and reveal the library from the command palette. Themes are no longer read from `.obsidian/themes` implicitly; the selection is stored in VS Code settings.
- Mermaid: every diagram type renders in live preview and reading view (lazy-loaded, follows light/dark); click a diagram to open a zoomable, pannable preview modal with copy-as-SVG.
- Localized command titles and setting descriptions (English, Simplified Chinese).

## 0.1.0

- Initial release: live preview / source / reading modes, Obsidian syntax (wikilinks, embeds, tags, callouts, highlights, math, comments, frontmatter), Obsidian theme loading with hot reload, `[[` completion, image paste, Typora-style shortcuts.
