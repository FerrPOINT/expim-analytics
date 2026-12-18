// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { App } from '../src/client/App.tsx';
import { dateLabel, localToday, money, percent } from '../src/client/components/ui.tsx';
import { sampleDashboard, sampleDetail, sampleInventory, sampleReceipts } from './client-fixture.ts';
import { correctOperation, createOperation, createProduct, createReturn, getCorrectionHistory, getDashboard, getInventory, getReceipts, getReturns, getSaleDetail, getSales, OperationOutcomeUnknown } from '../src/client/data/client.ts';

vi.mock('../src/client/data/client.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/client/data/client.ts')>(),
  getDashboard: vi.fn(), createOperation: vi.fn(), createProduct: vi.fn(), getInventory: vi.fn(),
  getReceipts: vi.fn(), getReturns: vi.fn(), getSaleDetail: vi.fn(), getSales: vi.fn(),
  correctOperation: vi.fn(), createReturn: vi.fn(), getCorrectionHistory: vi.fn()
}));

function report(from?: string, to?: string) {
  const data = structuredClone(sampleDashboard);
  if (from && to) {
    const zero = { revenue: 0, cogs: 0, expenses: 0, profit: 0, margin: null, quantity: 0 };
    data.totals = zero;
    data.byProduct = data.byProduct.map(p => ({ ...p, ...zero }));
    data.byMarketplace = data.byMarketplace.map(p => ({ name: p.name, ...zero }));
    data.recentSales = []; data.stockValue = 0; data.expenseCategories = [];
  }
  return data;
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  // jsdom does not implement the native dialog methods.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  vi.mocked(getDashboard).mockReset();
  vi.mocked(createOperation).mockReset();
  vi.mocked(createProduct).mockReset();
  vi.mocked(getDashboard).mockResolvedValue(report());
  vi.mocked(getSales).mockResolvedValue({ items: sampleDashboard.recentSales, total: 3 });
  vi.mocked(getReceipts).mockResolvedValue({ items: sampleReceipts, total: 3 });
  vi.mocked(getReturns).mockResolvedValue({ items: [], total: 0 });
  vi.mocked(getCorrectionHistory).mockResolvedValue([]);
  vi.mocked(getInventory).mockResolvedValue(sampleInventory);
  vi.mocked(getSaleDetail).mockImplementation(async id => sampleDetail(id));
});
afterEach(cleanup);

