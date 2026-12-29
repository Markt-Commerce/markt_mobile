import React from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useBackTo } from "../../../utils/goBack";
import {
  MapPin,
  Truck,
  PackageCheck,
  CheckCircle2,
  Clock,
  XCircle,
} from "lucide-react-native";
import RiderCard from "../../../components/orders/RiderCard";
import OrderProgress from "../../../components/OrderProgress";
import type { DeliveryState } from "../../../models/orders";
import { useOrderTracking } from "../../../hooks/useOrderTracking";
import { hasLiveDeliveryCode, isAwaitingHandoverPayment, usePodCode } from "../../../hooks/usePodCode";
import { useTheme } from "../../../components/themeProvider";
import { useTokens, tokensFor } from "../../../theme/useTokens";
import { formatDateTime } from "../../../utils/datetime";
import BackButton from "../../../components/BackButton";

// Overall-order stage order, used only to compute the progress bar --
// the timeline itself is rendered directly from the backend's entries.

// Item-level words in the buyer's terms (utils/buyerOrderStage): an item is
// "shipped" when a rider picks it up, and "pending" means the seller hasn't
// accepted it yet.
const ITEM_STATUS_LABEL: Record<string, string> = {
  pending: "Waiting for seller",
  processing: "Being prepared",
  shipped: "With the rider",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

/** The rider's logistical status, as the delivery states the journey reads. */
// (Values from markt_python deliveries.models.LogisticalStatus.) A code
// waiting to be scanned is still "on the way" for the buyer: DELIVERED comes
// from the proof of delivery, which the order status already reflects.
const DELIVERY_STATE_FOR_LOGISTICS: Record<string, DeliveryState> = {
  PICKED_UP: "picked_up",
  EN_ROUTE_TO_DROPOFF: "in_transit",
  DELIVERED_PENDING_QR: "in_transit",
  COMPLETED: "delivered",
};

function timelineIcon(status: string, isDark: boolean) {
  const color = tokensFor(isDark).textPrimary;
  if (status === "cancelled") return <XCircle size={16} color={tokensFor(isDark).dangerText} />;
  if (status === "delivered") return <CheckCircle2 size={16} color={color} />;
  if (status === "shipped") return <Truck size={16} color={color} />;
  if (status === "paid") return <PackageCheck size={16} color={color} />;
  return <Clock size={16} color={color} />;
}

export default function TrackOrderScreen() {
  const router = useRouter();
  // Back, or the list this belongs under when there is no history --
  // after paying, and on a notification that opened the app cold.
  const goBack = useBackTo("/(tabs)/orders");
  const { id } = useLocalSearchParams<{ id: string }>();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const t = useTokens();

  // Shared with the order detail screen, and refetched when a delivery
  // push lands -- this screen used to fetch once on mount and then sit
  // there, so a rider who arrived while the buyer was watching changed
  // nothing until they backed out and came in again.
  const { data: tracking, isLoading: loading, isError: error } = useOrderTracking(id);
  const { data: pod } = usePodCode(id);


  const cardClass = `rounded border p-4 bg-surface-raised border-border`;
  const labelClass = `text-sm text-text-secondary`;
  const valueClass = `text-sm text-text-primary`;

  return (
    <SafeAreaView className="flex-1 bg-surface-page">
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 pt-4 pb-2">
        <BackButton fallback={"/(tabs)/orders"} />
        <Text
          className="flex-1 text-center text-lg font-bold -ml-10 text-text-primary"
        >
          Track order
        </Text>
        <View className="w-10" />
      </View>

      {loading ? (
        <View className="flex-1 justify-center items-center py-16">
          <ActivityIndicator size="large" color={t.textPrimary} />
        </View>
      ) : error || !tracking ? (
        <View className="flex-1 justify-center items-center px-6 py-16">
          <Text className="font-semibold text-lg text-center text-text-primary">
            Could not load tracking
          </Text>
          <Text className={`${labelClass} mt-2 text-center`}>Please try again later.</Text>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 20 }}>
          {/* Where it is: the same journey card the order screen shows, so
              the two can't disagree. (This was a percentage bar over its own
              created/paid/shipped/delivered ladder, plus the raw status.) */}
          <View className="px-4">
            <Text className="mb-2 font-bold text-text-primary">
              Order #{tracking.order_number ?? tracking.order_id}
            </Text>
            <OrderProgress
              status={tracking.status}
              deliveryState={
                tracking.delivery?.logistical_status
                  ? DELIVERY_STATE_FOR_LOGISTICS[tracking.delivery.logistical_status] ?? null
                  : null
              }
            />
          </View>

          {/* Timeline */}
          <View className="px-4 mt-4">
            <View className={cardClass}>
              {tracking.timeline.map((s, idx) => {
                const last = idx === tracking.timeline.length - 1;
                return (
                  <View key={`${s.status}-${idx}`} className="flex-row">
                    <View className="items-center mr-3">
                      <View
                        className="h-6 w-6 rounded items-center justify-center bg-surface-sunken"
                      >
                        {timelineIcon(s.status, isDark)}
                      </View>
                      {!last && (
                        <View className="flex-1 w-[2px] bg-border" />
                      )}
                    </View>
                    <View className={`pb-5 ${last ? "pb-0" : ""} flex-1`}>
                      <Text className="text-base font-semibold text-text-primary">
                        {s.label}
                      </Text>
                      {!!s.timestamp && (
                        <Text className={`text-xs mt-1 ${labelClass}`}>
                          {formatDateTime(s.timestamp, { withYear: true })}
                        </Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Per-item status */}
          <View className="px-4 mt-4">
            <View className={cardClass}>
              <Text className="font-bold mb-3 text-text-primary">
                Items ({tracking.items.length})
              </Text>
              {tracking.items.map((item) => (
                <View
                  key={item.id}
                  className={`flex-row items-center justify-between py-2 border-border ${item !== tracking.items[tracking.items.length - 1] ? "border-b" : ""}`}
                >
                  <View className="flex-1 pr-3">
                    <Text className={valueClass} numberOfLines={1}>
                      Item {item.id} · Qty {item.quantity}
                    </Text>
                  </View>
                  <View
                    className="px-2 py-0.5 rounded bg-media"
                  >
                    <Text
                      className="text-[10px] font-bold uppercase tracking-wider text-text-secondary"
                    >
                      {ITEM_STATUS_LABEL[item.status] ?? item.status}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Shipment */}
          {tracking.shipment && (
            <View className="px-4 mt-4">
              <View className={cardClass}>
                <Text className="font-bold mb-2 text-text-primary">
                  Shipment
                </Text>
                {tracking.shipment.carrier && (
                  <View className="flex-row justify-between py-1.5">
                    <Text className={labelClass}>Carrier</Text>
                    <Text className={valueClass}>{tracking.shipment.carrier}</Text>
                  </View>
                )}
                {tracking.shipment.tracking_number && (
                  <View className="flex-row justify-between py-1.5">
                    <Text className={labelClass}>Tracking No.</Text>
                    <Text className={valueClass}>{tracking.shipment.tracking_number}</Text>
                  </View>
                )}
                {tracking.shipment.tracking_url && (
                  <TouchableOpacity
                    onPress={() => Linking.openURL(tracking.shipment!.tracking_url!)}
                    className="mt-2"
                  >
                    <Text className="text-primary text-sm font-semibold">View carrier tracking →</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {/* Rider / delivery assignment */}
          {tracking.delivery && (
            <View className="px-4 mt-4">
              <View className={cardClass}>
                <Text className="font-bold mb-2 text-text-primary">
                  Delivery
                </Text>
                {/* This was a single line reading "picked up". The buyer
                    had no name, no face and no number for the one person
                    about to knock on their door -- while the rider has
                    had all three of theirs since accepting. */}
                <RiderCard delivery={tracking.delivery} />
                {/* Only while there is a code to show. This was
                    unconditional, so a delivered order still invited the
                    buyer into a screen whose code had already been used. */}
                {(hasLiveDeliveryCode(pod) || isAwaitingHandoverPayment(pod)) && (
                  <TouchableOpacity
                    onPress={() => router.push(`/orders/pod/${tracking.order_id}` as any)}
                    className="mt-3"
                  >
                    <Text className="text-primary text-sm font-semibold">
                      {isAwaitingHandoverPayment(pod)
                        ? "Pay for your order →"
                        : "View my delivery code →"}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {/* Shipping address */}
          {tracking.shipping_address && (
            <View className="px-4 mt-4">
              <View className={cardClass}>
                <View className="flex-row items-center gap-2 mb-2">
                  <MapPin size={16} color={t.textSecondary} />
                  <Text className="font-bold text-text-primary">
                    Delivery address
                  </Text>
                </View>
                <Text className={valueClass}>
                  {[
                    tracking.shipping_address.recipient_name,
                    tracking.shipping_address.street_address,
                    tracking.shipping_address.city,
                    tracking.shipping_address.state,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </Text>
              </View>
            </View>
          )}

          <View className="h-6" />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
