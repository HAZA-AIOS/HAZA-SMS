/** Browser-only camera access shared by staff and student capture. */
export async function requestBiometricCamera(): Promise<MediaStream> {
  if (!window.isSecureContext) {
    throw new Error("Camera access requires HTTPS. Open https://thementorschools.com directly in your browser.");
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser cannot access a camera. Open the school site in an updated Chrome, Edge or Safari browser.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "user" }, width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
  } catch (error) {
    // A device may reject preferred constraints but still provide a usable camera.
    if (error instanceof Error && error.name === "OverconstrainedError") {
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    throw error;
  }
}

export function biometricCameraError(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was blocked. Allow Camera for this school site in your browser's site settings and your device's app permissions, then tap Start camera again. If opened inside another app, open this page directly in Chrome, Edge or Safari.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found. Connect or enable a camera, then tap Start camera again.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "The camera could not start. Close other apps or tabs using it, check your device camera settings, then try again.";
  }
  return error instanceof Error ? error.message : "Camera access failed. Check camera permissions and try again.";
}
