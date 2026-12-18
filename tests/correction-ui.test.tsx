// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ReturnForm } from '../src/client/components/ReturnForm.tsx';
import { OperationForm } from '../src/client/components/OperationForm.tsx';
import { createReturn, correctOperation, getCorrectionHistory, OperationOutcomeUnknown } from '../src/client/data/client.ts';
import { sampleDashboard } from './client-fixture.ts';

vi.mock('../src/client/data/client.ts', async original => ({ ...await original<typeof import('../src/client/data/client.ts')>(),
  createReturn: vi.fn(), correctOperation: vi.fn(), getCorrectionHistory: vi.fn() }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  vi.mocked(getCorrectionHistory).mockResolvedValue([]);
});
afterEach(cleanup);

test('return retries an uncertain result with the same key and values', async () => {
  vi.mocked(createReturn).mockRejectedValueOnce(new OperationOutcomeUnknown('Нет ответа')).mockResolvedValueOnce({ id: 2 });
  const saved = vi.fn().mockResolvedValue(undefined); const close = vi.fn(); const user = userEvent.setup();
  render(<ReturnForm sale={sampleDashboard.recentSales[0]} demo onClose={close} onSaved={saved}/>);
  fireEvent.change(screen.getByLabelText('Дата возврата'), { target: { value: '2026-12-09' } });
  await user.click(screen.getByRole('button', { name: 'Сохранить возврат' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Нет ответа');
  await user.click(screen.getByRole('button', { name: 'Повторить проверку' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(vi.mocked(createReturn).mock.calls[0]).toEqual(vi.mocked(createReturn).mock.calls[1]);
  expect(saved).toHaveBeenCalledWith('2026-12-09');
});

test('correction displays history and permits editing after a rejected request', async () => {
  vi.mocked(getCorrectionHistory).mockResolvedValue([{ id: 1, occurred_at: '2026-12-09', actor: 'operator',
    previous_data: JSON.stringify({ date: '2026-12-01', quantity: 1, unit_cost: 90000 }),
    next_data: JSON.stringify({ date: '2026-12-01', quantity: 1, unit_cost: 95000 }) }]);
  vi.mocked(correctOperation).mockRejectedValueOnce(new Error('Период закрыт')).mockResolvedValueOnce({ id: 1 });
  const close = vi.fn(); const user = userEvent.setup();
  render(<OperationForm products={sampleDashboard.byProduct} date="2026-12-01" onClose={close} onSaved={vi.fn().mockResolvedValue(undefined)}
    correction={{ id: 1, kind: 'receipt', input: { productId: 1, date: '2026-12-01', quantity: 1, unitAmount: 95000 } }}/>);
  expect(await screen.findByText('История корректировок')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Сохранить операцию' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Период закрыт');
  fireEvent.change(screen.getByLabelText('Цена за единицу, ₽'), { target: { value: '960' } });
  await user.click(screen.getByRole('button', { name: 'Сохранить операцию' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(correctOperation).toHaveBeenLastCalledWith('receipt', 1, expect.objectContaining({ unitAmount: 96000 }), expect.any(String), false);
});
