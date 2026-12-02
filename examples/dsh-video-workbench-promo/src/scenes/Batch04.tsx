import * as React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { FONT_MONO, FONT_SANS, FONT_SERIF } from '../lib/shotcraft';

const INK = '#160f15';
const IVORY = '#ffebc2';
const GOLD = '#f6bc61';
const TAU = Math.PI * 2;
const clamp = (x: number): number => Math.max(0, Math.min(1, x));
const smooth = (x: number): number => { const v = clamp(x); return v * v * (3 - 2 * v); };
const seq = (n: number): number[] => Array.from({length: n}, (_: unknown, i: number): number => i);
type Cue = {frame: number; kind: string};
function cues(scene: any, kinds: readonly string[]): Cue[] {
  const list: unknown[] = Array.isArray(scene?.actionEvents) ? scene.actionEvents : [];
  return list.filter((v: unknown): v is Cue => {
    if (!v || typeof v !== 'object') return false;
    const e = v as Partial<Cue>;
    return typeof e.frame === 'number' && Number.isFinite(e.frame) && typeof e.kind === 'string' && kinds.includes(e.kind);
  }).sort((a: Cue, b: Cue): number => a.frame - b.frame);
}
const plane: React.CSSProperties = {position: 'absolute', inset: 0, width: '100%', height: '100%'};
const inkText: React.CSSProperties = {fontFamily: FONT_SERIF, fontWeight: 900};

// Jointed horse cutout. Local origin is the shoulder; the leading hoof reaches y=113 at phase zero.
const Courier: React.FC<{phase: number; wind: number}> = ({phase, wind}) => {
  const lift = Math.sin(phase) * 3;
  return <g transform={`translate(0 ${lift})`}>
    {[0,1,2,3].map((i: number) => {
      const front = i % 2 === 0, near = i < 2, a = phase + [0,2.55,3.1,5.6][i]!;
      const knee = 28 * Math.sin(a), ankle = -38 * Math.max(0, -Math.sin(a));
      return <g key={i} fill={near ? INK : '#553438'} transform={`translate(${front ? 37 : -62} 21) rotate(${knee})`}>
        <path d='M-12 -10 Q9 -16 13 5 L6 49 L-5 53 L-12 19Z'/><g transform={`translate(1 47) rotate(${ankle})`}><path d='M-6 -4 L6 -3 L3 30 L12 38 L10 45 L-9 45 L-6 32Z'/></g>
      </g>;
    })}
    <path fill={INK} d='M-74 -11 Q-102 -29 -127 7 Q-145 35 -169 25 Q-139 65 -104 25 L-81 9 Q-82 43 -51 45 Q-18 46 20 31 Q65 45 66 0 L88 -45 L105 -35 Q120 -31 125 -45 L113 -65 L99 -82 L96 -104 L86 -87 L77 -100 L75 -81 Q48 -74 33 -39 Q20 -21 -2 -25 Q-54 -43 -74 -11Z'/>
    <path fill='none' stroke={GOLD} strokeWidth='2.5' d='M36 -38 Q54 -76 77 -81 M91 -61 Q67 -15 23 -40'/><circle cx='100' cy='-66' r='2.8' fill={IVORY}/>
    <path fill='#8e302b' d='M-49 -27 Q-17 -17 11 -32 L16 -3 Q-9 9 -48 -3Z'/>
    <g transform={`rotate(${3*Math.sin(phase)} -21 -32)`}><path fill={INK} d='M-39 -41 L-33 -82 L-22 -92 L-22 -104 Q-34 -110 -29 -124 L-35 -125 L-17 -140 L-10 -148 L-4 -135 L7 -126 L3 -120 L6 -111 L0 -108 L-2 -97 L12 -79 L22 -57 L44 -53 L43 -46 L13 -49 L-2 -62 L-6 -42 L10 -25 L-7 3 L-20 19 L-29 15 L-15 -18 L-39 -28Z'/>
    <path fill='#70232a' d={`M-26 -94 Q-53 -82 -70 ${-82+wind} L-113 ${-53+wind} Q-66 -70 -45 -47Z`}/><path fill='none' stroke={GOLD} strokeWidth='2' d='M-35 -125 L6 -126 M-31 -79 L-12 -83'/></g>
  </g>;
};

