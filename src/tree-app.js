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
  let zoom = 1; // set to defaultZoom() on init
  let naturalWidth = 0;
  let naturalHeight = 0;
  const MIN_ZOOM = 0.3;
  // Person the viewport stays anchored on (null = branch root)
  let anchorId = null;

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
      anchorId = null;
      renderTree();
      anchorViewport(null, { keepFrameVisible: true });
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
    zoomOutBtn.addEventListener("click", () => { applyZoom(clampZoom(zoom - 0.15)); anchorViewport(); });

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
    zoomInBtn.addEventListener("click", () => { applyZoom(clampZoom(zoom + 0.15)); anchorViewport(); });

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
    return Math.round(Math.max(MIN_ZOOM, Math.min(1.35, z)) * 100) / 100;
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

  // Freeze the zoom transition while measuring/anchoring so bounding rects
  // reflect the final scale instead of a mid-transition frame.
  function freezeRoot(rootWrap) {
    rootWrap.style.transition = "none";
    void rootWrap.offsetWidth;
  }

  function measureNaturalSize() {
    const rootWrap = treeCanvasEl.querySelector(".pedigree-root");
    if (!rootWrap) return;
    freezeRoot(rootWrap);
    const prevTransform = rootWrap.style.transform;
    rootWrap.style.transform = "scale(1)";
    naturalWidth = rootWrap.offsetWidth;
    naturalHeight = rootWrap.offsetHeight;
    rootWrap.style.transform = prevTransform;
  }

  function applyZoom(nextZoom) {
    zoom = clampZoom(nextZoom);
    const stage = treeCanvasEl.querySelector(".tree-zoom-stage");
    const rootWrap = treeCanvasEl.querySelector(".pedigree-root");
    if (!stage || !rootWrap) return;
    freezeRoot(rootWrap);
    if (!naturalWidth || !naturalHeight) measureNaturalSize();
    rootWrap.style.transform = "scale(" + zoom + ")";
    stage.style.width = Math.ceil(naturalWidth * zoom) + "px";
    stage.style.height = Math.ceil(naturalHeight * zoom) + "px";
    if (zoomLabelEl) zoomLabelEl.textContent = Math.round(zoom * 100) + "%";
  }

  // Cap the tree window to a comfortable share of the screen so the native
  // scrollbars stay on screen, and shrink it to fit when the tree is shorter.
  function viewportCap() {
    const vh = window.innerHeight;
    return isMobileViewport()
      ? Math.min(540, Math.max(380, vh * 0.62))
      : Math.min(680, Math.max(420, vh * 0.68));
  }

  function sizeScrollViewport() {
    if (!treeScrollEl) return;
    const stage = treeCanvasEl.querySelector(".tree-zoom-stage");
    if (!stage) return;
    treeScrollEl.style.height = "";
    const cs = getComputedStyle(treeScrollEl);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const borderY = treeScrollEl.offsetHeight - treeScrollEl.clientHeight;
    const hbar = treeScrollEl.scrollWidth > treeScrollEl.clientWidth ? Math.max(0, borderY ? 0 : 0) : 0;
    const content = stage.offsetHeight + padY + borderY + hbar;
    // if a horizontal scrollbar is present it eats into clientHeight; add its size
    const sbH = Math.max(0, treeScrollEl.offsetHeight - treeScrollEl.clientHeight - borderY);
    const need = content + (treeScrollEl.scrollWidth > treeScrollEl.clientWidth ? sbH : 0);
    treeScrollEl.style.height = Math.ceil(Math.min(need, viewportCap())) + "px";
    treeScrollEl.style.maxHeight = Math.ceil(viewportCap()) + "px";
  }

  function cardFor(id) {
    if (id) {
      const c = treeCanvasEl.querySelector('.p-card[data-person-id="' + CSS.escape(id) + '"]');
      if (c) return c;
    }
    return treeCanvasEl.querySelector(".p-card.is-root");
  }

  // Scroll .tree-scroll so the anchor card (root by default) sits at the left
  // edge with its parents/grandparents to the right, vertically centered.
  function anchorViewport(id, opts = {}) {
    if (!treeScrollEl) return;
    sizeScrollViewport();
    const card = cardFor(id === undefined ? anchorId : id);
    if (!card) return;
    const node = card.closest(".p-node") || card;
    const s = treeScrollEl.getBoundingClientRect();
    const c = node.getBoundingClientRect();
    const cs = getComputedStyle(treeScrollEl);
    const padL = parseFloat(cs.paddingLeft) || 0;
    let left = treeScrollEl.scrollLeft + c.left - s.left - treeScrollEl.clientLeft - padL - 4;
    let top = treeScrollEl.scrollTop;
    const viewH = treeScrollEl.clientHeight;
    if (treeScrollEl.scrollHeight > viewH + 1) {
      top += c.top + c.height / 2 - (s.top + treeScrollEl.clientTop + viewH / 2);
    } else {
      top = 0;
    }
    treeScrollEl.scrollTo({ left: Math.max(0, left), top: Math.max(0, top), behavior: opts.smooth ? "smooth" : "auto" });
    if (opts.keepFrameVisible) ensureAnchorOnScreen(card);
  }

  // If the anchored card ended up outside the visible screen (e.g. the tall
  // header pushed the tree window down on a phone), scroll the page so the
  // tree window — and the anchored family — is on screen.
  function ensureAnchorOnScreen(card) {
    const c = card.getBoundingClientRect();
    const s = treeScrollEl.getBoundingClientRect();
    const visTop = Math.max(s.top, 0);
    const visBot = Math.min(s.bottom, window.innerHeight);
    const cardVisible = c.top >= visTop - 1 && c.bottom <= visBot + 1;
    // Also treat the view as poor when less than ~75% of the tree window is on screen.
    const windowMostlyVisible = visBot - visTop >= 0.75 * Math.min(s.height, window.innerHeight);
    if (cardVisible && windowMostlyVisible) return;
    const frame = treeScrollEl.closest(".tree-frame") || treeScrollEl;
    const f = frame.getBoundingClientRect();
    const margin = 8;
    if (f.height <= window.innerHeight - margin * 2) {
      window.scrollTo({ top: Math.max(0, window.scrollY + f.top - margin), behavior: "auto" });
    } else {
      window.scrollTo({ top: Math.max(0, window.scrollY + s.top - margin), behavior: "auto" });
    }
  }

  function revealCard(id) {
    if (!treeScrollEl) return;
    sizeScrollViewport();
    const card = cardFor(id);
    if (!card) return;
    const s = treeScrollEl.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    treeScrollEl.scrollLeft += c.left + c.width / 2 - (s.left + treeScrollEl.clientWidth / 2);
    if (treeScrollEl.scrollHeight > treeScrollEl.clientHeight + 1) {
      treeScrollEl.scrollTop += c.top + c.height / 2 - (s.top + treeScrollEl.clientHeight / 2);
    }
  }

  function fitTreeToViewport() {
    measureNaturalSize();
    if (!treeScrollEl || !naturalWidth) return;
    const cs = getComputedStyle(treeScrollEl);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const availW = Math.max(200, treeScrollEl.clientWidth - padX - 4);
    const floor = isMobileViewport() ? 0.45 : 0.4;
    const fitZ = Math.max(floor, Math.min(1, availW / naturalWidth));
    applyZoom(fitZ);
    anchorId = null;
    anchorViewport(null, { keepFrameVisible: true });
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
        zoom = defaultZoom();
        anchorId = null;
        renderAll();
        anchorViewport(null, { keepFrameVisible: true });
      });
      tabsEl.appendChild(btn);
    });
  }

  function dotClassFor(person) {
    if (person.confidence === "verified") return { cls: "dot-verified", title: "Verified record" };
    if (person.confidence === "hint") return { cls: "dot-hint", title: "Ancestry tree hint" };
    return { cls: "dot-published", title: "Published / cemetery record" };
  }

  // Historical stories: person.highlight plus any branch.historyHighlights entries for the person
  function storiesFor(person) {
    const branch = getBranch();
    const out = [];
    if (person.highlight && person.highlight.text) {
      out.push({ label: person.highlight.label || "Historical significance", text: person.highlight.text, link: person.highlight.link || null });
    }
    (branch.historyHighlights || []).forEach((h) => {
      if (h.personId !== person.id || !h.text) return;
      if (out.some((o) => o.text === h.text || (h.title && o.text.indexOf(h.title) !== -1))) return;
      // skip near-duplicates of the person's own highlight
      if (out.length && person.highlight && similarText(person.highlight.text, h.text)) return;
      out.push({ label: h.title || "Historical significance", text: h.text, link: h.link || null });
    });
    return out;
  }

  function similarText(a, b) {
    const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter((w) => w.length > 3);
    const A = new Set(norm(a));
    const B = norm(b);
    if (!A.size || !B.length) return false;
    const hit = B.filter((w) => A.has(w)).length;
    return hit / Math.min(A.size, B.length) >= 0.3;
  }

  function hasStory(person) {
    if (!person) return false;
    if (person.highlight && person.highlight.text) return true;
    return (getBranch().historyHighlights || []).some((h) => h.personId === person.id && h.text);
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
    if (hasStory(person)) {
      const st = document.createElement("span");
      st.className = "p-story";
      st.title = "Historical story";
      st.textContent = "◆";
      badges.appendChild(st);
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

  // ---------------------------------------------------------------------
  // Contour-packed pedigree layout.
  // The visible pedigree is built as a model from the root, every node is
  // rendered once (absolutely positioned), measured, then placed so that
  // neighbouring subtrees tuck together by their per-column contours instead
  // of each leaf claiming an exclusive row. Connectors are SVG elbows.
  // ---------------------------------------------------------------------
  const LAYOUT_PAD_X = 8;
  const LAYOUT_PAD_Y = 16;
  const V_GAP = 9;

  function isMobileViewport() {
    return window.innerWidth <= 680;
  }

  function defaultZoom() {
    return isMobileViewport() ? 0.8 : 1;
  }

  function colGap() {
    return isMobileViewport() ? 24 : 26;
  }

  function buildModel(personId, peopleMap, depth, trail) {
    const person = peopleMap[personId];
    if (!person || trail.has(personId)) return null;
    const parentIds = [person.fatherId, person.motherId].filter((id) => id && peopleMap[id]);
    const hasParents = parentIds.length > 0;
    const exp = getExpandedSet();
    const isCollapsibleDepth = depth >= DEFAULT_VISIBLE_DEPTH && hasParents;
    const isExpanded = !isCollapsibleDepth || exp.has(personId);
    const showParents = hasParents && isExpanded;
    const node = {
      person,
      personId,
      depth,
      isCollapsibleDepth,
      isExpanded,
      hiddenCount: isCollapsibleDepth ? countAncestors(personId, peopleMap) : 0,
      parents: [],
      el: null,
      w: 0,
      h: 0,
      x: 0,
      y: 0
    };
    if (showParents) {
      const nextTrail = new Set(trail);
      nextTrail.add(personId);
      // father first (top), mother second (bottom)
      parentIds.forEach((pid) => {
        const sub = buildModel(pid, peopleMap, depth + 1, nextTrail);
        if (sub) node.parents.push(sub);
      });
    }
    return node;
  }

  function createNodeElement(node) {
    const wrap = document.createElement("div");
    wrap.className = "p-node";
    wrap.dataset.depth = String(node.depth);
    const cardWrap = document.createElement("div");
    cardWrap.className = "p-card-wrap";
    cardWrap.appendChild(createPersonCard(node.person, node.depth === 0));

    if (node.isCollapsibleDepth) {
      const exp = getExpandedSet();
      const personId = node.personId;
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "expand-pill" + (node.isExpanded ? " is-open" : "");
      pill.dataset.expandId = personId;
      pill.setAttribute("aria-expanded", node.isExpanded ? "true" : "false");
      pill.title = node.isExpanded
        ? "Collapse earlier ancestors of " + node.person.name
        : "Expand " + node.hiddenCount + " earlier ancestor" + (node.hiddenCount === 1 ? "" : "s") + " of " + node.person.name;
      pill.textContent = node.isExpanded ? "−" : "+" + node.hiddenCount;
      pill.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (exp.has(personId)) {
          exp.delete(personId);
        } else {
          exp.add(personId);
        }
        anchorId = personId;
        renderTree();
        anchorViewport(personId);
      });
      cardWrap.appendChild(pill);
    }
    wrap.appendChild(cardWrap);
    node.el = wrap;
    return wrap;
  }

  function shiftLayout(L, dy) {
    if (!dy) return;
    L.y += dy;
    L.nodes.forEach((n) => {
      n.y += dy;
    });
    L.topContour.forEach((v, d) => L.topContour.set(d, v + dy));
    L.bottomContour.forEach((v, d) => L.bottomContour.set(d, v + dy));
  }

  function layoutSubtree(node, depth) {
    const h = node.h;
    if (node.parents.length === 0) {
      node.y = 0;
      return {
        y: 0,
        topContour: new Map([[depth, 0]]),
        bottomContour: new Map([[depth, h]]),
        nodes: [node]
      };
    }

    if (node.parents.length === 1) {
      const parent = node.parents[0];
      const L = layoutSubtree(parent, depth + 1);
      // center the child on its only parent
      const y = parent.y + parent.h / 2 - h / 2;
      node.y = y;
      L.y = y;
      L.topContour.set(depth, y);
      L.bottomContour.set(depth, y + h);
      L.nodes.push(node);
      return L;
    }

    const topParent = node.parents[0];
    const botParent = node.parents[1];
    const top = layoutSubtree(topParent, depth + 1);
    const bot = layoutSubtree(botParent, depth + 1);

    let shift = -Infinity;
    top.bottomContour.forEach((b, d) => {
      if (bot.topContour.has(d)) {
        shift = Math.max(shift, b + V_GAP - bot.topContour.get(d));
      }
    });
    shift = Math.max(shift, topParent.y + topParent.h + V_GAP - botParent.y);
    if (!Number.isFinite(shift)) shift = 0;
    shiftLayout(bot, shift);

    // center the child between its two parents' midlines
    const y = (topParent.y + topParent.h / 2 + botParent.y + botParent.h / 2) / 2 - h / 2;
    node.y = y;

    const topContour = new Map(top.topContour);
    const bottomContour = new Map(top.bottomContour);
    bot.topContour.forEach((v, d) => {
      topContour.set(d, topContour.has(d) ? Math.min(topContour.get(d), v) : v);
    });
    bot.bottomContour.forEach((v, d) => {
      bottomContour.set(d, bottomContour.has(d) ? Math.max(bottomContour.get(d), v) : v);
    });
    topContour.set(depth, y);
    bottomContour.set(depth, y + h);

    const nodes = top.nodes.concat(bot.nodes, [node]);
    return { y, topContour, bottomContour, nodes };
  }

  // Pull each parent toward its child (shallow generations first) so parents sit
  // beside their child instead of at the centre of a tall ancestor subtree.
  // A parent only moves within the free space between its neighbours in its own
  // column, so nothing overlaps and the packed order is preserved.
  function pullParentsTowardChildren(nodes) {
    const cols = new Map();
    nodes.forEach((n) => {
      if (!cols.has(n.depth)) cols.set(n.depth, []);
      cols.get(n.depth).push(n);
    });
    cols.forEach((list) => list.sort((a, b) => a.y - b.y));
    const byDepth = nodes.slice().sort((a, b) => a.depth - b.depth);
    byDepth.forEach((child) => {
      child.parents.forEach((parent) => {
        const list = cols.get(parent.depth);
        const i = list.indexOf(parent);
        const above = i > 0 ? list[i - 1] : null;
        const below = i < list.length - 1 ? list[i + 1] : null;
        const lo = above ? above.y + above.h + V_GAP : -Infinity;
        const hi = below ? below.y - V_GAP - parent.h : Infinity;
        const want = child.y + child.h / 2 - parent.h / 2;
        parent.y = Math.max(lo, Math.min(hi, want));
      });
    });
  }

  function layoutPacked(root, rootWrap) {
    layoutSubtree(root, 0);
    const nodes = [];
    (function collect(n) {
      nodes.push(n);
      n.parents.forEach(collect);
    })(root);
    pullParentsTowardChildren(nodes);

    const colW = [];
    let maxDepth = 0;
    nodes.forEach((n) => {
      colW[n.depth] = Math.max(colW[n.depth] || 0, n.w);
      maxDepth = Math.max(maxDepth, n.depth);
    });
    const gap = colGap();
    const colX = [LAYOUT_PAD_X];
    for (let d = 1; d <= maxDepth; d++) colX[d] = colX[d - 1] + (colW[d - 1] || 0) + gap;
    nodes.forEach((n) => {
      n.x = colX[n.depth];
    });

    let minY = Infinity;
    let maxY = -Infinity;
    let maxX = 0;
    nodes.forEach((n) => {
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y + n.h);
      maxX = Math.max(maxX, n.x + n.w);
    });
    const dy = LAYOUT_PAD_Y - minY;
    nodes.forEach((n) => {
      n.y += dy;
    });

    const totalW = Math.ceil(maxX + LAYOUT_PAD_X);
    const totalH = Math.ceil(maxY - minY + LAYOUT_PAD_Y * 2);
    rootWrap.style.width = totalW + "px";
    rootWrap.style.height = totalH + "px";

    nodes.forEach((n) => {
      n.el.style.left = Math.round(n.x * 10) / 10 + "px";
      n.el.style.top = Math.round(n.y * 10) / 10 + "px";
    });

    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "tree-links");
    svg.setAttribute("width", String(totalW));
    svg.setAttribute("height", String(totalH));
    svg.setAttribute("viewBox", "0 0 " + totalW + " " + totalH);
    svg.setAttribute("aria-hidden", "true");
    const r1 = (v) => Math.round(v * 10) / 10;
    nodes.forEach((child) => {
      if (!child.parents.length) return;
      const x1 = child.x + child.w;
      const y1 = child.y + child.h / 2;
      child.parents.forEach((p) => {
        const x2 = p.x;
        const y2 = p.y + p.h / 2;
        const mx = (x1 + x2) / 2;
        const path = document.createElementNS(NS, "path");
        path.setAttribute(
          "d",
          Math.abs(y2 - y1) < 0.6
            ? "M" + r1(x1) + " " + r1(y1) + " H" + r1(x2)
            : "M" + r1(x1) + " " + r1(y1) + " H" + r1(mx) + " V" + r1(y2) + " H" + r1(x2)
        );
        svg.appendChild(path);
      });
    });
    rootWrap.insertBefore(svg, rootWrap.firstChild);
  }

  // Measure after the nodes are attached to the document, then place them.
  function layoutModelNodes(model, rootWrap) {
    if (!model) return;
    const all = [];
    (function collect(n) {
      all.push(n);
      n.parents.forEach(collect);
    })(model);
    all.forEach((n) => {
      n.w = n.el.offsetWidth;
      n.h = n.el.offsetHeight;
    });
    layoutPacked(model, rootWrap);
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
    const model = buildModel(branch.rootId, branch.people, 0, new Set());
    if (model) {
      const all = [];
      (function collect(n) {
        all.push(n);
        n.parents.forEach(collect);
      })(model);
      all.forEach((n) => rootWrap.appendChild(createNodeElement(n)));
    }

    stage.appendChild(rootWrap);
    treeCanvasEl.appendChild(stage);
    layoutModelNodes(model, rootWrap);

    naturalWidth = 0;
    naturalHeight = 0;
    updateExpandAllButton();
    applyZoom(zoom);
  }

  function selectPersonById(id) {
    const branch = getBranch();
    if (!branch.people[id]) return;
    selectedId = id;
    const ensureVisibleRendered = ensurePersonVisible(id);
    if (ensureVisibleRendered) {
      renderTree();
    } else {
      updateSelectionUI();
    }
    renderDetail();
    if (ensureVisibleRendered) anchorViewport();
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

    const storyHtml = person.living
      ? ""
      : storiesFor(person)
          .map(
            (st) =>
              '<div class="detail-callout detail-story"><p class="detail-callout-label">' +
              escapeHtml(st.label) +
              "</p><p>" +
              escapeHtml(st.text) +
              "</p>" +
              (st.link && st.link.href
                ? '<a class="detail-story-link" href="' + escapeHtml(st.link.href) + '">' + escapeHtml(st.link.label || "Read more →") + "</a>"
                : "") +
              "</div>"
          )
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

    const assetUrl = (src) =>
      /^(https?:)?\//.test(src) || src.startsWith("data:")
        ? src
        : import.meta.env.BASE_URL.replace(/\/?$/, "/") + src.replace(/^\.?\//, "");

    const photoHtml =
      !person.living && person.photo && person.photo.src
        ? '<figure class="detail-photo">' +
          '<a href="' + escapeHtml(assetUrl(person.photo.src)) + '" target="_blank" rel="noopener">' +
          '<img src="' + escapeHtml(assetUrl(person.photo.src)) + '" alt="' + escapeHtml(person.photo.alt || person.name) + '" loading="lazy" decoding="async">' +
          "</a>" +
          (person.photo.caption ? "<figcaption>" + escapeHtml(person.photo.caption) + "</figcaption>" : "") +
          "</figure>"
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
      photoHtml +
      storyHtml +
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
    anchorId = id;
    revealCard(id);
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
  zoom = defaultZoom();
  renderAll();
  enableDesktopPan();
  anchorViewport(null, { keepFrameVisible: true });
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => anchorViewport(), 120);
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => anchorViewport(undefined, { keepFrameVisible: true }));
  }

  // Desktop click-and-drag panning (mouse only; touch keeps native scrolling).
  function enableDesktopPan() {
    if (!treeScrollEl) return;
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;
    let pointerId = null;
    treeScrollEl.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      dragging = true;
      moved = false;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startLeft = treeScrollEl.scrollLeft;
      startTop = treeScrollEl.scrollTop;
    });
    treeScrollEl.addEventListener("pointermove", (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 5) {
        moved = true;
        treeScrollEl.classList.add("is-panning");
        try { treeScrollEl.setPointerCapture(pointerId); } catch (_) {}
      }
      if (moved) {
        e.preventDefault();
        treeScrollEl.scrollLeft = startLeft - dx;
        treeScrollEl.scrollTop = startTop - dy;
      }
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      treeScrollEl.classList.remove("is-panning");
      if (moved) {
        // swallow the click that follows a drag so cards/pills are not activated
        const swallow = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
        };
        window.addEventListener("click", swallow, true);
        setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      }
      moved = false;
    };
    treeScrollEl.addEventListener("pointerup", endDrag);
    treeScrollEl.addEventListener("pointercancel", endDrag);
    treeScrollEl.addEventListener("dragstart", (e) => e.preventDefault());
    // Shift + wheel scrolls sideways
    treeScrollEl.addEventListener("wheel", (e) => {
      if (e.shiftKey && e.deltaY !== 0 && e.deltaX === 0 && treeScrollEl.scrollWidth > treeScrollEl.clientWidth) {
        e.preventDefault();
        treeScrollEl.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
