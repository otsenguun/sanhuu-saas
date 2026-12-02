import type { AuditEntry, CreatedInvitation, MembersOverview, Paginated } from '@sanhuu/shared';
import { randomUUID } from 'node:crypto';
import { MailService } from '../../src/platform/mail/mail.service';
import { Pool } from 'pg';
import {
  addMember,
  api,
  createApp,
  createCompany,
  destroyApp,
  registerUser,
  type Ctx,
  type TestUser,
} from './members-test-app';

describe('members / invitations / audit (e2e)', () => {
  let ctx: Ctx;
  let owner: TestUser;
  let companyId: string;

  beforeAll(async () => {
    ctx = await createApp();
    owner = await registerUser(ctx);
    companyId = await createCompany(ctx, owner);
  });
  afterAll(() => destroyApp(ctx));

  const invite = (email: string, role = 'accountant', by = owner, cid = companyId) =>
    api(ctx, by, cid).post('/members/invitations', { email, role });
  const auditRows = async (cid: string, where = '') =>
    (await ctx.admin.query(`select * from platform.audit_log where company_id = $1 ${where} order by id`, [cid])).rows;

  describe('урилга', () => {
    it('invite -> preview -> accept', async () => {
      const guest = await registerUser(ctx);
      const res = await invite(guest.email.toUpperCase()).expect(201);
      const body = res.body as CreatedInvitation;
      expect(body.token).toHaveLength(43);
      expect(body.emailSent).toBe(true);
      const sent = ctx.app.get(MailService).testOutbox.filter((m) => m.to === guest.email);
      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain(`/invite/${body.token}`);
      expect(body.invitation.email).toBe(guest.email);

      const ov = (await api(ctx, owner, companyId).get('/members').expect(200)).body as MembersOverview;
      expect(ov.members).toHaveLength(1);
      expect(ov.invitations).toHaveLength(1);
      expect(ov.seatsUsed).toBe(2);
      expect(ov.seatLimit).toBeNull();

      const pv = await api(ctx, guest).get(`/invitations/${body.token}`).expect(200);
      expect(pv.body).toMatchObject({ email: guest.email, role: 'accountant', emailMatches: true });

      const acc = await api(ctx, guest).post(`/invitations/${body.token}/accept`).expect(201);
      expect(acc.body).toMatchObject({ id: companyId, role: 'accountant' });
      await api(ctx, guest, companyId).get('/probe').expect(200);

      // давхар accept -> 410
      await api(ctx, guest).post(`/invitations/${body.token}/accept`).expect(410);
      // accept нь audit-д бичигдсэн (компанитай)
      const rows = await auditRows(companyId, `and action = 'members.invitation_accepted'`);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: guest.id, entity_id: body.invitation.id, meta: { role: 'accountant' } });
    });

    it('token алдаатай -> 404; имэйл таарахгүй -> 403 (preview emailMatches=false)', async () => {
      const other = await registerUser(ctx);
      const { token } = (await invite(`nobody.${Date.now()}@test.mn`).expect(201)).body as CreatedInvitation;
      await api(ctx, other).get('/invitations/nope').expect(404);
      await api(ctx, other).post('/invitations/nope/accept').expect(404);
      expect((await api(ctx, other).get(`/invitations/${token}`).expect(200)).body.emailMatches).toBe(false);
      await api(ctx, other).post(`/invitations/${token}/accept`).expect(403);
      await api(ctx, null).get(`/invitations/${token}`).expect(401);
    });

    it('хугацаа дууссан -> 410, дахин урихад хуучин автоматаар цуцлагдана', async () => {
      const g = await registerUser(ctx);
      const first = (await invite(g.email).expect(201)).body as CreatedInvitation;
      await invite(g.email).expect(409); // хүчинтэй урилга байна
      await ctx.admin.query(`update platform.company_invitations set expires_at = now() - interval '1 hour' where id = $1`, [
        first.invitation.id,
      ]);
      await api(ctx, g).get(`/invitations/${first.token}`).expect(410);
      await api(ctx, g).post(`/invitations/${first.token}/accept`).expect(410);
      const second = (await invite(g.email).expect(201)).body as CreatedInvitation;
      const { rows } = await ctx.admin.query('select revoked_at from platform.company_invitations where id = $1', [
        first.invitation.id,
      ]);
      expect(rows[0].revoked_at).not.toBeNull();
      await api(ctx, g).post(`/invitations/${second.token}/accept`).expect(201);
    });

    it('цуцлах -> 204, дараа нь 410; дахин цуцлах 404', async () => {
      const g = await registerUser(ctx);
      const inv = (await invite(g.email).expect(201)).body as CreatedInvitation;
      await api(ctx, owner, companyId).del(`/members/invitations/${inv.invitation.id}`).expect(204);
      await api(ctx, g).post(`/invitations/${inv.token}/accept`).expect(410);
      await api(ctx, owner, companyId).del(`/members/invitations/${inv.invitation.id}`).expect(404);
    });

    it('аль хэдийн гишүүн -> invite 409; accept эрхийг өөрчлөхгүй', async () => {
      const m = await registerUser(ctx);
      const cid = await createCompany(ctx, owner);
      await addMember(ctx, cid, m, 'cashier');
      await invite(m.email, 'accountant', owner, cid).expect(409);
      // гишүүн болохоосоо өмнө илгээсэн урилгыг дараа нь хүлээн авах
      const g2 = await registerUser(ctx);
      const inv = (await invite(g2.email, 'owner', owner, cid).expect(201)).body as CreatedInvitation;
      await addMember(ctx, cid, g2, 'viewer');
      const acc = await api(ctx, g2).post(`/invitations/${inv.token}/accept`).expect(201);
      expect(acc.body.role).toBe('viewer');
    });

    it('owner биш урих боломжгүй (403)', async () => {
      const acct = await registerUser(ctx);
      const cid = await createCompany(ctx, owner);
      await addMember(ctx, cid, acct, 'chief_accountant');
      await invite('x@test.mn', 'viewer', acct, cid).expect(403);
      await api(ctx, acct, cid).get('/members').expect(200); // chief_accountant харж болно
      const plain = await registerUser(ctx);
      await addMember(ctx, cid, plain, 'accountant');
      await api(ctx, plain, cid).get('/members').expect(403);
    });

    it('багцын хязгаар (seat limit) -> 409', async () => {
      const cid = await createCompany(ctx, owner);
      const planId = randomUUID();
      await ctx.admin.query(
        `insert into billing.plans (id, code, name, monthly_price, yearly_price, max_users) values ($1, $2, 'Test2', 0, 0, 2)`,
        [planId, `t-${planId.slice(0, 8)}`],
      );
      await ctx.admin.query(
        `insert into billing.subscriptions (company_id, plan_id, status) values ($1, $2, 'active')`,
        [cid, planId],
      );
      try {
        await invite('seat1@test.mn', 'viewer', owner, cid).expect(201); // 1 гишүүн + 1 урилга = 2
        const res = await invite('seat2@test.mn', 'viewer', owner, cid).expect(409);
        expect(res.body.message).toContain('хязгаар');
        const ov = (await api(ctx, owner, cid).get('/members').expect(200)).body as MembersOverview;
        expect(ov).toMatchObject({ seatLimit: 2, seatsUsed: 2 });
      } finally {
        await ctx.admin.query('delete from billing.subscriptions where company_id = $1', [cid]);
        await ctx.admin.query('delete from billing.plans where id = $1', [planId]);
      }
    });
  });

  describe('гишүүд', () => {
    it('сүүлийн owner-ийг бууруулах/хасах 409; хоёр owner байвал болно', async () => {
      const cid = await createCompany(ctx, owner);
      await api(ctx, owner, cid).patch(`/members/${owner.id}`, { role: 'viewer' }).expect(409);
      await api(ctx, owner, cid).del(`/members/${owner.id}`).expect(409);
      const o2 = await registerUser(ctx);
      await addMember(ctx, cid, o2, 'owner');
      await api(ctx, owner, cid).patch(`/members/${o2.id}`, { role: 'accountant' }).expect(200);
      await api(ctx, owner, cid).patch(`/members/${o2.id}`, { role: 'owner' }).expect(200);
      await api(ctx, owner, cid).del(`/members/${owner.id}`).expect(204); // өөрөө гарна
      await api(ctx, owner, cid).get('/probe').expect(403);
    });

    it('өөрөө гарах; бусдыг хасах 403; хасагдсан нь тэр даруй 403', async () => {
      const cid = await createCompany(ctx, owner);
      const a = await registerUser(ctx);
      const b = await registerUser(ctx);
      await addMember(ctx, cid, a, 'accountant');
      await addMember(ctx, cid, b, 'accountant');
      await api(ctx, a, cid).del(`/members/${b.id}`).expect(403);
      await api(ctx, a, cid).patch(`/members/${b.id}`, { role: 'viewer' }).expect(403);
      await api(ctx, a, cid).get('/probe').expect(200);
      await api(ctx, owner, cid).del(`/members/${a.id}`).expect(204);
      await api(ctx, a, cid).get('/probe').expect(403);
      await api(ctx, b, cid).del(`/members/${b.id}`).expect(204);
      await api(ctx, owner, cid).del(`/members/${b.id}`).expect(404);
    });
  });

  describe('audit', () => {
    it('амжилттай tenant mutation бичигдэнэ; GET болон 4xx бичигдэхгүй', async () => {
      const cid = await createCompany(ctx, owner);
      const c = api(ctx, owner, cid);
      await c.get('/probe').expect(200);
      await c.post('/probe/fail').expect(400);
      await c.post('/probe/abc-1/act?x=1').expect(201);
      await c.post('/probe/make').expect(201);
      await api(ctx, owner).post('/probe/zzz/act').expect(403); // company-гүй -> бичигдэхгүй
      const rows = await auditRows(cid);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        action: 'POST /api/probe/:id/act',
        method: 'POST',
        path: '/api/probe/abc-1/act',
        entity_id: 'abc-1',
        status_code: 201,
        user_id: owner.id,
      });
      expect(rows[1]).toMatchObject({ action: 'POST /api/probe/make', entity_id: 'made-1' });
      expect(JSON.stringify(rows)).not.toContain('Nuuts-Ug');
    });

    it('members mutation: DELETE /api/members/:userId -> entity = userId', async () => {
      const cid = await createCompany(ctx, owner);
      const a = await registerUser(ctx);
      await addMember(ctx, cid, a, 'viewer');
      await api(ctx, owner, cid).del(`/members/${a.id}`).expect(204);
      const rows = await auditRows(cid);
      expect(rows[0]).toMatchObject({ action: 'DELETE /api/members/:userId', entity_id: a.id, status_code: 204 });
    });

    it('GET /audit-log: эрх, шүүлтүүр, pagination', async () => {
      const cid = await createCompany(ctx, owner);
      const acct = await registerUser(ctx);
      await addMember(ctx, cid, acct, 'accountant');
      const c = api(ctx, owner, cid);
      await c.post('/probe/a_1/act').expect(201);
      await c.post('/probe/make').expect(201);
      await api(ctx, acct, cid).post('/probe/b%25/act').expect(201);

      await api(ctx, acct, cid).get('/audit-log').expect(403);
      const all = (await c.get('/audit-log').expect(200)).body as Paginated<AuditEntry>;
      expect(all.total).toBe(3);
      expect(all.items.map((i) => i.action)).toEqual([
        'POST /api/probe/:id/act',
        'POST /api/probe/make',
        'POST /api/probe/:id/act',
      ]);
      expect(all.items[0].userEmail).toBe(acct.email);
      expect(typeof all.items[0].id).toBe('string');

      const byUser = (await c.get(`/audit-log?userId=${acct.id}`).expect(200)).body as Paginated<AuditEntry>;
      expect(byUser.total).toBe(1);
      expect((await c.get('/audit-log?method=DELETE').expect(200)).body.total).toBe(0);
      expect((await c.get('/audit-log?search=make').expect(200)).body.total).toBe(1);
      // % ба _ шууд утгаар хайгдана
      expect((await c.get('/audit-log?search=a_1').expect(200)).body.total).toBe(1);
      expect((await c.get('/audit-log?search=%25').expect(200)).body.total).toBe(1);
      expect((await c.get('/audit-log?search=_').expect(200)).body.total).toBe(1);
      const page = (await c.get('/audit-log?pageSize=2&page=2').expect(200)).body as Paginated<AuditEntry>;
      expect(page).toMatchObject({ total: 3, page: 2, pageSize: 2 });
      expect(page.items).toHaveLength(1);

      // Улаанбаатарын өдрөөр: өнөөдөр -> бүгд; өчигдрийн to -> 0
      const ubToday = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
      const ubYesterday = new Date(Date.now() + 8 * 3600_000 - 24 * 3600_000).toISOString().slice(0, 10);
      expect((await c.get(`/audit-log?from=${ubToday}&to=${ubToday}`).expect(200)).body.total).toBe(3);
      expect((await c.get(`/audit-log?to=${ubYesterday}`).expect(200)).body.total).toBe(0);
      // нэг мөрийг UB өчигдөр 23:59 болгоход to=өчигдөр-д орно, from=өнөөдөр-д орохгүй
      await ctx.admin.query(
        `update platform.audit_log set created_at = ($2::date::timestamp + time '23:59') at time zone 'Asia/Ulaanbaatar'
         where id = (select max(id) from platform.audit_log where company_id = $1)`,
        [cid, ubYesterday],
      );
      expect((await c.get(`/audit-log?to=${ubYesterday}`).expect(200)).body.total).toBe(1);
      expect((await c.get(`/audit-log?from=${ubToday}`).expect(200)).body.total).toBe(2);
    });

    it('апп role audit_log-ийг UPDATE/DELETE хийж чадахгүй', async () => {
      const cid = await createCompany(ctx, owner);
      await api(ctx, owner, cid).post('/probe/make').expect(201);
      const app = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        await expect(app.query('update platform.audit_log set action = $1 where company_id = $2', ['x', cid])).rejects.toThrow(
          /permission denied/,
        );
        await expect(app.query('delete from platform.audit_log where company_id = $1', [cid])).rejects.toThrow(
          /permission denied/,
        );
      } finally {
        await app.end();
      }
    });
  });
});
