/** Test przeniesienia starych zaznaczeń do nowego układu (czysta funkcja, bez sieci).
 *  node scripts/test-migracja.mjs */
import { zbudujNowyStan } from '../js/migracja.js';

let bledy = 0;
const ok = (n, w, d = '') => { if (w) console.log(`  PASS  ${n}`); else { bledy++; console.log(`  FAIL  ${n} ${d}`); } };

const kopia = (id, cena) => ({ id, ocena: 'okazja', miasto: 'Gdańsk', dzielnica: 'Oliwa', cena, metraz: 80, opis: 'x'.repeat(500), url: 'https://www.otodom.pl/a-' + id });
const stan = {
  ukryte: {
    'u1': { ts: 100, cena: 1000000, kopia: kopia('u1', 1000000) },           // tylko ukryta
    'k1': { ts: 900, cena: 1200000, kopia: kopia('k1', 1200000) },           // serce wcześniej, ukrycie później
    'k2': { ts: 100, cena: 1300000 },                                        // serce później niż ukrycie
    's1': { ts: 100, cena: 1100000 },                                        // aktywny status + ukryta
  },
  status: { 'z1': 'zadzwonic', 'o1': 'odrzucone', 's1': 'umowione', 'd1': 'do-sprawdzenia', 'n1': 'na-zywo' },
  notatki: { 'u1': '  stara notatka  ', 'h1': 'hałas', 'pusta': '   ' },
};
const osoby = {
  A: { ulubione: { h1: { ts: 50, cena: 900000, kopia: kopia('h1', 900000) }, k1: { ts: 500 }, k2: { ts: 800 }, both: { ts: 10 } }, otwarte: { x: 1 } },
  B: { ulubione: { both: { ts: 20 }, h2: 30 } },
};
const { decyzje: d, notatki, raport } = zbudujNowyStan({ stan, osoby });

ok('serduszko → ciekawa', d.h1 && d.h1.d === 'ciekawa');
ok('serduszko drugiej osoby (stary format liczby) → ciekawa', d.h2 && d.h2.d === 'ciekawa' && d.h2.ts === 30);
ok('serduszko obojga = jedna ciekawa', d.both && d.both.d === 'ciekawa' && d.both.ts === 20);
ok('liczone „oboje”', raport.oboje === 1);
ok('ukryta → odrzucona z ceną ukrycia', d.u1.d === 'odrzucona' && d.u1.cena === 1000000);
ok('odrzucona bez uwagi', !('uwaga' in d.u1));
ok('serce wcześniej niż ukrycie → odrzucona + do sprawdzenia', d.k1.d === 'odrzucona' && /sprawdź/.test(d.k1.uwaga));
ok('serce później niż ukrycie → ciekawa + do sprawdzenia', d.k2.d === 'ciekawa' && /sprawdź/.test(d.k2.uwaga));
ok('aktywny status wygrywa z ukryciem, etap zostaje', d.s1.d === 'ciekawa' && d.s1.etap === 'umowione');
ok('status zadzwonić → ciekawa z etapem', d.z1.d === 'ciekawa' && d.z1.etap === 'zadzwonic');
ok('status „na żywo” → etap obejrzane', d.n1.etap === 'obejrzane');
ok('status do sprawdzenia → ciekawa bez etapu', d.d1.d === 'ciekawa' && d.d1.etap === '');
ok('status odrzucone → odrzucona', d.o1.d === 'odrzucona');
ok('ciekawa bez serduszka ma uwagę', /bez serduszka/.test(d.z1.uwaga));
ok('notatki zostają, przycięte; puste pomijane', notatki.u1 === 'stara notatka' && notatki.h1 === 'hałas' && !('pusta' in notatki));
ok('licznik notatek', raport.notatki === 2);
ok('kopia odchudzona (opis ≤ 220 znaków)', d.u1.kopia && d.u1.kopia.opis.length === 220);
ok('kopia ma url i id', d.u1.kopia.url === 'https://www.otodom.pl/a-u1' && d.u1.kopia.id === 'u1');
ok('nic nie ginie: wszystkie id z wejścia mają decyzję',
  ['u1', 'k1', 'k2', 's1', 'z1', 'o1', 'd1', 'n1', 'h1', 'h2', 'both'].every((id) => d[id]));
ok('brak undefined w wyniku (Firestore ich nie przyjmie)', !JSON.stringify(d, (k, v) => (v === undefined ? '__undef__' : v)).includes('__undef__'));
ok('puste wejście nie wywala', Object.keys(zbudujNowyStan({}).decyzje).length === 0);
ok('wejście nie zmienione', stan.ukryte.u1.ts === 100 && osoby.A.ulubione.h1.ts === 50);

console.log(bledy ? `\n${bledy} BŁĘDÓW` : '\nWszystko w porządku');
process.exit(bledy ? 1 : 0);
