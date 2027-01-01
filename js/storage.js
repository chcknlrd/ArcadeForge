/**
 * ArcadeForge IndexedDB Storage
 * Stores multiple multi-file games (including binary assets like PNG/MP3/WAV) locally in the browser.
 * Zero preloaded content — starts completely empty.
 */
window.ArcadeStorage = (() => {
  const DB_NAME = "ArcadeForgeDB";
  const DB_VERSION = 1;
  const STORE_NAME = "games";

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function listGames() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const games = (req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(games);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getGame(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveGame(game) {
    const db = await openDB();
    const record = {
      ...game,
      updatedAt: Date.now(),
      createdAt: game.createdAt || Date.now(),
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function deleteGame(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function generateId() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return "game-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9);
  }

  return {
    listGames,
    getGame,
    saveGame,
    deleteGame,
    generateId,
  };
})();
