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
  return out_({ ok: true, app: 'Coaching', v: 7 });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Requête illisible' }); }
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || req.key !== key) return out_({ ok: false, error: 'Clé incorrecte' });
  // Lecture rapide, en petites demandes : les données, puis un dossier à la fois.
  if (req.action === 'data') {
    try { return out_({ ok: true, v: 7, data: readData_(), root: rootFolder_().getId() }); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'list') {
    try { return out_(Object.assign({ ok: true, v: 7 }, listFolder_(req.folder))); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'prune') {
    const done = [];
    (req.ids || []).slice(0, 100).forEach(function (id) { try { if (pruneFolder_(id)) done.push(id); } catch (e) {} });
    return out_({ ok: true, v: 7, pruned: done });
  }
  // Jeton temporaire (1 h) pour envoyer ou récupérer une vidéo directement depuis l'iPhone.
  if (req.action === 'token') {
    try {
      const folder = req.path && req.path.length ? ensurePath_(req.path).getId() : null;
      return out_({ ok: true, v: 7, token: ScriptApp.getOAuthToken(), folder: folder });
    } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'load') {
    // La lecture ne bloque personne : seul le ménage des dossiers vides attend son tour.
    try {
      const list = listVideos_();
      const lock = LockService.getScriptLock();
      if (lock.tryLock(1000)) { try { cleanEmpty_(rootFolder_(), 0); } finally { lock.releaseLock(); } }
      return out_({ ok: true, v: 7, data: readData_(), files: list.videos, others: list.others });
    } catch (err) {
      return out_({ ok: false, error: String(err && err.message || err) });
    }
  }
  // Onglet Actu : compétitions lues sur les sites des fédérations, gardées en cache (6 h).
  if (req.action === 'actu') {
    try { return out_(Object.assign({ ok: true, v: 7 }, actu_(req.urls || {}, !!req.force))); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'share') {
    // Partage « toute personne disposant du lien » : nécessaire pour lire la vidéo dans l'appli installée.
    const done = [];
    (req.ids || []).slice(0, 50).forEach(function (id) {
      try { DriveApp.getFileById(id).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); done.push(id); } catch (e) {}
    });
    return out_({ ok: true, v: 7, shared: done });
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return out_({ ok: false, error: 'Serveur occupé, réessaie' });
  try {
    if (req.action === 'save') {
      if (req.data) writeData_(req.data);
      const res = applyMoves_(req.moves || []);
      return out_({ ok: true, v: 7, moved: res.moved, trashed: res.trashed });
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


/* ---------- Actu : compétitions des fédérations ---------- */
// Seules les compétitions proches du MMA : FMMAF (MMA, sans les passages de grades),
// FFK (Karaté Mix), FFKMDA (kickboxing). Chaque source est vérifiée à chaque lecture :
// si le site ne se lit plus, on garde les anciennes dates, on le signale dans l'appli et par e-mail.
const ACTU_SOURCES = {
  fmmaf: { name: 'FMMAF', url: 'https://www.fmmaf.fr/calendrier-evenement-mma-france/', url2: 'https://fmmaf.smoothcomp.com/en/federation/84/events/upcoming' },
  ffk: { name: 'FFK', url: 'https://www.ffkarate.fr/wp-json/wp/v2/calendrier?per_page=100&orderby=date&order=desc' },
  ffkmda: { name: 'FFKMDA', url: 'https://www.ffkmda.com/calendrier/?sort_cats%5B%5D=21&sort_disciplines%5B%5D=17' }
};
const ACTU_FILE = 'actu-coaching.json';
const ACTU_REV = 2; // à changer quand les règles de tri changent : la liste gardée est alors relue
// Circuit fédéral uniquement (championnats, coupes, Open, ligues, sélections) : jamais les galas.
function isFed_(name) { const n = noAccent_(name); return /championnat|coupe|open|league|ligue|region|departement|criterium|selection|tournoi|trophee/.test(n) && !/gala|fight night|nuit des/.test(n); }
// Smoothcomp (inscriptions FMMAF : MMA League, Coupe et Championnat de France) : la liste est dans la page (var events = [...]).
function parseSmooth_(html) {
  const m = html.match(/var events = (\[[\s\S]*?\]);?\s*\n/); if (!m) return { ok: false, events: [] };
  let d; try { d = JSON.parse(m[1]); } catch (e) { return { ok: false, events: [] }; }
  const out = [];
  d.forEach(function (x) {
    if (!x || !/^\d{4}-\d{2}-\d{2}/.test(x.startdate || '')) return;
    const city = String(x.location_city || '').trim();
    out.push({ name: unHtml_(x.title), date: x.startdate.slice(0, 10), place: city ? city.charAt(0).toUpperCase() + city.slice(1) : '', url: x.url || '', reg: x.url || '', kind: 'MMA amateur' });
  });
  return { ok: true, events: out };
}
const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function noAccent_(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function unHtml_(t) { return String(t || '').replace(/<[^>]*>/g, ' ').replace(/&#8217;|&rsquo;/g, '’').replace(/&#8211;|&ndash;/g, '–').replace(/&amp;/g, '&').replace(/&#0?38;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'").replace(/&nbsp;| /g, ' ').replace(/\s+/g, ' ').trim(); }

function parseFmmaf_(html) {
  const out = []; let found = 0; const re = /<script type=.application\/ld\+json.>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) {
    let d; try { d = JSON.parse(m[1]); } catch (e) { continue; }
    if (!d || d['@type'] !== 'Event') continue; found++;
    const name = unHtml_(d.name); if (/grade/i.test(name)) continue;
    const dm = String(d.startDate || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (!dm) continue;
    const loc = [].concat(d.location || [])[0] || {};
    const addr = loc.address && loc.address.streetAddress ? loc.address.streetAddress : '';
    out.push({ name: name, date: dm[1] + '-' + pad2_(+dm[2]) + '-' + pad2_(+dm[3]), place: unHtml_([loc.name, (addr.match(/\d{5}\s+([^,]+)$/) || [])[1]].filter(Boolean).join(', ')), url: d.url || '', kind: 'MMA' });
  }
  return { ok: found > 0, events: out };
}
function parseFfk_(json, places) {
  let d; try { d = JSON.parse(json); } catch (e) { return { ok: false, events: [] }; }
  if (!Array.isArray(d)) return { ok: false, events: [] };
  const out = [];
  d.forEach(function (x) {
    const name = unHtml_(x.title && x.title.rendered); const a = x.acf || {};
    if (!/karat[eé] ?mix|kmx/i.test(name) || /stage|report/i.test(name)) return;
    const dm = String(a.date_debut || '').match(/^(\d{4}-\d{2}-\d{2})/); if (!dm) return;
    const locId = [].concat(x['event-location'] || [])[0];
    out.push({ name: name, date: dm[1], place: (places && places[locId]) || '', url: x.link || '', reg: a.event_form_link || '', kind: 'Karaté Mix' });
  });
  return { ok: true, events: out, locIds: d.map(function (x) { return [].concat(x['event-location'] || [])[0]; }).filter(Boolean) };
}
function parseFfkmda_(html) {
  const out = []; let found = 0; const re = /<article class="ffkmda-events-post[^"]*">([\s\S]*?)<\/article>/g; let m;
  while ((m = re.exec(html))) {
    found++; const b = m[1];
    const dt = (b.match(/ffkmda-events-post-date"><span>(\d{1,2})<br\s*\/?>([^<]+)<br\s*\/?>(\d{4})/) || []);
    const type = unHtml_((b.match(/ffkmda-events-post-type">([^<]*)</) || [])[1]);
    const a = b.match(/<h4><a href="([^"]+)">([\s\S]*?)<\/a><\/h4>/) || [];
    const mo = MOIS[noAccent_(dt[2] || '').trim()];
    if (!dt[1] || !mo || !a[2] || !/kickboxing/i.test(type)) continue;
    out.push({ name: unHtml_(a[2]), date: dt[3] + '-' + pad2_(mo) + '-' + pad2_(+dt[1]), place: '', url: a[1], kind: type.replace(/([a-z])([A-Z])/g, '$1 · $2') });
  }
  return { ok: found > 0, events: out };
}
function fetch_(url) {
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (Coaching)' } });
  if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
  return r.getContentText();
}
function readSource_(id, url) {
  if (id === 'fmmaf') {
    let a = { ok: false, events: [] }, b = { ok: false, events: [] }, err = '';
    try { a = parseFmmaf_(fetch_(url)); } catch (e) { err = String(e && e.message || e); }
    try { b = parseSmooth_(fetch_(ACTU_SOURCES.fmmaf.url2)); } catch (e) {}
    const seen = {}; const all = b.events.concat(a.events).filter(function (e) { const k = e.date + '|' + noAccent_(e.name); if (seen[k]) return false; seen[k] = 1; return true; });
    return { ok: a.ok || b.ok, events: all, err: err };
  }
  if (id === 'ffkmda') return parseFfkmda_(fetch_(url));
  if (id === 'ffk') {
    const json = fetch_(url); const first = parseFfk_(json, {});
    const ids = first.events.length ? first.locIds : []; const places = {};
    if (ids.length) {
      try { JSON.parse(fetch_('https://www.ffkarate.fr/wp-json/wp/v2/event-location?per_page=100&include=' + ids.filter(function (v, i, a) { return a.indexOf(v) === i; }).join(','))).forEach(function (t) { places[t.id] = unHtml_(t.name); }); } catch (e) {}
    }
    return parseFfk_(json, places);
  }
  return { ok: false, events: [] };
}
function actuFile_() {
  const root = rootFolder_(); const it = root.getFilesByName(ACTU_FILE);
  return it.hasNext() ? it.next() : root.createFile(ACTU_FILE, '{}', 'application/json');
}
function actu_(urls, force) {
  const f = actuFile_(); let c = {}; try { c = JSON.parse(f.getBlob().getDataAsString()) || {}; } catch (e) {}
  c.sources = c.sources || {}; c.events = c.events || {};
  if (c.rev !== ACTU_REV) { c.at = 0; c.rev = ACTU_REV; Object.keys(c.events).forEach(function (k) { c.events[k] = (c.events[k] || []).filter(function (e) { return isFed_(e.name) || e.src === 'ffk'; }); }); }
  const fresh = c.at && Date.now() - c.at < 6 * 3600 * 1000 && JSON.stringify(c.urls || {}) === JSON.stringify(urls);
  if (fresh && !force) return { at: c.at, sources: c.sources, events: [].concat.apply([], Object.keys(c.events).map(function (k) { return c.events[k]; })) };
  const lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return { at: c.at || 0, sources: c.sources, events: [].concat.apply([], Object.keys(c.events).map(function (k) { return c.events[k]; })) };
  try {
    const today = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); const broke = [];
    Object.keys(ACTU_SOURCES).forEach(function (id) {
      const url = urls[id] || ACTU_SOURCES[id].url; const prev = c.sources[id] || {};
      let res; try { res = readSource_(id, url); } catch (e) { res = { ok: false, events: [], err: String(e && e.message || e) }; }
      if (res.ok) {
        c.events[id] = res.events.filter(function (e) { return e.date >= today && (id === 'ffk' || isFed_(e.name)); }).map(function (e) { e.src = id; e.fed = ACTU_SOURCES[id].name; return e; });
        c.sources[id] = { ok: true, at: Date.now(), n: c.events[id].length, url: url };
      } else {
        c.events[id] = (c.events[id] || []).filter(function (e) { return e.date >= today; });
        c.sources[id] = { ok: false, since: prev.ok === false ? prev.since : Date.now(), url: url, err: res.err || 'Aucune compétition trouvée sur la page' };
        if (prev.ok !== false) broke.push(ACTU_SOURCES[id].name);
      }
    });
    c.at = Date.now(); c.urls = urls;
    f.setContent(JSON.stringify(c));
    if (broke.length) {
      try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Coaching : calendrier illisible (' + broke.join(', ') + ')', 'Le calendrier ' + broke.join(', ') + ' ne se lit plus : le site a sans doute changé.\n\nOuvre l’onglet Actu de l’appli Coaching pour mettre à jour la source, ou envoie la nouvelle adresse de la page à Claude.'); } catch (e) {}
    }
  } finally { lock.releaseLock(); }
  return { at: c.at, sources: c.sources, events: [].concat.apply([], Object.keys(c.events).map(function (k) { return c.events[k]; })) };
}
