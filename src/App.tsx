import { useState } from 'react';
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppProvider } from './context/AppContext';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SalesLiftLogo } from './components/Logo';
import { WorkspaceLayout } from './layouts/WorkspaceLayout';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { HomePage } from './pages/HomePage';
import { WorkspaceOverviewPage } from './pages/WorkspaceOverviewPage';
import { DataManagementPage } from './pages/DataManagementPage';
import { DataAnalysisPage } from './pages/DataAnalysisPage';
import { GrowPage } from './pages/GrowPage';
import { AiAnalystPage } from './pages/AiAnalystPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

function SignedOutNotFound() {
  const navigate = useNavigate();
  const [authOpen, setAuthOpen] = useState(false);

  return (
    <>
      <NotFoundPage
        onGoHome={() => navigate('/')}
        onOpenSignIn={() => setAuthOpen(true)}
      />
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
}

function SignedInNotFound() {
  const navigate = useNavigate();
  return <NotFoundPage signedIn onGoHome={() => navigate('/')} />;
}

function AuthGate() {
  const { user, authReady, needsEmailVerification } = useAuth();

  // Wait for Firebase auth resolution before rendering either landing page or app
  if (!authReady) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-4"
      >
        <SalesLiftLogo size={36} />
        <div className="mt-5 flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>Checking your session...</span>
        </div>
      </div>
    );
  }

  // Unverified email/password sign-ups stay on the verification screen
  if (user && needsEmailVerification) {
    return <LoginPage />;
  }

  // Signed-out visitors see the marketing landing page; protected links prompt sign-in immediately
  if (!user) {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LandingPage autoOpenAuth />} />
          <Route
            path="/settings"
            element={<LandingPage autoOpenAuth authPromptMessage="Sign in to open your settings." />}
          />
          <Route
            path="/workspaces/*"
            element={<LandingPage autoOpenAuth authPromptMessage="Sign in to open your workspace." />}
          />
          <Route path="*" element={<SignedOutNotFound />} />
        </Routes>
      </BrowserRouter>
    );
  }

  // Signed-in users go straight to their existing app unchanged
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/settings" element={<SettingsPage standalone />} />
          <Route path="/workspaces/:projectId" element={<WorkspaceLayout />}>
            <Route index element={<WorkspaceOverviewPage />} />
            <Route path="data" element={<DataManagementPage />} />
            <Route path="analysis" element={<DataAnalysisPage />} />
            <Route path="grow" element={<GrowPage />} />
            <Route path="ai" element={<AiAnalystPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<SignedInNotFound />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary fallbackTitle="SalesLift encountered a problem">
      <AuthProvider>
        <AuthGate />
      </AuthProvider>
    </ErrorBoundary>
  );
}
