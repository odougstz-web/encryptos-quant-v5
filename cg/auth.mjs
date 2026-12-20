export async function login(key,email,password){
 const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(key),{
 method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true}),redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error('Login recusado')
 const {idToken}=await r.json()
 if(!idToken)throw Error('Sem token')
 return idToken
}
export function url(base,path,token){
 if(!/^https:\/\/[a-z0-9-]+(?:\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)\/?$/.test(base))throw Error('URL inválida')
 return new URL('/cg_v1/'+path+'.json?auth='+encodeURIComponent(token),base)
}
