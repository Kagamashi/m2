/* =========================================================================
   Mieszkania — Trójmiasto
   Jedna oferta naraz, trzy decyzje: Do przejrzenia / Ciekawa / Odrzucona.
   Czysty JS, bez kroku budowania. Wszystkie teksty z JSON trafiają na stronę
   przez textContent, adresy przepuszczamy tylko po sprawdzeniu, że to https.

   Zapis: pamięć przeglądarki (mieszkania.v3) zawsze, a po zalogowaniu także
   wspólna baza (/wspolne/v3 — patrz js/chmura.js). Stary zapis (mieszkania.v2)
   i stare dokumenty w bazie zostają nietknięte jako kopia.
   ========================================================================= */
import { zbudujNowyStan, kopiaDlaBazy, DLUGOSC_NOTATKI } from './migracja.js';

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
   ZAPIS W PRZEGLĄDARCE
   ========================================================================= */
const KLUCZ = 'mieszkania.v3';
const KLUCZ_STARY = 'mieszkania.v2';   // poprzednia wersja strony — tylko do odczytu

const pusty = () => ({
  wersja: 3,
  decyzje: {},      // id -> { d: 'ciekawa'|'odrzucona', ts, cena, etap, kopia, uwaga }
  notatki: {},      // id -> tekst
  odlozone: {},     // id -> ts (oferta odłożona „na później” idzie na koniec kolejki) — tylko to urządzenie
  biezaca: null,    // id oferty, o której właśnie decydujesz — tylko to urządzenie
  auto: true,
  zakladka: 'przejrzenie',
  filtry: {
    oceny: ['spadek', 'okazja', 'ciekawa', 'srednia'], dzielnice: [], miasta: [], zmiany: [],
    cenaMax: null, metrazMin: null, pokoje: [], bezParteru: false, zParkingiem: false, sort: 'domyslna',
  },
  etapCiekawe: 'wszystkie',
  chmura: false,          // czy na tym urządzeniu ktoś był zalogowany — żeby wrócić tam samemu
  migracja: null,         // raport przeniesienia (lokalnego albo z bazy)
  migracjaWidziana: null, // ts raportu, który już pokazano
});

function czytajKlucz(klucz) {
  try {
    const z = JSON.parse(localStorage.getItem(klucz) || 'null');
    return z && typeof z === 'object' ? z : null;
  } catch { return null; }
}

function wczytaj() {
  const p = pusty();
  const z = czytajKlucz(KLUCZ);
  if (z) {
    Object.assign(p, z);
    p.filtry = { ...pusty().filtry, ...(z.filtry || {}) };
  } else {
    // pierwsze uruchomienie nowej wersji: pamiętaj, że ktoś był zalogowany
    const stary = czytajKlucz(KLUCZ_STARY);
    if (stary && stary.chmura === true) p.chmura = true;
  }
  return p;
}
const pamiec = wczytaj();
function zapisz() {
  try { localStorage.setItem(KLUCZ, JSON.stringify(pamiec)); } catch { /* tryb prywatny */ }
}

/* =========================================================================
   DANE
   ========================================================================= */
const stan = { oferty: [], zniknely: [], pokazZniknely: false, uid: null, zdalnaGotowa: false, czekamNaChmure: pamiec.chmura, sync: null, poprzednie: new Map(), data: null, staniale: new Map(), nowe: new Set(), mapaId: new Map() };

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

/** Odchudzona kopia oferty do zapisu przy decyzji — żeby przetrwała zniknięcie z zestawień. */
function kopia(o) { return kopiaDlaBazy({ ...o, inne_ogloszenia: o.inne }); }

