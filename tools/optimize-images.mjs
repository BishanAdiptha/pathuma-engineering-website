#!/usr/bin/env node
/**
 * Image optimization pipeline for pathumaengineeringwork.github.io
 *
 *   source-images/   <- put your ORIGINAL photos here (never deployed)
 *   public/assets/img/  <- optimized AVIF + WebP files this script writes (deployed)
 *   src/image-manifest.json    <- hero / card / founder / logo info used by the page
 *   src/gallery-manifest.json  <- gallery photo info (loaded only when a gallery opens)
 *
 * Usage:
 *   npm install --no-save sharp      (one time, only needed for this script)
 *   npm run optimize:images
 *
 * Source file conventions
 *   source-images/1st.jpg ... 5th.jpg          hero slideshow, in order
 *   source-images/<anything else>.jpg|png      collection card photo (name = card key)
 *   source-images/founder-photo.png            founder portrait
 *   source-images/logo-pew.png                 logo
 *   source-images/gallery-01 ... gallery-07/   photos shown in each card's gallery
 *
 * Re-running is fast: files that already exist are skipped. Output file names
 * contain a hash of the source photo, so a changed photo gets a new URL and
 * visitors' caches never serve a stale picture.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let sharp;
try {
  sharp = require('sharp');
} catch {
  console.error('sharp is not installed. Run:  npm install --no-save sharp');
  process.exit(1);
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'source-images');
const OUT = path.join(ROOT, 'public', 'assets', 'img');

// aspect = width / height the page shows the photo at (the photo is center-cropped to it,
// exactly what CSS object-fit: cover did before, but without downloading the cropped-away part).
const PRESETS = {
  hero: { aspect: 4 / 5, widths: [160, 320, 480, 640], avif: 50, webp: 70 },
  card: { aspect: 0.72, widths: [240, 400, 600], avif: 42, webp: 62 },
  gallery: { aspect: 4 / 5, widths: [480, 768], avif: 48, webp: 68 },
  founder: { aspect: 3 / 4, widths: [240, 400, 640], avif: 55, webp: 76 },
  logo: { aspect: null, widths: [160, 320, 480], avif: 60, webp: 86, alpha: true },
};

const slug = (s) =>
  s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const isImage = (f) => /\.(jpe?g|png|webp)$/i.test(f);

async function exists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

async function processImage(file, name, presetName) {
  const preset = PRESETS[presetName];
  const bytes = await fs.readFile(file);
  const hash = crypto
    .createHash('sha1')
    .update(bytes)
    .update(JSON.stringify(preset))
    .digest('hex')
    .slice(0, 8);

  const base = sharp(bytes, { failOn: 'none' }).rotate();
  const meta = await base.clone().metadata();
  // dimensions after EXIF rotation
  const rotated = meta.orientation && meta.orientation >= 5;
  const srcW = rotated ? meta.height : meta.width;
  const srcH = rotated ? meta.width : meta.height;

  let cropW = srcW;
  let cropH = srcH;
  const aspect = preset.aspect ?? srcW / srcH;
  if (preset.aspect) {
    if (srcW / srcH > aspect) cropW = Math.floor(srcH * aspect);
    else cropH = Math.floor(srcW / aspect);
  }

  // Never upscale: drop widths above what the photo can really provide.
  const maxW = cropW;
  let widths = preset.widths.filter((w) => w <= maxW);
  if (!widths.length || widths[widths.length - 1] < Math.min(maxW, preset.widths[preset.widths.length - 1])) {
    widths.push(Math.min(maxW, preset.widths[preset.widths.length - 1]));
  }
  widths = [...new Set(widths)].sort((a, b) => a - b);

  const resizeTo = (w) => {
    const h = Math.round(w / aspect);
    let img = base.clone().resize({ width: w, height: h, fit: 'cover', position: 'centre' });
    if (!preset.alpha) img = img.flatten({ background: '#070707' });
    return img;
  };

  for (const w of widths) {
    const avifPath = path.join(OUT, `${name}-${hash}-${w}.avif`);
    const webpPath = path.join(OUT, `${name}-${hash}-${w}.webp`);
    if (!(await exists(avifPath))) {
      await resizeTo(w).avif({ quality: preset.avif, effort: 4, chromaSubsampling: '4:2:0' }).toFile(avifPath);
    }
    if (!(await exists(webpPath))) {
      await resizeTo(w).webp({ quality: preset.webp, effort: 5, smartSubsample: true, alphaQuality: 100 }).toFile(webpPath);
    }
  }

  const topW = widths[widths.length - 1];
  const topH = Math.round(topW / aspect);

  // Tiny blurred preview (inlined, ~200 bytes) shown while the real photo downloads.
  let blur = null;
  let color = null;
  {
    const pw = 16;
    const ph = Math.max(1, Math.round(pw / aspect));
    const cropped = await resizeTo(64).png().toBuffer(); // already cropped to the page's aspect ratio
    const tiny = await sharp(cropped).resize(pw, ph, { fit: 'fill' }).webp({ quality: 35 }).toBuffer();
    blur = `data:image/webp;base64,${tiny.toString('base64')}`;
    const px = await base.clone().resize(1, 1, { fit: 'cover' }).removeAlpha().raw().toBuffer();
    color = '#' + [...px.subarray(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  // Transparent images (the logo) must not get a coloured backdrop
  if (preset.alpha) { blur = null; color = null; }

  return { n: name, h: hash, w: widths, W: topW, H: topH, b: blur, c: color };
}

// simple concurrency limiter
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const top = (await fs.readdir(SRC, { withFileTypes: true })).filter((d) => d.isFile() && isImage(d.name)).map((d) => d.name).sort();
  const dirs = (await fs.readdir(SRC, { withFileTypes: true })).filter((d) => d.isDirectory() && /^gallery-/.test(d.name)).map((d) => d.name).sort();

  const heroFiles = top.filter((f) => /^[1-9]\w*\.(jpe?g|png)$/i.test(f) && /^\dst|^\dnd|^\drd|^\dth/i.test(f));
  const founderFile = top.find((f) => /^founder/i.test(f));
  const logoFile = top.find((f) => /^logo-pew/i.test(f));
  const cardFiles = top.filter((f) => !heroFiles.includes(f) && f !== founderFile && f !== logoFile);

  const jobs = [];
  heroFiles.forEach((f, i) => jobs.push({ kind: 'hero', key: String(i + 1), file: path.join(SRC, f), name: `hero-${i + 1}`, preset: 'hero' }));
  cardFiles.forEach((f) => jobs.push({ kind: 'cards', key: slug(f), file: path.join(SRC, f), name: `card-${slug(f)}`, preset: 'card' }));
  if (founderFile) jobs.push({ kind: 'founder', file: path.join(SRC, founderFile), name: 'founder', preset: 'founder' });
  if (logoFile) jobs.push({ kind: 'logo', file: path.join(SRC, logoFile), name: 'logo', preset: 'logo' });

  const galleryJobs = [];
  for (const d of dirs) {
    const id = d.replace('gallery-', '');
    const files = (await fs.readdir(path.join(SRC, d))).filter(isImage).sort();
    files.forEach((f, i) =>
      galleryJobs.push({ kind: 'gallery', key: id, file: path.join(SRC, d, f), name: `g${id}-${String(i + 1).padStart(2, '0')}`, preset: 'gallery' })
    );
  }

  const all = [...jobs, ...galleryJobs];
  console.log(`Optimizing ${all.length} photos ...`);
  let done = 0;
  const results = await mapLimit(all, 2, async (job) => {
    const r = await processImage(job.file, job.name, job.preset);
    done++;
    if (done % 10 === 0 || done === all.length) console.log(`  ${done}/${all.length}`);
    return { job, r };
  });

  const manifest = { hero: [], cards: {}, founder: null, logo: null };
  const gallery = {};
  for (const { job, r } of results) {
    if (job.kind === 'hero') manifest.hero.push(r);
    else if (job.kind === 'cards') manifest.cards[job.key] = r;
    else if (job.kind === 'founder') manifest.founder = r;
    else if (job.kind === 'logo') manifest.logo = r;
    else {
      // gallery manifest stays small: no blur data, just an average colour
      (gallery[job.key] ||= []).push({ n: r.n, h: r.h, w: r.w, W: r.W, H: r.H, c: r.c });
    }
  }

  // Remove files from older runs that are no longer referenced.
  const keep = new Set();
  const addEntry = (e) => e && e.w.forEach((w) => ['avif', 'webp'].forEach((x) => keep.add(`${e.n}-${e.h}-${w}.${x}`)));
  manifest.hero.forEach(addEntry);
  Object.values(manifest.cards).forEach(addEntry);
  addEntry(manifest.founder);
  addEntry(manifest.logo);
  Object.values(gallery).flat().forEach(addEntry);
  for (const f of await fs.readdir(OUT)) if (!keep.has(f)) await fs.rm(path.join(OUT, f));

  await fs.writeFile(path.join(ROOT, 'src', 'image-manifest.json'), JSON.stringify(manifest));
  await fs.writeFile(path.join(ROOT, 'src', 'gallery-manifest.json'), JSON.stringify(gallery));

  // Small PNG for the browser tab icon.
  if (logoFile) {
    await sharp(path.join(SRC, logoFile)).resize(128, 128, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9, palette: true }).toFile(path.join(ROOT, 'public', 'favicon-pew.png'));
  }

  // Keep the <link rel="preload"> for the first hero photo in index.html in sync.
  const first = manifest.hero[0];
  if (first) {
    const htmlPath = path.join(ROOT, 'index.html');
    let html = await fs.readFile(htmlPath, 'utf8');
    const srcset = first.w.map((w) => `/assets/img/${first.n}-${first.h}-${w}.avif ${w}w`).join(', ');
    const block =
      `<!-- IMG-PRELOAD:START (auto-generated by tools/optimize-images.mjs) -->\n` +
      `    <link rel="preload" as="image" type="image/avif" fetchpriority="high" imagesrcset="${srcset}" imagesizes="clamp(90px, 20vw, 320px)" />\n` +
      `    <!-- IMG-PRELOAD:END -->`;
    html = html.replace(/<!-- IMG-PRELOAD:START[\s\S]*?IMG-PRELOAD:END -->/, block);
    await fs.writeFile(htmlPath, html);
  }

  // Report
  let bytes = 0;
  for (const f of await fs.readdir(OUT)) bytes += (await fs.stat(path.join(OUT, f))).size;
  console.log(`Done. ${keep.size} files, ${(bytes / 1048576).toFixed(2)} MB total in public/assets/img`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
