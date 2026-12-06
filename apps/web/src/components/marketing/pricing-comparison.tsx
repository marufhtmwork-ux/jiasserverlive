'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, Minus, Sparkles } from 'lucide-react';
import type { PlanDto } from '@jiass/contracts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Modal } from '@/components/ui/dialog';
import { apiRequest } from '@/lib/api-client';
import { cn, formatCurrency } from '@/lib/utils';

const FALLBACK_PLANS: PlanDto[] = [
  {
    id: 'plan_basic',
    slug: 'basic',
    name: 'Basic',
    description: 'Essential emulator optimization and local control for single-rig players.',
    priceMonthlyCents: 900,
    priceYearlyCents: 8400,
    currency: 'USD',
    billingInterval: 'monthly',
    defaultMaxDevices: 1,
    features: [
      '1 Windows PC license binding',
      'BlueStacks & MSI App Player detection',
      'LAN control via mobile & laptop browser',
      'Balanced & Performance safe profiles',
      'Pre-change config backup & restore',
    ],
    isActive: true,
  },
  {
    id: 'plan_pro',
    slug: 'pro',
    name: 'Pro',
    description: 'Built for competitive gamers running multi-instance setups across multiple PCs.',
    priceMonthlyCents: 1900,
    priceYearlyCents: 18000,
    currency: 'USD',
    billingInterval: 'monthly',
    defaultMaxDevices: 3,
    highlighted: true,
    features: [
      'Up to 3 Windows PCs bound',
      'All Basic features + Gaming 120+ FPS profiles',
      'Real-time CPU, RAM & GPU telemetry charts',
      'Custom safe FPS, resolution & CPU/RAM tuning',
      'Priority support ticket queue',
    ],
    isActive: true,
  },
  {
    id: 'plan_premium',
    slug: 'premium',
    name: 'Premium',
    description: 'High-capacity licensing for esports teams, studios, and emulator power operators.',
    priceMonthlyCents: 3900,
    priceYearlyCents: 37200,
    currency: 'USD',
    billingInterval: 'monthly',
    defaultMaxDevices: 10,
    features: [
      'Up to 10 Windows PCs bound',
      'Full fleet license & device revocation controls',
      'Early access to Beta Windows Agent releases',
      'Extended configuration snapshot retention',
      'Dedicated priority onboarding support',
    ],
    isActive: true,
  },
];

const COMPARISON_ROWS: Array<{
  feature: string;
  basic: string | boolean;
  pro: string | boolean;
  premium: string | boolean;
}> = [
  { feature: 'Max Bound Windows PCs', basic: '1 PC', pro: '3 PCs', premium: '10 PCs' },
  { feature: 'BlueStacks & MSI App Player Adapters', basic: true, pro: true, premium: true },
  { feature: 'LAN Control (Mobile & Laptop Browser)', basic: true, pro: true, premium: true },
  { feature: 'Balanced & Performance Profiles', basic: true, pro: true, premium: true },
  { feature: 'Competitive 120+ FPS Gaming Profiles', basic: false, pro: true, premium: true },
  { feature: 'Custom Safe CPU / RAM / FPS Tuning', basic: false, pro: true, premium: true },
  { feature: 'Pre-Change SHA-256 Config Backups', basic: '5 snapshots', pro: '25 snapshots', premium: 'Unlimited' },
  { feature: 'Beta Agent Release Channel Access', basic: false, pro: false, premium: true },
  { feature: 'Priority Support Queue', basic: false, pro: true, premium: true },
];

