# Mieszkania — Trójmiasto

Prosta, szybka strona z codziennym przeglądem ofert mieszkań w Gdańsku, Gdyni i Sopocie.
Czysty HTML, CSS i JavaScript — bez frameworków, bez kroku budowania, bez zależności.
Hostowana na GitHub Pages prosto z gałęzi `main`.

Strona jest publiczna, więc **nie ma w niej żadnych danych osobowych, kwot budżetu ani
prywatnych notatek**. Dodatkowo wysyła `noindex` (w `<meta>` i w `robots.txt`), żeby nie
trafiała do wyszukiwarek.

---

## Co robi

- **Start** — najnowszy dzień, liczba ofert, pasek „Warto zobaczyć" z 3–5 najlepszymi.
- **Trzy widoki** — **Dzień** (wybrane zestawienie), **Ulubione** i **Ukryte**.
  Dwa ostatnie zbierają oferty **ze wszystkich dni** i nie podlegają filtrowi ocen
  ani wyborowi dnia, więc polubiona oferta z oceną „droga" nigdy nie znika z oczu.
- **Otwórz wszystkie (N)** — domyślnie otwiera **tylko jeszcze nieotwarte** oferty, a licznik
  pokazuje dokładnie tyle, ile się otworzy. Po otwarciu toast proponuje dootwarcie reszty.
  Gdy przeglądarka zablokuje karty, pojawia się instrukcja i przycisk „Otwórz pozostałe".
- **Przeglądaj po kolei** — główny tryb na telefonie: duże karty przesuwane palcem,
  licznik `3 / 12`, duży przycisk „Otwórz ofertę". Ukrycie przechodzi od razu do następnej
  oferty (z cofnięciem). Po powrocie z ogłoszenia strona wraca w to samo miejsce.
- **❤️ / ukryj / Otwarta** — zaznaczenia zapisywane po `id` w `localStorage`, z cofaniem.
  Zapis jest osobny na każdym urządzeniu i niczego nie wysyła na zewnątrz.
  Stan **„Otwarta" zapala się wyłącznie po otwarciu ogłoszenia** — nigdy po samym przewinięciu.
- **Ukryta oferta wraca**, gdy stanieje o co najmniej 1% względem ceny z chwili ukrycia —
  z plakietką „Cena spadła". Ponowne ukrycie zapamiętuje nową cenę.
- **Wyślij ulubione** — systemowe udostępnianie na telefonie, kopiowanie do schowka na komputerze.
- **Filtry** — ocena, dzielnice (**można wybrać kilka naraz**), pokoje, tylko nowe.
  Sortowanie po ocenie, cenie, zł/m² i metrażu. Archiwum poprzednich dni.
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
status    id → tekst                   (w użyciu od etapu 2)
notatki   id → tekst                   (w użyciu od etapu 2)
motyw, filtry, deck
```

Starszy zapis `mieszkania.v1` jest przy pierwszym uruchomieniu **przenoszony, nie kasowany** —
zostaje na miejscu jako kopia. Przenoszą się ❤️, ukryte, motyw i filtry (pojedyncza dzielnica
staje się listą). Dawne „obejrzane" **nie** stają się „otwartymi": zapalały się od samego
przewinięcia, więc nic nie mówiły o tym, czy ogłoszenie ktoś naprawdę otworzył.

Zapis idzie na dysk od razu przy `pagehide` i przy schowaniu karty, więc przejście
do ogłoszenia niczego nie gubi.

---

## Dane

Codziennie dochodzą **tylko pliki w katalogu `data/`**. Reszty repozytorium nie trzeba ruszać.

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
| `id`              | tekst            | **wymagane**, unikalne w obrębie dnia; po nim zapisują się ❤️ / ukryte / obejrzane |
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
- `_test.html?start=1` — zestaw testów przeglądarkowych (137 sprawdzeń): filtry, sortowanie,
  ulubione, ukrywanie z cofaniem, otwieranie wielu kart wraz z blokadą, tryb „po kolei",
  archiwum, stany puste, nienaruszalność długich linków, odporność na HTML w danych,
  a także wszystkie zmiany z etapu 1 — osobne widoki, stan „Otwarta", powrót po spadku ceny,
  `poprzednie_id`, `pierwszy_raz`, wybór kilku dzielnic i przeniesienie starych zapisów.
  Grupy można uruchamiać osobno: `?start=1&only=podstawy` | `etap1` | `xss`.
  **Uwaga: testy czyszczą zapisane ❤️, ukryte i otwarte w danej przeglądarce**, dlatego
  nie uruchamiają się bez `?start=1`.

---

## Struktura

```
index.html              cała struktura strony + ilustracja SVG w nagłówku
_test.html              testy przeglądarkowe (patrz wyżej)
_test-data/             dane wyłącznie na potrzeby testów — nie dotyczy ich codzienny dopływ
css/style.css           motyw jasny/ciemny, układ, mikroanimacje
js/app.js               wczytywanie danych, widoki, filtry, tryb „po kolei", localStorage
data/                   dane dzienne (jedyne pliki dodawane na co dzień)
assets/                 ikona aplikacji i favicon
scripts/check-data.mjs  walidator plików z data/
scripts/make-sample-data.mjs  generator danych przykładowych
scripts/make-icons.py   generator ikon PNG (bez bibliotek zewnętrznych)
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
