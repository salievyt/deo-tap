import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/index.css";
import { App } from "./app/App";
import { Landing } from "./routes/landing/Landing";
import { Privacy } from "./routes/privacy/Privacy";

const dashboard = location.pathname.startsWith("/app");
const privacy = /^\/privacy\/?$/.test(location.pathname);
if (!dashboard) document.documentElement.dataset.theme = "light";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <a className="skip-link" href="#main">
      К содержимому
    </a>
    {privacy ? <Privacy /> : dashboard ? <App /> : <Landing />}
  </React.StrictMode>,
);
