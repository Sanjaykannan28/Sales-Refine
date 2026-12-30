import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Menu,
  X,
} from 'lucide-react';
import { SalesLiftLogo } from '../components/Logo';
import { AuthModal } from '../components/AuthModal';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useAuth } from '../context/AuthContext';
import type { AuthMode } from './LoginPage';

// Lazy-load the real-UI sample previews (including Recharts) so initial paint stays fast
const HeroWorkspacePreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.HeroWorkspacePreview }))
);
const StartScreenPreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.StartScreenPreview }))
);
const DataUploadPreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.DataUploadPreview }))
);
const ResultsPopupPreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.ResultsPopupPreview }))
);
const DataAnalysisPreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.DataAnalysisPreview }))
);
const SaturationPreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.SaturationPreview }))
);
const BudgetAndScenariosPreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.BudgetAndScenariosPreview }))
);
const AiAssistantPreview = lazy(() =>
  import('../components/landing/ProductPreviews').then((m) => ({ default: m.AiAssistantPreview }))
);

interface TourScreen {
  id: string;
  number: string;
  navLabel: string;
  heading: string;
  whatYouSee: string;
  whatYouDoNext: string;
  Component: React.LazyExoticComponent<() => React.ReactElement>;
}

const TOUR_SCREENS: TourScreen[] = [
  {
    id: 'step-start',
    number: '1',
    navLabel: 'Project start screen',
    heading: 'Project start screen',
    whatYouSee:
      'Your home view shows recent and favorite workspaces, search, active datasets, and latest model fit scores.',
    whatYouDoNext:
      'Create a blank project, import a CSV or Excel file, or reopen an existing workspace.',
    Component: StartScreenPreview,
  },
  {
    id: 'step-upload',
    number: '2',
    navLabel: 'Data upload',
    heading: 'Data upload',
    whatYouSee:
      'All project files are combined into one table, duplicates are removed, and unique weeks or months are counted.',
    whatYouDoNext:
      'Check the column mapping and validation tabs, then move straight to training your model.',
    Component: DataUploadPreview,
  },
  {
    id: 'step-results',
    number: '3',
    navLabel: 'Results popup',
    heading: 'Results popup',
    whatYouSee:
      'As soon as training finishes, a summary shows R² fit, MAPE, blended ROAS, fitted regions, and saturation readiness.',
    whatYouDoNext:
      'Review any low-data warnings and open Data Analysis or Saturation curves with one click.',
    Component: ResultsPopupPreview,
  },
  {
    id: 'step-analysis',
    number: '4',
    navLabel: 'Data analysis',
    heading: 'Data analysis',
    whatYouSee:
      'Base and hierarchical model tabs display baseline share, media contribution, Actual vs Predicted KPI, and channel bars.',
    whatYouDoNext:
      'Filter dates or regions, compare regional performance, or save your analysis view as a scenario.',
    Component: DataAnalysisPreview,
  },
  {
    id: 'step-saturation',
    number: '5',
    navLabel: 'Saturation graph',
    heading: 'Saturation graph',
    whatYouSee:
      'One curve per channel shows observed data points, the fitted Hill curve, a 95% confidence band, and current spend.',
    whatYouDoNext:
      'Check the spend where extra sales per rupee drop below your threshold before raising budget.',
    Component: SaturationPreview,
  },
  {
    id: 'step-budget',
    number: '6',
    navLabel: 'Budget planner',
    heading: 'Budget planner with saved scenarios',
    whatYouSee:
      'Adjust total budget, duration, and channel limits with sliders synced to input boxes, alongside your saved scenario list.',
    whatYouDoNext:
      'Save new plans, compare two or three side by side, flag older data, or export to CSV and Excel.',
    Component: BudgetAndScenariosPreview,
  },
  {
    id: 'step-ai',
    number: '7',
    navLabel: 'AI assistant chat',
    heading: 'AI assistant chat',
    whatYouSee:
      'A private chat tied directly to your uploaded datasets, trained model results, saturation curves, and saved scenarios.',
    whatYouDoNext:
      'Ask plain-language questions about channel ROI, saturation limits, or regional trade-offs.',
    Component: AiAssistantPreview,
  },
];

