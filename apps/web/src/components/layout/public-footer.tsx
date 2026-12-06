import Link from 'next/link';
import { BrandLogo } from '@/components/ui/brand-logo';

export function PublicFooter() {
  return (
    <footer className="border-t border-border bg-canvas-elevated/80">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="space-y-3">
            <BrandLogo subtitle="Commercial Windows Emulator Platform" />
            <p className="text-xs leading-relaxed text-text-secondary">
              Built for BlueStacks and MSI App Player (`HD-Player.exe`) optimization and authorized LAN remote control.
              Transparent Windows Service — zero stealth behavior.
            </p>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-text-primary">Product</h4>
            <ul className="mt-3 space-y-2 text-sm text-text-secondary">
              <li><Link href="/#emulators" className="hover:text-text-primary">Supported Emulators</Link></li>
              <li><Link href="/#features" className="hover:text-text-primary">Performance Features</Link></li>
              <li><Link href="/pricing" className="hover:text-text-primary">Pricing & Plans</Link></li>
              <li><Link href="/dashboard/download" className="hover:text-text-primary">Windows Agent</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-text-primary">Portals (Phase 1 UI)</h4>
            <ul className="mt-3 space-y-2 text-sm text-text-secondary">
              <li><Link href="/auth/login" className="hover:text-text-primary">Customer Login</Link></li>
              <li><Link href="/auth/register" className="hover:text-text-primary">Create Account</Link></li>
              <li><Link href="/dashboard" className="hover:text-text-primary">Customer Dashboard</Link></li>
              <li><Link href="/admin" className="hover:text-text-primary">Admin Dashboard</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-text-primary">Architecture & Trust</h4>
            <ul className="mt-3 space-y-2 text-sm text-text-secondary">
              <li>Cloudflare Pages + D1 Edge Platform</li>
              <li>Windows 10/11 Transparent Service</li>
              <li>SHA-256 Pre-Change Config Backups</li>
              <li>LAN-Only Remote Access (v1 MVP)</li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-6 text-xs text-text-muted">
          <p>© 2026 JIASS Emulator Optimizer. All rights reserved.</p>
          <p>Primary Domain: jiasserver.pages.dev — Phase 1 Frontend Preview</p>
        </div>
      </div>
    </footer>
  );
}
