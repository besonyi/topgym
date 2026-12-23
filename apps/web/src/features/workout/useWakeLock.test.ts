import { act, renderHook } from '@testing-library/react';
import { useWakeLock } from './useWakeLock';

const release = vi.fn(async () => {});
const settled = () => act(async () => {});
const stub = (request: () => Promise<unknown>) =>
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
afterEach(() => {
  Reflect.deleteProperty(navigator, 'wakeLock');
  release.mockClear();
});

describe('useWakeLock', () => {
  it('asks while the screen is open, again when the page becomes visible, and lets go after', async () => {
    const request = vi.fn(async () => ({ release }));
    stub(request);
    const { unmount } = renderHook(() => useWakeLock());
    await settled();
    expect(request).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await settled();
    expect(request).toHaveBeenCalledTimes(2);
    release.mockClear();
    unmount();
    await settled();
    expect(release).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('lets go of one that comes after the screen is gone', async () => {
    stub(async () => ({ release }));
    renderHook(() => useWakeLock()).unmount();
    await settled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('does without one where the phone refuses it or has none', async () => {
    stub(async () => {
      throw new DOMException('Low battery', 'NotAllowedError');
    });
    renderHook(() => useWakeLock());
    await settled();
    Reflect.deleteProperty(navigator, 'wakeLock');
    renderHook(() => useWakeLock());
    await settled();
  });
});
