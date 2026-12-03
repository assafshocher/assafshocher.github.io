import { feed } from "./feed.js";
const $ = (s) => document.querySelector(s);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const param = new URLSearchParams(location.search);
const onWebsite = location.hostname === "assafshocher.github.io";
const tabs = ["gpus", "jobs", "storage"];
const state = {
  tab: tabs.includes(param.get("view")) ? param.get("view") : "gpus",
  host: ["athena", "nebius"].includes(param.get("cluster"))
    ? param.get("cluster")
    : "all",
  scope: ["lab", "mine"].includes(param.get("scope"))
    ? param.get("scope")
    : "all",
  status: "all",
  search: "",
  free: false,
  owned: false,
  page: 0,
  sort: "size",
  selection: {},
  user: sessionStorage.getItem("cluster-user") || "",
};
let board,
  session,
  key,
  busy = false;
const hosts = () =>
  board.hosts.filter((h) => state.host === "all" || h.id === state.host);
const when = (t) =>
  t
    ? new Date(t).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Time unavailable";
const duration = (s) =>
  s == null
    ? "—"
    : s >= 86400
      ? Math.floor(s / 86400) + "d " + Math.floor((s % 86400) / 3600) + "h"
      : s >= 3600
        ? Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m"
        : Math.floor(s / 60) + "m";
const bytes = (b) => {
  if (!Number.isFinite(b)) return "—";
  const u = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) {
    b /= 1024;
    i++;
  }
  return (
    new Intl.NumberFormat(undefined, {
      maximumFractionDigits: b < 10 ? 2 : 1,
    }).format(b) +
    " " +
    u[i]
  );
};
const offline = (n) =>
  !/^(IDLE|MIXED|ALLOCATED)(?:\+|$)/.test(n.state) ||
  /DRAIN|DOWN|FAIL|MAINT|RESERV|POWER|NOT_RESPONDING|COMPLETING/.test(n.state);
const freeCount = (n) =>
  offline(n) || !Number.isFinite(n.gpus) || n.gpuUsed == null
    ? 0
    : Math.max(0, n.gpus - n.gpuUsed);
const old = (h) =>
  !h.connected || !h.at || Date.now() - h.at > (onWebsite ? 12 : 3) * 60000;
const labels = {
  free: "Free",
  lab: "Lab job",
  busy: "Allocated",
  blocked: "Unavailable",
  unknown: "Index unreported",
};
const colors = [
  "#2f6b7b",
  "#dc9660",
  "#769b7a",
  "#927aa2",
  "#c2a34f",
  "#548f9e",
  "#a96b76",
  "#9caeb3",
];
const options = (pairs, value) =>
  pairs
    .map(
      ([v, l]) =>
        '<option value="' +
        esc(v) +
        '" ' +
        (value === v ? "selected" : "") +
        ">" +
        esc(l) +
        "</option>",
    )
    .join("");
