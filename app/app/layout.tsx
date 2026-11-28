import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "MeterProof",
  description: "Tamper-proof electricity readings on Avalanche",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
