import { expect, test, type APIRequestContext, type Page, type TestInfo, type WebSocket as BrowserSocket } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mock } from "node:test";
import pg from "pg";
import WebSocket from "ws";
import { POST as paymentReturn } from "../app/api/payments/[event]/route";
import { cardTestAmount, certificatePaymentState, fiscalYear, nocBondedApplication, titles } from "../lib/catalog";
import { hashPassword } from "../lib/auth";
import { materializeAnnualDues, membershipBalance, reminderWindow } from "../lib/membership-dues";
import { promoteAssociateMembers } from "../lib/membership-category";
import { previewDuesReminders, sendDuesReminders } from "../lib/membership-dues-jobs";
import { issue } from "../lib/certificates";
import { isoDate, reference as cashReference, transaction, type Account, type PortalRequest } from "../lib/db";
import { cardTestRequest, cashAction, checkoutMethod, gatewayNotification, membershipSandboxReturn, membershipSandboxVerification, startMembershipSandbox, startPayment, startSettlementCheckout } from "../lib/payments";
import { report } from "../lib/read-model";
import { creditRequest, updateRequest } from "../lib/workflow";

const base = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3215";
const db = new pg.Pool({ connectionString:process.env.DATABASE_URL });
const fakePdf = Buffer.from("%PDF-1.4\nDevelopment attachment\n%%EOF");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XKx0AAAAASUVORK5CYII=","base64");
const testRealtime = process.env.PLAYWRIGHT_REALTIME === "1";
const applicantPassword = "SyntheticApplicant!12345";

async function legacyGuest(page: Page, data: object = {}) {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  const { rows:[account] } = await db.query(`insert into accounts(username,name,kind,enabled,must_change)
    values($1,'Membership applicant','guest',true,false) returning id`,[`guest-${randomBytes(32).toString("base64url")}`]);
  await db.query("insert into sessions values($1,$2,now()+interval '30 days')",[hash,account.id]);
  await page.context().addCookies([{name:"bc_application",value:token,url:base,httpOnly:true}]);
  const { rows:[request] } = await db.query(`insert into requests(kind,account_id,data,year)
    values('membership',$1,$2,$3) returning id`,[account.id,data,new Date().getFullYear()+1]);
  return request.id as string;
}

async function watchMembership(page: Page) {
  let connected: BrowserSocket | undefined;
  const watch = (socket: BrowserSocket) => {
    if (!socket.url().includes("/ws/membership-status/")) return;
    socket.on("framereceived", ({ payload }) => { if (payload === "ready") connected = socket; });
  };
  page.on("websocket", watch);
  try {
    await page.reload();
    await expect.poll(() => Boolean(connected), { timeout: 10000 }).toBe(true);
    return () => connected!.waitForEvent("framereceived", { predicate: frame => frame.payload === "membership-updated", timeout: 5000 });
  } finally {
    page.off("websocket", watch);
  }
}

async function expectReviewerProgress(page: Page, timeout = 5000) {
  const progress = page.getByRole("heading", { name: "Membership review progress" }).locator("..");
  const current = progress.locator('[aria-current="step"]');
  await expect(current).toHaveText("Current step", { timeout });
  await expect(current.locator("../dt")).toHaveText("Reviewer", { timeout });
  await expect(progress.getByText("Operator verification", { exact: true }).locator("../dd")).toHaveText("Complete");
  await expect(page.getByRole("status").filter({hasText:"Operator verification complete. Reviewer is the current step."})).toHaveCount(1);
  const history = page.getByRole("heading", {name:"Request timeline"}).locator("../ol");
  await expect(history.getByText("Forwarded to Reviewer", { exact: true }).locator("..")).toContainText("Operator verification complete");
}

