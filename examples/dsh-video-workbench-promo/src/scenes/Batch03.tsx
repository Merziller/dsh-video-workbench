import * as React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { FONT_MONO, FONT_SANS, FONT_SERIF } from '../lib/shotcraft';

const ink = '#171117';
const brass = '#e9b660';
const ivory = '#fff0cc';
const cap = (v: number): number => Math.max(0, Math.min(1, v));
const ease = (v: number): number => { const t = cap(v); return t * t * (3 - 2 * t); };
const seq = (n: number): number[] => Array.from({ length: n }, (_: unknown, i: number): number => i);
const canvas: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' };
const engraving: React.CSSProperties = { paintOrder: 'stroke', stroke: '#2b1720', strokeWidth: 4, strokeLinejoin: 'round' };
interface ActionMark { frame: number; kind: string; intensity?: number }

// Local coordinates: saddle at (0,0), near fore hoof at (73,85) in the planted pose.
const Courser: React.FC<{ phase: number; reach: number }> = ({ phase, reach }) => {
  const wind = Math.sin(phase);
  const leg = (x: number, far: boolean, hind: boolean): React.ReactElement => {
    const a = hind ? -31 + 14 * wind : -19 + 19 * reach;
    const k = hind ? 45 - 16 * reach : 53 * (1 - reach);
    return <g transform={`translate(${x} 18) rotate(${a + (far ? 23 : 0)})`} fill={far ? '#4c3030' : ink}>
      <path d='M-14 -6 Q5 -14 13 0 L7 36 Q0 44 -6 36 Z'/><g transform={`translate(1 35) rotate(${k})`}><path d='M-6 -4 L7 -3 L4 23 L11 29 L10 33 L-4 33 L-5 26 Z'/><path d='M-4 32 L10 32' stroke={brass} strokeWidth='1.6'/></g>
    </g>;
  };
  return <g>
    {leg(-69,true,true)}{leg(55,true,false)}
    <path d={`M-78 -13 Q-111 ${-32+wind*7} -135 -9 Q-149 1 -167 ${-12+wind*9} Q-146 19 -117 11 L-136 22 Q-101 21 -79 3Z`} fill={ink}/>
    <path d='M-90 6 Q-98 -23 -72 -31 Q-45 -44 -10 -30 Q18 -24 42 -37 Q57 -49 64 -81 L81 -103 L87 -119 L93 -102 L102 -113 L102 -96 Q119 -93 123 -78 L142 -64 L137 -51 L122 -48 L101 -60 Q91 -62 87 -42 L79 -8 Q79 18 59 29 Q29 37 -6 25 Q-30 20 -49 30 Q-80 37 -90 6Z' fill={ink} stroke='#ac7950' strokeWidth='1.5'/>
    <path d='M81 -99 Q56 -94 42 -70 L54 -73 L37 -49 L52 -54 L47 -39 Q69 -52 81 -99Z' fill={ink}/>
    {leg(-70,false,true)}{leg(72,false,false)}
    <path d='M-46 -30 Q-21 -33 5 -26 L-3 -3 L-32 2Z' fill='#8f382b' stroke={brass} strokeWidth='2'/>
    <g transform={`rotate(${2*wind} -18 -36)`}>
      <path d={`M-13 -92 Q-43 ${-100+wind*5} -68 -78 T-115 ${-65+wind*8} Q-80 -48 -51 -60 L-21 -47Z`} fill='#7e2929' stroke='#c08149' strokeWidth='1.3'/>
      <path d='M-26 -49 L-16 -85 L2 -99 L18 -88 L6 -67 L-4 -46 L14 -29 L5 -7 L-9 -5 L-6 -25 L-32 -31Z' fill={ink}/>
      <path d='M1 -105 L-1 -115 Q3 -130 17 -126 L23 -117 L31 -111 L25 -108 L24 -97 L13 -94Z' fill={ink}/><path d='M-4 -115 Q3 -139 19 -129 L27 -116Z' fill={ink} stroke={brass} strokeWidth='1.4'/>
      <path d='M3 -85 L21 -65 L49 -72' fill='none' stroke={ink} strokeWidth='10' strokeLinecap='round'/><path d='M48 -72 Q78 -46 127 -60 M48 -72 Q85 -36 128 -57' fill='none' stroke='#c79b66' strokeWidth='1.4'/>
      <path d='M-23 -70 L-3 -82 M-24 -64 L-6 -74 M-25 -58 L-9 -66' stroke='#b48953' strokeWidth='2'/>
    </g><circle cx='109' cy='-81' r='1.8' fill={ivory}/>
  </g>;
};

