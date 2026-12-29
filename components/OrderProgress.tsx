import React from "react";
import { View, Text } from "react-native";
import { Check, CreditCard, Home, Package, Truck } from "lucide-react-native";
import { useTokens } from "../theme/useTokens";
import { formatStatus } from "../utils/formatStatus";
import type { DeliveryState } from "../models/orders";
import {
  BUYER_STAGE_HINT,
  BUYER_STAGE_LABEL,
  BUYER_STEPS,
  buyerStage,
  buyerStepIndex,
} from "../utils/buyerOrderStage";

/**
 * Where an order has got to, drawn as a journey.
 *
 * The previous version was four flat bars with labels underneath. Bars are
 * fine for "how far along", but an order isn't a percentage — each step is a
 * distinct thing that either happened or hasn't, and the buyer's real question
 * is which one is happening *now*. Discs carry that: a completed step is
 * ticked and closed, the current one is ringed and holds its own icon, and the
 * ones ahead are outlines. State is encoded in shape as well as colour, so it
 * survives being read quickly or by someone who can't separate the hues.
 *
 * Green for done and the brand orange for "you are here" is deliberate: it
 * keeps two different questions ("is this finished?" / "what's happening?")
 * on two different channels.
 */

// Steps, labels and the status → step mapping live in utils/buyerOrderStage,
// shared with the Orders list and the tracking screen so they can't disagree.
const STEP_ICONS: Record<string, React.ElementType> = {
  paid: CreditCard,
  preparing: Package,
  on_the_way: Truck,
  delivered: Home,
};
const STEPS = BUYER_STEPS.map((s) => ({ ...s, Icon: STEP_ICONS[s.key] }));

const DISC = 34;

export default function OrderProgress({
  status,
  deliveryState,
  hint,
}: {
  status?: string;
  /** The rider's state, when the order has a delivery: a pickup can land
   *  before the order status rolls up to shipped. */
  deliveryState?: DeliveryState | null;
  /** Overrides the derived line when the caller knows something better. */
  hint?: string;
}) {
  const t = useTokens();
  const stage = buyerStage(status, deliveryState);

  if (buyerStepIndex(stage) < 0) {
    return (
      <View className="rounded-2xl p-4 mb-3 bg-danger-muted">
        <Text className="text-danger-text text-[11px] font-bold uppercase tracking-[1.5px]">
          Status
        </Text>
        <Text className="text-danger-text text-[20px] font-bold mt-1">
          {formatStatus(status)}
        </Text>
      </View>
    );
  }

  const current = buyerStepIndex(stage);
  const subtitle = hint ?? BUYER_STAGE_HINT[stage];

  return (
    <View className="rounded-2xl border border-border bg-surface-raised p-4 mb-3">
      <Text className="text-[11px] font-bold uppercase tracking-[1.5px] text-text-muted">
        Status
      </Text>
      <Text className="text-[22px] font-bold mt-1 text-text-primary">
        {BUYER_STAGE_LABEL[stage]}
      </Text>
      {subtitle ? (
        <Text className="text-[13px] mt-1 text-text-secondary">{subtitle}</Text>
      ) : null}

      <View
        className="flex-row items-start mt-4"
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: STEPS.length, now: current }}
        accessibilityLabel={`Step ${Math.min(current + 1, STEPS.length)} of ${STEPS.length}: ${
          STEPS[Math.min(current, STEPS.length - 1)].label
        }`}
      >
        {STEPS.map((step, i) => {
          const done = i < current;
          const isCurrent = i === current;
          const Icon = step.Icon;

          return (
            <React.Fragment key={step.key}>
              <View className="items-center" style={{ width: DISC + 34 }}>
                <View
                  className="items-center justify-center rounded-full"
                  style={{
                    width: DISC,
                    height: DISC,
                    backgroundColor: done
                      ? t.successFill
                      : isCurrent
                        ? t.primaryMuted
                        : "transparent",
                    borderWidth: done ? 0 : 2,
                    borderColor: isCurrent ? t.primary : t.border,
                  }}
                >
                  {done ? (
                    <Check size={17} color={t.onSuccessFill} strokeWidth={3} />
                  ) : (
                    <Icon
                      size={16}
                      color={isCurrent ? t.primaryText : t.textMuted}
                      strokeWidth={isCurrent ? 2.4 : 1.8}
                    />
                  )}
                </View>
                <Text
                  className={`text-[11px] mt-1.5 text-center ${
                    isCurrent
                      ? "font-bold text-primary-text"
                      : done
                        ? "text-text-primary"
                        : "text-text-muted"
                  }`}
                  numberOfLines={1}
                >
                  {step.label}
                </Text>
              </View>

              {i < STEPS.length - 1 ? (
                <View
                  className="flex-1 rounded-full"
                  style={{
                    height: 2,
                    marginTop: DISC / 2 - 1,
                    backgroundColor: i < current - 1 ? t.successFill : t.border,
                  }}
                />
              ) : null}
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );
}
