export function SalesLiftLogo({ size = 28 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="8" fill="var(--accent)" />
        <path d="M7 22V17.5" stroke="white" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M13 22V14" stroke="white" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M19 22V11" stroke="white" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M25 22V8.5" stroke="white" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M7 14.5L13 11.5L19 9.5L25 6.5" stroke="#C7D2FE" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
        SalesLift
      </span>
    </div>
  );
}