const AFTER_SIGN_IN_STEPS = [
  { number: '1', text: 'Create a project.' },
  { number: '2', text: 'Upload your CSV.' },
  { number: '3', text: 'Check your results.' },
  { number: '4', text: 'Plan your budget.' },
  { number: '5', text: 'Save, export or ask the assistant.' },
];

const FEATURES = [
  {
    number: '01',
    title: 'Base and hierarchical models',
    description:
      'Review overall contribution, ROAS, baseline, MAPE, and R² across all regions, then switch to the hierarchical view with regional comparisons and low-data flags.',
    spanClass: 'lg:col-span-6',
  },
  {
    number: '02',
    title: 'Saturation graphs',
    description:
      'One chart per channel showing raw data points, fitted curve, confidence band, current spend, and an editable marginal-return threshold.',
    spanClass: 'lg:col-span-6',
  },
  {
    number: '03',
    title: 'Budget planner',
    description:
      'Smooth sliders synced with numeric boxes, channel caps, planning durations, and saturation spend shown while you allocate.',
    spanClass: 'lg:col-span-4',
  },
  {
    number: '04',
    title: 'Saved scenarios',
    description:
      'Open, rename, duplicate, delete, or compare saved analysis views and budget plans side by side, with clear flags when datasets change.',
    spanClass: 'lg:col-span-4',
  },
  {
    number: '05',
    title: 'AI guidance',
    description:
      'Ask questions grounded strictly in your active workspace model and scenarios, saved privately under your signed-in account.',
    spanClass: 'lg:col-span-4',
  },
];

const FAQS = [
  {
    id: 'faq-data',
    question: 'What data is needed?',
    answer:
      'Upload one or more CSV or Excel (.xlsx, .xls) files containing a date column, marketing spend by channel, and your target sales or KPI column. A region column is optional and enables the hierarchical regional model. Multiple files in the same project are combined automatically before analysis.',
  },
  {
    id: 'faq-52-weeks',
    question: 'Why is there a 52-week rule?',
    answer:
      'Marketing Mix Modeling separates channel effects from baseline seasonality and yearly cycles. SalesLift requires at least 52 unique weeks or 12 unique months after combining your project files and removing true duplicates (same date, region, and channel). If your history is shorter, the saturation view stays locked and explains what was found.',
  },
  {
    id: 'faq-security',
    question: 'How is my data protected?',
    answer:
      'Every project, dataset, model result, saved scenario, and AI chat is stored privately under your signed-in account ID with owner-only Firestore security rules. Every API request for training, reports, or the AI assistant verifies your Firebase ID token on the server. Passwords are handled directly by Firebase Authentication.',
  },
];

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

function PreviewSkeleton({ heightClass = 'h-[360px]' }: { heightClass?: string }) {
  return (
    <div
      role="status"
      aria-label="Loading sample preview"
      className={`w-full ${heightClass} rounded-xl border border-slate-200 bg-white overflow-hidden animate-pulse flex flex-col`}
    >
      <div className="h-10 px-4 border-b border-slate-200 flex items-center justify-between">
        <div className="h-3 w-40 rounded bg-slate-200" />
        <div className="h-4 w-20 rounded bg-slate-100" />
      </div>
      <div className="flex-1 p-5 bg-slate-50 grid grid-cols-2 gap-3">
        <div className="h-20 rounded-xl bg-white border border-slate-200" />
        <div className="h-20 rounded-xl bg-white border border-slate-200" />
        <div className="col-span-2 h-36 rounded-xl bg-white border border-slate-200" />
      </div>
    </div>
  );
}

interface LandingPageProps {
  autoOpenAuth?: boolean;
  authPromptMessage?: string | null;
}

