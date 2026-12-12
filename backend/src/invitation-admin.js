// Inject a server-only Supabase admin object. No keys or client construction here.
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
async function bounded(work, timeoutMs) {
  let timer;
  try {
    return await Promise.race([work(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Provider timeout')), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
export function createInvitationAdminAdapter(admin, {redirectTo, timeoutMs = 10000, allowLocal = false}) {
  if(typeof admin?.inviteUserByEmail!=='function' || typeof admin?.getUserById!=='function')
    throw new Error('Inject a server-only administration adapter.');
  const callback = new URL(redirectTo);
  const local=allowLocal===true&&callback.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(callback.hostname);
  if ((callback.protocol !== 'https:' && !local) || callback.username || callback.password || callback.hash || callback.search)
    throw new Error('Configure a fixed trusted HTTPS invitation callback.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw new Error('Invalid administration timeout.');
  return {
    async send(email,{invitationId}={}) {
      if(invitationId!==undefined && !uuid(invitationId))return {kind:'not_sent'};
      const redirect=new URL(callback);
      if(invitationId)redirect.searchParams.set('invitation_id',invitationId);
      try {
        const result = await bounded(() => admin.inviteUserByEmail(email, {redirectTo:redirect.href}), timeoutMs);
        if (!result.error && uuid(result.data?.user?.id)) return {kind:'sent', userId:result.data.user.id};
        // Errors can happen after account creation or dispatch, including existing accounts.
        return {kind:'unknown'};
      } catch { return {kind:'unknown'}; }
    },
    async lookup(userId) {
      if (!uuid(userId)) return null;
      try {
        const result = await bounded(() => admin.getUserById(userId), timeoutMs);
        const user = result.data?.user;
        if (result.error || user?.id !== userId) return null;
        return {id:user.id, email:user.email, confirmed:Boolean(user.email_confirmed_at)};
      } catch { return null; }
    },
  };
}

