'use strict';

const { packager } = require('@electron/packager');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const cache = path.join(root, '.cache');
const dist = process.env.OMNICAST_OUTPUT_DIRECTORY
  ? path.resolve(process.env.OMNICAST_OUTPUT_DIRECTORY) : path.join(root, 'dist');
const manifest = require('../package.json');
const version = manifest.devDependencies.electron;
const engine = '5.1';const platforms = {
  darwin: {
    electron: '151d249b646eb8b99f1bea40aff217b10d8e21246ad8c07bb3a5982e2722660f',
    archive: 'scrcpy-macos-x86_64-v5.1.tar.gz',
    sha: '54a6b3184c72d6fb1a0dda7cb1f38cc6c83ea76f1d8d5ff221fe1a6870a2af93',
    title: 'macOS-Intel', extension: 'zip',
  },
  'darwin-arm64': {
    platform: 'darwin', arch: 'arm64',
    electron: '25ae0ce40ee462433c1029b8fcc485949fc8a89394b62b70887d7793898edc89',
    archive: 'scrcpy-macos-aarch64-v5.1.tar.gz',
    sha: '7b7a3323ab4936bcfee60b4312c58406a8367339f528f5d3a0b871798a8eaa26',
    title: 'macOS-Apple-Silicon', extension: 'zip',
  },
  win32: {
    electron: '49dd2d3875944f08de03d34595cd30093c588b9edcabb41a0ac481028a3a5a8a',
    archive: 'scrcpy-win64-v5.1.zip',
    sha: 'c605b06a5875f54dcceecc499dcee0eca0e3102ecfacf738660c12dbcbdc78d4',
    title: 'Windows-x64', extension: 'zip',
  },
  'win32-arm64': {
    platform: 'win32', arch: 'arm64',
    electron: '86a22b905a56566a221dfc225750317e50be326b33d8bf29292bc883b78661e3',
    archive: 'scrcpy-winarm64-v5.1.zip',
    sha: 'd8ef91552640f896fd79a8d09e0ed7b8dac7fc43263e26e4203b680c7a287ddc',
    title: 'Windows-ARM64', extension: 'zip',
  },
  linux: {
    electron: '0a63ce0e2b6a69d6ced7194949934b8414a6dadeca82910f88dc8720a1433269',
    archive: 'scrcpy-linux-x86_64-v5.1.tar.gz',
    sha: '2baf9aa7ce484f23fea9acde48dc9d339a271c04ba36df301a6741ffa96e769e',
    title: 'Linux-x64', extension: 'tar.gz',
  },
};

