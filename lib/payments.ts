import { duesRequired, duesRequiredMessage, fullDuesGateway, membershipBalance, renewalPayable } from "./membership-dues";
import { settlementFromToken, settlementPayable } from "./membership-dues-approval";
import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { appOrigin, check, checkField, checkFields, hasRole, idString, InputError, isoDate, manualTesting, mayRead, reference, requestOpen, restricted, transaction, query, type Account, type PortalRequest } from "./db";
import { actionFieldIssues } from "./action-validation";
import { mail, mailConfigured, rateLimit, validEmail } from "./auth";
import { cardTestAmount, cashPaymentState, certificatePaymentState, gatewayCertificateKinds, prepaidCertificateFees, secretariatEmail, titles } from "./catalog";
import { certificateSigningReady } from "./certificates";
import { audit, creditRequest } from "./workflow";
import { queueRequestUpdate } from "./request-realtime";

type Payment = {
  id: string; request_id: string | null; checkout_company_id: string | null;
  channel: string; stage: string; amount: number; gateway_test_amount: number | null;
  actors: { url?: string; session?: string };
};
type CoveredRequest = PortalRequest & { allocated: number };
type Gateway = {store:string;secret:string;base:string};
const sandboxOrigin = "https://sandbox.sslcommerz.com";
function testCardChannel() {
  const channel = process.env.SSL_TEST_CARD_CHANNEL || "visacard";
  check(["visacard","mastercard","amexcard"].includes(channel),"Select a supported card channel for testing.",503);
  return channel;
}

function callbackOrigin() {
  const configured = process.env.SSL_CALLBACK_ORIGIN;
  if (!configured) return appOrigin();
  check(URL.canParse(configured),"The payment callback address is invalid.",503);
  const url = new URL(configured);
  check(url.protocol === "https:" && (configured === url.origin || configured === url.origin + "/"),
    "The payment callback address must be an HTTPS origin.",503);
  return url.origin;
}

function sandboxGateway():Gateway|undefined {
  const {SSL_TEST_STORE:store,SSL_TEST_PASSWORD:secret} = process.env;
  if (store && secret) return {store,secret,base:sandboxOrigin};
}

function gateway():Gateway|undefined {
  const mode = process.env.SSL_MODE;
  if (mode === "sandbox") return sandboxGateway();
  if ((mode !== "live" && mode !== "live-test") || process.env.PORTAL_TEST === "1") return;
  const {SSL_LIVE_STORE:store,SSL_LIVE_PASSWORD:secret} = process.env;
  if (store && secret) return {store,secret,base:"https://securepay.sslcommerz.com"};
}
export type CheckoutMethod = "sslcommerz" | "test" | null;
const scopedCardTesting = () => process.env.SSL_MODE === "sandbox" && !!process.env.SSL_TEST_REQUESTS?.trim();
export function liveTestCheckout() {
  return process.env.SSL_MODE === "live-test";
}
export function cardTestRequest(id?: string): boolean {
  return liveTestCheckout() || (scopedCardTesting() && !!id &&
    !!process.env.SSL_TEST_REQUESTS?.split(",").some(value => value.trim().toLowerCase() === id));
}
function certificateGatewayAllowed() {
  return process.env.SSL_MODE !== "sandbox" || process.env.PORTAL_TEST === "1";
}
export function checkoutMethod(id?: string, kind?: string): CheckoutMethod {
  const allowManualTest = !liveTestCheckout() && !scopedCardTesting() && manualTesting();
  if (kind === "cash-incentive") return gateway() && certificateGatewayAllowed() ? "sslcommerz" : allowManualTest ? "test" : null;
  if (kind && gatewayCertificateKinds.includes(kind)) return gateway() && certificateGatewayAllowed() ? "sslcommerz" : null;
  if (gateway()) return !scopedCardTesting() || cardTestRequest(id) ? "sslcommerz" : null;
  return allowManualTest ? "test" : null;
}