const Scene_scene_13: React.FC<CustomSceneProps> = ({scene, idx}) => {
  const f = useCurrentFrame(), {fps} = useVideoConfig();
  const beat = f * 118 / (60 * fps), phase = beat % 1, scan = 82 + 912 * clamp(beat / 4);
  const sky = `roadSky${idx}`, sun = `roadSun${idx}`;
  const roadY = (x: number): number => 1218 - x * .24;
  return <AbsoluteFill style={{background: INK}}><svg viewBox='0 0 1080 1920' style={plane}>
    <defs><linearGradient id={sky} x2='0' y2='1' gradientUnits='objectBoundingBox'><stop stopColor='#3a1929'/><stop offset='.46' stopColor='#b94a35'/><stop offset='.7' stopColor='#5c2931'/><stop offset='1' stopColor={INK}/></linearGradient><radialGradient id={sun}><stop stopColor='#fff4ce'/><stop offset='1' stopColor='#edab64'/></radialGradient></defs>
    <rect width='1080' height='1920' fill={`url(#${sky})`}/><circle cx='804' cy='651' r='237' fill={`url(#${sun})`}/>
    <g fill='#f6b578' opacity='.21' transform={`translate(${-f*.55} 0)`}><path d='M380 564 Q490 543 607 552 L723 540 L1090 549 L946 560Z M-90 746 L99 723 L356 735 L264 747Z'/></g>
    <path fill='#73505a' d='M0 866 L156 773 L243 804 L432 703 L528 754 L670 673 L821 770 L974 715 L1080 747 V1270 H0Z'/><path fill='#482e3b' d='M0 942 L220 821 L341 864 L581 792 L749 848 L963 784 L1080 813 V1300 H0Z'/>
    <g fill={IVORY}><text x='72' y='151' fontFamily={FONT_SANS} fontSize='28' letterSpacing='7'>配乐刻度</text><text x='64' y='315' style={inkText} fontSize='142'>{scene.title || '寻拍'}</text><text x='72' y='393' fontFamily={FONT_MONO} fontSize='39'>90–140 BPM</text></g>
    <g transform={`translate(248 ${820+3*Math.sin(f*.08)})`} fill={INK}>
      <path d='M-117 269 L-78 63 Q-79 17 -48 -9 L-25 -24 L-25 -51 Q-48 -57 -43 -89 L-57 -93 Q-53 -121 -28 -127 Q-43 -150 -22 -160 Q0 -168 7 -143 L5 -130 Q27 -121 33 -99 L46 -81 L35 -75 L35 -57 Q24 -44 7 -46 L9 -28 Q41 -20 58 18 L85 104 L43 116 L28 66 L39 259Z'/>
      <g transform={`rotate(${-5+4*Math.sin(f*.07)} 19 23)`}><path d='M5 11 Q21 -7 36 15 L66 49 L51 -59 L58 -85 L69 -90 L67 -68 L77 -85 L84 -79 L76 -54 L81 55 Q76 85 55 80 L9 46Z'/></g>
      <path d='M-53 -101 Q-17 -112 32 -99 M-48 8 Q-24 25 -22 55' fill='none' stroke='#d39259' strokeWidth='4'/></g>
    <g transform='translate(45 966) rotate(-9)'><path fill='#6b2329' stroke={INK} strokeWidth='13' d='M0 0 Q-11 69 25 117 Q107 148 177 111 Q195 69 182 0Z'/><ellipse cx='91' cy='0' rx='92' ry='24' fill='#deb176' stroke={INK} strokeWidth='8'/>{seq(6).map((i: number) => <path key={i} d={`M${9+i*28} 17 l14 95 12 -95`} fill='none' stroke='#b57b53' strokeWidth='3'/>)}</g>
    <path d='M0 1220 L1080 961 V1120 L0 1448Z' fill='#281b24'/><path d='M0 1218 L1080 959' fill='none' stroke={GOLD} strokeWidth='4'/>
    {seq(133).map((i: number) => { const x = i*8.2, y = roadY(x)+19; const h = (12+52*Math.pow(.5+.5*Math.cos((x-82)*TAU/228),5))*(.32+.68*Math.abs(Math.sin(i*1.36))); return <path key={i} d={`M${x} ${y} v${h}`} stroke={x <= scan ? GOLD : '#95695a'} strokeWidth='4'/>; })}
    {seq(5).map((i: number) => { const x=82+228*i; return <g key={i} transform={`translate(${x} ${roadY(x)})`}><path d='M0 0 v-24' stroke={IVORY} strokeWidth='3'/><circle r='5' fill={i<=beat ? IVORY : '#965c50'}/></g>; })}
    <g transform={`translate(${scan} ${roadY(scan)-34}) scale(.30)`}><Courier phase={TAU*beat} wind={5*Math.sin(beat*TAU)}/></g><path d={`M${scan} ${roadY(scan)+4} v92`} stroke={IVORY} strokeWidth='4' opacity={.6+.4*(1-phase)}/>
    <text x='76' y='1420' fontFamily={FONT_SANS} fontSize='36' fill={IVORY}>本曲 <tspan fontFamily={FONT_MONO} fontSize='67' fill={GOLD}>118</tspan> BPM</text>
  </svg></AbsoluteFill>;
};