// The bundled helpers of the download manager.
//
// yt-dlp (Unlicense) discovers the formats of a video. The standalone build
// is used: it does not need Python on the user's machine. The checksums come
// from the signed SHA2-256SUMS of the upstream release.
//
// FFmpeg and ffprobe (LGPL or GPL, depending on the build) merge a video and
// its audio track into a single file, and check the result. The app falls
// back to the system binaries when they are not bundled.
//
// The checksums of the FFmpeg binaries were computed from the assets of the
// release they name; those assets do not publish a checksum file of their own.
const helperBuilds = {
  'darwin-x64': {
    ffmpeg: {
      asset: 'ffmpeg-darwin-x64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffmpeg-darwin-x64',
      sha: '4a4a968b98859588e98500ae25973d80a5ca5eed0724222b9f76360dcb72a001',
    },
    ffprobe: {
      asset: 'ffprobe-darwin-x64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffprobe-darwin-x64',
      sha: 'ce5414269f0efa1e88b5e23b57f801d5b9a40be554716544936e0332b4601a62',
    },
    ytDlp: {
      asset: 'yt-dlp_macos.zip',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp_macos.zip',
      sha: 'c3cbf6c48e3bfcee55a645b4d801b3840641ba49e1223afc2c2db42e7d91f58a',
      binary: 'yt-dlp_macos',
    },
  },
  'darwin-arm64': {
    ffmpeg: {
      asset: 'ffmpeg-darwin-arm64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffmpeg-darwin-arm64',
      sha: '9f865039102a1139c7057d7f21ddaacd106d602fa3af1f99b70f43d520439b8c',
    },
    ffprobe: {
      asset: 'ffprobe-darwin-arm64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffprobe-darwin-arm64',
      sha: '05a26b32c32115785d48b01601e104712bbc6c2b1d363b9cf44c42232684e25e',
    },
    ytDlp: {
      asset: 'yt-dlp_macos.zip',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp_macos.zip',
      sha: 'c3cbf6c48e3bfcee55a645b4d801b3840641ba49e1223afc2c2db42e7d91f58a',
      binary: 'yt-dlp_macos',
    },
  },
  'linux-x64': {
    ffmpeg: {
      asset: 'ffmpeg-linux-x64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffmpeg-linux-x64',
      sha: 'd7791526ff9447dbdf88b78c43a2b98975862c8b18980b56b0f11e5bf1eafc08',
    },
    ffprobe: {
      asset: 'ffprobe-linux-x64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffprobe-linux-x64',
      sha: '33e4d1be0482dce5355a04c62ccbda3d3f9f91fe4aa40cdb3585493278d91a1d',
    },
    ytDlp: {
      asset: 'yt-dlp_linux.zip',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp_linux.zip',
      sha: 'a8ecb0d968723bfadfe7df1f68153ac9e95f61beec5382b0f5059081b66969f3',
      binary: 'yt-dlp_linux',
    },
  },
  'win32-x64': {
    ffmpeg: {
      asset: 'ffmpeg-win32-x64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffmpeg-win32-x64',
      sha: '4b3a7a7c41a4064a8738536da6a304371c1fdc567c599ccb768bebd49ccdb9fb',
    },
    ffprobe: {
      asset: 'ffprobe-win32-x64',
      url: 'https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/download/b6.1.2-rc.1/ffprobe-win32-x64',
      sha: 'c75d3ea9d6ab334ee2e90f15232af80aeac24d8a3185cd6ba19680acb8f43732',
    },
    ytDlp: {
      asset: 'yt-dlp_win.zip',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp_win.zip',
      sha: 'f5b1b60670e58b85079603c2c86e4a55ca71f50247061322ed7eec193dd65ea5',
      binary: 'yt-dlp.exe',
    },
  },
};

function execute(bin, args, options = {}) {
  const result = spawnSync(bin, args, { stdio: 'inherit', ...options });
  if (result.error || result.status !== 0) throw result.error || new Error(bin + ' failed with ' + result.status);
}

// The icon of the bundle is given OmniCast's name.
//
// The packager copies our mark over the file that the Electron template
// already names "electron.icns", and leaves the name alone. The picture is
// then correct but the bundle still says the icon belongs to Electron, which
// is what a person sees when they look at the bundle in the Finder.
//
// The file is renamed and the bundle is told the new name, so that the
// bundle says what it is.
function nameTheIcon(app) {
  const contents = path.join(app, 'Contents');
  const resources = path.join(contents, 'Resources');
  const plist = path.join(contents, 'Info.plist');
  if (!fs.existsSync(plist)) return;

  let text = '';
  try { text = fs.readFileSync(plist, 'utf8'); } catch { return; }
  const match = /<key>CFBundleIconFile<\/key>\s*<string>([^<]+)<\/string>/.exec(text);
  if (!match) return;
  const current = match[1];
  if (current === 'omnicast.icns') return;

  const from = path.join(resources, current);
  const to = path.join(resources, 'omnicast.icns');
  try {
    if (fs.existsSync(from) && !fs.existsSync(to)) fs.renameSync(from, to);
  } catch { /* The picture stays under the old name, which still works. */ }
  if (!fs.existsSync(to)) return;

  try {
    fs.writeFileSync(plist, text.replace(match[0],
      '<key>CFBundleIconFile</key>\n    <string>omnicast.icns</string>'));
  } catch { /* The bundle keeps the old name, which still works. */ }
}

