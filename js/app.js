/* =========================================================================
   Mieszkania — Trójmiasto
   Czysty JS, bez zależności. Wszystkie teksty z JSON trafiają na stronę
   przez textContent, adresy przepuszczamy tylko po sprawdzeniu, że to https.
   ========================================================================= */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ---------- słownik ocen (kolejność = kolejność sortowania) ---------- */
const OCENY = {
  spadek:  { nazwa: 'Spadek ceny', krotka: 'Spadek',  ikona: '🔻', tint: 'var(--plum)',  soft: 'var(--plum-soft)' },
  okazja:  { nazwa: 'Okazja',      krotka: 'Okazja',  ikona: '🟢', tint: 'var(--moss)',  soft: 'var(--moss-soft)' },
  ciekawa: { nazwa: 'Ciekawa',     krotka: 'Ciekawa', ikona: '⭐', tint: 'var(--sun)',   soft: 'var(--sun-soft)' },
  srednia: { nazwa: 'Średnia',     krotka: 'Średnia', ikona: '⚪', tint: 'var(--slate)', soft: 'var(--slate-soft)' },
  droga:   { nazwa: 'Droga',       krotka: 'Droga',   ikona: '❌', tint: 'var(--coral)', soft: 'var(--coral-soft)' },
};
const KOLEJNOSC = Object.keys(OCENY);
const RANGA = Object.fromEntries(KOLEJNOSC.map((k, i) => [k, i]));

/** Ukryta oferta wraca na listę, gdy stanieje o tyle od chwili ukrycia. */
const PROG_POWROTU = 0.01;   // 1%

/* ---------- formatowanie ---------- */
const fmtCena = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 });
const fmtLiczba = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0, useGrouping: true });
const fmtMetraz = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
const fmtProcent = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });

/** Polska odmiana: 1 oferta, 2 oferty, 5 ofert. */
function odmiana(n, poj, kilka, wiele) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a === 1) return poj;
  if (b >= 2 && b <= 4 && (a < 12 || a > 14)) return kilka;
  return wiele;
}
const ofertySlowo = (n) => `${n} ${odmiana(n, 'oferta', 'oferty', 'ofert')}`;
const pokojeSlowo = (n) => `${n} ${odmiana(n, 'pokój', 'pokoje', 'pokoi')}`;
const dniSlowo = (n) => `${n} ${n === 1 ? 'dnia' : 'dni'}`;

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

function etykietaDnia(iso, { krotko = false } = {}) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const dzis = new Date(); dzis.setHours(12, 0, 0, 0);
  const roznica = Math.round((dzis - d) / 86400000);
  const pelna = new Intl.DateTimeFormat('pl-PL', krotko
    ? { day: 'numeric', month: 'long' }
    : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  if (roznica === 0) return krotko ? `dziś · ${pelna}` : `dziś — ${pelna}`;
  if (roznica === 1) return krotko ? `wczoraj · ${pelna}` : `wczoraj — ${pelna}`;
  return pelna;
}

/** Liczba pełnych dni między dwiema datami RRRR-MM-DD (b − a). */
function roznicaDni(a, b) {
  if (!DATA_RE.test(a || '') || !DATA_RE.test(b || '')) return null;
  const da = new Date(`${a}T12:00:00`), db = new Date(`${b}T12:00:00`);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return null;
  return Math.round((db - da) / 86400000);
}

