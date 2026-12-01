import {
  SCOPES,
  DIFFICULTIES,
  DIFFICULTY_LIST,
  REPORT_WINDOWS,
  isValidISODate,
  todayLocalISO,
  addDaysISO,
  formatDateHuman,
  indexCatalog,
  isFavorite,
  effectiveDifficulty,
  hasCustomDifficulty,
  itemsForScope,
  numberTag,
  sourceBadgeLabel,
  effectiveMantra,
  effectiveCountOnDate,
  mutateCountByDelta,
  setExactEffectiveCount,
  summarizeItemsOnDate,
  computeFilteredPracticeCounts,
  buildReport,
  encodeBackup,
  decodeBackup,
  applyBackupSnapshot,
} from './core.mjs?v=2';

const STORAGE_KEY = 'piniriyong.state.v1';
const SCENE_NUMERALS = ['壹', '贰', '叁', '肆', '伍', '陆', '柒'];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadPersistedState() {
  const today = todayLocalISO();
  const defaults = {
    themeMode: 'light',
    verseFontSize: 20,
    activeTab: 'practice',
    scope: 'UNIFIED_160',
    reportScope: 'UNIFIED_160',
    reportWindow: 'DAYS_7',
    selectedDate: today,
    logsByDate: {},
    preferences: {},
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      themeMode: ['light', 'dark', 'auto'].includes(parsed.themeMode) ? parsed.themeMode : 'light',
      verseFontSize: Math.max(15, Math.min(32, Number(parsed.verseFontSize) || 20)),
      activeTab: ['practice', 'report', 'backup'].includes(parsed.activeTab) ? parsed.activeTab : 'practice',
      scope: SCOPES[parsed.scope] ? parsed.scope : 'UNIFIED_160',
      reportScope: SCOPES[parsed.reportScope] ? parsed.reportScope : 'UNIFIED_160',
      reportWindow: REPORT_WINDOWS[parsed.reportWindow] ? parsed.reportWindow : 'DAYS_7',
      selectedDate: isValidISODate(parsed.selectedDate) ? parsed.selectedDate : today,
      logsByDate: parsed.logsByDate && typeof parsed.logsByDate === 'object' ? parsed.logsByDate : {},
      preferences: parsed.preferences && typeof parsed.preferences === 'object' ? parsed.preferences : {},
    };
  } catch {
    return defaults;
  }
}

const persisted = loadPersistedState();

const state = {
  catalog: null,
  today: todayLocalISO(),
  themeMode: persisted.themeMode,
  verseFontSize: persisted.verseFontSize,
  activeTab: persisted.activeTab,
  scope: persisted.scope,
  reportScope: persisted.reportScope,
  reportWindow: persisted.reportWindow,
  selectedDate: persisted.selectedDate,
  logsByDate: persisted.logsByDate,
  preferences: persisted.preferences,
  filters: {
    query: '',
    category: 'ALL',
    difficulty: 'ALL',
    completion: 'ALL',
  },
  expandedIds: new Set(),
  visibleItemIds: [],
  customModalItemId: null,
  focusItemId: null,
  selectedBucketKey: null,
  selectedHeatmapDate: null,
  highlightedItemId: null,
  persistRequestedOnce: false,
  swReady: false,
};

function saveState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        themeMode: state.themeMode,
        verseFontSize: state.verseFontSize,
        activeTab: state.activeTab,
        scope: state.scope,
        reportScope: state.reportScope,
        reportWindow: state.reportWindow,
        selectedDate: state.selectedDate,
        logsByDate: state.logsByDate,
        preferences: state.preferences,
      })
    );
  } catch {
    // Ignore storage quota errors in private mode
  }
}

let toastTimer = null;
function showToast(message) {
  const el = document.getElementById('toast-banner');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2200);
}

function applyThemeAndFont() {
  const resolved =
    state.themeMode === 'auto'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : state.themeMode;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.setProperty('--verse-size', `${state.verseFontSize}px`);

  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', resolved === 'dark' ? '#15120f' : '#3a2d24');
  }

  const fontLabel = document.getElementById('font-size-label');
  if (fontLabel) fontLabel.textContent = `${state.verseFontSize}px`;

  document.querySelectorAll('.theme-btn').forEach((btn) => {
    const active = btn.dataset.themeMode === state.themeMode;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function updatePreferenceEntry(trackingId, mutator) {
  const prev = state.preferences[trackingId] || { customDifficulty: null, isFavorite: false };
  const updated = mutator({ ...prev });
  if (!updated.customDifficulty && !updated.isFavorite) {
    delete state.preferences[trackingId];
  } else {
    state.preferences[trackingId] = {
      customDifficulty: updated.customDifficulty || null,
      isFavorite: Boolean(updated.isFavorite),
    };
  }
  saveState();
}

function setDayCounts(dateStr, nextDayCounts) {
  if (!nextDayCounts || Object.keys(nextDayCounts).length === 0) {
    delete state.logsByDate[dateStr];
  } else {
    state.logsByDate[dateStr] = nextDayCounts;
  }
  saveState();
  maybeRequestPersistentStorage();
}

async function maybeRequestPersistentStorage() {
  if (state.persistRequestedOnce) return;
  state.persistRequestedOnce = true;
  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    try {
      await navigator.storage.persist();
      await refreshStoragePersistUI();
    } catch {
      // Best-effort only
    }
  }
}

/* ==================== Tab Navigation ==================== */
function renderActiveTab() {
  const panels = {
    practice: document.getElementById('panel-practice'),
    report: document.getElementById('panel-report'),
    backup: document.getElementById('panel-backup'),
  };
  for (const [key, panel] of Object.entries(panels)) {
    if (panel) panel.hidden = key !== state.activeTab;
  }

  document.querySelectorAll('.primary-tab').forEach((btn) => {
    const isAct = btn.dataset.tab === state.activeTab;
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
  });

  document.querySelectorAll('.mobile-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab);
  });

  if (!state.catalog) return;
  if (state.activeTab === 'practice') {
    renderPracticeView();
  } else if (state.activeTab === 'report') {
    renderReportView();
  } else if (state.activeTab === 'backup') {
    renderBackupView();
  }
}

function switchTab(tabId) {
  if (!['practice', 'report', 'backup'].includes(tabId)) return;
  state.activeTab = tabId;
  saveState();
  renderActiveTab();
}

/* ==================== TAB 1: Daily Practice View ==================== */
function renderScopePills(scopeCounts) {
  const root = document.getElementById('practice-scope-tabs');
  if (!root || !state.catalog) return;

  const entries = [
    { id: 'UNIFIED_160', label: '全部去重', count: scopeCounts.UNIFIED_160 ?? 0 },
    { id: 'PINI_50', label: '毗尼日用', count: scopeCounts.PINI_50 ?? 0 },
    { id: 'JINGXING_141', label: '华严净行品', count: scopeCounts.JINGXING_141 ?? 0 },
    { id: 'FAVORITES', label: '已收藏', count: scopeCounts.FAVORITES ?? 0 },
  ];

  root.innerHTML = entries
    .map(
      (s) => `
      <button
        type="button"
        class="scope-pill ${state.scope === s.id ? 'is-active' : ''}"
        data-scope-select="${s.id}"
        aria-pressed="${state.scope === s.id ? 'true' : 'false'}"
      >
        <span class="scope-pill-name">${escapeHtml(s.label)}</span>
        <span class="scope-pill-count">${s.count}</span>
      </button>
    `
    )
    .join('');
}

