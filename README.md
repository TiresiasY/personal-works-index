# Personal Works Index

The site is published with GitHub Pages. `library.json` is the canonical dataset. The repository and page are public, including all review text.

## Preview locally

```sh
python3 build.py
python3 -m http.server 8000 --directory dist
```

Open <http://localhost:8000>.

## Update the public page

1. In the app, choose **导出备份**. The downloaded JSON contains the entire current library, including edited records and references.
2. Replace this repository's `library.json` with the downloaded file.
3. Commit and push the change to `main`. GitHub Actions rebuilds and deploys the page.

For local Git updates, use a clone of this repository in GitHub Desktop or another Git client. You can also upload the replacement `library.json` through the repository's **Add file → Upload files** page.

## First deployment

The workflow at `.github/workflows/publish.yml` deploys on every push to `main`. GitHub Pages is configured to use **GitHub Actions** as the source.
