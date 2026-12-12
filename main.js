let playerSessionV212 = '';
let playerIdentityV303 = '';
const {clean: stripPlayerCredentialsV212} = require('./renderer/player-credentials-v212.js');
const { app, BrowserWindow, ipcMain, screen, shell, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const WorldSyncV301 = require('./renderer/world-sync-v301.js');
function pendingSyncFileV303(key) {
  return path.join(app.getPath('userData'), 'sync-pending-v303', crypto.createHash('sha256').update(key).digest('hex') + '.json');
}
const worldSyncClientV301 = WorldSyncV301.createClient({
  backgroundWrites: true,
  onPendingSettled(key) {
    const [, campaignId, owner] = JSON.parse(key);
    if (owner === playerIdentityV303) broadcastWorldSnapshotRealtimeEvent({ eventType: 'PENDING_SETTLED', remote: { campaignId, updatedAt: new Date().toISOString() } });
  },
  async loadPending(key) {
    try { return JSON.parse(await fs.promises.readFile(pendingSyncFileV303(key), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  },
  async savePending(key, value) {
    const file = pendingSyncFileV303(key);
    if (value) { await fs.promises.mkdir(path.dirname(file), { recursive: true }); await writeJsonAtomic(file, value); }
    else { try { await fs.promises.unlink(file); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
  }
});
const http = require('http');
const https = require('https');
const { pathToFileURL, fileURLToPath } = require('url');

const DESKTOP_UPDATE_FEED_URL = 'https://app.grpg-sync.ru/downloads';
const DESKTOP_LATEST_INSTALLER_URL = `${DESKTOP_UPDATE_FEED_URL}/GRPGI-Setup-latest.exe`;
const DESKTOP_RELEASE_METADATA_URL = `${DESKTOP_UPDATE_FEED_URL}/release.json`;

async function resolveDesktopInstallerUrl() {
  const fallbackVersion = encodeURIComponent(String(updaterLatestStatus?.version || app.getVersion() || Date.now()));
  const fallback = `${DESKTOP_LATEST_INSTALLER_URL}?v=${fallbackVersion}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(`${DESKTOP_RELEASE_METADATA_URL}?v=${Date.now()}`, {
      method: 'GET',
      signal: controller.signal,
      headers: { accept: 'application/json', 'cache-control': 'no-cache' }
    });
    if (!response.ok) return fallback;
    const payload = await response.json();
    const candidate = new URL(String(payload?.installerUrl || ''), DESKTOP_UPDATE_FEED_URL);
    const feed = new URL(DESKTOP_UPDATE_FEED_URL);
    if (candidate.origin !== feed.origin || !candidate.pathname.startsWith(`${feed.pathname}/`) || !candidate.pathname.toLowerCase().endsWith('.exe')) {
      return fallback;
    }
    candidate.searchParams.set('v', String(payload?.version || fallbackVersion));
    return candidate.toString();
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

let autoUpdater = null;
let updaterLoadError = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (error) {
  updaterLoadError = error;
}

const WORLD_FILE_NAMES = ['players','systems','planets','npcs','equipment','flora','fauna','articles','news','tasks','organizations','factions','skills','campaigns','campaignStudio','socialOrigins','geographicOrigins','combatScenes','ui','regionMaps','ships','missiles','radars'];
const DEFAULT_SYNC_TABLE = 'campaign_snapshots';
const DEFAULT_CHAT_TABLE = 'campaign_messages';
const DEFAULT_PLAYER_TABLE = 'campaign_players';
const DEFAULT_COMBAT_RUNTIME_TABLE = 'campaign_combat_runtime';
const DEFAULT_POCKETBASE_USERS_COLLECTION = 'app_users';
const DEFAULT_POCKETBASE_ASSETS_COLLECTION = 'campaign_assets';
const LOCKED_POCKETBASE_URL = 'https://sync.grpg-sync.ru';
const LOCKED_CAMPAIGN_ID = 'main';

// A snapshot write is allowed only after this exact app process has downloaded
// and applied the current cloud revision. These tokens intentionally live only
// in memory: an installer update or app restart cannot reuse stale local state
// as authority to overwrite the campaign.
const syncBaselineGuards = new Map();

function syncConfigIdentity(config = {}) {
  return [
    'pocketbase',
    String(config.url || '').trim().replace(/\/+$/, ''),
    String(config.campaignId || '').trim(),
    String(config.tableName || '').trim()
  ].join('|');
}

function createSyncBaselineGuard(config = {}, revision = 0) {
  const token = crypto.randomBytes(32).toString('hex');
  syncBaselineGuards.clear();
  syncBaselineGuards.set(token, {
    identity: syncConfigIdentity(config),
    revision: Number(revision || 0),
    createdAt: Date.now()
  });
  return token;
}

function invalidateSyncBaselineGuards(reason = 'unspecified') {
  if (syncBaselineGuards.size) debugLog('SYNC_BASELINE_INVALIDATED', { reason });
  syncBaselineGuards.clear();
}

function validateSyncBaselineGuard(config = {}, token = '', baseRevision = 0) {
  const normalizedToken = String(token || '').trim();
  const guard = normalizedToken ? syncBaselineGuards.get(normalizedToken) : null;
  if (!guard || guard.identity !== syncConfigIdentity(config)) {
    return {
      ok: false,
      status: 'baseline-required',
      message: 'Запись в облако заблокирована: сначала нужно полностью получить текущую кампанию из облака'
    };
  }
  if (Number(baseRevision || 0) !== Number(guard.revision || 0)) {
    return {
      ok: false,
      status: 'baseline-stale',
      message: 'Запись в облако заблокирована: локальная базовая ревизия устарела'
    };
  }
  return { ok: true, token: normalizedToken, guard };
}

function cloudSnapshotBackupsDir() {
  return path.join(app.getPath('userData'), 'cloud-snapshot-backups');
}

async function backupRemoteSnapshotBeforeGmWrite(config = {}, remote = {}, reason = 'gm-write') {
  const backupDir = cloudSnapshotBackupsDir();
  await fs.promises.mkdir(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const campaign = String(config.campaignId || 'campaign').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 80) || 'campaign';
  const revision = Number(remote?.revision || 0);
  const fileName = `${campaign}-r${revision}-${stamp}.json`;
  const file = path.join(backupDir, fileName);
  await fs.promises.writeFile(file, JSON.stringify({
    savedAt: new Date().toISOString(),
    reason: String(reason || 'gm-write'),
    campaignId: String(config.campaignId || ''),
    revision,
    remote
  }, null, 2), 'utf8');

  const entries = (await fs.promises.readdir(backupDir, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.startsWith(`${campaign}-r`) && entry.name.endsWith('.json'))
    .map(entry => entry.name)
    .sort()
    .reverse();
  for (const obsolete of entries.slice(20)) {
    try { await fs.promises.unlink(path.join(backupDir, obsolete)); } catch {}
  }
  return file;
}

function debugLog(label, payload) {
  const stamp = new Date().toISOString();
  try {
    console.log(`[${stamp}] ${label}`, payload ?? '');
  } catch {
    console.log(`[${stamp}] ${label}`);
  }
}

function stateFilePath() {
  return path.join(app.getPath('userData'), 'galactic-state.json');
}

function stateBackupFilePath() {
  return path.join(app.getPath('userData'), 'galactic-state.latest.json');
}

function syncConfigFilePath() {
  return path.join(app.getPath('userData'), 'galactic-sync-config.json');
}

function readMarkersFilePath() {
  return path.join(app.getPath('userData'), 'galactic-read-markers.json');
}

function defaultWorldDataDir() {
  return path.join(__dirname, 'renderer', 'data');
}

function writableWorldDataDir() {
  return path.join(app.getPath('userData'), 'world-data');
}

function writableWorldAssetsDir() {
  return path.join(writableWorldDataDir(), 'assets');
}

function combatLocalMediaRoot() {
  return path.join(app.getPath('userData'), 'scene-editor-media');
}

function writableWorldAudioDir() {
  // Local combat audio must remain writable in both dev and packaged/asar builds.
  return path.join(combatLocalMediaRoot(), 'audio');
}

function combatLocalAssetsDir() {
  return path.join(combatLocalMediaRoot(), 'assets');
}


function backupExportDirName() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `campaign-backup-${stamp}`;
}

async function copyPathIfExists(source, target) {
  try {
    await fs.promises.access(source);
  } catch {
    return false;
  }
  const stat = await fs.promises.stat(source);
  if (stat.isDirectory()) {
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    if (fs.promises.cp) {
      await fs.promises.cp(source, target, { recursive: true, force: true });
    } else {
      await fs.promises.mkdir(target, { recursive: true });
      for (const name of await fs.promises.readdir(source)) {
        await copyPathIfExists(path.join(source, name), path.join(target, name));
      }
    }
    return true;
  }
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.copyFile(source, target);
  return true;
}

// These portable files are derived from the canonical equipment.TRADE_CATALOG.
// Keeping one storage source preserves existing snapshots and older clients.
const TRADE_JSON_SECTIONS_V175={tradeTags:['tags','TRADE_TAGS'],assortmentTemplates:['templates','ASSORTMENT_TEMPLATES']};
async function writeTradeJsonFilesV175(dataDir,equipment={}) {
  for(const [section,[key,mapKey]] of Object.entries(TRADE_JSON_SECTIONS_V175)) {
    await writeJsonAtomic(path.join(dataDir,`${section}.json`),{[mapKey]:equipment?.TRADE_CATALOG?.[key]||{}});
  }
}

async function exportCampaignBackup() {
  const result = await dialog.showOpenDialog({
    title: 'Выберите папку для резервной копии',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths?.[0]) {
    return { ok: false, cancelled: true, message: 'BACKUP_CANCELLED' };
  }
  const targetRoot = result.filePaths[0];
  const backupDir = path.join(targetRoot, backupExportDirName());
  await fs.promises.mkdir(backupDir, { recursive: true });

  // Materialize portable trade sections even for campaigns saved before v175.
  await readWorldData();
  const copied = [];
  if (await copyPathIfExists(writableWorldDataDir(), path.join(backupDir, 'world-data'))) copied.push('world-data');
  if (await copyPathIfExists(stateFilePath(), path.join(backupDir, path.basename(stateFilePath())))) copied.push('state');
  if (await copyPathIfExists(syncConfigFilePath(), path.join(backupDir, path.basename(syncConfigFilePath())))) copied.push('sync-config');
  if (await copyPathIfExists(readMarkersFilePath(), path.join(backupDir, path.basename(readMarkersFilePath())))) copied.push('read-markers');

  async function cleanBackupJson(directory) {
    for (const entry of await fs.promises.readdir(directory, {withFileTypes:true})) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await cleanBackupJson(target);
      else if (entry.name.endsWith('.json')) {
        const data = JSON.parse(await fs.promises.readFile(target, 'utf8'));
        await writeJsonAtomic(target, stripPlayerCredentialsV212(data));
      }
    }
  }
  const copiedWorld = path.join(backupDir, 'world-data');
  if (fs.existsSync(copiedWorld)) await cleanBackupJson(copiedWorld);
  const copiedState = path.join(backupDir, path.basename(stateFilePath()));
  if (fs.existsSync(copiedState)) await writeJsonAtomic(copiedState, stripPlayerCredentialsV212(JSON.parse(await fs.promises.readFile(copiedState, 'utf8'))));

  const manifest = {
    createdAt: new Date().toISOString(),
    appVersion: app.getVersion(),
    source: {
      userData: app.getPath('userData'),
      worldDataDir: writableWorldDataDir(),
      stateFile: stateFilePath(),
      syncConfigFile: syncConfigFilePath(),
      readMarkersFile: readMarkersFilePath()
    },
    copied
  };
  await fs.promises.writeFile(path.join(backupDir, 'backup-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return { ok: true, backupDir, copied };
}

function worldBackupsDir() {
  return path.join(writableWorldDataDir(), 'backups');
}

function latestWorldSectionBackupPath(sectionName) {
  return path.join(worldBackupsDir(), `${sectionName}.latest.json`);
}

async function readJsonIfExists(file) {
  try {
    const raw = await fs.promises.readFile(file, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getWorldSectionItemCount(sectionName, payload) {
  if (!payload || typeof payload !== 'object') return 0;
  if (sectionName === 'players') return payload.PLAYER_TEMPLATES && typeof payload.PLAYER_TEMPLATES === 'object' ? Object.keys(payload.PLAYER_TEMPLATES).length : 0;
  if (sectionName === 'systems') return Array.isArray(payload.SYSTEMS) ? payload.SYSTEMS.length : 0;
  if (sectionName === 'planets') return payload.PLANETS && typeof payload.PLANETS === 'object' ? Object.keys(payload.PLANETS).length : 0;
  if (sectionName === 'npcs') return payload.NPCS && typeof payload.NPCS === 'object' ? Object.keys(payload.NPCS).length : 0;
  if (sectionName === 'equipment') return payload.EQUIPMENT && typeof payload.EQUIPMENT === 'object' ? Object.keys(payload.EQUIPMENT).length : 0;
  if (sectionName === 'flora') return payload.FLORA && typeof payload.FLORA === 'object' ? Object.keys(payload.FLORA).length : 0;
  if (sectionName === 'fauna') return payload.FAUNA && typeof payload.FAUNA === 'object' ? Object.keys(payload.FAUNA).length : 0;
  if (sectionName === 'articles') return payload.ARTICLES && typeof payload.ARTICLES === 'object' ? Object.keys(payload.ARTICLES).length : 0;
  if (sectionName === 'news') return payload.NEWS && typeof payload.NEWS === 'object' ? Object.keys(payload.NEWS).length : 0;
  if (sectionName === 'tasks') return payload.TASKS && typeof payload.TASKS === 'object' ? Object.keys(payload.TASKS).length : 0;
  if (sectionName === 'organizations') {
    if (payload.ORGANIZATIONS && typeof payload.ORGANIZATIONS === 'object') return Object.keys(payload.ORGANIZATIONS).length;
    return Array.isArray(payload.ORGANIZATION_LIST) ? payload.ORGANIZATION_LIST.length : 0;
  }
  if (sectionName === 'factions') {
    if (payload.FACTIONS && typeof payload.FACTIONS === 'object') return Object.keys(payload.FACTIONS).length;
    return Array.isArray(payload.FACTION_LIST) ? payload.FACTION_LIST.length : 0;
  }
  if (sectionName === 'skills') {
    if (payload.SKILLS && typeof payload.SKILLS === 'object') return Object.keys(payload.SKILLS).length;
    return Array.isArray(payload.SKILL_LIST) ? payload.SKILL_LIST.length : 0;
  }
  if (sectionName === 'campaigns') {
    if (payload.CAMPAIGNS && typeof payload.CAMPAIGNS === 'object') return Object.keys(payload.CAMPAIGNS).length;
    return Array.isArray(payload.CAMPAIGN_LIST) ? payload.CAMPAIGN_LIST.length : 0;
  }
  if (sectionName === 'campaignStudio') {
    return Object.values(payload.campaigns || {}).reduce((total, workspace) => total
      + (Array.isArray(workspace?.knowledge?.nodes) ? workspace.knowledge.nodes.length : 0)
      + (Array.isArray(workspace?.knowledge?.edges) ? workspace.knowledge.edges.length : 0)
      + (Array.isArray(workspace?.plot?.nodes) ? workspace.plot.nodes.length : 0)
      + (Array.isArray(workspace?.plot?.conditions) ? workspace.plot.conditions.length : 0)
      + (Array.isArray(workspace?.plot?.edges) ? workspace.plot.edges.length : 0), 0);
  }
  if (sectionName === 'socialOrigins') {
    if (payload.SOCIAL_ORIGINS && typeof payload.SOCIAL_ORIGINS === 'object') return Object.keys(payload.SOCIAL_ORIGINS).length;
    return Array.isArray(payload.SOCIAL_ORIGIN_LIST) ? payload.SOCIAL_ORIGIN_LIST.length : 0;
  }
  if (sectionName === 'geographicOrigins') {
    if (payload.GEOGRAPHIC_ORIGINS && typeof payload.GEOGRAPHIC_ORIGINS === 'object') return Object.keys(payload.GEOGRAPHIC_ORIGINS).length;
    return Array.isArray(payload.GEOGRAPHIC_ORIGIN_LIST) ? payload.GEOGRAPHIC_ORIGIN_LIST.length : 0;
  }
  if (sectionName === 'regionMaps') {
    if (payload.REGION_MAPS && typeof payload.REGION_MAPS === 'object') return Object.keys(payload.REGION_MAPS).length;
    return Array.isArray(payload.REGION_MAP_LIST) ? payload.REGION_MAP_LIST.length : 0;
  }
  if (sectionName === 'ships') {
    if (payload.SHIPS && typeof payload.SHIPS === 'object') return Object.keys(payload.SHIPS).length;
    return Array.isArray(payload.SHIP_LIST) ? payload.SHIP_LIST.length : 0;
  }
  if (sectionName === 'combatScenes') return payload.COMBAT_SCENES && typeof payload.COMBAT_SCENES === 'object' ? Object.keys(payload.COMBAT_SCENES).length : 0;
  if (sectionName === 'ui') return Array.isArray(payload.galaxyLegend) ? payload.galaxyLegend.length : 0;
  return 0;
}

function isBundledDefaultSystemsPayload(payload) {
  const systems = Array.isArray(payload?.SYSTEMS) ? payload.SYSTEMS : [];
  return systems.length === 1 && String(systems[0]?.id || '') === 'cassilia_binary';
}

function scoreWorldSectionPayload(sectionName, payload, sourceTag = 'unknown') {
  if (!isWorldSectionUsable(sectionName, payload)) return -1;
  let score = getWorldSectionItemCount(sectionName, payload);
  if (sectionName === 'systems' && isBundledDefaultSystemsPayload(payload)) score -= 1000;
  if (sourceTag === 'backup') score += 0.25;
  if (sourceTag === 'current') score += 0.1;
  return score;
}

async function backupWorldSectionFile(sectionName, file) {
  try {
    if (!fs.existsSync(file)) return;
    const raw = JSON.stringify(stripPlayerCredentialsV212(JSON.parse(await fs.promises.readFile(file, 'utf8'))), null, 2);
    const dir = worldBackupsDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const latestFile = latestWorldSectionBackupPath(sectionName);
    await writeTextAtomic(latestFile, raw);
    const stamp = new Date().toISOString().replace(/[.:]/g, '-');
    const historyFile = path.join(dir, `${sectionName}.${stamp}.json`);
    await writeTextAtomic(historyFile, raw);
    const entries = (await fs.promises.readdir(dir))
      .filter(name => name.startsWith(`${sectionName}.`) && name.endsWith('.json') && !name.endsWith('.latest.json'))
      .sort();
    while (entries.length > 12) {
      const oldest = entries.shift();
      if (!oldest) break;
      await fs.promises.rm(path.join(dir, oldest), { force: true });
    }
  } catch (error) {
    debugLog('WORLD_SECTION_BACKUP_FAILED', { section: sectionName, file, message: error?.message || String(error) });
  }
}

function defaultSyncConfig() {
  return {
    enabled: true,
    provider: 'pocketbase',
    serverUrl: '',
    accessToken: '',
    pocketbaseUsersCollection: DEFAULT_POCKETBASE_USERS_COLLECTION,
    pocketbaseAssetsCollection: DEFAULT_POCKETBASE_ASSETS_COLLECTION,
    url: LOCKED_POCKETBASE_URL,
    campaignId: LOCKED_CAMPAIGN_ID,
    deviceLabel: '',
    tableName: DEFAULT_SYNC_TABLE,
    chatTableName: DEFAULT_CHAT_TABLE,
    playerTableName: DEFAULT_PLAYER_TABLE,
    combatRuntimeTableName: DEFAULT_COMBAT_RUNTIME_TABLE,
    pollIntervalMs: 45000,
    connectTimeoutMs: 8000
  };
}

function normalizeSyncConfig(payload = {}) {
  const base = defaultSyncConfig();
  return {
    ...base,
    enabled: true,
    provider: 'pocketbase',
    serverUrl: '',
    accessToken: '',
    pocketbaseUsersCollection: DEFAULT_POCKETBASE_USERS_COLLECTION,
    pocketbaseAssetsCollection: DEFAULT_POCKETBASE_ASSETS_COLLECTION,
    url: LOCKED_POCKETBASE_URL,
    campaignId: LOCKED_CAMPAIGN_ID,
    deviceLabel: String(payload?.deviceLabel || base.deviceLabel).trim(),
    tableName: DEFAULT_SYNC_TABLE,
    chatTableName: DEFAULT_CHAT_TABLE,
    playerTableName: DEFAULT_PLAYER_TABLE,
    combatRuntimeTableName: DEFAULT_COMBAT_RUNTIME_TABLE,
    pollIntervalMs: Math.max(3000, Number(payload?.pollIntervalMs || base.pollIntervalMs || 45000)),
    connectTimeoutMs: Math.max(3000, Number(payload?.connectTimeoutMs || base.connectTimeoutMs || 8000))
  };
}

async function loadSyncConfig() {
  const file = syncConfigFilePath();
  try {
    if (!fs.existsSync(file)) return defaultSyncConfig();
    const raw = await fs.promises.readFile(file, 'utf8');
    return normalizeSyncConfig(JSON.parse(raw));
  } catch (error) {
    debugLog('SYNC_CONFIG_LOAD_FAILED', { message: error.message, stack: error.stack });
    return defaultSyncConfig();
  }
}

async function saveSyncConfig(payload = {}) {
  const file = syncConfigFilePath();
  const config = normalizeSyncConfig(payload);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(file, JSON.stringify(config, null, 2), 'utf8');
  return { ok: true, file, config };
}

function transliterateCyrillic(value = '') {
  const map = {
    'а': 'a','б': 'b','в': 'v','г': 'g','д': 'd','е': 'e','ё': 'e','ж': 'zh','з': 'z','и': 'i','й': 'y',
    'к': 'k','л': 'l','м': 'm','н': 'n','о': 'o','п': 'p','р': 'r','с': 's','т': 't','у': 'u','ф': 'f',
    'х': 'h','ц': 'ts','ч': 'ch','ш': 'sh','щ': 'sch','ъ': '','ы': 'y','ь': '','э': 'e','ю': 'yu','я': 'ya'
  };
  return String(value || '').replace(/[А-Яа-яЁё]/g, char => {
    const lower = char.toLowerCase();
    const converted = map[lower] ?? '';
    if (!converted) return '';
    return char === lower ? converted : converted.charAt(0).toUpperCase() + converted.slice(1);
  });
}

function sanitizeFileStem(value) {
  const ascii = transliterateCyrillic(String(value || 'asset'))
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return ascii
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_') || 'asset';
}

function extensionFromDataUrl(dataUrl) {
  const match = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.exec(String(dataUrl || ''));
  if (!match) return 'png';
  const ext = match[1].toLowerCase();
  if (ext === 'jpeg' || ext === 'jpg') return 'jpg';
  if (ext === 'svg+xml') return 'svg';
  return ext;
}

function extensionFromContentType(contentType = '') {
  const value = String(contentType || '').toLowerCase();
  const audio={'audio/mpeg':'mp3','audio/mp4':'m4a','audio/ogg':'ogg','audio/wav':'wav','audio/x-wav':'wav','audio/webm':'webm'};if(audio[value])return audio[value];
  if (value.includes('png')) return 'png';
  if (value.includes('jpeg') || value.includes('jpg')) return 'jpg';
  if (value.includes('webp')) return 'webp';
  if (value.includes('gif')) return 'gif';
  if (value.includes('svg')) return 'svg';
  return 'png';
}

function contentTypeFromExtension(ext = '') {
  const value = String(ext || '').toLowerCase();
  const audio={mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',wav:'audio/wav',webm:'audio/webm'};if(audio[value])return audio[value];
  if (value === 'png') return 'image/png';
  if (value === 'jpg' || value === 'jpeg') return 'image/jpeg';
  if (value === 'webp') return 'image/webp';
  if (value === 'gif') return 'image/gif';
  if (value === 'svg') return 'image/svg+xml';
  return 'application/octet-stream';
}

function extensionFromPathLike(value = '') {
  const clean = String(value || '').split('?')[0].split('#')[0];
  const ext = path.extname(clean || '').replace(/^\./, '').toLowerCase();
  return ext || 'png';
}

function imageSourceKind(value = '') {
  const raw = String(value || '');
  if (!raw) return 'empty';
  if (raw.startsWith('data:image/')) return 'data-url';
  if (raw.startsWith('file://')) return 'file-url';
  if (/^https?:\/\//i.test(raw)) return 'http-url';
  return 'file-path';
}

function inferImageContentType(source = '') {
  const kind = imageSourceKind(source);
  if (kind === 'data-url') {
    const match = /^data:([^;]+);base64,/i.exec(String(source || ''));
    return match?.[1] || 'application/octet-stream';
  }
  return contentTypeFromExtension(extensionFromPathLike(source));
}

async function imageSourceToBuffer(source = '') {
  const kind = imageSourceKind(source);
  if (kind === 'data-url') {
    const base64 = String(source).split(',')[1] || '';
    return Buffer.from(base64, 'base64');
  }
  if (kind === 'file-url') {
    const file = new URL(String(source));
    return fs.promises.readFile(file);
  }
  if (kind === 'file-path') {
    return fs.promises.readFile(String(source));
  }
  throw new Error('Unsupported image source for buffer conversion');
}

function imageSourceLocalPath(source = '') {
  const kind = imageSourceKind(source);
  if (kind === 'file-url') {
    try { return fileURLToPath(new URL(String(source))); } catch { return ''; }
  }
  if (kind === 'file-path') return path.resolve(String(source));
  return '';
}

async function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function materializeImageSource(source = '', options = {}) {
  const directPath = imageSourceLocalPath(source);
  if (directPath) {
    const stat = await fs.promises.stat(directPath);
    if (!stat.isFile()) throw new Error('Image source is not a file');
    return { filePath: directPath, size: stat.size, cleanup: false };
  }
  if (imageSourceKind(source) !== 'data-url') throw new Error('Unsupported image source');
  const match = /^data:([^;]+);base64,(.*)$/is.exec(String(source));
  if (!match) throw new Error('Invalid image data URL');
  const ext = extensionFromContentType(match[1]);
  const tempDir = path.join(app.getPath('temp'), 'grpgi-image-upload');
  await fs.promises.mkdir(tempDir, { recursive: true });
  const filePath = path.join(tempDir, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`);
  const buffer = Buffer.from(match[2], 'base64');
  await fs.promises.writeFile(filePath, buffer);
  const size = buffer.length;
  return { filePath, size, cleanup: true };
}

function multipartFieldBuffer(boundary, name, value) {
  return Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${String(name).replaceAll('"', '')}"\r\n\r\n${String(value ?? '')}\r\n`, 'utf8');
}

async function pocketbaseStreamMultipart(config = {}, pathname = '/', fields = {}, file = {}) {
  const base = getPocketBaseBaseUrl(config);
  if (!base) throw new Error('POCKETBASE_URL пустой');
  const url = new URL(pathname, `${base}/`);
  const boundary = `----GRPGI${crypto.randomBytes(16).toString('hex')}`;
  const fieldBuffers = Object.entries(fields).map(([name, value]) => multipartFieldBuffer(boundary, name, value));
  const safeName = String(file.fileName || path.basename(file.filePath || 'asset.bin')).replace(/["\r\n]/g, '_');
  const fileHeader = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${file.contentType || 'application/octet-stream'}\r\n\r\n`, 'utf8');
  const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const contentLength = fieldBuffers.reduce((sum, part) => sum + part.length, 0) + fileHeader.length + Number(file.size || 0) + suffix.length;
  const timeoutMs = Math.max(60000, Number(config.uploadTimeoutMs || 10 * 60 * 1000));

  for (let attempt = 0; attempt < 1; attempt += 1) {
    const result = await new Promise((resolve, reject) => {
      const transport = url.protocol === 'http:' ? http : https;
      const req = transport.request(url, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(contentLength)
        }
      }, res => {
        const chunks = [];
        let total = 0;
        res.on('data', chunk => {
          total += chunk.length;
          if (total <= 8 * 1024 * 1024) chunks.push(chunk);
        });
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let payload = {};
          try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = { text: raw }; }
          resolve({ status: Number(res.statusCode || 0), payload });
        });
      });
      req.setTimeout(timeoutMs, () => req.destroy(new Error(`PocketBase upload timeout after ${Math.round(timeoutMs / 1000)}s`)));
      req.on('error', reject);
      for (const part of fieldBuffers) req.write(part);
      req.write(fileHeader);
      const input = fs.createReadStream(file.filePath);
      input.on('error', error => req.destroy(error));
      input.on('end', () => req.end(suffix));
      input.pipe(req, { end: false });
    });
    if (result.status < 200 || result.status >= 300) {
      const detail = result.payload?.data && typeof result.payload.data === 'object' ? ` // ${JSON.stringify(result.payload.data)}` : '';
      throw new Error(`${result.payload?.message || 'PocketBase request failed'}: HTTP ${result.status}${detail}`);
    }
    return result.payload;
  }
  throw new Error('PocketBase upload authorization failed');
}

function buildStorageImagePath(config = {}, options = {}) {
  const campaign = sanitizeFileStem(config.campaignId || 'campaign');
  const section = sanitizeFileStem(options.section || 'misc');
  const entityId = sanitizeFileStem(options.entityId || options.preferredStem || 'asset');
  const stem = sanitizeFileStem(options.preferredStem || options.entityName || entityId || 'asset');
  const ext = sanitizeFileStem(options.ext || 'png') || 'png';
  return `${campaign}/${section}/${entityId}/${Date.now()}_${stem}.${ext}`;
}


async function uploadImageSourceToBackend(config = {}, source = '', options = {}) {
  if (isPocketBaseSyncConfig(config)) return uploadImageSourceToPocketBase(config, source, options);
  if (isSelfhostSyncConfig(config)) return uploadImageSourceToSelfhost(config, source, options);
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function ensureEntityImageOnBackend(config = {}, entity = {}, options = {}) {
  if (!entity || typeof entity !== 'object') return entity;
  const image = String(entity.image || '').trim();
  if (!image) {
    if (String(entity.imageLocal || '').startsWith('data:image/')) entity.imageLocal = null;
    return entity;
  }
  if (imageSourceKind(image) === 'http-url') {
    if (String(entity.imageLocal || '').startsWith('data:image/')) entity.imageLocal = null;
    return entity;
  }
  const localKind = imageSourceKind(image);
  const upload = await uploadImageSourceToBackend(config, image, {
    section: options.section,
    entityId: entity.id || options.entityId,
    entityName: entity.name || entity.displayName || options.entityName,
    preferredStem: options.preferredStem || entity.name || entity.displayName || entity.id || 'asset'
  });
  entity.image = upload.publicUrl || upload.url || image;
  entity.imageStoragePath = upload.storagePath || entity.imageStoragePath || null;
  entity.imageLocal = localKind === 'file-url' || localKind === 'file-path' ? image : null;
  return entity;
}

function normalizeMapListSectionForSync(section = {}, mapKey, listKey, idKeys = ['id', 'name']) {
  const source = section && typeof section === 'object' ? section : {};
  const recordSource = source[mapKey] && typeof source[mapKey] === 'object' ? source[mapKey] : {};
  const listSource = Array.isArray(source[listKey]) ? source[listKey] : [];
  const record = {};

  const addEntry = (entry, fallbackId = '') => {
    if (!entry || typeof entry !== 'object') return;
    let id = String(fallbackId || '').trim();
    for (const key of idKeys) {
      if (id) break;
      id = String(entry[key] || '').trim();
    }
    if (!id) return;
    record[id] = { ...entry, id };
  };

  Object.entries(recordSource).forEach(([id, entry]) => addEntry(entry, id));
  listSource.forEach(entry => {
    let id = '';
    if (entry && typeof entry === 'object') {
      for (const key of idKeys) {
        id = String(entry[key] || '').trim();
        if (id) break;
      }
    }
    if (!id || !record[id]) addEntry(entry);
  });

  return {
    [mapKey]: record,
    [listKey]: Object.values(record).sort((a, b) => {
      const av = String(a.ticker || a.name || a.id || '').toLowerCase();
      const bv = String(b.ticker || b.name || b.id || '').toLowerCase();
      return av.localeCompare(bv, 'ru');
    })
  };
}

function normalizeOrganizationsSectionForSync(section = {}) {
  const source = section && typeof section === 'object' ? section : {};
  const recordSource = source.ORGANIZATIONS && typeof source.ORGANIZATIONS === 'object' ? source.ORGANIZATIONS : {};
  const listSource = Array.isArray(source.ORGANIZATION_LIST) ? source.ORGANIZATION_LIST : [];
  const organizations = {};

  const addOrganization = (entry, fallbackId = '') => {
    if (!entry || typeof entry !== 'object') return;
    const id = String(entry.id || fallbackId || entry.ticker || entry.symbol || entry.name || '').trim();
    if (!id) return;
    organizations[id] = { ...entry, id };
  };

  Object.entries(recordSource).forEach(([id, entry]) => addOrganization(entry, id));
  listSource.forEach(entry => {
    const id = String(entry?.id || entry?.ticker || entry?.symbol || entry?.name || '').trim();
    if (!id || !organizations[id]) addOrganization(entry);
  });

  return {
    ORGANIZATIONS: organizations,
    ORGANIZATION_LIST: Object.values(organizations).sort((a, b) => {
      const av = String(a.ticker || a.name || a.id || '').toLowerCase();
      const bv = String(b.ticker || b.name || b.id || '').toLowerCase();
      return av.localeCompare(bv, 'ru');
    })
  };
}

function normalizeFactionsSectionForSync(section = {}) {
  return normalizeMapListSectionForSync(section, 'FACTIONS', 'FACTION_LIST', ['id', 'name', 'title']);
}

function normalizeSkillsSectionForSync(section = {}) {
  return {...normalizeMapListSectionForSync(section, 'SKILLS', 'SKILL_LIST', ['id', 'name', 'title']),...(section.SKILL_GROUPS?{SKILL_GROUPS:JSON.parse(JSON.stringify(section.SKILL_GROUPS))}:{})};
}

function normalizeCampaignsSectionForSync(section = {}) {
  const campaigns = normalizeMapListSectionForSync(section, 'CAMPAIGNS', 'CAMPAIGN_LIST', ['id', 'name', 'title']);
  for (const key of ['ABERRATION_SETTINGS','ABERRATION_FORGE','RAIDS_V290']) {
    const value=section?.[key];
    if(value&&typeof value==='object'&&!Array.isArray(value))campaigns[key]=value;
  }
  return campaigns;
}

async function normalizeSnapshotImagesForCloud(config = {}, snapshot = {}) {
  // IPC already gives the main process an isolated object. Mutating it avoids a second
  // full JSON copy, which was catastrophic when legacy Base64 images were present.
  const clone = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const playersMap = clone?.world?.players?.PLAYER_TEMPLATES || {};
  for (const player of Object.values(playersMap)) {
    await ensureEntityImageOnBackend(config, player, { section: 'players' });
  }
  const systems = clone?.world?.systems?.SYSTEMS || [];
  for (const system of systems) {
    await ensureEntityImageOnBackend(config, system, { section: 'systems' });
  }
  const planets = clone?.world?.planets?.PLANETS || {};
  for (const planet of Object.values(planets)) {
    await ensureEntityImageOnBackend(config, planet, { section: 'planets' });
  }
  const npcs = clone?.world?.npcs?.NPCS || {};
  for (const npc of Object.values(npcs)) {
    await ensureEntityImageOnBackend(config, npc, { section: 'npcs' });
    for (const emotion of ['neutral','angry','laughing','disgusted']) {
      if (!npc.emotionPortraits?.[emotion]) continue;
      const portrait = {id:npc.id,name:npc.name,image:npc.emotionPortraits[emotion]};
      await ensureEntityImageOnBackend(config, portrait, {section:'npcs',preferredStem:(npc.id||'npc')+'_'+emotion});
      npc.emotionPortraits[emotion] = portrait.image;
    }
  }
  const equipment = clone?.world?.equipment?.EQUIPMENT || {};
  for (const item of Object.values(equipment)) {
    await ensureEntityImageOnBackend(config, item, { section: 'equipment' });
  }
  const flora = clone?.world?.flora?.FLORA || {};
  for (const entry of Object.values(flora)) {
    await ensureEntityImageOnBackend(config, entry, { section: 'flora' });
  }
  const fauna = clone?.world?.fauna?.FAUNA || {};
  for (const entry of Object.values(fauna)) {
    await ensureEntityImageOnBackend(config, entry, { section: 'fauna' });
  }
  const articles = clone?.world?.articles?.ARTICLES || {};
  for (const entry of Object.values(articles)) {
    await ensureEntityImageOnBackend(config, entry, { section: 'articles' });
  }
  const news = clone?.world?.news?.NEWS || {};
  for (const entry of Object.values(news)) {
    await ensureEntityImageOnBackend(config, entry, { section: 'news' });
  }
  const tasks = clone?.world?.tasks?.TASKS || {};
  for (const entry of Object.values(tasks)) {
    await ensureEntityImageOnBackend(config, entry, { section: 'tasks' });
  }
  if (clone?.world?.organizations) {
    clone.world.organizations = normalizeOrganizationsSectionForSync(clone.world.organizations);
    const organizations = clone.world.organizations.ORGANIZATIONS || {};
    for (const entry of Object.values(organizations)) {
      await ensureEntityImageOnBackend(config, entry, { section: 'organizations' });
    }
    clone.world.organizations.ORGANIZATION_LIST = Object.values(organizations).sort((a, b) => {
      const av = String(a.ticker || a.name || a.id || '').toLowerCase();
      const bv = String(b.ticker || b.name || b.id || '').toLowerCase();
      return av.localeCompare(bv, 'ru');
    });
  }
  if (clone?.world?.factions) {
    clone.world.factions = normalizeFactionsSectionForSync(clone.world.factions);
    const factions = clone.world.factions.FACTIONS || {};
    for (const entry of Object.values(factions)) {
      await ensureEntityImageOnBackend(config, entry, { section: 'factions' });
    }
    clone.world.factions.FACTION_LIST = Object.values(factions).sort((a, b) => String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''), 'ru'));
  }
  if (clone?.world?.skills) {
    clone.world.skills = normalizeSkillsSectionForSync(clone.world.skills);
    const skills = clone.world.skills.SKILLS || {};
    for (const entry of Object.values(skills)) {
      await ensureEntityImageOnBackend(config, entry, { section: 'skills' });
    }
    clone.world.skills.SKILL_LIST = Object.values(skills).sort((a, b) => String(a.category || '').localeCompare(String(b.category || ''), 'ru') || String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''), 'ru'));
  }
  if (clone?.world?.campaigns) {
    clone.world.campaigns = normalizeCampaignsSectionForSync(clone.world.campaigns);
    const campaigns = clone.world.campaigns.CAMPAIGNS || {};
    for (const entry of Object.values(campaigns)) {
      await ensureEntityImageOnBackend(config, entry, { section: 'campaigns' });
    }
    clone.world.campaigns.CAMPAIGN_LIST = Object.values(campaigns).sort((a, b) => String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''), 'ru'));
  }
  if (clone?.world?.regionMaps) {
    const regionMaps = clone.world.regionMaps.REGION_MAPS || {};
    for (const entry of Object.values(regionMaps)) {
      await ensureEntityImageOnBackend(config, entry, { section: 'regionMaps' });
    }
    clone.world.regionMaps.REGION_MAP_LIST = Object.values(regionMaps).sort((a, b) => String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''), 'ru'));
  }
  if (clone?.world?.ships) {
    const ships = clone.world.ships.SHIPS || {};
    for (const entry of Object.values(ships)) {
      await ensureEntityImageOnBackend(config, entry, { section: 'ships' });
    }
    clone.world.ships.SHIP_LIST = Object.values(ships).sort((a, b) => String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''), 'ru'));
  }

  const stateUsers = clone?.state?.users || {};
  for (const player of Object.values(stateUsers)) {
    await ensureEntityImageOnBackend(config, player, { section: 'players' });
  }

  if (clone?.world?.players) {
    clone.world.players.PLAYER_LIST = Object.values(playersMap);
  }
  if (clone?.world?.planets) {
    clone.world.planets.PLANET_LIST = Object.values(planets);
  }
  if (clone?.world?.npcs) {
    clone.world.npcs.NPC_LIST = Object.values(npcs);
  }
  if (clone?.world?.equipment) {
    clone.world.equipment.EQUIPMENT_LIST = Object.values(equipment);
    clone.world.equipment.WEAPON_OPTIONS = Object.values(equipment).filter(item => item.type === 'weapon');
    clone.world.equipment.ARMOR_OPTIONS = Object.values(equipment).filter(item => item.type === 'armor');
  }
  if (clone?.world?.flora) {
    clone.world.flora.FLORA_LIST = Object.values(flora);
  }
  if (clone?.world?.fauna) {
    clone.world.fauna.FAUNA_LIST = Object.values(fauna);
  }
  if (clone?.world?.articles) {
    clone.world.articles.ARTICLE_LIST = Object.values(articles);
  }
  if (clone?.world?.news) {
    clone.world.news.NEWS_LIST = Object.values(news);
  }
  if (clone?.world?.tasks) {
    clone.world.tasks.TASK_LIST = Object.values(tasks);
  }

  const combatScenes = clone?.world?.combatScenes?.COMBAT_SCENES || clone?.world?.combatScenes || {};
  for (const scene of Object.values(combatScenes)) {
    if (!scene || typeof scene !== 'object') continue;
    if (scene.backgroundImage) {
      try {
        const upload = await uploadImageSourceToBackend(config, scene.backgroundImage, { section: 'combat-scenes', entityId: scene.id || 'scene', preferredStem: `scene_bg_${scene.id || 'scene'}` });
        scene.backgroundImage = upload.publicUrl || upload.url || scene.backgroundImage;
      } catch {}
    }
    for (const asset of Array.isArray(scene.assets) ? scene.assets : []) {
      await ensureEntityImageOnBackend(config, asset, { section: 'combat-assets', entityId: asset.id || scene.id, preferredStem: asset.name || asset.id || 'asset' });
    }
    for (const token of Array.isArray(scene.tokens) ? scene.tokens : []) {
      await ensureEntityImageOnBackend(config, token, { section: 'combat-tokens', entityId: token.id || scene.id, preferredStem: token.name || token.id || 'token' });
    }
  }

  return clone;
}

