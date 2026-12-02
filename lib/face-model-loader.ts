type FaceApi = typeof import("@vladmandic/face-api");
let pending: Promise<FaceApi> | null = null;

/** Load the upstream self-contained browser build from a stable same-origin URL.
 * Avoid hashed dynamic module dependency graphs on long-lived mobile sessions. */
export function loadFaceApi(): Promise<FaceApi> {
  const host = window as typeof window & { faceapi?: FaceApi };
  if (host.faceapi) return Promise.resolve(host.faceapi);
  if (pending) return pending;
  pending = new Promise<FaceApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/vendor/face-api-1.7.15.js";
    script.async = true;
    const timer = window.setTimeout(() => fail(), 60000);
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      pending = null;
      reject(new Error("Face recognition could not load. Check your internet connection, refresh this page and tap Start camera again."));
    }
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timer);
      if (!host.faceapi?.nets) { fail(); return; }
      resolve(host.faceapi);
    };
    document.head.appendChild(script);
  });
  return pending;
}
