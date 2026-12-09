import { z } from 'zod';

/**
 * Zod-ийн алдааны мэдээллийг монгол хэлээр гаргана.
 * Гэрээнд (packages/shared) тусгайлан бичсэн мессеж байвал тэр нь давуу эрхтэй.
 */
type Issue = {
  code?: string;
  origin?: string;
  format?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  exact?: boolean;
  expected?: string;
  input?: unknown;
};

function sizeMessage(issue: Issue, kind: 'min' | 'max'): string {
  const n = String(kind === 'min' ? issue.minimum : issue.maximum);
  switch (issue.origin) {
    case 'string':
      if (kind === 'min' && n === '1') return 'Заавал бөглөнө';
      return kind === 'min' ? `Хамгийн багадаа ${n} тэмдэгт байна` : `Хамгийн ихдээ ${n} тэмдэгт байна`;
    case 'array':
      return kind === 'min' ? `Хамгийн багадаа ${n} мөр байна` : `Хамгийн ихдээ ${n} мөр байна`;
    case 'number':
    case 'int':
    case 'bigint':
      return kind === 'min' ? `${n}-аас бага байж болохгүй` : `${n}-аас их байж болохгүй`;
    default:
      return kind === 'min' ? 'Утга хэт бага байна' : 'Утга хэт их байна';
  }
}

export function mongolianZodError(issue: Issue): string {
  switch (issue.code) {
    case 'invalid_type':
      if (issue.input === undefined || issue.input === null || issue.input === '') return 'Заавал бөглөнө';
      if (issue.expected === 'number') return 'Тоо оруулна уу';
      return 'Утгын төрөл буруу байна';
    case 'too_small':
      return sizeMessage(issue, 'min');
    case 'too_big':
      return sizeMessage(issue, 'max');
    case 'invalid_format':
      if (issue.format === 'email') return 'Имэйл хаяг буруу байна';
      if (issue.format === 'uuid' || issue.format === 'guid') return 'Сонголт буруу байна';
      return 'Утгын формат буруу байна';
    case 'invalid_value':
      return 'Сонголт буруу байна';
    case 'not_multiple_of':
      return 'Утга буруу байна';
    case 'unrecognized_keys':
      return 'Танигдаагүй талбар байна';
    default:
      return 'Утга буруу байна';
  }
}

let installed = false;
export function installMongolianZodErrors(): void {
  if (installed) return;
  installed = true;
  z.config({ localeError: (issue) => mongolianZodError(issue as unknown as Issue) });
}
