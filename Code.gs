/**
 * Coaching — serveur Google Apps Script
 *
 * Rôle : garder les données de l'appli dans ton Google Drive et ranger
 * tes vidéos dans les bons dossiers (Domaine / Intention / Type / Technique).
 *
 * Mise en place (une seule fois) : voir README.md.
 */

const ROOT_NAME = 'Coaching';
const DOMAINS = ['Striking MMA', 'Lutte MMA', 'Grappling MMA', 'Shootboxing'];
const DATA_NAME = 'donnees-coaching.json';
const INBOX = 'À classer';
const VIDEO_EXT = /\.(mp4|mov|m4v|avi|mkv|webm|3gp|mpg|mpeg|wmv)$/i;
// Fichiers système du Mac, inutiles dans le Drive : supprimés au passage.
const JUNK = /^(\.DS_Store|Icon\r?|\._.*|Thumbs\.db|desktop\.ini)$/;

/* ---------- À lancer une fois depuis l'éditeur ---------- */
function setup() {
  const p = PropertiesService.getScriptProperties();
  const root = rootFolder_();
  DOMAINS.concat([INBOX]).forEach(n => child_(root, n, true));
  dataFile_();
  let key = p.getProperty('KEY');
  if (!key) { key = Utilities.getUuid().replace(/-/g, '').slice(0, 12); p.setProperty('KEY', key); }
  Logger.log('Dossier « %s » prêt dans ton Drive.', ROOT_NAME);
  Logger.log('CLÉ À COLLER DANS L’APPLI : %s', key);
}

/* ---------- Appli web ---------- */
function doGet() {
  return out_({ ok: true, app: 'Coaching', v: 6 });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Requête illisible' }); }
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || req.key !== key) return out_({ ok: false, error: 'Clé incorrecte' });
  // Lecture rapide, en petites demandes : les données, puis un dossier à la fois.
  if (req.action === 'data') {
    try { return out_({ ok: true, v: 6, data: readData_(), root: rootFolder_().getId() }); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'list') {
    try { return out_(Object.assign({ ok: true, v: 6 }, listFolder_(req.folder))); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'prune') {
    const done = [];
    (req.ids || []).slice(0, 100).forEach(function (id) { try { if (pruneFolder_(id)) done.push(id); } catch (e) {} });
    return out_({ ok: true, v: 6, pruned: done });
  }
  // Jeton temporaire (1 h) pour envoyer ou récupérer une vidéo directement depuis l'iPhone.
  if (req.action === 'token') {
    try {
      const folder = req.path && req.path.length ? ensurePath_(req.path).getId() : null;
      return out_({ ok: true, v: 6, token: ScriptApp.getOAuthToken(), folder: folder });
    } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'load') {
    // La lecture ne bloque personne : seul le ménage des dossiers vides attend son tour.
    try {
      const list = listVideos_();
      const lock = LockService.getScriptLock();
      if (lock.tryLock(1000)) { try { cleanEmpty_(rootFolder_(), 0); } finally { lock.releaseLock(); } }
      return out_({ ok: true, v: 6, data: readData_(), files: list.videos, others: list.others });
    } catch (err) {
      return out_({ ok: false, error: String(err && err.message || err) });
    }
  }
  if (req.action === 'share') {
    // Partage « toute personne disposant du lien » : nécessaire pour lire la vidéo dans l'appli installée.
    const done = [];
    (req.ids || []).slice(0, 50).forEach(function (id) {
      try { DriveApp.getFileById(id).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); done.push(id); } catch (e) {}
    });
    return out_({ ok: true, v: 6, shared: done });
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return out_({ ok: false, error: 'Serveur occupé, réessaie' });
  try {
    if (req.action === 'save') {
      if (req.data) writeData_(req.data);
      const res = applyMoves_(req.moves || []);
      return out_({ ok: true, v: 6, moved: res.moved, trashed: res.trashed });
    }
    return out_({ ok: false, error: 'Action inconnue' });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Données ---------- */
function readData_() {
  const f = dataFile_();
  const t = f.getBlob().getDataAsString('UTF-8');
  if (!t || !t.trim()) return null;
  try { return JSON.parse(t); } catch (e) { return null; }
}
function writeData_(d) {
  dataFile_().setContent(JSON.stringify(d));
}
function dataFile_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('DATA_ID');
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const root = rootFolder_();
  const it = root.getFilesByName(DATA_NAME);
  const f = it.hasNext() ? it.next() : root.createFile(DATA_NAME, '', 'application/json');
  p.setProperty('DATA_ID', f.getId());
  return f;
}

/* ---------- Dossiers ---------- */
function rootFolder_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('ROOT_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const it = DriveApp.getRootFolder().getFoldersByName(ROOT_NAME);
  const f = it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(ROOT_NAME);
  p.setProperty('ROOT_ID', f.getId());
  return f;
}
function child_(parent, name, create) {
  const it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return create ? parent.createFolder(name) : null;
}
function ensurePath_(path) {
  let f = rootFolder_();
  path.forEach(n => { f = child_(f, clean_(n), true); });
  return f;
}
function clean_(s) { return String(s || 'Sans nom').replace(/[\/\\]/g, '-').trim() || 'Sans nom'; }

/* Liste toutes les vidéos rangées sous « Coaching », avec leur chemin.
   Au passage : supprime les fichiers système du Mac et repère les raccourcis (« alias »). */
function listVideos_() {
  const videos = [], others = [];
  const walk = (folder, path) => {
    const files = folder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      const name = f.getName();
      const mime = f.getMimeType() || '';
      if (JUNK.test(name)) { try { f.setTrashed(true); } catch (e) {} continue; }
      if (mime.indexOf('video/') === 0 || VIDEO_EXT.test(name)) videos.push({ id: f.getId(), name: name, path: path, size: f.getSize(), at: f.getDateCreated().getTime() });
      else if ((/\salias$/i.test(name) || (mime === 'application/octet-stream' && name.indexOf('.') < 0)) && f.getSize() < 20000) others.push({ id: f.getId(), name: name, path: path, size: f.getSize() });
    }
    const subs = folder.getFolders();
    while (subs.hasNext()) { const s = subs.next(); walk(s, path.concat([s.getName()])); }
  };
  walk(rootFolder_(), []);
  return { videos: videos, others: others };
}

/* Un seul dossier : ses vidéos, ses raccourcis et ses sous-dossiers. */
function listFolder_(id) {
  const root = rootFolder_();
  const folder = id ? DriveApp.getFolderById(id) : root;
  const videos = [], others = [], folders = [];
  let count = 0;
  const files = folder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    if (JUNK.test(name)) { try { f.setTrashed(true); } catch (e) {} continue; }
    count++;
    const mime = f.getMimeType() || '';
    if (mime.indexOf('video/') === 0 || VIDEO_EXT.test(name)) videos.push({ id: f.getId(), name: name, size: f.getSize(), at: f.getDateCreated().getTime() });
    else if ((/\salias$/i.test(name) || (mime === 'application/octet-stream' && name.indexOf('.') < 0)) && f.getSize() < 20000) others.push({ id: f.getId(), name: name, size: f.getSize() });
  }
  const subs = folder.getFolders();
  while (subs.hasNext()) { const s = subs.next(); folders.push({ id: s.getId(), name: s.getName() }); }
  return { videos: videos, others: others, folders: folders, count: count };
}

