const configuredApi=(process.env.NEXT_PUBLIC_API_URL||'http://localhost:4000/api').replace(/\/+$/,'');
const directApi=/\/api$/i.test(configuredApi)?configuredApi:`${configuredApi}/api`;
// Keep production session cookies first-party by routing API calls through Vercel.
export const api=process.env.NODE_ENV==='production'?'/api':directApi;
export async function request(path:string,options:RequestInit={}){
 const headers=new Headers(options.headers);if(!(typeof FormData!=='undefined'&&options.body instanceof FormData)&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');
 const response=await fetch(`${api}${path}`,{...options,headers,cache:'no-store',credentials:'include'});
 if(response.status===401&&typeof window!=='undefined'&&!path.endsWith('/auth/login'))window.location.href='/login';
 if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.message||`Request failed (${response.status})`)}
 return response.status===204?null:response.json();
}
export async function upload(path:string,file:File){const data=new FormData();data.append('file',file);return request(path,{method:'POST',body:data})}
export const money=(value:any)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value||0));
