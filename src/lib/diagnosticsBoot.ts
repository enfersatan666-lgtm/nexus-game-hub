// Side-effect module: imported FIRST in main.tsx so window.fetch / console.error are wrapped before the
// Supabase client captures fetch, and startup errors are recorded.
import { installDiagnostics } from "@/lib/diagnostics";

installDiagnostics();
