import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Copy, UserPlus } from 'lucide-react';
import { CompanyRole, CompanyRoleLabel, type CreatedInvitation, type InvitationDto, type MemberDto } from '@sanhuu/shared';
import {
  qk,
  useCreateInvitation,
  useCurrentCompany,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
  useUpdateMemberRole,
} from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { useSession } from '@/auth/session-context';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDate, formatDateTime } from '@/lib/dates';
import { inviteExpiryNote, inviteLink } from '@/lib/invite';
import { canManageMembers, canViewMembers } from '@/lib/permissions';

function InviteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateInvitation();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<CompanyRole>('accountant');
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState(false);
  const link = created ? inviteLink(created.token, window.location.origin) : '';

  const close = () => {
    setEmail('');
    setRole('accountant');
    setCreated(null);
    setCopied(false);
    create.reset();
    onClose();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setCreated(await create.mutateAsync({ email: email.trim(), role }));
    } catch {
      /* create.error-оор харуулна */
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success('Линк хуулагдлаа');
    } catch {
      toast.error('Хуулах боломжгүй байна — линкийг гараар сонгож хуулна уу');
    }
  };

  return (
    <Modal open={open} onClose={close} title={created ? 'Урилгын линк' : 'Гишүүн урих'} size="md">
      {created ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">
            <b>{created.invitation.email}</b> ({CompanyRoleLabel[created.invitation.role]}) хаягт урилга үүслээ.{' '}
            {created.emailSent
              ? 'Урилгыг энэ имэйл хаяг руу илгээлээ. Хүсвэл доорх линкийг хуулж өөрөө ч дамжуулж болно.'
              : 'Имэйл автоматаар илгээгдэхгүй — линкийг хуулж өөрөө дамжуулна уу.'}
          </p>
          <div className="flex gap-2">
            <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Урилгын линк" />
            <Button icon={copied ? <Check className="size-4" /> : <Copy className="size-4" />} onClick={copy}>
              Хуулах
            </Button>
          </div>
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{inviteExpiryNote}</p>
          <div className="flex justify-end">
            <Button variant="primary" onClick={close}>
              Хаах
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Имэйл" htmlFor="inv-email" required>
            <Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.mn" />
          </Field>
          <Field label="Эрх" htmlFor="inv-role">
            <Select id="inv-role" value={role} onChange={(e) => setRole(e.target.value as CompanyRole)}>
              {CompanyRole.options.map((r) => (
                <option key={r} value={r}>
                  {CompanyRoleLabel[r]}
                </option>
              ))}
            </Select>
          </Field>
          <ErrorAlert error={create.error} />
          <div className="flex justify-end gap-2">
            <Button onClick={close}>Болих</Button>
            <Button type="submit" variant="primary" loading={create.isPending} disabled={!email.trim()}>
              Урилга үүсгэх
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function MembersPage() {
  const { company } = useCurrentCompany();
  const { user, selectCompany } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const role = company?.role;
  const allowed = canViewMembers(role);
  const canManage = canManageMembers(role);
  const q = useMembers(allowed);
  const updateRole = useUpdateMemberRole();
  const remove = useRemoveMember();
  const revoke = useRevokeInvitation();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [target, setTarget] = useState<{ kind: 'remove' | 'leave'; member: MemberDto } | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InvitationDto | null>(null);

  if (!allowed) {
    return (
      <div className="max-w-2xl">
        <PageHeader title="Гишүүд" />
        <ErrorAlert error="Энэ хуудсыг зөвхөн эзэмшигч болон ерөнхий нягтлан харна." />
      </div>
    );
  }

  const changeRole = async (m: MemberDto, next: CompanyRole) => {
    if (next === m.role) return;
    try {
      await updateRole.mutateAsync({ userId: m.userId, role: next });
      toast.success('Эрх шинэчлэгдлээ');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const confirmRemove = async () => {
    if (!target) return;
    try {
      await remove.mutateAsync(target.member.userId);
      if (target.kind === 'leave') {
        selectCompany(null);
        await qc.invalidateQueries({ queryKey: qk.companies(user?.id) });
        toast.success('Та компаниас гарлаа');
        navigate('/companies', { replace: true });
      } else {
        toast.success('Гишүүн хасагдлаа');
      }
      setTarget(null);
    } catch {
      /* remove.error-оор харуулна */
    }
  };

  const data = q.data;
  const seatText = data ? `${data.seatsUsed} / ${data.seatLimit ?? 'хязгааргүй'}` : '';
  const seatFull = !!data && data.seatLimit !== null && data.seatsUsed >= data.seatLimit;

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Гишүүд"
        subtitle={canManage ? 'Компанийн гишүүд, эрх, урилга' : 'Компанийн гишүүд, урилга (зөвхөн харах)'}
        actions={
          <>
            {data && (
              <Badge tone={seatFull ? 'amber' : 'blue'} className="text-sm">
                Хэрэглэгч: {seatText}
              </Badge>
            )}
            {canManage && (
              <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setInviteOpen(true)}>
                Гишүүн урих
              </Button>
            )}
          </>
        }
      />
      {q.isLoading ? (
        <PageLoader />
      ) : q.error ? (
        <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        data && (
          <>
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                    <th className="px-3 py-2">Нэр</th>
                    <th className="px-3 py-2">Имэйл</th>
                    <th className="w-48 px-3 py-2">Эрх</th>
                    <th className="w-28 px-3 py-2">Нэгдсэн</th>
                    <th className="w-28 px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.members.map((m) => {
                    const isMe = m.userId === user?.id;
                    return (
                      <tr key={m.userId}>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {m.fullName} {isMe && <Badge tone="blue">Та</Badge>}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{m.email}</td>
                        <td className="px-3 py-2">
                          {canManage ? (
                            <Select
                              value={m.role}
                              onChange={(e) => void changeRole(m, e.target.value as CompanyRole)}
                              disabled={updateRole.isPending}
                              className="h-8 text-xs"
                              aria-label={`${m.fullName} — эрх`}
                            >
                              {CompanyRole.options.map((r) => (
                                <option key={r} value={r}>
                                  {CompanyRoleLabel[r]}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            CompanyRoleLabel[m.role]
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatDate(m.joinedAt)}</td>
                        <td className="px-3 py-2 text-right">
                          {isMe ? (
                            <Button size="sm" onClick={() => setTarget({ kind: 'leave', member: m })}>
                              Гарах
                            </Button>
                          ) : (
                            canManage && (
                              <Button size="sm" variant="danger" onClick={() => setTarget({ kind: 'remove', member: m })}>
                                Хасах
                              </Button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>

            <h2 className="mt-6 mb-2 text-base font-semibold text-slate-900">Хүлээгдэж буй урилгууд</h2>
            <Card className="overflow-x-auto">
              {data.invitations.length === 0 ? (
                <EmptyState title="Хүлээгдэж буй урилга байхгүй" />
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                      <th className="px-3 py-2">Имэйл</th>
                      <th className="w-44 px-3 py-2">Эрх</th>
                      <th className="px-3 py-2">Урьсан</th>
                      <th className="w-40 px-3 py-2">Дуусах</th>
                      <th className="w-24 px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.invitations.map((i) => (
                      <tr key={i.id}>
                        <td className="px-3 py-2 text-slate-900">{i.email}</td>
                        <td className="px-3 py-2">{CompanyRoleLabel[i.role]}</td>
                        <td className="px-3 py-2 text-slate-600">
                          {i.invitedByName} · {formatDate(i.createdAt)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatDateTime(i.expiresAt)}</td>
                        <td className="px-3 py-2 text-right">
                          {canManage && (
                            <Button size="sm" onClick={() => setRevokeTarget(i)}>
                              Цуцлах
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </>
        )
      )}

      <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} />

      <ConfirmDialog
        open={!!target}
        title={target?.kind === 'leave' ? 'Компаниас гарах уу?' : 'Гишүүнийг хасах уу?'}
        confirmLabel={target?.kind === 'leave' ? 'Гарах' : 'Хасах'}
        tone="danger"
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => void confirmRemove()}
        onClose={() => {
          setTarget(null);
          remove.reset();
        }}
      >
        {target?.kind === 'leave'
          ? `Та «${company?.name}» компанийн мэдээлэлд хандах эрхээ алдана.`
          : `${target?.member.fullName} (${target?.member.email}) компанийн мэдээлэлд хандах эрхээ алдана.`}
      </ConfirmDialog>

      <ConfirmDialog
        open={!!revokeTarget}
        title="Урилгыг цуцлах уу?"
        confirmLabel="Цуцлах"
        tone="danger"
        loading={revoke.isPending}
        error={revoke.error}
        onConfirm={async () => {
          if (!revokeTarget) return;
          try {
            await revoke.mutateAsync(revokeTarget.id);
            toast.success('Урилга цуцлагдлаа');
            setRevokeTarget(null);
          } catch {
            /* revoke.error */
          }
        }}
        onClose={() => {
          setRevokeTarget(null);
          revoke.reset();
        }}
      >
        {revokeTarget?.email} хаягийн урилгын линк хүчингүй болно.
      </ConfirmDialog>
    </div>
  );
}
