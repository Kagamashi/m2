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

/* =========================================================================
   PAMIĘĆ URZĄDZENIA
   ========================================================================= */
const KLUCZ = 'mieszkania.v1';
const FILTRY_DOMYSLNE = () => ({
  oceny: ['spadek', 'okazja', 'ciekawa', 'srednia'], // „droga” domyślnie wyłączona
  dzielnica: '',
  pokoje: '',
  nowe: false,
  ulubione: false,
  ukryte: false,
  sort: 'ocena',
});

function wczytajPamiec() {
  const puste = { ulubione: {}, ukryte: {}, obejrzane: {}, motyw: 'auto', filtry: FILTRY_DOMYSLNE(), deck: null };
  try {
    const raw = localStorage.getItem(KLUCZ);
    if (!raw) return puste;
    const z = JSON.parse(raw);
    return {
      ulubione: z.ulubione && typeof z.ulubione === 'object' ? z.ulubione : {},
      ukryte: z.ukryte && typeof z.ukryte === 'object' ? z.ukryte : {},
      obejrzane: z.obejrzane && typeof z.obejrzane === 'object' ? z.obejrzane : {},
      motyw: ['auto', 'jasny', 'ciemny'].includes(z.motyw) ? z.motyw : 'auto',
      filtry: { ...FILTRY_DOMYSLNE(), ...(z.filtry || {}) },
      deck: z.deck && typeof z.deck === 'object' ? z.deck : null,
    };
  } catch {
    return puste;
  }
}

const pamiec = wczytajPamiec();
let zapisPlan = null;
function zapisz() {
  if (zapisPlan) return;
  zapisPlan = setTimeout(() => {
    zapisPlan = null;
    try { localStorage.setItem(KLUCZ, JSON.stringify(pamiec)); }
    catch { /* brak miejsca albo tryb prywatny — strona ma działać dalej */ }
  }, 120);
}

/* =========================================================================
   STAN APLIKACJI
   ========================================================================= */
const stan = {
  dni: [],
  dzien: null,        // { data, podsumowanie, oferty: [] }
  oferty: [],
  wczytanoO: 0,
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
function normalizuj(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  if (!id) return null;
  const ocena = OCENY[raw.ocena] ? raw.ocena : null;
  if (!ocena) return null;

  const liczba = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const tekst = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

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
  };
}

async function wczytajWszystko({ cichoNaBledzie = false } = {}) {
  try {
    const indeks = await pobierzJson('data/index.json');
    if (!Array.isArray(indeks)) throw new Error('data/index.json nie zawiera listy dat');
    const dni = indeks.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d));
    if (!dni.length) throw new Error('Lista dni jest pusta');
    const poprzedniNajnowszy = stan.dni[0] || null;
    stan.dni = dni;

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
    const surowy = await pobierzJson(`data/${encodeURIComponent(data)}.json`);
    if (!surowy || !Array.isArray(surowy.oferty)) throw new Error(`Plik dnia ${data} nie zawiera listy ofert`);
    const oferty = surowy.oferty.map(normalizuj).filter(Boolean);
    stan.dzien = {
      data: typeof surowy.data === 'string' ? surowy.data : data,
      podsumowanie: typeof surowy.podsumowanie === 'string' ? surowy.podsumowanie.trim() : '',
      oferty,
    };
    stan.oferty = oferty;
    stan.wczytanoO = Date.now();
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
   FILTROWANIE I SORTOWANIE
   ========================================================================= */
const f = pamiec.filtry;

function czyUkryta(o) { return Boolean(pamiec.ukryte[o.id]); }
function czyUlubiona(o) { return Boolean(pamiec.ulubione[o.id]); }
function czyObejrzana(o) { return Boolean(pamiec.obejrzane[o.id]); }

