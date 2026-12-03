// Reads the subscription and payment ids off a Stripe Invoice, for both the
// older invoice shape and the one in API versions from 2025-03-31 ("basil")
// onwards, which our webhook endpoint uses (2026-07-29):
//   - subscription: invoice.subscription (old) ->
//       invoice.parent.subscription_details.subscription (new), also on each
//       line at lines.data[].parent.subscription_item_details.subscription
//   - payment: invoice.charge / invoice.payment_intent (old) ->
//       invoice.payments.data[].payment.{payment_intent,charge} (new). The
//       payments list isn't in webhook payloads unless expanded, so
//       server.js falls back to listing them from the API
//       (stripeClient.findInvoicePaymentId).
// Any of these can be a plain id string or an expanded object.

function idOf(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof value.id === 'string') return value.id;
  return null;
}

function subscriptionIdFromInvoice(invoice) {
  if (!invoice) return null;
  const fromLine = (invoice.lines?.data || [])
    .map((line) => idOf(line?.parent?.subscription_item_details?.subscription) || idOf(line?.subscription))
    .find(Boolean);
  return (
    idOf(invoice.subscription) ||
    idOf(invoice.parent?.subscription_details?.subscription) ||
    fromLine ||
    null
  );
}

// The charge or payment intent behind a paid InvoicePayment entry.
function paymentIdFromInvoicePayment(invoicePayment) {
  const payment = invoicePayment && invoicePayment.payment;
  if (!payment) return null;
  return idOf(payment.payment_intent) || idOf(payment.charge) || null;
}

function paymentIdFromInvoice(invoice) {
  if (!invoice) return null;
  const payments = invoice.payments?.data || [];
  const paid = payments.find((p) => p && p.status === 'paid') || payments[0];
  return paymentIdFromInvoicePayment(paid) || idOf(invoice.charge) || idOf(invoice.payment_intent) || null;
}

module.exports = { subscriptionIdFromInvoice, paymentIdFromInvoice, paymentIdFromInvoicePayment };
