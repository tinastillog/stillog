/* 记录页：月历 + 时间线 + 搜索 + 标签筛选。 */

import { state, entriesSortedDesc, getEntry, allTags } from '../store.js';
import {
  todayKey, shiftMonth, monthOf, monthKeys, fromKey, escapeHtml, formatShort, weekday, formatDate,
} from '../util.js';
import { charCount } from '../facts.js';

function blob(e) {
  const ideas = (e.ideas || []).map((i) => `${i.text} ${(i.tags || []).join(' ')}`);
  const tasks = (e.tasks || []).map((t) => `${t.text} ${t.blocker || ''} ${(t.tags || []).join(' ')}`);
  return [...ideas, ...tasks].join(' ').toLowerCase();
}

function titleOf(e) {
  const idea = (e.ideas || []).find((i) => String(i.text || '').trim());
  if (idea) return String(idea.text).split('\n')[0].trim();
  const task = (e.tasks || []).find((t) => String(t.text || '').trim());
  if (task) return `事项：${task.text}`;
  return '';
}

function metaOf(e) {
  const ideas = (e.ideas || []).filter((i) => String(i.text || '').trim());
  const tasks = (e.tasks || []).filter((t) => String(t.text || '').trim());
  const done = tasks.filter((t) => t.status === 'done').length;
  const bits = [];
  if (ideas.length) bits.push(`${ideas.length} 想法`);
  if (tasks.length) bits.push(`${done}/${tasks.length} 事项`);
  return bits.join(' · ');
}

function snippetOf(e) {
  const ideas = (e.ideas || []).filter((i) => String(i.text || '').trim());
  const rest = ideas.slice(1).map((i) => i.text).join(' ');
  const text = rest || (e.tasks || []).filter((t) => String(t.text || '').trim()).map((t) => t.text).join(' / ');
  const clean = String(text || '').replace(/\s+/g, ' ');
  return clean.length > 80 ? `${clean.slice(0, 80)}…` : clean;
}