/* Met un dossier vide à la corbeille (jamais « Coaching », les domaines ni « À classer »). */
function pruneFolder_(id) {
  const root = rootFolder_();
  if (id === root.getId()) return false;
  const f = DriveApp.getFolderById(id);
  const parents = f.getParents();
  if (parents.hasNext() && parents.next().getId() === root.getId() && DOMAINS.concat([INBOX]).indexOf(f.getName()) >= 0) return false;
  const empty = folder => {
    const files = folder.getFiles();
    while (files.hasNext()) { if (!JUNK.test(files.next().getName())) return false; }
    const subs = folder.getFolders();
    while (subs.hasNext()) { if (!empty(subs.next())) return false; }
    return true;
  };
  if (!empty(f)) return false;
  f.setTrashed(true);
  return true;
}

/* Range les vidéos demandées par l'appli, ou les met à la corbeille. */
function applyMoves_(moves) {
  const moved = [], trashed = [];
  const start = Date.now();
  const cache = {};
  const folderFor = path => { const k = path.map(clean_).join('/'); if (!cache[k]) cache[k] = ensurePath_(path); return cache[k]; };
  moves.forEach(m => {
    if (Date.now() - start > 40000) return; // le reste sera fait à l'envoi suivant
    try {
      const file = DriveApp.getFileById(m.id);
      if (m.trash) { file.setTrashed(true); trashed.push(m.id); return; }
      const folder = folderFor(m.path);
      const parents = file.getParents();
      const inPlace = parents.hasNext() && parents.next().getId() === folder.getId();
      if (!inPlace) file.moveTo(folder);
      if (m.name) {
        const ext = (file.getName().match(/\.[a-z0-9]{2,4}$/i) || [''])[0];
        const wanted = clean_(m.name) + ext;
        if (file.getName() !== wanted) file.setName(wanted);
        try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
      }
      moved.push({ id: m.id, path: m.path, name: m.name });
    } catch (e) {
      // Fichier introuvable (déjà supprimé à la main) : on le considère comme traité.
      if (m.trash) trashed.push(m.id);
    }
  });
  return { moved: moved, trashed: trashed };
}

/* Supprime les dossiers vides (jamais les dossiers de domaine ni « À classer »). */
function cleanEmpty_(folder, depth) {
  const keep = DOMAINS.concat([INBOX]);
  const subs = folder.getFolders();
  while (subs.hasNext()) {
    const s = subs.next();
    cleanEmpty_(s, depth + 1);
    if (depth === 0 && keep.indexOf(s.getName()) >= 0) continue;
    if (!s.getFiles().hasNext() && !s.getFolders().hasNext()) s.setTrashed(true);
  }
  if (depth === 0) keep.forEach(n => child_(folder, n, true));
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
