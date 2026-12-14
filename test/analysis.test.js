import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from '../vendor/chess.js';
import {encodeGame,decodeGame,classify,winChance,scoreText,variation,explainMove} from '../analysis.js';
test('share links replay a real game and preserve metadata',()=>{
 const game=new Chess();for(const m of ['e4','e5','Nf3','Nc6','Bb5'])game.move(m);
 const raw=encodeGame(game.history({verbose:true}),'b',1750,true);
 const decoded=decodeGame(raw);assert.equal(decoded.human,'b');assert.equal(decoded.elo,1750);assert.equal(decoded.resigned,true);assert.deepEqual(decoded.moves.map(m=>m.san),game.history());
 assert.throws(()=>decodeGame('invalid'));
});
test('classification uses mover perspective',()=>{
 const score=(cp,best=null)=>({cp,best,mate:null,pv:[]});
 assert.equal(classify(score(50,'e2e4'),score(30),{color:'w',from:'e2',to:'e4',san:'e4',piece:'p'}).type,'best');
 assert.equal(classify(score(-50),score(350),{color:'b',from:'e7',to:'e5',san:'e5',piece:'p'}).type,'blunder');
 assert.equal(winChance(0),.5);
 assert.equal(scoreText(score(-125)),'−1.3');
 assert.equal(variation([],['e2e4','e7e5','g1f3']),'e4 e5 Nf3');
});

test('missed mate explains the legal best move and opponent reply',()=>{
 const game=new Chess();for(const m of ['e4','e5','Qh5','Nc6','Bc4','Nf6'])game.move(m);
 const path=game.history({verbose:true});const move=game.move('d3');
 const before={cp:10000,mate:1,best:'h5f7',pv:['h5f7']};
 const after={cp:-650,mate:null,best:'f6h5',pv:['f6h5']};
 const rating=classify(before,after,move);
 assert.equal(rating.type,'miss');
 const feedback=explainMove(path,move,rating);
 assert.equal(feedback.recommendation,'Qxf7#');
 assert.equal(feedback.bestLine,'Qxf7#');
 assert.equal(feedback.playedLine,'d3 Nxh5');
 assert.match(feedback.reason,/checkmate in one/);
 assert.match(feedback.reason,/capturing the queen on h5/);
});
test('Black missed opportunity uses legal SAN and Black perspective',()=>{
 const game=new Chess();for(const m of ['f3','e5','g4'])game.move(m);
 const path=game.history({verbose:true});const move=game.move('d5');
 const before={cp:-10000,mate:-1,best:'d8h4',pv:['d8h4']};
 const after={cp:0,mate:null,best:'g4g5',pv:['g4g5']};
 const feedback=explainMove(path,move,classify(before,after,move));
 assert.equal(feedback.recommendation,'Qh4#');
 assert.match(feedback.reason,/Black had checkmate/);
 assert.match(feedback.evaluation,/Black has mate in 1/);
});