async function wczytajDane() {
  const indeks = await pobierz('data/index.json');
  const dni = (Array.isArray(indeks) ? indeks : []).filter((d) => DATA_RE.test(d));
  if (!dni.length) throw new Error('Lista dni jest pusta');
  const dzien = await pobierz(`data/${dni[0]}.json`);
  stan.data = dni[0];
  stan.oferty = (dzien.oferty || []).map(normalizuj).filter(Boolean);
  let prevRaw = null;
  if (dni[1]) {
    try { prevRaw = await pobierz(`data/${dni[1]}.json`); } catch { /* bez porównania */ }
  }
  const prev = prevRaw ? (prevRaw.oferty || []).map(normalizuj).filter(Boolean) : [];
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

  // Zniknięcia liczy zadanie codzienne (oferta niewidziana od kilku dni), nie różnica plików.
  const obecne = new Set(stan.oferty.flatMap((o) => [o.id, ...o.poprzednie_id]));
  const widziane = new Set();
  stan.zniknely = [];
  for (const [raw, data] of [[dzien, dni[0]], [prevRaw, dni[1]]]) {
    for (const r of (raw && Array.isArray(raw.zniknely) ? raw.zniknely : [])) {
      const o = normalizuj(r);
      if (!o || widziane.has(o.id) || obecne.has(o.id) || o.poprzednie_id.some((x) => obecne.has(x))) continue;
      widziane.add(o.id);
      o.zniknela = raw && DATA_RE.test(raw.data || '') ? raw.data : data;
      stan.zniknely.push(o);
    }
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

/** Po zalogowaniu czekamy na pierwszy stan z bazy, zanim pozwolimy cokolwiek zapisać
    (inaczej zapis mógłby założyć pusty dokument i zablokować przeniesienie starych danych). */
function zapisDozwolony() {
  if (!stan.czekamNaChmure && (!chmura || !chmura.uid || stan.zdalnaGotowa)) return true;
  pokazToast('Łączę ze wspólną bazą… Zaczekaj chwilę.');
  return false;
}

/** Jedyne miejsce, które zmienia decyzję: pamięć przeglądarki i (po zalogowaniu) baza. */
function wstaw(id, w) {
  if (w) pamiec.decyzje[id] = w; else delete pamiec.decyzje[id];
  if (chmura && chmura.uid && stan.zdalnaGotowa) chmura.zapiszDecyzje(id, w || null);
}
function wstawNotatke(id, t) {
  if (t) pamiec.notatki[id] = t; else delete pamiec.notatki[id];
  if (chmura && chmura.uid && stan.zdalnaGotowa) chmura.zapiszNotatke(id, t || null);
}
/** Notatka oferty — także zapisana pod starym numerem ogłoszenia. */
function notatkaDla(o) {
  if (pamiec.notatki[o.id]) return pamiec.notatki[o.id];
  for (const x of o.poprzednie_id) if (pamiec.notatki[x]) return pamiec.notatki[x];
  return '';
}

function zdecyduj(o, d) {
  const k = kluczWpisu(o);
  const stary = pamiec.decyzje[k] ? { ...pamiec.decyzje[k] } : null;
  const staraBiezaca = pamiec.biezaca;
  const staraOdlozona = pamiec.odlozone[o.id];
  wstaw(o.id, {
    d, ts: Date.now(), cena: o.cena,
    etap: d === 'ciekawa' && stary && stary.d === 'ciekawa' ? stary.etap || '' : '',
    kopia: kopia(o),
  });
  if (k !== o.id) wstaw(k, null);
  delete pamiec.odlozone[o.id];
  return () => {   // cofnięcie
    wstaw(o.id, null);
    if (stary) wstaw(k, stary);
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

function dataKrotko(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long' }).format(d);
}

/** Krótka linijka pod wierszem listy: zł/m², odchylenie od mediany, piętro, ostrzeżenia. */
function szczegolyWiersza(o) {
  const uklad = ukladLokalu(o);
  const czesci = [];
  if (o.cena_m2 !== null) czesci.push(h('span', {}, `${fmtLiczba.format(o.cena_m2)} zł/m²`));
  if (o.odchylenie !== null) {
    if (Math.abs(o.odchylenie) < 0.5) czesci.push(h('span', {}, 'w okolicach mediany'));
    else {
      const nizej = o.odchylenie < 0;
      czesci.push(h('span', { class: nizej ? 'dev dev--below' : 'dev dev--above' },
        `${fmtProcent.format(Math.abs(o.odchylenie))}% ${nizej ? 'poniżej' : 'powyżej'} mediany`));
    }
  }
  if (uklad.pietro === 0) czesci.push(h('span', { class: 'warn' }, '⚠ parter'));
  else if (uklad.pietro !== null) czesci.push(h('span', {}, `piętro ${uklad.pietro}`));
  if (uklad.poziomy !== null && uklad.poziomy >= 2) czesci.push(h('span', { class: 'warn' }, `🪜 ${uklad.poziomy === 2 ? '2 poziomy' : `${uklad.poziomy} poziomów`}`));
  if (uklad.parking !== null && /podziemn|gara/i.test(uklad.parking)) czesci.push(h('span', {}, '🅿️ parking'));
  return czesci;
}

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
  if (pietro === null && o.opis) pietro = pietroZOpisu(o.opis);
  return { pietro, poziomy, parking, zuzyte };
}

/** Piętro wpisane w opisie, np. „2. piętro”, „na 3 piętrze”, „parter”. Tylko jednoznaczne zapisy. */
const PIETRO_LICZBA = /(?:^|[^\p{L}\d])(\d{1,2})\.?\s*pi[ęe]tr(?:o|ze)(?![\p{L}\d])/u;
const PIETRO_SLOWO = /(?:^|[^\p{L}\d])(pierwsze|drugie|trzecie|czwarte|piąte|piate|szóste|szoste)\s+pi[ęe]tr(?:o|ze)(?![\p{L}\d])/u;
const PIETRO_PO_SLOWIE = /(?:^|[^\p{L}\d])pi[ęe]tro:?\s*(\d{1,2})(?!\d)(?!\s*m)/u;
const PARTER = /(?:^|[^\p{L}\d])(?:(?:wysoki\s+)?parter(?![\p{L}\d])|(?:mieszkanie|lokal)\s+na\s+parterze)/u;
function pietroZOpisu(opis) {
  const t = opis.toLowerCase();
  const m = t.match(PIETRO_LICZBA) || t.match(PIETRO_PO_SLOWIE);
  if (m) return Number(m[1]);
  const s = t.match(PIETRO_SLOWO);
  if (s) return SLOWA_PIETRA[s[1]];
  return PARTER.test(t) ? 0 : null;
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
  if (o.zniknela) znaczki.push(h('span', { class: 'chip chip--warn' }, `👋 Zniknęła z rynku · ${dataKrotko(o.zniknela)}`));
  const dniNaRynku = o.pierwszy_raz && stan.data
    ? Math.round((new Date(`${stan.data}T12:00:00`) - new Date(`${o.pierwszy_raz}T12:00:00`)) / 864e5) : null;
  if (dniNaRynku !== null && dniNaRynku >= 1 && !o.zniknela) znaczki.push(h('span', { class: 'chip' }, `🗓 od ${dniNaRynku} ${dniNaRynku === 1 ? 'dnia' : 'dni'}`));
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
  if (uklad.pietro === null) { /* brak danych: nie pokazujemy pustego pola */ }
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
function rysujZniknely() {
  widok.replaceChildren(paskiFiltrow(),
    h('p', { class: 'info' }, 'Te ogłoszenia nie były widziane od kilku dni, więc mogły zniknąć z rynku. Ogłoszenie mogło też wygasnąć tylko na portalu.'),
    h('div', { class: 'cards' }, stan.zniknely.map((o) => {
      const k = karta(o);
      if (o.url) k.append(h('div', { class: 'card__actions' }, h('a', { class: 'ghost', href: o.url, target: '_blank', rel: 'noopener noreferrer' }, 'Sprawdź ogłoszenie ↗')));
      return k;
    })));
}

function rysujPrzejrzenie() {
  if (stan.pokazZniknely && stan.zniknely.length) { rysujZniknely(); return; }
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
      h('input', { class: 'input', type: 'text', maxlength: '140', value: notatkaDla(biezaca), placeholder: 'np. głośna ulica, dobry rozkład',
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
      ].filter(Boolean).join(' · ')),
      h('span', { class: 'row__sub row__sub--2' }, szczegolyWiersza(o))));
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
  if (!o || !zapisDozwolony()) return;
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
  if (!zapisDozwolony()) return;
  const t = String(tekst || '').trim().slice(0, DLUGOSC_NOTATKI);
  const k = pamiec.notatki[o.id] ? o.id : (o.poprzednie_id.find((x) => pamiec.notatki[x]) || o.id);
  wstawNotatke(k, t);
  if (k !== o.id) wstawNotatke(o.id, t);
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
    const etap = h('select', { class: 'input', 'aria-label': 'Etap', on: { change: (ev) => { if (!zapisDozwolony()) return; wstaw(kluczWpisu(o), { ...w, etap: ev.target.value }); zapisz(); } } },
      Object.entries(ETAPY).map(([v, t]) => h('option', { value: v, selected: (w.etap || '') === v }, t)));
    const note = h('input', { class: 'input', type: 'text', maxlength: '140', value: notatkaDla(o), placeholder: 'np. zadzwonić po 18',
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
  if (!zapisDozwolony()) return;
  const k = kluczWpisu(o);
  const stary = pamiec.decyzje[k] ? { ...pamiec.decyzje[k] } : null;
  if (cel === 'przejrzenie') {
    wstaw(k, null);
    pokazToast(`Wróciła do przejrzenia: ${miejsce(o)}`, () => { if (stary) wstaw(k, stary); zapisz(); rysuj(); });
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
  if (stan.czekamNaChmure && !pamiec.migracja) {
    widok.replaceChildren(h('div', { class: 'empty' }, h('b', {}, 'Łączę ze wspólną listą…'), 'To potrwa chwilę.'));
    rysujSync();
    return;
  }
  for (const t of $$('.tab')) t.setAttribute('aria-selected', String(t.dataset.tab === wybrana));
  $('#n-przejrzenie').textContent = kolejka().length;
  $('#n-ciekawe').textContent = ciekawe().length;
  $('#n-odrzucone').textContent = odrzucone().length;
  const m = pamiec.migracja;
  const pokazRaport = Boolean(m && !m.brak && m.ts !== pamiec.migracjaWidziana
    && (m.ciekawe || m.odrzucone || m.notatki || (Array.isArray(m.konflikty) && m.konflikty.length)));
  $('#banner').hidden = !pokazRaport;
  $('#banner-migracja').textContent = pokazRaport ? opisMigracji() : '';
  rysujSync();
  if (wybrana === 'ciekawe') rysujCiekawe();
  else if (wybrana === 'odrzucone') rysujOdrzucone();
  else rysujPrzejrzenie();
}

for (const t of $$('.tab')) {
  t.addEventListener('click', () => { pamiec.zakladka = t.dataset.tab; zapisz(); rysuj(); window.scrollTo({ top: 0 }); });
}
$('#banner-ok').addEventListener('click', () => { if (pamiec.migracja) pamiec.migracjaWidziana = pamiec.migracja.ts; zapisz(); rysuj(); });

/* ---------- toast ---------- */
let toastCzas = null, toastAkcja = null;
function pokazToast(tekst, cofnij = null, czas = cofnij ? 7000 : 3000) {
  $('#toast-text').textContent = tekst;
  toastAkcja = cofnij;
  $('#toast-undo').hidden = !cofnij;
  $('#toast').hidden = false;
  clearTimeout(toastCzas);
  toastCzas = setTimeout(() => { $('#toast').hidden = true; toastAkcja = null; }, czas);
}
// dotknięcie komunikatu (poza „Cofnij”) zamyka go od razu
$('#toast-text').addEventListener('click', () => { clearTimeout(toastCzas); $('#toast').hidden = true; toastAkcja = null; });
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
function zmienFiltr(fn) { stan.pokazZniknely = false; fn(pamiec.filtry); wiecejLimit = 25; zapisz(); rysuj(); }

/** Pasek filtrów widoczny zawsze nad listą: jedno kliknięcie, przewijany w bok. */
function paskiFiltrow() {
  const f = pamiec.filtry;
  const baza = wszystkieDoPrzejrzenia();
  const licz = (pred) => baza.filter((o) => pasujeFiltrom(o, ['zmiany']) && pred(o)).length;
  const selChip = (etykieta, wartosc, opcje, ustaw) => {
    const el = h('select', {
      class: `qsel q-wide ${wartosc !== '' ? 'qsel--on' : ''}`, 'aria-label': etykieta,
      on: { change: (ev) => ustaw(ev.target.value) },
    }, h('option', { value: '' }, etykieta), opcje.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(wartosc) }, t)));
    el.value = String(wartosc);
    return el;
  };
  const miasta = [...new Set(baza.map((o) => o.miasto).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  const dzielnice = f.dzielnice.length;
  const wszystkieRazem = liczbaFiltrow() - (f.zmiany.length ? 1 : 0);
  const wiecej = liczbaFiltrow() - [f.zmiany.length, f.miasta.length, f.dzielnice.length, f.cenaMax !== null, f.metrazMin !== null].filter(Boolean).length;
  const pasek = h('div', { class: 'quick', role: 'group', 'aria-label': 'Filtry' },
    h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(f.zmiany.includes('nowe')),
      on: { click: () => zmienFiltr((x) => przelacz(x.zmiany, 'nowe')) } }, `✨ Nowe ${licz((o) => stan.nowe.has(o.id))}`),
    h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(f.zmiany.includes('stanialy')),
      on: { click: () => zmienFiltr((x) => przelacz(x.zmiany, 'stanialy')) } }, `🔻 Staniały ${licz((o) => stan.staniale.has(o.id))}`),
    stan.zniknely.length ? h('button', { type: 'button', class: 'qchip', 'aria-pressed': String(stan.pokazZniknely),
      on: { click: () => { stan.pokazZniknely = !stan.pokazZniknely; rysuj(); } } }, `👋 Zniknęły ${stan.zniknely.length}`) : null,
    miasta.map((m) => h('button', { type: 'button', class: 'qchip q-wide', 'aria-pressed': String(f.miasta.includes(m)),
      on: { click: () => zmienFiltr((x) => przelacz(x.miasta, m)) } }, m)),
    h('button', { type: 'button', class: 'qchip q-wide', 'aria-pressed': String(dzielnice > 0),
      on: { click: () => { rysujDzielnice(); $('#dlg-dzielnice').showModal(); } } }, dzielnice ? `Dzielnice (${dzielnice})` : 'Dzielnice ▾'),
    selChip('Cena', f.cenaMax === null ? '' : f.cenaMax, CENY.map((c) => [c, `do ${mln(c)}`]), (v) => zmienFiltr((x) => { x.cenaMax = v ? Number(v) : null; })),
    selChip('Metraż', f.metrazMin === null ? '' : f.metrazMin, METRAZE.map((m) => [m, `od ${m} m²`]), (v) => zmienFiltr((x) => { x.metrazMin = v ? Number(v) : null; })),
    h('button', { type: 'button', class: 'qchip q-wide', 'aria-pressed': String(wiecej > 0),
      on: { click: () => { rysujFiltry(); $('#dlg-filtry').showModal(); } } }, wiecej > 0 ? `Więcej (${wiecej})` : 'Więcej ⚙'),
    // telefon: wszystko poza Nowe / Staniały / Zniknęły jest w jednym oknie „Filtry”
    h('button', { type: 'button', class: 'qchip q-narrow', 'aria-pressed': String(wszystkieRazem > 0),
      on: { click: () => { rysujFiltry(); $('#dlg-filtry').showModal(); } } }, wszystkieRazem > 0 ? `Filtry (${wszystkieRazem}) ⚙` : 'Filtry ⚙'),
    liczbaFiltrow() > 0 ? h('button', { type: 'button', class: 'qchip qchip--clear q-wide', on: { click: wyczyscFiltry } }, '✕ Wyczyść') : null);
  return pasek;
}
function wyczyscFiltry() { zmienFiltr(() => { pamiec.filtry = pusty().filtry; }); }

