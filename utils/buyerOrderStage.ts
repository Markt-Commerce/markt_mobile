/**
 * Where a buyer's order is, in the buyer's words — the one source every
 * buyer-facing place (Orders list, order detail, tracking) reads from.
 *
 * They used to disagree. The list printed the raw status ("Ready for
 * delivery", "Shipped"), the detail drew Paid · Processing · Shipped ·
 * Delivered and put `ready_for_delivery` on Shipped as "packed, waiting to be
 * picked up", and the delivery tracker below it said "Rider requested". None
 * of that matched what the backend does:
 *
 *   pending_payment     checkout, not paid
 *   ready_for_delivery  paid — the seller has NOT started (set at payment)
 *   processing          the seller accepted the item and is preparing it
 *   shipped             a rider picked it up (pickup moves items to shipped)
 *   delivered           the proof-of-delivery code was confirmed
 *
 * "Shipped" is never a separate thing a buyer waits for: on Markt it *is*
 * the rider having the parcel. So the buyer sees four steps — Paid ·
 * Preparing · On the way · Delivered — and the rider's own state, when we
 * have it, can move an order forward (a pickup can land before the order
 * status rolls up).
 */
import type { DeliveryState } from "../models/orders";

export type BuyerStage =
  | "awaiting_payment"
  | "awaiting_seller"
  | "preparing"
  | "on_the_way"
  | "delivered"
  | "cancelled"
  | "returned"
  | "failed";

export const BUYER_STEPS = [
  { key: "paid", label: "Paid" },
  { key: "preparing", label: "Preparing" },
  { key: "on_the_way", label: "On the way" },
  { key: "delivered", label: "Delivered" },
] as const;

const STAGE_FOR_STATUS: Record<string, BuyerStage> = {
  pending_payment: "awaiting_payment",
  pending: "awaiting_payment",
  ready_for_delivery: "awaiting_seller",
  paid: "awaiting_seller",
  confirmed: "awaiting_seller",
  processing: "preparing",
  shipped: "on_the_way",
  in_transit: "on_the_way",
  delivered: "delivered",
  completed: "delivered",
  cancelled: "cancelled",
  refunded: "cancelled",
  returned: "returned",
  failed: "failed",
};

const RANK: Record<BuyerStage, number> = {
  awaiting_payment: 0,
  awaiting_seller: 1,
  preparing: 2,
  on_the_way: 3,
  delivered: 4,
  cancelled: -1,
  returned: -1,
  failed: -1,
};

/** The rider's state, where it says more than the order status does. */
const STAGE_FOR_DELIVERY: Partial<Record<DeliveryState, BuyerStage>> = {
  picked_up: "on_the_way",
  in_transit: "on_the_way",
  delivered: "delivered",
};

export function buyerStage(status?: string | null, deliveryState?: DeliveryState | null): BuyerStage {
  const fromStatus = STAGE_FOR_STATUS[String(status ?? "").toLowerCase()] ?? "awaiting_seller";
  if (RANK[fromStatus] < 0) return fromStatus; // endings win
  const fromDelivery = deliveryState ? STAGE_FOR_DELIVERY[deliveryState] : undefined;
  return fromDelivery && RANK[fromDelivery] > RANK[fromStatus] ? fromDelivery : fromStatus;
}

export const BUYER_STAGE_LABEL: Record<BuyerStage, string> = {
  awaiting_payment: "Awaiting payment",
  awaiting_seller: "Waiting for seller",
  preparing: "Being prepared",
  on_the_way: "On the way",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
  failed: "Failed",
};

export const BUYER_STAGE_HINT: Partial<Record<BuyerStage, string>> = {
  awaiting_payment: "Waiting for payment to confirm",
  awaiting_seller: "Paid — waiting for the seller to accept",
  preparing: "The seller is getting your order ready",
  on_the_way: "A rider has it and is heading to you",
  delivered: "Delivered — thanks for shopping with Markt",
};

/**
 * Which of BUYER_STEPS is happening now; everything before it is done.
 * 4 means the journey is over (all ticked). Endings return -1.
 */
export function buyerStepIndex(stage: BuyerStage): number {
  switch (stage) {
    case "awaiting_payment":
      return 0;
    case "awaiting_seller":
    case "preparing":
      return 1;
    case "on_the_way":
      return 2;
    case "delivered":
      return 4;
    default:
      return -1;
  }
}

/** Tone for the status chip on the Orders list. */
export function buyerStageTone(stage: BuyerStage): "positive" | "attention" | "negative" | "neutral" {
  if (stage === "delivered") return "positive";
  if (stage === "cancelled" || stage === "failed" || stage === "returned") return "negative";
  if (stage === "awaiting_payment") return "attention";
  return "neutral";
}
