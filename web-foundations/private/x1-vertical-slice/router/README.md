# Visualizer router

One plain HTML page that lists every visualizer in `src/visualizers/` and opens each one.

- `#/` shows the list: a card per visualizer with a thumbnail, title, GitHub user of the author and one line about it.
- `#/<slug>` opens that visualizer full size, with a bar to go back, move to the previous or next one, or open it alone in a new tab.

Each student visualizer is its own X1 app with its own `package.json`, Rust kernel and assets, so the router does not import them: `build.mjs` builds each one with a relative base (`--base ./`) into `router/dist/<slug>/` and copies the router page next to them. Nothing inside a student folder changes.

## Build and open it

From `web-foundations/private/x1-vertical-slice`, with Node 22, Rust and the `wasm32-unknown-unknown` target:

```sh
node router/build.mjs                 # every visualizer (first run installs dependencies)
node router/build.mjs villalpando     # only the ones you name
npx vite preview --outDir router/dist --port 4173   # open http://localhost:4173/
```

On Windows, run it from Git Bash with `npm_config_script_shell=bash`, because the visualizers' `build:wasm` scripts use `mkdir -p` and `cp`. `resonant-garden` uses pnpm (the version in its `packageManager` field, through `npx`; no global install needed).

## Adding a visualizer

Add one entry to `visualizers.json`:

```json
{ "slug": "my-folder", "title": "My visualizer", "author": "github-user", "description": "One line.", "build": "npm" }
```

`build` is `npm` or `pnpm` for a folder with its own `package.json`, `root` for the base X1 app and `the-eternal` for that folder's own Vite config.

`thumbs/<slug>.jpg` is the card picture (640x360). A new visualizer without one still works: the card shows a black frame.
