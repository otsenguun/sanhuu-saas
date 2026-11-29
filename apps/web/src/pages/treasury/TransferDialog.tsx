import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import Decimal from 'decimal.js';
import { TransferInput, formatMoney, type CashBankAccount } from '@sanhuu/shared';
import { cashAccountLabel } from '@/lib/cash-document-form';
import { useCreateTransfer } from '@/api/hooks';
import { MoneyInput } from '@/components/MoneyInput';
import { Button, ErrorAlert, Field, Input, Modal, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isValidIsoDate, today } from '@/lib/dates';
import { moneyFieldClass } from '@/lib/form-styles';
import { parseMoneyInput } from '@/lib/money-input';

/** Дотоод шилжүүлэг (касс → банк гэх мэт). Батлагдсан журналын бичилт үүснэ. */
export function TransferDialog({
  open,
  cashAccounts,
  defaultFromId,
  onClose,
}: {
  open: boolean;
  cashAccounts: CashBankAccount[];
  defaultFromId?: string;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Дотоод шилжүүлэг" size="md">
      {open && <TransferForm cashAccounts={cashAccounts} defaultFromId={defaultFromId} onClose={onClose} />}
    </Modal>
  );
}

type Errors = Partial<Record<'from' | 'to' | 'date' | 'amount' | 'description', string>>;

function TransferForm({
  cashAccounts,
  defaultFromId,
  onClose,
}: {
  cashAccounts: CashBankAccount[];
  defaultFromId?: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const transfer = useCreateTransfer();
  const active = cashAccounts.filter((a) => a.isActive);
  const [from, setFrom] = useState(defaultFromId ?? active[0]?.id ?? '');
  const [to, setTo] = useState(() => active.find((a) => a.id !== (defaultFromId ?? active[0]?.id))?.id ?? '');
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState(false);

  const fromAcc = active.find((a) => a.id === from);
  const amountDec = parseMoneyInput(amount);
  const errors: Errors = {};
  if (!from) errors.from = 'Аль данснаас шилжүүлэхийг сонгоно уу';
  if (!to) errors.to = 'Аль данс руу шилжүүлэхийг сонгоно уу';
  else if (to === from) errors.to = 'Ижил данс руу шилжүүлэх боломжгүй';
  if (!isValidIsoDate(date)) errors.date = 'Огноо буруу байна';
  if (!amountDec.gt(0)) errors.amount = 'Дүн 0-ээс их байна';
  if (!description.trim()) errors.description = 'Гүйлгээний утга оруулна уу';
  const hasErrors = Object.keys(errors).length > 0;
  const overBalance = fromAcc && amountDec.gt(0) && amountDec.gt(new Decimal(fromAcc.balance));

  const submit = async () => {
    setTouched(true);
    if (hasErrors) return;
    const parsed = TransferInput.safeParse({
      fromCashBankAccountId: from,
      toCashBankAccountId: to,
      date,
      amount: amountDec.toFixed(2),
      description: description.trim(),
    });
    if (!parsed.success) return;
    try {
      const entry = await transfer.mutateAsync(parsed.data);
      toast.success(`Шилжүүлэг хийгдлээ: ${entry.number ?? ''}`);
      onClose();
    } catch {
      /* transfer.error */
    }
  };

  const option = (a: CashBankAccount) => (
    <option key={a.id} value={a.id}>
      {cashAccountLabel(a)} — {formatMoney(a.balance)}
    </option>
  );
  const err = (k: keyof Errors) => (touched ? errors[k] : undefined);

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <Field label="Хаанаас" htmlFor="tr-from" required error={err('from')}>
          <Select id="tr-from" value={from} onChange={(e) => setFrom(e.target.value)} invalid={!!err('from')}>
            <option value="">— Сонгох —</option>
            {active.map(option)}
          </Select>
        </Field>
        <Button
          className="mb-0.5"
          variant="ghost"
          aria-label="Солих"
          title="Солих"
          icon={<ArrowLeftRight className="size-4" />}
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
        />
        <Field label="Хаашаа" htmlFor="tr-to" required error={err('to')}>
          <Select id="tr-to" value={to} onChange={(e) => setTo(e.target.value)} invalid={!!err('to')}>
            <option value="">— Сонгох —</option>
            {active.filter((a) => a.id !== from).map(option)}
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Огноо" htmlFor="tr-date" required error={err('date')}>
          <Input id="tr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} invalid={!!err('date')} />
        </Field>
        <Field
          label="Дүн"
          htmlFor="tr-amount"
          required
          error={err('amount')}
          hint={overBalance ? `Өнөөдрийн үлдэгдэл ${formatMoney(fromAcc.balance)}-аас их байна` : undefined}
        >
          <MoneyInput
            id="tr-amount"
            value={amount}
            onValueChange={setAmount}
            placeholder="0.00"
            className={moneyFieldClass(!!err('amount'))}
            invalid={!!err('amount')}
          />
        </Field>
      </div>
      <Field label="Гүйлгээний утга" htmlFor="tr-desc" required error={err('description')}>
        <Input
          id="tr-desc"
          value={description}
          maxLength={500}
          placeholder="Жишээ: Кассын мөнгийг банкинд тушаасан"
          onChange={(e) => setDescription(e.target.value)}
          invalid={!!err('description')}
        />
      </Field>
      <ErrorAlert error={transfer.error} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button onClick={onClose} disabled={transfer.isPending}>
          Болих
        </Button>
        <Button type="submit" variant="primary" icon={<ArrowLeftRight className="size-4" />} loading={transfer.isPending}>
          Шилжүүлэх
        </Button>
      </div>
    </form>
  );
}
