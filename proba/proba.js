/* =========================================================================
   Mieszkania — wersja próbna: jedna oferta naraz, trzy decyzje.

   Czego ta wersja NIE robi: nie łączy się z Firebase, niczego nie zapisuje
   we wspólnej bazie i nie zmienia zapisu głównej strony. Obecne zaznaczenia
   (klucz mieszkania.v2 w pamięci przeglądarki) tylko ODCZYTUJE, raz, żeby
   pokazać, jak wyglądałoby przeniesienie. Własny zapis próby: mieszkania.proba.v1.
   ========================================================================= */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Tworzy element; teksty zawsze przez textContent. */
function h(tag, attrs = {}, ...dzieci) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const d of dzieci.flat()) {
    if (d === null || d === undefined || d === false) continue;
    e.append(d instanceof Node ? d : document.createTextNode(String(d)));
  }
  return e;
}

/* ---------- słownik ---------- */
const OCENY = {
  spadek:  { nazwa: 'Spadek ceny', ikona: '🔻' },
  okazja:  { nazwa: 'Okazja',      ikona: '🟢' },
  ciekawa: { nazwa: 'Ciekawa',     ikona: '⭐' },
  srednia: { nazwa: 'Średnia',     ikona: '⚪' },
  droga:   { nazwa: 'Droga',       ikona: '❌' },
};
const RANGA = Object.fromEntries(Object.keys(OCENY).map((k, i) => [k, i]));
const ETAPY = {
  '':         'Ciekawa, jeszcze nic nie robimy',
  zadzwonic:  '📞 Zadzwonić',
  umowione:   '📅 Umówione',
  obejrzane:  '👀 Obejrzane na żywo',
};
const PROG_POWROTU = 0.01;      // odrzucona wraca po spadku ceny o ≥ 1%
const PROG_ZMIANY = 0.005;      // poniżej 0,5% to zaokrąglenia
const OKNO = 'm2-oferta';       // nazwa drugiego okna z ofertą
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

const fmtCena = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 });
const fmtLiczba = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
const fmtMetraz = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
const fmtProcent = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });

function odmiana(n, poj, kilka, wiele) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a === 1) return poj;
  if (b >= 2 && b <= 4 && (a < 12 || a > 14)) return kilka;
  return wiele;
}

function bezpiecznyUrl(url) {
  if (typeof url !== 'string' || !url) return null;
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
}

/* =========================================================================
   ZAPIS PRÓBY
   ========================================================================= */
const KLUCZ = 'mieszkania.proba.v1';
const KLUCZ_GLOWNA = 'mieszkania.v2';   // tylko do odczytu

const pusty = () => ({
  wersja: 1,
  decyzje: {},      // id -> { d: 'ciekawa'|'odrzucona', ts, cena, etap, kopia, uwaga }
  notatki: {},      // id -> tekst
  odlozone: {},     // id -> ts (oferta odłożona „na później” idzie na koniec kolejki)
  biezaca: null,    // id oferty, o której właśnie decydujesz
  auto: true,
  banerOk: false,
  zakladka: 'przejrzenie',
  filtry: {
    oceny: ['spadek', 'okazja', 'ciekawa', 'srednia'], dzielnice: [], miasta: [], zmiany: [],
    cenaMax: null, metrazMin: null, pokoje: [], bezParteru: false, zParkingiem: false, sort: 'domyslna',
  },
  etapCiekawe: 'wszystkie',
  migracja: null,   // raport z przeniesienia zaznaczeń z głównej strony
});

function wczytaj() {
  const p = pusty();
  try {
    const z = JSON.parse(localStorage.getItem(KLUCZ) || 'null');
    if (z && typeof z === 'object') {
      Object.assign(p, z);
      p.filtry = { ...pusty().filtry, ...(z.filtry || {}) };
    }
  } catch { /* uszkodzony zapis — zaczynamy od zera */ }
  return p;
}
const pamiec = wczytaj();
function zapisz() {
  try { localStorage.setItem(KLUCZ, JSON.stringify(pamiec)); } catch { /* tryb prywatny */ }
}

/* =========================================================================
   DANE
   ========================================================================= */
const stan = { oferty: [], poprzednie: new Map(), data: null, staniale: new Map(), nowe: new Set(), mapaId: new Map() };

async function pobierz(sciezka) {
  const odp = await fetch(`${sciezka}?t=${Date.now()}`, { cache: 'no-store' });
  if (!odp.ok) throw new Error(`${sciezka}: ${odp.status}`);
  return odp.json();
}

function normalizuj(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const tekst = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const liczba = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const calk = (v, min) => (Number.isInteger(v) && v >= min ? v : null);
  const id = tekst(raw.id);
  if (!id || !OCENY[raw.ocena]) return null;
  return {
    id, ocena: raw.ocena, nowa: raw.nowa === true,
    miasto: tekst(raw.miasto), dzielnica: tekst(raw.dzielnica),
    metraz: liczba(raw.metraz), pokoje: liczba(raw.pokoje), cena: liczba(raw.cena),
    cena_poprzednia: liczba(raw.cena_poprzednia), cena_m2: liczba(raw.cena_m2), odchylenie: liczba(raw.odchylenie),
    opis: tekst(raw.opis),
    uwagi: Array.isArray(raw.uwagi) ? raw.uwagi.map(tekst).filter(Boolean) : [],
    url: bezpiecznyUrl(raw.url),
    poprzednie_id: Array.isArray(raw.poprzednie_id) ? [...new Set(raw.poprzednie_id.map(tekst).filter((x) => x && x !== id))] : [],
    pierwszy_raz: DATA_RE.test(raw.pierwszy_raz || '') ? raw.pierwszy_raz : null,
    pietro: calk(raw.pietro, 0), poziomy: calk(raw.poziomy, 1), parking: tekst(raw.parking),
    inne: Array.isArray(raw.inne_ogloszenia)
      ? raw.inne_ogloszenia.map((x) => (x && typeof x === 'object'
        ? { url: bezpiecznyUrl(x.url), cena: liczba(x.cena), zrodlo: tekst(x.zrodlo) } : null)).filter((x) => x && x.url)
      : [],
  };
}

const KOPIA_POLA = ['id', 'ocena', 'nowa', 'miasto', 'dzielnica', 'metraz', 'pokoje', 'cena', 'cena_poprzednia',
  'cena_m2', 'odchylenie', 'opis', 'uwagi', 'url', 'poprzednie_id', 'pierwszy_raz', 'pietro', 'poziomy', 'parking', 'inne'];
