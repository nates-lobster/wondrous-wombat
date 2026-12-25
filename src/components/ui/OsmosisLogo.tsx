import React from 'react';

interface OsmosisLogoProps {
  size?: number;
  className?: string;
}

/**
 * Geometric semi-permeable membrane mark: two intersecting equilibrium rings
 * with a solute node diffusing across the vertical permeable axis.
 */
export function OsmosisLogo({ size = 20, className = '' }: OsmosisLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Left low-mastery chamber ring */}
      <circle
        cx="11"
        cy="14"
        r="7.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeOpacity="0.48"
      />
      {/* Right equilibrium chamber ring */}
      <circle
        cx="17"
        cy="14"
        r="7.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeOpacity="0.92"
      />
      {/* Vertical semi-permeable membrane dashed line */}
      <line
        x1="14"
        y1="3.5"
        x2="14"
        y2="24.5"
        stroke="var(--stripe-accent)"
        strokeWidth="1.5"
        strokeDasharray="2.2 2.4"
        strokeLinecap="round"
      />
      {/* Diffusing solute dots */}
      <circle cx="9.2" cy="12" r="1.4" fill="var(--stripe-accent)" />
      <circle cx="18.8" cy="15.8" r="1.7" fill="var(--state-mastered)" />
    </svg>
  );
}