/** Dzisiejsza data jako RRRR-MM-DD, w czasie lokalnym. */
function dzisISO(ts = Date.now()) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ---------- bezpieczne adresy ---------- */
/** Zwraca pełny, niezmieniony adres, jeśli to poprawny https. Inaczej null. */
function bezpiecznyUrl(url) {
  if (typeof url !== 'string' || url === '') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/* ---------- skąd brać dane ---------- */
/* Domyślnie data/. Parametr ?dane=_test-data/ pozwala testom użyć własnego
   zestawu plików, nie ruszając katalogu data/. Dozwolone są wyłącznie
   względne ścieżki bez „..”, więc nie da się nim wyjść poza tę stronę. */
function katalogDanych() {
  const p = new URLSearchParams(location.search).get('dane');
  if (!p) return 'data/';
  if (!/^[\w-]+(\/[\w-]+)*\/?$/.test(p)) return 'data/';
  return p.endsWith('/') ? p : `${p}/`;
}
const DANE = katalogDanych();

/* =========================================================================
   PAMIĘĆ URZĄDZENIA
   ========================================================================= */
const KLUCZ = 'mieszkania.v2';
const KLUCZ_V1 = 'mieszkania.v1';           // starszy zapis — zostaje nietknięty jako kopia

const FILTRY_DOMYSLNE = () => ({
  oceny: ['spadek', 'okazja', 'ciekawa', 'srednia'], // „droga” domyślnie wyłączona
  dzielnice: [],
  pokoje: '',
  nowe: false,
  sort: 'ocena',
});

const pustaPamiec = () => ({
  wersja: 2,
  ulubione: {},   // id -> { ts, cena, kopia }
  ukryte: {},     // id -> { ts, cena, kopia }
  otwarte: {},    // id -> ts   (tylko po otwarciu ogłoszenia)
  status: {},     // id -> tekst          (używane od etapu 2)
  notatki: {},    // id -> tekst          (używane od etapu 2)
  motyw: 'auto',
  filtry: FILTRY_DOMYSLNE(),
  deck: null,
});

/** Przyjmuje zarówno stary zapis (liczba = znacznik czasu), jak i nowy obiekt. */
function wpisZnacznika(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return { ts: v, cena: null, kopia: null };
  if (v === true) return { ts: Date.now(), cena: null, kopia: null };
  if (v && typeof v === 'object') {
    return {
      ts: typeof v.ts === 'number' && Number.isFinite(v.ts) ? v.ts : Date.now(),
      cena: typeof v.cena === 'number' && Number.isFinite(v.cena) ? v.cena : null,
      kopia: v.kopia && typeof v.kopia === 'object' ? v.kopia : null,
    };
  }
  return null;
}

function mapaWpisow(zrodlo) {
  const out = {};
  if (!zrodlo || typeof zrodlo !== 'object') return out;
  for (const [id, v] of Object.entries(zrodlo)) {
    const w = wpisZnacznika(v);
    if (w) out[id] = w;
  }
  return out;
}

function mapaTekstow(zrodlo) {
  const out = {};
  if (!zrodlo || typeof zrodlo !== 'object') return out;
  for (const [id, v] of Object.entries(zrodlo)) if (typeof v === 'string' && v.trim()) out[id] = v;
  return out;
}

function mapaLiczb(zrodlo) {
  const out = {};
  if (!zrodlo || typeof zrodlo !== 'object') return out;
  for (const [id, v] of Object.entries(zrodlo)) if (typeof v === 'number' && Number.isFinite(v)) out[id] = v;
  return out;
}

function filtryZZapisu(z) {
  const f = FILTRY_DOMYSLNE();
  if (!z || typeof z !== 'object') return f;
  if (Array.isArray(z.oceny)) f.oceny = z.oceny.filter((k) => OCENY[k]);
  if (Array.isArray(z.dzielnice)) f.dzielnice = z.dzielnice.filter((d) => typeof d === 'string');
  else if (typeof z.dzielnica === 'string' && z.dzielnica) f.dzielnice = [z.dzielnica];  // zapis sprzed podziału
  if (typeof z.pokoje === 'string') f.pokoje = z.pokoje;
  f.nowe = z.nowe === true;
  if (typeof z.sort === 'string') f.sort = z.sort;
  return f;
}

function wczytajPamiec() {
  const p = pustaPamiec();
  const czytaj = (klucz) => {
    try {
      const raw = localStorage.getItem(klucz);
      if (!raw) return null;
      const z = JSON.parse(raw);
      return z && typeof z === 'object' ? z : null;
    } catch { return null; }
  };

  const nowy = czytaj(KLUCZ);
  const z = nowy || czytaj(KLUCZ_V1);
  if (!z) return p;

  p.ulubione = mapaWpisow(z.ulubione);
  p.ukryte = mapaWpisow(z.ukryte);
  // „obejrzane” ze starego zapisu świadomie nie stają się „otwartymi”:
  // zapalały się od samego przewinięcia, więc nic nie mówią o otwarciu ogłoszenia.
  p.otwarte = nowy ? mapaLiczb(z.otwarte) : {};
  p.status = mapaTekstow(z.status);
  p.notatki = mapaTekstow(z.notatki);
  p.motyw = ['auto', 'jasny', 'ciemny'].includes(z.motyw) ? z.motyw : 'auto';
  p.filtry = filtryZZapisu(z.filtry);
  p.deck = z.deck && typeof z.deck === 'object' ? z.deck : null;
  return p;
}

const pamiec = wczytajPamiec();

let zapisPlan = null;
function zapisDoPamieci() {
  try { localStorage.setItem(KLUCZ, JSON.stringify(pamiec)); }
  catch { /* brak miejsca albo tryb prywatny — strona ma działać dalej */ }
}
function zapisz() {
  if (zapisPlan) return;
  zapisPlan = setTimeout(() => { zapisPlan = null; zapisDoPamieci(); }, 120);
}
/** Zapis bez zwłoki — przed wyjściem ze strony i przed otwarciem ogłoszenia. */
function zapiszTeraz() {
  if (zapisPlan) { clearTimeout(zapisPlan); zapisPlan = null; }
  zapisDoPamieci();
}
window.addEventListener('pagehide', zapiszTeraz);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') zapiszTeraz(); });

/* =========================================================================
   STAN APLIKACJI
   ========================================================================= */
const stan = {
  dni: [],
  dzien: null,        // { data, podsumowanie, oferty: [] }
  oferty: [],
  wczytanoO: 0,
  widok: 'dzien',     // 'dzien' | 'ulubione' | 'ukryte'
  archiwum: new Map(),      // data -> [oferty]
  indeks: new Map(),        // id -> { dni: [daty malejąco], wersje: Map(data -> oferta) }
  archiwumStan: 'brak',     // 'brak' | 'laduje' | 'gotowe'
  deckLista: [],
  deckIndex: 0,
  cofnij: null,
};

/* =========================================================================
   MOTYW
   ========================================================================= */
const MOTYWY = {
  auto:   { glyph: '◐', opis: 'Motyw: automatyczny' },
  jasny:  { glyph: '☀', opis: 'Motyw: jasny' },
  ciemny: { glyph: '☾', opis: 'Motyw: ciemny' },
};
function ustawMotyw(m) {
  pamiec.motyw = m;
  document.documentElement.dataset.theme = m === 'jasny' ? 'light' : m === 'ciemny' ? 'dark' : 'auto';
  const btn = $('#btn-theme');
  $('#theme-glyph').textContent = MOTYWY[m].glyph;
  btn.setAttribute('aria-label', `${MOTYWY[m].opis}. Kliknij, aby zmienić.`);
  btn.title = MOTYWY[m].opis;
  zapisz();
}

/* =========================================================================
   WCZYTYWANIE DANYCH  (zawsze świeże — bez pamięci podręcznej)
   ========================================================================= */
async function pobierzJson(sciezka) {
  const url = `${sciezka}${sciezka.includes('?') ? '&' : '?'}t=${Date.now()}`;
  const odp = await fetch(url, { cache: 'no-store' });
  if (!odp.ok) throw new Error(`${sciezka}: serwer odpowiedział ${odp.status}`);
  return odp.json();
}

/** Zamienia surowy wpis z JSON-a na bezpieczny obiekt oferty (albo null). */
function normalizuj(raw, dzien = null) {
  if (!raw || typeof raw !== 'object') return null;
  const tekst = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const liczba = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  const id = tekst(raw.id);
  if (!id) return null;
  const ocena = OCENY[raw.ocena] ? raw.ocena : null;
  if (!ocena) return null;

  return {
    id,
    ocena,
    nowa: raw.nowa === true,
    miasto: tekst(raw.miasto),
    dzielnica: tekst(raw.dzielnica),
    metraz: liczba(raw.metraz),
    pokoje: liczba(raw.pokoje),
    cena: liczba(raw.cena),
    cena_poprzednia: liczba(raw.cena_poprzednia),
    cena_m2: liczba(raw.cena_m2),
    odchylenie: liczba(raw.odchylenie),
    opis: tekst(raw.opis),
    uwagi: Array.isArray(raw.uwagi) ? raw.uwagi.map(tekst).filter(Boolean) : [],
    url: bezpiecznyUrl(raw.url),
    poprzednie_id: Array.isArray(raw.poprzednie_id)
      ? [...new Set(raw.poprzednie_id.map(tekst).filter((x) => x && x !== id))]
      : [],
    pierwszy_raz: DATA_RE.test(raw.pierwszy_raz || '') ? raw.pierwszy_raz : null,
    dzien: typeof dzien === 'string' ? dzien : (DATA_RE.test(raw.dzien || '') ? raw.dzien : null),
  };
}

/** Kopia oferty zapisywana przy polubieniu / ukryciu — żeby przetrwała zniknięcie z zestawień. */
function kopiaOferty(o) {
  const k = {};
  for (const p of ['id', 'ocena', 'nowa', 'miasto', 'dzielnica', 'metraz', 'pokoje', 'cena',
    'cena_poprzednia', 'cena_m2', 'odchylenie', 'opis', 'uwagi', 'url', 'poprzednie_id', 'pierwszy_raz', 'dzien']) {
    k[p] = o[p];
  }
  return k;
}

async function wczytajWszystko({ cichoNaBledzie = false } = {}) {
  try {
    const indeks = await pobierzJson(`${DANE}index.json`);
    if (!Array.isArray(indeks)) throw new Error(`${DANE}index.json nie zawiera listy dat`);
    const dni = indeks.filter((d) => typeof d === 'string' && DATA_RE.test(d));
    if (!dni.length) throw new Error('Lista dni jest pusta');
    const poprzedniNajnowszy = stan.dni[0] || null;
    const zmienionaLista = stan.dni.join(',') !== dni.join(',');
    stan.dni = dni;
    if (zmienionaLista) { stan.archiwum.clear(); stan.indeks.clear(); stan.archiwumStan = 'brak'; }

    // Jeśli pojawił się nowy dzień, a byliśmy na dotychczas najnowszym — przeskakujemy na świeży.
    const nowyDzien = poprzedniNajnowszy && dni[0] !== poprzedniNajnowszy
      && stan.dzien && stan.dzien.data === poprzedniNajnowszy;
    const wybrany = nowyDzien ? dni[0]
      : (stan.dzien && dni.includes(stan.dzien.data) ? stan.dzien.data : dni[0]);
    await wczytajDzien(wybrany, { pierwszy: !stan.dzien });
    if (nowyDzien) pokazToast(`Są świeże oferty — ${etykietaDnia(dni[0], { krotko: true })}`);
  } catch (e) {
    if (!cichoNaBledzie) pokazBlad(e);
    else console.warn('Odświeżanie w tle nie powiodło się:', e);
  }
}

async function wczytajDzien(data, { pierwszy = false } = {}) {
  $('#state-error').hidden = true;
  if (pierwszy) $('#skeletons').hidden = false;
  try {
    const surowy = await pobierzJson(`${DANE}${encodeURIComponent(data)}.json`);
    if (!surowy || !Array.isArray(surowy.oferty)) throw new Error(`Plik dnia ${data} nie zawiera listy ofert`);
    const dzienISO = typeof surowy.data === 'string' && DATA_RE.test(surowy.data) ? surowy.data : data;
    const oferty = surowy.oferty.map((o) => normalizuj(o, dzienISO)).filter(Boolean);
    stan.dzien = {
      data: dzienISO,
      podsumowanie: typeof surowy.podsumowanie === 'string' ? surowy.podsumowanie.trim() : '',
      oferty,
    };
    stan.oferty = oferty;
    stan.wczytanoO = Date.now();
    dodajDoIndeksu(dzienISO, oferty);
    przeniesZPoprzednich(oferty);
    $('#skeletons').hidden = true;
    rysujWszystko();
  } catch (e) {
    $('#skeletons').hidden = true;
    pokazBlad(e);
  }
}

function pokazBlad(e) {
  console.error('Błąd wczytywania danych:', e);
  $('#skeletons').hidden = true;
  $('#state-error').hidden = false;
  $('#state-error-text').textContent =
    'Pliki z ofertami nie wczytały się poprawnie. Sprawdź połączenie i spróbuj jeszcze raz.';
  $('#state-error-detail').textContent = e && e.message ? `Szczegóły: ${e.message}` : '';
  $('#cards').replaceChildren();
  $('#spotlight').hidden = true;
  $('#state-empty').hidden = true;
  $('#state-all-seen').hidden = true;
  $('#hidden-note').hidden = true;
  $('#lista-meta').textContent = '';
  if (!stan.dzien) {
    $('#hero-when').textContent = 'Brak danych';
    $('#f-dzien').disabled = stan.dni.length === 0;
    for (const id of ['#btn-open-all', '#btn-open-all-mobile', '#btn-deck', '#btn-deck-mobile', '#btn-share', '#btn-share-mobile']) {
      $(id).disabled = true;
    }
    $$('#open-count, #open-count-mobile, #deck-count, #deck-count-mobile, #fav-count, #fav-count-mobile')
      .forEach((el) => { el.textContent = ''; });
  }
}

/* =========================================================================
   ARCHIWUM — wszystkie dni naraz (dla widoków „Ulubione” i „Ukryte”)
   ========================================================================= */
function dodajDoIndeksu(data, oferty) {
  stan.archiwum.set(data, oferty);
  for (const o of oferty) {
    let w = stan.indeks.get(o.id);
    if (!w) { w = { dni: [], wersje: new Map() }; stan.indeks.set(o.id, w); }
    if (!w.wersje.has(data)) {
      w.dni.push(data);
      w.dni.sort().reverse();
    }
    w.wersje.set(data, o);
  }
}

/** Najświeższa znana wersja oferty + dzień, w którym widzieliśmy ją ostatnio. */
function zIndeksu(id) {
  const w = stan.indeks.get(id);
  if (!w || !w.dni.length) return null;
  return { oferta: w.wersje.get(w.dni[0]), ostatniDzien: w.dni[0], dni: w.dni };
}

/** Wersja oferty z dnia nie późniejszego niż podany (a jeśli nie ma — najstarsza znana). */
function wersjaNaDzien(id, iso) {
  const w = stan.indeks.get(id);
  if (!w || !w.dni.length) return null;
  const d = w.dni.find((x) => x <= iso) || w.dni[w.dni.length - 1];
  return { oferta: w.wersje.get(d), dzien: d };
}

let archiwumObietnica = null;
async function zapewnijArchiwum() {
  if (stan.archiwumStan === 'gotowe') return;
  if (archiwumObietnica) return archiwumObietnica;
  stan.archiwumStan = 'laduje';
  archiwumObietnica = (async () => {
    const brakujace = stan.dni.filter((d) => !stan.archiwum.has(d));
    const kolejka = [...brakujace];
    const robotnik = async () => {
      while (kolejka.length) {
        const d = kolejka.shift();
        try {
          const surowy = await pobierzJson(`${DANE}${encodeURIComponent(d)}.json`);
          const oferty = Array.isArray(surowy && surowy.oferty)
            ? surowy.oferty.map((o) => normalizuj(o, d)).filter(Boolean) : [];
          dodajDoIndeksu(d, oferty);
          przeniesZPoprzednich(oferty);
        } catch (e) {
          console.warn(`Nie udało się wczytać dnia ${d}:`, e);
          if (!stan.archiwum.has(d)) stan.archiwum.set(d, []);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, Math.max(1, brakujace.length)) }, robotnik));
    uzupelnijStareWpisy();
    stan.archiwumStan = 'gotowe';
    archiwumObietnica = null;
  })();
  return archiwumObietnica;
}

