// =============================================================
//  Tärinävahti – mittaussivu (puhelin = anturi + "firmware")
//
//  Kulku:
//   1. devicemotion-tapahtuma antaa kiihtyvyyden ~60 kertaa sekunnissa
//   2. Painovoima poistetaan ja lasketaan kiihtyvyyden suuruus |a|
//   3. Näytteet kootaan SEND_INTERVAL_S-pituiseen jaksoon: RMS ja huippuarvo
//   4. Tilakone päättää raja-arvoilla, pyöriikö kone (edge-laskenta)
//   5. Jakson tulos lähetetään ThingSpeakiin HTTP POST -pyynnöllä
// =============================================================
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const SIM = params.has('sim');            // ?sim  → keksitty tärinä testausta varten
  const FAST = SIM && params.has('fast');   // ?sim&fast → nopeutettu testi (ei lähetä ThingSpeakiin oikeasti järkevästi)

  const INTERVAL_S = FAST ? 3 : CONFIG.SEND_INTERVAL_S;
  const STOP_DELAY_MS = (FAST ? 0.2 : CONFIG.STOP_DELAY_MIN) * 60000;
  const THINGSPEAK_URL = 'https://api.thingspeak.com/update.json';

  // ---------- Asetusten tallennus selaimeen (vain tällä laitteella) ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* esim. yksityinen selaustila */ } },
  };

  const settings = {
    writeKey: store.get('tv_writeKey', ''),
    on: parseFloat(store.get('tv_on', CONFIG.ON_THRESHOLD)),
    off: parseFloat(store.get('tv_off', CONFIG.OFF_THRESHOLD)),
  };

  $('writeKey').value = settings.writeKey;
  $('onThr').value = settings.on;
  $('offThr').value = settings.off;

  $('writeKey').addEventListener('change', (e) => { settings.writeKey = e.target.value.trim(); store.set('tv_writeKey', settings.writeKey); });
  $('onThr').addEventListener('change', (e) => { settings.on = parseFloat(e.target.value) || CONFIG.ON_THRESHOLD; store.set('tv_on', settings.on); updateMeterMark(); });
  $('offThr').addEventListener('change', (e) => { settings.off = parseFloat(e.target.value) || CONFIG.OFF_THRESHOLD; store.set('tv_off', settings.off); });

  if (!window.isSecureContext) $('secureWarn').classList.remove('hidden');
  if (SIM) $('simNotice').classList.remove('hidden');

  // ---------- Loki ----------
  function log(msg) {
    const li = document.createElement('li');
    li.textContent = `${new Date().toLocaleTimeString('fi-FI')}  ${msg}`;
    const ol = $('log');
    ol.prepend(li);
    while (ol.children.length > 80) ol.lastChild.remove();
  }

  // ---------- Näytteiden koostus jaksoiksi ----------
  let win = newWindow();
  function newWindow() { return { sumSq: 0, n: 0, max: 0, start: Date.now() }; }

  // Painovoiman poisto alipäästösuodattimella, jos laite ei anna valmista
  // acceleration-arvoa (osa Android-laitteista antaa vain accelerationIncludingGravity).
  const ALPHA = 0.9;
  const grav = { x: 0, y: 0, z: 0, ready: false };

  function onMotion(e) {
    let x, y, z;
    const a = e.acceleration;
    if (a && a.x !== null && a.x !== undefined) {
      x = a.x; y = a.y; z = a.z;
    } else {
      const ag = e.accelerationIncludingGravity;
      if (!ag || ag.x === null) return;
      if (!grav.ready) { grav.x = ag.x; grav.y = ag.y; grav.z = ag.z; grav.ready = true; }
      grav.x = ALPHA * grav.x + (1 - ALPHA) * ag.x;
      grav.y = ALPHA * grav.y + (1 - ALPHA) * ag.y;
      grav.z = ALPHA * grav.z + (1 - ALPHA) * ag.z;
      x = ag.x - grav.x; y = ag.y - grav.y; z = ag.z - grav.z;
    }
    addSample(Math.sqrt(x * x + y * y + z * z));
  }

  function addSample(m) {
    if (!Number.isFinite(m)) return;
    win.sumSq += m * m;
    win.n += 1;
    if (m > win.max) win.max = m;
  }

  // ---------- Tilakone: SEIS ⇄ PYÖRII ----------
  const st = {
    running: false,
    aboveCount: 0,       // peräkkäiset jaksot käynnistysrajan yli
    candidateStart: 0,
    cycleStart: 0,
    lastActive: 0,       // viimeisin hetki, jolloin tärinä oli pysähtymisrajan yli
  };

  // Palauttaa tapahtuman: null | {type:'start'} | {type:'stop', minutes}
  function updateState(rms, winStart, winEnd) {
    if (!st.running) {
      if (rms >= settings.on) {
        if (st.aboveCount === 0) st.candidateStart = winStart;
        st.aboveCount += 1;
        if (st.aboveCount >= CONFIG.START_WINDOWS) {
          st.running = true;
          st.cycleStart = st.candidateStart;
          st.lastActive = winEnd;
          return { type: 'start' };
        }
      } else {
        st.aboveCount = 0;
      }
      return null;
    }
    // kone käy
    if (rms >= settings.off) {
      st.lastActive = winEnd;
    } else if (winEnd - st.lastActive >= STOP_DELAY_MS) {
      st.running = false;
      st.aboveCount = 0;
      const minutes = (st.lastActive - st.cycleStart) / 60000;
      return { type: 'stop', minutes };
    }
    return null;
  }

  // ---------- Lähetys ThingSpeakiin ----------
  async function send(fields, status) {
    if (!settings.writeKey) { log('Write API Key puuttuu – dataa ei lähetetty'); return false; }
    const body = new URLSearchParams({ api_key: settings.writeKey });
    Object.entries(fields).forEach(([k, v]) => { if (v !== null && v !== undefined) body.append(k, v); });
    if (status) body.append('status', status);

    try {
      const res = await fetch(THINGSPEAK_URL, { method: 'POST', body });
      const text = await res.text();
      if (text.trim() === '0') { log('ThingSpeak hylkäsi päivityksen (liian tiheä lähetys tai väärä avain)'); return false; }
      let id = '';
      try { id = JSON.parse(text).entry_id; } catch (e) { /* ei JSONia */ }
      log(`Lähetetty, entry_id ${id}`);
      return true;
    } catch (err) {
      log(`Lähetys epäonnistui: ${err.message}`);
      return false;
    }
  }

  // ---------- Jakson päättyminen ----------
  const history = [];   // paikallinen loki CSV-latausta varten

  async function closeWindow() {
    const w = win;
    win = newWindow();
    const end = Date.now();

    if (w.n === 0) { log('Ei anturinäytteitä tällä jaksolla – onko lupa annettu ja näyttö päällä?'); return; }

    const rms = Math.sqrt(w.sumSq / w.n);
    const ev = updateState(rms, w.start, end);
    const elapsedMin = st.running ? (end - st.cycleStart) / 60000 : 0;

    const fields = {
      field1: rms.toFixed(4),                 // tärinätaso, RMS (m/s²)
      field2: w.max.toFixed(4),               // huippuarvo jaksolla (m/s²)
      field3: st.running ? 1 : 0,             // tila: 1 = pyörii, 0 = seis
      field4: elapsedMin.toFixed(1),          // käynnissä olevan pesun kesto (min)
      field5: ev && ev.type === 'stop' ? ev.minutes.toFixed(1) : null, // päättyneen pesun kesto (min)
      field6: settings.on.toFixed(3),         // käytetty käynnistysraja (m/s²)
    };
    let status = null;
    if (ev && ev.type === 'start') { status = 'Pesu alkoi'; log('▶ Pesu alkoi'); }
    if (ev && ev.type === 'stop') { status = `Pesu päättyi, kesto ${ev.minutes.toFixed(1)} min`; log(`■ ${status}`); }

    history.push({ time: new Date(end).toISOString(), samples: w.n, ...fields });

    renderState(elapsedMin);
    $('sentVal').textContent = `${rms.toFixed(3)} m/s²`;
    $('sentSub').textContent = `${w.n} näytettä · ${new Date(end).toLocaleTimeString('fi-FI')}`;

    if (!FAST || params.has('send')) await send(fields, status);
  }

  // ---------- Näyttö ----------
  function renderState(elapsedMin) {
    const el = $('stateVal');
    if (st.running) {
      el.textContent = 'Pyörii';
      el.className = 'value state-on';
      $('stateSub').textContent = `Käynnissä ${elapsedMin.toFixed(0)} min`;
    } else {
      el.textContent = timer ? 'Seis' : 'Ei käynnissä';
      el.className = 'value state-off';
      $('stateSub').textContent = st.aboveCount > 0 ? 'Tärinää havaittu…' : ' ';
    }
  }

  const METER_MAX = 0.5; // m/s², mittarin täysi asteikko
  function updateMeterMark() {
    $('liveMark').style.left = `${Math.min(settings.on / METER_MAX, 1) * 100}%`;
  }
  updateMeterMark();

  function renderLive() {
    if (win.n === 0) return;
    const rms = Math.sqrt(win.sumSq / win.n);
    $('liveVal').textContent = `${rms.toFixed(3)} m/s²`;
    $('liveBar').style.width = `${Math.min(rms / METER_MAX, 1) * 100}%`;
  }

  // ---------- Simulaatio (testaus ilman puhelinta) ----------
  // Profiili: hiljaista → pesu (vaihteleva tärinä, välillä taukoja) → linkous → hiljaista
  let simT0 = 0;
  function simSample() {
    const scale = FAST ? 20 : 1;              // nopeutetussa tilassa profiili kulkee 20× nopeammin
    const t = ((Date.now() - simT0) / 1000) * scale; // s
    let level;
    if (t < 120) level = 0.01;                          // 2 min hiljaista
    else if (t < 120 + 1800) level = (Math.floor(t / 60) % 4 === 3) ? 0.02 : 0.25; // pesu, minuutin tauko joka 4. min
    else if (t < 120 + 2400) level = 1.8;              // linkous 10 min
    else level = 0.01;                                   // valmis
    addSample(Math.abs(level * (0.6 + 0.8 * Math.random()) + 0.005 * (Math.random() - 0.5)));
  }

  // ---------- Käynnistys / pysäytys ----------
  let timer = null, liveTimer = null, simTimer = null, wakeLock = null;

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
        log('Näyttö pidetään päällä (Wake Lock)');
      } else {
        log('Selain ei tue Wake Lockia – estä näytön sammuminen asetuksista');
      }
    } catch (e) { log(`Wake Lock epäonnistui: ${e.message}`); }
  }
  document.addEventListener('visibilitychange', () => {
    if (timer && document.visibilityState === 'visible') requestWakeLock();
  });

  async function start() {
    if (!settings.writeKey) log('Huom: Write API Key puuttuu – mittaus toimii, mutta dataa ei lähetetä');

    if (SIM) {
      simT0 = Date.now();
      simTimer = setInterval(simSample, 20);
    } else {
      // iPhone/iPad vaatii luvan käyttäjän painalluksesta
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        try {
          const perm = await DeviceMotionEvent.requestPermission();
          if (perm !== 'granted') { log('Liikeanturin lupa evättiin'); return; }
        } catch (e) { log(`Luvan pyyntö epäonnistui: ${e.message}`); return; }
      }
      window.addEventListener('devicemotion', onMotion);
    }

    await requestWakeLock();
    win = newWindow();
    timer = setInterval(closeWindow, INTERVAL_S * 1000);
    liveTimer = setInterval(renderLive, 500);
    $('startBtn').disabled = true;
    $('stopBtn').disabled = false;
    log(`Mittaus käynnistetty, lähetysväli ${INTERVAL_S} s`);
    renderState(0);
  }

  function stop() {
    window.removeEventListener('devicemotion', onMotion);
    clearInterval(timer); clearInterval(liveTimer); clearInterval(simTimer);
    timer = liveTimer = simTimer = null;
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
    $('startBtn').disabled = false;
    $('stopBtn').disabled = true;
    log('Mittaus lopetettu');
    renderState(0);
  }

  function downloadCsv() {
    if (history.length === 0) { log('Ei vielä dataa CSV-tiedostoon'); return; }
    const cols = ['time', 'samples', 'field1', 'field2', 'field3', 'field4', 'field5', 'field6'];
    const lines = [cols.join(';')].concat(history.map((r) => cols.map((c) => (r[c] ?? '')).join(';')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tarinavahti_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
    a.click();
  }

  $('startBtn').addEventListener('click', start);
  $('stopBtn').addEventListener('click', stop);
  $('csvBtn').addEventListener('click', downloadCsv);

  // testejä varten
  window.__tv = { st, settings, history };
})();
