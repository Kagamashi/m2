#!/usr/bin/env node
/**
 * Sprawdza poprawność plików w data/.
 *
 *   node scripts/check-data.mjs            # sprawdza wszystkie dni z index.json
 *   node scripts/check-data.mjs 2026-12-28 # sprawdza jeden dzień
 *
 * Kod wyjścia 0 = wszystko w porządku, 1 = są błędy.
 * Skrypt NIE otwiera żadnych adresów — sprawdza je wyłącznie tekstowo.
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');

const OCENY = ['spadek', 'okazja', 'ciekawa', 'srednia', 'droga'];
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

let bledy = 0;
let ostrzezenia = 0;
const err = (gdzie, msg) => { bledy++; console.error(`BŁĄD  ${gdzie}: ${msg}`); };
const warn = (gdzie, msg) => { ostrzezenia++; console.warn(`UWAGA ${gdzie}: ${msg}`); };

function czytajJson(sciezka, gdzie) {
  if (!existsSync(sciezka)) { err(gdzie, 'plik nie istnieje'); return null; }
  try {
    return JSON.parse(readFileSync(sciezka, 'utf8'));
  } catch (e) {
    err(gdzie, `niepoprawny JSON — ${e.message}`);
    return null;
  }
}

function poprawnaData(s) {
  if (typeof s !== 'string' || !DATA_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** null jest zawsze dozwolony; w przeciwnym razie musi być liczbą w zakresie. */
function liczba(gdzie, pole, v, { min = -Infinity, max = Infinity, calkowita = false } = {}) {
  if (v === null || v === undefined) return;
  if (typeof v !== 'number' || !Number.isFinite(v)) { err(gdzie, `${pole}: oczekiwano liczby lub null, jest ${JSON.stringify(v)}`); return; }
  if (calkowita && !Number.isInteger(v)) err(gdzie, `${pole}: oczekiwano liczby całkowitej, jest ${v}`);
  if (v < min || v > max) err(gdzie, `${pole}: wartość ${v} poza rozsądnym zakresem ${min}–${max}`);
}

function tekst(gdzie, pole, v, { maxLen = 400 } = {}) {
  if (v === null || v === undefined) return;
  if (typeof v !== 'string') { err(gdzie, `${pole}: oczekiwano tekstu lub null, jest ${JSON.stringify(v)}`); return; }
  if (v.length > maxLen) warn(gdzie, `${pole}: bardzo długi tekst (${v.length} znaków)`);
}

function sprawdzUrl(gdzie, url) {
  if (typeof url !== 'string' || url === '') { err(gdzie, 'url: wymagany, niepusty tekst'); return; }
  let u;
  try { u = new URL(url); } catch { err(gdzie, `url: niepoprawny adres (${url.slice(0, 60)}…)`); return; }
  if (u.protocol !== 'https:') err(gdzie, `url: dozwolone wyłącznie https, jest ${u.protocol}`);
  if (/\s/.test(url)) err(gdzie, 'url: zawiera biały znak');
  // Długie adresy (np. Otodom z parametrami) są w porządku — tylko odnotowujemy.
  if (url.length > 500) console.log(`      ${gdzie}: długi adres (${url.length} znaków) — OK, nie skracamy`);
}

