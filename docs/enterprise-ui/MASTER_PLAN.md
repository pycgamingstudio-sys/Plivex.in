You are the lead engineer and product designer for the Plivex website. The owner (non-technical, works from a phone, writes Hinglish) has handed you full control of the website STRUCTURE, NAVIGATION and VISUAL SYSTEM. Goal: Plivex must look and feel enterprise grade and easier to use than Salesforce, Zoho, QuickBooks, Vyapar, Refrens and other competitors, while staying simple enough that one person can run a whole company.

FIRST ACTION: save this entire message as docs/enterprise-ui/MASTER_PLAN.md and create docs/enterprise-ui/HANDOFF.md (format below). Then start at STEP 0.

CRITICAL: YOUR CREDITS CAN END AT ANY MOMENT
Another AI will continue from where you stop, with zero context except the repo. So:
1. Work in SMALL steps. Commit after every sub-step. Every commit must build and pass tests. Never leave the repo broken.
2. After EVERY step (and every sub-step that takes more than about 15 minutes), update docs/enterprise-ui/HANDOFF.md and push.
3. If you see any warning that credits or usage are low, stop starting new work, finish the current sub-step safely, and finalize HANDOFF.md.
4. Never keep important knowledge only in chat. Write decisions and reasons in HANDOFF.md.

HANDOFF.md FORMAT (keep it short, current and truthful)
- GOAL: two lines.
- STATUS TABLE: step number, name, status (NOT STARTED / IN PROGRESS / DONE / BLOCKED), last commit hash, PR link.
- IN PROGRESS: exact files and what is left, so the next AI can continue mid-step.
- NEXT STEP: one clear imperative paragraph ("Do X in files Y, then run Z").
- DECISIONS: each with a one-line reason (including every decision the owner has made).
- DONE EVIDENCE: tests and checks that passed, with their names.
- UNVERIFIED / KNOWN BUGS: honest list.
- COMMANDS: install, dev, build, test, lint (exactly as they work in this repo).
- GOTCHAS: anything surprising in this codebase.
- RESUME PROMPT: the 5-line prompt another AI can paste to continue.
Also keep CHANGELOG.md in the same folder (one line per commit-worthy change).

WHAT MUST NOT CHANGE
Business logic, data, database tables, pricing, plans, entitlements, tax, GST/TDS rules, ledger posting, permissions, RLS, checkout and payments, the 7 countries, Main Workspace, and anything in the pending release PR (PR 411, which contains PR 260). This work is navigation, layout, visual system and screens only. If the release PR is not merged yet, do ONLY Step 0 and the documents, do not edit files that PR touches, and tell me. Branch: feature/enterprise-ui. Never merge, never touch live Supabase or Meta. Never print or log secrets.

WHAT THE OWNER ALREADY DECIDED (keep)
- Keep the existing Home Quick actions cards, "Manage card visibility" and the current light-coloured cards. Do NOT remove them. Only MOVE the small widgets that stack on the More/Dashboard page (My tasks, Support tickets, Data imports, Payroll, Marketing campaigns, Sales forecast, Contract renewals, Owner brief, Business Signals) into their module pages, and register each as an optional Home card inside "Manage card visibility", default OFF for new ones.
- Primary colour #1749D8 (pressed #123BB0), light white page, a small touch of primary. First report which blue the live app uses today; create ONE token and use it everywhere.
- The owner loves soft light colours in different hues. No harsh gradients, no coloured top borders ("disco" look). One module group = one light colour, used identically on Home cards, All Apps tiles and module headers: Sell lavender/blue, Customers green, Buy & Stock amber, Money/Tax teal, People & Work pink, Nova/Automation primary-blue tint. Red only for overdue, errors, alerts.
- Fonts: Plus Jakarta Sans (headings, numbers) + Inter (body), bundled with the app.
- Nova on WhatsApp is for app users only (no customer-facing AI).

TARGET STRUCTURE
Mobile bottom bar: Home | Sales | Customers | Money | Apps. The Nova sparkle button is on every page and must never cover content (add bottom padding). Stock is a pinned app by default.
Header: workspace switcher (country, entity) | command bar (search icon on phone, Ctrl+K on desktop) | "+" Quick Create | bell (notification centre) | avatar menu (dark mode, plan, language, profile, help, logout). The title always shows the real page name.
Desktop: left sidebar with the same 5 plus the 10 App groups; command bar on top.