function membershipSandboxConfig() {
  const id = process.env.SSL_MEMBERSHIP_SANDBOX_REQUEST?.toLowerCase();
  const config = sandboxGateway();
  if (config && id && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)) return {id,config};
}

export function membershipSandboxAvailable(id:string) { return membershipSandboxConfig()?.id === id; }

export async function requestOfficePayment(account:Account, body:Record<string,unknown>) {
  check(account.kind === "guest" || (account.kind === "applicant" && account.email_verified), "This service is unavailable for this account.", 403);
  const id = idString(body.id).toLowerCase();
  const [row] = await query<{state:string; paymentPending:boolean; email:string|null}>(`
    select r.state, r.data->>'email' as email, exists (
      select 1 from request_payments p where p.request_id=r.id
      and (p.active_online or p.stage in ('recorded','reviewed','risk review','credited'))
    ) as "paymentPending"
    from requests r where r.id=$1 and r.account_id=$2 and r.kind='membership'`, [id,account.id]);
  check(row, "Request not found.", 404);
  check(row.state === "payment" && !row.paymentPending && !(account.kind === "guest" && membershipSandboxAvailable(id)),
    "Office payment is unavailable for this application. Refresh to check its payment status.", 409);
  checkFields(actionFieldIssues("office-payment",body));
  const replyTo = account.email || (account.kind === "guest" ? row.email : null);
  check(replyTo && validEmail(replyTo), "This application needs a contact email before you can message the Secretariat.",409);
  check(mailConfigured(), "Email delivery is currently unavailable. Please try again later.",503);
  await rateLimit("office-payment",account.id,5,"1 hour");
  const application = reference(id);
  try {
    await mail(secretariatEmail, `Membership payment ${application}`,
      `Application ${application}\nReply to ${replyTo}\n\n${String(body.message).trim()}`, replyTo);
  } catch {
    throw new InputError("The message could not be sent. Please try again.",503);
  }
  return { sent:true };
}

export function sandboxPaymentOutcome(value:unknown) {
  if (value === "success" || value === "failure" || value === "cancel") return value;
}

export async function membershipSandboxVerification(id:string) {
  if (!membershipSandboxAvailable(id)) return;
  const [verified] = await query<{risk_level:number}>(`select risk_level from membership_sandbox_attempts
    where request_id=$1 and verified_at is not null order by verified_at desc limit 1`,[id]);
  return verified;
}

export async function membershipSandboxReturn(outcome:NonNullable<ReturnType<typeof sandboxPaymentOutcome>>, form:FormData) {
  const tran = form.get("tran_id");
  const sandbox = membershipSandboxConfig();
  if (!sandbox || typeof tran!=="string" || !/^SB[a-f\d]{26}$/.test(tran)) return;
  // The guest session selects the application on return. Sandbox verification never credits the payment ledger.
  const path = "/portal/application?sandbox-payment=";
  const [attempt] = await query<{amount:number;verified_at:Date|null}>(`select amount,verified_at from membership_sandbox_attempts
    where transaction_id=$1 and request_id=$2`,[tran,sandbox.id]);
  if (outcome!=="success") return attempt ? path+outcome : undefined;
  const validationId = form.get("val_id");
  if (!attempt || typeof validationId!=="string" || !validationIdPattern.test(validationId)) return path+"unverified";
  if (attempt.verified_at) return path+outcome;
  const result = await validatedPayment(sandbox.config,validationId,tran,attempt.amount);
  if (!result) return path+"unverified";
  await query(`update membership_sandbox_attempts set verified_at=now(),risk_level=$3
    where transaction_id=$1 and request_id=$2 and verified_at is null`,[tran,sandbox.id,Number(result.risk_level)]);
  return path+outcome;
}

