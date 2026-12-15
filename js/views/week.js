/* 周复盘：程序给事实（想法、事项、卡点），人只回答三个问题。 */

import { state, getWeekly, blankWeekly, saveWeekly } from '../store.js';
import { weeklyFacts } from '../facts.js';
import {
  todayKey, startOfWeek, shiftDay, weekRangeLabel, formatShort, escapeHtml, nowTime,
} from '../util.js';
import { toast } from '../ui.js';

let anchor = null;

export function renderWeek(root) {
  if (!anchor) anchor = startOfWeek(todayKey());

  let facts = null;
  let recorded = null;
  let draft = null;
  let timer = null;
  let lastSavedAt = null;
  const ac = new AbortController();

  load();
  paint();
  bind();

  return () => {
    ac.abort();
    if (timer) persist();
  };

  function load() {
    facts = weeklyFacts(state.entries, anchor);
    recorded = getWeekly(anchor);
    draft = recorded
      ? JSON.parse(JSON.stringify(recorded))
      : { ...blankWeekly(anchor), autoFacts: facts };
  }

  function paint() { root.innerHTML = pageHtml(); }

  function show(next) {
    if (timer) persist();
    anchor = next;
    load();
    paint();
  }

  function isCurrent() { return anchor === startOfWeek(todayKey()); }

  function pageHtml() {
    return `<section class="page">
      <div class="day-head">
        <div class="titles">
          <h1>周复盘</h1>
          <div class="sub">20 分钟，只回答三个问题</div>
        </div>
        <div class="head-right">
          <span class="saved" id="saveState" data-state="${recorded ? 'saved' : 'idle'}">${recorded ? '已保存' : ''}</span>
        </div>
      </div>

      <div class="weeknav">
        <button type="button" class="nav-btn" id="prevWeek" aria-label="上一周">‹</button>
        <div class="weeknav-mid">
          <strong>${weekRangeLabel(anchor)}</strong>
          <span class="tiny muted">${isCurrent() ? '本周' : '已过去的周'} · ${facts.daysRecorded} 天有记录</span>
        </div>
        <button type="button" class="nav-btn" id="nextWeek" aria-label="下一周">›</button>
      </div>

      ${factsHtml(facts)}

      <div class="card answers">
        <div class="sec"><h3>三个问题</h3><span class="tiny muted">不用写长</span></div>
        <label class="q" for="q1">1 · 本周做对了什么？</label>
        <textarea id="q1" data-answer="didRight" rows="3" placeholder="哪怕只有一件小事">${escapeHtml(draft.answers.didRight)}</textarea>
        <label class="q" for="q2">2 · 哪里反复卡住？</label>
        <textarea id="q2" data-answer="repeatedBlockers" rows="3" placeholder="看看上面的卡点">${escapeHtml(draft.answers.repeatedBlockers)}</textarea>
        <label class="q" for="q3">3 · 下周要减少什么、增加什么？</label>
        <textarea id="q3" data-answer="nextWeekAdjust" rows="3" placeholder="减少一件事，增加一件事">${escapeHtml(draft.answers.nextWeekAdjust)}</textarea>
      </div>

      <div class="page-foot">
        <p class="tiny muted">事实由程序整理，结论由你下。写一半就走也没关系。</p>
      </div>
    </section>`;
  }

  function factsHtml(f) {
    if (!f.daysRecorded) {
      return `<div class="card">
        <div class="sec"><h3>这一周的事实</h3></div>
        <p class="tiny muted">这周还没有记录。可以直接回答下面的问题，也可以先去补记。</p>
        <div class="row"><a class="btn tiny" href="#/today">去今日页</a></div>
      </div>`;
    }

    const s = f.stats;
    const rows = [
      ['记录', `${f.daysRecorded} / 7 天`],
      ['想法', `${f.ideaCount} 条 · ${f.chars} 字`],
      ['事项', s.total ? `完成 ${s.done} / ${s.total}` : '没有列事项'],
    ];
    if (s.total && (s.half || s.miss || s.todo)) {
      rows.push(['未完成', [s.half ? `一半 ${s.half}` : '', s.miss ? `没做 ${s.miss}` : '', s.todo ? `没动 ${s.todo}` : ''].filter(Boolean).join(' · ')]);
    }
    if (f.topTags.length) rows.push(['高频标签', f.topTags.map((t) => `${t.tag} ×${t.count}`).join('、')]);

    const lowBits = [];
    for (const d of f.lowEnergy) lowBits.push(`${formatShort(d.date)} 精力 ${d.value}`);
    for (const d of f.lowMood) lowBits.push(`${formatShort(d.date)} 情绪 ${d.value}`);
    if (lowBits.length) rows.push(['低点', lowBits.join('、')]);

    const groups = f.blockerGroups;

    return `<div class="card">
      <div class="sec"><h3>这一周的事实</h3><span class="tiny muted">自动整理</span></div>
      <ul class="facts">
        ${rows.map(([k, v]) => `<li><span class="k">${k}</span><span class="v">${v}</span></li>`).join('')}
      </ul>
      <div class="fact-block">
        <h4>最常卡在哪（${f.blockerCount} 次卡点记录）</h4>
        ${groups.length
          ? `<ul class="plain-list">${groups.map((g) => `<li><span class="mono-count">${g.count}×</span> ${escapeHtml(g.text)}</li>`).join('')}</ul>`
          : '<p class="tiny muted">这周没有记过卡点。做了一半或没做的事项，下面那行可以写卡点。</p>'}
      </div>
    </div>`;
  }

  /* ---------- 保存 ---------- */

  function markState(kind) {
    const el = root.querySelector('#saveState');
    if (!el) return;
    el.dataset.state = kind;
    el.textContent = kind === 'pending' ? '编辑中…'
      : kind === 'saved' ? `已保存${lastSavedAt ? ' ' + lastSavedAt : ''}`
        : kind === 'error' ? '未保存' : '';
  }

  async function persist() {
    if (timer) { clearTimeout(timer); timer = null; }
    const empty = ![draft.answers.didRight, draft.answers.repeatedBlockers, draft.answers.nextWeekAdjust]
      .some((v) => String(v || '').trim());
    if (empty && !recorded) { markState('idle'); return; }
    try {
      draft.autoFacts = weeklyFacts(state.entries, anchor);
      const saved = await saveWeekly(draft);
      draft = { ...draft, ...saved, answers: { ...draft.answers } };
      recorded = saved;
      lastSavedAt = nowTime();
      markState('saved');
    } catch (err) {
      markState('error');
      toast(`保存失败：${err.message}`, 'error');
    }
  }

  function schedule() {
    markState('pending');
    if (timer) clearTimeout(timer);
    timer = setTimeout(persist, 350);
  }

  function onVisibility() {
    if (document.visibilityState === 'hidden' && timer) persist();
  }

  function bind() {
    root.addEventListener('input', (e) => {
      const key = e.target?.dataset?.answer;
      if (key) { draft.answers[key] = e.target.value; schedule(); }
    }, { signal: ac.signal });

    root.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.id === 'prevWeek') show(shiftDay(anchor, -7));
      if (btn.id === 'nextWeek') show(shiftDay(anchor, 7));
    }, { signal: ac.signal });

    document.addEventListener('visibilitychange', onVisibility, { signal: ac.signal });
  }
}
