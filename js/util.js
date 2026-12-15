/* 通用工具：日期、字符串、id。所有日期均按本地时区，格式 YYYY-MM-DD。 */

export const pad2 = (n) => String(n).padStart(2, '0');

export function toKey(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function fromKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export const todayKey = () => toKey(new Date());

export function shiftDay(key, delta) {
  const d = fromKey(key);
  d.setDate(d.getDate() + delta);
  return toKey(d);
}

export const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekday(key) {
  return WEEKDAY_CN[fromKey(key).getDay()];
}

export function formatDate(key) {
  const d = fromKey(key);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatShort(key) {
  const d = fromKey(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatMonth(key) {
  const d = fromKey(key);
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

export function relLabel(key) {
  const t = todayKey();
  if (key === t) return '今天';
  if (key === shiftDay(t, -1)) return '昨天';
  if (key === shiftDay(t, 1)) return '明天';
  return formatShort(key);
}

export function nowTime() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export const uid = (prefix = 'id') =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function debounce(fn, ms = 350) {
  let t = null;
  const wrapped = (...args) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => { t = null; fn(...args); }, ms);
  };
  wrapped.cancel = () => { if (t) clearTimeout(t); t = null; };
  wrapped.flush = (...args) => { if (t) { clearTimeout(t); t = null; fn(...args); } };
  return wrapped;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* 周一为一周第一天 */
export function startOfWeek(key) {
  const d = fromKey(key);
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return toKey(d);
}

export function weekKeys(weekStart) {
  return Array.from({ length: 7 }, (_, i) => shiftDay(weekStart, i));
}

export function weekRangeLabel(weekStart) {
  const end = shiftDay(weekStart, 6);
  const a = fromKey(weekStart), b = fromKey(end);
  return `${a.getMonth() + 1}月${a.getDate()}日 – ${b.getMonth() + 1}月${b.getDate()}日`;
}

export function monthStart(key) {
  const d = fromKey(key);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
}

export function monthOf(key) {
  return String(key).slice(0, 7);
}

export function shiftMonth(key, delta) {
  const d = fromKey(key);
  const nd = new Date(d.getFullYear(), d.getMonth() + delta, 1);
  return toKey(nd);
}

export function monthKeys(key) {
  const d = fromKey(key);
  const y = d.getFullYear(), m = d.getMonth();
  const days = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: days }, (_, i) => `${y}-${pad2(m + 1)}-${pad2(i + 1)}`);
}

export function monthDays(key) {
  const d = fromKey(key);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/* 拆分标签输入："#工作 家庭，读书" -> ['工作','家庭','读书'] */
export function parseTags(input) {
  return String(input || '')
    .split(/[\s,，、;；]+/)
    .map((t) => t.replace(/^#+/, '').trim())
    .filter(Boolean);
}
