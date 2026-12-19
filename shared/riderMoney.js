// Money between HOKADA and one rider, in whole naira.
//
//   earned        80% of the fee on every delivered job (set by the database),
//                 plus cancellation fees on jobs the customer cancelled
//   paidOut       payouts HOKADA has recorded
//   groceryHeld   grocery money the rider still holds from finished errands:
//                 money sent minus the receipt total, minus anything returned.
//                 Negative means the rider topped up with their own money.
//   floatInUse    grocery money sent for errands still in progress
//   netToPay      what HOKADA should pay now (negative: the rider owes HOKADA)

const SETTLED_ERRAND_STATUSES = new Set(["delivered", "cancelled"]);

function naira(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function computeRiderBalance({ deliveries = [], payments = [] }) {
  let earned = 0;
  let groceryLeftover = 0;
  let floatInUse = 0;

  for (const delivery of deliveries) {
    if (delivery.status === "delivered" || delivery.status === "cancelled") {
      earned += naira(delivery.rider_earnings);
    }
    if (delivery.delivery_kind !== "errand") continue;

    const sent = naira(delivery.float_sent);
    if (SETTLED_ERRAND_STATUSES.has(delivery.status)) {
      groceryLeftover += sent - naira(delivery.goods_spent);
    } else {
      floatInUse += sent;
    }
  }

  let paidOut = 0;
  let floatReturned = 0;
  for (const payment of payments) {
    if (payment.kind === "payout") paidOut += naira(payment.amount);
    if (payment.kind === "float_returned") floatReturned += naira(payment.amount);
    // HOKADA paid the rider back for groceries bought with their own money.
    if (payment.kind === "grocery_reimbursed") floatReturned -= naira(payment.amount);
  }

  const round = (value) => Math.round(value * 100) / 100;
  const owedEarnings = round(earned - paidOut);
  const groceryHeld = round(groceryLeftover - floatReturned);

  return {
    earned: round(earned),
    paidOut: round(paidOut),
    owedEarnings,
    groceryHeld,
    floatInUse: round(floatInUse),
    netToPay: round(owedEarnings - groceryHeld),
  };
}