/** Starsze serduszka i ukrycia nie mają kopii danych — odszukujemy je w archiwum. */
function uzupelnijStareWpisy() {
  let zmiana = false;
  for (const mapa of [pamiec.ulubione, pamiec.ukryte]) {
    for (const [id, wpis] of Object.entries(mapa)) {
      if (wpis.kopia && wpis.cena !== null) continue;
      const w = wersjaNaDzien(id, dzisISO(wpis.ts));
      if (!w) continue;
      if (!wpis.kopia) { wpis.kopia = kopiaOferty(w.oferta); zmiana = true; }
      if (wpis.cena === null && typeof w.oferta.cena === 'number') { wpis.cena = w.oferta.cena; zmiana = true; }
    }
  }
  if (zmiana) zapisz();
}

/** Oferta wystawiona pod nowym id przejmuje serduszko, ukrycie, status i notatkę ze starego. */
function przeniesZPoprzednich(oferty) {
  let zmiana = false;
  for (const o of oferty) {
    if (!o.poprzednie_id.length) continue;
    for (const stary of o.poprzednie_id) {
      for (const mapa of [pamiec.ulubione, pamiec.ukryte, pamiec.otwarte, pamiec.status, pamiec.notatki]) {
        if (!(stary in mapa)) continue;
        if (mapa === pamiec.otwarte) { delete mapa[stary]; zmiana = true; continue; }  // nowe ogłoszenie = jeszcze nieotwarte
        if (!(o.id in mapa)) mapa[o.id] = mapa[stary];
        delete mapa[stary];
        zmiana = true;
      }
    }
  }
  if (zmiana) zapisz();
}

/* =========================================================================
   ZNACZNIKI: ULUBIONE / UKRYTE / OTWARTE
   ========================================================================= */
function czyUlubiona(o) { return Boolean(pamiec.ulubione[typeof o === 'string' ? o : o.id]); }
function czyOtwarta(o) { return Boolean(pamiec.otwarte[typeof o === 'string' ? o : o.id]); }
function wpisUkrycia(o) { return pamiec.ukryte[typeof o === 'string' ? o : o.id] || null; }

/** Ukryta oferta, która od chwili ukrycia staniała o co najmniej 1%. */
function wracaPoSpadku(o) {
  const u = wpisUkrycia(o);
  if (!u || typeof u.cena !== 'number' || typeof o.cena !== 'number') return false;
  return o.cena <= u.cena * (1 - PROG_POWROTU);
}

/** Czy chować ją z listy dnia? Ukryta — tak, chyba że wróciła po spadku ceny. */
function czySchowana(o) { return Boolean(wpisUkrycia(o)) && !wracaPoSpadku(o); }

function ileUlubionych() { return Object.keys(pamiec.ulubione).length; }
function ileUkrytych() { return Object.keys(pamiec.ukryte).length; }

/* =========================================================================
   FILTROWANIE I SORTOWANIE (widok dnia)
   ========================================================================= */
const f = pamiec.filtry;

function filtrujBezOceny(o, { pomijajDzielnice = false } = {}) {
  if (czySchowana(o)) return false;
  if (!pomijajDzielnice && f.dzielnice.length && !f.dzielnice.includes(kluczDzielnicy(o))) return false;
  if (f.pokoje) {
    const p = Number(f.pokoje);
    if (p === 5 ? !(o.pokoje >= 5) : o.pokoje !== p) return false;
  }
  if (f.nowe && !o.nowa) return false;
  return true;
}

function filtruj(o) {
  if (!f.oceny.includes(o.ocena)) return false;
  return filtrujBezOceny(o);
}

const kluczDzielnicy = (o) => `${o.miasto || ''}|${o.dzielnica || ''}`;

const porownania = {
  ocena: (a, b) => RANGA[a.ocena] - RANGA[b.ocena] || nullNaKoniec(a.odchylenie, b.odchylenie, 1),
  'cena-rosnaco': (a, b) => nullNaKoniec(a.cena, b.cena, 1),
  'cena-malejaco': (a, b) => nullNaKoniec(a.cena, b.cena, -1),
  'm2-rosnaco': (a, b) => nullNaKoniec(a.cena_m2, b.cena_m2, 1),
  'm2-malejaco': (a, b) => nullNaKoniec(a.cena_m2, b.cena_m2, -1),
  'metraz-rosnaco': (a, b) => nullNaKoniec(a.metraz, b.metraz, 1),
  'metraz-malejaco': (a, b) => nullNaKoniec(a.metraz, b.metraz, -1),
};
/** Braki danych zawsze lądują na końcu listy, niezależnie od kierunku. */
function nullNaKoniec(a, b, kierunek) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * kierunek;
}

function widoczneOferty() {
  const lista = stan.oferty.filter(filtruj);
  lista.sort(porownania[f.sort] || porownania.ocena);
  return lista;
}

/* =========================================================================
   WIDOKI „ULUBIONE” I „UKRYTE” — ze wszystkich dni
   ========================================================================= */
/**
 * Dane do pokazania dla zapisanego id: najświeższa wersja z archiwum,
 * a gdy oferty już nigdzie nie ma — kopia zapisana przy polubieniu/ukryciu.
 */
function pozycjaZeZnacznika(id, wpis, etykietaZmiany) {
  const zArch = zIndeksu(id);
  const kopia = wpis.kopia ? normalizuj(wpis.kopia, wpis.kopia.dzien || null) : null;
  const o = (zArch && zArch.oferta) || kopia;
  if (!o) return null;

  const ostatniDzien = zArch ? zArch.ostatniDzien : (kopia ? kopia.dzien : null);
  const meta = {
    etykietaZmiany,
    ts: wpis.ts,
    ostatniDzien,
    wNajnowszym: Boolean(ostatniDzien && stan.dni.length && ostatniDzien === stan.dni[0]),
    zArchiwum: Boolean(zArch),
    zmiana: null,
    brakOdniesienia: wpis.cena === null || o.cena === null,
  };
  if (wpis.cena !== null && o.cena !== null) {
    const roznica = o.cena - wpis.cena;
    meta.zmiana = { roznica, procent: wpis.cena ? (roznica / wpis.cena) * 100 : 0 };
  }
  return { o, meta };
}

function pozycjeUlubionych() {
  return Object.entries(pamiec.ulubione)
    .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
    .map(([id, wpis]) => pozycjaZeZnacznika(id, wpis, 'Od polubienia'))
    .filter(Boolean);
}

function pozycjeUkrytych() {
  return Object.entries(pamiec.ukryte)
    .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
    .map(([id, wpis]) => {
      const p = pozycjaZeZnacznika(id, wpis, 'Od ukrycia');
      if (p) p.meta.wraca = wracaPoSpadku(p.o);
      return p;
    })
    .filter(Boolean);
}

/** Lista pozycji {o, meta} dla aktualnego widoku. */
function pozycjeWidoku() {
  if (stan.widok === 'ulubione') return pozycjeUlubionych();
  if (stan.widok === 'ukryte') return pozycjeUkrytych();
  return widoczneOferty().map((o) => ({ o, meta: null }));
}

const ofertyWidoku = () => pozycjeWidoku().map((p) => p.o);

/* =========================================================================
   RENDEROWANIE
   ========================================================================= */
function rysujWszystko() {
  rysujNaglowek();
  rysujWyborDni();
  rysujChipyOcen();
  rysujDzielnice();
  rysujPokoje();
  synchronizujFiltry();
  rysujPrzelacznikWidokow();
  rysujListe();
  rysujSpotlight();
  rysujLiczniki();
  rysujLegende();
  przywrocDeck();
}

