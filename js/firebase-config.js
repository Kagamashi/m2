// Publiczna konfiguracja aplikacji webowej Firebase.
//
// To NIE jest sekret: identyczne dane widzi każdy, kto otworzy stronę, i tak
// ma być. Dostępu pilnują reguły Firestore (firestore.rules — wpuszczają tylko
// dwa konkretne UID-y) oraz wyłączona w konsoli rejestracja nowych kont.
// Haseł ani adresów e-mail nie ma tu i nie powinno być nigdzie w repozytorium.

export const firebaseConfig = {
  apiKey: 'AIzaSyD_6qNCIZiJczwvQJhWwohPkcHwz6mdGFI',
  authDomain: 'mieszkania-trojmiasto.firebaseapp.com',
  projectId: 'mieszkania-trojmiasto',
  storageBucket: 'mieszkania-trojmiasto.firebasestorage.app',
  messagingSenderId: '429794587137',
  appId: '1:429794587137:web:742bfecf55d03095b78600',
};

// Wersja SDK przypięta na sztywno — bez tego przeglądarka mogłaby pobrać
// nowszą, niesprawdzoną wersję.
export const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
