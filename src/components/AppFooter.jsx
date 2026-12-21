import { APP_VERSION } from "../lib/appVersion";

// Small line at the bottom of every page in all three apps.
export default function AppFooter() {
  return (
    <footer className="app-footer">
      © {new Date().getFullYear()} HOKADA · Version {APP_VERSION}
    </footer>
  );
}
