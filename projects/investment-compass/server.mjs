import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {researchDetail} from './research-detail.ts';

const files = new Map([['/', ['index.html','text/html']], ['/research-desk.css',['research-desk.css','text/css']],
  ['/risk-charts.js',['risk-charts.js','text/javascript']], ['/research-desk.js',['research-desk.js','text/javascript']]]);
createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost');
    if (url.pathname === '/api/research/detail') {
      const response = await researchDetail(new Request(url,{method:req.method}));
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(await response.text());
      return;
    }
    const file = files.get(url.pathname);
    if (!file) {res.writeHead(404).end(); return;}
    const body = await readFile(new URL(file[0],import.meta.url));
    res.writeHead(200,{'Content-Type':file[1]+'; charset=utf-8'}).end(body);
  } catch {res.writeHead(500).end('Request failed');}
}).listen(8287,'127.0.0.1',()=>console.log('Investment Compass: http://127.0.0.1:8287'));
