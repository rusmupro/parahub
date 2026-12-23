# PARAHUB для iOS и Android

Нативные приложения-оболочки для телефонов. Обе открывают production-приложение
`https://parahub.ru/app` с разными first-touch метками:

- Android — `https://parahub.ru/app?from=android_app`
- iOS — `https://parahub.ru/app?from=ios_app`

## Как работает синхронизация

Приложения **не содержат копию сайта**. Каждый запуск загружает свежую версию с
`parahub.ru`; service worker/PWA обновляет ассеты, а Android при возврате в
приложение дополнительно просит service worker проверить обновление.

Поэтому новые релизы сайта, тексты, анкеты, «Витрина», PHT, «Пульс», «Совпадём?»,
дизайн и исправления появляются в iOS/Android сразу после веб-деплоя — **без
пересборки и повторной публикации в сторах**.

Пересборка нужна только при изменении нативного кода, разрешений, иконки,
названия, bundle id или при добавлении нативных push-уведомлений.

## Структура

```
mobile/
  android/   Android Studio / Gradle проект (Java, WebView)
  ios/App/   Xcode-проект SwiftUI + Capacitor WKWebView
  ios/vendor/capacitor-ios/  локальный Capacitor iOS runtime, без npm/Pods
  README.md
```

## Android

- Package: `ru.parahub.app`
- Название: `PARAHUB`
- Версия: `1.0.0` (`versionCode 1`)
- minSdk 26 (Android 8.0), target/compileSdk 35 (Android 15)
- Язык: Java, системный `WebView` без AndroidX-зависимостей.
- Разрешения: INTERNET, ACCESS_NETWORK_STATE, CAMERA, RECORD_AUDIO,
  MODIFY_AUDIO_SETTINGS. Камера и микрофон запрашиваются в момент записи
  видео-визитки через `WebChromeClient.onPermissionRequest`.
- Открывает внешние `t.me`, `mailto`, `tel` и сайты в браузере/приложении;
  `parahub.ru` и OAuth-хосты Яндекса/VK остаются во WebView.
- Кнопка «Назад» листает историю WebView. При отсутствии сети показывается
  фирменный экран «Нет связи с PARAHUB» с кнопкой «Повторить».
- Тёмная тема не навязывается: фон, статус-бар и навигация — бумажный `#f3eee3`.
- Иконки: legacy + adaptive (Android 8+). Splash использует иконку приложения.

### Готовый debug APK

`mobile/android/dist/parahub-1.0.0-debug.apk` — подписан стандартным debug-ключом,
подходит для установки на телефон для проверки. **Это не загрузка в Google Play.**
Для стора нужен ваш upload-ключ и release AAB.

```powershell
adb install -r mobile/android/dist/parahub-1.0.0-debug.apk
```

### Уже собранные release-файлы

Официальная сборка Gradle (`assembleRelease bundleRelease`) прошла успешно:

- `mobile/android/dist/parahub-1.0.0.aab` — подписанный upload-ключом Android App
  Bundle для загрузки в Google Play Console (**это основной файл для стора**).
  SHA-256: `8375273084A0C8C9C3B72F89757B0392144F5CE7F29883FC1648AE703568A514`.
- `mobile/android/dist/parahub-1.0.0.apk` — тот же release, подписанный для прямой
  установки на телефон. SHA-256: `99024DB38C54D5122E06504F546FB9DFFCA6939EAB9F2427472373239A425023`.
- Публичные ссылки: `https://parahub.ru/download/parahub-android-1.0.0.apk` и
  `https://parahub.ru/download/parahub-android-1.0.0.aab`.
- Upload-ключ: `deliverables/mobile-signing/parahub-upload.jks` (вне публичного
  репозитория), alias `upload`, пароль в `upload-key-password.txt` рядом.
  Отпечаток сертификата SHA-256:
  `74:AB:87:A1:36:EC:4F:A4:20:2E:F9:74:22:66:BE:7D:6A:05:CF:3C:9C:67:D8:EC:C5:83:36:0E:7A:BF:5B:67`.
  **Сделайте резервную копию keystore и пароля.**

APK проверен `apksigner verify` (v2-подпись, signer `CN=PARAHUB`), AAB — штатной
подписью Gradle (`jarsigner -verify`; самоподписанный upload-сертификат — норма).

В Android Studio: откройте папку `mobile/android`, дайте Gradle синхронизацию,
выберите устройство/эмулятор и Run. Нужен JDK 17 и Android SDK 35.

Сборка из консоли (JDK 17 + Android SDK 35 в `ANDROID_HOME`):

```powershell
cd mobile/android
.\gradlew.bat assembleDebug
.\gradlew.bat bundleRelease
```

### Release для Google Play

Один раз создайте upload-ключ в надёжном месте вне репозитория:

