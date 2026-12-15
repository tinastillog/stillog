/* 主题：auto 跟随系统，light / dark 手动固定。 */

import { state, saveSettings } from './store.js';

const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function resolveTheme(mode) {
  if (mode === 'light' || mode === 'dark') return mode;
  return media && media.matches ? 'dark' : 'light';
}

export function applyTheme(mode) {
  const resolved = resolveTheme(mode);
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0f0f11' : '#fafafa');
  return resolved;
}

export async function setTheme(mode) {
  await saveSettings({ theme: mode });
  applyTheme(mode);
}

export function initTheme() {
  applyTheme(state.settings.theme || 'auto');
  if (media && media.addEventListener) {
    media.addEventListener('change', () => {
      if ((state.settings.theme || 'auto') === 'auto') applyTheme('auto');
    });
  }
}
