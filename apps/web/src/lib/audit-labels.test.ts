import { describe, expect, it } from 'vitest';
import { AuditAction } from '@sanhuu/shared';
import { AUDIT_ACTION_LABELS, AUDIT_ROUTE_LABELS, auditActionLabel, formatUbDateTime } from './audit-labels';

describe('auditActionLabel', () => {
  it('has a label for every AuditAction', () => {
    for (const a of Object.values(AuditAction)) expect(AUDIT_ACTION_LABELS[a]).toBeTruthy();
  });
  it('labels route patterns', () => {
    expect(auditActionLabel('POST /api/invoicing/sales-invoices/:id/post')).toBe('Борлуулалтын нэхэмжлэх батласан');
    expect(auditActionLabel('DELETE /api/members/:userId')).toBe('Гишүүн хасагдсан');
    expect(auditActionLabel('auth.mfa_enabled')).toBe('2FA идэвхжүүлсэн');
  });
  it('falls back to the raw action', () => {
    expect(auditActionLabel('POST /api/unknown/thing')).toBe('POST /api/unknown/thing');
  });
  it('route keys follow the METHOD /api/path format', () => {
    for (const k of Object.keys(AUDIT_ROUTE_LABELS)) expect(k).toMatch(/^(POST|PUT|PATCH|DELETE) \/api\//);
  });
});

describe('formatUbDateTime', () => {
  it('converts UTC to Asia/Ulaanbaatar (UTC+8)', () => {
    expect(formatUbDateTime('2026-11-30T20:30:00.000Z')).toBe('2026.12.01 04:30');
  });
  it('handles empty/invalid', () => {
    expect(formatUbDateTime(null)).toBe('');
    expect(formatUbDateTime('nope')).toBe('nope');
  });
});
