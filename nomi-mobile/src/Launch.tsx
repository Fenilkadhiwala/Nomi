import { useTheme } from "./ThemeProvider";
import { useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, View } from "react-native";
import { NomiFace } from "./Art";
import { T } from "./ui";

export function Launch() {
  const { s } = useTheme();

  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let alive = true;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 650,
      useNativeDriver: true,
    });
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduce) => {
        if (alive) {
          if (reduce) progress.setValue(1);
          else animation.start();
        }
      })
      .catch(() => progress.setValue(1));
    return () => {
      alive = false;
      animation.stop();
    };
  }, [progress]);
  return (
    <View
      style={[
        s.fill,
        { justifyContent: "center", alignItems: "center", gap: 16 },
      ]}
    >
      <Animated.View
        style={{
          alignItems: "center",
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [20, 0],
              }),
            },
          ],
        }}
      >
        <NomiFace size={108} />
        <T display size={30}>
          Nomi
        </T>
      </Animated.View>
    </View>
  );
}