function filtrujBezOceny(o) {
  if (f.ukryte ? !czyUkryta(o) : czyUkryta(o)) return false;
  if (f.dzielnica && `${o.miasto || ''}|${o.dzielnica || ''}` !== f.dzielnica) return false;
  if (f.pokoje) {
    const p = Number(f.pokoje);
    if (p === 5 ? !(o.pokoje >= 5) : o.pokoje !== p) return false;
  }
  if (f.nowe && !o.nowa) return false;
  if (f.ulubione && !czyUlubiona(o)) return false;
  return true;
}

function filtruj(o) {
  if (!f.oceny.includes(o.ocena)) return false;
  return filtrujBezOceny(o);
}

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

function ulubioneOferty() {
  return stan.oferty.filter(czyUlubiona).sort(porownania.ocena);
}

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
  const nowe = wszystkie.filter((o) => o.nowa && !czyUkryta(o)).length;
  const okazje = wszystkie.filter((o) => (o.ocena === 'okazja' || o.ocena === 'spadek') && !czyUkryta(o)).length;
  const obejrzane = wszystkie.filter(czyObejrzana).length;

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
  dodaj(obejrzane, odmiana(obejrzane, 'obejrzana', 'obejrzane', 'obejrzanych'));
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

function rysujDzielnice() {
  const sel = $('#f-dzielnica');
  const mapa = new Map();
  for (const o of stan.oferty) {
    if (!o.dzielnica && !o.miasto) continue;
    const klucz = `${o.miasto || ''}|${o.dzielnica || ''}`;
    const nazwa = [o.miasto, o.dzielnica].filter(Boolean).join(' · ');
    mapa.set(klucz, { nazwa, n: (mapa.get(klucz)?.n || 0) + 1 });
  }
  const pozycje = [...mapa.entries()].sort((a, b) => a[1].nazwa.localeCompare(b[1].nazwa, 'pl'));
  sel.replaceChildren();
  const pusta = document.createElement('option');
  pusta.value = '';
  pusta.textContent = `Wszystkie (${stan.oferty.length})`;
  sel.append(pusta);
  for (const [klucz, { nazwa, n }] of pozycje) {
    const opt = document.createElement('option');
    opt.value = klucz;
    opt.textContent = `${nazwa} (${n})`;
    sel.append(opt);
  }
  sel.value = pozycje.some(([k]) => k === f.dzielnica) ? f.dzielnica : (f.dzielnica = '', '');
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
  $('#f-ulubione').setAttribute('aria-pressed', String(f.ulubione));
  $('#f-ukryte').setAttribute('aria-pressed', String(f.ukryte));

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
  if (f.dzielnica) n++;
  if (f.pokoje) n++;
  if (f.nowe) n++;
  if (f.ulubione) n++;
  if (f.ukryte) n++;
  if (f.sort !== dom.sort) n++;
  return n;
}

/* ---------- pojedyncza karta ---------- */
const tpl = $('#tpl-card');

