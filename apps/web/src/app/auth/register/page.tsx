'use client';

import * as React from 'react';
import Link from 'next/link';
import { Loader2, UserPlus } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';

interface RegisterResult {
  email: string;
  emailVerified: boolean;
  emailDeliveryMode: string;
  emailDelivered: boolean;
  message: string;
}

export default function RegisterPage() {
  const { pushToast } = useToast();
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [acceptedTerms, setAcceptedTerms] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<RegisterResult | null>(null);

  const strengthScore =
    (password.length >= 10 ? 1 : 0) +
    (/[A-Z]/.test(password) ? 1 : 0) +
    (/[0-9]/.test(password) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(password) ? 1 : 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Accept the service & transparent agent terms to continue.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const data = await apiRequest<RegisterResult>('/api/auth/register', {
        method: 'POST',
        body: { fullName: fullName.trim(), email: email.trim(), password },
      });
      setResult(data);
      pushToast({
        tone: data.emailDelivered ? 'success' : 'warning',
        title: 'Account Created',
        description: data.message,
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Create your JIASS account"
      description="Register to manage licenses and bind Windows PCs."
    >
      {result ? (
        <div className="space-y-4">
          <div className="space-y-2 rounded-xl border border-secondary/40 bg-secondary/10 p-4 text-xs text-cyan-100">
            <p className="text-sm font-semibold text-secondary">Registration Saved in Cloudflare D1</p>
            <p>{result.message}</p>
            <p className="text-text-secondary">
              Email delivery mode: <code className="font-mono text-white">{result.emailDeliveryMode}</code>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {result.emailVerified ? (
              <Link href="/auth/login" className="flex-1">
                <Button variant="primary" className="w-full" size="sm">
                  Sign In &amp; Open User Manual
                </Button>
              </Link>
            ) : (
              <>
                <Link href="/auth/verify-email" className="flex-1">
                  <Button variant="primary" className="w-full" size="sm">
                    Verify Email
                  </Button>
                </Link>
                <Link href="/auth/login">
                  <Button variant="outline" size="sm">
                    Go to Login
                  </Button>
                </Link>
              </>
            )}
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
            <Label htmlFor="reg-name">Full Name</Label>
            <Input
              id="reg-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Alex Mercer"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-email">Email Address</Label>
            <Input
              id="reg-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@example.com"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-password">Password (10+ characters)</Label>
            <Input
              id="reg-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
            />
            <div className="flex gap-1 pt-1" aria-label="Password strength">
              {[1, 2, 3, 4].map((level) => (
                <span
                  key={level}
                  className={`h-1.5 flex-1 rounded-full ${
                    strengthScore >= level
                      ? strengthScore >= 3
                        ? 'bg-success'
                        : 'bg-warning'
                      : 'bg-border'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-confirm">Confirm Password</Label>
            <Input
              id="reg-confirm"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 rounded border-border bg-canvas-elevated text-primary"
            />
            <span>
              I understand the Windows Agent installs as a transparent Windows service with local LAN access.
            </span>
          </label>

          <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {submitting ? 'Creating Account...' : 'Create Account'}
          </Button>

          <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-text-secondary">
            <span>Already registered?</span>
            <Link href="/auth/login" className="font-medium text-secondary hover:underline">
              Sign in
            </Link>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
