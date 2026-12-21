import { useEffect, useState } from "react";

// HOKADA's new home. Apps opened from the old address (and apps added to the
// Home Screen from it, which keep running a saved copy) tell people to move.
export const NEW_HOME = "https://hokada.ng";
const OLD_HOST = "dahpizu.github.io";

function newAddress() {
  const path = window.location.pathname.replace(/^\/hokada/, "") || "/";
  const section = path.startsWith("/rider") ? "/rider/" : path.startsWith("/admin") ? "/admin/" : "/app/";
  return `${NEW_HOME}${section}`;
}

export default function MovedNotice() {
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    if (window.location.hostname !== OLD_HOST) return undefined;
    // Only once hokada.ng is really serving HOKADA: its icon loads.
    let active = true;
    const probe = new Image();
    probe.onload = () => active && setMoved(true);
    probe.src = `${NEW_HOME}/hokada-icon-192.png?moved=${Date.now()}`;
    return () => {
      active = false;
    };
  }, []);

  if (!moved) return null;
  return (
    <div className="moved-notice" role="alert">
      <strong>HOKADA has a new home: hokada.ng 🎉</strong>
      <span>Open it, sign in once, then add it to your Home Screen again. Your orders and money are all there.</span>
      <a href={newAddress()}>Open hokada.ng</a>
    </div>
  );
}
