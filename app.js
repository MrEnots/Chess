import { Chess } from './vendor/chess.js';
import {Analyzer,uci,fromUci,keyOf,winChance,scoreText,classify,categories,category,variation,encodeGame,decodeGame,explainMove} from './analysis.js';

const $ = id => document.getElementById(id);
const game = new Chess();
const files = 'abcdefgh';
const pieceNames = { p:'pawn', n:'knight', b:'bishop', r:'rook', q:'queen', k:'king' };
const values = { p:1, n:3, b:3, r:5, q:9, k:0 };
const other = c => c === 'w' ? 'b' : 'w';
const sideName = c => c === 'w' ? 'White' : 'Black';
const asset = (c,p) => 'assets/pieces/'+c+p+'.png';
let choice='w', human='w', orientation='w', selected=null, pending=null, thinking=false, resigned=false;
let worker=null, engineReady=false, engineFailed=false, timeout=null, delay=null, token=0, currentElo=1200;
let dragging=null, suppressClick=false;
const history = () => game.history({verbose:true});
const elo = () => Number($('elo').value);
let reviewing=false, shared=false, replayIndex=0, showBest=false;
let analyzer=new Analyzer(), analysisEpoch=0, analysisRunning=false, analysisFailed=false;
const liveScores=new Map(), reviewScores=new Map();
function viewedMoves(){return reviewing?history().slice(0,Math.max(0,replayIndex-(showBest?1:0))):history()}
function viewedGame(){if(!reviewing)return game;const pos=new Chess();for(const m of viewedMoves())pos.move(fromUci(uci(m)));return pos}
function scoreAt(moves,i){const key=keyOf(moves.slice(0,i));return reviewScores.get(key)||liveScores.get(key)}
function ratingAt(moves,i){return i>0?classify(scoreAt(moves,i-1),scoreAt(moves,i),moves[i-1]):null}
function iconFor(rating){const [,,label,color]=category(rating.type);const el=document.createElement('span');el.className='quality-icon';el.style.setProperty('--quality',color);el.textContent=category(rating.type)[1];el.title=label;el.setAttribute('aria-label',label);return el}
function wantsAnalysis(){return reviewing||$('show-eval').checked||$('show-quality').checked}
function resetAnalysis(clear=true){analysisEpoch++;analyzer.close();analyzer=new Analyzer();analysisRunning=false;analysisFailed=false;if(clear){liveScores.clear();reviewScores.clear()}}
function updateEval(){
  const moves=history(), index=viewedMoves().length;
  const score=scoreAt(moves,index);
  const bar=$('eval-bar');bar.hidden=!reviewing&&!$('show-eval').checked;
  bar.classList.toggle('flipped',orientation==='b');
  const share=score?winChance(score.cp):.5;
  $('eval-fill').style.height=(100*(orientation==='w'?share:1-share)).toFixed(1)+'%';
  const bottom=orientation==='w'?share>=.5:share<=.5;
  const label=$('eval-label');label.textContent=scoreText(score);label.classList.toggle('top',!bottom);
  label.classList.toggle('on-light',share>=.5);label.classList.toggle('on-dark',share<.5);
  bar.setAttribute('aria-label',score?('Position evaluation: '+scoreText(score)+' from White’s perspective'):'Position evaluation pending');
}
function appendExplanation(root,explanation){
  root.replaceChildren();
  if(!explanation)return;
  for(const [label,body] of [
    ['Better move',explanation.recommendation],
    ['Why',explanation.reason],
    ['Evaluation',explanation.evaluation],
    ['Recommended line',explanation.bestLine],
    ['Played line',explanation.playedLine]
  ]){
    if(!body)continue;
    const row=document.createElement('div');row.className='explanation-row';
    const title=document.createElement('strong');title.textContent=label;
    const text=document.createElement('span');text.textContent=body;
    row.append(title,text);root.append(row);
  }
}
function renderLiveMiss(){
  const panel=$('live-miss'),moves=history();
  const index=moves.findLastIndex(m=>m.color===human);
  const rating=index>=0?ratingAt(moves,index+1):null;
  const feedback=!reviewing&&!shared&&$('show-quality').checked&&rating?.type==='miss'?explainMove(moves.slice(0,index),moves[index],rating):null;
  panel.hidden=!feedback;
  if(!feedback)return;
  const title=$('live-miss-title');title.replaceChildren(iconFor(rating),document.createTextNode('Missed win · '+moves[index].san));
  appendExplanation($('live-miss-body'),feedback);
}
function updateBoardQuality(){
  document.querySelectorAll('#board .quality-icon').forEach(e=>e.remove());
  if((reviewing||$('show-quality').checked)&&!showBest){
    const moves=history(),i=viewedMoves().length,rating=ratingAt(moves,i);
    if(rating){document.querySelector('[data-square="'+moves[i-1].to+'"]')?.append(iconFor(rating))}
  }
  updateEval();renderLiveMiss();
}
async function runAnalysis(){
  if(analysisRunning||analysisFailed||!wantsAnalysis())return;
  analysisRunning=true;
  const epoch=analysisEpoch, engine=analyzer;
  try{
    while(epoch===analysisEpoch&&wantsAnalysis()){
      const moves=history(), n=moves.length, cache=reviewing?reviewScores:liveScores;
      // Prioritize the current position for the live bar, then backfill move ratings.
      const order=reviewing?[...new Set([replayIndex,Math.max(0,replayIndex-1),...Array(n+1).keys()])]:[n,...Array.from({length:n},(_,i)=>n-1-i)];
      const i=order.find(i=>!cache.has(keyOf(moves.slice(0,i)))&&(!reviewing?!reviewScores.has(keyOf(moves.slice(0,i))):true));
      if(i===undefined)break;
      const path=moves.slice(0,i);
      const score=await engine.evaluate(path,reviewing?420:170);
      if(epoch!==analysisEpoch)return;
      cache.set(keyOf(path),score);
      updateBoardQuality();renderHistory();if(reviewing)renderReview();
    }
  }catch(e){if(epoch===analysisEpoch){analysisFailed=true;updateEval();if(reviewing)renderReview();else $('eval-bar').title='Analysis unavailable'}}
  finally{if(epoch===analysisEpoch)analysisRunning=false}
}

