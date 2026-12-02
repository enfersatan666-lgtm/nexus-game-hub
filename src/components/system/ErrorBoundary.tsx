import React from 'react';
import { AlertTriangle, Copy, RotateCw } from 'lucide-react';
import { buildReport, copyText, recordEvent } from '@/lib/diagnostics';

interface State { error: Error | null; copied: boolean }

/** Last-resort boundary: a friendly screen instead of a white page. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    recordEvent('error', `React render error: ${error.name}: ${error.message} ${(info.componentStack ?? '').split('\n').slice(0, 4).join(' | ')}`);
  }

  private copyReport = async () => {
    const detail = this.state.error ? `\n\nRender error: ${this.state.error.name}: ${this.state.error.message}` : '';
    const ok = await copyText(buildReport() + detail);
    this.setState({ copied: ok });
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="flex min-h-screen w-screen items-center justify-center bg-nexus-darkest p-6">
        <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 text-center">
          <AlertTriangle className="mx-auto mb-4 h-10 w-10 text-destructive" aria-hidden="true" />
          <h1 className="text-xl font-bold text-foreground">Something went wrong</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Nexus hit an unexpected problem. Reloading usually fixes it. If it keeps happening, copy the error report and send it to us.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" /> Reload
            </button>
            <button
              type="button"
              onClick={this.copyReport}
              className="inline-flex items-center justify-center gap-2 rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Copy className="h-4 w-4" aria-hidden="true" /> {this.state.copied ? 'Copied' : 'Copy error report'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
