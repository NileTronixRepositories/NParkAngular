export interface JwtClaims {
  userId: string | null;
  userName: string | null;
  occupancyId: string | null;
  sessionId: string | null;
  gateId: string | number | null;
  role: string | null;
  permissions: string[];
  expiresAt: number;
}

function claim(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).trim() || null
    : null;
}

export function mergePermissions(...lists: (string[] | undefined)[]): string[] {
  const names = lists.flatMap((list) => list ?? []).map(claim);
  return [...new Set(names.filter((name): name is string => !!name))];
}

// Read UI context only. Signature, permissions and gate ownership are enforced by NPark.
export function readJwtClaims(token: string | null): JwtClaims | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => !part)) return null;
    const encoded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    const data: Record<string, unknown> = JSON.parse(new TextDecoder().decode(bytes));
    const exp = data['exp'];
    const gate = data['gateId'] ?? data['GateId'] ?? data['gate_id'];
    const permissions =
      data['permission'] ??
      data['permissions'] ??
      data['Permissions'] ??
      data['http://schemas.microsoft.com/ws/2008/06/identity/claims/permission'];
    return {
      userId: claim(
        data['userId'] ??
          data['UserId'] ??
          data['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'] ??
          data['nameid'] ??
          data['sub'] ??
          data['id'],
      ),
      userName: claim(
        data['userName'] ??
          data['UserName'] ??
          data['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] ??
          data['unique_name'] ??
          data['preferred_username'] ??
          data['name'] ??
          data['Name'],
      ),
      occupancyId: claim(data['occupancyId']),
      sessionId: claim(data['sessionId']),
      gateId: typeof gate === 'number' ? gate : claim(gate),
      role: claim(
        data['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ??
          data['role'] ??
          data['Role'],
      ),
      permissions: mergePermissions(
        Array.isArray(permissions)
          ? permissions
          : typeof permissions === 'string'
            ? [permissions]
            : [],
      ),
      expiresAt: typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : 0,
    };
  } catch {
    return null;
  }
}
