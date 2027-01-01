# ArcadeForge — Local & GitHub Pages Multi-File Game Runner

A zero-dependency, browser-based multi-file game runner and studio built for HTML5/JavaScript games. Pick files or a folder directly from your Mac (or PC) and play immediately, with persistent multi-game storage powered by IndexedDB.

## Features
- **One-Click Mac File & Folder Launch**: Click **Select Files & Play** or **Select Folder & Play** to open Finder, pick your game files, and run them immediately.
- **Drag & Drop Support**: Drag files or entire folders directly onto the window.
- **Multi-File Runtime Engine**: Supports ES Modules (`import`/`export`), relative CSS `url(...)`, `fetch()`, `XMLHttpRequest`, `new Image()`, and `new Audio()` across nested folders.
- **Auto HTML Wrapper**: Even if you only select `.js` / `.css` files without an `index.html`, ArcadeForge automatically wraps and runs them.
- **Multi-Game Library**: Saves multiple games locally in your browser's IndexedDB (including images, sprites, audio, and JSON data).
- **Studio & Debug Tools**: Built-in code editor (`Cmd+S` / `Ctrl+S` to save & re-run), asset viewer, live FPS counter, debug console, viewport presets, fullscreen mode, on-screen gamepad, and standalone `.html` export.

## How to Host on GitHub Pages
1. Create a new repository on [GitHub](https://github.com/new).
2. Unzip `arcadeforge-github.zip` and upload all files (`index.html`, `.nojekyll`, `README.md`, `css/`, `js/`) to the root of your repository.
3. In your repository on GitHub, go to **Settings** → **Pages**.
4. Under **Build and deployment** → **Source**, select **Deploy from a branch**.
5. Choose the `main` branch and `/ (root)` folder, then click **Save**.
6. Wait ~1 minute and visit `https://<your-username>.github.io/<your-repo-name>/`.
