// =============================================================
//  Tärinävahti – dashboard
//  Hakee datan ThingSpeakista (HTTP GET, JSON) ja näyttää:
//   - koneen tilan, tärinätason ja pesun keston (kortit)
//   - mittaushistorian Google Charts -kaaviona
//   - tunnistetut pesukerrat taulukkona
// =============================================================
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const DEMO = params.has('demo');
  const REFRESH_MS = CONFIG.SEND_INTERVAL_S * 1000;

  const fmtTime = (d) => d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
  const fmtDateTime = (d) => d.toLocaleString('fi-FI', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fmtMin = (m) => {
    if (m === null || !Number.isFinite(m)) return '–';
    const h = Math.floor(m / 60), min = Math.round(m % 60);
    return h > 0 ? `${h} h ${min} min` : `${min} min`;
  };
  const num = (v) => (v === null || v === undefined || v === '' ? null : parseFloat(v));

  if (DEMO) $('demoNotice').classList.remove('hidden');
  if (!DEMO && (!CONFIG.CHANNEL_ID || CONFIG.CHANNEL_ID.includes('X'))) $('configWarn').classList.remove('hidden');

  // ---------- Datan haku ----------
  async function fetchFeeds(minutes) {
    if (DEMO) return demoFeeds(minutes);
    let url = `https://api.thingspeak.com/channels/${CONFIG.CHANNEL_ID}/feeds.json?minutes=${minutes}&results=8000&status=true`;
    if (CONFIG.READ_API_KEY) url += `&api_key=${CONFIG.READ_API_KEY}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`ThingSpeak vastasi ${res.status}`);
    const data = await res.json();
    if (data === -1 || !data.feeds) throw new Error('Kanavaa ei voitu lukea – tarkista Channel ID ja Read API Key');
    return data.feeds;
  }

  // ThingSpeakin syöte → selkeä tietue
  function toRows(feeds) {
    return feeds.map((f) => ({
      t: new Date(f.created_at),
      rms: num(f.field1),
      peak: num(f.field2),
      running: num(f.field3) === 1,
      elapsed: num(f.field4),
      duration: num(f.field5),
      threshold: num(f.field6),
      status: f.status || '',
    })).filter((r) => r.rms !== null);
  }

  // ---------- Pesukertojen tunnistus historiasta ----------
  function findCycles(rows) {
    const cycles = [];
    let cur = null;
    for (const r of rows) {
      if (r.running && !cur) {
        const start = r.elapsed ? new Date(r.t - r.elapsed * 60000) : r.t;
        cur = { start, end: null, minutes: null };
      }
      if (cur && r.duration !== null) {
        cur.minutes = r.duration;
        cur.end = new Date(cur.start.getTime() + r.duration * 60000);
        cycles.push(cur); cur = null;
      } else if (cur && !r.running) {
        cur.end = r.t;
        cur.minutes = (cur.end - cur.start) / 60000;
        cycles.push(cur); cur = null;
      }
    }
    if (cur) { cur.ongoing = true; cycles.push(cur); }
    return cycles;
  }

  // ---------- Näyttö ----------
  function renderCards(rows, cycles) {
    const last = rows[rows.length - 1];
    if (!last) {
      $('stateVal').textContent = 'Ei dataa';
      $('stateVal').className = 'value state-warn';
      $('stateSub').textContent = 'Valitulla aikavälillä ei ole mittauksia';
      ['levelVal', 'elapsedVal'].forEach((id) => { $(id).textContent = '–'; });
      return;
    }
    const ageMin = (Date.now() - last.t) / 60000;
    const stale = ageMin > CONFIG.STALE_AFTER_MIN;

    if (stale) {
      $('stateVal').textContent = 'Ei yhteyttä';
      $('stateVal').className = 'value state-warn';
      $('stateSub').textContent = `Viimeisin mittaus ${fmtDateTime(last.t)}`;
    } else {
      $('stateVal').textContent = last.running ? 'Pyörii' : 'Seis';
      $('stateVal').className = `value ${last.running ? 'state-on' : 'state-off'}`;
      $('stateSub').textContent = `Päivitetty ${fmtTime(last.t)}`;
    }

    $('levelVal').textContent = `${last.rms.toFixed(3)} m/s²`;
    $('levelSub').textContent = last.threshold !== null
      ? `Raja ${last.threshold.toFixed(2)} m/s² · huippu ${last.peak !== null ? last.peak.toFixed(2) : '–'}`
      : ' ';

    if (last.running && !stale) {
      $('elapsedVal').textContent = fmtMin(last.elapsed);
      const cur = cycles[cycles.length - 1];
      $('elapsedSub').textContent = cur && cur.ongoing ? `Alkoi ${fmtTime(cur.start)}` : ' ';
    } else {
      $('elapsedVal').textContent = '–';
      $('elapsedSub').textContent = 'Ei käynnissä olevaa pesua';
    }

    const done = cycles.filter((c) => !c.ongoing);
    const prev = done[done.length - 1];
    if (prev) {
      $('lastVal').textContent = fmtMin(prev.minutes);
      $('lastSub').textContent = `Päättyi ${fmtDateTime(prev.end)}`;
    } else {
      $('lastVal').textContent = '–';
      $('lastSub').textContent = 'Ei päättyneitä pesuja aikavälillä';
    }
  }

  function renderCycles(cycles) {
    const tbody = $('cycles');
    tbody.innerHTML = '';
    if (cycles.length === 0) {
      tbody.innerHTML = '<tr><td colspan="3">Ei pesukertoja valitulla aikavälillä</td></tr>';
      return;
    }
    cycles.slice().reverse().forEach((c) => {
      const tr = document.createElement('tr');
      [fmtDateTime(c.start), c.ongoing ? 'käynnissä…' : fmtDateTime(c.end), c.ongoing ? '–' : fmtMin(c.minutes)]
        .forEach((txt) => { const td = document.createElement('td'); td.textContent = txt; tr.appendChild(td); });
      tbody.appendChild(tr);
    });
  }

  function renderChart(rows) {
    const dt = new google.visualization.DataTable();
    dt.addColumn('datetime', 'Aika');
    dt.addColumn('number', 'Tärinätaso RMS (m/s²)');
    dt.addColumn('number', 'Käynnistysraja');
    dt.addColumn('number', 'Kone pyörii');
    const fallback = CONFIG.ON_THRESHOLD;
    dt.addRows(rows.map((r) => [r.t, r.rms, r.threshold ?? fallback, r.running ? 1 : 0]));

    const maxRms = Math.max(0.2, ...rows.map((r) => r.rms));
    const options = {
      seriesType: 'line',
      series: {
        0: { color: '#1f5fa8', lineWidth: 1.5 },
        1: { color: '#c0392b', lineDashStyle: [6, 4], lineWidth: 1.5 },
        2: { type: 'steppedArea', targetAxisIndex: 1, color: '#1e8e4e', areaOpacity: 0.12, lineWidth: 0 },
      },
      vAxes: {
        0: { title: 'm/s²', logScale: false, viewWindow: { min: 0, max: maxRms * 1.05 } },
        1: { viewWindow: { min: 0, max: 1 }, gridlines: { count: 0 }, textPosition: 'none' },
      },
      hAxis: { format: 'HH:mm', gridlines: { color: '#eef1f4' } },
      legend: { position: 'bottom' },
      chartArea: { left: 60, right: 20, top: 20, bottom: 60 },
      explorer: { actions: ['dragToZoom', 'rightClickToReset'], axis: 'horizontal', keepInBounds: true },
    };
    new google.visualization.ComboChart($('chart')).draw(dt, options);
  }

  // ---------- Pääsilmukka ----------
  async function refresh() {
    try {
      const feeds = await fetchFeeds($('range').value);
      const rows = toRows(feeds);
      const cycles = findCycles(rows);
      renderCards(rows, cycles);
      renderCycles(cycles);
      renderChart(rows);
      $('errorBox').classList.add('hidden');
      $('updated').textContent = `Haettu ${fmtTime(new Date())}`;
    } catch (err) {
      $('errorBox').textContent = `Datan haku epäonnistui: ${err.message}`;
      $('errorBox').classList.remove('hidden');
      console.error(err);
    }
  }

  google.charts.load('current', { packages: ['corechart'], language: 'fi' });
  google.charts.setOnLoadCallback(() => {
    refresh();
    setInterval(refresh, REFRESH_MS);
  });
  $('range').addEventListener('change', refresh);
  $('refreshBtn').addEventListener('click', refresh);

  // ---------- Esittelydata (?demo) ----------
  function demoFeeds(minutes) {
    const step = CONFIG.SEND_INTERVAL_S * 1000;
    const now = Date.now();
    const from = now - minutes * 60000;
    const thr = CONFIG.ON_THRESHOLD;
    // kaksi pesua: valmis pesu 4 h sitten (85 min) ja käynnissä oleva pesu (alkoi 38 min sitten)
    const washes = [
      { start: now - 330 * 60000, washMin: 72, spinMin: 13 },
      { start: now - 38 * 60000, washMin: 72, spinMin: 13 },
    ];
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const feeds = [];
    const state = { running: false, start: 0, lastActive: 0 };
    for (let t = from; t <= now; t += step) {
      let level = 0.012;
      for (const w of washes) {
        const m = (t - w.start) / 60000;
        if (m >= 0 && m < w.washMin) level = (Math.floor(m) % 5 === 4) ? 0.025 : 0.22;
        else if (m >= w.washMin && m < w.washMin + w.spinMin) level = 1.6;
      }
      const rms = level * (0.75 + 0.5 * rnd());
      let duration = null;
      if (!state.running && rms >= thr) { state.running = true; state.start = t - step; state.lastActive = t; }
      else if (state.running) {
        if (rms >= CONFIG.OFF_THRESHOLD) state.lastActive = t;
        else if (t - state.lastActive >= CONFIG.STOP_DELAY_MIN * 60000) {
          state.running = false; duration = (state.lastActive - state.start) / 60000;
        }
      }
      feeds.push({
        created_at: new Date(t).toISOString(),
        field1: rms.toFixed(4),
        field2: (rms * (1.8 + rnd())).toFixed(4),
        field3: state.running ? '1' : '0',
        field4: state.running ? ((t - state.start) / 60000).toFixed(1) : '0',
        field5: duration !== null ? duration.toFixed(1) : null,
        field6: thr.toFixed(3),
      });
    }
    return feeds;
  }
})();
