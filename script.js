'use strict';
/* ══ ANALOG COMMUNICATION SIMULATOR — script.js v3.2 ══ */

const PI2 = 2 * Math.PI;
const $   = id => document.getElementById(id);

/* ── Frequency formatter: auto Hz / kHz / MHz / GHz ── */
function fmtHz(f) {
  if (f >= 1e9)  return (f / 1e9).toFixed(3)  + ' GHz';
  if (f >= 1e6)  return (f / 1e6).toFixed(3)  + ' MHz';
  if (f >= 1e3)  return (f / 1e3).toFixed(2)  + ' kHz';
  return f.toFixed(0) + ' Hz';
}

/* ── Slider ↔ Number two-way sync ── */
function syncSlider(id, val) {
  const n = $(id); if (n) n.value = val;
  scheduleSim();
}
function syncNumber(id, val) {
  const s = $('s_' + id);
  if (s && !isNaN(parseFloat(val))) s.value = parseFloat(val);
  scheduleSim();
}

/* ── Debounce: wait 80ms after last input ── */
let _t = null;
function scheduleSim() {
  if (_t) clearTimeout(_t);
  _t = setTimeout(runSim, 80);
}

/* ── Box-Muller Gaussian ── */
function randn() {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(PI2 * v);
}

/* ── Safe min/max for large arrays (avoids stack overflow from spread) ── */
function aMin(a) { let m = Infinity;  for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i]; return m; }
function aMax(a) { let m = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; }
function aAbsMax(a) { let m = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v; } return m || 1e-9; }

/* ── Canvas setup ── */
function setupCanvas(cvs) {
  const r = cvs.getBoundingClientRect();
  const W = r.width  || cvs.offsetWidth  || 300;
  const H = r.height || cvs.offsetHeight || 80;
  const dpr = window.devicePixelRatio || 1;
  cvs.width  = Math.round(W * dpr);
  cvs.height = Math.round(H * dpr);
  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);
  return { ctx, W, H };
}

/* ── Grid ── */
function drawGrid(ctx, W, H) {
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  for (let y = H/4; y < H; y += H/4) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
  for (let x = W/4; x < W; x += W/4) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.moveTo(0,H/2); ctx.lineTo(W,H/2); ctx.stroke();
}

/* ── Draw waveform ── */
/* mode: 'raw'      = normal connected line
         'envelope' = AM envelope (upper+lower band)
         'decimate' = FM/PM at high fc — smart rendering based on density */
