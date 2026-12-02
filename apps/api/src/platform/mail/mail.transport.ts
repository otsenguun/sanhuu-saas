import { Logger } from '@nestjs/common';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createTransport } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Имэйл дамжуулагч. Алдаа гарвал throw хийнэ (MailService барьж авна). */
export interface MailTransport {
  readonly kind: 'smtp' | 'memory' | 'outbox' | 'disabled';
  send(message: MailMessage): Promise<void>;
}

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');
export const SEND_TIMEOUT_MS = 10_000;

/** Тест: илгээсэн имэйлийг санах ойд хадгална */
export class MemoryMailTransport implements MailTransport {
  readonly kind = 'memory' as const;
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}

/** Dev: имэйл бүрийг уншигдахуйц .txt файл болгон хавтсанд бичнэ */
export class OutboxMailTransport implements MailTransport {
  readonly kind = 'outbox' as const;
  private readonly logger = new Logger('MailOutbox');
  private seq = 0;

  constructor(private readonly dir: string) {}

  async send(message: MailMessage): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const safeTo = message.to.replace(/[^a-zA-Z0-9@._-]/g, '_');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.resolve(this.dir, `${stamp}-${this.seq++}-${safeTo}.txt`);
    await writeFile(file, `To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`, 'utf8');
    this.logger.log(`Имэйл файл руу бичигдлээ: ${file}`);
  }
}

/** Production-д SMTP_URL байхгүй: илгээхгүй */
export class DisabledMailTransport implements MailTransport {
  readonly kind = 'disabled' as const;
  async send(): Promise<void> {
    throw new Error('SMTP_URL тохируулаагүй тул имэйл илгээгдсэнгүй');
  }
}

export class SmtpMailTransport implements MailTransport {
  readonly kind = 'smtp' as const;
  private readonly transporter;

  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transporter = createTransport({
      url,
      connectionTimeout: SEND_TIMEOUT_MS,
      greetingTimeout: SEND_TIMEOUT_MS,
      socketTimeout: SEND_TIMEOUT_MS,
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({ from: this.from, ...message });
  }
}

/** Env-ээс transport сонгоно (startup үед нэг удаа) */
export function createMailTransport(): MailTransport {
  const logger = new Logger('Mail');
  const smtpUrl = process.env.SMTP_URL?.trim();
  if (smtpUrl) {
    const from = process.env.MAIL_FROM?.trim();
    if (!from) throw new Error('SMTP_URL тохируулсан үед MAIL_FROM заавал шаардлагатай');
    return new SmtpMailTransport(smtpUrl, from);
  }
  if (process.env.NODE_ENV === 'test') return new MemoryMailTransport();
  if (process.env.NODE_ENV === 'production') {
    logger.error('SMTP_URL тохируулаагүй байна: production-д имэйл (нууц үг сэргээх, урилга) ИЛГЭЭГДЭХГҮЙ!');
    return new DisabledMailTransport();
  }
  return new OutboxMailTransport(path.resolve(process.cwd(), process.env.MAIL_OUTBOX_DIR?.trim() || '.mail-outbox'));
}
