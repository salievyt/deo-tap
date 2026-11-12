import {execFileSync} from 'node:child_process';
execFileSync('npm',['run','build'],{cwd:new URL('../client',import.meta.url),stdio:'inherit',env:{...process.env,VITE_HOSTED_SIWC:'1'}});
