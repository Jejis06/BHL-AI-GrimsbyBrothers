import Svg, { Circle, Path, Rect } from "react-native-svg";

/** Proste ikony liniowe (24×24, kreska 2) rysowane w SVG — bez dodatkowych zależności. */
export type IconName =
  | "anchor"
  | "speaker"
  | "clock"
  | "user"
  | "navigation"
  | "home"
  | "phone"
  | "heart"
  | "shield"
  | "chevron"
  | "plane"
  | "wifi"
  | "chat"
  | "settings"
  | "pin"
  | "message"
  | "close"
  | "back";

export function Icon({ name, size = 24, color = "#14281F", stroke = 2 }: { name: IconName; size?: number; color?: string; stroke?: number }) {
  const p = { stroke: color, strokeWidth: stroke, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "anchor" && (
        <>
          <Circle cx={12} cy={5} r={2.2} {...p} />
          <Path d="M12 7.2V21M8 11h8M4.5 13.5C5 17.8 8.2 21 12 21s7-3.2 7.5-7.5M4.5 13.5l-1.5 1.5M4.5 13.5l1.8 1.2M19.5 13.5l1.5 1.5M19.5 13.5l-1.8 1.2" {...p} />
        </>
      )}
      {name === "speaker" && <Path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" {...p} />}
      {name === "clock" && (
        <>
          <Circle cx={12} cy={12} r={9} {...p} />
          <Path d="M12 7v5l3 2" {...p} />
        </>
      )}
      {name === "user" && (
        <>
          <Circle cx={12} cy={8} r={4} {...p} />
          <Path d="M4.5 21c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5" {...p} />
        </>
      )}
      {name === "navigation" && <Path d="M21 3 3 10.5l7.5 3 3 7.5z" {...p} />}
      {name === "home" && <Path d="M3.5 11 12 4l8.5 7M5.5 9.5V20h4.5v-5.5h4V20h4.5V9.5" {...p} />}
      {name === "phone" && (
        <Path d="M5 3.5h3.2l1.6 4.2-2.1 1.4a11.5 11.5 0 0 0 7.2 7.2l1.4-2.1 4.2 1.6V19a2 2 0 0 1-2.2 2C10.6 20.5 3.5 13.4 3 5.7A2 2 0 0 1 5 3.5z" {...p} />
      )}
      {name === "heart" && <Path d="M12 20s-7.5-4.6-8.8-9.5C2.3 7.2 4.4 4.5 7.4 4.5c2 0 3.6 1.2 4.6 2.8 1-1.6 2.6-2.8 4.6-2.8 3 0 5.1 2.7 4.2 6C19.5 15.4 12 20 12 20z" {...p} />}
      {name === "shield" && <Path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5 7.5-9.5V6zM12 9v6M9 12h6" {...p} />}
      {name === "chevron" && <Path d="m9 5 7 7-7 7" {...p} />}
      {name === "back" && <Path d="m15 5-7 7 7 7" {...p} />}
      {name === "close" && <Path d="M6 6l12 12M18 6 6 18" {...p} />}
      {name === "plane" && <Path d="M10.5 21 12 17.5l-1-4.5-6 2-1.5-1.5 6-4.5L8 4l1.5-1 5 6.5 4-1.5c1.2-.4 2.4.2 2.4 1s-1 1.4-2.2 1.8l-4 1.5 1.5 8-1.5 1.2L12 17.5" {...p} />}
      {name === "wifi" && <Path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01" {...p} />}
      {name === "chat" && <Path d="M4 5h16v11H9l-5 4z" {...p} />}
      {name === "message" && (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={2} {...p} />
          <Path d="m3.5 6.5 8.5 6.5 8.5-6.5" {...p} />
        </>
      )}
      {name === "pin" && (
        <>
          <Path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" {...p} />
          <Circle cx={12} cy={10} r={2.3} {...p} />
        </>
      )}
      {name === "settings" && (
        <>
          <Circle cx={12} cy={12} r={3} {...p} />
          <Path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" {...p} />
        </>
      )}
    </Svg>
  );
}
