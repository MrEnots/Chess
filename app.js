import { Chess } from './vendor/chess.js';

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
    const title=document.createElement('div');title.className='player-name';title.textContent=c===human?'You':'Chess Bot';
    const sub=document.createElement('div');sub.className='player-sub';sub.textContent=c===human?sideName(c):sideName(c)+' • '+elo()+' Elo';
    info.append(title,sub);
    const captures=document.createElement('div');captures.className='captured';
    const own=history().filter(m=>m.color===c&&m.captured).map(m=>m.captured).sort((a,b)=>values[a]-values[b]);
    const opposing=history().filter(m=>m.color!==c&&m.captured).map(m=>m.captured);
    for(const p of own)captures.append(img(other(c),p));
    const delta=own.reduce((v,p)=>v+values[p],0)-opposing.reduce((v,p)=>v+values[p],0);
    if(delta>0){const d=document.createElement('span');d.className='advantage';d.textContent='+'+delta;captures.append(d)}
    root.append(avatar,info,captures);
  }
}
function renderBoard(focusSquare){
  const board=$('board'), last=history().at(-1);
  const legal=selected ? game.moves({square:selected,verbose:true}):[];
  const ended=game.isGameOver()||resigned;
  board.replaceChildren();
  for(let r=0;r<8;r++)for(let f=0;f<8;f++){
    const rank=orientation==='w'?8-r:r+1;
    const file=orientation==='w'?files[f]:files[7-f];
    const square=file+rank, p=game.get(square);
    let cell=document.createElement('button');cell.type='button';cell.dataset.square=square;
    cell.className='square '+((files.indexOf(file)+rank)%2===0?'light':'dark');
    cell.setAttribute('aria-label',square+(p?', '+sideName(p.color)+' '+pieceNames[p.type]:''));
    cell.setAttribute('aria-pressed',String(square===selected));
    if(last&&(square===last.from||square===last.to))cell.classList.add('last');
    if(square===selected)cell.classList.add('selected');
    if(p?.type==='k'&&p.color===game.turn()&&game.isCheck())cell.classList.add('checked');
    if(legal.some(m=>m.to===square))cell.classList.add('legal',...(p?['capture']:[]));
    if(p){cell.append(img(p.color,p.type,'piece'));if(!ended&&!thinking&&p.color===human&&game.turn()===human){cell.classList.add('can-drag');cell.draggable=true}}
    if(f===0){const label=document.createElement('span');label.className='coord rank';label.textContent=rank;cell.append(label)}
    if(r===7){const label=document.createElement('span');label.className='coord file';label.textContent=file;cell.append(label)}
    board.append(cell);
  }
  if(focusSquare)board.querySelector('[data-square="'+focusSquare+'"]')?.focus({preventScroll:true});
}
function outcome(){
  if(resigned)return ['You resigned','The bot wins.'];
  if(game.isCheckmate())return game.turn()===human?['Checkmate — bot wins','Start another game to try again.']:['Checkmate — you win!','Well played.'];
  if(game.isStalemate())return ['Draw — stalemate','No legal moves, but no check.'];
  if(game.isThreefoldRepetition())return ['Draw — repetition','The same position occurred three times.'];
  if(game.isInsufficientMaterial())return ['Draw — insufficient material','Neither side can force checkmate.'];
  if(game.isDraw())return ['Draw — fifty-move rule','No pawn move or capture for fifty moves.'];
  return null;
}
function render(focusSquare){
  renderBoard(focusSquare);renderPlayers();
  const moves=history(), list=$('moves');list.replaceChildren();
  if(!moves.length){const empty=document.createElement('p');empty.className='empty';empty.textContent='Moves will appear here.';list.append(empty)}
  for(let i=0;i<moves.length;i+=2){
    const row=document.createElement('div');row.className='move-row';
    for(const [j,text] of [String(i/2+1),moves[i].san,moves[i+1]?.san||'—'].entries()){const s=document.createElement('span');s.textContent=text;if(j===0)s.className='move-index';row.append(s)}
    list.append(row);
  }
  list.scrollTop=list.scrollHeight;
  $('move-count').textContent=moves.length+' '+(moves.length===1?'move':'moves');
  const result=outcome();
  const status=result?.[0]??(thinking?'Bot is thinking…':game.isCheck()?'Your king is in check':'Your turn');
  const detail=result?.[1]??(thinking?'Calculating a move at ≈'+currentElo+' Elo':engineFailed?'Engine unavailable — simplified fallback active.':sideName(human)+' to move');
  $('status').textContent=status;$('status-detail').textContent=detail;
  $('status-dot').classList.toggle('thinking',thinking&&!result);
  $('undo').disabled=!moves.some(m=>m.color===human);
  $('resign').disabled=!!result;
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
  if(game.isGameOver()||resigned||thinking||game.turn()!==human||pending)return;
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
$('board').addEventListener('drop',e=>{e.preventDefault();const cell=e.target.closest('[data-square]');if(dragging&&cell&&!thinking&&!pending&&!resigned&&game.turn()===human){selected=dragging;attempt(dragging,cell.dataset.square);suppressClick=true;setTimeout(()=>suppressClick=false,100)}dragging=null;if(!pending)renderBoard()});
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
  cancelBot();game.reset();human=choice==='random'?(Math.random()<.5?'w':'b'):choice;orientation=human;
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
  if(!history().some(m=>m.color===human))return;
  cancelBot();hidePromotion();resigned=false;
  do{game.undo()}while(history().length&&game.turn()!==human);
  selected=null;render();
};
$('resign').onclick=()=>{if(game.isGameOver()||resigned)return;cancelBot();hidePromotion();resigned=true;selected=null;render()};
$('copy').onclick=async()=>{
  let pgn=game.pgn();if(resigned)pgn+=(human==='w'?' 0-1':' 1-0');
  try{await navigator.clipboard.writeText(pgn||'');$('copy').textContent='✓ Copied';setTimeout(()=>$('copy').innerHTML='⧉ <span>Copy PGN</span>',1500)}
  catch{window.prompt('Copy your PGN:',pgn)}
};
updateRating();start();