function budujKarte(o, { wDecku = false } = {}) {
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
  const seen = $('.chip--seen', el);
  seen.hidden = !czyObejrzana(o) || wDecku;
  el.classList.toggle('card--seen', czyObejrzana(o) && !wDecku);

  const like = $('.card__like', el);
  const lubi = czyUlubiona(o);
  like.setAttribute('aria-pressed', String(lubi));
  like.setAttribute('aria-label', lubi ? 'Usuń z ulubionych' : 'Podoba się');
  like.textContent = lubi ? '♥' : '♡';
  like.addEventListener('click', () => przelaczUlubione(o.id));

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

  if (o.odchylenie !== null) {
    const box = $('.card__median', el);
    box.hidden = false;
    const bar = $('.median__bar', el);
    const szer = Math.min(Math.abs(o.odchylenie) / 30, 1) * 50;
    const ponizej = o.odchylenie < 0;
    bar.classList.add(ponizej ? 'median__bar--below' : 'median__bar--above');
    requestAnimationFrame(() => { bar.style.width = `${szer}%`; });
    const label = $('.median__label', el);
    label.classList.add(ponizej ? 'median__label--below' : 'median__label--above');
    const mocne = document.createElement('b');
    mocne.textContent = `${fmtProcent.format(Math.abs(o.odchylenie))}%`;
    if (Math.abs(o.odchylenie) < 0.5) {
      label.textContent = 'Dokładnie w medianie dzielnicy';
    } else {
      label.append(mocne, document.createTextNode(` ${ponizej ? 'poniżej' : 'powyżej'} mediany dzielnicy`));
    }
  }

  $('.card__desc', el).textContent = o.opis || '';

  const notes = $('.card__notes', el);
  for (const u of o.uwagi) {
    const li = document.createElement('li');
    li.textContent = u;
    notes.append(li);
  }

  const open = $('.btn--open', el);
  if (o.url) {
    open.href = o.url;                       // pełny adres, bez skracania
    open.textContent = 'Otwórz ofertę';
    open.setAttribute('aria-label', `Otwórz ofertę w nowej karcie: ${miejsce || o.id}`);
    open.addEventListener('click', () => oznaczObejrzane(o.id));
  } else {
    open.removeAttribute('href');
    open.setAttribute('aria-disabled', 'true');
    open.textContent = 'Brak poprawnego linku';
  }

  const hide = $('.card__hide', el);
  const ukryta = czyUkryta(o);
  hide.textContent = ukryta ? 'Przywróć' : 'Ukryj';
  hide.addEventListener('click', () => przelaczUkrycie(o.id));

  return el;
}

/* ---------- lista ---------- */
function rysujListe() {
  const lista = widoczneOferty();
  const box = $('#cards');
  box.replaceChildren();

  const frag = document.createDocumentFragment();
  lista.forEach((o, i) => {
    const karta = budujKarte(o);
    karta.style.animationDelay = `${Math.min(i, 12) * 22}ms`;
    obserwator.observe(karta);
    frag.append(karta);
  });
  box.append(frag);

  const bylBlad = !$('#state-error').hidden;
  $('#state-empty').hidden = lista.length > 0 || bylBlad;
  if (!lista.length && !bylBlad) {
    $('#state-empty-text').textContent = stan.oferty.length === 0
      ? 'Tego dnia nie ma żadnych ofert. Zajrzyjcie do archiwum.'
      : f.ukryte
        ? 'Nie ma ukrytych ofert z tego dnia.'
        : 'Żadna oferta nie pasuje do wybranych filtrów.';
  }

  const widoczneWszystkie = stan.oferty.filter((o) => !czyUkryta(o));
  const wszystkoObejrzane = widoczneWszystkie.length > 0 && widoczneWszystkie.every(czyObejrzana);
  $('#state-all-seen').hidden = !wszystkoObejrzane;

  const ileUkrytych = stan.oferty.filter(czyUkryta).length;
  const note = $('#hidden-note');
  note.hidden = ileUkrytych === 0;
  if (ileUkrytych) {
    $('#hidden-note-text').textContent = `Ukrytych ofert z tego dnia: ${ileUkrytych}.`;
    $('#hidden-note-btn').textContent = f.ukryte ? 'Wróć do pozostałych' : 'Pokaż ukryte';
  }

  const meta = $('#lista-meta');
  meta.textContent = lista.length
    ? `${ofertySlowo(lista.length)}${lista.length !== stan.oferty.length ? ` z ${stan.oferty.length}` : ''}`
    : '';
}

