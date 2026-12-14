const http=require("http"),fs=require("fs"),path=require("path"),{execSync}=require("child_process");
const REPO="C:\\Users\\HD\\adventure-retail";
function getStatus(){const d={model:"down"};try{execSync('powershell -c "Get-NetTCPConnection -LocalPort 3425 -State Listen -EA Stop"',{timeout:3000});d.model="ok"}catch{}return d}
const server=http.createServer((req,res)=>{
  if(req.url==="/api/status"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(getStatus()));}
  else if(req.url==="/api/run"&&req.method==="POST"){let body="";req.on("data",c=>body+=c);req.on("end",()=>{
    try{const{engine,task}=JSON.parse(body);const piCli="C:\\Users\\HD\\.pi\\agent\\bin\\pi.ps1";
    const cmd=`powershell -NoProfile -Command "& '${piCli}' -a -t read --no-session --thinking low -p '${task.replace(/'/g,"''")}'"`;
    const r=execSync(cmd,{encoding:"utf8",timeout:60000,cwd:REPO});
    res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({result:r}));}
    catch(e){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({error:e.message?.substring(0,500)||"failed"}));}
  });}
  else{const f=path.join(REPO,"desktop","chat.html");if(fs.existsSync(f)){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});res.end(fs.readFileSync(f));}else{res.writeHead(404);res.end("not found");}}
});
server.listen(8904,()=>console.log("Chat UI at http://localhost:8904"));