#!/usr/bin/env node
'use strict';

/**
 * Cross-platform, dependency-free packager for Chrome Web Store & Firefox Add-ons (AMO).
 * Generates POSIX-compliant .zip archives (strictly forward slashes '/' in zip entries,
 * required by Mozilla AMO) and injects Firefox gecko + data_collection_permissions settings.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const EXTENSION_FILES = [
  'i18n.js',
  'core.js',
  'innertube-bridge.js',
  'content.js',
  'styles.css',
  'popup.html',
  'popup.css',
  'popup.js',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png',
];

const FIREFOX_GECKO_SETTINGS = {
  gecko: {
    id: 'multiselect-next@youtube-tools.ext',
    strict_min_version: '140.0',
    data_collection_permissions: {
      required: ['none'],
    },
  },
};

// CRC32 Lookup Table for ZIP format
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a standard PKZIP buffer from [{ name: 'posix/path', data: Buffer }]
 */
function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  // Fixed DOS timestamp (2026-01-01 00:00:00) for reproducible builds
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    // Enforce POSIX forward slashes for Mozilla AMO & Chrome Web Store compatibility
    const posixName = entry.name.replace(/\\/g, '/');
    const nameBuf = Buffer.from(posixName, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32(rawData);
    const deflated = zlib.deflateRawSync(rawData, { level: 9 });

    const useDeflate = deflated.length < rawData.length;
    const method = useDeflate ? 8 : 0;
    const compData = useDeflate ? deflated : rawData;

    // Local File Header (30 bytes + filename)
    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0); // signature
    localHdr.writeUInt16LE(20, 4); // version needed (2.0)
    localHdr.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHdr.writeUInt16LE(method, 8);
    localHdr.writeUInt16LE(dosTime, 10);
    localHdr.writeUInt16LE(dosDate, 12);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(compData.length, 18);
    localHdr.writeUInt32LE(rawData.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHdr, nameBuf, compData);

    // Central Directory Header (46 bytes + filename)
    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0); // signature
    centralHdr.writeUInt16LE(20, 4); // version made by
    centralHdr.writeUInt16LE(20, 6); // version needed
    centralHdr.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHdr.writeUInt16LE(method, 10);
    centralHdr.writeUInt16LE(dosTime, 12);
    centralHdr.writeUInt16LE(dosDate, 14);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(compData.length, 20);
    centralHdr.writeUInt32LE(rawData.length, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30); // extra len
    centralHdr.writeUInt16LE(0, 32); // comment len
    centralHdr.writeUInt16LE(0, 34); // disk number
    centralHdr.writeUInt16LE(0, 36); // internal attrs
    centralHdr.writeUInt32LE(0, 38); // external attrs
    centralHdr.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(centralHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + compData.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function writeTargetBuild(targetName, manifestObj) {
  const outDir = path.join(DIST, targetName);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const entries = [];
  const manifestJson = JSON.stringify(manifestObj, null, 2) + '\n';
  fs.writeFileSync(path.join(outDir, 'manifest.json'), manifestJson, 'utf8');
  entries.push({ name: 'manifest.json', data: Buffer.from(manifestJson, 'utf8') });

  for (const relPath of EXTENSION_FILES) {
    const srcPath = path.join(ROOT, relPath);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing required extension file: ${relPath}`);
    }
    const destPath = path.join(outDir, relPath);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const buf = fs.readFileSync(srcPath);
    fs.writeFileSync(destPath, buf);
    entries.push({ name: relPath.replace(/\\/g, '/'), data: buf });
  }

  const zipName = `multiselect-next-${targetName}-v${manifestObj.version}.zip`;
  const zipPath = path.join(DIST, zipName);
  const zipBuf = createZipBuffer(entries);
  fs.writeFileSync(zipPath, zipBuf);

  return { outDir, zipPath, zipName, sizeBytes: zipBuf.length };
}

function main() {
  const baseManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  fs.mkdirSync(DIST, { recursive: true });

  // 1. Chrome build
  const chromeManifest = { ...baseManifest };
  delete chromeManifest.browser_specific_settings;
  const chromeBuild = writeTargetBuild('chrome', chromeManifest);

  // 2. Firefox build (adds gecko ID, strict_min_version 140.0, and data_collection_permissions)
  const firefoxManifest = {
    ...baseManifest,
    browser_specific_settings: FIREFOX_GECKO_SETTINGS,
  };
  const firefoxBuild = writeTargetBuild('firefox', firefoxManifest);

  console.log('Build completed successfully:');
  console.log(`  [Chrome]  dist/${chromeBuild.zipName} (${(chromeBuild.sizeBytes / 1024).toFixed(1)} KB)`);
  console.log(`  [Firefox] dist/${firefoxBuild.zipName} (${(firefoxBuild.sizeBytes / 1024).toFixed(1)} KB)`);

  // Check Ko-fi placeholder reminder
  const i18nMod = require(path.join(ROOT, 'i18n.js'));
  if (i18nMod.KOFI_URL === 'https://ko-fi.com/') {
    console.log(
      '\n  [Tip] Update KOFI_URL in i18n.js (line 10) with your personal Ko-fi link (e.g. https://ko-fi.com/yourname) before uploading to stores.'
    );
  }
}

if (require.main === module) {
  main();
}

module.exports = { main, createZipBuffer, FIREFOX_GECKO_SETTINGS };
