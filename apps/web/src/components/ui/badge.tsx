import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-border bg-surface text-text-secondary',
        primary: 'border-primary/40 bg-primary/15 text-purple-300',
        secondary: 'border-secondary/40 bg-secondary/15 text-cyan-300',
        success: 'border-success/40 bg-success/15 text-emerald-300',
        warning: 'border-warning/40 bg-warning/15 text-amber-300',
        danger: 'border-danger/40 bg-danger/15 text-red-300',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
