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
- **Otwórz wszystkie (N)** — otwiera w kartach wszystkie oferty widoczne po filtrach.
  Domyślnie bez ocen „droga", żeby nie otwierać kilkudziesięciu kart naraz.
  Gdy przeglądarka zablokuje karty, pojawia się instrukcja i przycisk „Otwórz pozostałe".
- **Przeglądaj po kolei** — główny tryb na telefonie: duże karty przesuwane palcem,
  licznik `3 / 12`, duży przycisk „Otwórz ofertę". Po powrocie z ogłoszenia strona wraca
  w to samo miejsce.
- **❤️ / ukryj / obejrzane** — zaznaczenia zapisywane po `id` w `localStorage`, z cofaniem.
  Zapis jest osobny na każdym urządzeniu i niczego nie wysyła na zewnątrz.
- **Wyślij ulubione** — systemowe udostępnianie na telefonie, kopiowanie do schowka na komputerze.
- **Filtry** — ocena, dzielnica, pokoje, tylko nowe, ulubione, ukryte. Sortowanie po ocenie,
  cenie, zł/m² i metrażu. Archiwum poprzednich dni.
- **Motyw** jasny / ciemny / automatyczny, ikona i manifest do dodania na ekran początkowy iPhone'a.

Nowe dane pokazują się od razu: strona nie ma Service Workera, a pliki z `data/` pobiera
z `cache: 'no-store'` i znacznikiem czasu w adresie. Po powrocie na kartę po dłuższej
przerwie dane odświeżają się same.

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
| `odchylenie`      | liczba           | procent od mediany dzielnicy, np. `-14.7` (poniżej) albo `19.6` (powyżej) |
| `opis`            | tekst            | kilka słów własnymi słowami, nie kopia ogłoszenia |
| `uwagi`           | lista tekstów    | krótkie hasła, np. `["parter", "czynsz 980 zł"]` |

**Każde pole poza `id`, `ocena` i `url` może być `null`** — strona po prostu go nie pokaże.
Niczego nie zgaduj: lepiej `null` niż zmyślona liczba.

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

W repozytorium leżą dwa dni danych przykładowych (15 i 40 ofert). Są wyraźnie oznaczone:
ich `podsumowanie` zaczyna się od `DANE PRZYKŁADOWE`, a strona pokazuje wtedy dodatkową
adnotację pod nagłówkiem. Zawierają braki pól, bardzo długie linki Otodomu i spadki cen,
żeby dało się sprawdzić, jak strona sobie z nimi radzi.

Pierwszy prawdziwy dzień po prostu je zastąpi (albo dojdzie obok — wtedy skasuj przykłady
i usuń ich daty z `index.json`).

Gdyby trzeba było wygenerować je ponownie:

```sh
node scripts/make-sample-data.mjs
```

---

## Podgląd lokalny

Strona pobiera pliki JSON, więc nie zadziała z `file://`. Wystarczy dowolny serwer statyczny:

```sh
python3 -m http.server 8731
# potem http://127.0.0.1:8731/
```

Przydatne przy testach:

- `index.html?motyw=jasny` / `?motyw=ciemny` / `?motyw=auto` — wymuszenie motywu.
- `_test.html?start=1` — zestaw testów przeglądarkowych (filtry, sortowanie, ulubione,
  ukrywanie z cofaniem, otwieranie wielu kart wraz z blokadą, tryb „po kolei", archiwum,
  stany puste, nienaruszalność długich linków, odporność na HTML w danych).
  **Uwaga: testy czyszczą zapisane ❤️, ukryte i obejrzane w danej przeglądarce**, dlatego
  nie uruchamiają się bez `?start=1`.

---

## Struktura

```
index.html              cała struktura strony + ilustracja SVG w nagłówku
_test.html              testy przeglądarkowe (patrz wyżej)
css/style.css           motyw jasny/ciemny, układ, mikroanimacje
js/app.js               wczytywanie danych, filtry, tryb „po kolei", localStorage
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
