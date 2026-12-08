'use strict';

/* ------------------------------------------------------------------ utils */

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function fold(value) {
  return (value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/й/g, 'и')
    .replace(/[«»"'`.,]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CLUB_PREFIXES = ['гбоушиор', 'гбоу', 'гбу', 'сшор', 'сш', 'дюсшор', 'дюсш'];
function clubKey(name) {
  let s = fold(name);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of CLUB_PREFIXES) {
      if (s.startsWith(p + ' ')) { s = s.slice(p.length + 1).trim(); changed = true; }
    }
  }
  return s;
}

function personKey(name, year) {
  const tokens = fold(name).split(' ').filter(Boolean).sort().join(' ');
  return tokens + '|' + (year || 0);
}

function plural(n, one, few, many) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}
const gamesWord = n => `${n} ${plural(n, 'игра', 'игры', 'игр')}`;
const teamsWord = n => `${n} ${plural(n, 'команда', 'команды', 'команд')}`;
const playersWord = n => `${n} ${plural(n, 'игрок', 'игрока', 'игроков')}`;
const venuesWord = n => `${n} ${plural(n, 'зал', 'зала', 'залов')}`;
const divisionsWord = n => `${n} ${plural(n, 'дивизион', 'дивизиона', 'дивизионов')}`;

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function parseDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function dateBadge(iso) {
  const d = parseDate(iso);
  if (!d) return { day: '—', month: 'нет даты' };
  return { day: String(d.getDate()).padStart(2, '0'), month: `${MONTHS[d.getMonth()]}, ${WEEKDAYS[d.getDay()]}` };
}
function fullDate(iso) {
  const d = parseDate(iso);
  if (!d) return 'дата не назначена';
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}, ${WEEKDAYS[d.getDay()]}`;
}
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ state */

const S = {
  data: null,
  divisions: new Map(),
  teams: new Map(),
  persons: new Map(),       // personKey -> {key, name, birthYear, players:[], teams:[]}
  playerPerson: new Map(),  // playerId -> personKey
  favTeams: new Set((JSON.parse(localStorage.getItem('vp.favTeams') || '[]')).map(String)),
  favPersons: new Set(JSON.parse(localStorage.getItem('vp.favPersons') || '[]')),
  favReferees: new Set(JSON.parse(localStorage.getItem('vp.favReferees') || '[]')),
  splits: new Set((JSON.parse(localStorage.getItem('vp.splits') || '[]')).map(String)),
  teamLinks: new Map(Object.entries(JSON.parse(localStorage.getItem('vp.teamLinks') || '{}'))
    .map(([teamId, ids]) => [String(teamId), new Set((ids || []).map(String))])),
  merges: new Map(Object.entries(JSON.parse(localStorage.getItem('vp.merges') || '{}'))),
  gender: 'all',
  year: 0,
  calMode: 'list',
  calMonth: null,
  calDay: null,
  calPast: false,
  playerPast: false,
  teamPast: false,
  homePast: false,
  favPast: false,
  calDivision: 0,
  searchQuery: '',
};

function saveFavorites() {
  localStorage.setItem('vp.favTeams', JSON.stringify([...S.favTeams]));
  localStorage.setItem('vp.favPersons', JSON.stringify([...S.favPersons]));
  localStorage.setItem('vp.favReferees', JSON.stringify([...S.favReferees]));
}

function isFavTeam(id) { return S.favTeams.has(id); }
function isFavPerson(key) { return S.favPersons.has(resolveKey(key)); }
function toggleFavTeam(id) {
  if (S.favTeams.has(id)) S.favTeams.delete(id); else S.favTeams.add(id);
  saveFavorites();
  render();
}
function toggleFavPerson(key) {
  const resolved = resolveKey(key);
  if (S.favPersons.has(resolved)) S.favPersons.delete(resolved); else S.favPersons.add(resolved);
  saveFavorites();
  render();
}

function refereeKey(name) { return fold(name); }
function isFavReferee(key) { return S.favReferees.has(key); }
function toggleFavReferee(key) {
  if (S.favReferees.has(key)) S.favReferees.delete(key); else S.favReferees.add(key);
  saveFavorites();
  render();
}

function trackedTeamIds() {
  const ids = new Set(S.favTeams);
  for (const key of S.favPersons) {
    const person = S.persons.get(resolveKey(key));
    if (person) for (const team of person.teams) ids.add(team.id);
  }
  return ids;
}

/* ------------------------------------------------------------------ data */

const UI_DEFAULTS = { gender: 'all', year: 0, calDivision: 0, calMode: 'list', calMonth: null, calDay: null };

// Переключение лент не должно уводить экран вверх: запоминаем положение вкладок.
let scrollAnchor = null;
// позиция прокрутки каждого экрана: при возврате назад экран открывается там же
const routeScroll = {};
let lastHash = null;

function anchorTabs(node) {
  const list = [...document.querySelectorAll('.seghead')];
  const index = list.indexOf(node);
  if (index >= 0) scrollAnchor = { top: node.getBoundingClientRect().top, index };
}

function restoreScroll() {
  if (!scrollAnchor) {
    window.scrollTo(0, 0);
    return;
  }
  const { top, index } = scrollAnchor;
  scrollAnchor = null;
  const node = [...document.querySelectorAll('.seghead')][index];
  if (!node) {
    window.scrollTo(0, 0);
    return;
  }
  window.scrollBy(0, node.getBoundingClientRect().top - top);
}

function restoreUi() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('vp.ui') || '{}');
  } catch (error) {
    saved = {};
  }
  Object.assign(S, UI_DEFAULTS, saved);
}

function saveUi() {
  localStorage.setItem('vp.ui', JSON.stringify({
    gender: S.gender,
    year: S.year,
    calDivision: S.calDivision,
    calMode: S.calMode,
    calMonth: S.calMonth,
    calDay: S.calDay,
  }));
}

function resetUi() {
  Object.assign(S, UI_DEFAULTS);
  saveUi();
  render();
}

function saveTeamLinks() {
  const plain = {};
  for (const [teamId, ids] of S.teamLinks) if (ids.size) plain[teamId] = [...ids];
  localStorage.setItem('vp.teamLinks', JSON.stringify(plain));
}

function saveOverrides() {
  localStorage.setItem('vp.splits', JSON.stringify([...S.splits]));
  localStorage.setItem('vp.merges', JSON.stringify(Object.fromEntries(S.merges)));
}

function resolveKey(key) {
  let current = key;
  const seen = new Set();
  while (S.merges.has(current) && !seen.has(current)) {
    seen.add(current);
    current = S.merges.get(current);
  }
  return current;
}

function effectiveKey(player) {
  if (S.splits.has(player.id)) return 'id:' + player.id;
  return resolveKey(personKey(player.name, player.birthYear));
}

function baseKey(player) {
  return personKey(player.name, player.birthYear);
}

function splitPlayer(player) {
  S.splits.add(player.id);
  saveOverrides();
  buildIndexes(S.data);
  render();
}

function mergePerson(fromKey, toKey) {
  const from = resolveKey(fromKey);
  const to = resolveKey(toKey);
  if (from === to) return;
  S.merges.set(from, to);
  saveOverrides();
  buildIndexes(S.data);
  render();
}

function resetOverrides() {
  S.splits.clear();
  S.merges.clear();
  S.teamLinks.clear();
  saveTeamLinks();
  saveOverrides();
  buildIndexes(S.data);
  render();
}

function normalizeDataset(data) {
  for (const division of data.divisions || []) division.id = String(division.id);
  for (const team of data.teams || []) {
    team.id = String(team.id);
    team.divisionId = String(team.divisionId);
  }
  for (const player of data.players || []) {
    player.id = String(player.id);
    player.teamId = String(player.teamId);
    player.divisionId = String(player.divisionId);
  }
  for (const game of data.games || []) {
    game.id = String(game.id);
    game.homeId = String(game.homeId);
    game.awayId = String(game.awayId);
    game.divisionId = String(game.divisionId);
  }
  return data;
}

function buildIndexes(data) {
  S.divisions.clear();
  S.teams.clear();
  S.persons.clear();
  S.playerPerson.clear();

  for (const d of data.divisions) S.divisions.set(d.id, d);
  for (const t of data.teams) S.teams.set(t.id, t);

  for (const p of data.players) {
    const key = effectiveKey(p);
    let person = S.persons.get(key);
    if (!person) {
      person = { key, name: p.name, birthYear: p.birthYear, photo: p.photo, players: [], teams: [] };
      S.persons.set(key, person);
    }
    if (!person.photo && p.photo) person.photo = p.photo;
    person.players.push(p);
    const team = S.teams.get(p.teamId);
    if (team && !person.teams.some(t => t.id === team.id)) person.teams.push(team);
  }
  for (const p of data.players) {
    S.playerPerson.set(p.id, effectiveKey(p));
  }
  let linksChanged = false;
  for (const [teamId, ids] of [...S.teamLinks.entries()]) {
    const team = S.teams.get(teamId);
    if (!team) {
      S.teamLinks.delete(teamId);
      linksChanged = true;
      continue;
    }
    for (const id of [...ids]) {
      const player = data.players.find(item => item.id === id);
      // федерация уже внесла игрока в эту команду — привязка больше не нужна
      if (!player || player.teamId === teamId) {
        ids.delete(id);
        linksChanged = true;
        continue;
      }
      const person = S.persons.get(effectiveKey(player));
      if (person && !person.teams.some(item => item.id === team.id)) person.teams.push(team);
    }
    if (!ids.size) {
      S.teamLinks.delete(teamId);
      linksChanged = true;
    }
  }
  if (linksChanged) saveTeamLinks();
}

async function clearSiteCaches() {
  const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (controller) {
    controller.postMessage({ type: 'CLEAR' });
    return;
  }
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));
  } catch (error) {
    // кэш может быть недоступен — не мешаем обновлению
  }
}

async function refreshAll(button) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Обновляем…';
  try {
    await clearSiteCaches();
    await loadData(true);
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        await registration.update();
        if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    }
    render();
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function readCachedData() {
  const cached = localStorage.getItem('vp.data');
  if (!cached) return false;
  try {
    S.data = normalizeDataset(JSON.parse(cached).data);
    buildIndexes(S.data);
    return true;
  } catch (error) {
    // кеш повреждён — убираем, чтобы не блокировать запуск
    localStorage.removeItem('vp.data');
    return false;
  }
}

async function loadData(fresh) {
  const url = fresh ? `data.json?ts=${Date.now()}` : 'data.json';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    S.data = normalizeDataset(await response.json());
    buildIndexes(S.data);
    localStorage.setItem('vp.lastSync', new Date().toISOString());
    try {
      localStorage.setItem('vp.data', JSON.stringify({ at: Date.now(), data: S.data }));
    } catch (error) {
      // нет места в хранилище — работаем без кеша
    }
  } catch (error) {
    if (!S.data && !readCachedData()) {
      app.innerHTML = '<div class="empty">Нет сохранённых данных. Подключитесь к интернету и обновите страницу.</div>';
      return;
    }
  } finally {
    clearTimeout(timer);
  }
  document.addEventListener('online', () => { updateOnline(); loadData(true); });
  document.addEventListener('offline', updateOnline);
  updateOnline();
  render();
}

let onlineTimer = null;

function updateOnline() {
  const bar = $('#offline');
  const online = navigator.onLine;
  if (bar) bar.hidden = online;

  if (online) {
    if (onlineTimer) {
      clearInterval(onlineTimer);
      onlineTimer = null;
    }
    return;
  }

  // пока сети нет — проверяем её появление сами
  if (!onlineTimer) {
    onlineTimer = setInterval(() => {
      if (navigator.onLine) {
        updateOnline();
        loadData(true);
      }
    }, 4000);
  }
}

/* ------------------------------------------------------------------ games */

function gamesOfDivision(divisionId) {
  return S.data.games.filter(g => g.divisionId === divisionId);
}

function isChampionship(division) {
  return !!division && division.competition.toLowerCase().includes('чемпионат');
}

const ICON_PATHS = {
  home: '<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M3.5 9.5h17M8 3.5V7M16 3.5V7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  list: '<path d="M8 6.5h12M8 12h12M8 17.5h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="4.2" cy="6.5" r="1.3" fill="currentColor"/><circle cx="4.2" cy="12" r="1.3" fill="currentColor"/><circle cx="4.2" cy="17.5" r="1.3" fill="currentColor"/>',
  pin: '<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  star: '<path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8Z" fill="currentColor"/>',
  starOutline: '<path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  close: '<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  whistle: '<path d="M4 10h9l3-3h4v5l-4 2H9a5 5 0 1 1-5-4Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  alert: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5v5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="16.6" r="1.1" fill="currentColor"/>',
  person: '<circle cx="12" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  search: '<circle cx="11" cy="11" r="6.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="m15.6 15.6 4.4 4.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  users: '<circle cx="9" cy="8.5" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 19.5c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M16 6.1a3 3 0 0 1 0 5.8M17.5 14.6c2 .6 3.5 2.2 3.5 4.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};

function icon(name, cls) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls || 'ico');
  svg.innerHTML = ICON_PATHS[name] || '';
  return svg;
}

function starButton(isOn, onToggle) {
  const button = el('button', 'star');
  button.append(icon(isOn ? 'star' : 'starOutline'));
  button.addEventListener('click', onToggle);
  return button;
}

function iconButton(name, onTap) {
  const button = el('button', 'toolbtn');
  button.append(icon(name));
  button.addEventListener('click', onTap);
  return button;
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

const GENDER_COLORS = { boys: '#1b4f9c', girls: '#c2417f', men: '#2f7d4f', women: '#e8862e' };

function genderColor(division) {
  return GENDER_COLORS[division ? division.gender : ''] || '#1b4f9c';
}

function compareDivisions(a, b) {
  const rank = division => (division.competition.toLowerCase().includes('первенство') ? 0 : 1);
  return rank(a) - rank(b)
    || (a.birthYear || 0) - (b.birthYear || 0)
    || (a.teamLabel || 0) - (b.teamLabel || 0);
}

function miniLogo(team) {
  if (team && team.logo) {
    const img = el('img', 'logo mini');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => img.remove());
    img.src = team.logo;
    return img;
  }
  return el('span', 'logo mini');
}

function teamNameCell(team, label) {
  const cell = el('div', 'namecell');
  cell.append(miniLogo(team));
  cell.append(el('span', 'ellipsis', label));
  return cell;
}

function chevron() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'chev');
  svg.innerHTML = '<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  return svg;
}

const GENDER_RU = { boys: 'Юноши', girls: 'Девушки', men: 'Мужчины', women: 'Женщины' };

function divisionSubtitle(division) {
  if (!division) return '';
  const gender = GENDER_RU[division.gender] || '';
  if (division.birthYear) return `${gender} · ${division.birthYear} г.р.`;
  if (division.teamLabel) return `${gender} · ${division.teamLabel}-я команда`;
  return gender;
}

function gameSets(game) {
  return (game.sets || []).filter(s => s.length > 1);
}

function homeSets(game) { return gameSets(game).filter(s => s[0] > s[1]).length; }
function awaySets(game) { return gameSets(game).filter(s => s[1] > s[0]).length; }

function sortGames(a, b) {
  const ad = a.date || '9999-12-31', bd = b.date || '9999-12-31';
  if (ad !== bd) return ad < bd ? -1 : 1;
  if ((a.time || '') !== (b.time || '')) return (a.time || '') < (b.time || '') ? -1 : 1;
  return 0;
}

function gameCard(game, options = {}) {
  const division = S.divisions.get(game.divisionId);
  const card = el('div', 'game');
  const comp = el('div', 'comp');
  const dot = el('span', 'dot');
  dot.style.background = genderColor(division);
  comp.append(dot, document.createTextNode(division ? `${division.competition} · ${divisionSubtitle(division)}` : ''));
  card.append(comp);

  if (game.duplicate) card.append(el('div', 'small warn', 'Возможен дубликат: в таблице две даты'));

  const line = el('div', 'line');
  if (!options.hideDate) {
    const badge = el('div', 'date-badge');
    const b = dateBadge(game.date);
    badge.append(el('b', null, b.day), el('span', null, b.month));
    line.append(badge);
  }

  const teams = el('div', 'teams');
  for (const side of ['home', 'away']) {
    const row = el('div', 'team');
    const logo = S.teams.get(side === 'home' ? game.homeId : game.awayId);
    if (logo && logo.logo) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.src = logo.logo;
      img.addEventListener('error', () => img.remove());
      row.append(img);
    }
    row.append(el('span', null, side === 'home' ? game.home : game.away));
    teams.append(row);
  }
  line.append(teams);

  const score = el('div', 'badge');
  if (game.score) { score.textContent = game.score; score.classList.add('live'); }
  else score.textContent = game.time || '—';
  line.append(score);
  card.append(line);

  if (game.venue) card.append(el('div', 'venue', game.venue));
  if (game.corrected && !isPastGame(game)) {
    const warn = el('div', 'gamewarn');
    warn.append(icon('alert'), el('span', null, 'Внимание данная игра была скорректирована.'));
    card.append(warn);
  }
  if (options.showRefs && ((game.refs || []).length || game.comment)) {
    const extra = el('div', 'venue');
    if ((game.refs || []).length) extra.textContent = 'Судьи: ' + game.refs.join(', ');
    if (game.comment) extra.textContent += (extra.textContent ? ' · ' : '') + game.comment;
    card.append(extra);
  }

  card.addEventListener('click', () => { location.hash = `#/game/${game.divisionId}/${game.id}`; });
  return card;
}