async function membershipHandshake(id: string, view: string, cookie?: string, origin = base) {
  const url = new URL(`/ws/membership-status/${id}?view=${view}`, base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return new Promise<number>((resolve, reject) => {
    const socket = new WebSocket(url, { origin, headers: cookie ? { cookie } : {}, handshakeTimeout: 5000 });
    socket.once("error", reject);
    socket.once("open", () => { socket.close(); resolve(101); });
    socket.once("unexpected-response", (_request, response) => {
      response.resume();
      resolve(response.statusCode!);
      socket.terminate();
    });
  });
}
test("card tests charge the first two digits of the fee", () => {
  expect([20000,43590,125000,45,450].map(cardTestAmount)).toEqual([20,43,12,45,45]);
});

test("request history explains older uploads, live test charges and handoffs without exposing office notes", async ({ browser,page }) => {
  const id = await legacyGuest(page,{company:"Synthetic Timeline Crafts"});
  const response = await page.request.post(base+"/api/portal/application-upload",{headers:{origin:base},multipart:{
    id,category:"trade",file:{name:"Historic trade licence.png",mimeType:"image/png",buffer:png},
  }});
  expect(response.status(),await response.text()).toBe(200);
  await db.query("update audit set detail=detail-'name' where request_id=$1 and action='Document uploaded'",[id]);
  const {rows:[staffAccount]} = await db.query("select id,name from accounts where staff_username='STAFF002'");
  const {rows:[payment]} = await db.query(`insert into payments(request_id,channel,stage,amount,gateway_test_amount,settled_at)
    values($1,'online','credited',20000,20,now()) returning id`,[id]);
  await db.query("update requests set amount=20000,state='reviewer' where id=$1",[id]);
  await db.query(`insert into audit(request_id,actor,role,action,detail) values
    ($1,null,'guest','Submitted','{}'),
    ($1,null,'test','Test payment confirmed',jsonb_build_object('payment',$2::uuid,'amount',20000)),
    ($1,$3,'operator','Corrections requested','{"note":"Please upload a clearer scan."}'),
    ($1,$3,'operator','Forwarded','{"note":"Confidential office review."}')`,[id,payment.id,staffAccount.id]);

  await page.goto(`/portal/application/${id}`);
  const history = page.getByRole("heading",{name:"Request timeline"}).locator("../ol");
  await expect(history.getByText("Trade licence · Historic trade licence.png",{exact:true})).toBeVisible();
  await expect(history.getByText("Membership application submitted",{exact:true})).toBeVisible();
  await expect(history.getByText("SSLCommerz · ৳20 · Awaiting Operator verification",{exact:true})).toBeVisible();
  await expect(history.getByText("Forwarded to Reviewer",{exact:true})).toBeVisible();
  await expect(history.getByText("Please upload a clearer scan.",{exact:true})).toBeVisible();
  await expect(history.getByText("Confidential office review.",{exact:true})).toHaveCount(0);
  await expect(history.getByText(staffAccount.name)).toHaveCount(0);
  await expect(history.locator("time").first()).toHaveText(/\d{1,2}:\d{2}/);

  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF002");
  await office.goto(`/portal/request/${id}`);
  const audit = office.getByRole("heading",{name:"Audit history"}).locator("../ol");
  await expect(audit.getByText(`${staffAccount.name} · Operator`,{exact:true})).toHaveCount(2);
  await expect(audit.getByText("Trade licence · Historic trade licence.png",{exact:true})).toBeVisible();
  await expect(audit.getByText("Confidential office review.",{exact:true})).toBeVisible();
  await office.close();
});

test("Back Office correction reasons reach applicants and members by email and in their forms", async ({ browser,page }) => {
  const applicant = await browser.newPage({baseURL:base});
  const email = `corrections-${randomBytes(6).toString("hex")}@example.test`;
  await registerApplicant(applicant,email);
  await serviceMember(page);
  const {rows:[applicantAccount]} = await db.query("select id,email,company_id from accounts where email=$1",[email]);
  const {rows:[memberAccount]} = await db.query("select id,email,company_id from accounts where username='0001'");

  const operator = await browser.newPage({baseURL:base});
  const reviewer = await browser.newPage({baseURL:base});
  const approver = await browser.newPage({baseURL:base});
  await staff(operator,"STAFF001");
  await staff(reviewer,"STAFF002");
  await staff(approver,"STAFF003");

  for (const {kind,state,office} of [
    {kind:"membership",state:"operator",office:operator},
    {kind:"letter",state:"reviewer",office:reviewer},
    {kind:"origin",state:"approver",office:approver},
    {kind:"noc",state:"operator",office:operator},
    {kind:"cash-incentive",state:"approver",office:approver},
  ]) await test.step(titles[kind],async () => {
    const owner = kind==="membership" ? applicantAccount : memberAccount;
    const recipient = kind==="membership" ? applicant : page;
    const {rows:[row]} = await db.query(`insert into requests(kind,state,account_id,company_id,year)
      values($1,$2,$3,$4,$5) returning id`,[kind,state,owner.id,owner.company_id,fiscalYear()]);
    const path = `/portal/request/${row.id}`;
    const note = `Please correct the details for ${titles[kind]}.\nঠিকানা সংশোধন করুন।`;
    await office.goto(path);
    await office.getByText("Request corrections",{exact:true}).click();
    await office.getByLabel(/^Reason Shared with the applicant/).fill(note);
    const decision = office.waitForResponse(response => response.url().endsWith("/api/portal/decision") && response.request().method()==="POST");
    await office.getByRole("button",{name:"Send correction request"}).click();
    expect((await decision).status()).toBe(200);

    const {rows:[message]} = await db.query(`select recipient,body from dev_mail
      where subject='Corrections requested' and body like $1`,[`%${cashReference(row.id)}%`]);
    expect(message).toEqual({recipient:owner.email,body:expect.stringContaining(note)});
    expect(message.body).toContain(`${base}${path}`);

    await recipient.goto(path);
    const notice = recipient.getByRole("region",{name:"Corrections requested"});
    await expect(notice.getByText(note)).toBeVisible();
    expect(await notice.locator("p").innerText()).toBe(note);
    await notice.getByRole("link",{name:"Make corrections"}).click();
    await expect(recipient).toHaveURL(`${base}${path}/edit`);
    await expect(notice.getByText(note)).toBeVisible();
    await expect(recipient.getByRole("button",{name:"Resubmit request"})).toBeVisible();
  });
});

test("a legacy membership correction form shows the latest saved reason without emailing an unverified address", async ({ browser,page }) => {
  const id = await legacyGuest(page,{company:"Synthetic Returned Application"});
  const email = `guest-${randomBytes(6).toString("hex")}@example.test`;
  await db.query("update accounts set email=$2 where id=(select account_id from requests where id=$1)",[id,email]);
  await db.query("update requests set state='operator' where id=$1",[id]);
  await db.query(`insert into audit(request_id,role,action,detail) values
    ($1,'reviewer','Corrections requested','{"note":"Please replace the older attachment."}'),
    ($1,'operator','Forwarded','{"note":"Confidential office review."}')`,[id]);
  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF001");
  const note = "Please check the registered address.";
  await api(office.request,"decision",{id,action:"correct",note});
  const {rows} = await db.query("select recipient from dev_mail where recipient=$1",[email]);
  expect(rows).toHaveLength(0);

  await page.goto(`/portal/application/${id}/edit`);
  const notice = page.getByRole("region",{name:"Corrections requested"});
  await expect(notice.getByText(note)).toBeVisible();
  await expect(page.getByText("Please replace the older attachment.")).toHaveCount(0);
  await expect(page.getByText("Confidential office review.")).toHaveCount(0);
});

test("membership handoff catches up while Redis is offline", async ({ browser, page }) => {
  test.skip(process.env.PLAYWRIGHT_REALTIME_OUTAGE !== "1", "Requires the isolated Redis service to be stopped.");
  const id = await legacyGuest(page,{company:"Realtime Fallback Crafts"});
  await db.query("update requests set amount=20000,state='operator' where id=$1", [id]);
  await db.query("insert into payments(request_id,channel,stage,amount,settled_at) values($1,'cash','credited',20000,now())", [id]);
  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF002");
  await page.goto(`/portal/application/${id}`);
  await expect(page.locator('[aria-current="step"]').locator("../dt")).toHaveText("Operator verification");
  expect(await membershipHandshake(id,"guest",`bc_application=${(await page.context().cookies()).find(cookie=>cookie.name==="bc_application")!.value}`)).toBe(503);
  await api(office.request,"decision",{id,action:"advance"});
  await expectReviewerProgress(page,20000);
  await office.close();
});
async function api(context:APIRequestContext, route:string, body:object, status = 200) {
  const result = await context.post(base+"/api/portal/"+route,{ headers:{ origin:base },data:body });
  expect(result.status(),await result.text()).toBe(status);
  return result.json();
}
async function upload(context:APIRequestContext,id:string,category:string,content = fakePdf) {
  const result = await context.post(base+"/api/portal/upload",{ headers:{origin:base}, multipart:{
    id,category,file:{ name:category+(content===png ? ".png" : ".pdf"), mimeType:content===png ? "image/png" : "application/pdf",buffer:content },
  } });
  expect(result.status(),await result.text()).toBe(200);
  return result.json();
}

function twoPageAttachment(paddingBytes = 0, hasForm = false) {
  const comment = "% Synthetic uncompressed scan content for upload testing\n";
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R${hasForm ? " /AcroForm << /Fields [] >>" : ""} >>`,
    "<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 600] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
    ...[["1 0 0 rg 0 0 600 800 re f",735],["0 0 1 rg 0 0 800 600 re f",535]].map(([paint,y],index) =>
      `${paint}\n1 1 1 rg BT /F1 12 Tf 36 ${y} Td (Synthetic statement 419358) Tj ET\n`+
        (index===1 ? comment.repeat(Math.ceil(paddingBytes/comment.length)) : "")).map(stream =>
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let data = "%PDF-1.4\n";
  const offsets = objects.map((object,index) => {
    const offset = data.length;
    data += `${index+1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = data.length;
  data += `xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for (const offset of offsets) data += `${String(offset).padStart(10,"0")} 00000 n \n`;
  return Buffer.from(data+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test("applicants preview selected and saved supporting documents from the upload form", async ({page,browser}) => {
  await registerApplicant(page,`preview-${Date.now()}@example.test`);
  await page.getByRole("link",{name:"Become a Member",exact:true}).click();
  await page.getByLabel("1. Name of the firm (block letters)").fill("Draft Preview Workshop");
  const jpeg = Buffer.from(await page.evaluate(() => document.createElement("canvas").toDataURL("image/jpeg").split(",")[1]),"base64");
  const image = {name:"Draft bank scan.png",mimeType:"image/png",buffer:png};
  const statement = {name:"Draft bank statement.pdf",mimeType:"application/pdf",buffer:twoPageAttachment()};
  const uploadField = page.locator('input[name="file-bank"]');
  await uploadField.setInputFiles([image,{name:"Draft second scan.jpg",mimeType:"image/jpeg",buffer:jpeg},statement]);
  const preview = page.getByRole("dialog");
  const openFile = (name:string) => page.getByRole("button",{name,exact:true}).click();
  await openFile("Draft second scan.jpg");
  await expect(preview.getByRole("img",{name:"Draft second scan.jpg"})).toHaveAttribute("src",/^blob:/);
  await expect(preview.getByText("File 2 of 3")).toBeVisible();
  await preview.getByRole("button",{name:"Next attachment"}).click();
  await expect(preview.getByText("Page 1 of 2")).toBeVisible();
  await preview.getByRole("button",{name:"Next page"}).click();
  await expect(preview.getByRole("img",{name:"PDF page 2"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(page).toHaveURL(base+"/portal/new/membership");
  await expect(page.getByRole("button",{name:"Draft second scan.jpg"})).toBeFocused();

  await uploadField.setInputFiles([image,statement]);
  await expect(page.getByRole("button",{name:"Draft second scan.jpg"})).toHaveCount(0);
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+\/edit$/);
  await page.reload();
  const id = page.url().split("/").at(-2)!;
  await expect(page.getByText("Ready to upload",{exact:true})).toHaveCount(0);
  await openFile(image.name);
  const source = (await preview.getByRole("img",{name:image.name}).getAttribute("src"))!;
  expect(source).toMatch(/^\/api\/files\/.*\?inline=1$/);
  await expect(preview.getByRole("img",{name:image.name})).toBeVisible();
  const pdfRequest = page.waitForRequest(request => request.url().includes("/api/files/") && !!request.headers().range);
  await preview.getByRole("button",{name:"Next attachment"}).click();
  await expect(preview.getByRole("img",{name:"PDF page 1"})).toBeVisible();
  const pdfUrl = (await pdfRequest).url();
  await preview.getByRole("button",{name:"Close preview"}).click();
  const {rows:stored} = await db.query("select name,content from assets where request_id=$1 order by name",[id]);
  expect(stored).toEqual([{name:image.name,content:image.buffer},{name:statement.name,content:statement.buffer}]);
  const other = await browser.newPage({baseURL:base});
  await registerApplicant(other,`unrelated-preview-${Date.now()}@example.test`);
  expect((await other.request.get(source)).status()).toBe(404);
  expect((await other.request.get(pdfUrl,{headers:{Range:"bytes=0-31"}})).status()).toBe(404);
  await other.close();
});

test("Back Office previews separate PNG and JPG attachments and pages of a PDF", async ({page,browser}) => {
  const id = await legacyGuest(page,{company:"Synthetic Document Preview"});
  await page.goto("/membership");
  const makeImage = (mimeType: string) => page.evaluate(type => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 900;
    const context = canvas.getContext("2d")!;
    context.fillStyle = type==="image/png" ? "#e6b382" : "#80abc4";
    context.fillRect(0,0,1200,900);
    context.fillStyle = "#283e31";
    context.font = "bold 64px sans-serif";
    context.fillText("Synthetic supporting document",110,200);
    return canvas.toDataURL(type).split(",")[1];
  },mimeType).then(data => Buffer.from(data,"base64"));
  const files = [
    { name:"Bank scan A.png",mimeType:"image/png",buffer:await makeImage("image/png") },
    { name:"Bank scan B.jpg",mimeType:"image/jpeg",buffer:await makeImage("image/jpeg") },
    { name:"Two-page bank statement.pdf",mimeType:"application/pdf",buffer:twoPageAttachment(768*1024) },
  ];
  const ids: string[] = [];
  for (const file of files) {
    const response = await page.request.post(base+"/api/portal/application-upload",{headers:{origin:base},multipart:{id,category:"bank",file}});
    expect(response.status(),await response.text()).toBe(200);
    ids.push((await response.json()).id);
  }
  await db.query("update requests set state='operator' where id=$1",[id]);
  const first = `/api/files/${ids[0]}`;
  expect((await page.request.get(first+"?application=1&inline=1")).headers()["content-disposition"]).toMatch(/^inline/);
  const office = await browser.newPage({baseURL:base,viewport:{width:1280,height:880}});
  let downloads = 0;
  office.on("download",() => { downloads++; });
  await staff(office,"STAFF001");
  await office.goto(`/portal/request/${id}`);
  const inline = await office.request.get(first+"?inline=1");
  expect(inline.headers()["content-disposition"]).toMatch(/^inline/);
  expect(inline.headers()["cache-control"]).toBe("private, no-store");
  expect((await office.request.get(first)).headers()["content-disposition"]).toMatch(/^attachment/);
  const pdfPath = `/api/files/${ids[2]}`;
  const pdfSize = files[2].buffer.length;
  const range = await office.request.get(pdfPath+"?inline=1",{headers:{Range:"bytes=-64"}});
  expect(range.status()).toBe(206);
  expect(range.headers()["content-range"]).toBe(`bytes ${pdfSize-64}-${pdfSize-1}/${pdfSize}`);
  expect(range.headers()["cache-control"]).toContain("private, no-store");
  expect(await range.body()).toEqual(files[2].buffer.subarray(-64));
  const beyondEnd = await office.request.get(pdfPath+"?inline=1",{headers:{Range:`bytes=${pdfSize}-`}});
  expect(beyondEnd.status()).toBe(416);
  expect(beyondEnd.headers()["content-range"]).toBe(`bytes */${pdfSize}`);
  const download = await office.request.get(pdfPath,{headers:{Range:"bytes=0-31"}});
  expect(download.status()).toBe(200);
  expect((await download.body()).equals(files[2].buffer)).toBe(true);
  const opener = office.getByRole("button",{name:files[0].name});
  await opener.click();
  const viewer = office.getByRole("dialog");
  await expect(viewer.getByRole("heading",{name:files[0].name})).toBeVisible();
  await expect(viewer.getByRole("img",{name:files[0].name})).toBeVisible();
  await expect(viewer.getByText("File 1 of 3")).toBeVisible();
  const magnify = viewer.getByRole("button",{name:"Zoom in"});
  const fit = viewer.getByRole("button",{name:"Fit to window"});
  const view = viewer.getByRole("region",{name:"Document view"});
  const rect = () => viewer.locator(".attachment-media").boundingBox().then(box => box!);
  const initial = await rect();
  const viewportBox = (await view.boundingBox())!;
  async function drag(dx:number,dy:number,button: "left"|"middle" = "left") {
    const startX = viewportBox.x+viewportBox.width/2;
    const startY = viewportBox.y+viewportBox.height/2;
    await office.mouse.move(startX,startY);
    await office.mouse.down({button});
    await office.mouse.move(startX+dx,startY+dy,{steps:8});
    await office.mouse.up({button});
  }
  await drag(85,70);
  await expect.poll(async () => (await rect()).x).toBeCloseTo(initial.x+85,0);
  await expect.poll(async () => (await rect()).y).toBeCloseTo(initial.y+70,0);
  await drag(-140,-115,"middle");
  await expect.poll(async () => (await rect()).x).toBeCloseTo(initial.x-55,0);
  await expect.poll(async () => (await rect()).y).toBeCloseTo(initial.y-45,0);
  await view.focus();
  await office.keyboard.press("ArrowRight");
  await expect.poll(async () => (await rect()).x).toBeCloseTo(initial.x-15,0);
  await fit.click();
  await expect.poll(async () => (await rect()).x).toBeCloseTo(initial.x,0);
  const anchorX = initial.x+initial.width*0.3;
  const anchorY = initial.y+initial.height*0.4;
  await office.mouse.move(anchorX,anchorY);
  await office.mouse.wheel(0,-180);
  await expect.poll(async () => (await rect()).width).toBeGreaterThan(initial.width*1.45);
  const zoomed = await rect();
  expect((anchorX-zoomed.x)/zoomed.width).toBeCloseTo(0.3,2);
  expect((anchorY-zoomed.y)/zoomed.height).toBeCloseTo(0.4,2);
  await office.mouse.wheel(0,180);
  await expect(viewer.getByLabel("Zoom level")).toHaveText("100%");
  for (let step=0;step<3;step++) await magnify.click();
  await expect(viewer.getByLabel("Zoom level")).toHaveText("195%");
  await viewer.getByRole("button",{name:"Rotate right"}).click();
  await expect(viewer.locator(".attachment-media")).toHaveAttribute("style",/rotate\(90deg\)/);
  await fit.click();
  await expect(viewer.getByLabel("Zoom level")).toHaveText("100%");
  await viewer.getByRole("button",{name:"Next attachment"}).click();
  await expect(viewer.getByRole("img",{name:files[1].name})).toBeVisible();
  const requestedTail = office.waitForResponse(response => {
    const range = response.headers()["content-range"];
    return response.url().includes(pdfPath) && response.status()===206 && range?.endsWith(`-${pdfSize-1}/${pdfSize}`);
  });
  await viewer.getByRole("button",{name:"Next attachment"}).click();
  await expect(viewer.getByText("Page 1 of 2")).toBeVisible();
  await requestedTail;
  const color = (pageNumber:number) => viewer.getByRole("img",{name:`PDF page ${pageNumber}`}).evaluate((canvas:HTMLCanvasElement) =>
    Array.from(canvas.getContext("2d")!.getImageData(canvas.width/2,canvas.height/2,1,1).data));
  await expect.poll(() => color(1)).toEqual([255,0,0,255]);
  const pdfCanvas = viewer.getByRole("img",{name:"PDF page 1"});
  const canvasWidth = () => pdfCanvas.evaluate((canvas:HTMLCanvasElement) => canvas.width);
  const fittedWidth = await canvasWidth();
  await office.mouse.move(viewportBox.x+viewportBox.width/2,viewportBox.y+viewportBox.height/2);
  await office.mouse.wheel(0,-100);
  await expect(viewer.getByLabel("Zoom level")).toHaveText("125%");
  await expect.poll(canvasWidth).toBeGreaterThan(fittedWidth);
  await expect.poll(() => color(1)).toEqual([255,0,0,255]);
  await viewer.getByRole("button",{name:"Rotate left"}).click();
  await expect(viewer.locator(".attachment-media")).toHaveAttribute("style",/rotate\(270deg\)/);
  await viewer.getByRole("button",{name:"Next page"}).click();
  await expect(viewer.getByText("Page 2 of 2")).toBeVisible();
  await expect.poll(() => color(2)).toEqual([0,0,255,255]);
  await viewer.getByRole("button",{name:"Previous page"}).click();
  await expect(viewer.locator(".attachment-media")).toHaveAttribute("style",/rotate\(270deg\)/);
  await office.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(opener).toBeFocused();
  expect(downloads).toBe(0);

  for (const identity of ["STAFF002","STAFF003"]) {
    const reviewer = await browser.newPage({baseURL:base,viewport:{width:390,height:844}});
    await staff(reviewer,identity);
    await reviewer.goto(`/portal/request/${id}`);
    await reviewer.getByRole("button",{name:files[1].name}).click();
    const preview = reviewer.getByRole("dialog");
    await expect(preview.getByRole("img",{name:files[1].name})).toBeVisible();
    await expect(preview.getByRole("button",{name:"Close preview"})).toBeInViewport();
    await reviewer.close();
  }
  const anonymous = await browser.newPage({baseURL:base});
  expect((await anonymous.request.get(first+"?inline=1")).status()).toBe(401);
  expect((await anonymous.request.get(pdfPath+"?inline=1",{headers:{Range:"bytes=0-31"}})).status()).toBe(401);
  await anonymous.close();
  await office.close();
});
async function fillMembership(page:Page, company:string, representative:string, email:string) {
  const fields = {
    "1. Name of the firm (block letters)":company,
    "2. Registered address":"ঢাকা, বাংলাদেশ",
    "4. Telephone (office)":"+8801700000000",
    "E-mail":email,
    "5. Name of the person representing the firm at Banglacraft":representative,
    "6. Designation":"Director",
    "8. Date of establishment":"15/01/2018",
    "10. TIN number":"001234",
    "13. Name and address of your bank":"Synthetic Bank, Dhaka",
    "Product or product group":"Bamboo baskets",
    "Applicant’s designation":"Director",
  };
  for (const [label,value] of Object.entries(fields)) await page.getByLabel(label).fill(value);
  await page.getByRole("radio",{name:"Proprietorship"}).check();
  await page.getByRole("checkbox",{name:"Traders"}).check();
}
async function code(email:string) {
  const { rows:[message] } = await db.query(`select body from dev_mail where recipient=$1
    and subject='Banglacraft verification code' order by id desc limit 1`,[email]);
  if (!message) throw new Error("Synthetic mailbox did not receive the OTP.");
  return message.body.match(/\d{6}/)[0] as string;
}
async function enterVerificationCode(page:Page, email:string) {
  await expect(page.getByRole("heading",{name:"Enter your verification code"})).toBeVisible();
  let verification:string;
  if (process.env.PORTAL_MANUAL_TEST === "1") {
    const dialog = page.getByRole("dialog",{name:"Your test verification code"});
    await expect(dialog).toBeVisible();
    verification = (await dialog.innerText()).match(/\b\d{6}\b/)![0];
    await dialog.getByRole("button",{name:"Continue"}).click();
  } else {
    verification = await code(email);
  }
  await page.getByLabel("Verification code",{exact:true}).fill(verification);
  return verification;
}
async function registerApplicant(page:Page,email:string) {
  await page.goto("/portal/register");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password",{exact:true}).fill(applicantPassword);
  await page.getByRole("button",{name:"Create an applicant account"}).click();
  await enterVerificationCode(page,email);
  await page.getByRole("button",{name:"Verify and sign in"}).click();
  await expect(page).toHaveURL(base+"/portal/home");
}
async function staff(page:Page, identity:string, password = "TestStaff!12345") {
  await page.goto("/backoffice");
  await page.getByLabel("Email address or username").fill(identity);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Sign in to Back Office"}).click();
  await expect(page.getByRole("heading",{name:"Work queue"})).toBeVisible();
}
async function signInMember(page:Page, username:string, password:string, email:string) {
  expect(await api(page.request,"sign-in",{username,password})).toEqual({path:"/portal/code"});
  await page.goto("/portal/code");
  await enterVerificationCode(page,email);
  await page.getByRole("button",{name:"Verify and sign in"}).click();
  await expect(page).toHaveURL(/\/portal\/(home|password)$/);
}
async function member(page:Page, id:string) {
  const cashOnly = process.env.PORTAL_CASH_INCENTIVE === "1";
  const {rows:[account]} = await db.query("select email from accounts where username=$1",[id]);
  await page.goto("/portal/sign-in");
  await page.getByLabel("Email address or member ID",{exact:true}).fill(id);
  await page.getByLabel("Password",{exact:true}).fill("TestMember!12345");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await enterVerificationCode(page,account.email);
  await page.getByRole("button",{name:"Verify and sign in"}).click();
  await expect(page).toHaveURL(base+"/portal/password");
  await expect(page.getByRole("heading",{name:"Change your password"})).toBeVisible();
  await page.getByLabel("Current password").fill("TestMember!12345");
  await expect(page.getByLabel("New password")).toHaveAttribute("minlength","12");
  await page.getByLabel("New password").fill("UpdatedMember!12345");
  await page.getByRole("button",{name:"Change your password"}).click();
  await expect(page.getByRole("heading",{name:cashOnly ? "Cash Incentive" : "Member Services",exact:true})).toBeVisible();
}
async function serviceMember(page:Page) {
  const {rows:[account]} = await db.query("select must_change,email from accounts where username='0001'");
  if (account.must_change) await member(page,"0001");
  else await signInMember(page,"0001","UpdatedMember!12345",account.email);
}
test.afterAll(() => db.end());

test("Cash Incentive-only launch closes unrelated member services and applicant registration",async ({page,browser}) => {
  test.skip(process.env.PORTAL_CASH_INCENTIVE!=="1","Requires the Cash Incentive launch configuration.");
  await signInMember(page,"loom@example.test","TestMember!12345","loom@example.test");
  await expect(page).toHaveURL(base+"/portal/password");
  await api(page.request,"sign-out",{});
  await db.query("update accounts set email_verified=false where username='0003'");
  await api(page.request,"sign-in",{username:"clay@example.test",password:"TestMember!12345"},401);
  await api(page.request,"sign-in",{username:"0003",password:"TestMember!12345"},403);
  await db.query("update accounts set email_verified=true where username='0003'");
  await member(page,"0003");
  await expect(page.getByRole("link",{name:"View Cash Incentive cart"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Update profile or authorized signature"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Renew membership"})).toHaveCount(0);
  for (const kind of ["renewal","letter","noc","origin","enquiry"]) {
    expect((await page.request.get(base+`/portal/new/${kind}`)).status()).toBe(404);
    await api(page.request,"save",{kind,data:{}},403);
  }
  const profile = await api(page.request,"save",{kind:"profile",data:{}});
  expect(profile.id).toBeTruthy();
  const applicant = await browser.newPage({baseURL:base});
  await applicant.goto("/portal/register");
  await expect(applicant.getByRole("button",{name:"Create an applicant account"})).toHaveCount(0);
  await api(applicant.request,"register",{email:"cash-launch@example.test",password:applicantPassword},503);
  await applicant.goto("/membership");
  await expect(applicant.getByText("New online applications are currently closed.")).toBeVisible();
  await applicant.close();
});

test("member sign-in requires an email code with either email or member ID",async ({page}) => {
  const legacy = randomBytes(32).toString("base64url");
  await db.query(`insert into sessions(token,account_id,expires)
    select $1,id,now()+interval '1 hour' from accounts where username='0001'`,[createHash("sha256").update(legacy).digest("hex")]);
  await page.context().addCookies([{name:"bc_session",value:legacy,url:base,httpOnly:true}]);
  await page.goto("/portal/password");
  await expect(page).toHaveURL(base+"/portal/sign-in");
  await page.context().clearCookies();

  await page.goto("/portal/sign-in");
  await page.getByLabel("Email address or member ID",{exact:true}).fill(" LOOM@EXAMPLE.TEST ");
  await page.getByLabel("Password",{exact:true}).fill("TestMember!12345");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(page).toHaveURL(base+"/portal/code");
  const cookies = await page.context().cookies();
  expect(cookies.some(cookie=>cookie.name==="bc_session")).toBe(false);
  const challenge = cookies.find(cookie=>cookie.name==="bc_challenge")!;
  await api(page.request,"save",{kind:"letter",data:{}},401);
  const verification = await enterVerificationCode(page,"loom@example.test");
  await api(page.request,"code",{code:verification==="111111" ? "222222" : "111111"},401);
  await page.getByRole("button",{name:"Verify and sign in"}).click();
  await expect(page).toHaveURL(base+"/portal/password");
  await api(page.request,"sign-out",{});
  await page.context().addCookies([{name:"bc_challenge",value:challenge.value,url:base,httpOnly:true}]);
  await api(page.request,"code",{code:verification},401);
  await signInMember(page,"0001","TestMember!12345","loom@example.test");
  await expect(page).toHaveURL(base+"/portal/password");
});

test("closed portal keeps existing guest drafts accessible",async ({page}) => {
  test.skip(process.env.PLAYWRIGHT_PORTAL_CLOSED!=="1","Requires the closed portal configuration.");
  await page.goto("/membership");
  await expect(page.getByText("New online applications are currently closed.")).toBeVisible();
  await api(page.request,"register",{email:"closed-launch@example.test",password:applicantPassword},503);
  await api(page.request,"application-save",{data:{}},401);
  const id = await legacyGuest(page,{company:"Existing guest in closed mode"});
  await page.goto("/portal/application");
  await expect(page).toHaveURL(base+`/portal/application/${id}/edit`);
  await expect(page.getByLabel("1. Name of the firm (block letters)")).toHaveValue("Existing guest in closed mode");
});

test("manual test portal supports member email codes, recovery, and renewal payment confirmation",async ({page}) => {
  test.skip(process.env.PORTAL_MANUAL_TEST!=="1","Requires the isolated manual test portal.");
  await db.query(`insert into membership_dues_ledger(company_id,year,kind,amount)
    select company_id,$1,'opening',5000 from memberships where serial='0002'`,[fiscalYear()]);
  await member(page,"0002");
  await page.getByRole("dialog",{name:"Membership dues"}).getByRole("link",{name:"Review and pay dues"}).click();
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page.getByRole("heading",{name:"Payment due"})).toBeVisible();
  const pay = page.getByRole("button",{name:"Pay with test confirmation"});
  const requestId = page.url().split("/").at(-1)!;
  page.once("dialog",dialog=>dialog.dismiss());
  await pay.click();
  const {rows:[unpaid]} = await db.query("select count(*)::int as total from payments where request_id=$1",[requestId]);
  expect(unpaid.total).toBe(0);
  page.once("dialog",async dialog => {
    expect(dialog.message()).toContain("৳5,000");
    await dialog.accept();
  });
  await pay.click();
  await expect(page.getByRole("link",{name:"Download Membership Certificate"})).toBeVisible({timeout:15000});
  const {rows:[payment]} = await db.query("select channel,stage,amount,gateway_id from payments where request_id=$1",[requestId]);
  expect(payment).toEqual({channel:"test",stage:"credited",amount:5000,gateway_id:null});
  const {rows:[challenges]} = await db.query(`select count(*)::int as total from challenges c
    join accounts a on a.id=c.account_id where a.username='0002'`);
  expect(challenges.total).toBe(0);

  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(base+"/");
  await page.goto("/portal/recover");
  await page.getByLabel("Email address or member ID").fill("cane@example.test");
  await page.getByRole("button",{name:"Send verification code"}).click();
  const otp = page.getByRole("dialog",{name:"Your test verification code"});
  await expect(otp).toBeVisible();
  const verification = (await otp.innerText()).match(/\b\d{6}\b/)![0];
  await otp.getByRole("button",{name:"Continue"}).click();
  await page.getByLabel("Verification code",{exact:true}).fill(verification);
  await page.getByLabel("New password").fill("RecoveredMember!12345");
  await page.getByRole("button",{name:"Reset password and sign in"}).click();
  await expect(page.getByRole("heading",{name:"Member Services"})).toBeVisible();
});

test("landing page, services, localization, dark mode and mobile navigation",async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Member services for Bangladesh’s craft industry."})).toBeVisible();
  await page.screenshot({path:"test-results/home-desktop.png",fullPage:true});
  await page.getByRole("button",{name:"Switch to Bangla"}).click();
  await expect(page.locator("html")).toHaveAttribute("lang","bn");
  await page.getByRole("button",{name:"Use dark mode"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.getByRole("button",{name:"Switch to English"}).click();
  await page.getByRole("button",{name:"Use light mode"}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Open navigation"}).click();
  await page.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Membership"}).click();
  await expect(page.getByRole("heading",{name:"Become a member"})).toBeVisible();
  await expect(page.getByText("৳20,000")).toBeVisible();
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:"test-results/home-mobile.png",fullPage:true});
  await page.getByRole("link",{name:/Certificate of Origin/}).first().click();
  await expect(page.getByRole("heading",{name:"Certificate of Origin"})).toBeVisible();
});

test("back office accepts work emails and usernames of at least eight characters, and rejects member IDs",async ({page}) => {
  await page.goto("/portal/office");
  await expect(page).toHaveURL(/\/backoffice$/);
  await expect(page.getByRole("heading",{name:"Back Office sign-in"})).toBeVisible();
  const identity = page.getByLabel("Email address or username");
  const password = page.getByLabel("Password");
  const signIn = page.getByRole("button",{name:"Sign in to Back Office"});
  await signIn.click();
  await expect(identity).toHaveAccessibleDescription("Complete this field.");
  await expect(password).toHaveAccessibleDescription("Complete this field.");
  await expect(identity).toBeFocused();
  await identity.fill("vendor0001");
  await expect(identity).not.toHaveAttribute("aria-invalid","true");
  await password.fill("SyntheticWrongPassword!123");
  await signIn.click();
  await expect(password).toHaveAccessibleDescription("The email address or username and password did not match.");
  await expect(password).toBeFocused();
  for (const username of ["0001","VEND001"]) {
    const rejected = await api(page.request,"backoffice-sign-in",{username,password:"TestStaff!12345"},401);
    expect(rejected.error).toContain("at least eight characters");
  }
  await api(page.request,"sign-in",{username:"vendor@example.test",password:"TestStaff!12345"},401);
  await staff(page,"vendor0001");
  await expect(page.getByText("Synthetic Vendor")).toBeVisible();
  await expect(page.getByRole("link",{name:"Fee schedule"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Historical records"})).toHaveCount(0);
  await page.goto("/backoffice");
  await expect(page).toHaveURL(/\/portal\/office$/);
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(/\/backoffice$/);
  await staff(page,"VENDOR@example.test");
  await expect(page.getByText("Synthetic Vendor")).toBeVisible();
  await page.goto("/portal/password");
  const passwordField = page.getByLabel("New password");
  await expect(passwordField).toHaveAttribute("minlength","8");
  const shortPassword = await api(page.request,"password",{current:"TestStaff!12345",password:"NewPwd!"},400);
  expect(shortPassword.error).toContain("8 and 128 characters");
  await page.getByLabel("Current password").fill("TestStaff!12345");
  await passwordField.fill("NewPwd!8");
  await expect(passwordField).toHaveAttribute("type","password");
  await page.getByRole("button",{name:"Show password"}).click();
  await expect(passwordField).toHaveAttribute("type","text");
  await expect(passwordField).toHaveValue("NewPwd!8");
  await page.getByRole("button",{name:"Hide password"}).press("Space");
  await expect(passwordField).toHaveAttribute("type","password");
  await expect(page).toHaveURL(/\/portal\/password$/);
  await page.getByRole("button",{name:"Change your password"}).click();
  await expect(page.getByRole("heading",{name:"Work queue"})).toBeVisible();
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(/\/backoffice$/);
  await staff(page,"vendor0001","NewPwd!8");
  const signedOut = await api(page.request,"sign-out",{});
  expect(signedOut.path).toBe("/backoffice");
  await page.goto("/portal/office");
  await expect(page.getByRole("heading",{name:"Back Office sign-in"})).toBeVisible();
});

test("Super Admin manages staff accounts and is blocked from workflows and documents",async ({page,browser}) => {
  const operator = await browser.newPage({baseURL:base});
  await staff(operator,"STAFF001");
  await api(operator.request,"staff-accounts",{name:"Unauthorized Staff"},403);
  const upload = await operator.request.post("/api/portal/staff-accounts",{
    headers:{origin:base},multipart:{signature:{name:"unauthorized.png",mimeType:"image/png",buffer:png}},
  });
  expect(upload.status()).toBe(403);
  await api(operator.request,"activate-staff-signatures",{},403);
  await operator.close();
  await page.goto("/backoffice");
  await page.getByLabel("Email address or username").fill("superadmin@example.test");
  await page.getByLabel("Password").fill("TestStaff!12345");
  await page.getByRole("button",{name:"Sign in to Back Office"}).click();
  await expect(page.getByRole("heading",{name:"Staff accounts"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Work queue"})).toHaveCount(0);
  const workflow = await page.goto("/portal/office");
  expect(workflow?.status()).toBe(404);
  const sampleId = "00000000-0000-0000-0000-000000000000";
  await api(page.request,"decision",{id:sampleId,action:"advance"},403);
  expect((await page.request.get("/api/files/"+sampleId)).status()).toBe(403);
  await api(page.request,"staff-accounts",{
    name:"Combined test role",email:"combined@example.test",roles:["superadmin","operator"],password:"Synthetic!123",
  },400);
  await page.goto("/portal/staff");
  await page.getByRole("link",{name:"Add staff account"}).click();
  await page.getByRole("button",{name:"Create staff account"}).click();
  await expect(page.getByLabel("Full name")).toHaveAttribute("aria-invalid","true");
  await expect(page.getByLabel("Work email address")).toHaveAttribute("aria-invalid","true");
  await expect(page.getByLabel("Temporary password")).toHaveAttribute("aria-invalid","true");
  const roles = page.getByRole("group",{name:"Staff roles"});
  await expect(roles).toHaveAccessibleDescription("Select at least one staff role.");
  const email = `staff-${Date.now()}@example.test`;
  await page.getByLabel("Full name").fill("Synthetic Staff Account");
  await page.getByLabel("Work email address").fill(email);
  await page.getByLabel("Temporary password").fill("TempPw!8");
  await page.getByRole("checkbox",{name:"Operator",exact:true}).check();
  await expect(roles).not.toHaveAttribute("aria-invalid","true");
  await page.getByRole("checkbox",{name:"Reviewer",exact:true}).check();
  const signature = page.getByLabel(/^Signature/);
  await page.getByRole("button",{name:"Create staff account"}).click();
  await expect(signature).toHaveAccessibleDescription(/Upload a signature/);
  await signature.setInputFiles({name:"staff-signature.png",mimeType:"image/png",buffer:png});
  await page.getByRole("button",{name:"Create staff account"}).click();
  const row = page.getByRole("row",{name:/Synthetic Staff Account/});
  await expect(row).toContainText("Operator, Reviewer");
  await row.getByRole("link",{name:"Synthetic Staff Account"}).click();
  await page.getByRole("checkbox",{name:"Enable sign-in"}).uncheck();
  await page.getByRole("button",{name:"Save staff account"}).click();
  await expect(row).toContainText("Disabled");
  const user = await browser.newPage({baseURL:base});
  await api(user.request,"backoffice-sign-in",{username:email,password:"TempPw!8"},401);
  await user.close();
});

test("fee draft supports editable bands, insertion, removal and blank rows",async ({page}) => {
  await api(page.request,"backoffice-sign-in",{username:"superadmin@example.test",password:"TestStaff!12345"});
  await page.goto("/portal/staff");
  await page.getByRole("link",{name:"Fee schedule"}).click();
  const published = page.locator("details").filter({hasText:"published · 39 bands"});
  await published.getByText(/published · 39 bands/).click();
  await expect(published.getByRole("row").last()).toContainText("355,000");
  await expect(published.getByRole("row").last()).toContainText("46,800");
  await expect(page.getByLabel("Effective date")).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);
  const editor = page.getByRole("table",{name:"Fee draft bands"});
  await expect(editor.getByRole("columnheader",{name:"FOB ceiling (USD)"})).toBeVisible();
  await expect(editor.getByRole("columnheader",{name:"Flat service charge (BDT)"})).toBeVisible();
  await expect(editor.getByLabel("FOB ceiling (USD), row 1",{exact:true})).toHaveValue("1000");
  await page.screenshot({path:"test-results/fee-editor.png",fullPage:true});
  await editor.getByRole("button",{name:"Insert band after row 1",exact:true}).click();
  const ceiling = editor.getByLabel("FOB ceiling (USD), row 2",{exact:true});
  await expect(ceiling).toBeFocused();
  await ceiling.fill("3000");
  await page.getByRole("button",{name:"Add band",exact:true}).click();
  await page.getByRole("button",{name:"Save draft"}).click();
  const charge = editor.getByLabel("Flat service charge (BDT), row 2",{exact:true});
  await expect(charge).toHaveAccessibleDescription("Enter the BDT charge for this row.");
  await expect(charge).toBeFocused();
  await expect(ceiling).not.toHaveAttribute("aria-invalid","true");
  await charge.fill("500");
  await expect(charge).not.toHaveAttribute("aria-invalid","true");
  await editor.getByRole("button",{name:"Remove row 3",exact:true}).click();
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page.getByRole("status")).toContainText("Fee draft saved");
  await page.getByText(/draft · 39 bands/).click();
  const version = page.locator("details[open]").filter({hasText:"draft · 39 bands"});
  await expect(version.getByRole("row").filter({hasText:"3,000"})).toContainText("500");
  await expect(version.getByRole("cell",{name:"5,000",exact:true})).toHaveCount(0);
  await version.getByRole("link",{name:"Edit draft"}).click();
  await expect(page.getByRole("heading",{name:"Edit fee draft"})).toBeVisible();
  const draftId = page.url().split("/").at(-1)!;
  await expect(charge).toHaveValue("500");
  await charge.fill("550");
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page).toHaveURL(base+"/portal/fees");
  expect((await db.query("select bands->1 as band from fee_versions where id=$1",[draftId])).rows[0].band).toEqual([3000,550]);
  await api(page.request,"fees",{id:draftId,action:"publish"},403);
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("certificate verification, archive uploads and report dates show inline errors",async ({page})=>{
  await page.goto("/verify");
  const code = page.getByLabel("Verification code or QR link");
  await code.fill("bad certificate link");
  await page.getByRole("button",{name:"Verify certificate"}).click();
  await expect(code).toHaveAccessibleDescription("Enter a verification code or a certificate QR link.");
  await code.fill("00000000-0000-0000-0000-000000000000");
  await expect(code).not.toHaveAttribute("aria-invalid","true");
  await page.getByRole("button",{name:"Verify certificate"}).click();
  await expect(page.getByRole("heading",{name:"Certificate unavailable"})).toBeVisible();

  await staff(page,"STAFF002");
  await page.goto("/portal/history");
  const archive = page.getByRole("heading",{name:"Archive a certificate"}).locator("..");
  const file = archive.getByLabel("Certificate PDF");
  await file.setInputFiles({name:"not-a-pdf.pdf",mimeType:"application/pdf",buffer:png});
  await archive.getByRole("button",{name:"Save historical certificate"}).click();
  await expect(file).toHaveAccessibleDescription("Choose a PDF.");
  await expect(archive.getByLabel("Member ID")).toHaveAccessibleDescription("Enter a four-digit member ID.");
  await expect(archive.getByLabel("Original issue date")).toHaveAttribute("aria-invalid","true");
  await expect(archive.getByLabel("Expiry date")).toHaveAttribute("aria-invalid","true");
  await file.setInputFiles({name:"test.pdf",mimeType:"application/pdf",buffer:fakePdf});
  await expect(file).not.toHaveAttribute("aria-invalid","true");
  await archive.getByLabel("Member ID").fill("9999");
  await archive.getByLabel("Original issue date").fill("01/01/2025");
  await archive.getByLabel("Expiry date").fill("01/01/2026");
  await archive.getByRole("button",{name:"Save historical certificate"}).click();
  await expect(archive.getByLabel("Member ID")).toHaveAccessibleDescription("Member record not found.");

  await page.goto("/portal/reports");
  await page.getByLabel("Reporting period").selectOption("custom");
  await page.getByLabel("Custom start").fill("01/11/2026");
  const end = page.getByLabel("Custom end");
  await end.fill("31/10/2026");
  await page.getByRole("button",{name:"Apply dates"}).click();
  await expect(end).toHaveAccessibleDescription(/Choose a date on or after the start date\./);
  await end.fill("30/11/2026");
  await expect(end).not.toHaveAttribute("aria-invalid","true");
  await page.getByRole("button",{name:"Apply dates"}).click();
  await expect(page).toHaveURL(/range=custom.*end=2026-11-30/);
  await expect(end).toHaveValue("30/11/2026");
  await expect(page.getByText("01/11/2026 to 30/11/2026",{exact:true})).toBeVisible();
});

test("applicant submits membership, three cash stages, staff approvals, credential delivery and QR verification",async ({browser,page}) => {
  const email = `applicant-${Date.now()}@example.test`;
  await registerApplicant(page,email);
  const { rows:[initial] } = await db.query("select id,password from accounts where username=$1",[email]);
  await page.getByRole("link",{name:"Become a Member",exact:true}).click();
  await expect(page.getByLabel("5. Name of the person representing the firm at Banglacraft")).toBeEmpty();
  await expect(page.getByLabel("E-mail",{exact:true})).toHaveValue(email);
  await expect(page.getByLabel("Membership category")).toHaveCount(0);
  await fillMembership(page,"Synthetic Basket Exporters","Synthetic Applicant",email);
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page).toHaveURL(/\/edit$/);
  const id = page.url().split("/").at(-2)!;
  const {rows:[draft]} = await db.query("select data from requests where id=$1",[id]);
  await api(page.request,"save",{id,kind:"membership",data:{...draft.data,category:"Ordinary"}});
  expect((await db.query("select data->>'category' as category from requests where id=$1",[id])).rows[0].category).toBeNull();
  const returning = await browser.newPage({baseURL:base});
  expect(await api(returning.request,"sign-in",{username:email,password:applicantPassword})).toEqual({path:"/portal/home"});
  await returning.goto("/portal/home");
  await returning.getByRole("link",{name:"Continue application",exact:true}).click();
  await expect(returning).toHaveURL(base+`/portal/request/${id}/edit`);
  await expect(returning.getByLabel("1. Name of the firm (block letters)")).toHaveValue("Synthetic Basket Exporters");
  for (const category of ["nid","trade","tin","bank-certificate","bank"]) await upload(page.request,id,category);
  await upload(page.request,id,"photo",png);
  const request = "/portal/request/"+id;
  await page.reload();
  await page.getByLabel("18. Signature of applicant").setInputFiles({name:"applicant-signature.png",mimeType:"image/png",buffer:png});
  await page.getByRole("button",{name:"Save draft"}).click();
  const savedSignatures = () => db.query("select id,content from assets where request_id=$1 and category='signature'",[id]);
  await expect.poll(async () => (await savedSignatures()).rows[0]?.content).toEqual(png);
  const {rows:[savedSignature]} = await savedSignatures();
  await expect(page.getByRole("button",{name:"applicant-signature.png"})).toBeVisible();
  const confirmedEmail = page.getByLabel("E-mail",{exact:true});
  await confirmedEmail.fill("wrong-verified-email@example.test");
  await page.getByRole("button",{name:"Continue to payment",exact:true}).click();
  await expect(confirmedEmail).toHaveAccessibleDescription("Use your verified account email in the application.");
  await confirmedEmail.fill(email);
  await expect(confirmedEmail).not.toHaveAttribute("aria-invalid","true");
  await page.getByRole("button",{name:"Continue to payment",exact:true}).click();
  await expect(page.getByText("Payment due",{exact:true})).toBeVisible();
  if (process.env.PORTAL_TEST === "1") {
    await api(page.request,"office-payment",{id,message:"x".repeat(2001)},400);
    expect(await api(page.request,"office-payment",{id,message:"Please share the office payment hours."})).toEqual({sent:true});
  }
  await returning.goto("/portal/home");
  await expect(returning.getByRole("link",{name:"View application",exact:true})).toBeVisible();
  await api(returning.request,"save",{kind:"membership",data:{}},409);
  const office = await browser.newPage({ baseURL:base });
  await staff(office,"STAFF001");
  await office.goto(request);
  await expect(office.getByLabel("Receipt date")).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);
  await office.getByLabel("Receipt reference").fill("CASH-"+Date.now());
  await office.getByRole("button",{name:"Send receipt for review"}).click();
  await expect(office.getByText("recorded",{exact:false}).first()).toBeVisible();
  await api(office.request,"decision",{id,action:"advance"},403);
  await office.getByRole("button",{name:"Sign out",exact:true}).click();
  await staff(office,"STAFF002");
  await office.goto(request);
  await office.getByRole("button",{name:"Verify receipt"}).click();
  await office.getByRole("button",{name:"Confirm receipt"}).click();
  await expect(office.getByRole("button",{name:"Send to Reviewer"})).toBeVisible();
  const currentStep = page.locator('[aria-current="step"]').locator("..");
  const update = testRealtime ? await watchMembership(page) : null;
  if (!update) await page.reload();
  await expect(currentStep).toContainText("Operator verification");
  if (testRealtime) {
    const { rows:[owner] } = await db.query("select account_id from requests where id=$1", [id]);
    const { rows:[other] } = await db.query(`insert into accounts(username,name,email,kind,enabled,email_verified,must_change)
      values($1,'Other applicant',$1,'applicant',true,true,false) returning id`, [`other-${id}@example.test`]);
    const expired = randomBytes(32).toString("base64url");
    const unrelated = randomBytes(32).toString("base64url");
    const hash = (token: string) => createHash("sha256").update(token).digest("hex");
    await db.query("insert into sessions values($1,$2,now()-interval '1 second'),($3,$4,now()+interval '1 minute')",
      [hash(expired),owner.account_id,hash(unrelated),other.id]);
    expect(await membershipHandshake(id,"account",`bc_session=${expired}`)).toBe(404);
    expect(await membershipHandshake(id,"account",`bc_session=${unrelated}`)).toBe(404);
  }
  const delivered = update?.();
  await office.getByRole("button",{name:"Send to Reviewer"}).click();
  if (delivered) await delivered;
  else await page.reload();
  await expectReviewerProgress(page);
  await expect(office.getByRole("button",{name:"Send to Approver"})).toBeVisible();
  await office.getByRole("button",{name:"Send to Approver"}).click();
  await expect(office.getByRole("button",{name:"Approve",exact:true})).toBeVisible();
  await page.reload();
  await expect(currentStep).toContainText("Approval");
  await office.getByRole("button",{name:"Approve",exact:true}).click();
  await expect.poll(async () => (await db.query("select state from requests where id=$1",[id])).rows[0].state,{timeout:20000}).toBe("issued");
  await office.reload();
  const certLink = await office.getByRole("link",{name:"Download Membership Certificate"}).getAttribute("href");
  const certificate = await office.request.get(base+certLink);
  expect(certificate.headers()["content-type"]).toBe("application/pdf");
  expect(execFileSync("pdftotext",["-","-"],{input:await certificate.body(),encoding:"utf8"})).toMatch(/an\s+Associate\s+Member/);
  const cert = certLink!.split("/").at(-1)!.split("?")[0];
  await page.goto("/verify/"+cert);
  await expect(page.getByText("Synthetic Basket Exporters")).toBeVisible();
  await expect(page.getByText("Valid",{exact:true})).toBeVisible();
  await expect.poll(async () => (await db.query("select body from dev_mail where recipient=$1 and subject='Your Banglacraft member ID'",[email])).rows[0]?.body).toContain("Your member ID is");
  const { rows:[activated] } = await db.query(`select a.username,a.kind,a.email,a.email_verified,a.password,a.must_change,a.name,c.signature
    from accounts a join companies c on c.id=a.company_id where a.id=$1`,[initial.id]);
  expect(activated).toMatchObject({kind:"member",email,email_verified:true,password:initial.password,must_change:false,name:"Synthetic Applicant",
    signature:savedSignature.id});
  expect(activated.username).toMatch(/^\d{4}$/);
  const { rows:[activationMail] } = await db.query("select body from dev_mail where recipient=$1 and subject='Your Banglacraft member ID'",[email]);
  expect(activationMail.body).toContain(`Your member ID is ${activated.username}.`);
  expect(activationMail.body).not.toContain(applicantPassword);
  await api(returning.request,"save",{kind:"membership",data:{}},401);
  await api(returning.request,"register",{email,password:applicantPassword},409);
  await signInMember(returning,email,applicantPassword,email);
  await api(returning.request,"sign-out",{});
  await signInMember(returning,activated.username,applicantPassword,email);
  await expect(returning.getByRole("link",{name:"Services",exact:true})).toHaveAttribute("aria-current","page");
  await expect(returning.getByRole("heading",{name:"Member Services"})).toBeVisible();
  await expect(returning.getByText(`Membership · ${activated.username} · Associate member`)).toBeVisible();
  await expect(returning.getByRole("link",{name:"Become a Member",exact:true})).toHaveCount(0);
  expect((await returning.request.get(base+"/portal/new/membership")).status()).toBe(404);
  await api(returning.request,"save",{kind:"membership",data:{}},403);
  await returning.goto("/membership");
  await expect(returning.getByRole("link",{name:"Create an applicant account"})).toHaveCount(0);
  await returning.goto("/portal/certificates");
  expect((await returning.request.get(base+certLink)).status()).toBe(200);
  const signatureResponse = await returning.request.get(`/api/files/${savedSignature.id}`);
  expect(signatureResponse.status()).toBe(200);
  expect(await signatureResponse.body()).toEqual(png);
  const {rows:[credited]} = await db.query("select stage,channel,amount from payments where request_id=$1",[id]);
  expect(credited).toEqual({stage:"credited",channel:"cash",amount:20000});
  await office.goto("/portal/reports");
  await expect(office.getByRole("heading",{name:"Collections"})).toBeVisible();
  await expect(office.getByRole("row",{name:/^Membership application cash /})).toBeVisible();
  await office.screenshot({path:"test-results/back-office.png",fullPage:true});

  const {rows:[membership]} = await db.query(`select m.company_id,m.category,m.ordinary_on::text,
    (c.issued_on + interval '3 months')::date::text as expected_on
    from memberships m join certificates c on c.company_id=m.company_id where c.request_id=$1`,[id]);
  expect(membership).toMatchObject({category:"associate",ordinary_on:membership.expected_on});
  const promotionDate = new Date(membership.ordinary_on+"T00:00:00+06:00");
  const category = async () => (await db.query("select category from memberships where company_id=$1",[membership.company_id])).rows[0].category;
  await promoteAssociateMembers(new Date(promotionDate.getTime()-1));
  expect(await category()).toBe("associate");
  await Promise.all([promoteAssociateMembers(promotionDate),promoteAssociateMembers(promotionDate)]);
  expect(await category()).toBe("ordinary");
  const {rows:promotions} = await db.query("select detail->>'effectiveOn' as date from audit where company_id=$1 and action='Membership changed to Ordinary'",[membership.company_id]);
  expect(promotions).toEqual([{date:membership.ordinary_on}]);
  expect((await db.query("select category from memberships where serial='0002'")).rows[0].category).toBe("associate");
  await returning.goto("/portal/home");
  await expect(returning.getByText(`Membership · ${activated.username} · Ordinary member`)).toBeVisible();
  await returning.close();
  await office.goto(`/portal/members/${activated.username}`);
  await expect(office.getByRole("heading",{name:"Company record"}).locator("..").getByText("Ordinary",{exact:true})).toBeVisible();
  await office.close();
});

test("unverified applicants retry verification and can recover their password",async ({page}) => {
  const email = `verification-${Date.now()}@example.test`;
  await page.goto("/membership");
  await page.getByRole("link",{name:"Create an applicant account",exact:true}).click();
  expect(await api(page.request,"register",{email,password:applicantPassword})).toEqual({path:"/portal/code"});
  await page.goto("/portal/new/membership");
  await expect(page).toHaveURL(base+"/portal/sign-in");
  await api(page.request,"save",{kind:"membership",data:{}},401);
  await page.context().clearCookies();
  expect(await api(page.request,"sign-in",{username:email,password:applicantPassword})).toEqual({path:"/portal/code"});
  await page.goto("/portal/code");
  await enterVerificationCode(page,email);
  await page.getByRole("button",{name:"Verify and sign in"}).click();
  await expect(page.getByRole("link",{name:"Become a Member",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(base+"/");
  await page.goto("/portal/recover");
  await page.getByLabel("Email address or member ID").fill(email);
  await page.getByRole("button",{name:"Send verification code"}).click();
  await enterVerificationCode(page,email);
  const newPassword = "RecoveredApplicant!12345";
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button",{name:"Reset password and sign in"}).click();
  await expect(page).toHaveURL(base+"/portal/home");
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(base+"/");
  await api(page.request,"sign-in",{username:email,password:applicantPassword},401);
  expect(await api(page.request,"sign-in",{username:email,password:newPassword})).toEqual({path:"/portal/home"});
});

test("membership submission marks missing fields, groups and uploads in place", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await legacyGuest(page);
  await page.goto("/portal/application");
  const submit = page.getByRole("button",{name:"Continue to payment"});
  const invalid = page.locator("form.request-form [aria-invalid=true]");
  const firmName = page.getByLabel("1. Name of the firm (block letters)");
  const established = page.getByLabel("8. Date of establishment");
  const photo = page.getByLabel("Passport-size photograph",{exact:true});
  const draftWrites:string[] = [];
  page.on("request",request=>{
    if (request.method()==="POST" && request.url().endsWith("/api/portal/application-save")) draftWrites.push(request.url());
  });
  await submit.click();
  await expect(invalid).toHaveCount(21);
  await expect(photo).toBeFocused();
  await expect(firmName).toHaveAccessibleDescription("Complete this field.");
  await expect(photo).toHaveAccessibleDescription("Upload a passport-size JPEG or PNG photograph.");
  await expect(page.getByRole("group",{name:"11. Established as"})).toHaveAccessibleDescription("Select at least one activity.");
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  expect(draftWrites).toHaveLength(0);
  await firmName.fill("Synthetic Validation Workshop");
  await expect(firmName).not.toHaveAttribute("aria-invalid","true");
  await expect(invalid).toHaveCount(20);
  await expect(established).toHaveAttribute("placeholder","dd/MM/yyyy");
  await established.fill("31/04/2024");
  await expect(established).toHaveAccessibleDescription(/Enter a valid date in dd\/MM\/yyyy format\./);
  await expect(established).toHaveAttribute("aria-invalid","true");
  await established.fill("29022024");
  await established.press("Tab");
  await expect(established).toHaveValue("29/02/2024");
  await expect(established).not.toHaveAttribute("aria-invalid","true");
  await page.getByRole("radio",{name:"Other society"}).check();
  await expect(page.getByLabel("Other society name")).toHaveAccessibleDescription("Enter the society’s name.");

  await page.getByRole("radio",{name:"Limited Company"}).check();
  await page.getByRole("checkbox",{name:"Manufacturer"}).check();
  await page.getByRole("checkbox",{name:"Exporter"}).check();
  await page.getByRole("group",{name:"Export record 1"}).getByLabel("Year",{exact:true}).fill("2025");
  await page.getByRole("button",{name:"Add export record"}).click();
  const secondRow = page.getByRole("group",{name:"Export record 2"});
  await secondRow.getByLabel("Product",{exact:true}).fill("Bamboo baskets");
  await photo.setInputFiles({name:"portrait.png",mimeType:"image/png",buffer:fakePdf});
  await expect(photo).toHaveAccessibleDescription("Choose a JPEG or PNG photograph.");
  await photo.setInputFiles({name:"portrait.png",mimeType:"image/png",buffer:png});
  await expect(photo).not.toHaveAttribute("aria-invalid","true");
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(photo).toHaveJSProperty("value","");
  await expect(page).toHaveURL(/\/portal\/application\/[a-f0-9-]+\/edit$/);
  const id = page.url().split("/").at(-2)!;
  await page.reload();
  await submit.click();
  for (const name of ["9. Export Registration Certificate number","Production unit 1",
    "Export Registration Certificate copy","Limited company memorandum"]) {
    await expect(page.getByLabel(name)).toHaveAttribute("aria-invalid","true");
  }
  await expect(page.getByRole("group",{name:"Export record 1"}).getByLabel("Product",{exact:true})).toHaveAttribute("aria-invalid","true");
  const country = secondRow.getByLabel("Country of export");
  await expect(country).toHaveAccessibleDescription("Complete this field for this row.");
  await country.fill("Japan");
  await expect(country).not.toHaveAttribute("aria-invalid","true");
  await expect(firmName).not.toHaveAttribute("aria-invalid","true");
  await expect(photo).not.toHaveAttribute("aria-invalid","true");
  expect(draftWrites).toHaveLength(1);
  const rejected = await api(page.request,"application-submit",{id},400);
  expect(rejected.fields).toEqual(expect.arrayContaining([expect.objectContaining({name:"address"}),expect.objectContaining({name:"file-memorandum"})]));
  expect(rejected.fields).not.toEqual(expect.arrayContaining([expect.objectContaining({name:"file-photo"})]));
});

test("an older membership draft retains its documents and requires an image for the photograph", async ({page}) => {
  const id = await legacyGuest(page);
  const email = `legacy-applicant-${Date.now()}@example.test`;
  await db.query("update requests set data=$2 where id=$1",[id,{
    company:"Legacy Craft Workshop",address:"Dhaka, Bangladesh",business:"Cane products",
    licence:"TRADE-LEGACY",limited:false,tin:"001234",representative:"Legacy Applicant",
    title:"Director",email,phone:"01700000000",category:"Ordinary",
  }]);
  await db.query(`insert into assets(request_id,category,name,mime,content) values
    ($1,'application','previous-form.pdf','application/pdf',$2),($1,'photo','previous-photo.pdf','application/pdf',$2)`,[id,fakePdf]);
  await page.goto("/portal/application");
  await expect(page.getByLabel("1. Name of the firm (block letters)")).toHaveValue("Legacy Craft Workshop");
  await expect(page.getByRole("button",{name:"previous-form.pdf"})).toBeVisible();
  await fillMembership(page,"Legacy Craft Workshop","Legacy Applicant",email);
  for (const category of ["nid","trade","tin","bank-certificate","bank"]) {
    await page.locator(`input[name="file-${category}"]`).setInputFiles({name:`${category}.pdf`,mimeType:"application/pdf",buffer:fakePdf});
  }
  await page.getByLabel("18. Signature of applicant").setInputFiles({name:"signature.png",mimeType:"image/png",buffer:png});
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page.getByLabel("Passport-size photograph",{exact:true})).toHaveAccessibleDescription("Upload a passport-size JPEG or PNG photograph.");
  await page.getByLabel("Passport-size photograph",{exact:true}).setInputFiles({name:"portrait.png",mimeType:"image/png",buffer:png});
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page).toHaveURL(base+`/portal/application/${id}`);
  await expect(page.getByRole("button",{name:"previous-form.pdf"})).toBeVisible();
  await expect(page.getByText("TRADE-LEGACY")).toBeVisible();
  const {rows:[stored]} = await db.query("select data,state from requests where id=$1",[id]);
  expect(stored.state).toBe("payment");
  expect(stored.data).toMatchObject({officialForm:true,business:"Cane products",licence:"TRADE-LEGACY",limited:false});
  await verifyMembershipSandbox(id);
  await verifyMembershipCheckout(id);
  const pilotId = await legacyGuest(page,stored.data);
  await db.query("update requests set state='payment',amount=20000 where id=$1",[pilotId]);
  await verifyLiveMembershipTestCheckout(pilotId);
});

async function verifyMembershipSandbox(id:string) {
  const {rows:[applicant]} = await db.query<Account>("select a.* from accounts a join requests r on r.account_id=a.id where r.id=$1",[id]);
  const callbackOrigin = "https://banglacraft.org";
  const config = {SSL_MEMBERSHIP_SANDBOX_REQUEST:id,SSL_TEST_STORE:"synthetic",SSL_TEST_PASSWORD:"synthetic",SSL_CALLBACK_ORIGIN:callbackOrigin,SSL_TEST_CARD_CHANNEL:"visacard"};
  const previous = Object.keys(config).map(key=>[key,process.env[key]] as const);
  Object.assign(process.env,config);
  const callback = new FormData();
  let offerVisa = false;
  const fetch = mock.method(globalThis,"fetch",(input:URL|string,init?:RequestInit)=>{
    const url = new URL(input);
    expect(url.origin).toBe("https://sandbox.sslcommerz.com");
    if (url.pathname.endsWith("validationserverAPI.php")) {
      const amount = url.searchParams.get("val_id")==="wrong-amount" ? "20000" : "20";
      return Promise.resolve(Response.json({status:"VALID",tran_id:callback.get("tran_id"),amount,currency:"BDT",risk_level:"0"}));
    }
    const body = init?.body as URLSearchParams;
    expect(body.get("total_amount")).toBe("20");
    expect(body.get("multi_card_name")).toBe("visacard");
    expect(body.get("cus_email")).toBe("payment-test@example.test");
    expect(body.get("fail_url")).toBe(callbackOrigin+"/api/payments/sandbox-failure");
    expect(body.get("ipn_url")).toBe(callbackOrigin+"/api/payments/sandbox-ipn");
    callback.set("tran_id",body.get("tran_id")!);
    const desc = [{gw:"bkash",redirectGatewayURL:"https://sandbox.sslcommerz.com/wallet"}];
    if (offerVisa) desc.push({gw:"visacard",redirectGatewayURL:"https://sandbox.sslcommerz.com/visa"});
    return Promise.resolve(Response.json({status:"SUCCESS",GatewayPageURL:"https://sandbox.sslcommerz.com/checkout",desc}));
  });
  try {
    await expect(startMembershipSandbox({...applicant,id},id)).rejects.toMatchObject({status:404});
    await expect(startMembershipSandbox(applicant,"00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({status:404});
    await expect(startMembershipSandbox(applicant,id)).rejects.toMatchObject({status:502});
    offerVisa = true;
    expect(await startMembershipSandbox(applicant,id)).toEqual({path:"https://sandbox.sslcommerz.com/visa"});
    expect(await membershipSandboxReturn("failure",callback)).toBe("/portal/application?sandbox-payment=failure");
    expect(await membershipSandboxReturn("success",callback)).toBe("/portal/application?sandbox-payment=unverified");
    callback.set("val_id","wrong-amount");
    expect(await membershipSandboxReturn("success",callback)).toBe("/portal/application?sandbox-payment=unverified");
    expect(await membershipSandboxVerification(id)).toBeUndefined();
    callback.set("val_id","valid-sandbox");
    const body = new URLSearchParams({tran_id:String(callback.get("tran_id")),val_id:"valid-sandbox",status:"VALID"});
    const ipn = await paymentReturn(new Request(callbackOrigin+"/api/payments/sandbox-ipn",{
      method:"POST",body,headers:{"content-length":String(body.toString().length)},
    }),{params:Promise.resolve({event:"sandbox-ipn"})});
    expect(ipn.status).toBe(200);
    expect(await ipn.text()).toBe("OK");
    expect(await membershipSandboxReturn("success",callback)).toBe("/portal/application?sandbox-payment=success");
    expect(await membershipSandboxReturn("success",callback)).toBe("/portal/application?sandbox-payment=success");
    expect(await membershipSandboxVerification(id)).toEqual({risk_level:0});
    expect(fetch.mock.callCount()).toBe(4);
    expect((await gatewayNotification("success",callback)).issuingIds).toEqual([]);
    expect((await db.query("select state from requests where id=$1",[id])).rows[0].state).toBe("payment");
    expect((await db.query("select 1 from payments where request_id=$1",[id])).rowCount).toBe(0);
  } finally {
    mock.restoreAll();
    for (const [key,value] of previous) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
}

async function verifyLiveMembershipTestCheckout(id:string) {
  const {rows:[applicant]} = await db.query<Account>("select a.* from accounts a join requests r on r.account_id=a.id where r.id=$1",[id]);
  const config = {PORTAL_TEST:"0",SSL_MODE:"live-test",SSL_LIVE_STORE:"synthetic",SSL_LIVE_PASSWORD:"synthetic",
    SSL_TEST_REQUESTS:"",SSL_TEST_CARD_CHANNEL:"visacard",SMTP_URL:""};
  const previous = Object.keys(config).map(key=>[key,process.env[key]] as const);
  Object.assign(process.env,config);
  const hostedUrl = "https://pay.sslcommerz.com/checkout";
  let transactionId = "";
  const fetch = mock.method(globalThis,"fetch",(input:URL|string,init?:RequestInit)=>{
    const url = new URL(input);
    expect(url.origin).toBe("https://securepay.sslcommerz.com");
    if (url.pathname.endsWith("merchantTransIDvalidationAPI.php")) {
      return Promise.resolve(Response.json({APIConnect:"DONE",status:"CANCELLED",tran_id:transactionId,sessionkey:"live-test-session"}));
    }
    if (url.pathname.endsWith("validationserverAPI.php")) {
      return Promise.resolve(Response.json({status:"VALID",tran_id:transactionId,amount:"20",currency:"BDT",risk_level:"0"}));
    }
    const payload = init?.body as URLSearchParams;
    expect(payload.get("total_amount")).toBe("20");
    expect(payload.has("multi_card_name")).toBe(false);
    transactionId = payload.get("tran_id")!;
    return Promise.resolve(Response.json({status:"SUCCESS",GatewayPageURL:hostedUrl,sessionkey:"live-test-session",
      desc:[{gw:"visacard",redirectGatewayURL:"https://securepay.sslcommerz.com/visa"}]}));
  });
  try {
    expect(checkoutMethod(undefined,"membership")).toBe("sslcommerz");
    expect(checkoutMethod(id,"membership")).toBe("sslcommerz");
    expect(cardTestRequest(id)).toBe(true);
    expect(checkoutMethod(id,"renewal")).toBe("sslcommerz");
    expect(await startPayment(applicant,{id})).toEqual({path:hostedUrl});
    expect(await startPayment(applicant,{id})).toEqual({path:hostedUrl});
    expect(fetch.mock.callCount()).toBe(1);
    const {rows:[attempt]} = await db.query("select amount,gateway_test_amount from payments where gateway_id=$1",[transactionId]);
    expect(attempt).toEqual({amount:20000,gateway_test_amount:20});
    const notification = new FormData();
    notification.set("tran_id",transactionId);
    expect((await gatewayNotification("cancel",notification)).path).toBe(`/portal/application/${id}`);

    const firstTransaction = transactionId;
    expect(await startPayment(applicant,{id})).toEqual({path:hostedUrl});
    expect(transactionId).not.toBe(firstTransaction);
    expect((await db.query("select amount,gateway_test_amount from payments where gateway_id=$1",[transactionId])).rows)
      .toEqual([{amount:20000,gateway_test_amount:20}]);
    notification.set("tran_id",transactionId);
    notification.set("val_id","verified-payment");
    expect((await gatewayNotification("ipn",notification)).path).toBe(`/portal/application/${id}`);
    await gatewayNotification("success",notification);
    expect((await db.query("select state from requests where id=$1",[id])).rows).toEqual([{state:"operator"}]);
    expect((await db.query("select amount,gateway_test_amount from payments where request_id=$1 and stage='credited'",[id])).rows)
      .toEqual([{amount:20000,gateway_test_amount:20}]);
  } finally {
    mock.restoreAll();
    for (const [key,value] of previous) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
}

async function verifyMembershipCheckout(id:string) {
  const {rows:[applicant]} = await db.query<Account>("select a.* from accounts a join requests r on r.account_id=a.id where r.id=$1",[id]);
  const {rows:[operator]} = await db.query<Account>("select * from accounts where staff_username='STAFF002'");
  const config = {SSL_MODE:"sandbox",SSL_TEST_STORE:"synthetic",SSL_TEST_PASSWORD:"synthetic",SSL_TEST_REQUESTS:""};
  const previous = Object.entries(config).map(([key])=>[key,process.env[key]] as const);
  Object.assign(process.env,config);
  let transactionId = "";
  let attempts = 0;
  mock.method(globalThis,"fetch",(input:URL|string,init?:RequestInit)=>{
    const url = new URL(input);
    expect(url.hostname).toBe("sandbox.sslcommerz.com");
    if (url.pathname.endsWith("/api.php")) {
      const payload = init?.body as URLSearchParams;
      expect(payload.get("total_amount")).toBe("20000");
      expect(payload.get("currency")).toBe("BDT");
      expect(payload.get("cus_email")).toBe(applicant.email);
      transactionId = payload.get("tran_id")!;
      attempts++;
      return Promise.resolve(Response.json({status:"SUCCESS",GatewayPageURL:"https://sandbox.sslcommerz.com/checkout",sessionkey:`attempt-${attempts}`}));
    }
    if (url.pathname.endsWith("merchantTransIDvalidationAPI.php")) {
      return Promise.resolve(Response.json({APIConnect:"DONE",status:"CANCELLED",tran_id:transactionId,sessionkey:`attempt-${attempts}`}));
    }
    const amount = url.searchParams.get("val_id")==="wrong-amount" ? "5000" : "20000";
    return Promise.resolve(Response.json({status:"VALID",tran_id:transactionId,amount,currency:"BDT",risk_level:"0",bank_tran_id:"Synthetic membership payment"}));
  });
  try {
    process.env.SSL_TEST_REQUESTS = "00000000-0000-0000-0000-000000000000";
    await expect(startPayment(applicant,{id})).rejects.toMatchObject({status:403});
    process.env.SSL_TEST_REQUESTS = "";
    expect(await startPayment(applicant,{id})).toEqual({path:"https://sandbox.sslcommerz.com/checkout"});
    expect(await startPayment(applicant,{id})).toEqual({path:"https://sandbox.sslcommerz.com/checkout"});
    expect(attempts).toBe(1);
    await expect(cashAction(operator,{id,action:"record",reference:`DUP-${id}`,amount:20000,date:new Date().toISOString().slice(0,10)}))
      .rejects.toMatchObject({status:409});
    const notification = new FormData();
    notification.set("tran_id",transactionId);
    expect((await gatewayNotification("cancel",notification)).path).toBe(`/portal/application/${id}`);
    await startPayment(applicant,{id});
    expect(attempts).toBe(2);
    notification.set("tran_id",transactionId);
    notification.set("val_id","wrong-amount");
    await gatewayNotification("ipn",notification);
    expect((await db.query("select state from requests where id=$1",[id])).rows[0].state).toBe("payment");
    notification.set("val_id","synthetic-valid");
    await gatewayNotification("ipn",notification);
    await gatewayNotification("ipn",notification);
    expect((await db.query("select state from requests where id=$1",[id])).rows[0].state).toBe("operator");
    expect((await db.query("select channel,amount from payments where request_id=$1 and stage='credited'",[id])).rows)
      .toEqual([{channel:"online",amount:20000}]);
  } finally {
    mock.restoreAll();
    for (const [key,value] of previous) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
}

test("live POC renewal stays settled when full-price SSLCommerz checkout resumes", async () => {
  const year = fiscalYear();
  const {rows:[company]} = await db.query(`insert into companies(name,profile)
    values('Synthetic POC Member','{"phone":"01712345678"}') returning id`);
  await db.query(`insert into memberships(serial,company_id,status,paid_through)
    values('0997',$1,'active',$2)`,[company.id,year-1]);
  const {rows:[account]} = await db.query<Account>(`insert into accounts(username,name,email,kind,company_id,enabled,email_verified)
    values('0997','Synthetic POC Member','poc-renewal@example.test','member',$1,true,true) returning *`,[company.id]);
  const config = {PORTAL_TEST:"0",PORTAL_OPEN:"1",SSL_MODE:"live-test",SSL_LIVE_STORE:"synthetic",SSL_LIVE_PASSWORD:"synthetic",SSL_TEST_REQUESTS:"",MEMBERSHIP_DUES_LIVE:"",SMTP_URL:""};
  const previous = Object.keys(config).map(key=>[key,process.env[key]] as const);
  Object.assign(process.env,config);
  let tran = "";
  let expectedCharge = 50;
  mock.method(globalThis,"fetch",(input:URL|string,init?:RequestInit)=>{
    const url = new URL(input);
    expect(url.origin).toBe("https://securepay.sslcommerz.com");
    if (url.pathname.endsWith("/api.php")) {
      const payload = init?.body as URLSearchParams;
      expect(payload.get("total_amount")).toBe(String(expectedCharge));
      expect(payload.has("multi_card_name")).toBe(false);
      tran = payload.get("tran_id")!;
      return Promise.resolve(Response.json({status:"SUCCESS",GatewayPageURL:"https://pay.sslcommerz.com/checkout",sessionkey:"synthetic"}));
    }
    expect(url.pathname).toContain("validationserverAPI.php");
    return Promise.resolve(Response.json({status:"VALID",tran_id:tran,amount:String(expectedCharge),currency:"BDT",risk_level:"0"}));
  });
  try {
    const date = isoDate();
    const renewalGross = async () => (await report(date,date))[2].find(row=>row.kind==="renewal" && row.channel==="online")?.gross ?? 0;
    const before = await renewalGross();
    for (const {term,fee,testAmount} of [
      {term:year,fee:5000,testAmount:50},
      {term:year+1,fee:5000,testAmount:null},
    ]) {
      const {rows:[request]} = await db.query(`insert into requests(kind,account_id,company_id,state,amount,year)
        values('renewal',$1,$2,'payment',$3,$4) returning id`,[account.id,company.id,fee,term]);
      expectedCharge = testAmount ?? fee;
      await startPayment(account,{id:request.id});
      process.env.SSL_MODE = "live";
      const form = new FormData();
      form.set("tran_id",tran);
      form.set("val_id","verified-payment");
      expect((await gatewayNotification("ipn",form)).issuingIds).toEqual([request.id]);
      process.env.PORTAL_TEST = "1";
      await issue(request.id);
      process.env.PORTAL_TEST = "0";
      expect((await gatewayNotification("success",form)).issuingIds).toEqual([]);
      const {rows} = await db.query(`select r.state,p.stage,p.amount,p.gateway_test_amount from requests r
        join payments p on p.request_id=r.id where r.id=$1`,[request.id]);
      expect(rows).toEqual([{state:"issued",stage:"credited",amount:fee,gateway_test_amount:testAmount}]);
      expect(await renewalGross()).toBe(before+(testAmount===null ? fee : 0));
    }
    const {rows} = await db.query("select paid_through from memberships where company_id=$1",[company.id]);
    expect(rows).toEqual([{paid_through:year+1}]);

    // The live dues override keeps legacy checkouts on the POC and bills new ledger dues in full.
    const due = 3750, term = year-1;
    await db.query("insert into membership_dues_ledger(company_id,year,kind,amount) values($1,$2,'opening',$3)",[company.id,term,due]);
    const {rows:[renewal]} = await db.query(`insert into requests(kind,account_id,company_id,state,amount,year,data)
      values('renewal',$1,$2,'payment',$3,$4,$5) returning id`,
    [account.id,company.id,due,year,JSON.stringify({dues:[{year:String(term),amount:String(due)}]})]);
    process.env.SSL_MODE = "live-test";
    await expect(startPayment(account,{id:renewal.id})).rejects.toMatchObject({status:503});
    process.env.MEMBERSHIP_DUES_LIVE = "1";
    expectedCharge = due;
    await startPayment(account,{id:renewal.id});
    const {rows:[attempt]} = await db.query("select gateway_test_amount from payments where request_id=$1",[renewal.id]);
    expect(attempt.gateway_test_amount).toBeNull();
    const notification = new FormData();
    notification.set("tran_id",tran);
    notification.set("val_id","verified-full-dues");
    expect((await gatewayNotification("ipn",notification)).issuingIds).toEqual([]);
    expect((await membershipBalance(company.id))?.total).toBe(0);
    expect(await renewalGross()).toBe(before+5000+due);
  } finally {
    mock.restoreAll();
    for (const [key,value] of previous) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
});

test("Cash Incentive saved buyers are private and required before submission",async ({browser,page}) => {
  await serviceMember(page);
  const suffix = randomBytes(4).toString("hex");
  const partner = {
    buyer:`Synthetic Legacy Buyer ${suffix}`,buyerAddress:"Synthetic buyer address",
    bank:"Synthetic Buyer Bank",bankAddress:"Synthetic bank address",
  };
  await api(page.request,"cash-buyer",{...partner,bankAddress:" "},400);
  const draft = await api(page.request,"save",{kind:"cash-incentive",data:{...partner,contract:"Buyer order to retain"}});
  const {rows:[draftRow]} = await db.query("select data from requests where id=$1",[draft.id]);
  expect(draftRow.data).toEqual({contract:"Buyer order to retain"});
  const missing = await api(page.request,"submit",{id:draft.id},400);
  expect(missing.fields).toEqual([expect.objectContaining({name:"cashBuyerId"})]);

  // Simulate a draft created before the saved-buyer directory.
  await db.query("update requests set data=data||$2::jsonb where id=$1",[draft.id,partner]);
  const other = await browser.newPage({baseURL:base});
  const {rows:[account]} = await db.query("select must_change,email from accounts where username='0003'");
  if (account.must_change) await member(other,"0003");
  else await signInMember(other,"0003","UpdatedMember!12345",account.email);
  const otherName = `Other member's buyer ${suffix}`;
  const {id:otherBuyer} = await api(other.request,"cash-buyer",{...partner,buyer:otherName});
  await api(page.request,"save",{id:draft.id,kind:"cash-incentive",data:{cashBuyerId:otherBuyer}},400);
  await api(page.request,"cash-buyer",{...partner,id:otherBuyer},404);
  expect((await page.request.get(base+`/portal/buyers/${otherBuyer}`)).status()).toBe(404);

  await page.goto(`/portal/request/${draft.id}/edit`);
  const selector = page.getByRole("combobox",{name:"Overseas buyer"});
  await expect(selector).toHaveValue("");
  await expect(selector.locator(`option[value="${otherBuyer}"]`)).toHaveCount(0);
  await page.getByRole("button",{name:"Add to Cash Incentive cart"}).click();
  await expect(page.getByText("Select a buyer from your saved buyers.",{exact:true})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Add a buyer",exact:true}).click();
  const dialog = page.getByRole("dialog",{name:"Add a buyer"});
  await expect(dialog.getByLabel("Overseas buyer",{exact:true})).toHaveValue(partner.buyer);
  await expect(dialog.getByLabel("Buyer address",{exact:true})).toHaveValue(partner.buyerAddress);
  await expect(dialog.getByLabel("Buyer's bank",{exact:true})).toHaveValue(partner.bank);
  await expect(dialog.getByLabel("Bank address",{exact:true})).toHaveValue(partner.bankAddress);
  await dialog.getByRole("button",{name:"Save buyer"}).click();
  await expect(dialog).toBeHidden();
  await expect(selector.locator("option:checked")).toHaveText(`${partner.buyer} · ${partner.bank}`);
  await expect(page.getByLabel("Contract, purchase order or LC reference")).toHaveValue("Buyer order to retain");
  await expect(page.getByLabel("Bank address",{exact:true})).toHaveValue(partner.bankAddress);
  await expect(page.getByLabel("Bank address",{exact:true})).toHaveAttribute("readonly","");
  const cashBuyerId = await selector.inputValue();
  await api(page.request,"save",{id:draft.id,kind:"cash-incentive",data:{cashBuyerId,bank:"Forged bank"}});
  const {rows:[saved]} = await db.query("select data from requests where id=$1",[draft.id]);
  expect(saved.data).toEqual({...partner,cashBuyerId});

  await other.goto("/portal/buyers");
  await expect(other.getByText(otherName,{exact:true})).toBeVisible();
  await expect(other.getByText(partner.buyer,{exact:true})).toHaveCount(0);
  await other.close();
});

test("Cash Incentive charges each application before routing the exact paid cart to the Operator",async ({browser,page},testInfo) => {
  const threshold = 80;
  await serviceMember(page);
  const partner = {
    buyer:"CONFIDENTIAL BUYER",buyerAddress:"Private buyer address",
    bank:"CONFIDENTIAL BANK",bankAddress:"Private bank address",
  };
  await page.goto("/portal/buyers");
  await expect(page.getByRole("link",{name:"Saved buyers",exact:true})).toHaveAttribute("aria-current","page");
  await page.getByRole("link",{name:"Add a buyer",exact:true}).click();
  await page.getByLabel("Overseas buyer",{exact:true}).fill(partner.buyer);
  await page.getByLabel("Buyer address",{exact:true}).fill(partner.buyerAddress);
  await page.getByLabel("Buyer's bank",{exact:true}).fill(partner.bank);
  await page.getByLabel("Bank address",{exact:true}).fill(partner.bankAddress);
  await page.getByRole("button",{name:"Save buyer"}).click();
  await expect(page).toHaveURL(base+"/portal/buyers");
  await expect(page.getByText(partner.buyer,{exact:true})).toBeVisible();
  await page.goto("/portal/new/cash-incentive");
  const {rows:[fee]} = await db.query("select id,bands from fee_versions where effective='2023-02-15' and state='published'");
  expect(fee.bands).toHaveLength(39);
  const addToCart = page.getByRole("button",{name:"Add to Cash Incentive cart"});
  await expect(addToCart).toBeEnabled();
  const fobInput = page.getByLabel("Net FOB, field 12 (USD)",{exact:true});
  await fobInput.fill("235000");
  await expect(page.getByText("Service charge BDT 32,400",{exact:true})).toBeVisible();
  await fobInput.fill("235000.01");
  await expect(page.getByText("Service charge BDT 33,600",{exact:true})).toBeVisible();
  await fobInput.fill("355000.01");
  await expect(page.getByText("No published service charge covers this net FOB.",{exact:true})).toBeVisible();
  await api(page.request,"cash-settings",{percentage:threshold},403);
  await api(page.request,"fees",{action:"draft"},403);
  await db.query("update accounts set roles=array_append(roles,'admin') where staff_username='STAFF001' and not ('admin'=any(roles))");
  const operator = await browser.newPage({ baseURL:base });
  await staff(operator,"STAFF001");
  expect((await operator.request.get(base+"/portal/buyers")).status()).toBe(404);
  await api(operator.request,"cash-buyer",partner,403);
  const profileImage = await operator.request.post(base+"/api/portal/member-signature",{headers:{origin:base},multipart:{
    serial:"0001",file:{name:"synthetic.png",mimeType:"image/png",buffer:png},
  }});
  expect(profileImage.status(),await profileImage.text()).toBe(200);
  const longAddress = Array.from({length:10},(_,index)=>
    `Building ${index+1}, Sample Handicraft Export Business Park, Dhaka, Bangladesh.`).join("\n");
  const data = {
    exporter:"Sample Loom Studio",exporterAddress:longAddress,...partner,contract:"PO-1",contractDate:"2026-07-05",contractValue:"263.49",
    invoice:"INV1",invoiceDate:"2026-07-06",invoiceValue:"263.49",invoiceQuantity:"5 pcs",shipmentDate:"2026-07-07",destination:"Port",
    goods:"Woven mats",goodsQuantity:"5 pcs",goodsValue:"263.49",inputs:"Jute",inputQuantity:"10 kg",inputValue:"1200",
    suppliers:`Private supplier\n${longAddress}`,exp:"EXP-1",expDate:"2026-07-07",expValue:"263.49",proceeds:"263.49",proceedsDate:"2026-07-08",
    prc:"PRC-1",prcDate:"2026-07-09",fob:"263.49",
  };
  const forwarding = twoPageAttachment(1100000);
  const forwardingName = "Synthetic forwarding letter.pdf";
  const buyerPicker = page.getByRole("combobox",{name:"Overseas buyer"});
  await buyerPicker.selectOption({label:`${partner.buyer} · ${partner.bank}`});
  const cashBuyerId = await buyerPicker.inputValue();
  await expect(page.getByLabel("Buyer address",{exact:true})).toHaveValue(partner.buyerAddress);
  await expect(page.getByLabel("Buyer's bank",{exact:true})).toHaveValue(partner.bank);
  await expect(page.getByLabel("Bank address",{exact:true})).toHaveValue(partner.bankAddress);
  await page.getByLabel("Invoice number, invoice 1",{exact:true}).fill("DRAFT-ONLY");
  await page.locator('input[name="file-forwarding"]').setInputFiles({name:forwardingName,mimeType:"application/pdf",buffer:forwarding});
  await page.route("**/api/portal/upload",async route=>{
    await expect(page.getByRole("button",{name:`Uploading ${forwardingName}…`})).toBeVisible();
    await route.continue();
  },{times:1});
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+\/edit$/);
  await expect(page.getByLabel("Invoice number, invoice 1",{exact:true})).toHaveValue("DRAFT-ONLY");
  const id = page.url().split("/").at(-2)!;
  const {rows:[asset]} = await db.query<{id:string;bytes:number}>(
    "select id,octet_length(content) as bytes from assets where request_id=$1 and category='forwarding'",[id]);
  expect(asset.bytes).toBeLessThan(forwarding.length/2);
  await api(page.request,"save",{id,kind:"cash-incentive",data:{...data,cashBuyerId}});
  for (const category of ["order","invoice","exp","packing","lading","shipping","prc"]) await upload(page.request,id,category);
  await page.reload();
  await expect(buyerPicker).toHaveValue(cashBuyerId);
  await expect(page.getByLabel("Invoice number, invoice 1",{exact:true})).toHaveValue("INV1");
  await expect(page.getByLabel("Shipment date, invoice 1",{exact:true})).toHaveValue("07/07/2026");
  await page.getByRole("button",{name:"Remove invoice 1",exact:true}).click();
  const sheetRows = Array.from({length:17},(_,index)=>({
    invoice:`SYN-INV-${String(index+1).padStart(2,"0")}`,
    exp:`0458000${String(index || 1).padStart(2,"0")}2026`,
    cells:[
      `SYN-INV-${String(index+1).padStart(2,"0")}`,index===1 ? "31.06.2026" : "06.07.2026",
      index===1 ? "5" : index===16 ? "5 KG" : "5 PCS",index===0 ? "$1,075.50" : "75.50",
      index===1 ? "" : "2026-07-07",index===1 ? "" : index===16 ? "Malaysia" : "Belgium",
      `0458000${String(index || 1).padStart(2,"0")}2026`,index===1 ? "" : "07/07/2026",index===16 ? "80" : "",
    ],
  }));
  await page.getByRole("button",{name:"Paste from spreadsheet"}).click();
  await page.getByLabel("Spreadsheet rows").fill(sheetRows.map(row=>row.cells.join("\t")).join("\n"));
  await page.getByRole("button",{name:"Preview rows"}).click();
  await expect(page.getByText("Row 2. Enter a valid date.")).toBeVisible();
  await page.getByRole("button",{name:"Add 17 rows"}).click();
  await page.getByRole("button",{name:"Fill blank dates, destinations and units from first invoice"}).click();
  await page.getByRole("button",{name:"Copy invoice values to blank EXP values"}).click();
  await page.setViewportSize({width:390,height:844});
  await addToCart.click();
  await expect(page.getByLabel("Invoice date, invoice 2",{exact:true})).toBeFocused();
  await page.getByLabel("Invoice date, invoice 2",{exact:true}).fill("06/07/2026");
  await expect(page.getByLabel("Destination port or country, invoice 2",{exact:true})).toHaveValue("Belgium");
  await page.getByRole("button",{name:"Use invoice totals"}).click();
  await expect(page.getByLabel("Exported quantity and unit")).toHaveValue("80 PCS, 5 KG");
  await expect(page.getByLabel("Exported goods value (USD)")).toHaveValue("2283.50");
  await page.setViewportSize({width:1280,height:720});
  const savedDraft = page.waitForResponse(response=>response.url().endsWith("/api/portal/save"));
  await page.getByRole("button",{name:"Save draft"}).click();
  expect((await savedDraft).ok()).toBe(true);
  await expect(page.getByRole("button",{name:"Save draft"})).toBeEnabled();
  await page.reload();
  await expect(page.getByLabel("EXP number, invoice 17",{exact:true})).toHaveValue(sheetRows[16].exp);
  await expect(page.getByText("Service charge BDT 450",{exact:true})).toBeVisible();
  const invoicePacketName = "Synthetic commercial invoice packet.pdf";
  await page.locator('input[name="file-invoice"]').setInputFiles({name:invoicePacketName,mimeType:"application/pdf",buffer:forwarding});
  await page.route("**/api/portal/upload",async route=>{
    await expect(page.getByRole("button",{name:`Uploading ${invoicePacketName}…`})).toBeVisible();
    await route.continue();
  },{times:1});
  await addToCart.click();
  await expect(page).toHaveURL(base+"/portal/cart");
  const { rows:[submitted] } = await db.query("select state,amount,summary,signature,submitted_at,submitted_data from requests where id=$1",[id]);
  expect(submitted).toMatchObject({state:"cash-payment",amount:450,summary:{pricedFob:"263.49",feeVersion:fee.id,ceiling:1000}});
  expect(submitted.submitted_at).toBeInstanceOf(Date);
  expect(submitted.submitted_data).toMatchObject({...partner,cashBuyerId});
  expect(submitted.submitted_data.invoices.map((row:{invoice:string})=>row.invoice)).toEqual(sheetRows.map(row=>row.invoice));
  expect(submitted.submitted_data.invoices[1]).toMatchObject({invoiceDate:"2026-07-06",invoiceQuantity:"5 PCS",exp:sheetRows[0].exp,expValue:"75.50"});
  expect(submitted.submitted_data.invoices[16]).toMatchObject({destination:"Malaysia",expValue:"80"});
  expect(submitted.submitted_data.cashExporterDeclaration).toContain("দেশীয় উপকরণ");
  await operator.getByRole("link",{name:"Cash Incentive settings"}).click();
  await operator.getByLabel("Domestic-material threshold (%)").fill(String(threshold));
  await operator.getByRole("button",{name:"Save threshold"}).click();
  await expect(operator.getByText("Current threshold · More than 80%")).toBeVisible();
  await api(operator.request,"cash-settings",{percentage:100},400);
  const staleThreshold = 79;
  await api(operator.request,"cash-settings",{percentage:staleThreshold});
  const request = "/portal/request/"+id;
  await operator.goto("/portal/office?view=all");
  await expect(operator.getByRole("link",{name:cashReference(id),exact:true})).toHaveCount(0);
  expect((await operator.request.get(base+`/api/files/${id}?type=preview`)).status()).toBe(404);
  expect((await operator.request.get(base+`/api/files/${asset.id}`)).status()).toBe(404);
  await api(operator.request,"decision",{id,action:"advance",fob:"263.49"},403);
  await api(operator.request,"cash",{id,action:"record",amount:450},409);
  expect((await operator.request.get(base+request)).status()).toBe(404);

  expect((await operator.request.post(base+"/api/portal/member-signature",{headers:{origin:base},multipart:{
    serial:"0001",file:{name:"replacement.png",mimeType:"image/png",buffer:png},
  }})).status()).toBe(200);
  const submitAnother = async (invoice:string,fob:string) => {
    const invoices = invoice==="INV3" ? Array.from({length:5},(_,index)=>({
      invoice:`INV3-${index+1}`, invoiceDate:data.invoiceDate, invoiceQuantity:data.invoiceQuantity, invoiceValue:data.invoiceValue,
      shipmentDate:data.shipmentDate, destination:data.destination, exp:`EXP-3-${index+1}`, expDate:data.expDate, expValue:data.expValue,
    })) : undefined;
    const { id:other } = await api(page.request,"save",{kind:"cash-incentive",data:{ ...data,cashBuyerId,invoice,fob,invoices }});
    for (const category of ["forwarding","order","invoice","exp","packing","lading","shipping","prc"]) await upload(page.request,other,category);
    const stale = await api(page.request,"submit",{id:other,declarationThreshold:threshold},409);
    expect(stale.error).toContain("review the current Cash Incentive declaration");
    return other as string;
  };
  const second = await submitAnother("INV2","1000.01");
  const third = await submitAnother("INV3","1000");
  const pending = await submitAnother("INV4","355000");
  await api(operator.request,"cash-settings",{percentage:threshold});
  for (const other of [second,third]) await api(page.request,"submit",{id:other,declarationThreshold:threshold});
  await page.goto(`/portal/request/${pending}/edit`);
  await page.getByRole("button",{name:"Remove invoice 1",exact:true}).click();
  await page.getByRole("button",{name:"Add invoice",exact:true}).click();
  const singleInvoice = {
    "Invoice number": "MANUAL-001", "Invoice date": "06/07/2026", "Quantity and unit": "5 PCS", "Invoice value (USD)": "263.49",
    "Shipment date": "07/07/2026", "Destination port or country": "Belgium", "EXP number": "0012345", "EXP date": "07/07/2026", "EXP value (USD)": "263.49",
  };
  for (const [label,value] of Object.entries(singleInvoice)) {
    await page.getByLabel(`${label}, invoice 2`,{exact:true}).fill(value);
  }
  await addToCart.click();
  await expect(page).toHaveURL(base+"/portal/cart");
  await page.goto("/portal/cart");
  await expect(page.getByRole("heading",{name:"Cash Incentive cart"})).toBeVisible();
  await expect(page.getByRole("row").filter({hasText:cashReference(id)}).getByRole("cell",{name:"৳450"})).toBeVisible();
  await expect(page.getByRole("row").filter({hasText:cashReference(second)}).getByRole("cell",{name:"৳720"})).toBeVisible();
  await expect(page.getByRole("row").filter({hasText:cashReference(third)}).getByRole("cell",{name:"৳450"})).toBeVisible();
  await expect(page.getByRole("row").filter({hasText:cashReference(pending)}).getByRole("cell",{name:"৳46,800"})).toBeVisible();
  await page.getByRole("checkbox",{name:`Select application ${cashReference(pending)}`}).uncheck();
  await expect(page.locator(".cart-total")).toContainText("৳1,620");
  const { rows:signatures } = await db.query("select id,signature,submitted_data from requests where id=any($1::uuid[])",[[id,second]]);
  expect(signatures.find(row=>row.id===id)?.signature).toBe(submitted.signature);
  expect(signatures.find(row=>row.id===second)?.signature).not.toBe(submitted.signature);
  expect(signatures.find(row=>row.id===second)?.submitted_data.cashExporterDeclaration).toContain("৮০% এর ঊর্ধ্বে");
  await verifyCashIncentiveCheckout(page,[id,second,third],pending);

  await operator.goto(request);
  await expect(operator.getByText("CONFIDENTIAL BUYER")).toBeVisible();
  await operator.getByRole("button",{name:forwardingName,exact:true}).click();
  const forwardingPreview = operator.getByRole("dialog");
  await expect(forwardingPreview.getByText("Page 1 of 2")).toBeVisible();
  await forwardingPreview.getByRole("button",{name:"Next page"}).click();
  const secondPage = forwardingPreview.getByRole("img",{name:"PDF page 2"});
  await expect.poll(() => secondPage.evaluate((canvas:HTMLCanvasElement) =>
    Array.from(canvas.getContext("2d")!.getImageData(canvas.width/2,canvas.height/2,1,1).data))).toEqual([0,0,255,255]);
  await forwardingPreview.getByRole("button",{name:"Close preview"}).click();
  await operator.getByRole("button",{name:invoicePacketName,exact:true}).click();
  const packetPreview = operator.getByRole("dialog");
  await expect(packetPreview.getByText("Page 1 of 2")).toBeVisible();
  await packetPreview.getByRole("button",{name:"Next page"}).click();
  await expect.poll(() => packetPreview.getByRole("img",{name:"PDF page 2"}).evaluate((canvas:HTMLCanvasElement) =>
    Array.from(canvas.getContext("2d")!.getImageData(canvas.width/2,canvas.height/2,1,1).data))).toEqual([0,0,255,255]);
  await packetPreview.getByRole("button",{name:"Close preview"}).click();
  const assertInvoicePdf = (pdf:Buffer) => {
    const pages = /^Pages:\s+(\d+)$/m.exec(execFileSync("pdfinfo",["-"],{input:pdf,encoding:"utf8"}));
    expect(Number(pages?.[1])).toBeGreaterThan(1);
    const content = execFileSync("pdftotext",["-layout","-","-"],{input:pdf,encoding:"utf8"});
    expect(content.match(/SYN-INV-\d{2}/g)).toEqual([...sheetRows,...sheetRows].map(row=>row.invoice));
    expect(content.match(/0458000\d{2}2026/g)).toEqual(sheetRows.map(row=>row.exp));
    expect(content).toContain("263.49");
  };
  const preview = await operator.request.get(base+`/api/files/${id}?type=preview`);
  expect(preview.status(),await preview.text().then(s=>s.slice(0,100))).toBe(200);
  expect(preview.headers()["content-disposition"]).toBe("attachment; filename*=UTF-8''"+
    encodeURIComponent(`Cash Incentive Review Copy - ${cashReference(id)}.pdf`));
  const previewPdf = await preview.body();
  assertInvoicePdf(previewPdf);
  await testInfo.attach("Cash Incentive review copy",{body:previewPdf,contentType:"application/pdf"});
  await operator.getByRole("button",{name:"Cash Incentive review PDF"}).click();
  const reviewCopy = operator.getByRole("dialog");
  await expect(reviewCopy.getByRole("img",{name:"PDF page 1"})).toBeVisible();
  await reviewCopy.getByRole("button",{name:"Close preview"}).click();
  await expect(operator.getByRole("button",{name:"invoice.pdf"})).toHaveCount(1);
  await expect(operator.getByRole("table").getByRole("row")).toHaveCount(18);
  await operator.getByRole("link",{name:"Edit request details"}).click();
  await operator.getByLabel("Destination port or country, invoice 17",{exact:true}).fill("Port Klang");
  await operator.getByRole("button",{name:"Save staff changes"}).click();
  await expect(operator.getByText("Request details saved.")).toBeVisible();
  const {rows:[staffEdited]} = await db.query("select data,submitted_data from requests where id=$1",[id]);
  expect(staffEdited.data.invoices[16].destination).toBe("Port Klang");
  expect(staffEdited.submitted_data.invoices[16].destination).toBe("Malaysia");
  const mismatched = await api(operator.request,"decision",{id,action:"advance",fob:"1000.01"},409);
  expect(mismatched.fields).toEqual([expect.objectContaining({name:"fob"})]);
  await api(operator.request,"decision",{id,action:"advance",fob:"263.49"});
  const reviewer = await browser.newPage({ baseURL:base });
  await staff(reviewer,"STAFF002");
  await api(reviewer.request,"decision",{id,action:"advance"});
  const president = await browser.newPage({ baseURL:base });
  await staff(president,"STAFF003");
  await president.goto(request);
  await expect(president.getByRole("heading",{name:"Approval summary"})).toBeVisible();
  await expect(president.getByText("USD 263.49")).toBeVisible();
  await expect(president.getByText("৳450")).toBeVisible();
  expect(await president.content()).not.toMatch(/CONFIDENTIAL BUYER|Private buyer address|CONFIDENTIAL BANK|Private supplier|SYN-INV-01/);
  expect((await president.request.get(base+`/api/files/${asset.id}`)).status()).toBe(404);
  expect((await president.request.get(base+`/api/files/${asset.id}?inline=1`)).status()).toBe(404);
  expect((await president.request.get(base+`/api/files/${id}?type=preview`)).status()).toBe(404);
  expect((await president.request.get(base+`/api/files/${id}?type=preview&inline=1`)).status()).toBe(404);
  await api(president.request,"decision",{id,action:"edit",data},403);
  await president.getByRole("button",{name:"Approve",exact:true}).click();
  await expect(president.getByText("Payment due",{exact:true})).toHaveCount(0);
  await issue(id);
  const { rows:[requestRow] } = await db.query("select state,signature from requests where id=$1",[id]);
  expect(requestRow.state).toBe("issued");
  expect(requestRow.signature).toBe(submitted.signature);
  const {rows:[issued]} = await db.query("select document from certificates where request_id=$1",[id]);
  assertInvoicePdf(issued.document);
  await page.goto(request);
  const download = page.waitForEvent("download");
  await page.getByRole("link",{name:"Download Cash Incentive Certificate"}).click();
  expect((await download).suggestedFilename()).toBe(`Cash Incentive Certificate - ${cashReference(id)}.pdf`);
  await api(operator.request,"decision",{id:second,action:"advance",fob:"1000.01"});
  await api(reviewer.request,"decision",{id:second,action:"advance"});
  await api(president.request,"decision",{id:second,action:"advance"});
  await issue(second);
  const {rows:[legacyCertificate]} = await db.query("select document from certificates where request_id=$1",[second]);
  expect(execFileSync("pdfinfo",["-"],{input:legacyCertificate.document,encoding:"utf8"})).toMatch(/^Pages:\s+1$/m);
  const correction = await api(operator.request,"decision",{id:third,action:"correct",note:"Clarify the export declaration."});
  expect(correction.path).toBe("/portal/request/"+third);
  await page.goto("/portal/cart");
  await expect(page.getByRole("cell",{name:"Needs Corrections"})).toBeVisible();
  await page.goto(correction.path+"/edit");
  await expect(page.getByLabel("Invoice number, invoice 5",{exact:true})).toHaveValue("INV3-5");
  await page.getByLabel("Net FOB, field 12 (USD)",{exact:true}).fill("950");
  await page.getByRole("button",{name:"Resubmit request"}).click();
  await expect(page).toHaveURL(base+correction.path);
  await expect(page.getByRole("rowheader",{name:"INV3-5"})).toBeVisible();
  expect((await db.query("select state,amount from requests where id=$1",[third])).rows)
    .toEqual([{state:"operator",amount:450}]);
  expect((await db.query("select count(*)::int from certificates where request_id=any($1::uuid[])",[[id,second]])).rows).toEqual([{count:2}]);

  await page.getByRole("link",{name:"Saved buyers",exact:true}).click();
  await page.getByRole("link",{name:`Edit ${partner.buyer}`,exact:true}).click();
  const newAddress = "Updated synthetic bank address";
  await page.getByLabel("Bank address",{exact:true}).fill(newAddress);
  await page.getByRole("button",{name:"Save buyer"}).click();
  await expect(page).toHaveURL(base+"/portal/buyers");
  await page.goto("/portal/new/cash-incentive");
  await buyerPicker.selectOption(cashBuyerId);
  await expect(page.getByLabel("Bank address",{exact:true})).toHaveValue(newAddress);
  const {rows:[unchanged]} = await db.query("select data,submitted_data from requests where id=$1",[id]);
  expect(unchanged.data).toMatchObject(partner);
  expect(unchanged.submitted_data).toMatchObject(partner);
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(base+"/");
  await operator.close(); await reviewer.close(); await president.close();
});

async function verifyCashIncentiveCheckout(page:Page,selected:string[],pending:string) {
  const [first,second,third] = selected;
  const ids = [...selected,pending];
  const { rows:[account] } = await db.query<Account>("select * from accounts where username='0001'");
  const { rows:[other] } = await db.query<Account>("select * from accounts where username='0003'");
  await db.query("update companies set profile=profile||'{\"phone\":\"01712345678\"}'::jsonb where id=$1",[account.company_id]);
  const config = {
    PORTAL_TEST:"0", PORTAL_OPEN:"1", SSL_MODE:"live-test", SSL_LIVE_STORE:"synthetic", SSL_LIVE_PASSWORD:"synthetic", SSL_TEST_REQUESTS:"",
    SECRETARY_SIGNATURE:"fixtures/development/letter-secretary-sample.png", PRESIDENT_SIGNATURE:"fixtures/development/letter-president-sample.png",
    OFFICIAL_SEAL:"fixtures/development/letter-seal-sample.png",
  };
  const previousConfig = Object.keys(config).map(key => [key,process.env[key]] as const);
  Object.assign(process.env,config);
  let transactionId = "";
  mock.method(globalThis,"fetch",(input: URL | string, init?:RequestInit) => {
    const url = new URL(input);
    expect(url.hostname).toBe("securepay.sslcommerz.com");
    if (url.pathname.endsWith("/api.php")) {
      const payload = init?.body as URLSearchParams;
      expect(payload.get("total_amount")).toBe("16");
      expect(payload.has("multi_card_name")).toBe(false);
      expect(payload.get("currency")).toBe("BDT");
      transactionId = payload.get("tran_id")!;
      return Promise.resolve(Response.json({ status:"SUCCESS",GatewayPageURL:"https://pay.sslcommerz.com/checkout",sessionkey:"synthetic-session" }));
    }
    if (url.pathname.endsWith("merchantTransIDvalidationAPI.php")) {
      return Promise.resolve(Response.json({ APIConnect:"DONE", status:"CANCELLED",tran_id:transactionId,sessionkey:"synthetic-session" }));
    }
    const validation = url.searchParams.get("val_id");
    const amount = validation === "underpaid" ? "15.99" : validation === "overpaid" ? "16.01" : "16.00";
    return Promise.resolve(Response.json({ status:"VALID",tran_id:transactionId,amount,currency:validation === "wrong-currency" ? "USD" : "BDT",risk_level:"0",bank_tran_id:"Synthetic checkout" }));
  });
  try {
    const date = isoDate();
    const collections = async () => (await report(date,date))[2].filter(row=>row.kind==="cash-incentive");
    const before = await collections();
    await expect(startPayment(other,{ids:selected})).rejects.toMatchObject({ status:403 });
    await expect(startPayment(account,{id:first})).rejects.toMatchObject({ status:403 });
    await startPayment(account,{ids:[...selected,first],amount:1});
    const returnForm = new FormData();
    returnForm.set("tran_id",transactionId);
    const cancelled = await gatewayNotification("cancel",returnForm);
    await page.goto(cancelled.path);
    await expect(page.getByRole("heading",{name:"Payment cancelled"})).toBeVisible();

    const submissions = await Promise.allSettled([startPayment(account,{ids:selected}),startPayment(account,{ids:[third,second,first]})]);
    expect(submissions.filter(result=>result.status==="fulfilled")).toHaveLength(1);
    expect(submissions.find(result=>result.status==="rejected")).toMatchObject({ reason:{ status:409 } });
    const { rows:allocations } = await db.query(`select a.request_id,a.amount,p.stage,p.gateway_test_amount from payment_allocations a
      join payments p on p.id=a.payment_id where p.gateway_id=$1`,[transactionId]);
    expect(allocations).toHaveLength(3);
    expect(allocations).toEqual(expect.arrayContaining([
      {request_id:first,amount:450,stage:"started",gateway_test_amount:16},
      {request_id:second,amount:720,stage:"started",gateway_test_amount:16},
      {request_id:third,amount:450,stage:"started",gateway_test_amount:16},
    ]));
    returnForm.set("tran_id",transactionId);
    for (const invalid of ["underpaid","overpaid","wrong-currency"]) {
      returnForm.set("val_id",invalid);
      expect((await gatewayNotification("success",returnForm)).issuingIds).toEqual([]);
      const {rows} = await db.query("select distinct state from requests where id=any($1::uuid[])",[ids]);
      expect(rows).toEqual([{state:"cash-payment"}]);
    }

    returnForm.set("val_id","synthetic-valid");
    const verified = await gatewayNotification("ipn",returnForm);
    expect(verified.issuingIds).toEqual([]);
    expect(await gatewayNotification("success",returnForm)).toEqual(verified);
    const { rows:states } = await db.query("select id,state from requests where id=any($1::uuid[])",[ids]);
    expect(states.find(row=>row.id===pending)?.state).toBe("cash-payment");
    expect(states.filter(row=>row.state==="operator").map(row=>row.id).sort()).toEqual([...selected].sort());
    expect((await db.query("select count(*)::int from certificates where request_id=any($1::uuid[])",[ids])).rows).toEqual([{count:0}]);
    const {rows:[ledger]} = await db.query(`select count(*)::int as count,sum(amount)::int as total from request_payments
      where request_id=any($1::uuid[]) and stage='credited'`,[ids]);
    expect(ledger).toEqual({count:3,total:1620});
    expect(await collections()).toEqual(before);
    await expect(startPayment(account,{ids:selected})).rejects.toMatchObject({status:409});
    await page.goto(verified.path);
    await expect(page.getByRole("heading",{name:"Live SSLCommerz test payment verified"})).toBeVisible();
    await expect(page.locator(".payment-panel .amount")).toHaveText("৳16");
    await expect(page.getByText("Submitted",{exact:true})).toHaveCount(3);
    await expect(page.getByRole("link",{name:"Download certificate"})).toHaveCount(0);
  } finally {
    mock.restoreAll();
    for (const [key,value] of previousConfig) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("Certificate of Origin preserves Form A data and requires verified payment before release",async ({page,browser},testInfo)=>{
  await serviceMember(page);
  const data = {
    epb:"EPB-TEST-1",epbRegistration:"EPB-REG-2",exporter:"Synthetic Loom Exporter",exporterAddress:"Test Lane, Dhaka",
    buyer:"Synthetic Importer",buyerAddress:"Test Avenue, Tokyo",country:"Japan",route:"Chattogram by sea",bill:"BOL-TEST-3",
    billDate:"2026-11-20",vessel:"MV Sample",container:"CONT-TEST-4",item:"As per commercial invoice",goods:"50 cartons of jute bags",
    purchaseOrder:"PO-TEST-5",style:"Woven tote",salesContract:"SC-TEST-6",salesContractDate:"2026-11-01",exp:"EXP-TEST-7",expDate:"2026-11-17",
    bin:"BIN-TEST-8",shippingBill:"SB-TEST-9",shippingBillDate:"2026-11-19",origin:"P",hs:"420292",weight:"120 kg",netWeight:"110 kg",
    quantity:"250 pieces",invoice:"INV-TEST-10",invoiceDate:"2026-11-18",
  };
  await page.goto("/services/origin");
  await expect(page.getByText("The service fee is ৳1,000.",{exact:false})).toBeVisible();
  await page.goto("/portal/new/origin");
  await expect(page.getByText("Service Charge BDT 1000",{exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"3. Means of transport and route"})).toBeVisible();
  await expect(page.getByLabel("Place of declaration")).toHaveCount(0);
  for (const [name,value] of Object.entries(data)) await page.locator(`[name="${name}"]`).fill(value);
  await page.getByRole("button",{name:"Submit request"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+$/);
  const id = page.url().split("/").at(-1)!;
  const {rows:[submitted]} = await db.query("select data,state from requests where id=$1",[id]);
  expect(submitted).toEqual({data,state:"operator"});

  const {id:legacy} = await api(page.request,"save",{kind:"origin",data:{}});
  const earlier = {declarationPlace:"Earlier declaration location",references:"Earlier reference numbers"};
  await db.query("update requests set data=$2 where id=$1",[legacy,earlier]);
  await api(page.request,"save",{id:legacy,kind:"origin",data:{...data}});
  await page.goto(`/portal/request/${legacy}`);
  await expect(page.getByText(earlier.declarationPlace,{exact:true})).toBeVisible();
  await expect(page.getByText(earlier.references,{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Continue draft"}).click();
  await expect(page.getByLabel("Bill of lading date")).toHaveValue("20/11/2026");
  await expect(page.getByLabel("Invoice date")).toHaveValue("18/11/2026");
  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF002");
  for (const _stage of ["operator","reviewer","approver"]) await api(office.request,"decision",{id,action:"advance",amount:1});
  await verifyCertificateCheckout(page,office,id,"origin",testInfo);
  await office.close();
});

test("No Objection Certificate captures document numbers and dates separately",async ({page,browser},testInfo)=>{
  await serviceMember(page);
  const data = {
    exporter:"Synthetic Craft Processor",exporterAddress:"Test Lane, Gazipur",bond:"BOND-TEST-1",bondDate:"2024-01-08",
    beneficiary:"Synthetic Return Beneficiary",contract:"CONTRACT-TEST-2",contractDate:"2026-10-20",invoice:"INV-TEST-3",invoiceDate:"2026-11-02",
    packing:"PACK-TEST-4",packingDate:"2026-11-03",hawb:"HAWB-TEST-5",mawb:"MAWB-TEST-6",mawbDate:"2026-11-09",weight:"124 kg",
    boxes:"15",boxMarks:"01–15",currency:"EUR",invoiceValue:"2880.00",charges:"Processing and freight charged separately",
  };
  const line = {description:"Synthetic craft material",hs:"530310",quantity:"124",unit:"kg",unitValue:"23.23"};
  await page.goto("/portal/new/noc");
  await page.getByLabel("Application format").selectOption(nocBondedApplication);
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page.getByLabel("Quantity",{exact:true})).toHaveAttribute("aria-invalid","true");
  await expect(page.getByLabel("Signed request letter")).toHaveAccessibleDescription("Upload this required document.");
  await expect(page.getByRole("checkbox",{name:/materials are returnable/})).toHaveAccessibleDescription("Confirm this declaration.");
  for (const [name,value] of Object.entries(data)) await page.locator(`[name="${name}"]`).fill(value);
  for (const [name,value] of Object.entries(line)) await page.locator(`[name="lines-${name}"]`).fill(value);
  await page.getByRole("checkbox",{name:/materials are returnable/}).check();
  for (const category of ["request","invoice","packing","airway"]) {
    await page.locator(`[name="file-${category}"]`).setInputFiles({name:`${category}.pdf`,mimeType:"application/pdf",buffer:fakePdf});
  }
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+$/);
  const id = page.url().split("/").at(-1)!;
  const {rows:[submitted]} = await db.query("select data,state from requests where id=$1",[id]);
  expect(submitted).toEqual({data:{...data,nocMode:nocBondedApplication,lines:[line],declaration:true,rounding:"2880.52"},state:certificatePaymentState});
  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF002");
  await verifyPrepaidCertificateCheckout(page,office,id,"noc");
  await api(office.request,"decision",{id,action:"correct",note:"Confirm the packing list number."});
  await page.reload();
  await page.getByRole("link",{name:"Make corrections"}).click();
  await page.locator('[name="packing"]').fill("PACK-REVISED-4");
  await page.getByRole("button",{name:"Resubmit request"}).click();
  await expect(page).toHaveURL(base+`/portal/request/${id}`);
  await expect(page.getByText("Submitted",{exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Payment due"})).toHaveCount(0);
  await api(office.request,"decision",{id,action:"advance",nocPurpose:"Bonded materials for return",prose:"No objection to the returnable materials under the recorded processing contract."});
  await api(office.request,"decision",{id,action:"advance"});
  await approveAndDownloadPrepaidCertificate(page,office,id,"noc",testInfo);
  await office.close();
});

test("NOC drafting reads a signed application and scans after verified online payment",async ({page,browser},testInfo)=>{
  await serviceMember(page);
  await page.goto("/services/noc");
  await expect(page.getByText("The service fee is ৳500.",{exact:false})).toBeVisible();
  await expect(page.getByText("After submitting the form, pay through SSLCommerz",{exact:false})).toBeVisible();
  await page.goto("/portal/new/noc");
  await expect(page.getByText("Service Charge BDT 500",{exact:true})).toBeVisible();
  await expect(page.getByLabel("Bond licence number")).toHaveCount(0);
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page.getByLabel("Signed request letter")).toHaveAccessibleDescription("Upload this required document.");
  const pdf = twoPageAttachment(1_300_000);
  await page.getByLabel("Signed request letter").setInputFiles({name:"application.pdf",mimeType:"application/pdf",buffer:pdf});
  const supportingImages = (["png","jpeg"] as const).map(format=>({
    name:`support.${format}`,mimeType:`image/${format}`,
    buffer:execFileSync("pdftoppm",["-f","1","-l","1","-r","250","-singlefile",`-${format}`,"-"],{input:pdf}),
  }));
  await page.getByLabel("Other supporting documents").setInputFiles(supportingImages);
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+\/edit$/);
  await expect(page.getByRole("button",{name:"application.pdf"})).toBeVisible();
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+$/);
  const id = page.url().split("/").at(-1)!;
  const {rows:assets} = await db.query("select id,category,content from assets where request_id=$1 order by category,name",[id]);
  expect(assets.map(asset=>asset.category)).toEqual(["request","supporting","supporting"]);
  expect(assets[0].content.length).toBeLessThan(pdf.length);
  expect(assets[1].content).toEqual(supportingImages[1].buffer);
  expect(assets[2].content).toEqual(supportingImages[0].buffer);

  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF002");
  const applicationFile = `/api/files/${assets[0].id}`;
  expect((await office.request.get(applicationFile)).status()).toBe(404);
  await api(office.request,"decision",{id,action:"draft-noc"},403);
  await verifyPrepaidCertificateCheckout(page,office,id,"noc");
  const downloaded = await office.request.get(applicationFile);
  expect(downloaded.status()).toBe(200);
  expect(await downloaded.body()).toEqual(assets[0].content);
  await api(office.request,"decision",{id,action:"advance"},400);
  const {rows:[operator]} = await db.query<Account>("select * from accounts where staff_username='STAFF002'");
  const endpoint = process.env.NOC_OLLAMA_URL;
  process.env.NOC_OLLAMA_URL = "http://localhost:11434";
  const draft = {nocPurpose:"Craft exhibition display",prose:"Banglacraft has no objection to the proposed display in synthetic application 419358."};
  const goods = [{description:"Synthetic craft samples",hsCode:"0001.20",quantity:"12 kg",unitValue:"EUR 2.00/kg",totalValue:"EUR 24.00"}];
  const generate = mock.method(globalThis,"fetch",(input:URL, init:RequestInit) => {
    expect(input.href).toBe("http://localhost:11434/api/generate");
    const body = JSON.parse(String(init.body));
    expect(body.images).toBeUndefined();
    const {attachments} = JSON.parse(body.prompt);
    expect(attachments[0].text.match(/Synthetic statement 419358/g)).toHaveLength(2);
    expect(attachments[1].text).toContain("Synthetic statement 419358");
    expect(attachments[2].text).toContain("Synthetic statement 419358");
    return Promise.resolve(Response.json({response:JSON.stringify({...draft,goods})}));
  });
  try {
    await expect(updateRequest(operator,{id,action:"draft-noc"})).resolves.toMatchObject({issuing:false});
    expect(generate.mock.callCount()).toBe(1);
  } finally {
    mock.restoreAll();
    if (endpoint===undefined) delete process.env.NOC_OLLAMA_URL;
    else process.env.NOC_OLLAMA_URL = endpoint;
  }
  await office.goto(`/portal/request/${id}`);
  if (process.env.NOC_OLLAMA_URL) await expect(office.getByRole("button",{name:"Read attachments and draft with Ollama"})).toBeVisible();
  await expect(office.getByLabel("NOC purpose")).toHaveValue(draft.nocPurpose);
  await expect(office.getByLabel("English NOC draft")).toHaveValue(draft.prose);
  await expect(page.getByText(draft.prose,{exact:true})).toHaveCount(0);
  await expect(office.getByRole("textbox",{name:"HS code, row 1"})).toHaveValue("0001.20");
  await office.getByRole("textbox",{name:"Total import value, row 1"}).fill("EUR 24.10");
  await office.getByRole("button",{name:"Add goods row"}).click();
  await office.getByRole("textbox",{name:"Description of goods, row 2"}).fill("Total net weight and value");
  await office.getByRole("textbox",{name:"Quantity / net weight, row 2"}).fill("12 kg");
  await office.getByRole("textbox",{name:"Total import value, row 2"}).fill("EUR 24.10");
  const reviewedText = "Banglacraft has no objection to the exhibition display described in application 419358.";
  await office.getByLabel("English NOC draft").fill(reviewedText);
  await office.getByRole("button",{name:"Send to Reviewer"}).click();
  await expect(office.getByRole("button",{name:"Send to Approver"})).toBeVisible();
  await expect(office.getByRole("textbox",{name:"Total import value, row 2"})).toHaveValue("EUR 24.10");
  await api(office.request,"decision",{id,action:"advance"});
  await office.reload();
  await expect(office.getByRole("table",{name:"Reviewed goods table"})).toContainText("0001.20");
  await approveAndDownloadPrepaidCertificate(page,office,id,"noc",testInfo);
  const {rows:[approved]} = await db.query("select summary from requests where id=$1",[id]);
  expect(approved.summary).toMatchObject({nocPurpose:draft.nocPurpose,prose:reviewedText});
  expect(JSON.parse(approved.summary.nocGoods)).toMatchObject([{...goods[0],totalValue:"EUR 24.10"},{description:"Total net weight and value",quantity:"12 kg",totalValue:"EUR 24.10"}]);
  await office.close();
});

test("letter request updates conditional field errors as the purpose changes",async ({page})=>{
  await serviceMember(page);
  await page.goto("/portal/new/letter");
  const purpose = page.getByLabel("Purpose");
  const event = page.getByLabel("Event and destination");
  const activity = page.getByLabel("Business and export activity");
  await purpose.selectOption("Event");
  await page.getByRole("button",{name:"Submit request"}).click();
  await expect(event).toHaveAttribute("aria-invalid","true");
  await expect(page.getByLabel("Reason in your own words")).toHaveAttribute("aria-invalid","true");
  await purpose.selectOption("Financing");
  await expect(event).not.toHaveAttribute("aria-invalid","true");
  await expect(activity).toHaveAttribute("aria-invalid","true");
  await activity.fill("Synthetic handicraft exports");
  await expect(activity).not.toHaveAttribute("aria-invalid","true");
  await expect(page.getByLabel("Intended use and circular reference")).toHaveAttribute("aria-invalid","true");
});

test("Letter of Certification requires verified payment before Back Office review and approval",async ({page,browser},testInfo)=>{
  await serviceMember(page);
  await page.goto("/services/letter");
  await expect(page.getByText("After submitting the form, pay through SSLCommerz",{exact:false})).toBeVisible();
  await page.goto("/portal/new/letter");
  await expect(page.getByText("Service Charge BDT 1000",{exact:true})).toBeVisible();
  await page.getByLabel("Purpose").selectOption("Event");
  await page.getByLabel("Representative name").fill("Rafiq Example");
  await page.getByLabel("Representative title").fill("Export Director");
  await page.getByLabel("Passport details").fill("Bangladeshi Passport No. ZX0098765");
  await page.getByLabel("Event and destination").fill("Regional Textile Expo, Kuala Lumpur");
  await page.getByLabel("Reason in your own words").fill("Synthetic request to confirm association membership.");
  await page.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+$/);
  const path = new URL(page.url()).pathname;
  const id = path.split("/").at(-1)!;
  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF002");
  await verifyPrepaidCertificateCheckout(page,office,id,"letter");
  await expect(office.getByText("Synthetic request to confirm association membership.",{exact:true})).toBeVisible();
  await api(office.request,"decision",{id,action:"correct",note:"Clarify the intended recipient."});
  await page.reload();
  await page.getByRole("link",{name:"Make corrections"}).click();
  await page.getByLabel("Recipient").fill("Synthetic trade office");
  await page.getByRole("button",{name:"Resubmit request"}).click();
  await expect(page).toHaveURL(base+path);
  await expect(page.getByText("Submitted",{exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Payment due"})).toHaveCount(0);
  await db.query("update companies set profile=profile||jsonb_build_object('address',$2::text) where id=(select company_id from requests where id=$1)",
    [id,"5 Sample Craft Lane, Dhaka"]);
  const {rows:[operator]} = await db.query<Account>("select * from accounts where staff_username='STAFF002'");
  const previousOllama = process.env.OLLAMA_URL;
  process.env.OLLAMA_URL = "http://ollama.test";
  const closing = "Banglacraft would appreciate any assistance extended in connection with this visit.";
  mock.method(globalThis,"fetch",(input:URL, init:RequestInit)=>{
    expect(input.href).toBe("http://ollama.test/api/generate");
    expect(init.body).not.toContain("ZX0098765");
    return Promise.resolve(Response.json({response:closing}));
  });
  try {
    await updateRequest(operator,{id,action:"draft-letter"});
  } finally {
    mock.restoreAll();
    if (previousOllama === undefined) delete process.env.OLLAMA_URL;
    else process.env.OLLAMA_URL = previousOllama;
  }
  await office.reload();
  const draftField = office.getByLabel("English letter draft");
  const draft = await draftField.inputValue();
  expect(draft).toContain("Rafiq Example, Export Director (passport details: Bangladeshi Passport No. ZX0098765)");
  expect(draft).toContain("Regional Textile Expo, Kuala Lumpur");
  expect(draft).toContain("5 Sample Craft Lane, Dhaka");
  expect(draft).toContain(closing);
  await api(office.request,"decision",{id,action:"advance",reference:"TEST-LETTER",prose:draft});
  await api(office.request,"decision",{id,action:"advance"});
  await page.reload();
  await expect(page.getByText(draft,{exact:true})).toHaveCount(0);
  await approveAndDownloadPrepaidCertificate(page,office,id,"letter",testInfo);
  await office.close();
});

async function verifyPrepaidCertificateCheckout(page:Page,office:Page,id:string,kind:"letter" | "origin" | "noc") {
  const title = titles[kind];
  const amount = kind==="noc" ? 500 : 1000;
  const path = `/portal/request/${id}`;
  await page.goto(path);
  await expect(page.getByText("Awaiting Payment",{exact:true})).toBeVisible();
  await expect(page.locator(".payment-panel").getByText(`৳${amount.toLocaleString("en-US")}`,{exact:true})).toBeVisible();
  const download = page.getByRole("link",{name:`Download ${title}`});
  await expect(download).toHaveCount(0);
  await office.goto("/portal/office");
  await expect(office.locator(`a[href="${path}"]`)).toHaveCount(0);
  await office.getByRole("link",{name:"All requests"}).click();
  await expect(office.locator(`a[href="${path}"]`)).toHaveCount(0);
  expect((await office.request.get(path)).status()).toBe(404);
  if (testRealtime && kind === "letter") {
    const staffCookie = (await office.context().cookies()).find(cookie => cookie.name === "bc_session")!;
    expect(await membershipHandshake(id,"account",`${staffCookie.name}=${staffCookie.value}`)).toBe(404);
  }
  await api(office.request,"decision",{id,action:"advance"},403);
  await api(office.request,"cash",{id,action:"record",amount},409);
  await api(page.request,"decision",{id,action:"retry"},403);

  const {rows:[account]} = await db.query<Account>("select * from accounts where username='0001'");
  await db.query("update companies set profile=profile||'{\"phone\":\"01712345678\"}'::jsonb where id=$1",[account.company_id]);
  const config = { PORTAL_TEST:"0",PORTAL_OPEN:"1",SSL_MODE:"live-test",SSL_LIVE_STORE:"synthetic",
    SSL_LIVE_PASSWORD:"synthetic",SSL_TEST_REQUESTS:"",SMTP_URL:"",LETTER_SIGNERS:"secretary",ORIGIN_SIGNERS:"both",NOC_SIGNERS:"both",
    SECRETARY_SIGNATURE:"fixtures/development/letter-secretary-sample.png",
    PRESIDENT_SIGNATURE:"fixtures/development/letter-president-sample.png",OFFICIAL_SEAL:"" };
  const previousConfig = Object.keys(config).map(key => [key,process.env[key]] as const);
  Object.assign(process.env,config);
  let tran = "";
  const checkout = "https://pay.sslcommerz.com/sample";
  mock.method(globalThis,"fetch",(input:URL | string, init?:RequestInit) => {
    const url = new URL(input);
    expect(url.hostname).toBe("securepay.sslcommerz.com");
    if (url.pathname.endsWith("/api.php")) {
      const payload = init?.body as URLSearchParams;
      expect(payload.get("total_amount")).toBe(String(cardTestAmount(amount)));
      expect(payload.get("currency")).toBe("BDT");
      expect(payload.has("multi_card_name")).toBe(false);
      expect(payload.get("product_name")).toContain(title);
      tran = payload.get("tran_id")!;
      return Promise.resolve(Response.json({status:"SUCCESS",GatewayPageURL:checkout,sessionkey:"sample-session"}));
    }
    if (url.pathname.endsWith("merchantTransIDvalidationAPI.php")) {
      return Promise.resolve(Response.json({APIConnect:"DONE",status:"CANCELLED",tran_id:tran,sessionkey:"sample-session"}));
    }
    const validation = url.searchParams.get("val_id");
    return Promise.resolve(Response.json({status:"VALID",tran_id:tran,amount:String(validation === "wrong-amount" ? amount : cardTestAmount(amount)),
      currency:"BDT",risk_level:validation === "flagged-payment" ? "1" : "0",bank_tran_id:"sample-bank-reference"}));
  });
  try {
    await expect(startPayment(account,{id})).rejects.toMatchObject({status:503});
    process.env.OFFICIAL_SEAL = "fixtures/development/letter-seal-sample.png";
    if (kind !== "letter") {
      await expect(startPayment(account,{id})).rejects.toMatchObject({status:503});
      process.env[kind==="origin" ? "ORIGIN_SIGNERS" : "NOC_SIGNERS"] = "president";
    }
    expect(await startPayment(account,{id,amount:10})).toEqual({path:checkout});
    expect(await startPayment(account,{id})).toEqual({path:checkout});
    const form = new FormData();
    form.set("tran_id",tran);
    expect(await gatewayNotification("cancel",form)).toEqual({path,issuingIds:[]});
    expect(await startPayment(account,{id})).toEqual({path:checkout});
    form.set("tran_id",tran);
    process.env.SSL_MODE = "live";
    form.set("val_id","wrong-amount");
    expect(await gatewayNotification("success",form)).toEqual({path,issuingIds:[]});
    expect((await db.query("select state,amount from requests where id=$1",[id])).rows).toEqual([{state:certificatePaymentState,amount}]);
    expect((await db.query("select id from certificates where request_id=$1",[id])).rows).toEqual([]);
    if (kind === "letter") {
      form.set("val_id","flagged-payment");
      expect(await gatewayNotification("ipn",form)).toEqual({path,issuingIds:[]});
      const {rows:[payment]} = await db.query("select id,stage,gateway_test_amount from payments where gateway_id=$1",[tran]);
      expect(payment).toMatchObject({stage:"risk review",gateway_test_amount:cardTestAmount(amount)});
      await page.reload();
      await expect(download).toHaveCount(0);
      await expect(page.getByText("Your payment is being reviewed.",{exact:false})).toBeVisible();
      await office.goto("/portal/office");
      await office.locator(`a[href="${path}"]`).click();
      await expect(office.getByRole("button",{name:"Confirm customer verification"})).toBeVisible();
      await expect(office.getByRole("heading",{name:"Submitted details"})).toHaveCount(0);
      const watch = testRealtime ? await watchMembership(page) : undefined;
      const updated = watch?.();
      expect(await api(office.request,"cash",{id,payment:payment.id,action:"clear-risk",note:"Synthetic customer verified"}))
        .toEqual({path,issuing:false});
      if (updated) {
        await updated;
        await expect(page.getByText("Submitted",{exact:true})).toBeVisible();
      }
    } else {
      form.set("val_id","verified-payment");
      expect(await gatewayNotification("ipn",form)).toEqual({path,issuingIds:[]});
    }
    expect(await gatewayNotification("success",form)).toEqual({path,issuingIds:[]});
    expect((await db.query("select state,amount from requests where id=$1",[id])).rows).toEqual([{state:"operator",amount}]);
    expect((await db.query("select stage,amount,gateway_test_amount from payments where request_id=$1 order by created_at",[id])).rows)
      .toEqual(["cancelled","credited"].map(stage=>({stage,amount,gateway_test_amount:cardTestAmount(amount)})));
  } finally {
    mock.restoreAll();
    for (const [key,value] of previousConfig) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  await page.reload();
  await expect(page.getByText("Submitted",{exact:true})).toBeVisible();
  await expect(download).toHaveCount(0);
  await office.goto("/portal/office");
  await office.locator(`a[href="${path}"]`).click();
  await expect(office.getByRole("button",{name:"Send to Reviewer"})).toBeVisible();
}

async function approveAndDownloadPrepaidCertificate(page:Page,office:Page,id:string,kind:"letter" | "origin" | "noc",testInfo:TestInfo) {
  const title = titles[kind];
  const download = page.getByRole("link",{name:`Download ${title}`});
  await page.reload();
  await expect(download).toHaveCount(0);
  const watch = testRealtime && kind === "letter" ? await watchMembership(page) : undefined;
  const updated = watch?.();
  expect(await api(office.request,"decision",{id,action:"advance",amount:1})).toEqual({path:`/portal/request/${id}`,issuing:true});
  if (updated) await updated;
  await expect.poll(async ()=>(await db.query("select state from requests where id=$1",[id])).rows[0]?.state).toBe("issued");
  if (!updated) await page.reload();
  await expect(download).toBeVisible();
  const downloadPath = (await download.getAttribute("href"))!;
  const pdf = await page.request.get(downloadPath);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0,5).toString()).toBe("%PDF-");
  await testInfo.attach(title,{body:await pdf.body(),contentType:"application/pdf"});
}

async function verifyCertificateCheckout(page:Page,office:Page,id:string,kind:"letter" | "origin" | "noc",testInfo:TestInfo) {
  const title = titles[kind];
  const amount = kind==="noc" ? 500 : 1000;
  const path = `/portal/request/${id}`;
  await page.goto(path);
  await expect(page.getByText("Awaiting Payment",{exact:true})).toBeVisible();
  await expect(page.locator(".payment-panel").getByText(`৳${amount.toLocaleString("en-US")}`,{exact:true})).toBeVisible();
  const download = page.getByRole("link",{name:`Download ${title}`});
  await expect(download).toHaveCount(0);
  await api(office.request,"cash",{id,action:"record",amount},409);
  await api(page.request,"decision",{id,action:"retry"},403);
  await db.query("update requests set state='issuing' where id=$1",[id]);
  try {
    await expect(issue(id)).rejects.toMatchObject({status:409});
  } finally {
    await db.query("update requests set state='payment' where id=$1",[id]);
  }

  const {rows:[account]} = await db.query<Account>("select * from accounts where username='0001'");
  await db.query("update companies set profile=profile||'{\"phone\":\"01712345678\"}'::jsonb where id=$1",[account.company_id]);
  const config = { PORTAL_TEST:"0",PORTAL_OPEN:"1",SSL_MODE:"live-test",SSL_LIVE_STORE:"synthetic",
    SSL_LIVE_PASSWORD:"synthetic",SSL_TEST_REQUESTS:"",SMTP_URL:"",LETTER_SIGNERS:"secretary",ORIGIN_SIGNERS:"both",NOC_SIGNERS:"both",
    SECRETARY_SIGNATURE:"fixtures/development/letter-secretary-sample.png",
    PRESIDENT_SIGNATURE:"fixtures/development/letter-president-sample.png",OFFICIAL_SEAL:"" };
  const previousConfig = Object.keys(config).map(key => [key,process.env[key]] as const);
  Object.assign(process.env,config);
  let tran = "";
  const checkout = "https://pay.sslcommerz.com/sample";
  mock.method(globalThis,"fetch",(input:URL | string, init?:RequestInit) => {
    const url = new URL(input);
    expect(url.hostname).toBe("securepay.sslcommerz.com");
    if (url.pathname.endsWith("/api.php")) {
      const payload = init?.body as URLSearchParams;
      expect(payload.get("total_amount")).toBe(String(cardTestAmount(amount)));
      expect(payload.get("currency")).toBe("BDT");
      expect(payload.has("multi_card_name")).toBe(false);
      expect(payload.get("product_name")).toContain(title);
      tran = payload.get("tran_id")!;
      return Promise.resolve(Response.json({status:"SUCCESS",GatewayPageURL:checkout,sessionkey:"sample-session"}));
    }
    if (url.pathname.endsWith("merchantTransIDvalidationAPI.php")) {
      return Promise.resolve(Response.json({APIConnect:"DONE",status:"CANCELLED",tran_id:tran,sessionkey:"sample-session"}));
    }
    const validation = url.searchParams.get("val_id");
    return Promise.resolve(Response.json({status:"VALID",tran_id:tran,amount:String(validation === "wrong-amount" ? amount : cardTestAmount(amount)),
      currency:"BDT",risk_level:validation === "flagged-payment" ? "1" : "0",bank_tran_id:"sample-bank-reference"}));
  });
  try {
    await expect(startPayment(account,{id})).rejects.toMatchObject({status:503});
    process.env.OFFICIAL_SEAL = "fixtures/development/letter-seal-sample.png";
    if (kind !== "letter") {
      await expect(startPayment(account,{id})).rejects.toMatchObject({status:503});
      process.env[kind==="origin" ? "ORIGIN_SIGNERS" : "NOC_SIGNERS"] = "president";
    }
    expect(await startPayment(account,{id,amount:10})).toEqual({path:checkout});
    expect(await startPayment(account,{id})).toEqual({path:checkout});
    const form = new FormData();
    form.set("tran_id",tran);
    expect(await gatewayNotification("cancel",form)).toEqual({path,issuingIds:[]});
    expect(await startPayment(account,{id})).toEqual({path:checkout});
    form.set("tran_id",tran);
    process.env.SSL_MODE = "live";
    form.set("val_id","wrong-amount");
    expect(await gatewayNotification("success",form)).toEqual({path,issuingIds:[]});
    expect((await db.query("select state,amount from requests where id=$1",[id])).rows).toEqual([{state:"payment",amount}]);
    expect((await db.query("select id from certificates where request_id=$1",[id])).rows).toEqual([]);
    if (kind === "letter") {
      form.set("val_id","flagged-payment");
      expect(await gatewayNotification("ipn",form)).toEqual({path,issuingIds:[]});
      const {rows:[payment]} = await db.query("select id,stage,gateway_test_amount from payments where gateway_id=$1",[tran]);
      expect(payment).toMatchObject({stage:"risk review",gateway_test_amount:cardTestAmount(amount)});
      await page.reload();
      await expect(download).toHaveCount(0);
      await expect(page.getByText("Your payment is being reviewed.",{exact:false})).toBeVisible();
      const {rows:[approver]} = await db.query<Account>("select * from accounts where staff_username='STAFF002'");
      const {issuingIds} = await cashAction(approver,{id,payment:payment.id,action:"clear-risk",note:"Synthetic customer verified"});
      expect(issuingIds).toEqual([id]);
    } else {
      form.set("val_id","verified-payment");
      expect(await gatewayNotification("ipn",form)).toEqual({path,issuingIds:[id]});
    }
    await issue(id);
    expect((await gatewayNotification("success",form)).issuingIds).toEqual([]);
    expect((await db.query("select stage,amount,gateway_test_amount from payments where request_id=$1 order by created_at",[id])).rows)
      .toEqual(["cancelled","credited"].map(stage=>({stage,amount,gateway_test_amount:cardTestAmount(amount)})));
  } finally {
    mock.restoreAll();
    for (const [key,value] of previousConfig) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  await page.reload();
  const downloadPath = (await download.getAttribute("href"))!;
  const pdf = await page.request.get(downloadPath);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0,5).toString()).toBe("%PDF-");
  await testInfo.attach(title,{body:await pdf.body(),contentType:"application/pdf"});
}

test("membership submission compresses large uploads and retains readable pages", async ({page}) => {
  await page.setExtraHTTPHeaders({"x-forwarded-for":"192.0.2.27"});
  const email = `compression-${Date.now()}@example.test`;
  await registerApplicant(page,email);
  await page.getByRole("link",{name:"Become a Member",exact:true}).click();
  await fillMembership(page,"Compression Test Crafts","Synthetic Applicant",email);
  const statement = twoPageAttachment(1100000);
  const pdfForm = twoPageAttachment(1100000,true);
  const scan = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1400;
    const context = canvas.getContext("2d")!;
    const image = context.createImageData(canvas.width,canvas.height);
    let random = 7901;
    for (let i=0;i<image.data.length;i+=4) {
      random = Math.imul(random,1664525)+1013904223|0;
      image.data[i] = image.data[i+1] = image.data[i+2] = random>>>24;
      image.data[i+3] = 255;
    }
    context.putImageData(image,0,0);
    context.fillStyle = "white";
    context.fillRect(0,0,1200,180);
    context.fillStyle = "black";
    context.font = "24px sans-serif";
    context.fillText("Synthetic scan reference 419358",32,48);
    return canvas.toDataURL("image/jpeg",1).split(",")[1];
  }),"base64");
  expect(scan.length).toBeGreaterThan(1024*1024);
  for (const [category,name,mimeType,buffer] of [
    ["photo","Portrait.png","image/png",png],
    ["signature","Signature.png","image/png",png],
    ["nid","Identity.pdf","application/pdf",fakePdf],
    ["trade","Trade licence.jpg","image/jpeg",scan],
    ["tin","Tax certificate.pdf","application/pdf",fakePdf],
    ["bank-certificate","Interactive certificate.pdf","application/pdf",pdfForm],
    ["bank","Scanned statement.pdf","application/pdf",statement],
  ] as const) {
    await page.locator(`input[name="file-${category}"]`).setInputFiles({name,mimeType,buffer});
  }

  async function statementPageHash() {
    // The receipt lists all files in one viewer, so fix the viewport for the pixel comparison.
    const layout = await page.addStyleTag({content:".attachment-viewport {width:640px;height:480px;flex:none}"});
    await page.getByRole("button",{name:"Scanned statement.pdf",exact:true}).click();
    const viewer = page.getByRole("dialog");
    await expect(viewer.getByText("Page 1 of 2")).toBeVisible();
    const canvas = viewer.getByRole("img",{name:"PDF page 1"});
    await expect.poll(() => canvas.evaluate((image:HTMLCanvasElement) =>
      Array.from(image.getContext("2d")!.getImageData(image.width/2,image.height/2,1,1).data))).toEqual([255,0,0,255]);
    const hash = createHash("sha256").update(await canvas.evaluate((image:HTMLCanvasElement) => image.toDataURL())).digest("hex");
    await viewer.getByRole("button",{name:"Close preview"}).click();
    await layout.evaluate(style => style.parentNode?.removeChild(style));
    return hash;
  }
  const original = await statementPageHash();
  let releaseWasm!: () => void;
  const allowWasm = new Promise<void>(resolve => { releaseWasm = resolve; });
  await page.route(/qpdf[^/]*\.wasm(?:\?|$)/,async route => {
    await allowWasm;
    await route.continue();
  });
  await page.getByRole("button",{name:"Continue to payment"}).click();
  try {
    const progress = page.getByRole("button",{name:"Optimizing Interactive certificate.pdf…"});
    await expect(progress).toBeVisible();
    await expect(progress).toBeDisabled();
    await expect(progress.locator("svg.spin")).toBeVisible();
    await expect(page.getByRole("button",{name:"Save draft"})).toBeDisabled();
  } finally {
    releaseWasm();
  }
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+$/,{timeout:30000});
  const id = page.url().split("/").at(-1)!;
  const {rows} = await db.query<{id:string;category:string;content:Buffer}>("select id,category,content from assets where request_id=$1",[id]);
  const stored = new Map(rows.map(asset => [asset.category,asset]));
  expect(stored.get("bank")!.content.length).toBeLessThan(statement.length/2);
  expect(stored.get("bank-certificate")!.content.equals(pdfForm)).toBe(true);
  expect(stored.get("signature")!.content.equals(png)).toBe(true);
  expect(stored.get("trade")!.content.length).toBeLessThan(scan.length*0.95);
  const trade = await page.evaluate(async asset => {
    const response = await fetch(`/api/files/${asset}?inline=1`);
    const jpeg = await createImageBitmap(await response.blob());
    const dimensions = {width:jpeg.width,height:jpeg.height};
    jpeg.close();
    return dimensions;
  },stored.get("trade")!.id);
  expect(trade).toEqual({width:1600,height:1400});
  expect(await statementPageHash()).toBe(original);
});

test("existing guest applications can be resumed, submitted and approved", async ({page,browser}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/portal/application");
  await expect(page).toHaveURL(base+"/membership");
  await api(page.request,"application-save",{data:{}},401);
  await expect(page.getByRole("link",{name:"Resume existing application"})).toHaveCount(0);
  await legacyGuest(page,{category:"Ordinary"});
  await page.goto("/membership");
  await page.getByRole("link",{name:"Resume existing application"}).click();
  await expect(page.getByRole("heading",{name:"Membership application"})).toBeVisible();
  const email = `public-applicant-${Date.now()}@example.test`;
  await fillMembership(page,"Synthetic Craft Workshop","Synthetic Public Applicant",email);
  await expect(page.getByLabel("Membership category")).toHaveCount(0);
  await page.getByRole("radio",{name:"Limited Company"}).check();
  await page.getByRole("checkbox",{name:"Manufacturer"}).check();
  await page.getByRole("checkbox",{name:"Exporter"}).check();
  await page.getByLabel("Production unit 1").fill("Synthetic workshop, Dhaka");
  await page.getByLabel("9. Export Registration Certificate number").fill("ERC-1234");
  await page.getByRole("button",{name:"Add product line"}).click();
  await page.getByRole("group",{name:"Product line 2"}).getByLabel("Product or product group").fill("Jute mats");
  const exportRow = page.getByRole("group",{name:"Export record 1"});
  await exportRow.getByLabel("Year",{exact:true}).fill("2025");
  await exportRow.getByLabel("Product",{exact:true}).fill("Bamboo baskets");
  await exportRow.getByLabel("Country of export").fill("Japan");
  await exportRow.getByLabel("Volume").fill("200 pieces");
  for (const category of ["nid","trade","erc","tin","memorandum","bank-certificate","bank"]) {
    await page.locator(`input[name="file-${category}"]`).setInputFiles({name:`${category}.pdf`,mimeType:"application/pdf",buffer:fakePdf});
  }
  const photoInput = page.getByLabel("Passport-size photograph",{exact:true});
  const portrait = page.getByRole("img",{name:"Representative’s passport-size photograph"});
  await photoInput.setInputFiles({name:"portrait.png",mimeType:"image/png",buffer:png});
  await expect(portrait).toHaveAttribute("src",/^blob:/);
  await expect.poll(()=>portrait.evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBeGreaterThan(0);
  await page.getByLabel("18. Signature of applicant").setInputFiles({name:"signature.png",mimeType:"image/png",buffer:png});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator(".membership-panel").first().screenshot({path:"test-results/membership-mobile.png"});
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page.locator('input[name="file-bank"]')).toHaveJSProperty("value","");
  await expect(page).toHaveURL(/\/portal\/application\/[a-f0-9-]+\/edit$/);
  const id = page.url().split("/").at(-2)!;
  const receipt = `/portal/application/${id}`;
  await page.goto("/portal/application");
  await expect(page).toHaveURL(base+receipt+"/edit");
  await expect(page.getByLabel("1. Name of the firm (block letters)")).toHaveValue("Synthetic Craft Workshop");
  await expect(page.getByLabel("8. Date of establishment")).toHaveValue("15/01/2018");
  await expect(page.getByRole("group",{name:"Product line 2"}).getByLabel("Product or product group")).toHaveValue("Jute mats");
  await expect(exportRow.getByLabel("Country of export")).toHaveValue("Japan");
  await expect(page.getByLabel("Production unit 1")).toHaveValue("Synthetic workshop, Dhaka");
  await expect(portrait).toHaveAttribute("src",/\/api\/files\/.*inline=1/);
  await expect.poll(()=>portrait.evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBeGreaterThan(0);
  await page.setViewportSize({width:1440,height:900});
  await page.locator(".membership-panel").first().screenshot({path:"test-results/membership-desktop.png"});
  const photo = (await portrait.getAttribute("src"))!;
  const photoResponse = await page.request.get(photo);
  expect(photoResponse.headers()["content-disposition"]).toMatch(/^inline;/);
  expect(photoResponse.headers()["cache-control"]).toBe("private, no-store");
  await expect(page.getByRole("button",{name:"nid.pdf"})).toBeVisible();
  const {rows:[identity]} = await db.query("select id from assets where request_id=$1 and category='nid'",[id]);
  const file = `/api/files/${identity.id}?application=1&inline=1`;
  expect((await page.request.get(file)).status()).toBe(200);
  const paymentStep = page.getByRole("heading",{name:"Joining payment"}).locator("..");
  await expect(paymentStep.getByText("৳20,000 due with your application.",{exact:true})).toBeVisible();
  await paymentStep.getByRole("button",{name:"Continue to payment"}).click();
  await expect(page).toHaveURL(base+receipt);
  await expect(page.getByText("Application details saved.",{exact:false})).toBeVisible();
  await expect(page.getByText("৳20,000",{exact:true})).toBeVisible();
  const officePayment = page.getByRole("button",{name:"Arrange office payment",exact:true});
  await expect(officePayment).toBeVisible();
  if (process.env.PORTAL_TEST === "1") {
    await officePayment.click();
    const dialog = page.getByRole("dialog",{name:"Arrange office payment"});
    await expect(dialog).toContainText("info@banglacraft.org");
    const sendMessage = dialog.getByRole("button",{name:"Send message"});
    await sendMessage.click();
    await expect(dialog.getByLabel("Message")).toHaveAttribute("aria-invalid","true");
    const message = "Can I pay the synthetic application fee at the office?";
    await dialog.getByLabel("Message").fill(message);
    await sendMessage.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status").filter({hasText:"Your message was sent to the Secretariat."})).toBeVisible();
    const subject = `Membership payment BC-${id.slice(0,8).toUpperCase()}`;
    const {rows} = await db.query("select recipient,body from dev_mail where subject=$1",[subject]);
    expect(rows).toEqual([{recipient:"info@banglacraft.org",body:expect.stringContaining(message)}]);
    expect(rows[0].body).toContain(email);
  }
  await expect(page.getByRole("heading",{name:"For office use only"})).toHaveCount(0);
  expect((await page.context().cookies()).some(cookie=>cookie.name==="bc_session"||cookie.name==="bc_challenge")).toBe(false);

  const other = await browser.newPage({baseURL:base});
  expect((await other.request.get(file)).status()).toBe(401);
  expect((await other.request.get(photo)).status()).toBe(401);
  expect((await other.request.get(receipt)).status()).toBe(404);
  await api(other.request,"application-submit",{id},401);
  await api(other.request,"application-office-payment",{id,message:"Unrelated test message"},401);
  const separate = await legacyGuest(other,{company:"Separate Synthetic Draft"});
  expect((await other.request.get(file)).status()).toBe(404);
  expect((await other.request.get(photo)).status()).toBe(404);
  expect((await other.request.get(receipt)).status()).toBe(404);
  await api(other.request,"application-submit",{id},403);
  await api(other.request,"application-office-payment",{id,message:"Unrelated test message"},404);
  await db.query("update requests set state='declined' where id=$1",[separate]);
  await api(other.request,"application-save",{data:{}},403);
  await other.close();

  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF002");
  await office.goto(`/portal/request/${id}`);
  await expect(office.getByRole("heading",{name:"Record office cash"})).toBeVisible();
  await expect(office.getByRole("heading",{name:"For office use only"})).toBeVisible();
  await expect(office.getByRole("region",{name:"14. Main product line"}).getByRole("cell",{name:"Jute mats"})).toBeVisible();
  await expect(office.getByRole("region",{name:"16. Export performance in the past three years"}).getByRole("cell",{name:"Japan"})).toBeVisible();
  await expect(office.getByRole("button",{name:"signature.png"})).toBeVisible();
  const officePortrait = office.getByRole("img",{name:"Representative’s passport-size photograph"});
  await expect.poll(()=>officePortrait.evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBeGreaterThan(0);
  const {rows:[stored]} = await db.query(`select a.kind,a.email,a.email_verified,r.state from requests r join accounts a on a.id=r.account_id where r.id=$1`,[id]);
  expect(stored).toEqual({kind:"guest",email,email_verified:false,state:"payment"});
  if (process.env.PORTAL_TEST === "1") {
    await api(office.request,"decision",{id,action:"advance"},403);
    await api(office.request,"cash",{id,action:"record",reference:`PUBLIC-${id}`,amount:20000,date:new Date().toISOString().slice(0,10)});
    const update = testRealtime ? await watchMembership(page) : null;
    if (!update) await page.reload();
    await expect(page.getByText("Your payment is being verified.",{exact:false})).toBeVisible();
    await expect(officePayment).toHaveCount(0);
    await api(page.request,"application-office-payment",{id,message:"Payment is under review"},409);
    const {rows:[payment]} = await db.query("select id from payments where request_id=$1",[id]);
    await api(office.request,"cash",{id,payment:payment.id,action:"review"});
    await api(office.request,"cash",{id,payment:payment.id,action:"confirm"});
    if (testRealtime) {
      expect(await membershipHandshake(id,"guest")).toBe(404);
      const cookie = (await page.context().cookies()).find(value => value.name === "bc_application")!;
      expect(await membershipHandshake(id,"guest",`${cookie.name}=${cookie.value}`,"https://example.test")).toBe(403);
    }
    const delivered = update?.();
    await api(office.request,"decision",{id,action:"advance"});
    if (delivered) await delivered;
    else await page.reload();
    await expectReviewerProgress(page);
    await office.reload();
    await office.getByLabel(/Recommendation of the membership subcommittee/).fill("Recommended by the synthetic committee.");
    await office.getByRole("button",{name:"Send to Approver"}).click();
    await expect(office.getByRole("button",{name:"Approve",exact:true})).toBeVisible();
    await api(office.request,"decision",{id,action:"advance"},400);
    await office.getByRole("button",{name:"Sign out",exact:true}).click();
    await staff(office,"STAFF003");
    await office.goto(`/portal/request/${id}`);
    await office.getByRole("checkbox",{name:"I confirmed the registered email address with the applicant."}).check();
    await office.getByLabel(/Approval of the President/).fill("Approved by the synthetic president.");
    await office.getByRole("button",{name:"Approve",exact:true}).click();
    await expect.poll(async() => (await db.query("select state from requests where id=$1",[id])).rows[0].state,{timeout:15000}).toBe("issued");
    const {rows:[enrolled]} = await db.query(`select m.category,r.data->>'category' as original_category
      from requests r join memberships m on m.company_id=r.company_id where r.id=$1`,[id]);
    expect(enrolled).toEqual({category:"associate",original_category:"Ordinary"});
    await expect.poll(async() => (await db.query("select count(*)::int as total from dev_mail where recipient=$1",[email])).rows[0].total).toBe(1);
    await office.reload();
    const officeFields = office.getByRole("heading",{name:"For office use only"}).locator("..");
    await expect(officeFields.getByText("Recommended by the synthetic committee.")).toBeVisible();
    await expect(officeFields.getByText("Approved by the synthetic president.")).toBeVisible();
    expect((await page.request.get(file)).status()).toBe(401);
  }
  await office.close();
});

test("general enquiry routes to the Secretariat with the member's reply address", async ({page,browser}) => {
  test.skip(process.env.PORTAL_CASH_INCENTIVE === "1", "Requires the full member portal.");
  const signedOut = await page.request.get("/portal/new/enquiry",{maxRedirects:0});
  expect(signedOut.status()).toBe(307);
  expect(signedOut.headers().location).toBe("/portal/sign-in");
  await api(page.request,"save",{kind:"enquiry",data:{}},401);
  await serviceMember(page);
  await page.goto("/portal/home");
  await page.getByRole("link",{name:"General enquiry",exact:true}).click();
  await expect(page.getByText("Fare Diya Complex (3rd Floor), 11/8/E, Free School Street, Panthapath, Dhaka-1205").first()).toBeVisible();
  await expect(page.getByLabel("Name",{exact:true})).toHaveValue("Sample Representative One");
  await expect(page.getByLabel("Reply email")).toHaveValue("loom@example.test");

  const replyTo = "enquiry-reply@example.test";
  const subject = "Training dates";
  const message = "পরবর্তী প্রশিক্ষণ কবে হবে?\nPlease share the next session dates.";
  await page.getByLabel("Reply email").fill(replyTo);
  await page.getByLabel("Subject").fill(subject);
  await page.getByLabel("Message").fill(message);
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page).toHaveURL(/\/portal\/request\/[a-f0-9-]+\/edit$/);
  const id = page.url().split("/").at(-2)!;
  const reference = cashReference(id);
  const mailSubject = `Banglacraft enquiry ${reference} · ${subject}`;
  const enquiryMail = async () => (await db.query("select recipient,reply_to,body from dev_mail where subject=$1",[mailSubject])).rows;
  expect(await enquiryMail()).toEqual([]);
  await page.reload();
  await expect(page.getByLabel("Message")).toHaveValue(message);

  await page.getByRole("button",{name:"Send enquiry"}).click();
  await expect(page).toHaveURL(base+`/portal/request/${id}`);
  await expect(page.getByRole("status")).toHaveText("Your enquiry was sent to the Secretariat.");
  await api(page.request,"submit",{id},403);
  expect(await enquiryMail()).toEqual([{
    recipient:"info@banglacraft.org",reply_to:replyTo,
    body:`Reference: ${reference}\nName: Sample Representative One\nReply email: ${replyTo}\nSubject: ${subject}\n\n${message}`,
  }]);
  const {rows: notified} = await db.query(`select a.staff_username from notifications n join accounts a on a.id=n.account_id
    where n.request_id=$1 order by a.staff_username`,[id]);
  expect(notified.map(row=>row.staff_username)).toEqual(["STAFF001","STAFF002","STAFF003"]);

  const office = await browser.newPage({baseURL:base});
  await staff(office,"STAFF001");
  await office.getByRole("link",{name:new RegExp(reference)}).click();
  await expect(office.getByText(replyTo,{exact:true})).toBeVisible();
  await api(office.request,"decision",{id,action:"advance"});
  for (const username of ["STAFF002","STAFF003"]) {
    await api(office.request,"backoffice-sign-in",{username,password:"TestStaff!12345"});
    await api(office.request,"decision",{id,action:"advance"});
  }
  await office.close();
  await page.reload();
  await expect(page.getByText("Completed",{exact:true})).toBeVisible();
  const {rows:[result]} = await db.query(`select r.amount, exists(select 1 from payments p where p.request_id=r.id) as paid,
    exists(select 1 from certificates c where c.request_id=r.id) as issued from requests r where r.id=$1`,[id]);
  expect(result).toEqual({amount:0,paid:false,issued:false});
});

test("applicants see approval while their membership certificate is pending", async ({page}) => {
  await page.setExtraHTTPHeaders({"x-forwarded-for":"192.0.2.93"});
  const email = `pending-certificate-${Date.now()}@example.test`;
  await registerApplicant(page,email);
  const {rows:[request]} = await db.query<{id:string}>(`insert into requests(kind,state,account_id,year,amount)
    select 'membership','approver',id,$2,20000 from accounts where email=$1 returning id`,[email,fiscalYear()]);
  await db.query("insert into payments(request_id,channel,stage,amount,settled_at) values($1,'cash','credited',20000,now())",[request.id]);
  await page.goto(`/portal/request/${request.id}`);
  await expect(page.getByText("Under Review",{exact:true})).toBeVisible();
  const updates = testRealtime ? await watchMembership(page) : undefined;
  const received = updates?.();
  const {rows:[approver]} = await db.query<Account>(`select id,username,name,email,email_verified,kind,roles,office,company_id,must_change,enabled
    from accounts where staff_username='STAFF003'`);
  const approval = await updateRequest(approver,{id:request.id,action:"advance"});
  expect(approval.issuing).toBe(true);
  if (received) await received;
  else await page.reload();

  await expect(page.getByText("Approved · Certificate pending",{exact:true})).toBeVisible();
  await expect(page.getByRole("status").filter({hasText:"Membership approved."})).toContainText("We’ll email your member ID");
  await expect(page.getByRole("link",{name:"Download Membership Certificate"})).toHaveCount(0);
  await page.goto("/portal/requests");
  await expect(page.getByText("Approved · Certificate pending",{exact:true})).toBeVisible();
  await page.goto("/portal/notifications");
  await expect(page.getByText("Your membership application was approved.",{exact:true})).toBeVisible();
});

test("certificate signatures survive replacement and officer handover", async ({browser,page}) => {
  const admin = page;
  await api(admin.request,"backoffice-sign-in",{username:"superadmin@example.test",password:"TestStaff!12345"});
  await db.query("update accounts set office=null where staff_username in ('STAFF002','STAFF003')");
  await expect((await api(admin.request,"activate-staff-signatures",{},409)).error).toContain("Assign one active Secretary");
  const officeAccount = async (username:string) =>
    (await db.query<Account>("select * from accounts where staff_username=$1",[username])).rows[0];
  const secretary = await officeAccount("STAFF002");
  const president = await officeAccount("STAFF003");
  const signatureFile = async (width:number) => ({
    name:`synthetic-signature-${width}.png`,
    mimeType:"image/png",
    buffer:Buffer.from(await admin.evaluate(width=>{
      const canvas = document.createElement("canvas");
      canvas.width=width;
      canvas.height=37;
      const pen=canvas.getContext("2d")!;
      pen.fillRect(10,5,width-20,4);
      pen.fillRect(width-20,9,4,19);
      return canvas.toDataURL().split(",")[1];
    },width),"base64"),
  });
  const secretaryImage = await signatureFile(119);
  const presidentImage = await signatureFile(131);
  const successorImage = await signatureFile(157);
  for (const [person,office,signature] of [[secretary,"secretary",secretaryImage],[president,"president",presidentImage]] as const) {
    await admin.goto(`/portal/staff/${person.id}`);
    const designation = admin.getByLabel("Designation",{exact:true});
    await expect(designation).toHaveValue("");
    await designation.selectOption(office);
    await admin.getByLabel(/^Signature/).setInputFiles(signature);
    await admin.getByRole("button",{name:"Save staff account"}).click();
    await expect(admin).toHaveURL(base+"/portal/staff");
    await expect(admin.getByRole("row").filter({hasText:person.name})).toContainText("Uploaded");
  }
  admin.once("dialog",dialog=>dialog.accept());
  await admin.getByRole("button",{name:"Activate uploaded signatures"}).click();
  await expect(admin.getByRole("button",{name:"Activate uploaded signatures"})).toHaveCount(0);

  const applicant = await browser.newPage({baseURL:base});
  await applicant.setExtraHTTPHeaders({"x-forwarded-for":"192.0.2.138"});
  const email = `signing-${Date.now()}@example.test`;
  await registerApplicant(applicant,email);
  const {rows:[request]} = await db.query(`insert into requests(kind,state,account_id,year,amount,data)
    select 'membership','approver',id,$2,20000,$3 from accounts where email=$1 returning id`,
    [email,fiscalYear(),{company:"Synthetic Signing Crafts",category:"Ordinary",representative:"Synthetic Signer"}]);
  const id = request.id as string;
  await db.query("insert into payments(request_id,channel,stage,amount,settled_at) values($1,'cash','credited',20000,now())",[id]);
  const secretaryPage = await browser.newPage({baseURL:base});
  const presidentPage = await browser.newPage({baseURL:base});
  await staff(secretaryPage,"STAFF002");
  await staff(presidentPage,"STAFF003");
  expect((await api(presidentPage.request,"decision",{id,action:"advance"},409)).error).toContain("Return this application to review");
  await api(presidentPage.request,"decision",{id,action:"return-to-signing-review"});
  await api(secretaryPage.request,"decision",{id,action:"advance"});
  expect((await api(secretaryPage.request,"decision",{id,action:"advance"},409)).error).toContain("a different person");
  expect((await updateRequest(president,{id,action:"advance"})).issuing).toBe(true);

  await admin.goto(`/portal/staff/${secretary.id}`);
  await admin.getByLabel(/^Signature/).setInputFiles(await signatureFile(145));
  await admin.getByRole("button",{name:"Save staff account"}).click();
  await expect(admin).toHaveURL(base+"/portal/staff");
  await admin.getByRole("link",{name:"Add staff account"}).click();
  await admin.getByLabel("Full name").fill("Synthetic Successor");
  await admin.getByLabel("Work email address").fill("successor@example.test");
  await admin.getByLabel(/^Username/).fill("STAFFNEW");
  await admin.getByLabel("Temporary password").fill("NewStaff!12345");
  await admin.getByRole("checkbox",{name:"Approver",exact:true}).check();
  await admin.getByLabel("Designation",{exact:true}).selectOption("president");
  await admin.getByLabel(/^Signature/).setInputFiles(successorImage);
  await admin.getByRole("checkbox",{name:/Transfer the selected designation/}).check();
  await admin.getByRole("button",{name:"Create staff account"}).click();
  await expect(admin).toHaveURL(base+"/portal/staff");
  await api(presidentPage.request,"decision",{id,action:"retry"},401);

  const {rows: recorded} = await db.query(`select r.office,r.step,s.staff_id,s.content
    from request_signers r join staff_signature_versions s on s.id=r.signature_version
    where r.request_id=$1 order by r.step`,[id]);
  expect(recorded).toEqual([
    {office:"president",step:"approver",staff_id:president.id,content:presidentImage.buffer},
    {office:"secretary",step:"reviewer",staff_id:secretary.id,content:secretaryImage.buffer},
  ]);
  await issue(id);
  const {rows:[membership]} = await db.query("select r.account_id,r.company_id,c.document from requests r join certificates c on c.request_id=r.id where r.id=$1",[id]);
  const pdfImages = (document:Buffer) => execFileSync("pdfimages",["-list","-"],{input:document,encoding:"utf8"});
  expect(pdfImages(membership.document)).toMatch(/\b119\s+37\b/);
  expect(pdfImages(membership.document)).toMatch(/\b131\s+37\b/);
  expect(pdfImages(membership.document)).not.toMatch(/\b(?:145|157)\s+37\b/);

  const {rows:[origin]} = await db.query<PortalRequest>(`insert into requests(kind,state,account_id,company_id,year,amount)
    values('origin','approver',$1,$2,$3,1000) returning *`,[membership.account_id,membership.company_id,fiscalYear()]);
  const successor = await officeAccount("STAFFNEW");
  // Complete the first-login password change before recording a signing decision.
  const successorPage = await browser.newPage({baseURL:base});
  await api(successorPage.request,"backoffice-sign-in",{username:"STAFFNEW",password:"NewStaff!12345"});
  await api(successorPage.request,"password",{current:"NewStaff!12345",password:"UpdatedSuccessor!12345"});
  expect(await api(successorPage.request,"decision",{id:origin.id,action:"advance"})).toMatchObject({issuing:false});
  await transaction(async client=>{
    const {rows:[row]} = await client.query<PortalRequest>("select * from requests where id=$1 for update",[origin.id]);
    expect(row.state).toBe("payment");
    const {rows:[payment]} = await client.query(`insert into payments(request_id,channel,stage,amount,gateway_id,settled_at)
      values($1,'online','credited',$2,$3,now()) returning id`,[row.id,row.amount,"synthetic-"+row.id]);
    expect(await creditRequest(client,payment.id,row)).toBe(true);
  });
  await issue(origin.id);
  const {rows:[exportCertificate]} = await db.query("select document from certificates where request_id=$1",[origin.id]);
  expect(pdfImages(exportCertificate.document)).toMatch(/\b157\s+37\b/);
  expect(pdfImages(exportCertificate.document)).not.toMatch(/\b(?:119|131|145)\s+37\b/);
  expect((await db.query(`select office,staff_id from request_signers r join staff_signature_versions s on s.id=r.signature_version
    where request_id=$1`,[origin.id])).rows).toEqual([{office:"president",staff_id:successor.id}]);

  const renewal = await transaction(async client=>{
    const {rows:[company]} = await client.query("insert into companies(name) values('Synthetic Renewal Crafts') returning id");
    await client.query(`insert into memberships(serial,company_id,category,status,paid_through)
      values('9908',$1,'ordinary','active',$2-1)`,[company.id,fiscalYear()]);
    const {rows:[member]} = await client.query(`insert into accounts(username,name,kind,company_id)
      values('9908','Synthetic Renewal Member','member',$1) returning id`,[company.id]);
    const {rows:[row]} = await client.query<PortalRequest>(`insert into requests(kind,state,account_id,company_id,year,amount)
      values('renewal','payment',$1,$2,$3,5000) returning *`,[member.id,company.id,fiscalYear()]);
    const {rows:[payment]} = await client.query(`insert into payments(request_id,channel,stage,amount,settled_at)
      values($1,'cash','credited',5000,now()) returning id`,[row.id]);
    expect(await creditRequest(client,payment.id,row)).toBe(true);
    return row;
  });
  await issue(renewal.id);
  const {rows:[renewalCertificate]} = await db.query("select document from certificates where request_id=$1",[renewal.id]);
  expect(pdfImages(renewalCertificate.document)).toMatch(/\b145\s+37\b/);
  expect(pdfImages(renewalCertificate.document)).toMatch(/\b157\s+37\b/);
  await Promise.all([applicant.close(),secretaryPage.close(),presidentPage.close(),successorPage.close()]);
});

test("membership dues reconcile verified history, restrict services, and track the July boundary", async ({browser,page})=>{
  test.skip(process.env.PORTAL_TEST!=="1","Uses the isolated portal and synthetic mailbox.");
  const email = "dues-ledger@example.test", serial = "0777";
  const {rows:[company]} = await db.query("insert into companies(name) values('Synthetic Dues Ledger') returning id");
  await db.query("insert into memberships(serial,company_id,status) values($1,$2,'active')",[serial,company.id]);
  await db.query(`insert into accounts(username,name,email,kind,company_id,password,enabled,email_verified,must_change)
    values($1,'Synthetic Dues Ledger',$2,'member',$3,$4,true,true,false)`,[serial,email,company.id,hashPassword(applicantPassword)]);
  const [operator,reviewer,approver] = await Promise.all([0,1,2].map(()=>browser.newPage({baseURL:base})));
  await Promise.all([staff(operator,"STAFF001"),staff(reviewer,"STAFF002"),staff(approver,"STAFF003")]);
  const june = new Date("2027-05-31T18:00:00Z"), july = new Date("2027-06-30T18:00:00Z");
  expect(reminderWindow(new Date(june.getTime()-1))).toBeNull();
  expect(reminderWindow(june)).toMatchObject({date:"2027-06-01",june:true});
  expect(reminderWindow(july)).toMatchObject({date:"2027-07-01",july:true});
  expect(await membershipBalance(company.id,undefined,june)).toMatchObject({total:0,current:true,reconciled:false,upcoming:5000});
  await signInMember(page,serial,applicantPassword,email);
  await expect(page.getByRole("dialog",{name:"Membership dues"})).toBeVisible();
  await page.getByRole("button",{name:"Dismiss"}).click();
  await page.reload();
  await expect(page.getByRole("dialog",{name:"Membership dues"})).toBeHidden();
  await api(page.request,"save",{kind:"letter",data:{}});

  async function propose(kind:string, fields:object = {}) {
    await api(operator.request,"dues-proposal",{serial,kind,reason:"Synthetic documented decision",...fields});
    const {rows:[row]} = await db.query("select id from membership_dues_changes where company_id=$1 order by created_at desc limit 1",[company.id]);
    return row.id as string;
  }
  async function approve(id:string) {
    await api(reviewer.request,"dues-decision",{id,action:"review"});
    await api(reviewer.request,"dues-decision",{id,action:"approve"},403);
    await api(approver.request,"dues-decision",{id,action:"approve"});
  }
  const opening = await propose("opening",{reference:"SYNTHETIC-LEDGER",lines:"2026 1800\n2028 -1000"});
  await api(operator.request,"dues-decision",{id:opening,action:"review"},403);
  await expect.poll(async()=> (await membershipBalance(company.id))?.total).toBe(0);
  await approve(opening);
  await page.goto("/portal/new/letter");
  await expect(page).toHaveURL(base+"/portal/home");
  await api(page.request,"save",{kind:"letter",data:{}},409);
  expect(await membershipBalance(company.id,undefined,june)).toMatchObject({total:1800,current:false,reconciled:true,upcoming:4000});
  const julyNotice = (await previewDuesReminders(july)).find(item=>item.recipient.email===email);
  expect(julyNotice).toMatchObject({upcoming:0,arrears:[{year:2026,amount:1800}]});
  await Promise.all([sendDuesReminders(june),sendDuesReminders(june)]);
  const {rows:[mail]} = await db.query("select count(*)::int as count,min(body) as body from dev_mail where recipient=$1 and subject='Banglacraft membership dues'",[email]);
  expect(mail.count).toBe(1);
  expect(mail.body).toContain("৳4,000");
  expect(mail.body).toContain("৳1,800");

  expect(await membershipBalance(company.id,undefined,july)).toMatchObject({total:5800,lines:[{year:2026,amount:1800},{year:2028,amount:4000}]});
  await transaction(async client=>{
    await materializeAnnualDues(client,company.id,2028);
    await materializeAnnualDues(client,company.id,2028);
  });
  const {rows:[bills]} = await db.query("select count(*)::int as count from membership_dues_ledger where company_id=$1 and kind='annual'",[company.id]);
  expect(bills.count).toBe(1);
  await approve(await propose("receipt",{reference:"SYNTHETIC-DUES-RECEIPT",date:isoDate()}));
  await api(page.request,"save",{kind:"letter",data:{}});
  await approve(await propose("deactivate"));
  expect(await membershipBalance(company.id)).toMatchObject({total:0,current:false,member:{status:"inactive"}});
  await api(page.request,"save",{kind:"letter",data:{}},409);
  await approve(await propose("activate"));
  expect(await membershipBalance(company.id)).toMatchObject({total:0,current:true,member:{status:"active"}});
  await api(page.request,"save",{kind:"letter",data:{}});
  await Promise.all([operator.close(),reviewer.close(),approver.close()]);
});

test("inactive membership settlement requires approval and only credits verified gateway payment once",async ({browser,page})=>{
  test.skip(process.env.SSL_MODE!=="sandbox" || process.env.PORTAL_TEST!=="1","Requires the isolated sandbox-enabled portal.");
  const email = "dues-settlement@example.test", serial = "0778";
  const {rows:[company]} = await db.query(`insert into companies(name,profile) values('Synthetic Settlement','{"phone":"01700000000"}') returning id`);
  await db.query("insert into memberships(serial,company_id,status) values($1,$2,'inactive')",[serial,company.id]);
  await db.query(`insert into accounts(username,name,email,kind,company_id,email_verified)
    values($1,'Synthetic Settlement',$2,'member',$3,true)`,[serial,email,company.id]);
  await db.query("insert into membership_dues_ledger(company_id,year,kind,amount) values($1,$2,'opening',1800)",[company.id,fiscalYear()-1]);
  const [operator,reviewer,approver] = await Promise.all([0,1,2].map(()=>browser.newPage({baseURL:base})));
  await Promise.all([staff(operator,"STAFF001"),staff(reviewer,"STAFF002"),staff(approver,"STAFF003")]);
  await api(operator.request,"dues-proposal",{serial,kind:"settlement",amount:"1000",waive:true,reason:"Synthetic settlement authorization"});
  const {rows:[change]} = await db.query("select id from membership_dues_changes where company_id=$1",[company.id]);
  await api(approver.request,"dues-decision",{id:change.id,action:"approve"},409);
  await api(reviewer.request,"dues-decision",{id:change.id,action:"review"});
  await api(approver.request,"dues-decision",{id:change.id,action:"approve"});
  async function settlementLink() {
    const {rows:[mail]} = await db.query("select body from dev_mail where recipient=$1 and subject='Banglacraft membership dues settlement' order by id desc limit 1",[email]);
    return mail?.body.match(/\/dues-settlement\/([A-Za-z0-9_-]{43})/)?.[0] as string | undefined;
  }
  await expect.poll(settlementLink).toBeDefined();
  let link = (await settlementLink())!;
  await page.goto(link);
  await expect(page.getByRole("button",{name:"Continue to SSLCommerz"})).toBeVisible();
  await db.query("update membership_dues_changes set expires_at=now()-interval '1 second' where id=$1",[change.id]);
  await page.reload();
  await expect(page.getByText("This settlement link is unavailable.",{exact:false})).toBeVisible();
  await api(approver.request,"dues-decision",{id:change.id,action:"resend"});
  await expect.poll(settlementLink).not.toBe(link);
  link = (await settlementLink())!;
  const token = link.split("/").at(-1)!;
  let tran = "";
  mock.method(globalThis,"fetch",(input: URL | string, init?:RequestInit)=>{
    const url = new URL(input);
    expect(url.hostname).toBe("sandbox.sslcommerz.com");
    if (url.pathname.endsWith("/api.php")) {
      const payload = init?.body as URLSearchParams;
      expect(payload.get("total_amount")).toBe("1000");
      tran = payload.get("tran_id")!;
      return Promise.resolve(Response.json({status:"SUCCESS",GatewayPageURL:"https://sandbox.sslcommerz.com/checkout",sessionkey:"synthetic-dues-session"}));
    }
    const amount = url.searchParams.get("val_id")==="valid-dues" ? "1000" : "999";
    return Promise.resolve(Response.json({status:"VALID",tran_id:tran,amount,currency:"BDT",risk_level:"0",bank_tran_id:"synthetic-dues-payment"}));
  });
  try {
    expect(await startSettlementCheckout(token)).toEqual({path:"https://sandbox.sslcommerz.com/checkout"});
    const callback = new FormData();
    callback.set("tran_id",tran);
    callback.set("val_id","wrong-amount");
    expect((await gatewayNotification("ipn",callback)).issuingIds).toEqual([]);
    expect((await membershipBalance(company.id))?.total).toBe(1800);
    callback.set("val_id","valid-dues");
    expect((await gatewayNotification("ipn",callback)).issuingIds).toEqual([]);
    expect((await gatewayNotification("success",callback)).issuingIds).toEqual([]);
  } finally {
    mock.restoreAll();
  }
  expect(await membershipBalance(company.id)).toMatchObject({total:0,current:false,member:{status:"inactive"}});
  const {rows:lines} = await db.query("select kind,amount from membership_dues_ledger where company_id=$1 order by id",[company.id]);
  expect(lines).toEqual([{kind:"opening",amount:1800},{kind:"payment",amount:-1000},{kind:"waiver",amount:-800}]);
  await page.goto(link);
  await expect(page.getByText("The approved payment was verified.")).toBeVisible();
  await Promise.all([operator.close(),reviewer.close(),approver.close()]);
});
