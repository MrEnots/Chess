import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from '../vendor/chess.js';
import {encodeGame,decodeGame,classify,winChance,scoreText,variation} from '../analysis.js';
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
