import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BACKUP_SCHEMA,
  indexCatalog,
  itemsForScope,
  effectiveDifficulty,
  effectiveCountOnDate,
  mutateCountByDelta,
  setExactEffectiveCount,
  computeDailyOverview,
  computeFilteredPracticeCounts,
  buildReport,
  encodeBackup,
  decodeBackup,
  applyBackupSnapshot,
} from '../docs/core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const catalogRaw = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'docs', 'data', 'practices_catalog.json'), 'utf8')
);
const catalog = indexCatalog(catalogRaw);

test('canonical catalog has 50 Pini, 141 Jingxing, 160 unified items, and 7 scenes', () => {
  assert.equal(catalog.categories.length, 7);
  assert.equal(itemsForScope(catalog, 'PINI_50').length, 50);
  assert.equal(itemsForScope(catalog, 'JINGXING_141').length, 141);
  assert.equal(itemsForScope(catalog, 'UNIFIED_160').length, 160);

  for (let i = 1; i <= 50; i += 1) {
    const id = `pini_${String(i).padStart(2, '0')}`;
    const item = catalog.itemById.get(id);
    assert.ok(item, `Missing ${id}`);
    assert.ok(item.title.length > 0);
    assert.ok(item.verse.length > 0 || item.mantra.length > 0);
  }

  for (const pureId of ['pini_21', 'pini_23', 'pini_24']) {
    assert.ok(catalog.itemById.get(pureId).mantra.length > 0, `${pureId} should have mantra`);
  }

  for (let j = 1; j <= 141; j += 1) {
    const id = `jx_${String(j).padStart(3, '0')}`;
    const vow = catalog.itemById.get(id);
    assert.ok(vow, `Missing ${id}`);
    assert.match(vow.verse, /当愿众生/);
    const hanChars = [...vow.verse].filter((ch) => {
      const cp = ch.codePointAt(0);
      return (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf);
    });
    assert.equal(hanChars.length, 16, `Expected 16 Han chars in ${id}`);
  }
});

test('cross-scope 1-to-1 and multi-vow items never double-count', () => {
  const pini12 = catalog.itemById.get('pini_12'); // 净面
  const jx046 = catalog.itemById.get('jx_046'); // 以水洗面
  assert.equal(pini12.trackingId, 'pini_12');
  assert.equal(jx046.trackingId, 'pini_12');

  let dayMap = {};
  dayMap = mutateCountByDelta(catalog, pini12, dayMap, 2);
  dayMap = mutateCountByDelta(catalog, jx046, dayMap, 3);
  assert.equal(effectiveCountOnDate(pini12, dayMap), 5);
  assert.equal(effectiveCountOnDate(jx046, dayMap), 5);

  const logs = { '2026-04-20': dayMap };
  assert.equal(computeDailyOverview(catalog, 'UNIFIED_160', '2026-04-20', logs).totalRepetitions, 5);
  assert.equal(computeDailyOverview(catalog, 'PINI_50', '2026-04-20', logs).totalRepetitions, 5);
  assert.equal(computeDailyOverview(catalog, 'JINGXING_141', '2026-04-20', logs).totalRepetitions, 5);

  // Multi-vow parent/children: pini_04 <-> [jx_038, jx_036, jx_037]
  const pini04 = catalog.itemById.get('pini_04');
  const jx038 = catalog.itemById.get('jx_038');
  const jx036 = catalog.itemById.get('jx_036');
  const jx037 = catalog.itemById.get('jx_037');

  let multiDay = {};
  multiDay = mutateCountByDelta(catalog, jx038, multiDay, 2);
  multiDay = mutateCountByDelta(catalog, jx036, multiDay, 1);
  assert.equal(effectiveCountOnDate(pini04, multiDay), 3);

  multiDay = mutateCountByDelta(catalog, pini04, multiDay, 1);
  assert.equal(effectiveCountOnDate(jx038, multiDay), 3);
  assert.equal(effectiveCountOnDate(jx036, multiDay), 2);
  assert.equal(effectiveCountOnDate(jx037, multiDay), 1);

  // Setting exact count 0 on jx_038 unbundles parent count cleanly without losing siblings
  multiDay = setExactEffectiveCount(catalog, jx038, multiDay, 0);
  assert.equal(effectiveCountOnDate(jx038, multiDay), 0);
  assert.equal(effectiveCountOnDate(jx036, multiDay), 2);
  assert.equal(effectiveCountOnDate(jx037, multiDay), 1);
  assert.equal(effectiveCountOnDate(pini04, multiDay), 3);

  // Favorites scope deduplicates child vow when parent is already favorited
  const prefs = {
    pini_04: { isFavorite: true, customDifficulty: null },
    jx_038: { isFavorite: true, customDifficulty: null },
  };
  const favItems = itemsForScope(catalog, 'FAVORITES', prefs);
  assert.equal(favItems.length, 1);
  assert.equal(favItems[0].id, 'pini_04');
});