function sprawdzOferte(gdzie, o, idSet, dzien, wszystkieId = new Set()) {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) { err(gdzie, 'oferta nie jest obiektem'); return; }

  if (typeof o.id !== 'string' || o.id.trim() === '') err(gdzie, 'id: wymagany, niepusty tekst');
  else if (idSet.has(o.id)) err(gdzie, `id: duplikat "${o.id}" w tym samym dniu`);
  else idSet.add(o.id);

  if (!OCENY.includes(o.ocena)) err(gdzie, `ocena: oczekiwano jednej z ${OCENY.join(', ')}, jest ${JSON.stringify(o.ocena)}`);

  sprawdzUrl(gdzie, o.url);

  if (!(o.nowa === null || o.nowa === undefined || typeof o.nowa === 'boolean')) err(gdzie, 'nowa: oczekiwano true/false lub null');

  tekst(gdzie, 'miasto', o.miasto, { maxLen: 60 });
  tekst(gdzie, 'dzielnica', o.dzielnica, { maxLen: 80 });
  tekst(gdzie, 'opis', o.opis, { maxLen: 400 });

  liczba(gdzie, 'metraz', o.metraz, { min: 5, max: 1000 });
  liczba(gdzie, 'pokoje', o.pokoje, { min: 1, max: 20, calkowita: true });
  liczba(gdzie, 'cena', o.cena, { min: 10000, max: 100000000, calkowita: true });
  liczba(gdzie, 'cena_poprzednia', o.cena_poprzednia, { min: 10000, max: 100000000, calkowita: true });
  liczba(gdzie, 'cena_m2', o.cena_m2, { min: 500, max: 200000, calkowita: true });
  liczba(gdzie, 'odchylenie', o.odchylenie, { min: -95, max: 500 });

  if (o.uwagi !== null && o.uwagi !== undefined) {
    if (!Array.isArray(o.uwagi)) err(gdzie, 'uwagi: oczekiwano listy tekstów lub null');
    else o.uwagi.forEach((u, i) => tekst(`${gdzie}.uwagi[${i}]`, 'uwaga', u, { maxLen: 80 }));
  }

  // poprzednie_id — lista starych identyfikatorów tego samego mieszkania (pole opcjonalne)
  if (o.poprzednie_id !== null && o.poprzednie_id !== undefined) {
    if (!Array.isArray(o.poprzednie_id)) {
      err(gdzie, 'poprzednie_id: oczekiwano listy tekstów lub null');
    } else {
      const widziane = new Set();
      o.poprzednie_id.forEach((p, i) => {
        if (typeof p !== 'string' || p.trim() === '') { err(gdzie, `poprzednie_id[${i}]: oczekiwano niepustego tekstu`); return; }
        if (p === o.id) err(gdzie, `poprzednie_id[${i}]: to ten sam id co bieżący ("${p}")`);
        if (widziane.has(p)) warn(gdzie, `poprzednie_id[${i}]: powtórzony id "${p}"`);
        widziane.add(p);
        if (wszystkieId.has(p)) warn(gdzie, `poprzednie_id[${i}]: "${p}" występuje też jako osobna oferta tego dnia`);
      });
    }
  }

  // pierwszy_raz — kiedy oferta pojawiła się po raz pierwszy (pole opcjonalne)
  if (o.pierwszy_raz !== null && o.pierwszy_raz !== undefined) {
    if (!poprawnaData(o.pierwszy_raz)) {
      err(gdzie, `pierwszy_raz: oczekiwano daty RRRR-MM-DD lub null, jest ${JSON.stringify(o.pierwszy_raz)}`);
    } else if (dzien && o.pierwszy_raz > dzien) {
      err(gdzie, `pierwszy_raz (${o.pierwszy_raz}) jest późniejsze niż dzień zestawienia (${dzien})`);
    }
  }

  if (o.ocena === 'spadek' && (o.cena_poprzednia === null || o.cena_poprzednia === undefined)) {
    warn(gdzie, 'ocena "spadek" bez cena_poprzednia — na karcie nie będzie widać, z jakiej ceny spadła');
  }
  if (typeof o.cena === 'number' && typeof o.cena_poprzednia === 'number' && o.cena_poprzednia <= o.cena) {
    warn(gdzie, `cena_poprzednia (${o.cena_poprzednia}) nie jest wyższa od ceny (${o.cena})`);
  }
  if (typeof o.cena === 'number' && typeof o.metraz === 'number' && typeof o.cena_m2 === 'number') {
    const wyliczone = o.cena / o.metraz;
    if (Math.abs(wyliczone - o.cena_m2) / o.cena_m2 > 0.05) {
      warn(gdzie, `cena_m2 (${o.cena_m2}) odbiega od cena/metraz (${Math.round(wyliczone)})`);
    }
  }

  // układ lokalu (pola opcjonalne): piętro (0 = parter), liczba poziomów, parking
  liczba(gdzie, 'pietro', o.pietro, { min: 0, max: 60, calkowita: true });
  liczba(gdzie, 'poziomy', o.poziomy, { min: 1, max: 6, calkowita: true });
  tekst(gdzie, 'parking', o.parking, { maxLen: 30 });

  // inne_ogloszenia — to samo mieszkanie w innych ogłoszeniach (pole opcjonalne)
  if (o.inne_ogloszenia !== null && o.inne_ogloszenia !== undefined) {
    if (!Array.isArray(o.inne_ogloszenia)) {
      err(gdzie, 'inne_ogloszenia: oczekiwano listy obiektów {url, cena, zrodlo} lub null');
    } else {
      o.inne_ogloszenia.forEach((x, i) => {
        const g = `${gdzie}.inne_ogloszenia[${i}]`;
        if (typeof x !== 'object' || x === null || Array.isArray(x)) { err(g, 'oczekiwano obiektu {url, cena, zrodlo}'); return; }
        sprawdzUrl(g, x.url);
        liczba(g, 'cena', x.cena, { min: 10000, max: 100000000, calkowita: true });
        tekst(g, 'zrodlo', x.zrodlo, { maxLen: 30 });
      });
    }
  }

  const znane = new Set(['id', 'ocena', 'nowa', 'miasto', 'dzielnica', 'metraz', 'pokoje', 'cena',
    'cena_poprzednia', 'cena_m2', 'odchylenie', 'opis', 'uwagi', 'url', 'poprzednie_id', 'pierwszy_raz',
    'pietro', 'poziomy', 'parking', 'inne_ogloszenia']);
  for (const k of Object.keys(o)) if (!znane.has(k)) warn(gdzie, `nieznane pole "${k}" — zostanie zignorowane przez stronę`);
}

