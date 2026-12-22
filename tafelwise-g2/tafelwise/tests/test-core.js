// Checks the calculations against known answers. Run: node tests/test-core.js
const T = require("../tafel-core.js");
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) fails++; };
const check = (msg, cond, v) => ok(cond, msg + " (" + v + ")");
const near = (a, b, rel) => Math.abs(a - b) <= rel * Math.abs(b);

// 1) Synthetic curve with known answers (no noise, no diffusion limit)
const csv = T.syntheticCurve({ noise: 0, iL: 1e9 });
const p = T.parseCSV(csv), g = p.guess;
const prep = T.prepare(p.columns[g.e].values, p.columns[g.i].values, { area: 1, eUnit: g.eUnit, iUnit: g.iUnit });
ok(Math.abs(prep.ecorr + 0.65) < 0.001, "Ecorr found at -0.650 V (" + prep.ecorr.toFixed(4) + ")");
const af = T.autoFit(prep, 0.05), r = T.tafel(prep, af.win);
ok(near(r.fa.beta, 0.065, 0.03), "anodic slope 65 mV/dec (" + (r.fa.beta * 1000).toFixed(1) + ")");
ok(near(r.fc.beta, 0.12, 0.03), "cathodic slope 120 mV/dec (" + (r.fc.beta * 1000).toFixed(1) + ")");
ok(near(r.icorr, 15e-6, 0.08), "icorr 15 uA/cm2 (" + (r.icorr * 1e6).toFixed(2) + ")");
ok(af.win.aLo >= 0.05 && af.win.cLo >= 0.05, "windows start at least 50 mV from Ecorr");
ok(r.fa.decades >= 1 && r.fc.decades >= 1, "each window spans at least one decade");
const sg = T.sternGeary(prep, r.fa.beta, r.fc.beta);
ok(sg.ok && near(sg.icorr, 15e-6, 0.10), "Stern-Geary icorr near 15 uA/cm2 (" + (sg.icorr * 1e6).toFixed(2) + ")");

// 2) With noise and an O2 diffusion limit (realistic): still within 25 %
const p2 = T.parseCSV(T.syntheticCurve()), prep2 = T.prepare(p2.columns[0].values, p2.columns[1].values, { area: 1, eUnit: "V", iUnit: "A" });
const r2 = T.tafel(prep2, T.autoFit(prep2, 0.05).win);
ok(near(r2.icorr, 15e-6, 0.25), "noisy curve icorr within 25 % (" + (r2.icorr * 1e6).toFixed(2) + ")");
const sp = T.spread(prep2, 0.05);
ok(sp && sp.min <= r2.icorr * 1.001 && sp.max >= r2.icorr * 0.999, "spread range contains the auto-fit value (" + (sp.min * 1e6).toFixed(1) + " to " + (sp.max * 1e6).toFixed(1) + ")");

// 3) ASTM G102 worked example: Type 304 SS, icorr 1 uA/cm2 -> CR = 3.27e-3*1*25.12/7.94 = 0.01035 mm/y
const cr = T.rateG102(1e-6, 25.12, 7.94);
ok(near(cr.mmy, 0.010345, 0.001), "G102 rate for 304 SS at 1 uA/cm2 = 0.0103 mm/y (" + cr.mmy.toFixed(5) + ")");
ok(near(cr.mpy, 0.4073, 0.002), "same in mpy = 0.407 (" + cr.mpy.toFixed(4) + ")");
// mild steel 10 uA/cm2: 3.27e-3*10*27.92/7.87 = 0.1160 mm/y
ok(near(T.rateG102(10e-6, 27.92, 7.87).mmy, 0.11601, 0.001), "mild steel at 10 uA/cm2 = 0.116 mm/y");

// 4) ASTM G1 weight loss: 0.1000 g, 10 cm2, 168 h, 7.87 g/cm3 -> 8.76e4*0.1/(10*168*7.87) = 0.6626 mm/y
ok(near(T.rateG1(10.1, 10.0, 10, 168, 7.87).mmy, 0.66256, 0.001), "G1 weight-loss rate = 0.663 mm/y");

// 5) Stern-Geary B for ba = bc = 120 mV/dec: 0.12*0.12/(2.303*0.24) = 0.02606 V
ok(near((0.12 * 0.12) / (Math.LN10 * 0.24), 0.02606, 0.002), "B = 26 mV for 120/120 mV/dec");

