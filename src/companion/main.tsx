import React from "react";
import ReactDOM from "react-dom/client";
import { CompanionApp } from "./CompanionApp";
import "./companion.css";

ReactDOM.createRoot(document.getElementById("companion-root")!).render(
  <React.StrictMode>
    <CompanionApp />
  </React.StrictMode>
);