/* ------------------------------------------------------------------ standings */

function ratioValue(num, den) {
  if (den === 0) return num === 0 ? 0 : Infinity;
  return num / den;
}

function ratioCompare(aNum, aDen, bNum, bDen) {
  const a = ratioValue(aNum, aDen);
  const b = ratioValue(bNum, bDen);
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

function awardPoints(row, won, lost, firstTeam, championship, young2015) {
  const win = won > lost;
  if (win) row.wins++;
  else if (lost > won) row.losses++;
  if (young2015) {
    // юноши и девушки 2015 г.р.: матчи до двух побед, очки 3/2/1/0
    if (win) row.points += lost === 0 ? 3 : 2;
    else if (won === 1 && lost === 2) row.points += 1;
    return;
  }
  if (championship) {
    if (win) row.points += (won === 3 && lost === 2) ? (firstTeam ? 4 : 2) : (firstTeam ? 6 : 3);
    else if (won === 2 && lost === 3) row.points += firstTeam ? 2 : 1;
  } else {
    if (win) row.points += (won === 3 && lost === 2) ? 2 : 3;
    else if (won === 2 && lost === 3) row.points += 1;
  }
}

function standings(divisionId) {
  const division = S.divisions.get(divisionId);
  if (!division) return [];
  const championship = isChampionship(division);
  const young2015 = division.birthYear === 2015;
  const rows = new Map();
  for (const team of S.data.teams.filter(t => t.divisionId === divisionId)) {
    rows.set(team.id, { team, played: 0, wins: 0, losses: 0, points: 0, sf: 0, sa: 0, bf: 0, ba: 0 });
  }
  // Юноши 2009: ГОшиОР и Сборная СПб играют вне конкурса
  // команды вне конкурса по дивизионам: "пол-год" -> фрагменты названий
  const outMarkers = {
    'boys-2009': ['гошиор', 'сборная'],
    'girls-2009': ['коренькова'],
    'girls-2011': ['корабелка'],
  };
  const markers = outMarkers[`${division.gender}-${division.birthYear}`] || [];
  const outOfCompetition = new Set();
  for (const team of S.data.teams.filter(t => t.divisionId === divisionId)) {
    const name = fold(team.name);
    if (markers.some(marker => name.includes(marker))) outOfCompetition.add(team.id);
  }
  for (const row of rows.values()) {
    if (outOfCompetition.has(row.team.id)) row.out = true;
  }

  const played = S.data.games.filter(g => g.divisionId === divisionId && g.score && gameSets(g).length);
  const playedPairs = [];
  for (const game of played) {
    const home = rows.get(game.homeId), away = rows.get(game.awayId);
    if (!home || !away) continue;
    const homeOut = outOfCompetition.has(game.homeId);
    const awayOut = outOfCompetition.has(game.awayId);
    const countHome = homeOut || !awayOut;
    const countAway = awayOut || !homeOut;
    const hs = homeSets(game), as = awaySets(game);
    if (countHome) {
      home.played++;
      home.sf += hs; home.sa += as;
    }
    if (countAway) {
      away.played++;
      away.sf += as; away.sa += hs;
    }
    for (const set of gameSets(game)) {
      if (countHome) { home.bf += set[0]; home.ba += set[1]; }
      if (countAway) { away.bf += set[1]; away.ba += set[0]; }
    }
    const firstTeam = division.teamLabel === 1;
    if (countHome) awardPoints(home, hs, as, firstTeam, championship, young2015);
    if (countAway) awardPoints(away, as, hs, firstTeam, championship, young2015);
    if (countHome && countAway) playedPairs.push({ game, home, away, hs, as, firstTeam });
  }

  const list = [...rows.values()];
  list.sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.points !== a.points) return b.points - a.points;
    const sets = ratioCompare(a.sf, a.sa, b.sf, b.sa);
    if (sets !== 0) return -sets;
    const balls = ratioCompare(a.bf, a.ba, b.bf, b.ba);
    if (balls !== 0) return -balls;
    return a.team.name.localeCompare(b.team.name, 'ru');
  });

  // личные встречи внутри групп с равными победами и очками
  const sameRank = (a, b) => a.wins === b.wins && a.points === b.points &&
    ratioCompare(a.sf, a.sa, b.sf, b.sa) === 0 &&
    ratioCompare(a.bf, a.ba, b.bf, b.ba) === 0;

  const result = [];
  let i = 0;
  while (i < list.length) {
    let j = i + 1;
    // группируем только полностью равные команды: победы, очки, партии, мячи
    while (j < list.length && sameRank(list[i], list[j])) j++;
    const group = list.slice(i, j);
    if (group.length === 1) result.push(group[0]);
    else result.push(...sortByHeadToHead(group, playedPairs, division));
    i = j;
  }
  return result;
}

function headToHeadPoints(division, won, lost) {
  // очки за матч по правилам конкретного дивизиона
  if (division.birthYear === 2015) {
    if (won > lost) return { win: lost === 0 ? 3 : 2, loss: 0 };
    if (won === 1 && lost === 2) return { win: 0, loss: 1 };
    return { win: 0, loss: 0 };
  }
  const firstTeam = division.teamLabel === 1;
  if (isChampionship(division)) {
    if (won > lost) return { win: won === 3 && lost === 2 ? (firstTeam ? 4 : 2) : (firstTeam ? 6 : 3), loss: 0 };
    if (won === 2 && lost === 3) return { win: 0, loss: firstTeam ? 2 : 1 };
    return { win: 0, loss: 0 };
  }
  if (won > lost) return { win: won === 3 && lost === 2 ? 2 : 3, loss: 0 };
  if (won === 2 && lost === 3) return { win: 0, loss: 1 };
  return { win: 0, loss: 0 };
}

function sortByHeadToHead(group, playedPairs, division) {
  const names = new Set(group.map(r => r.team.name));
  const wins = new Map(), points = new Map();
  for (const entry of playedPairs) {
    if (!names.has(entry.home.team.name) || !names.has(entry.away.team.name)) continue;
    const homeWon = entry.hs > entry.as;
    const winner = homeWon ? entry.home : entry.away;
    const loser = homeWon ? entry.away : entry.home;
    const winnerSets = homeWon ? entry.hs : entry.as;
    const loserSets = homeWon ? entry.as : entry.hs;
    wins.set(winner.team.name, (wins.get(winner.team.name) || 0) + 1);
    const scoring = headToHeadPoints(division, winnerSets, loserSets);
    points.set(winner.team.name, (points.get(winner.team.name) || 0) + scoring.win);
    points.set(loser.team.name, (points.get(loser.team.name) || 0) + scoring.loss);
  }
  return group.slice().sort((a, b) => {
    const hw = (wins.get(b.team.name) || 0) - (wins.get(a.team.name) || 0);
    if (hw !== 0) return hw;
    const hp = (points.get(b.team.name) || 0) - (points.get(a.team.name) || 0);
    if (hp !== 0) return hp;
    const sets = ratioCompare(a.sf, a.sa, b.sf, b.sa);
    if (sets !== 0) return -sets;
    return -ratioCompare(a.bf, a.ba, b.bf, b.ba);
  });
}

function combinedStandings(divisionId) {
  const division = S.divisions.get(divisionId);
  if (!division) return [];
  const pairIds = S.data.divisions
    .filter(d => d.competition === division.competition && d.gender === division.gender && d.birthYear == null)
    .map(d => d.id);
  if (!pairIds.length) return [];
  const clubs = new Map();
  for (const team of S.data.teams.filter(t => pairIds.includes(t.divisionId))) {
    const key = clubKey(team.name);
    if (!clubs.has(key)) clubs.set(key, { name: team.name, teams: [], played: 0, wins: 0, losses: 0, points: 0, sf: 0, sa: 0, bf: 0, ba: 0 });
    clubs.get(key).teams.push(team);
  }
  for (const game of S.data.games.filter(g => pairIds.includes(g.divisionId) && g.score && gameSets(g).length)) {
    const home = clubs.get(clubKey(game.home));
    const away = clubs.get(clubKey(game.away));
    if (!home || !away) continue;
    const hs = homeSets(game), as = awaySets(game);
    home.played++; away.played++;
    home.sf += hs; home.sa += as; away.sf += as; away.sa += hs;
    for (const set of gameSets(game)) {
      home.bf += set[0]; home.ba += set[1];
      away.bf += set[1]; away.ba += set[0];
    }
    const first = S.divisions.get(game.divisionId).teamLabel === 1;
    awardPoints(home, hs, as, first, true);
    awardPoints(away, as, hs, first, true);
  }
  return [...clubs.values()].sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.points !== a.points) return b.points - a.points;
    const sets = ratioCompare(a.sf, a.sa, b.sf, b.sa);
    if (sets !== 0) return -sets;
    return -ratioCompare(a.bf, a.ba, b.bf, b.ba);
  });
}

/* ------------------------------------------------------------------ views */

function gameStart(game) {
  if (!game || !game.date) return null;
  const time = /^\d{1,2}:\d{2}$/.test(game.time || '') ? game.time.padStart(5, '0') : '00:00';
  const start = new Date(`${game.date}T${time}:00`);
  return Number.isNaN(start.getTime()) ? null : start;
}

function isPastGame(game) {
  const start = gameStart(game);
  return start != null && Date.now() - start.getTime() >= 60 * 60 * 1000;
}