function rysujFiltry() {
  const f = pamiec.filtry;
  const ponow = () => { zapisz(); rysujFiltry(); rysuj(); };
  $('#f-oceny').replaceChildren(...Object.entries(OCENY).map(([k, o]) =>
    chip(`${o.ikona} ${o.nazwa}`, f.oceny.includes(k), () => { przelacz(f.oceny, k); ponow(); })));
  const miasta = [...new Set(wszystkieDoPrzejrzenia().map((o) => o.miasto).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  $('#f-miasta').replaceChildren(...miasta.map((m) => chip(m, f.miasta.includes(m), () => { przelacz(f.miasta, m); wiecejLimit = 25; ponow(); })));
  $('#f-cena').replaceChildren(...CENY.map((c) => chip(`do ${mln(c)}`, f.cenaMax === c, () => { f.cenaMax = f.cenaMax === c ? null : c; wiecejLimit = 25; ponow(); })));
  $('#f-metraz').replaceChildren(...METRAZE.map((m) => chip(`od ${m} m²`, f.metrazMin === m, () => { f.metrazMin = f.metrazMin === m ? null : m; wiecejLimit = 25; ponow(); })));
  wypelnijDzielnice($('#f-dzielnice-m'), ponow);
  $('#f-pokoje').replaceChildren(...[3, 4, 5].map((p) =>
    chip(p === 5 ? '5 i więcej' : `${p} pokoje`, f.pokoje.includes(p), () => { przelacz(f.pokoje, p); ponow(); })));
  $('#f-uklad').replaceChildren(
    chip('Ukryj parter', f.bezParteru, () => { f.bezParteru = !f.bezParteru; ponow(); }),
    chip('🅿️ Tylko z parkingiem', f.zParkingiem, () => { f.zParkingiem = !f.zParkingiem; ponow(); }));
  $('#f-sort').value = f.sort;
}
function wypelnijDzielnice(cel, odswiez) {
  const f = pamiec.filtry;
  const liczby = new Map();
  for (const o of wszystkieDoPrzejrzenia()) liczby.set(dzielnicaKlucz(o), (liczby.get(dzielnicaKlucz(o)) || 0) + 1);
  const klucze = [...liczby.keys()].sort((a, b) => a.localeCompare(b, 'pl'));
  cel.replaceChildren(...klucze.map((k) => {
    const [m, d] = k.split('|');
    return chip(`${d || (m ? `${m}, bez dzielnicy` : 'Bez lokalizacji')} (${liczby.get(k)})`, f.dzielnice.includes(k),
      () => { przelacz(f.dzielnice, k); wiecejLimit = 25; odswiez(); });
  }));
}
function rysujDzielnice() {
  wypelnijDzielnice($('#f-dzielnice'), () => { zapisz(); rysujDzielnice(); rysuj(); });
}
$('#f-dzielnice-reset').addEventListener('click', () => { pamiec.filtry.dzielnice = []; zapisz(); rysujDzielnice(); rysuj(); });
$('#f-sort').addEventListener('change', (ev) => { pamiec.filtry.sort = ev.target.value; zapisz(); rysuj(); });
$('#f-reset').addEventListener('click', () => { pamiec.filtry = pusty().filtry; wiecejLimit = 25; zapisz(); rysujFiltry(); rysuj(); });

/* ---------- przeniesienie: opis i zasady ---------- */
function opisMigracji() {
  const m = pamiec.migracja;
  if (!m || m.brak) return '';
  const konf = Array.isArray(m.konflikty) ? m.konflikty.length : 0;
  return `Przeniosłem zaznaczenia: ${m.ciekawe} ${odmiana(m.ciekawe, 'ciekawa', 'ciekawe', 'ciekawych')}, `
    + `${m.odrzucone} ${odmiana(m.odrzucone, 'odrzucona', 'odrzucone', 'odrzuconych')}, `
    + `${m.notatki} ${odmiana(m.notatki, 'notatka', 'notatki', 'notatek')}.`
    + (konf ? ` ${konf} do sprawdzenia (czerwona uwaga na karcie).` : '');
}

/**
 * Bez logowania: jednorazowe przeniesienie zaznaczeń zapisanych przez poprzednią wersję
 * strony w tej przeglądarce (mieszkania.v2, tylko odczyt). Zasady — w js/migracja.js.
 * Po zalogowaniu stan pochodzi z bazy (przeniesionej tam osobno, patrz js/chmura.js).
 */
function przeniesLokalnie() {
  const g = czytajKlucz(KLUCZ_STARY);
  if (!g) { pamiec.migracja = { brak: true }; return; }
  const { decyzje, notatki, raport } = zbudujNowyStan({
    stan: { ukryte: g.ukryte, status: g.status, notatki: g.notatki },
    osoby: { ja: { ulubione: g.ulubione } },
  });
  pamiec.decyzje = decyzje;
  pamiec.notatki = notatki;
  pamiec.migracja = { ts: Date.now(), zrodlo: 'lokalnie', ...raport };
}
function zapewnijLokalnie() {
  if (pamiec.migracja) return;
  przeniesLokalnie();
  zapisz();
}

/* =========================================================================
   WSPÓLNA BAZA
   ========================================================================= */
let chmura = null;
async function zapewnijChmure() {
  if (chmura) return chmura;
  const mod = await import('./chmura.js');
  chmura = mod.utworzChmure({ naStan: naStanZdalny, naLogowanie, naSync, naBlad });
  return chmura;
}

const ETAPY_KLUCZE = Object.keys(ETAPY);
function czystaDecyzja(w) {
  if (!w || typeof w !== 'object' || (w.d !== 'ciekawa' && w.d !== 'odrzucona')) return null;
  const out = {
    d: w.d,
    ts: typeof w.ts === 'number' && Number.isFinite(w.ts) ? w.ts : 0,
    cena: typeof w.cena === 'number' && Number.isFinite(w.cena) ? w.cena : null,
    etap: ETAPY_KLUCZE.includes(w.etap) ? w.etap : '',
  };
  if (w.kopia && typeof w.kopia === 'object') out.kopia = w.kopia;
  if (typeof w.uwaga === 'string' && w.uwaga) out.uwaga = w.uwaga;
  return out;
}

/** Przyszedł stan z bazy: jest źródłem prawdy i zastępuje lokalną kopię. */
function naStanZdalny(z) {
  stan.zdalnaGotowa = true;
  stan.czekamNaChmure = false;
  const decyzje = {};
  for (const [id, w] of Object.entries(z.decyzje || {})) {
    const c = czystaDecyzja(w);
    if (c) decyzje[id] = c;
  }
  const notatki = {};
  for (const [id, t] of Object.entries(z.notatki || {})) {
    if (typeof t === 'string' && t.trim()) notatki[id] = t.trim().slice(0, DLUGOSC_NOTATKI);
  }
  pamiec.decyzje = decyzje;
  pamiec.notatki = notatki;
  if (z.migracja && typeof z.migracja === 'object' && typeof z.migracja.ts === 'number') {
    pamiec.migracja = { ...z.migracja, zrodlo: 'baza' };
  }
  uzupelnijKopie();
  zapisz();
  odswiezBezpiecznie();
}

/** Decyzje bez kopii oferty (np. z przeniesienia) dostają ją, gdy oferta jest w dzisiejszym pliku. */
function uzupelnijKopie() {
  if (!chmura || !chmura.uid) return;
  for (const [id, w] of Object.entries(pamiec.decyzje)) {
    if (w.kopia) continue;
    const o = stan.mapaId.get(id) || stan.oferty.find((x) => x.poprzednie_id.includes(id));
    const k = o && kopia(o);
    if (k) { w.kopia = k; chmura.zapiszDecyzje(id, w); }
  }
}

function naLogowanie(uid) {
  stan.uid = uid;
  stan.zdalnaGotowa = false;
  stan.czekamNaChmure = Boolean(uid);
  pamiec.chmura = Boolean(uid);
  if (!uid) zapewnijLokalnie();
  zapisz();
  rysujKonto();
  rysuj();
}
function naSync(s) { stan.sync = s; rysujSync(); }
function naBlad(tekst) { pokazToast(tekst, null, 6000); }

function rysujSync() {
  const el = $('#sync');
  // bez logowania pokazujemy w nagłówku dyskretny przycisk (nie wtedy, gdy właśnie wracamy do wspólnej bazy)
  $('#btn-login').hidden = Boolean(stan.uid) || stan.czekamNaChmure;
  if (!stan.uid) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = !stan.zdalnaGotowa ? '☁ łączę…' : stan.sync === 'offline' ? '☁ offline' : stan.sync === 'czekam' ? '☁ zapisuję…' : '☁ zapisano';
}

let odroczone = false;
/** Nie odrysowujemy widoku w trakcie pisania notatki — robimy to, gdy pole straci fokus. */
function odswiezBezpiecznie() {
  const a = document.activeElement;
  if (a && a.closest && a.closest('#view') && /^(INPUT|SELECT)$/.test(a.tagName)) { odroczone = true; return; }
  rysuj();
}
document.addEventListener('focusout', () => {
  if (!odroczone) return;
  setTimeout(() => { odroczone = false; rysuj(); }, 60);
});

/* ---------- menu i logowanie ---------- */
function rysujKonto() {
  $('#m-konto-stan').textContent = stan.uid
    ? 'Zalogowano: zaznaczenia są wspólne dla Was obojga i chodzą za Wami po urządzeniach.'
    : 'Bez logowania zaznaczenia zostają tylko w tej przeglądarce. Po zalogowaniu są wspólne dla Was obojga.';
  $('#m-zaloguj').hidden = Boolean(stan.uid);
  $('#m-wyloguj').hidden = !stan.uid;
}
$('#btn-menu').addEventListener('click', () => {
  $('#m-auto').checked = pamiec.auto;
  rysujKonto();
  $('#dlg-menu').showModal();
});
$('#m-auto').addEventListener('change', (ev) => { pamiec.auto = ev.target.checked; zapisz(); });

function otworzLogowanie() {
  $('#dlg-menu').close();
  $('#konto-blad').hidden = true;
  $('#dlg-konto').showModal();
}
$('#m-zaloguj').addEventListener('click', otworzLogowanie);
$('#btn-login').addEventListener('click', otworzLogowanie);
$('#konto-anuluj').addEventListener('click', () => $('#dlg-konto').close());
$('#konto-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = $('#konto-submit');
  btn.disabled = true;
  $('#konto-blad').hidden = true;
  try {
    const c = await zapewnijChmure();
    // polacz() tylko raz — potem logujemy na istniejącym połączeniu
    if (!c.polaczono) { c.polaczono = true; await c.polacz(); }
    const r = await c.zaloguj($('#konto-email').value.trim(), $('#konto-haslo').value);
    if (r.ok) { $('#konto-haslo').value = ''; $('#dlg-konto').close(); }
    else { $('#konto-blad').textContent = r.blad; $('#konto-blad').hidden = false; }
  } catch (e) {
    console.warn('Logowanie: nie udało się połączyć z bazą:', e);
    $('#konto-blad').textContent = 'Nie udało się połączyć z bazą. Sprawdź internet.';
    $('#konto-blad').hidden = false;
  } finally { btn.disabled = false; }
});
$('#m-wyloguj').addEventListener('click', async () => {
  if (chmura) await chmura.wyloguj();
  $('#dlg-menu').close();
});

$('#m-kopia').addEventListener('click', () => {
  const dane = {
    wersja: 3, wykonano: new Date().toISOString(),
    decyzje: pamiec.decyzje, notatki: pamiec.notatki,
    zapisPoprzedniejWersjiStrony: czytajKlucz(KLUCZ_STARY),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(dane, null, 2)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `mieszkania-kopia-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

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
if (['localhost', '127.0.0.1'].includes(location.hostname)) window.__testy = { stan, pamiec, kolejka, stanOferty, decyzja, zacznij, rysuj, odloz };

(async function start() {
  try {
    await wczytajDane();
  } catch (e) {
    widok.replaceChildren(h('div', { class: 'empty' }, h('b', {}, 'Nie udało się wczytać ofert'), String(e.message || e)));
    return;
  }
  if (!pamiec.chmura) zapewnijLokalnie();
  // oferta, o której zdecydowano gdzie indziej albo która zniknęła — nie trzymamy jej jako bieżącej
  if (pamiec.biezaca && !stan.mapaId.has(pamiec.biezaca)) pamiec.biezaca = null;
  rysuj();
  // ktoś był tu zalogowany: wracamy do wspólnej bazy sami
  if (pamiec.chmura) {
    try {
      const c = await zapewnijChmure();
      c.polaczono = true;
      await c.polacz();
      // baza milczy (np. brak internetu przy pierwszym uruchomieniu): pokazujemy zapis z tego urządzenia
      setTimeout(() => {
        if (!stan.czekamNaChmure) return;
        stan.czekamNaChmure = false;
        naBlad('Wspólna baza nie odpowiada. Pokazuję zapis z tego urządzenia.');
        zapewnijLokalnie();
        rysuj();
      }, 8000);
    } catch (e) {
      console.warn('Nie udało się połączyć z bazą:', e);
      stan.czekamNaChmure = false;
      naBlad('Nie udało się połączyć ze wspólną bazą. Pokazuję zapis z tego urządzenia.');
      zapewnijLokalnie();
      rysuj();
    }
  }
})();
