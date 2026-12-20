import {
  Home,
  Cake,
  PartyPopper,
  Utensils,
  Plane,
  Tent,
  GraduationCap,
  Briefcase,
  ShoppingBasket,
  Dumbbell,
  Music,
  CalendarDays,
  Users,
} from "lucide-react-native";
import type { Group } from "./models";

const themes = [
  [/birthday|bday|b-day/i, Cake],
  [
    /party|new year|31(st)? dec|dec(ember)? 31|celebration|diwali|christmas/i,
    PartyPopper,
  ],
  [/dinner|lunch|brunch|bbq|breakfast|food/i, Utensils],
  [/trip|travel|vacation|holiday/i, Plane],
  [/camp|hike|outdoor/i, Tent],
  [/college|school|class|university/i, GraduationCap],
  [/office|work|team/i, Briefcase],
  [/grocer|shopping|market/i, ShoppingBasket],
  [/gym|fitness|sport/i, Dumbbell],
  [/music|concert/i, Music],
  [/\d/, CalendarDays],
] as const;
export function groupIcon(group: Group) {
  return group.is_default
    ? Home
    : (themes.find(([pattern]) => pattern.test(group.name))?.[1] ?? Users);
}
