# ArcadeForge

**ArcadeForge** is a zero-build, single-file, in-browser **Multi-File Web Game IDE & Runner**. Drop in multi-file HTML5/JS games, edit scripts and JSON data live, preview image/audio assets, and run everything inside a sandboxed virtual file system—no local dev server required.

## Features

- **Multi-File Runtime Engine**: Converts project files into Blob URLs on the fly, rewrites relative ES Module `import`/`export` statements, and intercepts `fetch()`, `XMLHttpRequest`, `Image`, and `Audio` paths.
- **Multi-Game Library**: Store, clone, rename, and organize multiple games locally in `localStorage`.
- **Instant `.zip` Runner, Import & itch.io-Ready Export**:
  - Click **▶ Run .zip** (or drag and drop a `.zip` onto the Library) to unpack and launch any web game archive immediately in Play Mode—even large archives that exceed `localStorage` limits, with an optional **Save to Library** button.
  - Launch remote `.zip` archives directly via URL query parameter: `index.html?zip=https://example.com/game.zip`.
  - Smart entry-point detection (`index.html`, nested `dist/index.html`, or any `.html` file), CSS `url()`/`@import` rewriting, binary asset auto-detection (`.wasm`, audio, video, fonts, models), and a built-in offline ZIP reader fallback when the JSZip CDN is unavailable.
  - Automatically strips wrapping root folders and ignores `__MACOSX/` and `.DS_Store`.
  - Export clean `.zip` bundles ready for upload to itch.io, or export a single standalone `.html` build.
- **Studio Workspace**:
  - Drag-and-drop File Explorer with multi-file upload and inline binary asset previews (images & audio).
  - Line-numbered code editor with `Ctrl+S` save & auto-run.
  - Viewport presets (`Fit`, `16:9`, `4:3`, `Mobile`), live FPS counter, toggleable On-Screen Gamepad, and collapsible Debug Console.
- **Pre-Loaded Demo Games**: Includes **Neon Invaders** (6-file ES module arcade shooter with Web Audio SFX) and **Cyber Maze** (multi-file maze loading `data/levels.json` via `fetch()`).

## Quick Start

1. Open `index.html` directly in any modern browser, **or**
2. Deploy instantly to **GitHub Pages**:
   - Push this repository to GitHub.
   - Go to **Settings -> Pages**.
   - Under **Source**, select your main branch and `/ (root)`.
   - Save and visit your live ArcadeForge URL!

## Tech Stack

- Pure HTML5, CSS3, and Vanilla JavaScript (zero build step)
- [JSZip](https://stuk.github.io/jszip/) (loaded via CDN for `.zip` import/export)

## License

MIT License — see [LICENSE](./LICENSE).
