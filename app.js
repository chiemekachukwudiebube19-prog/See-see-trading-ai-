'use strict';

async function bootApp() {
await (window.SEESEE_AUTH_READY || Promise.resolve(null));

/*
 * See See Trading AI v0.5
 * Rule-based automated PAPER trader. This is not a trained AI and never sends broker orders.
 * Crypto market data: public Binance REST polling.
 * Forex market data: secured through the Supabase market-data Edge Function.
 */
const START_BALANCE = 10000;
const DAILY_LOSS_LIMIT_CASH = 1000;
const BASE_STORAGE_KEY = 'seeSeeTradingAIDemoV05';
const LEGACY_KEYS = ['seeSeeTradingAIDemoV04', 'seeSeeTradingAIDemoV03', 'seeSeeTradingAIDemoV02'];
const supabaseClient = window.SEESEE_SUPABASE_CLIENT || null;
const signedInUserId = window.SEESEE_AUTH_SESSION?.user?.id || null;
const STORAGE_KEY = `${BASE_STORAGE_KEY}:${signedInUserId || 'guest'}`;
const markets = [
  { symbol:'EUR/USD', cls:'Forex', provider:'EUR/USD', digits:5, quoteUSD:1, spreadBps:1.2 },
  { symbol:'GBP/USD', cls:'Forex', provider:'GBP/USD', digits:5, quoteUSD:1, spreadBps:1.5 },
  { symbol:'BTC/USD', cls:'Crypto', provider:'BTCUSDT', digits:2, quoteUSD:1, spreadBps:4 },
  { symbol:'ETH/USD', cls:'Crypto', provider:'ETHUSDT', digits:2, quoteUSD:1, spreadBps:5 },
  { symbol:'SOL/USD', cls:'Crypto', provider:'SOLUSDT', digits:3, quoteUSD:1, spreadBps:7 },
  { symbol:'XRP/USD', cls:'Crypto', provider:'XRPUSDT', digits:4, quoteUSD:1, spreadBps:8 }
];
const $ = id => document.getElementById(id);
const money = n => '$' + Number(n || 0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const clone = x => JSON.parse(JSON.stringify(x));
const freshState = history => ({
  balance: START_BALANCE, positions: [], history: Array.isArray(history) ? history : [],
  prices:{}, candles:{}, lastEntry:{}, dailyLockedDate:null, sessionStartedAt:new Date().toISOString(),
  archivedLegacyPositions:[]
});
function hydrateState(saved) {
  const base = freshState([]);
  if (!saved || typeof saved !== 'object') return base;
  return {
    ...base,
    ...saved,
    balance: Number.isFinite(Number(saved.balance)) ? Number(saved.balance) : START_BALANCE,
    positions: Array.isArray(saved.positions) ? saved.positions : [],
    history: Array.isArray(saved.history) ? saved.history : [],
    prices: {}, candles: {},
    lastEntry: saved.lastEntry && typeof saved.lastEntry === 'object' ? saved.lastEntry : {},
    archivedLegacyPositions: Array.isArray(saved.archivedLegacyPositions) ? saved.archivedLegacyPositions : []
  };
}
let migrated = false;
async function loadInitialState() {
  // Signed-in users only load their own cloud row or their own UID-namespaced local backup.
  if (signedInUserId && supabaseClient) {
    try {
      const { data, error } = await supabaseClient
        .from('demo_state')
        .select('state')
        .eq('user_id', signedInUserId)
        .maybeSingle();
      if (error) console.warn('Could not load cloud demo state:', error.message);
      if (data?.state) return hydrateState(data.state);
    } catch (error) {
      console.warn('Cloud demo state load failed:', error.message);
    }
  }

  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try { return hydrateState(JSON.parse(saved)); } catch (_) {}
  }

  // The old v0.4 key was shared by browser accounts. It is only retained for guest preview;
  // it is deliberately never copied into a signed-in user's account.
  if (!signedInUserId) {
    for (const key of LEGACY_KEYS) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const legacy = JSON.parse(raw);
        if (legacy && Array.isArray(legacy.history)) {
          const next = freshState(legacy.history);
          next.archivedLegacyPositions = Array.isArray(legacy.positions) ? legacy.positions : [];
          migrated = true;
          return next;
        }
      } catch (_) {}
    }
  }
  return freshState([]);
}
let state = await loadInitialState();
state.candles ||= {}; state.prices ||= {}; state.lastEntry ||= {};
state.dailyLockedDate ||= null;
let cloudSaveTimer = null;
let cloudSaveWarningShown = false;
function cloudStateSnapshot() {
  return {
    balance: state.balance,
    positions: state.positions,
    history: state.history,
    lastEntry: state.lastEntry,
    dailyLockedDate: state.dailyLockedDate,
    sessionStartedAt: state.sessionStartedAt,
    archivedLegacyPositions: state.archivedLegacyPositions
  };
}
let selected = 'EUR/USD', assetClass = 'Forex', autoTimer = null;
let ws = null, feedStatus = {}, lastFeedUpdate = {}, fxTimer = null, refreshTimer = null;
let lastProcessedCandle = {}, pendingEntries = {};
const LOCAL_DAY = () => new Date().toLocaleDateString('en-CA');
const bySymbol = s => markets.find(m => m.symbol === s);
const currentPrice = s => Number(state.prices[s] || 0);
const fmtPrice = (s,p) => Number(p || 0).toFixed(bySymbol(s).digits);
const isFresh = s => !!lastFeedUpdate[s] && Date.now() - lastFeedUpdate[s] < (bySymbol(s).cls === 'Crypto' ? 90000 : 180000);
async function flushCloudState(){
  if (!signedInUserId || !supabaseClient) return;
  clearTimeout(cloudSaveTimer);
  const { error } = await supabaseClient.from('demo_state').upsert({
    user_id: signedInUserId,
    state: cloudStateSnapshot(),
    updated_at: new Date().toISOString()
  }, { onConflict: 'user_id' });
  if (error) throw error;
}
window.SEESEE_FLUSH_DEMO_STATE = flushCloudState;
function persist(){
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (error) {
    console.warn('Local demo backup could not be saved:', error.message);
  }
  if (!signedInUserId || !supabaseClient) return;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(async () => {
    try { await flushCloudState(); }
    catch (error) {
      if (!cloudSaveWarningShown) {
        cloudSaveWarningShown = true;
        toast('Cloud account sync is not ready. Apply the multi-user SQL upgrade in Supabase.');
        console.error('Cloud demo state save failed:', error.message);
      }
    }
  }, 650);
}
function toast(msg){
  const el=document.createElement('div'); el.textContent=msg;
  el.style.cssText='position:fixed;bottom:18px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 28px);background:#20354c;color:white;border:1px solid #46627e;padding:11px 16px;border-radius:9px;z-index:30;font-size:12px;box-shadow:0 8px 30px #0008';
  document.body.append(el); setTimeout(()=>el.remove(),3800);
}
function normalizeCandle(c){ return {t:Number(c.t),o:Number(c.o),h:Number(c.h),l:Number(c.l),c:Number(c.c),v:Number(c.v||0)}; }
function setCandles(symbol, interval, candles){
  state.candles[symbol] ||= {};
  state.candles[symbol][interval] = candles.map(normalizeCandle).filter(c=>Number.isFinite(c.c)&&c.c>0).slice(-500);
  if(interval==='1m' && state.candles[symbol][interval].length){
    state.prices[symbol]=state.candles[symbol][interval].at(-1).c;
    lastFeedUpdate[symbol]=Date.now();
  }
  persist();
}
function closes(symbol, interval='1m'){ return (state.candles[symbol]?.[interval]||[]).map(c=>c.c); }
function sma(a,n){ if(a.length<n)return NaN; return a.slice(-n).reduce((x,y)=>x+y,0)/n; }
function ema(a,n){
  if(a.length<n)return NaN;
  const k=2/(n+1); let e=a.slice(0,n).reduce((x,y)=>x+y,0)/n;
  for(let i=n;i<a.length;i++)e=a[i]*k+e*(1-k);
  return e;
}
function rsi(a,n=14){
  if(a.length<n+1)return NaN;
  let g=0,l=0; for(let i=a.length-n;i<a.length;i++){const d=a[i]-a[i-1];if(d>0)g+=d;else l-=d;}
  if(g===0&&l===0)return 50; if(l===0)return 100; if(g===0)return 0;
  const rs=(g/n)/(l/n); return 100-100/(1+rs);
}
function atr(candles,n=14){
  if(candles.length<n+1)return NaN;
  const tr=[];
  for(let i=1;i<candles.length;i++){
    const x=candles[i], prev=candles[i-1];
    tr.push(Math.max(x.h-x.l,Math.abs(x.h-prev.c),Math.abs(x.l-prev.c)));
  }
  return tr.slice(-n).reduce((a,b)=>a+b,0)/n;
}
function adx(candles,n=14){
  if(candles.length<n+2)return NaN;
  let plus=0,minus=0,trsum=0;
  for(let i=candles.length-n;i<candles.length;i++){
    const c=candles[i],p=candles[i-1],up=c.h-p.h,down=p.l-c.l;
    plus+=up>down&&up>0?up:0; minus+=down>up&&down>0?down:0;
    trsum+=Math.max(c.h-c.l,Math.abs(c.h-p.c),Math.abs(c.l-p.c));
  }
  if(!trsum)return 0;
  const pdi=100*plus/trsum,mdi=100*minus/trsum;
  return pdi+mdi===0?0:100*Math.abs(pdi-mdi)/(pdi+mdi);
}
function signalFor(symbol){
  const c1=state.candles[symbol]?.['1m']||[];
  const c15=state.candles[symbol]?.['15m']||[];
  const c1h=state.candles[symbol]?.['1h']||[];
  if(c1.length<60||c15.length<30||c1h.length<30)
    return {side:'HOLD',score:0,reason:'Waiting for enough real market candles (1m, 15m and 1h).'};
  const p1=c1.map(x=>x.c),p15=c15.map(x=>x.c),p1h=c1h.map(x=>x.c);
  const e9=ema(p1,9),e21=ema(p1,21),r=rsi(p1),a=adx(c1),vol=atr(c1);
  const e9_15=ema(p15,9),e21_15=ema(p15,21),e9_1h=ema(p1h,9),e21_1h=ema(p1h,21);
  const price=p1.at(-1), prior=p1.at(-2);
  if(![e9,e21,r,a,vol,e9_15,e21_15,e9_1h,e21_1h].every(Number.isFinite))
    return {side:'HOLD',score:0,reason:'Indicators are not ready.'};
  const shortUp=e9>e21&&price>e9&&e9_15>e21_15;
  const shortDown=e9<e21&&price<e9&&e9_15<e21_15;
  const longUp=e9_15>e21_15&&e9_1h>e21_1h;
  const longDown=e9_15<e21_15&&e9_1h<e21_1h;
  const rsiBuy=r>=52&&r<=68, rsiSell=r<=48&&r>=32;
  const trendStrength=a>=18;
  let side='HOLD',horizon='none',reason='No aligned setup; waiting is the correct decision.';
  if(shortUp&&rsiBuy&&trendStrength){side='BUY';horizon='Short-term';reason='1m and 15m trends align upward; RSI and ADX confirm momentum.';}
  else if(shortDown&&rsiSell&&trendStrength){side='SELL';horizon='Short-term';reason='1m and 15m trends align downward; RSI and ADX confirm momentum.';}
  else if(longUp&&rsiBuy&&a>=16){side='BUY';horizon='Longer-term';reason='15m and 1h trends align upward; momentum filter confirms.';}
  else if(longDown&&rsiSell&&a>=16){side='SELL';horizon='Longer-term';reason='15m and 1h trends align downward; momentum filter confirms.';}
  const score=side==='HOLD'?0:Math.min(95,Math.round(55+Math.min(a,35)*.55+Math.min(Math.abs(r-50),15)*.7));
  const candle=c1.at(-1);
  const range=Math.max(candle.h-candle.l,price*0.000001);
  const body=Math.abs(candle.c-candle.o);
  if(side!=='HOLD'&&body/range<.12){side='HOLD';reason='Latest candle has weak conviction; waiting for a stronger close.';}
  return {side,score,rsi:r,adx:a,atr:vol,horizon,reason,price};
}
function stopDistanceFor(symbol,sig){
  const p=currentPrice(symbol), a=sig.atr;
  const market=bySymbol(symbol);
  const floor=p*(market.cls==='Forex'?.0008:.004);
  return Math.max(Number.isFinite(a)?a*1.8:0,floor);
}
function pnlFor(position,mid){
  const sign=position.side==='BUY'?1:-1;
  const quotePnl=(mid-position.entry)*position.qty*sign;
  const conversion=position.symbol==='USD/JPY'?1/Math.max(mid,1):1;
  return quotePnl*conversion-position.fees;
}
function todayRealised(){
  const today=LOCAL_DAY();
  return state.history.filter(t=>t.dayKey===today || (!t.dayKey&&new Date(t.closed).toLocaleDateString('en-CA')===today))
    .reduce((s,t)=>s+Number(t.pnl||0),0);
}
function floatingPnl(){return state.positions.reduce((s,p)=>s+pnlFor(p,currentPrice(p.symbol)),0);}
function todayNetPnl(){return todayRealised()+floatingPnl();}
function dailyLimitReached(){return state.dailyLockedDate===LOCAL_DAY()||todayNetPnl()<=-DAILY_LOSS_LIMIT_CASH;}
function closePosition(id,reason='Manual close',midOverride=null){
  const p=state.positions.find(x=>x.id===id);if(!p)return;
  const mid=Number(midOverride||currentPrice(p.symbol));if(!mid)return;
  const m=bySymbol(p.symbol),exit=mid*(1+(p.side==='BUY'?-1:1)*(m.spreadBps/20000));
  const gross=(exit-p.entry)*p.qty*(p.side==='BUY'?1:-1)*(p.symbol==='USD/JPY'?1/Math.max(exit,1):1);
  const net=gross-(p.fees||0);
  state.balance+=net;
  state.history.unshift({symbol:p.symbol,side:p.side,entry:p.entry,exit,pnl:net,reason,source:p.source||'Auto paper trader',horizon:p.horizon||'',opened:p.opened,closed:new Date().toISOString(),dayKey:LOCAL_DAY()});
  state.positions=state.positions.filter(x=>x.id!==id);
  persist();renderAll();
}
function enforceDailyLimit(){
  if(todayNetPnl()<=-DAILY_LOSS_LIMIT_CASH && state.dailyLockedDate!==LOCAL_DAY()){
    state.dailyLockedDate=LOCAL_DAY();
    for(const p of [...state.positions]) closePosition(p.id,'Daily loss limit reached',currentPrice(p.symbol));
    state.dailyLockedDate=LOCAL_DAY();persist();
    if($('autoToggle'))$('autoToggle').checked=false;
    stopAuto();
    toast('Daily loss limit reached. Auto-trading locked until the next local calendar day.');
  }
}
function renderMarkets(){
  const list=markets.filter(m=>m.cls===assetClass);
  if($('feedStatus')) $('feedStatus').textContent = [
    ...markets.filter(m=>m.cls==='Crypto').map(m=>feedStatus[m.symbol]||m.symbol+': connecting'),
    ...markets.filter(m=>m.cls==='Forex').map(m=>feedStatus[m.symbol]||m.symbol+': secure feed pending')
  ].join(' · ');
  $('marketList').innerHTML=list.map(m=>{
    const price=currentPrice(m.symbol),ready=price>0&&isFresh(m.symbol);
    const c=closes(m.symbol),change=c.length>1?(c.at(-1)-c[0])/c[0]*100:0;
    return `<button type="button" class="market-item ${selected===m.symbol?'selected':''}" data-symbol="${m.symbol}"><b>${m.symbol}</b><span>${ready?fmtPrice(m.symbol,price):'Waiting for feed'}</span><small class="${change>=0?'up':'down'}">${ready?(change>=0?'+':'')+change.toFixed(2)+'%':'—'}</small></button>`;
  }).join('');
  document.querySelectorAll('.market-item').forEach(el=>el.addEventListener('click',()=>selectMarket(el.dataset.symbol)));
}
function selectMarket(s){selected=s;assetClass=bySymbol(s).cls;document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.class===assetClass));$('marketSelect').value=s;renderAll();showSignal(signalFor(s));}
function renderChart(){
  const c=closes(selected),price=currentPrice(selected),canvas=$('priceChart'),ctx=canvas.getContext('2d');
  $('chartName').textContent=selected;$('chartPrice').textContent=price?fmtPrice(selected,price):'—';
  const change=c.length>1?(c.at(-1)-c[0])/c[0]*100:0;
  $('chartChange').textContent=c.length>1?`${change>=0?'+':''}${change.toFixed(3)}%`:'Waiting';
  const ratio=window.devicePixelRatio||1,w=Math.max(1,canvas.clientWidth),h=150;
  canvas.width=w*ratio;canvas.height=h*ratio;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  if(c.length<2){ctx.fillStyle='#8293a8';ctx.font='12px sans-serif';ctx.fillText('Waiting for real market candles…',12,75);return;}
  const min=Math.min(...c),max=Math.max(...c),pad=12;ctx.strokeStyle='#1c3047';
  for(let i=1;i<4;i++){const y=pad+(h-2*pad)*i/4;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
  ctx.beginPath();c.forEach((v,i)=>{const x=i/(c.length-1)*w,y=h-pad-(v-min)/(max-min||1)*(h-2*pad);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});
  ctx.strokeStyle=change>=0?'#27d6a0':'#ff6b79';ctx.lineWidth=2;ctx.stroke();
  $('feedLabel').textContent=feedStatus[selected]||'Waiting for feed';
  $('lastUpdate').textContent=lastFeedUpdate[selected]?new Date(lastFeedUpdate[selected]).toLocaleTimeString():'No update yet';
}
function renderStats(){
  const u=floatingPnl(),p=todayNetPnl(),wins=state.history.filter(t=>Number(t.pnl)>0).length;
  $('balance').textContent=money(state.balance);$('equity').textContent=money(state.balance+u);
  $('todayPnl').textContent=(p>=0?'+':'')+money(p);$('todayPnl').style.color=p>=0?'#27d6a0':'#ff6b79';
  $('winRate').textContent=state.history.length?Math.round(wins/state.history.length*100)+'%':'—';
  $('tradeCount').textContent=state.history.length+' closed trades';$('openCount').textContent=state.positions.length+' open';
  const remaining=Math.max(0,DAILY_LOSS_LIMIT_CASH+Math.min(0,p));
  $('dailyRiskLabel') && ($('dailyRiskLabel').textContent=money(remaining)+' daily loss room');
}
function renderPositions(){
  $('positionsBody').innerHTML=state.positions.length?state.positions.map(p=>{
    const now=currentPrice(p.symbol),pl=now?pnlFor(p,now):0;
    return `<tr><td><b>${p.symbol}</b></td><td class="${p.side==='BUY'?'up':'down'}">${p.side}</td><td>${fmtPrice(p.symbol,p.entry)}</td><td>${now?fmtPrice(p.symbol,now):'—'}</td><td>${fmtPrice(p.symbol,p.stop)}</td><td>${fmtPrice(p.symbol,p.take)}</td><td class="${pl>=0?'up':'down'}">${money(pl)}</td><td><button class="close-trade" data-close="${p.id}">Close</button></td></tr>`;
  }).join(''):'<tr><td colspan="8" class="empty">No open positions. Auto-trader will wait for confirmed setups.</td></tr>';
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>closePosition(b.dataset.close)));
}
function renderHistory(){
  $('historyBody').innerHTML=state.history.length?state.history.slice(0,100).map(t=>`<tr><td>${t.closed?new Date(t.closed).toLocaleString():'—'}</td><td>${t.symbol}</td><td class="${t.side==='BUY'?'up':'down'}">${t.side}</td><td>${fmtPrice(t.symbol,t.entry)}</td><td>${fmtPrice(t.symbol,t.exit)}</td><td class="${Number(t.pnl)>=0?'up':'down'}">${money(t.pnl)}</td><td>${t.reason||'—'}</td></tr>`).join(''):'<tr><td colspan="7" class="empty">Your previous and new completed demo trades will appear here.</td></tr>';
}
function renderAll(){renderStats();renderPositions();renderHistory();renderMarkets();renderChart();renderAutomationStatus();}
function renderAutomationStatus(){
  const lock=dailyLimitReached();
  $('automationStatus').textContent=lock?'DAILY LOSS LIMIT LOCK: $1,000 reached. Trading resumes next local day.':$('autoToggle').checked?'AUTO-TRADING ON · Waiting for aligned market conditions; HOLD is allowed.':'Auto-trading is OFF. The bot will only enter when market data is fresh and strategy filters agree.';
}
function showSignal(sig){
  $('signal').className='signal '+(sig.side==='BUY'?'buy-signal':sig.side==='SELL'?'sell-signal':'');
  $('signal').innerHTML=`<span class="signal-dot"></span><div><b>${sig.side==='HOLD'?'HOLD · NO TRADE':sig.side+' · '+sig.horizon} ${sig.score?`· setup score ${sig.score}/100`:''}</b><small>${selected} · ${sig.reason}${Number.isFinite(sig.rsi)?` · RSI ${sig.rsi.toFixed(1)}`:''}${Number.isFinite(sig.adx)?` · ADX ${sig.adx.toFixed(1)}`:''}</small></div>`;
}
function positionSize(symbol,stopDist){
  const configuredRisk=Math.min(1,Math.max(.25,Number($('risk').value||.5)))/100;
  const riskCash=Math.min(state.balance*configuredRisk,START_BALANCE*.01);
  const price=currentPrice(symbol),conversion=symbol==='USD/JPY'?1/Math.max(price,1):1;
  return {qty:riskCash/(stopDist*conversion),riskCash};
}
function openPosition(symbol,side,sig,source='See See v0.4 auto paper trader'){
  if(!['BUY','SELL'].includes(side)||!isFresh(symbol)||!currentPrice(symbol))return false;
  if(dailyLimitReached()){enforceDailyLimit();return false;}
  if(state.positions.length>=3||state.positions.some(p=>p.symbol===symbol))return false;
  const last=Number(state.lastEntry[symbol]||0);
  const cooldown=sig.horizon==='Longer-term'?60*60*1000:15*60*1000;
  if(Date.now()-last<cooldown)return false;
  const stopDist=stopDistanceFor(symbol,sig),m=bySymbol(symbol),mid=currentPrice(symbol);
  if(!Number.isFinite(stopDist)||stopDist<=0||stopDist>mid*.03)return false;
  const {qty,riskCash}=positionSize(symbol,stopDist);
  const entry=mid*(1+(side==='BUY'?1:-1)*m.spreadBps/20000);
  const stop=entry+(side==='BUY'?-stopDist:stopDist),take=entry+(side==='BUY'?stopDist*2: -stopDist*2);
  if(![qty,entry,stop,take].every(Number.isFinite)||qty<=0)return false;
  state.positions.push({id:Date.now()+'-'+Math.random().toString(16).slice(2),symbol,side,entry,qty,stop,take,opened:new Date().toISOString(),source,horizon:sig.horizon,fees:0,riskCash,initialRisk:stopDist,trailActivated:false});
  state.lastEntry[symbol]=Date.now();persist();renderAll();toast(`${side} demo position opened: ${symbol} (${sig.horizon}).`);return true;
}
function managePositions(){
  for(const p of [...state.positions]){
    const price=currentPrice(p.symbol);if(!price||!isFresh(p.symbol))continue;
    const sign=p.side==='BUY'?1:-1,move=(price-p.entry)*sign;
    const oneR=Number(p.initialRisk)||Math.abs(p.entry-p.stop);
    if(move>=oneR&&!p.trailActivated){
      p.stop=p.entry+(p.side==='BUY'?oneR*.05:-oneR*.05);p.trailActivated=true;
    } else if(p.trailActivated){
      const trail=price-sign*oneR*.65;
      if((p.side==='BUY'&&trail>p.stop)||(p.side==='SELL'&&trail<p.stop))p.stop=trail;
    }
    const hitStop=p.side==='BUY'?price<=p.stop:price>=p.stop;
    const hitTake=p.side==='BUY'?price>=p.take:price<=p.take;
    if(hitStop||hitTake)closePosition(p.id,hitStop?'Automatic stop/trailing stop':'Automatic take-profit',hitStop?p.stop:p.take);
  }
  enforceDailyLimit();persist();
}
function maybeEnter(symbol){
  if(!$('autoToggle').checked||dailyLimitReached()||!isFresh(symbol))return;
  if(state.positions.length>=3||state.positions.some(p=>p.symbol===symbol))return;
  const sig=signalFor(symbol);
  const candle=state.candles[symbol]?.['1m']?.at(-1);
  if(!candle)return;
  const key=symbol+':'+candle.t;
  if(lastProcessedCandle[symbol]===candle.t)return;
  lastProcessedCandle[symbol]=candle.t;
  if(sig.side==='HOLD' || sig.score < Number($('minConfidence').value||65)){pendingEntries[symbol]=null;return;}
  const previous=pendingEntries[symbol];
  if(previous&&previous.side===sig.side&&candle.t-previous.t>=60000){
    openPosition(symbol,sig.side,sig);
    pendingEntries[symbol]=null;
  }else pendingEntries[symbol]={side:sig.side,t:candle.t};
}
function processMarketUpdate(symbol){
  managePositions();
  if(selected===symbol)showSignal(signalFor(symbol));
  maybeEnter(symbol);
  renderAll();
}
function stopAuto(){if(autoTimer)clearInterval(autoTimer);autoTimer=null;}
function startAuto(){
  if(dailyLimitReached()){toast('Daily loss limit is locked.');$('autoToggle').checked=false;return;}
  stopAuto();$('autoToggle').checked=true;toast('Auto paper trading enabled. The bot will wait for fresh, aligned signals.');
  // Scan all symbols whenever a new candle arrives; heartbeat also enforces risk controls.
  autoTimer=setInterval(()=>{managePositions();markets.forEach(m=>{if(isFresh(m.symbol))maybeEnter(m.symbol);});renderAll();},5000);
}
function binanceInterval(interval){return interval==='1m'?'1m':interval==='15m'?'15m':'1h';}
const BINANCE_REST_BASE='https://data-api.binance.vision/api/v3';
let cryptoPollTimer=null, cryptoBusy=false, lastHigherTfRefresh=0;
async function loadBinance(symbol,interval){
  const m=bySymbol(symbol),url=`${BINANCE_REST_BASE}/klines?symbol=${m.provider}&interval=${binanceInterval(interval)}&limit=300`;
  const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw new Error('Binance HTTP '+r.status);
  const rows=await r.json();
  if(!Array.isArray(rows)||!rows.length)throw new Error('Binance returned no candles');
  setCandles(symbol,interval,rows.map(x=>({t:x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5]})));
}
async function refreshCrypto(initial=false){
  if(cryptoBusy)return;
  cryptoBusy=true;
  const crypto=markets.filter(m=>m.cls==='Crypto');
  if(initial)crypto.forEach(m=>feedStatus[m.symbol]='Loading Binance candles…');
  renderAll();
  try{
    const higherDue=initial||Date.now()-lastHigherTfRefresh>=5*60*1000;
    for(const m of crypto){
      try{
        await loadBinance(m.symbol,'1m');
        if(higherDue){
          await loadBinance(m.symbol,'15m');
          await loadBinance(m.symbol,'1h');
        }
        feedStatus[m.symbol]='Binance REST feed · updating every 15 seconds';
        processMarketUpdate(m.symbol);
      }catch(e){
        feedStatus[m.symbol]='Binance data error: '+e.message;
      }
    }
    if(higherDue)lastHigherTfRefresh=Date.now();
  }finally{
    cryptoBusy=false;
    renderAll();
  }
}
function connectCrypto(){
  if(cryptoPollTimer)clearInterval(cryptoPollTimer);
  if(ws){try{ws.close();}catch{}ws=null;}
  refreshCrypto(true);
  // REST polling avoids WebSocket DNS/port restrictions on some mobile networks.
  cryptoPollTimer=setInterval(()=>{
    if(document.visibilityState==='visible')refreshCrypto(false);
  },15000);
}
async function fetchTwelve(symbol, interval) {
  if (!supabaseClient || !signedInUserId) {
    throw new Error('Sign in to load the platform Forex feed.');
  }
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError || !sessionData?.session) {
    throw new Error('Your login session has expired. Please sign in again.');
  }
  const url = new URL(`${window.SEESEE_SUPABASE_URL}/functions/v1/market-data`);
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('interval', interval);
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${sessionData.session.access_token}`,
      apikey: window.SEESEE_SUPABASE_PUBLISHABLE_KEY
    },
    cache: 'no-store'
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Market data request failed (${response.status}).`);
  if (!Array.isArray(data.values)) throw new Error('Twelve Data did not return candles.');
  return data.values.reverse().map(x => ({
    t: Date.parse(x.datetime), o: +x.open, h: +x.high,
    l: +x.low, c: +x.close, v: +(x.volume || 0)
  }));
}
async function refreshForex(initial = false) {
  const fx = markets.filter(m => m.cls === 'Forex');
  if (!signedInUserId) {
    fx.forEach(m => feedStatus[m.symbol] = 'Sign in to use the platform Forex feed');
    renderAll();
    return;
  }
  for (const m of fx) {
    try {
      const one = await fetchTwelve(m.provider, '1min');
      setCandles(m.symbol, '1m', one);
      feedStatus[m.symbol] = 'Secure platform Forex feed';
      lastFeedUpdate[m.symbol] = Date.now();
      if (initial || !state.candles[m.symbol]?.['15m']?.length || new Date().getMinutes() % 15 === 0) {
        const f15 = await fetchTwelve(m.provider, '15min');
        setCandles(m.symbol, '15m', f15);
      }
      if (initial || !state.candles[m.symbol]?.['1h']?.length || new Date().getMinutes() === 0) {
        const f1h = await fetchTwelve(m.provider, '1h');
        setCandles(m.symbol, '1h', f1h);
      }
      processMarketUpdate(m.symbol);
    } catch (error) {
      feedStatus[m.symbol] = 'Forex feed error: ' + error.message;
    }
  }
  renderAll();
}
function updateDailyLimitUi(){
  const select=$('dailyLimit');if(select)select.value='10';
  const note=document.createElement('small');note.id='dailyRiskLabel';note.className='hint';
  note.textContent='$1,000 maximum daily loss (10% of $10,000 demo start balance).';
  select?.closest('.two-fields')?.append(note);
}
function exportHistory(){
  const rows=[['Closed','Pair','Side','Entry','Exit','P/L','Reason','Source','Horizon'],...state.history.map(t=>[t.closed,t.symbol,t.side,t.entry,t.exit,t.pnl,t.reason,t.source,t.horizon])];
  const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download='see-see-trading-ai-v05-history.csv';a.click();URL.revokeObjectURL(url);
}
function newDemoSession(){
  if(!confirm('Start a new $10,000 demo session? Previous trade history will be preserved. Open positions will be closed and recorded.'))return;
  for(const p of [...state.positions])closePosition(p.id,'Closed at fresh-session reset',currentPrice(p.symbol));
  state.balance=START_BALANCE;state.sessionStartedAt=new Date().toISOString();state.dailyLockedDate=null;state.lastEntry={};
  $('autoToggle').checked=false;stopAuto();persist();renderAll();toast('Fresh $10,000 demo session started; all closed-trade history preserved.');
}

