import { memo, useId } from "react";
export const Orbit = memo(function Orbit() {
  const id = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 480 360" className="orbit">
      <defs>
        <radialGradient id={id + "sphere"} cx=".32" cy=".27" r=".69">
          <stop stopColor="#353535" />
          <stop offset="1" stopColor="#0c0c0c" />
        </radialGradient>
        <pattern
          id={id + "dust"}
          width="16"
          height="16"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2" cy="2" r=".8" fill="#494949" />
        </pattern>
      </defs>
      <rect width="480" height="360" fill={`url(#${id}dust)`} />
      <g
        transform="translate(233 184) rotate(-28)"
        stroke="#666"
        strokeWidth=".75"
        fill="none"
      >
        <ellipse rx="238" ry="72" strokeDasharray="3 5" />
        <circle r="127" fill={`url(#${id}sphere)`} stroke="#aaa" />
        {Array.from({ length: 15 }, (_, i) => (
          <ellipse
            key={i}
            rx={127 * Math.sin((Math.PI * (i + 1)) / 32)}
            ry="127"
            strokeOpacity=".62"
          />
        ))}
        {Array.from({ length: 19 }, (_, i) => (
          <path
            key={i}
            d={`M${-127 * Math.sin((Math.PI * (i + 1)) / 20)} ${127 * Math.cos((Math.PI * (i + 1)) / 20)}h${254 * Math.sin((Math.PI * (i + 1)) / 20)}`}
            strokeOpacity=".78"
          />
        ))}
        <path d="M-238 0 a238 72 0 0 0 476 0" stroke="white" />
        <g fill="white" stroke="none">
          <circle cx="-145" cy="57" r="4" />
          <circle cx="210" cy="34" r="3" />
          <circle cx="32" cy="-74" r="3" />
          <circle cx="32" cy="-74" r="10" opacity=".2" />
        </g>
        <path d="M32 -74 Q130 -214 210 34" stroke="#bbb" />
        <path
          d="M-145 57 Q-100 -180 32 -74"
          strokeDasharray="3 4"
          stroke="white"
        />
      </g>
    </svg>
  );
});