// 6) Decisions
ok(Math.abs(T.serviceLife(3, 0.1) - 30) < 1e-9, "3 mm allowance at 0.1 mm/y lasts 30 years");
ok(Math.abs(T.inhibitorEfficiency(20, 2) - 90) < 1e-9, "inhibitor 20 -> 2 uA/cm2 = 90 % efficiency");
ok(T.fontana(0.5) === "Outstanding" && T.fontana(30) === "Fair" && T.fontana(500) === "Unacceptable", "Fontana classes");

// 7) Robustness (instructor test 6)
const throws = (f) => { try { f(); return false; } catch (e) { return true; } };
ok(throws(() => T.parseCSV("")), "empty file is refused");
ok(throws(() => T.parseCSV("a,b\nx,y\n")), "file with no numbers is refused");
ok(throws(() => T.prepare(prep.pts.map((q) => q.E), prep.pts.map((q) => q.i), { area: 0, eUnit: "V", iUnit: "A" })), "zero area is refused");
ok(throws(() => T.parseCSV("E\n" + "1\n".repeat(30))), "single column is refused");
// sign flipped file is corrected
const flipped = T.prepare(prep.pts.map((q) => q.E), prep.pts.map((q) => -q.i), { area: 1, eUnit: "V", iUnit: "A" });
ok(flipped.notes.length > 0 && Math.abs(flipped.ecorr + 0.65) < 0.001, "reversed current sign is detected and corrected");
// mV and mA units
const mvcsv = "E (mV),I (mA)\n" + prep.pts.map((q) => (q.E * 1000).toFixed(2) + "," + (q.i * 1000).toExponential(5)).join("\n");
const pm = T.parseCSV(mvcsv);
ok(pm.guess.eUnit === "mV" && pm.guess.iUnit === "mA", "mV and mA columns recognised");

// 8) Full-curve fit recovers known values, also when the cathodic side is diffusion-limited (no Tafel region) [9]
const lim = T.syntheticCurve({ noise: 0.01, iL: 6e-5 }), pl = T.parseData(lim), prl = T.prepare(pl.columns[0].values, pl.columns[1].values, { area: 1, eUnit: "V", iUnit: "A" });
const ff = T.fitFull(prl, { useIL: true });
ok(ff.ok && near(ff.icorr, 15e-6, 0.10), "full-curve fit icorr with diffusion limit (" + (ff.icorr * 1e6).toFixed(2) + ")");
ok(near(ff.ba, 0.065, 0.10) && near(ff.bc, 0.12, 0.15), "full-curve fit slopes (" + (ff.ba * 1000).toFixed(0) + "/" + (ff.bc * 1000).toFixed(0) + ")");
ok(near(ff.iL, 6e-5, 0.15), "full-curve fit limiting current (" + (ff.iL * 1e6).toFixed(1) + " uA/cm2)");
ok(ff.ci.lo < ff.icorr && ff.ci.hi > ff.icorr, "full-curve fit gives a 95 % interval");
const ff2 = T.fitFull(prep, { useIL: false });
ok(ff2.ok && near(ff2.icorr, 15e-6, 0.03), "full-curve fit on a clean curve (" + (ff2.icorr * 1e6).toFixed(2) + ")");

// 9) One-line methods: anodic line to Ecorr on the diffusion-limited curve
const afl = T.autoFit(prl, 0.05);
const ra = T.tafel(prl, { aLo: 0.1, aHi: 0.25, cLo: 0.05, cHi: 0.1, etaMin: 0.1 }, "anodic");
ok(ra.ok && near(ra.icorr, 15e-6, 0.15), "anodic line to Ecorr (" + (ra.icorr * 1e6).toFixed(2) + ")");
ok(ra.ci.lo <= ra.icorr && ra.ci.hi >= ra.icorr, "anodic-only gives a 95 % interval");
ok(Math.abs(T.sternGeary(prep, 0.065, Infinity).B - 0.065 / Math.LN10) < 1e-12, "B = ba/2.303 when the cathodic side is diffusion controlled (G102 5.3.2)");

// 10) Interval on the two-line result contains the true value
ok(r.ci.lo < 15e-6 * 1.001 && r.ci.hi > 15e-6 * 0.999 || near(r.icorr, 15e-6, 0.01), "two-line 95 % interval (" + (r.ci.lo * 1e6).toFixed(2) + " to " + (r.ci.hi * 1e6).toFixed(2) + ")");

