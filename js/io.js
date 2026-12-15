/* 导出 / 导入 / 清除。JSON 全量备份是可恢复的唯一真相。 */

import { db } from './db.js';
import { state, saveSettings, init, DATA_VERSION } from './store.js';
import { formatDate, weekday, nowIso, todayKey } from './util.js';
import { confirmDialog, openModal, toast } from './ui.js';
import { charCount } from './facts.js';

const APP_ID = 'stillog';

export function buildBackup() {
  return {
    app: APP_ID,
    dataVersion: DATA_VERSION,
    exportedAt: nowIso(),
    counts: {
      entries: state.entries.length,
      weeklyReviews: state.weekly.size,
    },
    settings: { theme: state.settings.theme || 'auto' },
    entries: state.entries.map((e) => ({ ...e })),
    weeklyReviews: [...state.weekly.values()].map((w) => ({ ...w })),
  };
}

export function download(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function exportJson() {
  const data = buildBackup();
  const stamp = todayKey().replace(/-/g, '');
  download(`stillog-backup-${stamp}.json`, JSON.stringify(data, null, 2));
  await saveSettings({ lastExportAt: nowIso(), lastExportKind: 'json', lastBackupSummary: data.counts });
  toast(`已导出 ${data.counts.entries} 天记录`);
  return data;
}

/* ---------------- Markdown ---------------- */

const STATUS_MARK = { done: 'x', half: '~', miss: ' ', todo: ' ' };

function mdEntry(e) {
  const lines = [];
  lines.push(`## ${formatDate(e.date)} ${weekday(e.date)}`);
  lines.push('');

  const ideas = (e.ideas || []).filter((i) => String(i.text || '').trim());
  if (ideas.length) {
    lines.push('**想法**');
    for (const i of ideas) {
      const tags = (i.tags || []).length ? ` ${i.tags.map((t) => `#${t}`).join(' ')}` : '';
      const body = String(i.text).split('\n');
      lines.push(`- \`${i.time}\` ${body[0]}${tags}`);
      for (const extra of body.slice(1)) lines.push(`  ${extra}`);
    }
    lines.push('');
  }

  const tasks = (e.tasks || []).filter((t) => String(t.text || '').trim());
  if (tasks.length) {
    lines.push('**要做的事**');
    for (const t of tasks) {
      const mark = STATUS_MARK[t.status] || ' ';
      const blocker = t.blocker ? `（卡点：${t.blocker}）` : '';
      const tags = (t.tags || []).length ? ` ${t.tags.map((x) => `#${x}`).join(' ')}` : '';
      lines.push(`- [${mark}] ${t.text}${blocker}${tags}`);
    }
    lines.push('');
  }

  const meta = [];
  if (e.energy != null) meta.push(`精力 ${e.energy}/5`);
  if (e.mood != null) meta.push(`情绪 ${e.mood}/5`);
  if (meta.length) lines.push(`*${meta.join('　·　')}*`, '');

  lines.push('---', '');
  return lines.join('\n');
}

function mdWeekly(w) {
  const lines = [`## 周复盘 ${w.weekStart} 起`, ''];
  const f = w.autoFacts || {};
  if (f.daysRecorded != null) {
    lines.push(`- 记录 ${f.daysRecorded} 天，想法 ${f.ideaCount || 0} 条（${f.chars || 0} 字）`);
    if (f.stats?.total) lines.push(`- 事项：完成 ${f.stats.done} / ${f.stats.total}`);
    if (f.blockerGroups?.length) lines.push(`- 最常卡点：${f.blockerGroups.map((b) => `${b.text} ×${b.count}`).join('、')}`);
    lines.push('');
  }
  const a = w.answers || {};
  const q = (label, val) => {
    const v = String(val || '').trim();
    if (!v) return;
    lines.push(`**${label}**`);
    v.split('\n').forEach((l) => lines.push(`> ${l}`));
    lines.push('');
  };
  q('本周做对了什么', a.didRight);
  q('哪里反复卡住', a.repeatedBlockers);
  q('下周要减少什么、增加什么', a.nextWeekAdjust);
  lines.push('---', '');
  return lines.join('\n');
}

export function buildMarkdown() {
  const out = [];
  out.push('# Stillog 记录导出', '');
  out.push(`导出时间：${new Date().toLocaleString('zh-CN')}`);
  out.push(`记录天数：${state.entries.length}`);
  out.push('', '> 由 Stillog 生成。纯文本，不依赖任何工具即可阅读。', '', '---', '');

  const entries = [...state.entries].sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!entries.length) out.push('（还没有记录）', '');
  for (const e of entries) out.push(mdEntry(e));

  const weeks = [...state.weekly.values()].sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1));
  if (weeks.length) {
    out.push('# 周复盘', '');
    for (const w of weeks) out.push(mdWeekly(w));
  }
  return out.join('\n');
}

