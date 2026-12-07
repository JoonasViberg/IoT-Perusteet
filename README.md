# Tärinävahti – pyykkikoneen käyntiajan seuranta

AT00BT74 IoT-perusteet · projektityö · Joonas Viberg

Puhelin asetetaan pyykkikoneen päälle. Puhelimen selaimessa toimiva mittaussivu lukee kiihtyvyysanturia,
laskee 20 sekunnin välein tärinätason (RMS), päättelee onko kone käynnissä ja lähettää tiedot
ThingSpeakiin. Dashboard näyttää koneen tilan, tärinähistorian ja pesujen kestot.

```
Kiihtyvyysanturi → mittaus.html (puhelin) → HTTPS POST → ThingSpeak → HTTPS GET → index.html (dashboard)
```

## Tiedostot

| Tiedosto | Tehtävä |
|---|---|
| `index.html`, `js/dashboard.js` | Dashboard (HTML + CSS + JS + Google Charts) |
| `mittaus.html`, `js/mittaus.js` | Mittausohjelma puhelimelle ("firmware") |
| `js/config.js` | Kanavan numero, lähetysväli ja raja-arvot |
| `css/style.css` | Ulkoasu |
| `kuvat/` | Raportin kaaviot (PNG + Mermaid-lähde) |
| `raportti/` | Raportti (ei mene GitHubiin, ks. `.gitignore`) |

## Käyttöönotto

### 1. ThingSpeak-kanava
1. Mene osoitteeseen https://thingspeak.mathworks.com ja luo tili (**Sign Up**, MathWorks-tili).
2. **Channels → My Channels → New Channel**.
3. Nimi: `Tärinävahti`. Ota käyttöön kentät ja nimeä ne:
   - Field 1: `Tärinä RMS`
   - Field 2: `Tärinä huippu`
   - Field 3: `Tila`
   - Field 4: `Kesto nyt`
   - Field 5: `Pesun kesto`
   - Field 6: `Käynnistysraja`
4. **Save Channel**. Kanavan numero (**Channel ID**) näkyy kanavan sivulla.
5. Välilehti **Sharing** → *Share channel view with everyone* (julkinen kanava → dashboard ei tarvitse lukuavainta).
6. Välilehti **API Keys** → kopioi **Write API Key** talteen (tätä EI laiteta koodiin).

### 2. Asetukset
Avaa `js/config.js` ja vaihda `CHANNEL_ID: 'XXXXXXX'` oman kanavasi numeroksi.

### 3. GitHub Pages
1. Luo GitHubiin uusi **julkinen** repositorio, esim. `tarinavahti`.
2. Lähetä tämän kansion tiedostot repositorioon (Git tai GitHubin *Add file → Upload files*).
3. Repositorion **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   branch `main`, kansio `/ (root)` → **Save**.
4. Minuutin päästä sivut ovat osoitteissa
   - dashboard: `https://<käyttäjä>.github.io/tarinavahti/`
   - mittaussivu: `https://<käyttäjä>.github.io/tarinavahti/mittaus.html`

### 4. Mittaus
1. Avaa mittaussivu puhelimen selaimessa (Chrome / Safari).
2. Liitä Write API Key kenttään (tallentuu vain puhelimeen).
3. Paina **Aloita mittaus** ja salli liikeanturin käyttö (iPhone kysyy luvan).
4. Aseta puhelin näyttö ylöspäin koneen kannen keskelle, liukuesteen päälle, laturiin kytkettynä.
   Älä sulje selainta tai lukitse puhelinta mittauksen aikana.

### 5. Raja-arvojen kalibrointi
Katso mittaussivun **Tärinätaso nyt** -lukemaa
- kun kone on pois päältä (kohina),
- pesun aikana,
- linkouksessa.

Aseta **käynnistysraja** selvästi kohinan yläpuolelle ja pesun tason alapuolelle, ja **pysähtymisraja**
hieman sitä alemmaksi. Arvot tallentuvat puhelimeen; päivitä samat oletukset myös `js/config.js`:ään.
Kirjaa lukemat raportin taulukkoon 9.

## Testaus ilman puhelinta

- `mittaus.html?sim` – simuloitu tärinä tietokoneella (lähettää oikeasti ThingSpeakiin, jos avain on annettu)
- `mittaus.html?sim&fast` – nopeutettu simulaatio, ei lähetä (tilakoneen testaus noin 2,5 minuutissa)
- `index.html?demo` – dashboard keksityllä esimerkkidatalla

Paikallisesti sivut voi avata esim. VS Coden *Live Server* -laajennuksella. Huom: puhelimen
liikeanturi toimii vain HTTPS-osoitteessa, joten oikea mittaus tehdään GitHub Pages -osoitteesta.

## Datan rakenne (ThingSpeak)

| Kenttä | Sisältö | Yksikkö |
|---|---|---|
| field1 | Tärinätaso, 20 s jakson RMS | m/s² |
| field2 | Jakson huippuarvo | m/s² |
| field3 | Tila: 1 = pyörii, 0 = seis | – |
| field4 | Käynnissä olevan pesun kesto | min |
| field5 | Päättyneen pesun kesto (vain pesun päättyessä) | min |
| field6 | Käytetty käynnistysraja | m/s² |
| status | "Pesu alkoi" / "Pesu päättyi, kesto … min" | – |
