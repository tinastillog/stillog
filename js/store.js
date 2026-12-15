/* 内存态 + 持久化：数据结构 v2（想法 + 事项），旧的 v1 记录在首次打开时自动迁移。 */

import { db, stampSchema } from './db.js';
import { nowIso, nowTime, todayKey, uid, shiftDay } from './util.js';

/** 数据结构版本（与 IndexedDB 结构版本分开，方便单独演进数据形状）。 */
export const DATA_VERSION = 2;

export const DEFAULT_SETTINGS = {
  id: 'settings',
  theme: 'auto',            // auto | light | dark
  lastExportAt: null,
  lastExportKind: null,     // json | markdown
  lastImportAt: null,
  lastBackupSummary: null,
  createdAt: null,
};

export const state = {
  ready: false,
  entries: [],
  byDate: new Map(),
  weekly: new Map(),
  settings: { ...DEFAULT_SETTINGS },
};

/* ---------------- 构造 ---------------- */

export function blankEntry(date) {
  const now = nowIso();
  return {
    id: `d_${date}`,
    date,
    schemaVersion: DATA_VERSION,
    ideas: [],                 // [{ id, time, text, tags[] }]
    tasks: [],                 // [{ id, text, status, blocker, tags[], carriedFrom? }]
    energy: null,              // 1-5
    mood: null,                // 1-5
    ignoredCarry: [],          // 昨天没做完、点过「算了」的事项 id
    isBackfilled: date !== todayKey(),
    createdAt: now,
    updatedAt: now,
  };
}

export function newIdea(text = '', tags = []) {
  return { id: uid('i'), time: nowTime(), text, tags: [...tags] };
}

export function newTask(text = '', extra = {}) {
  return { id: uid('t'), text, status: 'todo', blocker: '', tags: [], ...extra };
}

/* ---------------- 归一化 ---------------- */

export function normalizeEntry(raw) {
  if (!raw || !raw.date) return null;
  const base = blankEntry(raw.date);
  const e = { ...base, ...raw };
  e.ideas = (Array.isArray(raw.ideas) ? raw.ideas : []).map((i) => ({
    id: i.id || uid('i'),
    time: i.time || '12:00',
    text: String(i.text || ''),
    tags: Array.isArray(i.tags) ? i.tags.filter(Boolean) : [],
  }));
  e.tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).map((t) => ({
    id: t.id || uid('t'),
    text: String(t.text || ''),
    status: ['todo', 'done', 'half', 'miss'].includes(t.status) ? t.status : 'todo',
    blocker: String(t.blocker || ''),
    tags: Array.isArray(t.tags) ? t.tags.filter(Boolean) : [],
    carriedFrom: t.carriedFrom || null,
  }));
  e.ignoredCarry = Array.isArray(raw.ignoredCarry) ? raw.ignoredCarry : [];
  e.energy = raw.energy == null ? null : Number(raw.energy);
  e.mood = raw.mood == null ? null : Number(raw.mood);
  e.schemaVersion = DATA_VERSION;
  return e;
}

export function isEmptyEntry(e) {
  if (!e) return true;
  if ((e.ideas || []).some((i) => String(i.text || '').trim())) return false;
  if ((e.tasks || []).some((t) => String(t.text || '').trim())) return false;
  return e.energy == null && e.mood == null;
}

export function entryHasContent(e) {
  return !isEmptyEntry(e);
}

/* ---------------- v1 → v2 迁移 ---------------- */

