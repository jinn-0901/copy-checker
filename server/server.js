const express=require('express');
const cors=require('cors');
const app=express();
app.use(cors({origin:'*'}));
app.use(express.json({limit:'1mb'}));
const PORT=process.env.PORT||10000;
function clean(s){return String(s||'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()}
function normalize(s){return s.toLowerCase().replace(/[^가-힣a-z0-9]/g,'')}
function grams(s,n=2){let x=normalize(s);if(x.length<n)return[x];let out=[];for(let i=0;i<=x.length-n;i++)out.push(x.slice(i,i+n));return out}
function similarity(a,b){const A=new Set(grams(a)),B=new Set(grams(b));let inter=0;A.forEach(g=>{if(B.has(g))inter++});return inter/(A.size+B.size-inter||1)}
function sentences(text){return(text.replace(/\r/g,'').match(/[^.!?。！？\n]+[.!?。！？]?/g)||[]).map(s=>s.trim()).filter(s=>s.length>12)}
async function searchBing(query){
 const url='https://www.bing.com/search?format=rss&q='+encodeURIComponent(query);
 const res=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 CopyCheck/1.0'},signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw new Error('Search provider returned '+res.status);
 const xml=await res.text();
 const items=[...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0,5).map(m=>{
  const block=m[1],get=tag=>{const x=block.match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+tag+'>','i'));return x?clean(x[1].replace(/<!\[CDATA\[|\]\]>/g,'')):''};
  return{title:get('title'),url:get('link'),snippet:get('description')}
 }).filter(x=>x.url&&/^https?:\/\//i.test(x.url));
 return items;
}
app.get('/health',(req,res)=>res.json({ok:true,service:'CopyCheck web search',version:1}));
app.post('/api/search-check',async(req,res)=>{
 try{
  const text=String(req.body?.text||'').trim();
  if(text.length<20)return res.status(400).json({error:'검사할 글을 20자 이상 입력하세요.'});
  const ss=sentences(text).slice(0,8);
  if(!ss.length)return res.status(400).json({error:'검색할 문장을 찾지 못했습니다.'});
  const all=[];
  // Search a few representative sentences concurrently, with modest request volume.
  const queries=ss.slice(0,5).map(s=>s.length>110?s.slice(0,110):s);
  const outcomes=await Promise.allSettled(queries.map(q=>searchBing('"'+q+'"')));
  outcomes.forEach((out,i)=>{if(out.status==='fulfilled')out.value.forEach(item=>all.push({...item,query:queries[i]}))});
  const unique=[...new Map(all.map(x=>[x.url,x])).values()].slice(0,20);
  const results=unique.map(item=>{
   const source=item.title+' '+item.snippet;
   const bestSentence=ss.map(sentence=>({sentence,score:similarity(sentence,source)})).sort((a,b)=>b.score-a.score)[0];
   return {...item,similarity:Math.round(bestSentence.score*100),matchedSentence:bestSentence.sentence};
  }).sort((a,b)=>b.similarity-a.similarity);
  const matches=ss.map(sentence=>({sentence,results:results.filter(r=>r.matchedSentence===sentence).slice(0,3)}));
  res.json({searchedSentences:queries.length,sourceCount:results.length,results,matches,notice:'검색 엔진이 제공한 결과 제목·요약문을 비교합니다. 전체 원문/학술 DB 검색이 아니며 표절 판정이 아닙니다.'});
 }catch(e){console.error(e);res.status(502).json({error:'웹 검색이 일시적으로 실패했습니다. 잠시 후 다시 시도해주세요.'})}
});
app.listen(PORT,()=>console.log('CopyCheck search API listening on '+PORT));
