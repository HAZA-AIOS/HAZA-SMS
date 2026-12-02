export async function verifyEmailWebhook(raw:string,headers:Headers,secret:string,now=Date.now()){
 const id=headers.get('svix-id'),stamp=headers.get('svix-timestamp'),signature=headers.get('svix-signature');
 if(!id||!stamp||!signature||!/^\d+$/.test(stamp)||Math.abs(now/1000-Number(stamp))>300)return false;
 try{
 const bytes=Uint8Array.from(atob(secret.replace(/^whsec_/,'')),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const data=new TextEncoder().encode(`${id}.${stamp}.${raw}`);
 for(const part of signature.split(' ')){const [version,sig]=part.split(',');if(version==='v1'&&sig&&await crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(sig),c=>c.charCodeAt(0)),data))return true;}
 }catch{return false;}return false;
}
