const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const MIRRORS = [
  ['GitHub', 'https://github.com/electron/electron/releases/download/'],
  ['Electron documented mirror', 'https://npmmirror.com/mirrors/electron/'],
];
function binaryName(platform = process.platform) {
  if (platform === 'win32') return 'electron.exe';
  if (platform === 'darwin') return 'Electron.app/Contents/MacOS/Electron';
  return 'electron';
}
function installed(directory, version) {
  try {
    const binary = binaryName();
    if (fs.readFileSync(path.join(directory, 'dist/version'), 'utf8').trim().replace(/^v/, '') !== version
      || fs.readFileSync(path.join(directory, 'path.txt'), 'utf8').trim() !== binary) return false;
    fs.accessSync(path.join(directory, 'dist', binary), process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
    return true;
  } catch { return false; }
}
function downloadEnvironment(source, mirror) {
  const env = { ...source };
  // Use official version/architecture and bundled checksums, even if the shell
  // contains an old mirror, custom-version or remote-checksum override.
  for (const key of Object.keys(env)) {
    const normalized = key.toLowerCase().replace(/_/g, '');
    if (/^(npmconfig|npmpackageconfig)?electron(mirror|custom.*|nightly.*|useremotechecksums|overridedistpath|installplatform|installarch)$/.test(normalized)) delete env[key];
  }
  env.ELECTRON_MIRROR = mirror;
  env.ELECTRON_INSTALL_PLATFORM = process.platform;
  env.ELECTRON_INSTALL_ARCH = process.arch;
  env.npm_config_platform = process.platform;
  env.npm_config_arch = process.arch;
  return env;
}
function runInstaller(directory, env, timeoutMs) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(process.execPath, [path.join(directory, 'install.js')], {
        cwd: directory, env, stdio: 'inherit', windowsHide: true,
        timeout: timeoutMs, killSignal: 'SIGTERM',
      });
    } catch { resolve(false); return; }
    child.once('error', () => resolve(false));
    child.once('close', code => resolve(code === 0));
  });
}
async function ensureElectron({ root = path.join(__dirname, '..'), env = process.env,
  run = runInstaller, log = console, timeoutMs = 120000 } = {}) {
  let directory, version;
  try {
    directory = path.join(root, 'node_modules', 'electron');
    version = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8')).version;
    // Electron's installer receives these trusted, version-specific checksums.
    JSON.parse(fs.readFileSync(path.join(directory, 'checksums.json'), 'utf8'));
  } catch {
    throw new Error('Electron dependencies are missing or incomplete. Run npm ci, then npm run setup.');
  }
  // Do not require("electron"): that triggers its unbounded implicit download.
  if (installed(directory, version)) {
    log.log('Electron ' + version + ' is ready.');
    return;
  }
  for (const [label, mirror] of MIRRORS) {
    log.log('Installing Electron ' + version + ' from ' + label + ' (up to 2 minutes)...');
    let success = false;
    try { success = await run(directory, downloadEnvironment(env, mirror), timeoutMs); } catch { /* Try the fallback. */ }
    if (success && installed(directory, version)) {
      log.log('Electron ' + version + ' installed with official checksum verification.');
      return;
    }
    log.warn(label + ' did not complete the Electron installation.');
  }
  throw new Error('Electron could not be downloaded from GitHub or the fallback mirror. Check your internet connection, VPN or proxy, then run npm run setup again. Do not delete your project or account data.');
}
if (require.main === module) {
  ensureElectron().catch(error => { console.error('\nVeybot setup: ' + error.message); process.exitCode = 1; });
}
module.exports = { ensureElectron, installed, downloadEnvironment, binaryName };
