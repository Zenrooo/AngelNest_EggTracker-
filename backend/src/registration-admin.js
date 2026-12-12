// Read-only server dependency. No account creation, email lookup, password or key handling.
export function createRegistrationIdentityAdapter(admin,{timeoutMs=5000}={}){
  if(typeof admin?.getUserById!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)
    throw new Error('Configure a server-only identity lookup adapter.');
  return {async lookup(id){
    if(typeof id!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return null;
    let timer;
    try{
      const result=await Promise.race([admin.getUserById(id),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Identity lookup unavailable')),timeoutMs);})]);
      if(result.error?.status===404)return null;
      if(result.error||result.data?.user?.id!==id)throw new Error('Identity lookup unavailable');
      const {email,email_confirmed_at}=result.data.user;
      return {id,email,email_confirmed_at};
    }catch{throw new Error('Identity lookup unavailable');}finally{clearTimeout(timer);}
  }};
}