async function hostedCheckout(config:Gateway, payload:URLSearchParams, cardChannel?:string) {
  payload.set("store_id",config.store);
  payload.set("store_passwd",config.secret);
  if (cardChannel) payload.set("multi_card_name",cardChannel);
  const response = await fetch(config.base+"/gwprocess/v4/api.php",{method:"POST",body:payload,signal:AbortSignal.timeout(12000)});
  const result = await response.json();
  // The general hosted page can still offer wallets when the store ignores multi_card_name.
  const location = cardChannel ? (Array.isArray(result.desc) ? result.desc : [])
    .find((channel: {gw?:string;redirectGatewayURL?:string}) => channel?.gw === cardChannel)?.redirectGatewayURL : result.GatewayPageURL;
  check(typeof location === "string" && URL.canParse(location),"The gateway could not start payment.",502);
  const target = new URL(location);
  check(response.ok && result.status === "SUCCESS" && target.protocol === "https:" &&
    target.hostname.endsWith(".sslcommerz.com") && !target.username && !target.password,"The gateway could not start payment.",502);
  return {url:target.href,session:result.sessionkey};
}

export async function startMembershipSandbox(account:Account, value:unknown) {
  const id = idString(value).toLowerCase();
  const sandbox = membershipSandboxConfig();
  check(sandbox?.id === id && account.kind === "guest","This application is unavailable for a test payment.",404);
  const [row] = await query<{amount:number}>("select amount from requests where id=$1 and account_id=$2 and kind='membership' and state='payment'",[id,account.id]);
  check(row && row.amount>0,"This application is unavailable for a test payment.",404);
  await rateLimit("membership-sandbox",account.id,20);
  const callback = callbackOrigin()+"/api/payments/sandbox-";
  const cardChannel = testCardChannel();
  const amount = cardTestAmount(row.amount);
  check(amount>=10,"The card test needs at least two digits in the approved fee.",409);
  const tran = "SB"+randomBytes(13).toString("hex");
  const payload = new URLSearchParams({
    total_amount:String(amount),currency:"BDT",tran_id:tran,
    success_url:callback+"success",fail_url:callback+"failure",cancel_url:callback+"cancel",ipn_url:callback+"ipn",
    product_name:"Banglacraft membership test payment",product_category:"Test",product_profile:"non-physical-goods",
    cus_name:"Synthetic Payment Test",cus_email:"payment-test@example.test",cus_phone:"01700000000",
    cus_add1:"Dhaka",cus_country:"Bangladesh",shipping_method:"NO",num_of_item:"1",
  });
  try {
    const {url} = await hostedCheckout(sandbox.config,payload,cardChannel);
    check(new URL(url).origin===sandboxOrigin,"The sandbox returned an invalid checkout address.",502);
    await query("insert into membership_sandbox_attempts(transaction_id,request_id,amount) values($1,$2,$3)",[tran,id,amount]);
    return {path:url};
  } catch {
    check(false,"SSLCommerz could not open its sandbox checkout. Try again later.",502);
  }
}

