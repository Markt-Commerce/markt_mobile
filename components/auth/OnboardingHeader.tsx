import React from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { router } from "expo-router";

import BackButton from "../BackButton";
import { useUser } from "../../hooks/userContextProvider";
import { logoutUser } from "../../services/sections/auth";
import { navigateToGuestHome } from "../../utils/authNavigation";

interface OnboardingHeaderProps {
  /**
   * The step to return to, when going back is safe — i.e. nothing has been
   * committed to the server between that step and this one. Omit it on entry
   * steps (nothing came before) and on any step whose predecessor already
   * wrote to the server; those render the way out but no arrow.
   */
  backTo?: string;
}

/**
 * The one control every signup step was missing: a way out.
 *
 * The onboarding stack is forward-only by design (see the group layout), so a
 * half-finished account — an OAuth sign-up that never chose a role, a profile
 * left mid-form — reopened straight back onto its step with no back arrow, no
 * header and nothing to tap. The only exit was uninstalling the app, which
 * merely cleared the local token. "Leave" gives that same clearing an in-app
 * button: it logs out and returns to the welcome screen, and the account waits
 * untouched on the server for the next sign-in to resume it.
 *
 * Back, when offered, is never the native gesture: it `replace`s to the named
 * step, preserving the no-swipe, forward-only model the layout built.
 */
export default function OnboardingHeader({ backTo }: OnboardingHeaderProps) {
  const { setUser } = useUser();

  const leave = () => {
    Alert.alert(
      "Leave sign-up?",
      "Your account isn't set up yet. You can finish any time by signing in again.",
      [
        { text: "Keep setting up", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: async () => {
            // Clears the local token either way (logoutUser does so in a
            // finally), so a reopen lands on the welcome screen rather than
            // back on this step. setUser(null) also trips the onboarding
            // group's own guard, which redirects out — belt and braces.
            try {
              await logoutUser();
            } finally {
              setUser(null);
              navigateToGuestHome();
            }
          },
        },
      ]
    );
  };

  return (
    <View className="flex-row items-center justify-between px-6 pt-3 pb-1">
      {backTo ? (
        <BackButton fallback={backTo} onPress={() => router.replace(backTo)} />
      ) : (
        <View className="h-10 w-10" />
      )}
      <Pressable
        onPress={leave}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Leave sign-up and return to the welcome screen"
        className="h-10 px-2 items-center justify-center"
      >
        <Text className="text-[15px] font-semibold text-text-secondary">Leave</Text>
      </Pressable>
    </View>
  );
}
