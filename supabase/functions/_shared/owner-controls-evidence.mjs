export const OWNER_PUBLIC_SCAN_PATHS = Object.freeze([
  "/", "/pricing", "/features", "/about", "/login", "/register",
  "/privacy-policy", "/terms-of-service", "/contact-us"
]);

export function validateOwnerPublicScanReport(report, now = Date.now()) {
  if (!report || typeof report !== "object" || Array.isArray(report)) return { valid: false, reason: "invalid_report" };
  if (report.scope !== "public HTTP availability only" || !Array.isArray(report.results)) return { valid: false, reason: "invalid_scope_or_results" };
  const checkedAt = Date.parse(report.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now + 5 * 60 * 1000 || checkedAt < now - 7 * 24 * 60 * 60 * 1000) return { valid: false, reason: "invalid_timestamp" };
  if (report.results.length !== OWNER_PUBLIC_SCAN_PATHS.length) return { valid: false, reason: "incomplete_route_set" };

  const seen = new Set();
  const results = [];
  for (const item of report.results) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || !OWNER_PUBLIC_SCAN_PATHS.includes(item.path) || seen.has(item.path)
      || !["passed", "failed"].includes(item.status)
      || !Number.isInteger(item.durationMs) || item.durationMs < 0 || item.durationMs > 60000) {
      return { valid: false, reason: "invalid_check" };
    }
    if (item.httpStatus !== undefined && item.httpStatus !== null
      && (!Number.isInteger(item.httpStatus) || item.httpStatus < 100 || item.httpStatus > 599)) return { valid: false, reason: "invalid_http_status" };
    if (item.reason !== undefined && item.reason !== "network_or_timeout") return { valid: false, reason: "invalid_failure_reason" };
    seen.add(item.path);
    results.push({ path: item.path, status: item.status, httpStatus: item.httpStatus ?? null, durationMs: item.durationMs, reason: item.reason ?? null });
  }
  return { valid: true, report: { checkedAt: new Date(checkedAt).toISOString(), scope: "public HTTP availability only", results } };
}

