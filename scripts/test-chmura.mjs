/**
 * Test wspólnej listy na żywo: dwa osobne okna przeglądarki, dwa różne konta,
 * praca bez sieci i dogonienie bazy po powrocie połączenia.
 *
 * Uruchomienie (potrzebne: Java dla emulatorów i serwer statyczny na 8731):
 *
 *     python3 -m http.server 8731 --bind 127.0.0.1 &
 *     npx firebase emulators:exec --only firestore,auth --project mieszkania-trojmiasto \
 *       "node scripts/test-chmura.mjs"
 *
 * Każde okno dostaje własny katalog profilu, więc mają osobne localStorage
 * i osobne zalogowanie — tak jak dwa prawdziwe telefony.
 */

import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROJEKT = 'mieszkania-trojmiasto';
const AUTH = 'http://127.0.0.1:9099';
const STRONA = 'http://127.0.0.1:8731/index.html?dane=_test-data&emulator=1';

// UWAGA: te adresy i hasła są zmyślone i istnieją wyłącznie w emulatorze, który
// za każdym razem startuje z pustą bazą. Nie są to prawdziwe konta i nigdy nie
// wolno wpisywać tu tych prawdziwych — repozytorium jest publiczne.
// UID-y muszą się zgadzać z firestore.rules, bo inaczej reguły odbiją testy.
const KONTA = [
  { uid: 'eYRYQppfH6RQffqfEjR4RVslTWv2', email: 'jedno@test.local', haslo: 'tajne-haslo-1', podpis: '🦊' },
  { uid: 'G2DimlVM0Acco8ToKHoaId0HeE42', email: 'drugie@test.local', haslo: 'tajne-haslo-2', podpis: '🐢' },
];

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

let bledy = 0;
const ok = (nazwa, warunek, dodatek = '') => {
  if (warunek) console.log(`  PASS  ${nazwa}`);
  else { bledy += 1; console.log(`  FAIL  ${nazwa}${dodatek ? ` :: ${dodatek}` : ''}`); }
};
const naglowek = (t) => console.log(`\n── ${t} ──`);
const spij = (ms) => new Promise((r) => setTimeout(r, ms));

/* =========================================================================
   Najmniejszy możliwy sterownik Chrome po protokole DevTools.
   Node 26 ma WebSocket w standardzie, więc nie trzeba niczego instalować.
   ========================================================================= */
class Cdp {
  constructor(ws) { this.ws = ws; this.nr = 0; this.czekaja = new Map(); }

  static async polacz(port) {
    const info = await czekajNaJson(`http://127.0.0.1:${port}/json/version`);
    const ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise((gotowe, blad) => { ws.onopen = gotowe; ws.onerror = () => blad(new Error('WebSocket nie wstał')); });
    const c = new Cdp(ws);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const czeka = m.id && c.czekaja.get(m.id);
      if (!czeka) return;
      c.czekaja.delete(m.id);
      if (m.error) czeka.blad(new Error(`${m.error.message}`));
      else czeka.gotowe(m.result);
    };
    return c;
  }

  wyslij(metoda, parametry = {}, sessionId) {
    const id = ++this.nr;
    return new Promise((gotowe, blad) => {
      this.czekaja.set(id, { gotowe, blad });
      this.ws.send(JSON.stringify({ id, method: metoda, params: parametry, ...(sessionId ? { sessionId } : {}) }));
      setTimeout(() => {
        if (!this.czekaja.has(id)) return;
        this.czekaja.delete(id);
        blad(new Error(`${metoda}: brak odpowiedzi`));
      }, 30000);
    });
  }
}

async function czekajNaJson(url, prob = 60) {
  for (let i = 0; i < prob; i += 1) {
    try {
      const o = await fetch(url);
      if (o.ok) return await o.json();
    } catch { /* jeszcze nie wstało */ }
    await spij(250);
  }
  throw new Error(`nie doczekałem się ${url}`);
}

/** Jedno okno przeglądarki z własnym profilem — czyli własnym localStorage i logowaniem. */
class Okno {
  constructor(nazwa, proces, cdp, sesja, profil) {
    Object.assign(this, { nazwa, proces, cdp, sesja, profil });
  }