function rysujNaglowek() {
  const d = stan.dzien;
  if (!d) return;
  $('#hero-when').textContent = etykietaDnia(d.data);
  $('#hero-summary').textContent = d.podsumowanie || '';
  $('#hero-sample').hidden = !/DANE PRZYK[ŁL]ADOWE/i.test(d.podsumowanie || '');

  const wszystkie = stan.oferty;
  const nowe = wszystkie.filter((o) => o.nowa && !czySchowana(o)).length;
  const okazje = wszystkie.filter((o) => (o.ocena === 'okazja' || o.ocena === 'spadek') && !czySchowana(o)).length;
  const otwarte = wszystkie.filter(czyOtwarta).length;

  const stats = $('#hero-stats');
  stats.replaceChildren();
  const dodaj = (n, slowo, akcent = false) => {
    const el = document.createElement('div');
    el.className = 'hero__stat' + (akcent ? ' hero__stat--accent' : '');
    const b = document.createElement('b');
    b.textContent = fmtLiczba.format(n);
    el.append(b, document.createTextNode(' ' + slowo));
    stats.append(el);
  };
  dodaj(wszystkie.length, odmiana(wszystkie.length, 'oferta', 'oferty', 'ofert'));
  if (okazje) dodaj(okazje, odmiana(okazje, 'okazja', 'okazje', 'okazji'), true);
  dodaj(nowe, odmiana(nowe, 'nowa', 'nowe', 'nowych'));
  dodaj(otwarte, odmiana(otwarte, 'otwarta', 'otwarte', 'otwartych'));
}

function rysujWyborDni() {
  const sel = $('#f-dzien');
  sel.disabled = false;
  if (sel.dataset.dni === stan.dni.join(',') && sel.value === stan.dzien.data) return;
  sel.dataset.dni = stan.dni.join(',');
  sel.replaceChildren();
  for (const d of stan.dni) {
    const opt = document.createElement('option');
    opt.value = d;
    opt.textContent = etykietaDnia(d, { krotko: true });
    sel.append(opt);
  }
  sel.value = stan.dzien.data;
}

const WIDOKI = {
  dzien:    { przycisk: '#v-dzien',    tytul: 'Oferty' },
  ulubione: { przycisk: '#v-ulubione', tytul: 'Ulubione' },
  ukryte:   { przycisk: '#v-ukryte',   tytul: 'Ukryte' },
};

function rysujPrzelacznikWidokow() {
  for (const [k, w] of Object.entries(WIDOKI)) {
    $(w.przycisk).setAttribute('aria-pressed', String(stan.widok === k));
  }
  $('#v-ulubione-n').textContent = String(ileUlubionych());
  $('#v-ukryte-n').textContent = String(ileUkrytych());

  const dzienny = stan.widok === 'dzien';
  $('#f-ocena').hidden = !dzienny;
  $('#filters').hidden = !dzienny;
  if (!dzienny) $('#filters').open = false;
  $('#oferty-h').textContent = WIDOKI[stan.widok].tytul;

  const nota = $('#view-note');
  nota.hidden = dzienny;
  if (!dzienny) {
    $('#view-note-text').textContent = stan.widok === 'ulubione'
      ? 'Wszystkie polubione oferty ze wszystkich dni — niezależnie od wybranego dnia i filtrów.'
      : 'Wszystkie ukryte oferty ze wszystkich dni — niezależnie od wybranego dnia i filtrów.';
  }
}

function pokazWidok(nowy) {
  if (!WIDOKI[nowy]) return;
  stan.widok = nowy;
  if (nowy !== 'dzien' && stan.archiwumStan !== 'gotowe') {
    rysujPrzelacznikWidokow();
    $('#cards').replaceChildren();
    $('#spotlight').hidden = true;
    $('#state-empty').hidden = true;
    $('#state-all-seen').hidden = true;
    $('#hidden-note').hidden = true;
    $('#lista-meta').textContent = 'Wczytuję archiwum…';
    $('#skeletons').hidden = false;
    zapewnijArchiwum().then(() => {
      $('#skeletons').hidden = true;
      if (stan.widok === nowy) odswiezWidok();
    });
    return;
  }
  odswiezWidok();
}

function rysujChipyOcen() {
  const box = $('#f-ocena');
  const licz = {};
  for (const o of stan.oferty) if (filtrujBezOceny(o)) licz[o.ocena] = (licz[o.ocena] || 0) + 1;

  box.replaceChildren();
  for (const k of KOLEJNOSC) {
    const info = OCENY[k];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip chip--ocena';
    btn.dataset.ocena = k;
    btn.style.setProperty('--tint', info.tint);
    btn.setAttribute('aria-pressed', String(f.oceny.includes(k)));
    const ikona = document.createElement('span');
    ikona.setAttribute('aria-hidden', 'true');
    ikona.textContent = info.ikona;
    const nazwa = document.createElement('span');
    nazwa.textContent = info.krotka;
    const n = document.createElement('span');
    n.className = 'chip__n';
    n.textContent = String(licz[k] || 0);
    btn.append(ikona, nazwa, n);
    btn.addEventListener('click', () => {
      const i = f.oceny.indexOf(k);
      if (i >= 0) f.oceny.splice(i, 1); else f.oceny.push(k);
      zapisz();
      odswiezWidok();
    });
    box.append(btn);
  }
}

/** Dzielnice jako chipy — można wybrać kilka naraz. */
function rysujDzielnice() {
  const box = $('#f-dzielnice');
  const mapa = new Map();
  for (const o of stan.oferty) {
    if (!o.dzielnica && !o.miasto) continue;
    const klucz = kluczDzielnicy(o);
    const nazwa = [o.miasto, o.dzielnica].filter(Boolean).join(' · ');
    const pasuje = f.oceny.includes(o.ocena) && filtrujBezOceny(o, { pomijajDzielnice: true });
    const biez = mapa.get(klucz) || { nazwa, n: 0 };
    if (pasuje) biez.n += 1;
    mapa.set(klucz, biez);
  }
  const pozycje = [...mapa.entries()].sort((a, b) => a[1].nazwa.localeCompare(b[1].nazwa, 'pl'));

  // zapomnij o dzielnicach, których w tym dniu nie ma
  const dostepne = new Set(pozycje.map(([k]) => k));
  const przefiltrowane = f.dzielnice.filter((k) => dostepne.has(k));
  if (przefiltrowane.length !== f.dzielnice.length) f.dzielnice = przefiltrowane;

  box.replaceChildren();
  const wszystkie = document.createElement('button');
  wszystkie.type = 'button';
  wszystkie.className = 'chip chip--dz';
  wszystkie.id = 'f-dzielnice-all';
  wszystkie.textContent = 'Wszystkie';
  wszystkie.setAttribute('aria-pressed', String(f.dzielnice.length === 0));
  wszystkie.addEventListener('click', () => { f.dzielnice = []; zapisz(); odswiezWidok(); });
  box.append(wszystkie);

  for (const [klucz, { nazwa, n }] of pozycje) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip chip--dz';
    btn.dataset.dzielnica = klucz;
    btn.setAttribute('aria-pressed', String(f.dzielnice.includes(klucz)));
    const t = document.createElement('span');
    t.textContent = nazwa;
    const c = document.createElement('span');
    c.className = 'chip__n';
    c.textContent = String(n);
    btn.append(t, c);
    btn.addEventListener('click', () => {
      const i = f.dzielnice.indexOf(klucz);
      if (i >= 0) f.dzielnice.splice(i, 1); else f.dzielnice.push(klucz);
      zapisz();
      odswiezWidok();
    });
    box.append(btn);
  }
}

function rysujPokoje() {
  const sel = $('#f-pokoje');
  const obecne = new Set(stan.oferty.map((o) => o.pokoje).filter((p) => p !== null));
  sel.replaceChildren();
  const pusta = document.createElement('option');
  pusta.value = '';
  pusta.textContent = 'Dowolnie';
  sel.append(pusta);
  for (const p of [1, 2, 3, 4, 5]) {
    const pasuje = p === 5 ? [...obecne].some((x) => x >= 5) : obecne.has(p);
    if (!pasuje) continue;
    const opt = document.createElement('option');
    opt.value = String(p);
    opt.textContent = p === 5 ? '5 i więcej' : pokojeSlowo(p);
    sel.append(opt);
  }
  sel.value = [...sel.options].some((o) => o.value === f.pokoje) ? f.pokoje : (f.pokoje = '', '');
}

function synchronizujFiltry() {
  $('#f-sort').value = f.sort;
  $('#f-nowe').setAttribute('aria-pressed', String(f.nowe));

  const aktywne = liczbaAktywnychFiltrow();
  const licznik = $('#filters-count');
  licznik.hidden = aktywne === 0;
  licznik.textContent = String(aktywne);
  licznik.setAttribute('aria-label', `aktywne filtry: ${aktywne}`);
}

function liczbaAktywnychFiltrow() {
  const dom = FILTRY_DOMYSLNE();
  let n = 0;
  if ([...f.oceny].sort().join() !== dom.oceny.sort().join()) n++;
  if (f.dzielnice.length) n++;
  if (f.pokoje) n++;
  if (f.nowe) n++;
  if (f.sort !== dom.sort) n++;
  return n;
}

/* ---------- pojedyncza karta ---------- */
const tpl = $('#tpl-card');

