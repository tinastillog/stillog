/* 路由 + 启动。hash 路由，无依赖。 */

import { init, state, DATA_VERSION } from './store.js';
import { renderDay } from './views/day.js';
import { renderTimeline } from './views/timeline.js';
import { renderWeek } from './views/week.js';
import { renderMonth } from './views/month.js';
import { renderSettings } from './views/settings.js';
import { initTheme, applyTheme } from './theme.js';
import { todayKey } from './util.js';
import { toast } from './ui.js';

const TABS = ['today', 'timeline', 'week', 'month', 'settings'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

let cleanup = null;
let lastHash = null;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter((x) => x !== '');
  return { name: parts[0] || 'today', arg: parts.slice(1).join('/') };
}

function setActiveTab(tab) {
  document.querySelectorAll('.tabbar a').forEach((a) => {
    a.classList.toggle('active', a.dataset.tab === tab);
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

async function route() {
  const view = document.getElementById('view');
  const hash = location.hash;
  if (hash === lastHash) return;
  lastHash = hash;

  if (typeof cleanup === 'function') {
    try { cleanup(); } catch (err) { console.warn('cleanup failed', err); }
    cleanup = null;
  }

  const { name, arg } = parseHash();
  if (!TABS.includes(name) && name !== 'day') {
    location.replace('#/today');
    return;
  }

  setActiveTab(name === 'day' ? 'today' : name);

  // 复用同一个容器节点：不整块替换，切换页面时不会闪。各视图在 cleanup 里移除自己挂的监听。
  view.innerHTML = '';
  const fresh = view;

  try {
    if (name === 'today' || name === 'day') {
      const date = name === 'day' && DATE_RE.test(arg) ? arg : todayKey();
      cleanup = renderDay(fresh, date);
    } else if (name === 'timeline') {
      cleanup = renderTimeline(fresh);
    } else if (name === 'week') {
      cleanup = renderWeek(fresh);
    } else if (name === 'month') {
      cleanup = renderMonth(fresh);
    } else if (name === 'settings') {
      cleanup = renderSettings(fresh);
    }
  } catch (err) {
    console.error(err);
    fresh.innerHTML = `<section class="page"><div class="card"><h3>这一页出错了</h3>
      <p class="tiny muted">${String(err?.message || err)}</p>
      <div class="row"><a class="btn tiny" href="#/today">回到今日页</a></div></div></section>`;
    toast('页面出错，已回到可用状态', 'error');
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
}

async function boot() {
  const view = document.getElementById('view');
  view.innerHTML = '<div class="boot"><span class="boot-dot"></span><p class="tiny muted">正在打开本地数据…</p></div>';

  try {
    await init();
  } catch (err) {
    view.innerHTML = `<section class="page"><div class="card">
      <h3>无法打开本地数据</h3>
      <p class="tiny muted">${String(err?.message || err)}</p>
      <p class="tiny muted">常见原因：浏览器禁用了本地存储，或者用了不支持的无痕模式。</p>
    </div></section>`;
    return;
  }

  initTheme();

  if (!location.hash) location.replace('#/today');
  await route();

  window.addEventListener('hashchange', route);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && typeof cleanup === 'function') {
      try { cleanup(); } catch { /* 忽略 */ }
      cleanup = null;
    }
  });

  registerSW();

  // 只读调试钩子：便于自测与排查
  window.__stillog = {
    state,
    todayKey,
    applyTheme,
    dataVersion: DATA_VERSION,
    buildBackup: () => import('./io.js').then((m) => m.buildBackup()),
    buildMarkdown: () => import('./io.js').then((m) => m.buildMarkdown()),
    writeBackup: (data, mode) => import('./io.js').then((m) => m.writeBackup(data, mode)),
  };
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;

  const register = () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('SW 注册失败', err);
    });
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

window.addEventListener('error', (e) => {
  console.error(e.error || e.message);
});

boot();
