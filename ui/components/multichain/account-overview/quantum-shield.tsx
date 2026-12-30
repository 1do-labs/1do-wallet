import React from 'react';

export function QuantumShield({
  label,
  size,
}: {
  label: string;
  size?: number;
}) {
  return (
    <svg
      className={size ? undefined : 'runtime-tools__quantum-mark'}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label={label}
      data-testid="runtime-quantum-mark"
    >
      <path
        d="M16 2.4 27 6.7v6.1c0 7.2-4 12.6-11 16.8-7-4.2-11-9.6-11-16.8V6.7z"
        fill="url(#runtime-quantum-shield)"
      />
      <path
        d="M6.3 9.2 16 5.4l9.7 3.8v3.8c0 5.8-3.3 10.2-9.7 14-6.4-3.8-9.7-8.2-9.7-14z"
        fill="none"
        stroke="white"
        strokeOpacity=".78"
        strokeWidth="1.1"
      />
      <ellipse
        cx="16"
        cy="15.1"
        rx="7.5"
        ry="2.8"
        fill="none"
        stroke="white"
        strokeWidth="1.15"
        transform="rotate(43 16 15.1)"
      />
      <ellipse
        cx="16"
        cy="15.1"
        rx="7.5"
        ry="2.8"
        fill="none"
        stroke="white"
        strokeWidth="1.15"
        transform="rotate(-43 16 15.1)"
      />
      <circle cx="16" cy="15.1" r="1.4" fill="white" />
      <defs>
        <linearGradient
          id="runtime-quantum-shield"
          x1="4"
          y1="3"
          x2="27"
          y2="28"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="rgb(239, 173, 197)" />
          <stop offset=".56" stopColor="rgb(201, 109, 155)" />
          <stop offset="1" stopColor="rgb(139, 73, 125)" />
        </linearGradient>
      </defs>
    </svg>
  );
}
