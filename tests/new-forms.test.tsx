// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Catalog } from '../src/client/components/Catalog.tsx';
import { PeriodClosure } from '../src/client/components/PeriodClosure.tsx';
import { closeAccountingPeriod, OperationOutcomeUnknown, saveMappings } from '../src/client/data/client.ts';
import { sampleDashboard } from './client-fixture.ts';

vi.mock('../src/client/data/client.ts', async original => ({
  ...await original<typeof import('../src/client/data/client.ts')>(),
  saveMappings: vi.fn(), closeAccountingPeriod: vi.fn()
}));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  vi.mocked(saveMappings).mockReset();
  vi.mocked(closeAccountingPeriod).mockReset();
});
afterEach(cleanup);

test('catalog shows mappings and retries an uncertain edit with the same key', async () => {
  const user = userEvent.setup();
  const saved = vi.fn().mockResolvedValue(undefined);
  vi.mocked(saveMappings).mockRejectedValueOnce(new OperationOutcomeUnknown('Нет ответа')).mockResolvedValueOnce({ id: 1 });
  render(<Catalog products={sampleDashboard.byProduct} demo={false} onClose={vi.fn()} onSaved={saved}/>);
  expect(screen.getByText('Ozon: OZ-A · Wildberries: WB-A')).toBeTruthy();
  await user.click(screen.getAllByRole('button', { name: 'Изменить' })[0]);
  const input = screen.getByLabelText('ID Ozon');
  await user.clear(input); await user.type(input, 'NEW');
  await user.click(screen.getByRole('button', { name: 'Сохранить привязки' }));
  await screen.findByRole('alert');
  expect(input).toHaveProperty('disabled', false);
  await user.click(screen.getByRole('button', { name: 'Повторить проверку' }));
  expect(vi.mocked(saveMappings).mock.calls[1]).toEqual(vi.mocked(saveMappings).mock.calls[0]);
  expect(saved).toHaveBeenCalledOnce();
});

test('closure handles validation errors and then confirms the selected date', async () => {
  const user = userEvent.setup();
  const saved = vi.fn().mockResolvedValue(undefined);
  const closed = vi.fn();
  vi.mocked(closeAccountingPeriod).mockRejectedValueOnce(new Error('Дата закрыта')).mockResolvedValueOnce({ id: 1 });
  render(<PeriodClosure demo={false} onClose={closed} onSaved={saved}/>);
  const date = screen.getByLabelText('Закрыть по дату');
  await user.type(date, '2026-12-06');
  await user.click(screen.getByRole('button', { name: 'Подтвердить закрытие' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Дата закрыта');
  await user.click(screen.getByRole('button', { name: 'Подтвердить закрытие' }));
  expect(vi.mocked(closeAccountingPeriod).mock.calls[1][0]).toBe('2026-12-06');
  expect(saved).toHaveBeenCalledOnce();
  expect(closed).toHaveBeenCalledOnce();
});

test('closure retries the same request after an unknown outcome', async () => {
  const user = userEvent.setup();
  vi.mocked(closeAccountingPeriod).mockRejectedValueOnce(new OperationOutcomeUnknown('Нет ответа')).mockResolvedValueOnce({ id: 2 });
  render(<PeriodClosure demo onClose={vi.fn()} onSaved={vi.fn().mockResolvedValue(undefined)}/>);
  await user.type(screen.getByLabelText('Закрыть по дату'), '2026-12-07');
  await user.click(screen.getByRole('button', { name: 'Подтвердить закрытие' }));
  await screen.findByRole('alert');
  await user.click(screen.getByRole('button', { name: 'Повторить проверку' }));
  expect(vi.mocked(closeAccountingPeriod).mock.calls[1]).toEqual(vi.mocked(closeAccountingPeriod).mock.calls[0]);
});

test('mapping conflict can be corrected and catalog can be closed', async () => {
  const user = userEvent.setup();
  const close = vi.fn();
  vi.mocked(saveMappings).mockRejectedValueOnce(new Error('ID занят')).mockResolvedValueOnce({ id: 2 });
  render(<Catalog products={sampleDashboard.byProduct} demo onClose={close} onSaved={vi.fn().mockResolvedValue(undefined)}/>);
  await user.click(screen.getAllByRole('button', { name: 'Изменить' })[1]);
  const dialog = screen.getByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить привязки' }));
  await screen.findByRole('alert');
  await user.clear(screen.getByLabelText('ID Wildberries'));
  await user.click(screen.getByRole('button', { name: 'Сохранить привязки' }));
  await user.click(screen.getByRole('button', { name: 'Закрыть' }));
  expect(close).toHaveBeenCalledOnce();
});
