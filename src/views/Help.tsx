'use client';

import { useState } from 'react';
import { Mail } from 'lucide-react';
import { Accordion, AccordionItem, Button, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';

const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@quickads.app';
const faqs = [
  ['How does Quick Ads share my advertisement?', 'You write an advertisement on the website, choose an advertising package and pay once. Quick Ads validates the recipient audience, then delivers the message through BulkSMS Nigeria. You never connect a phone or handle recipient numbers.'],
  ['What happens after I submit?', 'Your campaign enters a durable SMS queue. The worker sends a controlled batch, records every provider message id and updates the status when delivery reports arrive. A failure is retried with backoff without sending the same message twice.'],
  ['What makes a good SMS ad?', 'A clear title, a concise message, an accurate price claim, your website link and a phone number that answers quickly. SMS has no images, so the words must do the work.'],
  ['How is delivery tracked?', 'Every recipient has an SMS record with its provider message id, submission status, delivery status, page count, cost and timestamps. “Submitted” means the provider accepted the request; “delivered” is only reported after a provider delivery report. Recipient numbers are masked in the dashboard.'],
  ['How is SMS priced?', 'Packages are charged once per campaign. Provider cost is calculated per SMS page: a GSM-7 message uses 160 characters for one page (153 per page after that) and a Unicode message uses 70 (67 after that). Longer advertisements consume more pages, and the page count is shown before you pay.'],
  ['Can I edit or remove a submission?', 'You can edit an advertisement before it is published, archive it, or delete it together with its submission record. Already delivered messages cannot be recalled.'],
  ['How am I charged?', 'Each campaign is paid once through Paystack. A payment only unlocks SMS delivery after the server verifies the transaction. There are no subscriptions or automatic renewals.'],
];
const supportHref = `mailto:${supportEmail}?subject=${encodeURIComponent('Quick Ads support')}`;

export default function Help() {
  const [message, setMessage] = useState('');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Help center" title="How can we help?" subtitle="Answers to common questions, or message our team."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/h5wJ3BcwQCoy2tFMuxE89F/img_17mudEVdBHCrbw-k.jpg" alt="Character on a phone call" />} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Panel title="Frequently asked questions">
          <Accordion variant="light" className="px-0">{faqs.map(([question, answer]) => <AccordionItem key={question} title={question} classNames={{ title: 'text-sm font-medium' }}><p className="text-sm text-default-500">{answer}</p></AccordionItem>)}</Accordion>
        </Panel>
        <Panel title="Contact support" className="h-fit">
          <Textarea variant="bordered" minRows={4} value={message} onValueChange={setMessage} placeholder="Describe your issue…" />
          <Button as="a" href={`mailto:${supportEmail}?subject=${encodeURIComponent('Quick Ads support')}&body=${encodeURIComponent(message)}`} color="primary" className="mt-3 w-full font-medium" isDisabled={!message.trim()}>Email support</Button>
          <Button as="a" href={supportHref} variant="bordered" className="mt-2 w-full" startContent={<Mail className="h-4 w-4" />}>{supportEmail}</Button>
          <p className="mt-3 text-xs text-default-500">Support email is configured with NEXT_PUBLIC_SUPPORT_EMAIL.</p>
        </Panel>
      </div>
    </div>
  );
}