async function selectCheckout(client: PoolClient, account: Account, body: Record<string, unknown>, test = false, settlementToken?: string) {
  const selected = Array.isArray(body.ids) ? body.ids : null;
  const cart = selected !== null;
  const ids = selected ? [...new Set(selected.map(value => idString(value).toLowerCase()))] : [idString(body.id)];
  checkField(ids.length,"ids","Select at least one application to pay for.");
  check(cart ? account.kind === "member" && account.company_id : account.kind !== "staff","Payment is unavailable for this account.",403);
  const { rows } = await client.query<PortalRequest>("select * from requests where id=any($1::uuid[]) order by id for update",[ids]);
  check(rows.length === ids.length && rows.every(row => (row.kind==="dues-settlement" ? !!settlementToken : requestOpen(row.kind)) && mayRead(account,row) &&
    (account.kind !== "guest" || row.kind === "membership") &&
    (cart ? row.kind === "cash-incentive" && row.company_id === account.company_id : row.kind !== "cash-incentive")),
  "Payment is unavailable for this selection.",403);
  for (const row of rows) {
    if (duesRequired(row.kind)) check((await membershipBalance(row.company_id,client))?.current,duesRequiredMessage,409);
    if (row.kind==="renewal" && Array.isArray(row.data.dues) && !test) check(fullDuesGateway(),"Full-price membership checkout is unavailable. Contact the Secretariat.",503);
    if (row.kind==="renewal") check(await renewalPayable(client,row),"This renewal balance changed. Restart the renewal or contact the Secretariat.",409);
    if (row.kind==="dues-settlement") check(settlementToken && await settlementPayable(client,row,settlementToken),"This settlement is no longer payable.",409);
  }
  check(rows.every(row => awaitingPayment(row) && row.amount >= (test ? 1 : 10)),"Only applications awaiting payment can be paid.",409);
  check(!test || !gatewayCertificateKinds.includes(rows[0].kind),"This service requires payment through SSLCommerz.",409);
  const { rows: [previous] } = await client.query<Payment>(`select p.* from request_payments rp join payments p on p.id=rp.id
      where rp.request_id=any($1::uuid[]) and (rp.active_online
        or (rp.channel='cash' and rp.stage in ('recorded','reviewed') and $2))
      order by rp.created_at desc limit 1`,[ids,cart || test || ["membership","renewal"].includes(rows[0].kind)]);
  const amount = rows.reduce((sum,row) => sum + row.amount,0);
  check(amount <= 2147483647,"Select fewer applications for this checkout.");
  return { cart,ids,rows,previous,amount };
}
async function createCheckout(client: PoolClient, account: Account, selection: Awaited<ReturnType<typeof selectCheckout>>, tran: string | null, gatewayTestAmount: number | null = null) {
  const {cart,rows,ids,amount,previous} = selection;
  check(!previous,"A payment for this selection is already being processed. Refresh to see its status.",409);
  const { rows:[payment] } = await client.query<Payment>(`insert into payments(request_id,checkout_company_id,channel,stage,amount,gateway_id,reference,gateway_test_amount)
    values($1,$2,$3,'created',$4,$5,$6,$7) returning *`,[cart ? null : rows[0].id,cart ? account.company_id : null,
    tran ? "online" : "test",amount,tran,tran ? null : "Test confirmation",gatewayTestAmount]);
  if (cart) {
    await client.query(`insert into payment_allocations(payment_id,request_id,amount)
      select $1,id,amount from requests where id=any($2::uuid[])`,[payment.id,ids]);
  }
  return payment;
}
async function updateOnlineAttempt(tran: string, previousStage: "created" | "started", stage: string,
  checkout?: Awaited<ReturnType<typeof hostedCheckout>>) {
  await transaction(async client => {
    const {rows} = await client.query<{request_id:string}>(`with updated as (
      update payments set stage=$3,actors=coalesce($4::jsonb,actors)
      where gateway_id=$1 and stage=$2 returning id
    ) select rp.request_id from updated join request_payments rp on rp.id=updated.id`,
    [tran,previousStage,stage,checkout ? JSON.stringify(checkout) : null]);
    for (const row of rows) queueRequestUpdate(client,row.request_id);
  });
}
export async function startSettlementCheckout(token: string) {
  check(fullDuesGateway(),"Full-price membership checkout is unavailable. Contact the Secretariat.",503);
  const settlement = await settlementFromToken(token);
  check(settlement?.state==="payment","This settlement link is unavailable.",404);
  const [account] = await query<Account>("select a.* from accounts a join requests r on r.account_id=a.id where r.id=$1",[settlement.id]);
  check(account,"This settlement link is unavailable.",404);
  return startPayment(account,{id:settlement.id},token);
}