function buildActiveFilterCaptionSuffix() {
  const parts = [];
  if (state.filters.difficulty !== 'ALL' && DIFFICULTIES[state.filters.difficulty]) {
    parts.push(DIFFICULTIES[state.filters.difficulty].label);
  }
  if (state.filters.category !== 'ALL' && state.catalog) {
    const cat = state.catalog.categoryById.get(state.filters.category);
    if (cat) parts.push(cat.name);
  }
  if (state.filters.completion === 'DONE') {
    parts.push('已修');
  } else if (state.filters.completion === 'TODO') {
    parts.push('未修');
  }
  const q = (state.filters.query || '').trim();
  if (q) {
    parts.push(`「${q.length > 8 ? `${q.slice(0, 8)}…` : q}」`);
  }
  return parts.length > 0 ? `（${parts.join(' · ')}）` : '';
}

function renderDateBanner(bannerSummary) {
  state.today = todayLocalISO();
  const picker = document.getElementById('date-picker');
  if (picker && picker.value !== state.selectedDate) {
    picker.value = state.selectedDate;
  }
  const humanLabel = document.getElementById('date-human-label');
  if (humanLabel) {
    humanLabel.textContent = formatDateHuman(state.selectedDate, state.today);
  }
  const todayBtn = document.getElementById('date-today');
  if (todayBtn) {
    todayBtn.hidden = state.selectedDate === state.today;
  }

  const scopeCaption = document.getElementById('daily-scope-caption');
  if (scopeCaption) {
    const baseLabel = state.selectedDate === state.today ? '今日已修' : '当日已修';
    scopeCaption.textContent = `${baseLabel}${buildActiveFilterCaptionSuffix()}`;
  }

  const uniqueText = document.getElementById('daily-unique-text');
  if (uniqueText) {
    uniqueText.textContent = `${bannerSummary.practicedItems} / ${bannerSummary.totalItems} 项`;
  }

  const repsText = document.getElementById('daily-reps-text');
  if (repsText) {
    repsText.textContent = `共 ${bannerSummary.totalRepetitions} 遍`;
  }

  const fill = document.getElementById('daily-progress-fill');
  if (fill) {
    const pct = Math.min(100, Math.round(bannerSummary.coverageFraction * 1000) / 10);
    fill.style.width = `${pct}%`;
  }
}

function renderFilterChipsState(difficultyCounts, completionCounts) {
  const searchInput = document.getElementById('search-input');
  if (searchInput && searchInput.value !== state.filters.query) {
    searchInput.value = state.filters.query;
  }
  const clearBtn = document.getElementById('search-clear');
  if (clearBtn) clearBtn.hidden = !state.filters.query;

  const hasAnyFilter =
    Boolean(state.filters.query) ||
    state.filters.category !== 'ALL' ||
    state.filters.difficulty !== 'ALL' ||
    state.filters.completion !== 'ALL';
  const resetBtn = document.getElementById('reset-filters-btn');
  if (resetBtn) resetBtn.hidden = !hasAnyFilter;

  const diffLabels = {
    ALL: '全部',
    SIMPLE: DIFFICULTIES.SIMPLE.label,
    MEDIUM: DIFFICULTIES.MEDIUM.label,
    HARD: DIFFICULTIES.HARD.label,
  };
  document.querySelectorAll('[data-diff-filter]').forEach((btn) => {
    const key = btn.dataset.diffFilter;
    const isAct = key === state.filters.difficulty;
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    const c = difficultyCounts?.[key] ?? 0;
    btn.innerHTML = `<span class="filter-chip-label">${escapeHtml(diffLabels[key] || key)}</span><span class="filter-chip-count">${c}</span>`;
  });

  const compLabels = {
    ALL: '全部',
    DONE: '已修',
    TODO: '未修',
  };
  document.querySelectorAll('[data-comp-filter]').forEach((btn) => {
    const key = btn.dataset.compFilter;
    const isAct = key === state.filters.completion;
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    const c = completionCounts?.[key] ?? 0;
    btn.innerHTML = `<span class="filter-chip-label">${escapeHtml(compLabels[key] || key)}</span><span class="filter-chip-count">${c}</span>`;
  });
}

function renderSceneJumpBar(sceneOverview) {
  const bar = document.getElementById('scene-jump-bar');
  if (!bar) return;

  const allChip = `
    <button
      type="button"
      class="scene-chip ${state.filters.category === 'ALL' ? 'is-active' : ''}"
      data-scene-filter="ALL"
      aria-pressed="${state.filters.category === 'ALL' ? 'true' : 'false'}"
    >
      <span>全部七境</span>
      <span class="scene-chip-tally">${sceneOverview.practicedItems}/${sceneOverview.totalItems}</span>
    </button>
  `;

  const sceneChips = sceneOverview.scenes
    .map((s) => {
      const isAct = state.filters.category === s.category.id;
      const isEmpty = s.totalItems === 0;
      return `
      <button
        type="button"
        class="scene-chip ${isAct ? 'is-active' : ''} ${isEmpty ? 'is-empty' : ''}"
        data-scene-filter="${escapeHtml(s.category.id)}"
        aria-pressed="${isAct ? 'true' : 'false'}"
      >
        <span>${escapeHtml(s.category.name)}</span>
        <span class="scene-chip-tally">${s.practicedItems}/${s.totalItems}</span>
      </button>
    `;
    })
    .join('');

  bar.innerHTML = allChip + sceneChips;
}

