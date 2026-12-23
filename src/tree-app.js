/**
 * Shared interactive pedigree tree & detail panel controller.
 * Supports collapsible deeper generations (+N pills), Expand All / Collapse to 4 Gen,
 * zoom / Fit controls, and auto-expanding paths when jumping from History or Detail cards.
 */
export function initFamilyTree(config) {
  const tabsEl = document.getElementById("branch-tabs");
  const treeTitleEl = document.getElementById("tree-branch-title");
  const treeBarEl = document.querySelector(".tree-bar");
  const treeScrollEl = document.querySelector(".tree-scroll");
  const treeCanvasEl = document.getElementById("tree-canvas");
  const detailEl = document.getElementById("detail-window");
  const historyEl = document.getElementById("history-section");

  const DEFAULT_VISIBLE_DEPTH = 3; // 0: root, 1: parents, 2: grandparents, 3: great-grandparents (4 generations)
  const urlBranch = new URLSearchParams(window.location.search).get("branch");
  let activeBranchKey = urlBranch && config.branches[urlBranch] ? urlBranch : config.defaultBranch;
  let selectedId = null;

  // Per-branch UI state
  const expandedByBranch = {};
  let zoom = 1;
  let naturalWidth = 0;
  let naturalHeight = 0;

  // Inject toolbar controls into .tree-bar once
  let expandAllBtn = null;
  let zoomOutBtn = null;
  let zoomFitBtn = null;
  let zoomInBtn = null;
  let zoomLabelEl = null;

  function ensureToolbar() {
    if (!treeBarEl || treeBarEl.querySelector(".tree-controls")) return;
    const controls = document.createElement("div");
    controls.className = "tree-controls";

    expandAllBtn = document.createElement("button");
    expandAllBtn.type = "button";
    expandAllBtn.className = "t-btn t-btn-expand";
    expandAllBtn.id = "btn-expand-toggle";
    expandAllBtn.addEventListener("click", () => {
      const branch = getBranch();
      const exp = getExpandedSet();
      const expandableIds = getAllExpandableIds(branch);
      const allExpanded = expandableIds.length > 0 && expandableIds.every((id) => exp.has(id));
      exp.clear();
      if (!allExpanded) {
        expandableIds.forEach((id) => exp.add(id));
      }
      renderTree();
      applyZoom(zoom);
    });

    const zoomGroup = document.createElement("div");
    zoomGroup.className = "zoom-group";
    zoomGroup.setAttribute("role", "group");
    zoomGroup.setAttribute("aria-label", "Tree zoom controls");

    zoomOutBtn = document.createElement("button");
    zoomOutBtn.type = "button";
    zoomOutBtn.className = "t-btn t-btn-zoom";
    zoomOutBtn.id = "btn-zoom-out";
    zoomOutBtn.setAttribute("aria-label", "Zoom out");
    zoomOutBtn.textContent = "−";
    zoomOutBtn.addEventListener("click", () => applyZoom(clampZoom(zoom - 0.15)));

    zoomFitBtn = document.createElement("button");
    zoomFitBtn.type = "button";
    zoomFitBtn.className = "t-btn t-btn-fit";
    zoomFitBtn.id = "btn-zoom-fit";
    zoomFitBtn.textContent = "Fit";
    zoomFitBtn.addEventListener("click", () => fitTreeToViewport());

    zoomInBtn = document.createElement("button");
    zoomInBtn.type = "button";
    zoomInBtn.className = "t-btn t-btn-zoom";
    zoomInBtn.id = "btn-zoom-in";
    zoomInBtn.setAttribute("aria-label", "Zoom in");
    zoomInBtn.textContent = "+";
    zoomInBtn.addEventListener("click", () => applyZoom(clampZoom(zoom + 0.15)));

    zoomLabelEl = document.createElement("span");
    zoomLabelEl.className = "zoom-readout";
    zoomLabelEl.textContent = "100%";

    zoomGroup.appendChild(zoomOutBtn);
    zoomGroup.appendChild(zoomFitBtn);
    zoomGroup.appendChild(zoomInBtn);
    zoomGroup.appendChild(zoomLabelEl);

    controls.appendChild(expandAllBtn);
    controls.appendChild(zoomGroup);
    treeBarEl.appendChild(controls);
  }

  function getBranch() {
    return config.branches[activeBranchKey];
  }

  function getExpandedSet() {
    if (!expandedByBranch[activeBranchKey]) {
      expandedByBranch[activeBranchKey] = new Set();
    }
    return expandedByBranch[activeBranchKey];
  }

  function clampZoom(z) {
    return Math.round(Math.max(0.45, Math.min(1.35, z)) * 100) / 100;
  }

  function countAncestors(personId, peopleMap, seen = new Set()) {
    const person = peopleMap[personId];
    if (!person) return 0;
    let total = 0;
    [person.fatherId, person.motherId].forEach((pid) => {
      if (pid && peopleMap[pid] && !seen.has(pid)) {
        seen.add(pid);
        total += 1 + countAncestors(pid, peopleMap, seen);
      }
    });
    return total;
  }

  function getAllExpandableIds(branch) {
    const ids = [];
    function walk(id, depth) {
      const p = branch.people[id];
      if (!p) return;
      const pids = [p.fatherId, p.motherId].filter((x) => x && branch.people[x]);
      if (depth >= DEFAULT_VISIBLE_DEPTH && pids.length > 0) {
        ids.push(id);
      }
      pids.forEach((pid) => walk(pid, depth + 1));
    }
    walk(branch.rootId, 0);
    return ids;
  }

  function findPathToPerson(branch, targetId) {
    const path = [];
    function dfs(id) {
      const p = branch.people[id];
      if (!p) return false;
      path.push(id);
      if (id === targetId) return true;
      const pids = [p.fatherId, p.motherId].filter((x) => x && branch.people[x]);
      for (const pid of pids) {
        if (dfs(pid)) return true;
      }
      path.pop();
      return false;
    }
    dfs(branch.rootId);
    return path;
  }

  function ensurePersonVisible(id) {
    const branch = getBranch();
    const path = findPathToPerson(branch, id);
    if (!path.length) return false;
    const exp = getExpandedSet();
    let changed = false;
    // Any ancestor along the path at depth >= DEFAULT_VISIBLE_DEPTH before targetId must be expanded
    for (let i = DEFAULT_VISIBLE_DEPTH; i < path.length - 1; i++) {
      if (!exp.has(path[i])) {
        exp.add(path[i]);
        changed = true;
      }
    }
    return changed;
  }

  function updateExpandAllButton() {
    if (!expandAllBtn) return;
    const branch = getBranch();
    const expandableIds = getAllExpandableIds(branch);
    if (!expandableIds.length) {
      expandAllBtn.hidden = true;
      return;
    }
    expandAllBtn.hidden = false;
    const exp = getExpandedSet();
    const allExpanded = expandableIds.every((id) => exp.has(id));
    expandAllBtn.textContent = allExpanded ? "Collapse to 4 Gen" : "Expand All";
    expandAllBtn.setAttribute("aria-pressed", allExpanded ? "true" : "false");
  }

  function measureNaturalSize() {
    const rootWrap = treeCanvasEl.querySelector(".pedigree-root");
    if (!rootWrap) return;
    const prevTransform = rootWrap.style.transform;
    rootWrap.style.transform = "scale(1)";
    naturalWidth = rootWrap.scrollWidth || rootWrap.offsetWidth;
    naturalHeight = rootWrap.scrollHeight || rootWrap.offsetHeight;
    rootWrap.style.transform = prevTransform;
  }

  function applyZoom(nextZoom) {
    zoom = clampZoom(nextZoom);
    const stage = treeCanvasEl.querySelector(".tree-zoom-stage");
    const rootWrap = treeCanvasEl.querySelector(".pedigree-root");
    if (!stage || !rootWrap) return;
    if (!naturalWidth || !naturalHeight) measureNaturalSize();
    rootWrap.style.transform = "scale(" + zoom + ")";
    stage.style.width = Math.ceil(naturalWidth * zoom) + "px";
    stage.style.height = Math.ceil(naturalHeight * zoom) + "px";
    if (zoomLabelEl) zoomLabelEl.textContent = Math.round(zoom * 100) + "%";
  }

  function fitTreeToViewport() {
    measureNaturalSize();
    if (!treeScrollEl || !naturalWidth) return;
    const availW = Math.max(260, treeScrollEl.clientWidth - 40);
    const fitZ = clampZoom(Math.min(1, availW / naturalWidth));
    applyZoom(fitZ);
    treeScrollEl.scrollLeft = 0;
  }

  function renderTabs() {
    tabsEl.innerHTML = "";
    Object.entries(config.branches).forEach(([key, branch]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.id = "tab-" + key;
      btn.setAttribute("aria-selected", key === activeBranchKey ? "true" : "false");
      btn.textContent = branch.tabLabel;
      btn.addEventListener("click", () => {
        if (key === activeBranchKey) return;
        activeBranchKey = key;
        selectedId = branch.defaultSelectedId;
        zoom = 1;
        renderAll();
      });
      tabsEl.appendChild(btn);
    });
  }

  function dotClassFor(person) {
    if (person.confidence === "verified") return { cls: "dot-verified", title: "Verified record" };
    if (person.confidence === "hint") return { cls: "dot-hint", title: "Ancestry tree hint" };
    return { cls: "dot-published", title: "Published / cemetery record" };
  }

  function createPersonCard(person, isRoot) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "p-card" + (isRoot ? " is-root" : "") + (person.id === selectedId ? " is-selected" : "");
    btn.dataset.personId = person.id;
    btn.setAttribute("aria-pressed", person.id === selectedId ? "true" : "false");

    const top = document.createElement("div");
    top.className = "p-card-top";

    const gen = document.createElement("span");
    gen.className = "p-gen";
    gen.textContent = person.generationLabel;
    top.appendChild(gen);

    const badges = document.createElement("span");
    badges.className = "p-badges";
    if (person.military) {
      const mil = document.createElement("span");
      mil.className = "p-mil";
      mil.title = "Military service";
      mil.textContent = "★";
      badges.appendChild(mil);
    }
    if (!person.living) {
      const d = dotClassFor(person);
      const dot = document.createElement("span");
      dot.className = "dot " + d.cls;
      dot.title = d.title;
      badges.appendChild(dot);
    }
    top.appendChild(badges);
    btn.appendChild(top);

    const name = document.createElement("div");
    name.className = "p-name";
    name.textContent = person.shortName || person.name;
    btn.appendChild(name);

    if (person.living) {
      if (person.livingNote) {
        const note = document.createElement("div");
        note.className = "p-place";
        note.textContent = person.livingNote;
        btn.appendChild(note);
      }
    } else {
      if (person.years) {
        const meta = document.createElement("div");
        meta.className = "p-meta";
        meta.textContent = person.years;
        btn.appendChild(meta);
      }
      if (person.shortPlace) {
        const place = document.createElement("div");
        place.className = "p-place";
        place.textContent = person.shortPlace;
        btn.appendChild(place);
      }
    }

    btn.addEventListener("click", () => {
      selectedId = person.id;
      updateSelectionUI();
      renderDetail();
    });

    return btn;
  }

  function buildBranchNode(personId, peopleMap, depth = 0) {
    const person = peopleMap[personId];
    if (!person) return null;

    const parentIds = [person.fatherId, person.motherId].filter((id) => id && peopleMap[id]);
    const hasParents = parentIds.length > 0;
    const exp = getExpandedSet();
    const isCollapsibleDepth = depth >= DEFAULT_VISIBLE_DEPTH && hasParents;
    const isExpanded = !isCollapsibleDepth || exp.has(personId);
    const showParents = hasParents && isExpanded;

    const wrapper = document.createElement("div");
    wrapper.className = "pedigree-branch" + (showParents ? " has-parents" : "");

    const nodeCol = document.createElement("div");
    nodeCol.className = "pedigree-node-col";

    const cardWrap = document.createElement("div");
    cardWrap.className = "p-card-wrap";
    cardWrap.appendChild(createPersonCard(person, depth === 0));

    if (isCollapsibleDepth) {
      const hiddenCount = countAncestors(personId, peopleMap);
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "expand-pill" + (isExpanded ? " is-open" : "");
      pill.dataset.expandId = personId;
      pill.setAttribute("aria-expanded", isExpanded ? "true" : "false");
      pill.title = isExpanded
        ? "Collapse earlier ancestors of " + person.name
        : "Expand " + hiddenCount + " earlier ancestor" + (hiddenCount === 1 ? "" : "s") + " of " + person.name;
      pill.textContent = isExpanded ? "−" : "+" + hiddenCount;
      pill.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (exp.has(personId)) {
          exp.delete(personId);
        } else {
          exp.add(personId);
        }
        renderTree();
        applyZoom(zoom);
      });
      cardWrap.appendChild(pill);
    }

    nodeCol.appendChild(cardWrap);
    wrapper.appendChild(nodeCol);

    if (showParents) {
      const parentsCol = document.createElement("div");
      parentsCol.className = "pedigree-parents";
      parentIds.forEach((pid) => {
        const row = document.createElement("div");
        row.className = "pedigree-parent-row";
        const sub = buildBranchNode(pid, peopleMap, depth + 1);
        if (sub) row.appendChild(sub);
        parentsCol.appendChild(row);
      });
      wrapper.appendChild(parentsCol);
    }

    return wrapper;
  }

  function updateSelectionUI() {
    treeCanvasEl.querySelectorAll(".p-card").forEach((el) => {
      const isSel = el.dataset.personId === selectedId;
      el.classList.toggle("is-selected", isSel);
      el.setAttribute("aria-pressed", isSel ? "true" : "false");
    });
  }

  function renderTree() {
    ensureToolbar();
    const branch = getBranch();
    treeTitleEl.textContent = branch.treeTitle;
    treeCanvasEl.innerHTML = "";

    const stage = document.createElement("div");
    stage.className = "tree-zoom-stage";

    const rootWrap = document.createElement("div");
    rootWrap.className = "pedigree-root";
    const built = buildBranchNode(branch.rootId, branch.people, 0);
    if (built) rootWrap.appendChild(built);

    stage.appendChild(rootWrap);
    treeCanvasEl.appendChild(stage);

    naturalWidth = 0;
    naturalHeight = 0;
    updateExpandAllButton();
    applyZoom(zoom);
  }

  function selectPersonById(id) {
    const branch = getBranch();
    if (!branch.people[id]) return;
    selectedId = id;
    if (ensurePersonVisible(id)) {
      renderTree();
    } else {
      updateSelectionUI();
    }
    renderDetail();
    const card = treeCanvasEl.querySelector('[data-person-id="' + id + '"]');
    if (card) {
      card.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }

  function renderDetail() {
    const branch = getBranch();
    const person = branch.people[selectedId] || branch.people[branch.defaultSelectedId];
    if (!person) return;

    const badgesHtml = [];
    if (person.living) {
      badgesHtml.push('<span class="badge badge-living">Living family · Names only</span>');
    } else if (person.confidence === "verified") {
      badgesHtml.push('<span class="badge badge-verified">Verified record</span>');
    } else if (person.confidence === "hint") {
      badgesHtml.push('<span class="badge badge-hint">Ancestry tree hint</span>');
    } else {
      badgesHtml.push('<span class="badge badge-published">Published / cemetery record</span>');
    }
    if (person.military) {
      badgesHtml.push('<span class="badge badge-military">★ ' + escapeHtml(person.militaryBadge || "Military service") + "</span>");
    }

    const facts = [];
    if (!person.living) {
      if (person.birth) facts.push({ k: "Born", v: person.birth });
      if (person.death) facts.push({ k: "Died", v: person.death });
      if (person.burial) facts.push({ k: "Burial", v: person.burial });
      if (person.marriage) facts.push({ k: "Marriage", v: person.marriage });
      if (person.occupation) facts.push({ k: "Occupation", v: person.occupation });
    }

    const relButtons = [];
    if (person.spouseId && branch.people[person.spouseId]) {
      relButtons.push({ label: "Spouse: " + branch.people[person.spouseId].name, id: person.spouseId });
    }
    if (person.fatherId && branch.people[person.fatherId]) {
      relButtons.push({ label: "Father: " + branch.people[person.fatherId].name, id: person.fatherId });
    }
    if (person.motherId && branch.people[person.motherId]) {
      relButtons.push({ label: "Mother: " + branch.people[person.motherId].name, id: person.motherId });
    }
    Object.values(branch.people).forEach((cand) => {
      if (cand.fatherId === person.id || cand.motherId === person.id) {
        relButtons.push({ label: "Child: " + cand.name, id: cand.id });
      }
    });

    const bioParas = (person.bio || [])
      .map((p) => "<p>" + escapeHtml(p) + "</p>")
      .join("");

    const calloutHtml = person.callout
      ? '<div class="callout"><div class="callout-text">' +
        escapeHtml(person.callout.text) +
        '</div><a class="callout-link" href="' +
        escapeHtml(person.callout.href) +
        '">' +
        escapeHtml(person.callout.label) +
        "</a></div>"
      : "";

    const factsHtml = facts.length
      ? '<dl class="facts">' +
        facts
          .map(
            (f) =>
              '<div class="fact-row"><dt>' +
              escapeHtml(f.k) +
              "</dt><dd>" +
              escapeHtml(f.v) +
              "</dd></div>"
          )
          .join("") +
        "</dl>"
      : "";

    const relHtml = relButtons.length
      ? '<div class="rel-box"><p class="rel-label">Connected on this tree</p><div class="rel-pills">' +
        relButtons
          .map(
            (r) =>
              '<button type="button" class="rel-pill" data-jump-id="' +
              escapeHtml(r.id) +
              '">' +
              escapeHtml(r.label) +
              "</button>"
          )
          .join("") +
        "</div></div>"
      : "";

    const timelineHtml =
      !person.living && person.timeline && person.timeline.length
        ? '<div class="timeline-box">' +
          '<p class="timeline-label">Life Timeline &amp; Census Records</p>' +
          '<ol class="timeline-list">' +
          person.timeline
            .map(
              (ev) =>
                '<li class="timeline-item">' +
                '<span class="timeline-year">' +
                escapeHtml(ev.year || "—") +
                "</span>" +
                '<div class="timeline-body">' +
                '<span class="timeline-event">' +
                escapeHtml(ev.label) +
                "</span>" +
                (ev.place ? '<span class="timeline-place"> · ' + escapeHtml(ev.place) + "</span>" : "") +
                (ev.detail ? '<div class="timeline-detail">' + escapeHtml(ev.detail) + "</div>" : "") +
                "</div>" +
                "</li>"
            )
            .join("") +
          "</ol>" +
          "</div>"
        : "";

    const notesHtml =
      !person.living && person.recordNotes && person.recordNotes.length
        ? '<div class="record-notes-box">' +
          '<p class="record-notes-label">Record Notes</p>' +
          person.recordNotes.map((n) => "<p>" + escapeHtml(n) + "</p>").join("") +
          "</div>"
        : "";

    const sourcesHtml =
      person.sources && person.sources.length
        ? person.sources.length > 4
          ? '<div class="sources-box">' +
            '<details class="sources-details">' +
            '<summary class="sources-summary">Verified Sources &amp; Records <span class="sources-count">' +
            person.sources.length +
            "</span></summary>" +
            '<ul class="sources-list">' +
            person.sources.map((s) => "<li>" + escapeHtml(s) + "</li>").join("") +
            "</ul>" +
            "</details>" +
            "</div>"
          : '<div class="sources-box"><p class="sources-label">Sources &amp; records</p><ul class="sources-list">' +
            person.sources.map((s) => "<li>" + escapeHtml(s) + "</li>").join("") +
            "</ul></div>"
        : "";

    detailEl.innerHTML =
      '<div class="detail-card">' +
      '<div class="detail-header">' +
      "<div>" +
      '<p class="detail-eyebrow">' +
      escapeHtml(person.relationLabel || person.generationLabel) +
      "</p>" +
      '<h2 class="detail-name">' +
      escapeHtml(person.name) +
      "</h2>" +
      (!person.living && person.datesLine
        ? '<p class="detail-dates">' + escapeHtml(person.datesLine) + "</p>"
        : "") +
      "</div>" +
      '<div class="badge-row">' +
      badgesHtml.join("") +
      "</div>" +
      "</div>" +
      '<div class="detail-grid">' +
      '<div class="detail-bio">' +
      bioParas +
      calloutHtml +
      timelineHtml +
      notesHtml +
      "</div>" +
      '<div class="detail-side">' +
      factsHtml +
      relHtml +
      "</div>" +
      "</div>" +
      sourcesHtml +
      "</div>";

    detailEl.querySelectorAll("[data-jump-id]").forEach((btn) => {
      btn.addEventListener("click", () => selectPersonById(btn.dataset.jumpId));
    });
  }

  const CONFIDENCE = {
    verified: { label: "Verified record", cls: "hist-badge-verified" },
    county: { label: "County history", cls: "hist-badge-county" },
    published: { label: "Published history", cls: "hist-badge-county" },
    tradition: { label: "Family tradition", cls: "hist-badge-tradition" },
    hint: { label: "Ancestry tree hint", cls: "hist-badge-hint" }
  };

  function inspectPerson(id) {
    const branch = getBranch();
    if (!branch.people[id]) return;
    selectedId = id;
    if (ensurePersonVisible(id)) {
      renderTree();
    } else {
      updateSelectionUI();
    }
    renderDetail();
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    detailEl.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    const card = treeCanvasEl.querySelector('[data-person-id="' + id + '"]');
    if (card && treeScrollEl) {
      const c = card.getBoundingClientRect();
      const s = treeScrollEl.getBoundingClientRect();
      treeScrollEl.scrollLeft += c.left - s.left - (s.width - c.width) / 2;
    }
  }

  function renderHistory() {
    if (!historyEl) return;
    const branch = getBranch();
    const items = (branch.historyHighlights || []).filter((h) => branch.people[h.personId]);
    if (!items.length) {
      historyEl.innerHTML = "";
      historyEl.hidden = true;
      return;
    }
    historyEl.hidden = false;
    const cards = items
      .map((h) => {
        const conf = CONFIDENCE[h.confidence] || CONFIDENCE.published;
        const person = branch.people[h.personId];
        return (
          '<article class="hist-card hist-' +
          escapeHtml(h.confidence || "published") +
          '">' +
          '<div class="hist-top">' +
          '<span class="hist-era">' +
          escapeHtml(h.era) +
          "</span>" +
          '<span class="hist-badge ' +
          conf.cls +
          '">' +
          escapeHtml(conf.label) +
          "</span>" +
          "</div>" +
          '<h3 class="hist-title">' +
          escapeHtml(h.title) +
          "</h3>" +
          '<p class="hist-text">' +
          escapeHtml(h.text) +
          "</p>" +
          '<div class="hist-actions">' +
          '<button type="button" class="hist-inspect" data-inspect-id="' +
          escapeHtml(h.personId) +
          '" aria-label="Inspect ' +
          escapeHtml(person.name) +
          ' on the tree">' +
          "<span>" +
          escapeHtml(h.personLabel || person.shortName || person.name) +
          '</span><span class="hist-arrow" aria-hidden="true">↑</span>' +
          "</button>" +
          (h.link
            ? '<a class="hist-link" href="' + escapeHtml(h.link.href) + '">' + escapeHtml(h.link.label) + "</a>"
            : "") +
          "</div>" +
          "</article>"
        );
      })
      .join("");

    historyEl.innerHTML =
      '<div class="history-frame">' +
      '<div class="history-head">' +
      '<p class="history-eyebrow">' +
      escapeHtml(branch.tabLabel) +
      "</p>" +
      '<h2 class="history-title" id="history-heading">Significant Connections to History</h2>' +
      '<p class="history-sub">Moments where this branch of the family touches larger history. Each card notes whether it rests on a verified family record, a published county or historical source, or family tradition.</p>' +
      "</div>" +
      '<div class="history-grid">' +
      cards +
      "</div>" +
      "</div>";

    historyEl.querySelectorAll("[data-inspect-id]").forEach((btn) => {
      btn.addEventListener("click", () => inspectPerson(btn.dataset.inspectId));
    });
  }

  function renderAll() {
    renderTabs();
    renderTree();
    renderDetail();
    renderHistory();
  }

  selectedId = getBranch().defaultSelectedId;
  renderAll();
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
