import React from 'react';

interface ChainsawLogoProps {
  className?: string;
}

/**
 * Custom geometric Chainsaw DSP emblem — industrial bar, motor housing, and sawtooth chain.
 */
export const ChainsawLogo: React.FC<ChainsawLogoProps> = ({
  className = 'w-8 h-5',
}) => (
  <svg
    viewBox="0 0 38 22"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={className}
  >
    {/* Top wrap-around handle */}
    <path
      d="M5.5 7.5V4.5C5.5 3.67 6.17 3 7 3H12.5C13.33 3 14 3.67 14 4.5V7.5"
      stroke="#94A3B8"
      strokeWidth="1.6"
      strokeLinecap="square"
    />
    {/* Rear grip + engine block */}
    <path
      d="M2.5 8.5H14.5V16.5H7.5L5.8 18.5H2.5V8.5Z"
      fill="#161E2B"
      stroke="#22D3EE"
      strokeWidth="1.35"
      strokeLinejoin="miter"
    />
    {/* Engine vent slits */}
    <line x1="8" y1="11" x2="11.5" y2="11" stroke="#64748B" strokeWidth="1.2" />
    <line x1="8" y1="13.8" x2="11.5" y2="13.8" stroke="#64748B" strokeWidth="1.2" />
    {/* Elongated chainsaw guide bar */}
    <path
      d="M14.5 9.8H32.2C33.8 9.8 35 11.0 35 12.5C35 14.0 33.8 15.2 32.2 15.2H14.5V9.8Z"
      fill="#0B0E14"
      stroke="#E2E8F0"
      strokeWidth="1.25"
    />
    {/* Guide bar center groove */}
    <line
      x1="16.5"
      y1="12.5"
      x2="31.5"
      y2="12.5"
      stroke="#22D3EE"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    {/* Top sawtooth chain cutters */}
    <path
      d="M16 9.8L17.4 7.4L19 9.8M20.5 9.8L21.9 7.4L23.5 9.8M25 9.8L26.4 7.4L28 9.8M29.5 9.8L30.9 7.4L32.5 9.8"
      stroke="#F59E0B"
      strokeWidth="1.3"
      strokeLinecap="square"
      strokeLinejoin="miter"
    />
    {/* Nose & bottom sawtooth cutters */}
    <path
      d="M34.8 11.5L37 12.5L34.8 13.5M17.5 15.2L16.1 17.5L14.5 15.2M22.2 15.2L20.8 17.5L19.2 15.2M26.9 15.2L25.5 17.5L23.9 15.2M31.6 15.2L30.2 17.5L28.6 15.2"
      stroke="#F59E0B"
      strokeWidth="1.25"
      strokeLinecap="square"
      strokeLinejoin="miter"
    />
  </svg>
);