const Scene_scene_14: React.FC<CustomSceneProps> = ({scene, idx}) => {
  const f = useCurrentFrame();
  const hit = cues(scene,['heavy_impact','war_drum'])[0];
  const age = hit ? f-hit.frame : -Infinity;
  const t = clamp(f / Math.max(1,(scene.durationInFrames ?? 15)-1));
  const blend = smooth((t-.46)/.54);
  const rise = !hit ? 260 : age < 0 ? 360*smooth(-age/6) : 216*(1-Math.exp(-age*.32));
  const dent = age >= 0 ? 14*Math.exp(-age*.38)*Math.cos(age*.75) : 0;
  const cx=607, cy=916, tip=cy+dent-rise, skin=`hide${idx}`;
  return <AbsoluteFill style={{background:'#441d29'}}><svg viewBox='0 0 1080 1920' style={plane}>
    <defs><radialGradient id={skin} cx='.58' cy='.37' r='.76'><stop stopColor='#ffe4a4'/><stop offset='.63' stopColor='#cb824c'/><stop offset='1' stopColor='#843e33'/></radialGradient></defs>
    <rect width='1080' height='1920' fill='#9d4033'/><path d='M0 200 L850 0 L0 710Z M1080 210 L870 810 L1080 578Z' fill='#d8804b'/>
    <g opacity={1-blend}><path d='M-120 1190 Q-25 832 270 839 Q544 703 901 804 Q1100 844 1170 1002 L1170 1500 Q680 1690 0 1490Z' fill='#55232b'/>{seq(10).map((i: number) => <path key={i} d={`M${-116+i*150} 1060 l68 446 70 -446`} fill='none' stroke='#a46543' strokeWidth='10'/>)}
    <ellipse cx='547' cy='984' rx='633' ry='234' fill={`url(#${skin})`} stroke={INK} strokeWidth='23'/><ellipse cx='547' cy='984' rx='602' ry='211' fill='none' stroke='#976343' strokeWidth='3'/>
    {age>=0 && <g transform={`translate(${cx} ${cy+dent}) scale(1 .45)`}>{[0,1,2].map((i: number) => <circle key={i} r={Math.max(4,23+age*19-i*13)} fill='none' stroke={IVORY} strokeWidth={6-i} opacity={Math.exp(-age*.085)/(1+i*.5)}/>)}</g>}
    <path fill={INK} d='M-80 385 L53 300 L77 177 L59 142 L85 82 L142 73 L169 49 L186 88 L218 110 L208 133 L221 159 L205 169 L199 202 L164 207 L159 231 L244 270 L299 377 L231 452 L171 416 L216 657 L-80 728Z'/>
    <path d={`M185 307 Q239 282 263 342 L316 428 L425 ${tip-275} L460 ${tip-260} L442 ${tip-225} L399 ${tip-235} L291 522 Q261 548 239 485Z`} fill={INK}/><path d={`M358 ${tip-388} L${cx} ${tip-26}`} stroke='#4b2725' strokeWidth='27' strokeLinecap='round'/><path d={`M367 ${tip-379} L${cx-10} ${tip-44}`} stroke='#d39960' strokeWidth='4'/><ellipse cx={cx} cy={tip-27} rx='36' ry='27' fill='#6b2728' stroke='#dba265' strokeWidth='5'/></g>
    <g opacity={blend}><path d='M0 0 H1080 V1920 H0Z' fill='#41212a'/><path d='M0 493 Q360 371 822 584 L1080 519 V762 Q712 767 433 721 L0 890Z' fill={INK}/><path d='M53 966 Q412 718 699 771 Q799 800 1013 886 Q831 873 679 1023 Q443 1122 53 966Z' fill='#bc734d'/><path d='M104 958 Q410 776 657 806 Q778 821 867 875 Q727 887 647 966 Q414 1065 104 958Z' fill={INK}/><circle cx={cx} cy={cy} r='67' fill={GOLD}/><circle cx={cx} cy={cy} r='52' fill='#c96b3c'/><path d='M0 1144 Q438 1060 697 1049 L942 982 Q683 1141 240 1200Z' fill='#713637'/></g>
  </svg></AbsoluteFill>;
};