// UI wiring
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>{
  assetClass=b.dataset.class;selected=markets.find(m=>m.cls===assetClass).symbol;
  document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t===b));$('marketSelect').value=selected;renderAll();showSignal(signalFor(selected));
}));
$('marketSelect').innerHTML=markets.map(m=>`<option value="${m.symbol}">${m.symbol} · ${m.cls}</option>`).join('');
$('marketSelect').addEventListener('change',e=>selectMarket(e.target.value));
$('analyzeBtn').addEventListener('click',()=>showSignal(signalFor(selected)));
$('buyBtn').addEventListener('click',()=>{const s=signalFor(selected);if(s.side!=='BUY')return toast('Strategy does not confirm BUY. Manual demo order blocked by strategy filter.');openPosition(selected,'BUY',s,'Manual demo order');});
$('sellBtn').addEventListener('click',()=>{const s=signalFor(selected);if(s.side!=='SELL')return toast('Strategy does not confirm SELL. Manual demo order blocked by strategy filter.');openPosition(selected,'SELL',s,'Manual demo order');});
$('autoToggle').addEventListener('change',e=>e.target.checked?startAuto():(stopAuto(),renderAutomationStatus(),toast('Auto-trading paused.')));
$('dailyLimit').addEventListener('change',()=>{toast('Daily loss limit is fixed at $1,000 for this build.');updateDailyLimitUi();});
$('resetBtn').textContent='New $10k session';$('resetBtn').addEventListener('click',newDemoSession);
$('exportBtn').addEventListener('click',exportHistory);
updateDailyLimitUi();
persist();renderAll();
if(migrated)toast('Guest preview migrated old closed history; old open positions were archived.');
connectCrypto();
refreshForex(true);
fxTimer=setInterval(()=>refreshForex(false),60000);
refreshTimer=setInterval(()=>{markets.forEach(m=>{if(isFresh(m.symbol))managePositions();});renderAll();},3000);
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
window.addEventListener('resize',renderChart);
window.addEventListener('beforeunload',()=>{stopAuto();if(cryptoPollTimer)clearInterval(cryptoPollTimer);if(ws)ws.close();});

}

bootApp().catch(error => {
  console.error('See See Trading AI failed to start:', error);
  const status = document.getElementById('feedStatus');
  if (status) status.textContent = 'App startup error: ' + (error.message || 'Please refresh the page.');
});