function kopia(o) { const k = {}; for (const p of KOPIA_POLA) k[p] = o[p]; return k; }

async function wczytajDane() {
  const indeks = await pobierz('../data/index.json');
  const dni = (Array.isArray(indeks) ? indeks : []).filter((d) => DATA_RE.test(d));
  if (!dni.length) throw new Error('Lista dni jest pusta');
  const dzien = await pobierz(`../data/${dni[0]}.json`);
  stan.data = dni[0];
  stan.oferty = (dzien.oferty || []).map(normalizuj).filter(Boolean);
  let prev = [];
  if (dni[1]) {
    try { prev = ((await pobierz(`../data/${dni[1]}.json`)).oferty || []).map(normalizuj).filter(Boolean); } catch { /* bez porównania */ }
  }
  const poprzednie = new Map(prev.map((o) => [o.id, o]));
  const granica = dni[1] || dni[0];
  for (const o of stan.oferty) {
    stan.mapaId.set(o.id, o);
    if (o.nowa || (o.pierwszy_raz && o.pierwszy_raz >= granica)) stan.nowe.add(o.id);
    const stara = poprzednie.get(o.id) || o.poprzednie_id.map((x) => poprzednie.get(x)).find(Boolean) || null;
    const kand = [o.cena_poprzednia];
    if (stara) kand.push(stara.cena, stara.cena_poprzednia);
    const wyzsze = kand.filter((c) => typeof c === 'number' && o.cena !== null && (c - o.cena) / c >= PROG_ZMIANY);
    if (wyzsze.length) stan.staniale.set(o.id, Math.max(...wyzsze));
    else if (o.ocena === 'spadek') stan.staniale.set(o.id, null);
  }
}

/* =========================================================================
   DECYZJE
   ========================================================================= */
/** Wpis decyzji dla oferty — także pod starym numerem ogłoszenia. */
function wpis(o) {
  if (pamiec.decyzje[o.id]) return pamiec.decyzje[o.id];
  for (const x of o.poprzednie_id) if (pamiec.decyzje[x]) return pamiec.decyzje[x];
  return null;
}
function kluczWpisu(o) {
  if (pamiec.decyzje[o.id]) return o.id;
  return o.poprzednie_id.find((x) => pamiec.decyzje[x]) || o.id;
}

/** Odrzucona oferta, która od odrzucenia staniała o co najmniej 1% — wraca do przejrzenia. */
function wrocilaPoSpadku(o, w = wpis(o)) {
  return Boolean(w && w.d === 'odrzucona' && typeof w.cena === 'number' && typeof o.cena === 'number'
    && o.cena <= w.cena * (1 - PROG_POWROTU));
}
function stanOferty(o) {
  const w = wpis(o);
  if (!w) return 'przejrzenie';
  if (w.d === 'ciekawa') return 'ciekawe';
  return wrocilaPoSpadku(o, w) ? 'przejrzenie' : 'odrzucone';
}

function zdecyduj(o, d) {
  const k = kluczWpisu(o);
  const stary = pamiec.decyzje[k] ? { ...pamiec.decyzje[k] } : null;
  const staraBiezaca = pamiec.biezaca;
  const staraOdlozona = pamiec.odlozone[o.id];
  pamiec.decyzje[o.id] = {
    d, ts: Date.now(), cena: o.cena,
    etap: d === 'ciekawa' && stary && stary.d === 'ciekawa' ? stary.etap || '' : '',
    kopia: kopia(o),
  };
  if (k !== o.id) delete pamiec.decyzje[k];
  delete pamiec.odlozone[o.id];
  return () => {   // cofnięcie
    delete pamiec.decyzje[o.id];
    if (stary) pamiec.decyzje[k] = stary;
    if (staraOdlozona) pamiec.odlozone[o.id] = staraOdlozona;
    pamiec.biezaca = staraBiezaca;
  };
}

/* ---------- oferty do pokazania ---------- */
function wszystkieOferty() {
  // oferty z dzisiejszego pliku + te z decyzją, których już nie ma w pliku (z kopii)
  const lista = [...stan.oferty];
  const znane = new Set(stan.oferty.flatMap((o) => [o.id, ...o.poprzednie_id]));
  for (const [id, w] of Object.entries(pamiec.decyzje)) {
    if (znane.has(id) || !w.kopia) continue;
    const o = normalizuj(w.kopia);
    if (o) { o.wygasla = true; lista.push(o); }
  }
  return lista;
}

const dzielnicaKlucz = (o) => `${o.miasto || ''}|${o.dzielnica || ''}`;

/** Czy oferta pasuje do filtrów. `pomin` wyłącza wybrane grupy (do liczenia liczb na chipach). */
function pasujeFiltrom(o, pomin = []) {
  const f = pamiec.filtry;
  const zmiany = f.zmiany.length > 0 && !pomin.includes('zmiany');
  if (!zmiany && !f.oceny.includes(o.ocena)) return false;   // Nowe / Staniały pokazują wszystkie oceny
  if (f.miasta.length && !f.miasta.includes(o.miasto)) return false;
  if (f.dzielnice.length && !f.dzielnice.includes(dzielnicaKlucz(o))) return false;
  if (f.cenaMax !== null && o.cena !== null && o.cena > f.cenaMax) return false;
  if (f.metrazMin !== null && o.metraz !== null && o.metraz < f.metrazMin) return false;
  if (f.pokoje.length && !(o.pokoje !== null && f.pokoje.some((p) => (p === 5 ? o.pokoje >= 5 : o.pokoje === p)))) return false;
  if (f.bezParteru || f.zParkingiem) {
    const u = ukladLokalu(o);
    if (f.bezParteru && u.pietro === 0) return false;
    if (f.zParkingiem && u.parking === null) return false;
  }
  if (zmiany) {
    const nowa = stan.nowe.has(o.id), tanieje = stan.staniale.has(o.id);
    if (!((f.zmiany.includes('nowe') && nowa) || (f.zmiany.includes('stanialy') && tanieje))) return false;
  }
  return true;
}

