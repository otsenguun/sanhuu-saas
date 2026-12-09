import { mongolianZodError, type DataImportError } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import type { ZodType } from 'zod';

/** Дүнгийн нийлбэр 5000 мөрөөр 20 оронтой нарийвчлалыг давж болзошгүй тул тусдаа clone (ROUND_HALF_UP). */
export const ImportDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const dec = (v: string | null | undefined): Decimal => new ImportDecimal(v ?? 0);
export const money = (v: Decimal): string => v.toDecimalPlaces(2, ImportDecimal.ROUND_HALF_UP).toFixed(2);

/** Хоосон/зөвхөн хоосон зайтай string -> null; бусад нь trim хийгдсэн */
export function blankToNull(v: string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const t = v.trim();
  return t === '' ? null : t;
}

/** Давхардал шалгах түлхүүр: trim + жижиг үсэг */
export const normKey = (v: string): string => v.trim().toLowerCase();

/** Мөрийн алдаа цуглуулагч. Мөрийн дугаар = массивын индекс + 1; 0 = бүхэл файлын алдаа. */
export class ImportErrors {
  readonly list: DataImportError[] = [];

  add(row: number, field: string | null, message: string): void {
    this.list.push({ row, field, message });
  }

  get count(): number {
    return this.list.length;
  }

  /** Тухайн мөрөнд ямар нэг алдаа бүртгэгдсэн эсэх (мөр бүрийн эхний тоолуураас харьцуулна) */
  since(mark: number): boolean {
    return this.list.length > mark;
  }
}

/**
 * Нэг мөрийг schema-аар шалгана. Алдаа бүр нь мөрийн алдаа болно (field = issue-ийн эхний path түлхүүр, эсвэл null).
 * `fieldMap` — дотоод талбарыг (жишээ нь categoryId) хэрэглэгчийн баганын түлхүүр (categoryCode) болгон нэрлэнэ.
 */
export function parseRow<T>(
  schema: ZodType<T>,
  raw: unknown,
  rowNo: number,
  errors: ImportErrors,
  fieldMap: Record<string, string> = {},
): T | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    errors.add(rowNo, null, 'Мөр буруу бүтэцтэй байна');
    return null;
  }
  // Схемд тусгай мессежгүй алдааг монголоор (zod-ийн англи анхдагч мессеж хэрэглэгчид хүрэхгүй)
  const r = schema.safeParse(raw, { error: (iss) => mongolianZodError(iss as unknown as Parameters<typeof mongolianZodError>[0]) });
  if (r.success) return r.data;
  const seen = new Set<string>();
  for (const issue of r.error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : null;
    const field = key === null ? null : (fieldMap[key] ?? key);
    const sig = `${field}|${issue.message}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    errors.add(rowNo, field, issue.message);
  }
  return null;
}

/** Файл доторх давхардлыг хянана: түлхүүр бүрийн эхний мөрийг санана */
export class UniqueTracker {
  private readonly firstRow = new Map<string, number>();

  /** Өмнө нь (өөр мөрөнд) байсан бол тэр мөрийн дугаарыг буцаана; үгүй бол бүртгээд undefined */
  check(key: string, rowNo: number): number | undefined {
    const prev = this.firstRow.get(key);
    if (prev === undefined) this.firstRow.set(key, rowNo);
    return prev;
  }
}

export interface DupSpec {
  field: string;
  /** Хүний уншихаар нэр (мессежид): "Барааны код" */
  label: string;
  /** Нормчилсон түлхүүр (null бол шалгахгүй) */
  key: string | null;
  /** Үндсэн утга (мессежид харуулах) */
  display: string;
}

/**
 * Мөрийн давхардлыг файл дотор болон одоо байгаатай харьцуулж алдаа бүртгэнэ.
 * Дүрэм: шинэчлэхгүй, давхардал бүр алдаа.
 */
export function checkDuplicate(
  spec: DupSpec,
  rowNo: number,
  tracker: UniqueTracker,
  existing: ReadonlySet<string>,
  errors: ImportErrors,
): void {
  if (spec.key === null) return;
  const prev = tracker.check(spec.key, rowNo);
  if (prev !== undefined) {
    errors.add(rowNo, spec.field, `${spec.label} "${spec.display}" файлд давхардсан байна (мөр ${prev})`);
  } else if (existing.has(spec.key)) {
    errors.add(rowNo, spec.field, `${spec.label} "${spec.display}" аль хэдийн бүртгэлтэй байна`);
  }
}

/** HttpException-ийн мессежийг (string | string[] | {message}) нэг мөр текст болгоно */
export function exceptionText(response: unknown): string {
  if (typeof response === 'string') return response;
  if (response && typeof response === 'object') {
    const m = (response as { message?: unknown }).message;
    if (Array.isArray(m)) return m.join('; ');
    if (typeof m === 'string') return m;
  }
  return 'Алдаа гарлаа';
}
