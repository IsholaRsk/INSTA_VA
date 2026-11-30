const STORAGE_KEY = "savedTargets";
const PROXY_STORAGE_KEY = "savedProxies";
const PROXY_SETTINGS_KEY = "proxySettings";
const PROXY_MIGRATION_FLAG = "proxiesMigrated";
const MAX_SAVED_TARGETS = 50;
const MAX_TARGET_DURATION_DAYS = 365;
const DEFAULT_TARGET_DAYS = 7;
const DEFAULT_VISIT_INTERVAL_MS = 2500;
const DAILY_JOURNAL_KEY = "dailyClicks";
const DAILY_JOURNAL_KEEP_DAYS = 40;
const TRAFFIC_POLICY_KEY = "trafficPolicy";
const TRAFFIC_STATS_KEY = "trafficStats";
// Réserve utilisée tant qu'aucune visite n'a été mesurée (~1 Mo par visite une
// fois images, vidéos et polices bloquées).
const DEFAULT_VISIT_RESERVE_BYTES = 1_000_000;
// Plage d'identifiants réservée aux règles DNR du bot (500 règles maximum).
const TRAFFIC_RULE_ID_BASE = 1000;
const PROXY_RECOVERY_KEY = "temporaryProxyRecovery";
const PROXY_AUTH_SESSION_KEY = "temporaryProxyAuth";
// Pause entre deux clics d'une même série : courte et variable. Aucun écart
// imposé, aucun plafond quotidien (directive utilisateur).
const MIN_SCHEDULE_INTERVAL_MS = 2500;
const DAY_MS = 24 * 60 * 60 * 1000;
const VIEWPORT = { width: 1280, height: 800 };
const REDIRECT_QUIET_MS = 2500;
const REDIRECT_MAX_WAIT_MS = 15000;
const MIN_OCR_CONFIDENCE = 45;
const OCR_ASSET_BASE = "vendor/";

const Traffic = globalThis.InstaVATraffic;
if (!Traffic) throw new Error("Le module traffic.js n’a pas été chargé.");
const { buildBlockPolicy, summarizeSavings, formatBytes, parseMegabyteLimit, evaluateTrafficBudget, evaluateRedirectUnwrap } = Traffic;

const Utils = globalThis.InstaVAUtils;
if (!Utils) throw new Error("Le module bot-utils.js n’a pas été chargé.");
const {
  MAX_CONSECUTIVE_FAILURES,
  MAX_TARGET_VISITS,
  MIN_VISITS_PER_DAY,
  MAX_INTERVAL_DAYS,
  normalizeTargetMode,
  parseTargetVisits,
  parseTargetDays,
  executionBounds,
  dailyMinimumVisits,
  buildDailyRunTimes,
  fitVisitsToRate,
  dayKey,
  pruneDailyJournal,
  dailyClickTarget,
  planVisits,
  nextVisitDelayMs,
  normalizeLinkLabel: normalizeLinkLabelText,
  isSensitiveLabel,
  describeTargetPlan,
  validateProxyEntry,
  proxySignature,
  proxyGatewayHint,
  parseProxyLine,
  parseProxyLines,
  proxyEndpoint,
  proxyLabel,
  proxyCredentialsLine,
  maskUsername,
  pickProxy,
  applyProxyOutcome,
  sanitizeSavedProxy,
  sanitizeProxySettings,
  normalizeOcrLanguage,
  buildOcrWorkerOptions,
} = Utils;

const $ = (id) => document.getElementById(id);
const targetListNode = $("targetList");
const emptyTargetsNode = $("emptyTargets");
const selectionSummaryNode = $("selectionSummary");
const targetForm = $("targetForm");
const targetPseudoInput = $("targetPseudo");
const targetUrlInput = $("targetUrl");
const targetLinkLabelInput = $("targetLinkLabel");
const targetModeIntervalInput = $("targetModeInterval");
const targetModeGoalInput = $("targetModeGoal");
const targetExecutionCountLabel = $("targetExecutionCountLabel");
const targetDurationField = $("targetDurationField");
const targetModeHint = $("targetModeHint");
const targetExecutionCountInput = $("targetExecutionCount");
const targetDurationWeeksInput = $("targetDurationWeeks");
const commonExecutionCountInput = $("commonExecutionCount");
const commonDurationWeeksInput = $("commonDurationWeeks");
const useRotatingProxyInput = $("useRotatingProxy");
const proxyRotationModeInput = $("proxyRotationMode");
const autoDisableProxyInput = $("autoDisableProxy");
const proxyListNode = $("proxyList");
const emptyProxiesNode = $("emptyProxies");
const proxySummaryNode = $("proxySummary");
const clearProxiesButton = $("clearProxies");
const proxyForm = $("proxyForm");
const proxyFormTitle = $("proxyFormTitle");
const proxyHostInput = $("proxyHost");
const proxyPortInput = $("proxyPort");
const proxySchemeInput = $("proxyScheme");
const proxyUsernameInput = $("proxyUsername");
const proxyPasswordInput = $("proxyPassword");
const saveProxyButton = $("saveProxy");
const cancelProxyEditButton = $("cancelProxyEdit");
const proxyFormFeedbackNode = $("proxyFormFeedback");
const proxyImportForm = $("proxyImportForm");
const proxyImportLinesInput = $("proxyImportLines");
const proxyDefaultUsernameInput = $("proxyDefaultUsername");
const proxyDefaultPasswordInput = $("proxyDefaultPassword");
const importProxiesButton = $("importProxies");
const proxyImportFeedbackNode = $("proxyImportFeedback");
const formTitle = $("formTitle");
const saveTargetButton = $("saveTarget");
const cancelEditButton = $("cancelEdit");
const selectAllTargetsButton = $("selectAllTargets");
const clearSelectionButton = $("clearSelection");
const applyCountToAllButton = $("applyCountToAll");
const applyDurationToAllButton = $("applyDurationToAll");
const languageInput = $("ocrLanguage");
const ocrWorkerStatusNode = $("ocrWorkerStatus");
const confirmClicksInput = $("confirmClicks");
const trafficBlockImagesInput = $("trafficBlockImages");
const trafficBlockMediaInput = $("trafficBlockMedia");
const trafficBlockFontsInput = $("trafficBlockFonts");
const trafficBlockStylesInput = $("trafficBlockStyles");
const trafficBlockTrackersInput = $("trafficBlockTrackers");
const trafficStatsNode = $("trafficStats");
const trafficBlockFramesInput = $("trafficBlockFrames");
const reloadUnwrappedInput = $("reloadUnwrapped");
const trafficLimitMbInput = $("trafficLimitMb");
const resetTrafficStatsButton = $("resetTrafficStats");
const startButton = $("startButton");
const stopButton = $("stopButton");
const statusNode = $("status");
const currentUrlNode = $("currentUrl");
const screenPreview = $("screenPreview");
const previewEmpty = $("previewEmpty");
const ocrTextNode = $("ocrText");
const logNode = $("log");
const runConfigurationInputs = [
  targetPseudoInput,
  targetUrlInput,
  targetLinkLabelInput,
  targetExecutionCountInput,
  targetDurationWeeksInput,
  targetModeIntervalInput,
  targetModeGoalInput,
  commonExecutionCountInput,
  commonDurationWeeksInput,
  useRotatingProxyInput,
  proxyRotationModeInput,
  autoDisableProxyInput,
  proxyImportLinesInput,
  proxyDefaultUsernameInput,
  proxyDefaultPasswordInput,
  importProxiesButton,
  languageInput,
  confirmClicksInput,
];

let savedTargets = [];
let savedProxies = [];
let proxySettings = sanitizeProxySettings(null);
let selectedTargetIds = new Set();
let editingTargetId = null;
let editingProxyId = null;
let running = false;
let stopRequested = false;
let activeTabId = null;
let ocrWorker = null;
let ocrReadyPromise = null;
let ocrStartingLanguage = "";
let ocrWorkerState = "idle";
let loadedLanguage = "";

$("clearLog").addEventListener("click", () => logNode.replaceChildren());
proxyForm.addEventListener("submit", saveProxyFromForm);
proxyHostInput.addEventListener("paste", handleProxyHostPaste);
proxyImportForm.addEventListener("submit", importProxiesFromText);
clearProxiesButton.addEventListener("click", clearAllProxies);
cancelProxyEditButton.addEventListener("click", clearProxyForm);
useRotatingProxyInput.addEventListener("change", saveProxySettingsFromForm);
proxyRotationModeInput.addEventListener("change", saveProxySettingsFromForm);
autoDisableProxyInput.addEventListener("change", saveProxySettingsFromForm);
targetForm.addEventListener("submit", saveTargetFromForm);
targetModeIntervalInput.addEventListener("change", applyTargetModeToForm);
targetModeGoalInput.addEventListener("change", applyTargetModeToForm);
cancelEditButton.addEventListener("click", clearTargetForm);
selectAllTargetsButton.addEventListener("click", selectAllTargets);
clearSelectionButton.addEventListener("click", clearTargetSelection);
applyCountToAllButton.addEventListener("click", () => applyCommonValue("executionTarget"));
applyDurationToAllButton.addEventListener("click", () => applyCommonValue("durationDays"));
startButton.addEventListener("click", startRun);
bridgeConnectButton?.addEventListener("click", connectBridge);
bridgeDisconnectButton?.addEventListener("click", disconnectBridge);
// Une pression sur Entrée dans le mot de passe déclenche la connexion : sur un
// clavier de téléphone, viser le bouton est une source d'erreur.
bridgePasswordInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") { event.preventDefault(); connectBridge(); }
});
stopButton.addEventListener("click", () => {
  stopRequested = true;
  if (activeTabId !== null) chromeCall(chrome.tabs.remove, activeTabId).catch(() => {});
  setStatus("Arrêt demandé…");
  stopButton.disabled = true;
});
window.addEventListener("pagehide", () => {
  stopRequested = true;
  if (activeTabId !== null) chromeCall(chrome.tabs.remove, activeTabId).catch(() => {});
  chrome.runtime.sendMessage({ type: "restore-temporary-proxy" }).catch(() => {});
});

initializeTargets();
initializeTraffic();
initializeProxies();
initializeBridge();

/** Charge la politique de trafic enregistrée et affiche les octets mesurés. */
async function initializeTraffic() {
  try {
    const stored = await chrome.storage.local.get(TRAFFIC_POLICY_KEY);
    const saved = stored?.[TRAFFIC_POLICY_KEY];
    // Premier lancement : les cases HTML portent déjà les valeurs par défaut,
    // on ne les écrase pas avec une politique vide.
    if (saved && typeof saved === "object") applyTrafficPolicyToUi(saved);
  } catch {
    // Un stockage illisible laisse simplement les valeurs par défaut.
  }
  await renderTrafficStats();
}

async function initializeTargets() {
  setConfigurationDisabled(true);
  startButton.disabled = true;
  setStatus("Chargement des cibles enregistrées…");
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const stored = result?.[STORAGE_KEY];
    savedTargets = Array.isArray(stored) ? stored.map(sanitizeSavedTarget).filter(Boolean) : [];
    renderTargetList();
    setStatus(savedTargets.length ? `${savedTargets.length} cible(s) chargée(s).` : "Ajoute une cible pour commencer.");
  } catch (error) {
    savedTargets = [];
    renderTargetList();
    setStatus(`Impossible de charger le stockage local : ${error.message}`);
    addLog("Chargement des cibles échoué", error.message, true);
  } finally {
    setConfigurationDisabled(false);
    updateSelectionSummary();
  }
}

function sanitizeSavedTarget(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") return null;
  try {
    const pseudo = String(raw.pseudo || "").trim();
    const url = normalizeTargetUrl(String(raw.url || ""));
    const legacyClickStep = Array.isArray(raw.workflowSteps)
      ? raw.workflowSteps.find((step) => step?.type === "click-link")
      : null;
    const rawLinkLabel = [raw.linkLabel, raw.buttonLabel, legacyClickStep?.label, legacyClickStep?.linkLabel]
      .map((value) => String(value ?? "").trim())
      .find(Boolean) || "";
    const linkLabel = normalizeLinkLabelText(rawLinkLabel);
    const executionTarget = parseTargetVisits(raw.executionTarget);
    const mode = normalizeTargetMode(raw.mode);
    // La durée est exprimée en jours. Les anciennes fiches en semaines (<= 0.9.0)
    // sont converties : 1 semaine = 7 jours.
    const legacyDays = raw.durationWeeks != null
      ? Number(raw.durationWeeks) * 7
      : Number(raw.durationDays);
    const durationDays = parseTargetDays(legacyDays);
    if (!pseudo || pseudo.length > 60) return null;
    if (executionTarget === null) return null;
    if (!linkLabel.ok) return null;
    // La durée n'est conservée qu'en mode intervalle; en mode objectif elle est ignorée.
    if (mode === "interval" && durationDays === null) return null;
    return {
      id: raw.id,
      pseudo,
      url,
      linkLabel: linkLabel.label,
      mode,
      executionTarget,
      durationDays: mode === "interval" ? durationDays : DEFAULT_TARGET_DAYS,
    };
  } catch {
    return null;
  }
}

function renderTargetList() {
  targetListNode.replaceChildren();
  emptyTargetsNode.hidden = savedTargets.length > 0;
  for (const target of savedTargets) {
    const item = document.createElement("article");
    item.className = "target-item";
    const checkbox = document.createElement("input");
    checkbox.className = "target-select";
    checkbox.type = "checkbox";
    checkbox.checked = selectedTargetIds.has(target.id);
    checkbox.setAttribute("aria-label", `Sélectionner ${target.pseudo}`);
    const content = document.createElement("div");
    content.className = "target-content";
    const topLine = document.createElement("div");
    topLine.className = "target-topline";
    const pseudo = document.createElement("div");
    pseudo.className = "target-pseudo";
    pseudo.textContent = target.pseudo;
    const actions = document.createElement("div");
    actions.className = "target-actions";
    const editButton = document.createElement("button");
    editButton.className = "text-button";
    editButton.type = "button";
    editButton.textContent = "Modifier";
    editButton.addEventListener("click", () => editTarget(target.id));
    const deleteButton = document.createElement("button");
    deleteButton.className = "text-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Supprimer";
    deleteButton.addEventListener("click", () => deleteTarget(target.id));
    actions.append(editButton, deleteButton);
    topLine.append(pseudo, actions);

    const bounds = executionBounds(target.mode, target.executionTarget);
    const meta = document.createElement("p");
    meta.className = "target-meta";
    const modeLabel = target.mode === "goal" ? "Objectif" : "Intervalle";
    const linkText = target.linkLabel ? `« ${target.linkLabel} »` : "lien principal (libellé vide)";
    const planText = target.mode === "goal"
      ? `${target.executionTarget} visite(s) d’affilée, sans durée`
      : `${target.executionTarget} visite(s) enchaînées sur ${target.durationDays} jour(s) · ≥ ${MIN_VISITS_PER_DAY} clics/jour`;
    meta.textContent = `${target.url}\nLien à cliquer : ${linkText}\nMode ${modeLabel} : ${planText}`;
    content.append(topLine, meta);
    item.append(checkbox, content);
    if (checkbox.checked) item.classList.add("selected");
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedTargetIds.add(target.id);
      else selectedTargetIds.delete(target.id);
      item.classList.toggle("selected", checkbox.checked);
      updateSelectionSummary();
    });
    targetListNode.append(item);
  }
  selectAllTargetsButton.disabled = running || savedTargets.length === 0;
  clearSelectionButton.disabled = running || selectedTargetIds.size === 0;
  applyCountToAllButton.disabled = running || savedTargets.length === 0;
  applyDurationToAllButton.disabled = running || savedTargets.length === 0;
  updateSelectionSummary();
}

function updateSelectionSummary() {
  selectionSummaryNode.textContent = `${selectedTargetIds.size} sélectionnée(s) sur ${savedTargets.length}`;
  if (!running) startButton.disabled = selectedTargetIds.size === 0;
  clearSelectionButton.disabled = running || selectedTargetIds.size === 0;
}

function selectAllTargets() {
  if (running) return;
  selectedTargetIds = new Set(savedTargets.map((target) => target.id));
  renderTargetList();
}

function clearTargetSelection() {
  if (running) return;
  selectedTargetIds.clear();
  renderTargetList();
}