const Scene_scene_15: React.FC<CustomSceneProps> = ({scene}) => {
  const f=useCurrentFrame(), {fps}=useVideoConfig();
  const t=clamp(f/Math.max(1,(scene.durationInFrames ?? 8)-1));
  const steps=cues(scene,['hoof','hoof_stomp']);
  const last=steps.filter((e: Cue): boolean => e.frame<=f).pop(), next=steps.find((e: Cue): boolean => e.frame>f);
  const age=last ? f-last.frame : 0, phase=last ? TAU*age/Math.max(1,next ? next.frame-last.frame : fps*60/118) : .7;
  const x=275+1350*t, hem=470;
  return <AbsoluteFill style={{background:'#a4513f'}}><svg viewBox='0 0 1080 1920' style={plane}>
    <circle cx='607' cy='916' r={67+21*t} fill={GOLD}/><path fill='#69404a' d={`M${-100*t} 1070 l290 -195 160 76 265 -180 310 140 240 -54 v540 H-120Z`}/><path d='M0 1340 Q490 1295 1080 1338 V1920 H0Z' fill='#291d25'/>
    {seq(11).map((i: number) => <g key={i} transform={`translate(${i*142-210*t} ${1140+13*Math.sin(i)}) scale(.24)`} fill='#553139'><path d='M-8 70 L-3 -441 L4 -441 L8 70Z M0 -432 Q-113 -449 -201 -389 Q-83 -407 0 -329Z'/><Courier phase={phase+i*.73} wind={5}/></g>)}
    <g transform={`translate(${x} 1147) scale(1.72)`}><Courier phase={phase} wind={12*Math.sin(t*3)}/></g>
    {last && age<12 && <g transform={`translate(${275+1350*clamp(last.frame/Math.max(1,(scene.durationInFrames??8)-1))+64} 1341)`} fill='#d99d70' opacity={.68*(1-age/12)}>{seq(14).map((i:number) => <ellipse key={i} cx={-i*2-age*(2+i*.49)} cy={-(Math.sin(i*2.3) ** 2)*(4+age*5)} rx={3+i%4+age*.68} ry={2+age*.45}/>)}</g>}
    <g transform={`translate(${-470+2010*t} 0)`}><path d='M-21 -110 L7 -110 L-104 1118 L-128 1125Z' fill='#42251f'/><path d={`M0 -170 Q-470 -245 -809 -42 T-2230 -158 L-2190 ${hem} L-2000 2020 H-242 Q-378 1630 -239 1335 Q-103 1072 -82 790Z`} fill='#79262d'/><path d='M-16 -140 Q-240 404 -358 486 T-925 716 Q-493 520 -255 181Z M-131 892 Q-513 1300 -1357 1400 Q-600 1208 -115 804Z' fill='#a84037'/><path d='M-85 788 Q-256 998 -299 1290 L-242 2010 L-276 2020 Q-469 1250 -85 788Z' fill='#4c2029'/>
    <path d={`M-2190 ${hem} H-378 Q-197 ${hem} -64 360`} fill='none' stroke={GOLD} strokeWidth='5'/></g>
  </svg></AbsoluteFill>;
};