test('7d / 30d / 365d report analytics, streaks, and difficulty overrides compute accurately', () => {
  const logsByDate = {
    '2025-11-10': { pini_01: 4 },
    '2026-04-16': { pini_01: 2 },
    '2026-04-18': { pini_01: 1 },
    '2026-04-19': { pini_12: 3 },
    '2026-04-20': { pini_04: 2, jx_038: 1 },
  };
  const preferences = {
    pini_01: { customDifficulty: 'HARD', isFavorite: true },
  };

  assert.equal(effectiveDifficulty(catalog.itemById.get('pini_01'), preferences), 'HARD');

  const r7 = buildReport(catalog, {
    windowId: 'DAYS_7',
    scope: 'UNIFIED_160',
    anchorDate: '2026-04-20',
    logsByDate,
    preferences,
  });

  assert.equal(r7.buckets.length, 7);
  assert.equal(r7.uniquePracticedCount, 3); // pini_01, pini_12, pini_04
  assert.equal(r7.totalPracticeCount, 2 + 1 + 3 + 3); // 9
  assert.equal(r7.activeDays, 4);
  assert.equal(r7.currentStreakDays, 3); // Apr 18, 19, 20
  assert.equal(r7.longestStreakDays, 3);

  const hardRow = r7.byDifficulty.find((d) => d.difficulty.id === 'HARD');
  assert.ok(hardRow.practicedItems >= 1);
  assert.equal(hardRow.totalCount, 3); // pini_01 (2 + 1)

  const r30 = buildReport(catalog, {
    windowId: 'DAYS_30',
    scope: 'UNIFIED_160',
    anchorDate: '2026-04-20',
    logsByDate,
    preferences,
  });
  assert.equal(r30.buckets.length, 30);
  assert.equal(r30.heatmap30.length, 30);

  const r365 = buildReport(catalog, {
    windowId: 'YEAR_365',
    scope: 'UNIFIED_160',
    anchorDate: '2026-04-20',
    logsByDate,
    preferences,
  });
  assert.equal(r365.buckets.length, 12);
  assert.equal(r365.totalPracticeCount, 9 + 4); // includes 2025-11-10
  const novBucket = r365.buckets.find((b) => b.key === '2025-11');
  assert.ok(novBucket);
  assert.equal(novBucket.count, 4);
});