function budujKarte(o, { wDecku = false, meta = null } = {}) {
  const el = tpl.content.firstElementChild.cloneNode(true);
  const info = OCENY[o.ocena];
  el.dataset.id = o.id;
  el.style.setProperty('--tint', info.tint);
  el.style.setProperty('--tint-soft', info.soft);

  const badge = $('.badge', el);
  const bi = document.createElement('span');
  bi.setAttribute('aria-hidden', 'true');
  bi.textContent = info.ikona;
  badge.append(bi, document.createTextNode(info.nazwa));

  $('.chip--new', el).hidden = !o.nowa;

  // „od X dni” z pola pierwszy_raz
  const since = $('.chip--since', el);
  const dni = o.pierwszy_raz && o.dzien ? roznicaDni(o.pierwszy_raz, o.dzien) : null;
  if (dni !== null && dni >= 0) {
    since.hidden = false;
    since.textContent = dni === 0 ? '🗓 pierwszy dzień' : `🗓 od ${dniSlowo(dni)}`;
    since.title = `Pierwszy raz w zestawieniu: ${etykietaDnia(o.pierwszy_raz, { krotko: true })}`;
  }

  const otwarta = czyOtwarta(o);
  $('.chip--open', el).hidden = !otwarta || wDecku;
  el.classList.toggle('card--open', otwarta && !wDecku);

  const wrocila = wracaPoSpadku(o);
  $('.chip--back', el).hidden = !wrocila;

  const like = $('.card__like', el);
  const lubi = czyUlubiona(o);
  like.setAttribute('aria-pressed', String(lubi));
  like.setAttribute('aria-label', lubi ? 'Usuń z ulubionych' : 'Podoba się');
  like.textContent = lubi ? '♥' : '♡';
  like.addEventListener('click', () => przelaczUlubione(o));

  const miejsce = [o.miasto, o.dzielnica].filter(Boolean).join(' · ');
  $('.card__place', el).textContent = miejsce;

  const teraz = $('.card__price-now', el);
  teraz.textContent = o.cena !== null ? fmtCena.format(o.cena) : 'Cena nieznana';
  if (o.cena_poprzednia !== null && o.cena !== null && o.cena_poprzednia > o.cena) {
    const was = $('.card__price-was', el);
    was.hidden = false;
    was.textContent = fmtCena.format(o.cena_poprzednia);
    const drop = $('.card__price-drop', el);
    drop.hidden = false;
    const proc = ((o.cena - o.cena_poprzednia) / o.cena_poprzednia) * 100;
    drop.textContent = `−${fmtProcent.format(Math.abs(proc))}%`;
    drop.setAttribute('aria-label', `cena niższa o ${fmtProcent.format(Math.abs(proc))} procent`);
  } else if (o.cena_poprzednia !== null && o.cena !== null) {
    const was = $('.card__price-was', el);
    was.hidden = false;
    was.textContent = fmtCena.format(o.cena_poprzednia);
  }

  const facts = $('.card__facts', el);
  const fakt = (wartosc, etykieta) => {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = wartosc;
    li.append(b);
    if (etykieta) li.append(document.createTextNode(' ' + etykieta));
    facts.append(li);
  };
  if (o.metraz !== null) fakt(`${fmtMetraz.format(o.metraz)} m²`);
  if (o.pokoje !== null) fakt(String(o.pokoje), odmiana(o.pokoje, 'pokój', 'pokoje', 'pokoi'));
  if (o.cena_m2 !== null) fakt(`${fmtLiczba.format(o.cena_m2)} zł`, 'za m²');

  const niepewna = o.uwagi.some((u) => /mediana\s+niepewna/i.test(u));
  if (o.odchylenie !== null) {
    const box = $('.card__median', el);
    box.hidden = false;
    const bar = $('.median__bar', el);
    const szer = Math.min(Math.abs(o.odchylenie) / 30, 1) * 50;
    const ponizej = o.odchylenie < 0;
    bar.classList.add(ponizej ? 'median__bar--below' : 'median__bar--above');
    if (niepewna) bar.classList.add('median__bar--weak');
    requestAnimationFrame(() => { bar.style.width = `${szer}%`; });
    const label = $('.median__label', el);
    label.classList.add(ponizej ? 'median__label--below' : 'median__label--above');
    // Pusta dzielnica znaczy, że porównujemy do mediany całego miasta.
    const zrodlo = o.dzielnica ? 'mediany dzielnicy' : 'mediany miasta';
    if (Math.abs(o.odchylenie) < 0.5) {
      label.textContent = `Dokładnie w ${zrodlo.replace('mediany', 'medianie')}`;
    } else {
      const mocne = document.createElement('b');
      mocne.textContent = `${fmtProcent.format(Math.abs(o.odchylenie))}%`;
      label.append(mocne, document.createTextNode(` ${ponizej ? 'poniżej' : 'powyżej'} ${zrodlo}`));
    }
    if (niepewna) {
      const sz = document.createElement('span');
      sz.className = 'median__guess';
      sz.textContent = ' · szacunkowo';
      label.append(sz);
    }
  }

  $('.card__desc', el).textContent = o.opis || '';

  const notes = $('.card__notes', el);
  for (const u of o.uwagi) {
    // „mediana niepewna” jest już opisana przy pasku — nie powtarzamy jej
    if (niepewna && o.odchylenie !== null && /mediana\s+niepewna/i.test(u)) continue;
    const li = document.createElement('li');
    li.textContent = u;
    notes.append(li);
  }

  if (meta) rysujMetaKarty(el, o, meta);

  const open = $('.btn--open', el);
  if (o.url) {
    open.href = o.url;                       // pełny adres, bez skracania
    open.textContent = 'Otwórz ofertę';
    open.setAttribute('aria-label', `Otwórz ofertę w nowej karcie: ${miejsce || o.id}`);
    open.addEventListener('click', () => oznaczOtwarta(o.id));
  } else {
    open.removeAttribute('href');
    open.setAttribute('aria-disabled', 'true');
    open.textContent = 'Brak poprawnego linku';
  }

  const hide = $('.card__hide', el);
  hide.textContent = etykietaUkrycia(o);
  hide.addEventListener('click', () => przelaczUkrycie(o));

  return el;
}

/** Podpis przycisku ukrywania zależy od tego, w jakim stanie jest oferta. */
function etykietaUkrycia(o) {
  if (!wpisUkrycia(o)) return 'Ukryj';
  return wracaPoSpadku(o) ? 'Ukryj ponownie' : 'Przywróć';
}

/** Dolna belka karty w widokach „Ulubione” i „Ukryte”. */
function rysujMetaKarty(el, o, meta) {
  const box = $('.card__meta', el);
  box.hidden = false;

  const kiedy = $('.card__meta-seen', el);
  if (meta.ostatniDzien) {
    kiedy.textContent = meta.wNajnowszym
      ? `W ostatnim zestawieniu (${etykietaDnia(meta.ostatniDzien, { krotko: true })}).`
      : `Ostatnio w zestawieniu: ${etykietaDnia(meta.ostatniDzien, { krotko: true })} — nie ma jej w ostatnim zestawieniu.`;
    kiedy.classList.toggle('card__meta-seen--out', !meta.wNajnowszym);
  } else {
    kiedy.textContent = 'Nie znaleźliśmy jej w żadnym zestawieniu — pokazujemy zapisaną kopię.';
    kiedy.classList.add('card__meta-seen--out');
  }

  const cena = $('.card__meta-price', el);
  if (meta.zmiana) {
    const { roznica, procent } = meta.zmiana;
    if (Math.abs(roznica) < 1) {
      cena.textContent = `${meta.etykietaZmiany}: cena bez zmian.`;
    } else {
      const znak = roznica < 0 ? '−' : '+';
      cena.textContent = `${meta.etykietaZmiany}: ${znak}${fmtCena.format(Math.abs(roznica))} (${znak}${fmtProcent.format(Math.abs(procent))}%).`;
      cena.classList.add(roznica < 0 ? 'card__meta-price--down' : 'card__meta-price--up');
    }
  } else {
    cena.textContent = `${meta.etykietaZmiany}: nie znamy ceny z tamtej chwili.`;
  }
}

/* ---------- lista ---------- */
function rysujListe() {
  const pozycje = pozycjeWidoku();
  const box = $('#cards');
  box.replaceChildren();

  const frag = document.createDocumentFragment();
  pozycje.forEach(({ o, meta }, i) => {
    const karta = budujKarte(o, { meta });
    karta.style.animationDelay = `${Math.min(i, 12) * 22}ms`;
    frag.append(karta);
  });
  box.append(frag);

  const bylBlad = !$('#state-error').hidden;
  $('#state-empty').hidden = pozycje.length > 0 || bylBlad;
  if (!pozycje.length && !bylBlad) {
    $('#state-empty-text').textContent =
      stan.widok === 'ulubione' ? 'Nie ma jeszcze polubionych ofert. Kliknijcie serduszko przy ofercie, która Wam się spodoba.'
      : stan.widok === 'ukryte' ? 'Nie ma ukrytych ofert.'
      : stan.oferty.length === 0 ? 'Tego dnia nie ma żadnych ofert. Zajrzyjcie do archiwum.'
      : 'Żadna oferta nie pasuje do wybranych filtrów.';
    $('#state-empty-reset').hidden = stan.widok !== 'dzien';
  }

  const dzienny = stan.widok === 'dzien';
  const naDzien = stan.oferty.filter((o) => !czySchowana(o));
  const wszystkoOtwarte = dzienny && naDzien.length > 0 && naDzien.every(czyOtwarta);
  $('#state-all-seen').hidden = !wszystkoOtwarte;

  const schowane = stan.oferty.filter((o) => czySchowana(o)).length;
  const note = $('#hidden-note');
  note.hidden = !dzienny || schowane === 0;
  if (!note.hidden) {
    $('#hidden-note-text').textContent = `Ukrytych ofert z tego dnia: ${schowane}.`;
  }

  const meta = $('#lista-meta');
  if (!dzienny) {
    meta.textContent = pozycje.length ? ofertySlowo(pozycje.length) : '';
  } else {
    meta.textContent = pozycje.length
      ? `${ofertySlowo(pozycje.length)}${pozycje.length !== stan.oferty.length ? ` z ${stan.oferty.length}` : ''}`
      : '';
  }
}

