import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  Cpu,
  Gauge,
  HardDriveDownload,
  Layers,
  Lock,
  MonitorSmartphone,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Wifi,
} from 'lucide-react';
import { PublicHeader } from '@/components/layout/public-header';
import { PublicFooter } from '@/components/layout/public-footer';
import { PricingShowcase } from '@/components/marketing/pricing-comparison';
import { FaqAccordion } from '@/components/marketing/faq-accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const KEY_FEATURES = [
  {
    icon: Wifi,
    title: 'LAN Mobile & Laptop Control',
    description:
      'Control emulators from any phone, tablet, or secondary laptop on the same Wi-Fi/LAN at http://<lan-ip>:4545.',
  },
  {
    icon: Activity,
    title: 'Real-Time CPU, RAM & GPU Telemetry',
    description:
      'Stream per-second host utilization and individual HD-Player.exe instance resource usage cleanly in your browser.',
  },
  {
    icon: Sliders,
    title: 'Capability-Gated Safe Profiles',
    description:
      'Apply Balanced, Performance, or Competitive Gaming profiles tailored strictly to what each emulator adapter supports.',
  },
  {
    icon: RotateCcw,
    title: 'Pre-Change Backup & Instant Restore',
    description:
      'Every tuning operation creates a SHA-256 verified config snapshot before touching disk so rollbacks stay deterministic.',
  },
  {
    icon: ShieldCheck,
    title: 'Transparent Windows Service',
    description:
      'Runs cleanly as JiassAgentService at Windows startup with Private-network firewall rules and full uninstall support.',
  },
  {
    icon: Lock,
    title: 'Zero-Trust Pairing & Cloud Licensing',
    description:
      '6-digit OTP + QR pairing on LAN backed by Cloudflare Pages Functions, D1 device limits, and signed license leases.',
  },
];