function drawWave(id, sig, color, mode) {
  const cvs = $(id); if (!cvs || !sig.length) return;
  const { ctx, W, H } = setupCanvas(cvs);
  ctx.fillStyle = '#070b10'; ctx.fillRect(0, 0, W, H);
  drawGrid(ctx, W, H);
  const pad = 7;
  const n = sig.length;

  /* ── Helper: draw upper+lower band ── */
  function drawBand(upper, lower, mn, mx) {
    const rng = (mx - mn) || 1;
    const toY = v => H - pad - ((v - mn) / rng) * (H - 2 * pad);
    /* fill */
    ctx.beginPath();
    for (let px = 0; px < W; px++) px === 0 ? ctx.moveTo(px, toY(upper[px])) : ctx.lineTo(px, toY(upper[px]));
    for (let px = W-1; px >= 0; px--) ctx.lineTo(px, toY(lower[px]));
    ctx.closePath();
    ctx.fillStyle = color + '28'; ctx.fill();
    /* upper line */
    ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    ctx.shadowColor = color; ctx.shadowBlur = 5;
    ctx.beginPath();
    for (let px = 0; px < W; px++) px === 0 ? ctx.moveTo(px, toY(upper[px])) : ctx.lineTo(px, toY(upper[px]));
    ctx.stroke();
    /* lower line (mirror) */
    ctx.beginPath();
    for (let px = 0; px < W; px++) px === 0 ? ctx.moveTo(px, toY(lower[px])) : ctx.lineTo(px, toY(lower[px]));
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  if (mode === 'envelope') {
    /* AM: min-max per pixel shows amplitude modulation clearly */
    const upper = new Float32Array(W), lower = new Float32Array(W);
    for (let px = 0; px < W; px++) {
      const i0 = Math.floor(px * n / W);
      const i1 = Math.min(n - 1, Math.floor((px + 1) * n / W));
      let lo = sig[i0], hi = sig[i0];
      for (let j = i0; j <= i1; j++) { if (sig[j] < lo) lo = sig[j]; if (sig[j] > hi) hi = sig[j]; }
      upper[px] = hi; lower[px] = lo;
    }
    drawBand(upper, lower, aMin(lower), aMax(upper));
    return;
  }

  if (mode === 'decimate') {
    /* FM/PM at high fc/fm:
       samplesPerPixel = n/W
       - If < 8: raw line (few enough samples to connect directly)
       - If 8–200: min-max band (each pixel sees a few carrier cycles)
       - If > 200: analytic envelope — compute instantaneous amplitude
         via abs-value smoothing so the modulation shape is visible
         even when thousands of carrier cycles compress into one pixel */
    const spp = n / W; /* samples per pixel */

    if (spp < 8) {
      /* raw line */
      const mn = aMin(sig), mx = aMax(sig), rng = (mx - mn) || 1;
      ctx.strokeStyle = color; ctx.lineWidth = 1.4;
      ctx.shadowColor = color; ctx.shadowBlur = 4;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const px = (i / (n - 1)) * W;
        const py = H - pad - ((sig[i] - mn) / rng) * (H - 2 * pad);
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.stroke(); ctx.shadowBlur = 0;
      return;
    }

    if (spp <= 200) {
      /* min-max band — good for moderate density */
      const upper = new Float32Array(W), lower = new Float32Array(W);
      for (let px = 0; px < W; px++) {
        const i0 = Math.floor(px * n / W);
        const i1 = Math.min(n - 1, Math.floor((px + 1) * n / W));
        let lo = sig[i0], hi = sig[i0];
        for (let j = i0; j <= i1; j++) { if (sig[j] < lo) lo = sig[j]; if (sig[j] > hi) hi = sig[j]; }
        upper[px] = hi; lower[px] = lo;
      }
      drawBand(upper, lower, aMin(lower), aMax(upper));
      return;
    }

    /* spp > 200: analytic envelope via running-abs LPF
       Window = 1 carrier period worth of samples (smooths out carrier ripple
       but preserves the slow message-rate amplitude/frequency variation).
       For FM: amplitude is constant → band is a flat ribbon.
       For PM: amplitude is also constant → same.
       BUT we can show the instantaneous-frequency "density" variation:
       compute local zero-crossing rate per pixel as a brightness/width hint.
       Simple approach: use abs-value LPF for envelope, show as symmetric band. */
    const lpWin = Math.max(4, Math.round(spp)); /* ~1 carrier period */
    const env = new Float32Array(n);
    let s = 0;
    /* causal running sum of abs */
    for (let i = 0; i < n; i++) {
      s += Math.abs(sig[i]);
      if (i >= lpWin) s -= Math.abs(sig[i - lpWin]);
      env[i] = s / Math.min(i + 1, lpWin);
    }
    /* For FM/PM the carrier envelope is flat (≈ Ac).
       To make the display informative, we also compute local instantaneous
       frequency variation via zero-crossing density per pixel window,
       and encode it as line thickness / inner fill intensity. */
    const upper = new Float32Array(W), lower = new Float32Array(W);
    const density = new Float32Array(W); /* zero-crossing density 0..1 */
    const Ac_est = aAbsMax(env);
    for (let px = 0; px < W; px++) {
      const i0 = Math.floor(px * n / W);
      const i1 = Math.min(n - 1, Math.floor((px + 1) * n / W));
      /* envelope value = mean of abs-LPF in this pixel window */
      let eSum = 0, zc = 0;
      for (let j = i0; j <= i1; j++) {
        eSum += env[j];
        if (j > i0 && sig[j] * sig[j-1] < 0) zc++; /* zero crossing */
      }
      const eVal = eSum / (i1 - i0 + 1);
      upper[px] = eVal;
      lower[px] = -eVal;
      const maxZC = (i1 - i0 + 1) / 2; /* theoretical max ZC per window */
      density[px] = maxZC > 0 ? Math.min(1, zc / maxZC) : 0;
    }
    /* draw fill with density-modulated alpha */
    const rng = (Ac_est * 2) || 1;
    const toY = v => H - pad - ((v + Ac_est) / rng) * (H - 2 * pad);
    /* inner glow fill — brighter where freq is higher (FM) */
    for (let px = 0; px < W; px++) {
      const y0 = toY(upper[px]);
      const y1 = toY(lower[px]);
      const alpha = Math.round(10 + density[px] * 45).toString(16).padStart(2,'0');
      ctx.fillStyle = color + alpha;
      ctx.fillRect(px, y0, 1, y1 - y0);
    }
    /* envelope lines */
    ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    ctx.shadowColor = color; ctx.shadowBlur = 6;
    ctx.beginPath();
    for (let px = 0; px < W; px++) px === 0 ? ctx.moveTo(px, toY(upper[px])) : ctx.lineTo(px, toY(upper[px]));
    ctx.stroke();
    ctx.beginPath();
    for (let px = 0; px < W; px++) px === 0 ? ctx.moveTo(px, toY(lower[px])) : ctx.lineTo(px, toY(lower[px]));
    ctx.stroke();
    ctx.shadowBlur = 0;
    return;
  }

  /* Default raw draw */
  const mn = aMin(sig), mx = aMax(sig), rng = (mx - mn) || 1;
  ctx.strokeStyle = color; ctx.lineWidth = 1.4;
  ctx.shadowColor = color; ctx.shadowBlur = 4;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const px = (i / (n-1)) * W;
    const py = H - pad - ((sig[i] - mn) / rng) * (H - 2*pad);
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.stroke(); ctx.shadowBlur = 0;
}

/* ── Overlay: AM + FM + PM on one canvas — min-max decimation per pixel ── */
function drawOverlay(am, fm, pm) {
  const cvs = $('c_over'); if (!cvs) return;
  const { ctx, W, H } = setupCanvas(cvs);
  ctx.fillStyle = '#070b10'; ctx.fillRect(0, 0, W, H);
  drawGrid(ctx, W, H);
  const allVals = [...am, ...fm, ...pm];
  const gMn = aMin(allVals), gMx = aMax(allVals), gRng = (gMx - gMn) || 1;
  const pad = 8;
  [[am,'#ff5555'],[fm,'#00ee88'],[pm,'#cc77ff']].forEach(([sig, c]) => {
    if (!sig.length) return;
    const n = sig.length;
    ctx.strokeStyle = c; ctx.lineWidth = 1.1; ctx.shadowColor = c; ctx.shadowBlur = 2;
    for (let px = 0; px < W; px++) {
      const i0 = Math.floor(px * n / W);
      const i1 = Math.min(n - 1, Math.floor((px + 1) * n / W));
      let lo = sig[i0], hi = sig[i0];
      for (let j = i0; j <= i1; j++) { if (sig[j] < lo) lo = sig[j]; if (sig[j] > hi) hi = sig[j]; }
      const y0 = H - pad - ((hi - gMn) / gRng) * (H - 2 * pad);
      const y1 = H - pad - ((lo - gMn) / gRng) * (H - 2 * pad);
      ctx.beginPath(); ctx.moveTo(px + 0.5, y0); ctx.lineTo(px + 0.5, y1); ctx.stroke();
    }
  });
  ctx.shadowBlur = 0;
  ctx.font = '8px JetBrains Mono,monospace';
  [['AM','#ff5555'],['FM','#00ee88'],['PM','#cc77ff']].forEach(([l,c],i) => {
    ctx.fillStyle = c; ctx.fillRect(6+i*38, 5, 10, 7);
    ctx.fillStyle = '#8aacbe'; ctx.fillText(l, 18+i*38, 13);
  });
  ctx.shadowBlur = 0;
  return; // replaced body below
}



/* ── MHz-safe Zoom-DFT Spectrum ──
   Adaptive window: tight around fc ± (beta+2)×fm so sidebands always visible.
   dB scale (−40 dB floor) so carrier peak AND sidebands show clearly. */
function drawFFT(id, sig, fc, fm_val, fs, color, beta) {
  color = color || '#ffd24d';
  beta  = (beta != null) ? beta : 2;
  const cvs = $(id); if (!cvs) return;
  const { ctx, W, H } = setupCanvas(cvs);
  ctx.fillStyle = '#070b10'; ctx.fillRect(0, 0, W, H);
  drawGrid(ctx, W, H);

  const n = sig.length;
  if (n < 16) return;

  /* Adaptive half-span: show main lobes + a couple extra sidebands */
  const halfSpan = Math.max(2.5, Math.ceil(beta) + 2) * fm_val;
  const fLo  = Math.max(0, fc - halfSpan);
  const fHi  = fc + halfSpan;
  const fSpan = fHi - fLo;
  if (fSpan <= 0) return;

  const NPTS = Math.min(512, W * 2);

  /* For large N_fft, use chunked DFT — evaluate at NPTS points but
     process signal in blocks to stay within ~10M ops total */
  const maxOps  = 12_000_000;
  const nEff    = Math.min(n, Math.floor(maxOps / NPTS)); /* samples to use */

  /* Hann window — only over nEff samples */
  const win = new Float32Array(nEff);
  for (let j = 0; j < nEff; j++)
    win[j] = sig[j] * (0.5 - 0.5 * Math.cos(PI2 * j / (nEff - 1)));

  /* Zoom-DFT */
  const ys = new Float32Array(NPTS);
  for (let k = 0; k < NPTS; k++) {
    const f  = fLo + (k / (NPTS - 1)) * fSpan;
    const fn = f / fs;
    let re = 0, im = 0;
    for (let j = 0; j < nEff; j++) {
      const a = PI2 * fn * j;
      re += win[j] * Math.cos(a);
      im -= win[j] * Math.sin(a);
    }
    ys[k] = Math.sqrt(re * re + im * im) / nEff;
  }

  const maxM    = aMax(ys) || 1;
  const dB_floor = -40;
  const pad_b = 14, pad_t = 6;
  const plotH = H - pad_b - pad_t;
  const stemW = Math.max(1.0, (W / NPTS) * 0.9);

  for (let k = 0; k < NPTS; k++) {
    const dB   = 20 * Math.log10(Math.max(ys[k] / maxM, 1e-5));
    const norm = Math.max(0, (dB - dB_floor) / (-dB_floor));
    const bH   = norm * plotH;
    const px   = (k / (NPTS - 1)) * (W - 4) + 2;
    if (bH < 0.5) continue;

    const g = ctx.createLinearGradient(px, H - pad_b - bH, px, H - pad_b);
    g.addColorStop(0, color);
    g.addColorStop(1, color + '22');
    ctx.fillStyle = g;
    ctx.fillRect(px - stemW / 2, H - pad_b - bH, stemW, bH);

    if (norm > 0.5) {
      ctx.shadowColor = color; ctx.shadowBlur = 8;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(px, H - pad_b - bH, 2.2, 0, PI2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  /* Axis labels */
  ctx.fillStyle = '#5a7a96'; ctx.font = '7px JetBrains Mono,monospace'; ctx.textAlign = 'center';
  const fmtF = f => f >= 1e6 ? (f/1e6).toFixed(3)+'M' : f >= 1000 ? (f/1000).toFixed(2)+'k' : f.toFixed(0);
  [[0, fLo], [Math.floor(NPTS/2), (fLo+fHi)/2], [NPTS-1, fHi]].forEach(([idx, f]) => {
    const px = (idx / (NPTS - 1)) * (W - 4) + 2;
    ctx.fillText(fmtF(f), px, H - 1);
  });

  /* fc dashed marker */
  const fcPx = ((fc - fLo) / fSpan) * (W - 4) + 2;
  if (fcPx > 4 && fcPx < W - 4) {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 0.8;
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(fcPx, pad_t); ctx.lineTo(fcPx, H - pad_b); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = 'bold 7px JetBrains Mono,monospace';
    ctx.fillText('fc', fcPx, pad_t + 7);
  }
}

/* ── SNR Bar Chart ── */
function drawSNRChart(id, snr_am, snr_fm, snr_pm) {
  const cvs = $(id); if (!cvs) return;
  const { ctx, W, H } = setupCanvas(cvs);
  ctx.fillStyle = '#070b10'; ctx.fillRect(0, 0, W, H);

  const bars = [
    { l:'AM', v: isFinite(snr_am) ? snr_am : 0, c:'#ff5555' },
    { l:'FM', v: isFinite(snr_fm) ? snr_fm : 0, c:'#00ee88' },
    { l:'PM', v: isFinite(snr_pm) ? snr_pm : 0, c:'#cc77ff' },
  ];

  const pL=48, pB=22, pT=12;
  const plotW = W-pL-8, plotH = H-pB-pT;

  /* maxVal: correct loop-based max, ceil to nearest 5 */
  let maxVal = 10;
  for (let i=0; i<bars.length; i++) if (bars[i].v > maxVal) maxVal = bars[i].v;
  maxVal = Math.ceil(maxVal / 5) * 5;

  /* Y-axis grid */
  ctx.font = '8px JetBrains Mono,monospace'; ctx.textAlign = 'right';
  for (let i=0; i<=4; i++) {
    const y = pT + plotH - (i/4)*plotH;
    ctx.strokeStyle = i===0 ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(pL,y); ctx.lineTo(pL+plotW,y); ctx.stroke();
    ctx.fillStyle = '#5a7a96';
    ctx.fillText(((i/4)*maxVal).toFixed(0), pL-4, y+3);
  }
  ctx.fillStyle = '#5a7a96'; ctx.textAlign = 'center';
  ctx.fillText('Output SNR (dB)', pL+plotW/2, H-2);

  /* Bars */
  const bW = plotW / bars.length;
  bars.forEach((bar, i) => {
    const ratio = Math.max(bar.v, 0) / maxVal;
    const bH    = bar.v > 0 ? Math.max(ratio * plotH, 4) : 0;
    const bX    = pL + i*bW + bW*0.12;
    const bWd   = bW * 0.76;
    const bY    = pT + plotH - bH;

    if (bH > 0) {
      const g = ctx.createLinearGradient(bX, bY, bX, bY+bH);
      g.addColorStop(0, bar.c);
      g.addColorStop(1, bar.c + '33');
      ctx.fillStyle = g;
      ctx.fillRect(bX, bY, bWd, bH);
      /* bright top edge */
      ctx.fillStyle = bar.c;
      ctx.fillRect(bX, bY, bWd, 2);
    }

    /* value label */
    ctx.fillStyle = bar.c;
    ctx.font = 'bold 9px JetBrains Mono,monospace'; ctx.textAlign = 'center';
    ctx.fillText(bar.v.toFixed(1)+' dB', bX+bWd/2, bH > 0 ? bY-4 : pT+plotH-4);

    /* name label */
    ctx.fillStyle = '#8aacbe'; ctx.font = '9px JetBrains Mono,monospace';
    ctx.fillText(bar.l, bX+bWd/2, pT+plotH+14);
  });
}

/* ── BER helpers ── */
function erfc(x) {
  const t = 1/(1+0.3275911*Math.abs(x));
  return t*(0.254829592+t*(-0.284496736+t*(1.421413741+t*(-1.453152027+t*1.061405429))))*Math.exp(-x*x);
}
function Q(x) { return 0.5*erfc(x/Math.SQRT2); }
function BER_AM(snrdB,mu){ const s=Math.pow(10,snrdB/10),m=mu*mu; return Q(Math.sqrt(2*m/(1+m)*s)); }
function BER_FM(snrdB,b) { const s=Math.pow(10,snrdB/10); return Q(Math.sqrt(3*b*b*(b+1)*s)); }
function BER_PM(snrdB,bp){ const s=Math.pow(10,snrdB/10); return Q(Math.sqrt(2*bp*bp*s)); }

/* ── BER Chart ── */
function drawBERChart(id, snr_am, snr_fm, snr_pm, mu, bFM, bPM) {
  const cvs = $(id); if (!cvs) return;
  const { ctx, W, H } = setupCanvas(cvs);
  ctx.fillStyle = '#070b10'; ctx.fillRect(0, 0, W, H);

  const pL=40, pB=20, pT=8;
  const plotW=W-pL-8, plotH=H-pB-pT, snrMax=25;

  ctx.lineWidth=0.5; ctx.font='7px JetBrains Mono,monospace';
  [-1,-2,-3,-4,-5].forEach(lv => {
    const y = pT + plotH*(1-(lv+6)/6);
    if (y<pT||y>pT+plotH) return;
    ctx.strokeStyle='rgba(255,255,255,0.045)';
    ctx.beginPath(); ctx.moveTo(pL,y); ctx.lineTo(pL+plotW,y); ctx.stroke();
    ctx.fillStyle='#5a7a96'; ctx.textAlign='right';
    ctx.fillText('10^'+lv, pL-2, y+3);
  });
  ctx.fillStyle='#5a7a96'; ctx.textAlign='center';
  ctx.fillText('SNR (dB)', pL+plotW/2, H-2);
  for (let s=0; s<=snrMax; s+=5) ctx.fillText(s, pL+(s/snrMax)*plotW, pT+plotH+12);

  [
    { fn: s=>BER_AM(s,mu),  c:'#ff5555', l:'AM', snr:snr_am },
    { fn: s=>BER_FM(s,bFM), c:'#00ee88', l:'FM', snr:snr_fm },
    { fn: s=>BER_PM(s,bPM), c:'#cc77ff', l:'PM', snr:snr_pm },
  ].forEach(({fn,c,l,snr}) => {
    ctx.strokeStyle=c; ctx.lineWidth=1.4; ctx.shadowColor=c; ctx.shadowBlur=3;
    ctx.beginPath(); let first=true;
    for (let k=0; k<=80; k++) {
      const s=(k/80)*snrMax, b=fn(s);
      if (b<=0||!isFinite(b)){first=true;continue;}
      const lb=Math.log10(b);
      if (lb<-6||lb>0){first=true;continue;}
      const px=pL+(s/snrMax)*plotW, py=pT+plotH*(1-(lb+6)/6);
      first?(ctx.moveTo(px,py),first=false):ctx.lineTo(px,py);
    }
    ctx.stroke(); ctx.shadowBlur=0;
    /* operating point dot */
    const sv = isFinite(snr) ? Math.max(0,Math.min(snrMax,snr)) : 15;
    const bv = fn(sv);
    if (bv>0&&isFinite(bv)) {
      const lb=Math.log10(Math.max(bv,1e-7));
      if (lb>=-6&&lb<=0) {
        const px=pL+(sv/snrMax)*plotW, py=pT+plotH*(1-(lb+6)/6);
        ctx.fillStyle=c; ctx.strokeStyle='#070b10'; ctx.lineWidth=2;
        ctx.beginPath(); ctx.arc(px,py,4,0,PI2); ctx.fill(); ctx.stroke();
      }
    }
    /* curve label */
    const b22=fn(22);
    if (b22>0&&isFinite(b22)&&Math.log10(b22)>-6) {
      const lb=Math.log10(b22);
      const px=pL+(22/snrMax)*plotW, py=pT+plotH*(1-(lb+6)/6);
      ctx.fillStyle=c; ctx.font='bold 8px JetBrains Mono,monospace'; ctx.textAlign='left';
      ctx.fillText(l, Math.min(px+2,pL+plotW-14), Math.max(py-2,pT+10));
    }
  });
}

/* ── O(n) running-sum LPF ── */
function lpfRun(src, win) {
  const n=src.length, dst=new Float32Array(n);
  let s=0, c=0;
  for (let j=0; j<Math.min(win,n); j++) { s+=src[j]; c++; }
  for (let i=0; i<n; i++) {
    if (i+win<n) { s+=src[i+win]; c++; }
    dst[i] = s/c;
    if (i-win>=0) { s-=src[i-win]; c--; }
  }
  return dst;
}

/* ── AM Demodulation: envelope detector ── */
function demodAM(sig, mu, fc, fs) {
  const n=sig.length;
  const rect=new Float32Array(n);
  for (let i=0; i<n; i++) rect[i]=Math.abs(sig[i]);
  /* LPF window: must pass message (fm) but kill carrier (fc).
     Use ~1 carrier period width = fs/fc samples */
  const lpWin = Math.max(2, Math.round(fs / fc));
  const lp = lpfRun(rect, lpWin);
  let dc=0; for (let i=0; i<n; i++) dc+=lp[i]; dc/=n;
  const out=new Float32Array(n);
  const sc=Math.max(mu,0.01);
  for (let i=0; i<n; i++) out[i]=(lp[i]-dc)/sc;
  return out;
}

/* ── FM Demodulation: 3-point cross-product discriminator + 2-stage LPF ── */
function demodFM(sig, fc, fs, fm) {
  const n   = sig.length;
  const dt  = 1 / fs;

  /* ── Hilbert-like FM demod via analytic signal (I/Q method) ──
     Multiply by cos and sin reference, then LPF to get I and Q.
     Instantaneous freq = (I·dQ/dt − Q·dI/dt) / (I²+Q²)
     This is far more stable than 3-point cross-product alone. */

  /* LPF window sized to pass message, block carrier */
  const lpWin = Math.max(3, Math.round(fs / (fc * 2)));

  const refI = new Float32Array(n);
  const refQ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    refI[i] = sig[i] *  2 * Math.cos(PI2 * fc * i * dt);
    refQ[i] = sig[i] * -2 * Math.sin(PI2 * fc * i * dt);
  }

  const I = lpfRun(refI, lpWin);
  const Q = lpfRun(refQ, lpWin);

  /* instantaneous frequency from I/Q */
  const ifreq = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    const dI = (I[i+1] - I[i-1]) / (2 * dt);
    const dQ = (Q[i+1] - Q[i-1]) / (2 * dt);
    const env2 = I[i]*I[i] + Q[i]*Q[i];
    ifreq[i] = env2 > 1e-10 ? (I[i]*dQ - Q[i]*dI) / (PI2 * env2) : 0;
  }
  ifreq[0] = ifreq[1]; ifreq[n-1] = ifreq[n-2];

  /* final LPF: pass only message band */
  const msgWin = Math.max(2, Math.round(fs / (fm * 6)));
  const lp = lpfRun(ifreq, msgWin);

  /* DC remove + normalise */
  let dc = 0;
  for (let i = 0; i < n; i++) dc += lp[i]; dc /= n;
  const mx = aAbsMax(lp);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = (lp[i] - dc) / mx;
  return out;
}

/* ── PM Demodulation: coherent detection ── */
function demodPM(sig, fc, kp, fs, fm) {
  const n=sig.length, dt=1/fs;
  const mixed=new Float32Array(n);
  for (let i=0; i<n; i++) mixed[i]=sig[i]*2*Math.sin(PI2*fc*i*dt);
  const lp = lpfRun(mixed, Math.max(1, Math.round(fs / (Math.max(fm * 4, fc * 0.01) * 2))));
  const mx = aAbsMax(lp);
  const out=new Float32Array(n);
  for (let i=0; i<n; i++) {
    const cl=Math.max(-0.999,Math.min(0.999, lp[i]/mx));
    out[i]=Math.asin(cl)/Math.max(kp,0.01);
  }
  const mx2=aAbsMax(out);
  const fin=new Float32Array(n);
  for (let i=0; i<n; i++) fin[i]=out[i]/mx2;
  return fin;
}

/* ── Output SNR with phase-alignment (fixes FM lag from LPF group delay) ── */
function calcSNR(ref, sig) {
  const n = Math.min(ref.length, sig.length);
  let sp = 0;
  for (let i = 0; i < n; i++) sp += ref[i] * ref[i];
  sp /= n;
  if (sp < 1e-14) return 0;

  /* find best alignment lag — LPF introduces group delay so demod is shifted */
  const maxLag = Math.min(Math.floor(n * 0.25), 300);
  let bestLag = 0, bestCorr = -Infinity;
  for (let lag = 0; lag <= maxLag; lag++) {
    let corr = 0;
    const len = n - lag;
    for (let i = 0; i < len; i++) corr += ref[i] * sig[i + lag];
    if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
  }

  /* compute SNR at best lag */
  const len = n - bestLag;
  let num = 0, den = 0;
  for (let i = 0; i < len; i++) {
    num += ref[i] * sig[i + bestLag];
    den += sig[i + bestLag] * sig[i + bestLag];
  }
  if (den < 1e-14) return 0;
  const sc = num / den;
  let ep = 0;
  for (let i = 0; i < len; i++) {
    const e = ref[i] - sc * sig[i + bestLag];
    ep += e * e;
  }
  ep /= len;
  return ep < 1e-14 ? Infinity : 10 * Math.log10(sp / ep);
}

/* ════ MAIN SIMULATION ════ */
function runSim() {
  const fm    = parseFloat($('fm').value)    || 1000;
  const Am    = parseFloat($('Am').value)    || 1;
  const fc    = parseFloat($('fc').value)    || 10000;
  const Ac    = parseFloat($('Ac').value)    || 1;
  const mu    = parseFloat($('ka').value)    || 0;
  const df    = parseFloat($('df').value)    || 2000;
  const kp    = parseFloat($('kp').value)    || 1.5;
  const nPow  = parseFloat($('noise').value) || 0;
  const tStop_input = parseFloat($('tstop').value);
  /* auto T: show exactly 3 message cycles */
  const tStop = (tStop_input && tStop_input > 0) ? tStop_input : (3 / fm);
  const st    = $('status');

  if (fc<=fm||fm<=0||fc<=0||Am<=0||Ac<=0||tStop<=0) {
    st.className='status error';
    st.innerHTML='❌ Invalid! fc must be > fm. All values positive.';
    return;
  }

  const fs_input = parseFloat(document.getElementById("fs_manual").value);

  /* ══ MHz-capable sampling strategy ══
     We never try to show every carrier cycle — just compute math correctly
     and let min-max decimation handle the display.

     Strategy:
     - fs = 20 × fc  (20 samples per carrier cycle — enough for correct math)
     - Cap N = 16000 max for browser performance
     - If fs × T > 16000, shrink T automatically (show fewer message cycles)
     - drawWave's 'decimate' mode renders correctly even when N >> pixel count
  */
  const PTS_PER_CYCLE = 20;
  const MAX_N         = 20000;  /* increased for MHz fc */

  const fs_ideal      = PTS_PER_CYCLE * fc;
  const tMax_at_ideal = MAX_N / fs_ideal;

  let tEff     = tStop;
  let cappedNote = '';
  if (tEff > tMax_at_ideal) {
    tEff = tMax_at_ideal;
    if (fc >= 1e6)
      cappedNote = `⚠ fc=${fmtHz(fc)} — T auto-capped to ${(tEff*1e6).toFixed(2)} µs (${Math.round(tEff*fc)} carrier cycles). Math is correct.`;
    else if (fc >= 1e3)
      cappedNote = `⚠ fc=${fmtHz(fc)} — T auto-capped to ${(tEff*1000).toFixed(2)} ms for resolution.`;
  }

  const fs = (fs_input && fs_input > 0) ? fs_input : fs_ideal;
  const N  = Math.min(Math.round(tEff * fs), MAX_N);
  const dt = 1 / fs;

  const ptsPerCycle = fs / fc;
  const tooSparse   = ptsPerCycle < 4;

  if (tooSparse) {
    st.className = 'status error';
    st.innerHTML = `❌ Manual fs too low for fc=${fmtHz(fc)}. Need fs ≥ ${fmtHz(4*fc)}. Clear the fs field to use auto.`;
    return;
  }

  /* ── nM / nC for modulated signal display windows ── */
  const nM   = Math.min(Math.round((3 / fm) * fs), N);
  const nC   = Math.min(Math.round((5 / fc) * fs), N);
  const sigN = Math.sqrt(nPow);

  if (cappedNote) { st.className = 'status'; st.innerHTML = cappedNote; }

  /* ── Base signals ── */
  const m=new Float32Array(N), c=new Float32Array(N);
  for (let i=0;i<N;i++){
    m[i]=Am*Math.cos(PI2*fm*i*dt);
    c[i]=Ac*Math.cos(PI2*fc*i*dt);
  }

  /* ── AM ── */
  const s_am=new Float32Array(N), s_amN=new Float32Array(N);
  for (let i=0;i<N;i++){
    s_am[i] =Ac*(1+mu*(m[i]/Am))*Math.cos(PI2*fc*i*dt);
    s_amN[i]=s_am[i]+sigN*randn();
  }

  /* ── FM ── */
  const s_fm=new Float32Array(N), s_fmN=new Float32Array(N);
  let intg=0;
  for (let i=0;i<N;i++){
    intg+=( m[i]/Am)*dt;
    s_fm[i] =Ac*Math.cos(PI2*fc*i*dt+PI2*df*intg);
    s_fmN[i]=s_fm[i]+sigN*randn();
  }

  /* ── PM ── */
  const s_pm=new Float32Array(N), s_pmN=new Float32Array(N);
  for (let i=0;i<N;i++){
    s_pm[i] =Ac*Math.cos(PI2*fc*i*dt+kp*(m[i]/Am));
    s_pmN[i]=s_pm[i]+sigN*randn();
  }

  /* ── Carson BW ── */
  const betaFM=df/fm, betaPM=kp;
  const bwAM=2*fm, bwFM=2*(df+fm), bwPM=2*(kp*fm+fm);

  /* ── Draw base signals (always 3 msg cycles, 5 carrier cycles) ── */
  const nM_disp = Math.max(64, Math.round((3 / fm) * fs));
  const nC_disp = Math.max(16, Math.round((5 / fc) * fs));
  const m_disp  = new Float32Array(nM_disp);
  const c_disp  = new Float32Array(nC_disp);
  for (let i = 0; i < nM_disp; i++) m_disp[i] = Am * Math.cos(PI2 * fm * i * dt);
  for (let i = 0; i < nC_disp; i++) c_disp[i] = Ac * Math.cos(PI2 * fc * i * dt);

  drawWave('c_msg', Array.from(m_disp), '#29b8e8', 'raw');
  drawWave('c_car', Array.from(c_disp), '#f0a020', 'raw');

  /* ── Modulated display arrays ──
     If N was capped (high fc), nM < 3 message cycles worth of samples.
     For AM: use slice up to nM — envelope mode handles it.
     For FM/PM: if nM gives < full 3 cycles, regenerate a dedicated display
     array at LOWER fs (just enough for math: 20 samples/carrier cycle)
     but capped at a display-friendly sample count so the message envelope
     shape is visible even at 500kHz+ carrier. */
  const ratio = fc / fm;
  const amMode   = (ratio > 20) ? 'envelope' : 'raw';
  const fmpmMode = (ratio > 20) ? 'decimate'  : 'raw';

  /* nM_full = samples needed for exactly 3 message cycles at current fs */
  const nM_full = Math.round((3 / fm) * fs);
  const needRegen = nM_full > N; /* true when N was capped */

  let am_disp, amN_disp, fm_disp, fmN_disp, pm_disp, pmN_disp;

  if (!needRegen) {
    /* N is large enough — just slice */
    am_disp  = Array.from(s_am.slice(0, nM));
    amN_disp = Array.from(s_amN.slice(0, nM));
    fm_disp  = Array.from(s_fm.slice(0, nM));
    fmN_disp = Array.from(s_fmN.slice(0, nM));
    pm_disp  = Array.from(s_pm.slice(0, nM));
    pmN_disp = Array.from(s_pmN.slice(0, nM));
  } else {
    /* N was capped: regenerate display arrays at reduced fs
       Use 200 pts/message-cycle → enough for envelope shape,
       manageable for browser rendering */
    const fs_d  = Math.min(fs_ideal, 200 * fm);   /* display fs */
    const N_d   = Math.round((3 / fm) * fs_d);     /* 600 pts for 3 cycles */
    const dt_d  = 1 / fs_d;
    am_disp  = new Array(N_d);
    amN_disp = new Array(N_d);
    fm_disp  = new Array(N_d);
    fmN_disp = new Array(N_d);
    pm_disp  = new Array(N_d);
    pmN_disp = new Array(N_d);
    let intg_d = 0;
    for (let i = 0; i < N_d; i++) {
      const mi = Am * Math.cos(PI2 * fm * i * dt_d);
      intg_d  += (mi / Am) * dt_d;
      const ai = Ac * (1 + mu * (mi / Am)) * Math.cos(PI2 * fc * i * dt_d);
      const fi = Ac * Math.cos(PI2 * fc * i * dt_d + PI2 * df * intg_d);
      const pi = Ac * Math.cos(PI2 * fc * i * dt_d + kp * (mi / Am));
      am_disp[i]  = ai;
      amN_disp[i] = ai + sigN * randn();
      fm_disp[i]  = fi;
      fmN_disp[i] = fi + sigN * randn();
      pm_disp[i]  = pi;
      pmN_disp[i] = pi + sigN * randn();
    }
  }

  drawWave('c_am',  am_disp,  '#ff5555', amMode);
  drawWave('c_amn', amN_disp, '#ff8866', amMode);
  drawWave('c_fm',  fm_disp,  '#00ee88', fmpmMode);
  drawWave('c_fmn', fmN_disp, '#55ee99', fmpmMode);
  drawWave('c_pm',  pm_disp,  '#cc77ff', fmpmMode);
  drawWave('c_pmn', pmN_disp, '#bb88ff', fmpmMode);
  drawOverlay(am_disp, fm_disp, pm_disp);
  /* ── Spectrum — dedicated high-resolution arrays ──
     Problem: when fc is high (500kHz+), N is capped so freq resolution
     = fs/N is too coarse to separate sidebands (fc±fm looks like 1 bin).

     Solution: compute spectrum-specific arrays with:
       fs_fft = minimum needed for correct math = 20×fc (same as before)
       N_fft  = chosen so freq_resolution ≤ fm/8  →  N_fft = fs_fft/(fm/8)
       Cap N_fft at 80000 to keep DFT fast (Zoom-DFT is O(N×NPTS))

     This gives sharp, well-separated peaks at any fc from Hz to MHz. */
  const fs_fft   = fs_ideal;                        /* 20×fc */
  const dt_fft   = 1 / fs_fft;
  const N_fft    = Math.min(80000, Math.round(fs_fft / (fm / 8)));  /* res ≤ fm/8 */
  const s_am_fft = new Float32Array(N_fft);
  const s_fm_fft = new Float32Array(N_fft);
  const s_pm_fft = new Float32Array(N_fft);
  let intg_fft = 0;
  for (let i = 0; i < N_fft; i++) {
    const mi_f = Am * Math.cos(PI2 * fm * i * dt_fft);
    intg_fft  += (mi_f / Am) * dt_fft;
    s_am_fft[i] = Ac * (1 + mu * (mi_f / Am)) * Math.cos(PI2 * fc * i * dt_fft);
    s_fm_fft[i] = Ac * Math.cos(PI2 * fc * i * dt_fft + PI2 * df * intg_fft);
    s_pm_fft[i] = Ac * Math.cos(PI2 * fc * i * dt_fft + kp * (mi_f / Am));
  }
  drawFFT('c_fft_am', s_am_fft, fc, fm, fs_fft, '#ffd24d', mu);
  drawFFT('c_fft_fm', s_fm_fft, fc, fm, fs_fft, '#00ee88', betaFM);
  drawFFT('c_fft_pm', s_pm_fft, fc, fm, fs_fft, '#cc77ff', betaPM);

  /* ── Demodulate ── */
  const d_am=demodAM(s_amN, mu, fc, fs);
  const d_fm=demodFM(s_fmN, fc, fs, fm);
  const d_pm=demodPM(s_pmN, fc, kp, fs, fm);

  drawWave('c_demod_am', Array.from(d_am.slice(0,nM)), '#29b8e8', 'raw');
  drawWave('c_demod_fm', Array.from(d_fm.slice(0,nM)), '#00ee88', 'raw');
  drawWave('c_demod_pm', Array.from(d_pm.slice(0,nM)), '#cc77ff', 'raw');

  /* ── SNR ── */
  const absMax = aAbsMax(m.slice(0,nM));
  const mNorm  = Array.from(m.slice(0,nM)).map(v=>v/absMax);
  const snr_am=calcSNR(mNorm, Array.from(d_am.slice(0,nM)));
  const snr_fm=calcSNR(mNorm, Array.from(d_fm.slice(0,nM)));
  const snr_pm=calcSNR(mNorm, Array.from(d_pm.slice(0,nM)));

  drawSNRChart('c_snr', snr_am, snr_fm, snr_pm);
  drawBERChart('c_ber', snr_am, snr_fm, snr_pm, mu, betaFM, betaPM);

  /* ── BER values ── */
  const sa=isFinite(snr_am)?snr_am:20;
  const sf=isFinite(snr_fm)?snr_fm:20;
  const sp2=isFinite(snr_pm)?snr_pm:20;
  const ber_am=BER_AM(sa,mu), ber_fm=BER_FM(sf,betaFM), ber_pm=BER_PM(sp2,betaPM);

  /* ── Update display ── */
  $('r_snr_am').textContent = isFinite(snr_am)?snr_am.toFixed(2):'∞';
  $('r_snr_fm').textContent = isFinite(snr_fm)?snr_fm.toFixed(2):'∞';
  $('r_snr_pm').textContent = isFinite(snr_pm)?snr_pm.toFixed(2):'∞';
  $('r_ber').textContent    = ber_am<1e-10?'≈ 0':ber_am.toExponential(2);
  $('r_ber_note').textContent = `AM·${ber_am.toExponential(1)}  FM·${ber_fm.toExponential(1)}  PM·${ber_pm.toExponential(1)}`;
  $('r_mu').textContent   = mu.toFixed(3);   $('r_bwam').textContent = 'BW: '+fmtHz(bwAM);
  $('r_bfm').textContent  = betaFM.toFixed(3); $('r_bwfm').textContent = 'BW: '+fmtHz(bwFM);
  $('r_bpm').textContent  = betaPM.toFixed(3); $('r_bwpm').textContent = 'BW: '+fmtHz(bwPM);
  $('r_fm').textContent   = fmtHz(fm);
  $('r_am').textContent   = 'Am: '+Am+' V';
  $('r_fc').textContent   = fmtHz(fc);
  $('r_ac').textContent   = 'Ac: '+Ac+' V';
  $('r_sigma').textContent = sigN.toFixed(4)+' V';
  $('r_dur').textContent   = tEff < 1e-3 ? 'T: '+(tEff*1e6).toFixed(2)+' µs'
                           : tEff < 1    ? 'T: '+(tEff*1000).toFixed(2)+' ms'
                           :               'T: '+tEff.toFixed(3)+' s';
  $('overmod').style.display = mu>1?'block':'none';
  st.className='status';
  st.innerHTML=`<span class="live-dot"></span>✅ BW — AM: ${fmtHz(bwAM)}  FM: ${fmtHz(bwFM)}  PM: ${fmtHz(bwPM)}  |  fs: ${fmtHz(fs)}  N: ${N}`;
}

/* Auto-run after layout paint */
window.addEventListener('load', () => requestAnimationFrame(() => runSim()));

/* ── Reset to default values ── */
function resetParams() {
  const defaults = { fm:1000, Am:1, fc:10000, Ac:1, ka:0.5, df:2000, kp:1.5, noise:0.05 };
  /* clear tstop and fs_manual so auto kicks in */
  ['tstop','fs_manual'].forEach(id => { const el=document.getElementById(id); if(el) el.value=''; });
  for (const [id, val] of Object.entries(defaults)) {
    const el = document.getElementById(id);
    if (el) el.value = val;
  }
  runSim();
}
