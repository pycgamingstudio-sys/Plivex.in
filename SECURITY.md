# Security Policy

## Reporting a vulnerability

Please do not disclose suspected vulnerabilities in public issues or pull requests.

Report security concerns privately to the repository maintainers through GitHub's private vulnerability reporting feature, if enabled for this repository. Include:
- A concise impact description and affected component.
- Reproduction steps that do not access another person's data.
- Relevant request IDs, sanitized logs, or screenshots.
- Any suggested mitigation.

Do not include credentials, access tokens, personal data, customer invoices, or production database exports in a report.

## Response expectations

The maintainers should acknowledge reports, assess severity and affected versions, coordinate a fix, and publish an advisory when appropriate. No response-time SLA is promised by this policy.

## Security boundaries

- Supabase service-role and provider secrets must remain server-side.
- Workspace authorization must be enforced server-side and by database policies where applicable.
- Public webhook endpoints must verify provider signatures or scoped, single-use credentials.
- Security fixes must include regression tests and must not weaken tenant isolation.