export async function exportMarkdown() {
  download(`stillog-${todayKey()}.md`, buildMarkdown(), 'text/markdown');
  await saveSettings({ lastExportAt: nowIso(), lastExportKind: 'markdown' });
  toast('已导出 Markdown');
}

/* ---------------- 导入 ---------------- */

export function validateBackup(data) {
  if (!data || typeof data !== 'object') return '文件内容不是 JSON 对象';
  if (data.app !== APP_ID) return '这不是 Stillog 的备份文件';
  if (!Array.isArray(data.entries) && !Array.isArray(data.weeklyReviews)) return '备份里没有可导入的记录';
  const ver = Number(data.dataVersion || data.schemaVersion || 1);
  if (ver > DATA_VERSION) return `备份来自更新的版本（v${ver}），当前应用支持 v${DATA_VERSION}`;
  return null;
}

export async function importFile(file, { mode = 'merge' } = {}) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    toast('文件不是合法 JSON', 'error');
    return;
  }
  const err = validateBackup(parsed);
  if (err) { toast(err, 'error'); return; }

  const incomingEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const incomingWeekly = Array.isArray(parsed.weeklyReviews) ? parsed.weeklyReviews : [];

  let ok;
  if (mode === 'replace') {
    ok = await openModal({
      title: '覆盖式导入',
      body: `<p>文件包含 <b>${incomingEntries.length}</b> 天记录、<b>${incomingWeekly}</b> 篇周复盘。</p>
        <p class="danger-text">本机现有的 ${state.entries.length} 天记录会先被清空。</p>`,
      confirmText: '覆盖导入',
      danger: true,
      requireType: '覆盖',
      requireHint: '请输入「覆盖」以确认',
    });
  } else {
    ok = await openModal({
      title: '合并导入',
      body: `<p>文件包含 <b>${incomingEntries.length}</b> 天记录、<b>${incomingWeekly}</b> 篇周复盘。</p>
        <p class="muted">当前已有 <b>${state.entries.length}</b> 天。同一天以更新时间较新的为准。</p>`,
      confirmText: '合并导入',
    });
  }
  if (!ok) return null;

  const res = await writeBackup(parsed, mode);
  await saveSettings({ lastImportAt: nowIso() });
  toast(`导入完成：写入 ${res.insertedEntries} 天、${res.insertedWeekly} 篇复盘`);
  return res;
}

export async function writeBackup(parsed, mode = 'merge') {
  const incomingEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const incomingWeekly = Array.isArray(parsed.weeklyReviews) ? parsed.weeklyReviews : [];

  if (mode === 'replace') {
    await db.clear('entries');
    await db.clear('weekly');
  }

  const existing = new Map(state.entries.map((e) => [e.date, e]));
  const toPut = [];
  for (const raw of incomingEntries) {
    if (!raw || !raw.date) continue;
    const old = existing.get(raw.date);
    if (old && String(old.updatedAt) >= String(raw.updatedAt)) continue;
    toPut.push({ ...raw, id: raw.id || `d_${raw.date}` });
  }
  if (toPut.length) await db.bulkPut('entries', toPut);

  const existingWeekly = new Map([...state.weekly.values()].map((w) => [w.weekStart, w]));
  const weeklyPut = [];
  for (const raw of incomingWeekly) {
    if (!raw || !raw.weekStart) continue;
    const old = existingWeekly.get(raw.weekStart);
    if (old && String(old.updatedAt) >= String(raw.updatedAt)) continue;
    weeklyPut.push({ ...raw, id: raw.id || `w_${raw.weekStart}` });
  }
  if (weeklyPut.length) await db.bulkPut('weekly', weeklyPut);

  // init() 会顺带把旧版本的记录迁移到 v2
  await init();
  return { insertedEntries: toPut.length, insertedWeekly: weeklyPut.length };
}

/* ---------------- 清除 ---------------- */

export async function clearAllData() {
  const step1 = await confirmDialog({
    title: '清除所有数据？',
    body: '<p>会删除本机所有想法、事项、标签与周复盘。此操作不可撤销。</p>',
    confirmText: '继续',
    danger: true,
  });
  if (!step1) return false;

  const step2 = await openModal({
    title: '再次确认',
    body: '<p class="danger-text">删除后无法恢复。建议先导出一次 JSON 备份。</p>',
    confirmText: '永久删除',
    danger: true,
    requireType: '删除',
  });
  if (!step2) return false;

  await db.clear('entries');
  await db.clear('weekly');
  await db.clear('settings');
  await db.clear('meta');
  toast('已清除所有数据');
  return true;
}

export { mdEntry, charCount };
