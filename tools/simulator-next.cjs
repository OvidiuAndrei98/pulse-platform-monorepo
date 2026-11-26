// Next updates tsconfig/next-env for a custom distDir. Restore those generated
// changes when this separate preview closes, preserving unrelated user edits.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const app=path.resolve(__dirname,'../apps/pulse-app'),config=path.join(app,'tsconfig.json'),envFile=path.join(app,'next-env.d.ts');
const before=fs.readFileSync(config,'utf8'),beforeEnv=fs.existsSync(envFile)?fs.readFileSync(envFile,'utf8'):undefined;
const original=JSON.parse(before),generated=['.next-simulator/types/**/*.ts','.next-simulator/dev/types/**/*.ts'];
process.on('SIGINT',()=>{});
try{
 const result=spawnSync(process.execPath,[path.join(__dirname,'dev-next.cjs'),'--port','8094'],{cwd:app,stdio:'inherit',windowsHide:true,env:{...process.env,SPOTTR_SIMULATOR_NEXT:'1'}});
 if(result.error)throw result.error;process.exitCode=result.status??1;
}finally{
 const current=JSON.parse(fs.readFileSync(config,'utf8'));
 current.include=current.include.filter(item=>!generated.includes(item)||original.include.includes(item));
 fs.writeFileSync(config,JSON.stringify(current)===JSON.stringify(original)?before:JSON.stringify(current,null,2)+'\n');
 if(beforeEnv!==undefined&&fs.existsSync(envFile)){
  const currentEnv=fs.readFileSync(envFile,'utf8'),oldRoute=/import\s+["']([^"']*types\/routes\.d\.ts)["']/.exec(beforeEnv)?.[1];
  if(oldRoute&&currentEnv.includes('.next-simulator/'))fs.writeFileSync(envFile,currentEnv.replace(/(["'])[^"']*\.next-simulator\/(?:dev\/)?types\/routes\.d\.ts\1/,'"'+oldRoute+'"'));
 }
}