export function matchesIngestToken(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string" || !provided || !expected) return false;
  let difference = provided.length ^ expected.length;
  const length = Math.max(provided.length, expected.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (provided.charCodeAt(index) || 0) ^ (expected.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export const OWNER_BROWSER_SCAN_PATHS = OWNER_PUBLIC_SCAN_PATHS;
export const OWNER_BROWSER_SCAN_VIEWPORTS = Object.freeze(["desktop", "mobile"]);

export function validateOwnerBrowserScanReport(report, now = Date.now()) {
  if (!report || typeof report !== "object" || Array.isArray(report)
    || report.scope !== "public browser rendering and asset checks"
    || report.browser !== "chromium" || !Array.isArray(report.results)) {
    return { valid: false, reason: "invalid_browser_report" };
  }
  const checkedAt = Date.parse(report.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now + 5 * 60 * 1000
    || checkedAt < now - 7 * 24 * 60 * 60 * 1000) {
    return { valid: false, reason: "invalid_timestamp" };
  }
  if (report.results.length !== OWNER_BROWSER_SCAN_PATHS.length * OWNER_BROWSER_SCAN_VIEWPORTS.length) {
    return { valid: false, reason: "incomplete_browser_matrix" };
  }
  const seen = new Set();
  const results = [];
  for (const item of report.results) {
    const key = item && typeof item === "object" ? `${item.path}:${item.viewport}` : "";
    if (!item || typeof item !== "object" || Array.isArray(item)
      || !OWNER_BROWSER_SCAN_PATHS.includes(item.path)
      || !OWNER_BROWSER_SCAN_VIEWPORTS.includes(item.viewport)
      || seen.has(key) || !["passed", "failed"].includes(item.status)
      || !Number.isInteger(item.httpStatus) || item.httpStatus < 100 || item.httpStatus > 599
      || !Number.isInteger(item.durationMs) || item.durationMs < 0 || item.durationMs > 60000
      || typeof item.titlePresent !== "boolean" || typeof item.bodyVisible !== "boolean"
      || !Number.isInteger(item.pageErrors) || item.pageErrors < 0 || item.pageErrors > 1000
      || !Number.isInteger(item.failedAssets) || item.failedAssets < 0 || item.failedAssets > 1000
      || typeof item.horizontalOverflow !== "boolean"
      || (item.reason !== null && item.reason !== undefined && item.reason !== "navigation_or_render_timeout")) {
      return { valid: false, reason: "invalid_browser_check" };
    }
    const passed = item.httpStatus >= 200 && item.httpStatus < 400
      && item.titlePresent && item.bodyVisible && item.pageErrors === 0
      && item.failedAssets === 0 && !item.horizontalOverflow && !item.reason;
    if ((item.status === "passed") !== passed) return { valid: false, reason: "inconsistent_browser_status" };
    seen.add(key);
    results.push({
      path: item.path, viewport: item.viewport, status: item.status,
      httpStatus: item.httpStatus, durationMs: item.durationMs,
      titlePresent: item.titlePresent, bodyVisible: item.bodyVisible,
      pageErrors: item.pageErrors, failedAssets: item.failedAssets,
      horizontalOverflow: item.horizontalOverflow, reason: item.reason ?? null
    });
  }
  if (seen.size !== OWNER_BROWSER_SCAN_PATHS.length * OWNER_BROWSER_SCAN_VIEWPORTS.length) {
    return { valid: false, reason: "incomplete_browser_matrix" };
  }
  return {
    valid: true,
    report: {
      checkedAt: new Date(checkedAt).toISOString(),
      scope: "public browser rendering and asset checks",
      browser: "chromium",
      results
    }
  };
}

export const OWNER_COUNTRY_OPERATIONS_COUNTRIES = Object.freeze(["GLOBAL","IN","US","GB","AE","CA","AU","SG"]);
export const OWNER_COUNTRY_OPERATIONS_CHECK_KEYS = Object.freeze([
  "country_registry_exact_set","workspace_currency","invoice_currency","tax_profile_currency","capability_currency",
  "standard_rate_rule_available","standard_rate_currency","standard_rate_bps",
  "india_legacy_adapter_guard","us_jurisdiction_guard","canada_province_guard",
  "us_issuance_guard","canada_issuance_guard","us_tax_calculation_guard","canada_tax_calculation_guard",
  "unknown_currency_rejected"
]);

export function validateOwnerCountryOperationsReport(report, now = Date.now()) {
  if (!report || typeof report !== "object" || Array.isArray(report)
    || report.scope !== "seven-country tax and currency regression"
    || typeof report.registryVersion !== "string" || !Array.isArray(report.results)
    || !report.summary || typeof report.summary !== "object") {
    return { valid: false, reason: "invalid_country_report" };
  }
  const checkedAt = Date.parse(report.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now + 5 * 60 * 1000
    || checkedAt < now - 7 * 24 * 60 * 60 * 1000) {
    return { valid: false, reason: "invalid_timestamp" };
  }
  if (report.results.length !== 101) return { valid: false, reason: "incomplete_country_matrix" };
  const seen = new Set();
  const results = [];
  for (const item of report.results) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || !OWNER_COUNTRY_OPERATIONS_COUNTRIES.includes(item.country)
      || typeof item.checkKey !== "string" || item.checkKey.length>100
      || !["passed","failed"].includes(item.status)
      || !["verified","restricted"].includes(item.classification)
      || typeof item.expected !== "string" || item.expected.length>256
      || typeof item.actual !== "string" || item.actual.length>256) {
      return { valid: false, reason: "invalid_country_check" };
    }
    const key = item.country + ":" + item.checkKey;
    const isProvinceCheck = /^canadian_province_(rule_available|currency|identity|components)_(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)$/.test(item.checkKey);
    const isStaticCheck = OWNER_COUNTRY_OPERATIONS_CHECK_KEYS.includes(item.checkKey);
    if ((!isStaticCheck && !isProvinceCheck) || seen.has(key)
      || (item.status === "passed" && item.expected !== item.actual)
      || (item.status === "failed" && item.expected === item.actual)
      || (item.classification === "restricted" && !item.checkKey.includes("guard") && !item.checkKey.includes("issuance"))) {
      return { valid: false, reason: "invalid_country_check" };
    }
    seen.add(key);
    results.push({
      checkKey:item.checkKey,country:item.country,status:item.status,
      classification:item.classification,expected:item.expected,actual:item.actual
    });
  }
  const failed = results.filter((item)=>item.status==="failed").length;
  const restricted = results.filter((item)=>item.classification==="restricted").length;
  const summary = report.summary;
  if (summary.totalChecks!==101 || summary.passedChecks!==101-failed
    || summary.failedChecks!==failed || summary.restrictedChecks!==restricted
    || summary.currenciesVerified!==7 || summary.canadianProvincesVerified!==13
    || JSON.stringify([...summary.countries].sort())!==JSON.stringify(["AE","AU","CA","GB","IN","SG","US"])
    || JSON.stringify([...summary.standardRateCountries].sort())!==JSON.stringify(["AE","AU","GB","SG"])
    || JSON.stringify([...summary.taxIssuanceGatedCountries].sort())!==JSON.stringify(["CA","IN","US"])) {
    return { valid: false, reason: "inconsistent_country_summary" };
  }
  const status = failed>0 ? "Failed" : restricted>0 ? "Degraded" : "Verified healthy";
  if (report.status!==status) return { valid: false, reason: "inconsistent_country_status" };
  return { valid: true, report: {
    checkedAt:new Date(checkedAt).toISOString(),
    scope:"seven-country tax and currency regression",
    registryVersion:report.registryVersion,
    status,summary,
    limitation:String(report.limitation || "Tax regression evidence is not legal approval."),
    results
  }};
}

export const OWNER_DEPLOYMENT_WORKFLOWS = Object.freeze([
  "CI","CodeQL Security Analysis","Deploy Plivex to Cloudflare Worker",
  "Owner health scan","Owner browser rendering scan",
  "Owner seven-country tax and currency regression","AGTI official tax source watch"
]);

export function validateOwnerDeploymentReport(report, now = Date.now()) {
  if (!report || typeof report !== "object" || Array.isArray(report)
    || report.scope !== "GitHub and Cloudflare deployment center"
    || !/^([0-9a-f]{40})$/i.test(report.mainSha || "")
    || !Array.isArray(report.workflowResults) || report.workflowResults.length!==7
    || !report.cloudflare || !report.live || !report.summary) {
    return { valid:false,reason:"invalid_deployment_report" };
  }
  const checkedAt=Date.parse(report.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt>now+5*60_000 || checkedAt<now-2*60*60_000) {
    return { valid:false,reason:"invalid_timestamp" };
  }
  const seen=new Set();
  const workflowResults=[];
  for(const item of report.workflowResults) {
    if(!item || typeof item!=="object" || !OWNER_DEPLOYMENT_WORKFLOWS.includes(item.name)
      || seen.has(item.name)
      || !["Verified healthy","Degraded","Failed","Stale","Unavailable","Not configured","Untested"].includes(item.status)
      || ![null,"success","failure","cancelled","skipped"].includes(item.conclusion)
      || (item.headSha!==null && !/^([0-9a-f]{40})$/i.test(item.headSha))
      || (item.runId!==null && !Number.isSafeInteger(item.runId))
      || (item.runUrl!==null && (typeof item.runUrl!=="string" || !item.runUrl.startsWith("https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/")))
      || (item.updatedAt!==null && !Number.isFinite(Date.parse(item.updatedAt)))) {
      return { valid:false,reason:"invalid_deployment_workflow" };
    }
    seen.add(item.name);
    workflowResults.push({
      name:item.name,status:item.status,conclusion:item.conclusion,
      headSha:item.headSha,runId:item.runId,runUrl:item.runUrl,
      createdAt:item.createdAt,updatedAt:item.updatedAt,
      requiredMainSha:item.requiredMainSha===true
    });
  }
  if(OWNER_DEPLOYMENT_WORKFLOWS.some((name)=>!seen.has(name))) {
    return { valid:false,reason:"incomplete_deployment_workflow_matrix" };
  }
  const cf=report.cloudflare;
  const live=report.live;
  if(!["Verified healthy","Degraded","Failed","Stale","Not configured"].includes(cf.status)
    || cf.workerName!=="plivex-in"
    || (cf.deploymentId!==null && typeof cf.deploymentId!=="string")
    || (cf.activeVersionId!==null && typeof cf.activeVersionId!=="string")
    || (cf.activeVersionNumber!==null && !Number.isSafeInteger(cf.activeVersionNumber))
    || !Number.isFinite(cf.trafficPercentage) || cf.trafficPercentage<0 || cf.trafficPercentage>100
    || !Number.isSafeInteger(cf.activeVersionCount) || typeof cf.deploymentAfterRunStarted!=="boolean"
    || !["Verified healthy","Failed"].includes(live.status)
    || !Number.isSafeInteger(live.httpStatus) || live.httpStatus<100 || live.httpStatus>599
    || !Number.isFinite(live.durationMs) || live.durationMs<0) {
    return { valid:false,reason:"invalid_deployment_health" };
  }
  const healthy=workflowResults.filter((item)=>item.status==="Verified healthy").length;
  const failed=workflowResults.filter((item)=>item.status==="Failed").length;
  const staleOrPending=workflowResults.filter((item)=>["Stale","Not configured","Degraded","Unavailable","Untested"].includes(item.status)).length;
  const deploy=workflowResults.find((item)=>item.name==="Deploy Plivex to Cloudflare Worker");
  if(report.summary.workflowsTotal!==7 || report.summary.healthyWorkflows!==healthy
    || report.summary.failedWorkflows!==failed || report.summary.staleOrPendingWorkflows!==staleOrPending
    || report.summary.mainSha!==report.mainSha || report.summary.deployWorkflowSha!==(deploy?.headSha||null)
    || report.summary.cloudflareTrafficPercentage!==cf.trafficPercentage
    || report.summary.liveHttpStatus!==live.httpStatus) {
    return { valid:false,reason:"inconsistent_deployment_summary" };
  }
  const shouldFail=failed>0 || cf.status==="Failed" || live.status==="Failed";
  const shouldDegrade=!shouldFail && (staleOrPending>0 || cf.status!=="Verified healthy"
    || live.status!=="Verified healthy" || !cf.deploymentAfterRunStarted);
  const status=shouldFail?"Failed":shouldDegrade?"Degraded":"Verified healthy";
  if(report.status!==status) return { valid:false,reason:"inconsistent_deployment_status" };
  return { valid:true,report:{
    checkedAt:new Date(checkedAt).toISOString(),scope:report.scope,status,
    mainSha:report.mainSha,workflowResults,
    cloudflare:{
      status:cf.status,workerName:cf.workerName,deploymentId:cf.deploymentId,
      deploymentCreatedAt:cf.deploymentCreatedAt,source:cf.source,strategy:cf.strategy,
      activeVersionId:cf.activeVersionId,activeVersionNumber:cf.activeVersionNumber,
      activeVersionCreatedAt:cf.activeVersionCreatedAt,trafficPercentage:cf.trafficPercentage,
      activeVersionCount:cf.activeVersionCount,deploymentAfterRunStarted:cf.deploymentAfterRunStarted
    },
    live:{status:live.status,httpStatus:live.httpStatus,durationMs:live.durationMs},
    summary:report.summary,
    limitation:String(report.limitation||"Cloudflare deployment metadata does not provide a cryptographic source SHA binding.")
  }};
}
