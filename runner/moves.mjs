// 예상 동작 멈춤 (api 155): 결정적 순간에 영상을 멈추고, 선수 몸을 빨강·파랑으로 칠해 다음 동작 쪽으로 먼저 움직여 보여 줘요 (look ghost),
// 또는 선수만 컬러로 남기고 무게중심·화살표·손글씨를 얹어요 (look point).
// 사람 나누기·움직임 재기·그리기는 모두 맥 Vision 으로 해요 (무료, 인터넷 없음). 방향은 지어내지 않고 바로 뒤 약 0.7초 화면에서 실제로 움직인 만큼을 재요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { FFMPEG, StepError, StopError, run, ff, probe, exists, lastLines } from './util.mjs';

export const MOVE_LOOKS = ['ghost', 'point'], MOVE_PARTS = ['all', 'upper', 'near'];
export const MOVE_HOLD = 3.4, MOVE_MAX = 8, MOVE_STEP = 0.12, MOVE_SHOTS = 6;
const r2 = n => Math.round(n * 100) / 100, r1 = n => Math.round(n * 10) / 10;
const lim = (v, lo, hi, d) => { const n = v == null || v === '' ? NaN : +v; return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
// 저장할 값 다듬기. 자리는 완성 화면(1080x1920) 좌표, rot 은 상체가 기우는 각도(도, + = 오른쪽으로)
export function movesClean(list, d, t0 = 2.2, { W = 1080, H = 1920 } = {}) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    if (!m || typeof m !== 'object' || !Number.isFinite(+m.t)) continue;
    const who = [0, 1].map(i => { const p = (Array.isArray(m.who) ? m.who[i] : null) || {};
      return { on: p.on !== false && Number.isFinite(+p.x) && Number.isFinite(+p.y) && p.x != null && p.y != null, x: Math.round(lim(p.x, 0, W, W / 2)), y: Math.round(lim(p.y, 0, H, H / 2)),
        dx: Math.round(lim(p.dx, -500, 500, 0)), dy: Math.round(lim(p.dy, -500, 500, 0)), rot: Math.round(lim(p.rot, -60, 60, 0)), part: MOVE_PARTS.includes(p.part) ? p.part : 'all', r: Math.round(lim(p.r, 50, 400, 150)) }; });
    if (!who.some(p => p.on)) continue;
    const t = r2(lim(m.t, t0, Math.max(t0, d - 0.35), t0));
    if (out.some(o => Math.abs(o.t - t) < 0.5)) continue;   // 거의 같은 순간에 두 번 멈추지 않아요
    out.push({ t, hold: r1(lim(m.hold, 2, 4, MOVE_HOLD)), look: MOVE_LOOKS.includes(m.look) ? m.look : 'ghost', note: String(m.note || '').replace(/[\r\n{}\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24), who });
  }
  return out.sort((a, b) => a.t - b.t).slice(0, MOVE_MAX);
}
// 동그라미 멈춤 목록에 예상 동작 멈춤을 끼워요. 같은 순간이면 한 번만 멈춰요 (예상 동작 쪽 시각·길이)
export function withMoves(holds, moves) {
  const mv = (moves || []).map(m => ({ t: m.t, h: m.hold, move: m }));
  return [...(holds || []).filter(h => !mv.some(m => Math.abs(m.t - h.t) < 0.2)), ...mv].sort((a, b) => a.t - b.t);
}
// 후보 고르기: 두 선수가 따로 또렷하게 잡힌 장면만, 서로 1.5초 넘게 떨어지게. rows = [{t, people:[{area,x,y}]}]
export function pickMoments(rows, cuts, n = 6) {
  const cut = t => (cuts || []).find(c => t >= c[0] - 1e-6 && t < c[1]);
  const S = rows.map(r => { const p = [...(r.people || [])].sort((a, b) => b.area - a.area), c = cut(r.t);
    if (p.length < 2 || p[1].area < 0.04 || p[1].area < p[0].area * 0.35) return null;       // 관중·코치처럼 작은 사람은 상대 선수로 보지 않아요
    if (cuts && cuts.length && (!c || r.t < c[0] + 0.1 || r.t + MOVE_STEP * (MOVE_SHOTS - 1) > c[1])) return null;   // 장면이 바뀌면 "다음 동작"을 잴 수 없어요
    return { t: r.t, s: Math.sqrt(p[1].area) * Math.max(0.05, 1 - 2 * Math.max(p[0].fuzz || 0, p[1].fuzz || 0)) * (1 - 0.5 * Math.max(0, (p[2]?.area || 0) / p[1].area)) }; }).filter(Boolean).sort((a, b) => b.s - a.s);
  const out = []; for (const x of S) { if (out.length >= n) break; if (out.every(o => Math.abs(o.t - x.t) >= 1.5)) out.push(x); }
  return out;
}

