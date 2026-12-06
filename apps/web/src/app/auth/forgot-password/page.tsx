'use client';

import * as React from 'react';
import Link from 'next/link';
import { Loader2, MailCheck } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';

export default function ForgotPasswordPage() {
  const { pushToast } = useToast();
  const [email, setEmail] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [resultMsg, setResultMsg] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const data = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: email.trim() },
      });
      setResultMsg(data.message);
      pushToast({ tone: 'info', title: 'Reset Request Processed' });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to submit reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Forgot your password?"
      description="Enter your account email to receive a password reset link."
    >
      {resultMsg ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-secondary/40 bg-secondary/10 p-4 text-sm text-cyan-100">
            <div className="flex items-center gap-2 font-semibold text-secondary">
              <MailCheck className="h-4 w-4" />
              Request Accepted
            </div>
            <p className="mt-2 text-xs leading-relaxed text-text-secondary">{resultMsg}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/auth/reset-password" className="flex-1">
              <Button variant="secondary" className="w-full" size="sm">
                Enter Reset Token
              </Button>
            </Link>
            <Link href="/auth/login">
              <Button variant="outline" size="sm">
                Back to Login
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error ? (
            <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-red-200">
              {error}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="forgot-email">Account Email</Label>
            <Input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@example.com"
            />
          </div>

          <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {submitting ? 'Submitting...' : 'Request Reset Link'}
          </Button>

          <div className="border-t border-border pt-4 text-center text-xs">
            <Link href="/auth/login" className="text-secondary hover:underline">
              Return to Sign In
            </Link>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
