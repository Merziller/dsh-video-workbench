import * as React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { FONT_MONO, FONT_SANS, FONT_SERIF } from '../lib/shotcraft';

const ink = '#151219';
const brass = '#d9a653';
const ivory = '#fff0cf';
const red = '#a63d32';
const W = 1080;
const H = 1920;
const uiWidth = 1024;
const uiHeight = uiWidth * 1840 / 2880;
const seq = (n: number): number[] => Array.from({length:n}, (_: unknown, i: number): number => i);
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const ease = (v: number): number => { const t = clamp(v); return t*t*(3-2*t); };
const mix = (a: number,b: number,t: number): number => a+(b-a)*t;
const size: React.CSSProperties = {width:'100%',height:'100%',display:'block'};

// Coordinates are local to the shot; media is never panned inside its frame.
function Plate({src,y,anchor,light}:{src:string;y:number;anchor:readonly [number,number,number,number];light:number}): React.ReactElement {
  const [cx,cy,w,h] = anchor;
  return <g transform={`translate(28 ${y})`}>
    <rect x={-3} y={-3} width={uiWidth+6} height={uiHeight+6} fill='#161319' stroke='#947449' strokeWidth={2}/>
    <foreignObject width={uiWidth} height={uiHeight}><Img src={staticFile(src)} style={{...size,objectFit:'contain'}}/></foreignObject>
    <rect x={(cx-w/2)*uiWidth} y={(cy-h/2)*uiHeight} width={w*uiWidth} height={h*uiHeight} rx={3} fill='none' stroke='#ffd67c' strokeWidth={2} pathLength={1} strokeDasharray='1 1' strokeDashoffset={1-light} opacity={light}/>
  </g>;
}

function Silt({f,low=300,span=1050}:{f:number;low?:number;span?:number}): React.ReactElement {
  return <g fill='#f0ca8a'>{seq(42).map((i:number):React.ReactElement => <ellipse key={i} cx={((i*179.3+f*(0.6+(i%5)*0.34))%1150)-35} cy={low+(i*113.7)%span+6*Math.sin(f/23+i)} rx={1+i%3} ry={1+i%2} opacity={0.12+(i%6)*0.055}/>)}</g>;
}

// A cut-paper actor: separate feet, robe, windward sleeve and articulated arms.
function Bearer({x,y,s,f,reach=0,lift=0}:{x:number;y:number;s:number;f:number;reach?:number;lift?:number}): React.ReactElement {
  const wind=Math.sin(f*0.105+x), breath=2*Math.sin(f/12+x);
  return <g transform={`translate(${x} ${y}) scale(${s})`} fill={ink}>
    <path d='M-25 -9L-28 16l-22 7 1 6h39l7-40zM10-12l9 32 25 4 3 6H9L-2-8z'/>
    <g transform={`translate(0 ${breath})`}>
      <path d={`M-12-131 Q-37-99 -65 ${-104+wind*9}L-91 ${-94+wind*13}Q-48-90 -27-59L-8-73Z`} fill='#432329'/>
      <path d='M-17-139Q-37-127-34-106L-19-76-43-4Q-3 10 40-2L20-79 25-115 8-134Z'/>
      <path d='M-28-108l27 29 21-43M-21-72l39 1' fill='none' stroke='#a7804e' strokeWidth={3}/>
      <path d='M-18-167q5-17 22-12l9 6 1 13 7 7-6 3-2 13-11 2-3 10-18-7 6-14z'/>
      <path d='M-24-163l3-13 12-2-3-11 12-5 7 7-3 8 12 8-2 7z'/>
      <path d={`M-24-117Q-46-107 -48-85L-73 ${-75-12*reach}`} fill='none' stroke={ink} strokeWidth={15} strokeLinecap='round'/>
      <path d={`M16-118L${38+15*reach} ${-90-22*lift}L${48+38*reach} ${-111-54*lift}`} fill='none' stroke={ink} strokeWidth={19} strokeLinejoin='round' strokeLinecap='round'/>
      <path d={`M-28-126Q-39-117 -35-106M16-122l14 12`} fill='none' stroke='#ba925c' strokeWidth={3}/>
    </g>
  </g>;
}