const SWIFT = String.raw`
import Vision
import CoreImage
import CoreText
import ImageIO
import Foundation
struct Bad: Error { let m:String }
let ci=CIContext()
func load(_ f:String) throws -> CGImage { guard let s=CGImageSourceCreateWithURL(URL(fileURLWithPath:f) as CFURL,nil), let i=CGImageSourceCreateImageAtIndex(s,0,nil) else { throw Bad(m:"그림을 못 읽었어요") }; return i }
func rgba(_ im:CGImage) -> [UInt8] { let w=im.width,h=im.height; var b=[UInt8](repeating:0,count:w*h*4)
  b.withUnsafeMutableBytes { p in let c=CGContext(data:p.baseAddress,width:w,height:h,bitsPerComponent:8,bytesPerRow:w*4,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!; c.draw(im,in:CGRect(x:0,y:0,width:w,height:h)) }
  return b }
struct Man { var m:[Float]; var fuzz:Double; var area:Double; var x:Double; var y:Double; var x0:Double; var y0:Double; var x1:Double; var y1:Double }
// 사람마다 마스크 하나씩 (그림 크기 그대로, 0~1)
func men(_ im:CGImage) throws -> [Man] {
  let W=im.width,H=im.height,h=VNImageRequestHandler(cgImage:im),r=VNGeneratePersonInstanceMaskRequest(); try h.perform([r])
  guard let o=r.results?.first else { return [] }
  var out:[Man]=[]
  for i in o.allInstances {
    let px=try o.generateScaledMaskForImage(forInstances:IndexSet(integer:i),from:h)
    CVPixelBufferLockBaseAddress(px,.readOnly); defer { CVPixelBufferUnlockBaseAddress(px,.readOnly) }
    let w=CVPixelBufferGetWidth(px),hh=CVPixelBufferGetHeight(px),row=CVPixelBufferGetBytesPerRow(px)/4,p=CVPixelBufferGetBaseAddress(px)!.assumingMemoryBound(to:Float.self)
    var m=[Float](repeating:0,count:W*H),n=0.0,soft=0.0,sx=0.0,sy=0.0,a=1e9,b=1e9,c = -1.0,d = -1.0
    for y in 0..<H { let yy=min(hh-1,y*hh/H); for x in 0..<W { let v=p[yy*row+min(w-1,x*w/W)]; m[y*W+x]=y<H-4 ? v : 0; if v>0.15&&v<0.85 { soft+=1 }; if v>0.5 { n+=1; sx+=Double(x); sy+=Double(y); a=min(a,Double(x)); b=min(b,Double(y)); c=max(c,Double(x)); d=max(d,Double(y)) } } }
    if n>Double(W*H)*0.01 { out.append(Man(m:m,fuzz:soft/n,area:n/Double(W*H),x:sx/n,y:sy/n,x0:a,y0:b,x1:c,y1:d)) }
  }
  return out.sorted { $0.area>$1.area }
}
// 점에서 가장 가까운 사람. 점이 몸 위면 그 사람
func near(_ L:[Man],_ x:Double,_ y:Double,_ W:Int,_ H:Int) -> Int? {
  let i=min(H-1,max(0,Int(y)))*W+min(W-1,max(0,Int(x)))
  if let k=L.indices.max(by:{ L[$0].m[i]<L[$1].m[i] }), L[k].m[i]>0.4 { return k }
  return L.indices.min(by:{ hypot(L[$0].x-x,L[$0].y-y)<hypot(L[$1].x-x,L[$1].y-y) })
}
func med(_ a:[Double]) -> Double { if a.isEmpty { return 0 }; let s=a.sorted(); return s[s.count/2] }
// 엉덩이·어깨 자리: 마스크 높이 58% 띠와 위 22% 띠의 한가운데
func band(_ p:Man,_ a:Double,_ b:Double,_ W:Int) -> (Double,Double) { let h=p.y1-p.y0; var xs:[Double]=[]; var y=Int(p.y0+h*a); let e=Int(p.y0+h*b)
  while y<=e { var x=Int(p.x0); while x<=Int(p.x1) { if p.m[y*W+x]>0.5 { xs.append(Double(x)) }; x+=4 }; y+=4 }
  return (xs.isEmpty ? p.x : med(xs), p.y0+h*(a+b)/2) }
func hip(_ p:Man,_ W:Int) -> (Double,Double) { band(p,0.52,0.64,W) }
func top(_ p:Man,_ W:Int) -> (Double,Double) { band(p,0.12,0.30,W) }
func say(_ o:Any) throws { print(String(data:try JSONSerialization.data(withJSONObject:o),encoding:.utf8)!) }
// a 의 각 점이 b 에서 어디로 갔는지
func flow(_ a:CGImage,_ b:CGImage) throws -> (Double,Double)->(Double,Double) {
  let q=VNGenerateOpticalFlowRequest(targetedCGImage:b,options:[:]); q.computationAccuracy = .high
  try VNImageRequestHandler(cgImage:a).perform([q])
  guard let px=q.results?.first?.pixelBuffer else { throw Bad(m:"움직임을 못 쟀어요") }
  CVPixelBufferLockBaseAddress(px,.readOnly); defer { CVPixelBufferUnlockBaseAddress(px,.readOnly) }
  let w=CVPixelBufferGetWidth(px),h=CVPixelBufferGetHeight(px),row=CVPixelBufferGetBytesPerRow(px)/4,p=CVPixelBufferGetBaseAddress(px)!.assumingMemoryBound(to:Float.self)
  var v=[Float](repeating:0,count:w*h*2); for y in 0..<h { for x in 0..<(w*2) { v[y*w*2+x]=p[y*row+x] } }
  let kx=Double(w)/Double(a.width),ky=Double(h)/Double(a.height)
  return { x,y in let i=(min(h-1,max(0,Int(y*ky)))*w+min(w-1,max(0,Int(x*kx))))*2; return (Double(v[i])/kx,Double(v[i+1])/ky) }
}
// Vision 이 주는 값은 자기 안쪽 해상도 기준이라 그림 크기마다 배율이 달라요 → 아는 만큼(32px) 밀어 본 그림으로 눈금을 맞춰요
func gauge(_ a:CGImage) throws -> (Double,Double) {
  func push(_ x:Int,_ y:Int)->CGImage { let c=CGContext(data:nil,width:a.width,height:a.height,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!; c.draw(a,in:CGRect(x:x,y:-y,width:a.width,height:a.height)); return c.makeImage()! }
  func one(_ x:Int,_ y:Int) throws -> Double { let f=try flow(a,push(x,y)); var v:[Double]=[]; for i in 3...7 { for j in 3...7 { let d=f(Double(a.width*i)/10,Double(a.height*j)/10); v.append(x>0 ? d.0:d.1) } }; return med(v) }
  let x=try one(32,0),y=try one(0,32); return (x>3 ? 32/x : 1,y>3 ? 32/y : 1)
}
// 네모 흐리기 두 번 (가장자리 다듬기·테두리·맞닿은 곳 찾기)
func blur(_ m:[Float],_ r:Int,_ W:Int,_ H:Int)->[Float]{ var a=m,b=m; let q=1/Float(2*r+1)
  for _ in 0..<2 {
    for y in 0..<H { var s:Float=0; for x in -r...r { s+=a[y*W+max(0,min(W-1,x))] }; for x in 0..<W { b[y*W+x]=s*q; s+=a[y*W+min(W-1,x+r+1)]-a[y*W+max(0,x-r)] } }
    for x in 0..<W { var s:Float=0; for y in -r...r { s+=b[max(0,min(H-1,y))*W+x] }; for y in 0..<H { a[y*W+x]=s*q; s+=b[min(H-1,y+r+1)*W+x]-b[max(0,y-r)*W+x] } }
  }; return a }
// 떨어져 있는 작은 조각(뒤에 있는 사람 등)은 지워요: 가장 큰 덩어리의 12% 이상만 남김
func solid(_ m:[Float],_ W:Int,_ H:Int)->[Float]{ var id=[Int32](repeating:0,count:W*H),n:[Int]=[0],st:[Int]=[]
  for i in 0..<(W*H) where m[i]>0.5&&id[i]==0 { let k=Int32(n.count); n.append(0); id[i]=k; st=[i]
    while let j=st.popLast() { n[Int(k)]+=1; let x=j%W; for q in [x>0 ? j-1 : -1,x<W-1 ? j+1 : -1,j-W,j+W] where q>=0&&q<W*H&&m[q]>0.5&&id[q]==0 { id[q]=k; st.append(q) } } }
  let big=n.max() ?? 0; return m.indices.map{ id[$0]>0&&n[Int(id[$0])]*100>=big*12 ? 1 : 0 } }
func ss(_ x:Double)->Double{let t=max(0,min(1,x));return t*t*(3-2*t)}
func seg(_ x:Double,_ y:Double,_ a:(Double,Double),_ b:(Double,Double))->Double{let vx=b.0-a.0,vy=b.1-a.1,t=max(0,min(1,((x-a.0)*vx+(y-a.1)*vy)/max(1e-6,vx*vx+vy*vy)));return hypot(x-a.0-t*vx,y-a.1-t*vy)}
let A=CommandLine.arguments
do {
  if A[1]=="find" {   // find 그림…  → 장면마다 사람 목록
    var rows:[Any]=[]
    for f in A[2...] { try autoreleasepool { let im=try load(f),W=Double(im.width),H=Double(im.height); rows.append(try men(im).map { ["area":$0.area,"fuzz":$0.fuzz,"x":$0.x/W,"y":$0.y/H] }) } }
    try say(rows)
  } else if A[1]=="look" {   // look 겹쳐볼그림.png 점들("x,y;x,y" 또는 -) f0 f1 …  → 두 선수의 자리와 실제로 움직인 만큼 (0~1 비율)
    let F=try A[4...].map(load),W=F[0].width,H=F[0].height,L=try men(F[0]); var pick:[Int]=[]
    if A[3] != "-" { for s in A[3].split(separator:";") { let q=s.split(separator:",").map{Double($0) ?? 0}; if let k=near(L,q[0]*Double(W),q[1]*Double(H),W,H), !pick.contains(k) { pick.append(k) } } }
    for k in L.indices where pick.count<2 && !pick.contains(k) && L[k].area>0.03 { pick.append(k) }
    if A[3]=="-" { pick.sort { L[$0].x<L[$1].x } }
    let fl=try zip(F,F.dropFirst()).map(flow),G=try gauge(F[0])
    func go(_ x:Double,_ y:Double)->(Double,Double){ var a=x,b=y; for f in fl { let d=f(a,b); a+=d.0*G.0; b+=d.1*G.1 }; return (a-x,b-y) }
    var bx:[Double]=[],by:[Double]=[]
    for y in stride(from:8,to:H,by:16) { for x in stride(from:8,to:W,by:16) where L.allSatisfy({$0.m[y*W+x]<0.1}) { let d=go(Double(x),Double(y)); bx.append(d.0); by.append(d.1) } }
    let cam=(med(bx),med(by)),shaky=med(bx.map{abs($0-cam.0)})+med(by.map{abs($0-cam.1)}),Z=try men(F[F.count-1]); var men2:[Any]=[]
    for k in pick { let p=L[k],hp=hip(p,W),tp=top(p,W),hh=p.y1-p.y0; var lx:[Double]=[],ly:[Double]=[],ux:[Double]=[],uy:[Double]=[],hit=0.0,all=0.0
      for y in stride(from:Int(p.y0),through:Int(p.y1),by:8) { for x in stride(from:Int(p.x0),through:Int(p.x1),by:8) where p.m[y*W+x]>0.6 { let r=(Double(y)-p.y0)/hh; if r<0.35 || (r>0.45&&r<0.75) { let d=go(Double(x),Double(y)),zx=Int(Double(x)+d.0),zy=Int(Double(y)+d.1); if zx>=0&&zy>=0&&zx<W&&zy<H-4 { all+=1; if Z.contains(where:{$0.m[zy*W+zx]>0.5}) { hit+=1 } }; if r<0.35 { ux.append(d.0-cam.0); uy.append(d.1-cam.1) } else { lx.append(d.0-cam.0); ly.append(d.1-cam.1) } } } }
      let t=(med(lx),med(ly)),u=(med(ux)-t.0,med(uy)-t.1),v=(tp.0-hp.0,tp.1-hp.1),rot=max(-0.9,min(0.9,(v.0*u.1-v.1*u.0)/max(1,v.0*v.0+v.1*v.1)))
      men2.append(["trust":all>0 ? hit/all*max(0,1-shaky/200) : 0,"x":p.x/Double(W),"y":p.y/Double(H),"area":p.area,"cutL":p.x0<=2,"cutR":p.x1>=Double(W-3),"dx":t.0/Double(W),"dy":t.1/Double(H),"rot":rot*180 / .pi,"hip":[hp.0/Double(W),hp.1/Double(H)],"top":[tp.0/Double(W),tp.1/Double(H)]]) }
    var px=rgba(F[0]); let C:[[Double]]=[[255,45,30],[30,60,255]]
    for i in 0..<(W*H) { for (n,k) in pick.enumerated() { let a=Double(max(0,min(1,(L[k].m[i]-0.11)/0.27)))*0.6; if a>0 { for j in 0..<3 { px[i*4+j]=UInt8(Double(px[i*4+j])*(1-a)+C[n][j]*a) } } } }
    let im=px.withUnsafeMutableBytes { CGContext(data:$0.baseAddress,width:W,height:H,bitsPerComponent:8,bytesPerRow:W*4,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!.makeImage()! }
    let o=CGImageDestinationCreateWithURL(URL(fileURLWithPath:A[2]) as CFURL,"public.jpeg" as CFString,1,nil)!; CGImageDestinationAddImage(o,im,nil); CGImageDestinationFinalize(o)
    try say(["people":men2,"found":L.count])
  } else if A[1]=="draw" {   // draw spec.json : 멈춘 장면 움직임을 ffmpeg 로 바로 보내 mp4 로
    let S=try JSONSerialization.jsonObject(with:Data(contentsOf:URL(fileURLWithPath:A[2]))) as! [String:Any]
    func s(_ k:String)->String { S[k] as! String }; func d(_ o:[String:Any],_ k:String)->Double { (o[k] as? NSNumber)?.doubleValue ?? 0 }
    let bi=try load(s("base")),W=bi.width,H=bi.height,B=rgba(bi),F=rgba(try load(s("full"))),K=rgba(try load(s("black"))),Q=rgba(try load(s("white")))
    guard F.count==B.count,K.count==B.count,Q.count==B.count else { throw Bad(m:"그림 크기가 서로 달라요") }
    let L=try men(bi),hold=d(S,"hold"),N=Int((hold*30).rounded()),ghost=s("look")=="ghost",keep=(S["keep"] as? [NSNumber] ?? []).map{$0.intValue}
    func fix<T>(_ a:[T])->UnsafeMutablePointer<T> { let p=UnsafeMutablePointer<T>.allocate(capacity:max(1,a.count)); p.initialize(from:a,count:a.count); return p }
    struct P { var m:UnsafeMutablePointer<Float>; var e:UnsafeMutablePointer<Float>; var hx=0.0,hy=0.0,tx=0.0,ty=0.0,span=1.0,ang=0.0,dx=0.0,dy=0.0; var c:[Double] }
    var men1:[P]=[],used:[Int]=[]
    for (n,o) in (S["who"] as! [[String:Any]]).enumerated() where (o["on"] as? Bool)==true { let x=d(o,"x"),y=d(o,"y"); guard let k=near(L,x,y,W,H) else { continue }
      let part=o["part"] as? String ?? "all",q=L[k],hp=hip(q,W),tp=top(q,W),r=d(o,"r"); if part=="all" && used.contains(k) { continue }; used.append(k)
      var p=P(m:fix(ghost ? solid(q.m.indices.map{ i in q.m[i]>0.28 && !L.indices.contains(where:{ $0 != k && L[$0].m[i]>q.m[i] }) ? 1 : 0 },W,H) : q.m.map{max(0,min(1,($0-0.35)/0.3))}),e:fix([Float]()),c:n==0 ? [255,22,30]:[0,92,255]); p.hx=hp.0; p.hy=hp.1; p.tx=tp.0; p.ty=tp.1; p.span=max(60,(hp.1-tp.1)*0.9); p.ang=d(o,"rot") * .pi/180; p.dx=d(o,"dx"); p.dy=d(o,"dy")
      if part != "all" { for yy in 0..<H { for xx in 0..<W { let i=yy*W+xx; if p.m[i]>0 { let a=part=="upper" ? (hp.1+30-Double(yy))/60 : (r+14-hypot(Double(xx)-x,Double(yy)-y))/28; p.m[i]*=Float(max(0,min(1,a))) } } } }
      if part=="near" { p.hx=x; p.hy=y; p.tx=x; p.ty=y-r; p.span=1 }
      if ghost { for yy in max(0,H-6)..<H { for xx in 0..<W { p.m[yy*W+xx]=p.m[(H-7)*W+xx] } }   // 화면 끝에 테두리가 생기지 않게
        let core=blur(Array(UnsafeBufferPointer(start:p.m,count:W*H)),4,W,H).map{max(0,min(1,($0-0.42)/0.16))},rim=blur(core,7,W,H).map{max(0,min(1,($0-0.02)/0.10))}
        p.m.deallocate(); p.m=fix(core); p.e=fix(rim) }
      men1.append(p) }
    if men1.isEmpty { throw Bad(m:"이 순간에는 선수를 못 찾았어요") }
    var all=[Float](repeating:0,count:W*H); for p in men1 { for i in 0..<(W*H) { all[i]=max(all[i],p.m[i]) } }
    // 색칠은 두 선수가 맞닿은 곳(맞잡은 손)에서 동그랗게 시작해요
    var hit=(men1[0].tx,men1[0].ty+(men1[0].hy-men1[0].ty)*0.4)
    if ghost && men1.count>1 { let a=blur(Array(UnsafeBufferPointer(start:men1[0].m,count:W*H)),40,W,H),b=blur(Array(UnsafeBufferPointer(start:men1[1].m,count:W*H)),40,W,H); var top:Float=0
      for y in stride(from:0,to:H,by:6) { for x in stride(from:0,to:W,by:6) { let v=a[y*W+x]*b[y*W+x]; if v>top { top=v; hit=(Double(x),Double(y)) } } }
      if top==0 { hit=((men1[0].hx+men1[1].hx)/2,(men1[0].ty+men1[1].ty)/2) } }
    // 자막: 빨강·파랑 모양은 아래쪽 검은 띠에 크게 (선수를 덜 가리게), 선수만 컬러 모양은 손글씨 (노랑, 어두운 테두리)
    var note=[UInt8](repeating:0,count:W*H*4); let txt=s("note"); var nx0=0.0,nx1=1.0,bar=(0.0,0.0)
    if ghost && !txt.isEmpty { note.withUnsafeMutableBytes { raw in
      let g=CGContext(data:raw.baseAddress,width:W,height:H,bitsPerComponent:8,bytesPerRow:W*4,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
      let gm=CTFontCopyPostScriptName(CTFontCreateWithName("GmarketSansTTFBold" as CFString,20,nil)) as String,face=gm=="GmarketSansTTFBold" ? gm : "AppleSDGothicNeo-Heavy"
      func line(_ q:String,_ z:Double)->CTLine { let a=NSMutableAttributedString(string:q,attributes:[.init(kCTFontAttributeName as String):CTFontCreateWithName(face as CFString,z,nil),.init(kCTForegroundColorAttributeName as String):CGColor(red:1,green:1,blue:1,alpha:1)])
        for (w,c) in [("빨강",CGColor(red:1,green:0.2,blue:0.2,alpha:1)),("파랑",CGColor(red:0.2,green:0.56,blue:1,alpha:1))] { var at=(q as NSString).range(of:w); while at.location != NSNotFound { a.addAttribute(.init(kCTForegroundColorAttributeName as String),value:c,range:at); let e=at.location+at.length; at=(q as NSString).range(of:w,options:[],range:NSRange(location:e,length:(q as NSString).length-e)) } }
        return CTLineCreateWithAttributedString(a) }
      func wide(_ q:String,_ z:Double)->Double { CTLineGetTypographicBounds(line(q,z),nil,nil,nil) }
      // 길면 가운데 가까운 빈칸에서 두 줄로
      var rows=[txt]; if wide(txt,84)>Double(W)-120 { let ws=txt.split(separator:" ").map(String.init); if ws.count>1 { let cut=(1..<ws.count).min(by:{ k,l in func u(_ n:Int)->Double { max(wide(ws[..<n].joined(separator:" "),84),wide(ws[n...].joined(separator:" "),84)) }; return u(k)<u(l) })!; rows=[ws[..<cut].joined(separator:" "),ws[cut...].joined(separator:" ")] } }
      var z=rows.count>1 ? 76.0 : 84.0; let mw=rows.map{wide($0,z)}.max()!; if mw>Double(W)-100 { z*=(Double(W)-100)/mw }; if H<1300 { z=min(z,rows.count>1 ? 54 : 68) }   // 낮은 화면은 띠도 낮게
      let lh=z*1.28,pad=H<1300 ? 16.0 : 27.0,bh=lh*Double(rows.count)+pad*2,foot=d(S,"foot"); bar=(Double(H)-foot-bh,Double(H)-foot); nx0=0; nx1=Double(W)
      for (n,q) in rows.enumerated() { let w=wide(q,z); g.textPosition=CGPoint(x:(Double(W)-w)/2,y:Double(H)-(bar.0+pad+lh*Double(n)+lh*0.5+z*0.35)); CTLineDraw(line(q,z),g) } } }
    if !ghost && !txt.isEmpty { note.withUnsafeMutableBytes { raw in
      let g=CGContext(data:raw.baseAddress,width:W,height:H,bitsPerComponent:8,bytesPerRow:W*4,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
      func line(_ z:Double,_ stroke:Bool)->CTLine { let f=CTFontCreateWithName("NanumPen" as CFString,z,nil),y=CGColor(red:1,green:0.82,blue:0.22,alpha:1),k=CGColor(red:0,green:0,blue:0,alpha:0.85)
        return CTLineCreateWithAttributedString(NSAttributedString(string:txt,attributes:[.init(kCTFontAttributeName as String):f,.init(kCTForegroundColorAttributeName as String):y,.init(kCTStrokeColorAttributeName as String):stroke ? k:y,.init(kCTStrokeWidthAttributeName as String):stroke ? 14.0:-3.0])) }
      var z=112.0; let w0=CTLineGetTypographicBounds(line(z,false),nil,nil,nil); if w0>Double(W)-90 { z*=(Double(W)-90)/w0 }
      let w=CTLineGetTypographicBounds(line(z,false),nil,nil,nil); nx0=Double(W)/2-w/2; nx1=nx0+w
      let at=CGAffineTransform(translationX:nx0,y:Double(H)-max(z*1.05,Double(H)*(d(S,"noteY")))).rotated(by:0.035); g.concatenate(at)
      for k in [true,false] { g.textPosition = .zero; CTLineDraw(line(z,k),g) } } }
    let pr=Process(); pr.executableURL=URL(fileURLWithPath:s("ffmpeg")); pr.arguments=["-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s","\(W)x\(H)","-r","30","-i","-"]+(S["out"] as! [String])
    let pipe=Pipe(); pr.standardInput=pipe; signal(SIGPIPE,SIG_IGN); try pr.run()
    let outP=UnsafeMutablePointer<UInt8>.allocate(capacity:W*H*3),Bp=fix(B),Fp=fix(F),Kp=fix(K),Qp=fix(Q),noteP=fix(note),allP=fix(all)
    let end=hold-0.8,go=min(1.15,end-0.55)
    for n in 0..<N { let t=Double(n)/30
      let g=ss(t/0.25)*(1-ss((t-(hold-0.25))/0.25)),sp=go/1.15,rad=ss((t-0.2*sp)/(0.25*sp))*135+ss((t-0.65*sp)/(0.45*sp))*Double(W+H),k=ss((t-go)/max(0.4,end-go)),fade=1-ss((t-(hold-0.5))/0.35),ln=ss((t-(ghost ? 0.9*sp : 0.65))/0.25)*fade
      // 선: ghost = 상체 각도 (처음 선은 흐리게 남고 새 선이 돌아가요), point = 무게중심 + 화살표
      struct Ln { var a:(Double,Double); var b:(Double,Double); var w:Double; var o:Double; var dash=false }
      struct Arc { var x:Double; var y:Double; var r:Double; var a:Double; var b:Double }; var arcs:[Arc]=[]
      var lines:[Ln]=[],com:[(Double,Double)]=[]
      for p in men1 {
        if ghost { if abs(p.ang)>0.12 && p.span != 1 { let L0=1.1,v=(p.tx-p.hx,p.ty-p.hy),th=p.ang*k,o=(p.hx+p.dx*k,p.hy+p.dy*k),a0=atan2(v.1,v.0),len=hypot(v.0,v.1)
          if k>0.02 { lines.append(Ln(a:o,b:(o.0+v.0*L0,o.1+v.1*L0),w:4,o:0.95*ln,dash:true)); arcs.append(Arc(x:o.0,y:o.1,r:len*0.7,a:min(a0,a0+th),b:max(a0,a0+th))) }
          lines.append(Ln(a:o,b:(o.0+(v.0*cos(th)-v.1*sin(th))*L0,o.1+(v.0*sin(th)+v.1*cos(th))*L0),w:7,o:ln)) } }
        else { com.append((p.hx,p.hy)); var v=(p.dx,p.dy); if abs(p.ang)>0.12 && hypot(v.0,v.1)<40 { let q=(p.tx-p.hx,p.ty-p.hy); v=(q.0*cos(p.ang)-q.1*sin(p.ang)-q.0,q.0*sin(p.ang)+q.1*cos(p.ang)-q.1) }
          let m=hypot(v.0,v.1); if m>12 { let u=(v.0/m,v.1/m),e=max(110,min(300,m))*ss((t-0.9)/0.6),a=(p.hx+u.0*48,p.hy+u.1*48),b=(a.0+u.0*e,a.1+u.1*e); if e>30 { lines.append(Ln(a:a,b:b,w:5,o:ln)); for q in [0.55,-0.55] { lines.append(Ln(a:b,b:(b.0-(u.0*cos(q)-u.1*sin(q))*30,b.1-(u.0*sin(q)+u.1*cos(q))*30),w:5,o:ln)) } } } } }
      let ink=txt.isEmpty ? 0 : ghost ? ss((t-0.3)/0.2)*fade : fade, nw=ghost ? Double(W+1) : nx0-10+(nx1-nx0+40)*ss((t-0.5)/0.7)
      nonisolated(unsafe) let q=outP,B=Bp,F=Fp,K=Kp,Q=Qp,note=noteP,all=allP,mp=fix(men1),lp=fix(lines),cp=fix(com),ap=fix(arcs)
      let mn=men1.count,lc=lines.count,cn=com.count,an=arcs.count,k4=keep.count==4 ? (keep[0],keep[1],keep[2],keep[3]) : (0,0,0,0)
      do {
        DispatchQueue.concurrentPerform(iterations:H) { y in for x in 0..<W { let i=y*W+x,X=Double(x),Y=Double(y); var c=[Double(B[i*4]),Double(B[i*4+1]),Double(B[i*4+2])]; let l=0.3*c[0]+0.59*c[1]+0.11*c[2]
          let ex=(X/Double(W)-0.5)*2,ey=(Y/Double(H)-0.5)*2,vg=1-0.42*min(1,(ex*ex+ey*ey)*0.6),keepC=ghost ? 0 : Double(all[i])
          for j in 0..<3 { let dark=ghost ? (c[j]*0.05+l*0.95)*vg*0.52 : l*0.26; c[j]=c[j]*keepC+dark*(1-keepC) }
          if ghost { let wp=max(0,min(1,(rad-hypot(X-hit.0,Y-hit.1))/10))
            if wp>0 { for pi in 0..<mn { let p=mp[pi]; var u=X,v=Y
              if k>0 { let px=X-p.dx*k-p.hx,py=Y-p.dy*k-p.hy; u=px; v=py; if p.ang != 0 { for _ in 0..<7 { let a = -p.ang*k*(p.span==1 ? 1 : ss((p.span*0.12-v)/p.span)); u=px*cos(a)-py*sin(a); v=px*sin(a)+py*cos(a) } }; u+=p.hx; v+=p.hy }
              u=max(0,min(Double(W)-1.01,u)); v=max(0,min(Double(H)-1.01,v))   // 화면 끝에 걸린 몸은 끝을 늘려서 잘린 자리가 안 보이게
              let iu=Int(u),iv=Int(v),fx=Float(u-Double(iu)),fy=Float(v-Double(iv)),b=iv*W+iu
              func at(_ m:UnsafeMutablePointer<Float>)->Double { Double((m[b]*(1-fx)+m[b+1]*fx)*(1-fy)+(m[b+W]*(1-fx)+m[b+W+1]*fx)*fy) }
              let e=at(p.e)*wp*fade; if e>0 { for j in 0..<3 { c[j]=c[j]*(1-e)+255*e }   // 흰 테두리 → 그 위에 진한 색
                let lm=(0.3*Double(B[b*4])+0.59*Double(B[b*4+1])+0.11*Double(B[b*4+2]))/255,a=at(p.m)*wp*0.96*fade,sh=0.80+0.42*pow(lm,0.7)
                for j in 0..<3 { c[j]=c[j]*(1-a)+min(255,p.c[j]*sh+max(0,lm-0.45)*70)*a } } } } }
          for li in 0..<lc { let q=lp[li]; let ds=seg(X,Y,q.a,q.b); if ds>q.w+5 { continue }; if q.dash { let vx=q.b.0-q.a.0,vy=q.b.1-q.a.1; if (((X-q.a.0)*vx+(Y-q.a.1)*vy)/max(1,hypot(vx,vy))).truncatingRemainder(dividingBy:34)>18 { continue } }
            if ghost { let z=max(0,min(1,q.w+4-ds))*0.6*q.o; for j in 0..<3 { c[j]*=1-z } }; let e=max(0,min(1,q.w+1-ds))*q.o; if e>0 { for j in 0..<3 { c[j]=c[j]*(1-e)+255*e } } }
          for li in 0..<an { let q=ap[li],r=hypot(X-q.x,Y-q.y); if r<16 { let e=ln*max(0,min(1,15-r)); for j in 0..<3 { c[j]=c[j]*(1-e)+255*e } } else if abs(r-q.r)<8 { let w=atan2(Y-q.y,X-q.x); if [w,w+2 * .pi,w-2 * .pi].contains(where:{ $0>=q.a&&$0<=q.b }) { let e=ln*max(0,min(1,5.5-abs(r-q.r))); for j in 0..<3 { c[j]=c[j]*(1-e)+255*e } } } }
          for li in 0..<cn { let q=cp[li]; let r=hypot(X-q.0,Y-q.1); if r<34 { let e=ln*max(0,min(1,33-r)),w=r>26 || ((X>q.0) != (Y>q.1)) ? 255.0 : 40.0; for j in 0..<3 { c[j]=c[j]*(1-e)+w*e } } }
          if ink>0 && ghost && Y>=bar.0 && Y<bar.1 { for j in 0..<3 { c[j]*=1-0.9*ink } }
          if ink>0 && X<nw { let a=Double(note[i*4+3])/255*ink; if a>0 { for j in 0..<3 { c[j]=c[j]*(1-a)+Double(note[i*4+j])*ink } } }
          // 우리 자막은 색칠 위에 그대로: 검은 바탕·흰 바탕에 그린 자막 차이로 투명도를 되찾아요
          let ta=1-max(0,Double(Q[i*4+1])-Double(K[i*4+1]))/255; if ta>0.02 && !(bar.1>0 && Y>bar.0-130 && Y<bar.1) {   // 띠와 겹치는 원래 자막은 멈춘 동안 감춰요
            for j in 0..<3 { c[j]=c[j]*(1-ta)+Double(K[i*4+j]) } }
          var gg=g; if x>=k4.0&&y>=k4.1&&x<k4.2&&y<k4.3 { let df=max(abs(Int(F[i*4])-Int(B[i*4])),abs(Int(F[i*4+1])-Int(B[i*4+1])),abs(Int(F[i*4+2])-Int(B[i*4+2]))); gg*=1-max(0,min(1,(Double(df)-24)/36)) }
          for j in 0..<3 { q[i*3+j]=UInt8(max(0,min(255,Double(F[i*4+j])*(1-gg)+c[j]*gg))) } } } }
      do { try pipe.fileHandleForWriting.write(contentsOf:Data(bytesNoCopy:outP,count:W*H*3,deallocator:.none)); mp.deallocate(); lp.deallocate(); cp.deallocate(); ap.deallocate() } catch { break }
    }
    try? pipe.fileHandleForWriting.close(); pr.waitUntilExit(); if pr.terminationStatus != 0 { throw Bad(m:"ffmpeg 가 멈춘 장면을 못 만들었어요") }
  }
} catch let e as Bad { FileHandle.standardError.write(Data((e.m+"\n").utf8)); exit(3) } catch { FileHandle.standardError.write(Data("\(error)\n".utf8)); exit(1) }
`;

