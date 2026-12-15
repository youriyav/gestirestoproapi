/**
 * Normalises an order/sale line name the same way the mobile app does before
 * sending it: trimmed, inner whitespace collapsed. Custom (off-menu) lines are
 * grouped by name + price, so " Coca  " and "Coca" must end up identical.
 * Non-string values are returned as-is for the validators to reject.
 */
export function normalizeLineName({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
}
