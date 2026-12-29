import {
  BankOrCardAuthorization,
  CheckoutPaymentInitRequest,
  CheckoutPaymentInitResponse,
  HandoverPaymentResponse,
  InitializeResponse,
  PaymentConfig,
  PaymentInit,
  Transaction,
  VerifyPaymentResponse,
} from "../../models/payments";
import { BASE_URL, request } from "../api";
import { unwrapApi } from "../../utils/apiUnwrap";
import { emitBadgeChanged } from "../../utils/badgeEvents";

/** POST /payments/create — card, bank_transfer, wallet (instant when wallet). */
export const createPayment = async (paymentData: PaymentInit): Promise<Transaction> => {
  const body: Record<string, unknown> = {
    order_id: paymentData.order_id,
    currency: paymentData.currency ?? "NGN",
    method: paymentData.method,
    metadata: { platform: "mobile", ...paymentData.metadata },
  };
  if (paymentData.amount != null) body.amount = paymentData.amount;
  if (paymentData.idempotency_key) body.idempotency_key = paymentData.idempotency_key;

  const response = await request<Transaction | { data: Transaction }>(
    `${BASE_URL}/payments/create`,
    { method: "POST", body: JSON.stringify(body) }
  );
  return unwrapApi(response);
};

export const getPaymentDetails = async (paymentId: string): Promise<Transaction> => {
  const response = await request<Transaction | { data: Transaction }>(
    `${BASE_URL}/payments/${paymentId}`,
    { method: "GET" }
  );
  return unwrapApi(response);
};

/** POST /payments/initialize — preferred for Paystack card/bank WebView flow. */
export const initializePayment = async (
  paymentData: PaymentInit
): Promise<InitializeResponse> => {
  const body: Record<string, unknown> = {
    order_id: paymentData.order_id,
    currency: paymentData.currency ?? "NGN",
    method: paymentData.method,
    metadata: { platform: "mobile", ...paymentData.metadata },
  };
  if (paymentData.amount != null) body.amount = paymentData.amount;
  if (paymentData.idempotency_key) body.idempotency_key = paymentData.idempotency_key;

  const response = await request<InitializeResponse | { data: InitializeResponse }>(
    `${BASE_URL}/payments/initialize`,
    { method: "POST", body: JSON.stringify(body) }
  );
  return unwrapApi(response);
};

export const processPayment = async (
  paymentId: string,
  paymentData: BankOrCardAuthorization
): Promise<Transaction> => {
  const response = await request<Transaction | { data: Transaction }>(
    `${BASE_URL}/payments/${paymentId}/process`,
    { method: "POST", body: JSON.stringify(paymentData) }
  );
  return unwrapApi(response);
};

/** POST /payments/checkout/initialize — payment-first checkout: reserves
 * stock and starts payment before any Order exists. The Order is created
 * only once payment succeeds (see verifyPayment's order_id). */
export const initializeCheckoutPayment = async (
  checkoutData: CheckoutPaymentInitRequest
): Promise<CheckoutPaymentInitResponse> => {
  const body: Record<string, unknown> = {
    shipping_address: checkoutData.shipping_address,
    use_saved_address: checkoutData.use_saved_address ?? false,
    platform: checkoutData.platform ?? "mobile",
    reliability_fee_opted_in: checkoutData.reliability_fee_opted_in ?? false,
    fulfilment_preference: checkoutData.fulfilment_preference ?? "auto",
  };
  if (checkoutData.idempotency_key) body.idempotency_key = checkoutData.idempotency_key;

  const response = await request<
    CheckoutPaymentInitResponse | { data: CheckoutPaymentInitResponse }
  >(`${BASE_URL}/payments/checkout/initialize`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return unwrapApi(response);
};

/** GET /payments/config — public; no auth needed. Reveals only the mode,
 * currency and the Paystack *public* key, so the app can pick the escrow vs
 * payment-at-handover flow for whichever server it's pointed at. */
export const getPaymentConfig = async (): Promise<PaymentConfig> => {
  const response = await request<PaymentConfig | { data: PaymentConfig }>(
    `${BASE_URL}/payments/config`,
    { method: "GET" }
  );
  return unwrapApi(response);
};

/** POST /payments/handover/<order_id>/initialize — pay an order whose goods
 * are at the door. The backend refuses (400) until a rider is there with the
 * goods and 409s if the order is already paid. */
export const initializeHandoverPayment = async (
  orderId: string
): Promise<HandoverPaymentResponse> => {
  const response = await request<
    HandoverPaymentResponse | { data: HandoverPaymentResponse }
  >(`${BASE_URL}/payments/handover/${orderId}/initialize`, {
    method: "POST",
    body: JSON.stringify({ platform: "mobile" }),
  });
  return unwrapApi(response);
};

export const verifyPayment = async (
  paymentId: string
): Promise<VerifyPaymentResponse> => {
  const response = await request<
    VerifyPaymentResponse | { data: VerifyPaymentResponse }
  >(`${BASE_URL}/payments/${paymentId}/verify`, { method: "GET" });
  const result = unwrapApi(response);

  // A successful verification is what completes the payment server-side, and
  // completing it empties the cart. Nothing told the app that: every cart
  // mutation emitted, but paying — the one that empties it entirely — did not,
  // so the Orders badge kept counting items the buyer had already bought.
  emitBadgeChanged();

  return result;
};

/** @deprecated Use initializePayment or createPayment instead. */
export const initiatePayment = createPayment;