// 도구는 한 번만 만들어 캐시에 둬요 (내용이 바뀌면 새로)
let building = null;
export async function moveTool(ctx = {}) {
  const dir = path.join(os.homedir(), 'Library', 'Caches', 'DigitalStudio', 'Vision'), bin = path.join(dir, 'moves-' + crypto.createHash('sha1').update(SWIFT).digest('hex').slice(0, 12));
  if (exists(bin)) return bin;
  if (building) return building;
  return building = (async () => {
    fs.mkdirSync(dir, { recursive: true });
    const src = bin + '.swift', tmp = `${bin}.${process.pid}.tmp`; fs.writeFileSync(src, SWIFT);
    ctx.log?.('예상 동작 도구를 준비해요 (처음 한 번만)…');
    try { await run('/usr/bin/swiftc', ['-O', '-module-cache-path', dir, src, '-o', tmp], ctx); fs.renameSync(tmp, bin); }
    catch (e) { fs.rmSync(tmp, { force: true }); if (e instanceof StopError) throw e; throw new StepError('이 맥에서 예상 동작 도구를 못 만들었어요. macOS 14 이상과 Xcode 명령어 도구(xcode-select --install)가 필요해요. ' + lastLines((e.err || e.message || '').replace(/^.*?error:/s, ''))); }
    finally { fs.rmSync(src, { force: true }); }
    return bin;
  })().finally(() => { building = null; });
}
const quiet = ctx => ({ ...ctx, onTime: null, liveJpg: null });
async function call(ctx, args) { const bin = await moveTool(ctx); try { return (await run(bin, args, quiet(ctx))).out; } catch (e) { if (e instanceof StopError) throw e; throw new StepError('선수 나누기 오류: ' + (lastLines(e.err) || e.message)); } }

