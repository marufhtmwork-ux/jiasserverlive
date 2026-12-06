'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, MailWarning, RefreshCw } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';

function VerifyEmailView() {
  const searchParams = useSearchParams();
  const { pushToast } = useToast();
  const queryToken = searchParams.get('token') ?? '';

  const [tokenInput, setTokenInput] = React.useState(queryToken);
  const [resendEmail, setResendEmail] = React.useState('');
  const [status, setStatus] = React.useState<'idle' | 'verifying' | 'verified' | 'error'>(
    queryToken ? 'verifying' : 'idle',
  );
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [cooldown, setCooldown] = React.useState(0);

  const verifyToken = React.useCallback(
    async (tok: string) => {
      if (!tok.trim()) return;
      setStatus('verifying');
      setErrorMsg(null);
      try {
        await apiRequest<{ verified: boolean }>('/api/auth/verify-email', {
          method: 'POST',
          body: { token: tok.trim() },
        });
        setStatus('verified');
        pushToast({ tone: 'success', title: 'Email Address Verified' });
      } catch (err) {
        setStatus('error');
        setErrorMsg(err instanceof ApiClientError ? err.message : 'Verification failed.');
      }
    },
    [pushToast],
  );

  React.useEffect(() => {
    if (queryToken) {
      setTokenInput(queryToken);
      void verifyToken(queryToken);
    }
  }, [queryToken, verifyToken]);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resendEmail.includes('@')) return;
    setCooldown(30);
    try {
      const data = await apiRequest<{ message: string }>('/api/auth/resend-verification', {
        method: 'POST',
        body: { email: resendEmail.trim() },
      });
      pushToast({ tone: 'info', title: 'Verification Request Sent', description: data.message });
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Resend Notice',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {status === 'verifying' ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-canvas-elevated p-6 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Verifying token with Cloudflare D1...
        </div>
      ) : null}

      {status === 'verified' ? (
        <div className="space-y-4 rounded-xl border border-success/40 bg-success/10 p-5 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
          <div className="space-y-1">
            <Badge variant="success">Verified in Cloudflare D1</Badge>
            <h3 className="text-base font-semibold text-white">Email Address Verified</h3>
            <p className="text-xs text-text-secondary">
              You can now sign in to claim licenses and activate Windows PCs.
            </p>
          </div>
          <Link href="/auth/login">
            <Button variant="primary" className="w-full">
              Continue to Sign In
            </Button>
          </Link>
        </div>
      ) : null}

      {status === 'error' && errorMsg ? (
        <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-4 text-xs text-amber-100">
          <div className="flex items-center gap-2 font-semibold text-warning">
            <MailWarning className="h-4 w-4" />
            Verification Failed
          </div>
          <p>{errorMsg}</p>
        </div>
      ) : null}

      {status !== 'verified' ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="verify-tok">Verification Token</Label>
            <div className="flex gap-2">
              <Input
                id="verify-tok"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste verification token"
                className="font-mono text-xs"
              />
              <Button variant="primary" onClick={() => void verifyToken(tokenInput)}>
                Verify
              </Button>
            </div>
          </div>

          <form onSubmit={handleResend} className="space-y-3 border-t border-border pt-4">
            <Label htmlFor="resend-email">Resend Verification Link</Label>
            <Input
              id="resend-email"
              type="email"
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              placeholder="you@example.com"
            />
            <Button type="submit" variant="outline" className="w-full" disabled={cooldown > 0}>
              <RefreshCw className="h-4 w-4" />
              {cooldown > 0 ? `Resend available in ${cooldown}s` : 'Resend Verification Email'}
            </Button>
          </form>
        </>
      ) : null}

      <div className="border-t border-border pt-4 text-center text-xs">
        <Link href="/auth/login" className="text-secondary hover:underline">
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <AuthShell
      title="Verify your email"
      description="Confirm ownership of your email address to activate licensing features."
    >
      <React.Suspense fallback={<p className="text-sm text-text-secondary">Loading verification state...</p>}>
        <VerifyEmailView />
      </React.Suspense>
    </AuthShell>
  );
}
