const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export function membershipRequestError(error) {
  const source = error && typeof error === 'object' ? error : {};
  const body = source.response?.data || source.data || {};
  return Object.assign(new Error(typeof body.error === 'string' ? body.error : body.message || source.message || 'Network request failed.'), {
    status: body.status || source.response?.status || source.status || 0,
    operation: body.operation || source.operation || 'getWorkspaceTeam',
    requestId: body.requestId || source.requestId || '',
  });
}
export function validateTeamResponse(response, workspaceId) {
  // Read one transport envelope, or retain a payload that was already decoded.
  const data = response?.data ?? response;
  if (!data || !Array.isArray(data.members) || !data.counts || data.schemaVersion !== 2) {
    const received = data && typeof data === 'object' ? `fields: ${Object.keys(data).slice(0, 12).join(', ') || 'none'}` : typeof data;
    throw Object.assign(new Error(`Invalid membership response: expected paginated member list, counts, and version 2; received ${received}.`), { status: 502, operation: 'response validation', requestId: data?.requestId || '' });
  }
  if (data.workspaceId !== workspaceId) throw Object.assign(new Error(`Workspace mismatch: expected ${workspaceId}, received ${data.workspaceId || '(missing)'}.`), { status: 409, operation: 'response validation' });
  const countKeys = ['admin', 'manager', 'employee', 'storekeeper', 'accountant', 'pending', 'accepted', 'active'];
  if (!Number.isInteger(data.totalMembers) || data.totalMembers < data.members.length
    || !Number.isInteger(data.teammateCount) || data.teammateCount < 0 || data.teammateCount > data.totalMembers
    || !countKeys.every(key => Number.isInteger(data.counts[key]) && data.counts[key] >= 0)) {
    throw Object.assign(new Error('Invalid membership response: member totals or role counts are missing or invalid.'), { status: 502, operation: 'response validation', requestId: data.requestId || '' });
  }
  const cursor = data.nextCursor;
  if (cursor !== null && cursor !== undefined && (
    !cursor || typeof cursor !== 'object' || Array.isArray(cursor)
    || typeof cursor.createdAt !== 'string' || !TIMESTAMP_RE.test(cursor.createdAt)
    || !Number.isFinite(Date.parse(cursor.createdAt))
    || typeof cursor.id !== 'string' || !UUID_RE.test(cursor.id)
    || data.members.length === 0
  )) {
    throw Object.assign(new Error('Invalid membership response: next page cursor is malformed.'), { status: 502, operation: 'response validation', requestId: data.requestId || '' });
  }
  return data;
}
export const retryMembership = (attempt, error) => {
  if (attempt >= 3 || !error || typeof error !== 'object') return false;
  const status = Number(error.status);
  return status === 0 || status === 408 || status === 429 || status >= 500;
};
export const membershipRetryDelay = attempt => Math.min(500 * 2 ** attempt, 4000);
