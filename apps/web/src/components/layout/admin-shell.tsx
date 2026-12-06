'use client';

import {
  Activity,
  CreditCard,
  FileCode2,
  KeyRound,
  Laptop,
  LayoutDashboard,
  LifeBuoy,
  Package,
  Settings,
  Users,
} from 'lucide-react';
import { PortalShell, type PortalNavItem } from '@/components/layout/portal-shell';

const ADMIN_NAV: PortalNavItem[] = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/customers', label: 'Customers', icon: Users },
  { href: '/admin/licenses', label: 'Licenses', icon: KeyRound },
  { href: '/admin/plans', label: 'Subscription Plans', icon: Package },
  { href: '/admin/devices', label: 'Devices', icon: Laptop },
  { href: '/admin/releases', label: 'Agent Releases', icon: FileCode2 },
  { href: '/admin/payments', label: 'Payments', icon: CreditCard },
  { href: '/admin/audit-logs', label: 'Audit Logs', icon: Activity },
  { href: '/admin/support', label: 'Support Tickets', icon: LifeBuoy },
  { href: '/admin/settings', label: 'Admin Settings', icon: Settings },
];

export function AdminShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <PortalShell
      title={title}
      subtitle="Admin Operations"
      roleBadge="Admin Verified"
      roleTone="warning"
      requireRole="admin"
      navItems={ADMIN_NAV}
    >
      {children}
    </PortalShell>
  );
}