function buildPracticeCardHtml(item, dayCounts) {
  const count = effectiveCountOnDate(item, dayCounts);
  const diffKey = effectiveDifficulty(item, state.preferences);
  const diffObj = DIFFICULTIES[diffKey];
  const isCustomDiff = hasCustomDifficulty(item, state.preferences);
  const fav = isFavorite(item, state.preferences);
  const tag = numberTag(item, state.scope);
  const srcLabel = sourceBadgeLabel(item);
  const mantraInfo = effectiveMantra(state.catalog, item);
  const expanded = state.expandedIds.has(item.id);
  const highlighted = state.highlightedItemId === item.id;

  const batchButtonsHtml = mantraInfo.mantra
    ? `
      <button type="button" class="batch-chip" data-action="delta" data-item-id="${escapeHtml(item.id)}" data-delta="3" title="持咒 +3 遍">+3</button>
      <button type="button" class="batch-chip" data-action="delta" data-item-id="${escapeHtml(item.id)}" data-delta="7" title="持咒 +7 遍">+7</button>
      <button type="button" class="batch-chip" data-action="delta" data-item-id="${escapeHtml(item.id)}" data-delta="21" title="持咒 +21 遍">+21</button>
    `
    : '';

  const mantraBlockHtml = mantraInfo.mantra
    ? `<p class="card-mantra">${mantraInfo.inherited ? '配持真言：' : '真言：'}${escapeHtml(mantraInfo.mantra)}</p>`
    : '';

  let detailHtml = '';
  if (expanded) {
    const diffChoices = DIFFICULTY_LIST.map(
      (d) => `
        <button
          type="button"
          class="diff-choice-btn ${d.id} ${diffKey === d.id ? 'is-selected' : ''}"
          data-action="set-difficulty"
          data-item-id="${escapeHtml(item.id)}"
          data-difficulty="${d.id}"
        >${escapeHtml(d.label)}</button>
      `
    ).join('');

    const resetDiffHtml = isCustomDiff
      ? `<button type="button" class="reset-diff-btn" data-action="reset-difficulty" data-item-id="${escapeHtml(item.id)}">恢复预设（${escapeHtml(DIFFICULTIES[item.defaultDifficulty].label)}）</button>`
      : `<span class="diff-edit-label">当前为典籍预设难度</span>`;

    detailHtml = `
      <div class="card-detail-drawer">
        ${
          item.vinayaNote
            ? `<div class="detail-row"><span class="detail-tag">律制要略</span><p>${escapeHtml(item.vinayaNote)}</p></div>`
            : ''
        }
        <div class="detail-row">
          <span class="detail-tag">座下止观提示</span>
          <p>${escapeHtml(item.mindfulnessTip)}</p>
        </div>
        <div class="two-stage-tip">
          ① 善愿摄心：借偈咒提起分明正知，免落日常无记惯性。<br />
          ② 返照空寂：正念纯熟时，反观能作、能语、能愿之心，毕竟空寂无住。
        </div>
        <div class="detail-row">
          <span class="detail-tag">典籍互见</span>
          <p>${escapeHtml(item.crossRefNote)}</p>
        </div>
        <div class="difficulty-editor" role="group" aria-label="个人难度调整">
          <span class="diff-edit-label">个人难度：</span>
          ${diffChoices}
          ${resetDiffHtml}
        </div>
      </div>
    `;
  }

  return `
    <article
      class="practice-card ${count > 0 ? 'is-practiced' : ''} ${highlighted ? 'is-highlighted' : ''}"
      id="card-${escapeHtml(item.id)}"
      data-card-id="${escapeHtml(item.id)}"
    >
      <div class="card-meta-row">
        <div class="card-badges">
          <span class="num-badge">${escapeHtml(tag)}</span>
          <span class="src-badge">${escapeHtml(srcLabel)}</span>
          <span class="diff-badge ${diffKey}">${escapeHtml(diffObj.label)}${isCustomDiff ? ' · 自定' : ''}</span>
        </div>
        <button
          type="button"
          class="fav-btn ${fav ? 'is-fav' : ''}"
          data-action="toggle-fav"
          data-item-id="${escapeHtml(item.id)}"
          aria-label="${fav ? '取消收藏' : '加入收藏'}"
          aria-pressed="${fav ? 'true' : 'false'}"
          title="${fav ? '已收藏（点击取消）' : '收藏此偈'}"
        >${fav ? '★' : '☆'}</button>
      </div>

      <div class="card-header-block">
        <h3 class="card-title">${escapeHtml(item.title)}</h3>
        <p class="card-occasion">${escapeHtml(item.occasion)}</p>
      </div>

      <p class="card-verse">${escapeHtml(item.verse)}</p>
      ${mantraBlockHtml}

      <div class="card-actions-bar">
        <div class="counter-group">
          <button
            type="button"
            class="step-btn minus-one"
            data-action="delta"
            data-item-id="${escapeHtml(item.id)}"
            data-delta="-1"
            aria-label="减少 1 遍"
            ${count <= 0 ? 'disabled' : ''}
          >−1</button>
          <button
            type="button"
            class="count-pill-btn ${count > 0 ? 'has-count' : ''}"
            data-action="open-custom"
            data-item-id="${escapeHtml(item.id)}"
            title="点击输入自定义遍数"
          >${count} 遍</button>
          <button
            type="button"
            class="step-btn plus-one"
            data-action="delta"
            data-item-id="${escapeHtml(item.id)}"
            data-delta="1"
            aria-label="增加 1 遍"
          >+1</button>
          ${batchButtonsHtml}
        </div>

        <div class="card-sub-tools">
          <button type="button" class="mini-tool-btn" data-action="open-custom" data-item-id="${escapeHtml(item.id)}">自定</button>
          <button type="button" class="mini-tool-btn" data-action="open-focus" data-item-id="${escapeHtml(item.id)}">专注诵持</button>
          <button
            type="button"
            class="mini-tool-btn"
            data-action="toggle-detail"
            data-item-id="${escapeHtml(item.id)}"
            aria-expanded="${expanded ? 'true' : 'false'}"
          >${expanded ? '收起 ▴' : '详情 ▾'}</button>
        </div>
      </div>

      ${detailHtml}
    </article>
  `;
}