async function saveTargetFromForm(event) {
  event.preventDefault();
  if (running) return;

  const wasEditing = Boolean(editingTargetId);
  let target;
  try {
    target = readTargetForm();
    const duplicate = savedTargets.find((item) =>
      item.id !== editingTargetId && item.pseudo.toLocaleLowerCase("fr") === target.pseudo.toLocaleLowerCase("fr"));
    if (duplicate) throw new Error("Ce pseudo est déjà utilisé par une autre cible.");
    if (!editingTargetId && savedTargets.length >= MAX_SAVED_TARGETS) {
      throw new Error(`Maximum ${MAX_SAVED_TARGETS} cibles enregistrées.`);
    }
  } catch (error) {
    setStatus(error.message);
    return;
  }

  const nextTargets = editingTargetId
    ? savedTargets.map((item) => item.id === editingTargetId ? { ...item, ...target } : item)
    : [...savedTargets, { id: crypto.randomUUID(), ...target }];
  try {
    await persistTargets(nextTargets);
  } catch (error) {
    setStatus(`Échec de l’enregistrement local : ${error.message}`);
    addLog("Enregistrement de la cible échoué", error.message, true);
    return;
  }

  savedTargets = nextTargets;
  clearTargetForm();
  renderTargetList();
  setStatus(wasEditing ? "Cible mise à jour." : "Cible enregistrée localement.");
}

function readTargetForm() {
  const pseudo = targetPseudoInput.value.trim();
  if (!pseudo) throw new Error("Renseigne un pseudo ou nom de cible.");
  if (pseudo.length > 60) throw new Error("Le pseudo doit faire 60 caractères maximum.");
  const url = normalizeTargetUrl(targetUrlInput.value);
  // Libellé facultatif : vide = le bot clique le lien principal de la page.
  const linkLabel = normalizeLinkLabelText(targetLinkLabelInput.value);
  if (!linkLabel.ok) throw new Error(linkLabel.message);
  const mode = selectedTargetMode();
  const executionTarget = parseTargetVisits(targetExecutionCountInput.value);
  if (executionTarget === null) {
    throw new Error(`Nombre ${mode === "goal" ? "cible" : "visé"} invalide : saisis un entier positif (maximum ${MAX_TARGET_VISITS.toLocaleString("fr")}).`);
  }
  const durationDays = mode === "goal" ? DEFAULT_TARGET_DAYS : parseTargetDays(targetDurationWeeksInput.value);
  if (mode === "interval" && durationDays === null) {
    throw new Error(`Durée en jours invalide : saisis un entier entre 1 et ${MAX_TARGET_DURATION_DAYS}.`);
  }
  return { pseudo, url, linkLabel: linkLabel.label, mode, executionTarget, durationDays };
}

function selectedTargetMode() {
  return normalizeTargetMode(targetModeGoalInput.checked ? "goal" : "interval");
}

function setTargetMode(mode) {
  const normalized = normalizeTargetMode(mode);
  targetModeGoalInput.checked = normalized === "goal";
  targetModeIntervalInput.checked = normalized !== "goal";
  applyTargetModeToForm();
}

/** Le mode objectif n'a pas de durée : le champ est masqué et non requis. */
function applyTargetModeToForm() {
  const mode = selectedTargetMode();
  const isGoal = mode === "goal";
  targetDurationField.hidden = isGoal;
  targetDurationWeeksInput.disabled = isGoal || running;
  targetDurationWeeksInput.required = !isGoal;
  targetExecutionCountLabel.textContent = isGoal ? "Nombre cible" : "Nombre visé";
  targetExecutionCountInput.placeholder = isGoal ? "Ex. 500" : "Ex. 10";
  targetModeHint.textContent = isGoal
    ? "Le bot enchaîne exactement ce nombre de visites en une seule fois, sans durée ni étalement. Avec un libellé, il clique ce lien à chaque visite; sans libellé, il clique le lien principal de la page."
    : `Le nombre saisi est exécuté à l'identique sur la durée choisie (1 à ${MAX_TARGET_DURATION_DAYS} jours), clics enchaînés avec une pause courte, sans plafond quotidien. Au moins ${MIN_VISITS_PER_DAY} clics par jour : un nombre trop faible est relevé à ce minimum.`;
}

function readProxyForm() {
  const validation = validateProxyEntry({
    scheme: proxySchemeInput.value,
    host: proxyHostInput.value,
    port: proxyPortInput.value,
    username: proxyUsernameInput.value,
    password: proxyPasswordInput.value,
  });
  if (!validation.ok) throw new Error(validation.message);
  return validation.value;
}

async function persistProxies(proxies = savedProxies) {
  await chrome.storage.local.set({ [PROXY_STORAGE_KEY]: proxies });
}

async function persistProxySettings(settings = proxySettings) {
  proxySettings = sanitizeProxySettings(settings);
  await chrome.storage.local.set({ [PROXY_SETTINGS_KEY]: proxySettings });
}

async function initializeProxies() {
  try {
    const stored = await chrome.storage.local.get([PROXY_STORAGE_KEY, PROXY_SETTINGS_KEY, PROXY_MIGRATION_FLAG]);
    savedProxies = Array.isArray(stored?.[PROXY_STORAGE_KEY])
      ? stored[PROXY_STORAGE_KEY].map(sanitizeSavedProxy).filter(Boolean)
      : [];
    proxySettings = sanitizeProxySettings(stored?.[PROXY_SETTINGS_KEY]);
    // Récupère le tout premier proxy saisi dans l'ancien formulaire unique (v0.7.0).
    if (!stored?.[PROXY_MIGRATION_FLAG]) {
      const migrated = await migrateLegacyProxyForm();
      if (migrated) await persistProxies();
      await chrome.storage.local.set({ [PROXY_MIGRATION_FLAG]: true });
    }
    renderProxySettings();
    renderProxyList();
  } catch (error) {
    savedProxies = [];
    renderProxySettings();
    renderProxyList();
    addLog("Chargement des proxys échoué", error.message, true);
  }
}

/**
 * Les versions ≤ 0.7.0 ne conservaient qu'un seul jeu d'identifiants en stockage
 * de session. On le reprend une fois s'il est encore présent.
 */
async function migrateLegacyProxyForm() {
  try {
    const session = await chrome.storage.session.get(PROXY_AUTH_SESSION_KEY);
    const legacy = session?.[PROXY_AUTH_SESSION_KEY];
    if (!legacy) return false;
    const validation = validateProxyEntry({ ...legacy, scheme: legacy.scheme || "http" });
    if (!validation.ok) return false;
    if (savedProxies.some((proxy) => proxySignature(proxy) === proxySignature(validation.value))) return false;
    savedProxies.push(createProxyRecord(validation.value));
    return true;
  } catch {
    return false;
  }
}

function createProxyRecord(value) {
  return {
    id: crypto.randomUUID(),
    name: "",
    scheme: value.scheme,
    host: value.host,
    port: value.port,
    username: value.username,
    password: value.password,
    enabled: true,
    uses: 0,
    successes: 0,
    failures: 0,
    consecutiveFailures: 0,
    lastUsedAt: "",
    lastError: "",
    lastTestAt: "",
    lastTestIp: "",
    lastTestError: "",
    disabledReason: "",
    createdAt: new Date().toISOString(),
  };
}

function renderProxySettings() {
  useRotatingProxyInput.checked = proxySettings.useProxy;
  proxyRotationModeInput.value = proxySettings.mode;
  autoDisableProxyInput.checked = proxySettings.autoDisable;
}

function setProxyFeedback(element, message, tone = "ok") {
  if (!element) return;
  if (!message) {
    element.textContent = "";
    element.hidden = true;
    element.className = "import-feedback";
    return;
  }
  element.textContent = message;
  element.className = `import-feedback ${tone}`;
  element.hidden = false;
}

function renderProxyList() {
  proxyListNode.replaceChildren();
  emptyProxiesNode.hidden = savedProxies.length > 0;
  clearProxiesButton.hidden = savedProxies.length === 0;
  clearProxiesButton.disabled = running;
  proxySummaryNode.textContent = proxySummaryText();

  for (const proxy of savedProxies) {
    const item = document.createElement("article");
    item.className = "proxy-item";
    if (!proxy.enabled) item.classList.add("disabled");
    if (proxy.enabled && proxySettings.useProxy) item.classList.add("selected");
    if (proxy.id === editingProxyId) item.classList.add("editing");

    const main = document.createElement("div");
    main.className = "proxy-main";
    const enabledToggle = document.createElement("input");
    enabledToggle.type = "checkbox";
    enabledToggle.checked = proxy.enabled;
    enabledToggle.disabled = running;
    enabledToggle.setAttribute("aria-label", `Activer ${proxyLabel(proxy)}`);
    enabledToggle.addEventListener("change", () => toggleProxy(proxy.id, enabledToggle.checked));

    const body = document.createElement("div");
    body.className = "proxy-body";
    const topLine = document.createElement("div");
    topLine.className = "proxy-topline";
    const name = document.createElement("div");
    name.className = "proxy-name";
    const gwHint = !proxy.name ? proxyGatewayHint(proxy) : "";
    name.textContent = gwHint ? `${proxyLabel(proxy)} · ${gwHint}` : proxyLabel(proxy);
    const badge = document.createElement("span");
    badge.className = "proxy-badge";
    if (!proxy.enabled) {
      badge.classList.add("off");
      badge.textContent = proxy.disabledReason ? "désactivé" : "off";
    } else if (proxy.lastError) {
      badge.classList.add("warn");
      badge.textContent = `${proxy.consecutiveFailures} échec(s)`;
    } else if (proxy.uses > 0) {
      badge.classList.add("ok");
      badge.textContent = "utilisé";
    } else {
      badge.textContent = "prêt";
    }
    topLine.append(name, badge);

    const meta = document.createElement("p");
    meta.className = "proxy-meta";
    const endpoint = proxyEndpoint(proxy);
    const usage = `${proxy.uses} cycle(s) · ${proxy.successes} OK · ${proxy.failures} échec(s)`;
    const test = proxy.lastTestIp
      ? `Dernier test : IP ${proxy.lastTestIp}`
      : proxy.lastTestError
        ? `Dernier test échoué : ${proxy.lastTestError}`
        : "Jamais testé";
    const kind = proxy.ipKind
      ? InstaVAUtils.describeIpKind({ kind: proxy.ipKind, org: proxy.ipOrg, asn: proxy.ipAsn })
      : "Nature d’IP inconnue — lancez « Tester »";
    const identity = proxy.name ? `${endpoint} · ${maskUsername(proxy.username)}` : maskUsername(proxy.username);
    meta.textContent = [
      proxy.name ? endpoint : identity,
      kind,
      usage,
      test,
      proxy.disabledReason || (proxy.lastError ? `Dernière erreur : ${proxy.lastError}` : ""),
    ].filter(Boolean).join("\n");

    const actions = document.createElement("div");
    actions.className = "proxy-actions";
    actions.append(
      proxyActionButton("Modifier", () => editProxy(proxy.id)),
      proxyActionButton("Tester", () => testProxy(proxy.id)),
      proxyActionButton("Copier", () => copyProxy(proxy.id)),
      proxyActionButton("Supprimer", () => deleteProxy(proxy.id), !running),
    );

    body.append(topLine, meta, actions);
    main.append(enabledToggle, body);
    item.append(main);
    proxyListNode.append(item);
  }

  proxySummaryNode.textContent = proxySummaryText();
}

/** Récapitulatif : combien sont actifs et combien sont résidentiels. */
function proxySummaryText() {
  if (!savedProxies.length) return "Aucun proxy";
  const enabledCount = savedProxies.filter((proxy) => proxy.enabled).length;
  const residential = savedProxies.filter((proxy) => proxy.enabled && proxy.ipKind === "residential").length;
  const order = proxySettings.mode === "random" ? "au hasard" : "dans l’ordre";
  return `${enabledCount}/${savedProxies.length} actif(s) · ${residential} résidentiel(s) · ${order}`;
}

function proxyActionButton(label, handler, disabled = false) {
  const button = document.createElement("button");
  button.className = "text-button";
  button.type = "button";
  button.textContent = label;
  button.disabled = disabled || running;
  button.addEventListener("click", handler);
  return button;
}

function clearProxyForm() {
  editingProxyId = null;
  proxyForm.reset();
  proxySchemeInput.value = "http";
  proxyHostInput.value = "";
  proxyPortInput.value = "";
  proxyUsernameInput.value = "";
  proxyPasswordInput.value = "";
  proxyFormTitle.textContent = "Ajouter un proxy";
  saveProxyButton.textContent = "Ajouter à la liste";
  cancelProxyEditButton.hidden = true;
  setProxyFeedback(proxyFormFeedbackNode, "");
  renderProxyList();
}