function Horse({f,x,y,s}:{f:number;x:number;y:number;s:number}):React.ReactElement {
  const phase=f*0.26;
  return <g transform={`translate(${x} ${y+6*Math.cos(phase*2)}) scale(${s})`}>
    {[0,1,2,3].map((i:number):React.ReactElement=>{const front=i%2===1;const a=Math.sin(phase+i*2.4);const b=Math.cos(phase+i*2.4);const hip=front?50:-54;const knee=hip+(front?28:-22)+33*a;const hoof=knee+29*b;return <g key={i}><path d={`M${hip} 11 Q${hip+8} 33 ${knee} ${48+7*b}L${hoof} ${78+12*a}l${12+4*a} -2`} stroke={i<2?'#523338':ink} strokeWidth={i<2?10:13} fill='none' strokeLinecap='round' strokeLinejoin='round'/></g>;})}
    <path d={`M-64-21Q-91-30-107 ${-10+9*Math.sin(phase)}T-148 ${1+11*Math.sin(phase)}Q-116 20-89 0L-64-4Z`} fill={ink}/>
    <path d='M-73 1Q-77-35-42-37Q1-31 19-42Q38-86 67-94L85-104l-3 17 12-11-2 17 24 31-9 12-22-3-12-14Q69-15 48 6Q27 34-3 23Q-39 14-52 24Q-69 18-73 1Z' fill={ink}/>
    <path d={`M68-89Q39-88 22-57L${-9-8*Math.cos(phase)}-44 13-49-13-33Q18-36 34-52Z`} fill='#653732'/>
    <path d='M-65-22q14-16 34-11M37-61q17-24 31-26M84-70l11 13' fill='none' stroke='#f2bc6e' strokeWidth={2.5}/><circle cx={88} cy={-69} r={2} fill={ivory}/>
  </g>;
}

const Scene_scene_01: React.FC<CustomSceneProps> = ({idx}:CustomSceneProps) => {
  const f=useCurrentFrame(); const open=ease(f/18); const title=ease((f-22)/12);const pass=ease((f-6)/40);
  const width=22+360*open;const hand=330+38*open;
  return <AbsoluteFill style={{background:ink}}><svg viewBox='0 0 1080 1920' style={size}>
    <defs><linearGradient id={`dawn${idx}`} x2='0' y2='1' gradientUnits='objectBoundingBox'><stop stopColor='#3b202f'/><stop offset='.43' stopColor='#cd6949'/><stop offset='.72' stopColor='#74413b'/><stop offset='1' stopColor='#19151e'/></linearGradient><clipPath id={`scroll${idx}`}><rect x={hand} y={893} width={width} height={145}/></clipPath></defs>
    <rect width={W} height={H} fill={`url(#dawn${idx})`}/>
    <g transform={`translate(${6*Math.sin(f/48)} ${-f*.16})`}><circle cx={685} cy={624} r={333} fill='#f5bc73'/><circle cx={685} cy={624} r={348} fill='none' stroke='#e7b571' opacity='.35'/>
    {[0,1,2].map((i:number):React.ReactElement=><path key={i} transform={`translate(${i*263-f*.45} ${i*93})`} d='M-180 370q130-10 163-8l58-8 44 6 128 2-51 6-142 3z' fill='#ebbc92' opacity='.65'/>)}</g>
    <path d={`M-50 972l196-126 98 37 204-137 147 102 99-42 267 131 180-49v560H-50z`} transform={`translate(${-f*.31} 0)`} fill='#79555b'/><path d='M0 1048l254-126 212 93 191-98 423 89v449H0z' fill='#44343e'/>
    <g opacity={1-title*.68}><text x={66} y={184} fontSize={32} fill={ivory} fontFamily={FONT_MONO}>DSH  /  01</text><text x={62} y={308} fontFamily={FONT_SERIF} fontSize={104} fill={ivory}>开卷</text></g>
    <g stroke='#bf8650' strokeWidth={2} fill='#2c2128'>{seq(5).map((i:number):React.ReactElement=><path key={i} d={`M0 ${1212+i*43}H${440+i*124}v32L1080 ${1300+i*44}V1920H0Z`}/>)}</g>
    <Bearer x={244} y={1166} f={f} s={2.25} reach={open*.22} lift={.16}/>
    <g transform={`rotate(${-8+4*open} ${hand} 913)`}><rect x={hand} y={893} width={width} height={145} fill='#cf9d5c'/><g clipPath={`url(#scroll${idx})`}>{['const reel = [','  <Frame />','];'].map((v:string,i:number):React.ReactElement=><text key={v} x={hand+19} y={929+i*40} fontSize={29} fontFamily={FONT_MONO} fill='#452d29'>{v}</text>)}</g>{[hand,hand+width].map((v:number):React.ReactElement=><g key={v}><rect x={v-7} y={883} width={14} height={165} rx={5} fill='#78472f'/><path d={`M${v-9} 894h18m-18 142h18`} stroke={brass} strokeWidth={5}/></g>)}</g>
    <g opacity={ease((f-3)/12)}><Horse f={f} x={415+1010*pass} y={872-170*Math.sin(pass*Math.PI)} s={.3+3.1*pass}/></g>
    <g transform={`translate(0 ${18*(1-title)})`} opacity={title} fill='#302026'><text x={540} y={468} textAnchor='middle' fontFamily={FONT_MONO} fontSize={25} letterSpacing={4}>DEEPSEEK HARNESS</text><text x={540} y={584} textAnchor='middle' fontFamily={FONT_SERIF} fontWeight={700} fontSize={89}>DSH Video</text><text x={540} y={674} textAnchor='middle' fontFamily={FONT_SERIF} fontWeight={700} fontSize={89}>Workbench</text></g><Silt f={f}/>
  </svg></AbsoluteFill>;
};

