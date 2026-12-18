// Web-app plumbing: offline cache through a service worker and a request for
// persistent storage, so the browser does not evict the library (localStorage
// and IndexedDB) under storage pressure. Skipped inside Electron, where the
// library lives on disk, and in development, where caching would hide edits.
export function registerWebApp() {
  if (typeof window === "undefined" || window.orquestraDesktop) return;
  if (location.hash === "#audience" || location.hash === "#operator") return;
  void navigator.storage?.persist?.().catch(() => {});
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  if (location.protocol !== "https:" && location.hostname !== "localhost") return;
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
  });
}
