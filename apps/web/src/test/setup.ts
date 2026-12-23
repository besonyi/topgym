import '@testing-library/jest-dom/vitest';
import i18n from '../i18n';

// A missing text fails the test that would have shown it.
i18n.options.saveMissing = true;
i18n.on('missingKey', (_languages, _namespace, key) => {
  throw new Error(`Missing text: ${key}`);
});

// jsdom has the dialog element, but not its methods.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
// Nor does it lay anything out, so nothing ever changes its size.
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
// What is loaded on scrolling has a button, too.
window.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;
window.scrollTo = () => {};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});
