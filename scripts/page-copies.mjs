// After `vite build`: copy the app page to /app/, /rider/, /admin/ and 404.html,
// each with its own link preview (WhatsApp, Facebook, X) and title.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const SITE = "https://hokada.ng";
const page = readFileSync("dist/index.html", "utf8");

function swap(html, pattern, value) {
  if (!pattern.test(html)) throw new Error(`page-copies: ${pattern} not found in dist/index.html`);
  return html.replace(pattern, value);
}

function withPreview(html, { title, description, url, image, icon, touchIcon, noindex }) {
  let out = html;
  out = swap(out, /<title>[^<]*<\/title>/, `<title>${title}</title>`);
  out = swap(out, /(<meta name="description" content=")[^"]*/, `$1${description}`);
  out = swap(out, /(<meta property="og:title" content=")[^"]*/, `$1${title}`);
  out = swap(out, /(<meta property="og:description" content=")[^"]*/, `$1${description}`);
  out = swap(out, /(<meta property="og:url" content=")[^"]*/, `$1${url}`);
  if (image) out = swap(out, /(<meta property="og:image" content=")[^"]*/, `$1${image}`);
  if (icon) out = swap(out, /(<link rel="icon" type="image\/svg\+xml" href=")[^"]*/, `$1${icon}`);
  if (touchIcon) out = swap(out, /(<link rel="apple-touch-icon" sizes="180x180" href=")[^"]*/, `$1${touchIcon}`);
  if (noindex) out = out.replace("</head>", '    <meta name="robots" content="noindex, nofollow" />\n  </head>');
  return out;
}

const pages = {
  "404.html": page,
  // Root address: the Download front page.
  "index.html": withPreview(page, {
    title: "HOKADA — Buy anything. We'll bring it.",
    description: "Supermarket shopping, parcels and pets delivered across Lagos. Free app for Android and iPhone, no app store needed.",
    url: `${SITE}/`,
  }),
  "app/index.html": withPreview(page, {
    title: "HOKADA — Fast. Safe. Delivered.",
    description: "Supermarket shopping, parcels and pets delivered across Lagos. Track your rider live.",
    url: `${SITE}/app/`,
  }),
  "rider/index.html": withPreview(page, {
    title: "HOKADA Rider — Deliver. Earn. Grow.",
    description: "Riders wanted in Lagos. Deliver parcels, shopping and pets with your bike, and withdraw your earnings any time.",
    url: `${SITE}/rider/`,
    image: `${SITE}/hokada-rider-share.png`,
    icon: "/hokada-rider-icon.svg",
    touchIcon: "/hokada-rider-icon-180.png",
  }),
  "admin/index.html": withPreview(page, {
    title: "HOKADA Admin",
    description: "For HOKADA staff only.",
    url: `${SITE}/admin/`,
    icon: "/hokada-admin-icon.svg",
    touchIcon: "/hokada-admin-icon-180.png",
    noindex: true,
  }),
};

for (const [path, html] of Object.entries(pages)) {
  const dir = path.includes("/") ? `dist/${path.split("/")[0]}` : null;
  if (dir) mkdirSync(dir, { recursive: true });
  writeFileSync(`dist/${path}`, html);
}
console.log("page-copies: front, app, rider, admin and 404 pages written");
