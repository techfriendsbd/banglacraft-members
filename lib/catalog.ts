export const gatewayCertificateFees = new Map([["letter",1000],["origin",1000],["noc",500]]);
export const gatewayCertificateKinds = [...gatewayCertificateFees.keys()];

export const prepaidCertificateFees = new Map([...gatewayCertificateFees].filter(([kind]) => kind === "letter" || kind === "noc"));
export const certificatePaymentState = "certificate-payment";

export const services = [
  { key: "cash-incentive", name: "Cash Incentive Certificate", bn: "নগদ সহায়তা সনদ", description: "Apply for certification of export proceeds and locally sourced inputs.", icon: "coins" },
  { key: "origin", name: "Certificate of Origin", bn: "উৎপত্তি সনদ", description: "Request a GSP Form A certificate for an export shipment.", icon: "globe" },
  { key: "letter", name: "Letter of Certification", bn: "প্রত্যয়নপত্র", description: "Request an association letter for an event, financing, or another purpose.", icon: "letter" },
  { key: "noc", name: "No Objection Certificate", bn: "অনাপত্তি সনদ", description: "Submit a signed application and supporting documents for Secretariat review.", icon: "shield" },
] as const;

export type Field = { key: string; label: string; type?: string; optional?: boolean; options?: string[] };
export type Section = { title: string; fields: Field[] };
const field = (key: string, label: string, type?: string, optional = false): Field => ({ key, label, type, optional });
const note = (key: string, label: string, optional = false) => field(key, label, "textarea", optional);
const date = (key: string, label: string, optional = false) => field(key, label, "date", optional);
const money = (key: string, label: string) => field(key, label, "decimal");
const choice = (key: string, label: string, options: string[]): Field => ({ key, label, options });
export const nocAttachmentApplication = "Signed application and supporting documents";
export const nocBondedApplication = "Bonded import with shipment details";

export const membershipFirmFields = [
  field("company", "1. Name of the firm (block letters)"),
  note("address", "2. Registered address"),
  note("branch", "3. Branch office (if any)", true),
  field("phone", "4. Telephone (office)", "tel"),
  field("residencePhone", "Telephone (residence)", "tel", true),
  field("email", "E-mail", "email"),
  field("website", "Website", "text", true),
  field("representative", "5. Name of the person representing the firm at Banglacraft"),
  field("title", "6. Designation"),
];
export const membershipStatus = choice("firmStatus", "7. Status of the firm", [
  "Proprietorship", "Partnership", "Limited Company", "Co-operative", "Other society",
]);
export const membershipOtherSociety = field("otherSociety", "Other society name", "text", true);
export const membershipRegistrationFields = [
  date("establishedOn", "8. Date of establishment"),
  field("erc", "9. Export Registration Certificate number", "text", true),
  field("tin", "10. TIN number"),
];
export const membershipActivities = [
  { key: "manufacturer", label: "Manufacturer" }, { key: "exporter", label: "Exporter" },
  { key: "agent", label: "Agent" }, { key: "traders", label: "Traders" },
].map(({ key, label }) => field(key, label, "checkbox", true));
export const membershipActivityLabel = "11. Established as";
export const membershipBankFields = [
  field("authorizedCapital", "12. Authorized capital (Tk)", "capital", true),
  field("workingCapital", "Working capital (Tk)", "capital", true),
  note("bankDetails", "13. Name and address of your bank"),
];
export const membershipProducts = {
  key: "products", label: "14. Main product line", rowLabel: "Product line", limit: 25,
  fields: [field("product", "Product or product group"), field("production", "Production capacity (per annum)", "text", true),
    field("exports", "Export capacity (per annum)", "text", true)],
};
export const membershipProductionLabel = "15. Name and address of production units (manufacturers only)";
export const membershipProductionFields = [
  note("productionUnit", "Production unit 1", true), note("secondProductionUnit", "Production unit 2", true),
];
export const membershipExports = {
  key: "exportPerformance", label: "16. Export performance in the past three years", rowLabel: "Export record", limit: 25,
  fields: [field("year", "Year", "year"), field("product", "Product"), field("country", "Country of export"), field("volume", "Volume")],
};
export const membershipClosingFields = [
  note("otherMemberships", "17. Other chamber or association memberships (name and address)", true),
  field("signerTitle", "Applicant’s designation"),
  note("recommendation", "(a) Recommendation by a Banglacraft office bearer or EC member", true),
];
export const membershipSignatureLabel = "18. Signature of applicant";
export const membershipCategory = choice("category", "Membership category", ["Ordinary", "Associate"]);
export const membershipAdmissionFee = 15000;
export const annualMembershipDues = 5000;
export const membershipJoiningFee = membershipAdmissionFee + annualMembershipDues;
export const secretariatEmail = "info@banglacraft.org";
export const officePaymentMessageLimit = 2000;
export const legacyMembershipFields = [
  note("business", "Business activities", true), field("licence", "Trade licence number", "text", true),
  field("limited", "Limited company", "checkbox", true),
];
export const legacyOriginFields = [
  field("declarationPlace", "Place of declaration"), field("references", "Document references"),
];