function timeFromIso(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

function migrateV1(raw) {
  const r = raw.review || {};
  const ideas = [];

  const merged = [r.highlight, raw.mostImportant, r.blockerOrGain]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join('\n\n');
  if (merged) {
    ideas.push({
      id: uid('i'),
      time: timeFromIso(raw.createdAt) || '21:00',
      text: merged,
      tags: Array.isArray(raw.tags) ? [...raw.tags] : [],
    });
  }

  for (const n of raw.notes || []) {
    const text = String(n?.content || '').trim();
    if (!text) continue;
    ideas.push({
      id: n.id || uid('i'),
      time: n.time || '12:00',
      text,
      tags: Array.isArray(n.tags) ? [...n.tags] : [],
    });
  }

  ideas.sort((a, b) => String(a.time).localeCompare(String(b.time)));

  return {
    ideas,
    tasks: [],
    energy: r.energy == null ? null : Number(r.energy),
    mood: r.mood == null ? null : Number(r.mood),
  };
}

/* ---------------- 启动 ---------------- */

export async function init() {
  await stampSchema();

  const [rawEntries, weekly, settings] = await Promise.all([
    db.getAll('entries'),
    db.getAll('weekly'),
    db.get('settings', 'settings'),
  ]);

  const byDate = new Map();
  const toWrite = [];
  let migratedCount = 0;

  for (const raw of rawEntries || []) {
    if ((raw.schemaVersion || 1) >= DATA_VERSION) {
      byDate.set(raw.date, normalizeEntry(raw));
      continue;
    }
    const base = blankEntry(raw.date);
    const next = normalizeEntry({
      ...base,
      ...raw,
      ...migrateV1(raw),
      schemaVersion: DATA_VERSION,
      id: raw.id || `d_${raw.date}`,
      createdAt: raw.createdAt || base.createdAt,
      updatedAt: raw.updatedAt || base.updatedAt,
    });
    byDate.set(next.date, next);
    toWrite.push(next);
    migratedCount += 1;
  }

  // 旧字段「明天第一件事」→ 第二天的一条待办
  for (const raw of rawEntries || []) {
    if ((raw.schemaVersion || 1) >= DATA_VERSION) continue;
    const t = String(raw.review?.tomorrowFirst || '').trim();
    if (!t) continue;
    const targetKey = shiftDay(raw.date, 1);
    let target = byDate.get(targetKey);
    if (!target) {
      target = blankEntry(targetKey);
      byDate.set(targetKey, target);
      toWrite.push(target);
    }
    if (target.tasks.some((x) => x.text.trim() === t)) continue;
    target.tasks.push(newTask(t, { carriedFrom: raw.date }));
    if (!toWrite.includes(target)) toWrite.push(target);
  }

  if (toWrite.length) await db.bulkPut('entries', toWrite);

  state.entries = [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  state.byDate = byDate;

  state.weekly = new Map();
  (weekly || []).forEach((w) => {
    if (w && w.weekStart) state.weekly.set(w.weekStart, w);
  });

  state.settings = settings ? { ...DEFAULT_SETTINGS, ...settings } : { ...DEFAULT_SETTINGS, createdAt: nowIso() };
  if (!settings) await db.put('settings', state.settings);

  state.ready = true;
  state.migrated = migratedCount;
  return state;
}

/* ---------------- 读写 ---------------- */

export function getEntry(date) {
  return state.byDate.get(date) || null;
}

function remember(entry) {
  const idx = state.entries.findIndex((e) => e.id === entry.id);
  if (idx >= 0) state.entries[idx] = entry;
  else state.entries.push(entry);
  state.entries.sort((a, b) => (a.date < b.date ? 1 : -1));
  state.byDate.set(entry.date, entry);
}

export async function saveEntry(entry) {
  const next = normalizeEntry({ ...entry, updatedAt: nowIso() });
  next.createdAt = entry.createdAt || next.createdAt;
  await db.put('entries', next);
  remember(next);
  return next;
}

export async function deleteEntry(idOrDate) {
  const entry = state.entries.find((e) => e.id === idOrDate || e.date === idOrDate);
  if (!entry) return false;
  await db.remove('entries', entry.id);
  state.entries = state.entries.filter((e) => e.id !== entry.id);
  state.byDate.delete(entry.date);
  return true;
}

export function getWeekly(weekStart) {
  return state.weekly.get(weekStart) || null;
}

export function blankWeekly(weekStart) {
  const now = nowIso();
  return {
    id: `w_${weekStart}`,
    weekStart,
    schemaVersion: DATA_VERSION,
    autoFacts: {},
    answers: { didRight: '', repeatedBlockers: '', nextWeekAdjust: '' },
    createdAt: now,
    updatedAt: now,
  };
}

export async function saveWeekly(review) {
  const next = { ...review, updatedAt: nowIso() };
  await db.put('weekly', next);
  state.weekly.set(next.weekStart, next);
  return next;
}

export async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch, id: 'settings' };
  await db.put('settings', state.settings);
  return state.settings;
}

/* ---------------- 查询 ---------------- */

export function entriesSortedDesc() {
  return [...state.entries].sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function allTags() {
  const count = new Map();
  for (const e of state.entries) {
    const set = new Set();
    for (const i of e.ideas || []) for (const t of i.tags || []) set.add(t);
    for (const t of e.tasks || []) for (const x of t.tags || []) set.add(x);
    for (const t of set) count.set(t, (count.get(t) || 0) + 1);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag, n]) => ({ tag, count: n }));
}

export function weekReviewList() {
  return [...state.weekly.values()].sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1));
}

/** 昨天（或之前最近一天）里没做完、且没被忽略的事项。 */
export function carryOver(date) {
  const prevKey = shiftDay(date, -1);
  const prev = getEntry(prevKey);
  const today = getEntry(date);
  if (!prev) return [];
  const ignored = new Set(today?.ignoredCarry || []);
  return (prev.tasks || [])
    .filter((t) => String(t.text || '').trim() && t.status !== 'done' && !ignored.has(t.id))
    .map((t) => ({ ...t, from: prevKey }));
}
