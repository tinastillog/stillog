/* 事实计算：周复盘 / 月回顾的「事实提示」由程序算，结论由人下。 */

import { weekKeys, monthOf } from './util.js';

/** 去掉空格和换行后的字符数（中文一个字算一个）。 */
export function charCount(text) {
  return String(text || '').replace(/\s/g, '').length;
}

export function ideaChars(idea) {
  return charCount(idea?.text);
}

export function entryChars(e) {
  return (e?.ideas || []).reduce((sum, i) => sum + charCount(i.text), 0);
}

export function entryText(e) {
  if (!e) return '';
  return [
    ...(e.ideas || []).map((i) => i.text),
    ...(e.tasks || []).map((t) => `${t.text} ${t.blocker || ''}`),
  ].filter(Boolean).join('\n');
}

export function entryTagSet(e) {
  const set = new Set();
  for (const i of e?.ideas || []) for (const t of i.tags || []) set.add(t);
  for (const t of e?.tasks || []) for (const x of t.tags || []) set.add(x);
  return set;
}

export function topTags(entries, limit = 8) {
  const m = new Map();
  for (const e of entries) for (const t of entryTagSet(e)) m.set(t, (m.get(t) || 0) + 1);
  return [...m.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

export function normText(s) {
  return String(s || '')
    .replace(/[\s，。、！？；：“”‘’"'~～…—\-_/\\（）()【】\[\],.!?;:]/g, '')
    .toLowerCase();
}

/** 把一组 {text,date} 归一化后统计重复项，返回出现 ≥2 次的条目。 */
export function repeatedItems(items, limit = 5) {
  const m = new Map();
  for (const { text, date } of items) {
    const key = normText(text);
    if (!key || key.length < 2) continue;
    if (!m.has(key)) m.set(key, { text: String(text).trim(), count: 0, dates: [] });
    const rec = m.get(key);
    rec.count += 1;
    if (date) rec.dates.push(date);
  }
  return [...m.values()]
    .filter((r) => r.count > 1)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/** 卡点排行：按出现次数排序，包含只出现 1 次的（周复盘要让人看见本周的卡点）。 */
export function topBlockers(blockers, limit = 3) {
  const m = new Map();
  for (const { text } of blockers) {
    const key = normText(text);
    if (!key) continue;
    if (!m.has(key)) m.set(key, { text: String(text).trim(), count: 0 });
    m.get(key).count += 1;
  }
  return [...m.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

function taskStats(entries) {
  let total = 0, done = 0, half = 0, miss = 0, todo = 0;
  for (const e of entries) {
    for (const t of e.tasks || []) {
      if (!String(t.text || '').trim()) continue;
      total += 1;
      if (t.status === 'done') done += 1;
      else if (t.status === 'half') half += 1;
      else if (t.status === 'miss') miss += 1;
      else todo += 1;
    }
  }
  return { total, done, half, miss, todo };
}

/** 卡点：来自「做了一半 / 没做」的事项。 */
export function blockersOf(entries) {
  const out = [];
  for (const e of entries) {
    for (const t of e.tasks || []) {
      const b = String(t.blocker || '').trim();
      if (b) out.push({ text: b, date: e.date, task: t.text });
    }
  }
  return out;
}

export function weeklyFacts(entries, weekStart) {
  const keys = weekKeys(weekStart);
  const inWeek = entries.filter((e) => keys.includes(e.date));

  const ideas = inWeek.flatMap((e) => (e.ideas || []).filter((i) => String(i.text || '').trim()));
  const chars = ideas.reduce((s, i) => s + charCount(i.text), 0);
  const stats = taskStats(inWeek);
  const blockers = blockersOf(inWeek);
  const blockerGroups = topBlockers(blockers, 4);

  const lowEnergy = inWeek
    .filter((e) => e.energy != null && e.energy <= 2)
    .map((e) => ({ date: e.date, value: e.energy }));
  const lowMood = inWeek
    .filter((e) => e.mood != null && e.mood <= 2)
    .map((e) => ({ date: e.date, value: e.mood }));

  const daysRecorded = inWeek.filter((e) => (e.ideas || []).some((i) => String(i.text || '').trim()) || (e.tasks || []).some((t) => String(t.text || '').trim())).length;

  return {
    weekStart,
    weekEnd: keys[6],
    daysRecorded,
    ideaCount: ideas.length,
    chars,
    stats,
    topTags: topTags(inWeek),
    blockerGroups,
    blockerCount: blockers.length,
    repeatedBlockers: repeatedItems(blockers, 3),
    lowEnergy,
    lowMood,
    // 每一条卡点原话，供展开查看
    blockers,
  };
}

export function monthlyFacts(entries, weeklyReviews, anchorKey) {
  const month = monthOf(anchorKey);
  const inMonth = entries.filter((e) => String(e.date).startsWith(month));

  const ideas = inMonth.flatMap((e) => (e.ideas || []).filter((i) => String(i.text || '').trim()));
  const chars = ideas.reduce((s, i) => s + charCount(i.text), 0);
  const stats = taskStats(inMonth);
  const blockers = blockersOf(inMonth);

  const completedItems = inMonth.flatMap((e) =>
    (e.tasks || [])
      .filter((t) => t.status === 'done' && String(t.text || '').trim())
      .map((t) => ({ date: e.date, text: t.text.trim() }))
  );

  const unfinished = inMonth.flatMap((e) =>
    (e.tasks || [])
      .filter((t) => t.status !== 'done' && String(t.text || '').trim())
      .map((t) => ({ date: e.date, text: t.text.trim(), status: t.status, blocker: t.blocker || '' }))
  );

  const weeklyDone = (weeklyReviews || []).filter(
    (w) => String(w.weekStart).startsWith(month) && hasAnswers(w)
  ).length;

  const daysRecorded = inMonth.filter((e) =>
    (e.ideas || []).some((i) => String(i.text || '').trim()) || (e.tasks || []).some((t) => String(t.text || '').trim())
  ).length;

  return {
    month,
    totalDays: new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate(),
    daysRecorded,
    ideaCount: ideas.length,
    chars,
    stats,
    topTags: topTags(inMonth, 10),
    repeatedBlockers: repeatedItems(blockers, 4),
    blockerTop: topBlockers(blockers, 4),
    blockerCount: blockers.length,
    completedItems,
    unfinished,
    weeklyDone,
  };
}

export function hasAnswers(w) {
  const a = w?.answers || {};
  return Boolean(
    String(a.didRight || '').trim() ||
    String(a.repeatedBlockers || '').trim() ||
    String(a.nextWeekAdjust || '').trim()
  );
}
