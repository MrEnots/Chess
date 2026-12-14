import {Chess} from './vendor/chess.js';

export const uci = m => m.from+m.to+(m.promotion||'');
export const fromUci = m => ({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]});
export const keyOf = moves => moves.map(uci).join(' ');
export const winChance = cp => 1/(1+Math.exp(-Math.max(-2500,Math.min(2500,cp))/260));
export const scoreText = score => score == null?'…':score.mate!==null?(score.mate>0?'+':'−')+'M'+Math.abs(score.mate):(score.cp/100>=0?'+':'−')+Math.abs(score.cp/100).toFixed(1);

export class Analyzer {
  constructor(){this.worker=null;this.ready=null;this.job=null;this.closed=false;}
  connect(){
    if(this.ready)return this.ready;
    this.ready=new Promise((resolve,reject)=>{
      try{
        this.worker=new Worker('./vendor/stockfish-19-lite-single.js');
        const timer=setTimeout(()=>{reject(new Error('Engine startup timed out'));this.close()},15000);
        this.worker.onerror=()=>{clearTimeout(timer);reject(new Error('Analysis engine failed'));this.close()};
        this.worker.onmessage=e=>{
          const line=String(e.data);
          if(line==='uciok'){
            this.worker.postMessage('setoption name UCI_LimitStrength value false');
            this.worker.postMessage('setoption name Skill Level value 20');
            this.worker.postMessage('setoption name MultiPV value 2');
            this.worker.postMessage('isready');
          }else if(line==='readyok'){clearTimeout(timer);resolve();}
          else if(this.job)this.job.handle(line);
        };
        this.worker.postMessage('uci');
      }catch(e){reject(e)}
    });
    return this.ready;
  }
  async evaluate(moves,ms=200){
    if(this.closed)throw Error('Cancelled');
    const pos=new Chess();
    for(const m of moves)pos.move(fromUci(uci(m)));
    if(pos.isCheckmate())return {cp:pos.turn()==='w'?-10000:10000,mate:pos.turn()==='w'?-1:1,best:null,pv:[],depth:0};
    if(pos.isDraw())return {cp:0,mate:null,best:null,pv:[],depth:0};
    await this.connect();
    if(this.closed)throw Error('Cancelled');
    if(this.job)throw Error('Analysis busy');
    return new Promise((resolve,reject)=>{
      const sign=pos.turn()==='w'?1:-1;
      let latest=null, second=null;
      const timer=setTimeout(()=>{this.close()},15000);
      this.job={reject:err=>{clearTimeout(timer);reject(err)},handle:line=>{
        if(line.startsWith('info depth ')&&!/\b(?:upperbound|lowerbound)\b/.test(line)){
          const score=line.match(/\bscore (cp|mate) (-?\d+)/), depth=line.match(/\bdepth (\d+)/), pv=line.match(/\bpv (.+)$/);
          if(score&&depth){
            const n=Number(score[2])*sign;
            const current={cp:score[1]==='mate'?Math.sign(n||sign)*10000:n,mate:score[1]==='mate'?n:null,best:null,pv:pv?pv[1].trim().split(/\s+/):[],depth:Number(depth[1])};
            const multi=Number(line.match(/\bmultipv (\d+)/)?.[1]||1);
            if(multi===1)latest=current;else if(multi===2)second=current;
          }
        }else if(line.startsWith('bestmove ')){
          clearTimeout(timer);this.job=null;
          const best=line.split(/\s+/)[1];
          if(latest){latest.second=second&&Math.abs(second.depth-latest.depth)<=1?second.cp:null;latest.best=/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(best)?best:null;resolve(latest)}
          else reject(Error('No engine evaluation received'));
        }
      }};
      this.worker.postMessage('position startpos'+(moves.length?' moves '+keyOf(moves):''));
      this.worker.postMessage('go movetime '+ms);
    });
  }
  close(){
    this.closed=true;this.worker?.terminate();this.worker=null;
    if(this.job){this.job.reject(Error('Analysis cancelled'));this.job=null}
  }
}

export const categories = [
  ['brilliant','!!','Brilliant','#54c5bf'],['great','!','Great','#70aee1'],['best','★','Best','#8fbe63'],['excellent','✓','Excellent','#71b79a'],['good','•','Good','#a3b6a1'],
  ['inaccuracy','?!','Inaccuracy','#e2c36b'],['mistake','?','Mistake','#e89b51'],
  ['miss','×','Missed win','#e17683'],['blunder','??','Blunder','#e26464']
];
export const category = id => categories.find(c=>c[0]===id)||categories[2];
export function classify(before,after,move){
  if(!before||!after||!move)return null;
  const sign=move.color==='w'?1:-1;
  const old=winChance(before.cp*sign),next=winChance(after.cp*sign);
  const loss=Math.max(0,old-next),cpLoss=Math.max(0,(before.cp-after.cp)*sign);
  let type;
  if(before.best===uci(move)||move.san.includes('#')){
    const vals={p:1,n:3,b:3,r:5,q:9,k:0};
    // A deliberately conservative, experimental sacrifice heuristic.
    const sacrifice=loss<.025&&old>.34&&old<.94&&vals[move.piece]>=3&&after.best?.slice(2,4)===move.to&&vals[move.piece]-(vals[move.captured]||0)>=2&&!move.san.includes('#');
    const onlyStrong=before.second!=null&&old-winChance(before.second*sign)>.16&&loss<.035;
    type=sacrifice?'brilliant':onlyStrong?'great':'best';
  }
  else if(loss<.018||cpLoss<=15)type='excellent';
  else if(loss<.045||cpLoss<=35)type='good';
  else if(old>.82&&next<.56&&before.cp*sign>180)type='miss';
  else if(loss<.105)type='inaccuracy';
  else if(loss<.22)type='mistake';
  else type='blunder';
  const accuracy=['brilliant','great','best'].includes(type)?100:Math.max(0,100*Math.exp(-5.5*loss));
  return {type,loss,cpLoss,accuracy,before,after};
}
export function variation(moves,pv=[]){
  const pos=new Chess();for(const m of moves)pos.move(fromUci(uci(m)));
  const san=[];
  for(const m of pv.slice(0,8)){try{const move=pos.move(fromUci(m));san.push(move.san)}catch{break}}
  return san.join(' ');
}
export function encodeGame(moves,human,elo,resigned){
  return btoa(JSON.stringify({v:1,m:moves.map(uci),h:human,e:elo,r:!!resigned})).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export function decodeGame(raw){
  if(!raw||raw.length>40000)throw Error('Invalid shared game');
  const data=JSON.parse(atob(raw.replace(/-/g,'+').replace(/_/g,'/')));
  if(data.v!==1||!['w','b'].includes(data.h)||!Array.isArray(data.m)||data.m.length>1500||!Number.isFinite(data.e)||data.e<250||data.e>3200)throw Error('Invalid shared game');
  const pos=new Chess();
  for(const m of data.m){if(typeof m!=='string'||!(/^[a-h][1-8][a-h][1-8][qrbn]?$/).test(m)||pos.isGameOver())throw Error('Invalid shared move');pos.move(fromUci(m))}
  return {moves:pos.history({verbose:true}),human:data.h,elo:data.e,resigned:data.r===true};
}