export function cashExporterDeclaration(percentage:number|null) {
  if (percentage===null) {
    return "এতদ্বারা প্রত্যয়ন করা যাইতেছে যে, রপ্তানিকৃত হাতে তৈরী পণ্যে ব্যবহৃত দেশীয় উপকরণ, সরবরাহকারী এবং নগদ সহায়তার আবেদন সংক্রান্ত উপরোক্ত তথ্য সঠিক ও নির্ভুল। বিদেশী ক্রেতা/আমদানিকারকের ক্রয়াদেশের যথার্থতা/বিশ্বাসযোগ্যতা সম্পর্কেও নিশ্চিত করা হইল।";
  }
  const threshold = new Intl.NumberFormat("bn-BD",{useGrouping:false}).format(percentage);
  return `এতদ্বারা প্রত্যয়ন করা যাইতেছে যে, দেশে উৎপাদিত উপকরণাদির ${threshold}% এর ঊর্ধ্বে (০৬% হারে নগদ সহায়তার দাবির ক্ষেত্রে) ব্যবহার করিয়া উৎপাদিত হাতে তৈরী পণ্য রপ্তানীর বিপরীতে নগদ সহায়তার জন্য উপরোক্ত অনুচ্ছেদ সমূহের বক্তব্য সঠিক ও নির্ভুল। বিদেশী ক্রেতা/আমদানিকারকের ক্রয়াদেশের যথার্থতা/বিশ্বাসযোগ্যতা সম্পর্কেও নিশ্চিত করা হইল।`;
}

export const cashInvoiceFields = [
  field("invoice", "Invoice number"), date("invoiceDate", "Invoice date"),
  field("invoiceQuantity", "Quantity and unit"), money("invoiceValue", "Invoice value (USD)"),
  date("shipmentDate", "Shipment date"), field("destination", "Destination port or country"),
  field("exp", "EXP number"), date("expDate", "EXP date"), money("expValue", "EXP value (USD)"),
] as const;
export const cashInvoiceSection: Section = { title: "Invoices, shipments and EXPs", fields: [] };

export const cashBuyerFields = [
  field("buyer", "Overseas buyer"), note("buyerAddress", "Buyer address"),
  field("bank", "Buyer's bank"), note("bankAddress", "Bank address"),
];

