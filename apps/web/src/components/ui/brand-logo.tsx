import Link from 'next/link';
import { cn } from '@/lib/utils';

interface BrandLogoProps {
  href?: string;
  subtitle?: string;
  className?: string;
}

export function BrandLogo({ href = '/', subtitle, className }: BrandLogoProps) {
  const content = (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <div className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-primary/50 bg-gradient-to-br from-primary/30 via-surface to-secondary/25 shadow-glow-primary">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M12 2.5L20 6.5V12.5C20 17.2 16.6 20.8 12 22C7.4 20.8 4 17.2 4 12.5V6.5L12 2.5Z"
            stroke="#06B6D4"
            strokeWidth="1.75"
          />
          <path d="M8.5 12.5L11 15L15.8 9.5" stroke="#A78BFA" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="leading-tight">
        <span className="block text-sm font-bold tracking-wide text-text-primary">
          JIASS <span className="text-secondary">OPTIMIZER</span>
        </span>
        {subtitle ? <span className="block text-[11px] font-medium text-text-secondary">{subtitle}</span> : null}
      </div>
    </div>
  );

  return href ? <Link href={href}>{content}</Link> : content;
}
