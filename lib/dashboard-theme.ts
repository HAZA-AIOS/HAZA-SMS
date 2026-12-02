export const dashboardThemes=['dark','original-mint','system'] as const;
export type DashboardTheme=typeof dashboardThemes[number];
export function isDashboardTheme(v:unknown):v is DashboardTheme{return typeof v==='string'&&(dashboardThemes as readonly string[]).includes(v);}
export function resolveDashboardTheme(t:DashboardTheme,dark:boolean):'dark'|'original-mint'{return t==='system'?(dark?'dark':'original-mint'):t;}
export function dashboardThemeCacheKey(userId:string){return 'haza:appearance:v1:'+userId;}
export function dashboardThemeBootstrap(t:DashboardTheme){return `(()=>{const r=document.currentScript?.parentElement;if(r)r.dataset.dashboardTheme=${JSON.stringify(t)}==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'original-mint'):${JSON.stringify(t)};})();`;}
