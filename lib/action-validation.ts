import { maximumFeeBands, officePaymentMessageLimit } from "./catalog";
import { decimalPattern, phonePattern, staffUsernamePattern, validDate, validEmail, type FieldIssue } from "./field-validation";

export function feeBandValidation(value:unknown) {
  const rows = Array.isArray(value) ? value : typeof value==="string" ?
    value.split(/\r?\n/).map(line=>line.trim() ? line.split(",") : ["",""]) : [];
  const issues:FieldIssue[] = [];
  const bands:number[][] = [];
  let previous = 0;
  rows.forEach((values,row)=>{
    if (!Array.isArray(values) || values.length!==2 || values.some(value=>typeof value!=="string")) {
      issues.push({name:"ceiling",row,message:"Enter a ceiling and charge for this row."});
      return;
    }
    const [ceiling,charge] = values.map(value=>value.trim());
    if (!ceiling && !charge) return;
    const validCeiling = /^[0-9]{1,9}$/.test(ceiling) && Number(ceiling)>previous;
    const validCharge = /^[0-9]{1,9}$/.test(charge) && Number(charge)>=10 && Number(charge)<=500000;
    if (!validCeiling) issues.push({name:"ceiling",row,message:ceiling ?
      "Enter a whole USD amount higher than the preceding ceiling." : "Enter the FOB ceiling for this row."});
    if (!validCharge) issues.push({name:"charge",row,message:charge ?
      "Enter a whole BDT amount from 10 to 500,000." : "Enter the BDT charge for this row."});
    if (validCeiling) previous = Number(ceiling);
    if (validCeiling && validCharge) bands.push([Number(ceiling),Number(charge)]);
  });
  if (!bands.length && !issues.length) issues.push({name:"ceiling",row:0,message:"Enter at least one fee band."});
  if (bands.length>maximumFeeBands) issues.push({name:"ceiling",row:maximumFeeBands,message:`Enter at most ${maximumFeeBands} fee bands.`});
  return {bands,issues};
}

export function actionFieldIssues(operation:string, data:Record<string,unknown>, today = new Intl.DateTimeFormat("en-CA",{
  timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit",
}).format(new Date())) {
  const text = (name:string) => String(data[name] ?? "").trim();
  const issues:FieldIssue[] = [];
  const check = (valid:unknown,name:string,message:string) => { if (!valid) issues.push({name,message}); };
  const email = text("email");
  const username = text("username");
  const name = text("name");
  const phone = text("phone");
  if (operation==="backoffice-sign-in" && username) {
    check(validEmail(username) || staffUsernamePattern.test(username),"username","Enter a work email address or a username of 8 to 64 characters.");
  }
  if (operation==="register") {
    check(validEmail(email),"email","Enter a valid email address.");
  }
  if (operation==="code") check(/^[0-9]{6}$/.test(String(data.code ?? "")),"code","Enter the six-digit verification code.");
  if (operation==="office-payment" || operation==="application-office-payment") {
    const message = typeof data.message === "string" ? data.message.trim() : "";
    check(message && message.length<=officePaymentMessageLimit,"message",`Enter a message of up to ${officePaymentMessageLimit} characters.`);
  }
  if (operation==="password" && data.current && data.password) {
    check(data.current!==data.password,"password","Choose a password different from your current password.");
  }
  if (operation==="staff-accounts") {
    check(name && name.length<=180,"name","Enter the staff member’s full name.");
    check(validEmail(email),"email","Enter a valid work email address.");
    check(!username || staffUsernamePattern.test(username),"username","Use 8 to 64 characters, starting with a letter or digit. Use only letters, digits, periods, underscores, or hyphens.");
    check(Array.isArray(data.roles) && data.roles.length>0,"roles","Select at least one staff role.");
  }
  if (operation==="member" || operation==="staff-accounts") {
    check(!phone || phonePattern.test(phone),"phone","Enter a valid telephone number.");
  }
  if (operation==="member") {
    check(name,"name","Enter the company name.");
    check(text("representative"),"representative","Enter the representative’s name.");
    check(!email || validEmail(email),"email","Enter a valid email address.");
    if (data.verified===true) check(email && email!=="noemail@banglacraft.org","email","Enter a working email address before verifying the account.");
    check(["","ordinary","associate"].includes(text("category")),"category","Select an available category.");
    check(["active","inactive","unverified"].includes(text("status")),"status","Select a membership status.");
    check(!text("through") || /^20[0-9]{2}$/.test(text("through")),"through","Enter a four-digit membership year.");
  }
  if (operation==="historical") {
    check(/^\d{4}$/.test(text("serial")),"serial","Enter a four-digit member ID.");
    check(validDate(text("date")),"date","Enter the original document date.");
    if (data.kind==="receipt") {
      check(text("reference"),"reference","Enter the receipt reference.");
      check(/^[0-9]{1,8}$/.test(text("amount")) && Number(data.amount)>0,"amount","Enter a positive whole amount in BDT.");
      check(/^\d{4}$/.test(text("year")),"year","Enter a four-digit membership year.");
    } else {
      const expires = text("expires");
      check(validDate(expires) && expires>=text("date"),"expires","Enter an expiry date on or after the issue date.");
    }
  }
  if (operation==="cash" && data.action==="record") {
    check(text("reference"),"reference","Enter the receipt reference.");
    check(validDate(text("date")) && text("date")<=today,"date","Enter a receipt date no later than today.");
    if (data.expectedAmount!==undefined) check(String(data.amount)===String(data.expectedAmount),"amount","Enter the full amount due.");
  }
  if (operation==="cash" && data.action==="clear-risk") check(text("note").length>=10,"note","Enter at least 10 characters of verification evidence.");
  if (operation==="decision" && Object.hasOwn(data,"fob")) {
    check(decimalPattern.test(text("fob")) && Number(data.fob)>0,"fob","Enter the verified net FOB in USD.");
  }
  if (operation==="cash-settings") check(/^[0-9]{1,2}$/.test(text("percentage")),"percentage","Enter a whole percentage from 0 to 99.");
  if ((operation==="checkout" || operation==="test-checkout") && !data.id) {
    check(Array.isArray(data.ids) && data.ids.length>0,"ids","Select at least one approved application to pay for.");
  }
  if (operation==="fees" && data.action!=="publish") {
    check(validDate(text("effective")) && text("effective")>=today,"effective","Choose a current or future effective date.");
    issues.push(...feeBandValidation(data.bands).issues);
  }
  if (operation==="report-range" && data.range==="custom") {
    const start = text("start"), end = text("end");
    check(!start || /^20/.test(start) && validDate(start),"start","Enter a valid start date.");
    check(!end || /^20/.test(end) && validDate(end),"end","Enter a valid end date.");
    if (validDate(start) && validDate(end)) check(end>=start,"end","Choose a date on or after the start date.");
  }
  return issues;
}
