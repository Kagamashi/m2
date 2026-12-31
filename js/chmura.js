/* =========================================================================
   Mieszkania — wspólna baza (Firebase Firestore + logowanie e-mailem)

   Cały Firebase siedzi w tym jednym pliku i doczytuje się dopiero wtedy,
   gdy ktoś naprawdę chce się zalogować. Strona bez logowania działa
   dokładnie tak jak wcześniej, wyłącznie na pamięci przeglądarki.

   Układ danych w bazie — trzy dokumenty, nie trzy kolekcje po jednym
   dokumencie na ofertę. Dzięki temu pełne wczytanie to 3 odczyty zamiast
   kilku tysięcy, co trzyma nas daleko od dziennych limitów planu Spark
   (po ich przekroczeniu Firestore milknie do końca miesiąca, nie do końca dnia):

     /wspolne/stan   { ukryte: {id: wpis}, status: {id: tekst}, notatki: {id: tekst} }
     /osoby/{uid}    { nazwa, ulubione: {id: wpis}, otwarte: {id: znacznik} }
     /agent/ukryte   { ukryte: {id: cena}, ts }  — kopia samej listy ukrytych,
                     dla codziennego zadania, które filtruje maile (czyta ją
                     osobne konto tylko do odczytu; statusów i notatek nie widzi)

   Identyfikatory ofert zawierają kropki („oto-86.1-4-piecki-migowo”), więc
   nigdzie nie budujemy z nich tekstowych ścieżek pól — zapisujemy je jako
   zwykłe klucze obiektu przez setDoc(..., { merge: true }), gdzie kropka nie
   ma znaczenia specjalnego.
   ========================================================================= */

import { firebaseConfig, FIREBASE_SDK } from './firebase-config.js';

const DOK_WSPOLNY = ['wspolne', 'stan'];

/** Czy mamy gadać z emulatorami zamiast z prawdziwą bazą. */
function naEmulatorze() {
  const lokalnie = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  return lokalnie && new URLSearchParams(location.search).get('emulator') === '1';
}

/* ---------- czyszczenie danych przed zapisem ----------
   Firestore odrzuca undefined i funkcje, a zagnieżdżone tablice są
   niedozwolone. Przepuszczamy tylko to, co na pewno się zapisze. */
function czysta(v, glebokosc = 0) {
  if (v === null) return null;
  const t = typeof v;
  if (t === 'string' || t === 'boolean') return v;
  if (t === 'number') return Number.isFinite(v) ? v : null;
  if (glebokosc > 4) return null;
  if (Array.isArray(v)) {
    return v
      .map((x) => (Array.isArray(x) ? null : czysta(x, glebokosc + 1)))
      .filter((x) => x !== null);
  }
  if (t === 'object') {
    const out = {};
    for (const [k, w] of Object.entries(v)) {
      if (w === undefined || typeof w === 'function') continue;
      out[k] = czysta(w, glebokosc + 1);
    }
    return out;
  }
  return null;
}

/* ---------- komunikaty o błędach logowania ---------- */
const BLEDY = {
  'auth/invalid-credential': 'Nie pasuje e-mail albo hasło.',
  'auth/invalid-email': 'To nie wygląda na adres e-mail.',
  'auth/user-disabled': 'To konto zostało wyłączone.',
  'auth/user-not-found': 'Nie pasuje e-mail albo hasło.',
  'auth/wrong-password': 'Nie pasuje e-mail albo hasło.',
  'auth/missing-password': 'Wpisz hasło.',
  'auth/too-many-requests': 'Za dużo prób pod rząd. Odczekaj chwilę.',
  'auth/network-request-failed': 'Brak połączenia z siecią.',
  'auth/admin-restricted-operation': 'Zakładanie nowych kont jest wyłączone.',
  'auth/operation-not-allowed': 'Logowanie e-mailem nie jest włączone w konsoli Firebase.',
  'auth/unauthorized-domain': 'Ta domena nie jest dopuszczona w ustawieniach Firebase.',
};
function opisBledu(e) {
  const kod = e && e.code ? String(e.code) : '';
  return BLEDY[kod] || 'Nie udało się zalogować. Spróbuj jeszcze raz.';
}

