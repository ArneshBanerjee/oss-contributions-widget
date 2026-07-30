// Optional serverless proxy for the OSS contributions widget (Vercel-style).
//
// Point the widget at this endpoint with `dataUrl: "/api/prs"` to keep your
// GitHub token server-side and avoid the browser's unauthenticated rate limit.
// It queries the GitHub GraphQL API and returns a trimmed, cache-friendly
// payload in exactly the shape the widget expects: { prs: [ ... ] }.
//
// Setup:
//   1. Deploy this file as a serverless function (e.g. `api/prs.js` on Vercel).
//   2. Set two environment variables:
//        GITHUB_TOKEN  – a token with `public_repo` (read) scope.
//        GITHUB_LOGIN  – the GitHub username whose PRs you want to show.
//
// Not on Vercel? The handler is a plain (req, res) function — adapt the export
// to your platform (Netlify, Cloudflare, Express, etc.).

// Fallback login if GITHUB_LOGIN isn't set. <-- replace or set the env var.
const LOGIN = process.env.GITHUB_LOGIN || "your-github-username";

const QUERY = `
  query($q: String!) {
    search(query: $q, type: ISSUE, first: 100) {
      nodes {
        ... on PullRequest {
          title
          url
          number
          state
          merged
          additions
          deletions
          createdAt
          mergedAt
          closedAt
          repository {
            name
            nameWithOwner
            owner { login __typename }
          }
        }
      }
    }
  }
`;

module.exports = async (req, res) => {
    const token = process.env.GITHUB_TOKEN;
    if (!token) {
        res.status(500).json({ error: "GITHUB_TOKEN is not configured" });
        return;
    }

    try {
        const gh = await fetch("https://api.github.com/graphql", {
            method: "POST",
            headers: {
                Authorization: "Bearer " + token,
                "Content-Type": "application/json",
                "User-Agent": LOGIN + "-oss-widget",
            },
            body: JSON.stringify({
                query: QUERY,
                // Exclude PRs to the user's own repos so this stays a list of
                // outside contributions.
                variables: { q: "author:" + LOGIN + " type:pr -user:" + LOGIN },
            }),
        });

        if (!gh.ok) {
            res.status(502).json({ error: "GitHub API error: " + gh.status });
            return;
        }

        const json = await gh.json();
        if (json.errors) {
            res.status(502).json({ error: json.errors[0].message });
            return;
        }

        const prs = (json.data.search.nodes || [])
            .filter((n) => n && n.repository)
            .map((n) => ({
                title: n.title,
                url: n.url,
                number: n.number,
                // Normalize to open / merged / closed.
                state: n.merged ? "merged" : n.state.toLowerCase(),
                additions: n.additions,
                deletions: n.deletions,
                createdAt: n.createdAt,
                date: n.mergedAt || n.closedAt || n.createdAt,
                org: n.repository.owner.login,
                // "Organization" or "User" — lets the UI split orgs from people.
                ownerType: n.repository.owner.__typename,
                repo: n.repository.name,
                nameWithOwner: n.repository.nameWithOwner,
            }))
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        // Cache at the edge for an hour, serve stale while revalidating.
        res.setHeader(
            "Cache-Control",
            "public, s-maxage=3600, stale-while-revalidate=86400"
        );
        res.status(200).json({ prs });
    } catch (err) {
        res.status(500).json({ error: String(err) });
    }
};
