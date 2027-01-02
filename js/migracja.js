/* =========================================================================
   Przeniesienie zaznaczeń ze starego układu (serduszka osobne dla każdej osoby,
   ukryte, statusy, notatki, „otwarte”) do nowego: jedna wspólna decyzja.

   Czysta funkcja bez sieci i bez przeglądarki — dlatego da się ją przetestować
   w Node (scripts/test-migracja.mjs). Niczego nie kasuje: stare dokumenty w bazie
   zostają nietknięte jako kopia.

   Zasady:
   - serduszko (któregokolwiek z Was)     → Ciekawa
   - ukryta                               → Odrzucona (z ceną z chwili ukrycia)
   - status Odrzucone                     → Odrzucona
   - status Zadzwonić / Umówione / Obejrzane na żywo / Do sprawdzenia
                                          → Ciekawa z tym etapem
   - serduszko albo aktywny status + ukrycie → wygrywa aktywny status albo późniejsza
                                             czynność; oznaczone do sprawdzenia
   - notatki zawsze zostają; „otwarte” niczego nie zmienia
   ========================================================================= */

export const ETAPY_STARE = { zadzwonic: 'zadzwonic', umowione: 'umowione', 'na-zywo': 'obejrzane', 'do-sprawdzenia': '' };
export const DLUGOSC_NOTATKI = 140;

const KOPIA_POLA = ['id', 'ocena', 'nowa', 'miasto', 'dzielnica', 'metraz', 'pokoje', 'cena', 'cena_poprzednia',
  'cena_m2', 'odchylenie', 'url', 'pietro', 'poziomy', 'parking', 'pierwszy_raz', 'poprzednie_id'];

const liczba = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const obiekt = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Odchudzona kopia oferty — żeby jeden dokument w bazie się nie rozrósł ponad limit. */
export function kopiaDlaBazy(o) {
  if (!o || typeof o !== 'object') return null;
  const k = {};
  for (const p of KOPIA_POLA) if (o[p] !== undefined && o[p] !== null) k[p] = o[p];
  if (typeof o.opis === 'string') k.opis = o.opis.slice(0, 220);
  if (Array.isArray(o.uwagi)) k.uwagi = o.uwagi.filter((u) => typeof u === 'string').slice(0, 6).map((u) => u.slice(0, 120));
  if (Array.isArray(o.inne_ogloszenia)) k.inne_ogloszenia = o.inne_ogloszenia.slice(0, 3);
  return k.id ? k : null;
}

const tsWpisu = (w) => (w && typeof w === 'object' ? liczba(w.ts) : liczba(w)) || 0;
const cenaWpisu = (w) => (w && typeof w === 'object' ? liczba(w.cena) : null);
const kopiaWpisu = (w) => (w && typeof w === 'object' && w.kopia && typeof w.kopia === 'object' ? w.kopia : null);

/**
 * @param {object} stare
 * @param {object} stare.stan    dokument /wspolne/stan { ukryte, status, notatki }
 * @param {object} stare.osoby   { uid: { ulubione, otwarte, nazwa } }
 * @returns {{ decyzje: object, notatki: object, raport: object }}
 */
export function zbudujNowyStan({ stan = {}, osoby = {} } = {}) {
  const ukryte = obiekt(stan.ukryte);
  const status = obiekt(stan.status);
  const notatkiStare = obiekt(stan.notatki);
  const ulubione = Object.values(osoby).map((o) => obiekt(obiekt(o).ulubione));

  const idy = new Set([...Object.keys(ukryte), ...Object.keys(status)]);
  for (const u of ulubione) for (const id of Object.keys(u)) idy.add(id);

  const decyzje = {};
  const raport = { ciekawe: 0, odrzucone: 0, oboje: 0, notatki: 0, konflikty: [], stanNaDzien: null };

  for (const id of idy) {
    const wpisySerca = ulubione.map((u) => u[id]).filter((w) => w !== undefined);
    const maSerce = wpisySerca.length > 0;
    const ukryta = id in ukryte;
    const st = typeof status[id] === 'string' ? status[id] : null;
    const aktywny = st !== null && st in ETAPY_STARE;
    const tsSerca = Math.max(0, ...wpisySerca.map(tsWpisu));
    const tsUkr = tsWpisu(ukryte[id]);

    let d = null;
    let uwaga = null;
    if (ukryta && (maSerce || aktywny)) {
      const ciekawaWygrywa = aktywny || tsSerca >= tsUkr;
      d = ciekawaWygrywa ? 'ciekawa' : 'odrzucona';
      uwaga = ciekawaWygrywa ? 'Była też ukryta — sprawdź' : 'Miała serduszko, ale ukryto ją później — sprawdź';
      raport.konflikty.push({ id, wynik: d });
    } else if (ukryta) d = 'odrzucona';
    else if (maSerce || aktywny) d = 'ciekawa';
    else if (st === 'odrzucone') d = 'odrzucona';
    if (!d) continue;

    if (d === 'ciekawa' && !maSerce && aktywny && !uwaga) uwaga = 'Miała status, ale bez serduszka';

    const kopia = kopiaDlaBazy(kopiaWpisu(ukryte[id]) || wpisySerca.map(kopiaWpisu).find(Boolean) || null);
    const cena = cenaWpisu(ukryte[id]) ?? wpisySerca.map(cenaWpisu).find((c) => c !== null) ?? (kopia ? liczba(kopia.cena) : null);
    const wpis = {
      d,
      ts: Math.max(tsSerca, tsUkr) || 1,
      cena,
      etap: d === 'ciekawa' && aktywny ? ETAPY_STARE[st] : '',
    };
    if (kopia) wpis.kopia = kopia;
    if (uwaga) wpis.uwaga = uwaga;
    decyzje[id] = wpis;

    if (d === 'ciekawa') {
      raport.ciekawe += 1;
      if (wpisySerca.length > 1) raport.oboje += 1;
    } else raport.odrzucone += 1;
  }

  const notatki = {};
  for (const [id, t] of Object.entries(notatkiStare)) {
    if (typeof t !== 'string' || !t.trim()) continue;
    notatki[id] = t.trim().slice(0, DLUGOSC_NOTATKI);
    raport.notatki += 1;
  }
  return { decyzje, notatki, raport };
}