function screenHome() {
  const tracked = trackedTeamIds();
  const upcoming = S.data.games
    .filter(g => !isPastGame(g))
    .sort(sortGames)
    .slice(0, 6);
  const pastGames = S.data.games
    .filter(isPastGame)
    .sort((a, b) => sortGames(b, a))
    .slice(0, 6);
  const myUpcoming = S.data.games
    .filter(g => (tracked.has(g.homeId) || tracked.has(g.awayId) ||
      (g.refs || []).some(ref => S.favReferees.has(refereeKey(ref)))) && !isPastGame(g))
    .sort(sortGames)
    .slice(0, 6);
  const myPast = S.data.games
    .filter(g => (tracked.has(g.homeId) || tracked.has(g.awayId) ||
      (g.refs || []).some(ref => S.favReferees.has(refereeKey(ref)))) && isPastGame(g))
    .sort((a, b) => sortGames(b, a))
    .slice(0, 6);
  const played = S.data.games.filter(g => g.score).length;
  const venues = new Set(S.data.games.map(g => g.venue).filter(Boolean));

  const wrap = document.createDocumentFragment();

  // сводка — четыре строки, числа выровнены в колонку
  const statline = el('div', 'statline');
  const statsItems = [
    [S.data.divisions.length, plural(S.data.divisions.length, 'дивизион', 'дивизиона', 'дивизионов')],
    [S.data.teams.length, plural(S.data.teams.length, 'команда', 'команды', 'команд')],
    [S.persons.size, plural(S.persons.size, 'игрок', 'игрока', 'игроков')],
    [played, plural(played, 'игра', 'игры', 'игр') + ' сыграно'],
  ];
  for (const [value, label] of statsItems) {
    statline.append(el('b', 'statvalue', String(value)), el('span', 'statlabel', label));
  }
  wrap.append(statline);

  const updated = el('div', 'card tight');
  const updatedRow = el('div', 'row');
  const updatedText = el('div', 'grow');
  updatedText.append(el('div', 'small muted', `Данные на ${shortMoment(S.data.generatedAt) || '—'}`));
  updatedText.append(el('div', 'strong', shortAge(S.data.generatedAt) || 'ещё не загружены'));
  updatedText.append(el('div', 'small muted', shortChecked()));
  updatedText.append(el('div', 'small muted', `Данные: ${sourceLabel()}`));
  updatedRow.append(updatedText);
  const refresh = el('button', 'btn btn-accent refresh', 'Обновить');
  refresh.addEventListener('click', () => refreshAll(refresh));
  updatedRow.append(refresh);
  updated.append(updatedRow);
  wrap.append(updated);

  const favTeamList = [...S.favTeams].map(id => S.teams.get(id)).filter(Boolean);
  if (favTeamList.length) {
    wrap.append(el('h2', 'section', 'Мои команды'));
    const card = el('div', 'card flush');
    for (const team of favTeamList) {
      const row = el('div', 'row pad');
      row.append(teamLogo(team));
      const text = el('div', 'grow');
      text.append(el('div', null, team.name));
      const division = S.divisions.get(team.divisionId);
      text.append(el('div', 'small muted ellipsis', division ? `${division.competition} · ${divisionSubtitle(division)}` : ''));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/team/${team.id}`; });
      card.append(row);
    }
    wrap.append(card);
  }

  const favPersonList = [...S.favPersons].map(key => S.persons.get(resolveKey(key))).filter(Boolean);
  if (favPersonList.length) {
    wrap.append(el('h2', 'section', 'Мои игроки'));
    const card = el('div', 'card flush');
    for (const person of favPersonList) {
      const row = el('div', 'row pad');
      row.append(personAvatar(person));
      const text = el('div', 'grow');
      text.append(el('div', null, person.name));
      text.append(el('div', 'small muted', person.teams.length > 1 ? teamsWord(person.teams.length) : (person.teams[0] ? person.teams[0].name : '')));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/player/${encodeURIComponent(person.key)}`; });
      card.append(row);
    }
    wrap.append(card);
  }

  const favRefereeList = refereesList().filter(entry => S.favReferees.has(entry.key));
  if (favRefereeList.length) {
    wrap.append(el('h2', 'section', 'Мои судьи'));
    const card = el('div', 'card flush');
    for (const entry of favRefereeList) {
      const row = el('div', 'row pad');
      const avatar = el('div', 'roundicon');
      avatar.append(icon('users'));
      row.append(avatar);
      const text = el('div', 'grow');
      text.append(el('div', null, entry.name));
      text.append(el('div', 'small muted', `${entry.games.length} ${plural(entry.games.length, 'игра', 'игры', 'игр')}`));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/referee/${encodeURIComponent(entry.key)}`; });
      card.append(row);
    }
    wrap.append(card);
  }

  if (tracked.size) {
    wrap.append(el('h2', 'section', 'Игры избранных'));
    const favPast = !!S.favPast;
    const favTabs = el('div', 'seghead');
    for (const [value, label] of [[false, 'Ближайшие'], [true, 'Прошедшие']]) {
      const button = el('button', (value === favPast ? 'on ' : '') + 'segbtn', label);
      button.addEventListener('click', () => {
        if (value !== favPast) { anchorTabs(favTabs); S.favPast = value; render(); }
      });
      favTabs.append(button);
    }
    wrap.append(favTabs);
    const favFeed = favPast ? myPast : myUpcoming;
    if (!favFeed.length) {
      wrap.append(el('div', 'empty', favPast ? 'Прошедших игр пока нет' : 'Ближайших игр пока нет'));
    }
    for (const game of favFeed) wrap.append(gameCard(game));
  }

  wrap.append(el('h2', 'section', 'Все игры'));
  const showPast = !!S.homePast;
  const segment = el('div', 'seghead');
  for (const [value, label] of [[false, 'Ближайшие'], [true, 'Прошедшие']]) {
    const button = el('button', (value === showPast ? 'on ' : '') + 'segbtn', label);
    button.addEventListener('click', () => {
      if (value !== showPast) { anchorTabs(segment); S.homePast = value; render(); }
    });
    segment.append(button);
  }
  wrap.append(segment);
  const feed = showPast ? pastGames : upcoming;
  if (!feed.length) {
    wrap.append(el('div', 'empty', showPast ? 'Прошедших игр пока нет' : 'Ближайших игр пока нет'));
  }
  for (const game of feed) wrap.append(gameCard(game));

  wrap.append(el('h2', 'section', 'Соревнования'));
  const competitions = el('div', 'stats');
  for (const [title, gender, note] of [['Первенство', 'boys', 'Юноши и девушки'], ['Чемпионат', 'men', 'Мужчины и женщины']]) {
    const count = S.data.divisions.filter(d => d.competition.includes(title)).length;
    const box = el('div', 'stat');
    const head = el('div', 'stathead');
    head.append(icon('calendar'), el('b', null, String(count)));
    box.append(head);
    box.append(el('span', null, plural(count, 'дивизион', 'дивизиона', 'дивизионов')));
    box.append(el('div', 'small muted', note));
    box.addEventListener('click', () => { S.gender = gender; location.hash = '#/divisions'; render(); });
    competitions.append(box);
  }
  wrap.append(competitions);

  wrap.append(el('h2', 'section', 'Тренеры'));
  const coachesCard = el('div', 'card');
  const coachesRow = el('div', 'row');
  const coachIcon = el('div', 'roundicon');
  coachIcon.append(icon('users'));
  coachesRow.append(coachIcon);
  const coachesText = el('div', 'grow');
  coachesText.append(el('div', 'strong', 'Тренеры команд'));
  const coachesCount = coachesList().length;
  coachesText.append(el('div', 'small muted', `${coachesCount} · фото, команды, дивизионы`));
  coachesRow.append(coachesText, chevron());
  coachesCard.append(coachesRow);
  coachesCard.addEventListener('click', () => { location.hash = '#/coaches'; });
  wrap.append(coachesCard);

  wrap.append(el('h2', 'section', 'Судьи'));
  const refsCard = el('div', 'card');
  const refsRow = el('div', 'row');
  const refsIcon = el('div', 'roundicon');
  refsIcon.append(icon('whistle'));
  refsRow.append(refsIcon);
  const refsText = el('div', 'grow');
  refsText.append(el('div', 'strong', 'Судьи'));
  refsText.append(el('div', 'small muted', `${refereesList().length} · игры и назначения`));
  refsRow.append(refsText, chevron());
  refsCard.append(refsRow);
  refsCard.addEventListener('click', () => { location.hash = '#/referees'; });
  wrap.append(refsCard);

  wrap.append(el('h2', 'section', 'Залы'));
  const venueCard = el('div', 'card');
  const venueRow = el('div', 'row');
  const pin = el('div', 'roundicon');
  pin.append(icon('pin'));
  venueRow.append(pin);
  const venueText = el('div', 'grow');
  venueText.append(el('div', 'strong', 'Адреса игр'));
  venueText.append(el('div', 'small muted', venuesWord(venues.size) + ' · расписание по каждому'));
  venueRow.append(venueText, chevron());
  venueCard.append(venueRow);
  venueCard.addEventListener('click', () => { location.hash = '#/venues'; });
  wrap.append(venueCard);

  wrap.append(el('h2', 'section', 'Дивизионы'));
  const divisionsCard = el('div', 'card');
  const groups = [
    ['boys', 'Юноши'],
    ['girls', 'Девушки'],
    ['men', 'Мужчины'],
    ['women', 'Женщины'],
  ];
  for (const [gender, label] of groups) {
    const list = S.data.divisions
      .filter(d => d.gender === gender)
      .sort(compareDivisions);
    if (!list.length) continue;
    const block = el('div', 'divgroup');
    block.append(el('div', 'divlabel', label));
    const row = el('div', 'chips inner');
    for (const division of list) {
      const chip = el('button', 'chip', division.birthYear ? String(division.birthYear) : `${division.teamLabel}-я`);
      chip.addEventListener('click', () => { location.hash = `#/division/${division.id}`; });
      row.append(chip);
    }
    block.append(row);
    divisionsCard.append(block);
  }
  wrap.append(divisionsCard);

  return wrap;
}

function teamLogo(team) {
  if (team && team.logo) {
    const img = el('img', 'logo');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = team.logo;
    img.addEventListener('error', () => img.remove());
    return img;
  }
  return el('div', 'avatar');
}

function personAvatar(person) {
  if (person && person.photo) {
    const img = el('img', 'avatar');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = person.photo;
    img.addEventListener('error', () => img.remove());
    return img;
  }
  return el('div', 'avatar');
}

function screenDivisions() {
  const wrap = document.createDocumentFragment();
  const genders = [
    ['all', 'Все'], ['fav', 'Мои'], ['boys', 'Юноши'], ['girls', 'Девушки'], ['men', 'Мужчины'], ['women', 'Женщины'],
  ];
  const chips = el('div', 'chips');
  for (const [value, label] of genders) {
    const chip = el('button', 'chip' + (S.gender === value ? ' on' : ''), label);
    chip.addEventListener('click', () => { S.gender = value; S.year = 0; render(); });
    chips.append(chip);
  }
  wrap.append(chips);

  const tracked = trackedTeamIds();
  const favouriteDivisionIds = new Set(
    [...tracked].map(id => S.teams.get(id)).filter(Boolean).map(team => team.divisionId),
  );
  const list = S.data.divisions
    .filter(d => {
      if (S.gender === 'all') return true;
      if (S.gender === 'fav') return favouriteDivisionIds.has(d.id);
      return d.gender === S.gender;
    })
    .sort(compareDivisions);
  if (S.gender === 'fav' && !list.length) {
    wrap.append(el('div', 'empty', 'Пока ничего не выбрано. Добавьте команду или игрока звёздочкой — их дивизионы появятся здесь.'));
  }

  if (S.gender === 'boys' || S.gender === 'girls') {
    const years = [...new Set(list.map(d => d.birthYear))].filter(Boolean);
    const yearChips = el('div', 'chips');
    const all = el('button', 'chip alt' + (S.year === 0 ? ' on' : ''), 'Все годы');
    all.addEventListener('click', () => { S.year = 0; render(); });
    yearChips.append(all);
    for (const year of years) {
      const chip = el('button', 'chip alt' + (S.year === year ? ' on' : ''), String(year));
      chip.addEventListener('click', () => { S.year = year; render(); });
      yearChips.append(chip);
    }
    wrap.append(yearChips);
  }

  const filtered = list.filter(d => !S.year || d.birthYear === S.year);
  for (const division of filtered) {
    const teams = S.data.teams.filter(t => t.divisionId === division.id);
    const games = gamesOfDivision(division.id);
    const playedCount = games.filter(g => g.score).length;
    const accent = genderColor(division);

    const card = el('div', 'card divcard');
    const head = el('div', 'divhead');
    const titles = el('div', 'grow');
    titles.append(el('div', 'divtitle', divisionSubtitle(division)));
    titles.append(el('div', 'divcomp', division.competition));
    const chev = el('div', 'divchev', '›');
    chev.style.color = accent;
    head.append(titles, chev);
    card.append(head);

    const meta = el('div', 'divmeta');
    meta.append(el('span', null, teamsWord(teams.length)));
    meta.append(el('i', 'divdot', '·'));
    meta.append(el('span', null, `${playedCount} из ${gamesWord(games.length)}`));
    card.append(meta);

    const bar = el('div', 'bar');
    const fill = el('i');
    fill.style.width = games.length ? `${Math.round(playedCount / games.length * 100)}%` : '0%';
    fill.style.background = accent;
    bar.append(fill);
    card.append(bar);

    card.addEventListener('click', () => { location.hash = `#/division/${division.id}`; });
    wrap.append(card);
  }
  return wrap;
}

