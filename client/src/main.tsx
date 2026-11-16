import React, { Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./styles/index.css";
import { App } from "./app/App";
import { Landing } from "./routes/landing/Landing";
import { Privacy } from "./routes/privacy/Privacy";

// New surfaces load on demand so the guest page stays small on slow networks.
const Guest = lazy(() => import("./routes/guest/Guest"));
const Staff = lazy(() => import("./routes/staff/Staff"));
const Invite = lazy(() => import("./routes/invite/Invite"));
const Wiki = lazy(() => import("./routes/wiki/Wiki"));

const path = location.pathname;
const guest = path.match(/^\/g\/([A-Za-z0-9_-]+)\/?$/);
const invite = path.match(/^\/invite\/([A-Za-z0-9_-]+)\/?$/);
const staff = /^\/staff\/?$/.test(path);
const wiki = path.match(/^\/wiki(?:\/([a-z0-9-]+))?\/?$/);
const dashboard = path.startsWith("/app");
const privacy = /^\/privacy\/?$/.test(path);
if (!dashboard) document.documentElement.dataset.theme = "light";

function Loading() {
  return (
    <div className="ds" role="status" aria-live="polite" style={{ display: "grid", placeItems: "center" }}>
      <span className="ds-muted">Загрузка…</span>
    </div>
  );
}
function page() {
  if (guest) return <Guest token={guest[1]} />;
  if (invite) return <Invite token={invite[1]} />;
  if (staff) return <Staff />;
  if (wiki) return <Wiki slug={wiki[1] ?? null} />;
  if (privacy) return <Privacy />;
  return dashboard ? <App /> : <Landing />;
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <a className="skip-link" href="#main">
      К содержимому
    </a>
    <Suspense fallback={<Loading />}>{page()}</Suspense>
  </React.StrictMode>,
);
