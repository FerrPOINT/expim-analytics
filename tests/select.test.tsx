// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Select } from '../src/client/components/Select.tsx';

const options = [
  { value: 'all', label: 'Все товары' },
  { value: 'a', label: 'Альфа' },
  { value: 'b', label: 'Бета' }
];
function Example() {
  const [value, setValue] = useState('all');
  return <><Select label="Товар" value={value} options={options} onChange={setValue}/><button>Далее</button></>;
}
afterEach(cleanup);

test('select supports keyboard navigation, typeahead and dismissal', async () => {
  const user = userEvent.setup();
  render(<Example/>);
  const trigger = screen.getByRole('combobox', { name: 'Товар' });
  await user.tab();
  expect(document.activeElement).toBe(trigger);
  await user.keyboard('{ArrowDown}{End}{Enter}');
  expect(trigger.textContent).toContain('Бета');
  expect(screen.queryByRole('listbox')).toBeNull();
  await user.keyboard('{Home}{ArrowDown}{Enter}');
  expect(trigger.textContent).toContain('Альфа');
  await user.keyboard('в');
  expect(screen.getByRole('option', { name: 'Все товары' })).toBeTruthy();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(trigger.textContent).toContain('Альфа');
  await user.keyboard('{ArrowUp}{Tab}');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Далее' }));
});

test('select supports pointer selection and closes on outside interaction', async () => {
  const user = userEvent.setup();
  render(<Example/>);
  const trigger = screen.getByRole('combobox');
  await user.click(trigger);
  await user.click(screen.getByRole('option', { name: 'Бета' }));
  expect(trigger.textContent).toContain('Бета');
  await user.click(trigger);
  await user.click(screen.getByRole('button', { name: 'Далее' }));
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('searches product names and SKUs and selects with the keyboard', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Select label="Товар" value="a" searchable onChange={onChange} options={[
    { value: 'a', label: 'Чашка · SKU-1' }, { value: 'b', label: 'Чашка · SKU-2' }
  ]}/>);
  const trigger = screen.getByRole('combobox', { name: 'Товар' });
  await user.click(trigger);
  const search = screen.getByRole('searchbox', { name: 'Поиск: Товар' });
  expect(document.activeElement).toBe(search);
  await user.type(search, 'SKU-2');
  expect(screen.getAllByRole('option')).toHaveLength(1);
  await user.keyboard('{Enter}');
  expect(onChange).toHaveBeenCalledWith('b');
  expect(document.activeElement).toBe(trigger);
  await user.click(trigger);
  await user.type(screen.getByRole('searchbox'), 'неизвестный');
  expect(screen.getByText('Ничего не найдено')).toBeTruthy();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('empty and disabled choices cannot be opened', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<><Select label="Пусто" value="" options={[]} onChange={onChange}/>
    <Select label="Недоступно" value="a" options={options} disabled onChange={onChange}/></>);
  expect(screen.getByRole('combobox', { name: 'Пусто' }).hasAttribute('disabled')).toBe(true);
  await user.click(screen.getByRole('combobox', { name: 'Недоступно' }));
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

test('opens above the field near the bottom of a dialog and dismisses outside', async () => {
  const user = userEvent.setup();
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const top = this.tagName === 'DIALOG' ? 100 : this.classList.contains('select-trigger') ? 700 : 120;
    return { top, bottom: top + 42, left: 0, right: 200, width: 200, height: 42, x: 0, y: top, toJSON: () => ({}) };
  });
  try {
    render(<dialog open><div className="modal-head">Заголовок</div><Example/></dialog>);
    const trigger = screen.getByRole('combobox');
    await user.click(trigger);
    expect(screen.getByRole('listbox').closest('.select-menu')?.classList.contains('above')).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.click(trigger);
    await user.click(trigger);
    expect(screen.queryByRole('listbox')).toBeNull();
  } finally { bounds.mockRestore(); }
});

test('supports space, bounded arrows, and unmatched or modified typing', async () => {
  const user = userEvent.setup();
  render(<Example/>);
  await user.tab();
  await user.keyboard(' {ArrowUp}{ArrowDown}{ArrowDown}{ArrowDown} ');
  expect(screen.getByRole('combobox').textContent).toContain('Бета');
  await user.keyboard('{End}{Escape}z{Control>}a{/Control}');
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('repositions an open menu when the viewport changes', async () => {
  const user = userEvent.setup();
  let top = 100;
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    top, bottom: top + 42, left: 0, right: 200, width: 200, height: 42, x: 0, y: top, toJSON: () => ({})
  }));
  try {
    render(<Example/>);
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByRole('listbox').closest('.select-menu')?.classList.contains('above')).toBe(false);
    top = window.innerHeight - 50;
    fireEvent(window, new Event('resize'));
    expect(screen.getByRole('listbox').closest('.select-menu')?.classList.contains('above')).toBe(true);
    await user.click(screen.getByRole('option', { name: 'Бета' }));
    expect(screen.getByRole('combobox').textContent).toContain('Бета');
  } finally { bounds.mockRestore(); }
});
