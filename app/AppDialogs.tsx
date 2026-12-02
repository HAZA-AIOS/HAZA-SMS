'use client';
import {createContext,useContext,useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {AppDialogQueue,type PendingDialog,type DialogOptions} from '../lib/app-dialog-queue';
type DialogContext={request:(options:DialogOptions)=>Promise<string|null>;cancelOwner:(owner:string)=>void};
const Context=createContext<DialogContext|null>(null);
export function AppDialogProvider({children}:{children:ReactNode}){
 const [current,setCurrent]=useState<PendingDialog|null>(null),[value,setValue]=useState('');
 const [queue]=useState(()=>new AppDialogQueue(setCurrent));
 const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLTextAreaElement>(null),cancel=useRef<HTMLButtonElement>(null);
 const context=useMemo(()=>({request:(options:DialogOptions)=>queue.request(options),cancelOwner:(owner:string)=>queue.cancelOwner(owner)}),[queue]);
 useEffect(()=>{setValue('');const el=dialog.current;if(!el)return;if(current){if(!el.open)el.showModal();if(current.kind==='prompt')input.current?.focus();else cancel.current?.focus();}else if(el.open)el.close();},[current]);
 useEffect(()=>()=>queue.clear(),[queue]);
 return <Context.Provider value={context}>{children}<dialog ref={dialog} className="app-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="app-dialog-title" aria-describedby="app-dialog-message" onCancel={e=>{e.preventDefault();queue.answer(null);}}><header><h2 id="app-dialog-title">{current?.title||(current?.kind==='prompt'?'Review decision':'Please confirm')}</h2><button type="button" aria-label="Close confirmation" onClick={()=>queue.answer(null)}>×</button></header><form onSubmit={e=>{e.preventDefault();queue.answer(current?.kind==='prompt'?value:'confirmed');}}><p id="app-dialog-message">{current?.message}</p>{current?.kind==='prompt'&&<label>Notes<textarea ref={input} value={value} maxLength={500} rows={4} onChange={e=>setValue(e.target.value)}/></label>}<footer><button type="button" ref={cancel} onClick={()=>queue.answer(null)}>Cancel</button><button type="submit" className="app-dialog-confirm">{current?.confirmLabel||'Confirm'}</button></footer></form></dialog></Context.Provider>;
}
export function useAppDialogs(){const context=useContext(Context),owner=useId();if(!context)throw new Error('AppDialogProvider is required.');useEffect(()=>()=>context.cancelOwner(owner),[context,owner]);return {confirm:async(message:string,options?:{title?:string;confirmLabel?:string})=>(await context.request({kind:'confirm',message,owner,...options}))==='confirmed',prompt:(message:string)=>context.request({kind:'prompt',message,owner})};}