export async function startPayment(account: Account, body: Record<string, unknown>, settlementToken?: string) {
  const config = gateway();
  check(config,"Online payment is currently unavailable. Try again later.",503);
  const origin = callbackOrigin();
  const attempt = await transaction(async client => {
    const selection = await selectCheckout(client,account,body,false,settlementToken);
    const {cart,ids,rows,previous,amount} = selection;
    const kind = rows[0].kind;
    const gatewayCertificate = gatewayCertificateKinds.includes(kind);
    if (gatewayCertificate || cart) {
      check(certificateGatewayAllowed(),"Online payment is temporarily unavailable for this service. Contact the Secretariat for an update.",503);
      for (const row of rows) {
        check(await certificateSigningReady(row,client),"Online payment is temporarily unavailable for this service. Contact the Secretariat for an update.",503);
      }
    }
    const fullDues = kind==="dues-settlement" || kind==="renewal" && Array.isArray(rows[0].data.dues);
    const scopedTest = !fullDues && !cart && !gatewayCertificate && scopedCardTesting();
    check(!scopedTest || cardTestRequest(ids[0]),"Online payment testing is unavailable for this selection.",403);
    if (!cart && previous?.stage === "started" && previous.actors.url) return { url:previous.actors.url };
    const cardChannel = scopedTest ? testCardChannel() : undefined;
    const testAmount = !fullDues && (liveTestCheckout() || scopedTest) ? cardTestAmount(amount) : null;
    const tran = "BC" + randomBytes(13).toString("hex");
    const payment = await createCheckout(client,account,selection,tran,testAmount);
    const product = cart ? `Cash Incentive ${reference(payment.id)}` :
      gatewayCertificate ? `${titles[kind]} ${reference(rows[0].id)}` : reference(rows[0].id);
    return { row:rows[0],tran,amount:testAmount ?? amount,cardChannel,product };
  });
  if (!attempt.row) return { path:attempt.url };
  const [company] = await query("select profile from companies where id=$1",[attempt.row.company_id]);
  const details = company?.profile || attempt.row.data;
  const phone = String(details.phone || "").replace(/[^0-9+]/g,"");
  if (!phone) {
    await updateOnlineAttempt(attempt.tran,"created","failed");
    check(false,"Ask the office to add a telephone number to your profile before paying online.",409);
  }
  const payload = new URLSearchParams({
    total_amount:String(attempt.amount),currency:"BDT",tran_id:attempt.tran,
    success_url:origin+"/api/payments/success",fail_url:origin+"/api/payments/failure",cancel_url:origin+"/api/payments/cancel",
    ipn_url:origin+"/api/payments/ipn", product_name:attempt.product,product_category:"Association services",product_profile:"non-physical-goods",
    cus_name:account.name.slice(0,50),cus_email:account.email || "",cus_phone:phone.slice(0,20),
    cus_add1:String(details.address || "Bangladesh").slice(0,50),cus_country:"Bangladesh",shipping_method:"NO",num_of_item:"1",
  });
  try {
    const checkout = await hostedCheckout(config,payload,attempt.cardChannel);
    await updateOnlineAttempt(attempt.tran,"created","started",checkout);
    return { path:checkout.url };
  } catch {
    await updateOnlineAttempt(attempt.tran,"created","failed");
    check(false,"The gateway could not start payment. Try again later.",502);
  }
}
async function lockCoveredRequests(client: PoolClient, paymentId: string) {
  // Take request locks in the same order as checkout before locking the payment.
  return (await client.query<CoveredRequest>(`select r.*,p.amount as allocated from request_payments p
    join requests r on r.id=p.request_id where p.id=$1 order by r.id for update of r`,[paymentId])).rows;
}
const awaitingPayment = (row: PortalRequest) => prepaidCertificateFees.has(row.kind) ? row.state === certificatePaymentState :
  row.state === "payment" || row.kind === "cash-incentive" && row.state === cashPaymentState;