export function PricingShowcase({ showComparison = true }: { showComparison?: boolean }) {
  const [plans, setPlans] = React.useState<PlanDto[]>(FALLBACK_PLANS);
  const [freeAccessMode, setFreeAccessMode] = React.useState(true);
  const [annual, setAnnual] = React.useState(false);
  const [selectedPlan, setSelectedPlan] = React.useState<PlanDto | null>(null);

  React.useEffect(() => {
    let active = true;
    apiRequest<{ plans: PlanDto[]; freeAccessMode?: boolean }>('/api/plans')
      .then((res) => {
        if (active) {
          if (res.plans.length > 0) {
            setPlans(res.plans);
          }
          if (typeof res.freeAccessMode === 'boolean') {
            setFreeAccessMode(res.freeAccessMode);
          }
        }
      })
      .catch(() => {
        // Keep public catalog fallback when running standalone static preview without Wrangler proxy
      });
    return () => {
      active = false;
    };
  }, []);

  const renderCell = (value: string | boolean) => {
    if (typeof value === 'boolean') {
      return value ? (
        <Check className="mx-auto h-4 w-4 text-success" aria-label="Included" />
      ) : (
        <Minus className="mx-auto h-4 w-4 text-text-muted" aria-label="Not included" />
      );
    }
    return <span className="text-xs font-medium text-text-primary">{value}</span>;
  };

  return (
    <div className="space-y-12">
      {freeAccessMode ? (
        <div className="mx-auto max-w-3xl rounded-2xl border border-success/40 bg-success/10 p-4 text-center text-sm text-emerald-100">
          <strong className="text-emerald-300">Open Beta Free Access Active:</strong> All accounts can register and claim a{' '}
          <strong className="text-white">Free 3-PC Testing License (`$0`)</strong> while paid billing is deferred.
        </div>
      ) : null}

      <div className="flex flex-col items-center gap-4 text-center">
        <div className="inline-flex items-center rounded-full border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setAnnual(false)}
            className={cn(
              'rounded-full px-4 py-1.5 text-xs font-semibold transition-all',
              !annual ? 'bg-primary text-white shadow-glow-primary' : 'text-text-secondary hover:text-text-primary',
            )}
          >
            Monthly Billing
          </button>
          <button
            type="button"
            onClick={() => setAnnual(true)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-all',
              annual ? 'bg-primary text-white shadow-glow-primary' : 'text-text-secondary hover:text-text-primary',
            )}
          >
            Annual Billing
            <span className="rounded bg-success/20 px-1.5 py-0.5 text-[10px] text-emerald-300">Save ~20%</span>
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {plans.map((plan) => {
          const price = annual ? Math.round(plan.priceYearlyCents / 12) : plan.priceMonthlyCents;
          return (
            <Card
              key={plan.id}
              className={cn(
                'relative flex flex-col justify-between transition-transform duration-200 hover:-translate-y-1',
                plan.highlighted && 'border-primary/70 border-glow-primary',
              )}
            >
              <div>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-xl">{plan.name}</CardTitle>
                    {plan.highlighted ? (
                      <Badge variant="primary">
                        <Sparkles className="h-3 w-3" /> Most Popular
                      </Badge>
                    ) : (
                      <Badge variant="default">
                        {plan.defaultMaxDevices} PC{plan.defaultMaxDevices > 1 ? 's' : ''}
                      </Badge>
                    )}
                  </div>
                  <CardDescription className="min-h-[40px]">{plan.description}</CardDescription>
                </CardHeader>

                <CardContent className="space-y-6">
                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-4xl font-bold tracking-tight text-white">
                        {freeAccessMode ? '$0' : formatCurrency(price, plan.currency)}
                      </span>
                      <span className="text-sm text-text-secondary">
                        {freeAccessMode ? '/ Free Beta' : '/ month'}
                      </span>
                    </div>
                    {freeAccessMode ? (
                      <p className="mt-1 text-xs text-emerald-300">
                        Paid billing paused during beta • Regular {formatCurrency(price, plan.currency)}/mo
                      </p>
                    ) : annual ? (
                      <p className="mt-1 text-xs text-secondary">
                        Billed {formatCurrency(plan.priceYearlyCents, plan.currency)} yearly
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-text-muted">Cancel anytime • Instant license key</p>
                    )}
                  </div>

                  <ul className="space-y-2.5 text-sm">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-text-secondary">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </div>

              <CardFooter className="border-t-0 pt-2">
                {freeAccessMode ? (
                  <Link href="/auth/register" className="w-full">
                    <Button variant={plan.highlighted ? 'primary' : 'outline'} className="w-full">
                      Start Free Testing
                    </Button>
                  </Link>
                ) : (
                  <Button
                    variant={plan.highlighted ? 'primary' : 'outline'}
                    className="w-full"
                    onClick={() => setSelectedPlan(plan)}
                  >
                    Select {plan.name}
                  </Button>
                )}
              </CardFooter>
            </Card>
          );
        })}
      </div>

      {showComparison ? (
        <div className="overflow-hidden rounded-xl border border-border bg-surface/60">
          <div className="border-b border-border px-6 py-4">
            <h3 className="text-base font-semibold text-text-primary">Plan Comparison Matrix</h3>
            <p className="text-xs text-text-secondary">Side-by-side breakdown across Basic, Pro, and Premium tiers</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas-elevated/80 text-xs uppercase tracking-wider text-text-secondary">
                  <th className="px-6 py-3.5">Capability</th>
                  <th className="px-6 py-3.5 text-center">Basic</th>
                  <th className="px-6 py-3.5 text-center text-purple-300">Pro</th>
                  <th className="px-6 py-3.5 text-center">Premium</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature} className="border-b border-border/50 last:border-b-0">
                    <td className="px-6 py-3.5 text-sm text-text-secondary">{row.feature}</td>
                    <td className="px-6 py-3.5 text-center">{renderCell(row.basic)}</td>
                    <td className="px-6 py-3.5 text-center">{renderCell(row.pro)}</td>
                    <td className="px-6 py-3.5 text-center">{renderCell(row.premium)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <Modal
        open={Boolean(selectedPlan)}
        onClose={() => setSelectedPlan(null)}
        title={`${selectedPlan?.name ?? ''} Plan — Checkout Integration Pending`}
        description="Automated payment processor checkout (Stripe / Paddle / Lemon Squeezy) is pending gateway selection."
        footer={
          <Button variant="primary" onClick={() => setSelectedPlan(null)}>
            Close
          </Button>
        }
      >
        {selectedPlan ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-border bg-canvas-elevated p-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-text-primary">{selectedPlan.name} Plan</span>
                <Badge variant="secondary">{selectedPlan.defaultMaxDevices} Windows PCs</Badge>
              </div>
              <p className="mt-1 text-xs text-text-secondary">{selectedPlan.description}</p>
              <p className="mt-3 text-lg font-bold text-white">
                {formatCurrency(
                  annual ? selectedPlan.priceYearlyCents : selectedPlan.priceMonthlyCents,
                  selectedPlan.currency,
                )}{' '}
                <span className="text-xs font-normal text-text-secondary">
                  / {annual ? 'year' : 'month'}
                </span>
              </p>
            </div>
            <div className="rounded-lg border border-warning/35 bg-warning/10 p-3 text-xs text-amber-200">
              Payment Gateway Pending: Administrators can issue licenses directly via the Admin Dashboard until online
              checkout webhook integration is finalized.
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