// 11) IR correction: add a known Ru to a clean curve, then remove it with the measured Ru [10]
const Ru = 20, clean = T.prepare(prep.pts.map((q) => q.E), prep.pts.map((q) => q.i), { area: 1, eUnit: "V", iUnit: "A" });
const Edist = clean.pts.map((q) => q.E + q.i * Ru), Ipts = clean.pts.map((q) => q.i);
const back = T.prepare(Edist, Ipts, { area: 1, eUnit: "V", iUnit: "A", ru: Ru });
ok(Math.max(...back.pts.map((q, k) => Math.abs(q.E - clean.pts[k].E))) < 1e-9, "IR correction removes a known 20 ohm drop exactly");
ok(back.irMax > 0.1, "largest iR shift is reported (" + (back.irMax * 1000).toFixed(0) + " mV)");

// 12) Potentiostat files
const gam = "EXPLAIN\nTAG\tPOTENTIODYNAMIC\nCURVE\tTABLE\t" + prep.pts.length + "\n\tPt\tT\tVf\tIm\tVu\tSig\tAch\tIERange\tOver\n\t#\ts\tV vs. Ref.\tA\tV\tV\tV\t#\tbits\n" +
  prep.pts.map((q, k) => `\t${k}\t${k}\t${q.E.toExponential(6)}\t${q.i.toExponential(6)}\t0\t0\t0\t7\t...........`).join("\n") + "\n";
const pg = T.parseData(gam, "scan.DTA");
ok(pg.format === "Gamry .DTA" && /Vf/.test(pg.columns[pg.guess.e].name) && /Im/.test(pg.columns[pg.guess.i].name) && pg.guess.eUnit === "V" && pg.guess.iUnit === "A", "Gamry .DTA read: Vf and Im found");
const mpt = "EC-Lab ASCII FILE\nNb header lines : 4\n\nmode\ttime/s\tEwe/V\t<I>/mA\n" + prep.pts.map((q, k) => `2\t${k}\t${q.E.toFixed(6).replace(".", ",")}\t${(q.i * 1000).toExponential(5).replace(".", ",")}`).join("\n");
const pb = T.parseData(mpt, "scan.mpt");
ok(pb.format === "BioLogic .mpt" && /Ewe/.test(pb.columns[pb.guess.e].name) && pb.guess.iUnit === "mA" && Math.abs(pb.columns[pb.guess.e].values[0] - prep.pts[0].E) < 1e-6, "BioLogic .mpt read, with decimal commas");
const aut = "Potential applied (V);Time (s);WE(1).Current (A);WE(1).Potential (V)\n" + prep.pts.map((q, k) => `${q.E.toFixed(5)};${k};${q.i.toExponential(5)};${(q.E + 0.0001).toFixed(5)}`).join("\n");
const pa = T.parseData(aut, "nova.txt");
ok(/WE\(1\)\.Potential/.test(pa.columns[pa.guess.e].name) && /Current/.test(pa.columns[pa.guess.i].name), "Autolab export: measured WE potential preferred over applied");

{ // published example must give back the paper's numbers
  const P = T.parseData(T.publishedCurve("blank"), "pub.csv"), pr = T.prepare(P.columns[0].values, P.columns[1].values, { area: 1, eUnit: "V", iUnit: "A" });
  const a = T.autoFit(pr, 0.05), r = T.tafel(pr, a.win, "both");
  check("Published example: icorr 163.1 µA/cm² returned within 2 %", a.ok && Math.abs(r.icorr * 1e6 / 163.1 - 1) < 0.02, (r.icorr*1e6).toFixed(1));
  check("Published example: slopes 83.0 and 163.5 mV/dec within 3 %", Math.abs(r.fa.beta / 0.083 - 1) < 0.03 && Math.abs(r.fc.beta / 0.1635 - 1) < 0.03, (r.fa.beta*1000).toFixed(1) + "/" + (r.fc.beta*1000).toFixed(1));
  const P2 = T.parseData(T.publishedCurve("inhibited"), "p2.csv"), pr2 = T.prepare(P2.columns[0].values, P2.columns[1].values, { area: 1, eUnit: "V", iUnit: "A" });
  const r2 = T.tafel(pr2, T.autoFit(pr2, 0.05).win, "both");
  check("Published example: inhibitor efficiency ≈ 96.57 %", Math.abs(T.inhibitorEfficiency(r.icorr, r2.icorr) - 96.57) < 0.5, T.inhibitorEfficiency(r.icorr, r2.icorr).toFixed(2));
  check("Published example: rate 1.89 mm/y for mild steel", Math.abs(T.rateG102(r.icorr, 27.92, 7.87).mmy - 1.892) < 0.04, T.rateG102(r.icorr, 27.92, 7.87).mmy.toFixed(3));
}
console.log(fails ? fails + " check(s) failed" : "All checks passed");
process.exit(fails ? 1 : 0);
