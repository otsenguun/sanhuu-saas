import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditAction,
  type CompanyRole,
  CompanyRoleLabel,
  type CompanySummary,
  type CreatedInvitation,
  type CreateInvitationInput,
  INVITATION_TTL_DAYS,
  type InvitationDto,
  type InvitationPreview,
  type MemberDto,
  type MembersOverview,
} from '@sanhuu/shared';
import { and, asc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { plans, subscriptions } from '../../db/schema/billing';
import { MailService } from '../mail/mail.service';
import { invitationEmail } from '../mail/mail.templates';
import { companies, companyInvitations, companyUsers, users } from '../../db/schema/platform';
import { AuditService } from '../audit/audit.service';
import { normalizeEmail } from '../auth/auth.service';
import { generateInvitationToken, hashInvitationToken, seatAvailable } from './invitation-token';

const LAST_OWNER_MSG = 'Компанид дор хаяж нэг эзэмшигч үлдэх ёстой';
const SEAT_LIMIT_MSG = 'Багцын хэрэглэгчийн хязгаар хүрсэн байна. Багцаа ахиулна уу эсвэл урилга/гишүүн хасна уу';

type InvitationRow = typeof companyInvitations.$inferSelect;

@Injectable()
export class MembersService {
  constructor(
    private readonly dbs: DbService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  /** Багцын хэрэглэгчийн хязгаар; захиалгагүй эсвэл maxUsers = null → null */
  private async seatLimit(tx: Pick<Tx, 'select'>, companyId: string): Promise<number | null> {
    const [row] = await tx
      .select({ maxUsers: plans.maxUsers })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(eq(subscriptions.companyId, companyId))
      .limit(1);
    return row?.maxUsers ?? null;
  }

  private validPending(companyId: string) {
    return [
      eq(companyInvitations.companyId, companyId),
      isNull(companyInvitations.acceptedAt),
      isNull(companyInvitations.revokedAt),
      gt(companyInvitations.expiresAt, sql`now()`),
    ];
  }

  private async countSeats(tx: Tx, companyId: string): Promise<number> {
    const [m] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(companyUsers)
      .where(eq(companyUsers.companyId, companyId));
    const [i] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(companyInvitations)
      .where(and(...this.validPending(companyId)));
    return (m?.n ?? 0) + (i?.n ?? 0);
  }

  async overview(companyId: string): Promise<MembersOverview> {
    const db = this.dbs.db;
    const memberRows = await db
      .select({
        userId: users.id,
        email: users.email,
        fullName: users.fullName,
        role: companyUsers.role,
        joinedAt: companyUsers.createdAt,
      })
      .from(companyUsers)
      .innerJoin(users, eq(users.id, companyUsers.userId))
      .where(eq(companyUsers.companyId, companyId))
      .orderBy(asc(companyUsers.createdAt), asc(users.email));
    const invRows = await db
      .select({ inv: companyInvitations, invitedByName: users.fullName })
      .from(companyInvitations)
      .innerJoin(users, eq(users.id, companyInvitations.invitedBy))
      .where(and(...this.validPending(companyId)))
      .orderBy(asc(companyInvitations.createdAt));
    const seatLimit = await this.seatLimit(db, companyId);
    return {
      members: memberRows.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() })),
      invitations: invRows.map((r) => this.toInvitationDto(r.inv, r.invitedByName)),
      seatLimit,
      seatsUsed: memberRows.length + invRows.length,
    };
  }

  private toInvitationDto(inv: InvitationRow, invitedByName: string): InvitationDto {
    return {
      id: inv.id,
      email: inv.email,
      role: inv.role,
      invitedByName,
      createdAt: inv.createdAt.toISOString(),
      expiresAt: inv.expiresAt.toISOString(),
    };
  }

  async invite(companyId: string, inviter: { id: string }, input: CreateInvitationInput): Promise<CreatedInvitation> {
    const email = normalizeEmail(input.email);
    const token = generateInvitationToken();
    const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);

    const created = await this.dbs.db.transaction(async (tx) => {
      // Race-ээс сэргийлж компанийн мөрийг түгжинэ
      await this.lockCompany(tx, companyId);

      const [member] = await tx
        .select({ userId: users.id })
        .from(users)
        .innerJoin(companyUsers, eq(companyUsers.userId, users.id))
        .where(and(eq(companyUsers.companyId, companyId), eq(users.email, email)))
        .limit(1);
      if (member) throw new ConflictException('Энэ хэрэглэгч аль хэдийн компанийн гишүүн байна');

      // Хугацаа дууссан хүлээгдэж буй урилгыг автоматаар цуцална
      await tx
        .update(companyInvitations)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(companyInvitations.companyId, companyId),
            eq(companyInvitations.email, email),
            isNull(companyInvitations.acceptedAt),
            isNull(companyInvitations.revokedAt),
            lte(companyInvitations.expiresAt, sql`now()`),
          ),
        );

      const [pending] = await tx
        .select({ id: companyInvitations.id })
        .from(companyInvitations)
        .where(and(...this.validPending(companyId), eq(companyInvitations.email, email)))
        .limit(1);
      if (pending) throw new ConflictException('Энэ имэйлд хүчинтэй урилга аль хэдийн илгээгдсэн байна');

      const limit = await this.seatLimit(tx, companyId);
      if (!seatAvailable(await this.countSeats(tx, companyId), limit)) throw new ConflictException(SEAT_LIMIT_MSG);

      const [inv] = await tx
        .insert(companyInvitations)
        .values({
          companyId,
          email,
          role: input.role,
          tokenHash: hashInvitationToken(token),
          invitedBy: inviter.id,
          expiresAt,
        })
        .returning();
      const [by] = await tx.select({ n: users.fullName }).from(users).where(eq(users.id, inviter.id));
      const [co] = await tx.select({ n: companies.name }).from(companies).where(eq(companies.id, companyId));
      return { invitation: this.toInvitationDto(inv, by?.n ?? ''), companyName: co?.n ?? '' };
    });
    // Commit-ийн дараа имэйл илгээнэ (хугацаа хязгаартай, throw хийхгүй)
    const emailSent = await this.mail.send(
      invitationEmail(email, {
        token,
        companyName: created.companyName,
        roleLabel: CompanyRoleLabel[input.role],
        inviterName: created.invitation.invitedByName,
        expiresAt,
      }),
    );
    return { invitation: created.invitation, token, emailSent };
  }

  async revokeInvitation(companyId: string, id: string): Promise<void> {
    const res = await this.dbs.db
      .update(companyInvitations)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(companyInvitations.id, id),
          eq(companyInvitations.companyId, companyId),
          isNull(companyInvitations.acceptedAt),
          isNull(companyInvitations.revokedAt),
        ),
      )
      .returning({ id: companyInvitations.id });
    if (!res.length) throw new NotFoundException('Урилга олдсонгүй');
  }

  /** Эзэмшигчийн тоог тоолохын өмнө компанийн мөрийг түгжинэ */
  private async lockCompany(tx: Tx, companyId: string) {
    await tx.execute(sql`select id from platform.companies where id = ${companyId} for update`);
  }

  private async ownerCount(tx: Tx, companyId: string): Promise<number> {
    const [r] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(companyUsers)
      .where(and(eq(companyUsers.companyId, companyId), eq(companyUsers.role, 'owner')));
    return r?.n ?? 0;
  }

  async updateRole(companyId: string, userId: string, role: CompanyRole): Promise<MemberDto> {
    await this.dbs.db.transaction(async (tx) => {
      await this.lockCompany(tx, companyId);
      const [cur] = await tx
        .select({ role: companyUsers.role })
        .from(companyUsers)
        .where(and(eq(companyUsers.companyId, companyId), eq(companyUsers.userId, userId)));
      if (!cur) throw new NotFoundException('Гишүүн олдсонгүй');
      if (cur.role === 'owner' && role !== 'owner' && (await this.ownerCount(tx, companyId)) <= 1) {
        throw new ConflictException(LAST_OWNER_MSG);
      }
      await tx
        .update(companyUsers)
        .set({ role })
        .where(and(eq(companyUsers.companyId, companyId), eq(companyUsers.userId, userId)));
    });
    const [m] = await this.dbs.db
      .select({
        userId: users.id,
        email: users.email,
        fullName: users.fullName,
        role: companyUsers.role,
        joinedAt: companyUsers.createdAt,
      })
      .from(companyUsers)
      .innerJoin(users, eq(users.id, companyUsers.userId))
      .where(and(eq(companyUsers.companyId, companyId), eq(companyUsers.userId, userId)));
    return { ...m, joinedAt: m.joinedAt.toISOString() };
  }

  async removeMember(companyId: string, actor: { id: string; role: CompanyRole }, userId: string): Promise<void> {
    if (actor.role !== 'owner' && actor.id !== userId) throw new ForbiddenException('Эрх хүрэлцэхгүй');
    await this.dbs.db.transaction(async (tx) => {
      await this.lockCompany(tx, companyId);
      const [cur] = await tx
        .select({ role: companyUsers.role })
        .from(companyUsers)
        .where(and(eq(companyUsers.companyId, companyId), eq(companyUsers.userId, userId)));
      if (!cur) throw new NotFoundException('Гишүүн олдсонгүй');
      if (cur.role === 'owner' && (await this.ownerCount(tx, companyId)) <= 1) {
        throw new ConflictException(LAST_OWNER_MSG);
      }
      await tx
        .delete(companyUsers)
        .where(and(eq(companyUsers.companyId, companyId), eq(companyUsers.userId, userId)));
    });
  }

  // --- Урилга хүлээн авах ---

  private assertUsable(inv: InvitationRow) {
    if (inv.revokedAt) throw new GoneException('Урилга цуцлагдсан байна');
    if (inv.acceptedAt) throw new GoneException('Урилга аль хэдийн ашиглагдсан байна');
    if (inv.expiresAt.getTime() <= Date.now()) throw new GoneException('Урилгын хугацаа дууссан байна');
  }

  private async findByToken(token: string) {
    const [row] = await this.dbs.db
      .select({ inv: companyInvitations, companyName: companies.name, invitedByName: users.fullName })
      .from(companyInvitations)
      .innerJoin(companies, eq(companies.id, companyInvitations.companyId))
      .innerJoin(users, eq(users.id, companyInvitations.invitedBy))
      .where(eq(companyInvitations.tokenHash, hashInvitationToken(token)))
      .limit(1);
    if (!row) throw new NotFoundException('Урилга олдсонгүй');
    this.assertUsable(row.inv);
    return row;
  }

  async preview(token: string, userEmail: string): Promise<InvitationPreview> {
    const { inv, companyName, invitedByName } = await this.findByToken(token);
    return {
      companyName,
      email: inv.email,
      role: inv.role,
      invitedByName,
      expiresAt: inv.expiresAt.toISOString(),
      emailMatches: normalizeEmail(userEmail) === inv.email,
    };
  }

  async accept(token: string, user: { id: string; email: string }): Promise<CompanySummary> {
    const first = await this.findByToken(token);
    if (normalizeEmail(user.email) !== first.inv.email) {
      throw new ForbiddenException('Энэ урилга таны имэйл хаяганд зориулагдаагүй байна');
    }
    const companyId = first.inv.companyId;

    const { summary, invitationId } = await this.dbs.db.transaction(async (tx) => {
      // Давхар accept-ээс сэргийлж урилгын мөрийг түгжинэ
      const [inv] = await tx
        .select()
        .from(companyInvitations)
        .where(eq(companyInvitations.id, first.inv.id))
        .for('update');
      this.assertUsable(inv);

      const [existing] = await tx
        .select({ role: companyUsers.role })
        .from(companyUsers)
        .where(and(eq(companyUsers.companyId, companyId), eq(companyUsers.userId, user.id)));
      let role: CompanyRole;
      if (existing) {
        role = existing.role; // Аль хэдийн гишүүн — эрхийг өөрчлөхгүй
      } else {
        role = inv.role;
        await tx.insert(companyUsers).values({ companyId, userId: user.id, role });
      }
      await tx
        .update(companyInvitations)
        .set({ acceptedAt: sql`now()`, acceptedBy: user.id })
        .where(eq(companyInvitations.id, inv.id));
      const [c] = await tx.select().from(companies).where(eq(companies.id, companyId));
      const s: CompanySummary = {
        id: c.id,
        name: c.name,
        registrationNumber: c.registrationNumber,
        isVatPayer: c.isVatPayer,
        role,
      };
      return { summary: s, invitationId: inv.id };
    });

    await this.audit.record({
      action: AuditAction.invitationAccepted,
      companyId,
      userId: user.id,
      entityId: invitationId,
      meta: { role: summary.role },
    });
    return summary;
  }
}
