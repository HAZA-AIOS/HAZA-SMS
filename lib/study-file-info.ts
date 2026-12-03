export function studyFileInfo(path:string,title:string,mime?:string){
  const base=path.split("/").at(-1)||"worksheet.pdf";
  let name=base;
  try{name=decodeURIComponent(base);}catch{}
  name=name.replace(/^(worksheet-|teacher-key-)/,"");
  const ext=name.includes(".")?name.slice(name.lastIndexOf(".")).toLowerCase():"";
  const types:Record<string,string>={".pdf":"application/pdf",".doc":"application/msword",".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",".ppt":"application/vnd.ms-powerpoint",".pptx":"application/vnd.openxmlformats-officedocument.presentationml.presentation",".xls":"application/vnd.ms-excel",".xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".gif":"image/gif",".webp":"image/webp",".avif":"image/avif"};
  const type=mime||types[ext]||"application/octet-stream";
  return {name:title+ext,type,preview:type==="application/pdf"||["image/png","image/jpeg","image/gif","image/webp","image/avif"].includes(type)};
}