function openTeamChoice(club) {
  const teams = club && club.teams ? club.teams : [];
  if (!teams.length) return;
  if (teams.length === 1) { location.hash = `#/team/${teams[0].id}`; return; }

  const overlay = el('div', 'modal');
  const sheet = el('div', 'sheet');
  const head = el('div', 'row pad');
  head.append(el('div', 'grow strong', club.name));
  const close = el('button', 'icon-btn');
  close.append(icon('close'));
  head.append(close);
  sheet.append(head);

  const hint = el('div', 'small muted', 'В клубе две команды — уточните, какую открыть.');
  hint.style.padding = '0 16px 8px';
  sheet.append(hint);

  const list = el('div', 'results');
  for (const team of teams) {
    const division = S.divisions.get(team.divisionId);
    const label = division && division.teamLabel ? `${division.teamLabel}-я команда` : team.name;
    const row = el('div', 'row pad');
    row.append(teamLogo(team));
    const text = el('div', 'grow');
    text.append(el('div', null, label));
    text.append(el('div', 'small muted', team.name));
    row.append(text, chevron());
    row.addEventListener('click', () => {
      overlay.remove();
      location.hash = `#/team/${team.id}`;
    });
    list.append(row);
  }
  sheet.append(list);

  close.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', event => { if (event.target === overlay) overlay.remove(); });
  overlay.append(sheet);
  document.body.append(overlay);
}

function openAttachPlayer(team) {
  const overlay = el('div', 'modal');
  const sheet = el('div', 'sheet');
  const head = el('div', 'row pad');
  head.append(el('div', 'grow strong', 'Привязать игрока к команде'));
  const close = el('button', 'icon-btn');
  close.append(icon('close'));
  head.append(close);
  sheet.append(head);

  const hint = el('div', 'small muted',
    'Если игрока нет в заявке на сайте, добавьте его в состав вручную. ' +
    'Правка хранится только на этом устройстве.');
  hint.style.padding = '0 16px 8px';
  sheet.append(hint);

  const box = el('div', 'searchbox');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Фамилия или имя';
  box.append(input);
  sheet.append(box);

  const results = el('div', 'results');
  sheet.append(results);

  const existing = new Set([...S.data.players.filter(p => p.teamId === team.id).map(p => p.id)]);
  for (const id of S.teamLinks.get(team.id) || []) existing.add(id);

  const paint = value => {
    const needle = fold(value || '');
    results.replaceChildren();
    if (needle.length < 2) {
      results.append(el('div', 'empty', 'Введите хотя бы 2 символа'));
      return;
    }
    const people = [...S.persons.values()]
      .filter(person => person.name.toLowerCase().includes(needle) &&
        person.players.some(player => !existing.has(player.id)))
      .slice(0, 25);
    if (!people.length) {
      results.append(el('div', 'empty', 'Ничего не найдено'));
      return;
    }
    for (const person of people) {
      const row = el('div', 'row pad');
      row.append(personAvatar(person));
      const text = el('div', 'grow');
      text.append(el('div', null, person.name));
      text.append(el('div', 'small muted', [
        person.birthYear ? `${person.birthYear} г.р.` : '',
        person.teams.map(item => item.name).join(', '),
      ].filter(Boolean).join(' · ')));
      row.append(text, chevron());
      row.addEventListener('click', () => {
        const player = person.players.find(item => !existing.has(item.id)) || person.players[0];
        if (!player) return;
        if (!S.teamLinks.has(team.id)) S.teamLinks.set(team.id, new Set());
        S.teamLinks.get(team.id).add(player.id);
        saveTeamLinks();
        buildIndexes(S.data);
        overlay.remove();
        render();
      });
      results.append(row);
    }
  };
  paint('');
  input.addEventListener('input', () => paint(input.value));

  close.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', event => { if (event.target === overlay) overlay.remove(); });
  overlay.append(sheet);
  document.body.append(overlay);
}

function screenDivision(divisionId, tab) {
  const division = S.divisions.get(divisionId);
  if (!division) return el('div', 'empty', 'Дивизион не найден');
  const wrap = document.createDocumentFragment();
  const current = tab || 'table';

  const tabs = [['table', 'Таблица'], ...(isChampionship(division) ? [['combined', 'Общая']] : []), ['games', 'Игры'], ['teams', 'Команды']];
  const chips = el('div', 'chips');
  for (const [value, label] of tabs) {
    const chip = el('button', 'chip' + (current === value ? ' on' : ''), label);
    chip.addEventListener('click', () => {
      if (current === value) return;
      // вкладки внутри дивизиона — не новый экран: заменяем запись истории
      anchorTabs(chips);
      history.replaceState(null, '', `#/division/${divisionId}/${value}`);
      lastHash = location.hash;
      render();
    });
    chips.append(chip);
  }
  wrap.append(chips);

  const siteRows = null;
  const hasSiteTable = Array.isArray(siteRows) && siteRows.length > 0;

  const combinedRows = null;

  if (current === 'table' && combinedRows) {
    const table = el('table', 'table');
    const head = el('tr');
    for (const h of ['#', 'Команда', 'И', 'В', 'П', 'Оч', 'Пар']) head.append(el('th', null, h));
    table.append(head);
    combinedRows.rows.forEach((row, index) => {
      const pairTeams = S.data.teams.filter(item => String(combinedRows.key).split('-').includes(String(item.divisionId)));
      const team = pairTeams.find(item => item.name === row.name);
      const tr = el('tr');
      tr.append(el('td', null, String(index + 1)));
      const name = el('td', 'name');
      if (team) {
        name.append(teamNameCell(team, team.name));
        name.addEventListener('click', () => { location.hash = `#/team/${team.id}`; });
      } else {
        name.append(el('span', 'ellipsis', row.name || ''));
      }
      tr.append(name);
      tr.append(el('td', null, String(row.played)));
      tr.append(el('td', null, String(row.wins)));
      tr.append(el('td', null, String(row.losses)));
      tr.append(el('td', 'strong', String(row.points)));
      tr.append(el('td', null, row.sets || ''));
      table.append(tr);
    });
    const card = el('div', 'card flush');
    card.append(table);
    wrap.append(card);
    wrap.append(el('div', 'caption', 'Общая таблица Чемпионата с сайта федерации: 1-я и 2-я команды вместе.'));
  } else if (current === 'table' && hasSiteTable) {
    const table = el('table', 'table');
    const head = el('tr');
    for (const h of ['#', 'Команда', 'И', 'В', 'П', 'Оч', 'Пар']) head.append(el('th', null, h));
    table.append(head);
    siteRows.forEach((row, index) => {
      const team = S.data.teams.find(item =>
        String(item.divisionId) === String(divisionId) &&
        ((row.teamId && String(item.id) === String(row.teamId)) || item.name === row.name));
      const tr = el('tr');
      tr.append(el('td', null, String(index + 1)));
      const name = el('td', 'name');
      if (team) {
        name.append(teamNameCell(team, team.name));
        name.addEventListener('click', () => { location.hash = `#/team/${team.id}`; });
      } else {
        name.append(el('span', 'ellipsis', row.name || ''));
      }
      tr.append(name);
      tr.append(el('td', null, String(row.played)));
      tr.append(el('td', null, String(row.wins)));
      tr.append(el('td', null, String(row.losses)));
      tr.append(el('td', 'strong', String(row.points)));
      tr.append(el('td', null, row.sets || ''));
      table.append(tr);
    });
    const card = el('div', 'card flush');
    card.append(table);
    wrap.append(card);
    wrap.append(el('div', 'caption', 'Таблица с сайта федерации.'));
  } else if (current === 'table') {
    const rows = standings(divisionId);
    const table = el('table', 'table');
    const head = el('tr');
    for (const h of ['#', 'Команда', 'И', 'В', 'П', 'Оч', 'Пар']) head.append(el('th', null, h));
    table.append(head);
    rows.forEach((row, index) => {
      const tr = el('tr', row.out ? 'out' : null);
      tr.append(el('td', null, String(index + 1)));
      const name = el('td', 'name');
      name.append(teamNameCell(row.team, row.team.name));
      name.addEventListener('click', () => { location.hash = `#/team/${row.team.id}`; });
      tr.append(name);
      tr.append(el('td', null, String(row.played)));
      tr.append(el('td', null, String(row.wins)));
      tr.append(el('td', null, String(row.losses)));
      tr.append(el('td', 'strong', String(row.points)));
      tr.append(el('td', null, `${row.sf}:${row.sa}`));
      table.append(tr);
    });
    const card = el('div', 'card flush');
    card.append(table);
    wrap.append(card);
    const pointsHint = division.birthYear === 2015
      ? 'Места: победы → очки → партии → мячи → личные встречи.\n' +
        'Очки: 3 за победу 2:0, 2 за 2:1, 1 за поражение 1:2, 0 за 0:2.'
      : isChampionship(division)
        ? 'Места: победы → очки → партии → мячи → личные встречи.\n' +
          'Очки: у первой команды 6 за 3:0–3:1, 4 за 3:2, 2 за 2:3; у второй — 3, 2, 1.'
        : 'Места: победы → очки → партии → мячи → личные встречи.\n' +
          'Очки: 3 за 3:0–3:1, 2 за 3:2, 1 за поражение 2:3.';
    const outNames = [...new Set(rows.filter(row => row.out).map(row => row.team.name))];
    if (outNames.length) {
      const who = outNames.join(' и ');
      wrap.append(el('div', 'caption', `${who} ${outNames.length > 1 ? 'играют' : 'играет'} вне конкурса: ${outNames.length > 1 ? 'их игры не идут' : 'её игры не идут'} в зачёт соперникам, место показано условно.`));
    }
    wrap.append(el('div', 'caption', pointsHint));
  } else if (current === 'combined') {
    const rows = combinedStandings(divisionId);
    const table = el('table', 'table');
    const head = el('tr');
    for (const h of ['#', 'Коллектив', 'И', 'В', 'П', 'Оч', 'Пар']) head.append(el('th', null, h));
    table.append(head);
    rows.forEach((row, index) => {
      const tr = el('tr');
      tr.append(el('td', null, String(index + 1)));
      const clubCell = el('td', 'name');
      clubCell.append(teamNameCell(row.teams[0], row.name));
      tr.append(clubCell);
      tr.append(el('td', null, String(row.played)));
      tr.append(el('td', null, String(row.wins)));
      tr.append(el('td', null, String(row.losses)));
      tr.append(el('td', 'strong', String(row.points)));
      tr.append(el('td', null, `${row.sf}:${row.sa}`));
      tr.style.cursor = 'pointer';
      tr.addEventListener('click', () => openTeamChoice(row));
      table.append(tr);
    });
    const card = el('div', 'card flush');
    card.append(table);
    wrap.append(card);
    wrap.append(el('div', 'caption', 'Сумма показателей 1-й и 2-й команд коллектива.'));
  } else if (current === 'games') {
    const games = gamesOfDivision(divisionId).sort(sortGames);
    const dated = games.filter(g => g.date);
    const undated = games.filter(g => !g.date);
    if (!games.length) wrap.append(el('div', 'empty', 'Игр нет'));
    for (const game of dated) wrap.append(gameCard(game, { hideDate: false }));
    if (undated.length) {
      wrap.append(el('h2', 'section', `Дата не назначена · ${undated.length}`));
      for (const game of undated) wrap.append(gameCard(game));
    }
  } else {
    const teams = S.data.teams.filter(t => t.divisionId === divisionId);
    const card = el('div', 'card flush');
    for (const team of teams) {
      const row = el('div', 'row pad');
      row.append(teamLogo(team));
      const text = el('div', 'grow');
      text.append(el('div', null, team.name));
      text.append(el('div', 'small muted', playersWord(S.data.players.filter(p => p.teamId === team.id).length)));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/team/${team.id}`; });
      card.append(row);
    }
    wrap.append(card);
  }
  return wrap;
}

function screenTeam(teamId) {
  const team = S.teams.get(teamId);
  if (!team) return el('div', 'empty', 'Команда не найдена');
  const division = S.divisions.get(team.divisionId);
  const wrap = document.createDocumentFragment();

  const profile = el('div', 'profile');
  profile.append(teamLogo(team));
  const info = el('div');
  info.append(el('h3', null, team.name));
  const divisionLine = el('div', 'muted', division ? `${division.competition} · ${divisionSubtitle(division)} ›` : '');
  if (division) {
    divisionLine.style.cursor = 'pointer';
    divisionLine.addEventListener('click', () => { location.hash = `#/division/${division.id}`; });
  }
  info.append(divisionLine);
  profile.append(info);
  profile.append(starButton(isFavTeam(team.id), () => toggleFavTeam(team.id)));
  const teamHead = el('div', 'teamhead');
  teamHead.append(profile);

  if (team.coaches && team.coaches.length) {
    teamHead.append(el('div', 'small muted teamhead-label', team.coaches.length > 1 ? 'Тренеры' : 'Тренер'));
    for (const coach of team.coaches) {
      const row = el('div', 'row pad coachrow');
      row.append(personAvatar(coach));
      const text = el('div', 'grow');
      text.append(el('div', null, coachDisplayName(coach.name)));
      text.append(el('div', 'small muted', 'Тренер'));
      row.append(text);
      row.style.cursor = 'pointer';
      row.addEventListener('click', () => {
        location.hash = `#/coach/${encodeURIComponent(coachNameKey(coach.name))}`;
      });
      teamHead.append(row);
    }
  }


  const linkedIds = S.teamLinks.get(team.id) || new Set();
  const basePlayers = S.data.players.filter(p => p.teamId === team.id);
  const linkedPlayers = S.data.players.filter(p => linkedIds.has(p.id) && p.teamId !== team.id);
  const players = [...basePlayers, ...linkedPlayers];
  const rosterHead = el('h2', 'section', `Состав · ${players.length}`);
  const addPlayer = el('button', 'linkish', 'Добавить игрока');
  addPlayer.addEventListener('click', () => openAttachPlayer(team));
  rosterHead.append(addPlayer);
  teamHead.append(rosterHead);
  wrap.append(teamHead);
  if (!players.length) {
    const card = el('div', 'card');
    card.append(el('div', 'strong', 'Заявка ещё не опубликована'));
    card.append(el('div', 'small muted', 'Федерация заполняет составы постепенно — они появляются на pitervolley.ru.'));
    wrap.append(card);
  }
  const grid = el('div', 'players');
  for (const player of players) {
    const key = S.playerPerson.get(player.id);
    const person = S.persons.get(key);
    const card = el('div', 'player');
    card.append(personAvatar(person || player));
    card.append(el('div', 'playername', player.name));
    if (player.birthYear) card.append(el('div', 'small muted', `${player.birthYear} г.р.`));
    card.addEventListener('click', () => { location.hash = `#/player/${encodeURIComponent(key)}/${player.id}`; });
    const linkedIds = S.teamLinks.get(team.id);
    if (linkedIds && linkedIds.has(player.id)) {
      const remove = el('button', 'player-remove', '×');
      remove.title = 'Убрать из состава';
      remove.addEventListener('click', event => {
        event.stopPropagation();
        if (!confirm(`Убрать ${player.name} из состава?`)) return;
        linkedIds.delete(player.id);
        saveTeamLinks();
        buildIndexes(S.data);
        render();
      });
      card.append(remove);
    }
    grid.append(card);
  }
  wrap.append(grid);

  const teamGames = S.data.games.filter(g => g.homeId === team.id || g.awayId === team.id);
  const teamShowPast = !!S.teamPast;
  const teamTabs = el('div', 'seghead');
  for (const [value, label] of [[false, 'Ближайшие'], [true, 'Прошедшие']]) {
    const button = el('button', (value === teamShowPast ? 'on ' : '') + 'segbtn', label);
    button.addEventListener('click', () => {
      if (value !== teamShowPast) { anchorTabs(teamTabs); S.teamPast = value; render(); }
    });
    teamTabs.append(button);
  }
  wrap.append(teamTabs);
  const teamFeed = teamShowPast
    ? teamGames.filter(isPastGame).sort((a, b) => sortGames(b, a))
    : teamGames.filter(game => !isPastGame(game)).sort(sortGames);
  if (!teamFeed.length) {
    wrap.append(el('div', 'empty', teamShowPast ? 'Прошедших игр пока нет' : 'Ближайших игр пока нет'));
  }
  for (const game of teamFeed) wrap.append(gameCard(game));
  return wrap;
}

function screenPlayer(key, playerId) {
  const player = playerId ? S.data.players.find(item => item.id === playerId) : null;

  // ссылка может остаться от разъединённого игрока (ключ «id:…»):
  // если человека по такому ключу нет, находим его по id записи
  let resolvedKey = key;
  let person = S.persons.get(resolvedKey);
  if (!person && player) {
    const byPlayer = S.playerPerson.get(player.id);
    person = S.persons.get(byPlayer);
    if (person) resolvedKey = byPlayer;
  }
  if (!person) return el('div', 'empty', 'Игрок не найден');

  if (resolvedKey !== key) {
    const suffix = player ? `/${player.id}` : '';
    history.replaceState(null, '', `#/player/${encodeURIComponent(resolvedKey)}${suffix}`);
  }

  const wrap = document.createDocumentFragment();

  const profile = el('div', 'profile pinned');
  profile.append(personAvatar(person));
  const info = el('div');
  info.append(el('h3', null, person.name));
  if (person.birthYear) info.append(el('div', 'muted', `${person.birthYear} г.р.`));
  profile.append(info);
  profile.append(starButton(isFavPerson(resolvedKey), () => toggleFavPerson(resolvedKey)));
  wrap.append(profile);

  if (person.teams.length) {
    wrap.append(el('h2', 'section', person.teams.length > 1 ? `Заявлен за ${teamsWord(person.teams.length)}` : 'Команда'));
    const card = el('div', 'card flush');
    for (const team of person.teams) {
      const division = S.divisions.get(team.divisionId);
      const row = el('div', 'row pad');
      row.append(teamLogo(team));
      const text = el('div', 'grow');
      text.append(el('div', null, team.name));
      text.append(el('div', 'small muted', division ? `${division.competition} · ${divisionSubtitle(division)}` : ''));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/team/${team.id}`; });
      card.append(row);
    }
    wrap.append(card);
  }

  // если страница открыта без id записи (из избранного), берём первую запись человека
  const activePlayer = player
    || person.players.find(item => !S.splits.has(item.id))
    || person.players[0]
    || null;
  const sameBaseRecords = activePlayer
    ? S.data.players.filter(item => item.id !== activePlayer.id && baseKey(item) === baseKey(activePlayer))
    : [];
  const canSplit = activePlayer && !S.splits.has(activePlayer.id)
    && (person.players.length > 1 || sameBaseRecords.length > 0);
  const edited = person.key.startsWith('id:') || person.players.some(item =>
    S.splits.has(item.id) || S.merges.has(baseKey(item)) || person.key !== baseKey(item));
  {
    wrap.append(el('h2', 'section', 'Если это ошибка'));
    const tools = el('div', 'card');
    tools.append(el('div', 'small muted', 'Бывает, что одно и то же имя пишется по-разному или, наоборот, происходит объединение двух разных спортсменов. Здесь это можно исправить.'));
    const buttons = el('div', 'buttonrow');

    if (canSplit) {
      const split = el('button', 'btn btn-ghost', 'Это разные люди');
      split.addEventListener('click', () => {
        const target = 'id:' + activePlayer.id;
        splitPlayer(activePlayer);
        location.hash = `#/player/${encodeURIComponent(target)}/${activePlayer.id}`;
      });
      buttons.append(split);
    }

    const link = el('button', 'btn', 'Связать с игроком');
    link.addEventListener('click', () => openMergeDialog(resolveKey(resolvedKey)));
    buttons.append(link);
    tools.append(buttons);
    wrap.append(tools);
  }

  if (edited) {
    const notice = el('div', 'notice');
    notice.append(el('div', null, 'Есть ручные правки группировки игроков. От этого зависят счётчик игроков, избранное и список игр.'));
    const reset = el('button', 'linkish', 'Сбросить все правки');
    reset.addEventListener('click', () => {
      // после сброса человек снова определяется по ФИО и году, а не по «id:…»
      const anchor = activePlayer || person.players[0];
      const targetKey = anchor ? baseKey(anchor) : person.key;
      location.hash = `#/player/${encodeURIComponent(targetKey)}${anchor ? '/' + anchor.id : ''}`;
      resetOverrides();
    });
    notice.append(reset);
    wrap.append(notice);
  }

  if (person.teams.length) {
    const teamIds = new Set(person.teams.map(team => team.id));
    const playerGames = S.data.games.filter(game => teamIds.has(game.homeId) || teamIds.has(game.awayId));
    const playerShowPast = !!S.playerPast;
    const playerTabs = el('div', 'seghead');
    for (const [value, label] of [[false, 'Ближайшие'], [true, 'Прошедшие']]) {
      const button = el('button', (value === playerShowPast ? 'on ' : '') + 'segbtn', label);
      button.addEventListener('click', () => {
        if (value !== playerShowPast) { anchorTabs(playerTabs); S.playerPast = value; render(); }
      });
      playerTabs.append(button);
    }
    wrap.append(playerTabs);

    const playerFeed = (playerShowPast
      ? playerGames.filter(isPastGame).sort((a, b) => sortGames(b, a))
      : playerGames.filter(game => !isPastGame(game)).sort(sortGames));
    if (!playerFeed.length) {
      wrap.append(el('div', 'empty', playerShowPast ? 'Прошедших игр пока нет' : 'Ближайших игр пока нет'));
    }
    for (const game of playerFeed) wrap.append(gameCard(game));
  }

  wrap.append(el('div', 'caption', 'Статистика игрока появится, когда федерация начнёт публиковать протоколы.'));
  return wrap;
}

