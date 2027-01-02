/* =========================================================================
   Mieszkania — wspólna baza (Firebase Firestore + logowanie e-mailem)

   Cały Firebase siedzi w tym jednym pliku i doczytuje się dopiero wtedy,
   gdy ktoś naprawdę chce się zalogować. Bez logowania strona działa na samej
   pamięci przeglądarki.

   Układ danych od wersji 3 — jeden dokument na decyzje:

     /wspolne/v3   { decyzje: {id: {d, ts, cena, etap, kopia, uwaga}}, notatki: {id: tekst},
                     migracja: {...}, wersja: 3 }
                   d = 'ciekawa' | 'odrzucona'; brak wpisu = „do przejrzenia”.
     /agent/ukryte { ukryte: {id: cena}, ts }  — kopia listy ODRZUCONYCH, którą czyta
                   codzienne zadanie (konto „agent”, tylko odczyt), żeby pomijać je w mailu.
                   Format bez zmian od poprzedniej wersji.

   STARE dokumenty (/wspolne/stan, /osoby/{uid}) nie są już używane ani zmieniane:
   przy pierwszym uruchomieniu nowej wersji zostają przeniesione do /wspolne/v3,
   a przed tym kopiowane do /wspolne/kopia_v2_*. Dzięki temu stara karta otwarta
   w przeglądarce nie może nadpisać nowych danych, a powrót do starej wersji
   strony nic nie traci.

   Identyfikatory ofert zawierają kropki („oto-86.1-4-piecki-migowo”), więc
   nigdzie nie budujemy z nich tekstowych ścieżek pól — zapisujemy je jako
   zwykłe klucze obiektu przez setDoc(..., { merge: true }).
   ========================================================================= */

import { firebaseConfig, FIREBASE_SDK } from './firebase-config.js';
import { zbudujNowyStan } from './migracja.js';