function slot(h, n, index) {
  const matches = (n.assignments || [])
    .filter((a) => a.indices.includes(index))
    .map((a) => h.jobs[a.job])
    .filter(Boolean);
  if (matches.length)
    return {
      type: matches.some((j) => j.account === h.account) ? "lab" : "busy",
      jobs: matches,
    };
  const indices = n.usedIndices;
  if (indices?.includes(index)) return { type: "busy", jobs: [] };
  const knownJobs = new Set((n.assignments || []).flatMap((a) => a.indices));
  const usage = n.gpuUsed;
  const fullyIndexed =
    Array.isArray(indices) &&
    indices.length === usage &&
    [...knownJobs].every((i) => indices.includes(i));
  const inferFree =
    usage === 0 ||
    fullyIndexed ||
    (!indices && usage != null && knownJobs.size === usage);
  const type =
    usage === n.gpus
      ? "busy"
      : offline(n)
        ? "blocked"
        : inferFree
          ? "free"
          : "unknown";
  return { type, jobs: [] };
}
function slotText(h, n, i, s) {
  return [
    h.name + " · " + n.name + " · GPU " + i,
    labels[s.type],
    ...s.jobs.map((j) => j.user + " · " + j.name + " (#" + j.id + ")"),
  ].join(" — ");
}
function filterControls() {
  const search =
    '<input type="search" id="search" aria-label="Search ' +
    (state.tab === "jobs" ? "jobs" : "nodes") +
    '" placeholder="' +
    (state.tab === "jobs"
      ? "Job, owner, account, node…"
      : "Node, partition, GPU model…") +
    '" value="' +
    esc(state.search) +
    '">';
  if (state.tab === "gpus")
    return (
      search +
      '<label><input type="checkbox" id="owned" ' +
      (state.owned ? "checked" : "") +
      '>Lab servers</label><label><input type="checkbox" id="free" ' +
      (state.free ? "checked" : "") +
      ">Has free GPUs</label>" +
      (board.local
        ? '<button class="filters-end" data-edit-nodes>Manage lab servers</button>'
        : "")
    );
  if (state.tab === "jobs")
    return (
      '<select id="scope" aria-label="Job ownership">' +
      options(
        [
          ["all", "All jobs"],
          ["lab", "Lab jobs"],
          ["mine", "My jobs"],
        ],
        state.scope,
      ) +
      '</select><select id="status" aria-label="Job state">' +
      options(
        [
          ["all", "All states"],
          ["running", "Running"],
          ["pending", "Queued"],
        ],
        state.status,
      ) +
      "</select>" +
      search +
      (onWebsite && state.scope === "mine"
        ? '<input id="username" aria-label="My Slurm username" placeholder="Your Slurm username" value="' +
          esc(state.user) +
          '">'
        : "")
    );
  return (
    '<label>Sort folders <select id="sort">' +
    options(
      [
        ["size", "Largest first"],
        ["name", "Folder name"],
      ],
      state.sort,
    ) +
    "</select></label>"
  );
}
function gpuGrid() {
  const legend =
    '<div class="legend">' +
    Object.entries(labels)
      .map(([k, v]) => '<span><i class="' + k + '"></i>' + v + "</span>")
      .join("") +
    "</div>";
  return (
    legend +
    hosts()
      .map((h) => {
        const list = h.nodes.filter(
          (n) =>
            (!state.owned || h.owned.includes(n.name)) &&
            (!state.free || freeCount(n) > 0) &&
            [n.name, n.model, n.partition]
              .join(" ")
              .toLowerCase()
              .includes(state.search.toLowerCase()),
        );
        return (
          '<section><div class="sectionhead"><h2>' +
          esc(h.name) +
          "</h2><small>" +
          list.length +
          " nodes · " +
          fresh(h) +
          '</small></div><div class="mosaic">' +
          list
            .map((n) => {
              const title =
                n.name +
                " · " +
                (n.model || "CPU") +
                " · " +
                n.state +
                " · " +
                (n.gpuUsed ?? "Unknown") +
                " / " +
                (n.gpus ?? "unknown") +
                " GPUs allocated";
              return (
                '<div class="tile"><div class="tilehead"><span title="' +
                esc(title) +
                '">' +
                esc(n.name) +
                "</span><small>" +
                (h.owned.includes(n.name) ? '<b class="pill">Lab</b> · ' : "") +
                (n.gpus > 0
                  ? (n.gpuUsed == null ? "?" : n.gpuUsed) + "/" + n.gpus
                  : esc(n.state.split("+")[0])) +
                "</small></div>" +
                (n.gpus > 0
                  ? '<div class="slots">' +
                    Array.from({ length: n.gpus }, (_, i) => {
                      const s = slot(h, n, i),
                        tip = esc(slotText(h, n, i, s));
                      return (
                        '<button class="slot ' +
                        s.type +
                        '" data-node="' +
                        esc(n.name) +
                        '" data-host="' +
                        h.id +
                        '" data-gpu="' +
                        i +
                        '" title="' +
                        tip +
                        '" aria-label="' +
                        tip +
                        '">' +
                        i +
                        "</button>"
                      );
                    }).join("") +
                    "</div>"
                  : "<small>" +
                    (n.gpus === 0 ? "CPU only" : "GPU inventory unavailable") +
                    "</small>") +
                "</div>"
              );
            })
            .join("") +
          "</div>" +
          (!list.length
            ? '<div class="empty">' +
              (h.at
                ? "No nodes match these filters."
                : "Waiting for the first cluster reading.") +
              "</div>"
            : "") +
          "</section>"
        );
      })
      .join("")
  );
}
function fresh(h) {
  return h.at
    ? (old(h) ? '<span class="flag">Last known</span> · ' : "") +
        esc(when(h.at))
    : "Awaiting connection";
}
function timeBudget(j) {
  if (j.state === "PENDING")
    return j.start
      ? "Est. " + esc(when(j.start))
      : esc(j.reason || "Awaiting estimate");
  const ratio =
    j.limit > 0 && j.elapsed != null
      ? Math.min(100, (100 * j.elapsed) / j.limit)
      : null;
  return (
    duration(j.elapsed) +
    (j.limit ? " / " + duration(j.limit) : "") +
    (ratio != null
      ? '<span class="meter" title="Share of requested wall time used"><i style="width:' +
        ratio +
        '%"></i></span>'
      : "")
  );
}
function jobList() {
  const rows = hosts()
    .flatMap((h) => h.jobs.map((j) => ({ h, j })))
    .filter(({ h, j }) => {
      const own = onWebsite ? state.user.trim() : h.mine;
      return (
        (state.scope === "all" ||
          (state.scope === "lab"
            ? j.account === h.account
            : own && j.user === own)) &&
        (state.status === "all" ||
          j.state === (state.status === "running" ? "RUNNING" : "PENDING")) &&
        [j.name, j.user, j.account, j.id, j.nodeList, j.reason, h.name]
          .join(" ")
          .toLowerCase()
          .includes(state.search.toLowerCase())
      );
    })
    .sort(
      (a, b) =>
        (a.j.state === "PENDING") - (b.j.state === "PENDING") ||
        String(b.j.id).localeCompare(String(a.j.id), undefined, {
          numeric: true,
        }),
    );
  const pages = Math.max(1, Math.ceil(rows.length / 40));
  state.page = Math.min(state.page, pages - 1);
  return (
    '<div class="sectionhead"><h2>' +
    rows.length +
    " " +
    (state.scope === "lab" ? "lab " : "") +
    (rows.length === 1 ? "job" : "jobs") +
    "</h2><small>" +
    (state.scope === "lab"
      ? "Slurm accounts · " +
        hosts()
          .map((h) => esc(h.account))
          .join(" / ")
      : "Running and queued workloads") +
    '</small></div><div class="tablebox"><table><thead><tr><th>Job / ID</th><th>Cluster</th><th>Owner</th><th>State</th><th>GPUs</th><th>Nodes</th><th>Wall time / estimated start</th></tr></thead><tbody>' +
    rows
      .slice(state.page * 40, (state.page + 1) * 40)
      .map(
        ({ h, j }) =>
          '<tr><td><button class="linkbtn" data-job="' +
          esc(j.id) +
          '" data-host="' +
          h.id +
          '">' +
          esc(j.name) +
          '</button><span class="sub">#' +
          esc(j.id) +
          "</span></td><td>" +
          esc(h.name) +
          "</td><td>" +
          esc(j.user) +
          "</td><td>" +
          esc(j.state) +
          "</td><td>" +
          esc(j.gpus ?? "—") +
          "</td><td>" +
          esc(j.nodeList || "—") +
          '</td><td class="numeric">' +
          timeBudget(j) +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div>" +
    (!rows.length
      ? '<p class="empty">' +
        (onWebsite && state.scope === "mine" && !state.user
          ? "Enter your Slurm username to see your jobs."
          : "No matching jobs in the available snapshots.") +
        "</p>"
      : "") +
    (pages > 1
      ? '<div class="paging"><button data-page="-1" ' +
        (!state.page ? "disabled" : "") +
        ">Previous</button>Page " +
        (state.page + 1) +
        " of " +
        pages +
        '<button data-page="1" ' +
        (state.page === pages - 1 ? "disabled" : "") +
        ">Next</button></div>"
      : "")
  );
}
function storage(h) {
  const s = h.storage,
    rows = (s?.rows || []).slice().sort((a, b) => b.bytes - a.bytes);
  const total = rows.reduce((a, r) => a + r.bytes, 0);
  const shown = rows
    .slice(0, 7)
    .map((r, i) => ({ ...r, color: colors[i], index: i }));
  if (rows.length > 7)
    shown.push({
      name: "Other folders",
      bytes: rows.slice(7).reduce((a, r) => a + r.bytes, 0),
      color: colors[7],
      index: -1,
    });
  let angle = -Math.PI / 2;
  const wedges = shown
    .filter((r) => r.bytes > 0)
    .map((r) => {
      const a = angle;
      angle += (2 * Math.PI * r.bytes) / total;
      const pt = (v) => 100 + 92 * Math.cos(v) + " " + (100 + 92 * Math.sin(v));
      const path =
        r.bytes === total
          ? "M100 8a92 92 0 1 1 0 184a92 92 0 1 1 0 -184Z"
          : "M100 100L" +
            pt(a) +
            " A92 92 0 " +
            (r.bytes / total > 0.5 ? "1" : "0") +
            " 1 " +
            pt(angle) +
            "Z";
      const label =
        r.name +
        " · " +
        bytes(r.bytes) +
        " · " +
        ((100 * r.bytes) / total).toFixed(1) +
        "%";
      return (
        '<path d="' +
        path +
        '" fill="' +
        r.color +
        '" class="' +
        (state.selection[h.id] === r.index ? "selected" : "") +
        '" role="button" tabindex="0" data-slice="' +
        r.index +
        '" data-host="' +
        h.id +
        '" aria-label="' +
        esc(label) +
        '"><title>' +
        esc(label) +
        "</title></path>"
      );
    })
    .join("");
  const q = h.quota;
  const title =
    '<div class="sectionhead"><h2>' +
    esc(h.name) +
    "</h2><code>" +
    esc(h.path) +
    "</code></div>" +
    (q
      ? '<p class="quota"><b>' +
        bytes(q.available) +
        " free</b> of " +
        bytes(q.total) +
        " project quota <span>· " +
        esc(when(h.at)) +
        "</span></p>"
      : "");
  if (!s)
    return (
      '<article class="storage">' +
      title +
      '<p class="empty">' +
      (h.scanning
        ? "Measuring project directories…"
        : "No project measurement available yet.") +
      "</p></article>"
    );
  const selected = state.selection[h.id],
    active = selected === -1 ? shown.at(-1) : rows[selected];
  const sorted = rows.map((r, i) => ({ ...r, i }));
  if (state.sort === "name")
    sorted.sort((a, b) => a.name.localeCompare(b.name));
  return (
    '<article class="storage">' +
    title +
    '<p class="meta">' +
    (s.source === "Screenshot estimate"
      ? "Estimated from your screenshot · measurement time unknown"
      : esc(s.source) + " · " + esc(when(s.at))) +
    (s.mixed
      ? " · Includes earlier folder readings"
      : s.partial
        ? " · Partial coverage"
        : "") +
    (h.scanning ? " · Updating…" : "") +
    '</p><div class="storage-layout"><figure class="chart"><svg viewBox="0 0 200 200" aria-label="Project storage by directory">' +
    wedges +
    '</svg><figcaption><span class="summary">' +
    bytes(active?.bytes ?? total) +
    "</span><br>" +
    esc(active?.name || "Across listed directories") +
    "</figcaption></figure><section><table><thead><tr><th>Directory</th><th>Space used</th><th>Share of listed usage</th></tr></thead><tbody>" +
    sorted
      .map(
        (r) =>
          '<tr class="' +
          (selected === r.i || (selected === -1 && r.i >= 7) ? "sel" : "") +
          '"><td><button class="linkbtn" data-slice="' +
          r.i +
          '" data-host="' +
          h.id +
          '"><i class="swatch" style="background:' +
          colors[Math.min(r.i, 7)] +
          '"></i>' +
          esc(r.name) +
          "</button>" +
          (r.older
            ? '<small class="sub">' +
              (r.at ? "Earlier · " + esc(when(r.at)) : "Screenshot estimate") +
              "</small>"
            : "") +
          '</td><td class="numeric">' +
          bytes(r.bytes) +
          "</td><td>" +
          (!total
            ? "—"
            : r.bytes && r.bytes / total < 0.001
              ? "&lt;0.1%"
              : ((100 * r.bytes) / total).toFixed(1) + "%") +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></section></div></article>"
  );
}
function render() {
  if (!board) return;
  $("#access").hidden = true;
  $("#workspace").hidden = false;
  $("#cluster").value = state.host;
  $("#stamp").innerHTML = hosts()
    .map((h) => esc(h.name) + " · " + fresh(h))
    .join(" &nbsp; / &nbsp; ");
  document
    .querySelectorAll("nav button")
    .forEach((b) =>
      b.setAttribute(
        "aria-current",
        b.dataset.tab === state.tab ? "page" : "false",
      ),
    );
  $("#filters").innerHTML =
    '<div class="controls">' + filterControls() + "</div>";
  const measured = hosts().filter((h) => h.at),
    jobs = measured.flatMap((h) => h.jobs),
    nodes = measured.flatMap((h) => h.nodes);
  const metrics = [
    [
      "Available GPUs",
      nodes.some((n) => n.gpus > 0 && n.gpuUsed != null)
        ? nodes.reduce((a, n) => a + freeCount(n), 0)
        : "—",
    ],
    [
      "Running jobs",
      measured.length ? jobs.filter((j) => j.state === "RUNNING").length : "—",
    ],
    [
      "Queued jobs",
      measured.length ? jobs.filter((j) => j.state === "PENDING").length : "—",
    ],
    [
      "Lab jobs",
      measured.length
        ? measured.reduce(
            (s, h) => s + h.jobs.filter((j) => j.account === h.account).length,
            0,
          )
        : "—",
    ],
  ];
  $("#stats").innerHTML = metrics
    .map(
      ([label, value]) =>
        '<div class="stat"><small>' +
        label +
        "</small><b>" +
        value +
        "</b></div>",
    )
    .join("");
  renderContent();
}
function renderContent() {
  $("#content").innerHTML =
    state.tab === "gpus"
      ? gpuGrid()
      : state.tab === "jobs"
        ? jobList()
        : hosts().map(storage).join("");
}
function dialog(body) {
  $("#dialog-content").innerHTML = body;
  if (!$("#detail").open) $("#detail").showModal();
}
function jobDetails(h, j) {
  const fields = [
    ["Owner", j.user],
    ["Slurm account", j.account],
    ["Cluster", h.name],
    ["State", j.state],
    ["Nodes", j.nodeList],
    ["GPUs", j.gpus],
    ["Wall time used", duration(j.elapsed)],
    ["Time limit", duration(j.limit)],
    ["Start / estimate", when(j.start)],
    ["Pending reason", j.reason],
  ];
  return (
    "<h2>" +
    esc(j.name) +
    "</h2><p>#" +
    esc(j.id) +
    "</p><dl>" +
    fields
      .map(
        ([k, v]) =>
          "<dt>" +
          k +
          "</dt><dd>" +
          esc(v == null || v === "" ? "—" : v) +
          "</dd>",
      )
      .join("") +
    "</dl>"
  );
}
async function post(path, data) {
  session ??= await (await fetch("/api/session")).json();
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Clusterdeck-Token": session.token,
    },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
function route() {
  const p = new URLSearchParams();
  p.set("view", state.tab);
  if (state.host !== "all") p.set("cluster", state.host);
  if (state.tab === "jobs") p.set("scope", state.scope);
  history.replaceState(null, "", "?" + p);
}
document.addEventListener("click", async (event) => {
  const el = event.target.closest("button,[data-slice]");
  if (!el) return;
  const d = el.dataset,
    h = board?.hosts.find((h) => h.id === d.host);
  if (d.tab) {
    state.tab = d.tab;
    state.search = "";
    state.page = 0;
    route();
    render();
  }
  if (d.page) {
    state.page += Number(d.page);
    renderContent();
  }
  if (d.slice != null) {
    const i = Number(d.slice);
    state.selection[d.host] = state.selection[d.host] === i ? undefined : i;
    renderContent();
  }
  if (d.job != null) {
    const j = h.jobs.find((j) => j.id === d.job);
    if (j) dialog(jobDetails(h, j));
  }
  if (d.gpu != null) {
    const n = h.nodes.find((n) => n.name === d.node),
      i = Number(d.gpu),
      s = slot(h, n, i);
    dialog(
      "<h2>" +
        esc(n.name) +
        " · GPU " +
        i +
        "</h2><p>" +
        esc(h.name) +
        " · " +
        esc(n.model || "GPU") +
        " · " +
        esc(n.state) +
        "</p><p><b>" +
        labels[s.type] +
        "</b></p>" +
        s.jobs
          .map(
            (j) =>
              '<p><button class="linkbtn" data-job="' +
              esc(j.id) +
              '" data-host="' +
              h.id +
              '">' +
              esc(j.name) +
              "</button> · " +
              esc(j.user) +
              " · #" +
              esc(j.id) +
              "</p>",
          )
          .join("") +
        (!s.jobs.length && ["busy", "unknown"].includes(s.type)
          ? "<p>Slurm did not report a job for this GPU index.</p>"
          : "") +
        "<small>" +
        fresh(h) +
        "</small>",
    );
  }
  if ("editNodes" in d) {
    dialog(
      "<h2>Lab servers</h2><p>Choose the nodes owned by your lab.</p>" +
        board.hosts
          .map(
            (h) =>
              "<label>" +
              h.name +
              '<br><input id="owned-' +
              h.id +
              '" value="' +
              esc(h.owned.join(", ")) +
              '" placeholder="Node names, comma separated"></label><br><br>',
          )
          .join("") +
        '<button data-save-nodes>Save nodes</button><p id="feedback"></p>',
    );
  }
  if ("saveNodes" in d) {
    try {
      for (const h of board.hosts) {
        const names = $("#owned-" + h.id)
          .value.split(/[,\s]+/)
          .filter(Boolean);
        await post("/api/lab-nodes", { cluster: h.id, nodes: names });
      }
      $("#detail").close();
      await refresh();
    } catch (e) {
      $("#feedback").textContent = e.message;
    }
  }
  if ("share" in d) {
    try {
      const r = await post("/api/lab-link", {});
      dialog(
        '<h2>Private lab link</h2><p>Anyone with this link can read the cluster snapshots.</p><input aria-label="Private lab link" id="share-url" readonly><p><button data-copy>Copy link</button></p>',
      );
      $("#share-url").value = r.url;
    } catch (e) {
      dialog("<p>" + esc(e.message) + "</p>");
    }
  }
  if ("copy" in d) {
    $("#share-url").select();
    try {
      await navigator.clipboard.writeText($("#share-url").value);
      el.textContent = "Copied";
    } catch {
      if (document.execCommand("copy")) el.textContent = "Copied";
    }
  }
  if ("lock" in d) {
    sessionStorage.removeItem("lab-view-key");
    key = null;
    board = null;
    $("#actions").replaceChildren();
    $("#content").replaceChildren();
    $("#stats").replaceChildren();
    $("#dialog-content").replaceChildren();
    gate();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.target.matches("path[data-slice]") && ["Enter", " "].includes(e.key)) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
});
document.addEventListener("change", (e) => {
  const id = e.target.id;
  if (!["cluster", "scope", "status", "owned", "free", "sort"].includes(id))
    return;
  state[id === "cluster" ? "host" : id] =
    e.target.type === "checkbox" ? e.target.checked : e.target.value;
  state.page = 0;
  route();
  render();
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    state.search = e.target.value;
    state.page = 0;
    renderContent();
  }
  if (e.target.id === "username") {
    state.user = e.target.value;
    sessionStorage.setItem("cluster-user", state.user);
    renderContent();
  }
});
const decode = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
async function openFeed(secret) {
  const url = new URL(feed);
  url.searchParams.set("t", String(Math.floor(Date.now() / 60000)));
  const r = await fetch(url, {
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  if (!r.ok) throw Error("The snapshot feed is unavailable.");
  const box = await r.json();
  if (box.v !== 1) throw Error("Unsupported snapshot format.");
  try {
    const k = await crypto.subtle.importKey(
      "raw",
      decode(secret),
      "AES-GCM",
      false,
      ["decrypt"],
    );
    const data = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decode(box.iv) },
      k,
      decode(box.data),
    );
    return await new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).json();
  } catch {
    throw Error("The access key could not unlock this snapshot.");
  }
}
function gate(message = "") {
  const el = $("#access");
  el.hidden = false;
  $("#workspace").hidden = true;
  el.innerHTML =
    '<h1>Group access</h1><p>Open your private lab link, or enter its access key.</p><form id="unlock"><input type="password" aria-label="Access key or private link" autocomplete="off" required><button>Unlock</button></form><p role="status">' +
    esc(message) +
    "</p>";
  $("#unlock").onsubmit = async (e) => {
    e.preventDefault();
    const v = e.target.querySelector("input").value.trim();
    key = v.includes("#key=") ? v.split("#key=").at(-1) : v;
    await refresh();
  };
}
async function refresh() {
  if (busy) return;
  busy = true;
  const requestedKey = key;
  try {
    if (onWebsite) {
      if (!key) {
        gate();
        return;
      }
      const snapshot = await openFeed(requestedKey);
      if (key !== requestedKey) return;
      board = snapshot;
      sessionStorage.setItem("lab-view-key", key);
      $("#actions").innerHTML = "<button data-lock>Lock</button>";
    } else {
      const r = await fetch("/api/lab", { cache: "no-store" });
      if (!r.ok) throw Error("Cannot reach the local collector.");
      board = await r.json();
      $("#actions").innerHTML =
        '<a href="/">Workspace</a>' +
        (board.canShare ? "<button data-share>Private lab link</button>" : "");
    }
    const active = document.activeElement,
      id = active?.id,
      pos = active?.selectionStart;
    render();
    if (["search", "username"].includes(id)) {
      $("#" + id)?.focus();
      $("#" + id)?.setSelectionRange(pos, pos);
    }
  } catch (e) {
    if (!board) {
      if (onWebsite) gate(e.message);
      else $("#access").textContent = e.message;
    } else $("#stamp").append(" · Refresh failed");
  } finally {
    busy = false;
    if (onWebsite && key && key !== requestedKey) void refresh();
  }
}
function readAccessLink() {
  const p = new URLSearchParams(location.hash.slice(1));
  key = p.get("key") || sessionStorage.getItem("lab-view-key");
  if (location.hash)
    history.replaceState(null, "", location.pathname + location.search);
}
if (onWebsite) {
  readAccessLink();
  window.addEventListener("hashchange", () => {
    if (location.hash.startsWith("#key=")) {
      readAccessLink();
      void refresh();
    }
  });
}
await refresh();
setInterval(
  () => {
    if (!document.hidden && !$("#detail").open) void refresh();
  },
  onWebsite ? 60000 : 30000,
);
