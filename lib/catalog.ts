export const services = [
  { key: "cash-incentive", name: "Cash Incentive Certificate", bn: "নগদ সহায়তা সনদ", description: "Apply for certification of export proceeds and locally sourced inputs.", icon: "coins" },
  { key: "origin", name: "Certificate of Origin", bn: "উৎপত্তি সনদ", description: "Request a GSP Form A certificate for an export shipment.", icon: "globe" },
  { key: "letter", name: "Letter of Certification", bn: "প্রত্যয়নপত্র", description: "Request an association letter for an event, financing, or another purpose.", icon: "letter" },
  { key: "noc", name: "No Objection Certificate", bn: "অনাপত্তি সনদ", description: "Request clearance for returnable materials imported under bond.", icon: "shield" },
] as const;

export type Field = { key: string; label: string; type?: string; optional?: boolean; options?: string[] };
export type Section = { title: string; fields: Field[] };
const field = (key: string, label: string, type?: string, optional = false): Field => ({ key, label, type, optional });
const note = (key: string, label: string, optional = false) => field(key, label, "textarea", optional);
const date = (key: string, label: string) => field(key, label, "date");
const money = (key: string, label: string) => field(key, label, "decimal");
const choice = (key: string, label: string, options: string[]): Field => ({ key, label, options });
export const forms: Record<string, Section[]> = {
  "cash-incentive": [
    { title: "Exporter and trading partners", fields: [field("exporter", "Exporter"), note("exporterAddress", "Exporter address"), field("buyer", "Overseas buyer"), note("buyerAddress", "Buyer address"), field("bank", "Buyer's bank"), note("bankAddress", "Bank address")] },
    { title: "Contract, invoice and shipment", fields: [field("contract", "Contract, purchase order or LC reference"), date("contractDate", "Contract date"), money("contractValue", "Contract value (USD)"), field("invoice", "Invoice number"), date("invoiceDate", "Invoice date"), money("invoiceValue", "Invoice value (USD)"), field("invoiceQuantity", "Invoice quantity and unit"), date("shipmentDate", "Shipment date"), field("destination", "Destination port")] },
    { title: "Exported goods and local inputs", fields: [note("goods", "Exported goods"), field("goodsQuantity", "Exported quantity and unit"), money("goodsValue", "Exported goods value (USD)"), note("inputs", "Local materials used"), field("inputQuantity", "Local materials quantity and unit"), money("inputValue", "Local materials value (BDT)"), note("suppliers", "Supplier names and addresses")] },
    { title: "Export proceeds", fields: [field("exp", "EXP number"), date("expDate", "EXP date"), money("expValue", "EXP value (USD)"), money("proceeds", "Realized export proceeds (USD)"), date("proceedsDate", "Realization date"), field("prc", "PRC number"), date("prcDate", "PRC issue date"), money("fob", "Net FOB, field 12 (USD)")] },
  ],
  origin: [
    { title: "Exporter and consignee", fields: [field("exporter", "Exporter"), note("exporterAddress", "Exporter address"), field("epb", "EPB reference number"), field("epbRegistration", "EPB registration number"), field("buyer", "Consignee"), note("buyerAddress", "Consignee address"), field("country", "Destination country")] },
    { title: "Transport and goods", fields: [note("route", "Transport and route"), field("bill", "Bill of lading", "text", true), field("vessel", "Vessel", "text", true), field("container", "Container", "text", true), field("item", "Item number"), note("goods", "Packages and description of goods"), field("references", "PO, S/C, EXP, BIN and shipping bill references", "text", true), field("origin", "Origin criterion"), field("hs", "HS code"), field("weight", "Gross weight or other quantity")] },
    { title: "Invoice and declaration", fields: [field("invoice", "Invoice number"), date("invoiceDate", "Invoice date"), field("declarationPlace", "Place of declaration")] },
  ],
  letter: [
    { title: "Purpose and recipient", fields: [choice("purpose", "Purpose", ["Event", "Financing", "Other"]), field("recipient", "Recipient", "text", true), note("reason", "Reason in your own words")] },
    { title: "Event or financing details", fields: [field("representative", "Representative name", "text", true), field("title", "Representative title", "text", true), field("passport", "Passport details", "text", true), field("event", "Event and destination", "text", true), note("business", "Business and export activity", true), note("finance", "Intended use and circular reference", true)] },
  ],
  noc: [
    { title: "Applicant and contract", fields: [field("exporter", "Applicant"), field("bond", "Bond licence"), note("beneficiary", "Beneficiary details"), field("contract", "Processing contract"), field("invoice", "Commercial invoice"), field("packing", "Packing list"), field("hawb", "House air waybill", "text", true), field("mawb", "Master air waybill"), field("weight", "Net weight and unit"), field("boxes", "Number of boxes", "integer")] },
    { title: "Value and declarations", fields: [field("currency", "Invoice currency (ISO code)"), money("invoiceValue", "Invoice total"), note("charges", "Processing and transport charges", true), { key: "declaration", label: "The materials are returnable, supplied without a letter of credit, and no payment is due for the materials.", type: "checkbox" }] },
  ],
  membership: [
    { title: "Company", fields: [field("company", "Registered company name"), choice("category", "Membership category", ["Ordinary", "Associate"]), note("address", "Registered address"), note("business", "Business activities"), field("tin", "TIN"), field("licence", "Trade licence number"), { key: "limited", label: "The company is a limited company", type: "checkbox", optional: true }] },
    { title: "Representative", fields: [field("representative", "Full name"), field("title", "Designation"), field("email", "Email address", "email"), field("phone", "Phone number", "tel")] },
  ],
  profile: [{ title: "Company profile", fields: [field("company", "Company name"), note("address", "Registered address"), field("representative", "Signing representative"), field("title", "Designation"), field("email", "Registered email", "email"), field("phone", "Phone number", "tel")] }],
  enquiry: [{ title: "Enquiry", fields: [field("name", "Name"), field("email", "Reply email", "email"), field("subject", "Subject"), note("message", "Message")] }],
  renewal: [],
};

