import { goodsFields, membershipExports, membershipProducts, nocAttachmentApplication, nocBondedApplication, requestDocuments, requestSections, type Field } from "./catalog";
import { decimalPattern, phonePattern, validDate, validEmail, type FieldIssue } from "./field-validation";
import { legacyMembershipRequired, membershipRowHasData, missingMembershipItems } from "./membership-validation";

function fieldError(field:Field, candidate:unknown, required:boolean) {
  if (field.type==="checkbox") return required && candidate!==true ? "Confirm this declaration." : undefined;
  const value = typeof candidate==="string" ? candidate.trim() : "";
  if (!value) return required ? field.options ? "Select an option." : "Complete this field." : undefined;
  const limit = field.type==="textarea" ? 4000 : 300;
  if (value.length>limit) return `Use ${limit} characters or fewer.`;
  if (field.options && !field.options.includes(value)) return "Select an available option.";
  switch (field.type) {
    case "decimal": return !decimalPattern.test(value) ? "Enter an amount with up to two decimal places." : undefined;
    case "capital": return !/^[0-9]{1,15}(\.[0-9]{1,2})?$/.test(value) ? "Enter a capital amount with up to two decimal places." : undefined;
    case "integer": return !/^[0-9]{1,8}$/.test(value) ? "Enter a whole number of up to eight digits." : undefined;
    case "year": return !/^[1-9][0-9]{3}$/.test(value) ? "Enter a four-digit year." : undefined;
    case "date": return !validDate(value) ? "Enter a valid date." : undefined;
    case "tel": return !phonePattern.test(value) ? "Enter a valid telephone number." : undefined;
    case "email": return !validEmail(value) ? "Enter a valid email address." : undefined;
  }
}

export function requestFieldIssues(kind:string, data:Record<string,unknown>, final:boolean, {
  legacyMembership = false, hasAttachment,
}: {legacyMembership?:boolean;hasAttachment?:(category:string)=>boolean} = {}) {
  const issues:FieldIssue[] = [];
  const membership = kind==="membership";
  const completeMembership = final && membership && !legacyMembership;
  const purpose = typeof data.purpose==="string" ? data.purpose.trim() : "";
  const conditional = kind==="letter" && final ? purpose==="Event" ? ["representative","title","event"] :
    purpose==="Financing" ? ["business","finance"] : [] : [];
  for (const field of requestSections(kind,data.nocMode).flatMap(section=>section.fields)) {
    const required = final && (legacyMembership ? legacyMembershipRequired.has(field.key) : !field.optional) || conditional.includes(field.key);
    const message = fieldError(field,field.key==="nocMode" ? data.nocMode ?? nocBondedApplication : data[field.key],required);
    if (message) issues.push({name:field.key,message});
  }
  if (membership) {
    for (const table of [membershipProducts,membershipExports]) {
      const rows = data[table.key];
      if (!Array.isArray(rows)) continue;
      rows.forEach((values,row)=>{
        if (!values || typeof values!=="object" || Array.isArray(values) || !membershipRowHasData(table.fields,values)) return;
        for (const field of table.fields) {
          const message = fieldError(field,values[field.key],false);
          if (message) issues.push({name:`${table.key}-${field.key}`,message,row});
        }
      });
    }
    if (completeMembership) issues.push(...missingMembershipItems(data,hasAttachment));
  }
  if (kind==="noc" && data.nocMode!==nocAttachmentApplication) {
    const rows = Array.isArray(data.lines) ? data.lines : [];
    if (final && !rows.length) issues.push({name:"lines-description",row:0,message:"Add at least one goods line."});
    const rowStart = issues.length;
    rows.forEach((line,row)=>{
      for (const field of goodsFields) {
        const message = fieldError(field,line?.[field.key],final && !field.optional);
        if (message) issues.push({name:`lines-${field.key}`,message,row});
      }
    });
    const validGoods = issues.length===rowStart;
    if (final) {
      if (typeof data.currency==="string" && data.currency.trim() && !/^[A-Z]{3}$/.test(data.currency.trim())) {
        issues.push({name:"currency",message:"Enter a three-letter currency code such as BDT or USD."});
      }
      if (typeof data.invoiceValue==="string" && data.invoiceValue.trim() && Number(data.invoiceValue)===0) {
        issues.push({name:"invoiceValue",message:"Enter an invoice amount greater than zero."});
      }
      if (rows.length && validGoods && rows.every(line=>Number(line.quantity)*Number(line.unitValue)===0)) {
        rows.forEach((line,row)=>{
          if (Number(line.quantity)===0) issues.push({name:"lines-quantity",row,message:"Enter a positive quantity on at least one goods line."});
          if (Number(line.unitValue)===0) issues.push({name:"lines-unitValue",row,message:"Enter a positive unit value on at least one goods line."});
        });
      }
    }
  }
  if (final && !membership && hasAttachment) {
    for (const doc of requestDocuments(kind,data.nocMode)) {
      if (!doc.optional && !hasAttachment(doc.key)) issues.push({name:`file-${doc.key}`,message:"Upload this required document."});
    }
  }
  return issues;
}
