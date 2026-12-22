/*
 * Visit counter + suggestion button for any website.
 * Add ONE line to the website's HTML (before </body>):
 *
 *   <script src="https://pourbaix-predictor.vercel.app/widget.js" data-site="portfolio" defer></script>
 *
 * data-site   short name for the website (letters, numbers, dashes). Each name has its own count.
 * data-title  optional name shown in the suggestion box, e.g. "Adnan's portfolio".
 * data-count  "off" hides the visit count (still counted).
 * data-position "top" puts the visit count at the top right of the page (like CorroMap); default is bottom left.
 * data-target  CSS selector of an element (e.g. "header .wrap") to place the count inside, at its top right,
 *              as a clear pill like CorroMap's. Best for a dark header.
 * data-suggest "off" hides the suggestion button.
 * data-api   origin of the counter server, when this file is served from another site (a local copy).
 * data-portfolio "off" hides the "Portfolio" link (it is hidden on the portfolio itself).
 * Visits and suggestions go to the same database and Google Sheet as CorroMap.
 */
(function () {
  if (window.__adnanWidget) return; window.__adnanWidget = true;
  var me = document.currentScript || document.querySelector('script[src*="widget.js"][data-site]');
  if (!me) return;
  var API = me.getAttribute("data-api") || new URL(me.src).origin; // data-api lets a local copy talk to the shared counter
  var site = (me.getAttribute("data-site") || "site").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30) || "site";
  var title = me.getAttribute("data-title") || document.title || site;
  var showCount = me.getAttribute("data-count") !== "off", showSuggest = me.getAttribute("data-suggest") !== "off";
  var top = me.getAttribute("data-position") === "top", target = me.getAttribute("data-target");
  var inline = null; // count shown inside the page's own header
  var PORTFOLIO = "https://adnan-mahmood-eta.vercel.app/";
  var showMe = site !== "portfolio" && me.getAttribute("data-portfolio") !== "off";

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function vid() { var v = store("aw_vid"); if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); store("aw_vid", v); } return v; }
  function post(path, body) {
    return fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || "fail"); return d; }); });
  }
  function fmt(n) { return Number(n).toLocaleString("en-GB"); }

  var host = document.createElement("div");
  host.style.cssText = "position:absolute;top:0;left:0;width:100%;height:0;z-index:2147483000;pointer-events:none;";
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
  root.innerHTML =
    '<style>' +
    ':host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
    '.pill{pointer-events:auto;position:fixed;bottom:16px;display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:9px 15px;font-size:14px;cursor:pointer;border:0;box-shadow:0 4px 16px rgba(0,0,0,.18)}' +
    '.count{left:16px;background:#22505f;color:#fff}' +
    '.count.top{position:absolute;top:18px;bottom:auto;left:auto;right:18px;background:rgba(15,27,45,.55);border:1.5px solid rgba(255,255,255,.6);box-shadow:none;backdrop-filter:blur(4px)}' +
    '.count.top:hover{background:rgba(15,27,45,.75)}' +
    '.dock{pointer-events:auto;position:fixed;right:16px;bottom:16px;display:flex;gap:8px;align-items:center}.dock .pill{position:static}' +
    '.me{background:#fff;color:#22505f;border:2px solid #22505f;font-weight:700;text-decoration:none}.me:hover{background:#e6f2f4}' +
    '.sug{right:16px;background:#fde68a;color:#854d0e;font-weight:700;border:2px solid #e0a100}' +
    '.sug:hover{background:#fcd34d}.pill:focus-visible{outline:3px solid #e0a100;outline-offset:2px}' +
    '.panel{pointer-events:auto;position:fixed;right:16px;bottom:72px;width:min(360px,calc(100vw - 32px));background:#fff;color:#16202c;border:2px solid #e0a100;border-radius:14px;box-shadow:0 10px 36px rgba(0,0,0,.25);padding:16px}' +
    '.panel h3{margin:0 0 2px;padding-right:22px;font-size:17px;color:#854d0e}.panel p{margin:0 0 10px;font-size:13px;color:#5a6473}' +
    'label{display:block;font-size:13px;margin:8px 0 4px;color:#374151}' +
    'select,input,textarea{width:100%;font:inherit;font-size:14px;padding:9px 11px;border:1px solid #d1d5db;border-radius:9px;background:#fff;color:#16202c}' +
    'textarea{resize:vertical;min-height:96px}' +
    '.row{display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px}' +
    '.send{background:#b45309;color:#fff;border:0;border-radius:9px;padding:10px 16px;font-weight:700;cursor:pointer;font-size:14px}' +
    '.send:disabled{opacity:.6}.x{position:absolute;top:8px;right:10px;background:none;border:0;font-size:20px;cursor:pointer;color:#6b7280}' +
    '.msg{font-size:13px;margin-top:8px;min-height:1em}.small{font-size:12px;color:#6b7280}' +
    '[hidden]{display:none!important}' +
    '@media print{.pill,.panel{display:none}}' +
    '</style>' +
    '<button class="pill count" id="c" hidden title="Visits">\uD83D\uDC41 <span id="n"></span></button>' +
    '<div class="dock"><a class="pill me" id="me" hidden target="_blank" rel="noopener" title="Adnan Mahmood: research portfolio">\uD83D\uDC64 Portfolio</a>' +
    '<button class="pill sug" id="s" hidden aria-expanded="false">\uD83D\uDCA1 Suggest</button></div>' +
    '<div class="panel" id="p" hidden role="dialog" aria-label="Send a suggestion">' +
    '<button class="x" id="x" aria-label="Close">\u00D7</button>' +
    '<h3>Suggest an idea or report a problem</h3><p>Goes straight to the author, Adnan Mahmood. No sign-in needed.</p>' +
    '<label for="k">What is it?</label><select id="k"><option>Idea or suggestion</option><option>Something is wrong or confusing</option><option>Other</option></select>' +
    '<label for="nm">Your name (optional)</label><input id="nm" maxlength="60" placeholder="Your name">' +
    '<label for="t">Your message</label><textarea id="t" maxlength="1000" placeholder="Write here\u2026"></textarea>' +
    '<div class="row"><span class="small" id="cnt">0 / 1000</span><button class="send" id="go">Send</button></div>' +
    '<div class="msg" id="m" role="status"></div></div>';
  function $(id) { return root.getElementById ? root.getElementById(id) : root.querySelector("#" + id); }

  function mount() {
    document.body.appendChild(host);
    if (showSuggest) $("s").hidden = false;
    if (showMe) { $("me").href = PORTFOLIO; $("me").hidden = false; }
    if (top) $("c").className += " top";
    var tEl = target && document.querySelector(target);
    if (tEl && showCount) {
      if (!document.getElementById("aw-style")) {
        var st = document.createElement("style"); st.id = "aw-style";
        st.textContent = ".aw-count{position:absolute;top:0;right:16px;display:inline-flex;align-items:center;gap:8px;padding:9px 18px;border-radius:999px;" +
          "border:1.5px solid rgba(255,255,255,.75);background:rgba(255,255,255,.12);color:#fff;font:600 15px/1.2 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;" +
          "cursor:pointer;z-index:5;animation:awIn .5s ease-out}.aw-count:hover{background:rgba(255,255,255,.22)}" +
          ".aw-count:focus-visible{outline:3px solid #fde68a;outline-offset:2px}.aw-count[hidden]{display:none}" +
          "@keyframes awIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}" +
          "@media(max-width:640px){.aw-count{position:static;margin:0 0 12px;font-size:14px;padding:7px 14px}}" +
          "@media print{.aw-count{display:none}}@media(prefers-reduced-motion:reduce){.aw-count{animation:none}}";
        document.head.appendChild(st);
      }
      if (getComputedStyle(tEl).position === "static") tEl.style.position = "relative";
      inline = document.createElement("button");
      inline.type = "button"; inline.className = "aw-count"; inline.hidden = true; inline.title = "Visits";
      inline.addEventListener("click", function () { alert(inline.title); });
      tEl.insertBefore(inline, tEl.firstChild);
    }
    $("nm").value = store("aw_name") || "";
    // count the visit once per browser session per site
    var sk = "aw_s_" + site, first = true;
    try { first = !sessionStorage.getItem(sk); } catch (e) {}
    var p = first
      ? post("/api/visit", { site: site, vid: vid(), name: store("aw_name") || "", ref: document.referrer.slice(0, 200), page: location.pathname.slice(0, 80) })
      : fetch(API + "/api/visit?site=" + site).then(function (r) { return r.json(); });
    p.then(function (d) {
      if (typeof d.visits !== "number") return;
      try { sessionStorage.setItem(sk, "1"); } catch (e) {}
      if (inline) {
        inline.textContent = "\uD83D\uDC41 " + fmt(d.visits) + (d.visits === 1 ? " visit" : " visits");
        inline.title = fmt(d.visits) + " visits from " + fmt(d.unique || 0) + " people";
        inline.hidden = false;
      } else if (showCount) {
        $("n").textContent = fmt(d.visits) + (d.visits === 1 ? " visit" : " visits");
        $("c").title = fmt(d.visits) + " visits from " + fmt(d.unique || 0) + " people";
        $("c").hidden = false;
      }
    }).catch(function () {
      // counter server unreachable (offline or a sandboxed preview): show the pill without a number
      if (inline) { inline.textContent = "\uD83D\uDC41 visits"; inline.title = "The visit count loads on the live site."; inline.hidden = false; }
    });
  }

  function toggle(open) {
    $("p").hidden = !open; $("s").setAttribute("aria-expanded", String(open));
    if (open) { $("t").focus(); }
  }
  root.addEventListener("click", function (e) {
    var id = e.target && (e.target.id || (e.target.closest && e.target.closest("button") && e.target.closest("button").id));
    if (id === "s") toggle($("p").hidden);
    if (id === "x") toggle(false);
    if (id === "c") alert($("c").title);
    if (id === "go") send();
  });
  root.addEventListener("input", function (e) { if (e.target.id === "t") $("cnt").textContent = e.target.value.length + " / 1000"; });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("p").hidden) toggle(false); });

  function send() {
    var text = $("t").value.trim(), m = $("m");
    if (text.length < 5) { m.style.color = "#b45309"; m.textContent = "Write a few words first."; $("t").focus(); return; }
    var name = $("nm").value.trim();
    $("go").disabled = true; m.style.color = "#374151"; m.textContent = "Sending\u2026";
    post("/api/suggest", { site: site, kind: $("k").value, name: name, text: text, context: (title + " " + location.pathname).slice(0, 110), vid: vid() })
      .then(function () {
        if (name) store("aw_name", name);
        $("t").value = ""; $("cnt").textContent = "0 / 1000"; m.style.color = "#15803d"; m.textContent = "Thank you! Your message was sent.";
      })
      .catch(function (err) { m.style.color = "#b42318"; m.textContent = err && err.message && err.message !== "fail" && err.message !== "Failed to fetch" ? err.message : "Could not send it. Please try again later."; })
      .then(function () { $("go").disabled = false; });
  }

  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