const Scene_scene_16: React.FC<CustomSceneProps> = ({scene,idx}) => {
  const f=useCurrentFrame();
  const p: string=scene.publicAssetFiles?.[0] ?? 'assets/edited/image-ui-06-voice-catalog-e920-edited.png';
  const w=1040, h=w*1840/2880, left=20, top=620, anchor=left+w*.619;
  const ring=Math.exp(-f*.075)*Math.sin(f*.85), reach=smooth(f/12);
  const bg=`pavilion${idx}`;
  return <AbsoluteFill style={{background:INK}}>
    <svg viewBox='0 0 1080 1920' style={plane}><defs><linearGradient id={bg} x1='0' y1='0' x2='0' y2='1'><stop stopColor='#74272f'/><stop offset='.41' stopColor='#3b252f'/><stop offset='1' stopColor='#110f17'/></linearGradient></defs><rect width='1080' height='1920' fill={`url(#${bg})`}/>
    <path d='M0 0 H1080 V82 Q683 147 355 82 Q155 62 0 131Z' fill='#301c25'/><circle cx='865' cy='273' r='118' fill='#ba7353'/><g transform={`translate(864 ${320+1.5*Math.sin(f*.12)})`} fill={INK}>
    <path d='M-64 118 Q-79 83 -61 33 L-38 -12 L-29 -38 Q-46 -51 -40 -76 Q-53 -88 -39 -101 Q-22 -117 -7 -98 Q18 -100 22 -76 L31 -62 L21 -57 L18 -41 L3 -37 L10 -18 L48 5 L65 75 L108 112 Q47 133 -10 126Z'/><path d={`M-23 -7 Q-3 -10 5 13 L16 55 L${-53+ring*5} ${72+ring*7} L-66 68 L-6 42Z`}/><path d='M-109 56 L92 103 L81 118 L-121 72Z' fill='#41232b' stroke='#ca8b56' strokeWidth='2'/>{seq(5).map((i:number) => <path key={i} d={`M-103 ${59+i*2} Q-48 ${73+i*2+ring*3} 83 ${104+i*1.5}`} fill='none' stroke={GOLD} strokeWidth='1'/>)}</g>
    <text x='57' y='165' fontSize='30' letterSpacing='5' fill={IVORY} fontFamily={FONT_SANS}>IndexTTS-2.5</text><text x='52' y='318' fontSize='138' fontWeight='800' fontFamily={FONT_MONO} fill={GOLD}>204+</text><text x='60' y='388' fontSize='48' style={inkText} fill={IVORY}>本地音色</text>
    <path d={`M0 470 Q155 ${470+28*ring} 310 470 T620 470 Q730 470 762 381`} stroke={GOLD} strokeWidth='4' fill='none'/>
    <text x='52' y='588' fontFamily={FONT_SERIF} fontSize='38' fill={IVORY}>音色库</text><text x={anchor+22} y='578' fontFamily={FONT_SANS} fontSize='32' fill={GOLD}>3 步声音克隆入口</text><path d={`M${anchor} 565 v46 m-7 -8 l7 8 7 -8`} pathLength='1' strokeDasharray='1' strokeDashoffset={1-reach} fill='none' stroke={GOLD} strokeWidth='3'/>
    <rect x={left-2} y={top-2} width={w+4} height={h+4} fill='#b08054'/><path d={`M20 ${top+h+19} H310 M770 ${top+h+19} H1060`} stroke='#855c49' strokeWidth='2'/>
    </svg>
    <Img src={staticFile(p)} alt='完整音色库与声音克隆弹窗' style={{position:'absolute',left,top,width:w,height:h,objectFit:'contain'}}/>
    <svg viewBox='0 0 1080 1920' style={{...plane,pointerEvents:'none'}}><g opacity={.92*reach} stroke={GOLD} fill='none' strokeWidth='2.5'><path d={`M${anchor} ${top} V${top+h*.131-3} M${anchor-w*.1195} ${top+h*.131+4} v-7 H${anchor+w*.1195} v7`}/></g></svg>
  </AbsoluteFill>;
};

export interface CustomSceneProps { scene: any; idx: number; total: number; beats: any[]; }
export const BATCH_04_SCENES: Record<string, React.FC<CustomSceneProps>> = {
  'scene-13': Scene_scene_13,
  'scene-14': Scene_scene_14,
  'scene-15': Scene_scene_15,
  'scene-16': Scene_scene_16
};