// =============================================================
//  Tärinävahti – yhteiset asetukset (mittaussivu + dashboard)
// =============================================================
//  1. Luo ThingSpeak-kanava (ohje README.md:ssä).
//  2. Kopioi kanavan numero (Channel ID) alle.
//  3. Jos kanava on yksityinen, kopioi myös Read API Key.
//     Jos kanava on julkinen (Public), jätä READ_API_KEY tyhjäksi.
//  Write API Key EI tule tähän tiedostoon: se syötetään
//  puhelimen mittaussivulle ja tallentuu vain puhelimen selaimeen.
// =============================================================

const CONFIG = {
  CHANNEL_ID: '3612744',     // esim. '3123456'
  READ_API_KEY: '',          // tyhjä, jos kanava on julkinen

  // Lähetysväli sekunteina. ThingSpeakin ilmaisversio hyväksyy
  // enintään yhden päivityksen 15 sekunnin välein, joten 20 s jättää varaa.
  SEND_INTERVAL_S: 20,

  // Raja-arvot (m/s²) tärinätason RMS-arvolle. Säädä kalibroinnin jälkeen;
  // mittaussivulla arvoja voi muuttaa myös lennosta.
  ON_THRESHOLD: 0.025,       // tämän ylitys → kone käy (kalibroitu 7.12.2026)
  OFF_THRESHOLD: 0.015,      // tämän alitus riittävän pitkään → kone pysähtyi

  START_WINDOWS: 2,          // montako peräkkäistä jaksoa rajan yli ennen kuin pesu alkaa
  STOP_DELAY_MIN: 5,         // montako minuuttia hiljaista ennen kuin pesu katsotaan päättyneeksi

  STALE_AFTER_MIN: 2,        // dashboard: näin vanha viimeisin data → "ei yhteyttä"
};
