export type DialogOptions={kind:'confirm'|'prompt';message:string;owner:string;title?:string;confirmLabel?:string};
export type PendingDialog=DialogOptions&{resolve:(value:string|null)=>void};
export class AppDialogQueue {
 private pending:PendingDialog[]=[];
 constructor(private notify:(dialog:PendingDialog|null)=>void){}
 request(options:DialogOptions):Promise<string|null>{return new Promise(resolve=>{this.pending.push({...options,resolve});if(this.pending.length===1)this.notify(this.pending[0]);});}
 answer(value:string|null){const current=this.pending.shift();current?.resolve(value);this.notify(this.pending[0]||null);}
 cancelOwner(owner:string){const removed=this.pending.filter(d=>d.owner===owner);this.pending=this.pending.filter(d=>d.owner!==owner);removed.forEach(d=>d.resolve(null));this.notify(this.pending[0]||null);}
 clear(){this.pending.splice(0).forEach(d=>d.resolve(null));this.notify(null);}
}