async function payable(client: PoolClient, payment: Payment, rows: CoveredRequest[]) {
  if (!rows.length || rows.some(row => !awaitingPayment(row) || row.amount !== row.allocated) ||
    rows.reduce((sum,row) => sum+row.allocated,0) !== payment.amount) return false;
  if (payment.checkout_company_id && rows.some(row => row.kind !== "cash-incentive" || row.company_id !== payment.checkout_company_id)) return false;
  if (rows.some(row => row.state === cashPaymentState) && !payment.checkout_company_id) return false;
  for (const row of rows) {
    if (row.kind==="renewal" && !await renewalPayable(client,row)) return false;
    if (row.kind==="dues-settlement" && (payment.channel!=="online" || !await settlementPayable(client,row))) return false;
  }
  const gatewayCertificate = gatewayCertificateKinds.includes(rows[0].kind);
  if (gatewayCertificate && payment.channel !== "online") return false;
  const singlePayment = gatewayCertificate || ["cash-incentive","membership","renewal","dues-settlement"].includes(rows[0].kind);
  const conflict = await client.query(`select 1 from request_payments where request_id=any($1::uuid[]) and id<>$2
    and (stage='credited' or ($3 and (stage='risk review' or ($4 and stage in ('recorded','reviewed'))))) limit 1`,
  [rows.map(row => row.id),payment.id,singlePayment,payment.channel === "online"]);
  return !conflict.rowCount;
}
async function credit(client: PoolClient, payment: Payment, rows: CoveredRequest[], actor?: Account) {
  await client.query("update payments set stage='credited',settled_at=now() where id=$1",[payment.id]);
  const issuingIds: string[] = [];
  for (const row of rows) {
    if (await creditRequest(client,payment.id,row,actor,payment.channel === "test" || payment.gateway_test_amount !== null)) issuingIds.push(row.id);
  }
  return issuingIds;
}
export async function confirmTestPayment(account: Account, body: Record<string, unknown>) {
  check(checkoutMethod() === "test","Test payments are unavailable.",404);
  check(body.confirmed === true,"Confirm the test payment to continue.");
  return transaction(async client => {
    const selection = await selectCheckout(client,account,body,true);
    const payment = await createCheckout(client,account,selection,null);
    const rows = selection.rows.map(row => ({ ...row,allocated:row.amount }));
    check(await payable(client,payment,rows),"This payment is already settled or under review.",409);
    const issuingIds = await credit(client,payment,rows,account);
    const path = selection.cart ? `/portal/cart/payment/${payment.id}` : `/portal/${account.kind === "guest" ? "application" : "request"}/${rows[0].id}`;
    return { path,issuingIds };
  });
}
async function checkFailedCheckout(config: NonNullable<ReturnType<typeof gateway>>, attempt: Payment, tran: string) {
  if (attempt.stage !== "started" || !attempt.actors.session) return;
  const url = new URL(config.base+"/validator/api/merchantTransIDvalidationAPI.php");
  url.search = new URLSearchParams({ sessionkey:attempt.actors.session,store_id:config.store,store_passwd:config.secret,format:"json" }).toString();
  const result = await fetch(url,{ signal:AbortSignal.timeout(5000) })
    .then(response => response.ok ? response.json() : null).catch(() => null);
  if (result?.APIConnect !== "DONE" || result.tran_id !== tran || result.sessionkey !== attempt.actors.session) return;
  if (result.status === "FAILED" || result.status === "CANCELLED") {
    await updateOnlineAttempt(tran,"started",result.status.toLowerCase());
  }
}

const validationIdPattern = /^[A-Za-z0-9_-]{5,100}$/;

async function validatedPayment(config:Gateway, validationId:string, tran:string, amount:number) {
  const url = new URL(config.base+"/validator/api/validationserverAPI.php");
  url.search = new URLSearchParams({val_id:validationId,store_id:config.store,store_passwd:config.secret,format:"json"}).toString();
  const response = await fetch(url,{signal:AbortSignal.timeout(12000)}).catch(()=>undefined);
  check(response?.ok,"Payment validation is temporarily unavailable.",502);
  const result = await response.json();
  if (["VALID","VALIDATED"].includes(result.status) && result.tran_id===tran && result.currency==="BDT" &&
    (!result.currency_type || result.currency_type==="BDT") && Number(result.amount)===amount &&
    Number(result.currency_amount ?? result.amount)===amount && ["0","1"].includes(String(result.risk_level))) return result;
}

