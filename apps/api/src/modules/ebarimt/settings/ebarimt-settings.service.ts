import { BadRequestException, Injectable } from '@nestjs/common';
import { isPosApiUrlAllowed, POSAPI_URL_NOT_ALLOWED } from '../posapi/url-policy';
import type { EbarimtSettings, EbarimtSettingsInput } from '@sanhuu/shared';
import { eq } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { ebarimtSettings } from '../../../db/schema';

export type SettingsRow = typeof ebarimtSettings.$inferSelect;

export const DEFAULT_SETTINGS: Omit<EbarimtSettings, 'updatedAt'> = {
  enabled: false,
  merchantTin: '',
  districtCode: '',
  branchNo: '001',
  posNo: '001',
  posApiBaseUrl: 'http://localhost:7080',
  autoIssue: false,
  defaultClassificationCode: '0000000',
  defaultMeasureUnit: 'ш',
};

export function toSettingsDto(row: SettingsRow | undefined): EbarimtSettings {
  if (!row) return { ...DEFAULT_SETTINGS, updatedAt: null };
  return {
    enabled: row.enabled,
    merchantTin: row.merchantTin,
    districtCode: row.districtCode,
    branchNo: row.branchNo,
    posNo: row.posNo,
    posApiBaseUrl: row.posApiBaseUrl,
    autoIssue: row.autoIssue,
    defaultClassificationCode: row.defaultClassificationCode,
    defaultMeasureUnit: row.defaultMeasureUnit,
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class EbarimtSettingsService {
  constructor(private readonly dbs: DbService) {}

  get(companyId: string): Promise<EbarimtSettings> {
    return this.dbs.withTenant(companyId, async (tx) => toSettingsDto(await this.find(tx, companyId)));
  }

  update(companyId: string, input: EbarimtSettingsInput): Promise<EbarimtSettings> {
    if (!isPosApiUrlAllowed(input.posApiBaseUrl)) throw new BadRequestException(POSAPI_URL_NOT_ALLOWED);
    return this.dbs.withTenant(companyId, async (tx) => {
      const values = { ...input, updatedAt: new Date() };
      const [row] = await tx
        .insert(ebarimtSettings)
        .values({ companyId, ...values })
        .onConflictDoUpdate({ target: ebarimtSettings.companyId, set: values })
        .returning();
      return toSettingsDto(row);
    });
  }

  async find(tx: Tx, companyId: string): Promise<SettingsRow | undefined> {
    const [row] = await tx.select().from(ebarimtSettings).where(eq(ebarimtSettings.companyId, companyId));
    return row;
  }
}
