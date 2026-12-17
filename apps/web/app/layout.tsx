import type { Metadata, Viewport } from "next";
import "@chessmind/ui/styles.css";

export const metadata: Metadata = {
  title: "ChessMind AI",
  description: "Local-first chess analysis with Stockfish.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