function handleProxyHostPaste(event) {
  if (running) return;
  const pasted = String(event.clipboardData?.getData("text") || "").trim();
  if (!pasted) return;

  // Si l'utilisateur colle plusieurs lignes (ou des proxys séparés par , ou ;) dans « Hôte »,
  // on redirige automatiquement vers la zone « Import en masse » au lieu de tronquer les retours à la ligne.
  if (/[\r\n]/.test(pasted) || (pasted.indexOf(":") > 0 && /[,;]/.test(pasted) && parseProxyLines(pasted).entries.length > 1)) {
    event.preventDefault();
    proxyImportLinesInput.value = proxyImportLinesInput.value.trim()
      ? `${proxyImportLinesInput.value.trim()}\n${pasted}`
      : pasted;
    setProxyFeedback(proxyFormFeedbackNode, "");
    setProxyFeedback(proxyImportFeedbackNode, "Liste collée dans « Import en masse » : clique sur « Importer la liste ».", "warn");
    if (typeof proxyImportForm.scrollIntoView === "function") {
      proxyImportForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    proxyImportLinesInput.focus();
    return;
  }

  // Si une ligne complète (user:pass@host:port ou host:port:user:pass) est collée dans « Hôte »,
  // on remplit automatiquement tous les champs du formulaire.
  if (pasted.indexOf(":") > 0) {
    const parsed = parseProxyLine(pasted, { defaultScheme: proxySchemeInput.value || "http" });
    if (parsed.ok) {
      event.preventDefault();
      proxySchemeInput.value = parsed.value.scheme;
      proxyHostInput.value = parsed.value.host;
      proxyPortInput.value = String(parsed.value.port);
      proxyUsernameInput.value = parsed.value.username;
      proxyPasswordInput.value = parsed.value.password;
      setProxyFeedback(proxyFormFeedbackNode, "Ligne reconnue : clique sur « Ajouter à la liste ».", "ok");
    }
  }
}

async function clearAllProxies() {
  if (running || !savedProxies.length) return;
  if (!window.confirm(`Supprimer les ${savedProxies.length} proxy(s) de la liste ?`)) return;
  try {
    await persistProxies([]);
    savedProxies = [];
    if (editingProxyId) clearProxyForm();
    renderProxyList();
    setProxyFeedback(proxyImportFeedbackNode, "Liste vidée. Tu peux coller une nouvelle liste ci-dessus.", "ok");
    setStatus("Liste des proxys vidée.");
  } catch (error) {
    setProxyFeedback(proxyImportFeedbackNode, `Suppression impossible : ${error.message}`, "error");
    addLog("Vidage des proxys échoué", error.message, true);
  }
}

async function saveProxyFromForm(event) {
  event.preventDefault();
  if (running) return;
  let value;
  try {
    value = readProxyForm();
  } catch (error) {
    setProxyFeedback(proxyFormFeedbackNode, error.message, "error");
    setStatus(error.message);
    return;
  }

  const signature = proxySignature(value);
  const duplicate = savedProxies.find((proxy) => proxySignature(proxy) === signature && proxy.id !== editingProxyId);
  if (duplicate) {
    const message = `Ce proxy existe déjà dans la liste (${proxyLabel(duplicate)}).`;
    setProxyFeedback(proxyFormFeedbackNode, message, "warn");
    setStatus(message);
    return;
  }

  const isEditing = Boolean(editingProxyId);
  const nextProxies = isEditing
    ? savedProxies.map((proxy) => proxy.id === editingProxyId
      ? { ...proxy, ...value, enabled: true, disabledReason: "", consecutiveFailures: 0, lastError: "" }
      : proxy)
    : [...savedProxies, createProxyRecord(value)];

  try {
    await persistProxies(nextProxies);
  } catch (error) {
    setProxyFeedback(proxyFormFeedbackNode, `Enregistrement échoué : ${error.message}`, "error");
    addLog("Enregistrement du proxy échoué", error.message, true);
    return;
  }
  savedProxies = nextProxies;
  clearProxyForm();
  renderProxyList();
  const doneMessage = isEditing ? "Proxy mis à jour." : "✓ Proxy ajouté à la liste ci-dessus.";
  setProxyFeedback(proxyFormFeedbackNode, doneMessage, "ok");
  setStatus(isEditing ? "Proxy mis à jour." : "Proxy ajouté à la liste.");
  if (typeof proxyListNode.scrollIntoView === "function") {
    proxyListNode.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

async function importProxiesFromText(event) {
  event.preventDefault();
  if (running) return;
  const defaultUsername = proxyDefaultUsernameInput.value;
  const defaultPassword = proxyDefaultPasswordInput.value;
  const { entries, errors, duplicates: internalDuplicates } = parseProxyLines(proxyImportLinesInput.value, {
    defaultScheme: proxySchemeInput.value || "http",
    defaultUsername,
    defaultPassword,
  });

  if (!entries.length) {
    const errorMessage = errors.length
      ? `Aucun proxy importé (${errors.length} ligne(s) refusée(s)) — Ligne ${errors[0].line} : ${errors[0].message}`
      : "Colle au moins une ligne de proxy avant d’importer.";
    setProxyFeedback(proxyImportFeedbackNode, errorMessage, "error");
    setStatus(errorMessage);
    if (errors.length) addLog("Lignes ignorées", errors.map((error) => `Ligne ${error.line} : ${error.message}`).join("\n"), true);
    return;
  }

  const known = new Set(savedProxies.map(proxySignature));
  const additions = [];
  let duplicates = Number(internalDuplicates || 0);
  for (const entry of entries) {
    const signature = proxySignature(entry);
    if (known.has(signature)) {
      duplicates += 1;
      continue;
    }
    known.add(signature);
    additions.push(createProxyRecord(entry));
  }

  if (additions.length) {
    const nextProxies = [...savedProxies, ...additions];
    try {
      await persistProxies(nextProxies);
      savedProxies = nextProxies;
    } catch (error) {
      setProxyFeedback(proxyImportFeedbackNode, `Import échoué : ${error.message}`, "error");
      addLog("Import des proxys échoué", error.message, true);
      return;
    }
  }

  renderProxyList();
  const parts = [`${additions.length} proxy(s) importé(s)`];
  if (duplicates) parts.push(`${duplicates} doublon(s) ignoré(s)`);
  if (errors.length) parts.push(`${errors.length} ligne(s) invalide(s)`);
  const summary = `${parts.join(" · ")}.`;
  setStatus(summary);
  if (errors.length) addLog("Lignes ignorées", errors.map((error) => `Ligne ${error.line} : ${error.message}`).join("\n"), true);

  if (!additions.length) {
    setProxyFeedback(
      proxyImportFeedbackNode,
      `Ces ${duplicates} proxy(s) figurent déjà dans la liste ci-dessus (${summary})`,
      "warn",
    );
    if (typeof proxyListNode.scrollIntoView === "function") {
      proxyListNode.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    return;
  }

  proxyImportLinesInput.value = "";
  proxyDefaultPasswordInput.value = "";
  setProxyFeedback(
    proxyImportFeedbackNode,
    `✓ ${summary} Voir la liste ci-dessus.`,
    errors.length ? "warn" : "ok",
  );
  if (typeof proxyListNode.scrollIntoView === "function") {
    proxyListNode.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

async function toggleProxy(id, enabled) {
  if (running) return;
  const nextProxies = savedProxies.map((proxy) => proxy.id === id
    ? { ...proxy, enabled, disabledReason: "", consecutiveFailures: enabled ? 0 : proxy.consecutiveFailures }
    : proxy);
  try {
    await persistProxies(nextProxies);
  } catch (error) {
    addLog("Mise à jour du proxy échouée", error.message, true);
    return;
  }
  savedProxies = nextProxies;
  renderProxyList();
  setStatus(enabled ? "Proxy réactivé." : "Proxy désactivé; il sera ignoré par la rotation.");
}

function editProxy(id) {
  if (running) return;
  const proxy = savedProxies.find((item) => item.id === id);
  if (!proxy) return;
  editingProxyId = proxy.id;
  proxyHostInput.value = proxy.host;
  proxyPortInput.value = String(proxy.port);
  proxySchemeInput.value = proxy.scheme;
  proxyUsernameInput.value = proxy.username;
  proxyPasswordInput.value = proxy.password;
  proxyFormTitle.textContent = "Modifier le proxy";
  saveProxyButton.textContent = "Enregistrer les modifications";
  cancelProxyEditButton.hidden = false;
  proxyForm.scrollIntoView({ behavior: "smooth", block: "start" });
  proxyHostInput.focus();
  renderProxyList();
}

async function deleteProxy(id) {
  if (running) return;
  const proxy = savedProxies.find((item) => item.id === id);
  if (!proxy || !window.confirm(`Supprimer le proxy « ${proxyLabel(proxy)} » ?`)) return;
  const nextProxies = savedProxies.filter((item) => item.id !== id);
  try {
    await persistProxies(nextProxies);
    savedProxies = nextProxies;
    if (editingProxyId === id) clearProxyForm();
    renderProxyList();
    setStatus("Proxy supprimé.");
  } catch (error) {
    addLog("Suppression du proxy échouée", error.message, true);
  }
}

async function copyProxy(id) {
  const proxy = savedProxies.find((item) => item.id === id);
  if (!proxy) return;
  const line = proxyCredentialsLine(proxy);
  try {
    await navigator.clipboard.writeText(line);
    setStatus("Ligne host:port:user:pass copiée dans le presse-papiers.");
  } catch {
    setStatus(`Copie impossible; ligne du proxy : ${line}`);
  }
}

async function saveProxySettingsFromForm() {
  if (running) {
    renderProxySettings();
    return;
  }
  try {
    await persistProxySettings({
      ...proxySettings,
      useProxy: useRotatingProxyInput.checked,
      mode: proxyRotationModeInput.value,
      autoDisable: autoDisableProxyInput.checked,
    });
    renderProxyList();
    setStatus(proxySettings.useProxy
      ? "Rotation des proxys activée pour les prochains cycles."
      : "Rotation désactivée : le proxy Chrome existant sera utilisé.");
  } catch (error) {
    addLog("Réglages proxy non enregistrés", error.message, true);
  }
}

async function testProxy(id) {
  if (running) return;
  const proxy = savedProxies.find((item) => item.id === id);
  if (!proxy) return;
  setStatus(`Test du proxy ${proxyLabel(proxy)}…`);
  let recovery = null;
  const result = { ip: "", error: "" };
  try {
    const control = await chrome.proxy.settings.get({ incognito: false });
    if (!["controllable_by_this_extension", "controlled_by_this_extension"].includes(control.levelOfControl)) {
      throw new Error("Les paramètres proxy de Chrome sont contrôlés ailleurs.");
    }
    await chrome.storage.session.set({
      [PROXY_AUTH_SESSION_KEY]: {
        host: proxy.host,
        port: proxy.port,
        username: proxy.username,
        password: proxy.password,
      },
    });
    recovery = await activateRotatingProxy(proxy);
    const endpoint = `https://api.ipify.org?format=json&ts=${Date.now()}`;
    const response = await fetch(endpoint, { cache: "no-store" });
    if (!response.ok) throw new Error(`Le service de test a répondu ${response.status}.`);
    const text = (await response.text()).trim();
    let address = text;
    try {
      const parsed = JSON.parse(text);
      address = String(parsed?.ip || text);
    } catch { /* réponse texte simple */ }
    if (!address) throw new Error("Aucune adresse IP renvoyée.");
    result.ip = address.slice(0, 80);
    // Nature de l'adresse : c'est le premier critère que regarde un site
    // protégé, avant même l'empreinte du navigateur.
    try {
      const asnInfo = await lookupIpAsn(result.ip);
      result.ipKind = asnInfo.kind;
      result.ipOrg = asnInfo.org || "";
      result.ipProvider = asnInfo.provider || "";
      result.ipAsn = asnInfo.asn || null;
    } catch { /* annuaire injoignable : la nature reste inconnue, le test reste valide */ }
  } catch (error) {
    result.error = String(error.message || "Test impossible.").slice(0, 200);
  } finally {
    if (recovery) {
      try { await restoreRotatingProxy(recovery); } catch (error) { addLog("Restauration du proxy après test échouée", error.message, true); }
    }
    try { await chrome.storage.session.remove(PROXY_AUTH_SESSION_KEY); } catch { /* session déjà fermée */ }
    if (recovery) {
      const control = await chromeCall(chrome.proxy.settings.get, { incognito: false }).catch(() => null);
      if (control && !["controllable_by_this_extension", "controlled_by_this_extension"].includes(control.levelOfControl)) {
        result.error = "Proxy de test restauré, mais Chrome ne rend pas le contrôle à l’extension.";
      }
    }
  }

  const nextProxies = savedProxies.map((item) => item.id === id
    ? {
      ...item,
      lastTestAt: new Date().toISOString(),
      lastTestIp: result.ip,
      lastTestError: result.error,
      ipKind: result.ipKind || item.ipKind || "",
      ipOrg: result.ipOrg || item.ipOrg || "",
      ipAsn: result.ipAsn || item.ipAsn || null,
      ipCheckedAt: result.ipKind ? new Date().toISOString() : (item.ipCheckedAt || ""),
      enabled: result.ip ? true : item.enabled,
      disabledReason: result.ip ? "" : item.disabledReason,
    }
    : item);
  try { await persistProxies(nextProxies); } catch { /* statistique non bloquante */ }
  savedProxies = nextProxies;
  renderProxyList();
  if (result.ip) {
    const kindLabel = result.ipKind ? InstaVAUtils.describeIpKind({ kind: result.ipKind, org: result.ipOrg, asn: result.ipAsn, provider: result.ipProvider }) : "nature d’IP non identifiée";
    setStatus(`Proxy ${proxyLabel(proxy)} fonctionnel · IP de sortie ${result.ip} · ${kindLabel}.`);
    const warning = result.ipKind === "datacenter"
      ? "\nUn hébergeur est mal noté par les sites protégés : attendez-vous à des vérifications plus fréquentes qu’avec un résidentiel."
      : "";
    addLog(`${proxyLabel(proxy)} · test réussi`, `IP de sortie observée : ${result.ip}\n${kindLabel}${warning}`, result.ipKind === "datacenter");
  } else {
    setStatus(`Proxy ${proxyLabel(proxy)} en échec : ${result.error}`);
    addLog(`${proxyLabel(proxy)} · test échoué`, result.error, true);
  }
}

/**
 * Interroge un annuaire d'ASN avec repli (ipinfo puis ipwho, tous deux sans
 * clé). Renvoie toujours un objet : nature « inconnue » si personne ne répond,
 * pour ne jamais bloquer un test de proxy sur un service tiers.
 */
async function lookupIpAsn(ip) {
  const address = String(ip || "").trim();
  if (!address) return InstaVAUtils.classifyIp({});
  const services = [
    {
      url: `https://ipinfo.io/${encodeURIComponent(address)}/json`,
      read: (data) => {
        const org = String(data?.org || "");
        const match = /^AS(\d+)\s+(.*)$/i.exec(org.trim());
        if (match) return { asn: Number(match[1]), org: match[2] };
        return org ? { asn: null, org } : null;
      },
    },
    {
      url: `https://ipwho.is/${encodeURIComponent(address)}`,
      read: (data) => {
        if (!data || data.success === false) return null;
        const asn = Number(data?.connection?.asn);
        const org = String(data?.connection?.org || data?.connection?.isp || "").trim();
        return (Number.isFinite(asn) && asn > 0) || org ? { asn: Number.isFinite(asn) && asn > 0 ? asn : null, org } : null;
      },
    },
  ];
  for (const service of services) {
    try {
      const response = await fetch(service.url, { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (!response.ok) continue;
      const parsed = service.read(await response.json());
      if (parsed) return InstaVAUtils.classifyIp(parsed);
    } catch { /* service suivant */ }
  }
  return InstaVAUtils.classifyIp({});
}

function readInteger(raw, minimum, maximum, label) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label} doit être un entier entre ${minimum} et ${maximum}.`);
  }
  return value;
}

function normalizeTargetUrl(raw) {
  let value = String(raw || "").trim();
  if (!value) throw new Error("Renseigne une URL cible.");
  if (value.startsWith("//")) value = `https:${value}`;
  else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    if (!/^https?:\/\//i.test(value)) throw new Error("Seules les URL HTTP(S) sont acceptées.");
  } else value = `https://${value}`;
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error("URL cible invalide."); }
  if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error("Fournis une URL HTTP(S) valide, sans identifiants intégrés.");
  }
  return parsed.href;
}

async function persistTargets(targets = savedTargets) {
  await chrome.storage.local.set({ [STORAGE_KEY]: targets });
}

function editTarget(id) {
  if (running) return;
  const target = savedTargets.find((item) => item.id === id);
  if (!target) return;
  editingTargetId = target.id;
  targetPseudoInput.value = target.pseudo;
  targetUrlInput.value = target.url;
  targetLinkLabelInput.value = target.linkLabel;
  targetExecutionCountInput.value = String(target.executionTarget);
  targetDurationWeeksInput.value = String(target.durationDays);
  setTargetMode(target.mode);
  formTitle.textContent = "Modifier une cible";
  saveTargetButton.textContent = "Enregistrer les modifications";
  cancelEditButton.hidden = false;
  targetForm.scrollIntoView({ behavior: "smooth", block: "start" });
  targetPseudoInput.focus();
}

async function deleteTarget(id) {
  if (running) return;
  const target = savedTargets.find((item) => item.id === id);
  if (!target || !window.confirm(`Supprimer la cible « ${target.pseudo} » ?`)) return;
  const nextTargets = savedTargets.filter((item) => item.id !== id);
  try {
    await persistTargets(nextTargets);
    savedTargets = nextTargets;
    selectedTargetIds.delete(id);
    if (editingTargetId === id) clearTargetForm();
    renderTargetList();
    setStatus(`Cible « ${target.pseudo} » supprimée.`);
  } catch (error) {
    setStatus(`Échec de la suppression : ${error.message}`);
  }
}

function clearTargetForm() {
  editingTargetId = null;
  targetForm.reset();
  setTargetMode("interval");
  formTitle.textContent = "Ajouter une cible";
  saveTargetButton.textContent = "Enregistrer la cible";
  cancelEditButton.hidden = true;
}

async function applyCommonValue(field) {
  if (running) return;
  if (!savedTargets.length) {
    setStatus("Aucune cible à mettre à jour.");
    return;
  }
  const isCount = field === "executionTarget";
  try {
    let value;
    if (isCount) {
      value = parseTargetVisits(commonExecutionCountInput.value);
      if (value === null) throw new Error(`Nombre cible commun invalide : entier positif attendu (maximum ${MAX_TARGET_VISITS.toLocaleString("fr")}).`);
    } else {
      value = parseTargetDays(commonDurationWeeksInput.value);
      if (value === null) throw new Error(`Durée commune invalide : entier entre 1 et ${MAX_TARGET_DURATION_DAYS} attendu.`);
    }
    const nextTargets = savedTargets.map((target) => ({ ...target, [field]: value }));
    await persistTargets(nextTargets);
    savedTargets = nextTargets;
    if (editingTargetId) {
      const edited = savedTargets.find((target) => target.id === editingTargetId);
      if (edited) {
        if (isCount) targetExecutionCountInput.value = String(value);
        else targetDurationWeeksInput.value = String(value);
      }
    }
    renderTargetList();
    setStatus(isCount ? "Nombre cible appliqué à toutes les fiches." : "Durée appliquée à toutes les fiches.");
  } catch (error) {
    setStatus(`Échec de la mise à jour : ${error.message}`);
  }
}

async function startRun() {
  if (running) return;
  try { await restoreTemporaryProxyIfNeeded(); }
  catch (error) {
    setStatus(`Impossible de rétablir le proxy Chrome : ${error.message}`);
    return;
  }
  const selectedTargets = savedTargets.filter((target) => selectedTargetIds.has(target.id));
  if (!selectedTargets.length) {
    setStatus("Sélectionne au moins une cible enregistrée.");
    return;
  }

  let expectedVisits = 0;
  let proxyPool = null;
  try {
    for (const target of selectedTargets) {
      normalizeTargetUrl(target.url);
      const label = normalizeLinkLabelText(target.linkLabel);
      if (!label.ok) throw new Error(`Libellé du lien de « ${target.pseudo} » : ${label.message}`);
      if (parseTargetVisits(target.executionTarget) === null) {
        throw new Error(`Nombre de visites invalide pour « ${target.pseudo} » (entier positif, maximum ${MAX_TARGET_VISITS.toLocaleString("fr")}).`);
      }
      if (target.mode === "interval" && parseTargetDays(target.durationDays) === null) {
        throw new Error(`Durée invalide pour « ${target.pseudo} » (1 à ${MAX_TARGET_DURATION_DAYS} jours).`);
      }
      if (target.mode === "goal") {
        expectedVisits += target.executionTarget;
      } else {
        // Le mode intervalle tient au moins 100 clics/jour sur la durée choisie.
        expectedVisits += fitVisitsToRate(target.executionTarget, target.durationDays).count;
      }
    }
    // Aucun plafond de visites : on informe simplement pour les grosses sélections.
    if (expectedVisits > 500) {
      addLog("Sélection importante", `${expectedVisits.toLocaleString("fr")} visite(s) au total. Le panneau doit rester ouvert pendant toute la série; tu peux l’arrêter à tout moment.`);
    }
    if (proxySettings.useProxy) {
      const enabledProxies = savedProxies.filter((proxy) => proxy.enabled);
      // Une liste vide ne doit pas empêcher de travailler : on retombe sur le proxy Chrome.
      if (!enabledProxies.length) {
        addLog(
          "Aucun proxy actif",
          "La rotation est cochée mais la liste ne contient aucun proxy actif : les cycles utilisent le réglage proxy de Chrome.",
          savedProxies.length > 0,
        );
      }
      for (const proxy of enabledProxies) {
        const validation = validateProxyEntry(proxy);
        if (!validation.ok) throw new Error(`Proxy invalide (${proxyLabel(proxy)}) : ${validation.message}`);
      }
      if (enabledProxies.length) {
        proxyPool = {
          mode: proxySettings.mode,
          cursor: proxySettings.cursor,
          autoDisable: proxySettings.autoDisable,
          passes: Number(proxySettings.passes) || 0,
          // Cycles servis par passerelle : c'est ce compteur qui garantit que
          // toute la liste tourne, au lieu de resservir toujours la même entrée.
          usage: savedProxies.reduce((acc, proxy) => {
            const key = InstaVAUtils.proxyUsageKey(proxy);
            if (key) acc[key] = Number(proxy.cycles) || 0;
            return acc;
          }, {}),
          list: enabledProxies.map((proxy) => ({ ...proxy })),
        };
      }
    }
  } catch (error) {
    setStatus(error.message);
    return;
  }

  running = true;
  stopRequested = false;
  setConfigurationDisabled(true);
  startButton.disabled = true;
  stopButton.disabled = false;
  logNode.replaceChildren();
  ocrTextNode.textContent = "L’OCR local vérifiera le lien à cliquer pendant chaque cycle.";

  let totalFailures = 0;
  let totalBlocked = 0;
  let completedRuns = 0;
  let totalRuns = 0;
  const dailyJournal = await loadDailyJournal();
  try {
    if (proxyPool) {
      const proxyControl = await chrome.proxy.settings.get({ incognito: false });
      if (!["controllable_by_this_extension", "controlled_by_this_extension"].includes(proxyControl.levelOfControl)) {
        throw new Error("Les paramètres proxy de Chrome sont contrôlés ailleurs ou indisponibles; aucun onglet ne sera ouvert.");
      }
      addLog(
        "Proxys Webshare prêts",
        `${proxyPool.list.length} proxy(s) actif(s), rotation ${proxyPool.mode === "random" ? "au hasard" : "dans l’ordre"}. Un proxy différent est appliqué à chaque cycle; ${proxyPool.autoDisable ? `il est désactivé après ${MAX_CONSECUTIVE_FAILURES} échecs consécutifs` : "les échecs ne désactivent rien"}.`,
      );
    } else {
      await chrome.storage.session.remove(PROXY_AUTH_SESSION_KEY);
      addLog("Proxy Webshare désactivé", "Les cycles utiliseront le réglage proxy actuellement configuré dans Chrome.");
    }
    const focusedTabs = await chromeCall(chrome.tabs.query, { active: true, lastFocusedWindow: true });
    const windowId = focusedTabs[0]?.windowId;
    const startAt = Date.now();
    const plans = selectedTargets.map((target, order) => createTargetPlan(target, startAt, order));
    totalRuns = plans.reduce((sum, plan) => sum + plan.count, 0);
    for (const plan of plans) {
      addLog(`Planifiée · ${plan.target.pseudo}`, `${plan.count.toLocaleString("fr")} cycle(s) — ${describeTargetPlan({ ...plan.target, executionTarget: plan.count })}`);
    }

    while (!stopRequested) {
      const pending = plans
        .filter((plan) => plan.nextIndex < plan.count)
        .map((plan) => ({ plan, dueAt: getNextDueAt(plan) }))
        .sort((a, b) => a.dueAt - b.dueAt || a.plan.order - b.plan.order);
      if (!pending.length) break;
      const { plan, dueAt } = pending[0];
      const runNumber = plan.nextIndex + 1;
      if (dueAt > Date.now()) await waitUntil(dueAt, plan.target.pseudo, runNumber, plan.count);
      if (stopRequested) break;

      // Plafond de consommation proxy : contrôlé AVANT chaque visite, sur des
      // octets réellement mesurés. Atteint, on clôt la série proprement plutôt
      // que de laisser filer la facture.
      const budget = await checkTrafficBudget();
      if (!budget.allowed) {
        addLog(
          "Plafond de consommation atteint",
          `${formatBytes(budget.usedBytes)} consommés sur un plafond de ${formatBytes(budget.limitBytes)}. `
            + "La série s’arrête ici : aucune visite supplémentaire ne sera facturée. "
            + "Augmente la limite ou remets le compteur à zéro pour reprendre.",
          true,
        );
        stopRequested = true;
        break;
      }
      if (budget.reason === "limit-below-one-visit") {
        addLog(
          "Plafond inférieur à une visite",
          `Le plafond de ${formatBytes(budget.limitBytes)} est plus petit que le coût estimé d’une visite. `
            + "Une seule visite est tentée ; le plafond sera ensuite respecté.",
          true,
        );
      } else if (budget.reason === "within-limit" && budget.remainingBytes !== null) {
        setStatus(`${plan.target.pseudo} · ${formatBytes(budget.remainingBytes)} de bande passante restants avant le plafond.`);
      }

      // Journal quotidien : il ne sert plus qu'aux statistiques affichées.
      // Aucun plafond quotidien, aucune pause forcée le soir : la série
      // enchaîne ses clics d'un bout à l'autre du plan.
      if (!plan.batch) rollPlanToToday(plan, dailyJournal);

      let proxy = null;
      if (proxyPool) {
        const picked = pickProxy(proxyPool.list, {
          mode: proxyPool.mode,
          cursor: proxyPool.cursor,
          usage: proxyPool.usage,
          passes: proxyPool.passes,
          // Jamais deux cycles de suite par la même passerelle.
          lastUsageKey: proxyPool.lastUsageKey || "",
        });
        proxyPool.cursor = picked.cursor;
        proxyPool.passes = picked.passes || 0;
        proxy = picked.proxy;
        if (!proxy) {
          addLog("Aucun proxy disponible", "Tous les proxys de la liste sont désactivés; le cycle utilise le réglage proxy de Chrome.", true);
        } else {
          // Compteur d'usage et session figée : une visite sort par une seule IP
          // même si la passerelle change d'adresse à chaque connexion.
          const usageKey = picked.usageKey || InstaVAUtils.proxyUsageKey(proxy);
          proxyPool.usage[usageKey] = (proxyPool.usage[usageKey] || 0) + 1;
          proxyPool.lastUsageKey = usageKey;
          const session = InstaVAUtils.buildProxySession(proxy, randomSessionId(), { durationMinutes: 5 });
          proxy = session.proxy;
          if (session.specialized) {
            addLog(`${proxyLabel(picked.proxy)} · IP figée pour le cycle`, session.reason);
          }
        }
      }

      // Mode objectif : une seule confirmation pour tout le lot.
      if (plan.batch && plan.batchApproval === null && planRequiresConfirmation(plan)) {
        const label = plan.target.linkLabel;
        const approved = await askConfirmation(
          `Mode objectif · ${plan.target.pseudo}\n${plan.count.toLocaleString("fr")} visite(s) vont s’enchaîner sur ${plan.target.url}\n` +
          `Lien : ${label ? `« ${label} »` : "choisi automatiquement (lien principal de la page)"}.\n` +
          "Une seule validation couvre toute la série.",
        );
        plan.batchApproval = approved ? "granted" : "declined";
        if (!approved) {
          addLog(`${plan.target.pseudo} · série annulée`, `${plan.count} visite(s) annulée(s) avant le premier clic.`);
          plan.nextIndex = plan.count;
          continue;
        }
        addLog(`${plan.target.pseudo} · lot validé`, `${plan.count.toLocaleString("fr")} visite(s) confirmée(s) en une fois.`);
      }
      if (plan.batch && plan.batchApproval === "declined") {
        plan.nextIndex = plan.count;
        continue;
      }

      addLog(
        `${plan.target.pseudo} · exécution ${runNumber}/${plan.count}`,
        `Début : ${new Date().toLocaleString()}${proxy ? `\nProxy : ${proxyLabel(proxy)}` : ""}`,
      );
      let outcome = { status: "skipped" };
      try {
        outcome = await executeTargetRun(plan.target, runNumber, plan.count, windowId, proxy, proxyPool, {
          skipConfirm: plan.batch && plan.batchApproval === "granted",
        });
      } catch (error) {
        if (stopRequested) break;
        totalFailures += 1;
        outcome = {
          status: "failed",
          error: error.proxyError || error.message,
          active: Boolean(error.proxyActive),
        };
        addLog(`${plan.target.pseudo} · exécution en erreur`, error.message, true);
      }
      if (outcome.status === "blocked" || outcome.status === "challenged") totalBlocked += 1;
      if (proxy) await recordProxyOutcome(proxy, outcome, proxyPool);
      if (stopRequested) break;
      if (!plan.batch) {
        // Un cycle exécuté compte comme un clic du jour, même sans clic effectif.
        const today = dayKey(Date.now());
        dailyJournal[today] = (dailyJournal[today] || 0) + 1;
        plan.doneToday = dailyJournal[today];
        await saveDailyJournal(dailyJournal);
      }
      plan.lastRunFinishedAt = Date.now();
      // Mode objectif : les visites s'enchaînent avec une pause courte et variable.
      if (plan.batch) plan.nextDelayMs = nextVisitDelayMs(DEFAULT_VISIT_INTERVAL_MS, randomUnit);
      plan.nextIndex += 1;
      completedRuns += 1;
    }

    const blockedNote = totalBlocked
      ? ` · ${totalBlocked} page(s) bloquée(s) ou vérifiée(s) (le proxy n’est pas tenu pour responsable)`
      : "";
    if (stopRequested) setStatus(`Traitement arrêté après ${completedRuns}/${totalRuns} exécution(s)${blockedNote}.`);
    else if (totalFailures) setStatus(`Terminé avec ${totalFailures} erreur(s) sur ${completedRuns} exécution(s)${blockedNote}.`);
    else setStatus(`Terminé : ${completedRuns} exécution(s) sur ${selectedTargets.length} cible(s)${blockedNote}.`);
  } catch (error) {
    if (stopRequested) setStatus(`Traitement arrêté après ${completedRuns}/${totalRuns} exécution(s).`);
    else {
      setStatus(`Erreur de planification : ${error.message}`);
      addLog("Erreur", error.message, true);
    }
  } finally {
    await shutdownOcrWorker("fin de série");
    try { await chrome.storage.session.remove(PROXY_AUTH_SESSION_KEY); }
    catch (error) { addLog("Nettoyage des identifiants proxy échoué", error.message, true); }
    if (proxyPool) {
      proxyPool.list.forEach((proxy) => {
        proxy.username = "";
        proxy.password = "";
      });
      try {
        await persistProxySettings({ ...proxySettings, cursor: proxyPool.cursor, passes: proxyPool.passes || 0 });
        await persistProxyUsage(proxyPool.usage);
      } catch (error) {
        addLog("Curseur de rotation non enregistré", error.message, true);
      }
    }
    proxyUsernameInput.value = "";
    proxyPasswordInput.value = "";
    activeTabId = null;
    running = false;
    setConfigurationDisabled(false);
    stopButton.disabled = true;
    renderProxyList();
    updateSelectionSummary();
  }
}

/**
 * Enregistre l'issue du cycle sur le proxy concerné (compteurs, échecs consécutifs,
 * désactivation automatique) et rafraîchit la liste affichée.
 */
/** Identifiant de session court et aléatoire, au format accepté par Rayobyte. */
function randomSessionId() {
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  let id = "";
  for (let index = 0; index < 10; index += 1) id += alphabet[Math.floor(Math.random() * alphabet.length)];
  return id;
}

/** Reporte les cycles servis sur chaque proxy enregistré, passerelle par passerelle. */
async function persistProxyUsage(usage) {
  const next = savedProxies.map((proxy) => {
    const key = InstaVAUtils.proxyUsageKey(proxy);
    return { ...proxy, cycles: key && usage[key] !== undefined ? usage[key] : proxy.cycles };
  });
  savedProxies = next;
  try { await persistProxies(next); } catch (error) { addLog("Compteurs de rotation non enregistrés", error.message, true); }
}

async function recordProxyOutcome(proxy, outcome, proxyPool) {
  const entry = proxyPool.list.find((item) => item.id === proxy.id);
  if (!entry) return;
  // Cycle échoué avant toute application du proxy (OCR, onglet, arrêt) :
  // rien à imputer au proxy.
  if (outcome.active === false) return;
  const updated = applyProxyOutcome(entry, outcome, {
    autoDisable: proxyPool.autoDisable,
    maxConsecutiveFailures: MAX_CONSECUTIVE_FAILURES,
  });
  Object.assign(entry, updated);
  savedProxies = savedProxies.map((item) => item.id === entry.id ? { ...entry } : item);
  renderProxyList();
  if (outcome.status === "success") {
    addLog(`Proxy ${proxyLabel(proxy)} · cycle réussi`, `${entry.successes} succès · ${entry.failures} échec(s) pour ${entry.uses} cycle(s).`);
  } else if (outcome.status === "failed" && entry.enabled === false) {
    addLog(`Proxy ${proxyLabel(proxy)} désactivé`, `${entry.disabledReason} Il reste ${savedProxies.filter((item) => item.enabled).length} proxy(s) actif(s).`, true);
  } else if (outcome.status === "failed") {
    addLog(`Proxy ${proxyLabel(proxy)} · échec ${entry.consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}`, String(outcome.error || "Échec du cycle."));
  }
  try {
    await persistProxies();
  } catch (error) {
    addLog("Statistiques proxy non enregistrées", error.message, true);
  }
}

/**
 * Mode intervalle : visites réparties sur la durée (tirage ±10).
 * Mode objectif : exactement le nombre cible, enchaîné en un seul lot, sans durée.
 */
function createTargetPlan(target, startAt, order) {
  const mode = normalizeTargetMode(target.mode);
  const batch = mode === "goal";
  if (batch) {
    const count = planVisits("goal", target.executionTarget);
    return {
      target: { ...target, mode },
      count,
      batch,
      batchApproval: null,
      runTimes: Array.from({ length: count }, () => startAt),
      nextIndex: 0,
      lastRunFinishedAt: 0,
      order,
    };
  }

  const days = parseTargetDays(target.durationDays) || DEFAULT_TARGET_DAYS;
  const fitted = fitVisitsToRate(target.executionTarget, days);
  return {
    target: { ...target, mode },
    count: fitted.count,
    requested: fitted.requested,
    adjusted: fitted.adjusted,
    minimum: fitted.minimum,
    maximum: fitted.maximum,
    batch: false,
    batchApproval: null,
    runTimes: buildDailyRunTimes(fitted.count, days, startAt, {
      minimumGapMs: MIN_SCHEDULE_INTERVAL_MS,
      random: randomUnit,
    }),
    days,
    // Rythme minimum garanti : au moins 100 clics par jour sur la durée.
    plannedToday: Math.max(fitted.count / days, MIN_VISITS_PER_DAY),
    minimumToday: MIN_VISITS_PER_DAY,
    dayIndex: 0,
    todayKey: dayKey(startAt),
    doneToday: 0,
    backlog: 0,
    journal: {},
    nextIndex: 0,
    lastRunFinishedAt: 0,
    order,
  };
}

function getNextDueAt(plan) {
  if (plan.batch) {
    if (plan.nextIndex === 0) return plan.runTimes[0];
    return plan.lastRunFinishedAt + plan.nextDelayMs;
  }
  const plannedTime = plan.runTimes[Math.min(plan.nextIndex, plan.runTimes.length - 1)];
  // Un clic ne peut pas partir avant le précédent + la pause courte, ni avant
  // son créneau. Plus de quota quotidien qui retiendrait la série.
  const earliest = plan.nextIndex === 0 ? plannedTime : plan.lastRunFinishedAt + MIN_SCHEDULE_INTERVAL_MS;
  return Math.max(plannedTime, earliest);
}

/**
 * En mode objectif, un même lot cliquerait le même lien des centaines de fois :
 * on demande une seule confirmation pour toute la série au lieu d'une par visite.
 */
function planRequiresConfirmation(plan) {
  return confirmClicksInput.checked || isSensitiveLabel(plan.target.linkLabel || "");
}

async function executeTargetRun(target, runIndex, runCount, windowId, proxy, proxyPool, options = {}) {
  // L'OCR est un contrôle complémentaire : s'il ne démarre pas, le cycle continue
  // avec la seule détection DOM exacte du libellé.
  let ocrReady = true;
  try {
    await ensureOcrWorker(languageInput.value);
  } catch (error) {
    ocrReady = false;
    addLog("OCR local indisponible", `${error.message} Le cycle continue avec la vérification DOM du libellé.`, true);
    await shutdownOcrWorker("erreur", `OCR en échec : ${error.message}`);
  }
  return processTarget(target, runIndex, runCount, windowId, proxy, proxyPool, ocrReady, options);
}

/** Charge le journal de clics (une entrée par jour) depuis le stockage local. */
async function loadDailyJournal() {
  try {
    const stored = await chrome.storage.local.get(DAILY_JOURNAL_KEY);
    return pruneDailyJournal(stored?.[DAILY_JOURNAL_KEY], DAILY_JOURNAL_KEEP_DAYS);
  } catch {
    return {};
  }
}

async function saveDailyJournal(journal) {
  try {
    await chrome.storage.local.set({ [DAILY_JOURNAL_KEY]: pruneDailyJournal(journal, DAILY_JOURNAL_KEEP_DAYS) });
  } catch (error) {
    addLog("Journal quotidien non enregistré", error.message, true);
  }
}

/**
 * Passe le plan à la journée courante pour les statistiques affichées.
 * Ne retient plus rien : plus de quota journalier, donc plus de clic mis en
 * attente au passage d'une journée.
 */
function rollPlanToToday(plan, journal, now = Date.now()) {
  const today = dayKey(now);
  const todayDone = journal[today] || 0;
  if (plan.todayKey === today) {
    plan.doneToday = todayDone;
    plan.backlog = 0;
    return dailyClickTarget({ doneToday: todayDone, plannedToday: plan.plannedToday, minimumToday: plan.minimumToday, backlog: 0 });
  }

  // Nouvelle journée : avance d'autant de jours que nécessaire.
  let guard = 0;
  while (plan.todayKey !== today && guard < 400) {
    plan.todayKey = dayKey(Date.parse(plan.todayKey + "T00:00:00Z") + DAY_MS);
    plan.dayIndex += 1;
    plan.doneToday = 0;
    guard += 1;
  }
  plan.backlog = 0;
  plan.doneToday = todayDone;
  return dailyClickTarget({
    doneToday: todayDone,
    plannedToday: plan.plannedToday,
    minimumToday: plan.minimumToday,
    backlog: plan.backlog,
  });
}

async function waitUntil(dueAt, pseudo, runNumber, runCount) {
  while (!stopRequested && Date.now() < dueAt) {
    const remaining = dueAt - Date.now();
    setStatus(`${pseudo} · exécution ${runNumber}/${runCount} dans ${formatDuration(remaining)}.`);
    await delay(Math.min(30000, remaining));
  }
}

function formatDuration(milliseconds) {
  const totalMinutes = Math.ceil(milliseconds / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  return [days ? `${days} j` : "", hours ? `${hours} h` : "", `${minutes} min`].filter(Boolean).join(" ");
}

function randomUnit() {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] + 1) / 4294967297;
}

function setConfigurationDisabled(disabled) {
  runConfigurationInputs.forEach((input) => { input.disabled = disabled; });
  proxyImportForm.querySelectorAll("textarea").forEach((element) => { element.disabled = disabled; });
  for (const button of [saveProxyButton, cancelProxyEditButton, clearProxiesButton]) button.disabled = disabled;
  proxyListNode.querySelectorAll("input, button").forEach((element) => { element.disabled = disabled; });
  for (const button of [cancelEditButton, selectAllTargetsButton, clearSelectionButton, applyCountToAllButton, applyDurationToAllButton, saveTargetButton]) {
    button.disabled = disabled;
  }
  targetListNode.querySelectorAll("input, button").forEach((element) => { element.disabled = disabled; });
  if (!disabled) {
    selectAllTargetsButton.disabled = savedTargets.length === 0;
    applyCountToAllButton.disabled = savedTargets.length === 0;
    applyDurationToAllButton.disabled = savedTargets.length === 0;
    renderProxyList();
  }
}

/**
 * Un cycle complet. `proxy` est le proxy Webshare tiré pour ce cycle (ou null).
 * Le retour `{ status }` alimente les statistiques du proxy :
 *  - "success"  : le clic et la redirection ont abouti via ce proxy
 *  - "failed"   : la navigation via ce proxy a échoué
 *  - "skipped"  : pas de clic (lien absent, ambigu ou ignoré) : le proxy n'est pas mis en cause
 */
async function processTarget(target, runIndex, runCount, windowId, proxy, proxyPool, ocrReady = true, options = {}) {
  const url = target.url;
  const useProxy = Boolean(proxy);
  setStatus(`${target.pseudo} · exécution ${runIndex}/${runCount} · ouverture${useProxy ? ` via ${proxyLabel(proxy)}` : ""}…`);
  let tab;
  let attached = false;
  let redirectCount = 0;
  const childTabIds = [];
  const monitoredTabIds = new Set();
  let proxyActive = false;
  let proxyRecovery = null;
  let clicked = false;
  let failure = null;
  let proxyApplied = false;
  let proxyActivationAttempted = false;
  let traffic = null;
  const redirectListener = (details) => {
    if (!monitoredTabIds.has(details.tabId) || details.frameId !== 0) return;
    if ((details.transitionQualifiers || []).some((item) => item.includes("redirect"))) redirectCount += 1;
  };

  try {
    const createProperties = { url: "about:blank", active: true };
    if (windowId !== undefined) createProperties.windowId = windowId;
    tab = await chromeCall(chrome.tabs.create, createProperties);
    activeTabId = tab.id;
    monitoredTabIds.add(tab.id);
    chrome.webNavigation.onCommitted.addListener(redirectListener);

    await chromeCall(chrome.debugger.attach, { tabId: tab.id }, "1.3");
    attached = true;
    await sendCDP(tab.id, "Page.enable");
    await sendCDP(tab.id, "Emulation.setDeviceMetricsOverride", {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: VIEWPORT.width,
      screenHeight: VIEWPORT.height,
    });

    // Économie de bande passante : images, vidéos, polices et traceurs sont
    // abandonnés AVANT d'être émis, donc sans consommer un octet de proxy.
    try {
      traffic = await enableTrafficSaving([tab.id]);
      if (traffic.active) {
        addLog(
          `${target.pseudo} · trafic réduit`,
          `Blocage avant émission : ${traffic.types.join(", ") || "aucun type"}`
            + `${traffic.patterns.length ? ` · ${traffic.patterns.length} domaine(s) de traqueurs` : ""}. `
            + "Ces requêtes ne traversent pas le proxy.",
        );
      }
    } catch (error) {
      // Le filtrage est une optimisation : sans lui la visite reste valide.
      addLog(`${target.pseudo} · trafic non filtré`, `${error.message} La visite continue sans blocage.`, true);
      traffic = null;
    }

    // Le proxy reste actif pendant toute la navigation, le clic et la redirection.
    if (useProxy) {
      proxyActivationAttempted = true;
      await chrome.storage.session.set({
        [PROXY_AUTH_SESSION_KEY]: {
          host: proxy.host,
          port: proxy.port,
          username: proxy.username,
          password: proxy.password,
        },
      });
      proxyRecovery = await activateRotatingProxy(proxy);
      proxyActive = true;
      proxyApplied = true;
      if (stopRequested) return { status: "skipped", proxyActive: false };
      addLog(`${target.pseudo} · proxy actif`, `Le proxy ${proxyLabel(proxy)} route l’ouverture, le clic et la redirection.`);
    }

    let navigationFinished = false;
    const observer = observeDuringLoad(tab.id, () => navigationFinished);
    const completed = waitForComplete(tab.id, 35000);
    try {
      await chromeCall(chrome.tabs.update, tab.id, { url });
      await completed;
    } finally {
      navigationFinished = true;
      await observer;
    }

    let finalTab = await waitForStableUrl(tab.id);
    currentUrlNode.textContent = finalTab.url || url;
    const redirectText = redirectCount ? `${redirectCount} redirection(s)` : "aucune redirection détectée";
    addLog(`${target.pseudo} · arrivée sur l’URL`, `${url}\n→ ${finalTab.url || url}\n${redirectText}${finalTab.title ? ` · ${finalTab.title}` : ""}`);

    // Page de blocage ou vérification anti-bot : l'onglet est fermé tout de
    // suite et le cycle est marqué « bloqué ». Un 1020 ne dit rien de la
    // qualité du proxy et ne doit jamais le faire désactiver.
    const gate = await readPageGate(tab.id);
    if (gate) {
      const isHardBlock = gate.kind === "blocked";
      addLog(
        `${target.pseudo} · ${isHardBlock ? "blocage du site (1020)" : "vérification anti-bot"}`,
        isHardBlock
          ? `Le site refuse purement cette connexion (${gate.reason}). Ce n’est pas une vérification en cours : rien ne se débloquera en attendant. `
            + "La fenêtre est fermée et la série continue. Un proxy résidentiel est la seule marge de manœuvre."
          : `Page de vérification affichée (${gate.reason}). La fenêtre est fermée et la série continue.`,
        true,
      );
      return { status: isHardBlock ? "blocked" : "challenged", gate, proxyActive };
    }

    const label = target.linkLabel;
    const activePageTabId = tab.id;
    setStatus(`${target.pseudo} · vérification du lien exact…`);
    const screenshot = await captureScreen(activePageTabId);
    renderScreenshot(screenshot);
    let ocrResult = { text: "", words: [], width: 0, height: 0 };
    if (ocrReady) {
      try {
        ocrResult = await readScreen(screenshot);
        showOcrText(ocrResult.text);
        addLog(`${target.pseudo} · texte reconnu`, ocrResult.text ? excerpt(ocrResult.text, 700) : "Aucun texte détecté.");
      } catch (error) {
        // L'OCR ne bloque pas le cycle : la détection DOM exacte reste la référence.
        addLog(`${target.pseudo} · OCR indisponible`, error.message, true);
        await shutdownOcrWorker("erreur", `OCR en échec : ${error.message}`);
      }
    }

    let match;
    if (label) {
      const matches = await findExactClickables(activePageTabId, label);
      if (!matches.length) {
        addLog(`${target.pseudo} · libellé introuvable`, `Aucun lien ni bouton visible dont le libellé complet correspond à « ${label} ». Aucun clic effectué.`, true);
        return { status: "skipped", proxyActive };
      }
      if (matches.length > 1) {
        addLog(`${target.pseudo} · libellés identiques`, `${matches.length} éléments visibles (liens ou boutons) portent le libellé complet « ${label} ». Aucun clic effectué pour éviter une sélection ambiguë.`, true);
        return { status: "skipped", proxyActive };
      }
      match = matches[0];
    } else {
      // Aucun libellé : on clique sans critère de texte.
      const primary = await findPrimaryLink(activePageTabId);
      if (!primary.picked) {
        addLog(`${target.pseudo} · aucun élément cliquable`, "La page chargée ne contient aucun lien ni bouton visible. Aucun clic effectué.", true);
        return { status: "skipped", proxyActive };
      }
      match = primary.picked;
      addLog(
        `${target.pseudo} · cible choisie automatiquement`,
        `${primary.links.length} élément(s) cliquable(s) → ${primary.picked.reason} : ${primary.picked.text ? `« ${primary.picked.text} »` : "sans texte"}${primary.picked.href ? `\n→ ${primary.picked.href}` : ""}`
        + (primary.picked.bioLink ? "\nLien en bio reconnu : il passe devant les boutons d’action du profil." : ""),
      );
    }
    const ocrPhrase = findOcrPhrase(ocrResult.words, label);
    if (ocrPhrase) {
      // La capture est prise dans le même viewport émulé : même échelle que les coordonnées DOM.
      const scaleX = ocrResult.width ? ocrResult.width / VIEWPORT.width : 1;
      const scaleY = ocrResult.height ? ocrResult.height / VIEWPORT.height : 1;
      const distance = Math.hypot(ocrPhrase.x / scaleX - match.x, ocrPhrase.y / scaleY - match.y);
      addLog(
        `${target.pseudo} · OCR concordant`,
        `« ${label} » retrouvé dans la capture (confiance ${Math.round(ocrPhrase.confidence)} %), à ${Math.round(distance)} px du lien DOM.`,
        distance > 160,
      );
    } else if (ocrResult.words.length) {
      addLog(`${target.pseudo} · OCR sans correspondance`, `Le libellé « ${label} » n’a pas été relu dans la capture; la détection DOM exacte est conservée.`);
    }
    const kind = match.type || "lien";
    const description = label
      ? `Cible : ${target.pseudo}\nCliquer une fois sur le ${kind} « ${label} »${match.href ? ` (${match.href})` : ""}.`
      : `Cible : ${target.pseudo}\nCliquer une fois sur le ${kind} choisi automatiquement${match.text ? ` : « ${match.text} »` : ""}${match.href ? ` (${match.href})` : ""}.`;
    const sensitive = isSensitiveLabel(label);
    const needsConfirm = (confirmClicksInput.checked || sensitive) && !options.skipConfirm;
    if (needsConfirm && !(await askConfirmation(description))) {
      addLog(`${target.pseudo} · clic ignoré`, `${kind} « ${label || match.text || ""} »`);
      return { status: "skipped", proxyActive };
    }
    if (stopRequested) return { status: "skipped", proxyActive };

    const redirectsBeforeClick = redirectCount;
    const openedTabPromise = waitForOpenedTab(activePageTabId, (childTab) => {
      childTabIds.push(childTab.id);
      monitoredTabIds.add(childTab.id);
      // La page de destination ouverte par le clic passe par le proxy : elle
      // doit être filtrée comme l'onglet d'origine.
      traffic?.includeTab?.(childTab.id);
    });
    await clickAt(activePageTabId, match.x, match.y);
    clicked = true;
    const openedTab = await openedTabPromise;
    addLog(`${target.pseudo} · ${kind} cliqué`, `« ${label || match.text || ""} »${match.href ? ` → ${match.href}` : ""}`);
    if (openedTab) {
      activeTabId = openedTab.id;
      finalTab = await waitForStableUrl(openedTab.id, false);
    } else {
      await waitForStableUrl(activePageTabId);
      finalTab = await chromeCall(chrome.tabs.get, activePageTabId);
    }
    // Lien en bio Instagram : Instagram redirige vers l.instagram.com/?u=… au
    // lieu de la destination. Sans ce décodage, la bio n'est jamais visitée.
    // Redirecteur masqué (lien en bio Instagram → l.instagram.com/?u=…).
    // Par défaut on NE recharge PAS la destination : elle a déjà été chargée
    // par le redirecteur, et un second chargement complet doublait le coût de
    // la visite pour un contenu qu'on ne lit pas davantage.
    const unwrapped = InstaVAUtils.unwrapRedirectUrl(finalTab.url || "");
    const unwrapDecision = evaluateRedirectUnwrap({
      currentUrl: finalTab.url || "",
      unwrappedUrl: unwrapped,
      option: reloadUnwrappedInput?.checked ? "always" : "auto",
    });
    if (unwrapDecision.reload) {
      addLog(`${target.pseudo} · lien en bio décodé`, `Le redirecteur masquait la destination : ${unwrapped}`);
      try {
        await chromeCall(chrome.tabs.update, (openedTab || tab).id, { url: unwrapped });
        finalTab = await waitForStableUrl((openedTab || tab).id, false);
        currentUrlNode.textContent = finalTab.url || unwrapped;
      } catch (error) {
        addLog(`${target.pseudo} · destination inaccessible`, error.message, true);
      }
    }
    if (unwrapped && unwrapped !== finalTab.url && /^https?:/i.test(unwrapped) && !unwrapDecision.reload) {
      addLog(
        `${target.pseudo} · destination décodée`,
        `${unwrapped}\nAucun rechargement : la destination a déjà été chargée par le redirecteur. `
          + "Coche « recharger la destination finale » si tu as besoin de la visiter pour de bon.",
      );
    }
    currentUrlNode.textContent = finalTab.url || "";
    const redirectsAfterClick = redirectCount - redirectsBeforeClick;
    addLog(
      `${target.pseudo} · redirection après clic`,
      `${redirectsAfterClick ? `${redirectsAfterClick} redirection(s)` : "URL stabilisée sans redirection détectée"}\n→ ${finalTab.url || "URL inconnue"}${openedTab ? " · nouvel onglet temporaire" : ""}`,
    );
    if (!openedTab) {
      try { renderScreenshot(await captureScreen(activePageTabId)); } catch { /* la page peut se fermer pendant la navigation */ }
    }
    if (!stopRequested) addLog(`${target.pseudo} · cycle terminé`, "Lien cliqué et redirection attendue.");
    // `clickLabel` remonte au serveur via le pont : c'est la trace de ce qui a
    // réellement été cliqué, pas seulement du fait que le cycle a réussi.
    return { status: "success", proxyActive, clickLabel: String(label || match.text || "") };
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (proxyRecovery || proxyActive) {
      try {
        const restored = await restoreTemporaryProxyIfNeeded(proxyRecovery);
        proxyRecovery = null;
        if (restored) addLog(`${target.pseudo} · proxy restauré`, "Les paramètres proxy précédents de Chrome ont été rétablis.");
      } catch (error) {
        addLog("Le proxy Chrome doit être restauré", error.message, true);
      }
    }
    if (traffic) {
      const measured = traffic.stats();
      await traffic.dispose();
      await recordTrafficStats(measured.bytes, measured.blocked);
      await renderTrafficStats();
      addLog(
        `${target.pseudo} · trafic mesuré`,
        `${formatBytes(measured.bytes)} transférés · ${measured.blocked} requête(s) bloquée(s) (donc non facturées).`,
      );
      traffic = null;
    }
    chrome.webNavigation.onCommitted.removeListener(redirectListener);
    for (const childTabId of childTabIds) {
      try { await chromeCall(chrome.tabs.remove, childTabId); } catch { /* onglet déjà fermé */ }
    }
    if (tab && attached) {
      try { await chromeCall(chrome.debugger.detach, { tabId: tab.id }); } catch { /* déjà détaché */ }
    }
    if (tab) {
      try { await chromeCall(chrome.tabs.remove, tab.id); } catch { /* onglet déjà fermé */ }
    }
    activeTabId = null;
    currentUrlNode.textContent = "Onglet fermé";
    if (failure && useProxy) {
      // Attribution : une activation impossible ou un échec avant le clic (page non
      // chargée, tunnel refusé) est imputé au proxy. Après le clic, l'échec n'est
      // imputé au proxy que si le message trahit un problème réseau/proxy.
      //
      // Exception : un échec de DÉTECTION (panneau incapable de lire la page)
      // ne dit rien de la qualité du proxy. Le compter comme un échec le
      // désactivait après trois cycles alors que l'IP fonctionnait, comme le
      // fait déjà le serveur autonome pour « libellé introuvable ».
      const detectionFailure = errorLooksLikeDetectionFailure(failure);
      const blameProxy = !proxyApplied
        ? proxyActivationAttempted && !detectionFailure
        : (detectionFailure ? false : (!clicked || errorLooksLikeProxyFailure(failure)));
      failure.proxyActive = blameProxy;
      if (blameProxy) failure.proxyError = String(failure.message || "Échec du cycle.").slice(0, 200);
      failure.detectionFailure = detectionFailure;
    }
  }
}

/**
 * Un échec de lecture de la page (détection impossible, libellé introuvable,
 * page instable) vient du code ou du contenu de la page, jamais du réseau :
 * il ne doit pas consommer le crédit d'échecs du proxy.
 */
function errorLooksLikeDetectionFailure(error) {
  return /Impossible de repérer|Impossible de vérifier|libellé introuvable|libellés identiques|aucun élément cliquable|Aucun lien|Plusieurs éléments|page a changé|éléments cliquables/i
    .test(String(error && error.message ? error.message : error));
}

function errorLooksLikeProxyFailure(error) {
  return /ERR_PROXY|ERR_TUNNEL|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|ERR_EMPTY_RESPONSE|ERR_TIMED_OUT|ERR_INTERNET_DISCONNECTED|proxy/i
    .test(String(error && error.message ? error.message : error));
}

async function activateRotatingProxy(config) {
  const pending = await chrome.storage.local.get(PROXY_RECOVERY_KEY);
  if (pending?.[PROXY_RECOVERY_KEY]) await restoreRotatingProxy(pending[PROXY_RECOVERY_KEY]);
  const previous = await chrome.proxy.settings.get({ incognito: false });
  if (!["controllable_by_this_extension", "controlled_by_this_extension"].includes(previous.levelOfControl)) {
    throw new Error("Les paramètres proxy de Chrome sont contrôlés ailleurs ou indisponibles; le gateway Webshare n’a pas été activé.");
  }
  const recovery = {
    restoreWithSet: previous.levelOfControl === "controlled_by_this_extension",
    previousValue: previous.value,
  };
  await chrome.storage.local.set({ [PROXY_RECOVERY_KEY]: recovery });
  if (stopRequested) {
    await chrome.storage.local.remove(PROXY_RECOVERY_KEY);
    throw new Error("Activation du proxy annulée car l’arrêt a été demandé.");
  }
  try {
    await chrome.proxy.settings.set({
      value: {
        mode: "fixed_servers",
        rules: { singleProxy: { scheme: config.scheme, host: config.host, port: config.port } },
      },
      scope: "regular",
    });
    const applied = await chrome.proxy.settings.get({ incognito: false });
    const server = applied.value?.rules?.singleProxy;
    if (applied.levelOfControl !== "controlled_by_this_extension" ||
        applied.value?.mode !== "fixed_servers" || server?.host !== config.host || server?.port !== config.port ||
        (server?.scheme ?? "http") !== config.scheme) {
      throw new Error("Chrome n’a pas confirmé l’application du gateway proxy configuré.");
    }
    return recovery;
  } catch (error) {
    try { await restoreRotatingProxy(recovery); }
    catch (restoreError) {
      throw new Error(`${error.message} La restauration des réglages précédents a aussi échoué : ${restoreError.message}`);
    }
    throw error;
  }
}

async function restoreRotatingProxy(recovery) {
  if (recovery.restoreWithSet) {
    await chrome.proxy.settings.set({ value: recovery.previousValue, scope: "regular" });
  } else {
    await chrome.proxy.settings.clear({ scope: "regular" });
  }
  await chrome.storage.local.remove(PROXY_RECOVERY_KEY);
}

async function restoreTemporaryProxyIfNeeded(recovery = null) {
  let pendingRecovery = recovery;
  if (!pendingRecovery) {
    const result = await chrome.storage.local.get(PROXY_RECOVERY_KEY);
    pendingRecovery = result?.[PROXY_RECOVERY_KEY] || null;
  }
  if (!pendingRecovery) return false;
  await restoreRotatingProxy(pendingRecovery);
  return true;
}

function waitForOpenedTab(openerTabId, onOpened, timeoutMs = 900) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (tab) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onCreated.removeListener(onCreated);
      resolve(tab);
    };
    const onCreated = (tab) => {
      if (tab.openerTabId !== openerTabId) return;
      onOpened?.(tab);
      finish(tab);
    };
    chrome.tabs.onCreated.addListener(onCreated);
    timer = setTimeout(() => finish(null), timeoutMs);
  });
}