export const forms: Record<string, Section[]> = {
  "cash-incentive": [
    { title: "Exporter and trading partners", fields: [field("exporter", "Exporter"), note("exporterAddress", "Exporter address"), ...cashBuyerFields] },
    { title: "Buyer order", fields: [field("contract", "Contract, purchase order or LC reference"), date("contractDate", "Contract date"), money("contractValue", "Contract value (USD)")] },
    cashInvoiceSection,
    { title: "Exported goods and local inputs", fields: [note("goods", "Exported goods"), field("goodsQuantity", "Exported quantity and unit"), money("goodsValue", "Exported goods value (USD)"), note("inputs", "Local materials used"), field("inputQuantity", "Local materials quantity and unit"), money("inputValue", "Local materials value (BDT)"), note("suppliers", "Supplier names and addresses")] },
    { title: "Export proceeds and net FOB", fields: [money("proceeds", "Realized export proceeds (USD)"), date("proceedsDate", "Realization date"), field("prc", "PRC number"), date("prcDate", "PRC issue date"), money("fob", "Net FOB, field 12 (USD)")] },
  ],
  origin: [
    { title: "1. Goods consigned from", fields: [field("epb", "EPB reference number"), field("epbRegistration", "EPB registration number"), field("exporter", "Exporter"), note("exporterAddress", "Exporter address")] },
    { title: "2. Goods consigned to", fields: [field("buyer", "Consignee"), note("buyerAddress", "Consignee address"), field("country", "Destination country")] },
    { title: "3. Means of transport and route", fields: [note("route", "Transport and route"), field("bill", "Bill of lading number", "text", true), date("billDate", "Bill of lading date", true), field("vessel", "Vessel", "text", true), field("container", "Container", "text", true)] },
    { title: "4. Item number", fields: [field("item", "Item number or commercial invoice reference")] },
    { title: "5. Packages and description of goods", fields: [note("goods", "Packages and description of goods"), field("purchaseOrder", "Purchase order number", "text", true), field("style", "Style", "text", true), field("salesContract", "Sales contract number", "text", true), date("salesContractDate", "Sales contract date", true), field("exp", "EXP number", "text", true), date("expDate", "EXP date", true), field("bin", "BIN", "text", true), field("shippingBill", "Shipping bill number", "text", true), date("shippingBillDate", "Shipping bill date", true)] },
    { title: "6. Origin criterion and HS code", fields: [field("origin", "Origin criterion"), field("hs", "HS code")] },
    { title: "7. Gross weight or other quantity", fields: [field("weight", "Gross weight or other quantity"), field("netWeight", "Net weight and unit", "text", true), field("quantity", "Quantity and unit", "text", true)] },
    { title: "8. Invoice number and date", fields: [field("invoice", "Invoice number"), date("invoiceDate", "Invoice date")] },
  ],
  letter: [
    { title: "Purpose and recipient", fields: [choice("purpose", "Purpose", ["Event", "Financing", "Other"]), field("recipient", "Recipient", "text", true), note("reason", "Reason in your own words")] },
    { title: "Event or financing details", fields: [field("representative", "Representative name", "text", true), field("title", "Representative title", "text", true), field("passport", "Passport details", "text", true), field("event", "Event and destination", "text", true), note("business", "Business and export activity", true), note("finance", "Intended use and circular reference", true)] },
  ],
  noc: [
    { title: "Application", fields: [choice("nocMode", "Application format", [nocAttachmentApplication,nocBondedApplication]), field("exporter", "Applicant"), note("exporterAddress", "Applicant address", true)] },
    { title: "Processing contract", fields: [field("bond", "Bond licence number"), date("bondDate", "Bond licence date", true), note("beneficiary", "Beneficiary details"), field("contract", "Processing contract number"), date("contractDate", "Processing contract date", true)] },
    { title: "Invoice and shipment documents", fields: [field("invoice", "Commercial invoice number"), date("invoiceDate", "Commercial invoice date", true), field("packing", "Packing list number"), date("packingDate", "Packing list date", true), field("hawb", "House air waybill number", "text", true), field("mawb", "Master air waybill number"), date("mawbDate", "Master air waybill date", true), field("weight", "Net weight and unit"), field("boxes", "Number of boxes", "integer"), field("boxMarks", "Box marks or range", "text", true)] },
    { title: "Value and declarations", fields: [field("currency", "Invoice currency (ISO code)"), money("invoiceValue", "Invoice total"), note("charges", "Processing and transport charges", true), { key: "declaration", label: "The materials are returnable, supplied without a letter of credit, and no payment is due for the materials.", type: "checkbox" }] },
  ],
  membership: [
    { title: "Firm and representative", fields: membershipFirmFields },
    { title: "Registration and banking", fields: [membershipStatus, membershipOtherSociety, ...membershipRegistrationFields, ...membershipActivities, ...membershipBankFields] },
    { title: "Production and exports", fields: membershipProductionFields },
    { title: "Applicant’s signature and recommendation", fields: membershipClosingFields },
    { title: "Membership category", fields: [membershipCategory] },
  ],
  profile: [{ title: "Company profile", fields: [field("company", "Company name"), note("address", "Registered address"), field("representative", "Signing representative"), field("title", "Designation"), field("email", "Registered email", "email"), field("phone", "Phone number", "tel")] }],
  enquiry: [{ title: "Enquiry", fields: [field("name", "Name"), field("email", "Reply email", "email"), field("subject", "Subject"), note("message", "Message")] }],
  renewal: [],
};

export const goodsFields = [field("description", "Description"), field("hs", "HS code"), money("quantity", "Quantity"), field("unit", "Unit"), money("unitValue", "Unit value")];