function sprawdzDzien(dzien) {
  const plik = join(DATA, `${dzien}.json`);
  const gdzie0 = `data/${dzien}.json`;
  const j = czytajJson(plik, gdzie0);
  if (!j) return 0;

  if (typeof j !== 'object' || Array.isArray(j)) { err(gdzie0, 'plik dnia musi być obiektem'); return 0; }
  if (j.data !== dzien) err(gdzie0, `pole "data" (${JSON.stringify(j.data)}) nie zgadza się z nazwą pliku`);
  tekst(gdzie0, 'podsumowanie', j.podsumowanie, { maxLen: 300 });

  if (!Array.isArray(j.oferty)) { err(gdzie0, '"oferty" musi być listą'); return 0; }
  const idSet = new Set();
  const wszystkieId = new Set(j.oferty.filter((o) => o && typeof o.id === 'string').map((o) => o.id));
  j.oferty.forEach((o, i) => sprawdzOferte(`${gdzie0} › oferty[${i}]${o && o.id ? ` (${o.id})` : ''}`, o, idSet, dzien, wszystkieId));

  // zniknely — oferty, które wypadły z rynku (pole opcjonalne); ta sama postać co oferta na liście
  if (j.zniknely !== undefined && j.zniknely !== null) {
    if (!Array.isArray(j.zniknely)) {
      err(gdzie0, '"zniknely" musi być listą ofert (albo pominięte)');
    } else {
      const idZ = new Set();
      j.zniknely.forEach((o, i) => {
        const gdzie = `${gdzie0} › zniknely[${i}]${o && o.id ? ` (${o.id})` : ''}`;
        sprawdzOferte(gdzie, o, idZ, dzien, new Set());
        if (o && typeof o.id === 'string' && wszystkieId.has(o.id)) warn(gdzie, 'ta oferta jest też na liście "oferty" — strona nie pokaże jej jako zniknętej');
      });
    }
  }

  const licz = {};
  for (const o of j.oferty) if (o && typeof o.ocena === 'string') licz[o.ocena] = (licz[o.ocena] || 0) + 1;
  const opis = OCENY.filter((k) => licz[k]).map((k) => `${k}: ${licz[k]}`).join(', ') || 'brak ofert';
  console.log(`  ${gdzie0} — ${j.oferty.length} ofert (${opis})`);
  return j.oferty.length;
}

/* ---------- start ---------- */

console.log('Sprawdzam dane w data/\n');

const indexPlik = join(DATA, 'index.json');
const idx = czytajJson(indexPlik, 'data/index.json');
let dni = [];

if (idx !== null) {
  if (!Array.isArray(idx)) {
    err('data/index.json', 'oczekiwano listy dat, np. ["2026-12-28","2026-12-27"]');
  } else {
    idx.forEach((d, i) => { if (!poprawnaData(d)) err('data/index.json', `pozycja ${i}: "${d}" nie jest datą RRRR-MM-DD`); });
    const unikalne = new Set(idx);
    if (unikalne.size !== idx.length) err('data/index.json', 'lista zawiera powtórzone daty');
    const posortowane = [...idx].sort().reverse();
    if (JSON.stringify(posortowane) !== JSON.stringify(idx)) err('data/index.json', 'daty muszą być od najnowszej do najstarszej');
    dni = idx.filter(poprawnaData);
  }
}

const arg = process.argv[2];
if (arg) {
  if (!poprawnaData(arg)) { console.error(`BŁĄD: "${arg}" nie jest datą RRRR-MM-DD`); process.exit(1); }
  if (idx && Array.isArray(idx) && !idx.includes(arg)) err('data/index.json', `brakuje "${arg}" na liście dni`);
  dni = [arg];
}

let razem = 0;
for (const d of dni) razem += sprawdzDzien(d);

// Pliki dnia leżące w data/, ale nieobecne w index.json
if (!arg && Array.isArray(idx)) {
  const naDysku = readdirSync(DATA).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10));
  for (const d of naDysku) if (!idx.includes(d)) warn('data/index.json', `plik data/${d}.json istnieje, ale nie ma go na liście dni`);
}

console.log(`\nSprawdzono ${dni.length} ${dni.length === 1 ? 'dzień' : 'dni'}, ${razem} ofert.`);
if (bledy) {
  console.error(`\n✖ Błędów: ${bledy}${ostrzezenia ? `, ostrzeżeń: ${ostrzezenia}` : ''}.`);
  process.exit(1);
}
console.log(`\n✓ Wszystko w porządku${ostrzezenia ? ` (ostrzeżeń: ${ostrzezenia})` : ''}.`);
