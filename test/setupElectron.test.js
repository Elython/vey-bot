const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {ensureElectron, downloadEnvironment, binaryName} = require('../scripts/setupElectron');
const log = {log(){},warn(){}};
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'veybot-setup-test-'));
  try {
    const directory = path.join(root, 'node_modules/electron');
    fs.mkdirSync(directory, {recursive:true});
    fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({name:'electron',version:'44.10.2'}));
    fs.writeFileSync(path.join(directory, 'checksums.json'), '{}');
    const finish = () => {
      const file=path.join(directory,'dist',binaryName());
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,'fixture');fs.chmodSync(file,0o755);
      fs.writeFileSync(path.join(directory,'dist/version'),'44.10.2');
      fs.writeFileSync(path.join(directory,'path.txt'),binaryName());
    };
    const attempts=[];
    await ensureElectron({root,log,timeoutMs:12,run:async(_dir,env,timeout)=>{
      attempts.push(env.ELECTRON_MIRROR);assert.equal(timeout,12);
      if(attempts.length===1)return false;finish();return true;
    }});
    assert.deepStrictEqual(attempts,[
      'https://github.com/electron/electron/releases/download/',
      'https://npmmirror.com/mirrors/electron/',
    ]);
    await ensureElectron({root,log,run:()=>{throw Error('Must not download an installed runtime');}});
    fs.writeFileSync(path.join(directory,'dist/version'),'wrong-version');
    let calls=0;
    await assert.rejects(ensureElectron({root,log,run:async()=>{calls++;throw Error('Timeout');}}),/npm run setup again/);
    assert.equal(calls,2,'Both download attempts are bounded and failures surface clearly');
    calls=0;
    await assert.rejects(ensureElectron({root,log,run:async()=>{calls++;return true;}}),/could not be downloaded/);
    assert.equal(calls,2,'A zero exit without the right binary is not success');
    const env=downloadEnvironment({
      ELECTRON_USE_REMOTE_CHECKSUMS:'1',npm_config_electron_use_remote_checksums:'1',
      ELECTRON_CUSTOM_VERSION:'old',npm_config_electron_customdir:'bad',
      ELECTRON_OVERRIDE_DIST_PATH:'elsewhere',HTTPS_PROXY:'proxy-fixture',
    },'mirror');
    assert(!env.ELECTRON_USE_REMOTE_CHECKSUMS);assert(!env.npm_config_electron_use_remote_checksums);
    assert(!env.ELECTRON_CUSTOM_VERSION);assert(!env.npm_config_electron_customdir);
    assert(!env.ELECTRON_OVERRIDE_DIST_PATH);assert.equal(env.HTTPS_PROXY,'proxy-fixture');
    await assert.rejects(ensureElectron({root:path.join(root,'absent'),log}),/Run npm ci/);
    const pkg=require('../package.json');
    assert(pkg.scripts.prestart.includes('setupElectron.js'));
    assert.equal(pkg.scripts.setup,'node scripts/setupElectron.js');
    console.log('Electron setup tests passed: fallback, offline reuse, version checks, timeouts, checksum settings and clear failures.');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
