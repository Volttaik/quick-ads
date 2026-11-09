'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, Link2, MessageSquare, Phone } from 'lucide-react';
import { Button } from '@heroui/react';
import { PackageArt } from '@/components/PackageArt';
import { useStore } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * First-time onboarding.
 *
 * Six short steps, shown once per account: the state lives in user preferences
 * (see /api/settings), so a new browser, a cleared cache or a second device
 * never brings the tour back. Skipping counts as seen.
 */

type ArtKind = 'welcome' | 'create' | 'packages' | 'page' | 'reach' | 'ready';

const STEPS: { title: string; body: string; art: ArtKind }[] = [
  {
    title: 'Welcome to Quick Ads',
    body: 'Quick Ads puts your business in front of buyers across Nigeria through telecommunications services — one short introduction, one link, straight to the people you want to reach.',
    art: 'welcome',
  },
  {
    title: 'Create your advertisement',
    body: 'Add your business name, a short description, your contact details and the photos and videos that show what you sell. It takes a few minutes.',
    art: 'create',
  },
  {
    title: 'Choose your package',
    body: 'Pick how many people you want to reach. Every package covers one campaign, with distribution spread over a set number of days.',
    art: 'packages',
  },
  {
    title: 'Your advertisement gets its own page',
    body: 'Every advertisement gets a public, shareable page with your images, videos, business details and contact buttons. Anyone can open it — no account needed.',
    art: 'page',
  },
  {
    title: 'We distribute your advertisement',
    body: 'We send a short text message through telecommunications services with a link to your website and your advertisement page. The full advertisement opens from that link.',
    art: 'reach',
  },
  {
    title: "You're all set",
    body: "Let's get your first advertisement out there. You can replay this tour any time from Settings.",
    art: 'ready',
  },
];