/**
 * Lit le titre et un extrait du document pour reconnaître une page de blocage
 * (1020) ou de vérification. Ne lève jamais : une page illisible n'est pas un
 * blocage.
 */
/**
 * Active le blocage réseau sur les onglets du bot, AVANT le premier octet.
 *
 * `declarativeNetRequest` est préféré à une interception CDP pour trois
 * raisons décisives ici :
 *  - il agit au niveau réseau : la requête n'est jamais émise, donc elle ne
 *    consomme pas un octet de bande passante proxy ;
 *  - il suit les onglets ouverts par un clic (`includeTab`), qu'une
 *    interception liée à un seul onglet laisserait charger sans filtre ;
 *  - il ne coûte aucun aller-retour par requête, contrairement à `Fetch`.
 *
 * Les règles sont des règles de SESSION (seules autorisées à porter `tabIds`)
 * et sont retirées dès la fin de la visite.
 *
 * Retourne { active, types, patterns, includeTab(), stats(), dispose() }.
 */
async function enableTrafficSaving(tabIds, policy) {
  const effective = policy || buildBlockPolicy(await loadTrafficPolicy());
  if (!effective.active) {
    return { active: false, types: [], patterns: [], includeTab: async () => {}, stats: () => ({ blocked: 0, bytes: 0 }), dispose: async () => {} };
  }

  // Portée : uniquement les onglets du bot. La navigation personnelle de
  // l'utilisateur n'est jamais filtrée.
  const botTabIds = (Array.isArray(tabIds) ? tabIds : []).filter((id) => Number.isInteger(id));
  const ruleIds = Array.from({ length: effective.patterns.length + effective.types.length }, (_, index) => TRAFFIC_RULE_ID_BASE + index);

  /** Reconstruit les règles avec la portée courante. */
  const buildRules = (scope) => {
    const scoped = scope.length ? { tabIds: [...scope] } : {};
    const built = [];
    let id = TRAFFIC_RULE_ID_BASE;
    for (const pattern of effective.patterns) {
      built.push({
        id,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: pattern.replace(/^\*:\/\//, "||").replace(/\/\*$/, ""),
          resourceTypes: [...ALL_RESOURCE_TYPES],
          ...scoped,
        },
      });
      id += 1;
    }
    for (const type of effective.types) {
      built.push({
        id,
        priority: 1,
        action: { type: "block" },
        condition: {
          // Sans urlFilter, la règle vise toutes les URL : c'est le type qui
          // discrimine. On n'utilise "other" que si le type n'a pas de
          // correspondance exacte, et jamais pour autre chose que lui-même.
          resourceTypes: [DNR_TYPE_BY_CDP[type] || "other"],
          ...scoped,
        },
      });
      id += 1;
    }
    return built;
  };

  let measuredBytes = 0;
  let blockedCount = 0;

  try {
    // Règles de session : `tabIds` est refusé sur les règles dynamiques, Chrome
    // rejetterait la règle entière.
    const existing = await chromeCall(chrome.declarativeNetRequest.getSessionRules);
    const stale = (existing || [])
      .filter((rule) => rule.id >= TRAFFIC_RULE_ID_BASE && rule.id < TRAFFIC_RULE_ID_BASE + 500)
      .map((rule) => rule.id);
    await chromeCall(chrome.declarativeNetRequest.updateSessionRules, {
      removeRuleIds: stale,
      addRules: buildRules(botTabIds),
    });
  } catch (error) {
    throw new Error(`Blocage réseau impossible : ${error.message}`);
  }

  // Mesure : `encodedDataLength` est ce que le proxy a réellement transporté.
  // Pas d'option « responseHeaders » : elle ferait collecter tous les en-têtes
  // de toutes les réponses pour un gain nul ici.
  const onResponse = (details) => {
    if (typeof details.encodedDataLength === "number" && details.encodedDataLength > 0) {
      measuredBytes += details.encodedDataLength;
    }
  };
  const onError = (details) => {
    if (details.error === "net::ERR_BLOCKED_BY_CLIENT") blockedCount += 1;
  };
  chrome.webRequest.onCompleted.addListener(onResponse, { urls: ["<all_urls>"] });
  chrome.webRequest.onErrorOccurred.addListener(onError, { urls: ["<all_urls>"] });

  return {
    active: true,
    types: effective.types,
    patterns: effective.patterns,
    /**
     * Ajoute un onglet à la portée. Un clic qui ouvre une popup la ferait
     * charger sans filtre — donc au prix fort — alors que c'est précisément la
     * page de destination qu'on visite.
     */
    includeTab: async (extraTabId) => {
      if (!Number.isInteger(extraTabId) || botTabIds.includes(extraTabId)) return;
      botTabIds.push(extraTabId);
      try {
        await chromeCall(chrome.declarativeNetRequest.updateSessionRules, {
          removeRuleIds: [...ruleIds],
          addRules: buildRules(botTabIds),
        });
      } catch {
        // Sans extension de portée la visite reste valide, elle coûte plus cher.
      }
    },
    stats: () => ({ blocked: blockedCount, bytes: measuredBytes }),
    dispose: async () => {
      chrome.webRequest.onCompleted.removeListener(onResponse);
      chrome.webRequest.onErrorOccurred.removeListener(onError);
      try {
        await chromeCall(chrome.declarativeNetRequest.updateSessionRules, { removeRuleIds: [...ruleIds] });
      } catch { /* les règles seront remplacées au prochain cycle */ }
    },
  };
}

