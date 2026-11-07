'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { Button, Card, CardBody, Chip } from '@heroui/react';
import { ArrowRight, Upload, Send, BarChart3, Check, MessageCircle, Users, Zap, ShieldCheck } from 'lucide-react';
import Logo from '@/components/Logo';
import SiteHeader from '@/components/SiteHeader';

const links = [['How it works', '#how'], ['Features', '#features'], ['Pricing', '#pricing']];
const rise = { initial: { opacity: 0, y: 16 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: 0.5, ease: 'easeOut' as const } };

function Nav() {
  return (
    <SiteHeader
      links={[...links.map(([label, href]) => ({ label, href })), { label: 'Log in', href: '/login' }, { label: 'Create account', href: '/register' }]}
      actions={<><Link href="/login" className="hidden px-2 text-sm sm:inline">Log in</Link><Button as={Link} href="/register" color="primary" size="sm" className="font-medium">Get started</Button></>} />
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-default-200 bg-gradient-to-b from-orange-50/80 to-background dark:bg-none dark:bg-black">
      <div className="mx-auto grid max-w-7xl items-end gap-8 px-6 pt-16 md:grid-cols-2 md:pt-20">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="pb-16 md:pb-28">
          <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight text-foreground md:text-6xl">Welcome to Quick Ads.</h1>
          <p className="mt-5 max-w-lg text-lg text-default-600">Upload a product video and submit it. Quick Ads reviews approved advertisements and distributes them through its centrally operated WhatsApp service — so real buyers watch, forward and message you directly.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button as={Link} href="/register" color="primary" size="lg" endContent={<ArrowRight className="h-4 w-4" />} className="font-medium">Post your first ad</Button>
            <Button as="a" href="#how" variant="bordered" size="lg" className="font-medium">See how it works</Button>
          </div>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.15 }} className="relative flex justify-center">
          <div className="absolute bottom-0 h-[70%] w-[80%] rounded-t-full bg-gradient-to-t from-orange-200/70 to-orange-100/0 dark:hidden" />
          <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/u5QtZVY3sGffBcnFG3LWLa/img_U9JzLwVR9t3BF0fd.jpg" alt="Quick Ads character waving welcome" className="character relative h-[420px] w-auto md:h-[560px]" />
        </motion.div>
      </div>
    </section>
  );
}

const steps = [
  { icon: Upload, t: 'Upload your ad', d: 'Add a short product video or photo, a price, and your WhatsApp number.', img: 'record' },
  { icon: Send, t: 'Quick Ads distributes it', d: 'Our centrally operated WhatsApp service shares approved advertisements with its authorized audience.', img: 'talk' },
  { icon: BarChart3, t: 'Track the result', d: 'Follow your submission from pending to published, with the results reported back to your dashboard.', img: 'celebrate' },
];

