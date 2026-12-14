"""Verify a signed GritOS IPA before TestFlight upload. Uses only Python 3."""
import argparse
import plistlib
import re
import struct
import zipfile


def require(condition, message):
    if not condition:
        raise SystemExit(message)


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


def verify(path, expected):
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa")
    parser.add_argument("--build")
    args = parser.parse_args()
    verify(args.ipa, args.build)
