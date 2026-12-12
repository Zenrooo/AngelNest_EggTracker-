// Bind purchase history to the same verified identity as the profile.
export async function customerPurchases(db, authUserId, customerId) {
  const result = await db.query(`SELECT s.sale_no,s.sale_date::text,s.sale_type,s.total_amount::text
    FROM public.sale s JOIN public.customer_auth_link l USING(customer_id)
    WHERE l.auth_user_id=$1 AND s.customer_id=$2
    ORDER BY s.sale_date DESC,s.sale_no DESC LIMIT 100`, [authUserId, customerId]);
  return result.rows;
}

// Staff onboarding also runs under the identity-link lock (140016). Older
// installations may not have installed customer accounts yet.
export async function hasCustomerAccount(client, userId) {
  const {rows} = await client.query("SELECT to_regclass('public.customer_auth_link') AS installed");
  if (!rows[0]?.installed) return false;
  const link = await client.query('SELECT 1 FROM public.customer_auth_link WHERE auth_user_id=$1', [userId]);
  return link.rows.length > 0;
}