export function LandingPage({ autoOpenAuth = false, authPromptMessage = null }: LandingPageProps) {
  const { pendingLink, authError } = useAuth();
  const prefersReducedMotion = usePrefersReducedMotion();

  const [authModalOpen, setAuthModalOpen] = useState(autoOpenAuth);
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [openFaqId, setOpenFaqId] = useState<string | null>(FAQS[0].id);

  // Keep the landing page strictly in the app's default light theme
  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  // Reopen modal if an auth error or account-link prompt arrives
  useEffect(() => {
    if (pendingLink || authError) {
      setAuthModalOpen(true);
    }
  }, [pendingLink, authError]);

  const openSignIn = useCallback((mode: AuthMode = 'signin') => {
    setAuthMode(mode);
    setMobileMenuOpen(false);
    setAuthModalOpen(true);
  }, []);

  const closeSignIn = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const scrollToId = useCallback(
    (id: string) => {
      const el = document.getElementById(id);
      if (!el) return;
      setMobileMenuOpen(false);
      el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
    },
    [prefersReducedMotion]
  );

  const handleAnchorClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, targetId: string) => {
      if (!document.getElementById(targetId)) return;
      e.preventDefault();
      scrollToId(targetId);
    },
    [scrollToId]
  );

  // Subtle scroll reveal respecting reduce motion
  useEffect(() => {
    const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('sl-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('sl-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [prefersReducedMotion]);

  // Track which real app preview screen is in view for the step rail
  const screenRefs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length === 0) return;
        const idx = Number(visible[0].target.getAttribute('data-tour-index'));
        if (Number.isInteger(idx) && idx >= 0 && idx < TOUR_SCREENS.length) {
          setActiveStepIndex(idx);
        }
      },
      {
        rootMargin: '-25% 0px -45% 0px',
        threshold: [0.1, 0.3, 0.6],
      }
    );

    screenRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 overflow-x-clip">
      {/* Keyboard skip link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-indigo-600 focus:text-white focus:text-sm focus:font-medium focus:outline-none focus:ring-2 focus:ring-indigo-300"
      >
        Skip to main content
      </a>

      {/* 1. Header: Logo, How it works, Features, Sign in */}
      <header className="sticky top-0 z-40 h-16 bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#top"
            onClick={(e) => handleAnchorClick(e, 'top')}
            aria-label="SalesLift home"
            className="whitespace-nowrap shrink-0 accent-ring rounded-md"
          >
            <SalesLiftLogo size={28} />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600"
          >
            <a
              href="#how-it-works"
              onClick={(e) => handleAnchorClick(e, 'how-it-works')}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 accent-ring rounded"
            >
              How it works
            </a>
            <a
              href="#features"
              onClick={(e) => handleAnchorClick(e, 'features')}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 accent-ring rounded"
            >
              Features
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openSignIn('signin')}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] accent-ring"
            >
              Sign in
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-menu"
              className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center accent-ring"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="mobile-nav-menu"
            aria-label="Mobile navigation"
            className="md:hidden border-b border-slate-200 bg-white px-4 py-3 space-y-1 shadow-sm"
          >
            <a
              href="#how-it-works"
              onClick={(e) => handleAnchorClick(e, 'how-it-works')}
              className="flex items-center min-h-[44px] px-3 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              How it works
            </a>
            <a
              href="#features"
              onClick={(e) => handleAnchorClick(e, 'features')}
              className="flex items-center min-h-[44px] px-3 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Features
            </a>
          </nav>
        )}
      </header>

      <main id="main-content">
        {/* 2. Hero */}
        <section id="top" className="border-b border-slate-200 bg-slate-50">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="lg:col-span-5">
                <h1
                  className="font-display font-bold tracking-tight text-slate-900 leading-[1.08]"
                  style={{ fontSize: 'clamp(2.25rem, 4.1vw, 3.5rem)', textWrap: 'balance' }}
                >
                  Know where your next rupee should go
                </h1>

                <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-[46ch]">
                  Upload your marketing spend and sales history, find where channels saturate, and plan your budget across regions in one private workspace.
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openSignIn('signin')}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium accent-btn transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px] accent-ring"
                  >
                    <span>Start analysing</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>
                  <a
                    href="#how-it-works"
                    onClick={(e) => handleAnchorClick(e, 'how-it-works')}
                    className="inline-flex items-center justify-center px-4 py-2.5 rounded-lg text-sm font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 min-h-[44px] accent-ring"
                  >
                    See product tour
                  </a>
                </div>

                <p className="mt-5 text-xs text-slate-500">
                  Private account storage · Email, Google, or Microsoft sign-in
                </p>
              </div>

              <div className="lg:col-span-7 min-w-0">
                <ErrorBoundary compact fallbackTitle="Sample preview unavailable">
                  <Suspense fallback={<PreviewSkeleton heightClass="h-[360px]" />}>
                    <HeroWorkspacePreview />
                  </Suspense>
                </ErrorBoundary>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Real Product Screens in Order While Scrolling */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="bg-white border-b border-slate-200 scroll-mt-16"
        >
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
            <div data-reveal className="sl-reveal max-w-2xl">
              <h2
                id="how-it-works-heading"
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900"
                style={{ textWrap: 'balance' }}
              >
                Inside SalesLift
              </h2>
              <p className="mt-2.5 text-base text-slate-600 leading-relaxed">
                Every screen below matches the workspace after you sign in. All numbers shown are labelled <span className="font-medium text-slate-900">Sample preview</span> and never enter your projects.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
              {/* Desktop sticky jump rail */}
              <aside className="hidden lg:block lg:col-span-3 lg:sticky lg:top-24">
                <div className="text-xs font-medium text-slate-500 mb-3 px-3">
                  Screens in order
                </div>
                <ol className="space-y-1">
                  {TOUR_SCREENS.map((screen, idx) => {
                    const active = activeStepIndex === idx;
                    return (
                      <li key={screen.id}>
                        <button
                          type="button"
                          onClick={() => scrollToId(screen.id)}
                          aria-current={active ? 'step' : undefined}
                          className={`w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer accent-ring ${
                            active
                              ? 'accent-soft-bg'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <span className="font-mono text-xs tabular-nums shrink-0 opacity-80">
                            {screen.number}.
                          </span>
                          <span className="truncate">{screen.navLabel}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </aside>

              {/* All 7 screens revealed cleanly while scrolling */}
              <div className="lg:col-span-9 space-y-14 sm:space-y-16 min-w-0">
                {TOUR_SCREENS.map((screen, idx) => {
                  const PreviewComponent = screen.Component;
                  return (
                    <article
                      key={screen.id}
                      id={screen.id}
                      data-tour-index={idx}
                      data-reveal
                      ref={(el) => {
                        screenRefs.current[idx] = el;
                      }}
                      className="sl-reveal scroll-mt-24 min-w-0"
                    >
                      <ErrorBoundary compact fallbackTitle="Sample preview unavailable">
                        <Suspense fallback={<PreviewSkeleton heightClass="h-[360px]" />}>
                          <PreviewComponent />
                        </Suspense>
                      </ErrorBoundary>

                      {/* Heading + 2 short lines underneath each screen */}
                      <div className="mt-4 max-w-3xl">
                        <h3 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-slate-900">
                          <span className="font-mono text-sm font-medium text-indigo-600 tabular-nums mr-2">
                            {screen.number}.
                          </span>
                          {screen.heading}
                        </h3>
                        <p className="mt-1.5 text-sm sm:text-base text-slate-700 leading-relaxed">
                          {screen.whatYouSee}
                        </p>
                        <p className="mt-1 text-sm text-slate-500 leading-relaxed">
                          {screen.whatYouDoNext}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 4. What happens after you sign in */}
        <section
          aria-labelledby="after-signin-heading"
          className="bg-slate-50 border-b border-slate-200"
        >
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18">
            <div data-reveal className="sl-reveal">
              <h2
                id="after-signin-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
              >
                What happens after you sign in
              </h2>
              <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-2xl">
                Every account starts empty. Your analytics run only after you upload your own data.
              </p>

              <ol className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {AFTER_SIGN_IN_STEPS.map((step) => (
                  <li
                    key={step.number}
                    className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-2"
                  >
                    <span className="w-7 h-7 rounded-lg accent-soft-bg font-mono text-xs font-semibold flex items-center justify-center tabular-nums shrink-0">
                      {step.number}
                    </span>
                    <span className="text-sm font-semibold text-slate-900 leading-snug">
                      {step.text}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* 5. Features */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="bg-white border-b border-slate-200 scroll-mt-16"
        >
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
            <div data-reveal className="sl-reveal max-w-2xl">
              <h2
                id="features-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
              >
                Core capabilities
              </h2>
              <p className="mt-2 text-sm sm:text-base text-slate-600">
                Clean statistical modeling and budget planning tools matching the exact workspace after login.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4">
              {FEATURES.map((feat) => (
                <article
                  key={feat.number}
                  data-reveal
                  className={`sl-reveal ${feat.spanClass} rounded-xl border border-slate-200 bg-slate-50/60 p-6`}
                >
                  <div className="font-mono text-xs font-medium text-indigo-600 tabular-nums">
                    {feat.number}.
                  </div>
                  <h3 className="mt-2 font-display text-lg font-semibold text-slate-900">
                    {feat.title}
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    {feat.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Short FAQ */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="bg-slate-50 border-b border-slate-200 scroll-mt-16"
        >
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
              <div data-reveal className="sl-reveal lg:col-span-4">
                <h2
                  id="faq-heading"
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
                >
                  Common questions
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">
                  Straight answers on required data, the 52-week rule, and how your workspace stays private.
                </p>
              </div>

              <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
                {FAQS.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  const panelId = `${faq.id}-panel`;
                  return (
                    <div key={faq.id} className="px-5 sm:px-6">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full py-4 sm:py-5 flex items-center justify-between gap-4 text-left cursor-pointer accent-ring rounded"
                      >
                        <span className="font-display text-base font-semibold text-slate-900">
                          {faq.question}
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div
                          id={panelId}
                          role="region"
                          className="pb-5 pr-6 text-sm text-slate-600 leading-relaxed"
                        >
                          {faq.answer}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 7. Final CTA */}
        <section className="bg-white">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
            <div data-reveal className="sl-reveal max-w-xl mx-auto text-center">
              <h2
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
                style={{ textWrap: 'balance' }}
              >
                Ready to analyse your own marketing data?
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                Sign in with email and password, Google, or Microsoft to create your first private project.
              </p>
              <div className="mt-7">
                <button
                  type="button"
                  onClick={() => openSignIn('signin')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg text-sm font-medium accent-btn transition-colors whitespace-nowrap cursor-pointer min-h-[46px] accent-ring"
                >
                  <span>Start analysing</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet light-theme footer matching the app */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <SalesLiftLogo size={24} />
            <p className="text-xs text-slate-500">
              © {new Date().getFullYear()} SalesLift · Marketing Mix Modeling &amp; Budget Optimization
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-600">
            <a
              href="#how-it-works"
              onClick={(e) => handleAnchorClick(e, 'how-it-works')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap accent-ring rounded"
            >
              How it works
            </a>
            <a
              href="#features"
              onClick={(e) => handleAnchorClick(e, 'features')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap accent-ring rounded"
            >
              Features
            </a>
            <a
              href="#faq"
              onClick={(e) => handleAnchorClick(e, 'faq')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap accent-ring rounded"
            >
              FAQ
            </a>
            <button
              type="button"
              onClick={() => openSignIn('signin')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap cursor-pointer accent-ring rounded"
            >
              Sign in
            </button>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        onClose={closeSignIn}
        initialMode={authMode}
        contextMessage={authPromptMessage}
      />
    </div>
  );
}

export default LandingPage;
