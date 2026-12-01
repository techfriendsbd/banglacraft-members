import { membershipActivities, membershipDocuments, membershipExports, membershipProducts, type Field } from "./catalog";
import type { FieldIssue } from "./field-validation";

export type MembershipAttachment = { category:string; mime:string };
export const legacyMembershipRequired = new Set(["company","category","address","tin","representative","title","email","phone"]);

const hasText = (value:unknown) => typeof value === "string" && value.trim() !== "";

export function membershipRowHasData(fields:Field[], values:Record<string,unknown>) {
  return fields.some(({key})=>values[key] !== undefined && (typeof values[key] !== "string" || hasText(values[key])));
}

export function hasMembershipAttachment(assets:MembershipAttachment[], category:string) {
  return assets.some(asset=>asset.category===category &&
    (category!=="photo" || asset.mime==="image/jpeg" || asset.mime==="image/png"));
}

export function missingMembershipItems(data:Record<string,unknown>, hasAttachment?:(category:string)=>boolean) {
  const missing:FieldIssue[] = [];
  const firmStatus = typeof data.firmStatus==="string" ? data.firmStatus.trim() : "";
  if (firmStatus==="Other society" && !hasText(data.otherSociety)) {
    missing.push({name:"otherSociety",message:"Enter the society’s name."});
  }
  if (!membershipActivities.some(field=>data[field.key]===true)) {
    missing.push({name:"activities",message:"Select at least one activity."});
  }
  if (data.exporter===true && !hasText(data.erc)) {
    missing.push({name:"erc",message:"Enter your Export Registration Certificate number."});
  }
  if (data.manufacturer===true && !hasText(data.productionUnit) && !hasText(data.secondProductionUnit)) {
    missing.push({name:"productionUnit",message:"Enter the name and address of at least one production unit."});
  }
  for (const table of [membershipProducts,membershipExports]) {
    const rows = data[table.key];
    let started = false;
    if (Array.isArray(rows)) rows.forEach((values,row)=>{
      if (!values || typeof values!=="object" || Array.isArray(values) || !membershipRowHasData(table.fields,values)) return;
      started = true;
      for (const field of table.fields) {
        if (!field.optional && !hasText(values[field.key])) {
          missing.push({name:`${table.key}-${field.key}`,message:"Complete this field for this row.",row});
        }
      }
    });
    if (!started && table===membershipProducts) {
      missing.push({name:"products-product",message:"Enter at least one product or product group.",row:0});
    }
  }
  if (hasAttachment) for (const doc of membershipDocuments) {
    const required = !doc.optional || (doc.key==="memorandum" && firmStatus==="Limited Company") ||
      (doc.key==="erc" && (data.exporter===true || hasText(data.erc)));
    if (required && !hasAttachment(doc.key)) {
      missing.push({name:`file-${doc.key}`,message:doc.key==="photo" ? "Upload a passport-size JPEG or PNG photograph." : "Upload this required document."});
    }
  }
  return missing;
}