const Scene_scene_02: React.FC<CustomSceneProps> = ({scene}:CustomSceneProps) => {
  const f=useCurrentFrame();const relay=clamp(f/49)*3;const carrier=Math.min(3,Math.floor(relay)); const local=ease(relay-carrier);const raise=ease((f-48)/10);const roles=['策划导演','素材剪辑','配音混音','动效质检导出'];
  return <AbsoluteFill style={{background:'#261e23'}}><svg viewBox='0 0 1080 1920' style={size}>
    <path d='M0 0h1080v460L0 355z' fill='#5a3031'/><path d='M0 1010l1080-60v284L0 1344z' fill='#ba8151'/><path d='M0 1300l1080-111v731H0z' fill='#32262b'/><Silt f={f} low={1070} span={260}/>
    <text x={52} y={186} fill='#d9b17b' fontSize={27} letterSpacing={5} fontFamily={FONT_MONO}>02   /   AGENTS</text><text x={48} y={291} fontSize={88} fontFamily={FONT_SERIF} fill={ivory}>接令</text><text x={50} y={361} fontSize={36} fontFamily={FONT_SANS} fill='#f8d49d'>4 名智能体接力出片</text>
    <Plate y={389} src={scene.publicAssetFiles?.[0] ?? 'assets/edited/image-ui-01-warroom-052c-edited.png'} anchor={[.374,.034,.096,.042]} light={ease(f/12)}/>
    <g>{roles.map((name:string,i:number):React.ReactElement=>{const x=117+i*250;const active=clamp(1-Math.abs(relay-i));return <g key={name}><ellipse cx={x-10} cy={1275} rx={59} ry={8} fill='#241b22' opacity='.53'/><Bearer x={x} y={1249} s={.99} f={f+i*7} reach={active} lift={i===3?raise:0}/><text x={x+12} y={1365} textAnchor='middle' fill={relay+.03>=i?ivory:'#bdab98'} fontSize={32} fontFamily={FONT_SERIF}>{name}</text><circle cx={x+12} cy={1397} r={5} fill={relay+.03>=i?brass:'#72645d'}/></g>;})}</g>
    <path d='M129 1397H879' stroke='#816445' fill='none'/><path d={`M129 1397h${750*relay/3}`} stroke='#eac074' strokeWidth={3}/>
    <g transform={`translate(${117+250*(carrier+local)+85} ${1136-42*Math.sin(local*Math.PI)-53*raise}) rotate(${-15-45*raise})`}><rect x={-25} y={-7} width={50} height={14} rx={3} fill='#edc88b' stroke='#543b29' strokeWidth={2}/><path d='M-16-7V7M15-7V7' stroke='#a44836' strokeWidth={4}/></g>
  </svg></AbsoluteFill>;
};

