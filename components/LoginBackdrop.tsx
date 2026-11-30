"use client";

import DotGrid from "./reactbits/DotGrid";

/** Cursor-reactive dot grid (React Bits) behind the sign-in screen. */
export function LoginBackdrop() {
  return (
    <div aria-hidden className="hero-fade pointer-events-none absolute inset-0 -z-10">
      <DotGrid dotSize={3} gap={22} baseColor="#cbd5e1" activeColor="#6366f1" proximity={130} glow={0.25} />
    </div>
  );
}
