const http = require("http");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const REPO = "C:\\Users\\HD\\adventure-retail";
const PI_CLI = "C:\\Users\\HD\\.pi\\agent\\bin\\pi.ps1";
function getStatus(){
  const d = {};
  try { d.pi = fs.readFileSync("D:\\AppMigrated\\pi\\agent\\install\\current-version","utf8").trim(); } catch { d.pi = "?"; }
  d.model = "down";
  try { execSync('powershell -c "Get-NetTCPConnection -LocalPort 3425 -State Listen -EA Stop"',{timeout:3000}); d.model = "ok"; } catch {}
  d.mounted = [];
  try { d.mounted = fs.readdirSync(path.join(REPO,".pi","skills"),{withFileTypes:true}).filter(f=>f.isDirectory()).map(f=>f.name); } catch {}
  try { d.git = execSync(`git -C "${REPO}" log --oneline -1`,{encoding:"utf8"}).trim(); } catch { d.git = ""; }
  return d;
}
const server = http.createServer((req,res)=>{
  if(req.url==="/api/status"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(getStatus()));}
  else if(req.url==="/api/run"&&req.method==="POST"){
    let body="";req.on("data",c=>body+=c);req.on("end",()=>{
      try{const{engine,task}=JSON.parse(body);const tools=engine==="L1"?"read":"read,edit,write";
      const extra=engine==="L1"?"--no-session --thinking low":`--session-dir "${path.join(REPO,".pi","sessions")}" --thinking high`;
      const cmd=`powershell -NoProfile -Command "& '${PI_CLI}' -a -t ${tools} ${extra} -p '${task.replace(/'/g,"''")}'"`;
      const r=execSync(cmd,{encoding:"utf8",timeout:60000,cwd:REPO});
      res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({result:r}));}
      catch(e){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({error:e.message?.substring(0,500)}));}
    });
  } else {
    const f = path.join(REPO,"desktop","panel-ui.html");
    if(fs.existsSync(f)){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});res.end(fs.readFileSync(f));}
    else{res.writeHead(404);res.end("panel-ui.html not found");}
  }
});
server.listen(8902,()=>console.log("Multi-tab panel at http://localhost:8902"));