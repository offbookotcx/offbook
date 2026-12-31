"use client";

import type { HTMLAttributes, MouseEvent, ReactNode } from "react";

interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  as?: "div" | "article" | "section";
}

export function SpotlightCard({
  children,
  className = "",
  as = "div",
  onMouseMove,
  ...rest
}: SpotlightCardProps) {
  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
    onMouseMove?.(e);
  };

  const Component = as;
  return (
    <Component
      onMouseMove={handleMouseMove}
      className={`spotlight-card rounded-2xl ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}
