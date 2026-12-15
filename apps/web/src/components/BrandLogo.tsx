import { BRAND } from '@fixora/shared';

interface BrandLogoProps {
  showTagline?: boolean;
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
}

export function BrandLogo({
  showTagline = false,
  size = 'md',
  inverted = false,
}: BrandLogoProps) {
  const iconSizes = {
    sm: 'h-8 w-8',
    md: 'h-9 w-9',
    lg: 'h-11 w-11',
  };

  const titleSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-xl',
  };

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${iconSizes[size]} flex items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm ring-1 ring-brand-600/20`}
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path
            d="M7 11V8.5C7 7.67157 7.67157 7 8.5 7H11M21 7H23.5C24.3284 7 25 7.67157 25 8.5V11M25 21V23.5C25 24.3284 24.3284 25 23.5 25H21M11 25H8.5C7.67157 25 7 24.3284 7 23.5V21"
            stroke="#22D3EE"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M16 10.5L17.5 14.5L21.5 16L17.5 17.5L16 21.5L14.5 17.5L10.5 16L14.5 14.5L16 10.5Z"
            fill="currentColor"
          />
        </svg>
      </div>
      <div className="flex flex-col leading-none">
        <span
          className={`${titleSizes[size]} font-extrabold tracking-tight ${
            inverted ? 'text-white' : 'text-slate-900'
          }`}
        >
          {BRAND.name}
        </span>
        {showTagline && (
          <span
            className={`mt-0.5 text-[11px] font-medium ${
              inverted ? 'text-slate-300' : 'text-cyan-600'
            }`}
          >
            {BRAND.tagline}
          </span>
        )}
      </div>
    </div>
  );
}
