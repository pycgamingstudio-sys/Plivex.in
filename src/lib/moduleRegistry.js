import { ReceiptText, Users, Package, Landmark, Calculator, Contact, BarChart3, Sparkles, Plug, Settings } from "lucide-react"

// Keep UI discovery separate from authorization. Guards, RLS and paywall own access.
export const appGroups = [
  { id: "sell", label: "Sell", icon: ReceiptText },
  { id: "customers", label: "Customers", icon: Users },
  { id: "stock", label: "Buy & Stock", icon: Package },
  { id: "money", label: "Money", icon: Landmark },
  { id: "tax", label: "Tax", icon: Calculator },
  { id: "people", label: "People & Work", icon: Contact },
  { id: "insights", label: "Insights", icon: BarChart3 },
  { id: "nova", label: "Nova & Automation", icon: Sparkles },
  { id: "connect", label: "Connect", icon: Plug },
  { id: "settings", label: "Settings & Security", icon: Settings },
]

function entry(id, group, label, route, permission, keywords, card = "", plan = null) {
  const optional = card.startsWith("+")
  return {
    id, group, label, route, permission, keywords, plan,
    colourGroup: group === "tax" ? "money" : group,
    icon: appGroups.find(item => item.id === group).icon,
    homeCard: Boolean(card),
    cardLabel: optional ? card.slice(1) : label,
    defaultOff: optional,
    state: {
      moduleId: id,
      initialSub: ["purchaseOrders", "receipts"].includes(id) ? "purchasing" :
        ["quotations", "leads", "invoices", "crm"].includes(id) ? id : undefined,
    },
  }
}

// A + prefix denotes an optional, initially hidden widget. Other card IDs are
// the persisted feature IDs used by the original Home quick actions.
export const modules = [
  entry("invoices", "sell", "Invoices", "/workspace/sales", "sales", "bill drafts history shared links templates invoice PDF tax invoice बिल चालान", "invoices"),
  entry("quotations", "sell", "Quotations", "/workspace/sales", "sales", "estimate quote कोटेशन", "quotations"),
  entry("orders", "sell", "Sales orders", "/platform/operations/sales-documents", "route", "order"),
  entry("challans", "sell", "Delivery challans", "/platform/operations/sales-documents", "route", "dispatch"),
  entry("notes", "sell", "Credit & debit notes", "/platform/operations/sales-documents", "route", "returns"),
  entry("recurring", "sell", "Recurring invoices", "/platform/operations/recurring-invoices", "route", "repeat schedule"),
  entry("reminders", "sell", "Reminders", "/workspace/reminders", "sales", "payment follow up history auto"),
  entry("contracts", "sell", "Contracts & e-sign", "/workspace/contracts", "route", "renewals signature", "+Contract renewals"),
  entry("catalog", "sell", "Items & services", "/service-catalog", "route", "catalog"),
  entry("crm", "customers", "Clients", "/workspace/crm", "crm", "customer contacts directory ग्राहक", "crm"),
  entry("leads", "customers", "Leads", "/workspace/crm", "crm", "tracker capture forms", "leads", "lead_pipeline"),
  entry("pipelines", "customers", "Pipeline & forecast", "/workspace/pipelines", "route", "deals", "+Sales forecast"),
  entry("campaigns", "customers", "Campaigns", "/workspace/campaigns", "route", "marketing audience", "+Marketing campaigns"),
  entry("tickets", "customers", "Tickets", "/workspace/support", "route", "customer support SLA", "+Support tickets"),
  entry("portal", "customers", "Customer portal", "/customer-portal", "portal", "client"),
  entry("expenses", "stock", "Purchases & expenses", "/workspace/purchase", "purchase", "bills vendor खर्च खरीद", "expenses"),
  entry("purchaseOrders", "stock", "Purchase orders", "/workspace/warehouses", "warehouses", "PO purchasing"),
  entry("suppliers", "stock", "Suppliers", "/platform/operations/supplier-portal", "route", "supplier portal vendor"),
  entry("receipts", "stock", "Goods receipt", "/workspace/warehouses", "warehouses", "GRN receiving"),
  entry("stock", "stock", "Stock", "/workspace/stock", "stock", "products variants barcodes low stock inventory स्टॉक माल", "stock"),
  entry("inventoryWorkspace", "stock", "Warehouses & transfers", "/workspace/warehouses", "warehouses", "inventory movements", "inventoryWorkspace"),
  entry("serial", "stock", "Serial tracking", "/platform/inventory/serial-traceability", "route", "traceability"),
  entry("books", "money", "Books", "/workspace/books", "books", "accounting journals ledger"),
  entry("banking", "money", "Banking", "/platform/finance/bank-accounting", "route", "import match reconcile adjustments"),
  entry("payments", "money", "Payments", "/payment-logs", "route", "logs"),
  entry("finance", "money", "Financial intelligence", "/workspace/financial-intelligence", "route", "budgets cash"),
  entry("entities", "money", "Entity consolidation", "/workspace/financial-intelligence/entities", "route", "companies"),
  entry("claims", "money", "Expense claims", "/workspace/financial-intelligence", "route", "reimbursement"),
  entry("gst", "tax", "GST", "/platform/finance/gst-compliance", "route", "GSTR-1 GSTR-2B GSTR-3B calendar QRMP ITC reconciliation return जीएसटी"),
  entry("einvoice", "tax", "E-invoice", "/platform/finance/gst-compliance", "route", "IRN"),
  entry("eway", "tax", "E-way bill", "/platform/finance/gst-compliance", "route", "transport"),
  entry("tds", "tax", "TDS", "/platform/finance/gst-compliance", "route", "deduction"),
  entry("taxSummary", "tax", "Tax summary", "/tax-summary", "route", "reports"),
  entry("taxRules", "tax", "Tax rules", "/settings", "route", "rates"),
  entry("messages", "people", "Messages", "/workspace/messages", "route", "chat groups announcements inbox संदेश"),
  entry("peopleWork", "people", "People & Work hub", "/workspace/people-work", "route", "workforce HR payroll projects approvals ultimate integration security", "People & Work hub"),
  entry("team", "people", "Team & roles", "/team-management", "route", "members permissions invitations invite टीम", "team", "team_management"),
  entry("hr", "people", "HR", "/workspace/hr", "route", "human resources employee staff attendance leave holidays shifts departments contracts documents कर्मचारी हाजिरी छुट्टी"),
  entry("payroll", "people", "Payroll", "/workspace/payroll", "route", "salary payslips pay slip वेतन सैलरी", "+Payroll"),
  entry("tasks", "people", "Tasks & projects", "/workspace/tasks", "route", "todo", "+My tasks"),
  entry("approvals", "people", "Approvals", "/platform/security/automation-approvals", "route", "queue"),
  entry("reports", "insights", "Reports", "/workspace/reports", "reports", "financial रिपोर्ट", "reports"),
  entry("analytics", "insights", "Business analytics", "/platform/finance/analytics", "route", "trends"),
  entry("usage", "insights", "Usage reports", "/usage-reports", "route", "limits"),
  entry("activity", "insights", "Account activity", "/account-activity", "route", "history"),
  entry("nova", "nova", "Nova", "/nova", "route", "chat briefing agents action queue find records activity log context scheduled reports"),
  entry("automations", "nova", "Automations", "/platform/integrations/automation-rules", "route", "rules"),
  entry("ocr", "nova", "Document OCR", "/platform/integrations/document-ocr", "route", "scan"),
  entry("vault", "nova", "Private vault", "/platform/integrations/document-vault", "route", "documents"),
  entry("brief", "nova", "Owner brief", "/workspace/brief", "brief", "daily briefing", "+Owner brief"),
  entry("signals", "nova", "Business Signals", "/workspace/signals", "signals", "attention alerts", "+Business Signals"),
  entry("whatsapp", "connect", "WhatsApp", "/platform/integrations/whatsapp-cloud", "route", "cloud Nova"),
  entry("email", "connect", "Email & reminders setup", "/settings", "route", "auto reminders"),
  entry("api", "connect", "Public API & MCP", "/platform/integrations/public-api", "route", "keys"),
  entry("webhooks", "connect", "Webhooks & events", "/platform/integrations/public-api", "route", "callbacks"),
  entry("shopify", "connect", "Shopify", "/platform/integrations/provider-setup", "route", "store"),
  entry("integrations", "connect", "Integrations registry", "/platform/integrations/integration-registry", "route", "connections"),
  entry("imports", "connect", "Data import", "/workspace/import", "route", "CSV", "+Data imports"),
  entry("docs", "connect", "Developer docs", "/developers", "route", "documentation"),
  entry("signature", "connect", "E-signature provider", "/platform/integrations/signature-audit", "route", "electronic signature"),
  entry("profile", "settings", "Business profile", "/business-profile", "route", "company"),
  entry("settings", "settings", "Workspace settings", "/settings", "route", "preferences language"),
  entry("billing", "settings", "Plan & billing", "/workspace/dashboard", "billing", "subscription upgrade pricing"),
  entry("security", "settings", "Security & audit", "/platform/security/account-security", "route", "MFA"),
  entry("enterprise", "settings", "Enterprise controls", "/platform/security/enterprise-controls", "route", "delegation"),
  entry("policies", "settings", "Approval policies", "/platform/security/enterprise-controls", "route", "approval rules"),
  entry("help", "settings", "Help center", "/help-center", "route", "Plivex help"),
  entry("owner", "settings", "Owner controls", "/controls", "owner", "platform owner"),
]

