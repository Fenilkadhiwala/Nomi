import { useEffect, useRef } from "react";
import { Alert, AppState, Linking, Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { api } from "./api";
import { foregroundBehavior, pushDestination } from "./push-policy";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => foregroundBehavior,
  });
}

export function useChatPush(
  userId: number,
  ready: boolean,
  select: (id: number, tab: "Chat" | "Expenses" | "Cart") => void,
) {
  const navigate = useRef(select);
  useEffect(() => {
    navigate.current = select;
  }, [select]);
  useEffect(() => {
    if (!ready || Platform.OS === "web" || Constants.appOwnership === "expo")
      return;
    let active = true,
      busy = false,
      permissionAlertShown = false,
      registrationAlertShown = false;
    async function register(prompt = false) {
      if (busy || !active) return;
      busy = true;
      try {
        if (Platform.OS === "android")
          await Notifications.setNotificationChannelAsync("messages", {
            name: "Messages",
            importance: Notifications.AndroidImportance.HIGH,
            sound: "default",
          });
        let permission = await Notifications.getPermissionsAsync();
        if (prompt && permission.status === "undetermined")
          permission = await Notifications.requestPermissionsAsync();

        if (!permission.granted && prompt && !permissionAlertShown) {
          permissionAlertShown = true;
          Alert.alert(
            "Turn on Nomi notifications",
            "Allow notifications in iPhone Settings so messages can arrive while Nomi is closed.",
            [
              { text: "Not now", style: "cancel" },
              {
                text: "Open Settings",
                onPress: () => void Linking.openSettings(),
              },
            ],
          );
        }

        const token = permission.granted
          ? (
              await Notifications.getExpoPushTokenAsync({
                projectId: Constants.expoConfig?.extra?.eas?.projectId,
              })
            ).data
          : null;
        if (active) await api("push-token", { token });
      } catch (error) {
        console.error("Unable to register chat notifications", error);
        if (prompt && !registrationAlertShown) {
          registrationAlertShown = true;
          Alert.alert(
            "Notifications could not be activated",
            "Check your connection, then reopen Nomi to try again.",
          );
        }
      } finally {
        busy = false;
      }
    }
    const tapped = (response: Notifications.NotificationResponse) => {
      const data = response.notification.request.content.data;
      Notifications.clearLastNotificationResponse();
      const destination = pushDestination(data, userId);
      if (destination) navigate.current(destination.groupId, destination.tab);
    };
    const listener =
      Notifications.addNotificationResponseReceivedListener(tapped);
    const initial = Notifications.getLastNotificationResponse();
    if (initial) tapped(initial);
    const rotation = Notifications.addPushTokenListener(() => void register());
    const resume = AppState.addEventListener("change", (state) => {
      if (state === "active") void register();
    });
    void register(true);
    return () => {
      active = false;
      listener.remove();
      rotation.remove();
      resume.remove();
    };
  }, [ready, userId]);
}
