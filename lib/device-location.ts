export function currentAttendanceLocation():Promise<{latitude:number;longitude:number;accuracy:number;timestamp:number}>{
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation){reject(new Error('Location access is unavailable. Open the school site in your device browser.'));return;}
  navigator.geolocation.getCurrentPosition(p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,timestamp:p.timestamp}),error=>reject(new Error(error.code===1?'Location permission is blocked. Allow Location in this site’s browser settings, then retry.':'Could not get an accurate location. Enable device Location, move near an open area and retry.')),{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 });
}
