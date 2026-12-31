// Local recipe build only. Never invoked by the stable build.
const fs=require('node:fs'),path=require('node:path');
const [central,modules,dest]=process.argv.slice(2).map(x=>path.resolve(x));
const root=path.dirname(__dirname),tt=fs.existsSync(path.join(root,'meetings.js'));
const esbuild=require(path.join(modules,'esbuild'));
const opt={bundle:true,platform:'browser',target:'es2022',nodePaths:[modules],alias:{central:path.join(central,'src/interop')},define:{'import.meta.env.PROD':'false','process.env.NODE_ENV':'"production"','import.meta.env.BASE_URL':'"./"'},jsx:'automatic'};
fs.mkdirSync(dest,{recursive:true});
let html=fs.readFileSync(path.join(root,'index.html'),'utf8');
if(tt){
  for(const file of ['app.js','engine.js','meetings.js','model.js','storage.js','styles.css','theme','icons','icon.svg','catalog.json','manifest.webmanifest'])
    fs.cpSync(path.join(root,file),path.join(dest,file),{recursive:true});
  html=html.replace('<script src="./pwa.js" defer></script>','');
}else{
  fs.cpSync(path.join(root,'public'),dest,{recursive:true});
  const source=fs.readFileSync(path.join(root,'src/main.tsx'),'utf8').replace('registerPwa();','');
  esbuild.buildSync({...opt,stdin:{contents:source,loader:'tsx',resolveDir:path.join(root,'src')},outfile:path.join(dest,'main.js')});
  html=html.replace('/src/main.tsx','./main.js').replace('</head>','<link rel="stylesheet" href="./main.css"></head>');
}
esbuild.buildSync({...opt,entryPoints:[path.join(__dirname,'client.js')],outfile:path.join(dest,'poules.js')});
fs.copyFileSync(path.join(__dirname,'pool.css'),path.join(dest,'pool.css'));
fs.writeFileSync(path.join(dest,'index.html'),html.replace('</head>','<link rel="stylesheet" href="./pool.css"></head>').replace('</body>','<script defer src="./poules.js"></script></body>'));