function openMergeDialog(fromKey) {
  const overlay = el('div', 'modal');
  const sheet = el('div', 'sheet');
  const head = el('div', 'row pad');
  head.append(el('div', 'grow strong', 'Связать с игроком'));

  const close = el('button', 'icon-btn');
  close.append(icon('close'));
  head.append(close);
  sheet.append(head);
  const hint = el('div', 'small muted', 'Выберите запись, которая относится к тому же человеку — даже если имя написано иначе.');
  hint.style.padding = '0 16px 8px';
  sheet.append(hint);

  const box = el('div', 'searchbox');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Фамилия или имя';
  box.append(input);
  sheet.append(box);

  const results = el('div', 'results');
  sheet.append(results);

  const paint = value => {
    const needle = fold(value);
    results.replaceChildren();
    const people = [...S.persons.values()]
      .filter(person => resolveKey(person.key) !== resolveKey(fromKey))
      .filter(person => !needle || fold(person.name).includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
      .slice(0, 30);
    if (!people.length) {
      results.append(el('div', 'empty', 'Никого не нашли'));
      return;
    }
    for (const person of people) {
      const row = el('div', 'row pad');
      row.append(personAvatar(person));
      const text = el('div', 'grow');
      text.append(el('div', null, person.name));
      text.append(el('div', 'small muted', person.birthYear ? `${person.birthYear} г.р.` : ''));
      row.append(text);
      row.addEventListener('click', () => {
        mergePerson(fromKey, person.key);
        overlay.remove();
        location.hash = `#/player/${encodeURIComponent(resolveKey(person.key))}`;
      });
      results.append(row);
    }
  };
  paint('');

  input.addEventListener('input', () => paint(input.value));
  close.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', event => { if (event.target === overlay) overlay.remove(); });
  overlay.append(sheet);
  document.body.append(overlay);
}

function screenGame(divisionId, gameId) {
  const game = S.data.games.find(g => String(g.id) === String(gameId) && g.divisionId === String(divisionId))
    || S.data.games.find(g => String(g.id) === String(gameId));
  if (!game) return el('div', 'empty', 'Игра не найдена');
  const division = S.divisions.get(game.divisionId);
  const wrap = document.createDocumentFragment();

  const card = el('div', 'card');
  card.append(el('div', 'strong', fullDate(game.date)));
  if (game.time) card.append(el('div', 'muted', game.time));
  if (game.venue) card.append(el('div', 'small muted', game.venue));
  wrap.append(card);

  if ((game.refs || []).length || game.comment) {
    const extra = el('div', 'card');
    if ((game.refs || []).length) {
      extra.append(el('div', 'small muted', 'Судьи'));
      const refsLine = el('div');
      game.refs.forEach((ref, index) => {
        if (index) refsLine.append(document.createTextNode(', '));
        const link = el('a', 'teamlink', ref);
        link.href = `#/referee/${encodeURIComponent(refereeKey(ref))}`;
        refsLine.append(link);
      });
      extra.append(refsLine);
    }
    if (game.comment) {
      extra.append(el('div', 'small muted', 'Комментарий'));
      extra.append(el('div', null, game.comment));
    }
    wrap.append(extra);
  }

  const teams = el('div', 'card');
  const line = el('div', 'scoreline');
  const home = el('div', 'grow teamlink', game.home);
  home.addEventListener('click', () => { location.hash = `#/team/${game.homeId}`; });
  const away = el('div', 'grow right teamlink', game.away);
  away.addEventListener('click', () => { location.hash = `#/team/${game.awayId}`; });
  line.append(home);
  line.append(el('div', 'score', game.score || '—'));
  line.append(away);
  teams.append(line);
  wrap.append(teams);

  if (gameSets(game).length) {
    wrap.append(el('h2', 'section', 'Партии'));
    const sets = el('div', 'card flush');
    gameSets(game).forEach((set, index) => {
      const row = el('div', 'row pad');
      row.append(el('div', 'grow', `Партия ${index + 1}`));
      row.append(el('div', 'strong', `${set[0]} : ${set[1]}`));
      sets.append(row);
    });
    wrap.append(sets);
  }

  if (division) {
    const div = el('div', 'card');
    div.append(el('div', 'small muted', 'Дивизион'));
    div.append(el('div', null, `${division.competition} · ${divisionSubtitle(division)}`));
    div.addEventListener('click', () => { location.hash = `#/division/${division.id}`; });
    wrap.append(div);
  }

  const status = game.score
    ? 'Результат опубликован федерацией.'
    : (game.date ? 'Результат пока не опубликован.' : 'Дата игры ещё не назначена.');
  wrap.append(el('div', 'caption', status));
  return wrap;
}

function screenCalendar() {
  const wrap = document.createDocumentFragment();

  const toolbar = el('div', 'toolbar');
  const todayBtn = el('button', 'chip', 'Сегодня');
  todayBtn.addEventListener('click', () => {
    const now = new Date();
    S.calMonth = monthKey(now);
    S.calDay = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    S.calMode = 'month';
    render();
  });
  toolbar.append(el('div', 'grow'), todayBtn,
    iconButton('list', () => { S.calMode = 'list'; render(); }),
    iconButton('calendar', () => { S.calMode = 'month'; if (!S.calMonth) S.calMonth = monthKey(new Date()); render(); }));
  wrap.append(toolbar);

  const genders = [['all', 'Все'], ['fav', 'Мои'], ['boys', 'Юноши'], ['girls', 'Девушки'], ['men', 'Мужчины'], ['women', 'Женщины']];
  const chips = el('div', 'chips');
  for (const [value, label] of genders) {
    const chip = el('button', 'chip' + (S.gender === value ? ' on' : ''), label);
    chip.addEventListener('click', () => { S.gender = value; S.year = 0; S.calDivision = 0; render(); });
    chips.append(chip);
  }
  wrap.append(chips);

  let divisionFilter = () => true;
  if (S.gender === 'boys' || S.gender === 'girls' || S.gender === 'men' || S.gender === 'women') {
    const list = S.data.divisions
      .filter(d => d.gender === S.gender)
      .sort(compareDivisions);
    if (list.length) {
      const row = el('div', 'chips');
      const all = el('button', 'chip' + (S.calDivision === 0 ? ' on' : ''), 'Все');
      all.addEventListener('click', () => { S.calDivision = 0; render(); });
      row.append(all);
      for (const division of list) {
        const chip = el('button', 'chip' + (S.calDivision === division.id ? ' on' : ''), division.birthYear ? String(division.birthYear) : `${division.teamLabel}-я`);
        chip.addEventListener('click', () => { S.calDivision = division.id; render(); });
        row.append(chip);
      }
      wrap.append(row);
      if (S.calDivision) divisionFilter = game => game.divisionId === S.calDivision;
    }
  }

  const tracked = trackedTeamIds();
  const byGender = game => {
    if (S.gender === 'fav') return tracked.has(game.homeId) || tracked.has(game.awayId);
    if (S.gender === 'all') return true;
    const division = S.divisions.get(game.divisionId);
    return division && division.gender === S.gender;
  };
  const games = S.data.games.filter(game => byGender(game) && divisionFilter(game));

  const byDate = new Map();
  for (const game of games) {
    if (!game.date) continue;
    if (!byDate.has(game.date)) byDate.set(game.date, []);
    byDate.get(game.date).push(game);
  }
  for (const list of byDate.values()) list.sort(sortGames);

  const undated = games.filter(g => !g.date).sort((a, b) => a.divisionId - b.divisionId);

  if (S.calMode === 'month') {
    wrap.append(renderMonth(byDate));
    if (undated.length) {
      wrap.append(el('h2', 'section', `Дата не назначена · ${undated.length}`));
      for (const game of undated) wrap.append(gameCard(game));
    }
    return wrap;
  }

  const showPast = !!S.calPast;
  const tabs = el('div', 'seghead');
  for (const [value, label] of [[false, 'Ближайшие'], [true, 'Прошедшие']]) {
    const button = el('button', (value === showPast ? 'on ' : '') + 'segbtn', label);
    button.addEventListener('click', () => {
      if (value !== showPast) { anchorTabs(tabs); S.calPast = value; render(); }
    });
    tabs.append(button);
  }
  wrap.append(tabs);

  const dated = games.filter(g => g.date);
  const feed = (showPast
    ? dated.filter(isPastGame).sort((a, b) => sortGames(b, a))
    : dated.filter(g => !isPastGame(g)).sort(sortGames));
  if (!feed.length) {
    wrap.append(el('div', 'empty', showPast ? 'Прошедших игр пока нет' : 'Ближайших игр пока нет'));
  }
  const feedDates = [...new Set(feed.map(g => g.date))];
  feedDates.sort();
  if (showPast) feedDates.reverse();
  for (const date of feedDates) {
    wrap.append(el('h2', 'section', fullDate(date)));
    for (const game of feed.filter(g => g.date === date)) wrap.append(gameCard(game, { hideDate: true }));
  }

  if (!showPast && undated.length) {
    wrap.append(el('h2', 'section', `Дата не назначена · ${undated.length}`));
    for (const game of undated) wrap.append(gameCard(game));
  }
  return wrap;
}

function renderMonth(byDate) {
  const wrap = document.createDocumentFragment();
  const key = S.calMonth || monthKey(new Date());
  const [year, month] = key.split('-').map(Number);

  const head = el('div', 'monthhead');
  const prev = iconButton('list', () => {});
  prev.remove();
  const prevBtn = el('button', 'chip', '‹');
  prevBtn.addEventListener('click', () => {
    const d = new Date(year, month - 2, 1);
    S.calMonth = monthKey(d);
    S.calDay = null;
    render();
  });
  const nextBtn = el('button', 'chip', '›');
  nextBtn.addEventListener('click', () => {
    const d = new Date(year, month, 1);
    S.calMonth = monthKey(d);
    S.calDay = null;
    render();
  });
  const monthNames = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  head.append(prevBtn, el('div', 'grow center strong', `${monthNames[month - 1]} ${year}`), nextBtn);
  wrap.append(head);

  const weekdays = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  const week = el('div', 'week');
  for (const name of weekdays) week.append(el('div', 'wd', name));
  wrap.append(week);

  const first = new Date(year, month - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year, month, 0).getDate();
  const selected = S.calDay || (todayIso().startsWith(key) ? todayIso() : null);
  const grid = el('div', 'month');
  for (let i = 0; i < offset; i++) grid.append(el('div', 'cell empty'));
  for (let day = 1; day <= days; day++) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const cell = el('button', 'cell' + (byDate.has(iso) ? ' has' : '') + (selected === iso ? ' sel' : ''));
    cell.append(el('span', null, String(day)));
    if (byDate.has(iso)) cell.append(el('i', 'dot'));
    cell.addEventListener('click', () => {
      S.calDay = iso;
      S.calMonth = iso.slice(0, 7);
      render();
    });
    grid.append(cell);
  }
  wrap.append(grid);

  if (selected) {
    wrap.append(el('h2', 'section', fullDate(selected)));
    const list = byDate.get(selected) || [];
    if (!list.length) wrap.append(el('div', 'empty', 'В этот день игр нет'));
    for (const game of list) wrap.append(gameCard(game, { hideDate: true }));
  } else {
    wrap.append(el('div', 'empty', 'Выберите день с отметкой'));
  }
  return wrap;
}