function renderPracticeView() {
  if (!state.catalog) return;

  const scopeItems = itemsForScope(state.catalog, state.scope, state.preferences);
  const dayCounts = state.logsByDate[state.selectedDate] || {};
  const counts = computeFilteredPracticeCounts(
    state.catalog,
    state.scope,
    state.selectedDate,
    state.filters,
    state.logsByDate,
    state.preferences
  );

  renderDateBanner(counts.bannerSummary);
  renderScopePills(counts.scopeCounts);
  renderFilterChipsState(counts.difficultyCounts, counts.completionCounts);
  renderSceneJumpBar(counts.sceneOverview);

  const filtered = counts.filteredItems;
  state.visibleItemIds = filtered.map((it) => it.id);

  const listRoot = document.getElementById('practice-list-root');
  if (!listRoot) return;

  if (scopeItems.length === 0 && state.scope === 'FAVORITES') {
    listRoot.innerHTML = `
      <div class="empty-state-card">
        <p><strong>尚未收藏任何偈咒条目</strong></p>
        <p>在「全部去重」「毗尼日用」或「华严净行品」中轻点卡片右上角 ☆，即可收入个人常修清单。</p>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    listRoot.innerHTML = `
      <div class="empty-state-card">
        <p><strong>当前筛选条件下暂无匹配偈咒</strong></p>
        <p>可清空搜索词或重置难度/状态筛选查看全部条目。</p>
      </div>
    `;
    return;
  }

  const sectionsHtml = state.catalog.categories
    .map((cat, idx) => {
      const catItems = filtered.filter((it) => it.category === cat.id);
      if (catItems.length === 0) return '';
      const catStats = summarizeItemsOnDate(catItems, dayCounts);

      return `
        <section class="scene-section" id="scene-${escapeHtml(cat.id)}" data-scene-section="${escapeHtml(cat.id)}">
          <header class="scene-section-header">
            <div class="scene-heading-left">
              <span class="scene-numeral" aria-hidden="true">${SCENE_NUMERALS[idx] || idx + 1}</span>
              <h2 class="scene-title">${escapeHtml(cat.name)}</h2>
              <span class="scene-subtitle">${escapeHtml(cat.subtitle)}</span>
            </div>
            <span class="scene-progress-pill">已修 ${catStats.practicedItems} / ${catStats.totalItems} 项 · 共 ${catStats.totalRepetitions} 遍</span>
          </header>
          <div class="cards-grid">
            ${catItems.map((it) => buildPracticeCardHtml(it, dayCounts)).join('')}
          </div>
        </section>
      `;
    })
    .filter(Boolean)
    .join('');

  listRoot.innerHTML = sectionsHtml;
}

/* ==================== Custom Count Modal & Focus Folio ==================== */
function openCustomCountModal(itemId) {
  const item = state.catalog?.itemById.get(itemId);
  if (!item) return;
  state.customModalItemId = itemId;
  const dayCounts = state.logsByDate[state.selectedDate] || {};
  const current = effectiveCountOnDate(item, dayCounts);

  document.getElementById('custom-modal-tag').textContent = numberTag(item, state.scope);
  document.getElementById('custom-modal-title').textContent = `${item.title} · 设定遍数`;
  document.getElementById('custom-modal-occasion').textContent = `${state.selectedDate} · ${item.occasion}`;
  const input = document.getElementById('custom-count-input');
  input.value = String(current);

  const modal = document.getElementById('custom-count-modal');
  modal.hidden = false;
  setTimeout(() => input.select(), 20);
}

function closeCustomCountModal() {
  state.customModalItemId = null;
  const modal = document.getElementById('custom-count-modal');
  if (modal) modal.hidden = true;
}

function openFocusFolio(itemId) {
  const item = state.catalog?.itemById.get(itemId);
  if (!item) return;
  state.focusItemId = itemId;
  renderFocusFolio();
  document.getElementById('focus-folio-modal').hidden = false;
}

function closeFocusFolio() {
  state.focusItemId = null;
  const modal = document.getElementById('focus-folio-modal');
  if (modal) modal.hidden = true;
}

function renderFocusFolio() {
  if (!state.focusItemId || !state.catalog) return;
  const item = state.catalog.itemById.get(state.focusItemId);
  if (!item) return;

  const dayCounts = state.logsByDate[state.selectedDate] || {};
  const count = effectiveCountOnDate(item, dayCounts);
  const diffKey = effectiveDifficulty(item, state.preferences);
  const fav = isFavorite(item, state.preferences);
  const cat = state.catalog.categoryById.get(item.category);
  const mantraInfo = effectiveMantra(state.catalog, item);

  document.getElementById('focus-badges').innerHTML = `
    <span class="num-badge">${escapeHtml(numberTag(item, state.scope))}</span>
    <span class="src-badge">${escapeHtml(cat ? cat.name : '')}</span>
    <span class="diff-badge ${diffKey}">${escapeHtml(DIFFICULTIES[diffKey].label)}</span>
  `;

  const favBtn = document.getElementById('focus-fav-btn');
  favBtn.textContent = fav ? '★ 已收藏' : '☆ 收藏';

  document.getElementById('focus-occasion').textContent = `${state.selectedDate} · ${item.occasion}`;
  document.getElementById('focus-title').textContent = item.title;
  document.getElementById('focus-verse').textContent = item.verse;

  const mantraWrap = document.getElementById('focus-mantra-wrap');
  if (mantraInfo.mantra) {
    mantraWrap.hidden = false;
    document.getElementById('focus-mantra').textContent = mantraInfo.mantra;
  } else {
    mantraWrap.hidden = true;
  }

  document.getElementById('focus-tip').textContent = item.mindfulnessTip;
  const vinayaCard = document.getElementById('focus-vinaya-card');
  if (item.vinayaNote) {
    vinayaCard.hidden = false;
    document.getElementById('focus-vinaya').textContent = item.vinayaNote;
  } else {
    vinayaCard.hidden = true;
  }

  const batchHtml = mantraInfo.mantra
    ? `
      <button type="button" class="batch-chip" data-focus-delta="3">+3</button>
      <button type="button" class="batch-chip" data-focus-delta="7">+7</button>
      <button type="button" class="batch-chip" data-focus-delta="21">+21</button>
    `
    : '';

  document.getElementById('focus-counter-cluster').innerHTML = `
    <button type="button" class="step-btn" data-focus-delta="-1" ${count <= 0 ? 'disabled' : ''}>−1</button>
    <button type="button" class="count-pill-btn ${count > 0 ? 'has-count' : ''}" id="focus-custom-trigger">${count} 遍</button>
    <button type="button" class="step-btn plus-one" data-focus-delta="1">+1</button>
    ${batchHtml}
  `;

  const list = state.visibleItemIds.length > 0 ? state.visibleItemIds : state.catalog.unifiedItems.map((x) => x.id);
  const idx = list.indexOf(item.id);
  document.getElementById('focus-prev-btn').disabled = idx <= 0;
  document.getElementById('focus-next-btn').disabled = idx < 0 || idx >= list.length - 1;
}

/* ==================== TAB 2: Reporting & Analytics View ==================== */
function renderReportView() {
  if (!state.catalog) return;
  state.today = todayLocalISO();

  document.querySelectorAll('[data-window]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.window === state.reportWindow);
  });

  const favCount = itemsForScope(state.catalog, 'FAVORITES', state.preferences).length;
  const reportScopes = [
    { id: 'UNIFIED_160', label: '全部去重 (160)' },
    { id: 'PINI_50', label: '毗尼日用 (50)' },
    { id: 'JINGXING_141', label: '华严净行品 (141)' },
    { id: 'FAVORITES', label: `已收藏 (${favCount})` },
  ];
  document.getElementById('report-scope-tabs').innerHTML = reportScopes
    .map(
      (s) => `
      <button
        type="button"
        class="report-scope-btn ${state.reportScope === s.id ? 'is-active' : ''}"
        data-report-scope="${s.id}"
      >${escapeHtml(s.label)}</button>
    `
    )
    .join('');

  const report = buildReport(state.catalog, {
    windowId: state.reportWindow,
    scope: state.reportScope,
    anchorDate: state.selectedDate,
    logsByDate: state.logsByDate,
    preferences: state.preferences,
  });

  document.getElementById('report-range-summary').textContent =
    `统计区间：${report.startDate} 至 ${report.anchorDate}（${report.window.subtitle} · ${SCOPES[report.scope].label}）`;
  document.getElementById('report-anchor-today').hidden = state.selectedDate === state.today;

  // 4 KPI cards
  const coveragePct = (report.coverageFraction * 100).toFixed(1);
  const avgActive =
    report.activeDays > 0 ? (report.totalPracticeCount / report.activeDays).toFixed(1) : '0.0';
  const activePct = ((report.activeDays / report.window.days) * 100).toFixed(0);

  document.getElementById('report-kpi-grid').innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">已修条目 / 覆盖率</span>
      <strong class="kpi-value">${report.uniquePracticedCount} / ${report.totalScopeItems}</strong>
      <span class="kpi-sub">典籍覆盖率 ${coveragePct}%</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">累计修持次数</span>
      <strong class="kpi-value seal">${report.totalPracticeCount} 遍</strong>
      <span class="kpi-sub">活跃日均 ${avgActive} 遍</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">修持活跃天数</span>
      <strong class="kpi-value">${report.activeDays} / ${report.window.days} 天</strong>
      <span class="kpi-sub">占统计周期 ${activePct}%</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">连续修持纪录</span>
      <strong class="kpi-value">${report.currentStreakDays} 天</strong>
      <span class="kpi-sub">历史最长连续 ${report.longestStreakDays} 天</span>
    </div>
  `;

  // Trend chart
  const maxBar = Math.max(1, ...report.buckets.map((b) => b.count));
  const selectedBucket =
    report.buckets.find((b) => b.key === state.selectedBucketKey) ||
    report.buckets[report.buckets.length - 1];
  state.selectedBucketKey = selectedBucket ? selectedBucket.key : null;

  document.getElementById('trend-card-title').textContent =
    `${report.window.label}修持趋势（${report.window.id === 'YEAR_365' ? '12个月度汇总' : `${report.window.days}日逐日明细`}）`;

  if (selectedBucket) {
    document.getElementById('trend-readout').textContent =
      `${selectedBucket.fullLabel}：持诵 ${selectedBucket.count} 遍 · 覆盖 ${selectedBucket.uniqueItems} 项`;
  }

  document.getElementById('trend-chart-root').innerHTML = `
    <div class="bars-stage" role="list" aria-label="修持次数趋势柱状图">
      ${report.buckets
        .map((b, idx) => {
          const heightPct = b.count > 0 ? Math.max(10, Math.round((b.count / maxBar) * 100)) : 3;
          const showXLabel =
            report.buckets.length <= 12 || idx === 0 || idx === report.buckets.length - 1 || idx % 5 === 0;
          return `
            <button
              type="button"
              class="bar-col ${b.count > 0 ? 'has-value' : ''} ${b.key === state.selectedBucketKey ? 'is-selected' : ''}"
              data-bucket-key="${escapeHtml(b.key)}"
              data-bucket-label="${escapeHtml(b.fullLabel)}"
              data-bucket-count="${b.count}"
              data-bucket-unique="${b.uniqueItems}"
              title="${escapeHtml(b.fullLabel)}：${b.count} 遍（${b.uniqueItems} 项）"
            >
              <span class="bar-count-top">${b.count > 0 && report.buckets.length <= 12 ? b.count : ''}</span>
              <span class="bar-track">
                <span class="bar-fill" style="height: ${heightPct}%"></span>
              </span>
              <span class="bar-x-label">${showXLabel ? escapeHtml(b.label) : '·'}</span>
            </button>
          `;
        })
        .join('')}
    </div>
  `;

  // 30-day heatmap
  const selectedHm =
    report.heatmap30.find((h) => h.date === state.selectedHeatmapDate) ||
    report.heatmap30[report.heatmap30.length - 1];
  state.selectedHeatmapDate = selectedHm ? selectedHm.date : null;

  document.getElementById('heatmap-grid').innerHTML = report.heatmap30
    .map((cell) => {
      const dayNum = cell.date.slice(8);
      const md = cell.date.slice(5);
      return `
        <button
          type="button"
          class="hm-cell lv-${cell.level} ${cell.date === state.selectedHeatmapDate ? 'is-selected' : ''}"
          data-hm-date="${cell.date}"
          title="${cell.date}：${cell.count} 遍（${cell.uniqueItems} 项）"
        >
          <span class="hm-day">${dayNum === '01' ? md : dayNum}</span>
          <span class="hm-val">${cell.count}</span>
        </button>
      `;
    })
    .join('');

  if (selectedHm) {
    document.getElementById('heatmap-footer').innerHTML = `
      <span>选中日期：<strong>${selectedHm.date}</strong> · 累计 <strong>${selectedHm.count} 遍</strong>（已修 ${selectedHm.uniqueItems} 项）</span>
      <button type="button" class="ghost-btn" data-jump-date="${selectedHm.date}">查看该日修持记录 →</button>
    `;
  }

  // Difficulty breakdown
  document.getElementById('difficulty-breakdown-root').innerHTML = report.byDifficulty
    .map((row) => {
      const pct = (row.coverageFraction * 100).toFixed(0);
      return `
        <div class="breakdown-item is-clickable" data-jump-difficulty="${row.difficulty.id}" title="点击筛选该难度条目">
          <div class="breakdown-top">
            <span class="breakdown-name">
              <span class="diff-badge ${row.difficulty.id}">${escapeHtml(row.difficulty.label)}</span>
              <small style="color:var(--ink-muted);font-weight:400;margin-left:0.35rem">${escapeHtml(row.difficulty.hint)}</small>
            </span>
            <span class="breakdown-stats">已修 ${row.practicedItems}/${row.totalItems} 项（${pct}%）· 共 ${row.totalCount} 遍</span>
          </div>
          <div class="mini-rail">
            <div class="mini-fill ${row.difficulty.id}" style="width: ${Math.min(100, Number(pct))}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  // 7 Scenes breakdown
  document.getElementById('scene-breakdown-root').innerHTML = report.byCategory
    .filter((row) => row.totalItems > 0)
    .map((row) => {
      const pct = (row.coverageFraction * 100).toFixed(0);
      return `
        <div class="breakdown-item is-clickable" data-jump-scene="${escapeHtml(row.category.id)}" title="点击前往「${escapeHtml(row.category.name)}」">
          <div class="breakdown-top">
            <span class="breakdown-name">${escapeHtml(row.category.name)}</span>
            <span class="breakdown-stats">已修 ${row.practicedItems}/${row.totalItems} 项（${pct}%）· 共 ${row.totalCount} 遍</span>
          </div>
          <div class="mini-rail">
            <div class="mini-fill" style="width: ${Math.min(100, Number(pct))}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  // Top practiced items
  const topRoot = document.getElementById('top-items-root');
  if (report.topItems.length === 0) {
    topRoot.innerHTML = `<div class="empty-state-card" style="padding:1.1rem">该统计周期内暂无修持记录，在「座下日用」轻点 +1 即可开始累积。</div>`;
  } else {
    topRoot.innerHTML = report.topItems
      .map(
        ({ item, count }) => `
        <div class="insight-row">
          <div class="insight-info">
            <span class="insight-title">${escapeHtml(item.title)} <small style="font-weight:400;color:var(--ink-muted)">${escapeHtml(numberTag(item, report.scope))}</small></span>
            <span class="insight-meta">${escapeHtml(item.occasion)}</span>
          </div>
          <button type="button" class="accent-outline-btn" data-jump-item="${escapeHtml(item.id)}" data-jump-scope="${report.scope}">
            ${count} 遍 · 查看
          </button>
        </div>
      `
      )
      .join('');
  }

  // Unpracticed suggestions
  const unpracticedRoot = document.getElementById('unpracticed-items-root');
  if (report.unpracticedSuggestions.length === 0) {
    unpracticedRoot.innerHTML = `<div class="empty-state-card" style="padding:1.1rem">随喜赞叹！本范围全部偈咒在此周期内皆已熏修圆满。</div>`;
  } else {
    unpracticedRoot.innerHTML = report.unpracticedSuggestions
      .map((item) => {
        const diff = DIFFICULTIES[effectiveDifficulty(item, state.preferences)];
        const fav = isFavorite(item, state.preferences);
        return `
          <div class="insight-row">
            <div class="insight-info">
              <span class="insight-title">${fav ? '★ ' : ''}${escapeHtml(item.title)} <span class="diff-badge ${diff.id}">${escapeHtml(diff.label)}</span></span>
              <span class="insight-meta">${escapeHtml(item.occasion)}</span>
            </div>
            <button type="button" class="ghost-btn" data-jump-item="${escapeHtml(item.id)}" data-jump-scope="${report.scope}">
              前往修持
            </button>
          </div>
        `;
      })
      .join('');
  }
}

/* ==================== TAB 3: Offline & Backup View ==================== */
function renderBackupView() {
  const summaryEl = document.getElementById('backup-summary-box');
  if (summaryEl) {
    const dayKeys = Object.keys(state.logsByDate).filter((d) => isValidISODate(d));
    let entryCount = 0;
    let totalReps = 0;
    for (const d of dayKeys) {
      for (const v of Object.values(state.logsByDate[d] || {})) {
        if (v > 0) {
          entryCount += 1;
          totalReps += v;
        }
      }
    }
    const prefCount = Object.keys(state.preferences).length;
    summaryEl.innerHTML = `
      当前本机共保存 <strong>${dayKeys.length}</strong> 个修持日、<strong>${entryCount}</strong> 条日修明细（累计 <strong>${totalReps}</strong> 遍）及 <strong>${prefCount}</strong> 项个人收藏/难度设定。
    `;
  }
  refreshSwStatusUI();
  refreshStoragePersistUI();
}

function showBackupFeedback(message, isError = false) {
  const el = document.getElementById('backup-feedback');
  if (!el) return;
  el.hidden = false;
  el.textContent = message;
  el.className = `backup-feedback ${isError ? 'is-err' : 'is-ok'}`;
}

function selectedImportMode() {
  const checked = document.querySelector('input[name="import-mode"]:checked');
  return checked ? checked.value : 'merge_max';
}

function handleImportJsonText(jsonText) {
  try {
    const snapshot = decodeBackup(jsonText, state.catalog);
    const mode = selectedImportMode();
    const merged = applyBackupSnapshot(
      { logsByDate: state.logsByDate, preferences: state.preferences },
      snapshot,
      mode
    );
    state.logsByDate = merged.logsByDate;
    state.preferences = merged.preferences;
    saveState();
    renderBackupView();

    const modeLabels = {
      merge_max: '合并去重（取较大值）',
      merge_add: '合并累加',
      replace: '覆盖替换',
    };
    showBackupFeedback(
      `导入成功（${modeLabels[mode] || mode}）：已读取 ${snapshot.dailyLogs.length} 条日记录与 ${snapshot.preferences.length} 项个人偏好。`,
      false
    );
    showToast('备份已成功恢复');
  } catch (err) {
    showBackupFeedback(err?.message || '导入失败，请检查备份文件格式', true);
  }
}

/* ==================== Service Worker & Storage Persistence ==================== */
async function postSwMessage(payload) {
  const reg = await navigator.serviceWorker?.getRegistration?.();
  const worker = reg?.active || navigator.serviceWorker?.controller;
  if (!worker) return null;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 3000);
    channel.port1.onmessage = (ev) => {
      clearTimeout(timer);
      resolve(ev.data);
    };
    worker.postMessage(payload, [channel.port2]);
  });
}

