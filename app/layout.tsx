import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "CineStream — Watch Movies & Series Free",
  description:
    "CineStream is a free streaming hub for movies and TV series. Browse trending titles, search across genres, and watch instantly in HD — no ads, no popups, no app downloads.",
  keywords: [
    "CineStream",
    "free movies online",
    "watch series online",
    "stream movies free",
    "HD streaming",
    "no ads streaming",
  ],
  authors: [{ name: "CineStream" }],
  referrer: "no-referrer",
  icons: {
    // Use the new branded PNG favicon (multiple sizes for different contexts).
    // The "Z"-style orange SVG favicon is gone — replaced with the real CineStream logo.
    icon: [
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "CineStream — Watch Movies & Series Free",
    description:
      "Browse trending titles, search across genres, and watch instantly in HD.",
    siteName: "CineStream",
    type: "website",
    images: [
      {
        url: "/logo.png",
        width: 1254,
        height: 1254,
        alt: "CineStream — Watch Movies & Series Free",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "CineStream — Watch Movies & Series Free",
    description: "Free HD streaming, no ads, no popups.",
    images: ["/logo.png"],
  },
};

export const viewport: Viewport = {
  // PWA / mobile webapp capable — when launched from the home screen,
  // the app runs fullscreen (no browser chrome). This is what makes
  // Capacitor's WebView show the splash → app transition cleanly.
  themeColor: "#0f0f17",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