const DOK = ['wspolne', 'v3'];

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
  if (glebokosc > 5) return null;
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
  let sdk = null;          // { app, auth, db, a: auth, s: firestore }
  let uid = null;
  let odpinacz = null;
  let ostatniSync = null;
  let migracjaWToku = false;
  let ostatnieLustro = null;   // co ostatnio wysłaliśmy do /agent/ukryte

  const zdalne = { istnieje: false, decyzje: {}, notatki: {}, migracja: null };
  let oczekujace = false;

  function raportSync() {
    const stan = !navigator.onLine ? 'offline' : (oczekujace ? 'czekam' : 'zapisano');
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
    // i same wyruszają, gdy połączenie wróci.
    const db = store.initializeFirestore(aplikacja, {
      localCache: store.persistentLocalCache({ tabManager: store.persistentMultipleTabManager() }),
    });
    const uwierzytelnianie = auth.getAuth(aplikacja);
    // Emulatory tylko na komputerze lokalnym — na GitHub Pages ten warunek nigdy nie jest spełniony.
    if (naEmulatorze()) {
      store.connectFirestoreEmulator(db, '127.0.0.1', 8080);
      auth.connectAuthEmulator(uwierzytelnianie, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
    await auth.setPersistence(uwierzytelnianie, auth.browserLocalPersistence);
    sdk = { app: aplikacja, auth: uwierzytelnianie, db, a: auth, s: store };
    return sdk;
  }

  function bladOdczytu(e) {
    if (e && e.code === 'permission-denied') return 'To konto nie ma dostępu do wspólnej bazy.';
    return 'Nie udało się odczytać wspólnej bazy.';
  }
  function bladZapisu(e) {
    if (e && e.code === 'permission-denied') return 'Baza odmówiła zapisu.';
    if (e && e.code === 'resource-exhausted') return 'Wyczerpał się dzienny limit bazy.';
    return 'Nie udało się zapisać w bazie.';
  }

  /* ---------- nasłuchiwanie ---------- */
  function sluchaj() {
    const { db, s } = sdk;
    odpinacz = s.onSnapshot(
      s.doc(db, ...DOK),
      { includeMetadataChanges: true },
      (snap) => {
        oczekujace = snap.metadata.hasPendingWrites;
        if (!snap.exists()) {
          // Pierwsze uruchomienie nowej wersji: przenosimy stare dane — ale dopiero gdy
          // odpowiedział serwer, nie pamięć podręczna (w niej dokumentu może po prostu jeszcze nie być).
          if (!snap.metadata.fromCache) migruj();
          raportSync();
          return;
        }
        const d = snap.data() || {};
        zdalne.istnieje = true;
        zdalne.decyzje = d.decyzje && typeof d.decyzje === 'object' ? d.decyzje : {};
        zdalne.notatki = d.notatki && typeof d.notatki === 'object' ? d.notatki : {};
        zdalne.migracja = d.migracja && typeof d.migracja === 'object' ? d.migracja : null;
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) lustroDlaAgenta();
        raportSync();
        naStan(zdalne);
      },
      (e) => naBlad(bladOdczytu(e)),
    );
  }

  /**
   * Lista odrzuconych (samo id i cena z chwili odrzucenia) w osobnym dokumencie,
   * który czyta codzienne zadanie. Format taki sam jak przy dawnych „ukrytych”.
   * Robi to każda zalogowana osoba po każdej zmianie potwierdzonej przez serwer;
   * zapis jest identyczny u obu, więc kolejność nie ma znaczenia.
   */
  function lustroDlaAgenta() {
    if (!sdk || !uid) return;
    const mapa = {};
    for (const [id, w] of Object.entries(zdalne.decyzje)) {
      if (w && w.d === 'odrzucona') mapa[id] = typeof w.cena === 'number' ? w.cena : null;
    }
    const klucz = JSON.stringify(Object.entries(mapa).sort());
    if (klucz === ostatnieLustro) return;
    ostatnieLustro = klucz;
    const { db, s } = sdk;
    s.setDoc(s.doc(db, 'agent', 'ukryte'), { ukryte: mapa, ts: Date.now() }).catch(() => { ostatnieLustro = null; });
  }

  /**
   * Jednorazowe przeniesienie: kopia starych dokumentów → /wspolne/kopia_v2_*,
   * potem wyliczony nowy stan → /wspolne/v3 (w transakcji: gdy w tym samym czasie
   * zrobi to druga osoba, wygra pierwsza, a druga nic nie nadpisze).
   * Stare dokumenty pozostają nietknięte.
   */
  async function migruj() {
    if (migracjaWToku || !sdk || !uid) return;
    migracjaWToku = true;
    try {
      const { db, s } = sdk;
      const [stanSnap, osobySnap] = await Promise.all([
        s.getDocFromServer(s.doc(db, 'wspolne', 'stan')),
        s.getDocsFromServer(s.collection(db, 'osoby')),
      ]);
      const stan = stanSnap.exists() ? stanSnap.data() : {};
      const osoby = {};
      osobySnap.forEach((d) => { osoby[d.id] = d.data() || {}; });

      // 1) kopia bezpieczeństwa — tylko gdy jej jeszcze nie ma
      const kopie = [['kopia_v2_stan', stan], ...Object.entries(osoby).map(([id, d]) => [`kopia_v2_osoba_${id}`, d])];
      for (const [nazwa, dane] of kopie) {
        const ref = s.doc(db, 'wspolne', nazwa);
        const juz = await s.getDocFromServer(ref);
        if (!juz.exists()) await s.setDoc(ref, { zrobiona: Date.now(), przez: uid, dane: czysta(dane) });
      }

      // 2) nowy stan
      const { decyzje, notatki, raport } = zbudujNowyStan({ stan, osoby });
      const ref = s.doc(db, ...DOK);
      await s.runTransaction(db, async (t) => {
        const teraz = await t.get(ref);
        if (teraz.exists()) return;
        t.set(ref, czysta({
          wersja: 3, decyzje, notatki,
          migracja: { ts: Date.now(), przez: uid, ...raport, konflikty: raport.konflikty },
        }));
      });
    } catch (e) {
      console.error('Przeniesienie starych danych nie powiodło się:', e);
      naBlad('Nie udało się przenieść dotychczasowych zaznaczeń. Stare dane są nietknięte — spróbuj odświeżyć stronę.');
    } finally {
      migracjaWToku = false;
    }
  }

  function odepnij() {
    if (odpinacz) { try { odpinacz(); } catch { /* nieistotne */ } }
    odpinacz = null;
    zdalne.istnieje = false; zdalne.decyzje = {}; zdalne.notatki = {}; zdalne.migracja = null;
    oczekujace = false;
    ostatnieLustro = null;
  }

  /* ---------- zapisy ----------
     Świadomie nie czekamy na potwierdzenie z serwera: bez sieci obietnica
     z setDoc nie rozwiąże się aż do powrotu połączenia, a interfejs ma
     odpowiadać natychmiast. O tym, czy zapis doszedł, mówi wskaźnik
     budowany z metadata.hasPendingWrites. */
  function zapisz(pole, id, wartosc) {
    if (!sdk || !uid) return;
    const { db, s } = sdk;
    const v = wartosc === null || wartosc === undefined ? s.deleteField() : czysta(wartosc);
    s.setDoc(s.doc(db, ...DOK), { [pole]: { [id]: v } }, { merge: true }).catch((e) => naBlad(bladZapisu(e)));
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
    zapiszDecyzje: (id, wpis) => zapisz('decyzje', id, wpis),
    zapiszNotatke: (id, tekst) => zapisz('notatki', id, tekst),
    get uid() { return uid; },
    get zdalne() { return zdalne; },
  };
}
