export const BACKUP_SCHEMA = 'pini_riyong_backup_v1';

export const SCOPES = {
  UNIFIED_160: {
    id: 'UNIFIED_160',
    label: '全部去重',
    shortLabel: '全部去重',
    subtitle: '毗尼50则与净行141愿合并去重（共160项）',
    fixedCount: 160,
  },
  PINI_50: {
    id: 'PINI_50',
    label: '毗尼日用',
    shortLabel: '毗尼50',
    subtitle: '《毗尼日用切要》读体见月集（50则）',
    fixedCount: 50,
  },
  JINGXING_141: {
    id: 'JINGXING_141',
    label: '华严净行品',
    shortLabel: '净行141',
    subtitle: '《大方广佛华严经·净行品第十一》141「当愿众生」偈',
    fixedCount: 141,
  },
  FAVORITES: {
    id: 'FAVORITES',
    label: '已收藏',
    shortLabel: '已收藏',
    subtitle: '个人星标常修偈咒（去重汇总）',
    fixedCount: null,
  },
};

export const DIFFICULTIES = {
  SIMPLE: {
    id: 'SIMPLE',
    label: '简单',
    order: 1,
    hint: '日常高频 · 易起正念',
  },
  MEDIUM: {
    id: 'MEDIUM',
    label: '中等',
    order: 2,
    hint: '对境摄心 · 兼持真言',
  },
  HARD: {
    id: 'HARD',
    label: '困难',
    order: 3,
    hint: '严净律仪 · 逆境深观',
  },
};

export const DIFFICULTY_LIST = [
  DIFFICULTIES.SIMPLE,
  DIFFICULTIES.MEDIUM,
  DIFFICULTIES.HARD,
];