async function normalizeCombatPublishPayloadImages(config = {}, payload = {}) {
  const clone = payload && typeof payload === 'object' ? payload : {};
  const scene = clone.scene_json || clone.scene || null;
  if (scene && typeof scene === 'object') {
    if (scene.backgroundImage) {
      try {
        const upload = await uploadImageSourceToBackend(config, scene.backgroundImage, { section: 'combat-scenes', entityId: scene.id || 'scene', preferredStem: `scene_bg_${scene.id || 'scene'}` });
        scene.backgroundImage = upload.publicUrl || upload.url || scene.backgroundImage;
      } catch {}
    }
    for (const asset of Array.isArray(scene.assets) ? scene.assets : []) {
      await ensureEntityImageOnBackend(config, asset, { section: 'combat-assets', entityId: asset.id || scene.id, preferredStem: asset.name || asset.id || 'asset' });
    }
    for (const token of Array.isArray(scene.tokens) ? scene.tokens : []) {
      await ensureEntityImageOnBackend(config, token, { section: 'combat-tokens', entityId: token.id || scene.id, preferredStem: token.name || token.id || 'token' });
    }
  }
  return clone;
}


function audioExtensionFromDataUrl(dataUrl = '') {
  const mime = String(dataUrl || '').match(/^data:([^;,]+)[;,]/)?.[1] || 'audio/mpeg';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  return 'mp3';
}

async function saveCombatSoundAsset(dataUrl, preferredStem = 'combat_sound') {
  if (!String(dataUrl || '').startsWith('data:audio/')) {
    throw new Error('Unsupported audio payload');
  }
  const audioDir = writableWorldAudioDir();
  await fs.promises.mkdir(audioDir, { recursive: true });
  const ext = audioExtensionFromDataUrl(dataUrl);
  const filename = `${Date.now()}_${sanitizeFileStem(preferredStem || 'combat_sound')}.${ext}`;
  const file = path.join(audioDir, filename);
  const base64 = String(dataUrl).split(',')[1] || '';
  await fs.promises.writeFile(file, Buffer.from(base64, 'base64'));
  const fileUrl = pathToFileURL(file).href;
  return {
    ok: true,
    file,
    url: fileUrl,
    localUrl: fileUrl,
    fileUrl,
    audioDir
  };
}

/* v1.0.104 local scene editor storage */
function combatLocalStoreFile() {
  return path.join(app.getPath('userData'), 'scene-editor-local-v2.json');
}

async function readCombatLocalStore() {
  const file = combatLocalStoreFile();
  try {
    const raw = await fs.promises.readFile(file, 'utf8');
    const payload = JSON.parse(raw || '{}');
    return { ok: true, exists: true, file, payload: payload && typeof payload === 'object' ? payload : {} };
  } catch (error) {
    if (error?.code === 'ENOENT') return { ok: true, exists: false, file, payload: null };
    throw error;
  }
}

async function writeCombatLocalStore(payload = {}) {
  const file = combatLocalStoreFile();
  const dir = path.dirname(file);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmp = `${file}.tmp`;
  const bak = `${file}.bak`;
  const clean = payload && typeof payload === 'object' ? payload : {};
  try {
    if (fs.existsSync(file)) await fs.promises.copyFile(file, bak);
  } catch {}
  await fs.promises.writeFile(tmp, JSON.stringify(clean), 'utf8');
  try {
    await fs.promises.rename(tmp, file);
  } catch (error) {
    if (!['EEXIST','EPERM','EACCES'].includes(String(error?.code || ''))) throw error;
    await fs.promises.rm(file, { force: true });
    await fs.promises.rename(tmp, file);
  }
  return { ok: true, file, backupFile: bak };
}

