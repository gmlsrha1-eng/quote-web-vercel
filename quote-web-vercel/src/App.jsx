
import React, { useMemo, useState } from "react";

/*****************************************
 * 가공 견적 MVP — Clean Rewrite v1.0 (Web-only)
 *****************************************/

function isFiniteNum(x){ return typeof x === 'number' && Number.isFinite(x); }
function toNum(v, def=0){
  if (v === undefined || v === null) return def;
  if (typeof v === 'number') return Number.isFinite(v) ? v : def;
  try {
    const s = String(v);
    let i=0,j=s.length; const ws=c=>c===32||c===9||c===10||c===13||c===12||c===11;
    while(i<j && ws(s.charCodeAt(i))) i++; while(j>i && ws(s.charCodeAt(j-1))) j--; const t=s.slice(i,j);
    if (t === '') return def;
    const n = Number(t);
    return Number.isFinite(n) ? n : def;
  } catch { return def; }
}
function clamp(v, min, max){ const n = toNum(v, min); const lo=isFiniteNum(min)?min:-Infinity; const hi=isFiniteNum(max)?max:Infinity; return Math.min(Math.max(n, lo), hi); }
function fx(n, d=1){ const x = toNum(n, 0); return isFiniteNum(x) ? x.toFixed(d) : '0'; }
function money(n){ const x = toNum(n, 0); try { return x.toLocaleString(); } catch { return String(Math.round(x)); } }

const MATERIALS = {
  AL6061: { name:'AL6061', density:2.7, raw_krw_per_kg:7500, mmr:12.0, diff:0.95, defaultFinish:'anodize_clear' },
  SUS304: { name:'SUS304', density:8.0, raw_krw_per_kg:3500, mmr:5.5, diff:1.10, defaultFinish:'none' },
  POM:    { name:'POM (아세탈)', density:1.42, raw_krw_per_kg:4200, mmr:20.0, diff:0.90, defaultFinish:'none' },
};

const FINISHES = {
  none: { label:'없음', per_part:0, per_cm2:0, lead_add:0 },
  anodize_clear: { label:'아노다이징(무색)', per_part:1200, per_cm2:0, lead_add:2 },
  coating: { label:'코팅', per_part:800, per_cm2:0.03, lead_add:1 },
};

const PROC = { rate_krw_per_h:70000, setup_min:30, inspect_min_pp:2, qc_fix_min:5, pack_min_pp:1, oh:0.12, margin:0.18 };
const RUSH_POINTS = { 1:0.6, 3:0.35, 5:0.2, 7:0.0 };

function rushRate(days){
  const d = toNum(days, 7);
  const ks = Object.keys(RUSH_POINTS).map(Number).sort((a,b)=>a-b);
  if (d<=ks[0]) return RUSH_POINTS[ks[0]]; if (d>=ks[ks.length-1]) return RUSH_POINTS[ks[ks.length-1]];
  for (let i=0;i<ks.length-1;i++){ const d0=ks[i], d1=ks[i+1]; if (d>=d0 && d<=d1){ const t=(d-d0)/(d1-d0); return RUSH_POINTS[d0] + (RUSH_POINTS[d1]-RUSH_POINTS[d0])*t; } }
  return 0;
}
function discountRate(qty, max=0.35, half=50){ const q=Math.max(1, toNum(qty,1)); return max*(q/(q+half)); }

function geom(shape, L,W,H,D){
  const l=Math.max(0.1,toNum(L,0.1));
  if (shape==='block'){
    const w=Math.max(0.1,toNum(W,0.1)), h=Math.max(0.1,toNum(H,0.1));
    return { vol_mm3:l*w*h, area_mm2:2*(l*w + w*h + h*l) };
  } else {
    const d=Math.max(0.1,toNum(D,0.1)); const r=d/2; return { vol_mm3:Math.PI*r*r*l, area_mm2:2*Math.PI*r*l + 2*Math.PI*r*r };
  }
}

