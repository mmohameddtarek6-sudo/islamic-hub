// Builds the Vercel copy of islamic-hub.
//
// The same repository serves two hosts: Cloudflare Pages at islamic-hub.pages.dev
// and Vercel at the project's own host. The HTML in this repo is written for the
// Pages host, so this script copies the site into dist/ and rewrites every absolute
// reference to the Pages host into this host: canonical links, og:url, twitter
// metadata, JSON-LD, the sitemap and the robots Sitemap line.
//
// The target host comes from the environment Vercel sets during a build, so the
// build cannot guess a hostname that is not the one actually serving the site.
//
// Nothing here touches the files in the repository, so the Pages deployment is
// unchanged: Pages uploads the repo as it is.
//
//   node scripts/vercel-build.mjs
//
// Set SITE_URL to build for a different host.

import { cp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const OUT = path.join(ROOT, 'dist');
const PAGES_HOST = 'https://islamic-hub.pages.dev';

function defaultTarget() {
  if (process.env.SITE_URL) return process.env.SITE_URL;
  const assigned = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (assigned) return `https://${assigned}`;
  return 'https://islamic-hub.vercel.app';
}
const TARGET = defaultTarget().replace(/\/+$/, '');

// Files and directories that belong to the Cloudflare deployment or to this build,
// not to the published site.
const SKIP = new Set([
  'functions', 'scripts', 'dist', 'node_modules', '.git', '.github',
  'vercel.json', 'package.json', 'package-lock.json', '_routes.json', '_headers', '.gitignore',
]);

const TEXT = /\.(html|xml|txt|json|webmanifest)$/i;

async function copyDir(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
    if (SKIP.has(entry.name)) continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(src, dst);
    else if (entry.isFile()) await cp(src, dst);
  }
}

async function rewriteDir(dir) {
  let changed = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { changed += await rewriteDir(p); continue; }
    if (!entry.isFile() || !TEXT.test(entry.name)) continue;
    const before = await readFile(p, 'utf8');
    const after = before.split(PAGES_HOST).join(TARGET);
    if (after !== before) { await writeFile(p, after); changed++; }
  }
  return changed;
}

if (!existsSync(path.join(ROOT, 'index.html'))) {
  console.error('vercel-build: no index.html at the repo root, refusing to build');
  process.exit(1);
}

await rm(OUT, { recursive: true, force: true });
await copyDir(ROOT, OUT);
const rewritten = await rewriteDir(OUT);

// The sitemap must name this host and hold every page the Pages sitemap holds.
const sitemapPath = path.join(OUT, 'sitemap.xml');
if (!existsSync(sitemapPath)) {
  console.error('vercel-build: no sitemap.xml in the build');
  process.exit(1);
}
{
  const sitemap = await readFile(sitemapPath, 'utf8');
  if (sitemap.includes('pages.dev')) {
    console.error('vercel-build: sitemap still names the Pages host after rewriting');
    process.exit(1);
  }
  const count = (sitemap.match(/<loc>/g) || []).length;
  if (count !== 9) {
    console.error(`vercel-build: this host's sitemap has ${count} entries, expected 9`);
    process.exit(1);
  }
  console.log(`vercel-build: sitemap lists ${count} pages on ${TARGET}`);
}

const robotsPath = path.join(OUT, 'robots.txt');
if (!existsSync(robotsPath)) {
  console.error('vercel-build: no robots.txt in the build');
  process.exit(1);
}
{
  const robots = await readFile(robotsPath, 'utf8');
  if (!robots.includes(`Sitemap: ${TARGET}/sitemap.xml`)) {
    console.error('vercel-build: robots.txt does not point at this host');
    process.exit(1);
  }
}

// Every page must be self-canonical on this host.
{
  let pages = 0, wrong = 0;
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(p); continue; }
      if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
      const html = await readFile(p, 'utf8');
      const m = html.match(/<link rel="canonical" href="([^"]*)"/i);
      if (!m) continue;
      pages++;
      if (!m[1].startsWith(TARGET)) { wrong++; console.error(`vercel-build: canonical on ${p} is ${m[1]}`); }
    }
  };
  await walk(OUT);
  if (pages === 0 || wrong > 0) {
    console.error(`vercel-build: ${wrong} of ${pages} canonicals are not on this host`);
    process.exit(1);
  }
  console.log(`vercel-build: ${pages} pages self-canonical on ${TARGET}`);
}

// The analytics beacon reports to a Cloudflare Web Analytics entry. Each host has its
// own entry, so the token must match the host: a shared token merges the two hosts into
// one counter line, which is the thing this split exists to prevent.
{
  const PAGES_CF_TOKEN = '268035a4550c4609bcbb67907503b22d';
  const CF_TOKEN_BY_HOST = {
    'https://islamic-hub-chi.vercel.app': '753240694a644570b2c8011c21a10db4',
  };
  const CF_TOKEN = process.env.CF_BEACON_TOKEN || CF_TOKEN_BY_HOST[TARGET] || '';
  if (!CF_TOKEN) {
    console.warn(`vercel-build: no Cloudflare beacon token known for ${TARGET}; the beacon keeps the pages.dev token and both hosts count into one entry`);
  } else if (CF_TOKEN === PAGES_CF_TOKEN) {
    console.error('vercel-build: the pages.dev beacon token was given for this host; that merges the two counters');
    process.exit(1);
  } else {
    let swapped = 0;
    const walk = async (dir) => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) { await walk(p); continue; }
        if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
        const before = await readFile(p, 'utf8');
        const after = before.split(PAGES_CF_TOKEN).join(CF_TOKEN);
        if (after !== before) { await writeFile(p, after); swapped++; }
        if (after.includes(PAGES_CF_TOKEN)) {
          console.error(`vercel-build: the pages.dev beacon token survived in ${p}`);
          process.exit(1);
        }
      }
    };
    await walk(OUT);
    console.log(`vercel-build: beacon token for ${TARGET} set in ${swapped} pages`);
  }
}

console.log(`vercel-build: ${rewritten} files rewritten from ${PAGES_HOST} to ${TARGET}`);
