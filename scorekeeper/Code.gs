/** @OnlyCurrentDoc */
/**
 * Tax Arcade scorekeeper
 * Google Apps Script bound to the "Tax Arcade Scores" Google Sheet.
 *
 * What it does:
 *   POST  saves a player's score (initials, email, game, score), keeps each
 *         email's best score per game per month, forwards the player to the
 *         GoHighLevel inbound webhook, and returns the updated leaderboards.
 *   GET   ?game=reps        → that game's boards (this month top 10, all-time top 3)
 *         ?game=all         → every game's top 5 this month (for the arcade page)
 *
 * Only initials and scores are ever sent back. Emails stay in the Sheet.
 *
 * Setup (once): run setup() from the editor, then set the script property
 * GHL_WEBHOOK_URL (Project Settings > Script properties), then
 * Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 */

const TZ = 'America/Chicago';
const SHEET = 'Scores';
const HEAD = ['Saved at', 'Month', 'Game', 'Initials', 'Email', 'Score', 'Shown as', 'Plays', 'GHL status'];

const GAMES = {
  reps:     { name: 'Real Estate Pro Status Challenge', max: 100,  fmt: s => String(s).padStart(3, '0') },
  slots:    { name: 'Depreciation Slot Machine',        max: 160,  fmt: s => (s / 10).toFixed(1) + 'x' },
  audit:    { name: 'Audit Risk Meter',                 max: 100,  fmt: s => String(s).padStart(3, '0') },
  writeoff: { name: 'Guess the Write-Off',              max: 1750, fmt: s => String(s).padStart(4, '0') }
};

const BLOCKED = ['ASS','FUK','FUC','FCK','FUQ','FUX','SEX','CUM','TIT','DIK','DIC','COK','KKK','NIG','NGR','FAG','FAP',
  'WTF','STD','VAG','PUS','SUK','SUX','HOE','XXX','NAZ','JIZ','GOD','PIS','PEE','POO','CRP','SHT','DMN','BCH','KYS'];

function setup() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
  sh.getRange('B:B').setNumberFormat('@');
  sh.setFrozenRows(1);
}

// Sheets can turn "2026-12" into a date; read either form back as "yyyy-MM".
function monthOf_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' ? Utilities.formatDate(v, TZ, 'yyyy-MM') : String(v).replace(/^'/, '');
}

function doGet(e) {
  const game = (e && e.parameter && e.parameter.game) || 'all';
  if (game === 'all') {
    const out = {};
    Object.keys(GAMES).forEach(g => out[g] = boards_(g, 5).month);
    return json_({ ok: true, boards: out });
  }
  if (!GAMES[game]) return json_({ ok: false, error: 'Unknown game.' });
  return json_(Object.assign({ ok: true }, boards_(game, 10)));
}

function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }

  const game = String(d.game || '');
  const initials = String(d.initials || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const email = String(d.email || '').trim().toLowerCase();
  const score = Math.round(Number(d.score));

  if (!GAMES[game]) return json_({ ok: false, error: 'Unknown game.' });
  if (!/^[A-Z]{1,3}$/.test(initials)) return json_({ ok: false, error: 'Initials must be 1 to 3 letters.' });
  if (BLOCKED.indexOf(initials) > -1) return json_({ ok: false, error: 'Please pick different initials.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return json_({ ok: false, error: 'Please enter a valid email.' });
  if (!isFinite(score) || score < 0 || score > GAMES[game].max) return json_({ ok: false, error: 'That score is not possible.' });

  const cache = CacheService.getScriptCache();
  const key = 'rate_' + Utilities.base64EncodeWebSafe(email + '|' + game);
  if (cache.get(key)) return json_({ ok: false, error: 'Easy, champ. Wait a few seconds and try again.' });
  cache.put(key, '1', 15);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let best, row;
  try {
    const sh = sheet_();
    const month = Utilities.formatDate(new Date(), TZ, 'yyyy-MM');
    const vals = sh.getDataRange().getValues();
    for (let i = 1; i < vals.length; i++) {
      if (monthOf_(vals[i][1]) === month && vals[i][2] === game && String(vals[i][4]).toLowerCase() === email) { row = i + 1; break; }
    }
    const shown = GAMES[game].fmt(score);
    if (row) {
      const old = Number(vals[row - 1][5]);
      const plays = Number(vals[row - 1][7] || 1) + 1;
      sh.getRange(row, 8).setValue(plays);
      if (score > old) sh.getRange(row, 1, 1, 7).setValues([[new Date(), "'" + month, game, initials, email, score, shown]]);
      best = Math.max(score, old);
    } else {
      sh.appendRow([new Date(), "'" + month, game, initials, email, score, shown, 1, '']);
      row = sh.getLastRow();
      best = score;
    }
  } finally {
    lock.releaseLock();
  }

  const status = sendToGhl_({
    email: email,
    initials: initials,
    game: GAMES[game].name,
    game_id: game,
    score: GAMES[game].fmt(score),
    best_score: GAMES[game].fmt(best),
    source: 'Tax Arcade',
    page: String(d.page || '').slice(0, 300)
  });
  sheet_().getRange(row, 9).setValue(status);

  const b = boards_(game, 10, true);
  const rank = b.month.findIndex(r => r.me === email) + 1;
  b.month.forEach(r => delete r.me);
  b.all.forEach(r => delete r.me);
  return json_({ ok: true, rank: rank || null, best: GAMES[game].fmt(best), month: b.month, all: b.all });
}

function boards_(game, n, withMe) {
  const month = Utilities.formatDate(new Date(), TZ, 'yyyy-MM');
  const rows = sheet_().getDataRange().getValues().slice(1)
    .filter(r => r[2] === game)
    .map(r => ({ me: String(r[4]).toLowerCase(), i: r[3], s: Number(r[5]), t: new Date(r[0]).getTime(), m: monthOf_(r[1]) }));
  const sort = (a, b) => b.s - a.s || a.t - b.t;
  const pick = list => list.slice(0, n).map(r => withMe ? { initials: r.i, score: r.s, shown: GAMES[game].fmt(r.s), me: r.me } : { initials: r.i, score: r.s, shown: GAMES[game].fmt(r.s) });
  const monthRows = rows.filter(r => r.m === month).sort(sort);
  const bestByEmail = {};
  rows.forEach(r => { if (!bestByEmail[r.me] || sort(r, bestByEmail[r.me]) < 0) bestByEmail[r.me] = r; });
  const allRows = Object.keys(bestByEmail).map(k => bestByEmail[k]).sort(sort);
  return { month: pick(monthRows), all: pick(allRows).slice(0, 3) };
}

function sendToGhl_(payload) {
  const url = PropertiesService.getScriptProperties().getProperty('GHL_WEBHOOK_URL');
  if (!url) return 'No webhook set';
  try {
    const res = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json',
      payload: JSON.stringify(payload), muteHttpExceptions: true
    });
    return 'Sent ' + res.getResponseCode();
  } catch (err) {
    return 'Failed: ' + String(err).slice(0, 80);
  }
}

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  return ss.getSheetByName(SHEET) || (setup(), ss.getSheetByName(SHEET));
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Run from the editor to send a test player to GHL without touching the Sheet. */
function testGhl() {
  Logger.log(sendToGhl_({ email: 'test@example.com', initials: 'TST', game: 'Test', game_id: 'test', score: '000', best_score: '000', source: 'Tax Arcade', page: 'test' }));
}