function machiningMinutes(g, mat, feat){
  const stock = g.vol_mm3 * 1.15; const removal_cm3 = Math.max((stock - g.vol_mm3)/1000, 0);
  let base = removal_cm3 / Math.max(toNum(mat.mmr, 0.01), 0.01);
  let f=1; const minHole=toNum(feat?.minHole,99), maxPocket=toNum(feat?.maxPocket,0), threadCount=Math.max(0,toNum(feat?.threadCount,0)), tol=toNum(feat?.tolerance,0.05);
  if (minHole<2.0) f*=1.15; if (maxPocket>10.0) f*=1.10; if (threadCount>0) f*=1+Math.min(threadCount*0.02,0.3); if (tol<=0.01) f*=1.2; else if (tol<=0.02) f*=1.1;
  return base * toNum(mat.diff,1) * f; // 분
}

export function estimate(params){
  const shape=params.shape==='cylinder'?'cylinder':'block';
  const mat = MATERIALS[params.materialKey] || MATERIALS.AL6061;
  const fin = FINISHES[params.finishKey] || FINISHES.none;
  const q = Math.max(1, toNum(params.qty, 1));
  const lead = Math.max(1, toNum(params.leadDays, 7));
  const g = geom(shape, params.length_mm, params.width_mm, params.height_mm, params.diameter_mm);
  const mmin = machiningMinutes(g, mat, params.features||{});

  const rate = toNum(PROC.rate_krw_per_h, 0);
  const timeBase = ((toNum(PROC.setup_min,0) + toNum(PROC.qc_fix_min,0) + toNum(PROC.pack_min_pp,0)*q)/60)*rate;
  const inspect = ((toNum(PROC.inspect_min_pp,0)*q)/60)*rate;
  const machining = ((mmin*q)/60)*rate;
  const vol_cm3 = g.vol_mm3/1000; const mass_kg = (toNum(mat.density,1)*vol_cm3)/1000; const material = mass_kg*toNum(mat.raw_krw_per_kg,0)*q;
  const area_cm2 = g.area_mm2/100; const finishCost = toNum(fin.per_part,0)*q + toNum(fin.per_cm2,0)*area_cm2*q;

  let timeCost = timeBase + inspect; if (params.cleanPack) timeCost += (5*q/60)*rate;
  const overhead = (timeCost + machining) * toNum(PROC.oh,0);
  const rush = (timeCost + machining + finishCost) * rushRate(lead);
  const variable = machining + material + finishCost; const dRate = discountRate(q);
  const discountedVariable = variable*(1-dRate);

  const subtotal = timeCost + overhead + discountedVariable + rush;
  const margin = subtotal * toNum(PROC.margin,0);
  const total = subtotal + margin; const unit = total/q;

  return {
    g,
    mmin,
    breakdown:{ timeCost:Math.round(timeCost), inspect:Math.round(inspect), machining:Math.round(machining), material:Math.round(material), finish:Math.round(finishCost), overhead:Math.round(overhead), rush:Math.round(rush), discountRate:dRate, subtotal:Math.round(subtotal), margin:Math.round(margin), total:Math.round(total), unit:Math.round(unit) }
  };
}

function Preview2D({ shape, L, W, H, D }){
  const l = clamp(L, 1, 500), w = clamp(W, 1, 500), h = clamp(H, 1, 500), d = clamp(D, 1, 500);
  const svgW = 360, svgH = 200;
  return (
    <div className="w-full h-80 rounded-2xl overflow-hidden border border-slate-200 bg-white">
      <svg width="100%" height="100%" viewBox={`0 0 ${svgW} ${svgH}`} className="text-slate-700">
        {shape==='block' ? (
          <>
            <rect x="60" y="40" width="220" height="120" fill="#cbd5e1" stroke="#334155" />
            <text x="170" y="30" textAnchor="middle" fontSize="12">L {l} mm</text>
            <text x="20" y="100" fontSize="12" transform="rotate(-90,20,100)">H {h} mm</text>
            <text x="170" y="190" textAnchor="middle" fontSize="12">W {w} mm</text>
          </>
        ) : (
          <>
            <circle cx="100" cy="100" r="40" fill="#cbd5e1" stroke="#334155" />
            <rect x="140" y="60" width="160" height="80" fill="#cbd5e1" stroke="#334155" />
            <text x="220" y="50" textAnchor="middle" fontSize="12">L {l} mm</text>
            <text x="100" y="155" textAnchor="middle" fontSize="12">D {d} mm</text>
          </>
        )}
      </svg>
    </div>
  );
}

