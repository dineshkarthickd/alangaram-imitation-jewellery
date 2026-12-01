export const PAYMENT_TIMEOUT_MS = 30 * 60 * 1000;

export const getOrderAgeMs = (order: any): number => {
  const now = Date.now();
  if (order?.createdAt?.toMillis) {
    return now - order.createdAt.toMillis();
  }
  if (typeof order?.createdAt?.toDate === 'function') {
    return now - order.createdAt.toDate().getTime();
  }
  if (order?.createdAt?.seconds) {
    return now - order.createdAt.seconds * 1000;
  }
  if (order?.createdAt) {
    const t = new Date(order.createdAt).getTime();
    if (!isNaN(t)) return now - t;
  }
  return 0;
};

export const isPaymentNotCompleted = (order: any): boolean => {
  if (!order) return false;
  const isUnpaid = !order.transactionId;
  const isPendingOrFailed = ['Pending Payment', 'Payment Cancelled', 'Payment Failed', 'Payment Timeout'].includes(order.status);
  if (!isUnpaid || !isPendingOrFailed) return false;
  return getOrderAgeMs(order) > PAYMENT_TIMEOUT_MS;
};

export const isExpiredUnpaidOrder = (order: any): boolean => {
  if (!isPaymentNotCompleted(order)) return false;
  return getOrderAgeMs(order) > 7 * 24 * 60 * 60 * 1000;
};
