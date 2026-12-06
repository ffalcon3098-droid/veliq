import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/dock.css";
import "./styles/luxury-unity.css";
import "./styles/quarz-tokens.css";
import "./styles/quarz-themes.css";

document.addEventListener("contextmenu", (event) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest("input, textarea, [contenteditable='true']")) return;
  event.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