function extractZip(archive, destination) {
  if (process.platform === 'win32') {
    execute(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', destination]);
  } else {
    execute('unzip', ['-qo', archive, '-d', destination]);
  }
}

async function download(asset, url, sha) {
  const target = path.join(cache, asset);
  async function valid() {
    if (!fs.existsSync(target)) return false;
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(target)) hash.update(chunk);
    return hash.digest('hex') === sha;
  }
  if (!await valid()) {
    execute('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '3', '--output', target, url]);
    if (!await valid()) throw new Error('Checksum mismatch for ' + asset);
  }
  return target;
}

function stageMirror(tools, platform, arch) {
  const base = platform === 'win32' ? 'scrcpy.exe' : 'scrcpy';
  const original = path.join(tools, base);
  // Where the engine that was built from source is kept.
  //
  // On macOS the client lives inside a bundle of its own, because the
  // computer groups the mirror windows by the bundle they run out of, and a
  // bare program has no bundle identifier. So the path of the built engine
  // is not the same on macOS as it is on the other systems, and both are
  // looked for. The engine that is not ours — the stock one that was
  // downloaded from upstream — must never be shipped in its place, so a
  // build that cannot be found is an error rather than a quiet fallback.
  const engineFolder = path.join(cache, 'engines', platform + '-' + arch, 'tools');
  const cached = [
    path.join(engineFolder, 'omnicast-mirror' + (platform === 'win32' ? '.exe' : '')),
    path.join(engineFolder, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror'),
  ].find((file) => fs.existsSync(file));
  const build = process.env['OMNICAST_MIRROR_BINARY_' + platform.toUpperCase() + '_' + arch.toUpperCase()]
    || (arch === 'x64' && process.env['OMNICAST_MIRROR_BINARY_' + platform.toUpperCase()])
    || (platform === process.platform && arch === process.arch && process.env.OMNICAST_MIRROR_BINARY)
    || cached;
  if (!build) {
    throw new Error(
      'The OmniCast engine for ' + platform + '-' + arch + ' was not found in ' + engineFolder + '. '
      + 'Run scripts/build-mirror-engine.sh first, so that the shipped client is ours and not the stock one.');
  }
  if (platform === 'darwin') execute('lipo', [build, '-verify_arch', arch === 'arm64' ? 'arm64' : 'x86_64']);
  fs.copyFileSync(build, original);
  fs.copyFileSync(path.join(root, 'engine', 'android', 'omnicast-server'), path.join(tools, 'scrcpy-server'));
  if (platform === 'win32') {
    // The patched FFmpeg build supplies the networking protocols used by streaming.
    const libraries = fs.readdirSync(path.dirname(build)).filter(name => /\.dll$/i.test(name));
    if (!libraries.some(name => /^avformat-/i.test(name))) throw new Error('Place the matching FFmpeg DLLs beside the Windows engine.');
    for (const name of libraries) fs.copyFileSync(path.join(path.dirname(build), name), path.join(tools, name));
  }
  fs.copyFileSync(path.join(root, 'docs', 'SCRCPY.md'), path.join(tools, 'OmniCast-Mirror-credits.md'));
  fs.copyFileSync(path.join(root, 'src', 'ui', 'omnicast.png'), path.join(tools, 'scrcpy.png'));
  if (platform !== 'darwin') {
    const renamed = path.join(tools, 'omnicast-mirror' + (platform === 'win32' ? '.exe' : ''));
    fs.renameSync(original, renamed);
    verifyEngine(renamed);
    return;
  }

  const mirror = path.join(tools, 'OmniCast Mirror.app');
  const contents = path.join(mirror, 'Contents');
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(contents, 'Resources'));
  fs.renameSync(original, path.join(contents, 'MacOS', 'omnicast-mirror'));
  fs.copyFileSync(path.join(root, 'assets', 'omnicast.icns'), path.join(contents, 'Resources', 'omnicast.icns'));
  fs.writeFileSync(path.join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.omnicast.mirror</string>
  <key>CFBundleName</key><string>OmniCast Mirror</string>
  <key>CFBundleDisplayName</key><string>OmniCast Mirror</string>
  <key>CFBundleExecutable</key><string>omnicast-mirror</string>
  <key>CFBundleIconFile</key><string>omnicast.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${manifest.version}</string>
  <key>CFBundleVersion</key><string>${manifest.version}</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>\n`);
  if (process.platform === 'darwin') execute('codesign', ['--force', '--sign', '-', mirror]);
  verifyEngine(path.join(contents, 'MacOS', 'omnicast-mirror'));
}

// The engine that is shipped has to be ours.
//
// The stock client from upstream answers a question that only our client
// answers — the list of what it can do — so asking it is how a stock client
// is caught before it is shipped. A stock client has none of the features
// the app uses, and the app would fall over on the first one it reached:
// the live stream, the gesture groups, the relay.
//
// This is a hard error and not a warning. A build that quietly ships the
// stock client looks like it works, and the failure shows up later, on the
// user's phone, as a mirror that will not open.
function verifyEngine(binary) {
  const result = spawnSync(binary, ['--omnicast-capabilities'], { encoding: 'utf8', timeout: 30000 });
  const output = String(result.stdout || '') + String(result.stderr || '');
  // The answer of our client is a list of the features it has. The stock one
  // refuses the question, so it says nothing at all.
  const answered = result.status === 0 && /(^|\n)group-gestures-v1(\r?\n|$)/.test(output);
  if (!answered) {
    throw new Error(
      'The engine that would be shipped is not the OmniCast client. It does not answer '
      + '"--omnicast-capabilities", so it is the stock one from upstream. Build the engine '
      + 'first with scripts/build-mirror-engine.sh.');
  }
}

// The download manager needs three helpers on the user's machine: ffmpeg and
// ffprobe to merge a video with its audio track, and yt-dlp to find the
// formats of a link. They are staged next to the mirror, so the app finds
// them through the resources directory and never through the PATH.
async function stageHelpers(tools, platform, arch) {
  const key = platform + '-' + arch;
  const build = helperBuilds[key === 'win32-arm64' ? 'win32-x64' : key];
  if (!build) throw new Error('No bundled helpers are known for ' + key + '.');
  const suffix = platform === 'win32' ? '.exe' : '';
  for (const name of ['ffmpeg', 'ffprobe']) {
    const helper = build[name];
    const cached = await download(helper.asset, helper.url, helper.sha);
    const target = path.join(tools, name + suffix);
    fs.copyFileSync(cached, target);
    if (platform !== 'win32') fs.chmodSync(target, 0o755);
  }
  // The standalone yt-dlp is a zip that holds the program and the folder of
  // libraries it needs. The folder has to stay next to the program.
  const zip = await download(build.ytDlp.asset, build.ytDlp.url, build.ytDlp.sha);
  const unpack = fs.mkdtempSync(path.join(cache, 'yt-dlp-'));
  try {
    extractZip(zip, unpack);
    const source = path.join(unpack, build.ytDlp.binary);
    if (!fs.existsSync(source)) throw new Error('The yt-dlp archive does not hold ' + build.ytDlp.binary + '.');
    const target = path.join(tools, 'yt-dlp' + suffix);
    fs.copyFileSync(source, target);
    if (platform !== 'win32') fs.chmodSync(target, 0o755);
    const internal = path.join(unpack, '_internal');
    if (fs.existsSync(internal)) {
      fs.cpSync(internal, path.join(tools, '_internal'), { recursive: true });
    }
  } finally {
    fs.rmSync(unpack, { recursive: true, force: true });
  }
}

async function packagePlatform(target) {
  const config = platforms[target];
  if (!config) throw new Error('Choose ' + Object.keys(platforms).join(', ') + '.');
  const { platform = target, arch = 'x64' } = config;
  const electronArchive = 'electron-v' + version + '-' + platform + '-' + arch + '.zip';
  await download(electronArchive, 'https://github.com/electron/electron/releases/download/v' + version + '/' + electronArchive, config.electron);
  const engineArchive = await download(config.archive, 'https://github.com/Genymobile/scrcpy/releases/download/v' + engine + '/' + config.archive, config.sha);
  const unpack = fs.mkdtempSync(path.join(cache, platform + '-'));
  try {
    if (platform === 'win32') extractZip(engineArchive, unpack);
    else execute('tar', ['-xf', engineArchive, '-C', unpack]);
    const tools = path.join(unpack, 'tools');
    const engineFolder = fs.readdirSync(unpack).find((name) => name.startsWith('scrcpy-'));
    fs.renameSync(path.join(unpack, engineFolder), tools);
    stageMirror(tools, platform, arch);
    await stageHelpers(tools, platform, arch);
    if (platform === 'win32') {
      execute('go', ['build', '-trimpath', '-o', path.join(tools, 'mirror-host.exe'), path.join(root, 'scripts', 'mirror-host-windows.go')], {
        env: { ...process.env, GOOS: 'windows', GOARCH: arch === 'arm64' ? 'arm64' : 'amd64', CGO_ENABLED: '0' },
      });
    }
    const source = path.join(unpack, 'source');
    fs.mkdirSync(source);
    fs.cpSync(path.join(root, 'src'), path.join(source, 'src'), { recursive: true });
    for (const dependency of Object.keys(manifest.dependencies)) {
      fs.cpSync(path.join(root, 'node_modules', dependency), path.join(source, 'node_modules', dependency), { recursive: true });
    }
    fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({
      name: manifest.name, productName: manifest.productName, version: manifest.version,
      description: manifest.description, main: manifest.main, dependencies: manifest.dependencies,
    }));
    const [bundle] = await packager({
      dir: source, name: 'OmniCast', platform, arch, electronVersion: version,
      electronZipDir: cache,
      // The extra resources are a list of the things that go into the
      // resources folder of the bundle. The packager keeps the name of each
      // one, so the folder of the tools keeps the name "tools".
      extraResource: [
        tools,
        // The list of the phone models comes with the app, so that a phone
        // is named correctly when there is no network.
        path.join(root, 'assets', 'google-play-devices.csv.gz'),
        // The table of the phone models comes with the app as well. The app
        // reads the table rather than the list, because a table is read in a
        // third of the time a list is read in.
        path.join(root, 'assets', 'google-play-devices.index.json.gz'),
        // The table of the pictures of the phones comes with the app too, so
        // that a phone is shown with a picture of itself even when there is
        // no network.
        path.join(root, 'assets', 'phone-photos.json.gz'),
      ],
      out: dist, overwrite: true,
      asar: { unpack: '{catalog-worker,model-database,catalog-resource,catalog-export}.cjs' }, prune: false,
      icon: platform === 'linux' ? undefined : path.join(root, 'assets', 'omnicast.' + (platform === 'darwin' ? 'icns' : 'ico')),
      extendInfo: {
        NSCameraUsageDescription: 'OmniCast uses your selected video input for video capture or scanning Android debugging QR codes.',
        // The words the operating system shows for the app, and the words a
        // search engine reads from the bundle. They are the same as the ones
        // on the page, so the app and the site say one thing.
        CFBundleDisplayName: manifest.productName,
        CFBundleName: manifest.productName,
        NSHumanReadableCopyright: 'OmniCast Studio — mirror and control Android devices on your desktop.',
        NSApplicationCategoryType: 'public.app-category.developer-tools',
        // The Spotlight description of the app.
        SpotlightDescription: manifest.description,
      },
      appBundleId: 'com.omnicast.desktop', tmpdir: unpack,
    });
    const archive = path.join(dist, 'OmniCast-' + config.title + '.' + config.extension);
    if (platform === 'darwin') {
      const app = path.join(bundle, 'OmniCast.app');
      nameTheIcon(app);
      execute('codesign', ['--force', '--deep', '--sign', '-', app]);
      execute('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, archive]);
    } else if (platform === 'linux') {
      execute('tar', ['-czf', archive, '-C', path.dirname(bundle), path.basename(bundle)]);
    } else {
      if (fs.existsSync(archive)) fs.unlinkSync(archive);
      if (process.platform === 'win32') execute(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', archive, '-C', path.dirname(bundle), path.basename(bundle)]);
      else execute('zip', ['-qr', archive, path.basename(bundle)], { cwd: path.dirname(bundle) });
    }
    console.log(archive);
  } finally {
    fs.rmSync(unpack, { recursive: true });
  }
}

async function main() {
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(dist, { recursive: true });
  for (const platform of (process.argv.length > 2 ? process.argv.slice(2) : Object.keys(platforms))) {
    await packagePlatform(platform);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
