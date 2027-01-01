#!/usr/bin/env node
'use strict';

/**
 * Renders Chrome Web Store & Firefox AMO promotional graphics and screenshots
 * from HTML/CSS scenes using an installed Chromium browser (Edge or Chrome) in headless mode.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname);
const SRC_DIR = path.join(ROOT, 'src');
const OUT_DIR = path.join(ROOT, 'out');

const ASSETS = [
  { html: '01-playlist-multiselect.html', out: '01-playlist-multiselect-1280x800.png', width: 1280, height: 800 },
  { html: '02-add-to-playlist.html', out: '02-add-to-playlist-1280x800.png', width: 1280, height: 800 },
  { html: '03-filter-and-regex.html', out: '03-filter-and-regex-1280x800.png', width: 1280, height: 800 },
  { html: '04-light-mode-and-popup.html', out: '04-light-mode-and-popup-1280x800.png', width: 1280, height: 800 },
  { html: 'promo-small-440x280.html', out: 'promo-small-440x280.png', width: 440, height: 280 },
  { html: 'promo-marquee-1400x560.html', out: 'promo-marquee-1400x560.png', width: 1400, height: 560 },
];

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore access errors
    }
  }
  throw new Error('No Chromium-based browser (Edge/Chrome) found. Set CHROME_PATH env var.');
}

function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error(`Invalid PNG file: ${filePath}`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
  };
}

function main() {
  const browser = findBrowser();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`Using headless browser: ${browser}`);

  for (const asset of ASSETS) {
    const srcPath = path.join(SRC_DIR, asset.html);
    const outPath = path.join(OUT_DIR, asset.out);
    const url = pathToFileURL(srcPath).href;

    execFileSync(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--virtual-time-budget=1500',
        `--window-size=${asset.width},${asset.height}`,
        `--screenshot=${outPath}`,
        url,
      ],
      { stdio: 'pipe' }
    );

    const meta = readPngSize(outPath);
    if (meta.width !== asset.width || meta.height !== asset.height) {
      throw new Error(
        `Dimension mismatch for ${asset.out}: expected ${asset.width}x${asset.height}, got ${meta.width}x${meta.height}`
      );
    }
    console.log(
      `  OK: out/${asset.out} (${meta.width}x${meta.height}, ${(meta.bytes / 1024).toFixed(1)} KB)`
    );
  }
}

main();