function nullNaKoniec(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}
function porownaj(a, b) {
  const sort = pamiec.filtry.sort;
  const odl = (pamiec.odlozone[a.id] || 0) - (pamiec.odlozone[b.id] || 0);
  const oA = Boolean(pamiec.odlozone[a.id]), oB = Boolean(pamiec.odlozone[b.id]);
  if (oA !== oB) return oA ? 1 : -1;            // odłożone zawsze na końcu
  if (oA && oB && odl) return odl;
  if (sort === 'cena-rosnaco') return nullNaKoniec(a.cena, b.cena);
  if (sort === 'm2-rosnaco') return nullNaKoniec(a.cena_m2, b.cena_m2);
  if (sort === 'metraz-malejaco') return a.metraz === null || b.metraz === null ? nullNaKoniec(a.metraz, b.metraz) : b.metraz - a.metraz;
  const grupa = (o) => (stan.staniale.has(o.id) ? 0 : stan.nowe.has(o.id) ? 1 : 2);
  return grupa(a) - grupa(b) || RANGA[a.ocena] - RANGA[b.ocena] || nullNaKoniec(a.odchylenie, b.odchylenie);
}

function kolejka() {
  return stan.oferty.filter((o) => stanOferty(o) === 'przejrzenie' && pasujeFiltrom(o)).sort(porownaj);
}
function wszystkieDoPrzejrzenia() { return stan.oferty.filter((o) => stanOferty(o) === 'przejrzenie'); }
function ciekawe() { return wszystkieOferty().filter((o) => stanOferty(o) === 'ciekawe'); }
function odrzucone() { return wszystkieOferty().filter((o) => stanOferty(o) === 'odrzucone'); }

/* =========================================================================
   OTWIERANIE OFERTY W DRUGIM OKNIE
   Nazwane okno: gdy portal pozwala, ta sama karta dostaje kolejną ofertę.
   Otodom i Adresowo wysyłają nagłówek Cross-Origin-Opener-Policy, który zrywa
   to powiązanie — wtedy przeglądarka otwiera nową kartę, ale strona i tak
   pamięta, o której ofercie decydujesz.
   ========================================================================= */
function otworz(o) {
  if (!o || !o.url) return false;
  const w = window.open(o.url, OKNO);
  if (!w) { pokazToast('Przeglądarka zablokowała okno. Kliknij „Otwórz ofertę”.'); return false; }
  return true;
}

/* =========================================================================
   RYSOWANIE
   ========================================================================= */
const widok = $('#view');

function miejsce(o) { return [o.miasto, o.dzielnica].filter(Boolean).join(' · ') || 'Bez lokalizacji'; }

const SLOWA_PIETRA = { pierwsze: 1, drugie: 2, trzecie: 3, czwarte: 4, piąte: 5, piate: 5, szóste: 6, szoste: 6 };
function ukladLokalu(o) {
  let { pietro, poziomy, parking } = o;
  const zuzyte = new Set();
  o.uwagi.forEach((u, i) => {
    if (u.length > 28) return;
    const t = u.toLowerCase();
    if (/^(wysoki\s+)?parter$/.test(t)) { if (pietro === null) pietro = 0; zuzyte.add(i); return; }
    const c = t.match(/^(\d+)\.?\s*pi[ęe]tro$/);
    if (c) { if (pietro === null) pietro = Number(c[1]); zuzyte.add(i); return; }
    const s = t.match(/^(pierwsze|drugie|trzecie|czwarte|piąte|piate|szóste|szoste)\s+pi[ęe]tro$/);
    if (s) { if (pietro === null) pietro = SLOWA_PIETRA[s[1]]; zuzyte.add(i); return; }
    const p = t.match(/^(\d+)\s*poziom/);
    if (p) { if (poziomy === null) poziomy = Number(p[1]); zuzyte.add(i); return; }
    if (/^(wiele poziomów|dwupoziomowe|wielopoziomowe)$/.test(t)) { if (poziomy === null) poziomy = 2; zuzyte.add(i); return; }
    if (/^(garaż|garaz|miejsce postojowe|garaż\/postojowe|🅿️?)/.test(t)) { if (parking === null) parking = u.replace(/^🅿️?\s*/, '') || 'jest'; zuzyte.add(i); }
  });
  return { pietro, poziomy, parking, zuzyte };
}

