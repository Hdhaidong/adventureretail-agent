const http=require("http"),fs=require("fs"),path=require("path"),{execSync}=require("child_process");
const REPO="C:\\Users\\HD\\adventure-retail";
function getStatus(){const d={};try{d.pi=fs.readFileSync("D:\\AppMigrated\\pi\\agent\\install\\current-version","utf8").trim()}catch{d.pi="?"}
d.model="down";try{execSync('powershell -c "Get-NetTCPConnection -LocalPort 3425 -State Listen -EA Stop"',{timeout:3000});d.model="ok"}catch{}
try{const l=fs.readFileSync("C:\\Users\\HD\\.dsh\\skills\\adventure-retail\\capability-ledger.md","utf8");const m=[...l.matchAll(/(\d+)\s*个已可运行/g)];d.skills=m.length?m[m.length-1][1]:"?"}catch{d.skills="?"}
d.mounted=[];try{d.mounted=require("fs").readdirSync(require("path").join(REPO,".pi","skills"),{withFileTypes:true}).filter(f=>f.isDirectory()).map(f=>f.name)}catch{}
try{d.git=execSync(`git -C "${REPO}" log --oneline -1`,{encoding:"utf8"}).trim()}catch{d.git=""}
return d}
const server=http.createServer((req,res)=>{
  if(req.url==="/api/status"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(getStatus()));}
  else{const f=path.join(REPO,"desktop","ar-dashboard.html");if(fs.existsSync(f)){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});res.end(fs.readFileSync(f));}else{res.writeHead(404);res.end("not found");}}
});
server.listen(8903,()=>console.log("Dashboard at http://localhost:8903"));