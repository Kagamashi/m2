# Mieszkania — Trójmiasto

Prosta, szybka strona z codziennym przeglądem ofert mieszkań w Gdańsku, Gdyni i Sopocie.
Czysty HTML, CSS i JavaScript — bez frameworków i bez kroku budowania.
Hostowana na GitHub Pages prosto z gałęzi `main`.

Jedyną zewnętrzną biblioteką jest Firebase SDK (przypięty do wersji 13.5.1, prosto z CDN-u
Google) i **doczytuje się wyłącznie wtedy, gdy ktoś korzysta z opcjonalnego logowania**.
Bez logowania strona nie wysyła niczego na zewnątrz.

Strona jest publiczna, więc **nie ma w niej żadnych danych osobowych, kwot budżetu ani
prywatnych notatek**. Dodatkowo wysyła `noindex` (w `<meta>` i w `robots.txt`), żeby nie
trafiała do wyszukiwarek.

---

## Co robi

- **Jedna, zawsze aktualna lista** — strona pokazuje najnowszy plik z `data/`. Nie ma wyboru
  dnia: starsze pliki zostają w tle (historia cen, porównania, ulubione i ukryte sprzed dni).
  Na górze liczba ofert i pasek „Warto zobaczyć" z 3–5 najlepszymi.
