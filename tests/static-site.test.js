import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { scenarioUrl } from '../dist/scenario-links.js';

const root = new URL('../dist/', import.meta.url);
const projectBase = 'https://mentalnomad.github.io/bus-bunching-lab/';

async function files(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const relative = prefix + entry.name;
    if (entry.isDirectory())
      result.push(...(await files(new URL(entry.name + '/', directory), relative + '/')));
    else result.push(relative);
  }
  return result;
}

test('static page links, styles and module imports resolve under the GitHub Pages project path', async () => {
  for (const path of await files(root)) {
    if (!/\.(?:html|js)$/.test(path)) continue;
    const text = await readFile(new URL(path, root), 'utf8');
    const refs = path.endsWith('.html')
      ? [...text.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1])
      : [...text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
    for (const ref of refs) {
      if (/^(?:https?:|data:|mailto:|#)/.test(ref)) continue;
      const resolved = new URL(ref, new URL(path, projectBase));
      assert(resolved.href.startsWith(projectBase), `${path}: ${ref} escapes the project path`);
      const relative = resolved.pathname.slice(new URL(projectBase).pathname.length);
      const local = new URL(relative || 'index.html', root);
      assert((await stat(local)).isFile(), `${path}: missing ${ref}`);
    }
  }
});

test('shared scenario URLs retain the GitHub Pages project prefix', () => {
  assert.equal(
    scenarioUrl(projectBase + 'lab.html?scenario=balanced#bus-lab-copy-example', 'express'),
    projectBase + 'lab.html?scenario=express',
  );
});

test('the home entry opens the introduction and preserves old scenario, copy and section links', async () => {
  const index = await readFile(new URL('index.html', root), 'utf8');
  const script = index.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)?.[1];
  assert(script, 'home redirect script missing');
  const cases = [
    ['', 'bus-bunching.html'],
    ['index.html', 'bus-bunching.html'],
    ['?utm_source=class#fixed', 'bus-bunching.html?utm_source=class#fixed'],
    ['#random', 'bus-bunching.html#random'],
    ['#delay', 'bus-bunching.html#delay'],
    ['?scenario=dropoff#scenarioLibrary', 'lab.html?scenario=dropoff#scenarioLibrary'],
    ['index.html?scenario=missing', 'lab.html?scenario=missing'],
    ['#scenarioLibrary', 'lab.html#scenarioLibrary'],
    [
      'index.html#bus-lab-copy-1fb13022-5942-48f4-a91b-21126051afde',
      'lab.html#bus-lab-copy-1fb13022-5942-48f4-a91b-21126051afde',
    ],
  ];
  for (const base of ['https://example.test/', projectBase]) {
    for (const [from, to] of cases) {
      const location = new URL(from, base);
      let destination;
      location.replace = (url) => {
        destination = new URL(url, location).href;
      };
      runInNewContext(script, { location, window: { location }, URL, URLSearchParams });
      assert.equal(destination, new URL(to, base).href, location.href);
    }
  }
});

test('the introduction and full lab link directly to one another and to the skipping report', async () => {
  for (const [page, other] of [
    ['bus-bunching.html', 'lab.html'],
    ['lab.html', 'bus-bunching.html'],
  ]) {
    const html = await readFile(new URL(page, root), 'utf8');
    const paths = [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(
      ([, href]) => new URL(href, new URL(page, projectBase)).pathname,
    );
    for (const target of [other, 'skipping-report.html']) {
      assert(
        paths.includes(new URL(target, projectBase).pathname),
        `${page} should link to ${target}`,
      );
    }
  }
});