/**
 * Correspondance type CDP -> type `declarativeNetRequest`.
 * Un type absent d'ici n'est pas traduisible sans élargir le blocage (le
 * fourre-tout « other »), donc il est ignoré plutôt que mal appliqué.
 */
const DNR_TYPE_BY_CDP = {
  Image: "image",
  Media: "media",
  Font: "font",
  Stylesheet: "stylesheet",
  SubFrame: "sub_frame",
};

const ALL_RESOURCE_TYPES = [
  "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
  "xmlhttprequest", "ping", "csp_report", "media", "websocket", "other",
];

/** Lit la politique de blocage depuis les cases à cocher du panneau. */
function readTrafficPolicyFromUi() {
  const limit = parseMegabyteLimit(trafficLimitMbInput?.value);
  const blockedTypes = [];
  if (trafficBlockImagesInput?.checked) blockedTypes.push("Image");
  if (trafficBlockMediaInput?.checked) blockedTypes.push("Media");
  if (trafficBlockFontsInput?.checked) blockedTypes.push("Font", "TextTrack");
  if (trafficBlockStylesInput?.checked) blockedTypes.push("Stylesheet");
  // Les iframes ne portent jamais le libellé : le panneau ne lit que le
  // document principal. Les bloquer supprime un gros poste de trafic.
  if (trafficBlockFramesInput?.checked) blockedTypes.push("SubFrame");
  return {
    blockedTypes,
    blockedUrlPatterns: trafficBlockTrackersInput?.checked ? [...(Traffic.DEFAULT_BLOCKED_URL_PATTERNS || [])] : [],
    // `null` = aucune limite ; la valeur est stockée en octets pour ne pas
    // dépendre d'un arrondi de saisie.
    limitBytes: limit.ok ? limit.bytes : null,
  };
}

