/**
 * React renderer entry (Task 6.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 1.1.
 * Mounts the placeholder {@link App}. The real two-pane CV_Builder UI lands in
 * task 10 and the JD_Optimizer UI in task 13.
 *
 * @module renderer/main
 */

import React from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import "./index.css";

const container = document.getElementById("root");
if (!container) {
    throw new Error("Renderer bootstrap failed: #root element not found");
}

createRoot(container).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
