/* 今日页（也用于任意日期）：左右的滑动换日期、事项清单、想法、状态、整屏写作。 */

import {
  getEntry, blankEntry, saveEntry, deleteEntry, isEmptyEntry,
  allTags, newIdea, newTask, carryOver,
} from '../store.js';
import {
  todayKey, shiftDay, weekday, formatDate, escapeHtml, nowTime,
} from '../util.js';
import { charCount } from '../facts.js';
import { confirmDialog, toast } from '../ui.js';

const STATUS_GLYPH = { todo: '', done: '✓', half: '◐', miss: '✗' };
const STATUS_ORDER = ['todo', 'done', 'half', 'miss'];

const MIC_SVG = '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const TAG_SVG = '<svg viewBox="0 0 24 24"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0l-6.2-6.2A2 2 0 0 1 3.8 13V4.8c0-.6.4-1 1-1H13c.5 0 1 .2 1.4.6l6.2 6.2a2 2 0 0 1 0 2.8Z"/><circle cx="8" cy="8" r="1.3"/></svg>';

function md(key) {
  const [y, m, d] = key.split('-').map(Number);
  return `${m}月${d}日`;
}

export function renderDay(root, date) {
  const isToday = date === todayKey();
  const existing = getEntry(date);
  const draft = existing ? JSON.parse(JSON.stringify(existing)) : blankEntry(date);
  let existed = Boolean(existing) && !isEmptyEntry(existing);
  let saveTimer = null;
  let lastSavedAt = null;
  let writer = null;
  let sheetEl = null;
  let speech = null;
  let sx = null;
  let sy = null;
  let lastSnapshot = '';

  const ac = new AbortController();
  const { signal } = ac;

  root.innerHTML = pageHtml();
  bind();

  return function cleanup() {
    ac.abort();
    if (sheetEl) { sheetEl.backdrop?.remove(); sheetEl.panel?.remove(); sheetEl = null; }
    if (writer) { writer.el.remove(); writer = null; }
    if (saveTimer) persist();
  };

  /* ================= 保存 ================= */

  function markState(kind) {
    const el = root.querySelector('#saveState');
    if (!el) return;
    el.dataset.state = kind;
    el.textContent = kind === 'pending' ? '编辑中…'
      : kind === 'saved' ? `已保存${lastSavedAt ? ' ' + lastSavedAt : ''}`
        : kind === 'error' ? '未保存' : '';
  }

  async function persist() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (isEmptyEntry(draft) && !existed) { markState('idle'); return; }
    draft.isBackfilled = draft.date !== todayKey();
    const snap = JSON.stringify([draft.ideas, draft.tasks, draft.energy, draft.mood, draft.ignoredCarry]);
    if (snap === lastSnapshot && existed) { markState('saved'); return; }
    try {
      await saveEntry(draft);
      lastSnapshot = snap;
      existed = true;
      lastSavedAt = nowTime();
      markState('saved');
    } catch (err) {
      markState('error');
      toast(`保存失败：${err.message}`, 'error');
    }
  }

  function schedule() {
    markState('pending');
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 420);
  }

  /* ================= 渲染片段 ================= */

  function tagsHtml(tags) {
    const list = (tags || []).map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('');
    return list;
  }

  function tasksHtml() {
    if (!draft.tasks.length) {
      return '<p class="tiny muted" style="padding:2px 0 4px">今天还什么都没列。想到什么就加一条，做完点掉。</p>';
    }
    return draft.tasks.map((t) => {
      const glyph = STATUS_GLYPH[t.status] || '';
      const showStuck = t.status === 'half' || t.status === 'miss';
      return `<div class="task ${t.status === 'done' ? 'done' : ''}" data-task="${t.id}">
        <div class="task-main">
          <button type="button" class="dot ${t.status}" data-act="cycle">${glyph}</button>
          <div class="task-body">
            <input class="txt" data-act="text" value="${escapeHtml(t.text)}" placeholder="要做什么" autocomplete="off" />
            ${t.carriedFrom ? '<div class="tagline"><span class="tag">昨天没做完</span></div>' : ''}
            ${t.tags.length ? `<div class="tagline">${tagsHtml(t.tags)}</div>` : ''}
          </div>
          <button type="button" class="tagbtn ${t.tags.length ? 'on' : ''}" data-act="tag" aria-label="贴标签">${TAG_SVG}</button>
        </div>
        <div class="stuck" ${showStuck ? '' : 'hidden'}>
          <span class="k">卡点</span>
          <input data-act="blocker" value="${escapeHtml(t.blocker)}" placeholder="卡在哪（可不填）" autocomplete="off" />
        </div>
      </div>`;
    }).join('');
  }

  function ideasHtml() {
    if (!draft.ideas.length) {
      return '<p class="idea-empty">还没有想法。点上面的 ＋ 写第一条，写多少都行。</p>';
    }
    return draft.ideas.map((i) => {
      const body = String(i.text || '');
      return `<div class="idea" data-idea="${i.id}" role="button" tabindex="0">
        <div class="idea-meta">
          <span class="time">${escapeHtml(i.time)}</span>
          <span class="wc">${charCount(body)} 字</span>
          <span class="tags">${tagsHtml(i.tags)}</span>
        </div>
        <div class="idea-text">${escapeHtml(body)}</div>
      </div>`;
    }).join('');
  }

  function countsHtml() {
    const chars = draft.ideas.reduce((s, i) => s + charCount(i.text), 0);
    return `${draft.ideas.length} 条 · ${chars} 字`;
  }

  function statusText() {
    const e = draft.energy, m = draft.mood;
    const bits = [];
    if (e != null) bits.push(`精力 <b>${e}</b>`);
    if (m != null) bits.push(`情绪 <b>${m}</b>`);
    return bits.length ? bits.join(' · ') : '点开记录';
  }

  function carryHtml() {
    const items = carryOver(date).filter((t) => !draft.ignoredCarry.includes(t.id));
    if (!items.length) return '';
    return `<div class="card carry" id="carryCard">
      <div class="kicker">昨天没做完</div>
      ${items.slice(0, 3).map((t) => `<div class="carry-row" data-carry="${t.id}">
        <span class="t">${escapeHtml(t.text)}</span>
        <span class="carry-actions">
          <button type="button" class="txtlink" data-act="carry-take">今天继续</button>
          <button type="button" class="txtlink dim" data-act="carry-skip">算了</button>
        </span>
      </div>`).join('')}
    </div>`;
  }

  function pageHtml() {
    return `<section class="page">
      <div class="day-head">
        <div class="titles">
          <h1>${isToday ? '今天' : md(date)}</h1>
          <div class="sub">${formatDate(date)} ${weekday(date)}</div>
        </div>
        <div class="head-right">
          <span class="saved" id="saveState" data-state="${existed ? 'saved' : 'idle'}">${existed ? '已保存' : ''}</span>
          ${isToday ? '' : '<button type="button" class="btn tiny" data-act="back-today">回到今天</button>'}
          <button type="button" class="icon-btn" data-act="menu" aria-label="更多">⋯</button>
        </div>
      </div>

      <div id="carrySlot">${carryHtml()}</div>

      <div class="card">
        <div class="sec"><h3>今天要做的事</h3><span class="cnt" id="taskCount">${draft.tasks.filter((t) => String(t.text || '').trim()).length} 件</span></div>
        <div class="tasks" id="tasksList">${tasksHtml()}</div>
        <button type="button" class="add" data-act="add-task"><b>＋</b>加一件事</button>
      </div>

      <div class="card">
        <div class="sec">
          <h3>今天的想法</h3>
          <span style="display:flex;align-items:center;gap:8px">
            <span class="cnt" id="ideaCount">${countsHtml()}</span>
            <button type="button" class="plus" data-act="add-idea" aria-label="写一条想法">＋</button>
          </span>
        </div>
        <div id="ideasList">${ideasHtml()}</div>
      </div>

      <div class="card flush">
        <div class="slim" id="statusToggle">
          <span class="lbl">今天的状态</span>
          <span class="val"><span id="statusText">${statusText()}</span> <span class="faint">›</span></span>
        </div>
        <div class="scale-panel" id="scalePanel" hidden>
          <div class="scale-row"><span class="k">精力</span><div class="scale" data-scale="energy">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-val="${n}" class="${draft.energy === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
          <div class="scale-row"><span class="k">情绪</span><div class="scale" data-scale="mood">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-val="${n}" class="${draft.mood === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        </div>
      </div>

      <div class="page-foot">
        <p class="tiny muted">左右滑动换日期 · 一切都自动保存</p>
      </div>
    </section>`;
  }

  /* ================= 局部刷新 ================= */

  function renderTasks() {
    const el = root.querySelector('#tasksList');
    if (el) el.innerHTML = tasksHtml();
    const c = root.querySelector('#taskCount');
    if (c) c.textContent = `${draft.tasks.filter((t) => String(t.text || '').trim()).length} 件`;
  }

  function renderIdeas() {
    const el = root.querySelector('#ideasList');
    if (el) el.innerHTML = ideasHtml();
    const c = root.querySelector('#ideaCount');
    if (c) c.textContent = countsHtml();
  }

  function renderCarry() {
    const slot = root.querySelector('#carrySlot');
    if (slot) slot.innerHTML = carryHtml();
  }

  function renderStatus() {
    const el = root.querySelector('#statusText');
    if (el) el.innerHTML = statusText();
    root.querySelectorAll('[data-scale]').forEach((group) => {
      const key = group.dataset.scale;
      group.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('on', Number(b.dataset.val) === draft[key]);
      });
    });
  }

  /* ================= 日期切换 ================= */

  function goDate(next) {
    if (next === date) return;
    if (saveTimer) persist();
    location.hash = next === todayKey() ? '#/today' : `#/day/${next}`;
  }

  /* ================= 整屏写作 ================= */

  function openWriter(ideaId) {
    const idea = draft.ideas.find((i) => i.id === ideaId);
    if (!idea) return;
    if (writer) return;

    const el = document.createElement('div');
    el.className = 'writer';
    el.innerHTML = `
      <div class="whead">
        <button type="button" class="back" data-w="close" aria-label="返回">‹</button>
        <span class="wdate">${formatDate(date)} ${weekday(date)} · ${escapeHtml(idea.time)}</span>
        <button type="button" class="fin" data-w="close">完成</button>
      </div>
      <div class="wbody"><textarea data-w="text" placeholder="写点什么…">${escapeHtml(idea.text)}</textarea></div>
      <div class="wtagrow" data-w="tags">${(idea.tags || []).map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}</div>
      <div class="wfoot">
        <button type="button" class="iconbtn" data-w="mic" title="语音输入" aria-label="语音输入">${MIC_SVG}</button>
        <button type="button" class="iconbtn ${idea.tags.length ? 'on' : ''}" data-w="tag" title="标签" aria-label="标签">${TAG_SVG}</button>
        <span class="wc" data-w="wc">${charCount(idea.text)} 字</span>
      </div>`;

    document.body.appendChild(el);
    writer = { el, idea };

    const ta = el.querySelector('[data-w="text"]');
    const wc = el.querySelector('[data-w="wc"]');
    const tagRow = el.querySelector('[data-w="tags"]');
    const tagBtn = el.querySelector('[data-w="tag"]');

    setTimeout(() => {
      ta.focus();
      const len = ta.value.length;
      ta.setSelectionRange(len, len);
    }, 60);

    ta.addEventListener('input', () => {
      idea.text = ta.value;
      wc.textContent = `${charCount(ta.value)} 字`;
      schedule();
    });

    el.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-w]');
      if (!btn) return;
      const act = btn.dataset.w;

      if (act === 'close') { closeWriter(); return; }

      if (act === 'tag') {
        const picked = await pickTag(idea.tags);
        if (!picked) return;
        if (picked === '__remove__') idea.tags = [];
        else if (!idea.tags.includes(picked)) idea.tags.push(picked);
        tagRow.innerHTML = idea.tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('');
        tagBtn.classList.toggle('on', idea.tags.length > 0);
        schedule();
        return;
      }

      if (act === 'mic') startSpeech(ta);
    });

    function closeWriter() {
      el.remove();
      writer = null;
      if (saveTimer) persist();
      renderIdeas();
    }

    writer.close = closeWriter;
  }

  /* ================= 语音 ================= */

  function startSpeech(ta) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showVoiceHelp(ta);
      return;
    }
    if (speech) { try { speech.stop(); } catch { /* ignore */ } speech = null; return; }

    try {
      const rec = new SR();
      rec.lang = 'zh-CN';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        let text = '';
        for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
        const pos = ta.selectionStart ?? ta.value.length;
        ta.value = ta.value.slice(0, pos) + text + ta.value.slice(pos);
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.focus();
      };
      rec.onerror = (ev) => {
        const code = ev && ev.error;
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture' || code === 'language-not-supported') {
          speech = null;
          showVoiceHelp(ta);
        } else {
          toast('没听清，再试一次？', 'error');
        }
      };
      rec.onend = () => { speech = null; };
      rec.start();
      speech = rec;
      toast('在听…再点一次麦克风停止');
    } catch {
      showVoiceHelp(ta);
    }
  }

  /* 浏览器不开放网页语音时（iPhone Safari 都是这样）：教用键盘自带的听写 */
  function showVoiceHelp(ta) {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    const panel = document.createElement('div');
    panel.className = 'sheet';
    panel.innerHTML = `
      <h4>用键盘上的麦克风说话</h4>
      <p class="tiny" style="color:var(--soft);line-height:1.8">
        这个浏览器不开放「网页里直接语音」${isIOS ? '（iPhone 上都是这样）' : ''}，但手机键盘自带听写，一样是说话变字：
      </p>
      <ol class="tiny" style="margin:0;padding-left:18px;color:var(--soft);line-height:1.9">
        <li>点下面的「调出键盘」</li>
        <li>点键盘${isIOS ? '右下角' : '上'}的 🎤 图标（听写）</li>
        <li>开始说话，说完点停止，字会自己出现在框里</li>
      </ol>
      <div class="row" style="margin-top:4px">
        <button type="button" class="btn primary" data-close>调出键盘</button>
        <button type="button" class="btn" data-close>知道了</button>
      </div>`;
    document.body.appendChild(backdrop);
    document.body.appendChild(panel);
    requestAnimationFrame(() => { backdrop.classList.add('show'); panel.classList.add('show'); });

    const close = () => {
      backdrop.classList.remove('show');
      panel.classList.remove('show');
      setTimeout(() => { backdrop.remove(); panel.remove(); }, 180);
      if (ta) ta.focus();
    };
    panel.addEventListener('click', (e) => { if (e.target.closest('button')) close(); });
    backdrop.addEventListener('click', close);
  }

  /* ================= 标签选择 ================= */

  function pickTag(currentTags = []) {
    return new Promise((resolve) => {
      const known = allTags().map((t) => t.tag);
      const backdrop = document.createElement('div');
      backdrop.className = 'sheet-backdrop';
      const panel = document.createElement('div');
      panel.className = 'sheet';
      panel.innerHTML = `
        <h4>贴一个标签</h4>
        <div class="chips">
          ${known.length ? known.map((t) => `<button type="button" class="chip ${currentTags.includes(t) ? 'on' : ''}" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join('') : '<span class="tiny muted">还没有标签，先建一个</span>'}
        </div>
        <div class="newtag">
          <input data-new placeholder="新标签，例如 工作" autocomplete="off" />
          <button type="button" class="btn" data-confirm>添加</button>
        </div>
        ${currentTags.length ? '<button type="button" class="btn tiny danger" data-remove>去掉标签</button>' : ''}
        <button type="button" class="btn tiny" data-cancel>取消</button>`;

      document.body.appendChild(backdrop);
      document.body.appendChild(panel);
      sheetEl = { backdrop, panel };
      requestAnimationFrame(() => { backdrop.classList.add('show'); panel.classList.add('show'); });

      const close = (value) => {
        backdrop.classList.remove('show');
        panel.classList.remove('show');
        setTimeout(() => { backdrop.remove(); panel.remove(); }, 180);
        if (sheetEl) sheetEl = null;
        resolve(value);
      };

      panel.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.tag) close(btn.dataset.tag);
        else if (btn.hasAttribute('data-confirm')) {
          const v = panel.querySelector('[data-new]').value.trim().replace(/^#+/, '');
          if (v) close(v);
        } else if (btn.hasAttribute('data-remove')) close('__remove__');
        else if (btn.hasAttribute('data-cancel')) close(null);
      });
      backdrop.addEventListener('click', () => close(null));
      panel.querySelector('[data-new]')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const v = e.target.value.trim().replace(/^#+/, '');
          if (v) close(v);
        }
      });
    });
  }

  /* ================= 菜单 ================= */

  async function openMenu() {
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    const panel = document.createElement('div');
    panel.className = 'sheet';
    panel.innerHTML = `
      <h4>这一天</h4>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${isToday ? '' : '<button type="button" class="btn" data-back>回到今天</button>'}
        <button type="button" class="btn danger" data-del>删除这天的记录</button>
        <button type="button" class="btn" data-cancel>取消</button>
      </div>`;
    document.body.appendChild(backdrop);
    document.body.appendChild(panel);
    requestAnimationFrame(() => { backdrop.classList.add('show'); panel.classList.add('show'); });

    const close = () => {
      backdrop.classList.remove('show');
      panel.classList.remove('show');
      setTimeout(() => { backdrop.remove(); panel.remove(); }, 180);
    };

    panel.addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.hasAttribute('data-back')) { close(); goDate(todayKey()); return; }
      if (btn.hasAttribute('data-cancel')) { close(); return; }
      if (btn.hasAttribute('data-del')) {
        close();
        const ok = await confirmDialog({
          title: '删除这天的记录？',
          body: `<p>${formatDate(date)} 的想法、事项和标签都会被删除，不能恢复。</p>`,
          confirmText: '删除',
          danger: true,
        });
        if (!ok) return;
        await deleteEntry(draft.id);
        toast('已删除');
        location.hash = '#/timeline';
      }
    });
    backdrop.addEventListener('click', close);
  }

  /* ================= 事件 ================= */

  function bind() {
    root.addEventListener('click', onClick, { signal });
    root.addEventListener('input', onInput, { signal });
    root.addEventListener('focusout', () => { if (saveTimer) persist(); }, { signal });
    root.addEventListener('keydown', onKeydown, { signal });
    root.addEventListener('pointerdown', onPointerDown, { signal, passive: true });
    window.addEventListener('pointerup', onPointerUp, { signal, passive: true });
    window.addEventListener('keydown', onWindowKey, { signal });

    // 页面隐藏时兜底保存
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && saveTimer) persist();
    }, { signal });
  }

  function onInput(e) {
    const t = e.target;
    if (t.dataset.act === 'text') {
      const row = t.closest('[data-task]');
      const task = draft.tasks.find((x) => x.id === row.dataset.task);
      if (task) { task.text = t.value; schedule(); }
      const c = root.querySelector('#taskCount');
      if (c) c.textContent = `${draft.tasks.filter((x) => String(x.text || '').trim()).length} 件`;
      return;
    }
    if (t.dataset.act === 'blocker') {
      const row = t.closest('[data-task]');
      const task = draft.tasks.find((x) => x.id === row.dataset.task);
      if (task) { task.blocker = t.value; schedule(); }
    }
  }

  function onKeydown(e) {
    if (e.key === 'Enter' && e.target.dataset.act === 'text') {
      e.preventDefault();
      addTask(true);
    }
  }

  async function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) {
      const ideaEl = e.target.closest('[data-idea]');
      if (ideaEl) openWriter(ideaEl.dataset.idea);
      const toggle = e.target.closest('#statusToggle');
      if (toggle) {
        const panel = root.querySelector('#scalePanel');
        panel.hidden = !panel.hidden;
      }
      const scaleBtn = e.target.closest('.scale button');
      if (scaleBtn) {
        const key = scaleBtn.closest('[data-scale]').dataset.scale;
        const val = Number(scaleBtn.dataset.val);
        draft[key] = draft[key] === val ? null : val;
        renderStatus();
        schedule();
      }
      return;
    }

    const act = el.dataset.act;

    if (act === 'menu') { openMenu(); return; }
    if (act === 'back-today') { goDate(todayKey()); return; }

    if (act === 'add-task') { addTask(false); return; }

    if (act === 'add-idea') {
      const idea = newIdea('');
      draft.ideas.push(idea);
      renderIdeas();
      openWriter(idea.id);
      return;
    }

    if (act === 'cycle') {
      const row = el.closest('[data-task]');
      const task = draft.tasks.find((x) => x.id === row.dataset.task);
      if (!task) return;
      const next = STATUS_ORDER[(STATUS_ORDER.indexOf(task.status) + 1) % STATUS_ORDER.length];
      task.status = next;
      row.classList.toggle('done', next === 'done');
      el.className = `dot ${next}`;
      el.textContent = STATUS_GLYPH[next];
      row.querySelector('.stuck').hidden = !(next === 'half' || next === 'miss');
      schedule();
      return;
    }

    if (act === 'tag') {
      const row = el.closest('[data-task]');
      const task = draft.tasks.find((x) => x.id === row.dataset.task);
      if (!task) return;
      const picked = await pickTag(task.tags);
      if (!picked) return;
      if (picked === '__remove__') task.tags = [];
      else if (!task.tags.includes(picked)) task.tags.push(picked);
      renderTasks();
      schedule();
      return;
    }

    if (act === 'carry-take') {
      const row = el.closest('[data-carry]');
      const items = carryOver(date);
      const src = items.find((t) => t.id === row.dataset.carry);
      if (!src) return;
      draft.tasks.push(newTask(src.text, { tags: [...(src.tags || [])], carriedFrom: src.from }));
      draft.ignoredCarry.push(src.id);
      renderTasks();
      renderCarry();
      schedule();
      toast('已加到今天');
      return;
    }

    if (act === 'carry-skip') {
      const row = el.closest('[data-carry]');
      draft.ignoredCarry.push(row.dataset.carry);
      renderCarry();
      schedule();
    }
  }

  function addTask(focusNew) {
    const task = newTask('');
    draft.tasks.push(task);
    renderTasks();
    if (focusNew) {
      const inputs = root.querySelectorAll('[data-act="text"]');
      inputs[inputs.length - 1]?.focus();
    }
    schedule();
  }

  /* ================= 滑动 ================= */

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('textarea, input, .writer, .sheet, .sheet-backdrop, .modal-overlay')) return;
    sx = e.clientX;
    sy = e.clientY;
  }

  function onPointerUp(e) {
    if (sx == null) return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    sx = null;
    sy = null;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    goDate(shiftDay(date, dx < 0 ? 1 : -1));
  }

  function onWindowKey(e) {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.metaKey || e.ctrlKey) return;
    if (writer || sheetEl) return;
    if (e.key === 'ArrowLeft') goDate(shiftDay(date, -1));
    if (e.key === 'ArrowRight') goDate(shiftDay(date, 1));
  }
}
