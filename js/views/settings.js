/* 设置与数据：外观、数据概览、导出、导入、清除。 */

import { state, saveSettings, allTags, DATA_VERSION } from '../store.js';
import { exportJson, exportMarkdown, importFile, clearAllData } from '../io.js';
import { toast, openModal } from '../ui.js';
import { applyTheme } from '../theme.js';
import { escapeHtml } from '../util.js';

const THEMES = [
  { id: 'auto', label: '跟随系统' },
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
];

export function renderSettings(root) {
  root.innerHTML = pageHtml();
  const ac = new AbortController();

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;

    if (btn.dataset.theme) {
      await saveSettings({ theme: btn.dataset.theme });
      applyTheme(btn.dataset.theme);
      root.querySelectorAll('[data-theme]').forEach((b) => b.classList.toggle('on', b.dataset.theme === btn.dataset.theme));
      return;
    }

    switch (btn.id) {
      case 'exportJson': await exportJson(); refreshMeta(); break;
      case 'exportMd': await exportMarkdown(); refreshMeta(); break;
      case 'pickMerge': root.querySelector('#fileMerge').click(); break;
      case 'pickReplace': root.querySelector('#fileReplace').click(); break;
      case 'clearAll': {
        const done = await clearAllData();
        if (done) setTimeout(() => { location.hash = '#/today'; location.reload(); }, 400);
        break;
      }
      case 'showPrivacy':
        await openModal({
          title: '隐私说明',
          body: `<p>所有数据保存在这台设备浏览器的本地存储里。</p>
            <p>没有服务器、没有账号、没有上传，断网也能用。</p>
            <p>换设备或换浏览器，数据不会自动跟着走。请用 JSON 导出/导入迁移。</p>
            <p class="tiny muted">清理浏览器数据、隐私模式、卸载应用都可能导致数据丢失。定期导出是唯一可靠的保险。</p>`,
          confirmText: '知道了',
          cancelText: '关闭',
        });
        break;
      default: break;
    }
  }, { signal: ac.signal });

  root.addEventListener('change', async (e) => {
    if (e.target.id === 'fileMerge' || e.target.id === 'fileReplace') {
      const mode = e.target.id === 'fileReplace' ? 'replace' : 'merge';
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      await importFile(file, { mode });
      refreshMeta();
    }
  }, { signal: ac.signal });

  return () => ac.abort();

  function pageHtml() {
    const s = state.settings;
    const dates = state.entries.map((e) => e.date).sort();
    const ideas = state.entries.reduce((n, e) => n + (e.ideas || []).filter((i) => String(i.text || '').trim()).length, 0);
    const tasks = state.entries.reduce((n, e) => n + (e.tasks || []).filter((t) => String(t.text || '').trim()).length, 0);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;

    return `<section class="page">
      <div class="day-head">
        <div class="titles">
          <h1>设置</h1>
          <div class="sub">数据在你手里</div>
        </div>
      </div>

      <div class="card">
        <div class="sec"><h3>外观</h3></div>
        <div class="segmented" id="themeSeg">
          ${THEMES.map((t) => `<button type="button" data-theme="${t.id}" class="${(s.theme || 'auto') === t.id ? 'on' : ''}">${t.label}</button>`).join('')}
        </div>
        <p class="tiny muted">深色模式在夜里更省眼；「跟随系统」会跟着手机的深色设置走。</p>
      </div>

      <div class="card">
        <div class="sec"><h3>数据概览</h3></div>
        <ul class="facts" id="metaList">
          <li><span class="k">记录</span><span class="v">${dates.length} 天</span></li>
          <li><span class="k">想法 / 事项</span><span class="v">${ideas} 条 / ${tasks} 件</span></li>
          <li><span class="k">标签</span><span class="v">${allTags().length} 个</span></li>
          <li><span class="k">最早 / 最近</span><span class="v">${dates.length ? `${dates[0]} → ${dates[dates.length - 1]}` : '还没有记录'}</span></li>
        </ul>
      </div>

      <div class="card">
        <div class="sec"><h3>导出</h3><span class="tiny muted">这一份就是全部</span></div>
        <div class="row">
          <button type="button" class="btn primary" id="exportJson">导出 JSON 备份</button>
          <button type="button" class="btn" id="exportMd">导出 Markdown</button>
        </div>
        <ul class="facts" id="exportMeta">
          <li><span class="k">上次导出</span><span class="v">${s.lastExportAt ? `${new Date(s.lastExportAt).toLocaleString('zh-CN')}（${s.lastExportKind === 'markdown' ? 'Markdown' : 'JSON'}）` : '还没有导出过'}</span></li>
        </ul>
        <p class="tiny muted">JSON 能完整恢复；Markdown 只用于阅读和留档。</p>
      </div>

      <div class="card">
        <div class="sec"><h3>导入恢复</h3><span class="tiny muted">JSON 备份文件</span></div>
        <div class="row">
          <button type="button" class="btn" id="pickMerge">合并导入</button>
          <button type="button" class="btn danger" id="pickReplace">覆盖式导入</button>
        </div>
        <input type="file" id="fileMerge" accept="application/json,.json" hidden />
        <input type="file" id="fileReplace" accept="application/json,.json" hidden />
        <ul class="facts" id="importMeta">
          <li><span class="k">上次导入</span><span class="v">${s.lastImportAt ? new Date(s.lastImportAt).toLocaleString('zh-CN') : '还没有导入过'}</span></li>
        </ul>
        <p class="tiny muted">合并：同一天保留较新的。覆盖：先清空再写入。</p>
      </div>

      ${standalone ? '' : `<div class="card">
        <div class="sec"><h3>装到手机主屏</h3></div>
        <p class="tiny muted">安卓 Chrome：菜单 →「添加到主屏幕」；iPhone Safari：分享 →「添加到主屏幕」。装好后断网也能打开。</p>
      </div>`}

      <div class="card">
        <div class="sec"><h3>危险操作</h3></div>
        <button type="button" class="btn danger" id="clearAll">清除所有数据</button>
        <p class="tiny muted">需要两次确认，第二次要手动输入文字。清除后无法恢复。</p>
      </div>

      <div class="card">
        <div class="sec"><h3>关于</h3></div>
        <ul class="facts">
          <li><span class="k">版本</span><span class="v">Stillog 2.0</span></li>
          <li><span class="k">数据结构</span><span class="v">v${DATA_VERSION}</span></li>
          <li><span class="k">存储</span><span class="v">本地浏览器 · 无云端</span></li>
        </ul>
        <div class="row"><button type="button" class="btn tiny" id="showPrivacy">隐私说明</button></div>
      </div>

      <div class="page-foot">
        <p class="tiny muted">不做云同步、不做 AI 总结、不做推送。这几件是刻意的。</p>
      </div>
    </section>`;
  }

  function refreshMeta() {
    const s = state.settings;
    const dates = state.entries.map((e) => e.date).sort();
    const ideas = state.entries.reduce((n, e) => n + (e.ideas || []).filter((i) => String(i.text || '').trim()).length, 0);
    const tasks = state.entries.reduce((n, e) => n + (e.tasks || []).filter((t) => String(t.text || '').trim()).length, 0);

    const meta = root.querySelector('#metaList');
    if (meta) {
      meta.innerHTML = `
        <li><span class="k">记录</span><span class="v">${dates.length} 天</span></li>
        <li><span class="k">想法 / 事项</span><span class="v">${ideas} 条 / ${tasks} 件</span></li>
        <li><span class="k">标签</span><span class="v">${allTags().length} 个</span></li>
        <li><span class="k">最早 / 最近</span><span class="v">${dates.length ? `${dates[0]} → ${dates[dates.length - 1]}` : '还没有记录'}</span></li>`;
    }
    const ex = root.querySelector('#exportMeta .v');
    if (ex) {
      ex.textContent = s.lastExportAt
        ? `${new Date(s.lastExportAt).toLocaleString('zh-CN')}（${s.lastExportKind === 'markdown' ? 'Markdown' : 'JSON'}）`
        : '还没有导出过';
    }
    const im = root.querySelector('#importMeta .v');
    if (im) im.textContent = s.lastImportAt ? new Date(s.lastImportAt).toLocaleString('zh-CN') : '还没有导入过';
  }
}
