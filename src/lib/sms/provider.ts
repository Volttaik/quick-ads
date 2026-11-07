import 'server-only';

import * as bulkSms from '@/lib/sms/bulksms';

/**
 * Provider-independent SMS interface. Campaign logic depends on this surface,
 * not on a specific vendor, so a second provider can be added without touching
 * the queue, payments or reporting code.
 */
export type SmsProvider = {
  name: string;
  send(input: bulkSms.SendSmsInput): Promise<bulkSms.SendSmsResult>;
  balance(): Promise<Awaited<ReturnType<typeof bulkSms.getBalance>>>;
  deliveryReports(messageId: string): Promise<Awaited<ReturnType<typeof bulkSms.getDeliveryReports>>>;
  senderIds(): Promise<Awaited<ReturnType<typeof bulkSms.getSenderIds>>>;
  account(): Promise<Awaited<ReturnType<typeof bulkSms.getProviderAccount>>>;
};

const bulkSmsProvider: SmsProvider = {
  name: 'bulksmsnigeria',
  send: bulkSms.sendSms,
  balance: bulkSms.getBalance,
  deliveryReports: bulkSms.getDeliveryReports,
  senderIds: bulkSms.getSenderIds,
  account: bulkSms.getProviderAccount,
};

/**
 * Resolve the configured delivery provider. BulkSMS Nigeria is the only
 * implemented provider today; an unknown value fails loudly rather than
 * silently falling back to a vendor the owner did not choose.
 */
export function getSmsProvider(): SmsProvider {
  const configured = (process.env.SMS_PROVIDER || 'bulksmsnigeria').trim().toLowerCase();
  if (configured === 'bulksmsnigeria' || configured === 'bulksms') return bulkSmsProvider;
  throw new Error(`Unsupported SMS_PROVIDER "${configured}".`);
}

export function smsProviderConfigured() {
  return Boolean(process.env.BULKSMS_API_KEY?.trim());
}

export function providerStatusToMessageStatus(status: bulkSms.SmsProviderStatus) {
  return status === 'delivered' ? 'delivered' : status === 'failed' ? 'failed' : 'submitted';
}

export { SmsProviderError, classifyDeliveryStatus } from '@/lib/sms/bulksms';
