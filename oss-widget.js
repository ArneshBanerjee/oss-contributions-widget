/* ==========================================================================
   oss-contributions-widget  —  a plug-and-play GitHub PR contributions widget
   --------------------------------------------------------------------------
   Renders a filterable / sortable list of the pull requests a GitHub user has
   opened on OTHER people's repos, plus a set of owner "chips" split into
   Organizations and Individuals, ordered by how many PRs you've merged there.

   Zero dependencies. Drop the CSS + this file onto any page:

     <link rel="stylesheet" href="oss-widget.css" />
     <div id="oss"></div>
     <script src="oss-widget.js"></script>
     <script>
       OSSWidget.render({ target: "#oss", username: "your-github-username" });
     </script>

   -------------------------------------------------------------------------
   Two data sources are supported:

   1) Zero-config (client-side): pass `username`. The widget calls GitHub's
      public REST API directly from the browser — no server, no token. Great
      for personal sites. Note the unauthenticated rate limit (60 req/hr per
      IP); pass a read-only `token` to raise it, but remember anything in
      client JS is public, so only use a token with no private scopes.

   2) Server-proxied (recommended for production): pass `dataUrl` pointing at
      an endpoint that returns `{ "prs": [ ...normalized PRs... ] }`. This
      keeps your token server-side and is not rate-limited per visitor. A
      ready-made Vercel serverless proxy ships in `api/prs.js`.

   Options:
     target   (string|Element)  where to render. Required.
     username (string)          GitHub login, for client-side mode.
     token    (string)          optional GitHub token for client-side mode.
     dataUrl  (string)          endpoint returning { prs: [...] }. Overrides
                                username-based fetching when provided.
     limit    (number)          rows shown before "Show more" (default 5).
     theme    ("dark"|"light")  force a theme; omit to follow the OS setting.
     labels   (object)          override the two chip headings, e.g.
                                { org: "Organizations", user: "Individuals" }.
   ========================================================================== */

