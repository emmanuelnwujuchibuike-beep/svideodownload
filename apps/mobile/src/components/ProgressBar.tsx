import { useEffect, useState } from "react";
import { Animated, Easing, View } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";

/**
 * A slim progress bar. `value` 0–1 fills it (animated); `value={null}` is indeterminate — a sweep that says
 * "working" without pretending to know how far along it is.
 */
export function ProgressBar({
  value,
  label,
}: {
  value: number | null;
  label: string;
}) {
  const { theme } = useTheme();
  const [width, setWidth] = useState(0);
  const [fill] = useState(() => new Animated.Value(value ?? 0));
  const [sweep] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (value == null) return;
    Animated.timing(fill, {
      toValue: value,
      duration: 200,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    }).start();
  }, [fill, value]);

  useEffect(() => {
    if (value != null) return;
    sweep.setValue(0);
    const loop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: 1100,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [sweep, value]);

  const bar = width * 0.35;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={
        value == null
          ? undefined
          : { min: 0, max: 100, now: Math.round(value * 100) }
      }
      style={{ gap: 6 }}
    >
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{
          height: 6,
          borderRadius: 3,
          backgroundColor: theme.colors.fill,
          overflow: "hidden",
        }}
      >
        {value == null ? (
          <Animated.View
            style={{
              width: bar,
              height: "100%",
              borderRadius: 3,
              backgroundColor: theme.colors.accentInk,
              transform: [
                {
                  translateX: sweep.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-bar, width],
                  }),
                },
              ],
            }}
          />
        ) : (
          <Animated.View
            style={{
              height: "100%",
              borderRadius: 3,
              backgroundColor: theme.colors.accentInk,
              width: fill.interpolate({
                inputRange: [0, 1],
                outputRange: ["0%", "100%"],
              }),
            }}
          />
        )}
      </View>
      <View>
        <Animated.Text
          style={{
            color: theme.colors.textSecondary,
            fontFamily: theme.typography.caption.fontFamily,
            fontSize: 13,
          }}
        >
          {label}
        </Animated.Text>
      </View>
    </View>
  );
}
