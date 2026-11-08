'use client';

import { useState } from 'react';
import { Mail } from 'lucide-react';
import { Accordion, AccordionItem, Button, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';

const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@quickads.app';
const faqs = [
  ['How does Quick Ads share my advertisement?', 'You write an advertisement on the website, choose an advertising package and pay once. Quick Ads sends a short text message to eligible recipients across Nigeria. The message introduces your business and links to your public advertisement page, where people see your photos and videos, full description and contact details. You never connect a phone or handle recipient numbers.'],
  ['What happens after I submit?', 'Your campaign enters a durable delivery queue. Quick Ads sends a controlled batch, records every message and updates its status when the network confirms delivery. Temporary failures are retried with backoff without sending the same message twice.'],
  ['What makes a good advertisement?', 'A clear title, a concise description, an accurate price claim, your website link and a phone number that answers quickly. The photos, videos and full details live on your public page, while the text message is kept short.'],
  ['What is the public advertisement page?', 'Every campaign gets a clean public link such as quick-ads.quizmi.space/@yourbusiness/ad/your-advertisement. Anyone can open it without an account. It shows every uploaded photo and video, your business name, description and buttons to call, message you on WhatsApp or visit your website.'],
  ['How is delivery tracked?', 'Every recipient has a delivery record with its status, page count and timestamps. “Submitted” means the network accepted the request; “delivered” is only shown after a delivery confirmation. Recipient numbers are masked in the dashboard.'],
  ['How is messaging priced?', 'Packages are charged once per campaign. A long text message can use more than one page, so the exact page count is shown before you pay. The full advertisement on your public page does not add to the message cost.'],
  ['Can I pause, resume or delete a campaign?', 'You can pause an active campaign at any time and resume it later; messages already processed are never resent. Deleting a campaign stops future delivery and removes it from your list, while your payment and delivery history are kept. Already delivered messages cannot be recalled.'],
  ['How am I charged?', 'Each campaign is paid once through Paystack. A payment only unlocks distribution after the server verifies the transaction. There are no subscriptions or automatic renewals.'],
  ['Why were my earlier advertisements removed?', 'Advertisements created before the SMS relaunch were retired from the active dashboard. Every account with a verified successful payment received a complimentary placement at the same package level and recipient quantity, including campaigns that had already started. Unpaid orders received no credit. The old payment and delivery records are kept for audit but no longer appear in the active dashboard.'],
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
