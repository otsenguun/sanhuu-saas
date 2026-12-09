#!/usr/bin/env node
/**
 * Платформын админ эрх олгох/хураах (DATABASE_ADMIN_URL-аар; зөвхөн сервер талаас).
 *   npm run admin:grant  -w @sanhuu/api -- <email>
 *   npm run admin:revoke -w @sanhuu/api -- <email>
 * Бүртгэлгүй имэйлийг үгүйсгэнэ. Админ үйлдэл хийхэд тухайн хэрэглэгчийн 2FA идэвхтэй байх ёстой.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

/** @param {boolean} grant */
export async function setPlatformAdmin(grant, emailArg) {
  const email = String(emailArg ?? '').trim().toLowerCase();
  if (!email) throw new Error('Имэйл өгнө үү: npm run admin:' + (grant ? 'grant' : 'revoke') + ' -w @sanhuu/api -- <email>');
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  dotenv.config({ path: path.resolve(scriptDir, '../.env'), quiet: true });
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error('DATABASE_ADMIN_URL тохируулаагүй байна');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      'update platform.users set is_platform_admin = $2 where email = $1 returning email, is_active, totp_enabled_at',
      [email, grant],
    );
    if (!rows.length) throw new Error(`"${email}" имэйлтэй хэрэглэгч олдсонгүй`);
    const u = rows[0];
    console.log(`${u.email}: платформын админ эрх ${grant ? 'ОЛГОЛОО' : 'ХУРААЛАА'}.`);
    if (grant && !u.totp_enabled_at) console.log('АНХААР: 2FA идэвхгүй байна — админ API-д хандахын тулд 2FA-г идэвхжүүлэх шаардлагатай.');
    if (grant && !u.is_active) console.log('АНХААР: хэрэглэгч идэвхгүй байна.');
  } finally {
    await client.end();
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  setPlatformAdmin(true, process.argv[2]).catch((err) => {
    console.error(err.message ?? err);
    process.exit(1);
  });
}
