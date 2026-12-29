/**
 * The small AsyncStorage state behind notifications: the Expo push token.
 *
 * Deliberately free of any `expo-notifications` import. That module throws at
 * load time in Expo Go, and anything importing it transitively (auth → NavDrawer
 * → every tab route) fails to evaluate. Callers that only need this state — see
 * services/sections/auth.ts — import from here so they never reach the native
 * module. services/notifications.ts re-exports everything below, so existing
 * imports from there keep working.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

// --- storage keys ------------------------------------------------------------
const K_PUSH_TOKEN = "notif.pushToken";

export async function setStoredPushToken(token: string) {
  await AsyncStorage.setItem(K_PUSH_TOKEN, token);
}

export async function getStoredPushToken(): Promise<string | null> {
  return AsyncStorage.getItem(K_PUSH_TOKEN);
}
