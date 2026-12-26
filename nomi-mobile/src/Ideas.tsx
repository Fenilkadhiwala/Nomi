import { Pressable, ScrollView, View } from "react-native";
import {
  ArrowUpRight,
  CakeSlice,
  Pizza,
  CookingPot,
  Sandwich,
  Salad,
  GlassWater,
  Utensils,
  type LucideIcon,
} from "lucide-react-native";
import { T, Title, Hint } from "./ui";
import { useTheme } from "./ThemeProvider";

type Idea = { name: string; detail: string; icon: LucideIcon };
const pizza = {
  name: "Homemade pizza",
  detail: "Dough, sauce and toppings to share",
  icon: Pizza,
};
const snacks = {
  name: "Party snacks",
  detail: "A mix of dips and easy finger food",
  icon: Salad,
};

function forGroup(group: string): Idea[] {
  if (/birthday|b-?day/i.test(group))
    return [
      {
        name: "Birthday cake",
        detail: "A homemade cake with frosting",
        icon: CakeSlice,
      },
      pizza,
      snacks,
    ];
  if (/31st|new year|nye|party|celebration/i.test(group))
    return [
      {
        name: "Party mocktails",
        detail: "A fresh, fruity pitcher for the group",
        icon: GlassWater,
      },
      snacks,
      pizza,
    ];
  if (/trip|travel|vacation|camp|hike/i.test(group))
    return [
      {
        name: "Picnic sandwiches",
        detail: "Lunch to pack for the road",
        icon: Sandwich,
      },
      { name: "Trail mix", detail: "A make-ahead snack to share", icon: Salad },
      {
        name: "One-pot dinner",
        detail: "A simple meal with less cleanup",
        icon: CookingPot,
      },
    ];
  return [
    {
      name: "White sauce pasta",
      detail: "A creamy weeknight dinner",
      icon: CookingPot,
    },
    pizza,
    {
      name: "Quick rice bowls",
      detail: "A flexible meal with fresh vegetables",
      icon: Utensils,
    },
  ];
}

type Props = { group: string; choose: (prompt: string) => void };

export function MealIdeas({ group, choose }: Props) {
  const { c, s } = useTheme();
  return (
    <View style={[s.card, { gap: 0, paddingVertical: 2 }]}>
      {forGroup(group).map(({ name, detail, icon: Icon }, i) => (
        <View key={name}>
          {i > 0 && <View style={s.rule} />}
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Prepare a recipe and grocery request in the message box"
            onPress={() =>
              choose(
                "Nomi, give me a recipe for " +
                  name.toLowerCase() +
                  " and add the ingredients to our cart.",
              )
            }
            style={({ pressed }) => [
              s.row,
              { paddingVertical: 17, gap: 14, opacity: pressed ? 0.55 : 1 },
            ]}
          >
            <View
              style={{
                backgroundColor: c.muted,
                padding: 10,
                borderRadius: 15,
              }}
            >
              <Icon color={c.ink} size={21} strokeWidth={1.7} />
            </View>
            <View style={[s.fill, { gap: 3 }]}>
              <T bold>{name}</T>
              <Hint>{detail}</Hint>
            </View>
            <ArrowUpRight color={c.sub} size={18} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

export function Ideas({ group, choose }: Props) {
  const { c, s } = useTheme();
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Title>Ideas</Title>
      <T color={c.sub}>
        Pick a meal for {group}. You can edit the request in chat before sending
        it.
      </T>
      <MealIdeas group={group} choose={choose} />
    </ScrollView>
  );
}
