import type { Metadata } from "next";
import { Literata, Nunito, Patrick_Hand } from "next/font/google";
import type { ReactNode } from "react";
import { THEME_SCRIPT } from "@english/ui";
import "./globals.css";

// The site theme's fonts, as on the learner website: Nunito for the interface, Patrick Hand for the Planner theme,
// Literata for lesson text (all SIL Open Font License).
const nunito = Nunito({ subsets: ["latin", "vietnamese"], variable: "--font-nunito", display: "swap" });
const patrick = Patrick_Hand({
  weight: "400",
  subsets: ["latin", "vietnamese"],
  variable: "--font-patrick",
  display: "swap",
});
const literata = Literata({ subsets: ["latin", "vietnamese"], variable: "--font-literata", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s · English Skills dashboard" },
  // Private tool: never in search results.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The saved theme is set on <html> before React runs, so the server's markup differs there on purpose.
    <html lang="en" className={`${nunito.variable} ${patrick.variable} ${literata.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
