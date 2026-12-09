import type { Metadata, Viewport } from "next";
import "./globals.css";
import SocketProvider from "@/providers/SocketProvider";
import ThemeInitializer from "@/components/ThemeInitializer";
import { themeBootstrap } from "@/lib/theme";
import LanguageInitializer from "@/components/LanguageInitializer";

export const viewport: Viewport = { viewportFit: "cover" };

export const metadata: Metadata = {
  title: "PodLive — भारत का Video और Live Podcast Platform",
  description: "Videos देखें, creators को follow करें और live podcasts के साथ अपनी आवाज़ को stage दें।",
  keywords: ["podcast", "live streaming", "livekit", "hls", "broadcast"],
  icons: {
    icon: [{ url: "/podlive-mark.svg", type: "image/svg+xml" }],
    shortcut: "/podlive-mark.svg",
    apple: "/podlive-mark.svg",
  },
  openGraph: {
    title: "PodLive",
    description: "Next-Generation Live Podcast Platform",
    type: "website",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* The static theme bootstrap runs before styles paint. */}
        <script id="podlive-theme" dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="font-sans antialiased">
        <SocketProvider>
          <ThemeInitializer />
          <LanguageInitializer />
          {children}
        </SocketProvider>
      </body>
    </html>
  );
}
