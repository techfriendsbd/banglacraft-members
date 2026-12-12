import { fiscalYear, titles } from "./catalog";
import { type Account, isSuperAdmin } from "./db";
import { parseFormDate } from "./field-validation";

export const reportPath = "/portal/reports";
export const reportPageSize = 30;

export const backOfficeReports = {
  pending: "Pending requests and ageing",
  payments: "Payment reconciliation and exceptions",
  dues: "Membership dues and renewals",
  corrections: "Corrections and resubmissions",
  services: "Service volumes and turnaround",
  documents: "Issued certificate and letter register",
  monthly: "Monthly collections",
  members: "Collections by member",
} as const;
export type ReportId = keyof typeof backOfficeReports;

export const isReportId = (value: string): value is ReportId => Object.hasOwn(backOfficeReports,value);
export const canViewReports = (account: Account) => account.kind==="staff" && !isSuperAdmin(account);

export const pendingGroups:Record<string,string> = {
  operator:"Operator", reviewer:"Reviewer", approver:"Approver", issuing:"Issuance", corrections:"Member corrections", payment:"Payment",
};
export const paymentIssues:Record<string,string> = {
  duplicate:"Duplicate payment", recorded:"Cash receipt awaiting review", reviewed:"Cash receipt awaiting confirmation",
  "risk review":"SSLCommerz risk review", "refund due":"Refund due", uncredited:"Payment without full credit",
};
export const paymentChannels:Record<string,string> = { online:"SSLCommerz", cash:"Office cash" };
export const membershipStatuses:Record<string,string> = { active:"Active", inactive:"Inactive", unverified:"Unverified" };
export const collectionSorts:Record<string,string> = {
  "total-desc":"Total, high to low", "total-asc":"Total, low to high",
  "services-desc":"Service charges, high to low", "services-asc":"Service charges, low to high",
  "fees-desc":"Membership fees, high to low", "fees-asc":"Membership fees, low to high",
};

export type ReportSearch = Record<string,string | string[] | undefined>;
export function reportFilters(id: ReportId, search: ReportSearch) {
  const value = (key:string) => typeof search[key]==="string" ? search[key].trim().slice(0,120) : "";
  const pick = (key:string, options:Record<string,string>) => Object.hasOwn(options,value(key)) ? value(key) : "";
  const date = (key:string) => parseFormDate(value(key)) || "";
  const year = fiscalYear();
  const hasPeriod = ["services","documents","monthly","members"].includes(id);
  let start = id==="dues" ? "" : date("start") || (hasPeriod ? `${year-1}-07-01` : "");
  let end = id==="dues" ? "" : date("end") || (hasPeriod ? `${year}-06-30` : "");
  if (start && end && start>end) [start,end] = [end,start];
  const corrections:"all"|"pending" = value("corrections")==="all" ? "all" : "pending";
  const rawPage = Number(value("page"));
  return {
    start,end,
    service:["pending","corrections","services","documents"].includes(id) ? pick("service",titles) : "",
    stage:id==="pending" ? pick("stage",pendingGroups) : "",
    issue:id==="payments" ? pick("issue",paymentIssues) : "",
    channel:id==="payments" ? pick("channel",paymentChannels) : "",
    status:id==="dues" ? pick("status",membershipStatuses) : "",
    corrections,
    repeated:id==="corrections" && value("repeated")==="1",
    sort:pick("sort",collectionSorts) || "total-desc",
    q:["payments","documents","members"].includes(id) ? value("q") : "",
    member:["dues","documents","members"].includes(id) ?
      value("member").replace(/[০-৯]/g,digit=>String(digit.charCodeAt(0)-0x09e6)).replace(/[^0-9]/g,"").slice(0,4) : "",
    page:Number.isSafeInteger(rawPage) ? Math.min(100000,Math.max(1,rawPage)) : 1,
    print:value("print")==="1",
  };
}

export type ReportFilters = ReturnType<typeof reportFilters>;
