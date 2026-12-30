import { SalesLiftLogo } from '../components/Logo';

interface NotFoundPageProps {
  signedIn?: boolean;
  onOpenSignIn?: () => void;
  onGoHome?: () => void;
}

export function NotFoundPage({ signedIn = false, onOpenSignIn, onGoHome }: NotFoundPageProps) {
  function handleHome() {
    if (onGoHome) {
      onGoHome();
    } else {
      window.location.assign('/');
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-[1200px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleHome();
            }}
            className="accent-ring rounded-md whitespace-nowrap shrink-0"
          >
            <SalesLiftLogo size={28} />
          </a>
          {!signedIn && onOpenSignIn && (
            <button
              type="button"
              onClick={onOpenSignIn}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer accent-ring"
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full text-center">
          <p className="font-mono text-sm font-medium text-indigo-600 dark:text-indigo-400 tabular-nums">
            Error 404
          </p>
          <h1 className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Page not found
          </h1>
          <p className="mt-3 text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            The address you opened does not exist or may have moved.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleHome}
              className="w-full sm:w-auto px-5 py-2.5 rounded-lg text-sm font-medium accent-btn transition-colors whitespace-nowrap cursor-pointer accent-ring min-h-[44px]"
            >
              {signedIn ? 'Back to projects' : 'Back to home'}
            </button>
            {!signedIn && onOpenSignIn && (
              <button
                type="button"
                onClick={onOpenSignIn}
                className="w-full sm:w-auto px-5 py-2.5 rounded-lg text-sm font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer accent-ring min-h-[44px]"
              >
                Start analysing
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
