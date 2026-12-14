"use strict";
(() => {
  const main = document.getElementById("contenu");
  const formQ = document.getElementById("form-recherche");
  const champQ = document.getElementById("q");
  // La recherche vit dans la barre du haut, sauf sur l'accueil où elle passe en grand au centre.
  const barreActions = document.querySelector(".topbar .actions");
  function placerRecherche(dest) {
    if (dest) { dest.append(formQ); formQ.classList.add("grande"); }
    else if (formQ.parentElement !== barreActions.parentElement) { barreActions.before(formQ); formQ.classList.remove("grande"); }
  }
  const btnDeco = document.getElementById("btn-deco");
  const btnTheme = document.getElementById("btn-theme");
  const lienAdmin = document.getElementById("lien-admin");
  const lienCompte = document.getElementById("lien-compte");
  const menuCompte = document.getElementById("menu-compte");
  const btnAvatar = document.getElementById("btn-avatar");
  const menuListe = document.getElementById("menu-liste");
  let moi = null;
  let cacheFiches = null;
  // réglages du site (nom, libellé des regroupements), lus sur /api/config
  const CONFIG = { nom: "Boodle", groupe: "Bloc", groupes: "Blocs", version: "" };
  const titrer = t => { document.title = t ? `${t} · ${CONFIG.nom}` : CONFIG.nom; };
  function appliquerConfig(c) {
    Object.assign(CONFIG, c || {});
    const logo = document.querySelector(".logo");
    if (logo) {
      const [debut, ...reste] = CONFIG.nom.split(/\s+[-–—·]\s+/);
      logo.replaceChildren(el("span", { class: "logo-marque", "aria-hidden": "true" }), debut,
        ...(reste.length ? [" ", el("span", { class: "logo-suite", text: reste.join(" ") })] : []));
    }
    const pied = document.getElementById("pied");
    if (pied) pied.replaceChildren("Propulsé par ", el("a", { href: "https://github.com/whykorp/boodle", target: "_blank", rel: "noopener", text: "Boodle" }), CONFIG.version ? " v" + CONFIG.version : "", " · libre et open source", el("br"),
      el("a", { href: "#/mentions-legales", text: "Mentions légales" }), " · ", el("a", { href: "#/confidentialite", text: "Confidentialité" }));
  }

  // ---------- utilitaires DOM (jamais d'innerHTML)
  function el(tag, attrs, ...enfants) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const e of enfants.flat(Infinity)) {
      if (e === null || e === undefined || e === false) continue;
      n.append(e instanceof Node ? e : document.createTextNode(String(e)));
    }
    return n;
  }

  // **gras**, *italique* et `code` -> nœuds DOM
  function inline(texte) {
    const frag = document.createDocumentFragment();
    const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
    let last = 0, m;
    while ((m = re.exec(texte))) {
      if (m.index > last) frag.append(texte.slice(last, m.index));
      const t = m[0];
      if (t.startsWith("`")) frag.append(el("code", { text: t.slice(1, -1) }));
      else if (t.startsWith("**")) frag.append(el("strong", { text: t.slice(2, -2) }));
      else frag.append(el("em", { text: t.slice(1, -1) }));
      last = m.index + t.length;
    }
    if (last < texte.length) frag.append(texte.slice(last));
    return frag;
  }

  function paragraphes(texte) {
    return texte.split(/\n{2,}/).map(p => el("p", {}, inline(p)));
  }

  function vider(...enfants) {
    main.replaceChildren(...enfants.flat(Infinity).filter(e => e !== null && e !== undefined && e !== false));
  }

  // ---------- API
  async function api(chemin, options = {}) {
    const r = await fetch("api/" + chemin, {
      credentials: "same-origin",
      headers: options.body ? { "Content-Type": "application/json" } : {},
      ...options,
    });
    let data = null;
    try { data = await r.json(); } catch (_) { data = null; }
    if (r.status === 401 && chemin !== "connexion") {
      moi = null;
      cacheFiches = null;
      allerConnexion();
      throw new Error("non connecté");
    }
    if (!r.ok) throw new Error((data && data.erreur) || "Erreur " + r.status);
    return data;
  }

  // ---------- thème
  const THEMES = ["auto", "clair", "sombre"];
  function appliquerTheme(t) {
    if (t === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
    btnTheme.textContent = { auto: "◐", clair: "☀️", sombre: "🌙" }[t] || "◐";
    btnTheme.title = "Thème : " + t;
    btnTheme.setAttribute("aria-label", "Thème : " + t + " (cliquer pour changer)");
  }
  let theme = localStorage.getItem("theme") || "auto";
  appliquerTheme(theme);
  btnTheme.addEventListener("click", () => {
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    localStorage.setItem("theme", theme);
    appliquerTheme(theme);
  });

  // ---------- routage par #
  function route() {
    const h = location.hash.replace(/^#\/?/, "");
    const [chemin, qs] = h.split("?");
    const params = new URLSearchParams(qs || "");
    const parts = chemin.split("/").filter(Boolean);
    return { parts, params };
  }

  let suiteApresConnexion = "#/";
  function allerConnexion() {
    if (!location.hash.startsWith("#/connexion")) suiteApresConnexion = location.hash || "#/";
    location.hash = "#/connexion";
  }

  // Barre de progression fine en haut de l'écran si une page met plus de 120 ms à arriver.
  async function rendre() {
    const minuteur = setTimeout(() => document.body.classList.add("charge"), 120);
    try { await rendrePage(); }
    finally { clearTimeout(minuteur); document.body.classList.remove("charge"); }
  }
  async function rendrePage() {
    const { parts, params } = route();
    if (CONFIG.installation) return pageInstallation();
    if (parts[0] === "connexion") return pageConnexion();
    if (parts[0] === "mentions-legales" || parts[0] === "confidentialite") {
      try { return await pageLegale(parts[0]); } catch (e) { return vider(el("p", { class: "erreur", text: e.message })); }
    }
    if (!moi) {
      try { moi = await api("moi"); } catch (_) { return; }
    }
    formQ.hidden = false;
    placerRecherche(null);
    formQ.classList.remove("arrimee");
    btnDeco.hidden = false;
    lienCompte.hidden = false;
    lienAdmin.hidden = moi.role !== "admin";
    majMenuCompte();
    try {
      if (parts[0] === "fiche" && parts[1]) await pageFiche(parts[1], params.get("b"));
      else if (parts[0] === "compte") pageCompte();
      else if (parts[0] === "proposer") await pageProposer(params);
      else if (parts[0] === "examen") await pageExamen(params);
      else if (parts[0] === "revision") await pageRevision(params);
      else if (parts[0] === "demandes") await pageDemandes(params);
      else if (parts[0] === "progression") await pageProgression();
      else if (parts[0] === "points-faibles") await pagePointsFaibles();
      else if (parts[0] === "defi") await pageDefi();
      else if (parts[0] === "controles") await pageControles();
      else if (parts[0] === "agenda") await pageAgenda(params);
      else if (parts[0] === "pronote") await pageMonPronote(params);
      else if (parts[0] === "controle" && parts[1]) await pageControle(parts[1]);
      else if (parts[0] === "admin" && moi.role !== "admin") vider(el("p", { class: "erreur", text: "Réservé aux admins." }));
      else if (parts[0] === "admin" && parts[1] === "fiche") await pageEditeur(parts[2] || null);
      else if (parts[0] === "admin") await pageAdmin(parts[1] || "comptes", params);
      else if (parts[0] === "recherche") await pageRecherche(params.get("q") || "");
      else await pageAccueil(params);
      animerPage();
      main.querySelectorAll('.onglets [aria-current="page"]').forEach(a => { const t = a.parentElement; t.scrollLeft = a.offsetLeft - t.offsetLeft - (t.clientWidth - a.offsetWidth) / 2; });
    } catch (e) {
      if (e.message !== "non connecté") vider(el("p", { class: "erreur", text: e.message }));
    }
  }

  // ---------- connexion
  function pageConnexion() {
    formQ.hidden = true;
    btnDeco.hidden = true;
    lienAdmin.hidden = true;
    lienCompte.hidden = true;
    majMenuCompte();
    titrer("Connexion");
    const msg = el("p", { class: "erreur", role: "alert" });
    const user = el("input", { id: "u", name: "username", autocomplete: "username", required: true, autocapitalize: "none" });
    const pw = el("input", { id: "p", name: "password", type: "password", autocomplete: "current-password", required: true });
    const form = el("form", { class: "form" },
      el("h1", { text: "Connexion" }),
      el("label", { for: "u", text: "Identifiant" }), user,
      el("label", { for: "p", text: "Mot de passe" }), pw,
      el("button", { class: "btn", type: "submit", text: "Se connecter" }), msg,
      el("p", { class: "vide petit-texte" }, "Pas de pub ni de traceur. ", el("a", { href: "#/confidentialite", text: "Confidentialité" }), " · ", el("a", { href: "#/mentions-legales", text: "Mentions légales" })));
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = "";
      try {
        await api("connexion", { method: "POST", body: JSON.stringify({ username: user.value, password: pw.value }) });
        moi = await api("moi");
        location.hash = suiteApresConnexion === "#/connexion" ? "#/" : suiteApresConnexion;
      } catch (e) {
        msg.textContent = e.message;
        pw.value = "";
        pw.focus();
      }
    });
    vider(form);
    user.focus();
  }

  // ---------- assistant de premier lancement (tant qu'aucun compte n'existe)
  const REGROUPEMENTS = [["Bloc", "Blocs"], ["UE", "UE"], ["Module", "Modules"], ["Semestre", "Semestres"], ["Thème", "Thèmes"]];

  function pageInstallation() {
    formQ.hidden = true;
    btnDeco.hidden = true;
    lienAdmin.hidden = true;
    lienCompte.hidden = true;
    majMenuCompte();
    titrer("Installation");
    const msg = el("p", { class: "erreur", role: "alert" });
    const champ = (id, label, attrs = {}, aide = null) => {
      const i = el(attrs.tag || "input", { id, name: id, ...attrs, tag: null });
      return [el("label", { for: id, text: label }), aide ? el("p", { class: "aide", id: id + "-aide", text: aide }) : null, i];
    };
    const [lCode, aCode, code] = champ("i-code", "Code d'installation", { required: true, autocomplete: "off", autocapitalize: "characters", spellcheck: "false", placeholder: "ABCD-EFGH-JKLM", "aria-describedby": "i-code-aide" },
      "Il s'affiche dans le terminal à la fin de install.sh. Sinon : sudo -u boodle python3 /srv/boodle/server/manage.py code");
    const [lNom, , nom] = champ("i-nom", "Ton nom", { required: true, autocomplete: "name", placeholder: "Prénom Nom" });
    const [lU, aU, u] = champ("i-u", "Identifiant", { required: true, autocomplete: "username", autocapitalize: "none", pattern: "[a-z0-9_.\\-]{2,32}", placeholder: "prenom.nom", "aria-describedby": "i-u-aide" },
      "Minuscules, chiffres, point, tiret.");
    const [lP, aP, pw] = champ("i-p", "Mot de passe", { type: "password", required: true, minlength: "12", autocomplete: "new-password", "aria-describedby": "i-p-aide" }, "12 caractères minimum.");
    const [lP2, , pw2] = champ("i-p2", "Confirme le mot de passe", { type: "password", required: true, minlength: "12", autocomplete: "new-password" });
    const [lSite, aSite, site] = champ("i-site", "Nom du site", { required: true, maxlength: "60", value: "Boodle", "aria-describedby": "i-site-aide" },
      "Avec un tiret pour le sous-titre : « Boodle - BTS SIO ».");
    const choix = el("select", { id: "i-grp" }, REGROUPEMENTS.map(([a, b], k) => el("option", { value: String(k), text: a === b ? a : `${a} / ${b}` })), el("option", { value: "autre", text: "Autre…" }));
    const g1 = el("input", { id: "i-g1", maxlength: "30", placeholder: "au singulier", "aria-label": "Nom au singulier" });
    const g2 = el("input", { id: "i-g2", maxlength: "30", placeholder: "au pluriel", "aria-label": "Nom au pluriel" });
    const autre = el("div", { class: "deux", hidden: true }, g1, g2);
    choix.addEventListener("change", () => { autre.hidden = choix.value !== "autre"; });
    const [lC, aC, comptes] = champ("i-comptes", "Comptes des élèves (facultatif)", { tag: "textarea", rows: "6", spellcheck: "false", placeholder: "Léa Martin\nTom Durand\nsam.k;Samira K.", "aria-describedby": "i-comptes-aide" },
      "Un élève par ligne. « Prénom Nom » donne l'identifiant prenom.nom ; « identifiant;Nom » pour le choisir. Tu pourras en ajouter plus tard dans Admin › Comptes.");
    const bouton = el("button", { class: "btn", type: "submit", text: "Installer Boodle" });
    const form = el("form", { class: "form installation" },
      el("h1", { text: "👋 Bienvenue sur Boodle" }),
      el("p", { text: "Trois petites étapes et ton site de révision est prêt." }),
      el("fieldset", {}, el("legend", { text: "1. Vérification" }), lCode, aCode, code),
      el("fieldset", {}, el("legend", { text: "2. Ton compte admin" }), lNom, nom, lU, aU, u, lP, aP, pw, lP2, pw2),
      el("fieldset", {}, el("legend", { text: "3. Ton site" }), lSite, aSite, site,
        el("label", { for: "i-grp", text: "Les matières sont regroupées en…" }), choix, autre, lC, aC, comptes),
      bouton, msg);
    nom.addEventListener("input", () => { if (!u.dataset.touche) u.value = identifiantDepuisNom(nom.value); });
    u.addEventListener("input", () => { u.dataset.touche = "1"; });
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = "";
      if (pw.value !== pw2.value) { msg.textContent = "Les deux mots de passe sont différents."; pw2.focus(); return; }
      const [groupe, groupes] = choix.value === "autre" ? [g1.value, g2.value || g1.value] : REGROUPEMENTS[+choix.value];
      bouton.disabled = true;
      try {
        const r = await api("installation", { method: "POST", body: JSON.stringify({
          code: code.value, username: u.value, nom: nom.value, password: pw.value,
          site: { nom: site.value, groupe, groupes }, comptes: comptes.value }) });
        CONFIG.installation = false;
        const c = await fetch("api/config", { credentials: "same-origin" }).then(x => x.json()).catch(() => null);
        appliquerConfig(c);
        moi = await api("moi");
        installationTerminee(r);
      } catch (e) {
        msg.textContent = e.message;
        bouton.disabled = false;
      }
    });
    vider(form);
    code.focus();
  }

  function identifiantDepuisNom(n) {
    return n.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()
      .replace(/\s+/g, ".").replace(/[^a-z0-9.-]+/g, ".").replace(/\.{2,}/g, ".").replace(/^[.-]+|[.-]+$/g, "").slice(0, 28);
  }

  function installationTerminee(r) {
    titrer("Installation terminée");
    vider(el("section", { class: "form large installation" },
      el("h1", { text: "🎉 C'est prêt !" }),
      el("p", { text: `Tu es connecté en admin sur ${CONFIG.nom}.` }),
      el("h2", { text: "Et maintenant ?" }),
      el("ol", {},
        el("li", {}, "Ajoute des fiches dans ton dépôt git (le format est dans ", el("code", { text: "MODELE.md" }), "), ou crée-les dans ", el("a", { href: "#/admin/fiches", text: "Admin › Fiches" }), "."),
        el("li", {}, "Publie une annonce ou un contrôle dans ", el("a", { href: "#/admin/reglages", text: "Admin › Annonces & contrôles" }), "."),
        el("li", {}, "Ajoute d'autres comptes dans ", el("a", { href: "#/admin/comptes", text: "Admin › Comptes" }), ".")),
      r.crees.length || r.erreurs.length ? tableauComptesCrees(r) : null,
      el("p", {}, el("a", { class: "btn", href: "#/", text: "Aller à l'accueil →" }))));
  }

  function tableauComptesCrees(r) {
    const csv = "identifiant;nom;mot de passe\n" + r.crees.map(c => [c.username, c.nom, c.mot_de_passe].join(";")).join("\n") + "\n";
    const copier = el("button", { type: "button", class: "btn secondaire petit", text: "Copier (CSV)" });
    copier.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(csv); copier.textContent = "Copié ✓"; } catch (_) { copier.textContent = "Copie impossible"; }
    });
    return el("div", { class: "encadre attention comptes-crees" },
      el("strong", { text: `${r.crees.length} compte(s) créé(s) : mots de passe affichés une seule fois` }),
      r.crees.length ? el("div", { class: "table-wrap" }, el("table", {},
        el("thead", {}, el("tr", {}, ["Nom", "Identifiant", "Mot de passe"].map(h => el("th", { scope: "col", text: h })))),
        el("tbody", {}, r.crees.map(c => el("tr", {}, el("td", { text: c.nom }), el("td", {}, el("code", { text: c.username })), el("td", {}, el("code", { class: "mdp", text: c.mot_de_passe }))))))) : null,
      r.erreurs.length ? el("ul", { class: "erreur" }, r.erreurs.map(e => el("li", { text: e }))) : null,
      r.crees.length ? el("p", { class: "boutons" }, copier, " ",
        el("button", { type: "button", class: "btn secondaire petit", text: "Imprimer", onclick: () => window.print() })) : null,
      el("p", { text: "Distribue-les en main propre : chacun pourra changer le sien dans « Mon compte »." }));
  }

  // ---------- menu du compte (avatar en haut à droite)
  function majMenuCompte() {
    menuCompte.hidden = lienCompte.hidden;
    if (moi && !menuCompte.hidden) {
      const mots = (moi.nom || moi.username || "?").trim().split(/\s+/);
      btnAvatar.textContent = ((mots[0] || "?")[0] + (mots.length > 1 ? mots[mots.length - 1][0] : "")).toUpperCase();
      document.getElementById("menu-nom").textContent = moi.nom || moi.username;
      document.getElementById("menu-role").textContent = moi.role === "admin" ? "Administrateur" : "Élève";
    }
    fermerMenu();
  }
  const itemsMenu = () => [...menuListe.querySelectorAll('[role="menuitem"]')].filter(n => !n.hidden);
  function ouvrirMenu(focusPremier) {
    menuListe.hidden = false;
    btnAvatar.setAttribute("aria-expanded", "true");
    if (focusPremier) itemsMenu()[0]?.focus();
  }
  function fermerMenu(rendreFocus) {
    if (menuListe.hidden) return;
    menuListe.hidden = true;
    btnAvatar.setAttribute("aria-expanded", "false");
    if (rendreFocus) btnAvatar.focus();
  }
  btnAvatar.addEventListener("click", ev => { ev.stopPropagation(); if (menuListe.hidden) ouvrirMenu(ev.detail === 0); else fermerMenu(); });
  btnAvatar.addEventListener("keydown", ev => {
    if (ev.key === "ArrowDown") { ev.preventDefault(); ouvrirMenu(true); }
    else if (ev.key === "Escape" && !menuListe.hidden) { ev.preventDefault(); ev.stopPropagation(); fermerMenu(); }
  });
  menuListe.addEventListener("keydown", ev => {
    const its = itemsMenu(), i = its.indexOf(document.activeElement);
    if (ev.key === "Escape") { ev.preventDefault(); fermerMenu(true); }
    else if (ev.key === "ArrowDown") { ev.preventDefault(); its[(i + 1) % its.length].focus(); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); its[(i - 1 + its.length) % its.length].focus(); }
    else if (ev.key === "Tab") fermerMenu();
  });
  menuListe.addEventListener("click", ev => { if (ev.target.closest('[role="menuitem"]')) fermerMenu(); });
  document.addEventListener("click", ev => { if (!menuCompte.contains(ev.target)) fermerMenu(); });
  window.addEventListener("hashchange", () => fermerMenu());
  // la barre du haut se resserre et s'opacifie dès qu'on défile
  const barreHaut = document.querySelector(".topbar");
  // hystérésis : la barre change de taille, sans marge elle pourrait osciller autour du seuil
  addEventListener("scroll", () => {
    if (scrollY > 40) barreHaut.classList.add("defile");
    else if (scrollY < 4) barreHaut.classList.remove("defile");
  }, { passive: true });

  btnDeco.addEventListener("click", async () => {
    try { await api("deconnexion", { method: "POST" }); } catch (_) { /* rien */ }
    moi = null;
    cacheFiches = null;
    location.hash = "#/connexion";
  });

  // ---------- accueil
  async function fiches() {
    if (!cacheFiches) cacheFiches = (await api("fiches")).fiches;
    return cacheFiches;
  }

  const NOMS_GENRE = { fiche: "Leçon", quiz: "Quiz", flashcards: "Flashcards", "carte-mentale": "Carte mentale" };
  const ICONES_GENRE = { fiche: "📄", quiz: "❓", flashcards: "🃏", "carte-mentale": "🧠" };
  const TEINTES = [212, 152, 28, 280, 350, 190, 48, 250, 120, 0];

  function teinte(nom) {
    let h = 0;
    for (const c of nom || "") h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return TEINTES[h % TEINTES.length];
  }
  function colorer(n, nom) {
    n.style.setProperty("--h", String(teinte(nom)));
    return n;
  }

  function grouper(liste, cle) {
    const m = new Map();
    for (const f of liste) {
      const k = f[cle] || "Autre";
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(f);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr", { numeric: true }));
  }

  // une leçon et ses enfants (quiz, flashcards, carte mentale, exercices…) rattachés par le champ « lecon »
  const estLecon = f => !f.lecon;
  function nomEnfant(x) {
    const g = x.genre || "fiche";
    if (g !== "fiche") return [ICONES_GENRE[g], NOMS_GENRE[g]];
    return ["📝", /-exercices$/.test(x.id) ? "Exercices" : x.titre];
  }
  function enfantsDe(f, liste) {
    const parId = new Map(liste.map(x => [x.id, x]));
    return (f.enfants || []).map(id => parId.get(id)).filter(Boolean);
  }

  function carte(f) {
    const g = f.genre || "fiche";
    const lue = local.lire("lues", {})[f.id], sc = scoreDe(f.id);
    // recto : titre ; verso (au survol) : où elle se range, ses étiquettes et où tu en es
    return colorer(el("li", { class: "carte" },
      el("a", { class: "retourne", href: "#/fiche/" + encodeURIComponent(f.id) },
        el("span", { class: "ret-in" },
          el("span", { class: "cote c-recto" },
            el("span", { class: "carte-icone", "aria-hidden": "true", text: ICONES_GENRE[g] }),
            el("span", { class: "carte-texte" },
              el("strong", {}, favoris().has(f.id) ? "⭐ " : "", f.titre),
              el("span", { class: "carte-meta" },
                el("span", { class: "puce-genre", text: NOMS_GENRE[g] }),
                f.prof ? el("span", { text: f.prof }) : null,
                el("span", { class: "carte-date", title: "Mise à jour le " + dateFr(f.maj), text: depuisJour(f.maj) })),
              sc ? el("span", { class: "record", text: `🏆 ${sc.meilleur} %` }) : null,
              f.lecon || !(cacheFiches && (f.enfants || []).length) ? null : el("span", { class: "carte-activites", title: "Activités de la leçon" },
                enfantsDe(f, cacheFiches).map(x => el("span", { class: "activite", title: nomEnfant(x)[1], text: nomEnfant(x)[0] }))))),
          el("span", { class: "cote c-verso", "aria-hidden": "true" },
            el("span", { class: "verso-titre", text: f.chapitre || f.theme || f.matiere || NOMS_GENRE[g] }),
            (f.tags || []).length ? el("span", { class: "verso-tags" }, f.tags.slice(0, 4).map(t => el("span", { class: "tag", text: t }))) : null,
            el("span", { class: "verso-pied" },
              el("span", { class: "verso-etat", text: (lue ? "✓ Ouverte le " + dateFr(lue) : "Pas encore ouverte") + (sc ? ` · 🏆 ${sc.meilleur} %` : "") }),
              el("span", { class: "verso-action", text: lue ? "Revoir →" : "Découvrir →" })))))), f.matiere);
  }

  function ongletsBarre(label, items, actif, lien) {
    return el("nav", { class: "tabs", "aria-label": label },
      items.map(([cle, nom, nb]) => {
        const a = el("a", { href: lien(cle), class: cle ? "tab" : "tab tout", "aria-current": cle === actif ? "page" : null },
          cle ? el("span", { class: "pastille", "aria-hidden": "true" }) : null, nom,
          nb !== undefined ? el("span", { class: "compte-tab", text: String(nb) }) : null);
        return cle ? colorer(a, cle) : a;
      }));
  }

  async function pageAccueil(params) {
    titrer("");
    const vue = params.get("vue") === "bloc" ? "bloc" : "prof";
    const dim = vue === "bloc" ? "bloc" : "matiere";
    const m = params.get("m") || "";
    const p = params.get("p") || "";
    const genre = params.get("genre") || "";
    const tag = params.get("tag") || "";
    const tout = await fiches();
    const liste = tout.filter(estLecon); // on ne montre que les leçons ; leurs activités sont dans la leçon
    const aActivite = (f, g) => !g || enfantsDe(f, tout).some(x => (x.genre || "fiche") === g);
    const lien = o => {
      const v = { vue: vue === "bloc" ? "bloc" : "", m, p, genre, tag, ...o };
      return "#/?" + new URLSearchParams(Object.entries(v).filter(([, x]) => x)).toString();
    };

    const parDim = grouper(liste, dim);
    const tabsM = ongletsBarre(vue === "bloc" ? CONFIG.groupes : "Matières",
      [["", "Tout", liste.length], ...parDim.map(([k, fs]) => [k, k === "Autre" ? (vue === "bloc" ? "Sans " + CONFIG.groupe.toLowerCase() : "Autre") : k, fs.length])],
      m, k => lien({ m: k, p: "", tag: "" }));

    let dansM = m ? liste.filter(f => (f[dim] || "Autre") === m) : liste;
    let tabsP = null;
    if (m && vue === "prof") {
      const profs = grouper(dansM.filter(f => f.prof), "prof");
      if (profs.length > 1 || (profs.length === 1 && dansM.some(f => !f.prof))) {
        tabsP = ongletsBarre("Profs", [["", "Tous les profs"], ...profs.map(([k, fs]) => [k, k, fs.length])], p, k => lien({ p: k }));
        tabsP.classList.add("sous");
      }
      if (p) dansM = dansM.filter(f => f.prof === p);
    }

    const compteG = g => dansM.filter(f => aActivite(f, g)).length;
    const genres = el("div", { class: "seg", role: "group", "aria-label": "Leçons avec" },
      [["", "Toutes les leçons"], ...Object.entries(NOMS_GENRE).filter(([g]) => g !== "fiche")].filter(([g]) => !g || compteG(g))
        .map(([g, n]) => el("button", { type: "button", "aria-pressed": String(g === genre), title: g ? `Leçons avec ${n.toLowerCase()}` : null, onclick: () => { location.hash = lien({ genre: g }); } },
          g ? ICONES_GENRE[g] + " " : "", g ? "Avec " + n.toLowerCase() : n)));

    const tagsDispo = [...new Set(dansM.flatMap(f => f.tags))].sort((a, b) => a.localeCompare(b, "fr"));
    const filtreTags = tagsDispo.length ? el("details", { class: "filtre-tags", open: tag ? true : null },
      el("summary", { text: tag ? `Étiquette : ${tag}` : `Étiquettes (${tagsDispo.length})` }),
      el("div", { class: "tags" }, tagsDispo.map(t =>
        el("a", { class: "tag", href: lien({ tag: t === tag ? "" : t }), "aria-current": t === tag ? "true" : null, text: t })))) : null;

    const filtrees = dansM.filter(f => aActivite(f, genre) && (!tag || f.tags.includes(tag)));
    const sections = [];
    if (!filtrees.length) sections.push(el("p", { class: "vide", text: "Aucune fiche ici pour l'instant." }));
    else if (!m) {
      if (!genre && !tag) {
        const favs = favoris();
        const mesFavs = tout.filter(f => favs.has(f.id));
        if (mesFavs.length) sections.push(el("section", { class: "groupe" }, el("h2", { text: "⭐ Mes favoris" }), el("ul", { class: "cartes" }, mesFavs.map(carte))));
        const limite = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
        const nouv = liste.filter(f => f.maj >= limite).sort((a, b) => b.maj.localeCompare(a.maj)).slice(0, 6);
        if (nouv.length && nouv.length < liste.length) sections.push(el("section", { class: "groupe" }, el("h2", { text: "🆕 Nouveautés de la semaine" }), el("ul", { class: "cartes" }, nouv.map(carte))));
      }
      for (const [k, fs] of grouper(filtrees, dim)) {
        sections.push(colorer(el("section", { class: "groupe" },
          el("h2", {}, el("span", { class: "pastille", "aria-hidden": "true" }), el("a", { href: lien({ m: k }), text: k }),
            el("span", { class: "compte-tab", text: String(fs.length) })),
          el("ul", { class: "cartes" }, fs.sort(parChapitre).slice(0, 6).map(carte)),
          fs.length > 6 ? el("a", { class: "voir-tout", href: lien({ m: k }), text: `Voir les ${fs.length} →` }) : null), k));
      }
    } else {
      const parChap = fs => {
        const chaps = grouper(fs, "chapitre");
        // une leçon par chapitre (le cas normal) : une seule grille, pas de titre par chapitre
        if (chaps.every(([, gs]) => gs.length === 1)) return [el("ul", { class: "cartes" }, fs.slice().sort(parChapitre).map(carte))];
        return chaps.map(([chap, gs]) => el("section", { class: "groupe" },
          el("h3", { text: chap === "Autre" ? "Divers" : chap }),
          el("ul", { class: "cartes" }, gs.sort(parChapitre).map(carte))));
      };
      if (filtrees.some(f => f.theme)) {
        // thèmes / catégories : sections repliables, état retenu dans le navigateur
        const replies = new Set(local.lire("themes-replies", []));
        const themes = grouper(filtrees, "theme").sort((a, b) => (a[0] === "Autre") - (b[0] === "Autre"));
        for (const [theme, fs] of themes) {
          const cle = m + "|" + (p || "") + "|" + theme;
          const d = el("details", { class: "theme", open: !replies.has(cle) },
            el("summary", {}, el("span", { class: "theme-nom", text: theme === "Autre" ? "Hors thème" : theme }),
              el("span", { class: "compte-tab", text: String(fs.length) })),
            parChap(fs));
          d.addEventListener("toggle", () => {
            const r = new Set(local.lire("themes-replies", []));
            if (d.open) r.delete(cle); else r.add(cle);
            local.ecrire("themes-replies", [...r]);
          });
          sections.push(d);
        }
      } else sections.push(...parChap(filtrees));
    }

    const regl = m ? null : await reglages();
    const fenteRecherche = el("div", { class: "hero-search" });
    const hero = m ? null : heroAccueil(liste, regl, fenteRecherche);

    const bascule = el("a", { class: "lien-vue", href: "#/?" + (vue === "bloc" ? "" : "vue=bloc"), text: vue === "bloc" ? "Voir par matière" : "Voir par " + CONFIG.groupe.toLowerCase() });
    const raccourcis = m && vue === "prof" ? el("div", { class: "raccourcis" },
      el("a", { class: "btn secondaire petit", href: "#/revision?m=" + encodeURIComponent(m), text: `🔁 Réviser ${m}` }),
      el("a", { class: "btn secondaire petit", href: "#/examen?m=" + encodeURIComponent(m), text: `🎯 Examen ${m}` })) : null;
    const pn = m || moi.pronote ? null : await pronote();
    const zonePerso = !m && moi.pronote ? el("div", { class: "pn-attente" }) : null;
    if (zonePerso) pronotePerso().then(d => zonePerso.replaceWith(blocAujourdhui({ ...d, mes_groupes: [], groupes: [] }, true) || ""))
      .catch(async () => { const c = await pronote(); zonePerso.replaceWith((c && blocAujourdhui(c)) || ""); });
    const reste = [regl ? bandeauxAnnonces(regl) : null, pn ? blocAujourdhui(pn) : zonePerso, regl ? prochainsControles(regl) : null, tabsM, tabsP, raccourcis,
      el("div", { class: "barre-vues" }, genres, filtreTags, bascule), sections];
    if (hero) {
      // Accueil : le bandeau occupe le premier écran, centré ; le reste apparaît au scroll.
      const suite = el("div", { class: "suite-accueil", id: "suite" }, reste.flat(Infinity).filter(Boolean));
      const fleche = el("button", { type: "button", class: "voir-suite", "aria-label": "Voir la suite" },
        el("span", { text: "Voir la suite" }), el("span", { class: "voir-suite-fleche", "aria-hidden": "true", text: "↓" }));
      fleche.addEventListener("click", () => suite.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
      vider(el("section", { class: "ecran-accueil" }, hero, fleche), suite);
      reveler(suite);
    } else vider(...reste);
    main.querySelectorAll('.tabs [aria-current="page"]').forEach(a => { const t = a.parentElement; t.scrollLeft = a.offsetLeft - t.offsetLeft - (t.clientWidth - a.offsetWidth) / 2; });
    if (!m) { placerRecherche(fenteRecherche); arrimerAuScroll(fenteRecherche); }
    window.scrollTo(0, 0);
  }

  // Accueil : quand la grande barre sort par le haut, elle glisse dans la barre du haut et s'y fixe ;
  // quand on remonte, elle retourne dans le bandeau. Animation « FLIP » : on part de l'ancienne position.
  function deplacerRecherche(dest) {
    const r0 = formQ.getBoundingClientRect();
    placerRecherche(dest);
    const r1 = formQ.getBoundingClientRect();
    if (!r0.width || !r1.width || matchMedia("(prefers-reduced-motion: reduce)").matches || !formQ.animate) return;
    formQ.animate([
      { transformOrigin: "top left", transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(${r0.width / r1.width}, ${r0.height / r1.height})` },
      { transformOrigin: "top left", transform: "none" },
    ], { duration: 480, easing: "cubic-bezier(.3, 1.25, .5, 1)" });
  }
  function arrimerAuScroll(fente) {
    fente.style.minHeight = fente.offsetHeight + "px"; // garde la place : la page ne saute pas
    const barre = document.querySelector(".topbar");
    let attente = false;
    const verifier = () => {
      attente = false;
      if (!document.body.contains(fente)) { removeEventListener("scroll", auScroll); return; }
      if (document.activeElement === champQ) return; // on ne déplace pas un champ en cours de saisie
      const r = fente.getBoundingClientRect(), h = barre.offsetHeight;
      const dansBandeau = formQ.parentElement === fente;
      // marge entre les deux seuils : pas d'aller-retour quand la barre du haut change de hauteur (téléphone)
      if (dansBandeau && r.bottom < h) { deplacerRecherche(null); formQ.classList.add("arrimee"); }
      else if (!dansBandeau && formQ.parentElement === barre && r.top > h + 40) { formQ.classList.remove("arrimee"); deplacerRecherche(fente); }
    };
    const auScroll = () => { if (!attente) { attente = true; requestAnimationFrame(verifier); } };
    addEventListener("scroll", auScroll, { passive: true });
  }

  // Fait apparaître en douceur les blocs quand ils arrivent à l'écran.
  function reveler(conteneur) {
    if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const obs = new IntersectionObserver(entrees => entrees.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add("vu"); obs.unobserve(e.target); }
    }), { rootMargin: "0px 0px -8% 0px" });
    let i = 0;
    const cibles = conteneur instanceof Element ? [...conteneur.children] : [...conteneur];
    for (const n of cibles) {
      if (n.classList.contains("apparait") || n.classList.contains("lecture")) continue;
      const d = Math.min(i++, 6) * 45;
      n.classList.add("apparait");
      if (d) {
        n.style.transitionDelay = d + "ms";
        setTimeout(() => { n.style.transitionDelay = ""; }, d + 700); // ne retarde pas les effets de survol ensuite
      }
      obs.observe(n);
    }
  }
  // Toutes les pages : les blocs arrivent en fondu (et ceux d'une fiche au fil de la lecture).
  function animerPage() {
    if (main.querySelector(".ecran-accueil")) return; // l'accueil gère déjà sa suite
    reveler(main);
    const fiche = main.querySelector("article.fiche");
    if (fiche) reveler(fiche);
    const texte = main.querySelector(".fiche-texte");
    if (texte) reveler(texte);
  }

  // Accueil : un cran de molette vers le bas depuis le bandeau amène directement à la suite,
  // un cran vers le haut en haut de la suite ramène au bandeau. Le reste du défilement est normal.
  let glisseEnCours = false;
  window.addEventListener("wheel", ev => {
    const suite = document.getElementById("suite");
    if (!suite || ev.ctrlKey || Math.abs(ev.deltaY) < Math.abs(ev.deltaX)) return;
    if (document.body.classList.contains("recherche-active")) return;
    const cible = suite.getBoundingClientRect().top + scrollY - 84;
    const vers = ev.deltaY > 0 && scrollY < cible - 10 ? cible : ev.deltaY < 0 && scrollY > 10 && scrollY <= cible + 10 ? 0 : null;
    if (vers === null) return;
    ev.preventDefault();
    if (glisseEnCours) return;
    glisseEnCours = true;
    scrollTo({ top: vers, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setTimeout(() => { glisseEnCours = false; }, 700);
  }, { passive: false });

  // Bandeau d'accueil : quelques tuiles qui disent quoi faire maintenant, puis la grande recherche.
  function heroAccueil(liste, regl, fenteRecherche) {
    const s = serie();
    const nbRatees = Object.keys(local.lire("ratees", {})).length;
    const lues = local.lire("lues", {});
    // Une tuile a deux faces : le recto dit quoi faire, le verso (au survol) donne les détails.
    const tuile = (href, icone, titre, detail, cls, verso, action) => {
      const lignes = el("span", { class: "verso-lignes" }, (verso || []).slice(0, 3).map(l => el("span", { text: l })));
      return el("a", { class: "tuile retourne" + (cls ? " " + cls : ""), href },
        el("span", { class: "ret-in" },
          el("span", { class: "cote c-recto" },
            el("span", { class: "tuile-ico", "aria-hidden": "true", text: icone }),
            el("span", { class: "tuile-titre", text: titre }),
            el("span", { class: "tuile-detail", text: detail })),
          el("span", { class: "cote c-verso", "aria-hidden": "true" },
            lignes,
            el("span", { class: "verso-action", text: (action || "Ouvrir") + " →" }))));
    };
    const tuiles = [], pris = new Set();
    // tuiles de remplacement quand il n'y a rien de mieux à proposer (jamais deux fois la même)
    const SECOURS = [
      ["examen", "#/examen", "🎯", "Mode examen", "Teste-toi sur une matière", ["Questions tirées au hasard dans les fiches", "Score à la fin, sans aide"], "S'entraîner"],
      ["defi", "#/defi", "🏆", "Défi de la semaine", "Mesure-toi à la classe", ["Les mêmes questions pour toute la classe", "Classement avec pseudo (facultatif)"], "Relever le défi"],
      ["proposer", "#/proposer", "✚", "Proposer une fiche", "Partage tes cours", ["Envoie une fiche ou une correction", "Un admin la relit avant publication"], "Proposer"],
    ];
    const secours = () => {
      const [k, h, i, t, d, v, a] = SECOURS.find(([k]) => !pris.has(k));
      pris.add(k);
      return tuile(h, i, t, d, "", v, a);
    };

    // 1. révision du jour (les chiffres arrivent juste après)
    const rev = tuile("#/revision", "🔁", "Révision du jour", "…", "principale", ["Calcul en cours…"], "Commencer");
    api("cartes").then(({ cartes }) => {
      const { dues, neuves } = cartesDuJour(cartes), n = dues.length + neuves.length;
      rev.querySelector(".tuile-detail").textContent = n ? `${n} carte${n > 1 ? "s" : ""} à revoir` : "Tout est à jour ✓";
      rev.querySelector(".verso-lignes").replaceChildren(...[
        `${dues.length} à revoir · ${neuves.length} nouvelle${neuves.length > 1 ? "s" : ""}`,
        n ? `Environ ${Math.max(1, Math.round(n * 12 / 60))} min` : "Reviens demain pour la suite",
      ].map(t => el("span", { text: t })));
      if (!n) rev.classList.remove("principale");
    }).catch(() => {});
    tuiles.push(rev); pris.add("revision");

    // 2. prochain contrôle, sinon une tuile de remplacement
    const ctrl = (regl && regl.controles || []).filter(k => joursAvant(k.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (ctrl) {
      const nbJ = (ctrl.fiches || []).length;
      tuiles.push(colorer(tuile("#/controle/" + ctrl.id, ctrl.emoji || "📅", "Prochain contrôle", `${nomControle(ctrl)} · ${quand(ctrl)}`, joursAvant(ctrl.date) <= 7 ? "urgent" : "",
        [ctrl.matiere, dateLongue(ctrl), nbJ ? `${nbJ} fiche${nbJ > 1 ? "s" : ""} à réviser` : "Pas de fiche jointe"].filter(Boolean), "Préparer"), ctrl.matiere));
    } else tuiles.push(secours());

    // 3. reprendre la dernière fiche ouverte, sinon une tuile de remplacement
    const der = local.lire("derniere-fiche", null);
    const fDer = der && liste.find(f => f.id === der);
    if (fDer) tuiles.push(tuile("#/fiche/" + encodeURIComponent(fDer.id), ICONES_GENRE[fDer.genre || "fiche"] || "📖", "Reprendre", fDer.titre, "",
      [fDer.matiere, fDer.chapitre || fDer.theme, lues[fDer.id] ? "Ouverte le " + dateFr(lues[fDer.id]) : ""].filter(Boolean), "Continuer"));
    else tuiles.push(secours());

    // 4. points faibles s'il y en a, sinon progression
    const nbLues = Object.keys(lues).length;
    if (nbRatees) { tuiles.push(tuile("#/points-faibles", "🩹", "Points faibles", `${nbRatees} question${nbRatees > 1 ? "s" : ""} à retravailler`, "",
      ["Les questions ratées en quiz et en examen", "Réussis-les pour les faire disparaître"], "Retravailler")); pris.add("points-faibles"); }
    else { tuiles.push(tuile("#/progression", s ? "🔥" : "📊", "Ma progression", s ? `${s} jour${s > 1 ? "s" : ""} de suite` : "Commence ta série aujourd'hui", "",
      [`${nbLues} fiche${nbLues > 1 ? "s" : ""} ouverte${nbLues > 1 ? "s" : ""} sur ${liste.length}`, s ? `Série en cours : ${s} j` : "Révise aujourd'hui pour lancer ta série"], "Voir")); pris.add("progression"); }

    const liens = [
      ["examen", "#/examen", "🎯 Mode examen"], ["defi", "#/defi", "🏆 Défi"], ["progression", "#/progression", s ? `🔥 ${s} j · Progression` : "📊 Progression"],
      ["pronote", "#/pronote", "🎓 Mon Pronote"], ["proposer", "#/proposer", "✚ Proposer une fiche"], ["demandes", "#/demandes", "Mes demandes"],
    ].filter(([k]) => !pris.has(k) && (k !== "pronote" || moi.pronote));

    return el("section", { class: "hero hero-recherche" },
      el("h1", {}, "Salut ", el("span", { class: "accent", text: moi.nom.split(" ")[0] }), " 👋"),
      el("p", { class: "hero-sous", text: "On révise quoi aujourd'hui ?" }),
      el("nav", { class: "tuiles", "aria-label": "Raccourcis" }, tuiles),
      el("nav", { class: "hero-liens", "aria-label": "Autres pages" }, liens.map(([, h, t]) => el("a", { href: h, text: t }))),
      fenteRecherche,
      el("p", { class: "hero-astuce" }, "Définitions et fiches s'affichent pendant que tu tapes · raccourci ",
        el("kbd", { text: "/" }), " ou ", el("kbd", { text: "Ctrl" }), "+", el("kbd", { text: "K" })));
  }

  function parChapitre(a, b) {
    return (a.chapitre + a.titre).localeCompare(b.chapitre + b.titre, "fr", { numeric: true });
  }

  // « aujourd'hui », « hier », « il y a 3 j », « il y a 2 sem. », sinon la date
  function depuisJour(iso) {
    const j = -joursAvant((iso || "").slice(0, 10));
    if (!Number.isFinite(j)) return dateFr(iso);
    if (j <= 0) return "aujourd'hui";
    if (j === 1) return "hier";
    if (j < 14) return `il y a ${j} j`;
    if (j < 60) return `il y a ${Math.round(j / 7)} sem.`;
    return dateFr(iso);
  }
  function dateFr(iso) {
    const [a, mo, j] = (iso || "").split("-");
    return j ? `${j}/${mo}/${a}` : iso;
  }

  // ---------- recherche : auto-complétion + page de résultats
  // surligne les mots cherchés (sans accents ni majuscules) dans un texte, en nœuds DOM
  function surligner(texte, q) {
    const mots = norm(q).split(" ").filter(m => m.length >= 2);
    const frag = document.createDocumentFragment();
    if (!mots.length) { frag.append(texte); return frag; }
    // on cherche dans une version « aplatie » de même longueur, caractère par caractère
    const plat = texte.split("").map(c => c.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").charAt(0) || c).join("");
    const zones = [];
    for (const m of mots) {
      let i = plat.indexOf(m);
      while (i >= 0) { zones.push([i, i + m.length]); i = plat.indexOf(m, i + m.length); }
    }
    zones.sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [d, f] of zones) {
      if (d < pos) continue;
      if (d > pos) frag.append(texte.slice(pos, d));
      frag.append(el("mark", { text: texte.slice(d, f) }));
      pos = f;
    }
    if (pos < texte.length) frag.append(texte.slice(pos));
    return frag;
  }
  const sansMd = t => (t || "").replace(/\*\*|`/g, "").replace(/(^|\s)\*(\S)/g, "$1$2").replace(/(\S)\*(\s|$)/g, "$1$2");

  const lienBloc = (id, bloc) => `#/fiche/${encodeURIComponent(id)}${bloc !== null && bloc !== undefined ? "?b=" + bloc : ""}`;
  const allerRecherche = q => { if (q) location.hash = "#/recherche?q=" + encodeURIComponent(q); };

  const ac = (() => {
    const liste = el("div", { id: "ac-liste", class: "ac", role: "listbox", "aria-label": "Suggestions", hidden: true });
    formQ.append(liste);
    champQ.setAttribute("role", "combobox");
    champQ.setAttribute("aria-autocomplete", "list");
    champQ.setAttribute("aria-controls", "ac-liste");
    champQ.setAttribute("aria-expanded", "false");
    let items = [], actif = -1, minuteur = null, derniere = "", jeton = 0;
    const fermer = () => { clearTimeout(minuteur); jeton++; liste.hidden = true; champQ.setAttribute("aria-expanded", "false"); champQ.removeAttribute("aria-activedescendant"); actif = -1; };
    const marquer = i => {
      items.forEach((it, k) => it.n.setAttribute("aria-selected", String(k === i)));
      actif = i;
      if (i >= 0) { champQ.setAttribute("aria-activedescendant", items[i].n.id); items[i].n.scrollIntoView({ block: "nearest" }); }
      else champQ.removeAttribute("aria-activedescendant");
    };
    const choisir = i => {
      const it = items[i];
      fermer();
      if (!it) return;
      champQ.blur();
      location.hash = it.href;
    };
    function afficher(q, r) {
      items = [];
      const option = (href, cls, ...enfants) => {
        const n = el("a", { id: "ac-" + items.length, class: "ac-item " + cls, role: "option", href, "aria-selected": "false", tabindex: "-1" }, ...enfants);
        n.addEventListener("mousedown", ev => ev.preventDefault()); // garde le focus dans le champ
        n.addEventListener("click", ev => { ev.preventDefault(); choisir(items.findIndex(x => x.n === n)); });
        items.push({ n, href });
        return n;
      };
      const groupes = [];
      if (r.definitions.length) groupes.push(el("div", { class: "ac-groupe", role: "group", "aria-label": "Définitions" },
        el("div", { class: "ac-titre", "aria-hidden": "true", text: "📖 Définitions" }),
        r.definitions.map(d => option(lienBloc(d.id, d.bloc), "ac-def",
          el("span", { class: "ac-terme" }, surligner(d.terme, q)),
          el("span", { class: "ac-texte", text: sansMd(d.texte) })))));
      if (r.fiches.length) groupes.push(el("div", { class: "ac-groupe", role: "group", "aria-label": "Fiches" },
        el("div", { class: "ac-titre", "aria-hidden": "true", text: "📚 Fiches" }),
        r.fiches.map(f => option(lienBloc(f.id), "ac-fiche",
          el("span", { class: "ac-ico", "aria-hidden": "true", text: ICONES_GENRE[f.genre] || "📄" }),
          el("span", { class: "ac-terme" }, surligner(f.titre, q)),
          el("span", { class: "ac-matiere", text: f.matiere })))));
      groupes.push(option("#/recherche?q=" + encodeURIComponent(q), "ac-tout",
        "🔎 Chercher « ", el("strong", { text: q }), " » dans tous les cours"));
      liste.replaceChildren(...groupes);
      liste.hidden = false;
      champQ.setAttribute("aria-expanded", "true");
      marquer(-1);
    }
    async function chercher() {
      const q = champQ.value.trim();
      if (q.length < 2) { fermer(); return; }
      if (q === derniere && !liste.hidden) return;
      derniere = q;
      const moi_ = ++jeton;
      try {
        const r = await api("suggestions?q=" + encodeURIComponent(q));
        if (moi_ === jeton && champQ.value.trim() === q && document.activeElement === champQ) afficher(q, r);
      } catch (_) { /* hors ligne : on garde la recherche classique */ }
    }
    champQ.addEventListener("input", () => { clearTimeout(minuteur); minuteur = setTimeout(chercher, 120); });
    champQ.addEventListener("focus", () => { if (champQ.value.trim().length >= 2) { derniere = ""; chercher(); } });
    champQ.addEventListener("blur", () => setTimeout(fermer, 120));
    champQ.addEventListener("keydown", ev => {
      if (ev.key === "Escape") { if (!liste.hidden) { ev.preventDefault(); fermer(); } else champQ.blur(); return; }
      if (liste.hidden || !items.length) return;
      if (ev.key === "ArrowDown") { ev.preventDefault(); marquer(actif + 1 >= items.length ? 0 : actif + 1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); marquer(actif <= 0 ? items.length - 1 : actif - 1); }
      else if (ev.key === "Enter" && actif >= 0) { ev.preventDefault(); choisir(actif); }
    });
    // raccourci « / » ou Ctrl+K pour aller dans la recherche depuis n'importe où
    document.addEventListener("keydown", ev => {
      const t = ev.target, saisie = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (formQ.hidden) return;
      if ((ev.key === "/" && !saisie) || (ev.key.toLowerCase() === "k" && (ev.ctrlKey || ev.metaKey))) {
        ev.preventDefault(); champQ.focus(); champQ.select();
      }
    });
    return { fermer };
  })();

  // Accueil : au clic, la grande barre se « décolle » et le reste de la page est flouté.
  const voile = el("div", { class: "voile-recherche", "aria-hidden": "true" });
  document.body.append(voile);
  voile.addEventListener("mousedown", ev => { ev.preventDefault(); champQ.blur(); });
  const fente = () => formQ.parentElement;
  const finFocus = () => {
    if (!document.body.classList.contains("recherche-active")) return;
    document.body.classList.remove("recherche-active");
    const f = fente();
    if (f && f.classList.contains("hero-search")) {
      f.classList.add("recoller");
      setTimeout(() => f.classList.remove("recoller"), 450);
    }
  };
  champQ.addEventListener("focus", () => {
    document.body.classList.add("recherche-active");
    if (!formQ.classList.contains("grande")) return;
    // laisse de la place sous la barre pour les suggestions
    const r = formQ.getBoundingClientRect();
    if (r.top > innerHeight * 0.35 || r.top < 70) {
      const reduit = matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollBy({ top: r.top - Math.min(140, innerHeight * 0.18), behavior: reduit ? "auto" : "smooth" });
    }
  });
  champQ.addEventListener("blur", finFocus);
  window.addEventListener("hashchange", finFocus);

  formQ.addEventListener("submit", ev => {
    ev.preventDefault();
    ac.fermer();
    allerRecherche(champQ.value.trim());
  });

  async function pageRecherche(q) {
    titrer("Recherche");
    if (champQ.value !== q && document.activeElement !== champQ) champQ.value = q;
    const r = await api("recherche?q=" + encodeURIComponent(q));
    const total = r.definitions.length + r.fiches.length + r.passages.length;
    const fil = el("p", { class: "vide", "aria-live": "polite" });
    const sections = [];
    if (r.definitions.length) sections.push(el("section", { class: "rs rs-defs", "aria-labelledby": "rs-d" },
      el("h2", { id: "rs-d" }, "📖 Définitions ", el("span", { class: "compte-tab", text: String(r.definitions.length) })),
      el("ul", { class: "rs-liste" }, r.definitions.map(d => el("li", {},
        el("a", { class: "rs-def", href: lienBloc(d.id, d.bloc) },
          el("span", { class: "rs-etiquette", text: "Définition" }),
          el("strong", { class: "rs-terme" }, surligner(d.terme, q)),
          el("span", { class: "rs-texte" }, inline(d.texte)),
          el("span", { class: "rs-source", text: [d.matiere, d.theme, d.chapitre].filter(Boolean).join(" › ") + " · " + d.titre })))))));
    if (r.fiches.length) sections.push(el("section", { class: "rs rs-fiches", "aria-labelledby": "rs-f" },
      el("h2", { id: "rs-f" }, "📚 Fiches ", el("span", { class: "compte-tab", text: String(r.fiches.length) })),
      el("ul", { class: "rs-chips" }, r.fiches.map(f => el("li", {},
        el("a", { class: "rs-chip", href: lienBloc(f.id) },
          el("span", { "aria-hidden": "true", text: (ICONES_GENRE[f.genre] || "📄") + " " }),
          el("span", {}, surligner(f.titre, q)),
          el("span", { class: "rs-mat", text: f.matiere })))))));
    if (r.passages.length) sections.push(el("section", { class: "rs rs-passages", "aria-labelledby": "rs-p" },
      el("h2", { id: "rs-p" }, "📝 Passages de cours ", el("span", { class: "compte-tab", text: String(r.passages.length) })),
      el("ul", { class: "rs-liste" }, r.passages.map(p => el("li", {},
        el("a", { class: "rs-passage", href: lienBloc(p.id, p.bloc) },
          el("span", { class: "rs-source" }, el("strong", { text: p.titre }), " · " + [p.matiere, p.theme, p.chapitre].filter(Boolean).join(" › ")),
          p.type === "definition" && p.terme ? el("span", { class: "rs-dans", text: "Cité dans la définition de « " + p.terme + " »" })
            : p.titre_bloc ? el("span", { class: "rs-dans", text: (NOMS_BLOCS[p.type] || "") + " « " + sansMd(p.titre_bloc) + " »" }) : null,
          el("span", { class: "rs-extrait" }, surligner(sansMd(p.extrait), q))))))));
    fil.textContent = total ? [
      r.definitions.length ? `${r.definitions.length} définition(s)` : "",
      r.fiches.length ? `${r.fiches.length} fiche(s)` : "",
      r.passages.length ? `${r.passages.length} passage(s) de cours` : ""].filter(Boolean).join(" · ") : "Aucun résultat. Essaie un mot plus court ou sans faute de frappe.";
    vider(el("h1", { text: `Recherche : « ${q} »` }), fil, sections);
  }

  // ---------- blocs interactifs
  function norm(s) {
    return (s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function bonneReponse(q) {
    if (!q.choix) return null;
    if (Number.isInteger(q.bonne) && q.bonne >= 0 && q.bonne < q.choix.length) return q.bonne;
    const r = norm(q.reponse), ch = q.choix.map(norm);
    let idx = ch.findIndex(c => c === r);
    if (idx < 0) {
      const debut = ch.map((c, i) => [c, i]).filter(([c]) => c && r.startsWith(c)).sort((a, b) => b[0].length - a[0].length);
      if (debut.length) idx = debut[0][1];
    }
    if (idx < 0) {
      const motsR = new Set(r.split(" ").filter(w => w.length > 1));
      const scores = ch.map(c => {
        const mots = c.split(" ").filter(w => w.length > 1);
        return mots.length ? mots.filter(w => motsR.has(w)).length / mots.length : 0;
      });
      const tri = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
      if (tri[0][0] >= 0.5 && (tri.length < 2 || tri[0][0] - tri[1][0] >= 0.2)) idx = tri[0][1];
    }
    return idx >= 0 ? idx : null;
  }

  function melanger(t) {
    const a = t.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function versionImprimee(titre, items) {
    return el("div", { class: "imprime" }, el("h3", { text: titre }),
      el("ol", {}, items.map(([q, r]) => el("li", {}, el("div", {}, inline(q)), el("div", { class: "rep" }, inline(r))))));
  }

  function departJeu(icone, phrase, infos) {
    return [el("div", { class: "depart-icone", "aria-hidden": "true", text: icone }),
      el("p", { class: "question", text: phrase }),
      el("ul", { class: "depart-infos" }, infos.filter(Boolean).map(t => el("li", { text: t })))];
  }
  // petite pluie de confettis (purement décorative) quand le score est bon
  function confettis(n) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const z = el("div", { class: "confettis", "aria-hidden": "true" });
    for (let k = 0; k < n; k++) {
      const c = el("i");
      c.style.setProperty("--x", (Math.random() * 100).toFixed(1) + "%");
      c.style.setProperty("--d", (Math.random() * .5).toFixed(2) + "s");
      c.style.setProperty("--r", Math.round(Math.random() * 720 - 360) + "deg");
      c.style.setProperty("--hc", String(Math.round(Math.random() * 360)));
      z.append(c);
    }
    return z;
  }

  function rendreQuiz(b, fiche) {
    const zone = el("div", { class: "quiz-zone" });
    const racine = el("section", { class: "quiz" },
      el("div", { class: "jeu-entete" }, el("h2", { text: "❓ Quiz" })),
      zone, versionImprimee("Quiz", b.questions.map(q => [q.question + (q.choix ? " (" + q.choix.join(" / ") + ")" : ""), q.reponse])));
    let ordre, i, score, erreurs;

    const demarrer = questions => {
      ordre = questions; i = 0; score = 0; erreurs = [];
      question();
    };
    const progression = () => {
      const p = el("div", { class: "progression", role: "progressbar", "aria-label": "Progression", "aria-valuemin": "0", "aria-valuemax": String(ordre.length), "aria-valuenow": String(i) });
      const r = el("span", { class: "rempli" });
      r.style.width = (100 * i / ordre.length) + "%";
      p.append(r);
      return p;
    };

    const suivant = (juste, q) => {
      suivreQuestion(q, juste, q.fiche_id || (fiche && fiche.id), q.fiche_titre || (fiche && fiche.titre));
      if (juste) score++; else erreurs.push(q);
      i++;
      if (i < ordre.length) question(); else fin();
    };

    function question() {
      const q = ordre[i];
      const idx = bonneReponse(q);
      const retour = el("div", { class: "retour", "aria-live": "polite" });
      const actions = el("div", { class: "jeu-actions" });
      const corps = [el("div", { class: "jeu-info" }, el("span", { text: `Question ${i + 1} / ${ordre.length}` }), el("span", { text: `Score : ${score}` })),
        progression(), el("p", { class: "question" }, inline(q.question))];
      const montrer = (juste) => {
        retour.replaceChildren(el("div", { class: "explication " + (juste === true ? "bien" : juste === false ? "mal" : "") },
          el("strong", { text: juste === true ? "✓ Bonne réponse" : juste === false ? "✗ Raté" : "Réponse" }), el("p", {}, inline(q.reponse))));
      };
      if (q.choix) {
        const boutons = q.choix.map((c, k) => el("button", { type: "button", class: "choix-btn" },
          el("span", { class: "lettre", text: String.fromCharCode(65 + k) }), el("span", {}, inline(c))));
        boutons.forEach((btn, k) => btn.addEventListener("click", () => {
          boutons.forEach(x => { x.disabled = true; });
          if (idx !== null) {
            boutons[idx].classList.add("bon");
            if (k !== idx) btn.classList.add("faux");
            montrer(k === idx);
            const btnS = el("button", { type: "button", class: "btn", text: i + 1 < ordre.length ? "Question suivante →" : "Voir mon score", onclick: () => suivant(k === idx, q) });
            actions.replaceChildren(btnS);
            btnS.focus();
          } else {
            btn.classList.add("choisi");
            montrer(null);
            autoEval();
          }
        }));
        corps.push(el("div", { class: "choix-liste" }, boutons));
      } else {
        const voir = el("button", { type: "button", class: "btn", text: "Afficher la réponse", onclick: () => { montrer(null); autoEval(); } });
        actions.append(voir);
      }
      function autoEval() {
        const oui = el("button", { type: "button", class: "btn bien", text: "✓ J'avais bon", onclick: () => suivant(true, q) });
        actions.replaceChildren(el("span", { class: "vide", text: "Tu avais bon ?" }), oui,
          el("button", { type: "button", class: "btn mal", text: "✗ Raté", onclick: () => suivant(false, q) }));
        oui.focus();
      }
      const carteQ = el("div", { class: "jeu-carte q-entre", tabindex: "-1" }, corps, retour, actions,
        q.choix ? el("p", { class: "aide", text: `Touches A–${String.fromCharCode(64 + q.choix.length)} ou 1–${q.choix.length} pour répondre · Entrée pour continuer` }) : null);
      carteQ.addEventListener("keydown", e => {
        if (e.ctrlKey || e.metaKey || e.altKey || !q.choix) return;
        const t = e.key.toLowerCase();
        const k = /^[1-9]$/.test(t) ? Number(t) - 1 : /^[a-i]$/.test(t) ? t.charCodeAt(0) - 97 : -1;
        const btns = carteQ.querySelectorAll(".choix-btn");
        if (k >= 0 && k < btns.length && !btns[k].disabled) { e.preventDefault(); btns[k].click(); }
      });
      zone.replaceChildren(carteQ);
      carteQ.focus({ preventScroll: true });
    }

    function fin() {
      envoyerStats();
      const pct = Math.round(100 * score / ordre.length);
      if (fiche && ordre.length === b.questions.length) noterScore(fiche.id, score, ordre.length);
      const record = fiche ? scoreDe(fiche.id) : null;
      const msg = pct === 100 ? "Parfait, rien à redire 🏆" : pct >= 75 ? "Très bien, presque tout bon 💪" : pct >= 50 ? "Pas mal, encore un petit effort 👍" : "À retravailler, tu vas y arriver 📚";
      const anneau = el("div", { class: "anneau", role: "img", "aria-label": `Score ${score} sur ${ordre.length}` }, el("span", { text: `${score}/${ordre.length}` }));
      anneau.style.setProperty("--p", String(pct));
      zone.replaceChildren(el("div", { class: "jeu-carte fin" }, pct >= 75 ? confettis(36) : null, anneau, el("p", { class: "question", text: msg }),
        record ? el("p", { class: "vide", text: `🏆 Ton meilleur score : ${record.meilleur} %` }) : null,
        el("div", { class: "jeu-actions" },
          erreurs.length ? el("button", { type: "button", class: "btn", text: `Revoir mes ${erreurs.length} erreur(s)`, onclick: () => demarrer(erreurs.slice()) }) : null,
          el("button", { type: "button", class: "btn secondaire", text: "Recommencer (mélangé)", onclick: () => demarrer(melanger(b.questions)) }))));
    }

    const accueil = () => zone.replaceChildren(el("div", { class: "jeu-carte depart" },
      departJeu("❓", "Prêt à tester tes connaissances ?", [
        `${b.questions.length} question${b.questions.length > 1 ? "s" : ""}`,
        `≈ ${Math.max(1, Math.round(b.questions.length * 0.4))} min`,
        fiche && scoreDe(fiche.id) ? `🏆 Record : ${scoreDe(fiche.id).meilleur} %` : null]),
      el("div", { class: "jeu-actions" },
        el("button", { type: "button", class: "btn", text: "Commencer", onclick: () => demarrer(b.questions.slice()) }),
        el("button", { type: "button", class: "btn secondaire", text: "Ordre mélangé", onclick: () => demarrer(melanger(b.questions)) }))));
    accueil();
    return racine;
  }

  async function cleCarte(id, recto) {
    const h = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(id + "|" + recto));
    return [...new Uint8Array(h)].slice(0, 8).map(x => x.toString(16).padStart(2, "0")).join("");
  }

  function rendreFlashcards(b, fiche) {
    const zone = el("div", { class: "flash-zone" });
    const racine = el("section", { class: "flashcards" },
      el("div", { class: "jeu-entete" }, el("h2", { text: "🃏 " + (b.titre || "Flashcards") })),
      zone, versionImprimee(b.titre || "Flashcards", b.cartes.map(k => [k.recto, k.verso])));
    let paquet, i, sues, revoir;

    const demarrer = cartes => { paquet = cartes; i = 0; sues = 0; revoir = []; montrer(); };

    function montrer() {
      if (i >= paquet.length) return fin();
      const k = paquet[i];
      const carteEl = el("button", { type: "button", class: "flip", "aria-pressed": "false", "aria-label": "Carte : touche pour retourner" },
        el("span", { class: "flip-int" },
          el("span", { class: "face recto" }, el("small", { text: "Question" }), el("span", { class: "face-texte" }, inline(k.recto))),
          el("span", { class: "face verso" }, el("small", { text: "Réponse" }), el("span", { class: "face-texte" }, inline(k.verso)))));
      const retourner = () => carteEl.setAttribute("aria-pressed", String(carteEl.getAttribute("aria-pressed") !== "true"));
      const reste = paquet.length - i - 1;
      const pile = el("div", { class: "pile-fc" + (reste >= 2 ? " pile-3" : reste === 1 ? " pile-2" : "") }, carteEl);
      carteEl.addEventListener("click", retourner);
      let parti = false;
      const noter = su => {
        if (parti) return;
        parti = true;
        if (fiche && window.crypto && crypto.subtle) cleCarte(fiche.id, k.recto).then(c => noterCarte(c, su)).catch(() => {});
        noterActivite();
        if (su) sues++; else revoir.push(k);
        i++;
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return montrer();
        pile.classList.add(su ? "sort-droite" : "sort-gauche");
        setTimeout(montrer, 260);
      };
      const p = el("div", { class: "progression", role: "progressbar", "aria-label": "Progression", "aria-valuemin": "0", "aria-valuemax": String(paquet.length), "aria-valuenow": String(i) });
      const r = el("span", { class: "rempli" }); r.style.width = (100 * i / paquet.length) + "%"; p.append(r);
      const cont = el("div", { class: "jeu-carte", tabindex: "-1" },
        el("div", { class: "jeu-info" }, el("span", { text: `Carte ${i + 1} / ${paquet.length}` }), el("span", { text: `✓ ${sues} · ↺ ${revoir.length}` })),
        p, pile,
        el("div", { class: "jeu-actions" },
          el("button", { type: "button", class: "btn mal", text: "↺ À revoir", onclick: () => noter(false) }),
          el("button", { type: "button", class: "btn bien", text: "✓ Je savais", onclick: () => noter(true) })),
        el("p", { class: "aide", text: "Espace : retourner · ← à revoir · → je savais" }));
      cont.addEventListener("keydown", e => {
        if (e.key === "ArrowRight") { e.preventDefault(); noter(true); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); noter(false); }
      });
      zone.replaceChildren(cont);
      if (racine.isConnected && i > 0) carteEl.focus({ preventScroll: true });
    }

    function fin() {
      const pct = Math.round(100 * sues / paquet.length);
      if (fiche && paquet.length === b.cartes.length) noterScore(fiche.id, sues, paquet.length);
      const anneau = el("div", { class: "anneau", role: "img", "aria-label": `${sues} sur ${paquet.length} sues` }, el("span", { text: `${sues}/${paquet.length}` }));
      anneau.style.setProperty("--p", String(pct));
      zone.replaceChildren(el("div", { class: "jeu-carte fin" }, pct >= 75 ? confettis(36) : null, anneau,
        el("p", { class: "question", text: revoir.length ? `${revoir.length} carte(s) à revoir` : "Tout est su, bravo 🎉" }),
        el("div", { class: "jeu-actions" },
          revoir.length ? el("button", { type: "button", class: "btn", text: "Revoir celles-là", onclick: () => demarrer(melanger(revoir)) }) : null,
          el("button", { type: "button", class: "btn secondaire", text: "Tout recommencer", onclick: () => demarrer(melanger(b.cartes)) }))));
    }

    zone.replaceChildren(el("div", { class: "jeu-carte depart" },
      departJeu("🃏", "Retourne chaque carte, puis dis si tu savais.", [
        `${b.cartes.length} carte${b.cartes.length > 1 ? "s" : ""}`,
        `≈ ${Math.max(1, Math.round(b.cartes.length * 0.25))} min`,
        fiche && scoreDe(fiche.id) ? `🏆 Record : ${scoreDe(fiche.id).meilleur} %` : null]),
      el("div", { class: "jeu-actions" },
        el("button", { type: "button", class: "btn", text: "Commencer", onclick: () => demarrer(b.cartes.slice()) }),
        el("button", { type: "button", class: "btn secondaire", text: "Mélanger", onclick: () => demarrer(melanger(b.cartes)) }))));
    return racine;
  }

  // carte mentale : nœuds HTML placés en absolu + liaisons SVG courbes
  const SVGNS = "http://www.w3.org/2000/svg";
  const COULEURS_BRANCHES = [212, 152, 28, 280, 350, 190, 48, 250];

  function rendreCarteMentale(b) {
    const plan = el("div", { class: "mm-plan" });
    const scene = el("div", { class: "mm-scene" }, plan);
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("class", "mm-liens");
    svg.setAttribute("aria-hidden", "true");
    plan.append(svg);
    const noeuds = [];
    const creer = (n, prof, hue, parent) => {
      const d = el("div", { class: `mm-noeud niv${Math.min(prof, 3)}` }, inline(n.texte));
      d.style.setProperty("--prof", String(prof));
      if (hue !== null) d.style.setProperty("--h", String(hue));
      plan.append(d);
      const o = { n, d, prof, hue, parent, enfants: [] };
      noeuds.push(o);
      o.enfants = n.enfants.map((e, k) => creer(e, prof + 1, prof === 0 ? COULEURS_BRANCHES[k % COULEURS_BRANCHES.length] : hue, o));
      return o;
    };
    const racineN = creer(b.racine, 0, null, null);

    const texte = n => el("li", {}, inline(n.texte), n.enfants.length ? el("ul", {}, n.enfants.map(texte)) : null);
    const plein = el("button", { type: "button", class: "btn secondaire petit", text: "⛶ Plein écran" });
    plein.hidden = !scene.requestFullscreen;
    plein.addEventListener("click", () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else scene.requestFullscreen().catch(() => {});
    });
    scene.addEventListener("fullscreenchange", () => {
      plein.textContent = document.fullscreenElement === scene ? "✕ Quitter" : "⛶ Plein écran";
      disposer();
    });
    const nbN = (function compte(n) { return 1 + n.enfants.reduce((t, e) => t + compte(e), 0); })(b.racine);
    const section = el("section", { class: "carte-mentale" },
      el("div", { class: "jeu-entete" }, el("h2", { text: "🧠 " + (b.titre || "Carte mentale") }),
        el("div", { class: "mm-outils" }, el("span", { class: "vide", text: `${nbN} idées` }), plein)),
      scene,
      el("details", { class: "mm-texte" }, el("summary", { text: "Version texte" }), el("ul", {}, texte(b.racine))));

    const GX = 46, GY = 14;
    function disposer() {
      if (!section.isConnected) return;
      for (const o of noeuds) { o.w = o.d.offsetWidth; o.h = o.d.offsetHeight; }
      const hauteur = o => {
        if (!o.enfants.length) return (o.H = o.h);
        const s = o.enfants.reduce((t, e) => t + hauteur(e), 0) + GY * (o.enfants.length - 1);
        return (o.H = Math.max(o.h, s));
      };
      const enf = racineN.enfants;
      enf.forEach(hauteur);
      // répartition gauche / droite équilibrée
      const droite = [], gauche = [];
      let hd = 0, hg = 0;
      const unCote = scene.clientWidth < 640;
      enf.forEach(e => { if (unCote || hd <= hg) { droite.push(e); hd += e.H + GY; } else { gauche.push(e); hg += e.H + GY; } });
      const largeurNiv = {};
      for (const o of noeuds) largeurNiv[o.prof] = Math.max(largeurNiv[o.prof] || 0, o.w);
      const placer = (o, x, yHaut, sens) => {
        o.y = yHaut + o.H / 2 - o.h / 2;
        o.x = sens > 0 ? x : x - o.w;
        o.sens = sens;
        let y = yHaut + (o.H - (o.enfants.reduce((t, e) => t + e.H, 0) + GY * Math.max(0, o.enfants.length - 1))) / 2;
        const xe = sens > 0 ? x + largeurNiv[o.prof] + GX : x - largeurNiv[o.prof] - GX;
        for (const e of o.enfants) { placer(e, xe, y, sens); y += e.H + GY; }
      };
      const totD = droite.reduce((t, e) => t + e.H, 0) + GY * Math.max(0, droite.length - 1);
      const totG = gauche.reduce((t, e) => t + e.H, 0) + GY * Math.max(0, gauche.length - 1);
      const H = Math.max(totD, totG, racineN.h);
      racineN.x = 0; racineN.y = H / 2 - racineN.h / 2;
      let y = (H - totD) / 2;
      for (const e of droite) { placer(e, racineN.w + GX + 10, y, 1); y += e.H + GY; }
      y = (H - totG) / 2;
      for (const e of gauche) { placer(e, -GX - 10, y, -1); y += e.H + GY; }
      const minX = Math.min(...noeuds.map(o => o.x)), maxX = Math.max(...noeuds.map(o => o.x + o.w));
      const pad = 12, W = maxX - minX + 2 * pad, HT = H + 2 * pad;
      for (const o of noeuds) {
        o.x += pad - minX; o.y += pad;
        o.d.style.transform = `translate(${o.x}px, ${o.y}px)`;
      }
      plan.style.width = W + "px"; plan.style.height = HT + "px";
      svg.setAttribute("width", W); svg.setAttribute("height", HT);
      svg.setAttribute("viewBox", `0 0 ${W} ${HT}`);
      svg.replaceChildren(...noeuds.filter(o => o.parent).map(o => {
        const p = o.parent;
        const x1 = o.sens > 0 ? p.x + p.w : p.x, y1 = p.y + p.h / 2;
        const x2 = o.sens > 0 ? o.x : o.x + o.w, y2 = o.y + o.h / 2;
        const mx = (x1 + x2) / 2;
        const path = document.createElementNS(SVGNS, "path");
        path.setAttribute("d", `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`);
        path.setAttribute("class", "mm-lien niv" + Math.min(o.prof, 3));
        path.setAttribute("pathLength", "1");
        path.style.setProperty("--prof", String(o.prof));
        path.style.setProperty("--h", String(o.hue));
        return path;
      }));
      const pleinEcran = document.fullscreenElement === scene;
      const dispo = scene.clientWidth - (pleinEcran ? 48 : 0);
      let echelle = W > dispo ? Math.max(0.6, dispo / W) : 1;
      if (pleinEcran) echelle = Math.min(dispo / W, (scene.clientHeight - 48) / HT, 1.6);
      plan.style.transform = echelle !== 1 ? `scale(${echelle})` : "";
      scene.style.height = pleinEcran ? "" : (HT * echelle) + "px";
      if (!scene.classList.contains("mm-pret")) {
        requestAnimationFrame(() => scene.classList.add("mm-pret"));
        setTimeout(() => scene.classList.add("mm-fini"), 2200); // les redispositions suivantes ne rejouent pas l'animation
      }
      scene.classList.toggle("defile", W * echelle > dispo + 1);
    }
    const observer = new ResizeObserver(() => disposer());
    requestAnimationFrame(() => { disposer(); observer.observe(scene); });
    return section;
  }

  // ---------- fiche
  function rendreBloc(b, fiche) {
    switch (b.type) {
      case "titre": return el(b.niveau === 3 ? "h3" : "h2", {}, inline(b.texte));
      case "paragraphe": return el("div", {}, paragraphes(b.texte));
      case "liste": return el(b.ordonnee ? "ol" : "ul", {}, b.items.map(i => el("li", {}, inline(i))));
      case "definition": return el("div", { class: "definition" }, el("strong", {}, inline(b.terme)), paragraphes(b.texte));
      case "encadre": {
        const noms = { astuce: "Astuce", attention: "Attention", info: "Info", note: "Note", definition: "Définition", resume: "Résumé" };
        return el("aside", { class: "encadre " + b.style }, el("strong", { text: b.titre || noms[b.style] }), paragraphes(b.texte));
      }
      case "tableau": return el("div", { class: "table-wrap" }, el("table", {},
        el("thead", {}, el("tr", {}, b.entetes.map(h => el("th", { scope: "col" }, inline(h))))),
        el("tbody", {}, b.lignes.map(l => el("tr", {}, l.map(c => el("td", {}, inline(c))))))));
      case "code": {
        const btn = el("button", { type: "button", class: "code-copier", text: "Copier" });
        btn.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(b.texte); btn.textContent = "Copié ✓"; } catch (_) { btn.textContent = "Échec"; }
          setTimeout(() => { btn.textContent = "Copier"; }, 1600);
        });
        return el("div", { class: "code-bloc" },
          el("div", { class: "code-tete" }, el("span", { class: "code-points", "aria-hidden": "true" }, el("i"), el("i"), el("i")),
            el("span", { class: "code-lang", text: b.langage || "code" }), btn),
          el("pre", {}, el("code", { "data-lang": b.langage || null, text: b.texte })));
      }
      case "image": return el("figure", {},
        el("img", { src: `api/medias/${encodeURIComponent(fiche.id)}/${encodeURIComponent(b.fichier)}`, alt: b.alt, loading: "lazy" }),
        b.legende ? el("figcaption", { text: b.legende }) : null);
      case "pdf": return rendrePdf(b, fiche);
      case "quiz": return rendreQuiz(b, fiche);
      case "flashcards": return rendreFlashcards(b, fiche);
      case "carte_mentale": return rendreCarteMentale(b);
      default: return null;
    }
  }

  function taille(o) {
    return o >= 1048576 ? (o / 1048576).toFixed(1).replace(".", ",") + " Mo" : Math.max(1, Math.round(o / 1024)) + " Ko";
  }
  function rendrePdf(b, fiche) {
    const url = `api/medias/${encodeURIComponent(fiche.id)}/${encodeURIComponent(b.fichier)}`;
    const zone = el("div", { class: "pdf-zone" });
    const lisible = navigator.pdfViewerEnabled !== false;
    const btnLire = lisible ? el("button", { type: "button", class: "btn petit", "aria-expanded": "false", text: "👁️ Lire ici" }) : null;
    if (btnLire) btnLire.addEventListener("click", () => {
      const ouvert = btnLire.getAttribute("aria-expanded") === "true";
      btnLire.setAttribute("aria-expanded", String(!ouvert));
      btnLire.textContent = ouvert ? "👁️ Lire ici" : "✕ Fermer";
      zone.replaceChildren(...(ouvert ? [] : [el("iframe", { class: "pdf-vue", src: url, title: b.titre, loading: "lazy" })]));
    });
    return el("figure", { class: "pdf" },
      el("div", { class: "pdf-tete" },
        el("span", { class: "pdf-icone", "aria-hidden": "true", text: "📄" }),
        el("div", { class: "pdf-texte" }, el("strong", {}, inline(b.titre)),
          el("small", { class: "vide", text: ["PDF", b.taille ? taille(b.taille) : null].filter(Boolean).join(" · ") }),
          b.legende ? el("figcaption", {}, inline(b.legende)) : null),
        el("div", { class: "pdf-actions" }, btnLire,
          el("a", { class: "btn secondaire petit", href: url, target: "_blank", rel: "noopener", text: "↗ Ouvrir" }),
          el("a", { class: "btn secondaire petit", href: url + "?dl=1", download: b.fichier, text: "⬇️ Télécharger" }))),
      zone);
  }

  function contenuFiche(f) {
    return f.blocs.map((b, i) => {
      let n = rendreBloc(b, f);
      if (!n) return null;
      if (b.hors_cours) {
        n = el("div", { class: "hors-cours" },
          el("span", { class: "etiquette", text: "Hors cours" + (b.source ? " · " + b.source : "") }), n);
      }
      return el("div", { class: "bloc", id: "b" + i }, n);
    });
  }

  async function pageFiche(id, bloc) {
    const f = await api("fiches/" + encodeURIComponent(id));
    titrer(f.titre);
    noterLecture(f.id);
    const liste = await fiches().catch(() => []);
    const contenu = contenuFiche(f);
    const g = f.genre || "fiche";
    const lienM = "#/?m=" + encodeURIComponent(f.matiere);
    const lienBloc = i => "#/fiche/" + encodeURIComponent(f.id) + "?b=" + i;
    // la leçon et ses activités : onglets communs à toute la famille
    const lecon = f.lecon ? liste.find(x => x.id === f.lecon) : f;
    const famille = lecon ? [lecon, ...enfantsDe(lecon, liste)] : [f];
    const ongletsLecon = famille.length > 1 ? el("nav", { class: "onglets-lecon", "aria-label": "Leçon et activités" },
      famille.map((x, k) => {
        const [ic, nom] = k === 0 ? ["📖", "Leçon"] : nomEnfant(x);
        const sc = k ? scoreDe(x.id) : null;
        return el("a", { href: "#/fiche/" + encodeURIComponent(x.id), class: "ol-onglet", "aria-current": x.id === f.id ? "page" : null },
          el("span", { class: "ol-ic", "aria-hidden": "true", text: ic }), el("span", { text: nom }),
          sc ? el("span", { class: "ol-score", text: sc.meilleur + " %" }) : null);
      })) : null;

    // outils : icône + libellé (le libellé se cache sur petit écran)
    const outil = (icone, libelle, attrs) => el(attrs.href ? "a" : "button", Object.assign(attrs.href ? {} : { type: "button" },
      { class: "outil", title: libelle, "aria-label": libelle }, attrs),
      el("span", { class: "outil-ic", "aria-hidden": "true", text: icone }), el("span", { class: "outil-txt", "aria-hidden": "true", text: libelle }));
    const copier = outil("🔗", "Copier le lien", {});
    copier.addEventListener("click", async () => {
      const url = location.href.split("?")[0].split("#")[0] + "#/fiche/" + encodeURIComponent(f.id);
      const txt = copier.querySelector(".outil-txt");
      try { await navigator.clipboard.writeText(url); txt.textContent = "Lien copié ✓"; copier.classList.add("ok"); }
      catch (_) { txt.textContent = url; }
      setTimeout(() => { txt.textContent = "Copier le lien"; copier.classList.remove("ok"); }, 2000);
    });
    const etoile = outil("☆", "Ajouter aux favoris", {});
    const majEtoile = () => {
      const fav = favoris().has(f.id);
      etoile.querySelector(".outil-ic").textContent = fav ? "⭐" : "☆";
      etoile.querySelector(".outil-txt").textContent = fav ? "En favori" : "Favori";
      etoile.setAttribute("aria-label", fav ? "Retirer des favoris" : "Ajouter aux favoris");
      etoile.setAttribute("aria-pressed", String(fav));
      etoile.classList.toggle("actif", fav);
    };
    etoile.addEventListener("click", () => { basculerFavori(f.id); majEtoile(); etoile.classList.remove("pop"); void etoile.offsetWidth; etoile.classList.add("pop"); });
    majEtoile();

    // infos rapides
    const blocJeu = f.blocs.find(b => b.type === "quiz" || b.type === "flashcards");
    const mots = contenu.reduce((t, n) => t + (n ? (n.textContent.match(/\S+/g) || []).length : 0), 0);
    const record = scoreDe(f.id);
    const infos = [
      ["📅", "Mise à jour le " + dateFr(f.maj)],
      f.auteur ? ["✍️", "par " + f.auteur] : null,
      g === "fiche" ? ["⏱️", `${Math.max(1, Math.round(mots / 200))} min de lecture`] : null,
      blocJeu && blocJeu.type === "quiz" ? ["❓", `${blocJeu.questions.length} questions`] : null,
      blocJeu && blocJeu.type === "flashcards" ? ["🃏", `${blocJeu.cartes.length} cartes`] : null,
      record && g !== "fiche" ? ["🏆", `Record : ${record.meilleur} %`] : null,
    ].filter(Boolean);

    // sommaire : seulement pour les fiches avec assez de titres
    const titres = f.blocs.map((b, i) => [b, i]).filter(([b]) => b.type === "titre" && b.niveau !== 3);
    let sommaire = null, liensSom = [];
    // titres déjà numérotés par l'auteur (« 1. … », « 2 - … ») : on garde sa numérotation
    const NUM = /^\s*(\d+)\s*[.)\-–:]\s+/;
    const numAuteur = titres.length > 0 && titres.every(([b]) => NUM.test(b.texte));
    if (g === "fiche" && titres.length >= 3) {
      liensSom = titres.map(([b, i], k) => {
        const m = numAuteur ? b.texte.match(NUM) : null;
        const a = el("a", { href: lienBloc(i), "data-bloc": String(i) }, el("span", { class: "som-num", text: m ? m[1] : String(k + 1) }),
          el("span", {}, inline(m ? b.texte.slice(m[0].length) : b.texte)));
        a.addEventListener("click", ev => {
          const cible = document.getElementById("b" + i);
          if (!cible) return;
          ev.preventDefault();
          history.replaceState(null, "", lienBloc(i));
          cible.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
          cible.classList.remove("cible"); void cible.offsetWidth; cible.classList.add("cible");
        });
        return a;
      });
      sommaire = el("nav", { class: "sommaire", "aria-label": "Sommaire de la fiche" },
        el("details", { open: innerWidth >= 1180 ? true : null },
          el("summary", {}, el("span", { text: "🧭 Sommaire" }), el("small", { class: "vide", text: `${titres.length} parties` })),
          el("ol", {}, liensSom.map(a => el("li", {}, a)))));
    }

    const lecture = el("div", { class: "lecture", "aria-hidden": "true" }, el("span"));
    const entete = colorer(el("header", { class: "fiche-entete" },
      el("div", { class: "fe-icone", "aria-hidden": "true", text: ICONES_GENRE[g] }),
      el("div", { class: "fe-corps" },
        el("nav", { class: "fil", "aria-label": "Fil d'Ariane" }, el("a", { href: "#/", text: "Fiches" }), el("span", { class: "fil-sep", "aria-hidden": "true", text: "›" }),
          el("a", { href: lienM, text: f.matiere }),
          f.prof ? [el("span", { class: "fil-sep", "aria-hidden": "true", text: "›" }), el("a", { href: lienM + "&p=" + encodeURIComponent(f.prof), text: f.prof })] : null,
          f.theme ? [el("span", { class: "fil-sep", "aria-hidden": "true", text: "›" }), el("span", { text: f.theme })] : null,
          f.chapitre && !(f.lecon && lecon) ? [el("span", { class: "fil-sep", "aria-hidden": "true", text: "›" }), el("span", { text: f.chapitre })] : null,
          f.lecon && lecon ? [el("span", { class: "fil-sep", "aria-hidden": "true", text: "›" }), el("a", { href: "#/fiche/" + encodeURIComponent(lecon.id), text: lecon.titre })] : null),
        el("span", { class: "genre-etiquette", text: ICONES_GENRE[g] + " " + NOMS_GENRE[g] }),
        el("h1", { text: f.titre }),
        el("ul", { class: "fe-infos" }, infos.map(([i, t]) => el("li", {}, el("span", { "aria-hidden": "true", text: i }), " " + t))),
        f.tags.length ? el("div", { class: "fe-tags" }, f.tags.slice(0, 6).map(t => el("a", { class: "tag", href: lienM + "&tag=" + encodeURIComponent(t), text: "#" + t }))) : null)), f.matiere);

    const outils = el("div", { class: "outils outils-fiche", role: "toolbar", "aria-label": "Actions sur la fiche" },
      outil("🖨️", "Imprimer / PDF", { onclick: () => window.print() }),
      copier, etoile,
      outil("⚑", "Signaler une erreur", { href: "#/proposer?type=correction&fiche=" + encodeURIComponent(f.id) }),
      moi && moi.role === "admin" ? outil("✎", "Modifier", { href: "#/admin/fiche/" + encodeURIComponent(f.id) }) : null);

    const texte = el("div", { class: "fiche-texte" + (numAuteur ? " num-auteur" : "") }, contenu,
      f.sources.length ? el("section", { class: "sources" }, el("strong", { text: "📚 Sources" }),
        el("ul", {}, f.sources.map(s => el("li", { text: s })))) : null);
    const article = el("article", { class: "fiche genre-" + g + (sommaire ? " avec-sommaire" : "") },
      entete, ongletsLecon, outils,
      sommaire ? el("div", { class: "fiche-grille" }, texte, sommaire) : texte,
      boutonsReactions(f),
      fichesLiees(f, liste),
      sectionCommentaires(f));
    vider(g === "fiche" ? lecture : null, article);

    // barre de lecture + partie en cours dans le sommaire
    if (g === "fiche") {
      const barre = lecture.firstChild;
      let att = false;
      const suivre = () => {
        if (!lecture.isConnected) { removeEventListener("scroll", onScroll); removeEventListener("resize", onScroll); return; }
        const r = article.getBoundingClientRect();
        const total = Math.max(1, r.height - innerHeight * .6);
        barre.style.transform = `scaleX(${Math.min(1, Math.max(0, -r.top / total))})`;
        if (liensSom.length) {
          let actif = liensSom[0];
          for (const a of liensSom) { const c = document.getElementById("b" + a.dataset.bloc); if (c && c.getBoundingClientRect().top < 140) actif = a; }
          liensSom.forEach(a => { a.classList.toggle("actif", a === actif); if (a === actif) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
        }
        att = false;
      };
      const onScroll = () => { if (!att) { att = true; requestAnimationFrame(suivre); } };
      addEventListener("scroll", onScroll, { passive: true });
      addEventListener("resize", onScroll, { passive: true });
      requestAnimationFrame(suivre);
    }
    if (bloc !== null) {
      const cible = document.getElementById("b" + bloc);
      if (cible) {
        cible.scrollIntoView({ block: "start" });
        cible.classList.add("cible");
        return;
      }
    }
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }


  // ---------- stockage local (favoris, scores) : rien n'est envoyé au serveur
  const local = {
    lire(cle, defaut) { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch (_) { return defaut; } },
    ecrire(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch (_) { /* plein ou bloqué */ } },
  };
  const favoris = () => new Set(local.lire("favoris", []));
  function basculerFavori(id) {
    const f = favoris();
    if (f.has(id)) f.delete(id); else f.add(id);
    local.ecrire("favoris", [...f]);
    return f.has(id);
  }
  function noterScore(id, score, total) {
    const s = local.lire("scores", {});
    const pct = Math.round(100 * score / total);
    s[id] = { meilleur: Math.max(pct, (s[id] && s[id].meilleur) || 0), dernier: pct };
    local.ecrire("scores", s);
  }
  const scoreDe = id => (local.lire("scores", {})[id] || null);

  function depuis(ts) {
    const s = Math.floor(Date.now() / 1000) - ts;
    if (s < 60) return "à l'instant";
    if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
    if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
    if (s < 7 * 86400) return `il y a ${Math.floor(s / 86400)} j`;
    return new Date(ts * 1000).toLocaleDateString("fr-FR");
  }

  // ---------- commentaires
  function sectionCommentaires(f) {
    const liste = el("ul", { class: "coms" });
    const msg = el("p", { class: "erreur", role: "alert" });
    const zone = el("textarea", { id: "com", maxlength: "1000", rows: "3", placeholder: "Une question, une remarque, un merci…" });
    const compteur = el("span", { class: "vide", text: "0 / 1000" });
    zone.addEventListener("input", () => { compteur.textContent = `${zone.value.length} / 1000`; });
    const titre = el("h2", { text: "💬 Commentaires" });
    async function charger() {
      const { commentaires } = await api(`fiches/${encodeURIComponent(f.id)}/commentaires`);
      titre.textContent = `💬 Commentaires (${commentaires.length})`;
      liste.replaceChildren(...(commentaires.length ? commentaires.map(k => el("li", { class: "com" + (k.mien ? " mien" : "") },
        el("div", { class: "com-tete" },
          el("span", { class: "avatar", "aria-hidden": "true", text: (k.auteur || "?").trim().charAt(0).toUpperCase() }),
          el("strong", { text: k.auteur }), el("span", { class: "vide", text: " · " + depuis(k.ts) }),
          k.mien || moi.role === "admin" ? el("button", { type: "button", class: "link petit-lien", text: "Supprimer", onclick: async () => {
            if (!confirm("Supprimer ce commentaire ?")) return;
            try { await api(`commentaires/${k.id}/supprimer`, { method: "POST", body: "{}" }); await charger(); } catch (e) { msg.textContent = e.message; }
          } }) : null),
        el("p", { class: "com-texte", text: k.texte }))) : [el("li", { class: "vide", text: "Pas encore de commentaire. Lance-toi !" })]));
    }
    const form = el("form", { class: "com-form" },
      el("label", { for: "com", class: "sr", text: "Ton commentaire" }), zone,
      el("div", { class: "com-actions" }, compteur, el("button", { type: "submit", class: "btn", text: "Publier" })), msg);
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = "";
      try {
        await api(`fiches/${encodeURIComponent(f.id)}/commentaires`, { method: "POST", body: JSON.stringify({ texte: zone.value }) });
        zone.value = ""; compteur.textContent = "0 / 1000";
        await charger();
      } catch (e) { msg.textContent = e.message; }
    });
    charger().catch(e => { msg.textContent = e.message; });
    return el("section", { class: "commentaires" }, titre, liste, form);
  }

  // ---------- demandes
  const NOMS_TYPE = { ajout: "Nouvelle fiche", correction: "Correction", idee: "Idée pour le site" };
  const NOMS_STATUT = { nouvelle: "En attente", acceptee: "Acceptée", faite: "Faite ✓", refusee: "Refusée" };

  async function pageProposer(params) {
    titrer("Proposer");
    const liste = await fiches();
    const matieres = [...new Set(liste.map(f => f.matiere))].sort((a, b) => a.localeCompare(b, "fr"));
    const type = el("select", { id: "dt" }, Object.entries(NOMS_TYPE).map(([k, n]) => el("option", { value: k, text: n })));
    const matiere = el("select", { id: "dm" }, [...matieres, "Autre"].map(m => el("option", { value: m, text: m })));
    const fiche = el("select", { id: "df" }, el("option", { value: "", text: "Choisis la fiche…" }),
      liste.slice().sort((a, b) => (a.matiere + a.titre).localeCompare(b.matiere + b.titre, "fr")).map(f => el("option", { value: f.id, text: `${f.matiere} · ${f.titre}` })));
    const titre = el("input", { id: "dti", maxlength: "150", required: true });
    const texte = el("textarea", { id: "dtx", maxlength: "3000", rows: "6", required: true });
    const msg = el("p", { class: "erreur", role: "alert" });
    const blocFiche = el("div", {}, el("label", { for: "df", text: "Fiche concernée" }), fiche);
    const blocMatiere = el("div", {}, el("label", { for: "dm", text: "Matière" }), matiere);
    const aide = el("p", { class: "vide" });
    const majType = () => {
      blocFiche.hidden = type.value !== "correction";
      blocMatiere.hidden = type.value !== "ajout";
      titre.placeholder = { ajout: "Ex. : fiche sur les suites numériques", correction: "Ex. : erreur dans la définition de ARP", idee: "Ex. : un mode examen chronométré" }[type.value];
      aide.textContent = { ajout: "Dis quel chapitre ou quel cours, et ce que tu voudrais dedans.", correction: "Indique ce qui est faux et, si tu peux, la bonne version.", idee: "Décris ton idée en quelques lignes." }[type.value];
    };
    type.addEventListener("change", majType);
    if (params.get("type") && NOMS_TYPE[params.get("type")]) type.value = params.get("type");
    if (params.get("fiche")) fiche.value = params.get("fiche");
    majType();
    const form = el("form", { class: "form large" }, el("h1", { text: "✚ Proposer" }),
      el("label", { for: "dt", text: "Type de demande" }), type, blocMatiere, blocFiche,
      el("label", { for: "dti", text: "Titre" }), titre,
      el("label", { for: "dtx", text: "Détails" }), aide, texte,
      el("button", { type: "submit", class: "btn", text: "Envoyer la demande" }), msg);
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = "";
      try {
        await api("demandes", { method: "POST", body: JSON.stringify({ type: type.value, matiere: type.value === "ajout" ? matiere.value : (type.value === "idee" ? "Site" : ""), fiche_id: type.value === "correction" ? fiche.value : null, titre: titre.value, texte: texte.value }) });
        location.hash = "#/demandes?envoyee=1";
      } catch (e) { msg.textContent = e.message; }
    });
    vider(form);
  }

  function carteDemande(d, admin) {
    const lienF = d.fiche_id ? el("a", { href: "#/fiche/" + encodeURIComponent(d.fiche_id), text: "Voir la fiche" }) : null;
    const corps = [
      el("div", { class: "dem-tete" },
        el("span", { class: "statut " + d.statut, text: NOMS_STATUT[d.statut] }),
        el("span", { class: "vide", text: `${NOMS_TYPE[d.type]} · ${d.matiere}${admin ? " · par " + d.auteur : ""} · ${depuis(d.ts)}` })),
      el("strong", { text: d.titre }),
      el("p", { class: "com-texte", text: d.texte }), lienF];
    if (!admin && d.reponse) corps.push(el("div", { class: "reponse-admin" }, el("strong", { text: "Réponse de l'équipe" }), el("p", { class: "com-texte", text: d.reponse })));
    if (admin) {
      const statut = el("select", { "aria-label": "Statut" }, Object.entries(NOMS_STATUT).map(([k, n]) => el("option", { value: k, text: n })));
      statut.value = d.statut;
      const rep = el("textarea", { rows: "2", maxlength: "1000", placeholder: "Réponse visible par l'auteur (facultatif)", "aria-label": "Réponse" });
      rep.value = d.reponse;
      const info = el("span", { role: "status" });
      corps.push(el("div", { class: "dem-admin" }, statut, rep,
        el("button", { type: "button", class: "btn petit", text: "Enregistrer", onclick: async () => {
          try { await api(`admin/demandes/${d.id}`, { method: "POST", body: JSON.stringify({ statut: statut.value, reponse: rep.value }) }); info.className = "ok"; info.textContent = "✓"; }
          catch (e) { info.className = "erreur"; info.textContent = e.message; }
        } }), info,
        d.type === "ajout" ? el("a", { class: "btn secondaire petit", href: "#/admin/fiche", text: "Créer la fiche" }) : null,
        d.fiche_id ? el("a", { class: "btn secondaire petit", href: "#/admin/fiche/" + encodeURIComponent(d.fiche_id), text: "Modifier la fiche" }) : null));
    }
    return el("li", { class: "demande" }, corps);
  }

  async function pageDemandes(params) {
    titrer("Mes demandes");
    const { demandes } = await api("demandes");
    vider(el("h1", { text: "Mes demandes" }),
      params.get("envoyee") ? el("p", { class: "ok", text: "Demande envoyée ✓ Tu verras ici quand elle sera traitée." }) : null,
      el("div", { class: "outils" }, el("a", { class: "btn", href: "#/proposer", text: "✚ Nouvelle demande" })),
      demandes.length ? el("ul", { class: "demandes" }, demandes.map(d => carteDemande(d, false))) : el("p", { class: "vide", text: "Aucune demande pour l'instant." }));
  }

  async function adminDemandes(params) {
    const filtre = params.get("statut") || "nouvelle";
    const { demandes } = await api("admin/demandes");
    const nb = s => demandes.filter(d => s === "toutes" || d.statut === s).length;
    const seg = el("nav", { class: "seg", "aria-label": "Statut" },
      [["nouvelle", "En attente"], ["acceptee", "Acceptées"], ["faite", "Faites"], ["refusee", "Refusées"], ["toutes", "Toutes"]].map(([k, n]) =>
        el("a", { href: "#/admin/demandes?statut=" + k, "aria-current": k === filtre ? "page" : null, text: `${n} (${nb(k)})` })));
    const liste = demandes.filter(d => filtre === "toutes" || d.statut === filtre);
    vider(el("h1", { text: "Administration" }), onglets("demandes"), seg,
      liste.length ? el("ul", { class: "demandes" }, liste.map(d => carteDemande(d, true))) : el("p", { class: "vide", text: "Rien ici." }));
  }

  async function adminCommentaires() {
    const { commentaires } = await api("admin/commentaires");
    const titres = new Map((await fiches()).map(f => [f.id, f.titre]));
    vider(el("h1", { text: "Administration" }), onglets("commentaires"),
      el("p", { class: "vide", text: "Les 100 derniers commentaires, toutes fiches confondues." }),
      commentaires.length ? el("ul", { class: "coms" }, commentaires.map(k => el("li", { class: "com" },
        el("div", { class: "com-tete" }, el("strong", { text: k.auteur }), el("span", { class: "vide", text: " · " + depuis(k.ts) + " · " }),
          el("a", { href: "#/fiche/" + encodeURIComponent(k.fiche_id), text: titres.get(k.fiche_id) || k.fiche_id }),
          el("button", { type: "button", class: "link petit-lien", text: "Supprimer", onclick: async () => {
            if (!confirm("Supprimer ce commentaire ?")) return;
            await api(`commentaires/${k.id}/supprimer`, { method: "POST", body: "{}" }); adminCommentaires();
          } })),
        el("p", { class: "com-texte", text: k.texte })))) : el("p", { class: "vide", text: "Aucun commentaire." }));
  }

  // ---------- mode examen
  async function pageExamen(params) {
    titrer("Mode examen");
    const liste = await fiches();
    const matieres = [...new Set(liste.map(f => f.matiere))].sort((a, b) => a.localeCompare(b, "fr"));
    const selM = el("select", { id: "em" }, el("option", { value: "", text: "Toutes les matières" }), matieres.map(m => el("option", { value: m, text: m })));
    selM.value = params.get("m") || "";
    const selN = el("select", { id: "en" }, [10, 20, 30, 40].map(n => el("option", { value: String(n), text: `${n} questions` })));
    selN.value = "20";
    const selT = el("select", { id: "et" }, [["5", "5 minutes"], ["10", "10 minutes"], ["20", "20 minutes"], ["30", "30 minutes"], ["0", "Sans limite"]].map(([v, n]) => el("option", { value: v, text: n })));
    selT.value = "10";
    const msg = el("p", { class: "erreur", role: "alert" });
    const records = local.lire("examens", {});
    const form = el("form", { class: "form large examen-config" },
      el("h1", { text: "🎯 Mode examen" }),
      el("p", { class: "vide", text: "Des QCM tirés au hasard dans toutes les fiches. Pas de correction avant la fin : comme le jour J." }),
      el("label", { for: "em", text: "Matière" }), selM,
      el("label", { for: "en", text: "Nombre de questions" }), selN,
      el("label", { for: "et", text: "Durée" }), selT,
      el("button", { type: "submit", class: "btn", text: "Lancer l'examen" }), msg,
      Object.keys(records).length ? el("div", { class: "records" }, el("strong", { text: "🏆 Tes meilleurs scores" }),
        el("ul", {}, Object.entries(records).map(([m, r]) => el("li", { text: `${m || "Toutes les matières"} : ${r.meilleur} % (dernier : ${r.dernier} %)` })))) : null);
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = "";
      const n = Number(selN.value);
      const r = await api(`examen?matiere=${encodeURIComponent(selM.value)}&n=60`);
      const qs = r.questions.filter(q => bonneReponse(q) !== null).slice(0, n);
      if (!qs.length) { msg.textContent = "Pas encore de QCM pour cette matière."; return; }
      lancerExamen(qs, Number(selT.value), selM.value);
    });
    vider(form);
  }

  function lancerExamen(qs, minutes, matiere) {
    const reponses = new Array(qs.length).fill(null);
    let i = 0, fini = false;
    const fin = minutes ? Date.now() + minutes * 60000 : null;
    const chrono = el("span", { class: "chrono", role: "timer", "aria-live": "off" });
    const zone = el("div", {});
    const nav = el("div", { class: "pastilles-q" });
    let tick = null;
    const majChrono = () => {
      if (!fin) { chrono.textContent = "⏱ sans limite"; return; }
      const r = Math.max(0, Math.round((fin - Date.now()) / 1000));
      chrono.textContent = `⏱ ${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
      chrono.classList.toggle("urgent", r <= 60);
      if (r === 0) terminer();
    };
    const quitter = () => { clearInterval(tick); window.removeEventListener("hashchange", quitter); };
    window.addEventListener("hashchange", quitter);

    function afficher() {
      const q = qs[i];
      nav.replaceChildren(...qs.map((_, k) => el("button", { type: "button", class: "pq" + (k === i ? " actuelle" : "") + (reponses[k] !== null ? " repondue" : ""), "aria-label": `Question ${k + 1}`, text: String(k + 1), onclick: () => { i = k; afficher(); } })));
      zone.replaceChildren(el("div", { class: "jeu-carte" },
        el("div", { class: "jeu-info" }, el("span", { text: `Question ${i + 1} / ${qs.length}` }), el("span", { text: `${reponses.filter(r => r !== null).length} répondue(s)` })),
        el("p", { class: "question" }, inline(q.question)),
        el("div", { class: "choix-liste" }, q.choix.map((c, k) => el("button", { type: "button", class: "choix-btn" + (reponses[i] === k ? " choisi" : ""), "aria-pressed": String(reponses[i] === k), onclick: () => {
          reponses[i] = k;
          if (i < qs.length - 1) i++;
          afficher();
        } }, el("span", { class: "lettre", text: String.fromCharCode(65 + k) }), el("span", {}, inline(c))))),
        el("div", { class: "jeu-actions" },
          el("button", { type: "button", class: "btn secondaire", text: "← Précédente", disabled: i === 0 ? true : null, onclick: () => { i--; afficher(); } }),
          el("button", { type: "button", class: "btn secondaire", text: "Suivante →", disabled: i === qs.length - 1 ? true : null, onclick: () => { i++; afficher(); } }),
          el("button", { type: "button", class: "btn", text: "Terminer l'examen", onclick: () => {
            const restantes = reponses.filter(r => r === null).length;
            if (!restantes || confirm(`Il reste ${restantes} question(s) sans réponse. Terminer quand même ?`)) terminer();
          } }))));
    }

    function terminer() {
      if (fini) return;
      fini = true;
      quitter();
      const bonnes = qs.map((q, k) => reponses[k] === bonneReponse(q));
      const score = bonnes.filter(Boolean).length;
      qs.forEach((q, k) => suivreQuestion(q, bonnes[k], q.fiche_id, q.fiche_titre));
      envoyerStats();
      const pct = Math.round(100 * score / qs.length);
      const rec = local.lire("examens", {});
      rec[matiere] = { meilleur: Math.max(pct, (rec[matiere] && rec[matiere].meilleur) || 0), dernier: pct };
      local.ecrire("examens", rec);
      const anneau = el("div", { class: "anneau", role: "img", "aria-label": `Score ${score} sur ${qs.length}` }, el("span", { text: `${pct}%` }));
      anneau.style.setProperty("--p", String(pct));
      const note20 = Math.round(20 * score / qs.length * 10) / 10;
      vider(el("h1", { text: "🎯 Résultat de l'examen" }),
        el("div", { class: "jeu-carte fin" }, anneau,
          el("p", { class: "question", text: `${score} / ${qs.length} bonnes réponses · ${String(note20).replace(".", ",")} / 20` }),
          el("p", { class: "vide", text: `🏆 Meilleur score ${matiere || "toutes matières"} : ${rec[matiere].meilleur} %` }),
          el("div", { class: "jeu-actions" },
            el("a", { class: "btn", href: "#/examen?m=" + encodeURIComponent(matiere) + "&r=" + Date.now(), text: "Nouvel examen" }),
            el("a", { class: "btn secondaire", href: "#/", text: "Retour aux fiches" }))),
        el("h2", { text: "Correction" }),
        el("ol", { class: "correction" }, qs.map((q, k) => {
          const b = bonneReponse(q);
          return el("li", { class: bonnes[k] ? "juste" : "fausse" },
            el("p", { class: "question" }, bonnes[k] ? "✓ " : "✗ ", inline(q.question)),
            reponses[k] !== null && !bonnes[k] ? el("p", { class: "ta-rep" }, "Ta réponse : ", inline(q.choix[reponses[k]])) : null,
            reponses[k] === null ? el("p", { class: "ta-rep", text: "Pas de réponse" }) : null,
            el("p", { class: "bonne-rep" }, "Bonne réponse : ", inline(q.choix[b])),
            q.reponse && norm(q.reponse) !== norm(q.choix[b]) ? el("p", { class: "vide" }, inline(q.reponse)) : null,
            el("a", { class: "source-q", href: "#/fiche/" + encodeURIComponent(q.fiche_id), text: "↗ " + q.fiche_titre }));
        })));
      window.scrollTo(0, 0);
    }

    vider(el("div", { class: "examen-barre" }, el("strong", { text: "🎯 " + (matiere || "Toutes les matières") }), chrono), nav, zone);
    majChrono();
    tick = setInterval(majChrono, 1000);
    afficher();
  }

  // ---------- révision espacée (boîtes de Leitner, stockées sur l'appareil)
  const INTERVALLES = [0, 1, 2, 4, 8, 16];
  const NOUVELLES_PAR_JOUR = 20;
  const aujourdhui = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const etats = () => local.lire("leitner", {});

  function noterCarte(cle, su) {
    const e = etats();
    const c = e[cle] || { b: 0 };
    c.b = su ? Math.min(5, (c.b || 0) + 1) : 1;
    c.due = aujourdhui() + INTERVALLES[c.b] * 86400000;
    e[cle] = c;
    local.ecrire("leitner", e);
  }

  function cartesDuJour(cartes) {
    const e = etats(), t = aujourdhui();
    const dues = cartes.filter(k => e[k.cle] && e[k.cle].due <= t);
    const nouvellesVues = local.lire("nouvelles-" + t, 0);
    const neuves = cartes.filter(k => !e[k.cle]).slice(0, Math.max(0, NOUVELLES_PAR_JOUR - nouvellesVues));
    return { dues, neuves };
  }

  async function pageRevision(params) {
    titrer("Révision du jour");
    const m = params.get("m") || "";
    const { cartes } = await api("cartes?matiere=" + encodeURIComponent(m));
    const liste = await fiches();
    const matieres = [...new Set(liste.map(f => f.matiere))].sort((a, b) => a.localeCompare(b, "fr"));
    const e = etats();
    const boites = [1, 2, 3, 4, 5].map(b => cartes.filter(k => e[k.cle] && e[k.cle].b === b).length);
    const { dues, neuves } = cartesDuJour(cartes);
    const choixM = el("nav", { class: "tabs", "aria-label": "Matière" },
      [["", "Toutes"], ...matieres.map(x => [x, x])].map(([k, n]) => {
        const a = el("a", { class: k ? "tab" : "tab tout", href: "#/revision" + (k ? "?m=" + encodeURIComponent(k) : ""), "aria-current": k === m ? "page" : null }, k ? el("span", { class: "pastille" }) : null, n);
        return k ? colorer(a, k) : a;
      }));
    const zone = el("div", {});
    vider(el("h1", { text: "🔁 Révision du jour" }),
      el("p", { class: "vide", text: "Les cartes que tu sais reviennent de moins en moins souvent (1, 2, 4, 8 puis 16 jours). Celles que tu rates reviennent dès demain." }),
      choixM,
      el("div", { class: "boites" }, boites.map((n, k) => el("div", { class: "boite" }, el("strong", { text: String(n) }), el("small", { text: `boîte ${k + 1}` }))),
        el("div", { class: "boite neuve" }, el("strong", { text: String(cartes.filter(k => !e[k.cle]).length) }), el("small", { text: "jamais vues" }))),
      zone);
    const session = melanger(dues).concat(melanger(neuves));
    if (!session.length) {
      zone.replaceChildren(el("div", { class: "jeu-carte fin" }, el("p", { class: "question", text: "Rien à réviser aujourd'hui 🎉" }), el("p", { class: "vide", text: "Reviens demain, ou lance un examen en attendant." }),
        el("div", { class: "jeu-actions" }, el("a", { class: "btn", href: "#/examen" + (m ? "?m=" + encodeURIComponent(m) : ""), text: "🎯 Mode examen" }))));
      return;
    }
    let i = 0, sues = 0, ratees = 0;
    const t = aujourdhui();
    function montrer() {
      if (i >= session.length) {
        zone.replaceChildren(el("div", { class: "jeu-carte fin" }, el("p", { class: "question", text: `Session terminée : ${sues} sue(s), ${ratees} à revoir demain 💪` }),
          el("div", { class: "jeu-actions" }, el("a", { class: "btn", href: "#/revision" + (m ? "?m=" + encodeURIComponent(m) : "") + "&r=" + Date.now(), text: "Voir le bilan" }))));
        return;
      }
      const k = session[i];
      const neuve = !etats()[k.cle];
      const carteEl = el("button", { type: "button", class: "flip", "aria-pressed": "false", "aria-label": "Carte : touche pour retourner" },
        el("span", { class: "flip-int" },
          el("span", { class: "face recto" }, el("small", { text: neuve ? "Nouvelle carte" : `Boîte ${etats()[k.cle].b}` }), el("span", { class: "face-texte" }, inline(k.recto))),
          el("span", { class: "face verso" }, el("small", { text: "Réponse" }), el("span", { class: "face-texte" }, inline(k.verso)))));
      carteEl.addEventListener("click", () => carteEl.setAttribute("aria-pressed", String(carteEl.getAttribute("aria-pressed") !== "true")));
      const noter = su => {
        if (neuve) local.ecrire("nouvelles-" + t, local.lire("nouvelles-" + t, 0) + 1);
        noterCarte(k.cle, su);
        noterActivite();
        if (su) sues++; else ratees++;
        i++; montrer();
      };
      const p = el("div", { class: "progression", role: "progressbar", "aria-label": "Progression", "aria-valuemin": "0", "aria-valuemax": String(session.length), "aria-valuenow": String(i) });
      const r = el("span", { class: "rempli" }); r.style.width = (100 * i / session.length) + "%"; p.append(r);
      const cont = el("div", { class: "jeu-carte", tabindex: "-1" },
        el("div", { class: "jeu-info" }, el("span", { text: `Carte ${i + 1} / ${session.length}` }), el("span", { text: `✓ ${sues} · ↺ ${ratees}` })),
        p, carteEl,
        el("div", { class: "jeu-actions" },
          el("button", { type: "button", class: "btn mal", text: "↺ À revoir", onclick: () => noter(false) }),
          el("button", { type: "button", class: "btn bien", text: "✓ Je savais", onclick: () => noter(true) })),
        el("p", { class: "aide" }, "Tirée de ", el("a", { href: "#/fiche/" + encodeURIComponent(k.fiche_id), text: k.fiche_titre })));
      cont.addEventListener("keydown", ev => {
        if (ev.key === "ArrowRight") { ev.preventDefault(); noter(true); }
        else if (ev.key === "ArrowLeft") { ev.preventDefault(); noter(false); }
      });
      zone.replaceChildren(cont);
      if (i > 0) carteEl.focus({ preventScroll: true });
    }
    montrer();
  }

  async function nbCartesDuJour() {
    try {
      const { cartes } = await api("cartes");
      const { dues, neuves } = cartesDuJour(cartes);
      return dues.length + neuves.length;
    } catch (_) { return null; }
  }

  // ---------- activité locale (série, fiches lues, questions ratées)
  const jourISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function noterActivite() {
    const a = new Set(local.lire("activite", []));
    a.add(jourISO());
    local.ecrire("activite", [...a].sort().slice(-400));
  }
  function serie() {
    const a = new Set(local.lire("activite", []));
    let n = 0;
    const d = new Date();
    if (!a.has(jourISO(d))) d.setDate(d.getDate() - 1);
    while (a.has(jourISO(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function noterLecture(id) {
    const l = local.lire("lues", {});
    l[id] = jourISO();
    local.ecrire("lues", l);
    local.ecrire("derniere-fiche", id);
    noterActivite();
  }
  const cleQ = (fid, q) => fid + "|" + q;
  let tamponStats = [];
  function suivreQuestion(q, juste, fid, titre) {
    if (!fid) return;
    const r = local.lire("ratees", {});
    const k = cleQ(fid, q.question);
    if (juste) delete r[k];
    else r[k] = { question: q.question, choix: q.choix, bonne: q.bonne, reponse: q.reponse, fiche_id: fid, fiche_titre: titre || q.fiche_titre || "", ts: Date.now() };
    const cles = Object.keys(r);
    if (cles.length > 300) cles.sort((a, b) => r[a].ts - r[b].ts).slice(0, cles.length - 300).forEach(c => delete r[c]);
    local.ecrire("ratees", r);
    tamponStats.push({ fiche_id: fid, question: q.question, juste });
    noterActivite();
  }
  function envoyerStats() {
    if (!tamponStats.length) return;
    const lot = tamponStats.splice(0, 60);
    api("stats/quiz", { method: "POST", body: JSON.stringify({ reponses: lot }) }).catch(() => {});
  }
  window.addEventListener("pagehide", envoyerStats);

  let cacheReglages = null;
  async function reglages() {
    if (!cacheReglages) { try { cacheReglages = await api("reglages"); } catch (_) { cacheReglages = { annonces: [], controles: [] }; } }
    return cacheReglages;
  }
  function joursAvant(iso) {
    const [a, m, j] = iso.split("-").map(Number);
    return Math.round((new Date(a, m - 1, j) - new Date(new Date().toDateString())) / 86400000);
  }

  // ---------- fiches liées
  function fichesLiees(f, liste) {
    const memeChap = [];
    const fichesM = liste.filter(x => x.matiere === f.matiere && x.prof === f.prof && estLecon(x)).sort(parChapitre);
    const chapitres = [...new Set(fichesM.map(x => x.chapitre))];
    const idx = chapitres.indexOf(f.chapitre);
    const prem = c => fichesM.find(x => x.chapitre === c);
    const prec = idx > 0 ? prem(chapitres[idx - 1]) : null;
    const suiv = idx >= 0 && idx < chapitres.length - 1 ? prem(chapitres[idx + 1]) : null;
    if (!memeChap.length && !prec && !suiv) return null;
    return el("section", { class: "liees" },
      memeChap.length ? [el("h2", { text: "📚 Dans ce chapitre" }),
        el("div", { class: "liees-liste" }, memeChap.sort((a, b) => (a.genre || "").localeCompare(b.genre || "")).map(x =>
          colorer(el("a", { class: "liee", href: "#/fiche/" + encodeURIComponent(x.id) }, el("span", { "aria-hidden": "true", text: ICONES_GENRE[x.genre || "fiche"] }), " ", NOMS_GENRE[x.genre || "fiche"]), x.matiere)))] : null,
      prec || suiv ? el("nav", { class: "chapitres", "aria-label": "Chapitres" },
        prec ? el("a", { class: "chap prec", href: "#/fiche/" + encodeURIComponent(prec.id) }, el("small", { text: "Chapitre précédent" }), el("span", { text: prec.titre })) : el("span"),
        suiv ? el("a", { class: "chap suiv", href: "#/fiche/" + encodeURIComponent(suiv.id) }, el("small", { text: "Chapitre suivant" }), el("span", { text: suiv.titre })) : null) : null);
  }

  // ---------- réactions
  function boutonsReactions(f) {
    const zone = el("div", { class: "reactions", role: "group", "aria-label": "Ton avis sur la fiche" });
    const dessiner = r => {
      zone.replaceChildren(el("span", { class: "vide", text: "Ton avis :" }),
        ...[["utile", "👍 Utile"], ["pas_clair", "🤯 Pas clair"]].map(([t, n]) => el("button", { type: "button", class: "reac" + (r.mes.includes(t) ? " active" : ""), "aria-pressed": String(r.mes.includes(t)), onclick: async () => {
          try { dessiner(await api(`fiches/${encodeURIComponent(f.id)}/reactions`, { method: "POST", body: JSON.stringify({ type: t }) })); } catch (_) { /* rien */ }
        } }, n, el("span", { class: "compte-tab", text: String(r[t]) }))));
    };
    api(`fiches/${encodeURIComponent(f.id)}/reactions`).then(dessiner).catch(() => {});
    return zone;
  }

  // ---------- tableau de bord
  async function pageProgression() {
    titrer("Ma progression");
    const liste = await fiches();
    const { cartes } = await api("cartes");
    const lues = local.lire("lues", {}), scores = local.lire("scores", {}), e = etats();
    const ratees = Object.keys(local.lire("ratees", {})).length;
    const act = new Set(local.lire("activite", []));
    const jours = [];
    for (let k = 83; k >= 0; k--) { const d = new Date(); d.setDate(d.getDate() - k); jours.push(jourISO(d)); }
    const lignes = grouper(liste, "matiere").map(([m, fs]) => {
            const nbLues = fs.filter(f => lues[f.id]).length;
      const sc = fs.map(f => scores[f.id]).filter(Boolean);
      const moy = sc.length ? Math.round(sc.reduce((t, s) => t + s.meilleur, 0) / sc.length) : null;
      const cm = cartes.filter(k => k.matiere === m);
      const maitrisees = cm.filter(k => e[k.cle] && e[k.cle].b >= 3).length;
      const pct = Math.round(100 * (nbLues / Math.max(1, fs.length) * 0.4 + (moy || 0) / 100 * 0.3 + maitrisees / Math.max(1, cm.length) * 0.3));
      const barre = el("div", { class: "progression grande" }, (() => { const r = el("span", { class: "rempli" }); r.style.width = pct + "%"; return r; })());
      return colorer(el("li", { class: "prog-ligne" },
        el("div", { class: "prog-tete" }, el("span", { class: "pastille" }), el("strong", { text: m }), el("span", { class: "prog-pct", text: pct + " %" })),
        barre,
        el("div", { class: "prog-details" },
          el("span", { text: `📖 ${nbLues}/${fs.length} ouvertes` }),
          el("span", { text: moy !== null ? `🏆 ${moy} % aux quiz` : "🏆 pas encore de quiz" }),
          el("span", { text: `🃏 ${maitrisees}/${cm.length} cartes maîtrisées` }))), m);
    });
    const s = serie();
    const r = await reglages();
    const proch = (r.controles || []).map(x => ({ ...x, nom: nomControle(x), j: joursAvant(x.date) })).filter(x => x.j > 0)[0];
    let plan = null;
    if (proch) {
      const aVoir = cartes.filter(k => !e[k.cle] || e[k.cle].b < 3).length;
      const nonLues = liste.filter(f => (f.genre || "fiche") === "fiche" && !lues[f.id]).length;
      const parJour = n => Math.ceil(n / Math.max(1, proch.j - 1));
      plan = el("section", { class: "plan" }, el("h2", { text: `🗓️ Plan pour ${proch.nom} (J-${proch.j})` }),
        el("ul", {},
          el("li", {}, el("strong", { text: `${parJour(aVoir)} carte(s) par jour` }), ` pour maîtriser les ${aVoir} cartes restantes · `, el("a", { href: "#/revision", text: "réviser" })),
          nonLues ? el("li", {}, el("strong", { text: `${parJour(nonLues)} fiche(s) par jour` }), ` pour lire les ${nonLues} pas encore ouvertes`) : null,
          ratees ? el("li", {}, el("strong", { text: `${ratees} question(s) ratée(s)` }), " à reprendre · ", el("a", { href: "#/points-faibles", text: "points faibles" })) : null,
          el("li", { class: "vide", text: "La veille : un examen blanc, puis repos 😴" })));
    }
    vider(el("h1", { text: "📊 Ma progression" }),
      el("div", { class: "kpis" },
        el("div", { class: "kpi" }, el("strong", { text: (s ? "🔥 " : "") + s }), el("small", { text: s > 1 ? "jours d'affilée" : "jour d'affilée" })),
        el("div", { class: "kpi" }, el("strong", { text: String(Object.keys(lues).length) }), el("small", { text: "fiches ouvertes" })),
        el("div", { class: "kpi" }, el("strong", { text: String(Object.values(e).filter(c => c.b >= 3).length) }), el("small", { text: "cartes maîtrisées" })),
        el("a", { class: "kpi lien", href: "#/points-faibles" }, el("strong", { text: String(ratees) }), el("small", { text: "questions à retravailler" }))),
      plan,
      el("h2", { text: "Activité (12 semaines)" }),
      el("div", { class: "calendrier", role: "img", "aria-label": `${act.size} jours d'activité` }, jours.map(j => el("span", { class: "jour" + (act.has(j) ? " actif" : ""), title: j }))),
      el("h2", { text: "Par matière" }),
      el("ul", { class: "prog" }, lignes),
      el("p", { class: "vide", text: "Ces données restent sur cet appareil." }));
  }

  // ---------- points faibles
  async function pagePointsFaibles() {
    titrer("Points faibles");
    const r = Object.values(local.lire("ratees", {}));
    if (!r.length) {
      vider(el("h1", { text: "🩹 Points faibles" }), el("div", { class: "jeu-carte fin" }, el("p", { class: "question", text: "Aucune question ratée en mémoire 🎉" }),
        el("p", { class: "vide", text: "Les questions que tu rates dans les quiz, l'examen et le défi arrivent ici. Quand tu les réussis, elles disparaissent." }),
        el("div", { class: "jeu-actions" }, el("a", { class: "btn", href: "#/examen", text: "🎯 Faire un examen" }))));
      return;
    }
    const parFiche = grouper(r, "fiche_titre");
    vider(el("h1", { text: "🩹 Points faibles" }),
      el("p", { class: "vide", text: `${r.length} question(s) ratée(s). Réussis-les pour les faire disparaître.` }),
      rendreQuiz({ questions: melanger(r).slice(0, 30) }, null),
      el("details", { class: "filtre-tags" }, el("summary", { text: "Voir par fiche" }),
        el("ul", {}, parFiche.map(([t, qs]) => el("li", {}, el("a", { href: "#/fiche/" + encodeURIComponent(qs[0].fiche_id), text: t || qs[0].fiche_id }), ` : ${qs.length}`)))));
  }

  // ---------- défi de la semaine
  async function pageDefi() {
    titrer("Défi de la semaine");
    const d = await api("defi");
    const classement = el("section", { class: "classement" }, el("h2", { text: "🏅 Classement" }),
      d.classement.length ? el("ol", {}, d.classement.map((c, k) => el("li", { class: c.moi ? "moi" : "" },
        el("span", { class: "rang", text: ["🥇", "🥈", "🥉"][k] || String(k + 1) }), el("span", { class: "nom", text: c.nom + (c.moi ? " (toi)" : "") }),
        el("span", { class: "sc", text: `${c.score}/${c.total}` }), el("span", { class: "vide", text: `${Math.floor(c.duree / 60)}:${String(c.duree % 60).padStart(2, "0")}` })))) : el("p", { class: "vide", text: "Personne n'a encore joué cette semaine." }),
      moi.classement ? null : el("p", { class: "vide" }, "Tu apparais comme « Anonyme ». ", el("a", { href: "#/compte", text: "Choisir un pseudo" })));
    const entete = el("div", { class: "hero defi-hero" }, el("h1", { text: "🏆 Défi de la semaine" }),
      el("p", { text: `Semaine ${d.semaine.split("-S")[1]} · 10 questions, les mêmes pour tout le monde · une seule tentative.` }));
    if (d.deja) {
      const r = d.resultat;
      if (local.lire("defi-note", "") !== d.semaine) {
        d.correction.forEach(q => suivreQuestion(q, q.ta_reponse === q.bonne, q.fiche_id, q.fiche_titre));
        local.ecrire("defi-note", d.semaine);
      }
      vider(entete, el("div", { class: "jeu-carte fin" }, el("p", { class: "question", text: `Ton score : ${r.score}/${r.total} en ${Math.floor(r.duree / 60)} min ${r.duree % 60} s` }), el("p", { class: "vide", text: "Nouveau défi lundi !" })),
        classement,
        el("details", { class: "filtre-tags" }, el("summary", { text: "Voir la correction" }),
          el("ol", { class: "correction" }, d.correction.map(q => {
            const ok = q.ta_reponse === q.bonne;
            return el("li", { class: ok ? "juste" : "fausse" }, el("p", { class: "question" }, ok ? "✓ " : "✗ ", inline(q.question)),
              !ok && q.ta_reponse !== null ? el("p", { class: "ta-rep" }, "Ta réponse : ", inline(q.choix[q.ta_reponse])) : null,
              el("p", { class: "bonne-rep" }, "Bonne réponse : ", inline(q.choix[q.bonne])),
              el("a", { class: "source-q", href: "#/fiche/" + encodeURIComponent(q.fiche_id), text: "↗ " + q.fiche_titre }));
          }))));
      return;
    }
    const zone = el("div", {});
    vider(entete, zone, classement);
    zone.replaceChildren(el("div", { class: "jeu-carte depart" }, el("p", { class: "question", text: "Prêt ? Le chrono démarre au clic, et c'est le départage en cas d'égalité." }),
      el("div", { class: "jeu-actions" }, el("button", { type: "button", class: "btn", text: "Lancer le défi", onclick: jouer }))));
    function jouer() {
      const reps = new Array(d.questions.length).fill(null);
      const debut = Date.now();
      let i = 0;
      const montrer = () => {
        const q = d.questions[i];
        const p = el("div", { class: "progression" }); const r = el("span", { class: "rempli" }); r.style.width = (100 * i / d.questions.length) + "%"; p.append(r);
        zone.replaceChildren(el("div", { class: "jeu-carte" },
          el("div", { class: "jeu-info" }, el("span", { text: `Question ${i + 1} / ${d.questions.length}` }), el("span", { text: q.matiere })), p,
          el("p", { class: "question" }, inline(q.question)),
          el("div", { class: "choix-liste" }, q.choix.map((c, k) => el("button", { type: "button", class: "choix-btn", onclick: async () => {
            reps[i] = k; i++;
            if (i < d.questions.length) return montrer();
            zone.replaceChildren(el("p", { class: "vide", text: "Envoi…" }));
            try { await api("defi", { method: "POST", body: JSON.stringify({ reponses: reps, duree: Math.round((Date.now() - debut) / 1000) }) }); noterActivite(); pageDefi(); }
            catch (e) { zone.replaceChildren(el("p", { class: "erreur", text: e.message })); }
          } }, el("span", { class: "lettre", text: String.fromCharCode(65 + k) }), el("span", {}, inline(c)))))));
      };
      montrer();
    }
  }

  // ---------- admin : stats et réglages
  async function adminStats() {
    const s = await api("admin/stats");
    const parJ = Object.fromEntries(s.par_jour.map(j => [j.jour, j.n]));
    s.par_jour = [];
    for (let k = 29; k >= 0; k--) { const d = new Date(); d.setDate(d.getDate() - k); const j = jourISO(d); s.par_jour.push({ jour: j, n: parJ[j] || 0 }); }
    const maxJ = Math.max(1, ...s.par_jour.map(j => j.n));
    const tableau = (entetes, lignes) => el("div", { class: "table-wrap" }, el("table", {},
      el("thead", {}, el("tr", {}, entetes.map(h => el("th", { scope: "col", text: h })))),
      el("tbody", {}, lignes.length ? lignes : [el("tr", {}, el("td", { colspan: String(entetes.length), class: "vide", text: "Pas encore de données." }))])));
    const lienF = x => el("a", { href: "#/fiche/" + encodeURIComponent(x.fiche_id), text: x.titre });
    vider(el("h1", { text: "Administration" }), onglets("stats"),
      el("div", { class: "kpis" },
        el("div", { class: "kpi" }, el("strong", { text: String(s.actifs_7j) }), el("small", { text: "comptes actifs (7 j)" })),
        el("div", { class: "kpi" }, el("strong", { text: String(s.par_jour.reduce((t, j) => t + j.n, 0)) }), el("small", { text: "fiches ouvertes (30 j)" }))),
      el("h2", { text: "Ouvertures par jour (30 j)" }),
      el("div", { class: "histo", role: "img", "aria-label": "Ouvertures de fiches par jour" }, s.par_jour.map(j => {
        const b = el("span", { class: "barre-h", title: `${j.jour} : ${j.n}` }); b.style.height = (j.n ? Math.max(4, 100 * j.n / maxJ) : 1) + "%"; return b;
      })),
      el("h2", { text: "Fiches les plus ouvertes" }),
      tableau(["Fiche", "Ouvertures"], s.vues.map(x => el("tr", {}, el("td", {}, lienF(x)), el("td", { text: String(x.n) })))),
      el("h2", { text: "Questions les plus ratées" }),
      tableau(["Question", "Fiche", "Ratée"], s.ratees.map(x => el("tr", {}, el("td", { text: x.question }), el("td", {}, lienF(x)), el("td", { text: `${Math.round(x.taux)} % (${x.ko}/${x.ok + x.ko})` })))),
      el("h2", { text: "Avis sur les fiches" }),
      tableau(["Fiche", "👍", "🤯"], s.reactions.map(x => el("tr", {}, el("td", {}, lienF(x)), el("td", { text: String(x.utile) }), el("td", { text: String(x.pas_clair) })))),
      el("p", { class: "vide", text: "Statistiques anonymes et agrégées : aucune donnée ne dit qui a ouvert quoi." }));
  }

  // ---------- markdown simple (annonces, contrôles) : construit le DOM, jamais d'HTML
  function inlineMd(texte) {
    const frag = document.createDocumentFragment();
    const re = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
    let last = 0, m;
    while ((m = re.exec(texte))) {
      if (m.index > last) frag.append(inline(texte.slice(last, m.index)));
      const url = m[2];
      if (/^https?:\/\//i.test(url)) frag.append(el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, inline(m[1])));
      else if (url.startsWith("#/")) frag.append(el("a", { href: url }, inline(m[1])));
      else frag.append(inline(m[1]));
      last = m.index + m[0].length;
    }
    if (last < texte.length) frag.append(inline(texte.slice(last)));
    return frag;
  }
  function avecRetours(t) {
    return t.split("\n").flatMap((l, k) => k ? [el("br"), inlineMd(l)] : [inlineMd(l)]);
  }
  function markdown(texte) {
    const lignes = String(texte || "").replace(/\r/g, "").split("\n");
    const out = [];
    let para = [], liste = null, citation = [];
    const fermer = () => {
      if (para.length) { out.push(el("p", {}, avecRetours(para.join("\n")))); para = []; }
      if (liste) { out.push(liste); liste = null; }
      if (citation.length) { out.push(el("blockquote", {}, markdown(citation.join("\n")))); citation = []; }
    };
    for (const l of lignes) {
      let m;
      if (!l.trim()) { fermer(); continue; }
      if ((m = /^\s*>\s?(.*)$/.exec(l))) { if (para.length || liste) { const c = citation; citation = []; fermer(); citation = c; } citation.push(m[1]); continue; }
      if (citation.length) fermer();
      if ((m = /^(#{1,3})\s+(.+)$/.exec(l))) { fermer(); out.push(el("h" + (m[1].length + 2), { class: "md-titre" }, inlineMd(m[2]))); continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { fermer(); out.push(el("hr")); continue; }
      if ((m = /^\s*[-*•]\s+(.+)$/.exec(l)) || (m = /^\s*\d+[.)]\s+(.+)$/.exec(l))) {
        const ord = /^\s*\d/.test(l);
        if (para.length) { const p = para; para = []; out.push(el("p", {}, avecRetours(p.join("\n")))); }
        if (liste && (liste.tagName === "OL") !== ord) { out.push(liste); liste = null; }
        if (!liste) liste = el(ord ? "ol" : "ul");
        liste.append(el("li", {}, inlineMd(m[1])));
        continue;
      }
      if (liste) { out.push(liste); liste = null; }
      para.push(l);
    }
    fermer();
    return el("div", { class: "md" }, out);
  }

  // ---------- annonces et contrôles (lecture)
  const NOMS_NIVEAU = { info: "ℹ️ Info", attention: "⚠️ Important", astuce: "🎉 Bonne nouvelle", note: "📝 Note" };
  function bandeauxAnnonces(r) {
    const masquees = new Set(local.lire("annonces-masquees", []));
    const visibles = (r.annonces || []).filter(a => !masquees.has(a.id + a.date + a.texte.length));
    if (!visibles.length) return null;
    return el("div", { class: "annonces" }, visibles.map(a => {
      const b = el("aside", { class: "encadre annonce " + a.niveau + (a.epingle ? " epinglee" : ""), role: "note" },
        el("div", { class: "annonce-tete" }, el("strong", {}, a.epingle ? "📌 " : "📣 ", a.titre || NOMS_NIVEAU[a.niveau].replace(/^\S+\s/, "")),
          el("span", { class: "vide", text: dateFr(a.date) })),
        markdown(a.texte),
        el("button", { type: "button", class: "link fermer", "aria-label": "Masquer cette annonce", text: "✕", onclick: () => {
          const m = local.lire("annonces-masquees", []); m.push(a.id + a.date + a.texte.length); local.ecrire("annonces-masquees", m.slice(-100)); b.remove();
        } }));
      return b;
    }));
  }

  const nomControle = k => k.libelle || `Contrôle de ${k.matiere}`;
  function quand(k) {
    const j = joursAvant(k.date);
    return j === 0 ? "Aujourd'hui" : j === 1 ? "Demain" : j > 1 ? `J-${j}` : j === -1 ? "Hier" : `il y a ${-j} j`;
  }
  function dateLongue(k) {
    const [a, m, j] = k.date.split("-").map(Number);
    const d = new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    return d + (k.heure ? " à " + k.heure.replace(":", "h") : "");
  }
  function carteControle(k) {
    const j = joursAvant(k.date);
    const nbF = (k.fiches || []).length;
    const resume = sansMd(k.description || "").replace(/\s+/g, " ").trim();
    // recto : quand et quoi ; verso (au survol) : ce qui tombe et les fiches à réviser
    return colorer(el("a", { class: "ctrl retourne" + (j <= 7 ? " proche" : "") + (j < 0 ? " passe" : ""), href: "#/controle/" + k.id },
      el("span", { class: "ret-in" },
        el("span", { class: "cote c-recto" },
          el("span", { class: "ctrl-emoji", "aria-hidden": "true", text: k.emoji || "📝" }),
          el("span", { class: "ctrl-texte" },
            el("strong", { class: "ctrl-quand", text: quand(k) }),
            el("span", { class: "ctrl-nom", text: nomControle(k) }),
            el("small", { text: [k.libelle ? k.matiere : "", dateLongue(k)].filter(Boolean).join(" · ") }))),
        el("span", { class: "cote c-verso", "aria-hidden": "true" },
          el("span", { class: "verso-lignes" },
            el("span", { class: "ctrl-resume", text: resume ? (resume.length > 90 ? resume.slice(0, 88) + "…" : resume) : "Pas de consigne pour l'instant" }),
            el("span", { text: nbF ? `📚 ${nbF} fiche${nbF > 1 ? "s" : ""} à réviser` : "Aucune fiche jointe" })),
          el("span", { class: "verso-action", text: "Préparer →" })))), k.matiere);
  }
  function prochainsControles(r) {
    const a = (r.controles || []).filter(k => joursAvant(k.date) >= 0);
    if (!a.length) return null;
    return el("section", { class: "ctrls-zone" },
      el("div", { class: "ctrls-tete" }, el("h2", { text: "📅 Prochains contrôles" }), el("a", { class: "voir-tout", href: "#/controles", text: "Tout voir →" })),
      el("div", { class: "ctrls" }, a.slice(0, 6).map(carteControle)));
  }

  // ---------- Pronote : emploi du temps et devoirs (module facultatif, voir pronote/README.md)
  let cachePronote = null;
  async function pronote(forcer) {
    if (forcer || !cachePronote || Date.now() - cachePronote.t > 5 * 60000) {
      try { cachePronote = { t: Date.now(), d: await api("pronote") }; } catch (_) { cachePronote = { t: Date.now(), d: { actif: false } }; }
    }
    return cachePronote.d.actif ? cachePronote.d : null;
  }
  const deux = n => String(n).padStart(2, "0");
  const heure = iso => iso.slice(11, 16).replace(":", "h");
  function nomJour(iso, court) {
    const [a, m, j] = iso.split("-").map(Number);
    const d = new Date(a, m - 1, j), auj = new Date();
    const ecart = Math.round((d - new Date(auj.getFullYear(), auj.getMonth(), auj.getDate())) / 86400000);
    if (ecart === 0) return "Aujourd'hui";
    if (ecart === 1) return "Demain";
    const t = d.toLocaleDateString("fr-FR", court ? { weekday: "long" } : { weekday: "long", day: "numeric", month: "long" });
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  const couleurOk = c => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);
  // un cours ou devoir sans groupe est pour toute la classe ; sinon, seulement pour les groupes cochés dans « Mon compte »
  const pourMoi = (p, x) => !(p.mes_groupes || []).length || !(x.groupes || []).length || x.groupes.some(g => p.mes_groupes.includes(g));
  function filtrer(p, tous) {
    return tous ? p : { ...p, edt: p.edt.filter(c => pourMoi(p, c)), devoirs: p.devoirs.filter(d => pourMoi(p, d)) };
  }
  function aideGroupes(p) {
    if (!(p.groupes || []).length) return null;
    return (p.mes_groupes || []).length
      ? el("p", { class: "vide pn-maj" }, "Groupes : " + p.mes_groupes.join(", ") + " · ", el("a", { href: "#/compte", text: "changer" }))
      : el("p", { class: "vide pn-maj" }, `Tu vois tous les groupes (${p.groupes.join(", ")}). `, el("a", { href: "#/compte", text: "Choisis les tiens dans Mon compte" }), ".");
  }
  function ligneCours(c) {
    const badges = [c.annule ? ["annule", c.statut || "Annulé"] : c.statut ? ["modif", c.statut] : null,
      c.controle ? ["controle", "Contrôle"] : null, c.sortie ? ["modif", "Sortie"] : null].filter(Boolean);
    return el("li", { class: "cours" + (c.annule ? " annule" : ""), style: couleurOk(c.couleur) ? "--cc:" + c.couleur : null },
      el("span", { class: "cours-h", text: `${heure(c.debut)} – ${heure(c.fin)}` }),
      el("span", { class: "cours-m" }, el("strong", { text: c.matiere }),
        el("small", { text: [c.salle, c.prof, (c.groupes || []).join(", ")].filter(Boolean).join(" · ") })),
      badges.length ? el("span", { class: "cours-b" }, badges.map(([k, t]) => el("span", { class: "pbadge " + k, text: t }))) : null);
  }
  function carteDevoir(d, avecDate) {
    return el("li", { class: "devoir", style: couleurOk(d.couleur) ? "--cc:" + d.couleur : null },
      el("div", { class: "devoir-t" }, el("strong", { text: d.matiere || "Devoir" }), avecDate ? el("span", { class: "vide", text: " · pour " + nomJour(d.date).toLowerCase() }) : null,
        (d.groupes || []).length ? el("span", { class: "pbadge modif", text: d.groupes.join(", ") }) : null),
      el("p", { class: "devoir-x", text: d.texte }));
  }
  function infoMaj(p) {
    return el("p", { class: "vide pn-maj" }, p.demo ? "Données de démonstration · " : "",
      p.maj ? "Pronote, mis à jour " + nomJour(p.maj.slice(0, 10)).toLowerCase() + " à " + heure(p.maj) : "Pas encore synchronisé",
      p.erreurs ? el("span", { class: "erreur", text: ` · synchro en échec (${heure(p.erreur_le || "T00:00")}) : ` + Object.entries(p.erreurs).map(([k, v]) => (k === "*" ? "" : k + " : ") + v).join(" ; ") }) : null);
  }
  function blocAujourdhui(brut, perso) {
    const p = filtrer(brut, false);
    const maintenant = new Date(), auj = jourISO(maintenant), hm = `${deux(maintenant.getHours())}:${deux(maintenant.getMinutes())}`;
    const parJour = {};
    p.edt.forEach(c => (parJour[c.debut.slice(0, 10)] ||= []).push(c));
    const jours = Object.keys(parJour).sort().filter(j => j > auj || (j === auj && parJour[j].some(c => c.fin.slice(11) > hm)));
    const jour = jours[0];
    const aFaire = p.devoirs.filter(d => d.date > auj).slice(0, 4);
    if (!jour && !aFaire.length) return null;
    return el("section", { class: "pn-zone" },
      el("div", { class: "ctrls-tete" }, el("h2", { text: "🗓️ " + (jour ? nomJour(jour) : "Agenda") }), el("a", { class: "voir-tout", href: perso ? "#/pronote" : "#/agenda", text: perso ? "Mon Pronote →" : "Agenda complet →" })),
      el("div", { class: "pn-grille" },
        el("div", { class: "pn-devoirs" }, el("h3", { text: "🕐 Cours" }),
          jour ? el("ul", { class: "pn-cours" }, parJour[jour].map(ligneCours)) : el("p", { class: "vide", text: "Pas de cours prévu." })),
        el("div", { class: "pn-devoirs" }, el("h3", { text: "📚 À faire" }),
          aFaire.length ? el("ul", {}, aFaire.map(d => carteDevoir(d, true))) : el("p", { class: "vide", text: "Rien de noté pour les prochains jours 🎉" }))),
      p.erreurs ? infoMaj(p) : null, (p.groupes || []).length && !(p.mes_groupes || []).length ? aideGroupes(p) : null);
  }

  async function pageAgenda(params) {
    titrer("Agenda");
    const brut = await pronote(true);
    if (!brut) {
      vider(el("h1", { text: "🗓️ Agenda" }), el("p", { class: "vide", text: "L'agenda Pronote n'est pas branché sur ce site." }),
        moi.role === "admin" ? el("p", {}, "Pour l'activer, suis ", el("code", { text: "pronote/README.md" }), " dans le dépôt de Boodle.") : null);
      return;
    }
    const tous = params.get("tous") === "1";
    const p = filtrer(brut, tous);
    const auj = jourISO(new Date());
    const jours = {};
    p.edt.forEach(c => { const j = c.debut.slice(0, 10); if (j >= auj) (jours[j] ||= { cours: [], devoirs: [] }).cours.push(c); });
    p.devoirs.forEach(d => { if (d.date >= auj) (jours[d.date] ||= { cours: [], devoirs: [] }).devoirs.push(d); });
    const cles = Object.keys(jours).sort();
    const bascule = (p.groupes || []).length && (p.mes_groupes || []).length
      ? el("a", { class: "lien-vue", href: tous ? "#/agenda" : "#/agenda?tous=1", text: tous ? "Seulement mes groupes" : "Voir tous les groupes" }) : null;
    vider(el("h1", { text: "🗓️ Agenda" }), infoMaj(p), aideGroupes(p), bascule,
      cles.length ? cles.map(j => el("section", { class: "pn-jour" + (j === auj ? " auj" : "") },
        el("h2", { text: nomJour(j) }),
        el("div", { class: "pn-grille" },
          jours[j].cours.length ? el("ul", { class: "pn-cours" }, jours[j].cours.map(ligneCours)) : el("p", { class: "vide", text: "Pas de cours." }),
          jours[j].devoirs.length ? el("div", { class: "pn-devoirs" }, el("h3", { text: "📚 À rendre ce jour" }), el("ul", {}, jours[j].devoirs.map(d => carteDevoir(d, false)))) : el("div")))) :
        el("p", { class: "vide", text: "Rien à venir pour l'instant." }));
    window.scrollTo(0, 0);
  }

  // ---------- Pronote personnel : chacun connecte son compte (EDT, devoirs, notes)
  let cachePerso = null;
  async function pronotePerso(forcer) {
    if (forcer || !cachePerso || Date.now() - cachePerso.t > 5 * 60000) {
      cachePerso = { t: Date.now(), d: await api("moi/pronote/donnees" + (forcer ? "?forcer=1" : "")) };
    }
    return cachePerso.d;
  }

  function formDeverrouiller(apres) {
    const pw = el("input", { id: "pk", type: "password", autocomplete: "current-password", required: true });
    const msg = el("p", { class: "erreur", role: "alert" });
    const f = el("form", { class: "form" }, el("h2", { text: "🔒 Déverrouiller mon Pronote" }),
      el("p", { class: "vide", text: "Ton jeton Pronote est chiffré avec ton mot de passe Boodle. Retape-le pour le déverrouiller sur cet appareil." }),
      el("label", { for: "pk", text: "Mot de passe Boodle" }), pw, el("button", { class: "btn", type: "submit", text: "Déverrouiller" }), msg);
    f.addEventListener("submit", async ev => {
      ev.preventDefault();
      try { await api("moi/pronote/deverrouiller", { method: "POST", body: JSON.stringify({ boodle: pw.value }) }); apres(); }
      catch (e) { msg.textContent = e.message; pw.value = ""; }
    });
    return f;
  }

  async function sectionPronoteCompte() {
    const etat = await api("moi/pronote");
    if (!etat.dispo) return null;
    const zone = el("div");
    const recharger = async () => { moi = await api("moi"); cachePerso = null; zone.replaceWith(await sectionPronoteCompte() || ""); };
    if (etat.connecte && etat.verrouille) {
      zone.append(formDeverrouiller(recharger));
      return zone;
    }
    if (etat.connecte) {
      const msg = el("p", { role: "status" });
      zone.append(el("div", { class: "form" }, el("h2", { text: "🎓 Mon Pronote" }),
        el("p", {}, "Connecté en tant que ", el("strong", { text: etat.nom || "?" }), " ✓"),
        el("p", {}, el("a", { class: "btn", href: "#/pronote", text: "Voir mon Pronote" })),
        el("button", { type: "button", class: "btn danger", text: "Déconnecter mon Pronote", onclick: async () => {
          if (!confirm("Déconnecter ton Pronote ? Le jeton chiffré est supprimé de Boodle.")) return;
          try { await api("moi/pronote/deconnecter", { method: "POST", body: "{}" }); await recharger(); } catch (e) { msg.textContent = e.message; }
        } }), msg));
      return zone;
    }
    const url = el("input", { id: "pu", type: "url", required: true, placeholder: "https://0750000a.index-education.net/pronote/eleve.html", autocomplete: "off" });
    const ent = el("select", { id: "pe" }, el("option", { value: "", text: "Aucun : je me connecte directement sur Pronote" }));
    api("moi/pronote/ent").then(r => r.ent.forEach(n => ent.append(el("option", { value: n, text: n.replace(/_/g, " ") })))).catch(() => {});
    const u = el("input", { id: "pi", required: true, autocomplete: "off", autocapitalize: "none" });
    const pw = el("input", { id: "pp", type: "password", required: true, autocomplete: "off" });
    const bpw = el("input", { id: "pb", type: "password", required: true, autocomplete: "current-password" });
    const msg = el("p", { class: "erreur", role: "alert" });
    const bouton = el("button", { class: "btn", type: "submit", text: "Connecter mon Pronote" });
    const f = el("form", { class: "form" }, el("h2", { text: "🎓 Connecter mon Pronote" }),
      el("p", { text: "Retrouve ton emploi du temps, tes devoirs et tes notes directement dans Boodle." }),
      el("div", { class: "encadre info" }, el("strong", { text: "🔐 Ce qui est gardé" }),
        el("p", { text: "Ton mot de passe Pronote sert une seule fois et n'est jamais enregistré. Boodle garde un jeton d'appli mobile, chiffré avec ton mot de passe Boodle : même l'admin du site ne peut pas le lire. Tes notes ne sont jamais enregistrées et ne sont visibles que par toi." })),
      el("label", { for: "pu", text: "Adresse de ton Pronote (celle qui finit par eleve.html)" }), url,
      el("label", { for: "pe", text: "ENT" }), ent,
      el("label", { for: "pi", text: "Identifiant Pronote (ou ENT)" }), u,
      el("label", { for: "pp", text: "Mot de passe Pronote (ou ENT)" }), pw,
      el("label", { for: "pb", text: "Ton mot de passe Boodle (pour chiffrer le jeton)" }), bpw,
      bouton, msg);
    f.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = ""; bouton.disabled = true; bouton.textContent = "Connexion à Pronote…";
      try {
        await api("moi/pronote/connecter", { method: "POST", body: JSON.stringify({ url: url.value.trim(), ent: ent.value, username: u.value, password: pw.value, boodle: bpw.value }) });
        pw.value = ""; bpw.value = "";
        await recharger();
      } catch (e) { msg.textContent = e.message; bouton.disabled = false; bouton.textContent = "Connecter mon Pronote"; pw.value = ""; }
    });
    zone.append(f);
    return zone;
  }

  const virgule = x => parseFloat(String(x || "").replace(",", "."));
  function couleurNote(v, sur) {
    const n = virgule(v) / (virgule(sur) || 20) * 20;
    return isNaN(n) ? "" : n >= 14 ? " n-bien" : n >= 10 ? " n-moyen" : " n-faible";
  }

  async function pageMonPronote(params) {
    titrer("Mon Pronote");
    const onglet = params.get("o") || "edt";
    const tete = el("div", { class: "pn-tete" }, el("h1", { text: "🎓 Mon Pronote" }));
    vider(tete, el("p", { class: "vide", text: "Connexion à Pronote…" }));
    let d;
    try { d = await pronotePerso(params.get("forcer") === "1"); }
    catch (e) {
      if (e.message === "verrouille") return vider(tete, formDeverrouiller(() => rendre()));
      if (e.message === "Pronote non connecté") return vider(tete, el("p", {}, "Ton Pronote n'est pas connecté. ", el("a", { href: "#/compte", text: "Connecte-le dans Mon compte" }), "."));
      return vider(tete, el("p", { class: "erreur", text: e.message }), el("p", {}, el("a", { href: "#/pronote?forcer=1&o=" + onglet, class: "btn secondaire", text: "Réessayer" })));
    }
    const tabs = el("nav", { class: "tabs sous", "aria-label": "Mon Pronote" },
      [["edt", "🗓️ Emploi du temps"], ["devoirs", "📚 Devoirs"], ["notes", "📈 Notes"]].map(([k, t]) =>
        el("a", { class: "tab", href: "#/pronote?o=" + k, "aria-current": k === onglet ? "page" : null, text: t })));
    const maj = el("p", { class: "vide pn-maj" }, "Mis à jour " + (d.maj ? nomJour(d.maj.slice(0, 10)).toLowerCase() + " à " + heure(d.maj) : "?") + " · ",
      el("a", { href: "#/pronote?forcer=1&o=" + onglet, text: "actualiser" }),
      (d.avertissements || []).length ? el("span", { class: "erreur", text: " · incomplet : " + d.avertissements.join(", ") }) : null);
    let corps;
    const auj = jourISO(new Date());
    if (onglet === "notes") corps = vueNotes(d.notes || [], params.get("p"));
    else if (onglet === "devoirs") {
      const dev = (d.devoirs || []).filter(x => x.date >= auj);
      corps = dev.length ? el("ul", { class: "pn-liste-devoirs" }, dev.map(x => carteDevoir(x, true))) : el("p", { class: "vide", text: "Aucun devoir à venir 🎉" });
    } else {
      const jours = {};
      (d.edt || []).forEach(c => { const j = c.debut.slice(0, 10); if (j >= auj) (jours[j] ||= []).push(c); });
      corps = Object.keys(jours).length ? Object.keys(jours).sort().map(j => el("section", { class: "pn-jour" + (j === auj ? " auj" : "") },
        el("h2", { text: nomJour(j) }), el("ul", { class: "pn-cours" }, jours[j].map(ligneCours)))) : el("p", { class: "vide", text: "Pas de cours dans les 14 prochains jours." });
    }
    vider(tete, tabs, maj, corps);
    window.scrollTo(0, 0);
  }

  function vueNotes(periodes, choix) {
    if (!periodes.length) return el("p", { class: "vide", text: "Aucune note pour l'instant." });
    const auj = jourISO(new Date());
    const defaut = periodes.findIndex(p => p.debut <= auj && auj <= p.fin);
    const i = choix !== null && periodes[+choix] ? +choix : (defaut >= 0 ? defaut : periodes.length - 1);
    const p = periodes[i];
    const sel = el("select", { id: "per", "aria-label": "Période" }, periodes.map((x, k) => el("option", { value: String(k), text: x.periode, selected: k === i })));
    sel.addEventListener("change", () => { location.hash = "#/pronote?o=notes&p=" + sel.value; });
    return el("div", { class: "pn-notes" },
      el("div", { class: "pn-notes-tete" }, sel,
        p.generale ? el("div", { class: "pn-generale" + couleurNote(p.generale, 20) }, el("span", { text: "Moyenne générale" }), el("strong", { text: p.generale }),
          p.classe ? el("small", { text: "classe : " + p.classe }) : null) : null),
      el("div", { class: "pn-matieres" }, p.matieres.map(m => el("article", { class: "pn-matiere" },
        el("header", {}, el("h3", { text: m.matiere }),
          m.moyenne ? el("strong", { class: "pn-moy" + couleurNote(m.moyenne, m.sur), text: m.moyenne }) : null),
        m.classe ? el("p", { class: "vide", text: `Classe : ${m.classe}` + (m.min && m.max ? ` · de ${m.min} à ${m.max}` : "") }) : null,
        el("ul", { class: "pn-notes-liste" }, m.notes.map(n => el("li", {},
          el("span", { class: "pn-note" + couleurNote(n.note, n.sur), text: n.note + (n.sur && n.sur !== "20" ? "/" + n.sur : "") }),
          el("span", { class: "pn-note-info" },
            el("span", { text: [n.commentaire, n.coef && n.coef !== "1" ? "coef " + n.coef : "", n.bonus ? "bonus" : "", n.facultatif ? "facultative" : ""].filter(Boolean).join(" · ") || "Note" }),
            el("small", { text: new Date(n.date + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + (n.classe ? " · classe " + n.classe : "") })))))))));
  }

  async function pageControles() {
    titrer("Contrôles");
    cacheReglages = null;
    const r = await reglages();
    const avenir = r.controles.filter(k => joursAvant(k.date) >= 0), passes = r.controles.filter(k => joursAvant(k.date) < 0).reverse();
    vider(el("h1", { text: "📅 Contrôles" }),
      avenir.length ? el("div", { class: "ctrls liste" }, avenir.map(carteControle)) : el("p", { class: "vide", text: "Aucun contrôle annoncé pour l'instant." }),
      passes.length ? [el("h2", { text: "Passés (30 derniers jours)" }), el("div", { class: "ctrls liste" }, passes.map(carteControle))] : null,
      moi.role === "admin" ? el("p", {}, el("a", { class: "btn secondaire", href: "#/admin/reglages?o=controles", text: "Gérer les contrôles" })) : null);
  }

  async function pageControle(id) {
    cacheReglages = null;
    const r = await reglages();
    const k = r.controles.find(x => x.id === id);
    if (!k) { vider(el("p", { class: "erreur", text: "Ce contrôle n'existe plus." }), el("a", { href: "#/controles", text: "← Tous les contrôles" })); return; }
    titrer(nomControle(k));
    const liste = await fiches();
    const jointes = k.fiches.map(fid => liste.find(f => f.id === fid)).filter(Boolean);
    const autres = liste.filter(f => f.matiere === k.matiere && !k.fiches.includes(f.id));
    const j = joursAvant(k.date);
    vider(el("div", { class: "fil" }, el("a", { href: "#/controles", text: "Contrôles" }), " › ", nomControle(k)),
      colorer(el("header", { class: "ctrl-entete" + (j >= 0 && j <= 7 ? " proche" : "") },
        el("span", { class: "ctrl-gros-emoji", "aria-hidden": "true", text: k.emoji || "📝" }),
        el("div", {},
          k.matiere ? el("a", { class: "genre-etiquette", href: "#/?m=" + encodeURIComponent(k.matiere), text: k.matiere }) : null,
          el("h1", { text: nomControle(k) }),
          el("p", { class: "ctrl-date" }, el("strong", { text: quand(k) }), " · ", dateLongue(k)))), k.matiere),
      k.description ? el("section", { class: "ctrl-desc" }, markdown(k.description)) : null,
      el("div", { class: "outils" },
        k.matiere ? el("a", { class: "btn", href: "#/revision?m=" + encodeURIComponent(k.matiere), text: "🔁 Réviser les flashcards" }) : null,
        k.matiere ? el("a", { class: "btn secondaire", href: "#/examen?m=" + encodeURIComponent(k.matiere), text: "🎯 Examen blanc" }) : null,
        moi.role === "admin" ? el("a", { class: "btn secondaire", href: "#/admin/reglages?o=controles&id=" + k.id, text: "Modifier" }) : null),
      el("h2", { text: `📚 À réviser (${jointes.length})` }),
      jointes.length ? el("ul", { class: "cartes" }, jointes.sort(parChapitre).map(carte)) : el("p", { class: "vide", text: "Pas de fiche jointe pour ce contrôle." }),
      autres.length ? el("details", { class: "filtre-tags" }, el("summary", { text: `Autres fiches de ${k.matiere} (${autres.length})` }),
        el("ul", { class: "cartes" }, autres.sort(parChapitre).map(carte))) : null);
  }

  // ---------- admin : annonces et contrôles
  const EMOJIS = ["📝", "🧪", "📊", "💻", "🌐", "🗄️", "🔐", "⚖️", "📚", "🇬🇧", "🧮", "🗣️", "🎤", "🏁", "⏰", "🔥"];

  function zoneMarkdown(id, valeur, poser, rows = 6) {
    const ta = el("textarea", { id, rows: String(rows), maxlength: "4000" });
    ta.value = valeur || "";
    const apercu = el("div", { class: "md-apercu", "aria-live": "polite" });
    const maj = () => { apercu.replaceChildren(ta.value.trim() ? markdown(ta.value) : el("p", { class: "vide", text: "L'aperçu s'affiche ici." })); poser(ta.value); };
    ta.addEventListener("input", maj);
    const entourer = (avant, apres = avant, defaut = "texte") => {
      const d = ta.selectionStart, f = ta.selectionEnd, sel = ta.value.slice(d, f) || defaut;
      ta.setRangeText(avant + sel + apres, d, f, "end");
      ta.focus(); ta.setSelectionRange(d + avant.length, d + avant.length + sel.length); maj();
    };
    const prefixer = p => {
      const d = ta.value.lastIndexOf("\n", ta.selectionStart - 1) + 1;
      ta.setRangeText(p, d, d, "end"); ta.focus(); maj();
    };
    const outils = [["B", "Gras", () => entourer("**")], ["I", "Italique", () => entourer("*")], ["</>", "Code", () => entourer("`")],
      ["🔗", "Lien", () => entourer("[", "](https://)", "texte du lien")], ["H", "Titre", () => prefixer("## ")],
      ["•", "Liste", () => prefixer("- ")], ["1.", "Liste numérotée", () => prefixer("1. ")], ["❝", "Citation", () => prefixer("> ")]];
    maj();
    return el("div", { class: "md-editeur" },
      el("div", { class: "md-outils", role: "toolbar", "aria-label": "Mise en forme" },
        outils.map(([t, n, f]) => el("button", { type: "button", class: "md-btn", title: n, "aria-label": n, text: t, onclick: f }))),
      el("div", { class: "md-cote" }, ta, apercu),
      el("details", { class: "md-aide" }, el("summary", { text: "Aide markdown" }),
        el("p", { class: "vide", text: "**gras**, *italique*, `code`, [lien](https://…), lignes commençant par « - » (liste), « 1. », « ## » (titre), « > » (citation). Ligne vide = nouveau paragraphe." })));
  }

  async function adminReglages(params = new URLSearchParams()) {
    const etat = await api("admin/reglages");
    const liste = await fiches();
    const onglet = ["controles", "site"].includes(params.get("o")) ? params.get("o") : "annonces";
    const msg = el("p", { role: "status" });
    const statut = (t, ok) => { msg.className = ok ? "ok" : "erreur"; msg.textContent = t; };
    const sauver = async (texteOk) => {
      try {
        await api("admin/reglages", { method: "POST", body: JSON.stringify(etat) });
        cacheReglages = null;
        Object.assign(etat, await api("admin/reglages"));
        statut(texteOk, true); return true;
      } catch (e) { statut(e.message); return false; }
    };
    const zone = el("div", {});
    const auj = jourISO();

    async function reglagesSite() {
      const c = await api("config");
      const nom = el("input", { id: "sn", maxlength: "60", required: true, value: c.nom, placeholder: "Boodle - BTS SIO" });
      const g = el("input", { id: "sg", maxlength: "30", required: true, value: c.groupe, placeholder: "Bloc, UE, Module…" });
      const gs = el("input", { id: "sgs", maxlength: "30", required: true, value: c.groupes, placeholder: "Blocs, UE, Modules…" });
      const form = el("form", { class: "form large adm-form" },
        el("h2", { text: "⚙️ Réglages du site" }),
        el("label", { for: "sn", text: "Nom du site (onglet du navigateur et logo)" }), nom,
        el("p", { class: "vide", text: "Astuce : « Boodle - BTS SIO » affiche « Boodle » puis « BTS SIO » en couleur dans le logo." }),
        el("div", { class: "grille-2" },
          el("div", {}, el("label", { for: "sg", text: "Nom d'un regroupement de matières" }), g),
          el("div", {}, el("label", { for: "sgs", text: "Au pluriel" }), gs)),
        el("p", { class: "vide", text: "Utilisé pour la vue « Voir par … » (le champ « bloc » des fiches)." }),
        el("button", { type: "submit", class: "btn", text: "Enregistrer" }),
        el("p", { class: "vide", text: `Boodle v${c.version}` }));
      form.addEventListener("submit", async ev => {
        ev.preventDefault();
        try {
          await api("admin/config", { method: "POST", body: JSON.stringify({ nom: nom.value, groupe: g.value, groupes: gs.value }) });
          appliquerConfig(await api("config"));
          statut("Réglages enregistrés ✓", true);
        } catch (e) { statut(e.message); }
      });
      zone.replaceChildren(form, await formLegal());
    }

    async function formLegal() {
      const L = await api("legal");
      const champs = [
        ["editeur", "Éditeur (ton nom, ou celui de l'association)", "input", "Prénom Nom"],
        ["contact", "Contact (mail) pour les questions et demandes RGPD", "input", "contact@exemple.fr"],
        ["hebergeur", "Hébergeur (nom)", "input", "Ex. : OVH SAS, ou « Auto-hébergé par l'éditeur »"],
        ["hebergeur_adresse", "Adresse de l'hébergeur", "input", "Ex. : 2 rue Kellermann, 59100 Roubaix"],
        ["hebergeur_contact", "Téléphone ou contact de l'hébergeur", "input", ""],
        ["licence_fiches", "Droits sur les fiches (markdown)", "textarea", ""],
        ["journaux_serveur", "Journaux du serveur web : quoi et combien de temps", "input", "Ex. : adresse IP, date et page demandée, gardés 14 jours"],
        ["sauvegardes", "Sauvegardes : où et combien de temps", "input", "Ex. : copie chiffrée chaque nuit sur le serveur, 14 jours"],
        ["complement_mentions", "Ajout libre aux mentions légales (markdown)", "textarea", ""],
        ["complement_confidentialite", "Ajout libre à la politique de confidentialité (markdown)", "textarea", ""],
      ];
      const ent = {};
      const form = el("form", { class: "form large adm-form" },
        el("h2", { text: "⚖️ Mentions légales et confidentialité" }),
        el("p", { class: "vide" }, "Ces champs remplissent les pages ", el("a", { href: "#/mentions-legales", text: "Mentions légales" }), " et ",
          el("a", { href: "#/confidentialite", text: "Confidentialité" }), ", lisibles sans être connecté. Le reste (cookies, données gardées, droits) est déjà écrit d'après ce que fait Boodle."),
        champs.map(([k, label, type, ph]) => {
          ent[k] = el(type, { id: "lg-" + k, placeholder: ph || null, rows: type === "textarea" ? "4" : null });
          ent[k].value = L[k] || "";
          return el("div", {}, el("label", { for: "lg-" + k, text: label }), ent[k]);
        }),
        el("button", { type: "submit", class: "btn", text: "Enregistrer" }),
        L.maj ? el("p", { class: "vide", text: "Dernière mise à jour : " + dateFr(L.maj) }) : null);
      form.addEventListener("submit", async ev => {
        ev.preventDefault();
        try {
          await api("admin/legal", { method: "POST", body: JSON.stringify(Object.fromEntries(Object.entries(ent).map(([k, n]) => [k, n.value]))) });
          statut("Mentions légales enregistrées ✓", true);
        } catch (e) { statut(e.message); }
      });
      return form;
    }

    function listeAnnonces() {
      zone.replaceChildren(
        el("div", { class: "outils" }, el("button", { type: "button", class: "btn", text: "+ Nouvelle annonce", onclick: () => formAnnonce(null) })),
        etat.annonces.length ? el("ul", { class: "adm-liste" }, etat.annonces.map((a, k) => el("li", { class: "adm-item" + (a.fin && a.fin < auj ? " expiree" : "") },
          el("div", { class: "adm-tete" },
            el("strong", {}, a.epingle ? "📌 " : "", a.titre || "(sans titre)"),
            el("span", { class: "badge", text: NOMS_NIVEAU[a.niveau] }),
            el("span", { class: "vide", text: `${dateFr(a.date)}${a.fin ? " → " + dateFr(a.fin) : ""}${a.fin && a.fin < auj ? " · expirée" : ""}` })),
          el("div", { class: "encadre annonce " + a.niveau }, markdown(a.texte)),
          el("div", { class: "boutons" },
            el("button", { type: "button", class: "btn secondaire petit", text: "Modifier", onclick: () => formAnnonce(k) }),
            el("button", { type: "button", class: "btn secondaire petit", text: a.epingle ? "Désépingler" : "📌 Épingler", onclick: async () => { a.epingle = !a.epingle; if (await sauver("Enregistré ✓")) listeAnnonces(); } }),
            el("button", { type: "button", class: "btn danger petit", text: "Supprimer", onclick: async () => { if (!confirm("Supprimer cette annonce ?")) return; etat.annonces.splice(k, 1); if (await sauver("Annonce supprimée")) listeAnnonces(); } })))))
          : el("p", { class: "vide", text: "Aucune annonce. Elles s'affichent en haut de l'accueil." }));
    }

    function formAnnonce(k) {
      const a = k === null ? { titre: "", texte: "", niveau: "info", epingle: false, fin: "", date: auj } : { ...etat.annonces[k] };
      const titre = el("input", { id: "at", maxlength: "100", placeholder: "Ex. : Sortie au salon de la cybersécurité", value: a.titre });
      const niveau = el("select", { id: "an" }, Object.entries(NOMS_NIVEAU).map(([v, n]) => el("option", { value: v, text: n }))); niveau.value = a.niveau;
      const fin = el("input", { id: "af", type: "date", value: a.fin });
      const ep = el("input", { id: "ae", type: "checkbox" }); ep.checked = a.epingle;
      const form = el("form", { class: "form large adm-form" },
        el("h2", { text: k === null ? "Nouvelle annonce" : "Modifier l'annonce" }),
        el("label", { for: "at", text: "Titre (facultatif)" }), titre,
        el("label", { for: "ax", text: "Message" }), zoneMarkdown("ax", a.texte, v => { a.texte = v; }),
        el("div", { class: "grille-2" },
          el("div", {}, el("label", { for: "an", text: "Style" }), niveau),
          el("div", {}, el("label", { for: "af", text: "Masquer après le (facultatif)" }), fin)),
        el("div", { class: "champ case" }, ep, el("label", { for: "ae", text: "📌 Épingler en haut" })),
        el("div", { class: "outils" }, el("button", { type: "submit", class: "btn", text: "Publier" }),
          el("button", { type: "button", class: "btn secondaire", text: "Annuler", onclick: listeAnnonces })));
      form.addEventListener("submit", async ev => {
        ev.preventDefault();
        Object.assign(a, { titre: titre.value, niveau: niveau.value, fin: fin.value, epingle: ep.checked });
        if (!a.texte.trim()) return statut("Écris un message.");
        const avant = etat.annonces.slice();
        if (k === null) etat.annonces.unshift(a); else etat.annonces[k] = a;
        if (await sauver("Annonce publiée ✓")) listeAnnonces(); else etat.annonces = avant;
      });
      zone.replaceChildren(form);
      titre.focus();
    }

    function listeControles() {
      zone.replaceChildren(
        el("div", { class: "outils" }, el("button", { type: "button", class: "btn", text: "+ Nouveau contrôle", onclick: () => formControle(null) })),
        etat.controles.length ? el("ul", { class: "adm-liste" }, etat.controles.map((c, k) => el("li", { class: "adm-item" + (c.date < auj ? " expiree" : "") },
          carteControle(c),
          el("div", { class: "vide", text: `${c.fiches.length} fiche(s) jointe(s)` + (c.description ? " · avec description" : "") }),
          el("div", { class: "boutons" },
            el("button", { type: "button", class: "btn secondaire petit", text: "Modifier", onclick: () => formControle(k) }),
            el("button", { type: "button", class: "btn secondaire petit", text: "Dupliquer", onclick: () => formControle(null, { ...c, id: "", fiches: c.fiches.slice() }) }),
            el("button", { type: "button", class: "btn danger petit", text: "Supprimer", onclick: async () => { if (!confirm("Supprimer ce contrôle ?")) return; etat.controles.splice(k, 1); if (await sauver("Contrôle supprimé")) listeControles(); } })))))
          : el("p", { class: "vide", text: "Aucun contrôle. Ils s'affichent sur l'accueil avec un compte à rebours." }));
    }

    function formControle(k, modele) {
      const c = modele || (k === null ? { emoji: "📝", libelle: "", matiere: "", date: "", heure: "", description: "", fiches: [] } : { ...etat.controles[k], fiches: etat.controles[k].fiches.slice() });
      const matieres = [...new Set(liste.map(f => f.matiere))].sort((a, b) => a.localeCompare(b, "fr"));
      const emoji = el("input", { id: "ce", maxlength: "16", value: c.emoji, class: "emoji-champ" });
      const choixEmoji = el("div", { class: "emojis", role: "group", "aria-label": "Choisir un émoji" }, EMOJIS.map(e =>
        el("button", { type: "button", class: "emoji-btn", text: e, "aria-label": e, onclick: () => { emoji.value = e; } })));
      const libelle = el("input", { id: "cl", maxlength: "120", placeholder: "Ex. : DS n°2 – Modèle OSI", value: c.libelle });
      const matiere = el("input", { id: "cm", list: "cm-liste", maxlength: "80", value: c.matiere, placeholder: "Maths, Anglais…" });
      const date = el("input", { id: "cd", type: "date", required: true, value: c.date });
      const heure = el("input", { id: "ch", type: "time", value: c.heure });
      const recherche = el("input", { id: "cr", type: "search", placeholder: "Filtrer les fiches…" });
      const choisies = el("div", { class: "jointes" });
      const listeF = el("div", { class: "choix-fiches" });
      const dessinerChoisies = () => choisies.replaceChildren(...(c.fiches.length ? c.fiches.map(fid => {
        const f = liste.find(x => x.id === fid);
        return el("span", { class: "puce" }, f ? `${ICONES_GENRE[f.genre || "fiche"]} ${f.titre}` : fid,
          el("button", { type: "button", class: "link", "aria-label": "Retirer", text: "✕", onclick: () => { c.fiches = c.fiches.filter(x => x !== fid); dessinerChoisies(); dessinerListe(); } }));
      }) : [el("span", { class: "vide", text: "Aucune fiche jointe." })]));
      const dessinerListe = () => {
        const q = norm(recherche.value), m = matiere.value.trim();
        const fs = liste.filter(f => (!m || f.matiere === m || !matieres.includes(m)) && (!q || norm(f.titre + " " + (f.chapitre || "") + " " + (f.prof || "")).includes(q)))
          .sort((a, b) => (a.matiere + a.chapitre + a.titre).localeCompare(b.matiere + b.chapitre + b.titre, "fr", { numeric: true }));
        listeF.replaceChildren(...(fs.length ? grouper(fs, "chapitre").map(([chap, gs]) => el("fieldset", {},
          el("legend", {}, chap === "Autre" ? "Divers" : chap, " ",
            el("button", { type: "button", class: "link petit-lien", text: "tout cocher", onclick: () => { gs.forEach(f => { if (!c.fiches.includes(f.id)) c.fiches.push(f.id); }); dessinerChoisies(); dessinerListe(); } })),
          gs.map(f => {
            const cb = el("input", { type: "checkbox", id: "cf-" + f.id }); cb.checked = c.fiches.includes(f.id);
            cb.addEventListener("change", () => { c.fiches = cb.checked ? [...c.fiches, f.id] : c.fiches.filter(x => x !== f.id); dessinerChoisies(); });
            return el("div", { class: "champ case" }, cb, el("label", { for: "cf-" + f.id }, ICONES_GENRE[f.genre || "fiche"] + " ", f.titre, f.prof ? el("small", { class: "vide", text: " · " + f.prof }) : null));
          }))) : [el("p", { class: "vide", text: "Aucune fiche ne correspond." })]));
      };
      recherche.addEventListener("input", dessinerListe);
      matiere.addEventListener("input", dessinerListe);
      dessinerChoisies(); dessinerListe();
      const form = el("form", { class: "form large adm-form" },
        el("h2", { text: k === null ? "Nouveau contrôle" : "Modifier le contrôle" }),
        el("div", { class: "grille-emoji" }, el("div", {}, el("label", { for: "ce", text: "Émoji" }), emoji), choixEmoji),
        el("label", { for: "cl", text: "Libellé (facultatif)" }), libelle,
        el("label", { for: "cm", text: "Matière" }), matiere, el("datalist", { id: "cm-liste" }, matieres.map(m => el("option", { value: m }))),
        el("div", { class: "grille-2" },
          el("div", {}, el("label", { for: "cd", text: "Date" }), date),
          el("div", {}, el("label", { for: "ch", text: "Heure (facultatif)" }), heure)),
        el("label", { for: "cx", text: "Description (ce qui tombe, consignes, documents autorisés…)" }), zoneMarkdown("cx", c.description, v => { c.description = v; }, 5),
        el("h3", { text: "📚 Fiches utiles pour ce contrôle" }), choisies,
        el("label", { for: "cr", class: "sr", text: "Filtrer les fiches" }), recherche, listeF,
        el("div", { class: "outils" }, el("button", { type: "submit", class: "btn", text: "Enregistrer" }),
          el("button", { type: "button", class: "btn secondaire", text: "Annuler", onclick: listeControles })));
      form.addEventListener("submit", async ev => {
        ev.preventDefault();
        Object.assign(c, { emoji: emoji.value.trim() || "📝", libelle: libelle.value, matiere: matiere.value, date: date.value, heure: heure.value });
        const avant = etat.controles.slice();
        if (k === null) etat.controles.push(c); else etat.controles[k] = c;
        if (await sauver("Contrôle enregistré ✓")) listeControles(); else etat.controles = avant;
      });
      zone.replaceChildren(form);
      libelle.focus();
    }

    const sous = el("nav", { class: "seg", "aria-label": "Réglages" },
      [["annonces", `📣 Annonces (${etat.annonces.length})`], ["controles", `📅 Contrôles (${etat.controles.length})`], ["site", "⚙️ Site"]].map(([o, n]) =>
        el("a", { href: "#/admin/reglages?o=" + o, "aria-current": o === onglet ? "page" : null, text: n })));
    vider(el("h1", { text: "Administration" }), onglets("reglages"), sous, msg, zone);
    if (onglet === "annonces") listeAnnonces();
    else if (onglet === "site") reglagesSite();
    else {
      listeControles();
      const id = params.get("id");
      const k = etat.controles.findIndex(x => x.id === id);
      if (id && k >= 0) formControle(k);
    }
  }

  // ---------- éditeur visuel (formulaire) : modifie l'objet fiche puis appelle change()
  const NOMS_BLOCS = { titre: "Titre", paragraphe: "Paragraphe", liste: "Liste", definition: "Définition", encadre: "Encadré", tableau: "Tableau",
    code: "Code", image: "Image", pdf: "PDF", quiz: "Quiz", flashcards: "Flashcards", carte_mentale: "Carte mentale" };
  let nChamp = 0;
  function champ(label, valeur, poser, opts = {}) {
    const id = "ch" + (++nChamp);
    let input;
    if (opts.choix) {
      input = el("select", { id }, opts.choix.map(([v, n]) => el("option", { value: v, text: n })));
      input.value = valeur ?? opts.choix[0][0];
    } else if (opts.case) {
      input = el("input", { id, type: "checkbox" });
      input.checked = !!valeur;
    } else if (opts.lignes) {
      input = el("textarea", { id, rows: String(opts.lignes), spellcheck: opts.code ? "false" : "true", class: opts.code ? "mono" : null });
      input.value = valeur ?? "";
    } else {
      input = el("input", { id, type: opts.type || "text", placeholder: opts.aide || null });
      input.value = valeur ?? "";
    }
    input.addEventListener(opts.case || opts.choix ? "change" : "input", () => poser(opts.case ? input.checked : input.value));
    return el("div", { class: "champ" + (opts.case ? " case" : "") + (opts.large ? " large" : "") },
      opts.case ? [input, el("label", { for: id, text: label })] : [el("label", { for: id, text: label }), input],
      opts.note ? el("small", { class: "vide", text: opts.note }) : null);
  }
  const versLignes = t => t.split("\n").map(x => x.trim()).filter(Boolean);
  const cellules = l => l.split("|").map(c => c.trim() || "—");

  function arbreVersTexte(n, niv = 0) {
    return ["  ".repeat(niv) + n.texte, ...(n.enfants || []).map(e => arbreVersTexte(e, niv + 1))].join("\n");
  }
  function texteVersArbre(t) {
    const lignes = t.split("\n").filter(l => l.trim());
    if (!lignes.length) return { texte: "Sujet", enfants: [] };
    const racine = { texte: lignes[0].trim(), enfants: [] };
    const pile = [{ niv: -1, n: racine }];
    for (const l of lignes.slice(1)) {
      const niv = Math.floor((l.length - l.trimStart().length) / 2);
      const n = { texte: l.trim(), enfants: [] };
      while (pile.length > 1 && pile[pile.length - 1].niv >= niv) pile.pop();
      pile[pile.length - 1].n.enfants.push(n);
      pile.push({ niv, n });
    }
    return racine;
  }

  function editeurQuestions(b, change) {
    const zone = el("div", { class: "sous-liste" });
    const dessiner = () => {
      zone.replaceChildren(...b.questions.map((q, k) => el("div", { class: "sous-item" },
        el("div", { class: "sous-tete" }, el("strong", { text: `Question ${k + 1}` }),
          el("button", { type: "button", class: "link petit-lien", text: "Retirer", onclick: () => { b.questions.splice(k, 1); change(); dessiner(); } })),
        champ("Question", q.question, v => { q.question = v; change(); }, { large: true }),
        champ("Choix (un par ligne, vide = question ouverte)", (q.choix || []).join("\n"), v => { const c = versLignes(v); if (c.length) q.choix = c; else delete q.choix; change(); }, { lignes: 3 }),
        champ("Réponse / explication", q.reponse, v => { q.reponse = v; change(); }, { lignes: 2 }))),
        el("button", { type: "button", class: "btn secondaire petit", text: "+ Question", onclick: () => { b.questions.push({ question: "", choix: ["", ""], reponse: "" }); change(); dessiner(); } }));
    };
    dessiner();
    return zone;
  }

  function editeurBloc(b, change) {
    const c = (lab, cle, opts) => champ(lab, b[cle], v => { if (v === "" && opts && opts.facultatif) delete b[cle]; else b[cle] = opts && opts.nombre ? Number(v) : v; change(); }, opts);
    switch (b.type) {
      case "titre": return [c("Texte", "texte", { large: true }), c("Niveau", "niveau", { choix: [["2", "Grand"], ["3", "Moyen"], ["4", "Petit"]], nombre: true })];
      case "paragraphe": return [c("Texte", "texte", { lignes: 4, large: true, note: "**gras**, *italique*, `code` ; ligne vide = nouveau paragraphe" })];
      case "definition": return [c("Terme", "terme"), c("Définition", "texte", { lignes: 3, large: true })];
      case "encadre": return [c("Style", "style", { choix: [["astuce", "💡 Astuce"], ["attention", "⚠️ Attention"], ["info", "ℹ️ Info"], ["note", "📝 Note"], ["definition", "📘 Définition"], ["resume", "📌 Résumé"]] }),
        c("Titre (facultatif)", "titre", { facultatif: true }), c("Texte", "texte", { lignes: 3, large: true })];
      case "liste": return [champ("Éléments (un par ligne)", (b.items || []).join("\n"), v => { b.items = versLignes(v); change(); }, { lignes: 4, large: true }),
        c("Liste numérotée", "ordonnee", { case: true })];
      case "code": return [c("Langage", "langage", { aide: "bash, sql, csharp…" }), c("Code", "texte", { lignes: 6, large: true, code: true })];
      case "image": return [c("Fichier", "fichier", { aide: "schema.png" }), c("Texte alternatif", "alt", { large: true }), c("Légende (facultatif)", "legende", { facultatif: true, large: true })];
      case "pdf": return [c("Fichier", "fichier", { aide: "texte.pdf" }), c("Titre", "titre", { large: true }), c("Légende (facultatif)", "legende", { facultatif: true, large: true })];
      case "tableau": return [champ("En-têtes (séparés par |)", (b.entetes || []).join(" | "), v => { b.entetes = cellules(v); change(); }, { large: true }),
        champ("Lignes (une par ligne, cellules séparées par |)", (b.lignes || []).map(l => l.join(" | ")).join("\n"), v => { b.lignes = versLignes(v).map(cellules); change(); }, { lignes: 5, large: true, code: true, note: "Cellule vide → « — » automatiquement" })];
      case "flashcards": return [c("Titre (facultatif)", "titre", { facultatif: true }),
        champ("Cartes : une par ligne, « question :: réponse »", (b.cartes || []).map(k => `${k.recto} :: ${k.verso}`).join("\n"), v => {
          b.cartes = versLignes(v).map(l => { const [r, ...s] = l.split("::"); return { recto: r.trim(), verso: s.join("::").trim() }; }); change();
        }, { lignes: 6, large: true })];
      case "carte_mentale": return [c("Titre (facultatif)", "titre", { facultatif: true }),
        champ("Arbre : 1re ligne = sujet, 2 espaces de retrait par niveau", arbreVersTexte(b.racine || { texte: "Sujet" }), v => { b.racine = texteVersArbre(v); change(); }, { lignes: 10, large: true, code: true })];
      case "quiz": return [editeurQuestions(b, change)];
      default: return [el("p", { class: "vide", text: "Type inconnu : modifie-le en JSON." })];
    }
  }

  function editeurVisuel(f, change) {
    const racine = el("div", { class: "visuel" });
    const meta = el("fieldset", { class: "meta-fiche" }, el("legend", { text: "Infos de la fiche" }),
      champ("Titre", f.titre, v => { f.titre = v; change(); }, { large: true }),
      champ("Identifiant (url)", f.id, v => { f.id = v; change(); }, { aide: "matiere-prof-chapitre" }),
      champ("Type", f.genre || "fiche", v => { f.genre = v; change(); }, { choix: Object.entries(NOMS_GENRE) }),
      (() => {
        // rattacher un quiz, des flashcards… à leur leçon
        const c = champ("Leçon parente", f.lecon || "", v => { if (v) f.lecon = v; else delete f.lecon; change(); },
          { choix: [["", "Aucune : c'est une leçon"]], note: "Pour un quiz, des flashcards, une carte mentale ou des exercices : la leçon à laquelle ils appartiennent." });
        const sel = c.querySelector("select");
        fiches().then(l => {
          sel.append(...l.filter(x => estLecon(x) && x.id !== f.id).sort((a, b) => (a.matiere + a.titre).localeCompare(b.matiere + b.titre, "fr"))
            .map(x => el("option", { value: x.id, text: `${x.matiere} · ${x.titre}` })));
          sel.value = f.lecon || "";
        }).catch(() => {});
        return c;
      })(),
      champ("Matière", f.matiere, v => { f.matiere = v; change(); }),
      champ("Prof", f.prof, v => { f.prof = v; change(); }),
      champ("Thème ou catégorie (facultatif)", f.theme || "", v => { f.theme = v; change(); }, { aide: "regroupe plusieurs chapitres, ex. « Thème 1 - L'entreprise »" }),
      champ("Chapitre", f.chapitre, v => { f.chapitre = v; change(); }),
      champ(CONFIG.groupe, f.bloc, v => { f.bloc = v; change(); }),
      champ("Étiquettes (séparées par des virgules)", (f.tags || []).join(", "), v => { f.tags = v.split(",").map(x => x.trim()).filter(Boolean); change(); }, { large: true }),
      champ("Sources (une par ligne)", (f.sources || []).join("\n"), v => { f.sources = versLignes(v); change(); }, { lignes: 2, large: true }));
    const blocs = el("div", { class: "blocs-ed" });
    const dessiner = () => {
      if (!Array.isArray(f.blocs)) f.blocs = [];
      blocs.replaceChildren(...f.blocs.map((b, k) => {
        const bouge = d => { const j = k + d; if (j < 0 || j >= f.blocs.length) return; [f.blocs[k], f.blocs[j]] = [f.blocs[j], f.blocs[k]]; change(); dessiner(); };
        const horsCours = el("div", { class: "hors-ed" },
          champ("Info hors cours", b.hors_cours, v => { if (v) b.hors_cours = true; else { delete b.hors_cours; delete b.source; } change(); dessiner(); }, { case: true }),
          b.hors_cours ? champ("Source", b.source, v => { b.source = v; change(); }, { large: true }) : null);
        return el("fieldset", { class: "bloc-ed" + (b.hors_cours ? " hors" : "") },
          el("legend", {}, `${k + 1}. ${NOMS_BLOCS[b.type] || b.type}`),
          el("div", { class: "bloc-outils" },
            el("button", { type: "button", class: "btn secondaire petit", "aria-label": "Monter", text: "↑", disabled: k === 0 ? true : null, onclick: () => bouge(-1) }),
            el("button", { type: "button", class: "btn secondaire petit", "aria-label": "Descendre", text: "↓", disabled: k === f.blocs.length - 1 ? true : null, onclick: () => bouge(1) }),
            el("button", { type: "button", class: "btn danger petit", text: "Supprimer", onclick: () => { if (confirm("Supprimer ce bloc ?")) { f.blocs.splice(k, 1); change(); dessiner(); } } })),
          editeurBloc(b, change), horsCours);
      }));
    };
    dessiner();
    racine.redessiner = dessiner;
    racine.append(meta, el("h2", { text: "Contenu" }), blocs);
    return racine;
  }

  // ---------- mon compte
  // ---------- mentions légales et confidentialité (lisibles sans être connecté)
  async function pageLegale(quoi) {
    const L = await (await fetch("api/legal", { credentials: "same-origin" })).json();
    const f = L.faits || {};
    const ou = (v, defaut) => v ? v : el("em", { class: "vide", text: defaut });
    const nonRempli = "non renseigné : l'admin doit le compléter dans Admin › Annonces & contrôles › Site";
    const retour = el("p", {}, el("a", { href: moi ? "#/" : "#/connexion", text: moi ? "← Accueil" : "← Connexion" }));
    const section = (titre, ...enfants) => el("section", { class: "legal-bloc" }, el("h2", { text: titre }), ...enfants);
    const li = (...e) => el("li", {}, ...e);
    if (quoi === "mentions-legales") {
      titrer("Mentions légales");
      return vider(el("article", { class: "legal" }, retour,
        el("h1", { text: "⚖️ Mentions légales" }),
        section("Éditeur du site",
          el("p", {}, el("strong", { text: CONFIG.nom }), " est un site non commercial, édité à titre personnel par : ", ou(L.editeur, nonRempli), "."),
          el("p", {}, "Contact : ", ou(L.contact, nonRempli), "."),
          el("p", {}, "Directeur de la publication : l'éditeur ci-dessus.")),
        section("Hébergement",
          el("p", {}, ou(L.hebergeur, nonRempli), L.hebergeur_adresse ? " · " + L.hebergeur_adresse : "", L.hebergeur_contact ? " · " + L.hebergeur_contact : "")),
        section("Logiciel",
          el("p", {}, "Le site fonctionne avec ", el("a", { href: "https://github.com/whykorp/boodle", target: "_blank", rel: "noopener", text: "Boodle" }),
            f.version ? " v" + f.version : "", ", logiciel libre distribué sous ", el("a", { href: "https://github.com/whykorp/boodle/blob/main/LICENSE", target: "_blank", rel: "noopener", text: "licence MIT" }), ".")),
        section("Contenus et propriété intellectuelle",
          L.licence_fiches ? markdown(L.licence_fiches) : null,
          el("p", { text: "Les informations marquées « Hors cours » sont des ajouts qui ne viennent pas des cours officiels et peuvent contenir des erreurs. En cas de doute, le cours de l'enseignant fait foi." }),
          el("p", { text: "Un contenu pose problème (erreur, droit d'auteur) ? Signale-le via « Proposer une correction » ou au contact ci-dessus : il sera corrigé ou retiré rapidement." })),
        f.pronote_perso || f.pronote_classe ? section("Pronote",
          el("p", { text: "PRONOTE est une marque d'Index Éducation. Ce site n'est ni affilié à Index Éducation ni approuvé par lui. La connexion à Pronote utilise la bibliothèque libre pronotepy (non officielle)." })) : null,
        L.complement_mentions ? section("Informations complémentaires", markdown(L.complement_mentions)) : null,
        el("p", { class: "vide" }, "Voir aussi la ", el("a", { href: "#/confidentialite", text: "politique de confidentialité" }), ".",
          L.maj ? " Mis à jour le " + dateFr(L.maj) + "." : "")));
    }
    titrer("Confidentialité");
    vider(el("article", { class: "legal" }, retour,
      el("h1", { text: "🔐 Politique de confidentialité" }),
      el("p", { class: "chapo", text: "En bref : le site garde le strict nécessaire pour fonctionner, il n'y a ni publicité, ni traceur, ni statistiques externes, et rien n'est revendu ni partagé." }),
      section("Responsable du traitement",
        el("p", {}, ou(L.editeur, nonRempli), " · ", ou(L.contact, "contact non renseigné"), ".")),
      section("Ce que le site enregistre, et pourquoi",
        el("ul", {},
          li(el("strong", { text: "Ton compte" }), " : identifiant, nom affiché, rôle, date de création et de dernière connexion, groupes cochés, pseudo du défi si tu choisis de l'afficher. Le mot de passe n'est jamais gardé en clair (empreinte scrypt). But : réserver le site à la classe."),
          li(el("strong", { text: "Ce que tu publies" }), " : demandes de fiches ou de corrections, commentaires, réactions (👍/🤯) et résultats du défi de la semaine."),
          li(el("strong", { text: "Statistiques anonymes" }), " : nombre de consultations par fiche et par jour, taux de réussite par question de quiz. Elles ne sont pas liées à ton compte."),
          li(el("strong", { text: "Journal d'administration" }), ` : les actions des admins (création de comptes, publication de fiches…), gardées ${f.journal_jours || 365} jours.`),
          f.pronote_perso ? li(el("strong", { text: "Ton Pronote (seulement si tu le connectes)" }), " : un jeton d'appli mobile, chiffré avec une clé tirée de ton mot de passe ; la clé reste dans ton navigateur et personne d'autre, admin compris, ne peut le lire. Ton mot de passe Pronote n'est jamais gardé. Tes notes, ton emploi du temps et tes devoirs sont lus à la demande et ne sont jamais écrits sur le disque (cache de 10 minutes en mémoire, pour toi seul).") : null,
          f.pronote_classe ? li(el("strong", { text: "Agenda de la classe" }), " : l'emploi du temps et les devoirs communs à la classe, lus sur Pronote par un compte de la classe. Jamais de notes ni d'absences.") : null),
        el("p", { text: "Base légale : l'intérêt légitime de faire fonctionner un site de révision réservé à la classe (RGPD art. 6.1.f)" + (f.pronote_perso ? ", et ton consentement pour la connexion à Pronote (art. 6.1.a), que tu peux retirer à tout moment dans « Mon compte »." : ".") })),
      section("Cookies et stockage local",
        el("ul", {},
          li(el("code", { text: f.cookie_session || "session" }), ` : te garde connecté (${f.session_jours || 30} jours max.). Indispensable au fonctionnement.`),
          f.pronote_perso ? li(el("code", { text: f.cookie_cle || "boodle_pk" }), " : clé de déchiffrement de ton jeton Pronote, seulement si tu l'as connecté.") : null,
          li("Stockage local du navigateur : thème, favoris, scores, révisions espacées, brouillons. Ces données restent sur ton appareil.")),
        el("p", { text: "Ce sont uniquement des traceurs indispensables au service : aucun bandeau de consentement n'est donc nécessaire." })),
      section("Qui y a accès",
        el("p", { text: "Les admins du site (gestion des comptes et des contenus). Tes commentaires et réactions sont visibles des autres membres ; ton nom n'apparaît dans le classement du défi que si tu choisis un pseudo. Aucune donnée n'est transmise à des tiers ni hors de l'Union européenne." }),
        el("p", {}, "Hébergement : ", ou(L.hebergeur, nonRempli), ".")),
      section("Combien de temps",
        el("ul", {},
          li("Compte et contributions : tant que le compte existe. Tu peux le supprimer toi-même ; les comptes sont aussi supprimés par les admins à la fin de la formation."),
          li(`Sessions de connexion : ${f.session_jours || 30} jours.`),
          li(`Journal d'administration : ${f.journal_jours || 365} jours.`),
          L.journaux_serveur ? li("Journaux techniques du serveur : " + L.journaux_serveur) : null,
          L.sauvegardes ? li("Sauvegardes : " + L.sauvegardes) : null)),
      section("Sécurité",
        el("p", { text: "Connexion chiffrée (HTTPS), mots de passe hachés, protection contre les essais répétés, cookies HttpOnly, politique de sécurité de contenu stricte (aucun script externe)." })),
      section("Tes droits",
        el("p", { text: "Tu peux accéder à tes données, les corriger, les supprimer, t'opposer à leur traitement ou demander leur portabilité (RGPD art. 15 à 21)." }),
        el("ul", {},
          li(el("strong", { text: "Télécharger tes données" }), " et ", el("strong", { text: "supprimer ton compte" }), " : directement dans « Mon compte »."),
          li("Pour le reste : ", ou(L.contact, "contacte un admin du site"), ".")),
        el("p", {}, "Si tu estimes que tes droits ne sont pas respectés, tu peux saisir la ", el("a", { href: "https://www.cnil.fr/fr/adresser-une-plainte", target: "_blank", rel: "noopener", text: "CNIL" }), ".")),
      L.complement_confidentialite ? section("Informations complémentaires", markdown(L.complement_confidentialite)) : null,
      el("p", { class: "vide" }, L.maj ? "Mis à jour le " + dateFr(L.maj) + ". " : "", "Voir aussi les ", el("a", { href: "#/mentions-legales", text: "mentions légales" }), ".")));
  }

  function sectionMesDonnees() {
    const msg = el("p", { role: "status" });
    const pw = el("input", { id: "sup-pw", type: "password", autocomplete: "current-password", required: true });
    const form = el("form", { class: "form" },
      el("h2", { text: "🗂️ Mes données" }),
      el("p", {}, "Ce que le site garde sur toi est expliqué dans la ", el("a", { href: "#/confidentialite", text: "politique de confidentialité" }), "."),
      el("p", {}, el("a", { class: "btn secondaire", href: "api/moi/export", download: "", text: "⬇️ Télécharger mes données (JSON)" })),
      el("details", {},
        el("summary", { text: "Supprimer mon compte" }),
        el("p", { text: "Ton compte, tes demandes, commentaires, réactions, résultats du défi et ta connexion Pronote sont supprimés définitivement. Les favoris et scores de ce navigateur restent sur ton appareil." }),
        el("label", { for: "sup-pw", text: "Ton mot de passe, pour confirmer" }), pw,
        el("button", { type: "submit", class: "btn danger", text: "Supprimer définitivement mon compte" })), msg);
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.className = ""; msg.textContent = "";
      if (!confirm("Supprimer définitivement ton compte ? Cette action est irréversible.")) return;
      try {
        await api("moi/supprimer", { method: "POST", body: JSON.stringify({ password: pw.value }) });
        moi = null; cacheFiches = null;
        vider(el("div", { class: "form" }, el("h1", { text: "Compte supprimé" }), el("p", { text: "Ton compte et tes données ont été supprimés. Merci d'avoir utilisé le site 👋" })));
        btnDeco.hidden = true; lienCompte.hidden = true; lienAdmin.hidden = true; formQ.hidden = true; majMenuCompte();
      } catch (e) { msg.className = "erreur"; msg.textContent = e.message; }
    });
    return form;
  }

  function pageCompte() {
    titrer("Mon compte");
    const msg = el("p", { role: "status" });
    const ancien = el("input", { id: "a", type: "password", autocomplete: "current-password", required: true });
    const nouveau = el("input", { id: "n", type: "password", autocomplete: "new-password", minlength: "12", required: true });
    const form = el("form", { class: "form" },
      el("h1", { text: "Mon compte" }),
      el("p", { class: "vide", text: `${moi.nom} (${moi.username}) · ${moi.role}` }),
      el("p", {}, el("a", { href: "#/demandes", text: "Mes demandes" }), " · ", el("a", { href: "#/proposer", text: "Proposer une fiche" })),
      el("div", { class: "encadre info" }, el("strong", { text: "📱 Installer l'appli sur ton téléphone" }),
        invitationInstall ? el("p", {}, el("button", { type: "button", class: "btn petit", text: "Installer maintenant", onclick: async () => { invitationInstall.prompt(); invitationInstall = null; } })) : null,
        el("p", { text: "Android (Chrome) : menu ⋮ → « Installer l'application »." }),
        el("p", { text: "iPhone (Safari) : bouton Partager → « Sur l'écran d'accueil »." })),
      el("label", { for: "a", text: "Mot de passe actuel" }), ancien,
      el("label", { for: "n", text: "Nouveau mot de passe (12 caractères min.)" }), nouveau,
      el("button", { class: "btn", type: "submit", text: "Changer le mot de passe" }), msg);
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      try {
        await api("moi/motdepasse", { method: "POST", body: JSON.stringify({ ancien: ancien.value, nouveau: nouveau.value }) });
        msg.className = "ok"; msg.textContent = "Mot de passe changé ✓";
        form.reset();
      } catch (e) { msg.className = "erreur"; msg.textContent = e.message; }
    });
    const pseudo = el("input", { id: "ps", maxlength: "24", placeholder: "Ex. : Le roi du SQL", value: moi.pseudo || "" });
    const cl = el("input", { id: "pc", type: "checkbox" }); cl.checked = !!moi.classement;
    const msgP = el("p", { role: "status" });
    const formP = el("form", { class: "form" },
      el("h2", { text: "🏆 Classement du défi" }),
      el("p", { class: "vide", text: "Par défaut tu apparais « Anonyme ». Ton vrai nom n'est jamais affiché." }),
      el("label", { for: "ps", text: "Pseudo" }), pseudo,
      el("div", { class: "champ case" }, cl, el("label", { for: "pc", text: "Afficher mon pseudo dans le classement" })),
      el("button", { class: "btn", type: "submit", text: "Enregistrer" }), msgP);
    formP.addEventListener("submit", async ev => {
      ev.preventDefault();
      try {
        await api("moi/profil", { method: "POST", body: JSON.stringify({ pseudo: pseudo.value, classement: cl.checked }) });
        moi.pseudo = pseudo.value.trim(); moi.classement = cl.checked ? 1 : 0;
        msgP.className = "ok"; msgP.textContent = "Enregistré ✓";
      } catch (e) { msgP.className = "erreur"; msgP.textContent = e.message; }
    });
    const formD = sectionMesDonnees();
    vider(form, formP, formD);
    if (CONFIG.pronote_perso) sectionPronoteCompte().then(z => { if (z && location.hash.startsWith("#/compte")) main.insertBefore(z, formP); }).catch(() => {});
    pronote().then(p => {
      if (!p || !(p.groupes || []).length || !location.hash.startsWith("#/compte")) return;
      const cases = p.groupes.map((g, i) => {
        const c = el("input", { id: "g" + i, type: "checkbox", value: g });
        c.checked = (p.mes_groupes || []).includes(g);
        return el("div", { class: "champ case" }, c, el("label", { for: "g" + i, text: g }));
      });
      const msgG = el("p", { role: "status" });
      const formG = el("form", { class: "form" },
        el("h2", { text: "🗓️ Mes groupes" }),
        el("p", { class: "vide", text: "L'agenda n'affiche que les cours et devoirs de tes groupes (plus ceux de toute la classe). Ne coche rien pour tout voir." }),
        cases, el("button", { class: "btn", type: "submit", text: "Enregistrer" }), msgG);
      formG.addEventListener("submit", async ev => {
        ev.preventDefault();
        const choix = [...formG.querySelectorAll("input:checked")].map(c => c.value);
        try {
          await api("moi/groupes", { method: "POST", body: JSON.stringify({ groupes: choix }) });
          cachePronote = null;
          msgG.className = "ok"; msgG.textContent = "Enregistré ✓";
        } catch (e) { msgG.className = "erreur"; msgG.textContent = e.message; }
      });
      main.insertBefore(formG, formD);
    });
  }

  // ---------- admin
  function onglets(actif) {
    const o = [["demandes", "Demandes"], ["commentaires", "Commentaires"], ["comptes", "Comptes"], ["fiches", "Fiches"], ["stats", "Stats"], ["reglages", "Annonces & contrôles"], ["journal", "Journal"]];
    return el("nav", { class: "seg onglets", "aria-label": "Admin" },
      o.map(([k, n]) => el("a", { href: "#/admin/" + k, "aria-current": k === actif ? "page" : null, text: n })));
  }

  function dateHeure(ts) {
    return ts ? new Date(ts * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais";
  }

  function afficherMdp(zone, username, mdp) {
    zone.replaceChildren(el("div", { class: "encadre attention" },
      el("strong", { text: `Mot de passe de ${username} (affiché une seule fois)` }),
      el("p", {}, el("code", { class: "mdp", text: mdp })),
      el("p", { text: "Transmets-le en main propre, il pourra le changer dans « Mon compte »." })));
  }

  async function pageAdmin(onglet, params) {
    titrer("Admin");
    if (onglet === "demandes") return adminDemandes(params);
    if (onglet === "commentaires") return adminCommentaires();
    if (onglet === "fiches") return adminFiches(params);
    if (onglet === "journal") return adminJournal();
    if (onglet === "stats") return adminStats();
    if (onglet === "reglages") return adminReglages(params);
    return adminComptes();
  }

  async function adminComptes() {
    const { comptes } = await api("admin/comptes");
    const zoneMdp = el("div", { "aria-live": "polite" });
    const msg = el("p", { class: "erreur", role: "alert" });
    const action = async (u, corps, suppr) => {
      msg.textContent = "";
      try {
        const r = await api(`admin/comptes/${encodeURIComponent(u)}${suppr ? "/supprimer" : ""}`, { method: "POST", body: JSON.stringify(corps) });
        await adminComptes();
        if (r.mot_de_passe) afficherMdp(document.getElementById("zone-mdp"), u, r.mot_de_passe);
      } catch (e) { msg.textContent = e.message; }
    };
    const lignes = comptes.map(c => el("li", { class: "compte" + (c.actif ? "" : " inactif") },
      el("div", {}, el("strong", { text: c.nom }), " ", el("code", { text: c.username }),
        el("span", { class: "badge " + (c.role === "admin" ? "def" : ""), text: c.role }),
        c.actif ? null : el("span", { class: "badge hors", text: "désactivé" }),
        el("div", { class: "vide", text: "Dernière connexion : " + dateHeure(c.derniere_connexion) })),
      el("div", { class: "boutons" },
        el("button", { type: "button", class: "btn secondaire petit", text: c.actif ? "Désactiver" : "Activer", onclick: () => action(c.username, { actif: !c.actif }) }),
        el("button", { type: "button", class: "btn secondaire petit", text: c.role === "admin" ? "Passer lecteur" : "Passer admin", onclick: () => action(c.username, { role: c.role === "admin" ? "lecteur" : "admin" }) }),
        el("button", { type: "button", class: "btn secondaire petit", text: "Nouveau mot de passe", onclick: () => { if (confirm(`Générer un nouveau mot de passe pour ${c.username} ? Ses sessions seront fermées.`)) action(c.username, { reinitialiser_mdp: true }); } }),
        el("button", { type: "button", class: "btn danger petit", text: "Supprimer", onclick: () => { if (confirm(`Supprimer définitivement le compte ${c.username} ?`)) action(c.username, {}, true); } }))));
    const u = el("input", { id: "nu", required: true, autocapitalize: "none", pattern: "[a-z0-9_.\\-]{2,32}", placeholder: "prenom.nom" });
    const nom = el("input", { id: "nn", required: true, placeholder: "Prénom Nom" });
    const role = el("select", { id: "nr" }, el("option", { value: "lecteur", text: "Lecteur" }), el("option", { value: "admin", text: "Admin" }));
    const form = el("form", { class: "form large" }, el("h2", { text: "Créer un compte" }),
      el("label", { for: "nu", text: "Identifiant" }), u,
      el("label", { for: "nn", text: "Nom affiché" }), nom,
      el("label", { for: "nr", text: "Rôle" }), role,
      el("p", { class: "vide", text: "Un mot de passe solide est généré automatiquement." }),
      el("button", { class: "btn", type: "submit", text: "Créer" }));
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = "";
      try {
        const r = await api("admin/comptes", { method: "POST", body: JSON.stringify({ username: u.value, nom: nom.value, role: role.value }) });
        const nomU = u.value.trim().toLowerCase();
        await adminComptes();
        afficherMdp(document.getElementById("zone-mdp"), nomU, r.mot_de_passe);
      } catch (e) { msg.textContent = e.message; }
    });
    const liste = el("textarea", { id: "imp", rows: "6", spellcheck: "false", placeholder: "Léa Martin\nTom Durand\nsam.k;Samira K.", "aria-describedby": "imp-aide" });
    const formImp = el("form", { class: "form large" }, el("h2", { text: "Importer une liste" }),
      el("label", { for: "imp", text: "Un élève par ligne" }),
      el("p", { class: "aide", id: "imp-aide", text: "« Prénom Nom » donne l'identifiant prenom.nom ; « identifiant;Nom » pour le choisir. Tu peux coller une colonne de tableur. Mots de passe générés automatiquement." }),
      liste, el("button", { class: "btn", type: "submit", text: "Créer les comptes" }));
    formImp.addEventListener("submit", async ev => {
      ev.preventDefault();
      msg.textContent = "";
      try {
        const r = await api("admin/import-comptes", { method: "POST", body: JSON.stringify({ texte: liste.value }) });
        await adminComptes();
        document.getElementById("zone-mdp").replaceChildren(tableauComptesCrees(r));
      } catch (e) { msg.textContent = e.message; }
    });
    zoneMdp.id = "zone-mdp";
    vider(el("h1", { text: "Administration" }), onglets("comptes"), msg, zoneMdp,
      el("ul", { class: "comptes" }, lignes), form, formImp);
  }

  const TRIS_FICHES = {
    ajout: ["Les plus récentes d'abord", (a, b) => (b.ajout || 0) - (a.ajout || 0) || b.maj.localeCompare(a.maj)],
    maj: ["Dernière modification", (a, b) => b.maj.localeCompare(a.maj) || (b.ajout || 0) - (a.ajout || 0)],
    matiere: ["Matière puis titre", (a, b) => (a.matiere + a.titre).localeCompare(b.matiere + b.titre, "fr", { numeric: true })],
  };
  async function adminFiches(params) {
    cacheFiches = null;
    const liste = await fiches();
    const { erreurs } = await api("erreurs");
    const tri = TRIS_FICHES[params && params.get("tri")] ? params.get("tri") : (local.lire("tri-fiches-admin", "ajout") in TRIS_FICHES ? local.lire("tri-fiches-admin", "ajout") : "ajout");
    const choix = el("select", { id: "tri-fiches", "aria-label": "Trier les fiches" },
      Object.entries(TRIS_FICHES).map(([k, [nom]]) => el("option", { value: k, text: nom, selected: k === tri })));
    choix.addEventListener("change", () => { local.ecrire("tri-fiches-admin", choix.value); location.hash = "#/admin/fiches?tri=" + choix.value; });
    const quand = ts => ts ? new Date(ts * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "";
    vider(el("h1", { text: "Administration" }), onglets("fiches"),
      el("div", { class: "outils" }, el("a", { class: "btn", href: "#/admin/fiche", text: "+ Nouvelle fiche" }),
        el("label", { class: "tri", for: "tri-fiches" }, "Trier : ", choix)),
      erreurs.length ? el("aside", { class: "encadre attention" }, el("strong", { text: `${erreurs.length} fiche(s) invalide(s), non affichée(s)` }),
        el("ul", {}, erreurs.map(e => el("li", { text: e })))) : null,
      el("ul", { class: "resultats" }, [...liste].sort(TRIS_FICHES[tri][1]).map(f =>
        el("li", {}, el("a", { href: "#/admin/fiche/" + encodeURIComponent(f.id) },
          el("strong", { text: f.titre }), el("span", { class: "badge genre", text: NOMS_GENRE[f.genre || "fiche"] }),
          el("div", { class: "extrait", text: [f.matiere, f.prof, f.chapitre, f.id].filter(Boolean).join(" · ") }),
          el("div", { class: "extrait vide", text: (f.ajout ? "Ajoutée le " + quand(f.ajout) : "") + (f.maj ? " · modifiée le " + dateFr(f.maj) : "") }))))));
  }

  async function adminJournal() {
    const { journal } = await api("admin/journal");
    vider(el("h1", { text: "Administration" }), onglets("journal"),
      el("div", { class: "table-wrap" }, el("table", {},
        el("thead", {}, el("tr", {}, ["Date", "Par", "Action", "Détail"].map(h => el("th", { scope: "col", text: h })))),
        el("tbody", {}, journal.map(j => el("tr", {}, [dateHeure(j.ts), j.auteur, j.action, j.cible].map(c => el("td", { text: c }))))))));
  }

  const MODELES_BLOCS = {
    titre: { type: "titre", texte: "Titre de section", niveau: 2 },
    paragraphe: { type: "paragraphe", texte: "Texte avec **gras** et `code`." },
    liste: { type: "liste", ordonnee: false, items: ["Point 1", "Point 2"] },
    definition: { type: "definition", terme: "Terme", texte: "Définition." },
    encadre: { type: "encadre", style: "astuce", titre: "", texte: "Astuce." },
    tableau: { type: "tableau", entetes: ["Colonne 1", "Colonne 2"], lignes: [["a", "b"]] },
    code: { type: "code", langage: "bash", texte: "commande" },
    image: { type: "image", fichier: "nom-image.png", alt: "Description de l'image", legende: "" },
    pdf: { type: "pdf", fichier: "document.pdf", titre: "Titre du document", legende: "" },
    quiz: { type: "quiz", questions: [{ question: "Question ?", choix: ["A", "B"], reponse: "Réponse." }] },
    flashcards: { type: "flashcards", titre: "", cartes: [{ recto: "Question", verso: "Réponse" }] },
    carte_mentale: { type: "carte_mentale", titre: "", racine: { texte: "Sujet", enfants: [{ texte: "Idée 1", enfants: [] }, { texte: "Idée 2", enfants: [] }] } },
    hors_cours: { type: "paragraphe", hors_cours: true, source: "D'où vient l'info", texte: "Info hors cours." },
  };

  async function pageEditeur(id) {
    titrer((id ? "Modifier" : "Nouvelle fiche"));
    let source, images = [];
    if (id) {
      const r = await api(`admin/fiches/${encodeURIComponent(id)}/source`);
      source = r.source; images = r.images;
    } else {
      source = JSON.stringify({ id: "matiere-prof-chapitre", titre: "Titre de la fiche", genre: "fiche", matiere: "Matière", prof: "", chapitre: "", bloc: "", tags: [], maj: new Date().toISOString().slice(0, 10), auteur: moi.nom, sources: ["Cours de …"], blocs: [MODELES_BLOCS.paragraphe] }, null, 2);
    }
    const zone = el("textarea", { id: "json", class: "editeur", spellcheck: "false", "aria-label": "Contenu JSON de la fiche" });
    zone.value = source;
    const msg = el("p", { role: "status" });
    const apercu = el("div", { class: "apercu fiche" });
    const message = el("input", { id: "msg", placeholder: "Ce que tu as changé (facultatif)" });
    const statut = (texte, ok) => { msg.className = ok ? "ok" : "erreur"; msg.textContent = texte; };
    const lire = () => { try { return JSON.parse(zone.value); } catch (e) { statut("JSON invalide : " + e.message); return null; } };

    const corps = el("div", { class: "corps-ed" });
    let modeVisuel = local.lire("editeur-mode", "visuel") === "visuel";
    const btnMode = el("button", { type: "button", class: "btn secondaire" });
    const afficherMode = () => {
      btnMode.textContent = modeVisuel ? "{ } Passer en JSON" : "🖊️ Passer en formulaire";
      if (modeVisuel) {
        const f = lire();
        if (!f) { modeVisuel = false; return afficherMode(); }
        corps.replaceChildren(editeurVisuel(f, () => { zone.value = JSON.stringify(f, null, 2); }));
      } else corps.replaceChildren(zone);
    };
    btnMode.addEventListener("click", () => { modeVisuel = !modeVisuel; local.ecrire("editeur-mode", modeVisuel ? "visuel" : "json"); afficherMode(); });
    const choixBloc = el("select", { "aria-label": "Type de bloc à ajouter" },
      Object.keys(MODELES_BLOCS).map(k => el("option", { value: k, text: k.replace("_", " ") })));
    const ajouterBloc = () => {
      const f = lire(); if (!f) return;
      if (!Array.isArray(f.blocs)) f.blocs = [];
      f.blocs.push(structuredClone(MODELES_BLOCS[choixBloc.value]));
      zone.value = JSON.stringify(f, null, 2);
      zone.scrollTop = zone.scrollHeight;
      if (modeVisuel) { afficherMode(); const d = corps.querySelectorAll(".bloc-ed"); if (d.length) d[d.length - 1].scrollIntoView({ block: "center" }); }
      statut("Bloc ajouté à la fin, modifie son texte.", true);
    };
    const valider = async () => {
      const f = lire(); if (!f) return null;
      try { await api("admin/fiches/valider", { method: "POST", body: JSON.stringify({ fiche: f }) }); statut("Fiche valide ✓", true); return f; }
      catch (e) { statut(e.message); return null; }
    };
    const voir = async () => {
      const f = await valider(); if (!f) return;
      apercu.replaceChildren(el("h1", { text: f.titre }), ...contenuFiche({ ...f, tags: f.tags || [], sources: f.sources || [] }).filter(Boolean));
      apercu.scrollIntoView({ behavior: "smooth" });
    };
    const enregistrer = async () => {
      const f = lire(); if (!f) return;
      statut("Envoi vers GitHub…", true);
      try {
        const r = await api("admin/fiches", { method: "POST", body: JSON.stringify({ fiche: f, message: message.value, nouvelle: !id }) });
        cacheFiches = null;
        statut(r.commit ? `Enregistré et publié ✓ (commit ${r.commit})` : "Aucun changement.", true);
        if (!id) location.hash = "#/admin/fiche/" + encodeURIComponent(f.id);
      } catch (e) { statut(e.message); }
    };
    const supprimer = async () => {
      if (!confirm(`Supprimer la fiche ${id} ? (récupérable dans l'historique GitHub)`)) return;
      try { await api(`admin/fiches/${encodeURIComponent(id)}/supprimer`, { method: "POST", body: "{}" }); cacheFiches = null; location.hash = "#/admin/fiches"; }
      catch (e) { statut(e.message); }
    };

    const fichierImg = el("input", { id: "img", type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf" });
    const envoyerImg = async () => {
      const file = fichierImg.files[0]; if (!file) return;
      const estPdf = /\.pdf$/i.test(file.name);
      if (!estPdf && file.size > 2 * 1024 * 1024) return statut("Image trop lourde (2 Mo max).");
      if (estPdf && file.size > 2.9 * 1024 * 1024) return statut("PDF trop lourd pour le panel (2,9 Mo max). Plus gros : demande à l'agent de la matière.");
      const data = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = ko; r.readAsDataURL(file); });
      statut("Envoi de l'image…", true);
      try {
        const r = await api(`admin/fiches/${encodeURIComponent(id)}/image`, { method: "POST", body: JSON.stringify({ nom: file.name, data }) });
        await pageEditeur(id);
        statut(estPdf ? `PDF « ${r.nom} » ajouté. Ajoute un bloc « pdf » avec le fichier ${r.nom}.` : `Image « ${r.nom} » ajoutée. Ajoute un bloc « image » avec le fichier ${r.nom}.`, true);
      } catch (e) { statut(e.message); }
    };
    const supprImg = async nom => {
      if (!confirm(`Supprimer l'image ${nom} ?`)) return;
      try { await api(`admin/fiches/${encodeURIComponent(id)}/image-supprimer`, { method: "POST", body: JSON.stringify({ nom }) }); await pageEditeur(id); }
      catch (e) { statut(e.message); }
    };
    fichierImg.addEventListener("change", envoyerImg);

    vider(el("div", { class: "fil" }, el("a", { href: "#/admin/fiches", text: "Admin" }), " › ", id || "Nouvelle fiche"),
      el("h1", { text: id ? "Modifier la fiche" : "Nouvelle fiche" }),
      el("p", { class: "vide" }, "Format décrit dans ", el("code", { text: "MODELE.md" }), ". Chaque enregistrement est publié sur GitHub (annulable avec l'historique)."),
      el("div", { class: "outils" }, btnMode, choixBloc, el("button", { type: "button", class: "btn secondaire", text: "+ Ajouter ce bloc", onclick: ajouterBloc })),
      corps,
      el("label", { for: "msg", class: "sr", text: "Message" }), message,
      el("div", { class: "outils" },
        el("button", { type: "button", class: "btn secondaire", text: "Vérifier", onclick: valider }),
        el("button", { type: "button", class: "btn secondaire", text: "Aperçu", onclick: voir }),
        el("button", { type: "button", class: "btn", text: "Enregistrer et publier", onclick: enregistrer }),
        id ? el("a", { class: "btn secondaire", href: "#/fiche/" + encodeURIComponent(id), text: "Voir sur le site" }) : null,
        id ? el("button", { type: "button", class: "btn danger", text: "Supprimer la fiche", onclick: supprimer }) : null),
      msg,
      id ? el("section", { class: "images" }, el("h2", { text: `Images et PDF (${images.filter(n => !/\.pdf$/.test(n)).length}/8 images, ${images.filter(n => /\.pdf$/.test(n)).length}/10 PDF)` }),
        el("ul", {}, images.map(n => el("li", {}, el("code", { text: n }), " ",
          el("button", { type: "button", class: "btn danger petit", text: "Supprimer", onclick: () => supprImg(n) })))),
        el("label", { for: "img", text: "Ajouter une image (2 Mo max) ou un PDF (2,9 Mo max ici)" }), fichierImg)
        : el("p", { class: "vide", text: "Enregistre la fiche une première fois pour pouvoir ajouter des images." }),
      apercu);
    afficherMode();
  }

  // à l'impression, on ouvre toutes les réponses du quiz
  window.addEventListener("beforeprint", () => {
    document.querySelectorAll(".quiz details").forEach(d => { d.dataset.etait = d.open ? "1" : ""; d.open = true; });
  });
  window.addEventListener("afterprint", () => {
    document.querySelectorAll(".quiz details").forEach(d => { d.open = d.dataset.etait === "1"; });
  });

  let invitationInstall = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); invitationInstall = e; });

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => { /* pas grave */ });
  }

  window.addEventListener("hashchange", rendre);
  // L'écran de chargement reste au moins DUREE_CHARGEUR ms à l'ouverture du site (pour qu'on le voie),
  // puis s'efface en fondu. Seulement au premier affichage : la navigation reste instantanée.
  const DUREE_CHARGEUR = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1600;
  const attendre = ms => new Promise(ok => setTimeout(ok, ms));
  Promise.all([
    fetch("api/config", { credentials: "same-origin" }).then(r => r.ok ? r.json() : null).catch(() => null),
    attendre(Math.max(0, DUREE_CHARGEUR - performance.now())),
  ]).then(async ([c]) => {
    const chargeur = main.querySelector(".chargeur");
    if (chargeur && DUREE_CHARGEUR) { chargeur.classList.add("sortie"); await attendre(350); }
    appliquerConfig(c);
    rendre();
  });
})();
