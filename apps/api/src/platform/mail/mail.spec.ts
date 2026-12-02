import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { invitationEmail, passwordChangedEmail, passwordResetEmail } from './mail.templates';
import { MailService } from './mail.service';
import { OutboxMailTransport } from './mail.transport';

describe('mail', () => {
  it('outbox transport файл бичнэ', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'outbox-'));
    const svc = new MailService(new OutboxMailTransport(dir));
    expect(await svc.send({ to: 'a@test.mn', subject: 'Сэдэв', text: 'Бие' })).toBe(true);
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    const body = await readFile(path.join(dir, files[0]), 'utf8');
    expect(body).toContain('To: a@test.mn');
    expect(body).toContain('Бие');
  });

  it('send throw хийхгүй, false буцаана', async () => {
    const svc = new MailService({ kind: 'smtp', send: () => Promise.reject(new Error('x')) });
    expect(await svc.send({ to: 'a@test.mn', subject: 's', text: 't' })).toBe(false);
  });

  it('загваруудад линк байна, өөр нууц байхгүй', () => {
    process.env.WEB_ORIGIN = 'http://web.test/';
    const r = passwordResetEmail('a@test.mn', 'TOK123', 60);
    expect(r.text).toContain('http://web.test/reset-password?token=TOK123');
    expect(r.html).toContain('reset-password?token=TOK123');
    const i = invitationEmail('a@test.mn', {
      token: 'INV9',
      companyName: 'Тест ХХК',
      roleLabel: 'Нягтлан бодогч',
      inviterName: 'Бат',
      expiresAt: new Date('2026-01-10T00:00:00Z'),
    });
    expect(i.text).toContain('http://web.test/invite/INV9');
    expect(i.text).toContain('Тест ХХК');
    expect(passwordChangedEmail('a@test.mn').text).not.toMatch(/http|token/i);
    delete process.env.WEB_ORIGIN;
  });
});
