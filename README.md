# Personal Works Index

The page is published through GitHub Pages. `library.json` is the canonical data file. The repository and site are public, including the review text in the records.

## Preview on this computer

```sh
python3 build.py
python3 -m http.server 8000 --directory dist
```

Open <http://localhost:8000>.

## Edit from the public page

Visitors can browse the published data without signing in. After the editor service is configured, the GitHub owner can sign in, edit records and links, then choose **发布更新**. The Worker commits the full library to this repository; GitHub Actions then republishes the Pages site.

## Configure online editing

The GitHub Pages site is static. Online publishing uses the small Cloudflare Worker in `worker.js` as an OAuth and GitHub API proxy. It accepts write requests only from the Pages origin and only for the GitHub account in `ALLOWED_LOGIN`.

1. Create a **GitHub App** for this account. Set its homepage to the Pages URL, its callback URL to `https://<worker-host>/auth/callback`, allow user authorization, and grant **Contents: Read and write** as its only repository permission. Install it on **Only select repositories → personal-works-index**. Keep the app private to this account.
2. Deploy `worker.js` with `wrangler.toml` to Cloudflare Workers. Set secrets `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and a long random `SESSION_SECRET` using `npx wrangler secret put NAME`.
3. In the GitHub repository, add the Actions variable `EDITOR_API_BASE` with the Worker URL (for example `https://personal-works-index-editor.<your-subdomain>.workers.dev`). Push the updated files to `main` to publish the login controls.

The browser keeps the short-lived GitHub access token in memory only. It is not written to localStorage. Signing out or closing the tab ends the editing session. The Worker checks the authorized GitHub account again before every write and checks the file SHA before committing, so a stale editor cannot silently overwrite a newer publish.

## Local preview

Use `EDITOR_API_BASE=https://<worker-host> python3 build.py` to include the editor service URL in a local preview. The workflow in `.github/workflows/publish.yml` builds and deploys on every push to `main`. In repository **Settings → Pages**, choose **GitHub Actions** as the source.