async function refreshSwStatusUI() {
  const pill = document.getElementById('offline-pill');
  const pillText = document.getElementById('offline-pill-text');
  const detail = document.getElementById('sw-detail-status');

  if (!('serviceWorker' in navigator)) {
    if (pillText) pillText.textContent = '在线模式';
    if (detail) detail.textContent = '当前环境不支持 Service Worker';
    return;
  }

  const status = await postSwMessage({ type: 'status' });
  if (status && status.ready) {
    state.swReady = true;
    pill?.classList.add('is-ready');
    if (pillText) pillText.textContent = '可离线';
    if (detail) {
      detail.textContent = `已就绪（已缓存全部 ${status.cachedCount}/${status.totalCount} 项应用与典籍资源）`;
    }
  } else {
    if (pillText) pillText.textContent = '缓存同步中';
    if (detail) detail.textContent = '正在准备离线资源，可点击下方按钮立即刷新缓存';
  }
}

async function refreshStoragePersistUI() {
  const el = document.getElementById('persist-detail-status');
  if (!el) return;
  if (!navigator.storage || typeof navigator.storage.persisted !== 'function') {
    el.textContent = '使用浏览器本地 localStorage 持久保存';
    return;
  }
  try {
    const persistedFlag = await navigator.storage.persisted();
    el.textContent = persistedFlag
      ? '已开启持久存储保护（系统不会自动清理修持记录）'
      : '标准本地存储（可点击下方按钮申请持久保护）';
  } catch {
    el.textContent = '标准本地存储';
  }
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    if (hadController) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      });
    }
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    if (reg.installing) {
      reg.installing.addEventListener('statechange', () => {
        if (reg.active) refreshSwStatusUI();
      });
    }
    await navigator.serviceWorker.ready;
    await refreshSwStatusUI();
  } catch {
    const pillText = document.getElementById('offline-pill-text');
    if (pillText) pillText.textContent = '本地模式';
  }
}