export const REPORT_WINDOWS = {
  DAYS_7: {
    id: 'DAYS_7',
    label: '近7天',
    subtitle: '过去 7 日逐日修持',
    days: 7,
  },
  DAYS_30: {
    id: 'DAYS_30',
    label: '近30天 · 本月',
    subtitle: '过去 30 日逐日修持',
    days: 30,
  },
  YEAR_365: {
    id: 'YEAR_365',
    label: '近一年 · 本年',
    subtitle: '过去 365 日 · 12 个月度汇总',
    days: 365,
  },
};

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function isValidISODate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function todayLocalISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODateUTC(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function formatUTCDateISO(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(dateStr, deltaDays) {
  const ms = parseISODateUTC(dateStr) + deltaDays * 86400000;
  return formatUTCDateISO(ms);
}

export function diffDaysISO(startDateStr, endDateStr) {
  return Math.round((parseISODateUTC(endDateStr) - parseISODateUTC(startDateStr)) / 86400000);
}

export function formatDateHuman(dateStr, todayStr) {
  if (!isValidISODate(dateStr)) return dateStr;
  const dt = new Date(parseISODateUTC(dateStr));
  const wk = WEEKDAY_NAMES[dt.getUTCDay()];
  if (todayStr && dateStr === todayStr) return `${dateStr} · 今天（${wk}）`;
  if (todayStr && dateStr === addDaysISO(todayStr, -1)) return `${dateStr} · 昨天（${wk}）`;
  if (todayStr && dateStr === addDaysISO(todayStr, 1)) return `${dateStr} · 明天（${wk}）`;
  return `${dateStr}（${wk}）`;
}

function daysInYearMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shiftYearMonth(year, month, deltaMonths) {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12 + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export function indexCatalog(raw) {
  if (!raw || !Array.isArray(raw.categories) || !Array.isArray(raw.items)) {
    throw new Error('典籍目录格式无效');
  }
  const categories = [...raw.categories].sort((a, b) => a.order - b.order);
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const items = raw.items.map((item) => ({
    ...item,
    subVowIds: Array.isArray(item.subVowIds) ? [...item.subVowIds] : [],
    parentPiniId: item.parentPiniId || null,
  }));
  const itemById = new Map(items.map((it) => [it.id, it]));
  const knownTrackingIds = new Set();
  for (const it of items) {
    knownTrackingIds.add(it.trackingId);
    for (const sid of it.subVowIds) knownTrackingIds.add(sid);
    if (it.parentPiniId) knownTrackingIds.add(it.parentPiniId);
  }

  const unifiedItems = items.filter((it) => it.inUnified);
  const pini50Items = items
    .filter((it) => it.inPini50)
    .sort((a, b) => (a.piniOrder || 0) - (b.piniOrder || 0));
  const jingxing141Items = items
    .filter((it) => it.inJingxing141)
    .sort((a, b) => (a.jingxingOrder || 0) - (b.jingxingOrder || 0));

  return {
    version: raw.version || 1,
    generatedFrom: raw.generatedFrom || {},
    categories,
    categoryById,
    items,
    itemById,
    knownTrackingIds,
    unifiedItems,
    pini50Items,
    jingxing141Items,
  };
}

export function isFavorite(item, preferences = {}) {
  return Boolean(preferences[item.trackingId]?.isFavorite);
}

export function effectiveDifficulty(item, preferences = {}) {
  const custom = preferences[item.trackingId]?.customDifficulty;
  return custom && DIFFICULTIES[custom] ? custom : item.defaultDifficulty;
}

export function hasCustomDifficulty(item, preferences = {}) {
  const custom = preferences[item.trackingId]?.customDifficulty;
  return Boolean(custom && DIFFICULTIES[custom] && custom !== item.defaultDifficulty);
}

export function itemsForScope(catalog, scope, preferences = {}) {
  switch (scope) {
    case 'PINI_50':
      return catalog.pini50Items;
    case 'JINGXING_141':
      return catalog.jingxing141Items;
    case 'FAVORITES': {
      const favUnified = catalog.unifiedItems.filter((it) => isFavorite(it, preferences));
      const coveredParents = new Set(favUnified.map((it) => it.id));
      const favSubVows = catalog.items.filter(
        (it) =>
          !it.inUnified &&
          it.parentPiniId != null &&
          !coveredParents.has(it.parentPiniId) &&
          isFavorite(it, preferences)
      );
      return [...favUnified, ...favSubVows];
    }
    case 'UNIFIED_160':
    default:
      return catalog.unifiedItems;
  }
}

export function numberTag(item, scope = 'UNIFIED_160') {
  const p = item.piniOrder != null ? String(item.piniOrder).padStart(2, '0') : null;
  const j = item.jingxingOrder != null ? String(item.jingxingOrder).padStart(3, '0') : null;
  if (scope === 'PINI_50') return `毗尼 #${p || '--'}`;
  if (scope === 'JINGXING_141') return `净行 #${j || '---'}`;
  if (item.inPini50 && item.jingxingOrder != null) return `毗尼#${p} · 净行#${j}`;
  if (item.inPini50 && item.subVowIds.length > 0) return `毗尼#${p} · 含${item.subVowIds.length}愿`;
  if (item.inPini50) return `毗尼 #${p}`;
  if (item.inJingxing141) return `净行 #${j}`;
  return item.id;
}

export function sourceBadgeLabel(item) {
  if (item.source === 'BOTH') return '两典共有';
  if (item.source === 'PINI') return '毗尼日用';
  return '华严净行';
}

export function effectiveMantra(catalog, item) {
  if (item.mantra && item.mantra.trim()) {
    return { mantra: item.mantra.trim(), inherited: false };
  }
  if (item.trackingId && item.trackingId !== item.id) {
    const linked = catalog.itemById.get(item.trackingId);
    if (linked && linked.mantra && linked.mantra.trim()) {
      return { mantra: linked.mantra.trim(), inherited: true, fromTitle: linked.title };
    }
  }
  return { mantra: '', inherited: false };
}

export function effectiveCountOnDate(item, dayCounts = {}) {
  if (!dayCounts) return 0;
  const direct = dayCounts[item.trackingId] || 0;
  if (item.subVowIds && item.subVowIds.length > 0) {
    let subTotal = 0;
    for (const sid of item.subVowIds) {
      subTotal += dayCounts[sid] || 0;
    }
    return direct + subTotal;
  }
  if (item.parentPiniId) {
    return direct + (dayCounts[item.parentPiniId] || 0);
  }
  return direct;
}

function cleanDayCounts(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    const n = Math.floor(Number(v) || 0);
    if (n > 0) out[k] = Math.min(9999, n);
  }
  return out;
}

export function mutateCountByDelta(catalog, item, dayCounts = {}, delta = 1) {
  const step = Math.trunc(Number(delta) || 0);
  const next = cleanDayCounts(dayCounts);
  if (step === 0) return next;

  if (step > 0) {
    next[item.trackingId] = Math.min(9999, (next[item.trackingId] || 0) + step);
    return cleanDayCounts(next);
  }

  let remaining = -step;
  while (remaining > 0) {
    if ((next[item.trackingId] || 0) > 0) {
      next[item.trackingId] -= 1;
      remaining -= 1;
      continue;
    }
    if (item.subVowIds && item.subVowIds.length > 0) {
      const nonZeroSub = [...item.subVowIds].reverse().find((sid) => (next[sid] || 0) > 0);
      if (nonZeroSub) {
        next[nonZeroSub] -= 1;
        remaining -= 1;
        continue;
      }
    }
    if (item.parentPiniId && (next[item.parentPiniId] || 0) > 0) {
      const parentItem = catalog.itemById.get(item.parentPiniId);
      next[item.parentPiniId] -= 1;
      if (parentItem && Array.isArray(parentItem.subVowIds)) {
        for (const siblingId of parentItem.subVowIds) {
          if (siblingId !== item.trackingId) {
            next[siblingId] = Math.min(9999, (next[siblingId] || 0) + 1);
          }
        }
      }
      remaining -= 1;
      continue;
    }
    break;
  }

  return cleanDayCounts(next);
}

export function setExactEffectiveCount(catalog, item, dayCounts = {}, targetCount = 0) {
  const clamped = Math.max(0, Math.min(9999, Math.floor(Number(targetCount) || 0)));
  const current = effectiveCountOnDate(item, dayCounts);
  if (clamped === current) return cleanDayCounts(dayCounts);
  return mutateCountByDelta(catalog, item, dayCounts, clamped - current);
}

export function filterPracticeItems(catalog, scopeItems, filters = {}, dayCounts = {}, preferences = {}) {
  const query = (filters.query || '').trim().toLowerCase();
  const category = filters.category || 'ALL';
  const difficulty = filters.difficulty || 'ALL';
  const completion = filters.completion || 'ALL';

  return scopeItems.filter((item) => {
    if (category !== 'ALL' && item.category !== category) return false;
    if (difficulty !== 'ALL' && effectiveDifficulty(item, preferences) !== difficulty) return false;
    const count = effectiveCountOnDate(item, dayCounts);
    if (completion === 'DONE' && count <= 0) return false;
    if (completion === 'TODO' && count > 0) return false;

    if (query) {
      const mantraObj = effectiveMantra(catalog, item);
      const haystack = [
        item.title,
        item.occasion,
        item.verse,
        mantraObj.mantra,
        item.vinayaNote,
        item.mindfulnessTip,
        item.crossRefNote,
        numberTag(item, 'UNIFIED_160'),
        item.piniOrder != null ? String(item.piniOrder) : '',
        item.jingxingOrder != null ? String(item.jingxingOrder) : '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function summarizeItemsOnDate(items, dayCounts = {}) {
  let practicedItems = 0;
  let totalRepetitions = 0;
  for (const item of items) {
    const c = effectiveCountOnDate(item, dayCounts);
    if (c > 0) {
      practicedItems += 1;
      totalRepetitions += c;
    }
  }
  return {
    totalItems: items.length,
    practicedItems,
    totalRepetitions,
    coverageFraction: items.length > 0 ? practicedItems / items.length : 0,
  };
}

export function computeDailyOverview(
  catalog,
  scope,
  dateStr,
  logsByDate = {},
  preferences = {},
  filters = {}
) {
  const rawScopeItems = itemsForScope(catalog, scope, preferences);
  const dayCounts = logsByDate[dateStr] || {};
  const hasSubFilter =
    Boolean((filters.query || '').trim()) ||
    (filters.difficulty && filters.difficulty !== 'ALL') ||
    (filters.completion && filters.completion !== 'ALL');

  const scopeItems = hasSubFilter
    ? filterPracticeItems(
        catalog,
        rawScopeItems,
        {
          query: filters.query || '',
          category: 'ALL',
          difficulty: filters.difficulty || 'ALL',
          completion: filters.completion || 'ALL',
        },
        dayCounts,
        preferences
      )
    : rawScopeItems;

  const overall = summarizeItemsOnDate(scopeItems, dayCounts);

  const scenes = catalog.categories.map((cat) => {
    const catItems = scopeItems.filter((it) => it.category === cat.id);
    return {
      category: cat,
      ...summarizeItemsOnDate(catItems, dayCounts),
    };
  });

  return {
    date: dateStr,
    scope,
    ...overall,
    scenes,
  };
}

export function computeFilteredPracticeCounts(
  catalog,
  scope,
  dateStr,
  filters = {},
  logsByDate = {},
  preferences = {}
) {
  const dayCounts = logsByDate[dateStr] || {};
  const query = filters.query || '';
  const category = filters.category || 'ALL';
  const difficulty = filters.difficulty || 'ALL';
  const completion = filters.completion || 'ALL';

  const scopeCounts = {};
  for (const sId of ['UNIFIED_160', 'PINI_50', 'JINGXING_141', 'FAVORITES']) {
    const rawItems = itemsForScope(catalog, sId, preferences);
    scopeCounts[sId] = filterPracticeItems(
      catalog,
      rawItems,
      { query, category: 'ALL', difficulty, completion },
      dayCounts,
      preferences
    ).length;
  }

  const scopeItems = itemsForScope(catalog, scope, preferences);

  const difficultyCounts = {};
  for (const diffKey of ['ALL', 'SIMPLE', 'MEDIUM', 'HARD']) {
    difficultyCounts[diffKey] = filterPracticeItems(
      catalog,
      scopeItems,
      { query, category, difficulty: diffKey, completion },
      dayCounts,
      preferences
    ).length;
  }

  const completionCounts = {};
  for (const compKey of ['ALL', 'DONE', 'TODO']) {
    completionCounts[compKey] = filterPracticeItems(
      catalog,
      scopeItems,
      { query, category, difficulty, completion: compKey },
      dayCounts,
      preferences
    ).length;
  }

  const sceneOverview = computeDailyOverview(
    catalog,
    scope,
    dateStr,
    logsByDate,
    preferences,
    { query, difficulty, completion }
  );

  const filteredItems = filterPracticeItems(
    catalog,
    scopeItems,
    { query, category, difficulty, completion },
    dayCounts,
    preferences
  );

  const bannerSummary = summarizeItemsOnDate(filteredItems, dayCounts);

  return {
    scopeCounts,
    difficultyCounts,
    completionCounts,
    sceneOverview,
    filteredItems,
    bannerSummary,
  };
}

function heatmapLevel(count) {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 7) return 2;
  if (count <= 20) return 3;
  return 4;
}

export function buildReport(catalog, options = {}) {
  const windowId = REPORT_WINDOWS[options.windowId] ? options.windowId : 'DAYS_7';
  const win = REPORT_WINDOWS[windowId];
  const scope = SCOPES[options.scope] ? options.scope : 'UNIFIED_160';
  const anchorDate = isValidISODate(options.anchorDate) ? options.anchorDate : todayLocalISO();
  const logsByDate = options.logsByDate || {};
  const preferences = options.preferences || {};

  const scopeItems = itemsForScope(catalog, scope, preferences);
  const startDate = addDaysISO(anchorDate, -(win.days - 1));

  // Totals per item across [startDate..anchorDate]
  const itemTotals = new Map();
  let activeDays = 0;

  for (let d = 0; d < win.days; d += 1) {
    const dt = addDaysISO(startDate, d);
    const dayMap = logsByDate[dt];
    if (!dayMap) continue;
    let dayHasAny = false;
    for (const item of scopeItems) {
      const c = effectiveCountOnDate(item, dayMap);
      if (c > 0) {
        dayHasAny = true;
        itemTotals.set(item.id, (itemTotals.get(item.id) || 0) + c);
      }
    }
    if (dayHasAny) activeDays += 1;
  }

  let totalPracticeCount = 0;
  for (const v of itemTotals.values()) totalPracticeCount += v;
  const uniquePracticedCount = itemTotals.size;

  // Global active dates for this scope (for current & longest streak)
  const activeDatesSet = new Set();
  for (const [dt, dayMap] of Object.entries(logsByDate)) {
    if (!isValidISODate(dt) || dt > anchorDate || !dayMap) continue;
    if (scopeItems.some((item) => effectiveCountOnDate(item, dayMap) > 0)) {
      activeDatesSet.add(dt);
    }
  }

  let longestStreak = 0;
  const sortedActive = [...activeDatesSet].sort();
  let run = 0;
  let prevDate = null;
  for (const dt of sortedActive) {
    if (prevDate && addDaysISO(prevDate, 1) === dt) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevDate = dt;
  }

  let currentStreak = 0;
  const yesterday = addDaysISO(anchorDate, -1);
  let cursor = activeDatesSet.has(anchorDate)
    ? anchorDate
    : activeDatesSet.has(yesterday)
      ? yesterday
      : null;
  while (cursor && activeDatesSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysISO(cursor, -1);
  }

  // Trend buckets: 7 daily, 30 daily, or 12 monthly
  const buckets = [];
  if (windowId === 'DAYS_7' || windowId === 'DAYS_30') {
    for (let i = 0; i < win.days; i += 1) {
      const dt = addDaysISO(startDate, i);
      const dayMap = logsByDate[dt];
      let dayTotal = 0;
      let dayUnique = 0;
      if (dayMap) {
        for (const item of scopeItems) {
          const c = effectiveCountOnDate(item, dayMap);
          if (c > 0) {
            dayTotal += c;
            dayUnique += 1;
          }
        }
      }
      const [, mm, dd] = dt.split('-').map(Number);
      buckets.push({
        key: dt,
        label: windowId === 'DAYS_7' ? `${mm}/${dd}` : String(dd),
        fullLabel: `${dt}（${mm}月${dd}日）`,
        count: dayTotal,
        uniqueItems: dayUnique,
      });
    }
  } else {
    const [ay, am] = anchorDate.split('-').map(Number);
    for (let offset = 11; offset >= 0; offset -= 1) {
      const { year, month } = shiftYearMonth(ay, am, -offset);
      const maxDay = daysInYearMonth(year, month);
      const ymPrefix = `${year}-${String(month).padStart(2, '0')}`;
      const mStart = `${ymPrefix}-01`;
      const mEndRaw = `${ymPrefix}-${String(maxDay).padStart(2, '0')}`;
      const mEnd = mEndRaw > anchorDate ? anchorDate : mEndRaw;
      let monthTotal = 0;
      const monthUniqueIds = new Set();

      if (mStart <= mEnd) {
        const span = diffDaysISO(mStart, mEnd);
        for (let k = 0; k <= span; k += 1) {
          const dt = addDaysISO(mStart, k);
          if (dt < startDate) continue;
          const dayMap = logsByDate[dt];
          if (!dayMap) continue;
          for (const item of scopeItems) {
            const c = effectiveCountOnDate(item, dayMap);
            if (c > 0) {
              monthTotal += c;
              monthUniqueIds.add(item.id);
            }
          }
        }
      }
      buckets.push({
        key: ymPrefix,
        label: `${month}月`,
        fullLabel: `${year}年${month}月`,
        count: monthTotal,
        uniqueItems: monthUniqueIds.size,
      });
    }
  }

  // 30-day mindfulness heatmap ending at anchorDate
  const heatmapStart = addDaysISO(anchorDate, -29);
  const heatmap30 = [];
  for (let i = 0; i < 30; i += 1) {
    const dt = addDaysISO(heatmapStart, i);
    const dayMap = logsByDate[dt];
    let dayTotal = 0;
    let dayUnique = 0;
    if (dayMap) {
      for (const item of scopeItems) {
        const c = effectiveCountOnDate(item, dayMap);
        if (c > 0) {
          dayTotal += c;
          dayUnique += 1;
        }
      }
    }
    heatmap30.push({
      date: dt,
      count: dayTotal,
      uniqueItems: dayUnique,
      level: heatmapLevel(dayTotal),
    });
  }

  // Difficulty breakdown (respects customDifficulty overrides)
  const byDifficulty = DIFFICULTY_LIST.map((diff) => {
    const matching = scopeItems.filter((it) => effectiveDifficulty(it, preferences) === diff.id);
    let practiced = 0;
    let countSum = 0;
    for (const it of matching) {
      const c = itemTotals.get(it.id) || 0;
      if (c > 0) {
        practiced += 1;
        countSum += c;
      }
    }
    return {
      difficulty: diff,
      totalItems: matching.length,
      practicedItems: practiced,
      totalCount: countSum,
      coverageFraction: matching.length > 0 ? practiced / matching.length : 0,
    };
  });

  // 7 Daily-life scenes breakdown
  const byCategory = catalog.categories.map((cat) => {
    const matching = scopeItems.filter((it) => it.category === cat.id);
    let practiced = 0;
    let countSum = 0;
    for (const it of matching) {
      const c = itemTotals.get(it.id) || 0;
      if (c > 0) {
        practiced += 1;
        countSum += c;
      }
    }
    return {
      category: cat,
      totalItems: matching.length,
      practicedItems: practiced,
      totalCount: countSum,
      coverageFraction: matching.length > 0 ? practiced / matching.length : 0,
    };
  });

  // Top practiced items
  const topItems = scopeItems
    .map((it) => ({ item: it, count: itemTotals.get(it.id) || 0 }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.item.id.localeCompare(b.item.id))
    .slice(0, 8);

  // Unpracticed suggestions (favorites first, then easier difficulty)
  const unpracticedSuggestions = scopeItems
    .filter((it) => (itemTotals.get(it.id) || 0) === 0)
    .sort((a, b) => {
      const favDiff = Number(isFavorite(b, preferences)) - Number(isFavorite(a, preferences));
      if (favDiff !== 0) return favDiff;
      const diffOrder =
        DIFFICULTIES[effectiveDifficulty(a, preferences)].order -
        DIFFICULTIES[effectiveDifficulty(b, preferences)].order;
      if (diffOrder !== 0) return diffOrder;
      return a.id.localeCompare(b.id);
    })
    .slice(0, 6);

  return {
    window: win,
    scope,
    anchorDate,
    startDate,
    totalScopeItems: scopeItems.length,
    uniquePracticedCount,
    coverageFraction: scopeItems.length > 0 ? uniquePracticedCount / scopeItems.length : 0,
    totalPracticeCount,
    activeDays,
    currentStreakDays: currentStreak,
    longestStreakDays: longestStreak,
    buckets,
    heatmap30,
    byDifficulty,
    byCategory,
    topItems,
    unpracticedSuggestions,
  };
}

export function encodeBackup(logsByDate = {}, preferences = {}, exportedAtDate = todayLocalISO()) {
  const dailyLogs = [];
  for (const date of Object.keys(logsByDate).sort()) {
    if (!isValidISODate(date)) continue;
    const dayMap = logsByDate[date] || {};
    for (const trackingId of Object.keys(dayMap).sort()) {
      const count = Math.floor(Number(dayMap[trackingId]) || 0);
      if (count > 0 && trackingId) {
        dailyLogs.push({ date, trackingId, count: Math.min(9999, count) });
      }
    }
  }

  const prefEntries = [];
  for (const trackingId of Object.keys(preferences).sort()) {
    const pref = preferences[trackingId];
    if (!pref || !trackingId) continue;
    const customDifficulty =
      pref.customDifficulty && DIFFICULTIES[pref.customDifficulty] ? pref.customDifficulty : null;
    const fav = Boolean(pref.isFavorite);
    if (!customDifficulty && !fav) continue;
    const obj = { trackingId, isFavorite: fav };
    if (customDifficulty) obj.customDifficulty = customDifficulty;
    prefEntries.push(obj);
  }

  return JSON.stringify(
    {
      schema: BACKUP_SCHEMA,
      exportedAtDate: isValidISODate(exportedAtDate) ? exportedAtDate : todayLocalISO(),
      dailyLogs,
      preferences: prefEntries,
    },
    null,
    2
  );
}

export function decodeBackup(jsonText, catalog = null) {
  let root;
  try {
    root = JSON.parse(jsonText);
  } catch {
    throw new Error('JSON 解析失败，请检查备份文件内容是否完整');
  }
  if (!root || typeof root !== 'object' || root.schema !== BACKUP_SCHEMA) {
    throw new Error(`不支持的备份格式：${root?.schema || '缺少 schema'}（需为 ${BACKUP_SCHEMA}）`);
  }

  const exportedAtDate = isValidISODate(root.exportedAtDate) ? root.exportedAtDate : todayLocalISO();
  const logsArr = Array.isArray(root.dailyLogs) ? root.dailyLogs : [];
  const prefsArr = Array.isArray(root.preferences) ? root.preferences : [];

  const dailyLogs = [];
  let skippedCount = 0;

  for (const entry of logsArr) {
    if (!entry || typeof entry !== 'object') continue;
    const date = String(entry.date || '').trim();
    const trackingId = String(entry.trackingId || '').trim();
    const count = Math.floor(Number(entry.count) || 0);
    if (!isValidISODate(date) || !trackingId || count <= 0) {
      skippedCount += 1;
      continue;
    }
    if (catalog && !catalog.knownTrackingIds.has(trackingId)) {
      skippedCount += 1;
      continue;
    }
    dailyLogs.push({ date, trackingId, count: Math.min(9999, count) });
  }

  const preferences = [];
  for (const entry of prefsArr) {
    if (!entry || typeof entry !== 'object') continue;
    const trackingId = String(entry.trackingId || '').trim();
    if (!trackingId) continue;
    if (catalog && !catalog.knownTrackingIds.has(trackingId)) {
      skippedCount += 1;
      continue;
    }
    const rawDiff = entry.customDifficulty ? String(entry.customDifficulty).trim() : null;
    const customDifficulty = rawDiff && DIFFICULTIES[rawDiff] ? rawDiff : null;
    const fav = Boolean(entry.isFavorite);
    if (!customDifficulty && !fav) continue;
    preferences.push({ trackingId, customDifficulty, isFavorite: fav });
  }

  return {
    schema: BACKUP_SCHEMA,
    exportedAtDate,
    dailyLogs,
    preferences,
    skippedCount,
  };
}

export function applyBackupSnapshot(currentState, snapshot, mode = 'merge_max') {
  const nextLogs = {};
  const nextPrefs = {};

  if (mode !== 'replace') {
    for (const [dt, dayMap] of Object.entries(currentState.logsByDate || {})) {
      if (!isValidISODate(dt)) continue;
      const cleaned = cleanDayCounts(dayMap);
      if (Object.keys(cleaned).length > 0) nextLogs[dt] = cleaned;
    }
    for (const [tid, pref] of Object.entries(currentState.preferences || {})) {
      if (!pref) continue;
      nextPrefs[tid] = {
        customDifficulty:
          pref.customDifficulty && DIFFICULTIES[pref.customDifficulty]
            ? pref.customDifficulty
            : null,
        isFavorite: Boolean(pref.isFavorite),
      };
    }
  }

  for (const log of snapshot.dailyLogs || []) {
    if (!nextLogs[log.date]) nextLogs[log.date] = {};
    const prev = nextLogs[log.date][log.trackingId] || 0;
    if (mode === 'merge_add') {
      nextLogs[log.date][log.trackingId] = Math.min(9999, prev + log.count);
    } else if (mode === 'replace') {
      nextLogs[log.date][log.trackingId] = Math.min(9999, Math.max(prev, log.count));
    } else {
      // merge_max (default, matches Android merge semantics)
      nextLogs[log.date][log.trackingId] = Math.min(9999, Math.max(prev, log.count));
    }
  }

  for (const pref of snapshot.preferences || []) {
    const existing = nextPrefs[pref.trackingId];
    if (!existing || mode === 'replace') {
      nextPrefs[pref.trackingId] = {
        customDifficulty: pref.customDifficulty || null,
        isFavorite: Boolean(pref.isFavorite),
      };
    } else {
      nextPrefs[pref.trackingId] = {
        customDifficulty: pref.customDifficulty || existing.customDifficulty || null,
        isFavorite: Boolean(existing.isFavorite || pref.isFavorite),
      };
    }
  }

  // Prune empty preference entries
  for (const [tid, pref] of Object.entries(nextPrefs)) {
    if (!pref.customDifficulty && !pref.isFavorite) {
      delete nextPrefs[tid];
    }
  }

  return {
    logsByDate: nextLogs,
    preferences: nextPrefs,
  };
}
