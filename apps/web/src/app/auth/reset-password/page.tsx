'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { KeyRound, Loader2 } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const { pushToast } = useToast();
  const queryToken = searchParams.get('token') ?? '';

  const [token, setToken] = React.useState(queryToken);
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    if (queryToken) setToken(queryToken);
  }, [queryToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      setError('A password reset token is required.');
      return;
    }
    if (password.length < 10) {
      setError('New password must be at least 10 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await apiRequest<{ reset: boolean }>('/api/auth/reset-password', {
        method: 'POST',
        body: { token: token.trim(), newPassword: password },
      });
      setDone(true);
      pushToast({
        tone: 'success',
        title: 'Password Updated',
        description: 'All prior sessions were revoked in Cloudflare D1.',
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error ? (
        <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-red-200">{error}</div>
      ) : null}

      {done ? (
        <div className="space-y-3 rounded-lg border border-success/40 bg-success/10 p-4 text-xs text-emerald-100">
          <p className="font-semibold text-success">Password Reset Complete</p>
          <p>Sign in with your new password to create a fresh session.</p>
          <Link href="/auth/login">
            <Button size="sm" variant="primary">Go to Login</Button>
          </Link>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="reset-token">Reset Token</Label>
            <Input
              id="reset-token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste single-use token from email"
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reset-pass">New Password</Label>
            <Input
              id="reset-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 10 characters"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reset-confirm">Confirm New Password</Label>
            <Input
              id="reset-confirm"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Re-enter new password"
            />
          </div>
          <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {submitting ? 'Updating...' : 'Update Password'}
          </Button>
        </>
      )}
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthShell
      title="Set a new password"
      description="Choose a strong password for your JIASS account."
    >
      <React.Suspense fallback={<p className="text-sm text-text-secondary">Loading reset form...</p>}>
        <ResetPasswordForm />
      </React.Suspense>
    </AuthShell>
  );
}
