// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GalleryState, GalleryTheme, HostToGallery } from '../../src/shared/galleryProtocol';

const post = vi.fn();
const send = (data: HostToGallery) => window.dispatchEvent(new MessageEvent('message', { data }));
const theme = (name: string, more: Partial<GalleryTheme> = {}): GalleryTheme => ({ name, author: 'someone', modes: ['dark', 'light'], community: true, installed: false, inUse: false, current: false, ...more });
const state = (more: Partial<GalleryState> = {}): GalleryState => ({
  lang: 'en',
  themes: [
    theme('Obsidian default', { id: 'obsidian', installed: true, origin: 'special', community: false }),
    theme('Monokai Syntax', { id: 'Monokai Syntax', installed: true, origin: 'bundled', current: true, inUse: true }),
    theme('Mine', { id: 'Mine', installed: true, origin: 'library', modes: ['dark'], size: 2048 }),
    theme('Paper', { modes: ['light'], repo: 'someone/paper', screenshot: 'https://raw.githubusercontent.com/someone/paper/HEAD/shot.png' }),
  ],
  catalog: { count: 2, fetchedAt: 1, loading: false },
  busy: {},
  checkingUpdates: false,
  libraryBytes: 2048,
  cacheBytes: 0,
  libraryDir: '/library/themes',
  ...more,
});
const cards = () => [...document.querySelectorAll('.card')].map((c) => c.getAttribute('aria-label'));
const button = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`)!;

describe('theme manager page', () => {
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage: post, getState: () => undefined, setState: () => undefined }));
    await import('../../src/gallery/main');
    expect(post).toHaveBeenCalledWith({ type: 'ready' });
  });
  beforeEach(() => {
    send({ type: 'tab', tab: 'installed' });
    send({ type: 'state', state: state() });
    button('mode all').click();
    post.mockClear();
  });

  it('shows built-in themes with a sample and others with their screenshot', () => {
    expect(cards()).toEqual(['Obsidian default', 'Monokai Syntax', 'Mine']);
    expect([...document.querySelectorAll('.shot')].map((s) => s.firstElementChild!.className)).toEqual(['sample is-obsidian', 'sample is-monokai', 'placeholder initial']);
    send({ type: 'tab', tab: 'community' });
    expect(cards()).toEqual(['Monokai Syntax', 'Mine', 'Paper']);
    expect(document.querySelector('.card:last-child img')!.getAttribute('src')).toContain('shot.png');
  });

  it('filters by mode and by name', () => {
    send({ type: 'tab', tab: 'community' });
    button('mode light').click();
    expect(cards()).toEqual(['Monokai Syntax', 'Paper']);
    expect(button('mode light').getAttribute('aria-pressed')).toBe('true');
    const search = button('search') as HTMLInputElement;
    search.value = 'pap';
    search.dispatchEvent(new Event('input'));
    expect(cards()).toEqual(['Paper']);
    search.value = '';
    search.dispatchEvent(new Event('input'));
  });

  it('asks the extension to do the work', () => {
    button('use Mine').click();
    expect(post).toHaveBeenLastCalledWith({ type: 'use', id: 'Mine' });
    button('remove Mine').click();
    expect(post).toHaveBeenLastCalledWith({ type: 'remove', id: 'Mine' });
    expect(button('use Monokai Syntax')).toBeNull();
    button('openFolder').click();
    expect(post).toHaveBeenLastCalledWith({ type: 'openFolder' });
  });

  it('keeps the focus when the page is drawn again', () => {
    button('use Mine').focus();
    send({ type: 'state', state: state({ busy: { Paper: 'installing' } }) });
    expect(document.activeElement).toBe(button('use Mine'));
  });

  it('tells a failed list from a search without results', () => {
    send({ type: 'tab', tab: 'community' });
    send({ type: 'state', state: state({ themes: [], catalog: { count: 0, fetchedAt: 0, loading: false, error: 'offline' } }) });
    expect(document.querySelector('.is-error')!.textContent).toContain('offline');
    expect(document.querySelector('.empty')).toBeNull();
    expect(button('refresh').textContent).toBe('Retry');
    send({ type: 'state', state: state({ themes: [] }) });
    expect(document.querySelector('.empty')!.textContent).toBe('No themes match.');
  });
});
