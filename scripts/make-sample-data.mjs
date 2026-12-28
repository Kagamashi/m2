#!/usr/bin/env node
/**
 * Generuje DANE PRZYKŁADOWE w katalogu data/.
 * Deterministyczne (własny PRNG), więc kolejne uruchomienia dają ten sam wynik.
 *
 *   node scripts/make-sample-data.mjs
 *
 * Prawdziwe dane dzienne wrzuca inny proces — ten skrypt służy tylko do
 * zasilenia repozytorium przykładem i do testowania wyglądu.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');

/* ---------- deterministyczny PRNG (mulberry32) ---------- */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DZIELNICE = [
  // [miasto, dzielnica, mediana zł/m², nazwy ulic]
  ['Gdańsk', 'Wrzeszcz Górny', 15400, ['Sobótki', 'Partyzantów', 'Kościuszki', 'Wyspiańskiego']],
  ['Gdańsk', 'Wrzeszcz Dolny', 14300, ['Wajdeloty', 'Lelewela', 'Mickiewicza']],
  ['Gdańsk', 'Oliwa', 16800, ['Opacka', 'Polanki', 'Grunwaldzka', 'Czyżewskiego']],
  ['Gdańsk', 'Przymorze Wielkie', 13900, ['Jagiellońska', 'Obrońców Wybrzeża', 'Rzeczypospolitej']],
  ['Gdańsk', 'Przymorze Małe', 14100, ['Śląska', 'Chłopska']],
  ['Gdańsk', 'Zaspa', 13200, ['Pilotów', 'Startowa', 'Dywizjonu 303']],
  ['Gdańsk', 'Żabianka', 14600, ['Pomorska', 'Gdyńska']],
  ['Gdańsk', 'Jelitkowo', 19200, ['Piastowska', 'Bałtycka']],
  ['Gdańsk', 'Brzeźno', 14800, ['Krasickiego', 'Gdańska', 'Dworska']],
  ['Gdańsk', 'Śródmieście', 17500, ['Łąkowa', 'Chmielna', 'Szafarnia', 'Toruńska']],
  ['Gdańsk', 'Siedlce', 12400, ['Kartuska', 'Legnicka', 'Malczewskiego']],
  ['Gdańsk', 'Piecki-Migowo', 12900, ['Jaśkowa Dolina', 'Piecewska', 'Rakoczego']],
  ['Gdańsk', 'Ujeścisko-Łostowice', 11600, ['Płocka', 'Przemyska', 'Wielkopolska']],
  ['Gdańsk', 'Chełm', 11800, ['Cieszyńskiego', 'Witosa', 'Buczka']],
  ['Gdańsk', 'Suchanino', 13100, ['Powstańców Warszawskich', 'Beethovena']],
  ['Gdańsk', 'Osowa', 12200, ['Junony', 'Balcerskiego', 'Nowy Świat']],
  ['Gdańsk', 'Strzyża', 13700, ['Sobieskiego', 'Słowackiego']],
  ['Gdańsk', 'Nowy Port', 10900, ['Oliwska', 'Wyzwolenia']],
  ['Gdynia', 'Śródmieście', 16200, ['Świętojańska', 'Armii Krajowej', 'Władysława IV']],
  ['Gdynia', 'Kamienna Góra', 21500, ['Sienkiewicza', 'Korzeniowskiego', 'Mickiewicza']],
  ['Gdynia', 'Orłowo', 18900, ['Orłowska', 'Przebendowskich', 'Króla Jana III']],
  ['Gdynia', 'Redłowo', 15100, ['Powstania Styczniowego', 'Legionów']],
  ['Gdynia', 'Wzgórze Św. Maksymiliana', 14400, ['Partyzantów', 'Harcerska']],
  ['Gdynia', 'Działki Leśne', 13600, ['Warszawska', 'Śląska', 'Witomińska']],
  ['Gdynia', 'Mały Kack', 13300, ['Wielkopolska', 'Strzelców', 'Stryjska']],
  ['Gdynia', 'Wielki Kack', 12100, ['Starodworcowa', 'Źródło Marii']],
  ['Gdynia', 'Karwiny', 12700, ['Buraczana', 'Nowowiczlińska']],
  ['Gdynia', 'Witomino', 11400, ['Chwarznieńska', 'II Morskiego Pułku Strzelców']],
  ['Gdynia', 'Chylonia', 10600, ['Morska', 'Kcyńska', 'Chylońska']],
  ['Gdynia', 'Obłuże', 10200, ['Podgórska', 'Bosmańska']],
  ['Gdynia', 'Dąbrowa', 11900, ['Rdestowa', 'Miętowa', 'Paprykowa']],
  ['Sopot', 'Dolny Sopot', 23400, ['Haffnera', 'Grunwaldzka', 'Chopina']],
  ['Sopot', 'Górny Sopot', 18700, ['Armii Krajowej', 'Kolberga', 'Mazowiecka']],
  ['Sopot', 'Kamienny Potok', 15900, ['Zamkowa Góra', 'Rzemieślnicza']],
  ['Sopot', 'Brodwino', 14200, ['Cieszyńskiego', 'Kraszewskiego']],
];