/** Reflète une politique enregistrée dans les cases du panneau. */
function applyTrafficPolicyToUi(policy) {
  const effective = buildBlockPolicy(policy);
  const has = (type) => effective.types.includes(type);
  if (trafficBlockImagesInput) trafficBlockImagesInput.checked = has("Image");
  if (trafficBlockMediaInput) trafficBlockMediaInput.checked = has("Media");
  if (trafficBlockFontsInput) trafficBlockFontsInput.checked = has("Font");
  if (trafficBlockStylesInput) trafficBlockStylesInput.checked = has("Stylesheet");
  if (trafficBlockFramesInput) trafficBlockFramesInput.checked = has("SubFrame");
  if (trafficBlockTrackersInput) trafficBlockTrackersInput.checked = effective.patterns.length > 0;
  if (trafficLimitMbInput) {
    const limit = Number(policy?.limitBytes);
    trafficLimitMbInput.value = Number.isFinite(limit) && limit > 0 ? String(limit / 1_000_000) : "";
  }
}

async function saveTrafficPolicyFromUi() {
  const limit = parseMegabyteLimit(trafficLimitMbInput?.value);
  if (!limit.ok) {
    addLog("Limite de consommation ignorée", `${limit.message} Aucun plafond n’est appliqué tant que la valeur n’est pas corrigée.`, true);
  }
  try {
    await chrome.storage.local.set({ [TRAFFIC_POLICY_KEY]: readTrafficPolicyFromUi() });
    await renderTrafficStats();
  } catch (error) {
    addLog("Réglage du trafic non enregistré", error.message, true);
  }
}

/**
 * Vérifie le plafond de consommation avant de lancer une visite.
 * Retourne { allowed, reason, remainingBytes, limitBytes }.
 *
 * La réserve est la consommation moyenne mesurée par visite ; à défaut (toute
 * première visite), une valeur prudente par défaut. Sans elle, la dernière
 * visite dépasserait toujours le plafond, puisque ses octets ne sont connus
 * qu'une fois le chargement terminé.
 */
async function checkTrafficBudget() {
  const stored = await chrome.storage.local.get([TRAFFIC_POLICY_KEY, TRAFFIC_STATS_KEY]);
  const limitBytes = Number(stored?.[TRAFFIC_POLICY_KEY]?.limitBytes);
  const stats = stored?.[TRAFFIC_STATS_KEY] || {};
  const visits = Number(stats.visits) || 0;
  const usedBytes = Number(stats.bytes) || 0;
  const measuredPerVisit = visits > 0 ? usedBytes / visits : 0;
  return evaluateTrafficBudget({
    limitBytes: Number.isFinite(limitBytes) && limitBytes > 0 ? limitBytes : null,
    usedBytes,
    reserveBytes: measuredPerVisit > 0 ? measuredPerVisit : DEFAULT_VISIT_RESERVE_BYTES,
  });
}

