# Mieszkania — Trójmiasto

Prosta strona z codziennym przeglądem ofert mieszkań w Trójmieście: **jedna oferta naraz,
trzy decyzje**. Czysty HTML, CSS i JavaScript — bez frameworków i bez kroku budowania.
Hostowana na GitHub Pages prosto z gałęzi `main`.

Jedyną zewnętrzną biblioteką jest Firebase SDK (przypięty do wersji 13.5.1, z CDN-u Google)
i **doczytuje się wyłącznie wtedy, gdy ktoś korzysta z opcjonalnego logowania**. Bez logowania
strona nie wysyła niczego na zewnątrz.

Strona jest publiczna, więc **nie ma w niej żadnych danych osobowych, kwot budżetu ani
prywatnych notatek** (te są tylko w bazie, za logowaniem). Wysyła też `noindex` (w `<meta>`
i w `robots.txt`).

---

## Jak to działa

Każda oferta jest w jednym z trzech stanów: **Do przejrzenia**, **Ciekawa** albo **Odrzucona**.
To jedyne zakładki.

- **Do przejrzenia.** „Przejrzyj po kolei” otwiera ogłoszenie w drugim oknie, a na stronie
  zostaje jedna karta i trzy duże przyciski: ❤ Ciekawa, ✕ Odrzuć, Później. Po kliknięciu od razu
  pojawia się następna oferta i jej ogłoszenie. Bieżąca oferta zapisuje się, więc po powrocie
  albo odświeżeniu czeka ta sama. Skróty na komputerze: `C`, `O`, `P`. Każda decyzja ma „Cofnij”.
  Nad kolejką jest pasek filtrów (Nowe, Staniały, Zniknęły, miasto, dzielnice, cena, metraż,
  „Więcej”: oceny, pokoje, bez parteru, z parkingiem, kolejność); „po kolei” idzie tylko po tym,
  co pasuje do filtrów. Na telefonie na wierzchu zostają tylko Nowe, Staniały i Zniknęły,
  a resztę zbiera jedno okno „Filtry”. Wiersz listy pokazuje zł/m², odchylenie od mediany
  i piętro (⚠ przy parterze); piętro strona bierze z pola `pietro`, z uwag albo z opisu oferty.
- **Ciekawe.** Wspólna lista obojga. Dopiero tu są etap (Zadzwonić, Umówione, Obejrzane na żywo)
  i notatka.
- **Odrzucone.** Znikają z listy i z codziennego maila. Wracają same, gdy cena spadnie o co
  najmniej 1% od chwili odrzucenia.

Otodom i Adresowo wysyłają nagłówek `Cross-Origin-Opener-Policy`, który zrywa powiązanie okien,
więc ich ogłoszenia otwierają się w nowej karcie (trojmiasto.pl i nieruchomosci-online mogą
używać tej samej). Osadzić ogłoszeń w stronie się nie da (`X-Frame-Options`).

### Zapis

- **Bez logowania:** wszystko w pamięci przeglądarki (`mieszkania.v3`).
- **Po zalogowaniu:** Ciekawe, Odrzucone, etapy i notatki są wspólne dla dwóch kont i chodzą
  po urządzeniach. Praca bez sieci działa (pamięć trwała Firestore), a zapisy dochodzą po
  powrocie połączenia. Bieżąca oferta i „Później” zostają tylko na urządzeniu.
- **Baza:** jeden dokument `/wspolne/v3 { decyzje: {id: {d, ts, cena, etap, kopia, uwaga}}, notatki }`
  oraz `/agent/ukryte { ukryte: {id: cena}, ts }` — kopia listy **odrzuconych** dla codziennego
  zadania (konto „agent”, tylko odczyt), żeby pomijało je w mailu; format bez zmian.
- **Reguły:** `firestore.rules` (bez zmian) wpuszczają dwa UID-y; konto „agent” czyta wyłącznie
  `/agent/*`.

### Przeniesienie ze starego układu

Poprzednia wersja trzymała osobne serduszka dla każdej osoby, wspólne ukryte, statusy, notatki
i „otwarte” (`/wspolne/stan`, `/osoby/{uid}`). Przy pierwszym logowaniu nowej wersji strona:

1. kopiuje te dokumenty do `/wspolne/kopia_v2_*` (tylko gdy kopii jeszcze nie ma),
2. w transakcji tworzy `/wspolne/v3` (gdy zrobi to druga osoba naraz — wygra pierwsza),
3. **niczego nie zmienia ani nie kasuje w starych dokumentach.**

Dzięki temu stara karta otwarta w przeglądarce nie może nadpisać nowych danych (pisze do innych
dokumentów), a powrót do poprzedniej wersji strony (cofnięcie zmiany w git) nic nie traci.
Zasady przeniesienia (`js/migracja.js`, test: `node scripts/test-migracja.mjs`):

| było | jest |
|---|---|
| serduszko któregokolwiek z Was | Ciekawa (serduszka obojga = jedna Ciekawa) |
| ukryta | Odrzucona, z ceną z chwili ukrycia |
| status Odrzucone | Odrzucona |
| status Zadzwonić / Umówione / Obejrzane na żywo / Do sprawdzenia | Ciekawa z tym etapem |
| serduszko lub aktywny status **i** ukrycie | wygrywa aktywny status albo późniejsza czynność; czerwona uwaga „sprawdź” na karcie |
| notatki | zostają zawsze |
| „otwarte” | pomijane |

Bez logowania to samo robi się jednorazowo z zapisu poprzedniej wersji w tej przeglądarce
(`mieszkania.v2`, tylko odczyt). W menu jest też „Pobierz kopię zaznaczeń (plik)”.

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

`index.html?emulator=1` rozmawia z emulatorami Firebase zamiast z prawdziwą bazą. Działa
**wyłącznie na `localhost`**, więc na GitHub Pages ten parametr nic nie zmienia.

### Testy

```sh
node scripts/test-migracja.mjs        # przeniesienie starych zaznaczeń (bez sieci)
node scripts/check-data.mjs           # poprawność plików w data/

# reguły dostępu (wymaga: npm install oraz Javy dla emulatorów)
npx firebase emulators:exec --only firestore --project mieszkania-trojmiasto \
  "node scripts/test-reguly.mjs"
```

Emulatory startują z pustą bazą, więc **żaden test nie dotyka prawdziwych danych**. Katalog
`node_modules/` służy tylko testom — sama strona nie ma kroku budowania.

---

## Struktura

```
index.html              strona: zakładki, pasek filtrów, okna dialogowe
css/style.css           motyw jasny/ciemny, układ
js/app.js               dane, widoki, filtry, kolejka „po kolei”, zapis w przeglądarce
js/chmura.js            wspólna lista: logowanie, Firestore, przeniesienie, lista dla maila
js/migracja.js          czysta funkcja przenoszenia starych zaznaczeń (testowana w Node)
js/firebase-config.js   publiczna konfiguracja Firebase i przypięta wersja SDK
firestore.rules         kto ma dostęp do bazy — dwa UID-y, a konto „agent” tylko /agent/*
firebase.json           ustawienia emulatorów i reguł dla narzędzia firebase
data/                   dane dzienne (jedyne pliki dodawane na co dzień)
assets/                 ikona aplikacji i favicon
proba/                  przekierowanie ze starego adresu wersji próbnej
scripts/check-data.mjs  walidator plików z data/
scripts/test-migracja.mjs     test przenoszenia zaznaczeń
scripts/test-reguly.mjs       testy reguł Firestore (emulator)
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
