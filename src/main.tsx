import "@/lib/diagnosticsBoot"; // must stay first: wraps fetch / console.error before anything else runs
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);