async function saveCombatLocalImage(dataUrl, preferredStem = 'scene_asset') {
  if (!String(dataUrl || '').startsWith('data:image/')) throw new Error('Unsupported image payload');
  const dir = combatLocalAssetsDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const ext = extensionFromDataUrl(dataUrl);
  const filename = `${Date.now()}_${sanitizeFileStem(preferredStem || 'scene_asset')}.${ext}`;
  const file = path.join(dir, filename);
  const base64 = String(dataUrl).split(',')[1] || '';
  await fs.promises.writeFile(file, Buffer.from(base64, 'base64'));
  return { ok: true, file, url: pathToFileURL(file).href, localUrl: pathToFileURL(file).href, assetsDir: dir, imageMeta: computeImageAlphaMeta(file) };
}

async function saveCombatLocalImageFile(sourcePath, preferredStem = 'scene_asset') {
  const source = path.resolve(String(sourcePath || ''));
  const stat = await fs.promises.stat(source);
  if (!stat.isFile()) throw new Error('Выбранный путь не является файлом');
  const dir = combatLocalAssetsDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const ext = extensionFromPathLike(source) || 'png';
  const filename = `${Date.now()}_${sanitizeFileStem(preferredStem || path.basename(source, path.extname(source)) || 'scene_asset')}.${ext}`;
  const file = path.join(dir, filename);
  await fs.promises.copyFile(source, file);
  const url = pathToFileURL(file).href;
  return { ok: true, file, url, localUrl: url, assetsDir: dir, size: stat.size, imageMeta: computeImageAlphaMeta(file) };
}

function computeImageAlphaMeta(file) {
  try {
    const image = nativeImage.createFromPath(file);
    if (!image || image.isEmpty()) return null;
    const size = image.getSize();
    if (!size.width || !size.height) return null;
    const bitmap = image.toBitmap(); // Electron returns BGRA bytes.
    const w = size.width, h = size.height;
    let minX=w, minY=h, maxX=-1, maxY=-1;
    const gridW = 32, gridH = 32;
    const mask = Array.from({length:gridH},()=>Array(gridW).fill(0));
    for (let y=0;y<h;y++) {
      for (let x=0;x<w;x++) {
        const a = bitmap[(y*w+x)*4+3] || 0;
        if (a < 16) continue;
        if (x<minX) minX=x; if (x>maxX) maxX=x; if (y<minY) minY=y; if (y>maxY) maxY=y;
        const gx=Math.min(gridW-1,Math.floor(x/w*gridW));
        const gy=Math.min(gridH-1,Math.floor(y/h*gridH));
        mask[gy][gx]=1;
      }
    }
    if (maxX<minX || maxY<minY) return { width:w,height:h,alphaBounds:{x:0,y:0,w:1,h:1},alphaMask:null };
    const rows = mask.map(row=>{
      const spans=[]; let start=-1;
      for(let x=0;x<=gridW;x++){const on=x<gridW&&row[x];if(on&&start<0)start=x;if((!on||x===gridW)&&start>=0){spans.push([start,x-1]);start=-1;}}
      return spans;
    });
    return {
      width:w,height:h,
      alphaBounds:{x:minX/w,y:minY/h,w:(maxX-minX+1)/w,h:(maxY-minY+1)/h},
      alphaMask:{w:gridW,h:gridH,rows}
    };
  } catch { return null; }
}

async function saveCombatSoundFile(sourcePath, preferredStem = 'combat_sound') {
  const source = path.resolve(String(sourcePath || ''));
  const stat = await fs.promises.stat(source);
  if (!stat.isFile()) throw new Error('Выбранный путь не является файлом');
  const dir = writableWorldAudioDir();
  await fs.promises.mkdir(dir,{recursive:true});
  const ext = extensionFromPathLike(source) || 'mp3';
  const filename = `${Date.now()}_${sanitizeFileStem(preferredStem || path.basename(source,path.extname(source)) || 'combat_sound')}.${ext}`;
  const file = path.join(dir,filename);
  await fs.promises.copyFile(source,file);
  const fileUrl=pathToFileURL(file).href;
  return {ok:true,file,url:fileUrl,localUrl:fileUrl,fileUrl,audioDir:dir,size:stat.size};
}

async function chooseCombatAssetFiles(kind='image') {
  const isAudio = kind === 'audio';
  const result = await dialog.showOpenDialog(mainWindow || undefined,{
    title: isAudio ? 'Добавить звуки в библиотеку сцен' : 'Добавить ассет в библиотеку сцен',
    properties: isAudio ? ['openFile','multiSelections'] : ['openFile'],
    filters: isAudio
      ? [{name:'Audio',extensions:['mp3','wav','ogg','flac','aac','m4a','webm']}]
      : [{name:'Images',extensions:['png','jpg','jpeg','webp','gif','bmp','dds']}],
  });
  return {ok:true,canceled:result.canceled,filePaths:result.filePaths||[]};
}

function mimeForArchivePath(file = '') {
  const ext = path.extname(String(file || '')).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.ogg') return 'audio/ogg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.webm') return 'audio/webm';
  if (ext === '.aac') return 'audio/aac';
  if (ext === '.flac') return 'audio/flac';
  if (ext === '.m4a' || ext === '.mp4') return 'audio/mp4';
  return 'application/octet-stream';
}

async function embedCombatArchiveFileUrls(value, seen = new Map()) {
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) out.push(await embedCombatArchiveFileUrls(item, seen));
    return out;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = await embedCombatArchiveFileUrls(item, seen);
    return out;
  }
  if (typeof value !== 'string') return value;
  const isFileUrl = value.startsWith('file://');
  const isAbsolutePath = path.isAbsolute(value);
  if (!isFileUrl && !isAbsolutePath) return value;
  if (seen.has(value)) return seen.get(value);
  try {
    const file = isFileUrl ? fileURLToPath(value) : value;
    const stat = await fs.promises.stat(file);
    if (!stat.isFile() || stat.size > 128 * 1024 * 1024) return value;
    const buf = await fs.promises.readFile(file);
    const dataUrl = `data:${mimeForArchivePath(file)};base64,${buf.toString('base64')}`;
    seen.set(value, dataUrl);
    return dataUrl;
  } catch {
    return value;
  }
}

async function exportCombatArchive(payload = {}) {
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: 'Экспорт сцен и ассетов',
    defaultPath: `GRPGI-scenes-${new Date().toISOString().slice(0, 10)}.grpgscene`,
    filters: [{ name: 'GRPGI Scene Archive', extensions: ['grpgscene', 'json'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  const portable = await embedCombatArchiveFileUrls(payload && typeof payload === 'object' ? payload : {});
  const envelope = {
    format: 'GRPGI_SCENE_ARCHIVE',
    version: 2,
    exportedAt: new Date().toISOString(),
    payload: portable
  };
  await fs.promises.writeFile(result.filePath, JSON.stringify(envelope, null, 2), 'utf8');
  return { ok: true, file: result.filePath };
}

async function materializeCombatArchiveMedia(value, cache = new Map()) {
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) out.push(await materializeCombatArchiveMedia(item, cache));
    return out;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = await materializeCombatArchiveMedia(item, cache);
    return out;
  }
  if (typeof value !== 'string' || (!value.startsWith('data:image/') && !value.startsWith('data:audio/'))) return value;
  if (cache.has(value)) return cache.get(value);
  try {
    if (value.startsWith('data:audio/')) {
      const saved = await saveCombatSoundAsset(value, 'imported_scene_sound');
      const url = saved?.fileUrl || (saved?.file ? pathToFileURL(saved.file).href : '') || saved?.url || value;
      cache.set(value, url);
      return url;
    }
    const saved = await saveCombatLocalImage(value, 'imported_scene_asset');
    const url = saved?.url || value;
    cache.set(value, url);
    return url;
  } catch {
    return value;
  }
}

async function importCombatArchive() {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'Импорт сцен и ассетов',
    properties: ['openFile'],
    filters: [{ name: 'GRPGI Scene Archive', extensions: ['grpgscene', 'json'] }]
  });
  if (result.canceled || !result.filePaths?.[0]) return { ok: false, canceled: true };
  const file = result.filePaths[0];
  const raw = await fs.promises.readFile(file, 'utf8');
  const parsed = JSON.parse(raw || '{}');
  if (parsed?.format === 'GRPGI_SCENE_ARCHIVE') {
    const payload = await materializeCombatArchiveMedia(parsed.payload || {});
    return { ok: true, file, payload };
  }
  if (parsed && typeof parsed === 'object') {
    const payload = await materializeCombatArchiveMedia(parsed);
    return { ok: true, file, payload };
  }
  throw new Error('Некорректный архив сцен');
}

function normalizeImageUploadOptions(options = {}, preferredStem = 'asset') {
  return {
    section: sanitizeFileStem(options?.section || 'world-config'),
    entityId: sanitizeFileStem(options?.entityId || preferredStem || 'asset'),
    preferredStem
  };
}

async function saveImageAsset(dataUrl, preferredStem = 'asset', uploadOptions = {}) {
  if (!String(dataUrl || '').startsWith('data:image/')) {
    throw new Error('Unsupported image payload');
  }
  const assetsDir = writableWorldAssetsDir();
  await fs.promises.mkdir(assetsDir, { recursive: true });
  const ext = extensionFromDataUrl(dataUrl);
  const filename = `${Date.now()}_${sanitizeFileStem(preferredStem)}.${ext}`;
  const file = path.join(assetsDir, filename);
  const base64 = String(dataUrl).split(',')[1] || '';
  await fs.promises.writeFile(file, Buffer.from(base64, 'base64'));

  const localUrl = pathToFileURL(file).href;
  const payload = {
    ok: true,
    file,
    url: localUrl,
    localUrl,
    assetsDir,
    cloudUrl: null,
    storagePath: null,
    warning: null
  };

  try {
    const config = await loadSyncConfig();
    if (config.enabled) {
      const upload = await uploadImageSourceToBackend(config, localUrl, normalizeImageUploadOptions(uploadOptions, preferredStem));
      if (upload?.ok && (upload.publicUrl || upload.url)) {
        payload.cloudUrl = upload.publicUrl || upload.url;
        payload.storagePath = upload.storagePath || null;
        payload.url = payload.cloudUrl;
      }
    }
  } catch (error) {
    payload.warning = error?.message || String(error);
    debugLog('WORLD_SAVE_IMAGE_CLOUD_UPLOAD_FAILED', { file, message: payload.warning });
  }

  return payload;
}


async function saveImageFileAsset(sourcePath = '', preferredStem = 'asset', uploadOptions = {}) {
  const source = path.resolve(String(sourcePath || ''));
  const stat = await fs.promises.stat(source);
  if (!stat.isFile()) throw new Error('Выбранный путь не является файлом');
  const assetsDir = writableWorldAssetsDir();
  await fs.promises.mkdir(assetsDir, { recursive: true });
  const sourceExt = extensionFromPathLike(source);
  const ext = sourceExt && sourceExt !== 'png' ? sourceExt : sourceExt || 'png';
  const filename = `${Date.now()}_${sanitizeFileStem(preferredStem)}.${ext}`;
  const target = path.join(assetsDir, filename);
  await fs.promises.copyFile(source, target);
  const localUrl = pathToFileURL(target).href;
  const payload = { ok: true, file: target, url: localUrl, localUrl, assetsDir, cloudUrl: null, storagePath: null, warning: null, size: stat.size };
  try {
    const config = await loadSyncConfig();
    if (config.enabled) {
      const upload = await uploadImageSourceToBackend(config, localUrl, normalizeImageUploadOptions(uploadOptions, preferredStem));
      if (upload?.ok && (upload.publicUrl || upload.url)) {
        payload.cloudUrl = upload.publicUrl || upload.url;
        payload.storagePath = upload.storagePath || null;
        payload.url = payload.cloudUrl;
      }
    }
  } catch (error) {
    payload.warning = error?.message || String(error);
    debugLog('WORLD_SAVE_IMAGE_FILE_CLOUD_UPLOAD_FAILED', { file: target, size: stat.size, message: payload.warning });
  }
  return payload;
}

const LEGACY_IMAGE_DATA_KEYS = new Set([
  'image', 'imageLocal', 'backgroundImage', 'avatar', 'portrait', 'coverImage', 'thumbnail'
]);

async function saveLegacyImageDataUrlLocal(dataUrl = '', preferredStem = 'legacy-image') {
  const raw = String(dataUrl || '');
  if (!raw.startsWith('data:image/')) return '';
  const comma = raw.indexOf(',');
  if (comma < 0 || !/;base64$/i.test(raw.slice(0, comma))) return '';
  const contentType = raw.slice(5, raw.indexOf(';', 5));
  const ext = extensionFromContentType(contentType) || 'png';
  const digest = crypto.createHash('sha256').update(raw).digest('hex');
  const assetsDir = writableWorldAssetsDir();
  await fs.promises.mkdir(assetsDir, { recursive: true });
  const file = path.join(assetsDir, `legacy_${sanitizeFileStem(preferredStem)}_${digest.slice(0, 20)}.${ext}`);
  if (!fs.existsSync(file)) {
    const decoded = Buffer.from(raw.slice(comma + 1), 'base64');
    await fs.promises.writeFile(file, decoded);
  }
  return pathToFileURL(file).href;
}

async function localizeLegacyImageDataUrls(root, label = 'world') {
  if (!root || typeof root !== 'object') return { changed: 0, bytesRemoved: 0 };
  const stack = [{ value: root, path: label }];
  const visited = new Set();
  const resolved = new Map();
  let changed = 0;
  let bytesRemoved = 0;
  while (stack.length) {
    const current = stack.pop();
    const value = current.value;
    if (!value || typeof value !== 'object' || visited.has(value)) continue;
    visited.add(value);
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === 'string' && child.startsWith('data:image/') && LEGACY_IMAGE_DATA_KEYS.has(key)) {
        if (key === 'imageLocal' && typeof value.image === 'string' && /^(https?:|file:)/i.test(value.image)) {
          bytesRemoved += child.length;
          value[key] = null;
          changed += 1;
          continue;
        }
        let localUrl = resolved.get(child);
        if (!localUrl) {
          localUrl = await saveLegacyImageDataUrlLocal(child, `${label}_${key}`);
          if (localUrl) resolved.set(child, localUrl);
        }
        if (localUrl) {
          bytesRemoved += child.length;
          value[key] = localUrl;
          changed += 1;
        }
        continue;
      }
      if (child && typeof child === 'object') stack.push({ value: child, path: `${current.path}.${key}` });
    }
  }
  return { changed, bytesRemoved };
}

async function writeTextAtomic(file, content) {
  const dir = path.dirname(file);
  await fs.promises.mkdir(dir, { recursive: true });
  const tempFile = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`);
  let handle = null;
  try {
    handle = await fs.promises.open(tempFile, 'wx', 0o600);
    await handle.writeFile(String(content), 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.promises.rename(tempFile, file);
  } finally {
    if (handle) await handle.close().catch(() => {});
    await fs.promises.rm(tempFile, { force: true }).catch(() => {});
  }
}

async function writeJsonAtomic(file, payload) {
  await writeTextAtomic(file, JSON.stringify(payload ?? {}, null, 2));
}

async function ensureWorldDataDir() {
  const targetDir = writableWorldDataDir();
  await fs.promises.mkdir(targetDir, { recursive: true });
  return targetDir;
}

async function readWorldDataFile(primaryFile, fallbackFile = null) {
  try {
    const raw = await fs.promises.readFile(primaryFile, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (!fallbackFile) throw error;
    const raw = await fs.promises.readFile(fallbackFile, 'utf8');
    return JSON.parse(raw);
  }
}

function isWorldSectionUsable(name, payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (name === 'players') return Boolean(payload.PLAYER_TEMPLATES && Object.keys(payload.PLAYER_TEMPLATES).length);
  if (name === 'equipment') return Boolean(payload.EQUIPMENT && typeof payload.EQUIPMENT === 'object' && !Array.isArray(payload.EQUIPMENT));
  if (name === 'systems') return Array.isArray(payload.SYSTEMS);
  if (name === 'planets') return Boolean(payload.PLANETS && typeof payload.PLANETS === 'object' && !Array.isArray(payload.PLANETS));
  if (name === 'npcs') return Boolean(payload.NPCS && typeof payload.NPCS === 'object' && !Array.isArray(payload.NPCS));
  if (name === 'organizations') {
    return Boolean(
      (payload.ORGANIZATIONS && typeof payload.ORGANIZATIONS === 'object') ||
      Array.isArray(payload.ORGANIZATION_LIST)
    );
  }
  if (name === 'factions') {
    return Boolean(
      (payload.FACTIONS && typeof payload.FACTIONS === 'object') ||
      Array.isArray(payload.FACTION_LIST)
    );
  }
  if (name === 'skills') {
    return Boolean(
      (payload.SKILLS && typeof payload.SKILLS === 'object') ||
      Array.isArray(payload.SKILL_LIST)
    );
  }
  if (name === 'campaigns') {
    return Boolean(
      (payload.CAMPAIGNS && typeof payload.CAMPAIGNS === 'object') ||
      Array.isArray(payload.CAMPAIGN_LIST)
    );
  }
  if (name === 'campaignStudio') {
    return Boolean(payload.campaigns && typeof payload.campaigns === 'object' && !Array.isArray(payload.campaigns));
  }
  if (name === 'socialOrigins') {
    return Boolean((payload.SOCIAL_ORIGINS && typeof payload.SOCIAL_ORIGINS === 'object') || Array.isArray(payload.SOCIAL_ORIGIN_LIST));
  }
  if (name === 'geographicOrigins') {
    return Boolean((payload.GEOGRAPHIC_ORIGINS && typeof payload.GEOGRAPHIC_ORIGINS === 'object') || Array.isArray(payload.GEOGRAPHIC_ORIGIN_LIST));
  }
  if (name === 'regionMaps') {
    return Boolean(
      (payload.REGION_MAPS && typeof payload.REGION_MAPS === 'object') ||
      Array.isArray(payload.REGION_MAP_LIST)
    );
  }
  if (name === 'ships') {
    return Boolean(
      (payload.SHIPS && typeof payload.SHIPS === 'object') ||
      Array.isArray(payload.SHIP_LIST)
    );
  }
  return true;
}

function chooseWorldSectionPayload(name, currentPayload, backupPayload, fallbackPayload) {
  const currentUsable = isWorldSectionUsable(name, currentPayload);
  const backupUsable = isWorldSectionUsable(name, backupPayload);
  const fallbackUsable = isWorldSectionUsable(name, fallbackPayload);

  // v35: never "recover" over a valid current file.
  // The old systems-specific heuristic could resurrect an older backup after an
  // intentional deletion, because a one-system file looked like the bundled default.
  if (currentUsable) {
    return { source: 'current', payload: currentPayload };
  }

  if (backupUsable) return { source: 'backup', payload: backupPayload };
  if (fallbackUsable) return { source: 'fallback', payload: fallbackPayload };
  return { source: 'current', payload: currentPayload ?? backupPayload ?? fallbackPayload ?? {} };
}

async function readWorldData() {
  const dataDir = await ensureWorldDataDir();
  const sourceDir = defaultWorldDataDir();
  const world = {};
  for (const name of WORLD_FILE_NAMES) {
    const file = path.join(dataDir, `${name}.json`);
    const fallbackFile = path.join(sourceDir, `${name}.json`);
    const backupFile = latestWorldSectionBackupPath(name);
    let payload;
    try {
      payload = await readWorldDataFile(file, fs.existsSync(fallbackFile) ? fallbackFile : null);
    } catch (error) {
      payload = (name === 'combatScenes' || name === 'ui') ? {} : (() => { throw error; })();
    }

    const currentPayload = await readJsonIfExists(file);
    const fallbackPayload = fs.existsSync(fallbackFile) ? await readJsonIfExists(fallbackFile) : null;
    const backupPayload = fs.existsSync(backupFile) ? await readJsonIfExists(backupFile) : null;
    const best = chooseWorldSectionPayload(name, currentPayload, backupPayload, fallbackPayload);

    payload = best.payload || payload;

    const legacyMigration = await localizeLegacyImageDataUrls(payload, name);
    if (legacyMigration.changed > 0) {
      try {
        await backupWorldSectionFile(name, file);
        await writeJsonAtomic(file, payload);
        debugLog('WORLD_LEGACY_IMAGE_DATA_LOCALIZED', {
          section: name,
          changed: legacyMigration.changed,
          removedMb: Math.round(legacyMigration.bytesRemoved / 1024 / 1024)
        });
      } catch (error) {
        debugLog('WORLD_LEGACY_IMAGE_MIGRATION_FAILED', { section: name, message: error.message });
      }
    }

    if (best.source !== 'current' && scoreWorldSectionPayload(name, best.payload, best.source) >= 0) {
      try {
        await writeJsonAtomic(file, best.payload);
      } catch {}
      debugLog('WORLD_SECTION_RECOVERED', {
        section: name,
        file,
        source: best.source,
        currentCount: getWorldSectionItemCount(name, currentPayload),
        recoveredCount: getWorldSectionItemCount(name, best.payload)
      });
    } else if (!isWorldSectionUsable(name, payload)) {
      debugLog('WORLD_SECTION_UNUSABLE_PRESERVED', { section: name, file });
    }

    const publicPayload = stripPlayerCredentialsV212(payload);
    if (JSON.stringify(publicPayload) !== JSON.stringify(payload)) await writeJsonAtomic(file, publicPayload);
    world[name] = publicPayload;
  }
  await writeTradeJsonFilesV175(dataDir,world.equipment);
  return { dataDir, world };
}

async function writeWorldSection(sectionName, payload) {
  payload = stripPlayerCredentialsV212(payload);
  if (!WORLD_FILE_NAMES.includes(sectionName)) {
    throw new Error(`Unsupported world section: ${sectionName}`);
  }
  const dataDir = await ensureWorldDataDir();
  const file = path.join(dataDir, `${sectionName}.json`);
  await localizeLegacyImageDataUrls(payload, sectionName);
  await backupWorldSectionFile(sectionName, file);
  await writeJsonAtomic(file, payload);
  if(sectionName==='equipment')await writeTradeJsonFilesV175(dataDir,payload);
  return { file, dataDir, payload };
}

// Stage 1: persist only explicitly supplied sections, without reading the whole world.
async function writeWorldSectionsV300(sections = {}) {
  const names = Object.keys(sections);
  if (!names.length || names.some(name => !WORLD_FILE_NAMES.includes(name) || !sections[name] || typeof sections[name] !== 'object' || Array.isArray(sections[name]))) {
    throw new Error('Некорректный набор разделов мира');
  }
  const started = Date.now();
  const world = {};
  for (const name of names) {
    const payload = stripPlayerCredentialsV212(sections[name]);
    const written = await writeWorldSection(name, payload);
    world[name] = written.payload;
  }
  debugLog('WORLD_SAVE_SECTIONS_DONE', { sections: names, elapsedMs: Date.now() - started });
  return { world };
}

async function writeWorldData(worldPayload = {}) {
  const dataDir = await ensureWorldDataDir();
  const sourceDir = defaultWorldDataDir();
  for (const name of WORLD_FILE_NAMES) {
    const file = path.join(dataDir, `${name}.json`);
    let payload;
    if (Object.prototype.hasOwnProperty.call(worldPayload, name)) {
      payload = worldPayload[name];
    } else {
      const currentPayload = await readJsonIfExists(file);
      const fallbackFile = path.join(sourceDir, `${name}.json`);
      const fallbackPayload = fs.existsSync(fallbackFile) ? await readJsonIfExists(fallbackFile) : null;
      const backupPayload = await readJsonIfExists(latestWorldSectionBackupPath(name));
      payload = chooseWorldSectionPayload(name, currentPayload, backupPayload, fallbackPayload).payload ?? {};
    }
    await localizeLegacyImageDataUrls(payload, name);
    await backupWorldSectionFile(name, file);
    await writeJsonAtomic(file, payload ?? {});
  }
  const equipment=await readJsonIfExists(path.join(dataDir,'equipment.json'));
  await writeTradeJsonFilesV175(dataDir,equipment);
  return { dataDir };
}

const WORLD_JSON_IMPORT_MAX_BYTES = 64 * 1024 * 1024;

function assertWorldJsonSection(sectionName) {
  const section = String(sectionName || '').trim();
  if (section!=='skillGroups'&&!WORLD_FILE_NAMES.includes(section)&&!Object.hasOwn(TRADE_JSON_SECTIONS_V175,section)) {
    throw new Error(`Unsupported world section: ${section || '<empty>'}`);
  }
  return section;
}

async function exportWorldSectionJson(options = {}) {
  const section = assertWorldJsonSection(options.section);
  const payload = stripPlayerCredentialsV212(options.payload);
  if (!payload || typeof payload !== 'object') {
    throw new Error('JSON export payload must be an object or array');
  }
  const json = `${JSON.stringify(payload, null, 2)}\n`;
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > WORLD_JSON_IMPORT_MAX_BYTES) {
    throw new Error(`Раздел превышает допустимый размер JSON ${WORLD_JSON_IMPORT_MAX_BYTES / 1024 / 1024} МБ`);
  }
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: `Экспорт раздела World Config: ${section}`,
    defaultPath: `${section}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePath) return { ok: true, canceled: true };
  await fs.promises.writeFile(result.filePath, json, 'utf8');
  return {
    ok: true,
    canceled: false,
    fileName: path.basename(result.filePath),
    bytes
  };
}

