import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, RefreshCcw, X } from "lucide-react";

// Camera inside the page (no hand-off to the phone's camera app, which shows
// a black screen on some Android phones). Returns a JPEG File.

function cameraErrorMessage(error) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "HOKADA isn't allowed to use your camera. Tap the icon next to the web address, allow Camera, then try again. Or close this and use Choose from gallery.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "We couldn't find a camera on this phone. Close this and use Choose from gallery.";
  }
  if (name === "NotReadableError") {
    return "Another app is using the camera. Close other camera apps and try again, or use Choose from gallery.";
  }
  return "The camera didn't start. Close this and use Choose from gallery.";
}

export default function CameraCapture({ facing = "environment", title, onCapture, onClose }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [mode, setMode] = useState(facing);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function start() {
      setReady(false);
      setError("");
      streamRef.current?.getTracks().forEach((track) => track.stop());
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 1280 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play().catch(() => {});
        setReady(true);
      } catch (startError) {
        if (!cancelled) setError(cameraErrorMessage(startError));
      }
    }
    start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [mode]);

  function snap() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        onCapture(new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.9
    );
  }

  // Rendered on <body> so no parent layout can stretch it or push the buttons off screen.
  return createPortal(
    <div className="camera-capture" role="dialog" aria-modal="true" aria-label={title}>
      <div className="camera-capture-top">
        <strong>{title}</strong>
        <button type="button" onClick={onClose} aria-label="Close camera">
          <X size={22} />
        </button>
      </div>
      <div className="camera-capture-view">
        <video ref={videoRef} playsInline muted autoPlay className={mode === "user" ? "mirrored" : ""} />
        {!ready && !error && <p className="camera-capture-status">Starting camera…</p>}
        {error && <p className="camera-capture-status error">{error}</p>}
      </div>
      <div className="camera-capture-controls">
        <button
          type="button"
          className="camera-capture-switch"
          onClick={() => setMode((current) => (current === "user" ? "environment" : "user"))}
          aria-label="Switch camera"
        >
          <RefreshCcw size={22} />
        </button>
        <button type="button" className="camera-capture-shutter" onClick={snap} disabled={!ready} aria-label="Take photo">
          <Camera size={26} />
        </button>
        <span className="camera-capture-spacer" />
      </div>
    </div>,
    document.body
  );
}
