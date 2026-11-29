/**
 * Farbverlauf unter Linien: dezente Fläche in der Linienfarbe, oben ~25 % Deckkraft, nach unten weich bis 0 %.
 * Verwendung in recharts (ComposedChart): <defs>{fadeDef('id', farbe)}</defs> + <Area … fill="url(#id)" />
 */
export function fadeDef(id: string, color: string, top = 0.25) {
  return (
    <linearGradient key={id} id={id} x1="0" x2="0" y1="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={top} />
      <stop offset="100%" stopColor={color} stopOpacity={0} />
    </linearGradient>
  );
}

/** Gemeinsame Props für die Fläche unter einer Linie (keine eigene Legende/Tooltip/Punkte) */
export const fadeArea = { stroke: 'none', legendType: 'none' as const, tooltipType: 'none' as const, activeDot: false as const, dot: false as const, isAnimationActive: false };
