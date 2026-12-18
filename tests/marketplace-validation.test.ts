import { expect, test, vi } from 'vitest';
import { fetchOzon, fetchWildberries } from '../src/server/marketplaces/clients.ts';
const json = (v: unknown) => new Response(JSON.stringify(v));
const wait = async () => {};
const ozon = (response: unknown) => fetchOzon('2026-12-01', '2026-12-01', { clientId: '1', apiKey: 'secret' },
  vi.fn<typeof fetch>().mockResolvedValue(json(response)), wait);
const wb = (pages: Response[]) => {
  const fetcher = vi.fn<typeof fetch>();
  for (const page of pages) fetcher.mockResolvedValueOnce(page);
  return fetchWildberries('2026-12-01', '2026-12-07', 'token', fetcher, wait);
};
const fields = ['deliveryService', 'paidStorage', 'paidAcceptance', 'penalty', 'deduction', 'additionalPayment',
  'cashbackAmount', 'cashbackDiscount', 'cashbackCommissionChange', 'forPay', 'retailAmount'];
const report = { reportId: 1, dateFrom: '2026-12-01', currency: 'RUB', reportType: 1, bankPaymentSum: '0',
  paymentSchedule: '0', ...Object.fromEntries(fields.map(f => [f + 'Sum', '0'])) };
const row = { reportId: 1, rrdId: 2, docTypeName: 'Продажа', ...Object.fromEntries(fields.map(f => [f, '0'])) };
const end = () => new Response(null, { status: 204 });

test('rejects invalid Ozon responses and incomplete ranges', async () => {
  await expect(ozon(null)).rejects.toThrow('Некорректный ответ');
  await expect(ozon({})).rejects.toThrow('отсутствует список');
  await expect(ozon({ accruals: [null] })).rejects.toThrow('Некорректный ответ');
  await expect(ozon({ accruals: [{ total_amount: { currency: 'USD' } }] })).rejects.toThrow('валюта RUB');
  await expect(ozon({ accruals: [{ total_amount: { currency: 'RUB' }, accrual_id: 0 }] })).rejects.toThrow('идентификатор');
  await expect(fetchOzon('2026-12-02', '2026-12-01', { clientId: '1', apiKey: 'x' })).rejects.toThrow('период');
  await expect(fetchOzon('2026-12-01', '2027-01-01', { clientId: '1', apiKey: 'x' })).rejects.toThrow('период');
});

test('rejects inconsistent WB pages and amounts before staging', async () => {
  await expect(wb([json([])])).rejects.toThrow('пустую страницу');
  await expect(wb([json([{ ...report, currency: '' }]), end()])).rejects.toThrow('не указал валюту');
  await expect(wb([json([{ ...report, currency: 'USD' }]), end()])).rejects.toThrow('валюта RUB');
  await expect(wb([json([{ ...report, forPaySum: '0.001' }]), end()])).rejects.toThrow('денежная сумма');
  await expect(wb([json([{ ...report, forPaySum: '999999999999999999999' }]), end()])).rejects.toThrow('диапазон');
  await expect(wb([json([report, report]), end(), end()])).rejects.toThrow('повторил отчёт');
  await expect(wb([json([report]), end(), json([])])).rejects.toThrow('пустую страницу');
  await expect(wb([json([report]), end(), json([{ ...row, reportId: 3 }])])).rejects.toThrow('другой отчёт');
  await expect(wb([json([report]), end(), json([row]), json([row])])).rejects.toThrow('курсор');
  const mismatch = await wb([json([report]), end(), json([{ ...row, forPay: '1.20' }]), end()]);
  expect(mismatch.checks[0]).toMatchObject({ matches: false, actual: { forPay: 120 } });
  await expect(fetchWildberries('2026-12-01', '2026-12-07', 'token',
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429, headers: { 'Retry-After': '60' } })), wait)).rejects.toThrow('60 сек.');
});
