import { Inject, Injectable, Logger } from '@nestjs/common';
import { MAIL_TRANSPORT, type MailMessage, type MailTransport, MemoryMailTransport, SEND_TIMEOUT_MS } from './mail.transport';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(@Inject(MAIL_TRANSPORT) private readonly transport: MailTransport) {}

  /** Хэзээ ч throw хийхгүй; амжилттай бол true. Имэйлийн агуулгыг (token) лог хийхгүй. */
  async send(message: MailMessage): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.transport.send(message),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('имэйл илгээх хугацаа хэтэрлээ')), SEND_TIMEOUT_MS);
        }),
      ]);
      return true;
    } catch (err) {
      this.logger.error(`Имэйл илгээж чадсангүй (${this.transport.kind}): ${(err as Error).message}`);
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Зөвхөн тестэд: in-memory transport-ийн илгээсэн имэйлүүд */
  get testOutbox(): MailMessage[] {
    if (!(this.transport instanceof MemoryMailTransport)) throw new Error('in-memory transport биш');
    return this.transport.sent;
  }
}