function How() {
  return (
    <section id="how" className="mx-auto max-w-7xl px-6 py-24">
      <motion.div {...rise} className="max-w-2xl"><p className="text-sm font-medium text-primary">How it works</p><h2 className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">From submission to WhatsApp distribution</h2></motion.div>
      <div className="mt-12 grid gap-5 md:grid-cols-3">
        {steps.map((s, i) => (
          <motion.div key={s.t} {...rise} transition={{ ...rise.transition, delay: i * 0.08 }}>
            <Card shadow="none" className="h-full border border-default-200">
              <div className="flex h-56 items-end justify-center bg-gradient-to-b from-orange-50 to-default-50">
                {s.img === 'record' && <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/tS624uByHDMwZJ9zeBgQAX/img_zQCjKIHw5sT2Txf2.jpg" alt="Character recording a video" className="character h-[92%] w-auto" />}
                {s.img === 'talk' && <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/h5wJ3BcwQCoy2tFMuxE89F/img_17mudEVdBHCrbw-k.jpg" alt="Character talking on phone" className="character h-[92%] w-auto" />}
                {s.img === 'celebrate' && <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/98WB4J65p4TfJg1pZik4xS/img_SUH3KWzo0VKmah6x.jpg" alt="Character celebrating" className="character h-[92%] w-auto" />}
              </div>
              <CardBody className="gap-2 p-6">
                <div className="flex items-center gap-2 text-sm text-default-500"><span className="grid h-6 w-6 place-items-center rounded-full bg-primary text-xs font-semibold text-white">{i + 1}</span>Step {i + 1}</div>
                <p className="text-lg font-semibold">{s.t}</p><p className="text-sm text-default-500">{s.d}</p>
              </CardBody>
            </Card>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

const feats = [
  { icon: Users, t: 'Shared between friends', d: 'Ads land in the chats people already use, so they get forwarded instead of skipped.' },
  { icon: MessageCircle, t: 'Buyers message you', d: 'Every ad carries a “Chat on WhatsApp” button straight to your number.' },
  { icon: Zap, t: 'No ad manager needed', d: 'Submit once and let the Quick Ads team handle review, WhatsApp distribution and reporting.' },
  { icon: ShieldCheck, t: 'Reviewed and safe', d: 'Every ad is checked by our team before the Ad Service distributes it.' },
];

function Features() {
  return (
    <section id="features" className="border-y border-default-200 bg-default-50/60">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-6 py-24 md:grid-cols-2">
        <motion.div {...rise} className="relative flex justify-center">
          <div className="absolute bottom-0 h-3/4 w-3/4 rounded-t-full bg-gradient-to-t from-orange-100 to-transparent" />
          <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/gqVuPkiPE5m3vGrrw182wC/img_W_W4VTxhJ3BOeaXS.jpg" alt="Character laughing at a phone" className="character relative h-[460px] w-auto" />
        </motion.div>
        <div>
          <motion.div {...rise}><p className="text-sm font-medium text-primary">Why Quick Ads</p><h2 className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">Ads people actually watch</h2></motion.div>
          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {feats.map((f, i) => (
              <motion.div key={f.t} {...rise} transition={{ ...rise.transition, delay: i * 0.06 }}>
                <span className="grid h-10 w-10 place-items-center rounded-medium border border-default-200 bg-background text-primary"><f.icon className="h-5 w-5" /></span>
                <p className="mt-4 font-semibold">{f.t}</p><p className="mt-1 text-sm text-default-500">{f.d}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const plans = [
  { n: 'Starter', p: '₦2,000', d: '≈ 1,500 views', f: ['1 submitted ad', 'Standard review', 'Basic stats'] },
  { n: 'Growth', p: '₦10,000', d: '≈ 9,000 views', f: ['5 submitted ads', 'Priority distribution', 'Full analytics', 'Announcements'], hot: true },
  { n: 'Pro', p: '₦30,000', d: '≈ 30,000 views', f: ['Unlimited submissions', 'Nationwide reach', 'Priority review', 'Dedicated support'] },
];

function Pricing() {
  return (
    <section id="pricing" className="mx-auto max-w-7xl px-6 py-24">
      <motion.div {...rise} className="text-center"><p className="text-sm font-medium text-primary">Pricing</p><h2 className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">Simple, pay-as-you-go budgets</h2><p className="mt-3 text-default-500">Top up your wallet. Spend only while ads run.</p></motion.div>
      <div className="mt-12 grid gap-5 md:grid-cols-3">
        {plans.map((p, i) => (
          <motion.div key={p.n} {...rise} transition={{ ...rise.transition, delay: i * 0.08 }}>
            <Card shadow="none" className={`h-full border ${p.hot ? 'border-primary ring-1 ring-primary' : 'border-default-200'}`}>
              <CardBody className="gap-0 p-7">
                <div className="flex items-center justify-between"><p className="font-semibold">{p.n}</p>{p.hot && <Chip size="sm" color="primary" variant="flat">Popular</Chip>}</div>
                <p className="mt-4 text-4xl font-semibold tracking-tight">{p.p}</p><p className="text-sm text-default-500">{p.d}</p>
                <ul className="mt-6 flex-1 space-y-2.5 text-sm">{p.f.map((x) => <li key={x} className="flex items-center gap-2"><Check className="h-4 w-4 text-primary" />{x}</li>)}</ul>
                <Button as={Link} href="/register" color={p.hot ? 'primary' : 'default'} variant={p.hot ? 'solid' : 'bordered'} className="mt-8 font-medium">Choose {p.n}</Button>
              </CardBody>
            </Card>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function CTA() {
  return (
    <section className="mx-auto max-w-7xl px-6 pb-24">
      <motion.div {...rise}>
        <Card shadow="none" className="overflow-hidden bg-zinc-900">
          <CardBody className="flex flex-col items-center gap-6 p-0 md:flex-row md:items-end">
            <div className="flex-1 p-10 md:p-14">
              <h2 className="text-3xl font-semibold tracking-tight text-white md:text-4xl">Ready to get your products seen?</h2>
              <p className="mt-3 max-w-md text-zinc-400">Join thousands of sellers reaching buyers on WhatsApp every day.</p>
              <Button as={Link} href="/register" color="primary" size="lg" className="mt-8 font-medium" endContent={<ArrowRight className="h-4 w-4" />}>Create a free account</Button>
            </div>
            <div className="flex h-72 items-end justify-center rounded-tl-[80px] bg-gradient-to-br from-orange-100 to-orange-50 px-10 md:h-80">
              <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/rEqFXPwxjvbSpPkqSEHhJy/img_tbm2OcN92FFwLJF7.jpg" alt="Character with a megaphone" className="character h-[95%] w-auto" />
            </div>
          </CardBody>
        </Card>
      </motion.div>
    </section>
  );
}

export default function Home() {
  return (
    <div className="bg-background">
      <Nav /><Hero /><How /><Features /><Pricing /><CTA />
      <footer className="border-t border-default-200">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-6 py-8 md:flex-row">
          <Logo />
          <p className="text-sm text-default-500">© 2026 Quick Ads. Get your products seen.</p>
          <div className="flex gap-6 text-sm"><Link href="/login" className="text-default-600 hover:text-foreground">Log in</Link><Link href="/register" className="text-default-600 hover:text-foreground">Sign up</Link><a href="#pricing" className="text-default-600 hover:text-foreground">Pricing</a></div>
        </div>
      </footer>
    </div>
  );
}
