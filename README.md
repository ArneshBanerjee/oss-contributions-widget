# oss-contributions-widget

A tiny, dependency-free widget that shows the pull requests a GitHub user has
opened on **other people's** repositories — filterable by state, sortable, with
per-PR diffstats and a set of owner "chips" split into **Organizations** and
**Individuals** (ordered by how many PRs you've merged with each).

Drop it into any website. No build step, no framework.

![states: merged / open / closed · sort · +/- diffstats · org & individual chips](#)

## Features

- **Filter** by `merged` / `open` / `closed`, with live counts.
- **Sort**: newest first, oldest first, grouped by organization, or title A–Z.
- **Diffstats**: green `+additions` / red `−deletions` per PR (compact `1.2k`).
- **Owner chips** split into Organizations vs Individuals, each ordered by
  merged-PR count (most first) with a count badge.
- **Themable** entirely through CSS custom properties — inherits your site's
  font and text color by default. Light/dark automatic (or forced).
- **Two data modes**: zero-config client-side, or a token-secured server proxy.

## Quick start (zero backend)

```html
<link rel="stylesheet" href="oss-widget.css" />

<div id="oss"></div>

<script src="oss-widget.js"></script>
<script>
  OSSWidget.render({ target: "#oss", username: "your-github-username" });
</script>
```

That's it. The widget calls GitHub's public REST API straight from the browser.

> **Rate limits:** unauthenticated requests are capped at 60/hour per IP. That's
> fine for a personal site, but for higher traffic use the server proxy below.

## Production: server proxy (recommended)

To keep a token server-side and dodge per-visitor rate limits, deploy the
included `api/prs.js` (a Vercel-style serverless function) and point the widget
at it:

```js
OSSWidget.render({ target: "#oss", dataUrl: "/api/prs" });
```

Set two environment variables where the function runs:

| Variable       | Description                                        |
| -------------- | -------------------------------------------------- |
| `GITHUB_TOKEN` | A token with `public_repo` (read) scope.           |
| `GITHUB_LOGIN` | The GitHub username whose PRs you want to display.  |

The endpoint returns `{ "prs": [ ... ] }`; you can implement it in any stack as
long as it returns that shape (see [PR shape](#pr-shape)).

## Options

`OSSWidget.render(options)`:

| Option     | Type              | Default                                  | Description                                                             |
| ---------- | ----------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| `target`   | string \| Element | —                                        | **Required.** CSS selector or element to render into.                   |
| `username` | string            | —                                        | GitHub login (client-side mode).                                        |
| `token`    | string            | —                                        | Optional GitHub token to raise the client-side rate limit. Public!      |
| `dataUrl`  | string            | —                                        | Endpoint returning `{ prs: [...] }`. Overrides `username` when present. |
| `limit`    | number            | `5`                                      | Rows shown before "Show more".                                          |
| `theme`    | `"dark"`\|`"light"` | follows OS                             | Force a theme.                                                          |
| `labels`   | object            | `{ org: "Organizations", user: "Individuals" }` | Override the two chip headings.                              |

> ⚠️ Anything in client-side JavaScript is public. Only ever pass a `token`
> with read-only, non-sensitive scopes — or better, use the server proxy.

## Theming

Every color, font, and radius is a CSS custom property on the `.oss-widget`
root, so you can match the widget to your site without touching `oss-widget.css`:

```css
#oss.oss-widget {
    --oss-font: inherit;      /* use your site's body font       */
    --oss-accent: #2563eb;    /* active filter / hover accent    */
    --oss-add: #16a34a;       /* +additions color                */
    --oss-del: #dc2626;       /* −deletions color                */
    --oss-radius: 8px;
}
```

See the top of [`oss-widget.css`](oss-widget.css) for the full list of tokens.
Dark mode applies automatically via `prefers-color-scheme`; add `.oss-light` or
`.oss-dark` to the root to force one.

## PR shape

Both data modes normalize each PR to:

```jsonc
{
  "title": "Fix off-by-one in tokenizer",
  "url": "https://github.com/owner/repo/pull/123",
  "number": 123,
  "state": "merged",              // "merged" | "open" | "closed"
  "additions": 42,                // optional
  "deletions": 7,                 // optional
  "createdAt": "2025-01-02T…Z",
  "date": "2025-01-05T…Z",        // merged/closed/created, for sorting
  "org": "owner",
  "ownerType": "Organization",    // "Organization" | "User"
  "repo": "repo",
  "nameWithOwner": "owner/repo"
}
```

## Local preview

```bash
# any static file server works
npx serve .
# then open the printed URL and try a username
```

## License

MIT — see [LICENSE](LICENSE).