/* ==================== Jump Helper ==================== */
function jumpToPracticeItem(itemId, preferredScope = null) {
  const item = state.catalog?.itemById.get(itemId);
  if (!item) return;

  if (preferredScope && SCOPES[preferredScope]) {
    const inTargetScope = itemsForScope(state.catalog, preferredScope, state.preferences).some(
      (it) => it.id === itemId
    );
    state.scope = inTargetScope ? preferredScope : item.inUnified ? 'UNIFIED_160' : 'JINGXING_141';
  } else if (!itemsForScope(state.catalog, state.scope, state.preferences).some((it) => it.id === itemId)) {
    state.scope = item.inUnified ? 'UNIFIED_160' : 'JINGXING_141';
  }

  state.filters = { query: '', category: 'ALL', difficulty: 'ALL', completion: 'ALL' };
  state.expandedIds.add(itemId);
  state.highlightedItemId = itemId;
  state.activeTab = 'practice';
  saveState();
  renderActiveTab();

  requestAnimationFrame(() => {
    const card = document.getElementById(`card-${itemId}`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

/* ==================== Event Wiring ==================== */
function bindEvents() {
  // Theme & Font size
  document.getElementById('font-dec')?.addEventListener('click', () => {
    state.verseFontSize = Math.max(15, state.verseFontSize - 2);
    applyThemeAndFont();
    saveState();
  });
  document.getElementById('font-inc')?.addEventListener('click', () => {
    state.verseFontSize = Math.min(32, state.verseFontSize + 2);
    applyThemeAndFont();
    saveState();
  });
  document.querySelectorAll('.theme-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.themeMode = btn.dataset.themeMode;
      applyThemeAndFont();
      saveState();
    });
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.themeMode === 'auto') applyThemeAndFont();
  });

  document.getElementById('offline-pill')?.addEventListener('click', () => {
    switchTab('backup');
  });

  // Top & Mobile Tabs
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Date navigation
  document.getElementById('date-prev')?.addEventListener('click', () => {
    state.selectedDate = addDaysISO(state.selectedDate, -1);
    saveState();
    renderPracticeView();
  });
  document.getElementById('date-next')?.addEventListener('click', () => {
    state.selectedDate = addDaysISO(state.selectedDate, 1);
    saveState();
    renderPracticeView();
  });
  document.getElementById('date-picker')?.addEventListener('change', (e) => {
    if (isValidISODate(e.target.value)) {
      state.selectedDate = e.target.value;
      saveState();
      renderPracticeView();
    }
  });
  document.getElementById('date-today')?.addEventListener('click', () => {
    state.selectedDate = todayLocalISO();
    saveState();
    renderPracticeView();
  });

  // Scope tabs in Practice view
  document.getElementById('practice-scope-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scope-select]');
    if (!btn) return;
    state.scope = btn.dataset.scopeSelect;
    saveState();
    renderPracticeView();
  });

  // Search & filters
  document.getElementById('search-input')?.addEventListener('input', (e) => {
    state.filters.query = e.target.value;
    renderPracticeView();
  });
  document.getElementById('search-clear')?.addEventListener('click', () => {
    state.filters.query = '';
    renderPracticeView();
  });
  document.getElementById('reset-filters-btn')?.addEventListener('click', () => {
    state.filters = { query: '', category: 'ALL', difficulty: 'ALL', completion: 'ALL' };
    renderPracticeView();
  });
  document.getElementById('difficulty-filter-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-diff-filter]');
    if (!btn) return;
    state.filters.difficulty = btn.dataset.diffFilter;
    renderPracticeView();
  });
  document.getElementById('completion-filter-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-comp-filter]');
    if (!btn) return;
    state.filters.completion = btn.dataset.compFilter;
    renderPracticeView();
  });
  document.getElementById('scene-jump-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scene-filter]');
    if (!btn) return;
    const chosen = btn.dataset.sceneFilter;
    state.filters.category = state.filters.category === chosen && chosen !== 'ALL' ? 'ALL' : chosen;
    renderPracticeView();
  });

  // Practice cards delegation
  document.getElementById('practice-list-root')?.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl || !state.catalog) return;
    const action = actionEl.dataset.action;
    const itemId = actionEl.dataset.itemId;
    const item = state.catalog.itemById.get(itemId);
    if (!item) return;

    if (action === 'delta') {
      const delta = Number(actionEl.dataset.delta) || 0;
      const currentDayMap = state.logsByDate[state.selectedDate] || {};
      const nextDayMap = mutateCountByDelta(state.catalog, item, currentDayMap, delta);
      setDayCounts(state.selectedDate, nextDayMap);
      renderPracticeView();
      return;
    }

    if (action === 'toggle-fav') {
      const nextFav = !isFavorite(item, state.preferences);
      updatePreferenceEntry(item.trackingId, (p) => ({ ...p, isFavorite: nextFav }));
      renderPracticeView();
      showToast(nextFav ? `已收藏「${item.title}」` : `已取消收藏「${item.title}」`);
      return;
    }

    if (action === 'toggle-detail') {
      if (state.expandedIds.has(item.id)) {
        state.expandedIds.delete(item.id);
      } else {
        state.expandedIds.add(item.id);
      }
      renderPracticeView();
      return;
    }

    if (action === 'set-difficulty') {
      const chosenDiff = actionEl.dataset.difficulty;
      if (!DIFFICULTIES[chosenDiff]) return;
      updatePreferenceEntry(item.trackingId, (p) => ({
        ...p,
        customDifficulty: chosenDiff === item.defaultDifficulty ? null : chosenDiff,
      }));
      renderPracticeView();
      showToast(`「${item.title}」已设为${DIFFICULTIES[chosenDiff].label}`);
      return;
    }

    if (action === 'reset-difficulty') {
      updatePreferenceEntry(item.trackingId, (p) => ({ ...p, customDifficulty: null }));
      renderPracticeView();
      showToast(`「${item.title}」已恢复预设难度`);
      return;
    }

    if (action === 'open-custom') {
      openCustomCountModal(item.id);
      return;
    }

    if (action === 'open-focus') {
      openFocusFolio(item.id);
    }
  });

  // Custom Count Modal events
  document.getElementById('custom-modal-close')?.addEventListener('click', closeCustomCountModal);
  document.getElementById('custom-count-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'custom-count-modal') closeCustomCountModal();
  });
  document.getElementById('custom-preset-chips')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-preset]');
    if (!chip || !state.customModalItemId) return;
    const item = state.catalog.itemById.get(state.customModalItemId);
    if (!item) return;
    const targetVal = Number(chip.dataset.preset) || 0;
    const nextDayMap = setExactEffectiveCount(
      state.catalog,
      item,
      state.logsByDate[state.selectedDate] || {},
      targetVal
    );
    setDayCounts(state.selectedDate, nextDayMap);
    closeCustomCountModal();
    if (state.focusItemId) renderFocusFolio();
    if (state.activeTab === 'practice') renderPracticeView();
  });
  document.getElementById('custom-count-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.customModalItemId) return;
    const item = state.catalog.itemById.get(state.customModalItemId);
    if (!item) return;
    const val = Number(document.getElementById('custom-count-input').value);
    const nextDayMap = setExactEffectiveCount(
      state.catalog,
      item,
      state.logsByDate[state.selectedDate] || {},
      Number.isFinite(val) ? val : 0
    );
    setDayCounts(state.selectedDate, nextDayMap);
    closeCustomCountModal();
    if (state.focusItemId) renderFocusFolio();
    if (state.activeTab === 'practice') renderPracticeView();
  });

  // Focus Folio events
  document.getElementById('focus-close-btn')?.addEventListener('click', closeFocusFolio);
  document.getElementById('focus-font-dec')?.addEventListener('click', () => {
    state.verseFontSize = Math.max(15, state.verseFontSize - 2);
    applyThemeAndFont();
    saveState();
  });
  document.getElementById('focus-font-inc')?.addEventListener('click', () => {
    state.verseFontSize = Math.min(32, state.verseFontSize + 2);
    applyThemeAndFont();
    saveState();
  });
  document.getElementById('focus-fav-btn')?.addEventListener('click', () => {
    const item = state.catalog?.itemById.get(state.focusItemId);
    if (!item) return;
    const nextFav = !isFavorite(item, state.preferences);
    updatePreferenceEntry(item.trackingId, (p) => ({ ...p, isFavorite: nextFav }));
    renderFocusFolio();
    if (state.activeTab === 'practice') renderPracticeView();
  });
  document.getElementById('focus-counter-cluster')?.addEventListener('click', (e) => {
    const item = state.catalog?.itemById.get(state.focusItemId);
    if (!item) return;
    if (e.target.closest('#focus-custom-trigger')) {
      openCustomCountModal(item.id);
      return;
    }
    const deltaBtn = e.target.closest('[data-focus-delta]');
    if (!deltaBtn) return;
    const delta = Number(deltaBtn.dataset.focusDelta) || 0;
    const nextDayMap = mutateCountByDelta(
      state.catalog,
      item,
      state.logsByDate[state.selectedDate] || {},
      delta
    );
    setDayCounts(state.selectedDate, nextDayMap);
    renderFocusFolio();
    if (state.activeTab === 'practice') renderPracticeView();
  });
  document.getElementById('focus-prev-btn')?.addEventListener('click', () => {
    const list = state.visibleItemIds.length > 0 ? state.visibleItemIds : state.catalog.unifiedItems.map((x) => x.id);
    const idx = list.indexOf(state.focusItemId);
    if (idx > 0) {
      state.focusItemId = list[idx - 1];
      renderFocusFolio();
    }
  });
  document.getElementById('focus-next-btn')?.addEventListener('click', () => {
    const list = state.visibleItemIds.length > 0 ? state.visibleItemIds : state.catalog.unifiedItems.map((x) => x.id);
    const idx = list.indexOf(state.focusItemId);
    if (idx >= 0 && idx < list.length - 1) {
      state.focusItemId = list[idx + 1];
      renderFocusFolio();
    }
  });

  // Escape key closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.customModalItemId) closeCustomCountModal();
      else if (state.focusItemId) closeFocusFolio();
    }
  });

  // Report controls
  document.getElementById('report-window-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-window]');
    if (!btn) return;
    state.reportWindow = btn.dataset.window;
    state.selectedBucketKey = null;
    saveState();
    renderReportView();
  });
  document.getElementById('report-scope-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-report-scope]');
    if (!btn) return;
    state.reportScope = btn.dataset.reportScope;
    saveState();
    renderReportView();
  });
  document.getElementById('report-anchor-today')?.addEventListener('click', () => {
    state.selectedDate = todayLocalISO();
    saveState();
    renderReportView();
  });

  const updateReadoutFromBar = (barBtn) => {
    if (!barBtn) return;
    state.selectedBucketKey = barBtn.dataset.bucketKey;
    document.querySelectorAll('.bar-col').forEach((el) => {
      el.classList.toggle('is-selected', el === barBtn);
    });
    const readout = document.getElementById('trend-readout');
    if (readout) {
      readout.textContent = `${barBtn.dataset.bucketLabel}：持诵 ${barBtn.dataset.bucketCount} 遍 · 覆盖 ${barBtn.dataset.bucketUnique} 项`;
    }
  };
  document.getElementById('trend-chart-root')?.addEventListener('click', (e) => {
    updateReadoutFromBar(e.target.closest('.bar-col'));
  });
  document.getElementById('trend-chart-root')?.addEventListener('pointerover', (e) => {
    updateReadoutFromBar(e.target.closest('.bar-col'));
  });

  document.getElementById('heatmap-grid')?.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-hm-date]');
    if (!cell) return;
    state.selectedHeatmapDate = cell.dataset.hmDate;
    renderReportView();
  });
  document.getElementById('heatmap-footer')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-jump-date]');
    if (!btn) return;
    state.selectedDate = btn.dataset.jumpDate;
    state.activeTab = 'practice';
    saveState();
    renderActiveTab();
  });

  document.getElementById('panel-report')?.addEventListener('click', (e) => {
    const jumpItemBtn = e.target.closest('[data-jump-item]');
    if (jumpItemBtn) {
      jumpToPracticeItem(jumpItemBtn.dataset.jumpItem, jumpItemBtn.dataset.jumpScope);
      return;
    }
    const jumpScene = e.target.closest('[data-jump-scene]');
    if (jumpScene) {
      state.scope = state.reportScope;
      state.filters = {
        query: '',
        category: jumpScene.dataset.jumpScene,
        difficulty: 'ALL',
        completion: 'ALL',
      };
      state.activeTab = 'practice';
      saveState();
      renderActiveTab();
      return;
    }
    const jumpDiff = e.target.closest('[data-jump-difficulty]');
    if (jumpDiff) {
      state.scope = state.reportScope;
      state.filters = {
        query: '',
        category: 'ALL',
        difficulty: jumpDiff.dataset.jumpDifficulty,
        completion: 'ALL',
      };
      state.activeTab = 'practice';
      saveState();
      renderActiveTab();
    }
  });

  // Backup & Offline controls
  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    const exportedDate = todayLocalISO();
    const json = encodeBackup(state.logsByDate, state.preferences, exportedDate);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pini-riyong-backup-${exportedDate}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBackupFeedback(`已生成备份文件 pini-riyong-backup-${exportedDate}.json`, false);
    showToast('JSON 备份已导出');
  });

  document.getElementById('btn-copy-json')?.addEventListener('click', async () => {
    const json = encodeBackup(state.logsByDate, state.preferences, todayLocalISO());
    try {
      await navigator.clipboard.writeText(json);
      showBackupFeedback('备份 JSON 已复制到剪贴板', false);
      showToast('已复制备份 JSON');
    } catch {
      const ta = document.getElementById('import-json-textarea');
      if (ta) {
        ta.value = json;
        ta.parentElement.open = true;
      }
      showBackupFeedback('已将备份 JSON 填入下方文本框，可手动全选复制', false);
    }
  });

  document.getElementById('import-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      handleImportJsonText(text);
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('btn-import-text')?.addEventListener('click', () => {
    const text = document.getElementById('import-json-textarea')?.value?.trim() || '';
    if (!text) {
      showBackupFeedback('请先在文本框中粘贴 JSON 备份内容', true);
      return;
    }
    handleImportJsonText(text);
  });

  document.getElementById('btn-refresh-cache')?.addEventListener('click', async () => {
    const detail = document.getElementById('sw-detail-status');
    if (detail) detail.textContent = '正在刷新离线缓存…';
    const res = await postSwMessage({ type: 'refresh' });
    if (res && res.ok) {
      await refreshSwStatusUI();
      showToast('离线缓存已刷新完成');
    } else {
      await refreshSwStatusUI();
    }
  });

  document.getElementById('btn-request-persist')?.addEventListener('click', async () => {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      const granted = await navigator.storage.persist();
      await refreshStoragePersistUI();
      showToast(granted ? '已开启持久存储保护' : '浏览器已记录存储保护请求');
    }
  });
}

async function init() {
  applyThemeAndFont();
  bindEvents();

  try {
    const res = await fetch('./data/practices_catalog.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawCatalog = await res.json();
    state.catalog = indexCatalog(rawCatalog);
    renderActiveTab();
  } catch (err) {
    const root = document.getElementById('practice-list-root');
    if (root) {
      root.innerHTML = `<div class="empty-state-card">典籍目录加载失败（${escapeHtml(err?.message || '未知错误')}），请检查网络连接后刷新重试。</div>`;
    }
  }

  registerServiceWorker();
}

init();