// Ручные объединения: разные написания одного тренера -> один ключ.
const COACH_ALIASES = {
  'шкорин алексеи петрович': 'шкорин алексеи павлович',
};
const COACH_DISPLAY = {
  'шкорин алексеи павлович': 'Шкорин Алексей Павлович',
};

function coachDisplayName(name) {
  return COACH_DISPLAY[coachNameKey(name)] || name;
}

function coachNameKey(name) {
  // полное ФИО: тренеры с одинаковыми фамилией и именем, но разными отчествами — разные люди
  const full = fold(name).split(' ').filter(Boolean).join(' ');
  return COACH_ALIASES[full] || full;
}

function refereesList() {
  const map = new Map();
  for (const game of S.data.games) {
    for (const ref of game.refs || []) {
      const name = String(ref || '').trim();
      if (!name) continue;
      const key = refereeKey(name);
      if (!key) continue;
      if (!map.has(key)) map.set(key, { key, name, games: [] });
      const entry = map.get(key);
      if (!entry.games.some(item => item.divisionId === game.divisionId && item.id === game.id)) {
        entry.games.push(game);
      }
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

function coachesList() {
  const map = new Map();
  for (const team of S.data.teams) {
    for (const coach of team.coaches || []) {
      const key = coachNameKey(coach.name);
      if (!map.has(key)) map.set(key, { coach, teams: [] });
      const entry = map.get(key);
      // показываем самое полное имя (с отчеством, если оно где-то есть)
      if ((coach.name || '').split(' ').length > (entry.coach.name || '').split(' ').length) {
        entry.coach = coach;
      }
      if (!entry.teams.some(item => item.id === team.id)) entry.teams.push(team);
    }
  }
  // «Иванов Иван» без отчества сливаем с единственным вариантом «Иванов Иван Иванович»
  const shortKey = name => fold(name).split(' ').filter(Boolean).slice(0, 2).join(' ');
  const byShort = new Map();
  for (const entry of map.values()) {
    const sk = shortKey(entry.coach.name);
    if (!byShort.has(sk)) byShort.set(sk, []);
    byShort.get(sk).push(entry);
  }
  const result = [];
  for (const group of byShort.values()) {
    const full = group.filter(entry => (entry.coach.name || '').trim().split(/\s+/).length >= 3);
    const partial = group.filter(entry => (entry.coach.name || '').trim().split(/\s+/).length < 3);
    if (full.length === 1 && partial.length) {
      const target = full[0];
      for (const entry of partial) {
        for (const team of entry.teams) {
          if (!target.teams.some(item => item.id === team.id)) target.teams.push(team);
        }
      }
      result.push(target);
    } else {
      result.push(...group);
    }
  }
  for (const entry of result) {
    const display = COACH_DISPLAY[coachNameKey(entry.coach.name)];
    if (display) entry.coach = { ...entry.coach, name: display };
  }
  return result.sort((a, b) => a.coach.name.localeCompare(b.coach.name, 'ru'));
}

function screenCoach(key) {
  const needle = decodeURIComponent(key || '');
  const entry = coachesList().find(item => coachNameKey(item.coach.name) === needle);
  if (!entry) return el('div', 'empty', 'Тренер не найден');

  const wrap = document.createDocumentFragment();
  const profile = el('div', 'profile');
  profile.append(personAvatar(entry.coach));
  const info = el('div');
  info.append(el('h3', null, entry.coach.name));
  info.append(el('div', 'muted', 'Тренер'));
  profile.append(info);
  wrap.append(profile);

  wrap.append(el('h2', 'section', `Команды тренера · ${entry.teams.length}`));
  const card = el('div', 'card flush');
  for (const team of entry.teams) {
    const division = S.divisions.get(team.divisionId);
    const row = el('div', 'row pad');
    row.append(teamLogo(team));
    const text = el('div', 'grow');
    text.append(el('div', null, team.name));
    text.append(el('div', 'small muted', division ? `${division.competition} · ${divisionSubtitle(division)}` : ''));
    row.append(text, chevron());
    row.addEventListener('click', () => { location.hash = `#/team/${team.id}`; });
    card.append(row);
  }
  wrap.append(card);
  return wrap;
}

function screenReferees() {
  const wrap = document.createDocumentFragment();
  const searchBox = el('div', 'refsearch');
  const searchLabel = el('label', 'refsearch-label', 'Поиск судьи по фамилии');
  const searchField = el('div', 'refsearch-field');
  const searchIcon = el('span', 'refsearch-icon');
  searchIcon.append(icon('search'));
  const input = el('input', 'refsearch-input');
  input.type = 'search';
  input.placeholder = 'Введите фамилию';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Поиск судьи по фамилии');
  searchLabel.htmlFor = 'referee-search';
  input.id = 'referee-search';
  searchField.append(searchIcon, input);
  searchBox.append(searchLabel, searchField);
  wrap.append(searchBox);

  const list = el('div', 'card flush');
  const paint = () => {
    list.replaceChildren();
    const query = fold(input.value);
    const items = refereesList().filter(entry => !query || fold(entry.name).includes(query));
    if (!items.length) {
      list.append(el('div', 'empty', 'Никого не нашли'));
      return;
    }
    for (const entry of items) {
      const row = el('div', 'row pad');
      const avatar = el('div', 'roundicon');
      avatar.append(icon('whistle'));
      row.append(avatar);
      const text = el('div', 'grow');
      text.append(el('div', null, entry.name));
      text.append(el('div', 'small muted', `${entry.games.length} ${plural(entry.games.length, 'игра', 'игры', 'игр')}`));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/referee/${encodeURIComponent(entry.key)}`; });
      list.append(row);
    }
  };
  input.addEventListener('input', paint);
  paint();
  wrap.append(list);
  return wrap;
}

function screenReferee(key) {
  const entry = refereesList().find(item => item.key === key) ||
    { key, name: decodeURIComponent(key || ''), games: [] };
  const wrap = document.createDocumentFragment();

  const profile = el('div', 'card');
  const row = el('div', 'row');
  const avatar = el('div', 'roundicon');
  avatar.append(icon('whistle'));
  row.append(avatar);
  const text = el('div', 'grow');
  text.append(el('div', 'strong', entry.name));
  text.append(el('div', 'small muted', 'Судья'));
  row.append(text, starButton(isFavReferee(entry.key), () => toggleFavReferee(entry.key)));
  profile.append(row);

  const divisions = new Set(entry.games.map(game => game.divisionId));
  const stats = el('div', 'small muted');
  stats.style.padding = '0 16px 14px';
  stats.textContent = `${entry.games.length} ${plural(entry.games.length, 'игра', 'игры', 'игр')} · ` +
    `${divisions.size} ${plural(divisions.size, 'дивизион', 'дивизиона', 'дивизионов')}`;
  profile.append(stats);
  wrap.append(profile);

  const upcoming = entry.games.filter(game => !isPastGame(game)).sort(sortGames);
  const past = entry.games.filter(isPastGame).sort((a, b) => sortGames(b, a));

  wrap.append(el('h2', 'section', 'Ближайшие'));
  if (!upcoming.length) wrap.append(el('div', 'empty', 'Ближайших игр нет'));
  for (const game of upcoming) wrap.append(gameCard(game));

  wrap.append(el('h2', 'section', 'Прошедшие'));
  if (!past.length) wrap.append(el('div', 'empty', 'Прошедших игр нет'));
  for (const game of past) wrap.append(gameCard(game));
  return wrap;
}

function screenCoaches() {
  const wrap = document.createDocumentFragment();
  const searchBox = el('div', 'refsearch');
  const searchLabel = el('label', 'refsearch-label', 'Поиск тренера по фамилии');
  const searchField = el('div', 'refsearch-field');
  const searchIcon = el('span', 'refsearch-icon');
  searchIcon.append(icon('search'));
  const input = el('input', 'refsearch-input');
  input.type = 'search';
  input.placeholder = 'Введите фамилию';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Поиск тренера по фамилии');
  searchLabel.htmlFor = 'coach-search';
  input.id = 'coach-search';
  searchField.append(searchIcon, input);
  searchBox.append(searchLabel, searchField);
  wrap.append(searchBox);

  const results = el('div');
  wrap.append(results);
  const all = coachesList();

  const paint = value => {
    const needle = fold(value || '');
    results.replaceChildren();
    const list = needle.length < 2 ? all : all.filter(item => fold(item.coach.name).includes(needle));
    if (!list.length) {
      results.append(el('div', 'empty', 'Ничего не найдено'));
      return;
    }
    const card = el('div', 'card flush');
    for (const item of list) {
      const row = el('div', 'row pad');
      row.append(personAvatar(item.coach));
      const text = el('div', 'grow');
      text.append(el('div', null, item.coach.name));
      for (const team of item.teams) {
        const division = S.divisions.get(team.divisionId);
        text.append(el('div', 'small muted', division ? `${team.name} · ${divisionSubtitle(division)}` : team.name));
      }
      row.append(text, chevron());
      row.addEventListener('click', () => {
        location.hash = `#/coach/${encodeURIComponent(coachNameKey(item.coach.name))}`;
      });
      card.append(row);
    }
    results.append(card);
  };
  paint('');
  input.addEventListener('input', () => paint(input.value));
  return wrap;
}

function screenVenues() {
  const wrap = document.createDocumentFragment();
  const counts = new Map();
  for (const game of S.data.games) {
    if (!game.venue) continue;
    counts.set(game.venue, (counts.get(game.venue) || 0) + 1);
  }
  const list = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const card = el('div', 'card flush');
  for (const [venue, count] of list) {
    const row = el('div', 'row pad');
    const text = el('div', 'grow');
    text.append(el('div', null, venue));
    text.append(el('div', 'small muted', gamesWord(count)));
    row.append(text, chevron());
    row.addEventListener('click', () => { location.hash = `#/venue/${encodeURIComponent(venue)}`; });
    card.append(row);
  }
  wrap.append(card);
  return wrap;
}

function screenVenue(venue) {
  const wrap = document.createDocumentFragment();
  const games = S.data.games.filter(g => g.venue === venue).sort(sortGames);
  if (!games.length) wrap.append(el('div', 'empty', 'Игр нет'));
  for (const game of games) wrap.append(gameCard(game));
  return wrap;
}

function screenSearch(query) {
  const wrap = document.createDocumentFragment();
  const box = el('div', 'searchbox');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Команда, игрок или дивизион';
  input.value = query || '';
  box.append(input);
  wrap.append(box);

  const results = el('div');
  wrap.append(results);

  const paint = value => {
    results.replaceChildren(buildSearchResults(value));
  };
  input.addEventListener('input', () => {
    history.replaceState(null, '', `#/search/${encodeURIComponent(input.value)}`);
    paint(input.value);
  });
  paint(query || '');
  return wrap;
}

function buildSearchResults(query) {
  const wrap = document.createDocumentFragment();
  const needle = fold(query || '');
  if (!needle) {
    wrap.append(el('div', 'empty', 'Начните вводить имя команды или игрока'));
    return wrap;
  }

  const teams = S.data.teams.filter(t => fold(t.name).includes(needle)).slice(0, 20);
  const persons = [...S.persons.values()].filter(p => fold(p.name).includes(needle)).slice(0, 30);
  const divisions = S.data.divisions
    .filter(d => fold(divisionSubtitle(d)).includes(needle) || fold(d.competition).includes(needle))
    .slice(0, 10);

  if (teams.length) {
    wrap.append(el('h2', 'section', 'Команды'));
    const card = el('div', 'card flush');
    for (const team of teams) {
      const division = S.divisions.get(team.divisionId);
      const row = el('div', 'row pad');
      row.append(teamLogo(team));
      const text = el('div', 'grow');
      text.append(el('div', null, team.name));
      text.append(el('div', 'small muted', division ? `${division.competition} · ${divisionSubtitle(division)}` : ''));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/team/${team.id}`; });
      card.append(row);
    }
    wrap.append(card);
  }

  if (persons.length) {
    wrap.append(el('h2', 'section', 'Игроки'));
    const card = el('div', 'card flush');
    for (const person of persons) {
      const row = el('div', 'row pad');
      row.append(personAvatar(person));
      const text = el('div', 'grow');
      text.append(el('div', null, person.name));
      text.append(el('div', 'small muted', person.birthYear ? `${person.birthYear} г.р.` : ''));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/player/${encodeURIComponent(person.key)}`; });
      card.append(row);
    }
    wrap.append(card);
  }

  if (divisions.length) {
    wrap.append(el('h2', 'section', 'Дивизионы'));
    const card = el('div', 'card flush');
    for (const division of divisions) {
      const row = el('div', 'row pad');
      const text = el('div', 'grow');
      text.append(el('div', null, division.competition));
      text.append(el('div', 'small muted', divisionSubtitle(division)));
      row.append(text, chevron());
      row.addEventListener('click', () => { location.hash = `#/division/${division.id}`; });
      card.append(row);
    }
    wrap.append(card);
  }

  if (!teams.length && !persons.length && !divisions.length) {
    wrap.append(el('div', 'empty', 'Ничего не найдено'));
  }
  return wrap;
}


