/**
 * Initializes notifications on app start: foreground handler, Android channels,
 * permission request, notification-tap deep-linking, and (when logged in)
 * Expo push-token registration with the backend. Renders nothing.
 *
 * Mounted once inside the provider tree in app/_layout.tsx.
 *
 * Re-engagement reminders used to be a local on-device background worker here;
 * they are now driven from the server (markt_python app/notifications/
 * reengagement.py) as real push, which reaches a closed app the OS-throttled
 * local worker could not. See docs/REENGAGEMENT_NOTIFICATIONS_SPEC.md.
 *
 * expo-notifications is imported *dynamically*, gated on notificationsEnabled():
 * it resolves native modules at module scope and throws in Expo Go, which would
 * crash the app before this component could opt out.
 */
import { useEffect } from "react";
import { Platform } from "react-native";
import { router } from "expo-router";
import type { EventSubscription } from "expo-modules-core";

import { useUser } from "../hooks/userContextProvider";
import { notificationsEnabled } from "../services/notificationSupport";
import { resolveNotificationRoute } from "../utils/notificationDeepLink";
import { emitNotificationsChanged } from "../utils/notificationEvents";
import logger from "../utils/logger";
import { afterFeedLoads } from "../utils/startupGate";

export default function NotificationsBootstrap() {
  const { user } = useUser();
  const enabled = notificationsEnabled();

  // One-time device setup.
  useEffect(() => {
    if (!enabled) {
      logger.info("notifications disabled in this environment (Expo Go?)");
      return;
    }

    let responseSub: EventSubscription | undefined;
    let receivedSub: EventSubscription | undefined;
    let cancelled = false;

    (async () => {
      try {
        const Notifications = await import("expo-notifications");
        const { configureHandler, ensureAndroidChannels, requestPermissions } =
          await import("../services/notifications");

        if (cancelled) return;

        configureHandler();
        await ensureAndroidChannels();
        await requestPermissions();

        if (cancelled) return;

        // A push arriving while the app is foregrounded still means a new,
        // unread row exists server-side -- bump the bell badge without
        // waiting for the user to reopen the Alerts screen.
        receivedSub = Notifications.addNotificationReceivedListener(() => {
          emitNotificationsChanged();
        });

        // A tap while the app is running.
        responseSub = Notifications.addNotificationResponseReceivedListener(
          (response) => {
            routeFromResponse(response);
          }
        );

        // A tap that *started* the app. The listener above never fires for
        // these -- the response was delivered before it was attached -- so a
        // notification tapped from a cold start, which is most of them, opened
        // the app on whatever screen it happened to restore and appeared to do
        // nothing.
        const initial = await Notifications.getLastNotificationResponseAsync();
        if (!cancelled && initial) routeFromResponse(initial);
      } catch (e) {
        logger.error("notification setup failed:", e);
      }
    })();

    // Structural rather than Notifications.NotificationResponse: the module
    // is imported dynamically (it throws at load time in Expo Go), so its
    // types are not in scope out here.
    function routeFromResponse(response: {
      notification: { request: { content: { data?: unknown } } };
    }) {
      const data = response.notification.request.content.data as
        | Record<string, unknown>
        | undefined;
      if (!data) return;
      const route = resolveNotificationRoute({
        type: data.type as string | undefined,
        reference_type: data.reference_type as string | undefined,
        reference_id: data.reference_id as string | undefined,
        status: data.status as string | undefined,
      });
      if (route) router.push(route as any);
    }

    return () => {
      cancelled = true;
      responseSub?.remove();
      receivedSub?.remove();
    };
  }, [enabled]);

  // Register the push token once we know who the user is.
  useEffect(() => {
    if (!enabled || !user?.user_id) return;
    (async () => {
      try {
        const { registerForPushToken } = await import(
          "../services/notifications"
        );
        const { registerPushToken } = await import("../services/sections/push");
        // Registering the token is bookkeeping, not something the user is
        // waiting on; let the feed have the connection first.
        await afterFeedLoads();
        const token = await registerForPushToken();
        if (token) await registerPushToken(token, Platform.OS);
      } catch (e) {
        logger.error("push token registration failed:", e);
      }
    })();
  }, [enabled, user?.user_id]);

  return null;
}
