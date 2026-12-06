import { PublicHeader } from '@/components/layout/public-header';
import { PublicFooter } from '@/components/layout/public-footer';
import { PricingShowcase } from '@/components/marketing/pricing-comparison';
import { Badge } from '@/components/ui/badge';

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <PublicHeader />

      <main className="mx-auto max-w-7xl space-y-10 px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="mx-auto max-w-3xl space-y-3 text-center">
          <Badge variant="primary">Licensing Tiers</Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            Choose Your JIASS Optimizer Plan
          </h1>
          <p className="text-base text-text-secondary">
            Bind 1, 3, or 10 Windows machines with instant signed license leases, LAN browser pairing, and adapter-safe
            BlueStacks &amp; MSI App Player optimization.
          </p>
        </div>

        <PricingShowcase showComparison />
      </main>

      <PublicFooter />
    </div>
  );
}