// День тренера — 30 октября. Показываем поздравление один раз за день.
// Первый запуск: рассказываем про раздел «Тренеры» (один раз на устройство).
// Объявление с сервера: docs/notice.json, публикуется из приложения.
// Текст объявления: ссылки делаем кликабельными.
function appendNoticeText(parent, text) {
  const value = String(text || '');
  // http(s)-ссылки, www-адреса и домены без схемы (vk.ru, pitervolley.ru/table)
  const pattern = /(https?:\/\/[^\s]+|(?:www\.)?(?:[a-z0-9-]+\.)+(?:ru|com|org|net|io|su|info|by|kz|ua|me|tv|site|online|рф)(?:\/[^\s]*)?)/gi;
  let last = 0;
  let match;
  while ((match = pattern.exec(value)) !== null) {
    const before = match.index > 0 ? value[match.index - 1] : '';
    if (before && /[\wа-я@]/i.test(before)) continue; // часть слова или e-mail
    if (match.index > last) parent.append(document.createTextNode(value.slice(last, match.index)));
    let url = match[0];
    let tail = '';
    const trimmed = url.replace(/[.,;:!?)\]]+$/, '');
    if (trimmed.length !== url.length) {
      tail = url.slice(trimmed.length);
      url = trimmed;
    }
    const link = el('a', null, url);
    link.href = /^https?:/i.test(url) ? url : `https://${url}`;
    link.target = '_blank';
    link.rel = 'noopener';
    parent.append(link, document.createTextNode(tail));
    last = match.index + match[0].length;
  }
  if (last < value.length) parent.append(document.createTextNode(value.slice(last)));
}

