# CineStream — Full Project Bundle

This bundle contains everything: the Next.js web app, the Android APK, and the Capacitor source.

## What's inside this zip

```
cinestream/
├── src/                              # Next.js 16 web app
│   ├── app/
│   │   ├── api/                       # 16 API routes (home, play, dash-manifest, ...)
│   │   ├── page.tsx                   # Branded splash + SPA entry
│   │   ├── layout.tsx                 # New logo + favicon metadata
│   │   └── globals.css                # Splash screen styles + CC + theme
│   ├── components/cinestream/         # VideoPlayer, Sidebar, Navbar, ... (uses /logo.png)
│   ├── lib/                           # moviebox.ts (DASH unlock), db.ts (Prisma 7)
│   └── stores/                        # Zustand stores
├── public/
│   ├── logo.png                       # ← NEW brand logo (the film-strip "C")
│   ├── favicon-{16,32,48}.png        # ← NEW favicons (replaces old SVG)
│   ├── apple-touch-icon.png          # ← NEW iOS icon
│   └── icon-{192,512}.png            # ← NEW PWA icons
├── android/                          # ← NEW: full Capacitor Android project
│   ├── app/
│   │   ├── src/main/
│   │   │   ├── res/mipmap-*/         # Brand launcher icon at all densities
│   │   │   ├── res/drawable*/        # Splash screen at all densities
│   │   │   ├── assets/public/        # Synced web assets (logo, icons, ...)
│   │   │   └── AndroidManifest.xml
│   │   └── build.gradle
│   ├── capacitor.settings.gradle
│   ├── gradlew
│   └── README.md                     # Android build + install instructions
├── capacitor.config.ts              # WebView → https://preview-chat-a4e666dc-cc60-49de-833d-2bbb962dadde.space-z.ai
├── scripts/
│   ├── generate-icons.py             # Rebuild icons + splash from public/logo.png
│   ├── build-android-apk.sh          # One-command APK rebuild
│   ├── start-dev.sh                  # Daemon dev server start
│   └── test-dash-pipeline.ts         # End-to-end DASH unlock verification
├── prisma/schema.prisma              # User, Post, Party (SQLite)
├── prisma.config.ts                  # Prisma 7 datasource URL config
├── db/custom.db                      # SQLite DB (existing watch-party data)
├── package.json                      # All latest deps (Next 16.4.3, Prisma 7.10, ...)
├── worklog.md                        # Full development history (15 tasks)
└── README.md                         # (parent) Quick-start + DASH unlock docs

cinestream-android.apk                # ← The built debug APK (12 MB) — install on your phone
README.md                             # ← This file
cinestream-running.png                # ← Screenshot of the running web app (new branding)
cinestream-app-branded.png            # ← Screenshot after the splash fades
dash-1080p-hd-test.png               # ← Screenshot of the 1080P HD quality popover
```

## Three things to do with this bundle

### 1. Install the APK on your phone
- Copy `cinestream-android.apk` to your Android phone
- Open the file (enable "Install from unknown sources" first)
- The splash screen shows the CineStream logo → app loads

### 2. Run the web app locally
```bash
cd cinestream
bun install
bun x prisma generate && bun x prisma db push
bun run dev   # http://localhost:3000
```

### 3. Rebuild the APK after customizing
```bash
# After editing the web app, the logo, or capacitor.config.ts:
bash scripts/build-android-apk.sh
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

## What the new branding looks like

- **Sidebar (desktop)**: 36×36 px branded logo next to the "CineStream" wordmark
- **Navbar (mobile + drawer)**: 28×28 px branded logo
- **Browser tab**: 32×32 px branded favicon (PNG, not the old SVG)
- **Home-screen icon (PWA)**: 192×192 and 512×512 branded PNG
- **iOS home-screen**: 180×180 apple-touch-icon
- **Android launcher**: Adaptive icon with the CineStream "film-strip C" foreground on a #0F0F17 background
- **Android splash**: 1080×1920 (portrait) and 1920×1080 (landscape) with the logo centered on the brand background
- **Web app splash**: A 1500ms React splash that shows the logo with a gentle pulse + shimmer animation while the page hydrates

All old "Z-style" branding (the orange SVG favicon with a play button) is gone — every place that previously showed a generic icon now shows the real CineStream logo.

## Capacitor config highlights

```ts
// capacitor.config.ts
const config: CapacitorConfig = {
  appId: 'com.cinestream.app',
  appName: 'CineStream',
  webDir: 'public',
  server: {
    url: 'https://preview-chat-a4e666dc-cc60-49de-833d-2bbb962dadde.space-z.ai',  // ← WebView loads from here
    cleartext: false,                          // ← HTTPS only
  },
  android: { backgroundColor: '#0f0f17' },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      backgroundColor: '#0f0f17',
    },
  },
};
```

To point the APK at a different server (e.g. your own deployment), edit `capacitor.config.ts` → run `bun x cap sync android` → rebuild.

## APK metadata

```
Package:    com.cinestream.app
App name:   CineStream
Version:    1.0 (code 1)
Min Android: 7.0 (SDK 24)
Target:      Android 16 (SDK 36)
Size:        12 MB
Signature:   Android debug key (Capacitor default)
```

## Tech stack

- **Web**: Next.js 16.4.3, React 19.3.1, Prisma 7.10.1 (better-sqlite3 adapter), Tailwind 4.3.3, shadcn/ui, shaka-player 5.3.2, z-ai-web-dev-sdk
- **Android**: Capacitor 8.5.3, Android Gradle Plugin 8.x, compileSdk 36, AndroidX WebView

See `worklog.md` for the full development history (15 tasks, including the MovieBox API reverse-engineering and DASH unlock).
