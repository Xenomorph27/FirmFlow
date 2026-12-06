import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Manrope, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Sparks } from "@/components/effects";
import { Ribbon } from "@/components/Ribbon";

const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "FirmFlow · LambTech", template: "%s · FirmFlow" },
  description: "Work allocation, approvals, team conversation and document answers for CA, CS and compliance firms.",
  icons: { icon: "/logo-round.png" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} ${jetbrains.variable} antialiased`}>
      <body className="min-h-screen font-sans">
        <Ribbon />
        <Sparks>{children}</Sparks>
      </body>
    </html>
  );
}
