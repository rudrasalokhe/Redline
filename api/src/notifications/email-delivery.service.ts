import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
export class EmailDeliveryError extends Error {
  constructor(message: string, public retryable: boolean) { super(message); }
}
@Injectable()
export class EmailDelivery {
  constructor(private readonly config: ConfigService) {}
  get configured() { return !!(this.config.get<string>('RESEND_API_KEY')?.trim() || this.config.get<string>('EMAIL_FROM')?.trim()); }
  async send(email: { id: string; recipient: string; subject: string; bodyText: string; bodyHtml: string }) {
    const key = this.config.get<string>('RESEND_API_KEY')?.trim();
    const from = this.config.get<string>('EMAIL_FROM')?.trim();
    if (!key || !from || /[\r\n]/.test(from)) throw new EmailDeliveryError('Configure both RESEND_API_KEY and a valid EMAIL_FROM, then retry failed notifications.', false);
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(8000), headers: {
        Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `approval-${email.id}`,
      }, body: JSON.stringify({ from, to: [email.recipient], subject: email.subject, text: email.bodyText, html: email.bodyHtml }) });
    } catch { throw new EmailDeliveryError('Email provider could not be reached. Delivery will retry.', true); }
    if (!response.ok) {
      // Provider response bodies may contain sensitive request details; do not persist/log them.
      throw new EmailDeliveryError(`Resend returned HTTP ${response.status}.`, response.status === 429 || response.status >= 500);
    }
    const result = await response.json().catch(() => null) as { id?: string } | null;
    if (!result?.id) throw new EmailDeliveryError('Resend returned no message ID.', true);
    return result.id;
  }
}