(function (global) {
    "use strict";

    /* GitHub-style state icons, inline so they inherit `currentColor`. */
    var ICONS = {
        merged:
            '<svg class="oss-icon merged" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z"/></svg>',
        open:
            '<svg class="oss-icon open" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z"/></svg>',
        closed:
            '<svg class="oss-icon closed" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 5.5a.75.75 0 0 1 .75.75v3.378a2.251 2.251 0 1 1-1.5 0V7.25a.75.75 0 0 1 .75-.75Zm-2.03-5.273a.75.75 0 0 1 1.06 0l.97.97.97-.97a.749.749 0 1 1 1.06 1.06l-.97.97.97.97a.749.749 0 1 1-1.06 1.06l-.97-.97-.97.97a.749.749 0 1 1-1.06-1.06l.97-.97-.97-.97a.75.75 0 0 1 0-1.06ZM3.25 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm9.5 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z"/></svg>',
    };

    var SHELL =
        '<div class="oss-toolbar" hidden>' +
        '<div class="oss-filters">' +
        '<button class="oss-filter active" data-state="merged">merged<span class="oss-count"></span></button>' +
        '<button class="oss-filter" data-state="open">open<span class="oss-count"></span></button>' +
        '<button class="oss-filter" data-state="closed">closed<span class="oss-count"></span></button>' +
        "</div>" +
        '<label class="oss-sort-wrap">' +
        '<span class="oss-sort-label">Sort</span>' +
        '<select class="oss-sort" aria-label="Sort pull requests">' +
        '<option value="recent">Newest first</option>' +
        '<option value="oldest">Oldest first</option>' +
        '<option value="org">By organization</option>' +
        '<option value="title">Title A–Z</option>' +
        "</select></label></div>" +
        '<div class="oss-list"></div>' +
        '<div class="oss-orgs" hidden>' +
        '<div class="oss-orgs-group" data-group="org" hidden><span class="oss-orgs-label"></span><div class="oss-orgs-list"></div></div>' +
        '<div class="oss-orgs-group" data-group="user" hidden><span class="oss-orgs-label"></span><div class="oss-orgs-list"></div></div>' +
        "</div>";

    function esc(s) {
        return String(s).replace(/[&<>"]/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
        });
    }

    /* Compact number: 1234 -> "1.2k" */
    function fmtNum(n) {
        if (n >= 1000) return (n / 1000).toFixed(n < 10000 ? 1 : 0) + "k";
        return String(n);
    }

    function fmtDate(iso) {
        var d = new Date(iso);
        if (isNaN(d)) return "";
        return d.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
        });
    }

    /* +additions / -deletions, green and red. Omitted if the data source
       didn't provide the numbers. */
    function diffStat(pr) {
        if (typeof pr.additions !== "number" || typeof pr.deletions !== "number") {
            return "";
        }
        return (
            '<span class="oss-diff">' +
            '<span class="oss-add">+' + fmtNum(pr.additions) + "</span>" +
            '<span class="oss-del">−' + fmtNum(pr.deletions) + "</span></span>"
        );
    }

    /* ---------------------------------------------------------------------
       Data source #1: client-side GitHub REST API (no backend needed).
       Returns PRs normalized to the same shape the proxy produces.
       --------------------------------------------------------------------- */
    function loadFromGitHub(username, token) {
        var headers = { Accept: "application/vnd.github+json" };
        if (token) headers.Authorization = "Bearer " + token;

        // Exclude PRs to the user's own repos so this stays outside contributions.
        var q = "author:" + username + " type:pr -user:" + username;
        var url =
            "https://api.github.com/search/issues?per_page=100&q=" +
            encodeURIComponent(q);

        return fetch(url, { headers })
            .then(function (r) {
                if (!r.ok) throw new Error("GitHub search failed: " + r.status);
                return r.json();
            })
            .then(function (data) {
                var prs = (data.items || []).map(function (it) {
                    var full = it.repository_url.replace(
                        "https://api.github.com/repos/",
                        ""
                    );
                    var owner = full.split("/")[0];
                    var mergedAt = it.pull_request && it.pull_request.merged_at;
                    return {
                        title: it.title,
                        url: it.html_url,
                        number: it.number,
                        state: mergedAt ? "merged" : it.state, // open|closed
                        createdAt: it.created_at,
                        date: mergedAt || it.closed_at || it.created_at,
                        org: owner,
                        ownerType: null, // filled in below
                        repo: full.split("/")[1],
                        nameWithOwner: full,
                        additions: undefined, // filled in below (best effort)
                        deletions: undefined,
                    };
                });

                // Owner type (Organization vs User) — one call per unique owner.
                var owners = {};
                prs.forEach(function (p) {
                    owners[p.org] = true;
                });
                var typeCalls = Object.keys(owners).map(function (o) {
                    return fetch("https://api.github.com/users/" + o, { headers })
                        .then(function (r) {
                            return r.ok ? r.json() : null;
                        })
                        .then(function (u) {
                            if (u) owners[o] = u.type;
                        })
                        .catch(function () {});
                });

                // Diffstats — one call per PR. Capped to stay friendly to the
                // unauthenticated rate limit; extra PRs simply omit the +/-.
                var CAP = 40;
                var diffCalls = prs.slice(0, CAP).map(function (p) {
                    return fetch(
                        "https://api.github.com/repos/" +
                            p.nameWithOwner +
                            "/pulls/" +
                            p.number,
                        { headers }
                    )
                        .then(function (r) {
                            return r.ok ? r.json() : null;
                        })
                        .then(function (d) {
                            if (d) {
                                p.additions = d.additions;
                                p.deletions = d.deletions;
                            }
                        })
                        .catch(function () {});
                });

                return Promise.all(typeCalls.concat(diffCalls)).then(function () {
                    prs.forEach(function (p) {
                        if (typeof owners[p.org] === "string") {
                            p.ownerType = owners[p.org];
                        }
                    });
                    return prs;
                });
            });
    }

    /* ---------------------------------------------------------------------
       Data source #2: a server proxy returning { prs: [...] } already shaped.
       --------------------------------------------------------------------- */
    function loadFromUrl(dataUrl) {
        return fetch(dataUrl)
            .then(function (r) {
                if (!r.ok) throw new Error(r.status);
                return r.json();
            })
            .then(function (data) {
                return data.prs || [];
            });
    }

    /* ---------------------------------------------------------------------
       Render one widget instance into `target`.
       --------------------------------------------------------------------- */
    function render(options) {
        options = options || {};
        var root =
            typeof options.target === "string"
                ? document.querySelector(options.target)
                : options.target;
        if (!root) {
            throw new Error("OSSWidget: target element not found");
        }

        root.classList.add("oss-widget");
        if (options.theme === "dark") root.classList.add("oss-dark");
        if (options.theme === "light") root.classList.add("oss-light");
        root.innerHTML = SHELL;

        var labels = options.labels || {};
        root
            .querySelector('.oss-orgs-group[data-group="org"] .oss-orgs-label')
            .textContent = labels.org || "Organizations";
        root
            .querySelector('.oss-orgs-group[data-group="user"] .oss-orgs-label')
            .textContent = labels.user || "Individuals";

        var toolbar = root.querySelector(".oss-toolbar");
        var filters = root.querySelector(".oss-filters");
        var sortEl = root.querySelector(".oss-sort");
        var list = root.querySelector(".oss-list");
        var orgsEl = root.querySelector(".oss-orgs");

        var LIMIT = options.limit || 5;
        var current = "merged";
        var sortMode = "recent";
        var expanded = false;
        var byState = { merged: [], open: [], closed: [] };

        /* Returns a sorted copy of the current state's PRs. */
        function getSorted() {
            var items = (byState[current] || []).slice();
            if (sortMode === "oldest") {
                items.sort(function (a, b) {
                    return new Date(a.date) - new Date(b.date);
                });
            } else if (sortMode === "org") {
                /* Group by org, orgs with the most PRs first, then newest
                   first within each org. */
                var counts = {};
                items.forEach(function (p) {
                    counts[p.org] = (counts[p.org] || 0) + 1;
                });
                items.sort(function (a, b) {
                    var d = counts[b.org] - counts[a.org];
                    if (d) return d;
                    if (a.org !== b.org) return a.org.localeCompare(b.org);
                    return new Date(b.date) - new Date(a.date);
                });
            } else if (sortMode === "title") {
                items.sort(function (a, b) {
                    return a.title.localeCompare(b.title);
                });
            } else {
                /* recent (default): newest first */
                items.sort(function (a, b) {
                    return new Date(b.date) - new Date(a.date);
                });
            }
            return items;
        }

        function render_() {
            var items = getSorted();
            if (!items.length) {
                list.innerHTML =
                    '<p class="oss-pr" style="padding:9px 4px">No ' +
                    current +
                    " pull requests.</p>";
                return;
            }
            var shown = expanded ? items : items.slice(0, LIMIT);
            var html = shown
                .map(function (pr) {
                    return (
                        '<a class="oss-row" href="' +
                        esc(pr.url) +
                        '" target="_blank" rel="noopener">' +
                        ICONS[current] +
                        '<span class="oss-title">' +
                        esc(pr.title) +
                        "</span>" +
                        '<span class="oss-repo">' +
                        esc(pr.nameWithOwner) +
                        "</span>" +
                        diffStat(pr) +
                        '<span class="oss-date">' +
                        esc(fmtDate(pr.date)) +
                        "</span></a>"
                    );
                })
                .join("");
            var extra = items.length - LIMIT;
            if (extra > 0) {
                html +=
                    '<button class="oss-more" type="button">' +
                    (expanded ? "Show less" : "Show " + extra + " more") +
                    "</button>";
            }
            list.innerHTML = html;
            var moreBtn = list.querySelector(".oss-more");
            if (moreBtn) {
                moreBtn.addEventListener("click", function () {
                    expanded = !expanded;
                    render_();
                });
            }
        }

        /* Owners of merged PRs as avatar + name chips, split into
           organizations and individuals, each ordered by number of merged
           PRs (most on the left, descending). */
        function renderOrgs() {
            var counts = {};
            var types = {};
            byState.merged.forEach(function (pr) {
                counts[pr.org] = (counts[pr.org] || 0) + 1;
                types[pr.org] = pr.ownerType;
            });

            function chip(org) {
                return (
                    '<a class="oss-org-chip" href="https://github.com/' +
                    esc(org) +
                    '" target="_blank" rel="noopener">' +
                    '<img src="https://github.com/' +
                    esc(org) +
                    '.png?size=40" alt="" loading="lazy" ' +
                    "onerror=\"this.style.display='none'\" />" +
                    "<span>" +
                    esc(org) +
                    "</span>" +
                    '<span class="oss-org-count" title="' +
                    counts[org] +
                    " merged PR" +
                    (counts[org] === 1 ? "" : "s") +
                    '">' +
                    counts[org] +
                    "</span></a>"
                );
            }

            function fillGroup(kind, predicate) {
                var groupEl = orgsEl.querySelector(
                    '.oss-orgs-group[data-group="' + kind + '"]'
                );
                if (!groupEl) return false;
                var owners = Object.keys(counts).filter(predicate);
                if (!owners.length) return false;
                owners.sort(function (a, b) {
                    return counts[b] - counts[a] || a.localeCompare(b);
                });
                groupEl.querySelector(".oss-orgs-list").innerHTML = owners
                    .map(chip)
                    .join("");
                groupEl.hidden = false;
                return true;
            }

            /* GitHub owner type is "Organization" or "User"; anything that
               isn't explicitly a User is treated as an organization. */
            var hasOrgs = fillGroup("org", function (o) {
                return types[o] !== "User";
            });
            var hasUsers = fillGroup("user", function (o) {
                return types[o] === "User";
            });
            if (hasOrgs || hasUsers) orgsEl.hidden = false;
        }

        /* ---- Wire up controls ---- */
        filters.addEventListener("click", function (e) {
            var btn = e.target.closest(".oss-filter");
            if (!btn) return;
            filters.querySelectorAll(".oss-filter").forEach(function (b) {
                b.classList.remove("active");
            });
            btn.classList.add("active");
            current = btn.getAttribute("data-state");
            expanded = false;
            render_();
        });

        sortEl.addEventListener("change", function () {
            sortMode = sortEl.value;
            expanded = false;
            render_();
        });

        /* ---- Load data, then populate ---- */
        var loader = options.dataUrl
            ? loadFromUrl(options.dataUrl)
            : loadFromGitHub(options.username, options.token);

        loader
            .then(function (prs) {
                if (!prs.length) {
                    list.innerHTML =
                        '<p class="oss-pr" style="padding:9px 4px">No pull requests found.</p>';
                    return;
                }
                prs.forEach(function (pr) {
                    if (byState[pr.state]) byState[pr.state].push(pr);
                });

                filters.querySelectorAll(".oss-filter").forEach(function (btn) {
                    var st = btn.getAttribute("data-state");
                    btn.querySelector(".oss-count").textContent =
                        byState[st].length;
                });
                toolbar.hidden = false;
                renderOrgs();

                /* Default to the first non-empty filter. */
                if (!byState.merged.length) {
                    current =
                        (byState.open.length && "open") ||
                        (byState.closed.length && "closed") ||
                        "merged";
                    filters.querySelectorAll(".oss-filter").forEach(function (b) {
                        b.classList.toggle(
                            "active",
                            b.getAttribute("data-state") === current
                        );
                    });
                }
                render_();
            })
            .catch(function (err) {
                list.innerHTML =
                    '<p class="oss-pr" style="padding:9px 4px">Could not load pull requests.</p>';
                if (global.console) console.error("OSSWidget:", err);
            });
    }

    global.OSSWidget = { render: render };
})(typeof window !== "undefined" ? window : this);
