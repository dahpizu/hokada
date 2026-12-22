// Lagos landmarks, left to right: Third Mainland Bridge, National Theatre,
// the Three Wise Men statue, Lekki–Ikoyi Link Bridge and Marina buildings.
const MARINA = [[1214, 48, 150], [1268, 40, 205], [1314, 66, 125], [1386, 54, 175]];
const WISE_MEN = [[676, 0], [715, -8], [754, 0]];
const LINK_CABLES = [892, 924, 956, 988, 1072, 1104, 1136, 1168];

export default function Skyline({ className = "hk-skyline" }) {
  return (
    <svg className={className} viewBox="0 0 1440 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {/* Third Mainland Bridge: long, low, on many piers */}
      <rect x="0" y="204" width="300" height="10" rx="2" />
      {Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={12 + i * 30} y="214" width="7" height="46" />
      ))}

      {/* National Theatre: the "military cap" roof */}
      <rect x="338" y="228" width="196" height="32" />
      <path d="M318 236 Q318 226 330 226 L542 226 Q554 226 554 236 Z" />
      <path d="M336 226 Q350 150 436 146 Q522 150 536 226 Z" />
      {[372, 404, 436, 468, 500].map((x) => (
        <path key={x} className="hk-rib" d={`M${x} 224 Q${436 + (x - 436) * 0.55} 168 436 150`} />
      ))}

      {/* Three Wise Men statue on its plinth */}
      <rect x="640" y="228" width="150" height="32" rx="3" />
      <rect x="656" y="214" width="118" height="16" rx="2" />
      {WISE_MEN.map(([cx, lift]) => (
        <g key={cx}>
          <path d={`M${cx - 20} 214 L${cx - 13} ${152 + lift} Q${cx} ${142 + lift} ${cx + 13} ${152 + lift} L${cx + 20} 214 Z`} />
          <circle cx={cx} cy={134 + lift} r="9" />
          <path d={`M${cx - 9} ${128 + lift} L${cx - 6} ${117 + lift} L${cx + 11} ${121 + lift} L${cx + 9} ${128 + lift} Z`} />
        </g>
      ))}

      {/* Lekki–Ikoyi Link Bridge: one tall pylon with fanned cables */}
      <path d="M862 214 Q1030 204 1198 214 L1198 222 Q1030 212 862 222 Z" />
      {[900, 980, 1080, 1160].map((x) => (
        <rect key={x} x={x} y="220" width="6" height="40" />
      ))}
      <path d="M1022 260 L1038 260 L1041 58 L1031 54 Z" />
      {LINK_CABLES.map((x, i) => (
        <line key={x} x1="1035" y1={70 + (i % 4) * 14} x2={x} y2="212" stroke="#fff" strokeWidth="1.6" />
      ))}

      {/* Marina buildings */}
      {MARINA.map(([x, w, h]) => (
        <g key={x}>
          <rect x={x} y={260 - h} width={w} height={h} rx="4" />
          {Array.from({ length: Math.floor((h - 30) / 34) }, (_, row) => (
            <rect key={row} className="hk-window" x={x + 10} y={260 - h + 18 + row * 34} width={w - 20} height="10" rx="2" />
          ))}
        </g>
      ))}
    </svg>
  );
}