/** Karta oferty (szczegóły). `tryb`: 'teraz' | 'ciekawa' | 'odrzucona' */
function karta(o, { tryb = 'lista', licznik = null } = {}) {
  const w = wpis(o);
  const przed = stan.staniale.has(o.id) ? stan.staniale.get(o.id) : null;
  const uklad = ukladLokalu(o);
  const niepewna = o.uwagi.some((u) => /mediana\s+niepewna/i.test(u));

  const znaczki = [h('span', { class: `badge badge--${o.ocena}` }, OCENY[o.ocena].ikona, ' ', OCENY[o.ocena].nazwa)];
  if (stan.nowe.has(o.id)) znaczki.push(h('span', { class: 'chip chip--info' }, '✨ Nowa'));
  if (w && wrocilaPoSpadku(o, w)) znaczki.push(h('span', { class: 'chip chip--info' }, '↩ Wraca: cena spadła po odrzuceniu'));
  if (o.wygasla) znaczki.push(h('span', { class: 'chip chip--warn' }, '👋 Nie ma już w zestawieniu'));
  if (w && w.uwaga) znaczki.push(h('span', { class: 'chip chip--warn' }, w.uwaga));

  const cena = [h('span', { class: 'price-now' }, o.cena !== null ? fmtCena.format(o.cena) : 'Cena nieznana')];
  const wczesniej = przed !== null && przed !== undefined ? przed : o.cena_poprzednia;
  if (wczesniej && o.cena !== null && wczesniej > o.cena) {
    cena.push(h('span', { class: 'price-was' }, fmtCena.format(wczesniej)));
    cena.push(h('span', { class: 'price-drop' }, `−${fmtProcent.format(((wczesniej - o.cena) / wczesniej) * 100)}%`));
  }

  const fakty = [];
  if (o.metraz !== null) fakty.push(h('li', {}, h('b', {}, `${fmtMetraz.format(o.metraz)} m²`)));
  if (o.pokoje !== null) fakty.push(h('li', {}, h('b', {}, o.pokoje), ' ', odmiana(o.pokoje, 'pokój', 'pokoje', 'pokoi')));
  if (o.cena_m2 !== null) fakty.push(h('li', {}, h('b', {}, `${fmtLiczba.format(o.cena_m2)} zł`), ' za m²'));

  const uk = [];
  if (uklad.pietro === null) uk.push(h('li', { class: 'chip' }, 'Piętro: brak danych'));
  else if (uklad.pietro === 0) uk.push(h('li', { class: 'chip chip--warn' }, '⚠ Parter'));
  else uk.push(h('li', { class: 'chip' }, `Piętro ${uklad.pietro}`));
  if (uklad.poziomy !== null && uklad.poziomy >= 2) uk.push(h('li', { class: 'chip chip--warn' }, `🪜 ${uklad.poziomy === 2 ? '2 poziomy' : `${uklad.poziomy} poziomów`}`));
  if (uklad.parking !== null) uk.push(h('li', { class: `chip ${/podziemn|gara/i.test(uklad.parking) ? 'chip--good' : ''}` }, `🅿️ ${uklad.parking === 'jest' ? 'parking' : uklad.parking}`));

  let mediana = null;
  if (o.odchylenie !== null) {
    const nizej = o.odchylenie < 0;
    const zrodlo = o.dzielnica ? 'mediany dzielnicy' : 'mediany miasta';
    mediana = h('p', { class: `median ${nizej ? 'median--below' : 'median--above'}` },
      Math.abs(o.odchylenie) < 0.5 ? `W okolicach ${zrodlo}` : [h('b', {}, `${fmtProcent.format(Math.abs(o.odchylenie))}%`), ` ${nizej ? 'poniżej' : 'powyżej'} ${zrodlo}`],
      niepewna ? ' · szacunkowo' : '');
  }

  const uwagi = o.uwagi.filter((u, i) => !uklad.zuzyte.has(i) && !/mediana\s+niepewna/i.test(u));
  const inne = o.inne.length
    ? h('p', { class: 'also' }, 'To samo mieszkanie jest też w: ',
      o.inne.map((x, i) => [i ? ' · ' : '', h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' },
        `${[x.zrodlo || `ogłoszenie ${i + 2}`, x.cena !== null ? fmtCena.format(x.cena) : null].filter(Boolean).join(', ')} ↗`)]))
    : null;

  const el = h('article', { class: `card ${tryb === 'teraz' ? 'card--teraz' : ''}`, 'data-id': o.id },
    licznik ? h('p', { class: 'remaining' }, licznik) : null,
    h('div', { class: 'card__top' }, znaczki),
    h('p', { class: 'card__place' }, miejsce(o)),
    h('div', { class: 'card__price' }, cena),
    h('ul', { class: 'facts' }, fakty),
    h('ul', { class: 'layout' }, uk),
    mediana,
    o.opis ? h('p', { class: 'card__desc' }, o.opis) : null,
    uwagi.length ? h('ul', { class: 'notes' }, uwagi.map((u) => h('li', {}, u))) : null,
    inne,
  );
  return el;
}

/* ---------- zakładka: do przejrzenia ---------- */
function rysujPrzejrzenie() {
  const q = kolejka();
  const wszystkie = wszystkieDoPrzejrzenia().length;
  let biezaca = pamiec.biezaca ? stan.mapaId.get(pamiec.biezaca) : null;
  if (biezaca && stanOferty(biezaca) !== 'przejrzenie') biezaca = null;     // ktoś już zdecydował
  const frag = [];

  if (biezaca) {
    const zostalo = q.length;
    const kartaEl = karta(biezaca, { tryb: 'teraz', licznik: `Teraz decydujesz · w kolejce jeszcze ${zostalo}` });
    frag.push(kartaEl);
    const otwieraj = h('div', { class: 'open-row' },
      h('a', {
        class: 'btn', href: biezaca.url || '#', target: OKNO, rel: biezaca.url ? null : 'nofollow',
        'aria-disabled': biezaca.url ? null : 'true',
        on: { click: (ev) => { ev.preventDefault(); if (!otworz(biezaca)) pokazToast('Brak poprawnego linku do tej oferty.'); } },
      }, 'Otwórz ofertę ↗'),
      h('button', { type: 'button', class: 'ghost', on: { click: () => { pamiec.biezaca = null; zapisz(); rysuj(); } } }, 'Wróć do listy'));
    kartaEl.append(otwieraj);
    const noteka = h('label', { class: 'field' }, h('span', {}, 'Notatka (nieobowiązkowa)'),
      h('input', { class: 'input', type: 'text', maxlength: '140', value: pamiec.notatki[biezaca.id] || '', placeholder: 'np. głośna ulica, dobry rozkład',
        on: { change: (ev) => ustawNotatke(biezaca, ev.target.value) } }));
    kartaEl.append(h('div', { class: 'ctl' }, noteka));
    frag.push(h('div', { class: 'decide', id: 'decide' },
      h('button', { type: 'button', class: 'd-odrzuc', on: { click: () => decyzja('odrzucona') } }, h('span', {}, '✕'), 'Odrzuć', h('kbd', {}, 'O')),
      h('button', { type: 'button', class: 'd-pozniej', on: { click: () => odloz() } }, h('span', {}, '⏭'), 'Później', h('kbd', {}, 'P')),
      h('button', { type: 'button', class: 'd-ciekawa', on: { click: () => decyzja('ciekawa') } }, h('span', {}, '❤'), 'Ciekawa', h('kbd', {}, 'C'))));
  } else if (q.length) {
    frag.push(paskiFiltrow());
    const start = q[0];
    frag.push(h('section', { class: 'card start' },
      h('p', {}, `${q.length} ${odmiana(q.length, 'oferta czeka', 'oferty czekają', 'ofert czeka')} na Twoją decyzję.`,
        wszystkie > q.length ? h('span', { class: 'muted' }, ` Filtry chowają jeszcze ${wszystkie - q.length} (domyślnie oferty „drogie”).`) : null),
      h('button', { type: 'button', class: 'btn btn--wide', on: { click: () => zacznij(start) } }, `▶ Przejrzyj po kolei (${q.length})`),
      h('p', { class: 'muted' }, 'Przejdziesz tylko oferty pasujące do filtrów powyżej. Każda otworzy się w drugim oknie, a tu zobaczysz trzy przyciski. Po kliknięciu od razu pojawi się następna.')));
  } else {
    frag.push(paskiFiltrow());
    frag.push(h('div', { class: 'empty' },
      h('b', {}, wszystkie ? 'Nic nie pasuje do filtrów' : 'Wszystko przejrzane 🎉'),
      wszystkie ? 'Poluzuj filtry, żeby zobaczyć pozostałe oferty.' : 'Nowe oferty pojawią się po kolejnym zestawieniu.',
      wszystkie ? h('button', { type: 'button', class: 'ghost more', on: { click: wyczyscFiltry } }, 'Wyczyść filtry') : null));
  }

  if (biezaca) frag.push(h('h2', { class: 'list-title' }, 'Zawęź kolejkę'), paskiFiltrow());
  if (q.length) {
    frag.push(h('h2', { class: 'list-title' }, biezaca ? 'Kolejka' : 'Cała kolejka'));
    const limit = wiecejLimit;
    const rzedy = q.slice(0, limit).map((o) => h('button', {
      type: 'button', class: `row ${biezaca && biezaca.id === o.id ? 'row--teraz' : ''}`,
      on: { click: () => zacznij(o) },
    },
      h('span', { class: 'row__main' }, `${OCENY[o.ocena].ikona} ${miejsce(o)}`),
      h('span', { class: 'row__go' }, 'Oceń ›'),
      h('span', { class: 'row__sub' }, [
        o.cena !== null ? fmtCena.format(o.cena) : 'cena ?',
        o.metraz !== null ? `${fmtMetraz.format(o.metraz)} m²` : null,
        o.pokoje !== null ? `${o.pokoje} pok.` : null,
        stan.staniale.has(o.id) ? '🔻 staniała' : stan.nowe.has(o.id) ? '✨ nowa' : null,
        pamiec.odlozone[o.id] ? '⏭ odłożona' : null,
      ].filter(Boolean).join(' · '))));
    frag.push(h('div', { class: 'rows' }, rzedy));
    if (q.length > limit) {
      frag.push(h('button', { type: 'button', class: 'ghost more', on: { click: () => { wiecejLimit += 40; rysuj(); } } }, `Pokaż więcej (${q.length - limit})`));
    }
  }
  widok.replaceChildren(...frag);
}
let wiecejLimit = 25;