async function maybeShowNotice() {
  // не перекрываем другое окно (например, рассказ о разделе «Тренеры»)
  if (document.querySelector('.modal')) {
    maybeShowNotice.retries = (maybeShowNotice.retries || 0) + 1;
    if (maybeShowNotice.retries < 8) setTimeout(maybeShowNotice, 1500);
    return;
  }
  maybeShowNotice.retries = 0;
  try {
    const response = await fetch(`notice.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return;
    const notice = await response.json();
    if (!notice || !notice.active || !notice.title) return;
    const now = new Date().toISOString().slice(0, 10);
    if (notice.from && now < notice.from) return;
    if (notice.to && now > notice.to) return;
    const seenKey = notice.id || notice.title;
    if (localStorage.getItem('vp.noticeSeen') === seenKey) return;

    const overlay = el('div', 'modal');
    const sheet = el('div', 'sheet');
    const head = el('div', 'row pad');
    head.append(el('div', 'grow strong', notice.title));
    const close = el('button', 'icon-btn');
    close.append(icon('close'));
    head.append(close);
    sheet.append(head);

    const body = el('div', 'coachday');
    body.style.padding = '0 16px 12px';
    for (const line of String(notice.text || '').split('\n')) {
      if (!line.trim()) continue;
      const paragraph = el('p');
      appendNoticeText(paragraph, line.trim());
      body.append(paragraph);
    }
    if (notice.signature) body.append(el('p', 'small muted', notice.signature));
    sheet.append(body);

    const dismiss = () => {
      localStorage.setItem('vp.noticeSeen', seenKey);
      overlay.remove();
    };
    const ok = el('button', 'btn', 'Понятно');
    ok.style.margin = '0 16px 16px';
    ok.addEventListener('click', dismiss);
    sheet.append(ok);

    close.addEventListener('click', dismiss);
    overlay.addEventListener('click', event => { if (event.target === overlay) dismiss(); });
    overlay.append(sheet);
    document.body.append(overlay);
  } catch (error) {
    // объявления нет или сеть недоступна — молча пропускаем
  }
}



function screenHelp() {
  const wrap = document.createDocumentFragment();
  const sections = [
    ['С чего начать',
      'На главной — ближайшие игры и игры избранных команд. Переключатель «Ближайшие / Прошедшие» ' +
      'меняет список. Нажмите на карточку игры, чтобы увидеть счёт, зал и судей.'],
    ['Избранное',
      'Звёздочка на карточке команды или игрока добавляет её в избранное. Избранные команды и игроки ' +
      'появляются на главной, их игры попадают в отдельный список и в напоминания.'],
    ['Календарь и дивизионы',
      'Календарь показывает все игры по дням или месяцем. Фильтр сверху оставляет только нужный дивизион. ' +
      'В разделе «Дивизионы» — таблица, игры и составы команд.'],
    ['Тренеры',
      'На главной между «Соревнованиями» и «Залами» есть раздел «Тренеры» — список тренеров с фото, ' +
      'командами и дивизионами. Есть поиск по фамилии; тренер, работающий в нескольких командах, ' +
      'показан одной строкой.'],
    ['Если игрока нет в составе',
      'На карточке команды нажмите «Добавить игрока» и найдите его по фамилии — он появится в составе. ' +
      'Правка хранится только на этом устройстве. Когда федерация внесёт игрока официально, ' +
      'привязка снимется автоматически.'],
    ['Если данные неверные',
      'На карточке игрока есть «Это разные люди» и «Связать с игроком» — если федерация записала одного ' +
      'человека дважды или объединила разных. В поиске по фамилии один человек показывается одной ' +
      'строкой, даже если заявлен за несколько команд. Правки и привязки к командам хранятся только ' +
      'на этом устройстве. Сбросить их можно в настройках, раздел «Ручная группировка».'],
    ['Данные и обновление',
      'Расписание обновляется автоматически с сайта федерации и из таблицы назначений. Если интернета нет, ' +
      'показывается последняя сохранённая версия. Дата данных и источник видны в настройках.'],
    ['Установка на телефон',
      'Android: откройте сайт в Chrome и выберите «Установить приложение» или «Добавить на главный экран». ' +
      'iPhone: откройте сайт в Safari, нажмите «Поделиться» → «На экран Домой».'],
  ];
  for (const [title, text] of sections) {
    wrap.append(el('h2', 'section', title));
    const card = el('div', 'card');
    card.append(el('div', null, text));
    wrap.append(card);
  }
  return wrap;
}

function screenSettings() {
  const wrap = document.createDocumentFragment();

  wrap.append(el('h2', 'section', 'О проекте'));
  const about = el('div', 'card about');
  about.append(el('div', 'strong', 'Нравится приложение?'));
  about.append(el('p', null, 'Помоги развитию — поддержи проект.'));
  const donate = el('a', 'btn btn-accent donate', 'Поддержать проект');
  donate.href = 'https://spasibomir.ru/pay/35620';
  donate.target = '_blank';
  donate.rel = 'noopener';
  about.append(donate);
  about.append(el('p', null, 'VolleyPiter — некоммерческий проект, сделанный в помощь болельщикам и тренерам.'));
  const sources = el('p', null, 'Приложение не является официальным продуктом федерации. Данные собраны из открытых источников: ');
  const siteLink = el('a', 'contact', 'pitervolley.ru');
  siteLink.href = 'https://pitervolley.ru';
  siteLink.target = '_blank';
  siteLink.rel = 'noopener';
  const sheetLink = el('a', 'contact', 'таблицы расписания');
  sheetLink.href = 'https://docs.google.com/spreadsheets/d/1qVhAPMFcWAFylnoy2529uQzTXeBs6lOvfvpWbH2x6u4/edit';
  sheetLink.target = '_blank';
  sheetLink.rel = 'noopener';
  sources.append(siteLink, document.createTextNode(' и '), sheetLink, document.createTextNode('.'));
  about.append(sources);
  about.append(el('p', null, 'Для удаления контента напишите:'));
  const mail = el('a', 'contact', 'evsujkov@yandex.ru');
  mail.href = 'mailto:evsujkov@yandex.ru';
  about.append(mail);
  wrap.append(about);

  wrap.append(el('h2', 'section', 'Данные'));
  const dataGroup = el('div', 'group');
  const freshness = el('div', 'row pad');
  const freshnessText = el('div', 'grow');
  freshnessText.append(el('div', 'strong', 'Данные на'));
  freshnessText.append(el('div', 'small muted', dataFreshnessText()));
  freshness.append(freshnessText);
  dataGroup.append(freshness);

  const checked = el('div', 'row pad');
  const checkedRow = el('div', 'grow');
  checkedRow.append(el('div', 'strong', 'Последняя проверка'));
  checkedRow.append(el('div', 'small muted', checkedText()));
  checked.append(checkedRow);
  const refresh = el('button', 'btn btn-accent', 'Обновить');
  refresh.addEventListener('click', () => refreshAll(refresh));
  checked.append(refresh);
  dataGroup.append(checked);

  const source = el('div', 'row pad');
  const sourceText = el('div', 'grow');
  sourceText.append(el('div', 'strong', 'Источник'));
  sourceText.append(el('div', 'small muted', sourceLabel()));
  source.append(sourceText);
  dataGroup.append(source);

  const counts = el('div', 'row pad');
  const countsText = el('div', 'grow');
  countsText.append(el('div', 'strong', 'В базе'));
  countsText.append(el('div', 'small muted', `${divisionsWord(S.data.divisions.length)} · ${teamsWord(S.data.teams.length)} · ${playersWord(S.persons.size)}`));
  counts.append(countsText);
  dataGroup.append(counts);
  wrap.append(dataGroup);

  wrap.append(el('h2', 'section', 'Избранное'));
  const favGroup = el('div', 'group');
  const favRow = el('div', 'row pad');
  const favText = el('div', 'grow');
  favText.append(el('div', 'strong', 'Мои команды и игроки'));
  favText.append(el('div', 'small muted', `${teamsWord(S.favTeams.size)}, ${playersWord(S.favPersons.size)}, судей: ${S.favReferees.size}`));
  favRow.append(favText);
  favGroup.append(favRow);

  if (S.favTeams.size || S.favPersons.size || S.favReferees.size) {
    const resetRow = el('div', 'row pad');
    const reset = el('button', 'btn btn-ghost', 'Сбросить избранное');
    reset.addEventListener('click', () => {
      S.favTeams.clear();
      S.favPersons.clear();
      S.favReferees.clear();
      saveFavorites();
      render();
    });
    resetRow.append(reset);
    favGroup.append(resetRow);
  }
  wrap.append(favGroup);

  wrap.append(el('h2', 'section', 'Настройки экрана'));
  const screenGroup = el('div', 'group');
  const screenRow = el('div', 'row pad');
  const screenText = el('div', 'grow');
  screenText.append(el('div', 'strong', 'Фильтры и вид календаря'));
  screenText.append(el('div', 'small muted', 'Сохраняются на этом устройстве: выбранный пол, год, список или месяц.'));
  screenRow.append(screenText);
  screenGroup.append(screenRow);
  const resetRow = el('div', 'row pad');
  const resetFilters = el('button', 'btn btn-ghost', 'Сбросить фильтры');
  resetFilters.addEventListener('click', () => resetUi());
  resetRow.append(resetFilters);
  screenGroup.append(resetRow);
  wrap.append(screenGroup);

  wrap.append(el('h2', 'section', 'Напоминания'));
  const notes = el('div', 'card');
  notes.append(el('div', 'small muted', 'В веб-версии напоминаний нет: браузер не умеет будить приложение по расписанию так же надёжно, как Android. В приложении для Android напоминание приходит в 18:00 за день до игры.'));
  wrap.append(notes);

  wrap.append(el('h2', 'section', 'Установка на iPhone'));
  const install = el('div', 'card');
  install.append(el('div', 'small muted', 'Safari → «Поделиться» → «На экран Домой». Появится иконка, приложение откроется без адресной строки и будет работать офлайн.'));
  wrap.append(install);

  wrap.append(el('h2', 'section', 'Справка'));
  const helpCard = el('div', 'card');
  helpCard.append(el('div', 'strong', 'Как пользоваться'));
  helpCard.append(el('div', 'small muted', 'Избранное, календарь, правки игроков, напоминания — коротко'));
  const helpBtn = el('a', 'btn btn-ghost', 'Открыть инструкцию');
  helpBtn.href = '#/help';
  helpBtn.style.marginTop = '10px';
  helpBtn.style.display = 'inline-flex';
  helpCard.append(helpBtn);
  wrap.append(helpCard);

  wrap.append(el('h2', 'section', 'Ручная группировка игроков'));
  const grouping = el('div', 'card');
  grouping.append(el('div', 'small muted', 'Правки на карточке игрока: «Это разные люди» и «Связать с игроком». Сейчас правок: ' +
    `${S.splits.size} ${plural(S.splits.size, 'разделение', 'разделения', 'разделений')}, ` +
    `${S.merges.size} ${plural(S.merges.size, 'объединение', 'объединения', 'объединений')}, ` +
    `привязок к командам: ${[...S.teamLinks.values()].reduce((n, ids) => n + ids.size, 0)}.`));
  if (S.splits.size || S.merges.size || S.teamLinks.size) {
    const reset = el('button', 'btn btn-ghost', 'Сбросить все правки');
    reset.style.marginTop = '10px';
    reset.addEventListener('click', () => resetOverrides());
    grouping.append(reset);
  }
  wrap.append(grouping);


  return wrap;
}

function shortMoment(source) {
  if (!source) return null;
  const date = new Date(source);
  if (Number.isNaN(date.getTime())) return null;
  const pad = value => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)} в ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function shortAge(source) {
  if (!source) return '';
  const date = new Date(source);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} дн назад`;
}

function shortChecked() {
  const source = localStorage.getItem('vp.lastSync');
  const date = source ? new Date(source) : null;
  if (!date || Number.isNaN(date.getTime())) return 'не проверяли';
  return `проверено в ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formatMoment(source) {
  if (!source) return null;
  const date = new Date(source);
  if (Number.isNaN(date.getTime())) return null;
  const pad = value => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} в ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function relativeAge(source) {
  if (!source) return '';
  const date = new Date(source);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;
  const days = Math.floor(hours / 24);
  return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
}

function dataFreshnessText() {
  const stamp = formatMoment(S.data.generatedAt);
  if (!stamp) return 'данные ещё не загружены';
  return `${stamp} · ${relativeAge(S.data.generatedAt)}`;
}

function checkedText() {
  const stamp = formatMoment(localStorage.getItem('vp.lastSync'));
  return stamp ? `проверено ${stamp}` : 'ещё не проверяли';
}

function generatedText() {
  const stored = localStorage.getItem('vp.lastSync');
  const source = stored || S.data.generatedAt;
  if (!source) return 'ещё не обновляли';
  const d = new Date(source);
  if (Number.isNaN(d.getTime())) return 'ещё не обновляли';
  const pad = value => String(value).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} в ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sourceLabel() {
  const sources = S.data.sources;
  if (sources) {
    if (sources.site && sources.sheet) return 'pitervolley.ru + volleyreferee.spb.ru';
    if (sources.site) return 'только pitervolley.ru — расписание недоступно';
    if (sources.sheet) return 'только volleyreferee.spb.ru — сайт недоступен';
    return 'источники недоступны';
  }
  return sheetUsed() ? 'pitervolley.ru + volleyreferee.spb.ru' : 'pitervolley.ru';
}

function sheetUsed() {
  if (S.data.counts && S.data.counts.datesFromSheet > 0) return true;
  return S.data.games.some(game => game.dateSource === 'sheet');
}

/* ------------------------------------------------------------------ router */

const TITLES = {
  home: ['VolleyPiter', 'Волейбол СПб'],
  divisions: ['Дивизионы', 'Первенство и Чемпионат'],
  calendar: ['Календарь', 'Расписание игр'],
  venues: ['Залы', 'Адреса игр'],
  search: ['Поиск', 'Команды, игроки, дивизионы'],
  settings: ['Настройки', 'VolleyPiter'],
};

function setHeader(title, subtitle, showBack) {
  $('#title').textContent = title;
  $('#subtitle').textContent = subtitle || '';
  $('#backBtn').hidden = !showBack;
}

function render() {
  if (!S.data) return;
  const hash = location.hash || '#/home';
  const changing = lastHash !== null && lastHash !== hash;
  const currentScroll = window.scrollY;
  if (changing) routeScroll[lastHash] = currentScroll;
  const raw = hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  const route = parts[0] || 'home';
  let content;
  let title = TITLES[route] ? TITLES[route][0] : 'VolleyPiter';
  let subtitle = TITLES[route] ? TITLES[route][1] : '';
  let back = false;

  if (route === 'home') {
    content = screenHome();
  } else if (route === 'divisions') {
    content = screenDivisions();
    subtitle = `Сезон ${S.data.season}`;
  } else if (route === 'division') {
    const division = S.divisions.get(parts[1]);
    content = screenDivision(parts[1], parts[2]);
    if (division) { title = division.competition; subtitle = divisionSubtitle(division); }
    back = true;
  } else if (route === 'help') {
    content = screenHelp();
    title = 'Как пользоваться';
    subtitle = 'Короткая инструкция';
    back = true;
  } else if (route === 'team') {
    const team = S.teams.get(parts[1]);
    content = screenTeam(parts[1]);
    if (team) {
      title = team.name;
      const division = S.divisions.get(team.divisionId);
      subtitle = division ? `${division.competition} · ${divisionSubtitle(division)}` : '';
    }
    back = true;
  } else if (route === 'player') {
    const key = decodeURIComponent(parts[1] || '');
    const playerId = parts[2] ? decodeURIComponent(parts[2]) : null;
    const person = S.persons.get(key);
    content = screenPlayer(key, playerId);
    if (person) title = person.name;
    back = true;
  } else if (route === 'game') {
    const game = S.data.games.find(g => String(g.id) === String(parts[2]));
    content = screenGame(parts[1], parts[2]);
    if (game) {
      title = `${game.home} — ${game.away}`;
      const division = S.divisions.get(game.divisionId);
      if (division) subtitle = `${division.competition} · ${divisionSubtitle(division)}`;
    }
    back = true;
  } else if (route === 'calendar') {
    if (parts[1] === 'month') S.calMode = 'month';
    if (parts[1] === 'list') S.calMode = 'list';
    content = screenCalendar();
  } else if (route === 'coaches') {
    content = screenCoaches();
    title = 'Тренеры';
    subtitle = 'Тренеры команд';
    back = true;
  } else if (route === 'coach') {
    content = screenCoach(parts[1]);
    const coachKey = decodeURIComponent(parts[1] || '');
    const coachEntry = coachesList().find(item => coachNameKey(item.coach.name) === coachKey);
    if (coachEntry) { title = coachEntry.coach.name; subtitle = 'Тренер'; }
    back = true;
  } else if (route === 'referees') {
    content = screenReferees();
    title = 'Судьи';
    subtitle = 'Судьи и их игры';
    back = true;
  } else if (route === 'referee') {
    const refereeKeyValue = decodeURIComponent(parts[1] || '');
    content = screenReferee(refereeKeyValue);
    const refereeEntry = refereesList().find(item => item.key === refereeKeyValue);
    if (refereeEntry) { title = refereeEntry.name; subtitle = 'Судья'; }
    back = true;
  } else if (route === 'venues') {
    content = screenVenues();
    back = true;
  } else if (route === 'venue') {
    const venue = decodeURIComponent(parts[1] || '');
    content = screenVenue(venue);
    title = venue;
    back = true;
  } else if (route === 'search') {
    const query = decodeURIComponent(parts[1] || '');
    content = screenSearch(query);
    title = 'Поиск';
    subtitle = 'Команды, игроки, дивизионы';
    back = true;
  } else if (route === 'settings') {
    content = screenSettings();
    back = true;
  } else {
    content = el('div', 'empty', 'Страница не найдена');
  }

  setHeader(title, subtitle, back);
  const topbar = document.querySelector('.topbar');
  if (topbar) document.documentElement.style.setProperty('--topbar-h', topbar.offsetHeight + 'px');
  app.replaceChildren(content);
  if (scrollAnchor) {
    restoreScroll();
  } else if (changing) {
    const saved = routeScroll[hash];
    window.scrollTo(0, saved == null ? 0 : saved);
  } else {
    // чипы и фильтры на том же экране — это не переход, позицию не трогаем
    window.scrollTo(0, currentScroll);
  }
  lastHash = hash;
  document.querySelectorAll('#tabbar a').forEach(a => {
    a.classList.toggle('on', a.dataset.tab === route);
  });
  saveUi();
}

$('#backBtn').addEventListener('click', () => { history.length > 1 ? history.back() : location.hash = '#/home'; });
$('#searchBtn').addEventListener('click', () => { location.hash = '#/search/'; render(); });
$('#settingsBtn').addEventListener('click', () => { location.hash = '#/settings'; render(); });

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('hashchange', render);
restoreUi();
if (readCachedData()) render();
loadData(true);
// старые окна больше не показываем — убираем их отметки
try {
  localStorage.removeItem('vp.coachesIntro');
  localStorage.removeItem('vp.coachDay.v2');
} catch (error) {}
setTimeout(maybeShowNotice, 1500);

// возврат в приложение: если данные старше 10 минут — обновляем
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const stamp = localStorage.getItem('vp.lastSync');
  const last = stamp ? new Date(stamp).getTime() : 0;
  if (!last || Date.now() - last > 10 * 60 * 1000) loadData(true);
});

if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      await registration.update();
      if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    } catch (error) {
      // без service worker приложение всё равно работает
    }
  });
}
