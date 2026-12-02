'use client';
import Link from "next/link";
import {useEffect,useState} from 'react';
import BiometricsPanel from '../BiometricsPanel';
export default function DeviceAttendance(){
 const [message,setMessage]=useState('Checking staff device registration…');
 const [ready,setReady]=useState(false);
 useEffect(()=>{let active=true;async function register(){
  const fragment=new URLSearchParams(location.hash.slice(1));
  const incoming=fragment.get('enroll');
  if(incoming){sessionStorage.setItem('haza-device-invite',incoming);history.replaceState(null,'','/attendance-device');}
  const token=sessionStorage.getItem('haza-device-invite');
  const identifier=localStorage.getItem('haza-biometric-device')||crypto.randomUUID();localStorage.setItem('haza-biometric-device',identifier);
  if(!token){setReady(true);return;}
  const response=await fetch('/api/biometrics/device-enrollment',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'redeem',token,deviceIdentifier:identifier})});
  const result=await response.json();if(!active)return;
  if(response.ok){sessionStorage.removeItem('haza-device-invite');setMessage(result.message);setReady(true);}else setMessage(result.error||'Registration could not finish.');
 }register().catch(()=>active&&setMessage('Connection failed. Refresh this page to retry registration.'));return()=>{active=false;};},[]);
 return <main className="min-h-screen bg-[#0d0b20] p-4 text-white"><header className="mb-5 flex flex-wrap items-center justify-between gap-4"><h1 className="text-xl font-bold">My attendance device</h1><Link href="/?portal=dashboard">Dashboard</Link></header><p role="status">{message}</p>{!ready&&<p className="my-5"><a href="/login" onClick={()=>sessionStorage.setItem('haza-device-return','1')}>Sign in with your staff account</a> · After signing in, reopen <a href="/attendance-device">My attendance device</a>.</p>}{ready&&<BiometricsPanel/>}</main>;
}