async function importWorldSectionJson(options = {}) {
  const section = assertWorldJsonSection(options.section);
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: `Импорт раздела World Config: ${section}`,
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePaths?.[0]) return { ok: true, canceled: true };
  const filePath = result.filePaths[0];
  const stat = await fs.promises.stat(filePath);
  if (!stat.isFile()) throw new Error('Выбранный путь не является файлом');
  if (stat.size > WORLD_JSON_IMPORT_MAX_BYTES) {
    throw new Error(`JSON-файл превышает допустимый размер ${WORLD_JSON_IMPORT_MAX_BYTES / 1024 / 1024} МБ`);
  }
  const source = (await fs.promises.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '');
  let payload;
  try {
    payload = JSON.parse(source);
  } catch (error) {
    throw new Error(`Некорректный JSON: ${error.message}`);
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error('Корнем JSON должен быть объект или массив');
  }
  return {
    ok: true,
    canceled: false,
    fileName: path.basename(filePath),
    bytes: stat.size,
    payload
  };
}

async function resetWorldDataDir() {
  const targetDir = writableWorldDataDir();
  await fs.promises.rm(targetDir, { recursive: true, force: true });
  await ensureWorldDataDir();
  return targetDir;
}

function isSelfhostSyncConfig(config = {}) {
  return String(config?.provider || '').toLowerCase() === 'selfhost';
}

function isPocketBaseSyncConfig(config = {}) {
  return String(config?.provider || '').toLowerCase() === 'pocketbase';
}

function validateSyncConfig(config = {}) {
  const issues = [];
  if (isSelfhostSyncConfig(config)) {
    if (!config.serverUrl) issues.push('SERVER_URL пустой');
    if (!config.campaignId) issues.push('CAMPAIGN_ID пустой');
    return issues;
  }
  if (isPocketBaseSyncConfig(config)) {
    if (!config.url) issues.push('POCKETBASE_URL пустой');
    if (!config.campaignId) issues.push('CAMPAIGN_ID пустой');
    return issues;
  }
  issues.push('Неподдерживаемый провайдер синхронизации');
  return issues;
}




function getSelfhostBaseUrl(config = {}) {
  return String(config.serverUrl || config.url || '').trim().replace(/\/+$/, '');
}

function getSelfhostToken(config = {}) {
  return String(config.accessToken || '').trim();
}

function encodePathPart(value = '') {
  return encodeURIComponent(String(value || '').trim());
}

async function selfhostFetch(config = {}, pathname = '/', options = {}) {
  const issues = validateSyncConfig(config);
  if (issues.length) throw new Error(issues.join('; '));
  const base = getSelfhostBaseUrl(config);
  const url = new URL(pathname, `${base}/`);
  const query = options.query || {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  const headers = { ...(options.headers || {}) };
  const token = getSelfhostToken(config);
  if (token) headers.Authorization = `Bearer ${token}`;
  let body = options.body;
  if (options.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.json ?? {});
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(3000, Number(config.connectTimeoutMs || 8000)));
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body,
      signal: controller.signal
    });
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    const payload = contentType.includes('application/json') ? await res.json() : { ok: res.ok, text: await res.text() };
    if (!res.ok && payload?.ok !== false) payload.ok = false;
    return payload;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error(`Self-host sync timeout: ${url.origin}`);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function selfhostSnapshotPath(config = {}) {
  return `/api/snapshots/${encodePathPart(config.campaignId)}`;
}

function selfhostPlayersPath(config = {}, playerId = '') {
  const base = `/api/players/${encodePathPart(config.campaignId)}`;
  return playerId ? `${base}/${encodePathPart(playerId)}` : base;
}

function selfhostChatPath(config = {}, suffix = '') {
  const base = `/api/chat/${encodePathPart(config.campaignId)}`;
  return suffix ? `${base}/${suffix}` : base;
}

function selfhostCombatPath(config = {}) {
  return `/api/combat/${encodePathPart(config.campaignId)}`;
}

function selfhostAssetPath(config = {}) {
  return `/api/assets/${encodePathPart(config.campaignId)}`;
}

async function uploadImageSourceToSelfhost(config = {}, source = '', options = {}) {
  if (!source) return { ok: false, message: 'Empty image source' };
  if (!config.enabled) return { ok: false, message: 'Sync disabled' };
  const kind = imageSourceKind(source);
  if (kind === 'http-url') return { ok: true, url: source, publicUrl: source, storagePath: options.storagePath || null, skipped: true };
  const contentType = inferImageContentType(source);
  const ext = extensionFromContentType(contentType) || extensionFromPathLike(source);
  const storagePath = options.storagePath || buildStorageImagePath(config, { ...options, ext });
  const buffer = await imageSourceToBuffer(source);
  const result = await selfhostFetch(config, selfhostAssetPath(config), {
    method: 'POST',
    query: { path: storagePath },
    headers: { 'content-type': contentType },
    body: buffer
  });
  if (!result?.ok) throw new Error(result?.message || 'Self-host asset upload failed');
  return {
    ok: true,
    bucket: 'selfhost-assets',
    storagePath: result.storagePath || storagePath,
    publicUrl: result.publicUrl || result.url || '',
    url: result.publicUrl || result.url || source,
    contentType: result.contentType || contentType
  };
}

let selfhostRealtime = null;

async function teardownSelfhostRealtime() {
  if (!selfhostRealtime) return;
  try { selfhostRealtime.abortController?.abort(); } catch {}
  selfhostRealtime = null;
}

function broadcastPlayerRealtimeEvent(payload = {}) {
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win?.isDestroyed()) win.webContents.send('players:remote:event', payload);
    } catch {}
  }
}

async function setupSelfhostRealtime(config = {}) {
  await teardownSelfhostRealtime();
  if (!config?.enabled || !config?.campaignId || !isSelfhostSyncConfig(config)) return;
  const base = getSelfhostBaseUrl(config);
  if (!base) return;
  const url = new URL(`/api/events/${encodePathPart(config.campaignId)}`, `${base}/`);
  const controller = new AbortController();
  selfhostRealtime = { abortController: controller, campaignId: config.campaignId, url: String(url) };
  (async () => {
    let retryDelay = 1000;
    while (!controller.signal.aborted) {
      try {
        const headers = {};
        const token = getSelfhostToken(config);
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(url, { headers, signal: controller.signal });
        if (!res.ok || !res.body) throw new Error(`SSE failed: HTTP ${res.status}`);
        debugLog('SELFHOST_REALTIME_CONNECTED', { campaignId: config.campaignId, url: String(url) });
        retryDelay = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const dataLine = frame.split('\n').find(line => line.startsWith('data:'));
            if (!dataLine) continue;
            const payload = JSON.parse(dataLine.slice(5).trim());
            if (payload.channel === 'snapshot') broadcastWorldSnapshotRealtimeEvent({ eventType: payload.eventType, remote: payload.remote });
            else if (payload.channel === 'chat') broadcastChatRealtimeEvent({ eventType: payload.eventType, row: payload.row });
            else if (payload.channel === 'players') broadcastPlayerRealtimeEvent({ eventType: payload.eventType, row: payload.row });
            else if (payload.channel === 'combat') broadcastCombatRuntimeEvent({ eventType: payload.eventType, row: payload.row });
          }
        }
      } catch (error) {
        if (controller.signal.aborted) break;
        debugLog('SELFHOST_REALTIME_ERROR', { campaignId: config.campaignId, message: error?.message || String(error) });
      }
      if (controller.signal.aborted) break;
      await new Promise(resolve => setTimeout(resolve, retryDelay));
      retryDelay = Math.min(15000, Math.round(retryDelay * 1.5));
    }
  })();
}


let pocketbaseRealtime = null;

async function teardownPocketBaseRealtime() {
  if (!pocketbaseRealtime) return;
  try { pocketbaseRealtime.abortController?.abort(); } catch {}
  pocketbaseRealtime = null;
}

function parseSseFrame(frame = '') {
  const out = { event: 'message', data: '', id: '' };
  const data = [];
  for (const rawLine of String(frame || '').split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) out.event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    else if (line.startsWith('id:')) out.id = line.slice(3).trim();
  }
  out.data = data.join('\n');
  return out;
}

function pocketbaseRealtimeCollectionName(eventName = '', record = {}) {
  const explicit = String(record.collectionName || record.collection || '').trim();
  if (explicit) return explicit;
  const clean = String(eventName || '').split('?')[0].trim();
  if (!clean || clean === 'message') return '';
  return clean.split('/')[0] || clean;
}

function pocketbaseRealtimeEventType(action = '') {
  const normalized = String(action || '').trim().toUpperCase();
  if (normalized === 'CREATE') return 'INSERT';
  if (normalized === 'UPDATE') return 'UPDATE';
  if (normalized === 'DELETE') return 'DELETE';
  return normalized || 'UPDATE';
}

function pocketbaseRealtimeCampaignMatches(config = {}, record = {}) {
  const recordCampaign = String(record?.campaignId || '').trim();
  return !recordCampaign || recordCampaign === String(config.campaignId || '').trim();
}

function handlePocketBaseRealtimeRecord(config = {}, eventName = '', payload = {}) {
  const record = payload?.record || payload?.data?.record || null;
  if (!record || typeof record !== 'object') return;
  if (!pocketbaseRealtimeCampaignMatches(config, record)) return;

  const collection = pocketbaseRealtimeCollectionName(eventName, record);
  const action = pocketbaseRealtimeEventType(payload?.action || payload?.event || eventName);
  const snapshotCollection = pocketbaseCollection(config, 'snapshot');
  const playersCollection = pocketbaseCollection(config, 'players');
  const chatCollection = pocketbaseCollection(config, 'chat');
  const combatCollection = pocketbaseCollection(config, 'combat');

  if (collection === snapshotCollection) {
    const remote = normalizePocketBaseSnapshotRecord(record);
    if (remote) {
      remote.world = null;
      remote.state = null;
      broadcastWorldSnapshotRealtimeEvent({ eventType: action, remote, provider: 'pocketbase' });
    }
    return;
  }

  if (collection === playersCollection) {
    const row = normalizePocketBasePlayerRecord(record);
    if (row) broadcastPlayerRealtimeEvent({ eventType: action, row, provider: 'pocketbase' });
    return;
  }

  if (collection === chatCollection) {
    const row = normalizePocketBaseChatRecord(record);
    if (row) broadcastChatRealtimeEvent({ eventType: action, row, provider: 'pocketbase' });
    return;
  }

  if (collection === combatCollection) {
    const row = normalizePocketBaseCombatRecord(record);
    if (row) broadcastCombatRuntimeEvent({ eventType: action, row, provider: 'pocketbase' });
  }
}

async function pocketbaseSetRealtimeSubscriptions(config = {}, clientId = '') {
  const subscriptions = [
    WorldSyncV301.topic(pocketbaseCollection(config, 'snapshot')),
    `${pocketbaseCollection(config, 'players')}/*`,
    `${pocketbaseCollection(config, 'chat')}/*`,
    `${pocketbaseCollection(config, 'combat')}/*`
  ];
  await pocketbaseFetch(config, '/api/realtime', {
    method: 'POST',
    json: { clientId, subscriptions }
  });
  debugLog('POCKETBASE_REALTIME_SUBSCRIBED', { campaignId: config.campaignId, subscriptions });
}

async function setupPocketBaseRealtime(config = {}) {
  await teardownPocketBaseRealtime();
  if (!config?.enabled || !config?.campaignId || !isPocketBaseSyncConfig(config)) return;
  const base = getPocketBaseBaseUrl(config);
  if (!base) return;
  const url = new URL('/api/realtime', `${base}/`);
  const controller = new AbortController();
  pocketbaseRealtime = { abortController: controller, campaignId: config.campaignId, url: String(url) };

  (async () => {
    let retryDelay = 1000;
    while (!controller.signal.aborted) {
      try {
        const res = await fetch(url, {
          headers: { accept: 'text/event-stream' },
          signal: controller.signal
        });
        if (!res.ok || !res.body) throw new Error(`PocketBase SSE failed: HTTP ${res.status}`);
        debugLog('POCKETBASE_REALTIME_CONNECTED', { campaignId: config.campaignId, url: String(url) });
        retryDelay = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let subscribedClientId = '';
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf('\n\n')) >= 0) {
            const rawFrame = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const frame = parseSseFrame(rawFrame);
            if (!frame.data) continue;
            let payload = null;
            try { payload = JSON.parse(frame.data); } catch { payload = null; }
            if (frame.event === 'PB_CONNECT') {
              const clientId = String(payload?.clientId || frame.id || '').trim();
              if (clientId && clientId !== subscribedClientId) {
                subscribedClientId = clientId;
                await pocketbaseSetRealtimeSubscriptions(config, clientId);
              }
              continue;
            }
            if (payload) handlePocketBaseRealtimeRecord(config, frame.event, payload);
          }
        }
      } catch (error) {
        if (controller.signal.aborted) break;
        debugLog('POCKETBASE_REALTIME_ERROR', { campaignId: config.campaignId, message: error?.message || String(error) });
      }
      if (controller.signal.aborted) break;
      await new Promise(resolve => setTimeout(resolve, retryDelay));
      retryDelay = Math.min(15000, Math.round(retryDelay * 1.5));
    }
  })();
}



function getPocketBaseBaseUrl(config = {}) {
  return String(config.url || config.serverUrl || '').trim().replace(/\/+$/, '');
}

function pocketbaseCollection(config = {}, key = 'snapshot') {
  if (key === 'users') return String(config.pocketbaseUsersCollection || DEFAULT_POCKETBASE_USERS_COLLECTION).trim() || DEFAULT_POCKETBASE_USERS_COLLECTION;
  if (key === 'assets') return String(config.pocketbaseAssetsCollection || DEFAULT_POCKETBASE_ASSETS_COLLECTION).trim() || DEFAULT_POCKETBASE_ASSETS_COLLECTION;
  if (key === 'snapshot') return String(config.tableName || DEFAULT_SYNC_TABLE).trim() || DEFAULT_SYNC_TABLE;
  if (key === 'players') return String(config.playerTableName || DEFAULT_PLAYER_TABLE).trim() || DEFAULT_PLAYER_TABLE;
  if (key === 'chat') return String(config.chatTableName || DEFAULT_CHAT_TABLE).trim() || DEFAULT_CHAT_TABLE;
  if (key === 'combat') return String(config.combatRuntimeTableName || DEFAULT_COMBAT_RUNTIME_TABLE).trim() || DEFAULT_COMBAT_RUNTIME_TABLE;
  return String(key || '').trim();
}

