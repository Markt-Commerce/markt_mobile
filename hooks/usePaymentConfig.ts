import { useQuery } from "@tanstack/react-query";

import { PaymentConfig } from "../models/payments";
import { getPaymentConfig } from "../services/sections/payments";

export function paymentConfigKey() {
  return ["payment-config"] as const;
}

/** How the server this build is pointed at takes payment.
 *
 *  One app build runs against either server: the test server is on
 *  payment-at-handover (the model Paystack approved for live), the live
 *  server stays on escrow until the flip. Screens that differ between the two
 *  -- checkout, the delivery code, wallet top-up -- read this to choose.
 *
 *  Treated as escrow until proven otherwise: `payment_at_handover` is only
 *  ever true once the server actually says so, so a failed/pending fetch never
 *  flips a live (escrow) build into the handover flow by mistake.
 */
export function usePaymentConfig() {
  const query = useQuery<PaymentConfig>({
    queryKey: paymentConfigKey(),
    queryFn: getPaymentConfig,
    // Server-wide and effectively static for a session; no need to refetch it.
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    retry: 1,
  });

  return {
    ...query,
    paymentAtHandover: query.data?.payment_at_handover === true,
  };
}
