/** Search names and identifiers without changing any person's stored identity. */
export function normalizeAccessSearch(value:unknown){
 return String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/\bahmed\b/g,'ahmad').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
}
export function accessSearchMatches(query:string,values:unknown[]){
 const q=normalizeAccessSearch(query);if(!q)return false;
 const text=normalizeAccessSearch(values.filter(Boolean).join(' '));
 return q.split(' ').every(token=>text.includes(token))||text.replaceAll(' ','').includes(q.replaceAll(' ',''));
}
export function possibleAccessNameMatch(query:string,name:string){
 const words=normalizeAccessSearch(query).split(' ');if(words.length<2||words[0].length<3)return false;
 return normalizeAccessSearch(name).split(' ').some(word=>word.startsWith(words[0]));
}
