export class HttpError extends Error {
  constructor(status, message, code = '') {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function errorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error || 'Unknown error');
}

export function isPermanentWhatsAppError(error) {
  const message = errorMessage(error).toLowerCase();
  if (
    [
      'not-authorized',
      'forbidden',
      'item-not-found',
      'not-acceptable',
      'not registered',
      'invalid jid',
      'invalid number',
      'bad request',
      'gone',
      'account restricted',
      'recipient is not on whatsapp',
      'no group found',
      'invite',
    ].some((needle) => message.includes(needle))
  ) {
    return true;
  }
  const status = Number(error?.output?.statusCode || error?.statusCode || error?.status);
  return [400, 401, 403, 404, 410].includes(status);
}

export function classifyGroupJoinError(error) {
  const message = errorMessage(error).toLowerCase();
  if (message.includes('invite') || message.includes('gone') || message.includes('not-found') || message.includes('invalid')) {
    return 'invalid';
  }
  if (message.includes('forbidden') || message.includes('not-authorized') || message.includes('restricted') || message.includes('approval')) {
    return 'restricted';
  }
  return 'invalid';
}