function zacznij(o) {
  pamiec.biezaca = o.id;
  zapisz();
  otworz(o);             // to jest kliknięcie użytkownika, więc okno się otworzy
  rysuj();
  window.scrollTo({ top: 0 });
}

function nastepna(po) {
  const q = kolejka().filter((o) => o.id !== po.id);
  return q[0] || null;
}

function decyzja(d) {
  const o = stan.mapaId.get(pamiec.biezaca);
  if (!o) return;
  const dalej = nastepna(o);
  const cofnij = zdecyduj(o, d);
  pamiec.biezaca = dalej ? dalej.id : null;
  zapisz();
  rysuj();
  window.scrollTo({ top: 0 });
  pokazToast(d === 'ciekawa' ? `❤ Ciekawa: ${miejsce(o)}` : `✕ Odrzucona: ${miejsce(o)}`, () => { cofnij(); zapisz(); rysuj(); });
  if (dalej && pamiec.auto) otworz(dalej);
}

function odloz() {
  const o = stan.mapaId.get(pamiec.biezaca);
  if (!o) return;
  const dalej = nastepna(o);
  const staraBiezaca = pamiec.biezaca;
  pamiec.odlozone[o.id] = Date.now();
  pamiec.biezaca = dalej ? dalej.id : null;
  zapisz();
  rysuj();
  window.scrollTo({ top: 0 });
  pokazToast(`⏭ Odłożona na koniec: ${miejsce(o)}`, () => { delete pamiec.odlozone[o.id]; pamiec.biezaca = staraBiezaca; zapisz(); rysuj(); });
  if (dalej && pamiec.auto) otworz(dalej);
}

function ustawNotatke(o, tekst) {
  const t = String(tekst || '').trim().slice(0, 140);
  if (t) pamiec.notatki[o.id] = t; else delete pamiec.notatki[o.id];
  zapisz();
}

/* ---------- zakładka: ciekawe ---------- */
function rysujCiekawe() {
  const lista = ciekawe();
  const kolejnosc = { umowione: 0, zadzwonic: 1, '': 2, obejrzane: 3 };
  lista.sort((a, b) => (kolejnosc[wpis(a).etap || ''] - kolejnosc[wpis(b).etap || '']) || (wpis(b).ts - wpis(a).ts));
  if (!lista.length) {
    widok.replaceChildren(h('div', { class: 'empty' }, h('b', {}, 'Jeszcze nic tu nie ma'), 'Oferty oznaczone jako „Ciekawa” pojawią się tutaj. Dopiero tu ustawiasz, czy trzeba dzwonić, umawiać się albo że już oglądaliście.'));
    return;
  }
  const etapOf = (o) => wpis(o).etap || '';
  const liczEtap = (e) => lista.filter((o) => e === 'wszystkie' || etapOf(o) === e).length;
  const wybrany = pamiec.etapCiekawe;
  const pasek = h('div', { class: 'quick', role: 'group', 'aria-label': 'Etap' },
    [['wszystkie', 'Wszystkie'], ['zadzwonic', '📞 Zadzwonić'], ['umowione', '📅 Umówione'], ['obejrzane', '👀 Obejrzane'], ['', 'Bez etapu']]
      .map(([e, t]) => h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(wybrany === e),
        on: { click: () => { pamiec.etapCiekawe = e; zapisz(); rysuj(); } } }, `${t} ${liczEtap(e)}`)));
  const widoczne = lista.filter((o) => wybrany === 'wszystkie' || etapOf(o) === wybrany);
  const karty = widoczne.map((o) => {
    const w = wpis(o);
    const k = karta(o);
    const etap = h('select', { class: 'input', 'aria-label': 'Etap', on: { change: (ev) => { w.etap = ev.target.value; zapisz(); } } },
      Object.entries(ETAPY).map(([v, t]) => h('option', { value: v, selected: (w.etap || '') === v }, t)));
    const note = h('input', { class: 'input', type: 'text', maxlength: '140', value: pamiec.notatki[o.id] || '', placeholder: 'np. zadzwonić po 18',
      on: { change: (ev) => ustawNotatke(o, ev.target.value) } });
    k.append(h('div', { class: 'ctl' },
      h('label', { class: 'field' }, h('span', {}, 'Etap'), etap),
      h('label', { class: 'field' }, h('span', {}, 'Notatka'), note)));
    k.append(h('div', { class: 'card__actions' },
      o.url ? h('a', { class: 'btn', href: o.url, target: OKNO, on: { click: (ev) => { ev.preventDefault(); otworz(o); } } }, 'Otwórz ofertę ↗') : null,
      h('button', { type: 'button', class: 'ghost', on: { click: () => zmien(o, 'przejrzenie') } }, 'Wróć do przejrzenia'),
      h('button', { type: 'button', class: 'ghost', on: { click: () => zmien(o, 'odrzucona') } }, '✕ Odrzuć')));
    return k;
  });
  widok.replaceChildren(pasek, h('p', { class: 'info' }, 'Wspólna lista ciekawych. Etap i notatka są tylko tutaj.'),
    karty.length ? h('div', { class: 'cards' }, karty) : h('div', { class: 'empty' }, 'Nic w tym etapie.'));
}

