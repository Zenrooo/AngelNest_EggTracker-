export function resolveApiBase(value,staging=false){
  if(!value){if(staging)throw new Error('VITE_API_BASE_URL is required for staging.');return '';}
  let url;try{url=new URL(value);}catch{throw new Error('VITE_API_BASE_URL must be a valid HTTPS origin.');}
  if(url.protocol!=='https:'||url.origin!==value||url.username||url.password||url.hostname==='localhost'||url.hostname==='[::1]'||/^127\./.test(url.hostname))
    throw new Error('VITE_API_BASE_URL must be an HTTPS origin without a path or localhost.');
  return url.origin;
}
export const apiBase=resolveApiBase(import.meta.env?.VITE_API_BASE_URL,import.meta.env?.MODE==='staging');
