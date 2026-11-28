# Banglacraft Member Portal Session Handoff

## Resume here

Banglacraft is the Bangladesh Handicrafts Manufacturers and Exporters Association. The portal will let existing members request services online and new organizations apply for membership. The client requested a live portal on **December 1, 2026**. Use the decisions below as the baseline for BMAD planning and implementation.

Deployment and decisions were last checked on **November 28, 2026** in the Asia/Dhaka time zone.

The repo currently contains a Next.js deployment scaffold, a health endpoint, synthetic development fixtures, and a Word register exporter. The member portal features, authentication, integrations, and dashboards are the implementation scope. Start with identity, permissions, and the member register, then implement membership onboarding, dues, service requests, and reporting.

## Environment and deployment

- Repo is `techfriendsbd/banglacraft-members` on GitHub. Work in the existing checkout and inspect `git status` before editing.
- Stack is Next.js and TypeScript, Drizzle, PostgreSQL, Docker Compose, and GitHub Actions. Validate forms on the server. Use Playwright for module workflows and run checks before deploying.
- Start local development with `docker compose up --detach --build --wait`. Local app is at `http://127.0.0.1:3000`. The workspace `.env` has local settings.
- Pushes to `main` build and smoke-test a Linux amd64 image in GitHub Actions, publish it to GHCR, and deploy by digest to the VPS. The VPS pulls and runs the image. Compilation runs in CI.
- Production domain is `members.banglacraft.org`. The Ubuntu 24.04 LTS VPS is `84.247.138.17`. Verified key-based SSH access is documented in local, git-ignored `credentials.md`. Deployment files and the private env are under `/opt/banglacraft-members`.
- DNS is served by XeonBD. The authoritative record points to the new VPS, Caddy is enabled, and the domain was verified with a trusted Let's Encrypt certificate, HTTP-to-HTTPS redirect, and healthy app. If a workstation still sees the Arale login, check its DNS against public resolvers. The older address was `194.163.171.246`. Protect the other application's production deployment on that VPS.
- The repo is public. Keep passwords, API keys, SSH private keys, the member register, signed examples, and official signature and seal artwork in private storage.

## Interface

The public landing page links to **View Services**, **Become a Member**, and **Sign In**. Build a Member Dashboard and Back Office. Use Banglacraft branding, handicraft imagery, custom styling, and purposeful animation. Radix Primitives with CSS Modules was proposed. English is the default, with an En/Bn switch and light/dark modes. Forms support Bangla text. Numeric fields and telephone digits accept ASCII `0–9`.

## Identity and access

- Accounts are portal-managed. A company or organization is the member and is represented by a person. Store the company, membership, and representative login separately so changes preserve membership history.
- Member username is the existing four-digit serial, including leading zeros. Issue individual temporary credentials, require a password change on first sign-in, and use email 2FA. Staff use individual accounts with password sign-in for the initial release.
- The authorized register is **all 674 rows, IDs 0001–0674**. The filename ends at 0648 and the user explicitly confirmed the full table. The correct source is `Member List With (ID-0001-0648).docx`. `Banglacraft_Website_Quotation.docx` is the price quotation.
- The register was converted and checked with `scripts/prepare-member-register.py`. The private staging CSV is at `~/Documents/BanglaCraft/production-import/member-register.csv`. It preserves the source fields and flags absent, ambiguous, or shared email addresses. Forty-five rows use `noemail@banglacraft.org` as a contact placeholder. Email OTP and recovery use each account's verified address.
- Development uses the fictional CSVs under `fixtures/development/`. There is one synthetic Operator, one Reviewer holding the Secretary office, and one President. The Secretary and President fixtures each have Operator, Reviewer, and Approver roles to exercise overlapping permissions.
- Roles are **Vendor, Admin, Operator, Reviewer, Approver**. Vendor and Admin have the same permissions. Accounts can have multiple roles. Secretary and President are offices and signing designations independent of role assignment.
- Staff pick work from a shared queue for any role they hold. Track who acted, in which role, when, and what changed. Staff can act at multiple workflow stages subject to account-specific confidentiality rules.
- Authorized staff can update member data. The Secretary approves registered-email or representative changes. Staff-assisted recovery for members who lose inbox access was proposed and needs confirmation.
- Each member profile has an **Authorized Signature** image linked to the company and its signing representative. Members can upload it through **Update Profile**, and authorized back-office staff can upload it on the member's behalf. Store the asset privately and record uploads and replacements in the audit history.

