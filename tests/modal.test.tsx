// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Modal } from '../src/client/components/ui.tsx';

HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
afterEach(cleanup);

test('dialog has a name and closes on cancel or backdrop interaction', () => {
  const close = vi.fn();
  render(<Modal title="Проверка" onClose={close}><p>Содержимое</p></Modal>);
  const dialog = screen.getByRole('dialog', { name: 'Проверка' });
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
    top: 10, bottom: 100, left: 10, right: 100, x: 10, y: 10, width: 90, height: 90, toJSON: () => ({})
  });
  fireEvent.click(screen.getByText('Содержимое'));
  fireEvent.click(dialog, { clientX: 50, clientY: 50 });
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(dialog, { clientX: 0, clientY: 50 });
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(close).toHaveBeenCalledTimes(2);
});
