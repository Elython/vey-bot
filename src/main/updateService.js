'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');

const RELEASES = 'https://api.github.com/repos/Elython/vey-bot/releases';
const RELEASE_PAGE = 'https://github.com/Elython/vey-bot/releases';
const MAX_BYTES = 512 * 1024 * 1024;

function isNewer(latest, current) {
  const match = /^(\d+)\.(\d+)\.(\d+)(-[-\w.]+)?(?:\+[-\w.]+)?$/.exec(current);
  if (!match) throw new Error('Invalid local version');
  const parts = latest.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = parts[i] - Number(match[i + 1]);
    if (difference) return difference > 0;
  }
  return Boolean(match[4]); // A stable release supersedes its development builds.
}

function selectInstaller(release, version) {
  const names = [`Veybot.Setup.${version}.exe`, `Veybot-Setup-${version}.exe`, `Veybot Setup ${version}.exe`];
  return release.assets?.find(asset =>
    names.includes(asset.name) && asset.state === 'uploaded' &&
    Number.isSafeInteger(asset.id) && asset.id > 0 &&
    Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= MAX_BYTES &&
    /^sha256:[a-f0-9]{64}$/.test(asset.digest)
  );
}

async function downloadInstaller(request, asset, file, signal, progress) {
  const options = { signal, redirect: 'manual', headers: { Accept: 'application/octet-stream' } };
  let response = await request(`${RELEASES}/assets/${asset.id}`, options);
  if (response.status === 302) {
    await response.body?.cancel();
    const url = new URL(response.headers.get('location'));
    if (!['https://release-assets.githubusercontent.com', 'https://objects.githubusercontent.com'].includes(url.origin)
      || url.username || url.password) throw new Error('Unexpected installer redirect');
    response = await request(url, options);
  }
  if (response.status !== 200 || !response.body) throw new Error('Download unavailable');

  const hash = createHash('sha256');
  let bytes = 0;
  let lastPercent = -1;
  await pipeline(response.body, async function* (chunks) {
    for await (const chunk of chunks) {
      bytes += chunk.length;
      if (bytes > asset.size) throw new Error('Oversized installer');
      hash.update(chunk);
      const percent = Math.floor(bytes * 100 / asset.size);
      if (percent !== lastPercent) progress(percent);
      lastPercent = percent;
      yield chunk;
    }
  }, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal });
  if (bytes !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest) {
    throw new Error('Installer verification failed');
  }
}

// All URLs, file paths and installer metadata stay in Main. The renderer can
// only accept the specific version from its most recent successful check.
class UpdateService {
  constructor({ current, windowsInstaller, tempDir, shell, request = fetch }) {
    this.current = current;
    this.windowsInstaller = windowsInstaller;
    this.tempDir = tempDir;
    this.shell = shell;
    this.request = request;
  }

  async check() {
    if (this.applying) return { error: true };
    if (this.checking) return this.checking;
    this.offer = null;
    this.checking = this.readRelease().catch(() => ({ error: true })).finally(() => { this.checking = null; });
    return this.checking;
  }

  async readRelease() {
    const response = await this.request(RELEASES + '/latest', {
      headers: { Accept: 'application/vnd.github+json' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 200) throw new Error('Release lookup failed');
    const release = await response.json();
    const version = /^v?(\d{1,9}\.\d{1,9}\.\d{1,9})$/.exec(release.tag_name)?.[1];
    if (!version || release.draft !== false || release.prerelease !== false) throw new Error('Invalid release');
    const available = isNewer(version, this.current);
    const asset = available && this.windowsInstaller ? selectInstaller(release, version) : null;
    this.offer = available ? { version, asset } : null;
    return { current: this.current, version, available, canInstall: Boolean(asset) };
  }

  cancel() {
    this.controller?.abort();
  }

  async apply(version, { progress, prepare, quit }) {
    if (!this.offer || version !== this.offer.version || this.applying) return { error: true };
    this.applying = true;
    const { asset } = this.offer;
    this.offer = null;
    let directory;
    let launched = false;
    let prepared = false;
    const controller = new AbortController();
    try {
      if (!asset) {
        await this.shell.openExternal(RELEASE_PAGE + '/latest');
        return { opened: true };
      }
      this.controller = controller;
      directory = await fs.promises.mkdtemp(path.join(this.tempDir, 'veybot-update-'));
      const file = path.join(directory, `Veybot-Setup-${version}.exe`);
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10 * 60 * 1000)]);
      await downloadInstaller(this.request, asset, file, signal, progress);
      signal.throwIfAborted();
      this.controller = null;
      progress('installing');
      await prepare();
      prepared = true;
      const error = await this.shell.openPath(file);
      if (error) throw new Error('Installer failed to open');
      launched = true;
      quit();
      return { launched };
    } catch {
      return controller.signal.aborted ? { cancelled: true } : { error: true, prepared };
    } finally {
      this.controller = null;
      this.applying = false;
      if (directory && !launched) await fs.promises.rm(directory, { recursive: true, force: true }).catch(() => {});
    }
  }
}

module.exports = { UpdateService };