function img(c,p,cls='') {
  const el=document.createElement('img'); el.src=asset(c,p); el.alt=''; el.className=cls; el.draggable=false; return el;
}
function updateRating() {
  const n=elo();
  const tiers=[
    [550,'Beginner','Learning the rules, with frequent mistakes.'],
    [950,'Novice','Finds some good moves but misses tactics.'],
    [1450,'Intermediate','Develops pieces and spots basic tactics.'],
    [1900,'Advanced','Stronger calculations and fewer oversights.'],
    [2400,'Expert','Consistent tactical and positional play.'],
    [2800,'Master','Deep calculations and very few mistakes.'],
    [Infinity,'Elite','Near full-strength engine play.']
  ];
  const [,tier,note]=tiers.find(([max])=>n<max);
  $('elo-number').textContent=n;
  $('elo-tier').textContent=tier;
  $('difficulty-note').textContent=note;
  $('elo').style.setProperty('--pct',100*(n-250)/2950+'%');
  $('elo').setAttribute('aria-valuetext',n+' estimated Elo, '+tier);
  renderPlayers();
}
function renderPlayers(){
  for (const [id,c] of [['top-player',other(orientation)],['bottom-player',orientation]]){
    const root=$(id); root.replaceChildren();
    const avatar=document.createElement('div');avatar.className='avatar';avatar.append(img(c,'k'));
    const info=document.createElement('div');
    const title=document.createElement('div');title.className='player-name';title.textContent=c===human?(shared?'Player':'You'):'Chess Bot';
    const sub=document.createElement('div');sub.className='player-sub';sub.textContent=c===human?sideName(c):sideName(c)+' • '+elo()+' Elo';
    info.append(title,sub);
    const captures=document.createElement('div');captures.className='captured';
    const own=viewedMoves().filter(m=>m.color===c&&m.captured).map(m=>m.captured).sort((a,b)=>values[a]-values[b]);
    const opposing=viewedMoves().filter(m=>m.color!==c&&m.captured).map(m=>m.captured);
    for(const p of own)captures.append(img(other(c),p));
    const delta=own.reduce((v,p)=>v+values[p],0)-opposing.reduce((v,p)=>v+values[p],0);
    if(delta>0){const d=document.createElement('span');d.className='advantage';d.textContent='+'+delta;captures.append(d)}
    root.append(avatar,info,captures);
  }
}
function renderBoard(focusSquare){
  const board=$('board'), view=viewedGame(), last=viewedMoves().at(-1);
  const legal=!reviewing&&selected ? game.moves({square:selected,verbose:true}):[];
  const ended=game.isGameOver()||resigned||reviewing||shared;
  const suggested=showBest?scoreAt(history(),replayIndex-1)?.best:null;
  board.replaceChildren();
  for(let r=0;r<8;r++)for(let f=0;f<8;f++){
    const rank=orientation==='w'?8-r:r+1;
    const file=orientation==='w'?files[f]:files[7-f];
    const square=file+rank, p=view.get(square);
    let cell=document.createElement('button');cell.type='button';cell.dataset.square=square;
    cell.className='square '+((files.indexOf(file)+rank)%2===0?'light':'dark');
    cell.setAttribute('aria-label',square+(p?', '+sideName(p.color)+' '+pieceNames[p.type]:''));
    cell.setAttribute('aria-pressed',String(square===selected));
    if(last&&(square===last.from||square===last.to))cell.classList.add('last');
    if(square===selected)cell.classList.add('selected');
    if(p?.type==='k'&&p.color===view.turn()&&view.isCheck())cell.classList.add('checked');
    if(legal.some(m=>m.to===square))cell.classList.add('legal',...(p?['capture']:[]));
    if(p){cell.append(img(p.color,p.type,'piece'));if(!ended&&!thinking&&p.color===human&&game.turn()===human){cell.classList.add('can-drag');cell.draggable=true}}
    if(suggested?.slice(0,2)===square)cell.classList.add('best-from');if(suggested?.slice(2,4)===square)cell.classList.add('best-target');
    if(f===0){const label=document.createElement('span');label.className='coord rank';label.textContent=rank;cell.append(label)}
    if(r===7){const label=document.createElement('span');label.className='coord file';label.textContent=file;cell.append(label)}
    board.append(cell);
  }
  updateBoardQuality();
  if(focusSquare)board.querySelector('[data-square="'+focusSquare+'"]')?.focus({preventScroll:true});
}
function outcome(){
  if(resigned)return [shared?'Player resigned':'You resigned','The bot wins.'];
  if(game.isCheckmate())return game.turn()===human?['Checkmate — bot wins','Start another game to try again.']:['Checkmate — you win!','Well played.'];
  if(game.isStalemate())return ['Draw — stalemate','No legal moves, but no check.'];
  if(game.isThreefoldRepetition())return ['Draw — repetition','The same position occurred three times.'];
  if(game.isInsufficientMaterial())return ['Draw — insufficient material','Neither side can force checkmate.'];
  if(game.isDraw())return ['Draw — fifty-move rule','No pawn move or capture for fifty moves.'];
  return null;
}
function renderHistory(){
  const moves=history(), list=$('moves'), scroll=list.scrollTop;list.replaceChildren();
  if(!moves.length){const empty=document.createElement('p');empty.className='empty';empty.textContent='Moves will appear here.';list.append(empty)}
  for(let i=0;i<moves.length;i+=2){
    const row=document.createElement('div');row.className='move-row';
    const number=document.createElement('span');number.textContent=i/2+1;number.className='move-index';row.append(number);
    for(let j=i;j<=i+1;j++){
      const move=moves[j];const cell=document.createElement('button');cell.className='move-cell';cell.textContent=move?.san||'—';cell.disabled=!move||!reviewing;
      if(reviewing&&j+1===replayIndex)cell.classList.add('active');
      const r=ratingAt(moves,j+1);if(move&&(reviewing||$('show-quality').checked)&&r)cell.append(iconFor(r));
      if(move)cell.onclick=()=>goTo(j+1);
      row.append(cell);
    }
    list.append(row);
  }
  list.scrollTop=reviewing?scroll:list.scrollHeight;
  $('move-count').textContent=moves.length+' '+(moves.length===1?'move':'moves');
}
function render(focusSquare){
  renderBoard(focusSquare);renderPlayers();renderHistory();
  const moves=history(),result=outcome();
  const status=result?.[0]??(shared?'Shared game':thinking?'Bot is thinking…':game.isCheck()?'Your king is in check':'Your turn');
  const detail=result?.[1]??(shared?'Replay the recorded moves.':thinking?'Calculating a move at ≈'+currentElo+' Elo':engineFailed?'Engine unavailable — simplified fallback active.':sideName(human)+' to move');
  $('status').textContent=status;$('status-detail').textContent=detail;
  $('status-dot').classList.toggle('thinking',thinking&&!result);
  $('undo').disabled=reviewing||shared||!moves.some(m=>m.color===human);
  $('resign').disabled=!!result||shared||reviewing;
  $('review').hidden=reviewing||(!result&&!shared);
  $('replay-controls').hidden=!reviewing;
  $('review-panel').hidden=!reviewing;
  $('analysis-detail').hidden=!reviewing;
  $('history-heading').textContent=reviewing?'GAME MOVES':'LIVE GAME';
  document.querySelector('.arena').classList.toggle('reviewing',reviewing);
  document.querySelector('.intro h1').textContent=reviewing?'Review the game.':'Play the bot.';
  document.querySelector('.intro p:not(.eyebrow)').textContent=reviewing?'Replay each move and see the engine’s analysis.':'Choose your side. Set the challenge. Make your move.';
  document.querySelector('.sidebar').classList.toggle('reviewing',reviewing);
  $('board-frame').classList.toggle('reviewing',reviewing);
  if(reviewing)renderReview();
  runAnalysis();
}
function hidePromotion(){pending=null;$('promotion').hidden=true}
function play(from,to,promotion){
  try{const move=game.move({from,to,promotion});if(!move)return false;selected=null;hidePromotion();render(to);if(!game.isGameOver())scheduleBot();return true}catch{return false}
}
function attempt(from,to){
  const legal=game.moves({square:from,verbose:true}).filter(m=>m.to===to);
  if(!legal.length)return false;
  if(legal.some(m=>m.promotion)){
    pending={from,to};$('promotion').hidden=false;
    const options=$('promotion-options');options.replaceChildren();
    for(const p of ['q','r','b','n']){const button=document.createElement('button');button.setAttribute('aria-label','Promote to '+pieceNames[p]);button.append(img(human,p));button.onclick=()=>play(from,to,p);options.append(button)}
    options.firstChild.focus();return true;
  }
  return play(from,to);
}
function selectSquare(square){
  if(reviewing||shared||game.isGameOver()||resigned||thinking||game.turn()!==human||pending)return;
  if(selected&&selected!==square&&attempt(selected,square))return;
  const p=game.get(square);
  selected=selected===square?null:p?.color===human?square:null;
  renderBoard(square);
}
$('board').addEventListener('click',e=>{const cell=e.target.closest('[data-square]');if(cell&&!suppressClick)selectSquare(cell.dataset.square)});
$('board').addEventListener('keydown',e=>{
  const cell=e.target.closest('[data-square]');if(!cell)return;const i=Array.from($('board').children).indexOf(cell);
  const step={ArrowUp:-8,ArrowDown:8,ArrowLeft:-1,ArrowRight:1}[e.key];
  if(step){e.preventDefault();$('board').children[Math.max(0,Math.min(63,i+step))]?.focus()}
});
$('board').addEventListener('dragstart',e=>{const cell=e.target.closest('[data-square]');if(!cell?.draggable){e.preventDefault();return}dragging=cell.dataset.square;e.dataTransfer.setData('text/plain',dragging);e.dataTransfer.effectAllowed='move'});
$('board').addEventListener('dragover',e=>{if(dragging)e.preventDefault()});
$('board').addEventListener('drop',e=>{e.preventDefault();const cell=e.target.closest('[data-square]');if(!reviewing&&!shared&&dragging&&cell&&!thinking&&!pending&&!resigned&&game.turn()===human){selected=dragging;attempt(dragging,cell.dataset.square);suppressClick=true;setTimeout(()=>suppressClick=false,100)}dragging=null;if(!pending)renderBoard()});
$('board').addEventListener('dragend',()=>{dragging=null});
$('cancel-promotion').onclick=()=>{hidePromotion();renderBoard(selected)};
function cancelBot(){
  token++;clearTimeout(timeout);clearTimeout(delay);thinking=false;worker?.terminate();worker=null;engineReady=false;engineFailed=false;
}
function eligible(id){return id===token&&thinking&&!resigned&&!game.isGameOver()&&game.turn()!==human}
function fallback(){
  const moves=game.moves({verbose:true});if(!moves.length)return null;
  // A weak move generator used only for deliberate beginner errors or as a fallback.
  const scored=moves.map(m=>{
    const capture=m.captured?values[m.captured]:0;
    const center=3.5-Math.abs(files.indexOf(m.to[0])-3.5)+3.5-Math.abs(Number(m.to[1])-4.5);
    return {m,score:Math.random()*3.5+capture*.65+center*.12+(m.promotion?4:0)+(m.san.includes('#')?100:0)};
  }).sort((a,b)=>b.score-a.score);
  return scored[0].m;
}
function finishBot(id,move){
  if(!eligible(id))return;
  clearTimeout(timeout);thinking=false;
  try{if(!move||!game.move(move))throw new Error('Illegal engine move')}catch{const alt=fallback();if(alt)game.move(alt)}
  selected=null;render();
}
function engineFallback(id){
  if(!eligible(id))return;
  worker?.terminate();worker=null;engineReady=false;engineFailed=true;
  finishBot(id,fallback());
}
function scheduleBot(){
  if(game.isGameOver()||resigned||game.turn()===human)return;
  const id=++token;currentElo=elo();thinking=true;render();
  delay=setTimeout(()=>{
    if(!eligible(id))return;
    // Below Stockfish's supported Elo range, increasingly frequent human-like errors
    // soften its 1320-Elo setting. The displayed values are intentionally approximate.
    const errorChance=currentElo<1320?Math.pow((1320-currentElo)/1070,1.35)*.91:0;
    if(Math.random()<errorChance){finishBot(id,fallback());return}
    if(engineFailed){engineFallback(id);return}
    function search(){
      if(!eligible(id))return;
      const n=currentElo;
      worker.postMessage('setoption name UCI_LimitStrength value '+(n<3200?'true':'false'));
      worker.postMessage('setoption name UCI_Elo value '+Math.max(1320,Math.min(3190,n)));
      worker.postMessage('position startpos'+(history().length?' moves '+history().map(m=>m.from+m.to+(m.promotion||'')).join(' '):''));
      worker.postMessage('go movetime '+Math.round(220+Math.max(0,n-1000)*.53));
    }
    function handle(e){
      if(!eligible(id))return;
      const line=String(e.data);
      if(line==='uciok'){worker.postMessage('isready')}
      else if(line==='readyok'){engineReady=true;search()}
      else if(line.startsWith('bestmove ')){
        const mv=line.split(/\s+/)[1];
        finishBot(id,{from:mv.slice(0,2),to:mv.slice(2,4),promotion:mv[4]});
      }
    }
    try{
      if(!worker){worker=new Worker('./vendor/stockfish-19-lite-single.js');worker.onmessage=handle;worker.onerror=()=>engineFallback(id);worker.postMessage('uci')}
      else{worker.onmessage=handle;worker.onerror=()=>engineFallback(id);if(engineReady)search();else worker.postMessage('uci')}
      timeout=setTimeout(()=>engineFallback(id),16000);
    }catch{engineFallback(id)}
  },250);
}
function start(){
  cancelBot();resetAnalysis();reviewing=false;shared=false;showBest=false;replayIndex=0;if(location.hash.startsWith('#game='))window.history.replaceState(null,'',location.pathname+location.search);game.reset();human=choice==='random'?(Math.random()<.5?'w':'b'):choice;orientation=human;
  selected=null;resigned=false;hidePromotion();render();scheduleBot();
}
$('elo').addEventListener('input',updateRating);
document.querySelectorAll('.color-choice').forEach(button=>button.onclick=()=>{
  choice=button.dataset.color;
  document.querySelectorAll('.color-choice').forEach(b=>b.setAttribute('aria-checked',String(b===button)));
});
$('new-game').onclick=start;
$('flip').onclick=()=>{orientation=other(orientation);render()};
$('undo').onclick=()=>{
  if(reviewing||shared||!history().some(m=>m.color===human))return;
  cancelBot();resetAnalysis(false);hidePromotion();resigned=false;
  do{game.undo()}while(history().length&&game.turn()!==human);
  selected=null;render();
};
$('resign').onclick=()=>{if(reviewing||shared||game.isGameOver()||resigned)return;cancelBot();hidePromotion();resigned=true;selected=null;render()};
$('copy').onclick=async()=>{
  let pgn=game.pgn();if(resigned)pgn+=(human==='w'?' 0-1':' 1-0');
  try{await navigator.clipboard.writeText(pgn||'');$('copy').textContent='✓ Copied';setTimeout(()=>$('copy').innerHTML='⧉ <span>Copy PGN</span>',1500)}
  catch{window.prompt('Copy your PGN:',pgn)}
};
function goTo(i){
  replayIndex=Math.max(0,Math.min(history().length,i));showBest=false;
  renderBoard();renderPlayers();renderHistory();renderReview();
}
function openReview(){
  if(reviewing)return;
  cancelBot();hidePromotion();selected=null;reviewing=true;showBest=false;replayIndex=history().length;
  resetAnalysis(false);render();
}
function closeReview(){
  reviewing=false;showBest=false;resetAnalysis(false);render();
}
function openingName(moves){
  const sequence=keyOf(moves);
  const openings=[
    ['e2e4 e7e5 g1f3 b8c6 f1b5','Ruy Lopez'],['e2e4 e7e5 g1f3 b8c6 f1c4','Italian Game'],['e2e4 e7e5 g1f3 b8c6 d2d4','Scotch Game'],
    ['d2d4 d7d5 c2c4','Queen’s Gambit'],['e2e4 c7c5','Sicilian Defense'],['e2e4 e7e6','French Defense'],['e2e4 c7c6','Caro-Kann Defense'],['e2e4 d7d6','Pirc Defense'],['e2e4 d7d5','Scandinavian Defense'],['d2d4 g8f6 c2c4','Indian Game'],['d2d4 d7d5 c1f4','London System'],['c2c4','English Opening'],['g1f3','Réti Opening'],['e2e4 e7e5','Open Game'],['d2d4 d7d5','Closed Game'],['e2e4','King’s Pawn Opening'],['d2d4','Queen’s Pawn Opening']
  ];
  return openings.find(([prefix])=>sequence===prefix||sequence.startsWith(prefix+' '))?.[1]||(moves.length?'Unclassified opening':'Starting position');
}
function renderReview(){
  if(!reviewing)return;
  const moves=history(), len=moves.length, stats={w:{sum:0,n:0},b:{sum:0,n:0}}, count={};
  
  $('review-opening').textContent=openingName(moves);
  const completed=Array.from({length:len+1},(_,i)=>reviewScores.has(keyOf(moves.slice(0,i)))).filter(Boolean).length;
  $('analysis-progress').max=len+1;$('analysis-progress').value=completed;
  $('review-progress').textContent=analysisFailed?'Analysis engine unavailable. Showing available results.':completed===len+1?'Analysis complete · '+len+' half-moves':'Analysing '+completed+' of '+(len+1)+' positions…';
  for(const [id] of categories)count[id]={w:0,b:0};
  for(let i=1;i<=len;i++){const r=ratingAt(moves,i);if(!r)continue;const c=moves[i-1].color;stats[c].sum+=r.accuracy;stats[c].n++;count[r.type][c]++}
  for(const [c,id] of [['w','white-accuracy'],['b','black-accuracy']])$(id).textContent=stats[c].n?(stats[c].sum/stats[c].n).toFixed(1)+'%':'—';
  const breakdown=$('breakdown');breakdown.replaceChildren();
  for(const [id,,label] of categories){const row=document.createElement('div');row.className='breakdown-row';const name=document.createElement('span');name.append(iconFor({type:id}),document.createTextNode(label));row.append(name);for(const c of ['w','b']){const v=document.createElement('span');v.textContent=count[id][c];row.append(v)}breakdown.append(row)}
  const graph=$('eval-graph'), ns='http://www.w3.org/2000/svg';graph.replaceChildren();
  function shape(tag,attrs){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);graph.append(e);return e}
  shape('rect',{x:0,y:0,width:300,height:52,fill:'#c7e88c',opacity:'.1'});shape('rect',{x:0,y:52,width:300,height:52,fill:'#d67575',opacity:'.1'});shape('line',{x1:0,y1:52,x2:300,y2:52,stroke:'#9aa799','stroke-dasharray':'4 4','stroke-width':1});
  const coords=[];for(let i=0;i<=len;i++){const s=scoreAt(moves,i);if(s)coords.push([i*300/Math.max(1,len),102-100*winChance(s.cp)])}
  if(coords.length)shape('polyline',{points:coords.map(a=>a.join(',')).join(' '),fill:'none',stroke:'#d4e9c0','stroke-width':2,'stroke-linejoin':'round'});
  const x=replayIndex*300/Math.max(1,len);shape('line',{x1:x,y1:0,x2:x,y2:104,stroke:'#d1b473','stroke-width':2});
  $('replay-position').textContent=(showBest?'Best move preview · ':'')+(replayIndex?replayIndex+' / '+len:'Start');
  $('first-move').disabled=$('prev-move').disabled=replayIndex===0;
  $('next-move').disabled=$('last-move').disabled=replayIndex===len;
  const title=$('review-move-title'), coach=$('review-coach'), line=$('line-detail');title.replaceChildren();line.textContent='';$('review-explanation').replaceChildren();
  const m=moves[replayIndex-1],r=ratingAt(moves,replayIndex),before=scoreAt(moves,replayIndex-1);
  $('best-line').hidden=!m||!before?.best;
  $('best-line').textContent=showBest?'Return to played move':'Show best move';
  if(!m){title.textContent='Starting position';coach.textContent='Use the arrows, graph, or move list to review the game.'}
  else{
    title.textContent=(Math.floor((replayIndex-1)/2)+1)+(m.color==='w'?'. ':'… ')+m.san;
    if(r){title.append(iconFor(r),document.createTextNode(category(r.type)[2]));
      const delta=Math.round(r.loss*100);
      coach.textContent=r.type==='brilliant'?'A strong move with a possible material sacrifice (heuristic).':r.type==='great'?'The engine found this substantially stronger than its next choice.':r.type==='best'?'This matches the engine’s top move.':r.type==='excellent'||r.type==='good'?'A solid move with little change in the position.':r.type==='miss'?'A strong winning opportunity was lost.':'This move lost approximately '+delta+' percentage points of estimated winning chances.';
      line.textContent='Evaluation: '+scoreText(r.before)+' → '+scoreText(r.after)+' (White perspective).';
    }else coach.textContent='Waiting for position analysis…';
    const feedback=r&&['miss','blunder','mistake','inaccuracy'].includes(r.type)?explainMove(moves.slice(0,replayIndex-1),m,r):null;
    if(feedback){
      coach.textContent='Better move: '+feedback.recommendation+' instead of '+m.san+'.';
      appendExplanation($('review-explanation'),feedback);
      line.textContent='';
    }else if(before?.best){const pv=variation(moves.slice(0,replayIndex-1),before.pv.length?before.pv:[before.best]);line.textContent+=(line.textContent?' • ':'')+'Best line: '+pv}
  }
}
$('review').onclick=openReview;
$('exit-review').onclick=closeReview;
$('first-move').onclick=()=>goTo(0);
$('prev-move').onclick=()=>goTo(replayIndex-1);
$('next-move').onclick=()=>goTo(replayIndex+1);
$('last-move').onclick=()=>goTo(history().length);
$('eval-graph').onclick=e=>{const rect=e.currentTarget.getBoundingClientRect();goTo(Math.round((e.clientX-rect.left)/rect.width*history().length))};
$('best-line').onclick=()=>{showBest=!showBest;renderBoard();renderPlayers();renderReview()};
$('next-error').onclick=()=>{const moves=history(),bad=['inaccuracy','mistake','miss','blunder'];const i=Array.from({length:moves.length},(_,j)=>(replayIndex+j)%moves.length+1).find(i=>bad.includes(ratingAt(moves,i)?.type));if(i)goTo(i);else{$('review-coach').textContent='No more identified missed opportunities in the analyzed moves.'}};
for(const id of ['show-eval','show-quality']){
  try{const saved=localStorage.getItem(id);if(saved!==null)$(id).checked=saved==='true'}catch{}
  $(id).onchange=()=>{try{localStorage.setItem(id,String($(id).checked))}catch{}updateBoardQuality();renderHistory();runAnalysis()};
}
$('share').onclick=async()=>{
  const url=new URL(location.href);url.hash='game='+encodeGame(history(),human,elo(),resigned);
  try{await navigator.clipboard.writeText(url.href);$('share').textContent='✓ Copied';setTimeout(()=>$('share').innerHTML='↗ <span>Share</span>',1500)}
  catch{window.prompt('Copy this link to share the game:',url.href)}
};
function boot(){
  if(location.hash.startsWith('#game=')){
    try{const data=decodeGame(location.hash.slice(6));human=data.human;choice=human;orientation=human;shared=true;resigned=data.resigned;$('elo').value=data.elo;
      for(const m of data.moves)game.move(fromUci(uci(m)));
      document.querySelectorAll('.color-choice').forEach(b=>b.setAttribute('aria-checked',String(b.dataset.color===human)));
      updateRating();openReview();return;
    }catch(e){alert('This shared game link is invalid or incomplete.')}
  }
  updateRating();start();
}
boot();
