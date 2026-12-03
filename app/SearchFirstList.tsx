'use client';
import {Children,isValidElement,cloneElement,useId,useState,useEffect,useRef,type ReactNode,type ReactElement,type FormEvent} from 'react';
import './styles/search-first-lists.css';
const PAGE_SIZE=25;
type Props={children?:ReactNode;className?:string;row?:Record<string,unknown>;[key:string]:unknown};
function content(node:ReactNode):string{
 if(typeof node==='string'||typeof node==='number')return String(node);
 if(Array.isArray(node))return node.map(content).join(' ');
 if(!isValidElement<Props>(node))return '';
 const record=(node.props.row||node.props.item||node.props.record||node.props.campus||node.props.account||node.props.entry||node.props.role) as Record<string,unknown>|undefined;return content(node.props.children)||['title','name','code','student_name','subject_name','class_name','first_name','last_name','description','tag_names','prompt','metadata_json','concern','admission_number'].map(k=>String(record?.[k]||'')).join(' ');
}
function rowElement(node:ReactElement<Props>){const cls=node.props.className||'';if(/(?:head|toolbar|caption|actions)/.test(cls))return false;return node.type==='article'||(node.type==='tr'&&!Children.toArray(node.props.children).some(c=>isValidElement(c)&&c.type==='th'))||/(?:^|\s)[\w-]+-row(?:\s|$)/.test(cls)||/(?:^|\s)[\w-]+-(?:card|item|entry|record)(?:\s|$)/.test(cls)||(node.key!==null&&node.type!=='option')||!!(node.props.row||node.props.item||node.props.record||node.props.campus||node.props.account||node.props.entry||node.props.role);}
function select(node:ReactNode,query:string,page:number,counter:{matches:number},depth=0):ReactNode{
 if(Array.isArray(node))return Children.map(node,child=>select(child,query,page,counter,depth+1));
 if(!isValidElement<Props>(node))return node;
 // Column headings and captions describe records. Their React keys must never
 // turn them into searchable rows or consume a place on a results page.
 if(node.type==='thead'||node.type==='tfoot'||node.type==='caption'||node.type==='header'||/(?:^|[ -])(?:head|header|toolbar|caption)(?:$|[ -])/.test(node.props.className||''))return node;
 if(depth>0&&rowElement(node)){
  const haystack=(content(node)+' '+String(node.props['data-search-text']||'')).toLocaleLowerCase().replace(/\s+/g,' ');
  if(!query.split(/\s+/).every(token=>haystack.includes(token)))return null;
  const index=counter.matches++;
  return index>=page*PAGE_SIZE&&index<(page+1)*PAGE_SIZE?node:null;
 }
 return node.props.children?cloneElement(node,{},Children.map(node.props.children,child=>select(child,query,page,counter,depth+1))):node;
}
export default function SearchFirstList({children,label='records',onSearch,live:liveProp=false,browseOnFocus=true,initialBrowse=false,placeholder='Enter a name, title, code or subject…'}:{children:ReactNode;label?:string;live?:boolean;browseOnFocus?:boolean;initialBrowse?:boolean;placeholder?:string;onSearch?:(query:string,signal?:AbortSignal,options?:{browse:boolean})=>Promise<void>}){
 const live=liveProp||browseOnFocus;
 const [opened,setOpened]=useState(initialBrowse);
 const id=useId(),[input,setInput]=useState(''),[query,setQuery]=useState<string|null>(initialBrowse?'':null),[page,setPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),counter={matches:0};
 const searchHandler=useRef(onSearch);
 useEffect(()=>{searchHandler.current=onSearch;},[onSearch]);
 useEffect(()=>{if(!live)return;const q=input.trim().toLocaleLowerCase(),controller=new AbortController();setPage(0);setError('');if(!q&&(!browseOnFocus||!opened)){setQuery(null);setBusy(false);return;}setQuery(browseOnFocus?q:null);setBusy(true);const timer=setTimeout(()=>{void(async()=>{try{await searchHandler.current?.(q,controller.signal,{browse:!q});if(!controller.signal.aborted)setQuery(q);}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Search failed.');}finally{if(!controller.signal.aborted)setBusy(false);}})();},browseOnFocus&&!q?0:120);return()=>{clearTimeout(timer);controller.abort();};},[input,live,browseOnFocus,opened]);
 const result=query!==null?select(children,query,page,counter):null;
 const persistent=isValidElement<Props>(children)?Children.toArray(children.props.children).filter(node=>isValidElement<Props>(node)&&(node.type==='header'||/card-title/.test(node.props.className||''))):[];
 async function search(e:FormEvent){e.preventDefault();const q=input.trim().toLocaleLowerCase();if(live||q.length<2)return;setBusy(true);setError('');try{if(onSearch)await onSearch(q);setPage(0);setQuery(q);}catch(e){setError(e instanceof Error?e.message:'Search failed.');}finally{setBusy(false);}}
 return <section className="search-first-list" aria-label={`Search ${label}`}>{query===null&&persistent.length>0&&isValidElement<Props>(children)?cloneElement(children,{},persistent):null}<form className="search-first-controls" onSubmit={search}><label htmlFor={id}>Search {label}<input id={id} type="search" minLength={browseOnFocus?0:live?1:2} required={!browseOnFocus} onFocus={()=>{if(browseOnFocus)setOpened(true);}} aria-expanded={query!==null} value={input} onChange={e=>{setInput(e.target.value);if(browseOnFocus)setOpened(true);if(!e.target.value.trim()){setQuery(initialBrowse?'':null);setPage(0);}}} placeholder={placeholder}/></label>{!live&&<button type="submit" disabled={busy}>{busy?'Searching…':'Search'}</button>}{input.length>0&&<button type="button" onClick={()=>{setInput('');if(browseOnFocus)setOpened(true);setQuery(initialBrowse?'':null);setPage(0);}}>Clear</button>}</form>{live&&busy&&<p role="status">Searching…</p>}{error&&<p role="alert">{error}</p>}{query===null?<p className="search-first-hint">{browseOnFocus?'Click the search box to browse records, then type to filter.':live?'Start typing to display matching records. Clearing the search hides the list.':'Search to display records. Lists are hidden until you search.'}</p>:<><p role="status">{counter.matches} matching record(s) · showing up to {PAGE_SIZE} per page</p>{result}{!counter.matches&&<p>No matching records. Try a different search.</p>}{counter.matches>PAGE_SIZE&&<nav aria-label="Result pages"><button type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1} of {Math.ceil(counter.matches/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=counter.matches} onClick={()=>setPage(p=>p+1)}>Next</button></nav>}</>}</section>;
}
export {select as selectRecordRows};