function pocketbaseFilterValue(value = '') {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function pocketbaseEq(field, value) {
  return `${field}="${pocketbaseFilterValue(value)}"`;
}

function pocketbaseAnd(...parts) {
  return parts.filter(Boolean).join(' && ');
}

async function pocketbaseFetch(config = {}, pathname = '/', options = {}) {
  const base = getPocketBaseBaseUrl(config);
  if (!base) throw new Error('POCKETBASE_URL пустой');
  const url = new URL(pathname, `${base}/`);
  const query = options.query || {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  let lastPayload = null;
  for (let attempt = 0; attempt < 1; attempt += 1) {
    const headers = { ...(playerSessionV212 ? {'X-GRPGI-Session':playerSessionV212} : {}), ...(options.headers || {}) };
    let body = options.body;
    if (options.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.json ?? {});
    }
    if (options.form) body = options.form;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.max(3000, Number(config.connectTimeoutMs || 8000)));
    try {
      const res = await fetch(url, { method: options.method || 'GET', headers, body, signal: controller.signal });
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      const payload = contentType.includes('application/json') ? await res.json().catch(() => ({})) : { text: await res.text().catch(() => '') };
      lastPayload = payload;
      if (!res.ok) {
        const detail = payload?.data && typeof payload.data === 'object' ? ` // ${JSON.stringify(payload.data)}` : '';
        const error=new Error(`${payload?.message || 'PocketBase request failed'}: HTTP ${res.status}${detail}`); error.status=res.status; throw error;
      }
      return payload;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`PocketBase timeout: ${url.origin}`);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(lastPayload?.message || 'PocketBase request failed');
}

async function pocketbaseList(config = {}, collectionKey = '', options = {}) {
  const collection = encodePathPart(pocketbaseCollection(config, collectionKey));
  const query = {
    page: options.page || 1,
    perPage: options.perPage || options.limit || 500,
    filter: options.filter || '',
    sort: options.sort || '',
    ...(options.fields ? { fields: options.fields } : {})
  };
  const payload = await pocketbaseFetch(config, `/api/collections/${collection}/records`, { query });
  return Array.isArray(payload?.items) ? payload.items : [];
}

async function pocketbaseFirst(config = {}, collectionKey = '', filter = '') {
  const rows = await pocketbaseList(config, collectionKey, { filter, perPage: 1 });
  return rows[0] || null;
}

function normalizePocketBaseSnapshotRecord(record = {}) {
  if (!record) return null;
  return {
    _id: record.id,
    campaignId: record.campaignId,
    revision: Number(record.revision || 0),
    updatedAt: record.updated || null,
    updatedBy: record.updatedBy || null,
    clientUpdatedAt: record.clientUpdatedAt || null,
    world: record.worldJson || null,
    state: record.stateJson || null
  };
}

function worldSyncRequestV301(config) {
  const key = JSON.stringify([getPocketBaseBaseUrl(config), config.campaignId, (typeof playerIdentityV303 === 'string' && playerIdentityV303) || playerSessionV212]);
  const request = (action, json) => pocketbaseFetch(config, '/api/grpgi/auth-v212/world-v301/' + action, { method: 'POST', json });
  return { key, request };
}

async function fetchPocketBaseSnapshot(config = {}, options = {}) {
  if (options.includePayload !== false && playerSessionV212 && pocketbaseCollection(config, 'snapshot') === DEFAULT_SYNC_TABLE) {
    const { key, request } = worldSyncRequestV301(config);
    const result = await worldSyncClientV301.pull(key, request, config.campaignId, { force: options.force, retryPending: options.retryPending });
    if (result) return result;
  }
  const record = (await pocketbaseList(config, 'snapshot', {
    filter: pocketbaseEq('campaignId', config.campaignId), perPage: 1,
    ...(options.includePayload === false ? { fields: 'id,campaignId,revision,updated,updatedBy,clientUpdatedAt' } : {})
  }))[0] || null;
  const remote = normalizePocketBaseSnapshotRecord(record);
  if (!remote) return { ok: true, exists: false, remote: null };
  if (options.includePayload === false) {
    remote.world = null;
    remote.state = null;
  }
  return { ok: true, exists: true, remote };
}

async function pushPocketBaseSnapshot(config = {}, payload = {}) {
  if (playerSessionV212 && pocketbaseCollection(config, 'snapshot') === DEFAULT_SYNC_TABLE) {
    const { key, request } = worldSyncRequestV301(config);
    const result = await worldSyncClientV301.push(key, request, config.campaignId, payload, crypto.randomUUID());
    if (result) return result;
  }
  const now = new Date().toISOString();
  const actor = String(payload.updatedBy || config.deviceLabel || 'unknown-device').trim() || 'unknown-device';
  const expectedRevision = Number.isFinite(Number(payload.baseRevision)) ? Number(payload.baseRevision) : 0;
  const remoteInfo = await fetchPocketBaseSnapshot(config, { includePayload: false });
  const collection = encodePathPart(pocketbaseCollection(config, 'snapshot'));
  if (!remoteInfo.exists) {
    return {
      ok: false,
      status: 'remote-empty-protected',
      message: 'Облачный снимок кампании отсутствует. Автоматическая загрузка данных из установщика запрещена'
    };
  }
  if (Number(remoteInfo.remote?.revision || 0) !== expectedRevision) {
    return { ok: false, status: 'conflict', message: 'В PocketBase есть более новая ревизия данных', remote: remoteInfo.remote };
  }
  const nextRevision = expectedRevision + 1;
  const record = await pocketbaseFetch(config, `/api/collections/${collection}/records/${encodePathPart(remoteInfo.remote._id)}`, {
    method: 'PATCH',
    json: {
      revision: nextRevision,
      updatedBy: actor,
      clientUpdatedAt: payload.clientUpdatedAt || now,
      worldJson: payload.world || {},
      stateJson: payload.state || {}
    }
  });
  return { ok: true, status: 'updated', remote: normalizePocketBaseSnapshotRecord(record) };
}

function normalizePocketBasePlayerRecord(record = {}) {
  if (!record) return null;
  const player = sanitizePlayerObject(record.playerJson || {});
  const deletedAt = record.deletedAt || (player.__deleted ? record.updated || null : null);
  const segments = splitPlayerState(player, { privateState: player.private_state_json || {}, deleted: Boolean(deletedAt) });
  return {
    _id: record.id,
    campaignId: record.campaignId,
    playerId: record.playerId,
    player_id: record.playerId,
    version: Number(record.version || 0),
    updatedAt: record.updated || null,
    updatedBy: record.updatedBy || null,
    clientUpdatedAt: record.clientUpdatedAt || null,
    deletedAt,
    player,
    profile_json: segments.profile_json,
    inventory_json: segments.inventory_json,
    private_state_json: segments.private_state_json
  };
}

async function fetchPocketBasePlayerRows(config = {}, options = {}) {
  const filters = [pocketbaseEq('campaignId', config.campaignId)];
  if (options.playerId) filters.push(pocketbaseEq('playerId', options.playerId));
  if (options.since) filters.push(`updated>="${pocketbaseFilterValue(options.since)}"`);
  const rows = await pocketbaseList(config, 'players', { filter: pocketbaseAnd(...filters), sort: 'updated,playerId', perPage: Math.max(1, Math.min(5000, Number(options.limit || 500))) });
  return rows.map(normalizePocketBasePlayerRecord).filter(Boolean);
}

async function fetchPocketBasePlayerRow(config = {}, playerId = '') {
  const rows = await fetchPocketBasePlayerRows(config, { playerId, limit: 1 });
  return rows[0] || null;
}

async function fetchPocketBaseCharacterApplications(config = {}) {
  const payload = await pocketbaseFetch(config, '/api/grpgi/character-applications', {
    query: { campaignId: config.campaignId }
  });
  if (!payload?.ok || !Array.isArray(payload.rows)) throw new Error(payload?.message || 'Серверный журнал анкет недоступен');
  return payload.rows.map(normalizePocketBasePlayerRecord).filter(row => row?.player_id && String(row?.profile_json?.approvalStatus || '').toLowerCase() === 'pending');
}

async function submitPocketBaseCharacterApplication(config = {}, payload = {}) {
  const row = normalizePlayerRowPayload(payload);
  const response = await pocketbaseFetch(config, '/api/grpgi/character-applications/submit', {
    method: 'POST',
    json: {
      campaignId: config.campaignId,
      playerId: row.player_id,
      version: 1,
      updatedBy: row.updatedBy || config.deviceLabel || 'desktop-registration',
      clientUpdatedAt: row.clientUpdatedAt || new Date().toISOString(),
      playerJson: row.player
    }
  });
  if (!response?.ok || !response?.row) throw new Error(response?.message || 'Сервер не подтвердил сохранение анкеты');
  const accepted = normalizePocketBasePlayerRecord(response.row);
  const acceptedPlayerId = String(accepted?.player_id || '').trim();
  if (!acceptedPlayerId || accepted?.deletedAt || accepted?.player?.__deleted) throw new Error('Сервер вернул скрытую или некорректную анкету');
  const confirmedRows = await fetchPocketBaseCharacterApplications(config);
  const confirmed = confirmedRows.find(item => String(item.player_id || '') === acceptedPlayerId);
  if (!confirmed) throw new Error('Анкета создана, но не появилась в серверном журнале ДМа');
  return confirmed;
}

async function reviewPocketBaseCharacterApplication(config = {}, payload = {}) {
  const playerId = String(payload.playerId || payload.player_id || '').trim();
  const status = String(payload.status || '').trim().toLowerCase();
  if (!playerId || !['approved', 'rejected'].includes(status)) throw new Error('Некорректное решение по анкете');
  const response = await pocketbaseFetch(config, '/api/grpgi/character-applications/review', {
    method: 'POST',
    json: {
      campaignId: config.campaignId,
      playerId,
      status,
      reviewedBy: String(payload.reviewedBy || 'gm'),
      updatedBy: String(payload.updatedBy || config.deviceLabel || 'desktop-gm')
    }
  });
  if (!response?.ok || !response?.row) throw new Error(response?.message || 'Сервер не подтвердил решение по анкете');
  return normalizePocketBasePlayerRecord(response.row);
}

function mergePocketBasePlayerPatch(remotePlayer = {}, patchPlayer = {}) {
  const remote = sanitizePlayerObject(remotePlayer);
  const patch = sanitizePlayerObject(patchPlayer);
  const merged = { ...remote, ...patch };
  if (!Object.prototype.hasOwnProperty.call(patch, 'inventory') && Object.prototype.hasOwnProperty.call(remote, 'inventory')) merged.inventory = remote.inventory;
  return merged;
}

async function writePocketBasePlayerRow(config = {}, payload = {}, options = {}) {
  if(payload.lootTransferV137&&String(payload.lootTransferV137.campaignId||'')!==String(config.campaignId||''))return{ok:false,status:'error',message:'Кампания изменилась. Восстановите подключение, с которым начата передача добычи.'};
  if(payload.creditGrantV138&&String(payload.creditGrantV138.campaignId||'')!==String(config.campaignId||''))return{ok:false,status:'error',message:'Кампания изменилась. Восстановите подключение, с которым начата выдача денег.'};
  const playerId = String(payload.player_id || payload.playerId || payload.id || '').trim();
  if (!playerId) throw new Error('player_id is required');
  // Do not normalize a patch into a full player: omitted inventory must stay omitted.
  const player = sanitizePlayerObject(payload.player_json || payload.player || payload.data || payload.entity || {});
  const route=payload.creditGrantV138?'/api/grpgi/auth-v212/credits/grant':payload.lootTransferV137?'/api/grpgi/loot/transfer':'/api/grpgi/players/mutate';
  const result = await pocketbaseFetch(config, route, {
    method: 'POST',
    json: {
      campaignId: config.campaignId, playerId,
      player, basePlayer: payload.basePlayer,
      ...(payload.lootTransferV137 ? {lootTransferV137:payload.lootTransferV137} : {}),
      ...(payload.creditGrantV138 ? {creditGrantV138:payload.creditGrantV138} : {}),
      baseVersion: Number(payload.baseVersion ?? payload.version ?? 0),
      operationId: payload.operationId || require('./renderer/player-sync-core.js').operationId(),
      create: !options.patchOnly, deleted: Boolean(options.deleted),
      updatedBy: payload.updatedBy || payload.updated_by || config.deviceLabel || 'desktop',
      clientUpdatedAt: payload.clientUpdatedAt || new Date().toISOString()
    }
  });
  return { ...result, row: result?.row ? normalizePocketBasePlayerRecord(result.row) : null,
    remote: result?.remote ? normalizePocketBasePlayerRecord(result.remote) : null };
}

function pocketBaseMessageFromChatRow(row = {}, config = {}) {
  const normalized = normalizeChatRowInput(row);
  return {
    campaignId: config.campaignId,
    messageId: normalized.message_id,
    kind: normalized.kind,
    threadKey: normalized.thread_key,
    senderType: normalized.sender_type,
    senderId: normalized.sender_id,
    recipientPlayerId: normalized.recipient_player_id,
    npcId: normalized.npc_id,
    directA: normalized.direct_a,
    directB: normalized.direct_b,
    authorLabel: normalized.author_label,
    bodyHtml: normalized.body_html,
    clientCreatedAt: normalized.created_at,
    editedAt: normalized.edited_at,
    deletedAt: normalized.deleted_at,
    clientUpdatedAt: normalized.client_updated_at || normalized.updated_at
  };
}

function normalizePocketBaseChatRecord(record = {}) {
  if (!record) return null;
  return {
    id: record.id,
    campaign_id: record.campaignId,
    message_id: record.messageId,
    kind: record.kind || 'direct',
    thread_key: record.threadKey || '',
    sender_type: record.senderType || 'player',
    sender_id: record.senderId || null,
    recipient_player_id: record.recipientPlayerId || null,
    npc_id: record.npcId || null,
    direct_a: record.directA || null,
    direct_b: record.directB || null,
    author_label: record.authorLabel || null,
    body_html: record.bodyHtml || '',
    created_at: record.clientCreatedAt || record.created || record.updated || null,
    edited_at: record.editedAt || null,
    deleted_at: record.deletedAt || null,
    updated_at: record.updated || record.clientUpdatedAt || null,
    client_updated_at: record.clientUpdatedAt || record.updated || null
  };
}

async function fetchPocketBaseChatRows(config = {}, options = {}) {
  const filters = [pocketbaseEq('campaignId', config.campaignId)];
  if (options.threadKey) filters.push(pocketbaseEq('threadKey', options.threadKey));
  if (options.since) filters.push(`updated>="${pocketbaseFilterValue(options.since)}"`);
  const rows = await pocketbaseList(config, 'chat', { filter: pocketbaseAnd(...filters), sort: 'updated,messageId', perPage: Math.max(1, Math.min(10000, Number(options.limit || 1000))) });
  return rows.map(normalizePocketBaseChatRecord).filter(Boolean);
}

async function upsertPocketBaseChatRow(config = {}, payload = {}) {
  const row = pocketBaseMessageFromChatRow(payload, config);
  const collection = encodePathPart(pocketbaseCollection(config, 'chat'));
  const existing = await pocketbaseFirst(config, 'chat', pocketbaseAnd(pocketbaseEq('campaignId', config.campaignId), pocketbaseEq('messageId', row.messageId)));
  const method = existing?.id ? 'PATCH' : 'POST';
  const path = existing?.id ? `/api/collections/${collection}/records/${encodePathPart(existing.id)}` : `/api/collections/${collection}/records`;
  const record = await pocketbaseFetch(config, path, { method, json: row });
  return normalizePocketBaseChatRecord(record);
}

async function upsertPocketBaseChatRows(config = {}, rows = []) {
  const result = [];
  for (const row of rows) result.push(await upsertPocketBaseChatRow(config, row));
  return result.filter(Boolean);
}

function normalizePocketBaseCombatRecord(record = {}) {
  if (!record) return null;
  return {
    _id: record.id,
    campaignId: record.campaignId,
    revision: Number(record.revision || 0),
    updatedAt: record.updated || null,
    updatedBy: record.updatedBy || null,
    clientUpdatedAt: record.clientUpdatedAt || null,
    activeSceneId: String(record.activeSceneId || '').trim(),
    scene: record.sceneJson || {},
    runtime: record.runtimeJson || {}
  };
}

async function fetchPocketBaseCombatRuntime(config = {}) {
  const record = await pocketbaseFirst(config, 'combat', pocketbaseEq('campaignId', config.campaignId));
  return normalizePocketBaseCombatRecord(record);
}

async function pushPocketBaseCombatRuntime(config = {}, payload = {}) {
  const normalized = await normalizeCombatPublishPayloadImages(config, payload);
  const now = new Date().toISOString();
  const actor = String(normalized.updatedBy || config.deviceLabel || 'unknown-device').trim() || 'unknown-device';
  const expectedRevision = Number.isFinite(Number(normalized.baseRevision)) ? Number(normalized.baseRevision) : 0;
  const current = await fetchPocketBaseCombatRuntime(config);
  const collection = encodePathPart(pocketbaseCollection(config, 'combat'));
  const writeRow = {
    campaignId: config.campaignId,
    updatedBy: actor,
    clientUpdatedAt: normalized.clientUpdatedAt || now,
    activeSceneId: String(normalized.active_scene_id || normalized.activeSceneId || normalized.scene_json?.id || '').trim(),
    sceneJson: normalized.scene_json || normalized.scene || {},
    runtimeJson: normalized.runtime_json || normalized.runtime || {}
  };
  if (!current) {
    if (expectedRevision !== 0) return { ok: false, status: 'conflict', message: 'Combat runtime already changed remotely', remote: null };
    const record = await pocketbaseFetch(config, `/api/collections/${collection}/records`, { method: 'POST', json: { ...writeRow, revision: 1 } });
    return { ok: true, status: 'inserted', row: normalizePocketBaseCombatRecord(record) };
  }
  if (current.revision !== expectedRevision) return { ok: false, status: 'conflict', message: 'Combat runtime has newer remote version', remote: current };
  const record = await pocketbaseFetch(config, `/api/collections/${collection}/records/${encodePathPart(current._id)}`, { method: 'PATCH', json: { ...writeRow, revision: expectedRevision + 1 } });
  return { ok: true, status: 'updated', row: normalizePocketBaseCombatRecord(record) };
}

const pocketbaseAssetUploadPromises = new Map();
const pocketbaseAssetFailureCache = new Map();
const POCKETBASE_ASSET_FAILURE_COOLDOWN_MS = 60 * 1000;

function pocketbaseAssetPublicUrl(config = {}, collection = '', record = {}, fallbackFileName = '') {
  const fileName = String(record?.file || fallbackFileName || '').trim();
  if (!record?.id || !fileName) return '';
  return `${getPocketBaseBaseUrl(config)}/api/files/${encodePathPart(collection)}/${encodePathPart(record.id)}/${encodeURIComponent(fileName)}`;
}

function deterministicPocketBaseAssetPath(config = {}, options = {}, digest = '', ext = 'png') {
  const campaign = sanitizeFileStem(config.campaignId || 'campaign');
  const section = sanitizeFileStem(options.section || 'misc');
  const entityId = sanitizeFileStem(options.entityId || options.preferredStem || 'asset');
  const stem = sanitizeFileStem(options.preferredStem || options.entityName || entityId || 'asset');
  return `${campaign}/${section}/${entityId}/${digest.slice(0, 32)}_${stem}.${sanitizeFileStem(ext || 'png') || 'png'}`;
}

function pocketbaseUploadLimitMessage(error) {
  const message = String(error?.message || error || '');
  if (!/HTTP\s*413|payload too large|request entity too large|file too large/i.test(message)) return message;
  return 'HTTP 413: запрос с файлом отклонён до проверки поля PocketBase. Проверьте лимит reverse proxy/CDN (Caddy, Nginx или Cloudflare) и фактический размер multipart-запроса.';
}

async function uploadImageSourceToPocketBase(config = {}, source = '', options = {}) {
  if (!source) return { ok: false, message: 'Empty image source' };
  if (!config.enabled) return { ok: false, message: 'Sync disabled' };
  const kind = imageSourceKind(source);
  if (kind === 'http-url') return { ok: true, url: source, publicUrl: source, storagePath: options.storagePath || null, skipped: true };

  const contentType = inferImageContentType(source);
  const ext = extensionFromContentType(contentType) || extensionFromPathLike(source);
  const prepared = await materializeImageSource(source, { ext });
  try {
    const digest = await hashFileSha256(prepared.filePath);
    const storagePath = options.storagePath || deterministicPocketBaseAssetPath(config, options, digest, ext);
    const collection = pocketbaseCollection(config, 'assets');
    const uploadKey = [getPocketBaseBaseUrl(config), collection, config.campaignId, storagePath].join('|');

    const cachedFailure = pocketbaseAssetFailureCache.get(uploadKey);
    if (cachedFailure && Date.now() - cachedFailure.at < POCKETBASE_ASSET_FAILURE_COOLDOWN_MS) throw new Error(cachedFailure.message);
    pocketbaseAssetFailureCache.delete(uploadKey);
    if (pocketbaseAssetUploadPromises.has(uploadKey)) return pocketbaseAssetUploadPromises.get(uploadKey);

    const task = (async () => {
      const existing = await pocketbaseFirst(config, 'assets', pocketbaseAnd(
        pocketbaseEq('campaignId', config.campaignId),
        pocketbaseEq('assetPath', storagePath)
      ));
      if (existing?.id && existing?.file) {
        const publicUrl = pocketbaseAssetPublicUrl(config, collection, existing, path.basename(storagePath));
        return { ok: true, bucket: collection, storagePath, publicUrl, url: publicUrl || source, contentType, reused: true, recordId: existing.id };
      }

      try {
        const record = await pocketbaseStreamMultipart(config, `/api/collections/${encodePathPart(collection)}/records`, {
          campaignId: config.campaignId,
          section: String(options.section || 'misc'),
          entityId: String(options.entityId || options.preferredStem || 'asset'),
          assetPath: storagePath,
          clientUpdatedAt: new Date().toISOString()
        }, {
          filePath: prepared.filePath,
          fileName: path.basename(storagePath),
          contentType,
          size: prepared.size
        });
        const publicUrl = pocketbaseAssetPublicUrl(config, collection, record, path.basename(storagePath));
        pocketbaseAssetFailureCache.delete(uploadKey);
        return { ok: true, bucket: collection, storagePath, publicUrl, url: publicUrl || source, contentType, recordId: record?.id || null };
      } catch (error) {
        try {
          const recovered = await pocketbaseFirst(config, 'assets', pocketbaseAnd(
            pocketbaseEq('campaignId', config.campaignId),
            pocketbaseEq('assetPath', storagePath)
          ));
          if (recovered?.id && recovered?.file) {
            const publicUrl = pocketbaseAssetPublicUrl(config, collection, recovered, path.basename(storagePath));
            return { ok: true, bucket: collection, storagePath, publicUrl, url: publicUrl || source, contentType, recovered: true, recordId: recovered.id };
          }
        } catch {}
        const normalizedMessage = pocketbaseUploadLimitMessage(error);
        pocketbaseAssetFailureCache.set(uploadKey, { at: Date.now(), message: normalizedMessage });
        throw new Error(normalizedMessage);
      }
    })().finally(() => pocketbaseAssetUploadPromises.delete(uploadKey));

    pocketbaseAssetUploadPromises.set(uploadKey, task);
    return await task;
  } finally {
    if (prepared.cleanup) fs.promises.rm(prepared.filePath, { force: true }).catch(() => {});
  }
}


function broadcastUpdaterStatus(patch = {}) {
  updaterLatestStatus = {
    ...updaterLatestStatus,
    ...patch,
    packaged: app.isPackaged,
    available: Boolean(autoUpdater),
    currentVersion: app.getVersion(),
    updatedAt: new Date().toISOString()
  };
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win?.isDestroyed()) win.webContents.send('updater:status', updaterLatestStatus);
    } catch {}
  }
  return updaterLatestStatus;
}

function setupAutoUpdater() {
  if (updaterConfigured) return;
  updaterConfigured = true;
  if (!autoUpdater) {
    broadcastUpdaterStatus({
      status: 'unavailable',
      message: `electron-updater не установлен: ${updaterLoadError?.message || 'module not found'}`
    });
    return;
  }

  try {
    autoUpdater.setFeedURL({ provider: 'generic', url: DESKTOP_UPDATE_FEED_URL, channel: 'latest' });
  } catch (error) {
    updaterConfigurationError = error;
    broadcastUpdaterStatus({
      status: 'error',
      mandatory: app.isPackaged,
      verified: !app.isPackaged,
      message: `Не удалось настроить сервер обновлений: ${error?.message || String(error)}`
    });
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = console;

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdaterStatus({ status: 'checking', mandatory: true, verified: false, message: 'Проверка обязательного обновления...' });
  });
  autoUpdater.on('update-available', info => {
    broadcastUpdaterStatus({
      status: 'available',
      version: info?.version || '',
      releaseName: info?.releaseName || '',
      releaseDate: info?.releaseDate || '',
      mandatory: true,
      verified: false,
      message: `Доступна версия ${info?.version || ''}`.trim()
    });
  });
  autoUpdater.on('update-not-available', info => {
    broadcastUpdaterStatus({
      status: 'none',
      version: info?.version || app.getVersion(),
      mandatory: true,
      verified: true,
      message: 'Обновлений нет'
    });
    void setupStartupNetworkRealtime().catch(error => {
      debugLog('NETWORK_REALTIME_AFTER_UPDATE_CHECK_FAILED', { message: error?.message || String(error) });
    });
  });
  autoUpdater.on('download-progress', progress => {
    broadcastUpdaterStatus({
      status: 'downloading',
      percent: Number(progress?.percent || 0),
      transferred: Number(progress?.transferred || 0),
      total: Number(progress?.total || 0),
      bytesPerSecond: Number(progress?.bytesPerSecond || 0),
      mandatory: true,
      verified: false,
      message: `Скачивание обновления: ${Math.round(Number(progress?.percent || 0))}%`
    });
  });
  autoUpdater.on('update-downloaded', info => {
    broadcastUpdaterStatus({
      status: 'downloaded',
      version: info?.version || '',
      mandatory: true,
      verified: false,
      message: 'Обновление загружено. Для продолжения требуется установка.'
    });
  });
  autoUpdater.on('error', error => {
    broadcastUpdaterStatus({
      status: 'error',
      mandatory: true,
      verified: false,
      message: error?.message || String(error)
    });
  });

  broadcastUpdaterStatus({
    status: app.isPackaged ? 'ready' : 'dev',
    mandatory: app.isPackaged,
    verified: !app.isPackaged,
    message: app.isPackaged ? 'Подготовка обязательной проверки версии...' : 'Проверка версии отключена в режиме разработки'
  });
}

async function checkForUpdatesSafe(manual = false) {
  setupAutoUpdater();
  if (!autoUpdater) return broadcastUpdaterStatus({ status: 'unavailable', message: 'electron-updater не установлен' });
  if (updaterConfigurationError) {
    return broadcastUpdaterStatus({ status: 'error', mandatory: app.isPackaged, verified: !app.isPackaged, message: updaterConfigurationError.message });
  }
  if (!app.isPackaged) {
    return broadcastUpdaterStatus({ status: 'dev', mandatory: false, verified: true, message: '' });
  }
  try {
    broadcastUpdaterStatus({
      status: 'checking',
      mandatory: true,
      verified: false,
      message: manual ? 'Повторная проверка версии на сайте...' : 'Проверка версии на сайте при запуске...'
    });
    await autoUpdater.checkForUpdates();
    return updaterLatestStatus;
  } catch (error) {
    return broadcastUpdaterStatus({ status: 'error', message: error?.message || String(error) });
  }
}

async function downloadUpdateSafe() {
  setupAutoUpdater();
  if (!autoUpdater) return broadcastUpdaterStatus({ status: 'unavailable', message: 'electron-updater не установлен' });
  if (updaterConfigurationError) {
    return broadcastUpdaterStatus({ status: 'error', mandatory: app.isPackaged, verified: !app.isPackaged, message: updaterConfigurationError.message });
  }
  if (!app.isPackaged) return broadcastUpdaterStatus({ status: 'dev', message: 'Скачивание работает только в собранном приложении' });
  try {
    broadcastUpdaterStatus({ status: 'downloading', percent: 0, message: 'Запуск скачивания обновления...' });
    await autoUpdater.downloadUpdate();
    return updaterLatestStatus;
  } catch (error) {
    return broadcastUpdaterStatus({ status: 'error', message: error?.message || String(error) });
  }
}
let mainWindow = null;
let playerDisplayWindow = null;
let playerDisplayMirrorState = { mode: '', eraTheme: 'technological', graphicsMode: 'full', activeSceneId: '', activeRegionMapId: '', cameraByScene: {}, combatSnapshot: null, regionCamera: null, regionDisplay: null, regionRuntime: null, selectedRegionTokenId: '', updatedAt: null };
let updaterConfigured = false;
let updaterConfigurationError = null;
let updaterLatestStatus = {
  status: 'idle',
  packaged: app.isPackaged,
  available: Boolean(autoUpdater),
  mandatory: app.isPackaged,
  verified: !app.isPackaged,
  message: ''
};

function broadcastCombatRuntimeEvent(payload = {}) {
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win?.isDestroyed()) win.webContents.send('combat:runtime:event', payload);
    } catch {}
  }
}

function broadcastChatRealtimeEvent(payload = {}) {
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win?.isDestroyed()) win.webContents.send('chat:remote:event', payload);
    } catch {}
  }
}

function broadcastWorldSnapshotRealtimeEvent(payload = {}) {
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win?.isDestroyed()) win.webContents.send('sync:snapshot:event', payload);
    } catch {}
  }
}

