// Small ownership line at the bottom of every page in all three apps.
export default function AppFooter() {
  return (
    <footer className="app-footer">
      © {new Date().getFullYear()} HOKADA · Owned by HAMZAT O.
    </footer>
  );
}
