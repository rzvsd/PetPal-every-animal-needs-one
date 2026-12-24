import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import DialogLayer from './DialogLayer';

vi.mock('./Motion', () => ({ motionSpring: { duration: 0.2 }, useReducedPetMotion: () => false }));

test('a dialog reopened while it is still closing takes focus back, so Escape works', () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const onClose = vi.fn();
  const show = open => act(() => root.render(<DialogLayer open={open} onClose={onClose} sheet label="Animals"><button type="button">Luna</button></DialogLayer>));

  show(true);
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.contains(document.activeElement)).toBe(true);

  show(false);
  expect(dialog.hasAttribute('inert')).toBe(true);
  // jsdom keeps focus in an inert element; browsers take it out.
  document.activeElement.blur();

  show(true);
  expect(document.querySelector('[role="dialog"]')).toBe(dialog);
  expect(dialog.hasAttribute('inert')).toBe(false);
  expect(dialog.contains(document.activeElement)).toBe(true);
  act(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(onClose).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
