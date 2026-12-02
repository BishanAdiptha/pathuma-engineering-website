# Pathuma Engineering Work – website

## Run / publish

```bash
npm install
npm run dev        # preview locally
npm run deploy     # build + publish to the live website (GitHub Pages)
```

Save the source code to GitHub as usual:

```bash
git add .
git commit -m "your message"
git push origin main
```

## Photos – IMPORTANT (this is what keeps the site fast)

Never put full-size photos in `public/`. Everything in `public/` is uploaded to the website
exactly as it is, so a single 8 MB photo makes the site slow for every visitor.

Put your **original** photos in `source-images/` (they are never uploaded), then run:

```bash
npm install --no-save sharp     # one time
npm run optimize:images
```

This creates small AVIF + WebP copies in several sizes (`public/assets/img/`) and updates
`src/image-manifest.json` / `src/gallery-manifest.json`. Visitors' phones then download only
the one small file that fits their screen (about 10–60 KB instead of 1–8 MB).

| Put the photo here                          | It appears as                                |
| ------------------------------------------- | -------------------------------------------- |
| `source-images/1st.jpg` … `5th.jpg`         | the 5 hero slideshow photos, in order        |
| `source-images/<card name>.jpg`             | the photo on a collection card               |
| `source-images/gallery-01/` … `gallery-07/` | photos inside that card's popup gallery      |
| `source-images/founder-photo.png`           | founder portrait                             |
| `source-images/logo-pew.png`                | logo                                         |

Adding a **new** card photo name needs one extra line in `src/App.jsx` (`manifest.cards['your-name']`).
Gallery photos need no code change: just drop them into the folder and run the command.

## Other speed features

- `public/sw.js` – saves the site on the visitor's phone, so repeat visits are instant and work offline.
- Fonts load in the background, the page never waits for them.
- The first hero photo is preloaded; other photos load only when the visitor gets near them.