## Membership and dues

### Become a Member

Ordinary and Associate companies can apply online. Collect company, business, and representative details, then accept multiple files and multipage documents under each applicable checklist item:

1. Application form.
2. Representative's national ID or voter ID.
3. Representative's passport-size photo. The paper checklist calls for two copies.
4. Trade licence showing handicrafts, cottage industry, or weaving.
5. TIN certificate.
6. Limited-company document called Article of Memorandum in the checklist.
7. Company bank statements covering one year.

The digital equivalents of the paper application and two printed photo copies still need confirmation. Email verification, draft saving, and a correction link for applicants were proposed.

- Online application fee is Tk 0. Lifetime admission is Tk 15,000 and first-year dues are Tk 5,000. Total joining payment is **Tk 20,000** for either category.
- After the applicant submits the form and uploads, show **Awaiting Payment**. Verified full payment triggers the **New Member Application** notification to all five back-office roles and puts the application into **Operator → Reviewer → Approver**.
- On membership approval, assign the next available four-digit ID, activate the account, email the initial credentials, and issue the downloadable Membership Certificate.
- If a paid application is declined, the back office returns the full payment. Keep the application in **Declined** status and retain its history.

### Renewal, cash, and membership certificate

- Dues are **Tk 5,000 each July 1–June 30 membership year**. Apply the full amount even if the member applies near the end of the year. A June application pays for the period ending June 30. The following fiscal year has its own dues.
- Accept SSLCommerz and staff-recorded office cash for applications and renewals. Cash follows **Operator records → Reviewer checks → Approver confirms**. Track the receipt reference, amount, date, actors, and membership year or application. Final approval credits the payment and triggers the same paid workflow.
- Verified renewal payment automatically issues a new downloadable Membership Certificate for the paid year. Retain earlier issued PDFs. The landscape design includes company details, representative, membership category, BM-ID, issue date, June 30 expiry, both signatures, and the issuing-office seal.
- Every membership certificate has a QR code for public verification of the company name, BM-ID, and validity of that specific certificate.
- Back-office Operators enter historical certificates and receipts through a dedicated UI. Historical entry accepts any record date.

## Member Dashboard and service workflow

Member actions are Letter of Certification, Certificate of Origin, No Objection Certificate, Cash Incentive Certificate, Update Profile, service-status notifications, membership certificate downloads, and General Enquiry. Show a dated request timeline and the agreed labels **Draft, Submitted, Under Review, Needs Corrections, Awaiting Payment, Issued, Declined**.

Certificate requests use **Operator → Reviewer → Approver**. Staff can correct drafts at applicable stages and the audit history records edits and decisions. Approved certificates use the configured signing profiles and seal. Send the member a link to their downloadable document when the service's release conditions are satisfied.

### Letter of Certification

Free for active members current on dues. Require the member's reason in their own words. Capture purpose, recipient if addressed, and structured fields. Event requests include representative name and title, relevant passport details, and event and destination. Financing requests include business and export activity, intended use, and any cited circular details. Prefill company details and verify membership standing. Allow Bangla explanations and issue the letter in English.

The Operator enters the reference number. Local Ollama with a free model drafts the prose, with Qwen as the preferred candidate. The portal supplies verified factual fields and official assets. Both the draft and the staff corrections are tracked. Confirm which stored signatory or signatures the final letter uses.

### Certificate of Origin

Use the one-page A4 English GSP Form A layout. One certificate covers one invoice and one goods entry. The member supplies the Export Promotion Bureau reference number. Keep the nine sections in the form and output:

