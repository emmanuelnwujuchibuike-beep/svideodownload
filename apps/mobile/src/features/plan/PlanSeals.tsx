/**
 * The plan seals, drawn like the website's DiamondCrownBadge: Pro is a hexagon in ink with a crown cut out of it,
 * Business a gold diamond with a white facet, and a Frenz AI plan a sparkle on violet (AI Pro) or gold (AI Max).
 * Shape, glyph and colour all differ, so a seal reads without colour and never looks like the blue verified tick.
 */
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { AiPlan, BillingPlan } from "@frenzsave/sdk";
import { View } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";

import { SEAL_LABEL, sealsFor, type Seal } from "./seals";

export function PlanSeal({ seal, size = 18 }: { seal: Seal; size?: number }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const box = { width: size, height: size, alignItems: "center", justifyContent: "center" } as const;
  const over = { position: "absolute" } as const;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={SEAL_LABEL[seal]} style={box}>
      {seal === "pro" ? (
        <>
          <MaterialCommunityIcons name="hexagon" size={size} color={c.text} />
          <MaterialCommunityIcons name="crown" size={size * 0.52} color={c.background} style={over} />
        </>
      ) : seal === "business" ? (
        <>
          <MaterialCommunityIcons name="rhombus" size={size * 1.08} color={c.gold} />
          <MaterialCommunityIcons name="rhombus-outline" size={size * 0.62} color={c.onMedia} style={over} />
        </>
      ) : (
        <View
          style={{
            width: size * 0.92,
            height: size * 0.92,
            borderRadius: size,
            backgroundColor: seal === "ai_max" ? c.gold : c.accent,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <MaterialCommunityIcons name="creation" size={size * 0.6} color={c.onMedia} />
        </View>
      )}
    </View>
  );
}

/** Every seal a member wears, in a row; nothing at all for a free member. */
export function PlanSeals({ plan, aiPlan, size = 18 }: { plan: BillingPlan | null | undefined; aiPlan?: AiPlan | null; size?: number }) {
  const seals = sealsFor(plan, aiPlan);
  if (seals.length === 0) return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {seals.map((s) => (
        <PlanSeal key={s} seal={s} size={size} />
      ))}
    </View>
  );
}
