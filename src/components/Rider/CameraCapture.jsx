import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { permissionSteps } from "../../lib/permissionHelp";
import { Camera, ImageUp, RefreshCcw, X } from "lucide-react";

// Camera inside the page (no hand-off to the phone's camera app, which shows
// a black screen on some Android phones). Returns a JPEG File.

function cameraError(error) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return { blocked: true, text: "The camera is blocked for HOKADA. The quickest fix: tap Use phone's camera below." };
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return { text: "We couldn't find a camera here. Tap Choose from gallery below." };
  }
  if (name === "NotReadableError") {
    return { text: "Another app is using the camera. Close it and tap Try again, or tap Use phone's camera." };
  }
  return { text: "The camera didn't start. Tap Try again, or Use phone's camera." };
}

export default function CameraCapture({ facing = "environment", title, onCapture, onClose }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [mode, setMode] = useState(facing);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      setReady(false);
      setError(null);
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
        if (!cancelled) setError(cameraError(startError));
      }
    }
    start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [mode, attempt]);

  const pickFile = (event) => {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (picked) onCapture(picked);
  };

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
        {error && (
          <div className="camera-capture-status error">
            <p>{error.text}</p>
            <div className="camera-capture-fallback">
              <label className="camera-capture-fallback-main">
                <Camera size={18} /> Use phone&apos;s camera
                <input type="file" accept="image/*" capture={mode} hidden onChange={pickFile} />
              </label>
              <label>
                <ImageUp size={18} /> Choose from gallery
                <input type="file" accept="image/*" hidden onChange={pickFile} />
              </label>
              <button type="button" onClick={() => setAttempt((n) => n + 1)}>
                <RefreshCcw size={18} /> Try again
              </button>
            </div>
            {error.blocked && <p className="camera-capture-steps">{permissionSteps("camera", "tap Try again")}</p>}
          </div>
        )}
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