let networkRealtimeSignatureV303 = '';
let networkRealtimeSetupV303 = Promise.resolve();
async function setupNetworkRealtime(config = {}) {
  const pending = networkRealtimeSetupV303.catch(() => {}).then(async () => {
    const signature = JSON.stringify([config.enabled, config.provider, config.url, config.campaignId, config.tableName, config.playerTableName, config.chatTableName, config.combatRuntimeTableName, playerSessionV212]);
    const active = isPocketBaseSyncConfig(config) ? pocketbaseRealtime : selfhostRealtime;
    if (signature === networkRealtimeSignatureV303 && active?.abortController && !active.abortController.signal.aborted) return;
    await Promise.allSettled([teardownSelfhostRealtime(), teardownPocketBaseRealtime()]);
    networkRealtimeSignatureV303 = '';
    if (!config?.enabled) return;
    if (isSelfhostSyncConfig(config)) await setupSelfhostRealtime(config);
    else if (isPocketBaseSyncConfig(config)) await setupPocketBaseRealtime(config);
    else throw new Error('Неподдерживаемый провайдер синхронизации');
    networkRealtimeSignatureV303 = signature;
  });
  networkRealtimeSetupV303 = pending;
  return pending;
}

let startupNetworkRealtimeStarted = false;
async function setupStartupNetworkRealtime() {
  if (startupNetworkRealtimeStarted) return;
  startupNetworkRealtimeStarted = true;
  try {
    const syncConfig = await loadSyncConfig();
    await setupNetworkRealtime(syncConfig);
  } catch (error) {
    startupNetworkRealtimeStarted = false;
    throw error;
  }
}

async function teardownNetworkRealtime() {
  await Promise.allSettled([teardownSelfhostRealtime(), teardownPocketBaseRealtime()]);
}

function sanitizePlayerObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

function sanitizeInventoryArray(value) {
  return Array.isArray(value) ? value.map(item => (item && typeof item === 'object' ? { ...item } : item)).filter(Boolean) : [];
}

function combineSegmentedPlayerState(row = {}) {
  const profile = sanitizePlayerObject(row.profile_json || row.profile || row.player_json || row.player || {});
  const privateState = sanitizePlayerObject(row.private_state_json || row.privateState || {});
  const inventory = sanitizeInventoryArray(row.inventory_json || row.inventory || []);
  const merged = { ...profile, ...privateState };
  merged.inventory = inventory;
  if (privateState.__deleted) merged.__deleted = true;
  return merged;
}

function splitPlayerState(player = {}, options = {}) {
  const source = sanitizePlayerObject(player);
  const inventory = sanitizeInventoryArray(source.inventory);
  const privateState = sanitizePlayerObject(options.privateState || source.private_state_json || {});
  if (options.deleted) privateState.__deleted = true;
  const profile = { ...source };
  delete profile.inventory;
  delete profile.private_state_json;
  delete profile.profile_json;
  delete profile.inventory_json;
  return {
    profile_json: profile,
    inventory_json: inventory,
    private_state_json: privateState
  };
}

function normalizePlayerRowPayload(payload = {}) {
  const playerId = String(payload.player_id || payload.playerId || payload.id || '').trim();
  if (!playerId) throw new Error('player_id is required');
  const basePlayer = payload.player_json || payload.player || payload.data || payload.entity || {};
  const segments = splitPlayerState(basePlayer, {
    privateState: payload.private_state_json || payload.privateState || null,
    deleted: Boolean(payload.deleted || payload.deleted_at || payload.deletedAt)
  });
  return {
    player_id: playerId,
    player: combineSegmentedPlayerState({
      profile_json: segments.profile_json,
      inventory_json: segments.inventory_json,
      private_state_json: segments.private_state_json
    }),
    profile_json: segments.profile_json,
    inventory_json: segments.inventory_json,
    private_state_json: segments.private_state_json,
    version: Number.isFinite(Number(payload.version)) ? Number(payload.version) : null,
    baseVersion: Number.isFinite(Number(payload.baseVersion)) ? Number(payload.baseVersion) : (Number.isFinite(Number(payload.version)) ? Number(payload.version) : 0),
    updatedBy: String(payload.updated_by || payload.updatedBy || '').trim() || null,
    clientUpdatedAt: payload.client_updated_at || payload.clientUpdatedAt || null,
    deletedAt: payload.deleted_at || payload.deletedAt || (segments.private_state_json?.__deleted ? new Date().toISOString() : null)
  };
}

