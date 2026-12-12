/* Tax Arcade shared code: links, iframe height, high score boards, saving scores. */
(function(){
  const cfg = window.ARCADE_CONFIG || { SCOREKEEPER_URL: "", LINKS: {} };
  const URL_ = (cfg.SCOREKEEPER_URL || "").trim();
  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  /* Point every [data-link] at its address in config.js.
     rei.cpa pages replace the whole page (the game sits in a Squarespace embed); other sites open a new tab. */
  function links(root){
    (root || document).querySelectorAll("[data-link]").forEach(a => {
      const href = cfg.LINKS[a.dataset.link];
      if (!href) return;
      a.href = href;
      if (/^https?:\/\/(www\.)?rei\.cpa(\/|$)/.test(href)) a.target = "_top";
      else { a.target = "_blank"; a.rel = "noopener"; }
    });
  }

  /* Tell the Squarespace page how tall the game is, same as the pricing pages. */
  function reportHeight(){
    try { window.parent.postMessage({ frameHeight: document.body.scrollHeight }, "*"); } catch (e) {}
  }
  window.addEventListener("load", reportHeight);
  window.addEventListener("resize", reportHeight);
  window.addEventListener("message", e => { if (e.data === "cornerstone:getHeight") reportHeight(); });
  document.addEventListener("DOMContentLoaded", () => { if ("ResizeObserver" in window) new ResizeObserver(reportHeight).observe(document.body); });
  new MutationObserver(() => links()).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", () => links());

  /* Google Analytics. Tells the host page (rei.cpa) what players do; a script in Squarespace
     Code Injection passes these to GA4. Never sends emails or initials. */
  const PAGE_ = ({ "guess-the-write-off": "writeoff", "reps-challenge": "reps", "depreciation-slots": "slots", "audit-risk-meter": "audit", "banner": "banner" })[location.pathname.split("/").filter(Boolean).pop()] || "arcade";
  const IS_GAME = !["arcade", "banner"].includes(PAGE_);
  let played = false;
  function track(name, params){
    try { window.parent.postMessage({ cornerstoneEvent: name, params: Object.assign({ tool: "tax_arcade", game: PAGE_ }, params || {}) }, "*"); } catch (e) {}
  }
  const firstPlay = () => { if (!played) { played = true; if (IS_GAME) track("arcade_game_start"); } };
  document.addEventListener("pointerdown", firstPlay, true);
  document.addEventListener("keydown", firstPlay, true);
  document.addEventListener("click", e => {
    const a = e.target.closest("[data-link]");
    if (a) track(a.dataset.link === "book" ? "book_call_click" : "arcade_link_click", { link: a.dataset.link });
  }, true);

  async function getBoards(game){
    if (!URL_) return null;
    const r = await fetch(URL_ + "?game=" + encodeURIComponent(game));
    return r.json();
  }
  async function save(data){
    if (!URL_) return { ok: false, preview: true };
    const r = await fetch(URL_, { method: "POST", body: JSON.stringify(Object.assign({ page: location.href }, data)) });
    return r.json();
  }

  function listHtml(rows, mine){
    if (!rows || !rows.length) return '<li class="empty">No scores yet this month. Be the first on the board.</li>';
    let marked = false;
    return rows.map((r, k) => {
      const me = !marked && mine && r.initials === mine.initials && r.shown === mine.shown;
      if (me) marked = true;
      return `<li class="${me ? "me" : ""}"><span>${k + 1}.</span><span>${esc(r.initials)}</span><span class="s">${esc(r.shown)}</span></li>`;
    }).join("");
  }

  /* Builds the "Claim your spot" panel: this month's top 10, all-time best, and the sign-up form.
     opts: { game, title, scoreName, getScore: () => ({ score, shown }) } */
  function claimPanel(el, opts){
    const s = opts.getScore();
    // Only after the visitor played this visit (a restored earlier result doesn't count).
    if (played && s.score != null) track("arcade_game_complete", { score: s.score });
    el.innerHTML = `
      <h3>${esc(opts.title || "Claim your spot on the board")}</h3>
      <div class="hs-h"><b>This month's top 10</b><span>${esc(opts.scoreName || "Score")}</span></div>
      <ol class="hs" data-hs>${URL_ ? '<li class="empty">Loading the board...</li>' : '<li class="empty">Preview mode: the board goes live once the scorekeeper is connected.</li>'}</ol>
      <p class="hs-all" data-all></p>
      <form novalidate data-form>
        <p class="small" style="margin:0 0 12px">Your ${esc((opts.scoreName || "score").toLowerCase())}: <b class="px" style="color:#003A70">${esc(s.shown)}</b></p>
        <div class="field"><label for="ini-${opts.game}">Your initials</label><input id="ini-${opts.game}" maxlength="3" autocomplete="off"></div>
        <div class="field"><label for="em-${opts.game}">Email</label><input id="em-${opts.game}" type="email" autocomplete="email"></div>
        <button class="btn solid" type="submit">Save my score</button>
        <p class="small">By saving your score, you agree to get emails from Cornerstone CPA. Unsubscribe anytime.</p>
        <div data-msg></div>
      </form>`;
    const list = el.querySelector("[data-hs]"), all = el.querySelector("[data-all]"), msg = el.querySelector("[data-msg]");
    const paint = (d, mine) => {
      list.innerHTML = listHtml(d.month, mine);
      all.innerHTML = d.all && d.all.length ? "All-time best: " + d.all.map(r => `<b>${esc(r.initials)}</b> ${esc(r.shown)}`).join(" · ") : "";
      reportHeight();
    };
    getBoards(opts.game).then(d => { if (d && d.ok) paint(d); }).catch(() => { list.innerHTML = '<li class="empty">The board is taking a break. Try again in a bit.</li>'; });

    const form = el.querySelector("[data-form]"), btn = form.querySelector("button");
    form.addEventListener("submit", async e => {
      e.preventDefault();
      const ini = form.querySelector("input[id^=ini]").value.trim().toUpperCase();
      const em = form.querySelector("input[type=email]").value.trim();
      const note = (t, good) => { msg.innerHTML = ""; const p = document.createElement("p"); p.className = "hs-rank" + (good ? " good" : ""); p.textContent = t; msg.appendChild(p); reportHeight(); };
      if (!/^[A-Z]{1,3}$/.test(ini) || !/^\S+@\S+\.\S+$/.test(em)) return note("Add up to 3 letters for initials and a valid email.");
      const cur = opts.getScore();
      if (cur.score == null) return note("Play first to set your score.");
      btn.disabled = true; btn.classList.add("hs-wait"); btn.textContent = "Saving...";
      try {
        const r = await save({ game: opts.game, initials: ini, email: em, score: cur.score });
        if (r.preview) note(`${ini} · ${cur.shown}. Preview only: scores aren't saved yet.`);
        else if (!r.ok) note(r.error || "Something went wrong. Try again.");
        else {
          track("arcade_score_saved", { rank: r.rank || 0 });
          paint(r, { initials: ini, shown: r.best });
          note(r.rank ? `You're #${r.rank} this month! Your best: ${r.best}.` : `Saved. Your best this month: ${r.best}. Keep playing to crack the top 10.`, !!r.rank);
          btn.textContent = "Saved"; return;
        }
      } catch (err) { note("Couldn't reach the scoreboard. Check your connection and try again."); }
      btn.disabled = false; btn.classList.remove("hs-wait"); btn.textContent = "Save my score";
    });
  }

  window.Arcade = { cfg, links, reportHeight, getBoards, save, claimPanel, listHtml, esc, track };
})();
