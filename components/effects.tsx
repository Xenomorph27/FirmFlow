"use client";

import type { ReactNode } from "react";
import ClickSpark from "./reactbits/ClickSpark";
import SpotlightCard from "./reactbits/SpotlightCard";

/** Site-wide click sparks, as on the LambTech website (React Bits). */
export function Sparks({ children }: { children: ReactNode }) {
  return (
    <ClickSpark sparkColor="#6366f1" sparkCount={8} sparkRadius={18} className="min-h-screen">
      {children}
    </ClickSpark>
  );
}

/** A white card with a soft indigo glow that follows the cursor (React Bits SpotlightCard). */
export function SpotCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <SpotlightCard
      theme="light"
      spotlightColor="#6366f1"
      intensity={0.18}
      className={`!rounded-2xl !p-0 border border-slate-200 ${className}`}
    >
      {children}
    </SpotlightCard>
  );
}
