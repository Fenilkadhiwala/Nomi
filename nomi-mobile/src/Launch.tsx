import { useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, View } from "react-native";
import { Brand, Groceries } from "./Art";
import { T, c, s } from "./ui";

export function Launch() {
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
          width: "100%",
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
        <Groceries height={150} />
      </Animated.View>
      <View style={s.row}>
        <Brand size={48} />
        <T display size={42} color={c.indigo}>
          nomi.
        </T>
      </View>
      <T color={c.sub}>Shop together. Split the bill.</T>
    </View>
  );
}