export async function gatewayNotification(event: string, form: FormData) {
  const config = gateway();
  const tran = String(form.get("tran_id") || "");
  const validationId = String(form.get("val_id") || "");
  if (!/^BC[a-f0-9]{26}$/.test(tran)) return { path:"/portal/payment/status",issuingIds:[] };
  const [attempt] = await query<Payment & {kind:string | null;guest_application:boolean}>(`select p.*,r.kind,
    coalesce(a.kind='guest',false) as guest_application
    from payments p left join requests r on r.id=p.request_id left join accounts a on a.id=r.account_id
    where p.gateway_id=$1`,[tran]);
  if (!attempt) return { path:"/portal/payment/status",issuingIds:[] };
  const gatewayCertificate = attempt.kind && gatewayCertificateKinds.includes(attempt.kind);
  const path = attempt.kind==="dues-settlement" ? "/dues-settlement" : attempt.checkout_company_id ? `/portal/cart/payment/${attempt.id}` :
    `/portal/${attempt.guest_application ? "application" : gatewayCertificate ? "request" : "payment"}/${attempt.request_id}`;
  if ((gatewayCertificate || attempt.checkout_company_id) && !certificateGatewayAllowed()) return { path,issuingIds:[] };
  if (config && (event === "failure" || event === "cancel")) await checkFailedCheckout(config,attempt,tran);
  if (!config || !["success","ipn"].includes(event) || !validationIdPattern.test(validationId)) {
    return { path,issuingIds:[] };
  }
  const result = await validatedPayment(config,validationId,tran,attempt.gateway_test_amount ?? attempt.amount);
  if (!result) return { path,issuingIds:[] };
  const issuingIds = await transaction(async client => {
    const rows = await lockCoveredRequests(client,attempt.id);
    const { rows: [payment] } = await client.query<Payment>("select * from payments where id=$1 for update",[attempt.id]);
    if (payment.stage === "credited") return rows.filter(row => row.state === "issuing").map(row => row.id);
    if (["refund due","refunded","risk review","duplicate"].includes(payment.stage)) return [];
    const stage = !(await payable(client,payment,rows)) ? "duplicate" : String(result.risk_level) === "1" ? "risk review" : "";
    if (stage) {
      await client.query("update payments set stage=$2,reference=$3 where id=$1",[payment.id,stage,String(result.bank_tran_id || validationId)]);
      for (const row of rows) {
        await audit(client,row,undefined,"gateway",stage === "duplicate" ? "Extra payment requires reconciliation" : "Gateway flagged payment for verification",{ payment:payment.id,amount:row.allocated });
      }
      return [];
    }
    await client.query("update payments set reference=$2 where id=$1",[payment.id,String(result.bank_tran_id || validationId)]);
    return credit(client,payment,rows);
  });
  return { path,issuingIds };
}
export async function cashAction(account: Account, body: Record<string, unknown>) {
  const action = String(body.action);
  const stage = action === "record" ? "operator" : action === "review" ? "reviewer" : "approver";
  check(hasRole(account,stage),"Cash payment action requires the applicable role.",403);
  const id = idString(body.id).toLowerCase();
  return transaction(async client => {
    if (action === "clear-risk") {
      const paymentId = idString(body.payment);
      const rows = await lockCoveredRequests(client,paymentId);
      check(rows.some(row => row.id === id),"Payment not found.",404);
      const { rows: [payment] } = await client.query<Payment>("select * from payments where id=$1 for update",[paymentId]);
      check(payment.stage === "risk review" && await payable(client,payment,rows),"This payment is not ready for approval.",409);
      const note = String(body.note || "").trim().slice(0,1000);
      checkField(note.length>=10,"note","Record at least 10 characters of customer verification evidence.");
      await client.query("update payments set actors=actors||$2::jsonb where id=$1",[payment.id,JSON.stringify({ approver:account.id })]);
      for (const row of rows) {
        await audit(client,row,account,stage,"Risk reviewed and cleared",{ payment:payment.id,amount:row.allocated,note });
      }
      return { id,issuingIds:await credit(client,payment,rows,account) };
    }
    const { rows: [row] } = await client.query<PortalRequest>("select * from requests where id=$1 for update",[id]);
    check(row,"Request not found.",404);
    check(!gatewayCertificateKinds.includes(row.kind) && row.kind!=="dues-settlement","This service requires payment through SSLCommerz.",409);
    check(!restricted(account,row.kind) || stage === "approver","Cash Incentive intake is restricted.",403);
    if (action === "record") {
      check(row.state === "payment" && row.amount>0,"There is no payment due.",409);
      const ref = String(body.reference || "").trim().slice(0,120);
      const date = String(body.date || "");
      checkFields(actionFieldIssues("cash",{action:"record",reference:ref,date,amount:body.amount,expectedAmount:row.amount},isoDate()));
      const { rows } = await client.query(`select id from request_payments where request_id=$1
        and ((channel='cash' and stage in ('recorded','reviewed','credited')) or ($2 and active_online))`,[row.id,["cash-incentive","membership","renewal"].includes(row.kind)]);
      check(!rows.length,"A payment is already in progress.",409);
      if (row.kind==="renewal") {
        await client.query("select pg_advisory_xact_lock(hashtextextended(lower($1),41723063))",[ref]);
        const used = await client.query(`select 1 from historical_receipts where lower(reference)=lower($1)
          union all select 1 from membership_dues_changes where kind='receipt' and state='approved' and lower(details->>'reference')=lower($1)`,[ref]);
        checkField(!used.rowCount,"reference","This receipt reference is already recorded.",409);
      }
      const receipt = await client.query("insert into payments(request_id,channel,stage,amount,reference,receipt_date,actors) values($1,'cash','recorded',$2,$3,$4,$5) on conflict do nothing",
        [row.id,row.amount,ref,date,JSON.stringify({ operator:account.id })]);
      checkField(receipt.rowCount,"reference","This receipt reference is already recorded.",409);
      await audit(client,row,account,stage,"Cash receipt recorded",{ reference:ref,date,amount:row.amount });
      return { id,issuingIds:[] };
    }
    const { rows: [payment] } = await client.query<Payment>("select * from payments where request_id=$1 and id=$2 for update",[row.id,idString(body.payment)]);
    check(payment,"Receipt not found.",404);
    if (action === "refund") {
      const refund = String(body.reference || "").trim().slice(0,120);
      check(payment.stage === "refund due","This payment is unavailable for a refund.",409);
      checkField(refund,"reference","Enter the completed refund receipt reference.",409);
      await client.query("update payments set stage='refunded',refunded_at=now() where id=$1",[payment.id]);
      await audit(client,row,account,stage,"Full refund recorded",{ reference:refund, amount:payment.gateway_test_amount ?? payment.amount });
      return { id,issuingIds:[] };
    }
    check(row.state === "payment","There is no payment due.",409);
    if (action === "review") {
      check(payment.channel === "cash" && payment.stage === "recorded","This receipt is not ready for review.",409);
      await client.query("update payments set stage='reviewed',actors=actors||$2::jsonb where id=$1",[payment.id,JSON.stringify({ reviewer:account.id })]);
      await audit(client,row,account,stage,"Cash receipt verified",{ payment:payment.id });
      return { id,issuingIds:[] };
    }
    const rows = [{ ...row,allocated:payment.amount }];
    check(action === "confirm" && payment.channel === "cash" && payment.stage === "reviewed" &&
      await payable(client,payment,rows),"This payment is not ready for approval.",409);
    await client.query("update payments set actors=actors||$2::jsonb where id=$1",[payment.id,JSON.stringify({ approver:account.id })]);
    await audit(client,row,account,stage,"Cash receipt confirmed",{ payment:payment.id,note:String(body.note || "").slice(0,1000) });
    return { id,issuingIds:await credit(client,payment,rows,account) };
  });
}