/* ---------- pasek „warto zobaczyć” ---------- */
function rysujSpotlight() {
  const sekcja = $('#spotlight');
  const rail = $('#spotlight-rail');
  if (stan.widok !== 'dzien') { sekcja.hidden = true; return; }

  const kandydaci = stan.oferty
    .filter((o) => !czySchowana(o) && ['spadek', 'okazja', 'ciekawa'].includes(o.ocena))
    .sort(porownania.ocena)
    .slice(0, 5);

  if (kandydaci.length === 0) { sekcja.hidden = true; return; }
  sekcja.hidden = false;
  rail.replaceChildren();

  for (const o of kandydaci) {
    const info = OCENY[o.ocena];
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile';
    tile.style.setProperty('--tint', info.tint);

    const badge = document.createElement('span');
    badge.className = 'tile__badge';
    badge.textContent = `${info.ikona} ${info.nazwa}`;

    const cena = document.createElement('span');
    cena.className = 'tile__price';
    cena.textContent = o.cena !== null ? fmtCena.format(o.cena) : '—';

    const miejsce = document.createElement('span');
    miejsce.className = 'tile__place';
    miejsce.textContent = [o.miasto, o.dzielnica].filter(Boolean).join(' · ') || 'Lokalizacja nieznana';

    const fakty = document.createElement('span');
    fakty.className = 'tile__facts';
    fakty.textContent = [
      o.metraz !== null ? `${fmtMetraz.format(o.metraz)} m²` : null,
      o.pokoje !== null ? pokojeSlowo(o.pokoje) : null,
      o.odchylenie !== null ? `${o.odchylenie < 0 ? '−' : '+'}${fmtProcent.format(Math.abs(o.odchylenie))}% do mediany` : null,
    ].filter(Boolean).join(' · ');

    tile.append(badge, cena, miejsce, fakty);
    tile.setAttribute('aria-label', `Przejdź do oferty: ${miejsce.textContent}, ${cena.textContent}`);
    tile.addEventListener('click', () => przejdzDoOferty(o));
    rail.append(tile);
  }
}

function przejdzDoOferty(o) {
  let karta = $(`.card[data-id="${CSS.escape(o.id)}"]`, $('#cards'));
  if (!karta) {                       // odsłoń ją, jeśli filtry ją chowają
    stan.widok = 'dzien';
    if (!f.oceny.includes(o.ocena)) f.oceny.push(o.ocena);
    f.dzielnice = []; f.pokoje = ''; f.nowe = false;
    zapisz();
    odswiezWidok();
    karta = $(`.card[data-id="${CSS.escape(o.id)}"]`, $('#cards'));
  }
  if (!karta) return;
  karta.scrollIntoView({ behavior: ruchDozwolony() ? 'smooth' : 'auto', block: 'center' });
  karta.classList.remove('card--flash');
  void karta.offsetWidth;
  karta.classList.add('card--flash');
}

function ruchDozwolony() { return !window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

/* ---------- liczniki na przyciskach ---------- */
/** Co dokładnie otworzy przycisk „Otwórz…”. Domyślnie tylko jeszcze nieotwarte. */
function planOtwarcia() {
  const zLinkiem = ofertyWidoku().filter((o) => o.url);
  const nieotwarte = zLinkiem.filter((o) => !czyOtwarta(o));
  if (!zLinkiem.length) return { lista: [], etykieta: 'Otwórz wszystkie', pozostale: 0 };
  if (!nieotwarte.length) return { lista: zLinkiem, etykieta: 'Otwórz ponownie', pozostale: 0 };
  return {
    lista: nieotwarte,
    etykieta: nieotwarte.length === zLinkiem.length ? 'Otwórz wszystkie' : 'Otwórz nieotwarte',
    pozostale: zLinkiem.length - nieotwarte.length,
  };
}

function rysujLiczniki() {
  const pozycje = pozycjeWidoku();
  const plan = planOtwarcia();
  const nap = (sel, n) => $$(sel).forEach((el) => { el.textContent = n ? `(${n})` : ''; });
  nap('#open-count, #open-count-mobile', plan.lista.length);
  nap('#deck-count, #deck-count-mobile', pozycje.length);
  nap('#fav-count, #fav-count-mobile', ileUlubionych());

  $('#open-label').textContent = plan.etykieta;
  for (const id of ['#btn-open-all', '#btn-open-all-mobile']) $(id).disabled = plan.lista.length === 0;
  for (const id of ['#btn-deck', '#btn-deck-mobile']) $(id).disabled = pozycje.length === 0;
  $('#btn-share').disabled = ileUlubionych() === 0;
  $('#btn-share-mobile').disabled = ileUlubionych() === 0;
  const opis = `${plan.etykieta} w nowych kartach: ${plan.lista.length}`;
  $('#btn-open-all').setAttribute('aria-label', opis);
  $('#btn-open-all-mobile').setAttribute('aria-label', opis);
}

function rysujLegende() {
  const el = $('#footer-legend');
  el.replaceChildren();
  for (const k of KOLEJNOSC) {
    const s = document.createElement('span');
    s.textContent = `${OCENY[k].ikona} ${OCENY[k].nazwa}`;
    el.append(s);
  }
}

/** Lekkie odświeżenie po zmianie filtrów / zaznaczeń. */
function odswiezWidok() {
  rysujChipyOcen();
  rysujDzielnice();
  synchronizujFiltry();
  rysujPrzelacznikWidokow();
  rysujListe();
  rysujSpotlight();
  rysujLiczniki();
  rysujNaglowek();
}

/* =========================================================================
   ULUBIONE / UKRYTE / OTWARTE
   ========================================================================= */
/** Odświeża serduszko na karcie bez przerysowywania całej listy. */
function aktualizujSerduszko(id) {
  const karta = $(`.card[data-id="${CSS.escape(id)}"]`, $('#cards'));
  if (!karta) return false;
  const like = $('.card__like', karta);
  const lubi = czyUlubiona(id);
  like.setAttribute('aria-pressed', String(lubi));
  like.setAttribute('aria-label', lubi ? 'Usuń z ulubionych' : 'Podoba się');
  like.textContent = lubi ? '♥' : '♡';
  return true;
}

function przelaczUlubione(o) {
  const id = typeof o === 'string' ? o : o.id;
  const oferta = typeof o === 'string' ? null : o;
  const bylo = czyUlubiona(id);
  const poprzedni = pamiec.ulubione[id] || null;

  const zastosuj = (wlacz) => {
    if (wlacz) {
      pamiec.ulubione[id] = poprzedni || {
        ts: Date.now(),
        cena: oferta ? oferta.cena : null,
        kopia: oferta ? kopiaOferty(oferta) : null,
      };
    } else {
      delete pamiec.ulubione[id];
    }
    zapisz();
    if (stan.widok !== 'dzien' || !aktualizujSerduszko(id)) odswiezWidok();
    else { rysujLiczniki(); rysujPrzelacznikWidokow(); }
    odswiezDeck();
  };

  zastosuj(!bylo);
  pokazToast(bylo ? 'Usunięto z ulubionych' : 'Dodano do ulubionych ❤️', () => zastosuj(bylo));
}

function przelaczUkrycie(o, { poCichu = false } = {}) {
  const id = typeof o === 'string' ? o : o.id;
  const oferta = typeof o === 'string' ? null : o;
  const poprzedni = pamiec.ukryte[id] ? { ...pamiec.ukryte[id] } : null;
  const wracala = oferta ? wracaPoSpadku(oferta) : false;

  // bez wpisu → ukryj; wróciła po spadku → ukryj ponownie (z nową ceną); w przeciwnym razie → przywróć
  const akcja = !poprzedni ? 'ukryj' : (wracala ? 'ukryj-ponownie' : 'przywroc');

  const zastosuj = (wpis) => {
    if (wpis) pamiec.ukryte[id] = wpis; else delete pamiec.ukryte[id];
    zapisz();
    if (!poCichu) { odswiezWidok(); odswiezDeck(); }
  };

  const nowy = akcja === 'przywroc' ? null : {
    ts: Date.now(),
    cena: oferta && oferta.cena !== null ? oferta.cena : (poprzedni ? poprzedni.cena : null),
    kopia: oferta ? kopiaOferty(oferta) : (poprzedni ? poprzedni.kopia : null),
  };
  zastosuj(nowy);

  const tekst = akcja === 'przywroc' ? 'Przywrócono ofertę'
    : akcja === 'ukryj-ponownie' ? 'Ukryto ponownie — zapamiętaliśmy nową cenę'
    : 'Ukryto ofertę';
  if (!poCichu) pokazToast(tekst, () => zastosuj(poprzedni));
  return { akcja, cofnij: () => zastosuj(poprzedni) };
}

/** „Otwarta” zapala się wyłącznie po otwarciu ogłoszenia — nigdy po przewinięciu. */
function oznaczOtwarta(id, { odswiez = true, natychmiast = true } = {}) {
  if (pamiec.otwarte[id]) { if (natychmiast) zapiszTeraz(); return; }
  pamiec.otwarte[id] = Date.now();
  if (natychmiast) zapiszTeraz();   // przejście do ogłoszenia nie może zgubić zapisu
  else zapisz();
  if (odswiez) {
    const karta = $(`.card[data-id="${CSS.escape(id)}"]`, $('#cards'));
    if (karta) {
      karta.classList.add('card--open');
      const chip = $('.chip--open', karta);
      if (chip) chip.hidden = false;
    }
    rysujNaglowek();
    rysujLiczniki();
    const naDzien = stan.oferty.filter((o) => !czySchowana(o));
    $('#state-all-seen').hidden = !(stan.widok === 'dzien' && naDzien.length && naDzien.every(czyOtwarta));
  }
}

/* =========================================================================
   TOAST Z COFNIĘCIEM
   ========================================================================= */
let toastTimer = null;
function pokazToast(tekst, akcja, etykieta = 'Cofnij') {
  const toast = $('#toast');
  $('#toast-text').textContent = tekst;
  const btn = $('#toast-undo');
  btn.hidden = !akcja;
  btn.textContent = etykieta;
  stan.cofnij = akcja || null;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; stan.cofnij = null; }, 5200);
}
$('#toast-undo').addEventListener('click', () => {
  const akcja = stan.cofnij;
  $('#toast').hidden = true;
  stan.cofnij = null;
  clearTimeout(toastTimer);
  if (akcja) akcja();
});