const OPISY_DOBRE = [
  'Cicha, zielona okolica, okna na podwórze pełne starych drzew.',
  'Jasne wnętrze z dwiema wystawami, remont skończony w zeszłym roku.',
  'Układ do lekkiej zmiany: kuchnia otwiera się na salon bez burzenia ścian.',
  'Kamienica po renowacji, wysokie sufity i oryginalne drzwi.',
  'Do morza kwadrans spacerem przez park, przystanek tuż za rogiem.',
  'Mieszkanie trzymane w dobrym stanie, wszystko działa, można wejść i mieszkać.',
  'Widok z salonu na zatokę, latem słońce schodzi dokładnie w oknie.',
  'Blisko targu i piekarni, cała codzienność w zasięgu nóg.',
  'Przestronny salon z wyjściem na taras, reszta pokoi od strony ogrodu.',
  'Budynek z 2019 roku, ciepły i tani w utrzymaniu.',
];

const OPISY_SREDNIE = [
  'Standardowy układ z wielkiej płyty, do odświeżenia, ale bez niespodzianek.',
  'Mieszkanie wymaga remontu, instalacje w większości wymienione.',
  'Blok z lat 70., winda sprawna, osiedle spokojne.',
  'Metraż zgodny z ceną, nic nie zachwyca i nic nie przeszkadza.',
  'Okna wymienione, reszta do przemyślenia.',
  'Rozkładowe, bez przechodnich pokoi, kuchnia osobno.',
  'Do zamieszkania od ręki, choć w stylu poprzednich właścicieli.',
];

const OPISY_DROGIE = [
  'Cena zdecydowanie powyżej okolicy, w opisie nic tego nie tłumaczy.',
  'Apartament z pełnym wyposażeniem, ale stawka za metr mocno wygórowana.',
  'Ładne zdjęcia, cena jak za Sopot przy plaży.',
  'Nowy budynek z wysokim czynszem i ceną ponad medianę.',
];

const UWAGI = [
  'parter', 'ostatnie piętro', 'bez windy', 'przy ruchliwej ulicy',
  'czynsz 980 zł', 'czynsz 1240 zł', 'garaż w cenie', 'piwnica',
  'okna na północ', 'balkon 2 m²', 'ogródek 40 m²', 'do remontu',
  'współwłasność gruntu', 'kamienica bez remontu', 'blisko torów',
  'winda', 'taras 18 m²', 'miejsce postojowe za 45 000 zł',
];

