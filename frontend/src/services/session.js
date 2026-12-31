// Tab-scoped workspace. Provider keys and auth credentials are never serialized.
export function readSession(key){
  try{return JSON.parse(sessionStorage.getItem('riq:'+key))}catch{return null}
}
export function writeSession(key,value){
  try{
    if(value==null) sessionStorage.removeItem('riq:'+key);
    else sessionStorage.setItem('riq:'+key,JSON.stringify(value));
  }catch{ /* Work remains in memory when browser storage is unavailable. */ }
}
export function clearWorkspace(){
  try{
    for(const key of Object.keys(sessionStorage)) if(key.startsWith('riq:')) sessionStorage.removeItem(key);
  }catch{}
}
