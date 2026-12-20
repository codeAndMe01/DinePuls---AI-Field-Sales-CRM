import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
export default defineConfig({plugins:[react(),{name:'offline-shell',closeBundle(){
 const assets=readdirSync('dist/assets').map(a=>'/assets/'+a);
 const version=createHash('sha256').update(assets.join(',')+readFileSync('public/sw.js','utf8')).digest('hex').slice(0,12);
 const sw=readFileSync('public/sw.js','utf8').replace('fieldvoice-dev','fieldvoice-'+version).replace("'/icon-512.png'];","'/icon-512.png', "+assets.map(a=>JSON.stringify(a)).join(',')+"];");
 writeFileSync('dist/sw.js',sw);
}}],server:{host:'0.0.0.0'}})