/* =========================================================================
   Tworzy obiekt obsługi chmury. Nic nie pobiera, dopóki nie wywołasz
   polacz() — a to robimy tylko wtedy, gdy ktoś chce się logować albo
   gdy w przeglądarce został ślad po wcześniejszym logowaniu.
   ========================================================================= */
export function utworzChmure({ naStan, naLogowanie, naSync, naBlad }) {
  let sdk = null;          // { app, auth, db, fn: {...} }
  let uid = null;
  let odpinacze = [];
  let ostatniSync = null;

  const zdalne = {
    wspolne: { ukryte: {}, status: {}, notatki: {} },
    osoby: {},             // uid -> { nazwa, ulubione, otwarte }
  };
  const oczekujace = { wspolne: false, osoby: false };
  let ostatnieLustro = null;   // co ostatnio wysłaliśmy do /agent/ukryte

  function raportSync() {
    const czeka = oczekujace.wspolne || oczekujace.osoby;
    const stan = !navigator.onLine ? 'offline' : (czeka ? 'czekam' : 'zapisano');
    if (stan === ostatniSync) return;
    ostatniSync = stan;
    naSync(stan);
  }
  window.addEventListener('online', raportSync);
  window.addEventListener('offline', raportSync);

  /** Doczytuje SDK z CDN-u — raz, w przypiętej wersji. */
  async function wczytajSdk() {
    if (sdk) return sdk;
    const [app, auth, store] = await Promise.all([
      import(`${FIREBASE_SDK}/firebase-app.js`),
      import(`${FIREBASE_SDK}/firebase-auth.js`),
      import(`${FIREBASE_SDK}/firebase-firestore.js`),
    ]);

    const aplikacja = app.initializeApp(firebaseConfig);

    // Pamięć trwała: strona działa bez sieci, a zapisy czekają w kolejce
    // i same wyruszają, gdy połączenie wróci. persistentMultipleTabManager
    // pozwala trzymać otwartych kilka kart naraz.
    const db = store.initializeFirestore(aplikacja, {
      localCache: store.persistentLocalCache({
        tabManager: store.persistentMultipleTabManager(),
      }),
    });

    const uwierzytelnianie = auth.getAuth(aplikacja);

    // Tryb testowy: emulatory Firebase zamiast prawdziwej bazy. Włącza się
    // wyłącznie na komputerze lokalnym — na GitHub Pages ten warunek nigdy
    // nie jest spełniony, więc parametr w adresie nic tam nie zmieni.
    if (naEmulatorze()) {
      store.connectFirestoreEmulator(db, '127.0.0.1', 8080);
      auth.connectAuthEmulator(uwierzytelnianie, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
    // Na webie „local” jest domyślne, ale ustawiamy wprost: logowanie ma
    // przetrwać zamknięcie karty i aplikacji z ekranu początkowego.
    await auth.setPersistence(uwierzytelnianie, auth.browserLocalPersistence);

    sdk = { app: aplikacja, auth: uwierzytelnianie, db, a: auth, s: store };
    return sdk;
  }

  /* ---------- nasłuchiwanie ---------- */
  function sluchaj() {
    const { db, s } = sdk;

    odpinacze.push(s.onSnapshot(
      s.doc(db, ...DOK_WSPOLNY),
      { includeMetadataChanges: true },
      (snap) => {
        const d = snap.data() || {};
        zdalne.wspolne = {
          ukryte: d.ukryte && typeof d.ukryte === 'object' ? d.ukryte : {},
          status: d.status && typeof d.status === 'object' ? d.status : {},
          notatki: d.notatki && typeof d.notatki === 'object' ? d.notatki : {},
        };
        oczekujace.wspolne = snap.metadata.hasPendingWrites;
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) lustroDlaAgenta();
        raportSync();
        naStan(zdalne, 'wspolne');
      },
      (e) => naBlad(bladOdczytu(e)),
    ));

    odpinacze.push(s.onSnapshot(
      s.collection(db, 'osoby'),
      { includeMetadataChanges: true },
      (snap) => {
        const osoby = {};
        snap.forEach((dok) => {
          const d = dok.data() || {};
          osoby[dok.id] = {
            nazwa: typeof d.nazwa === 'string' ? d.nazwa : '',
            ulubione: d.ulubione && typeof d.ulubione === 'object' ? d.ulubione : {},
            otwarte: d.otwarte && typeof d.otwarte === 'object' ? d.otwarte : {},
          };
        });
        zdalne.osoby = osoby;
        oczekujace.osoby = snap.metadata.hasPendingWrites;
        raportSync();
        naStan(zdalne, 'osoby');
      },
      (e) => naBlad(bladOdczytu(e)),
    ));
  }

  /**
   * Kopiuje listę ukrytych (samo id i cenę z chwili ukrycia) do osobnego
   * dokumentu, który czyta codzienne zadanie. Robi to każda zalogowana osoba
   * po każdej zmianie potwierdzonej przez serwer; zapis jest identyczny u obu,
   * więc kolejność nie ma znaczenia. Pierwsze wczytanie po wdrożeniu uzupełnia
   * też to, co ukryto wcześniej. Błędu nie pokazujemy: to dodatek, a przed
   * opublikowaniem reguł baza i tak odmówi.
   */
  function lustroDlaAgenta() {
    if (!sdk || !uid) return;
    const mapa = {};
    for (const [id, w] of Object.entries(zdalne.wspolne.ukryte)) {
      mapa[id] = w && typeof w.cena === 'number' ? w.cena : null;
    }
    const klucz = JSON.stringify(Object.entries(mapa).sort());
    if (klucz === ostatnieLustro) return;
    ostatnieLustro = klucz;
    const { db, s } = sdk;
    s.setDoc(s.doc(db, 'agent', 'ukryte'), { ukryte: mapa, ts: Date.now() })
      .catch(() => { ostatnieLustro = null; });
  }

  function bladOdczytu(e) {
    if (e && e.code === 'permission-denied') {
      return 'To konto nie ma dostępu do wspólnej bazy.';
    }
    return 'Nie udało się odczytać wspólnej bazy.';
  }

  function odepnij() {
    for (const f of odpinacze) { try { f(); } catch { /* nieistotne */ } }
    odpinacze = [];
    zdalne.wspolne = { ukryte: {}, status: {}, notatki: {} };
    zdalne.osoby = {};
    oczekujace.wspolne = false;
    oczekujace.osoby = false;
    ostatnieLustro = null;
  }

  /* ---------- zapisy ----------
     Świadomie nie czekamy na potwierdzenie z serwera: bez sieci obietnica
     z setDoc nie rozwiąże się aż do powrotu połączenia, a interfejs ma
     odpowiadać natychmiast. O tym, czy zapis doszedł, mówi wskaźnik
     budowany z metadata.hasPendingWrites. */
  function zapiszWspolne(pole, id, wartosc) {
    if (!sdk || !uid) return;
    const { db, s } = sdk;
    const v = wartosc === null ? s.deleteField() : czysta(wartosc);
    s.setDoc(s.doc(db, ...DOK_WSPOLNY), { [pole]: { [id]: v } }, { merge: true })
      .catch((e) => naBlad(bladZapisu(e)));
  }

  function zapiszOsobiste(pole, id, wartosc) {
    if (!sdk || !uid) return;
    const { db, s } = sdk;
    const v = wartosc === null ? s.deleteField() : czysta(wartosc);
    s.setDoc(s.doc(db, 'osoby', uid), { [pole]: { [id]: v } }, { merge: true })
      .catch((e) => naBlad(bladZapisu(e)));
  }

  function ustawNazwe(nazwa) {
    if (!sdk || !uid) return;
    const { db, s } = sdk;
    s.setDoc(s.doc(db, 'osoby', uid), { nazwa: String(nazwa).slice(0, 40) }, { merge: true })
      .catch((e) => naBlad(bladZapisu(e)));
  }

  function bladZapisu(e) {
    if (e && e.code === 'permission-denied') return 'Baza odmówiła zapisu.';
    if (e && e.code === 'resource-exhausted') return 'Wyczerpał się dzienny limit bazy.';
    return 'Nie udało się zapisać w bazie.';
  }

  /**
   * Pierwsze połączenie lokalnych zapisów z bazą. Niczego nie kasuje:
   * bierze sumę obu stron, a przy konflikcie nowszy znacznik czasu.
   * Jeden zapis na dokument, więc kosztuje to dwa zapisy, nie dwa tysiące.
   */
  function scal(lokalne) {
    if (!sdk || !uid) return false;
    const { db, s } = sdk;

    const nowszy = (a, b) => {
      if (!a) return b;
      if (!b) return a;
      return (a.ts || 0) >= (b.ts || 0) ? a : b;
    };

    const wspolne = {};
    for (const pole of ['ukryte']) {
      const suma = {};
      const zdal = zdalne.wspolne[pole] || {};
      for (const [id, w] of Object.entries(lokalne[pole] || {})) suma[id] = nowszy(w, zdal[id]);
      if (Object.keys(suma).length) wspolne[pole] = czysta(suma);
    }
    for (const pole of ['status', 'notatki']) {
      const suma = {};
      const zdal = zdalne.wspolne[pole] || {};
      for (const [id, w] of Object.entries(lokalne[pole] || {})) {
        if (typeof w === 'string' && w.trim() && !zdal[id]) suma[id] = w;
      }
      if (Object.keys(suma).length) wspolne[pole] = czysta(suma);
    }

    const moje = zdalne.osoby[uid] || { ulubione: {}, otwarte: {} };
    const osobiste = {};

    const ulubione = {};
    for (const [id, w] of Object.entries(lokalne.ulubione || {})) {
      ulubione[id] = nowszy(w, moje.ulubione[id]);
    }
    if (Object.keys(ulubione).length) osobiste.ulubione = czysta(ulubione);

    const otwarte = {};
    for (const [id, ts] of Object.entries(lokalne.otwarte || {})) {
      const stary = moje.otwarte[id];
      // „otwarte” trzymamy od pierwszego otwarcia, więc wygrywa wcześniejszy
      otwarte[id] = typeof stary === 'number' ? Math.min(stary, ts) : ts;
    }
    if (Object.keys(otwarte).length) osobiste.otwarte = czysta(otwarte);

    const roboty = [];
    if (Object.keys(wspolne).length) {
      roboty.push(s.setDoc(s.doc(db, ...DOK_WSPOLNY), wspolne, { merge: true }));
    }
    if (Object.keys(osobiste).length) {
      roboty.push(s.setDoc(s.doc(db, 'osoby', uid), osobiste, { merge: true }));
    }
    // Bez sieci te obietnice poczekają na połączenie — nie blokujemy nimi
    // interfejsu, bo lokalna pamięć podręczna i tak już ma nowy stan.
    Promise.all(roboty).catch((e) => naBlad(bladZapisu(e)));

    // Zwracamy, czy cokolwiek poszło do zapisu. Gdy nie — nie ma na co czekać
    // i strona może od razu pokazać to, co przyszło z bazy.
    return roboty.length > 0;
  }

  /* ---------- logowanie ---------- */
  async function polacz() {
    await wczytajSdk();
    const { auth, a } = sdk;
    return new Promise((gotowe) => {
      let pierwszy = true;
      a.onAuthStateChanged(auth, (user) => {
        const nowy = user ? user.uid : null;
        if (nowy === uid && !pierwszy) return;
        uid = nowy;
        odepnij();
        if (uid) { sluchaj(); raportSync(); } else { ostatniSync = null; naSync(null); }
        naLogowanie(uid);
        if (pierwszy) { pierwszy = false; gotowe(uid); }
      });
    });
  }

  async function zaloguj(email, haslo) {
    await wczytajSdk();
    const { auth, a } = sdk;
    try {
      await a.signInWithEmailAndPassword(auth, email, haslo);
      return { ok: true };
    } catch (e) {
      return { ok: false, blad: opisBledu(e) };
    }
  }

  async function wyloguj() {
    if (!sdk) return;
    try { await sdk.a.signOut(sdk.auth); } catch { /* i tak odpinamy */ }
  }

  return {
    polacz,
    zaloguj,
    wyloguj,
    scal,
    ustawNazwe,
    zapiszWspolne,
    zapiszOsobiste,
    get uid() { return uid; },
    get zdalne() { return zdalne; },
  };
}
