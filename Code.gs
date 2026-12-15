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
function doGet(e) {
  // Page des élèves : seulement les séances que le coach a choisi de partager, sans clé.
  if (e && e.parameter && e.parameter.p === 'eleves') {
    const d = readData_() || {}; const pub = d.pub || {};
    return out_({ ok: true, v: 11, title: pub.title || 'Séances', sessions: pub.sessions || [] });
  }
  return out_({ ok: true, app: 'Coaching', v: 11 });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Requête illisible' }); }
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || req.key !== key) return out_({ ok: false, error: 'Clé incorrecte' });
  // Lecture rapide, en petites demandes : les données, puis un dossier à la fois.
  if (req.action === 'data') {
    try { return out_({ ok: true, v: 11, data: readData_(), root: rootFolder_().getId() }); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'list') {
    try { return out_(Object.assign({ ok: true, v: 11 }, listFolder_(req.folder))); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'prune') {
    const done = [];
    (req.ids || []).slice(0, 100).forEach(function (id) { try { if (pruneFolder_(id)) done.push(id); } catch (e) {} });
    return out_({ ok: true, v: 11, pruned: done });
  }
  // Jeton temporaire (1 h) pour envoyer ou récupérer une vidéo directement depuis l'iPhone.
  if (req.action === 'token') {
    try {
      const folder = req.path && req.path.length ? ensurePath_(req.path).getId() : null;
      return out_({ ok: true, v: 11, token: ScriptApp.getOAuthToken(), folder: folder });
    } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'load') {
    // La lecture ne bloque personne : seul le ménage des dossiers vides attend son tour.
    try {
      const list = listVideos_();
      const lock = LockService.getScriptLock();
      if (lock.tryLock(1000)) { try { cleanEmpty_(rootFolder_(), 0); } finally { lock.releaseLock(); } }
      return out_({ ok: true, v: 11, data: readData_(), files: list.videos, others: list.others });
    } catch (err) {
      return out_({ ok: false, error: String(err && err.message || err) });
    }
  }
  // Onglet Actu : compétitions lues sur les sites des fédérations, gardées en cache (6 h).
  if (req.action === 'cards') {
    try { return out_(Object.assign({ ok: true, v: 11 }, cards_(!!req.force))); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'stats') {
    try { return out_(Object.assign({ ok: true, v: 11 }, stats_(!!req.force))); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'actu') {
    try { return out_(Object.assign({ ok: true, v: 11 }, actu_(req.urls || {}, !!req.force))); }
    catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  }
  if (req.action === 'share') {
    // Partage « toute personne disposant du lien » : nécessaire pour lire la vidéo dans l'appli installée.
    const done = [];
    (req.ids || []).slice(0, 50).forEach(function (id) {
      try { DriveApp.getFileById(id).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); done.push(id); } catch (e) {}
    });
    return out_({ ok: true, v: 11, shared: done });
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return out_({ ok: false, error: 'Serveur occupé, réessaie' });
  try {
    if (req.action === 'save') {
      if (req.data) writeData_(req.data);
      const res = applyMoves_(req.moves || []);
      return out_({ ok: true, v: 11, moved: res.moved, trashed: res.trashed });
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
  ffk: { name: 'FFK', url: 'https://www.ffkarate.fr/wp-json/wp/v2/calendrier?per_page=100&search=mix&orderby=date&order=desc' },
  ffkmda: { name: 'FFKMDA', url: 'https://www.ffkmda.com/calendrier/?sort_cats%5B%5D=21&sort_disciplines%5B%5D=17' }
};
const ACTU_FILE = 'actu-coaching.json';
const ACTU_REV = 3; // à changer quand les règles de tri changent : la liste gardée est alors relue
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

// ---------- Actu : cartes de combats (Wikipédia, sans jamais montrer le vainqueur en premier) ----------
const CARDS_FILE = 'cartes-coaching.json';
const WIKI_API = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&redirects=1&action=parse&prop=wikitext&page=';
const CARD_ORGS = {
  ufc: { name: 'UFC', list: 'List_of_UFC_events', section: 'Scheduled events' },
  pfl: { name: 'PFL' }, hexagone: { name: 'Hexagone MMA' }, ares: { name: 'ARES' }, mvp: { name: 'MVP' }
};
const MONTHS_EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function wiki_(page) {
  const r = UrlFetchApp.fetch(WIKI_API + encodeURIComponent(page), { muteHttpExceptions: true, headers: { 'User-Agent': 'CoachingApp/1.0 (personal use; MMA coach calendar)', 'Api-User-Agent': 'CoachingApp/1.0 (personal use)' } });
  if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
  const j = JSON.parse(r.getContentText()); if (j.error) throw new Error(j.error.info || 'Page introuvable');
  return { title: j.parse.title, text: j.parse.wikitext };
}
// [[Page|Libellé]] -> Libellé ; enlève références, commentaires et modèles simples.
function wikiPlain_(t) {
  return String(t || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\{\{flagathlete\|([^|}]*)[^}]*\}\}/gi, '$1').replace(/\{\{[^{}]*\}\}/g, '').replace(/'''?/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}
function wikiLink_(t) { const m = String(t || '').match(/\[\[([^\]|]+)/); return m ? m[1].trim() : ''; }
function wikiDate_(t) {
  const m = String(t || '').match(/\{\{dts\|(\d{4})\|([A-Za-z]{3})[a-z]*\|(\d{1,2})/); if (!m) return '';
  const mo = MONTHS_EN[m[2].toLowerCase()]; return mo ? m[1] + '-' + pad2_(mo) + '-' + pad2_(+m[3]) : '';
}
// Tableau « Scheduled events » : nom, page, date, salle, ville (les rowspan reprennent la ligne précédente).
function parseWikiSchedule_(text) {
  const i = text.indexOf('{|'); if (i < 0) return [];
  const rows = text.slice(i).split(/\n\|-/).slice(1); const out = []; let last = {};
  rows.forEach(function (r) {
    const cells = r.split(/\n\|/).map(function (c) { return c.replace(/^\|/, '').replace(/^[^|\[{]*rowspan=\d+\|/, '').trim(); }).filter(function (c, k) { return k > 0 || c; });
    if (cells.length < 2) return;
    const date = wikiDate_(cells[1]); if (!date) return;
    const cols = cells.filter(function (c) { return !/^<ref/.test(c); });
    const ev = { name: wikiPlain_(cells[0]), page: wikiLink_(cells[0]), date: date, venue: cols[2] !== undefined ? wikiPlain_(cols[2]) : last.venue, place: cols[3] !== undefined ? wikiPlain_(cols[3]) : last.place };
    if (!ev.name || /^TBA$/i.test(ev.name)) return;
    last = ev; out.push(ev);
  });
  return out;
}
// Carte : {{MMAevent card|Titre}} puis {{MMAevent bout|Catégorie|A|vs. / def.|B|méthode|round|temps|notes}}.
function parseWikiCard_(text) {
  const sections = []; let cur = null; const re = /\{\{MMAevent (card|bout)\s*\|([\s\S]*?)\n?\}\}/g; let m;
  while ((m = re.exec(text))) {
    if (m[1] === 'card') { cur = { title: wikiPlain_(m[2].split('|')[0]), bouts: [] }; sections.push(cur); continue; }
    const p = m[2].split(/\n?\|/).map(function (x) { return x.trim(); });
    if (!cur) { cur = { title: 'Carte', bouts: [] }; sections.push(cur); }
    const a = wikiPlain_(p[1]).replace(/\s*\(c\)$/, ' (c)'), b = wikiPlain_(p[3]); if (!a || !b) continue;
    const done = /^def/i.test(p[2] || '') || /draw|no contest/i.test(p[2] || '');
    const bout = { w: wikiPlain_(p[0]), a: a, b: b, note: wikiPlain_(p[7] || '') };
    if (done) {
      // Jamais le vainqueur en premier : ordre alphabétique, résultat à part.
      if (b.toLowerCase() < a.toLowerCase()) { bout.a = b; bout.b = a; }
      bout.res = { win: /^def/i.test(p[2]) ? a.replace(/\s*\(c\)$/, '') : '', how: wikiPlain_(p[4] || ''), round: wikiPlain_(p[5] || ''), time: wikiPlain_(p[6] || ''), draw: !/^def/i.test(p[2]) ? wikiPlain_(p[2]) : '' };
    }
    cur.bouts.push(bout);
  }
  const ann = []; const am = text.match(/==\s*Announced bouts\s*==([\s\S]*?)\n==/);
  if (am) am[1].split('\n').forEach(function (l) { const x = l.match(/^\*\s*([^:]+?)\s*bout:\s*(.+?)\s+vs\.\s+(.+)$/i); if (x) ann.push({ w: wikiPlain_(x[1]), a: wikiPlain_(x[2]), b: wikiPlain_(x[3]) }); });
  return { sections: sections.filter(function (s) { return s.bouts.length; }), announced: ann };
}

// ---- Sites officiels (PFL, Hexagone, ARES, MVP). Chaque lecteur renvoie [{ name, date, venue, place, url, sections, announced }].
// « ZÉNITH PARIS LA VILLETTE » -> « Zénith Paris la Villette » ; un texte déjà en minuscules ne change pas.
function caps_(t) { t = String(t || ''); if (t !== t.toUpperCase()) return t; return t.toLowerCase().replace(/(^|[\s'’(-])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }).replace(/ (La|Le|Les|De|Du|Des|D'|Et) /g, function (m) { return m.toLowerCase(); }).replace(/\bMma\b/g, 'MMA'); }
function iso_(d, m, y) { return y + '-' + pad2_(+m) + '-' + pad2_(+d); }
// Données structurées schema.org (SportsEvent) : date, salle et combats « A vs B ».
function ldEvent_(html) {
  let best = null; const re = /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g; let m;
  const walk = function (x) { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x['@type'] === 'SportsEvent' && (!best || (x.competitor || []).length > (best.competitor || []).length)) best = x;
    Object.keys(x).forEach(function (k) { if (k !== 'subEvent') walk(x[k]); }); };
  while ((m = re.exec(html))) { try { walk(JSON.parse(m[1])); } catch (e) {} }
  if (!best) return null;
  const bouts = [];
  if (best.subEvent && best.subEvent.length) best.subEvent.forEach(function (x) { const c = x.competitor || []; const n = c.length >= 2 ? [c[0].name, c[1].name] : String(x.name || '').split(/\s+vs\.?\s+/i); if (n[0] && n[1]) bouts.push({ w: '', a: unHtml_(n[0]), b: unHtml_(n[1]) }); });
  else { const c = best.competitor || []; for (let i = 0; i + 1 < c.length; i += 2) bouts.push({ w: '', a: unHtml_(c[i].name), b: unHtml_(c[i + 1].name) }); }
  const loc = best.location || {};
  return { name: unHtml_(best.name), date: String(best.startDate || '').slice(0, 10), venue: unHtml_(loc.name || ''), place: unHtml_(typeof loc.address === 'string' ? loc.address : (loc.address && loc.address.addressLocality) || ''), sport: best.sport || '', bouts: bouts };
}
// Avant le combat comme après : jamais d'ordre qui trahit le vainqueur.
function abc_(b) { if (b.b.toLowerCase() < b.a.toLowerCase()) { const t = b.a; b.a = b.b; b.b = t; } return b; }
function cardOf_(bouts, title) { return bouts.length ? [{ title: title || 'Fight card', bouts: bouts.map(abc_) }] : []; }
// Sans année sur la page : l'année qui place la date au plus près d'aujourd'hui.
function nearYear_(m, d) { const now = new Date(); let best = ''; [-1, 0, 1].forEach(function (k) { const y = now.getFullYear() + k; const t = new Date(y, m - 1, d); if (!best || Math.abs(t - now) < Math.abs(new Date(best) - now)) best = iso_(d, m, y); }); return best; }
function readPfl_(from, max) {
  const html = fetch_('https://pflmma.com/events'); const cut = html.indexOf('id="nav-past"');
  const list = []; let pos = 0; html.split('<div class="event-hub ').forEach(function (b, k) {
    const start = pos; pos += b.length + 22; if (!k) return; const past = cut >= 0 && start > cut;
    const url = (b.match(/href="(https:\/\/pflmma\.com\/event\/[^"]+)"/) || [])[1]; const dt = b.match(/<h6[^>]*>\s*[A-Za-z]{3},\s*([A-Za-z]{3})[a-z]*\s+(\d{1,2})\s*<\/h6>/);
    if (!url || !dt) return; const mo = MONTHS_EN[dt[1].toLowerCase()]; if (!mo) return;
    list.push({ url: url, past: past, date: nearYear_(mo, +dt[2]), name: unHtml_((b.match(/<h3[^>]*>([\s\S]*?)<\/h3>/) || [])[1]), venue: unHtml_((b.match(/<p[^>]*>([\s\S]*?)<\/p>/) || [])[1]) });
  });
  if (!list.length) throw new Error('Aucun événement trouvé');
  // La liste n'a pas l'année : la vraie date vient de la page de l'événement (un gala passé peut dater d'une autre année).
  // À venir en priorité, puis au plus 3 galas récents (à confirmer par leur page).
  const seen = {}; const ok = list.filter(function (e) { if (seen[e.url] || e.date < from) return false; seen[e.url] = 1; return true; }).sort(function (x, y) { return x.date.localeCompare(y.date); });
  return ok.filter(function (e) { return !e.past; }).slice(0, max).concat(ok.filter(function (e) { return e.past; }).slice(0, 3)).map(function (e) {
      let ld = null; try { ld = ldEvent_(fetch_(e.url)); } catch (err) {}
      if (e.past && !(ld && ld.date)) return null;
      return { name: e.name || (ld && ld.name), date: (ld && ld.date) || e.date, venue: e.venue, place: '', url: e.url, sections: cardOf_(ld ? ld.bouts : []), announced: [] };
    }).filter(function (e) { return e && e.date >= from; }).sort(function (x, y) { return x.date.localeCompare(y.date); }).slice(0, max);
}
function readMvp_(from, max) {
  const html = fetch_('https://www.mostvaluablepromotions.com/events/?filter=upcoming'); const list = [];
  html.split('<div class="event-card ').slice(1).forEach(function (b) {
    const url = (b.match(/href="(https:\/\/www\.mostvaluablepromotions\.com\/event\/[^"]+)"/) || [])[1]; const dt = b.match(/([A-Z]+)\s+(\d{1,2}),\s+(\d{4})\s*<\/h2>/);
    if (!url || !dt) return; const mo = MONTHS_EN[dt[1].slice(0, 3).toLowerCase()]; if (!mo) return;
    const loc = unHtml_((b.match(/📍\s*([^<]+)</) || [])[1]); const i = loc.indexOf(',');
    list.push({ url: url, date: iso_(dt[2], mo, dt[3]), name: unHtml_((b.match(/font-zuume[^>]*>([\s\S]*?)<\/p>/) || [])[1]), venue: i > 0 ? loc.slice(0, i) : loc, place: i > 0 ? loc.slice(i + 1).trim() : '', boxing: /^[^"]*event-boxing/.test(b) });
  });
  if (!list.length) throw new Error('Aucun événement trouvé');
  const seen = {}; return list.filter(function (e) { if (seen[e.url] || e.date < from) return false; seen[e.url] = 1; return true; })
    .sort(function (x, y) { return x.date.localeCompare(y.date); }).slice(0, max).map(function (e) {
      let ld = null; try { ld = ldEvent_(fetch_(e.url)); } catch (err) {}
      return { name: e.name, date: e.date, venue: e.venue, place: e.place, url: e.url, sport: e.boxing || /boxing/i.test(ld && ld.sport) ? 'Boxe' : '', sections: cardOf_(ld ? ld.bouts : []), announced: [] };
    });
}
function readAres_(from, max) {
  const list = []; const one = function (html, past) {
    html.split('<div class="competition-resume ').slice(1).forEach(function (b) {
      const dt = b.match(/(\d{2})\/(\d{2})\/(\d{4})/); const id = (b.match(/competition=(\d+)/) || [])[1]; const name = unHtml_((b.match(/title="([^"]+)"/) || [])[1]);
      if (dt && name) list.push({ date: iso_(dt[1], dt[2], dt[3]), name: name, url: id ? 'https://www.aresfighting.com/events/?competition=' + id : 'https://www.aresfighting.com/events/', id: id });
    });
  };
  one(fetch_('https://www.aresfighting.com/events/'));
  if (!list.length) throw new Error('Aucun événement trouvé');
  try { one(fetch_('https://www.aresfighting.com/events/?filter=past')); } catch (e) {}
  const seen = {}; return list.filter(function (e) { if (seen[e.name] || e.date < from) return false; seen[e.name] = 1; return true; })
    .sort(function (x, y) { return x.date.localeCompare(y.date); }).slice(0, max).map(function (e) {
      const bouts = []; if (e.id) { try {
        fetch_(e.url).split('<div class="fighter-line').slice(1).forEach(function (b) { const n = b.match(/<h4>([\s\S]*?)<\/h4>[\s\S]*?<h4>([\s\S]*?)<\/h4>/); if (n) bouts.push({ w: unHtml_((b.match(/<h3>([\s\S]*?)<\/h3>/) || [])[1]), a: unHtml_(n[1]), b: unHtml_(n[2]) }); });
      } catch (err) {} }
      return { name: e.name, date: e.date, venue: '', place: '', url: e.url, sections: cardOf_(bouts), announced: [] };
    });
}
// Hexagone ne publie la carte qu'après le gala, avec les résultats (vainqueur en premier) : ordre alphabétique, résultat à part.
function parseHexCard_(html) {
  const lines = String(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '')).split(/<[^>]+>/).map(unHtml_).filter(function (x) { return x; });
  const sections = []; let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^(MAIN CARD|UNDERCARD|PRELIMS)$/i.test(l)) { cur = { title: /main/i.test(l) ? 'Main card' : 'Preliminary card', bouts: [] }; sections.push(cur); continue; }
    if (l !== 'WINNER' || !cur) continue;
    const a = lines[i - 1]; const get = function (k) { for (let j = i; j < Math.min(lines.length, i + 16); j++) if (lines[j] === k) return lines[j + 1] || ''; return ''; };
    let w = ''; for (let j = i; j < i + 8; j++) if (lines[j] === 'ROUND') { w = lines[j - 1]; break; }
    let b = ''; for (let j = i; j < Math.min(lines.length, i + 18); j++) if (/^DOWN TO/.test(lines[j])) { b = lines[j + 1] || ''; break; }
    if (!a || !b) continue;
    cur.bouts.push(abc_({ w: w, a: a, b: b, res: { win: a, how: get('METHOD'), round: get('ROUND'), time: get('TIME'), draw: '' } }));
  }
  return sections.filter(function (x) { return x.bouts.length; });
}
function readHexagone_(from, max) {
  const html = fetch_('https://hexagonemma.fr/evenements/'); const list = [];
  html.split('<article class="bde-loop-item').slice(1).forEach(function (b) {
    const dt = b.match(/<p>\s*(\d{2})\/(\d{2})\/(\d{2,4})\s*(?:&#8211;|–|-)\s*([\s\S]*?)<\/p>/); const name = unHtml_((b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1]);
    if (!dt || !name) return; const y = dt[3].length === 2 ? '20' + dt[3] : dt[3]; const v = unHtml_(dt[4]); const i = v.lastIndexOf(',');
    list.push({ date: iso_(dt[1], dt[2], y), name: caps_(name), venue: caps_(i > 0 ? v.slice(0, i).trim() : v), place: caps_(i > 0 ? v.slice(i + 1).trim() : ''), url: (b.match(/href="(https:\/\/hexagonemma\.fr\/event\/[^"]+)"/) || [])[1] || '' });
  });
  if (!list.length) throw new Error('Aucun événement trouvé');
  const seen = {}; return list.filter(function (e) { const k = e.date + e.name; if (seen[k] || e.date < from) return false; seen[k] = 1; return true; })
    .sort(function (x, y) { return x.date.localeCompare(y.date); }).slice(0, max).map(function (e) {
      let sections = []; if (e.url) { try { sections = parseHexCard_(fetch_(e.url)); } catch (err) {} }
      return { name: e.name, date: e.date, venue: e.venue, place: e.place, url: e.url || 'https://hexagonemma.fr/evenements/', sections: sections, announced: [] };
    });
}
const CARD_READERS = { pfl: readPfl_, mvp: readMvp_, ares: readAres_, hexagone: readHexagone_ };
function cards_(force) {
  const root = rootFolder_(); const it = root.getFilesByName(CARDS_FILE); const f = it.hasNext() ? it.next() : root.createFile(CARDS_FILE, '{}', 'application/json');
  let c = {}; try { c = JSON.parse(f.getBlob().getDataAsString()) || {}; } catch (e) {}
  c.sources = c.sources || {}; c.cards = c.cards || {};
  const out = function () { return { at: c.at || 0, sources: c.sources, cards: [].concat.apply([], Object.keys(c.cards).map(function (k) { return c.cards[k]; })) }; };
  if (c.at && Date.now() - c.at < 3 * 3600 * 1000 && !force) return out();
  const lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return out();
  try {
    const from = Utilities.formatDate(new Date(Date.now() - 3 * 864e5), 'Europe/Paris', 'yyyy-MM-dd');
    Object.keys(CARD_ORGS).forEach(function (id) {
      const o = CARD_ORGS[id]; const prev = c.sources[id] || {}; const old = {}; (c.cards[id] || []).forEach(function (x) { old[x.name] = x; });
      try {
        if (CARD_READERS[id]) {
          c.cards[id] = CARD_READERS[id](from, 4).map(function (e) {
            const sig = JSON.stringify(e.sections.map(function (s) { return s.bouts.map(function (b) { return [b.a, b.b].sort().join('/'); }); }));
            const o2 = old[e.name]; const changed = o2 && o2.sig && o2.sig !== sig && o2.sig !== '[]' ? Date.now() : (o2 && o2.changed) || 0;
            return { org: o.name, src: id, name: e.name, date: e.date, venue: e.venue || '', place: e.place || '', url: e.url || '', sport: e.sport || '', sections: e.sections, announced: e.announced || [], sig: sig, changed: changed };
          });
          c.sources[id] = { ok: true, at: Date.now(), n: c.cards[id].length }; return;
        }
        const list = wiki_(o.list); const sec = list.text.match(new RegExp('==\\s*' + o.section + '\\s*==([\\s\\S]*?)\\n==[^=]'));
        let evs = parseWikiSchedule_(sec ? sec[1] : '');
        // L'événement d'il y a 1 à 3 jours (déjà dans « Past events ») reste visible, sans le résultat.
        const past = list.text.match(/==\s*Past events\s*==([\s\S]*?)\n==[^=]/); if (past) evs = evs.concat(parseWikiSchedule_(past[1]).slice(0, 3));
        evs = evs.filter(function (e) { return e.date >= from; }).sort(function (x, y) { return x.date.localeCompare(y.date); }).slice(0, 6);
        if (!sec || (!evs.length && !parseWikiSchedule_(sec[1]).length)) throw new Error('Aucun événement trouvé');
        c.cards[id] = evs.map(function (e) {
          let card = { sections: [], announced: [] };
          if (e.page) { try { card = parseWikiCard_(wiki_(e.page).text); Utilities.sleep(400); } catch (err) {} }
          const sig = JSON.stringify(card.sections.map(function (s) { return s.bouts.map(function (b) { return [b.a, b.b].sort().join('/'); }); }));
          const o2 = old[e.name]; const changed = o2 && o2.sig && o2.sig !== sig ? Date.now() : (o2 && o2.changed) || 0;
          return { org: o.name, src: id, name: e.name, date: e.date, venue: e.venue || '', place: e.place || '', url: e.page ? 'https://en.wikipedia.org/wiki/' + encodeURIComponent(e.page.replace(/ /g, '_')) : '', sections: card.sections, announced: card.announced, sig: sig, changed: changed };
        });
        c.sources[id] = { ok: true, at: Date.now(), n: c.cards[id].length };
      } catch (err) {
        c.sources[id] = { ok: false, since: prev.ok === false ? prev.since : Date.now(), err: String(err && err.message || err) };
      }
    });
    c.at = Date.now(); f.setContent(JSON.stringify(c));
  } finally { lock.releaseLock(); }
  return out();
}

// ---- Stats UFC : données officielles ufcstats.com, recopiées chaque semaine dans un jeu de données public (GitHub).
const STATS_BASE = 'https://raw.githubusercontent.com/Greco1899/scrape_ufc_stats/main/';
const STATS_FILE = 'stats-coaching.json';
function csvRows_(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (ch !== '\r') f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function csvObjs_(text, cols) {
  const r = csvRows_(text); const h = r[0].map(function (x) { return x.trim(); }); const idx = cols.map(function (c) { return h.indexOf(c); });
  return r.slice(1).filter(function (x) { return x.length > 1; }).map(function (x) { const o = {}; cols.forEach(function (c, k) { o[c] = (x[idx[k]] || '').trim(); }); return o; });
}
const SUB_FAM = [[/rear naked/i, 'Étranglement arrière'], [/guillotine/i, 'Guillotine'], [/arm triangle|arm-triangle/i, 'Bras-tête'], [/triangle armbar/i, 'Triangle'], [/triangle/i, 'Triangle'], [/armbar/i, 'Clé de bras'], [/kimura/i, 'Kimura'], [/americana|keylock/i, 'Americana'], [/d'arce|darce/i, 'D’arce choke'], [/anaconda/i, 'Anaconda choke'], [/north.south/i, 'Étranglement nord-sud'], [/von flue/i, 'Von Flue'], [/ezekiel/i, 'Ezekiel'], [/peruvian/i, 'Peruvian necktie'], [/heel hook/i, 'Heel hook'], [/kneebar/i, 'Clé de genou'], [/ankle lock|achilles/i, 'Clé de cheville'], [/calf slicer/i, 'Calf slicer'], [/neck crank|twister|crucifix/i, 'Torsion de nuque'], [/omoplata/i, 'Omoplata'], [/gogoplata/i, 'Gogoplata'], [/inverted triangle/i, 'Triangle'], [/brabo|bulldog|choke/i, 'Autre étranglement']];
const SUB_POS = [[/standing/i, 'Debout'], [/bottom half/i, 'Depuis la demi-garde (dessous)'], [/half guard/i, 'Depuis la demi-garde'], [/bottom guard|from guard|guard/i, 'Depuis la garde (dessous)'], [/back control/i, 'Depuis le dos'], [/mount/i, 'Depuis la montée'], [/side control/i, 'Depuis le 100 kg'], [/drop to guard|drop to ground/i, 'En tirant la garde'], [/scramble/i, 'En scramble'], [/on ground/i, 'Au sol']];
function subFam_(d) { for (let i = 0; i < SUB_FAM.length; i++) if (SUB_FAM[i][0].test(d)) return SUB_FAM[i][1]; return 'Autre'; }
function subPos_(d) { for (let i = 0; i < SUB_POS.length; i++) if (SUB_POS[i][0].test(d)) return SUB_POS[i][1]; return ''; }
function koWeapon_(d) { return /flying knee|knee/i.test(d) ? 'Genou' : /elbow/i.test(d) ? 'Coude' : /kick|stomp|slam/i.test(d) ? (/slam/i.test(d) ? 'Projection' : 'Pied') : /punch/i.test(d) ? 'Poings' : ''; }
function koTarget_(d) { return /to head|head/i.test(d) ? 'tête' : /to body|body/i.test(d) ? 'corps' : /to leg|leg/i.test(d) ? 'jambe' : ''; }
function koWhere_(d) { return /at distance/i.test(d) ? 'À distance' : /in clinch/i.test(d) ? 'Au clinch' : /ground|mount|back control|guard|side control|half/i.test(d) ? 'Au sol' : /flying|spinning/i.test(d) ? 'À distance' : ''; }
function ofPair_(t) { const m = String(t || '').match(/(\d+)\s+of\s+(\d+)/); return m ? [+m[1], +m[2]] : [0, 0]; }
function top_(o, n) { return Object.keys(o).map(function (k) { return [k, o[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, n); }
// Catégories de poids UFC : id, nom, limite.
const STATS_WC = [['h57', 'Mouche', '57 kg'], ['h61', 'Coq', '61 kg'], ['h66', 'Plume', '66 kg'], ['h70', 'Léger', '70 kg'], ['h77', 'Mi-moyen', '77 kg'], ['h84', 'Moyen', '84 kg'], ['h93', 'Mi-lourd', '93 kg'], ['h120', 'Lourd', '120 kg'],
  ['f52', 'Paille', '52 kg'], ['f57', 'Mouche', '57 kg'], ['f61', 'Coq', '61 kg'], ['f66', 'Plume', '66 kg']];
function statsWc_(w) {
  const f = /women/i.test(w) ? 'f' : 'h';
  if (/light heavyweight/i.test(w)) return 'h93';
  if (/heavyweight/i.test(w)) return 'h120';
  if (/strawweight/i.test(w)) return 'f52';
  if (/flyweight/i.test(w)) return f + '57';
  if (/bantamweight/i.test(w)) return f + '61';
  if (/featherweight/i.test(w)) return f + '66';
  if (/lightweight/i.test(w)) return 'h70';
  if (/welterweight/i.test(w)) return 'h77';
  if (/middleweight/i.test(w)) return 'h84';
  return '';
}
function statsCompute_(resText, fsText, evText, nowMs) {
  const MON = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
  const evDate = {}; let last = 0;
  csvObjs_(evText, ['EVENT', 'DATE']).forEach(function (e) { const m = e.DATE.match(/([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})/); if (!m || MON[m[1].toLowerCase()] === undefined) return; const t = Date.UTC(+m[3], MON[m[1].toLowerCase()], +m[2]); if (t <= nowMs) { evDate[e.EVENT] = t; if (t > last) last = t; } });
  const PER = { an: nowMs - 365 * 864e5, cinq: nowMs - 5 * 365 * 864e5, tout: 0 };
  const B = {};
  const bucket = function (k, w) { const id = k + '|' + w; return B[id] || (B[id] = { fights: 0, ko: 0, sub: 0, dec: 0, other: 0, rounds: { '1': 0, '2': 0, '3': 0, '4-5': 0 }, subs: {}, subPos: {}, koW: {}, koWhere: {}, koTop: {}, st: { head: 0, body: 0, leg: 0, dist: 0, clinch: 0, ground: 0, landed: 0, att: 0 }, td: [0, 0], kd: 0, fsFights: {} }); };
  const targets = function (t, wc) { const out = []; Object.keys(PER).forEach(function (k) { if (t < PER[k]) return; out.push(bucket(k, 'all')); if (wc) out.push(bucket(k, wc)); }); return out; };
  const boutWc = {};
  csvObjs_(resText, ['EVENT', 'BOUT', 'WEIGHTCLASS', 'METHOD', 'ROUND', 'DETAILS']).forEach(function (r) {
    const t = evDate[r.EVENT]; if (t === undefined) return;
    const wc = statsWc_(r.WEIGHTCLASS || ''); boutWc[r.EVENT + '|' + r.BOUT] = wc;
    const m = r.METHOD, d = r.DETAILS.replace(/Technical Submission$/i, '');
    targets(t, wc).forEach(function (p) { p.fights++;
      let fin = false;
      if (/^KO|TKO/i.test(m)) { p.ko++; fin = true; const w = koWeapon_(d), g = koTarget_(d), wh = koWhere_(d); if (w) p.koW[w] = (p.koW[w] || 0) + 1; if (wh) p.koWhere[wh] = (p.koWhere[wh] || 0) + 1; if (w && wh && /doctor/i.test(m) === false) { const lab = w + (g ? (g === 'corps' ? ' au corps' : ' à la ' + g) : '') + ' · ' + wh.toLowerCase(); p.koTop[lab] = (p.koTop[lab] || 0) + 1; } }
      else if (/^Submission/i.test(m)) { p.sub++; fin = true; const f = subFam_(d); p.subs[f] = (p.subs[f] || 0) + 1; const ps = subPos_(d) || (f === 'Étranglement arrière' ? 'Depuis le dos' : ''); if (ps) { p.subPos[f] = p.subPos[f] || {}; p.subPos[f][ps] = (p.subPos[f][ps] || 0) + 1; } }
      else if (/^Decision/i.test(m)) p.dec++; else p.other++;
      if (fin) { const rd = +r.ROUND; p.rounds[rd >= 4 ? '4-5' : String(rd || 1)]++; }
    });
  });
  if (fsText) csvObjs_(fsText, ['EVENT', 'BOUT', 'KD', 'SIG.STR.', 'TD', 'HEAD', 'BODY', 'LEG', 'DISTANCE', 'CLINCH', 'GROUND']).forEach(function (r) {
    const t = evDate[r.EVENT]; if (t === undefined) return;
    const key = r.EVENT + '|' + r.BOUT;
    const sig = ofPair_(r['SIG.STR.']), td = ofPair_(r.TD), h = ofPair_(r.HEAD)[0], b = ofPair_(r.BODY)[0], l = ofPair_(r.LEG)[0], di = ofPair_(r.DISTANCE)[0], c = ofPair_(r.CLINCH)[0], g = ofPair_(r.GROUND)[0];
    targets(t, boutWc[key] || '').forEach(function (p) { const s = p.st; s.head += h; s.body += b; s.leg += l; s.dist += di; s.clinch += c; s.ground += g; s.landed += sig[0]; s.att += sig[1]; p.td[0] += td[0]; p.td[1] += td[1]; p.kd += +r.KD || 0; p.fsFights[key] = 1; });
  });
  const pct = function (a, b) { return b ? Math.round(a * 1000 / b) / 10 : 0; };
  const sum = function (p) { const nf = Object.keys(p.fsFights).length || 1; return {
      fights: p.fights, finishes: { ko: p.ko, sub: p.sub, dec: p.dec, other: p.other },
      rounds: p.rounds, finTotal: p.ko + p.sub,
      subs: top_(p.subs, 10).map(function (x) { return { name: x[0], n: x[1], pos: top_(p.subPos[x[0]] || {}, 3) }; }),
      koWeapon: top_(p.koW, 6), koWhere: top_(p.koWhere, 3), koTop: top_(p.koTop, 8),
      strikes: { target: [['Tête', p.st.head], ['Corps', p.st.body], ['Jambes', p.st.leg]], where: [['À distance', p.st.dist], ['Au clinch', p.st.clinch], ['Au sol', p.st.ground]], acc: pct(p.st.landed, p.st.att), perFight: Math.round(p.st.landed / nf) },
      td: { perFight: Math.round(p.td[0] * 10 / nf) / 10, acc: pct(p.td[0], p.td[1]) }, kdPerFight: Math.round(p.kd * 100 / nf) / 100
    }; };
  const out = { at: nowMs, last: last, periods: {}, weights: {}, wc: STATS_WC };
  Object.keys(PER).forEach(function (k) { out.periods[k] = sum(bucket(k, 'all')); });
  STATS_WC.forEach(function (w) { out.weights[w[0]] = {}; Object.keys(PER).forEach(function (k) { out.weights[w[0]][k] = sum(bucket(k, w[0])); }); });
  return out;
}
function stats_(force) {
  const root = rootFolder_(); const it = root.getFilesByName(STATS_FILE); const f = it.hasNext() ? it.next() : root.createFile(STATS_FILE, '{}', 'application/json');
  let c = {}; try { c = JSON.parse(f.getBlob().getDataAsString()) || {}; } catch (e) {}
  if (c.at && c.weights && Date.now() - c.at < 7 * 864e5 && !force) return { stats: c, source: c.source || { ok: true } };
  const lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return { stats: c, source: c.source || { ok: true } };
  try {
    const prev = c.source || {};
    try {
      const n = statsCompute_(fetch_(STATS_BASE + 'ufc_fight_results.csv'), fetch_(STATS_BASE + 'ufc_fight_stats.csv'), fetch_(STATS_BASE + 'ufc_event_details.csv'), Date.now());
      if (!n.periods.tout.fights) throw new Error('Aucun combat trouvé');
      c = n; c.source = { ok: true, at: Date.now() };
    } catch (err) { c.source = { ok: false, since: prev.ok === false ? prev.since : Date.now(), err: String(err && err.message || err) }; c.at = c.at || 0; }
    f.setContent(JSON.stringify(c));
  } finally { lock.releaseLock(); }
  return { stats: c, source: c.source };
}

// À lancer à la main dans l'éditeur (Exécuter) : demande les autorisations (lire des sites, envoyer un e-mail) et affiche ce que lit chaque source.
function testActu() {
  Object.keys(ACTU_SOURCES).forEach(function (id) {
    try { const r = readSource_(id, ACTU_SOURCES[id].url); Logger.log(id + ' : ' + (r.ok ? 'OK, ' + r.events.length + ' compétition(s)' : 'illisible')); }
    catch (e) { Logger.log(id + ' : ERREUR ' + (e && e.message || e)); }
  });
  try { Logger.log('UFC : ' + parseWikiSchedule_(wiki_('List_of_UFC_events').text).length + ' événement(s)'); } catch (e) { Logger.log('UFC : ERREUR ' + (e && e.message || e)); }
  const from = Utilities.formatDate(new Date(Date.now() - 3 * 864e5), 'Europe/Paris', 'yyyy-MM-dd');
  Object.keys(CARD_READERS).forEach(function (id) {
    try { const r = CARD_READERS[id](from, 4); Logger.log(CARD_ORGS[id].name + ' : ' + r.length + ' événement(s)' + (r.length ? ', prochain : ' + r[0].name + ' (' + r[0].sections.reduce(function (n, x) { return n + x.bouts.length; }, 0) + ' combats)' : '')); }
    catch (e) { Logger.log(CARD_ORGS[id].name + ' : ERREUR ' + (e && e.message || e)); }
  });
  try { const st = stats_(true); Logger.log('Stats UFC : ' + (st.source.ok ? st.stats.periods.tout.fights + ' combats, dernier événement le ' + Utilities.formatDate(new Date(st.stats.last), 'Europe/Paris', 'dd/MM/yyyy') : 'ERREUR ' + st.source.err)); } catch (e) { Logger.log('Stats UFC : ERREUR ' + (e && e.message || e)); }
  if (false) MailApp.sendEmail('', '', '');
}
