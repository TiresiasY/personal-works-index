# Personal Works Index

The page is published through GitHub Pages. `library.json` is the canonical data file. The repository and site are public, including the review text in the records.

## Preview on this computer

```sh
python3 build.py
python3 -m http.server 8000 --directory dist
```

Open <http://localhost:8000>.

## Update the public page

1. In the page, select **导出备份**. The downloaded JSON contains the complete current library, including edits, imported entries, and links.
2. Replace this repository's `library.json` with that file.
3. Commit and push the change to `main`. GitHub Actions rebuilds and republishes the page automatically.

You can replace `library.json` from a local Git clone, using GitHub Desktop, or upload the file in the GitHub repository's **Add file → Upload files** page. The last option lets GitHub build the page without installing tools locally.

## First deployment

The workflow in `.github/workflows/pages.yml` builds the page and deploys on every push to `main`. In repository **Settings → Pages**, choose **GitHub Actions** as the source.
