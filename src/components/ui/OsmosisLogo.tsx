import React, { useState } from 'react';

interface OsmosisLogoProps {
  size?: number;
  className?: string;
}

const LOGO_SRC = '/assets/aistudio/Osmosis_Logo_V2_5ebfa115.png';

/**
 * Osmosis Geometric Ribbon Fusion brand mark.
 * Renders directly on the header/hero background with no plate or button border;
 * dark mode uses a subtle CSS edge lift so the obsidian book half remains legible
 * against Dark Slate without wrapping the mark in a white box.
 */
export function OsmosisLogo({ size = 28, className = '' }: OsmosisLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      {imgFailed ? (
        <svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Osmosis"
        >
          <rect x="3" y="6" width="11" height="20" fill="currentColor" opacity="0.85" />
          <path d="M5 9H12M5 13H12M5 17H11M5 21H12" stroke="var(--accent-text)" strokeWidth="1.2" />
          <path
            d="M14 10C18 10 18 6 22 6C26 6 28 10 26 14C29 17 26 24 21 25C17 26 15 21 14 18"
            stroke="var(--accent)"
            strokeWidth="2.4"
            strokeLinecap="square"
            fill="none"
          />
          <path
            d="M14 15C18 15 19 19 23 19"
            stroke="var(--accent-text)"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      ) : (
        <img
          src={LOGO_SRC}
          alt="Osmosis logo"
          width={size}
          height={size}
          onError={() => setImgFailed(true)}
          className="osmosis-logo-img h-full w-full object-contain scale-[1.28]"
          draggable={false}
        />
      )}
    </span>
  );
}
