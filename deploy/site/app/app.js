(() => {
  const RUNTIME = {
    webClient: document.documentElement?.dataset?.client === 'web' || window.GRPG_WEB_CLIENT === true,
    cloudOnly: document.documentElement?.dataset?.cloudOnly === 'true' || window.GRPG_CLOUD_ONLY === true,
    hideCombat: document.documentElement?.dataset?.hideCombat === 'true' || window.GRPG_HIDE_COMBAT === true
  };
  const WEB_MEMORY = new Map();
  const WEB_RUNTIME_CONFIG = (window.GRPG_WEB_RUNTIME && typeof window.GRPG_WEB_RUNTIME === 'object') ? window.GRPG_WEB_RUNTIME : {};

  const DEFAULTS = {
    backend: 'pocketbase',
    url: String(WEB_RUNTIME_CONFIG.url || 'https://sync.grpg-sync.ru').trim(),
    campaignId: String(WEB_RUNTIME_CONFIG.campaignId || 'main').trim() || 'main',
    appUsersCollection: String(WEB_RUNTIME_CONFIG.appUsersCollection || 'app_users').trim() || 'app_users',
    tableName: String(WEB_RUNTIME_CONFIG.tableName || 'campaign_snapshots').trim() || 'campaign_snapshots',
    playerTableName: String(WEB_RUNTIME_CONFIG.playerTableName || 'campaign_players').trim() || 'campaign_players',
    chatTableName: String(WEB_RUNTIME_CONFIG.chatTableName || 'campaign_messages').trim() || 'campaign_messages',
    combatRuntimeTableName: String(WEB_RUNTIME_CONFIG.combatRuntimeTableName || 'campaign_combat_runtime').trim() || 'campaign_combat_runtime',
    assetsCollection: String(WEB_RUNTIME_CONFIG.assetsCollection || 'campaign_assets').trim() || 'campaign_assets'
  };

  const KEYS = {
    config: 'grpg.mobile.syncConfig.v1',
    cache: 'grpg.mobile.cache.v1',
    session: 'grpg.mobile.session.v1',
    auth: 'grpg.web.pocketbaseAuth.v1',
    remember: 'grpg.web.rememberLogin.v1',
    galaxyView: 'grpg.web.galaxyView.v1'
  };
  const WEB_REMEMBER_MAX_MS = 30 * 24 * 60 * 60 * 1000;

  const App = {
    config: null,
    auth: { token: '', expiresAt: 0 },
    rememberLogin: false,
    rememberUntil: 0,
    cache: { snapshot: null, players: [], chat: [], combatRuntime: null, fetchedAt: null },
    session: null,
    data: {
      world: null,
      state: null,
      players: new Map(),
      playerRows: new Map(),
      systems: [],
      planets: new Map(),
      articles: new Map(),
      articleList: [],
      newsList: [],
      tasksList: [],
      npcs: new Map(),
      flora: new Map(),
      fauna: new Map(),
      items: new Map(),
      combatScenes: [],
      combatRuntime: null,
      combatRuntimeByScene: new Map(),
      chatRows: [],
      campaigns: new Map(),
      skills: new Map(),
      factions: new Map(),
      organizations: new Map()
    },
    ui: {
      boot: 'login',
      screen: 'home',
      archiveTab: 'articles',
      selectedArchiveId: '',
      selectedArchiveType: 'article',
      selectedThreadKey: '',
      selectedCombatSceneId: '',
      selectedCampaignId: 'all',
      focusedSystemId: '',
      galaxySelectedSystemId: '',
      galaxySelectedPlanetId: '',
      galaxyDesktopActive: false,
      galaxyCamera: null,
      archiveQuery: '',
      archiveScopeV1079: 'section',
      archiveCategoryV1079: 'all',
      archiveStatusV1079: 'all',
      archiveSortV1079: 'title',
      directArticleIdV1082: '',
      directRelatedEntityV1100: null,
      profileTab: 'main',
      profileItemModal: null,
      skillZoom: 1,
      combatFullscreen: false,
      combatViewByScene: {},
      lastLivePullAt: null,
      chatDrafts: {},
      lastSnapshotRevision: 0,
      lastChatStamp: null,
      lastCombatStamp: null
    },
    realtime: {
      reconnectTimer: null,
      eventKeys: new Set(),
      connected: false,
      hadConnection: false,
      lastEventAt: 0,
      lastResyncAt: 0
    },
    busy: false
  };

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function deep(value) {
    try { return JSON.parse(JSON.stringify(value)); }
    catch { return value; }
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function jsonStorageRead(storage, key, fallback = null) {
    try {
      const raw = storage?.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function jsonStorageWrite(storage, key, value) {
    try {
      storage?.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function jsonStorageRemove(storage, key) {
    try { storage?.removeItem(key); } catch {}
  }

  function sanitizedConfig(config = App.config) {
    const clean = normalizeConfig(config || {});
    return clean;
  }

  function readRememberState() {
    if (!RUNTIME.cloudOnly) return { enabled: false, expiresAt: 0 };
    const saved = jsonStorageRead(window.localStorage, KEYS.remember, null);
    const expiresAt = Number(saved?.expiresAt || 0);
    if (!saved?.enabled || expiresAt <= Date.now()) {
      jsonStorageRemove(window.localStorage, KEYS.remember);
      [KEYS.config, KEYS.cache, KEYS.session, KEYS.auth].forEach(key => jsonStorageRemove(window.localStorage, key));
      return { enabled: false, expiresAt: 0 };
    }
    return { enabled: true, expiresAt };
  }

  function syncRememberControls() {
    const control = $('#login-remember-login');
    if (!control) return;
    let hasExplicitRememberState = false;
    try { hasExplicitRememberState = Boolean(window.localStorage.getItem(KEYS.remember)); } catch {}
    control.checked = hasExplicitRememberState ? Boolean(App.rememberLogin) : true;
  }

  async function setRememberLogin(enabled, { extend = false } = {}) {
    if (!RUNTIME.cloudOnly) return;
    App.rememberLogin = Boolean(enabled);
    if (App.rememberLogin) {
      const currentExpiry = Number(App.rememberUntil || 0);
      App.rememberUntil = extend || currentExpiry <= Date.now()
        ? Date.now() + WEB_REMEMBER_MAX_MS
        : currentExpiry;
      jsonStorageWrite(window.localStorage, KEYS.remember, {
        enabled: true,
        createdAt: new Date().toISOString(),
        expiresAt: App.rememberUntil
      });
      jsonStorageWrite(window.localStorage, KEYS.config, sanitizedConfig());
      if (App.session) jsonStorageWrite(window.localStorage, KEYS.session, App.session);
      if (App.auth?.token) jsonStorageWrite(window.localStorage, KEYS.auth, App.auth);
      const readMarkers = jsonStorageRead(window.sessionStorage, MOBILE_READ_MARKERS_KEY, null);
      if (readMarkers) jsonStorageWrite(window.localStorage, MOBILE_READ_MARKERS_KEY, readMarkers);
      [KEYS.config, KEYS.session, KEYS.auth, MOBILE_READ_MARKERS_KEY].forEach(key => jsonStorageRemove(window.sessionStorage, key));
    } else {
      App.rememberUntil = 0;
      jsonStorageRemove(window.localStorage, KEYS.remember);
      [KEYS.config, KEYS.cache, KEYS.session, KEYS.auth].forEach(key => jsonStorageRemove(window.localStorage, key));
      jsonStorageWrite(window.sessionStorage, KEYS.config, sanitizedConfig());
      if (App.session) jsonStorageWrite(window.sessionStorage, KEYS.session, App.session);
      if (App.auth?.token) jsonStorageWrite(window.sessionStorage, KEYS.auth, App.auth);
      const readMarkers = jsonStorageRead(window.localStorage, MOBILE_READ_MARKERS_KEY, null);
      if (readMarkers) jsonStorageWrite(window.sessionStorage, MOBILE_READ_MARKERS_KEY, readMarkers);
      jsonStorageRemove(window.localStorage, MOBILE_READ_MARKERS_KEY);
    }
    syncRememberControls();
  }

  function notify(text, tone = 'ok') {
    const stack = $('#toast-stack');
    if (!stack) return;
    const node = document.createElement('div');
    node.className = `toast ${tone}`;
    node.textContent = text;
    stack.appendChild(node);
    setTimeout(() => node.remove(), 3800);
  }

  function formatCredits(value) {
    return `${Number(value || 0).toLocaleString('ru-RU')} cr`;
  }

  const GRPG_LORE_YEAR_V1075 = 3616;
  const GRPG_LORE_ERA_V1075 = 'В.Э.';
  function formatDate(value) {
    if (!value) return '—';
    const source = String(value).trim();
    const dateOnly = source.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    let day, month, hour = 0, minute = 0;
    if (dateOnly) {
      month = Number(dateOnly[2]);
      day = Number(dateOnly[3]);
    } else {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return source;
      day = date.getDate();
      month = date.getMonth() + 1;
      hour = date.getHours();
      minute = date.getMinutes();
    }
    const pad = number => String(number).padStart(2, '0');
    const dateText = `${pad(day)}.${pad(month)}.${GRPG_LORE_YEAR_V1075} ${GRPG_LORE_ERA_V1075}`;
    return dateOnly ? dateText : `${dateText}, ${pad(hour)}:${pad(minute)}`;
  }
  window.GRPGCosmeticDateV1075 = Object.freeze({ year: GRPG_LORE_YEAR_V1075, era: GRPG_LORE_ERA_V1075, format: formatDate });

  function initials(name) {
    return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]?.toUpperCase() || '').join('') || '?';
  }

  function slugText(value) {
    return String(value || '').trim().toLowerCase();
  }

  function stripHtml(value) {
    return String(value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function normalizeConfig(payload = {}) {
    const requestedUrl = String(payload.url || DEFAULTS.url).trim();
    return {
      backend: 'pocketbase',
      provider: 'pocketbase',
      url: requestedUrl || DEFAULTS.url,
      appUsersCollection: String(payload.appUsersCollection || payload.pocketbaseUsersCollection || DEFAULTS.appUsersCollection).trim() || DEFAULTS.appUsersCollection,
      campaignId: String(payload.campaignId || DEFAULTS.campaignId || 'main').trim() || 'main',
      deviceLabel: String(payload.deviceLabel || '').trim(),
      tableName: String(payload.tableName || DEFAULTS.tableName).trim() || DEFAULTS.tableName,
      playerTableName: String(payload.playerTableName || DEFAULTS.playerTableName).trim() || DEFAULTS.playerTableName,
      chatTableName: String(payload.chatTableName || DEFAULTS.chatTableName).trim() || DEFAULTS.chatTableName,
      combatRuntimeTableName: String(payload.combatRuntimeTableName || DEFAULTS.combatRuntimeTableName).trim() || DEFAULTS.combatRuntimeTableName,
      assetsCollection: String(payload.assetsCollection || payload.pocketbaseAssetsCollection || DEFAULTS.assetsCollection).trim() || DEFAULTS.assetsCollection
    };
  }

  function isPocketBaseConfig() {
    return true;
  }

  function hasConfig(config = App.config) {
    return Boolean(config?.url && config?.campaignId);
  }

  function encodeStoragePath(path) {
    return String(path || '').split('/').map(part => encodeURIComponent(part)).join('/');
  }

  function publicStorageUrl(storagePath) {
    const cleanPath = String(storagePath || '').trim();
    return /^https?:/i.test(cleanPath) ? cleanPath : '';
  }

  function resolveMediaUrl(source, storagePath = '') {
    const raw = String(source || '').trim();
    const storageUrl = publicStorageUrl(storagePath);
    if (storageUrl) return storageUrl;
    if (!raw) return '';
    if (/^(data:|blob:|https?:|content:|capacitor:|file:)/i.test(raw)) {
      return encodeURI(raw).replace(/%5C/g, '/');
    }
    if (/^[a-z]:\\/i.test(raw) || raw.includes('\\') || raw.startsWith('/world-data/') || raw.includes('/world-data/')) {
      return '';
    }
    if (raw.startsWith('./') || raw.startsWith('../') || raw.startsWith('/')) {
      return encodeURI(raw).replace(/%5C/g, '/');
    }
    if (/^[\w./-]+\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(raw)) {
      return encodeURI(raw).replace(/%5C/g, '/');
    }
    return raw;
  }

  function renderAvatar(player, sizeClass = '') {
    const image = resolveMediaUrl(player?.image || player?.avatarImage || player?.photo, player?.imageStoragePath || player?.avatarImageStoragePath || player?.photoStoragePath || '');
    if (image) return `<div class="avatar-circle ${sizeClass}"><img src="${esc(image)}" alt="${esc(player?.displayName || player?.id || 'avatar')}" /></div>`;
    return `<div class="avatar-circle ${sizeClass}">${esc(player?.avatarGlyph || initials(player?.displayName || player?.id))}</div>`;
  }

  function mediaFromEntity(entity) {
    if (!entity) return '';
    const pairs = [
      ['image', 'imageStoragePath'],
      ['coverImage', 'coverImageStoragePath'],
      ['avatarImage', 'avatarImageStoragePath'],
      ['photo', 'photoStoragePath'],
      ['portrait', 'portraitStoragePath'],
      ['thumbnail', 'thumbnailStoragePath'],
      ['art', 'artStoragePath'],
      ['backgroundImage', 'backgroundImageStoragePath']
    ];
    for (const [srcField, pathField] of pairs) {
      const url = resolveMediaUrl(entity?.[srcField] || '', entity?.[pathField] || '');
      if (url) return url;
    }
    if (entity._type === 'article') {
      const planetId = Array.isArray(entity.relatedPlanetIds) ? entity.relatedPlanetIds[0] : '';
      if (planetId && App.data.planets.has(planetId)) return mediaFromEntity(App.data.planets.get(planetId));
    }
    if (entity._type === 'system') {
      const firstPlanet = Array.isArray(entity.planetIds) ? entity.planetIds.map(id => App.data.planets.get(id)).find(Boolean) : null;
      if (firstPlanet) return mediaFromEntity(firstPlanet);
    }
    return '';
  }

  function renderEntityThumb(entity, mode = 'tile') {
    const image = mediaFromEntity(entity);
    const title = entity?.name || entity?.title || entity?.displayName || entity?.id || '—';
    const isItem = Boolean(entity?.id && App.data.items?.has?.(entity.id));
    const cls = `${mode === 'hero' ? 'entity-hero-image' : 'entity-thumb'}${isItem ? ' entity-item-media-v1060' : ''}`;
    if (image) return `<div class="${cls}"><img src="${esc(image)}" alt="${esc(title)}" /></div>`;
    const glyph = initials(title);
    return `<div class="${cls} placeholder-thumb"><span>${esc(glyph)}</span></div>`;
  }

  function renderEntityAvatar(entity, label = '', sizeClass = '') {
    const image = mediaFromEntity(entity);
    const title = label || entity?.name || entity?.title || entity?.displayName || entity?.id || '—';
    if (image) return `<div class="avatar-circle ${sizeClass}"><img src="${esc(image)}" alt="${esc(title)}" /></div>`;
    return `<div class="avatar-circle ${sizeClass}">${esc(entity?.avatarGlyph || initials(title))}</div>`;
  }

  function equipmentLabel(slot) {
    return ({ primaryWeapon: 'Основное оружие / щит', secondaryWeapon: 'Вторичное оружие', armor: 'Броня' }[slot] || slot);
  }

  function findPlayerById(playerId) {
    return App.data.players.get(playerId) || null;
  }

  function findNpcById(npcId) {
    return App.data.npcs.get(npcId) || null;
  }

  function threadEntity(thread) {
    if (!thread) return null;
    if (thread.type === 'npc') return findNpcById(thread.npcId);
    return findPlayerById(thread.otherId);
  }

  function messageActor(row, thread = null) {
    if (!row) return null;
    if (row.sender_type === 'npc' || row.npc_id) return findNpcById(row.npc_id || row.sender_id);
    if (row.sender_id) return findPlayerById(row.sender_id);
    return threadEntity(thread);
  }

  function archiveItemLabel(item) {
    return item?.name || item?.title || item?.id || '—';
  }

  const MOBILE_READ_MARKERS_KEY = 'grpg.mobile.readMarkers.v1';

  function loadMobileReadMarkers() {
    try {
      if (RUNTIME.cloudOnly) {
        const primary = App.rememberLogin ? window.localStorage : window.sessionStorage;
        const secondary = App.rememberLogin ? window.sessionStorage : window.localStorage;
        return jsonStorageRead(primary, MOBILE_READ_MARKERS_KEY, jsonStorageRead(secondary, MOBILE_READ_MARKERS_KEY, {})) || {};
      }
      const parsed = JSON.parse(localStorage.getItem(MOBILE_READ_MARKERS_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveMobileReadMarkers(markers = {}) {
    try {
      if (RUNTIME.cloudOnly) {
        const target = App.rememberLogin ? window.localStorage : window.sessionStorage;
        const other = App.rememberLogin ? window.sessionStorage : window.localStorage;
        jsonStorageWrite(target, MOBILE_READ_MARKERS_KEY, deep(markers || {}));
        jsonStorageRemove(other, MOBILE_READ_MARKERS_KEY);
        return;
      }
      localStorage.setItem(MOBILE_READ_MARKERS_KEY, JSON.stringify(markers || {}));
    } catch {}
  }

  function isArchiveArticleRead(id) {
    const key = String(id || '').trim();
    if (!key) return true;
    return Boolean(loadMobileReadMarkers().articles?.[key]);
  }

  function markArchiveArticleRead(id) {
    const key = String(id || '').trim();
    if (!key) return;
    const markers = loadMobileReadMarkers();
    markers.articles = markers.articles && typeof markers.articles === 'object' ? markers.articles : {};
    markers.articles[key] = new Date().toISOString();
    saveMobileReadMarkers(markers);
  }

  const ARCHIVE_FAVORITES_KEY_V1079 = 'grpg.web.archiveFavorites.v1079';
  const ARCHIVE_RECENT_KEY_V1079 = 'grpg.web.archiveRecent.v1079';
  const ARCHIVE_SECTION_LABELS_V1079 = { articles: 'Статьи', planets: 'Планеты', systems: 'Системы', equipment: 'Снаряжение' };

  function archiveUserKeyWebV1079() {
    return String(App.session?.userId || 'guest');
  }

  function readArchiveLocalMapV1079(key) {
    try {
      const value = JSON.parse(window.localStorage.getItem(key) || '{}');
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {};
    }
  }

  function writeArchiveLocalMapV1079(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value || {})); } catch {}
  }

  function archiveEntryKeyV1079(itemOrType, id = '') {
    if (itemOrType && typeof itemOrType === 'object') return `${String(itemOrType._type || '')}:${String(itemOrType.id || '')}`;
    return `${String(itemOrType || '')}:${String(id || '')}`;
  }

  function archiveFavoritesV1079() {
    const map = readArchiveLocalMapV1079(ARCHIVE_FAVORITES_KEY_V1079);
    return new Set((map[archiveUserKeyWebV1079()] || []).map(String));
  }

  function toggleArchiveFavoriteV1079(type, id) {
    const map = readArchiveLocalMapV1079(ARCHIVE_FAVORITES_KEY_V1079);
    const user = archiveUserKeyWebV1079();
    const set = new Set((map[user] || []).map(String));
    const key = archiveEntryKeyV1079(type, id);
    if (set.has(key)) set.delete(key); else set.add(key);
    map[user] = Array.from(set);
    writeArchiveLocalMapV1079(ARCHIVE_FAVORITES_KEY_V1079, map);
  }

  function archiveRecentV1079() {
    const map = readArchiveLocalMapV1079(ARCHIVE_RECENT_KEY_V1079);
    return Array.isArray(map[archiveUserKeyWebV1079()]) ? map[archiveUserKeyWebV1079()].map(String) : [];
  }

  function rememberArchiveRecentV1079(type, id) {
    const map = readArchiveLocalMapV1079(ARCHIVE_RECENT_KEY_V1079);
    const user = archiveUserKeyWebV1079();
    const key = archiveEntryKeyV1079(type, id);
    map[user] = [key, ...(Array.isArray(map[user]) ? map[user] : []).filter(value => String(value) !== key)].slice(0, 30);
    writeArchiveLocalMapV1079(ARCHIVE_RECENT_KEY_V1079, map);
  }

  function archiveSectionForTypeV1079(type) {
    return ({ article: 'articles', planet: 'planets', system: 'systems', item: 'equipment' })[String(type || '')] || 'articles';
  }

  function archiveBaseCategoryV1079(item = {}) {
    if (item._type === 'article') return String(item.category || item.section || 'Без категории').trim() || 'Без категории';
    if (item._type === 'item') {
      const labels = { weapon: 'Оружие', armor: 'Броня', implant: 'Импланты', stock: 'Акции', equipment: 'Снаряжение', gear: 'Снаряжение' };
      return labels[String(item.type || '').toLowerCase()] || String(item.category || item.type || 'Прочее').trim() || 'Прочее';
    }
    if (item._type === 'planet') return String(item.location?.system || item.location?.obj || item.code || 'Другие планеты').trim() || 'Другие планеты';
    return 'Звёздные системы';
  }

  function archiveCategoryV1079(item = {}, globalScope = false) {
    const base = archiveBaseCategoryV1079(item);
    return globalScope ? `${ARCHIVE_SECTION_LABELS_V1079[archiveSectionForTypeV1079(item._type)]} · ${base}` : base;
  }

  function normalizeArchiveSearchV1079(value) {
    return String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }

  function archiveSearchValuesV1079(value, output = [], depth = 0, key = '') {
    if (value == null || depth > 4) return output;
    if (typeof value === 'string' || typeof value === 'number') {
      const text = String(value);
      if (!/^data:/i.test(text) && !/(image|avatar|media|thumb|background|asset)/i.test(key)) output.push(text);
      return output;
    }
    if (Array.isArray(value)) {
      value.slice(0, 100).forEach(entry => archiveSearchValuesV1079(entry, output, depth + 1, key));
      return output;
    }
    if (typeof value === 'object') Object.entries(value).forEach(([childKey, entry]) => archiveSearchValuesV1079(entry, output, depth + 1, childKey));
    return output;
  }


  function groupedArchiveMarkup(items = [], entity = null, options = {}) {
    if (!items.length) return '<div class="placeholder">Ничего не найдено.</div>';
    const globalScope = Boolean(options.globalScope);
    const forceOpen = Boolean(options.forceOpen);
    const favorites = archiveFavoritesV1079();
    const groups = new Map();
    items.forEach(item => {
      const key = archiveCategoryV1079(item, globalScope);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });
    const ordered = Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ru'));
    return ordered.map(([category, group], groupIndex) => {
      const containsSelected = group.some(item => item.id === entity?.id && item._type === entity?._type);
      return `<details class="archive-group-v1079" data-archive-group="${esc(category)}" ${(forceOpen || (options.openGroups ? options.openGroups.has(category) : containsSelected || groupIndex === 0)) ? 'open' : ''}>
        <summary><span>${esc(category)}</span><span class="archive-group-count-v1079">${group.length}</span></summary>
        <div class="archive-group-list-v1079">${group.map(item => {
        const unread = item._type === 'article' && !isArchiveArticleRead(item.id);
        const favorite = favorites.has(archiveEntryKeyV1079(item));
        return `
          <article class="archive-entry-v1079 ${item.id === entity?.id && item._type === entity?._type ? 'active' : ''} ${unread ? 'unread' : ''}" data-action="select-archive" data-type="${esc(item._type)}" data-id="${esc(item.id)}" tabindex="0" role="button">
            ${renderEntityAvatar(item, archiveItemLabel(item), 'sm')}
            <div class="archive-entry-copy-v1079"><div class="archive-entry-title-v1079">${unread ? '<b class="new-badge">НОВОЕ</b> ' : ''}${esc(archiveItemLabel(item))}</div><div class="small-note archive-entry-summary-v1079">${esc(item.summary || item.subtitle || archiveBaseCategoryV1079(item))}</div></div>
            <button class="archive-favorite-v1079 ${favorite ? 'active' : ''}" type="button" data-action="archive-favorite-v1079" data-type="${esc(item._type)}" data-id="${esc(item.id)}" aria-label="${favorite ? 'Убрать из избранного' : 'Добавить в избранное'}">${favorite ? '★' : '☆'}</button>
          </article>
        `;
      }).join('')}</div></details>`;
    }).join('');
  }

  function sortArchiveItemsForMobile(items = [], tab = '') {
    // Stable order: category grouping happens later, items are always alphabetical.
    // (Unread-first sorting made tiles jump to a new grid position the moment an
    // article was read — the list must not reorder itself while browsing.)
    const list = [...(Array.isArray(items) ? items : [])];
    return list.sort((a, b) => slugText(archiveItemLabel(a)).localeCompare(slugText(archiveItemLabel(b)), 'ru'));
  }

  function normalizeRichHtml(html = '', options = {}) {
    const template = document.createElement('template');
    template.innerHTML = String(html || '');
    const preserveEmptyInteractiveImages = options.interactive === true && Boolean(template.content.querySelector('script'));
    template.content.querySelectorAll('img').forEach(img => {
      const src = resolveMediaUrl(img.getAttribute('src') || '', img.getAttribute('data-storage-path') || img.dataset.storagePath || '');
      if (!src) {
        // Interactive articles may intentionally keep an empty image element
        // and assign its source later from their isolated script.
        if (preserveEmptyInteractiveImages) return;
        const stub = document.createElement('div');
        stub.className = 'media-missing';
        stub.textContent = 'Изображение недоступно на мобильном устройстве';
        img.replaceWith(stub);
        return;
      }
      img.setAttribute('src', src);
      img.setAttribute('loading', 'lazy');
      img.setAttribute('decoding', 'async');
    });
    template.content.querySelectorAll('a[href]').forEach(link => {
      const href = String(link.getAttribute('href') || '').trim();
      if (!href || linkedArticleIdV1082(href) || linkedCharacterTargetV1086(href).entityId) return;
      if (/^(https?:|mailto:|tel:|#)/i.test(href)) return;
      link.setAttribute('href', resolveMediaUrl(href));
    });
    const normalized = template.innerHTML;
    if (window.GRPGRichTextScope?.isolateHtml) return window.GRPGRichTextScope.isolateHtml(normalized, '', options);
    template.content.querySelectorAll('style, script, link[rel~="stylesheet"], link[as="style"]').forEach(node => node.remove());
    return `<div class="grpgi-rich-scope-v1081">${template.innerHTML}</div>`;
  }

  function normalizeProfileLoreHtmlV1103(value = '') {
    const source = String(value || '');
    const html = /<\/?[a-z][^>]*>/i.test(source)
      ? source
      : esc(source).replace(/\r?\n/g, '<br>');
    return normalizeRichHtml(html);
  }

  function linkedArticleIdV1082(value = '') {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const direct = raw.match(/^(?:article:|local-article:)(.+)$/i);
    const uri = raw.match(/^(?:article|local-article):\/\/(.+)$/i);
    const id = String(direct?.[1] || uri?.[1] || '').replace(/^\/+/, '').trim();
    if (!id) return '';
    try { return decodeURIComponent(id); } catch { return id; }
  }

  function linkedCharacterTargetV1086(value = '', link = null) {
    const raw = String(value || '').trim();
    const match = raw.match(/^(player|character|npc):(?:\/\/)?(.+)$/i);
    const entityType = String(link?.dataset?.entityType || match?.[1] || '').toLowerCase();
    const encodedId = String(link?.dataset?.entityId || match?.[2] || '').replace(/^\/+/, '').trim();
    if (!encodedId) return { entityType: '', entityId: '' };
    let entityId = encodedId;
    try { entityId = decodeURIComponent(encodedId); } catch {}
    return { entityType: entityType === 'character' ? 'player' : entityType, entityId };
  }

  function articleSearchOnlyV1082(article = {}) {
    return article.searchOnly === true || String(article.searchOnly || '').toLowerCase() === 'true';
  }

  function maxUpdatedAt(rows = []) {
    let value = null;
    rows.forEach(row => {
      const stamp = row?.updated_at || row?.client_updated_at || row?.created_at || null;
      if (!stamp) return;
      if (!value || new Date(stamp) > new Date(value)) value = stamp;
    });
    return value;
  }

  function combatRowActiveSceneId(row) {
    return String(row?.active_scene_id || row?.activeSceneId || '').trim();
  }

  function combatRowRuntime(row) {
    if (!row) return {};
    const raw = row.runtime_json || row.runtime || {};
    return raw && typeof raw === 'object' ? deep(raw) : {};
  }

  function mergeCombatRuntime(current, incoming) {
    if (!current) return incoming ? deep(incoming) : null;
    if (!incoming) return deep(current);
    const currentRevision = Number(current.revision || 0);
    const incomingRevision = Number(incoming.revision || 0);
    if (incomingRevision && incomingRevision !== currentRevision) return incomingRevision > currentRevision ? deep(incoming) : deep(current);
    const currentStamp = new Date(current.updated_at || current.client_updated_at || 0).getTime();
    const incomingStamp = new Date(incoming.updated_at || incoming.client_updated_at || 0).getTime();
    const preferred = incomingStamp >= currentStamp ? deep(incoming) : deep(current);
    const fallback = incomingStamp >= currentStamp ? deep(current) : deep(incoming);
    return {
      ...fallback,
      ...preferred,
      scene_json: preferred.scene_json || preferred.scene || fallback.scene_json || fallback.scene || {},
      runtime_json: preferred.runtime_json || preferred.runtime || fallback.runtime_json || fallback.runtime || {}
    };
  }

  function getCombatSceneRuntime(sceneId) {
    const key = String(sceneId || '').trim();
    if (!key) return {};
    const cached = App.data.combatRuntimeByScene instanceof Map ? App.data.combatRuntimeByScene.get(key) : null;
    if (cached && typeof cached === 'object') return cached;
    const activeSceneId = combatRowActiveSceneId(App.data.combatRuntime);
    if (activeSceneId && activeSceneId === key) return combatRowRuntime(App.data.combatRuntime);
    return {};
  }

  function getCombatView(sceneId) {
    const key = String(sceneId || '').trim();
    const current = App.ui.combatViewByScene?.[key] || {};
    return {
      scale: clamp(Number(current.scale || 1), 1, 4),
      panX: Number(current.panX || 0),
      panY: Number(current.panY || 0)
    };
  }

  function setCombatView(sceneId, patch = {}, viewport = null) {
    const key = String(sceneId || '').trim();
    if (!key) return getCombatView(key);
    const base = getCombatView(key);
    const scale = clamp(Number(patch.scale ?? base.scale), 1, 4);
    let panX = Number(patch.panX ?? base.panX);
    let panY = Number(patch.panY ?? base.panY);
    if (viewport) {
      const rect = viewport.getBoundingClientRect();
      const maxX = Math.max(0, ((rect.width * scale) - rect.width) / 2);
      const maxY = Math.max(0, ((rect.height * scale) - rect.height) / 2);
      panX = clamp(panX, -maxX, maxX);
      panY = clamp(panY, -maxY, maxY);
    }
    const next = { scale, panX, panY };
    App.ui.combatViewByScene = { ...(App.ui.combatViewByScene || {}), [key]: next };
    return next;
  }

  function combatStageTransformStyle(sceneId) {
    const view = getCombatView(sceneId);
    return `--cam-scale:${view.scale};--cam-pan-x:${view.panX}px;--cam-pan-y:${view.panY}px;`;
  }

  function bindCombatViewport(viewport) {
    if (!viewport || viewport.dataset.bound === '1') return;
    viewport.dataset.bound = '1';
    const sceneId = String(viewport.dataset.sceneId || '').trim();
    if (!sceneId) return;
    viewport.style.touchAction = 'none';
    const state = { pointers: new Map(), dragOrigin: null, pinchBase: null };

    const midpoint = pts => ({ x: pts.reduce((sum, pt) => sum + pt.x, 0) / pts.length, y: pts.reduce((sum, pt) => sum + pt.y, 0) / pts.length });
    const distance = (a, b) => Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0));

    const refreshStage = () => {
      const stage = viewport.querySelector('.combat-board-stage');
      if (!stage) return;
      const view = setCombatView(sceneId, {}, viewport);
      stage.style.setProperty('--cam-scale', String(view.scale));
      stage.style.setProperty('--cam-pan-x', `${view.panX}px`);
      stage.style.setProperty('--cam-pan-y', `${view.panY}px`);
    };

    const resetFromPointers = () => {
      const points = [...state.pointers.values()];
      if (points.length >= 2) {
        const pair = points.slice(0, 2);
        const view = getCombatView(sceneId);
        state.pinchBase = { center: midpoint(pair), distance: Math.max(12, distance(pair[0], pair[1])), scale: view.scale, panX: view.panX, panY: view.panY };
        state.dragOrigin = null;
        return;
      }
      state.pinchBase = null;
      if (points.length === 1) {
        const point = points[0];
        const view = getCombatView(sceneId);
        state.dragOrigin = { x: point.x, y: point.y, panX: view.panX, panY: view.panY };
        return;
      }
      state.dragOrigin = null;
    };

    viewport.addEventListener('pointerdown', event => {
      state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      viewport.setPointerCapture?.(event.pointerId);
      resetFromPointers();
      event.preventDefault();
    });

    viewport.addEventListener('pointermove', event => {
      if (!state.pointers.has(event.pointerId)) return;
      state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const points = [...state.pointers.values()];
      if (points.length >= 2 && state.pinchBase) {
        const pair = points.slice(0, 2);
        const center = midpoint(pair);
        const nextScale = clamp(state.pinchBase.scale * (distance(pair[0], pair[1]) / Math.max(12, state.pinchBase.distance)), 1, 4);
        setCombatView(sceneId, {
          scale: nextScale,
          panX: state.pinchBase.panX + (center.x - state.pinchBase.center.x),
          panY: state.pinchBase.panY + (center.y - state.pinchBase.center.y)
        }, viewport);
        refreshStage();
        event.preventDefault();
        return;
      }
      if (points.length === 1 && state.dragOrigin) {
        const point = points[0];
        setCombatView(sceneId, {
          panX: state.dragOrigin.panX + (point.x - state.dragOrigin.x),
          panY: state.dragOrigin.panY + (point.y - state.dragOrigin.y)
        }, viewport);
        refreshStage();
        event.preventDefault();
      }
    });

    const releasePointer = event => {
      state.pointers.delete(event.pointerId);
      viewport.releasePointerCapture?.(event.pointerId);
      resetFromPointers();
    };

    viewport.addEventListener('pointerup', releasePointer);
    viewport.addEventListener('pointercancel', releasePointer);
    viewport.addEventListener('pointerleave', event => {
      if (state.pointers.size <= 1) releasePointer(event);
    });
    viewport.addEventListener('wheel', event => {
      event.preventDefault();
      const current = getCombatView(sceneId);
      const factor = event.deltaY < 0 ? 1.12 : 0.9;
      setCombatView(sceneId, { scale: clamp(current.scale * factor, 1, 4) }, viewport);
      refreshStage();
    }, { passive: false });

    refreshStage();
  }

  function initCombatViewports() {
    $$('.combat-board-viewport').forEach(bindCombatViewport);
  }

  let renderDeferredForCompositionV183 = false;
  function renderActiveScreenSafely() {
    if (App.ui.boot !== 'app') return;
    if (window.GRPGFocusKeeperV183?.isComposing()) { renderDeferredForCompositionV183 = true; return; }
    const scrollY = window.scrollY || 0;
    renderCurrentScreen();
    window.scrollTo({ top: scrollY, left: 0, behavior: 'auto' });
  }
  document.addEventListener('compositionend', () => {
    if (!renderDeferredForCompositionV183) return;
    renderDeferredForCompositionV183 = false;
    queueMicrotask(() => renderActiveScreenSafely());
  });

  function renderAffectedScreens(changed = {}) {
    if (App.ui.boot === 'login') {
      renderLogin();
      return;
    }
    if (App.ui.boot !== 'app') return;
    const active = App.ui.screen;
    const desktopGalaxyActive = active === 'home'
      && App.ui.galaxyDesktopActive
      && window.matchMedia('(min-width: 901px)').matches
      && WebGalaxyMap.isMounted();

    // The desktop galaxy owns its canvas and camera. World/player realtime updates
    // mutate only the data model and inspector; never rebuild the map DOM.
    if (desktopGalaxyActive && (changed.snapshot || changed.players)) {
      WebGalaxyMap.onDataChanged(changed);
      return;
    }

    if ((changed.chat && active === 'chat') || (changed.combat && active === 'combat') || (changed.players && active === 'profile') || (changed.snapshot && ['home', 'archive', 'market', 'tasks', 'news'].includes(active))) {
      renderActiveScreenSafely();
      return;
    }
    if (changed.players && ['home', 'market', 'chat', 'tasks', 'news'].includes(active)) {
      renderActiveScreenSafely();
    }
  }

  async function storageGet(key, fallback = null) {
    try {
      if (RUNTIME.cloudOnly) {
        if (key === KEYS.cache) return fallback;
        const primary = App.rememberLogin ? window.localStorage : window.sessionStorage;
        const secondary = App.rememberLogin ? window.sessionStorage : window.localStorage;
        const missing = {};
        const first = jsonStorageRead(primary, key, missing);
        if (first !== missing) return deep(first);
        const second = jsonStorageRead(secondary, key, missing);
        return second !== missing ? deep(second) : fallback;
      }
      const preferences = window.Capacitor?.Plugins?.Preferences;
      if (preferences?.get) {
        const res = await preferences.get({ key });
        return res?.value ? JSON.parse(res.value) : fallback;
      }
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  async function storageSet(key, value) {
    if (RUNTIME.cloudOnly) {
      if (key === KEYS.cache) return;
      const safeValue = key === KEYS.config ? sanitizedConfig(value) : deep(value);
      const target = App.rememberLogin ? window.localStorage : window.sessionStorage;
      const other = App.rememberLogin ? window.sessionStorage : window.localStorage;
      jsonStorageWrite(target, key, safeValue);
      jsonStorageRemove(other, key);
      return;
    }
    const raw = JSON.stringify(value);
    const preferences = window.Capacitor?.Plugins?.Preferences;
    if (preferences?.set) return preferences.set({ key, value: raw });
    window.localStorage.setItem(key, raw);
  }

  async function storageRemove(key) {
    if (RUNTIME.cloudOnly) {
      WEB_MEMORY.delete(key);
      jsonStorageRemove(window.localStorage, key);
      jsonStorageRemove(window.sessionStorage, key);
      return;
    }
    const preferences = window.Capacitor?.Plugins?.Preferences;
    if (preferences?.remove) return preferences.remove({ key });
    window.localStorage.removeItem(key);
  }


  function pbBaseUrl(config = App.config) {
    return String(config?.url || '').trim().replace(/\/+$/, '');
  }

  function pbCollection(config, key) {
    if (key === 'users') return config.appUsersCollection || DEFAULTS.appUsersCollection;
    if (key === 'snapshot') return config.tableName || DEFAULTS.tableName;
    if (key === 'players') return config.playerTableName || DEFAULTS.playerTableName;
    if (key === 'chat') return config.chatTableName || DEFAULTS.chatTableName;
    if (key === 'combat') return config.combatRuntimeTableName || DEFAULTS.combatRuntimeTableName;
    if (key === 'assets') return config.assetsCollection || DEFAULTS.assetsCollection;
    return key;
  }

  function pbFilterValue(value = '') {
    return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function pbEq(field, value) {
    return `${field}="${pbFilterValue(value)}"`;
  }

  function pbAnd(...parts) {
    return parts.filter(Boolean).join(' && ');
  }

  async function pbFetch(config, pathname, options = {}) {
    if(String(pathname).includes('/stock-exchange'))throw Error('Биржа отключена');
    const base = pbBaseUrl(config);
    const url = new URL(pathname, `${base}/`);
    Object.entries(options.query || {}).forEach(([key, value]) => {
      if (value == null || value === '') return;
      url.searchParams.set(key, String(value));
    });
    for (let attempt = 0; attempt < 1; attempt += 1) {
      const headers = { ...(options.headers || {}), ...(App.session?.authTokenV212 ? {'X-GRPGI-Session': App.session.authTokenV212} : {}) };
      let body = options.body;
      if (options.json !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(options.json ?? {});
      }
      const response = await fetch(url.toString(), { method: options.method || 'GET', headers, body, ...(options.signal?{signal:options.signal}:{}) });
      const text = await response.text().catch(() => '');
      const payload = text ? (() => { try { return JSON.parse(text); } catch { return { text }; } })() : null;
      if (!response.ok) {
        const detail = payload?.data ? ` // ${JSON.stringify(payload.data)}` : '';
        const error=new Error(`${payload?.message || text || 'PocketBase request failed'}: HTTP ${response.status}${detail}`);error.status=response.status;throw error;
      }
      return payload;
    }
    throw new Error('PocketBase request failed');
  }

  async function pbList(config, key, options = {}) {
    const collection = encodeURIComponent(pbCollection(config, key));
    const payload = await pbFetch(config, `/api/collections/${collection}/records`, {
      query: { page: options.page || 1, perPage: options.perPage || options.limit || 500, filter: options.filter || '', sort: options.sort || '' }
    });
    return Array.isArray(payload?.items) ? payload.items : [];
  }

  async function pbFirst(config, key, filter = '') {
    const rows = await pbList(config, key, { filter, perPage: 1 });
    return rows[0] || null;
  }


  function qs(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value == null || value === '') return;
      search.set(key, value);
    });
    return search.toString();
  }

  function normalizeSnapshotRow(record = {}) {
    if (!record) return null;
    return {
      id: record.id || record._id,
      campaign_id: record.campaign_id || record.campaignId,
      revision: Number(record.revision || 0),
      updated_at: record.updated_at || record.updated || record.updatedAt || null,
      updated_by: record.updated_by || record.updatedBy || null,
      client_updated_at: record.client_updated_at || record.clientUpdatedAt || null,
      world_json: record.world_json || record.worldJson || record.world || {},
      state_json: record.state_json || record.stateJson || record.state || {}
    };
  }

  function composePlayerJsonFromSegments(row = {}) {
    return {
      ...(row.profile_json || {}),
      ...(row.private_state_json || {}),
      inventory: Array.isArray(row.inventory_json) ? deep(row.inventory_json) : []
    };
  }

  function normalizePlayerRow(record = {}) {
    if (!record) return null;
    if (record.playerJson || record.playerId || record.campaignId) {
      const player = record.playerJson || {};
      const inventory = Array.isArray(player.inventory) ? deep(player.inventory) : [];
      const profile = deep(player);
      delete profile.inventory;
      const privateState = {};
      if (profile.currentPlanetId != null) privateState.currentPlanetId = profile.currentPlanetId;
      return {
        id: record.id,
        campaign_id: record.campaignId,
        player_id: record.playerId || player.id,
        version: Number(record.version || 0),
        updated_at: record.updated || record.updatedAt || null,
        updated_by: record.updatedBy || null,
        client_updated_at: record.clientUpdatedAt || null,
        deleted_at: record.deletedAt || null,
        profile_json: profile,
        inventory_json: inventory,
        private_state_json: privateState
      };
    }
    return record;
  }

  function canonicalChatThreadKeyV1090(record = {}) {
    const explicit = String(record.thread_key || record.threadKey || '').trim();
    if (explicit.startsWith('campaign::')) return explicit;
    const directA = String(record.direct_a || record.directA || '').trim();
    const directB = String(record.direct_b || record.directB || '').trim();
    if (directA && directB) return [directA, directB].sort().join('__');
    const kind = String(record.kind || 'direct').toLowerCase();
    const npcId = String(record.npc_id || record.npcId || '').trim();
    const recipientId = String(record.recipient_player_id || record.recipientPlayerId || '').trim();
    if ((kind === 'npc' || npcId) && npcId && recipientId) return `${npcId}__${recipientId}`;
    const senderType = String(record.sender_type || record.senderType || 'player').toLowerCase();
    const senderId = String(record.sender_id || record.senderId || '').trim();
    if (senderType === 'player' && senderId && recipientId) return [senderId, recipientId].sort().join('__');
    return explicit;
  }

  function normalizeChatRow(record = {}) {
    if (!record) return null;
    const retiredThreadKey = String(record.thread_key || record.threadKey || '').trim();
    const retiredKind = String(record.kind || '').trim().toLowerCase();
    if (retiredThreadKey.startsWith('notice::') || retiredKind === 'system_notice') return null;
    const row = {
      id: record.id || null,
      campaign_id: record.campaign_id || record.campaignId || null,
      message_id: record.message_id || record.messageId || null,
      kind: record.kind || 'direct',
      thread_key: record.thread_key || record.threadKey || '',
      sender_type: record.sender_type || record.senderType || 'player',
      sender_id: record.sender_id || record.senderId || null,
      recipient_player_id: record.recipient_player_id || record.recipientPlayerId || null,
      npc_id: record.npc_id || record.npcId || null,
      direct_a: record.direct_a || record.directA || null,
      direct_b: record.direct_b || record.directB || null,
      author_label: record.author_label || record.authorLabel || null,
      body_html: record.body_html || record.bodyHtml || '',
      created_at: record.created_at || record.clientCreatedAt || record.created || record.updated || null,
      edited_at: record.edited_at || record.editedAt || null,
      deleted_at: record.deleted_at || record.deletedAt || null,
      updated_at: record.updated_at || record.updated || record.clientUpdatedAt || null,
      client_updated_at: record.client_updated_at || record.clientUpdatedAt || record.updated || null
    };
    row.thread_key = canonicalChatThreadKeyV1090(row);
    return row;
  }

  function normalizeCombatRow(record = {}) {
    if (!record) return null;
    if (record.activeSceneId || record.campaignId) {
      return {
        id: record.id,
        campaign_id: record.campaignId,
        revision: Number(record.revision || 0),
        updated_at: record.updated || record.updatedAt || null,
        updated_by: record.updatedBy || null,
        client_updated_at: record.clientUpdatedAt || null,
        active_scene_id: record.activeSceneId || '',
        scene_json: record.sceneJson || {},
        runtime_json: record.runtimeJson || {}
      };
    }
    return record;
  }

  const worldSyncClientV301 = window.GRPGWorldSyncV301?.createClient();
  async function apiPullSnapshot(config, includePayload = true) {
    if (worldSyncClientV301 && includePayload && App.session?.authTokenV212 && config.tableName === DEFAULTS.tableName) {
      const key = JSON.stringify([pbBaseUrl(config), config.campaignId, App.session.authTokenV212]);
      const request = (action, json) => pbFetch(config, '/api/grpgi/auth-v212/world-v301/' + action, { method: 'POST', json });
      const result = await worldSyncClientV301.pull(key, request, config.campaignId);
      if (result) return result.exists ? normalizeSnapshotRow(result.remote) : null;
    }
    const record = await pbFirst(config, 'snapshot', pbEq('campaignId', config.campaignId));
    const row = normalizeSnapshotRow(record);
    if (row && includePayload === false) { row.world_json = null; row.state_json = null; }
    return row;
  }

  async function apiPullPlayers(config) {
    const rows = await pbList(config, 'players', { filter: pbEq('campaignId', config.campaignId), sort: 'updated,playerId', perPage: 1000 });
    const normalized = rows.map(normalizePlayerRow).filter(Boolean);
    try {
      const applications = await apiPullPendingApplications(config);
      const merged = new Map(normalized.map(row => [String(row.player_id || ''), row]));
      applications.forEach(row => merged.set(String(row.player_id || ''), row));
      App.ui.applicationInboxError = '';
      return Array.from(merged.values()).filter(row => row?.player_id);
    } catch (error) {
      App.ui.applicationInboxError = error?.message || String(error);
      return normalized;
    }
  }

  async function apiPullPendingApplications(config) {
    const payload = await pbFetch(config, '/api/grpgi/character-applications', {
      query: { campaignId: config.campaignId }
    });
    if (!payload?.ok || !Array.isArray(payload.rows)) throw new Error(payload?.message || 'Серверный журнал анкет недоступен');
    return payload.rows.map(normalizePlayerRow).filter(row => row?.player_id && String(row?.profile_json?.approvalStatus || '').toLowerCase() === 'pending');
  }

  async function apiPullPlayer(config, playerId) {
    const record = await pbFirst(config, 'players', pbAnd(pbEq('campaignId', config.campaignId), pbEq('playerId', playerId)));
    return normalizePlayerRow(record);
  }

  async function apiUpsertPlayer(config, payload) {
    const result=await pbFetch(config,'/api/grpgi/players/mutate',{method:'POST',json:{
      campaignId:config.campaignId,playerId:payload.player_id,create:true,baseVersion:0,
      operationId:payload.operationId||window.GRPGPlayerSyncCoreV135.operationId(),
      player:composePlayerJsonFromSegments(payload),updatedBy:payload.updated_by||config.deviceLabel||'web'
    }});
    if(!result?.ok)throw new Error(result?.message||'Не удалось создать игрока');
    return normalizePlayerRow(result.row);
  }

  async function apiCreatePlayer(config, payload) {
    const now = new Date().toISOString();
    const body = {
      campaignId: config.campaignId,
      playerId: payload.player_id,
      version: 1,
      updatedBy: payload.updated_by || config.deviceLabel || 'web-registration',
      clientUpdatedAt: payload.client_updated_at || now,
      playerJson: applyGrants178(composePlayerJsonFromSegments(payload))
    };
    const response = await pbFetch(config, '/api/grpgi/character-applications/submit', { method: 'POST', json: body });
    const normalized = normalizePlayerRow(response?.row || null);
    const acceptedPlayerId = String(normalized?.player_id || '').trim();
    if (!response?.ok || !normalized || !acceptedPlayerId || normalized.deleted_at || normalized.profile_json?.__deleted) throw new Error(response?.message || 'Сервер вернул скрытую или некорректную анкету');
    const readBack = await apiPullPendingApplications(config);
    const confirmed = readBack.find(row => String(row.player_id || '') === acceptedPlayerId);
    if (!confirmed) throw new Error('Анкета создана, но не появилась в серверном журнале ДМа');
    return confirmed;
  }

  async function apiReviewPlayerApplication(config, playerId, status, reviewedBy) {
    const response = await pbFetch(config, '/api/grpgi/character-applications/review', {
      method: 'POST',
      json: {
        campaignId: config.campaignId,
        playerId,
        status,
        reviewedBy: reviewedBy || 'gm',
        updatedBy: config.deviceLabel || 'web-gm'
      }
    });
    const normalized = normalizePlayerRow(response?.row || null);
    if (!response?.ok || !normalized) throw new Error(response?.message || 'Сервер не подтвердил решение по анкете');
    return normalized;
  }

  async function apiPatchPlayerWithVersion(config, playerId, expectedVersion, payload) {
    const result=await pbFetch(config,'/api/grpgi/players/mutate',{method:'POST',json:{
      campaignId:config.campaignId,playerId,baseVersion:expectedVersion,
      operationId:payload.operationId||window.GRPGPlayerSyncCoreV135.operationId(),
      basePlayer:payload.basePlayer,player:composePlayerJsonFromSegments(payload),
      updatedBy:payload.updated_by||config.deviceLabel||'web',clientUpdatedAt:new Date().toISOString()
    }});
    if(!result?.ok){
      if(result?.status==='conflict')return null;
      throw new Error(result?.message||'Изменение не сохранено');
    }
    return normalizePlayerRow(result.row);
  }

  async function apiPullChat(config, since = null) {
    const filters = [pbEq('campaignId', config.campaignId)];
    if (since) filters.push(`updated>="${pbFilterValue(since)}"`);
    const rows = await pbList(config, 'chat', { filter: pbAnd(...filters), sort: 'updated,messageId', perPage: 1000 });
    return rows.map(normalizeChatRow).filter(Boolean);
  }

  async function apiUpsertChat(config, row) {
    const now = new Date().toISOString();
    const body = {
      campaignId: config.campaignId,
      messageId: row.message_id,
      kind: row.kind || 'direct',
      threadKey: row.thread_key,
      senderType: row.sender_type || 'player',
      senderId: row.sender_id || null,
      recipientPlayerId: row.recipient_player_id || null,
      npcId: row.npc_id || null,
      directA: row.direct_a || null,
      directB: row.direct_b || null,
      authorLabel: row.author_label || null,
      bodyHtml: row.body_html || '',
      clientCreatedAt: row.created_at || now,
      editedAt: row.edited_at || null,
      deletedAt: row.deleted_at || null,
      clientUpdatedAt: row.client_updated_at || now
    };
    const existing = await pbFirst(config, 'chat', pbAnd(pbEq('campaignId', config.campaignId), pbEq('messageId', body.messageId)));
    const collection = encodeURIComponent(pbCollection(config, 'chat'));
    const record = existing?.id
      ? await pbFetch(config, `/api/collections/${collection}/records/${encodeURIComponent(existing.id)}`, { method: 'PATCH', json: body })
      : await pbFetch(config, `/api/collections/${collection}/records`, { method: 'POST', json: body });
    return normalizeChatRow(record);
  }

  async function apiPullCombatRuntime(config) {
    const record = await pbFirst(config, 'combat', pbEq('campaignId', config.campaignId));
    return normalizeCombatRow(record);
  }

  const GUEST_ID = '__guest__';

  function isGuestSession() {
    return String(App.session?.role || '') === 'guest' || String(App.session?.userId || '') === GUEST_ID;
  }

  function visibilityIds(entity) {
    return Array.isArray(entity?.visibility?.playerIds) ? entity.visibility.playerIds.map(String) : [];
  }

  function visibleForPlayer(entity, playerId) {
    if (!entity) return false;
    if (!entity.visibility || typeof entity.visibility !== 'object') return true;
    const ids = visibilityIds(entity);
    if (!ids.length) return false;
    const pid = String(playerId || '');
    if (ids.includes(pid)) return true;
    return isGuestSession() && (ids.includes(GUEST_ID) || ids.includes('guest'));
  }

  function npcAllowsPlayerChat(npc = {}) {
    return npc && npc.allowPlayerChat !== false && npc.chatEnabled !== false && npc.disablePlayerChat !== true;
  }

  function buildPlayerMap(snapshot, playerRows) {
    const base = new Map();
    const fromWorld = snapshot?.world_json?.players?.PLAYER_TEMPLATES || {};
    const fromState = snapshot?.state_json?.users || {};
    Object.entries(fromWorld).forEach(([id, value]) => base.set(id, deep(value)));
    Object.entries(fromState).forEach(([id, value]) => base.set(id, { ...(base.get(id) || {}), ...deep(value) }));
    playerRows.forEach(row => {
      if (row?.deleted_at) {
        base.delete(row.player_id);
        return;
      }
      const current = { id: row.player_id };
      const merged = {
        ...current,
        ...(row.profile_json || {}),
        ...(row.private_state_json || {}),
        inventory: Array.isArray(row.inventory_json) ? deep(row.inventory_json) : deep(current.inventory || [])
      };
      merged.id = row.player_id;
      base.set(row.player_id, merged);
    });
    for (const [id, value] of base) base.set(id, window.GRPGPlayerCredentialsV212.clean(value));
    return base;
  }

  function currentPlayer() {
    const p = App.data.players.get(App.session?.userId || '');
    return p ? applyGrants178(p) : null;
  }

  function currentPlanet() {
    const player = currentPlayer();
    if (!player?.currentPlanetId) return null;
    return App.data.planets.get(player.currentPlanetId) || null;
  }

  function currentSystem() {
    const planet = currentPlanet();
    if (!planet) return null;
    return App.data.systems.find(system => (system.planetIds || []).includes(planet.id)) || null;
  }

  function relatedSystemForPlanetId(planetId) {
    if (!planetId) return null;
    return App.data.systems.find(system => (system.planetIds || []).includes(planetId)) || null;
  }

  function articleSystemTarget(article) {
    const planetId = Array.isArray(article?.relatedPlanetIds) ? article.relatedPlanetIds[0] : null;
    return relatedSystemForPlanetId(planetId);
  }

  function decomposePlayer(player) {
    const clean = deep(player || {});
    const inventory = Array.isArray(clean.inventory) ? clean.inventory : [];
    delete clean.inventory;
    const privateState = {};
    if (clean.currentPlanetId != null) privateState.currentPlanetId = clean.currentPlanetId;
    return {
      profile_json: clean,
      inventory_json: inventory,
      private_state_json: privateState
    };
  }

  function compileData(snapshot, playerRows, chatRows, combatRuntime) {
    const newest=new Map((playerRows||[]).map(row=>[row.player_id,row]));
    for(const [id,row] of App.data.playerRows||[]){
      if(row.campaign_id&&row.campaign_id!==App.config.campaignId)continue;
      const incoming=newest.get(id);
      if(!incoming||Number(row.version||0)>Number(incoming.version||0))newest.set(id,row);
    }
    playerRows=Array.from(newest.values());
    const world = snapshot?.world_json || {};
    const state = snapshot?.state_json || {};
    App.data.world = world;
    App.data.state = state;
    App.data.playerRows = new Map(playerRows.map(row => [row.player_id, row]));
    App.data.systems = Array.isArray(world.systems?.SYSTEMS) ? deep(world.systems.SYSTEMS) : [];
    App.data.planets = new Map(Object.entries(world.planets?.PLANETS || {}).map(([id, value]) => [id, deep(value)]));
    App.data.articles = new Map(Object.entries(world.articles?.ARTICLES || {}).map(([id, value]) => [id, deep(value)]));
    App.data.articleList = Array.isArray(world.articles?.ARTICLE_LIST) ? deep(world.articles.ARTICLE_LIST) : Array.from(App.data.articles.values());
    App.data.newsList = Array.isArray(world.news?.NEWS_LIST) ? deep(world.news.NEWS_LIST) : Object.values(world.news?.NEWS || {});
    App.data.tasksList = Array.isArray(world.tasks?.TASK_LIST) ? deep(world.tasks.TASK_LIST) : Object.values(world.tasks?.TASKS || {});
    App.data.npcs = new Map(Object.entries(world.npcs?.NPCS || {}).map(([id, value]) => [id, deep(value)]));
    App.data.flora = new Map(Object.entries(world.flora?.FLORA || {}).map(([id, value]) => [id, deep(value)]));
    App.data.fauna = new Map(Object.entries(world.fauna?.FAUNA || {}).map(([id, value]) => [id, deep(value)]));
    App.data.items = new Map(Object.entries(world.equipment?.EQUIPMENT || {}).map(([id, item]) => [id, normalizeItemWeb118({ ...item, id: item.id || id })]));
    App.data.players = buildPlayerMap(snapshot, playerRows);
    App.data.campaigns = new Map(Object.entries(world.campaigns?.CAMPAIGNS || {}).map(([id, value]) => [id, deep(value)]));
    if (!App.data.campaigns.size) App.data.campaigns.set('main', { id: 'main', name: 'Основная кампания' });
    App.data.skillGroups185=deep(world.skills?.SKILL_GROUPS||{});
    App.data.skills = new Map(Object.entries(world.skills?.SKILLS || {}).map(([id, value]) => [id, deep(value)]));
    App.data.factions = new Map(Object.entries(world.factions?.FACTIONS || {}).map(([id, value]) => [id, deep(value)]));
    App.data.organizations = new Map(Object.entries(world.organizations?.ORGANIZATIONS || {}).map(([id, value]) => [id, deep(value)]));
    App.data.combatScenes = Object.values(world.combatScenes?.COMBAT_SCENES || {}).map(scene => deep(scene));
    App.data.chatRows = Array.isArray(chatRows) ? chatRows.map(normalizeChatRow).filter(row => row?.message_id).map(deep) : [];
    applyCombatSnapshot(combatRuntime);
    App.ui.lastSnapshotRevision = Number(snapshot?.revision || App.ui.lastSnapshotRevision || 0);
    App.ui.lastChatStamp = maxUpdatedAt(App.data.chatRows) || App.ui.lastChatStamp;
    App.ui.lastCombatStamp = combatRuntime?.updated_at || combatRuntime?.client_updated_at || App.ui.lastCombatStamp;
  }

  function applyCombatSnapshot(combatRuntime) {
    const runtimeCache = App.data.combatRuntimeByScene instanceof Map ? new Map(App.data.combatRuntimeByScene) : new Map();
    App.data.combatRuntime = combatRuntime ? deep(combatRuntime) : null;
    const remoteScene = App.data.combatRuntime?.scene_json || App.data.combatRuntime?.scene || null;
    const remoteSceneId = String(App.data.combatRuntime?.active_scene_id || App.data.combatRuntime?.activeSceneId || remoteScene?.id || '').trim();
    if (remoteScene && remoteSceneId && !App.data.combatScenes.some(scene => String(scene.id) === remoteSceneId)) {
      App.data.combatScenes.unshift({ ...deep(remoteScene), id: remoteSceneId });
    } else if (remoteScene && remoteSceneId) {
      App.data.combatScenes = App.data.combatScenes.map(scene => String(scene.id) === remoteSceneId ? { ...deep(remoteScene), id: remoteSceneId } : scene);
    }
    const activeSceneId = combatRowActiveSceneId(App.data.combatRuntime);
    const activeRuntime = combatRowRuntime(App.data.combatRuntime);
    if (activeSceneId && activeRuntime && Object.keys(activeRuntime).length) runtimeCache.set(activeSceneId, deep(activeRuntime));
    App.data.combatRuntimeByScene = runtimeCache;
  }

  async function saveCache() {
    App.cache = {
      snapshot: App.cache.snapshot,
      players: Array.from(App.data.playerRows.values()),
      chat: App.data.chatRows,
      combatRuntime: App.data.combatRuntime,
      combatRuntimeByScene: Object.fromEntries(App.data.combatRuntimeByScene instanceof Map ? App.data.combatRuntimeByScene.entries() : []),
      fetchedAt: new Date().toISOString()
    };
    await storageSet(KEYS.cache, App.cache);
  }

  async function loadLocalState() {
    if (RUNTIME.cloudOnly) {
      jsonStorageRemove(window.localStorage, KEYS.cache);
      jsonStorageRemove(window.sessionStorage, KEYS.cache);
      const remembered = readRememberState();
      App.rememberLogin = remembered.enabled;
      App.rememberUntil = remembered.expiresAt;
    }
    App.config = normalizeConfig(await storageGet(KEYS.config, {}));
    App.cache = window.GRPGPlayerCredentialsV212.clean(await storageGet(KEYS.cache, App.cache));
    App.session = await storageGet(KEYS.session, null);
    App.auth = { token: '', expiresAt: 0 };
    await storageRemove(KEYS.auth);
  }

  function screenNodes() {
    return { login: $('#login-screen'), app: $('#app-shell') };
  }

  function openBoot(mode) {
    if (mode !== 'app') {
      window.GRPGHubV153?.leave?.();
      $('#task-reader')?.close();
      if (App.ui.chatMasterOpenV1068) closeWebChatMasterV1068();
    }
    App.ui.boot = mode;
    const nodes = screenNodes();
    nodes.login?.classList.toggle('hidden', mode !== 'login');
    nodes.app?.classList.toggle('hidden', mode !== 'app');
  }

  function setTopbar(title, subtitle) {
    $('#screen-title').textContent = title;
    $('#screen-subtitle').textContent = subtitle;
    $('#campaign-label').textContent = App.config?.campaignId || 'КАМПАНИЯ';
  }

  async function bootFromCacheIfNeeded() {
    if (!App.cache?.snapshot) return false;
    if (App.cache?.combatRuntimeByScene && typeof App.cache.combatRuntimeByScene === 'object') App.data.combatRuntimeByScene = new Map(Object.entries(App.cache.combatRuntimeByScene).map(([id, runtime]) => [id, deep(runtime)]));
    compileData(App.cache.snapshot, App.cache.players || [], App.cache.chat || [], App.cache.combatRuntime || null);
    return true;
  }

  async function pullEverything({ silent = false, render = true } = {}) {
    if (!hasConfig()) throw new Error('Синхронизация ещё не настроена');
    const [snapshot, players, chatRows, combatRuntime] = await Promise.all([
      apiPullSnapshot(App.config, true),
      apiPullPlayers(App.config),
      apiPullChat(App.config, null),
      apiPullCombatRuntime(App.config)
    ]);
    if (!snapshot) throw new Error('В облаке нет кампании с таким CAMPAIGN_ID');
    App.cache.snapshot = snapshot;
    compileData(snapshot, players, chatRows, combatRuntime);
    await saveCache();
    if (render) renderAffectedScreens({ snapshot: true, players: true, chat: true, combat: true });
    if (!silent) notify('Кампания обновлена из облака', 'ok');
  }


  function mergeChatRows(existing, incoming) {
    const map = new Map();
    [...(existing || []), ...(incoming || [])].forEach(row => {
      if (!row?.message_id) return;
      map.set(row.message_id, deep(row));
    });
    return Array.from(map.values()).sort((a, b) => new Date(a.updated_at || a.created_at || 0) - new Date(b.updated_at || b.created_at || 0));
  }

  function campaignIdsForPlayer(player = {}) {
    const ids = new Set();
    const source = Array.isArray(player.campaignIds) ? player.campaignIds : (Array.isArray(player.campaigns) ? player.campaigns : []);
    source.forEach(entry => {
      const id = String(entry?.id || entry?.campaignId || entry || '').trim();
      if (id) ids.add(id);
    });
    if (player.campaignId) ids.add(String(player.campaignId).trim());
    if (!ids.size) ids.add('main');
    return Array.from(ids);
  }

  function selectedLoginCampaignId() {
    return String($('#login-campaign')?.value || App.ui.selectedCampaignId || 'all');
  }

  function campaignOptionsMarkup() {
    const rows = Array.from(App.data.campaigns.values()).sort((a, b) => slugText(a.name || a.id).localeCompare(slugText(b.name || b.id), 'ru'));
    return `<option value="all">Все кампании</option>${rows.map(row => `<option value="${esc(row.id)}">${esc(row.name || row.id)}</option>`).join('')}`;
  }

  function guestProfile() {
    return {
      id: GUEST_ID,
      role: 'guest',
      displayName: 'Гость',
      shortName: 'Guest',
      avatarGlyph: 'GS',
      rank: 'Гостевой доступ',
      credits: 0,
      stats: {},
      abilities: {},
      skills: [],
      specializations: {},
      skillPoints: 0,
      inventory: [],
      implants: [],
      social: { npcIds: [], reputation: [] },
      campaignIds: ['guest']
    };
  }

  function renderLogin() {
    const campaignSelect = $('#login-campaign');
    if (campaignSelect) {
      campaignSelect.innerHTML = campaignOptionsMarkup();
      campaignSelect.value = App.ui.selectedCampaignId || 'all';
    }
    const select = $('#login-player');
    const selectedCampaign = selectedLoginCampaignId();
    const players = Array.from(App.data.players.values())
      .filter(player => String(player.role || '') !== 'guest')
      .filter(player => selectedCampaign === 'all' || campaignIdsForPlayer(player).includes(selectedCampaign))
      .sort((a, b) => slugText(a.displayName || a.id).localeCompare(slugText(b.displayName || b.id), 'ru'));
    if (!players.length) {
      select.innerHTML = '<option value="">Нет доступных профилей</option>';
      $('#login-preview').innerHTML = '<div class="muted">В выбранной кампании пока нет доступных персонажей. Можно войти гостем, если ДМ открыл гостевые материалы.</div>';
      return;
    }
    const current = App.session?.userId && App.data.players.has(App.session.userId) ? App.session.userId : players[0].id;
    select.innerHTML = players.map(player => `<option value="${esc(player.id)}">${esc(player.displayName || player.shortName || player.id)}</option>`).join('');
    select.value = current;
    renderLoginPreview();
  }

  function renderLoginPreview() {
    const player = App.data.players.get($('#login-player')?.value || '') || null;
    const root = $('#login-preview');
    if (!player) {
      root.innerHTML = '<div class="muted">Нет персонажа для предпросмотра.</div>';
      return;
    }
    const planet = player.currentPlanetId ? App.data.planets.get(player.currentPlanetId) : null;
    root.innerHTML = `
      <div class="profile-hero">
        ${renderAvatar(player)}
        <div>
          <div><b>${esc(player.displayName || player.id)}</b></div>
          <div class="muted">${esc(player.rank || player.role || 'Игрок')}</div>
          <div class="small-note" style="margin-top:6px">${planet ? `Текущая планета: ${esc(planet.name)}` : 'Текущая планета не задана'} · ${formatCredits(player.credits || 0)}</div>
        </div>
      </div>
    `;
  }

  function entityActionsSystemButton(systemId) {
    if (!systemId) return '';
    return `<button class="secondary" type="button" data-action="open-system" data-system-id="${esc(systemId)}">Перейти к системе</button>`;
  }


  function galaxyEraPaletteV1050() {
    const root = document.documentElement;
    const era = String(root?.dataset?.eraTheme || 'technological').toLowerCase();
    const styles = getComputedStyle(root);
    const css = (name, fallback) => String(styles.getPropertyValue(name) || '').trim() || fallback;
    if (era === 'medieval') return {
      era,
      marker: css('--map-marker', '#c88a52'), route: css('--map-route', '#9b673c'), text: css('--map-text', '#f0d9ad'),
      bg0: '#3a2415', bg1: '#160d08', bg2: '#080503', stars: '#f0d9ad', orbit: 'rgba(200,138,82,.20)'
    };
    if (era === 'industrial') return {
      era,
      marker: css('--map-marker', '#d49a3f'), route: css('--map-route', '#a96f2f'), text: css('--map-text', '#ead8b4'),
      bg0: '#1c1d1c', bg1: '#0c0d0d', bg2: '#030404', stars: '#d7c6a4', orbit: 'rgba(212,154,63,.18)'
    };
    return {
      era: 'technological',
      marker: css('--map-marker', '#60c9ff'), route: css('--map-route', '#328dff'), text: css('--map-text', '#e8f8ff'),
      bg0: '#1c1912', bg1: '#0e0d0a', bg2: '#040403', stars: '#d2bb90', orbit: 'rgba(185,147,88,.18)'
    };
  }

  const WEB_ERA_MARKER_ASSET_FOLDERS_V1055 = Object.freeze({ industrial: 'nowadays', medieval: 'bronzera', technological: 'scifi' });
  const WEB_ERA_MARKER_ASSET_FILES_V1055 = Object.freeze({
    blackhole: 'blackhole.png', diamond: 'danger.png', square: 'misc.png', credits: 'trade.png',
    node: 'node.png', orbital: 'star.png', planet: 'planet.png', ship: 'ship.png'
  });
  const WEB_ERA_MARKER_SCALE_V1055 = Object.freeze({ blackhole: 5.1, diamond: 3.55, square: 3.55, credits: 3.75, node: 3.85, orbital: 4, planet: 3.15, ship: 3.65 });
  const WEB_ERA_MARKER_IMAGE_CACHE_V1055 = new Map();
  const WEB_ERA_MARKER_TINT_CACHE_V1055 = new Map();

  function webEraMarkerAssetUrlV1055(kind, palette = galaxyEraPaletteV1050()) {
    const file = WEB_ERA_MARKER_ASSET_FILES_V1055[String(kind || '').toLowerCase()];
    if (!file) return '';
    const era = String(palette?.era || document.documentElement?.dataset?.eraTheme || 'technological').toLowerCase();
    const folder = WEB_ERA_MARKER_ASSET_FOLDERS_V1055[era] || WEB_ERA_MARKER_ASSET_FOLDERS_V1055.technological;
    return `./assets/markers/${folder}/${file}`;
  }

  function webMarkerSpriteEntryV1055(kind, palette = galaxyEraPaletteV1050()) {
    const url = webEraMarkerAssetUrlV1055(kind, palette);
    if (!url || typeof Image === 'undefined') return null;
    let entry = WEB_ERA_MARKER_IMAGE_CACHE_V1055.get(url);
    if (entry) return entry;
    const image = new Image();
    entry = { url, image, status: 'loading' };
    image.decoding = 'async';
    image.onload = () => { entry.status = image.naturalWidth && image.naturalHeight ? 'ready' : 'error'; WEB_ERA_MARKER_TINT_CACHE_V1055.clear(); };
    image.onerror = () => { entry.status = 'error'; };
    image.src = url;
    WEB_ERA_MARKER_IMAGE_CACHE_V1055.set(url, entry);
    return entry;
  }

  function webTintedMarkerSpriteV1055(entry, markerColor = '#7df9ff') {
    if (!entry || entry.status !== 'ready' || !entry.image?.naturalWidth || !entry.image?.naturalHeight) return null;
    const color = String(markerColor || '#7df9ff').trim() || '#7df9ff';
    const key = `${entry.url}|${color.toLowerCase()}`;
    const cached = WEB_ERA_MARKER_TINT_CACHE_V1055.get(key);
    if (cached) return cached;
    const side = 192;
    const canvas = document.createElement('canvas'); canvas.width = side; canvas.height = side;
    const tctx = canvas.getContext('2d'); if (!tctx) return null;
    const pad = 10;
    const scale = Math.min((side - pad * 2) / entry.image.naturalWidth, (side - pad * 2) / entry.image.naturalHeight);
    const w = entry.image.naturalWidth * scale, h = entry.image.naturalHeight * scale;
    tctx.imageSmoothingEnabled = true; tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(entry.image, (side - w) / 2, (side - h) / 2, w, h);
    tctx.save();
    tctx.globalCompositeOperation = 'source-atop';
    tctx.globalAlpha = .27;
    tctx.fillStyle = color;
    tctx.fillRect(0, 0, side, side);
    tctx.restore();
    WEB_ERA_MARKER_TINT_CACHE_V1055.set(key, canvas);
    return canvas;
  }

  function drawWebEraMarkerSpriteV1055(ctx, kind, x, y, size, markerColor, palette, active = false) {
    const entry = webMarkerSpriteEntryV1055(kind, palette);
    const sprite = webTintedMarkerSpriteV1055(entry, markerColor);
    if (!sprite) return false;
    const dpr = WebGalaxyMap?.dpr || 1;
    const visual = Math.max(12 * dpr, Number(size || 8) * (WEB_ERA_MARKER_SCALE_V1055[kind] || 3.6));
    const color = String(markerColor || palette?.marker || '#7df9ff').trim() || '#7df9ff';
    ctx.save();
    ctx.globalAlpha = active ? 1 : .96;
    ctx.shadowColor = color;
    ctx.shadowBlur = (active ? 14 : 8) * dpr;
    ctx.drawImage(sprite, x - visual / 2, y - visual / 2, visual, visual);
    ctx.shadowBlur = 0;
    if (active) {
      ctx.globalAlpha = .62; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, 1.25 * dpr); ctx.setLineDash([4*dpr,4*dpr]);
      ctx.beginPath(); ctx.arc(x, y, visual * .56, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
    return true;
  }

function computeWebGalaxyMarkerScaleMapV1058(points = [], dpr = 1) {
  const items = Array.isArray(points) ? points.filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)) : [];
  const scaleMap = new Map();
  if (!items.length) return scaleMap;
  const baseRadius = 46 * Math.max(1, Number(dpr || 1));
  for (const point of items) {
    let density = 0;
    let severe = 0;
    for (const other of items) {
      if (!other || other === point) continue;
      const dist = Math.hypot(point.x - other.x, point.y - other.y);
      if (dist <= baseRadius * 1.55) density += 1;
      if (dist <= baseRadius * 0.95) severe += 1;
    }
    const scale = clamp(1 - Math.max(0, density - 1) * .07 - severe * .045, .58, 1);
    scaleMap.set(String(point.id || ''), scale);
  }
  return scaleMap;
}

function webGalaxyBackgroundSourcesV1058(layerKey) {
  if (layerKey === 'bloom') return [
    './assets/images/galaxy_bigstars.png',
    './assets/images/galaxy2.png'
  ];
  return [
    './assets/images/galaxy_mainstars.png',
    './assets/images/galaxy1.png'
  ];
}

function drawWebEraSystemMarkerV1050(ctx, p, r, palette, active = false, markerColor = '', markerStyle = 'orbital') {

    const color = String(markerColor || palette.marker || '#7df9ff').trim() || '#7df9ff';
    const style = WEB_ERA_MARKER_ASSET_FILES_V1055[markerStyle] ? markerStyle : 'orbital';
    if (drawWebEraMarkerSpriteV1055(ctx, style, p.x, p.y, r, color, palette, active)) return;
    ctx.save();
    ctx.shadowBlur = (palette.era === 'technological' ? 20 : 13) * WebGalaxyMap.dpr;
    ctx.shadowColor = color;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.4 * WebGalaxyMap.dpr;
    ctx.globalAlpha = active ? 1 : .92;
    if (palette.era === 'industrial') {
      const core = r * .72;
      ctx.fillRect(p.x - core / 2, p.y - core / 2, core, core);
      ctx.shadowBlur = 0;
      const box = r * 1.35;
      const tick = r * .48;
      ctx.globalAlpha = .78;
      ctx.beginPath();
      ctx.moveTo(p.x-box,p.y-box+tick);ctx.lineTo(p.x-box,p.y-box);ctx.lineTo(p.x-box+tick,p.y-box);
      ctx.moveTo(p.x+box-tick,p.y-box);ctx.lineTo(p.x+box,p.y-box);ctx.lineTo(p.x+box,p.y-box+tick);
      ctx.moveTo(p.x+box,p.y+box-tick);ctx.lineTo(p.x+box,p.y+box);ctx.lineTo(p.x+box-tick,p.y+box);
      ctx.moveTo(p.x-box+tick,p.y+box);ctx.lineTo(p.x-box,p.y+box);ctx.lineTo(p.x-box,p.y+box-tick);
      ctx.stroke();
    } else if (palette.era === 'medieval') {
      ctx.beginPath();
      ctx.moveTo(p.x,p.y-r*.78);ctx.lineTo(p.x+r*.78,p.y);ctx.lineTo(p.x,p.y+r*.78);ctx.lineTo(p.x-r*.78,p.y);ctx.closePath();ctx.fill();
      ctx.shadowBlur = 0;ctx.globalAlpha=.62;
      ctx.beginPath();ctx.arc(p.x,p.y,r*1.52,0,Math.PI*2);ctx.stroke();
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(Math.PI/4);ctx.strokeRect(-r*1.05,-r*1.05,r*2.1,r*2.1);ctx.restore();
    } else {
      ctx.beginPath();ctx.arc(p.x,p.y,r*.48,0,Math.PI*2);ctx.fill();
      ctx.shadowBlur=0;ctx.globalAlpha=.76;
      ctx.beginPath();ctx.ellipse(p.x,p.y,r*1.55,r*.82,0,0,Math.PI*2);ctx.stroke();
      ctx.globalAlpha=.28;ctx.beginPath();ctx.arc(p.x,p.y,r*1.95,0,Math.PI*2);ctx.stroke();
    }
    ctx.restore();
  }

  const WebGalaxyMap = {
    canvas: null,
    ctx: null,
    host: null,
    raf: 0,
    resizeObserver: null,
    dpr: 1,
    width: 1,
    height: 1,
    dragging: false,
    moved: false,
    lastX: 0,
    lastY: 0,
    hover: null,
    camera: { x: .5, y: .5, zoom: 1, tx: .5, ty: .5, tzoom: 1 },
    activeSystemId: '',
    systemPoints: [],
    planetPoints: [],
    stars: [],
    images: { main: null, bloom: null },
    loadEraImages(force = false) {
      const loadLayer = (key, sources) => {
        const existing = this.images[key];
        if (!force && existing?.__sourcesKey === sources.join('|')) return;
        let index = 0;
        const tryLoad = () => {
          if (index >= sources.length) {
            this.images[key] = null;
            return;
          }
          const src = sources[index++];
          const img = new Image();
          img.onload = () => { img.__sourcesKey = sources.join('|'); this.images[key] = img; };
          img.onerror = tryLoad;
          img.src = src;
        };
        tryLoad();
      };
      loadLayer('main', webGalaxyBackgroundSourcesV1058('main'));
      loadLayer('bloom', webGalaxyBackgroundSourcesV1058('bloom'));
    },
    isMounted() {
      return Boolean(this.canvas && this.canvas.isConnected && this.ctx);
    },
    persistCamera() {
      App.ui.galaxyCamera = {
        camera: { ...this.camera },
        activeSystemId: String(this.activeSystemId || ''),
        savedAt: Date.now()
      };
      jsonStorageWrite(window.sessionStorage, KEYS.galaxyView, App.ui.galaxyCamera);
    },
    restoreCamera() {
      const saved = App.ui.galaxyCamera || jsonStorageRead(window.sessionStorage, KEYS.galaxyView, null);
      if (saved) App.ui.galaxyCamera = saved;
      const raw = saved?.camera || {};
      const valid = ['x', 'y', 'zoom', 'tx', 'ty', 'tzoom'].every(key => Number.isFinite(Number(raw[key])));
      this.camera = valid
        ? {
            x: Number(raw.x), y: Number(raw.y), zoom: clamp(Number(raw.zoom), .65, 12),
            tx: Number(raw.tx), ty: Number(raw.ty), tzoom: clamp(Number(raw.tzoom), .65, 12)
          }
        : { x: .5, y: .5, zoom: 1, tx: .5, ty: .5, tzoom: 1 };
      const requestedSystem = String(saved?.activeSystemId || App.ui.galaxySelectedSystemId || '');
      this.activeSystemId = this.visibleSystems().some(system => system.id === requestedSystem) ? requestedSystem : '';
      if (!this.activeSystemId) App.ui.galaxySelectedSystemId = '';
    },
    init() {
      this.destroy();
      this.canvas = $('#web-galaxy-canvas');
      this.host = $('#web-galaxy-stage');
      if (!this.canvas || !this.host) return;
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.restoreCamera();
      this.loadEraImages(true);
      if (!this.stars.length) {
        this.stars = Array.from({ length: 360 }, (_, index) => ({
          x: ((index * 73) % 997) / 997,
          y: ((index * 193 + 47) % 991) / 991,
          r: .35 + ((index * 29) % 9) / 10,
          a: .16 + ((index * 41) % 47) / 100
        }));
      }
      this.bind();
      this.resize();
      this.syncBackButton();
      this.loop();
    },
    destroy() {
      if (this.canvas) this.persistCamera();
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      if (this.resizeObserver) this.resizeObserver.disconnect();
      this.resizeObserver = null;
      this.canvas = null;
      this.ctx = null;
      this.host = null;
      this.systemPoints = [];
      this.planetPoints = [];
    },
    bind() {
      const canvas = this.canvas;
      const point = event => {
        const rect = canvas.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
      };
      canvas.addEventListener('pointerdown', event => {
        const p = point(event);
        this.dragging = true;
        this.moved = false;
        this.lastX = p.x;
        this.lastY = p.y;
        canvas.setPointerCapture?.(event.pointerId);
      });
      canvas.addEventListener('pointermove', event => {
        const p = point(event);
        if (this.dragging) {
          const dx = p.x - this.lastX;
          const dy = p.y - this.lastY;
          if (Math.hypot(dx, dy) > 2) this.moved = true;
          const zoom = Math.max(.65, Number(this.camera.tzoom || this.camera.zoom || 1));
          this.camera.tx -= (dx * this.dpr) / (this.width * zoom);
          this.camera.ty -= (dy * this.dpr) / (this.height * zoom);
          this.camera.tx = clamp(this.camera.tx, -.35, 1.35);
          this.camera.ty = clamp(this.camera.ty, -.35, 1.35);
          this.lastX = p.x;
          this.lastY = p.y;
        } else {
          this.updateHover(p.x * this.dpr, p.y * this.dpr, event.clientX, event.clientY);
        }
      });
      canvas.addEventListener('pointerup', event => {
        const p = point(event);
        this.dragging = false;
        if (!this.moved) this.activateAt(p.x * this.dpr, p.y * this.dpr);
        this.persistCamera();
      });
      canvas.addEventListener('pointercancel', () => { this.dragging = false; this.persistCamera(); });
      canvas.addEventListener('pointerleave', () => {
        this.dragging = false;
        this.hover = null;
        this.persistCamera();
        const tip = $('#web-galaxy-tooltip');
        if (tip) tip.classList.add('hidden');
      });
      canvas.addEventListener('wheel', event => {
        event.preventDefault();
        const p = point(event);
        const sx = p.x * this.dpr;
        const sy = p.y * this.dpr;
        const before = Math.max(.65, Number(this.camera.tzoom || 1));
        const worldX = this.camera.tx + (sx - this.width / 2) / (before * this.width);
        const worldY = this.camera.ty + (sy - this.height / 2) / (before * this.height);
        const factor = event.deltaY < 0 ? 1.18 : .84;
        const after = clamp(before * factor, .65, 12);
        this.camera.tzoom = after;
        this.camera.tx = worldX - (sx - this.width / 2) / (after * this.width);
        this.camera.ty = worldY - (sy - this.height / 2) / (after * this.height);
        this.camera.tx = clamp(this.camera.tx, -.35, 1.35);
        this.camera.ty = clamp(this.camera.ty, -.35, 1.35);
        if (this.activeSystemId && after < 2.2) this.exitSystem(true);
        this.persistCamera();
      }, { passive: false });
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.host);
    },
    resize() {
      if (!this.canvas || !this.host) return;
      const rect = this.host.getBoundingClientRect();
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.width = Math.max(1, Math.round(rect.width * this.dpr));
      this.height = Math.max(1, Math.round(rect.height * this.dpr));
      this.canvas.width = this.width;
      this.canvas.height = this.height;
      this.canvas.style.width = `${rect.width}px`;
      this.canvas.style.height = `${rect.height}px`;
    },
    visibleSystems() {
      return App.data.systems.filter(system => visibleForPlayer(system, App.session?.userId));
    },
    visiblePlanets(system) {
      return (system?.planetIds || []).map(id => App.data.planets.get(id)).filter(Boolean).filter(planet => visibleForPlayer(planet, App.session?.userId));
    },
    routes() {
      const systems = this.visibleSystems();
      const byId = new Map(systems.map(system => [system.id, system]));
      const seen = new Set();
      const out = [];
      systems.forEach(system => (system.routes || []).forEach(route => {
        const target = byId.get(route.toId);
        if (!target || target.id === system.id) return;
        const key = [system.id, target.id].sort().join('::');
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ from: system, to: target, color: route.color || system.color || '#7df9ff', label: route.label || '' });
      }));
      return out;
    },
    worldToScreen(x, y) {
      return {
        x: (Number(x ?? .5) - this.camera.x) * this.camera.zoom * this.width + this.width / 2,
        y: (Number(y ?? .5) - this.camera.y) * this.camera.zoom * this.height + this.height / 2
      };
    },
    loop() {
      if (!this.ctx || !this.canvas?.isConnected) return this.destroy();
      this.camera.x += (this.camera.tx - this.camera.x) * .12;
      this.camera.y += (this.camera.ty - this.camera.y) * .12;
      this.camera.zoom += (this.camera.tzoom - this.camera.zoom) * .12;
      this.draw();
      this.raf = requestAnimationFrame(() => this.loop());
    },
    drawSceneImage(ctx, img, alpha, scale = 1) {
      if (!img?.complete || !img.naturalWidth) return;
      const W = this.width;
      const H = this.height;
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const baseFit = Math.max(W / iw, H / ih) * scale;
      const zoom = this.camera.zoom;
      const dw = iw * baseFit * zoom;
      const dh = ih * baseFit * zoom;
      const cx = W / 2 + (.5 - this.camera.x) * zoom * W;
      const cy = H / 2 + (.5 - this.camera.y) * zoom * H;
      ctx.save();
      const medievalBackdrop = String(document.documentElement?.dataset?.eraTheme || '') === 'medieval';
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = medievalBackdrop ? alpha * .78 : alpha;
      ctx.filter = medievalBackdrop ? 'sepia(.88) saturate(.48) brightness(.78) contrast(.92)' : String(document.documentElement?.dataset?.eraTheme || '') === 'technological' ? 'sepia(.78) saturate(.50) brightness(.66) contrast(1.10)' : 'none';
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
    },
    draw() {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;
      const t = performance.now() * .001;
      const palette = galaxyEraPaletteV1050();
      const bg = ctx.createRadialGradient(W * .5, H * .48, 0, W * .5, H * .48, Math.max(W, H) * .75);
      bg.addColorStop(0, palette.bg0);
      bg.addColorStop(.35, palette.bg1);
      bg.addColorStop(1, palette.bg2);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Background, stars, routes and markers now share one camera transform.
      this.drawSceneImage(ctx, this.images.bloom, .24, 1.08);
      this.drawSceneImage(ctx, this.images.main, .5, 1.02);

      if (palette.era === 'medieval') {
        ctx.save();
        const parchment = ctx.createRadialGradient(W * .48, H * .42, 0, W * .5, H * .5, Math.max(W, H) * .78);
        parchment.addColorStop(0, 'rgba(238,218,176,.28)');
        parchment.addColorStop(.58, 'rgba(194,151,91,.22)');
        parchment.addColorStop(1, 'rgba(92,54,28,.28)');
        ctx.fillStyle = parchment;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = 'rgba(137,88,45,.20)';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      ctx.save();
      for (const star of this.stars) {
        const p = this.worldToScreen(star.x, star.y);
        if (p.x < -8 || p.y < -8 || p.x > W + 8 || p.y > H + 8) continue;
        ctx.globalAlpha = star.a;
        ctx.fillStyle = palette.stars;
        ctx.beginPath();
        ctx.arc(p.x, p.y, star.r * this.dpr * clamp(.8 + this.camera.zoom * .12, .8, 1.7), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const current = currentSystem();
      this.systemPoints = [];
      this.planetPoints = [];
      if (!this.activeSystemId) {
        for (const route of this.routes()) {
          const a = this.worldToScreen(route.from.pos?.x, route.from.pos?.y);
          const b = this.worldToScreen(route.to.pos?.x, route.to.pos?.y);
          ctx.save();
          ctx.strokeStyle = palette.route;
          ctx.globalAlpha = .42;
          ctx.lineWidth = 1.25 * this.dpr;
          ctx.setLineDash([7 * this.dpr, 7 * this.dpr]);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          ctx.restore();
        }
      }
      const visibleSystems = this.visibleSystems().map(system => ({ system, p: this.worldToScreen(system.pos?.x, system.pos?.y) }));
      const taskMap = window.GRPGTaskMapV216;
      const taskDestinations = taskDestinationsForPlayer();
      const markerScaleMap = !this.activeSystemId
        ? computeWebGalaxyMarkerScaleMapV1058(visibleSystems.map(({ system, p }) => ({ id: system.id, x: p.x, y: p.y })), this.dpr)
        : new Map();
      for (const { system, p } of visibleSystems) {
        const active = system.id === this.activeSystemId;
        if (this.activeSystemId && !active) continue;
        const r = ((active ? 12 : 8) * 1.4 * this.dpr) * (markerScaleMap.get(system.id) || 1);
        this.systemPoints.push({ id: system.id, x: p.x, y: p.y, r: Math.max(22 * this.dpr, r * 2) });
        drawWebEraSystemMarkerV1050(ctx, p, r, palette, active, system.color || palette.marker, system.markerStyle || 'orbital');
        ctx.save();
        const galaxyLabelFade = this.activeSystemId ? 1 : clamp((this.camera.zoom - 2.75) / 1.4, 0, 1);
        if ((!this.activeSystemId || active) && galaxyLabelFade > .02) {
          ctx.globalAlpha = galaxyLabelFade;
          ctx.font = `${11 * this.dpr}px Consolas, monospace`;
          ctx.fillStyle = palette.text;
          ctx.fillText(system.markerLabel || system.name || system.id, p.x + r + 7 * this.dpr, p.y - 8 * this.dpr);
        }
        if (current?.id === system.id && !this.activeSystemId) {
          ctx.setLineDash([5 * this.dpr, 5 * this.dpr]);
          ctx.strokeStyle = palette.text;
          ctx.lineWidth = 1.4 * this.dpr;
          ctx.beginPath(); ctx.arc(p.x, p.y, 24 * 1.4 * this.dpr * (1 + .05 * Math.sin(t * 3)), 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
        if (!this.activeSystemId && taskMap) {
          const statuses = taskMap.forSystem(taskDestinations, system.planetIds, id => Boolean(visibleTaskPlanet(id)));
          taskMap.draw(ctx, p.x, p.y - r - 11 * this.dpr, this.dpr, statuses);
        }
        if (active && this.camera.zoom > 2) this.drawSystemPlanets(ctx, system, p, t, taskDestinations);
      }
      if (!this.visibleSystems().length) {
        ctx.fillStyle = palette.text;
        ctx.font = `${14 * this.dpr}px Consolas, monospace`;
        ctx.fillText('Нет доступных систем', 28 * this.dpr, 42 * this.dpr);
      }
    },
    drawSystemPlanets(ctx, system, center, t, taskDestinations) {
      const planets = this.visiblePlanets(system);
      const palette = galaxyEraPaletteV1050();
      planets.forEach((planet, index) => {
        const orbit = Math.max(48, Number(planet.dist || 18) * 3.1 + index * 24) * this.dpr;
        const angle = t * Math.max(.03, Number(planet.speed || .0006) * 90) + index * 2.1;
        ctx.save();
        ctx.strokeStyle = palette.orbit;
        ctx.lineWidth = 1 * this.dpr;
        ctx.beginPath(); ctx.ellipse(center.x, center.y, orbit, orbit * .52, 0, 0, Math.PI * 2); ctx.stroke();
        const x = center.x + Math.cos(angle) * orbit;
        const y = center.y + Math.sin(angle) * orbit * .52;
        const r = clamp(Number(planet.size || 7), 5, 13) * this.dpr * .65;
        this.planetPoints.push({ id: planet.id, systemId: system.id, x, y, r: Math.max(16 * this.dpr, r * 2) });
        const color = planet.color || '#f0e68c';
        const spriteDrawn = drawWebEraMarkerSpriteV1055(ctx, 'planet', x, y, r * 1.25, color, palette, App.ui.galaxySelectedPlanetId === planet.id);
        if (!spriteDrawn) {
          ctx.shadowBlur = 12 * this.dpr; ctx.shadowColor = color; ctx.fillStyle = color;
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
        }
        ctx.font = `${10 * this.dpr}px Consolas, monospace`; ctx.fillStyle = palette.text;
        ctx.fillText(planet.name || planet.id, x + 10 * this.dpr, y - 8 * this.dpr);
        ctx.restore();
        window.GRPGTaskMapV216?.draw(ctx, x, y - r - 11 * this.dpr, this.dpr, taskDestinations?.get(planet.id));
      });
    },
    activateAt(x, y) {
      const planet = this.planetPoints.find(p => Math.hypot(p.x - x, p.y - y) <= p.r);
      if (planet) {
        App.ui.galaxySelectedPlanetId = planet.id;
        renderGalaxyInspector(planet.systemId, planet.id);
        return;
      }
      const systemPoint = this.systemPoints.find(p => Math.hypot(p.x - x, p.y - y) <= p.r);
      if (systemPoint) {
        if (this.activeSystemId === systemPoint.id) return renderGalaxyInspector(systemPoint.id, '');
        this.enterSystem(systemPoint.id);
        return;
      }
      App.ui.galaxySelectedPlanetId = '';
    },
    updateHover(x, y, clientX, clientY) {
      const planetPoint = this.planetPoints.find(p => Math.hypot(p.x - x, p.y - y) <= p.r);
      const systemPoint = !planetPoint && this.systemPoints.find(p => Math.hypot(p.x - x, p.y - y) <= p.r);
      const tip = $('#web-galaxy-tooltip');
      if (!tip) return;
      if (planetPoint) {
        const planet = App.data.planets.get(planetPoint.id);
        tip.innerHTML = `<b>${esc(planet?.name || planetPoint.id)}</b><span>Планета · нажмите для данных</span>`;
      } else if (systemPoint) {
        const system = App.data.systems.find(item => item.id === systemPoint.id);
        tip.innerHTML = `<b>${esc(system?.name || systemPoint.id)}</b><span>Система · ${(system?.planetIds || []).length} планет</span>`;
      } else {
        tip.classList.add('hidden');
        this.canvas.style.cursor = this.dragging ? 'grabbing' : 'grab';
        return;
      }
      tip.style.left = `${Math.min(window.innerWidth - 260, clientX + 16)}px`;
      tip.style.top = `${Math.min(window.innerHeight - 90, clientY + 16)}px`;
      tip.classList.remove('hidden');
      this.canvas.style.cursor = 'pointer';
    },
    syncBackButton() {
      $('#web-galaxy-back')?.classList.toggle('hidden', !this.activeSystemId);
    },
    onDataChanged() {
      if (!this.isMounted()) return;
      const visibleIds = new Set(this.visibleSystems().map(system => system.id));
      if (this.activeSystemId && !visibleIds.has(this.activeSystemId)) {
        this.activeSystemId = '';
        App.ui.galaxySelectedSystemId = '';
        App.ui.galaxySelectedPlanetId = '';
      }
      if (App.ui.galaxySelectedPlanetId && !App.data.planets.has(App.ui.galaxySelectedPlanetId)) App.ui.galaxySelectedPlanetId = '';
      renderGalaxyInspector(App.ui.galaxySelectedSystemId || this.activeSystemId, App.ui.galaxySelectedPlanetId);
      this.syncBackButton();
      this.persistCamera();
    },
    enterSystem(systemId) {
      const system = App.data.systems.find(item => item.id === systemId);
      if (!system) return;
      this.activeSystemId = systemId;
      App.ui.galaxySelectedSystemId = systemId;
      App.ui.galaxySelectedPlanetId = '';
      this.camera.tx = Number(system.pos?.x ?? .5);
      this.camera.ty = Number(system.pos?.y ?? .5);
      this.camera.tzoom = 5.2;
      renderGalaxyInspector(systemId, '');
      this.syncBackButton();
      this.persistCamera();
    },
    exitSystem(preserve = true) {
      const system = App.data.systems.find(item => item.id === this.activeSystemId);
      this.activeSystemId = '';
      App.ui.galaxySelectedSystemId = '';
      App.ui.galaxySelectedPlanetId = '';
      this.camera.tzoom = 1;
      if (!preserve || !system?.pos) { this.camera.tx = .5; this.camera.ty = .5; }
      renderGalaxyInspector('', '');
      this.syncBackButton();
      this.persistCamera();
    },
    recenter() {
      this.activeSystemId = '';
      App.ui.galaxySelectedSystemId = '';
      App.ui.galaxySelectedPlanetId = '';
      this.camera.tx = .5; this.camera.ty = .5; this.camera.tzoom = 1;
      renderGalaxyInspector('', '');
      this.syncBackButton();
      this.persistCamera();
    }
  };

  function renderGalaxyInspector(systemId = '', planetId = '') {
    const root = $('#web-galaxy-inspector');
    if (!root) return;
    const player = currentPlayer();
    const current = currentSystem();
    const system = App.data.systems.find(item => item.id === systemId) || current || WebGalaxyMap.visibleSystems()[0] || null;
    const planet = planetId ? App.data.planets.get(planetId) : null;
    if (planet) {
      root.innerHTML = `
        <div class="eyebrow">ПЛАНЕТА</div>
        <h2>${esc(planet.name || planet.id)}</h2>
        ${renderEntityThumb(planet, 'hero')}
        <div class="galaxy-inspector-grid">
          <div><span>Тип</span><b>${esc(planet.physics?.type || '—')}</b></div>
          <div><span>Климат</span><b>${esc(planet.physics?.climate || '—')}</b></div>
          <div><span>Население</span><b>${esc(planet.socio?.pop || '—')}</b></div>
          <div><span>Столица</span><b>${esc(planet.socio?.capital || '—')}</b></div>
        </div>
        <p>${esc(stripHtml(planet.pilot?.reference || planet.pilot?.info || 'Нет открытой справки.'))}</p>
        <div class="button-row"><button class="primary" type="button" data-action="open-planet" data-planet-id="${esc(planet.id)}">ОТКРЫТЬ ДОСЬЕ</button><button class="secondary" type="button" data-action="galaxy-system" data-system-id="${esc(system?.id || '')}">К СИСТЕМЕ</button></div>`;
      return;
    }
    if (system) {
      const planets = WebGalaxyMap.visiblePlanets(system);
      root.innerHTML = `
        <div class="eyebrow">СИСТЕМА</div>
        <h2>${esc(system.name || system.id)}</h2>
        <p class="muted">${esc(system.description || system.markerLabel || 'Доступная звёздная система.')}</p>
        <div class="galaxy-inspector-grid">
          <div><span>Планеты</span><b>${planets.length}</b></div>
          <div><span>Маршруты</span><b>${(system.routes || []).length}</b></div>
          <div><span>Статус</span><b>${current?.id === system.id ? 'ТЕКУЩАЯ' : 'ДОСТУПНА'}</b></div>
          <div><span>Персонаж</span><b>${esc(player?.shortName || player?.displayName || '—')}</b></div>
        </div>
        <div class="galaxy-planet-list">${planets.map(item => `<button class="galaxy-planet-row" type="button" data-action="galaxy-planet" data-system-id="${esc(system.id)}" data-planet-id="${esc(item.id)}"><span class="galaxy-planet-dot" style="--planet:${esc(item.color || '#f0e68c')}"></span><b>${esc(item.name || item.id)}</b><span>${esc(item.physics?.type || '')}</span></button>`).join('') || '<div class="muted">Открытых планет нет.</div>'}</div>`;
      return;
    }
    root.innerHTML = '<div class="eyebrow">НАВИГАЦИЯ</div><h2>Галактическая карта</h2><p class="muted">Выберите систему на карте. Колесо — масштаб, перетаскивание — навигация.</p>';
  }

  function visibleTaskPlanet(id) {
    const planet = App.data.planets.get(id);
    return visibleForPlayer(planet, App.session?.userId) ? planet : null;
  }

  function taskDestinationsForPlayer() {
    return window.GRPGTaskMapV216?.byPlanet(App.data.tasksList, task => visibleForPlayer(task, App.session?.userId));
  }

  function taskMarkerLabels(statuses) {
    if (!statuses?.size) return '';
    return `<div class="task-marker-labels">${window.GRPGTaskMapV216.markers
      .filter(marker => statuses.has(marker.status))
      .map(({ glyph, color, label }) => `<span><b aria-hidden="true" style="color:${color}">${glyph}</b> ${label}</span>`)
      .join('')}</div>`;
  }

  function renderGalaxyHome() {
    setTopbar('Галактическая карта', 'Интерактивная навигация по доступным системам и планетам');
    const root = $('#screen-home');
    root.innerHTML = `
      <div class="web-galaxy-layout">
        <section class="web-galaxy-stage" id="web-galaxy-stage">
          <canvas id="web-galaxy-canvas" aria-label="Галактическая карта"></canvas>
          <div class="web-galaxy-controls">
            <button class="secondary hidden" id="web-galaxy-back" type="button" data-action="galaxy-back">← ГАЛАКТИКА</button>
            <button class="secondary" type="button" data-action="galaxy-center">⌾ ЦЕНТР</button>
          </div>
          <div class="web-task-map-legend">${taskMarkerLabels(new Set(['active', 'open']))}</div>
          <div class="web-galaxy-hint">ПЕРЕТАСКИВАНИЕ · КАМЕРА &nbsp; / &nbsp; КОЛЕСО · МАСШТАБ &nbsp; / &nbsp; ЩЕЛЧОК · ОТКРЫТЬ</div>
        </section>
        <aside class="web-galaxy-inspector" id="web-galaxy-inspector"></aside>
      </div>
      <div id="web-galaxy-tooltip" class="web-galaxy-tooltip hidden"></div>`;
    App.ui.galaxyDesktopActive = true;
    renderGalaxyInspector(App.ui.galaxySelectedSystemId, App.ui.galaxySelectedPlanetId);
    requestAnimationFrame(() => WebGalaxyMap.init());
  }

  function renderHome() {
    const desktop = window.matchMedia('(min-width: 901px)').matches;
    if (desktop) return renderGalaxyHome();
    App.ui.galaxyDesktopActive = false;
    WebGalaxyMap.destroy();
    return renderMobileHome();
  }

  function renderMobileHome() {
    setTopbar('Навигатор', 'Системы, планеты и быстрый доступ к текущему миру без тяжёлой галактической карты');
    const root = $('#screen-home');
    const player = currentPlayer();
    const planet = currentPlanet();
    const system = currentSystem();
    const visibleSystems = App.data.systems.filter(item => visibleForPlayer(item, App.session.userId));
    const focusId = App.ui.focusedSystemId || system?.id || visibleSystems[0]?.id || '';
    const focusSystem = visibleSystems.find(item => item.id === focusId) || system || visibleSystems[0] || null;
    const focusPlanets = focusSystem ? (focusSystem.planetIds || []).map(visibleTaskPlanet).filter(Boolean) : [];
    const taskMap = window.GRPGTaskMapV216;
    const taskDestinations = taskDestinationsForPlayer();
    root.innerHTML = `
      <div class="hero-card">
        <div class="hero-cover">
          <div class="hero-map-bg"></div>
          <div class="hero-overlay">
            <div class="eyebrow">Текущая локация</div>
            <h2 class="hero-title">${esc(system?.name || 'Система не выбрана')}</h2>
            <p class="hero-subtitle">${planet ? `${esc(planet.name)} — текущая планета персонажа.` : 'У профиля ещё не задана текущая планета. Торговый терминал будет заблокирован, пока планета не появится в профиле.'}</p>
            <div class="chip-row">
              <div class="info-chip">Персонаж: ${esc(player?.displayName || '—')}</div>
              <div class="info-chip">Кредиты: ${formatCredits(player?.credits || 0)}</div>
              <div class="info-chip">Система: ${esc(system?.name || '—')}</div>
            </div>
          </div>
        </div>
        <div class="info-grid">
          <div class="info-card"><div class="k">Текущая планета</div><div class="v">${esc(planet?.name || 'Не задана')}</div></div>
          <div class="info-card"><div class="k">Маршруты</div><div class="v">${focusSystem ? Number((focusSystem.routes || []).length) : 0}</div></div>
          <div class="info-card"><div class="k">Видимых систем</div><div class="v">${visibleSystems.length}</div></div>
          <div class="info-card"><div class="k">Активный терминал</div><div class="v">${planet ? 'Доступен на текущей планете' : 'Заблокирован'}</div></div>
        </div>
      </div>
      <div class="section-head" style="margin-top:18px"><div class="section-title">Системы сектора</div></div>
      <div class="system-grid">
        ${visibleSystems.map(item => {
          const planets = (item.planetIds || []).map(visibleTaskPlanet).filter(Boolean);
          const statuses = taskMap?.forSystem(taskDestinations, planets.map(planet => planet.id), () => true);
          const active = item.id === focusSystem?.id;
          return `
            <article class="entity-card ${active ? 'active' : ''}">
              <div class="eyebrow">Система</div>
              <h3>${esc(item.name || item.id)}</h3>
              ${taskMarkerLabels(statuses)}
              <div class="entity-meta">Планет: ${planets.length}. Маршрутов: ${(item.routes || []).length}. ${item.markerLabel ? `Маркер: ${esc(item.markerLabel)}.` : ''}</div>
              <div class="entity-actions">
                <button class="secondary" type="button" data-action="focus-system" data-system-id="${esc(item.id)}">Открыть</button>
                ${planets[0] ? `<button class="secondary" type="button" data-action="open-planet" data-planet-id="${esc(planets[0].id)}">Первая планета</button>` : ''}
              </div>
            </article>
          `;
        }).join('') || '<div class="placeholder">Нет доступных систем.</div>'}
      </div>
      ${focusSystem ? `
        <div class="card" style="padding:16px; margin-top:18px;">
          <div class="section-head"><div class="section-title">${esc(focusSystem.name)}</div>${entityActionsSystemButton(focusSystem.id)}</div>
          <div class="small-note">${focusSystem.markerLabel ? esc(focusSystem.markerLabel) : 'Описание системы можно привязать через статьи и связанные планеты.'}</div>
          <div class="planet-grid" style="margin-top:14px;">
            ${focusPlanets.map(item => `
              <article class="planet-card ${item.id === planet?.id ? 'active' : ''}">
                <div class="eyebrow">Планета</div>
                <h3>${esc(item.name)}</h3>
                ${taskMarkerLabels(taskDestinations?.get(item.id))}
                <div class="entity-meta">${esc(item.location?.obj || item.location?.system || item.code || '')}</div>
                <div class="entity-actions">
                  <button class="secondary" type="button" data-action="open-planet" data-planet-id="${esc(item.id)}">Открыть карточку</button>
                </div>
              </article>
            `).join('') || '<div class="placeholder">В этой системе нет планет.</div>'}
          </div>
        </div>
      ` : ''}
    `;
  }

  function archiveCollections() {
    const playerId = App.session?.userId || '';
    return {
      planets: Array.from(App.data.planets.values()).filter(item => visibleForPlayer(item, playerId)).map(item => ({ ...item, _type: 'planet' })),
      equipment: Array.from(App.data.items.values()).filter(item => visibleForPlayer(item, playerId)).map(item => ({ ...item, _type: 'item' })),
      articles: App.data.articleList.filter(item => visibleForPlayer(item, playerId)).map(item => ({ ...item, _type: 'article' })),
      systems: App.data.systems.filter(item => visibleForPlayer(item, playerId)).map(item => ({ ...item, _type: 'system' }))
    };
  }

  function currentArchiveEntity() {
    const collections = archiveCollections();
    const items = sortArchiveItemsForMobile(collections[App.ui.archiveTab] || [], App.ui.archiveTab);
    let entity = items.find(item => item.id === App.ui.selectedArchiveId) || null;
    if (!entity && items[0]) {
      entity = items[0];
      App.ui.selectedArchiveId = entity.id;
      App.ui.selectedArchiveType = entity._type;
    }
    return entity;
  }

  function filterArchiveItemsV1079(collections = archiveCollections()) {
    const globalScope = App.ui.archiveScopeV1079 === 'all';
    const tokens = normalizeArchiveSearchV1079(App.ui.archiveQuery || '').split(' ').filter(Boolean);
    const unfilteredBase = globalScope
      ? ['articles', 'planets', 'systems', 'equipment'].flatMap(section => collections[section] || [])
      : [...(collections[App.ui.archiveTab] || [])];
    const base = unfilteredBase.filter(item => {
      if (item._type !== 'article' || !articleSearchOnlyV1082(item)) return true;
      if (!tokens.length) return false;
      const title = normalizeArchiveSearchV1079(archiveItemLabel(item));
      return tokens.every(token => title.includes(token));
    });
    const categories = Array.from(new Set(base.map(item => archiveCategoryV1079(item, globalScope)))).sort((a, b) => a.localeCompare(b, 'ru'));
    if (App.ui.archiveCategoryV1079 !== 'all' && !categories.includes(App.ui.archiveCategoryV1079)) App.ui.archiveCategoryV1079 = 'all';
    const favorites = archiveFavoritesV1079();
    const recent = archiveRecentV1079();
    const recentIndex = new Map(recent.map((key, index) => [key, index]));
    const rows = base.filter(item => {
      const key = archiveEntryKeyV1079(item);
      if (App.ui.archiveCategoryV1079 !== 'all' && archiveCategoryV1079(item, globalScope) !== App.ui.archiveCategoryV1079) return false;
      if (App.ui.archiveStatusV1079 === 'unread' && (item._type !== 'article' || isArchiveArticleRead(item.id))) return false;
      if (App.ui.archiveStatusV1079 === 'favorites' && !favorites.has(key)) return false;
      if (App.ui.archiveStatusV1079 === 'recent' && !recentIndex.has(key)) return false;
      if (!tokens.length) return true;
      const haystack = normalizeArchiveSearchV1079([archiveItemLabel(item), archiveCategoryV1079(item, globalScope), ...archiveSearchValuesV1079(item)].join(' '));
      return tokens.every(token => haystack.includes(token));
    });
    rows.sort((a, b) => {
      if (App.ui.archiveStatusV1079 === 'recent') return (recentIndex.get(archiveEntryKeyV1079(a)) ?? 999) - (recentIndex.get(archiveEntryKeyV1079(b)) ?? 999);
      if (App.ui.archiveSortV1079 === 'unread') {
        const unreadA = a._type === 'article' && !isArchiveArticleRead(a.id);
        const unreadB = b._type === 'article' && !isArchiveArticleRead(b.id);
        if (unreadA !== unreadB) return Number(unreadB) - Number(unreadA);
      }
      const titleOrder = archiveItemLabel(a).localeCompare(archiveItemLabel(b), 'ru');
      return App.ui.archiveSortV1079 === 'title_desc' ? -titleOrder : titleOrder;
    });
    return { base, rows, categories, globalScope };
  }

  // v1.0.100: desktop-parity related entities in the Web archive.
  function uniqueRelatedIdsWebV1100(ids = []) {
    return Array.from(new Set((Array.isArray(ids) ? ids : []).map(value => String(value || '').trim()).filter(Boolean)));
  }

  function relatedEntityWebV1100(type, id) {
    const key = String(id || '').trim();
    if (!key) return null;
    let entity = null;
    if (type === 'article') entity = App.data.articles.get(key) || null;
    if (type === 'planet') entity = App.data.planets.get(key) || null;
    if (type === 'system') entity = App.data.systems.find(value => String(value.id) === key) || null;
    if (type === 'npc') entity = App.data.npcs.get(key) || null;
    if (type === 'item') entity = App.data.items.get(key) || null;
    if (type === 'flora') entity = App.data.flora.get(key) || null;
    if (type === 'fauna') entity = App.data.fauna.get(key) || null;
    if (type === 'player') entity = App.data.players.get(key) || null;
    if(type==='task')entity=App.data.tasksList.find(t=>t.id===key)||null;
    if(['organization','faction','skill','campaign'].includes(type))entity=App.data[{organization:'organizations',faction:'factions',skill:'skills',campaign:'campaigns'}[type]]?.get(key)||null;
    return entity && !entity.id ? { ...entity, id: key } : entity;
  }

  function relatedEntitySubtitleWebV1100(type, entity = {}) {
    if (type === 'article') return entity.category || entity.summary || 'Статья архива';
    if (type === 'planet') return entity.code || entity.location?.system || entity.location?.obj || 'Планета';
    if (type === 'system') return entity.markerLabel || entity.summary || 'Звёздная система';
    if (type === 'npc') return [entity.role, entity.location].filter(Boolean).join(' · ') || 'NPC';
    if (type === 'item') return [entity.type || entity.category, entity.rarity].filter(Boolean).join(' · ') || 'Предмет';
    if (type === 'flora' || type === 'fauna') return entity.habitat || entity.summary || (type === 'flora' ? 'Флора' : 'Фауна');
    if (type === 'player') return entity.rank || entity.role || 'Персонаж';
    return entity.summary || '';
  }

  function relatedAllowedV336(entity){
    const user=App.data.players.get(String(App.session?.userId||''))||{id:App.session?.userId,role:App.session?.role},campaign=activeCampaignForVisibilityWebV1088(user);
    return window.GRPGRelatedMaterialsV336?.allowed(entity,{user,campaignId:App.session?.campaignId||App.ui?.selectedCampaignId||campaign?.id,eraId:campaignVisibilityEraWebV1088(campaign)})??true;
  }
  function visibleRelatedEntitiesWebV1100(type, ids = []) {
    const playerId = App.session?.userId || '';
    return uniqueRelatedIdsWebV1100(ids)
      .map(id => relatedEntityWebV1100(type, id))
      .filter(entity => entity && visibleForPlayer(entity, playerId) && relatedAllowedV336(entity));
  }

  function renderRelatedEntityButtonWebV1100(type, entity) {
    if (!entity) return '';
    const title = entity.name || entity.title || entity.displayName || entity.id;
    return `<button class="related-entity-card-v1100" type="button" data-action="open-related-entity-v1100" data-related-type="${esc(type)}" data-related-id="${esc(entity.id)}">
      ${renderEntityAvatar(entity, title, 'sm')}
      <span class="related-entity-copy-v1100"><b>${esc(title)}</b><small>${esc(relatedEntitySubtitleWebV1100(type, entity))}</small></span>
      <span class="related-entity-open-v1100" aria-hidden="true">›</span>
    </button>`;
  }

  function renderRelatedSectionWebV1100(type, ids = [], title = 'Связанные материалы') {
    const rows = visibleRelatedEntitiesWebV1100(type, ids);
    if (!rows.length) return '';
    return `<section class="related-entity-section-v1100">
      <div class="section-head era-article-top-v1060"><div class="section-title">${esc(title)}</div><span class="chip">${rows.length}</span></div>
      <div class="related-entity-grid-v1100">${rows.map(entity => renderRelatedEntityButtonWebV1100(type, entity)).join('')}</div>
    </section>`;
  }

  function renderArticleRelationsWebV1100(article = {}) {
    return [
      renderRelatedSectionWebV1100('article', article.relatedArticleIds, 'Связанные статьи'),
      renderRelatedSectionWebV1100('planet', article.relatedPlanetIds, 'Связанные планеты'),
      renderRelatedSectionWebV1100('npc', article.relatedNpcIds, 'Связанные NPC'),
      renderRelatedSectionWebV1100('item', article.relatedItemIds, 'Связанные предметы'),
      renderRelatedSectionWebV1100('flora', article.relatedFloraIds, 'Связанная флора'),
      renderRelatedSectionWebV1100('fauna', article.relatedFaunaIds, 'Связанная фауна'),
      ...Object.entries(window.GRPGRelatedMaterialsV336?.definitions||{}).filter(([section])=>!['articles','planets','npcs','equipment','flora','fauna'].includes(section)).map(([, [field,kind,label]])=>renderRelatedSectionWebV1100(kind,article[field],label))
    ].filter(Boolean).join('');
  }

  function planetsContainingEntityWebV1100(type, id) {
    const key = String(id || '');
    const field = type === 'npc' ? 'npcIds' : type === 'flora' ? 'floraIds' : type === 'fauna' ? 'faunaIds' : '';
    if (!field) return [];
    return Array.from(App.data.planets.values())
      .filter(planet => Array.isArray(planet?.[field]) && planet[field].map(String).includes(key))
      .filter(planet => visibleForPlayer(planet, App.session?.userId || ''));
  }

  function planetsSellingItemWebV1100(itemId) {
    const key = String(itemId || '');
    return Array.from(App.data.planets.values())
      .filter(planet => Array.isArray(planet.market) && planet.market.some(entry => String(entry?.itemId || '') === key))
      .filter(planet => visibleForPlayer(planet, App.session?.userId || ''));
  }

  function archiveEquipmentFactsWebV131(item = {}) {
    if(window.GRPGItemFactsV141)return window.GRPGItemFactsV141.pills(item);
    item=normalizeItemWeb118(item);
    const type = String(item.type || 'gear').toLowerCase();
    const mods=(item.modifiers||[]).filter(mod=>mod.enabled!==false);
    const hasModifier=target=>mods.some(mod=>mod.target===target);
    const facts = [];
    const add = (label, value, allowZero = false) => {
      if (value == null || value === '' || (!allowZero && Number(value) === 0 && !Number.isNaN(Number(value)))) return;
      facts.push(`<div class="pill"><b>${esc(label)}:</b> ${esc(value)}</div>`);
    };
    if (['weapon', 'grenade', 'turret', 'drone'].includes(type)) add('Урон', item.damage);
    if (['weapon', 'turret', 'drone'].includes(type) && (!hasModifier('attack_bonus') || Number(item.hitBonus || 0) !== 0)) add(hasModifier('attack_bonus')?'Базовое попадание':'Попадание', `${Number(item.hitBonus || 0) >= 0 ? '+' : ''}${Number(item.hitBonus || 0)}`, true);
    if (['weapon', 'turret', 'drone'].includes(type)) add('Дальность', `${Number(item.range || 0)} гекс.`, true);
    if (['weapon', 'turret', 'drone'].includes(type)) add('Выстрелов за действие', Math.max(1, Math.trunc(Number(item.rapidFireShots || 1))), true);
    if (type === 'weapon') {
      add('Магазин', Math.max(0, Math.trunc(Number(item.magazineSize || 0))), true);
      add('Патронов за выстрел', Math.max(1, Math.trunc(Number(item.ammoPerShot || 1))), true);
    }
    if (type === 'grenade') {
      add('Дальность броска', `${Number(item.grenadeRange || 0)} гекс.`, true);
      add('Радиус', `${Number(item.grenadeRadius || 0)} гекс.`, true);
    }
    if (['turret', 'drone'].includes(type)) {
      add('HP', Number(item.unitHp || 10), true);
      add('Класс брони', Number(item.unitArmorClass || 10), true);
    }
    if (type === 'drone') add('Движение', `${Number(item.unitMoveRange || 0)} гекс.`, true);
    if (type === 'armor') {
      if(!hasModifier('armor_class'))add('Класс брони', Number(item.armorClass || 0), true);
      if(!hasModifier('defense'))add('Защита', Number(item.damageReduction ?? item.defense ?? 0), true);
    }
    if (type === 'implant') add('Энергия', Number(item.energyRequired ?? item.requiredEnergy ?? 0), true);
    if (type === 'ammo') add('Калибр', item.ammoFamily || item.caliber);
    for(const mod of mods)add('Модификатор',modifierTextWeb118(mod),true);
    return facts.join('');
  }

  function renderEntityBody(entity) {
    if (!entity) return '<div class="placeholder">Выбери карточку слева.</div>';
    const type = entity._type;
    if (type === 'article') {
      const relatedSystem = articleSystemTarget(entity);
      return `
        <article class="article-card">
          ${renderEntityThumb(entity, 'hero')}
          <div class="eyebrow">Статья</div>
          <h3>${esc(entity.name || entity.title || entity.id)}</h3>
          <div class="small-note">${esc(entity.summary || '')}</div>
          <div class="divider"></div>
          <div class="article-body" data-article-body>${normalizeRichHtml(entity.body || '<p class="muted">Текст статьи пуст.</p>', { interactive: true })}</div>
          <div class="article-toolbar">
            ${relatedSystem ? entityActionsSystemButton(relatedSystem.id) : ''}
          </div>
          ${renderArticleRelationsWebV1100(entity)}
        </article>
      `;
    }
    if (type === 'planet') {
      const relatedSystem = relatedSystemForPlanetId(entity.id);
      return `
        <article class="article-card">
          ${renderEntityThumb(entity, 'hero')}
          <div class="eyebrow">Планета</div>
          <h3>${esc(entity.name)}</h3>
          <div class="small-note">${esc(entity.location?.obj || entity.location?.system || entity.code || '')}</div>
          <div class="info-grid" style="margin-top:14px;">
            <div class="info-card"><div class="k">Климат</div><div class="v">${esc(entity.physics?.climate || '—')}</div></div>
            <div class="info-card"><div class="k">Гравитация</div><div class="v">${esc(entity.physics?.gravity || '—')}</div></div>
            <div class="info-card"><div class="k">Население</div><div class="v">${esc(entity.socio?.pop || '—')}</div></div>
            <div class="info-card"><div class="k">Правление</div><div class="v">${esc(entity.socio?.gov || '—')}</div></div>
          </div>
          <div class="divider"></div>
          <div class="article-body"><p>${esc(entity.pilot?.reference || entity.pilot?.info || 'Карточка планеты доступна без отдельного фонового режима карты.')}</p><p>${esc(entity.pilot?.warning || '')}</p></div>
          <div class="article-toolbar">
            ${relatedSystem ? entityActionsSystemButton(relatedSystem.id) : ''}
          </div>
          ${renderRelatedSectionWebV1100('npc', entity.npcIds, 'Ключевые NPC')}
          ${renderRelatedSectionWebV1100('flora', entity.floraIds, 'Флора')}
          ${renderRelatedSectionWebV1100('fauna', entity.faunaIds, 'Фауна')}
          ${renderRelatedSectionWebV1100('article', entity.relatedArticleIds, 'Связанные статьи')}
        </article>
      `;
    }
    if (type === 'system') {
      const planets = (entity.planetIds || []).map(id => App.data.planets.get(id)).filter(Boolean);
      return `
        <article class="article-card">
          ${renderEntityThumb(entity, 'hero')}
          <div class="eyebrow">Система</div>
          <h3>${esc(entity.name)}</h3>
          <div class="small-note">${esc(entity.markerLabel || 'Системная карточка без тяжёлой галактической карты.')}</div>
          <div class="divider"></div>
          <div class="planet-grid">
            ${planets.map(planet => `
              <article class="planet-card">
                ${renderEntityThumb(planet)}
                <div class="eyebrow">Планета</div>
                <h3>${esc(planet.name)}</h3>
                <div class="small-note">${esc(planet.location?.obj || '')}</div>
                <div class="entity-actions"><button class="secondary" type="button" data-action="open-planet" data-planet-id="${esc(planet.id)}">Открыть</button></div>
              </article>
            `).join('') || '<div class="placeholder">В системе нет открытых планет.</div>'}
          </div>
          <div class="article-toolbar">${entityActionsSystemButton(entity.id)}</div>
          ${renderRelatedSectionWebV1100('article', entity.relatedArticleIds, 'Связанные статьи')}
        </article>
      `;
    }
    if (type === 'npc') {
      const planets = planetsContainingEntityWebV1100('npc', entity.id);
      return `
        <article class="article-card">
          ${renderEntityThumb(entity, 'hero')}
          <div class="eyebrow">NPC</div>
          <h3>${esc(entity.name || entity.id)}</h3>
          <div class="small-note">${esc([entity.role, entity.location].filter(Boolean).join(' · '))}</div>
          <div class="divider"></div>
          <div class="article-body"><p>${esc(entity.summary || 'Описание NPC не задано.')}</p></div>
          ${(entity.traits || []).length ? `<div class="pill-row">${entity.traits.map(trait => `<span class="pill">${esc(trait)}</span>`).join('')}</div>` : ''}
          <div class="article-toolbar"><button class="secondary" type="button" data-action="open-character-chat-v1100" data-entity-type="npc" data-entity-id="${esc(entity.id)}">Открыть диалог</button></div>
          ${renderRelatedSectionWebV1100('planet', planets.map(planet => planet.id), 'Связанные планеты')}
          ${renderRelatedSectionWebV1100('article', entity.relatedArticleIds, 'Связанные статьи')}
        </article>`;
    }
    if (type === 'item') {
      const req = entity.requirements && typeof entity.requirements === 'object' ? entity.requirements : {};
      const requirementText = ABILITIES_V1052.filter(({key}) => Number(req[key]) > 0).map(({key,label}) => `${label}: ${Number(req[key])}`).join(' · ');
      const soldOn = planetsSellingItemWebV1100(entity.id);
      return `
        <article class="article-card archive-item-detail-v1060">
          ${renderEntityThumb(entity, 'hero')}
          <div class="eyebrow">Снаряжение</div>
          <h3>${esc(entity.name || entity.id)}</h3>
          <div class="small-note">${esc(entity.rarity || entity.type || entity.category || '')}</div>
          <div class="pill-row archive-equipment-facts-v131" style="margin-top:12px;">${archiveEquipmentFactsWebV131(entity)}</div>
          <div class="divider"></div>
          <div class="article-body">${window.GRPGItemFactsV141.description(entity)}</div>
          ${requirementText ? `<div class="small-note" style="margin-top:12px;"><b>Требования:</b> ${esc(requirementText)}</div>` : ''}
          ${renderRelatedSectionWebV1100('planet', soldOn.map(planet => planet.id), 'Где встречается')}
          ${renderRelatedSectionWebV1100('article', entity.relatedArticleIds, 'Связанные статьи')}
        </article>
      `;
    }
    if (type === 'flora' || type === 'fauna') {
      const planets = planetsContainingEntityWebV1100(type, entity.id);
      const detailLabel = type === 'flora' ? 'Применение' : 'Поведение';
      const detailValue = type === 'flora' ? entity.use : entity.behavior;
      return `
        <article class="article-card">
          ${renderEntityThumb(entity, 'hero')}
          <div class="eyebrow">${type === 'flora' ? 'Флора' : 'Фауна'}</div>
          <h3>${esc(entity.name || entity.id)}</h3>
          <div class="small-note">${esc(entity.habitat || '')}</div>
          <div class="divider"></div>
          <div class="article-body"><p>${esc(entity.summary || 'Описание не задано.')}</p></div>
          <div class="info-grid" style="margin-top:14px;">
            <div class="info-card"><div class="k">Опасность</div><div class="v">${esc(entity.danger || '—')}</div></div>
            <div class="info-card"><div class="k">${detailLabel}</div><div class="v">${esc(detailValue || '—')}</div></div>
          </div>
          ${renderRelatedSectionWebV1100('planet', planets.map(planet => planet.id), type === 'flora' ? 'Где найдено' : 'Где замечено')}
          ${renderRelatedSectionWebV1100('article', entity.relatedArticleIds, 'Связанные статьи')}
        </article>`;
    }
    if (type === 'news') {
      return `
        <article class="article-card">
          ${renderEntityThumb(entity, 'hero')}
          <div class="eyebrow">Новость</div>
          <h3>${esc(entity.title || entity.name || entity.id)}</h3>
          <div class="small-note">${esc(entity.subtitle || entity.summary || entity.status || '')}</div>
          <div class="divider"></div>
          <div class="article-body">${normalizeRichHtml(entity.body || `<p>${esc(entity.summary || 'Без дополнительного текста.')}</p>`)}</div>
          ${renderRelatedSectionWebV1100('article', entity.relatedArticleIds, 'Связанные статьи')}
        </article>
      `;
    }
    if(['organization','faction','skill','campaign'].includes(type))return `<article class="article-card">${renderEntityThumb(entity,'hero')}<h3>${esc(entity.name||entity.title||entity.id)}</h3><div class="article-body">${normalizeRichHtml(entity.description||entity.summary||entity.body||'')}</div>${renderRelatedSectionWebV1100('article',entity.relatedArticleIds,'Связанные статьи')}</article>`;
    return '<div class="placeholder">Нет содержимого.</div>';
  }

  function renderArchive() {
    if (!['planets', 'equipment', 'articles', 'systems'].includes(App.ui.archiveTab)) App.ui.archiveTab = 'articles';
    setTopbar('Архив', 'Планеты, снаряжение, статьи и системы');
    const root = $('#screen-archive');
    const collections = archiveCollections();
    const result = filterArchiveItemsV1079(collections);
    const listedEntity = result.rows.find(item => item.id === App.ui.selectedArchiveId && item._type === App.ui.selectedArchiveType) || null;
    const directArticle = App.ui.directArticleIdV1082 === App.ui.selectedArchiveId
      ? App.data.articles.get(App.ui.directArticleIdV1082)
      : null;
    const directRelatedTarget = App.ui.directRelatedEntityV1100;
    const directRelatedSource = directRelatedTarget
      ? relatedEntityWebV1100(directRelatedTarget.type, directRelatedTarget.id)
      : null;
    const directRelatedEntity = directRelatedSource && visibleForPlayer(directRelatedSource, App.session?.userId || '') && relatedAllowedV336(directRelatedSource)
      ? { ...directRelatedSource, _type: directRelatedTarget.type }
      : null;
    const entity = listedEntity || (directArticle ? { ...directArticle, _type: 'article' } : null) || directRelatedEntity;
    const forceGroupsOpen = Boolean(normalizeArchiveSearchV1079(App.ui.archiveQuery)) || App.ui.archiveCategoryV1079 !== 'all' || App.ui.archiveStatusV1079 !== 'all';
    const tabButton = (tab, label) => {
      const count = (collections[tab] || []).filter(item => item._type !== 'article' || !articleSearchOnlyV1082(item)).length;
      return `<button class="chip-btn ${App.ui.archiveTab === tab && App.ui.archiveScopeV1079 !== 'all' ? 'active' : ''}" data-action="archive-tab" data-tab="${tab}">${label} · ${count}</button>`;
    };
    const oldSidebar = root.querySelector('.archive-sidebar');
    const oldCatalog = root.querySelector('.archive-catalog-side');
    const sidebarScroll = oldSidebar?.scrollTop || 0;
    const catalogScroll = oldCatalog?.scrollTop || 0;
    const openGroups = oldCatalog ? new Set(Array.from(oldCatalog.querySelectorAll('.archive-group-v1079[open]'), group => group.dataset.archiveGroup)) : null;
    root.innerHTML = `
      <div class="segmented archive-top-nav-v1060">
        ${tabButton('articles', 'Статьи')}
        ${tabButton('planets', 'Планеты')}
        ${tabButton('systems', 'Системы')}
        ${tabButton('equipment', 'Снаряжение')}
      </div>
      <div class="archive-search-row archive-tools-v1079" style="margin-top:14px;">
        <div class="archive-search-line-v1079"><input class="input" id="archive-search-input" placeholder="Название, категория или текст материала" value="${esc(App.ui.archiveQuery || '')}" /><button class="secondary archive-clear-v1079" type="button" data-action="archive-clear-v1079" ${App.ui.archiveQuery ? '' : 'disabled'}>Очистить</button></div>
        <div class="archive-filter-grid-v1079">
          <label class="field"><span>Область поиска</span><select class="input" id="archive-scope-v1079"><option value="section" ${App.ui.archiveScopeV1079 === 'section' ? 'selected' : ''}>Текущий раздел</option><option value="all" ${App.ui.archiveScopeV1079 === 'all' ? 'selected' : ''}>Весь архив</option></select></label>
          <label class="field"><span>Категория</span><select class="input" id="archive-category-v1079"><option value="all">Все категории</option>${result.categories.map(category => `<option value="${esc(category)}" ${App.ui.archiveCategoryV1079 === category ? 'selected' : ''}>${esc(category)}</option>`).join('')}</select></label>
          <label class="field"><span>Подборка</span><select class="input" id="archive-status-v1079"><option value="all" ${App.ui.archiveStatusV1079 === 'all' ? 'selected' : ''}>Все материалы</option><option value="unread" ${App.ui.archiveStatusV1079 === 'unread' ? 'selected' : ''}>Новые</option><option value="favorites" ${App.ui.archiveStatusV1079 === 'favorites' ? 'selected' : ''}>Избранное</option><option value="recent" ${App.ui.archiveStatusV1079 === 'recent' ? 'selected' : ''}>Недавние</option></select></label>
          <label class="field"><span>Сортировка</span><select class="input" id="archive-sort-v1079"><option value="title" ${App.ui.archiveSortV1079 === 'title' ? 'selected' : ''}>Название: А—Я</option><option value="title_desc" ${App.ui.archiveSortV1079 === 'title_desc' ? 'selected' : ''}>Название: Я—А</option><option value="unread" ${App.ui.archiveSortV1079 === 'unread' ? 'selected' : ''}>Сначала новые</option></select></label>
        </div>
        <div class="archive-results-meta-v1079"><span>Найдено: <b>${result.rows.length}</b></span><span>Доступно: ${result.base.length}</span></div>
      </div>
      <div class="archive-split">
        <aside class="archive-sidebar">
          <div class="archive-list-title"><div class="eyebrow">Каталог</div><div class="small-note">Разверните нужную тематическую группу и выберите материал.</div></div>
          <div class="archive-catalog archive-catalog-side">${groupedArchiveMarkup(result.rows, entity, { globalScope: result.globalScope, forceOpen: forceGroupsOpen, openGroups })}</div>
        </aside>
        <div class="archive-detail-top archive-detail-pane">
          <button class="secondary archive-back-v1079" type="button" data-action="archive-back-v1079">К каталогу</button>
          ${entity ? renderEntityBody(entity) : '<div class="placeholder">Выберите материал в каталоге. Поиск проверяет название, категорию, краткое описание и полный текст.</div>'}
        </div>
      </div>
    `;
    root.querySelector('.archive-sidebar').scrollTop = sidebarScroll;
    root.querySelector('.archive-catalog-side').scrollTop = catalogScroll;
  }

  function renderMarket() {
    const root = $('#screen-market');
    const player = currentPlayer();
    const planet = currentPlanet();
    setTopbar('Торговый терминал', 'Терминал доступен только на текущей планете персонажа и меняет только личную запись игрока');
    if (!player || !planet) {
      root.innerHTML = '<div class="placeholder market-disabled">Терминал заблокирован. У профиля нет текущей планеты.</div>';
      return;
    }
    const market = Array.isArray(planet.market) ? planet.market : [];
    root.innerHTML = `
      <div class="hero-card" style="padding:16px;">
        <div class="section-head"><div><div class="eyebrow">ТОРГОВЫЙ ТЕРМИНАЛ</div><div class="section-title">${esc(planet.name)}</div></div><div class="pill">Баланс: ${formatCredits(player.credits || 0)}</div></div>
      </div>
      <div class="planet-grid" style="margin-top:16px;">
        ${market.map(entry => {
          const item = App.data.items.get(entry.itemId);
          if (!item) return '';
          return `
            <article class="planet-card">
              <div class="eyebrow">${esc(item.type || 'предмет')}</div>
              <h3>${esc(item.name)}</h3>
              <div class="small-note">${window.GRPGItemFactsV141.description(item,'')}</div>
              <div class="market-buy-row">
                <div class="price">${formatCredits(entry.price || 0)}</div>
                <button class="primary" type="button" data-action="buy-item" data-item-id="${esc(item.id)}" data-price="${Number(entry.price || 0)}">Купить</button>
              </div>
            </article>
          `;
        }).join('') || '<div class="placeholder">На этой планете нет рыночных предложений.</div>'}
      </div>
    `;
  }

  function buildThreads() {
    const player = currentPlayer();
    if (!player) return [];
    const threads = [];
    Array.from(App.data.players.values())
      .filter(other => other.id !== player.id && String(other.role || '') !== 'guest' && !isGuestSession())
      .sort((a, b) => slugText(a.displayName || a.id).localeCompare(slugText(b.displayName || b.id), 'ru'))
      .forEach(other => {
        const threadKey = [player.id, other.id].sort().join('__');
        threads.push({ key: threadKey, label: other.displayName || other.id, type: 'direct', otherId: other.id, subtitle: other.rank || 'Игрок', entity: other });
      });
    const npcPool = new Set([...(Array.isArray(currentPlanet()?.npcIds) ? currentPlanet().npcIds : []), ...(Array.isArray(player?.social?.npcIds) ? player.social.npcIds : [])]);
    Array.from(npcPool).forEach(npcId => {
      const npc = App.data.npcs.get(npcId);
      if (!npc || !npcAllowsPlayerChat(npc) || !visibleForPlayer(npc, player.id)) return;
      const threadKey = `${npc.id}__${player.id}`;
      threads.push({ key: threadKey, label: npc.name, type: 'npc', npcId: npc.id, subtitle: npc.role || 'NPC', entity: npc });
    });
    return threads;
  }

  function openCharacterChatV1086(target = {}) {
    const entityType = String(target.entityType || '').toLowerCase();
    const entityId = String(target.entityId || '').trim();
    if (!['player', 'npc'].includes(entityType) || !entityId) return;
    const thread = buildThreads().find(item => entityType === 'npc'
      ? item.type === 'npc' && String(item.npcId) === entityId
      : item.type === 'direct' && String(item.otherId) === entityId);
    if (!thread) {
      notify('Чат с этим персонажем недоступен текущему игроку', 'warn');
      return;
    }
    if (typeof closeWebChatMasterV1068 === 'function') closeWebChatMasterV1068();
    App.ui.selectedThreadKey = thread.key;
    App.ui.screen = 'chat';
    renderCurrentScreen();
    requestAnimationFrame(() => openWebChatMasterV1068(thread.key));
  }

  let indexedChatRows;
  let indexedChatLength = -1;
  let chatRowsByThread = new Map();
  function messagesForThread(threadKey) {
    const rows = App.data.chatRows;
    if (rows !== indexedChatRows || rows.length !== indexedChatLength) {
      chatRowsByThread = new Map();
      for (const row of rows) {
        if (row.deleted_at) continue;
        const key = canonicalChatThreadKeyV1090(row);
        if (!chatRowsByThread.has(key)) chatRowsByThread.set(key, []);
        chatRowsByThread.get(key).push(row);
      }
      indexedChatRows = rows;
      indexedChatLength = rows.length;
    }
    return chatRowsByThread.get(String(threadKey || '')) || [];
  }

  function renderChat() {
    setTopbar('Чат', 'Активный канал сверху, список контактов ниже; обновления приходят напрямую через PocketBase Realtime');
    const root = $('#screen-chat');
    const threads = buildThreads();
    if (!App.ui.selectedThreadKey && threads[0]) App.ui.selectedThreadKey = threads[0].key;
    const selected = threads.find(thread => thread.key === App.ui.selectedThreadKey) || threads[0] || null;
    const messages = selected ? messagesForThread(selected.key) : [];
    root.innerHTML = `
      <div class="chat-mobile-layout">
        <div class="card chat-active-card" style="padding:16px;">
          <div class="section-head">
            <div class="thread-row compact">
              ${selected ? renderEntityAvatar(selected.entity, selected.label, 'sm') : ''}
              <div><div class="section-title">${esc(selected?.label || 'Канал')}</div><div class="small-note">${esc(selected?.subtitle || '')}</div></div>
            </div>
          </div>
          <div class="message-list">
            ${messages.map(row => {
              const own = row.sender_id === App.session.userId && row.sender_type === 'player';
              const actor = messageActor(row, selected);
              return `
                <div class="chat-row ${own ? 'own' : ''}">
                  ${renderEntityAvatar(actor || {}, row.author_label || (own ? 'Ты' : selected?.label || 'Контакт'), 'sm')}
                  <div class="chat-bubble ${own ? 'own' : ''}">
                    <div class="chat-meta">${esc(row.author_label || (own ? (currentPlayer()?.displayName || 'Ты') : selected?.label || 'Контакт'))} · ${formatDate(row.created_at)}</div>
                    <div class="article-body">${normalizeRichHtml(row.body_html || '')}</div>
                  </div>
                </div>
              `;
            }).join('') || '<div class="placeholder">Сообщений ещё нет.</div>'}
          </div>
          ${selected ? `
            <form id="chat-compose-form" class="chat-compose" data-thread-key="${esc(selected.key)}">
              <textarea class="textarea" name="body" rows="4" placeholder="Написать сообщение...">${esc(App.ui.chatDrafts[selected.key] || '')}</textarea>
              <button class="primary" type="submit">Отправить</button>
            </form>
          ` : ''}
        </div>
        <div class="thread-list chat-contact-list">
          ${threads.map(thread => {
            const last = messagesForThread(thread.key).slice(-1)[0] || null;
            return `
              <article class="thread-card ${thread.key === selected?.key ? 'active' : ''}">
                <div class="thread-row">
                  ${renderEntityAvatar(thread.entity, thread.label)}
                  <div class="thread-copy">
                    <div class="eyebrow">${esc(thread.type === 'npc' ? 'Диалог с NPC' : 'Личный диалог')}</div>
                    <h3>${esc(thread.label)}</h3>
                    <div class="small-note">${esc(last ? stripHtml(last.body_html || '').slice(0, 82) : (thread.subtitle || 'Без сообщений'))}</div>
                  </div>
                </div>
                <div class="entity-actions"><button class="secondary" type="button" data-action="select-thread" data-thread-key="${esc(thread.key)}">Открыть</button></div>
              </article>
            `;
          }).join('') || '<div class="placeholder">Нет доступных каналов связи.</div>'}
        </div>
      </div>
    `;
  }

  function tokenVisibleToPlayer(token) {
    if (!token) return false;
    if (!token.hidden) return true;
    return token.ownerId === App.session.userId || token.playerId === App.session.userId;
  }

  function boardRectStyle(scene, entity) {
    const left = (Number(entity.x || 0) / Number(scene.width || 1)) * 100;
    const top = (Number(entity.y || 0) / Number(scene.height || 1)) * 100;
    const width = (Number(entity.w || 1) / Number(scene.width || 1)) * 100;
    const height = (Number(entity.h || 1) / Number(scene.height || 1)) * 100;
    return `left:${left}%;top:${top}%;width:${width}%;height:${height}%;transform:rotate(${Number(entity.rotation || 0)}deg);`;
  }

  function renderCombatSceneCard(selected, sceneRuntime, tokens, log, fullscreen = false) {
    const sceneImage = resolveMediaUrl(selected.backgroundImage || '', selected.backgroundImageStoragePath || '');
    const activeSceneId = combatRowActiveSceneId(App.data.combatRuntime);
    const isSyncedScene = !activeSceneId || activeSceneId === selected.id;
    return `
      <div class="combat-stage-shell ${fullscreen ? 'fullscreen' : ''}">
        <div class="combat-stage-head">
          <div>
            <div class="eyebrow">АКТИВНАЯ СЦЕНА</div>
            <div class="section-title">${esc(selected.name)}</div>
            <div class="small-note">Раунд ${Number(sceneRuntime?.round || 1)}${isSyncedScene ? '' : ' · показывается последний локальный снимок этой сцены'}</div>
          </div>
          <div class="combat-head-actions">
            <div class="pill">${isSyncedScene ? 'Синхронизация в реальном времени' : 'Кэш сцены'}</div>
            <button class="ghost-btn mini-icon-btn" type="button" data-action="toggle-combat-fullscreen" title="${fullscreen ? 'Свернуть' : 'Развернуть'}">${fullscreen ? '🗕' : '⤢'}</button>
          </div>
        </div>
        <div class="combat-stage-grid ${fullscreen ? 'fullscreen' : ''}">
          <div class="combat-board-wrap ${fullscreen ? 'fullscreen' : ''}">
            <div class="combat-board-viewport ${fullscreen ? 'fullscreen' : ''}" data-scene-id="${esc(selected.id)}">
              <div class="combat-board" style="--board-cols:${Number(selected.width || 1)};--board-rows:${Number(selected.height || 1)};--board-ratio:${Number(selected.width || 1)} / ${Number(selected.height || 1)};--board-color:${esc(selected.backgroundColor || '#0b1420')}">
                <div class="combat-board-stage" style="${combatStageTransformStyle(selected.id)}">
                  <div class="combat-board-bg ${sceneImage ? 'with-image' : ''}" style="${sceneImage ? `background-image:url('${esc(sceneImage)}');` : ''}"></div>
                  <div class="combat-board-grid"></div>
                  <div class="combat-board-assets">
                    ${(Array.isArray(selected.assets) ? selected.assets : []).map(asset => `
                      <div class="board-asset" style="${boardRectStyle(selected, asset)};opacity:${clamp(Number(asset.opacity ?? 1), 0.1, 1)};z-index:${Number(asset.z || 10)};">
                        ${resolveMediaUrl(asset.image || '', asset.imageStoragePath || '') ? `<img src="${esc(resolveMediaUrl(asset.image || '', asset.imageStoragePath || ''))}" alt="${esc(asset.name || 'asset')}" />` : '<div class="token-glyph">□</div>'}
                      </div>
                    `).join('')}
                  </div>
                  <div class="combat-board-tokens">
                    ${tokens.map(token => `
                      <div class="board-token ${token.ownerId === App.session.userId || token.playerId === App.session.userId ? 'player-owned' : ''}" style="${boardRectStyle(selected, token)};background:${esc(token.color || '#1a2334')};">
                        ${resolveMediaUrl(token.image || '', token.imageStoragePath || '') ? `<img src="${esc(resolveMediaUrl(token.image || '', token.imageStoragePath || ''))}" alt="${esc(token.name || 'token')}" />` : `<div class="token-glyph">${esc(initials(token.name || token.id))}</div>`}
                        <div class="token-label">${esc(token.name)} · ${Number(token.hpCurrent ?? token.hpMax ?? 0)}/${Number(token.hpMax || token.hpCurrent || 0)}</div>
                      </div>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <aside class="combat-log-side ${fullscreen ? 'fullscreen' : ''}">
            <div class="eyebrow">Журнал боя</div>
            <div class="log-list compact">
              ${log.slice(0, fullscreen ? 60 : 16).map(entry => `
                <div class="log-entry ${entry.kind === 'dice' ? 'dice' : ''}">
                  <div class="chat-meta">${formatDate(entry.createdAt || entry.created_at)}${entry.by ? ` · ${esc(entry.by)}` : ''}</div>
                  <div>${esc(entry.text || 'Боевой журнал')}</div>
                </div>
              `).join('') || '<div class="placeholder">Журнал боя пуст.</div>'}
            </div>
          </aside>
        </div>
      </div>
    `;
  }

  function renderCombat() {
    setTopbar('Боевые сцены', 'Fullscreen-поле с pinch/drag камерой и компактным полупрозрачным журналом');
    const root = $('#screen-combat');
    const scenes = App.data.combatScenes || [];
    const activeSceneId = combatRowActiveSceneId(App.data.combatRuntime);
    if (!App.ui.selectedCombatSceneId && (activeSceneId || scenes[0])) App.ui.selectedCombatSceneId = activeSceneId || scenes[0].id;
    const selected = scenes.find(scene => scene.id === App.ui.selectedCombatSceneId) || scenes.find(scene => scene.id === activeSceneId) || scenes[0] || null;
    const sceneRuntime = selected ? getCombatSceneRuntime(selected.id) : null;
    const tokens = Array.isArray(sceneRuntime?.tokens) ? sceneRuntime.tokens.filter(tokenVisibleToPlayer) : [];
    const log = Array.isArray(sceneRuntime?.log) ? [...sceneRuntime.log].sort((a, b) => new Date(b.createdAt || b.created_at || 0) - new Date(a.createdAt || a.created_at || 0)) : [];
    document.body.classList.toggle('combat-modal-open', !!App.ui.combatFullscreen && !!selected);
    root.innerHTML = `
      <div class="combat-scene-list">
        ${scenes.map(scene => `
          <article class="combat-card ${scene.id === selected?.id ? 'active' : ''}">
            <div class="eyebrow">Сцена</div>
            <h3>${esc(scene.name)}</h3>
            <div class="small-note">Поле ${Number(scene.width || 0)} × ${Number(scene.height || 0)} · ${scene.fogEnabled ? 'Туман включён' : 'Без тумана'}</div>
            <div class="entity-actions">
              <button class="secondary" type="button" data-action="select-combat-scene" data-scene-id="${esc(scene.id)}">Открыть</button>
              <button class="ghost-btn mini-icon-btn" type="button" data-action="open-combat-fullscreen" data-scene-id="${esc(scene.id)}" title="Развернуть">⤢</button>
            </div>
          </article>
        `).join('') || '<div class="placeholder">Боевых сцен пока нет.</div>'}
      </div>
      ${selected ? `
        <div class="card" style="padding:16px; margin-top:16px;">
          ${renderCombatSceneCard(selected, sceneRuntime, tokens, log, false)}
        </div>
        ${App.ui.combatFullscreen ? `<div class="combat-fullscreen">${renderCombatSceneCard(selected, sceneRuntime, tokens, log, true)}</div>` : ''}
      ` : ''}
    `;
    requestAnimationFrame(initCombatViewports);
  }

  const ABILITY_LABELS = { strength: 'Сила', dexterity: 'Ловкость', intelligence: 'Интеллект', endurance: 'Выносливость', will: 'Воля', glory: 'Слава' };

  function skillIdArray(value) {
    return Array.from(new Set((Array.isArray(value) ? value : []).map(entry => String(entry?.id || entry || '').trim()).filter(Boolean)));
  }

  function isSpecialization(skill = {}) {
    return String(skill.skillType || skill.type || '').toLowerCase() === 'specialization';
  }

  function visibleSkills() {
    const owned = new Set(currentPlayer()?.skills || []);
    return Array.from(App.data.skills.values()).filter(skill => skill.originOnly178 ? owned.has(skill.id) : owned.has(skill.id) || skill.isBasic === true || visibleForPlayer(skill, App.session?.userId));
  }

  function playerOwnsSkill(player, skill) {
    if (!player || !skill?.id) return false;
    if (isSpecialization(skill)) return Number(player.specializations?.[skill.id] || 0) > 0;
    return skillIdArray(player.skills).includes(String(skill.id));
  }

  function skillDependsOnGloryV58(skill, stack = new Set()) {
    if (!skill) return false;
    if ((Array.isArray(skill.requiredAbilities) ? skill.requiredAbilities : []).some(req => String(req.key || req.ability || '') === 'glory')) return true;
    const id = String(skill.id || '');
    if (id && stack.has(id)) return false;
    if (id) stack.add(id);
    for (const reqId of skillIdArray(skill.requiredSkillIds || skill.requiredSkills)) {
      const reqSkill = App.data.skills.get(reqId);
      if (reqSkill && skillDependsOnGloryV58(reqSkill, stack)) return true;
    }
    return false;
  }

  function skillRequirementReasons(player, skill) {
    const reasons = [];
    if (!player || !skill) return ['Профиль не выбран'];
    if (playerOwnsSkill(player, skill)) return [];
    if (skillDependsOnGloryV58(skill)) return ['Выдаёт ДМ: ветка Славы'];
    const cost = Math.max(0, Number(skill.cost ?? 1));
    if (Number(player.skillPoints || 0) < cost) reasons.push(`Нужно очков: ${cost}`);
    const reqAbilities = Array.isArray(skill.requiredAbilities) ? skill.requiredAbilities : [];
    reqAbilities.forEach(req => {
      const key = String(req.key || '').trim();
      const need = Number(req.value || 0);
      if (key && need > 0 && Number(player.abilities?.[key] || 0) < need) reasons.push(`${ABILITY_LABELS[key] || key} ≥ ${need}`);
    });
    skillIdArray(skill.requiredSkillIds || skill.requiredSkills).forEach(reqId => {
      const reqSkill = App.data.skills.get(reqId);
      if (reqSkill && isSpecialization(reqSkill)) {
        if (Number(player.specializations?.[reqId] || 0) <= 0) reasons.push(reqSkill.name || reqId);
      } else if (!skillIdArray(player.skills).includes(reqId)) reasons.push(reqSkill?.name || reqId);
    });
    return reasons;
  }

  function applySkillSpecializationIncreases(values = {}, skill = {}) {
    const next = { ...(values || {}) };
    skillIdArray(skill.specializationIncreases || skill.increaseSpecializationIds || []).forEach(id => {
      next[id] = Number(next[id] || 0) + 1;
    });
    return next;
  }

  async function upgradeSkill(skillId) {
    const skill = App.data.skills.get(skillId);
    if (!skill) return notify('Навык не найден', 'err');
    const player = currentPlayer();
    if (isGuestSession()) return notify('Гость не может менять профиль', 'warn');
    if(playerOwnsSkill(player,skill))return notify('Навык уже изучен','info');
    const reasons = skillRequirementReasons(player, skill);
    if (reasons.length) return notify(`Требования не выполнены: ${reasons.join(', ')}`, 'warn');
    const cost = Math.max(0, Number(skill.cost ?? 1));
    if (!confirm(`Вы уверены что хотите взять «${skill.name || skill.id}» за ${cost} очк.?`)) return;
    await commitPlayerMutation(next => {
      if(playerOwnsSkill(next,skill))throw new Error('Навык уже изучен');
      const reasons=skillRequirementReasons(next,skill);
      if(reasons.length)throw new Error(reasons.join(', '));
      next.skillPoints = Math.max(0, Number(next.skillPoints || 0) - cost);
      next.skills = skillIdArray(next.skills);
      next.specializations = { ...(next.specializations || {}) };
      if (isSpecialization(skill)) next.specializations[skill.id] = Math.max(1, Number(next.specializations[skill.id] || 0) + 1);
      else if (!next.skills.includes(skill.id)) next.skills.push(skill.id);
      next.specializations = applySkillSpecializationIncreases(next.specializations, skill);
    }, 'Навык обновлён');
  }

  /* Web skill tree — mirrors the desktop app's tidy tree: ability roots on row 0,
     compact skill nodes, solid primary edges only. Node positions come from the
     skill's persisted treePos (committed by the app's АВТО-СОРТИРОВКА) when
     present; otherwise the same tidy-forest layout is computed locally. */
  const ABILITY_MODEL_WEB = [
    { key: 'strength', label: 'Сила', short: 'СИЛ' },
    { key: 'dexterity', label: 'Ловкость', short: 'ЛОВ' },
    { key: 'intelligence', label: 'Интеллект', short: 'ИНТ' },
    { key: 'endurance', label: 'Выносливость', short: 'ВЫН' },
    { key: 'will', label: 'Воля', short: 'ВОЛ' },
    { key: 'glory', label: 'Слава', short: 'СЛА' }
  ];
  const ABILITY_MAX_WEB = 5;
  const TREE_NODE_W = 164, TREE_ABILITY_W = 170, TREE_SKILL_H = 84, TREE_ABILITY_H = 88;
  const TREE_X_GAP = 42, TREE_ROW_GAP = 128, TREE_PAD_X = 34, TREE_PAD_TOP = 18;

  function clampWebSkillZoom(value) {
    return Math.min(2.4, Math.max(0.45, Number(value || 1) || 1));
  }

  function skillTreePosWeb(skill) {
    const raw = skill?.treePos || skill?.layout || skill?.position || skill?.pos;
    const x = Number(raw?.x);
    const y = Number(raw?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) };
  }

  function skillFallbackAbilityWeb(skill) {
    const s = String(skill.category || skill.id || '');
    let h = 0;
    for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return ABILITY_MODEL_WEB[h % 5].key; // never glory as a fallback root
  }

  function buildWebSkillTreeLayout(player) {
    const skills = visibleSkills();
    const byId = new Map(skills.map(s => [String(s.id), s]));
    const parentOf = new Map();
    skills.forEach(skill => {
      const id = String(skill.id);
      let parent = '';
      for (const reqId of skillIdArray(skill.requiredSkillIds || skill.requiredSkills)) {
        if (reqId !== id && byId.has(reqId)) { parent = `skill:${reqId}`; break; }
      }
      if (!parent) {
        const reqAb = (Array.isArray(skill.requiredAbilities) ? skill.requiredAbilities : []).find(req => ABILITY_LABELS[String(req.key || '').trim()]);
        parent = `ability:${reqAb ? String(reqAb.key).trim() : skillFallbackAbilityWeb(skill)}`;
      }
      parentOf.set(id, parent);
    });
    // break dependency cycles: reroute to a fallback ability root
    skills.forEach(skill => {
      const id = String(skill.id);
      const seen = new Set([id]);
      let cursor = parentOf.get(id);
      while (cursor && cursor.startsWith('skill:')) {
        const pid = cursor.slice(6);
        if (seen.has(pid)) { parentOf.set(id, `ability:${skillFallbackAbilityWeb(skill)}`); break; }
        seen.add(pid);
        cursor = parentOf.get(pid);
      }
    });
    const rowMemo = new Map();
    const rowOf = id => {
      if (rowMemo.has(id)) return rowMemo.get(id);
      rowMemo.set(id, 1);
      const parent = parentOf.get(id) || '';
      const row = parent.startsWith('skill:') ? rowOf(parent.slice(6)) + 1 : 1;
      rowMemo.set(id, row);
      return row;
    };
    const children = new Map();
    skills.forEach(skill => {
      const parent = parentOf.get(String(skill.id));
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(`skill:${skill.id}`);
    });
    for (const list of children.values()) {
      list.sort((a, b) => {
        const as = byId.get(a.slice(6)) || {}, bs = byId.get(b.slice(6)) || {};
        return String(as.category || '').localeCompare(String(bs.category || ''), 'ru')
          || String(as.name || '').localeCompare(String(bs.name || ''), 'ru')
          || String(as.id || '').localeCompare(String(bs.id || ''), 'ru');
      });
    }
    const col = new Map();
    let nextCol = 0;
    const assignCols = (nodeId, stack = new Set()) => {
      if (col.has(nodeId)) return col.get(nodeId);
      if (stack.has(nodeId)) { const c = nextCol; nextCol += 1; col.set(nodeId, c); return c; }
      stack.add(nodeId);
      const kids = children.get(nodeId) || [];
      let c;
      if (!kids.length) { c = nextCol; nextCol += 1; }
      else {
        const kidCols = kids.map(kid => assignCols(kid, stack));
        c = (kidCols[0] + kidCols[kidCols.length - 1]) / 2;
      }
      stack.delete(nodeId);
      col.set(nodeId, c);
      return c;
    };
    ABILITY_MODEL_WEB.forEach(item => { assignCols(`ability:${item.key}`); nextCol += 1; });
    skills.forEach(skill => { const nodeId = `skill:${skill.id}`; if (!col.has(nodeId)) assignCols(nodeId); });
    const positions = new Map();
    const COL_STEP = TREE_NODE_W + TREE_X_GAP;
    col.forEach((c, nodeId) => {
      const ability = nodeId.startsWith('ability:');
      const w = ability ? TREE_ABILITY_W : TREE_NODE_W;
      const h = ability ? TREE_ABILITY_H : TREE_SKILL_H;
      const row = ability ? 0 : rowOf(nodeId.slice(6));
      positions.set(nodeId, { x: Math.round(TREE_PAD_X + c * COL_STEP + TREE_NODE_W / 2 - w / 2), y: TREE_PAD_TOP + row * TREE_ROW_GAP, w, h });
    });
    // persisted positions from the desktop app win and are immutable here:
    // the web must show exactly the layout the GM set in the app
    skills.forEach(skill => {
      const manual = skillTreePosWeb(skill);
      if (!manual) return;
      const nodeId = `skill:${skill.id}`;
      const current = positions.get(nodeId) || { w: TREE_NODE_W, h: TREE_SKILL_H };
      positions.set(nodeId, { ...current, x: manual.x, y: manual.y, manual: true });
    });
    // De-overlap sweep: locally computed fallback positions can collide with the
    // desktop treePos layout. Only auto-positioned nodes are moved — nodes with
    // app-set positions never shift.
    {
      const nodes = Array.from(positions.entries()).filter(([id]) => id.startsWith('skill:')).map(([, p]) => p);
      for (let pass = 0; pass < 6; pass += 1) {
        nodes.sort((a, b) => a.x - b.x || a.y - b.y);
        let moved = false;
        for (let i = 0; i < nodes.length; i += 1) {
          for (let j = i + 1; j < nodes.length; j += 1) {
            const a = nodes[i], b = nodes[j];
            const overY = b.y < a.y + a.h - 6 && a.y < b.y + b.h - 6;
            const overX = b.x < a.x + a.w + 10 && a.x < b.x + b.w + 10;
            if (!overY || !overX) continue;
            if (!b.manual) { b.x = a.x + a.w + 14; moved = true; }
            else if (!a.manual) { a.x = b.x + b.w + 14; moved = true; }
            // both manual: GM's layout is preserved as-is
          }
        }
        if (!moved) break;
      }
    }
    // centre ability headers over their actual branch
    ABILITY_MODEL_WEB.forEach(item => {
      const abilityId = `ability:${item.key}`;
      const centers = (children.get(abilityId) || []).map(kid => { const p = positions.get(kid); return p ? p.x + p.w / 2 : null; }).filter(v => v != null);
      if (!centers.length) return;
      const mid = (Math.min(...centers) + Math.max(...centers)) / 2;
      const current = positions.get(abilityId);
      if (current) positions.set(abilityId, { ...current, x: Math.round(mid - current.w / 2) });
    });
    // Ability headers must never overlap each other: branches laid out with the
    // desktop treePos can interleave horizontally, so two headers may re-centre
    // onto almost the same x. Sweep row 0 left-to-right enforcing a minimum gap.
    {
      const heads = ABILITY_MODEL_WEB.map(item => positions.get(`ability:${item.key}`)).filter(Boolean).sort((a, b) => a.x - b.x);
      for (let i = 1; i < heads.length; i += 1) {
        const prev = heads[i - 1];
        const head = heads[i];
        if (head.x < prev.x + prev.w + 24) head.x = prev.x + prev.w + 24;
      }
    }
    const edges = skills.map(skill => ({ from: parentOf.get(String(skill.id)), to: `skill:${skill.id}` }));
    const all = Array.from(positions.values());
    const canvasW = Math.max(920, ...all.map(p => p.x + p.w)) + TREE_PAD_X;
    const canvasH = Math.max(420, ...all.map(p => p.y + p.h)) + 60;
    return { skills, positions, edges, canvasW, canvasH };
  }

  function webSkillNodeMarkup(player, skill, layout) {
    const pos = layout.positions.get(`skill:${skill.id}`);
    if (!pos) return '';
    const owned = playerOwnsSkill(player, skill);
    const reasons = owned ? [] : skillRequirementReasons(player, skill);
    const state = owned ? 'owned' : reasons.length ? 'locked' : 'available';
    const spec = isSpecialization(skill);
    const specValue = spec ? Number(player.specializations?.[skill.id] || 0) : 0;
    const image = mediaFromEntity(skill);
    const thumb = image ? `<span class="web-skill-thumb"><img src="${esc(image)}" alt="" /></span>` : `<span class="web-skill-thumb">${esc(initials(skill.name || skill.id))}</span>`;
    const action = !owned && !reasons.length && !isGuestSession()
      ? `<button class="web-skill-learn" type="button" data-action="upgrade-skill" data-skill-id="${esc(skill.id)}">ПРОКАЧАТЬ</button>`
      : `<span class="web-skill-state">${owned ? (spec ? `УР. ${specValue}` : 'ИЗУЧЕНО') : 'ЗАКРЫТО'}</span>`;
    return `<div class="web-skill-node ${state} ${spec ? 'spec' : ''}" data-skill-node="${esc(skill.id)}" style="left:${pos.x}px;top:${pos.y}px;width:${pos.w}px;">
      ${thumb}
      <span class="web-skill-main"><b>${esc(skill.name || skill.id)}</b>${spec ? '<i>специализация</i>' : ''}${action}</span>
    </div>`;
  }

  function webAbilityNodeMarkup(player, item, layout) {
    const pos = layout.positions.get(`ability:${item.key}`);
    if (!pos) return '';
    const value = Number(player.abilities?.[item.key] || 0);
    const points = Number(player.skillPoints || 0);
    const isGlory = item.key === 'glory';
    const canRaise = !isGlory && value < ABILITY_MAX_WEB && points > 0 && !isGuestSession();
    const button = canRaise
      ? `<button class="web-skill-learn" type="button" data-action="upgrade-ability" data-ability-key="${esc(item.key)}">+1</button>`
      : `<span class="web-skill-state">${isGlory ? 'ДМ' : value >= ABILITY_MAX_WEB ? 'МАКС' : 'НЕТ ОЧКОВ'}</span>`;
    return `<div class="web-skill-node web-ability-node" style="left:${pos.x}px;top:${pos.y}px;width:${pos.w}px;">
      <span class="web-skill-thumb ability">${esc(item.short)}</span>
      <span class="web-skill-main"><b>${esc(item.label)}</b><i>${value} / ${ABILITY_MAX_WEB}</i>${button}</span>
    </div>`;
  }

  function renderWebSkillTree(player) {
    const layout = buildWebSkillTreeLayout(player);
    const zoom = clampWebSkillZoom(App.ui.skillZoom);
    const edges = layout.edges.map(edge => {
      const from = layout.positions.get(edge.from);
      const to = layout.positions.get(edge.to);
      if (!from || !to) return '';
      const kind = String(edge.from || '').startsWith('ability:') ? 'ability' : 'primary';
      return `<line class="web-skill-edge ${kind}" x1="${(from.x + from.w / 2).toFixed(1)}" y1="${(from.y + from.h).toFixed(1)}" x2="${(to.x + to.w / 2).toFixed(1)}" y2="${to.y.toFixed(1)}" />`;
    }).join('');
    return `<div class="web-skill-toolbar">
        <div class="pill">Очки улучшения: ${Number(player.skillPoints || 0)}</div>
        <div class="web-skill-zoom">
          <button class="ghost-btn mini-btn" type="button" data-action="skill-zoom" data-zoom="out">−</button>
          <span class="pill">${Math.round(zoom * 100)}%</span>
          <button class="ghost-btn mini-btn" type="button" data-action="skill-zoom" data-zoom="in">＋</button>
          <button class="ghost-btn mini-btn" type="button" data-action="skill-zoom" data-zoom="reset">100%</button>
        </div>
      </div>
      <div class="web-skill-tree-scroll">
        <div class="web-skill-tree-canvas" style="width:${Math.round(layout.canvasW * zoom)}px;height:${Math.round(layout.canvasH * zoom)}px;">
          <div class="web-skill-tree-inner" style="width:${layout.canvasW}px;height:${layout.canvasH}px;transform:scale(${zoom.toFixed(3)});">
            <svg class="web-skill-lines" width="${layout.canvasW}" height="${layout.canvasH}" viewBox="0 0 ${layout.canvasW} ${layout.canvasH}" aria-hidden="true">${edges}</svg>
            ${ABILITY_MODEL_WEB.map(item => webAbilityNodeMarkup(player, item, layout)).join('')}
            ${layout.skills.map(skill => webSkillNodeMarkup(player, skill, layout)).join('')}
          </div>
        </div>
      </div>`;
  }

  function hideWebSkillTipEl() {
    document.getElementById('web-skill-tip')?.remove();
  }

  function showWebSkillTip(node, skillId) {
    hideWebSkillTipEl();
    const skill = App.data.skills.get(skillId);
    const player = currentPlayer();
    if (!skill || !player) return;
    const owned = playerOwnsSkill(player, skill);
    const reasons = owned ? [] : skillRequirementReasons(player, skill);
    const spec = isSpecialization(skill);
    const specValue = spec ? Number(player.specializations?.[skill.id] || 0) : 0;
    const tip = document.createElement('div');
    tip.id = 'web-skill-tip';
    tip.className = 'web-skill-tip';
    tip.innerHTML = `
      <div class="web-skill-tip-head"><b>${esc(skill.name || skill.id)}</b><span>${spec ? `Специализация${specValue ? ` · ур. ${specValue}` : ''}` : 'Навык'}</span></div>
      ${skill.category ? `<div class="web-skill-tip-cat">${esc(skill.category)}</div>` : ''}
      ${skill.description ? `<div class="web-skill-tip-desc">${window.GRPGSkillCatalogV176?window.GRPGSkillCatalogV176.rich(skill.description):esc(skill.description)}</div>` : '<div class="web-skill-tip-desc muted">Описание не задано.</div>'}
      <div class="web-skill-tip-meta">
        <span class="pill">Стоимость: ${Number(skill.cost || 1)}</span>
        ${owned ? '<span class="pill ok">Изучено</span>' : reasons.length ? `<span class="pill warn">Требуется: ${esc(reasons.join(', '))}</span>` : '<span class="pill ok">Доступно</span>'}
      </div>`;
    document.body.appendChild(tip);
    const rect = node.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(10, Math.min(left, window.innerWidth - tipRect.width - 10));
    let top = rect.bottom + 10;
    if (top + tipRect.height > window.innerHeight - 10) top = rect.top - tipRect.height - 10;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(Math.max(10, top))}px`;
  }

  function bindWebSkillTreeInteractions(root) {
    const scroll = root.querySelector('.web-skill-tree-scroll');
    if (!scroll) return;
    // restore the view the player had before the re-render (realtime refreshes
    // were resetting the tree to the top-left corner)
    if (App.ui.skillScroll) {
      scroll.scrollLeft = Number(App.ui.skillScroll.left || 0);
      scroll.scrollTop = Number(App.ui.skillScroll.top || 0);
    }
    scroll.addEventListener('scroll', () => {
      App.ui.skillScroll = { left: scroll.scrollLeft, top: scroll.scrollTop };
      hideWebSkillTipEl();
    }, { passive: true });
    // drag-to-pan with the mouse (touch keeps native scrolling)
    let pan = null;
    scroll.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.pointerType !== 'mouse') return;
      if (event.target.closest('button')) return;
      pan = { x: event.clientX, y: event.clientY, left: scroll.scrollLeft, top: scroll.scrollTop, moved: false };
      try { scroll.setPointerCapture(event.pointerId); } catch {}
    });
    scroll.addEventListener('pointermove', event => {
      if (!pan) return;
      const dx = event.clientX - pan.x;
      const dy = event.clientY - pan.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) { pan.moved = true; scroll.classList.add('is-panning'); hideWebSkillTipEl(); }
      scroll.scrollLeft = pan.left - dx;
      scroll.scrollTop = pan.top - dy;
    });
    const endPan = event => {
      if (!pan) return;
      try { scroll.releasePointerCapture(event.pointerId); } catch {}
      pan = null;
      scroll.classList.remove('is-panning');
    };
    scroll.addEventListener('pointerup', endPan);
    scroll.addEventListener('pointercancel', endPan);
    // rich hover tooltip with the skill description
    scroll.addEventListener('mouseover', event => {
      const node = event.target.closest('[data-skill-node]');
      if (!node || pan) return;
      showWebSkillTip(node, node.dataset.skillNode);
    });
    scroll.addEventListener('mouseout', event => {
      const node = event.target.closest('[data-skill-node]');
      if (node && !node.contains(event.relatedTarget)) hideWebSkillTipEl();
    });
  }

  async function upgradeAbility(abilityKey) {
    if(!ABILITY_LABELS[abilityKey]||isGuestSession())return;
    if(abilityKey==='glory')return notify('Славу выдаёт ДМ','warn');
    const current=currentPlayer();if(!current)return;
    const level=Math.floor(Number((current.abilityBase||current.abilities||{})[abilityKey]||0))+1;
    if(level>5)return notify('Характеристика уже на максимуме 5','info');
    if(Number(current.skillPoints||0)<level)return notify('Для уровня '+level+' требуется '+level+' очк. улучшения','warn');
    if(!confirm('Улучшить «'+ABILITY_LABELS[abilityKey]+'» до '+level+' за '+level+' очк. улучшения?'))return;
    await commitPlayerMutation(next=>{
      const base={...(next.abilityBase||next.abilities||{})};
      const target=Math.floor(Number(base[abilityKey]||0))+1;
      if(target!==level||target>5||Number(next.skillPoints||0)<target)throw new Error('Профиль изменился. Проверьте доступные очки.');
      next.baseStats={...(next.baseStats||{}),hpBase:derivedPlayerWeb118(next).hpBase};
      base[abilityKey]=target;next.abilityBase=base;next.abilities={...base};
      next.skillPoints=Number(next.skillPoints||0)-target;
      Object.assign(next,normalizeInventoryPlayerWebV1067(next));
    },'Характеристика улучшена');
  }

  function reputationRows(player) {
    const currentRows = Array.isArray(player?.social?.reputation) ? player.social.reputation : [];
    const legacy = Array.isArray(player?.social?.orgs) ? player.social.orgs : [];
    const byId = new Map();
    currentRows.forEach(row => { if (row?.orgId || row?.id) byId.set(String(row.orgId || row.id), row); });
    legacy.forEach(row => { if (row?.orgId || row?.id) byId.set(String(row.orgId || row.id), row); });
    return Array.from(App.data.factions.values()).filter(faction => visibleForPlayer(faction, App.session?.userId)).map(faction => {
      const row = byId.get(String(faction.id)) || {};
      return { faction, value: Number(row.value ?? row.score ?? row.reputation ?? 0), label: row.label || row.status || '' };
    });
  }

  function renderMobileReputation(player) {
    const rows = reputationRows(player);
    if (!rows.length) return '';
    return `<div class="section-head" style="margin-top:18px"><div class="section-title">Репутация</div></div><div class="card-list reputation-mobile-list">${rows.map(({ faction, value, label }) => `<article class="entity-card">
      ${renderEntityThumb(faction)}<div class="eyebrow">${esc(faction.type || 'Организация')}</div><h3>${esc(faction.name || faction.id)}</h3><div class="small-note">${esc(faction.description || faction.influence || '')}</div><div class="pill-row" style="margin-top:10px"><div class="pill">Репутация: ${value}</div>${label ? `<div class="pill">${esc(label)}</div>` : ''}</div>
    </article>`).join('')}</div>`;
  }

  function aberrationOverridesWeb264(){
    return App.data.world?.campaigns?.ABERRATION_SETTINGS?.[App.config.campaignId]?.variants||{};
  }

  function profileItemDetailMarkupV1060(item, meta = {}) {
    if (!item) return '<div class="placeholder">Предмет не найден.</div>';
    const owned=currentPlayer()?.inventory?.find(row=>row.itemId===item.id);
    const instance=owned?.instancesV215?.find(copy=>copy.id===meta.copyId);
    const req = item.requirements && typeof item.requirements === 'object' ? item.requirements : {};
    const reqText = Object.entries(req).filter(([, value]) => value !== '' && value != null).map(([key, value]) => `${key.toUpperCase()}: ${value}`).join(' · ');
    return `
      <div class="profile-item-modal-card-v1060">
        <button class="profile-item-modal-close-v1060" type="button" data-action="profile-item-close" aria-label="Закрыть">×</button>
        ${renderEntityThumb(item, 'hero')}
        <div class="eyebrow">${esc(meta.label || item.type || item.category || 'Снаряжение')}</div>
        <h2>${esc(item.name || item.id)}</h2>
        <div class="small-note">${esc(item.rarity || '')}</div>
        <div class="divider"></div>
        <div class="article-body">${window.GRPGItemFactsV141.description(item)}</div>
        ${window.GRPGAberrationPresentation?.copyMarkup(instance,aberrationOverridesWeb264())||''}
        ${reqText ? `<div class="small-note"><b>Требования:</b> ${esc(reqText)}</div>` : ''}
        ${renderRelatedSectionWebV1100('article', item.relatedArticleIds, 'Связанные статьи')}
        ${meta.registrationEquipment ? `<div class="registration-equipment-modal-actions-v1072"><button class="primary" type="button" data-registration-equipment-select-v1072 data-item-id="${esc(item.id)}">${meta.selected ? 'УБРАТЬ ИЗ ВЫБРАННОГО' : 'ВЫБРАТЬ'}</button></div>` : ''}
      </div>`;
  }

  function closeProfileItemModalV1060() {
    App.ui.profileItemModal = null;
    document.getElementById('profile-item-modal-v1060')?.remove();
    document.body.classList.remove('profile-item-modal-open-v1060');
  }

  function openProfileItemModalV1060(itemId, meta = {}) {
    const item = App.data.items.get(String(itemId || ''));
    if (!item) return notify('Предмет не найден', 'warn');
    closeProfileItemModalV1060();
    App.ui.profileItemModal = { itemId: item.id, ...meta };
    const modal = document.createElement('div');
    modal.id = 'profile-item-modal-v1060';
    modal.className = 'profile-item-modal-v1060';
    modal.dataset.action = 'profile-item-close';
    modal.innerHTML = `<div class="profile-item-modal-shell-v1060" data-profile-item-modal-shell>${profileItemDetailMarkupV1060(item, meta)}</div>`;
    document.body.appendChild(modal);
    document.body.classList.add('profile-item-modal-open-v1060');
  }

  function renderProfileCompactItemCardV1060(item, meta = {}) {
    return `
      <article class="entity-card profile-item-card-v1060" data-action="profile-item" data-item-id="${esc(item.id)}" data-item-label="${esc(meta.label || '')}" data-item-qty="${Number(meta.qty || 0)}" tabindex="0" role="button">
        ${renderEntityThumb(item)}
        <div class="profile-item-card-copy-v1060">
          <div class="eyebrow">${esc(meta.label || item.type || item.category || 'Предмет')}</div>
          <h3>${esc(item.name || item.id)}</h3>
          ${meta.qty ? `<div class="pill">×${Number(meta.qty)}</div>` : ''}
        </div>
      </article>`;
  }

  function renderProfile() {
    const root = $('#screen-profile');
    const player = currentPlayer();
    const planet = currentPlanet();
    const row = App.data.playerRows.get(player?.id || '');
    if (!player) {
      setTopbar('Профиль', '');
      root.innerHTML = '<div class="placeholder">Профиль не выбран.</div>';
      return;
    }
    const profileTab = App.ui.profileTab === 'skills' ? 'skills' : 'main';
    const tabsRow = `<div class="segmented profile-tabs-web era-article-top-v1060">
      <button class="chip-btn ${profileTab === 'main' ? 'active' : ''}" type="button" data-action="profile-tab" data-tab="main">Профиль</button>
      <button class="chip-btn ${profileTab === 'skills' ? 'active' : ''}" type="button" data-action="profile-tab" data-tab="skills">Навыки · ${Number(player.skillPoints || 0)} очк.</button>
    </div>`;
    if (profileTab === 'skills') {
      if(window.GRPGSkillCatalogV176){
        const oldMap185=root.querySelector('[data-skill-catalog176]');if(oldMap185?.__radial177&&oldMap185.dataset.radialIdentity185==='web:'+(App.session?.campaignId||App.config?.campaignId||'main')+':'+player.id){oldMap185.__radial177.refresh();return;}
        setTopbar('Навыки','Радиальное дерево навыков');hideWebSkillTipEl();root.innerHTML=`${tabsRow}<div data-skill-catalog176></div>`;
        window.GRPGSkillCatalogV176.mount(root.querySelector('[data-skill-catalog176]'),{
          groups:()=>App.data.skillGroups185||{},source:s=>{if(s.isBasic)return 'Базовый';if(s.originSource178)return s.originSource178.name;const p=currentPlayer();return [...Object.values(App.data.socialOrigins instanceof Map?Object.fromEntries(App.data.socialOrigins):App.data.socialOrigins||{}),...Object.values(App.data.geographicOrigins instanceof Map?Object.fromEntries(App.data.geographicOrigins):App.data.geographicOrigins||{})].filter(o=>[p.socialOriginId,p.geographicOriginId].includes(o.id)&&(o.grantedSkillIds||[]).includes(s.id)).map(o=>o.name).join(', ');},
          key:'web:'+(App.session?.campaignId||App.config?.campaignId||'main')+':'+player.id,user:()=>currentPlayer(),skills:()=>visibleSkills(),readonly:()=>isGuestSession(),
          status:skill=>{const p=currentPlayer(),owned=playerOwnsSkill(p,skill),reasons=skillRequirementReasons(p,skill),gm=skillDependsOnGloryV58(skill);return {owned,available:!owned&&!reasons.length&&!isGuestSession(),gm,pointsOnly:reasons.length===1&&Number(p.skillPoints||0)<Number(skill.cost??1),reasons:isGuestSession()?['Гость не может менять профиль']:reasons};},
          learn:upgradeSkill,upgrade:upgradeAbility,
          thumb:skill=>renderEntityThumb(skill),error:message=>notify(message,'err')
        });return;
      }
      setTopbar('Навыки', 'Древо навыков и характеристик — как в настольном интерфейсе');
      hideWebSkillTipEl();
      root.innerHTML = `${tabsRow}${renderWebSkillTree(player)}`;
      bindWebSkillTreeInteractions(root);
      return;
    }
    hideWebSkillTipEl();
    setTopbar('Профиль', '');
    const profileMaxHpV214=derivedPlayerWeb118(player).maxHp;
    const stats = {...(player.stats||{}),hpMax:profileMaxHpV214,hpCurrent:Math.min(profileMaxHpV214,Math.max(0,Number(player.stats?.hpCurrent??profileMaxHpV214)))};
    const inventory = Array.isArray(player.inventory) ? player.inventory : [];
    const equipmentSlots = player.equipmentSlots || {};
    const equippedCards = Object.entries(equipmentSlots).filter(([, itemId]) => itemId).map(([slot, itemId]) => ({ slot, item: App.data.items.get(itemId) || { id: itemId, name: itemId, desc: '' } }));
    root.innerHTML = `
      ${tabsRow}
      <div class="profile-card" style="padding:16px;">
        <div class="profile-hero">
          ${renderAvatar(player)}
          <div>
            <div class="eyebrow">ПРОФИЛЬ ПЕРСОНАЖА</div>
            <h3>${esc(player.displayName || player.id)}</h3>
            <div class="small-note">${esc(player.rank || player.role || 'Игрок')} · версия строки ${Number(row?.version || 0)}</div>
          </div>
        </div>
        <div class="profile-toolbar">
          <button class="ghost-btn mini-btn" type="button" data-action="profile-refresh">Обновить</button>
          <button class="ghost-btn mini-btn" type="button" data-action="profile-logout">Выйти из профиля</button>
          ${RUNTIME.cloudOnly ? '<button class="ghost-btn mini-btn danger" type="button" data-action="profile-forget-device">Забыть устройство</button>' : ''}
        </div>
        <div class="stat-grid">
          <div class="stat"><div class="data-label">ЗДОРОВЬЕ</div><div class="data-value">${Number(stats.hpCurrent || 0)} / ${Number(stats.hpMax || 0)}</div></div>
          <div class="stat"><div class="data-label">ЩИТ</div><div class="data-value">${Number(stats.shieldCurrent || 0)} / ${Number(stats.shieldMax || 0)}</div></div>
          <div class="stat"><div class="data-label">ЭНЕРГИЯ</div><div class="data-value">${Number(stats.energyCurrent || 0)} / ${Number(stats.energyMax || 0)}</div></div>
          <div class="stat"><div class="data-label">КРЕДИТЫ</div><div class="data-value">${formatCredits(player.credits || 0)}</div></div>
        </div>
        <div class="divider"></div>
        <div class="info-grid">
          <div class="info-card"><div class="k">Текущая планета</div><div class="v">${esc(planet?.name || 'Не задана')}</div></div>
          <div class="info-card"><div class="k">Последнее обновление</div><div class="v">${esc(row?.updated_at ? formatDate(row.updated_at) : 'Локальная копия')}</div></div>
          <div class="info-card"><div class="k">Роль</div><div class="v">${esc(player.rank || player.role || 'Игрок')}</div></div>
          <div class="info-card"><div class="k">Локация</div><div class="v">${esc(currentSystem()?.name || 'Система не задана')}</div></div>
        </div>
        ${(player.lore || player.notes) ? `<div class="divider"></div><section class="profile-lore-rich-v1103"><div class="section-head era-article-top-v1060"><div><div class="eyebrow">ИСТОРИЯ ПЕРСОНАЖА</div><div class="section-title">Лор персонажа</div></div></div>${player.lore ? `<div class="article-body profile-lore-body-v1103">${normalizeProfileLoreHtmlV1103(player.lore)}</div>` : '<div class="placeholder">Лор персонажа пока не заполнен.</div>'}${player.notes ? `<div class="profile-notes-v1103"><div class="k">Личные заметки</div><p>${esc(player.notes)}</p></div>` : ''}</section>` : ''}
        <div class="divider"></div><div class="section-head era-article-top-v1060"><div class="section-title">Личность</div></div><div class="personality-profile-grid-v1066"><div class="info-card"><div class="k">Черта характера</div><div class="v">${esc(player.personalityTrait || 'Не указана')}</div></div><div class="info-card"><div class="k">Идеал</div><div class="v">${esc(player.ideal || 'Не указан')}</div></div><div class="info-card"><div class="k">Слабость</div><div class="v">${esc(player.weakness || 'Не указана')}</div></div></div>
      </div>
      <div class="section-head era-article-top-v1060" style="margin-top:18px"><div class="section-title">Текущее снаряжение</div></div>
      <div class="inventory-list profile-item-grid-v1060">
        ${equippedCards.map(({ slot, item }) => renderProfileCompactItemCardV1060(item, { label: equipmentLabel(slot) })).join('') || '<div class="placeholder">Снаряжение не задано.</div>'}
      </div>
      <div class="section-head era-article-top-v1060" style="margin-top:18px"><div class="section-title">Инвентарь</div></div>
      <div class="inventory-list profile-item-grid-v1060">
        ${inventory.map(entry => {
          const item = App.data.items.get(entry.itemId) || { id: entry.itemId, name: entry.itemId, desc: '' };
          return renderProfileCompactItemCardV1060(item, { label: normalizedItemTypeV1052(item)==='stock'?'Акции':(item.type||item.category||'Предмет'), qty: Number(entry.qty || 0) });
        }).join('') || '<div class="placeholder">Инвентарь пуст.</div>'}
      </div>
      ${(Array.isArray(player.implants) && player.implants.length) ? `
        <div class="section-head era-article-top-v1060" style="margin-top:18px"><div class="section-title">Импланты</div></div>
        <div class="card-list">
          ${player.implants.map(implant => `<article class="entity-card"><div class="eyebrow">Имплант</div><h3>${esc(implant.name || 'Имплант')}</h3><div class="small-note">${window.GRPGItemFactsV141.description(implant,'')}</div></article>`).join('')}
        </div>
      ` : ''}
      ${(player.abilities && Object.keys(player.abilities).length) ? `
        <div class="section-head era-article-top-v1060" style="margin-top:18px"><div class="section-title">Характеристики</div></div>
        <div class="stat-grid">
          ${Object.entries(player.abilities).map(([key, value]) => `<div class="stat"><div class="data-label">${esc(ABILITY_LABELS[key] || key)}</div><div class="data-value">${esc(value)}</div></div>`).join('')}
        </div>
      ` : ''}
      ${(player.specializations && Object.keys(player.specializations).length) ? `
        <div class="section-head era-article-top-v1060" style="margin-top:18px"><div class="section-title">Специализации</div></div>
        <div class="stat-grid spec-grid-mobile">
          ${Object.entries(player.specializations).filter(([, value]) => Number(value || 0) > 0).map(([key, value]) => `<div class="stat"><div class="data-label">${esc(App.data.skills.get(key)?.name || key)}</div><div class="data-value">${Number(value || 0)}</div></div>`).join('')}
        </div>
      ` : ''}
      ${renderMobileReputation(player)}
      ${renderRelatedSectionWebV1100('npc', player.social?.npcIds, 'Связанные NPC')}
      ${renderRelatedSectionWebV1100('article', player.relatedArticleIds, 'Связанные статьи')}
    `;
  }

  function formatTaskReward(value) {
    const reward = String(value ?? '').trim();
    const amount = reward.replace(/\s*(?:cr|₹|кредит(?:а|ов)?)$/i, '');
    // World Config also accepts text, such as an item or access reward.
    const number = amount.match(/^([+-]?)(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,](\d{1,2}))?$/);
    if (!number) return reward;
    const [, sign, integer, fraction] = number;
    const digits = integer.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${sign}${grouped}${fraction ? `,${fraction}` : ''} CR`;
  }

  function renderTaskTile(task) {
    const destination = visibleTaskPlanet(task.destinationPlanetId);
    const image = mediaFromEntity(task);
    const reward = formatTaskReward(task.reward);
    return `<button class="task-tile ${window.GRPGTaskMetaV334?.className(task)||''}" type="button" aria-haspopup="dialog" data-action="open-task-reader" data-task-id="${esc(task.id)}">
      <span class="task-tile-image" aria-hidden="true">${image ? `<img src="${esc(image)}" alt="" loading="lazy" />` : '◫'}</span>
      <span class="task-tile-copy">
        <span class="task-tile-head">
          <strong class="section-title">${esc(task.title || task.name || 'Без названия')}</strong>
          <span class="task-tile-arrow" aria-hidden="true">›</span>
        </span>
        ${window.GRPGTaskMetaV334?.badges(task)||''}
        ${task.subtitle ? `<span class="task-tile-subtitle">${esc(task.subtitle)}</span>` : ''}
        ${reward || destination ? `<span class="task-tile-meta">
          ${reward ? `<span>Награда · <b>${esc(reward)}</b></span>` : ''}
          ${destination ? `<span>Планета · <b>${esc(destination.name || destination.id)}</b></span>` : ''}
        </span>` : ''}
      </span>
    </button>`;
  }

  function renderTaskDetails(task) {
    const image = mediaFromEntity(task);
    const destination = visibleTaskPlanet(task.destinationPlanetId);
    const reward = formatTaskReward(task.reward);
    const intro = [
      task.subtitle ? `<p class="topbar-sub">${esc(task.subtitle)}</p>` : '',
      task.summary ? `<p class="task-reader-summary">${esc(task.summary)}</p>` : '',
      reward ? `<p class="task-reader-reward"><span>Награда</span><b>${esc(reward)}</b></p>` : ''
    ].join('');
    return `<article class="task-reader-sheet">
      ${image ? `<img class="task-reader-image" src="${esc(image)}" alt="" />` : ''}
      <div class="task-reader-body">
        ${window.GRPGTaskMetaV334?.details(task)||''}
        ${intro ? `<div class="task-reader-intro">${intro}</div>` : ''}
        ${task.body ? `<div class="article-body task-reader-description">${normalizeRichHtml(task.body, { interactive: true })}</div>` : ''}
        ${destination ? renderRelatedSectionWebV1100('planet', [destination.id], 'Планета назначения') : ''}
        ${renderRelatedSectionWebV1100('article', task.relatedArticleIds, 'Материалы по заданию')}
      </div>
    </article>`;
  }

  let taskReaderMarkup = '';
  function openTaskReader(taskId) {
    const reader = $('#task-reader');
    const task = App.data.tasksList.find(entry => entry.id === taskId);
    if (!visibleForPlayer(task, App.session?.userId)) {
      if (reader.open) reader.close();
      return;
    }
    reader.dataset.taskId = taskId;
    reader.querySelector('#task-reader-title').textContent = task.title || task.name || 'Задание';
    const content = reader.querySelector('.task-reader-content');
    const markup = renderTaskDetails(task);
    if (taskReaderMarkup !== markup) {
      content.innerHTML = markup;
      taskReaderMarkup = markup;
    }
    if (!reader.open) {
      reader.showModal();
      content.scrollTop = 0;
    }
  }

  let taskBoardMarkup = '';
  function renderTasks() {
    setTopbar('Задания', 'Не принятые, активные и завершённые');
    const visible = App.data.tasksList.filter(task => visibleForPlayer(task, App.session?.userId));
    const columns = [
      { status: 'open', label: 'Не принятые' },
      { status: 'active', label: 'Активные' },
      { status: 'completed', label: 'Завершённые' }
    ];
    const markup = `<div class="web-task-board">${columns.map(({ status, label }) => {
      const tasks = visible.filter(task => (task.status || 'open') === status);
      return `<section class="web-task-column" data-task-status="${status}" aria-labelledby="task-column-${status}">
        <header class="task-column-head">
          <h2 id="task-column-${status}" class="section-title">${label}</h2>
          <span class="task-column-count" aria-label="Заданий: ${tasks.length}">${tasks.length}</span>
        </header>
        <div class="task-column-list">${tasks.map(renderTaskTile).join('') || '<p class="task-column-empty">Нет заданий</p>'}</div>
      </section>`;
    }).join('')}</div>`;
    if (taskBoardMarkup !== markup) {
      $('#screen-tasks').innerHTML = markup;
      taskBoardMarkup = markup;
    }
    const reader = $('#task-reader');
    if (reader.open) openTaskReader(reader.dataset.taskId);
  }

  function renderGalaGram() {
    const isMessages = App.ui.screen === 'chat';
    setTopbar('GalaGram', isMessages ? 'Переписки кампании' : 'Лента кампании');
    const player = currentPlayer();
    const name = player?.displayName || player?.shortName || 'Гость';
    $('#social-identity').innerHTML = `${renderEntityAvatar(player || {}, name, 'sm')}<div><b>${esc(name)}</b><small>GalaGram</small></div>`;
    $$('.social-nav [data-section]').forEach(button => {
      if (button.dataset.section === App.ui.screen) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (isMessages) renderChat();
    else window.GRPGNewsWebV159?.show();
    updateChatUnreadIndicatorsV1065();
  }

  const combatLive = window.GRPGCombatLiveWeb?.create({
    identity:()=>App.session?.authTokenV212&&!isGuestSession()?JSON.stringify([App.config.url,App.config.campaignId,logicalCampaignIdV1062(),App.session.userId,App.session.authTokenV212]):'',
    campaign:logicalCampaignIdV1062,
    call:(action,data,signal)=>pbFetch(App.config,'/api/grpgi/auth-v212/battle-live/'+action,{method:'POST',json:data,signal})
  });
  function renderCurrentScreen() {
    if (App.ui.screen !== 'hub-v153' && $('#screen-hub-v153')?.classList.contains('active')) window.GRPGHubV153?.leave?.();
    if (App.ui.screen !== 'home') { App.ui.galaxyDesktopActive = false; WebGalaxyMap.destroy(); }
    if (RUNTIME.hideCombat && App.ui.screen === 'combat') App.ui.screen = 'home';
    if (App.ui.screen !== 'combat') document.body.classList.remove('combat-modal-open');
    if (App.ui.screen !== 'tasks') $('#task-reader')?.close();
    if (App.ui.screen !== 'chat' && App.ui.chatMasterOpenV1068) closeWebChatMasterV1068();
    const social = ['news', 'chat'].includes(App.ui.screen);
    $('#social-shell').classList.toggle('hidden', !social);
    const navScreen = social ? 'news' : App.ui.screen;
    $$('.screen').forEach(node => node.classList.toggle('active', node.id === `screen-${App.ui.screen}`));
    $$('.nav-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.screen === navScreen));
    if (App.ui.screen === 'home') renderHome();
    if (App.ui.screen === 'archive') renderArchive();
    if (App.ui.screen === 'market') renderMarket();
    if (App.ui.screen === 'tasks') renderTasks();
    if (App.ui.screen === 'battle-live') {
      setTopbar('Боевая сцена','');
      combatLive?.show($('#screen-battle-live'));
    } else if ($('#screen-battle-live')?.firstElementChild) combatLive?.leave();
    if (social) renderGalaGram();
    if (App.ui.screen === 'combat' && !RUNTIME.hideCombat) renderCombat();
    if (App.ui.screen === 'profile') renderProfile();
    if (App.ui.screen === 'hub-v153') {
      setTopbar('Хаб', currentPlanet()?.name || 'Локация персонажа');
      if (window.GRPGHubV153) window.GRPGHubV153.show();
      else $('#screen-hub-v153').textContent = 'Хаб загружается…';
    }
    window.GRPGWebUIV313?.syncNavigation();
    window.GRPGNotificationsV315?.mount();
    window.GRPGGamePlanningWebV316?.mount();
  }

  function openArticleById(articleId, options = {}) {
    const id = String(articleId || '').trim();
    const article = App.data.articles.get(id);
    if (!article) {
      notify('Статья не найдена в локальном архиве', 'warn');
      return;
    }
    const directAccess = options.directAccess === true;
    if (!directAccess && !visibleForPlayer(article, App.session?.userId || '')) {
      notify('Статья недоступна текущему персонажу', 'warn');
      return;
    }
    App.ui.archiveTab = 'articles';
    App.ui.directRelatedEntityV1100 = null;
    App.ui.archiveScopeV1079 = 'section';
    App.ui.archiveCategoryV1079 = 'all';
    App.ui.archiveStatusV1079 = 'all';
    App.ui.archiveQuery = '';
    App.ui.selectedArchiveId = id;
    App.ui.selectedArchiveType = 'article';
    App.ui.directArticleIdV1082 = directAccess ? id : '';
    rememberArchiveRecentV1079('article', id);
    markArchiveArticleRead(id);
    App.ui.screen = 'archive';
    if (typeof closeWebChatMasterV1068 === 'function') closeWebChatMasterV1068();
    renderCurrentScreen();
  }

  function focusSystem(systemId) {
    App.ui.focusedSystemId = systemId;
    App.ui.screen = 'home';
    renderCurrentScreen();
  }

  function openPlanet(planetId) {
    if (!App.data.planets.has(planetId)) return notify('Планета не найдена', 'warn');
    App.ui.directRelatedEntityV1100 = null;
    App.ui.archiveTab = 'planets';
    App.ui.archiveScopeV1079 = 'section';
    App.ui.archiveCategoryV1079 = 'all';
    App.ui.archiveStatusV1079 = 'all';
    App.ui.archiveQuery = '';
    App.ui.selectedArchiveId = planetId;
    App.ui.selectedArchiveType = 'planet';
    rememberArchiveRecentV1079('planet', planetId);
    App.ui.screen = 'archive';
    renderCurrentScreen();
  }

  function openSystem(systemId) {
    const system = App.data.systems.find(item => item.id === systemId);
    if (!system) return notify('Система не найдена', 'warn');
    App.ui.directRelatedEntityV1100 = null;
    App.ui.focusedSystemId = systemId;
    App.ui.screen = 'home';
    renderCurrentScreen();
  }

  function openRelatedEntityWebV1100(typeValue, idValue) {
    const type = String(typeValue || '').trim().toLowerCase();
    const id = String(idValue || '').trim();
    const entity = relatedEntityWebV1100(type, id);
    if (!entity) return notify('Связанная запись не найдена', 'warn');
    if (!visibleForPlayer(entity, App.session?.userId || '') || !relatedAllowedV336(entity)) return notify('Связанная запись недоступна текущему профилю', 'warn');
    closeProfileItemModalV1060();
    if(type==='task')return openTaskReader(id);
    if (type === 'article') return openArticleById(id);
    if (type === 'planet') return openPlanet(id);
    if (['system', 'item'].includes(type)) {
      App.ui.directRelatedEntityV1100 = null;
      App.ui.directArticleIdV1082 = '';
      App.ui.archiveTab = type === 'system' ? 'systems' : 'equipment';
      App.ui.archiveScopeV1079 = 'section';
      App.ui.archiveCategoryV1079 = 'all';
      App.ui.archiveStatusV1079 = 'all';
      App.ui.archiveQuery = '';
      App.ui.selectedArchiveId = id;
      App.ui.selectedArchiveType = type;
    } else {
      App.ui.directArticleIdV1082 = '';
      App.ui.directRelatedEntityV1100 = { type, id };
      App.ui.selectedArchiveId = id;
      App.ui.selectedArchiveType = type;
    }
    rememberArchiveRecentV1079(type, id);
    App.ui.screen = 'archive';
    if (typeof closeWebChatMasterV1068 === 'function') closeWebChatMasterV1068();
    renderCurrentScreen();
  }

  async function safeRefresh(options = {}) {
    try {
      await pullEverything({ silent: true, render: !options.deferRender });
      if (!options.deferRender) {
        renderLogin();
        renderAffectedScreens({ snapshot: true, players: true, chat: true, combat: true });
      }
      notify('Данные кампании обновлены', 'ok');
    } catch (error) {
      notify(`Не удалось обновить данные: ${error.message}`, 'err');
    }
  }



  async function applyRealtimeRecord(collection, event, record) {
    if (!record) return;
    const campaignId = String(record.campaignId || record.campaign_id || '');
    if (campaignId && campaignId !== String(App.config.campaignId || '')) return;
    const isDelete = String(event || '').toLowerCase() === 'delete';

    if (collection === App.config.tableName || Object.prototype.hasOwnProperty.call(record, 'worldJson') || Object.prototype.hasOwnProperty.call(record, 'world_json')) {
      if (isDelete) return;
      const snapshot = Object.hasOwn(record, 'worldJson') || Object.hasOwn(record, 'world_json')
        ? normalizeSnapshotRow(record) : await apiPullSnapshot(App.config);
      if (!snapshot) return;
      const revision = Number(snapshot.revision || 0);
      if (revision && revision < Number(App.ui.lastSnapshotRevision || 0)) return;
      App.cache.snapshot = snapshot;
      compileData(snapshot, Array.from(App.data.playerRows.values()), App.data.chatRows, App.data.combatRuntime);
      await saveCache();
      renderAffectedScreens({ snapshot: true });
      return;
    }

    if (collection === App.config.playerTableName || record.playerId || record.player_id) {
      const row = normalizePlayerRow(record);
      const playerId = String(row?.player_id || record.playerId || record.player_id || '');
      if (!playerId) return;
      const known=App.data.playerRows.get(playerId);
      if(known && Number(row?.version||0)<Number(known.version||0))return;
      if(known && Number(row?.version||0)===Number(known.version||0)){
        const core=window.GRPGPlayerSyncCoreV135;
        const incomingPlayer=composePlayerJsonFromSegments(row),knownPlayer=composePlayerJsonFromSegments(known);
        if(core.equal(incomingPlayer,knownPlayer))return;
        const incomingStamp=Date.parse(row?.updated_at||row?.client_updated_at||''),knownStamp=Date.parse(known?.updated_at||known?.client_updated_at||'');
        if(!Number.isFinite(incomingStamp)||!Number.isFinite(knownStamp)||incomingStamp<=knownStamp)return;
      }
      if (isDelete || row?.deleted_at) App.data.playerRows.set(playerId,{...row,deleted_at:row?.deleted_at||new Date().toISOString()});
      else App.data.playerRows.set(playerId, row);
      App.data.players = buildPlayerMap(App.cache.snapshot, Array.from(App.data.playerRows.values()));
      await saveCache();
      renderAffectedScreens({ players: true });
      return;
    }

    if (collection === App.config.chatTableName || record.messageId || record.message_id) {
      const row = normalizeChatRow(record);
      const messageId = String(row?.message_id || record.messageId || record.message_id || '');
      if (!messageId) return;
      if (isDelete) App.data.chatRows = App.data.chatRows.filter(item => String(item.message_id) !== messageId);
      else App.data.chatRows = mergeChatRows(App.data.chatRows, [row]);
      App.ui.lastChatStamp = maxUpdatedAt(App.data.chatRows) || App.ui.lastChatStamp;
      await saveCache();
      renderAffectedScreens({ chat: true });
      return;
    }

    if (collection === App.config.combatRuntimeTableName || Object.prototype.hasOwnProperty.call(record, 'runtimeJson') || Object.prototype.hasOwnProperty.call(record, 'runtime_json')) {
      const row = isDelete ? null : normalizeCombatRow(record);
      App.data.combatRuntime = row ? deep(row) : null;
      const activeSceneId = combatRowActiveSceneId(App.data.combatRuntime);
      const activeRuntime = combatRowRuntime(App.data.combatRuntime);
      if (activeSceneId && activeRuntime && Object.keys(activeRuntime).length) App.data.combatRuntimeByScene.set(activeSceneId, deep(activeRuntime));
      App.ui.lastCombatStamp = row?.updated_at || row?.client_updated_at || App.ui.lastCombatStamp;
      await saveCache();
      renderAffectedScreens({ combat: true });
    }
  }

  function handlePocketBaseRealtimePayload(frame) {
    const transportEvent = String(frame?.event || '').trim();
    const event = String(frame?.data?.action || frame?.action || transportEvent || '').trim();
    const record = frame?.data?.record || frame?.record || frame?.data || null;
    if (!record) return;
    const campaignId = String(record.campaignId || record.campaign_id || '');
    if (campaignId && campaignId !== String(App.config.campaignId || '')) return;
    const transportCollection = ['create', 'update', 'delete', 'message'].includes(transportEvent.toLowerCase()) ? '' : transportEvent;
    const collection = String(frame?.data?.collectionName || frame?.data?.collectionId || record.collectionName || record.collectionId || frame?.collectionName || transportCollection || '').split('?')[0].split('/')[0];
    const key = `${event}:${record.id || ''}:${record.updated || record.updated_at || record.clientUpdatedAt || ''}`;
    if (App.realtime.eventKeys.has(key)) return;
    App.realtime.eventKeys.add(key);
    if (App.realtime.eventKeys.size > 300) App.realtime.eventKeys.delete(App.realtime.eventKeys.values().next().value);
    App.realtime.lastEventAt = Date.now();
    applyRealtimeRecord(collection, event, record).catch(error => console.warn('realtime apply failed', error));
  }

  async function resyncAfterRealtimeGap(reason = 'reconnect') {
    if (!App.session?.userId || !hasConfig() || !navigator.onLine) return;
    const now = Date.now();
    if (now - Number(App.realtime.lastResyncAt || 0) < 1500) return;
    App.realtime.lastResyncAt = now;
    try {
      await pullEverything({ silent: true, render: true });
      console.info('GRPG_WEB_REALTIME_RESYNC', reason);
    } catch (error) {
      console.warn('realtime resync failed', reason, error);
    }
  }


  async function startPocketBaseRealtime() {
    const controller = new AbortController();
    App.realtime.abortController = controller;
    try {
      const response = await fetch(`${pbBaseUrl(App.config)}/api/realtime`, { signal: controller.signal });
      if (!response.ok || !response.body) throw new Error(`PocketBase realtime HTTP ${response.status}`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const subscribe = async clientId => {
        await pbFetch(App.config, '/api/realtime', {
          method: 'POST',
          json: { clientId, subscriptions: [
            window.GRPGWorldSyncV301.topic(App.config.tableName), `${App.config.playerTableName}/*`, `${App.config.chatTableName}/*`, `${App.config.combatRuntimeTableName}/*`
          ] }
        });
        const reconnect = App.realtime.hadConnection;
        App.realtime.connected = true;
        App.realtime.hadConnection = true;
        App.realtime.lastEventAt = Date.now();
        if (reconnect) resyncAfterRealtimeGap('reconnect');
      };
      const parseFrame = text => {
        const lines = String(text || '').split(/\r?\n/);
        let event = 'message';
        const dataLines = [];
        lines.forEach(line => {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        });
        const raw = dataLines.join('\n');
        if (!raw) return;
        let payload = null;
        try { payload = JSON.parse(raw); } catch { payload = { raw }; }
        if (event === 'PB_CONNECT') subscribe(payload.clientId).catch(error => console.warn('pb realtime subscribe failed', error));
        else handlePocketBaseRealtimePayload({ event, data: payload });
      };
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';
        frames.forEach(parseFrame);
      }
    } catch (error) {
      App.realtime.connected = false;
      if (!controller.signal.aborted) {
        console.warn('pocketbase realtime failed', error);
        if (App.session?.userId) App.realtime.reconnectTimer = setTimeout(() => startRealtime(), 2500);
      }
    }
  }


  function startRealtime() {
    stopRealtime();
    if (!hasConfig() || !App.session?.userId) return;
    try {
      startPocketBaseRealtime();
    } catch (error) {
      console.warn('realtime init failed', error);
    }
  }

  function stopRealtime() {
    if (App.realtime.reconnectTimer) clearTimeout(App.realtime.reconnectTimer);
    App.realtime.reconnectTimer = null;
    App.realtime.connected = false;
    try { App.realtime.abortController?.abort(); } catch {}
    App.realtime.abortController = null;
  }

  function startRealtimeSync() {
    stopRealtime();
    if (!hasConfig() || !App.session?.userId) return;
    startRealtime();
  }

  function stopRealtimeSync() {
    stopRealtime();
  }

  async function login(playerId, pass) {
    const player = App.data.players.get(playerId);
    if (!player) throw new Error('Персонаж не найден');
    const auth = await authenticatePlayerV212(player.id, pass);
    App.session = { authTokenV212:auth.token, userId: playerId, role: player.role === 'guest' ? 'guest' : auth.dm ? 'gm' : 'player', loggedInAt: new Date().toISOString() };
    if (RUNTIME.cloudOnly && App.rememberLogin) await setRememberLogin(true, { extend: true });
    await storageSet(KEYS.session, App.session);
    openBoot('app');
    App.ui.screen = 'home';
    renderCurrentScreen();
    startRealtimeSync();
    notify(`Вход выполнен: ${player.displayName || player.id}`, 'ok');
  }

  async function loginGuest() {
    const guest = guestProfile();
    App.data.players.set(GUEST_ID, guest);
    App.session = { userId: GUEST_ID, role: 'guest', loggedInAt: new Date().toISOString() };
    if (RUNTIME.cloudOnly && App.rememberLogin) await setRememberLogin(true, { extend: true });
    await storageSet(KEYS.session, App.session);
    openBoot('app');
    App.ui.screen = 'home';
    renderCurrentScreen();
    startRealtimeSync();
    notify('Гостевой вход выполнен', 'ok');
  }

  async function logout() {
    await window.GRPGNotificationsV315?.disable().catch(()=>{});
    stopRealtimeSync();
    App.ui.combatFullscreen = false;
    App.session = null;
    worldSyncClientV301?.clear();
    await storageRemove(KEYS.session);
    openBoot('login');
    renderLogin();
    syncRememberControls();
  }

  async function forgetThisDevice() {
    await window.GRPGNotificationsV315?.disable().catch(()=>{});
    stopRealtimeSync();
    App.session = null;
    worldSyncClientV301?.clear();
    App.auth = { token: '', expiresAt: 0 };
    App.config = normalizeConfig({});
    App.cache = { snapshot: null, players: [], chat: [], combatRuntime: null, fetchedAt: null };
    App.rememberLogin = false;
    App.rememberUntil = 0;
    await Promise.all([KEYS.config, KEYS.cache, KEYS.session, KEYS.auth, KEYS.remember, KEYS.galaxyView, MOBILE_READ_MARKERS_KEY].map(key => storageRemove(key)));
    syncRememberControls();
    openBoot('login');
    renderLogin();
    notify('Сохранённый вход персонажа удалён. Техническое подключение восстановится автоматически.', 'warn');
  }

  async function commitPlayerMutation(mutator, successMessage, { rerender = true } = {}) {
    const player = currentPlayer();
    if (!player) throw new Error('Профиль игрока не выбран');
    const baseRow = await apiPullPlayer(App.config, player.id);
    const mergedBase = buildPlayerMap(App.cache.snapshot, baseRow ? [baseRow] : []).get(player.id) || deep(player);
    const nextPlayer = deep(mergedBase);
    await mutator(nextPlayer);
    const segments = decomposePlayer(nextPlayer);
    let saved;
    if (!baseRow) {
      saved = await apiUpsertPlayer(App.config, {
        player_id: player.id,
        version: 1,
        updated_by: App.config.deviceLabel || 'web-player',
        ...segments
      });
    } else {
      saved = await apiPatchPlayerWithVersion(App.config, player.id, Number(baseRow.version || 0), {
        updated_by: App.config.deviceLabel || 'web-player',
        ...segments
      });
      if (!saved) throw new Error('Конфликт версии строки игрока. Обнови данные и повтори действие.');
    }
    App.data.playerRows.set(player.id, saved);
    App.data.players = buildPlayerMap(App.cache.snapshot, Array.from(App.data.playerRows.values()));
    await saveCache();
    if (rerender) renderCurrentScreen();
    if (successMessage) notify(successMessage, 'ok');
  }

  async function buyItem(itemId, price) {
    await commitPlayerMutation(player => {
      const cost = Number(price || 0);
      if (Number(player.credits || 0) < cost) throw new Error('Недостаточно кредитов');
      const capacity = canAddInventoryItemWebV1067(player, itemId, 1);
      if (!capacity.ok) throw new Error(capacity.reason);
      player.credits = Number(player.credits || 0) - cost;
      if (!Array.isArray(player.inventory)) player.inventory = [];
      const existing = player.inventory.find(entry => entry.itemId === itemId);
      if (existing) existing.qty = Number(existing.qty || 0) + 1;
      else player.inventory.push({ itemId, qty: 1, positions: [] });
    }, 'Покупка сохранена в облаке');
  }

  async function sendMessage(form) {
    const threadKey = form.dataset.threadKey;
    const body = String(new FormData(form).get('body') || '').trim();
    if (!threadKey || !body) return;
    const thread = buildThreads().find(item => item.key === threadKey);
    if (!thread) throw new Error('Канал связи не найден');
    const player = currentPlayer();
    const messageId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const row = {
      message_id: messageId,
      kind: thread.type === 'npc' ? 'npc' : 'direct',
      thread_key: thread.key,
      sender_type: 'player',
      sender_id: player.id,
      recipient_player_id: thread.type === 'direct' ? thread.otherId : player.id,
      npc_id: thread.type === 'npc' ? thread.npcId : null,
      direct_a: thread.type === 'direct' ? player.id : null,
      direct_b: thread.type === 'direct' ? thread.otherId : null,
      author_label: player.displayName || player.id,
      body_html: `<p>${esc(body)}</p>`
    };
    const saved = await apiUpsertChat(App.config, row);
    App.data.chatRows = mergeChatRows(App.data.chatRows, [saved]);
    await saveCache();
    App.ui.chatDrafts[thread.key] = '';
    form.reset();
    renderChat();
    notify('Сообщение отправлено', 'ok');
  }

  function bindGlobalEvents() {
    document.body.classList.toggle('web-cloud-only', !!RUNTIME.cloudOnly);
    document.body.classList.toggle('web-client-mode', !!RUNTIME.webClient);
    if (RUNTIME.hideCombat) {
      document.querySelectorAll('[data-screen="combat"], #screen-combat').forEach(node => node.remove());
    }
    document.addEventListener('grpgi:article-link-v1083', event => {
      const articleId = String(event.detail?.articleId || '').trim();
      if (articleId) openArticleById(articleId, { directAccess: true });
    });
    document.addEventListener('grpgi:entity-link-v1085', event => openCharacterChatV1086(event.detail || {}));
    document.body.addEventListener('click', event => {
      const articleLink = event.target?.closest?.('a[href], a[data-article-id], a[data-article-link]');
      const linkedArticleId = articleLink
        ? String(articleLink.dataset.articleId || articleLink.dataset.articleLink || linkedArticleIdV1082(articleLink.getAttribute('href') || '')).trim()
        : '';
      if (linkedArticleId) {
        event.preventDefault();
        openArticleById(linkedArticleId, { directAccess: true });
        return;
      }
      const characterLink = event.target?.closest?.('a[href], a[data-entity-id]');
      const characterTarget = characterLink
        ? linkedCharacterTargetV1086(characterLink.getAttribute('href') || '', characterLink)
        : { entityType: '', entityId: '' };
      if (characterTarget.entityId && ['player', 'npc'].includes(characterTarget.entityType)) {
        event.preventDefault();
        openCharacterChatV1086(characterTarget);
        return;
      }
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const action = button.dataset.action;
      if (action === 'archive-tab') {
        App.ui.directArticleIdV1082 = '';
        App.ui.directRelatedEntityV1100 = null;
        App.ui.archiveTab = button.dataset.tab;
        App.ui.archiveScopeV1079 = 'section';
        App.ui.archiveCategoryV1079 = 'all';
        App.ui.archiveStatusV1079 = 'all';
        App.ui.archiveQuery = '';
        App.ui.selectedArchiveId = '';
        App.ui.selectedArchiveType = '';
        renderArchive();
      }
      if (action === 'select-archive') {
        App.ui.directArticleIdV1082 = '';
        App.ui.directRelatedEntityV1100 = null;
        App.ui.selectedArchiveType = button.dataset.type;
        App.ui.selectedArchiveId = button.dataset.id;
        rememberArchiveRecentV1079(button.dataset.type, button.dataset.id);
        if (button.dataset.type === 'article') markArchiveArticleRead(button.dataset.id);
        renderArchive();
        if (window.matchMedia('(max-width: 860px)').matches) requestAnimationFrame(() => document.querySelector('.archive-detail-pane')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
      if (action === 'archive-favorite-v1079') {
        toggleArchiveFavoriteV1079(button.dataset.type, button.dataset.id);
        renderArchive();
      }
      if (action === 'archive-clear-v1079') {
        App.ui.directArticleIdV1082 = '';
        App.ui.archiveQuery = '';
        renderArchive();
        requestAnimationFrame(() => $('#archive-search-input')?.focus());
      }
      if (action === 'archive-back-v1079') document.querySelector('.archive-sidebar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (action === 'open-task-reader') openTaskReader(button.dataset.taskId);
      if (action === 'close-task-reader') $('#task-reader').close();
      if (action === 'social-section' && App.ui.screen !== button.dataset.section) {
        App.ui.screen = button.dataset.section;
        renderCurrentScreen();
        window.scrollTo(0, 0);
      }
      if (action === 'open-article') openArticleById(button.dataset.articleId);
      if (action === 'open-planet') openPlanet(button.dataset.planetId);
      if (action === 'open-system') openSystem(button.dataset.systemId);
      if (action === 'open-related-entity-v1100') openRelatedEntityWebV1100(button.dataset.relatedType, button.dataset.relatedId);
      if (action === 'open-character-chat-v1100') openCharacterChatV1086({ entityType: button.dataset.entityType, entityId: button.dataset.entityId });
      if (action === 'focus-system') focusSystem(button.dataset.systemId);
      if (action === 'galaxy-back') WebGalaxyMap.exitSystem(true);
      if (action === 'galaxy-center') WebGalaxyMap.recenter();
      if (action === 'galaxy-system') WebGalaxyMap.enterSystem(button.dataset.systemId);
      if (action === 'galaxy-planet') { App.ui.galaxySelectedPlanetId = button.dataset.planetId || ''; renderGalaxyInspector(button.dataset.systemId, button.dataset.planetId); }
      if (action === 'profile-item') {
        openProfileItemModalV1060(button.dataset.itemId, { label: button.dataset.itemLabel || '', qty: Number(button.dataset.itemQty || 0) });
      }
      if (action === 'profile-item-close') {
        if (event.target === button || event.target.closest('.profile-item-modal-close-v1060')) closeProfileItemModalV1060();
      }
      if (action === 'buy-item') {
        buyItem(button.dataset.itemId, button.dataset.price).catch(error => notify(error.message, 'err'));
      }
      if (action === 'select-thread') {
        App.ui.selectedThreadKey = button.dataset.threadKey;
        openWebChatMasterV1068(button.dataset.threadKey);
      }
      if (action === 'select-combat-scene') {
        App.ui.selectedCombatSceneId = button.dataset.sceneId;
        App.ui.combatFullscreen = true;
        renderCombat();
      }
      if (action === 'open-combat-fullscreen') {
        App.ui.selectedCombatSceneId = button.dataset.sceneId || App.ui.selectedCombatSceneId;
        App.ui.combatFullscreen = true;
        renderCombat();
      }
      if (action === 'toggle-combat-fullscreen') {
        App.ui.combatFullscreen = !App.ui.combatFullscreen;
        renderCombat();
      }
      if (action === 'upgrade-skill') {
        upgradeSkill(button.dataset.skillId).catch(error => notify(error.message, 'err'));
      }
      if (action === 'upgrade-ability') {
        upgradeAbility(button.dataset.abilityKey).catch(error => notify(error.message, 'err'));
      }
      if (action === 'profile-tab') {
        App.ui.profileTab = button.dataset.tab || 'main';
        renderProfile();
      }
      if (action === 'skill-zoom') {
        const mode = button.dataset.zoom;
        if (mode === 'in') App.ui.skillZoom = clampWebSkillZoom((App.ui.skillZoom || 1) * 1.15);
        else if (mode === 'out') App.ui.skillZoom = clampWebSkillZoom((App.ui.skillZoom || 1) / 1.15);
        else App.ui.skillZoom = 1;
        renderProfile();
      }
      if (action === 'profile-refresh') {
        safeRefresh({ deferRender: false }).catch(error => notify(error.message, 'err'));
      }
      if (action === 'profile-logout') {
        logout().catch(error => notify(error.message, 'err'));
      }
      if (action === 'profile-forget-device') {
        if (window.confirm('Удалить сохранённый вход и параметры подключения с этого устройства?')) {
          forgetThisDevice().catch(error => notify(error.message, 'err'));
        }
      }
    });

    document.body.addEventListener('submit', event => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.id === 'login-form') {
        event.preventDefault();
        setRememberLogin(Boolean($('#login-remember-login')?.checked)).then(() => login($('#login-player').value, $('#login-pass').value)).catch(error => {
          $('#login-status').textContent = error.message;
          notify(error.message, 'err');
        });
      }
      if (form.id === 'chat-compose-form') {
        event.preventDefault();
        sendMessage(form).catch(error => notify(error.message, 'err'));
      }
    });

    document.body.addEventListener('change', event => {
      if (event.target.id === 'login-campaign') { App.ui.selectedCampaignId = event.target.value || 'all'; renderLogin(); }
      if (event.target.id === 'login-player') renderLoginPreview();
      if (event.target.id === 'login-remember-login') {
        setRememberLogin(Boolean(event.target.checked)).catch(error => notify(error.message, 'err'));
      }
      if (event.target.id === 'archive-scope-v1079') {
        App.ui.directArticleIdV1082 = '';
        App.ui.archiveScopeV1079 = event.target.value === 'all' ? 'all' : 'section';
        App.ui.archiveCategoryV1079 = 'all';
        renderArchive();
      }
      if (event.target.id === 'archive-category-v1079') { App.ui.directArticleIdV1082 = ''; App.ui.archiveCategoryV1079 = event.target.value || 'all'; renderArchive(); }
      if (event.target.id === 'archive-status-v1079') { App.ui.directArticleIdV1082 = ''; App.ui.archiveStatusV1079 = event.target.value || 'all'; renderArchive(); }
      if (event.target.id === 'archive-sort-v1079') { App.ui.directArticleIdV1082 = ''; App.ui.archiveSortV1079 = event.target.value || 'title'; renderArchive(); }
    });

    document.body.addEventListener('input', event => {
      const archiveSearch = event.target.closest('#archive-search-input');
      if (archiveSearch) {
        App.ui.directArticleIdV1082 = '';
        App.ui.directRelatedEntityV1100 = null;
        App.ui.archiveQuery = archiveSearch.value || '';
        if (event.isComposing || window.GRPGFocusKeeperV183?.isComposing()) { renderDeferredForCompositionV183 = true; return; }
        renderArchive();
        return;
      }
      const textarea = event.target.closest('#chat-compose-form textarea[name="body"]');
      if (!textarea) return;
      const form = textarea.closest('#chat-compose-form');
      const threadKey = form?.dataset.threadKey || App.ui.selectedThreadKey || '';
      if (threadKey) App.ui.chatDrafts[threadKey] = textarea.value;
    });

    document.body.addEventListener('keydown', event => {
      const entry = event.target?.closest?.('.archive-entry-v1079[data-action="select-archive"]');
      if (!entry || event.target?.closest?.('.archive-favorite-v1079') || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      App.ui.selectedArchiveType = entry.dataset.type;
      App.ui.selectedArchiveId = entry.dataset.id;
      App.ui.directArticleIdV1082 = '';
      rememberArchiveRecentV1079(entry.dataset.type, entry.dataset.id);
      if (entry.dataset.type === 'article') markArchiveArticleRead(entry.dataset.id);
      renderArchive();
    });

    let lastDesktopLayout = window.matchMedia('(min-width: 901px)').matches;
    window.addEventListener('resize', () => {
      if (App.ui.screen === 'combat') requestAnimationFrame(initCombatViewports);
      const desktopLayout = window.matchMedia('(min-width: 901px)').matches;
      if (App.ui.screen === 'home' && desktopLayout !== lastDesktopLayout) renderCurrentScreen();
      lastDesktopLayout = desktopLayout;
    });

    $$('.nav-btn[data-screen]').forEach(btn => btn.addEventListener('click', () => {
      App.ui.screen = btn.dataset.screen;
      renderCurrentScreen();
    }));

    $('#login-guest-btn')?.addEventListener('click', () => {
      const consent = $('#login-privacy-consent-v1068');
      if (consent && !consent.checked) { consent.reportValidity?.(); return; }
      setRememberLogin(Boolean($('#login-remember-login')?.checked)).then(() => loginGuest()).catch(error => notify(error.message, 'err'));
    });

    $('#web-reload-btn')?.addEventListener('click', () => window.location.reload());

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && App.session?.userId) {
        if (App.ui.boot === 'app' && App.ui.screen === 'news') window.GRPGNewsWebV159?.show();
        updateChatUnreadIndicatorsV1065({ markSelected: App.ui.screen === 'chat' });
        if (!App.realtime.connected) startRealtime();
        resyncAfterRealtimeGap('visibility-resume');
      }
    });

    window.addEventListener('online', () => {
      if (!App.session?.userId) return;
      startRealtime();
      resyncAfterRealtimeGap('online');
    });
    window.addEventListener('offline', () => notify(RUNTIME.cloudOnly ? 'Сеть пропала, веб-клиент ждёт облако' : 'Сеть пропала, остаёмся на локальном кеше', 'warn'));
  }


  // v1.0.49 campaign availability, era themes and era-aware visibility
  const ERA_DEFS_V1049 = [
    { id: 'medieval', name: 'Средневековье', short: 'СРЕДНЕВЕКОВЬЕ' },
    { id: 'industrial', name: 'Индустриальная', short: 'ИНДУСТРИАЛЬНАЯ' },
    { id: 'technological', name: 'Технологичная', short: 'ТЕХНОЛОГИЧНАЯ' }
  ];
  const ERA_IDS_V1049 = new Set(ERA_DEFS_V1049.map(item => item.id));
  function normalizeEraV1049(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (ERA_IDS_V1049.has(raw)) return raw;
    if (/сред|mediev|feudal|ancient/.test(raw)) return 'medieval';
    if (/индустр|industrial|steam|diesel|analog/.test(raw)) return 'industrial';
    return 'technological';
  }
  function eraDefV1049(value) { const id=normalizeEraV1049(value); return ERA_DEFS_V1049.find(item=>item.id===id)||ERA_DEFS_V1049[2]; }
  function enhanceCampaignV1049(campaign = {}) {
    campaign.era = normalizeEraV1049(campaign.era || campaign.epoch || campaign.theme);
    if (!Object.prototype.hasOwnProperty.call(campaign, 'availableNow')) {
      const status = String(campaign.status || '').trim().toLowerCase();
      campaign.availableNow = !['unavailable','disabled','inactive','closed','archived','недоступна','недоступно'].includes(status);
    } else campaign.availableNow = campaign.availableNow !== false;
    return campaign;
  }
  function campaignsV1049() { return Array.from(App.data.campaigns.values()).map(enhanceCampaignV1049).filter(c=>String(c.status||'').toLowerCase()!=='guest').sort((a,b)=>slugText(a.name||a.id).localeCompare(slugText(b.name||b.id),'ru')); }
  function availableCampaignsV1049() { return campaignsV1049().filter(c=>c.availableNow!==false); }
  function campaignV1049(id) { const c=App.data.campaigns.get(String(id||'')); return c?enhanceCampaignV1049(c):null; }
  function selectedCampaignV1049() {
    const domId=String($('#login-campaign')?.value||'').trim();
    const uiId=String(App.ui.selectedCampaignId||'').trim();
    const sessionId=String(App.session?.campaignId||'').trim();
    let id=domId || (uiId && uiId !== 'all' ? uiId : '') || sessionId;
    if (id && campaignV1049(id)?.availableNow!==false) return id;
    return availableCampaignsV1049()[0]?.id||'';
  }
  function applyEraThemeV1049(campaignOrEra = null) {
    const campaign = typeof campaignOrEra==='object'&&campaignOrEra ? enhanceCampaignV1049(campaignOrEra) : null;
    const era=normalizeEraV1049(campaign?.era||campaignOrEra||'technological');
    document.documentElement.dataset.eraTheme=era;
    document.body?.setAttribute('data-era-theme',era);
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta) meta.content=era==='medieval'?'#2a1a0e':era==='industrial'?'#0b0c0c':'#080806';
    const hint=$('#login-campaign-hint');
    if(hint && campaign) hint.textContent=`Эпоха: ${eraDefV1049(era).name}${campaign.availableNow===false?' · Кампания сейчас недоступна':''}`;
    return era;
  }
  function visibilityScopeV1049(entity={}) {
    const vis=entity.visibility&&typeof entity.visibility==='object'?entity.visibility:{};
    const uniq=v=>Array.from(new Set((Array.isArray(v)?v:[]).map(x=>String(x?.id||x?.campaignId||x||'').trim()).filter(Boolean)));
    return { playerIds:uniq(vis.playerIds), campaignIds:uniq(vis.campaignIds||vis.campaigns), eraIds:uniq(vis.eraIds||vis.eras||vis.epochs).map(normalizeEraV1049) };
  }
  function sessionCampaignAllowedV1049() {
    if (!App.session?.userId) return false;
    if (String(App.session.role || '').toLowerCase() === 'guest') return true;
    const player=App.data.players.get(App.session.userId);
    const campaignId=selectedCampaignV1049();
    const campaign=campaignV1049(campaignId);
    return Boolean(player && campaign && campaign.availableNow !== false && campaignIdsForPlayer(player).includes(campaignId));
  }

  const __compileDataEraV1049=compileData;
  compileData=function(snapshot,playerRows,chatRows,combatRuntime){
    const result=__compileDataEraV1049(snapshot,playerRows,chatRows,combatRuntime);
    App.data.campaigns.forEach(c=>enhanceCampaignV1049(c));
    const selected=selectedCampaignV1049();
    if(selected) { App.ui.selectedCampaignId=selected; applyEraThemeV1049(campaignV1049(selected)); }
    return result;
  };

  selectedLoginCampaignId=function(){ return selectedCampaignV1049(); };
  const __applyEraThemeV1052=applyEraThemeV1049;
  applyEraThemeV1049=function(campaignOrEra=null){const era=__applyEraThemeV1052(campaignOrEra);const hint=$('#login-campaign-hint');if(hint)hint.textContent='';return era;};

  campaignOptionsMarkup=function(){
    const selected=selectedCampaignV1049();
    const rows=campaignsV1049();
    return rows.map(row=>`<option value="${esc(row.id)}" ${row.id===selected?'selected':''} ${row.availableNow===false?'disabled':''}>${esc(row.name||row.id)} · ${esc(eraDefV1049(row.era).name)}${row.availableNow===false?' · НЕДОСТУПНА':''}</option>`).join('')||'<option value="">Нет доступных кампаний</option>';
  };

  renderLogin=function(){
    const campaignSelect=$('#login-campaign');
    const playerSelect=$('#login-player');
    if(!playerSelect) return;
    const rows=campaignsV1049();
    let selected=selectedCampaignV1049();
    if(!selected||campaignV1049(selected)?.availableNow===false) selected=availableCampaignsV1049()[0]?.id||'';
    App.ui.selectedCampaignId=selected;
    if(campaignSelect){ campaignSelect.innerHTML=campaignOptionsMarkup(); if(selected) campaignSelect.value=selected; campaignSelect.disabled=!availableCampaignsV1049().length; }
    const campaign=campaignV1049(selected); if(campaign) applyEraThemeV1049(campaign); else applyEraThemeV1049('technological');
    const players=Array.from(App.data.players.values()).filter(player=>String(player.role||'')!=='guest').filter(player=>selected&&campaignIdsForPlayer(player).includes(selected)).sort((a,b)=>slugText(a.displayName||a.id).localeCompare(slugText(b.displayName||b.id),'ru'));
    if(!selected||!players.length){ playerSelect.innerHTML=`<option value="">${selected?'Нет доступных персонажей':'Нет доступных кампаний'}</option>`; $('#login-preview').innerHTML='<div class="muted">Выберите доступную кампанию. Персонажи недоступных кампаний не показываются.</div>'; return; }
    const saved=App.session?.campaignId===selected&&App.session?.userId&&players.some(p=>p.id===App.session.userId)?App.session.userId:players[0].id;
    playerSelect.innerHTML=players.map(player=>`<option value="${esc(player.id)}">${esc(player.displayName||player.shortName||player.id)}</option>`).join('');
    playerSelect.value=saved; renderLoginPreview();
  };

  const __visibleForPlayerEraV1049=visibleForPlayer;
  visibleForPlayer=function(entity,playerId){
    if(!entity) return false;
    if(!entity.visibility||typeof entity.visibility!=='object') return true;
    const vis=visibilityScopeV1049(entity);
    if(!vis.playerIds.length&&!vis.campaignIds.length&&!vis.eraIds.length) return false;
    const pid=String(playerId||'');
    if(vis.playerIds.includes(pid)) return true;
    if(isGuestSession()) return vis.playerIds.includes(GUEST_ID)||vis.playerIds.includes('guest');
    const player=App.data.players.get(pid)||null;
    const active=selectedCampaignV1049();
    const campaignIds=new Set(player?campaignIdsForPlayer(player):[]); if(active) campaignIds.add(active);
    if(vis.campaignIds.some(id=>campaignIds.has(String(id)))) return true;
    const eras=new Set(); campaignIds.forEach(id=>{const c=campaignV1049(id);if(c)eras.add(normalizeEraV1049(c.era));});
    return vis.eraIds.some(id=>eras.has(normalizeEraV1049(id)));
  };

  const __loginEraV1049=login;
  login=async function(playerId,pass){
    const campaignId=selectedCampaignV1049(); const campaign=campaignV1049(campaignId); const player=App.data.players.get(playerId);
    if(!campaign||campaign.availableNow===false) throw new Error('Эта кампания сейчас недоступна');
    if(!player||!campaignIdsForPlayer(player).includes(campaignId)) throw new Error('Персонаж не относится к выбранной кампании');
    App.ui.selectedCampaignId=campaignId; applyEraThemeV1049(campaign);
    await __loginEraV1049(playerId,pass);
    App.session={...(App.session||{}),campaignId,era:normalizeEraV1049(campaign.era)};
    await storageSet(KEYS.session,App.session);
    setTopbar($('#screen-title')?.textContent||'ВЕБ-КЛИЕНТ',$('#screen-subtitle')?.textContent||'');
  };

  const __loginGuestEraV1049=loginGuest;
  loginGuest=async function(){
    const selected=selectedCampaignV1049(); const campaign=campaignV1049(selected); if(campaign)applyEraThemeV1049(campaign);
    await __loginGuestEraV1049();
    App.session={...(App.session||{}),campaignId:selected||'',era:campaign?normalizeEraV1049(campaign.era):'technological'};
    await storageSet(KEYS.session,App.session);
  };

  const __loadLocalStateEraV1049=loadLocalState;
  loadLocalState=async function(){ await __loadLocalStateEraV1049(); if(App.session?.campaignId)App.ui.selectedCampaignId=String(App.session.campaignId); };

  const __setTopbarEraV1049=setTopbar;
  setTopbar=function(title,subtitle){
    __setTopbarEraV1049(title,subtitle);
    const c=campaignV1049(selectedCampaignV1049());
    const label=$('#campaign-label');
    if(label&&c) label.textContent=`${c.name||c.id} · ${eraDefV1049(c.era).short}`;
  };



  // v1.0.52 registration, origins, approval state and DM full visibility
  const ABILITIES_V1052 = [
    { key:'strength', label:'Сила', short:'СИЛ' },
    { key:'dexterity', label:'Ловкость', short:'ЛОВ' },
    { key:'intelligence', label:'Интеллект', short:'ИНТ' },
    { key:'endurance', label:'Выносливость', short:'ВЫН' },
    { key:'will', label:'Воля', short:'ВОЛ' },
    { key:'glory', label:'Слава', short:'СЛА' }
  ];
  function approvedPlayerV1052(player={}) {
    return String(player.role||'').toLowerCase()==='gm' || String(player.approvalStatus||'approved').toLowerCase()==='approved';
  }
  function socialOriginsV1052() { return App.data.socialOrigins instanceof Map ? App.data.socialOrigins : new Map(); }
  function geographicOriginsV1052() { return App.data.geographicOrigins instanceof Map ? App.data.geographicOrigins : new Map(); }
  function originBonusMapV1052(origin={}) { return Object.fromEntries(ABILITIES_V1052.map(row=>[row.key,Number(origin?.abilityBonuses?.[row.key]||0)])); }
  function playerOriginBonusesV1052(player={}) {
    const out=Object.fromEntries(ABILITIES_V1052.map(row=>[row.key,0]));
    [socialOriginsV1052().get(String(player.socialOriginId||'')),geographicOriginsV1052().get(String(player.geographicOriginId||''))].filter(Boolean).forEach(origin=>ABILITIES_V1052.forEach(row=>{out[row.key]+=Number(origin?.abilityBonuses?.[row.key]||0);}));
    return out;
  }
  function effectiveAbilitiesV1052(player={}) {
    const base=player.abilityBase&&typeof player.abilityBase==='object'?player.abilityBase:(player.abilities||{});
    const bonus=playerOriginBonusesV1052(player);
    return Object.fromEntries(ABILITIES_V1052.map(row=>[row.key,Number(base?.[row.key]||0)+Number(bonus[row.key]||0)]));
  }
  function normalizedItemTypeV1052(item={}) {
    const type=String(item.type||'').toLowerCase();
    const tags=Array.isArray(item.tags)?item.tags.map(tag=>String(tag||'').trim().toLowerCase()):[];
    if(['stock','stocks','share','shares'].includes(type)||String(item.id||'').toLowerCase().startsWith('stock_')||/^акции(?:\s|$)/i.test(String(item.name||'').trim())||tags.some(tag=>['акции','stock','stocks','share','shares'].includes(tag)))return'stock';
    return ['weapon','shield','grenade','turret','drone','armor','implant'].includes(type)?type:'gear';
  }
  function effectiveArmorClassV1052(player={}) {
    const armorId=String(player?.equipmentSlots?.armor||'');
    const armor=App.data.items.get(armorId);
    if(armor&&normalizedItemTypeV1052(armor)==='armor'&&Number(armor.armorClass||0)>0)return Number(armor.armorClass);
    return Number(player?.stats?.baseArmorClass||10);
  }
  function visibleOriginsV1052(map) { return Array.from(map.values()).sort((a,b)=>slugText(a.name||a.id).localeCompare(slugText(b.name||b.id),'ru')); }

  const __compileDataV1052=compileData;
  compileData=function(snapshot,playerRows,chatRows,combatRuntime){
    const result=__compileDataV1052(snapshot,playerRows,chatRows,combatRuntime);
    const world=snapshot?.world_json||{};
    App.data.socialOrigins=new Map(Object.entries(world.socialOrigins?.SOCIAL_ORIGINS||{}).map(([id,value])=>[id,deep(value)]));
    App.data.geographicOrigins=new Map(Object.entries(world.geographicOrigins?.GEOGRAPHIC_ORIGINS||{}).map(([id,value])=>[id,deep(value)]));
    App.data.players.forEach(player=>{
      if(!player.approvalStatus)player.approvalStatus=String(player.role||'').toLowerCase()==='gm'?'approved':'approved';
      if(!player.stats)player.stats={};
      if(player.stats.baseArmorClass==null)player.stats.baseArmorClass=10;
      if(!player.abilityBase)player.abilityBase=deep(player.abilities||{});
      player.abilities=effectiveAbilitiesV1052(player);
      player.stats.armorClass=effectiveArmorClassV1052(player);
      if(!Array.isArray(player.installedImplantIds))player.installedImplantIds=[];
    });
    return result;
  };

  campaignOptionsMarkup=function(){
    const selected=selectedCampaignV1049();
    const rows=availableCampaignsV1049();
    return rows.map(row=>`<option value="${esc(row.id)}" ${row.id===selected?'selected':''}>${esc(row.name||row.id)}</option>`).join('')||'<option value="">Нет доступных кампаний</option>';
  };

  renderLogin=function(){
    const campaignSelect=$('#login-campaign');
    const playerSelect=$('#login-player');
    if(!playerSelect)return;
    const campaigns=availableCampaignsV1049();
    let selected=selectedCampaignV1049();
    if(!campaigns.some(c=>c.id===selected))selected=campaigns[0]?.id||'';
    App.ui.selectedCampaignId=selected;
    if(campaignSelect){campaignSelect.innerHTML=campaignOptionsMarkup();if(selected)campaignSelect.value=selected;campaignSelect.disabled=!campaigns.length;}
    const hint=$('#login-campaign-hint');if(hint)hint.textContent='';
    const campaign=campaignV1049(selected);if(campaign)applyEraThemeV1049(campaign);else applyEraThemeV1049('technological');
    const players=Array.from(App.data.players.values())
      .filter(player=>String(player.role||'').toLowerCase()!=='guest')
      .filter(approvedPlayerV1052)
      .filter(player=>String(player.role||'').toLowerCase()==='gm'||(selected&&campaignIdsForPlayer(player).includes(selected)))
      .sort((a,b)=>slugText(a.displayName||a.id).localeCompare(slugText(b.displayName||b.id),'ru'));
    if(!selected||!players.length){playerSelect.innerHTML=`<option value="">${selected?'Нет доступных персонажей':'Нет доступных кампаний'}</option>`;$('#login-preview').innerHTML='<div class="muted">Для входа доступны только персонажи активных кампаний, одобренные ДМом.</div>';return;}
    const saved=App.session?.campaignId===selected&&App.session?.userId&&players.some(p=>p.id===App.session.userId)?App.session.userId:players[0].id;
    playerSelect.innerHTML=players.map(player=>`<option value="${esc(player.id)}">${esc(player.displayName||player.shortName||player.id)}</option>`).join('');
    playerSelect.value=saved;renderLoginPreview();
  };

  const __visibleForPlayerV1052=visibleForPlayer;
  visibleForPlayer=function(entity,playerId){
    const player=App.data.players.get(String(playerId||''));
    if(String(App.session?.role||'').toLowerCase()==='gm'||String(player?.role||'').toLowerCase()==='gm')return true;
    return __visibleForPlayerV1052(entity,playerId);
  };

  function geographicOriginAccessWebV1061(player={}) {
    const origin=geographicOriginsV1052().get(String(player.geographicOriginId||''))||{};
    const planetIds=Array.from(new Set([...(origin.linkedPlanetIds||[]),...(origin.grantedPlanetIds||[])].map(String).filter(Boolean)));
    const systemIds=new Set([...(origin.grantedSystemIds||[])].map(String).filter(Boolean));
    App.data.systems.forEach(system=>{
      if((system.planetIds||[]).some(id=>planetIds.includes(String(id))))systemIds.add(String(system.id||''));
    });
    return {planetIds:new Set(planetIds),systemIds};
  }
  const __visibleForPlayerV1061=visibleForPlayer;
  visibleForPlayer=function(entity,playerId){
    const player=App.data.players.get(String(playerId||''));
    if(player&&String(player.role||'').toLowerCase()!=='gm'&&String(player.role||'').toLowerCase()!=='guest'){
      const access=geographicOriginAccessWebV1061(player);
      const entityId=String(entity?.id||'');
      if(entityId&&App.data.planets.has(entityId)&&access.planetIds.has(entityId))return true;
      if(entityId&&App.data.systems.some(system=>String(system.id||'')===entityId)&&access.systemIds.has(entityId))return true;
    }
    return __visibleForPlayerV1061(entity,playerId);
  };

  sessionCampaignAllowedV1049=function(){
    if(!App.session?.userId)return false;
    if(String(App.session.role||'').toLowerCase()==='guest')return true;
    const player=App.data.players.get(App.session.userId);
    const campaignId=selectedCampaignV1049();const campaign=campaignV1049(campaignId);
    if(!player||!campaign||campaign.availableNow===false||!approvedPlayerV1052(player))return false;
    if(String(player.role||'').toLowerCase()==='gm')return true;
    return campaignIdsForPlayer(player).includes(campaignId);
  };

  login=async function(playerId,pass){
    const player=App.data.players.get(playerId);if(!player)throw new Error('Персонаж не найден');
    const campaignId=selectedCampaignV1049();const campaign=campaignV1049(campaignId);
    if(!campaign||campaign.availableNow===false)throw new Error('Эта кампания сейчас недоступна');
    if(!approvedPlayerV1052(player))throw new Error(String(player.approvalStatus||'')==='pending'?'Анкета ещё ожидает одобрения ДМа':'Анкета персонажа отклонена');
    if(String(player.role||'').toLowerCase()!=='gm'&&!campaignIdsForPlayer(player).includes(campaignId))throw new Error('Персонаж не относится к выбранной кампании');
    const auth = await authenticatePlayerV212(playerId, pass);
    App.ui.selectedCampaignId=campaignId;applyEraThemeV1049(campaign);
    App.session={authTokenV212:auth.token,userId:playerId,role:player.role==='guest'?'guest':auth.dm?'gm':'player',loggedInAt:new Date().toISOString(),campaignId,era:normalizeEraV1049(campaign.era)};
    if(RUNTIME.cloudOnly&&App.rememberLogin)await setRememberLogin(true,{extend:true});
    await storageSet(KEYS.session,App.session);openBoot('app');App.ui.screen='home';renderCurrentScreen();startRealtimeSync();scheduleStartupContext();notify(`Вход выполнен: ${player.displayName||player.id}`,'ok');
  };

  const __renderProfileV1052=renderProfile;
  renderProfile=function(){
    const result=__renderProfileV1052();
    const player=currentPlayer();const root=$('#screen-profile');if(!player||!root)return result;
    const statGrid=root.querySelector('.stat-grid');
    if(statGrid&&!statGrid.querySelector('[data-ac-v1052]'))statGrid.insertAdjacentHTML('beforeend',`<div class="stat" data-ac-v1052><div class="data-label">КБ</div><div class="data-value">${effectiveArmorClassV1052(player)}</div></div>`);
    const card=root.querySelector('.profile-card');
    if(card&&!card.querySelector('[data-origin-v1052]')){
      const social=socialOriginsV1052().get(String(player.socialOriginId||''));const geo=geographicOriginsV1052().get(String(player.geographicOriginId||''));
      card.insertAdjacentHTML('beforeend',`<div class="divider"></div><div class="info-grid" data-origin-v1052><div class="info-card"><div class="k">Профессия</div><div class="v">${esc(social?.name||'Не выбрана')}</div></div><div class="info-card"><div class="k">Происхождение</div><div class="v">${esc(geo?.name||'Не выбрано')}</div></div></div>`);
    }
    if(!root.querySelector('[data-implants-v1052]')){
      const installed=(player.installedImplantIds||[]).map(id=>App.data.items.get(String(id))).filter(Boolean).filter(item=>normalizedItemTypeV1052(item)==='implant');
      root.insertAdjacentHTML('beforeend',`<section class="panel" data-implants-v1052><div class="section-head"><div><div class="eyebrow">ИМПЛАНТЫ</div><div class="section-title">Установленные импланты</div></div></div>${installed.length?`<div class="info-grid">${installed.map(item=>{const req=item.requirements||{};const reqText=ABILITIES_V1052.filter(row=>Number(req[row.key]||0)>0).map(row=>`${row.short} ${Number(req[row.key])}`).join(' · ')||'нет';return `<div class="info-card"><div class="k">${esc(item.name||item.id)}</div><div class="v">${Number(item.energyRequired||0)} эн.</div><div class="muted">Требования: ${esc(reqText)}</div></div>`;}).join('')}</div>`:'<div class="muted">Нет установленных имплантов.</div>'}</section>`);
    }
    if(String(App.session?.role||'').toLowerCase()==='gm'&&!root.querySelector('[data-pending-applications-v1052]')){
      const pending=Array.from(App.data.players.values()).filter(p=>String(p.role||'').toLowerCase()!=='gm'&&String(p.approvalStatus||'approved').toLowerCase()==='pending').sort((a,b)=>slugText(a.displayName||a.id).localeCompare(slugText(b.displayName||b.id),'ru'));
      const inboxError=String(App.ui.applicationInboxError||'').trim();
      root.insertAdjacentHTML('beforeend',`<section class="panel" data-pending-applications-v1052><div class="section-head"><div><div class="eyebrow">ЗАЯВКИ ПЕРСОНАЖЕЙ</div><div class="section-title">Заявки персонажей</div></div><span class="chip">${pending.length}</span></div>${inboxError?`<div class="notice err">Серверный журнал анкет недоступен: ${esc(inboxError)}. Установите серверный модуль версии 1.0.93.</div>`:pending.length?`<div class="stack">${pending.map(p=>`<div class="info-card application-card-v1052"><div><div class="v">${esc(p.displayName||p.id)}</div><div class="muted">${esc((campaignIdsForPlayer(p).map(id=>App.data.campaigns.get(id)?.name||id).filter(Boolean).join(', '))||'Кампания не указана')}</div></div><div class="row"><button class="primary small" type="button" data-web-approval-v1052="approved" data-player-id="${esc(p.id)}">ОДОБРИТЬ</button><button class="ghost-btn small" type="button" data-web-approval-v1052="rejected" data-player-id="${esc(p.id)}">ОТКЛОНИТЬ</button></div></div>`).join('')}</div>`:'<div class="muted">Новых заявок нет.</div>'}</section>`);
    }
    return result;
  };

  async function setPlayerApprovalV1052(playerId,status){
    if(String(App.session?.role||'').toLowerCase()!=='gm')throw new Error('Требуется профиль ДМа');
    const id=String(playerId||'');const current=App.data.players.get(id);if(!current)throw new Error('Анкета не найдена');
    const saved=await apiReviewPlayerApplication(App.config,id,status,App.session.userId||'gm');
    App.data.playerRows.set(id,saved);App.data.players=buildPlayerMap(App.cache.snapshot,Array.from(App.data.playerRows.values()));
    await saveCache();renderCurrentScreen();renderLogin();notify(status==='approved'?'Персонаж одобрен':'Анкета отклонена','ok');
  }
  document.addEventListener('click',async event=>{const btn=event.target?.closest?.('[data-web-approval-v1052]');if(!btn)return;btn.disabled=true;try{await setPlayerApprovalV1052(btn.dataset.playerId,btn.dataset.webApprovalV1052);}catch(error){notify(error.message,'err');btn.disabled=false;}});

  function originBonusBadgesWebV1054(origin={}){
    const bonuses=originBonusMapV1052(origin);const rows=ABILITIES_V1052.filter(row=>Number(bonuses[row.key]||0)!==0).map(row=>`<span class="origin-bonus-v1054 ${Number(bonuses[row.key])>0?'positive':'negative'}">${esc(row.short)} ${Number(bonuses[row.key])>0?'+':''}${Number(bonuses[row.key])}</span>`);
    return rows.length?rows.join(''):'<span class="origin-bonus-v1054 neutral">Без модификаторов</span>';
  }
  function geoTypeLabelWebV1054(type){return({city:'Город',planet:'Планета',region:'Регион / область',station:'Станция',colony:'Колония / поселение',other:'Место происхождения'})[String(type||'other')]||'Место происхождения';}
  function registrationOriginCardsWebV1054(map,fieldName,kind){
    const rows=visibleOriginsV1052(map);if(!rows.length)return'<div class="origin-empty-v1054">ДМ ещё не добавил варианты для выбора.</div>';
    return `<div class="origin-choice-grid-v1054">${rows.map(origin=>{const image=String(origin.image||origin.imageLocal||'').trim();const kicker=kind==='profession'?'ПРОФЕССИЯ':geoTypeLabelWebV1054(origin.locationType);const accessPlanets=kind==='geographic'?[...(origin.linkedPlanetIds||[]),...(origin.grantedPlanetIds||[])].map(id=>App.data.planets.get(String(id))?.name||String(id)).filter(Boolean):[];return `<label class="origin-choice-card-v1054"><input type="radio" name="${fieldName}" value="${esc(origin.id)}" required /><div class="origin-choice-media-v1054">${image?`<img src="${esc(image)}" alt="" />`:`<div class="origin-choice-placeholder-v1054">${kind==='profession'?'ПРОФЕССИЯ':'ПРОИСХОЖДЕНИЕ'}</div>`}</div><div class="origin-choice-body-v1054"><div class="origin-choice-kicker-v1054">${esc(kicker)}</div><div class="origin-choice-title-v1054">${esc(origin.name||origin.id)}</div><div class="origin-choice-description-v1054">${esc(origin.description||'Описание пока не заполнено ДМом.')}</div>${accessPlanets.length?`<div class="muted origin-access-note-v1061">Доступ: ${esc(Array.from(new Set(accessPlanets)).join(' · '))}</div>`:''}<div class="origin-bonuses-v1054">${originBonusBadgesWebV1054(origin)}</div><div class="origin-select-indicator-v1054">ВЫБРАТЬ</div></div></label>`;}).join('')}</div>`;
  }
  const CHARACTER_CREATION_BUDGET_V1066=10;
  function creationEraWebV1066(value){const raw=String(value||'').trim().toLowerCase();if(/сред|mediev|feudal|ancient/.test(raw))return'medieval';if(/индустр|industrial|steam|diesel|analog/.test(raw))return'industrial';return'technological';}
  function creationCostWebV1066(entity={}){entity=entity||{};return clamp(Math.max(0,Number(entity.creationCost??entity.characterCreationCost??0)),0,CHARACTER_CREATION_BUDGET_V1066);}
  function creationVisibilityWebV1066(entity={}){const vis=entity?.visibility&&typeof entity.visibility==='object'?entity.visibility:{};const uniq=v=>Array.from(new Set((Array.isArray(v)?v:[]).map(x=>String(x?.id||x?.campaignId||x||'').trim()).filter(Boolean)));return{playerIds:uniq(vis.playerIds),campaignIds:uniq(vis.campaignIds||vis.campaigns),eraIds:uniq(vis.eraIds||vis.eras||vis.epochs)};}
  function creationOptionAvailableWebV1066(entity={},campaign=null){
    if(!entity||!campaign||entity.availableNow===false||entity.available===false)return false;
    const vis=creationVisibilityWebV1066(entity);const campaignId=String(campaign.id||'');const era=creationEraWebV1066(campaign.era||campaign.epoch||campaign.theme);
    const campaignMatch=vis.campaignIds.includes(campaignId);const eraMatch=vis.eraIds.map(creationEraWebV1066).includes(era);
    if(vis.campaignIds.length||vis.eraIds.length)return campaignMatch||eraMatch;
    if(vis.playerIds.length)return false;
    return true;
  }
  function creationOriginRowsWebV1066(map,campaign){return Array.from(map.values()).filter(origin=>creationOptionAvailableWebV1066(origin,campaign)).sort((a,b)=>slugText(a.name||a.id).localeCompare(slugText(b.name||b.id),'ru'));}
  function registrationOriginCardsWebV1066(map,fieldName,kind,campaign){
    const rows=creationOriginRowsWebV1066(map,campaign);if(!rows.length)return'<div class="origin-empty-v1054">Для выбранной кампании нет доступных вариантов.</div>';
    return `<div class="origin-choice-grid-v1054">${rows.map(origin=>{const image=String(origin.image||origin.imageLocal||'').trim();const kicker=kind==='profession'?'ПРОФЕССИЯ':geoTypeLabelWebV1054(origin.locationType);const accessPlanets=kind==='geographic'?[...(origin.linkedPlanetIds||[]),...(origin.grantedPlanetIds||[])].map(id=>App.data.planets.get(String(id))?.name||String(id)).filter(Boolean):[];return `<label class="origin-choice-card-v1054 creation-choice-card-v1066"><input type="radio" name="${fieldName}" value="${esc(origin.id)}" required /><div class="origin-choice-media-v1054">${image?`<img src="${esc(image)}" alt="" />`:`<div class="origin-choice-placeholder-v1054">${kind==='profession'?'ПРОФЕССИЯ':'ПРОИСХОЖДЕНИЕ'}</div>`}</div><div class="origin-choice-body-v1054"><div class="origin-choice-kicker-v1054">${esc(kicker)}</div><div class="origin-choice-title-v1054">${esc(origin.name||origin.id)}</div><div class="creation-cost-badge-v1066">${creationCostWebV1066(origin)} ОЧК.</div><div class="origin-choice-description-v1054">${esc(origin.description||'Описание пока не заполнено ДМом.')}</div>${accessPlanets.length?`<div class="muted origin-access-note-v1061">Доступ: ${esc(Array.from(new Set(accessPlanets)).join(' · '))}</div>`:''}<div class="origin-bonuses-v1054">${originBonusBadgesWebV1054(origin)}</div><div class="origin-select-indicator-v1054">ВЫБРАТЬ</div></div></label>`;}).join('')}</div>`;
  }
  function startingEquipmentRowsWebV1066(campaign){return Array.from(App.data.items.values()).filter(item=>(item.availableAsStarting===true||String(item.availableAsStarting||'').toLowerCase()==='true')&&creationOptionAvailableWebV1066(item,campaign)).sort((a,b)=>slugText(a.name||a.id).localeCompare(slugText(b.name||b.id),'ru'));}
  function startingEquipmentTypeWebV1066(item={}){const type=normalizedItemTypeV1052(item);return({weapon:'Оружие',shield:'Щиты',grenade:'Граната',turret:'Турель',drone:'Дрон',armor:'Броня',implant:'Имплант',stock:'Акции'})[type]||'Снаряжение';}
  function startingEquipmentCardsWebV1066(campaign){const rows=startingEquipmentRowsWebV1066(campaign);if(!rows.length)return'<div class="origin-empty-v1054">Для этой кампании нет предметов, отмеченных как стартовые.</div>';return `<div class="starting-equipment-grid-v1066">${rows.map(item=>`<div class="starting-equipment-card-v1066" data-registration-equipment-card-v1072 data-item-id="${esc(item.id)}" role="button" tabindex="0" aria-pressed="false"><input type="checkbox" name="startingEquipmentIds" value="${esc(item.id)}" hidden /><div class="starting-equipment-image-v206">${renderEntityThumb(item)}</div><span class="starting-equipment-copy-v1066"><b>${esc(item.name||item.id)}</b><small>${esc(startingEquipmentTypeWebV1066(item))}</small></span><span class="creation-cost-badge-v1066">${creationCostWebV1066(item)} ОЧК.</span><span class="starting-equipment-selected-v1072">ВЫБРАНО</span></div>`).join('')}</div>`;}
  function openStartingEquipmentModalWebV1072(itemId){const form=document.getElementById('register-form-v1052');const item=App.data.items.get(String(itemId||''));const input=form?.querySelector(`[name="startingEquipmentIds"][value="${CSS.escape(String(itemId||''))}"]`);if(!item||!input)return;openProfileItemModalV1060(item.id,{label:'Стартовое снаряжение',registrationEquipment:true,selected:Boolean(input.checked),creationCost:creationCostWebV1066(item)});}
  function creationSelectionWebV1066(form){const campaignId=String(form?.elements?.campaignId?.value||'');const campaign=campaignV1049(campaignId);const socialId=String(form?.querySelector('[name="socialOriginId"]:checked')?.value||'');const geoId=String(form?.querySelector('[name="geographicOriginId"]:checked')?.value||'');const profession=socialOriginsV1052().get(socialId)||null;const geographic=geographicOriginsV1052().get(geoId)||null;const equipmentIds=Array.from(new Set(Array.from(form?.querySelectorAll('[name="startingEquipmentIds"]:checked')||[]).map(n=>String(n.value)).filter(Boolean)));const equipment=equipmentIds.map(id=>App.data.items.get(id)).filter(Boolean);const total=creationCostWebV1066(profession)+creationCostWebV1066(geographic)+equipment.reduce((sum,item)=>sum+creationCostWebV1066(item),0);return{campaign,profession,geographic,equipment,equipmentIds,total};}
  function updateCreationBudgetWebV1066(form){if(!form)return;const selection=creationSelectionWebV1066(form);const node=form.querySelector('[data-creation-budget-v1066]');const submit=form.querySelector('[type="submit"]');const remaining=CHARACTER_CREATION_BUDGET_V1066-selection.total;form.querySelectorAll('[data-registration-equipment-card-v1072]').forEach(card=>{const input=card.querySelector('[name="startingEquipmentIds"]');card.setAttribute('aria-pressed',String(Boolean(input?.checked)));});if(node){node.textContent=`Потрачено: ${selection.total} / ${CHARACTER_CREATION_BUDGET_V1066} · ${remaining>=0?`Осталось: ${remaining}`:`ПЕРЕРАСХОД: ${Math.abs(remaining)}`}`;node.classList.toggle('over-budget',remaining<0);}if(submit)submit.disabled=remaining<0;window.GRPGRegistrationLoadoutV179?.refresh(form);}
  function refreshRegistrationChoicesWebV1066(form){if(!form)return;const campaign=campaignV1049(String(form.elements?.campaignId?.value||''))||availableCampaignsV1049()[0]||null;const prevSocial=form.querySelector('[name="socialOriginId"]:checked')?.value||'';const prevGeo=form.querySelector('[name="geographicOriginId"]:checked')?.value||'';const prevItems=new Set(Array.from(form.querySelectorAll('[name="startingEquipmentIds"]:checked')).map(n=>n.value));const p=form.querySelector('[data-registration-professions-v1066]'),g=form.querySelector('[data-registration-origins-v1066]'),e=form.querySelector('[data-registration-equipment-v1066]');if(p)p.innerHTML=registrationOriginCardsWebV1066(socialOriginsV1052(),'socialOriginId','profession',campaign);if(g)g.innerHTML=registrationOriginCardsWebV1066(geographicOriginsV1052(),'geographicOriginId','geographic',campaign);if(e)e.innerHTML=startingEquipmentCardsWebV1066(campaign);if(prevSocial){const x=form.querySelector(`[name="socialOriginId"][value="${CSS.escape(prevSocial)}"]`);if(x)x.checked=true;}if(prevGeo){const x=form.querySelector(`[name="geographicOriginId"][value="${CSS.escape(prevGeo)}"]`);if(x)x.checked=true;}prevItems.forEach(id=>{const x=form.querySelector(`[name="startingEquipmentIds"][value="${CSS.escape(id)}"]`);if(x)x.checked=true;});updateCreationBudgetWebV1066(form);}
  function validateRegistrationSelectionWebV1066(form){const sel=creationSelectionWebV1066(form);if(!sel.campaign||sel.campaign.availableNow===false)return{ok:false,message:'Кампания недоступна.',...sel};if(!sel.profession||!creationOptionAvailableWebV1066(sel.profession,sel.campaign))return{ok:false,message:'Выберите доступную профессию.',...sel};if(!sel.geographic||!creationOptionAvailableWebV1066(sel.geographic,sel.campaign))return{ok:false,message:'Выберите доступное происхождение.',...sel};if(sel.equipment.some(item=>!(item.availableAsStarting===true||String(item.availableAsStarting||'').toLowerCase()==='true')||!creationOptionAvailableWebV1066(item,sel.campaign)))return{ok:false,message:'Список стартового снаряжения изменился. Выберите предметы заново.',...sel};if(sel.total>CHARACTER_CREATION_BUDGET_V1066)return{ok:false,message:`Превышен бюджет создания: ${sel.total} / ${CHARACTER_CREATION_BUDGET_V1066}.`,...sel};const loadout=window.GRPGRegistrationLoadoutV179?.player(form),starter=loadout?buildInventoryLayoutWebV1067(loadout):null;if(!starter)return{ok:false,message:'Не удалось подготовить стартовый инвентарь.',...sel};if(starter.weight>starter.user.carryWeightMax+1e-9)return{ok:false,message:`Стартовое снаряжение слишком тяжёлое: ${starter.weight.toFixed(1)} / ${starter.user.carryWeightMax}.`,...sel};if(starter.overflow.length)return{ok:false,message:'Стартовое снаряжение не помещается в инвентарь. Проверьте экипировку и рюкзак.',...sel};return{ok:true,...sel,loadout};}

  function registrationMarkupV1052(){
    const campaigns=availableCampaignsV1049();const preferred=String(App.ui?.selectedCampaignId||selectedCampaignV1049()||'');const campaign=campaigns.find(c=>String(c.id)===preferred)||campaigns[0]||null;
    return `<div class="registration-window-v1054" role="dialog" aria-modal="true" aria-labelledby="register-title-v1054"><div class="registration-card-v1052"><div class="registration-sticky-head-v1054 section-head"><div><div class="eyebrow">АНКЕТА ПЕРСОНАЖА</div><div class="section-title" id="register-title-v1054">Регистрация нового персонажа</div><div class="muted">Бюджет создания — максимум ${CHARACTER_CREATION_BUDGET_V1066} очков. Профессия, происхождение и стартовые предметы складываются.</div></div><button class="ghost-btn" type="button" id="register-close-v1052">Закрыть</button></div>
      <form id="register-form-v1052" class="form stack-lg registration-form-v1054"><div class="creation-budget-v1066" data-creation-budget-v1066>Потрачено: 0 / ${CHARACTER_CREATION_BUDGET_V1066} · Осталось: ${CHARACTER_CREATION_BUDGET_V1066}</div><section class="registration-section-v1054"><div class="section-title">Основные данные</div><label class="field"><span>Игровая кампания</span><select class="input" name="campaignId" required>${campaigns.map(c=>`<option value="${esc(c.id)}" ${campaign?.id===c.id?'selected':''}>${esc(c.name||c.id)}</option>`).join('')}</select></label><div class="form-grid-v1052"><label class="field"><span>Имя</span><input class="input" name="displayName" maxlength="80" required /></label><label class="field"><span>Фото персонажа</span><input class="input" name="photo" type="file" accept="image/png,image/jpeg,image/webp,image/gif" /></label></div><label class="field"><span>Описание персонажа</span><textarea class="input area registration-description-v1054" name="description" maxlength="12000" placeholder="Внешность, история, важные детали биографии…"></textarea></label></section>
      <section class="registration-section-v1054"><div class="section-title">Личность</div><div class="form-grid-v1066"><label class="field"><span>Черта характера</span><textarea class="input area" name="personalityTrait" maxlength="3000"></textarea></label><label class="field"><span>Идеал</span><textarea class="input area" name="ideal" maxlength="3000"></textarea></label><label class="field"><span>Слабость</span><textarea class="input area" name="weakness" maxlength="3000"></textarea></label></div></section>
      <section class="registration-section-v1054"><div class="section-title">Профессия</div><p class="muted">Показываются только варианты, доступные выбранной кампании или её эпохе.</p><div data-registration-professions-v1066>${registrationOriginCardsWebV1066(socialOriginsV1052(),'socialOriginId','profession',campaign)}</div></section>
      <section class="registration-section-v1054"><div class="section-title">Происхождение</div><p class="muted">Происхождением может быть город, регион, станция, колония или целая планета.</p><div data-registration-origins-v1066>${registrationOriginCardsWebV1066(geographicOriginsV1052(),'geographicOriginId','geographic',campaign)}</div></section>
      <section class="registration-section-v1054"><div class="section-title">Стартовое снаряжение</div><p class="muted">Можно выбрать несколько предметов. Показываются только предметы с флагом «Доступен как стартовое», доступные кампании или её эпохе.</p><div data-registration-equipment-v1066>${startingEquipmentCardsWebV1066(campaign)}</div></section>
      <section class="registration-section-v1054"><div class="section-title">Доступ</div><div class="form-grid-v1052"><label class="field"><span>Пароль персонажа</span><input class="input" name="pass" type="password" minlength="8" required autocomplete="new-password" /></label><label class="field"><span>Повторите пароль</span><input class="input" name="pass2" type="password" minlength="4" required autocomplete="new-password" /></label></div></section>
      <div class="registration-submit-v1054"><button class="primary" type="submit">ОТПРАВИТЬ АНКЕТУ ДМУ</button><div class="status-line muted" id="register-status-v1052"></div></div></form></div></div>`;
  }
  async function resizeRegistrationPhotoV1052(file){
    if(!file||!file.size)return '';
    if(file.size>20*1024*1024)throw new Error('Фото для анкеты должно быть меньше 20 МБ');
    const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Не удалось прочитать фото'));reader.readAsDataURL(file);});
    const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Не удалось декодировать фото'));img.src=dataUrl;});
    const max=640;const scale=Math.min(1,max/Math.max(image.width||1,image.height||1));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/webp',0.82);
  }
  function openRegistrationV1052(){const panel=$('#registration-panel-v1052');if(!panel)return;if(panel.parentElement!==document.body)document.body.appendChild(panel);panel.innerHTML=registrationMarkupV1052();panel.classList.remove('hidden');document.body.classList.add('registration-open-v1054');window.GRPGRegistrationLoadoutV179?.refresh(panel.querySelector('form'));}
  function closeRegistrationV1052(){closeProfileItemModalV1060();const panel=$('#registration-panel-v1052');if(panel){panel.classList.add('hidden');panel.innerHTML='';document.body.classList.remove('registration-open-v1054');}}
  document.addEventListener('click',event=>{
    if(event.target?.id==='register-open-v1052')openRegistrationV1052();
    const equipmentCard=event.target?.closest?.('[data-registration-equipment-card-v1072]');
    if(equipmentCard&&equipmentCard.closest('#registration-panel-v1052')){event.preventDefault();openStartingEquipmentModalWebV1072(equipmentCard.dataset.itemId);return;}
    const equipmentSelect=event.target?.closest?.('[data-registration-equipment-select-v1072]');
    if(equipmentSelect){const form=document.getElementById('register-form-v1052');const itemId=String(equipmentSelect.dataset.itemId||'');const input=form?.querySelector(`[name="startingEquipmentIds"][value="${CSS.escape(itemId)}"]`);if(input){input.checked=!input.checked;input.dispatchEvent(new Event('change',{bubbles:true}));}closeProfileItemModalV1060();return;}
    if(event.target?.closest?.('#register-close-v1052'))closeRegistrationV1052();
  });
  document.addEventListener('change',event=>{const form=event.target?.closest?.('#register-form-v1052');if(!form)return;if(event.target?.name==='campaignId')refreshRegistrationChoicesWebV1066(form);else if(['socialOriginId','geographicOriginId','startingEquipmentIds'].includes(String(event.target?.name||'')))updateCreationBudgetWebV1066(form);});
  document.addEventListener('keydown',event=>{const card=event.target?.closest?.('[data-registration-equipment-card-v1072]');if(card&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openStartingEquipmentModalWebV1072(card.dataset.itemId);return;}if(event.key==='Escape'&&App.ui.profileItemModal?.registrationEquipment){closeProfileItemModalV1060();return;}});
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && document.getElementById('profile-item-modal-v1060')) closeProfileItemModalV1060(); });
  document.addEventListener('submit',async event=>{
    if(event.target?.id!=='register-form-v1052')return;event.preventDefault();
    const form=event.target;const fd=new FormData(form);const status=form.querySelector('#register-status-v1052');const campaignId=String(fd.get('campaignId')||'');const campaign=campaignV1049(campaignId);
    if(!campaign||campaign.availableNow===false){status.textContent='Кампания недоступна.';return;}
    const creation=validateRegistrationSelectionWebV1066(form);if(!creation.ok){status.textContent=creation.message;updateCreationBudgetWebV1066(form);return;}
    const pass=String(fd.get('pass')||'');if(pass!==String(fd.get('pass2')||'')){status.textContent='Пароли не совпадают.';return;}
    const name=String(fd.get('displayName')||'').trim();if(!name)return;status.textContent='Отправка анкеты…';
    try{
      const stem=slugText(name).replace(/[^a-zа-яё0-9]+/gi,'_').replace(/^_+|_+$/g,'').toLowerCase()||'player';
      const id=`${stem}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,7)}`;
      const image=await resizeRegistrationPhotoV1052(form.elements.photo?.files?.[0]);
      const baseAbilities=Object.fromEntries(ABILITIES_V1052.map(row=>[row.key,0]));
      const player={id,role:'player',pass,displayName:name,shortName:name,rank:'Новый персонаж',avatarGlyph:name.slice(0,2).toUpperCase(),lore:String(fd.get('description')||'').trim(),notes:'',image,personalityTrait:String(fd.get('personalityTrait')||'').trim(),ideal:String(fd.get('ideal')||'').trim(),weakness:String(fd.get('weakness')||'').trim(),approvalStatus:'pending',allowCrossCampaignDirectMessages:false,applicationSubmittedAt:new Date().toISOString(),campaignIds:[campaignId],socialOriginId:creation.profession.id,geographicOriginId:creation.geographic.id,creationPointsSpent:creation.total,startingEquipmentIds:creation.equipmentIds,credits:0,stats:{hpCurrent:10,hpMax:10,shieldCurrent:0,shieldMax:0,energyCurrent:1,energyMax:1,baseArmorClass:10},abilities:baseAbilities,abilityBase:baseAbilities,equipmentSlots:{primaryWeapon:'',secondaryWeapon:'',armor:''},implantSlotCount:0,implantSlots:[],installedImplantIds:[],inventorySize:12,carryWeightMax:12,inventory:creation.equipmentIds.map(itemId=>({itemId,qty:1,positions:[]})),social:{npcIds:[],orgs:[],reputation:[]},currentPlanetId:'',relatedArticleIds:[],...window.GRPGRegistrationLoadoutV179.payload(creation.loadout)};
      const segments=decomposePlayer(player);const saved=await apiCreatePlayer(App.config,{player_id:id,version:1,updated_by:App.config.deviceLabel||'web-registration',...segments});App.data.playerRows.set(saved.player_id,saved);App.data.players=buildPlayerMap(App.cache.snapshot,Array.from(App.data.playerRows.values()));await saveCache();status.textContent='Анкета сохранена с новым ID и появилась в журнале ДМа. После одобрения персонаж появится во входе.';form.reset();renderLogin();
    }catch(error){status.textContent=`Не удалось отправить анкету: ${error.message}`;}
  });


  // v1.0.62: campaign-wide chat + NPC contacts in Web + GM actor impersonation in campaign channels.
  function logicalCampaignIdV1062() {
    return String(App.session?.campaignId || App.ui?.selectedCampaignId || selectedCampaignV1049() || '').trim();
  }
  function campaignThreadKeyV1062(campaignId = logicalCampaignIdV1062()) {
    return `campaign::${String(campaignId || '').trim()}`;
  }
  function approvedCampaignPlayersV1062(campaignId = logicalCampaignIdV1062()) {
    const id = String(campaignId || '').trim();
    if (!id) return [];
    return Array.from(App.data.players.values())
      .filter(player => String(player.role || '').toLowerCase() !== 'guest')
      .filter(player => approvedPlayerV1052(player))
      .filter(player => String(player.role || '').toLowerCase() === 'gm' || campaignIdsForPlayer(player).includes(id))
      .sort((a,b)=>slugText(a.displayName||a.id).localeCompare(slugText(b.displayName||b.id),'ru'));
  }
  function crossCampaignDirectEnabledV1063(player = {}) {
    return player?.allowCrossCampaignDirectMessages === true || String(player?.allowCrossCampaignDirectMessages || '').toLowerCase() === 'true';
  }
  function canPlayersDirectMessageV1063(sender = currentPlayer(), target = null, campaignId = logicalCampaignIdV1062()) {
    if (!sender || !target) return false;
    if (String(target.role || '').toLowerCase() === 'gm') {
      return String(sender.role || '').toLowerCase() !== 'guest' && approvedPlayerV1052(sender);
    }
    if (String(sender.role || '').toLowerCase() === 'gm') return approvedPlayerV1052(target);
    if (!approvedPlayerV1052(sender) || !approvedPlayerV1052(target)) return false;
    const activeCampaign = String(campaignId || '').trim();
    if (activeCampaign && campaignIdsForPlayer(target).includes(activeCampaign)) return true;
    return crossCampaignDirectEnabledV1063(sender) || crossCampaignDirectEnabledV1063(target);
  }

  function campaignNpcOptionsV1062(player = currentPlayer()) {
    return Array.from(App.data.npcs.values())
      .filter(npc => {
        if (!npc) return false;
        if (String(App.session?.role || '').toLowerCase() === 'gm') return true;
        return npcAllowsPlayerChat(npc) && visibleForPlayer(npc, player?.id || App.session?.userId || '');
      })
      .sort((a,b)=>slugText(a.name||a.id).localeCompare(slugText(b.name||b.id),'ru'));
  }
  function campaignThreadV1062() {
    const campaignId = logicalCampaignIdV1062();
    if (!campaignId || String(App.session?.role || '').toLowerCase() === 'guest') return null;
    const campaign = App.data.campaigns.get(campaignId) || { id: campaignId, name: campaignId };
    const members = approvedCampaignPlayersV1062(campaignId).filter(player => String(player.role || '').toLowerCase() !== 'gm');
    return {
      key: campaignThreadKeyV1062(campaignId),
      label: `Общий чат · ${campaign.name || campaign.id}`,
      type: 'campaign',
      campaignId,
      subtitle: `${members.length} ${members.length === 1 ? 'персонаж' : (members.length >= 2 && members.length <= 4 ? 'персонажа' : 'персонажей')} · ДМ`,
      entity: campaign,
      members
    };
  }

  const __buildThreadsV1062 = buildThreads;
  buildThreads = function() {
    const player = currentPlayer();
    if (!player) return [];
    const campaignId = logicalCampaignIdV1062();
    const rows = [];
    const campaignThread = campaignThreadV1062();
    if (campaignThread) rows.push(campaignThread);

    Array.from(App.data.players.values())
      .filter(other => other && other.id !== player.id && String(other.role || '').toLowerCase() !== 'guest')
      .filter(other => approvedPlayerV1052(other))
      .filter(other => canPlayersDirectMessageV1063(player, other, campaignId))
      .sort((a,b)=>slugText(a.displayName||a.id).localeCompare(slugText(b.displayName||b.id),'ru'))
      .forEach(other => {
        const threadKey = [player.id, other.id].sort().join('__');
        const sameCurrentCampaign = campaignIdsForPlayer(other).includes(campaignId);
        rows.push({ key: threadKey, label: other.displayName || other.id, type: 'direct', otherId: other.id, subtitle: String(other.role || '').toLowerCase() === 'gm' ? 'ДМ' : (sameCurrentCampaign ? (other.rank || 'Игрок') : `${other.rank || 'Игрок'} · другая кампания`), entity: other });
      });

    campaignNpcOptionsV1062(player).forEach(npc => {
      const threadKey = `${npc.id}__${player.id}`;
      rows.push({ key: threadKey, label: npc.name || npc.id, type: 'npc', npcId: npc.id, subtitle: npc.role || 'NPC', entity: npc });
    });
    return rows;
  };

  function campaignMessageActorMarkupV1062(row, selected) {
    const own = String(row.sender_id || '') === String(App.session?.userId || '') && String(row.sender_type || '') !== 'npc';
    const actor = messageActor(row, selected);
    return {
      own,
      actor,
      label: row.author_label || actor?.displayName || actor?.name || (own ? (currentPlayer()?.displayName || 'Ты') : 'Участник')
    };
  }
  function campaignMemberLineV1062(thread) {
    if (!thread || thread.type !== 'campaign') return '';
    const names = (thread.members || []).map(player => player.displayName || player.id).filter(Boolean);
    return `<div class="campaign-chat-members-v1062"><span class="eyebrow">УЧАСТНИКИ</span><span>${esc(names.join(' · ') || 'Пока нет одобренных персонажей')}</span><span>· ДМ</span></div>`;
  }
  function gmCampaignActorSelectV1062(thread) {
    if (String(App.session?.role || '').toLowerCase() !== 'gm' || thread?.type !== 'campaign') return '';
    const gm = currentPlayer();
    const npcs = campaignNpcOptionsV1062(gm);
    return `<label class="field campaign-actor-field-v1062"><span>Писать от лица</span><select class="input" name="actor"><option value="gm:${esc(gm?.id || App.session?.userId || '')}">ДМ · ${esc(gm?.displayName || gm?.shortName || 'Ведущий')}</option>${npcs.map(npc=>`<option value="npc:${esc(npc.id)}">NPC · ${esc(npc.name || npc.id)}</option>`).join('')}</select></label>`;
  }

  const __renderChatV1062 = renderChat;
  renderChat = function() {
    setTopbar('Чат', 'Общий канал кампании, личные диалоги и NPC · PocketBase Realtime');
    const root = $('#screen-chat');
    const threads = buildThreads();
    if (!App.ui.selectedThreadKey || !threads.some(thread => thread.key === App.ui.selectedThreadKey)) {
      App.ui.selectedThreadKey = threads[0]?.key || '';
    }
    const selected = threads.find(thread => thread.key === App.ui.selectedThreadKey) || threads[0] || null;
    const messages = selected ? messagesForThread(selected.key) : [];
    root.innerHTML = `
      <div class="chat-mobile-layout">
        <div class="card chat-active-card" style="padding:16px;">
          <div class="section-head">
            <div class="thread-row compact">
              ${selected ? renderEntityAvatar(selected.entity || {}, selected.label, 'sm') : ''}
              <div><div class="section-title">${esc(selected?.label || 'Канал')}</div><div class="small-note">${esc(selected?.subtitle || '')}</div></div>
            </div>
          </div>
          ${campaignMemberLineV1062(selected)}
          <div class="message-list">
            ${messages.map(row => {
              const meta = campaignMessageActorMarkupV1062(row, selected);
              return `
                <div class="chat-row ${meta.own ? 'own' : ''}">
                  ${renderEntityAvatar(meta.actor || {}, meta.label, 'sm')}
                  <div class="chat-bubble ${meta.own ? 'own' : ''} ${row.sender_type === 'npc' ? 'npc-message-v1062' : ''}">
                    <div class="chat-meta">${esc(meta.label)} · ${formatDate(row.created_at)}</div>
                    <div class="article-body">${normalizeRichHtml(row.body_html || '')}</div>
                  </div>
                </div>
              `;
            }).join('') || '<div class="placeholder">Сообщений ещё нет.</div>'}
          </div>
          ${selected ? `
            <form id="chat-compose-form" class="chat-compose" data-thread-key="${esc(selected.key)}">
              ${gmCampaignActorSelectV1062(selected)}
              <textarea class="textarea" name="body" rows="4" placeholder="${selected.type === 'campaign' ? 'Написать в общий чат кампании...' : selected.type === 'npc' ? 'Написать NPC...' : 'Написать сообщение...'}">${esc(App.ui.chatDrafts[selected.key] || '')}</textarea>
              <button class="primary" type="submit">Отправить</button>
            </form>
          ` : ''}
        </div>
        <div class="thread-list chat-contact-list">
          ${threads.map(thread => {
            const last = messagesForThread(thread.key).slice(-1)[0] || null;
            const eyebrow = thread.type === 'campaign' ? 'КАНАЛ КАМПАНИИ' : (thread.type === 'npc' ? 'ДИАЛОГ С NPC' : 'ЛИЧНЫЙ ДИАЛОГ');
            return `
              <article class="thread-card ${thread.key === selected?.key ? 'active' : ''} ${thread.type === 'campaign' ? 'campaign-thread-card-v1062' : ''}">
                <div class="thread-row">
                  ${renderEntityAvatar(thread.entity || {}, thread.label)}
                  <div class="thread-copy">
                    <div class="eyebrow">${eyebrow}</div>
                    <h3>${esc(thread.label)}</h3>
                    <div class="small-note">${esc(last ? stripHtml(last.body_html || '').slice(0, 82) : (thread.subtitle || 'Без сообщений'))}</div>
                  </div>
                </div>
                <div class="entity-actions"><button class="secondary" type="button" data-action="select-thread" data-thread-key="${esc(thread.key)}">Открыть</button></div>
              </article>
            `;
          }).join('') || '<div class="placeholder">Нет доступных каналов связи.</div>'}
        </div>
      </div>
    `;
  };

  const __sendMessageV1062 = sendMessage;
  sendMessage = async function(form) {
    const threadKey = String(form?.dataset?.threadKey || '');
    const thread = buildThreads().find(item => item.key === threadKey);
    if (!thread) return __sendMessageV1062(form);
    if (thread.type === 'direct') {
      const sender = currentPlayer();
      const target = App.data.players.get(thread.otherId);
      if (!canPlayersDirectMessageV1063(sender, target, logicalCampaignIdV1062())) throw new Error('Личный чат с персонажем другой кампании запрещён его настройками.');
      return __sendMessageV1062(form);
    }
    if (thread.type !== 'campaign') return __sendMessageV1062(form);
    const fd = new FormData(form);
    const body = String(fd.get('body') || '').trim();
    if (!body) return;
    const player = currentPlayer();
    if (!player) throw new Error('Профиль не найден');
    const campaignId = String(thread.campaignId || logicalCampaignIdV1062());
    if (!campaignId) throw new Error('Кампания не выбрана');

    let senderType = 'player';
    let senderId = player.id;
    let npcId = null;
    let authorLabel = player.displayName || player.id;
    if (String(App.session?.role || '').toLowerCase() === 'gm') {
      const actor = String(fd.get('actor') || `gm:${player.id}`);
      if (actor.startsWith('npc:')) {
        const requestedNpcId = actor.slice(4);
        const npc = App.data.npcs.get(requestedNpcId);
        if (!npc) throw new Error('NPC не найден');
        senderType = 'npc';
        senderId = npc.id;
        npcId = npc.id;
        authorLabel = npc.name || npc.id;
      }
    }

    const row = {
      message_id: `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      // Reuse the established PocketBase kind value; campaign identity is the thread_key prefix.
      kind: 'direct',
      thread_key: campaignThreadKeyV1062(campaignId),
      sender_type: senderType,
      sender_id: senderId,
      // Keep recipientPlayerId non-empty for existing PocketBase schemas that mark it required.
      recipient_player_id: player.id,
      npc_id: npcId,
      direct_a: null,
      direct_b: null,
      author_label: authorLabel,
      body_html: `<p>${esc(body)}</p>`
    };
    const saved = await apiUpsertChat(App.config, row);
    App.data.chatRows = mergeChatRows(App.data.chatRows, [saved]);
    await saveCache();
    App.ui.chatDrafts[thread.key] = '';
    form.reset();
    renderChat();
    notify(senderType === 'npc' ? `Сообщение отправлено от имени ${authorLabel}` : 'Сообщение отправлено в общий чат', 'ok');
  };


  /* v1.0.65 web chat unread state + scalable NPC selectors */
  const CHAT_READ_STORAGE_PREFIX_V1065 = 'grpg.web.chatRead.v1065';

  function chatReadStorageKeyV1065() {
    const playerId = String(App.session?.userId || 'guest');
    const campaignId = String(logicalCampaignIdV1062?.() || App.config?.campaignId || 'main');
    return `${CHAT_READ_STORAGE_PREFIX_V1065}:${playerId}:${campaignId}`;
  }

  function messageStampV1065(row = {}) {
    const raw = row.created_at || row.updated_at || row.client_updated_at || '';
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function isOwnChatMessageV1065(row = {}) {
    const playerId = String(App.session?.userId || '');
    if (String(row.sender_type || '') === 'player' && String(row.sender_id || '') === playerId) return true;
    // NPC messages in the Web client are authored by the GM. Do not notify the GM
    // about their own impersonated NPC messages.
    if (String(App.session?.role || '').toLowerCase() === 'gm' && String(row.sender_type || '') === 'npc') return true;
    return false;
  }

  function writeChatReadStateV1065(state) {
    try { window.localStorage.setItem(chatReadStorageKeyV1065(), JSON.stringify(state)); } catch {}
  }

  function ensureChatReadStateV1065(threads = buildThreads()) {
    const key = chatReadStorageKeyV1065();
    let state = jsonStorageRead(window.localStorage, key, null);
    if (!state || typeof state !== 'object' || state.version !== 1 || !state.threads || typeof state.threads !== 'object') {
      const initializedAt = Date.now();
      state = { version: 1, initializedAt, threads: {} };
      // v1.0.65 introduces unread tracking for the first time. Existing history is
      // treated as already read so users do not receive a wall of legacy badges.
      for (const thread of threads) {
        const latest = messagesForThread(thread.key).reduce((max, row) => Math.max(max, messageStampV1065(row)), 0);
        state.threads[thread.key] = latest || initializedAt;
      }
      writeChatReadStateV1065(state);
    }
    return state;
  }

  function threadUnreadCountV1065(thread, state = ensureChatReadStateV1065()) {
    if (!thread?.key) return 0;
    const readAt = Number(state.threads?.[thread.key] ?? state.initializedAt ?? 0);
    return messagesForThread(thread.key).reduce((count, row) => {
      if (row.deleted_at || isOwnChatMessageV1065(row)) return count;
      return messageStampV1065(row) > readAt ? count + 1 : count;
    }, 0);
  }

  function markThreadReadV1065(threadKey) {
    if (document.hidden) return;
    const key = String(threadKey || '');
    if (!key) return;
    const state = ensureChatReadStateV1065();
    const latest = messagesForThread(key).reduce((max, row) => Math.max(max, messageStampV1065(row)), 0);
    state.threads[key] = Math.max(Number(state.threads[key] || 0), latest || Date.now());
    writeChatReadStateV1065(state);
  }

  // Read IDs are isolated by server, campaign and reader, and follow remember-login storage.
  function newsReadContextV314() {
    return JSON.stringify([App.config?.url || DEFAULTS.url, logicalCampaignIdV1062() || 'main', App.session?.userId || 'guest']);
  }

  function newsReadIdsV314() {
    const bucket = loadMobileReadMarkers().galagramNewsV314;
    const ids = bucket?.[newsReadContextV314()];
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  }

  function unreadNewsCountV314() {
    if (!App.session?.userId || isGuestSession()) return 0;
    const rows = window.GRPGNewsV159?.feed(App.data.newsList || [], Array.from(App.data.players.values()),
      logicalCampaignIdV1062(), entry => visibleForPlayer(entry, currentPlayer()?.id)) || [];
    const seen = newsReadIdsV314();
    return rows.filter(entry => entry.ownerId !== App.session.userId && !seen.has(entry.feedKey)).length;
  }

  function markNewsReadV314(rows) {
    if (App.ui.boot !== 'app' || App.ui.screen !== 'news' || document.hidden || !App.session?.userId || isGuestSession()) return;
    const ids = newsReadIdsV314();
    const before = ids.size;
    rows.forEach(entry => ids.add(String(entry.feedKey)));
    if (ids.size === before) return;
    const markers = loadMobileReadMarkers();
    markers.galagramNewsV314 = {...markers.galagramNewsV314, [newsReadContextV314()]: Array.from(ids)};
    saveMobileReadMarkers(markers);
    updateChatUnreadIndicatorsV1065();
  }

  function setUnreadBadgeTextV1065(node, count) {
    if (!node) return;
    const value = Number(count || 0);
    node.textContent = value > 99 ? '99+' : String(value);
    node.hidden = value <= 0;
    node.setAttribute('aria-label', value > 0 ? `Непрочитанных сообщений: ${value}` : 'Нет непрочитанных сообщений');
  }

  function updateChatUnreadIndicatorsV1065(options = {}) {
    if (!App.session?.userId || App.ui.boot !== 'app') return;
    const threads = buildThreads();
    if (options.markSelected && App.ui.screen === 'chat' && App.ui.selectedThreadKey) markThreadReadV1065(App.ui.selectedThreadKey);
    const state = ensureChatReadStateV1065(threads);
    let total = 0;
    const counts = new Map();
    for (const thread of threads) {
      const count = threadUnreadCountV1065(thread, state);
      counts.set(thread.key, count);
      total += count;
    }

    const newsTotal = unreadNewsCountV314();
    window.GRPGNotificationsV315?.reportView();
    setUnreadBadgeTextV1065($('#social-unread'), total);
    const newsBadge = $('#social-news-unread-v314');
    setUnreadBadgeTextV1065(newsBadge, newsTotal);
    newsBadge?.setAttribute('aria-label', `Непрочитанных новостей: ${newsTotal}`);
    const navButton = document.querySelector('.nav-btn[data-screen="news"]');
    if (navButton) {
      let badge = navButton.querySelector('.chat-nav-unread-v1065');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'chat-nav-unread-v1065';
        navButton.appendChild(badge);
      }
      setUnreadBadgeTextV1065(badge, total + newsTotal);
      badge.setAttribute('aria-label', `Непрочитанных сообщений: ${total}. Новостей: ${newsTotal}`);
      navButton.classList.toggle('has-unread-v1065', total + newsTotal > 0);
    }

    document.querySelectorAll('#screen-chat [data-action="select-thread"][data-thread-key]').forEach(button => {
      const threadKey = String(button.dataset.threadKey || '');
      const card = button.closest('.thread-card');
      if (!card) return;
      let badge = card.querySelector('.chat-thread-unread-v1065');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'chat-thread-unread-v1065';
        const row = card.querySelector('.thread-row') || card;
        row.appendChild(badge);
      }
      const count = counts.get(threadKey) || 0;
      setUnreadBadgeTextV1065(badge, count);
      card.classList.toggle('has-unread-v1065', count > 0);
    });
  }

  function enhanceWebNpcPickersV1065(root = document) {
    root?.querySelectorAll?.('select[name="actor"], select[name="npcId"]').forEach(select => {
      const npcCount = Array.from(select.options || []).filter(option => String(option.value || '').startsWith('npc:') || select.name === 'npcId').length;
      if (npcCount <= 6) {
        select.removeAttribute('size');
        select.classList.remove('npc-scroll-select-v1064', 'npc-scroll-select-v1065');
        return;
      }
      select.dataset.scrollableNpcV1065 = '1';
      select.classList.add('npc-scroll-select-v1065');
      select.size = Math.min(8, Math.max(6, npcCount + (select.name === 'actor' ? 1 : 0)));
      select.title = 'Список NPC прокручивается';
    });
  }

  const __renderChatV1065 = renderChat;
  renderChat = function() {
    const result = __renderChatV1065();
    requestAnimationFrame(() => {
      enhanceWebNpcPickersV1065(document.getElementById('screen-chat') || document);
      updateChatUnreadIndicatorsV1065({ markSelected: true });
    });
    return result;
  };

  const __renderCurrentScreenV1065 = renderCurrentScreen;
  renderCurrentScreen = function() {
    const result = __renderCurrentScreenV1065();
    requestAnimationFrame(() => updateChatUnreadIndicatorsV1065({ markSelected: App.ui.screen === 'chat' }));
    return result;
  };

  const __renderAffectedScreensV1065 = renderAffectedScreens;
  renderAffectedScreens = function(changed = {}) {
    const result = __renderAffectedScreensV1065(changed);
    if (changed.chat || changed.players || changed.snapshot) requestAnimationFrame(() => updateChatUnreadIndicatorsV1065({ markSelected: App.ui.screen === 'chat' }));
    return result;
  };


  /* v1.0.68 chat list + separate conversation master window */
  function gmChatActorSelectV1068(thread) {
    if (String(App.session?.role || '').toLowerCase() !== 'gm' || !thread || !['campaign','direct'].includes(thread.type)) return '';
    const gm = currentPlayer();
    const npcs = campaignNpcOptionsV1062(gm);
    return `<label class="field campaign-actor-field-v1062 chat-master-actor-v1068"><span>Писать от лица</span><select class="input" name="actor"><option value="gm:${esc(gm?.id || App.session?.userId || '')}">ДМ · ${esc(gm?.displayName || gm?.shortName || 'Ведущий')}</option>${npcs.map(npc=>`<option value="npc:${esc(npc.id)}">NPC · ${esc(npc.name || npc.id)}</option>`).join('')}</select></label>`;
  }

  function canManageChatRowWebV1078(row = {}) {
    if (String(App.session?.role || '').toLowerCase() === 'gm') return true;
    return String(row.sender_type || '') === 'player'
      && String(row.sender_id || '') === String(App.session?.userId || '');
  }

  function chatRowMetaWebV1078(row = {}, label = '') {
    return `${esc(label)} · ${formatDate(row.created_at)}${row.edited_at ? ' · изменено' : ''}`;
  }

  function chatRowControlsWebV1078(row = {}) {
    if (!canManageChatRowWebV1078(row)) return '';
    return `<div class="chat-actions-v1078">
      <button class="chat-action-v1078" type="button" data-web-chat-action-v1078="edit" data-message-id="${esc(row.message_id)}">Изменить</button>
      <button class="chat-action-v1078 danger" type="button" data-web-chat-action-v1078="delete" data-message-id="${esc(row.message_id)}">Скрыть</button>
    </div>`;
  }

  function findWebChatRowV1078(messageId) {
    return App.data.chatRows.find(row => String(row?.message_id || '') === String(messageId || '')) || null;
  }

  async function editWebChatRowV1078(row) {
    if (!row || !canManageChatRowWebV1078(row)) throw new Error('Недостаточно прав для изменения сообщения');
    const current = stripHtml(row.body_html || '');
    const next = window.prompt('Изменить сообщение', current);
    if (next == null) return false;
    const clean = String(next).trim();
    if (!clean) throw new Error('Пустое сообщение нельзя сохранить');
    const now = new Date().toISOString();
    const saved = await apiUpsertChat(App.config, {
      ...row,
      body_html: `<p>${esc(clean)}</p>`,
      edited_at: now,
      client_updated_at: now
    });
    App.data.chatRows = mergeChatRows(App.data.chatRows, [saved]);
    await saveCache();
    renderChat();
    if (App.ui.chatMasterOpenV1068 && App.ui.selectedThreadKey) renderWebChatMasterV1068(App.ui.selectedThreadKey);
    notify('Сообщение изменено', 'ok');
    return true;
  }

  async function softDeleteWebChatRowV1078(row) {
    if (!row || !canManageChatRowWebV1078(row)) throw new Error('Недостаточно прав для скрытия сообщения');
    if (!window.confirm('Скрыть сообщение? Оно исчезнет из чата, но сохранится на сервере для модерации и безопасности.')) return false;
    const now = new Date().toISOString();
    const saved = await apiUpsertChat(App.config, {
      ...row,
      deleted_at: now,
      edited_at: null,
      client_updated_at: now
    });
    App.data.chatRows = mergeChatRows(App.data.chatRows, [saved]);
    await saveCache();
    renderChat();
    if (App.ui.chatMasterOpenV1068 && App.ui.selectedThreadKey) renderWebChatMasterV1068(App.ui.selectedThreadKey);
    notify('Сообщение скрыто', 'ok');
    return true;
  }

  function chatThreadCardV1068(thread) {
    const last = messagesForThread(thread.key).slice(-1)[0] || null;
    const eyebrow = thread.type === 'campaign' ? 'ОБЩИЙ ЧАТ' : (thread.type === 'npc' ? 'NPC' : 'ЛИЧНЫЙ ЧАТ');
    return `<article class="thread-card chat-list-card-v1068 ${thread.type === 'campaign' ? 'campaign-thread-card-v1062' : ''}">
      <div class="thread-row">
        ${renderEntityAvatar(thread.entity || {}, thread.label)}
        <div class="thread-copy"><div class="eyebrow">${eyebrow}</div><h3>${esc(thread.label)}</h3><div class="small-note">${esc(last ? stripHtml(last.body_html || '').slice(0, 96) : (thread.subtitle || 'Без сообщений'))}</div></div>
      </div>
      <div class="entity-actions"><button class="secondary" type="button" data-action="select-thread" data-thread-key="${esc(thread.key)}">Открыть</button></div>
    </article>`;
  }

  function ensureWebChatMasterHostV1068() {
    let host = document.getElementById('chat-master-modal-v1068');
    if (host) return host;
    host = document.createElement('div');
    host.id = 'chat-master-modal-v1068';
    host.className = 'chat-master-modal-v1068 hidden';
    host.setAttribute('aria-hidden','true');
    document.body.appendChild(host);
    return host;
  }

  function closeWebChatMasterV1068() {
    const host = document.getElementById('chat-master-modal-v1068');
    if (!host) return;
    App.ui.chatMasterOpenV1068 = false;
    host.classList.add('hidden');
    host.setAttribute('aria-hidden','true');
    host.innerHTML = '';
    updateChatUnreadIndicatorsV1065({ markSelected: false });
  }

  function renderWebChatMasterV1068(threadKey = App.ui.selectedThreadKey) {
    const host = ensureWebChatMasterHostV1068();
    const thread = buildThreads().find(item => item.key === String(threadKey || ''));
    if (!thread) { closeWebChatMasterV1068(); return; }
    App.ui.selectedThreadKey = thread.key;
    App.ui.chatMasterOpenV1068 = true;
    markThreadReadV1065(thread.key);
    const messages = messagesForThread(thread.key);
    host.innerHTML = `<div class="chat-master-backdrop-v1068" data-chat-master-close-v1068></div>
      <section class="chat-master-window-v1068" role="dialog" aria-modal="true" aria-label="${esc(thread.label)}">
        <header class="chat-master-header-v1068">
          <div class="thread-row compact">${renderEntityAvatar(thread.entity || {}, thread.label, 'sm')}<div><div class="section-title">${esc(thread.label)}</div><div class="small-note">${esc(thread.subtitle || '')}</div></div></div>
          <button class="chat-master-close-v1068" type="button" data-chat-master-close-v1068 aria-label="Закрыть">×</button>
        </header>
        ${campaignMemberLineV1062(thread)}
        <div class="message-list chat-master-message-list-v1068">
          ${messages.map(row => { const meta = campaignMessageActorMarkupV1062(row, thread); return `<div class="chat-row ${meta.own ? 'own' : ''}">${renderEntityAvatar(meta.actor || {}, meta.label, 'sm')}<div class="chat-bubble ${meta.own ? 'own' : ''} ${row.sender_type === 'npc' ? 'npc-message-v1062' : ''}"><div class="chat-head-row-v1078"><div class="chat-meta">${chatRowMetaWebV1078(row, meta.label)}</div>${chatRowControlsWebV1078(row)}</div><div class="article-body">${normalizeRichHtml(row.body_html || '')}</div></div></div>`; }).join('') || '<div class="placeholder">Сообщений ещё нет.</div>'}
        </div>
        <form id="chat-compose-form" class="chat-compose chat-master-compose-v1068" data-thread-key="${esc(thread.key)}">
          ${gmChatActorSelectV1068(thread)}
          <textarea class="textarea" name="body" rows="4" placeholder="${thread.type === 'campaign' ? 'Написать в общий чат кампании...' : thread.type === 'npc' ? 'Написать NPC...' : 'Написать сообщение...'}">${esc(App.ui.chatDrafts[thread.key] || '')}</textarea>
          <button class="primary" type="submit">Отправить</button>
        </form>
      </section>`;
    host.classList.remove('hidden');
    host.setAttribute('aria-hidden','false');
    requestAnimationFrame(() => {
      enhanceWebNpcPickersV1065(host);
      const list = host.querySelector('.chat-master-message-list-v1068');
      if (list) {
        list.scrollTop = list.scrollHeight;
        requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
      }
      updateChatUnreadIndicatorsV1065({ markSelected: false });
    });
  }

  function openWebChatMasterV1068(threadKey) {
    renderWebChatMasterV1068(threadKey);
  }

  const __renderChatV1068 = renderChat;
  renderChat = function() {
    const root = $('#screen-chat');
    if (!root) return;
    const threads = buildThreads();
    if (App.ui.selectedThreadKey && !threads.some(thread => thread.key === App.ui.selectedThreadKey)) App.ui.selectedThreadKey = '';
    root.innerHTML = `<div class="chat-list-only-v1068"><div class="section-head era-article-top-v1060"><div><div class="eyebrow">ЧАТЫ</div><div class="section-title">Сообщения</div></div></div><div class="thread-list chat-contact-list chat-contact-list-only-v1068">${threads.map(chatThreadCardV1068).join('') || '<div class="placeholder">Нет доступных каналов связи.</div>'}</div></div>`;
    requestAnimationFrame(() => updateChatUnreadIndicatorsV1065({ markSelected: false }));
  };

  const __updateChatUnreadIndicatorsV1068 = updateChatUnreadIndicatorsV1065;
  updateChatUnreadIndicatorsV1065 = function(options = {}) {
    return __updateChatUnreadIndicatorsV1068({ ...options, markSelected: Boolean(options.markSelected && App.ui.chatMasterOpenV1068) });
  };

  const __sendMessageV1068 = sendMessage;
  sendMessage = async function(form) {
    const threadKey = String(form?.dataset?.threadKey || '');
    const thread = buildThreads().find(item => item.key === threadKey);
    if (thread?.type === 'direct' && String(App.session?.role || '').toLowerCase() === 'gm') {
      const fd = new FormData(form);
      const body = String(fd.get('body') || '').trim();
      const actor = String(fd.get('actor') || '');
      if (body && actor.startsWith('npc:')) {
        const npcId = actor.slice(4);
        const npc = App.data.npcs.get(npcId);
        const target = App.data.players.get(thread.otherId);
        if (!npc) throw new Error('NPC не найден');
        if (!target || String(target.role || '').toLowerCase() === 'gm') throw new Error('Этот персонаж недоступен для личного чата');
        const row = { message_id:`msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,7)}`, kind:'direct', thread_key:thread.key, sender_type:'npc', sender_id:npc.id, recipient_player_id:target.id, npc_id:npc.id, direct_a:currentPlayer()?.id || App.session?.userId || '', direct_b:target.id, author_label:npc.name || npc.id, body_html:`<p>${esc(body)}</p>` };
        const saved = await apiUpsertChat(App.config,row);
        App.data.chatRows = mergeChatRows(App.data.chatRows,[saved]);
        await saveCache();
        App.ui.chatDrafts[thread.key]='';
        form.reset();
        renderChat();
        renderWebChatMasterV1068(thread.key);
        notify(`Сообщение отправлено от имени ${npc.name || npc.id}`,'ok');
        return;
      }
    }
    await __sendMessageV1068(form);
    if (App.ui.chatMasterOpenV1068 && threadKey) renderWebChatMasterV1068(threadKey);
  };

  const __renderAffectedScreensV1068 = renderAffectedScreens;
  renderAffectedScreens = function(changed = {}) {
    const result = __renderAffectedScreensV1068(changed);
    if (changed.chat && App.ui.chatMasterOpenV1068) {
      requestAnimationFrame(() => {
        if (App.ui.screen === 'chat' && App.ui.chatMasterOpenV1068) renderWebChatMasterV1068(App.ui.selectedThreadKey);
      });
    }
    return result;
  };

  document.addEventListener('click', event => {
    const action = event.target?.closest?.('[data-web-chat-action-v1078]');
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      if (action.disabled) return;
      const row = findWebChatRowV1078(action.dataset.messageId);
      if (!row) { notify('Сообщение не найдено', 'warn'); return; }
      action.disabled = true;
      const task = action.dataset.webChatActionV1078 === 'delete'
        ? softDeleteWebChatRowV1078(row)
        : editWebChatRowV1078(row);
      Promise.resolve(task).catch(error => notify(error.message || String(error), 'err')).finally(() => { action.disabled = false; });
      return;
    }
    const close = event.target?.closest?.('[data-chat-master-close-v1068]');
    if (!close) return;
    if (close.classList.contains('chat-master-backdrop-v1068') && event.target !== close) return;
    closeWebChatMasterV1068();
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && App.ui.chatMasterOpenV1068) closeWebChatMasterV1068(); });

  /* v1.0.67 inventory grid, carrying limits and equipment slots */
  const DEFAULT_INVENTORY_SIZE_V1067 = 12;
  const DEFAULT_CARRY_WEIGHT_V1067 = 12;
  function intNonNegativeWebV1067(value,fallback=0){const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.floor(n)):fallback;}
  function numNonNegativeWebV1067(value,fallback=0){const n=Number(value);return Number.isFinite(n)?Math.max(0,n):fallback;}
  function itemSizeWebV1067(item={}){return{w:Math.max(1,intNonNegativeWebV1067(item.inventoryWidth??item.sizeWidth??item.widthCells??1,1)),h:Math.max(1,intNonNegativeWebV1067(item.inventoryHeight??item.sizeHeight??item.heightCells??1,1))};}
  function itemMassWebV1067(item={}){return numNonNegativeWebV1067(item.mass??item.weight??1,1);}
  function itemTypeWebV1067(item={}){return normalizedItemTypeV1052(item);}
  function itemWebV1067(itemId){return App.data.items.get(String(itemId||''))||{id:String(itemId||''),name:String(itemId||''),type:'gear',mass:1,inventoryWidth:1,inventoryHeight:1};}
  function normalizeInventoryEntryWebV1067(entry={}){const qty=intNonNegativeWebV1067(entry.qty,0);const positions=Array.isArray(entry.positions)?entry.positions.slice(0,qty).map(pos=>pos&&Number.isInteger(Number(pos.x))&&Number.isInteger(Number(pos.y))&&Number(pos.x)>=0&&Number(pos.y)>=0?{x:Number(pos.x),y:Number(pos.y)}:null):[];return{...entry,itemId:String(entry.itemId||''),qty,positions};}
  function normalizeInventoryPlayerWebV1067(player={}){
    const next=deep(player||{});
    next.inventorySize=intNonNegativeWebV1067(next.inventorySize,DEFAULT_INVENTORY_SIZE_V1067);
    next.carryWeightMax=numNonNegativeWebV1067(next.carryWeightMax??next.maxCarryWeight,DEFAULT_CARRY_WEIGHT_V1067);
    next.inventory=(Array.isArray(next.inventory)?next.inventory:[]).map(normalizeInventoryEntryWebV1067).filter(entry=>entry.itemId&&entry.qty>0);
    next.equipmentSlots={primaryWeapon:'',secondaryWeapon:'',armor:'',...(next.equipmentSlots||{})};
    const legacySlots=Array.isArray(next.implantSlots)?next.implantSlots:(Array.isArray(next.installedImplantIds)?next.installedImplantIds:[]);
    next.implantSlotCount=next.implantSlotCount==null?legacySlots.filter(Boolean).length:intNonNegativeWebV1067(next.implantSlotCount,0);
    next.implantSlots=Array.from({length:next.implantSlotCount},(_,index)=>String(legacySlots[index]||''));
    next.installedImplantIds=next.implantSlots.filter(Boolean);
    return next;
  }
  function inventoryColsWebV1067(size){return Math.max(1,Math.ceil(Math.sqrt(Math.max(1,intNonNegativeWebV1067(size,DEFAULT_INVENTORY_SIZE_V1067)))));}
  function equippedCountsWebV1067(user={}){const map=new Map();const add=id=>{const key=String(id||'');if(key)map.set(key,(map.get(key)||0)+1);};add(user.equipmentSlots?.primaryWeapon);add(user.equipmentSlots?.secondaryWeapon);add(user.equipmentSlots?.armor);(user.implantSlots||[]).forEach(add);return map;}
  function inventoryWeightWebV1067(user={}){return(user.inventory||[]).reduce((sum,entry)=>sum+window.GRPGItemInstancesV215.inventoryRowMass(entry,itemMassWebV1067(itemWebV1067(entry.itemId))),0);}
  function markOccWebV1067(occupied,x,y,w,h,value=true){for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){const key=`${xx}:${yy}`;if(value)occupied.add(key);else occupied.delete(key);}}
  function fitsWebV1067(size,cols,occupied,x,y,w,h){if(x<0||y<0||x+w>cols)return false;for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){const index=yy*cols+xx;if(index<0||index>=size||occupied.has(`${xx}:${yy}`))return false;}return true;}
  function firstFitWebV1067(size,cols,occupied,w,h){const rows=Math.ceil(Math.max(1,size)/cols);for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)if(fitsWebV1067(size,cols,occupied,x,y,w,h))return{x,y};return null;}
  function buildInventoryLayoutWebV1067(rawUser={}){
    const user=normalizeInventoryPlayerWebV1067(rawUser);const size=user.inventorySize,cols=inventoryColsWebV1067(size),equipped=equippedCountsWebV1067(user),occupied=new Set(),instances=[],overflow=[];
    for(const entry of user.inventory){const item=itemWebV1067(entry.itemId),sz=itemSizeWebV1067(item),skip=Math.min(entry.qty,equipped.get(entry.itemId)||0);for(let unitIndex=skip;unitIndex<entry.qty;unitIndex++){const key=`${entry.itemId}::${unitIndex}`;let pos=entry.positions?.[unitIndex]||null;if(!pos||!fitsWebV1067(size,cols,occupied,pos.x,pos.y,sz.w,sz.h))pos=firstFitWebV1067(size,cols,occupied,sz.w,sz.h);const inst={key,itemId:entry.itemId,unitIndex,item,w:sz.w,h:sz.h,pos};if(pos){markOccWebV1067(occupied,pos.x,pos.y,sz.w,sz.h);instances.push(inst);}else overflow.push(inst);}}
    return{user,size,cols,rows:Math.ceil(Math.max(1,size)/cols),instances,overflow,weight:inventoryWeightWebV1067(user)};
  }
  function setPositionWebV1067(user,itemId,unitIndex,pos){const entry=(user.inventory||[]).find(row=>row.itemId===itemId);if(!entry)return false;entry.positions=Array.isArray(entry.positions)?entry.positions:[];while(entry.positions.length<entry.qty)entry.positions.push(null);entry.positions[unitIndex]=pos?{x:intNonNegativeWebV1067(pos.x),y:intNonNegativeWebV1067(pos.y)}:null;return true;}
  function canPlaceWebV1067(user,itemId,unitIndex,x,y){const layout=buildInventoryLayoutWebV1067(user),occupied=new Set(),moving=`${itemId}::${unitIndex}`;layout.instances.filter(i=>i.key!==moving&&i.pos).forEach(i=>markOccWebV1067(occupied,i.pos.x,i.pos.y,i.w,i.h));const sz=itemSizeWebV1067(itemWebV1067(itemId));return fitsWebV1067(layout.size,layout.cols,occupied,x,y,sz.w,sz.h);}
  function getSlotWebV1067(user,type,index=-1){return type==='implant'?String(user.implantSlots?.[index]||''):String(user.equipmentSlots?.[type]||'');}
  function setSlotWebV1067(user,type,index,itemId,instanceId){const copies=window.GRPGItemInstancesV215;copies?.bind(user,itemId,copies.slotKey(type,index),instanceId);if(type==='implant'){user.implantSlots=Array.from({length:user.implantSlotCount},(_,i)=>String(user.implantSlots?.[i]||''));if(index<0||index>=user.implantSlotCount)return false;user.implantSlots[index]=String(itemId||'');user.installedImplantIds=user.implantSlots.filter(Boolean);return true;}user.equipmentSlots={primaryWeapon:'',secondaryWeapon:'',armor:'',...(user.equipmentSlots||{})};user.equipmentSlots[type]=String(itemId||'');return true;}
  function slotAcceptsWebV1067(type,item){const itemType=itemTypeWebV1067(item);if(type==='armor')return itemType==='armor';if(type==='implant')return itemType==='implant';if(type==='primaryWeapon')return itemType==='shield'||itemType==='weapon'&&['primary','versatile',''].includes(String(item.weaponSlot||'primary'));if(type==='secondaryWeapon')return itemType==='weapon'&&['secondary','versatile',''].includes(String(item.weaponSlot||'secondary'));return false;}
  function ownedQtyWebV1067(user,itemId){return intNonNegativeWebV1067((user.inventory||[]).find(entry=>entry.itemId===itemId)?.qty,0);}
  function equippedCountWebV1067(user,itemId){return equippedCountsWebV1067(user).get(String(itemId||''))||0;}
  function canAddInventoryItemWebV1067(user,itemId,qty=1){const current=normalizeInventoryPlayerWebV1067(user),item=itemWebV1067(itemId),count=Math.max(1,intNonNegativeWebV1067(qty,1)),nextWeight=inventoryWeightWebV1067(current)+itemMassWebV1067(item)*count;if(nextWeight>current.carryWeightMax+1e-9)return{ok:false,reason:`Превышен переносимый вес: ${nextWeight.toFixed(1)} / ${current.carryWeightMax}`};const clone=deep(current);let entry=clone.inventory.find(row=>row.itemId===itemId);if(!entry){entry={itemId,qty:0,positions:[]};clone.inventory.push(entry);}entry.qty+=count;if(buildInventoryLayoutWebV1067(clone).overflow.length)return{ok:false,reason:'В инвентаре недостаточно свободного места для предмета.'};return{ok:true};}

  function webSlotLabelV1067(type,index=-1){return type==='primaryWeapon'?'Основное':type==='secondaryWeapon'?'Вторичное':type==='armor'?'Броня':`Имплант ${index+1}`;}
  function webSlotMarkupV1067(user,type,index=-1){const itemId=getSlotWebV1067(user,type,index),item=itemId?itemWebV1067(itemId):null;return `<div class="web-inventory-slot-v1067 ${item?'filled':''}" data-web-inventory-slot-v1067 data-slot-type="${type}" data-slot-index="${index}"><div class="web-inventory-slot-label-v1067">${esc(webSlotLabelV1067(type,index))}</div>${item?`<div class="web-inventory-slot-item-v1067" draggable="true" data-web-inventory-drag-v1067 data-source="slot" data-slot-type="${type}" data-slot-index="${index}" data-item-id="${esc(item.id)}" data-action="profile-item" data-item-id="${esc(item.id)}" data-item-label="${esc(webSlotLabelV1067(type,index))}">${renderEntityThumb(item)}<span>${esc(item.name||item.id)}</span></div>`:'<div class="web-inventory-slot-empty-v1067">Перетащите предмет</div>'}</div>`;}
  function webGridMarkupV1067(user){const layout=buildInventoryLayoutWebV1067(user);const cells=Array.from({length:layout.size},(_,index)=>`<div class="web-inventory-cell-v1067" style="grid-column:${index%layout.cols+1};grid-row:${Math.floor(index/layout.cols)+1}"></div>`).join('');const tiles=layout.instances.map(inst=>`<div class="web-inventory-tile-v1067" draggable="true" data-web-inventory-drag-v1067 data-source="grid" data-item-id="${esc(inst.itemId)}" data-unit-index="${inst.unitIndex}" data-action="profile-item" data-item-id="${esc(inst.itemId)}" data-item-label="Инвентарь" style="grid-column:${inst.pos.x+1}/span ${inst.w};grid-row:${inst.pos.y+1}/span ${inst.h}" title="${esc(inst.item.name||inst.itemId)} · ${inst.w}×${inst.h} · ${itemMassWebV1067(inst.item)} веса">${renderEntityThumb(inst.item)}<span>${esc(inst.item.name||inst.itemId)}</span><small>${inst.w}×${inst.h}</small></div>`).join('');const overflow=layout.overflow.length?`<div class="web-inventory-overflow-v1067"><b>Не помещается: ${layout.overflow.length}</b>${layout.overflow.map(inst=>`<span>${esc(inst.item.name||inst.itemId)} (${inst.w}×${inst.h})</span>`).join('')}</div>`:'';return`<div class="web-inventory-grid-v1067" data-web-inventory-grid-v1067 style="--inv-cols:${layout.cols};--inv-rows:${layout.rows}">${cells}${tiles}</div>${overflow}`;}
  function webInventoryPanelV1067(rawPlayer){const user=normalizeInventoryPlayerWebV1067(rawPlayer),layout=buildInventoryLayoutWebV1067(user),overweight=layout.weight>user.carryWeightMax+1e-9;return `<section class="panel web-profile-inventory-v1067"><div class="section-head era-article-top-v1060"><div><div class="eyebrow">СНАРЯЖЕНИЕ</div><div class="section-title">Экипировка и инвентарь</div></div></div><div class="web-inventory-capacity-v1067"><span>Инвентарь <b>${[...layout.instances,...layout.overflow].reduce((sum,i)=>sum+i.w*i.h,0)} / ${user.inventorySize}</b> клеток</span><span class="${overweight?'inventory-limit-exceeded-v1067':''}">Вес <b>${layout.weight.toFixed(1)} / ${Number(user.carryWeightMax).toFixed(1)}</b></span><span>Импланты <b>${user.implantSlots.filter(Boolean).length} / ${user.implantSlotCount}</b></span></div><div class="web-inventory-slots-v1067">${webSlotMarkupV1067(user,'primaryWeapon')}${webSlotMarkupV1067(user,'secondaryWeapon')}${webSlotMarkupV1067(user,'armor')}${Array.from({length:user.implantSlotCount},(_,i)=>webSlotMarkupV1067(user,'implant',i)).join('')}</div><div class="section-head era-article-top-v1060 web-inventory-grid-head-v1067"><div class="section-title">Инвентарь</div><div class="muted">Перетаскивайте предметы по сетке и в слоты.</div></div>${webGridMarkupV1067(user)}</section>`;}

  const __renderProfileV1067=renderProfile;
  renderProfile=function(){const result=__renderProfileV1067();const root=$('#screen-profile'),player=currentPlayer();if(!root||!player)return result;const heads=Array.from(root.querySelectorAll('.section-head'));for(const head of heads){const title=head.querySelector('.section-title')?.textContent?.trim();if(['Текущее снаряжение','Инвентарь'].includes(title)){const next=head.nextElementSibling;head.remove();if(next?.classList.contains('profile-item-grid-v1060'))next.remove();}}root.querySelector('[data-implants-v1052]')?.remove();root.querySelector('.web-profile-inventory-v1067')?.remove();const main=root.querySelector('.profile-card');if(main){main.insertAdjacentHTML('afterend',webInventoryPanelV1067(player));const infoGrid=main.querySelector('.info-grid');if(infoGrid&&!main.querySelector('[data-web-inventory-limits-v1067]'))infoGrid.insertAdjacentHTML('beforeend',`<div class="info-card" data-web-inventory-limits-v1067><div class="k">Инвентарь / вес</div><div class="v">${normalizeInventoryPlayerWebV1067(player).inventorySize} ячеек · ${Number(normalizeInventoryPlayerWebV1067(player).carryWeightMax).toFixed(1)}</div></div>`);}return result;};

  let webInventoryDragV1067=null;
  document.addEventListener('dragstart',event=>{const node=event.target?.closest?.('[data-web-inventory-drag-v1067]');if(!node)return;webInventoryDragV1067={source:String(node.dataset.source||''),itemId:String(node.dataset.itemId||''),unitIndex:intNonNegativeWebV1067(node.dataset.unitIndex,-1),slotType:String(node.dataset.slotType||''),slotIndex:Number(node.dataset.slotIndex??-1)};event.dataTransfer.effectAllowed='move';try{event.dataTransfer.setData('text/plain',webInventoryDragV1067.itemId);}catch{}node.classList.add('web-inventory-dragging-v1067');});
  document.addEventListener('dragend',event=>{event.target?.closest?.('[data-web-inventory-drag-v1067]')?.classList.remove('web-inventory-dragging-v1067');webInventoryDragV1067=null;});
  document.addEventListener('dragover',event=>{if(!webInventoryDragV1067)return;if(event.target?.closest?.('[data-web-inventory-grid-v1067],[data-web-inventory-slot-v1067]')){event.preventDefault();event.dataTransfer.dropEffect='move';}});
  document.addEventListener('drop',async event=>{if(!webInventoryDragV1067)return;const grid=event.target?.closest?.('[data-web-inventory-grid-v1067]'),slot=event.target?.closest?.('[data-web-inventory-slot-v1067]');if(!grid&&!slot)return;event.preventDefault();const drag={...webInventoryDragV1067};webInventoryDragV1067=null;try{if(slot){const targetType=String(slot.dataset.slotType||''),targetIndex=Number(slot.dataset.slotIndex??-1),item=itemWebV1067(drag.itemId);if(!slotAcceptsWebV1067(targetType,item))throw new Error('Этот предмет нельзя установить в выбранный слот');await commitPlayerMutation(user=>{const normalized=normalizeInventoryPlayerWebV1067(user);Object.assign(user,normalized);if(drag.source==='slot')setSlotWebV1067(user,drag.slotType,drag.slotIndex,'');const owned=ownedQtyWebV1067(user,drag.itemId),equipped=equippedCountWebV1067(user,drag.itemId),targetCurrent=getSlotWebV1067(user,targetType,targetIndex),allowance=targetCurrent===drag.itemId?1:0;if(owned<=equipped-allowance)throw new Error('В инвентаре нет свободного экземпляра этого предмета');setSlotWebV1067(user,targetType,targetIndex,drag.itemId,instanceId);},'Экипировка обновлена');return;}const rect=grid.getBoundingClientRect(),cols=Number(getComputedStyle(grid).getPropertyValue('--inv-cols'))||1,style=getComputedStyle(grid),gap=parseFloat(style.columnGap)||0,rowGap=parseFloat(style.rowGap)||0,cell=(grid.clientWidth-2*(parseFloat(style.paddingLeft)||0)-(cols-1)*gap)/cols,rowHeight=parseFloat(style.gridTemplateRows)||68,x=Math.max(0,Math.min(cols-1,Math.floor((event.clientX-rect.left-(parseFloat(style.paddingLeft)||0))/(cell+gap)))),y=Math.max(0,Math.floor((event.clientY-rect.top-(parseFloat(style.paddingTop)||0))/(rowHeight+rowGap)));await commitPlayerMutation(user=>{const normalized=normalizeInventoryPlayerWebV1067(user);Object.assign(user,normalized);let unitIndex=drag.unitIndex;if(drag.source==='slot'){const copies=window.GRPGItemInstancesV215,instanceId=copies?.choose(user,drag);setSlotWebV1067(user,drag.slotType,drag.slotIndex,'');copies?.normalize(user,id=>App.data.items.get(id));unitIndex=user.inventory.find(row=>row.itemId===drag.itemId)?.instancesV215?.findIndex(copy=>copy.id===instanceId)??equippedCountWebV1067(user,drag.itemId);}if(unitIndex<0||!canPlaceWebV1067(user,drag.itemId,unitIndex,x,y))throw new Error('Предмет не помещается в выбранное место');setPositionWebV1067(user,drag.itemId,unitIndex,{x,y});},drag.source==='slot'?'Предмет снят':'Инвентарь перемещён');}catch(error){notify(error.message||String(error),'warn');}});

  async function handlePointerInventoryDropWebV1067(drag,target,clientX,clientY){const grid=target?.closest?.('[data-web-inventory-grid-v1067]'),slot=target?.closest?.('[data-web-inventory-slot-v1067]');if(!grid&&!slot)return;try{if(slot){const targetType=String(slot.dataset.slotType||''),targetIndex=Number(slot.dataset.slotIndex??-1),item=itemWebV1067(drag.itemId);if(!slotAcceptsWebV1067(targetType,item))throw new Error('Этот предмет нельзя установить в выбранный слот');await commitPlayerMutation(user=>{Object.assign(user,normalizeInventoryPlayerWebV1067(user));const instanceId=window.GRPGItemInstancesV215?.choose(user,drag);if(drag.source==='slot')setSlotWebV1067(user,drag.slotType,drag.slotIndex,'');const owned=ownedQtyWebV1067(user,drag.itemId),equipped=equippedCountWebV1067(user,drag.itemId),targetCurrent=getSlotWebV1067(user,targetType,targetIndex),allowance=targetCurrent===drag.itemId?1:0;if(owned<=equipped-allowance)throw new Error('В инвентаре нет свободного экземпляра этого предмета');setSlotWebV1067(user,targetType,targetIndex,drag.itemId,instanceId);},'Экипировка обновлена');return;}const rect=grid.getBoundingClientRect(),cols=Number(getComputedStyle(grid).getPropertyValue('--inv-cols'))||1,style=getComputedStyle(grid),gap=parseFloat(style.columnGap)||0,rowGap=parseFloat(style.rowGap)||0,cell=(grid.clientWidth-2*(parseFloat(style.paddingLeft)||0)-(cols-1)*gap)/cols,rowHeight=parseFloat(style.gridTemplateRows)||68,x=Math.max(0,Math.min(cols-1,Math.floor((clientX-rect.left-(parseFloat(style.paddingLeft)||0))/(cell+gap)))),y=Math.max(0,Math.floor((clientY-rect.top-(parseFloat(style.paddingTop)||0))/(rowHeight+rowGap)));await commitPlayerMutation(user=>{Object.assign(user,normalizeInventoryPlayerWebV1067(user));let unitIndex=drag.unitIndex;if(drag.source==='slot'){const copies=window.GRPGItemInstancesV215,instanceId=copies?.choose(user,drag);setSlotWebV1067(user,drag.slotType,drag.slotIndex,'');copies?.normalize(user,id=>App.data.items.get(id));unitIndex=user.inventory.find(row=>row.itemId===drag.itemId)?.instancesV215?.findIndex(copy=>copy.id===instanceId)??equippedCountWebV1067(user,drag.itemId);}if(unitIndex<0||!canPlaceWebV1067(user,drag.itemId,unitIndex,x,y))throw new Error('Предмет не помещается в выбранное место');setPositionWebV1067(user,drag.itemId,unitIndex,{x,y});},drag.source==='slot'?'Предмет снят':'Инвентарь перемещён');}catch(error){notify(error.message||String(error),'warn');}}
  let touchInventoryDragWebV1067=null;
  document.addEventListener('pointerdown',event=>{if(window.GRPGInventoryMenuV142 || event.pointerType==='mouse')return;const node=event.target?.closest?.('[data-web-inventory-drag-v1067]');if(!node)return;const drag={source:String(node.dataset.source||''),itemId:String(node.dataset.itemId||''),unitIndex:intNonNegativeWebV1067(node.dataset.unitIndex,-1),slotType:String(node.dataset.slotType||''),slotIndex:Number(node.dataset.slotIndex??-1)};const state={node,drag,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,active:false,timer:null,ghost:null};state.timer=setTimeout(()=>{state.active=true;state.node.classList.add('web-inventory-dragging-v1067');const ghost=state.node.cloneNode(true);ghost.classList.add('web-inventory-touch-ghost-v1067');ghost.removeAttribute('draggable');document.body.appendChild(ghost);state.ghost=ghost;ghost.style.left=`${state.x}px`;ghost.style.top=`${state.y}px`;},280);touchInventoryDragWebV1067=state;});
  document.addEventListener('pointermove',event=>{const state=touchInventoryDragWebV1067;if(!state||state.pointerId!==event.pointerId)return;state.x=event.clientX;state.y=event.clientY;const dist=Math.hypot(event.clientX-state.startX,event.clientY-state.startY);if(!state.active&&dist>10){clearTimeout(state.timer);touchInventoryDragWebV1067=null;return;}if(state.active){event.preventDefault();if(state.ghost){state.ghost.style.left=`${event.clientX}px`;state.ghost.style.top=`${event.clientY}px`;}}},{passive:false});
  document.addEventListener('pointerup',async event=>{const state=touchInventoryDragWebV1067;if(!state||state.pointerId!==event.pointerId)return;clearTimeout(state.timer);touchInventoryDragWebV1067=null;if(!state.active)return;event.preventDefault();event.stopPropagation();state.node.classList.remove('web-inventory-dragging-v1067');state.ghost?.remove();const target=document.elementFromPoint(event.clientX,event.clientY);await handlePointerInventoryDropWebV1067(state.drag,target,event.clientX,event.clientY);},{passive:false});
  document.addEventListener('pointercancel',event=>{const state=touchInventoryDragWebV1067;if(!state||state.pointerId!==event.pointerId)return;clearTimeout(state.timer);state.node.classList.remove('web-inventory-dragging-v1067');state.ghost?.remove();touchInventoryDragWebV1067=null;});

  /* v1.0.71 — transactional daily planetary market */
  const MarketEngineV1071=window.GRPGMarketEngineV1071;
  let marketSelectionWebV1071=null,marketDragWebV1071=null,marketTabWebV1073='goods',lastMarketDayWebV1071=MarketEngineV1071?.rotationKey?.()||'';
  function marketRotationWebV1071(planet=currentPlanet()){
    if(!MarketEngineV1071||!planet)return{rotationKey:'',nextRotationAt:new Date().toISOString(),offers:[],allOffers:[]};
    const campaign=App.data.campaigns.get(App.config?.campaignId||'main')||{};
    return MarketEngineV1071.buildRotation({campaignId:App.config?.campaignId||'main',campaign,gameDate:campaign.marketDate,planet,planets:App.data.planets,equipment:App.data.items,marketState:App.data.state?.marketRuntimeV1071||{claims:{}}});
  }
  function marketSizeWebV1071(item={}){return{w:Math.max(1,Number.parseInt(item.inventoryWidth??item.sizeWidth??1,10)||1),h:Math.max(1,Number.parseInt(item.inventoryHeight??item.sizeHeight??1,10)||1)};}
  function marketItemIsStockWebV1073(item={}){return normalizedItemTypeV1052(item)==='stock';}
  let goodsCategoryWebV144='all';
  function marketTabMatchesWebV1073(item={},tab=marketTabWebV1073){return tab==='stocks'?marketItemIsStockWebV1073(item):!marketItemIsStockWebV1073(item);}
  function marketSellPercentWebV1073(offer,item){const fallback=marketItemIsStockWebV1073(item)?1:.7,rate=Number.isFinite(Number(offer?.sellRate))?Number(offer.sellRate):fallback;return Math.round(rate*100);}
  function marketOfferTileWebV1071(offer){const item=App.data.items.get(offer.itemId);if(!item)return'';const size=marketSizeWebV1071(item),selected=marketSelectionWebV1071?.source==='market'&&marketSelectionWebV1071?.itemId===item.id;return`<button class="market-shop-tile-v1071 ${selected?'selected':''}" ${window.GRPGMarketCategoriesV144.compatible(item,currentPlayer(),id=>App.data.items.get(id))?'data-compatible-equipment':''} type="button" draggable="true" data-web-market-drag-v1071 data-source="market" data-item-id="${esc(item.id)}" style="grid-column:span ${size.w};grid-row:span ${size.h}" title="${esc(item.name||item.id)} · ${size.w}×${size.h}">${renderEntityThumb(item)}<span class="market-tile-name-v1071">${esc(item.name||item.id)}</span><span class="market-tile-meta-v1071">${size.w}×${size.h}${offer.unique?' · Уникальный':''}</span><b class="market-tile-price-v1071">${formatCredits(offer.price)}</b></button>`;}
  function marketInventoryWebV1071(player,offers,tab=marketTabWebV1073){const layout=buildInventoryLayoutWebV1067(player),offerMap=new Map(offers.map(offer=>[offer.itemId,offer]));const cells=Array.from({length:layout.size},(_,index)=>`<div class="market-inventory-cell-v1071" style="grid-column:${index%layout.cols+1};grid-row:${Math.floor(index/layout.cols)+1}"></div>`).join('');const visible=layout.instances.filter(inst=>marketTabMatchesWebV1073(inst.item,tab));const tiles=visible.map(inst=>{const offer=offerMap.get(inst.itemId),selected=marketSelectionWebV1071?.source==='inventory'&&marketSelectionWebV1071?.itemId===inst.itemId&&Number(marketSelectionWebV1071?.unitIndex)===Number(inst.unitIndex);return`<button class="market-inventory-tile-v1071 ${selected?'selected':''} ${offer?'sellable':'not-sellable'}" type="button" draggable="true" data-web-market-drag-v1071 data-source="inventory" data-item-id="${esc(inst.itemId)}" data-unit-index="${inst.unitIndex}" style="grid-column:${inst.pos.x+1}/span ${inst.w};grid-row:${inst.pos.y+1}/span ${inst.h}" title="${esc(inst.item.name||inst.itemId)}${offer?` · Продажа за ${formatCredits(offer.sellPrice)}`:' · Сегодня не принимается'}">${renderEntityThumb(inst.item)}<span>${esc(inst.item.name||inst.itemId)}</span><small>${inst.w}×${inst.h}${offer?` · ${formatCredits(offer.sellPrice)}`:''}</small></button>`;}).join('');const overflow=layout.overflow.filter(inst=>marketTabMatchesWebV1073(inst.item||App.data.items.get(inst.itemId),tab));return`<div class="market-inventory-grid-v1071" data-web-market-inventory-drop-v1071 style="--inv-cols:${layout.cols};--inv-rows:${layout.rows}">${cells}${tiles}</div>${overflow.length?`<div class="web-inventory-overflow-v1067"><b>Не помещается: ${overflow.length}</b></div>`:''}`;}
  function marketTypeLabelWebV1071(item={}){const type=normalizedItemTypeV1052(item);return({weapon:'Оружие',shield:'Щиты',grenade:'Граната',turret:'Турель',drone:'Дрон',armor:'Броня',implant:'Имплант',stock:'Акции'})[type]||'Снаряжение';}
  function marketWeaponSlotLabelWebV1071(value){return({primary:'Основное',secondary:'Вторичное',versatile:'Универсальное'})[String(value||'primary')]||String(value||'Основное');}
  function marketRequirementTextWebV1071(item={}){const req=item.requirements&&typeof item.requirements==='object'?item.requirements:{};const rows=ABILITIES_V1052.filter(row=>Number(req[row.key]||0)>0).map(row=>`${row.short} ${Number(req[row.key])}`);return rows.length?rows.join(' · '):'нет';}
  function marketItemDetailsWebV1071(item,offer){const type=normalizedItemTypeV1052(item),size=marketSizeWebV1071(item),mass=Number(item.mass??item.weight??1),facts=[`Тип: ${marketTypeLabelWebV1071(item)}`,item.rarity?`Редкость: ${item.rarity}`:'',`Размер: ${size.w}×${size.h}`,`Масса: ${Number.isFinite(mass)?mass:1}`,offer?.unique?'Уникальный предмет':''];if(type==='weapon'){if(item.damage)facts.push(`Урон: ${item.damage}`);if(Number(item.range||0)>0)facts.push(`Дальность: ${Number(item.range)}`);if(Number(item.hitBonus))facts.push(`Попадание: ${Number(item.hitBonus)>0?'+':''}${Number(item.hitBonus)}`);facts.push(`Слот: ${marketWeaponSlotLabelWebV1071(item.weaponSlot)}`);}if(type==='grenade'){if(item.damage)facts.push(`Урон: ${item.damage}`);facts.push(`Бросок: ${Number(item.grenadeRange||0)}`,`Радиус: ${Number(item.grenadeRadius||0)}`);}if(['turret','drone'].includes(type)){if(item.damage)facts.push(`Урон: ${item.damage}`);facts.push(`Дальность: ${Number(item.range||0)}`,`HP: ${Number(item.unitHp||10)}`,`КБ: ${Number(item.unitArmorClass||10)}`);if(type==='drone')facts.push(`Движение: ${Number(item.unitMoveRange||0)}`);}if(type==='armor'&&Number(item.armorClass||0)>0)facts.push(`Класс брони: ${Number(item.armorClass)}`);if(type==='implant')facts.push(`Требуемая энергия: ${Number(item.energyRequired??item.requiredEnergy??0)}`);const tags=Array.isArray(item.tags)?item.tags.map(tag=>String(tag||'').trim()).filter(Boolean):[];return`<div class="market-selection-facts-v1071">${facts.filter(Boolean).map(fact=>`<span class="pill">${esc(fact)}</span>`).join('')}${window.GRPGItemFactsV141?.pills(item,{excludeLabels:facts})||''}</div><div class="market-selection-description-v1071">${window.GRPGItemFactsV141.description(item)}</div><div class="market-selection-requirements-v1071"><b>Требования:</b> ${esc(marketRequirementTextWebV1071(item))}</div>${tags.length?`<div class="market-selection-tags-v1071"><b>Категории:</b> ${esc(tags.join(' · '))}</div>`:''}`;}
  function quantityControlsWebV139({player,item,offer,buy,stock,owned=0,disabled=false,capacity={ok:true}}){
    if(!buy&&!stock)return`<button class="primary" type="button" data-web-market-action-v1071="sell" ${disabled?'disabled':''}>ПРОДАТЬ</button>`;
    const unitPrice=Math.max(0,Number(buy?offer?.price:offer?.sellPrice)||0),credits=Math.max(0,Number(player?.credits)||0),affordable=buy?(unitPrice>0?Math.floor(credits/unitPrice):10000):Math.max(0,Math.trunc(Number(owned)||0)),limit=Math.max(0,Math.min(10000,offer?.unique?1:affordable)),action=buy?'buy':'sell',actionAttr=stock?'data-web-stock-action-v1074':'data-web-market-action-v1071';
    return`<div class="market-quantity-v139" data-web-market-quantity-v139 data-item-id="${esc(item.id)}" data-action="${action}" data-stock="${stock?'1':'0'}" data-unit-price="${unitPrice}" data-limit="${limit}"><label>Количество</label><div class="market-quantity-input-v139"><button class="secondary" type="button" data-web-market-qty-step-v139="-1" aria-label="Уменьшить количество">−</button><input class="input" type="number" inputmode="numeric" min="1" max="${Math.max(1,limit)}" step="1" value="1" data-web-market-qty-input-v139 aria-label="Количество для операции"><button class="secondary" type="button" data-web-market-qty-step-v139="1" aria-label="Увеличить количество">+</button></div><div class="market-quantity-total-v139"><span>Итого</span><b data-web-market-qty-total-v139>${formatCredits(unitPrice)}</b></div><small class="market-quantity-error-v139 ${capacity?.ok===false?'visible':''}" data-web-market-qty-error-v139>${capacity?.ok===false?esc(capacity.reason):limit<1?(buy?'Недостаточно кредитов.':'В портфеле нет этой акции.'):''}</small><button class="primary" type="button" ${actionAttr}="${action}" ${disabled||limit<1||capacity?.ok===false?'disabled':''}>${buy?'КУПИТЬ':'ПРОДАТЬ'} · 1 ${stock?'акц.':'шт.'}</button></div>`;
  }
  function updateMarketQuantityWebV139(control){
    if(!control)return 1;const input=control.querySelector('[data-web-market-qty-input-v139]'),button=control.querySelector('[data-web-market-action-v1071],[data-web-stock-action-v1074]'),error=control.querySelector('[data-web-market-qty-error-v139]'),total=control.querySelector('[data-web-market-qty-total-v139]'),limit=Math.max(0,Math.trunc(Number(control.dataset.limit)||0)),unitPrice=Math.max(0,Number(control.dataset.unitPrice)||0),action=control.dataset.action==='sell'?'sell':'buy',stock=control.dataset.stock==='1';
    let quantity=Math.trunc(Number(input?.value)||1);quantity=Math.max(1,Math.min(Math.max(1,limit),quantity));if(input)input.value=String(quantity);if(total)total.textContent=formatCredits(unitPrice*quantity);let message=limit<1?(action==='buy'?'Недостаточно кредитов.':'В портфеле нет этой акции.') : '';
    if(!message&&action==='buy'&&!stock){const check=canAddInventoryItemWebV1067(currentPlayer(),String(control.dataset.itemId||''),quantity);if(check?.ok===false)message=check.reason;}
    if(error){error.textContent=message;error.classList.toggle('visible',Boolean(message));}if(button){button.disabled=Boolean(message)||limit<1;button.textContent=`${action==='buy'?'КУПИТЬ':'ПРОДАТЬ'} · ${quantity} ${stock?'акц.':'шт.'}`;}return quantity;
  }
  function marketSelectionWebMarkupV1071(rotation,player){const item=marketSelectionWebV1071?.itemId?App.data.items.get(marketSelectionWebV1071.itemId):null;if(!item)return'<div class="market-selection-empty-v1071">Выберите плитку товара или предмета.</div>';const buy=marketSelectionWebV1071.source==='market',offer=(buy?rotation.offers:rotation.allOffers).find(row=>row.itemId===item.id),capacity=buy?canAddInventoryItemWebV1067(player,item.id,1):{ok:true},disabled=!offer||(buy&&(!capacity.ok||Number(player.credits||0)<Number(offer.price||0))),sellPercent=marketSellPercentWebV1073(offer,item);return`<div class="market-selection-card-v1071">${renderEntityThumb(item)}<div class="market-selection-details-v1071"><div class="market-selection-heading-v1071"><b>${esc(item.name||item.id)}</b><strong>${buy?`Покупка: ${formatCredits(offer?.price||0)}`:offer?`Продажа: ${formatCredits(offer.sellPrice)} (${sellPercent}%)`:'Сегодня этот товар не принимается'}</strong></div>${marketItemDetailsWebV1071(item,offer)}</div>${quantityControlsWebV139({player,item,offer,buy,stock:false,disabled,capacity})}</div>`;}
  renderMarket=function(){
    const root=$('#screen-market'),player=currentPlayer(),planet=currentPlanet();
    setTopbar('Торговый терминал','Ежедневная ротация ассортимента и цен');
    if(!player||!planet){root.innerHTML='<div class="placeholder market-disabled">Терминал заблокирован. У профиля нет текущей планеты.</div>';return;}
    const rotation=marketRotationWebV1071(planet);
    const visibleOffers=rotation.offers.filter(offer=>marketTabMatchesWebV1073(App.data.items.get(offer.itemId)));
    const visibleAllOffers=rotation.allOffers.filter(offer=>marketTabMatchesWebV1073(App.data.items.get(offer.itemId)));
    const categoryApi=window.GRPGMarketCategoriesV144;
    const categories=categoryApi.categories(visibleOffers,id=>App.data.items.get(id));
    if(goodsCategoryWebV144!=='all'&&!categories.some(row=>row.label===goodsCategoryWebV144))goodsCategoryWebV144='all';
    const filteredOffers=marketTabWebV1073==='goods'&&goodsCategoryWebV144!=='all'?visibleOffers.filter(row=>categoryApi.category(App.data.items.get(row.itemId))===goodsCategoryWebV144):visibleOffers;
    const categoryPicker=marketTabWebV1073==='goods'?`<div class="market-categories-v144" role="group" aria-label="Категории товаров"><button class="secondary ${goodsCategoryWebV144==='all'?'active':''}" type="button" aria-pressed="${goodsCategoryWebV144==='all'}" data-web-market-category-v144="all">Все <span>${visibleOffers.length}</span></button>${categories.map(row=>`<button class="secondary ${goodsCategoryWebV144===row.label?'active':''}" type="button" aria-pressed="${goodsCategoryWebV144===row.label}" data-web-market-category-v144="${esc(row.label)}">${esc(row.label)} <span>${row.count}</span></button>`).join('')}</div>`:'';
    if(marketSelectionWebV1071&&(!marketTabMatchesWebV1073(App.data.items.get(marketSelectionWebV1071.itemId))||(marketSelectionWebV1071.source==='market'&&!visibleOffers.some(offer=>offer.itemId===marketSelectionWebV1071.itemId))))marketSelectionWebV1071=null;
    root.classList.toggle('highlight-compatible-equipment',categoryApi.highlight);
    root.innerHTML=`<div class="market-terminal-v1071"><div class="hero-card market-hero-v1071"><div class="section-head"><div><div class="eyebrow">ТОРГОВЫЙ ТЕРМИНАЛ</div><div class="section-title">${esc(planet.name)}</div><div class="small-note">Игровой день рынка: ${esc(formatDate(rotation.rotationKey))}</div></div><div class="pill">Баланс: ${formatCredits(player.credits||0)}</div></div></div><div class="market-tabs-v1073" role="tablist" aria-label="Раздел торгового терминала"><button class="secondary ${marketTabWebV1073==='goods'?'active':''}" type="button" role="tab" aria-selected="${marketTabWebV1073==='goods'}" data-web-market-tab-v1073="goods">ТОВАРЫ</button></div><div class="market-access-banner-v1071 ok">Покупка доступна. Обычные товары продаются за 70% текущей цены.</div><div class="market-dual-grid-v1071"><section class="market-pane-v1071 market-stock-pane-v1071" data-web-market-stock-drop-v1071><div class="market-pane-head-v1071"><div><span class="eyebrow">${marketTabWebV1073==='stocks'?'АКЦИИ':'ТОВАРЫ'}</span><b>${marketTabWebV1073==='stocks'?'Акции':'Товары'}</b></div><span>${filteredOffers.length} поз.</span></div>${categoryPicker}${marketTabWebV1073==='goods'?categoryApi.compatibilityToggle():''}<div class="market-shop-grid-v1071">${filteredOffers.map(marketOfferTileWebV1071).join('')||`<div class="placeholder">В текущей ротации нет ${marketTabWebV1073==='stocks'?'акций':'товаров'}.</div>`}</div></section><section class="market-pane-v1071"><div class="market-pane-head-v1071"><div><span class="eyebrow">ИНВЕНТАРЬ</span><b>${marketTabWebV1073==='stocks'?'Портфель':'Инвентарь'}</b></div><span>${formatCredits(player.credits||0)}</span></div>${marketInventoryWebV1071(player,visibleAllOffers,marketTabWebV1073)}</section></div>${marketSelectionWebMarkupV1071(rotation,player)}</div>`;
  };
  async function transactMarketWebV1071(payload) {
    if(MarketEngineV1071.isStock(App.data.items.get(payload.itemId)||{}))throw Error('Биржа отключена');
    const player=currentPlayer(),planet=currentPlanet();
    if(!player||!planet)throw new Error('Торговый терминал недоступен');
    return playerWritesV135.run(player.id,async()=>{
      const key='grpgi.market.pending.v139:'+App.config.campaignId+':'+player.id;
      const intent={campaignId:App.config.campaignId,playerId:player.id,planetId:planet.id,...payload};
      let saved=null;try{saved=JSON.parse(localStorage.getItem(key)||'null');}catch{}
      if(saved&&!window.GRPGPlayerSyncCoreV135.equal(saved.intent,intent))throw new Error('Предыдущая торговая операция не подтверждена. Повторите её перед новой покупкой.');
      const request=saved?.request||{...intent,operationId:window.GRPGPlayerSyncCoreV135.operationId(),updatedBy:App.config.deviceLabel||'web-market'};
      localStorage.setItem(key,JSON.stringify({intent,request}));
      let result;
      for(let attempt=0;attempt<3;attempt++){
        try{result=await pbFetch(App.config,'/api/grpgi/market/transaction-v139',{method:'POST',json:request});break;}
        catch(error){if(error.status&&error.status<500){localStorage.removeItem(key);throw error;}if(attempt===2)throw error;}
      }
      if(!result?.ok)throw new Error(result?.message||'Операция рынка не выполнена');
      localStorage.removeItem(key);
      if(result.player){
        const row=normalizePlayerRow({playerId:player.id,campaignId:App.config.campaignId,playerJson:result.player,version:result.playerVersion,updatedAt:result.playerUpdatedAt,updatedBy:result.playerUpdatedBy,clientUpdatedAt:result.playerClientUpdatedAt});
        const current=App.data.playerRows.get(player.id);
        if(!current||Number(row.version)>=Number(current.version))App.data.playerRows.set(player.id,row);
        App.data.players=buildPlayerMap(App.cache.snapshot,Array.from(App.data.playerRows.values()));
      }
      marketSelectionWebV1071=null;
      await saveCache();if(result.snapshotChanged)await pullEverything({silent:true,render:false});
      renderMarket();notify(payload.action==='buy'?'Покупка завершена':'Продажа завершена','ok');return result;
    });
  }

  document.addEventListener('click',event=>{const tab=event.target?.closest?.('[data-web-market-tab-v1073]');if(tab&&tab.closest('#screen-market')){marketTabWebV1073='goods';marketSelectionWebV1071=null;renderMarket();return;}const category=event.target?.closest?.('[data-web-market-category-v144]');if(category&&category.closest('#screen-market')){goodsCategoryWebV144=category.dataset.webMarketCategoryV144;marketSelectionWebV1071=null;renderMarket();return;}const tile=event.target?.closest?.('[data-web-market-drag-v1071]');if(tile&&tile.closest('#screen-market')){marketSelectionWebV1071={source:String(tile.dataset.source||''),itemId:String(tile.dataset.itemId||''),unitIndex:Number(tile.dataset.unitIndex??-1)};renderMarket();return;}const action=event.target?.closest?.('[data-web-market-action-v1071]');if(!action||!marketSelectionWebV1071)return;const control=action.closest('[data-web-market-quantity-v139]'),quantity=control?updateMarketQuantityWebV139(control):1;if(action.disabled)return;transactMarketWebV1071({action:String(action.dataset.webMarketActionV1071),itemId:marketSelectionWebV1071.itemId,unitIndex:marketSelectionWebV1071.unitIndex,quantity}).catch(error=>notify(error.message||String(error),'err'));});
  document.addEventListener('dragstart',event=>{const node=event.target?.closest?.('[data-web-market-drag-v1071]');if(!node)return;marketDragWebV1071={source:String(node.dataset.source||''),itemId:String(node.dataset.itemId||''),unitIndex:Number(node.dataset.unitIndex??-1)};event.dataTransfer.effectAllowed=marketDragWebV1071.source==='market'?'copy':'move';try{event.dataTransfer.setData('text/plain',marketDragWebV1071.itemId);}catch{}node.classList.add('market-dragging-v1071');});
  document.addEventListener('dragend',event=>{event.target?.closest?.('[data-web-market-drag-v1071]')?.classList.remove('market-dragging-v1071');marketDragWebV1071=null;});
  document.addEventListener('dragover',event=>{if(!marketDragWebV1071)return;const target=marketDragWebV1071.source==='market'?event.target?.closest?.('[data-web-market-inventory-drop-v1071]'):event.target?.closest?.('[data-web-market-stock-drop-v1071]');if(target){event.preventDefault();event.dataTransfer.dropEffect=marketDragWebV1071.source==='market'?'copy':'move';}});
  document.addEventListener('drop',event=>{if(!marketDragWebV1071)return;const inventory=event.target?.closest?.('[data-web-market-inventory-drop-v1071]'),stock=event.target?.closest?.('[data-web-market-stock-drop-v1071]');if((marketDragWebV1071.source==='market'&&!inventory)||(marketDragWebV1071.source==='inventory'&&!stock))return;event.preventDefault();const payload={action:marketDragWebV1071.source==='market'?'buy':'sell',itemId:marketDragWebV1071.itemId,unitIndex:marketDragWebV1071.unitIndex};if(inventory){const rect=inventory.getBoundingClientRect(),cols=Number(getComputedStyle(inventory).getPropertyValue('--inv-cols'))||1,cell=rect.width/cols;payload.targetPosition={x:Math.max(0,Math.min(cols-1,Math.floor((event.clientX-rect.left)/cell))),y:Math.max(0,Math.floor((event.clientY-rect.top)/cell))};}marketDragWebV1071=null;transactMarketWebV1071(payload).catch(error=>notify(error.message||String(error),'err'));});
  setInterval(()=>{const key=MarketEngineV1071?.rotationKey?.()||'';if(key&&key!==lastMarketDayWebV1071){lastMarketDayWebV1071=key;marketSelectionWebV1071=null;if(App.ui.screen==='market')renderMarket();}},60000);

  /* v1.0.74 — global securities exchange and non-inventory portfolio */
  let stockSelectionWebV1074=null,stockDragWebV1074=null,stockExchangeWebV148=null,stockTimeframeWebV148='1h',stockOrderViewWebV150='new';
  const stockAccountKeyWeb=()=>String(App.config?.campaignId||'')+':'+currentPlayer()?.id;
  let stockPortfolioRevisionWeb=0;
  const closeStockPositionWeb=window.GRPGStockTicketV214?.positionCloser?.({
    send:(playerId,payload)=>pbFetch(App.config,'/api/grpgi/stock-exchange-v148/order',{
      method:'POST',json:{campaignId:App.config.campaignId,playerId,...payload}
    }),
    filled:(result,key)=>{
      if(key!==stockAccountKeyWeb())return;
      stockPortfolioRevisionWeb++;
      stockExchangeWebV148=result;
      if(result.player)Object.assign(currentPlayer(),result.player);
      if(App.ui.screen==='market')renderMarket();
      notify('Позиция закрыта в указанном количестве','ok');
    },
    report:message=>notify(message,'err')
  });
  function mountStockCloseWeb(root){
    closeStockPositionWeb?.(root,{accountKey:stockAccountKeyWeb(),player:currentPlayer(),
      ready:Boolean(liveStockQuoteWebV148(stockSelectionWebV1074?.itemId))});
  }
  const stockPeriodCountsWebV150={'1h':60,'3h':180,'6h':360},stockPeriodLabelsWebV150={'1h':'1 ч','3h':'3 ч','6h':'6 ч'};
  const stockOrderTypeLabelsWebV150={market:'Рыночная',limit:'Лимитная',stop_loss:'Стоп-лосс',take_profit:'Тейк-профит',trailing_stop:'Трейлинг-стоп'};
  const stockOrderIntentLabelsWebV150={open_long:'Открыть лонг',close_long:'Закрыть лонг',open_short:'Открыть шорт',close_short:'Закрыть шорт'};
  const stockOrderStatusLabelsWebV150={pending:'Активна',filled:'Исполнена',cancelled:'Отменена',rejected:'Отклонена'};
  async function refreshStockExchangeWebV148({forceOrders=false}={}){return;const player=currentPlayer();if(!player?.id)return;const revision=stockPortfolioRevisionWeb,key=stockAccountKeyWeb();try{const itemId=stockSelectionWebV1074?.itemId||'';const result=await pbFetch(App.config,`/api/grpgi/stock-exchange-v148?campaignId=${encodeURIComponent(App.config.campaignId)}&playerId=${encodeURIComponent(player.id)}&itemId=${encodeURIComponent(itemId)}`);if(result?.ok&&revision===stockPortfolioRevisionWeb&&key===stockAccountKeyWeb()){stockExchangeWebV148=result;if(result.player)Object.assign(player,result.player);if(marketTabWebV1073==='stocks'&&App.ui.screen==='market')patchStockExchangeWebV149({forceOrders});}}catch(error){console.warn('[stock-v148]',error.message);}}
  function liveStockQuoteWebV148(itemId){return stockExchangeWebV148?.quotes?.find?.(row=>row.itemId===itemId)||null;}
  function stockPeriodRowsWebV150(itemId){return(stockExchangeWebV148?.candles?.[itemId]||[]).slice(-(stockPeriodCountsWebV150[stockTimeframeWebV148]||60));}
  function stockPeriodChangeWebV150(itemId){const rows=stockPeriodRowsWebV150(itemId),quote=liveStockQuoteWebV148(itemId),price=Number(quote?.price||rows.at(-1)?.close||0),start=Number(rows[0]?.open||0);if(!(start>0))return{change:0,percent:0,available:false};const change=price-start;return{change,percent:change/start*100,available:true};}
  function stockPeriodChangeMarkupWebV150(itemId){const value=stockPeriodChangeWebV150(itemId),up=value.change>=0;return`<strong class="${up?'up':'down'}">${up?'▲':'▼'} ${Math.abs(value.percent).toFixed(2)}% · ${signedCreditsWebV1074(value.change)} за ${stockPeriodLabelsWebV150[stockTimeframeWebV148]}</strong>`;}
  function patchStockExchangeWebV149({forceOrders=false}={}){const root=$('#screen-market');if(!root)return;patchStockLossModeWeb(root);mountStockCloseWeb(root);const id=stockSelectionWebV1074?.itemId||'';root.querySelectorAll('[data-web-stock-v1074][data-source="market"][data-item-id]').forEach(tile=>{const q=liveStockQuoteWebV148(tile.dataset.itemId);if(!q)return;const price=tile.querySelector('strong'),change=tile.querySelector('small'),period=tile.dataset.itemId===id&&stockPeriodRowsWebV150(id).length?stockPeriodChangeWebV150(id):{change:Number(q.change||0),percent:Number(q.changePercent||0)},up=period.change>=0;tile.classList.remove('up','down','flat');tile.classList.add(stockChangeClassWebV1074(period.change));if(price)price.textContent=formatCredits(q.price);if(change)change.textContent=`${up?'▲':'▼'} ${Math.abs(period.percent).toFixed(2)}% · ${signedCreditsWebV1074(period.change)}${tile.dataset.itemId===id?` за ${stockPeriodLabelsWebV150[stockTimeframeWebV148]}`:''}`;});const selection=root.querySelector('.stock-selection-v1074');if(!selection||!id)return;const old=selection.querySelector('.stock-ta-v148,.stock-chart-empty-v148'),editing=document.activeElement?.closest?.('.stock-orders-v148,.stock-dm-v149');if(old&&!editing)old.outerHTML=stockTechnicalWebV148(id);const orderPanel=selection.querySelector('.stock-orders-v148'),item=App.data.items.get(id);if(item&&orderPanel&&(forceOrders||!editing))orderPanel.outerHTML=stockOrderPanelWebV148(item);window.GRPGStockTicketV214.hydrate(selection.querySelector('.stock-orders-v148'),{prefix:'web-',accountKey:String(App.config?.campaignId||'')+':'+currentPlayer()?.id,itemId:id,player:currentPlayer()||{},quotePrice:liveStockQuoteWebV148(id)?.price,tradeRate:stockExchangeWebV148?.fees?.tradeRate});const q=liveStockQuoteWebV148(id),box=selection.querySelector('.stock-selection-quote-v1074'),period=stockPeriodChangeWebV150(id);if(q&&box){box.classList.remove('up','down','flat');box.classList.add(stockChangeClassWebV1074(period.change));box.innerHTML=`<span>Серверная цена · ${esc(q.regime||'ожидание')}</span><b>${formatCredits(q.price)}</b><small>Изменение от начала выбранного периода</small>${stockPeriodChangeMarkupWebV150(id)}`;}}
  function stockTechnicalWebV148(itemId){const rows=stockPeriodRowsWebV150(itemId);if(!rows.length)return'<div class="stock-chart-empty-v148">Сервер накапливает историю котировок…</div>';const values=rows.flatMap(row=>[Number(row.high),Number(row.low)]),rawMin=Math.min(...values),rawMax=Math.max(...values),margin=Math.max(.01,(rawMax-rawMin)*.08),min=Math.max(0,rawMin-margin),max=rawMax+margin,span=Math.max(.01,max-min),w=760,h=250,l=116,r=16,t=18,b=28,pw=w-l-r,ph=h-t-b,step=pw/rows.length,y=value=>t+(max-Number(value))/span*ph,candles=rows.map((row,index)=>{const x=l+step*(index+.5),up=Number(row.close)>=Number(row.open);return`<g class="${up?'up':'down'}"><line x1="${x}" y1="${y(row.high)}" x2="${x}" y2="${y(row.low)}"/><rect x="${x-Math.max(1,step*.25)}" y="${Math.min(y(row.open),y(row.close))}" width="${Math.max(2,step*.5)}" height="${Math.max(1,Math.abs(y(row.open)-y(row.close)))}"/></g>`;}).join(''),indicator=liveStockQuoteWebV148(itemId)?.indicators||{},grid=Array.from({length:5},(_,i)=>{const value=max-span*i/4,gy=t+ph*i/4;return `<g class="stock-grid-v183"><line x1="${l}" y1="${gy}" x2="${w-r}" y2="${gy}"/><text x="${l-8}" y="${gy+4}">${esc(Number(value).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:4}))}</text></g>`;}).join('');return`<div class="stock-ta-v148"><div class="stock-chart-head-v149"><div><b>Динамика цены</b><small>Изменение считается от начала периода</small></div><div class="stock-timeframes-v148">${['1h','3h','6h'].map(value=>`<button type="button" class="secondary ${stockTimeframeWebV148===value?'active':''}" data-web-stock-timeframe-v148="${value}">${stockPeriodLabelsWebV150[value]}</button>`).join('')}</div></div><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Свечной график с ценовой шкалой">${grid}${candles}</svg><div class="stock-legend-v149"><span class="up">■ Рост</span><span class="down">■ Снижение</span>${stockPeriodChangeMarkupWebV150(itemId)}</div><div class="stock-indicators-v148"><span>SMA 5 <b>${indicator.sma5==null?'—':formatCredits(indicator.sma5)}</b></span><span>SMA 20 <b>${indicator.sma20==null?'—':formatCredits(indicator.sma20)}</b></span><span>RSI 14 <b>${indicator.rsi14==null?'—':Number(indicator.rsi14).toFixed(1)}</b></span></div></div>`;}
  function stockOrderPriceWebV150(order){if(order.status==='filled')return`Исполнено: ${formatCredits(order.fillPrice)}`;if(order.type==='limit')return`Лимит: ${formatCredits(order.limitPrice)}`;if(['stop_loss','take_profit'].includes(order.type))return`Активация: ${formatCredits(order.triggerPrice)}`;if(order.type==='trailing_stop')return`Отклонение: ${Number(order.trailingPercent||0).toFixed(1)}%`;return'По рынку';}
  function stockOrderTimeWebV150(order){const date=new Date(order.filledAt||order.cancelledAt||order.createdAt||0);return Number.isFinite(date.getTime())?date.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';}
  function stockOrderListWebV150(itemId){const rows=(stockExchangeWebV148?.orders||[]).filter(row=>row.itemId===itemId),pending=rows.filter(row=>row.status==='pending'),shown=stockOrderViewWebV150==='active'?pending:rows;return`<div class="stock-order-history-v150"><div class="stock-order-filter-v150"><button class="secondary ${stockOrderViewWebV150==='active'?'active':''}" type="button" data-web-stock-order-view-v150="active">АКТИВНЫЕ · ${pending.length}</button><button class="secondary ${stockOrderViewWebV150==='all'?'active':''}" type="button" data-web-stock-order-view-v150="all">ВСЕ · ${rows.length}</button></div>${shown.length?shown.map(order=>`<div class="stock-order-row-v150 ${esc(order.status)}"><div><b>${esc(stockOrderTypeLabelsWebV150[order.type]||order.type)} · ${esc(stockOrderIntentLabelsWebV150[order.intent]||order.intent)}</b><span>${Number(order.quantity||0)} шт. · ×${Number(order.leverage||1)} · ${esc(stockOrderPriceWebV150(order))} · ${esc(stockOrderTimeWebV150(order))}</span></div><div><span class="stock-order-status-v150">${esc(stockOrderStatusLabelsWebV150[order.status]||order.status)}</span>${order.status==='pending'?`<button class="secondary" type="button" data-web-stock-cancel-v148="${esc(order.id)}">ОТМЕНИТЬ</button>`:''}</div>${order.message?`<small>${esc(order.message)}</small>`:''}</div>`).join(''):'<div class="stock-chart-empty-v148">Заявок в этом разделе нет.</div>'}</div>`;}
function stockFeesV213(fees){if(!fees)return 'Тарифы загрузятся с сервера.';const pct=v=>(Number(v)*100).toLocaleString('ru-RU',{maximumFractionDigits:4});return `Комиссия открытия/закрытия: ${pct(fees.tradeRate)}% от суммы сделки; плечо: ${pct(fees.borrowDailyRate)}% в сутки от заёмной суммы; хранение: ${pct(fees.custodyDailyRate)}% в сутки от текущей стоимости позиции.`;}
  function stockOrderPanelWebV148(item){return window.GRPGStockTicketV214.render(stockOrderMarkupV214(item),{prefix:'web-',accountKey:String(App.config?.campaignId||'')+':'+currentPlayer()?.id,itemId:item.id,player:currentPlayer()||{},quotePrice:liveStockQuoteWebV148(item.id)?.price,tradeRate:stockExchangeWebV148?.fees?.tradeRate});}
  function stockOrderMarkupV214(item){const rows=(stockExchangeWebV148?.orders||[]).filter(row=>row.itemId===item.id),pending=rows.filter(row=>row.status==='pending').length,tabs=`<div class="stock-order-mode-v150"><button class="secondary ${stockOrderViewWebV150==='new'?'active':''}" type="button" data-web-stock-order-view-v150="new">НОВАЯ ЗАЯВКА</button><button class="secondary ${stockOrderViewWebV150!=='new'?'active':''}" type="button" data-web-stock-order-view-v150="active">МОИ ЗАЯВКИ${pending?` · ${pending}`:''}</button></div>`;if(stockOrderViewWebV150!=='new')return`<div class="stock-orders-v148" data-order-type="market">${tabs}${stockOrderListWebV150(item.id)}</div>`;return`<div class="stock-orders-v148" data-order-type="market">${tabs}<div class="stock-order-tabs-v148"><b>Параметры</b><span>Исполняется сервером, даже когда сайт закрыт</span></div><div class="stock-order-grid-v148"><label>Операция<select class="input" data-web-stock-order-intent-v148><option value="open_long">Открыть лонг</option><option value="close_long">Закрыть лонг</option><option value="open_short">Открыть шорт</option><option value="close_short">Закрыть шорт</option></select></label><label>Тип<select class="input" data-web-stock-order-type-v148><option value="market">Рыночная</option><option value="limit">Лимитная</option></select></label><label>Количество<input class="input" type="number" min="1" max="1000000" value="1" data-web-stock-order-quantity-v148></label><label class="stock-field-trigger-v149">Цена активации<input class="input" type="number" min="0.01" step="0.01" data-web-stock-order-trigger-v148></label><label class="stock-field-limit-v149">Лимитная цена<input class="input" type="number" min="0.01" step="0.01" data-web-stock-order-limit-v148></label><label class="stock-field-trailing-v149">Отклонение, %<input class="input" type="number" min=".1" max="50" step=".1" value="1" data-web-stock-order-trailing-v148></label><label>Стоп-лосс (необязательно)<input class="input" type="number" min="0.01" step="0.01" placeholder="Не задан" data-web-stock-stop-loss-v213></label><label>Тейк-профит (необязательно)<input class="input" type="number" min="0.01" step="0.01" placeholder="Не задан" data-web-stock-take-profit-v213></label><label>Плечо (уменьшает залог)<select class="input" data-web-stock-order-leverage-v148><option value="1">×1</option><option value="2">×2</option><option value="3">×3</option></select></label><button class="primary stock-submit-v149" type="button" data-web-stock-submit-v148="${esc(item.id)}">РАЗМЕСТИТЬ</button></div><p class="small-note">Защита относится к открываемой позиции: после исполнения стоп-лосс и тейк-профит закроют её автоматически; срабатывание одного отменяет второй. Частичное закрытие уменьшает защиту. ${stockFeesV213(stockExchangeWebV148?.fees)} Сборы за плечо и хранение начисляются по реальному времени, включая время без входа. Баланс может стать отрицательным; открытие новых позиций требует достаточных средств.</p></div>`;}
  let stockLossModePending=false;
  function patchStockLossModeWeb(root){
    const control=root?.querySelector('[data-web-stock-loss-mode]');
    if(!control)return;
    control.checked=stockExchangeWebV148?.lossMode===true;
    control.disabled=stockLossModePending||typeof stockExchangeWebV148?.lossMode!=='boolean';
  }
  document.addEventListener('change',async event=>{
    const control=event.target.closest?.('[data-web-stock-loss-mode]');
    if(!control||control.disabled||stockLossModePending)return;
    const playerId=currentPlayer()?.id,campaignId=App.config.campaignId;
    stockLossModePending=true;
    control.disabled=true;
    try{
      const result=await pbFetch(App.config,'/api/grpgi/stock-exchange-v148/mode',{
        method:'POST',json:{campaignId,playerId,lossMode:control.checked}
      });
      if(!result?.ok)throw Error(result?.message||'Не удалось сохранить режим биржи');
      if(currentPlayer()?.id===playerId&&App.config.campaignId===campaignId&&stockExchangeWebV148)stockExchangeWebV148.lossMode=result.lossMode;
    }catch(error){notify(error.message,'err');}
    finally{
      stockLossModePending=false;
      patchStockLossModeWeb($('#screen-market'));
      refreshStockExchangeWebV148();
    }
  });
  function stockDmPanelWebV149(item){const role=String(currentPlayer()?.role||'').toLowerCase();if(!['gm','dm','master'].includes(role))return'';return`<div class="stock-dm-v149"><div class="stock-order-tabs-v148"><b>Управление ДМа</b><span>Импульс приводит цену к указанному изменению за весь срок. Новый импульс заменяет предыдущий.</span></div><label><input type="checkbox" data-web-stock-loss-mode disabled> Режим потерь для всей кампании</label><div class="stock-dm-grid-v149"><label>Точная цена<input class="input" type="number" min=".01" step=".01" placeholder="Без изменения" data-web-stock-dm-price-v149></label><label>Изменение за срок, %<input class="input" type="number" min="-50" max="50" step=".1" value="5" data-web-stock-dm-percent-v149></label><label>Длительность, секунд<input class="input" type="number" min="10" max="3600" step="10" value="60" data-web-stock-dm-duration-v149></label><button class="secondary" data-web-stock-impulse-v149="${esc(item.id)}">ПРИМЕНИТЬ</button></div><div class="stock-dm-presets-v149">${[-10,-5,5,10].map(v=>`<button class="secondary" data-web-stock-preset-v149="${v}">${v>0?'+':''}${v}%</button>`).join('')}</div></div>`;}
  function stockTickerWebV1074(item={}){return MarketEngineV1071.stockTicker(item)||'—';}
  function stockQtyWebV1074(position={}){return Math.max(0,Number(position.knownQty||0))+Math.max(0,Number(position.unpricedQty||0));}
  function stockChangeClassWebV1074(value){return Number(value||0)>0?'up':Number(value||0)<0?'down':'flat';}
  function signedCreditsWebV1074(value){const amount=Number(value||0);return`${amount>0?'+':''}${formatCredits(amount)}`;}
  function normalizeStockPositionWebV1074(itemId,value={}){const costBasis=Math.max(0,Number(value.costBasis||0));return{...value,itemId:String(itemId||value.itemId||''),knownQty:Math.max(0,Math.trunc(Number(value.knownQty??value.quantity??0)||0)),unpricedQty:Math.max(0,Math.trunc(Number(value.unpricedQty||0)||0)),costBasis,margin:Math.max(0,Number(value.margin??costBasis)||0),leverage:Math.max(1,Number(value.leverage||1)||1)};}
  function normalizeStockShortWebV150(itemId,value={}){const costBasis=Math.max(0,Number(value.costBasis||0));return{...value,itemId:String(itemId||value.itemId||''),quantity:Math.max(0,Math.trunc(Number(value.quantity||0)||0)),costBasis,margin:Math.max(0,Number(value.margin??costBasis)||0),leverage:Math.max(1,Number(value.leverage||1)||1)};}
  function normalizeStockPortfolioWebV1074(source={}){
    const raw=source.stockPortfolio&&typeof source.stockPortfolio==='object'&&!Array.isArray(source.stockPortfolio)?deep(source.stockPortfolio):{},positions={},shortPositions={};
    if(Array.isArray(raw.positions))raw.positions.forEach(row=>{if(row?.itemId)positions[String(row.itemId)]=normalizeStockPositionWebV1074(row.itemId,row);});
    else Object.entries(raw.positions||{}).forEach(([itemId,row])=>{positions[itemId]=normalizeStockPositionWebV1074(itemId,row);});
    if(Array.isArray(raw.shortPositions))raw.shortPositions.forEach(row=>{if(row?.itemId)shortPositions[String(row.itemId)]=normalizeStockShortWebV150(row.itemId,row);});
    else Object.entries(raw.shortPositions||{}).forEach(([itemId,row])=>{shortPositions[itemId]=normalizeStockShortWebV150(itemId,row);});
    const migrated=raw.legacyInventoryMigrated&&typeof raw.legacyInventoryMigrated==='object'&&!Array.isArray(raw.legacyInventoryMigrated)?{...raw.legacyInventoryMigrated}:{},inventory=[];
    (Array.isArray(source.inventory)?source.inventory:[]).forEach(entry=>{const itemId=String(entry?.itemId||''),item=App.data.items.get(itemId);if(!item||!MarketEngineV1071.isStock(item)){inventory.push(entry);return;}const qty=Math.max(0,Math.trunc(Number(entry.qty||0)||0)),accounted=Math.max(0,Math.trunc(Number(migrated[itemId]||0)||0)),delta=Math.max(0,qty-accounted),position=positions[itemId]||normalizeStockPositionWebV1074(itemId);position.unpricedQty+=delta;positions[itemId]=position;migrated[itemId]=Math.max(accounted,qty);});
    return{positions,shortPositions,ledger:Array.isArray(raw.ledger)?raw.ledger.slice(-500):[],legacyInventoryMigrated:migrated,inventory};
  }
  function normalizeStockPlayerWebV1074(player={}){const portfolio=normalizeStockPortfolioWebV1074(player);player.stockPortfolio={...player.stockPortfolio,positions:portfolio.positions,shortPositions:portfolio.shortPositions,ledger:portfolio.ledger,legacyInventoryMigrated:portfolio.legacyInventoryMigrated};player.inventory=portfolio.inventory;return player;}
  const compileDataBeforeStocksWebV1074=compileData;
  compileData=function(...args){const result=compileDataBeforeStocksWebV1074(...args);App.data.players.forEach(normalizeStockPlayerWebV1074);return result;};

  function stockPortfolioStatsWebV1074(player,rotation){
    normalizeStockPlayerWebV1074(player);const portfolio=player.stockPortfolio,quotes=new Map((rotation.quotes||[]).map(row=>[row.itemId,row]));let marketValue=0,invested=0,unrealized=0,unpricedQty=0,expenses=0,income=0,realized=0;
    Object.values(portfolio.positions||{}).forEach(position=>{const quote=quotes.get(position.itemId),qty=stockQtyWebV1074(position),known=Math.max(0,Number(position.knownQty||0)),basis=Math.max(0,Number(position.costBasis||0)),margin=Math.max(0,Number(position.margin??basis));invested+=margin;unpricedQty+=Math.max(0,Number(position.unpricedQty||0));if(quote){marketValue+=Math.max(0,margin+known*quote.price-basis)+Math.max(0,qty-known)*quote.price;unrealized+=known*quote.price-basis;}});
    Object.values(portfolio.shortPositions||{}).forEach(position=>{const quote=quotes.get(position.itemId),qty=Math.max(0,Number(position.quantity||0)),basis=Math.max(0,Number(position.costBasis||0)),margin=Math.max(0,Number(position.margin??basis)),average=qty?basis/qty:0;invested+=margin;if(quote){const equity=Math.max(0,margin+(average-quote.price)*qty);marketValue+=equity;unrealized+=(average-quote.price)*qty;}});
    (portfolio.ledger||[]).forEach(row=>{if(['buy','open_long','open_short'].includes(row.type))expenses+=Math.abs(Number(row.cashFlow??row.margin??row.total)||0);if(['sell','close_long','close_short'].includes(row.type)){income+=Math.max(0,Number(row.cashFlow??row.total)||0);if(Number.isFinite(Number(row.realizedPnl)))realized+=Number(row.realizedPnl);}if(['liquidation_long','liquidation_short'].includes(row.type))realized+=Number(row.realizedPnl||0);realized-=Number(row.fee||0);if(row.type==='fees')realized-=Number(row.total||0);});
    return{portfolio,quotes,marketValue,invested,unrealized,unpricedQty,expenses,income,realized,totalResult:realized+unrealized};
  }
  function stockSparklineWebV1074(history=[]){
    if(history.length<2)return'';const values=history.map(row=>Number(row.price||0)),min=Math.min(...values),max=Math.max(...values),span=Math.max(1,max-min),width=420,height=110,pad=8,points=history.map((row,index)=>`${pad+(index/(history.length-1))*(width-pad*2)},${height-pad-((Number(row.price||0)-min)/span)*(height-pad*2)}`).join(' '),last=history[history.length-1];
    return`<div class="stock-chart-v1074 ${stockChangeClassWebV1074(values[values.length-1]-values[0])}"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="История цены за 30 игровых дней"><polyline points="${points}" /></svg><div><span>${esc(formatDate(history[0]?.day))}</span><b>${formatCredits(min)} — ${formatCredits(max)}</b><span>${esc(formatDate(last?.day))}</span></div></div>`;
  }
  function stockRelatedArticlesWebV1074(item={}){const player=currentPlayer(),rows=(Array.isArray(item.relatedArticleIds)?item.relatedArticleIds:[]).map(id=>App.data.articles.get(String(id))).filter(article=>article&&visibleForPlayer(article,player?.id)&&relatedAllowedV336(article));if(!rows.length)return'';return`<div class="stock-related-v1074"><b>Связанные материалы</b><div>${rows.map(article=>`<button class="secondary" type="button" data-action="open-article" data-article-id="${esc(article.id)}">${esc(article.name||article.title||article.id)}</button>`).join('')}</div></div>`;}
  function stockOfferTileWebV1074(offer){const item=App.data.items.get(offer.itemId);if(!item)return'';return`<button class="stock-quote-tile-v1074 ${stockSelectionWebV1074?.source==='market'&&stockSelectionWebV1074.itemId===item.id?'selected':''} ${stockChangeClassWebV1074(offer.change)}" type="button" draggable="true" data-web-stock-v1074 data-source="market" data-item-id="${esc(item.id)}"><span>${esc(stockTickerWebV1074(item))}</span><b>${esc(item.name||item.id)}</b><strong>${formatCredits(offer.price)}</strong><small>${offer.change>=0?'▲':'▼'} ${Math.abs(Number(offer.changePercent||0)).toFixed(2)}% · ${signedCreditsWebV1074(offer.change)}</small></button>`;}
  const stockLedgerLabelsWebV150={buy:'ПОКУПКА',sell:'ПРОДАЖА',open_long:'ЛОНГ',close_long:'ЗАКРЫТИЕ ЛОНГА',open_short:'ШОРТ',close_short:'ЗАКРЫТИЕ ШОРТА',liquidation_long:'ЛИКВИДАЦИЯ ЛОНГА',liquidation_short:'ЛИКВИДАЦИЯ ШОРТА',fees:'КОМИССИИ',dm_add:'ВЫДАНО ДМОМ',dm_set:'ИЗМЕНЕНО ДМОМ',dm_delete:'УДАЛЕНО ДМОМ'};
  function stockLedgerTimeWebV150(row){const date=new Date(row.createdAt||row.marketDay||0);return Number.isFinite(date.getTime())?date.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}):String(row.marketDay||'—');}
  function stockLedgerRowWebV150(row){if(row.type==='fees')return `<div class="portfolio-ledger-row-v1074"><b>Комиссии за плечо и хранение</b><span>Плечо: ${formatCredits(row.borrowFee)} · хранение: ${formatCredits(row.custodyFee)} · списано: ${formatCredits(row.total)}</span></div>`;const item=App.data.items.get(row.itemId)||{id:row.itemId},close=['sell','close_long','close_short','liquidation_long','liquidation_short'].includes(row.type),pnl=Number(row.realizedPnl),hasPnl=close&&Number.isFinite(pnl),cash=Number(row.cashFlow??(row.type==='buy'?-Number(row.total||0):row.total||0));return`<div class="portfolio-ledger-row-v1074"><div class="portfolio-ledger-main-v150"><span class="${close?'up':'down'}">${esc(stockLedgerLabelsWebV150[row.type]||String(row.type||'ОПЕРАЦИЯ').toUpperCase())}</span><b>${esc(stockTickerWebV1074(item))}</b><time>${esc(stockLedgerTimeWebV150(row))}</time></div><div class="portfolio-ledger-metrics-v150"><span>Количество <b>${Number(row.quantity||0)} шт.</b></span><span>Цена <b>${formatCredits(row.unitPrice||0)}</b></span><span>Сумма <b>${formatCredits(row.total||0)}</b></span>${Number(row.fee||0)>0?`<span>Комиссия <b>${formatCredits(row.fee)}</b></span>`:''}<span>Плечо <b>×${Number(row.leverage||1)}</b></span>${Number(row.margin||0)>0?`<span>Обеспечение <b>${formatCredits(row.margin)}</b></span>`:''}<span>Баланс <b class="${stockChangeClassWebV1074(cash)}">${signedCreditsWebV1074(cash)}</b></span>${hasPnl?`<span>Результат <b class="${stockChangeClassWebV1074(pnl)}">${signedCreditsWebV1074(pnl)}</b></span>`:''}</div></div>`;}
  function stockPortfolioMarkupWebV1074(player,rotation){
    const stats=stockPortfolioStatsWebV1074(player,rotation),longs=Object.values(stats.portfolio.positions||{}).filter(row=>stockQtyWebV1074(row)>0),shorts=Object.values(stats.portfolio.shortPositions||{}).filter(row=>Number(row.quantity||0)>0),positions=[...longs.map(row=>({...row,side:'long'})),...shorts.map(row=>({...row,side:'short'}))].sort((a,b)=>stockTickerWebV1074(App.data.items.get(a.itemId)).localeCompare(stockTickerWebV1074(App.data.items.get(b.itemId)),'ru'));
    const holdings=positions.map(position=>{const item=App.data.items.get(position.itemId)||{id:position.itemId,name:position.itemId},quote=stats.quotes.get(position.itemId),qty=position.side==='short'?Number(position.quantity||0):stockQtyWebV1074(position),known=position.side==='short'?qty:Number(position.knownQty||0),average=known>0?Number(position.costBasis||0)/known:null,delta=quote&&average!=null?(position.side==='short'?average-quote.price:quote.price-average):0,percent=average>0?delta/average*100:0,equity=quote?(position.side==='short'?Math.max(0,Number(position.margin||0)+delta*qty):qty*quote.price):0,up=delta>=0;return`<button class="stock-holding-v1074 ${stockSelectionWebV1074?.source==='portfolio'&&stockSelectionWebV1074.itemId===position.itemId&&stockSelectionWebV1074.side===position.side?'selected':''}" type="button" draggable="true" data-web-stock-v1074 data-source="portfolio" data-position-side="${position.side}" data-item-id="${esc(position.itemId)}"><span class="stock-holding-symbol-v1074">${esc(stockTickerWebV1074(item))}</span><span><b>${esc(item.name||item.id)}${position.side==='short'?' · ШОРТ':''}</b><small>${qty} шт.${average==null?' · без истории покупки':` · вход ${formatCredits(average)} · ×${Number(position.leverage||1)}`}</small></span><span><b>${quote?formatCredits(equity):'Нет котировки'}</b>${quote&&average!=null?`<small class="${stockChangeClassWebV1074(delta)}">${up?'▲':'▼'} ${Math.abs(percent).toFixed(2)}% от цены входа</small>`:''}</span></button>`;}).join(''),ledger=(stats.portfolio.ledger||[]).slice(-10).reverse();
    return`<div class="portfolio-shell-v1074" data-web-stock-portfolio-drop-v1074><div class="portfolio-head-v1074"><div><span class="eyebrow">ЛИЧНЫЙ СЧЁТ</span><b>Портфель</b></div><strong>${formatCredits(stats.marketValue)}</strong></div><div class="portfolio-metrics-v1074"><div><span>Стоимость портфеля</span><b>${formatCredits(stats.marketValue)}</b></div><div><span>Обеспечение</span><b>${formatCredits(stats.invested)}</b></div><div><span>Возвращено при закрытии</span><b>${formatCredits(stats.income)}</b></div><div><span>Внесено в позиции</span><b>${formatCredits(stats.expenses)}</b></div><div class="${stockChangeClassWebV1074(stats.unrealized)}"><span>Нереализованный результат</span><b>${signedCreditsWebV1074(stats.unrealized)}</b></div><div class="${stockChangeClassWebV1074(stats.realized)}"><span>Зафиксированный результат</span><b>${signedCreditsWebV1074(stats.realized)}</b></div><div class="portfolio-result-v1074 ${stockChangeClassWebV1074(stats.totalResult)}"><span>Общий результат</span><b>${signedCreditsWebV1074(stats.totalResult)}</b></div></div>${stats.unpricedQty?`<div class="portfolio-legacy-note-v1074">${stats.unpricedQty} акц. перенесено из старого инвентаря без цены приобретения и не участвует в расчёте прибыли.</div>`:''}<div class="portfolio-holdings-v1074">${holdings||'<div class="market-selection-empty-v1071">Портфель пуст.</div>'}</div><div class="portfolio-ledger-v1074"><div class="portfolio-ledger-head-v1074"><b>Последние операции</b><span>${ledger.length}</span></div>${ledger.map(stockLedgerRowWebV150).join('')||'<div class="small-note">Операций ещё нет.</div>'}</div></div>`;
  }
  function stockSelectionMarkupWebV1074(player,planet,rotation){
    const item=stockSelectionWebV1074?.itemId?App.data.items.get(stockSelectionWebV1074.itemId):null;if(!item)return'<div class="market-selection-empty-v1071">Выберите акцию или позицию портфеля.</div>';const buy=stockSelectionWebV1074.source==='market',offer=(buy?rotation.offers:rotation.quotes).find(row=>row.itemId===item.id),position=player.stockPortfolio?.positions?.[item.id],qty=stockQtyWebV1074(position),disabled=!rotation.stockMarketEnabled||!offer||(buy&&Number(player.credits||0)<Number(offer?.price||0))||(!buy&&qty<1),campaign=App.data.campaigns.get(App.config?.campaignId||'main')||{},history=MarketEngineV1071.priceHistory({campaignId:App.config?.campaignId||'main',campaign,gameDate:campaign.marketDate,planet,planets:App.data.planets,equipment:App.data.items,itemId:item.id,endDay:rotation.rotationKey,days:30});
    const live=liveStockQuoteWebV148(item.id)||offer||{};return`<div class="stock-selection-v1074"><div class="stock-selection-head-v1074">${renderEntityThumb(item)}<div><span class="stock-symbol-v1074">${esc(stockTickerWebV1074(item))}</span><h2>${esc(item.name||item.id)}</h2>${window.GRPGItemFactsV141.description(item,'Описание акции не задано.')}</div><div class="stock-selection-quote-v1074 ${stockChangeClassWebV1074(stockPeriodChangeWebV150(item.id).change)}"><span>Серверная цена · ${esc(live.regime||'ожидание')}</span><b>${formatCredits(live.price||0)}</b><small>Изменение от начала выбранного периода</small>${stockPeriodChangeMarkupWebV150(item.id)}</div></div>${stockTechnicalWebV148(item.id)}<div class="stock-position-facts-v1074"><span>Лонг: <b>${qty} шт.</b></span><span>Шорт: <b>${Number(player.stockPortfolio?.shortPositions?.[item.id]?.quantity||0)} шт.</b></span><span>Себестоимость: <b>${formatCredits(position?.costBasis||0)}</b></span></div>${stockRelatedArticlesWebV1074(item)}${stockOrderPanelWebV148(item)}${stockDmPanelWebV149(item)}</div>`;
  }
  const renderGoodsMarketBeforeStocksWebV1074=renderMarket;
  renderMarket=function(){
    marketTabWebV1073='goods';
    if(marketTabWebV1073!=='stocks'){renderGoodsMarketBeforeStocksWebV1074();return;}
    const root=$('#screen-market'),player=currentPlayer(),planet=currentPlanet();setTopbar('Торговый терминал','Глобальная биржа и личный портфель');if(!player||!planet){root.innerHTML='<div class="placeholder market-disabled">Терминал заблокирован. У профиля нет текущей планеты.</div>';return;}normalizeStockPlayerWebV1074(player);const rotation=marketRotationWebV1071(planet),serverMap=new Map((stockExchangeWebV148?.quotes||[]).map(row=>[row.itemId,row])),offers=rotation.offers.filter(row=>MarketEngineV1071.isStock(App.data.items.get(row.itemId))).map(row=>({...row,...(serverMap.get(row.itemId)||{})}));rotation.quotes=rotation.quotes.map(row=>({...row,...(serverMap.get(row.itemId)||{})}));if(stockSelectionWebV1074&&!MarketEngineV1071.isStock(App.data.items.get(stockSelectionWebV1074.itemId)))stockSelectionWebV1074=null;
    root.innerHTML=`<div class="market-terminal-v1071 ${rotation.stockMarketEnabled?'':'locked'}"><div class="hero-card market-hero-v1071"><div class="section-head"><div><div class="eyebrow">БИРЖА</div><div class="section-title">${esc(planet.name)}</div><div class="small-note">Игровой день рынка: ${esc(formatDate(rotation.rotationKey))}</div></div><div class="pill">Баланс: ${formatCredits(player.credits||0)}</div></div></div><div class="market-tabs-v1073" role="tablist"><button class="secondary" type="button" data-web-market-tab-v1073="goods">ТОВАРЫ</button></div><div class="market-access-banner-v1071 ${rotation.stockMarketEnabled?'ok':'err'}">${rotation.stockMarketEnabled?'Все акции доступны по единым ценам на всех планетах. Продажа — 100% текущей котировки.':'На этой планете нет фондового рынка. Портфель доступен для просмотра, торговые операции отключены.'}</div><div class="market-dual-grid-v1071 stock-layout-v1074"><section class="market-pane-v1071" data-web-stock-market-drop-v1074><div class="market-pane-head-v1071"><div><span class="eyebrow">КОТИРОВКИ</span><b>Биржевые котировки</b></div><span>${offers.length} поз.</span></div><div class="stock-quotes-grid-v1074">${offers.map(stockOfferTileWebV1074).join('')||'<div class="placeholder">На этой планете фондовый рынок недоступен.</div>'}</div></section><section class="market-pane-v1071">${stockPortfolioMarkupWebV1074(player,rotation)}</section></div>${stockSelectionMarkupWebV1074(player,planet,rotation)}</div>`;
  };
  const renderStockTicketBefore214=renderMarket;
  renderMarket=function(...args){const root=$('#screen-market'),doc=document.scrollingElement,top=root?.scrollTop||0,left=root?.scrollLeft||0,docTop=doc?.scrollTop||0;const result=renderStockTicketBefore214(...args),id=stockSelectionWebV1074?.itemId||'';window.GRPGStockTicketV214.hydrate(root?.querySelector('.stock-orders-v148'),{prefix:'web-',accountKey:String(App.config?.campaignId||'')+':'+currentPlayer()?.id,itemId:id,player:currentPlayer()||{},quotePrice:liveStockQuoteWebV148(id)?.price,tradeRate:stockExchangeWebV148?.fees?.tradeRate});patchStockLossModeWeb(root);mountStockCloseWeb(root);if(root){root.scrollTop=top;root.scrollLeft=left;}if(doc)doc.scrollTop=docTop;return result;};
  document.addEventListener('click',event=>{const tile=event.target?.closest?.('[data-web-stock-v1074]');if(tile&&tile.closest('#screen-market')){stockSelectionWebV1074={source:String(tile.dataset.source||''),itemId:String(tile.dataset.itemId||''),side:tile.dataset.positionSide};renderMarket();return;}const action=event.target?.closest?.('[data-web-stock-action-v1074]');if(action&&stockSelectionWebV1074){const control=action.closest('[data-web-market-quantity-v139]'),quantity=control?updateMarketQuantityWebV139(control):1;if(action.disabled)return;transactMarketWebV1071({action:String(action.dataset.webStockActionV1074),itemId:stockSelectionWebV1074.itemId,quantity}).catch(error=>notify(error.message||String(error),'err'));}});
  document.addEventListener('change',event=>{const type=event.target?.closest?.('[data-web-stock-order-type-v148]');if(type)type.closest('.stock-orders-v148').dataset.orderType=type.value;});
  document.addEventListener('click',event=>{const preset=event.target?.closest?.('[data-web-stock-preset-v149]');if(preset){preset.closest('.stock-dm-v149').querySelector('[data-web-stock-dm-percent-v149]').value=preset.dataset.webStockPresetV149;return;}const impulse=event.target?.closest?.('[data-web-stock-impulse-v149]');if(impulse){const panel=impulse.closest('.stock-dm-v149'),body={campaignId:App.config.campaignId,playerId:currentPlayer().id,itemId:impulse.dataset.webStockImpulseV149,targetPrice:Number(panel.querySelector('[data-web-stock-dm-price-v149]').value),percent:Number(panel.querySelector('[data-web-stock-dm-percent-v149]').value),duration:Number(panel.querySelector('[data-web-stock-dm-duration-v149]').value)};pbFetch(App.config,'/api/grpgi/stock-exchange-v148/impulse',{method:'POST',json:body}).then(result=>{if(!result?.ok)throw new Error(result?.message||'Корректировка отклонена');notify(result.status==='price-set'?'Цена изменена':'Импульс запланирован','ok');return refreshStockExchangeWebV148();}).catch(error=>notify(error.message||String(error),'err'));}});
  document.addEventListener('change',event=>{const intent=event.target.closest?.('[data-web-stock-order-intent-v148]');if(!intent)return;const panel=intent.closest('.stock-orders-v148'),closing=intent.value.startsWith('close_');panel.querySelectorAll('[data-web-stock-stop-loss-v213],[data-web-stock-take-profit-v213]').forEach(input=>{input.disabled=closing;if(closing)input.value='';});});
  document.addEventListener('click',event=>{const timeframe=event.target?.closest?.('[data-web-stock-timeframe-v148]');if(timeframe){stockTimeframeWebV148=timeframe.dataset.webStockTimeframeV148;patchStockExchangeWebV149();return;}const view=event.target?.closest?.('[data-web-stock-order-view-v150]');if(view){stockOrderViewWebV150=view.dataset.webStockOrderViewV150;patchStockExchangeWebV149({forceOrders:true});return;}const submit=event.target?.closest?.('[data-web-stock-submit-v148]');if(submit){const panel=submit.closest('.stock-orders-v148'),player=currentPlayer(),body={campaignId:App.config.campaignId,playerId:player.id,itemId:submit.dataset.webStockSubmitV148,intent:panel.querySelector('[data-web-stock-order-intent-v148]').value,type:panel.querySelector('[data-web-stock-order-type-v148]').value,quantity:Number(panel.querySelector('[data-web-stock-order-quantity-v148]').value),triggerPrice:Number(panel.querySelector('[data-web-stock-order-trigger-v148]').value),limitPrice:Number(panel.querySelector('[data-web-stock-order-limit-v148]').value),trailingPercent:Number(panel.querySelector('[data-web-stock-order-trailing-v148]').value),stopLoss:Number(panel.querySelector('[data-web-stock-stop-loss-v213]').value),takeProfit:Number(panel.querySelector('[data-web-stock-take-profit-v213]').value),leverage:Number(panel.querySelector('[data-web-stock-order-leverage-v148]').value),operationId:crypto.randomUUID()};pbFetch(App.config,'/api/grpgi/stock-exchange-v148/order',{method:'POST',json:body}).then(result=>{if(!result?.ok)throw new Error(result?.message||'Заявка отклонена');stockExchangeWebV148=result;stockOrderViewWebV150='all';notify(result.status==='filled'?'Заявка исполнена':'Заявка размещена','ok');return refreshStockExchangeWebV148({forceOrders:true});}).catch(error=>notify(error.message||String(error),'err'));return;}const cancel=event.target?.closest?.('[data-web-stock-cancel-v148]');if(cancel){pbFetch(App.config,'/api/grpgi/stock-exchange-v148/cancel',{method:'POST',json:{campaignId:App.config.campaignId,playerId:currentPlayer().id,orderId:cancel.dataset.webStockCancelV148}}).then(result=>{if(!result?.ok)throw new Error(result?.message||'Заявку не удалось отменить');notify('Заявка отменена','ok');return refreshStockExchangeWebV148({forceOrders:true});}).catch(error=>notify(error.message||String(error),'err'));}});
  // Stock quote polling is disabled.
  document.addEventListener('dragstart',event=>{const node=event.target?.closest?.('[data-web-stock-v1074]');if(!node||!node.closest('#screen-market'))return;stockDragWebV1074={source:String(node.dataset.source||''),itemId:String(node.dataset.itemId||'')};event.dataTransfer.effectAllowed=stockDragWebV1074.source==='market'?'copy':'move';try{event.dataTransfer.setData('text/plain',stockDragWebV1074.itemId);}catch{}});
  document.addEventListener('dragend',event=>{if(event.target?.closest?.('[data-web-stock-v1074]'))stockDragWebV1074=null;});
  document.addEventListener('dragover',event=>{if(!stockDragWebV1074)return;const target=stockDragWebV1074.source==='market'?event.target?.closest?.('[data-web-stock-portfolio-drop-v1074]'):event.target?.closest?.('[data-web-stock-market-drop-v1074]');if(target){event.preventDefault();event.dataTransfer.dropEffect=stockDragWebV1074.source==='market'?'copy':'move';}});
  document.addEventListener('drop',event=>{if(!stockDragWebV1074)return;const portfolio=event.target?.closest?.('[data-web-stock-portfolio-drop-v1074]'),market=event.target?.closest?.('[data-web-stock-market-drop-v1074]');if((stockDragWebV1074.source==='market'&&!portfolio)||(stockDragWebV1074.source==='portfolio'&&!market))return;event.preventDefault();const payload={action:stockDragWebV1074.source==='market'?'buy':'sell',itemId:stockDragWebV1074.itemId};stockDragWebV1074=null;transactMarketWebV1071(payload).catch(error=>notify(error.message||String(error),'err'));});
  document.addEventListener('click',event=>{const step=event.target?.closest?.('[data-web-market-qty-step-v139]');if(!step||!step.closest('#screen-market'))return;const control=step.closest('[data-web-market-quantity-v139]'),input=control?.querySelector('[data-web-market-qty-input-v139]');if(input)input.value=String((Math.trunc(Number(input.value)||1))+(Math.trunc(Number(step.dataset.webMarketQtyStepV139)||0)));updateMarketQuantityWebV139(control);});
  document.addEventListener('input',event=>{const input=event.target?.closest?.('[data-web-market-qty-input-v139]');if(input&&input.closest('#screen-market'))updateMarketQuantityWebV139(input.closest('[data-web-market-quantity-v139]'));});

  applyEraThemeV1049('technological');

  // v1.0.87: citizenship is calculated from geographic-origin planet access.
  // Planet color is the stable key; the displayed name always comes from the global-map legend.
  function citizenshipColorKeyWebV1087(value) {
    const raw=String(value||'').trim().toLowerCase();
    const short=raw.match(/^#([0-9a-f]{3})$/i);if(short)return`#${short[1].split('').map(part=>part+part).join('')}`;
    const hex=raw.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i);if(hex)return`#${hex[1]}`;
    const rgb=raw.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
    if(rgb)return`#${rgb.slice(1,4).map(value=>Math.max(0,Math.min(255,Number(value))).toString(16).padStart(2,'0')).join('')}`;
    return raw.replace(/\s+/g,'');
  }
  function citizenshipLegendWebV1087(){
    const state=Array.isArray(App.data.state?.galaxyLegend)?App.data.state.galaxyLegend:[];
    const world=Array.isArray(App.data.world?.ui?.galaxyLegend)?App.data.world.ui.galaxyLegend:[];
    return(state.length?state:world).map(entry=>({color:String(entry?.color||'').trim(),label:String(entry?.label||entry?.name||'').trim()})).filter(entry=>entry.color&&entry.label);
  }
  function citizenshipOriginWebV1087(originId){
    const id=String(originId||'');const mapped=App.data.geographicOrigins?.get?.(id);if(mapped)return mapped;
    const section=App.data.world?.geographicOrigins||{};return section?.GEOGRAPHIC_ORIGINS?.[id]||(section?.GEOGRAPHIC_ORIGIN_LIST||[]).find(origin=>String(origin?.id||'')===id)||null;
  }
  function resolveCitizenshipWebV1087(player={}){
    const origin=citizenshipOriginWebV1087(player.geographicOriginId)||{};
    const planetIds=Array.from(new Set([...(origin.linkedPlanetIds||origin.planetIds||origin.accessPlanetIds||[]),...(origin.grantedPlanetIds||origin.accessGrantedPlanetIds||[])].map(value=>String(value||'').trim()).filter(Boolean)));
    const byColor=new Map();citizenshipLegendWebV1087().forEach(entry=>{const key=citizenshipColorKeyWebV1087(entry.color);if(key&&!byColor.has(key))byColor.set(key,entry);});
    const matches=[],seen=new Set(),unresolvedPlanetIds=[];
    planetIds.forEach(planetId=>{const planet=App.data.planets.get(planetId),entry=planet?byColor.get(citizenshipColorKeyWebV1087(planet.color)):null;if(!entry){unresolvedPlanetIds.push(planetId);return;}if(seen.has(entry.label)){matches.find(row=>row.label===entry.label)?.planetIds.push(planetId);return;}seen.add(entry.label);matches.push({label:entry.label,color:entry.color,planetIds:[planetId]});});
    const labels=matches.map(entry=>entry.label);return{label:labels.join(' · '),labels,matches,planetIds,unresolvedPlanetIds,originId:String(player.geographicOriginId||'')};
  }
  function citizenshipMarkupWebV1087(result,fallback='Не определено'){
    if(!result?.matches?.length)return`<span class="citizenship-value-v1087 unresolved">${esc(fallback)}</span>`;
    return`<span class="citizenship-value-v1087">${result.matches.map(entry=>`<span class="citizenship-chip-v1087"><i class="citizenship-swatch-v1087" style="--citizenship-color:${esc(citizenshipColorKeyWebV1087(entry.color))}"></i>${esc(entry.label)}</span>`).join('')}</span>`;
  }
  window.GRPCitizenshipV1087=Object.freeze({resolve:resolveCitizenshipWebV1087,colorKey:citizenshipColorKeyWebV1087});

  const decomposePlayerBeforeCitizenshipWebV1087=decomposePlayer;
  decomposePlayer=function(player){
    const next={...(player||{})},citizenship=resolveCitizenshipWebV1087(next);
    next.citizenship=citizenship.label;next.citizenshipLabels=citizenship.labels;next.citizenshipPlanetIds=citizenship.planetIds;
    return decomposePlayerBeforeCitizenshipWebV1087(next);
  };

  const renderProfileBeforeCitizenshipWebV1087=renderProfile;
  renderProfile=function(){
    const result=renderProfileBeforeCitizenshipWebV1087(),player=currentPlayer(),root=$('#screen-profile');if(!player||!root)return result;
    const grid=root.querySelector('[data-origin-v1052]')||root.querySelector('.profile-card .info-grid');
    if(grid&&!grid.querySelector('[data-citizenship-v1087]'))grid.insertAdjacentHTML('beforeend',`<div class="info-card citizenship-info-card-v1087" data-citizenship-v1087><div class="k">Гражданство</div><div class="v">${citizenshipMarkupWebV1087(resolveCitizenshipWebV1087(player))}</div></div>`);
    return result;
  };

  const renderLoginPreviewBeforeCitizenshipWebV1087=renderLoginPreview;
  renderLoginPreview=function(){
    const result=renderLoginPreviewBeforeCitizenshipWebV1087(),player=App.data.players.get($('#login-player')?.value||''),copy=$('#login-preview .profile-hero > div:last-child');
    if(player&&copy&&!copy.querySelector('[data-login-citizenship-v1087]'))copy.insertAdjacentHTML('beforeend',`<div class="small-note login-citizenship-v1087" data-login-citizenship-v1087>Гражданство: ${citizenshipMarkupWebV1087(resolveCitizenshipWebV1087(player))}</div>`);
    return result;
  };

  function decorateRegistrationCitizenshipWebV1087(root=document){
    root.querySelectorAll?.('#registration-panel-v1052 [name="geographicOriginId"]').forEach(input=>{
      const body=input.closest('.origin-choice-card-v1054')?.querySelector('.origin-choice-body-v1054');if(!body||body.querySelector('[data-origin-citizenship-v1087]'))return;
      const markup=`<div class="origin-citizenship-v1087" data-origin-citizenship-v1087><span>Гражданство</span>${citizenshipMarkupWebV1087(resolveCitizenshipWebV1087({geographicOriginId:input.value}))}</div>`;
      const anchor=body.querySelector('.origin-bonuses-v1054, .origin-select-indicator-v1054');if(anchor)anchor.insertAdjacentHTML('beforebegin',markup);else body.insertAdjacentHTML('beforeend',markup);
    });
  }
  document.addEventListener('click',event=>{if(event.target?.id==='register-open-v1052')requestAnimationFrame(()=>decorateRegistrationCitizenshipWebV1087());});
  document.addEventListener('change',event=>{if(event.target?.name==='campaignId'&&event.target.closest('#registration-panel-v1052'))requestAnimationFrame(()=>decorateRegistrationCitizenshipWebV1087());});

  // v1.0.88: era visibility is evaluated against the campaign of the current session,
  // not every campaign ever assigned to the character.
  const VISIBILITY_ERAS_WEB_V1088=new Set(['medieval','industrial','technological']);
  function normalizeVisibilityEraWebV1088(value,fallback=''){
    const raw=String(value||'').trim().toLowerCase();if(VISIBILITY_ERAS_WEB_V1088.has(raw))return raw;
    if(/сред|mediev|feudal|ancient/.test(raw))return'medieval';
    if(/индустр|industrial|steam|diesel|analog|modern|nowadays/.test(raw))return'industrial';
    if(/техн|technolog|future|sci[\s-]?fi|space/.test(raw))return'technological';
    return fallback;
  }
  function uniqueVisibilityIdsWebV1088(value){return Array.from(new Set((Array.isArray(value)?value:[]).map(entry=>String(entry?.id||entry?.campaignId||entry||'').trim()).filter(Boolean)));}
  function visibilityScopeWebV1088(entity={}){
    const source=entity?.visibility&&typeof entity.visibility==='object'?entity.visibility:{};
    return{playerIds:uniqueVisibilityIdsWebV1088(source.playerIds),campaignIds:uniqueVisibilityIdsWebV1088(source.campaignIds||source.campaigns),eraIds:uniqueVisibilityIdsWebV1088(source.eraIds||source.eras||source.epochs).map(value=>normalizeVisibilityEraWebV1088(value)).filter(Boolean)};
  }
  function activeCampaignForVisibilityWebV1088(player={}){
    const sessionId=String(App.session?.campaignId||'').trim();if(sessionId&&App.data.campaigns.has(sessionId))return App.data.campaigns.get(sessionId);
    const uiId=String(App.ui?.selectedCampaignId||'').trim();if(uiId&&uiId!=='all'&&App.data.campaigns.has(uiId))return App.data.campaigns.get(uiId);
    return campaignIdsForPlayer(player).map(id=>App.data.campaigns.get(String(id))).find(Boolean)||null;
  }
  function campaignVisibilityEraWebV1088(campaign){return campaign?normalizeVisibilityEraWebV1088(campaign.era||campaign.eraId||campaign.epoch||campaign.epochId||campaign.theme,'technological'):'';}
  function originGrantsVisibilityWebV1088(entity={},player={}){
    const entityId=String(entity?.id||'');if(!entityId||!player?.geographicOriginId)return false;
    const access=geographicOriginAccessWebV1061(player);
    if(App.data.planets.has(entityId)&&access.planetIds.has(entityId))return true;
    return Boolean(App.data.systems.some(system=>String(system.id||'')===entityId)&&access.systemIds.has(entityId));
  }
  function evaluateVisibilityWebV1088(entity,playerId=App.session?.userId||''){
    if(!entity)return false;
    const player=App.data.players.get(String(playerId||''))||null,role=String(player?.role||App.session?.role||'').toLowerCase();
    if(role==='gm')return true;
    if(!entity.visibility||typeof entity.visibility!=='object')return true;
    const scope=visibilityScopeWebV1088(entity);if(!scope.playerIds.length&&!scope.campaignIds.length&&!scope.eraIds.length)return false;
    const id=String(playerId||'');if(scope.playerIds.includes(id))return true;
    if(role==='guest'||isGuestSession())return scope.playerIds.includes(GUEST_ID)||scope.playerIds.includes('guest');
    if(player&&originGrantsVisibilityWebV1088(entity,player))return true;
    const campaignIds=new Set(player?campaignIdsForPlayer(player):[]);if(scope.campaignIds.some(value=>campaignIds.has(String(value))))return true;
    if(!scope.eraIds.length)return false;
    const activeEra=campaignVisibilityEraWebV1088(activeCampaignForVisibilityWebV1088(player||{}));return Boolean(activeEra&&scope.eraIds.includes(activeEra));
  }
  function normalizeEntityVisibilityWebV1088(entity){if(entity?.visibility&&typeof entity.visibility==='object')entity.visibility=visibilityScopeWebV1088(entity);return entity;}
  function normalizeVisibilityStoreWebV1088(store){
    if(store instanceof Map){store.forEach(normalizeEntityVisibilityWebV1088);return;}
    if(Array.isArray(store)){store.forEach(normalizeEntityVisibilityWebV1088);return;}
    if(store&&typeof store==='object')Object.values(store).forEach(normalizeEntityVisibilityWebV1088);
  }
  const compileDataBeforeEraVisibilityWebV1088=compileData;
  compileData=function(...args){
    const result=compileDataBeforeEraVisibilityWebV1088(...args);
    [App.data.systems,App.data.planets,App.data.articles,App.data.articleList,App.data.newsList,App.data.tasksList,App.data.npcs,App.data.flora,App.data.fauna,App.data.items,App.data.skills,App.data.factions,App.data.organizations,App.data.socialOrigins,App.data.geographicOrigins].forEach(normalizeVisibilityStoreWebV1088);
    return result;
  };
  visibleForPlayer=evaluateVisibilityWebV1088;
  window.GRPGVisibilityV1088=Object.freeze({evaluate:evaluateVisibilityWebV1088,scope:visibilityScopeWebV1088,normalizeEra:normalizeVisibilityEraWebV1088,activeCampaign:activeCampaignForVisibilityWebV1088});

  async function retireRemovedWebNotificationsV1092(){
    try{
      for(let index=window.localStorage.length-1;index>=0;index-=1){
        const key=String(window.localStorage.key(index)||'');
        if(key.startsWith('grpg.web.notifications.v1091:'))window.localStorage.removeItem(key);
      }
    }catch{}
    if(!('serviceWorker'in navigator))return;
    try{
      const registrations=await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.filter(registration=>{
        const urls=[registration.installing?.scriptURL,registration.waiting?.scriptURL,registration.active?.scriptURL].filter(Boolean);
        return urls.some(url=>String(url).includes('/notification-sw.js'));
      }).map(async registration=>{
        try{const shown=await registration.getNotifications();shown.forEach(notification=>notification.close());}catch{}
        await registration.unregister();
      }));
    }catch{}
  }

  /* v1.0.122 — desktop-parity inventory, equipment, implants and readable modifiers */
  const WEB118_TARGETS={shield_capacity:'Ёмкость Эгиды',strength:'Сила',dexterity:'Ловкость',endurance:'Выносливость',intelligence:'Интеллект',will:'Воля',glory:'Слава',max_hp:'Максимальное HP',armor_class:'Класс брони',defense:'Защита',initiative_bonus:'Инициатива',movement:'Движение',vision:'Обзор',inventory_slots:'Ячейки инвентаря',carry_capacity:'Переносимый вес',implant_slots:'Слоты имплантов',social_bonus:'Социальный бонус',attack_bonus:'Попадание',damage_bonus:'Урон',weapon_hit_stat:'Характеристика попадания',weapon_hit_extra_stat:'Дополнительная характеристика попадания'};
  const WEB118_STATS={strength:'Сила',dexterity:'Ловкость',endurance:'Выносливость',intelligence:'Интеллект',will:'Воля',glory:'Слава'};
  const WEB118_WEAPON_STATS=window.GRPGWeaponHandlingV203.stats;
  function signedWeb118(value){const n=Number(value||0);return`${n>=0?'+':''}${Number.isInteger(n)?n:n.toFixed(1)}`;}
  function normalizeItemWeb118(raw={}){
    const item=deep(raw||{}),type=String(item.type||'gear').trim().toLowerCase();
    if(type==='modification')item.type=type;
    else if(['ammunition','патроны','боеприпасы'].includes(type))item.type='ammo';
    else if(['backpack','рюкзак','рюкзаки'].includes(type))item.type='backpack';
    if(['weapon','drone','turret'].includes(item.type)){if(String(item.weaponCategory||'').trim().toLowerCase()==='energy'&&!window.GRPGDamageTypesV202.normalize(item.damageType))item.damageType='energy';item.weaponCategory=window.GRPGWeaponHandlingV203.category(item);}
    item.ammoTypeId=String(item.ammoTypeId||item.ammunitionId||'');
    item.magazineSize=Math.max(0,Math.trunc(Number(item.magazineSize??item.clipSize??0)||0));
    item.ammoPerShot=Math.max(1,Math.trunc(Number(item.ammoPerShot??item.roundsPerShot??1)||1));
    item.rapidFireShots=Math.max(1,Math.min(3,Math.trunc(Number(item.rapidFireShots??item.burstShots??1)||1)));
    item.weaponSkillId=String(item.weaponSkillId||'');item.weaponSkillBonus=Number(item.weaponSkillBonus||0);
    item.armorWeightClass=String(item.armorWeightClass||'light')==='heavy'?'heavy':'light';item.heavyArmor=item.armorWeightClass==='heavy'||item.heavyArmor===true;
    item.shieldCoverBonus=Math.max(0,Number(item.shieldCoverBonus||0));item.shieldDexterityCap=String(item.shieldDexterityCap??'').trim()===''?null:Math.max(0,Number(item.shieldDexterityCap)||0);
    item.modifiers=(Array.isArray(item.modifiers)?item.modifiers:[]).filter(mod=>mod&&mod.target).map(mod=>({...mod,enabled:mod.enabled!==false}));
    if(item.type==='ammo'){
      item.stackable=true;item.stackLimit=Math.max(2,Math.trunc(Number(item.stackLimit||999)));item.textOnlyInventory=false;
      item.mass=Math.max(0,Number(item.mass??0.02)||0);item.inventoryWidth=Math.max(1,Math.trunc(Number(item.inventoryWidth||1)));item.inventoryHeight=Math.max(1,Math.trunc(Number(item.inventoryHeight||1)));
    }else{item.stackable=false;item.stackLimit=1;}
    return item;
  }
  const normalizedItemTypeBefore118=normalizedItemTypeV1052;
  normalizedItemTypeV1052=function(item={}){const type=String(item.type||'').toLowerCase();if(['ammo','ammunition','патроны','боеприпасы'].includes(type))return'ammo';if(['backpack','рюкзак','рюкзаки'].includes(type))return'backpack';return normalizedItemTypeBefore118(item);};
  itemWebV1067=function(itemId){const item=App.data.items.get(String(itemId||''));return item?normalizeItemWeb118(item):{id:String(itemId||''),name:String(itemId||''),type:'gear',mass:1,inventoryWidth:1,inventoryHeight:1,modifiers:[]};};

  function modifierConditionWeb118(mod,player,context={}){
    if(mod?.enabled===false)return false;const condition=String(mod?.condition||'always');
    if(condition==='always'||!condition)return true;
    if(condition==='in_combat')return context.inCombat===true;
    if(condition==='has_skill')return(player.skills||[]).map(String).includes(String(mod.conditionValue||''));
    if(condition==='item_equipped'){const id=String(mod.conditionValue||'');return Object.values(player.equipmentSlots||{}).map(String).includes(id)||(player.implantSlots||[]).map(String).includes(id);}
    if(condition==='hp_below_percent'){const max=Math.max(1,Number(player.stats?.hpMax||1));return Number(player.stats?.hpCurrent??max)/max*100<Number(mod.conditionValue||50);}
    if(condition==='incoming_weapon_category')return mod.conditionValue==='energy'?(context.incomingDamageType||context.incomingWeaponCategory)==='energy':String(context.incomingWeaponCategory||'')===String(mod.conditionValue||'');
    return true;
  }
  function modifierScopeWeb118(mod,context={}){if(String(mod?.scope||'global')==='weapon_id')return String(context.weaponId||'')===String(mod.scopeValue||'');if(String(mod?.scope||'global')==='weapon_category')return mod.scopeValue==='energy'?(context.damageType||context.weaponCategory)==='energy':String(context.weaponCategory||'')===String(mod.scopeValue||'');return true;}
  function modifierSourcesWeb118(player={}){
    const rows=[],push=(source,kind)=>{if(!source)return;(source.modifiers||[]).forEach(mod=>rows.push({...mod,sourceName:source.name||source.displayName||source.id||kind,sourceKind:kind}));if(['profession','origin'].includes(kind)&&source.abilityBonuses)Object.entries(source.abilityBonuses).forEach(([target,value])=>{if(Number(value||0))rows.push({target,op:'add',value:Number(value),scope:'global',condition:'always',enabled:true,sourceName:source.name||source.id||kind,sourceKind:kind});});if(kind==='equipment'&&normalizedItemTypeV1052(source)==='armor'){if(!(source.modifiers||[]).some(mod=>mod.target==='armor_class')&&Number(source.armorClass||0)){const legacy=Number(source.armorClass),bonus=legacy>=5?legacy-10:legacy;if(bonus)rows.push({target:'armor_class',op:'add',value:bonus,scope:'global',condition:'always',enabled:true,sourceName:source.name||source.id||kind,sourceKind:kind});}if(!(source.modifiers||[]).some(mod=>mod.target==='defense')&&Number(source.damageReduction??source.defense??0)>0)rows.push({target:'defense',op:'add',value:Number(source.damageReduction??source.defense),scope:'global',condition:'always',enabled:true,sourceName:source.name||source.id||kind,sourceKind:kind});}};
    push(player,'character');push(App.data.socialOrigins?.get?.(String(player.socialOriginId||'')),'profession');push(App.data.geographicOrigins?.get?.(String(player.geographicOriginId||'')),'origin');
    (player.skills||[]).forEach(id=>push(App.data.skills.get(String(id)),'skill'));
    const instances=window.GRPGItemInstancesV215;
    const equipped=(id,slot,kind)=>{
      if(!id)return;
      const item=itemWebV1067(id),copy=instances?.instance(player,id,-1,slot);
      if(copy?.broken&&normalizedItemTypeV1052(item)!=='armor')return;
      const start=rows.length;
      push(item,kind);
      rows.push(...(instances?.equippedAberrationModifiers(copy,item)||[]));
      if(copy?.broken)rows.splice(start,rows.length-start,...rows.slice(start).filter(mod=>!['armor_class','defense','gas_protection_flat','gas_protection_percent','energy_protection_percent','shield_capacity'].includes(mod.target)));
    };
    const slots=player.equipmentSlots||{};
    ['primaryWeapon','secondaryWeapon','armor','backpack'].forEach(key=>equipped(slots[key],key,'equipment'));
    (player.implantSlots||player.installedImplantIds||[]).forEach((id,index)=>equipped(id,'implant:'+index,'implant'));
    rows.push(...(window.GRPGCombatStateV291?.modifiers({timedModifiersV122:player.combatState093?.lua204?.modifiers})||[]));
    return rows.filter(mod=>modifierConditionWeb118(mod,player));
  }
  function applyModifierWeb118(base,target,mods,player,context={}){
    let value=Number(base||0);const matching=mods.filter(mod=>String(mod.target)===target&&modifierScopeWeb118(mod,context)).sort((a,b)=>Number(a.priority||0)-Number(b.priority||0));
    if(target==='gas_protection_percent'){
      for(const mod of matching){
        const statOp=['replace_stat','add_stat'].includes(mod.op);
        if(statOp&&!mod.statRef||!['set','add','replace_stat','add_stat'].includes(mod.op||'add'))continue;
        const amount=statOp?Number(context.abilities?.[mod.statRef]||0):Number(mod.value||0);
        value=window.GRPGDamageTypesV202.combineGasProtection(value,amount,['set','replace_stat'].includes(mod.op));
      }
      return value;
    }
    for(const mod of matching){if(mod.op==='set')value=Number(mod.value||0);else if(mod.op==='add'||!mod.op)value+=Number(mod.value||0);else if(mod.op==='replace_stat'&&mod.statRef)value=Number(context.abilities?.[mod.statRef]||0)*Number(context.statScale||1);else if(mod.op==='add_stat'&&mod.statRef)value+=Number(context.abilities?.[mod.statRef]||0)*Number(context.statScale||1);}
    return value;
  }
  function applyFormulaWeb118(staticBase,defaultStat,target,mods,context={},scale=1){
    const matching=mods.filter(mod=>String(mod.target)===target&&modifierScopeWeb118(mod,context)).sort((a,b)=>Number(a.priority||0)-Number(b.priority||0));
    const replacement=matching.filter(mod=>mod.op==='replace_stat'&&mod.statRef).at(-1),stat=replacement?.statRef||defaultStat;
    let value=Number(staticBase||0)+(stat?Number(context.abilities?.[stat]||0)*(target==='max_hp'&&replacement?1:scale):0);
    for(const mod of matching){if(mod.op==='add_stat'&&mod.statRef)value+=Number(context.abilities?.[mod.statRef]||0)*(target==='max_hp'?1:scale);else if(mod.op==='add'||!mod.op)value+=Number(mod.value||0);else if(mod.op==='set')value=Number(mod.value||0);}
    return value;
  }
  function derivedPlayerWeb118(player={}){
    const baseAbilities=player.abilityBase&&typeof player.abilityBase==='object'?player.abilityBase:(player.abilities||{}),mods=modifierSourcesWeb118(player),abilities={};
    Object.keys(WEB118_STATS).forEach(key=>{abilities[key]=Math.max(0,applyModifierWeb118(Number(baseAbilities[key]||0),key,mods,player,{abilities}));});
    const base=player.baseStats||{};
    const hpBase=4;
    const maxHp=Math.max(1,Math.round(applyFormulaWeb118(hpBase,'endurance','max_hp',mods,{abilities},2)));
    const inventorySlots=Math.max(0,Math.trunc(applyModifierWeb118(Number(base.inventorySlots??player.inventoryBaseSlots??player.inventorySize??12), 'inventory_slots',mods,player,{abilities})));
    const carryCapacity=Math.max(0,applyFormulaWeb118(Number(base.carryBase??player.carryBase??12),'strength','carry_capacity',mods,{abilities},2));
    const implantSlots=Math.max(0,Math.trunc(applyModifierWeb118(Number(base.implantSlots??player.baseImplantSlots??player.implantSlotCount??0),'implant_slots',mods,player,{abilities})));
    const armorClass=applyFormulaWeb118(Number(base.armorClass??player.baseArmorClassBonus??0),'dexterity','armor_class',mods,{abilities},1);
    const defense=Math.max(0,applyModifierWeb118(Number(base.defense??player.baseDefense??0),'defense',mods,player,{abilities}));
    const vision=Math.max(0,applyModifierWeb118(Number(base.vision??player.baseVision??player.combat?.visionRange??6),'vision',mods,player,{abilities}));
    const movement=Math.max(0,applyModifierWeb118(Number(base.movement??player.baseMovement??player.combat?.moveRange??6),'movement',mods,player,{abilities}));
    const shieldMax=Math.max(0,Math.trunc(applyModifierWeb118(player.stats?.shieldMax,'shield_capacity',mods,player,{abilities})));
    const gasProtectionFlat=Math.max(0,applyModifierWeb118(0,'gas_protection_flat',mods,player,{abilities}));
    const gasProtectionPercent=applyModifierWeb118(0,'gas_protection_percent',mods,player,{abilities});
    return{abilities,mods,hpBase,maxHp,inventorySlots,carryCapacity,implantSlots,armorClass,defense,vision,movement,shieldMax,gasProtectionFlat,gasProtectionPercent};
  }
  function ownedCountWeb118(player,itemId){return Math.max(0,Math.trunc(Number((player.inventory||[]).find(row=>String(row.itemId)===String(itemId))?.qty||0)));}
  normalizeInventoryPlayerWebV1067=function(player={}){
    const next=deep(player||{});next.inventory=(Array.isArray(next.inventory)?next.inventory:[]).map(normalizeInventoryEntryWebV1067).filter(entry=>entry.itemId&&entry.qty>0);
    next.equipmentSlots={primaryWeapon:'',secondaryWeapon:'',armor:'',backpack:'',...(next.equipmentSlots||{})};
    const legacy=Array.isArray(next.implantSlots)?next.implantSlots:(Array.isArray(next.installedImplantIds)?next.installedImplantIds:[]),used=new Map();
    const ownedImplants=legacy.map(value=>{const id=String(value||'');if(!id||normalizedItemTypeV1052(itemWebV1067(id))!=='implant')return'';const count=(used.get(id)||0)+1;used.set(id,count);return ownedCountWeb118(next,id)>=count?id:'';});
    next.implantSlots=ownedImplants;next.installedImplantIds=ownedImplants.filter(Boolean);
    window.GRPGItemInstancesV215?.normalize(next,id=>App.data.items.get(id));
    const derived=derivedPlayerWeb118(next);next.inventorySize=derived.inventorySlots;next.carryWeightMax=derived.carryCapacity;next.implantSlotCount=derived.implantSlots;
    next.implantSlots=Array.from({length:next.implantSlotCount},(_,index)=>String(ownedImplants[index]||''));
    next.installedImplantIds=next.implantSlots.filter(Boolean);next.implants=[];
    next.baseStats={...(next.baseStats||{}),hpBase:derived.hpBase};next.abilities=derived.abilities;next.stats={...(next.stats||{}),hpMax:derived.maxHp,hpCurrent:Math.min(derived.maxHp,Math.max(0,Number(next.stats?.hpCurrent??derived.maxHp))),armorClass:derived.armorClass,defense:derived.defense};next.combat={...(next.combat||{}),visionRange:derived.vision,moveRange:derived.movement};next.derivedStatsV113={...(next.derivedStatsV113||{}),shieldMax:derived.shieldMax,armorClass:derived.armorClass,defense:derived.defense,vision:derived.vision,movement:derived.movement,inventorySlots:derived.inventorySlots,carryCapacity:derived.carryCapacity,implantSlots:derived.implantSlots};
    return next;
  };
  inventoryColsWebV1067=function(){return 5;};
  equippedCountsWebV1067=function(user={}){const map=new Map(),add=id=>{const key=String(id||'');if(key)map.set(key,(map.get(key)||0)+1);};['primaryWeapon','secondaryWeapon','armor','backpack'].forEach(key=>add(user.equipmentSlots?.[key]));(user.implantSlots||[]).forEach(add);return map;};
  slotAcceptsWebV1067=function(type,item){const itemType=normalizedItemTypeV1052(item);if(type==='armor')return itemType==='armor';if(type==='backpack')return itemType==='backpack';if(type==='implant')return itemType==='implant';if(type==='primaryWeapon')return itemType==='shield'||itemType==='weapon'&&['primary','versatile',''].includes(String(item.weaponSlot||'primary'));if(type==='secondaryWeapon')return itemType==='weapon'&&['secondary','versatile',''].includes(String(item.weaponSlot||'secondary'));return false;};
  webSlotLabelV1067=function(type,index=-1){return type==='primaryWeapon'?'Основное оружие / щит':type==='secondaryWeapon'?'Вторичное оружие':type==='armor'?'Броня':type==='backpack'?'Рюкзак':`Имплант ${index+1}`;};

  buildInventoryLayoutWebV1067=function(rawUser={}, {storageCapacity}={}){
    const user=storageCapacity == null ? normalizeInventoryPlayerWebV1067(rawUser) : {...rawUser, inventorySize:storageCapacity};
    const size=user.inventorySize,cols=5,equipped=equippedCountsWebV1067(user),occupied=new Set(),instances=[],overflow=[],textItems=[];
    for(const entry of user.inventory){
      const item=itemWebV1067(entry.itemId),qty=Math.max(0,Math.trunc(Number(entry.qty||0))),skip=Math.min(qty,equipped.get(entry.itemId)||0),remaining=Math.max(0,qty-skip);if(!remaining)continue;
      if(item.textOnlyInventory===true||(Number(item.mass||0)===0&&Number(item.inventoryWidth||0)===0&&Number(item.inventoryHeight||0)===0)){textItems.push({itemId:entry.itemId,item,qty:remaining,entry});continue;}
      const sz=itemSizeWebV1067(item),stackLimit=item.stackable===true?Math.max(2,Math.trunc(Number(item.stackLimit||99))):1,count=item.stackable===true?Math.ceil(remaining/stackLimit):remaining;
      for(let stackIndex=0;stackIndex<count;stackIndex+=1){const unitIndex=item.stackable===true?skip+stackIndex*stackLimit:skip+stackIndex,key=`${entry.itemId}::${unitIndex}`;let pos=entry.positions?.[unitIndex]||entry.positions?.[stackIndex]||null;if(!pos||!fitsWebV1067(size,cols,occupied,pos.x,pos.y,sz.w,sz.h))pos=firstFitWebV1067(size,cols,occupied,sz.w,sz.h);const stackQty=item.stackable===true?Math.min(stackLimit,remaining-stackIndex*stackLimit):1,inst={key,itemId:entry.itemId,unitIndex,item,w:sz.w,h:sz.h,pos,qty:stackQty,stackLimit};if(pos){markOccWebV1067(occupied,pos.x,pos.y,sz.w,sz.h);instances.push(inst);}else overflow.push(inst);}
    }
    return{user,size,cols,rows:Math.ceil(Math.max(1,size)/cols),instances,overflow,text:textItems,weight:inventoryWeightWebV1067(user)};
  };

  function modifierTextWeb118(mod={}){
    const target=WEB118_TARGETS[mod.target]||String(mod.target||'Показатель');let effect='';
    if(mod.op==='set')effect=`установить ${Number(mod.value||0)}`;else if(mod.op==='replace_stat')effect=`использовать «${WEB118_STATS[mod.statRef]||mod.statRef||'характеристику'}»`;else if(mod.op==='add_stat')effect=`добавить «${WEB118_STATS[mod.statRef]||mod.statRef||'характеристику'}»`;else effect=signedWeb118(mod.value);
    const scopes={weapon_category:'для категории оружия',weapon_id:'для конкретного оружия'},conditions={in_combat:'в боевой сцене',has_skill:'при наличии навыка',item_equipped:'когда предмет экипирован',hp_below_percent:'при низком HP',incoming_weapon_category:'против категории оружия'};
    return[target,effect,scopes[mod.scope]?`${scopes[mod.scope]}${mod.scopeValue?` «${mod.scopeValue}»`:''}`:'',conditions[mod.condition]?`${conditions[mod.condition]}${mod.conditionValue?` «${mod.conditionValue}»`:''}`:''].filter(Boolean).join(' · ');
  }
  function weaponAttackWeb118(player,item){
    item=normalizeItemWeb118(item);
    const derived=derivedPlayerWeb118(player),category=window.GRPGWeaponHandlingV203.category(item),context={weaponId:item.id,weaponCategory:category,damageType:window.GRPGDamageTypesV202.effective(item),abilities:derived.abilities};let stat=WEB118_WEAPON_STATS[category];
    const replaces=derived.mods.filter(mod=>mod.target==='weapon_hit_stat'&&mod.op==='replace_stat'&&mod.statRef&&modifierScopeWeb118(mod,context));if(replaces.length)stat=replaces[replaces.length-1].statRef;
    let bonus=Number(derived.abilities[stat]||0)+Number(item.hitBonus||0),damageBonus=0;
    if(item.weaponSkillId&&(player.skills||[]).map(String).includes(String(item.weaponSkillId)))bonus+=Number(item.weaponSkillBonus||0);
    for(const mod of derived.mods.filter(mod=>modifierScopeWeb118(mod,context))){if(mod.target==='attack_bonus'&&mod.op!=='set')bonus+=Number(mod.value||0);if(mod.target==='attack_bonus'&&mod.op==='set')bonus=Number(mod.value||0);if(mod.target==='damage_bonus'&&mod.op!=='set')damageBonus+=Number(mod.value||0);if(mod.target==='damage_bonus'&&mod.op==='set')damageBonus=Number(mod.value||0);if(mod.target==='weapon_hit_extra_stat'&&mod.op==='add_stat'&&mod.statRef)bonus+=Number(derived.abilities[mod.statRef]||0);}
    return{bonus,damageBonus};
  }
  function itemBadgesWeb118(item,player=currentPlayer(),omitZero=false){
    const rows=[],type=normalizedItemTypeV1052(item);
    if(type==='weapon'){const attack=player?weaponAttackWeb118(player,item):{bonus:Number(item.hitBonus||0),damageBonus:0};rows.push(['Урон',`${item.damage??'—'}${attack.damageBonus?` ${signedWeb118(attack.damageBonus)}`:''}`],['Попадание',signedWeb118(attack.bonus)]);if(Number(item.range||0)>0)rows.push(['Дальность',`${Number(item.range)} гекс.`]);if(Number(item.magazineSize||0)>0){const loaded=player?.weaponMagazines?.[item.id]?.loaded;rows.push(['Магазин',`${loaded==null?Number(item.magazineSize):Number(loaded)} / ${Number(item.magazineSize)}`]);}if(Number(item.rapidFireShots||1)>1)rows.push(['Скорострельность',`${Math.min(3,Number(item.rapidFireShots))} выстрела`]);}
    else if(type==='armor'){const armor=(item.modifiers||[]).filter(mod=>mod.target==='armor_class'&&mod.op==='add').reduce((sum,mod)=>sum+Number(mod.value||0),0),defense=(item.modifiers||[]).filter(mod=>mod.target==='defense'&&mod.op==='add').reduce((sum,mod)=>sum+Number(mod.value||0),0);if(armor||item.armorClass)rows.push(['Класс брони',armor?signedWeb118(armor):Number(item.armorClass)]);if(defense||item.damageReduction)rows.push(['Защита',defense?signedWeb118(defense):Number(item.damageReduction)]);}
    else if(type==='implant')rows.push(['Энергия',Number(item.energyRequired??item.requiredEnergy??0)]);
    else if(type==='ammo')rows.push(['Тип','Патроны']);
    else if(type==='grenade'){rows.push(['Урон',item.damage??'—']);if(Number(item.grenadeRadius||0)>0)rows.push(['Радиус',`${Number(item.grenadeRadius)} гекс.`]);}
    if(Number(item.mass||0)>0)rows.push(['Масса',Number(item.mass)]);return (omitZero ? rows.filter(([,value])=>!(String(value).trim() && Number(value)===0)) : rows).slice(0,5);
  }
  function itemMetaWeb118(item,compact=false,player=currentPlayer(),options={}){
    const badges=itemBadgesWeb118(item,player,options.omitZero),mods=(options.modifiers===false?[]:item.modifiers||[]).filter(mod=>mod.enabled!==false).map(modifierTextWeb118);
    return`<div class="web-item-meta-v118 ${compact?'compact':''}">${badges.length?`<div class="web-item-stats-v118">${badges.map(([label,value])=>`<span><i>${esc(label)}</i><b>${esc(value)}</b></span>`).join('')}</div>`:''}${mods.length?`<div class="web-item-modifiers-v118">${mods.slice(0,compact?1:4).map(value=>`<span>${esc(value)}</span>`).join('')}${mods.length>(compact?1:4)?`<em>+ ещё ${mods.length-(compact?1:4)}</em>`:''}</div>`:''}</div>`;
  }
  webSlotMarkupV1067=function(user,type,index=-1){const itemId=getSlotWebV1067(user,type,index),item=itemId?itemWebV1067(itemId):null;return`<div class="web-inventory-slot-v1067 ${item?'filled':''}" data-web-inventory-slot-v1067 data-slot-type="${type}" data-slot-index="${index}"><div class="web-inventory-slot-label-v1067">${esc(webSlotLabelV1067(type,index))}</div>${item?`<div class="web-inventory-slot-item-v1067 web-item-card-v118" draggable="true" data-web-inventory-drag-v1067 data-source="slot" data-slot-type="${type}" data-slot-index="${index}" data-item-id="${esc(item.id)}" data-action="profile-item" title="${esc(item.name||item.id)}" data-item-label="${esc(webSlotLabelV1067(type,index))}">${renderEntityThumb(item)}<span>${esc(item.name||item.id)}</span>${window.GRPGItemInstancesV215.inventoryBadges(user,item.id,-1,window.GRPGItemInstancesV215.slotKey(type,index),aberrationOverridesWeb264())}</div>`:'<div class="web-inventory-slot-empty-v1067">Перетащите предмет</div>'}</div>`;};
  webGridMarkupV1067=function(user){const layout=buildInventoryLayoutWebV1067(user),cells=Array.from({length:layout.size},(_,index)=>`<div class="web-inventory-cell-v1067" style="grid-column:${index%layout.cols+1};grid-row:${Math.floor(index/layout.cols)+1}"></div>`).join(''),tiles=layout.instances.map(inst=>`<div class="web-inventory-tile-v1067 web-item-card-v118" draggable="true" data-web-inventory-drag-v1067 data-source="grid" data-item-id="${esc(inst.itemId)}" data-unit-index="${inst.unitIndex}" data-action="profile-item" data-item-label="Инвентарь" style="grid-column:${inst.pos.x+1}/span ${inst.w};grid-row:${inst.pos.y+1}/span ${inst.h}" title="${esc(inst.item.name||inst.itemId)}">${renderEntityThumb(inst.item)}<span>${esc(inst.item.name||inst.itemId)}</span>${inst.item.stackable?`<small class="inventory-stack-count">${inst.qty}/${inst.stackLimit}</small>`:''}${window.GRPGItemInstancesV215.inventoryBadges(user,inst.itemId,inst.unitIndex,'',aberrationOverridesWeb264())}</div>`).join(''),overflow=layout.overflow.length?`<div class="web-inventory-overflow-v1067"><b>Не помещается: ${layout.overflow.length}</b>${layout.overflow.map(inst=>`<span>${esc(inst.item.name||inst.itemId)}</span>`).join('')}</div>`:'';return`<div class="web-inventory-grid-v1067" data-web-inventory-grid-v1067 style="--inv-cols:${layout.cols};--inv-rows:${layout.rows}">${cells}${tiles}</div>${overflow}`;};
  webInventoryPanelV1067=function(rawPlayer){const user=normalizeInventoryPlayerWebV1067(rawPlayer),layout=buildInventoryLayoutWebV1067(user),overweight=layout.weight>user.carryWeightMax+1e-9,documents=(layout.text||[]).map(row=>`<button class="pill" type="button" data-action="profile-item" data-item-id="${esc(row.itemId)}" data-item-label="Документ">${esc(row.item.name||row.itemId)}${row.qty>1?` ×${row.qty}`:''}</button>`).join('');return`<section class="panel web-profile-inventory-v1067 web-profile-inventory-v118"><div class="section-head era-article-top-v1060"><div><div class="eyebrow">СНАРЯЖЕНИЕ</div><div class="section-title">Экипировка и инвентарь</div></div></div><div class="web-inventory-capacity-v1067"><span>Инвентарь <b>${[...layout.instances,...layout.overflow].reduce((sum,item)=>sum+item.w*item.h,0)} / ${user.inventorySize}</b> клеток</span><span class="${overweight?'inventory-limit-exceeded-v1067':''}">Вес <b>${layout.weight.toFixed(1)} / ${Number(user.carryWeightMax).toFixed(1)}</b></span><span>Импланты <b>${user.implantSlots.filter(Boolean).length} / ${user.implantSlotCount}</b></span></div><div class="web-inventory-slots-v1067">${webSlotMarkupV1067(user,'primaryWeapon')}${webSlotMarkupV1067(user,'secondaryWeapon')}${webSlotMarkupV1067(user,'armor')}${webSlotMarkupV1067(user,'backpack')}${Array.from({length:user.implantSlotCount},(_,index)=>webSlotMarkupV1067(user,'implant',index)).join('')}</div><div class="section-head era-article-top-v1060 web-inventory-grid-head-v1067"><div><div class="section-title">Инвентарь</div><div class="muted">Пять ячеек в строке; стопки занимают размер одного предмета.</div></div></div>${webGridMarkupV1067(user)}${documents?`<div class="web-documents-v118"><div class="section-title">Документы и предметы без веса</div><div class="pill-row">${documents}</div></div>`:''}</section>`;};

  const profileItemDetailBefore118=profileItemDetailMarkupV1060;
  profileItemDetailMarkupV1060=function(raw,meta={}){const item=normalizeItemWeb118(raw),base=profileItemDetailBefore118(item,meta),mods=(item.modifiers||[]).filter(mod=>mod.enabled!==false && !(String(mod.op||'add')==='add' && Number(mod.value)===0)).map(modifierTextWeb118),ammo=item.ammoTypeId?itemWebV1067(item.ammoTypeId):null,skill=item.weaponSkillId?App.data.skills.get(String(item.weaponSkillId)):null,mechanics=[item.weaponSkillId?`Оружейный навык: ${skill?.name||item.weaponSkillId}${item.weaponSkillBonus?` (${signedWeb118(item.weaponSkillBonus)} к попаданию при изучении)`:''}`:'',item.armorWeightClass==='heavy'?'Тяжёлая броня: Ловкость не добавляется к активной защите':'',item.shieldCoverBonus?`Физический щит: +${item.shieldCoverBonus}; не складывается с укрытием`:'' ,item.shieldDexterityCap!=null?`Предел Ловкости от щита: ${item.shieldDexterityCap}`:''].filter(Boolean);const extra=`<div class="web-item-detail-v118">${meta.qty?`<div class="small-note">Количество: ${Number(meta.qty)}</div>`:''}${meta.registrationEquipment?`<div class="small-note">Стоимость выбора: ${Number(meta.creationCost||0)} очк.</div>`:''}${itemMetaWeb118(item,false,undefined,{description:false,omitZero:true,modifiers:false})}${ammo?`<div class="small-note"><b>Тип патронов:</b> ${esc(ammo.name||ammo.id)}</div>`:''}${mechanics.map(value=>`<div class="small-note">${esc(value)}</div>`).join('')}${mods.length?`<div class="web-modifier-detail-v118"><div class="section-title">Модификаторы</div>${mods.map(value=>`<div>${esc(value)}</div>`).join('')}</div>`:''}</div>`;return base.replace('<div class="divider"></div>',`${extra}<div class="divider"></div>`);};

  const showSkillTipBefore118=showWebSkillTip;
  showWebSkillTip=function(node,skillId){showSkillTipBefore118(node,skillId);const skill=App.data.skills.get(skillId),label={active:'Активный',passive:'Пассивный',reaction:'Реакция'}[String(skill?.activationType||'passive')]||'Пассивный',head=document.querySelector('#web-skill-tip .web-skill-tip-head span');if(head&&String(skill?.skillType||skill?.type)!=='specialization')head.textContent=`Навык · ${label}`;};

  const compileDataBefore118=compileData;
  compileData=function(...args){const result=compileDataBefore118(...args);App.data.skills.forEach(skill=>{skill.activationType=['active','passive','reaction'].includes(String(skill.activationType))?String(skill.activationType):'passive';});App.data.players=new Map(Array.from(App.data.players.entries()).map(([id,player])=>[id,normalizeInventoryPlayerWebV1067(player)]));return result;};

  const renderProfileBefore118=renderProfile;
  renderProfile=function(){const result=renderProfileBefore118();const root=$('#screen-profile'),player=currentPlayer();if(root&&player){const normalized=normalizeInventoryPlayerWebV1067(player);const card=root.querySelector('.profile-card .info-grid');if(card&&!card.querySelector('[data-web-combat-stats-v118]'))card.insertAdjacentHTML('beforeend',`<div class="info-card" data-web-combat-stats-v118><div class="k">Обзор / движение</div><div class="v">${Number(normalized.combat?.visionRange||0)} / ${Number(normalized.combat?.moveRange||0)} гекс.</div></div><div class="info-card" data-web-combat-stats-v118><div class="k">Класс брони / защита</div><div class="v">${Number(normalized.stats?.armorClass||0)} / ${Number(normalized.stats?.defense||0)}</div></div>`);}return result;};
  window.GRPGWebFeaturePackV118=Object.freeze({version:'1.0.122',normalizeItem:normalizeItemWeb118,normalizePlayer:normalizeInventoryPlayerWebV1067,derivedPlayer:derivedPlayerWeb118,modifierText:modifierTextWeb118,weaponAttack:weaponAttackWeb118,itemBadges:itemBadgesWeb118});
  window.GRPGWebFeaturePackV119=Object.freeze({version:'1.0.119',normalizeItem:normalizeItemWeb118});

  /* v1.0.120 — optimistic inventory, ammunition families and binary skills */
  const normalizeItemBeforeWeb120=normalizeItemWeb118;
  normalizeItemWeb118=function(raw={}){
    const source=deep(raw||{}),item=normalizeItemBeforeWeb120(source);
    const hasLegacyDimensions=['mass','inventoryWidth','inventoryHeight'].every(key=>Object.prototype.hasOwnProperty.call(source,key));
    item.legacyTextOnlyInventoryV131=source.textOnlyInventory===true||(hasLegacyDimensions&&Number(source.mass)===0&&Number(source.inventoryWidth)===0&&Number(source.inventoryHeight)===0)||item.legacyTextOnlyInventoryV131===true;
    item.ammoFamily=String(source.ammoFamily??source.caliber??source.ammunitionFamily??item.ammoFamily??'').trim();
    item.rapidFireShots=Math.max(1,Math.trunc(Number(source.rapidFireShots??source.burstShots??item.rapidFireShots??1)||1));
    item.stackable=item.type==='ammo'||source.stackable===true||String(source.stackable||'').toLowerCase()==='true';
    item.stackLimit=item.stackable?Math.max(2,Math.trunc(Number(source.stackLimit??item.stackLimit??99)||99)):1;
    item.textOnlyInventory=false;
    item.inventoryWidth=Math.max(1,Math.trunc(Number(source.inventoryWidth??item.inventoryWidth??1)||1));
    item.inventoryHeight=Math.max(1,Math.trunc(Number(source.inventoryHeight??item.inventoryHeight??1)||1));
    item.modifiers=(Array.isArray(item.modifiers)?item.modifiers:[]).filter(mod=>mod?.target);
    return item;
  };

  function normalizeSkillWeb120(raw={}){
    const skill=deep(raw||{}),oldType=String(skill.skillType||skill.type||'skill').toLowerCase();
    skill.skillType='skill';skill.type='skill';skill.specializationIncreases=[];
    skill.activationType=['active','passive','reaction'].includes(String(skill.activationType||'').toLowerCase())?String(skill.activationType).toLowerCase():'passive';
    if(oldType==='specialization')skill.legacySkillTypeV120='specialization';
    return skill;
  }
  function normalizePlayerWeb120(raw={}){
    const player=deep(raw||{}),legacy=player.specializations&&typeof player.specializations==='object'?player.specializations:{};
    const migrated=Object.entries(legacy).filter(([,value])=>Number(value||0)>0).map(([id])=>String(id));
    player.skills=Array.from(new Set([...(Array.isArray(player.skills)?player.skills:[]).map(String),...migrated].filter(Boolean)));
    if(migrated.length)player.legacySpecializationsV120={...(player.legacySpecializationsV120||{}),...deep(legacy)};
    player.specializations={};
    const textItems=player.textInventoryItems??player.weightlessItems??player.inventoryTextItems??player.looseItems??[];
    player.textInventoryItems=(Array.isArray(textItems)?textItems:[]).map(row=>typeof row==='string'?{name:row,qty:1}:row).filter(row=>row&&typeof row==='object').map(row=>({name:String(row.name??row.title??row.label??'').trim().slice(0,4000),qty:Math.max(1,Math.trunc(Number(row.qty??row.quantity??1)||1))})).filter(row=>row.name);
    const kept=[];
    for(const entry of Array.isArray(player.inventory)?player.inventory:[]){const item=App.data.items.get(String(entry.itemId||''));if(item?.legacyTextOnlyInventoryV131===true)player.textInventoryItems.push({name:String(item.name||entry.itemId),qty:Math.max(1,Math.trunc(Number(entry.qty||1)))});else kept.push(entry);}
    player.inventory=kept;
    return typeof normalizeInventoryPlayerWebV1067==='function'?normalizeInventoryPlayerWebV1067(player):player;
  }
  isSpecialization=function(){return false;};
  applySkillSpecializationIncreases=function(){return{};};

  const optimisticPlayersWeb120=new Map(),mutationQueuesWeb120=new Map();
  let mutationSeqWeb120=0;
  const buildPlayerMapBeforeWeb120=buildPlayerMap;
  buildPlayerMap=function(snapshot,rows){
    const map=buildPlayerMapBeforeWeb120(snapshot,rows);
    map.forEach((player,id)=>map.set(id,normalizePlayerWeb120(player)));
    optimisticPlayersWeb120.forEach((entry,id)=>{if(map.has(id)||String(App.session?.userId||'')===String(id))map.set(id,deep(entry.player));});
    return map;
  };
  const compileDataBeforeWeb120=compileData;
  compileData=function(...args){
    const result=compileDataBeforeWeb120(...args);
    App.data.skills=new Map(Array.from(App.data.skills.entries()).map(([id,skill])=>[id,normalizeSkillWeb120({...skill,id:skill.id||id})]));
    App.data.players=new Map(Array.from(App.data.players.entries()).map(([id,player])=>[id,normalizePlayerWeb120(player)]));
    return result;
  };

  function inventoryChangedWeb120(before={},after={}){
    const pick=value=>JSON.stringify({inventory:value.inventory||[],equipmentSlots:value.equipmentSlots||{},implantSlots:value.implantSlots||[],installedImplantIds:value.installedImplantIds||[]});
    return pick(before)!==pick(after);
  }
  function renderOptimisticPlayerWeb120(before,next){
    if(App.ui.screen!=='profile')return;
    if(inventoryChangedWeb120(before,next)){
      const panel=document.querySelector('#screen-profile .web-profile-inventory-v1067');
      if(panel){
        const host=document.querySelector('#screen-profile'),sheet=window.GRPGProfileSheetV142,previous=sheet?.captureInventory(host);
        panel.outerHTML=webInventoryPanelV1067(next);
        sheet?.layoutInventory(host.querySelector('.web-profile-inventory-v1067'));
        sheet?.restoreInventory(host,previous);
        return;
      }
    }
    renderCurrentScreen();
  }
  const playerWritesV135=window.GRPGPlayerSyncCoreV135.createQueue();
  commitPlayerMutation=async function(mutator,successMessage,{rerender=true}={}){
    const core=window.GRPGPlayerSyncCoreV135;
    const current=currentPlayer();if(!current)throw new Error('Профиль игрока не выбран');
    const playerId=String(current.id),before=deep(current),optimistic=normalizePlayerWeb120(deep(current));
    const outcome=mutator(optimistic);
    if(outcome&&typeof outcome.then==='function')throw new Error('Player mutation must be synchronous');
    if(outcome===false)return;
    const normalizedOptimistic=normalizePlayerWeb120(optimistic),seq=++mutationSeqWeb120;
    optimisticPlayersWeb120.set(playerId,{seq,player:deep(normalizedOptimistic)});
    App.data.players.set(playerId,deep(normalizedOptimistic));
    document.body.classList.add('web-player-write-pending-v120');
    if(rerender)renderOptimisticPlayerWeb120(before,normalizedOptimistic);
    return playerWritesV135.run(playerId,async()=>{
      let saved=null;
      for(let conflict=0;conflict<4&&!saved;conflict++){
        const baseRow=await apiPullPlayer(App.config,playerId);
        if(!baseRow||baseRow.deleted_at)throw new Error('Запись игрока недоступна');
        const raw=composePlayerJsonFromSegments(baseRow);
        const next=normalizePlayerWeb120(deep(raw));
        mutator(next);
        const payload={...decomposePlayer(normalizePlayerWeb120(next)),basePlayer:raw,
          operationId:core.operationId(),updated_by:App.config.deviceLabel||'web-player'};
        // Keep the same operation id when transport fails after the server commits.
        for(let attempt=0;attempt<3;attempt++){
          try{saved=await apiPatchPlayerWithVersion(App.config,playerId,Number(baseRow.version||0),payload);break;}
          catch(error){if(attempt===2||error.status&&error.status<500)throw error;}
        }
      }
      if(!saved)throw new Error('Профиль изменяется на другом устройстве. Обновите данные.');
      const cached=App.data.playerRows.get(playerId);
      if(!cached||Number(saved.version||0)>=Number(cached.version||0))App.data.playerRows.set(playerId,saved);
      const latest=optimisticPlayersWeb120.get(playerId);
      if(latest?.seq===seq)optimisticPlayersWeb120.delete(playerId);
      App.data.players=buildPlayerMap(App.cache.snapshot,Array.from(App.data.playerRows.values()));
      await saveCache();
      if(latest?.seq===seq){document.body.classList.remove('web-player-write-pending-v120');if(rerender)renderCurrentScreen();if(successMessage)notify(successMessage,'ok');}
      return saved;
    }).catch(async error=>{
      const latest=optimisticPlayersWeb120.get(playerId);
      if(latest?.seq===seq){
        optimisticPlayersWeb120.delete(playerId);document.body.classList.remove('web-player-write-pending-v120');
        try{const row=await apiPullPlayer(App.config,playerId);if(row)App.data.playerRows.set(playerId,row);}catch{}
        App.data.players=buildPlayerMap(App.cache.snapshot,Array.from(App.data.playerRows.values()));
        await saveCache();if(rerender)renderCurrentScreen();
      }
      throw error;
    });
  };

  const renderAffectedBeforeWeb120=renderAffectedScreens;
  renderAffectedScreens=function(changed={}){
    if(changed.players&&App.ui.screen==='profile'&&optimisticPlayersWeb120.has(String(App.session?.userId||'')))return;
    return renderAffectedBeforeWeb120(changed);
  };

  const itemBadgesBeforeWeb120=itemBadgesWeb118;
  itemBadgesWeb118=function(item,player=currentPlayer()){
    const rows=itemBadgesBeforeWeb120(normalizeItemWeb118(item),player),family=String(item?.ammoFamily||'').trim();
    if(family&&!rows.some(([label])=>label==='Калибр'))rows.push(['Калибр',family]);
    return rows.slice(0,6);
  };
  const itemMetaBeforeWeb120=itemMetaWeb118;
  itemMetaWeb118=function(item,compact=false,player=currentPlayer(),options={}){
    const normalized=normalizeItemWeb118(item),base=itemMetaBeforeWeb120(normalized,compact,player,options);
    if(compact||options.description===false)return base;
    const description=window.GRPGItemFactsV141.description(normalized,'');
    return description?`${base}<div class="web-item-description-v120">${description}</div>`:base;
  };

  renderMobileReputation=function(player){
    const rows=reputationRows(player);if(!rows.length)return'';
    return `<section class="web-reputation-v120"><div class="section-head"><div class="section-title">Репутация</div></div><div class="web-reputation-list-v120">${rows.map(({faction,value,label})=>{const bounded=Math.max(-100,Math.min(100,Number(value||0))),position=(bounded+100)/2,left=Math.min(50,position),width=Math.abs(position-50);return`<div class="web-reputation-row-v120"><div>${renderEntityThumb(faction)}<span><b>${esc(faction.name||faction.id)}</b>${label?`<small>${esc(label)}</small>`:''}</span><strong>${bounded>0?'+':''}${bounded}</strong></div><i><span style="left:${left}%;width:${width}%"></span></i></div>`;}).join('')}</div></section>`;
  };

  const renderProfileBeforeWeb120=renderProfile;
  renderProfile=function(){
    const result=renderProfileBeforeWeb120(),root=document.getElementById('screen-profile'),player=currentPlayer();if(!root||!player)return result;
    root.querySelectorAll('[data-ac-v1052]').forEach(node=>node.remove());
    root.querySelectorAll('.section-head').forEach(head=>{if(head.querySelector('.section-title')?.textContent?.trim()==='Специализации'){const next=head.nextElementSibling;head.remove();if(next?.classList.contains('spec-grid-mobile'))next.remove();}});
    const combined=Array.from(root.querySelectorAll('[data-web-combat-stats-v118]')).find(node=>/Класс брони\s*\/\s*защита/i.test(node.querySelector('.k')?.textContent||''));
    if(combined){const normalized=normalizePlayerWeb120(player);combined.insertAdjacentHTML('beforebegin',`<div class="info-card" data-web-combat-stats-v120="armor"><div class="k">Класс брони</div><div class="v">${Number(normalized.stats?.armorClass||0)}</div></div><div class="info-card" data-web-combat-stats-v120="defense"><div class="k">Защита</div><div class="v">${Number(normalized.stats?.defense||0)}</div></div>`);combined.remove();}
    return result;
  };

  const webInventoryPanelBefore131=webInventoryPanelV1067;
  webInventoryPanelV1067=function(rawPlayer){
    const player=normalizePlayerWeb120(rawPlayer),base=webInventoryPanelBefore131(player),rows=player.textInventoryItems||[];
    if(!rows.length)return base;
    const block=`<section class="web-text-inventory-v131"><div class="section-title">Предметы без веса</div><div class="web-text-inventory-list-v131">${rows.map(row=>`<div class="web-text-inventory-row-v131"><span>${normalizeRichHtml(row.name)}</span><b>×${Number(row.qty||1)}</b></div>`).join('')}</div></section>`;
    return base.replace(/<\/section>\s*$/,`${block}</section>`);
  };

  window.GRPGWebFeaturePackV120=Object.freeze({version:'1.0.135',normalizeItem:normalizeItemWeb118,normalizePlayer:normalizePlayerWeb120,normalizeSkill:normalizeSkillWeb120,archiveEquipmentFacts:archiveEquipmentFactsWebV131});

  /* v1.0.149 — persistent web navigation and mobile back handling */
  const WEB_NAV_KEY_V149='grpg.web.navigation.v149';
  const WEB_SCREENS_V149=new Set(['home','archive','market','tasks','chat','combat','profile','news','hub-v153']);
  let webNavPopV149=false,webNavScreenV149='',webNavScrollTimerV149=0;
  function webNavSnapshotV149(){
    return{
      screen:WEB_SCREENS_V149.has(App.ui.screen)?App.ui.screen:'home',
      scrollY:Math.max(0,Math.trunc(window.scrollY||document.scrollingElement?.scrollTop||0)),
      archiveTab:App.ui.archiveTab,selectedArchiveId:App.ui.selectedArchiveId,selectedArchiveType:App.ui.selectedArchiveType,
      archiveQuery:App.ui.archiveQuery,archiveScopeV1079:App.ui.archiveScopeV1079,archiveCategoryV1079:App.ui.archiveCategoryV1079,
      archiveStatusV1079:App.ui.archiveStatusV1079,archiveSortV1079:App.ui.archiveSortV1079,
      selectedThreadKey:App.ui.selectedThreadKey,selectedCombatSceneId:App.ui.selectedCombatSceneId,
      focusedSystemId:App.ui.focusedSystemId,galaxySelectedSystemId:App.ui.galaxySelectedSystemId,galaxySelectedPlanetId:App.ui.galaxySelectedPlanetId,
      profileTab:App.ui.profileTab,profileItemModal:App.ui.profileItemModal?deep(App.ui.profileItemModal):null,
      marketTab:marketTabWebV1073,marketSelection:marketSelectionWebV1071?deep(marketSelectionWebV1071):null,
      stockSelection:stockSelectionWebV1074?deep(stockSelectionWebV1074):null,stockTimeframe:stockTimeframeWebV148
    };
  }
  function saveWebNavigationV149(){
    if(App.ui.boot!=='app'||!App.session?.userId)return;
    try{sessionStorage.setItem(WEB_NAV_KEY_V149,JSON.stringify(webNavSnapshotV149()));}catch{}
  }
  function restoreWebNavigationV149(){
    let saved=null;try{saved=JSON.parse(sessionStorage.getItem(WEB_NAV_KEY_V149)||'null');}catch{}
    if(!saved||!WEB_SCREENS_V149.has(saved.screen))saved={screen:'home',scrollY:0};
    ['archiveTab','selectedArchiveId','selectedArchiveType','archiveQuery','archiveScopeV1079','archiveCategoryV1079','archiveStatusV1079','archiveSortV1079','selectedThreadKey','selectedCombatSceneId','focusedSystemId','galaxySelectedSystemId','galaxySelectedPlanetId','profileTab'].forEach(key=>{if(saved[key]!=null)App.ui[key]=saved[key];});
    App.ui.screen=RUNTIME.hideCombat&&saved.screen==='combat'?'home':saved.screen;
    marketTabWebV1073='goods';
    marketSelectionWebV1071=saved.marketSelection&&typeof saved.marketSelection==='object'?saved.marketSelection:null;
    stockSelectionWebV1074=saved.stockSelection&&typeof saved.stockSelection==='object'?saved.stockSelection:null;
    if(saved.stockTimeframe)stockTimeframeWebV148=saved.stockTimeframe;
    webNavScreenV149=App.ui.screen;
    history.replaceState({grpgInternalV149:true,screen:App.ui.screen},'',location.href);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      window.scrollTo({top:Math.max(0,Number(saved.scrollY)||0),left:0,behavior:'auto'});
      if(saved.profileItemModal?.itemId)openProfileItemModalV1060(saved.profileItemModal.itemId,saved.profileItemModal);
    }));
  }
  const renderCurrentScreenBeforeNavV149=renderCurrentScreen;
  renderCurrentScreen=function(){
    const changed=Boolean(webNavScreenV149&&webNavScreenV149!==App.ui.screen);
    if(!webNavScreenV149)history.replaceState({grpgInternalV149:true,screen:App.ui.screen},'',location.href);
    else if(changed&&!webNavPopV149)history.pushState({grpgInternalV149:true,screen:App.ui.screen},'',location.href);
    webNavScreenV149=App.ui.screen;
    const result=renderCurrentScreenBeforeNavV149();
    saveWebNavigationV149();
    return result;
  };
  const openProfileItemModalBeforeNavV149=openProfileItemModalV1060;
  openProfileItemModalV1060=function(itemId,meta={}){
    const alreadyOpen=Boolean(document.getElementById('profile-item-modal-v1060'));
    const result=openProfileItemModalBeforeNavV149(itemId,meta);
    if(!alreadyOpen&&!webNavPopV149)history.pushState({grpgInternalV149:true,screen:App.ui.screen,layer:'profile-item'},'',location.href);
    saveWebNavigationV149();
    return result;
  };
  const closeProfileItemModalBeforeNavV149=closeProfileItemModalV1060;
  closeProfileItemModalV1060=function(){
    const hadModal=Boolean(document.getElementById('profile-item-modal-v1060'));
    const result=closeProfileItemModalBeforeNavV149();
    saveWebNavigationV149();
    if(hadModal&&!webNavPopV149&&history.state?.layer==='profile-item')history.back();
    return result;
  };
  window.addEventListener('popstate',event=>{
    webNavPopV149=true;
    if(document.getElementById('profile-item-modal-v1060'))closeProfileItemModalBeforeNavV149();
    const target=event.state?.grpgInternalV149&&WEB_SCREENS_V149.has(event.state.screen)?event.state.screen:null;
    if(target&&target!==App.ui.screen){App.ui.screen=target;renderCurrentScreen();}
    saveWebNavigationV149();
    queueMicrotask(()=>{webNavPopV149=false;});
  });
  window.addEventListener('scroll',()=>{clearTimeout(webNavScrollTimerV149);webNavScrollTimerV149=setTimeout(saveWebNavigationV149,120);},{passive:true});
  window.addEventListener('pagehide',saveWebNavigationV149);
  window.addEventListener('beforeunload',saveWebNavigationV149);

  function scheduleStartupContext() {
    const session = App.session;
    setTimeout(() => {
      if (App.session === session) loadStartupContext().catch(error => console.warn('startup context failed', error));
    }, 0);
  }

  async function loadStartupContext() {
    const config = App.config;
    const session = App.session;
    const chatAtStart = App.data.chatRows;
    const combatAtStart = App.data.combatRuntime;
    const stillCurrent = () => App.config === config && App.session === session;
    await Promise.allSettled([
      apiPullChat(config, null).then(rows => {
        if (!stillCurrent() || App.data.chatRows !== chatAtStart) return;
        App.data.chatRows = rows.map(normalizeChatRow).filter(row => row?.message_id);
        App.ui.lastChatStamp = maxUpdatedAt(App.data.chatRows) || App.ui.lastChatStamp;
        renderAffectedScreens({ chat: true });
      }),
      apiPullCombatRuntime(config).then(runtime => {
        if (!stillCurrent() || App.data.combatRuntime !== combatAtStart) return;
        applyCombatSnapshot(runtime);
        App.ui.lastCombatStamp = runtime?.updated_at || runtime?.client_updated_at || App.ui.lastCombatStamp;
        renderAffectedScreens({ combat: true });
      })
    ]);
    if (stillCurrent() && !RUNTIME.cloudOnly) await saveCache();
  }

  async function init() {
    await retireRemovedWebNotificationsV1092();
    bindGlobalEvents();
    await loadLocalState();
    syncRememberControls();

    const hasCached = RUNTIME.cloudOnly ? false : await bootFromCacheIfNeeded();
    if (!App.config) App.config = normalizeConfig({ url: DEFAULTS.url, campaignId: 'main', deviceLabel: 'web-player' });
    if (hasConfig()) {
      try {
        const [snapshot, players] = await Promise.all([apiPullSnapshot(App.config, true), apiPullPlayers(App.config)]);
        if (!snapshot) throw new Error('В облаке нет кампании с таким CAMPAIGN_ID');
        App.cache.snapshot = snapshot;
        compileData(snapshot, players, App.data.chatRows, App.data.combatRuntime);
      } catch (error) {
        if (!hasCached) {
          openBoot('login');
          renderLogin();
          const status = $('#login-status');
          if (status) status.textContent = `Не удалось получить список персонажей: ${error.message}`;
          return;
        }
        notify(`Загружен локальный кеш. Облако сейчас недоступно: ${error.message}`, 'warn');
      }
      renderLogin();
      if (App.session?.userId && App.data.players.has(App.session.userId) && sessionCampaignAllowedV1049() && await validateSessionV212()) {
        applyEraThemeV1049(campaignV1049(selectedCampaignV1049()));
        openBoot('app');
        restoreWebNavigationV149();
        renderCurrentScreen();
        startRealtimeSync();
        scheduleStartupContext();
      } else {
        if (App.session?.userId && String(App.session.role || '').toLowerCase() !== 'guest') { App.session = null; await storageRemove(KEYS.session); }
        openBoot('login');

      }
      return;
    }
    openBoot('login');
    renderLogin();
    const status = $('#login-status');
    if (status) status.textContent = 'Выберите персонажа и введите его пароль.';
  }

  window.GRPGInventoryMenuV142?.bind({
    selector:'#screen-profile [data-web-inventory-drag-v1067]',
    current:currentPlayer,item:itemWebV1067,normalize:normalizeInventoryPlayerWebV1067,
    layout:buildInventoryLayoutWebV1067,accepts:slotAcceptsWebV1067,
    commit:(mutator,notice)=>commitPlayerMutation(mutator,notice),thumb:item=>renderEntityThumb(item,'hero'),related:item=>renderRelatedSectionWebV1100('article',item.relatedArticleIds,'Связанные статьи'),aberrationOverrides:aberrationOverridesWeb264
  });
  window.GRPGGamePlanningBridgeV316 = {
    root:()=>App.ui.boot==='app'&&App.ui.screen==='tasks'?document.getElementById('screen-tasks'):null,
    identity:()=>App.session?.authTokenV212&&!isGuestSession()?JSON.stringify([App.config.url,App.config.campaignId,logicalCampaignIdV1062(),App.session.userId]):'',
    campaign:logicalCampaignIdV1062,
    players:()=>Array.from(App.data.players.values()).map(p=>({id:p.id,name:p.displayName||p.name||p.id})),
    call:(route,data,query,options={})=>pbFetch(App.config,'/api/grpgi/auth-v212/planning-v316/'+route,{signal:options.signal,method:data?'POST':'GET',...(data?{json:data}:{}),query:{...query,logicalCampaign:logicalCampaignIdV1062()},headers:{'X-GRPGI-Session':App.session?.authTokenV212||''}}),
    openTask:openTaskReader,
    showTasks:()=>{App.ui.screen='tasks';renderCurrentScreen();}
  };
  window.GRPGNotificationBridgeV315 = {
    identity:()=>App.session?.authTokenV212&&!isGuestSession()?JSON.stringify([App.config.url,logicalCampaignIdV1062(),App.session.userId]):'',
    view:()=>{const t=App.ui.screen==='chat'&&App.ui.chatMasterOpenV1068?buildThreads().find(t=>t.key===App.ui.selectedThreadKey):null;return {screen:App.ui.screen,sessionId:App.ui.screen==='tasks'?document.querySelector('.game-planning-v316 [data-session]')?.value:undefined,kind:t?.type,target:t?.entity?.id};},
    account:()=>({player:App.session?.userId,campaign:logicalCampaignIdV1062()}),
    matches:p=>p.player===App.session?.userId&&p.campaign===logicalCampaignIdV1062(),
    call:(route,data)=>pbFetch(App.config,'/api/grpgi/auth-v212/galagram-v315/'+route,{method:data?'POST':'GET',...(data?{json:data}:{}),headers:{'X-GRPGI-Session':App.session?.authTokenV212||''},query:{logicalCampaign:logicalCampaignIdV1062()}}),
    changed:()=>{if(App.ui.screen==='news')window.GRPGNewsWebV159?.show();updateChatUnreadIndicatorsV1065();},
    open:p=>{
      if(p.type==='session'){window.GRPGGamePlanningWebV316?.openSession(p.sessionId);return;}
      if(p.type==='task'){App.ui.screen='tasks';renderCurrentScreen();requestAnimationFrame(()=>openTaskReader(String(p.taskId||p.key?.replace(/^task:/,'')||'')));return;}
      if(p.type==='test'){App.ui.screen='profile';renderCurrentScreen();return;}
      if(p.type==='news'){App.ui.screen='news';renderCurrentScreen();requestAnimationFrame(()=>document.querySelector('[data-news-key="'+CSS.escape(p.key)+'"]')?.scrollIntoView({block:'center'}));return;}
      const thread=buildThreads().find(t=>p.kind==='campaign'?t.type==='campaign':p.kind==='direct'?t.type==='direct'&&t.otherId===(p.otherId||p.senderId):p.kind==='npc'&&t.type==='npc'&&(t.key===p.threadKey||t.npcId===p.npcId));
      if(!thread){notify('Переписка недоступна текущему персонажу','warn');return;}
      App.ui.screen='chat';App.ui.selectedThreadKey=thread.key;renderCurrentScreen();requestAnimationFrame(()=>openWebChatMasterV1068(thread.key));
    }
  };
  window.GRPGNewsBridgeV159 = {
    dateLabel:formatDate,
    onRead:markNewsReadV314,
    isUnread:p=>p.ownerId!==App.session?.userId&&!newsReadIdsV314().has(p.feedKey),
    root:()=>document.getElementById('screen-news'),current:currentPlayer,campaign:()=>String(App.session?.campaignId||App.config?.campaignId||'main'),
    world:()=>App.data.newsList||[],players:()=>Array.from(App.data.players.values()),visible:p=>visibleForPlayer(p,currentPlayer()?.id),npc:id=>App.data.npcs.get(id),rich:s=>normalizeRichHtml(s),
    date:()=>App.data.campaigns.get(App.session?.campaignId||App.config?.campaignId)?.marketDate||new Date().toISOString(),notify:s=>notify(s,'err'),
    commit:async(mutator,notice,id)=>{if(currentPlayer()?.id!==id)throw Error('Персонаж изменился');await commitPlayerMutation(mutator,notice);},
    upload:async(file,id,index)=>{
      const config={...App.config},collection=pbCollection(config,'assets'),assetPath=`${config.campaignId}/news/${id}/${index}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
      const find=()=>pbFetch(config,`/api/collections/${encodeURIComponent(collection)}/records`,{query:{filter:pbAnd(pbEq('campaignId',config.campaignId),pbEq('assetPath',assetPath)),perPage:1}}).then(r=>r.items?.[0]);
      let record=await find();if(!record){const form=new FormData();Object.entries({campaignId:config.campaignId,section:'news',entityId:id,assetPath,clientUpdatedAt:new Date().toISOString()}).forEach(([k,v])=>form.append(k,v));form.append('file',file);
        try{record=await pbFetch(config,`/api/collections/${encodeURIComponent(collection)}/records`,{method:'POST',body:form});}catch(err){record=await find().catch(()=>null);if(!record)throw err;}
      }
      const filename=Array.isArray(record.file)?record.file[0]:record.file;if(!filename)throw Error('Облако не вернуло изображение');return `${pbBaseUrl(config)}/api/files/${encodeURIComponent(collection)}/${encodeURIComponent(record.id)}/${encodeURIComponent(filename)}`;
    }
  };
  window.GRPGHubBridgeV153 = {
    playerById: id => App.data.players.get(id),
    hubRequest: async (route, data) => {
      const player = currentPlayer();
      const campaignId = App.config.campaignId;
      const request = async () => {
        if (currentPlayer()?.id !== player?.id || App.config.campaignId !== campaignId) throw Error('Кампания или персонаж изменились');
        const result = await pbFetch(App.config, '/api/grpgi/auth-v212/hub-v221/' + route, {method:'POST',json:data});
        if (result.player && currentPlayer()?.id === player?.id && App.config.campaignId === campaignId) {
          const row = normalizePlayerRow({playerId:player.id,campaignId,playerJson:result.player,version:result.playerVersion,
            updatedAt:result.playerUpdatedAt,clientUpdatedAt:result.playerClientUpdatedAt,updatedBy:'hub-storage'});
          const current = App.data.playerRows.get(player.id);
          if (!current || Number(row.version) >= Number(current.version)) App.data.playerRows.set(player.id, row);
          App.data.players = buildPlayerMap(App.cache.snapshot, Array.from(App.data.playerRows.values()));
          await saveCache();
        }
        return result;
      };
      return route === 'storage' ? playerWritesV135.run(player?.id, request) : request();
    },
    itemThumb: item => renderEntityThumb(item),
    inventoryLayout: (player, options) => buildInventoryLayoutWebV1067(player, options),
    currentPlayer,
    currentPlanet,
    canAdd: (p,id,n) => canAddInventoryItemWebV1067(p,id,n),
    planets: () => Array.from(App.data.planets.values()),
    item: id => App.data.items.get(String(id || '')) || null,
    npc: id => App.data.npcs.get(String(id || '')) || null,
    article: id => App.data.articles.get(String(id || '')) || null,
    commit: (mutator, notice = 'Состояние хаба сохранено') => commitPlayerMutation(mutator, notice, { rerender: false }),
    openArticle: id => openArticleById(String(id || ''), { directAccess: true }),
    openHub: () => { App.ui.screen = 'hub-v153'; renderCurrentScreen(); },
    openMarket: () => { marketTabWebV1073='goods';App.ui.screen='market';renderCurrentScreen(); },
    openStocks: () => notify('Биржа отключена','err'),
    notify,
    esc,
    deep,
    app: App
  };
  const storyFieldsV210 = [
    ['lore', 'История персонажа'], ['personalityTrait', 'Черта характера'],
    ['ideal', 'Идеал'], ['weakness', 'Слабость']
  ];
  let storyEditorV210 = null;

  function renderProfileStoryV210(host, player) {
    const tail = host?.querySelector(':scope > .character-sheet-story-v142');
    if (!tail || !player?.id) return;
    if (storyEditorV210?.playerId !== player.id) storyEditorV210 = null;
    const editor = storyEditorV210;
    const panel = document.createElement('section');
    panel.className = 'panel profile-story-v210';
    const open = App.ui.storyPlayerV210 === player.id;
    panel.innerHTML = `<div role="tablist" aria-label="История и личность"><button class="secondary" type="button" role="tab" aria-selected="${open}" aria-controls="profile-story-content-v210" data-story-toggle>История и личность</button></div>
      <div id="profile-story-content-v210" role="tabpanel" ${open ? '' : 'hidden'}>
      ${editor ? `<form data-story-form>
        ${storyFieldsV210.map(([key, label]) => `<label class="field"><span>${label}</span><textarea class="input area" name="${key}" ${key === 'lore' ? '' : 'maxlength="3000"'} ${editor.saving ? 'disabled' : ''}>${esc(editor.values[key])}</textarea></label>`).join('')}
        <div class="small-note">История поддерживает HTML-разметку.</div>
        <div class="pill-row"><button class="primary" type="submit" ${editor.saving ? 'disabled' : ''}>${editor.saving ? 'Сохранение…' : 'Сохранить'}</button><button class="secondary" type="button" data-story-cancel ${editor.saving ? 'disabled' : ''}>Отмена</button></div>
        <p role="status">${esc(editor.error || '')}</p></form>` :
        `<div class="section-head"><h3>История и личность</h3>${!isGuestSession() && String(player.role).toLowerCase() !== 'gm' ? '<button class="secondary" type="button" data-story-edit>Редактировать</button>' : ''}</div>
        <div class="article-body">${normalizeProfileLoreHtmlV1103(player.lore || 'История персонажа пока не заполнена.')}</div>
        <div class="personality-profile-grid-v1066">${storyFieldsV210.slice(1).map(([key, label]) => `<div class="info-card"><div class="k">${label}</div><div class="v" style="white-space:pre-wrap">${esc(player[key] || 'Не указано')}</div></div>`).join('')}</div>`}
      </div>`;
    // Related articles and private notes retain their existing presentation.
    const lore = tail.querySelector('.profile-lore-rich-v1103');
    const notes = lore?.querySelector('.profile-notes-v1103');
    if (notes) tail.append(notes);
    lore?.remove();
    for (const heading of tail.querySelectorAll('.section-head')) {
      if (heading.querySelector('.section-title')?.textContent.trim() === 'Личность') {
        heading.nextElementSibling?.remove();
        heading.remove();
      }
    }
    tail.prepend(panel);
    panel.querySelector('[data-story-toggle]').onclick = () => {
      if (editor?.saving) return;
      App.ui.storyPlayerV210 = open ? '' : player.id;
      renderProfile();
    };
    panel.querySelector('[data-story-edit]')?.addEventListener('click', () => {
      if (isGuestSession() || currentPlayer()?.id !== player.id) return;
      storyEditorV210 = {playerId: player.id, values: Object.fromEntries(storyFieldsV210.map(([key]) => [key, String(player[key] || '')]))};
      renderProfile();
    });
    panel.querySelector('[data-story-cancel]')?.addEventListener('click', () => {
      storyEditorV210 = null;
      renderProfile();
    });
    panel.querySelector('[data-story-form]')?.addEventListener('input', event => {
      if (storyFieldsV210.some(([key]) => key === event.target.name)) editor.values[event.target.name] = event.target.value;
    });
    panel.querySelector('[data-story-form]')?.addEventListener('submit', async event => {
      event.preventDefault();
      if (editor.saving || isGuestSession() || currentPlayer()?.id !== editor.playerId) return;
      const changes = Object.fromEntries(storyFieldsV210.map(([key]) => [key, editor.values[key].trim()]));
      editor.saving = true;
      editor.error = '';
      renderProfile();
      try {
        await commitPlayerMutation(next => {
          if (next.id !== editor.playerId) throw new Error('Профиль изменился. Откройте редактор заново.');
          Object.assign(next, changes);
        }, 'История и личность сохранены', {rerender: false});
        if (storyEditorV210 === editor) storyEditorV210 = null;
      } catch (error) {
        editor.error = error.message || 'Не удалось сохранить профиль';
      } finally {
        editor.saving = false;
        if (App.ui.screen === 'profile') renderProfile();
      }
    });
  }

  const renderProfileBeforeSheetV142 = renderProfile;
  renderProfile = function() {
    const host=$('#screen-profile'),previous=window.GRPGProfileSheetV142?.captureInventory(host),scroll=document.scrollingElement?.scrollTop || 0;
    const result = renderProfileBeforeSheetV142();
    if (App.ui.profileTab !== 'skills') window.GRPGProfileSheetV142?.layoutWeb($('#screen-profile'), normalizeInventoryPlayerWebV1067(currentPlayer() || {}));
    if (App.ui.profileTab !== 'skills') renderProfileStoryV210(host, currentPlayer());
    window.GRPGProfileSheetV142?.restoreInventory(host,previous);
    if(previous && document.scrollingElement)document.scrollingElement.scrollTop=scroll;
    return result;
  };

  function applyGrants178(raw) { return window.GRPGCharacterGrantsV178?.apply(raw, grantWorld178()) || raw; }
  function grantWorld178() {
    return {skills:{SKILLS:Object.fromEntries(App.data.skills)},equipment:{EQUIPMENT:Object.fromEntries(App.data.items)},socialOrigins:{SOCIAL_ORIGINS:Object.fromEntries(App.data.socialOrigins || [])},geographicOrigins:{GEOGRAPHIC_ORIGINS:Object.fromEntries(App.data.geographicOrigins || [])}};
  }
  const normalizeBeforeGrants178 = normalizePlayerWeb120;
  normalizePlayerWeb120 = raw => normalizeBeforeGrants178(applyGrants178(raw));
  const compileBeforeGrants178 = compileData;
  compileData = function(...args) {
    const result = compileBeforeGrants178(...args);
    for(const [id,s] of App.data.skills) if(s.originOnly178) App.data.skills.delete(id);
    for(const s of (window.GRPGCharacterGrantsV178?.definitions(grantWorld178()) || [])) App.data.skills.set(s.id,normalizeSkillWeb120(s));
    for(const [id,p] of App.data.players) App.data.players.set(id,normalizePlayerWeb120(p));
    return result;
  };

  window.GRPGRegistrationLoadoutV179?.install({
    formSelector:'#register-form-v1052',selection:creationSelectionWebV1066,world:grantWorld178,
    normalize:p=>normalizePlayerWeb120(p),layout:p=>buildInventoryLayoutWebV1067(p),
    item:id=>App.data.items.get(id)||null,thumb:item=>renderEntityThumb(item)
  });
  document.addEventListener('grpg-edit-restored-v183', () => {
    document.querySelectorAll('.stock-orders-v148').forEach(panel => {
      const type=panel.querySelector('[data-web-stock-order-type-v148]');
      if(type)panel.dataset.orderType=type.value;
    });
  });
  function focusScopeV183() {
    return JSON.stringify([App.ui.boot,App.session?.userId,App.ui.screen,App.ui.profileTab,App.ui.selectedThreadKey,stockSelectionWebV1074?.itemId,App.ui.selectedCampaignId]);
  }
  const keepFocusV183 = fn => function(...args) {
    return window.GRPGFocusKeeperV183 ? window.GRPGFocusKeeperV183.run(() => fn.apply(this,args),focusScopeV183) : fn.apply(this,args);
  };
  renderCurrentScreen=keepFocusV183(renderCurrentScreen);
  renderLogin=keepFocusV183(renderLogin);
  renderArchive=keepFocusV183(renderArchive);
  renderMarket=keepFocusV183(renderMarket);
  patchStockExchangeWebV149=keepFocusV183(patchStockExchangeWebV149);
  renderChat=keepFocusV183(renderChat);
  renderProfile=keepFocusV183(renderProfile);
  renderWebChatMasterV1068=keepFocusV183(renderWebChatMasterV1068);

  async function authenticatePlayerV212(playerId, password) {
    if (String(App.data.players.get(playerId)?.role || '') === 'guest') return {token:''};
    return pbFetch(App.config, '/api/grpgi/auth-v212/login', {method:'POST',json:{campaignId:App.config.campaignId,playerId,password}});
  }
  async function validateSessionV212() {
    if (isGuestSession()) return true;
    if (!App.session?.authTokenV212) return false;
    try {
      const actor = await pbFetch(App.config, '/api/grpgi/auth-v212/session');
      return actor.playerId === App.session.userId && actor.campaignId === App.config.campaignId;
    } catch { return false; }
  }
  window.GRPGPlayerAuthV212.install({
    input:'login-pass', selected:()=>document.getElementById('login-player')?.value || '',
    campaign:()=>App.config.campaignId, profile:()=>document.getElementById('screen-profile'),
    dm:()=>!isGuestSession() && String(currentPlayer()?.role || '') === 'gm',
    name:id=>App.data.players.get(id)?.displayName || id,
    call:(path,data,query)=>pbFetch(App.config,path,{method:data?'POST':'GET',...(data?{json:data}:{}),query})
  });
  const renderAuthLoginV212 = renderLogin, renderAuthProfileV212 = renderProfile;
  renderLogin = function(...args) {const result=renderAuthLoginV212(...args);window.GRPGPlayerAuthV212.attach();return result;};
  renderProfile = function(...args) {const result=renderAuthProfileV212(...args);window.GRPGPlayerAuthV212.attach();return result;};

  init().catch(error => {
    openBoot('login');
    renderLogin();
    const status = $('#login-status');
    if (status) status.textContent = error.message;
    notify(`Ошибка запуска: ${error.message}`, 'err');
  });
})();
