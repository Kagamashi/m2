/**
 * Testy reguł Firestore — sprawdzają, że do wspólnej bazy wchodzą wyłącznie
 * dwa konkretne konta, a wszyscy pozostali odbijają się od ściany.
 *
 * Uruchomienie (potrzebne jest środowisko Java — emulator to program w Javie):
 *
 *     npm install
 *     npx firebase emulators:exec --only firestore "node scripts/test-reguly.mjs"
 *
 * Emulator startuje z pustą bazą i czyta firestore.rules, więc testy nie
 * dotykają prawdziwych danych.
 */

import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, collection, getDocs } from 'firebase/firestore';

const UID_A = 'eYRYQppfH6RQffqfEjR4RVslTWv2';
const UID_B = 'G2DimlVM0Acco8ToKHoaId0HeE42';
// Testy wstawiają UID agenta w miejsce znacznika, tak jak zrobi to wdrożenie.
const UID_AGENT = 'agentTestowy000000000000000';
const UID_OBCY = 'ktosZupelnieInny00000000000';

let bledy = 0;
async function sprawdz(nazwa, obietnica) {
  try {
    await obietnica;
    console.log(`  PASS  ${nazwa}`);
  } catch (e) {
    bledy += 1;
    console.log(`  FAIL  ${nazwa}`);
    console.log(`        ${String(e && e.message ? e.message : e).split('\n')[0]}`);
  }
}

const env = await initializeTestEnvironment({
  projectId: 'mieszkania-trojmiasto',
  firestore: {
    host: '127.0.0.1',
    port: 8080,
    rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8').replaceAll('WSTAW_UID_AGENTA', UID_AGENT),
  },
});

// Dane startowe wkładamy z pominięciem reguł — inaczej nie dałoby się
// przetestować odczytu przez osobę, która nic jeszcze nie zapisała.
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'wspolne', 'stan'), { ukryte: {}, status: {}, notatki: {} });
  await setDoc(doc(db, 'osoby', UID_A), { nazwa: 'A', ulubione: {}, otwarte: {} });
  await setDoc(doc(db, 'osoby', UID_B), { nazwa: 'B', ulubione: {}, otwarte: {} });
  await setDoc(doc(db, 'tajne', 'cokolwiek'), { x: 1 });
  await setDoc(doc(db, 'agent', 'ukryte'), { ukryte: { 'ogl1': 1000000 }, ts: 1 });
});

const gosc = env.unauthenticatedContext().firestore();
const obcy = env.authenticatedContext(UID_OBCY).firestore();
const a = env.authenticatedContext(UID_A).firestore();
const b = env.authenticatedContext(UID_B).firestore();
const agent = env.authenticatedContext(UID_AGENT).firestore();

console.log('\n── bez logowania ──');
await sprawdz('nie odczyta wspólnego stanu', assertFails(getDoc(doc(gosc, 'wspolne', 'stan'))));
await sprawdz('nie zapisze wspólnego stanu', assertFails(setDoc(doc(gosc, 'wspolne', 'stan'), { status: {} }, { merge: true })));
await sprawdz('nie odczyta cudzego profilu', assertFails(getDoc(doc(gosc, 'osoby', UID_A))));
await sprawdz('nie zapisze profilu', assertFails(setDoc(doc(gosc, 'osoby', UID_A), { nazwa: 'ha' }, { merge: true })));
await sprawdz('nie wylistuje osób', assertFails(getDocs(collection(gosc, 'osoby'))));

console.log('\n── obce konto (zalogowane, ale nie nasze) ──');
await sprawdz('nie odczyta wspólnego stanu', assertFails(getDoc(doc(obcy, 'wspolne', 'stan'))));
await sprawdz('nie zapisze wspólnego stanu', assertFails(setDoc(doc(obcy, 'wspolne', 'stan'), { status: {} }, { merge: true })));
await sprawdz('nie odczyta profilu domownika', assertFails(getDoc(doc(obcy, 'osoby', UID_A))));
await sprawdz('nie założy własnego profilu', assertFails(setDoc(doc(obcy, 'osoby', UID_OBCY), { nazwa: 'ja' })));

console.log('\n── pierwsze konto ──');
await sprawdz('odczyta wspólny stan', assertSucceeds(getDoc(doc(a, 'wspolne', 'stan'))));
await sprawdz('zapisze wspólny stan', assertSucceeds(setDoc(doc(a, 'wspolne', 'stan'), { status: { 'oto-1.0-x': 'zadzwonic' } }, { merge: true })));
await sprawdz('zapisze własny profil', assertSucceeds(setDoc(doc(a, 'osoby', UID_A), { nazwa: '🦊' }, { merge: true })));
await sprawdz('odczyta profil drugiej osoby', assertSucceeds(getDoc(doc(a, 'osoby', UID_B))));
await sprawdz('NIE zapisze w profilu drugiej osoby', assertFails(setDoc(doc(a, 'osoby', UID_B), { nazwa: 'podmiana' }, { merge: true })));

console.log('\n── drugie konto ──');
await sprawdz('odczyta wspólny stan', assertSucceeds(getDoc(doc(b, 'wspolne', 'stan'))));
await sprawdz('zapisze własny profil', assertSucceeds(setDoc(doc(b, 'osoby', UID_B), { ulubione: { 'oto-1.0-x': { ts: 1, cena: 500000, kopia: null } } }, { merge: true })));
await sprawdz('NIE zapisze w profilu pierwszej osoby', assertFails(setDoc(doc(b, 'osoby', UID_A), { nazwa: 'podmiana' }, { merge: true })));

console.log('\n── konto agenta (tylko lista ukrytych) ──');
await sprawdz('odczyta listę ukrytych', assertSucceeds(getDoc(doc(agent, 'agent', 'ukryte'))));
await sprawdz('NIE zapisze listy ukrytych', assertFails(setDoc(doc(agent, 'agent', 'ukryte'), { ukryte: {} })));
await sprawdz('NIE odczyta wspólnego stanu (statusy, notatki)', assertFails(getDoc(doc(agent, 'wspolne', 'stan'))));
await sprawdz('NIE odczyta profilu domownika', assertFails(getDoc(doc(agent, 'osoby', UID_A))));
await sprawdz('NIE zapisze wspólnego stanu', assertFails(setDoc(doc(agent, 'wspolne', 'stan'), { status: {} }, { merge: true })));
await sprawdz('obce konto NIE odczyta listy ukrytych', assertFails(getDoc(doc(obcy, 'agent', 'ukryte'))));
await sprawdz('gość NIE odczyta listy ukrytych', assertFails(getDoc(doc(gosc, 'agent', 'ukryte'))));
await sprawdz('domownik zapisze listę ukrytych', assertSucceeds(setDoc(doc(a, 'agent', 'ukryte'), { ukryte: { 'ogl2': 900000 }, ts: 2 })));

console.log('\n── ścieżki spoza układu ──');
await sprawdz('domownik nie sięgnie do nieopisanej kolekcji', assertFails(getDoc(doc(a, 'tajne', 'cokolwiek'))));
await sprawdz('domownik nie założy nieopisanej kolekcji', assertFails(setDoc(doc(a, 'cokolwiek', 'x'), { y: 1 })));

await env.cleanup();

console.log(`\nBŁĘDÓW: ${bledy}`);
if (bledy) process.exit(1);
console.log('✓ Reguły wpuszczają tylko te dwa konta.');
