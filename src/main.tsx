import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@/App';
import '@/index.css';

import { getUiExtras } from '@/lib/i18nExtended';

function getBoundaryStrings() {
  try {
    const stored =
      localStorage.getItem('themaster_lang') ||
      localStorage.getItem('app_language') ||
      navigator.language;
    return getUiExtras(stored).appErrors;
  } catch {
    return getUiExtras('en').appErrors;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const errs = getBoundaryStrings();
    return {
      hasError: true,
      message: error?.message || errs.fallbackUiErr,
    };
  }

  componentDidCatch(error: Error) {
    console.error('UI Render Error:', error);
  }

  render() {
    if (this.state.hasError) {
      const errs = getBoundaryStrings();
      return (
        <div className="min-h-[100dvh] w-full flex items-center justify-center p-6 bg-[#0a0a0a] text-zinc-100">
          <div className="max-w-md w-full rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4">
            <h2 className="text-base font-semibold">{errs.renderCrashTitle}</h2>
            <p className="text-sm text-zinc-400 break-words">
              {this.state.message}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium text-zinc-100"
              >
                {errs.tryRecover}
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white"
              >
                {errs.reloadPage}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
