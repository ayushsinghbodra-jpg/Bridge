import React from "react";
import { createRoot } from "react-dom/client";

function App() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
      <h1>Bridge Admin</h1>
      <p>The admin dashboard has not been implemented yet.</p>
    </main>
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");
createRoot(container).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
