import type { MailMessage } from './mail.transport';

/** Вэб аппын origin (төгсгөлийн "/"-гүй) */
export function webOrigin(): string {
  return (process.env.WEB_ORIGIN?.trim() || 'http://localhost:5173').replace(/\/+$/, '');
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function wrap(title: string, paragraphs: string[], link?: { url: string; label: string }): string {
  const p = paragraphs.map((t) => `<p>${esc(t)}</p>`).join('');
  const a = link ? `<p><a href="${esc(link.url)}">${esc(link.label)}</a></p>` : '';
  return `<div style="font-family:sans-serif"><h2>${esc(title)}</h2>${p}${a}</div>`;
}

export function passwordResetEmail(to: string, token: string, ttlMinutes: number): MailMessage {
  const url = `${webOrigin()}/reset-password?token=${encodeURIComponent(token)}`;
  const lines = [
    'Таны бүртгэлийн нууц үгийг сэргээх хүсэлт ирлээ.',
    `Доорх холбоосоор шинэ нууц үг тохируулна уу. Холбоос ${ttlMinutes} минутын турш хүчинтэй бөгөөд нэг удаа ашиглагдана.`,
    'Хэрэв та хүсэлт илгээгээгүй бол энэ имэйлийг үл тоомсорлоно уу.',
  ];
  return {
    to,
    subject: 'Нууц үг сэргээх',
    text: `${lines.join('\n\n')}\n\n${url}`,
    html: wrap('Нууц үг сэргээх', lines, { url, label: 'Нууц үг сэргээх' }),
  };
}

export function passwordChangedEmail(to: string): MailMessage {
  const lines = [
    'Таны бүртгэлийн нууц үг амжилттай солигдлоо.',
    'Хэрэв энэ үйлдлийг та хийгээгүй бол нэн даруй нууц үгээ сэргээж, манай багтай холбогдоно уу.',
  ];
  return { to, subject: 'Нууц үг солигдлоо', text: lines.join('\n\n'), html: wrap('Нууц үг солигдлоо', lines) };
}

export function invitationEmail(
  to: string,
  p: { token: string; companyName: string; roleLabel: string; inviterName: string; expiresAt: Date },
): MailMessage {
  const url = `${webOrigin()}/invite/${p.token}`;
  const exp = p.expiresAt.toISOString().slice(0, 10);
  const lines = [
    `${p.inviterName} таныг "${p.companyName}" компанид "${p.roleLabel}" эрхээр урьж байна.`,
    `Урилгыг ${exp}-ны өдөр хүртэл хүлээн авах боломжтой.`,
  ];
  return {
    to,
    subject: `${p.companyName} компанид нэгдэх урилга`,
    text: `${lines.join('\n\n')}\n\n${url}`,
    html: wrap('Компанид нэгдэх урилга', lines, { url, label: 'Урилгыг хүлээн авах' }),
  };
}