const Scene_scene_09: React.FC<CustomSceneProps> = ({ scene, idx }) => {
  const f = useCurrentFrame();
  const t = cap(f / Math.max(1, Number(scene.durationInFrames ?? 8) - 1));
  const lock = ease(t / 0.58);
  const flight = Math.min(lock,1);
  const x = 479 + 48 * flight, y = 858 - 97 * flight;
  const marks: ActionMark[] = Array.isArray(scene.actionEvents) ? scene.actionEvents : [];
  const hoof = scene.actionMode === 'cavalry' ? marks.filter((e: ActionMark): boolean => (e.kind === 'hoof' || e.kind === 'hoof_stomp') && e.frame <= f).sort((a: ActionMark,b: ActionMark): number => b.frame-a.frame)[0] : undefined;
  const age = hoof ? f-hoof.frame : -1;
  const w = 527-115*lock, h = 420-90*lock;
  return <AbsoluteFill style={{background:'#24141b'}}><svg style={canvas} viewBox='0 0 1080 1920'>
    <defs><linearGradient id={`field${idx}`} x2='0' y2='1'><stop stopColor='#321c2a'/><stop offset='.43' stopColor='#ae4232'/><stop offset='.65' stopColor='#744037'/><stop offset='1' stopColor='#120f16'/></linearGradient></defs>
    <rect width='1080' height='1920' fill={`url(#field${idx})`}/><circle cx='684' cy='612' r='304' fill='#e5a254'/><circle cx='684' cy='612' r='319' stroke='#dea26a' fill='none' strokeWidth='2'/>
    <path d='M0 740 L143 682 L240 704 L415 622 L547 702 L706 656 L810 669 L962 588 L1080 627 V1130 H0Z' fill='#674351'/><path d='M0 838 L245 756 L402 797 L670 712 L854 755 L1080 686 V1130 H0Z' fill='#442e39'/>
    <g transform={`translate(${-f*5} 0)`}>{seq(13).map((i: number): React.ReactElement => <path key={i} d={`M${i*102} 863 v-95 l52 ${13+Math.sin(f/5+i)*5} -52 14`} fill='#36232c' stroke='#36232c' strokeWidth='4'/>)}</g>
    <path d='M-50 1111 L1130 977 L1130 1000 L-50 1141Z M-50 1196 L1130 1011 L1130 1023 L-50 1234Z' fill='#a67648'/>
    {age>=0 && age<7 && <g fill='#c28c61' opacity={.46*(1-age/7)}>{seq(9).map((i: number): React.ReactElement => <ellipse key={i} cx={655-i*7-age*(2+i*.6)} cy={1069-age*(i%4+1)} rx={5+i+age*1.4} ry={2+age*.7}/>)}</g>}
    <g transform={`translate(${x} ${y}) scale(2.48)`}><Courser phase={flight*1.8} reach={1-flight}/></g>
    <g transform='translate(524 712)' fill='none' stroke={ivory} strokeWidth='8'>{seq(4).map((i: number): React.ReactElement => <path key={i} transform={`scale(${i%2===0?1:-1} ${i<2?1:-1})`} d={`M${-w} ${-h+74} v-74 h74`}/>)}</g>
    <text x='60' y='238' fill={ivory} fontFamily={FONT_SERIF} fontWeight='bold' fontSize='94'>截帧</text><text x='62' y='1322' fill={ivory} fontFamily={FONT_MONO} fontSize='39'>CDP WebSocket<tspan dx='24' fill={brass} fontFamily={FONT_SANS}>逐帧抓取</tspan></text>
  </svg></AbsoluteFill>;
};