1. Exporter and EPB registration.
2. Consignee.
3. Transport and route, including applicable bill of lading, vessel, and container fields.
4. Item number or reference to the commercial invoice.
5. Packages and goods description, including relevant PO, S/C, EXP, BIN, and shipping bill fields.
6. Origin criterion and HS code.
7. Weight and quantity.
8. Invoice number and date.
9. Certification and signature and seal.

The Operator can correct submitted data before review and approval. Use the established signature and seal mechanism. Confirm the service fee and exact signatory choice before going live. A locally verified one-page PDF proof is under `output/pdf/` in the owner's checkout.

### No Objection Certificate

One launch type for free-of-cost, returnable raw material imports under bond for processing and return to the beneficiary. Free for active members current on dues. Use a fixed editable template and put verified form values directly into it. The Secretary's signature and seal are sufficient.

Capture applicant and bond licence, beneficiary and processing contract, invoice and packing list, house and master air waybills, net weight and boxes, and repeatable goods lines. Include HS code, quantity, unit value, invoice total, currency, and the declarations for returnable goods, absence of a letter of credit, and no payment for materials. Record processing and transport charges as applicable. Require the signed request letter, commercial invoice, packing list, and air waybill uploads. Keep the invoice value and flag rounding discrepancies for review.

### Cash Incentive Certificate

Use the Bangla template. Collect exporter and buyer and buyer's bank details, contract or LC, invoice and shipment, exported goods, local inputs and suppliers, EXP, realized proceeds and realization date, PRC number and issue date, and **net FOB in field 12**.

1. The member fills in the form, downloads the printable Bangla top sheet, signs both exporter declaration blocks on paper, and uploads the signed scan. Retain the printed revision for comparison during review.
2. Accept multiple files under each document type, including PDFs of 170 pages or more. Categories are signed top sheet, forwarding letter, TT/PO/LC papers, invoice, EXP form, packing list, bill of lading, shipping bill, and PRC.
3. Submission sends a generic incoming-request notification to all back-office users. The Operator reviews all documents and uses verified net FOB and the fee schedule to determine the proposed service charge.
4. The Reviewer or Secretary sees the full form, documents, and fee, then forwards the review.
5. The Approver or President sees only the approval summary, including request reference, verified net FOB, charge, and review outcome. Protect attachments and applicant client identities and addresses on the server across APIs, previews, downloads, reports, and other role permissions. This restriction follows the President's account even with Operator, Reviewer, Admin, or Vendor access.
6. Approval sends the member an email or WhatsApp payment request. Verified full payment releases the approved downloadable certificate bearing the Secretary's and President's stored signatures and applicable seal.

The current **39-band** service-charge schedule took effect on February 15, 2023. Apply one flat BDT charge using the inclusive USD ceiling covering net FOB. The first band is Tk 450 through USD 1,000. The sample net FOB of USD 263.49 costs Tk 450. The last published band is Tk 46,800 through USD 355,000. Preserve and verify the full source table when seeding the first version.

Use effective-dated fee versions. Back-office staff can draft versions, change amounts and band counts, and keep an audit trail of who changed and published them. Store the verified FOB, fee version, matched band, and approved charge with each application. Future versions apply to new charges. The workflow for publishing fee versions, foreign-currency conversion, amounts above the last band, and scope for multiple invoices or shipments still need confirmation. Verify the current local-input declaration wording against Banglacraft's approved template.

### General Enquiry

Show the published office address, Fare Diya Complex (3rd Floor), 11/8/E, Free School Street, Panthapath, Dhaka-1205. Collect name, reply email, subject, and message. Prefill signed-in member details. Send to a configured organization inbox with the sender's email as Reply-To. Operator and Secretary notifications can be configured. Confirm the recipient inbox and whether public visitors can submit.

## Back-office dashboard

Put the role's shared work queue first. Operators see paid membership applications, new requests, corrections, and cash entries to prepare. Reviewers see pending reviews, supporting evidence, charges, and cash entries to verify. Approvers see applications and receipts awaiting decisions, with the restricted Cash Incentive view.

