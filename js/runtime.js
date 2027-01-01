/**
 * ArcadeForge Multi-File Runtime Engine
 * Bundles virtual project files into Blob URLs, rewrites relative ES module imports & CSS url(),
 * intercepts fetch/XHR/Image/Audio paths, and forwards console logs + FPS to the parent IDE.
 */
window.ArcadeRuntime = (() => {
  let activeBlobUrls = [];

  function revokeAll() {
    for (const url of activeBlobUrls) {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }
    activeBlobUrls = [];
  }

  function guessMime(path) {
    const ext = (path.split(".").pop() || "").toLowerCase();
    const map = {
      html: "text/html",
      htm: "text/html",
      js: "application/javascript",
      mjs: "application/javascript",
      css: "text/css",
      json: "application/json",
      svg: "image/svg+xml",
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      gif: "image/gif",
      webp: "image/webp",
      ico: "image/x-icon",
      mp3: "audio/mpeg",
      wav: "audio/wav",
      ogg: "audio/ogg",
      m4a: "audio/mp4",
      mp4: "video/mp4",
      webm: "video/webm",
      wasm: "application/wasm",
      txt: "text/plain",
      glsl: "text/plain",
      vert: "text/plain",
      frag: "text/plain",
      woff: "font/woff",
      woff2: "font/woff2",
      ttf: "font/ttf",
    };
    return map[ext] || "application/octet-stream";
  }

  function isTextPath(path) {
    const ext = (path.split(".").pop() || "").toLowerCase();
    return [
      "html", "htm", "js", "mjs", "css", "json", "txt", "md", "svg",
      "xml", "csv", "glsl", "vert", "frag", "ts", "jsx", "map"
    ].includes(ext);
  }

  function normalizePath(p) {
    if (!p) return "";
    let clean = p.split("?")[0].split("#")[0].replace(/\\/g, "/");
    clean = clean.replace(/^\.\//, "").replace(/^\/+/, "");
    const parts = [];
    for (const seg of clean.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    return parts.join("/");
  }

  function resolveRelative(baseFile, target) {
    if (!target || /^(https?:|data:|blob:|mailto:|javascript:|#)/i.test(target)) {
      return null;
    }
    if (target.startsWith("/")) {
      return normalizePath(target);
    }
    const dir = baseFile.includes("/") ? baseFile.slice(0, baseFile.lastIndexOf("/") + 1) : "";
    return normalizePath(dir + target);
  }

  function dataUrlToBlob(dataUrl, fallbackType) {
    const parts = dataUrl.split(",");
    const meta = parts[0] || "";
    const b64 = parts[1] || "";
    const mimeMatch = meta.match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : (fallbackType || "application/octet-stream");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function detectEntryFile(files, preferred) {
    const paths = Object.keys(files);
    if (preferred && files[preferred]) return preferred;
    const htmls = paths.filter((p) => /\.html?$/i.test(p));
    if (htmls.length) {
      const rootIndex = htmls.find((p) => p.toLowerCase() === "index.html");
      if (rootIndex) return rootIndex;
      const anyIndex = htmls.find((p) => p.toLowerCase().endsWith("/index.html"));
      if (anyIndex) return anyIndex;
      return htmls.sort((a, b) => a.length - b.length)[0];
    }
    return "__auto_index__.html";
  }

  function buildAutoHtml(files) {
    const paths = Object.keys(files).sort();
    const cssFiles = paths.filter((p) => /\.css$/i.test(p));
    const jsFiles = paths.filter((p) => /\.(m?js)$/i.test(p));

    // Prefer a single main entry script if ES modules are used, otherwise load all JS files
    const usesModules = jsFiles.some((p) => {
      const c = files[p].content || "";
      return /\b(import|export)\b/.test(c);
    });

    let scriptTags = "";
    if (usesModules) {
      const mainCandidate =
        jsFiles.find((p) => /^(main|index|game|app)\.m?js$/i.test(p.split("/").pop())) ||
        jsFiles[0];
      if (mainCandidate) {
        scriptTags = `<script type="module" src="./${mainCandidate}"><\/script>`;
      }
    } else {
      scriptTags = jsFiles.map((p) => `<script src="./${p}"><\/script>`).join("\n  ");
    }

    const cssTags = cssFiles.map((p) => `<link rel="stylesheet" href="./${p}" />`).join("\n  ");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ArcadeForge Game</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; color: #fff; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    canvas { max-width: 100%; max-height: 100%; display: block; }
  </style>
  ${cssTags}
</head>
<body>
  ${scriptTags}
</body>
</html>`;
  }

  function buildRuntimeBridgeScript(blobMap, entryFile) {
    const safeMapJson = JSON.stringify(blobMap).replace(/<\/script/gi, "<\\/script");
    const safeEntry = JSON.stringify(entryFile);

    return `<script>
(function() {
  const __AF_MAP__ = ${safeMapJson};
  const __AF_ENTRY__ = ${safeEntry};
  const __AF_BASE_DIR__ = __AF_ENTRY__.includes("/") ? __AF_ENTRY__.slice(0, __AF_ENTRY__.lastIndexOf("/") + 1) : "";

  function __afNorm(p) {
    if (!p || typeof p !== "string") return "";
    let c = p.split("?")[0].split("#")[0].replace(/\\\\/g, "/");
    c = c.replace(/^\\.\\//, "").replace(/^\\/+/, "");
    const out = [];
    for (const seg of c.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") out.pop();
      else out.push(seg);
    }
    return out.join("/");
  }

  function __afResolve(url) {
    if (!url || typeof url !== "string") return url;
    if (/^(https?:|data:|blob:|about:|javascript:)/i.test(url)) return url;
    const direct = __afNorm(url);
    if (__AF_MAP__[direct]) return __AF_MAP__[direct];
    const rel = __afNorm(__AF_BASE_DIR__ + url);
    if (__AF_MAP__[rel]) return __AF_MAP__[rel];
    return url;
  }

  // Intercept fetch()
  const origFetch = window.fetch.bind(window);
  window.fetch = function(input, init) {
    if (typeof input === "string") {
      return origFetch(__afResolve(input), init);
    }
    if (input && typeof input.url === "string") {
      const resolved = __afResolve(input.url);
      if (resolved !== input.url) {
        return origFetch(new Request(resolved, input), init);
      }
    }
    return origFetch(input, init);
  };

  // Intercept XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    return origOpen.call(this, method, __afResolve(url), ...rest);
  };

  // Intercept Image / Audio / Media src assignments
  function patchSrcProp(proto) {
    if (!proto) return;
    const desc = Object.getOwnPropertyDescriptor(proto, "src");
    if (desc && desc.set) {
      Object.defineProperty(proto, "src", {
        get: desc.get,
        set(val) { desc.set.call(this, __afResolve(val)); },
        configurable: true,
        enumerable: true
      });
    }
  }
  patchSrcProp(HTMLImageElement.prototype);
  patchSrcProp(HTMLMediaElement.prototype);
  patchSrcProp(HTMLScriptElement.prototype);

  const origAudio = window.Audio;
  if (origAudio) {
    window.Audio = function(src) {
      return new origAudio(src ? __afResolve(src) : undefined);
    };
    window.Audio.prototype = origAudio.prototype;
  }

  const origSetAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, value) {
    if ((name === "src" || name === "href") && typeof value === "string") {
      return origSetAttr.call(this, name, __afResolve(value));
    }
    return origSetAttr.call(this, name, value);
  };

  // Console & Error forwarding
  function sendLog(level, args) {
    try {
      const text = Array.from(args).map((a) => {
        if (a instanceof Error) return a.stack || a.message;
        if (typeof a === "object" && a !== null) {
          try { return JSON.stringify(a); } catch (_) { return String(a); }
        }
        return String(a);
      }).join(" ");
      window.parent.postMessage({ type: "af-console", level, text }, "*");
    } catch (_) {}
  }

  ["log", "info", "warn", "error"].forEach((lvl) => {
    const orig = console[lvl].bind(console);
    console[lvl] = function(...args) {
      sendLog(lvl, args);
      return orig(...args);
    };
  });

  window.addEventListener("error", (e) => {
    sendLog("error", [e.message + (e.lineno ? " (line " + e.lineno + ")" : "")]);
  });
  window.addEventListener("unhandledrejection", (e) => {
    sendLog("error", ["Unhandled Promise Rejection:", e.reason]);
  });

  // Virtual gamepad keyboard forwarding
  window.addEventListener("message", (e) => {
    if (!e.data || e.data.type !== "af-key") return;
    const evt = new KeyboardEvent(e.data.eventType, {
      key: e.data.key,
      code: e.data.code,
      bubbles: true,
      cancelable: true
    });
    window.dispatchEvent(evt);
    document.dispatchEvent(evt);
  });

  // Live FPS monitor
  let frames = 0;
  let last = performance.now();
  function tick(now) {
    frames++;
    if (now - last >= 1000) {
      const fps = Math.round((frames * 1000) / (now - last));
      try { window.parent.postMessage({ type: "af-fps", fps }, "*"); } catch (_) {}
      frames = 0;
      last = now;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
<\/script>`;
  }

  function rewriteCss(cssText, cssPath, blobMap) {
    return cssText.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (match, quote, rawUrl) => {
      const resolved = resolveRelative(cssPath, rawUrl.trim());
      if (resolved && blobMap[resolved]) {
        return `url("${blobMap[resolved]}")`;
      }
      return match;
    });
  }

  function rewriteJsImports(jsText, jsPath, blobMap) {
    // Static import/export ... from '...'
    let out = jsText.replace(
      /(from\s+['"])([^'"]+)(['"])/g,
      (match, pre, spec, post) => {
        const resolved = resolveRelative(jsPath, spec);
        if (resolved && blobMap[resolved]) return pre + blobMap[resolved] + post;
        if (resolved && blobMap[resolved + ".js"]) return pre + blobMap[resolved + ".js"] + post;
        return match;
      }
    );
    // Side-effect import '...'
    out = out.replace(
      /(^|[;\n])(\s*import\s+['"])([^'"]+)(['"])/g,
      (match, lead, pre, spec, post) => {
        const resolved = resolveRelative(jsPath, spec);
        if (resolved && blobMap[resolved]) return lead + pre + blobMap[resolved] + post;
        if (resolved && blobMap[resolved + ".js"]) return lead + pre + blobMap[resolved + ".js"] + post;
        return match;
      }
    );
    // Dynamic import('...')
    out = out.replace(
      /(import\s*\(\s*['"])([^'"]+)(['"]\s*\))/g,
      (match, pre, spec, post) => {
        const resolved = resolveRelative(jsPath, spec);
        if (resolved && blobMap[resolved]) return pre + blobMap[resolved] + post;
        if (resolved && blobMap[resolved + ".js"]) return pre + blobMap[resolved + ".js"] + post;
        return match;
      }
    );
    return out;
  }

  function rewriteHtml(htmlText, entryPath, blobMap, bridgeScript) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText, "text/html");

    // Rewrite link hrefs
    doc.querySelectorAll("link[href]").forEach((el) => {
      const resolved = resolveRelative(entryPath, el.getAttribute("href"));
      if (resolved && blobMap[resolved]) el.setAttribute("href", blobMap[resolved]);
    });

    // Rewrite script srcs and inline module scripts
    doc.querySelectorAll("script").forEach((el) => {
      const src = el.getAttribute("src");
      if (src) {
        const resolved = resolveRelative(entryPath, src);
        if (resolved && blobMap[resolved]) el.setAttribute("src", blobMap[resolved]);
      } else if (el.textContent && (el.type === "module" || /\bimport\b/.test(el.textContent))) {
        el.textContent = rewriteJsImports(el.textContent, entryPath, blobMap);
      }
    });

    // Rewrite img, audio, video, source srcs
    doc.querySelectorAll("[src]").forEach((el) => {
      if (el.tagName === "SCRIPT") return;
      const resolved = resolveRelative(entryPath, el.getAttribute("src"));
      if (resolved && blobMap[resolved]) el.setAttribute("src", blobMap[resolved]);
    });

    // Rewrite inline <style> url()
    doc.querySelectorAll("style").forEach((el) => {
      el.textContent = rewriteCss(el.textContent || "", entryPath, blobMap);
    });

    const serialized = "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
    if (/<head[^>]*>/i.test(serialized)) {
      return serialized.replace(/<head[^>]*>/i, (m) => m + "\n" + bridgeScript);
    }
    return bridgeScript + "\n" + serialized;
  }

  function compileProject(game) {
    revokeAll();
    const files = game.files || {};
    const entryFile = detectEntryFile(files, game.entryFile);
    const blobMap = {};

    const paths = Object.keys(files);

    // Pass 1: Non-JS, non-CSS assets (images, audio, json, wasm, etc.)
    for (const p of paths) {
      if (/\.(m?js|css|html?)$/i.test(p)) continue;
      const f = files[p];
      const mime = f.type || guessMime(p);
      const blob = f.isBinary
        ? dataUrlToBlob(f.content, mime)
        : new Blob([f.content || ""], { type: mime });
      const url = URL.createObjectURL(blob);
      activeBlobUrls.push(url);
      blobMap[p] = url;
    }

    // Pass 2: CSS files (with url() rewritten to asset blobs)
    for (const p of paths) {
      if (!/\.css$/i.test(p)) continue;
      const f = files[p];
      const rewritten = rewriteCss(f.content || "", p, blobMap);
      const url = URL.createObjectURL(new Blob([rewritten], { type: "text/css" }));
      activeBlobUrls.push(url);
      blobMap[p] = url;
    }

    // Pass 3: JS files (2 passes so nested relative ES module imports resolve cleanly)
    const jsPaths = paths.filter((p) => /\.m?js$/i.test(p));
    for (let pass = 0; pass < 2; pass++) {
      for (const p of jsPaths) {
        const f = files[p];
        const rewritten = rewriteJsImports(f.content || "", p, blobMap);
        const url = URL.createObjectURL(new Blob([rewritten], { type: "application/javascript" }));
        activeBlobUrls.push(url);
        blobMap[p] = url;
      }
    }

    // Pass 4: Entry HTML
    const rawHtml =
      entryFile === "__auto_index__.html"
        ? buildAutoHtml(files)
        : (files[entryFile] ? files[entryFile].content : buildAutoHtml(files));

    const bridgeScript = buildRuntimeBridgeScript(blobMap, entryFile);
    const finalHtml = rewriteHtml(rawHtml, entryFile, blobMap, bridgeScript);
    const entryBlobUrl = URL.createObjectURL(new Blob([finalHtml], { type: "text/html" }));
    activeBlobUrls.push(entryBlobUrl);

    return { entryBlobUrl, entryFile };
  }

  /**
   * Build a standalone single-file HTML export with all assets inlined as data URLs
   */
  function buildStandaloneHtml(game) {
    const files = game.files || {};
    const entryFile = detectEntryFile(files, game.entryFile);
    const dataMap = {};

    for (const [p, f] of Object.entries(files)) {
      if (f.isBinary) {
        dataMap[p] = f.content;
      } else {
        const mime = f.type || guessMime(p);
        const b64 = btoa(unescape(encodeURIComponent(f.content || "")));
        dataMap[p] = `data:${mime};base64,${b64}`;
      }
    }

    const rawHtml =
      entryFile === "__auto_index__.html"
        ? buildAutoHtml(files)
        : (files[entryFile] ? files[entryFile].content : buildAutoHtml(files));

    const bridgeScript = buildRuntimeBridgeScript(dataMap, entryFile);
    return rewriteHtml(rawHtml, entryFile, dataMap, bridgeScript);
  }

  return {
    compileProject,
    buildStandaloneHtml,
    revokeAll,
    guessMime,
    isTextPath,
    normalizePath,
    detectEntryFile,
  };
})();
