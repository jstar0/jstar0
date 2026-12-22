const state = { data: null, github: null, projectPictures: [], busy: false };

const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function field(label, control, className = "") {
  return `<label class="field ${className}"><span class="field-label">${label}</span>${control}</label>`;
}

function textInput(value, attributes = "") {
  return `<input type="text" value="${escapeHtml(value)}" ${attributes}>`;
}

function urlInput(value, attributes = "") {
  return `<input type="url" value="${escapeHtml(value)}" placeholder="https://github.com/..." ${attributes}>`;
}

function select(value, choices, attributes = "") {
  return `<select ${attributes}>${choices.map(([key, label]) => `<option value="${escapeHtml(key)}"${key === (value ?? "") ? " selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select>`;
}

function renderIdentity(data) {
  return [
    field("Name, read aloud (its picture is assets/wordmark.svg)", textInput(data.identity.name, 'data-identity="name" required'), "field-wide"),
    field("GitHub profile URL", urlInput(data.profileUrl, 'data-identity="profileUrl" required'), "field-half"),
    field("The name links to", urlInput(data.homepageUrl, 'data-identity="homepageUrl"'), "field-half"),
    field("Introduction", `<textarea data-identity="intro" rows="3" required>${escapeHtml(data.identity.intro)}</textarea>`, "field-wide")
  ].join("");
}

function heading(index, title, action) {
  const remove = action ? `<button class="remove-button" type="button" data-action="${action}" data-index="${index}" title="Remove" aria-label="Remove ${title} ${index + 1}">&times;</button>` : "";
  return `<div class="repeat-card-heading"><span class="repeat-number">${String(index + 1).padStart(2, "0")}</span><span class="repeat-title">${title}</span>${remove}</div>`;
}

function renderWorkstreams(data) {
  return data.workstreams.map((stream, index) => `
    <article class="repeat-card" data-workstream-index="${index}">${heading(index, "Workstream")}
      <div class="field-grid">
        ${field("Label", textInput(stream.label, 'data-field="label" required'), "field-wide")}
        ${field("Detail", textInput(stream.detail, 'data-field="detail" required'), "field-wide")}
      </div>
    </article>`).join("");
}

function renderStats(github) {
  const stats = [
    ["Merged pull requests", github.merges],
    ["Into other people's projects", github.projects],
    ["Of those, over 1k stars", github.popularMerges],
    ["Contributions, last year", github.contributions],
    ["Repositories in the language share", github.languageRepositories]
  ];
  return `${stats.map(([label, value]) => `<div class="stat"><span>${label}</span><strong>${value.toLocaleString("en-US")}</strong></div>`).join("")}
    <div class="stat stat-date"><span>Last sync</span><strong>${new Date(github.fetchedAt).toLocaleDateString()}</strong></div>`;
}

function renderUpstream(data) {
  return data.upstreamExamples.map((item, index) => `
    <article class="repeat-card compact-card" data-upstream-index="${index}">${heading(index, "Pull request", data.upstreamExamples.length > 1 ? "remove-upstream" : "")}
      <div class="field-grid">
        ${field("Repository", textInput(item.repository, 'data-field="repository" placeholder="owner/name" required'), "field-half")}
        ${field("Number", `<input type="number" min="1" value="${escapeHtml(item.pr)}" data-field="pr" required>`, "field-half")}
        ${field("What it does, in one line", textInput(item.summary, 'data-field="summary" required'), "field-wide")}
      </div>
    </article>`).join("");
}

/** Both lists on one page: the projects on show, then the ones behind "more". */
function allProjects(data) {
  return [...data.personalProjects.map((item) => ({ ...item, place: "shown" })), ...(data.moreProjects ?? []).map((item) => ({ ...item, place: "more" }))];
}

function renderProjects(data) {
  const projects = allProjects(data);
  if (!projects.length) return `<div class="empty-state">No projects yet. Add the first row below.</div>`;
  const pictures = [["", "None: a plain row that links to the address"], ...state.projectPictures.map((name) => [name, name])];
  return projects.map((item, index) => `
    <article class="repeat-card project-card" data-project-index="${index}">${heading(index, "Project", "remove-project")}
      <div class="field-grid">
        ${field("Title", textInput(item.title, 'data-field="title" required'), "field-half")}
        ${field("Note, such as its language", textInput(item.note, 'data-field="note"'), "field-half")}
        ${field("Description", `<textarea data-field="description" rows="2" required>${escapeHtml(item.description)}</textarea>`, "field-wide")}
        ${field("Address (leave empty if it is not public yet)", urlInput(item.url, 'data-field="url"'), "field-wide")}
        ${field("Where it stands", select(item.place, [["shown", "On show"], ["more", "Behind “more projects”"]], 'data-field="place"'), "field-half")}
        ${field("Picture it folds out", select(item.picture?.name, pictures, 'data-field="picture"'), "field-half picture-choice")}
        ${field("What the picture shows, for people who cannot see it", `<textarea data-field="alt" rows="2">${escapeHtml(item.picture?.alt)}</textarea>`, "field-wide picture-detail")}
        ${field("Shown when the mouse rests on the picture", textInput(item.picture?.tooltip, `data-field="tooltip" placeholder="Open ${escapeHtml(item.title)}"`), "field-wide picture-detail")}
      </div>
    </article>`).join("");
}

function renderLanguages(github) {
  return github.languages.map((language) => `
    <div class="language-row"><span>${escapeHtml(language.name)}</span><strong>${language.percentage.toFixed(2)}%</strong></div>`).join("");
}

function renderSource(github) {
  return `<span class="source-dot"></span><span><strong>@${escapeHtml(github.username)}</strong><small>Last sync ${new Date(github.fetchedAt).toLocaleString()}</small></span>`;
}

function render() {
  $("#identity-fields").innerHTML = renderIdentity(state.data);
  $("#workstream-list").innerHTML = renderWorkstreams(state.data);
  $("#stats-grid").innerHTML = renderStats(state.github);
  $("#upstream-list").innerHTML = renderUpstream(state.data);
  $("#project-list").innerHTML = renderProjects(state.data);
  $("#language-list").innerHTML = renderLanguages(state.github);
  $("#source-strip").innerHTML = renderSource(state.github);
}

function value(selector, root = document) {
  return root.querySelector(selector)?.value.trim() || "";
}

function collectData() {
  const fields = (name) => (card) => value(`[data-field="${name}"]`, card);
  const cards = (kind, read) => [...document.querySelectorAll(`[data-${kind}-index]`)].map(read);
  const [label, detail, repository, pr, summary, title, note, description, url, place, picture, alt, tooltip] =
    ["label", "detail", "repository", "pr", "summary", "title", "note", "description", "url", "place", "picture", "alt", "tooltip"].map(fields);
  const projects = cards("project", (card) => ({
    place: place(card),
    project: {
      title: title(card), description: description(card).replace(/\s+/g, " "), note: note(card) || undefined, url: url(card) || undefined,
      picture: picture(card) ? { name: picture(card), alt: alt(card).replace(/\s+/g, " "), tooltip: tooltip(card) || undefined } : undefined
    }
  }));
  const placed = (where) => projects.filter((item) => item.place === where).map((item) => item.project);
  return {
    ...state.data,
    profileUrl: value('[data-identity="profileUrl"]'),
    homepageUrl: value('[data-identity="homepageUrl"]') || undefined,
    identity: { name: value('[data-identity="name"]'), intro: value('[data-identity="intro"]').replace(/\s+/g, " ") },
    workstreams: cards("workstream", (card) => ({ label: label(card), detail: detail(card) })),
    upstreamExamples: cards("upstream", (card) => ({ repository: repository(card), pr: Number(pr(card)), summary: summary(card) })),
    personalProjects: placed("shown"),
    moreProjects: placed("more")
  };
}

function captureDraft() {
  if (!state.data) return false;
  state.data = collectData();
  return true;
}

function setStatus(message, tone = "") {
  const status = $("#save-status");
  status.textContent = message;
  status.dataset.tone = tone;
}

function setBusy(busy) {
  state.busy = busy;
  document.querySelectorAll("button").forEach((button) => { button.disabled = busy; });
  document.body.classList.toggle("is-busy", busy);
}

/** Most readers see the desktop layout, so lay the preview out at that width and scale it down; phones get their own. */
const DESKTOP_PREVIEW = 912;
new ResizeObserver(([{ contentRect: { width } }]) => {
  const scale = width < 480 ? 1 : Math.min(1, width / DESKTOP_PREVIEW);
  Object.assign($("#preview-frame").style, { width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})` });
}).observe($(".preview-frame-wrap"));

function reloadPreview() {
  $("#preview-frame").src = `/preview?updated=${Date.now()}`;
  $("#asset-status").textContent = "Generated assets refreshed.";
}

async function request(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok === false) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

async function loadProfile() {
  const payload = await request("/api/profile");
  state.data = payload.data;
  state.github = payload.github;
  state.projectPictures = payload.projectPictures;
  render();
  setStatus("Loaded", "ok");
}

async function saveProfile(event) {
  event.preventDefault();
  if (state.busy) return;
  try {
    const data = collectData();
    setBusy(true);
    setStatus("Saving and generating...", "busy");
    const payload = await request("/api/profile", { method: "POST", body: JSON.stringify({ data }) });
    state.data = payload.data;
    state.github = payload.github;
    render();
    reloadPreview();
    setStatus("Saved and generated", "ok");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setBusy(false);
  }
}

async function syncGithub() {
  if (state.busy) return;
  try {
    setBusy(true);
    setStatus("Reading public GitHub data...", "busy");
    captureDraft();
    const payload = await request("/api/sync", { method: "POST" });
    state.github = payload.github;
    render();
    reloadPreview();
    setStatus(`Synced @${payload.github.username} and drew the pictures again`, "ok");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setBusy(false);
  }
}

async function copyReadme() {
  try {
    const response = await fetch("/api/readme");
    const text = await response.text();
    await navigator.clipboard.writeText(text);
    setStatus("Generated README copied", "ok");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Could not copy README", "error");
  }
}

$("#profile-form").addEventListener("submit", saveProfile);
$("#sync-button").addEventListener("click", syncGithub);
$("#copy-readme").addEventListener("click", copyReadme);
$("#add-project").addEventListener("click", () => {
  if (state.busy || !captureDraft()) return;
  state.data.personalProjects.push({ title: "", description: "" });
  render();
  document.querySelector(`[data-project-index="${state.data.personalProjects.length - 1}"] [data-field="title"]`)?.focus();
});

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || state.busy || !captureDraft()) return;
  const index = Number(button.dataset.index);
  if (button.dataset.action === "remove-project") {
    const shown = state.data.personalProjects.length;
    if (index < shown) state.data.personalProjects.splice(index, 1);
    else state.data.moreProjects.splice(index - shown, 1);
  }
  if (button.dataset.action === "remove-upstream") state.data.upstreamExamples.splice(index, 1);
  render();
});

loadProfile().catch((error) => setStatus(error instanceof Error ? error.message : String(error), "error"));