```powershell
keytool -genkeypair -v -keystore "$HOME\parahub-upload.jks" -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

Задайте переменные окружения и соберите подписанный AAB:

```powershell
$env:PARAHUB_UPLOAD_STORE_FILE="$HOME\parahub-upload.jks"
$env:PARAHUB_UPLOAD_STORE_PASSWORD="ваш-пароль-хранилища"
$env:PARAHUB_UPLOAD_KEY_ALIAS="upload"
$env:PARAHUB_UPLOAD_KEY_PASSWORD="ваш-пароль-ключа"
cd mobile/android
.\gradlew.bat bundleRelease
```

Результат: `mobile/android/app/build/outputs/bundle/release/app-release.aab`.
Загрузите его в Google Play Console → Production → Create new release.
Не коммитьте `.jks` и пароли.

### App Links (открытие ссылок parahub.ru в приложении)

Manifest уже содержит `autoVerify` для `https://parahub.ru/app`. Чтобы ссылки
открывались в release-приложении, после получения upload-ключа опубликуйте на
сайте `https://parahub.ru/.well-known/assetlinks.json`:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "ru.parahub.app",
    "sha256_cert_fingerprints": ["SHA256_ОТПЕЧАТОК_UPLOAD_КЛЮЧА"]
  }
}]
```

Отпечаток:

```powershell
keytool -list -v -keystore "$HOME\parahub-upload.jks" -alias upload | Select-String SHA256
```

Для уже собранного debug APK отпечаток:

```
16:B1:A4:6B:FD:8B:C4:61:9C:96:95:8C:FD:E2:2A:64:11:56:FE:09:98:A7:45:76:BB:93:85:25:04:97:67:85
```

В `public/.well-known/assetlinks.json` опубликованы отпечатки debug-сборки и
upload-ключа `parahub-upload.jks`, поэтому App Links работают и на debug APK, и на
release-сборке. Если будете пересоздавать upload-ключ, замените его SHA-256 в
assetlinks.

## iOS

- Xcode-проект: `mobile/ios/App/App.xcodeproj`
- Bundle id: `ru.parahub.app`
- Display name: `PARAHUB`
- Deployment target: iOS 16.0
- SwiftUI-приложение с Capacitor `WKWebView`; Capacitor runtime 9.2.1 лежит
  локально в `mobile/ios/vendor/capacitor-ios`, поэтому **npm install и CocoaPods
  не нужны**.
- В `CapApp-SPM/Package.swift` локальная зависимость указывает на
  `../../vendor/capacitor-ios`.
- В `ios()` конфигурации: `contentInset: always`, `scrollEnabled: true`,
  `allowsLinkPreview: false`, `limitsNavigationsToAppBoundDomains: false`.
- В `Info.plist`: `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`,
  `NSPhotoLibraryUsageDescription`; портретная ориентация; без ATS-исключений
  (весь продакшн идёт по HTTPS).
- LaunchScreen и AppIcon 1024×1024 сгенерированы из бренд-кита PARAHUB.

### Сборка и App Store

Компиляция iOS возможна только на macOS с Xcode 16+ (Swift tools 6.0,
iOS 16+). На Windows создан и проверен весь проект, но IPA не собирался.

1. На Mac откройте `mobile/ios/App/App.xcodeproj`.
2. Xcode сам подтянет локальный Swift-пакет `CapApp-SPM` и `capacitor-ios`.
3. Выберите target **App** → Signing & Capabilities → Team (ваш Apple Developer)
   и убедитесь, что Bundle Identifier — `ru.parahub.app`.
4. Проверьте Version (`1.0.0`) и Build (`1`).
5. Product → Destination → Any iOS Device → Archive → Distribute App →
   App Store Connect. Либо загрузите архив через Transporter.
6. В App Store Connect создайте новое приложение с тем же bundle id, добавьте
   скриншоты, описание, политику конфиденциальности и пройдите App Privacy.

Если Apple ID ещё не даёт доступ к App Store Connect, сначала зарегистрируйте
App ID `ru.parahub.app` в Apple Developer и создайте приложение в App Store Connect.

**Важно для Apple review:** оболочка WebView может быть отклонена по guideline
4.2 (Minimum Functionality), если проверяющий увидит только переупакованный сайт.
Перед подачей желательно добавить нативные push-уведомления (APNs), Share Sheet и
офлайн-режим/нативные экраны — после получения Apple Developer Team и сертификатов.
Сейчас в iOS уже есть нативная камера/микрофон, навигация, splash/icon и
оригинальный WebView-запуск, но это остаётся wrapper-приложением.

## Проверка после деплоя

```powershell
# Android-манифест, подпись и содержимое APK
apksigner verify --verbose mobile/android/dist/parahub-1.0.0-debug.apk
aapt2 dump badging mobile/android/dist/parahub-1.0.0-debug.apk

# iOS: проект и пути
Test-Path mobile/ios/App/App.xcodeproj/project.pbxproj
Test-Path mobile/ios/vendor/capacitor-ios/Package.swift
```

Оба приложения помечают регистрацию источником `android_app` / `ios_app`, так
что в first-touch аналитике можно отличить установки из сторов от веба.
