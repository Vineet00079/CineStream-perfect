"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/stores/app-store";
import { Sidebar } from "@/components/cinestream/Sidebar";
import { Navbar } from "@/components/cinestream/Navbar";
import { Footer } from "@/components/cinestream/Footer";
import { HomePage } from "@/components/cinestream/HomePage";
import { BrowsePage } from "@/components/cinestream/BrowsePage";
import { SearchPage } from "@/components/cinestream/SearchPage";
import { DetailPage } from "@/components/cinestream/DetailPage";
import { WatchPartyFab } from "@/components/cinestream/WatchPartyFab";
import { PartySyncBridge } from "@/components/cinestream/PartySyncBridge";

export default function Home() {
  const view = useApp((s) => s.view);
  const hydrate = useApp((s) => s.hydrate);
  // Branded splash screen — visible for the first ~600ms while the JS
  // bundle hydrates and the home page fetches its first batch of data.
  // Hides once the first paint of the actual app completes (or after
  // 1.5s as a hard fallback, so a stuck fetch can't trap the user on
  // the splash forever).
  const [showSplash, setShowSplash] = useState(true);

  // Sync the store with the URL hash AFTER mount so the first client render
  // matches the server render (always `{ kind: "home" }`). Without this,
  // opening a URL like `/#/detail/<id>` causes a hydration mismatch because
  // the server renders HomePage while the client renders DetailPage.
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Hide the splash after a short delay. This gives the page time to:
  //   - mount the React tree
  //   - kick off the /api/home fetch
  //   - paint the Sidebar + Navbar + the first HomePage skeleton
  // so the splash → app transition feels smooth instead of a sudden
  // blank-screen flash. On a fast connection this is <100ms; on a slow
  // one it's capped at 1500ms so the user always sees the app UI.
  useEffect(() => {
    const t = setTimeout(() => setShowSplash(false), 1500);
    // Also hide on first window load event (faster path for slow connections
    // where the load event fires before our 1500ms timer).
    const onLoad = () => setShowSplash(false);
    window.addEventListener("load", onLoad);
    return () => {
      clearTimeout(t);
      window.removeEventListener("load", onLoad);
    };
  }, []);

  return (
    <>
      {showSplash && (
        <div
          aria-hidden="true"
          className="cs-splash"
        >
          <div className="cs-splash__inner">
            <img
              src="/logo.png"
              alt=""
              className="cs-splash__logo"
              draggable={false}
            />
            <div className="cs-splash__pulse" />
            <p className="cs-splash__text">Loading CineStream…</p>
          </div>
        </div>
      )}
      <div className="flex min-h-screen bg-background">
        {/* Persistent desktop sidebar (lg+ only; mobile uses hamburger drawer) */}
        <Sidebar />
        {/* Main column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <Navbar />
          <main className="flex-1">
            {view.kind === "home" && <HomePage />}
            {view.kind === "browse" && (
              <BrowsePage
                subjectType={view.subjectType}
                genre={view.genre}
                title={view.title}
              />
            )}
            {view.kind === "search" && <SearchPage keyword={view.keyword} />}
            {view.kind === "detail" && (
              <DetailPage
                subjectId={view.subjectId}
                subjectType={view.subjectType}
              />
            )}
          </main>
          <Footer />
        </div>

        {/* Watch-party floating button + popup */}
        <WatchPartyFab />
        {/* Bridges party state <-> navigation/video (no UI) */}
        <PartySyncBridge />
      </div>
    </>
  );
}