export function renderTimeline(root) {
  let anchor = todayKey();
  let q = '';
  let tag = '';

  root.innerHTML = shell();
  const $grid = root.querySelector('#calGrid');
  const $title = root.querySelector('#calTitle');
  const $list = root.querySelector('#list');
  const $tagChips = root.querySelector('#tagChips');
  const $q = root.querySelector('#q');
  const $count = root.querySelector('#totalCount');

  const ac = new AbortController();

  $q.addEventListener('input', () => { q = $q.value; paintList(); }, { signal: ac.signal });

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 'prev') { anchor = shiftMonth(anchor, -1); paintAll(); }
    if (btn.id === 'next') { anchor = shiftMonth(anchor, 1); paintAll(); }
    if (btn.id === 'goToday') { anchor = todayKey(); paintAll(); }
    if (btn.dataset.calDay) { location.hash = `#/day/${btn.dataset.calDay}`; }
    if (btn.dataset.filterTag != null) {
      tag = btn.dataset.filterTag === tag ? '' : btn.dataset.filterTag;
      paintAll();
    }
    if (btn.id === 'clearFilters') { q = ''; $q.value = ''; tag = ''; paintAll(); }
  }, { signal: ac.signal });

  paintAll();
  return () => ac.abort();

  function shell() {
    return `<section class="page">
      <div class="day-head">
        <div class="titles">
          <h1>记录</h1>
          <div class="sub">点任意日期可回看 · 断档不扣分</div>
        </div>
        <span class="saved" id="totalCount"></span>
      </div>

      <div class="card">
        <div class="cal-head">
          <button type="button" class="nav-btn" id="prev" aria-label="上个月">‹</button>
          <strong id="calTitle"></strong>
          <button type="button" class="nav-btn" id="next" aria-label="下个月">›</button>
          <button type="button" class="btn tiny" id="goToday">今天</button>
        </div>
        <div class="cal-dow">${['一', '二', '三', '四', '五', '六', '日'].map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="cal-grid" id="calGrid"></div>
      </div>

      <div class="card search">
        <input id="q" type="search" placeholder="搜想法、事项、卡点、标签" autocomplete="off" />
        <div class="row" id="tagChips" style="gap:6px"></div>
      </div>

      <div id="list" class="items"></div>
    </section>`;
  }

  function paintAll() {
    paintCalendar();
    paintTags();
    paintList();
    $count.textContent = `${state.entries.length} 天`;
  }

  function paintCalendar() {
    $title.textContent = `${fromKey(anchor).getFullYear()}年${fromKey(anchor).getMonth() + 1}月`;
    const keys = monthKeys(anchor);
    const firstDow = (fromKey(keys[0]).getDay() + 6) % 7;
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push('<span class="cell blank"></span>');
    for (const key of keys) {
      const e = getEntry(key);
      const has = e && ((e.ideas || []).some((i) => String(i.text || '').trim()) || (e.tasks || []).some((t) => String(t.text || '').trim()));
      const cls = ['cell'];
      if (has) cls.push('has');
      if (key === todayKey()) cls.push('today');
      cells.push(`<button type="button" class="${cls.join(' ')}" data-cal-day="${key}" aria-label="${formatDate(key)}${has ? '，有记录' : ''}">
        <span>${Number(key.slice(8))}</span>${has ? '<span class="dot"></span>' : ''}
      </button>`);
    }
    $grid.innerHTML = cells.join('');
  }

  function paintTags() {
    const tags = allTags().slice(0, 12);
    $tagChips.innerHTML = [
      `<button type="button" class="chip ${tag === '' ? 'on' : ''}" data-filter-tag="" style="font-size:11.5px;padding:4px 10px">全部</button>`,
      ...tags.map((t) => `<button type="button" class="chip ${tag === t.tag ? 'on' : ''}" data-filter-tag="${escapeHtml(t.tag)}" style="font-size:11.5px;padding:4px 10px">#${escapeHtml(t.tag)} <span class="faint">${t.count}</span></button>`),
    ].join('');
  }

  function filtered() {
    let list = entriesSortedDesc().filter((e) => blob(e).trim() !== '');
    const needle = q.trim().toLowerCase();
    if (needle) list = list.filter((e) => blob(e).includes(needle));
    if (tag) {
      list = list.filter((e) =>
        (e.ideas || []).some((i) => (i.tags || []).includes(tag)) ||
        (e.tasks || []).some((t) => (t.tags || []).includes(tag)));
    }
    if (!needle && !tag) list = list.filter((e) => monthOf(e.date) === monthOf(anchor));
    return list;
  }

  function paintList() {
    const list = filtered();
    const searching = Boolean(q.trim() || tag);

    if (!list.length) {
      $list.innerHTML = `<div class="empty-state">
        <p class="empty-title">${searching ? '没有匹配的记录' : '这个月还没有记录'}</p>
        <p class="tiny muted">${searching ? '换个词，或者清掉标签筛选。' : '写一句就有了。'}</p>
        <a class="btn tiny" href="#/today">去今日页</a>
      </div>`;
      return;
    }

    $list.innerHTML = list.map((e) => {
      const t = titleOf(e);
      const snip = snippetOf(e);
      const meta = metaOf(e);
      const chars = (e.ideas || []).reduce((s, i) => s + charCount(i.text), 0);
      const tags = [...new Set([
        ...(e.ideas || []).flatMap((i) => i.tags || []),
        ...(e.tasks || []).flatMap((x) => x.tags || []),
      ])];
      return `<a class="item" href="#/day/${e.date}">
        <div class="item-top">
          <span class="date">${formatShort(e.date)} ${weekday(e.date)}</span>
          <span class="meta">${meta}${chars ? ` · ${chars} 字` : ''}</span>
        </div>
        <div class="item-title">${t ? escapeHtml(t) : '<span class="muted">（只有状态）</span>'}</div>
        ${snip ? `<div class="item-snip">${escapeHtml(snip)}</div>` : ''}
        ${tags.length ? `<div class="row" style="gap:6px;margin-top:5px">${tags.slice(0, 5).map((x) => `<span class="tag">#${escapeHtml(x)}</span>`).join('')}</div>` : ''}
      </a>`;
    }).join('');
  }
}
