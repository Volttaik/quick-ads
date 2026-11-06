'use client';

import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Accordion, AccordionItem, Button, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';

const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@quickads.app';
const faqs = [
  ['How does the WhatsApp Ad Service share my ad?', 'After an ad is published, you create a campaign for consented recipients and approved groups. The independent Ad Service sends the approved content from the connected WhatsApp account. Group membership is never treated as individual consent for private messages.'],
  ['What happens during review?', 'New ads are saved as pending until you publish them. Publishing requires uploaded media and an approved campaign. Always follow WhatsApp’s messaging and commerce policies.'],
  ['What makes a good ad?', 'Short vertical videos, a clear price, accurate claims and a WhatsApp contact that answers quickly.'],
  ['How is delivery tracked?', 'Each destination has its own pending, processing, sent, delivered, failed or skipped state. Delivered is only recorded when a WhatsApp delivery receipt arrives; a successful send is not treated as delivered.'],
  ['Can I pause or cancel a campaign?', 'Yes. Campaigns can be paused, resumed or cancelled from the ad detail page. Already delivered messages cannot be recalled.'],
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