/* =========================================================================
   OTWIERANIE WIELU KART
   ========================================================================= */
let doOtwarcia = [];

function otworzListe(lista, { reszta = null } = {}) {
  const zablokowane = [];
  let otwarte = 0;
  for (let i = 0; i < lista.length; i++) {
    const o = lista[i];
    if (!o.url) continue;
    // Bez opcji "noopener": z nią window.open zawsze zwraca null
    // i nie dałoby się odróżnić sukcesu od blokady przeglądarki.
    const w = window.open(o.url, '_blank');
    if (w) {
      try { w.opener = null; } catch { /* część przeglądarek nie pozwala — trudno */ }
      oznaczOtwarta(o.id, { odswiez: false, natychmiast: false });
      otwarte++;
    } else {
      zablokowane.push(...lista.slice(i).filter((x) => x.url));
      break;
    }
  }
  zapiszTeraz();
  rysujListe();
  rysujNaglowek();
  rysujLiczniki();

  if (zablokowane.length) {
    doOtwarcia = zablokowane;
    pokazBlokade(otwarte, zablokowane.length);
  } else if (otwarte) {
    const tekst = `Otwarto ${otwarte} ${odmiana(otwarte, 'kartę', 'karty', 'kart')}`;
    if (reszta && reszta.length) {
      pokazToast(tekst, () => otworzListe(reszta), `Otwórz też otwarte wcześniej (${reszta.length})`);
    } else {
      pokazToast(tekst);
    }
  }
}

function otworzZPlanu() {
  const plan = planOtwarcia();
  if (!plan.lista.length) return;
  // to, co przycisk świadomie pomija — można dootwierać jednym kliknięciem z toasta
  const pominiete = ofertyWidoku().filter((o) => o.url && !plan.lista.includes(o));
  otworzListe(plan.lista, { reszta: pominiete });
}

function pokazBlokade(otwarte, ile) {
  $('#blocked-text').textContent = otwarte
    ? `Udało się otworzyć ${otwarte} ${odmiana(otwarte, 'kartę', 'karty', 'kart')}, a przy kolejnej przeglądarka powiedziała „dość”. Zostało ${ile}.`
    : `Przeglądarka nie pozwoliła otworzyć ani jednej karty. Czeka ${ile} ${odmiana(ile, 'oferta', 'oferty', 'ofert')}.`;
  $('#blocked-retry').textContent = `Otwórz pozostałe (${ile})`;
  $('#blocked').hidden = false;
  $('#blocked-retry').focus();
}

$('#blocked-retry').addEventListener('click', () => {
  const lista = doOtwarcia;
  doOtwarcia = [];
  $('#blocked').hidden = true;
  otworzListe(lista);
});
$('#blocked-close').addEventListener('click', () => { $('#blocked').hidden = true; });
$('#blocked-deck').addEventListener('click', () => {
  const lista = doOtwarcia.length ? doOtwarcia.map((o) => ({ o, meta: null })) : pozycjeWidoku();
  doOtwarcia = [];
  $('#blocked').hidden = true;
  otworzDeck(lista);
});
$('#blocked').addEventListener('click', (e) => { if (e.target.id === 'blocked') $('#blocked').hidden = true; });

/* =========================================================================
   WYSYŁANIE ULUBIONYCH
   ========================================================================= */
function opisOferty(o) {
  const czesci = [
    [o.miasto, o.dzielnica].filter(Boolean).join(', '),
    o.metraz !== null ? `${fmtMetraz.format(o.metraz)} m²` : null,
    o.pokoje !== null ? pokojeSlowo(o.pokoje) : null,
    o.cena !== null ? fmtCena.format(o.cena) : null,
  ].filter(Boolean);
  return czesci.join(' · ') || o.id;
}

async function wyslijUlubione() {
  if (!ileUlubionych()) { pokazToast('Nie ma jeszcze ulubionych ofert.'); return; }
  await zapewnijArchiwum();
  const lista = pozycjeUlubionych().map((p) => p.o).filter((o) => o.url);
  if (!lista.length) { pokazToast('Ulubione oferty nie mają poprawnych linków.'); return; }
  const naglowek = `Ulubione mieszkania (${lista.length})`;
  const tresc = `${naglowek}\n\n` + lista.map((o) => `${opisOferty(o)}\n${o.url}`).join('\n\n');

  // Na telefonie systemowe udostępnianie, na komputerze zwykłe kopiowanie.
  const dotykowy = window.matchMedia('(pointer: coarse)').matches;
  if (dotykowy && navigator.share) {
    try {
      await navigator.share({ title: naglowek, text: tresc });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;    // użytkownik zrezygnował
      // inny błąd — spróbuj schowka
    }
  }
  if (await skopiuj(tresc)) {
    pokazToast(`Skopiowano ${lista.length} ${odmiana(lista.length, 'ofertę', 'oferty', 'ofert')} do schowka 📋`);
  } else if (navigator.share) {
    try { await navigator.share({ title: naglowek, text: tresc }); }
    catch { pokazToast('Nie udało się wysłać ani skopiować listy.'); }
  } else {
    pokazToast('Nie udało się skopiować — zaznacz linki ręcznie.');
  }
}

