// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Sources } from '../src/client/pages/Sources.tsx';
import { sampleDashboard, sampleDetail } from './client-fixture.ts';
import type { SourceRecord } from '../src/shared/contracts.ts';
import { applySource, getCorrectionHistory, getSaleDetail, getSource, getSourceChecks, getSources, reconcileSource, OperationOutcomeUnknown } from '../src/client/data/client.ts';

vi.mock('../src/client/data/client.ts', async original => ({ ...await original<typeof import('../src/client/data/client.ts')>(),
  applySource: vi.fn(), getCorrectionHistory: vi.fn(), getSaleDetail: vi.fn(), getSource: vi.fn(), getSourceChecks: vi.fn(), getSources: vi.fn(), reconcileSource: vi.fn() }));

const record: SourceRecord = { id: 1, version: 1, marketplace: 'Ozon', account: 'test', externalId: '123', date: '2026-12-05',
  status: 'unlinked', saleId: null, expectedRevenue: null, expectedExpenses: null, actualRevenue: null, actualExpenses: null };
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  vi.mocked(getSources).mockResolvedValue({ items: [record], total: 1 });
  vi.mocked(getSourceChecks).mockResolvedValue([]);
  vi.mocked(getSource).mockResolvedValue({ record, payload: '{"amount":"3000"}', sale: { productId: 1, date: '2026-12-05', quantity: 1, revenue: 150000 } });
  vi.mocked(getSaleDetail).mockResolvedValue(sampleDetail(1));
  vi.mocked(getCorrectionHistory).mockResolvedValue([]);
  vi.mocked(applySource).mockResolvedValue({ id: 1 });
  vi.mocked(reconcileSource).mockResolvedValue({ id: 1 });
});
afterEach(cleanup);

test('links a source to an existing sale and displays report checks', async () => {
  vi.mocked(getSourceChecks).mockResolvedValue([{ id: 1, marketplace: 'Wildberries', account: 'test', reportId: '123',
    currency: 'RUB', expected: '{}', actual: '{}', matches: false, occurredAt: '2026-12-05' }]);
  const user = userEvent.setup(); render(<Sources products={sampleDashboard.byProduct} onOperationSaved={vi.fn()}/>);
  expect(await screen.findByText('Расхождение')).toBeTruthy();
  await user.click(await screen.findByRole('button', { name: 'Открыть' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('ID продажи'), { target: { value: '1' } });
  fireEvent.change(within(dialog).getByLabelText('Контрольная выручка, ₽'), { target: { value: '3000' } });
  fireEvent.change(within(dialog).getByLabelText('Контрольные расходы, ₽'), { target: { value: '550' } });
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить сверку' }));
  await waitFor(() => expect(reconcileSource).toHaveBeenCalledWith(1, { version: 1, saleId: 1, revenue: 300000, expenses: 55000 }, expect.any(String)));
});

test('posts a reviewed source through the sale form', async () => {
  const saved = vi.fn().mockResolvedValue(undefined); const user = userEvent.setup();
  render(<Sources products={sampleDashboard.byProduct} onOperationSaved={saved}/>);
  await user.click(await screen.findByRole('button', { name: 'Открыть' }));
  await user.click(await screen.findByRole('button', { name: 'Создать продажу из источника' }));
  const dialog = await screen.findByRole('dialog');
  for (const [label, value] of [['Цена за единицу, ₽', '1500'], ['Комиссия, ₽', '300'], ['Логистика, ₽', '100'], ['Реклама, ₽', '150'],
    ['Контрольная выручка, ₽', '1500'], ['Контрольные расходы, ₽', '550']]) {
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  }
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить операцию' }));
  await waitFor(() => expect(applySource).toHaveBeenCalledWith(1, expect.objectContaining({ version: 1, saleId: null,
    revenue: 150000, expenses: 55000, sale: expect.objectContaining({ marketplace: 'Ozon', quantity: 1 }) }), expect.any(String)));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('2026-12-05'));
});

test('reviews a changed source and prevents posting missing records', async () => {
  const changed: SourceRecord = { ...record, status: 'changed', saleId: 1, expectedRevenue: 300000, expectedExpenses: 55000,
    actualRevenue: 300000, actualExpenses: 55000 };
  vi.mocked(getSources).mockResolvedValue({ items: [changed], total: 1 });
  vi.mocked(getSource).mockResolvedValueOnce({ record: changed, payload: '{}', sale: { productId: 1, date: '2026-12-05', quantity: 1, revenue: 150000 } })
    .mockResolvedValueOnce({ record: { ...changed, status: 'missing' }, payload: '{}', sale: { productId: 1, date: '2026-12-05', quantity: 1, revenue: 150000 } });
  const user = userEvent.setup(); render(<Sources products={sampleDashboard.byProduct} onOperationSaved={vi.fn()}/>);
  await user.click(await screen.findByRole('button', { name: 'Открыть' }));
  await user.click(await screen.findByRole('button', { name: 'Исправить связанную продажу' }));
  expect(await screen.findByText('Корректировок пока нет.')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Закрыть' }));
  await user.click(await screen.findByRole('button', { name: 'Открыть' }));
  expect(await screen.findByText('Ozon · Нет в выгрузке')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Исправить связанную продажу' })).toBeNull();
});

test('retries uncertain source reconciliation with the same request', async () => {
  vi.mocked(reconcileSource).mockRejectedValueOnce(new OperationOutcomeUnknown('Нет ответа')).mockResolvedValueOnce({ id: 2 });
  const user = userEvent.setup(); render(<Sources products={sampleDashboard.byProduct} onOperationSaved={vi.fn()}/>);
  await user.click(await screen.findByRole('button', { name: 'Открыть' }));
  const dialog = await screen.findByRole('dialog');
  for (const [label, value] of [['ID продажи', '1'], ['Контрольная выручка, ₽', '3000'], ['Контрольные расходы, ₽', '550']])
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить сверку' }));
  expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', 'Нет ответа');
  await user.click(within(dialog).getByRole('button', { name: 'Повторить проверку' }));
  await waitFor(() => expect(reconcileSource).toHaveBeenCalledTimes(2));
  expect(vi.mocked(reconcileSource).mock.calls[0]).toEqual(vi.mocked(reconcileSource).mock.calls[1]);
});