/** Shared wave backdrop, drawn in the same language as the package cards. */
function Waves({ id, tone = '#F2661B', sky = '#FFF4E8' }: { id: string; tone?: string; sky?: string }) {
  return (
    <svg viewBox="0 0 480 220" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full">
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor={sky} />
          <stop offset="100%" stopColor={tone} stopOpacity="0.16" />
        </linearGradient>
      </defs>
      <rect width="480" height="220" fill={`url(#${id}-sky)`} />
      <path d="M0 132C72 106 150 148 226 126C302 104 392 142 480 112V220H0Z" fill={tone} fillOpacity="0.5" />
      <path d="M0 168C86 146 166 182 252 162C338 142 408 168 480 150V220H0Z" fill={tone} />
      <path
        d="M0 168C86 146 166 182 252 162C338 142 408 168 480 150"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.35"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function MiniGlobe({ r = 34, id }: { r?: number; id: string }) {
  return (
    <svg viewBox={`0 0 ${r * 2 + 8} ${r * 2 + 8}`} aria-hidden="true" className="h-full w-full">
      <defs>
        <radialGradient id={`${id}-sphere`} cx="34%" cy="26%" r="82%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="48%" stopColor="#FFF1E4" />
          <stop offset="84%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#9A3412" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx={r + 4} cy={r + 4} r={r} />
        </clipPath>
      </defs>
      <circle cx={r + 4} cy={r + 4} r={r} fill={`url(#${id}-sphere)`} />
      <g clipPath={`url(#${id}-clip)`} fill="none" stroke="#9A3412" strokeLinecap="round">
        <line x1={r + 4} y1={4} x2={r + 4} y2={r * 2 + 4} strokeOpacity="0.35" strokeWidth="1.4" />
        <ellipse cx={r + 4} cy={r + 4} rx={r * 0.4} ry={r} strokeOpacity="0.28" strokeWidth="1.3" />
        <ellipse cx={r + 4} cy={r + 4} rx={r * 0.74} ry={r} strokeOpacity="0.22" strokeWidth="1.2" />
        <path d={`M${r + 4 - r * 0.86} ${r + 4} Q${r + 4} ${r + 4 + r * 0.19} ${r + 4 + r * 0.86} ${r + 4}`} strokeOpacity="0.28" strokeWidth="1.3" />
      </g>
      <circle cx={r + 4} cy={r + 4} r={r} fill="none" stroke="#9A3412" strokeOpacity="0.28" strokeWidth="1.2" />
    </svg>
  );
}

function Art({ kind }: { kind: ArtKind }) {
  if (kind === 'welcome') {
    return (
      <div className="relative h-full w-full">
        <Waves id="onb-welcome" />
        <div className="absolute inset-0 grid place-items-center pb-4">
          <div className="h-36 w-36 drop-shadow-sm">
            <MiniGlobe r={46} id="onb-welcome-globe" />
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'create') {
    return (
      <div className="relative h-full w-full">
        <Waves id="onb-create" tone="#EA580C" sky="#FFF4E8" />
        <div className="absolute inset-0 grid place-items-center px-6">
          <div className="w-full max-w-sm rounded-2xl border border-orange-200/70 bg-white/90 p-4 shadow-lg backdrop-blur dark:border-orange-900/40 dark:bg-zinc-900/80">
            <div className="grid grid-cols-[64px_1fr] gap-3">
              <div className="grid h-16 w-16 place-items-center rounded-xl bg-orange-100 text-orange-500 dark:bg-orange-950/50">
                <svg viewBox="0 0 48 48" className="h-8 w-8" aria-hidden="true">
                  <rect x="6" y="9" width="36" height="30" rx="5" fill="none" stroke="currentColor" strokeWidth="2.4" />
                  <circle cx="17" cy="19" r="3.4" fill="currentColor" />
                  <path d="M9 33l10-9 7 6 5-4 8 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="space-y-2 pt-1">
                <div className="h-2.5 w-3/4 rounded-full bg-orange-200/80 dark:bg-orange-900/50" />
                <div className="h-2 w-full rounded-full bg-default-200" />
                <div className="h-2 w-5/6 rounded-full bg-default-200" />
                <div className="h-2 w-2/3 rounded-full bg-default-200" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'packages') {
    return (
      <div className="relative h-full w-full">
        <Waves id="onb-packages" tone="#D97706" sky="#FEF1D6" />
        <div className="absolute inset-0 grid place-items-center px-5">
          <div className="flex w-full max-w-sm items-end justify-center gap-2.5">
            {(['starter', 'plus', 'enterprise'] as const).map((code, index) => (
              <div
                key={code}
                className={cn(
                  'relative overflow-hidden rounded-xl border border-orange-200/80 bg-white shadow-md dark:border-orange-900/40 dark:bg-zinc-900',
                  index === 1 ? 'h-28 w-24' : index === 2 ? 'h-32 w-28' : 'h-24 w-20',
                )}
              >
                <div className="relative h-1/2 overflow-hidden">
                  <PackageArt code={code} />
                </div>
                <div className="space-y-1.5 p-2">
                  <div className="h-1.5 w-3/4 rounded-full bg-default-200" />
                  <div className="h-2 w-1/2 rounded-full bg-orange-300" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'page') {
    return (
      <div className="relative h-full w-full">
        <Waves id="onb-page" tone="#F2661B" sky="#FFF4E8" />
        <div className="absolute inset-0 grid place-items-center pb-2">
          <div className="w-40 overflow-hidden rounded-2xl border border-orange-200/80 bg-white shadow-xl dark:border-orange-900/40 dark:bg-zinc-900">
            <div className="h-20 bg-gradient-to-br from-orange-200 to-orange-100 dark:from-orange-900/60 dark:to-zinc-800" />
            <div className="space-y-2 p-3">
              <div className="h-2 w-4/5 rounded-full bg-default-300" />
              <div className="h-1.5 w-full rounded-full bg-default-200" />
              <div className="h-1.5 w-3/4 rounded-full bg-default-200" />
              <div className="flex items-center gap-1.5 pt-1">
                <span className="flex items-center gap-1 rounded-md bg-primary px-1.5 py-1 text-[8px] font-semibold text-white">
                  <Phone className="h-2.5 w-2.5" /> Call
                </span>
                <span className="flex items-center gap-1 rounded-md border border-default-200 px-1.5 py-1 text-[8px] font-medium text-default-500">
                  <Link2 className="h-2.5 w-2.5" /> Website
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'reach') {
    return (
      <div className="relative h-full w-full">
        <Waves id="onb-reach" tone="#B45309" sky="#F9E4C8" />
        <div className="absolute inset-0 grid place-items-center px-6">
          <div className="w-full max-w-xs rounded-2xl border border-orange-200/70 bg-white/95 p-3.5 shadow-xl dark:border-orange-900/40 dark:bg-zinc-900/85">
            <div className="flex items-start gap-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/12 text-primary">
                <MessageSquare className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-[11px] font-semibold text-foreground">Mama Ada Kitchen</p>
                <p className="text-[11px] leading-relaxed text-default-500">
                  Hi! We&apos;d love you to check out our latest offer. See our ad:
                </p>
                <p className="truncate text-[11px] font-medium text-primary">quick-ads.quizmi.space/ad/mama-ada…</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <Waves id="onb-ready" tone="#F2661B" sky="#FFF4E8" />
      <div className="absolute inset-0 grid place-items-center pb-4">
        <div className="grid h-20 w-20 place-items-center rounded-full bg-white/90 shadow-lg dark:bg-zinc-900/85">
          <Check className="h-10 w-10 text-primary" strokeWidth={3} />
        </div>
      </div>
    </div>
  );
}

export default function Onboarding() {
  const { onboardingOpen, finishOnboarding } = useStore();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const reduceMotion = useReducedMotion();
  const primaryRef = useRef<HTMLButtonElement>(null);
  const last = step === STEPS.length - 1;

  // Always restart at step one when the tour is opened from Settings.
  useEffect(() => {
    if (onboardingOpen) setStep(0);
  }, [onboardingOpen]);

  useEffect(() => {
    if (!onboardingOpen) return;
    primaryRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void finish('skipped');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onboardingOpen, step]);

  const finish = async (outcome: 'completed' | 'skipped') => {
    setSaving(true);
    try {
      await finishOnboarding(outcome);
    } finally {
      setSaving(false);
    }
  };

  const advance = () => {
    if (last) {
      void finish('completed');
      return;
    }
    setStep((current) => Math.min(STEPS.length - 1, current + 1));
  };

  const current = STEPS[step];
  const offset = reduceMotion ? 0 : 24;

  return (
    <AnimatePresence>
      {onboardingOpen && (
        <motion.div
          key="onboarding"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/60 p-3 backdrop-blur-sm sm:p-6"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="onboarding-title"
            initial={{ opacity: 0, y: offset, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: offset * 0.5, scale: 0.98 }}
            transition={{ duration: reduceMotion ? 0 : 0.28, ease: 'easeOut' }}
            className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-default-200 bg-background shadow-2xl"
          >
            <div className="relative h-48 shrink-0 overflow-hidden sm:h-56">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={current.art}
                  initial={{ opacity: 0, scale: reduceMotion ? 1 : 1.02 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.25 }}
                  className="absolute inset-0"
                >
                  <Art kind={current.art} />
                </motion.div>
              </AnimatePresence>
              <button
                type="button"
                onClick={() => void finish('skipped')}
                className="absolute right-3 top-3 rounded-full bg-black/25 px-3 py-1 text-xs font-medium text-white backdrop-blur transition-colors hover:bg-black/40"
              >
                Skip
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5 pt-5 sm:px-8 sm:pb-7">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={current.title}
                  initial={{ opacity: 0, x: reduceMotion ? 0 : 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: reduceMotion ? 0 : -12 }}
                  transition={{ duration: reduceMotion ? 0 : 0.2 }}
                >
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">
                    Step {step + 1} of {STEPS.length}
                  </p>
                  <h2 id="onboarding-title" className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">
                    {current.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-default-500 sm:text-[15px]">{current.body}</p>
                </motion.div>
              </AnimatePresence>

              <div className="mt-5 flex items-center gap-1.5" aria-hidden="true">
                {STEPS.map((item, index) => (
                  <span
                    key={item.art}
                    className={cn(
                      'h-1.5 rounded-full transition-all duration-300',
                      index === step ? 'w-6 bg-primary' : index < step ? 'w-1.5 bg-primary/45' : 'w-1.5 bg-default-200',
                    )}
                  />
                ))}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 sm:mt-6">
                {step > 0 ? (
                  <Button
                    variant="bordered"
                    size="sm"
                    className="bg-background font-medium"
                    startContent={<ArrowLeft className="h-4 w-4" />}
                    onPress={() => setStep((value) => Math.max(0, value - 1))}
                  >
                    Back
                  </Button>
                ) : (
                  <span className="hidden text-xs text-default-400 sm:block">
                    {STEPS.length} quick steps · about a minute
                  </span>
                )}
                <Button
                  ref={primaryRef}
                  color="primary"
                  size="sm"
                  className="ml-auto font-medium"
                  isLoading={saving}
                  endContent={last ? undefined : <ArrowRight className="h-4 w-4" />}
                  onPress={advance}
                >
                  {last ? 'Get Started' : 'Next'}
                </Button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