async function skopiuj(tekst) {
  try {
    await navigator.clipboard.writeText(tekst);
    return true;
  } catch { /* brak uprawnień albo starsza przeglądarka */ }
  const ta = document.createElement('textarea');
  ta.value = tekst;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-1000px;left:0;opacity:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand && document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

/* =========================================================================
   TRYB „PRZEGLĄDAJ PO KOLEI”
   ========================================================================= */
const deck = $('#deck');
const track = $('#deck-track');
let deckAktywny = false;
let ostatnieOgnisko = null;

function otworzDeck(pozycje, index = 0) {
  const dane = pozycje && pozycje.length ? pozycje : pozycjeWidoku();
  if (!dane.length) { pokazToast('Nie ma ofert do przeglądania.'); return; }
  stan.deckLista = dane;
  stan.deckIndex = Math.min(Math.max(index, 0), dane.length - 1);
  ostatnieOgnisko = document.activeElement;

  track.replaceChildren();
  for (const { o, meta } of dane) {
    const slide = document.createElement('div');
    slide.className = 'deck__slide';
    slide.dataset.id = o.id;
    slide.append(budujKarte(o, { wDecku: true, meta }));
    track.append(slide);
  }

  deck.hidden = false;
  deckAktywny = true;
  document.body.style.overflow = 'hidden';
  aktualizujDeck();                 // od razu, nie czekając na klatkę
  requestAnimationFrame(() => {
    track.scrollLeft = stan.deckIndex * track.clientWidth;
    $('#deck-open').focus({ preventScroll: true });
  });
}

function zamknijDeck() {
  deckAktywny = false;
  deck.hidden = true;
  document.body.style.overflow = '';
  pamiec.deck = null;
  zapisz();
  odswiezWidok();
  if (ostatnieOgnisko && ostatnieOgnisko.isConnected) ostatnieOgnisko.focus({ preventScroll: true });
}

function aktualizujDeck() {
  const n = stan.deckLista.length;
  if (!n) return;
  const poz = stan.deckLista[stan.deckIndex];
  if (!poz) return;
  const o = poz.o;
  $('#deck-counter').textContent = `${stan.deckIndex + 1} / ${n}`;
  $('#deck-progress').style.width = `${((stan.deckIndex + 1) / n) * 100}%`;

  const lubi = czyUlubiona(o);
  const like = $('#deck-like');
  like.setAttribute('aria-pressed', String(lubi));
  like.setAttribute('aria-label', lubi ? 'Usuń z ulubionych' : 'Podoba się');
  like.textContent = lubi ? '❤️' : '🤍';

  const hide = $('#deck-hide');
  const ukryta = Boolean(wpisUkrycia(o));
  hide.classList.toggle('is-on', ukryta && !wracaPoSpadku(o));
  hide.setAttribute('aria-label', etykietaUkrycia(o));
  hide.textContent = ukryta && !wracaPoSpadku(o) ? '↩️' : '🚫';

  const open = $('#deck-open');
  if (o.url) {
    open.href = o.url;
    open.removeAttribute('aria-disabled');
    open.textContent = 'Otwórz ofertę';
  } else {
    open.removeAttribute('href');
    open.setAttribute('aria-disabled', 'true');
    open.textContent = 'Brak poprawnego linku';
  }

  $('#deck-prev').disabled = stan.deckIndex === 0;
  $('#deck-next').disabled = stan.deckIndex === n - 1;

  zapiszDeck();
}

let przewijamySami = 0;
function idzDo(i) {
  const n = stan.deckLista.length;
  const cel = Math.min(Math.max(i, 0), n - 1);
  const plynnie = ruchDozwolony();
  przewijamySami = Date.now() + (plynnie ? 700 : 50);   // nie licz pozycji w trakcie animacji
  track.scrollTo({ left: cel * track.clientWidth, behavior: plynnie ? 'smooth' : 'auto' });
  stan.deckIndex = cel;
  aktualizujDeck();
}

let deckRaf = null;
track.addEventListener('scroll', () => {
  if (deckRaf || Date.now() < przewijamySami) return;
  deckRaf = requestAnimationFrame(() => {
    deckRaf = null;
    const szer = track.clientWidth || 1;
    const i = Math.round(track.scrollLeft / szer);
    if (i !== stan.deckIndex && i >= 0 && i < stan.deckLista.length) {
      stan.deckIndex = i;
      aktualizujDeck();
    }
  });
}, { passive: true });

function odswiezDeck() {
  if (!deckAktywny) return;
  const poz = stan.deckLista[stan.deckIndex];
  if (!poz) return;
  const slide = track.children[stan.deckIndex];
  if (slide) slide.replaceChildren(budujKarte(poz.o, { wDecku: true, meta: poz.meta }));
  aktualizujDeck();
}

function zapiszDeck() {
  if (!deckAktywny || !stan.dzien) return;
  const poz = stan.deckLista[stan.deckIndex];
  pamiec.deck = { dzien: stan.dzien.data, widok: stan.widok, id: poz ? poz.o.id : null, ts: Date.now() };
  zapisz();
}

/** Po powrocie z ogłoszenia wracamy dokładnie tam, gdzie byliśmy. */
function przywrocDeck() {
  const z = pamiec.deck;
  if (!z || deckAktywny || !stan.dzien) return;
  if (z.dzien !== stan.dzien.data || (z.widok || 'dzien') !== stan.widok) { pamiec.deck = null; zapisz(); return; }
  if (Date.now() - (z.ts || 0) > 24 * 3600 * 1000) { pamiec.deck = null; zapisz(); return; }
  const pozycje = pozycjeWidoku();
  const i = pozycje.findIndex((p) => p.o.id === z.id);
  if (i < 0) { pamiec.deck = null; zapisz(); return; }
  otworzDeck(pozycje, i);
}

/** Ukrycie w trybie „po kolei” przesuwa od razu na następną ofertę — z cofnięciem. */
function ukryjWDecku() {
  const poz = stan.deckLista[stan.deckIndex];
  if (!poz) return;
  const skad = stan.deckIndex;
  const wynik = przelaczUkrycie(poz.o, { poCichu: true });

  const cofnij = () => {
    wynik.cofnij();
    stan.deckIndex = Math.min(skad, stan.deckLista.length - 1);
    idzDo(stan.deckIndex);
    odswiezDeck();
    odswiezWidok();
  };

  if (wynik.akcja === 'przywroc') {
    odswiezDeck();
    odswiezWidok();
    pokazToast('Przywrócono ofertę', cofnij);
    return;
  }

  const ostatnia = skad >= stan.deckLista.length - 1;
  if (!ostatnia) {
    idzDo(skad + 1);
    const slide = track.children[skad];
    if (slide) slide.replaceChildren(budujKarte(poz.o, { wDecku: true, meta: poz.meta }));
  } else {
    odswiezDeck();
  }
  odswiezWidok();
  pokazToast(ostatnia ? 'Ukryto ofertę — to była ostatnia' : 'Ukryto ofertę — przechodzę dalej', cofnij);
}

$('#deck-close').addEventListener('click', zamknijDeck);
$('#deck-prev').addEventListener('click', () => idzDo(stan.deckIndex - 1));
$('#deck-next').addEventListener('click', () => idzDo(stan.deckIndex + 1));
$('#deck-like').addEventListener('click', () => {
  const poz = stan.deckLista[stan.deckIndex];
  if (poz) przelaczUlubione(poz.o);
});
$('#deck-hide').addEventListener('click', ukryjWDecku);
$('#deck-open').addEventListener('click', () => {
  const poz = stan.deckLista[stan.deckIndex];
  if (poz) { oznaczOtwarta(poz.o.id, { odswiez: false }); zapiszDeck(); zapiszTeraz(); }
});

document.addEventListener('keydown', (e) => {
  if (!deck.hidden) {
    if (e.key === 'Escape') { e.preventDefault(); zamknijDeck(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); idzDo(stan.deckIndex + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); idzDo(stan.deckIndex - 1); }
    return;
  }
  if (!$('#blocked').hidden && e.key === 'Escape') { $('#blocked').hidden = true; }
});

/* =========================================================================
   PODPIĘCIE INTERFEJSU
   ========================================================================= */
$('#btn-theme').addEventListener('click', () => {
  const kolejny = { auto: 'jasny', jasny: 'ciemny', ciemny: 'auto' }[pamiec.motyw];
  ustawMotyw(kolejny);
});

for (const [k, w] of Object.entries(WIDOKI)) {
  $(w.przycisk).addEventListener('click', () => pokazWidok(k));
}

$('#f-dzien').addEventListener('change', (e) => {
  pamiec.deck = null; zapisz();
  stan.widok = 'dzien';
  window.scrollTo({ top: 0, behavior: ruchDozwolony() ? 'smooth' : 'auto' });
  wczytajDzien(e.target.value);
});

$('#f-pokoje').addEventListener('change', (e) => { f.pokoje = e.target.value; zapisz(); odswiezWidok(); });
$('#f-sort').addEventListener('change', (e) => { f.sort = e.target.value; zapisz(); odswiezWidok(); });
$('#f-nowe').addEventListener('click', () => { f.nowe = !f.nowe; zapisz(); odswiezWidok(); });

function wyczyscFiltry() {
  Object.assign(f, FILTRY_DOMYSLNE());
  zapisz();
  stan.widok = 'dzien';
  rysujPokoje();
  odswiezWidok();
}
$('#f-reset').addEventListener('click', wyczyscFiltry);
$('#state-empty-reset').addEventListener('click', wyczyscFiltry);
$('#state-error-retry').addEventListener('click', () => wczytajWszystko());
$('#hidden-note-btn').addEventListener('click', () => pokazWidok('ukryte'));

$('#btn-open-all').addEventListener('click', otworzZPlanu);
$('#btn-open-all-mobile').addEventListener('click', otworzZPlanu);
$('#btn-share').addEventListener('click', wyslijUlubione);
$('#btn-share-mobile').addEventListener('click', wyslijUlubione);
$('#btn-deck').addEventListener('click', () => otworzDeck(pozycjeWidoku()));
$('#btn-deck-mobile').addEventListener('click', () => otworzDeck(pozycjeWidoku()));

/* zamykanie panelu filtrów kliknięciem obok */
document.addEventListener('click', (e) => {
  const d = $('#filters');
  if (d.open && !d.contains(e.target)) d.open = false;
});

/* po otwarciu filtrów przyklej pasek do góry, żeby cały panel był widoczny */
$('#filters').addEventListener('toggle', () => {
  if (!$('#filters').open) return;
  const gora = $('#toolbar').getBoundingClientRect().top;
  if (gora > 4) window.scrollBy({ top: gora, behavior: 'instant' });
});

/* cień pod paskiem narzędzi dopiero po przewinięciu */
const strazPaska = document.createElement('div');
strazPaska.style.cssText = 'position:absolute;top:0;height:1px;width:1px;';
document.body.prepend(strazPaska);
new IntersectionObserver(([w]) => {
  $('#toolbar').classList.toggle('is-stuck', !w.isIntersecting);
}, { threshold: 0 }).observe(strazPaska);

/* świeże dane po powrocie na stronę */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (Date.now() - stan.wczytanoO > 90_000) wczytajWszystko({ cichoNaBledzie: true });
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted && Date.now() - stan.wczytanoO > 90_000) wczytajWszystko({ cichoNaBledzie: true });
});

/* =========================================================================
   START
   ========================================================================= */
// ?motyw=jasny|ciemny|auto — wymuszenie motywu adresem (przydatne przy testach)
const motywZAdresu = new URLSearchParams(location.search).get('motyw');
ustawMotyw(['jasny', 'ciemny', 'auto'].includes(motywZAdresu) ? motywZAdresu : pamiec.motyw);
wczytajWszystko();