Default summaries to the July–June membership year with calendar-year and custom filters. Show active, inactive, and unverified member counts, paid and unpaid dues, outstanding balances, and requests received, served, open, and awaiting payment by service. Count a certificate as served when it becomes downloadable. Report gross receipts, refunds, and net collections in taka by fee type and payment channel using verified SSLCommerz payments and approved cash entries.

## SSLCommerz integration

SSLCommerz supplied the live Store ID and Store Password for the BANGLACRAFT merchant. The live registration currently lists `banglacraft.org`. The portal will take payment from `members.banglacraft.org`. Confirm with SSLCommerz that the live registration covers the portal subdomain. Configure both credential values through the private VPS environment.

| API | Testbox | Live |
|---|---|---|
| Transaction session, HTTP POST | `https://sandbox.sslcommerz.com/gwprocess/v4/api.php` | `https://securepay.sslcommerz.com/gwprocess/v4/api.php` |
| REST validation | `https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php` | `https://securepay.sslcommerz.com/validator/api/validationserverAPI.php` |

Use separate testbox and live credentials. The public `testbox` credential pair in SSLCommerz's API examples was verified by creating a sandbox session with synthetic customer data and HTTPS return URLs on `members.banglacraft.org`. The API returned `SUCCESS` and a sandbox `GatewayPageURL`. This verifies session creation. Complete a testbox payment with matching IPN and validation results once the portal endpoints are ready. If that test requires a dedicated testbox store or a registered testbox URL change, coordinate it with SSLCommerz. [SSLCommerz API guide](https://developer.sslcommerz.com/doc/v4/)

1. **Create a transaction session.** POST from the server using the selected store credentials, a unique transaction ID, the expected BDT amount, and the success, failure, cancellation, and IPN URLs. Persist the payment attempt and session key and redirect the member to `GatewayPageURL`.
2. **Receive and validate the IPN.** Create an HTTPS POST endpoint and register it under **My Store → IPN Settings** for the relevant environment. Use the notification's `val_id` with the SSLCommerz REST Validation API to verify the transaction ID, amount, currency, and payment status. Accept successful validated transactions once, even if IPNs or callbacks are repeated. Hold transactions with `risk_level = 1` for customer verification before crediting payment or releasing a certificate.
3. **Handle the browser return.** Provide success, failure, and cancellation return pages that show the server's recorded payment status. Credit payments and trigger membership or certificate workflows from verified server-side results.

See [SSLCommerz's IPN and callback overview](https://developer.sslcommerz.com/) for the provider's flow.

## Production inputs still open

- Real staff roster with work emails, role assignments, and office designations. Authoritative member category, status, and paid-through data are still needed for activation and reporting.
- Complete the SSLCommerz testbox payment, IPN, and validation checks. Confirm the live registration covers the portal subdomain before enabling live collections.
- Approved mail service and production sender. Use the already selected development sender through local config. Confirm WhatsApp launch scope.
- Official issuing-office seal forthcoming. The Secretary's and President's signature JPEGs are in the owner's private reference folder. The repo has a development-only synthetic seal.
- Confirm the business-rule gaps noted under each module. Use synthetic records and test payments during development.

## Reference materials

- Public organization references are [Banglacraft](https://banglacraft.org/), [Become a Member](https://banglacraft.org/become-a-member/), [Member Benefits](https://banglacraft.org/members-benefit/), [Cash Incentive Certificate](https://banglacraft.org/incentive-certificate/), and the [SSLCommerz integration guide](https://developer.sslcommerz.com/doc/v4/).
- Private originals and reference photos are kept under `~/Documents/BanglaCraft/`. The filled Cash Incentive sample is the WhatsApp photo dated November 27, 2026 at 10:58:12 PM. The folder also contains `ServiceChargeOfLC.jpg`, `Form.jpeg`, and `Certificate.jpg`. Use the originals privately to verify the complete tariff, layout, and wording.
