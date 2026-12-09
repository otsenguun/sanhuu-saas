import { useState } from 'react';
import type { AdminUserRow } from '@sanhuu/shared';
import { useAdminUserAction, useAdminUsers, useMe } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { Pagination } from '@/components/Pagination';
import { useToast } from '@/components/toast-context';
import { formatDate, formatDateTime } from '@/lib/dates';
import { useDebouncedValue } from '@/lib/use-debounced-value';

type Action = 'deactivate' | 'activate' | 'reset-mfa';

const COPY: Record<Action, { title: string; confirm: string; tone: 'danger' | 'success' | 'primary'; done: string; body: (u: AdminUserRow) => string }> = {
  deactivate: {
    title: 'Хэрэглэгчийг идэвхгүй болгох',
    confirm: 'Идэвхгүй болгох',
    tone: 'danger',
    done: 'Хэрэглэгч идэвхгүй болголоо',
    body: (u) => `${u.email} нэвтрэх эрхээ алдаж, одоо нэвтэрсэн бүх сешн хүчингүй болно. Компанийн өгөгдөл устахгүй.`,
  },
  activate: {
    title: 'Хэрэглэгчийг идэвхжүүлэх',
    confirm: 'Идэвхжүүлэх',
    tone: 'success',
    done: 'Хэрэглэгч идэвхжлээ',
    body: (u) => `${u.email} дахин нэвтрэх боломжтой болно.`,
  },
  'reset-mfa': {
    title: '2FA цуцлах',
    confirm: '2FA цуцлах',
    tone: 'danger',
    done: '2FA цуцлагдлаа',
    body: (u) => `${u.email}-ийн 2FA болон сэргээх кодууд устна. Хэрэглэгч нууц үгээрээ нэвтэрч, 2FA-г дахин идэвхжүүлэх ёстой. Зөвхөн хэрэглэгч аппаа алдсан үед хийнэ.`,
  },
};

export function AdminUsersPage() {
  const me = useMe();
  const toast = useToast();
  const act = useAdminUserAction();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [pending, setPending] = useState<{ user: AdminUserRow; action: Action } | null>(null);
  const q = useAdminUsers({ search: useDebouncedValue(search) || undefined, page, pageSize });
  const selfId = me.data?.user.id;

  const run = async () => {
    if (!pending) return;
    try {
      await act.mutateAsync({ id: pending.user.id, action: pending.action });
      toast.success(COPY[pending.action].done);
      setPending(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div>
      <PageHeader title="Хэрэглэгчид" />
      <Input
        className="mb-3 w-72"
        placeholder="Имэйл, нэр"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
        aria-label="Хайх"
      />
      {q.isLoading ? (
        <PageLoader />
      ) : q.error || !q.data ? (
        <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <EmptyState title="Хэрэглэгч олдсонгүй" />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {['Имэйл', 'Нэр', 'Төлөв', 'Админ', '2FA', 'Компани', 'Бүртгүүлсэн', 'Сүүлд нэвтэрсэн', ''].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {q.data.items.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2 font-medium">{u.email}</td>
                  <td className="px-3 py-2">{u.fullName}</td>
                  <td className="px-3 py-2">{u.isActive ? <Badge tone="green">Идэвхтэй</Badge> : <Badge tone="red">Идэвхгүй</Badge>}</td>
                  <td className="px-3 py-2">{u.isPlatformAdmin ? <Badge tone="blue">Админ</Badge> : ''}</td>
                  <td className="px-3 py-2">{u.mfaEnabled ? <Badge tone="green">Тийм</Badge> : <Badge>Үгүй</Badge>}</td>
                  <td className="px-3 py-2 tabular-nums">{u.companyCount}</td>
                  <td className="px-3 py-2">{formatDate(u.createdAt)}</td>
                  <td className="px-3 py-2">{formatDateTime(u.lastLoginAt)}</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1.5">
                      {u.isActive ? (
                        <Button size="sm" disabled={u.id === selfId} title={u.id === selfId ? 'Өөрийгөө идэвхгүй болгох боломжгүй' : undefined} onClick={() => setPending({ user: u, action: 'deactivate' })}>
                          Идэвхгүй болгох
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => setPending({ user: u, action: 'activate' })}>
                          Идэвхжүүлэх
                        </Button>
                      )}
                      {u.mfaEnabled && (
                        <Button size="sm" onClick={() => setPending({ user: u, action: 'reset-mfa' })}>
                          2FA цуцлах
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination total={q.data.total} page={page} pageSize={pageSize} unitFrom="хэрэглэгчээс" onPage={setPage} onPageSize={(s) => { setPageSize(s); setPage(1); }} />
        </Card>
      )}
      <ConfirmDialog
        open={!!pending}
        title={pending ? COPY[pending.action].title : ''}
        confirmLabel={pending ? COPY[pending.action].confirm : undefined}
        tone={pending ? COPY[pending.action].tone : 'primary'}
        loading={act.isPending}
        onConfirm={() => void run()}
        onClose={() => setPending(null)}
      >
        {pending && <p className="text-sm text-slate-700">{COPY[pending.action].body(pending.user)}</p>}
      </ConfirmDialog>
    </div>
  );
}
