import {
  forms, membershipActivities, membershipActivityLabel, membershipDocuments, membershipExports,
  membershipOtherSociety, membershipProductionFields, membershipProductionLabel, membershipProducts,
  membershipRegistrationFields, membershipSignatureLabel, type Field,
} from "./catalog";

export type MissingMembershipItem = { name:string; label:string; row?:number };
export type MembershipAttachment = { category:string; mime:string };

const hasText = (value:unknown) => typeof value === "string" && value.trim() !== "";
const fields = forms.membership.flatMap(section=>section.fields);

export function membershipRowHasData(fields:Field[], values:Record<string,unknown>) {
  return fields.some(({key})=>values[key] !== undefined && (typeof values[key] !== "string" || hasText(values[key])));
}

export function hasMembershipAttachment(assets:MembershipAttachment[], category:string) {
  return assets.some(asset=>asset.category===category &&
    (category!=="photo" || asset.mime==="image/jpeg" || asset.mime==="image/png"));
}

export function missingMembershipItems(data:Record<string,unknown>, hasAttachment?:(category:string)=>boolean) {
  const missing:MissingMembershipItem[] = fields.filter(field=>!field.optional && !hasText(data[field.key]))
    .map(({key,label})=>({name:key,label}));
  if (data.firmStatus==="Other society" && !hasText(data.otherSociety)) {
    missing.push({name:membershipOtherSociety.key,label:membershipOtherSociety.label});
  }
  if (!membershipActivities.some(field=>data[field.key]===true)) {
    missing.push({name:membershipActivities[0].key,label:membershipActivityLabel});
  }
  if (data.exporter===true && !hasText(data.erc)) {
    const {key,label} = membershipRegistrationFields[1];
    missing.push({name:key,label});
  }
  if (data.manufacturer===true && !membershipProductionFields.some(field=>hasText(data[field.key]))) {
    missing.push({name:membershipProductionFields[0].key,label:membershipProductionLabel});
  }
  for (const table of [membershipProducts,membershipExports]) {
    const rows = data[table.key];
    let started = false;
    if (Array.isArray(rows)) rows.forEach((values,row)=>{
      if (!values || typeof values!=="object" || Array.isArray(values) || !membershipRowHasData(table.fields,values)) return;
      started = true;
      for (const field of table.fields) {
        if (!field.optional && !hasText(values[field.key])) {
          missing.push({name:`${table.key}-${field.key}`,label:`${table.rowLabel} ${row+1} · ${field.label}`,row});
        }
      }
    });
    if (!started && table===membershipProducts) {
      missing.push({name:`${table.key}-${table.fields[0].key}`,label:`${table.label} (at least one product)`});
    }
  }
  if (hasAttachment) for (const doc of membershipDocuments) {
    const required = !doc.optional || (doc.key==="memorandum" && data.firmStatus==="Limited Company") ||
      (doc.key==="erc" && (data.exporter===true || hasText(data.erc)));
    if (required && !hasAttachment(doc.key)) {
      const label = doc.key==="signature" ? membershipSignatureLabel : doc.key==="photo" ? `${doc.label} (JPEG or PNG)` : doc.label;
      missing.push({name:`file-${doc.key}`,label});
    }
  }
  return missing;
}