/**
 * Affiche les octets réellement mesurés et l'état du plafond.
 * Jamais d'estimation : si rien n'a été mesuré, on le dit.
 */
async function renderTrafficStats() {
  if (!trafficStatsNode) return;
  try {
    const stored = await chrome.storage.local.get([TRAFFIC_STATS_KEY, TRAFFIC_POLICY_KEY]);
    const stats = stored?.[TRAFFIC_STATS_KEY] || {};
    const visits = Number(stats.visits) || 0;
    const used = Number(stats.bytes) || 0;
    const limit = Number(stored?.[TRAFFIC_POLICY_KEY]?.limitBytes);
    const hasLimit = Number.isFinite(limit) && limit > 0;

    if (!visits && !hasLimit) {
      trafficStatsNode.textContent = "Aucune visite mesurée pour l’instant.";
      return;
    }

    const parts = [];
    parts.push(`${formatBytes(used)} consommés sur ${visits.toLocaleString("fr")} visite(s)`);
    if (visits > 0) parts.push(`soit ${formatBytes(used / visits)} par visite`);
    parts.push(`${(Number(stats.blocked) || 0).toLocaleString("fr")} requête(s) bloquée(s)`);

    if (hasLimit) {
      const remaining = Math.max(0, limit - used);
      const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
      parts.push(`plafond ${formatBytes(limit)} · ${percent} % utilisé · ${formatBytes(remaining)} restants`);
    } else {
      parts.push("aucun plafond");
    }
    trafficStatsNode.textContent = `${parts.join(" · ")}.`;
  } catch {
    trafficStatsNode.textContent = "Statistiques de trafic indisponibles.";
  }
}

for (const input of [trafficBlockImagesInput, trafficBlockMediaInput, trafficBlockFontsInput, trafficBlockStylesInput, trafficBlockTrackersInput, trafficBlockFramesInput]) {
  input?.addEventListener("change", saveTrafficPolicyFromUi);
}
// Le plafond se valide à la sortie du champ : on n'enregistre pas à chaque
// frappe, sinon « 15 » deviendrait « 1 » puis « 15 ».
trafficLimitMbInput?.addEventListener("change", saveTrafficPolicyFromUi);

/** Remet la consommation mesurée à zéro (changement de forfait, de liste…). */
async function resetTrafficStats() {
  try {
    await chrome.storage.local.remove(TRAFFIC_STATS_KEY);
    await renderTrafficStats();
    addLog("Compteur de trafic remis à zéro", "La consommation mesurée repart de zéro. Le plafond reste celui enregistré.");
  } catch (error) {
    addLog("Compteur de trafic non remis à zéro", error.message, true);
  }
}

resetTrafficStatsButton?.addEventListener("click", resetTrafficStats);

async function loadTrafficPolicy() {
  try {
    const stored = await chrome.storage.local.get(TRAFFIC_POLICY_KEY);
    const saved = stored?.[TRAFFIC_POLICY_KEY];
    if (!saved || typeof saved !== "object") return {};
    return {
      blockedTypes: Array.isArray(saved.blockedTypes) ? saved.blockedTypes : undefined,
      blockedUrlPatterns: Array.isArray(saved.blockedUrlPatterns) ? saved.blockedUrlPatterns : undefined,
    };
  } catch {
    return {};
  }
}

/** Ajoute les octets d'une visite aux statistiques persistées. */
async function recordTrafficStats(visitBytes, blockedRequests) {
  try {
    const stored = await chrome.storage.local.get(TRAFFIC_STATS_KEY);
    const stats = stored?.[TRAFFIC_STATS_KEY] || {};
    await chrome.storage.local.set({
      [TRAFFIC_STATS_KEY]: {
        visits: (Number(stats.visits) || 0) + 1,
        bytes: (Number(stats.bytes) || 0) + Math.max(0, Number(visitBytes) || 0),
        blocked: (Number(stats.blocked) || 0) + Math.max(0, Number(blockedRequests) || 0),
        since: stats.since || new Date().toISOString(),
      },
    });
  } catch {
    // Une statistique perdue ne doit jamais faire échouer une visite.
  }
}

async function readPageGate(tabId) {
  try {
    const result = await sendCDP(tabId, "Runtime.evaluate", {
      expression: `(() => ({
        title: document.title || "",
        html: document.documentElement ? document.documentElement.outerHTML.slice(0, 20000) : "",
      }))()`,
      returnByValue: true,
    });
    const snapshot = result.result?.value;
    if (!snapshot) return null;
    return InstaVAUtils.detectPageGate(snapshot);
  } catch {
    return null;
  }
}

/** Sélecteur commun : liens + boutons/boutons-liens réellement cliquables. */
const CLICKABLE_SELECTOR = 'a[href], [role="link"], button, input[type="button"], input[type="submit"], [role="button"], summary';

function clickableHelpersSource() {
  return `
    // Le panneau ne lit que le document principal, et seulement pour y trouver
    // un libellé : tout ce qui se charge en arrière-plan (images, iframes,
    // vidéos, préchargements) n'apporte rien et coûte des mégaoctets de proxy.
    // On repousse donc le chargement de TOUTE ressource distante hors du
    // premier écran. Cette fonction s'exécute à chaque lecture de page, donc
    // elle rattrape les éléments que le site injecte après coup.
    const deferRemoteLoading = () => {
      const remote = (url) => /^https?:/i.test(String(url || ""));
      for (const el of document.querySelectorAll("img[src], iframe[src], video[src], audio[src], source[src]")) {
        if (el.hasAttribute("loading") || !remote(el.getAttribute("src"))) continue;
        el.setAttribute("loading", "lazy");
      }
      for (const el of document.querySelectorAll('link[rel="prefetch"], link[rel="preload"], link[rel="preconnect"], link[rel="dns-prefetch"]')) {
        if (remote(el.getAttribute("href"))) el.setAttribute("rel", "prefetch-disabled");
      }
      // Les <img> qui n'ont pas encore de src mais un data-src (lazy-loading
      // maison) restent inertes tant qu'on n'y touche pas : on s'abstient.
    };
    try { deferRemoteLoading(); } catch { /* une page qui refuse n'empêche pas la lecture */ }

    const normalize = (value) => String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("fr")
      .replace(/\s+/g, " ")
      .trim();
    const labelOf = (element) => {
      if (element instanceof HTMLInputElement) return element.value || element.getAttribute("aria-label") || "";
      const visibleText = String(element.innerText || "").replace(/\s+/g, " ").trim();
      return visibleText || element.getAttribute("aria-label") || element.getAttribute("title") || "";
    };
    const isVisible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (!rect.width || !rect.height || rect.bottom <= 0 || rect.right <= 0 ||
          rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      if (style.pointerEvents === "none" || element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true") return false;
      return true;
    };
    const kindOf = (element) => {
      if (element.tagName === "A" || element.getAttribute("role") === "link") return "lien";
      if (element.tagName === "SUMMARY") return "résumé";
      return "bouton";
    };
    const describe = (element) => {
      const rect = element.getBoundingClientRect();
      const left = Math.max(0, rect.left);
      const right = Math.min(window.innerWidth, rect.right);
      const top = Math.max(0, rect.top);
      const bottom = Math.min(window.innerHeight, rect.bottom);
      const rawHref = element instanceof HTMLAnchorElement ? (element.href || "") : "";
      return {
        index: Number(element.dataset.instavaIndex),
        x: (left + right) / 2,
        y: (top + bottom) / 2,
        href: rawHref,
        text: labelOf(element).slice(0, 160),
        type: kindOf(element),
        area: (right - left) * (bottom - top),
        tagName: element.tagName,
        hasClickHandler: typeof element.onclick === "function" ||
          element.hasAttribute("onclick") || element.getAttribute("tabindex") !== null,
        isControl: element.tagName === "BUTTON" || element.getAttribute("role") === "button" ||
          (element.tagName === "INPUT" && /^(button|submit)$/i.test(element.type)),
      };
    };`;
}

/**
 * Libellé fourni : cherche un lien ou un bouton visible dont le libellé correspond
 * exactement (insensible à la casse, aux accents et aux espaces).
 */
