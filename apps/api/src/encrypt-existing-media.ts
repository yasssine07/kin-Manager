import { promises as fs } from 'fs';
import * as path from 'path';
import { config as loadEnvironment } from 'dotenv';
import { assertMediaEncryptionKey, decryptMedia, encryptMedia, isEncryptedMedia } from './media-encryption';

loadEnvironment({path:process.env.DOTENV_CONFIG_PATH||path.resolve(__dirname,'../../../.env')});

async function visit(directory:string,state:{converted:number;skipped:number;bytes:number}):Promise<void>{
  let entries;
  try{entries=await fs.readdir(directory,{withFileTypes:true});}catch(error:any){if(error.code==='ENOENT')return;throw error;}
  for(const entry of entries){
    const location=path.join(directory,entry.name);
    if(entry.isDirectory()){await visit(location,state);continue;}
    if(!entry.isFile())continue;
    const source=await fs.readFile(location);
    if(isEncryptedMedia(source)){decryptMedia(source);state.skipped++;continue;}
    const encrypted=encryptMedia(source),temporary=`${location}.encrypting`;
    await fs.writeFile(temporary,encrypted,{flag:'wx'});
    try{await fs.rename(temporary,location);state.converted++;state.bytes+=source.length;}
    catch(error){await fs.rm(temporary,{force:true});throw error;}
  }
}

async function main(){
  assertMediaEncryptionKey();
  const state={converted:0,skipped:0,bytes:0};
  const workingDirectory=process.cwd();
  const projectRoot=path.basename(workingDirectory)==='api'&&path.basename(path.dirname(workingDirectory))==='apps'?path.resolve(workingDirectory,'../..'):workingDirectory;
  await visit(path.join(projectRoot,'uploads'),state);
  process.stdout.write(`Encrypted ${state.converted} legacy files (${state.bytes} plaintext bytes); ${state.skipped} were already encrypted.\n`);
}

main().catch(error=>{process.stderr.write(`Media encryption migration failed: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;});
