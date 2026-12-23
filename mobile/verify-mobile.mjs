// Cross-platform sanity checks for the PARAHUB native wrappers.
// Run: node mobile/verify-mobile.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
let passed = 0;
let failed = 0;
const check = (name, ok, extra = '') => {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
};
const text = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Android native wrapper
const java = text('android/app/src/main/java/ru/parahub/app/MainActivity.java');
const manifest = text('android/app/src/main/AndroidManifest.xml');
const gradle = text('android/app/build.gradle');
check('Android: live production URL is the only start URL', java.includes('https://parahub.ru/app?from=android_app') && !java.includes('file:///android_asset'));
check('Android: JavaScript, DOM storage and media playback enabled', java.includes('setJavaScriptEnabled(true)') && java.includes('setDomStorageEnabled(true)') && java.includes('setMediaPlaybackRequiresUserGesture(false)'));
check('Android: camera and microphone native permissions requested', java.includes('onPermissionRequest(PermissionRequest request)') && manifest.includes('android.permission.CAMERA') && manifest.includes('android.permission.RECORD_AUDIO'));
check('Android: package ru.parahub.app, target SDK 35, min SDK 26', gradle.includes("applicationId 'ru.parahub.app'") && gradle.includes('targetSdk 35') && gradle.includes('minSdk 26'));
check('Android: offline screen and retry URL', java.includes('showOffline') && java.includes('Повторить'));
check('Android: back button navigates WebView history', java.includes('webView.canGoBack()') && java.includes('webView.goBack()'));
check('Android: cleartext traffic disabled', manifest.includes('android:usesCleartextTraffic="false"'));
check('Android: adaptive launcher icon', fs.existsSync(path.join(root, 'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml')) && fs.existsSync(path.join(root, 'android/app/src/main/res/drawable-xxxhdpi/ic_launcher_foreground.png')));

const apk = path.join(root, 'android/dist/parahub-1.0.0-debug.apk');
check('Android: debug APK built', fs.existsSync(apk) && fs.statSync(apk).size > 100_000, fs.existsSync(apk) ? `${fs.statSync(apk).size} bytes` : 'missing');
if (fs.existsSync(apk)) {
  const buf = fs.readFileSync(apk);
  check('Android: APK is a zip and contains classes.dex/resources', buf.subarray(0, 2).toString() === 'PK' && buf.includes(Buffer.from('classes.dex')) && buf.includes(Buffer.from('resources.arsc')));
}
const releaseApk = path.join(root, 'android/dist/parahub-1.0.0.apk');
const aab = path.join(root, 'android/dist/parahub-1.0.0.aab');
check('Android: signed release APK built', fs.existsSync(releaseApk) && fs.statSync(releaseApk).size > 100_000);
check('Android: signed Play AAB built', fs.existsSync(aab) && fs.statSync(aab).size > 100_000 && fs.readFileSync(aab).subarray(0, 2).toString() === 'PK');
const assetlinks = JSON.parse(fs.readFileSync(path.join(root, '../public/.well-known/assetlinks.json'), 'utf8'));
const fingerprints = assetlinks[0]?.target?.sha256_cert_fingerprints || [];
check('Android: App Links includes debug and upload fingerprints', assetlinks[0]?.target?.package_name === 'ru.parahub.app' && fingerprints.length === 2 && fingerprints.some((x) => x.startsWith('16:B1:A4')) && fingerprints.some((x) => x.startsWith('74:AB:87')));

// iOS native wrapper (Xcode project generated from official Capacitor template)
const ios = 'ios/App';
const config = JSON.parse(text(`${ios}/App/capacitor.config.json`));
check('iOS: live production URL with ios_app attribution', config.server?.url === 'https://parahub.ru/app?from=ios_app');
check('iOS: HTTPS only, no cleartext', config.server?.cleartext === false && text(`${ios}/App/Info.plist`).includes('NSAppTransportSecurity') === false);
check('iOS: bundle id ru.parahub.app and marketing version 1.0.0', text(`${ios}/App.xcodeproj/project.pbxproj`).includes('PRODUCT_BUNDLE_IDENTIFIER = ru.parahub.app;') && text(`${ios}/App.xcodeproj/project.pbxproj`).includes('MARKETING_VERSION = 1.0.0;'));
check('iOS: privacy descriptions for camera/microphone/photo library', ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription', 'NSPhotoLibraryUsageDescription'].every((key) => text(`${ios}/App/Info.plist`).includes(`<key>${key}</key>`)));
check('iOS: display name PARAHUB', text(`${ios}/App/Info.plist`).includes('<string>PARAHUB</string>'));
const icon = fs.readFileSync(path.join(root, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'));
check('iOS: AppIcon is 1024×1024 opaque RGB PNG', icon.length > 1000 && icon.readUInt32BE(16) === 1024 && icon.readUInt32BE(20) === 1024 && icon[25] === 2);
check('iOS: local Capacitor SPM runtime is vendored', fs.existsSync(path.join(root, 'ios/vendor/capacitor-ios/Package.swift')) && text(`${ios}/CapApp-SPM/Package.swift`).includes('../../vendor/capacitor-ios'));
check('iOS: Xcode project, scheme resources and launch storyboard present', fs.existsSync(path.join(root, ios, 'App.xcodeproj/project.pbxproj')) && fs.existsSync(path.join(root, ios, 'App/Base.lproj/LaunchScreen.storyboard')));

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