const Scene_scene_10: React.FC<CustomSceneProps> = ({ scene, idx }) => {
  const f = useCurrentFrame(), t = cap(f/Math.max(1,Number(scene.durationInFrames ?? 8)-1));
  const slide = ease(t/.78), lid = ease((t-.57)/.43);
  return <AbsoluteFill style={{background:'#261e20'}}><svg style={canvas} viewBox='0 0 1080 1920'>
    <defs><linearGradient id={`wood${idx}`} x2='1' y2='.2'><stop stopColor='#382029'/><stop offset='.54' stopColor='#7e4733'/><stop offset='1' stopColor='#392429'/></linearGradient></defs>
    <path d='M0 0 H1080 V342 L0 883Z' fill='#946044'/><path d='M0 0 H810 L0 455Z' fill='#b67c4f'/><path d='M0 897 L1080 427 V467 L0 939Z' fill='#443039'/>
    <g transform={`translate(${342+74*t} ${539+58*ease(t)}) scale(2.22)`}><Courser phase={1.8+t*1.6} reach={ease(t)}/></g>
    <path d='M0 882 L1080 662 V709 L0 937Z' fill='#17161c'/><path d='M0 884 L1080 664' stroke={brass} strokeWidth='3'/>
    <text x='62' y='230' fontFamily={FONT_SERIF} fontSize='94' fontWeight='bold' fill={ivory}>落栈</text>
    <g transform='translate(0 35)'><path d='M393 1064 L855 937 L1052 1012 L581 1153Z' fill='#110f15' stroke='#b48654' strokeWidth='5'/>
    {seq(4).map((i: number): React.ReactElement => { const s=ease((slide-i*.04)/.88); return <g key={i} transform={`translate(${77+i*76+s*(630-i*67)} ${927-i*18+s*(127+i*13)}) skewY(-12) scale(.78 .48)`}><rect x='-129' y='-110' width='270' height='192' fill='#a8764d' stroke='#f2c97f' strokeWidth='6'/><g transform='translate(2 5) scale(.72)'><Courser phase={i*.6} reach={i/3}/></g></g>; })}
    <path d='M393 1064 L581 1143 L1052 1012 V1156 L578 1300 L393 1214Z' fill={`url(#wood${idx})`} stroke='#a77c4e' strokeWidth='4'/><path d='M579 1144 V1298 M629 1132 V1282 M964 1036 V1183' stroke='#bd9157' strokeWidth='15'/>
    <g transform={`translate(855 937) skewY(-15) scale(1 ${.12+lid*.88})`}><path d='M-462 3 H0 L197 128 H-266Z' fill='#956243' stroke='#e5bb76' strokeWidth='6'/><path d='M-400 20 H-21 M-365 44 H16 M-335 71 H58' stroke='#613e32' strokeWidth='4'/></g></g>
    <text x='62' y='1370' fill={brass} fontFamily={FONT_SANS} fontWeight='bold' fontSize='52'>分段缓存</text>
  </svg></AbsoluteFill>;
};

const Scene_scene_11: React.FC<CustomSceneProps> = ({ scene, idx }) => {
  const f=useCurrentFrame();
  const src: string=scene.publicAssetFiles?.[0] ?? 'assets/edited/image-ui-04-studio-settings-b1ef-edited.png';
  const lift=ease(f/26), sway=Math.sin(f*.095), wave=seq(191).map((i: number): string => {const q=i/190;return `${i===0?'M':'L'}${30+q*729} ${1084+Math.sin(q*39-f*.16)*Math.sin(q*Math.PI)**2*(19+25*lift)*(1+.45*Math.cos(q*11))}`;}).join(' ');
  const iw=1008, ih=iw*1840/2880, left=36, top=196;
  const tabY=top+.597*ih, tabX=left+.258*iw;
  return <AbsoluteFill style={{background:'linear-gradient(163deg,#42292c,#24191f 62%,#141319)'}}>
    <div style={{position:'absolute',left,top:140,width:iw,display:'flex',flexDirection:'column',boxShadow:'0 18px 60px #100d11'}}><div style={{height:56,boxSizing:'border-box',paddingRight:200,display:'flex',alignItems:'center',gap:22,borderBottom:'2px solid #b98955',color:ivory,fontFamily:FONT_SANS,fontSize:31}}><span style={{color:brass,fontFamily:FONT_MONO}}>11</span>定调 · 导演声画设置</div><Img src={staticFile(src)} style={{width:iw,height:ih,objectFit:'contain',display:'block'}}/></div>
    <svg style={canvas} viewBox='0 0 1080 1920'><defs><linearGradient id={`drum${idx}`}><stop stopColor='#552a29'/><stop offset='.54' stopColor='#a05637'/><stop offset='1' stopColor='#381e25'/></linearGradient></defs>
      <path d={`M${tabX-60} ${tabY+13} H28 V1056 Q28 1084 47 1084`} fill='none' stroke={brass} strokeWidth='2.5' pathLength='1' strokeDasharray='1' strokeDashoffset={1-ease((f+3)/13)}/><path d={`M${tabX-60} ${tabY+13} h120`} stroke={brass} strokeWidth='3'/>
      <circle cx='865' cy='1052' r='152' fill='#b87c4d'/><path d='M687 1174 Q787 1155 841 1166 T1080 1119 V1218 H687Z' fill='#704753'/>
      <g transform={`translate(915 ${1060+sway*2})`} fill={ink}><path d='M-28 -28 Q-64 -11 -62 41 L-83 143 L15 142 L-3 43 L-1 -14Z'/><path d='M-34 -33 L-40 -48 Q-53 -67 -34 -81 Q-13 -91 -4 -70 L-2 -57 L4 -52 L-4 -47 L-5 -32Z'/><circle cx='-24' cy='-87' r='11'/><path d='M-47 -7 L-80 -28 L-105 -17' fill='none' stroke={ink} strokeWidth='17' strokeLinecap='round' transform={`rotate(${lift*26} -47 -7)`}/><g transform={`rotate(${lift*26} -47 -7)`}><path d='M-105 -17 L-142 -60' stroke='#311e20' strokeWidth='7'/><circle cx='-143' cy='-62' r='9'/></g><path d='M-44 17 L-78 30 L-106 20' fill='none' stroke={ink} strokeWidth='13' strokeLinecap='round'/></g>
      <path d='M714 1084 Q705 1130 733 1165 Q776 1192 819 1164 Q840 1128 831 1083Z' fill={`url(#drum${idx})`} stroke='#e3b471' strokeWidth='3'/><ellipse cx='773' cy='1084' rx='59' ry={13+sway*1.3} fill='#d8b47b' stroke='#50372c' strokeWidth='4'/><path d='M733 1168 L718 1207 M817 1167 L832 1207' stroke='#9f7750' strokeWidth='8'/>
      <path d={wave} fill='none' stroke='#ffd480' strokeWidth='4' pathLength='1' strokeDasharray='1' strokeDashoffset={1-ease((f-5)/18)}/>
      <text x='56' y='1280' fill={ivory} fontFamily={FONT_SERIF} fontWeight='bold' fontSize='68'><tspan fill={brass} fontFamily={FONT_MONO}>48 kHz</tspan><tspan dx='27'>代码作曲</tspan></text><text x='59' y='1350' fill='#e1c8ac' fontFamily={FONT_SANS} fontSize='35'>上传音乐解析节拍 · TTS 氛围音景</text>
    </svg></AbsoluteFill>;
};