function Num({ label, value, setValue, step="any" }){
  return (
    <div>
      <label className="text-sm">{label}</label>
      <input className="w-full mt-1 rounded-lg border-slate-300" type="number" step={step} value={value}
             onChange={e=>{
               const raw=e.target.value; const n=e.target.valueAsNumber; setValue(Number.isFinite(n)?n:toNum(raw,0));
             }} />
    </div>
  );
}
function Row({ left, right }){ return (
  <div className="flex items-center justify-between py-1"><span className="text-sm text-slate-600">{left}</span><span className="text-sm font-medium">{right}</span></div>
); }

export default function App(){
  const [shape, setShape] = useState('block');
  const [material, setMaterial] = useState('AL6061');
  const [finish, setFinish] = useState('none');
  const [qty, setQty] = useState(10);
  const [lead, setLead] = useState(7);
  const [clean, setClean] = useState(false);

  const [L, setL] = useState(100);
  const [W, setW] = useState(40);
  const [H, setH] = useState(20);
  const [D, setD] = useState(30);

  const [minHole, setMinHole] = useState(2.5);
  const [maxPocket, setMaxPocket] = useState(8);
  const [threadCount, setThreadCount] = useState(0);
  const [tol, setTol] = useState(0.05);

  function suggestFinish(){ setFinish(MATERIALS[material]?.defaultFinish || 'none'); }
  function suggestTol(){ if (material==='AL6061') setTol(0.02); else if (material==='SUS304') setTol(0.03); else setTol(0.05); }
  function suggestLead(){ const base = 7 + (finish==='anodize_clear'?2:0) + (finish==='coating'?1:0); setLead(base); }
  function suggestShape(){ if (toNum(W,0) && toNum(H,0)) setShape('block'); else setShape('cylinder'); }

  const features = { minHole, maxPocket, threadCount, tolerance: tol };
  const est = useMemo(()=>{
    try{
      return estimate({ shape, length_mm:L, width_mm:W, height_mm:H, diameter_mm:D, materialKey:material, finishKey:finish, qty, leadDays:lead, cleanPack:clean, features });
    }catch{ return null; }
  }, [shape,L,W,H,D,material,finish,qty,lead,clean,minHole,maxPocket,threadCount,tol]);

  const materialInfo = MATERIALS[material] || MATERIALS.AL6061; const finishInfo = FINISHES[finish] || FINISHES.none;

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 to-white text-slate-800 p-6">
      <div className="max-w-6xl mx-auto grid md:grid-cols-2 gap-6">
        <div className="space-y-4">
          <header className="flex items-center justify-between">
            <h1 className="text-2xl font-bold">가공 견적 실시간 계산 (Web)</h1>
          </header>

          <section className="p-4 bg-white rounded-2xl shadow-sm border border-slate-200 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm">형상</label>
                <select className="w-full mt-1 rounded-lg border-slate-300" value={shape} onChange={e=>setShape(e.target.value)}>
                  <option value="block">블록</option>
                  <option value="cylinder">원통</option>
                </select>
              </div>
              <div>
                <label className="text-sm">재료</label>
                <select className="w-full mt-1 rounded-lg border-slate-300" value={material} onChange={e=>setMaterial(e.target.value)}>
                  {Object.keys(MATERIALS).map(k=> (<option key={k} value={k}>{MATERIALS[k].name}</option>))}
                </select>
              </div>

              {shape==='block' ? (<>
                <Num label="길이 L (mm)" value={L} setValue={setL} />
                <Num label="폭 W (mm)" value={W} setValue={setW} />
                <Num label="높이 H (mm)" value={H} setValue={setH} />
              </>) : (<>
                <Num label="길이 L (mm)" value={L} setValue={setL} />
                <Num label="지름 D (mm)" value={D} setValue={setD} />
                <div className="opacity-60 text-sm mt-6">* 원통은 지름과 길이만 입력</div>
              </>)}

              <div>
                <label className="text-sm">후처리</label>
                <select className="w-full mt-1 rounded-lg border-slate-300" value={finish} onChange={e=>setFinish(e.target.value)}>
                  {Object.keys(FINISHES).map(k=> (<option key={k} value={k}>{FINISHES[k].label}</option>))}
                </select>
                <div className="flex gap-2 mt-2">
                  <button className="text-xs px-2 py-1 rounded bg-slate-100 hover:bg-slate-200" onClick={suggestFinish}>재료 기반 추천</button>
                  <button className="text-xs px-2 py-1 rounded bg-slate-100 hover:bg-slate-200" onClick={suggestLead}>납기 추천</button>
                </div>
              </div>

              <Num label="수량 (ea)" value={qty} setValue={(v)=>setQty(Math.max(1, toNum(v,1)))} />

              <div>
                <label className="text-sm">납기 (일)</label>
                <input className="w-full mt-1 rounded-lg border-slate-300" type="number" value={lead} onChange={e=>setLead(Math.max(1, toNum(e.target.value,7)))} />
              </div>

              <div className="col-span-2 grid grid-cols-4 gap-3 pt-2">
                <Num label="최소 홀 ø (mm)" value={minHole} setValue={setMinHole} />
                <Num label="최대 포켓 깊이 (mm)" value={maxPocket} setValue={setMaxPocket} />
                <Num label="나사 수 (ea)" value={threadCount} setValue={(v)=>setThreadCount(Math.max(0, toNum(v,0)))} />
                <div>
                  <label className="text-sm">일반 공차 (mm)</label>
                  <input className="w-full mt-1 rounded-lg border-slate-300" type="number" step="0.01" value={tol} onChange={e=>setTol(Math.max(0.001, toNum(e.target.value,0.05)))} />
                  <div className="flex gap-2 mt-2">
                    <button className="text-xs px-2 py-1 rounded bg-slate-100 hover:bg-slate-200" onClick={suggestTol}>공차 추천</button>
                    <button className="text-xs px-2 py-1 rounded bg-slate-100 hover:bg-slate-200" onClick={suggestShape}>형상 추천</button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <Preview2D shape={shape} L={L} W={W} H={H} D={D} />
        </div>

        <div className="space-y-4">
          <section className="p-4 bg-white rounded-2xl shadow-sm border border-slate-200">
            <h2 className="text-lg font-semibold mb-3">예상 단가 & 비용 구성</h2>
            {est ? (
              <div>
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="p-3 bg-slate-50">
                    <div className="text-3xl font-bold">{money(est.breakdown.unit)} <span className="text-base font-medium">KRW/ea</span></div>
                    <div className="text-slate-500 text-sm">예상 총액 {money(est.breakdown.total)} KRW (수량 {money(qty)}ea)</div>
                  </div>
                  <div className="p-3">
                    <Row left="셋업/검사/포장(시간)" right={`${money(est.breakdown.timeCost)} KRW`} />
                    <Row left="가공비(시간×수량)" right={`${money(est.breakdown.machining)} KRW`} />
                    <Row left="소재비" right={`${money(est.breakdown.material)} KRW`} />
                    <Row left="후처리비" right={`${money(est.breakdown.finish)} KRW`} />
                    <Row left="간접비" right={`${money(est.breakdown.overhead)} KRW`} />
                    <Row left="납기 프리미엄" right={`${money(est.breakdown.rush)} KRW`} />
                    <Row left="수량 할인율(가변비)" right={`${Math.round(est.breakdown.discountRate*100)}%`} />
                    <div className="border-t mt-2 pt-2">
                      <Row left="소계" right={`${money(est.breakdown.subtotal)} KRW`} />
                      <Row left="마진" right={`${money(est.breakdown.margin)} KRW`} />
                      <div className="flex items-center justify-between py-1 text-lg font-semibold">
                        <span>총액</span>
                        <span>{money(est.breakdown.total)} KRW</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (<div className="text-sm text-rose-600">계산 중 오류가 발생했습니다. 입력값을 확인해주세요.</div>)}
          </section>
        </div>
      </div>
    </div>
  );
}
