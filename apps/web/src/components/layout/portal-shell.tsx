'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, LogOut, Menu, ShieldAlert, X } from 'lucide-react';
import { BrandLogo } from '@/components/ui/brand-logo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/components/providers/auth-provider';
import { cn } from '@/lib/utils';

export interface PortalNavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface PortalShellProps {
  title: string;
  subtitle: string;
  roleBadge: string;
  roleTone?: 'primary' | 'secondary' | 'warning';
  requireRole?: 'customer' | 'admin';
  navItems: PortalNavItem[];
  children: React.ReactNode;
}

export function PortalShell({
  title,
  subtitle,
  roleBadge,
  roleTone = 'primary',
  requireRole = 'customer',
  navItems,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  const normalizePath = (p: string) => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p);
  const current = normalizePath(pathname || '/');

  const handleLogout = async () => {
    await logout();
    router.push('/auth/login');
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-1">
          <BrandLogo href="/" subtitle={subtitle} />
          <button
            type="button"
            className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-hover lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-1" aria-label={`${title} navigation`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const target = normalizePath(item.href);
            const isActive = current === target;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                  isActive
                    ? 'border border-primary/40 bg-primary/15 text-white shadow-glow-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <Icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-secondary' : 'text-text-muted')} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-border pt-4">
        {user ? (
          <div className="rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs">
            <p className="truncate font-semibold text-white">{user.fullName}</p>
            <p className="truncate text-text-muted">{user.email}</p>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-text-secondary hover:bg-danger/15 hover:text-red-300"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
        <Link
          href="/"
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Public Site
        </Link>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-text-secondary">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-secondary" />
          Verifying Cloudflare session...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <Card className="w-full max-w-md border-border-strong">
          <CardHeader>
            <CardTitle>Authentication Required</CardTitle>
            <CardDescription>Sign in with your JIASS account to access {subtitle}.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href="/auth/login">
              <Button variant="primary">Sign In</Button>
            </Link>
            <Link href="/">
              <Button variant="outline">Back Home</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (requireRole === 'admin' && user.role !== 'admin') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <Card className="w-full max-w-md border-danger/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-300">
              <ShieldAlert className="h-5 w-5" />
              Administrator Privileges Required
            </CardTitle>
            <CardDescription>
              Your signed-in account ({user.email}) has role <strong>{user.role}</strong>. Admin access is
              enforced on Cloudflare Pages Functions.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href="/dashboard">
              <Button variant="secondary">Go to Customer Portal</Button>
            </Link>
            <Button variant="outline" onClick={() => void handleLogout()}>
              Sign Out
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-border bg-canvas-elevated lg:block">
        {navContent}
      </aside>

      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        >
          <aside
            className="h-full w-72 border-r border-border bg-canvas-elevated"
            onClick={(e) => e.stopPropagation()}
          >
            {navContent}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border bg-canvas/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-text-primary lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-base font-semibold text-text-primary sm:text-lg">{title}</h1>
          </div>

          <div className="flex items-center gap-2.5">
            <Badge variant={roleTone}>{roleBadge}</Badge>
          </div>
        </header>

        <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
