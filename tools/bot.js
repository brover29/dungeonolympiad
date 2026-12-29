/* Бот, который сам играет забеги. Грузит data/mechanics/engine без браузера.
   Подробная статистика по этапам: node tools/bot.js 90 v
   Краткая таблица побед:          node tools/balance.js
   Бот грубый: он не строит комбо и пихает только в конце тура. Хороший игрок сильнее его. */
const fs=require('fs'),vm=require('vm'),path=require('path');
const src=['data','mechanics','engine'].map(f=>fs.readFileSync(path.join(__dirname,'..',f+'.js'),'utf8').replace("'use strict';",'')).join('\n');
const G={console,Math,JSON};vm.createContext(G);
vm.runInContext(src+`;this.X={META,STYLES,CARDS,ARTIFACTS,Engine,THRESHOLDS,CURVES,computeCardImpact,computeBaseTier,computeOpenTier,readySubs,failChance,typeCodePower,computeCardCost,cardOf,pushTarget,pushChance,EVENTS,TRAINING_FORMATS,DIFFICULTIES};`,G);
const X=G.X,E=X.Engine;
// ценность состояния задачи: баллы сабтасков с учётом нехватки Tier и кода, минус баги
function V(task,open,prog,bugs,mental){let v=0;const l=Math.pow;
 for(const s of task.subs){if(s.ac)continue;const g=s.tier-open;const tf=g<=0?1:g==1?.42:g==2?.2:.07;const pf=l(Math.min(1,prog/s.need),1.3);
  v+=s.pts*(tf*.35+pf*tf*.65)*(pf>=1&&tf==1?1.25:1);}
 return v-bugs*(mental<40?9:5);}
function cardVal(run,inst,task){const d=X.CARDS[inst.id];const base=X.computeBaseTier(run);
 const f=hit=>{const i=X.computeCardImpact(run,inst,task,hit);const o=base+Math.max(task.bonus,d.tier!==undefined?i.tier+(d.gamble?2:0):0);
  return V(task,o,Math.max(0,task.progress+i.progress-(d.lose||0)),Math.max(0,task.bugs-(i.debug||0))+i.bugs,run.mental)};
 const now=V(task,base+task.bonus,task.progress,task.bugs,run.mental);
 let v;
 if(d.hypothesis&&!task.revealed.includes(d.tag)){let p=0;if(task.suspects.includes(d.tag)&&!task.excluded.includes(d.tag)){const c=task.suspects.filter(t=>!task.revealed.includes(t)&&!task.excluded.includes(t)).length;p=(task.tags.length-task.revealed.length)/c}
  v=p*f(true)+(1-p)*f(false)-now;}
 else v=f()-now;
 if(d.draw)v+=5*d.draw;if(d.nextFocus)v+=5;if(d.reveal&&task.revealed.length<task.tags.length)v+=2;if(d.push)v+=d.push*12;if(d.excludeFake)v+=3;if(d.mental)v-=d.mental*(run.mental<50?1:.4);
 if(d.held&&run.tour.turn<7)v-=6;
 return v;}
