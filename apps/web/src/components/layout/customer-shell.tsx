'use client';

import { BookOpen, Download, KeyRound, Laptop, LayoutDashboard, Settings } from 'lucide-react';
import { PortalShell, type PortalNavItem } from '@/components/layout/portal-shell';

const CUSTOMER_NAV: PortalNavItem[] = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/dashboard/manual', label: 'User Manual', icon: BookOpen },
  { href: '/dashboard/licenses', label: 'License Management', icon: KeyRound },
  { href: '/dashboard/devices', label: 'Device Management', icon: Laptop },
  { href: '/dashboard/download', label: 'Agent Download', icon: Download },
  { href: '/dashboard/settings', label: 'Account Settings', icon: Settings },
];

export function CustomerShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <PortalShell
      title={title}
      subtitle="Customer Portal"
      roleBadge="Cloudflare D1 Session"
      roleTone="secondary"
      requireRole="customer"
      navItems={CUSTOMER_NAV}
    >
      {children}
    </PortalShell>
  );
}