async function findExactClickables(tabId, label) {
  const normalizedLabel = normalizeLinkLabelKey(label);
  const expression = `(() => {
    const target = ${JSON.stringify(normalizedLabel)};
    ${clickableHelpersSource()}
    const elements = Array.from(document.querySelectorAll(${JSON.stringify(CLICKABLE_SELECTOR)}));
    elements.forEach((element, index) => { element.dataset.instavaIndex = String(index); });
    return elements
      .filter((element) => isVisible(element) && normalize(labelOf(element)) === target)
      .map((element) => describe(element));
  })()`;
  const result = await sendCDP(tabId, "Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error("Impossible de vérifier le libellé du lien ou du bouton dans la page.");
  if (!Array.isArray(result.result?.value)) throw new Error("La page n’a pas renvoyé les éléments cliquables visibles.");
  return result.result.value;
}

/**
 * Libellé vide : le bot clique tout seul le contrôle principal de la page
 * (lien ou bouton), en privilégiant la surface et le texte hors navigation.
 */
async function findPrimaryLink(tabId) {
  const expression = `(() => {
    const NAV = 'header, nav, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"]';
    ${clickableHelpersSource()}
    const elements = Array.from(document.querySelectorAll(${JSON.stringify(CLICKABLE_SELECTOR)}));
    elements.forEach((element, index) => { element.dataset.instavaIndex = String(index); });
    const visible = [];
    for (const element of elements) {
      if (!isVisible(element)) continue;
      if (element instanceof HTMLAnchorElement) {
        const rawHref = element.href || "";
        if (!rawHref) continue;
        const current = location.href.split('#')[0];
        if (rawHref.split('#')[0] === current && (rawHref.includes('#') || rawHref === '#')) continue;
        if (/^(javascript:|mailto:|tel:)/i.test(element.getAttribute('href') || '')) continue;
      }
      const description = describe(element);
      const inNavigation = Boolean(element.closest(NAV));
      const isControl = element.tagName === 'BUTTON' || element.getAttribute('role') === 'button' ||
        (element.tagName === 'INPUT' && /^(button|submit)$/i.test(element.type));
      // Aucun appel aux fonctions du panneau ici : ce code s'exécute DANS la
      // page, où bot-utils n'est pas chargé. Le classement est fait juste
      // après, côté panneau, avec la même fonction qu'avant (définition unique).
      visible.push({
        ...description,
        inNavigation,
        isControl,
      });
    }
    return visible;
  })()`;
  const result = await sendCDP(tabId, "Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error("Impossible de repérer les éléments cliquables de la page.");
  const links = Array.isArray(result.result?.value) ? result.result.value : [];
  if (!links.length) return { links, picked: null };
  // Classement ici, dans le panneau : `scoreClickable` vient de bot-utils, qui
  // n'existe pas dans la page. L'appeler dans le contexte de la page levait
  // « InstaVAUtils is not defined » et le cycle échouait sur
  // « Impossible de repérer les éléments cliquables de la page. »
  const scored = links.map((link) => {
    const ranking = InstaVAUtils.scoreClickable({
      text: link.text,
      href: link.href,
      area: link.area,
      kind: link.type,
      inNavigation: link.inNavigation,
      isControl: link.isControl,
      tagName: link.tagName,
      hasClickHandler: link.hasClickHandler,
    });
    return { ...link, score: ranking.score, bioLink: ranking.bioLink, actionButton: ranking.actionButton };
  });
  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 1) return { links: scored, picked: { ...scored[0], reason: `seul ${scored[0].type} visible` } };
  const main = scored.filter((link) => !link.inNavigation);
  const picked = (main.length ? main : scored)[0];
  return {
    links: scored,
    picked: { ...picked, reason: main.length ? `${picked.type} principal` : `${picked.type} principal (toute la page est en navigation)` },
  };
}

/** Clé de comparaison des libellés dans la page (casse, accents, espaces normalisés). */
function normalizeLinkLabelKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Démarre (ou réutilise) le worker Tesseract.js local.
 * Tout est servi depuis extension/vendor/ : aucune requête réseau, aucun script distant,
 * workerBlobURL désactivé car la CSP MV3 (worker-src 'self') refuse les workers blob:.
 */
function ensureOcrWorker(requestedLanguage) {
  const language = normalizeOcrLanguage(requestedLanguage);
  if (ocrWorker && loadedLanguage === language && ocrWorkerState === "ready") return Promise.resolve(ocrWorker);
  if (ocrReadyPromise) {
    if (ocrStartingLanguage === language) return ocrReadyPromise;
    return ocrReadyPromise.catch(() => {}).then(() => ensureOcrWorker(language));
  }
  ocrStartingLanguage = language;
  ocrReadyPromise = startOcrWorker(language).finally(() => {
    ocrReadyPromise = null;
    ocrStartingLanguage = "";
  });
  return ocrReadyPromise;
}

async function startOcrWorker(language) {
  await shutdownOcrWorker("");
  if (typeof Tesseract === "undefined" || typeof Tesseract.createWorker !== "function") {
    throw new Error("Le moteur OCR local est introuvable : extension/vendor/tesseract.min.js n’a pas été chargé.");
  }
  if (typeof Worker === "undefined") {
    throw new Error("Les Web Workers sont indisponibles : impossible de lancer l’OCR local.");
  }
  setOcrWorkerStatus(`Démarrage du moteur OCR local (${language})…`);
  const assetBase = typeof chrome !== "undefined" && chrome.runtime?.getURL
    ? chrome.runtime.getURL(OCR_ASSET_BASE)
    : OCR_ASSET_BASE;
  const options = buildOcrWorkerOptions(assetBase);
  options.logger = (message) => {
    if (!message || typeof message.progress !== "number") return;
    if (!/loading|initializ|recogni/i.test(message.status || "")) return;
    setOcrWorkerStatus(`${message.status} · ${Math.round(message.progress * 100)} % (${language})`);
  };
  let worker;
  try {
    worker = await Tesseract.createWorker(language, Tesseract.OEM.LSTM_ONLY, options);
  } catch (error) {
    const detail = String(error && error.message ? error.message : error);
    const hint = /worker|importscripts|blob|fetch|network|csp/i.test(detail)
      ? " Vérifie que extension/vendor/ contient worker.min.js, tesseract-core-*.wasm.js et lang-data/*.traineddata.gz, puis recharge l’extension."
      : "";
    throw new Error(`Le moteur OCR local n’a pas pu démarrer (${detail})${hint}`);
  }
  if (!worker || typeof worker.recognize !== "function") {
    throw new Error("Le worker OCR ne répond pas correctement.");
  }
  try {
    await worker.setParameters({ preserve_interword_spaces: "1" });
  } catch { /* paramètre optionnel */ }
  ocrWorker = worker;
  loadedLanguage = language;
  ocrWorkerState = "ready";
  setOcrWorkerStatus(`Moteur OCR prêt (${language}, local).`);
  return worker;
}

async function shutdownOcrWorker(reason = "", message = "") {
  const worker = ocrWorker;
  ocrWorker = null;
  loadedLanguage = "";
  ocrWorkerState = "idle";
  if (worker) {
    try { await worker.terminate(); } catch { /* worker déjà arrêté */ }
  }
  if (message) setOcrWorkerStatus(message);
  else setOcrWorkerStatus(reason ? `Moteur OCR arrêté (${reason}).` : "Moteur OCR arrêté.");
}

function setOcrWorkerStatus(text) {
  if (ocrWorkerStatusNode) ocrWorkerStatusNode.textContent = text;
}

function base64ToBlob(base64, type) {
  const binary = atob(String(base64 || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

/**
 * Lit l’écran via Tesseract.js et renvoie le texte, les mots avec leur boîte
 * et la taille réelle de l’image (les coordonnées TSV y sont exprimées).
 */
async function readScreen(base64) {
  if (!ocrWorker || ocrWorkerState !== "ready") {
    throw new Error("Le moteur OCR local n’est pas initialisé.");
  }
  const blob = base64ToBlob(base64, "image/jpeg");
  let width = 0;
  let height = 0;
  try {
    const bitmap = await createImageBitmap(blob);
    width = bitmap.width;
    height = bitmap.height;
    bitmap.close?.();
  } catch { /* dimensions facultatives, l’échelle vaudra 1 */ }

  ocrWorkerState = "busy";
  try {
    // Output explicite : sans `text`, Tesseract v6 ne renvoie pas result.data.text.
    const result = await ocrWorker.recognize(blob, {}, { text: true, tsv: true });
    return {
      text: String(result?.data?.text || ""),
      words: parseTsv(String(result?.data?.tsv || "")),
      width,
      height,
    };
  } finally {
    ocrWorkerState = "ready";
  }
}

function parseTsv(tsv) {
  const words = [];
  for (const row of tsv.split(/\r?\n/).slice(1)) {
    const columns = row.split("\t");
    if (Number(columns[0]) !== 5 || columns.length < 12) continue;
    const [left, top, width, height] = columns.slice(6, 10).map(Number);
    const confidence = Number(columns[10]);
    const text = columns.slice(11).join("\t").trim();
    if (!text || ![left, top, width, height].every(Number.isFinite)) continue;
    words.push({
      text,
      confidence: Number.isFinite(confidence) ? confidence : 0,
      bbox: { x0: left, y0: top, x1: left + width, y1: top + height },
    });
  }
  return words;
}

function findOcrPhrase(words, phrase) {
  const targetTokens = normalizeText(phrase).split(" ").filter(Boolean);
  if (!targetTokens.length) return null;
  const usable = words
    .filter((word) => Number(word.confidence ?? 100) >= MIN_OCR_CONFIDENCE)
    .map((word) => ({ word, centerY: (word.bbox.y0 + word.bbox.y1) / 2 }));
  const sorted = usable.sort((a, b) => a.centerY - b.centerY || a.word.bbox.x0 - b.word.bbox.x0);
  const lines = [];

  for (const item of sorted) {
    const height = Math.max(1, item.word.bbox.y1 - item.word.bbox.y0);
    let line = lines.find((candidate) => Math.abs(candidate.centerY - item.centerY) <= Math.max(9, Math.min(height, candidate.height) * 0.55));
    if (!line) {
      line = { centerY: item.centerY, height, words: [] };
      lines.push(line);
    }
    line.words.push(item.word);
    line.centerY = line.words.reduce((sum, word) => sum + (word.bbox.y0 + word.bbox.y1) / 2, 0) / line.words.length;
    line.height = line.words.reduce((sum, word) => sum + word.bbox.y1 - word.bbox.y0, 0) / line.words.length;
  }

  for (const line of lines) {
    line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const tokens = [];
    for (const word of line.words) {
      for (const token of normalizeText(word.text).split(" ").filter(Boolean)) tokens.push({ token, word });
    }
    for (let start = 0; start <= tokens.length - targetTokens.length; start += 1) {
      const candidate = tokens.slice(start, start + targetTokens.length);
      if (!candidate.every((part, i) => part.token === targetTokens[i])) continue;
      const matchedWords = [...new Set(candidate.map((part) => part.word))];
      const confidence = matchedWords.reduce((sum, word) => sum + Number(word.confidence ?? 100), 0) / matchedWords.length;
      const x0 = Math.min(...matchedWords.map((word) => word.bbox.x0));
      const y0 = Math.min(...matchedWords.map((word) => word.bbox.y0));
      const x1 = Math.max(...matchedWords.map((word) => word.bbox.x1));
      const y1 = Math.max(...matchedWords.map((word) => word.bbox.y1));
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, confidence };
    }
  }
  return null;
}

function normalizeText(text) {
  return String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function waitForComplete(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Délai dépassé en attendant le chargement de la page."));
    }, timeoutMs);
    const onUpdated = (updatedTabId, changeInfo, tab) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        cleanup();
        resolve(tab);
      }
    };
    const onRemoved = (removedTabId) => {
      if (removedTabId === tabId) {
        cleanup();
        reject(new Error("L'onglet a été fermé."));
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
}

async function observeDuringLoad(tabId, isFinished) {
  while (!isFinished() && !stopRequested) {
    try {
      renderScreenshot(await captureScreen(tabId));
      const tab = await chromeCall(chrome.tabs.get, tabId);
      currentUrlNode.textContent = tab.url || "Chargement…";
    } catch {
      // Une capture peut échouer pendant un changement de document; réessayer au cycle suivant.
    }
    await delay(900);
  }
}

async function waitForStableUrl(tabId, capturePreview = true) {
  const started = Date.now();
  let tab = await chromeCall(chrome.tabs.get, tabId);
  let lastUrl = tab.url || "";
  let stableSince = Date.now();
  let lastPreviewAt = 0;
  while (Date.now() - started < REDIRECT_MAX_WAIT_MS) {
    if (stopRequested) throw new Error("Traitement arrêté.");
    await delay(250);
    tab = await chromeCall(chrome.tabs.get, tabId);
    const nextUrl = tab.url || "";
    if (nextUrl !== lastUrl) {
      lastUrl = nextUrl;
      stableSince = Date.now();
      currentUrlNode.textContent = nextUrl;
    }
    if (capturePreview && Date.now() - lastPreviewAt >= 1000) {
      try { renderScreenshot(await captureScreen(tabId)); } catch { /* écran en transition */ }
      lastPreviewAt = Date.now();
    }
    if (tab.status === "complete" && Date.now() - stableSince >= REDIRECT_QUIET_MS) return tab;
  }
  return tab;
}

async function captureScreen(tabId) {
  const result = await sendCDP(tabId, "Page.captureScreenshot", {
    format: "jpeg",
    quality: 82,
    fromSurface: true,
    captureBeyondViewport: false,
  });
  return result.data;
}

async function clickAt(tabId, x, y) {
  await sendCDP(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await sendCDP(tabId, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await sendCDP(tabId, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  await delay(650);
}

function sendCDP(tabId, method, params = {}) {
  return chromeCall(chrome.debugger.sendCommand, { tabId }, method, params);
}

function chromeCall(apiMethod, ...args) {
  return new Promise((resolve, reject) => {
    apiMethod(...args, (result) => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
  });
}

function showOcrText(text) {
  ocrTextNode.textContent = text || "Aucun texte détecté.";
}

function renderScreenshot(base64) {
  screenPreview.src = `data:image/jpeg;base64,${base64}`;
  screenPreview.hidden = false;
  previewEmpty.hidden = true;
}

function excerpt(text, maxLength) {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}

function askConfirmation(description) {
  return new Promise((resolve) => {
    const dialog = $("confirmDialog");
    const form = $("confirmForm");
    $("confirmText").textContent = description;
    const cleanup = () => {
      form.removeEventListener("submit", onSubmit);
      dialog.removeEventListener("cancel", onCancel);
    };
    const onSubmit = (event) => {
      event.preventDefault();
      const approved = event.submitter?.id === "confirmYes";
      dialog.close();
      cleanup();
      resolve(approved);
    };
    const onCancel = (event) => {
      event.preventDefault();
      dialog.close();
      cleanup();
      resolve(false);
    };
    form.addEventListener("submit", onSubmit);
    dialog.addEventListener("cancel", onCancel);
    dialog.showModal();
  });
}

/* ------------------------ pont vers le serveur InstaVA --------------------- */

// État du pont : l'adresse, le jeton (jamais le mot de passe) et un drapeau
// pour que deux sondages ne tournent jamais en même temps.
let bridgeClient = null;
let bridgeSettings = { serverUrl: "", email: "", token: "" };
let bridgeRunning = false;
let bridgePoller = null;

const bridgeServerInput = document.getElementById("bridgeServer");
const bridgeEmailInput = document.getElementById("bridgeEmail");
const bridgePasswordInput = document.getElementById("bridgePassword");
const bridgeConnectButton = document.getElementById("bridgeConnect");
const bridgeDisconnectButton = document.getElementById("bridgeDisconnect");
const bridgeBadge = document.getElementById("bridgeBadge");
const bridgeFeedback = document.getElementById("bridgeFeedback");

function setBridgeFeedback(message, isError = false) {
  if (!bridgeFeedback) return;
  bridgeFeedback.hidden = !message;
  bridgeFeedback.textContent = message || "";
  bridgeFeedback.classList.toggle("error", Boolean(isError));
}

function renderBridgeState() {
  const connected = Boolean(bridgeSettings.token && bridgeSettings.serverUrl);
  if (bridgeBadge) {
    bridgeBadge.textContent = connected
      ? (bridgeRunning ? "connecté · en attente" : "connecté")
      : "déconnecté";
    bridgeBadge.classList.toggle("good", connected);
  }
  if (bridgeDisconnectButton) bridgeDisconnectButton.hidden = !connected;
  if (bridgeConnectButton) bridgeConnectButton.textContent = connected ? "Reconnecter" : "Se connecter";
  // Les identifiants ne sont jamais réaffichés après connexion.
  if (bridgePasswordInput && connected) bridgePasswordInput.value = "";
}

/**
 * Initialise le pont au chargement du panneau.
 *
 * On vérifie d'abord que le script `bridge-client.js` est bien chargé : s'il
 * manque, le panneau doit rester utilisable en local plutôt que de planter au
 * démarrage sur un `InstaVABridge` indéfini.
 */
async function initializeBridge() {
  if (!globalThis.InstaVABridge) {
    setBridgeFeedback("Pont indisponible : recharge l’extension.", true);
    return;
  }
  await loadBridgeSettings();
}

async function loadBridgeSettings() {
  try {
    const stored = await chrome.storage.local.get(InstaVABridge.STORAGE_BRIDGE_KEY);
    const saved = stored[InstaVABridge.STORAGE_BRIDGE_KEY] || {};
    bridgeSettings = {
      serverUrl: saved.serverUrl || "",
      email: saved.email || "",
      token: saved.token || "",
    };
  } catch {
    bridgeSettings = { serverUrl: "", email: "", token: "" };
  }
  if (bridgeServerInput) bridgeServerInput.value = bridgeSettings.serverUrl;
  if (bridgeEmailInput) bridgeEmailInput.value = bridgeSettings.email;
  if (bridgeSettings.token) startBridgePolling();
  renderBridgeState();
}

async function saveBridgeSettings(patch) {
  bridgeSettings = { ...bridgeSettings, ...patch };
  await chrome.storage.local.set({ [InstaVABridge.STORAGE_BRIDGE_KEY]: bridgeSettings });
  renderBridgeState();
}

/**
 * Connexion au serveur.
 *
 * Le mot de passe ne quitte jamais cet appel : seul le jeton de session est
 * conservé, et il ne sert qu'à parler au serveur depuis l'extension.
 */
async function connectBridge() {
  const serverUrl = InstaVABridge.normalizeServerUrl(bridgeServerInput?.value);
  const email = String(bridgeEmailInput?.value || "").trim();
  const password = String(bridgePasswordInput?.value || "");
  if (!serverUrl) { setBridgeFeedback("Adresse invalide. Exemple : 69.10.53.68:8080", true); return; }
  if (!email || !password) { setBridgeFeedback("Renseigne l’e-mail et le mot de passe.", true); return; }

  setBridgeFeedback("Connexion…");
  bridgeConnectButton.disabled = true;
  try {
    const response = await fetch(`${serverUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Erreur ${response.status}.`);
    if (!payload.sessionToken) throw new Error("Le serveur n’a pas renvoyé de jeton de session.");
    bridgePasswordInput.value = "";
    await saveBridgeSettings({ serverUrl, email, token: payload.sessionToken });
    bridgeClient = InstaVABridge.createBridgeClient({ serverUrl, token: payload.sessionToken });
    setBridgeFeedback(`Connecté à ${serverUrl}.`);
    startBridgePolling();
  } catch (error) {
    setBridgeFeedback(InstaVABridge.describeError(error), true);
  } finally {
    bridgeConnectButton.disabled = false;
  }
}

async function disconnectBridge() {
  bridgeRunning = false;
  if (bridgePoller) { clearTimeout(bridgePoller); bridgePoller = null; }
  await saveBridgeSettings({ token: "" });
  bridgeClient = null;
  setBridgeFeedback("Déconnecté. L’extension utilise de nouveau ses cibles locales.");
}

/**
 * Boucle de sondage : réclame une visite, l'exécute, rend compte.
 *
 * Elle ne démarre que si un jeton existe. Rien n'est réclamé tant que
 * l'utilisateur n'a pas lancé une série depuis l'application : le serveur
 * répond « rien à faire » et la boucle attend.
 */
function startBridgePolling() {
  if (bridgePoller) return;
  const tick = async () => {
    bridgePoller = null;
    if (!bridgeSettings.token || !bridgeSettings.serverUrl) { renderBridgeState(); return; }
    if (running) {
      // Une série locale tourne : on ne mélange pas les deux moteurs.
      bridgePoller = setTimeout(tick, 5000);
      return;
    }
    let delay = InstaVABridge.DEFAULT_POLL_MS;
    try {
      if (!bridgeClient) {
        bridgeClient = InstaVABridge.createBridgeClient({
          serverUrl: bridgeSettings.serverUrl,
          token: bridgeSettings.token,
        });
      }
      const { work, retryAfterMs } = await bridgeClient.next();
      delay = retryAfterMs || InstaVABridge.DEFAULT_POLL_MS;
      if (work) {
        await runBridgeWork(work);
        delay = 500;
      }
      bridgeRunning = false;
    } catch (error) {
      bridgeRunning = false;
      const message = InstaVABridge.describeError(error);
      setBridgeFeedback(message, true);
      // Jeton expiré : on cesse de sonder, l'utilisateur doit se reconnecter.
      if (/reconnecte-toi/i.test(message)) {
        await saveBridgeSettings({ token: "" });
        bridgeClient = null;
        renderBridgeState();
        return;
      }
      delay = InstaVABridge.DEFAULT_ERROR_BACKOFF_MS;
    }
    renderBridgeState();
    bridgePoller = setTimeout(tick, Math.max(500, delay));
  };
  bridgePoller = setTimeout(tick, 300);
}

/** Exécute une visite réclamée, puis rend toujours compte, même en cas d'erreur. */
async function runBridgeWork(work) {
  const { visit, target } = work;
  bridgeRunning = true;
  renderBridgeState();
  const localTarget = {
    pseudo: target.pseudo,
    url: target.url,
    linkLabel: target.linkLabel || "",
    mode: "goal",
    executionTarget: 1,
    durationDays: 1,
  };
  setStatus(`Visite depuis le serveur : ${target.pseudo}`);
  addLog(`Serveur · ${target.pseudo}`, `Visite planifiée par l’application (${new Date().toLocaleTimeString()}).`);
  try {
    const focusedTabs = await chromeCall(chrome.tabs.query, { active: true, lastFocusedWindow: true });
    const windowId = focusedTabs[0]?.windowId;
    // Les proxys viennent du serveur, au format d'import commun.
    const proxies = (work.proxies || []).map(InstaVABridge.parseServerProxyLine).filter(Boolean);
    const proxy = proxies.length ? proxies[Math.floor(Math.random() * proxies.length)] : null;
    const outcome = await executeTargetRun(localTarget, 1, 1, windowId, proxy, null, { skipConfirm: true });
    if (outcome.status === "success" || outcome.status === "blocked" || outcome.status === "challenged") {
      await bridgeClient.report({
        visitId: visit.id,
        status: outcome.status === "success" ? "success" : "failed",
        clickLabel: clickedLabelOf(outcome),
        message: outcome.status === "success" ? "" : (outcome.error || "Page bloquée ou vérification demandée."),
      });
    } else if (outcome.status === "skipped") {
      // Rien n'a été cliqué : on remet la visite en attente plutôt que de la
      // compter comme un échec dont le proxy serait responsable.
      await bridgeClient.report({ visitId: visit.id, status: "cancelled" });
    } else {
      await bridgeClient.report({
        visitId: visit.id,
        status: "failed",
        message: outcome.error || "La visite n’a pas abouti.",
      });
    }
  } catch (error) {
    // Ne jamais laisser une visite réservée sans compte rendu : elle serait
    // bloquée en « en cours » et jamais rejouée.
    try {
      await bridgeClient.report({ visitId: visit.id, status: "failed", message: error.message });
    } catch { /* le serveur la reprendra après le délai d'expiration */ }
    addLog(`Serveur · ${target.pseudo}`, error.message, true);
  } finally {
    bridgeRunning = false;
    renderBridgeState();
  }
}

/** Libellé cliqué, quel que soit le champ renvoyé par le moteur. */
function clickedLabelOf(outcome) {
  const value = outcome && (outcome.clickLabel || outcome.click_label || outcome.label);
  return value ? String(value).slice(0, 120) : "";
}

function addLog(title, body, isError = false) {
  const item = document.createElement("li");
  if (isError) item.classList.add("error");
  const strong = document.createElement("strong");
  strong.textContent = title;
  const detail = document.createElement("div");
  detail.textContent = body;
  item.append(strong, detail);
  logNode.prepend(item);
}

function setStatus(text) {
  statusNode.textContent = text;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