const STEPS = [
  {
    step: '01',
    title: 'License Your Account',
    desc: 'Pick Basic, Pro, or Premium on jiasserver.pages.dev and receive a device-scoped license key.',
  },
  {
    step: '02',
    title: 'Install Transparent Windows Agent',
    desc: 'Run the Windows installer once; JiassAgentService starts automatically with Windows.',
  },
  {
    step: '03',
    title: 'Pair Mobile or Laptop on LAN',
    desc: 'Open http://127.0.0.1:4545, generate a 6-digit QR code, and pair any browser on your local Wi-Fi.',
  },
  {
    step: '04',
    title: 'Monitor, Optimize & Control',
    desc: 'Restart BlueStacks or MSI instances, watch CPU/RAM/GPU metrics, and apply backed-up optimization profiles.',
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <PublicHeader />

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-border/80 bg-jiass-hero">
        <div className="bg-jiass-grid bg-[size:42px_42px]">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
            <div className="space-y-6 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2.5">
                <Badge variant="primary">Commercial Windows SaaS + Local Agent</Badge>
                <Badge variant="secondary">BlueStacks &amp; MSI App Player</Badge>
              </div>

              <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl">
                Precision Android Emulator{' '}
                <span className="bg-gradient-to-r from-purple-400 via-primary to-secondary bg-clip-text text-transparent">
                  Optimization &amp; LAN Control
                </span>
              </h1>

              <p className="max-w-2xl text-base leading-relaxed text-text-secondary sm:text-lg">
                Take full command of your Windows <strong className="text-text-primary">BlueStacks</strong> and{' '}
                <strong className="text-text-primary">MSI App Player</strong> instances from your PC, laptop, or
                smartphone on the same Wi-Fi. Powered by a transparent Windows background service, safe optimization
                profiles, and automated configuration backups.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link href="/pricing">
                  <Button size="lg" variant="primary">
                    View Licensing Plans
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/dashboard">
                  <Button size="lg" variant="outline">
                    Customer Portal
                  </Button>
                </Link>
                <Link href="/auth/register">
                  <Button size="lg" variant="ghost">
                    Create Account
                  </Button>
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-border/70 pt-6 sm:max-w-lg">
                <div>
                  <p className="text-xs uppercase tracking-wider text-text-muted">Adapters</p>
                  <p className="mt-1 text-lg font-bold text-white">2 Engines</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-text-muted">Access Mode</p>
                  <p className="mt-1 text-lg font-bold text-secondary">LAN Only MVP</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-text-muted">Safety Model</p>
                  <p className="mt-1 text-lg font-bold text-success">Auto Backup</p>
                </div>
              </div>
            </div>

            {/* Hero Control Panel Preview Card */}
            <div className="lg:col-span-5">
              <Card className="border-border-strong/90 border-glow-primary p-1">
                <div className="rounded-lg bg-canvas-elevated p-5">
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-secondary">
                        Local Control Deck Preview
                      </p>
                      <p className="text-xs text-text-muted">http://192.168.1.105:4545 (DEMO UI)</p>
                    </div>
                    <Badge variant="warning">DEMO PREVIEW</Badge>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <div className="rounded-lg border border-border bg-surface/80 p-3">
                      <p className="text-[11px] text-text-muted">Host CPU</p>
                      <p className="mt-1 text-xl font-bold text-white">34%</p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface/80 p-3">
                      <p className="text-[11px] text-text-muted">RAM Used</p>
                      <p className="mt-1 text-xl font-bold text-secondary">12.4 GB</p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface/80 p-3">
                      <p className="text-[11px] text-text-muted">GPU Load</p>
                      <p className="mt-1 text-xl font-bold text-purple-300">41%</p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    <div className="flex items-center justify-between rounded-lg border border-border bg-surface/70 px-3.5 py-2.5">
                      <div>
                        <p className="text-sm font-semibold text-white">BlueStacks • Pie64</p>
                        <p className="text-xs text-text-secondary">HD-Player.exe • 120 FPS Target (Demo)</p>
                      </div>
                      <Badge variant="success">Running</Badge>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-border bg-surface/70 px-3.5 py-2.5">
                      <div>
                        <p className="text-sm font-semibold text-white">MSI App Player • Nougat32</p>
                        <p className="text-xs text-text-secondary">HD-Player.exe • Balanced Profile (Demo)</p>
                      </div>
                      <Badge variant="default">Standby</Badge>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between rounded-lg border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-xs text-purple-200">
                    <span>Pre-Change Backup Verified</span>
                    <span className="font-mono text-secondary">SHA-256 Ready</span>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* Product Introduction & Supported Emulators */}
      <section id="emulators" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-3xl space-y-3">
          <Badge variant="secondary">Dedicated Adapter Architecture</Badge>
          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Built Specifically for BlueStacks &amp; MSI App Player
          </h2>
          <p className="text-base text-text-secondary">
            Both emulators run under <code className="rounded bg-surface px-1.5 py-0.5 text-secondary">HD-Player.exe</code>.
            Instead of guessing with generic process killers, JIASS implements isolated adapters that inspect registry
            roots, install paths, and instance arguments accurately.
          </p>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <Card className="hover:border-primary/60">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-xl text-white">BlueStacks Android Emulator</CardTitle>
                <Badge variant="primary">BlueStacksAdapter</Badge>
              </div>
              <CardDescription>
                Full instance discovery, session-safe launch &amp; restart, and capability-aware config management.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-text-secondary">
              <div className="flex items-center gap-2.5">
                <Layers className="h-4 w-4 text-primary" />
                <span>Multi-instance detection (Pie64, Nougat32, Android 11)</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Cpu className="h-4 w-4 text-secondary" />
                <span>CPU core, RAM, FPS cap &amp; resolution tuning where supported</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-success" />
                <span>Isolated HD-Player.exe targeting without affecting MSI App Player</span>
              </div>
            </CardContent>
          </Card>

          <Card className="hover:border-secondary/60">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-xl text-white">MSI App Player</CardTitle>
                <Badge variant="secondary">MsiAppPlayerAdapter</Badge>
              </div>
              <CardDescription>
                Purpose-built adapter recognizing MSI App Player registry keys, engine configs, and process flags.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-text-secondary">
              <div className="flex items-center gap-2.5">
                <Layers className="h-4 w-4 text-secondary" />
                <span>Accurate binary &amp; data-directory disambiguation</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Gauge className="h-4 w-4 text-primary" />
                <span>Gaming &amp; Performance preset validation per MSI capability matrix</span>
              </div>
              <div className="flex items-center gap-2.5">
                <HardDriveDownload className="h-4 w-4 text-success" />
                <span>Atomic configuration swaps with automatic SHA-256 backup snapshots</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Key Features & Performance Optimization */}
      <section id="features" className="border-y border-border/70 bg-canvas-elevated/60">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl space-y-3">
              <Badge variant="primary">Core Platform Capabilities</Badge>
              <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Engineered for Stability, Visibility &amp; Safe FPS Tuning
              </h2>
              <p className="text-base text-text-secondary">
                Every control path combines strict input validation, Windows Service transparency, and local LAN
                responsiveness across desktop, laptop, and mobile browsers.
              </p>
            </div>
            <Link href="/dashboard/download">
              <Button variant="secondary">
                <MonitorSmartphone className="h-4 w-4" />
                Preview Agent Onboarding
              </Button>
            </Link>
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {KEY_FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <Card key={feat.title} className="hover:border-border-strong">
                  <CardHeader>
                    <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-primary/40 bg-primary/15 text-secondary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <CardTitle>{feat.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm leading-relaxed text-text-secondary">{feat.description}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-2xl space-y-3">
          <Badge variant="secondary">Workflow</Badge>
          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            From Purchase to LAN Mobile Control in Four Steps
          </h2>
        </div>

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((item) => (
            <Card key={item.step} className="relative overflow-hidden">
              <CardHeader>
                <span className="text-xs font-bold tracking-widest text-secondary">STEP {item.step}</span>
                <CardTitle className="mt-1 text-lg">{item.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-text-secondary">{item.desc}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Pricing Section */}
      <section id="pricing" className="border-y border-border/70 bg-canvas-elevated/60">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="mx-auto mb-10 max-w-2xl space-y-3 text-center">
            <Badge variant="primary">Commercial Licensing</Badge>
            <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Predictable Plans Scaled by Bound PCs
            </h2>
            <p className="text-base text-text-secondary">
              All plans include transparent Windows Service execution, local LAN control, and pre-change backup safety.
            </p>
          </div>
          <PricingShowcase showComparison={false} />
          <div className="mt-8 text-center">
            <Link href="/pricing">
              <Button variant="outline">
                Compare All Plan Specifications
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mb-10 space-y-3 text-center">
          <Badge variant="secondary">FAQ</Badge>
          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Frequently Asked Questions</h2>
        </div>
        <FaqAccordion />
      </section>

      <PublicFooter />
    </div>
  );
}