async function fetchRemotePlayerRows(config = {}, options = {}) {
  if (isPocketBaseSyncConfig(config)) return fetchPocketBasePlayerRows(config, options);
  if (isSelfhostSyncConfig(config)) {
    const result = await selfhostFetch(config, selfhostPlayersPath(config), { query: { since: options.since || '', limit: options.limit || 500, playerId: options.playerId || '' } });
    if (!result?.ok) throw new Error(result?.message || 'Self-host players pull failed');
    return Array.isArray(result.rows) ? result.rows : [];
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function fetchRemotePlayerRow(config = {}, playerId = '') {
  const rows = await fetchRemotePlayerRows(config, { playerId, limit: 1 });
  return rows[0] || null;
}



async function pushRemotePlayerRow(config = {}, payload = {}) {
  if (isPocketBaseSyncConfig(config)) return writePocketBasePlayerRow(config, payload, { patchOnly: false, deleted: false });
  if (isSelfhostSyncConfig(config)) {
    const row = normalizePlayerRowPayload(payload);
    const result = await selfhostFetch(config, selfhostPlayersPath(config, row.player_id), {
      method: 'PUT',
      json: {
        playerId: row.player_id,
        baseVersion: row.baseVersion,
        player: row.player,
        private_state_json: row.private_state_json,
        updatedBy: row.updatedBy || config.deviceLabel || 'unknown-device',
        clientUpdatedAt: row.clientUpdatedAt || new Date().toISOString()
      }
    });
    return result;
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function patchRemotePlayerRow(config = {}, payload = {}) {
  if(payload.lootTransferV137&&!isPocketBaseSyncConfig(config))return {ok:false,status:"unsupported",message:"Для передачи добычи требуется сервер PocketBase с модулем 1.0.137."};
  if(payload.creditGrantV138&&!isPocketBaseSyncConfig(config))return {ok:false,status:"unsupported",message:"Для безопасной выдачи денег требуется сервер PocketBase с модулем 1.0.138."};
  if (isPocketBaseSyncConfig(config)) return writePocketBasePlayerRow(config, payload, { patchOnly: true, deleted: false });
  if (isSelfhostSyncConfig(config)) {
    const playerId = String(payload.player_id || payload.playerId || payload.id || '').trim();
    if (!playerId) throw new Error('player_id is required');
    const baseVersion = Number.isFinite(Number(payload.baseVersion)) ? Number(payload.baseVersion) : (Number.isFinite(Number(payload.version)) ? Number(payload.version) : 0);
    const result = await selfhostFetch(config, selfhostPlayersPath(config, playerId), {
      method: 'PATCH',
      json: {
        playerId,
        baseVersion,
        player: payload.player || payload.player_json || payload.data || payload.entity || {},
        private_state_json: payload.private_state_json || payload.privateState || {},
        updatedBy: payload.updatedBy || payload.updated_by || config.deviceLabel || 'unknown-device',
        clientUpdatedAt: payload.clientUpdatedAt || payload.client_updated_at || new Date().toISOString()
      }
    });
    return result;
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function deleteRemotePlayerRow(config = {}, payload = {}) {
  if (isPocketBaseSyncConfig(config)) return writePocketBasePlayerRow(config, { ...payload, player_json: { id: payload?.player_id || payload?.playerId || payload?.id || '', __deleted: true } }, { patchOnly: true, deleted: true });
  if (isSelfhostSyncConfig(config)) {
    const row = normalizePlayerRowPayload(payload);
    const result = await selfhostFetch(config, selfhostPlayersPath(config, row.player_id), {
      method: 'DELETE',
      json: {
        playerId: row.player_id,
        baseVersion: row.baseVersion,
        updatedBy: row.updatedBy || config.deviceLabel || 'unknown-device',
        clientUpdatedAt: row.clientUpdatedAt || new Date().toISOString()
      }
    });
    return result;
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

function normalizeChatRowInput(payload = {}) {
  const kind = String(payload.kind || '').trim() === 'npc' ? 'npc' : 'direct';
  const messageId = String(payload.message_id || payload.messageId || '').trim();
  if (!messageId) throw new Error('chat message_id is required');
  const createdAt = payload.created_at || payload.createdAt || new Date().toISOString();
  const updatedAt = payload.updated_at || payload.updatedAt || payload.client_updated_at || payload.clientUpdatedAt || new Date().toISOString();
  const row = {
    message_id: messageId,
    kind,
    thread_key: String(payload.thread_key || payload.threadKey || '').trim(),
    sender_type: String(payload.sender_type || payload.senderType || '').trim() || 'player',
    sender_id: payload.sender_id != null ? String(payload.sender_id) : (payload.senderId != null ? String(payload.senderId) : null),
    recipient_player_id: payload.recipient_player_id != null ? String(payload.recipient_player_id) : (payload.recipientPlayerId != null ? String(payload.recipientPlayerId) : null),
    npc_id: payload.npc_id != null ? String(payload.npc_id) : (payload.npcId != null ? String(payload.npcId) : null),
    direct_a: payload.direct_a != null ? String(payload.direct_a) : (payload.directA != null ? String(payload.directA) : null),
    direct_b: payload.direct_b != null ? String(payload.direct_b) : (payload.directB != null ? String(payload.directB) : null),
    author_label: String(payload.author_label || payload.authorLabel || '').trim() || null,
    body_html: String(payload.body_html || payload.bodyHtml || payload.text || '').trim(),
    created_at: createdAt,
    edited_at: payload.edited_at || payload.editedAt || null,
    deleted_at: payload.deleted_at || payload.deletedAt || null,
    updated_at: updatedAt,
    client_updated_at: payload.client_updated_at || payload.clientUpdatedAt || updatedAt
  };
  if (!row.thread_key) {
    row.thread_key = kind === 'npc'
      ? `${row.npc_id || ''}__${row.recipient_player_id || ''}`
      : [String(row.direct_a || ''), String(row.direct_b || '')].sort().join('__');
  }
  return row;
}

async function fetchRemoteChatRows(config = {}, options = {}) {
  if (isPocketBaseSyncConfig(config)) return fetchPocketBaseChatRows(config, options);
  if (isSelfhostSyncConfig(config)) {
    const result = await selfhostFetch(config, selfhostChatPath(config), { query: { since: options.since || '', limit: options.limit || 1000, threadKey: options.threadKey || '' } });
    if (!result?.ok) throw new Error(result?.message || 'Self-host chat pull failed');
    return Array.isArray(result.rows) ? result.rows : [];
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function upsertRemoteChatRow(config = {}, payload = {}) {
  if (isPocketBaseSyncConfig(config)) return upsertPocketBaseChatRow(config, payload);
  if (isSelfhostSyncConfig(config)) {
    const result = await selfhostFetch(config, selfhostChatPath(config), { method: 'POST', json: payload });
    if (!result?.ok) throw new Error(result?.message || 'Self-host chat upsert failed');
    return result.row || payload;
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function upsertRemoteChatRows(config = {}, rows = []) {
  if (!Array.isArray(rows) || !rows.length) return [];
  if (isPocketBaseSyncConfig(config)) return upsertPocketBaseChatRows(config, rows);
  if (isSelfhostSyncConfig(config)) {
    const result = await selfhostFetch(config, selfhostChatPath(config, 'batch'), { method: 'POST', json: { rows } });
    if (!result?.ok) throw new Error(result?.message || 'Self-host chat batch upsert failed');
    return Array.isArray(result.rows) ? result.rows : rows;
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function fetchRemoteSnapshot(config = {}, options = {}) {
  if (isPocketBaseSyncConfig(config)) return fetchPocketBaseSnapshot(config, options);
  if (isSelfhostSyncConfig(config)) {
    return selfhostFetch(config, selfhostSnapshotPath(config), { query: { includePayload: options.includePayload === false ? '0' : '1' } });
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function pushRemoteSnapshot(config = {}, payload = {}) {
  if (isPocketBaseSyncConfig(config)) return pushPocketBaseSnapshot(config, payload);
  if (isSelfhostSyncConfig(config)) {
    return selfhostFetch(config, selfhostSnapshotPath(config), {
      method: 'POST',
      json: {
        world: payload.world || {},
        state: payload.state || {},
        baseRevision: payload.baseRevision,
        updatedBy: payload.updatedBy || config.deviceLabel || 'unknown-device',
        clientUpdatedAt: payload.clientUpdatedAt || new Date().toISOString()
      }
    });
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function fetchRemoteCombatRuntime(config = {}) {
  if (isPocketBaseSyncConfig(config)) return fetchPocketBaseCombatRuntime(config);
  if (isSelfhostSyncConfig(config)) {
    const result = await selfhostFetch(config, selfhostCombatPath(config));
    if (!result?.ok) throw new Error(result?.message || 'Self-host combat pull failed');
    return result.row || null;
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}

async function pushRemoteCombatRuntime(config = {}, payload = {}) {
  if (isPocketBaseSyncConfig(config)) return pushPocketBaseCombatRuntime(config, payload);
  if (isSelfhostSyncConfig(config)) {
    const normalized = await normalizeCombatPublishPayloadImages(config, payload);
    const result = await selfhostFetch(config, selfhostCombatPath(config), {
      method: 'PUT',
      json: {
        ...normalized,
        updatedBy: normalized.updatedBy || config.deviceLabel || 'unknown-device',
        clientUpdatedAt: normalized.clientUpdatedAt || new Date().toISOString()
      }
    });
    return result;
  }
  throw new Error('Неподдерживаемый провайдер синхронизации');
}


function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    title: 'Galactic RPG Interface',
    backgroundColor: '#04070b',
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      contextIsolation: true,
      sandbox: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  mainWindow = win;
  win.on('closed', () => {
    try { closePlayerDisplayWindow(); } catch {}
    if (mainWindow === win) mainWindow = null;
  });
  win.webContents.on('did-finish-load', () => {
    try { win.webContents.send('updater:status', updaterLatestStatus); } catch {}
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  const shouldOpenDevTools = !app.isPackaged && process.env.ELECTRON_OPEN_DEVTOOLS === '1';
  if (shouldOpenDevTools) {
    win.webContents.openDevTools({ mode: 'detach' });
  }
  return win;
}

function getExternalDisplay() {
  const displays = screen.getAllDisplays();
  if (!displays.length) return null;
  const primaryId = screen.getPrimaryDisplay()?.id;
  return displays.find(display => display.id !== primaryId) || displays[0] || null;
}

function openPlayerDisplayWindow() {
  if (playerDisplayWindow && !playerDisplayWindow.isDestroyed()) {
    playerDisplayWindow.show();
    playerDisplayWindow.focus();
    return playerDisplayWindow;
  }
  const targetDisplay = getExternalDisplay();
  const hasSecondDisplay = Boolean(targetDisplay && screen.getAllDisplays().length > 1);
  const bounds = targetDisplay?.bounds || { x: 120, y: 120, width: 1440, height: 900 };
  playerDisplayWindow = new BrowserWindow({
    x: Number(bounds.x || 0),
    y: Number(bounds.y || 0),
    width: Math.max(960, Number(bounds.width || 1440)),
    height: Math.max(640, Number(bounds.height || 900)),
    backgroundColor: '#02050a',
    autoHideMenuBar: true,
    title: 'Galactic RPG Interface — Player Display',
    frame: false,
    titleBarStyle: 'hidden',
    fullscreen: hasSecondDisplay,
    kiosk: false,
    resizable: true,
    minimizable: false,
    maximizable: !hasSecondDisplay,
    fullscreenable: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  playerDisplayWindow.loadFile(path.join(__dirname, 'renderer', 'player-display.html'));
  playerDisplayWindow.webContents.on('did-finish-load', () => {
    try { playerDisplayWindow?.webContents?.send('display:player:view', playerDisplayMirrorState); } catch {}
  });
  playerDisplayWindow.on('closed', () => { playerDisplayWindow = null; });
  const shouldOpenDevTools = !app.isPackaged && process.env.ELECTRON_OPEN_DEVTOOLS === '1';
  if (shouldOpenDevTools) {
    playerDisplayWindow.webContents.openDevTools({ mode: 'detach' });
  }
  return playerDisplayWindow;
}

function notifyPlayerDisplayDataChanged(kind = 'all') {
  if (!playerDisplayWindow || playerDisplayWindow.isDestroyed()) return;
  try {
    playerDisplayWindow.webContents.send('display:player:data-changed', {
      kind: String(kind || 'all'),
      updatedAt: new Date().toISOString()
    });
  } catch {}
}

function closePlayerDisplayWindow() {
  if (playerDisplayWindow && !playerDisplayWindow.isDestroyed()) {
    playerDisplayWindow.close();
    playerDisplayWindow = null;
    return true;
  }
  return false;
}

let combatLuaPool331;
app.on('before-quit',()=>{combatLuaPool331?.close();combatLuaPool331=null;});
function runCombatLuaWorker(payload = {}, timeoutMs = 750) {
  let serialized = '';
  try { serialized = JSON.stringify(payload || {}); } catch { throw new Error('Контекст Lua не сериализуется'); }
  if (serialized.length > 1500000) throw new Error('Контекст Lua превышает лимит 1,5 МБ');
  if(!combatLuaPool331){
    const bundledWorkerPath = path.join(__dirname, 'lua-sandbox-worker.cjs');
    const unpackedWorkerPath = bundledWorkerPath.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`);
    const workerPath = app.isPackaged && unpackedWorkerPath !== bundledWorkerPath && fs.existsSync(unpackedWorkerPath) ? unpackedWorkerPath : bundledWorkerPath;
    combatLuaPool331=new (require('./combat-lua-pool-v331.cjs').CombatLuaPool331)(workerPath);
  }
  return combatLuaPool331.run(payload || {},timeoutMs);
}

ipcMain.handle('combat:lua:validate', async (_event, payload = {}) => {
  try {
    const result = await runCombatLuaWorker({ ...payload, mode: 'validate', input: payload.input || {} }, 1200);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, message: String(error?.message || error) };
  }
});

ipcMain.handle('combat:lua:runHook', async (_event, payload = {}) => {
  try {
    const result = await runCombatLuaWorker(payload, 750);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, message: String(error?.message || error) };
  }
});

ipcMain.handle('state:load', async () => {
  const file = stateFilePath();
  const backupFile = stateBackupFilePath();
  try {
    if (!fs.existsSync(file) && !fs.existsSync(backupFile)) return null;
    let payload;
    let recovered = false;
    try {
      payload = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    } catch (primaryError) {
      if (!fs.existsSync(backupFile)) throw primaryError;
      payload = JSON.parse(await fs.promises.readFile(backupFile, 'utf8'));
      await writeJsonAtomic(file, payload);
      recovered = true;
      debugLog('STATE_RECOVERED_FROM_BACKUP', { file, backupFile, primaryError: primaryError.message });
    }
    const publicPayload = stripPlayerCredentialsV212(payload);
    if (JSON.stringify(publicPayload) !== JSON.stringify(payload)) await writeJsonAtomic(file, publicPayload);
    payload = publicPayload;
    const migration = await localizeLegacyImageDataUrls(payload, 'state');
    if (migration.changed > 0) {
      await writeJsonAtomic(file, payload);
      debugLog('STATE_LEGACY_IMAGE_DATA_LOCALIZED', {
        changed: migration.changed,
        removedMb: Math.round(migration.bytesRemoved / 1024 / 1024)
      });
    }
    if (!recovered) await writeJsonAtomic(backupFile, payload);
    return payload;
  } catch (error) {
    return { __error: true, message: error.message };
  }
});

ipcMain.handle('state:save', async (_event, payload) => {
  const file = stateFilePath();
  const backupFile = stateBackupFilePath();
  try {
    payload = stripPlayerCredentialsV212(payload);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await localizeLegacyImageDataUrls(payload, 'state');
    if (fs.existsSync(file)) {
      try {
        const previous = JSON.parse(await fs.promises.readFile(file, 'utf8'));
        await writeJsonAtomic(backupFile, stripPlayerCredentialsV212(previous));
      } catch (error) {
        debugLog('STATE_BACKUP_SKIPPED', { file, message: error.message });
      }
    }
    await writeJsonAtomic(file, payload);
    notifyPlayerDisplayDataChanged('state');
    return { ok: true, file };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('readMarkers:load', async () => {
  const file = readMarkersFilePath();
  try {
    if (!fs.existsSync(file)) return { ok: true, markers: null, file };
    const raw = await fs.promises.readFile(file, 'utf8');
    return { ok: true, markers: JSON.parse(raw), file };
  } catch (error) {
    return { ok: false, message: error.message, file };
  }
});

ipcMain.handle('readMarkers:save', async (_event, payload) => {
  const file = readMarkersFilePath();
  try {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, JSON.stringify(payload || {}, null, 2), 'utf8');
    return { ok: true, file };
  } catch (error) {
    return { ok: false, message: error.message, file };
  }
});

ipcMain.on('readMarkers:saveSync', (event, payload) => {
  const file = readMarkersFilePath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(payload || {}, null, 2), 'utf8');
    event.returnValue = { ok: true, file };
  } catch (error) {
    event.returnValue = { ok: false, message: error.message, file };
  }
});

ipcMain.handle('world:load', async () => {
  try {
    const { dataDir, world } = await readWorldData();
    return { ok: true, world, dataDir };
  } catch (error) {
    return { ok: false, message: error.message, dataDir: writableWorldDataDir() };
  }
});

ipcMain.handle('world:saveSection', async (_event, sectionName, payload) => {
  try {
    const result = await writeWorldSection(sectionName, payload);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('world:saveSections', async (_event, sections) => {
  try {
    const result = await writeWorldSectionsV300(sections);
    notifyPlayerDisplayDataChanged('world');
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('world:saveAll', async (_event, payload) => {
  try {
    debugLog('WORLD_SAVE_ALL_START', {
      sections: Object.keys(payload || {}),
      planets: Object.keys(payload?.planets?.PLANETS || {}).length,
      systems: (payload?.systems?.SYSTEMS || []).length,
      npcs: Object.keys(payload?.npcs?.NPCS || {}).length,
      heapMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
    });
    // Local persistence must not upload every image again. Image selection uploads once,
    // while sync:push performs the single cloud-normalization pass.
    const worldPayload = payload && typeof payload === 'object' ? payload : {};
    await writeWorldData(worldPayload);
    notifyPlayerDisplayDataChanged('world');
    const { dataDir, world } = await readWorldData();
    debugLog('WORLD_SAVE_ALL_DONE', {
      dataDir,
      planets: Object.keys(world?.planets?.PLANETS || {}).length,
      systems: (world?.systems?.SYSTEMS || []).length,
      npcs: Object.keys(world?.npcs?.NPCS || {}).length,
      heapMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
    });
    return { ok: true, dataDir, world };
  } catch (error) {
    debugLog('WORLD_SAVE_ALL_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('world:section:exportJson', async (_event, options) => {
  try {
    return await exportWorldSectionJson(options || {});
  } catch (error) {
    debugLog('WORLD_SECTION_JSON_EXPORT_FAILED', { section: options?.section || null, message: error.message });
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('world:section:importJson', async (_event, options) => {
  try {
    return await importWorldSectionJson(options || {});
  } catch (error) {
    debugLog('WORLD_SECTION_JSON_IMPORT_FAILED', { section: options?.section || null, message: error.message });
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('world:reset', async () => {
  try {
    invalidateSyncBaselineGuards('world-reset');
    const dataDir = await resetWorldDataDir();
    return { ok: true, dataDir };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('app:paths', async () => {
  return {
    userData: app.getPath('userData'),
    stateFile: stateFilePath(),
    worldDataDir: writableWorldDataDir(),
    worldAssetsDir: writableWorldAssetsDir(),
    defaultWorldDataDir: defaultWorldDataDir(),
    syncConfigFile: syncConfigFilePath(),
    readMarkersFile: readMarkersFilePath()
  };
});



function isDevOpsDmRole(role) {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'gm' || normalized === 'dm' || normalized === 'master';
}

function getDevOpsModule() {
  return require(path.join(__dirname, 'tools', 'devops-automation.cjs'));
}

function serializeDevOpsError(error) {
  return {
    ok: false,
    message: error?.message || String(error),
    command: error?.command || '',
    stdout: String(error?.stdout || '').trim(),
    stderr: String(error?.stderr || '').trim()
  };
}

function validateDevOpsRequest(event, payload = {}) {
  if (app.isPackaged) throw new Error('DEV-инструменты недоступны в собранном приложении');
  if (!isDevOpsDmRole(payload?.role)) throw new Error('DEV-инструменты доступны только ДМу');
  if (mainWindow && !mainWindow.isDestroyed() && event?.sender !== mainWindow.webContents) {
    throw new Error('DEV-команда отклонена: неизвестное окно');
  }
  return __dirname;
}

ipcMain.on('app:isPackaged', event => {
  event.returnValue = app.isPackaged;
});

ipcMain.on('app:combatDiagnosticsEnabled', event => {
  event.returnValue = !app.isPackaged && process.env.npm_lifecycle_event === 'start';
});

ipcMain.on('app:getVersion', event => {
  event.returnValue = app.getVersion();
});

ipcMain.handle('devops:status', async (event, payload) => {
  if (app.isPackaged || !isDevOpsDmRole(payload?.role)) {
    return {
      ok: true,
      available: false,
      reason: app.isPackaged ? 'packaged-build' : 'dm-required',
      message: app.isPackaged ? 'DEV-инструменты доступны только при запуске исходного проекта' : 'Требуется режим ДМа'
    };
  }
  try {
    const rootDir = validateDevOpsRequest(event, payload);
    return await getDevOpsModule().getStatus(rootDir);
  } catch (error) {
    return { ok: false, available: false, message: error?.message || String(error) };
  }
});

ipcMain.handle('devops:publishInstaller', async (event, payload) => {
  try {
    const rootDir = validateDevOpsRequest(event, payload);
    return await getDevOpsModule().publishDesktopRelease(rootDir, {
      onProgress: progress => {
        try {
          if (!event.sender.isDestroyed()) event.sender.send('devops:releaseProgress', progress);
        } catch {}
      }
    });
  } catch (error) {
    debugLog('DEVOPS_INSTALLER_PUBLISH_FAILED', { message: error?.message, command: error?.command, stderr: error?.stderr });
    return serializeDevOpsError(error);
  }
});

ipcMain.handle('devops:deployWeb', async (event, payload) => {
  try {
    const rootDir = validateDevOpsRequest(event, payload);
    const syncConfig = await loadSyncConfig();
    if (String(syncConfig?.provider || 'pocketbase') !== 'pocketbase') {
      throw new Error('Web-клиент требует PocketBase-конфигурацию');
    }
    if (!syncConfig?.url || !syncConfig?.campaignId) {
      throw new Error('Перед Web-деплоем настройте PocketBase URL и Campaign ID');
    }
    return await getDevOpsModule().deployWeb(rootDir, {
      localAudioDir: writableWorldAudioDir(),
      runtimeConfig: {
        url: syncConfig.url,
        campaignId: syncConfig.campaignId,
        appUsersCollection: syncConfig.pocketbaseUsersCollection,
        tableName: syncConfig.tableName,
        playerTableName: syncConfig.playerTableName,
        chatTableName: syncConfig.chatTableName,
        combatRuntimeTableName: syncConfig.combatRuntimeTableName,
        assetsCollection: syncConfig.pocketbaseAssetsCollection
      }
    });
  } catch (error) {
    debugLog('DEVOPS_WEB_DEPLOY_FAILED', { message: error?.message, command: error?.command, stderr: error?.stderr });
    return serializeDevOpsError(error);
  }
});

ipcMain.handle('devops:createSourceArchive', async (event, payload) => {
  try {
    const rootDir = validateDevOpsRequest(event, payload);
    const devops = getDevOpsModule();
    const result = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Сохранить ZIP исходников для передачи',
      defaultPath: path.join(app.getPath('documents'), devops.defaultArchiveName(rootDir)),
      filters: [{ name: 'ZIP archive', extensions: ['zip'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    const outputPath = result.filePath.toLowerCase().endsWith('.zip') ? result.filePath : `${result.filePath}.zip`;
    return await devops.createSourceArchive(rootDir, outputPath);
  } catch (error) {
    debugLog('DEVOPS_ARCHIVE_FAILED', { message: error?.message, command: error?.command, stderr: error?.stderr });
    return serializeDevOpsError(error);
  }
});

ipcMain.handle('updater:status', async () => {
  setupAutoUpdater();
  return updaterLatestStatus;
});

ipcMain.handle('updater:check', async () => {
  return checkForUpdatesSafe(true);
});

ipcMain.handle('updater:download', async () => {
  return downloadUpdateSafe();
});

ipcMain.handle('updater:install', async () => {
  setupAutoUpdater();
  if (!autoUpdater) return { ok: false, status: 'unavailable', message: 'electron-updater не установлен' };
  if (!app.isPackaged) return { ok: false, status: 'dev', message: 'Установка работает только в собранном приложении' };
  autoUpdater.quitAndInstall(false, true);
  return { ok: true, status: 'installing' };
});

ipcMain.handle('updater:openInstaller', async () => {
  try {
    const url = await resolveDesktopInstallerUrl();
    await shell.openExternal(url);
    return { ok: true, url };
  } catch (error) {
    return { ok: false, message: error?.message || String(error) };
  }
});

ipcMain.handle('app:openWorldDataDir', async () => {
  const target = writableWorldDataDir();
  try {
    await fs.promises.mkdir(target, { recursive: true });
    const message = await shell.openPath(target);
    return { ok: !message, path: target, message: message || '' };
  } catch (error) {
    return { ok: false, path: target, message: error?.message || String(error) };
  }
});

ipcMain.handle('app:backupWorldData', async () => {
  try {
    return await exportCampaignBackup();
  } catch (error) {
    return { ok: false, message: error?.message || String(error) };
  }
});

ipcMain.handle('world:saveAudio', async (_event,payload={})=>{
  try{
    if(payload.filePath){const source=path.resolve(String(payload.filePath));if(!/\.(mp3|m4a|ogg|wav|webm)$/i.test(source))throw new Error('Неподдерживаемый формат аудио');const stat=await fs.promises.stat(source);if(!stat.isFile()||stat.size>32*1024*1024)throw new Error('Максимальный размер аудио — 32 МБ');const config=await loadSyncConfig();if(!config.enabled)throw new Error('Включите облачную синхронизацию');const uploaded=await uploadImageSourceToPocketBase(config,pathToFileURL(source).href,{section:payload.section||'news',entityId:payload.entityId||'audio',preferredStem:payload.name||'audio'});return {ok:true,cloudUrl:uploaded.publicUrl||uploaded.url};}
    const match=String(payload.dataUrl||'').match(/^data:(audio\/(?:mpeg|mp4|ogg|wav|x-wav|webm));base64,([A-Za-z0-9+/=\r\n]+)$/);
    if(!match)throw new Error('Поддерживаются MP3, M4A, OGG, WAV и WebM');
    if(match[2].length>45*1024*1024)throw new Error('Максимальный размер аудио — 32 МБ');
    const bytes=Buffer.from(match[2],'base64');if(bytes.length>32*1024*1024)throw new Error('Максимальный размер аудио — 32 МБ');
    const dir=writableWorldAssetsDir();await fs.promises.mkdir(dir,{recursive:true});
    const file=path.join(dir,Date.now()+'_'+sanitizeFileStem(payload.name||'audio')+'.'+extensionFromContentType(match[1]));
    await fs.promises.writeFile(file,bytes);const config=await loadSyncConfig();if(!config.enabled)throw new Error('Включите облачную синхронизацию');
    const uploaded=await uploadImageSourceToPocketBase(config,pathToFileURL(file).href,{section:payload.section||'news',entityId:payload.entityId||'audio',preferredStem:payload.name||'audio'});
    return {ok:true,cloudUrl:uploaded.publicUrl||uploaded.url};
  }catch(error){return {ok:false,message:error.message};}
});

ipcMain.handle('world:saveImage', async (_event, payload) => {
  try {
    const dataUrl = payload?.dataUrl || '';
    const preferredStem = payload?.preferredStem || 'asset';
    const result = await saveImageAsset(dataUrl, preferredStem, {
      section: payload?.section,
      entityId: payload?.entityId
    });
    debugLog('WORLD_SAVE_IMAGE', { ok: result.ok, file: result.file, url: result.url });
    return result;
  } catch (error) {
    debugLog('WORLD_SAVE_IMAGE_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, message: error.message };
  }
});


ipcMain.handle('world:saveImageFile', async (_event, payload) => {
  try {
    const filePath = payload?.filePath || '';
    const preferredStem = payload?.preferredStem || path.basename(filePath || 'asset');
    const result = await saveImageFileAsset(filePath, preferredStem, {
      section: payload?.section,
      entityId: payload?.entityId
    });
    debugLog('WORLD_SAVE_IMAGE_FILE', { ok: result.ok, file: result.file, size: result.size, url: result.url });
    return result;
  } catch (error) {
    debugLog('WORLD_SAVE_IMAGE_FILE_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('combat:sound:save', async (_event, payload) => {
  try {
    const dataUrl = payload?.dataUrl || '';
    const preferredStem = payload?.preferredStem || payload?.name || 'combat_sound';
    const result = await saveCombatSoundAsset(dataUrl, preferredStem);
    debugLog('COMBAT_SAVE_SOUND', { ok: result.ok, file: result.file, url: result.url });
    return result;
  } catch (error) {
    debugLog('COMBAT_SAVE_SOUND_FAILED', { message: error?.message || String(error), stack: error?.stack });
    return { ok: false, message: error?.message || String(error) };
  }
});

ipcMain.handle('sync:config:load', async () => {
  const config = await loadSyncConfig();
  try { await setupNetworkRealtime(config); } catch {}
  return { ok: true, config, file: syncConfigFilePath() };
});

ipcMain.handle('sync:config:save', async (_event, payload) => {
  try {
    const result = await saveSyncConfig(payload || {});
    await setupNetworkRealtime(result.config);
    debugLog('SYNC_CONFIG_SAVED', { file: result.file, enabled: result.config.enabled, campaignId: result.config.campaignId, tableName: result.config.tableName });
    return result;
  } catch (error) {
    debugLog('SYNC_CONFIG_SAVE_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, message: error.message, file: syncConfigFilePath() };
  }
});

ipcMain.handle('sync:ping', async () => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, connected: false, message: 'Синхронизация выключена', config };
    }
    const remote = await fetchRemoteSnapshot(config, { includePayload: false });
    return {
      ok: true,
      enabled: true,
      connected: true,
      config,
      remote: remote.remote,
      hasRemoteSnapshot: Boolean(remote.exists)
    };
  } catch (error) {
    debugLog('SYNC_PING_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, message: error.message };
  }
});

ipcMain.handle('sync:pull', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', message: 'Синхронизация выключена', config };
    }
    const localRevision = Number(payload?.localRevision || 0);
    const force = Boolean(payload?.force);
    const remote = await fetchRemoteSnapshot(config, { includePayload: true, force, retryPending: payload?.retryPending === true });
    if (remote.ok === false) return { ...remote, enabled: true, connected: remote.definitive === true, config };
    if (!remote.exists) {
      return { ok: true, enabled: true, connected: true, status: 'empty', message: `В ${isPocketBaseSyncConfig(config) ? 'PocketBase' : 'выделенном сервере'} ещё нет снапшота кампании`, remote: null, config };
    }
    if (remote.recovered) debugLog('SYNC_RECOVERED_OPERATION', { ...remote.recovered, serverTimings: remote.serverTimings });
    const remoteRevision = Number(remote.remote?.revision || 0);
    const newer = force || remoteRevision > localRevision || remote.changed === true;
    const baselineToken = newer ? createSyncBaselineGuard(config, remoteRevision) : null;
    return {
      ok: true,
      enabled: true,
      connected: true,
      status: newer ? 'newer' : 'up-to-date',
      newer,
      config,
      baselineToken,
      recovered: remote.recovered || null,
      remote: remote.remote,
      payload: newer ? { world: remote.remote.world, state: remote.remote.state } : null
    };
  } catch (error) {
    debugLog('SYNC_PULL_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});

const WORLD_WRITE_REASON_SCOPES_V140 = Object.freeze({
  'world-config-player-save': ['players'],
  'world-map-editor-save': ['systems', 'planets', 'ui'],
  'combat-update': ['combatScenes'],
  'region-rts-edit': ['regionMaps', 'ships', 'missiles', 'radars']
});

function canonicalJsonV140(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJsonV140).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJsonV140(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function worldSectionHashV140(value) {
  return crypto.createHash('sha256').update(canonicalJsonV140(value ?? {})).digest('hex');
}

function equipmentIdHashV140(section = {}) {
  const equipment = section?.EQUIPMENT && typeof section.EQUIPMENT === 'object' ? section.EQUIPMENT : {};
  return crypto.createHash('sha256').update(Object.keys(equipment).sort().join('\n')).digest('hex');
}

function requestedWorldSectionsV140(payload = {}) {
  const explicit = Array.isArray(payload.worldSections) ? payload.worldSections : [];
  const reason = String(payload.reason || '');
  const fallback = WORLD_WRITE_REASON_SCOPES_V140[reason] || [];
  const source = explicit.length ? explicit : fallback;
  return Array.from(new Set(source.map(String).filter(name => WORLD_FILE_NAMES.includes(name))));
}

async function bundledWorldSectionV140(sectionName) {
  const file = path.join(defaultWorldDataDir(), `${sectionName}.json`);
  return fs.existsSync(file) ? readJsonIfExists(file) : null;
}

// A section save replaces the catalogue. An omitted ID is not a deletion request.
function missingWorldIds(section, previous, next, removal) {
  const keys = {players:'PLAYER_TEMPLATES',systems:'SYSTEMS',planets:'PLANETS',npcs:'NPCS',
    equipment:'EQUIPMENT',flora:'FLORA',fauna:'FAUNA',articles:'ARTICLES',news:'NEWS',
    tasks:'TASKS',organizations:'ORGANIZATIONS',factions:'FACTIONS',skills:'SKILLS',
    campaigns:'CAMPAIGNS',socialOrigins:'SOCIAL_ORIGINS',geographicOrigins:'GEOGRAPHIC_ORIGINS'};
  const key = keys[section];
  if (!key) return [];
  const ids = data => Array.isArray(data) ? data.map(row=>String(row?.id || '')).filter(Boolean) : Object.keys(data || {});
  const retained = new Set(ids(next?.[key]));
  if (removal?.section === section && removal.id) retained.add(String(removal.id));
  return ids(previous?.[key]).filter(id=>!retained.has(id));
}

async function protectRemoteWorldV140(remoteWorld = {}, submittedWorld = {}, sections = [], context = {}) {
  const merged = JSON.parse(JSON.stringify(remoteWorld && typeof remoteWorld === 'object' ? remoteWorld : {}));
  for (const section of sections) {
    if (Object.prototype.hasOwnProperty.call(submittedWorld || {}, section)) merged[section] = submittedWorld[section];
  }
  if (sections.includes('equipment')) {
    const previous = remoteWorld?.equipment || {};
    const next = merged.equipment || {};
    const bundled = await bundledWorldSectionV140('equipment');
    const previousHash = worldSectionHashV140(previous);
    const nextHash = worldSectionHashV140(next);
    const previousIdsHash = equipmentIdHashV140(previous);
    const nextIdsHash = equipmentIdHashV140(next);
    const bundledIdsHash = equipmentIdHashV140(bundled || {});
    if (previousHash !== nextHash && previousIdsHash !== bundledIdsHash && nextIdsHash === bundledIdsHash && context.allowBundledReset !== true) {
      return {
        ok: false,
        status: 'world-section-reset-protected',
        message: 'Сохранение остановлено: каталог снаряжения совпал со встроенным шаблоном и мог удалить серверные предметы.',
        section: 'equipment',
        previousHash,
        nextHash,
        previousIdsHash,
        nextIdsHash
      };
    }
  }
  return { ok: true, world: merged };
}

ipcMain.handle('sync:push', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: true, enabled: false, status: 'disabled', message: 'Синхронизация выключена', config };
    const manual = payload?.manual === true;
    const gmWrite = payload?.gmWrite === true || manual;
    const fetchStarted = Date.now();
    const currentRemote = await fetchRemoteSnapshot(config, { includePayload: true });
    debugLog('SYNC_REMOTE_FETCH_TIMING', { elapsedMs: Date.now() - fetchStarted });
    if (currentRemote.ok === false) return { ...currentRemote, enabled: true, connected: currentRemote.definitive === true, config };
    if (currentRemote.recovered) return { ok: false, status: 'confirmation-received', message: 'Предыдущая отправка подтверждена. Новые изменения сохранены локально.', recovered: currentRemote.recovered, remote: { ...currentRemote.remote, world: null, state: null }, enabled: true, connected: true, config };
    if (!currentRemote.exists) {
      invalidateSyncBaselineGuards('remote-snapshot-missing');
      return {
        ok: false,
        enabled: true,
        connected: true,
        status: 'remote-empty-protected',
        message: 'Облачный снимок кампании отсутствует. Данные установщика не были загружены',
        config
      };
    }
    const actorId = String(payload?.actorId || '').trim();
    if (gmWrite) {
      const remoteStateUsers = currentRemote.remote?.state?.users || {};
      const remoteWorldPlayers = currentRemote.remote?.world?.players?.PLAYER_TEMPLATES || {};
      const authoritativeActor = remoteStateUsers?.[actorId] || remoteWorldPlayers?.[actorId] || null;
      if (!actorId || String(authoritativeActor?.role || '').trim().toLowerCase() !== 'gm') {
        return {
          ok: false,
          enabled: true,
          connected: true,
          status: 'gm-required',
          message: 'Ручная отправка доступна только профилю ДМа',
          config
        };
      }
    }
    const remoteRevision = Number(currentRemote.remote?.revision || 0);
    const currentRemoteMeta = currentRemote.remote ? {
      ...currentRemote.remote,
      world: null,
      state: null
    } : null;
    let baseline = validateSyncBaselineGuard(config, payload?.baselineToken, payload?.baseRevision);
    const baselineRevision = baseline.ok ? Number(baseline.guard.revision || 0) : Number(payload?.baseRevision || 0);
    const revisionChanged = remoteRevision !== baselineRevision;
    let gmReauthorized = false;
    let backupFile = null;

    if (!baseline.ok || revisionChanged) {
      if (!gmWrite) {
        if (revisionChanged) invalidateSyncBaselineGuards('remote-revision-changed');
        return {
          ...(baseline.ok ? {
            ok: false,
            status: 'baseline-stale',
            message: 'Облачная ревизия изменилась. Сначала получите актуальную кампанию'
          } : baseline),
          enabled: true,
          connected: true,
          remote: currentRemoteMeta,
          config
        };
      }

      const history = payload?.cloudHistory && typeof payload.cloudHistory === 'object' ? payload.cloudHistory : {};
      const hasCloudHistory = Boolean(history.lastPulledAt || history.lastPushedAt);
      if (!hasCloudHistory) {
        return {
          ok: false,
          enabled: true,
          connected: true,
          status: 'cloud-history-required',
          message: 'Первичное подключение к облачной кампании не завершено. Данные установщика не были отправлены',
          remote: currentRemoteMeta,
          config
        };
      }

      if (revisionChanged) {
        backupFile = await backupRemoteSnapshotBeforeGmWrite(config, currentRemote.remote, payload?.reason || (manual ? 'manual-gm-push' : 'automatic-gm-push'));
      }
      const renewedToken = createSyncBaselineGuard(config, remoteRevision);
      baseline = validateSyncBaselineGuard(config, renewedToken, remoteRevision);
      if (!baseline.ok) throw new Error('Не удалось переавторизовать мастерскую запись');
      gmReauthorized = true;
      debugLog('SYNC_GM_WRITE_REAUTHORIZED', {
        campaignId: config.campaignId,
        actorId,
        remoteRevision,
        localRevision: Number(payload?.baseRevision || 0),
        backupCreated: Boolean(backupFile),
        reason: payload?.reason || null
      });
    }
    const snapshot = payload?.snapshot && typeof payload.snapshot === 'object' ? payload.snapshot : {};
    const worldSections = gmWrite
      ? (manual && !Array.isArray(payload?.worldSections) ? [...WORLD_FILE_NAMES] : requestedWorldSectionsV140(payload))
      : [];
    if (worldSections.length && remoteRevision > Number(payload?.baseRevision || 0)) {
      return {ok:false,status:'baseline-stale',enabled:true,connected:true,remote:currentRemoteMeta,config,
        message:'В облаке более новая версия мира. Сохраните локальные правки отдельно и получите актуальную кампанию.'};
    }
    const normalizeStarted = Date.now();
    // Unchanged catalogues already have authoritative cloud URLs. Do not walk them.
    const scopedWorld = Object.fromEntries(worldSections.filter(name => Object.hasOwn(snapshot.world || {}, name)).map(name => [name, snapshot.world[name]]));
    const worldOnly = gmWrite && !manual && payload?.reason === 'world-config-save' && !worldSections.includes('players');
    const playerWorldEdit = gmWrite && !manual && payload?.reason === 'world-config-player-save';
    const scopedWrite = worldOnly || playerWorldEdit;
    const editState = playerWorldEdit ? { users: snapshot.state?.users || {} } : {};
    const normalizedSnapshot = await normalizeSnapshotImagesForCloud(config, { ...snapshot, world: scopedWorld, ...(scopedWrite ? { state: editState } : {}) });
    // Character edits also update linked snapshot users, but have no authority
    // to publish local clocks, chat or other unrelated gameplay state.
    if (scopedWrite) normalizedSnapshot.state = {
      ...JSON.parse(JSON.stringify(currentRemote.remote?.state || {})),
      ...(playerWorldEdit ? { users: normalizedSnapshot.state.users } : {})
    };
    for (const section of worldSections) {
      const missing = missingWorldIds(section,currentRemote.remote?.world?.[section],normalizedSnapshot.world?.[section],payload.worldRemoval);
      if (!missing.length) continue;
      if (payload.reason === 'world-config-json-import') {
        backupFile ||= await backupRemoteSnapshotBeforeGmWrite(config,currentRemote.remote,payload.reason);
        continue;
      }
      debugLog('SYNC_WORLD_MISSING_IDS_BLOCKED',{section,count:missing.length,ids:missing.slice(0,10)});
      return {ok:false,status:'world-section-reset-protected',enabled:true,connected:true,remote:currentRemoteMeta,config,
        message:`Отправка остановлена. В разделе ${section} отсутствуют записи сервера (${missing.length}): ${missing.slice(0,3).join(', ')}. Получите актуальную кампанию.`};
    }
    let worldPatch = normalizedSnapshot.world;
    debugLog('SYNC_NORMALIZE_SCOPED', { sections: worldSections, elapsedMs: Date.now() - normalizeStarted });
    const protectedWorld = await protectRemoteWorldV140(
      currentRemote.remote?.world || {},
      normalizedSnapshot.world || {},
      worldSections,
      { allowBundledReset: payload?.allowBundledWorldReset === true }
    );
    if (!protectedWorld.ok) {
      debugLog('SYNC_WORLD_SECTION_RESET_BLOCKED', {
        campaignId: config.campaignId,
        actorId,
        reason: payload?.reason || null,
        section: protectedWorld.section,
        previousHash: protectedWorld.previousHash,
        nextHash: protectedWorld.nextHash
      });
      return { ...protectedWorld, enabled: true, connected: true, remote: currentRemoteMeta, config };
    }
    normalizedSnapshot.world = protectedWorld.world;
    normalizedSnapshot.state = normalizedSnapshot.state && typeof normalizedSnapshot.state === 'object' ? normalizedSnapshot.state : {};
    normalizedSnapshot.state.__worldWriteV140 = {
      schema: 1,
      campaignId: String(config.campaignId || ''),
      actorId,
      reason: String(payload?.reason || ''),
      sections: worldSections,
      allowBundledReset: payload?.allowBundledWorldReset === true,
      equipmentBefore: worldSectionHashV140(currentRemote.remote?.world?.equipment || {}),
      equipmentAfter: worldSectionHashV140(normalizedSnapshot.world?.equipment || {}),
      createdAt: new Date().toISOString()
    };
    debugLog('SYNC_IMAGE_NORMALIZE_DONE', { campaignId: config.campaignId, heapMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) });
    const pushStarted = Date.now();
    const result = await pushRemoteSnapshot(config, {
      world: normalizedSnapshot.world || {},
      state: normalizedSnapshot.state || {},
      baseRevision: Number(baseline.guard.revision || remoteRevision),
      intentBaseRevision: Number(payload?.baseRevision || 0),
      localEditVersion: Number(payload?.localEditVersion || 0),
      ...(scopedWrite ? { worldScope: worldSections } : {}),
      updatedBy: payload?.updatedBy || config.deviceLabel || 'unknown-device',
      clientUpdatedAt: payload?.clientUpdatedAt || new Date().toISOString()
    });
    debugLog('SYNC_REMOTE_PUSH_TIMING', { elapsedMs: Date.now() - pushStarted, ok: result?.ok, status: result?.status, conflict: result?.conflict || null, serverTimings: result?.serverTimings || null });
    if (result?.ok && result.canonicalWorldPatch) {
      worldPatch = result.canonicalWorldPatch;
      normalizedSnapshot.world = { ...normalizedSnapshot.world, ...worldPatch };
      if (result.canonicalUsers) normalizedSnapshot.state.users = result.canonicalUsers;
    }
    // Transport cache data stays in main; IPC returns only the affected sections below.
    delete result.canonicalWorldPatch;
    delete result.canonicalUsers;
    if (result?.ok && result?.remote) baseline.guard.revision = Number(result.remote.revision || baseline.guard.revision || 0);
    let worldPersisted = false;
    if (result?.ok && revisionChanged) {
      // Reauthorization merged newer remote sections: keep the local baseline in sync.
      await writeWorldData(normalizedSnapshot.world);
      notifyPlayerDisplayDataChanged('world');
      worldPersisted = true;
    } else if (result?.ok && Object.keys(worldPatch).length) {
      await writeWorldSectionsV300(worldPatch);
      notifyPlayerDisplayDataChanged('world');
      worldPersisted = true;
    }
    debugLog('SYNC_PUSH_RESULT', {
      ok: result.ok,
      status: result.status,
      revision: result.remote?.revision || null,
      updatedBy: result.remote?.updatedBy || null,
      campaignId: config.campaignId,
      worldPersisted,
      heapMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
    });
    return {
      ...result,
      enabled: true,
      connected: true,
      config,
      worldPersisted,
      worldPatch: result?.ok ? (revisionChanged ? normalizedSnapshot.world : worldPatch) : null,
      normalizedUsers: scopedWrite ? null : normalizedSnapshot?.state?.users || null,
      baselineToken: baseline.token || String(payload?.baselineToken || ''),
      gmReauthorized,
      cloudBackupCreated: Boolean(backupFile),
      cloudBackupFile: backupFile
    };
  } catch (error) {
    debugLog('SYNC_PUSH_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});


ipcMain.handle('chat:pull', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', rows: [], message: 'Синхронизация выключена', config };
    }
    const rows = await fetchRemoteChatRows(config, {
      since: payload?.since || null,
      limit: payload?.limit || 1000,
      threadKey: payload?.threadKey || null
    });
    return { ok: true, enabled: true, connected: true, status: 'ok', rows, config };
  } catch (error) {
    debugLog('CHAT_PULL_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', rows: [], message: error.message };
  }
});

ipcMain.handle('chat:upsert', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', message: 'Синхронизация выключена', row: payload?.row || payload?.message || null, config };
    }
    const row = await upsertRemoteChatRow(config, payload?.row || payload?.message || payload || {});
    return { ok: true, enabled: true, connected: true, status: 'ok', row, config };
  } catch (error) {
    debugLog('CHAT_UPSERT_FAILED', { message: error.message, stack: error.stack, payload });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});

ipcMain.handle('chat:pushBatch', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', message: 'Синхронизация выключена', rows: payload?.rows || [], config };
    }
    const rows = await upsertRemoteChatRows(config, Array.isArray(payload?.rows) ? payload.rows : []);
    return { ok: true, enabled: true, connected: true, status: 'ok', rows, config };
  } catch (error) {
    debugLog('CHAT_BATCH_PUSH_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message, rows: [] };
  }
});

ipcMain.handle('market:transaction', async (_event, payload = {}) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled || !isPocketBaseSyncConfig(config)) {
      return { ok: false, status: 'unavailable', message: 'Для торговли требуется транзакционный сервер PocketBase' };
    }
    const result = await pocketbaseFetch(config, '/api/grpgi/market/transaction-v139', {
      method: 'POST', json: { ...payload, campaignId: config.campaignId, updatedBy: config.deviceLabel || 'desktop-market' }
    });
    return result;
  } catch (error) {
    return { ok: false, status: 'error', httpStatus: Number(error.status||0), message: error.message };
  }
});

ipcMain.handle('hub-request-v221', async (_event, {route, data} = {}) => {
  if (!['storage','presence'].includes(route)) return {ok:false,httpStatus:400,message:'Неизвестный маршрут хаба'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled || !isPocketBaseSyncConfig(config)) throw new Error('Требуется сервер PocketBase');
    return await pocketbaseFetch(config, '/api/grpgi/auth-v212/hub-v221/' + route, {method:'POST',json:data});
  } catch (error) {
    return {ok:false,httpStatus:Number(error.status || 0),message:error.message};
  }
});

ipcMain.handle('stock-exchange:get', async (_event, payload = {}) => {
  return {ok:false,status:'disabled',message:'Биржа отключена'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, status: 'unavailable', message: 'Для биржи требуется сервер синхронизации' };
    const request = isPocketBaseSyncConfig(config) ? pocketbaseFetch : selfhostFetch;
    return await request(config, `/api/grpgi/stock-exchange-v148?campaignId=${encodeURIComponent(config.campaignId)}&playerId=${encodeURIComponent(payload.playerId || '')}&itemId=${encodeURIComponent(payload.itemId || '')}`);
  } catch (error) { return { ok: false, status: 'error', httpStatus: Number(error.status || 0), message: error.message }; }
});

ipcMain.handle('stock-exchange:order', async (_event, payload = {}) => {
  return {ok:false,status:'disabled',message:'Биржа отключена'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, status: 'unavailable', message: 'Для биржи требуется сервер синхронизации' };
    const request = isPocketBaseSyncConfig(config) ? pocketbaseFetch : selfhostFetch;
    return await request(config, '/api/grpgi/stock-exchange-v148/order', { method: 'POST', json: { ...payload, campaignId: config.campaignId, updatedBy: config.deviceLabel || 'desktop-stock' } });
  } catch (error) { return { ok: false, status: 'error', httpStatus: Number(error.status || 0), message: error.message }; }
});

ipcMain.handle('stock-exchange:cancel', async (_event, payload = {}) => {
  return {ok:false,status:'disabled',message:'Биржа отключена'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, status: 'unavailable', message: 'Для биржи требуется сервер синхронизации' };
    const request = isPocketBaseSyncConfig(config) ? pocketbaseFetch : selfhostFetch;
    return await request(config, '/api/grpgi/stock-exchange-v148/cancel', { method: 'POST', json: { ...payload, campaignId: config.campaignId } });
  } catch (error) { return { ok: false, status: 'error', httpStatus: Number(error.status || 0), message: error.message }; }
});

ipcMain.handle('stock-exchange:portfolio', async (_event, payload = {}) => {
  return {ok:false,status:'disabled',message:'Биржа отключена'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled || !isPocketBaseSyncConfig(config)) return {ok:false,message:'Для управления акциями требуется PocketBase и сервис биржи'};
    return await pocketbaseFetch(config, '/api/grpgi/stock-exchange-v148/portfolio', {method:'POST',json:{...payload,campaignId:config.campaignId}});
  } catch(error) { return {ok:false,message:error.message}; }
});

ipcMain.handle('stock-exchange:mode', async (_event, payload = {}) => {
  return {ok:false,status:'disabled',message:'Биржа отключена'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled || !isPocketBaseSyncConfig(config)) return {ok:false,message:'Для смены режима требуется сервис биржи'};
    return await pocketbaseFetch(config, '/api/grpgi/stock-exchange-v148/mode', {method:'POST',json:{...payload,campaignId:config.campaignId}});
  } catch (error) { return {ok:false,message:error.message}; }
});

ipcMain.handle('stock-exchange:impulse', async (_event, payload = {}) => {
  return {ok:false,status:'disabled',message:'Биржа отключена'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, status: 'unavailable', message: 'Для биржи требуется сервер синхронизации' };
    const request = isPocketBaseSyncConfig(config) ? pocketbaseFetch : selfhostFetch;
    return await request(config, '/api/grpgi/stock-exchange-v148/impulse', { method: 'POST', json: { ...payload, campaignId: config.campaignId } });
  } catch (error) { return { ok: false, status: 'error', httpStatus: Number(error.status || 0), message: error.message }; }
});

ipcMain.handle('players:pull', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', rows: [], message: 'Синхронизация выключена', config };
    }
    const rows = await fetchRemotePlayerRows(config, {
      since: payload?.since || null,
      limit: payload?.limit || 500,
      playerId: payload?.playerId || null
    });
    return { ok: true, enabled: true, connected: true, status: 'ok', rows, config };
  } catch (error) {
    debugLog('PLAYER_PULL_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', rows: [], message: error.message };
  }
});

ipcMain.handle('players:push', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', message: 'Синхронизация выключена', row: payload || null, config };
    }
    const result = await pushRemotePlayerRow(config, payload || {});
    return { ...result, enabled: true, connected: true, config };
  } catch (error) {
    debugLog('PLAYER_PUSH_FAILED', { message: error.message, stack: error.stack, payload });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});

ipcMain.handle('players:patch', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', message: 'Синхронизация выключена', row: payload || null, config };
    }
    const result = await patchRemotePlayerRow(config, payload || {});
    return { ...result, enabled: true, connected: true, config };
  } catch (error) {
    debugLog('PLAYER_PATCH_FAILED', { message: error.message, stack: error.stack, payload });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});

ipcMain.handle('players:delete', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) {
      return { ok: true, enabled: false, status: 'disabled', message: 'Синхронизация выключена', row: payload || null, config };
    }
    const result = await deleteRemotePlayerRow(config, payload || {});
    return { ...result, enabled: true, connected: true, config };
  } catch (error) {
    debugLog('PLAYER_DELETE_FAILED', { message: error.message, stack: error.stack, payload });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});

ipcMain.handle('player-auth-v212', async (_event, payload = {}) => {
  if (payload.action === 'logout') {playerSessionV212 = '';playerIdentityV303 = '';worldSyncClientV301.clear();return {ok:true};}
  const allowed = new Set(['login','session','recovery/request','recovery/requests','recovery/approve','recovery/reject','recovery/confirm','galagram-v315/state','planning-v316/state','planning-v316/mutate','battle-live/publish']);
  if (!allowed.has(payload.action)) return {ok:false,message:'Неизвестная операция'};
  try {
    const config = await loadSyncConfig();
    if (!config.enabled || !isPocketBaseSyncConfig(config)) throw new Error('Для входа требуется сервер PocketBase с модулем авторизации v212');
    const result = await pocketbaseFetch(config, '/api/grpgi/auth-v212/' + payload.action, {
      method:payload.data ? 'POST' : 'GET',
      ...(payload.data ? {json:payload.data} : {}),
      query:payload.query || {},
      headers:{'X-GRPGI-Session':String(payload.token || '')}
    });
    if (payload.action === 'login') {
      const token = String(result.token || '');
      if (token !== playerSessionV212) worldSyncClientV301.clear();
      playerSessionV212 = token;
    }
    if (payload.action === 'session') {
      const token = String(payload.token || '');
      if (token !== playerSessionV212) worldSyncClientV301.clear();
      playerSessionV212 = token;
    }
    if (['login','session'].includes(payload.action)) playerIdentityV303 = String(result.playerId || '');
    return result;
  } catch (error) {
    if (['login','session'].includes(payload.action)) { playerSessionV212 = ''; playerIdentityV303 = ''; worldSyncClientV301.clear(); }
    return {ok:false,httpStatus:Number(error.status||0),message:error.message || 'Сервер авторизации недоступен'};
  }
});

ipcMain.handle('applications:pull', async () => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, enabled: false, rows: [], message: 'Синхронизация выключена', config };
    if (!isPocketBaseSyncConfig(config)) return { ok: false, enabled: true, rows: [], message: 'Серверный журнал анкет поддерживается только PocketBase', config };
    const rows = await fetchPocketBaseCharacterApplications(config);
    return { ok: true, enabled: true, connected: true, status: 'ok', rows, config };
  } catch (error) {
    debugLog('APPLICATION_PULL_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', rows: [], message: error.message };
  }
});

ipcMain.handle('applications:submit', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, enabled: false, message: 'Синхронизация выключена', config };
    if (!isPocketBaseSyncConfig(config)) return { ok: false, enabled: true, message: 'Отправка анкет поддерживается только PocketBase', config };
    const row = await submitPocketBaseCharacterApplication(config, payload || {});
    return { ok: true, enabled: true, connected: true, status: 'pending', row, config };
  } catch (error) {
    debugLog('APPLICATION_SUBMIT_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});

ipcMain.handle('applications:review', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, enabled: false, message: 'Синхронизация выключена', config };
    if (!isPocketBaseSyncConfig(config)) return { ok: false, enabled: true, message: 'Рассмотрение анкет поддерживается только PocketBase', config };
    const row = await reviewPocketBaseCharacterApplication(config, payload || {});
    return { ok: true, enabled: true, connected: true, status: String(payload?.status || ''), row, config };
  } catch (error) {
    debugLog('APPLICATION_REVIEW_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, enabled: true, connected: false, status: 'error', message: error.message };
  }
});

ipcMain.handle('debug:log', async (_event, label, payload) => {
  debugLog(label || 'DEBUG', payload);
  return { ok: true };
});

ipcMain.handle('combat:pull', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, status: 'disabled', message: 'Sync disabled' };
    const row = await fetchRemoteCombatRuntime(config);
    return { ok: true, status: row ? 'ok' : 'empty', row };
  } catch (error) {
    debugLog('COMBAT_PULL_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('combat:push', async (_event, payload) => {
  try {
    const config = await loadSyncConfig();
    if (!config.enabled) return { ok: false, status: 'disabled', message: 'Sync disabled' };
    const res = await pushRemoteCombatRuntime(config, payload || {});
    if (res?.ok && res?.row) {
      try { broadcastCombatRuntimeEvent({ eventType: 'local-push', row: res.row }); } catch {}
    }
    return { ok: true, ...res };
  } catch (error) {
    debugLog('COMBAT_PUSH_FAILED', { message: error.message, stack: error.stack });
    return { ok: false, message: error.message };
  }
});



ipcMain.handle('combat:local:load', async () => {
  try { return await readCombatLocalStore(); }
  catch (error) { return { ok: false, exists: false, payload: null, message: error.message }; }
});

ipcMain.handle('combat:local:save', async (_event, payload) => {
  try { return await writeCombatLocalStore(payload || {}); }
  catch (error) { return { ok: false, message: error.message }; }
});

ipcMain.handle('combat:asset:save', async (_event, payload) => {
  try { return await saveCombatLocalImage(payload?.dataUrl || '', payload?.preferredStem || 'scene_asset'); }
  catch (error) { return { ok: false, message: error.message }; }
});

ipcMain.handle('combat:asset:saveFile', async (_event, payload) => {
  try { return await saveCombatLocalImageFile(payload?.filePath || '', payload?.preferredStem || 'scene_asset'); }
  catch (error) { return { ok: false, message: error.message }; }
});

ipcMain.handle('combat:media:readLiveImage', async (_event, source) => {
  try {
    const raw = String(source || '');
    const file = await fs.promises.realpath(raw.startsWith('file:') ? fileURLToPath(raw) : path.resolve(__dirname, 'renderer', raw));
    const roots = [combatLocalAssetsDir(), writableWorldAssetsDir(), path.join(__dirname, 'renderer')];
    const allowed = await Promise.all(roots.map(root => fs.promises.realpath(root).catch(() => root)));
    if (!allowed.some(root => {
      const relative = path.relative(root,file);
      return relative && relative !== '..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
    })) throw new Error('Файл находится вне папок изображений');
    if (!/\.(?:png|jpe?g|webp|gif|bmp)$/i.test(file) || (await fs.promises.stat(file)).size > 32000000) throw new Error('Неподдерживаемое изображение');
    const image = nativeImage.createFromPath(file);
    if(image.isEmpty())throw new Error('Не удалось открыть изображение');
    const {width,height}=image.getSize();
    const sized=Math.max(width,height)>2000?image.resize(width>=height?{width:2000}:{height:2000}):image;
    return {ok:true,image:sized.toDataURL()};
  } catch(error) {
    return {ok:false,message:error.message};
  }
});

ipcMain.handle('combat:media:choose', async (_event, payload) => {
  try { return await chooseCombatAssetFiles(payload?.kind === 'audio' ? 'audio' : 'image'); }
  catch (error) { return { ok: false, message: error?.message || String(error), filePaths: [] }; }
});

ipcMain.handle('combat:sound:saveFile', async (_event, payload) => {
  try { return await saveCombatSoundFile(payload?.filePath || '', payload?.preferredStem || 'combat_sound'); }
  catch (error) { return { ok: false, message: error?.message || String(error) }; }
});

ipcMain.handle('combat:archive:export', async (_event, payload) => {
  try { return await exportCombatArchive(payload || {}); }
  catch (error) { return { ok: false, message: error.message }; }
});

ipcMain.handle('combat:archive:import', async () => {
  try { return await importCombatArchive(); }
  catch (error) { return { ok: false, message: error.message }; }
});

ipcMain.handle('display:player:open', async () => {
  try {
    const win = openPlayerDisplayWindow();
    return { ok: true, opened: Boolean(win), externalDisplay: screen.getAllDisplays().length > 1 };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('display:player:close', async () => {
  try {
    const closed = closePlayerDisplayWindow();
    return { ok: true, closed };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

ipcMain.handle('display:player:status', async () => {
  return {
    ok: true,
    open: Boolean(playerDisplayWindow && !playerDisplayWindow.isDestroyed()),
    externalDisplay: screen.getAllDisplays().length > 1
  };
});

ipcMain.handle('display:player:view:get', async () => ({
  ok: true,
  payload: playerDisplayMirrorState
}));

ipcMain.handle('display:player:view:update', async (_event, payload) => {
  try {
    const next = payload && typeof payload === 'object' ? payload : {};
    const hasMode = Object.prototype.hasOwnProperty.call(next, 'mode');
    const hasGraphicsMode = Object.prototype.hasOwnProperty.call(next, 'graphicsMode');
    const hasRegionMap = Object.prototype.hasOwnProperty.call(next, 'activeRegionMapId');
    const hasRegionCamera = Object.prototype.hasOwnProperty.call(next, 'regionCamera');
    const hasCombatSnapshot = Object.prototype.hasOwnProperty.call(next, 'combatSnapshot');
    playerDisplayMirrorState = {
      mode: hasMode ? String(next.mode || '').trim() : (playerDisplayMirrorState.mode || ''),
      eraTheme: ['medieval','industrial','technological'].includes(String(next.eraTheme || '').trim()) ? String(next.eraTheme).trim() : (playerDisplayMirrorState.eraTheme || 'technological'),
      graphicsMode: hasGraphicsMode && ['full','lite'].includes(String(next.graphicsMode || '').trim()) ? String(next.graphicsMode).trim() : (playerDisplayMirrorState.graphicsMode || 'full'),
      activeSceneId: String(next.activeSceneId || playerDisplayMirrorState.activeSceneId || '').trim(),
      activeRegionMapId: hasRegionMap ? String(next.activeRegionMapId || '').trim() : (playerDisplayMirrorState.activeRegionMapId || ''),
      cameraByScene: next.cameraByScene && typeof next.cameraByScene === 'object' ? next.cameraByScene : (playerDisplayMirrorState.cameraByScene || {}),
      combatSnapshot: hasCombatSnapshot ? (next.combatSnapshot && typeof next.combatSnapshot === 'object' ? next.combatSnapshot : null) : (playerDisplayMirrorState.combatSnapshot || null),
      regionCamera: hasRegionCamera ? (next.regionCamera && typeof next.regionCamera === 'object' ? next.regionCamera : null) : (playerDisplayMirrorState.regionCamera || null),
      regionDisplay: next.regionDisplay && typeof next.regionDisplay === 'object' ? next.regionDisplay : (playerDisplayMirrorState.regionDisplay || null),
      regionRuntime: next.regionRuntime && typeof next.regionRuntime === 'object' ? next.regionRuntime : (playerDisplayMirrorState.regionRuntime || null),
      selectedRegionTokenId: Object.prototype.hasOwnProperty.call(next, 'selectedRegionTokenId') ? String(next.selectedRegionTokenId || '').trim() : (playerDisplayMirrorState.selectedRegionTokenId || ''),
      updatedAt: next.updatedAt || new Date().toISOString()
    };
    if (playerDisplayWindow && !playerDisplayWindow.isDestroyed()) {
      playerDisplayWindow.webContents.send('display:player:view', playerDisplayMirrorState);
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

app.whenReady().then(async () => {

  await ensureWorldDataDir();
  setupAutoUpdater();
  createWindow();
  const startupUpdateStatus = await checkForUpdatesSafe(false);
  if (startupUpdateStatus?.verified === true) {
    try {
      await setupStartupNetworkRealtime();
    } catch (error) {
      debugLog('COMBAT_RUNTIME_REALTIME_BOOT_FAILED', { message: error.message, stack: error.stack });
    }
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