const doc = (key: string, label: string, optional = false, bn?: string, hint?: string) => ({ key, label, optional, bn, hint });
export const membershipDocuments = [
  doc("photo", "Passport-size photograph", false, "পাসপোর্ট আকারের ছবি"),
  doc("signature", "Applicant’s signature image", false, "আবেদনকারীর স্বাক্ষরের ছবি"),
  doc("nid", "Representative’s national ID or voter ID", false, "প্রতিনিধির জাতীয় পরিচয়পত্র বা ভোটার আইডি"),
  doc("trade", "Trade licence", false, "ট্রেড লাইসেন্স"),
  doc("erc", "Export Registration Certificate copy", true, "রপ্তানি নিবন্ধন সনদের অনুলিপি (প্রযোজ্য হলে)", "If applicable"),
  doc("tin", "TIN certificate", false, "টিআইএন সনদ"),
  doc("memorandum", "Limited company memorandum", true, "লিমিটেড কোম্পানির স্মারকলিপি", "For limited companies"),
  doc("bank-certificate", "Bank certificate", false, "ব্যাংক সনদ"),
  doc("bank", "One year of company bank statements", false, "এক বছরের ব্যাংক বিবরণী"),
];
export const documents: Record<string, ReturnType<typeof doc>[]> = {
  "cash-incentive": [doc("forwarding", "Forwarding letter"), doc("order", "TT, PO or LC papers"), doc("invoice", "Commercial invoice"), doc("exp", "EXP form"), doc("packing", "Packing list"), doc("lading", "Bill of lading"), doc("shipping", "Shipping bill"), doc("prc", "Proceeds Realization Certificate")],
  noc: [doc("request", "Signed request letter"), doc("invoice", "Commercial invoice"), doc("packing", "Packing list"), doc("airway", "Air waybill"), doc("supporting", "Other supporting documents", true)],
  membership: membershipDocuments,
  profile: [doc("signature", "Authorized signature image", true)],
};
export function requestSections(kind:string, nocMode:unknown) {
  return kind==="noc" && nocMode===nocAttachmentApplication ? forms.noc.slice(0,1) : forms[kind];
}
export function requestDocuments(kind:string, nocMode:unknown) {
  return (documents[kind] || []).filter(doc => kind!=="noc" || nocMode!==nocAttachmentApplication || doc.key==="request" || doc.key==="supporting");
}

export const titles: Record<string, string> = {
  ...Object.fromEntries(services.map(({ key, name }) => [key, name])),
  membership: "Membership application", "dues-settlement":"Membership dues settlement", renewal: "Membership renewal", profile: "Profile update", enquiry: "General enquiry",
};
export const cashPaymentState = "cash-payment";
export const statuses: Record<string, string> = {
  draft: "Draft", operator: "Submitted", reviewer: "Under Review", approver: "Under Review",
  corrections: "Needs Corrections", payment: "Awaiting Payment", [cashPaymentState]: "Awaiting Payment", [certificatePaymentState]: "Awaiting Payment", issuing: "Under Review",
  issued: "Issued", completed: "Completed", declined: "Declined", refund: "Refund pending",
};
export const maximumFeeBands = 120;
export function cashFeeBand(bands:number[][], netFob:number) {
  return bands.find(([ceiling])=>netFob<=ceiling);
}
export const defaultTariffEffective = "2023-02-15";
export const defaultTariff = [
  [1000,450],[5000,720],[10000,1080],[15000,1440],[20000,1800],[25000,2880],[35000,3600],[45000,4680],
  [55000,5760],[65000,7200],[75000,8640],[85000,10800],[95000,12960],[105000,15840],[115000,17280],
  [125000,18720],[135000,20160],[145000,21600],[155000,23040],[165000,24000],[175000,25200],[185000,26400],
  [195000,27600],[205000,28800],[215000,30000],[225000,31200],[235000,32400],
  [245000,33600],[255000,34800],[265000,36000],[275000,37200],[285000,38400],[295000,39600],
  [305000,40800],[315000,42000],[325000,43200],[335000,44400],[345000,45600],[355000,46800],
];
export function fiscalYear(date = new Date()) {
  const dhaka = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "numeric" }).formatToParts(date);
  const year = Number(dhaka.find(part => part.type === "year")?.value);
  return year + (Number(dhaka.find(part => part.type === "month")?.value) >= 7 ? 1 : 0);
}
export function cardTestAmount(amount: number) {
  return Number(String(amount).slice(0, 2));
}

export function moneyLabel(amount: number) {
  return new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(amount);
}
