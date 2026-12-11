import { cashInvoiceFields } from "./catalog";
import { decimalPattern, displayFormDate, parseFormDate } from "./field-validation";

export type CashInvoice = Record<string, string>;
export const cashInvoiceLimit = 100;

export function hasCashInvoiceData(row: CashInvoice) {
  return cashInvoiceFields.some(({key}) => row[key]?.trim());
}

export function readCashInvoices(data: Record<string, unknown>): CashInvoice[] {
  if (Array.isArray(data.invoices)) return data.invoices;
  const legacy = Object.fromEntries(cashInvoiceFields.map(({key}) =>
    [key, typeof data[key] === "string" ? data[key] : ""]));
  return hasCashInvoiceData(legacy) ? [legacy] : [];
}

export function parseCashInvoiceDate(value: string) {
  return parseFormDate(value.trim().replaceAll(".", "/"));
}

export function displayCashInvoiceDate(value: string) {
  return displayFormDate(parseCashInvoiceDate(value) ?? value);
}

export function displayCashInvoice(row: CashInvoice): CashInvoice {
  return Object.fromEntries(cashInvoiceFields.map(({key,type})=>{
    const value = row[key] ?? "";
    return [key, type==="date" ? displayCashInvoiceDate(value) : value];
  }));
}

export function cashInvoiceTotals(rows: CashInvoice[]) {
  const invoices = rows.filter(hasCashInvoiceData);
  const quantities = new Map<string, {unit: string; thousandths: number}>();
  let measured = 0;
  let invoiceCents = 0;
  let expCents = 0;
  let invoicesWithValue = 0;
  for (const row of invoices) {
    const invoice = row.invoiceValue?.trim() ?? "";
    const exp = row.expValue?.trim() ?? "";
    if (decimalPattern.test(invoice)) {
      invoiceCents += Math.round(Number(invoice) * 100);
      invoicesWithValue++;
    }
    if (decimalPattern.test(exp)) expCents += Math.round(Number(exp) * 100);
    const quantity = /^(\d{1,9}(?:\.\d{1,3})?)\s+(.+)$/u.exec(row.invoiceQuantity?.trim() ?? "");
    if (quantity) {
      const [,amount,unit] = quantity;
      const key = unit.toLowerCase();
      const total = quantities.get(key) ?? {unit, thousandths: 0};
      total.thousandths += Math.round(Number(amount) * 1000);
      quantities.set(key, total);
      measured++;
    }
  }
  return {
    count: invoices.length, invoiceCents, expCents,
    quantity: Array.from(quantities.values(), ({unit,thousandths}) => `${thousandths / 1000} ${unit}`).join(", "),
    completeQuantity: !!invoices.length && measured === invoices.length,
    completeValue: !!invoices.length && invoicesWithValue === invoices.length,
  };
}

export function cashInvoiceMoney(cents: number) {
  return (cents / 100).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
}

export function parseCashInvoicePaste(source: string) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n").filter(line => line.trim());
  if (lines[0]?.split("\t").map(value => value.trim().toLowerCase()).join("\t") ===
    cashInvoiceFields.map(field => field.label.toLowerCase()).join("\t")) lines.shift();
  if (!lines.length) return {rows: [], error: "Paste at least one invoice row."};
  if (lines.length > cashInvoiceLimit) return {rows: [], error: `Paste up to ${cashInvoiceLimit} invoice rows.`};
  const rows: CashInvoice[] = [];
  for (const [index,line] of lines.entries()) {
    const cells = line.split("\t");
    if (cells.length > cashInvoiceFields.length) {
      return {rows: [], error: `Row ${index + 1} has extra columns. Check the column order and paste again.`};
    }
    rows.push(Object.fromEntries(cashInvoiceFields.map(({key,type}, column) => {
      const value = cells[column]?.trim() ?? "";
      if (type === "date") return [key, parseCashInvoiceDate(value) ?? value];
      if (type === "decimal") {
        const amount = value.replace(/^(?:USD\s+|\$\s*)/i, "");
        if (decimalPattern.test(amount)) return [key, amount];
        if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(amount)) return [key, amount.replaceAll(",", "")];
      }
      return [key, value];
    })));
  }
  return {rows, error: ""};
}
