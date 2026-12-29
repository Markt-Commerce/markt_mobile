/**
 * Wallet — balance, funding, transaction history and withdrawals.
 *
 * The wallet ledger already backed checkout ("pay from wallet"), seller
 * settlement and refunds, but the only thing the app ever read was the balance
 * on the checkout payment-method screen. This is the screen that actually
 * exposes it.
 */

import React, { useCallback, useMemo, useState } from "react";
import { useBackTo } from "../../utils/goBack";
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Plus, Wallet } from "lucide-react-native";
import { SettingsSection } from "../../components/SettingsList";
import { useTheme } from "../../components/themeProvider";
import { useTokens, tokensFor } from "../../theme/useTokens";
import { useAndroidKeyboardPadding } from "../../hooks/useKeyboardOverlap";
import { usePaymentConfig } from "../../hooks/usePaymentConfig";
import { useToast } from "../../components/ToastProvider";
import { formatNaira } from "../../utils/formatCurrency";
import { friendlyErrorMessage } from "../../utils/errorMessages";
import { formatDate, parseServerDate } from "../../utils/datetime";
import {
  getWallet,
  getWalletTransactions,
  initializeWalletTopUp,
  requestWithdrawal,
  MIN_TOPUP_AMOUNT,
  MIN_WITHDRAWAL_AMOUNT,
  type WalletTransaction,
} from "../../services/sections/wallet";

const PER_PAGE = 20;

/** Ledger reference types are snake_case enum values; these are the labels. */
const REFERENCE_LABELS: Record<string, string> = {
  order_settlement: "Sale settled",
  order_refund: "Refund",
  order_payment: "Order payment",
  wallet_topup: "Wallet top-up",
  withdrawal: "Withdrawal",
  adjustment: "Adjustment",
};

function TransactionRow({
  tx,
  isDark,
}: {
  tx: WalletTransaction;
  isDark: boolean;
}) {
  const isCredit = tx.type === "credit";
  const label = REFERENCE_LABELS[tx.reference_type] ?? tx.reference_type;
  const date = parseServerDate(tx.created_at);

  return (
    <View
      className="flex-row items-center px-6 py-4 border-b border-border-strong"
    >
      <View
        className="w-10 h-10 rounded items-center justify-center mr-3 bg-surface-sunken"
      >
        {isCredit ? (
          <ArrowDownLeft size={18} color={tokensFor(isDark).successText} strokeWidth={1.8} />
        ) : (
          <ArrowUpRight size={18} color={tokensFor(isDark).primaryText} strokeWidth={1.8} />
        )}
      </View>
      <View className="flex-1 pr-3">
        <Text
          className="font-semibold text-[15px] text-text-primary"
          numberOfLines={1}
        >
          {label}
        </Text>
        <Text
          className="text-[12px] mt-0.5 text-text-secondary"
          numberOfLines={1}
        >
          {tx.description ??
            (date ? formatDate(date, { withYear: true }) : tx.reference_id)}
        </Text>
      </View>
      <View className="items-end">
        <Text
          className={`font-bold text-[15px] ${isCredit ? "text-success-text" : "text-text-primary"}`}
        >
          {isCredit ? "+" : "−"}
          {formatNaira(tx.amount)}
        </Text>
        <Text className="text-[11px] mt-0.5 text-text-secondary">
          {formatNaira(tx.balance_after)}
        </Text>
      </View>
    </View>
  );
}

