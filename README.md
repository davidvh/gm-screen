# gm-screen

Local-only, offline-capable Game Master screen for tabletop RPGs.
Live at https://davidvh.github.io/gm-screen/

Data stays in your browser. Do not commit rulebook text or campaign notes.

## Library

Markdown documents with tags and aliases. Edits autosave. Titles and aliases
are unique and cannot contain `[ ] |`. In the tag and alias fields, quote an
entry that contains a comma: `"Waterdeep, North", docks`.

**Import .md** reads optional `title`, `tags` and `aliases` frontmatter.
Raw HTML is not rendered, and remote images are blocked.

There is no backup or export yet, so keep originals of anything important.

## Develop

Needs Node 24+.

```sh
npm install
npm run dev        # dev server
npm run check      # type check
npm test           # unit tests
npm run build && npm run test:e2e   # browser tests
```

First e2e run needs `npx playwright install chromium`.

## Deploy

Pushes to `main` are tested and deployed to GitHub Pages.
Repository setting: Pages → Source → GitHub Actions.

## Roadmap

1. Scaffold, CI, deploy, offline install (done)
2. Markdown library (done)
3. Backup and restore
4. Campaigns and session notes
5. Search, `[[links]]`, embeds, reference panel
6. Polish
Local-only, offline-capable Game Master screen PWA for tabletop RPGs