test('Android-compatible pini_riyong_backup_v1 JSON export/import round-trips cleanly', () => {
  const logs = {
    '2026-04-19': { pini_01: 2 },
    '2026-04-20': { pini_12: 7 },
  };
  const prefs = {
    pini_12: { customDifficulty: 'HARD', isFavorite: true },
  };

  const json = encodeBackup(logs, prefs, '2026-04-20');
  const rawObj = JSON.parse(json);
  assert.equal(rawObj.schema, BACKUP_SCHEMA);
  assert.equal(rawObj.dailyLogs.length, 2);
  assert.equal(rawObj.preferences.length, 1);

  const decoded = decodeBackup(json, catalog);
  assert.equal(decoded.dailyLogs.length, 2);
  assert.equal(decoded.preferences[0].customDifficulty, 'HARD');

  // Merge max vs merge add vs replace
  const current = {
    logsByDate: { '2026-04-20': { pini_12: 5, pini_03: 1 } },
    preferences: { pini_03: { customDifficulty: null, isFavorite: true } },
  };

  const mergedMax = applyBackupSnapshot(current, decoded, 'merge_max');
  assert.equal(mergedMax.logsByDate['2026-04-20'].pini_12, 7);
  assert.equal(mergedMax.logsByDate['2026-04-20'].pini_03, 1);
  assert.equal(mergedMax.preferences.pini_03.isFavorite, true);
  assert.equal(mergedMax.preferences.pini_12.customDifficulty, 'HARD');

  const mergedAdd = applyBackupSnapshot(current, decoded, 'merge_add');
  assert.equal(mergedAdd.logsByDate['2026-04-20'].pini_12, 12);

  const replaced = applyBackupSnapshot(current, decoded, 'replace');
  assert.equal(replaced.logsByDate['2026-04-20'].pini_03, undefined);
  assert.equal(replaced.logsByDate['2026-04-20'].pini_12, 7);
  assert.equal(replaced.preferences.pini_03, undefined);

  assert.throws(() => decodeBackup('{"schema":"wrong_v1"}', catalog), /不支持的备份格式/);
});

test('dynamic filter counts recalculate across scopes, scenes, difficulty/status chips, and banner', () => {
  const dateStr = '2026-12-01';
  const logsByDate = {
    [dateStr]: {
      pini_01: 1, // SIMPLE, morning_dress
      pini_03: 3, // SIMPLE, morning_dress
      pini_12: 21, // default SIMPLE -> overridden to HARD below, wash_toilet
    },
  };
  const preferences = {
    pini_12: { customDifficulty: 'HARD', isFavorite: true },
  };

  // Baseline (all filters = ALL)
  const base = computeFilteredPracticeCounts(
    catalog,
    'UNIFIED_160',
    dateStr,
    { query: '', category: 'ALL', difficulty: 'ALL', completion: 'ALL' },
    logsByDate,
    preferences
  );
  assert.deepEqual(base.scopeCounts, {
    UNIFIED_160: 160,
    PINI_50: 50,
    JINGXING_141: 141,
    FAVORITES: 1,
  });
  assert.deepEqual(base.difficultyCounts, {
    ALL: 160,
    SIMPLE: 56,
    MEDIUM: 75,
    HARD: 29,
  });
  assert.deepEqual(base.completionCounts, {
    ALL: 160,
    DONE: 3,
    TODO: 157,
  });

  // Difficulty = SIMPLE
  const simple = computeFilteredPracticeCounts(
    catalog,
    'UNIFIED_160',
    dateStr,
    { query: '', category: 'ALL', difficulty: 'SIMPLE', completion: 'ALL' },
    logsByDate,
    preferences
  );
  assert.deepEqual(simple.scopeCounts, {
    UNIFIED_160: 56,
    PINI_50: 21,
    JINGXING_141: 59,
    FAVORITES: 0,
  });
  assert.equal(simple.bannerSummary.practicedItems, 2);
  assert.equal(simple.bannerSummary.totalItems, 56);
  assert.equal(simple.bannerSummary.totalRepetitions, 4);
  assert.equal(simple.sceneOverview.totalItems, 56);
  assert.equal(
    simple.sceneOverview.scenes.reduce((acc, s) => acc + s.totalItems, 0),
    56
  );

  // Difficulty = SIMPLE + Scene = morning_dress
  const simpleMorning = computeFilteredPracticeCounts(
    catalog,
    'UNIFIED_160',
    dateStr,
    { query: '', category: 'morning_dress', difficulty: 'SIMPLE', completion: 'ALL' },
    logsByDate,
    preferences
  );
  assert.equal(simpleMorning.bannerSummary.practicedItems, 2);
  assert.equal(simpleMorning.bannerSummary.totalItems, 4);
  assert.equal(simpleMorning.bannerSummary.totalRepetitions, 4);
  assert.deepEqual(simpleMorning.difficultyCounts, {
    ALL: 10,
    SIMPLE: 4,
    MEDIUM: 2,
    HARD: 4,
  });
  assert.deepEqual(simpleMorning.completionCounts, {
    ALL: 4,
    DONE: 2,
    TODO: 2,
  });
});