test('opens a sale correction with the original values and submits it', async () => {
  vi.mocked(correctOperation).mockResolvedValue({ id: 1 });
  const user = userEvent.setup(); render(<App/>);
  const details = await screen.findAllByRole('button', { name: 'Детали' });
  await user.click(details[0]);
  await user.click(await screen.findByRole('button', { name: 'Корректировать продажу' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByLabelText('Количество')).toBeTruthy();
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить операцию' }));
  await waitFor(() => expect(correctOperation).toHaveBeenCalledWith('sale', expect.any(Number),
    expect.objectContaining({ marketplace: expect.any(String), quantity: expect.any(Number) }), expect.any(String), expect.any(Boolean)));
});

test('creates a return from sale details', async () => {
  vi.mocked(createReturn).mockResolvedValue({ id: 1 });
  const user = userEvent.setup(); render(<App/>);
  await user.click((await screen.findAllByRole('button', { name: 'Детали' }))[0]);
  await user.click(await screen.findByRole('button', { name: 'Оформить возврат' }));
  await user.click(screen.getByRole('button', { name: 'Сохранить возврат' }));
  await waitFor(() => expect(createReturn).toHaveBeenCalledWith(expect.objectContaining({ saleId: expect.any(Number), quantity: 1 }), expect.any(String), expect.any(Boolean)));
});

describe('analytics interface', () => {
  test('confirms period closure with the correct message', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ id: 1 }) });
    vi.stubGlobal('fetch', fetcher);
    try {
      const user = userEvent.setup();
      render(<App/>);
      await screen.findByText('1 610 ₽');
      await user.click(screen.getByRole('button', { name: 'Закрыть период' }));
      await user.type(screen.getByLabelText('Закрыть по дату'), '2026-12-06');
      await user.click(screen.getByRole('button', { name: 'Подтвердить закрытие' }));
      await screen.findByText('Период закрыт.');
      expect(fetcher.mock.calls[0][0]).toBe('/api/period-closures');
    } finally { localStorage.clear(); vi.unstubAllGlobals(); }
  });

  test('opens catalog and closure and drills down from expense categories', async () => {
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Каталог' }));
    await screen.findByRole('heading', { name: 'Каталог товаров' });
    await user.click(screen.getByRole('button', { name: 'Закрыть' }));
    await user.click(screen.getByRole('button', { name: 'Закрыть период' }));
    await screen.findByRole('heading', { name: 'Закрыть период' });
    await user.click(screen.getByRole('button', { name: 'Закрыть' }));
    await user.click(screen.getByRole('button', { name: 'Комиссия' }));
    await waitFor(() => expect(getSales).toHaveBeenLastCalledWith(expect.anything(), 0, expect.any(AbortSignal),
      { expenseCategory: 'commission' }));
    expect(window.location.hash).toContain('expenseCategory=commission');
  });

  test('requires confirmation before discarding an unconfirmed request', async () => {
    localStorage.setItem('expim.pending-write', JSON.stringify({
      path: '/api/sales', input: { productId: 1 }, key: 'key', demo: false
    }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      const user = userEvent.setup();
      render(<App/>);
      await screen.findByText('1 610 ₽');
      const discard = screen.getByRole('button', { name: 'Удалить сохранённый запрос' });
      await user.click(discard);
      expect(localStorage.getItem('expim.pending-write')).not.toBeNull();
      await user.click(discard);
      expect(localStorage.getItem('expim.pending-write')).toBeNull();
    } finally { confirm.mockRestore(); localStorage.clear(); }
  });

  test('recovers a stored write before allowing new operations', async () => {
    localStorage.setItem('expim.pending-write', JSON.stringify({
      path: '/api/receipts', input: { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100 },
      key: 'original-key', demo: false
    }));
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ id: 8 }) });
    vi.stubGlobal('fetch', fetcher);
    try {
      const user = userEvent.setup();
      render(<App/>);
      await screen.findByText('1 610 ₽');
      expect(screen.getByRole('button', { name: 'Добавить операцию' })).toHaveProperty('disabled', true);
      await user.click(screen.getByRole('button', { name: 'Проверить запрос' }));
      await screen.findByText('Результат запроса подтверждён.');
      expect(localStorage.getItem('expim.pending-write')).toBeNull();
      expect(fetcher.mock.calls[0][1].headers['Idempotency-Key']).toBe('original-key');
    } finally { localStorage.clear(); vi.unstubAllGlobals(); }
  });

  test('starts a new demo only after explicit confirmation', async () => {
    vi.mocked(getDashboard).mockResolvedValue({ ...report(), dataMode: 'demo' });
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ status: 'ok' }) });
    vi.stubGlobal('fetch', fetcher);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      const user = userEvent.setup();
      render(<App/>);
      const reset = await screen.findByRole('button', { name: 'Начать новое демо' });
      await user.click(reset);
      expect(fetcher).not.toHaveBeenCalled();
      await user.click(reset);
      await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/demo/reset', expect.objectContaining({ method: 'POST' })));
    } finally { confirm.mockRestore(); vi.unstubAllGlobals(); }
  });

  test('returns to the overview from the brand link while preserving the report period', async () => {
    window.history.replaceState(null, '', '/?from=2026-12-01&to=2026-12-07#inventory');
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByRole('heading', { name: 'Товарные остатки' });
    const brand = screen.getByRole('link', { name: 'EXPIM — перейти к обзору' });
    expect(brand.getAttribute('href')).toBe('#overview');
    await user.click(brand);
    await screen.findByRole('heading', { name: 'Управленческий обзор' });
    expect(window.location.hash).toBe('#overview');
    expect(window.location.search).toBe('?from=2026-12-01&to=2026-12-07');
  });
  test('starts with an empty local catalog and accepts a real product', async () => {
    const empty = report();
    empty.dataMode = 'local'; empty.byProduct = []; empty.byMarketplace = [];
    vi.mocked(getDashboard).mockResolvedValueOnce(empty).mockResolvedValue(report());
    vi.mocked(createProduct).mockResolvedValue({ id: 1 });
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByText('Каталог пуст');
    expect(screen.getByRole('button', { name: 'Добавить операцию' }).hasAttribute('disabled')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Добавить первый товар' }));
    await user.type(screen.getByLabelText('Название'), 'Чайник');
    await user.type(screen.getByLabelText('Внутренний SKU'), 'SKU-42');
    await user.click(screen.getByRole('button', { name: 'Сохранить товар' }));
    await screen.findByText('Товар сохранён.');
    expect(createProduct).toHaveBeenCalledWith({ name: 'Чайник', sku: 'SKU-42' }, expect.any(String), false);
  });

  test('retries uncertain product writes with the same mappings and key', async () => {
    const user = userEvent.setup();
    vi.mocked(createProduct).mockRejectedValueOnce(new OperationOutcomeUnknown('Нет ответа'))
      .mockRejectedValueOnce(new Error('Ошибка сервера')).mockResolvedValueOnce({ id: 3 });
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Добавить товар' }));
    await user.type(screen.getByLabelText('Название'), 'Чашка');
    await user.type(screen.getByLabelText('Внутренний SKU'), 'C-1');
    await user.type(screen.getByLabelText('ID на Ozon (необязательно)'), 'oz-1');
    await user.type(screen.getByLabelText('ID на Wildberries (необязательно)'), 'wb-1');
    await user.click(screen.getByRole('button', { name: 'Сохранить товар' }));
    await screen.findByText('Нет ответа');
    await user.click(screen.getByRole('button', { name: 'Повторить проверку' }));
    await screen.findByText('Ошибка сервера');
    await user.click(screen.getByRole('button', { name: 'Повторить проверку' }));
    await screen.findByText('Товар сохранён.');
    const calls = vi.mocked(createProduct).mock.calls;
    expect(calls[0][0]).toEqual({ name: 'Чашка', sku: 'C-1', ozonId: 'oz-1', wildberriesId: 'wb-1' });
    expect(calls[1]).toEqual(calls[0]); expect(calls[2]).toEqual(calls[0]);
  });

  test('allows correcting a rejected product submission', async () => {
    const user = userEvent.setup();
    vi.mocked(createProduct).mockRejectedValueOnce(new Error('SKU занят')).mockResolvedValueOnce({ id: 3 });
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Добавить товар' }));
    await user.type(screen.getByLabelText('Название'), 'Чашка');
    await user.type(screen.getByLabelText('Внутренний SKU'), 'C-1');
    await user.click(screen.getByRole('button', { name: 'Сохранить товар' }));
    await screen.findByText('SKU занят');
    await user.type(screen.getByLabelText('Внутренний SKU'), '2');
    await user.click(screen.getByRole('button', { name: 'Сохранить товар' }));
    await screen.findByText('Товар сохранён.');
    expect(vi.mocked(createProduct).mock.calls[1][0].sku).toBe('C-12');
  });
  test('formats money, margin and dates', () => {
    expect(money(125050)).toContain('1 250,50');
    expect(money(-100)).toContain('-1');
    expect(percent(null)).toBe('—');
    expect(percent(23.333)).toBe('23,3%');
    expect(dateLabel('2026-12-05')).toBe('05.12.2026');
  });

  test('shows totals, sale allocations, journal and inventory', async () => {
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByText('1 610 ₽');
    expect(screen.getByText('6 900 ₽')).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Детали' })[2]);
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByText('Себестоимость FIFO');
    expect(within(dialog).getByText('Себестоимость FIFO')).toBeTruthy();
    expect(within(dialog).getByText(/Партия №1/)).toBeTruthy();
    expect(within(dialog).getByText(/Партия №2/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Закрыть' }));
    await user.click(screen.getByRole('button', { name: 'Все операции' }));
    expect(screen.getByRole('heading', { name: 'Журнал операций' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Поступления' })).toBeTruthy();
    await screen.findByText('Цена закупки');
    await user.click(screen.getByRole('link', { name: 'Остатки' }));
    expect(screen.getByRole('heading', { name: /Остатки на/ })).toBeTruthy();
    expect(await screen.findByText('№3')).toBeTruthy();
  });

  test('validates period and displays empty results', async () => {
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByText('1 610 ₽');
    fireEvent.change(screen.getByLabelText('С', { exact: true }), { target: { value: '2027-01-01' } });
    await user.click(screen.getByRole('button', { name: 'Применить' }));
    expect(screen.getByRole('alert').textContent).toContain('Начало периода позже окончания');
    fireEvent.change(screen.getByLabelText('По', { exact: true }), { target: { value: '2027-01-31' } });
    vi.mocked(getDashboard).mockResolvedValue(report('2027-01-01', '2027-01-31'));
    vi.mocked(getReceipts).mockResolvedValue({ items: [], total: 0 });
    vi.mocked(getSales).mockResolvedValue({ items: [], total: 0 });
    await user.click(screen.getByRole('button', { name: 'Применить' }));
    await screen.findByText('Продаж за выбранный период нет.');
    expect(getDashboard).toHaveBeenLastCalledWith({ from: '2027-01-01', to: '2027-01-31' });
    await user.click(screen.getByRole('link', { name: 'Операции' }));
    expect(await screen.findByText('Поступлений за выбранный период нет.')).toBeTruthy();
  });

  test('shows loading and handles initial failure and retry', async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(getDashboard).mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    const user = userEvent.setup();
    render(<App/>);
    expect(screen.getByText('Загрузка отчёта…')).toBeTruthy();
    reject(new Error('Нет соединения'));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Нет соединения');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText('1 610 ₽');
  });

  test('creates a receipt and refreshes the report', async () => {
    const user = userEvent.setup();
    vi.mocked(createOperation).mockResolvedValue({ id: 4 });
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Добавить операцию' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Цена за единицу, ₽'), '900');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить операцию' }));
    await screen.findByText('Операция сохранена. Показатели пересчитаны.');
    expect(createOperation).toHaveBeenCalledWith('receipt', {
      productId: 1, date: localToday(), quantity: 1, unitAmount: 90000
    }, expect.any(String), false);
    expect(getDashboard).toHaveBeenCalledTimes(2);
  });

  test('keeps sale form open on conflict and allows closing', async () => {
    const user = userEvent.setup();
    vi.mocked(createOperation).mockRejectedValue(new Error('Недостаточный остаток'));
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Добавить операцию' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: 'Тип операции' }));
    await user.click(within(dialog).getByRole('option', { name: 'Продажа' }));
    await user.click(within(dialog).getByRole('combobox', { name: 'Маркетплейс' }));
    await user.click(within(dialog).getByRole('option', { name: 'Wildberries' }));
    await user.type(within(dialog).getByLabelText('Цена за единицу, ₽'), '1500');
    for (const label of ['Комиссия, ₽', 'Логистика, ₽', 'Реклама, ₽'])
      await user.type(within(dialog).getByLabelText(label), '0');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить операцию' }));
    await within(dialog).findByRole('alert');
    expect(createOperation).toHaveBeenCalledWith('sale', expect.objectContaining({
      marketplace: 'Wildberries', unitAmount: 150000, commission: 0, logistics: 0, advertising: 0
    }), expect.any(String), false);
    await user.click(within(dialog).getByRole('button', { name: 'Закрыть' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('retries an uncertain write with the original key and unchanged data', async () => {
    const user = userEvent.setup();
    vi.mocked(createOperation).mockRejectedValueOnce(new OperationOutcomeUnknown('Ответ сервера не получен'))
      .mockResolvedValueOnce({ id: 4 });
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Добавить операцию' }));
    await user.type(screen.getByLabelText('Цена за единицу, ₽'), '900');
    await user.click(screen.getByRole('button', { name: 'Сохранить операцию' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Цена за единицу, ₽').matches(':disabled')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Повторить проверку' }));
    await screen.findByText('Операция сохранена. Показатели пересчитаны.');
    expect(vi.mocked(createOperation).mock.calls[1]).toEqual(vi.mocked(createOperation).mock.calls[0]);
  });

  test('renders losses and empty inventory', async () => {
    const data = report('0001-01-01', '0001-01-02');
    data.totals.profit = -10000;
    data.byProduct[0].profit = -10000;
    data.byProduct[0].quantity = 1;
    vi.mocked(getDashboard).mockResolvedValue(data);
    vi.mocked(getInventory).mockResolvedValue({ stock: [], lots: [], total: 0 });
    const user = userEvent.setup();
    render(<App/>);
    expect(await screen.findAllByText(/-100 ₽/)).toHaveLength(2);
    await user.click(screen.getByRole('link', { name: 'Остатки' }));
    expect(await screen.findByText('На выбранную дату остатков нет.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Загрузка отчёта…')).toBeNull());
  });

  test('reports a saved operation accurately when refresh fails and retries', async () => {
    const user = userEvent.setup();
    vi.mocked(createOperation).mockResolvedValue({ id: 4 });
    vi.mocked(getDashboard).mockResolvedValueOnce(report()).mockRejectedValueOnce(new Error('Сеть недоступна'));
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Добавить операцию' }));
    await user.type(screen.getByLabelText('Цена за единицу, ₽'), '900');
    await user.click(screen.getByRole('button', { name: 'Сохранить операцию' }));
    await screen.findByText('Операция сохранена. Не удалось обновить отчёт.');
    expect(screen.getByRole('alert').textContent).toContain('Сеть недоступна');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(createOperation).toHaveBeenCalledTimes(1);
  });

  test('ignores a stale response and handles non-Error failures', async () => {
    let finish!: (value: ReturnType<typeof report>) => void;
    vi.mocked(getDashboard).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(report());
    render(<StrictMode><App/></StrictMode>);
    await screen.findByText('1 610 ₽');
    const stale = report();
    stale.totals.profit = 99999;
    await act(async () => finish(stale));
    expect(screen.queryByText('999,99 ₽')).toBeNull();
    cleanup();
    vi.mocked(getDashboard).mockRejectedValueOnce('offline');
    render(<App/>);
    await screen.findByText('Не удалось загрузить отчёт');
  });

  test('pages journals independently and retries a failed detail request', async () => {
    const user = userEvent.setup();
    vi.mocked(getSales).mockResolvedValue({ items: [sampleDashboard.recentSales[0]], total: 51 });
    vi.mocked(getSaleDetail).mockRejectedValueOnce(new Error('Ошибка детализации'));
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('link', { name: 'Операции' }));
    await screen.findByText('1–50 из 51');
    await user.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => expect(getSales).toHaveBeenLastCalledWith(
      { from: '2026-12-01', to: '2026-12-07' }, 50, expect.any(AbortSignal), {}
    ));
    await screen.findByText('51–51 из 51');
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    await screen.findByText('1–50 из 51');
    await user.click(screen.getByRole('button', { name: 'Детали' }));
    await screen.findByText('Ошибка детализации');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText('Себестоимость FIFO');
  });

  test('retries inventory independently of the overview', async () => {
    const user = userEvent.setup();
    vi.mocked(getInventory).mockRejectedValueOnce('offline');
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('link', { name: 'Остатки' }));
    await screen.findByText('Не удалось загрузить данные');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText('№3');
  });

  test('drills from product and marketplace results into filtered sales', async () => {
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByText('1 610 ₽');
    await user.click(screen.getByRole('button', { name: 'Товар А' }));
    await waitFor(() => expect(getSales).toHaveBeenLastCalledWith(
      { from: '2026-12-01', to: '2026-12-07' }, 0, expect.any(AbortSignal), { productId: 1 }
    ));
    await user.click(screen.getByRole('combobox', { name: 'Площадка' }));
    await user.click(screen.getByRole('option', { name: 'Ozon' }));
    await waitFor(() => expect(getSales).toHaveBeenLastCalledWith(
      expect.any(Object), 0, expect.any(AbortSignal), { productId: 1, marketplace: 'Ozon' }
    ));
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    await user.click(screen.getByRole('link', { name: 'Обзор' }));
    await user.click(screen.getByRole('button', { name: 'Wildberries' }));
    await waitFor(() => expect(getSales).toHaveBeenLastCalledWith(
      expect.any(Object), 0, expect.any(AbortSignal), { marketplace: 'Wildberries' }
    ));
  });

  test('restores a linked filter and distinguishes no matches from an empty period', async () => {
    window.history.replaceState(null, '', '/#operations?productId=1&marketplace=Ozon');
    vi.mocked(getSales).mockResolvedValue({ items: [], total: 0 });
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByText('По выбранным фильтрам продаж нет.');
    expect(screen.getByRole('combobox', { name: 'Товар' }).textContent).toContain('Товар А · A');
    expect(screen.getByRole('link', { name: 'Операции' }).getAttribute('aria-current')).toBe('page');
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    await screen.findByText('Продаж за выбранный период нет.');
    expect(window.location.hash).toBe('#operations');
    act(() => {
      window.history.replaceState(null, '', '/#inventory');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await screen.findByRole('heading', { name: 'Товарные остатки' });
  });

  test('restores the report period from the URL and follows history changes', async () => {
    window.history.replaceState(null, '', '/?from=2026-11-01&to=2026-11-30#inventory');
    const user = userEvent.setup();
    render(<App/>);
    await screen.findByRole('heading', { name: 'Товарные остатки' });
    await waitFor(() => expect(getDashboard).toHaveBeenCalledWith({ from: '2026-11-01', to: '2026-11-30' }));
    fireEvent.change(screen.getByLabelText('На дату'), { target: { value: '2026-12-10' } });
    await user.click(screen.getByRole('button', { name: 'Применить' }));
    await waitFor(() => expect(window.location.search).toContain('to=2026-12-10'));
    act(() => {
      window.history.replaceState(null, '', '/?from=2026-11-01&to=2026-11-30#inventory');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(getDashboard).toHaveBeenLastCalledWith({ from: '2026-11-01', to: '2026-11-30' }));
    await waitFor(() => expect((screen.getByLabelText('На дату') as HTMLInputElement).value).toBe('2026-11-30'));
  });
});
