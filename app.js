(() => {
  // 1. Mobile Navigation Toggle
  const navToggle = document.querySelector(".nav-toggle");
  const nav = document.querySelector("#primary-nav");
  if (navToggle && nav) {
    navToggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", String(open));
    });
    nav.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => {
        nav.classList.remove("open");
        navToggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  // 2. Copy CNPJ button
  document.querySelectorAll(".btn-copy").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const val = btn.dataset.copy;
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        const orig = btn.textContent;
        btn.textContent = "Copiado!";
        setTimeout(() => { btn.textContent = orig; }, 1600);
      } catch {
        btn.textContent = val;
      }
    });
  });

  // 3. Tabs do Rider Técnico
  const tabBtns = document.querySelectorAll(".tab-btn");
  const tabPanels = document.querySelectorAll(".tab-panel");
  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabBtns.forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      tabPanels.forEach((p) => {
        p.classList.remove("active");
        p.hidden = true;
      });
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      const target = document.getElementById(btn.getAttribute("aria-controls"));
      if (target) {
        target.classList.add("active");
        target.hidden = false;
      }
    });
  });

  // Print Rider
  const btnPrint = document.getElementById("btn-print-rider");
  if (btnPrint) {
    btnPrint.addEventListener("click", () => window.print());
  }

  // Helpers para sincronização CSV do Google Sheets
  function replaceH2(str) {
    return (str || "").replace(/Hip[-\s]?Hop\s+nas\s+Escolas/gi, "H² nas Escolas");
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cur);
        cur = "";
      } else if (ch === "\n") {
        row.push(cur.replace(/\r$/, ""));
        rows.push(row);
        row = [];
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.length || row.length) {
      row.push(cur.replace(/\r$/, ""));
      rows.push(row);
    }
    return rows;
  }

  function mapSheetCsvToActions(csvText) {
    const rows = parseCsv(csvText);
    const headerIdx = rows.findIndex((r) => r.some((c) => c.trim() === "ID") && r.some((c) => c.trim().includes("Nome da Ação")));
    if (headerIdx < 0) return [];
    const offset = rows[headerIdx].findIndex((c) => c.trim() === "ID");
    const items = [];
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      const id = (r[offset] || "").trim();
      if (!id.startsWith("ACT-")) continue;
      const ano = (r[offset + 2] || "").trim();
      const fonte = (r[offset + 8] || "").trim();
      const mecanismo = (r[offset + 9] || "").trim();
      const fLow = fonte.toLowerCase();
      let catFonte = "Independente / Próprio";
      if (mecanismo.toLowerCase().includes("mei") || id === "ACT-058") {
        catFonte = "Contratação MEI / Empresa";
      } else if (fLow.includes("edital") || fLow.includes("pnab") || fLow.includes("lpg") || fLow.includes("verba")) {
        catFonte = "Edital / Fomento Público";
      } else if (fLow.includes("parceria") || fLow.includes("gratuito")) {
        catFonte = "Parceria Institucional";
      }
      const tagsRaw = (r[offset + 17] || "").replace(/,/g, " ").split(/\s+/).filter((t) => t.startsWith("#"));
      items.push({
        id,
        data: (r[offset + 1] || ano).trim(),
        ano,
        nome: replaceH2((r[offset + 3] || "").trim()),
        tipo: (r[offset + 4] || "").trim(),
        linguagem: (r[offset + 5] || "").trim(),
        formato: (r[offset + 6] || "").trim(),
        funcao: (r[offset + 7] || "").trim(),
        fonte,
        categoria_fonte: catFonte,
        mecanismo: replaceH2(mecanismo),
        parceiros: replaceH2((r[offset + 10] || "").trim()),
        territorio: (r[offset + 11] || "").trim(),
        publico: (r[offset + 12] || "").trim(),
        entrega: replaceH2((r[offset + 13] || "").trim()),
        impacto: replaceH2((r[offset + 14] || "").trim()),
        evidencia: (r[offset + 15] || "").trim(),
        link: (r[offset + 16] || "").trim(),
        tags: tagsRaw,
        resumo: replaceH2((r[offset + 18] || "").trim())
      });
    }
    return items;
  }

  // 4. Carregar Config (Hero Photo & Sync URL)
  async function loadConfig() {
    try {
      const res = await fetch("data/config.json", { cache: "no-store" });
      if (!res.ok) return null;
      const cfg = await res.json();
      if (cfg && cfg.hero) {
        const img = document.getElementById("hero-photo");
        const cap = document.getElementById("hero-caption");
        if (img && cfg.hero.photo) img.src = cfg.hero.photo;
        if (img && cfg.hero.alt) img.alt = cfg.hero.alt;
        if (cap && cfg.hero.caption) cap.textContent = cfg.hero.caption;
      }
      return cfg;
    } catch {
      return null;
    }
  }

  // 5. Carregar Dossiê para Editais (9+ slots dinâmicos)
  async function loadDossie() {
    const grid = document.getElementById("docs-grid");
    if (!grid) return;
    try {
      const res = await fetch("data/dossie.json", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      const activeSlots = (data.slots || []).filter((s) => s.ativo && s.url && s.titulo);
      grid.replaceChildren();
      if (!activeSlots.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = "Nenhum documento ativo no dossiê.";
        grid.appendChild(p);
        return;
      }
      activeSlots.forEach((doc) => {
        const a = document.createElement("a");
        a.className = "doc-card";
        a.href = doc.url;
        a.target = "_blank";
        a.rel = "noopener";

        const badge = document.createElement("span");
        badge.className = "doc-type";
        badge.textContent = doc.tipo || "PDF";

        const wrap = document.createElement("div");
        const st = document.createElement("strong");
        st.textContent = doc.titulo;
        const sp = document.createElement("span");
        sp.textContent = doc.descricao || "";

        wrap.append(st, sp);
        a.append(badge, wrap);
        grid.appendChild(a);
      });
    } catch {
      grid.textContent = "Não foi possível carregar os documentos do dossiê.";
    }
  }

  // 6. Explorador Interativo do Acervo (58+ ações)
  const tbody = document.getElementById("acervo-body");
  const countEl = document.getElementById("results-count");
  const fSearch = document.getElementById("f-search");
  const fFonte = document.getElementById("f-fonte");
  const fTipo = document.getElementById("f-tipo");
  const fTerritorio = document.getElementById("f-territorio");
  const fReset = document.getElementById("f-reset");

  const dialog = document.getElementById("acao-dialog");
  const dialogId = document.getElementById("dialog-id");
  const dialogTitle = document.getElementById("dialog-title");
  const dialogBody = document.getElementById("dialog-body");

  if (dialog && !("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => { pressedOutside = outside(e); });
    dialog.addEventListener("pointerup", (e) => { if (pressedOutside && outside(e)) dialog.close(); });
  }

  let allActions = [];

  function populateSelect(select, values) {
    if (!select) return;
    while (select.options.length > 1) select.remove(1);
    values.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = v;
      select.appendChild(opt);
    });
  }

  function openActionDialog(action) {
    if (!dialog) return;
    dialogId.textContent = `${action.id} · ${action.ano}`;
    dialogTitle.textContent = action.nome;

    const dl = document.createElement("dl");
    dl.className = "kv-list";

    const fields = [
      ["Data / Período", action.data],
      ["Tipo & Linguagem", [action.tipo, action.linguagem].filter(Boolean).join(" — ")],
      ["Função do Artista", action.funcao],
      ["Financiamento / Mecanismo", [action.fonte, action.mecanismo].filter(Boolean).join(" — ")],
      ["Parceiros / Coletivo", action.parceiros],
      ["Território", action.territorio],
      ["Público / Entrega", [action.publico, action.entrega].filter(Boolean).join(" · ")],
      ["Desdobramentos & Impacto", action.impacto],
      ["Evidência / Resumo", [action.evidencia, action.resumo].filter(Boolean).join(": ")]
    ].filter(([, val]) => Boolean(val && val.trim()));

    fields.forEach(([label, val]) => {
      const wrap = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = val;
      wrap.append(dt, dd);
      dl.appendChild(wrap);
    });

    dialogBody.replaceChildren(dl);

    if (action.link) {
      const linksWrap = document.createElement("div");
      linksWrap.className = "case-links";
      action.link.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).forEach((rawUrl, idx) => {
        const mdMatch = rawUrl.match(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/);
        const url = mdMatch ? mdMatch[2] : rawUrl;
        const label = mdMatch ? mdMatch[1] : `Abrir comprovação ${idx > 0 ? idx + 1 : ""}`.trim();
        if (url.startsWith("http")) {
          const a = document.createElement("a");
          a.href = url;
          a.target = "_blank";
          a.rel = "noopener";
          a.textContent = `${label} ↗`;
          linksWrap.appendChild(a);
        }
      });
      if (linksWrap.childElementCount > 0) dialogBody.appendChild(linksWrap);
    }

    if (action.tags && action.tags.length) {
      const tagsDiv = document.createElement("div");
      tagsDiv.className = "dialog-tags";
      action.tags.forEach((t) => {
        const sp = document.createElement("span");
        sp.textContent = t;
        tagsDiv.appendChild(sp);
      });
      dialogBody.appendChild(tagsDiv);
    }

    dialog.showModal();
  }

  function renderRows(list) {
    tbody.replaceChildren();
    countEl.textContent = `Exibindo ${list.length} de ${allActions.length} ações catalogadas`;

    if (list.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 6;
      td.textContent = "Nenhuma ação encontrada com os filtros atuais.";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    list.forEach((item) => {
      const tr = document.createElement("tr");

      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = `${item.id} · ${item.ano}`;

      const tdNome = document.createElement("td");
      tdNome.textContent = item.nome;

      const tdTipo = document.createElement("td");
      tdTipo.textContent = item.tipo;

      const tdTerr = document.createElement("td");
      tdTerr.textContent = item.territorio;

      const tdFonte = document.createElement("td");
      tdFonte.textContent = item.categoria_fonte;

      const tdBtn = document.createElement("td");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-evidencia";
      btn.textContent = "Detalhes";
      btn.addEventListener("click", () => openActionDialog(item));
      tdBtn.appendChild(btn);

      tr.append(th, tdNome, tdTipo, tdTerr, tdFonte, tdBtn);
      tbody.appendChild(tr);
    });
  }

  function applyFilters() {
    const q = (fSearch.value || "").trim().toLowerCase();
    const fonte = fFonte.value;
    const tipo = fTipo.value;
    const terr = fTerritorio.value;

    const filtered = allActions.filter((item) => {
      if (fonte && item.categoria_fonte !== fonte) return false;
      if (tipo && item.tipo !== tipo) return false;
      if (terr && item.territorio !== terr) return false;
      if (q) {
        const hay = [
          item.id, item.ano, item.nome, item.tipo, item.parceiros,
          item.territorio, item.mecanismo, item.resumo, ...(item.tags || [])
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    renderRows(filtered);
  }

  async function init() {
    const [cfg] = await Promise.all([loadConfig(), loadDossie()]);
    let actions = [];

    // Se houver link CSV do Google Sheets configurado, tenta buscar ao vivo
    const sheetUrl = cfg && cfg.sync && cfg.sync.googleSheetCsvUrl ? cfg.sync.googleSheetCsvUrl.trim() : "";
    if (sheetUrl) {
      try {
        const res = await fetch(sheetUrl);
        if (res.ok) {
          actions = mapSheetCsvToActions(await res.text());
        }
      } catch {
        // Fallback silencioso para catalogo.json local
      }
    }

    if (!actions.length) {
      try {
        const res = await fetch("data/catalogo.json", { cache: "no-store" });
        const data = await res.json();
        actions = data.acoes || [];
      } catch {
        countEl.textContent = "Erro ao carregar catálogo.";
        return;
      }
    }

    allActions = actions.slice().sort((a, b) => Number(b.ano) - Number(a.ano));
    populateSelect(fFonte, [...new Set(allActions.map((a) => a.categoria_fonte))].sort());
    populateSelect(fTipo, [...new Set(allActions.map((a) => a.tipo))].sort());
    populateSelect(fTerritorio, [...new Set(allActions.map((a) => a.territorio).filter(Boolean))].sort());
    renderRows(allActions);
  }

  [fSearch, fFonte, fTipo, fTerritorio].forEach((el) => {
    if (el) el.addEventListener("input", applyFilters);
  });

  if (fReset) {
    fReset.addEventListener("click", () => {
      fSearch.value = "";
      fFonte.value = "";
      fTipo.value = "";
      fTerritorio.value = "";
      applyFilters();
    });
  }

  init();
})();
