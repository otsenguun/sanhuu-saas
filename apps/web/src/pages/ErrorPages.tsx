import { isRouteErrorResponse, useRouteError } from 'react-router';
import { LinkButton } from '@/components/ui';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <div className="text-5xl font-bold text-slate-300">404</div>
      <h1 className="text-lg font-semibold text-slate-900">Хуудас олдсонгүй</h1>
      <p className="text-sm text-slate-500">Таны хайсан хуудас байхгүй эсвэл зөөгдсөн байна.</p>
      <LinkButton to="/" variant="primary">
        Нүүр хуудас руу
      </LinkButton>
    </div>
  );
}

export function RouteErrorPage() {
  const err = useRouteError();
  const message = isRouteErrorResponse(err)
    ? `${err.status} ${err.statusText}`
    : err instanceof Error
      ? err.message
      : 'Тодорхойгүй алдаа';
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Алдаа гарлаа</h1>
      <p className="max-w-lg text-sm whitespace-pre-line text-slate-600">{message}</p>
      <div className="flex gap-2">
        <LinkButton to="/">Нүүр хуудас</LinkButton>
        <button type="button" onClick={() => window.location.reload()} className="text-sm text-blue-700 hover:underline">
          Дахин ачаалах
        </button>
      </div>
    </div>
  );
}
