/**
 * ArcadeForge Main Application Controller
 * - Zero preloaded games
 * - One-click Mac Finder file/folder selection that immediately loads and runs your game
 * - Drag & drop files or folders anywhere
 * - Persistent multi-game library via IndexedDB
 */
(() => {
  const $ = (id) => document.getElementById(id);

  // State
  let games = [];
  let currentGame = null;
  let selectedFilePath = null;
  let viewMode = "play"; // 'play' | 'studio'
  let errorCount = 0;
  let isRunning = false;
  let dirtyEditor = false;

  // DOM Elements
  const libraryView = $("library-view");
  const workspaceView = $("workspace-view");
  const emptyState = $("empty-state");
  const gamesGrid = $("games-grid");

  const activeProjectBar = $("active-project-bar");
  const projectTitleInput = $("project-title-input");
  const modeSwitcher = $("mode-switcher");
  const btnModePlay = $("btn-mode-play");
  const btnModeStudio = $("btn-mode-studio");

  const quickFilesInput = $("quick-files-input");
  const quickFolderInput = $("quick-folder-input");
  const projectFilesInput = $("project-files-input");
  const projectFolderInput = $("project-folder-input");
  const importJsonInput = $("import-json-input");

  const fileTreeEl = $("file-tree");
  const entryFileSelect = $("entry-file-select");
  const currentFileLabel = $("current-file-label");
  const saveStatusEl = $("save-status");
  const codeEditorWrap = $("code-editor-wrap");
  const codeEditor = $("code-editor");
  const lineNumbers = $("line-numbers");
  const assetPreviewWrap = $("asset-preview-wrap");
  const editorEmptyWrap = $("editor-empty-wrap");

  const gameIframe = $("game-iframe");
  const stageFrameWrap = $("stage-frame-wrap");
  const stageStoppedOverlay = $("stage-stopped-overlay");
  const fpsBadge = $("fps-badge");
  const viewportPreset = $("viewport-preset");
  const gamepadBar = $("gamepad-bar");
  const consoleDrawer = $("console-drawer");
  const consoleOutput = $("console-output");
  const consoleErrorCount = $("console-error-count");
  const dropOverlay = $("drop-overlay");
  const dropOverlayHint = $("drop-overlay-hint");
  const toastContainer = $("toast-container");

  // Toast helper
  function showToast(msg, type = "info") {
    const el = document.createElement("div");
    el.className = "toast" + (type === "success" ? " toast-success" : type === "error" ? " toast-error" : "");
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 2800);
  }

  // File Reading Helpers
  function readFileObject(file, customPath) {
    return new Promise((resolve, reject) => {
      const rawPath = customPath || file.webkitRelativePath || file.name;
      const path = ArcadeRuntime.normalizePath(rawPath);
      const isText = ArcadeRuntime.isTextPath(path) || (file.type && file.type.startsWith("text/"));
      const reader = new FileReader();

      reader.onload = () => {
        resolve({
          name: path.split("/").pop(),
          path,
          type: file.type || ArcadeRuntime.guessMime(path),
          isBinary: !isText,
          content: reader.result,
        });
      };
      reader.onerror = () => reject(reader.error);

      if (isText) reader.readAsText(file);
      else reader.readAsDataURL(file);
    });
  }

  async function readFileListToMap(fileList) {
    const arr = Array.from(fileList).filter((f) => {
      const name = f.name || "";
      // Skip macOS hidden metadata files
      return name !== ".DS_Store" && !name.startsWith("._");
    });

    // If all files share a single top-level folder (from folder picker), strip that common root folder
    let commonRoot = null;
    const relPaths = arr.map((f) => f.webkitRelativePath || "").filter(Boolean);
    if (relPaths.length === arr.length && relPaths.length > 0) {
      const firstRoot = relPaths[0].split("/")[0];
      if (relPaths.every((p) => p.startsWith(firstRoot + "/"))) {
        commonRoot = firstRoot;
      }
    }

    const fileMap = {};
    for (const f of arr) {
      let rel = f.webkitRelativePath || f.name;
      if (commonRoot && rel.startsWith(commonRoot + "/")) {
        rel = rel.slice(commonRoot.length + 1);
      }
      const parsed = await readFileObject(f, rel);
      if (parsed.path) fileMap[parsed.path] = parsed;
    }

    return { fileMap, suggestedName: commonRoot };
  }

  // Recursive Drag & Drop folder reader
  async function readDataTransferItems(items) {
    const files = [];

    async function traverse(entry, prefix = "") {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        if (file.name !== ".DS_Store" && !file.name.startsWith("._")) {
          files.push({ file, path: prefix + file.name });
        }
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        let batch = [];
        do {
          batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          for (const child of batch) {
            await traverse(child, prefix + entry.name + "/");
          }
        } while (batch.length > 0);
      }
    }

    const entries = [];
    for (const item of Array.from(items)) {
      if (item.webkitGetAsEntry) {
        const entry = item.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }

    let suggestedName = null;
    if (entries.length === 1 && entries[0].isDirectory) {
      suggestedName = entries[0].name;
      const reader = entries[0].createReader();
      let batch = [];
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const child of batch) {
          await traverse(child, "");
        }
      } while (batch.length > 0);
    } else {
      for (const entry of entries) {
        await traverse(entry, "");
      }
    }

    const fileMap = {};
    for (const item of files) {
      const parsed = await readFileObject(item.file, item.path);
      if (parsed.path) fileMap[parsed.path] = parsed;
    }
    return { fileMap, suggestedName };
  }

  // Create & immediately launch a game from selected files/folder
  async function createAndRunFromFiles(fileMap, suggestedName) {
    const paths = Object.keys(fileMap);
    if (!paths.length) {
      showToast("No valid files were selected.", "error");
      return;
    }

    let name = suggestedName;
    if (!name) {
      const firstFile = paths.find((p) => /\.html?$/i.test(p)) || paths[0];
      name = firstFile.split("/").pop().replace(/\.[^.]+$/, "") || "Untitled Game";
    }

    const entryFile = ArcadeRuntime.detectEntryFile(fileMap);
    const newGame = {
      id: ArcadeStorage.generateId(),
      name,
      entryFile: entryFile === "__auto_index__.html" ? "" : entryFile,
      files: fileMap,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    await ArcadeStorage.saveGame(newGame);
    await refreshLibrary();
    openGame(newGame.id, "play", true);
    showToast(`Loaded "${name}" (${paths.length} file${paths.length === 1 ? "" : "s"}) and started!`, "success");
  }

  // Add files into the currently open game and re-run
  async function addFilesToCurrentGame(fileMap) {
    if (!currentGame) return;
    const count = Object.keys(fileMap).length;
    if (!count) return;

    currentGame.files = { ...currentGame.files, ...fileMap };
    if (!currentGame.entryFile || !currentGame.files[currentGame.entryFile]) {
      const detected = ArcadeRuntime.detectEntryFile(currentGame.files);
      currentGame.entryFile = detected === "__auto_index__.html" ? "" : detected;
    }

    await ArcadeStorage.saveGame(currentGame);
    renderFileTree();
    renderEntrySelect();
    if (!selectedFilePath) {
      const first = Object.keys(currentGame.files).sort()[0];
      if (first) selectFile(first);
    }
    runCurrentGame();
    showToast(`Added ${count} file${count === 1 ? "" : "s"} & restarted`, "success");
  }

  // Library Rendering
  async function refreshLibrary() {
    games = await ArcadeStorage.listGames();
    renderLibrary();
  }

  function formatDate(ts) {
    if (!ts) return "";
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function renderLibrary() {
    gamesGrid.innerHTML = "";
    if (!games.length) {
      emptyState.classList.remove("hidden");
      gamesGrid.classList.add("hidden");
      return;
    }

    emptyState.classList.add("hidden");
    gamesGrid.classList.remove("hidden");

    for (const g of games) {
      const fileCount = Object.keys(g.files || {}).length;
      const card = document.createElement("article");
      card.className = "game-card";
      card.innerHTML = `
        <div class="game-card-top">
          <div class="game-card-title"></div>
        </div>
        <div class="game-card-meta">
          <span>📄 ${fileCount} file${fileCount === 1 ? "" : "s"}</span>
          <span>🕒 ${formatDate(g.updatedAt)}</span>
        </div>
        <div class="game-card-actions">
          <button class="btn btn-success btn-sm" data-action="play">▶ Play</button>
          <button class="btn btn-secondary btn-sm" data-action="studio">Edit</button>
          <button class="btn btn-secondary btn-sm" data-action="duplicate">Copy</button>
          <button class="btn btn-danger btn-sm" data-action="delete">Delete</button>
        </div>
      `;
      card.querySelector(".game-card-title").textContent = g.name || "Untitled Game";

      card.querySelector('[data-action="play"]').addEventListener("click", () => openGame(g.id, "play", true));
      card.querySelector('[data-action="studio"]').addEventListener("click", () => openGame(g.id, "studio", true));
      card.querySelector('[data-action="duplicate"]').addEventListener("click", async () => {
        const copy = {
          ...structuredClone(g),
          id: ArcadeStorage.generateId(),
          name: (g.name || "Game") + " (Copy)",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await ArcadeStorage.saveGame(copy);
        await refreshLibrary();
        showToast(`Duplicated "${g.name}"`, "success");
      });
      card.querySelector('[data-action="delete"]').addEventListener("click", async () => {
        if (!confirm(`Delete "${g.name}"? This cannot be undone.`)) return;
        await ArcadeStorage.deleteGame(g.id);
        await refreshLibrary();
        showToast(`Deleted "${g.name}"`);
      });

      gamesGrid.appendChild(card);
    }
  }

  // Navigation
  function showLibraryView() {
    stopCurrentGame();
    currentGame = null;
    selectedFilePath = null;
    workspaceView.classList.add("hidden");
    libraryView.classList.remove("hidden");
    activeProjectBar.classList.add("hidden");
    modeSwitcher.classList.add("hidden");
    refreshLibrary();
  }

  async function openGame(id, mode = "play", autoRun = true) {
    const g = await ArcadeStorage.getGame(id);
    if (!g) return;
    currentGame = g;
    selectedFilePath = null;
    dirtyEditor = false;

    projectTitleInput.value = g.name || "Untitled Game";
    libraryView.classList.add("hidden");
    workspaceView.classList.remove("hidden");
    activeProjectBar.classList.remove("hidden");
    modeSwitcher.classList.remove("hidden");

    setWorkspaceMode(mode);
    renderEntrySelect();
    renderFileTree();

    const filePaths = Object.keys(g.files || {}).sort();
    if (filePaths.length) {
      const initial = g.entryFile && g.files[g.entryFile] ? g.entryFile : filePaths[0];
      selectFile(initial);
    } else {
      showEmptyEditor();
    }

    clearConsole();
    if (autoRun) runCurrentGame();
  }

  function setWorkspaceMode(mode) {
    viewMode = mode;
    workspaceView.classList.toggle("mode-play", mode === "play");
    btnModePlay.classList.toggle("active", mode === "play");
    btnModeStudio.classList.toggle("active", mode === "studio");
  }

  // Entry Selector & File Tree
  function renderEntrySelect() {
    entryFileSelect.innerHTML = "";
    const autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = "Auto-detect";
    entryFileSelect.appendChild(autoOpt);

    const htmlPaths = Object.keys(currentGame.files || {})
      .filter((p) => /\.html?$/i.test(p))
      .sort();

    for (const p of htmlPaths) {
      const opt = document.createElement("option");
      opt.value = p;
      opt.textContent = p;
      entryFileSelect.appendChild(opt);
    }
    entryFileSelect.value = currentGame.entryFile || "";
  }

  function renderFileTree() {
    fileTreeEl.innerHTML = "";
    const paths = Object.keys(currentGame.files || {}).sort();

    if (!paths.length) {
      fileTreeEl.innerHTML = `<div style="padding:12px;color:var(--text-2);font-size:12px;">No files yet. Click +📄 or ⬆📄 above to add files.</div>`;
      return;
    }

    for (const p of paths) {
      const row = document.createElement("div");
      row.className = "file-item" + (p === selectedFilePath ? " active" : "");

      const icon = /\.html?$/i.test(p)
        ? "🌐"
        : /\.css$/i.test(p)
        ? "🎨"
        : /\.m?js$/i.test(p)
        ? "⚡"
        : /\.(png|jpe?g|gif|webp|svg)$/i.test(p)
        ? "🖼️"
        : /\.(mp3|wav|ogg|m4a)$/i.test(p)
        ? "🔊"
        : "📄";

      const nameSpan = document.createElement("span");
      nameSpan.className = "file-item-name";
      nameSpan.textContent = `${icon} ${p}`;
      nameSpan.title = p;

      const delBtn = document.createElement("button");
      delBtn.className = "file-item-del";
      delBtn.textContent = "✕";
      delBtn.title = "Delete file";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!confirm(`Delete "${p}"?`)) return;
        delete currentGame.files[p];
        if (currentGame.entryFile === p) currentGame.entryFile = "";
        if (selectedFilePath === p) {
          selectedFilePath = null;
          showEmptyEditor();
        }
        await ArcadeStorage.saveGame(currentGame);
        renderEntrySelect();
        renderFileTree();
      });

      row.appendChild(nameSpan);
      row.appendChild(delBtn);
      row.addEventListener("click", () => selectFile(p));
      fileTreeEl.appendChild(row);
    }
  }

  // Editor & Asset Viewer
  function showEmptyEditor() {
    currentFileLabel.textContent = "No file selected";
    codeEditorWrap.classList.add("hidden");
    assetPreviewWrap.classList.add("hidden");
    editorEmptyWrap.classList.remove("hidden");
  }

  function updateLineNumbers() {
    const lines = codeEditor.value.split("\n").length;
    let out = "";
    for (let i = 1; i <= lines; i++) out += i + "\n";
    lineNumbers.textContent = out;
  }

  function selectFile(path) {
    if (!currentGame || !currentGame.files[path]) return;
    if (dirtyEditor && selectedFilePath && currentGame.files[selectedFilePath]) {
      currentGame.files[selectedFilePath].content = codeEditor.value;
      ArcadeStorage.saveGame(currentGame);
      dirtyEditor = false;
    }

    selectedFilePath = path;
    const file = currentGame.files[path];
    currentFileLabel.textContent = path;
    saveStatusEl.textContent = "Saved";
    renderFileTree();

    editorEmptyWrap.classList.add("hidden");

    if (file.isBinary) {
      codeEditorWrap.classList.add("hidden");
      assetPreviewWrap.classList.remove("hidden");
      assetPreviewWrap.innerHTML = "";

      if ((file.type || "").startsWith("image/")) {
        const img = document.createElement("img");
        img.src = file.content;
        img.alt = path;
        assetPreviewWrap.appendChild(img);
      } else if ((file.type || "").startsWith("audio/")) {
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = file.content;
        assetPreviewWrap.appendChild(audio);
      }

      const info = document.createElement("div");
      info.style.color = "var(--text-2)";
      info.style.fontSize = "12px";
      info.textContent = `${path} (${file.type || "binary asset"})`;
      assetPreviewWrap.appendChild(info);
    } else {
      assetPreviewWrap.classList.add("hidden");
      codeEditorWrap.classList.remove("hidden");
      codeEditor.value = file.content || "";
      updateLineNumbers();
      codeEditor.scrollTop = 0;
      lineNumbers.scrollTop = 0;
    }
  }

  async function saveCurrentEditorFile(andRun = false) {
    if (!currentGame) return;
    if (selectedFilePath && currentGame.files[selectedFilePath] && !currentGame.files[selectedFilePath].isBinary) {
      currentGame.files[selectedFilePath].content = codeEditor.value;
    }
    dirtyEditor = false;
    saveStatusEl.textContent = "Saved";
    await ArcadeStorage.saveGame(currentGame);
    if (andRun) runCurrentGame();
  }

  // Runner Controls
  function runCurrentGame() {
    if (!currentGame) return;
    const fileCount = Object.keys(currentGame.files || {}).length;
    if (!fileCount) {
      showToast("Add at least one file to run this game.", "error");
      return;
    }
    clearConsole();
    stageStoppedOverlay.classList.add("hidden");
    fpsBadge.textContent = "FPS: --";

    try {
      const { entryBlobUrl } = ArcadeRuntime.compileProject(currentGame);
      gameIframe.src = entryBlobUrl;
      isRunning = true;
      setTimeout(() => {
        try { gameIframe.focus(); } catch (_) {}
      }, 100);
    } catch (err) {
      appendConsole("error", "Runtime error: " + (err.message || err));
      showToast("Failed to run game. Check console.", "error");
    }
  }

  function stopCurrentGame() {
    isRunning = false;
    gameIframe.src = "about:blank";
    ArcadeRuntime.revokeAll();
    fpsBadge.textContent = "FPS: --";
    stageStoppedOverlay.classList.remove("hidden");
  }

  // Debug Console
  function clearConsole() {
    consoleOutput.innerHTML = "";
    errorCount = 0;
    consoleErrorCount.textContent = "0";
    consoleErrorCount.classList.add("hidden");
  }

  function appendConsole(level, text) {
    const row = document.createElement("div");
    row.className = `log-entry log-${level === "warn" ? "warn" : level === "error" ? "error" : "info"}`;
    const time = new Date().toLocaleTimeString([], { hour12: false });
    const tSpan = document.createElement("span");
    tSpan.className = "log-time";
    tSpan.textContent = `[${time}]`;
    const mSpan = document.createElement("span");
    mSpan.textContent = text;
    row.appendChild(tSpan);
    row.appendChild(mSpan);
    consoleOutput.appendChild(row);
    consoleOutput.scrollTop = consoleOutput.scrollHeight;

    if (level === "error") {
      errorCount++;
      consoleErrorCount.textContent = String(errorCount);
      consoleErrorCount.classList.remove("hidden");
    }
  }

  // Download helper
  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Event Listeners — Native Mac File & Folder Pickers
  $("btn-quick-files").addEventListener("click", () => quickFilesInput.click());
  $("btn-quick-folder").addEventListener("click", () => quickFolderInput.click());
  $("btn-empty-files").addEventListener("click", () => quickFilesInput.click());
  $("btn-empty-folder").addEventListener("click", () => quickFolderInput.click());

  quickFilesInput.addEventListener("change", async (e) => {
    if (!e.target.files.length) return;
    const { fileMap, suggestedName } = await readFileListToMap(e.target.files);
    quickFilesInput.value = "";
    await createAndRunFromFiles(fileMap, suggestedName);
  });

  quickFolderInput.addEventListener("change", async (e) => {
    if (!e.target.files.length) return;
    const { fileMap, suggestedName } = await readFileListToMap(e.target.files);
    quickFolderInput.value = "";
    await createAndRunFromFiles(fileMap, suggestedName);
  });

  $("btn-add-files").addEventListener("click", () => projectFilesInput.click());
  $("btn-add-folder").addEventListener("click", () => projectFolderInput.click());

  projectFilesInput.addEventListener("change", async (e) => {
    if (!e.target.files.length) return;
    const { fileMap } = await readFileListToMap(e.target.files);
    projectFilesInput.value = "";
    await addFilesToCurrentGame(fileMap);
  });

  projectFolderInput.addEventListener("change", async (e) => {
    if (!e.target.files.length) return;
    const { fileMap } = await readFileListToMap(e.target.files);
    projectFolderInput.value = "";
    await addFilesToCurrentGame(fileMap);
  });

  // New Blank Game
  $("btn-new-empty").addEventListener("click", async () => {
    const name = prompt("Name your new game:", "My Game");
    if (!name) return;
    const game = {
      id: ArcadeStorage.generateId(),
      name: name.trim(),
      entryFile: "",
      files: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await ArcadeStorage.saveGame(game);
    await refreshLibrary();
    openGame(game.id, "studio", false);
    showToast(`Created blank game "${game.name}"`, "success");
  });

  // Import JSON
  $("btn-import-json").addEventListener("click", () => importJsonInput.click());
  importJsonInput.addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const text = await f.text();
      const data = JSON.parse(text);
      if (!data || typeof data.files !== "object") throw new Error("Invalid backup file");
      const imported = {
        id: ArcadeStorage.generateId(),
        name: data.name || f.name.replace(/\.json$/i, ""),
        entryFile: data.entryFile || "",
        files: data.files,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await ArcadeStorage.saveGame(imported);
      await refreshLibrary();
      openGame(imported.id, "play", true);
      showToast(`Imported "${imported.name}"`, "success");
    } catch (err) {
      showToast("Failed to import JSON: " + err.message, "error");
    } finally {
      importJsonInput.value = "";
    }
  });

  // New File inside Studio
  $("btn-new-file").addEventListener("click", async () => {
    if (!currentGame) return;
    const raw = prompt("Enter file path (e.g. index.html, js/player.js, style.css):");
    if (!raw) return;
    const path = ArcadeRuntime.normalizePath(raw.trim());
    if (!path) return;
    if (currentGame.files[path]) {
      showToast("File already exists.", "error");
      return;
    }
    currentGame.files[path] = {
      name: path.split("/").pop(),
      path,
      type: ArcadeRuntime.guessMime(path),
      isBinary: false,
      content: "",
    };
    await ArcadeStorage.saveGame(currentGame);
    renderEntrySelect();
    renderFileTree();
    selectFile(path);
  });

  // Workspace Controls
  $("btn-home").addEventListener("click", showLibraryView);
  btnModePlay.addEventListener("click", () => setWorkspaceMode("play"));
  btnModeStudio.addEventListener("click", () => setWorkspaceMode("studio"));

  projectTitleInput.addEventListener("change", async () => {
    if (!currentGame) return;
    currentGame.name = projectTitleInput.value.trim() || "Untitled Game";
    await ArcadeStorage.saveGame(currentGame);
  });

  entryFileSelect.addEventListener("change", async () => {
    if (!currentGame) return;
    currentGame.entryFile = entryFileSelect.value;
    await ArcadeStorage.saveGame(currentGame);
    runCurrentGame();
  });

  $("btn-save-run").addEventListener("click", () => saveCurrentEditorFile(true));
  $("btn-run-game").addEventListener("click", () => saveCurrentEditorFile(true));
  $("btn-overlay-run").addEventListener("click", () => saveCurrentEditorFile(true));
  $("btn-stop-game").addEventListener("click", stopCurrentGame);

  $("btn-export-html").addEventListener("click", () => {
    if (!currentGame) return;
    const html = ArcadeRuntime.buildStandaloneHtml(currentGame);
    const safeName = (currentGame.name || "game").replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
    triggerDownload(`${safeName}.html`, html, "text/html");
    showToast("Exported standalone HTML file!", "success");
  });

  $("btn-export-json").addEventListener("click", () => {
    if (!currentGame) return;
    const safeName = (currentGame.name || "game").replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
    triggerDownload(`${safeName}.json`, JSON.stringify(currentGame, null, 2), "application/json");
    showToast("Exported project JSON backup!", "success");
  });

  viewportPreset.addEventListener("change", () => {
    stageFrameWrap.className = "stage-frame-wrap preset-" + viewportPreset.value;
  });

  $("btn-toggle-gamepad").addEventListener("click", () => {
    gamepadBar.classList.toggle("hidden");
  });

  $("btn-toggle-console").addEventListener("click", () => {
    consoleDrawer.classList.toggle("hidden");
  });

  $("btn-clear-console").addEventListener("click", clearConsole);

  $("btn-fullscreen").addEventListener("click", () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      stageFrameWrap.requestFullscreen?.();
    }
  });

  // Code Editor events
  codeEditor.addEventListener("input", () => {
    dirtyEditor = true;
    saveStatusEl.textContent = "Unsaved";
    updateLineNumbers();
  });

  codeEditor.addEventListener("scroll", () => {
    lineNumbers.scrollTop = codeEditor.scrollTop;
  });

  codeEditor.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveCurrentEditorFile(true);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const start = codeEditor.selectionStart;
      const end = codeEditor.selectionEnd;
      codeEditor.value = codeEditor.value.slice(0, start) + "  " + codeEditor.value.slice(end);
      codeEditor.selectionStart = codeEditor.selectionEnd = start + 2;
      dirtyEditor = true;
      saveStatusEl.textContent = "Unsaved";
    }
  });

  // Virtual Gamepad forwarding
  document.querySelectorAll(".pad-btn").forEach((btn) => {
    const key = btn.dataset.key;
    const code = btn.dataset.code;
    const send = (eventType) => {
      if (!isRunning || !gameIframe.contentWindow) return;
      gameIframe.contentWindow.postMessage({ type: "af-key", eventType, key, code }, "*");
    };
    const down = (e) => { e.preventDefault(); btn.classList.add("pressed"); send("keydown"); };
    const up = (e) => { e.preventDefault(); btn.classList.remove("pressed"); send("keyup"); };

    btn.addEventListener("pointerdown", down);
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointerleave", up);
    btn.addEventListener("pointercancel", up);
  });

  // Messages from running iframe (console logs & FPS)
  window.addEventListener("message", (e) => {
    if (!e.data) return;
    if (e.data.type === "af-console") {
      appendConsole(e.data.level, e.data.text);
    } else if (e.data.type === "af-fps") {
      fpsBadge.textContent = `FPS: ${e.data.fps}`;
    }
  });

  // Global Drag & Drop
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth++;
    dropOverlayHint.textContent = currentGame
      ? `Release to add files to "${currentGame.name}" and re-run`
      : "Release to load and run your game immediately";
    dropOverlay.classList.remove("hidden");
  });

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });

  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.add("hidden");
  });

  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.add("hidden");

    let result;
    if (e.dataTransfer.items && e.dataTransfer.items.length) {
      result = await readDataTransferItems(e.dataTransfer.items);
    } else if (e.dataTransfer.files && e.dataTransfer.files.length) {
      result = await readFileListToMap(e.dataTransfer.files);
    } else {
      return;
    }

    if (currentGame) {
      await addFilesToCurrentGame(result.fileMap);
    } else {
      await createAndRunFromFiles(result.fileMap, result.suggestedName);
    }
  });

  // Init
  refreshLibrary();
})();
