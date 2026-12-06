import * as React from 'react';
import { AlertTriangle, CheckCircle2, FlaskConical, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const BTN_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white shadow-glow-primary hover:bg-primary-hover',
  secondary: 'bg-secondary/15 text-secondary border border-secondary/35 hover:bg-secondary/25',
  outline: 'border border-border bg-surface/70 text-text-primary hover:border-border-strong hover:bg-surface-hover',
  ghost: 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
  danger: 'bg-danger/15 text-danger border border-danger/40 hover:bg-danger hover:text-white',
};

const BTN_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-10 px-4 text-sm',
  lg: 'h-11 px-5 text-sm',
  icon: 'h-9 w-9',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary/70 disabled:pointer-events-none disabled:opacity-50',
        BTN_VARIANTS[variant],
        BTN_SIZES[size],
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-gaming-panel shadow-card-dark transition-colors',
        className,
      )}
      {...props}
    />
  );
}

type BadgeVariant = 'default' | 'primary' | 'secondary' | 'success' | 'warning' | 'danger';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  default: 'border-border bg-surface text-text-secondary',
  primary: 'border-primary/40 bg-primary/15 text-purple-300',
  secondary: 'border-secondary/40 bg-secondary/15 text-cyan-300',
  success: 'border-success/40 bg-success/15 text-emerald-300',
  warning: 'border-warning/40 bg-warning/15 text-amber-300',
  danger: 'border-danger/40 bg-danger/15 text-red-300',
};

export function Badge({
  variant = 'default',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        BADGE_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}

export function DemoDataPill({ label = 'DEMO DATA' }: { label?: string }) {
  return (
    <Badge variant="warning" className="font-semibold tracking-wide">
      <FlaskConical className="h-3 w-3" />
      {label}
    </Badge>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'flex h-10 w-full rounded-lg border border-border bg-canvas-elevated px-3.5 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-secondary focus:outline-none focus:ring-2 focus:ring-secondary/25 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'flex h-10 w-full rounded-lg border border-border bg-canvas-elevated px-3 py-2 text-sm text-text-primary focus:border-secondary focus:outline-none focus:ring-2 focus:ring-secondary/25 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-border-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">{title}</h2>
            {description ? <p className="mt-1 text-xs text-text-secondary">{description}</p> : null}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3.5">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  variant = 'danger',
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'primary' | 'danger';
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={variant}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="rounded-lg border border-warning/35 bg-warning/10 p-3 text-xs text-amber-200">
        DEMO UI: Local preview state only — the .NET 10 Windows Agent is not connected yet.
      </p>
    </Modal>
  );
}

type ToastTone = 'info' | 'success' | 'warning';

interface ToastMsg {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

const ToastCtx = React.createContext<{ pushToast: (t: Omit<ToastMsg, 'id'>) => void } | null>(null);

export function LocalToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastMsg[]>([]);

  const pushToast = React.useCallback((t: Omit<ToastMsg, 'id'>) => {
    const id = `lt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { ...t, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastCtx.Provider value={{ pushToast }}>
      {children}
      <div className="pointer-events-none fixed bottom-20 right-4 z-[60] flex w-full max-w-sm flex-col gap-2 px-4 sm:bottom-4 sm:px-0">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-xl border bg-surface/95 p-3.5 shadow-2xl backdrop-blur-md',
              item.tone === 'success' && 'border-success/50',
              item.tone === 'warning' && 'border-warning/50',
              item.tone === 'info' && 'border-secondary/50',
            )}
          >
            {item.tone === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />}
            {item.tone === 'warning' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}
            {item.tone === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-secondary" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white">{item.title}</p>
              {item.description ? <p className="mt-0.5 text-xs text-text-secondary">{item.description}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== item.id))}
              className="rounded p-1 text-text-muted hover:text-white"
              aria-label="Close notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useLocalToast() {
  const ctx = React.useContext(ToastCtx);
  if (!ctx) throw new Error('useLocalToast must be used within LocalToastProvider');
  return ctx;
}
