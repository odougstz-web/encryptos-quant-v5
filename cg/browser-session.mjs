const version='12.11.0'
export async function openSession(base,key){
 const cdn='https://www.gstatic.com/firebasejs/'+version+'/'
 const [{initializeApp},a]=await Promise.all([import(cdn+'firebase-app.js'),import(cdn+'firebase-auth.js')])
 const app=initializeApp({apiKey:key,databaseURL:base},'encryptos-cg-visual')
 const auth=a.initializeAuth(app,{persistence:[a.browserSessionPersistence,a.inMemoryPersistence]})
 await auth.authStateReady()
 return {
  current:()=>auth.currentUser,
  watch:f=>a.onAuthStateChanged(auth,f),
  login:(email,password)=>a.signInWithEmailAndPassword(auth,email,password),
  logout:()=>a.signOut(auth)
 }
}