  static async uruchom(nazwa, port) {
    const profil = await mkdtemp(join(tmpdir(), `mieszkania-${nazwa}-`));
    const proces = spawn(CHROME, [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profil}`,
      '--no-first-run', '--no-default-browser-check', '--disable-gpu',
      '--window-size=1440,1000',
      'about:blank',
    ], { stdio: 'ignore' });

    const cdp = await Cdp.polacz(port);
    const { targetId } = await cdp.wyslij('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.wyslij('Target.attachToTarget', { targetId, flatten: true });
    for (const d of ['Page.enable', 'Runtime.enable', 'Network.enable']) await cdp.wyslij(d, {}, sessionId);
    return new Okno(nazwa, proces, cdp, sessionId, profil);
  }

  async idzDo(url) {
    await this.cdp.wyslij('Page.navigate', { url }, this.sesja);
    await this.czekaj('Boolean(document.querySelector("#cards .card"))', 20000);
    // kliknięcia w „Otwórz ofertę” nie mają nas wyrzucać ze strony
    await this.ocen(`document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[target="_blank"]');
      if (a) e.preventDefault();
    }, true);
    return true;`);
  }

  /**
   * Krótkie wyrażenie opakowujemy w „return”, dłuższy kawałek kodu musi mieć
   * własne „return” — inaczej nie da się odróżnić wartości od ciągu instrukcji.
   */
  async ocen(wyrazenie) {
    const maZwrot = /(^|[^\w.$])return[\s(]/.test(wyrazenie);
    const r = await this.cdp.wyslij('Runtime.evaluate', {
      expression: `(() => { ${maZwrot ? wyrazenie : `return (${wyrazenie});`} })()`,
      awaitPromise: true, returnByValue: true,
    }, this.sesja);
    if (r.exceptionDetails) {
      const e = r.exceptionDetails;
      throw new Error(`${this.nazwa}: ${(e.exception && e.exception.description) || e.text}`);
    }
    return r.result.value;
  }

  async czekaj(wyrazenie, ms = 8000) {
    const koniec = Date.now() + ms;
    let ostatni;
    while (Date.now() < koniec) {
      try { ostatni = await this.ocen(wyrazenie); if (ostatni) return ostatni; }
      catch (e) { ostatni = String(e.message); }
      await spij(120);
    }
    throw new Error(`${this.nazwa}: nie doczekałem się „${wyrazenie}” (ostatnio: ${JSON.stringify(ostatni)})`);
  }

  /** Czy doczekaliśmy się warunku — bez wyjątku, do asercji „nie powinno się stać”. */
  async moze(wyrazenie, ms = 2500) {
    try { await this.czekaj(wyrazenie, ms); return true; } catch { return false; }
  }

  /** Zrzut ekranu przy zadanej szerokości i motywie — do obejrzenia gołym okiem. */
  async zrzut(plik, { szerokosc, wysokosc = 1200, ciemny }) {
    await this.cdp.wyslij('Emulation.setDeviceMetricsOverride', {
      width: szerokosc, height: wysokosc, deviceScaleFactor: 2, mobile: szerokosc < 600,
    }, this.sesja);
    await this.cdp.wyslij('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: ciemny ? 'dark' : 'light' }],
    }, this.sesja);
    await spij(700);                            // niech dobiegną przejścia motywu
    const { data } = await this.cdp.wyslij('Page.captureScreenshot', { format: 'png' }, this.sesja);
    await writeFile(plik, Buffer.from(data, 'base64'));
    await this.cdp.wyslij('Emulation.clearDeviceMetricsOverride', {}, this.sesja);
    return plik;
  }

  async siec(dostepna) {
    await this.cdp.wyslij('Network.emulateNetworkConditions', {
      offline: !dostepna, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    }, this.sesja);
  }

  async zaloguj(konto) {
    await this.ocen(`
      document.querySelector('#btn-konto').click();
      return true;
    `);
    await this.czekaj('!document.querySelector("#konto").hidden');
    await this.ocen(`
      document.querySelector('#konto-email').value = ${JSON.stringify(konto.email)};
      document.querySelector('#konto-haslo').value = ${JSON.stringify(konto.haslo)};
      document.querySelector('#konto-form').requestSubmit();
      return true;
    `);
    await this.czekaj('document.querySelector("#btn-konto").classList.contains("icon-btn--on")', 25000);
  }

  async ustawPodpis(podpis) {
    await this.ocen(`
      document.querySelector('#btn-konto').click();
      document.querySelector('#konto-nazwa').value = ${JSON.stringify(podpis)};
      document.querySelector('#konto-zapisz').click();
      document.querySelector('#konto-close-in').click();
      return true;
    `);
  }

  async pokazWidok(id) {
    await this.ocen(`document.querySelector('#v-${id}').click(); return true;`);
    await spij(250);
  }

  /** Skrót do karty po id oferty — w aktualnie pokazywanym widoku. */
  karta(id, dalej = '') {
    return `document.querySelector('#cards .card[data-id="${id}"]')${dalej}`;
  }

  async zamknij() {
    try { this.proces.kill('SIGKILL'); } catch { /* już nie żyje */ }
    await rm(this.profil, { recursive: true, force: true }).catch(() => {});
  }
}

/* =========================================================================
   Konta w emulatorze — z góry ustalone UID-y, bo reguły patrzą właśnie na nie.
   ========================================================================= */
async function zalozKonta() {
  for (const k of KONTA) {
    const odp = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJEKT}/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({ localId: k.uid, email: k.email, password: k.haslo, emailVerified: true }),
    });
    if (!odp.ok) throw new Error(`nie założyłem konta ${k.uid}: ${odp.status} ${await odp.text()}`);
  }
}

/* =========================================================================
   SCENARIUSZ
   ========================================================================= */
const okna = [];
try {
  await czekajNaJson(`${AUTH}/`).catch(() => { throw new Error('emulator logowania nie odpowiada na 9099'); });
  await zalozKonta();

  const a = await Okno.uruchom('A', 9222);
  const b = await Okno.uruchom('B', 9223);
  okna.push(a, b);

  naglowek('przed zalogowaniem');
  await a.idzDo(STRONA);
  ok('bez logowania nie ma pól statusu i notatki',
    await a.ocen(`${a.karta('t-dlugi', '.querySelector(".card__shared").hidden')}`));
  ok('bez logowania filtr statusu jest schowany',
    await a.ocen('document.querySelector("#field-status").hidden'));

  // coś polubionego jeszcze przed logowaniem — scalenie nie ma prawa tego zgubić
  await a.ocen(`${a.karta('t-powrot', '.querySelector(".card__like").click()')}; return true;`);
  ok('lokalne serduszko jest przed zalogowaniem',
    await a.czekaj(`${a.karta('t-powrot', '.querySelector(".card__like").getAttribute("aria-pressed")')} === "true"`));

  naglowek('logowanie dwóch osób');
  await a.zaloguj(KONTA[0]);
  await a.ustawPodpis(KONTA[0].podpis);
  ok('A jest zalogowane', await a.ocen('document.querySelector("#btn-konto").classList.contains("icon-btn--on")'));
  ok('A widzi pola statusu i notatki',
    await a.czekaj(`${a.karta('t-dlugi', '.querySelector(".card__shared").hidden')} === false`));
  ok('serduszko sprzed logowania przetrwało scalenie',
    await a.ocen(`${a.karta('t-powrot', '.querySelector(".card__like").getAttribute("aria-pressed")')} === "true"`));

  await b.idzDo(STRONA);
  await b.zaloguj(KONTA[1]);
  await b.ustawPodpis(KONTA[1].podpis);
  ok('B jest zalogowane', await b.ocen('document.querySelector("#btn-konto").classList.contains("icon-btn--on")'));

  naglowek('wspólne ukrywanie — bez odświeżania');
  const ukrytychPrzed = Number(await b.ocen('document.querySelector("#v-ukryte-n").textContent'));
  await a.ocen(`${a.karta('t-ukryta', '.querySelector(".card__hide").click()')}; return true;`);
  ok('B zobaczyło ukrycie zrobione przez A',
    await b.moze(`Number(document.querySelector("#v-ukryte-n").textContent) === ${ukrytychPrzed + 1}`, 10000));
  await b.pokazWidok('ukryte');
  ok('ukryta oferta jest u B na liście ukrytych',
    await b.moze(`Boolean(${b.karta('t-ukryta')})`, 6000));
  await b.pokazWidok('dzien');

  naglowek('wspólny status i notatka');
  await a.ocen(`
    const k = ${a.karta('t-dlugi')};
    const s = k.querySelector('.card__status');
    s.value = 'zadzwonic';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    const n = k.querySelector('.card__note');
    n.value = 'zapytać o piwnicę';
    n.dispatchEvent(new Event('input', { bubbles: true }));
    n.dispatchEvent(new Event('blur'));
    return true;
  `);
  ok('B widzi status ustawiony przez A',
    await b.moze(`${b.karta('t-dlugi', '.querySelector(".chip--status").textContent')}.includes('Zadzwonić')`, 10000));
  ok('B widzi notatkę ustawioną przez A',
    await b.moze(`${b.karta('t-dlugi', '.querySelector(".card__note").value')} === 'zapytać o piwnicę'`, 8000));

  naglowek('serduszka osobne, ale widoczne');
  await a.ocen(`${a.karta('t-bez-dzielnicy', '.querySelector(".card__like").click()')}; return true;`);
  ok('B widzi serduszko A z jego podpisem',
    await b.moze(`${b.karta('t-bez-dzielnicy', '.querySelector(".chip--oni").textContent')}.includes('🦊')`, 10000));
  ok('serduszko A nie zapaliło się u B jako własne',
    await b.ocen(`${b.karta('t-bez-dzielnicy', '.querySelector(".card__like").getAttribute("aria-pressed")')} === "false"`));

  await b.ocen(`${b.karta('t-bez-dzielnicy', '.querySelector(".card__like").click()')}; return true;`);
  ok('A widzi wyróżnienie „podoba się Wam obojgu”',
    await a.moze(`${a.karta('t-bez-dzielnicy', '.classList.contains("card--oboje")')}`, 10000));
  ok('B też widzi to wyróżnienie',
    await b.moze(`${b.karta('t-bez-dzielnicy', '.classList.contains("card--oboje")')}`, 6000));

  await b.pokazWidok('ulubione');
  ok('polubienia obojga są w jednym widoku „Ulubione”',
    await b.moze(`Boolean(${b.karta('t-powrot')}) && Boolean(${b.karta('t-bez-dzielnicy')})`, 8000));
  await b.pokazWidok('dzien');

  naglowek('„Otwarta” zostaje przy jednej osobie');
  await a.ocen(`${a.karta('t-niepewna', '.querySelector(".btn--open").click()')}; return true;`);
  ok('A ma ofertę oznaczoną jako otwartą',
    await a.czekaj(`${a.karta('t-niepewna', '.classList.contains("card--open")')}`));
  await spij(2500);
  ok('B nie dostało cudzego „Otwarta”',
    await b.ocen(`${b.karta('t-niepewna', '.classList.contains("card--open")')} === false`));

  naglowek('filtr po statusie');
  await a.pokazWidok('ulubione');
  await a.ocen(`
    const s = document.querySelector('#f-status');
    s.value = 'umowione';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  `);
  ok('filtr „umówione” opróżnia listę ulubionych',
    await a.moze('document.querySelectorAll("#cards .card").length === 0', 4000));
  await a.ocen(`
    const s = document.querySelector('#f-status');
    s.value = '';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  `);
  ok('po wyczyszczeniu filtru ulubione wracają',
    await a.moze('document.querySelectorAll("#cards .card").length > 0', 4000));
  await a.pokazWidok('dzien');

  naglowek('praca bez sieci');
  await a.siec(false);
  ok('A pokazuje, że jest bez sieci',
    await a.moze('document.querySelector("#sync").dataset.stan === "offline"', 8000));
  await a.ocen(`${a.karta('t-http', '.querySelector(".card__hide").click()')}; return true;`);
  ok('ukrycie bez sieci działa od razu u A',
    await a.moze(`${a.karta('t-http')} === null`, 5000));
  ok('B jeszcze tego nie widzi, bo A nie ma połączenia',
    !(await b.moze(`${b.karta('t-http')} === null`, 3000)));

  await a.siec(true);
  ok('po powrocie sieci A melduje zapis',
    await a.moze('document.querySelector("#sync").dataset.stan === "zapisano"', 20000));
  ok('B dostało zmianę zrobioną bez sieci',
    await b.moze(`${b.karta('t-http')} === null`, 20000));

  if (process.env.ZRZUTY) {
    naglowek('zrzuty ekranu');
    const katalog = process.env.ZRZUTY;
    await mkdir(katalog, { recursive: true });
    for (const widok of ['dzien', 'ulubione']) {
      await a.pokazWidok(widok);
      for (const [etykieta, szerokosc] of [['telefon', 390], ['komputer', 1440]]) {
        for (const ciemny of [false, true]) {
          const plik = join(katalog, `${widok}-${etykieta}-${ciemny ? 'ciemny' : 'jasny'}.png`);
          await a.zrzut(plik, { szerokosc, wysokosc: szerokosc < 600 ? 1500 : 1150, ciemny });
          console.log(`  zapisano  ${plik}`);
        }
      }
    }
    await a.pokazWidok('dzien');
  }

  naglowek('wylogowanie');
  await a.ocen(`
    document.querySelector('#btn-konto').click();
    document.querySelector('#konto-wyloguj').click();
    return true;
  `);
  ok('po wylogowaniu pola wspólne znikają',
    await a.moze(`${a.karta('t-dlugi', '.querySelector(".card__shared").hidden')} === true`, 10000));
  ok('po wylogowaniu zaznaczenia zostają na urządzeniu',
    await a.ocen(`${a.karta('t-powrot', '.querySelector(".card__like").getAttribute("aria-pressed")')} === "true"`));
} catch (e) {
  bledy += 1;
  console.log(`\n  WYJĄTEK  ${e && e.message ? e.message : e}`);
} finally {
  for (const o of okna) await o.zamknij();
}

console.log(`\nBŁĘDÓW: ${bledy}`);
process.exit(bledy ? 1 : 0);