- **Filtry zmian: Wszystkie / ✨ Nowe / 🔻 Staniały / 👋 Zniknęły** — liczone względem poprzedniego
  zestawienia (szczegóły w „Jak liczone są zmiany"). Te trzy filtry pokazują **wszystkie oceny**, także
  „drogie" (chipy ocen chowają się), żeby liczba na chipie zgadzała się z listą i nagłówkiem.
- **Nagłówek** — jedno zdanie liczone przez stronę z tych samych zmian („Od poprzedniego zestawienia:
  3 nowe oferty, 1 obniżka."). Pole `podsumowanie` w pliku dnia zostaje w danych, ale strony nie steruje.
- **Telefon** — przypięty pasek narzędzi chowa się przy przewijaniu w dół i wraca przy przewijaniu w górę
  (przesunięcie, układ strony się nie zmienia).
- **Trzy widoki** — **Oferty** (aktualna lista), **Ulubione** i **Ukryte**.
  Dwa ostatnie zbierają oferty **ze wszystkich dni** i nie podlegają filtrowi ocen
  ani zmian, więc polubiona oferta z oceną „droga" nigdy nie znika z oczu.
- **Otwórz wszystkie (N)** — domyślnie otwiera **tylko jeszcze nieotwarte** oferty, a licznik
  pokazuje dokładnie tyle, ile się otworzy. Po otwarciu toast proponuje dootwarcie reszty.
  Gdy przeglądarka zablokuje karty, pojawia się instrukcja i przycisk „Otwórz pozostałe".
- **Przeglądaj po kolei** — główny tryb na telefonie: duże karty przesuwane palcem,
  licznik `3 / 12`, duży przycisk „Otwórz ofertę". Ukrycie przechodzi od razu do następnej
  oferty (z cofnięciem). Po powrocie z ogłoszenia strona wraca w to samo miejsce.
- **❤️ / ukryj / Otwarta** — zaznaczenia zapisywane po `id` w `localStorage`, z cofaniem.
  Bez logowania zapis jest osobny na każdym urządzeniu i niczego nie wysyła na zewnątrz.
  Stan **„Otwarta" zapala się wyłącznie po otwarciu ogłoszenia** — nigdy po samym przewinięciu.
- **Wspólna lista dla dwóch osób** (opcjonalna, po zalogowaniu) — ukryte oferty, statusy
  i notatki są wspólne, serduszka osobne, ale widoczne dla obojga. Szczegóły niżej.
- **Ukryta oferta wraca**, gdy stanieje o co najmniej 1% względem ceny z chwili ukrycia —
  z plakietką „Cena spadła". Ponowne ukrycie zapamiętuje nową cenę.
- **Wyślij ulubione** — systemowe udostępnianie na telefonie, kopiowanie do schowka na komputerze.
- **Filtry** — ocena, dzielnice (**można wybrać kilka naraz**), pokoje, status.
  Sortowanie po ocenie, **najnowszych** (wg `pierwszy_raz`, bez daty na końcu), cenie, zł/m² i metrażu.
- **Karta: piętro, poziomy, parking** — stały wiersz pod metrażem: `Piętro 2`, `⚠ Parter`, `🪜 2 poziomy`,
  `🅿️ podziemny` albo wprost „Piętro: brak danych". Dane z pól `pietro` / `poziomy` / `parking`; gdy ich
  brak, strona czyta krótkie hasła z `uwagi` („parter", „2. piętro", „2 poziomy", „garaż/postojowe") oraz
  numer piętra z opisu („2. piętro") i nie powtarza ich w uwagach.
- **To samo mieszkanie w kilku ogłoszeniach** — jedna karta, a pozostałe ogłoszenia jako linki pod uwagami
  (pole `inne_ogloszenia`).
- **Motyw** jasny / ciemny / automatyczny, ikona i manifest do dodania na ekran początkowy iPhone'a.

### Co widać w „Ulubionych" i „Ukrytych"

Przy polubieniu (i ukryciu) strona odkłada kopię danych oferty razem z linkiem, więc oferta
nie znika z listy nawet wtedy, gdy wypadnie z zestawień. Starszym serduszkom, zapisanym zanim
kopie powstały, dane są odszukiwane w archiwum. Każda karta pokazuje:

- **datę ostatniego zestawienia**, w którym oferta się pojawiła,
- a gdy nie ma jej w najnowszym dniu — wprost: *„nie ma jej w ostatnim zestawieniu"*
  (strona nie zgaduje, czy mieszkanie zostało sprzedane),
- **zmianę ceny od polubienia** (albo od ukrycia).

Nowe dane pokazują się od razu: strona nie ma Service Workera, a pliki z `data/` pobiera
z `cache: 'no-store'` i znacznikiem czasu w adresie. Po powrocie na kartę po dłuższej
przerwie dane odświeżają się same.

---

## Zapis w przeglądarce

Zaznaczenia leżą w `localStorage` pod kluczem **`mieszkania.v2`**:

```
ulubione  id → { ts, cena, kopia }     cena i kopia z chwili polubienia
ukryte    id → { ts, cena, kopia }     cena z chwili ukrycia (stąd „cena spadła")
otwarte   id → znacznik czasu          wyłącznie po otwarciu ogłoszenia
status    id → klucz ze słownika       do-sprawdzenia | zadzwonic | umowione | na-zywo | odrzucone
notatki   id → tekst                   do 140 znaków
motyw, filtry, deck                    wybór „Nowe / Staniały / Zniknęły" NIE jest zapisywany
                                       (każde wejście na stronę zaczyna od „Wszystkie")
chmura    true/false                   czy na tym urządzeniu ktoś się logował
```

Starszy zapis `mieszkania.v1` jest przy pierwszym uruchomieniu **przenoszony, nie kasowany** —
zostaje na miejscu jako kopia. Przenoszą się ❤️, ukryte, motyw i filtry (pojedyncza dzielnica
staje się listą). Dawne „obejrzane" **nie** stają się „otwartymi": zapalały się od samego
przewinięcia, więc nic nie mówiły o tym, czy ogłoszenie ktoś naprawdę otworzył.

Zapis idzie na dysk od razu przy `pagehide` i przy schowaniu karty, więc przejście
do ogłoszenia niczego nie gubi.

---

## Wspólna lista dla dwóch osób

Opcjonalne logowanie (Firebase Authentication + Firestore) pozwala dwóm osobom
prowadzić jedną listę. **Bez logowania strona działa dokładnie tak jak wcześniej** —
wyłącznie na pamięci przeglądarki, bez jednego zapytania na zewnątrz. Cały kod
Firebase siedzi w `js/chmura.js` i **doczytuje się dopiero przy logowaniu**.

### Co jest wspólne, a co osobne

| rzecz | wspólna | widoczna dla drugiej osoby |
|---|---|---|
| ukryte oferty | ✅ wspólne | ✅ |
| status | ✅ wspólny | ✅ |
| notatka | ✅ wspólna | ✅ |
| ❤️ ulubione | ❌ osobne | ✅ — z podpisem autora, a przy obustronnym polubieniu plakietka **„Podoba się Wam obojgu"** |
| „Otwarta" | ❌ osobna | ❌ — ale chodzi za osobą po wszystkich jej urządzeniach |
| podpis (imię lub emoji) | ❌ osobny | ✅ |

Statusy: **do sprawdzenia, zadzwonić, umówione, obejrzane na żywo, odrzucone**.
W panelu filtrów dochodzi po zalogowaniu wybór **Status**, działający we wszystkich
trzech widokach.

### Zasady działania

- **Logowanie raz na urządzenie.** Sesja jest trwała (`browserLocalPersistence`),
  więc przetrwa zamknięcie karty i działa też po dodaniu strony do ekranu początkowego
  iPhone'a. Uwaga: aplikacja z ekranu początkowego ma **osobny magazyn niż Safari**,
  więc tam trzeba zalogować się raz jeszcze.
- **Pierwsze logowanie scala, nigdy nie kasuje.** To, co leżało na urządzeniu, dołącza
  do zawartości bazy; przy konflikcie wygrywa nowszy wpis, a przy „Otwartej" — wcześniejszy.
- **Zmiany pojawiają się u drugiej osoby bez odświeżania** (`onSnapshot`).
- **Bez sieci wszystko działa dalej** (`persistentLocalCache`), a zapisy czekają w kolejce.
  Przy przycisku konta widać wtedy dyskretny wskaźnik: *zapisano* / *czekam* / *bez sieci*.
- **Wylogowanie niczego nie kasuje** — zaznaczenia zostają na urządzeniu.
- Notatki i podpisy trafiają na stronę przez `textContent` (a w polach formularzy przez
  `.value`), więc znaczniki HTML pokażą się jako zwykły tekst.

### Układ danych w bazie

Trzy dokumenty, a nie dokument na ofertę — pełne wczytanie to **3 odczyty zamiast kilku
tysięcy**, co trzyma nas daleko od dziennych limitów darmowego planu Spark:

```
/wspolne/stan   { ukryte: {id: wpis}, status: {id: klucz}, notatki: {id: tekst} }
/osoby/{uid}    { nazwa, ulubione: {id: wpis}, otwarte: {id: znacznik} }
```

Identyfikatory ofert zawierają kropki (`oto-86.1-4-piecki-migowo`), więc nigdzie nie
budujemy z nich tekstowych ścieżek pól — idą jako zwykłe klucze obiektu przez
`setDoc(..., { merge: true })`, gdzie kropka nie znaczy nic specjalnego.

### Bezpieczeństwo

- `js/firebase-config.js` jest **publiczny z założenia** — identyczne dane widzi każdy,
  kto otworzy stronę. To nie jest sekret i nie ma czego ukrywać.
- Dostępu pilnuje `firestore.rules`: wpuszcza **wyłącznie dwa konkretne UID-y**.
  Każdy inny zalogowany użytkownik i każdy niezalogowany dostaje odmowę odczytu i zapisu.
- Konta zakłada się ręcznie w konsoli, a **rejestracja nowych jest wyłączona**
  (Authentication → Settings → User actions → *Enable create (sign-up)*).
- **Haseł ani adresów e-mail nie ma w repozytorium** i nie powinno być.
- Kopia listy ukrytych ofert (`/agent/ukryte`: id → cena z chwili ukrycia) służy
  codziennemu zadaniu, które pomija ukryte oferty w mailach. Zapisuje ją strona
  (każde zalogowane konto, po zmianie potwierdzonej przez serwer), a czyta osobne
  konto „agent”, które poza tym dokumentem nie ma do niczego dostępu. Jego UID
  (nie sekret) stoi w `firestore.rules` w funkcji `uidAgenta()`.

Wgranie reguł po zmianie:

```sh
npx firebase deploy --only firestore:rules --project mieszkania-trojmiasto
```

---

## Dane

Codziennie dochodzą **tylko pliki w katalogu `data/`**. Reszty repozytorium nie trzeba ruszać.
Każdy plik to **pełna, aktualna lista** ofert z danego dnia (nie tylko zmiany). Strona pokazuje
najnowszy plik, a poprzedni wczytuje tylko po to, by policzyć zmiany.

```
data/
  index.json        lista dat, od najnowszej
  2026-12-28.json   oferty z danego dnia
  2026-12-27.json
```

### `data/index.json`

Lista dat `RRRR-MM-DD`, **posortowana od najnowszej do najstarszej**:

```json
["2026-12-28", "2026-12-27"]
```

Każda data z tej listy musi mieć swój plik `data/RRRR-MM-DD.json`.

### `data/RRRR-MM-DD.json`

```json
{
  "data": "2026-12-28",
  "podsumowanie": "jedno zdanie o dniu",
  "zniknely": [],
  "oferty": [
    {
      "id": "ogl66610560",
      "ocena": "okazja",
      "nowa": true,
      "miasto": "Gdańsk",
      "dzielnica": "Wrzeszcz Górny",
      "metraz": 82,
      "pokoje": 4,
      "cena": 1200000,
      "cena_poprzednia": null,
      "cena_m2": 14634,
      "odchylenie": null,
      "opis": "krótki opis",
      "uwagi": ["parter"],
      "poprzednie_id": [],
      "pierwszy_raz": "2026-12-14",
      "url": "https://ogloszenia.trojmiasto.pl/...-ogl66610560.html"
    }
  ]
}
```

| pole              | typ              | uwagi |
|-------------------|------------------|-------|
| `data`            | tekst            | musi zgadzać się z nazwą pliku |
| `podsumowanie`    | tekst            | jedno zdanie, pokazywane w nagłówku |
| `zniknely`        | lista ofert      | **opcjonalne** — oferty, które wypadły z rynku; ta sama postać co element `oferty` (opis niżej) |
| `pietro`          | liczba całkowita | **opcjonalne** — piętro, `0` = parter; `null` gdy nieznane |
| `poziomy`         | liczba całkowita | **opcjonalne** — liczba poziomów lokalu (2 = dwupoziomowe) |
| `parking`         | tekst            | **opcjonalne** — krótko, np. `podziemny`, `garaż`, `miejsce`; słowa „podziemny"/„garaż" dają zielony znacznik |
| `inne_ogloszenia` | lista obiektów   | **opcjonalne** — to samo mieszkanie w innych ogłoszeniach: `[{"url","cena","zrodlo"}]` (`url` https) |
| `id`              | tekst            | **wymagane**, unikalne w obrębie dnia; po nim zapisują się ❤️, ukrycia, statusy i notatki |
| `ocena`           | tekst            | **wymagane**, jedna z pięciu wartości (niżej) |
| `url`             | tekst            | **wymagane**, wyłącznie `https://`, pełny adres bez skracania |
| `nowa`            | `true` / `false` | |
| `miasto`          | tekst            | np. `Gdańsk`, `Gdynia`, `Sopot` |
| `dzielnica`       | tekst            | |
| `metraz`          | liczba           | m², może być ułamkowa |
| `pokoje`          | liczba całkowita | |
| `cena`            | liczba całkowita | złote |
| `cena_poprzednia` | liczba całkowita | tylko gdy cena spadła |
| `cena_m2`         | liczba całkowita | złote za m² |
| `odchylenie`      | liczba           | procent od mediany dzielnicy, np. `-14.7` (poniżej) albo `19.6` (powyżej); przy pustej `dzielnica` strona podpisze to jako medianę **miasta** |
| `opis`            | tekst            | kilka słów własnymi słowami, nie kopia ogłoszenia |
| `uwagi`           | lista tekstów    | krótkie hasła, np. `["parter", "czynsz 980 zł"]` |
| `poprzednie_id`   | lista tekstów    | **opcjonalne** — stare `id` tego samego mieszkania |
| `pierwszy_raz`    | tekst `RRRR-MM-DD` | **opcjonalne** — kiedy oferta pojawiła się po raz pierwszy |

**Każde pole poza `id`, `ocena` i `url` może być `null`** — strona po prostu go nie pokaże.
Niczego nie zgaduj: lepiej `null` niż zmyślona liczba.

### `poprzednie_id` — to samo mieszkanie pod nowym numerem

Gdy ogłoszenie zostało wystawione ponownie i dostało nowy `id`, wpisz stare numery w
`poprzednie_id`. Strona przeniesie wtedy na nowy `id` **serduszko, ukrycie, status i notatkę**,
żeby nic nie przepadło. Stan „Otwarta" celowo się **nie** przenosi — nowe ogłoszenie jest
do obejrzenia od nowa. Pole można pominąć albo zostawić pustą listę.

```json
"poprzednie_id": ["ogl66031918", "ogl65880021"]
```

### `pierwszy_raz` — od kiedy mieszkanie jest na rynku

Data `RRRR-MM-DD` pierwszego pojawienia się oferty. Strona pokazuje wtedy na karcie
plakietkę **„od X dni"** (albo „pierwszy dzień"), liczoną względem dnia zestawienia.
Data nie może być późniejsza niż dzień pliku. Pole można pominąć.

### Scalanie duplikatów (`inne_ogloszenia`)

Gdy to samo mieszkanie jest w dwóch ogłoszeniach **i jest to pewne** (ten sam numer, albo zgodne miasto,
metraż, pokoje, piętro i ulica), do `oferty` trafia **jedna** pozycja, a drugie ogłoszenie idzie do
`inne_ogloszenia` (link, cena, źródło). Jego dotychczasowe `id` wpisz do `poprzednie_id` głównej pozycji:
strona przeniesie wtedy na nią serduszko, ukrycie, status i notatkę drugiego ogłoszenia (przy dwóch
notatkach zostają obie, połączone „ · ", do 140 znaków; serduszko i ukrycie wystarczy z jednego).
Ukrycie któregokolwiek z dwóch ogłoszeń ukrywa więc całe mieszkanie — także w mailu, bo skrypt
`ukryte.py` sprawdza też `poprzednie_id`. W razie wątpliwości nie scalaj.

### Jak liczone są zmiany (Nowe / Staniały / Zniknęły)

Strona porównuje **najnowszy plik z poprzednim** (poprzednim wpisem w `index.json`, więc
przerwa w dniach niczego nie gubi):

- **Nowe** — oferta z `"nowa": true` albo z `pierwszy_raz` nie wcześniejszym niż data poprzedniego
  pliku (czyli pojawiła się w ostatnich dwóch zestawieniach).
- **Staniały** — cena niższa o co najmniej 0,5% niż w poprzednim pliku (to samo `id` albo `poprzednie_id`),
  albo `cena_poprzednia` wyższa od `cena` w najnowszym lub poprzednim pliku, albo `ocena: "spadek"`.
  Zmiany poniżej 0,5% to zaokrąglenia i nie liczą się.
- **Zniknęły** — oferty z pola **`zniknely`** najnowszego i poprzedniego pliku, które nie wróciły
  na listę. Strona **nie zgaduje** z różnicy między plikami, bo oferta bywa tylko przeniesiona poza
  zasięg albo nieczytelna tego dnia. To zadanie codzienne decyduje, że oferta zniknęła
  (niewidziana od kilku dni), i wpisuje do `zniknely` **jej pełną pozycję** skopiowaną z poprzedniego pliku.
  Pole można pominąć (pliki sprzed 1 stycznia 2027 go nie mają); pusta lista `[]` znaczy
  „sprawdzono, nic nie zniknęło".

Ukryte oferty nie liczą się w żadnym z filtrów ani w liczbach na chipach.

### Uwaga `mediana niepewna`

Jeśli mediana została policzona z garstki ofert, dopisz do `uwagi` hasło **`mediana niepewna`**.
Strona narysuje wtedy pasek odchylenia słabiej i dopisze przy nim *„szacunkowo"*, zamiast
udawać, że liczba jest pewna.

### Oceny

Strona sortuje oferty w tej kolejności:

| wartość   | znak | znaczenie |
|-----------|------|-----------|
| `spadek`  | 🔻   | cena spadła (warto wtedy podać `cena_poprzednia`) |
| `okazja`  | 🟢   | wyraźnie poniżej mediany dzielnicy |
| `ciekawa` | ⭐   | warta obejrzenia |
| `srednia` | ⚪   | nic szczególnego |
| `droga`   | ❌   | powyżej rynku — domyślnie odfiltrowana |

### Linki

Adresy Otodomu bywają dłuższe niż 500 znaków. **Nie skracaj ich i nie usuwaj parametrów** —
strona wstawia je do `href` bez żadnych zmian. Dozwolone jest wyłącznie `https://`; adres
`http://` albo `javascript:` zostanie odrzucony, a oferta dostanie nieaktywny przycisk
„Brak poprawnego linku".

Teksty z JSON-a trafiają na stronę wyłącznie przez `textContent`, więc znaczniki HTML
w opisie pokażą się jako zwykły tekst i nic nie wykonają.

---

## Sprawdzanie plików

Po dodaniu nowego dnia:

```sh
node scripts/check-data.mjs              # wszystkie dni z index.json
node scripts/check-data.mjs 2026-12-28   # jeden dzień
```

Skrypt zwraca kod wyjścia `1`, jeśli znajdzie błąd. Sprawdza m.in. zgodność nazwy pliku
z polem `data`, kolejność dat w `index.json`, dozwolone wartości `ocena`, typy i zakresy
liczb, unikalność `id` oraz to, czy wszystkie adresy są poprawnym `https`. Ostrzega też
o drobiazgach (np. `spadek` bez `cena_poprzednia`, `cena_m2` niepasujące do `cena / metraz`).

Skrypt **nie otwiera żadnych adresów** — sprawdza je tylko tekstowo.

---

## Dane przykładowe

Dane przykładowe zostały usunięte — w `data/` leżą prawdziwe oferty. Generator
(`scripts/make-sample-data.mjs`) zostaje do testów wyglądu: zapisuje przykładowe dni
z podsumowaniem zaczynającym się od `DANE PRZYKŁADOWE` (strona dodaje wtedy adnotację
pod nagłówkiem). Przed publikacją skasuj je z `data/` i z `index.json`.

---

## Podgląd lokalny

Strona pobiera pliki JSON, więc nie zadziała z `file://`. Wystarczy dowolny serwer statyczny:

```sh
python3 -m http.server 8731
# potem http://127.0.0.1:8731/
```

Przydatne przy testach:

- `index.html?motyw=jasny` / `?motyw=ciemny` / `?motyw=auto` — wymuszenie motywu.
- `index.html?dane=_test-data` — wczytanie danych z innego katalogu niż `data/`.
  Dozwolone są wyłącznie względne ścieżki bez `..`; służy to testom, żeby nie ruszać `data/`.
  Tylko w tym trybie strona udostępnia `window.__testy.pokazDzien(data)`, czyli wczytanie starszego pliku
  (zwykła strona nie ma wyboru dnia).
- `_test.html?start=1` — zestaw testów przeglądarkowych (ponad 150 sprawdzeń): filtry, sortowanie,
  ulubione, ukrywanie z cofaniem, otwieranie wielu kart wraz z blokadą, tryb „po kolei",
  stany puste, nienaruszalność długich linków, odporność na HTML w danych,
  a także wszystkie zmiany z etapu 1 — osobne widoki, stan „Otwarta", powrót po spadku ceny,
  `poprzednie_id`, `pierwszy_raz`, wybór kilku dzielnic i przeniesienie starych zapisów.
  Grupa `zmiany` sprawdza filtry Nowe / Staniały / Zniknęły (na `_test-data/`, z `zniknely` w dniu 3),
  a grupa `karta` piętro/poziomy/parking, drugie ogłoszenie, scalanie notatek i sortowanie „Najnowsze".
  Grupa `etap2` pilnuje, że **bez logowania strona zachowuje się dokładnie jak przedtem**.
  Grupy można uruchamiać osobno: `?start=1&only=podstawy` | `etap1` | `zmiany` | `karta` | `etap2` | `xss`.
  **Uwaga: testy czyszczą zapisane ❤️, ukryte i otwarte w danej przeglądarce**, dlatego
  nie uruchamiają się bez `?start=1`.
- `index.html?emulator=1` — rozmowa z emulatorami Firebase zamiast z prawdziwą bazą.
  Działa **wyłącznie na `localhost`**, więc na GitHub Pages ten parametr nic nie zmienia.

### Testy wspólnej listy

Potrzebne raz: `npm install` oraz środowisko **Java** (emulatory Firebase to programy
w Javie — np. `brew install openjdk`, wtedy `export PATH="/opt/homebrew/opt/openjdk/bin:$PATH"`).
Katalog `node_modules/` służy **tylko testom** — sama strona nadal nie ma kroku budowania
i nic stąd nie trafia na GitHub Pages.

```sh
# reguły dostępu: czy niezalogowany i obce konto naprawdę odpadają (20 sprawdzeń)
npx firebase emulators:exec --only firestore --project mieszkania-trojmiasto \
  "node scripts/test-reguly.mjs"

# dwa okna, dwa konta, praca bez sieci i synchronizacja na żywo (25 sprawdzeń)
python3 -m http.server 8731 --bind 127.0.0.1 &
npx firebase emulators:exec --only firestore,auth --project mieszkania-trojmiasto \
  "node scripts/test-chmura.mjs"
```

Drugi skrypt uruchamia **dwie osobne przeglądarki z własnymi profilami** (czyli osobnym
`localStorage` i osobnym logowaniem) i steruje nimi po protokole DevTools — bez żadnych
dodatkowych bibliotek. Zmienna `ZRZUTY=/ścieżka` dorzuca na koniec zrzuty ekranu
w 390 px i 1440 px, w obu motywach.

Emulatory startują z pustą bazą, więc **żaden z tych testów nie dotyka prawdziwych danych**.

---

## Struktura

```
index.html              cała struktura strony + ilustracja SVG w nagłówku
_test.html              testy przeglądarkowe (patrz wyżej)
_test-data/             dane wyłącznie na potrzeby testów — nie dotyczy ich codzienny dopływ
css/style.css           motyw jasny/ciemny, układ, mikroanimacje
js/app.js               wczytywanie danych, widoki, filtry, tryb „po kolei", localStorage
js/chmura.js            wspólna lista: logowanie i Firestore (doczytywany przy logowaniu)
js/firebase-config.js   publiczna konfiguracja Firebase i przypięta wersja SDK
firestore.rules         kto ma dostęp do bazy — dwa UID-y i nikt więcej
firebase.json           ustawienia emulatorów i reguł dla narzędzia firebase
data/                   dane dzienne (jedyne pliki dodawane na co dzień)
assets/                 ikona aplikacji i favicon
scripts/check-data.mjs  walidator plików z data/
scripts/test-reguly.mjs testy reguł Firestore (emulator)
scripts/test-chmura.mjs testy dwóch okien, dwóch kont i pracy bez sieci
scripts/make-sample-data.mjs  generator danych przykładowych
scripts/make-icons.py   generator ikon PNG (bez bibliotek zewnętrznych)
package.json            wyłącznie zależności testowe — strona ich nie używa
manifest.webmanifest    dodawanie do ekranu początkowego
robots.txt, .nojekyll
```

---

## Ikony

```sh
python3 -I scripts/make-icons.py
```

Rysuje `assets/icon-180.png` (apple-touch-icon), `icon-192.png`, `icon-512.png`
oraz `icon-512-maskable.png` — bez żadnych bibliotek, czystym Pythonem.

## Wersja próbna: jedna oferta naraz (`proba/`)

Osobna, samodzielna strona pod `/m2/proba/`. Główna strona się nie zmienia.
Nie łączy się z Firebase i nie zapisuje we wspólnej bazie: własny zapis trzyma
w pamięci przeglądarki (`mieszkania.proba.v1`), a zaznaczenia głównej strony
(`mieszkania.v2`) tylko odczytuje, żeby pokazać, jak wyglądałoby przeniesienie.
Oferty bierze z `data/` (najnowszy plik i poprzedni). Usunięcie katalogu `proba/`
przywraca stan sprzed próby.