const crop = v => `crop=${v.w}:${v.h}:${v.x}:${v.y}`, EV = n => n - n % 2;
export const viewOf = L => ({ x: L.vx || 0, y: L.vy, w: EV(L.vw || 1080), h: EV(L.vh) });
// 서로 다가오는 장면은 두 색이 한 덩어리로 겹쳐 안 보여요 → 방향은 그대로 두고, 둘 사이가 처음의 70% 밑으로 줄지 않을 만큼만
export function spread(who) {
  if (who.length < 2) return who;
  const [a, b] = who, gap = Math.abs(b.x - a.x), end = Math.abs(b.x + b.dx - a.x - a.dx), cross = (b.x + b.dx - a.x - a.dx) * (b.x - a.x) < 0, close = cross ? gap + end : gap - end;
  if (!(close > gap * 0.3)) return who;
  const k = gap * 0.3 / close; return who.map(p => ({ ...p, dx: Math.round(p.dx * k), dy: Math.round(p.dy * k) }));
}
// 화면 끝에 잘린 몸이 안쪽으로 크게 움직이면 잘린 자리가 길게 늘어나 보여요 → 안쪽으로는 80 까지만
export const inFrame = (dx, p) => Math.max(p.cutR ? -80 : -1e4, Math.min(p.cutL ? 80 : 1e4, dx));
// 한 순간 보기: 두 선수가 누구인지, 바로 뒤에 실제로 어디로 움직였는지 + 색칠해 본 그림(out). pts = 내가 고른 선수 자리 [[x,y],[x,y]] (완성 화면 좌표)
export async function lookMoment(base, L, t, out, ctx, { pts = null, until = 1e9 } = {}) {
  const v = viewOf(L), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-move-'));
  try {
    const n = Math.max(2, Math.min(MOVE_SHOTS, 1 + Math.floor((until - 0.04 - t) / MOVE_STEP)));
    await ff(['-ss', String(Math.max(0, t)), '-i', base, '-vf', `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${MOVE_STEP - 0.005})',${crop(v)},scale=540:-2`, '-fps_mode', 'vfr', '-frames:v', String(n), path.join(dir, 'f%02d.png')], quiet(ctx));
    const fr = fs.readdirSync(dir).filter(f => f.endsWith('.png')).sort().map(f => path.join(dir, f)); if (!fr.length) throw new StepError('그 순간의 장면을 못 읽었어요.');
    const s = pts && pts.length ? pts.map(p => `${((p[0] - v.x) / v.w).toFixed(4)},${((p[1] - v.y) / v.h).toFixed(4)}`).join(';') : '-';
    const j = JSON.parse(await call(ctx, ['look', out, s, ...fr]));
    const cap = (n, k) => Math.round(Math.max(-k, Math.min(k, n)));   // 잰 값이 튀어도 몸이 화면 밖으로 날아가지 않게
    const who = spread(j.people.slice(0, 2).map(p => ({ on: true, x: Math.round(v.x + p.x * v.w), y: Math.round(v.y + p.y * v.h), dx: inFrame(cap(p.dx * v.w, 220), p), dy: cap(p.dy * v.h, 160), rot: cap(p.rot, 35), part: 'all', r: 150 })));
    return { found: j.found, trust: Math.min(1, ...j.people.slice(0, 2).map(p => p.trust)), secs: r1((fr.length - 1) * MOVE_STEP), who };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// 영상 전체에서 쓸 만한 순간 찾기 → 많이 움직이는 순서로 want 개
export async function findMoments(base, L, d, cuts, outDir, ctx, { t0 = 2.2, want = 3 } = {}) {
  const v = viewOf(L), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-find-')), step = Math.max(0.4, Math.ceil((d - t0) / 120 * 30) / 30);
  try {
    await ff(['-ss', String(t0), '-i', base, '-vf', `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${step - 0.005})',${crop(v)},scale=480:-2`, '-fps_mode', 'vfr', path.join(dir, 'f%03d.jpg')], quiet(ctx));
    const fr = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).sort();
    const rows = fr.length ? JSON.parse(await call(ctx, ['find', ...fr.map(f => path.join(dir, f))])).map((people, i) => ({ t: r2(t0 + i * step), people })) : [];
    const out = [];
    for (const c of pickMoments(rows.filter(r => r.t < d - 0.5), cuts)) {
      const cut = (cuts || []).find(q => c.t >= q[0] && c.t < q[1]), m = await lookMoment(base, L, c.t, path.join(outDir, `m_${Math.round(c.t * 100)}.jpg`), ctx, { until: cut ? cut[1] : d });
      if (m.who.length === 2 && m.trust >= 0.3) out.push({ t: c.t, who: m.who, s: m.trust * Math.min(300, m.who.reduce((a, p) => a + Math.hypot(p.dx, p.dy) + Math.abs(p.rot) * 4, 0)) * c.s });
    }
    return out.sort((a, b) => b.s - a.s).slice(0, want).sort((a, b) => a.t - b.t).map(({ s, ...m }) => ({ ...m, hold: MOVE_HOLD, look: 'ghost', note: '' }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// 본편과 색 규격(bt709 같은 꼬리표)이 다르면, 이어 붙인 뒤 다음 단계의 필터가 그 자리에서 처음부터 다시 시작해 장면이 빠져요 → 본편 것을 그대로 따라요
export function colorOf(raw) {
  const m = /Video:.*?yuvj?4\d\dp\w*\(([^)]*)\)/.exec(String(raw || '')), w = m ? m[1].split(',').map(x => x.trim()) : [], range = w.find(x => x === 'tv' || x === 'pc') || '';
  const c = w.find(x => x.includes('/') || /^(bt|smpte|gbr)/.test(x)) || '', t = c.split('/'), [sp, pr, tr] = t.length === 3 ? t : [c, c, c], ok = x => x && x !== 'unknown' && /^[\w-]+$/.test(x);
  return { scale: `scale=${sp === 'bt709' ? 'out_color_matrix=bt709:' : ''}out_range=${range || 'tv'}`, tag: 'setparams=' + [`range=${range || 'unspecified'}`, `colorspace=${ok(sp) ? sp : 'unknown'}`, `color_primaries=${ok(pr) ? pr : 'unknown'}`, `color_trc=${ok(tr) ? tr : 'unknown'}`].join(':') };
}
// 멈춘 장면 하나를 mp4 (소리는 조용히) 로. full = 자막까지 다 그린 영상(없으면 바탕), subs = ASS 필터 글, keep = 마스코트처럼 색칠 밑에 깔리면 안 되는 칸
export async function drawMove(m, { base, full, L, subs, keep, out }, ctx) {
  const v = viewOf(L), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-draw-')), P = f => path.join(dir, f), at = String(Math.max(0, Math.ceil(m.t * 30 - 1e-5) - 1) / 30);
  try {
    const col = colorOf((await probe(full || base, quiet(ctx))).raw);
    const shot = (src, f, vf) => ff(['-ss', at, '-i', src, '-vf', vf, '-frames:v', '1', f], quiet(ctx));
    const words = (c, f) => ff(['-f', 'lavfi', '-i', `color=c=${c}:s=${L.W || 1080}x${L.H || 1920}:r=30:d=0.1,format=rgb24`, '-vf', `setpts=PTS+${m.t}/TB,${subs ? subs + ',' : ''}${crop(v)}`, '-frames:v', '1', f], quiet(ctx));
    await Promise.all([shot(base, P('b.png'), crop(v)), shot(full || base, P('f.png'), crop(v)), shot(full || base, P('whole.png'), 'null'), words('black', P('k.png')), words('white', P('w.png'))]);
    const spec = { base: P('b.png'), full: P('f.png'), black: P('k.png'), white: P('w.png'), look: m.look, hold: m.hold, note: m.note, foot: v.h > 1300 ? 100 : 0, noteY: v.h > 1300 ? 0.2 : 0.13, ffmpeg: FFMPEG, keep: keep ? [keep[0] - v.x, keep[1] - v.y, keep[2] - v.x, keep[3] - v.y] : [],
      who: m.who.map(p => ({ ...p, x: p.x - v.x, y: p.y - v.y })),
      out: ['-loop', '1', '-framerate', '30', '-i', P('whole.png'), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-filter_complex', `[1:v][0:v]overlay=${v.x}:${v.y}:shortest=1:format=gbrp,${col.scale},format=yuv420p,${col.tag}[v]`, '-map', '[v]', '-map', '2:a', '-t', String(m.hold), '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', out] };
    fs.writeFileSync(P('spec.json'), JSON.stringify(spec));
    await call(ctx, ['draw', P('spec.json')]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
