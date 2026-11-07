import { downloadMedia } from '../media/download.js';

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

export function recipientJid(recipient) {
  if (!recipient) throw new Error('Recipient is missing.');
  if (recipient.whatsappId?.includes('@')) return recipient.whatsappId;
  const number = digits(recipient.whatsappId || recipient.phone);
  if (number.length < 8 || number.length > 15) throw new Error('Recipient phone number is invalid.');
  return `${number}@s.whatsapp.net`;
}

export function groupJid(group) {
  if (!group?.whatsappGroupId) throw new Error('Group is not configured.');
  return group.whatsappGroupId.includes('@') ? group.whatsappGroupId : `${group.whatsappGroupId}@g.us`;
}

function formatNaira(value) {
  const amount = Number(value) || 0;
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export function buildCaption(ad) {
  const parts = [`*${ad.title || 'Advertisement'}*`];
  if (ad.description) parts.push(ad.description);
  if (ad.price) parts.push(`Price: ${formatNaira(ad.price)}`);
  if (ad.cta) parts.push(ad.cta);
  const number = digits(ad.whatsappNumber || ad.contactPhone);
  if (number) parts.push(`WhatsApp: https://wa.me/${number}`);
  if (ad.websiteUrl) parts.push(ad.websiteUrl);
  if (ad.groupInviteUrl) parts.push(`Join our group: ${ad.groupInviteUrl}`);
  if (ad.advertiserName) parts.push(`— ${ad.advertiserName}`);
  return parts.join('\n\n').slice(0, 1024);
}

export function buildText(ad) {
  return buildCaption(ad).slice(0, 4000);
}

async function mediaContent(ad, prepared) {
  const media = prepared || (ad.mediaUrl && ad.mediaType ? await downloadMedia(ad.mediaUrl) : null);
  if (!media) return null;
  if (ad.mediaType === 'video') {
    return {
      video: media.buffer,
      caption: buildCaption(ad),
      mimetype: ad.mimeType || media.contentType || 'video/mp4',
    };
  }
  return {
    image: media.buffer,
    caption: buildCaption(ad),
    mimetype: ad.mimeType || media.contentType || 'image/jpeg',
  };
}

function vcard(ad) {
  const number = digits(ad.whatsappNumber || ad.contactPhone);
  const name = String(ad.advertiserName || ad.title || 'Advertiser').replace(/[\n\r;]/g, ' ');
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${name}`,
    `ORG:${name}`,
    `TEL;type=CELL;type=VOICE;waid=${number}:+${number}`,
    'END:VCARD',
  ].join('\n');
}

export class MessageSender {
  constructor(connection) {
    this.connection = connection;
  }

  async sendToJid(jid, ad, { statusJids = [], media = null, includeContactCard = true } = {}) {
    const isStatus = jid === 'status@broadcast';
    const content = (await mediaContent(ad, media)) || { text: buildText(ad) };
    const options = isStatus
      ? { statusJidList: [...new Set(statusJids)].filter(Boolean) }
      : {};
    if (isStatus && options.statusJidList.length === 0) {
      throw new Error('No distribution recipients are configured as a WhatsApp Status audience.');
    }
    if (isStatus && !content.image && !content.video) {
      options.backgroundColor = '#F2661B';
      options.font = 1;
    }
    const sent = await this.connection.sendMessage(jid, content, options);

    if (!isStatus && includeContactCard && digits(ad.whatsappNumber || ad.contactPhone)) {
      try {
        await this.connection.sendMessage(jid, {
          contacts: {
            displayName: ad.advertiserName || ad.title || 'Advertiser',
            contacts: [{ vcard: vcard(ad) }],
          },
        });
      } catch {
        // The advertisement message is the tracked delivery; a contact-card
        // failure should not cause the whole destination to be retried.
      }
    }
    return sent;
  }

  async sendToRecipient(recipient, ad, options = {}) {
    return this.sendToJid(recipientJid(recipient), ad, options);
  }

  async sendToGroup(group, ad, options = {}) {
    return this.sendToJid(groupJid(group), ad, options);
  }

  async sendToStatus(recipients, ad, options = {}) {
    const statusJids = recipients.map((recipient) => {
      try {
        return recipientJid(recipient);
      } catch {
        return null;
      }
    }).filter(Boolean);
    return this.sendToJid('status@broadcast', ad, { ...options, statusJids });
  }
}