const Scene_scene_03: React.FC<CustomSceneProps> = ({idx}:CustomSceneProps) => {
  const f=useCurrentFrame();const pull=ease(f/14);const points=seq(23).map((i:number):[number,number]=>{const row=Math.floor(i/5);const col=row%2?4-i%5:i%5;return [251+col*137-row*22,698+row*142-col*21];});
  return <AbsoluteFill style={{background:'#211e2b'}}><svg viewBox='0 0 1080 1920' style={size}>
    <defs><linearGradient id={`vellum${idx}`} x1='0' x2='1' y1='0' y2='1'><stop stopColor='#786450'/><stop offset='.54' stopColor='#c6a777'/><stop offset='1' stopColor='#806047'/></linearGradient></defs>
    <circle cx={981} cy={381} r={264} fill='#453643'/><path d='M0 465l277-115 209 56 250-128 344 105v248H0z' fill='#35303e'/>
    <text x={61} y={169} fontSize={29} fontFamily={FONT_MONO} letterSpacing={5} fill='#d7ad80'>03   /   CORDIS</text><text x={58} y={403} fontSize={253} fill='#e6bd79' fontFamily={FONT_SERIF}>23</text><text x={380} y={303} fontSize={74} fontFamily={FONT_SERIF} fill={ivory}>工具插件</text><text x={386} y={370} fontSize={33} fontFamily={FONT_SANS} fill='#d6bba8'>按视频制作模式入阵</text>
    <g transform={`translate(0 ${12*(1-pull)})`}><path d='M186 558L1010 437 839 1268 30 1441Z' fill='#120f17'/><path d='M175 544L997 420 822 1248 21 1417Z' fill={`url(#vellum${idx})`}/><path d='M189 559L976 441 810 1235 43 1394Z' fill='none' stroke='#71543e' strokeWidth={3}/>
    {seq(29).map((i:number):React.ReactElement=><path key={i} d={`M${194+i*27} ${548-i*4.04}l-158 846`} stroke='#493837' opacity='.15' strokeWidth={2}/>)}
    {points.map(([x,y]:[number,number],i:number):React.ReactElement=>{const prev=points[Math.max(0,i-1)]!;const r=ease((f-Math.floor(i/5)*9-i%5*1.25)/8);const flutter=5*Math.sin(f*.14+i*.7);return <g key={i}><path d={`M${prev[0]} ${prev[1]}L${mix(prev[0],x,r)} ${mix(prev[1],y,r)}`} fill='none' stroke='#874237' strokeWidth={4}/><g transform={`translate(${x} ${y})`} opacity={r}><path d={`M0 0l${-45*r} ${18*r} 19 0z`} fill='#5b413e' opacity='.52'/><g transform={`scale(1 ${r})`}><path d='M0 3V-89' stroke={ink} strokeWidth={5}/><path d={`M3-84q16-9 33-1t29 ${flutter}l-14 12 14 12q-21 3-34-3T3-57z`} fill={Math.floor(i/5)%2?'#733743':'#a74b39'}/><path d='M9-80v20' stroke='#efc67e' strokeWidth={3}/><circle cy={-89} r={4} fill='#f1cd88'/></g></g></g>;})}</g>
    <g transform='translate(990 1380) scale(-1.45 1.45)'><Bearer x={0} y={0} s={1} f={f} reach={pull} lift={pull*.42}/><g transform={`translate(${48+38*pull} ${-111-23*pull}) rotate(${-58+46*pull}) scale(-1 1)`}><path d='M-101-19h108l13 18-13 20h-108l-12-19z' fill='#bb8a49' stroke='#f0cd89' strokeWidth={2}/><text x={-48} y={8} textAnchor='middle' fill='#392d28' fontSize={23} fontFamily={FONT_MONO}>Preset</text></g></g><Silt f={f} low={425} span={900}/>
  </svg></AbsoluteFill>;
};