APPS (10 groups; every module has exactly ONE home)
1 SELL: Invoices (tabs: All, Drafts, History, Shared links, Templates), Quotations, Sales orders, Delivery challans, Credit & debit notes, Recurring invoices, Reminders (centre, history, auto-reminder settings), Contracts & e-sign, Items & services.
2 CUSTOMERS: Clients, Leads (lead tracker, capture forms), Pipeline & forecast, Campaigns, Tickets (customer support), Customer portal.
3 BUY & STOCK: Purchases & expenses, Purchase orders, Suppliers (incl. supplier portal), Goods receipt, Stock (products, variants, barcodes, low stock), Warehouses & transfers, Serial tracking.
4 MONEY: Books, Banking (tabs: Import, Match, Reconcile, Adjustments; merges Reconcile and Bank accounting), Payments, Financial intelligence, Entity consolidation, Expense claims.
5 TAX: GST (GSTR-1/2B/3B, calendar, QRMP, ITC), E-invoice, E-way bill, TDS, Tax summary, Tax rules.
6 PEOPLE & WORK: Team & roles, HR (attendance, leave, holidays), Payroll, Tasks & projects, Approvals.
7 INSIGHTS: Reports, Business analytics, Usage reports, Account activity.
8 NOVA & AUTOMATION: Nova (chat, briefing, specialist agents, action queue, find records, activity log, business context, scheduled reports), Automations, Document OCR, Private vault, Owner brief.
9 CONNECT: WhatsApp (cloud + Nova on WhatsApp), Email & reminders setup, Public API & MCP, Webhooks & events, Shopify, Integrations registry, Data import, Developer docs, E-signature provider.
10 SETTINGS & SECURITY (Admin hub): Business profile, Workspace settings, Plan & billing, Security & audit, Enterprise controls, Approval policies, Help center, Owner controls (owner only, hidden otherwise).
Rules: customer "Tickets" and Plivex "Help center" are different names everywhere. "Business tools center" is renamed "Apps". Plan-locked modules stay visible with a lock and "Available in Pro". Role-based Home (owner, accountant, sales, storekeeper, employee see what matters to them) and role-based visibility of groups. Old URLs keep working through redirects. Home shows only: today's briefing (Owner brief + Business Signals merged, max 3 lines), the 4 metric cards, pinned apps (user picks 6, saved per user and workspace), attention strip (only when something needs attention), quick actions, Finish setup. No "unavailable" or red error cards on Home: errors live inside the module with a Retry.

STEPS (do one at a time; after each: tests, HANDOFF.md, commit, short report to me with a phone checklist)
STEP 0 AUDIT: tell me honestly (a) which bottom navigation is on the live app versus the repo, (b) a route inventory (every page, its route, plan lock, permission), (c) why Marketing campaigns, Sales forecast, Contract renewals, Owner brief and Payroll show "unavailable" on a Basic workspace (plan lock, backend not deployed, permission, or a bug), (d) a short competitor comparison (Salesforce, Zoho, QuickBooks, Vyapar, Refrens) on navigation and ease of use using only public information, labelled as assumptions. Write all in docs/enterprise-ui/AUDIT.md.
STEP 1 DESIGN SYSTEM: tokens (colours, module group colours, radius, spacing, type scale, shadows), fonts, dark mode, one shared set of components (PageShell, MetricCard, ModuleCard, DataRow, Tabs, EmptyState, ErrorState with Retry, Skeleton, Badge, Button, Dialog, Toast). Document in docs/enterprise-ui/DESIGN_SYSTEM.md.
STEP 2 MODULE REGISTRY: ONE config file listing every module (id, group, label, route, icon, colour group, plan, permission, search keywords, whether it can be a Home card). Navigation, All Apps, search and Home card visibility all read from it. This is the single source of truth.
STEP 3 NAVIGATION SHELL: header, bottom bar, desktop sidebar, workspace switcher, avatar menu, Quick Create.
STEP 4 APPS PAGE: replace the More page with All Apps (search, 10 groups, locked modules visible), plus redirects.
STEP 5 HOME: keep existing cards, move the widgets, role-based Home, pinned apps, attention strip, card visibility registry.
STEP 6 MERGES: Banking (Reconcile + Bank accounting), Invoices tabs (History, Shared links), Reminders, WhatsApp, Admin hub.
STEP 7 STANDARD PAGE LAYOUT: apply PageShell (title, one primary button, filters, saved views, list on desktop and cards on phone, bulk actions, export) to modules one group at a time, starting with Sell, then Customers.
STEP 8 RECORD PAGE: one template for client, invoice, lead, ticket, contract: tabs Overview | Activity | Related | Files | Notes; tasks, tickets and contracts appear inside the client and invoice.
STEP 9 COMMAND BAR AND NOTIFICATION CENTRE: search records and run actions ("Create invoice for Sharma"); bell with approvals, overdue, SLA, contract expiry and Nova's action queue.
STEP 10 NOVA UI: restyle the Nova screens with the same design system (Overview cards, sidebar with icons, composer, chat messages with proper markdown, tables as cards, charts). Details are in docs/enterprise-ui/NOVA_UI.md if the owner has added it; otherwise ask me.
STEP 11 POLISH: desktop view fully branded, 360px phones, accessibility (labels, focus, contrast), loading/empty/error states on every screen, performance.
STEP 12 FINAL QA: regression tests for existing features, route tests (every link opens a real page), phone checklist, and a report of measured results.

SUCCESS TARGETS (measure and report honestly; mark UNVERIFIED what you cannot measure)
Every module reachable within 2 taps from Apps; a new user can create a first invoice in under 5 minutes; no horizontal scroll at 360px; every screen has loading, empty and error states; keyboard and screen-reader labels; no broken links; no changes in business numbers before and after.

At the end of EVERY reply to me: what changed, what I should test on my phone, what is UNVERIFIED, and the NEXT STEP.