function slug(s) {
  const map = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };
  return s.toLowerCase().replace(/[ąćęłńóśźż]/g, (c) => map[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Długi link Otodomu — celowo ponad 500 znaków, do testu obsługi linków. */
function otodomUrl(r, miasto, dzielnica, ulica, metraz, pokoje, id) {
  const s = `${slug(miasto)}-${slug(dzielnica)}-${slug(ulica)}-${metraz}m2-${pokoje}-pokoje-rynek-wtorny-z-balkonem-i-miejscem-postojowym-w-kameralnej-inwestycji-blisko-morza-i-komunikacji-miejskiej`;
  const params = new URLSearchParams({
    utm_source: 'trojmiasto-agregator',
    utm_medium: 'referral',
    utm_campaign: `oferty-dnia-${miasto.toLowerCase()}-rynek-wtorny-${metraz}m2`,
    utm_content: `karta-oferty-${id}-lista-wynikow-pozycja-${1 + Math.floor(r() * 40)}`,
    utm_term: `mieszkanie-${slug(dzielnica)}-${pokoje}-pokoje-do-${metraz * 20}-zl`,
    srsltid: Array.from({ length: 56 }, () => 'AfmBOo0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(r() * 42)]).join(''),
    sessionId: Array.from({ length: 36 }, () => '0123456789abcdef-'[Math.floor(r() * 17)]).join(''),
    searchId: Array.from({ length: 36 }, () => '0123456789abcdef-'[Math.floor(r() * 17)]).join(''),
    position: String(1 + Math.floor(r() * 40)),
  });
  return `https://www.otodom.pl/pl/oferta/${s}-ID4${Array.from({ length: 5 }, () => 'abcdefghijkmnpqrstuvwxyz0123456789'[Math.floor(r() * 34)]).join('')}?${params}`;
}

function trojmiastoUrl(miasto, dzielnica, ulica, metraz, pokoje, id) {
  return `https://ogloszenia.trojmiasto.pl/nieruchomosci-sprzedam-rynek-wtorny/${slug(miasto)}-${slug(dzielnica)}-ul-${slug(ulica)}-${metraz}-m-${pokoje}-pokoje-${id}.html`;
}

const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

function makeOferta(r, ocena, dayIdx) {
  const [miasto, dzielnica, mediana, ulice] = pick(r, DZIELNICE);
  const ulica = pick(r, ulice);
  const pokoje = 1 + Math.floor(r() * 4);
  const metraz = Math.round((22 + pokoje * 15 + r() * (6 + pokoje * 5)) * 10) / 10;

  const odchBazowe = {
    spadek: -0.13 - r() * 0.1,
    okazja: -0.1 - r() * 0.12,
    ciekawa: -0.06 + r() * 0.07,
    srednia: -0.03 + r() * 0.08,
    droga: 0.12 + r() * 0.22,
  }[ocena];

  const cenaM2 = Math.round(mediana * (1 + odchBazowe));
  const cena = Math.round((cenaM2 * metraz) / 1000) * 1000;
  const id = `ogl${66000000 + Math.floor(r() * 999999)}`;

  const oferta = {
    id,
    ocena,
    nowa: r() < (ocena === 'spadek' ? 0.25 : 0.45),
    miasto,
    dzielnica,
    metraz,
    pokoje,
    cena,
    cena_poprzednia: ocena === 'spadek' ? cena + Math.round((cena * (0.04 + r() * 0.1)) / 1000) * 1000 : null,
    cena_m2: cenaM2,
    odchylenie: Math.round(odchBazowe * 1000) / 10,
    opis: ocena === 'droga' ? pick(r, OPISY_DROGIE) : ocena === 'srednia' ? pick(r, OPISY_SREDNIE) : pick(r, OPISY_DOBRE),
    uwagi: r() < 0.72 ? Array.from(new Set(Array.from({ length: 1 + Math.floor(r() * 2) }, () => pick(r, UWAGI)))) : [],
    url: r() < 0.25
      ? otodomUrl(r, miasto, dzielnica, ulica, Math.round(metraz), pokoje, id)
      : trojmiastoUrl(miasto, dzielnica, ulica, Math.round(metraz), pokoje, id),
  };

  // celowe braki danych — każde pole poza id/ocena/url bywa puste
  const braki = r();
  if (braki < 0.08) { oferta.metraz = null; oferta.cena_m2 = null; }
  else if (braki < 0.14) { oferta.pokoje = null; }
  else if (braki < 0.2) { oferta.odchylenie = null; }
  else if (braki < 0.26) { oferta.opis = null; }
  else if (braki < 0.3) { oferta.dzielnica = null; oferta.odchylenie = null; }
  else if (braki < 0.33 && dayIdx === 1) { oferta.cena = null; oferta.cena_m2 = null; }
  if (r() < 0.05) oferta.nowa = null;
  if (oferta.uwagi.length === 0) oferta.uwagi = null;

  return oferta;
}

const PORZADEK = { spadek: 0, okazja: 1, ciekawa: 2, srednia: 3, droga: 4 };

function makeDay(dateStr, rozklad, seed, dayIdx, podsumowanie) {
  const r = rng(seed);
  const seen = new Set();
  const oferty = [];
  const plan = Object.entries(rozklad).flatMap(([ocena, n]) => Array(n).fill(ocena));
  for (const ocena of plan) {
    let o;
    do { o = makeOferta(r, ocena, dayIdx); } while (seen.has(o.id));
    seen.add(o.id);
    oferty.push(o);
  }
  oferty.sort((a, b) => PORZADEK[a.ocena] - PORZADEK[b.ocena] || (a.odchylenie ?? 0) - (b.odchylenie ?? 0));
  return { data: dateStr, podsumowanie, oferty };
}

const dni = [
  makeDay('2026-12-28', { spadek: 2, okazja: 3, ciekawa: 4, srednia: 4, droga: 2 }, 20261228, 0,
    'DANE PRZYKŁADOWE — spokojny dzień: 15 ofert, dwie obniżki ceny i trzy mieszkania wyraźnie poniżej mediany dzielnicy.'),
  makeDay('2026-12-27', { spadek: 3, okazja: 4, ciekawa: 8, srednia: 17, droga: 8 }, 20261227, 1,
    'DANE PRZYKŁADOWE — duży dzień: 40 ogłoszeń, sporo drogich apartamentów nad morzem, ale trafiły się cztery okazje.'),
];

mkdirSync(DATA, { recursive: true });
for (const d of dni) {
  writeFileSync(join(DATA, `${d.data}.json`), JSON.stringify(d, null, 2) + '\n', 'utf8');
  console.log(`zapisano data/${d.data}.json (${d.oferty.length} ofert)`);
}
writeFileSync(join(DATA, 'index.json'), JSON.stringify(dni.map((d) => d.data), null, 2) + '\n', 'utf8');
console.log('zapisano data/index.json');
