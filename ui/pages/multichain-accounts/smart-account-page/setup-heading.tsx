import React from 'react';

export function SetupHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="runtime-setup__heading">
      <div className="runtime-setup__mark" aria-hidden="true">
        <svg
          viewBox="0 0 40 40"
          width="36"
          height="36"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 3 34 8v10c0 9-6 15-14 19C12 33 6 27 6 18V8Z" />
          <path d="m13.5 19 4.5 4.5 9-9" />
        </svg>
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}
