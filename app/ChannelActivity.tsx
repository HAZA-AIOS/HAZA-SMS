"use client";
import {useEffect,useState} from "react";
import SearchFirstList from "./SearchFirstList";

type Activity={total:number;deliveries:{id:string;campus:string;label:string;status:string;created_at:number}[]};
export default function ChannelActivity({channel}:{channel:"email"|"whatsapp"}){
  const [data,setData]=useState<Activity|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    setData(null);setError("");
    fetch("/api/communications/activity?channel="+channel,{cache:"no-store"})
      .then(async response=>{if(!response.ok)throw Error("Delivery history could not be loaded.");return await response.json() as Activity;})
      .then(result=>{if(active)setData(result);})
      .catch(()=>{if(active)setError("Delivery history could not be loaded.");});
    return ()=>{active=false;};
  },[channel]);
  return <section className="communication-card communication-list">
    <header><h2>{channel==="email"?"Email":"WhatsApp"} delivery history</h2><p>All campuses · Select a campus in the dashboard to manage its sender.</p></header>
    {error?<p role="alert">{error}</p>:!data?<p role="status">Loading delivery history…</p>:<>
      <p>{data.total} deliveries</p>
      {data.deliveries.length>0&&<SearchFirstList label="recent deliveries">
        {data.deliveries.map(row=><article key={row.campus+row.id}><strong>{row.label}</strong><p>{row.campus} · {row.status}</p><small>{new Date(row.created_at).toLocaleString()}</small></article>)}
      </SearchFirstList>}
    </>}
  </section>;
}
