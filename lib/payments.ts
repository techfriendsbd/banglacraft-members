import { randomBytes } from "node:crypto";
import { appOrigin, check, hasRole, idString, isoDate, mayRead, reference, restricted, transaction, query, type Account, type PortalRequest } from "./db";
import { audit, credit } from "./workflow";

function gateway() {
  const mode = process.env.SSL_MODE;
  if (mode !== "sandbox" && mode !== "live") return;
  const store = mode === "sandbox" ? process.env.SSL_TEST_STORE : process.env.SSL_LIVE_STORE;
  const secret = mode === "sandbox" ? process.env.SSL_TEST_PASSWORD : process.env.SSL_LIVE_PASSWORD;
  if (!store || !secret) return;
  return { store,secret,base:mode === "sandbox" ? "https://sandbox.sslcommerz.com" : "https://securepay.sslcommerz.com" };
}
export const onlinePayments = () => Boolean(gateway());
export async function startPayment(account: Account, body: Record<string, unknown>) {
  const config = gateway();
  check(config,"Online payment is currently unavailable. Contact the office about paying in person.",503);
  const row = await transaction(async client => {
    const { rows: [row] } = await client.query<PortalRequest>("select * from requests where id=$1 for update",[idString(body.id)]);
    check(row && account.kind !== "staff" && mayRead(account,row) && row.state === "payment" && row.amount>=10,"Payment is unavailable for this request.",403);
    const { rows: [previous] } = await client.query(`select stage,actors from payments where request_id=$1 and
      (stage='risk review' or (stage in ('created','started') and created_at>now()-interval '1 hour')) order by created_at desc limit 1`,[row.id]);
    if (previous?.stage === "started" && previous.actors.url) return { row, url:previous.actors.url as string };
    check(!previous,"A payment attempt is already being processed.",409);
    const tran = "BC" + randomBytes(13).toString("hex");
    await client.query("insert into payments(request_id,channel,stage,amount,gateway_id) values($1,'online','created',$2,$3)",[row.id,row.amount,tran]);
    return { row,tran };
  });
  if (row.url) return { path:row.url };
  const origin = appOrigin();
  const [company] = await query("select name,profile from companies where id=$1",[row.row.company_id]);
  const details = company?.profile || row.row.data;
  const phone = String(details.phone || "").replace(/[^0-9+]/g,"");
  if (!phone) {
    await query("update payments set stage='failed' where gateway_id=$1 and stage='created'",[row.tran]);
    check(false,"Ask the office to add a telephone number to your profile before paying online.",409);
  }
  const payload = new URLSearchParams({
    store_id:config.store,store_passwd:config.secret,total_amount:String(row.row.amount),currency:"BDT",tran_id:row.tran!,
    success_url:origin+"/api/payments/success",fail_url:origin+"/api/payments/failure",cancel_url:origin+"/api/payments/cancel",
    ipn_url:origin+"/api/payments/ipn", product_name:reference(row.row.id),product_category:"Association services",product_profile:"non-physical-goods",
    cus_name:account.name.slice(0,50),cus_email:account.email || "",cus_phone:phone.slice(0,20),
    cus_add1:String(details.address || "Bangladesh").slice(0,50),cus_country:"Bangladesh",shipping_method:"NO",num_of_item:"1",
  });
  try {
    const response = await fetch(config.base+"/gwprocess/v4/api.php",{ method:"POST",body:payload,signal:AbortSignal.timeout(12000) });
    const result = await response.json();
    const target = new URL(String(result.GatewayPageURL));
    check(response.ok && result.status === "SUCCESS" && target.protocol === "https:" &&
      target.hostname.endsWith(".sslcommerz.com") && !target.username && !target.password,"The gateway could not start payment.",502);
    await query("update payments set stage='started',actors=$2 where gateway_id=$1 and stage='created'",
      [row.tran,JSON.stringify({ session:result.sessionkey,url:target.href })]);
    return { path:target.href };
  } catch {
    await query("update payments set stage='failed' where gateway_id=$1 and stage='created'",[row.tran]);
    check(false,"The gateway could not start payment. Try again later.",502);
  }
}
export async function gatewayNotification(event: string, form: FormData) {
  const config = gateway();
  const tran = String(form.get("tran_id") || "");
  const validationId = String(form.get("val_id") || "");
  if (!/^BC[a-f0-9]{26}$/.test(tran)) return {};
  const [attempt] = await query("select * from payments where gateway_id=$1",[tran]);
  if (!attempt) return {};
  if (!config || !["success","ipn"].includes(event) || !/^[A-Za-z0-9_-]{5,100}$/.test(validationId)) {
    return { id:attempt.request_id };
  }
  const url = new URL(config.base+"/validator/api/validationserverAPI.php");
  url.search = new URLSearchParams({ val_id:validationId,store_id:config.store,store_passwd:config.secret,format:"json" }).toString();
  const response = await fetch(url,{ signal:AbortSignal.timeout(12000) }).catch(() => undefined);
  check(response?.ok,"Payment validation is temporarily unavailable.",502);
  const result = await response.json();
  if (!["VALID","VALIDATED"].includes(result.status) || result.tran_id !== tran || result.currency !== "BDT" ||
    Number(result.amount) !== attempt.amount || Number(result.currency_amount ?? result.amount) !== attempt.amount ||
    !["0","1"].includes(String(result.risk_level))) return { id:attempt.request_id };
  const issuing = await transaction(async client => {
    const { rows: [row] } = await client.query<PortalRequest>("select * from requests where id=$1 for update",[attempt.request_id]);
    const { rows: [payment] } = await client.query("select * from payments where id=$1 for update",[attempt.id]);
    if (["credited","refund due","refunded","risk review","duplicate"].includes(payment.stage)) return false;
    const stage = row.state !== "payment" || row.amount !== payment.amount ? "duplicate" : String(result.risk_level) === "1" ? "risk review" : "";
    if (stage) {
      await client.query("update payments set stage=$2,reference=$3 where id=$1",[payment.id,stage,String(result.bank_tran_id || validationId)]);
      await audit(client,row,undefined,"gateway",stage === "duplicate" ? "Extra payment requires reconciliation" : "Gateway flagged payment for verification");
      return false;
    }
    await client.query("update payments set reference=$2 where id=$1",[payment.id,String(result.bank_tran_id || validationId)]);
    return credit(client,payment.id,row);
  });
  return { id:attempt.request_id,issuing };
}
export async function cashAction(account: Account, body: Record<string, unknown>) {
  const action = String(body.action);
  const stage = action === "record" ? "operator" : action === "review" ? "reviewer" : "approver";
  check(hasRole(account,stage),"Cash payment action requires the applicable role.",403);
  return transaction(async client => {
    const { rows: [row] } = await client.query<PortalRequest>("select * from requests where id=$1 for update",[idString(body.id)]);
    check(row,"Request not found.",404);
    check(!restricted(account,row.kind) || stage === "approver","Cash Incentive intake is restricted.",403);
    if (action === "record") {
      check(row.state === "payment" && row.amount>0,"There is no payment due.",409);
      const ref = String(body.reference || "").trim().slice(0,120);
      const date = String(body.date || "");
      check(ref && /^\d{4}-\d{2}-\d{2}$/.test(date) && date<=isoDate(),"Enter a receipt reference and valid payment date.");
      check(String(body.amount) === String(row.amount),"The receipt must match the full amount due.");
      const { rows } = await client.query("select id from payments where request_id=$1 and channel='cash' and stage in ('recorded','reviewed','credited')",[row.id]);
      check(!rows.length,"A cash receipt is already in progress.",409);
      const receipt = await client.query("insert into payments(request_id,channel,stage,amount,reference,receipt_date,actors) values($1,'cash','recorded',$2,$3,$4,$5) on conflict do nothing",
        [row.id,row.amount,ref,date,JSON.stringify({ operator:account.id })]);
      check(receipt.rowCount,"This receipt reference is already recorded.",409);
      await audit(client,row,account,stage,"Cash receipt recorded",{ reference:ref,date,amount:row.amount });
      return { id:row.id, issuing:false };
    }
    const { rows: [payment] } = await client.query("select * from payments where request_id=$1 and id=$2 for update",[row.id,idString(body.payment)]);
    check(payment,"Receipt not found.",404);
    if (action === "refund") {
      const refund = String(body.reference || "").trim().slice(0,120);
      check(refund && payment.stage === "refund due","Enter the completed refund receipt reference.",409);
      await client.query("update payments set stage='refunded',refunded_at=now() where id=$1",[payment.id]);
      await audit(client,row,account,stage,"Full refund recorded",{ reference:refund, amount:payment.amount });
      return { id:row.id,issuing:false };
    }
    check(row.state === "payment","There is no payment due.",409);
    if (action === "review") {
      check(payment.channel === "cash" && payment.stage === "recorded","This receipt is not ready for review.",409);
      await client.query("update payments set stage='reviewed',actors=actors||$2::jsonb where id=$1",[payment.id,JSON.stringify({ reviewer:account.id })]);
      await audit(client,row,account,stage,"Cash receipt verified",{ payment:payment.id });
      return { id:row.id,issuing:false };
    }
    const risk = action === "clear-risk" && payment.stage === "risk review";
    check(risk || (action === "confirm" && payment.channel === "cash" && payment.stage === "reviewed"),"This payment is not ready for approval.",409);
    if (risk) check(String(body.note || "").trim().length>=10,"Record the customer verification evidence.");
    await client.query("update payments set actors=actors||$2::jsonb where id=$1",[payment.id,JSON.stringify({ approver:account.id })]);
    await audit(client,row,account,stage,risk ? "Risk reviewed and cleared" : "Cash receipt confirmed",{ payment:payment.id,note:String(body.note || "").slice(0,1000) });
    return { id:row.id,issuing:await credit(client,payment.id,row,account) };
  });
}
