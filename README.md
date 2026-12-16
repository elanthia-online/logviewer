# Lich Log Viewer

Read the game logs Lich's `log.lic` writes (GemStone IV and DragonRealms) in a
browser: <https://logviewer.elanthia.online/>

- Opens a whole logs folder, single files, or whatever you drop on the page:
  `.xml`, `.log` and `.txt` logs and their `.gz` copies.
- Shows an XML log as the game text, or as the raw XML.
- Colors the text as a front end does: creatures (monsterbold), links, speech,
  whispers, thoughts, room names. Every color can be changed or turned off
  under **Colors**, which also has ProfanityFE and Saga schemes and highlights (a word
  or a regex, colored wherever it shows, in text logs too). Settings stay in
  the browser and can be exported and imported as a file.
- Filters by stream and line kind: just speech, just thoughts, the inventory
  stream, your typed commands, script output.
- Finds within a log, and searches every open log at once.
- Saves what is shown as a `.txt` file.
- **Try a sample log** opens a made-up log, to see all of this without your own.
- Chrome and Edge can open a folder "live" and follow a log as it is written.

**Your logs stay on your computer.** The page is static files on GitHub Pages
and your browser reads the logs. Its code makes no network requests (the search
workers neither), and the page's content security policy (`connect-src 'none'`)
blocks any.

## What you see depends on how you logged

| Started with | You get |
|---|---|
| `;log` | A text log: search, typed commands and script lines. No streams; speech and thoughts are guessed from the words. |
| `;log --xml` | An XML log. Lich leaves the speech, talk, inventory, bounty, society, spellfront and reserve streams out of it, as it leaves them out of the game window; GemStone's speech still shows, from its game-window copy. |
| `;log --xml --streams` | Every stream kept, so each one can be shown on its own. |
| `;log --both` | The text and the XML log of one session, shown as one. |

`--timestamp="%F %T"` (any strftime format) puts a time on each line; the
viewer works out the format from the log's first line.

## How the text view is made

The text view of an XML log follows lich-5's own rules for the text it hands
scripts (`lib/common/markup.rb`, `Markup.strip_xml`): the suppressed streams and
the Spells stream are dropped, as are the status-bar elements (`compDef`,
`component`, `inv`, `left`, `right`, `spell`, `prompt`) with their content; then
every other tag goes, the five XML entities are decoded, and a line left blank
is not shown. So the text view of an XML log matches the `.log` of the same
session nearly line for line. The known differences come from the `.log` side:
its reget block (the lines from before logging started) is not stream-filtered,
`--rnum` numbers its room titles, and a script that echoes raw XML (a
`<prompt>`) has it written as is. `tools/compare-both.mjs` diffs a
`;log --both` pair:

```sh
node tools/compare-both.mjs 2026-11-12_08-58-27.xml.gz 2026-11-12_08-58-27.log.gz
```

## Working on it

There is no build step: `site/` is the site.

```sh
npm install          # only the test runner
npm run serve        # http://localhost:8080
npm test             # unit tests (node:test)
npx playwright install chromium
npm run e2e          # browser tests
npm run screenshots  # remakes site/img/og.png (the link preview) and the icons
```

Run `npm run screenshots` after a change to how the page looks, so the preview
a shared link shows in Discord and elsewhere stays true to it.

`CHROMIUM_PATH=/path/to/chrome npm run e2e` runs the browser tests on a Chromium
you already have.

| File | What it does |
|---|---|
| `site/js/parse.js` | Splits a log into lines, stamps, kinds and stream pieces; the text rules |
| `site/js/render.js` | Line HTML for the text and XML views (all log text escaped) |
| `site/js/colors.js` | Color settings, schemes and highlights; the stylesheet they make |
| `site/js/marks.js` | Wraps highlight and find matches, across the renderer's spans |
| `site/js/files.js` | Folder and file reading, gzip, log.lic's path names, `--both` pairing |
| `site/js/virtual-list.js` | Builds only the rows near the screen |
| `site/js/search-worker.js` | Searches files in background workers |
| `site/js/sample.js` | The made-up sample log (a module, so the page fetches nothing) |
| `site/js/theme-init.js` | Applies the saved theme before the first paint |
| `site/js/app.js` | The page |

Pushes to `main` run the tests and publish `site/` to GitHub Pages.

Test logs under `test/fixtures` are made up. Do not commit real logs: they hold
other players' names and words.

## License

BSD 3-Clause, as Lich 5. See [LICENSE](LICENSE).
