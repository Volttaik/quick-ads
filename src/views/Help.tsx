'use client';

import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Accordion, AccordionItem, Button, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';

const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@quickads.app';
const faqs = [
  ['How does Quick Ads share my advertisement?', 'You submit an advertisement through the website. The centrally operated Quick Ads WhatsApp service reviews the queue and distributes approved submissions from the platform owner’s connected WhatsApp account. You never connect a phone or choose recipients.'],
  ['What happens after I submit?', 'Your submission is saved as pending. The WhatsApp service claims it, distributes it to the platform’s authorized audience, and records the result. The status on your advertisement updates when distribution finishes or a retry is scheduled.'],
  ['What makes a good ad?', 'Short vertical videos, a clear price, accurate claims and a WhatsApp contact that answers quickly.'],
  ['How is distribution tracked?', 'Your submission moves through pending, processing, published or failed. The campaign report shows a paginated recipient list with the WhatsApp name or avatar available for each recipient, plus genuine sent, delivered and read statuses. Internal routing identifiers are never shown. A temporary WhatsApp disconnection requeues the submission instead of deleting it.'],
  ['Can I edit or remove a submission?', 'You can edit an advertisement before it is published, archive it, or delete it together with its submission record. Already delivered messages cannot be recalled.'],
  ['How am I charged?', 'Budgets are configured per advertisement. Card payments and wallet top-ups are not enabled in this deployment, so no charge is collected automatically.'],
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
          <Button as="a" href={supportHref} variant="bordered" className="mt-2 w-full" startContent={<MessageCircle className="h-4 w-4" />}>{supportEmail}</Button>
          <p className="mt-3 text-xs text-default-500">Support email is configured with NEXT_PUBLIC_SUPPORT_EMAIL.</p>
        </Panel>
      </div>
    </div>
  );
}
