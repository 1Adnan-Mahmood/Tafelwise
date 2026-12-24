/* TafelWise page logic. All calculations live in tafel-core.js. */
(function () {
  "use strict";
  const T = window.TafelCore, $ = (id) => document.getElementById(id);
  const fmt = (v, d) => (isFinite(v) ? Number(v).toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d }) : "–");
  const sig = (v, n) => { if (!isFinite(v)) return "–"; if (v === 0) return "0"; const d = Math.max(0, n - 1 - Math.floor(Math.log10(Math.abs(v)))); return fmt(v, Math.min(d, 6)); };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uA = (i) => i * 1e6;
  const ciOk = (ci) => ci && isFinite(ci.lo) && isFinite(ci.hi) && ci.hi > ci.lo;
  const ciTxt = (ci, n) => { if (!ciOk(ci)) return "not estimable (no scatter in the data)"; while (n < 6 && sig(uA(ci.lo), n) === sig(uA(ci.hi), n)) n++; return `${sig(uA(ci.lo), n)} to ${sig(uA(ci.hi), n)}`; };
  const C = [{ label: "Curve 1" }, { label: "Curve 2" }]; // the two curve slots
  const S = { method: "both", view: "1", cand: null };

  // ---------- fields: label, unit, info note, colour, check ----------
  const PAL_UNUSED = ["#9a4c22", "#62321b", "#414852", "#b8602c", "#15803d", "#be185d", "#0e7490", "#a16207", "#4338ca", "#c2410c", "#047857", "#9333ea", "#0369a1", "#b91c1c", "#4d7c0f", "#1a1d22", "#9a4c22", "#9a3412", "#1e40af", "#86198f", "#065f46", "#7c2d12", "#155e75", "#5b21b6", "#a21caf"];
  const num = (v) => (v === "" || v == null ? NaN : Number(v));
  const need = (msg) => (v) => (v === "" ? msg : "");
  const MATS = T.MATERIALS.map((m) => [m.id, m.name]), REFS = T.REFS.map((r) => [r.id, r.name]);
  const F = [
    { id: "label1", g: "grpLabels", label: "Curve 1 name", type: "text", def: "Curve 1", info: "A short name for the legend and the results, like “Blank” or “Mild steel, 3.5 % NaCl”." },
    { id: "label2", g: "grpLabels", label: "Curve 2 name", type: "text", def: "Curve 2", show: () => !!C[1].parsed, info: "For example “200 ppm inhibitor” or “Sample B”. Step 7 compares the two curves." },
    { id: "area2", g: "grpCell", label: "Curve 2 area", unit: "cm²", type: "number", ph: "same as Curve 1", show: () => !!C[1].parsed, info: "Leave empty if the second sample has the same wetted area as the first.", check: (v) => (v !== "" && !(num(v) > 0) ? "Area has to be more than 0, or leave it empty." : "") },
    { id: "eCol", g: "grpCols", label: "Potential column", type: "select", opts: [], info: "The column with the electrode potential. Gamry calls it Vf, EC-Lab calls it Ewe/V. If both “applied” and “measured” are there, pick measured." },
    { id: "eUnit", g: "grpCols", label: "Potential is in", type: "select", opts: [["V", "volts (V)"], ["mV", "millivolts (mV)"]], info: "Look at the numbers: −0.65 is volts, −650 is millivolts." },
    { id: "iCol", g: "grpCols", label: "Current column", type: "select", opts: [], info: "The measured current, not current density. Gamry: Im. EC-Lab: <I>/mA. Autolab: WE(1).Current.", check: (v) => (v === $("eCol").value ? "Potential and current can't be the same column." : "") },
    { id: "iUnit", g: "grpCols", label: "Current is in", type: "select", opts: [["A", "amps (A)"], ["mA", "milliamps (mA)"], ["uA", "microamps (µA)"], ["nA", "nanoamps (nA)"]], info: "Use the unit in the column header. Unsure? Near E<sub>corr</sub> a steel coupon usually draws microamps." },
    { id: "area", g: "grpCell", label: "Area touching the solution", unit: "cm²", type: "number", def: "1", step: "any", info: "Only the metal the solution can reach. Tape, lacquer or the holder doesn't count. Every current density, and so every rate, scales with this number. Files rarely store it, so it starts at 1 cm²: replace it with yours.", check: (v) => (v === "" ? "Enter the wetted area." : !(num(v) > 0) ? "Area has to be more than 0 cm²." : num(v) > 500 ? "That's over 500 cm². Is it really cm², not mm²?" : "") },
    { id: "refEl", g: "grpCell", label: "Reference electrode", type: "select", opts: REFS, info: "Only changes how E<sub>corr</sub> is reported (it's also shown against SHE). The fit doesn't depend on it." },
    { id: "scanRate", g: "grpCell", label: "Scan speed", unit: "mV/s", type: "number", ph: "0.167", step: "any", info: "How fast the potential was swept. ASTM G5 and G59 use 0.167 mV/s (0.6 V/h). Faster than about 1 mV/s, charging current distorts the lines [2][8].", check: (v) => (v !== "" && !(num(v) >= 0) ? "Scan speed can't be negative." : "") },
    { id: "mat", g: "grpMetal", label: "Which metal?", type: "select", opts: MATS, info: "Fills in the equivalent weight and density. Choose “Other” to type your own." },
    { id: "ew", g: "grpMetal", label: "Equivalent weight", unit: "g/mol e⁻", type: "number", step: "any", info: "Grams of metal lost per mole of electrons. Pure metal: atomic mass ÷ ion charge (Fe → Fe²⁺: 27.92). Alloy: a weighted sum over its elements; the worked example just below shows how [1].", check: (v) => (v === "" ? "Enter the equivalent weight." : !(num(v) > 0) ? "Has to be more than 0." : num(v) > 150 ? "That's unusually high. Check it against ASTM G102." : "") },
    { id: "rho", g: "grpMetal", label: "Density", unit: "g/cm³", type: "number", step: "any", info: "Steel about 7.87, copper 8.96, aluminium 2.70 g/cm³ [3].", check: (v) => (v === "" ? "Enter the density." : !(num(v) > 0) ? "Has to be more than 0." : num(v) > 25 ? "No metal is that dense. Check the unit (g/cm³)." : "") },
    { id: "irMode", g: "grpIR", label: "Correct for iR drop?", type: "select", opts: [["none", "No: not measured"], ["eis", "Yes: I measured Ru by EIS"], ["comp", "Already compensated by the potentiostat"]], info: "Current through the solution shifts the measured potential by I × R<sub>u</sub>, which bends the lines at high current. Don't guess R<sub>u</sub>; measure it [10]." },
    { id: "ru", g: "grpIR", label: "R<sub>u</sub> from EIS", unit: "Ω", type: "number", step: "any", ph: "e.g. 12.5", show: () => $("irMode").value === "eis", info: "Run EIS at E<sub>corr</sub> (5–10 mV, from 100 kHz down). R<sub>u</sub> is where the Nyquist curve crosses the real axis at the high-frequency end [10]. Enter ohms, not Ω·cm².", check: (v) => ($("irMode").value !== "eis" ? "" : v === "" ? "Enter the R<sub>u</sub> you measured, or set the box on the left to “No”." : !(num(v) > 0) ? "R<sub>u</sub> has to be more than 0 Ω." : num(v) > 5000 ? "Over 5 kΩ is very high. Is it in kΩ? Enter ohms." : "") },
    { id: "etaMin", g: "grpRule", label: "Start the lines at least", type: "select", opts: [["0.05", "50 mV from Ecorr"], ["0.075", "75 mV from Ecorr"], ["0.1", "100 mV from Ecorr"]], info: "Closer than this, the reverse reaction still adds current and bends the line, so those points are never used for the straight lines [5]." },
    { id: "aLo", g: "grpA", label: "Starts at", unit: "mV above Ecorr", type: "number", step: "5", info: "Where the anodic line begins. Keep it at or past the limit above.", check: (v) => winCheck(v, "aHi", true) },
    { id: "aHi", g: "grpA", label: "Ends at", unit: "mV above Ecorr", type: "number", step: "5", info: "Where it ends. The stretch should cover at least one decade of current; the check below tells you.", check: (v) => winCheck(v, "aLo", false) },
    { id: "cLo", g: "grpC", label: "Starts at", unit: "mV below Ecorr", type: "number", step: "5", info: "Where the cathodic line begins, counted down from E<sub>corr</sub>. Keep it at or past the limit.", check: (v) => winCheck(v, "cHi", true) },
    { id: "cHi", g: "grpC", label: "Ends at", unit: "mV below Ecorr", type: "number", step: "5", info: "Stop before the current levels off (oxygen limit); a flat part isn't a Tafel line.", check: (v) => winCheck(v, "cLo", false) },
    { id: "bvRange", g: "grpBV", label: "Use points within", type: "select", opts: [["0.15", "±150 mV of Ecorr"], ["0.2", "±200 mV"], ["0.25", "±250 mV"], ["0.3", "±300 mV"], ["0.4", "±400 mV"]], def: "0.25", info: "How much of the scan the whole-curve fit uses. ±250 mV suits most scans; shrink it if the far ends show passivation or iR bending." },
    { id: "bvIL", g: "grpBV", label: "Cathodic current levels off?", type: "select", opts: [["1", "Yes: include an O₂ limit"], ["0", "No: pure activation"]], info: "Say yes if the cathodic branch flattens out, which is typical for oxygen reduction in aerated water [9]." },
    { id: "rpWin", g: "grpRp", label: "Fit R<sub>p</sub> within", type: "select", opts: [["0.005", "±5 mV of Ecorr"], ["0.01", "±10 mV"], ["0.02", "±20 mV"]], def: "0.01", info: "R<sub>p</sub> is the slope of E against i right at E<sub>corr</sub>. ±10 mV is the usual choice; widen it only if the data are noisy [2]." },
    { id: "cycCoupon", g: "grpCyc", label: "Coupon", type: "select", opts: [], info: "The coupon you cleaned in repeated cycles. Its mass before exposure comes from the table above." },
    { id: "cycMasses", g: "grpCyc", label: "Mass after each cycle", unit: "g, comma-separated", type: "text", ph: "10.1700, 10.1492, 10.1488, 10.1484", info: "Weigh after every short cleaning cycle and list the masses in order. At least three; five or six make the steady line clear." },
    { id: "cycFrom", g: "grpCyc", label: "Steady line starts at cycle", type: "number", step: "1", def: "2", info: "The first cycle after which the mass falls in equal small steps (products gone, only base metal coming off). Look at the plot: pick where the points start lying on a straight line." },
    { id: "wlMat", g: "grpWLm", label: "Coupon metal", type: "select", opts: MATS, info: "Fills in the density. Choose “Other” to type your own." },
    { id: "wlRho", g: "grpWLm", label: "Density", unit: "g/cm³", type: "number", step: "any", info: "Turns mass loss into thickness loss. Steel about 7.87, copper 8.96, aluminium 2.70 g/cm³ [3].", check: (v) => (v === "" ? "Enter the density." : !(num(v) > 0) ? "Has to be more than 0." : num(v) > 25 ? "No metal is that dense. Check the unit (g/cm³)." : "") },
    { id: "wlBlank", g: "grpWLm", label: "Lost by the cleaning control", unit: "g", type: "number", step: "any", ph: "e.g. 0.0004", info: "Take an uncorroded coupon of the same metal and put it through the same cleaning. Whatever it loses is base metal removed by cleaning, not corrosion, and is subtracted from every coupon [3]. Leave empty if you didn't run one.", check: (v) => (v !== "" && !(num(v) >= 0) ? "Can't be negative." : "") },
    { id: "allow", g: "grpLife", label: "Metal you can afford to lose", unit: "mm", type: "number", step: "any", def: "3", info: "The corrosion allowance: extra wall thickness that may corrode away before the part is too thin. Take it from the design; 3 mm is only a starting value.", check: (v) => (v !== "" && !(num(v) >= 0) ? "Can't be negative." : "") },
  ];
  function winCheck(v, other, isLo) {
    if (S.method === "full") return "";
    if (v === "") return "Enter a value in mV.";
    const x = num(v), o = num($(other).value);
    if (x < 0) return "Use a positive number: it's the distance from Ecorr.";
    if (isLo && isFinite(o) && x >= o) return "The start has to be smaller than the end.";
    if (!isLo && isFinite(o) && x <= o) return "The end has to be larger than the start.";
    if (isLo && x < num($("etaMin").value) * 1000 - 0.5) return `This is inside the ${Math.round(num($("etaMin").value) * 1000)} mV zone; the line will be bent.`;
    return "";
  }
  function fieldHTML(f, k) {
    const unit = f.unit ? ` <span class="unit">(${f.unit})</span>` : "";
    const input = f.type === "select" ? `<select id="${f.id}">${(f.opts || []).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select>`
      : `<input id="${f.id}" type="${f.type}" ${f.step ? `step="${f.step}"` : ""} ${f.ph ? `placeholder="${esc(f.ph)}"` : ""} ${f.def != null ? `value="${esc(f.def)}"` : ""} aria-describedby="e_${f.id} n_${f.id}">`;
    return `<div class="field" id="f_${f.id}"><div class="lab"><label for="${f.id}">${f.label}${unit}</label><button class="ibtn" type="button" aria-expanded="false" aria-controls="n_${f.id}" title="What is this?">i</button></div>${input}<div class="err" id="e_${f.id}" role="alert"></div><div class="note" id="n_${f.id}">${f.info}</div><div class="hint" id="h_${f.id}"></div></div>`;
  }
  F.forEach((f, k) => $(f.g).insertAdjacentHTML("beforeend", fieldHTML(f, k)));
  F.forEach((f) => { if (f.def != null && f.type === "select") $(f.id).value = f.def; });
  $("grpCell").appendChild($("f_area2"));
  $("area").addEventListener("input", () => { S.areaTouched = true; });
  $("h_ew").innerHTML = "Used in: corrosion rate (mm/y), mass-loss rate, service life. Not in i<sub>corr</sub>, which comes from the curve alone.";
  $("h_rho").innerHTML = "Used in: corrosion rate (mm/y) and the weight-loss rate.";   // registered first so later handlers see it
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".ibtn"); if (b) { const n = $(b.getAttribute("aria-controls")), on = b.getAttribute("aria-expanded") !== "true"; b.setAttribute("aria-expanded", on); n.classList.toggle("show", on); b.classList.remove("pulse"); return; }
    const l = e.target.closest(".err .lnk"); if (l) { const f = l.closest(".field"), ib = f.querySelector(".ibtn"); ib.setAttribute("aria-expanded", "true"); f.querySelector(".note").classList.add("show"); ib.focus(); }
  });
  function validate(id) {
    const f = F.find((x) => x.id === id); if (!f) return true;
    const wrap = $("f_" + id), shown = !f.show || f.show(); wrap.hidden = !shown;
    const msg = shown && f.check ? f.check($(id).value) : "";
    const empty = !!msg && $(id).value === "";   // empty = your input needed (indigo); filled but wrong = mistake (red)
    wrap.classList.toggle("bad", !!msg && !empty); wrap.classList.toggle("need", empty);
    $("e_" + id).innerHTML = msg ? `${empty ? "✎ " : "✗ "}${msg} <span class="lnk" role="button" tabindex="0">Not sure? Tap ⓘ</span>` : "";
    const ib = wrap.querySelector(".ibtn"); ib.classList.toggle("pulse", !!msg && !empty); ib.classList.toggle("pulseIn", empty);
    return !msg;
  }
  const validateGroup = (ids) => ids.map(validate).every(Boolean);
  function setMaterial() { const m = T.MATERIALS.find((x) => x.id === $("mat").value), custom = m.id === "custom"; $("ew").disabled = !custom; $("rho").disabled = !custom; if (!custom) { $("ew").value = m.ew; $("rho").value = m.rho; } else { if ($("ew").value === String(T.MATERIALS[0].ew)) { $("ew").value = ""; $("rho").value = ""; } } validate("ew"); validate("rho"); }
  setMaterial(); validate("ru");

  // ---------- loading ----------
  function readFile(f, slot) { const r = new FileReader(); r.onload = () => loadText(slot, String(r.result), f.name, false); r.readAsText(f); }
  function loadText(slot, text, name, demo) {
    $("dataErr").textContent = "";
    let parsed; try { parsed = T.parseData(text, name); } catch (e) { if (slot === 0) { C[0].parsed = null; C[0].prep = null; hideMain(); $("emptyState").hidden = false; } $("dataErr").textContent = (slot ? "Curve 2: " : "") + e.message; return; }
    Object.assign(C[slot], { parsed, name, demo });
    $("drop" + (slot + 1)).classList.add("filled");
    $("name" + (slot + 1)).innerHTML = `${esc(name)} <span class="chip">${esc(parsed.format)}</span>`;
    if (slot === 0) {
      $("exampleNote").hidden = !demo;
      if (demo) $("exampleNote").innerHTML = `<b>Rebuilt from published values</b>, not raw data: mild steel, 1 M HCl [12]. Target: i<sub>corr</sub> 163.1 µA/cm², β<sub>a</sub> 83.0, β<sub>c</sub> 163.5 mV/dec. ${tipBtn("Both lines lands about 2 % low: 50 mV from E<sub>corr</sub> the reverse reaction still adds a little current. The whole-curve fit returns the targets exactly.")}`;
      S.areaTouched = !!demo;
      const g = parsed.guess, opts = parsed.columns.map((c, k) => `<option value="${k}">${esc(c.name)}</option>`).join("");
      $("eCol").innerHTML = opts; $("iCol").innerHTML = opts; $("eCol").value = g.e; $("iCol").value = g.i; $("eUnit").value = g.eUnit; $("iUnit").value = g.iUnit;
      if (demo) { $("area").value = 1; $("refEl").value = "asis"; $("mat").value = "steel"; setMaterial(); $("scanRate").value = ""; $("label1").value = "Blank (published)"; }
      validateGroup(["eCol", "iCol", "area", "scanRate", "ew", "rho"]);
    } else { $("clear2").hidden = false; validate("label2"); validate("area2"); if (demo) $("label2").value = "0.20 mM inhibitor (published)"; $("viewBar").hidden = false; }
    recompute(true);
  }
  [1, 2].forEach((n) => {
    const slot = n - 1, drop = $("drop" + n);
    $("file" + n).addEventListener("change", (e) => e.target.files[0] && readFile(e.target.files[0], slot));
    ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", (e) => e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0], slot));
  });
  $("demoBtn").addEventListener("click", () => loadText(0, T.publishedCurve("blank"), "mild_steel_1M_HCl_blank_PUBLISHED.csv", true));
  $("demo2Btn").addEventListener("click", () => loadText(1, T.publishedCurve("inhibited"), "mild_steel_1M_HCl_0.20mM_inhibitor_PUBLISHED.csv", true));
  $("clear2").addEventListener("click", () => { Object.assign(C[1], { parsed: null, prep: null, res: null, name: "" }); $("name2").textContent = ""; $("drop2").classList.remove("filled"); $("clear2").hidden = true; $("viewBar").hidden = true; setView("1"); validate("label2"); validate("area2"); render(); });

  // ---------- analysis ----------
  function irOpt() { return $("irMode").value === "eis" && num($("ru").value) > 0 ? num($("ru").value) : 0; }
  function prepSlot(slot) {
    const c = C[slot]; if (!c.parsed) return null;
    let e, i, eu, iu, area = num($("area").value);
    if (slot === 0) { e = +$("eCol").value; i = +$("iCol").value; eu = $("eUnit").value; iu = $("iUnit").value; }
    else { const g = c.parsed.guess; e = g.e; i = g.i; eu = g.eUnit; iu = g.iUnit; if (num($("area2").value) > 0) area = num($("area2").value); }
    c.prep = T.prepare(c.parsed.columns[e].values, c.parsed.columns[i].values, { area, eUnit: eu, iUnit: iu, ru: irOpt() });
    return c.prep;
  }
  function hideMain() {
    if (!C[0].parsed) { $("results").hidden = true; return; }
    $("results").hidden = false; $("resultsMain").hidden = true; $("emptyState").hidden = true; $("sKey").hidden = true;
    const bad = document.querySelector("#sSet .field.bad") || document.querySelector("#sSet .field.need:not(#f_area)") || (validate("area") ? null : $("f_area"));
    $("blockMsg").hidden = false;
    $("blockMsg").innerHTML = bad ? `<b>Results paused.</b> One setting needs you: it's marked under “Settings behind this result” (red = wrong value, dashed indigo = still empty).` : `<b>Results paused.</b> ${esc($("dataErr").textContent || "Check the settings below.")}`;
    if (bad) { const d = bad.closest("details.box"); if (d) d.open = true; }
    renderSettings();
  }
  function showMain() { $("resultsMain").hidden = false; $("blockMsg").hidden = true; $("emptyState").hidden = true; }
  function recompute(auto) {
    if (!C[0].parsed) return;
    const okIn = validateGroup(["eCol", "iCol", "area", "scanRate", "ew", "rho", "ru", "area2"]);
    $("dataErr").textContent = "";
    if (!validate("iCol") || !validate("area") || !validate("ru")) { hideMain(); updateNav(); return; }
    const notes = [];
    try { prepSlot(0); notes.push(...C[0].prep.notes); } catch (e) { C[0].prep = null; $("dataErr").textContent = e.message; hideMain(); updateNav(); return; }
    try { if (C[1].parsed) prepSlot(1); } catch (e) { C[1].prep = null; notes.push("Curve 2 couldn't be read: " + e.message); }
    const sr = num($("scanRate").value);
    if (sr > 1) notes.push(`Scan speed ${sr} mV/s is fast. ASTM G5 and G59 use 0.167 mV/s; faster scans add charging current and shift the lines [2][8].`);
    const ir = C[0].prep.irMax;
    $("h_ru").textContent = irOpt() ? `Largest correction in your scan: ${fmt(ir * 1000, 1)} mV${ir > 0.5 ? ". That's huge: check Ru is in ohms (not Ω·cm²) and from this cell." : ir > 0.01 ? ", so the correction matters here." : ", small but applied."}` : "";
    $("h_irMode").textContent = $("irMode").value === "comp" ? "Fine: the data are used as recorded." : $("irMode").value === "none" ? "Usually small in strong electrolytes such as 3.5 % NaCl. If the lines bend at high current, measure Ru." : "";
    $("dataNote").textContent = notes.join(" ");
    $("results").hidden = false; showMain();
    if (auto) doAutoFit(); else fit();
    if (!okIn) updateNav();
  }
  function doAutoFit() {
    const etaMin = num($("etaMin").value), a = T.autoFit(C[0].prep, etaMin);
    $("fitErr").textContent = "";
    if (!a.ok) {
      const side = a.why === "anodic" ? "anodic" : "cathodic";
      $("fitErr").innerHTML = `The ${side} side has no straight stretch that starts ${Math.round(etaMin * 1000)} mV out and covers a full decade. It may be diffusion-limited or passive. Try <b>${side === "cathodic" ? "Anodic line only" : "Cathodic line only"}</b> or <b>Whole-curve fit</b> above [4][9].`;
      const fb = { aLo: etaMin, aHi: etaMin + 0.1, cLo: etaMin, cHi: etaMin + 0.1 };
      if (a.A && a.A.length) { const b = a.A.sort((p, q) => q.r2 - p.r2)[0]; fb.aLo = b.lo; fb.aHi = b.hi; }
      if (a.C && a.C.length) { const b = a.C.sort((p, q) => q.r2 - p.r2)[0]; fb.cLo = b.lo; fb.cHi = b.hi; }
      setWin(fb); S.cand = { A: T.candidates(C[0].prep, "a", etaMin), C: T.candidates(C[0].prep, "c", etaMin) };
    } else { S.cand = { A: a.A, C: a.C }; setWin(a.win); }
    fit(true);
  }
  function setWin(w) { $("aLo").value = Math.round(w.aLo * 1000); $("aHi").value = Math.round(w.aHi * 1000); $("cLo").value = Math.round(w.cLo * 1000); $("cHi").value = Math.round(w.cHi * 1000); ["aLo", "aHi", "cLo", "cHi"].forEach(validate); }
  function getWin() { return { aLo: num($("aLo").value) / 1000, aHi: num($("aHi").value) / 1000, cLo: num($("cLo").value) / 1000, cHi: num($("cHi").value) / 1000, etaMin: num($("etaMin").value) }; }
  function analyse(prep, w, method) {
    if (method === "full") {
      const t = T.tafel(prep, w, "both"), init = t.ok ? { icorr: t.icorr, ba: t.fa.beta, bc: t.fc.beta } : null;
      const r = T.fitFull(prep, { range: num($("bvRange").value), useIL: $("bvIL").value === "1", init });
      if (!r.ok && r.icorr == null) return { ok: false, method, why: r.why };
      return { ok: r.ok, method, full: r, icorr: r.icorr, eInt: r.ecorr, ci: r.ci, fa: { beta: r.ba, seBeta: r.seBa, ok: true }, fc: { beta: r.bc, seBeta: r.seBc, ok: true }, why: r.why,
        checks: [{ level: r.r2 >= 0.98 ? "ok" : "warn", text: `The model follows the measured curve: R² of log|i| = ${fmt(r.r2, 4)} over ±${Math.round(r.range * 1000)} mV (${r.n} points)`, ref: "[9]" },
          { level: r.ba >= 0.03 && r.ba <= 0.3 && r.bc >= 0.03 && r.bc <= 0.3 ? "ok" : "warn", text: `Fitted slopes are in the usual 30 to 300 mV/decade range (βa ${fmt(r.ba * 1000, 0)}, βc ${fmt(r.bc * 1000, 0)} mV/dec)`, ref: "[4]" },
          r.useIL ? { level: "ok", text: `Cathodic limiting current found: ${sig(uA(r.iL), 3)} µA/cm²${r.iL < 10 * r.icorr ? " (close to i_corr: the corrosion is largely under oxygen-diffusion control)" : ""}`, ref: "[9]" } : { level: "ok", text: "Fitted as pure activation control (no limiting current)", ref: "[6]" },
          { level: Math.abs(r.ecorr - prep.ecorr) <= 0.01 ? "ok" : "warn", text: `Fitted E_corr is within 10 mV of the measured one (difference ${fmt(Math.abs(r.ecorr - prep.ecorr) * 1000, 1)} mV)`, ref: "–" }] };
    }
    return T.tafel(prep, w, method);
  }
  function fit(keepErr) {
    if (!C[0].prep) return;
    if (!keepErr) $("fitErr").textContent = "";
    const w = getWin(), winOk = S.method === "full" || validateGroup(["aLo", "aHi", "cLo", "cHi"]);
    if (!winOk) { C[0].res = null; C[0].sg = null; S.spread = null; render(); return; }
    const r = (C[0].res = analyse(C[0].prep, w, S.method));
    if (!r.ok) {
      if (S.method === "full") $("fitErr").textContent = "The whole-curve fit didn't settle: " + (r.why || "") + ". Try a different range, or switch the O₂ limit setting.";
      else { const bad = r.fa && !r.fa.ok ? r.fa : r.fc; if (bad) $("fitErr").textContent = `The ${bad.side === "a" ? "anodic" : "cathodic"} window can't be fitted: ${bad.why}.`; }
    }
    const ba = r.ok ? r.fa.beta : NaN, bc = r.ok ? r.fc.beta : NaN;
    C[0].sg = r.ok ? T.sternGeary(C[0].prep, S.method === "cathodic" ? Infinity : ba, S.method === "anodic" ? Infinity : bc, num($("rpWin").value)) : null;
    if (S.method === "cathodic" && C[0].sg && C[0].sg.ok) C[0].sg = T.sternGeary(C[0].prep, Infinity, bc, num($("rpWin").value));
    S.spread = spreadFor(w);
    if (C[1].prep) { // curve 2: same method and rule, windows found automatically
      const a2 = T.autoFit(C[1].prep, w.etaMin);
      const w2 = a2.ok ? a2.win : { aLo: w.etaMin, aHi: w.etaMin + 0.1, cLo: w.etaMin, cHi: w.etaMin + 0.1, etaMin: w.etaMin };
      if (!a2.ok) { if (a2.A && a2.A.length) { const b = a2.A.sort((p, q) => q.r2 - p.r2)[0]; w2.aLo = b.lo; w2.aHi = b.hi; } if (a2.C && a2.C.length) { const b = a2.C.sort((p, q) => q.r2 - p.r2)[0]; w2.cLo = b.lo; w2.cHi = b.hi; } }
      C[1].win = w2; C[1].res = analyse(C[1].prep, w2, S.method);
    } else if (C[1]) C[1].res = null;
    render();
  }
  function spreadFor(w) {
    const p = C[0].prep; if (!S.cand || S.method === "full") return null;
    const good = (l) => l.filter((f) => f.r2 >= T.RULES.r2Good);
    if (S.method === "both") return T.spread(p, w.etaMin, S.cand.A, S.cand.C);
    const list = good(S.method === "anodic" ? S.cand.A : S.cand.C); if (!list.length) return null;
    const v = list.map((f) => Math.pow(10, (p.ecorr - f.a) / f.b)).sort((x, y) => x - y), q = (f) => v[Math.min(v.length - 1, Math.floor(f * (v.length - 1)))];
    return { n: v.length, min: v[0], max: v[v.length - 1], median: q(0.5), p10: q(0.1), p90: q(0.9) };
  }

  // ---------- rendering ----------
  const tipBtn = (t) => `<button type="button" class="ibtn tipBtn" data-tip="${esc(t)}" aria-label="What is this?">i</button>`;
  function kv(k, v, s, cls, tip) { return `<div class="kv ${cls || ""}"><div class="k">${k}${tip ? tipBtn(tip) : ""}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`; }
  const refName = () => T.REFS.find((r) => r.id === $("refEl").value);
  const methodName = { both: "both Tafel lines", anodic: "the anodic line only", cathodic: "the cathodic line only", full: "the whole-curve fit" };
  function pm(beta, se) { return isFinite(se) ? `${fmt(beta * 1000, 1)} <span style="font-size:13px;font-weight:600">± ${fmt(1.96 * se * 1000, 1)}</span>` : fmt(beta * 1000, 1); }
  function render() {
    drawTafel();
    const c = C[0], r = c.res, ok = r && r.ok, ref = refName(), full = S.method === "full";
    $("tafelCtl").hidden = full; $("fullCtl").hidden = !full;
    let kvs = "";
    if (ok) {
      kvs += kv("i<sub>corr</sub>", sig(uA(r.icorr), 3) + " µA/cm²", `95 %: ${ciTxt(r.ci, 3)} · from ${methodName[S.method]}`, "main", "Corrosion current density at the free corrosion potential, where the anodic and cathodic currents are equal.");
      kvs += kv("E<sub>corr</sub> (measured)", fmt(c.prep.ecorr * 1000, 1) + " mV", `${ref.id === "asis" ? "as reported (reference not stated)" : `vs ${esc(ref.name.split(" (")[0])} · ${fmt((c.prep.ecorr + ref.vsShe) * 1000, 1)} mV vs SHE`}${full ? ` · fitted ${fmt(r.eInt * 1000, 1)}` : S.method === "both" ? ` · lines cross at ${fmt(r.eInt * 1000, 1)}` : ""}`, "", "Free corrosion potential: where the measured current changes sign, found by interpolation between the two points either side of zero.");
      if (S.method !== "cathodic") kvs += kv("β<sub>a</sub> (anodic slope)", pm(r.fa.beta, r.fa.seBeta) + " mV/dec", full ? "from the whole-curve fit" : `R² ${fmt(r.fa.r2, 4)} · ${fmt(r.fa.decades, 2)} decades · ${r.fa.n} points`, "an", "How many mV the potential must rise for the metal-dissolution current to grow tenfold.");
      if (S.method !== "anodic") kvs += kv("β<sub>c</sub> (cathodic slope)", pm(r.fc.beta, r.fc.seBeta) + " mV/dec", full ? (r.full.useIL ? `O₂ limit ${sig(uA(r.full.iL), 3)} µA/cm²` : "from the whole-curve fit") : `R² ${fmt(r.fc.r2, 4)} · ${fmt(r.fc.decades, 2)} decades · ${r.fc.n} points`, "ca", "How many mV the potential must fall for the reduction current (O₂ or H⁺) to grow tenfold.");
      if (S.method === "anodic" || S.method === "cathodic") kvs += kv("Other branch", "not used", S.method === "anodic" ? "cathodic side treated as diffusion-limited" : "anodic side treated as passive or unclear");
    }
    $("fitKvs").innerHTML = kvs;
    const cks = (r && r.checks) || [], nOk = cks.filter((k) => k.level === "ok").length, nBad = cks.filter((k) => k.level === "bad").length;
    if (!cks.length) chip("checkChip", "", "no fit yet"); else chip("checkChip", nBad ? "er" : nOk === cks.length ? "ok" : "wa", `${nBad ? "✗" : nOk === cks.length ? "✓" : "!"} ${nOk} of ${cks.length} passed`);
    $("checks").innerHTML = ok || (r && r.checks) ? (r.checks || []).map((k) => `<li class="${k.level}"><span class="ic">${k.level === "ok" ? "✓" : k.level === "bad" ? "✗" : "!"}</span><span>${esc(k.text)}</span><span class="ref">${esc(k.ref)}</span></li>`).join("") : "";
    // rate
    const ew = num($("ew").value), rho = num($("rho").value), rateOk = ok && ew > 0 && rho > 0;
    S.cr = rateOk ? T.rateG102(r.icorr, ew, rho) : null;
    const cr = S.cr;
    $("rateKvs").innerHTML = cr ? [kv("Corrosion rate", sig(cr.mmy, 3) + " mm/y", ciOk(r.ci) ? (() => { const a = T.rateG102(r.ci.lo, ew, rho).mmy, b = T.rateG102(r.ci.hi, ew, rho).mmy; let n = 2; while (n < 6 && sig(a, n) === sig(b, n)) n++; return `95 %: ${sig(a, n)} to ${sig(b, n)}`; })() : "95 %: not estimable", "main", "Thickness lost per year if attack is uniform. The interval carries the i<sub>corr</sub> uncertainty straight through."), kv("In mils per year", sig(cr.mpy, 3) + " mpy", "1 mpy = 0.0254 mm/y", "", "Same rate in thousandths of an inch per year, the unit used in Fontana's table and most US literature."), kv("Mass loss rate", sig(cr.mr, 3) + " g/m²·d", "MR = 8.954 × 10⁻³ · i<sub>corr</sub> · EW [1]", "", "Metal mass dissolved per square metre per day; compare it directly with coupon weight loss."), kv("Relative resistance", `<span class="chip ${rateCls(cr.mpy)}" style="font-size:15px">${T.fontana(cr.mpy)}</span>`, "Fontana [7]", "", "Relative class only; a 'good' rate can still fail a thin wall. Use the Design tab for service life.")].join("") : `<p class="small">${ok ? "Fix the metal data under Settings → Metal to get a rate." : "No i<sub>corr</sub> yet."}</p>`;
    $("rateBuild").innerHTML = cr ? `<b>How the rate is built</b> <span class="muted small">i<sub>corr</sub> comes from the curve; EW and ρ turn it into thickness</span>
      <div class="chain"><span class="t">3.27×10⁻³<small>K₁, unit constant</small></span>×<span class="t">${sig(uA(r.icorr), 3)}<small>i<sub>corr</sub>, µA/cm²</small></span>×<span class="t ew">${fmt(ew, 2)}<small>EW, g/mol e⁻</small></span>÷<span class="t ew">${fmt(rho, 2)}<small>ρ, g/cm³</small></span>=<span class="t" style="font-weight:700">${sig(cr.mmy, 3)}<small>mm/y</small></span></div>
      <p class="small muted" style="margin:6px 0 0">The same i<sub>corr</sub> on 304 SS (EW 25.12, ρ 7.94) would read ${sig(T.rateG102(r.icorr, 25.12, 7.94).mmy, 3)} mm/y; on aluminium (EW 8.99, ρ 2.70), ${sig(T.rateG102(r.icorr, 8.99, 2.70).mmy, 3)} mm/y. That's why the metal settings matter.</p>` : "";
    let lo = 0; $("fontTbl").querySelector("tbody").innerHTML = T.FONTANA.map((f) => { const hit = cr && cr.mpy >= lo && cr.mpy < f.max, row = `<tr class="${hit ? "hit" : ""}"><td>${f.label}</td><td class="n">${f.max === Infinity ? "> " + lo : lo + " to " + f.max}</td><td class="n">${f.max === Infinity ? "> " + sig(lo * 0.0254, 2) : sig(lo * 0.0254, 2) + " to " + sig(f.max * 0.0254, 2)}</td></tr>`; lo = f.max; return row; }).join("");
    // Stern-Geary
    const sg = c.sg;
    if (sg && sg.ok) {
      S.crSG = rateOk ? T.rateG102(sg.icorr, ew, rho) : null; const d = T.pctDiff(sg.icorr, r.icorr);
      $("sgKvs").innerHTML = [kv("R<sub>p</sub>", sig(sg.rp, 3) + " Ω·cm²", `R² ${fmt(sg.r2, 4)} · ${sg.n} points`, "", "Polarization resistance: the slope dE/di at i = 0. A larger R<sub>p</sub> means slower corrosion. <span class='src'>ASTM G59 [2]</span>"), kv("B", fmt(sg.B * 1000, 1) + " mV", S.method === "anodic" || S.method === "cathodic" ? "β / 2.303 (one-line) [1]" : "from β<sub>a</sub> and β<sub>c</sub>", "", "Stern–Geary constant: converts R<sub>p</sub> into i<sub>corr</sub>. It comes from the Tafel slopes, so the two methods are not fully independent. <span class='src'>[2][6]</span>"),
        kv("i<sub>corr</sub> (Stern–Geary)", sig(uA(sg.icorr), 3) + " µA/cm²", S.crSG ? sig(S.crSG.mmy, 3) + " mm/y" : "", "main"), kv("vs the Tafel fit", fmt(d, 0) + " % apart", d <= 25 ? "good agreement" : d <= 50 ? "fair agreement" : "large gap: check both fits", "", "Gap between the two routes to i<sub>corr</sub>, relative to their mean. The 25 % and 50 % bands are a working guide used here, not a standard.")].join("");
      $("sgNote").className = "msg " + (d > 50 ? "wa" : "ok");
      $("sgNote").innerHTML = d > 50 ? "<b>Large gap.</b> Usually a line isn't straight over a decade, the scan was fast, or there's uncorrected iR drop." : `<b>Agrees.</b> The two independent methods are ${fmt(d, 0)} % apart.`;
    } else { S.crSG = null; $("sgKvs").innerHTML = ""; $("sgNote").className = "msg wa"; $("sgNote").textContent = sg ? "Stern–Geary not possible: " + sg.why + "." : ""; }
    drawRp();
    // uncertainty
    if (ok) {
      const sp = S.spread, okc = ciOk(r.ci), vals = [r.icorr].concat(okc ? [r.ci.lo, r.ci.hi] : []).concat(sp ? [sp.min, sp.max] : []);
      const lg = Math.log10, a = lg(Math.min(...vals)) - 0.05, b = lg(Math.max(...vals)) + 0.05, pos = (v) => ((lg(v) - a) / (b - a)) * 100;
      const spr = sp ? (sp.p90 - sp.p10) / sp.median * 100 : NaN, sprCls = !isFinite(spr) ? "" : spr < 20 ? "ok" : spr <= 50 ? "wa" : "er", sprWord = !isFinite(spr) ? "" : spr < 20 ? "Low" : spr <= 50 ? "Moderate" : "High";
      $("uncBox").innerHTML = (sp ? `<div class="msg ${sprCls}" style="margin-top:12px"><b>${sprWord} sensitivity to the fit window.</b> The middle 80 % of acceptable windows spans ${fmt(spr, 0)} % of the median i<sub>corr</sub> (${sig(uA(sp.p10), 3)}–${sig(uA(sp.p90), 3)} µA/cm²); corrosion rate ${S.cr ? `${sig(T.rateG102(sp.p10, num($("ew").value), num($("rho").value)).mmy, 3)}–${sig(T.rateG102(sp.p90, num($("ew").value), num($("rho").value)).mmy, 3)} mm/y` : "–"}. ${tipBtn("Bands used here: under 20 % low, 20–50 % moderate, over 50 % high. They are a working guide, not a standard.")}</div>` : "") + `<div class="kvs">${kv("Fit scatter: 95 % interval", okc ? ciTxt(r.ci, 3).replace(" to ", " – ") : "–", okc ? "µA/cm², from the regression" : "not estimable: no scatter in the data", "", "From the standard errors of slope and intercept, carried through to the crossing point. Scan points are correlated, so treat it as a lower bound.")}${sp ? kv("Window choice: 10–90 %", `${sig(uA(sp.p10), 3)} – ${sig(uA(sp.p90), 3)}`, `µA/cm², ${sp.n} acceptable windows`, "main", "Every window that passes the rules is refitted; this is the middle 80 % of the i<sub>corr</sub> values. It shows how much the answer depends on where you fit.") : kv("Window choice", "–", full ? "not used in the whole-curve fit" : "no other window passes the rules")}${kv("Your result", sig(uA(r.icorr), 3) + " µA/cm²")}${(() => { const lo = Math.min(...[sp && sp.p10, okc && r.ci.lo].filter(isFinite)), hi = Math.max(...[sp && sp.p90, okc && r.ci.hi].filter((v) => isFinite(v) && v)); return kv("Report it as", isFinite(lo) && isFinite(hi) ? `${sig(uA(r.icorr), 2)} (${sig(uA(lo), 2)}–${sig(uA(hi), 2)})` : sig(uA(r.icorr), 3), "µA/cm², the wider of the two ranges", "", "A defensible way to quote it: the value, with the wider of the two ranges in brackets."); })()}</div>
        <div class="range" aria-hidden="true"><div class="axis"></div>${sp ? `<div class="span" style="left:${pos(sp.p10)}%;width:${Math.max(1, pos(sp.p90) - pos(sp.p10))}%"></div>` : ""}${okc ? `<div class="span ci" style="left:${pos(r.ci.lo)}%;width:${Math.max(1, pos(r.ci.hi) - pos(r.ci.lo))}%"></div>` : ""}<div class="pt" style="left:${pos(r.icorr)}%"></div><div class="lab" style="left:${pos(r.icorr)}%">your result</div></div>
        <p class="small" style="margin:6px 0 0">Grey bar: fit scatter. Copper bar: choice of window. The ± values treat scan points as independent, so read them as the smallest honest uncertainty.</p>`;
    } else $("uncBox").innerHTML = `<p class="small">No result yet.</p>`;
    renderWL(); renderDecisions(); renderAnswer(); renderKeys(); renderPreview(); updateNav();
  }
  function renderKeys() {
    const r = C[0].res, sec = $("sKey");
    sec.hidden = !(r && r.ok); if (sec.hidden) return;
    const cards = [], card = (group, ic, cls, t, p) => cards.push(`<li><span class="kic ${cls}">${ic}</span><div><h4>${group}</h4><b class="kt">${t}</b><p>${p}</p></div></li>`);
    const cr = S.cr, metal = $("mat").selectedOptions[0].textContent.split(" (")[0].toLowerCase(), al = num($("allow").value) > 0 ? num($("allow").value) : 3;
    const nOk = r.checks.filter((k) => k.level === "ok").length, sg = C[0].sg, d = sg && sg.ok ? T.pctDiff(sg.icorr, r.icorr) : NaN, sp = S.spread;
    const solid = nOk === r.checks.length && (!isFinite(d) || d <= 25);
    // one-sentence verdict
    $("verdict").innerHTML = cr ? `In this solution, ${metal} corrodes at <b>${sig(cr.mmy, 2)} mm per year</b> (i<sub>corr</sub> ${sig(uA(r.icorr), 3)} µA/cm²), which Fontana rates <b>${T.fontana(cr.mpy).toLowerCase()}</b>. ${solid ? "The measurement passes every check and an independent method agrees." : "Some checks need attention before you rely on it."}` : `i<sub>corr</sub> is ${sig(uA(r.icorr), 3)} µA/cm². Complete the metal data to turn it into a rate.`;
    const r2t = C[1].res, ie = r2t && r2t.ok ? T.inhibitorEfficiency(r.icorr, r2t.icorr) : NaN;
    $("keyTiles").innerHTML = [
      cr ? `<div class="tile"><div class="k">Corrosion rate</div><div class="v">${sig(cr.mmy, 3)} <small>mm/y</small></div><div class="s">${sig(cr.mmy * 1000 / 365, 2)} µm/day · ${T.fontana(cr.mpy)}</div></div>` : `<div class="tile in"><div class="k">Corrosion rate</div><div class="v">–</div><div class="s">complete the metal data</div></div>`,
      cr ? `<div class="tile g"><div class="k">Service life</div><div class="v">${sig(T.serviceLife(al, cr.mmy), 2)} <small>years</small></div><div class="s">for a ${al} mm allowance</div></div>` : "",
      `<div class="tile ${solid ? "ok" : "wa"}"><div class="k">Confidence</div><div class="v">${nOk}/${r.checks.length}</div><div class="s">checks passed${isFinite(d) ? ` · Stern–Geary ${fmt(d, 0)} % away` : ""}</div></div>`,
      isFinite(ie) ? `<div class="tile ${ie > 0 ? "ok" : "wa"}"><div class="k">Inhibitor efficiency</div><div class="v">${fmt(ie, 1)} <small>%</small></div><div class="s">Curve 2 vs Curve 1</div></div>`
        : S.crWL ? `<div class="tile g"><div class="k">Weight loss</div><div class="v">${sig(S.crWL.mmy, 3)} <small>mm/y</small></div><div class="s">mean of ${S.crWL.n} coupon${S.crWL.n > 1 ? "s" : ""}</div></div>`
        : `<div class="tile in"><div class="k">Independent check</div><div class="v" style="font-size:18px">not yet</div><div class="s">add coupons in the weight-loss workspace</div></div>`].join("");
    if (false) card("Rate and service life", "mm", "", `${sig(T.serviceLife(al, cr.mmy), 2)} years for a ${al} mm allowance`,
      `${sig(cr.mmy, 3)} mm/y is ${sig(cr.mmy * 1000 / 365, 2)} µm of metal per day, or ${sig(cr.mr, 3)} g/m² per day. The life assumes the attack stays uniform and the rate stays constant.`);
    card("Reliability", solid ? "✓" : "!", solid ? "ok" : "wa", solid ? "Three tests agree" : "Partly confirmed",
      `${nOk} of ${r.checks.length} fitting rules passed${isFinite(d) ? `. Stern–Geary, from the slope at E<sub>corr</sub>, lands ${fmt(d, 0)} % away` : ""}${sp ? `. Refitting every acceptable window gives ${sig(uA(sp.p10), 2)}–${sig(uA(sp.p90), 2)} µA/cm²` : ""}.`);
    if (r.fa && r.fc && r.fa.ok && r.fc.ok) {
      const B = T.sternGeary(C[0].prep, r.fa.beta, r.fc.beta);
      card("Kinetics", "β", "", `β<sub>a</sub> ${fmt(r.fa.beta * 1000, 0)} · β<sub>c</sub> ${fmt(r.fc.beta * 1000, 0)} mV/dec`,
        `The ${r.fc.beta > r.fa.beta ? "cathodic" : "anodic"} reaction needs more overpotential per decade of current. Together the slopes give B = ${B.ok ? fmt(B.B * 1000, 1) : "–"} mV, the constant that turns R<sub>p</sub> into i<sub>corr</sub>.`);
    }
    const r2 = C[1].res;
    if (r2 && r2.ok) { const ie = T.inhibitorEfficiency(r.icorr, r2.icorr), dE = (C[1].prep.ecorr - C[0].prep.ecorr) * 1000;
      card("Curve 2 vs Curve 1", "2", ie > 0 ? "ok" : "wa", ie > 0 ? `${fmt(ie, 1)} % less corrosion` : "Curve 2 corrodes faster",
        `${esc($("label2").value || "Curve 2")}: i<sub>corr</sub> ${sig(uA(r.icorr), 3)} → ${sig(uA(r2.icorr), 3)} µA/cm²; E<sub>corr</sub> ${dE >= 0 ? "+" : "−"}${fmt(Math.abs(dE), 0)} mV; β<sub>a</sub> ${fmt(r.fa.beta * 1000, 0)} → ${fmt(r2.fa.beta * 1000, 0)}, β<sub>c</sub> ${fmt(r.fc.beta * 1000, 0)} → ${fmt(r2.fc.beta * 1000, 0)} mV/dec.`); }
    if (S.crWL && cr) { const dw = T.pctDiff(cr.mmy, S.crWL.mmy);
      card("Independent check", "Δm", dw <= 30 ? "ok" : "wa", `Weight loss: ${sig(S.crWL.mmy, 3)} mm/y, ${S.crWL.n} coupon${S.crWL.n > 1 ? "s" : ""} (${fmt(dw, 0)} % from Tafel)`, dw <= 30 ? "Gravimetric and electrochemical rates agree, so the scan represents the long-term behaviour." : "The rates differ more than usual. A film building up over time, local attack, or a different surface state can explain it."); }
    const gaps = [];
    if (!S.areaTouched) gaps.push("the real sample area (1 cm² assumed; every number scales with it)");
    if ($("irMode").value === "none") gaps.push("R<sub>u</sub> from EIS for iR correction");
    if (!S.crWL) gaps.push("replicate weight-loss coupons, the independent gravimetric check"); else if (S.crWL.n < 2) gaps.push("a second weight-loss coupon, so the scatter can be estimated");
    if (C[0].demo) gaps.push("your own Exp 11 scan in place of the published example");
    if (gaps.length) card("To strengthen it", "✎", "in", "Still open", gaps.join("; ") + ".");
    $("keyList").innerHTML = cards.join("");
  }
  function rateCls(mpy) { return mpy < 5 ? "ok" : mpy < 50 ? "wa" : "er"; }
  function renderAnswer() {
    const r = C[0].res, el = $("answer");
    if (!r || !r.ok) { el.innerHTML = `<div class="trust er" style="grid-column:1/-1"><b>No result yet</b>${S.method === "full" ? "The whole-curve fit didn't settle; adjust its range under Settings → Fit windows." : "The lines couldn't be fitted with these windows. Press Auto-fit under Settings → Fit windows, or try another method on the Tafel fit tab."}</div>`; return; }
    const bad = r.checks.filter((k) => k.level === "bad").length, warn = r.checks.filter((k) => k.level === "warn").length;
    const t = bad ? ["er", "Low confidence", `${bad} of ${r.checks.length} checks failed. Treat i<sub>corr</sub> as an estimate. <button type="button" data-open="checkBox">See the checklist</button>`] : warn ? ["wa", "Use with care", `${warn} warning${warn > 1 ? "s" : ""}; the main rules are met. <button type="button" data-open="checkBox">See the checklist</button>`] : ["ok", "High confidence", S.method === "full" ? `All ${r.checks.length} checks passed; the model follows the whole curve.` : `All ${r.checks.length} checks passed: ≥ 50 mV from E<sub>corr</sub>, ≥ 1 decade, straight lines.`];
    const cr = S.cr, ew = num($("ew").value), rho = num($("rho").value);
    el.innerHTML = `<div><div class="k">Corrosion current, i<sub>corr</sub>${tipBtn("Current density at E<sub>corr</sub>, where the anodic (metal dissolving) and cathodic (H⁺ or O₂ reduced) currents balance. Rate and life scale directly with it.")}</div><div class="v">${sig(uA(r.icorr), 3)} <small>µA/cm²</small></div><div class="s">95 %: ${ciTxt(r.ci, 3)}</div></div>
      <div><div class="k">Corrosion rate${tipBtn("Average thinning from Faraday's law: CR = 3.27×10⁻³ · i<sub>corr</sub> · EW / ρ. Assumes uniform attack. <span class='src'>ASTM G102 [1]</span>")}</div><div class="v">${cr ? sig(cr.mmy, 3) : "–"} <small>mm/y</small></div><div class="s">${cr ? sig(cr.mpy, 3) + " mpy" : "check the metal data"}</div></div>
      <div><div class="k">Rating (Fontana)${tipBtn("Fontana's classes by mils per year: &lt; 1 outstanding, 1–5 excellent, 5–20 good, 20–50 fair, 50–200 poor, &gt; 200 unacceptable. Not meaningful for pitting. <span class='src'>[7]</span>")}</div><div class="v" style="font-size:19px">${cr ? `<span class="chip ${rateCls(cr.mpy)}" style="font-size:15px">${T.fontana(cr.mpy)}</span>` : "–"}</div><div class="s">for uniform corrosion</div></div>
      <div><div class="k">Method${tipBtn("How i<sub>corr</sub> was taken from the curve. Change it on the Tafel fit tab.")}</div><div class="v" style="font-size:17px">${{ both: "Both lines", anodic: "Anodic line", cathodic: "Cathodic line", full: "Whole curve" }[S.method]}</div><div class="s">${S.method === "cathodic" ? "" : "βa " + fmt(r.fa.beta * 1000, 0)}${S.method === "both" || S.method === "full" ? " · " : ""}${S.method === "anodic" ? "" : "βc " + fmt(r.fc.beta * 1000, 0)} mV/dec</div></div>
      <div class="trust ${t[0]}"><b>${t[1]}</b>${t[2]}</div>`;
  }
  function updateNav() {
    const r = C[0].res, sg = C[0].sg, set = (id, c) => { const d = $(id); if (d) d.className = "dot " + (c || ""); d.title = { ok: "all good", wa: "check this", er: "needs fixing" }[c] || ""; };
    set("d-fit", !r ? "" : !r.ok ? "er" : r.checks.some((k) => k.level === "bad") ? "er" : r.checks.some((k) => k.level === "warn") ? "wa" : "ok");
    set("d-sg", !sg ? "" : !sg.ok ? "wa" : r && r.ok && T.pctDiff(sg.icorr, r.icorr) > 50 ? "wa" : "ok");
    renderSettings(); updateSteps();
  }
  function chip(id, cls, text) { const c = $(id); c.className = "chip " + cls; c.innerHTML = text; }
  function renderSettings() {
    if (!C[0].parsed) return;
    const has = (ids, c) => ids.some((k) => $("f_" + k) && !$("f_" + k).hidden && $("f_" + k).classList.contains(c));
    const state = (ids, extraNeed) => (has(ids, "bad") ? ["er", "✗ fix"] : has(ids, "need") || extraNeed ? ["in", "✎ your input"] : null);
    const opt = (id) => { const o = $(id).selectedOptions[0]; return o ? o.textContent : ""; };
    const areaAssumed = !S.areaTouched;
    $("f_area").classList.toggle("need", areaAssumed || $("area").value === "");
    $("h_area").textContent = areaAssumed ? "✎ Assumed 1 cm²: files don't store the area. Type yours." : "";
    $("h_area").className = "hint" + (areaAssumed ? " in" : "");
    const dl = (rows) => rows.map(([k, v, c]) => `<dt>${k}</dt><dd class="${c || ""}" title="${esc(String(v).replace(/<[^>]+>/g, ""))}">${v}</dd>`).join("");
    $("sumFile").innerHTML = dl([["File", `${esc(C[0].parsed.format)}${C[1].parsed ? " · 2 curves" : ""}`], ["Columns", `${esc(opt("eCol"))} (${$("eUnit").value}) · ${esc(opt("iCol"))} (${$("iUnit").value.replace("u", "µ")})`], ["Area", `${$("area").value || "?"} cm²${areaAssumed ? " · assumed" : ""}`, areaAssumed ? "in" : ""], ["Reference", esc(opt("refEl").split(" (")[0])]]);
    const d = state(["eCol", "iCol", "area", "scanRate", "area2"], areaAssumed); chip("chipFile", ...(d || ["ok", "✓ read"]));
    $("sumMetal").innerHTML = dl([["Metal", esc(opt("mat").split(" (")[0])], ["Equiv. weight", `${$("ew").value || "?"} g/mol e⁻`, $("ew").value ? "" : "in"], ["Density", `${$("rho").value || "?"} g/cm³`, $("rho").value ? "" : "in"]]);
    const m = state(["ew", "rho"]); chip("chipMetal", ...(m || ["ok", "✓ set"]));
    const ir = $("irMode").value;
    $("h_irMode").textContent = ir === "comp" ? "Fine: the data are used as recorded." : ir === "none" ? "Usually small in strong electrolytes. If the lines bend at high current, measure Ru." : "";
    $("sumIR").innerHTML = dl([["Correction", ir === "eis" ? "E − I·R<sub>u</sub>" : ir === "comp" ? "by the potentiostat" : "none", ir === "none" ? "wa" : ""], ["R<sub>u</sub>", ir === "eis" ? `${$("ru").value || "?"} Ω (EIS)` : "not measured", ir === "eis" && !$("ru").value ? "in" : ""], ["Largest shift", C[0].prep && irOpt() ? fmt(C[0].prep.irMax * 1000, 1) + " mV" : "–"]]);
    const i = state(["ru"]); chip("chipIR", ...(i || (ir === "none" ? ["wa", "! not measured"] : ["ok", "✓ handled"])));
    const w = getWin();
    $("sumWin").innerHTML = S.method === "full" ? dl([["Method", "whole-curve fit"], ["Range", `±${Math.round(num($("bvRange").value) * 1000)} mV`], ["O₂ limit", $("bvIL").value === "1" ? "included" : "not used"]]) : dl([["Method", { both: "both lines", anodic: "anodic line only", cathodic: "cathodic line only" }[S.method]], ["Anodic", `${Math.round(w.aLo * 1000)}–${Math.round(w.aHi * 1000)} mV`], ["Cathodic", `${Math.round(w.cLo * 1000)}–${Math.round(w.cHi * 1000)} mV`], ["Rule", `start ≥ ${Math.round(w.etaMin * 1000)} mV, ≥ 1 decade`]]);
    const f = state(["aLo", "aHi", "cLo", "cHi"]); chip("chipWin", ...(f || (C[0].res && C[0].res.ok ? ["ok", "✓ fitted"] : ["er", "✗ no fit"])));
  }
  // ---------- weight-loss workspace (replicate coupons) ----------
  S.coupons = [{ id: "C1" }, { id: "C2" }, { id: "C3" }];
  const WLF = [["m0", "10.2500"], ["m1", "10.1480"], ["area", "12.50"], ["hours", "168"]];
  function wlTable() {
    $("wlBody").innerHTML = S.coupons.map((c, k) => `<tr data-k="${k}"><td><input data-f="id" value="${esc(c.id || "")}" aria-label="Coupon ${k + 1} name" style="min-width:56px"></td>${WLF.map(([f, ph]) => `<td><input data-f="${f}" type="number" step="any" placeholder="${ph}" value="${c[f] != null ? esc(c[f]) : ""}" aria-label="Coupon ${k + 1} ${f}"></td>`).join("")}<td class="r" data-o="W">–</td><td class="r" data-o="r">–</td><td>${S.coupons.length > 1 ? `<button class="rm" type="button" data-rm="${k}" aria-label="Remove coupon ${k + 1}">×</button>` : ""}</td></tr>`).join("");
    renderWL();
  }
  $("wlBody").addEventListener("input", (e) => { const i = e.target.closest("input"); if (!i) return; const k = +i.closest("tr").dataset.k; S.coupons[k][i.dataset.f] = i.value; renderWL(); });
  $("wlBody").addEventListener("click", (e) => { const b = e.target.closest("[data-rm]"); if (!b) return; S.coupons.splice(+b.dataset.rm, 1); wlTable(); });
  $("wlAdd").addEventListener("click", () => { S.coupons.push({ id: "C" + (S.coupons.length + 1), area: S.coupons[0].area, hours: S.coupons[0].hours }); wlTable(); });
  $("wlExample").addEventListener("click", () => {
    S.coupons = [{ id: "C1", m0: "10.2500", m1: "10.1480", area: "12.50", hours: "168" }, { id: "C2", m0: "10.3100", m1: "10.2050", area: "12.50", hours: "168" }, { id: "C3", m0: "10.2800", m1: "10.1790", area: "12.50", hours: "168" }];
    $("wlBlank").value = "0.0010"; $("wlMat").value = "steel"; setWlMat(); wlTable();
    $("wlNote").textContent = "Example numbers for trying the page, not a measurement.";
  });
  function setWlMat() { const m = T.MATERIALS.find((x) => x.id === $("wlMat").value), custom = m.id === "custom"; $("wlRho").disabled = !custom; if (!custom) $("wlRho").value = m.rho; else if (!$("wlRho").value) $("wlRho").value = ""; validate("wlRho"); }
  $("wlMat").addEventListener("change", () => { setWlMat(); renderWL(); });
  ["wlRho", "wlBlank"].forEach((id) => $(id).addEventListener("input", () => { validate(id); renderWL(); }));
  function renderWL() {
    S.crWL = null; S.wl = null;
    const rho = num($("wlRho").value), blank = num($("wlBlank").value);
    const parsed = S.coupons.map((c) => ({ id: c.id, m0: num(c.m0), m1: num(c.m1), area: num(c.area), hours: num(c.hours), filled: WLF.every(([f]) => c[f] !== undefined && c[f] !== "") }));
    const full = parsed.filter((c) => c.filled), R = full.length && rho > 0 ? T.weightLossReplicates(full, rho, blank) : null;
    const byIdx = new Map(); if (R) full.forEach((c, i) => byIdx.set(parsed.indexOf(c), R.rows[i]));
    [...$("wlBody").rows].forEach((tr, k) => {
      const r = byIdx.get(k), cells = tr.querySelectorAll("td.r");
      tr.querySelectorAll("input[type=number]").forEach((i) => i.classList.toggle("bad", !!(r && !r.ok)));
      cells[0].textContent = r && r.ok ? sig(r.W * 1000, 3) : "–"; cells[1].textContent = r && r.ok ? sig(r.mmy, 3) : r && !r.ok ? "✗" : "–";
      cells[1].title = r && !r.ok ? r.why : ""; tr.classList.toggle("flag", !!(r && r.flag));
    });
    const nOk = R ? R.n : 0;
    $("wlNeed").innerHTML = !(rho > 0) ? "✎ Enter the coupon density above." : nOk === 0 ? "✎ Fill in the coupons: mass before and after cleaning, exposed area and time." : nOk === 1 ? "✎ Add at least one more coupon. One coupon gives a rate but no idea of the scatter between specimens." : "";
    if ($("wlCyc").open) { cycOptions(); renderCyc(); }
    if (!R || nOk === 0) { $("wlOut").innerHTML = ""; $("wlPlots").hidden = true; updateSteps(); return; }
    S.wl = R; S.crWL = { mmy: R.mean, mpy: R.mpy, n: nOk };
    setTimeout(() => drawWlPlots(R), 0);
    const bad = R.rows.filter((r) => !r.ok), flagged = R.rows.filter((r) => r.flag);
    const cvCls = !isFinite(R.cv) ? "g" : R.cv <= 10 ? "ok" : R.cv <= 25 ? "wa" : "er";
    const tiles = `<div class="tiles" style="margin-top:14px">
      <div class="tile"><div class="k">Mean rate</div><div class="v">${sig(R.mean, 3)} <small>mm/y</small></div><div class="s">${sig(R.mpy, 3)} mpy · ${nOk} coupons</div></div>
      <div class="tile ${nOk > 1 ? "" : "g"}"><div class="k">95 % interval ${tipBtn("Mean ± t·s/√n, with Student's t for n − 1 degrees of freedom. With few coupons the interval is wide; that is the honest answer.")}</div><div class="v" style="font-size:20px">${nOk > 1 ? `${sig(R.ci.lo, 3)} – ${sig(R.ci.hi, 3)}` : "–"}</div><div class="s">${nOk > 1 ? `SD ${sig(R.sd, 2)} mm/y` : "needs two or more coupons"}</div></div>
      <div class="tile ${cvCls}"><div class="k">Scatter (CV) ${tipBtn("Coefficient of variation: SD ÷ mean. Under 10 % is tight agreement, 10–25 % fair, over 25 % suggests uneven attack or a handling problem. These bands are a working guide, not a standard.")}</div><div class="v">${isFinite(R.cv) ? fmt(R.cv, 1) + " %" : "–"}</div><div class="s">range ${sig(R.min, 3)}–${sig(R.max, 3)} mm/y</div></div>
      <div class="tile"><div class="k">Fontana class</div><div class="v" style="font-size:20px"><span class="chip ${rateCls(R.mpy)}" style="font-size:15px">${T.fontana(R.mpy)}</span></div><div class="s">of the mean rate [7]</div></div></div>`;
    const notes = [];
    if (R.blank > 0) notes.push(`Each coupon's mass loss is corrected by ${sig(R.blank * 1000, 3)} mg lost by the cleaning control [3].`);
    else notes.push("No cleaning control entered, so metal removed during cleaning is counted as corrosion. Fine if the cleaning is gentle; otherwise run a blank [3].");
    if (flagged.length) notes.push(`<b>${flagged.map((r) => esc(r.id)).join(", ")}</b> sits more than 25 % from the others (highlighted). Check it for pitting, crevice under the holder, or a weighing slip before averaging.`);
    if (bad.length) notes.push(`${bad.map((r) => esc(r.id)).join(", ")} left out: ${bad[0].why}.`);
    const cmp = S.cr ? `<h3 style="font-size:16px;margin:16px 0 4px">Against the polarization result</h3><div class="bars">${[["Weight loss", "mean of " + nOk, R.mean, "#6b7380"], ["Tafel fit", "electrochemical", S.cr.mmy, "#b8602c"], ["Stern–Geary", "electrochemical", S.crSG && S.crSG.mmy, "#62321b"]].map(([n, t, v, c], i, a) => { const mx = Math.max(...a.map((x) => x[2] || 0)); return `<div class="bar"><span>${n} <span class="muted small">${t}</span></span><div class="track"><div class="fill" style="width:${v ? v / mx * 100 : 0}%;background:${c}"></div></div><b>${v ? sig(v, 3) + " mm/y" : "–"}</b></div>`; }).join("")}</div><p class="small muted" style="margin:6px 0 0">${fmt(T.pctDiff(S.cr.mmy, R.mean), 0)} % apart. A scan is a snapshot of minutes; coupons average the whole exposure, so films that build up over time usually make the coupon rate lower.</p>` : `<p class="small muted" style="margin:14px 0 0">Load a polarization scan in the other workspace to compare the two techniques.</p>`;
    $("wlOut").innerHTML = tiles + `<div class="msg ${flagged.length || bad.length ? "wa" : "ok"}">${notes.join(" ")}</div>` + cmp;
    updateSteps();
  }
  // ---------- weight-loss plots ----------
  function axes(g, L, Tm, pw, ph, xs, ys, X, Y, xlab, ylab, xfmt, yfmt) {
    g.font = "12px system-ui, sans-serif"; g.textBaseline = "middle"; g.strokeStyle = "#e2e5e9"; g.lineWidth = 1; g.fillStyle = "#6b7380";
    g.textAlign = "center"; xs.forEach((v) => { g.beginPath(); g.moveTo(X(v), Tm); g.lineTo(X(v), Tm + ph); g.stroke(); g.fillText(xfmt(v), X(v), Tm + ph + 14); });
    g.textAlign = "right"; ys.forEach((v) => { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(L + pw, Y(v)); g.stroke(); g.fillText(yfmt(v), L - 6, Y(v)); });
    g.strokeStyle = "#1a1d22"; g.lineWidth = 1.2; g.strokeRect(L, Tm, pw, ph); g.fillStyle = "#1a1d22"; g.textAlign = "center"; g.fillText(xlab, L + pw / 2, Tm + ph + 32);
    g.save(); g.translate(13, Tm + ph / 2); g.rotate(-Math.PI / 2); g.fillText(ylab, 0, 0); g.restore();
  }
  const ticks = (a, b, n) => { const st = niceStep((b - a) / n), out = []; for (let v = Math.ceil(a / st) * st; v <= b + st * 1e-9; v += st) out.push(+v.toPrecision(12)); return out; };
  function drawWlPlots(R) {
    const good = R.rows.filter((r) => r.ok); $("wlPlots").hidden = !good.length; if (!good.length) return;
    // 1. rate per coupon
    let cv = $("wlRateCv"); if (cv.clientWidth) { const { g, w, h } = setupCanvas(cv), L = 64, Rm = 12, Tm = 14, B = 44, pw = w - L - Rm, ph = h - Tm - B;
      const ys = good.map((r) => r.mmy).concat(R.n > 1 ? [R.ci.lo, R.ci.hi] : []).concat([R.mean * 0.75, R.mean * 1.25]), y0 = Math.min(...ys) * 0.97, y1 = Math.max(...ys) * 1.03;
      const X = (k) => L + (k + 0.5) / good.length * pw, Y = (v) => Tm + (1 - (v - y0) / (y1 - y0)) * ph;
      g.fillStyle = "rgba(184,96,44,0.12)"; if (R.n > 1) g.fillRect(L, Y(R.ci.hi), pw, Y(R.ci.lo) - Y(R.ci.hi));
      axes(g, L, Tm, pw, ph, [], ticks(y0, y1, 5), X, Y, "coupon", "rate (mm/y)", () => "", (v) => sig(v, 3));
      g.textAlign = "center"; g.fillStyle = "#555c68"; good.forEach((r, k) => g.fillText(r.id || "#" + (k + 1), X(k), Tm + ph + 14));
      g.setLineDash([5, 4]); g.strokeStyle = "#9aa2ad"; g.lineWidth = 1.2; [0.75, 1.25].forEach((f) => { g.beginPath(); g.moveTo(L, Y(R.mean * f)); g.lineTo(L + pw, Y(R.mean * f)); g.stroke(); }); g.setLineDash([]);
      g.strokeStyle = "#9a4c22"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(L, Y(R.mean)); g.lineTo(L + pw, Y(R.mean)); g.stroke();
      g.fillStyle = "#9a4c22"; g.textAlign = "left"; g.font = "600 12px system-ui, sans-serif"; g.fillText(`mean ${sig(R.mean, 3)}`, L + 6, Y(R.mean) - 9);
      good.forEach((r, k) => { g.beginPath(); g.arc(X(k), Y(r.mmy), 6, 0, 6.283); g.fillStyle = r.flag ? "#f59e0b" : "#1a1d22"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); });
      $("wlRateCap").textContent = `${R.n} coupons · mean ${sig(R.mean, 3)} mm/y${R.n > 1 ? ` · 95 % interval ${sig(R.ci.lo, 3)}–${sig(R.ci.hi, 3)}` : ""} · dashed: ±25 % of the mean.`;
      cv.setAttribute("aria-label", "Rate of each coupon: " + good.map((r) => `${r.id} ${sig(r.mmy, 3)} mm/y`).join(", ") + `; mean ${sig(R.mean, 3)}.`); }
    // 2. mass loss per area vs time, line through origin
    cv = $("wlTimeCv"); if (cv.clientWidth) { const { g, w, h } = setupCanvas(cv), L = 64, Rm = 14, Tm = 14, B = 44, pw = w - L - Rm, ph = h - Tm - B;
      const P = good.map((r) => ({ t: r.hours, y: r.W * 1000 / r.area, id: r.id, flag: r.flag })), tMax = Math.max(...P.map((p) => p.t)) * 1.1, yMax = Math.max(...P.map((p) => p.y)) * 1.15;
      const k = P.reduce((a, p) => a + p.t * p.y, 0) / P.reduce((a, p) => a + p.t * p.t, 0);   // least squares through the origin
      const X = (v) => L + v / tMax * pw, Y = (v) => Tm + (1 - v / yMax) * ph;
      axes(g, L, Tm, pw, ph, ticks(0, tMax, 5), ticks(0, yMax, 5), X, Y, "exposure time (h)", "mass loss (mg/cm²)", (v) => sig(v, 3), (v) => sig(v, 3));
      g.strokeStyle = "#9a4c22"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(tMax), Y(k * tMax)); g.stroke();
      P.forEach((p) => { g.beginPath(); g.arc(X(p.t), Y(p.y), 6, 0, 6.283); g.fillStyle = p.flag ? "#f59e0b" : "#1a1d22"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); });
      const rho = num($("wlRho").value), cr = k / 1000 / rho * 10 * 8760;   // mg/cm²/h → mm/y
      g.fillStyle = "#9a4c22"; g.textAlign = "left"; g.font = "600 12px system-ui, sans-serif"; g.fillText(`slope ${sig(k, 3)} mg/cm²·h → ${sig(cr, 3)} mm/y`, L + 8, Tm + 12);
      const oneT = new Set(P.map((p) => p.t)).size === 1;
      $("wlTimeCap").textContent = oneT ? "All coupons share one exposure time, so the points stack. Pull coupons at several times to see whether the rate slows." : "Points below the line at long times mean the rate is slowing, often as a protective film forms.";
      cv.setAttribute("aria-label", `Mass loss per area against time; slope ${sig(k, 3)} mg per cm² per hour, ${sig(cr, 3)} mm per year.`); }
    // detection limit for the pop-up
    const A = good.reduce((a, r) => a + r.area, 0) / good.length, Th = good.reduce((a, r) => a + r.hours, 0) / good.length, rho = num($("wlRho").value);
    const lim = 8.76e4 * 0.0002 / (A * Th * rho);
    $("wlLimit").innerHTML = `With a 0.1 mg balance, two weighings make a mass loss below about 0.2 mg unreliable. For your coupons (${sig(A, 3)} cm², ${sig(Th, 3)} h, ρ ${sig(rho, 3)} g/cm³) that is a rate of about <b>${sig(lim, 2)} mm/y</b>. Your mean, ${sig(R.mean, 3)} mm/y, is ${sig(R.mean / lim, 2)} times that${R.mean / lim < 10 ? ": close to the limit, so expose longer or use larger coupons" : ", comfortably above it"}. This is an estimate, not a value from a standard.`;
  }
  // ---------- repeated cleaning (G1 7.1.2.1) ----------
  function cycOptions() { const sel = $("cycCoupon"), cur = sel.value; sel.innerHTML = S.coupons.map((c, k) => `<option value="${k}">${esc(c.id || "#" + (k + 1))}</option>`).join(""); if (cur && +cur < S.coupons.length) sel.value = cur; }
  function renderCyc() {
    const k = +$("cycCoupon").value || 0, c = S.coupons[k] || {}, m0 = num(c.m0), masses = $("cycMasses").value.split(/[,;\s]+/).filter(Boolean).map(Number);
    const r = isFinite(m0) ? T.cleaningCycles(m0, masses, Math.round(num($("cycFrom").value))) : { ok: false, why: "enter this coupon's mass before exposure in the table" };
    S.cyc = r.ok ? { k, r } : null; $("cycApply").disabled = !r.ok;
    const cv = $("cycCv"); if (!cv.clientWidth) return;
    const { g, w, h } = setupCanvas(cv), L = 76, Rm = 14, Tm = 14, B = 44, pw = w - L - Rm, ph = h - Tm - B;
    if (!r.ok) { g.fillStyle = "#555c68"; g.font = "14px system-ui, sans-serif"; g.textAlign = "center"; g.fillText(masses.length ? "Can't fit yet: " + r.why : "Enter the masses after each cleaning cycle", w / 2, h / 2); $("cycCap").textContent = ""; return; }
    const ms = r.pts.map((p) => p.m).concat([r.mZero]), y0 = Math.min(...ms), y1 = Math.max(...ms), pad = (y1 - y0) * 0.12 || 0.0005, cMax = r.pts.length + 0.5;
    const X = (v) => L + v / cMax * pw, Y = (v) => Tm + (1 - (v - (y0 - pad)) / (y1 - y0 + 2 * pad)) * ph;
    axes(g, L, Tm, pw, ph, r.pts.map((p) => p.c).concat([0]), ticks(y0 - pad, y1 + pad, 5), X, Y, "cleaning cycle", "coupon mass (g)", (v) => String(v), (v) => fmt(v, 4));
    g.setLineDash([6, 4]); g.strokeStyle = "#9a4c22"; g.lineWidth = 2; g.beginPath(); g.moveTo(X(0), Y(r.mZero)); g.lineTo(X(r.pts.length), Y(r.mZero + r.slope * r.pts.length)); g.stroke(); g.setLineDash([]);
    g.strokeStyle = "#6b7380"; g.lineWidth = 1.5; g.beginPath(); r.pts.forEach((p, i) => (i ? g.lineTo(X(p.c), Y(p.m)) : g.moveTo(X(p.c), Y(p.m)))); g.stroke();
    r.pts.forEach((p) => { g.beginPath(); g.arc(X(p.c), Y(p.m), 5.5, 0, 6.283); g.fillStyle = p.c >= r.from ? "#9a4c22" : "#1a1d22"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); });
    g.beginPath(); g.arc(X(0), Y(r.mZero), 7, 0, 6.283); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = "#9a4c22"; g.lineWidth = 3; g.stroke();
    g.fillStyle = "#7c3d1e"; g.font = "600 12px system-ui, sans-serif"; g.textAlign = "left"; g.fillText(`zero-cycle mass ${fmt(r.mZero, 4)} g`, X(0) + 12, Y(r.mZero) - 12);
    $("cycCap").innerHTML = `Steady line from cycle ${r.from}: ${sig(r.perCycle * 1000, 2)} mg of base metal per cycle. Corrected mass loss: <b>${sig(r.lossCorr * 1000, 4)} mg</b> (${fmt(m0, 4)} − ${fmt(r.mZero, 4)} g). Using the last weighing instead would add ${sig((r.mZero - r.pts[r.pts.length - 1].m) * 1000, 2)} mg of cleaning loss.`;
  }
  ["cycCoupon", "cycMasses", "cycFrom"].forEach((id) => $(id).addEventListener("input", renderCyc));
  $("cycCoupon").addEventListener("change", renderCyc);
  $("cycApply").addEventListener("click", () => { if (!S.cyc) return; S.coupons[S.cyc.k].m1 = S.cyc.r.mZero.toFixed(5); wlTable(); $("wlNote").textContent = `${S.coupons[S.cyc.k].id}: mass after cleaning set to the zero-cycle value. If you use this, leave the cleaning control empty so the correction isn't counted twice.`; });
  $("cycExample").addEventListener("click", () => { if (!S.coupons[0].m0) $("wlExample").click(); $("cycCoupon").value = "0"; $("cycMasses").value = "10.1700, 10.1492, 10.1488, 10.1484, 10.1480"; $("cycFrom").value = 2; renderCyc(); });
  $("wlCyc").addEventListener("toggle", () => { if ($("wlCyc").open) { cycOptions(); renderCyc(); } });
  // ---------- pop-up: science and limits ----------
  $("wlSciBtn").addEventListener("click", () => $("wlSci").showModal());
  $("wlSci").addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target === $("wlSci")) $("wlSci").close(); const t = e.target.closest("[data-dt]"); if (t) { $("wlSci").querySelectorAll("[data-dt]").forEach((b) => { b.setAttribute("aria-selected", b === t); $(b.dataset.dt).hidden = b !== t; }); } });

  // ---------- technique switch ----------
  function setMode(m) {
    $("m-pol").setAttribute("aria-selected", m === "pol"); $("m-wl").setAttribute("aria-selected", m === "wl");
    $("polWs").hidden = m !== "pol"; $("wlWs").hidden = m !== "wl";
    if (m === "wl" && !$("wlRho").value) { $("wlMat").value = $("mat").value; setWlMat(); }
    if (m === "pol") setTimeout(() => { drawTafel(); drawRp(); }, 30); else renderWL();
    if (m === "pol" && C[0].res) renderKeys();
  }
  $("m-pol").addEventListener("click", () => setMode("pol")); $("m-wl").addEventListener("click", () => setMode("wl"));
  function renderDecisions() {
    validate("allow");
    const al = num($("allow").value), life = (cr) => (cr && al > 0 ? sig(T.serviceLife(al, cr.mmy), 3) + " years" : "–");
    $("lifeOut").innerHTML = `<table><thead><tr><th>Rate used</th><th>mm/y</th><th>Life</th></tr></thead><tbody>
      <tr><td>Tafel fit</td><td>${S.cr ? sig(S.cr.mmy, 3) : "–"}</td><td><b>${life(S.cr)}</b></td></tr><tr><td>Stern–Geary</td><td>${S.crSG ? sig(S.crSG.mmy, 3) : "–"}</td><td>${life(S.crSG)}</td></tr><tr><td>Weight loss</td><td>${S.crWL ? sig(S.crWL.mmy, 3) : "–"}</td><td>${life(S.crWL)}</td></tr></tbody></table>
      ${S.spread && S.cr && al > 0 ? (() => { const ew = num($("ew").value), rho = num($("rho").value), a = T.serviceLife(al, T.rateG102(S.spread.p90, ew, rho).mmy), b = T.serviceLife(al, T.rateG102(S.spread.p10, ew, rho).mmy); return `<p class="small" style="margin:6px 0 0">Across acceptable fit windows the Tafel life ranges <b>${sig(a, 3)}–${sig(b, 3)} years</b>.</p>`; })() : ""}
      <p class="small" style="margin:6px 0 0">Design on the highest rate, which gives the shortest life. Uniform corrosion only; pitting or crevice attack can shorten it sharply.</p>`;
    const r1 = C[0].res, r2 = C[1].res, ew = num($("ew").value), rho = num($("rho").value);
    if (!C[1].prep) { $("cmpOut").innerHTML = `<p class="small" style="margin:0">Load a second scan at the top (for example with an inhibitor) to compare it here. You'll get both results side by side and the inhibitor efficiency.</p>`; return; }
    const row = (k, a, b) => `<tr><td>${k}</td><td>${a}</td><td>${b}</td></tr>`, g = (r, f) => (r && r.ok ? f(r) : "–");
    const n1 = esc($("label1").value || "Curve 1"), n2 = esc($("label2").value || "Curve 2");
    let ie = "";
    if (r1 && r1.ok && r2 && r2.ok) { const v = T.inhibitorEfficiency(r1.icorr, r2.icorr); ie = `<div class="kvs" style="grid-template-columns:1fr;margin-top:10px">${kv("Inhibitor efficiency (if Curve 2 has the inhibitor)", fmt(v, 1) + " %", `IE = (i<sub>corr,1</sub> − i<sub>corr,2</sub>) / i<sub>corr,1</sub> × 100${v < 0 ? " · negative: Curve 2 corrodes faster" : ""}`, "main")}</div>`; }
    $("cmpOut").innerHTML = `<div class="scroll"><table><thead><tr><th></th><th><span style="color:#6b7380">■</span> ${n1}</th><th><span style="color:var(--c2)">■</span> ${n2}</th></tr></thead><tbody>
      ${row("E<sub>corr</sub> (mV)", fmt(C[0].prep.ecorr * 1000, 0), fmt(C[1].prep.ecorr * 1000, 0))}
      ${row("i<sub>corr</sub> (µA/cm²)", g(r1, (r) => sig(uA(r.icorr), 3)), g(r2, (r) => sig(uA(r.icorr), 3)))}
      ${row("β<sub>a</sub> / β<sub>c</sub> (mV/dec)", g(r1, (r) => fmt(r.fa.beta * 1000, 0) + " / " + fmt(r.fc.beta * 1000, 0)), g(r2, (r) => fmt(r.fa.beta * 1000, 0) + " / " + fmt(r.fc.beta * 1000, 0)))}
      ${row("Rate (mm/y)", g(r1, (r) => sig(T.rateG102(r.icorr, ew, rho).mmy, 3)), g(r2, (r) => sig(T.rateG102(r.icorr, ew, rho).mmy, 3)))}
      ${row("Rating", g(r1, (r) => T.fontana(T.rateG102(r.icorr, ew, rho).mpy)), g(r2, (r) => T.fontana(T.rateG102(r.icorr, ew, rho).mpy)))}</tbody></table></div>${ie}
      <p class="small" style="margin:6px 0 0">Curve 2 uses the same method and rules; its windows are found automatically.</p>`;
  }

  // ---------- plots ----------
  function setupCanvas(cv) { const w = cv.clientWidth, h = +cv.dataset.h, d = Math.min(3, Math.max(2, window.devicePixelRatio || 1)); cv.style.height = h + "px"; cv.width = Math.round(w * d); cv.height = Math.round(h * d); const g = cv.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return { g, w, h }; }
  const SUP = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
  const pow10 = (k) => "10" + String(k).split("").map((c) => SUP[c]).join("");
  function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  function drawTafel() {
    const cv = $("tafelCv"); if (!C[0].prep || !cv.clientWidth) return;
    const show = S.view === "both" ? [0, 1] : S.view === "2" && C[1].prep ? [1] : [0];
    const { g, w, h } = setupCanvas(cv), ref = refName(), all = show.flatMap((k) => C[k].prep.pts);
    const L = w < 500 ? 60 : 74, R = w < 500 ? 10 : 18, Tm = 18, B = 50, pw = w - L - R, ph = h - Tm - B;
    let x0 = Math.floor(Math.min(...all.map((p) => p.logi))), x1 = Math.ceil(Math.max(...all.map((p) => p.logi)));
    show.forEach((k) => { const r = C[k].res; if (r && r.ok) x0 = Math.min(x0, Math.floor(Math.log10(r.icorr))); }); x0 = Math.max(x0, x1 - 7);
    const y0 = Math.min(...all.map((p) => p.E)), y1 = Math.max(...all.map((p) => p.E)), pad = (y1 - y0) * 0.04;
    const X = (v) => L + ((v - x0) / (x1 - x0)) * pw, Y = (v) => Tm + (1 - (v - (y0 - pad)) / (y1 - y0 + 2 * pad)) * ph;
    g.font = "12.5px system-ui, sans-serif"; g.textBaseline = "middle";
    const main = show.includes(0) ? 0 : 1, P0 = C[main].prep, r0 = C[main].res;
    if (S.method !== "full" && show.length === 1) {
      const wv = main === 0 ? getWin() : C[1].win;
      if (wv) { const band = (lo, hi, sign, col) => { const a = P0.ecorr + sign * lo, b = P0.ecorr + sign * hi; g.fillStyle = col; g.fillRect(L, Math.min(Y(a), Y(b)), pw, Math.abs(Y(a) - Y(b))); };
        if (S.method !== "cathodic") band(wv.aLo, wv.aHi, 1, "rgba(184,96,44,0.10)"); if (S.method !== "anodic") band(wv.cLo, wv.cHi, -1, "rgba(98,50,27,0.10)"); }
      const em = num($("etaMin").value); g.fillStyle = "rgba(107,115,128,0.10)"; g.fillRect(L, Y(P0.ecorr + em), pw, Y(P0.ecorr - em) - Y(P0.ecorr + em));
      g.fillStyle = "#6b7380"; g.textAlign = "right"; g.fillText(`±${Math.round(em * 1000)} mV: not used for the lines`, L + pw - 6, Y(P0.ecorr + em) + 10);
    }
    g.strokeStyle = "#e2e5e9"; g.lineWidth = 1; g.fillStyle = "#6b7380"; g.textAlign = "center";
    for (let k = x0; k <= x1; k++) { g.beginPath(); g.moveTo(X(k), Tm); g.lineTo(X(k), Tm + ph); g.stroke(); g.fillText(pow10(k), X(k), Tm + ph + 16); }
    const step = niceStep((y1 - y0) / 8); g.textAlign = "right";
    for (let v = Math.ceil((y0 - pad) / step) * step; v <= y1 + pad; v += step) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(L + pw, Y(v)); g.stroke(); g.fillText(fmt(v, step < 0.01 ? 3 : 2), L - 8, Y(v)); }
    g.strokeStyle = "#1a1d22"; g.lineWidth = 1.2; g.strokeRect(L, Tm, pw, ph);
    g.fillStyle = "#1a1d22"; g.textAlign = "center"; g.fillText("|i| (A/cm²)", L + pw / 2, h - 12);
    g.save(); g.translate(w < 500 ? 9 : 16, Tm + ph / 2); g.rotate(-Math.PI / 2); g.fillText(`E (V${ref.id === "asis" ? ", as reported" : " vs " + ref.name.split(" (")[0]})${irOpt() ? ", iR-corrected" : ""}`, 0, 0); g.restore();
    g.save(); g.beginPath(); g.rect(L, Tm, pw, ph); g.clip();
    show.forEach((k) => {
      const P = C[k].prep, r = C[k].res, col = show.length > 1 ? (k === 0 ? "#e9ad82" : "#9aa2ad") : "#6b7380", aCol = k === 0 ? "#b8602c" : "#414852", cCol = k === 0 ? "#62321b" : "#1a1d22";
      g.setLineDash([5, 4]); g.strokeStyle = col; g.lineWidth = 1; g.globalAlpha = 0.6; g.beginPath(); g.moveTo(L, Y(P.ecorr)); g.lineTo(L + pw, Y(P.ecorr)); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); P.pts.forEach((p, j) => { const px = X(Math.max(p.logi, x0)), py = Y(p.E); j ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke();
      if (!r || !r.ok) return;
      if (S.method === "full") {
        const f = r.full; g.strokeStyle = k === 0 ? "#9a4c22" : "#555c68"; g.lineWidth = 2.4; g.setLineDash([7, 4]); g.beginPath(); let first = true;
        for (let E = f.ecorr - f.range; E <= f.ecorr + f.range; E += 0.001) { const i = f.model(E); if (!i) continue; const px = X(Math.log10(Math.abs(i))), py = Y(E); if (first) { g.moveTo(px, py); first = false; } else g.lineTo(px, py); } g.stroke(); g.setLineDash([]);
        const lic = Math.log10(f.icorr); g.lineWidth = 1.4; g.globalAlpha = 0.8;
        [[f.ba, aCol], [-f.bc, cCol]].forEach(([b, cc]) => { g.strokeStyle = cc; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(lic), Y(f.ecorr)); g.lineTo(X(lic + 2.5), Y(f.ecorr + b * 2.5)); g.stroke(); }); g.setLineDash([]); g.globalAlpha = 1;
      } else {
        const wv = k === 0 ? getWin() : C[1].win, dots = (side, lo, hi, cc) => { g.fillStyle = cc; P.pts.forEach((p) => { const e = side === "a" ? p.eta : -p.eta; if (e >= lo && e <= hi && (side === "a" ? p.i > 0 : p.i < 0)) { g.beginPath(); g.arc(X(p.logi), Y(p.E), 2.1, 0, 6.283); g.fill(); } }); };
        if (S.method !== "cathodic") dots("a", wv.aLo, wv.aHi, aCol); if (S.method !== "anodic") dots("c", wv.cLo, wv.cHi, cCol);
        const line = (f, cc, dash) => { if (!f || !f.ok) return; const xa = Math.log10(r.icorr) - 0.4, xb = f.logiMax + 0.6; g.strokeStyle = cc; g.lineWidth = 2.4; g.setLineDash(dash); g.beginPath(); g.moveTo(X(xa), Y(f.a + f.b * xa)); g.lineTo(X(xb), Y(f.a + f.b * xb)); g.stroke(); g.setLineDash([]); };
        if (S.method !== "cathodic") line(r.fa, aCol, []); if (S.method !== "anodic") line(r.fc, cCol, [9, 4]);
      }
      const ix = X(Math.log10(r.icorr)), iy = Y(r.eInt), mc = k === 0 ? "#9a4c22" : "#414852";
      g.setLineDash([3, 3]); g.strokeStyle = mc; g.lineWidth = 1.2; g.beginPath(); g.moveTo(ix, iy); g.lineTo(ix, Tm + ph); g.stroke(); g.setLineDash([]);
      g.fillStyle = "#fff"; g.strokeStyle = mc; g.lineWidth = 2.5; g.beginPath(); g.arc(ix, iy, 6, 0, 6.283); g.fill(); g.stroke();
      const t = `${show.length > 1 ? (k === 0 ? "1: " : "2: ") : ""}icorr ${sig(uA(r.icorr), 3)} µA/cm²`; g.font = "700 13px system-ui, sans-serif"; const tw = g.measureText(t).width + 14;
      const bx = Math.min(Math.max(ix + 10, L + 4), L + pw - tw - 4), by = iy + (k === 0 ? 18 : -18); g.fillStyle = "rgba(255,255,255,0.93)"; g.fillRect(bx, by - 11, tw, 22); g.strokeStyle = mc; g.lineWidth = 1; g.strokeRect(bx, by - 11, tw, 22); g.fillStyle = mc; g.textAlign = "left"; g.fillText(t, bx + 7, by); g.font = "12.5px system-ui, sans-serif";
    });
    g.restore();
    // legend
    g.textAlign = "left"; g.fillStyle = "#1a1d22"; let lx = L + 10; const ly = Tm + 14;
    const items = show.length > 1 ? [["#b8602c", $("label1").value || "Curve 1", []], ["#414852", $("label2").value || "Curve 2", []]] : S.method === "full" ? [["#6b7380", "measured", []], ["#9a4c22", "whole-curve fit", [7, 4]]] : [["#6b7380", "measured", []], ["#b8602c", "anodic line", []], ["#62321b", "cathodic line", [9, 4]]];
    let ly2 = ly;
    items.forEach(([c, t, d]) => { const wd = 46 + g.measureText(t).width; if (lx > L + 10 && lx + wd > L + pw - 6) { lx = L + 10; ly2 += 18; } g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(lx - 3, ly2 - 9, wd - 8, 18); g.fillStyle = "#1a1d22"; g.strokeStyle = c; g.lineWidth = 2.4; g.setLineDash(d); g.beginPath(); g.moveTo(lx, ly2); g.lineTo(lx + 26, ly2); g.stroke(); g.setLineDash([]); g.fillText(t, lx + 32, ly2); lx += wd; });
    if (show.some((k) => C[k].demo)) { g.fillStyle = "#555c68"; g.textAlign = "right"; g.font = "600 12.5px system-ui, sans-serif"; g.fillText(pw < 420 ? "Published params [12]" : "Rebuilt from published parameters [12]", L + pw - 8, Tm + ph - 14); }
    $("legendNote").innerHTML = show.length > 1 ? "Copper: Curve 1 · grey: Curve 2 · solid anodic, dashed cathodic · ○ i<sub>corr</sub>" : S.method === "full" ? "Grey: measured · dashed copper: Butler–Volmer fit · ○ i<sub>corr</sub>" : "Tinted bands: fit windows · grey band: ±" + Math.round(num($("etaMin").value) * 1000) + " mV, never fitted · ○ i<sub>corr</sub>";
  }
  function drawRp() {
    const cv = $("rpCv"); if (!C[0].prep || !cv.clientWidth) return;
    const P = C[0].prep, { g, w, h } = setupCanvas(cv), win = num($("rpWin").value), sel = P.pts.filter((p) => Math.abs(p.eta) <= win * 2);
    if (sel.length < 3) return;
    const L = 64, R = 14, Tm = 14, B = 42, pw = w - L - R, ph = h - Tm - B, xi = sel.map((p) => uA(p.i)), x0 = Math.min(...xi), x1 = Math.max(...xi), y0 = P.ecorr - win * 2, y1 = P.ecorr + win * 2;
    const X = (v) => L + ((v - x0) / (x1 - x0 || 1)) * pw, Y = (v) => Tm + (1 - (v - y0) / (y1 - y0)) * ph;
    g.font = "12px system-ui, sans-serif"; g.textBaseline = "middle"; g.fillStyle = "rgba(184,96,44,0.08)"; g.fillRect(L, Y(P.ecorr + win), pw, Y(P.ecorr - win) - Y(P.ecorr + win));
    g.strokeStyle = "#1a1d22"; g.lineWidth = 1.2; g.strokeRect(L, Tm, pw, ph); g.fillStyle = "#6b7380"; g.textAlign = "center"; const xs = niceStep((x1 - x0) / 5);
    for (let v = Math.ceil(x0 / xs) * xs; v <= x1; v += xs) g.fillText(sig(v, 2), X(v), Tm + ph + 14);
    g.textAlign = "right"; for (const v of [y0, P.ecorr, y1]) g.fillText(fmt(v * 1000, 0), L - 6, Y(v));
    g.fillStyle = "#1a1d22"; g.textAlign = "center"; g.fillText("i (µA/cm²)", L + pw / 2, h - 10); g.save(); g.translate(14, Tm + ph / 2); g.rotate(-Math.PI / 2); g.fillText("E (mV)", 0, 0); g.restore();
    g.fillStyle = "#6b7380"; sel.forEach((p) => { g.beginPath(); g.arc(X(uA(p.i)), Y(p.E), 2, 0, 6.283); g.fill(); });
    const sg = C[0].sg; if (sg && sg.ok) { const f = sg.fit, ia = x0 * 1e-6, ib = x1 * 1e-6; g.strokeStyle = "#b8602c"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(X(uA(ia)), Y(f.icpt + f.slope * ia)); g.lineTo(X(uA(ib)), Y(f.icpt + f.slope * ib)); g.stroke(); }
  }
  function drawMini(cv, o) {
    if (!cv || !cv.clientWidth) return;
    const { g, w, h } = setupCanvas(cv), L = 44, R = 12, Tm = 12, B = 30, pw = w - L - R, ph = h - Tm - B;
    const X = (v) => L + ((v - o.xr[0]) / (o.xr[1] - o.xr[0])) * pw, Y = (v) => Tm + (1 - (v - o.yr[0]) / (o.yr[1] - o.yr[0])) * ph;
    g.font = "11.5px system-ui, sans-serif"; g.textBaseline = "middle";
    (o.bands || []).forEach((b) => { g.fillStyle = b.col; g.fillRect(L, Y(b.y1), pw, Y(b.y0) - Y(b.y1)); });
    g.strokeStyle = "#e2e5e9"; g.lineWidth = 1; g.fillStyle = "#6b7380"; g.textAlign = "center";
    for (let k = Math.ceil(o.xr[0]); k <= o.xr[1]; k++) { g.beginPath(); g.moveTo(X(k), Tm); g.lineTo(X(k), Tm + ph); g.stroke(); g.fillText(pow10(k), X(k), Tm + ph + 12); }
    g.strokeStyle = "#1a1d22"; g.lineWidth = 1.1; g.strokeRect(L, Tm, pw, ph);
    g.fillStyle = "#1a1d22"; g.fillText(o.xlab, L + pw / 2, h - 7); g.save(); g.translate(12, Tm + ph / 2); g.rotate(-Math.PI / 2); g.fillText(o.ylab, 0, 0); g.restore();
    g.save(); g.beginPath(); g.rect(L, Tm, pw, ph); g.clip();
    (o.lines || []).forEach((ln) => { g.strokeStyle = ln.col; g.lineWidth = ln.w || 2; g.setLineDash(ln.dash || []); g.beginPath(); ln.pts.forEach((p, k) => (k ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.stroke(); });
    g.setLineDash([]); (o.dots || []).forEach((d) => { g.fillStyle = "#fff"; g.strokeStyle = d.col || "#9a4c22"; g.lineWidth = 2.2; g.beginPath(); g.arc(X(d.x), Y(d.y), 5, 0, 6.283); g.fill(); g.stroke(); });
    g.restore();
    (o.notes || []).forEach((n) => { g.font = (n.b ? "700 " : "") + "11.5px system-ui, sans-serif"; g.fillStyle = n.col || "#414852"; g.textAlign = n.al || "left"; g.fillText(n.t, X(n.x), Y(n.y)); });
  }
  function curve(model, from, to) { const pts = []; for (let eta = from; eta <= to + 1e-9; eta += 0.002) { const r = model(eta); if (r && isFinite(r[0])) pts.push(r); } return pts; }
  function drawExamples() {
    const i0 = 1e-5, ba = 0.06, bc = 0.12, lg = (i) => Math.log10(Math.max(Math.abs(i), 1e-12)), ia = (e) => i0 * Math.pow(10, e / ba), ic = (e) => i0 * Math.pow(10, -e / bc);
    const tafA = [[lg(i0) - 0.8, -0.8 * ba], [lg(i0) + 3, 3 * ba]], tafC = [[lg(i0) - 0.8, 0.8 * bc], [lg(i0) + 2.6, -2.6 * bc]];
    const zone = [{ y0: -0.05, y1: 0.05, col: "rgba(90,100,115,0.10)" }], base = { xr: [-7, -2], yr: [-0.32, 0.22], ylab: "η (V)", xlab: "|i| (A/cm²)" }, good = curve((e) => [lg(ia(e) - ic(e)), e], -0.3, 0.2);
    drawMini($("ex0"), { ...base, bands: zone, lines: [{ pts: good, col: "#6b7380" }, { pts: tafA, col: "#b8602c", w: 1.8, dash: [5, 3] }, { pts: tafC, col: "#62321b", w: 1.8, dash: [5, 3] }], dots: [{ x: lg(i0), y: 0 }],
      notes: [{ x: -4.6, y: 0.17, t: "anodic Tafel line", col: "#b8602c", b: 1 }, { x: -4.2, y: -0.27, t: "cathodic Tafel line", col: "#62321b", b: 1 }, { x: -6.9, y: 0.065, t: "±50 mV: not fitted", col: "#6b7380" }, { x: lg(i0) + 0.12, y: -0.04, t: "icorr", col: "#9a4c22", b: 1 }] });
    const iL = 6e-5, icd = (e) => { const c = ic(e); return c / (1 + c / iL); };
    drawMini($("ex1"), { ...base, bands: zone, lines: [{ pts: curve((e) => [lg(ia(e) - icd(e)), e], -0.3, 0.2), col: "#6b7380" }, { pts: tafC, col: "#62321b", w: 1.5, dash: [5, 3] }], notes: [{ x: -4.15, y: -0.22, t: "flat: limiting current", col: "#b91c1c", b: 1 }, { x: -3.6, y: -0.29, t: "dashed = true Tafel line", col: "#62321b" }] });
    const Ru = 300, ir = curve((e) => { const i = ia(e) - ic(e); return [lg(i), e + i * Ru]; }, -0.42, 0.24);
    drawMini($("ex2"), { ...base, bands: zone, lines: [{ pts: ir, col: "#6b7380" }, { pts: tafA, col: "#b8602c", w: 1.5, dash: [5, 3] }, { pts: tafC, col: "#62321b", w: 1.5, dash: [5, 3] }], notes: [{ x: -4.6, y: 0.16, t: "bends up: E lost as iR", col: "#b91c1c", b: 1, al: "right" }, { x: -4.5, y: -0.27, t: "bends down", col: "#b91c1c", b: 1, al: "right" }] });
    const ipass = 3e-6, sw = (e) => 1 / (1 + Math.exp((e - 0.13) / 0.008)), iap = (e) => ia(e) * sw(e) + ipass * (1 - sw(e));
    drawMini($("ex3"), { ...base, yr: [-0.32, 0.32], bands: zone, lines: [{ pts: curve((e) => [lg(iap(e) - ic(e)), e], -0.3, 0.3), col: "#6b7380" }, { pts: tafA, col: "#b8602c", w: 1.5, dash: [5, 3] }], notes: [{ x: -5.6, y: 0.25, t: "passive: current drops", col: "#b91c1c", b: 1 }, { x: -3.1, y: 0.12, t: "active peak", col: "#b8602c", b: 1 }] });
    drawMini($("explainCv"), { xr: [-7, -2], yr: [-0.3, 0.2], ylab: "η = E − Ecorr (V)", xlab: "|i| (A/cm²)", bands: [{ y0: -0.05, y1: 0.05, col: "rgba(90,100,115,0.10)" }, { y0: 0.05, y1: 0.12, col: "rgba(180,83,9,0.12)" }, { y0: -0.17, y1: -0.05, col: "rgba(29,78,216,0.10)" }],
      lines: [{ pts: good, col: "#6b7380", w: 2.2 }, { pts: tafA, col: "#b8602c", w: 2, dash: [6, 3] }, { pts: tafC, col: "#62321b", w: 2, dash: [6, 3] }, { pts: [[lg(i0), -0.3], [lg(i0), 0]], col: "#9a4c22", w: 1.4, dash: [3, 3] }], dots: [{ x: lg(i0), y: 0 }],
      notes: [{ x: -6.9, y: -0.032, t: "Ecorr: measured i = 0", col: "#414852" }, { x: -3.25, y: 0.085, t: "anodic window: ≥ 50 mV, ≥ 1 decade → βa", col: "#b8602c", b: 1 }, { x: -3.25, y: -0.11, t: "cathodic window → βc", col: "#62321b", b: 1 }, { x: lg(i0) + 0.1, y: -0.27, t: "icorr = where the lines meet", col: "#9a4c22", b: 1 }, { x: -6.9, y: 0.035, t: "±50 mV: curved, not fitted", col: "#6b7380" }] });
  }

  // ---------- downloads ----------
  function rows() {
    const r = C[0].res, ref = refName(), m = T.MATERIALS.find((x) => x.id === $("mat").value);
    const out = [["file", C[0].name + (C[0].demo ? " (rebuilt from published parameters [12], not raw data)" : "")], ["file_format", C[0].parsed ? C[0].parsed.format : ""], ["metal", m.name], ["EW", $("ew").value], ["density_g_cm3", $("rho").value], ["area_cm2", $("area").value], ["reference_electrode", ref.name], ["scan_rate_mV_s", $("scanRate").value], ["iR_correction", $("irMode").value === "eis" ? "Ru = " + $("ru").value + " ohm (EIS)" : $("irMode").selectedOptions[0].text], ["method", methodName[S.method]]];
    if (r && r.ok) {
      const w = getWin();
      if (S.method !== "full") out.push(["fit_start_rule_mV", Math.round(w.etaMin * 1000)], ["anodic_window_mV", `${Math.round(w.aLo * 1000)} to ${Math.round(w.aHi * 1000)}`], ["cathodic_window_mV", `${Math.round(w.cLo * 1000)} to ${Math.round(w.cHi * 1000)}`]);
      else out.push(["fit_range_mV", "±" + Math.round(num($("bvRange").value) * 1000)], ["limiting_current_uA_cm2", r.full.useIL ? sig(uA(r.full.iL), 4) : "not used"], ["fit_R2_log_i", fmt(r.full.r2, 4)]);
      out.push(["ecorr_mV", fmt(C[0].prep.ecorr * 1000, 1)], ["ecorr_mV_vs_SHE", fmt((C[0].prep.ecorr + ref.vsShe) * 1000, 1)], ["ba_mV_dec", fmt(r.fa.beta * 1000, 1)], ["ba_95pc_pm", isFinite(r.fa.seBeta) ? fmt(1.96 * r.fa.seBeta * 1000, 1) : ""], ["bc_mV_dec", fmt(r.fc.beta * 1000, 1)], ["bc_95pc_pm", isFinite(r.fc.seBeta) ? fmt(1.96 * r.fc.seBeta * 1000, 1) : ""],
        ["icorr_uA_cm2", sig(uA(r.icorr), 4)], ["icorr_95pc_low", sig(uA(r.ci.lo), 4)], ["icorr_95pc_high", sig(uA(r.ci.hi), 4)]);
      if (S.spread) out.push(["icorr_window_p10", sig(uA(S.spread.p10), 4)], ["icorr_window_p90", sig(uA(S.spread.p90), 4)]);
      if (S.cr) out.push(["cr_mm_y", sig(S.cr.mmy, 4)], ["cr_mpy", sig(S.cr.mpy, 4)], ["mr_g_m2_d", sig(S.cr.mr, 4)], ["fontana_class", T.fontana(S.cr.mpy)]);
      if (C[0].sg && C[0].sg.ok) out.push(["rp_ohm_cm2", sig(C[0].sg.rp, 4)], ["B_mV", fmt(C[0].sg.B * 1000, 2)], ["icorr_stern_geary_uA_cm2", sig(uA(C[0].sg.icorr), 4)]);
      if (S.wl && S.wl.n) { out.push(["weight_loss_coupons", S.wl.n], ["weight_loss_mean_mm_y", sig(S.wl.mean, 4)], ["weight_loss_sd_mm_y", isFinite(S.wl.sd) ? sig(S.wl.sd, 3) : ""], ["weight_loss_cv_pc", isFinite(S.wl.cv) ? fmt(S.wl.cv, 1) : ""], ["weight_loss_cleaning_correction_g", S.wl.blank]); S.wl.rows.forEach((r) => out.push(["coupon_" + r.id, r.ok ? sig(r.mmy, 4) + " mm/y" : "excluded: " + r.why])); }
      if (num($("allow").value) > 0 && S.cr) out.push(["service_life_years", sig(T.serviceLife(num($("allow").value), S.cr.mmy), 4)]);
      if (C[1].res && C[1].res.ok) out.push(["curve2_file", C[1].name], ["curve2_icorr_uA_cm2", sig(uA(C[1].res.icorr), 4)], ["inhibitor_efficiency_pc", fmt(T.inhibitorEfficiency(r.icorr, C[1].res.icorr), 1)]);
      r.checks.forEach((k, j) => out.push(["check_" + (j + 1), (k.level === "ok" ? "PASS " : k.level === "bad" ? "FAIL " : "WARN ") + k.text]));
    }
    return out;
  }
  function download(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  function renderPreview() { const t = $("dlPreview"); if (!t || !t.open) return; $("dlPreviewBody").innerHTML = `<div class="scroll" style="max-height:320px;overflow:auto"><table><thead><tr><th>Quantity</th><th>Value</th></tr></thead><tbody>${rows().map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table></div>`; }
  $("dlPreview").addEventListener("toggle", renderPreview);
  $("dlCsv").addEventListener("click", () => download("tafelwise_results.csv", "quantity,value\n" + rows().map(([k, v]) => `${k},"${String(v).replace(/"/g, '""')}"`).join("\n") + "\n", "text/csv"));
  $("dlTxt").addEventListener("click", () => download("tafelwise_summary.txt", "TafelWise summary (" + new Date().toLocaleString("en-GB") + ")\n\n" + rows().map(([k, v]) => k.padEnd(28) + v).join("\n") + "\n\nMethods: Tafel lines start at least 50 mV from Ecorr and span at least one decade (McCafferty 2005; Tait 1994); whole-curve fit after Flitt & Schweinsberg 2005; rate by ASTM G102; Stern-Geary by ASTM G59; weight loss by ASTM G1; Ru by EIS (Metrohm AN-EC-036).\n", "text/plain"));
  $("printBtn").addEventListener("click", () => window.print());

  // ---------- info popovers (ⓘ next to results and section titles) ----------
  let pop = null;
  function closePop() { if (pop) { pop.remove(); pop = null; document.querySelectorAll(".tipBtn[aria-expanded=true]").forEach((b) => b.setAttribute("aria-expanded", "false")); } }
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".tipBtn");
    if (!b) { if (pop && !e.target.closest(".pop")) closePop(); return; }
    e.preventDefault(); e.stopPropagation();
    const same = pop && pop.dataset.for === b.dataset.tip; closePop(); if (same) return;
    pop = document.createElement("div"); pop.className = "pop"; pop.setAttribute("role", "tooltip"); pop.dataset.for = b.dataset.tip; pop.innerHTML = b.dataset.tip;
    document.body.appendChild(pop); b.setAttribute("aria-expanded", "true");
    const r = b.getBoundingClientRect(), pw = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(window.scrollX + r.left - 12, window.scrollX + document.documentElement.clientWidth - pw - 8)) + "px";
    pop.style.top = window.scrollY + r.bottom + 8 + "px";
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePop(); });
  window.addEventListener("resize", closePop);
  const TIPS = {
    gData: "Which columns hold E and I, their units, and the wetted area. Area matters most: every current density, and so every rate, scales with 1/A.",
    gMetal: "Equivalent weight and density turn a current into a thickness loss (Faraday's law). <span class='src'>ASTM G102 [1]</span>",
    gIR: "Current through the electrolyte shifts the measured potential by I·R<sub>u</sub> and bends both lines at high current. Measure R<sub>u</sub> by EIS; never guess it. <span class='src'>Metrohm AN-EC-036 [10]</span>",
    gWin: "Potential ranges, counted from E<sub>corr</sub>, used for each straight line. They must start ≥ 50 mV out and span ≥ 1 decade. <span class='src'>[4][5]</span>",
    checkBox: "Each rule guards against a known way Tafel extrapolation goes wrong: curvature near E<sub>corr</sub>, too short a line, diffusion or passivation.",
  };
  Object.entries(TIPS).forEach(([id, t]) => { const sm = $(id).querySelector("summary"); const ch = sm.querySelector(".chip"); ch.insertAdjacentHTML("beforebegin", tipBtn(t)); });

  // ---------- step bar ----------
  $("stepNav").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-go]"); if (!a) return; e.preventDefault();
    const g = a.dataset.go;
    if (g === "mode-wl") { setMode("wl"); $("wlWs").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (!["sLim", "refs"].includes(g)) setMode("pol");
    if (g.startsWith("t-")) { if ($("resultsMain").hidden) return $("sData").scrollIntoView({ behavior: "smooth" }); showTab(g); $("explorer").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const t = $(g); if (!t || t.hidden) return $("sData").scrollIntoView({ behavior: "smooth" });
    if (t.tagName === "DETAILS") t.open = true; t.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  function updateSteps() {
    const r = C[0].res, sg = C[0].sg, set = (go, c) => { const a = document.querySelector(`#stepNav a[data-go="${go}"]`); a.classList.remove("ok", "wa", "er", "in"); if (c) a.classList.add(c); };
    const loaded = !!C[0].parsed, setBad = !!document.querySelector("#sSet .field.bad"), setNeed = !!document.querySelector("#sSet .field.need");
    set("sData", loaded ? "ok" : "in");
    set("t-fit", !loaded ? "" : !r || !r.ok ? "er" : r.checks.some((k) => k.level === "bad") ? "er" : r.checks.some((k) => k.level === "warn") ? "wa" : "ok");
    set("t-rate", S.cr ? "ok" : loaded ? "wa" : "");
    set("t-sg", !sg ? "" : !sg.ok ? "wa" : r && r.ok && T.pctDiff(sg.icorr, r.icorr) > 50 ? "wa" : "ok");
    set("t-unc", r && r.ok ? "ok" : "");
    set("sSet", !loaded ? "" : setBad ? "er" : setNeed ? "in" : "ok");
    set("sKey", r && r.ok ? "ok" : "");
    set("mode-wl", S.crWL ? (S.crWL.n > 1 ? "ok" : "in") : "");
  }

  // ---------- tabs ----------
  function showTab(id) {
    document.querySelectorAll("#tabBar .tab2").forEach((t) => { const on = t.id === id; t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; $(t.getAttribute("aria-controls")).hidden = !on; });
    setTimeout(() => { drawTafel(); drawRp(); }, 20);
  }
  $("tabBar").addEventListener("click", (e) => { const t = e.target.closest(".tab2"); if (t) showTab(t.id); });
  $("tabBar").addEventListener("keydown", (e) => { if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return; const tabs = [...document.querySelectorAll("#tabBar .tab2")], k = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true"), n = tabs[(k + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]; showTab(n.id); n.focus(); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-open]"); if (!b) return; showTab("t-fit"); const d = $(b.dataset.open); d.open = true; d.scrollIntoView({ behavior: "smooth", block: "center" }); });

  // ---------- events ----------
  const on = (ids, ev, fn) => ids.forEach((id) => $(id).addEventListener(ev, () => { validate(id); fn(); }));
  on(["eCol", "iCol", "eUnit", "iUnit", "area", "irMode", "ru", "area2"], "change", () => recompute(true));
  on(["area", "ru", "area2"], "input", () => { if (validate("area") && validate("ru")) recompute(false); else { hideMain(); updateNav(); } });
  on(["refEl", "scanRate", "ew", "rho", "label1", "label2"], "input", () => recompute(false));
  ["area", "ew", "rho", "ru", "aLo", "aHi", "cLo", "cHi", "allow", "scanRate", "area2"].forEach((id) => $(id).addEventListener("blur", () => { validate(id); updateNav(); }));
  $("mat").addEventListener("change", () => { setMaterial(); recompute(false); });
  $("irMode").addEventListener("change", () => validate("ru"));
  on(["aLo", "aHi", "cLo", "cHi"], "input", () => { ["aLo", "aHi", "cLo", "cHi"].forEach(validate); fit(); });
  on(["etaMin"], "change", doAutoFit); $("autoBtn").addEventListener("click", doAutoFit);
  on(["bvRange", "bvIL", "rpWin"], "change", () => fit());
  on(["allow"], "input", () => { renderDecisions(); renderKeys(); });
  $("methodSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.method = b.dataset.m; $("methodSeg").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); if (C[0].prep) fit(); });
  function setView(v) { S.view = v; $("viewSeg").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === v)); drawTafel(); }
  $("viewSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setView(b.dataset.v); });
  document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener("click", () => { const t = document.querySelector(a.getAttribute("href")); if (t && t.tagName === "DETAILS") t.open = true; }));
  document.querySelectorAll("details").forEach((d) => d.addEventListener("toggle", () => { if (d.open) setTimeout(() => { drawExamples(); drawRp(); }, 30); }));
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { drawTafel(); drawRp(); drawExamples(); if (S.wl && S.wl.n) drawWlPlots(S.wl); if ($("wlCyc").open) renderCyc(); }, 120); });
  setWlMat(); wlTable();
  drawExamples(); updateNav();
})();
