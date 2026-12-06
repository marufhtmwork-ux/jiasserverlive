'use client';

import * as React from 'react';
import { Edit3, Loader2, Plus } from 'lucide-react';
import type { PlanDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Modal } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatCurrency } from '@/lib/utils';

export default function AdminPlansPage() {
  const { pushToast } = useToast();
  const [plans, setPlans] = React.useState<PlanDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [editing, setEditing] = React.useState<PlanDto | null>(null);
  const [isNew, setIsNew] = React.useState(false);

  const [slug, setSlug] = React.useState('');
  const [name, setName] = React.useState('');
  const [priceUsd, setPriceUsd] = React.useState('19');
  const [maxDevices, setMaxDevices] = React.useState('3');
  const [isActive, setIsActive] = React.useState(true);

  const loadPlans = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ plans: PlanDto[] }>('/api/admin/plans');
      setPlans(res.plans);
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load plans',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  React.useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const openEditor = (plan: PlanDto | null) => {
    if (plan) {
      setIsNew(false);
      setEditing(plan);
      setSlug(plan.slug);
      setName(plan.name);
      setPriceUsd(String(plan.priceMonthlyCents / 100));
      setMaxDevices(String(plan.defaultMaxDevices));
      setIsActive(plan.isActive);
    } else {
      setIsNew(true);
      setEditing({
        id: 'new',
        slug: 'team',
        name: 'Team',
        description: 'Multi-rig commercial plan.',
        priceMonthlyCents: 2900,
        priceYearlyCents: 27840,
        currency: 'USD',
        billingInterval: 'monthly',
        defaultMaxDevices: 5,
        features: ['5 bound Windows PCs', 'All Gaming Profiles', 'LAN Mobile Control'],
        isActive: true,
      });
      setSlug('team');
      setName('Team');
      setPriceUsd('29');
      setMaxDevices('5');
      setIsActive(true);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const monthlyCents = Math.max(0, Math.round((Number(priceUsd) || 0) * 100));
    const yearlyCents = Math.round(monthlyCents * 12 * 0.8);
    try {
      if (isNew) {
        await apiRequest('/api/admin/plans', {
          method: 'POST',
          body: {
            slug: slug.trim().toLowerCase(),
            name: name.trim(),
            description: editing.description,
            priceCents: monthlyCents,
            priceYearlyCents: yearlyCents,
            defaultMaxDevices: Math.max(1, Number(maxDevices) || 1),
            features: editing.features,
            isActive,
          },
        });
        pushToast({ tone: 'success', title: 'Plan created in Cloudflare D1' });
      } else {
        await apiRequest(`/api/admin/plans/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: {
            name: name.trim(),
            priceCents: monthlyCents,
            priceYearlyCents: yearlyCents,
            defaultMaxDevices: Math.max(1, Number(maxDevices) || 1),
            isActive,
          },
        });
        pushToast({ tone: 'success', title: 'Plan updated in Cloudflare D1' });
      }
      setEditing(null);
      await loadPlans();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Save failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  return (
    <AdminShell title="Subscription Plans">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Commercial Plan Catalog</h2>
          <p className="text-sm text-text-secondary">Configure device seats, pricing, and public visibility.</p>
        </div>
        <Button variant="primary" onClick={() => openEditor(null)}>
          <Plus className="h-4 w-4" />
          New Plan
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading plans...
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-3">
          {plans.map((plan) => (
            <Card key={plan.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{plan.name}</CardTitle>
                  <Badge variant={plan.isActive ? 'success' : 'default'}>
                    {plan.isActive ? 'Active' : 'Disabled'}
                  </Badge>
                </div>
                <CardDescription>{plan.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-2xl font-bold text-white">
                  {formatCurrency(plan.priceMonthlyCents)}{' '}
                  <span className="text-xs text-text-secondary">/ mo</span>
                </p>
                <p className="text-xs text-secondary">Default device limit: {plan.defaultMaxDevices} PCs</p>
                <ul className="space-y-1 text-xs text-text-secondary">
                  {plan.features.map((f) => (
                    <li key={f}>• {f}</li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter>
                <Button variant="outline" size="sm" className="w-full" onClick={() => openEditor(plan)}>
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit Plan
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={isNew ? 'Create Subscription Plan' : `Edit Plan — ${editing?.name ?? ''}`}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {isNew ? (
            <div className="space-y-1.5">
              <Label htmlFor="plan-slug">Slug</Label>
              <Input id="plan-slug" value={slug} onChange={(e) => setSlug(e.target.value)} />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="plan-name">Plan Name</Label>
            <Input id="plan-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="plan-price">Monthly Price (USD)</Label>
              <Input id="plan-price" type="number" value={priceUsd} onChange={(e) => setPriceUsd(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-dev">Default Max Devices</Label>
              <Input
                id="plan-dev"
                type="number"
                min={1}
                value={maxDevices}
                onChange={(e) => setMaxDevices(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-border bg-surface text-primary"
            />
            Plan visible on public pricing page
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Plan
            </Button>
          </div>
        </form>
      </Modal>
    </AdminShell>
  );
}
