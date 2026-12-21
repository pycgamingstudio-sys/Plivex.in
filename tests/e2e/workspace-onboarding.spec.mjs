import { test, expect } from "@playwright/test";
import {minimum, availability, limits} from "../../src/lib/billing/registry.mjs";

const apiOrigin = "https://plivex-fixture.invalid";
const user = {
  id: "aaaaaaaa-1234-4aaa-8aaa-aaaaaaaaaaaa",
  aud: "authenticated",
  role: "authenticated",
  email: "workspace-onboarding@example.invalid",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

const countries = [
  ["IN", "India", "INR", "hi-IN"],
  ["US", "United States", "USD", "es-US"],
  ["GB", "United Kingdom", "GBP", "en-GB"],
  ["AE", "United Arab Emirates", "AED", "ar-AE"],
  ["CA", "Canada", "CAD", "fr-CA"],
  ["AU", "Australia", "AUD", "en-AU"],
  ["SG", "Singapore", "SGD", "ta-SG"],
];

const templates = {
  IN: ["retail", ["expenses", "reports", "inventoryWorkspace"]],
  US: ["wholesale", ["expenses", "crm", "reports", "inventoryWorkspace"]],
  GB: ["services", ["expenses", "crm", "leads", "reports"]],
  AE: ["manufacturing", ["expenses", "reports", "inventoryWorkspace"]],
};
const restrictedRoles = ["employee", "manager", "accountant", "storekeeper"];

for (const [countryCode, countryName, currency, localeCode] of countries) {
  test(`Main Workspace onboarding submits ${countryCode} and displays ${currency}`, async ({ page }) => {
    test.setTimeout(90_000);
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const tokenPart = data => Buffer.from(JSON.stringify(data)).toString("base64url");
    const session = {
      access_token: `${tokenPart({ alg: "HS256", typ: "JWT" })}.${tokenPart({ sub: user.id, exp: expiresAt })}.fixture`,
      refresh_token: "fixture-refresh-token",
      token_type: "bearer",
      expires_at: expiresAt,
      expires_in: 3600,
      user,
    };
    await page.addInitScript((value) => {
      localStorage.setItem("sb-plivex-fixture-auth-token", JSON.stringify(value));
    }, session);

    let submission;
    let rejectConsent = countryCode === 'IN';
    let quotation;
    const tasks = [];
    const attendance=[];
    const hrRuns=[{id:"eeeeeeee-0000-4000-8000-000000000001",period:"2026-01-01",status:"draft"}];
    const marketingCampaigns=[];
    const marketingAudiences=[];
    const marketingTemplates=[];
    const staffTickets = [];
    const contracts = [], revisions = [], signatures = [], pipelines = [], deals = [];
    const portalTickets = [];
    const portalMessages = [];
    let novaWhatsAppState = "unlinked";
    const whatsappDraftId = "dddddddd-1234-4ddd-8ddd-000000000011";
    let whatsappDraft = { id: whatsappDraftId, kind: "document", action: "request_receipt_approval",
      details: { suggested_category: "Receipt", amount: 300, currency: "INR", invoice_number: null } };
    const vendorId = "dddddddd-1234-4ddd-8ddd-000000000008";
    const apiKeyId = "dddddddd-1234-4ddd-8ddd-000000000009";
    const apiKeys = [{ id: apiKeyId, label: "Fixture reader", key_prefix: "plx_abcdef",
      scopes: ["invoices.read"], expires_at: "2099-01-01T00:00:00Z" }];
    const supplierDocument = { id: "dddddddd-1234-4ddd-8ddd-000000000007", file_name: "shared-order.pdf",
      scope_type: "supplier", scope_id: vendorId, size_bytes: 1000, version_number: 1,
      created_at: "2026-01-01", supplier_portal_shared: false };
    const comments = [];
    let watcher = false;
    let gstImport;
    let role = "admin";
    const workspaceId = `WS-${user.id.toUpperCase()}`;
    await page.route(`${apiOrigin}/**`, async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "OPTIONS") {
        return route.fulfill({ status: 204, headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": request.headers()["access-control-request-headers"] || "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
        }});
      }
      const respond = json => route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
      if (path === "/rest/v1/workspace_setup_progress" && request.method()==="POST" && request.postDataJSON()?.state?.consent && rejectConsent) {
        rejectConsent=false;
        return route.fulfill({ status:403, json:{message:"Fixture unavailable"},headers:{"access-control-allow-origin":"*"} });
      }
      if (path === "/rest/v1/rpc/get_access_status") return respond({
        plan: "business", planVersion: 2, countryCode, features: Object.fromEntries(Object.entries(minimum).map(([key,tier]) => [key,tier<=3 && availability(key,countryCode)!=="Coming soon"])),
        limits:Object.fromEntries(Object.entries(limits).map(([key,values]) => [key,values[3]])), usage:{},
        expiresAt: new Date(Date.now()+86400000).toISOString(),
      });
      if (path === "/rest/v1/rpc/workspace_monthly_pay") return respond({
        currency, manage:true, review:false, drafts:[], employee:[], employer:[],
      });
      if (path === "/auth/v1/user") return respond(user);
      if (path === "/rest/v1/profiles") return respond(submission ? {
        id: user.id, role, workspace_id: workspaceId, full_name: submission.businessName,
        trial_expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      } : { id: user.id, role: "admin", workspace_id: null });
      if (path === "/rest/v1/workspace_settings") return respond({
        country_code: countryCode, locale_code: localeCode, currency_code: currency, workspace_type: "business",
        optional_features: submission?.optionalFeatures || [], onboarding_version: 1, migration_status: "ready",
      });
      if (path === "/rest/v1/clients") return respond([{
        id: "cccccccc-1234-4ccc-8ccc-111111111111", name: "CRM Fixture Customer", company: "Fixture Co", email: "",
      }]);
      if (path === "/rest/v1/rpc/main_workspace_supplier_portal_documents") return respond(supplierDocument.supplier_portal_shared ? [{
        id: "dddddddd-1234-4ddd-8ddd-000000000007", workspace_name: "Fixture buyer", file_name: "shared-order.pdf", version_number: 1,
      }] : []);
      if (path === "/rest/v1/rpc/main_workspace_supplier_portal_orders") return respond([{
        id: "supplier-order-fixture", workspace_name: "Fixture buyer", supplier_name: "Fixture supplier",
        supplier_reference: "PO-FIXTURE", order_date: "2026-01-01", status: "received", currency_code: currency, subtotal_minor: "10000", receipts: 1,
      }]);
      if (path === "/rest/v1/rpc/main_workspace_entity_trial_balance") return respond({ ok: true, available: false });
      if (path === "/rest/v1/rpc/main_workspace_read_audit") return respond([{
        id: "audit-fixture", action: "task.created", entity_id: "task-fixture", entity_type: "task", metadata: {}, occurred_at: "2026-01-01T00:00:00Z",
      }]);
      if (path === "/auth/v1/factors") return respond([]);
      if(path==="/rest/v1/rpc/main_workspace_profitability")return respond({eligible:1,examined:2,source_journals:[],rows:[{group_id:"product-fixture",label:"Fixture hardware",currency_code:currency,revenue_minor:10000,cogs_minor:4000,margin_minor:6000}]});
      if(path==="/rest/v1/rpc/main_workspace_budget_report")return respond({currency,accounts:[{id:"budget-fixture",name:"Software",budget:200,actual:125,variance:-75,missing_fx:0,line_count:1,entries:[{entry_id:"fixture",entry_number:"JE-1",entry_date:"2026-12-01",amount:125}]}]});
      if(path==="/rest/v1/rpc/main_workspace_owner_brief")return respond({day:"2026-12-12",cash:null,tasks:2,tickets:{open:1,late:1},payroll:null,stock:null,alerts:[]});
      if(path==="/rest/v1/rpc/main_workspace_nova_budget"){
        const body=request.postDataJSON();
        return respond({daily_tokens:body.save?body.daily_tokens:null,reserved:body.save?500:0});
      }
      if (path === "/functions/v1/workspace-platform" && request.method() === "POST") {
        const body = request.postDataJSON();
        if (body?.action === "marketing.readiness") return respond({ok:true,ready:true,blockers:[]});
        if (body?.action === "finance.fx_asset") return respond({ok:true,base_currency:currency,positions:[],events:[],accounts:[]});
        if (body?.action === "finance.entity_allocation") return respond({ok:true,complete:false,missing_allocations:1,missing_rates:1,
          currency:body.input.presentation,formula:"Multiply by the dated closing rate.",journals:[{id:"fixture-cad-journal",entry_number:"FIXTURE-CAD-89",currency_code:"CAD"}],entities:[],accounts:[]});
        if (body?.action === "nova.whatsapp.status") return respond({
          ok: true, enabled: true, messages: 1, media: 0, message_limit: 60, media_limit: 8, drafts: novaWhatsAppState === "linked" && whatsappDraft ? [whatsappDraft] : [],
          connection: novaWhatsAppState === "unlinked" ? null : { state: novaWhatsAppState, number: "+••••1234", workspace_id: workspaceId,
            expires_at: "2099-01-01T00:00:00Z", id: "dddddddd-1234-4ddd-8ddd-000000000010" },
        });
        if (body?.action === "nova.whatsapp.start" && body.consent === true) {
          novaWhatsAppState = "review";
          return respond({ ok: true, url: "https://wa.me/919999999999?text=Hello%20LINK%20ABCD2345" });
        }
        if (body?.action === "nova.whatsapp.confirm") {
          novaWhatsAppState = "linked";
          return respond({ ok: true });
        }
        if (body?.action === "nova.whatsapp.edit_draft" && body.linkId === whatsappDraftId && whatsappDraft) {
          whatsappDraft = { ...whatsappDraft, details: body.changes };
          return respond({ ok: true });
        }
        if (body?.action === "nova.whatsapp.confirm_draft" && body.linkId === whatsappDraftId && whatsappDraft?.details.invoice_number === "WA-INV-007") {
          whatsappDraft = null;
          return respond({ ok: true, action: "request_receipt_approval" });
        }
        if (body?.action === "api-key.list") return respond({ ok: true, keys: apiKeys });
        if (body?.action === "api-key.rotate" && body.keyId === apiKeyId) {
          apiKeys[0].expires_at = new Date(Date.now() + 86_400_000).toISOString();
          apiKeys.push({ ...apiKeys[0], id: "fixture-replacement", key_prefix: "plx_ghijkl", rotated_from: apiKeyId });
          return respond({ ok: true, secret: "plx_fixture_replacement", previous_expires_at: apiKeys[0].expires_at });
        }
      }
      if(path==="/functions/v1/workspace-supplier-portal" && request.postDataJSON()?.action === "invite.list"){
        return respond({ok:true,suppliers:[{id:vendorId,supplier_name:"Fixture supplier",contact_email:"vendor@example.invalid",status:"approved"}]});
      }
      if(path==="/functions/v1/workspace-stage3"){
        const body=request.postDataJSON();
        if(body.action==="supplier.document.download" && body.documentId==="dddddddd-1234-4ddd-8ddd-000000000007"){
          return respond({ok:true,signedUrl:"https://plivex-fixture.invalid/storage/test-share"});
        }
        if(body.action==="vault.list") return respond({ok:true,documents:[supplierDocument]});
        if(body.action==="vault.cleanup.list") return respond({ok:true,pending:[]});
        if(body.action==="vault.supplier-share" && body.documentId===supplierDocument.id){
          supplierDocument.supplier_portal_shared = body.shared;
          return respond({ok:true,shared:body.shared});
        }
        if(body.action==="automation.list")return respond({ok:true,rules:[],tasks:[],runs:[],failedEvents:[],notifications:[]});
        if(body.action==="automation.preview")return respond({ok:true,triggerType:"event",taskPreview:{title:body.actionConfig.title}});
      }
      if(path==="/rest/v1/rpc/main_workspace_import")return respond({ok:true,count:1});
      if(path==="/rest/v1/rpc/main_workspace_hr_can_manage") return respond(true);
      if(path==="/rest/v1/workspace_hr_employees") return respond([{
        id:"eeeeeeee-0000-4000-8000-000000000021",user_id:user.id,name:"Fixture Employee",state_code:"KA",
        employee_code:"FIX-001",employment_type:"employee",employment_status:"active",hire_date:"2026-01-01",
        termination_date:null,job_title:"Operations",work_email:user.email,work_phone:null,department_id:null,
        manager_employee_id:null,created_at:"2026-01-01T00:00:00Z",
      }]);
      if(path==="/rest/v1/workspace_hr_payroll_runs" && countryCode==="IN")return respond(hrRuns);
      if(path==="/rest/v1/workspace_hr_attendance") return respond(attendance);
      if(path==="/rest/v1/rpc/main_workspace_hr_command"){
        const {cmd,k}=request.postDataJSON();
        if(cmd==="calculate")hrRuns[0].status="review";
        if(cmd==="request")hrRuns[0].status="awaiting_approval";
        if(cmd==="check_in") attendance.push({id:k,checked_in:new Date().toISOString()});
        if(cmd==="check_out") attendance[0].checked_out=new Date().toISOString();
        return respond({ok:true,id:k});
      }
      if (path === "/rest/v1/workspace_marketing_campaigns") return respond(marketingCampaigns);
      if (path === "/rest/v1/workspace_marketing_audiences") return respond(marketingAudiences);
      if (path === "/rest/v1/workspace_marketing_templates") return respond(marketingTemplates);
      if (path === "/rest/v1/rpc/main_workspace_campaign_command") {
        const {cmd,k,v}=request.postDataJSON();
        if(cmd==="audience")marketingAudiences.push({id:k,name:v.name,company_filter:v.company||""});
        if(cmd==="template")marketingTemplates.push({id:k,name:v.name,channel:v.channel||"email"});
        if(cmd==="draft")marketingCampaigns.push({id:k,name:v.name,status:"draft",audience_id:v.audience,template_id:v.template});
        if(cmd==="preview")return respond({ok:true,count:1,subject:"Launch",body:"New collection"});
        if(cmd==="request")marketingCampaigns[0].status="awaiting_approval";
        return respond({ok:true,id:k});
      }
      if (path === "/rest/v1/workspace_sales_pipelines") return respond(pipelines);
      if (path === "/rest/v1/leads" && countryCode==="SG") return respond([{id:"eeeeeeee-1111-4111-8111-111111111111",name:"Sample lead"}]);
      if (path === "/rest/v1/rpc/main_workspace_configure_pipeline") {
        const v=request.postDataJSON();pipelines.push({id:v.p_id,name:v.p_name,stages:v.p_stages,scoring:v.p_scoring,assignment_pool:[]});return respond(v.p_id);
      }
      if (path === "/rest/v1/rpc/main_workspace_save_deal") {
        const v=request.postDataJSON();deals.push({name:"Sample lead",lead_id:v.p_lead,kind:"open",stage:v.p_stage,score:50,probability:50,value:200,currency_code:currency});return respond(v.p_lead);
      }
      if (path === "/rest/v1/rpc/main_workspace_pipeline_report") return respond({deals,currencies:deals.length?[{currency_code:currency,weighted:100,deals:1}]:[],owners:[],losses:[]});
      if (path === "/rest/v1/workspace_contracts") return respond(contracts);
      if (path === "/rest/v1/workspace_contract_versions") return respond(revisions);
      if (path === "/rest/v1/workspace_contract_signature_requests") return respond(signatures);
      if (path === "/rest/v1/rpc/main_workspace_contract_draft") {
        const {p_workspace,p_action,p_id,p_values}=request.postDataJSON();
        if (p_workspace!==workspaceId || p_action!=="create") return respond({ok:false});
        contracts.push({id:p_id,title:p_values.title});
        revisions.push({id:p_id,revision:1,body:p_values.body,document_hash:"a".repeat(64)});
        return respond({ok:true,id:p_id});
      }
      if (path === "/rest/v1/rpc/main_workspace_request_contract_signature") {
        const {p_id,p_version,p_email,p_name}=request.postDataJSON();
        if (!revisions.some(v=>v.id===p_version)) return respond({ok:false});
        signatures.push({id:p_id,status:"awaiting_approval",signer_name:p_name,signer_email:p_email,expires_at:"2027-02-01"});
        return respond({ok:true,id:p_id});
      }
      if (path === "/rest/v1/workspace_support_tickets") return respond(staffTickets);
      if (path === "/rest/v1/rpc/main_workspace_support_command") {
        const { p_action, p_values, p_workspace_id } = request.postDataJSON();
        if (p_workspace_id !== workspaceId) return respond({ ok: false, reason: "Workspace mismatch" });
        const id = "dddddddd-1234-4ddd-8ddd-000000000001";
        if (p_action === "create_ticket") staffTickets.push({ ...p_values, id, status: "open", channel: "manual", sla_due_at: "2026-01-01T10:00:00Z" });
        else if (p_action === "set_status") staffTickets.find(ticket => ticket.id === p_values.ticket_id).status = p_values.status;
        return respond({ ok: true, id });
      }
      if (path === "/rest/v1/rpc/global_customer_portal_list_all") return respond({ ok: true, workspaces: [{
        workspace_id: "dddddddd-1234-4ddd-8ddd-000000000002", client_id: "dddddddd-1234-4ddd-8ddd-000000000003",
        workspace_name: "Fixture Support", documents: {},
      }] });
      if (path === "/rest/v1/rpc/main_workspace_support_portal") {
        const { p_action, p_values, p_client } = request.postDataJSON();
        if (p_client !== "dddddddd-1234-4ddd-8ddd-000000000003") return respond({ ok: false, reason: "Client mismatch" });
        const id = "dddddddd-1234-4ddd-8ddd-000000000004";
        if (p_action === "create") {
          portalTickets.push({ id, subject: p_values.subject, status: "open" });
          portalMessages.push({ id: "opening-message", body: p_values.body, sender_type: "customer" });
        }
        if (p_action === "reply") portalMessages.push({ id: "reply-message", body: p_values.body, sender_type: "customer" });
        return respond({ ok: true, id, tickets: portalTickets, messages: portalMessages });
      }
      if (path === "/rest/v1/workspace_tasks") return respond(tasks);
      if (path === "/rest/v1/workspace_projects") return respond([]);
      if (path === "/rest/v1/workspace_task_comments") return respond(comments);
      if (path === "/rest/v1/workspace_task_watchers") return respond(watcher ? { task_id: tasks[0]?.id } : null);
      if (path === "/rest/v1/rpc/main_workspace_task_command") {
        const { p_action, p_values, p_workspace_id } = request.postDataJSON();
        if (p_workspace_id !== workspaceId) return respond({ ok: false, reason: "Workspace mismatch" });
        if (p_action === "create_task") tasks.push({ ...p_values, id: "dddddddd-1234-4ddd-8ddd-dddddddddddd", status: "todo" });
        if (p_action === "set_status") tasks.find(task => task.id === p_values.task_id).status = p_values.status;
        if (p_action === "comment") comments.push({ id: "cccccccc-1234-4ccc-8ccc-cccccccccccc", body: p_values.body });
        if (p_action === "watch") watcher = true;
        return respond({ ok: true, id: tasks[0]?.id });
      }
      if (path === "/functions/v1/workspace-quotation-tax") {
        const payload = request.postDataJSON();
        const subtotal = payload.items.reduce((sum, item) => sum + item.unit_price_minor * item.quantity, 0);
        const tax = subtotal / 5;
        return respond({
          ok: true, status: "verified", subtotal_minor: subtotal, discount_minor: 0, shipping_minor: 0,
          tax_minor: tax, tax_rate_bps: 2000, total_minor: subtotal + tax,
          tax_snapshot: { countryCode, version: "fixture-1", status: "verified" },
        });
      }
      if (path === "/functions/v1/workspace-records") {
        const payload = request.postDataJSON();
        if (payload.action === "create" && payload.table === "quotations") {
          quotation = { ...payload.values, currency_code: currency, id: "bbbbbbbb-1234-4bbb-8bbb-bbbbbbbbbbbb" };
          return respond({ record: quotation });
        }
        if (payload.action === "list" && payload.table === "quotations") return respond({ records: quotation ? [quotation] : [] });
      }
      if (path === "/rest/v1/rpc/main_workspace_list_automation_lead_proposals") {
        return respond({ ok: true, proposals: [{ task_id: "fixture-approval", lead_name: "Test lead", status: "pending", requested_by: "another-user" }] });
      }
      if (path === "/functions/v1/workspace-india-compliance") {
        const body = request.postDataJSON();
        if (body?.action === "tds_threshold") return respond({ok:true,rules:[],reviews:[]});
        if (body?.action === "gstr1_portal_sources") return respond({ok:true,gstin:"27ABCDE1234F1Z5",documents:[{
          id:"gst-fixture",number:"GST-FIXTURE",date:"2026-04-15",currency:"INR",sellerGstin:"27ABCDE1234F1Z5",buyerGstin:"29AAAAA0000A1Z5",
          pos:"29",journalId:"posted-gst-fixture",totalMinor:23600,journalTaxMinor:3600,journalTotalMinor:23600,
          lines:[{hsn:"610910",uqc:"PCS",description:"Sample",quantity:1,rate:18,taxableMinor:20000,igstMinor:3600,cgstMinor:0,sgstMinor:0,cessMinor:0}],
        }]});
        return respond({ok:true,tds_entries:[],einvoices:[],eway_bills:[],providers:[]});
      }
      if (path === "/rest/v1/rpc/main_workspace_list_gst_compliance") {
        return respond({ gstr1_drafts: [], gstr2b_imports: [], gstr2b_lines: [], gstr3b_worksheets: [], calendar: [] });
      }
      if (path === "/rest/v1/rpc/main_workspace_import_gstr2b") {
        gstImport = request.postDataJSON();
        return respond({ ok: true });
      }
      if (path === "/functions/v1/ensure-owner-role") {
        submission = request.postDataJSON();
        return respond({ ok: true, workspaceId, role: "admin" });
      }
      return respond([]);
    });

    if (countryCode==="IN") {
      await page.setViewportSize({width:360,height:800});
      await page.emulateMedia({reducedMotion:"reduce"});
    }
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Choose your country." })).toBeVisible();
    await page.getByRole("button", { name: "Skip · Continue in English", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(`^${countryName} ${currency}`) }).click();
    const setupProgress = page.getByRole("progressbar", {name:"Setup progress"});
    await expect(setupProgress).toHaveAttribute("aria-valuenow","1");
    const next = page.getByRole("button", { name: "Continue", exact: true });
    await next.click();
    await page.getByRole("textbox", { name: /Business or professional name/ }).fill(`Fixture ${countryCode}`);
    await next.click();
    await expect(page.getByText(currency, { exact: true })).toBeVisible();
    const regionalFormat = page.getByLabel("Regional number and date format");
    if (await regionalFormat.count()) await regionalFormat.selectOption(localeCode);
    await expect(page.getByText(`Regional format: ${localeCode}`, { exact: true })).toBeVisible();
    await next.click();
    await page.getByRole("button", { name: /^Business For shops/ }).click();
    const template = templates[countryCode];
    if (template) await page.getByLabel("Industry template").selectOption(template[0]);
    await next.click();
    await expect(page.getByRole("heading", { name: "Your workspace is ready to be created." })).toBeVisible();
    if(countryCode==="IN"){
      expect(await page.evaluate(()=>window.matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
      expect(await page.locator(".plivex-onboarding").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await page.setViewportSize({width:1365,height:900});
    }
    await expect(setupProgress).toHaveAttribute("aria-valuenow","5");
    await expect(page.getByRole("link",{name:"Privacy Policy",exact:true})).toHaveAttribute("href","/privacy-policy");
    await expect(page.getByRole("link",{name:"Terms",exact:true})).toHaveAttribute("href","/terms-of-service");
    const provisioned = page.waitForResponse(response => response.url().endsWith("/functions/v1/ensure-owner-role") && response.request().method() === "POST");
    const hydrated = page.waitForResponse(response => new URL(response.url()).pathname === "/rest/v1/workspace_settings");
    await expect(page.getByRole("button", { name: "Create my workspace" })).toBeDisabled();
    await page.getByRole("checkbox", { name: /I agree to the Terms/ }).check();
    await expect(page.getByRole("checkbox", { name: /Email me offers/ })).not.toBeChecked();
    if(countryCode==="IN"){
      await page.getByRole("button", { name: "Create my workspace" }).click();
      await expect(page.getByRole("alert").filter({hasText:"Progress not synced"})).toBeVisible();
      expect(submission).toBeUndefined();
    }
    await page.getByRole("button", { name: "Create my workspace" }).click();
    expect((await provisioned).ok()).toBe(true);
    expect(submission).toMatchObject({
      countryCode, localeCode, businessName: `Fixture ${countryCode}`, businessType: "business", phone: null,
    });
    if (template) expect(submission.optionalFeatures).toEqual(template[1]);
    else expect(submission.optionalFeatures).toContain("inventoryWorkspace");
    expect((await hydrated).ok()).toBe(true);
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();

    if (countryCode === "IN") {
      await page.goto("/nova");
      await page.evaluate(() => { window.open = () => null; });
      await page.getByRole("button", { name: "Nova on WhatsApp" }).click();
      const settings = page.getByRole("dialog", { name: "Nova on WhatsApp" });
      await expect(settings.getByRole("button", { name: "Connect WhatsApp" })).toBeDisabled();
      await settings.getByRole("checkbox").check();
      await settings.getByRole("button", { name: "Connect WhatsApp" }).click();
      await expect(settings.getByText("Connect +••••1234?")).toBeVisible();
      await settings.getByRole("button", { name: "Confirm number" }).click();
      await expect(settings.getByText(/Connected to/)).toBeVisible();
      await page.setViewportSize({ width: 393, height: 852 });
      await expect(settings.getByRole("button", { name: "Request receipt approval" })).toBeDisabled();
      await settings.getByRole("button", { name: "Correct draft" }).click();
      await settings.getByLabel("invoice number", { exact: false }).fill("WA-INV-007");
      await settings.getByRole("button", { name: "Save corrections" }).click();
      await settings.getByRole("button", { name: "Request receipt approval" }).click();
      await expect(settings.getByText("Receipt approval requested. No payment has been recorded.")).toBeVisible();
      await page.goto("/workspace/payroll");
      await page.getByRole("button",{name:"Calculate",exact:true}).click();
      await page.getByRole("button",{name:"Request payroll approval",exact:true}).click();
      await expect(page.getByRole("button",{name:"Finalize approved run"})).toBeVisible();
      await page.goto("/workspace/dashboard");
      await expect(page.getByRole("link", { name: "View my tasks" })).toHaveCount(0);
      await page.getByRole("navigation", { name: "Main workspace navigation" }).getByRole("link", { name: "Apps" }).click();
      await page.getByRole("searchbox", { name: "Search apps" }).fill("Projects");
      await page.getByRole("link", { name: "Tasks & projects", exact: true }).click();
      await page.getByRole("link", { name: "View my tasks" }).click();
      await expect(page).toHaveURL(/workspace\/tasks\?mine=1/);
      await expect(page.getByRole("heading", { name: "Projects and tasks" })).toBeVisible();
      const homeMenu = page.getByRole("navigation", { name: "Main workspace navigation" });
      await expect(homeMenu.getByRole("link", { name: "Apps", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(homeMenu.getByRole("link")).toHaveText(["Home", "Sales", "Customers", "Money", "Approvals", "Apps"]);
      await page.getByLabel("Task title").fill("Call Mira about the invoice");
      await page.getByLabel("Due date", { exact: true }).fill("2026-01-15");
      await page.getByRole("button", { name: "Create task", exact: true }).click();
      await expect(page.getByText("Overdue", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "List", exact: true }).click();
      await page.getByLabel("Status for Call Mira about the invoice").selectOption("doing");
      await expect.poll(() => tasks[0]?.status).toBe("doing");
      await page.getByRole("button", { name: "Call Mira about the invoice" }).click();
      await page.getByLabel("Comment", { exact: true }).fill("Left a message");
      await page.getByRole("button", { name: "Post comment" }).click();
      await expect(page.getByText("Left a message")).toBeVisible();
      await page.getByRole("button", { name: "Watch task" }).click();
      await expect(page.getByRole("button", { name: "Stop watching" })).toBeVisible();
      await expect(page.getByLabel("Status for Call Mira about the invoice")).toHaveValue("doing");
      await page.getByRole("button", { name: "Search workspace" }).click();
      await page.getByRole("searchbox", { name: "Search by name or title" }).fill("Call Mira");
      await page.getByRole("button", { name: "Call Mira about the invoice · Task" }).click();
      await expect(page).toHaveURL(/task=dddddddd/);
      await expect(page.getByText("Left a message")).toBeVisible();
      await page.goto("/workspace/support");
      await page.getByLabel("Subject", { exact: true }).fill("Staff fixture ticket");
      await page.getByLabel("Description / Initial message").fill("Please check the invoice status.");
      await page.getByRole("button", { name: "Create ticket", exact: true }).click();
      await expect(page.getByText("Past SLA", { exact: true })).toBeVisible();
      await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("resolved");
      await expect.poll(() => staffTickets[0]?.status).toBe("resolved");
      await expect(page.getByText("Past SLA", { exact: true })).toHaveCount(0);
      await page.setViewportSize({ width: 1365, height: 900 });
    }
    if(countryCode==="US"){
      await page.goto("/platform/integrations");
      await page.getByRole("link", { name: /Developer Docs/ }).click();
      await expect(page).toHaveURL("/developers");
      await expect(page.getByRole("heading", { name: "Rotate an API key" })).toBeVisible();
      await page.getByRole("link", { name: "← Connected apps" }).click();
      await page.getByRole("link", { name: /Provider setup/ }).click();
      await expect(page.getByRole("heading", { name: "IndiaMART" })).toBeVisible();
      await expect(page.getByText(/PENDING CREDENTIALS/)).toHaveCount(6);
      await page.goto("/platform/integrations/public-api");
      await expect(page.getByText(/Fixture reader · plx_abcdef/)).toBeVisible();
      await page.getByRole("button", { name: "Rotate", exact: true }).click();
      await page.getByRole("button", { name: "Create replacement", exact: true }).click();
      await expect(page.getByText("plx_fixture_replacement", { exact: true })).toBeVisible();
      await expect(page.getByText(/Fixture reader · plx_ghijkl/)).toBeVisible();
      await page.goto("/platform/integrations/automation-rules");
      await page.getByPlaceholder("Rule name").fill("Review signed contract");
      await page.locator("select").filter({has:page.getByRole("option",{name:"Contract signed",exact:true})}).selectOption("business.contract_signed");
      await page.getByRole("button",{name:"Dry-run preview"}).click();
      await expect(page.getByText(/Dry-run only/)).toBeVisible();
    }
    if(countryCode==="AE"){
      await page.goto("/dashboard");
      await expect(page.getByRole("heading",{name:/Today’s briefing/})).toBeVisible();
      await page.getByRole("link",{name:"2 tasks past their due date"}).click();
      await expect(page).toHaveURL(/workspace\/tasks/);
    }
    if(countryCode==="CA"){
      await page.goto("/workspace/financial-intelligence");
      await page.getByText(/Software · Budget/).click();
      await expect(page.getByText(/JE-1/)).toBeVisible();
      await expect(page.getByText(/Fixture hardware · Revenue/)).toBeVisible();
      await page.getByRole("link", { name: "Entity consolidation" }).click();
      await page.getByLabel("From", { exact: true }).fill("2026-01-01");
      await page.getByLabel("Through", { exact: true }).fill("2026-01-31");
      await page.getByRole("button", { name: "Run report" }).click();
      await expect(page.getByText("This workspace has no linked entity ledger.")).toBeVisible();
      await page.getByLabel("Presentation currency").selectOption("USD");
      await page.getByRole("button", {name:"Run translation report"}).click();
      await expect(page.getByText(/Totals withheld.*missing a rate/)).toBeVisible();
      await page.getByText("Rates, source journals and allocations").click();
      await expect(page.getByText(/FIXTURE-CAD-89.*CAD → USD.*Rate missing/)).toBeVisible();
      await page.goto("/platform/security/account-security");
      await expect(page.getByText("task · created")).toBeVisible();
      await page.getByText("task · created").click();
      await expect(page.getByText("task · task-fixture")).toBeVisible();
    }
    if(countryCode==="CA"){
      await page.goto("/platform/security/enterprise-controls");
      await expect(page.getByText("0 estimated tokens reserved today.")).toBeVisible();
      await page.getByLabel("Daily estimated tokens").fill("30000");
      await page.getByRole("button",{name:"Save Nova budget"}).click();
      await expect(page.getByText("500 estimated tokens reserved today.")).toBeVisible();
    }
    if(countryCode==="AE"){
      await page.goto("/workspace/import");
      await expect(page.getByLabel("CSV or Excel file")).toBeEnabled();
      await page.locator('input[type="file"]').setInputFiles({name:"zoho.csv",mimeType:"text/csv",buffer:Buffer.from("Contact Name,Email Address\nAmina,amina@example.test")});
      await page.getByRole("button",{name:"Run dry run"}).click();
      await expect(page.getByText(/passed the dry run/)).toBeVisible();
      await page.getByRole("button",{name:"Import new records"}).click();
      await expect(page.getByText(/rows imported/)).toBeVisible();
    }
    // Exercise attendance on narrow screens in every workspace, without touching live staff data.
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/workspace/hr");
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(page.getByText(/Currently checked in/)).toBeVisible();
    await page.getByRole("button", { name: "Check out", exact: true }).click();
    await expect.poll(() => Boolean(attendance[0]?.checked_out)).toBe(true);
    await page.getByRole("link", { name: "Open Payroll", exact: true }).click();
    await expect(page).toHaveURL(/workspace\/payroll$/);
    if (countryCode === "AE") {
      await expect(page.getByRole("heading", { name: "UAE payroll operations" })).toBeVisible();
    } else if (countryCode === "IN") {
      await expect(page.getByRole("button", { name: "Finalize approved run" })).toBeVisible();
    } else {
      await expect(page.getByRole("heading",{ name:"Payroll · "+countryCode+" · "+currency+" · Beta" })).toBeVisible();
      await expect(page.getByText("New monthly run")).toBeVisible();
      await expect(page.getByRole("button", { name: "Calculate", exact: true })).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(362);
    await page.setViewportSize({ width: 1365, height: 900 });
    if (countryCode === "US") {
      await page.goto("/workspace/campaigns");
      await page.getByLabel("New audience name").fill("Retail launch audience");
      await page.getByRole("button",{name:"Save audience"}).click();
      await expect(page.getByText("Saved audiences (1)")).toBeVisible();
      await page.getByText("Create message template", { exact: true }).click();
      await page.getByLabel("Template name", { exact: true }).fill("Retail launch template");
      await page.getByLabel("Subject").fill("Retail launch");
      await page.getByRole("textbox", { name: "Message", exact: true }).fill("New collection available.");
      await page.getByRole("button",{name:"Save template"}).click();
      await page.getByLabel("Campaign name").fill("Retail launch");
      await page.locator('select[name="audience"]').selectOption({label:"Retail launch audience"});
      await page.locator('select[name="template"]').selectOption({label:"Retail launch template"});
      await page.getByLabel("Scheduled time").fill("2027-01-01T10:00");
      await page.getByRole("button",{name:"Save draft"}).click();
      await page.getByRole("button",{name:"Preview audience and message"}).click();
      await expect(page.getByText("1 consenting recipients")).toBeVisible();
      await page.getByRole("button",{name:"Request send approval"}).click();
      await expect(page.getByRole("button",{name:"Queue approved campaign"})).toBeVisible();
    }
    if (countryCode === "SG") {
      await page.goto("/workspace/pipelines");await page.getByText("New pipeline",{exact:true}).click();
      await page.getByLabel("Pipeline name").fill("Wholesale");
      await page.getByRole("button",{name:"Save pipeline"}).click();
      await page.getByRole("combobox",{name:"Existing lead"}).selectOption({label:"Sample lead"});
      await page.getByRole("combobox",{name:"Deal stage"}).selectOption("Proposal");
      await page.getByRole("button",{name:"Save deal"}).click();
      await expect(page.getByText(/Sample lead · Proposal/)).toBeVisible();
    }
    if (countryCode === "CA") {
      await page.goto("/workspace/contracts");
      await page.getByLabel("Contract title").fill("Delivery agreement");
      await page.getByLabel("Contract text").fill("Deliver six units by Friday.");
      await page.getByRole("button",{name:"Save contract",exact:true}).click();
      await page.getByLabel("Signer name").fill("Mira Shah");
      await page.getByLabel("Signer email").fill("mira@example.test");
      await page.getByRole("button",{name:"Request approval",exact:true}).click();
      await expect(page.getByText(/Mira Shah · mira@example\.test · awaiting approval/)).toBeVisible();
    }
    if (countryCode === "IN") {
      await page.goto("/platform/finance/gst-compliance");
      await page.getByLabel("Period start").fill("2026-04-01");
      await page.getByLabel("Period end").fill("2026-04-30");
      const workbook = page.locator("details").filter({has:page.getByText("GST Returns Offline Tool workbook", {exact:true})}).first();
      await workbook.getByText("GST Returns Offline Tool workbook", {exact:true}).click();
      await workbook.getByLabel("B2C Large threshold (₹)").fill("100000");
      await workbook.getByLabel("Official reference").fill("Synthetic accountant-reviewed fixture");
      await workbook.getByLabel("Effective from", {exact:true}).fill("2026-04-01");
      await workbook.getByLabel("Effective through",{exact:true}).fill("2026-04-30");
      await workbook.getByLabel(/checked this effective classification rule/).check();
      const workbookDownload = page.waitForEvent("download");
      await workbook.getByRole("button",{name:"Validate and download Excel"}).click();
      expect((await workbookDownload).suggestedFilename()).toBe("GSTR1-2026-04.xlsx");
      await page.getByLabel("GSTR-2B statement file").setInputFiles({
        name: "gstr2b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
          gstin: "09ABCDE1234F1Z5", rtnprd: "042026",
          docdata: {
            b2b: [{ ctin: "27ABCDE1234F1Z5", inv: [
              { inum: "FIXTURE-INVOICE", dt: "15-04-2026", itcavl: "Y", rev: "N", txval: "200", iamt: "36" },
            ] }],
            cdnr: [{ ctin: "27ABCDE1234F1Z5", nt: [{ ntnum: "FIXTURE-CREDIT", ntdt: "16-04-2026" }] }],
          },
        })),
      });
      await page.getByRole("button", { name: "Preview statement" }).click();
      await page.getByText("Review 1 excluded entries", { exact: true }).click();
      await expect(page.getByText(/FIXTURE-CREDIT/)).toBeVisible();
      await page.getByRole("button", { name: "Import reviewed file" }).click();
      await expect.poll(() => gstImport?.p_rows.map(row => row.invoice_number)).toEqual(["FIXTURE-INVOICE"]);
      await expect(page.getByRole("button", { name: "Download full GSTR-2B review CSV" })).toBeVisible();
      await page.goto("/platform/security");
      await page.getByRole("link", { name: /Automation approvals/ }).click();
      await page.getByRole("button", { name: "Load review queue" }).click();
      await expect(page.getByText("Test lead", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Approve qualification" })).toBeVisible();
    }

    if (countryCode === "GB") {
      await page.goto("/quotations", { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "New quotation", exact: true }).click();
      await page.getByRole("textbox", { name: "Client name" }).fill("Quotation Test Customer");
      await page.getByPlaceholder("Description", { exact: true }).fill("Fixture service");
      await page.getByPlaceholder("Rate", { exact: true }).fill("100");
      const commercial = page.getByRole("button", { name: "Commercial · No tax", exact: true });
      await commercial.click();
      await expect(commercial).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("button", { name: "Calculate tax estimate" })).toHaveCount(0);
      const vat = page.getByRole("button", { name: "VAT estimate", exact: true });
      await vat.click();
      await expect(vat).toHaveAttribute("aria-pressed", "true");
      const save = page.getByRole("button", { name: "Save quotation", exact: true });
      await expect(save).toBeDisabled();
      await page.getByRole("button", { name: "Calculate tax estimate" }).click();
      await expect(save).toBeEnabled();
      await page.getByPlaceholder("Rate", { exact: true }).fill("125");
      await expect(save).toBeDisabled();
      await page.getByRole("button", { name: "Calculate tax estimate" }).click();
      await expect(save).toBeEnabled();
      await save.click();
      await expect.poll(() => quotation?.tax_estimate).toMatchObject({
        rule: { countryCode: "GB", status: "verified", version: "fixture-1" },
        taxMinor: 2500, totalMinor: 15000,
      });
      await page.goto("/client-database");
      await expect(page.getByText("CRM Fixture Customer", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Tasks", exact: true }).click();
      const recordTasks = page.getByLabel("Tasks for this record");
      await recordTasks.getByLabel("Task title").fill("Follow up with CRM Fixture Customer");
      await recordTasks.getByRole("button", { name: "Create task" }).click();
      await expect.poll(() => tasks[0]).toMatchObject({
        linked_entity_type: "customer", linked_entity_id: "cccccccc-1234-4ccc-8ccc-111111111111",
      });
      await page.goto("/customer-portal");
      await page.getByLabel("Ticket subject").fill("Portal fixture ticket");
      await page.getByLabel("How can we help?").fill("Please check order 10");
      await page.getByRole("button", { name: "Submit ticket" }).click();
      await expect(page.getByText("Please check order 10")).toBeVisible();
      await page.getByLabel("Your reply").fill("I can share the delivery reference.");
      await page.getByRole("button", { name: "Send reply" }).click();
      await expect(page.getByText("I can share the delivery reference.")).toBeVisible();
      await page.goto("/platform/operations/supplier-portal");
      await page.getByRole("link", { name: "Share documents" }).click();
      await expect(page.getByPlaceholder("supplier record ID")).toHaveValue(vendorId);
      await expect(page.getByRole("button", { name: "Share with supplier" })).toBeVisible();
      await page.getByRole("button", { name: "Share with supplier" }).click();
      await page.getByRole("button", { name: "Share file", exact: true }).click();
      await expect(page.getByText("File shared with the supplier.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Remove supplier access" })).toBeVisible();
      await page.goto("/supplier-portal");
      await expect(page.getByText(/PO-FIXTURE/)).toBeVisible();
      await expect(page.getByText("1 goods receipt(s) recorded")).toBeVisible();
      await expect(page.getByText("shared-order.pdf")).toBeVisible();
      await page.getByRole("button", { name: "Prepare download" }).click();
      await expect(page.getByRole("link", { name: "Save file" })).toHaveAttribute("href", "https://plivex-fixture.invalid/storage/test-share");
    }
    for (const restrictedRole of restrictedRoles) {
      role = restrictedRole;
      await page.goto("/settings", { waitUntil: "domcontentloaded" });
      await expect(page, `${countryCode} ${restrictedRole} should be redirected from Settings`).toHaveURL("/");
    }
  });
}