/* ---------- zakładka: odrzucone ---------- */
function rysujOdrzucone() {
  const lista = odrzucone().sort((a, b) => wpis(b).ts - wpis(a).ts);
  if (!lista.length) {
    widok.replaceChildren(h('div', { class: 'empty' }, h('b', {}, 'Nic nie odrzucono'), 'Odrzucone oferty znikają z listy i z codziennego maila.'));
    return;
  }
  const rzedy = lista.map((o) => {
    const w = wpis(o);
    return h('div', { class: 'row' },
      h('span', { class: 'row__main' }, `${OCENY[o.ocena].ikona} ${miejsce(o)}`),
      h('button', { type: 'button', class: 'ghost row__go', on: { click: () => zmien(o, 'przejrzenie') } }, 'Przywróć'),
      h('span', { class: 'row__sub' }, [
        o.cena !== null ? fmtCena.format(o.cena) : null,
        o.metraz !== null ? `${fmtMetraz.format(o.metraz)} m²` : null,
        typeof w.cena === 'number' && w.cena !== o.cena && o.cena !== null ? `przy odrzuceniu ${fmtCena.format(w.cena)}` : null,
        o.wygasla ? 'nie ma już w zestawieniu' : null,
        w.uwaga || null,
      ].filter(Boolean).join(' · ')));
  });
  widok.replaceChildren(
    h('p', { class: 'info' }, `Odrzucone nie pokazują się na liście ani w mailu. Wracają same, gdy cena spadnie o co najmniej ${Math.round(PROG_POWROTU * 100)}% od odrzucenia.`),
    h('div', { class: 'rows' }, rzedy));
}

/** Zmiana decyzji z zakładek Ciekawe / Odrzucone. */
function zmien(o, cel) {
  const k = kluczWpisu(o);
  const stary = pamiec.decyzje[k] ? { ...pamiec.decyzje[k] } : null;
  if (cel === 'przejrzenie') {
    delete pamiec.decyzje[k];
    pokazToast(`Wróciła do przejrzenia: ${miejsce(o)}`, () => { if (stary) pamiec.decyzje[k] = stary; zapisz(); rysuj(); });
  } else {
    const cofnij = zdecyduj(o, cel);
    pokazToast(`✕ Odrzucona: ${miejsce(o)}`, () => { cofnij(); zapisz(); rysuj(); });
  }
  zapisz();
  rysuj();
}

/* ---------- całość ---------- */
function rysuj() {
  const wybrana = pamiec.zakladka;
  for (const t of $$('.tab')) t.setAttribute('aria-selected', String(t.dataset.tab === wybrana));
  $('#n-przejrzenie').textContent = kolejka().length;
  $('#n-ciekawe').textContent = ciekawe().length;
  $('#n-odrzucone').textContent = odrzucone().length;
  $('#banner').hidden = pamiec.banerOk;
  $('#banner-migracja').textContent = opisMigracji();
  if (wybrana === 'ciekawe') rysujCiekawe();
  else if (wybrana === 'odrzucone') rysujOdrzucone();
  else rysujPrzejrzenie();
}

for (const t of $$('.tab')) {
  t.addEventListener('click', () => { pamiec.zakladka = t.dataset.tab; zapisz(); rysuj(); window.scrollTo({ top: 0 }); });
}
$('#banner-ok').addEventListener('click', () => { pamiec.banerOk = true; zapisz(); rysuj(); });

/* ---------- toast ---------- */
let toastCzas = null, toastAkcja = null;
function pokazToast(tekst, cofnij = null) {
  $('#toast-text').textContent = tekst;
  toastAkcja = cofnij;
  $('#toast-undo').hidden = !cofnij;
  $('#toast').hidden = false;
  clearTimeout(toastCzas);
  toastCzas = setTimeout(() => { $('#toast').hidden = true; toastAkcja = null; }, 7000);
}
$('#toast-undo').addEventListener('click', () => {
  const a = toastAkcja; toastAkcja = null; $('#toast').hidden = true;
  if (a) a();
});

/* ---------- filtry ---------- */
const CENY = [1200000, 1400000, 1500000, 1600000, 1700000, 1800000];
const METRAZE = [78, 80, 85, 90, 100];
const mln = (c) => `${fmtProcent.format(c / 1e6)} mln`;

function liczbaFiltrow() {
  const f = pamiec.filtry, d = pusty().filtry;
  let n = 0;
  if (f.oceny.slice().sort().join() !== d.oceny.slice().sort().join()) n++;
  for (const k of ['dzielnice', 'miasta', 'zmiany', 'pokoje']) if (f[k].length) n++;
  if (f.cenaMax !== null) n++;
  if (f.metrazMin !== null) n++;
  if (f.bezParteru) n++;
  if (f.zParkingiem) n++;
  if (f.sort !== 'domyslna') n++;
  return n;
}
function chip(tekst, aktywny, klik) {
  return h('button', { type: 'button', 'aria-pressed': String(aktywny), on: { click: klik } }, tekst);
}
function przelacz(tab, v) { const i = tab.indexOf(v); if (i >= 0) tab.splice(i, 1); else tab.push(v); }
function zmienFiltr(fn) { fn(pamiec.filtry); wiecejLimit = 25; zapisz(); rysuj(); }