export const goodsFields = [field("description", "Description"), field("hs", "HS code"), money("quantity", "Quantity"), field("unit", "Unit"), money("unitValue", "Unit value")];

const doc = (key: string, label: string, optional = false) => ({ key, label, optional });
export const documents: Record<string, ReturnType<typeof doc>[]> = {
  "cash-incentive": [doc("forwarding", "Forwarding letter"), doc("order", "TT, PO or LC papers"), doc("invoice", "Commercial invoice"), doc("exp", "EXP form"), doc("packing", "Packing list"), doc("lading", "Bill of lading"), doc("shipping", "Shipping bill"), doc("prc", "Proceeds Realization Certificate")],
  noc: [doc("request", "Signed request letter"), doc("invoice", "Commercial invoice"), doc("packing", "Packing list"), doc("airway", "Air waybill")],
  membership: [doc("application", "Application form"), doc("nid", "Representative's national ID"), doc("photo", "Passport-size photo"), doc("trade", "Trade licence"), doc("tin", "TIN certificate"), doc("memorandum", "Limited company memorandum", true), doc("bank", "One year of company bank statements")],
  profile: [doc("signature", "Authorized signature image", true)],
};

export const titles: Record<string, string> = {
  ...Object.fromEntries(services.map(({ key, name }) => [key, name])),
  membership: "Membership application", renewal: "Membership renewal", profile: "Profile update", enquiry: "General enquiry",
};
export const statuses: Record<string, string> = {
  draft: "Draft", operator: "Submitted", reviewer: "Under Review", approver: "Under Review",
  corrections: "Needs Corrections", payment: "Awaiting Payment", issuing: "Under Review",
  issued: "Issued", completed: "Completed", declined: "Declined", refund: "Refund pending",
};
export const maximumFeeBands = 120;
export const defaultTariff = [
  [1000,450],[5000,720],[10000,1080],[15000,1440],[20000,1800],[25000,2880],[35000,3600],[45000,4680],
  [55000,5760],[65000,7200],[75000,8640],[85000,10800],[95000,12960],[105000,15840],[115000,17280],
  [125000,18720],[135000,20160],[145000,21600],[155000,23040],[165000,24000],[175000,25200],[185000,26400],
  [195000,27600],[205000,28800],[215000,30000],[225000,31200],[235000,32400],
];
export function fiscalYear(date = new Date()) {
  const dhaka = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "numeric" }).formatToParts(date);
  const year = Number(dhaka.find(part => part.type === "year")?.value);
  return year + (Number(dhaka.find(part => part.type === "month")?.value) >= 7 ? 1 : 0);
}
export function moneyLabel(amount: number) {
  return new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(amount);
}