export default function WalletScreen() {
  const router = useRouter();
  const goBack = useBackTo("/(tabs)/profile");
  const { show } = useToast();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const t = useTokens();
  // The fund/withdraw sheets' KeyboardAvoidingViews only act on iOS; this is
  // Android's share. A Modal is its own window with no SafeAreaView around it.
  const androidKeyboardPad = useAndroidKeyboardPadding(false);

  const [balance, setBalance] = useState<number | null>(null);
  const [currency, setCurrency] = useState("NGN");
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Payment-at-handover: the server refuses wallet top-ups (Markt no longer
  // holds customer funds), so the "Add"/"Fund" entry points are hidden.
  // Withdrawals stay, to let any legacy balance be drained.
  const { paymentAtHandover } = usePaymentConfig();

  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState("");
  const [startingTopUp, setStartingTopUp] = useState(false);

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);

  const load = useCallback(
    async (opts: { refresh?: boolean } = {}) => {
      if (opts.refresh) setRefreshing(true);
      try {
        const [wallet, history] = await Promise.all([
          getWallet(),
          getWalletTransactions(1, PER_PAGE),
        ]);
        setBalance(wallet.available_balance);
        setCurrency(wallet.currency);
        setTransactions(history.transactions);
        setPage(1);
        setTotalPages(history.pagination.total_pages || 1);
      } catch (e) {
        if ((e as { status?: number })?.status !== 401) {
          show({
            variant: "error",
            title: "Could not load wallet",
            message: friendlyErrorMessage(e, "Pull down to try again."),
          });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [show]
  );

  // Re-read on focus so returning from the top-up webview shows the new
  // balance without the user having to pull to refresh.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const loadMore = useCallback(async () => {
    if (loadingMore || refreshing || page >= totalPages) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const history = await getWalletTransactions(next, PER_PAGE);
      const seen = new Set(transactions.map((t) => t.id));
      setTransactions((prev) => [
        ...prev,
        ...history.transactions.filter((t) => !seen.has(t.id)),
      ]);
      setPage(next);
      setTotalPages(history.pagination.total_pages || next);
    } catch {
      // Silent: the list already has content and the footer stops spinning.
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, refreshing, page, totalPages, transactions]);

  const handleStartTopUp = async () => {
    const amount = Number(topUpAmount);
    if (!Number.isFinite(amount) || amount < MIN_TOPUP_AMOUNT) {
      show({
        variant: "error",
        title: "Amount too low",
        message: `Minimum top-up is ${formatNaira(MIN_TOPUP_AMOUNT)}.`,
      });
      return;
    }
    setStartingTopUp(true);
    try {
      const init = await initializeWalletTopUp({ amount, platform: "mobile" });
      setTopUpOpen(false);
      setTopUpAmount("");
      router.push({
        pathname: "/wallet/topup",
        params: {
          authorization_url: init.authorization_url,
          topup_id: init.topup_id,
        },
      });
    } catch (e) {
      show({
        variant: "error",
        title: "Could not start top-up",
        message: friendlyErrorMessage(e, "Please try again."),
      });
    } finally {
      setStartingTopUp(false);
    }
  };

  const handleWithdraw = async () => {
    const amount = Number(withdrawAmount);
    // The minimum exists so a transfer fee is not spent moving a trivial
    // amount, but it must never strand money: a shared-delivery saving is a
    // couple of hundred naira, and a buyer who chose the wallet was told they
    // could take it out whenever. So a balance under the minimum can always
    // be withdrawn -- in one go, which is what stops a big balance being
    // drained a naira at a time. Mirrors WalletService.request_withdrawal.
    const wholeSmallBalance =
      balance != null && balance < MIN_WITHDRAWAL_AMOUNT && amount === balance;
    if (!Number.isFinite(amount) || amount <= 0) {
      show({
        variant: "error",
        title: "Enter an amount",
        message: "How much would you like to withdraw?",
      });
      return;
    }
    if (amount < MIN_WITHDRAWAL_AMOUNT && !wholeSmallBalance) {
      show({
        variant: "error",
        title: "Amount too low",
        message:
          `Withdraw at least ${formatNaira(MIN_WITHDRAWAL_AMOUNT)}, or take ` +
          `out your whole balance at once.`,
      });
      return;
    }
    if (balance != null && amount > balance) {
      show({
        variant: "error",
        title: "Insufficient balance",
        message: `You have ${formatNaira(balance)} available.`,
      });
      return;
    }
    if (!bankCode.trim() || !accountNumber.trim() || !accountName.trim()) {
      show({
        variant: "error",
        title: "Missing bank details",
        message: "Bank code, account number and account name are all required.",
      });
      return;
    }
    setWithdrawing(true);
    try {
      await requestWithdrawal({
        amount,
        bank_code: bankCode.trim(),
        account_number: accountNumber.trim(),
        account_name: accountName.trim(),
      });
      setWithdrawOpen(false);
      setWithdrawAmount("");
      show({
        variant: "success",
        title: "Withdrawal requested",
        message: "We're sending it to your bank. This can take a few minutes.",
      });
      load();
    } catch (e) {
      show({
        variant: "error",
        title: "Withdrawal failed",
        message: friendlyErrorMessage(e, "Please check your details and try again."),
      });
    } finally {
      setWithdrawing(false);
    }
  };

  // Anything at all can be withdrawn: over the minimum normally, or a small
  // balance taken out whole.
  const canWithdraw = (balance ?? 0) > 0;

  const inputClass = `h-14 rounded border px-4 text-[15px] mb-4 bg-surface-raised border-border text-text-primary`;
  const placeholderColor = t.textMuted;

  // A wallet should feel like a wallet, not another settings list. The balance
  // sits on a coloured ground that runs to the top of the screen, the way
  // banking apps do it, and the list of activity reads underneath as an
  // ordinary grouped section -- same language as Settings and Profile.
  const header = useMemo(
    () => (
      <>
        <View className="bg-primary-fill px-5 pb-7">
          <View className="flex-row items-center justify-between h-12">
            <TouchableOpacity
              onPress={goBack}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <ArrowLeft size={22} color={t.textOnPrimary} />
            </TouchableOpacity>
            <Text className="text-white text-[17px] font-bold">Wallet</Text>
            {paymentAtHandover ? (
              <View className="w-10" />
            ) : (
              <TouchableOpacity
                onPress={() => setTopUpOpen(true)}
                className="flex-row items-center"
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Add money to wallet"
              >
                <Plus size={18} color={t.textOnPrimary} strokeWidth={2.4} />
                <Text className="text-white text-[14px] font-semibold ml-1">Add</Text>
              </TouchableOpacity>
            )}
          </View>

          <View className="items-center mt-6">
            <Text className="text-white/70 text-[13px] font-medium">
              Available balance · {currency}
            </Text>
            {balance == null ? (
              <ActivityIndicator size="small" color={t.textOnPrimary} className="mt-3" />
            ) : (
              <Text className="text-white text-[38px] font-bold mt-1.5">
                {formatNaira(balance)}
              </Text>
            )}
          </View>

          <View className="flex-row gap-3 mt-6">
            {!paymentAtHandover && (
              <TouchableOpacity
                onPress={() => setTopUpOpen(true)}
                activeOpacity={0.85}
                className="flex-1 h-12 rounded-xl bg-white items-center justify-center flex-row"
                accessibilityRole="button"
                accessibilityLabel="Fund wallet"
              >
                <Plus size={17} color={t.primaryText} strokeWidth={2.4} />
                <Text className="text-primary font-bold text-[14px] ml-1.5">Fund</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => setWithdrawOpen(true)}
              disabled={!canWithdraw}
              activeOpacity={0.85}
              className={`flex-1 h-12 rounded-xl items-center justify-center flex-row bg-white/20 ${
                canWithdraw ? "" : "opacity-50"
              }`}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canWithdraw }}
              accessibilityLabel="Withdraw to bank account"
            >
              <ArrowUpRight size={17} color={t.textOnPrimary} strokeWidth={2.4} />
              <Text className="text-white font-bold text-[14px] ml-1.5">Withdraw</Text>
            </TouchableOpacity>
          </View>
        </View>

        <SettingsSection title="Activity" />
      </>
    ),
    [balance, currency, isDark, canWithdraw, router, paymentAtHandover]
  );

  return (
    <SafeAreaView
      className="flex-1 bg-primary"
      edges={["top", "left", "right"]}
    >

      <FlatList
        data={transactions}
        keyExtractor={(tx) => String(tx.id)}
        renderItem={({ item }) => <TransactionRow tx={item} isDark={isDark} />}
        ListHeaderComponent={header}
        className={"bg-surface-raised"}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshing={refreshing}
        onRefresh={() => load({ refresh: true })}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          loadingMore ? (
            <View className="py-6 items-center">
              <ActivityIndicator size="small" color={t.primaryText} />
            </View>
          ) : (
            <View className="h-10" />
          )
        }
        ListEmptyComponent={
          loading ? (
            <View className="py-12 items-center">
              <ActivityIndicator size="small" color={t.primaryText} />
            </View>
          ) : (
            <View className="px-6 py-12 items-center">
              <Text
                className="text-[15px] text-center text-text-secondary"
              >
                No wallet activity yet. Fund your wallet to pay for orders
                instantly.
              </Text>
            </View>
          )
        }
      />

      {/* Fund */}
      <Modal
        visible={topUpOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTopUpOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 justify-end"
          style={{ backgroundColor: "rgba(0,0,0,0.5)", paddingBottom: androidKeyboardPad }}
        >
          <View className="rounded-t-2xl p-6 bg-surface-raised">
            <Text className="text-lg font-bold mb-1 text-text-primary">
              Fund wallet
            </Text>
            <Text className="text-[13px] mb-5 text-text-secondary">
              Minimum {formatNaira(MIN_TOPUP_AMOUNT)}. You'll complete payment with
              Paystack.
            </Text>
            <TextInput
              value={topUpAmount}
              onChangeText={setTopUpAmount}
              keyboardType="numeric"
              placeholder="Amount"
              placeholderTextColor={placeholderColor}
              className={inputClass}
              accessibilityLabel="Top-up amount"
            />
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setTopUpOpen(false)}
                className="flex-1 h-14 rounded items-center justify-center border border-border-strong"
                accessibilityRole="button"
              >
                <Text
                  className="font-bold text-xs tracking-[2px] uppercase text-text-primary"
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleStartTopUp}
                disabled={startingTopUp}
                className="flex-1 h-14 rounded bg-primary-fill items-center justify-center"
                accessibilityRole="button"
              >
                {startingTopUp ? (
                  <ActivityIndicator size="small" color={t.textOnPrimary} />
                ) : (
                  <Text className="text-white font-bold text-xs tracking-[2px] uppercase">
                    Continue
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Withdraw */}
      <Modal
        visible={withdrawOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setWithdrawOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 justify-end"
          style={{ backgroundColor: "rgba(0,0,0,0.5)", paddingBottom: androidKeyboardPad }}
        >
          <View className="rounded-t-2xl p-6 bg-surface-raised">
            <Text className="text-lg font-bold mb-1 text-text-primary">
              Withdraw to bank
            </Text>
            <Text className="text-[13px] mb-5 text-text-secondary">
              {balance != null && balance < MIN_WITHDRAWAL_AMOUNT
                ? `Take out your whole ${formatNaira(balance)} balance — no minimum.`
                : `Minimum ${formatNaira(MIN_WITHDRAWAL_AMOUNT)}. Available ${formatNaira(balance ?? 0)}.`}
            </Text>
            <TextInput
              value={withdrawAmount}
              onChangeText={setWithdrawAmount}
              keyboardType="numeric"
              placeholder="Amount"
              placeholderTextColor={placeholderColor}
              className={inputClass}
              accessibilityLabel="Withdrawal amount"
            />
            <TextInput
              value={accountNumber}
              onChangeText={setAccountNumber}
              keyboardType="number-pad"
              placeholder="Account number"
              placeholderTextColor={placeholderColor}
              className={inputClass}
              accessibilityLabel="Bank account number"
            />
            <TextInput
              value={bankCode}
              onChangeText={setBankCode}
              keyboardType="number-pad"
              placeholder="Bank code (e.g. 058)"
              placeholderTextColor={placeholderColor}
              className={inputClass}
              accessibilityLabel="Bank code"
            />
            <TextInput
              value={accountName}
              onChangeText={setAccountName}
              placeholder="Account name"
              placeholderTextColor={placeholderColor}
              className={inputClass}
              accessibilityLabel="Bank account name"
            />
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setWithdrawOpen(false)}
                className="flex-1 h-14 rounded items-center justify-center border border-border-strong"
                accessibilityRole="button"
              >
                <Text
                  className="font-bold text-xs tracking-[2px] uppercase text-text-primary"
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleWithdraw}
                disabled={withdrawing}
                className="flex-1 h-14 rounded bg-primary-fill items-center justify-center"
                accessibilityRole="button"
              >
                {withdrawing ? (
                  <ActivityIndicator size="small" color={t.textOnPrimary} />
                ) : (
                  <Text className="text-white font-bold text-xs tracking-[2px] uppercase">
                    Withdraw
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