export const byModule = Object.fromEntries(modules.map(item => [item.id, item]))
export const homeModules = modules.filter(item => item.homeCard)

export function findModules(query, items = modules) {
  const words = query.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean)
  return items.filter(item => {
    const text = [item.label, item.keywords, item.cardLabel, appGroups.find(g => g.id === item.group).label]
      .join(" ").toLowerCase()
    const compact = text.replace(/[-_]/g, "")
    return words.every(word => {
      const token = word.replace(/[-_]/g, "")
      return text.includes(word) || (token.length > 0 && compact.includes(token))
    })
  })
}

export function visibleModules({ role, canAccessTab, canAccessRoute, controlsAuthorized = false, country }) {
  return modules.filter(({ id, permission, route }) => {
    if (["gst", "einvoice", "eway", "tds"].includes(id) && country !== "IN") return false
    switch (permission) {
      case "route": return canAccessRoute(route)
      case "owner": return controlsAuthorized
      case "portal": return role === "admin"
      case "billing": return canAccessRoute("/settings")
      case "brief": return ["admin", "manager"].includes(role)
      case "signals": return ["admin", "manager", "accountant", "storekeeper"].includes(role)
      default: return canAccessTab(permission)
    }
  })
}

export function enabledForWorkspace(item, features, type) {
  switch (item.id) {
    case "crm": case "leads": return features.includes("crm") || features.includes("leads")
    case "purchaseOrders": case "receipts": case "inventoryWorkspace": return features.includes("inventoryWorkspace")
    case "expenses": case "payments": return features.includes("expenses")
    case "reports": case "usage": case "activity": case "taxSummary": return features.includes("reports")
    case "stock": case "team": return type === "business" || features.includes(item.id)
    default: return true
  }
}
