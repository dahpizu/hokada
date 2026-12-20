import { useEffect, useState } from "react";
import HokadaLoader from "./HokadaLoader";

// Shown each time an app opens or reloads, for at least SHOW_MS, so the
// HOKADA ride can be seen. The app loads underneath; then it fades away.
const SHOW_MS = 3000;
const FADE_MS = 400;

export default function SplashScreen() {
  const [phase, setPhase] = useState("show");
  useEffect(() => {
    const fade = window.setTimeout(() => setPhase("fade"), SHOW_MS);
    const done = window.setTimeout(() => setPhase("gone"), SHOW_MS + FADE_MS);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(done);
    };
  }, []);
  if (phase === "gone") return null;
  return (
    <div className={`splash-screen${phase === "fade" ? " fading" : ""}`}>
      <HokadaLoader full />
    </div>
  );
}