/** Pasek filtrów widoczny zawsze nad listą: jedno kliknięcie, przewijany w bok. */
function paskiFiltrow() {
  const f = pamiec.filtry;
  const baza = wszystkieDoPrzejrzenia();
  const licz = (pred) => baza.filter((o) => pasujeFiltrom(o, ['zmiany']) && pred(o)).length;
  const selChip = (etykieta, wartosc, opcje, ustaw) => {
    const el = h('select', {
      class: `qsel ${wartosc !== '' ? 'qsel--on' : ''}`, 'aria-label': etykieta,
      on: { change: (ev) => ustaw(ev.target.value) },
    }, h('option', { value: '' }, etykieta), opcje.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(wartosc) }, t)));
    el.value = String(wartosc);
    return el;
  };
  const miasta = [...new Set(baza.map((o) => o.miasto).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  const dzielnice = f.dzielnice.length;
  const wiecej = liczbaFiltrow() - [f.zmiany.length, f.miasta.length, f.dzielnice.length, f.cenaMax !== null, f.metrazMin !== null].filter(Boolean).length;
  const pasek = h('div', { class: 'quick', role: 'group', 'aria-label': 'Filtry' },
    h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(f.zmiany.includes('nowe')),
      on: { click: () => zmienFiltr((x) => przelacz(x.zmiany, 'nowe')) } }, `✨ Nowe ${licz((o) => stan.nowe.has(o.id))}`),
    h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(f.zmiany.includes('stanialy')),
      on: { click: () => zmienFiltr((x) => przelacz(x.zmiany, 'stanialy')) } }, `🔻 Staniały ${licz((o) => stan.staniale.has(o.id))}`),
    miasta.map((m) => h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(f.miasta.includes(m)),
      on: { click: () => zmienFiltr((x) => przelacz(x.miasta, m)) } }, m)),
    h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(dzielnice > 0),
      on: { click: () => { rysujDzielnice(); $('#dlg-dzielnice').showModal(); } } }, dzielnice ? `Dzielnice (${dzielnice})` : 'Dzielnice ▾'),
    selChip('Cena', f.cenaMax === null ? '' : f.cenaMax, CENY.map((c) => [c, `do ${mln(c)}`]), (v) => zmienFiltr((x) => { x.cenaMax = v ? Number(v) : null; })),
    selChip('Metraż', f.metrazMin === null ? '' : f.metrazMin, METRAZE.map((m) => [m, `od ${m} m²`]), (v) => zmienFiltr((x) => { x.metrazMin = v ? Number(v) : null; })),
    h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(wiecej > 0),
      on: { click: () => { rysujFiltry(); $('#dlg-filtry').showModal(); } } }, wiecej > 0 ? `Więcej (${wiecej})` : 'Więcej ⚙'),
    liczbaFiltrow() > 0 ? h('button', { type: 'button', class: 'qchip qchip--clear', on: { click: wyczyscFiltry } }, '✕ Wyczyść') : null);
  return pasek;
}
function wyczyscFiltry() { zmienFiltr(() => { pamiec.filtry = pusty().filtry; }); }

function rysujFiltry() {
  const f = pamiec.filtry;
  const ponow = () => { zapisz(); rysujFiltry(); rysuj(); };
  $('#f-oceny').replaceChildren(...Object.entries(OCENY).map(([k, o]) =>
    chip(`${o.ikona} ${o.nazwa}`, f.oceny.includes(k), () => { przelacz(f.oceny, k); ponow(); })));
  $('#f-pokoje').replaceChildren(...[3, 4, 5].map((p) =>
    chip(p === 5 ? '5 i więcej' : `${p} pokoje`, f.pokoje.includes(p), () => { przelacz(f.pokoje, p); ponow(); })));
  $('#f-uklad').replaceChildren(
    chip('Bez parteru', f.bezParteru, () => { f.bezParteru = !f.bezParteru; ponow(); }),
    chip('🅿️ Z parkingiem', f.zParkingiem, () => { f.zParkingiem = !f.zParkingiem; ponow(); }));
  $('#f-sort').value = f.sort;
}
function rysujDzielnice() {
  const f = pamiec.filtry;
  const liczby = new Map();
  for (const o of wszystkieDoPrzejrzenia()) liczby.set(dzielnicaKlucz(o), (liczby.get(dzielnicaKlucz(o)) || 0) + 1);
  const klucze = [...liczby.keys()].sort((a, b) => a.localeCompare(b, 'pl'));
  $('#f-dzielnice').replaceChildren(...klucze.map((k) => {
    const [m, d] = k.split('|');
    return chip(`${[m, d].filter(Boolean).join(' · ') || 'Bez lokalizacji'} (${liczby.get(k)})`, f.dzielnice.includes(k),
      () => { przelacz(f.dzielnice, k); wiecejLimit = 25; zapisz(); rysujDzielnice(); rysuj(); });
  }));
}
$('#f-dzielnice-reset').addEventListener('click', () => { pamiec.filtry.dzielnice = []; zapisz(); rysujDzielnice(); rysuj(); });
$('#f-sort').addEventListener('change', (ev) => { pamiec.filtry.sort = ev.target.value; zapisz(); rysuj(); });
$('#f-reset').addEventListener('click', () => { pamiec.filtry = pusty().filtry; zapisz(); rysujFiltry(); rysuj(); });

/* ---------- menu ---------- */
function opisMigracji() {
  const m = pamiec.migracja;
  if (!m) return '';
  if (m.brak) return 'Nie znalazłem zaznaczeń z obecnej strony w tej przeglądarce, więc zaczynasz od zera.';
  return `Z obecnej strony przeniosłem: ${m.ciekawe} ciekawych, ${m.odrzucone} odrzuconych, ${m.notatki} notatek.`
    + (m.konflikty.length ? ` ${m.konflikty.length} do sprawdzenia (oznaczone na kartach).` : '');
}
$('#btn-menu').addEventListener('click', () => {
  $('#m-auto').checked = pamiec.auto;
  const m = pamiec.migracja;
  $('#m-migracja').textContent = m && !m.brak
    ? `${opisMigracji()} Przeniesienie jest tylko do odczytu: obecna strona i wspólna baza zostały nietknięte.`
    : opisMigracji();
  $('#dlg-menu').showModal();
});
$('#m-auto').addEventListener('change', (ev) => { pamiec.auto = ev.target.checked; zapisz(); });
$('#m-zero').addEventListener('click', () => {
  if (!confirm('Skasować wszystko, co zaznaczono w próbie? Obecnej strony to nie dotyczy.')) return;
  const { auto, banerOk } = pamiec;
  Object.assign(pamiec, pusty(), { auto, banerOk });
  pamiec.migracja = { brak: true };
  zapisz(); $('#dlg-menu').close(); rysuj();
});
$('#m-wczytaj').addEventListener('click', () => {
  if (!confirm('Nadpisać próbne decyzje tym, co jest teraz zaznaczone na obecnej stronie?')) return;
  pamiec.decyzje = {}; pamiec.notatki = {}; pamiec.odlozone = {}; pamiec.biezaca = null;
  przenies();
  zapisz(); $('#dlg-menu').close(); rysuj();
});