/* ---------- pasek „warto zobaczyć” ---------- */
function rysujSpotlight() {
  const sekcja = $('#spotlight');
  const rail = $('#spotlight-rail');
  const kandydaci = stan.oferty
    .filter((o) => !czyUkryta(o) && ['spadek', 'okazja', 'ciekawa'].includes(o.ocena))
    .sort(porownania.ocena)
    .slice(0, 5);

  if (f.ukryte || kandydaci.length === 0) { sekcja.hidden = true; return; }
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
    if (!f.oceny.includes(o.ocena)) f.oceny.push(o.ocena);
    f.dzielnica = ''; f.pokoje = ''; f.nowe = false; f.ulubione = false; f.ukryte = false;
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
function rysujLiczniki() {
  const widoczne = widoczneOferty();
  const doOtwarciaTeraz = widoczne.filter((o) => o.url);
  const ulubione = ulubioneOferty().filter((o) => o.url);
  const nap = (sel, n) => $$(sel).forEach((el) => { el.textContent = n ? `(${n})` : ''; });
  nap('#open-count, #open-count-mobile', doOtwarciaTeraz.length);
  nap('#deck-count, #deck-count-mobile', widoczne.length);
  nap('#fav-count, #fav-count-mobile', ulubione.length);

  for (const id of ['#btn-open-all', '#btn-open-all-mobile']) $(id).disabled = doOtwarciaTeraz.length === 0;
  for (const id of ['#btn-deck', '#btn-deck-mobile']) $(id).disabled = widoczne.length === 0;
  $('#btn-share').disabled = ulubione.length === 0;
  $('#btn-share-mobile').disabled = ulubione.length === 0;
  $('#btn-open-all').setAttribute('aria-label', `Otwórz w nowych kartach wszystkie widoczne oferty: ${doOtwarciaTeraz.length}`);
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
  synchronizujFiltry();
  rysujListe();
  rysujSpotlight();
  rysujLiczniki();
  rysujNaglowek();
}

/* =========================================================================
   ULUBIONE / UKRYTE / OBEJRZANE
   ========================================================================= */
/** Odświeża serduszko na karcie bez przerysowywania całej listy. */
function aktualizujSerduszko(id) {
  const karta = $(`.card[data-id="${CSS.escape(id)}"]`, $('#cards'));
  if (!karta) return false;
  const like = $('.card__like', karta);
  const lubi = Boolean(pamiec.ulubione[id]);
  like.setAttribute('aria-pressed', String(lubi));
  like.setAttribute('aria-label', lubi ? 'Usuń z ulubionych' : 'Podoba się');
  like.textContent = lubi ? '♥' : '♡';
  return true;
}

function przelaczUlubione(id) {
  const bylo = Boolean(pamiec.ulubione[id]);
  const przelacz = () => {
    if (pamiec.ulubione[id]) delete pamiec.ulubione[id]; else pamiec.ulubione[id] = Date.now();
    zapisz();
    // pełne przerysowanie tylko wtedy, gdy zmiana wpływa na skład listy
    if (f.ulubione || !aktualizujSerduszko(id)) odswiezWidok();
    else rysujLiczniki();
    odswiezDeck();
  };
  przelacz();
  pokazToast(bylo ? 'Usunięto z ulubionych' : 'Dodano do ulubionych ❤️', przelacz);
}

function przelaczUkrycie(id) {
  const bylo = Boolean(pamiec.ukryte[id]);
  const przelacz = () => {
    if (pamiec.ukryte[id]) delete pamiec.ukryte[id]; else pamiec.ukryte[id] = Date.now();
    zapisz();
    odswiezWidok();
    odswiezDeck();
  };
  przelacz();
  pokazToast(bylo ? 'Przywrócono ofertę' : 'Ukryto ofertę', przelacz);
}

function oznaczObejrzane(id, { odswiez = true } = {}) {
  if (pamiec.obejrzane[id]) return;
  pamiec.obejrzane[id] = Date.now();
  zapisz();
  if (odswiez) {
    const karta = $(`.card[data-id="${CSS.escape(id)}"]`, $('#cards'));
    if (karta) {
      karta.classList.add('card--seen');
      const chip = $('.chip--seen', karta);
      if (chip) chip.hidden = false;
    }
    rysujNaglowek();
    const widoczneWszystkie = stan.oferty.filter((o) => !czyUkryta(o));
    $('#state-all-seen').hidden = !(widoczneWszystkie.length && widoczneWszystkie.every(czyObejrzana));
  }
}

/* „Obejrzane” zapala się, gdy karta pobyła chwilę na ekranie. */
const czasomierze = new Map();
const obserwator = new IntersectionObserver((wpisy) => {
  for (const w of wpisy) {
    const id = w.target.dataset.id;
    if (w.isIntersecting && w.intersectionRatio > 0.55) {
      if (!czasomierze.has(id)) czasomierze.set(id, setTimeout(() => { czasomierze.delete(id); oznaczObejrzane(id); }, 1400));
    } else if (czasomierze.has(id)) {
      clearTimeout(czasomierze.get(id));
      czasomierze.delete(id);
    }
  }
}, { threshold: [0, 0.55, 1] });

/* =========================================================================
   TOAST Z COFNIĘCIEM
   ========================================================================= */
let toastTimer = null;
function pokazToast(tekst, cofnij) {
  const toast = $('#toast');
  $('#toast-text').textContent = tekst;
  const btn = $('#toast-undo');
  btn.hidden = !cofnij;
  stan.cofnij = cofnij || null;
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

function otworzListe(lista) {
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
      oznaczObejrzane(o.id, { odswiez: false });
      otwarte++;
    } else {
      zablokowane.push(...lista.slice(i).filter((x) => x.url));
      break;
    }
  }
  rysujListe();
  rysujNaglowek();
  rysujLiczniki();

  if (zablokowane.length) {
    doOtwarcia = zablokowane;
    pokazBlokade(otwarte, zablokowane.length);
  } else if (otwarte) {
    pokazToast(`Otwarto ${otwarte} ${odmiana(otwarte, 'kartę', 'karty', 'kart')}`);
  }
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
  const lista = doOtwarcia.length ? doOtwarcia : widoczneOferty();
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
  const lista = ulubioneOferty().filter((o) => o.url);
  if (!lista.length) { pokazToast('Nie ma jeszcze ulubionych ofert.'); return; }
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
let deckSeenTimer = null;

function otworzDeck(lista, index = 0) {
  const dane = lista && lista.length ? lista : widoczneOferty();
  if (!dane.length) { pokazToast('Nie ma ofert do przeglądania.'); return; }
  stan.deckLista = dane;
  stan.deckIndex = Math.min(Math.max(index, 0), dane.length - 1);
  ostatnieOgnisko = document.activeElement;

  track.replaceChildren();
  for (const o of dane) {
    const slide = document.createElement('div');
    slide.className = 'deck__slide';
    slide.dataset.id = o.id;
    slide.append(budujKarte(o, { wDecku: true }));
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
  clearTimeout(deckSeenTimer);
  pamiec.deck = null;
  zapisz();
  odswiezWidok();
  if (ostatnieOgnisko && ostatnieOgnisko.isConnected) ostatnieOgnisko.focus({ preventScroll: true });
}

function aktualizujDeck() {
  const n = stan.deckLista.length;
  if (!n) return;
  const o = stan.deckLista[stan.deckIndex];
  $('#deck-counter').textContent = `${stan.deckIndex + 1} / ${n}`;
  $('#deck-progress').style.width = `${((stan.deckIndex + 1) / n) * 100}%`;

  const lubi = czyUlubiona(o);
  const like = $('#deck-like');
  like.setAttribute('aria-pressed', String(lubi));
  like.setAttribute('aria-label', lubi ? 'Usuń z ulubionych' : 'Podoba się');
  like.textContent = lubi ? '❤️' : '🤍';

  const hide = $('#deck-hide');
  const ukryta = czyUkryta(o);
  hide.classList.toggle('is-on', ukryta);
  hide.setAttribute('aria-label', ukryta ? 'Przywróć ofertę' : 'Ukryj ofertę');
  hide.textContent = ukryta ? '↩️' : '🚫';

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

  clearTimeout(deckSeenTimer);
  deckSeenTimer = setTimeout(() => oznaczObejrzane(o.id, { odswiez: false }), 900);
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
  const o = stan.deckLista[stan.deckIndex];
  if (!o) return;
  const slide = track.children[stan.deckIndex];
  if (slide) {
    slide.replaceChildren(budujKarte(o, { wDecku: true }));
  }
  aktualizujDeck();
}

function zapiszDeck() {
  if (!deckAktywny || !stan.dzien) return;
  const o = stan.deckLista[stan.deckIndex];
  pamiec.deck = { dzien: stan.dzien.data, id: o ? o.id : null, ts: Date.now() };
  zapisz();
}

/** Po powrocie z ogłoszenia wracamy dokładnie tam, gdzie byliśmy. */
function przywrocDeck() {
  const z = pamiec.deck;
  if (!z || deckAktywny || !stan.dzien) return;
  if (z.dzien !== stan.dzien.data) { pamiec.deck = null; zapisz(); return; }
  if (Date.now() - (z.ts || 0) > 24 * 3600 * 1000) { pamiec.deck = null; zapisz(); return; }
  const lista = widoczneOferty();
  const i = lista.findIndex((o) => o.id === z.id);
  if (i < 0) { pamiec.deck = null; zapisz(); return; }
  otworzDeck(lista, i);
}

$('#deck-close').addEventListener('click', zamknijDeck);
$('#deck-prev').addEventListener('click', () => idzDo(stan.deckIndex - 1));
$('#deck-next').addEventListener('click', () => idzDo(stan.deckIndex + 1));
$('#deck-like').addEventListener('click', () => { const o = stan.deckLista[stan.deckIndex]; if (o) przelaczUlubione(o.id); });
$('#deck-hide').addEventListener('click', () => { const o = stan.deckLista[stan.deckIndex]; if (o) przelaczUkrycie(o.id); });
$('#deck-open').addEventListener('click', () => {
  const o = stan.deckLista[stan.deckIndex];
  if (o) { oznaczObejrzane(o.id, { odswiez: false }); zapiszDeck(); }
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

$('#f-dzien').addEventListener('change', (e) => {
  pamiec.deck = null; zapisz();
  window.scrollTo({ top: 0, behavior: ruchDozwolony() ? 'smooth' : 'auto' });
  wczytajDzien(e.target.value);
});

$('#f-dzielnica').addEventListener('change', (e) => { f.dzielnica = e.target.value; zapisz(); odswiezWidok(); });
$('#f-pokoje').addEventListener('change', (e) => { f.pokoje = e.target.value; zapisz(); odswiezWidok(); });
$('#f-sort').addEventListener('change', (e) => { f.sort = e.target.value; zapisz(); odswiezWidok(); });

for (const [id, klucz] of [['#f-nowe', 'nowe'], ['#f-ulubione', 'ulubione'], ['#f-ukryte', 'ukryte']]) {
  $(id).addEventListener('click', () => { f[klucz] = !f[klucz]; zapisz(); odswiezWidok(); });
}

function wyczyscFiltry() {
  Object.assign(f, FILTRY_DOMYSLNE());
  zapisz();
  rysujDzielnice();
  rysujPokoje();
  odswiezWidok();
}
$('#f-reset').addEventListener('click', wyczyscFiltry);
$('#state-empty-reset').addEventListener('click', wyczyscFiltry);
$('#state-error-retry').addEventListener('click', () => wczytajWszystko());
$('#hidden-note-btn').addEventListener('click', () => { f.ukryte = !f.ukryte; zapisz(); odswiezWidok(); });

$('#btn-open-all').addEventListener('click', () => otworzListe(widoczneOferty()));
$('#btn-open-all-mobile').addEventListener('click', () => otworzListe(widoczneOferty()));
$('#btn-share').addEventListener('click', wyslijUlubione);
$('#btn-share-mobile').addEventListener('click', wyslijUlubione);
$('#btn-deck').addEventListener('click', () => otworzDeck(widoczneOferty()));
$('#btn-deck-mobile').addEventListener('click', () => otworzDeck(widoczneOferty()));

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
