# TafelWise: corrosion rate from polarization curves (MME-429(L), Group 2)

Live app: `https://<your-project>.vercel.app/` (one static page, no server).

Load a potentiodynamic polarization curve (E vs I) and get:

1. Tafel plot with both fitted lines and their intersection
2. βa, βc, Ecorr, icorr and R², with adjustable windows and auto-fit
3. Corrosion rate in mm/y, mpy and g/m²·d (ASTM G102) with Fontana's rating
4. Stern–Geary cross-check (ASTM G59) with % difference
5. The spread of icorr over every acceptable pair of windows
6. Weight-loss rate (ASTM G1) and a bar chart of all three rates
7. Service life from a corrosion allowance, inhibitor efficiency, and downloadable results

## Fitting rules (with sources)

| Rule | Value used | Source |
|---|---|---|
| Fitting starts away from Ecorr | at least 50 mV (choose 50, 75 or 100 mV) | Tait (1994), as summarised by Stephens et al., J. Electrochem. Soc. 164 (2017) E3576; McCafferty (2005) |
| Linear region | at least one decade of current on each branch | McCafferty, Corros. Sci. 47 (2005) 3202 |
| Straightness | R² ≥ 0.99 (guide value) | – |
| Reverse-reaction error at the window start | below 10 % | Butler–Volmer / Stern–Geary (1957) |
| Rp window | ±10 mV around Ecorr (5 and 20 mV also offered) | ASTM G59 |
| Scan rate | warning above 1 mV/s; standard is 0.6 V/h = 0.167 mV/s | ASTM G5, G59 |

Formulas: CR (mm/y) = 3.27×10⁻³ · icorr(µA/cm²) · EW / ρ ; MR (g/m²·d) = 8.954×10⁻³ · icorr · EW ;
B = βaβc / [2.303(βa+βc)], icorr = B / Rp ; weight loss CR (mm/y) = 8.76×10⁴ · W / (A·T·ρ).

## Files

| File | What it is |
|---|---|
| `index.html` | the app page |
| `tafel-core.js` | all calculations (no page code) |
| `tests/test-core.js` | checks the calculations against known answers: `node tests/test-core.js` |
| `data/sample/demo_mild_steel_3.5NaCl_SYNTHETIC.csv` | synthetic demo curve with known answers, **not lab data** |
| `data/raw/` | put the Exp 11 lab files here (`R01.csv`, …) |

## Input format

CSV or text, one header row, a potential column and a current column. Units are picked in the app
(V or mV; A, mA, µA or nA). Anodic current must be positive; a reversed file is detected and flipped.

## Limits

Tafel extrapolation assumes activation control and uniform corrosion. It is not reliable for pitting,
diffusion-limited cathodic branches, large IR drop, fast scans or passivating anodic branches.

Crafted by Adnan Mahmood · https://adnan-mahmood-eta.vercel.app/