function playTour(rand){const r=E.run;let guard=0;
 while(r.screen==='tour'&&guard++<400){
  if(r.pick){const l=E.pickList();const c=l.find(c=>X.CARDS[c.id].type==='CURSE')||l[0];E.resolvePick(c.uid);continue;}
  const t=r.tour,ts=E.tasks();let best=null;const cons=(v,cost,fn)=>{const q=v/Math.max(.5,cost);if(v>0&&(!best||q>best.q))best={q,fn}};
  if(rand){ // случайная игра, проверка «не слишком ли легко»
   const opts=[];ts.forEach((k,i)=>{E.setActive(i);t.hand.forEach(u=>{if(!E.cantPlay(u))opts.push([i,()=>E.playCard(u)])})});
   if(opts.length){const o=opts[Math.floor(Math.random()*opts.length)];E.setActive(o[0]);o[1]();continue;}
  } else {
  ts.forEach((k,i)=>{E.setActive(i);const done=k.subs.every(s=>s.ac);
   if(!done){t.hand.forEach(u=>{if(E.cantPlay(u))return;const inst=X.cardOf(r,u),d=X.CARDS[inst.id];if(d.global)return;cons(cardVal(r,inst,k),X.computeCardCost(r,inst),()=>{E.setActive(i);E.playCard(u)})});
   if(t.focus>=1){const o=X.computeOpenTier(r,k);cons(V(k,o,k.progress+X.typeCodePower(r,k),k.bugs,r.mental)-V(k,o,k.progress,k.bugs,r.mental),1,()=>{E.setActive(i);E.typeCode()})}
   }});
  t.hand.forEach(u=>{if(E.cantPlay(u))return;const inst=X.cardOf(r,u),d=X.CARDS[inst.id];if(!d.global)return;
   let v=0;if(d.type==='CURSE')v=t.turn<8?6:1;if(d.heal)v+=Math.min(d.heal,r.maxMental-r.mental)*(r.mental<50?1.5:.6);if(d.healPerHand)v+=Math.min(d.healPerHand*t.hand.length,r.maxMental-r.mental)*.7;
   if(d.draw)v+=6*d.draw;if(d.focus)v+=8*d.focus;if(d.tourTier)v+=t.turn<6?40:0;if(d.permTier)v+=60;
   cons(v,X.computeCardCost(r,inst),()=>E.playCard(u))});
  if(t.turn<9&&t.hand.length<6&&t.focus>=E.thinkCost()+1)cons(8,E.thinkCost(),()=>E.think());
  if(best&&best.q>1.5){best.fn();continue;}
  }
  // submits: when 0 bugs, or last turn
  let sub=false;ts.forEach((k,i)=>{if(sub||r.screen!=='tour')return;const rd=X.readySubs(r,k);if(!rd.length)return;const p=X.failChance(r,k);const pts=rd.reduce((a,s)=>a+s.pts,0);
   if(p===0||(t.turn>=8&&(r.mental>25||(r.stage.kind==='official'&&r.mental>11))&&(1-p)*pts>p*10)||(rand&&r.mental>20)){E.setActive(i);E.submit();sub=true;}});
  if(sub)continue;
  if(!rand&&t.turn>=7){let bp=null;ts.forEach((k,i)=>{const s=X.pushTarget(r,k);if(!s||t.focus<E.pushCost())return;const c=X.pushChance(r,k,s);if(r.mental>35&&c>=.3&&c*s.pts>(1-c)*9&&(!bp||c*s.pts>bp.v))bp={v:c*s.pts,i}});if(bp){E.setActive(bp.i);E.push();globalThis.P=(globalThis.P||0)+1;continue}}
  E.endTurn();}
}
function simulate(mode,style,rand,pol){E.newRun({mode,style});const r=E.run;const tr=[];let g=0;
 while(!['gameover','victory'].includes(r.screen)&&g++<500){
  if(r.pick){const l=E.pickList();const p=['absent','offbyone','impostor','brute','breath','samples','prototype','runsample'];const c=p.map(i=>l.find(c=>c.id===i)).find(Boolean)||l[0];E.resolvePick(c.uid);continue}
  if(r.event){if(!r.event.result){E.resolveEvent(r.mental<45||rand?1:0)}else E.closeEvent();continue}
  if(r.screen==='prep'){const d=E.stageDef();E.startStage(d.kind==='training'&&r.mental<45&&!rand?'rest':(pol.div1&&r.mental>60?'div1':'normal'));continue}
  if(r.screen==='tour'){playTour(rand);continue}
  if(r.screen==='between_tours'){E.breakAction(r.mental<80?'sleep':'templates');continue}
  if(r.screen==='stage_reward'){const w=r.reward;const pr=r.stage.tours.reduce((a,t)=>a+t.reduce((b,k)=>b+k.progress,0),0)/r.stage.tours.length;tr.push([r.stageIdx,w.total/w.thr.pass,w.used,w.thr.expected?w.total/w.thr.expected:0,r.mental,X.computeBaseTier(r),w.skillPicks>0,!w.artifactDone,pr,w.total/r.stage.tours.length]);
   if(!w.artifactDone)E.takeArtifact(w.artifacts[0]);
   const R={c:1,u:2,r:3};let gg=0;while(w.skillPicks>0&&gg++<4){let k=pol.kind(r,w);const bad=z=>w.used.includes(z)||(z==='upgrade'&&!w.upgrades.length)||(z==='tier'&&r.tierCooldown>0);if(bad(k)||(k==='upgrade'&&!w.upgrades.length))k=['tier','card','upgrade'].find(z=>!bad(z));
    if(k==='tier')E.takeSkill('tier');else if(k==='card')E.takeSkill('card',w.cards.slice().sort((a,b)=>R[X.CARDS[b].rar]-R[X.CARDS[a].rar]+(X.CARDS[b].type==='CODE')*1.2-(X.CARDS[a].type==='CODE')*1.2)[0]);else E.takeSkill('upgrade',w.upgrades[0]);}
   E.nextStage();continue}
 }
 return {win:r.screen==='victory',idx:r.stageIdx,tr,reason:r.reason,mental:r.mental,burn:r.mental<=0};}
const pols={mix:{kind:(r,w)=>{const need=1+r.stageIdx*.34;return X.computeBaseTier(r)<need&&!r.tierCooldown?'tier':(r.stageIdx%3==2?'upgrade':'card')}},tier:{kind:()=>'tier'},card:{kind:()=>'card'},mixdiv:{div1:1,kind:(r,w)=>X.computeBaseTier(r)<1+r.stageIdx*.4&&!r.tierCooldown?'tier':(r.stageIdx%3==2?'upgrade':'card')}};
module.exports={simulate,pols,X};
if(require.main===module){const N=+process.argv[2]||150;const S=['coder','theorist','tester'];
 for(const [mode,pn,rand] of [['base','mix'],['base','mixdiv'],['base','tier'],['base','card'],['base','mix',1],['hard','mix'],['hard','mixdiv'],['realism','mixdiv']]){
  let w=0,b=0;const die={},agg={},st={coder:0,theorist:0,tester:0};for(let i=0;i<N;i++){const s=S[i%3];const q=simulate(mode,s,rand,pols[pn]);if(q.win){w++;st[s]++}else{die[q.idx]=(die[q.idx]||0)+1;if(q.burn)b++}q.tr.forEach(x=>{const a=agg[x[0]]=agg[x[0]]||[0,0,0,0,0,0,0,0];a[0]++;a[1]+=x[3];a[2]+=x[4];a[3]+=x[5];a[4]+=x[6];a[5]+=x[7];a[6]+=x[8];a[7]+=x[9]})}
  console.log(mode,pn,rand?'RANDOM':'','win',(100*w/N).toFixed(1)+'%','burnout',b,'die',JSON.stringify(die),JSON.stringify(st));
  if(process.argv[3])for(const k in agg)if(k%5==4||k%5==2||k<3){const a=agg[k];console.log('  st',k,'n',a[0],'score/E',(a[1]/a[0]).toFixed(2),'ment',(a[2]/a[0]).toFixed(0),'base',(a[3]/a[0]).toFixed(1),'skill%',(100*a[4]/a[0]).toFixed(0),'art%',(100*a[5]/a[0]).toFixed(0),'prog',(a[6]/a[0]).toFixed(0),'pts/tour',(a[7]/a[0]).toFixed(0))}
 }}
