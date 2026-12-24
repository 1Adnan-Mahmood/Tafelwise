/*
  TafelWise core: every calculation the app shows, with no page code, so it can be tested on its own
  (node tests/test-core.js). Units inside: E in V, i in A/cm2 unless a name says otherwise.

  Standards and rules used (numbers in [ ] match the References list in the app):
  [1] ASTM G102  CR (mm/y) = 3.27e-3 * icorr(uA/cm2) * EW / rho ; MR (g/m2 d) = 8.954e-3 * icorr * EW
  [2] ASTM G59   icorr = B / Rp, B = ba*bc / (2.303 (ba + bc)), Rp = dE/di at i = 0
  [3] ASTM G1    CR (mm/y) = 8.76e4 * W / (A * T * rho)   (W g, A cm2, T h, rho g/cm3)
  [4] McCafferty, Corros. Sci. 47 (2005) 3202: Tafel lines need a linear region of at least one decade of current
  [5] Tait, An Introduction to Electrochemical Corrosion Testing (1994): start fitting about 50 mV from Ecorr,
      fit over about one decade of current
  [6] Stern & Geary, J. Electrochem. Soc. 104 (1957) 56
  [7] Fontana, Corrosion Engineering, 3rd ed. (1986): relative corrosion resistance by mpy
  [9] Flitt & Schweinsberg, Corros. Sci. 47 (2005) 3034: fitting the whole curve when there is no Tafel region
  [10] Metrohm AN-EC-036: solution resistance Ru measured by EIS (high-frequency intercept)
  [11] Gamry .DTA file format (CURVE TABLE: Vf in V, Im in A)
  ASTM G102 section 5.3.2: when one reaction is diffusion controlled, B = b / 2.303
*/
(function (root) {
  "use strict";
  const LN10 = Math.LN10;

  // ---------- materials (EW from ASTM G102 Table 1, density from ASTM G1 / G102) ----------
  const MATERIALS = [
    { id: "steel", name: "Carbon / mild steel (Fe → Fe²⁺)", ew: 27.92, rho: 7.87 },
    { id: "ss304", name: "304 stainless steel (Fe²⁺, Cr³⁺, Ni²⁺)", ew: 25.12, rho: 7.94 },
    { id: "ss316", name: "316 stainless steel (Fe²⁺, Cr³⁺, Ni²⁺, Mo³⁺)", ew: 25.50, rho: 7.98 },
    { id: "cu", name: "Copper (Cu → Cu²⁺)", ew: 31.77, rho: 8.96 },
    { id: "al", name: "Aluminium (Al → Al³⁺)", ew: 8.99, rho: 2.70 },
    { id: "zn", name: "Zinc (Zn → Zn²⁺)", ew: 32.69, rho: 7.13 },
    { id: "custom", name: "Other (enter EW and density)", ew: NaN, rho: NaN },
  ];
  // potential of each reference electrode vs SHE at 25 C (V)
  const REFS = [
    { id: "sce", name: "SCE (saturated calomel)", vsShe: 0.241 },
    { id: "agcl_sat", name: "Ag/AgCl (saturated KCl)", vsShe: 0.197 },
    { id: "agcl_3m", name: "Ag/AgCl (3 M KCl)", vsShe: 0.210 },
    { id: "cse", name: "CSE (Cu/CuSO₄, saturated)", vsShe: 0.316 },
    { id: "she", name: "SHE", vsShe: 0 },
    { id: "asis", name: "As reported (not stated)", vsShe: NaN },
  ];
  // Fontana's relative corrosion resistance [7]
  const FONTANA = [
    { max: 1, label: "Outstanding" }, { max: 5, label: "Excellent" }, { max: 20, label: "Good" },
    { max: 50, label: "Fair" }, { max: 200, label: "Poor" }, { max: Infinity, label: "Unacceptable" },
  ];
  const RULES = { etaMinDefault: 0.050, etaMinAllowed: [0.050, 0.100], minDecades: 1.0, minPoints: 8, r2Good: 0.99, rpWindow: 0.010 };

  // ---------- reading files (CSV/TXT, Gamry .DTA, BioLogic .mpt, Autolab and CH Instruments exports) ----------
  const isNum = (v) => v !== "" && v != null && isFinite(Number(v));
  function splitter(line) {
    const counts = [["\t", (line.match(/\t/g) || []).length], [";", (line.match(/;/g) || []).length], [",", (line.match(/,/g) || []).length]];
    counts.sort((a, b) => b[1] - a[1]);
    return counts[0][1] > 0 ? counts[0][0] : null;
  }
  function parseData(text, name) {
    if (typeof text !== "string" || !text.trim()) throw new Error("The file is empty.");
    const raw = text.replace(/\r/g, "").split("\n");
    let format = "text", header = null, units = null, body = [], sep = null;
    const gi = raw.findIndex((l) => /^\s*CURVE\w*\s*\tTABLE/i.test(l));
    const bio = raw.findIndex((l) => /Nb header lines\s*:\s*(\d+)/i.test(l));
    if (gi >= 0) { // Gamry: CURVE<tab>TABLE<tab>n, then headings, then units, then tab rows starting with a tab [11]
      format = "Gamry .DTA"; sep = "\t";
      header = raw[gi + 1].split("\t").map((c) => c.trim()); units = raw[gi + 2].split("\t").map((c) => c.trim());
      for (let k = gi + 3; k < raw.length; k++) { const l = raw[k]; if (!/^\s*\t?\s*-?\d/.test(l)) break; body.push(l); }
      header = header.map((h, k) => (h && units[k] && units[k] !== "#" ? h + " (" + units[k] + ")" : h));
    } else if (bio >= 0 && /EC-Lab/i.test(raw[0])) { // BioLogic EC-Lab ASCII
      format = "BioLogic .mpt"; sep = "\t";
      const nh = Number(raw[bio].match(/(\d+)/)[1]);
      header = raw[nh - 1].split("\t").map((c) => c.trim()); body = raw.slice(nh).filter((l) => l.trim());
    } else { // any text table: find the first block of at least 5 numeric rows, the header is the line above it
      const lines = raw.filter((l) => l.trim() && !/^\s*[#%]/.test(l));
      for (let k = 0; k + 4 < lines.length; k++) {
        const sp = splitter(lines[k]) || /\s+/;
        const row = (l) => l.trim().split(sp).map((c) => c.trim().replace(/^"|"$/g, ""));
        const ok = [0, 1, 2, 3, 4].every((d) => { const c = row(lines[k + d]); return c.length >= 2 && c.filter((x) => isNum(x.replace(",", "."))).length >= 2; });
        if (ok) { sep = sp; body = lines.slice(k).filter((l) => row(l).filter((x) => isNum(x.replace(",", "."))).length >= 2); const h = k > 0 ? row(lines[k - 1]) : null; header = h && !h.every((x) => isNum(x)) ? h : null; break; }
      }
      if (/autolab|nova|we\(1\)/i.test(text.slice(0, 400))) format = "Autolab export"; else if (/chi\d|ch instruments/i.test(text.slice(0, 400))) format = "CH Instruments export";
    }
    if (body.length < 10) throw new Error("Couldn't find at least 10 rows of numbers. Check that the file has a potential and a current column.");
    const split = (l) => (sep instanceof RegExp ? l.trim().split(sep) : l.split(sep)).map((c) => c.trim().replace(/^"|"$/g, ""));
    let rows = body.map(split);
    if (rows[0][0] === "" && sep === "\t") rows = rows.map((r) => r.slice(1)), header = header && header[0] === "" ? header.slice(1) : header;
    const decComma = sep !== "," && rows.slice(0, 20).some((r) => r.some((c) => /^-?\d+,\d+(e[-+]?\d+)?$/i.test(c)));
    const num = (c) => Number(decComma ? String(c).replace(",", ".") : c);
    const ncol = Math.max(...rows.slice(0, 20).map((r) => r.length));
    if (!header || header.length < ncol) header = Array.from({ length: ncol }, (_, k) => (header && header[k]) || "column " + (k + 1));
    const cols = header.slice(0, ncol).map((h, k) => ({ name: h || "column " + (k + 1), values: rows.map((r) => num(r[k])) }));
    const numericCols = cols.filter((c) => c.values.filter((v) => isFinite(v)).length >= rows.length * 0.9 && new Set(c.values.slice(0, 50)).size > 2);
    if (numericCols.length < 2) throw new Error("The file needs at least two columns of changing numbers (potential and current).");
    return { columns: numericCols, guess: guessColumns(numericCols), format, name: name || "" };
  }
  const parseCSV = parseData;
  function guessColumns(cols) {
    const score = (n, kind) => {
      n = n.toLowerCase();
      if (kind === "E") return /^vf\b/.test(n) || /ewe/.test(n) || /we\(1\)\.potential/.test(n) ? 5 : /^potential|^e\b|^e[\s_(/]|^pot/.test(n) ? 4 : /potential|volt/.test(n) ? 3 : /applied/.test(n) ? 1 : /^v\b/.test(n) ? 2 : 0;
      return /^im\b/.test(n) || /<i>/.test(n) || /we\(1\)\.current/.test(n) ? 5 : /^current|^i\b|^i[\s_(/]/.test(n) ? 4 : /current/.test(n) ? 3 : /^a\b/.test(n) ? 1 : 0;
    };
    const best = (kind, not) => { let b = -1, bs = -1; cols.forEach((c, k) => { const sc = score(c.name, kind); if (k !== not && sc > bs) { bs = sc; b = k; } }); return bs > 0 ? b : -1; };
    let e = best("E", -1), i = best("I", e);
    if (e < 0) e = 0; if (i < 0 || i === e) i = e === 0 ? 1 : 0;
    const eName = cols[e].name, iName = cols[i].name, eMax = Math.max(...cols[e].values.filter(isFinite).map(Math.abs));
    const eUnit = /mv/i.test(eName) || (!/\bv\b|\/v|\(v/i.test(eName) && eMax > 5) ? "mV" : "V";
    const iUnit = /ua|µa|μa/i.test(iName) ? "uA" : /ma\b|\/ma|\(ma/i.test(iName) ? "mA" : /na\b|\/na|\(na/i.test(iName) ? "nA" : "A";
    return { e, i, eUnit, iUnit };
  }
  const E_SCALE = { V: 1, mV: 1e-3 }, I_SCALE = { A: 1, mA: 1e-3, uA: 1e-6, nA: 1e-9 };

  // ---------- preparation ----------
  function prepare(E_raw, I_raw, opt) {
    const area = Number(opt.area);
    if (!(area > 0)) throw new Error("Electrode area must be greater than zero.");
    const es = E_SCALE[opt.eUnit], is = I_SCALE[opt.iUnit];
    if (!es || !is) throw new Error("Unknown unit.");
    const ru = Number(opt.ru) || 0; // ohm, measured by EIS [10]; E_true = E_measured - I * Ru
    const pts = []; let irMax = 0;
    for (let k = 0; k < Math.min(E_raw.length, I_raw.length); k++) {
      const I = I_raw[k] * is, E = E_raw[k] * es - I * ru, i = I / area;
      if (isFinite(E) && isFinite(i)) { pts.push({ E, i }); irMax = Math.max(irMax, Math.abs(I * ru)); }
    }
    if (pts.length < 20) throw new Error("Fewer than 20 usable points after removing blanks.");
    pts.sort((a, b) => a.E - b.E);
    const notes = [];
    // sign convention: anodic current should be positive at the most positive potentials
    const n = pts.length, hiMean = mean(pts.slice(Math.floor(n * 0.8)).map((p) => p.i)), loMean = mean(pts.slice(0, Math.ceil(n * 0.2)).map((p) => p.i));
    if (hiMean < 0 && loMean > 0) { pts.forEach((p) => (p.i = -p.i)); notes.push("The current sign was flipped so that anodic current is positive (ASTM G3 convention)."); }
    const ecorr = findEcorr(pts);
    pts.forEach((p) => { p.eta = p.E - ecorr; p.logi = Math.log10(Math.max(Math.abs(p.i), 1e-15)); });
    const span = pts[n - 1].E - pts[0].E;
    if (pts[n - 1].E - ecorr < 0.1 || ecorr - pts[0].E < 0.1) notes.push("The scan reaches less than 100 mV on one side of Ecorr, so that branch may have no Tafel region.");
    return { pts, ecorr, span, notes, irMax, ru };
  }
  function findEcorr(pts) {
    // potential where the current changes sign (linear interpolation); else the point of smallest |i|
    let best = null;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k];
      if (a.i === 0) return a.E;
      if ((a.i < 0 && b.i > 0) || (a.i > 0 && b.i < 0)) { const E = a.E + (b.E - a.E) * (-a.i / (b.i - a.i)); if (best === null) best = E; }
    }
    if (best !== null) return best;
    let m = pts[0]; for (const p of pts) if (Math.abs(p.i) < Math.abs(m.i)) m = p; return m.E;
  }

  // ---------- regression ----------
  function linfit(x, y) {
    const n = x.length; if (n < 2) return null;
    const mx = mean(x), my = mean(y); let sxx = 0, sxy = 0, syy = 0;
    for (let k = 0; k < n; k++) { const dx = x[k] - mx, dy = y[k] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    if (sxx === 0) return null;
    const slope = sxy / sxx, icpt = my - slope * mx, r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
    const s2 = n > 2 ? Math.max(0, syy - slope * sxy) / (n - 2) : 0; // residual variance
    return { slope, icpt, r2, n, s2, varB: s2 / sxx, varA: s2 * (1 / n + (mx * mx) / sxx), cov: (-mx * s2) / sxx };
  }
  function mean(a) { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : NaN; }

  // fit one Tafel branch over |eta| in [lo, hi] (V); E = a + b log|i|
  function fitBranch(prep, side, lo, hi) {
    const sel = prep.pts.filter((p) => (side === "a" ? p.eta >= lo && p.eta <= hi && p.i > 0 : -p.eta >= lo && -p.eta <= hi && p.i < 0));
    if (sel.length < RULES.minPoints) return { ok: false, side, lo, hi, n: sel.length, why: "fewer than " + RULES.minPoints + " points in the window" };
    const f = linfit(sel.map((p) => p.logi), sel.map((p) => p.E));
    if (!f) return { ok: false, side, lo, hi, n: sel.length, why: "no spread in current" };
    const lmin = Math.min(...sel.map((p) => p.logi)), lmax = Math.max(...sel.map((p) => p.logi));
    const beta = side === "a" ? f.slope : -f.slope; // V/decade, positive when the branch is physical
    return { ok: beta > 0, side, lo, hi, n: sel.length, a: f.icpt, b: f.slope, beta, r2: f.r2, varA: f.varA, varB: f.varB, cov: f.cov, seBeta: Math.sqrt(f.varB), decades: lmax - lmin, logiMin: lmin, logiMax: lmax, why: beta > 0 ? "" : "slope has the wrong sign" };
  }
  // icorr and E at the intersection of the two lines, plus each line taken to the measured Ecorr
  function intersect(fa, fc, ecorr) {
    const logi = (fc.a - fa.a) / (fa.b - fc.b), E = fa.a + fa.b * logi;
    return { icorr: Math.pow(10, logi), eInt: E, icorrA: Math.pow(10, (ecorr - fa.a) / fa.b), icorrC: Math.pow(10, (ecorr - fc.a) / fc.b) };
  }
  // 95 % interval of log10 icorr from the regression errors (delta method; the two lines are independent fits)
  function tq(df) { const z = 1.959964; return df > 0 ? z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df) : z; }
  function lineVar(f, x) { return f.varA + 2 * x * f.cov + x * x * f.varB; }
  function icorrCI(fa, fc, ecorr, method) {
    let x, v, df;
    if (method === "anodic") { x = (ecorr - fa.a) / fa.b; v = lineVar(fa, x) / (fa.b * fa.b); df = fa.n - 2; }
    else if (method === "cathodic") { x = (ecorr - fc.a) / fc.b; v = lineVar(fc, x) / (fc.b * fc.b); df = fc.n - 2; }
    else { const D = fa.b - fc.b; x = (fc.a - fa.a) / D; v = (lineVar(fa, x) + lineVar(fc, x)) / (D * D); df = Math.min(fa.n, fc.n) - 2; }
    const h = tq(df) * Math.sqrt(Math.max(v, 0));
    return { lo: Math.pow(10, x - h), hi: Math.pow(10, x + h), se10: Math.sqrt(Math.max(v, 0)) };
  }

  // a full Tafel analysis for chosen windows (V)
  // method: "both" (intersection), "anodic" or "cathodic" (one line taken to the measured Ecorr)
  function tafel(prep, win, method) {
    method = method || "both";
    const fa = fitBranch(prep, "a", win.aLo, win.aHi), fc = fitBranch(prep, "c", win.cLo, win.cHi);
    const need = method === "anodic" ? [fa] : method === "cathodic" ? [fc] : [fa, fc];
    if (need.some((f) => !f.ok)) return { ok: false, fa, fc, method };
    const etaMin = win.etaMin != null ? win.etaMin : RULES.etaMinDefault;
    if (method === "both") {
      const x = intersect(fa, fc, prep.ecorr);
      return { ok: true, method, fa, fc, ...x, ci: icorrCI(fa, fc, prep.ecorr, "both"), checks: checkFit(prep, fa, fc, x, etaMin) };
    }
    const f = method === "anodic" ? fa : fc, icorr = Math.pow(10, (prep.ecorr - f.a) / f.b);
    return { ok: true, method, fa, fc, icorr, eInt: prep.ecorr, icorrA: fa.ok ? Math.pow(10, (prep.ecorr - fa.a) / fa.b) : NaN, icorrC: fc.ok ? Math.pow(10, (prep.ecorr - fc.a) / fc.b) : NaN,
      ci: icorrCI(fa, fc, prep.ecorr, method), checks: checkOne(prep, f, etaMin) };
  }
  function checkOne(prep, f, etaMin) {
    const c = [], add = (pass, level, text, ref) => c.push({ pass, level: pass ? "ok" : level, text, ref });
    const nm = f.side === "a" ? "anodic" : "cathodic";
    add(f.lo >= etaMin - 1e-9, "bad", `The ${nm} window starts at least ${Math.round(etaMin * 1000)} mV from Ecorr (${ms(f.lo)})`, "[4][5]");
    add(f.decades >= RULES.minDecades, "bad", `The ${nm} line spans at least one decade of current (${f.decades.toFixed(2)} decades)`, "[4][5]");
    add(f.r2 >= RULES.r2Good, "warn", `The ${nm} line is straight: R² ≥ ${RULES.r2Good} (${f.r2.toFixed(4)})`, "guide");
    add(f.beta >= 0.03 && f.beta <= 0.3, "warn", `The ${nm} slope is in the usual 30 to 300 mV/decade range (${mv(f.beta)})`, "[4]");
    c.push({ pass: true, level: "ok", text: `One line only: i_corr is this line taken to the measured Ecorr. Use this when the other branch is diffusion-limited or passive`, ref: "[1][4]" });
    return c;
  }
  // quality checks, each tied to its source
  function checkFit(prep, fa, fc, x, etaMin) {
    const c = [];
    const add = (pass, level, text, ref) => c.push({ pass, level: pass ? "ok" : level, text, ref });
    add(fa.lo >= etaMin - 1e-9 && fc.lo >= etaMin - 1e-9, "bad", `Both windows start at least ${Math.round(etaMin * 1000)} mV from Ecorr (anodic ${ms(fa.lo)}, cathodic ${ms(fc.lo)})`, "[4][5]");
    add(fa.decades >= RULES.minDecades && fc.decades >= RULES.minDecades, "bad", `Each line spans at least one decade of current (anodic ${fa.decades.toFixed(2)}, cathodic ${fc.decades.toFixed(2)} decades)`, "[4][5]");
    add(fa.r2 >= RULES.r2Good && fc.r2 >= RULES.r2Good, "warn", `Both lines are straight: R² ≥ ${RULES.r2Good} (anodic ${fa.r2.toFixed(4)}, cathodic ${fc.r2.toFixed(4)})`, "guide");
    const back = backReactionError(fa.beta, fc.beta, Math.min(fa.lo, fc.lo));
    add(back < 0.10, "warn", `The reverse reaction adds less than 10% at the start of the windows (estimated ${(back * 100).toFixed(1)}%)`, "[4][6]");
    const inRange = (b) => b >= 0.03 && b <= 0.3;
    add(inRange(fa.beta) && inRange(fc.beta), "warn", `Tafel slopes are in the usual 30 to 300 mV/decade range (βa ${mv(fa.beta)}, βc ${mv(fc.beta)})`, "[4]");
    add(Math.abs(x.eInt - prep.ecorr) <= 0.02, "warn", `The lines cross within 20 mV of the measured Ecorr (difference ${ms(Math.abs(x.eInt - prep.ecorr))})`, "[4]");
    return c;
  }
  // share of the measured current that comes from the opposite reaction at overpotential eta (Butler-Volmer)
  function backReactionError(ba, bc, eta) { return Math.pow(10, -eta * (1 / ba + 1 / bc)); }

  // ---------- automatic fitting and the spread of icorr ----------
  function candidates(prep, side, etaMin, opt) {
    opt = opt || {};
    const maxEta = side === "a" ? prep.pts[prep.pts.length - 1].eta : -prep.pts[0].eta;
    const out = [], step = 0.005, startMax = Math.min(etaMin + 0.05, maxEta);
    for (let lo = etaMin; lo <= startMax + 1e-9; lo += step)
      for (let hi = lo + 0.04; hi <= Math.min(maxEta, opt.hiMax || 0.3) + 1e-9; hi += step) {
        const f = fitBranch(prep, side, lo, hi);
        if (f.ok && f.decades >= RULES.minDecades) out.push(f);
      }
    return out;
  }
  function autoFit(prep, etaMin) {
    etaMin = etaMin == null ? RULES.etaMinDefault : etaMin;
    const pick = (list) => {
      if (!list.length) return null;
      const good = list.filter((f) => f.r2 >= RULES.r2Good);
      const pool = good.length ? good : list;
      // straightest line, then the one starting nearest the rule, then the longest
      return pool.slice().sort((p, q) => q.r2 - p.r2 || p.lo - q.lo || q.decades - p.decades)[0];
    };
    const A = candidates(prep, "a", etaMin), C = candidates(prep, "c", etaMin);
    const fa = pick(A), fc = pick(C);
    if (!fa || !fc) return { ok: false, why: !fa ? "anodic" : "cathodic", nA: A.length, nC: C.length };
    return { ok: true, win: { aLo: fa.lo, aHi: fa.hi, cLo: fc.lo, cHi: fc.hi, etaMin }, A, C };
  }
  // icorr from every acceptable pair of windows (one decade or more, R2 >= 0.99)
  function spread(prep, etaMin, A, C) {
    A = (A || candidates(prep, "a", etaMin)).filter((f) => f.r2 >= RULES.r2Good);
    C = (C || candidates(prep, "c", etaMin)).filter((f) => f.r2 >= RULES.r2Good);
    const thin = (l) => (l.length > 40 ? l.filter((_, k) => k % Math.ceil(l.length / 40) === 0) : l);
    const vals = [];
    for (const fa of thin(A)) for (const fc of thin(C)) vals.push(intersect(fa, fc, prep.ecorr).icorr);
    if (!vals.length) return null;
    vals.sort((p, q) => p - q);
    const q = (f) => vals[Math.min(vals.length - 1, Math.floor(f * (vals.length - 1)))];
    return { n: vals.length, min: vals[0], max: vals[vals.length - 1], median: q(0.5), p10: q(0.1), p90: q(0.9) };
  }

  // ---------- Stern-Geary / polarization resistance [2][6] ----------
  // B from both slopes; when one reaction is diffusion controlled, B = b / 2.303 (ASTM G102 5.3.2): pass that slope and Infinity
  function sternGeary(prep, ba, bc, win) {
    win = win || RULES.rpWindow;
    const sel = prep.pts.filter((p) => Math.abs(p.eta) <= win);
    if (sel.length < 5) return { ok: false, why: `fewer than 5 points within ±${Math.round(win * 1000)} mV of Ecorr` };
    const f = linfit(sel.map((p) => p.i), sel.map((p) => p.E)); // E vs i: slope = Rp (ohm cm2)
    if (!f || f.slope <= 0) return { ok: false, why: "no positive slope near Ecorr" };
    const B = !isFinite(bc) ? ba / LN10 : !isFinite(ba) ? bc / LN10 : (ba * bc) / (LN10 * (ba + bc));
    return { ok: true, rp: f.slope, B, icorr: B / f.slope, r2: f.r2, n: sel.length, win, fit: f };
  }

  // ---------- full-curve fit (Butler-Volmer with an optional cathodic limiting current) [9] ----------
  // i = icorr [10^(eta/ba) - c], c = 10^(-eta/bc) / (1 + icorr 10^(-eta/bc) / iL)
  function bvModel(p, E, useIL) {
    const eta = E - p[0], ic0 = Math.pow(10, p[1]), ba = Math.exp(p[2]), bc = Math.exp(p[3]);
    let c = Math.pow(10, -eta / bc); if (useIL) c = c / (1 + (ic0 * c) / Math.pow(10, p[4]));
    return ic0 * (Math.pow(10, eta / ba) - c);
  }
  function solve(A, b) { // Gaussian elimination with pivoting
    const n = b.length, M = A.map((r, k) => r.concat([b[k]]));
    for (let c = 0; c < n; c++) { let m = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[m][c])) m = r; [M[c], M[m]] = [M[m], M[c]]; if (Math.abs(M[c][c]) < 1e-300) return null;
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
    return M.map((r, k) => r[n] / r[k]);
  }
  function invert(A) { const n = A.length, out = []; for (let k = 0; k < n; k++) { const e = Array(n).fill(0); e[k] = 1; const col = solve(A, e); if (!col) return null; out.push(col); } return A.map((_, r) => out.map((c) => c[r])); }
  function fitFull(prep, opt) {
    opt = Object.assign({ range: 0.25, useIL: true }, opt || {});
    const sel = prep.pts.filter((p) => Math.abs(p.eta) <= opt.range);
    if (sel.length < 15) return { ok: false, why: "fewer than 15 points within ±" + Math.round(opt.range * 1000) + " mV" };
    const g = opt.init || {};
    const near30 = sel.filter((q) => Math.abs(q.eta) > 0.02 && Math.abs(q.eta) < 0.04).map((q) => Math.abs(q.i)).sort((x, y) => x - y);
    const ic0 = g.icorr || (near30.length ? near30[Math.floor(near30.length / 2)] / 2.3 : 1e-6), ba0 = g.ba || 0.06, bc0 = g.bc || 0.12;
    const cmax = Math.max(...sel.filter((p) => p.i < 0).map((p) => -p.i), ic0 * 10);
    let p = [prep.ecorr, Math.log10(ic0), Math.log(ba0), Math.log(bc0)]; if (opt.useIL) p.push(Math.log10(cmax * 3));
    const s = ic0, X = sel.map((q) => q.E), Y = sel.map((q) => Math.asinh(q.i / s)); // asinh: like log at large |i|, linear near Ecorr
    const res = (pp) => X.map((E, k) => Y[k] - Math.asinh(bvModel(pp, E, opt.useIL) / s));
    const sse = (r) => r.reduce((a, v) => a + v * v, 0);
    let r = res(p), f = sse(r), lam = 1e-2;
    for (let it = 0; it < 300; it++) {
      const J = p.map((_, j) => { const h = j === 0 ? 1e-5 : 1e-4, a = p.slice(), b = p.slice(); a[j] += h; b[j] -= h; const ra = res(a), rb = res(b); return ra.map((v, k) => (rb[k] - v) / (2 * h)); }); // model derivative (r = y - model)
      const n = p.length, JtJ = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => J[a].reduce((t, v, k) => t + v * J[b][k], 0))), Jtr = J.map((col) => col.reduce((t, v, k) => t + v * r[k], 0));
      let improved = false;
      for (let tries = 0; tries < 10; tries++) {
        const A = JtJ.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lam) : v))), d = solve(A, Jtr);
        if (!d) { lam *= 10; continue; }
        const pn = p.map((v, k) => v + d[k]); if (opt.useIL) pn[4] = Math.max(pn[4], pn[1]);
        const rn = res(pn), fn = sse(rn);
        if (isFinite(fn) && fn < f) { const rel = (f - fn) / f; p = pn; r = rn; f = fn; lam = Math.max(lam / 3, 1e-7); improved = true; if (rel < 1e-10) it = 1e9; break; }
        lam *= 4;
      }
      if (!improved) break;
    }
    const n = p.length, dof = Math.max(1, X.length - n), s2 = f / dof;
    const J = p.map((_, j) => { const h = j === 0 ? 1e-5 : 1e-4, a = p.slice(), b = p.slice(); a[j] += h; b[j] -= h; const ra = res(a), rb = res(b); return ra.map((v, k) => (rb[k] - v) / (2 * h)); });
    const cov = invert(Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => J[a].reduce((t, v, k) => t + v * J[b][k], 0))));
    const se = cov ? cov.map((row, k) => Math.sqrt(Math.max(0, row[k] * s2))) : p.map(() => NaN);
    const ba = Math.exp(p[2]), bc = Math.exp(p[3]), icorr = Math.pow(10, p[1]), h = tq(dof) * se[1];
    // goodness: R2 of log|i| for points away from Ecorr
    const far = sel.filter((q) => Math.abs(q.eta) > 0.02), lm = far.map((q) => q.logi), lp = far.map((q) => Math.log10(Math.max(Math.abs(bvModel(p, q.E, opt.useIL)), 1e-15))), mu = mean(lm);
    const r2 = 1 - lm.reduce((t, v, k) => t + (v - lp[k]) ** 2, 0) / lm.reduce((t, v) => t + (v - mu) ** 2, 0);
    const ok = isFinite(icorr) && ba > 0.005 && ba < 2 && bc > 0.005 && bc < 2 && r2 > 0.9;
    return { ok, why: ok ? "" : "the model does not describe this curve well (R² of log|i| = " + r2.toFixed(3) + ")", ecorr: p[0], icorr, ba, bc, iL: opt.useIL ? Math.pow(10, p[4]) : null,
      seBa: ba * se[2], seBc: bc * se[3], ci: { lo: Math.pow(10, p[1] - h), hi: Math.pow(10, p[1] + h) }, r2, n: sel.length, range: opt.range, useIL: opt.useIL, p, model: (E) => bvModel(p, E, opt.useIL) };
  }

  // ---------- rates and decisions ----------
  const uA = (i) => i * 1e6; // A/cm2 -> uA/cm2
  function rateG102(icorr, ew, rho) { const mmy = 3.27e-3 * uA(icorr) * ew / rho; return { mmy, mpy: mmy / 0.0254, mr: 8.954e-3 * uA(icorr) * ew }; }
  function rateG1(m0, m1, area, hours, rho) {
    const W = m0 - m1;
    if (!(area > 0) || !(hours > 0) || !(rho > 0)) throw new Error("Area, time and density must be greater than zero.");
    if (!(W >= 0)) throw new Error("Final mass is larger than initial mass.");
    const mmy = (8.76e4 * W) / (area * hours * rho); return { W, mmy, mpy: mmy / 0.0254 };
  }
  // Replicate coupons (gravimetric). Each coupon: { id, m0, m1, area, hours }. blankLoss = mass lost by an
  // uncorroded control coupon put through the same cleaning (ASTM G1 7.1.2), subtracted from every coupon.
  const T975 = [NaN, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086];
  const t975 = (df) => (df >= 1 && df <= 20 ? T975[df] : tq(df));
  function weightLossReplicates(coupons, rho, blankLoss) {
    const bl = isFinite(blankLoss) && blankLoss > 0 ? blankLoss : 0;
    const rows = coupons.map((c) => {
      const W = c.m0 - c.m1 - bl;
      if (!(c.area > 0) || !(c.hours > 0) || !(rho > 0)) return { ...c, ok: false, why: "area, time and density must be above zero" };
      if (!(c.m0 - c.m1 >= 0)) return { ...c, ok: false, why: "mass after is larger than mass before" };
      if (!(W >= 0)) return { ...c, ok: false, why: "cleaning correction is larger than the mass loss" };
      const mmy = (8.76e4 * W) / (c.area * c.hours * rho);
      return { ...c, ok: true, W, mmy, mpy: mmy / 0.0254, mdd: (2.40e6 * W) / (c.area * c.hours) };
    });
    const good = rows.filter((r) => r.ok), n = good.length;
    if (!n) return { rows, n: 0 };
    const v = good.map((r) => r.mmy), mean = v.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : NaN;
    const half = n > 1 ? t975(n - 1) * sd / Math.sqrt(n) : NaN;
    // a coupon is flagged when it sits more than 25 % (working guide) from the mean of the others
    good.forEach((r) => { if (n >= 3) { const others = (mean * n - r.mmy) / (n - 1); r.dev = Math.abs(r.mmy - others) / others * 100; r.flag = r.dev > 25; } });
    return { rows, n, mean, sd, cv: n > 1 ? sd / mean * 100 : NaN, ci: { lo: mean - half, hi: mean + half }, min: Math.min(...v), max: Math.max(...v), mpy: mean / 0.0254, blank: bl };
  }
  // ASTM G1 7.1.2.1: clean a corroded coupon in repeated cycles and weigh after each. Once the products are
  // gone, each further cycle removes only base metal at a steady rate (line BC). Extrapolating that line back
  // to zero cycles gives the coupon mass with products removed but no base metal lost.
  function cleaningCycles(m0, masses, fromCycle) {
    const pts = masses.map((m, k) => ({ c: k + 1, m })).filter((p) => isFinite(p.m));
    if (pts.length < 3) return { ok: false, why: "enter at least three cleaning cycles" };
    const k0 = Math.max(1, Math.min(fromCycle || pts.length - 1, pts.length - 1));
    const line = pts.filter((p) => p.c >= k0);
    if (line.length < 2) return { ok: false, why: "the base-metal line needs at least two cycles" };
    const f = linfit(line.map((p) => p.c), line.map((p) => p.m));
    const mZero = f.icpt;   // intercept at zero cycles
    return { ok: true, pts, line, slope: f.slope, mZero, lossCorr: m0 - mZero, perCycle: -f.slope, from: k0 };
  }
  function fontana(mpy) { return FONTANA.find((f) => mpy < f.max).label; }
  function serviceLife(allowanceMm, mmy) { return mmy > 0 ? allowanceMm / mmy : Infinity; }
  function inhibitorEfficiency(iBlank, iInh) { return ((iBlank - iInh) / iBlank) * 100; }
  function pctDiff(a, b) { return (Math.abs(a - b) / ((a + b) / 2)) * 100; }

  // ---------- a synthetic demo curve (clearly not lab data) ----------
  function syntheticCurve(o) {
    o = Object.assign({ ecorr: -0.65, icorr: 15e-6, ba: 0.065, bc: 0.12, area: 1, from: -0.25, to: 0.25, step: 0.001, noise: 0.02, iL: 3e-3, seed: 7 }, o || {});
    let s = o.seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5);
    const rows = [];
    for (let eta = o.from; eta <= o.to + 1e-9; eta += o.step) {
      const ia = o.icorr * Math.pow(10, eta / o.ba);
      let ic = o.icorr * Math.pow(10, -eta / o.bc);
      ic = ic / (1 + ic / o.iL); // oxygen diffusion limit far down the cathodic branch
      const i = (ia - ic) * (1 + o.noise * rnd());
      rows.push([(o.ecorr + eta).toFixed(4), (i * o.area).toExponential(5)]);
    }
    return "E_V,I_A\n" + rows.map((r) => r.join(",")).join("\n") + "\n";
  }

  // ---------- published example: mild steel in 1 M HCl, blank and 0.20 mM inhibitor ----------
  // Tafel parameters from PMC9062505, Table 3. The curve is rebuilt from them with the
  // Butler-Volmer equation (no noise, no limiting current: H2 evolution in acid), so a correct
  // analysis must return the paper's own numbers.
  const PUBLISHED = {
    source: "Mild steel in 1 M HCl, Table 3 of PMC9062505 (pmc.ncbi.nlm.nih.gov/articles/PMC9062505/table/tab3)",
    blank: { label: "Mild steel, 1 M HCl (blank)", ecorr: -0.491, icorr: 163.1e-6, ba: 0.083, bc: 0.1635 },
    inhibited: { label: "+ 0.20 mM inhibitor", ecorr: -0.515, icorr: 5.6e-6, ba: 0.0867, bc: 0.1676 },
  };
  function publishedCurve(which) {
    const q = PUBLISHED[which];
    return `# Rebuilt from published Tafel parameters (not raw data): ${PUBLISHED.source}\n# Ecorr ${q.ecorr} V, icorr ${q.icorr} A/cm2, ba ${q.ba} V/dec, bc ${q.bc} V/dec, area 1 cm2\n` +
      syntheticCurve({ ecorr: q.ecorr, icorr: q.icorr, ba: q.ba, bc: q.bc, noise: 0, iL: Infinity, from: -0.25, to: 0.25, step: 0.001 });
  }

  const ms = (v) => Math.round(v * 1000) + " mV", mv = (v) => Math.round(v * 1000) + " mV/dec";
  const api = { cleaningCycles, weightLossReplicates, PUBLISHED, publishedCurve, MATERIALS, REFS, FONTANA, RULES, parseData, parseCSV, guessColumns, icorrCI, fitFull, bvModel, tq, prepare, findEcorr, linfit, fitBranch, intersect, tafel, checkFit, backReactionError,
    candidates, autoFit, spread, sternGeary, rateG102, rateG1, fontana, serviceLife, inhibitorEfficiency, pctDiff, syntheticCurve, E_SCALE, I_SCALE };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.TafelCore = api;
})(typeof window !== "undefined" ? window : globalThis);
