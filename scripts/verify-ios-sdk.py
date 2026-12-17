"""Verify a signed GritOS IPA before TestFlight upload. Uses only Python 3."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import struct
import zipfile


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def verify_privacy(ipa, base, info, env_path):
    """Inspect the signed payload. Never echo credentials or their surrounding data."""
    manifests = [p for p in ipa.namelist() if p.endswith('/PrivacyInfo.xcprivacy')]
    require(base + '/PrivacyInfo.xcprivacy' in manifests, 'Missing app privacy manifest')
    require(not info.get('NSUserTrackingUsageDescription'), 'Unexpected tracking permission')
    for name in manifests:
        manifest = plistlib.loads(ipa.read(name))
        require(not manifest.get('NSPrivacyTracking') and not manifest.get('NSPrivacyTrackingDomains'),
                'Review unexpected tracking declaration in ' + name)
    extra = json.loads(ipa.read(base + '/EXConstants.bundle/app.config'))['extra']
    require('exerciseDbApiKey' not in extra, 'Legacy exercise credential in app config')
    require(str(extra.get('revenueCatApiKeyIos', '')).startswith('appl_'), 'Wrong RevenueCat store')
    bundle = ipa.read(base + '/main.jsbundle')
    require(b'claude-proxy-v2' in bundle, 'Missing V2 coaching endpoint')
    if int(info['CFBundleVersion']) >= 93:
        markers = ('getSugarWods', 'syncSugarWodBenchmarks', 'api.sugarwod.com', 'SugarWOD verified WODs')
        require(not any(m.encode(enc) in bundle for m in markers for enc in ('ascii', 'utf-16le')),
                'Legacy benchmark export or API in signed bundle')

    if int(info['CFBundleVersion']) >= 95:
        names = set(ipa.namelist())
        require(not any('/assets/guides/' in n for n in names), 'Legacy guide images in archive')
        frames = Path(__file__).resolve().parent.parent / 'assets' / 'positions'
        pairs = list(frames.glob('*.jpg'))
        require(len(pairs) >= 206, 'Local frame references missing')
        for frame in pairs:
            archived = base + '/assets/assets/positions/' + frame.name
            require(archived in names and ipa.read(archived) == frame.read_bytes(),
                    'Missing or changed guide still: ' + frame.name)
        legacy = {hashlib.sha256(p.read_bytes()).digest() for p in (frames.parent/'guides').glob('*.jpg')}
        require(not any(hashlib.sha256(ipa.read(n)).digest() in legacy for n in names if n.lower().endswith(('.jpg','.jpeg'))),
                'A legacy photo was packaged under another name')
        print('PASS', len(pairs), 'GritOS exercise frames and no legacy photos')

    # Optional local reference values supplement pattern checks. Read only
    # simple dotenv assignments, never evaluate or import a shell file.
    values = {}
    if env_path:
        for line in Path(env_path).read_text(encoding='utf-8-sig').splitlines():
            key, sep, val = line.partition('=')
            if sep:
                values[key.strip()] = val.strip().strip("'\"")
    keys = ('Y', 'EXERCISEDB_API_KEY', 'EXPO_TOKEN', 'SERVICE_ROLE_KEY',
            'SUPABASE_SERVICE_ROLE_KEY', 'DB_PASSWORD', 'WOD_TOKEN', 'CLAUDE_TOKEN',
            'ANTHROPIC_API_KEY', 'CLAUDE_API_KEY', 'RC_WEBHOOK_SECRET')
    private = {v.encode() for key in keys for v in (values.get(key), os.environ.get(key))
               if v and len(v) >= 8}
    for config in (values, os.environ):
        for field in ('REVENUECAT_IOS_KEY', 'REVENUECAT_ANDROID_KEY'):
            token = config.get(field, '')
            if token.startswith(('sk_', 'test_')):
                private.add(token.encode())
    require(not env_path or private, 'No reference credentials found in supplied environment')
    marker = re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|sk-ant-[a-zA-Z0-9_-]{15,}|\b(?:test_|sk_)[a-zA-Z0-9]{24,}')
    for entry in ipa.infolist():
        if entry.is_dir():
            continue
        data = ipa.read(entry)
        require(not marker.search(data) and not any(secret in data for secret in private),
                'Private or test credential detected in signed archive')
    print('PASS', len(manifests), 'privacy manifests, V2, Apple SDK key and credential scan with',
          len(private), 'reference values')


def ios_sdks(binary):
    # Xcode may emit either a single arm64 image or a universal binary.
    magic, count = struct.unpack_from(">II", binary)
    offsets = [0]
    if magic in (0xCAFEBABE, 0xCAFEBABF):
        wide = magic == 0xCAFEBABF
        size = 32 if wide else 20
        offsets = [struct.unpack_from(">Q" if wide else ">I", binary, 16 + i * size)[0]
                   for i in range(count)]
    require(offsets, "No executable slices")
    for offset in offsets:
        require(struct.unpack_from("<I", binary, offset)[0] == 0xFEEDFACF, "Expected 64-bit Mach-O")
        commands = struct.unpack_from("<I", binary, offset + 16)[0]
        pos = offset + 32
        for _ in range(commands):
            command, size = struct.unpack_from("<II", binary, pos)
            if command == 0x32:  # LC_BUILD_VERSION
                platform, _, sdk = struct.unpack_from("<III", binary, pos + 8)
                require(platform == 2, "Expected an iOS device executable")
                yield (sdk >> 16, (sdk >> 8) & 255, sdk & 255)
                break
            pos += size
        else:
            raise SystemExit("Missing LC_BUILD_VERSION")


def verify(path, expected, privacy=False, env_path=None):
    with zipfile.ZipFile(path) as ipa:
        plists = [p for p in ipa.namelist() if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", p)]
        require(len(plists) == 1, "Expected one iOS application")
        info = plistlib.loads(ipa.read(plists[0]))
        require(info["CFBundleIdentifier"] == "com.gritos.app", "Unexpected bundle identifier")
        if expected:
            require(info["CFBundleVersion"] == expected, "Unexpected build number")
        print("Build", info["CFBundleVersion"], "SDK", info["DTSDKName"],
              "Xcode", info["DTXcode"], "Minimum iOS", info["MinimumOSVersion"])
        match = re.match(r"iphoneos(\d+)", info["DTSDKName"])
        require(match and int(match[1]) >= 27, "Expected an iOS 27 or newer SDK")
        require(int(info["DTXcode"]) >= 2700, "Expected Xcode 27 or newer")
        require(int(info["MinimumOSVersion"].split(".")[0]) >= 15, "Expected iOS 15+ target")
        require(info.get("UIApplicationSceneManifest"), "Missing UIKit scene manifest")
        require("location" in info.get("UIBackgroundModes", []), "Missing background location")
        require(info.get("NSLocationWhenInUseUsageDescription"), "Missing foreground location purpose")
        require(info.get("NSLocationAlwaysAndWhenInUseUsageDescription"), "Missing background location purpose")
        require(not info.get("NSMicrophoneUsageDescription"), "Unexpected microphone permission")
        binary = ipa.read(plists[0].rsplit("/", 1)[0] + "/" + info["CFBundleExecutable"])
        for sdk in ios_sdks(binary):
            print("Executable SDK", ".".join(map(str, sdk)))
            require(sdk[0] >= 27, "Executable built with an older iOS SDK")
        print("PASS iOS SDK, scene manifest, location and playback permissions")
        if privacy:
            verify_privacy(ipa, plists[0].rsplit('/', 1)[0], info, env_path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa")
    parser.add_argument("--build")
    parser.add_argument("--privacy", action="store_true", help="Check manifests, store, coach and credential markers")
    parser.add_argument("--env-file", help="Also scan for known private values in this local dotenv file")
    args = parser.parse_args()
    verify(args.ipa, args.build, args.privacy or bool(args.env_file), args.env_file)
