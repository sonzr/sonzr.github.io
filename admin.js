(() => {
  const VAULT_KEY = "sonzr_admin_vault_v2";
  const isLocalhost = ["localhost", "127.0.0.1"].includes(window.location.hostname);

  const lockScreen = document.getElementById("lock-screen");
  const lockStatus = document.getElementById("lock-status");
  const formPinUnlock = document.getElementById("form-pin-unlock");
  const formTokenLogin = document.getElementById("form-token-login");
  const localPreviewBox = document.getElementById("local-preview-box");
  const adminApp = document.getElementById("admin-app");
  const btnLogout = document.getElementById("btn-logout");
  const statusEl = document.getElementById("status-bar");

  let activeSession = { token: "", owner: "sonzr", repo: "sonzr.github.io", branch: "main", prefix: "", localOnly: false };
  let configData = { hero: { photo: "assets/img/sonzr-editorial.jpg", alt: "Son ZR", caption: "" }, sync: { googleSheetCsvUrl: "" } };
  let dossieData = { slots: [] };
  let catalogoData = { total: 0, acoes: [] };
  let pendingHeroBase64 = null;

  const setLockStatus = (msg, type = "") => {
    lockStatus.hidden = !msg;
    lockStatus.textContent = msg;
    lockStatus.className = `status-bar ${type}`.trim();
  };

  const setStatus = (msg, type = "") => {
    statusEl.textContent = msg;
    statusEl.className = `status-bar ${type}`.trim();
  };

  // --- CRYPTO (Web Crypto PBKDF2 + AES-GCM para proteger o Token com PIN) ---
  async function deriveKey(pin, salt) {
    const enc = new TextEncoder();
    const keyMat = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  function toB64(bytes) {
    let s = "";
    bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s);
  }

  function fromB64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function encryptVault(payloadObj, pin) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pin, salt);
    const plain = new TextEncoder().encode(JSON.stringify(payloadObj));
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
    return { salt: toB64(salt), iv: toB64(iv), data: toB64(cipher) };
  }

  async function decryptVault(vault, pin) {
    const key = await deriveKey(pin, fromB64(vault.salt));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(vault.iv) }, key, fromB64(vault.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  // --- VALIDAÇÃO REAL CONTRA A API DO GITHUB ---
  async function verifyGitHubWriteAccess(owner, repo, token) {
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json"
      }
    });
    if (res.status === 401) throw new Error("Token inválido ou expirado.");
    if (res.status === 404) throw new Error(`Repositório ${owner}/${repo} não encontrado ou sem acesso.`);
    if (!res.ok) throw new Error(`Falha ao validar no GitHub (HTTP ${res.status}).`);
    const repoInfo = await res.json();
    if (!repoInfo.permissions || !repoInfo.permissions.push) {
      throw new Error("Este token não tem permissão de escrita (push) neste repositório.");
    }
    return repoInfo;
  }

  function enterAdmin(session) {
    activeSession = session;
    document.getElementById("gh-owner").value = session.owner || "sonzr";
    document.getElementById("gh-repo").value = session.repo || "sonzr.github.io";
    document.getElementById("gh-branch").value = session.branch || "main";
    document.getElementById("gh-path-prefix").value = session.prefix || "";

    lockScreen.hidden = true;
    adminApp.hidden = false;
    btnLogout.hidden = false;
    loadAll();
  }

  function lockAdmin() {
    activeSession = { token: "", owner: "sonzr", repo: "sonzr.github.io", branch: "main", prefix: "", localOnly: false };
    adminApp.hidden = true;
    btnLogout.hidden = true;
    lockScreen.hidden = false;
    document.getElementById("unlock-pin").value = "";
    document.getElementById("login-token").value = "";
    document.getElementById("login-pin").value = "";
    setLockStatus("");
    initLockView();
  }

  function initLockView() {
    const savedVault = localStorage.getItem(VAULT_KEY);
    if (savedVault) {
      formPinUnlock.hidden = false;
      formTokenLogin.hidden = true;
      document.getElementById("lock-desc").textContent = "Digite seu PIN pessoal para descriptografar o acesso salvo neste aparelho.";
    } else {
      formPinUnlock.hidden = true;
      formTokenLogin.hidden = false;
      document.getElementById("lock-desc").textContent = "Apenas o proprietário do repositório GitHub consegue entrar e publicar alterações. O token é validado diretamente nos servidores do GitHub.";
    }
    localPreviewBox.hidden = !isLocalhost;
  }

  btnLogout.addEventListener("click", lockAdmin);

  document.getElementById("btn-switch-token").addEventListener("click", () => {
    formPinUnlock.hidden = true;
    formTokenLogin.hidden = false;
    setLockStatus("");
  });

  document.getElementById("btn-local-mode").addEventListener("click", () => {
    if (!isLocalhost) return;
    enterAdmin({ token: "", owner: "sonzr", repo: "sonzr.github.io", branch: "main", prefix: "", localOnly: true });
  });

  formTokenLogin.addEventListener("submit", async (e) => {
    e.preventDefault();
    const owner = document.getElementById("login-owner").value.trim();
    const repo = document.getElementById("login-repo").value.trim();
    const token = document.getElementById("login-token").value.trim();
    const pin = document.getElementById("login-pin").value.trim();
    try {
      setLockStatus("Validando credenciais no GitHub...");
      await verifyGitHubWriteAccess(owner, repo, token);
      const session = { owner, repo, token, branch: "main", prefix: "", localOnly: false };
      const vault = await encryptVault(session, pin);
      localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
      setLockStatus("");
      enterAdmin(session);
    } catch (err) {
      setLockStatus(err.message, "err");
    }
  });

  formPinUnlock.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = document.getElementById("unlock-pin").value.trim();
    try {
      const vault = JSON.parse(localStorage.getItem(VAULT_KEY) || "null");
      if (!vault) throw new Error("Nenhum cofre salvo neste aparelho.");
      setLockStatus("Verificando PIN e validando acesso no GitHub...");
      const session = await decryptVault(vault, pin);
      await verifyGitHubWriteAccess(session.owner, session.repo, session.token);
      setLockStatus("");
      enterAdmin(session);
    } catch (err) {
      setLockStatus(err.name === "OperationError" ? "PIN incorreto." : err.message, "err");
    }
  });

  document.getElementById("btn-clear-vault").addEventListener("click", () => {
    localStorage.removeItem(VAULT_KEY);
    setStatus("PIN e token removidos deste aparelho. Na próxima entrada será necessário informar o GitHub Token.", "ok");
  });

  // --- TABS DO PAINEL ---
  const tabBtns = document.querySelectorAll(".tab-btn");
  const tabPanels = document.querySelectorAll(".tab-panel");
  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabBtns.forEach((b) => { b.classList.remove("active"); b.setAttribute("aria-selected", "false"); });
      tabPanels.forEach((p) => { p.classList.remove("active"); p.hidden = true; });
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      const target = document.getElementById(btn.getAttribute("aria-controls"));
      if (target) { target.classList.add("active"); target.hidden = false; }
    });
  });

  function downloadFile(filename, content, mime = "application/json") {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function githubPutFile(relPath, contentBase64, commitMsg) {
    const owner = document.getElementById("gh-owner").value.trim();
    const repo = document.getElementById("gh-repo").value.trim();
    const branch = document.getElementById("gh-branch").value.trim() || "main";
    const prefix = document.getElementById("gh-path-prefix").value.trim().replace(/^\/+|\/+$/g, "");
    if (!activeSession.token) {
      throw new Error("Você está em Modo Local. Para publicar direto no site, saia e entre com seu GitHub Token.");
    }
    const fullPath = prefix ? `${prefix}/${relPath}` : relPath;
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${fullPath}`;
    const headers = {
      Authorization: `Bearer ${activeSession.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    };

    let sha = undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    }

    const putRes = await fetch(apiUrl, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        message: commitMsg,
        content: contentBase64,
        branch,
        ...(sha ? { sha } : {})
      })
    });
    if (!putRes.ok) {
      const err = await putRes.json().catch(() => ({}));
      throw new Error(err.message || `Erro HTTP ${putRes.status}`);
    }
    return putRes.json();
  }

  function utf8ToBase64(str) {
    return toB64(new TextEncoder().encode(str));
  }

  // Config publish / download
  document.getElementById("btn-publish-config").addEventListener("click", async () => {
    try {
      configData.sync = configData.sync || {};
      configData.sync.googleSheetCsvUrl = document.getElementById("sheet-csv-url").value.trim();
      setStatus("Publicando data/config.json no GitHub...");
      await githubPutFile("data/config.json", utf8ToBase64(JSON.stringify(configData, null, 2)), "Atualizar configurações do portfólio");
      setStatus("data/config.json publicado com sucesso!", "ok");
    } catch (e) {
      setStatus(e.message, "err");
    }
  });

  document.getElementById("btn-dl-config").addEventListener("click", () => {
    configData.sync = configData.sync || {};
    configData.sync.googleSheetCsvUrl = document.getElementById("sheet-csv-url").value.trim();
    downloadFile("config.json", JSON.stringify(configData, null, 2));
  });

  // Hero Photo Resize & Preview
  const heroFile = document.getElementById("hero-file");
  const heroPreview = document.getElementById("hero-preview");
  const heroCaptionInput = document.getElementById("hero-caption-input");

  heroFile.addEventListener("change", () => {
    const file = heroFile.files && heroFile.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 960;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        heroPreview.src = dataUrl;
        pendingHeroBase64 = dataUrl.split(",")[1];
        setStatus(`Foto otimizada (${canvas.width}x${canvas.height}px) pronta para publicar.`, "ok");
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  document.getElementById("btn-publish-hero").addEventListener("click", async () => {
    try {
      configData.hero.caption = heroCaptionInput.value.trim();
      if (pendingHeroBase64) {
        setStatus("Enviando nova foto principal para o GitHub...");
        await githubPutFile("assets/img/sonzr-editorial.jpg", pendingHeroBase64, "Atualizar foto principal do portfólio");
        configData.hero.photo = `assets/img/sonzr-editorial.jpg?v=${Date.now()}`;
      }
      await githubPutFile("data/config.json", utf8ToBase64(JSON.stringify(configData, null, 2)), "Atualizar legenda e versão da foto principal");
      setStatus("Foto principal e legenda publicadas no GitHub!", "ok");
    } catch (e) {
      setStatus(e.message, "err");
    }
  });

  document.getElementById("btn-dl-hero").addEventListener("click", () => {
    if (!pendingHeroBase64) {
      setStatus("Selecione uma nova foto primeiro.", "err");
      return;
    }
    downloadFile("sonzr-editorial.jpg", new Blob([fromB64(pendingHeroBase64)], { type: "image/jpeg" }), "image/jpeg");
  });

  // Dossiê Slots (9+ sem limite)
  const slotsContainer = document.getElementById("slots-container");

  function renderSlots() {
    slotsContainer.replaceChildren();
    dossieData.slots.forEach((slot, idx) => {
      const card = document.createElement("div");
      card.className = "slot-item";

      const head = document.createElement("div");
      head.className = "slot-head";

      const chkLabel = document.createElement("label");
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = Boolean(slot.ativo);
      chk.addEventListener("change", () => { slot.ativo = chk.checked; });
      chkLabel.append(chk, document.createTextNode(` Slot ${idx + 1} (${slot.ativo ? "Visível no site" : "Reservado / Oculto"})`));

      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "btn-link";
      rmBtn.textContent = "Remover";
      rmBtn.addEventListener("click", () => {
        dossieData.slots.splice(idx, 1);
        renderSlots();
      });

      head.append(chkLabel, rmBtn);

      const grid = document.createElement("div");
      grid.className = "form-grid";

      const makeField = (labelText, value, onInput, full = false) => {
        const f = document.createElement("div");
        f.className = full ? "field form-full" : "field";
        const l = document.createElement("label");
        l.textContent = labelText;
        const inp = document.createElement("input");
        inp.type = "text";
        inp.value = value || "";
        inp.addEventListener("input", () => onInput(inp.value));
        f.append(l, inp);
        return { f, inp };
      };

      const fTitulo = makeField("Título do documento", slot.titulo, (v) => { slot.titulo = v; });
      const fTipo = makeField("Etiqueta (PDF, DRIVE, LINK)", slot.tipo, (v) => { slot.tipo = v.toUpperCase(); });
      const fDesc = makeField("Subtítulo / Descrição curta", slot.descricao, (v) => { slot.descricao = v; }, true);
      const fUrl = makeField("URL do arquivo (ou envie um PDF abaixo)", slot.url, (v) => { slot.url = v; }, true);

      const fUpload = document.createElement("div");
      fUpload.className = "field form-full";
      const lUp = document.createElement("label");
      lUp.textContent = "Enviar novo PDF direto para assets/docs/";
      const inpFile = document.createElement("input");
      inpFile.type = "file";
      inpFile.accept = ".pdf,image/*";
      inpFile.addEventListener("change", async () => {
        const file = inpFile.files && inpFile.files[0];
        if (!file) return;
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        try {
          setStatus(`Enviando ${safeName} para o GitHub...`);
          const base64 = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result).split(",")[1]);
            r.onerror = reject;
            r.readAsDataURL(file);
          });
          const relPath = `assets/docs/${safeName}`;
          await githubPutFile(relPath, base64, `Adicionar documento ao dossiê: ${safeName}`);
          slot.url = relPath;
          slot.ativo = true;
          fUrl.inp.value = relPath;
          chk.checked = true;
          setStatus(`Arquivo ${safeName} enviado! Clique em "Publicar Dossiê no GitHub" para atualizar a grade.`, "ok");
        } catch (e) {
          setStatus(e.message, "err");
        }
      });
      fUpload.append(lUp, inpFile);

      grid.append(fTitulo.f, fTipo.f, fDesc.f, fUrl.f, fUpload);
      card.append(head, grid);
      slotsContainer.appendChild(card);
    });
  }

  document.getElementById("btn-add-slot").addEventListener("click", () => {
    const next = dossieData.slots.length + 1;
    dossieData.slots.push({
      id: `doc-${String(next).padStart(2, "0")}`,
      ativo: true,
      tipo: "PDF",
      titulo: "",
      descricao: "",
      url: ""
    });
    renderSlots();
  });

  document.getElementById("btn-publish-dossie").addEventListener("click", async () => {
    try {
      setStatus("Publicando data/dossie.json no GitHub...");
      await githubPutFile("data/dossie.json", utf8ToBase64(JSON.stringify(dossieData, null, 2)), "Atualizar Dossiê para Editais");
      setStatus("Dossiê publicado com sucesso no GitHub!", "ok");
    } catch (e) {
      setStatus(e.message, "err");
    }
  });

  document.getElementById("btn-dl-dossie").addEventListener("click", () => {
    downloadFile("dossie.json", JSON.stringify(dossieData, null, 2));
  });

  // Acervo
  const acoesList = document.getElementById("adm-acoes-list");
  const totalAcoesEl = document.getElementById("adm-total-acoes");

  function computeNextActId() {
    let maxNum = 0;
    (catalogoData.acoes || []).forEach((a) => {
      const m = String(a.id || "").match(/ACT-(\d+)/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    });
    return `ACT-${String(maxNum + 1).padStart(3, "0")}`;
  }

  function renderAcoesList() {
    totalAcoesEl.textContent = String(catalogoData.acoes.length);
    document.getElementById("a-id").value = computeNextActId();
    acoesList.replaceChildren();
    catalogoData.acoes.slice().reverse().slice(0, 15).forEach((item) => {
      const row = document.createElement("div");
      row.className = "mini-list-row";
      const txt = document.createElement("span");
      txt.textContent = `${item.id} (${item.ano}) — ${item.nome} · ${item.territorio}`;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "btn-link";
      rm.textContent = "Excluir";
      rm.addEventListener("click", () => {
        catalogoData.acoes = catalogoData.acoes.filter((x) => x.id !== item.id);
        catalogoData.total = catalogoData.acoes.length;
        renderAcoesList();
      });
      row.append(txt, rm);
      acoesList.appendChild(row);
    });
  }

  document.getElementById("form-nova-acao").addEventListener("submit", (e) => {
    e.preventDefault();
    const catFonte = document.getElementById("a-fonte-cat").value;
    const nova = {
      id: document.getElementById("a-id").value.trim(),
      data: document.getElementById("a-data").value.trim() || document.getElementById("a-ano").value.trim(),
      ano: document.getElementById("a-ano").value.trim(),
      nome: document.getElementById("a-nome").value.trim(),
      tipo: document.getElementById("a-tipo").value.trim(),
      linguagem: "Cultura Hip-Hop",
      formato: "Presencial",
      funcao: document.getElementById("a-funcao").value.trim(),
      fonte: catFonte,
      categoria_fonte: catFonte,
      mecanismo: document.getElementById("a-mecanismo").value.trim(),
      parceiros: document.getElementById("a-parceiros").value.trim(),
      territorio: document.getElementById("a-territorio").value.trim(),
      publico: document.getElementById("a-publico").value.trim(),
      entrega: "",
      impacto: document.getElementById("a-impacto").value.trim(),
      evidencia: "Comprovação digital",
      link: document.getElementById("a-link").value.trim(),
      tags: [],
      resumo: document.getElementById("a-impacto").value.trim()
    };
    catalogoData.acoes.push(nova);
    catalogoData.total = catalogoData.acoes.length;
    e.target.reset();
    document.getElementById("a-ano").value = "2026";
    document.getElementById("a-territorio").value = "Itaboraí/RJ";
    renderAcoesList();
    setStatus(`Ação ${nova.id} adicionada à lista! Clique em "Publicar Catálogo no GitHub" para salvar no site.`, "ok");
  });

  document.getElementById("btn-publish-catalogo").addEventListener("click", async () => {
    try {
      setStatus("Publicando data/catalogo.json no GitHub...");
      await githubPutFile("data/catalogo.json", utf8ToBase64(JSON.stringify(catalogoData, null, 2)), `Atualizar catálogo (${catalogoData.total} ações)`);
      setStatus("Catálogo publicado com sucesso no GitHub!", "ok");
    } catch (e) {
      setStatus(e.message, "err");
    }
  });

  document.getElementById("btn-dl-catalogo").addEventListener("click", () => {
    downloadFile("catalogo.json", JSON.stringify(catalogoData, null, 2));
  });

  async function loadAll() {
    try {
      const [cRes, dRes, catRes] = await Promise.all([
        fetch("data/config.json", { cache: "no-store" }),
        fetch("data/dossie.json", { cache: "no-store" }),
        fetch("data/catalogo.json", { cache: "no-store" })
      ]);
      if (cRes.ok) configData = await cRes.json();
      if (dRes.ok) dossieData = await dRes.json();
      if (catRes.ok) catalogoData = await catRes.json();

      document.getElementById("sheet-csv-url").value = (configData.sync && configData.sync.googleSheetCsvUrl) || "";
      heroCaptionInput.value = (configData.hero && configData.hero.caption) || "";
      if (configData.hero && configData.hero.photo) heroPreview.src = configData.hero.photo;

      renderSlots();
      renderAcoesList();
      const modeTxt = activeSession.localOnly ? "Modo Local (download JSON)" : `Autenticado no GitHub (${activeSession.owner}/${activeSession.repo})`;
      setStatus(`${modeTxt} · ${dossieData.slots.length} slots no dossiê e ${catalogoData.acoes.length} ações no acervo.`, "ok");
    } catch {
      setStatus("Erro ao carregar os JSONs locais.", "err");
    }
  }

  initLockView();
})();