const Scene_scene_12: React.FC<CustomSceneProps> = ({scene,idx}) => {
  const f=useCurrentFrame(), t=cap(f/Math.max(1,Number(scene.durationInFrames ?? 61)-1));
  const walk=t*Math.PI*4, x=272+502*t, split=610-258*ease(t), breeze=Math.sin(3.2*t*Math.PI);
  const foot=(phase: number,far: boolean): React.ReactElement=> <g transform={`rotate(${18*Math.sin(phase)} 0 -8)`} fill={far?'#453035':ink}><path d='M-22 -28 L16 -26 L12 65 L-12 70Z'/><g transform={`rotate(${-18*Math.max(0,Math.cos(phase))} 0 64)`}><path d='M-12 59 L13 60 L9 139 L31 148 L30 157 L-15 157Z'/></g></g>;
  return <AbsoluteFill style={{background:'#221c24'}}><svg style={canvas} viewBox='0 0 1080 1920'>
    <defs><pattern id={`matte${idx}`} width='84' height='84' patternUnits='userSpaceOnUse'><rect width='84' height='84' fill='#645451'/><path d='M0 0h42v42H0z M42 42h42v42H42z' fill='#847067'/></pattern><linearGradient id={`gate${idx}`} x2='0' y2='1'><stop stopColor='#795052'/><stop offset='.58' stopColor='#cf8755'/><stop offset='1' stopColor='#332733'/></linearGradient><clipPath id={`city${idx}`}><rect x={split} width={1080-split} height='1380'/></clipPath></defs>
    <rect width='1080' height='1380' fill={`url(#matte${idx})`}/><g clipPath={`url(#city${idx})`}><rect width='1080' height='1380' fill={`url(#gate${idx})`}/><circle cx={839-23*t} cy='628' r='210' fill='#e4b574'/><g transform={`translate(${-123*t} 0)`} fill='#e7bd91'><path d='M322 542 Q420 539 449 525 L531 525 L560 536 L773 540 L668 548Z M667 675 L762 664 L875 666 L922 656 L1052 662 L1197 673Z'/></g>
    <path d='M0 960 L236 864 L387 894 L544 808 L660 859 L822 791 L1008 843 L1080 810 V1240 H0Z' fill='#73525a'/><g transform={`translate(${-48*t} 0)`}><path d='M421 895 H1160 V1238 H989 V1038 Q911 898 829 1038 V1238 H421Z' fill='#54383c'/><path d='M405 887 H1160 V908 H405Z M708 808 H1101 V835 H708Z' fill='#392b32'/><path d='M754 827 H1061 V887 H754Z' fill='#62423d'/><path d='M690 814 Q780 793 830 740 H986 Q1022 789 1126 808 L1101 820 H708Z' fill='#382832'/>{seq(6).map((i:number): React.ReactElement=><rect key={i} x={779+i*50} y='839' width='18' height='40' fill='#352930'/>)}</g></g>
    <path d={`M${split} 304 V1230`} stroke='#f0cb91' strokeWidth='2' opacity='.75'/><path d='M0 1240 Q328 1207 617 1231 T1080 1206 V1380 H0Z' fill='#362b32'/>
    <g transform={`translate(${x} ${1070+4*Math.cos(2*walk)})`}>
      <ellipse cx='4' cy='161' rx='94' ry='9' fill='#251e24' opacity='.52'/>{foot(walk+Math.PI,true)}{foot(walk,false)}
      <g transform={`rotate(${1.5*Math.sin(walk)} 0 -50)`}><path d='M19 -359 L35 -483 L45 -503 L49 -482 L28 -355 L-19 106 L-26 105Z' fill='#33272b' stroke={brass} strokeWidth='3'/>
      <path d={`M39 -472 Q-24 ${-486+12*breeze} -86 -461 T-225 ${-445+18*breeze} L-205 ${-421+15*breeze} L-236 ${-389+15*breeze} Q-175 -414 -130 -394 T30 -382Z`} fill='#8f3530' stroke='#dfaf69' strokeWidth='3'/><path d={`M24 -452 Q-22 -462 -67 -446 T-164 ${-431+10*breeze}`} fill='none' stroke={brass} strokeWidth='3'/>
      {seq(9).map((i:number): React.ReactElement=><path key={i} d={`M${25-i*16} ${-381-5*Math.sin(i)} q${-9-4*breeze} 16 ${-12-9*breeze} ${31+9*Math.sin(f*.13+i)}`} fill='none' stroke={i%2?brass:'#8e4434'} strokeWidth='4'/>)}
      <path d={`M-34 -234 Q-64 -209 -78 -151 Q-101 -74 ${-135-12*breeze} -51 L-84 -58 L-103 -21 Q-40 -41 -12 -91Z`} fill='#582c32'/><path d='M-31 -237 Q-69 -217 -66 -170 L-49 -105 L-67 8 L-40 4 L-22 26 L5 9 L36 21 L18 -99 L21 -196 L6 -227Z' fill={ink}/><path d='M-55 -202 Q-39 -220 -11 -219 L-16 -201 Q-36 -196 -58 -183Z' fill='#71423c' stroke={brass} strokeWidth='2'/><path d='M-48 -116 L18 -125' stroke='#bd9159' strokeWidth='9'/>
      <path d='M-33 -235 L-41 -265 Q-52 -294 -27 -309 Q-4 -319 10 -296 L12 -280 L21 -267 L12 -263 L9 -247 L-1 -244 L-2 -228Z' fill={ink}/><path d='M-44 -282 Q-54 -314 -26 -325 Q-2 -328 9 -298 L16 -289Z' fill={ink} stroke='#d2a264' strokeWidth='2'/><path d={`M-36 -308 Q-68 -334 -87 ${-303-9*breeze} Q-105 -279 -130 ${-279+11*breeze} Q-90 -265 -69 -287 Q-50 -300 -37 -292Z`} fill={ink}/><path d='M-16 -200 L4 -173 L17 -207 M-29 -170 L-4 -141 L10 -153' fill='none' stroke={ink} strokeWidth='17' strokeLinecap='round'/></g>
    </g><text x='60' y='237' fontFamily={FONT_SERIF} fontSize='94' fontWeight='bold' fill={ivory} style={engraving}>留影</text><path d='M61 1321 H118' stroke={brass} strokeWidth='4'/><text x='143' y='1338' fontFamily={FONT_SANS} fontSize='49' fill={ivory}>Alpha 通道<tspan dx='20' fill={brass} fontFamily={FONT_MONO}>· WebM</tspan></text>
  </svg></AbsoluteFill>;
};

export interface CustomSceneProps { scene: any; idx: number; total: number; beats: any[]; }
export const BATCH_03_SCENES: Record<string, React.FC<CustomSceneProps>> = {
  'scene-09': Scene_scene_09,
  'scene-10': Scene_scene_10,
  'scene-11': Scene_scene_11,
  'scene-12': Scene_scene_12
};