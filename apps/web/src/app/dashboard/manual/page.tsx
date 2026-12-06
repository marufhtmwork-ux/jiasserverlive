'use client';

import { CustomerShell } from '@/components/layout/customer-shell';
import { UserManualContent } from '@/components/manual/user-manual-content';

export default function CustomerManualPage() {
  return (
    <CustomerShell title="User Manual & Setup Guide">
      <UserManualContent inPortal />
    </CustomerShell>
  );
}
