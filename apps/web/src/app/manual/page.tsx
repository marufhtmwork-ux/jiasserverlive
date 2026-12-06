import { PublicHeader } from '@/components/layout/public-header';
import { PublicFooter } from '@/components/layout/public-footer';
import { UserManualContent } from '@/components/manual/user-manual-content';

export default function PublicManualPage() {
  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <PublicHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <UserManualContent />
      </main>
      <PublicFooter />
    </div>
  );
}
