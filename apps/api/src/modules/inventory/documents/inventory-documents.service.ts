import { Injectable, NotImplementedException } from '@nestjs/common';
import type { InventoryDocument } from '@sanhuu/shared';
import type { Tx } from '../../../db/db.service';

/**
 * STUB — агент B (баримт + батлах) хэрэгжүүлнэ: draft CRUD, жагсаалт, дэлгэрэнгүй.
 * ТОГТМОЛ interface: load(tx, companyId, id) — InventoryDocument DTO (404 байхгүй бол).
 */
@Injectable()
export class InventoryDocumentsService {
  load(_tx: Tx, _companyId: string, _id: string): Promise<InventoryDocument> {
    throw new NotImplementedException();
  }
}