const Scene_scene_04: React.FC<CustomSceneProps> = ({scene}:CustomSceneProps) => {
  const f=useCurrentFrame();const slot=ease(f/15);const doors=ease((f-6)/21);const hi=ease((f-12)/14);const y=528;
  return <AbsoluteFill style={{background:'#1d191d'}}><svg viewBox='0 0 1080 1920' style={size}>
    <rect width={W} height={500} fill='#71413b'/><circle cx={846} cy={275} r={172} fill='#ce9360'/><path d='M0 388l172-58 182 25 184-76 290 69 252-81v239H0z' fill='#573b40'/><Silt f={f} low={130} span={325}/>
    <text x={55} y={166} fontSize={27} fontFamily={FONT_MONO} fill='#f1cf9d' letterSpacing={4}>04   /   PROTOCOLS</text><text x={47} y={286} fontSize={102} fontFamily={FONT_SERIF} fill={ivory}>通关</text>
    <g transform='translate(858 432) scale(-1.02 1.02)'><Bearer x={0} y={0} s={1} f={f} reach={slot} lift={.18}/></g>
    <path d='M0 362q92 35 185 31h703q93 4 192-31l-47 57-60 17H109l-63-18z' fill={ink}/><path d='M41 386l93 20h816l91-20' fill='none' stroke='#c29462' strokeWidth={4}/><rect x={0} y={434} width={W} height={78} fill='#4e322e'/><path d='M0 441h1080M0 502h1080' stroke='#af8050' strokeWidth={3}/><text x={50} y={485} fontFamily={FONT_SERIF} fontSize={35} fill={ivory}>4 种协议接入</text>
    <path d='M728 438l20 28h70l19-28z' fill='#231c1c'/><g transform={`translate(${807-24*slot} ${335+113*slot}) rotate(${-55*(1-slot)})`}><path d='M-47-10h94l-13 20h-66z' fill='#c69955' stroke='#f3ce8b' strokeWidth={2}/><path d='M-17-6v12m15-12v12m15-12v12' stroke='#684632' strokeWidth={3}/></g>
    <Plate y={y} src={scene.publicAssetFiles?.[0] ?? 'assets/edited/image-ui-02-llm-modal-208a-edited.png'} anchor={[.385,.251,.228,.043]} light={hi}/>
    {[-1,1].map((dir:number):React.ReactElement=>{const x=dir===-1?0:1054;return <g key={dir} transform={`translate(${x+dir*23*doors} ${y-5})`}><rect width={26} height={uiHeight+10} fill='#774136'/><path d={`M7 0v${uiHeight+10}m13 0V0`} stroke='#b98856' strokeWidth={2}/>{seq(6).map((i:number):React.ReactElement=><circle key={i} cx={13} cy={37+i*112} r={4} fill={brass}/>)}</g>;})}
    <path d='M76 1244h928' stroke='#896746' strokeWidth={2}/><g fontFamily={FONT_MONO} fill={ivory} fontSize={32}><text x={75} y={1307}>OpenAI Chat</text><text x={561} y={1307}>OpenAI Responses</text><text x={75} y={1380}>Anthropic Messages</text><text x={561} y={1380}>Gemini Generate</text></g>{seq(4).map((i:number):React.ReactElement=><path key={i} d={`M${48+i%2*486} ${1296+Math.floor(i/2)*73}l6-7 6 7-6 7z`} fill={brass} opacity={.35+.65*ease((f-i*4)/9)}/>)}
  </svg></AbsoluteFill>;
};

export interface CustomSceneProps { scene: any; idx: number; total: number; beats: any[]; }
export const BATCH_01_SCENES: Record<string, React.FC<CustomSceneProps>> = {
  'scene-01': Scene_scene_01,
  'scene-02': Scene_scene_02,
  'scene-03': Scene_scene_03,
  'scene-04': Scene_scene_04
};