/* =========================================================================
   PRZENIESIENIE ZAZNACZEŃ Z OBECNEJ STRONY (tylko odczyt)

   Obecnie: ulubione (osobne dla każdej osoby) + ukryte (wspólne) + statusy + notatki + otwarte.
   Teraz: jedna decyzja. Zasady:
   - serduszko                      → Ciekawa
   - ukryta (i nie staniała ≥1%)     → Odrzucona, cena z chwili ukrycia zostaje
   - ukryta, ale staniała ≥1%        → Do przejrzenia (jak dziś „wraca po spadku”)
   - status „Odrzucone”              → Odrzucona
   - status Zadzwonić/Umówione/Obejrzane/Do sprawdzenia → Ciekawa z tym etapem
   - serduszko i ukrycie jednocześnie, albo status aktywny i ukrycie → wygrywa późniejsza czynność
     (albo aktywny status), oznaczone „do sprawdzenia”
   - notatki zawsze zostają; „otwarte” niczego nie zmienia
   ========================================================================= */
function przenies() {
  let g = null;
  try { g = JSON.parse(localStorage.getItem(KLUCZ_GLOWNA) || 'null'); } catch { g = null; }
  if (!g || typeof g !== 'object') { pamiec.migracja = { brak: true }; return; }

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const ts = (v) => (v && typeof v === 'object' ? num(v.ts) : num(v)) || 0;
  const cenaZ = (v) => (v && typeof v === 'object' ? num(v.cena) : null);
  const kopiaZ = (v) => (v && typeof v === 'object' && v.kopia && typeof v.kopia === 'object' ? v.kopia : null);
  const ulub = g.ulubione && typeof g.ulubione === 'object' ? g.ulubione : {};
  const ukr = g.ukryte && typeof g.ukryte === 'object' ? g.ukryte : {};
  const st = g.status && typeof g.status === 'object' ? g.status : {};
  const notatki = g.notatki && typeof g.notatki === 'object' ? g.notatki : {};
  const ETAP = { zadzwonic: 'zadzwonic', umowione: 'umowione', 'na-zywo': 'obejrzane', 'do-sprawdzenia': '' };

  const raport = { ciekawe: 0, odrzucone: 0, notatki: 0, konflikty: [] };
  const idy = new Set([...Object.keys(ulub), ...Object.keys(ukr), ...Object.keys(st)]);
  for (const id of idy) {
    const o = stan.mapaId.get(id) || stan.oferty.find((x) => x.poprzednie_id.includes(id)) || null;
    const kluczNowy = o ? o.id : id;
    const maSerce = id in ulub, ukryta = id in ukr, status = st[id] || null;
    const aktywnyStatus = status && status in ETAP;
    const kop = kopiaZ(ukr[id]) || kopiaZ(ulub[id]) || (o ? kopia(o) : null);
    let d = null, etap = '', uwaga = null;
    const tsSerca = ts(ulub[id]), tsUkr = ts(ukr[id]);

    if (ukryta && (maSerce || aktywnyStatus)) {
      // spór: serce/status kontra ukrycie
      const ciekawaWygrywa = aktywnyStatus || tsSerca >= tsUkr;
      d = ciekawaWygrywa ? 'ciekawa' : 'odrzucona';
      uwaga = ciekawaWygrywa ? 'Była też ukryta — sprawdź' : 'Miała serduszko, ale ukryto ją później — sprawdź';
      raport.konflikty.push(id);
    } else if (ukryta) d = 'odrzucona';
    else if (maSerce || aktywnyStatus) d = 'ciekawa';
    else if (status === 'odrzucone') d = 'odrzucona';
    if (!d) continue;
    if (d === 'ciekawa') {
      etap = aktywnyStatus ? ETAP[status] : '';
      if (!maSerce && aktywnyStatus && !uwaga) uwaga = 'Miała status, ale bez serduszka';
    }
    const cena = cenaZ(ukr[id]) ?? cenaZ(ulub[id]) ?? (o ? o.cena : null);
    pamiec.decyzje[kluczNowy] = { d, ts: Math.max(tsSerca, tsUkr) || Date.now(), cena, etap, kopia: kop, uwaga };
    if (d === 'ciekawa') raport.ciekawe++;
    else if (!(o && wrocilaPoSpadku(o))) raport.odrzucone++;
  }
  for (const [id, t] of Object.entries(notatki)) {
    if (typeof t !== 'string' || !t.trim()) continue;
    const o = stan.mapaId.get(id) || stan.oferty.find((x) => x.poprzednie_id.includes(id)) || null;
    pamiec.notatki[o ? o.id : id] = t.trim().slice(0, 140);
    raport.notatki++;
  }
  pamiec.migracja = { ts: Date.now(), ...raport };
}

/* =========================================================================
   START + ZACHOWANIE PRZY POWROCIE
   ========================================================================= */
document.addEventListener('visibilitychange', () => {
  // po powrocie z drugiego okna strona ma od razu pokazywać ofertę, o której decydujesz
  if (document.visibilityState === 'visible' && stan.oferty.length) { rysuj(); window.scrollTo({ top: 0 }); }
});

document.addEventListener('keydown', (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName)) return;
  if ($('dialog[open]')) return;
  if (pamiec.zakladka !== 'przejrzenie' || !pamiec.biezaca) return;
  const k = ev.key.toLowerCase();
  if (k === 'c') { ev.preventDefault(); decyzja('ciekawa'); }
  else if (k === 'o') { ev.preventDefault(); decyzja('odrzucona'); }
  else if (k === 'p') { ev.preventDefault(); odloz(); }
});

/* Do testów w przeglądarce — tylko na hostach lokalnych. */
if (['localhost', '127.0.0.1'].includes(location.hostname)) window.__proba = { stan, pamiec, kolejka, stanOferty, przenies, decyzja, zacznij, rysuj };

(async function start() {
  try {
    await wczytajDane();
  } catch (e) {
    widok.replaceChildren(h('div', { class: 'empty' }, h('b', {}, 'Nie udało się wczytać ofert'), String(e.message || e)));
    return;
  }
  if (!pamiec.migracja) { przenies(); zapisz(); }
  // oferta, o której zdecydowano gdzie indziej albo która zniknęła — nie trzymamy jej jako bieżącej
  if (pamiec.biezaca && !stan.mapaId.has(pamiec.biezaca)) pamiec.biezaca = null;
  rysuj();
})();
