/* 月回顾：只读汇总（记录天数、想法、事项完成、高频标签、反复卡点）。 */

import { state, weekReviewList } from '../store.js';
import { monthlyFacts } from '../facts.js';
import { todayKey, shiftMonth, monthOf, formatMonth, formatShort, escapeHtml } from '../util.js';

let anchor = null;

export function renderMonth(root) {
  if (!anchor) anchor = todayKey();

  paint();
  const ac = new AbortController();
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 'prevMonth') { anchor = shiftMonth(anchor, -1); paint(); }
    if (btn.id === 'nextMonth') { anchor = shiftMonth(anchor, 1); paint(); }
    if (btn.id === 'goThisMonth') { anchor = todayKey(); paint(); }
  }, { signal: ac.signal });

  return () => ac.abort();

  function paint() { root.innerHTML = pageHtml(); }

  function pageHtml() {
    const f = monthlyFacts(state.entries, weekReviewList(), anchor);
    const isCurrent = monthOf(anchor) === monthOf(todayKey());
    const s = f.stats;
    const rate = s.total ? Math.round((s.done / s.total) * 100) : 0;

    return `<section class="page">
      <div class="day-head">
        <div class="titles">
          <h1>月回顾</h1>
          <div class="sub">只读汇总 · 不需要写长文</div>
        </div>
      </div>

      <div class="weeknav">
        <button type="button" class="nav-btn" id="prevMonth" aria-label="上个月">‹</button>
        <div class="weeknav-mid">
          <strong>${formatMonth(anchor)}</strong>
          <span class="tiny muted">${isCurrent ? '本月' : '已过去的月份'}</span>
        </div>
        <button type="button" class="nav-btn" id="nextMonth" aria-label="下个月">›</button>
      </div>

      <div class="stats">
        <div class="stat"><span class="stat-num">${f.daysRecorded}</span><span class="stat-label">记录天数 / ${f.totalDays}</span></div>
        <div class="stat"><span class="stat-num">${f.ideaCount}</span><span class="stat-label">想法 · ${f.chars} 字</span></div>
        <div class="stat"><span class="stat-num">${s.total ? `${s.done}/${s.total}` : '—'}</span><span class="stat-label">事项完成${s.total ? ` · ${rate}%` : ''}</span></div>
        <div class="stat"><span class="stat-num">${f.weeklyDone}</span><span class="stat-label">周复盘</span></div>
      </div>

      ${f.daysRecorded === 0 ? `<div class="card">
        <p class="empty-title">这个月还没有记录</p>
        <p class="tiny muted">空着也正常。想开始时，写一句就行。</p>
        <div class="row"><a class="btn tiny" href="#/today">去今日页</a><button type="button" class="btn tiny" id="goThisMonth">回到本月</button></div>
      </div>` : ''}

      <div class="card">
        <div class="sec"><h3>高频标签</h3></div>
        ${f.topTags.length
          ? `<div class="row" style="gap:8px">${f.topTags.map((t) => `<span class="tag" style="font-size:11.5px">#${escapeHtml(t.tag)} <span class="faint">${t.count}</span></span>`).join('')}</div>`
          : '<p class="tiny muted">还没有标签。给想法或事项贴一个，这里就能看见主题。</p>'}
      </div>

      <div class="card">
        <div class="sec"><h3>反复卡点</h3><span class="tiny muted">${f.blockerCount} 次记录</span></div>
        ${f.repeatedBlockers.length
          ? `<ul class="plain-list">${f.repeatedBlockers.map((r) => `<li><span class="mono-count">${r.count}×</span> ${escapeHtml(r.text)}</li>`).join('')}</ul>`
          : (f.blockerTop?.length
            ? `<ul class="plain-list">${f.blockerTop.map((r) => `<li><span class="mono-count">${r.count}×</span> ${escapeHtml(r.text)}</li>`).join('')}</ul><p class="tiny muted">还没有重复出现，先都列在这里。</p>`
            : '<p class="tiny muted">还没有记过卡点。</p>')}
      </div>

      <div class="card">
        <div class="sec"><h3>完成的事</h3><span class="tiny muted">${f.completedItems.length} 件</span></div>
        ${f.completedItems.length
          ? `<ul class="plain-list">${f.completedItems.slice(0, 20).map((c) => `<li><span class="faint tiny">${formatShort(c.date)}</span> ${escapeHtml(c.text)}</li>`).join('')}</ul>`
          : '<p class="tiny muted">还没有标成「做完」的事项。</p>'}
      </div>

      <div class="card">
        <div class="sec"><h3>没做完的</h3><span class="tiny muted">${f.unfinished.length} 件</span></div>
        ${f.unfinished.length
          ? `<ul class="plain-list">${f.unfinished.slice(0, 20).map((c) => `<li><span class="faint tiny">${formatShort(c.date)}</span> ${escapeHtml(c.text)}${c.blocker ? `<span class="faint"> · 卡点：${escapeHtml(c.blocker)}</span>` : ''}</li>`).join('')}</ul>`
          : '<p class="tiny muted">这个月没有没做完的事。</p>'}
      </div>

      <div class="page-foot">
        <p class="tiny muted">这一页只读。改内容去对应日期的记录页。</p>
      </div>
    </section>`;
  }
}
