// Only identities verified by Sites dispatch, email OTP or Google's OIDC flow
// may match the configured platform owner. Never read this value from a client.
export const SYSTEM_OWNER_EMAIL = 'salievyt@gmail.com';
export function isSystemAdmin(user) {
  if (!user || user.is_service || user.id === 'deo-managed-service') return false;
  const trusted = user.auth_mode === 'app'
    ? ['email', 'google'].includes(user.provider)
    : !!user.id && !user.auth_mode;
  return trusted && user.email?.trim().toLowerCase() === SYSTEM_OWNER_EMAIL;
}
